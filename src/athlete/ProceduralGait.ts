import { PostRaceReaction, PostRaceStage } from '../sim/PostRaceBehaviour';
import { PostureName } from '../sim/Recorder';
import { BlockContactTargets } from '../world/Track';
import { AthleteModel, BoneKey, HandPoseName, SIGN } from './AthleteModel';
import { FootContactTelemetry, FootContactTracker } from './FootContactIK';
import { MotionGraphState, resolveMotionState, RunningStyle } from './MotionGraph';

export type { RunningStyle };

export interface GaitInputs {
  posture: PostureName;
  style?: RunningStyle;
  /** Stride cycle phase in [0, 1): 0 = left foot strike, 0.5 = right foot strike */
  phase: number;
  /** Normalized speed [0..1] */
  s: number;
  /** Physical ground speed (m/s) used for stance-foot locking & motion graph */
  speedMs?: number;
  /** Current world-space heading (radians) for curve-aware knee poles */
  worldHeading?: number;
  /** Distance down the track (meters) for block-clearance/drive-to-upright transition */
  xDist: number;
  /** 0..1 tape-dip lean blend */
  leanAmount: number;
  /** 0..1 fatigue / lactic form breakdown */
  fatigue: number;
  /** Elapsed time for subtle idle sway, breathing & blinking */
  time: number;
  /** Physical acceleration (dv/dt in m/s^2) for momentum lean */
  accel?: number;
  /** Remaining stumble recovery timer */
  stumbleTimer?: number;
  /** Optional Phase 18 post-race stage & reaction pose override */
  postRaceStage?: PostRaceStage;
  reaction?: PostRaceReaction;
  /** Explicit walk gait override (used for WALK_TO_APRON, WALK_OFF, and debug) */
  isWalking?: boolean;
  /** Runner seed offset (0..1) so pack athletes never move identically */
  individualOffset?: number;
  /** Exact starting-block pedal & track hand targets for analytical 2-bone IK */
  blockTargets?: BlockContactTargets | null;
}

interface JointEuler {
  pitch: number;
  roll: number;
  yaw: number;
}

