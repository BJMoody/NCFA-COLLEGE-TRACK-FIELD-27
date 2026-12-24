/**
 * Phase 20 — Event-Specific Distance/Long-Sprint Performance Model (400m, 800m, 1500m, 5000m).
 * Pure TypeScript (zero Three.js imports), strictly fixed-dt & deterministic.
 *
 * Separates:
 *  - neuromuscularMax (top sprint ceiling)
 *  - anaerobicCapacity (short-duration high-intensity reserve)
 *  - aerobicReserve (sustainable endurance pool)
 *  - accumulatedFatigue (starts strictly at 0.0; builds smoothly under load)
 *  - kickReserve (final-lap finishing burst capacity)
 *  - startReadiness (bounded deterministic pre-race arousal/adrenaline: improves intent/response
 *    briefly off a valid gun start without refilling stamina or adding fake speed!)
 */
import { clamp, officialFATTime } from './SprintPhysics';
import { LANE1_CURVE_R, laneCurveRadius } from '../world/Track';

export type TacticalProfile = 'frontRunner' | 'evenPacer' | 'tacticalKicker' | 'aggressiveStarter';

export interface DistanceStats {
  baseSpeed: number;
  fitness: number;
  kickPower: number;
  /** Optional individual trait overrides */
  profile?: TacticalProfile;
  /** Readiness sensitivity (0.6..1.0) */
  arousalTrait?: number;
}

export interface DistanceControls {
  effortUp: boolean;
  effortDown: boolean;
  laneOut: boolean;
  laneIn: boolean;
  surge: boolean;
}

export interface DistanceState {
  x: number;
  v: number;
  accel: number;
  t: number;
  laneFloat: number;
  staggerCourse: number;
  breakDistance: number;
  actualMeters: number;
  extraMeters: number;
  targetEffort: number;
  /** Physiological abstractions (all bounded [0..1]) */
  anaerobicCapacity: number;
  aerobicReserve: number;
  accumulatedFatigue: number;
  /** Honest display aggregate (0.62 * aerobic + 0.38 * anaerobic) */
  stamina: number;
  kickReserve: number;
  /** Bounded pre-race arousal/adrenaline (0..1, decays smoothly post-gun) */
  startReadiness: number;
  /** Legacy alias synced to accumulatedFatigue */
  fatigue: number;
  surging: boolean;
  drafting: boolean;
  phase: number;
  started: boolean;
  reaction: number | null;
  finished: boolean;
  finishTime: number | null;
  officialTime: number | null;
  dq: boolean;
}

export interface DistanceAIConfig {
  profile: TacticalProfile;
  targetLane: number;
  earlyEffort: number;
  midEffort: number;
  kickDistance: number;
  kickEffort: number;
}

interface EventDrainProfile {
  aerobicDrainPerSec: number;
  anaerobicThreshold: number;
  anaerobicDrainRate: number;
  kickDrainRate: number;
  arousalDecaySec: number;
  fatigueCapPenalty: number;
}

function getEventProfile(eventDistance: number, baseSpeed: number): EventDrainProfile {
  const estSec = Math.max(20, eventDistance / Math.max(3.5, baseSpeed));
  if (eventDistance <= 420) {
    return {
      aerobicDrainPerSec: 0.35 / estSec,
      anaerobicThreshold: 0.62,
      anaerobicDrainRate: 0.032,
      kickDrainRate: 0.14,
      arousalDecaySec: 5.5,
      fatigueCapPenalty: 0.16,
    };
  }
  if (eventDistance <= 850) {
    return {
      aerobicDrainPerSec: 0.52 / estSec,
      anaerobicThreshold: 0.68,
      anaerobicDrainRate: 0.022,
      kickDrainRate: 0.12,
      arousalDecaySec: 7.0,
      fatigueCapPenalty: 0.15,
    };
  }
  if (eventDistance <= 1600) {
    return {
      aerobicDrainPerSec: 0.58 / estSec,
      anaerobicThreshold: 0.74,
      anaerobicDrainRate: 0.015,
      kickDrainRate: 0.11,
      arousalDecaySec: 8.5,
      fatigueCapPenalty: 0.14,
    };
  }
  return {
    aerobicDrainPerSec: 0.62 / estSec,
    anaerobicThreshold: 0.78,
    anaerobicDrainRate: 0.009,
    kickDrainRate: 0.095,
    arousalDecaySec: 10.0,
    fatigueCapPenalty: 0.12,
  };
}

