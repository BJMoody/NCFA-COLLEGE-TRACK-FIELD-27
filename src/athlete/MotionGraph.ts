/**
 * V3 Explicit Athlete Locomotion State Machine / Motion Graph.
 * Pure TypeScript (zero Three.js imports) so both runtime and headless `motiontest` share it!
 */
import { PostRaceStage } from '../sim/PostRaceBehaviour';
import { PostureName } from '../sim/Recorder';

export type RunningStyle = 'sprint' | 'long_sprint' | '800m' | '1500m' | '5000m' | 'distance';

export type MotionGraphState =
  | 'IDLE'
  | 'MARKS'
  | 'SET'
  | 'BLOCK_CLEARANCE'
  | 'ACCELERATION'
  | 'RACE_GAIT'
  | 'FINISH_LEAN'
  | 'RUN_OUT'
  | 'WALK_TO_APRON'
  | 'POST_RACE_REACTION'
  | 'WALK_OFF';

export interface MotionGraphInputs {
  posture: PostureName;
  style: RunningStyle;
  xDist: number;
  speedMs: number;
  leanAmount: number;
  postRaceStage?: PostRaceStage;
  hasActiveReaction?: boolean;
}

export interface StanceTimingProfile {
  /** Fraction of full 2-step cycle [0..1) that EACH foot stays planted on ground */
  stanceDuration: number;
  /** Fraction of stance used for touchdown/toe-off cosine blend */
  blendMargin: number;
  /** Peak vertical pelvis oscillation (meters) */
  bounceAmp: number;
  /** Whether the gait exhibits a true dual-foot aerial flight phase (stanceDuration < 0.5) */
  hasFlightPhase: boolean;
}

/**
 * Resolve exact locomotion state cleanly without snapping from SET -> upright max velocity.
 */
export function resolveMotionState(inp: MotionGraphInputs): MotionGraphState {
  const stage = inp.postRaceStage;
  if (stage === 'walk_to_apron') return 'WALK_TO_APRON';
  if (stage === 'walk_off') return 'WALK_OFF';
  if (stage === 'react' || stage === 'recover' || inp.hasActiveReaction) {
    return 'POST_RACE_REACTION';
  }
  if (stage === 'run_out' || inp.posture === 'decel') {
    return inp.speedMs > 0.35 ? 'RUN_OUT' : 'IDLE';
  }

  if (inp.posture === 'stand' || inp.posture === 'celebrate') return 'IDLE';
  if (inp.posture === 'marks') return 'MARKS';
  if (inp.posture === 'set') return 'SET';
  if (inp.posture === 'lean' || inp.leanAmount > 0.35) return 'FINISH_LEAN';

  const usesBlocks = inp.style === 'sprint' || inp.style === 'long_sprint';
  if (usesBlocks && inp.xDist < 3.6) return 'BLOCK_CLEARANCE';
  if (usesBlocks && inp.xDist < 28.0) return 'ACCELERATION';
  if (!usesBlocks && inp.xDist < 10.0 && inp.speedMs > 0.4) return 'ACCELERATION';
  return 'RACE_GAIT';
}

/**
 * Realistic ground-contact duty cycle calibration (fraction of 1 complete L+R gait cycle).
 * Running has stanceDuration < 0.50 (genuine aerial flight phase!).
 * Walking has stanceDuration ~ 0.58 (authentic double-support phase, zero bounce!).
 */
export function getStanceTiming(
  style: RunningStyle,
  speedNorm: number,
  isWalking: boolean
): StanceTimingProfile {
  if (isWalking) {
    return {
      stanceDuration: 0.58,
      blendMargin: 0.10,
      bounceAmp: 0.022,
      hasFlightPhase: false,
    };
  }
  const s = Math.max(0, Math.min(1, speedNorm));
  if (style === 'sprint') {
    return {
      stanceDuration: 0.27 - 0.07 * s, // 0.27 slow -> 0.20 max velocity (~0.085s contact!)
      blendMargin: 0.045,
      bounceAmp: 0.092,
      hasFlightPhase: true,
    };
  }
  if (style === 'long_sprint') {
    return {
      stanceDuration: 0.29 - 0.06 * s, // 0.29 -> 0.23
      blendMargin: 0.05,
      bounceAmp: 0.080,
      hasFlightPhase: true,
    };
  }
  if (style === '800m') {
    return {
      stanceDuration: 0.31 - 0.06 * s, // 0.31 -> 0.25
      blendMargin: 0.055,
      bounceAmp: 0.076,
      hasFlightPhase: true,
    };
  }
  if (style === '5000m') {
    return {
      stanceDuration: 0.35 - 0.05 * s, // 0.35 -> 0.30
      blendMargin: 0.06,
      bounceAmp: 0.064,
      hasFlightPhase: true,
    };
  }
  // 1500m / 'distance'
  return {
    stanceDuration: 0.33 - 0.06 * s, // 0.33 -> 0.27 (~0.16s contact!)
    blendMargin: 0.055,
    bounceAmp: 0.072,
    hasFlightPhase: true,
  };
}

/**
 * Compute smooth cosine ease weight [0..1] for a foot inside its stance window.
 * Left foot strikes at phase 0.00; right foot strikes at phase 0.50.
 */
export function evalStanceWeight(
  phase: number,
  footOffset: 0 | 0.5,
  stanceDuration: number,
  blendMargin: number
): { inStance: boolean; weight: number; progress: number } {
  const rel = ((phase - footOffset) % 1 + 1) % 1;
  if (rel >= stanceDuration) {
    return { inStance: false, weight: 0, progress: 0 };
  }
  const progress = rel / Math.max(0.01, stanceDuration);
  const m = Math.min(blendMargin, stanceDuration * 0.35);
  let w = 1.0;
  if (rel < m) {
    w = 0.5 - 0.5 * Math.cos(Math.PI * (rel / m));
  } else if (rel > stanceDuration - m) {
    w = 0.5 - 0.5 * Math.cos(Math.PI * ((stanceDuration - rel) / m));
  }
  return { inStance: true, weight: Math.max(0, Math.min(1, w)), progress };
}

/**
 * Expected walking cadence (cycles/sec) for coupled root speed (1.38 m per 2-step cycle = ~0.69 m/step).
 */
export function walkPhaseStep(walkSpeedMs: number, dt: number): number {
  return (Math.max(0, walkSpeedMs) / 1.38) * dt;
}

/**
 * Nominal step length sanity target used by AnimationDiagnostics & motiontest.
 */
export function expectedStepLength(style: RunningStyle, speedMs: number): number {
  const v = Math.max(0.5, speedMs);
  if (style === 'sprint') return Math.min(2.42, Math.max(1.20, 1.18 + v * 0.105));
  if (style === 'long_sprint') return Math.min(2.34, Math.max(1.18, 1.24 + v * 0.105));
  if (style === '800m') return Math.min(2.22, Math.max(1.10, 1.18 + v * 0.112));
  if (style === '5000m') return Math.min(2.05, Math.max(1.00, 1.08 + v * 0.118));
  return Math.min(2.14, Math.max(1.05, 1.14 + v * 0.115));
}