const POSE_KEYS: readonly BoneKey[] = [
  'hips', 'spine', 'spine1', 'spine2', 'neck', 'head',
  'leftshoulder', 'rightshoulder',
  'leftarm', 'leftforearm', 'lefthand',
  'rightarm', 'rightforearm', 'righthand',
  'leftupleg', 'leftleg', 'leftfoot',
  'rightupleg', 'rightleg', 'rightfoot',
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function wrappedBump(p: number, center: number, width: number): number {
  let d = p - center;
  if (d > 0.5) d -= 1;
  if (d < -0.5) d += 1;
  const u = d / width;
  return Math.exp(-u * u);
}

interface BiomechProfile {
  rearHipExt: number;
  frontHipDrive: number;
  peakKneeTuck: number;
  frontKneeBent: number;
  toeOffAnkle: number;
  dorsiAnkle: number;
  armFwd: number;
  armBack: number;
  elbowMin: number;
  elbowMax: number;
  baseLean: number;
  spineTwist: number;
  hipTwist: number;
  bounceAmp: number;
  handPose: HandPoseName;
}

function getBiomechProfile(style: RunningStyle, s: number): BiomechProfile {
  const kick = s > 0.80 ? (s - 0.80) * 1.15 : 0;
  if (style === 'sprint') {
    return {
      rearHipExt: -0.74, frontHipDrive: 1.42, peakKneeTuck: 2.30, frontKneeBent: 1.34,
      toeOffAnkle: 0.50, dorsiAnkle: -0.35,
      armFwd: 1.30, armBack: -0.98, elbowMin: 1.05, elbowMax: 1.62,
      baseLean: 0.24, spineTwist: 0.125, hipTwist: 0.105, bounceAmp: 0.092, handPose: 'sprint',
    };
  }
  if (style === 'long_sprint') {
    return {
      rearHipExt: -0.68, frontHipDrive: 1.24, peakKneeTuck: 2.14, frontKneeBent: 1.24,
      toeOffAnkle: 0.45, dorsiAnkle: -0.30,
      armFwd: 1.14, armBack: -0.85, elbowMin: 1.08, elbowMax: 1.56,
      baseLean: 0.20, spineTwist: 0.105, hipTwist: 0.085, bounceAmp: 0.080, handPose: 'sprint',
    };
  }
  if (style === '800m') {
    return {
      rearHipExt: -0.64 - kick * 0.06, frontHipDrive: 1.18 + kick * 0.14, peakKneeTuck: 2.06 + kick * 0.12, frontKneeBent: 1.20,
      toeOffAnkle: 0.44, dorsiAnkle: -0.26,
      armFwd: 1.06 + kick * 0.14, armBack: -0.80 - kick * 0.10, elbowMin: 1.12, elbowMax: 1.54,
      baseLean: 0.19, spineTwist: 0.095, hipTwist: 0.078, bounceAmp: 0.076, handPose: 'distance',
    };
  }
  if (style === '5000m') {
    return {
      rearHipExt: -0.54 - kick * 0.08, frontHipDrive: 0.98 + kick * 0.14, peakKneeTuck: 1.82 + kick * 0.14, frontKneeBent: 1.10,
      toeOffAnkle: 0.38, dorsiAnkle: -0.22,
      armFwd: 0.90 + kick * 0.14, armBack: -0.66 - kick * 0.10, elbowMin: 1.14, elbowMax: 1.48,
      baseLean: 0.155, spineTwist: 0.074, hipTwist: 0.062, bounceAmp: 0.064, handPose: 'distance',
    };
  }
  // 1500m / 'distance' — crisp collegiate middle-distance stride with unmistakable flight phase
  return {
    rearHipExt: -0.60 - kick * 0.08, frontHipDrive: 1.12 + kick * 0.16, peakKneeTuck: 1.98 + kick * 0.16, frontKneeBent: 1.16,
    toeOffAnkle: 0.42, dorsiAnkle: -0.26,
    armFwd: 1.00 + kick * 0.14, armBack: -0.74 - kick * 0.10, elbowMin: 1.12, elbowMax: 1.52,
    baseLean: 0.18, spineTwist: 0.088, hipTwist: 0.074, bounceAmp: 0.072, handPose: 'distance',
  };
}

function evalLeg(phi: number, s: number, prof: BiomechProfile): { hip: number; knee: number; ankle: number } {
  const p = ((phi % 1) + 1) % 1;
  const w = 0.36 + 0.64 * s;
  const rearExt = prof.rearHipExt * w * wrappedBump(p, 0.27, 0.18);
  const frontDrive = prof.frontHipDrive * w * wrappedBump(p, 0.74, 0.22);
  const hip = rearExt + frontDrive + 0.04 * s;

  const recoveryTuck = prof.peakKneeTuck * (0.48 + 0.52 * s) * wrappedBump(p, 0.50, 0.17);
  const frontBent = prof.frontKneeBent * (0.50 + 0.50 * s) * wrappedBump(p, 0.76, 0.16);
  const contactAbsorb = 0.20 * wrappedBump(p, 0.06, 0.07);
  const knee = Math.min(2.32, 0.14 + Math.max(recoveryTuck, frontBent) + contactAbsorb);

  const ankle = prof.toeOffAnkle * w * wrappedBump(p, 0.27, 0.11) + prof.dorsiAnkle * w * wrappedBump(p, 0.74, 0.16);
  return { hip, knee, ankle };
}

function evalWalkLeg(phi: number): { hip: number; knee: number; ankle: number } {
  const p = ((phi % 1) + 1) % 1;
  const swing = Math.cos(Math.PI * 2 * p);
  const hip = 0.42 * swing + 0.04;
  const kneeSwing = 0.76 * wrappedBump(p, 0.68, 0.18);
  const kneeStance = 0.14 * wrappedBump(p, 0.12, 0.12);
  const knee = 0.06 + Math.max(kneeSwing, kneeStance);
  const ankle = 0.24 * wrappedBump(p, 0.46, 0.12) - 0.16 * wrappedBump(p, 0.02, 0.10);
  return { hip, knee, ankle };
}

function evalArm(phi: number, s: number, prof: BiomechProfile): { shoulder: number; elbow: number; inwardYaw: number } {
  const p = ((phi % 1) + 1) % 1;
  const w = 0.34 + 0.66 * s;
  const fwd = prof.armFwd * w * wrappedBump(p, 0.26, 0.22);
  const back = prof.armBack * w * wrappedBump(p, 0.74, 0.22);
  const shoulder = fwd + back;
  const swing01 = (Math.cos(Math.PI * 2 * (p - 0.26)) + 1) * 0.5;
  const elbow = lerp(prof.elbowMin, prof.elbowMax, swing01) * (0.76 + 0.24 * s);
  // V4: Strictly sagittal cheek-to-hip arm carriage (eliminates cross-body flapping!)
  const inwardYaw = lerp(0.01, 0.055, swing01) * w;
  return { shoulder, elbow, inwardYaw };
}

export class ProceduralGait {
  private readonly current = new Map<BoneKey, JointEuler>();
  private readonly target = new Map<BoneKey, JointEuler>();
  private curDrop = 0;
  private tgtDrop = 0;
  private desiredHandPose: HandPoseName = 'relaxed';
  readonly footContact = new FootContactTracker();
  lastMotionState: MotionGraphState = 'IDLE';
  lastTelemetry: FootContactTelemetry = this.footContact.telemetry;

  constructor(private readonly model: AthleteModel) {
    for (const k of POSE_KEYS) {
      this.current.set(k, { pitch: 0, roll: 0, yaw: 0 });
      this.target.set(k, { pitch: 0, roll: 0, yaw: 0 });
    }
  }

  private setTarget(key: BoneKey, pitch: number, roll = 0, yaw = 0): void {
    const t = this.target.get(key);
    if (!t) return;
    t.pitch = pitch;
    t.roll = roll;
    t.yaw = yaw;
  }

  resetContact(): void {
    this.footContact.reset();
  }

  snap(inputs: GaitInputs): void {
    this.footContact.reset();
    this.computeTargets(inputs);
    for (const k of POSE_KEYS) {
      const c = this.current.get(k)!;
      const t = this.target.get(k)!;
      c.pitch = t.pitch;
      c.roll = t.roll;
      c.yaw = t.yaw;
      this.model.applyAngles(k, c.pitch, c.roll, c.yaw);
    }
    this.curDrop = this.tgtDrop;
    this.model.setHipDrop(this.curDrop);
    this.model.setHandPose(this.desiredHandPose);
    this.applyExpressions(inputs);
    this.postApplyContact(inputs);
  }

  update(dt: number, inputs: GaitInputs, smoothRate = 18): void {
    this.computeTargets(inputs);
    const alpha = 1 - Math.exp(-dt * smoothRate);
    for (const k of POSE_KEYS) {
      const c = this.current.get(k)!;
      const t = this.target.get(k)!;
      c.pitch += (t.pitch - c.pitch) * alpha;
      c.roll += (t.roll - c.roll) * alpha;
      c.yaw += (t.yaw - c.yaw) * alpha;
      this.model.applyAngles(k, c.pitch, c.roll, c.yaw);
    }
    this.curDrop += (this.tgtDrop - this.curDrop) * alpha;
    this.model.setHipDrop(this.curDrop);
    this.model.setHandPose(this.desiredHandPose);
    this.applyExpressions(inputs);
    this.postApplyContact(inputs);
  }

  private postApplyContact(inputs: GaitInputs): void {
    const style: RunningStyle = inputs.style ?? 'sprint';
    const isWalking = Boolean(
      inputs.isWalking || inputs.postRaceStage === 'walk_to_apron' || inputs.postRaceStage === 'walk_off'
    );
    const speedMs = inputs.speedMs ?? (isWalking ? 1.38 : inputs.s * (style === 'sprint' ? 11.2 : 8.5));
    const heading = inputs.worldHeading ?? this.model.root.rotation.y;

    if (inputs.blockTargets && (inputs.posture === 'marks' || inputs.posture === 'set')) {
      this.footContact.reset();
      this.model.applyBlockIK(inputs.blockTargets, inputs.posture, 1.0);
      this.lastTelemetry = this.footContact.telemetry;
      return;
    }

    const useStanceLock =
      !inputs.reaction || inputs.reaction === 'none'
        ? this.lastMotionState === 'RACE_GAIT' ||
          this.lastMotionState === 'ACCELERATION' ||
          this.lastMotionState === 'RUN_OUT' ||
          this.lastMotionState === 'WALK_TO_APRON' ||
          this.lastMotionState === 'WALK_OFF'
        : false;

    if (useStanceLock) {
      this.lastTelemetry = this.footContact.apply(
        this.model,
        inputs.phase,
        style,
        inputs.s,
        speedMs,
        isWalking,
        heading
      );
      return;
    }

    this.footContact.reset();
    if (!inputs.reaction || inputs.reaction === 'none') {
      this.model.enforceFloorContact(0.002);
    }
    this.lastTelemetry = this.footContact.telemetry;
  }

  private applyExpressions(inp: GaitInputs): void {
    const ind = inp.individualOffset ?? 0;
    const blinkCycle = (inp.time + ind * 3.7) % 4.4;
    const blink = blinkCycle > 4.24 ? Math.sin(((blinkCycle - 4.24) / 0.16) * Math.PI) : 0;
    const squint = inp.posture === 'run' || inp.posture === 'lean' ? Math.min(0.85, 0.25 + inp.fatigue * 0.6) : 0;
    const breath = inp.posture === 'run' || inp.reaction === 'hands_on_knees' || inp.reaction === 'distressed_crouch'
      ? Math.max(0, Math.sin(inp.time * (inp.posture === 'run' ? 6.5 : 4.2))) * (0.28 + inp.fatigue * 0.5)
      : 0;
    const smile = inp.posture === 'celebrate' || inp.reaction === 'victory_fist' || inp.reaction === 'arms_raised' ? 0.85 : 0;
    this.model.setExpression(blink, squint, breath, smile);
  }

  private computeTargets(inp: GaitInputs): void {
    const ind = inp.individualOffset ?? 0;
    const style: RunningStyle = inp.style ?? 'sprint';
    const isSprintBlock = style === 'sprint' || style === 'long_sprint';
    const isWalking = Boolean(
      inp.isWalking || inp.postRaceStage === 'walk_to_apron' || inp.postRaceStage === 'walk_off'
    );
    const hasReaction = Boolean(inp.reaction && inp.reaction !== 'none');
    const effSpeedMs = inp.speedMs ?? (isWalking ? 1.38 : inp.s * (isSprintBlock ? 11.2 : 8.5));

    this.lastMotionState = isWalking
      ? (inp.postRaceStage === 'walk_off' ? 'WALK_OFF' : 'WALK_TO_APRON')
      : resolveMotionState({
          posture: inp.posture,
          style,
          xDist: inp.xDist,
          speedMs: effSpeedMs,
          leanAmount: inp.leanAmount,
          postRaceStage: inp.postRaceStage,
          hasActiveReaction: hasReaction,
        });

    for (const k of POSE_KEYS) this.setTarget(k, 0, 0, 0);

    // Phase 18 — Dynamic Post-Race Recovery & Emotion Poses (strictly static root!)
    if (hasReaction && !isWalking) {
      this.applyPostRacePose(inp.reaction!, inp.time + ind * 5.0);
      return;
    }

    // Genuine bipedal walk cycle for WALK_TO_APRON / WALK_OFF (zero running bounce or sliding!)
    if (isWalking) {
      const legL = evalWalkLeg(inp.phase);
      const legR = evalWalkLeg(inp.phase + 0.5);
      const sway = Math.sin(Math.PI * 2 * inp.phase) * 0.032;
      const twist = Math.sin(Math.PI * 2 * inp.phase) * 0.055;
      this.setTarget('hips', 0, sway, -twist);
      this.setTarget('spine', 0.06 * SIGN.spineLean, -sway * 0.6, twist * 1.1);
      this.setTarget('neck', -0.04 * SIGN.neckLean, 0, -twist * 0.5);
      this.setTarget('leftupleg', legL.hip * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', legL.knee * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftfoot', legL.ankle * SIGN.anklePlantar, 0, 0);
      this.setTarget('rightupleg', legR.hip * SIGN.hipFlex, 0, 0);
      this.setTarget('rightleg', legR.knee * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightfoot', legR.ankle * SIGN.anklePlantar, 0, 0);
      const armSwing = 0.34 * Math.cos(Math.PI * 2 * inp.phase);
      this.setTarget('leftarm', -armSwing * SIGN.shoulderFlex, 0.05 * SIGN.leftArmAdduct, 0);
      this.setTarget('rightarm', armSwing * SIGN.shoulderFlex, 0.05 * SIGN.rightArmAdduct, 0);
      this.setTarget('leftforearm', 0.24 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 0.24 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'relaxed';
      this.tgtDrop = 0.015 + 0.016 * Math.abs(Math.sin(Math.PI * 2 * inp.phase));
      return;
    }

    if (inp.posture === 'stand') {
      const sway = Math.sin(inp.time * 1.3 + ind * 6.2) * 0.018;
      const breath = Math.sin(inp.time * 2.0 + ind * 3.1) * 0.016;
      this.setTarget('hips', 0, sway * 0.5, ind * 0.06 - 0.03);
      this.setTarget('spine', (0.025 + breath) * SIGN.spineLean, sway, 0);
      this.setTarget('neck', -0.02 * SIGN.neckLean, 0, Math.sin(inp.time * 0.65 + ind * 4.0) * 0.06);
      this.setTarget('leftarm', (-0.18 + ind * 0.04) * SIGN.shoulderFlex, 0, 0);
      this.setTarget('rightarm', (-0.18 - ind * 0.03) * SIGN.shoulderFlex, 0, 0);
      this.setTarget('leftforearm', 0.08 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 0.08 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'relaxed';
      this.tgtDrop = 0.0;
      return;
    }

    if (inp.posture === 'marks') {
      if (!isSprintBlock) {
        this.setTarget('spine', 0.32 * 0.6 * SIGN.spineLean, 0, 0);
        this.setTarget('spine1', 0.32 * 0.4 * SIGN.spineLean, 0, 0);
        this.setTarget('neck', -0.22 * SIGN.neckLean, 0, 0);
        this.setTarget('leftupleg', 0.52 * SIGN.hipFlex, 0, 0);
        this.setTarget('leftleg', 0.58 * SIGN.kneeFlex, 0, 0);
        this.setTarget('rightupleg', -0.24 * SIGN.hipFlex, 0, 0);
        this.setTarget('rightleg', 0.36 * SIGN.kneeFlex, 0, 0);
        this.setTarget('leftarm', -0.28 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('rightarm', 0.48 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('leftforearm', 1.32 * SIGN.elbowFlex, 0, 0);
        this.setTarget('rightforearm', 1.32 * SIGN.elbowFlex, 0, 0);
        this.desiredHandPose = 'relaxed';
        this.tgtDrop = 0.07;
        return;
      }

      this.setTarget('spine', 1.56 * 0.55 * SIGN.spineLean, 0, 0);
      this.setTarget('spine1', 1.56 * 0.35 * SIGN.spineLean, 0, 0);
      this.setTarget('neck', -0.70 * SIGN.neckLean, 0, 0);
      this.setTarget('leftupleg', 1.62 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 1.96 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftfoot', 0.36 * SIGN.anklePlantar, 0, 0);
      this.setTarget('rightupleg', 0.96 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightleg', 2.28 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightfoot', 0.44 * SIGN.anklePlantar, 0, 0);
      this.setTarget('leftarm', 1.64 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('rightarm', 1.64 * SIGN.shoulderFlex, 0, 0);
      this.desiredHandPose = 'blocks';
      this.tgtDrop = 0.38;
      return;
    }

    if (inp.posture === 'set') {
      if (!isSprintBlock) {
        this.setTarget('spine', 0.48 * 0.6 * SIGN.spineLean, 0, 0);
        this.setTarget('spine1', 0.48 * 0.4 * SIGN.spineLean, 0, 0);
        this.setTarget('neck', -0.32 * SIGN.neckLean, 0, 0);
        this.setTarget('leftupleg', 0.68 * SIGN.hipFlex, 0, 0);
        this.setTarget('leftleg', 0.80 * SIGN.kneeFlex, 0, 0);
        this.setTarget('rightupleg', -0.34 * SIGN.hipFlex, 0, 0);
        this.setTarget('rightleg', 0.46 * SIGN.kneeFlex, 0, 0);
        this.setTarget('leftarm', -0.42 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('rightarm', 0.62 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('leftforearm', 1.38 * SIGN.elbowFlex, 0, 0);
        this.setTarget('rightforearm', 1.38 * SIGN.elbowFlex, 0, 0);
        this.desiredHandPose = 'distance';
        this.tgtDrop = 0.10;
        return;
      }

      this.setTarget('spine', 1.42 * 0.55 * SIGN.spineLean, 0, 0);
      this.setTarget('spine1', 1.42 * 0.35 * SIGN.spineLean, 0, 0);
      this.setTarget('neck', -0.62 * SIGN.neckLean, 0, 0);
      this.setTarget('leftupleg', 1.42 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 1.60 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftfoot', 0.32 * SIGN.anklePlantar, 0, 0);
      this.setTarget('rightupleg', 0.90 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightleg', 1.08 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightfoot', 0.36 * SIGN.anklePlantar, 0, 0);
      this.setTarget('leftarm', 1.54 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('rightarm', 1.54 * SIGN.shoulderFlex, 0, 0);
      this.desiredHandPose = 'blocks';
      this.tgtDrop = 0.22;
      return;
    }

    // Running: BLOCK_CLEARANCE -> ACCELERATION -> RACE_GAIT -> FINISH_LEAN -> RUN_OUT
    const prof = getBiomechProfile(style, inp.s);
    const effS = inp.posture === 'decel' ? Math.min(inp.s, 0.38) : inp.posture === 'celebrate' ? 0.28 : inp.s;
    const clearFactor = isSprintBlock ? 1.0 - smoothstep(0.0, 3.6, inp.xDist) : 0;
    const legL = evalLeg(inp.phase, Math.max(effS, clearFactor * 0.85), prof);
    const legR = evalLeg(inp.phase + 0.5, Math.max(effS, clearFactor * 0.85), prof);
    const armL = evalArm(inp.phase, Math.max(effS, clearFactor * 0.95), prof);
    const armR = evalArm(inp.phase + 0.5, Math.max(effS, clearFactor * 0.95), prof);

    const leanBlend = inp.posture === 'lean' ? Math.max(inp.leanAmount, 0.85) : inp.leanAmount;
    const accelLean = Math.max(-0.16, Math.min(0.24, (inp.accel ?? 0) * 0.032));
    // Explosive 45° block clearance transitioning smoothly to upright max-velocity by 28m (REF-010!)
    const driveBlend = isSprintBlock ? smoothstep(0, 28, inp.xDist) : smoothstep(0, 10, inp.xDist);
    const baseLean = (isSprintBlock ? lerp(0.84, prof.baseLean, driveBlend) : lerp(0.32, prof.baseLean, driveBlend))
      + clearFactor * 0.14
      + 0.055 * inp.fatigue + accelLean;
    const totalLean = (inp.posture === 'celebrate' ? 0.02 : baseLean) + 0.54 * leanBlend;

    const st = Math.max(0, inp.stumbleTimer ?? 0);
    const stEnv = st > 0 ? Math.min(1, st / 0.45) : 0;
    const stRoll = stEnv * Math.sin(st * 28.0) * 0.16;
    const stPitch = stEnv * 0.22;

    const twist = Math.sin(Math.PI * 2 * (inp.phase - 0.26));
    const indAmp = 0.94 + ind * 0.12;
    const pelvicDrop = (isSprintBlock ? 0.044 : 0.036) * Math.sin(Math.PI * 2 * inp.phase) * (0.4 + 0.6 * effS);
    const headPitchStab = (-0.54 * totalLean - stPitch * 0.45) + 0.022 * effS * Math.cos(Math.PI * 4 * (inp.phase - 0.14));

    this.setTarget('hips', 0, stRoll * 0.35 + pelvicDrop, -prof.hipTwist * indAmp * twist * (0.4 + 0.6 * effS));
    this.setTarget('spine', (totalLean * 0.55 + stPitch) * SIGN.spineLean, stRoll - pelvicDrop * 0.5, prof.spineTwist * indAmp * twist * (0.4 + 0.6 * effS));
    this.setTarget('spine1', totalLean * 0.32 * SIGN.spineLean, stRoll * 0.6 - pelvicDrop * 0.35, prof.spineTwist * 0.45 * twist);
    this.setTarget('neck', headPitchStab * 0.72 * SIGN.neckLean, -stRoll * 0.5, -prof.spineTwist * 0.45 * twist);
    this.setTarget('head', headPitchStab * 0.28 * SIGN.neckLean, 0, -prof.spineTwist * 0.30 * twist);

    const shPitchAmp = (isSprintBlock ? 0.10 : 0.068) * (0.4 + 0.6 * effS);
    const shYawAmp = (isSprintBlock ? 0.12 : 0.078) * (0.4 + 0.6 * effS);
    this.setTarget('leftshoulder', shPitchAmp * twist * SIGN.shoulderFlex, 0, -shYawAmp * twist);
    this.setTarget('rightshoulder', -shPitchAmp * twist * SIGN.shoulderFlex, 0, -shYawAmp * twist);

    // Piston low-shin drive boost on first 2-3 steps out of blocks
    const clearHipBoost = clearFactor * 0.22;
    this.setTarget('leftupleg', (legL.hip + clearHipBoost * Math.max(0, legL.hip)) * SIGN.hipFlex, 0, 0);
    this.setTarget('leftleg', legL.knee * SIGN.kneeFlex, 0, 0);
    this.setTarget('leftfoot', legL.ankle * SIGN.anklePlantar, 0, 0);

    this.setTarget('rightupleg', (legR.hip + clearHipBoost * Math.max(0, legR.hip)) * SIGN.hipFlex, 0, 0);
    this.setTarget('rightleg', legR.knee * SIGN.kneeFlex, 0, 0);
    this.setTarget('rightfoot', legR.ankle * SIGN.anklePlantar, 0, 0);

    if (inp.posture === 'celebrate') {
      this.setTarget('leftarm', -2.55 * SIGN.shoulderFlex * -1, -0.22, 0);
      this.setTarget('rightarm', -2.55 * SIGN.shoulderFlex * -1, 0.22, 0);
      this.setTarget('leftforearm', 0.22 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 0.22 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'fist';
    } else {
      const armBoost = 1.0 + clearFactor * 0.18;
      const armShL = lerp(armL.shoulder * armBoost, -0.65, leanBlend);
      const armShR = lerp(armR.shoulder * armBoost, -0.65, leanBlend);
      const elbL = lerp(armL.elbow, 0.3, leanBlend);
      const elbR = lerp(armR.elbow, 0.3, leanBlend);
      const yawL = lerp(armL.inwardYaw, 0, leanBlend) * SIGN.leftArmInwardYaw;
      const yawR = lerp(armR.inwardYaw, 0, leanBlend) * SIGN.rightArmInwardYaw;
      const tuckL = 0.06 * SIGN.leftArmAdduct * (1 - leanBlend);
      const tuckR = 0.06 * SIGN.rightArmAdduct * (1 - leanBlend);
      this.setTarget('leftarm', armShL * SIGN.shoulderFlex, tuckL, yawL);
      this.setTarget('rightarm', armShR * SIGN.shoulderFlex, tuckR, yawR);
      // V4 PASS 2: Neutral zero-yaw forearm — base mesh already has thumbs forward / palms inward!
      // Bending the elbow naturally puts thumbs UP and palms INWARD with straight relaxed wrists!
      this.setTarget('leftforearm', elbL * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', elbR * SIGN.elbowFlex, 0, 0);
      this.setTarget('lefthand', 0, 0, 0);
      this.setTarget('righthand', 0, 0, 0);
      this.desiredHandPose = prof.handPose;
    }

    const baseDrop = isSprintBlock ? 0.036 + clearFactor * 0.095 : 0.022;
    this.tgtDrop = baseDrop - prof.bounceAmp * effS * Math.max(0, Math.sin(Math.PI * 4 * (inp.phase - 0.14)));
  }

  private applyPostRacePose(reaction: PostRaceReaction, t: number): void {
    const breath = Math.sin(t * 3.8) * 0.04;
    if (reaction === 'victory_fist') {
      this.setTarget('spine', (-0.04 + breath * 0.4) * SIGN.spineLean, 0, 0);
      this.setTarget('rightarm', 2.15 * SIGN.shoulderFlex, 0.14, 0);
      this.setTarget('rightforearm', 0.95 * SIGN.elbowFlex, 0, 0);
      this.setTarget('leftarm', 0.25 * SIGN.shoulderFlex, 0, 0);
      this.desiredHandPose = 'fist';
      this.tgtDrop = 0.0;
    } else if (reaction === 'arms_raised') {
      this.setTarget('spine', -0.08 * SIGN.spineLean, 0, 0);
      this.setTarget('leftarm', 2.55 * SIGN.shoulderFlex, -0.20, 0);
      this.setTarget('rightarm', 2.55 * SIGN.shoulderFlex, 0.20, 0);
      this.setTarget('leftforearm', 0.25 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 0.25 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'open';
      this.tgtDrop = 0.0;
    } else if (reaction === 'hands_on_hips') {
      this.setTarget('spine', (0.14 + breath) * SIGN.spineLean, 0, 0);
      this.setTarget('neck', -0.08 * SIGN.neckLean, 0, 0);
      this.setTarget('leftarm', 0.18 * SIGN.shoulderFlex, -0.45, -0.25);
      this.setTarget('rightarm', 0.18 * SIGN.shoulderFlex, 0.45, 0.25);
      this.setTarget('leftforearm', 1.35 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 1.35 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'relaxed';
      this.tgtDrop = 0.02;
    } else if (reaction === 'hands_on_knees' || reaction === 'distressed_crouch') {
      const lean = reaction === 'distressed_crouch' ? 1.18 : 0.92;
      this.setTarget('spine', (lean * 0.65 + breath * 1.4) * SIGN.spineLean, 0, 0);
      this.setTarget('spine1', (lean * 0.35 + breath) * SIGN.spineLean, 0, 0);
      this.setTarget('neck', -0.34 * SIGN.neckLean, 0, 0);
      this.setTarget('leftupleg', 0.46 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightupleg', 0.46 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 0.42 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightleg', 0.42 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftarm', 0.50 * SIGN.shoulderFlex, 0.14, 0);
      this.setTarget('rightarm', 0.50 * SIGN.shoulderFlex, -0.14, 0);
      this.setTarget('leftforearm', 0.18 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 0.18 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'knees';
      this.tgtDrop = reaction === 'distressed_crouch' ? 0.16 : 0.08;
    } else if (reaction === 'hands_on_head') {
      this.setTarget('spine', (0.08 + breath) * SIGN.spineLean, 0, 0);
      this.setTarget('leftarm', 2.25 * SIGN.shoulderFlex, -0.35, 0);
      this.setTarget('rightarm', 2.25 * SIGN.shoulderFlex, 0.35, 0);
      this.setTarget('leftforearm', 1.45 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 1.45 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'relaxed';
      this.tgtDrop = 0.0;
    } else if (reaction === 'kneel_one') {
      this.setTarget('spine', (0.35 + breath) * SIGN.spineLean, 0, 0);
      this.setTarget('leftupleg', 1.42 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 1.48 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightupleg', 0.25 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightleg', 1.78 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftarm', 0.68 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('rightarm', 0.38 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('leftforearm', 0.72 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'knees';
      this.tgtDrop = 0.44;
    } else if (reaction === 'sit_track') {
      this.setTarget('hips', -0.20, 0, 0);
      this.setTarget('spine', (0.18 + breath) * SIGN.spineLean, 0, 0);
      this.setTarget('leftupleg', 1.52 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 0.52 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightupleg', 1.52 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightleg', 0.52 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftarm', 0.48 * SIGN.shoulderFlex, -0.14, 0);
      this.setTarget('rightarm', 0.48 * SIGN.shoulderFlex, 0.14, 0);
      this.desiredHandPose = 'relaxed';
      this.tgtDrop = 0.72;
    } else if (reaction === 'lie_back') {
      this.setTarget('hips', -1.52, 0, 0);
      this.setTarget('spine', breath * 0.6 * SIGN.spineLean, 0, 0);
      this.setTarget('leftupleg', 0.18 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightupleg', 0.12 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 0.32 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightleg', 0.22 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftarm', -0.25 * SIGN.shoulderFlex, -0.35, 0);
      this.setTarget('rightarm', -0.25 * SIGN.shoulderFlex, 0.35, 0);
      this.desiredHandPose = 'open';
      this.tgtDrop = 0.84;
    } else if (reaction === 'congratulate_partner') {
      this.setTarget('spine', 0.08 * SIGN.spineLean, 0, 0);
      this.setTarget('rightarm', 1.12 * SIGN.shoulderFlex, 0.06, 0);
      this.setTarget('rightforearm', 0.32 * SIGN.elbowFlex, 0, 0);
      this.desiredHandPose = 'open';
      this.tgtDrop = 0.0;
    } else {
      this.setTarget('spine', 0.16 * SIGN.spineLean, 0, 0);
      this.setTarget('neck', 0.18 * SIGN.neckLean, 0, Math.sin(t * 5.2) * 0.22);
      this.desiredHandPose = 'relaxed';
      this.tgtDrop = 0.0;
    }
  }
}