export function triggerDistanceBlockStart(state: DistanceState, reactionSec: number): void {
  if (state.started || state.dq) return;
  const rt = clamp(reactionSec, 0.1, 0.8);
  state.started = true;
  state.reaction = rt;
  // Excellent block reaction yields crisp low-angle drive momentum; slow reaction loses initial step
  const bonus = clamp((0.28 - rt) / 0.18, -0.35, 1.0);
  state.v = clamp(2.35 + bonus * 0.85, 1.5, 3.2);
  state.startReadiness = clamp(state.startReadiness + Math.max(0, bonus) * 0.15, 0.4, 1.0);
}

export function createDistanceState(
  startLane: number,
  staggerCourse = 0,
  breakDistance = 15,
  initialReadiness = 0.78
): DistanceState {
  return {
    x: staggerCourse,
    v: 0,
    accel: 0,
    t: 0,
    laneFloat: startLane,
    staggerCourse,
    breakDistance,
    actualMeters: 0,
    extraMeters: 0,
    targetEffort: 0.72,
    anaerobicCapacity: 1.0,
    aerobicReserve: 1.0,
    accumulatedFatigue: 0.0,
    stamina: 1.0,
    kickReserve: 1.0,
    startReadiness: clamp(initialReadiness, 0.4, 1.0),
    fatigue: 0.0,
    surging: false,
    drafting: false,
    phase: 0,
    started: false,
    reaction: null,
    finished: false,
    finishTime: null,
    officialTime: null,
    dq: false,
  };
}

export function updateDistanceDrafting(runners: readonly { state: DistanceState }[]): void {
  for (let i = 0; i < runners.length; i++) {
    const a = runners[i].state;
    a.drafting = false;
    if (!a.started || a.finished || a.dq) continue;
    for (let j = 0; j < runners.length; j++) {
      if (i === j) continue;
      const b = runners[j].state;
      if (b.finished || b.dq) continue;
      const ahead = b.x - a.x;
      if (ahead >= 0.8 && ahead <= 2.8 && Math.abs(b.laneFloat - a.laneFloat) <= 0.75) {
        a.drafting = true;
        break;
      }
    }
  }
}

/**
 * V3 Rival-Aware Pack Tactics & Separation:
 * - Prevents AI/pack runners from ghosting/overlapping through one another or cutting inside rail.
 * - Detects slower runners directly ahead post-breakline and steers outward to overtake cleanly!
 */
export function updateDistancePackTactics(
  runners: readonly { state: DistanceState; ai: DistanceAIConfig | null; isPlayer: boolean }[],
  dt: number
): void {
  for (let i = 0; i < runners.length; i++) {
    const ra = runners[i];
    const a = ra.state;
    if (!a.started || a.finished || a.dq) continue;
    if (a.x - a.staggerCourse < a.breakDistance) continue;

    let blockedAhead = false;
    for (let j = 0; j < runners.length; j++) {
      if (i === j) continue;
      const b = runners[j].state;
      if (b.finished || b.dq) continue;
      const ahead = b.x - a.x;
      const dLane = b.laneFloat - a.laneFloat;

      // Soft physical elbow-room separation so athletes never overlap inside each other
      if (Math.abs(ahead) < 0.72 && Math.abs(dLane) < 0.56) {
        const pushDir = dLane >= 0 ? -1 : 1;
        a.laneFloat = clamp(a.laneFloat + pushDir * 1.15 * dt, 1.06, 7.6);
      }

      // AI overtaking lookahead
      if (!ra.isPlayer && ahead > 0.55 && ahead < 3.4 && Math.abs(dLane) < 0.68 && a.v >= b.v - 0.15) {
        blockedAhead = true;
      }
    }

    if (!ra.isPlayer && ra.ai) {
      if (blockedAhead) {
        a.laneFloat = clamp(a.laneFloat + 1.18 * dt, 1.06, 4.6);
      }
    }
  }
}

