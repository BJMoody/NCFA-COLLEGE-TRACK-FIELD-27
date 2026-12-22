import { PostureName } from '../sim/Recorder';
import { AthleteModel, BoneKey, SIGN } from './AthleteModel';

export type RunningStyle = 'sprint' | 'distance';

export interface GaitInputs {
  posture: PostureName;
  /** Distinct biomechanics profile for sprints vs distance events */
  style?: RunningStyle;
  /** Stride cycle phase in [0, 1): 0 = left foot strike, 0.5 = right foot strike */
  phase: number;
  /** Normalized speed [0..1] */
  s: number;
  /** Distance down the track (meters) for drive-to-upright transition */
  xDist: number;
  /** 0..1 tape-dip lean blend */
  leanAmount: number;
  /** 0..1 fatigue / lactic form breakdown */
  fatigue: number;
  /** Elapsed time for subtle idle sway / breathing */
  time: number;
  /** Physical acceleration (dv/dt in m/s^2) for momentum lean */
  accel?: number;
  /** Remaining stumble recovery timer (0..0.45s) for Euphoria-style balance wobble */
  stumbleTimer?: number;
}

interface JointEuler {
  pitch: number;
  roll: number;
  yaw: number;
}

const POSE_KEYS: readonly BoneKey[] = [
  'hips',
  'spine',
  'spine1',
  'spine2',
  'neck',
  'head',
  'leftshoulder',
  'rightshoulder',
  'leftarm',
  'leftforearm',
  'rightarm',
  'rightforearm',
  'leftupleg',
  'leftleg',
  'leftfoot',
  'rightupleg',
  'rightleg',
  'rightfoot',
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Smooth circular Gaussian bump wrapped on [0, 1). */
function wrappedBump(p: number, center: number, width: number): number {
  let d = p - center;
  if (d > 0.5) d -= 1;
  if (d < -0.5) d += 1;
  const u = d / width;
  return Math.exp(-u * u);
}

/**
 * Sprint leg cycle: textbook track sprinting mechanics!
 * - Lead leg (p ~ 0.74): high knee drive (+1.32 hip) with BENT knee (1.35 rad) so shin hangs
 *   cleanly vertical beneath the knee (classic A-position — NO straight-leg goose-stepping!).
 * - Trail leg (p ~ 0.26): full rear triple-extension (-0.65 hip, straight ~0.18 knee, +0.45 plantarflex).
 * - Recovery (p ~ 0.50): heel tucked tightly under glute (2.25 rad peak knee flexion).
 */
function evalSprintLeg(phi: number, s: number): { hip: number; knee: number; ankle: number } {
  const p = ((phi % 1) + 1) % 1;
  const w = 0.25 + 0.75 * s;
  const rearExt = -0.65 * w * wrappedBump(p, 0.26, 0.18);
  const frontDrive = 1.32 * w * wrappedBump(p, 0.74, 0.22);
  const hip = rearExt + frontDrive + 0.04 * s;

  // Knee: tucked high in recovery (0.50), STILL bent ~1.35 rad in A-position (0.74), extending cleanly at strike (0.04) & push-off (0.26)
  const recoveryTuck = (1.15 + 1.05 * s) * wrappedBump(p, 0.5, 0.17);
  const frontBent = (0.75 + 0.55 * s) * wrappedBump(p, 0.76, 0.16);
  const contactAbsorb = 0.22 * wrappedBump(p, 0.06, 0.07);
  const knee = Math.min(2.3, 0.16 + Math.max(recoveryTuck, frontBent) + contactAbsorb);

  // Ankle: toe-off push (+0.45), dorsiflexed cocked foot in A-position (-0.32)
  const ankle = 0.45 * w * wrappedBump(p, 0.26, 0.1) - 0.32 * w * wrappedBump(p, 0.74, 0.16);
  return { hip, knee, ankle };
}

/**
 * Sprint arm cycle ("cheek to hip"): crisp athletic ~90° elbows at front, driving straight
 * forward/backward with inward shoulder rotation so hands travel hip-to-lip (never swinging out!).
 */
function evalSprintArm(phi: number, s: number): { shoulder: number; elbow: number; inwardYaw: number } {
  const p = ((phi % 1) + 1) % 1;
  const w = 0.25 + 0.75 * s;
  // Crisp piston-like back-and-forth swing ("cheek to hip")
  const fwd = 1.25 * w * wrappedBump(p, 0.26, 0.22);
  const back = -0.95 * w * wrappedBump(p, 0.74, 0.22);
  const shoulder = fwd + back;
  const swing01 = (Math.cos(Math.PI * 2 * (p - 0.26)) + 1) * 0.5;
  const elbow = lerp(1.08, 1.58, swing01) * (0.72 + 0.28 * s);
  const inwardYaw = lerp(0.08, 0.30, swing01) * w;
  return { shoulder, elbow, inwardYaw };
}

/**
 * Distance leg cycle: smooth economical mid-distance stride — knee stays bent beneath the hip
 * on forward swing (no marching/goose-step!), lower heel recovery than sprints, compact push-off.
 */
function evalDistanceLeg(phi: number, s: number): { hip: number; knee: number; ankle: number } {
  const p = ((phi % 1) + 1) % 1;
  const kickBoost = s > 0.78 ? (s - 0.78) * 1.4 : 0;
  const w = Math.min(1.15, 0.38 + 0.62 * s + kickBoost * 0.35);

  const rearExt = -0.44 * w * wrappedBump(p, 0.28, 0.19);
  const frontDrive = 0.78 * w * wrappedBump(p, 0.74, 0.22);
  const hip = rearExt + frontDrive + 0.03;

  // Keep front swing knee clearly bent (~1.05 rad) so shin drops naturally beneath the knee
  const recoveryTuck = (0.9 + 0.75 * Math.min(1, s + kickBoost * 0.3)) * wrappedBump(p, 0.52, 0.18);
  const frontBent = (0.68 + 0.35 * s) * wrappedBump(p, 0.76, 0.17);
  const contactAbsorb = 0.2 * wrappedBump(p, 0.06, 0.08);
  const knee = Math.min(1.85, 0.18 + Math.max(recoveryTuck, frontBent) + contactAbsorb);

  const ankle = 0.28 * w * wrappedBump(p, 0.28, 0.11) - 0.18 * w * wrappedBump(p, 0.72, 0.17);
  return { hip, knee, ankle };
}

/**
 * Distance arm cycle: relaxed low "hip-to-lip" drive — back hand sweeps down low to graze
 * the hip pocket with an open athletic elbow (~64°), rising smoothly to ~85° at lip/chin level.
 */
function evalDistanceArm(phi: number, s: number): { shoulder: number; elbow: number; inwardYaw: number } {
  const p = ((phi % 1) + 1) % 1;
  const kickBoost = s > 0.78 ? (s - 0.78) * 1.1 : 0;
  const w = Math.min(1.2, 0.38 + 0.62 * s + kickBoost * 0.3);

  const fwd = 0.76 * w * wrappedBump(p, 0.26, 0.22);
  const back = -0.58 * w * wrappedBump(p, 0.74, 0.22);
  const shoulder = fwd + back;

  const swing01 = (Math.cos(Math.PI * 2 * (p - 0.26)) + 1) * 0.5;
  const elbow = lerp(1.12, 1.48, swing01);
  const inwardYaw = lerp(0.03, 0.26, swing01) * w;
  return { shoulder, elbow, inwardYaw };
}

export class ProceduralGait {
  private readonly current = new Map<BoneKey, JointEuler>();
  private readonly target = new Map<BoneKey, JointEuler>();
  private curDrop = 0;
  private tgtDrop = 0;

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

  snap(inputs: GaitInputs): void {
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
  }

  private computeTargets(inp: GaitInputs): void {
    // Arm adduction is now baked into LeftArm/RightArm rest quaternions in AthleteModel.ts,
    // so roll = 0 produces pure sagittal back-and-forth arm swing!
    const isDistance = inp.style === 'distance';

    for (const k of POSE_KEYS) this.setTarget(k, 0, 0, 0);

    if (inp.posture === 'stand') {
      const sway = Math.sin(inp.time * 1.4) * 0.015;
      const breath = Math.sin(inp.time * 2.1) * 0.014;
      this.setTarget('spine', (0.02 + breath) * SIGN.spineLean, sway, 0);
      this.setTarget('neck', -0.02 * SIGN.neckLean, 0, Math.sin(inp.time * 0.7) * 0.04);
      this.setTarget('leftarm', 0.02 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('rightarm', 0.02 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('leftforearm', 0.04 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 0.04 * SIGN.elbowFlex, 0, 0);
      this.tgtDrop = 0.0;
      return;
    }

    if (inp.posture === 'marks') {
      if (isDistance) {
        this.setTarget('spine', 0.28 * 0.6 * SIGN.spineLean, 0, 0);
        this.setTarget('spine1', 0.28 * 0.4 * SIGN.spineLean, 0, 0);
        this.setTarget('neck', -0.18 * SIGN.neckLean, 0, 0);
        this.setTarget('leftupleg', 0.48 * SIGN.hipFlex, 0, 0);
        this.setTarget('leftleg', 0.55 * SIGN.kneeFlex, 0, 0);
        this.setTarget('rightupleg', -0.22 * SIGN.hipFlex, 0, 0);
        this.setTarget('rightleg', 0.35 * SIGN.kneeFlex, 0, 0);
        this.setTarget('leftarm', -0.25 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('rightarm', 0.42 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('leftforearm', 1.28 * SIGN.elbowFlex, 0, 0);
        this.setTarget('rightforearm', 1.28 * SIGN.elbowFlex, 0, 0);
        this.tgtDrop = 0.06;
        return;
      }

      this.setTarget('spine', 1.32 * 0.55 * SIGN.spineLean, 0, 0);
      this.setTarget('spine1', 1.32 * 0.35 * SIGN.spineLean, 0, 0);
      this.setTarget('neck', -0.58 * SIGN.neckLean, 0, 0);
      this.setTarget('leftupleg', 1.5 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 1.85 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftfoot', 0.25 * SIGN.anklePlantar, 0, 0);
      this.setTarget('rightupleg', 0.96 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightleg', 2.15 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightfoot', 0.35 * SIGN.anklePlantar, 0, 0);
      this.setTarget('leftarm', 1.42 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('rightarm', 1.42 * SIGN.shoulderFlex, 0, 0);
      this.tgtDrop = 0.48;
      return;
    }

    if (inp.posture === 'set') {
      if (isDistance) {
        this.setTarget('spine', 0.48 * 0.6 * SIGN.spineLean, 0, 0);
        this.setTarget('spine1', 0.48 * 0.4 * SIGN.spineLean, 0, 0);
        this.setTarget('neck', -0.3 * SIGN.neckLean, 0, 0);
        this.setTarget('leftupleg', 0.65 * SIGN.hipFlex, 0, 0);
        this.setTarget('leftleg', 0.78 * SIGN.kneeFlex, 0, 0);
        this.setTarget('rightupleg', -0.32 * SIGN.hipFlex, 0, 0);
        this.setTarget('rightleg', 0.45 * SIGN.kneeFlex, 0, 0);
        this.setTarget('leftarm', -0.4 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('rightarm', 0.6 * SIGN.shoulderFlex, 0, 0);
        this.setTarget('leftforearm', 1.38 * SIGN.elbowFlex, 0, 0);
        this.setTarget('rightforearm', 1.38 * SIGN.elbowFlex, 0, 0);
        this.tgtDrop = 0.1;
        return;
      }

      this.setTarget('spine', 1.24 * 0.55 * SIGN.spineLean, 0, 0);
      this.setTarget('spine1', 1.24 * 0.35 * SIGN.spineLean, 0, 0);
      this.setTarget('neck', -0.54 * SIGN.neckLean, 0, 0);
      this.setTarget('leftupleg', 1.32 * SIGN.hipFlex, 0, 0);
      this.setTarget('leftleg', 1.52 * SIGN.kneeFlex, 0, 0);
      this.setTarget('leftfoot', 0.22 * SIGN.anklePlantar, 0, 0);
      this.setTarget('rightupleg', 0.82 * SIGN.hipFlex, 0, 0);
      this.setTarget('rightleg', 1.02 * SIGN.kneeFlex, 0, 0);
      this.setTarget('rightfoot', 0.28 * SIGN.anklePlantar, 0, 0);
      this.setTarget('leftarm', 1.28 * SIGN.shoulderFlex, 0, 0);
      this.setTarget('rightarm', 1.28 * SIGN.shoulderFlex, 0, 0);
      this.tgtDrop = 0.3;
      return;
    }

    // Running / lean / decel / celebrate
    const effS = inp.posture === 'decel' ? Math.min(inp.s, 0.35) : inp.posture === 'celebrate' ? 0.28 : inp.s;
    const legL = isDistance ? evalDistanceLeg(inp.phase, effS) : evalSprintLeg(inp.phase, effS);
    const legR = isDistance ? evalDistanceLeg(inp.phase + 0.5, effS) : evalSprintLeg(inp.phase + 0.5, effS);
    const armL = isDistance ? evalDistanceArm(inp.phase, effS) : evalSprintArm(inp.phase, effS);
    const armR = isDistance ? evalDistanceArm(inp.phase + 0.5, effS) : evalSprintArm(inp.phase + 0.5, effS);

    const leanBlend = inp.posture === 'lean' ? Math.max(inp.leanAmount, 0.85) : inp.leanAmount;
    const accelLean = Math.max(-0.18, Math.min(0.22, (inp.accel ?? 0) * 0.032));
    const baseLean = isDistance
      ? 0.16 + 0.04 * inp.fatigue + (effS > 0.82 ? 0.06 : 0) + accelLean * 0.5
      : lerp(0.68, 0.24, smoothstep(0, 30, inp.xDist)) + 0.06 * inp.fatigue + accelLean;
    const totalLean = (inp.posture === 'celebrate' ? 0.02 : baseLean) + 0.55 * leanBlend;

    // Euphoria-style reactive stumble balance wobble
    const st = Math.max(0, inp.stumbleTimer ?? 0);
    const stEnv = st > 0 ? Math.min(1, st / 0.45) : 0;
    const stRoll = stEnv * Math.sin(st * 28.0) * 0.18;
    const stPitch = stEnv * 0.24;

    const twist = Math.sin(Math.PI * 2 * (inp.phase - 0.26));
    const spineTwistAmp = isDistance ? 0.055 : 0.12;
    const hipTwistAmp = isDistance ? 0.045 : 0.10;
    const pelvicDrop = (isDistance ? 0.032 : 0.04) * Math.sin(Math.PI * 2 * inp.phase) * (0.35 + 0.65 * effS);
    const bounceVel = isDistance ? 0.018 : 0.032;
    const headPitchStab = (-0.52 * totalLean - stPitch * 0.5) + bounceVel * effS * Math.cos(Math.PI * 4 * (inp.phase - 0.14));

    this.setTarget('hips', 0, stRoll * 0.35 + pelvicDrop, -hipTwistAmp * twist * (0.35 + 0.65 * effS));
    this.setTarget('spine', (totalLean * 0.55 + stPitch) * SIGN.spineLean, stRoll - pelvicDrop * 0.5, spineTwistAmp * twist * (0.35 + 0.65 * effS));
    this.setTarget('spine1', totalLean * 0.32 * SIGN.spineLean, stRoll * 0.6 - pelvicDrop * 0.35, spineTwistAmp * 0.45 * twist);
    this.setTarget('neck', headPitchStab * 0.72 * SIGN.neckLean, -stRoll * 0.5, -spineTwistAmp * 0.45 * twist);
    this.setTarget('head', headPitchStab * 0.28 * SIGN.neckLean, 0, -spineTwistAmp * 0.35 * twist);

    // Subtle clavicle / shoulder counter-swing opposite the hips
    const shPitchAmp = (isDistance ? 0.05 : 0.09) * (0.35 + 0.65 * effS);
    const shYawAmp = (isDistance ? 0.06 : 0.11) * (0.35 + 0.65 * effS);
    this.setTarget('leftshoulder', shPitchAmp * twist * SIGN.shoulderFlex, 0, -shYawAmp * twist);
    this.setTarget('rightshoulder', -shPitchAmp * twist * SIGN.shoulderFlex, 0, -shYawAmp * twist);

    this.setTarget('leftupleg', legL.hip * SIGN.hipFlex, 0, 0);
    this.setTarget('leftleg', legL.knee * SIGN.kneeFlex, 0, 0);
    this.setTarget('leftfoot', legL.ankle * SIGN.anklePlantar, 0, 0);

    this.setTarget('rightupleg', legR.hip * SIGN.hipFlex, 0, 0);
    this.setTarget('rightleg', legR.knee * SIGN.kneeFlex, 0, 0);
    this.setTarget('rightfoot', legR.ankle * SIGN.anklePlantar, 0, 0);

    if (inp.posture === 'celebrate') {
      this.setTarget('leftarm', -2.55 * SIGN.shoulderFlex * -1, -0.22, 0);
      this.setTarget('rightarm', -2.55 * SIGN.shoulderFlex * -1, 0.22, 0);
      this.setTarget('leftforearm', 0.2 * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', 0.2 * SIGN.elbowFlex, 0, 0);
    } else {
      const armShL = lerp(armL.shoulder, -0.65, leanBlend);
      const armShR = lerp(armR.shoulder, -0.65, leanBlend);
      const elbL = lerp(armL.elbow, 0.3, leanBlend);
      const elbR = lerp(armR.elbow, 0.3, leanBlend);
      const yawL = lerp(armL.inwardYaw, 0, leanBlend) * SIGN.leftArmInwardYaw;
      const yawR = lerp(armR.inwardYaw, 0, leanBlend) * SIGN.rightArmInwardYaw;
      // Subtle ribcage elbow tuck keeps arms tight beside the body (never swinging out)
      const tuckL = 0.06 * SIGN.leftArmAdduct * (1 - leanBlend);
      const tuckR = 0.06 * SIGN.rightArmAdduct * (1 - leanBlend);

      this.setTarget('leftarm', armShL * SIGN.shoulderFlex, tuckL, yawL);
      this.setTarget('rightarm', armShR * SIGN.shoulderFlex, tuckR, yawR);
      this.setTarget('leftforearm', elbL * SIGN.elbowFlex, 0, 0);
      this.setTarget('rightforearm', elbR * SIGN.elbowFlex, 0, 0);
    }

    // Distinct vertical flight bounce: athletic double-peak per cycle
    const bounceAmp = isDistance ? 0.042 : 0.085;
    const baseDrop = isDistance ? 0.025 : 0.04;
    this.tgtDrop = baseDrop - bounceAmp * effS * Math.max(0, Math.sin(Math.PI * 4 * (inp.phase - 0.14)));
  }
}