/**
 * Step length calibrated strictly to real velocity:
 * At 1500m 22.7 km/h (6.31 m/s): stepLen ~ 1.92m -> ~197 steps/min!
 */
export function distanceStepLength(v: number, eventDistance: number): number {
  const base = eventDistance <= 420 ? 1.38 + v * 0.105 : 1.16 + v * 0.12;
  return clamp(base, 1.05, 2.38);
}

export function integrateDistance(
  state: DistanceState,
  stats: DistanceStats,
  controls: DistanceControls,
  eventDistance: number,
  dt: number,
  onCurve = false
): boolean {
  const prevT = state.t;
  const prevX = state.x;
  const prevV = state.v;
  state.t += dt;

  if (state.dq) {
    state.v = Math.max(0, state.v - 3.0 * dt);
    state.accel = (state.v - prevV) / Math.max(1e-4, dt);
    return false;
  }

  // ZERO drain during idle, introductions, marks, or set!
  if (!state.started) {
    return false;
  }

  if (state.finished) {
    state.surging = false;
    state.v = Math.max(0, state.v - 1.9 * dt);
    state.accel = (state.v - prevV) / Math.max(1e-4, dt);
    state.x += state.v * dt;
    const sLen = distanceStepLength(state.v, eventDistance);
    state.phase = (state.phase + (state.v / Math.max(sLen * 2, 1.4)) * dt) % 1;
    return false;
  }

  const prof = getEventProfile(eventDistance, stats.baseSpeed);

  // Effort adjustments (W/S or Up/Down)
  if (controls.effortUp) state.targetEffort = clamp(state.targetEffort + dt * 0.45, 0.42, 1.0);
  if (controls.effortDown) state.targetEffort = clamp(state.targetEffort - dt * 0.45, 0.42, 1.0);

  // Lane breaking & positioning (locked to assigned lane until breakline!)
  if (state.x - state.staggerCourse >= state.breakDistance) {
    if (controls.laneOut) state.laneFloat = clamp(state.laneFloat + dt * 1.45, 1.06, 7.6);
    if (controls.laneIn) state.laneFloat = clamp(state.laneFloat - dt * 1.45, 1.06, 7.6);
  }

  // Bounded pre-race arousal/adrenaline decay (improves responsiveness briefly, never adds stamina!)
  const arousalBoost = state.startReadiness * 0.03 * (stats.arousalTrait ?? 0.85);
  state.startReadiness = Math.max(0, state.startReadiness - dt / prof.arousalDecaySec);

  // Surge / Kick (bounded, never exhausts immediately on normal opening)
  const wantsSurge = controls.surge && state.kickReserve > 0.03 && state.anaerobicCapacity > 0.06;
  state.surging = wantsSurge;
  const surgeMult = wantsSurge ? 1.11 + 0.045 * stats.kickPower : 1.0;

  // Separate aerobic vs anaerobic cost charged strictly ONCE per fixed simulation tick
  const draftMult = state.drafting ? 0.82 : 1.0;
  const aeroEffort = 0.42 + Math.pow(state.targetEffort, 1.4) * 0.72;
  state.aerobicReserve = clamp(
    state.aerobicReserve - prof.aerobicDrainPerSec * aeroEffort * draftMult * dt,
    0,
    1
  );

  const excessEffort = Math.max(0, state.targetEffort - prof.anaerobicThreshold);
  if (excessEffort > 0 || wantsSurge) {
    const anDrain =
      (excessEffort * prof.anaerobicDrainRate * 2.4 + (wantsSurge ? prof.anaerobicDrainRate * 1.65 : 0)) *
      draftMult;
    state.anaerobicCapacity = clamp(state.anaerobicCapacity - anDrain * dt, 0, 1);
  } else {
    // Gentle partial recovery when cruising below anaerobic threshold
    state.anaerobicCapacity = clamp(state.anaerobicCapacity + 0.008 * dt, 0, 1);
  }

  if (wantsSurge) {
    state.kickReserve = clamp(state.kickReserve - prof.kickDrainRate * dt, 0, 1);
  } else if (state.targetEffort < 0.74) {
    state.kickReserve = clamp(state.kickReserve + 0.012 * dt, 0, 1);
  }

  // Honest aggregate stamina & progressive fatigue (starts strictly at 0.00!)
  state.stamina = clamp(0.62 * state.aerobicReserve + 0.38 * state.anaerobicCapacity, 0, 1);
  state.accumulatedFatigue = clamp(
    1.0 - (0.55 * state.aerobicReserve + 0.45 * state.anaerobicCapacity),
    0,
    1
  );
  state.fatigue = state.accumulatedFatigue;

  const fatiguePenalty = 1.0 - prof.fatigueCapPenalty * Math.pow(state.accumulatedFatigue, 1.35);
  const targetV =
    stats.baseSpeed *
    stats.fitness *
    (0.68 + 0.35 * state.targetEffort + arousalBoost) *
    surgeMult *
    fatiguePenalty;

  const accelRate = targetV > state.v ? 2.45 + state.startReadiness * 0.6 : 1.9;
  state.v += (targetV - state.v) * Math.min(1, accelRate * dt);
  state.accel = (state.v - prevV) / Math.max(1e-4, dt);

  // Outside lanes on curves travel farther physically
  const groundStep = state.v * dt;
  const curveRatio = onCurve ? Math.min(1.0, LANE1_CURVE_R / laneCurveRadius(state.laneFloat)) : 1.0;
  const courseStep = groundStep * curveRatio;
  state.actualMeters += groundStep;
  state.x += courseStep;
  if (state.x >= state.breakDistance) {
    state.extraMeters += Math.max(0, groundStep - courseStep);
  }

  // Continuous velocity-calibrated gait cycle phase (2 steps per 1.0 phase cycle)
  const sLen = distanceStepLength(state.v, eventDistance);
  state.phase = (state.phase + (state.v / Math.max(sLen * 2, 1.4)) * dt) % 1;

  if (state.x >= eventDistance) {
    const denom = state.x - prevX;
    const alpha = denom > 1e-6 ? clamp((eventDistance - prevX) / denom, 0, 1) : 1;
    const exactT = prevT + alpha * dt;
    state.finished = true;
    state.finishTime = exactT;
    state.officialTime = officialFATTime(exactT);
    return true;
  }

  return false;
}

export function computeDistanceAIControls(
  state: DistanceState,
  ai: DistanceAIConfig,
  eventDistance: number
): DistanceControls {
  const remaining = Math.max(0, eventDistance - state.x);
  const progress = state.x / Math.max(1, eventDistance);
  const kickNow = remaining <= ai.kickDistance;

  let desiredEffort = ai.midEffort;
  if (ai.profile === 'frontRunner') {
    desiredEffort = progress < 0.55 ? ai.earlyEffort + 0.06 : kickNow ? ai.kickEffort : ai.midEffort + 0.02;
  } else if (ai.profile === 'aggressiveStarter') {
    desiredEffort = progress < 0.28 ? ai.earlyEffort + 0.12 : progress < 0.72 ? ai.midEffort - 0.03 : ai.kickEffort;
  } else if (ai.profile === 'tacticalKicker') {
    desiredEffort = progress < 0.65 ? ai.earlyEffort - 0.04 : kickNow ? Math.min(1, ai.kickEffort + 0.04) : ai.midEffort;
  } else {
    desiredEffort = progress < 0.18 ? ai.earlyEffort : kickNow ? ai.kickEffort : ai.midEffort;
  }

  const laneErr = state.x - state.staggerCourse >= state.breakDistance ? ai.targetLane - state.laneFloat : 0;

  return {
    effortUp: state.targetEffort < desiredEffort - 0.02,
    effortDown: state.targetEffort > desiredEffort + 0.02,
    laneOut: laneErr > 0.06,
    laneIn: laneErr < -0.06,
    surge: kickNow && remaining < ai.kickDistance * 0.7 && state.kickReserve > 0.10,
  };
}
