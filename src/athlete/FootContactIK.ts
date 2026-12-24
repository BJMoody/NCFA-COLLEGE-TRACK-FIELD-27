/**
 * V3 World-Space Stance-Foot Locking & Ground-Contact IK.
 * Holds planted feet stationary relative to the track during stance windows so runners
 * never skate on straights or curves, while releasing cleanly into aerial flight phases.
 */
import * as THREE from 'three';
import { AthleteModel } from './AthleteModel';
import { evalStanceWeight, getStanceTiming, RunningStyle } from './MotionGraph';

export const SOLE_CLEARANCE_Y = 0.002;
export const ANKLE_HEIGHT_ABOVE_SOLE = 0.072;

export interface FootContactTelemetry {
  inStanceL: boolean;
  inStanceR: boolean;
  flightActive: boolean;
  leftDriftM: number;
  rightDriftM: number;
  lowestSoleY: number;
  leftAnchor: THREE.Vector3;
  rightAnchor: THREE.Vector3;
  leftTarget: THREE.Vector3;
  rightTarget: THREE.Vector3;
  leftWeight: number;
  rightWeight: number;
}

/**
 * Pure headless stance-anchor helper shared with `scripts/motiontest.ts`.
 * Tracks world-space XZ foot pinning and computes post-IK clamped residual drift.
 */
export class StancePinState {
  wasInStance = false;
  anchorX = 0;
  anchorZ = 0;
  lastErrorM = 0;

  reset(): void {
    this.wasInStance = false;
    this.anchorX = 0;
    this.anchorZ = 0;
    this.lastErrorM = 0;
  }

  update(
    inStance: boolean,
    rawWorldX: number,
    rawWorldZ: number,
    hipWorldX: number,
    hipWorldZ: number,
    maxHorizontalReach: number
  ): { targetX: number; targetZ: number; driftAfterClamp: number } {
    if (!inStance) {
      this.wasInStance = false;
      this.lastErrorM = 0;
      return { targetX: rawWorldX, targetZ: rawWorldZ, driftAfterClamp: 0 };
    }
    if (!this.wasInStance) {
      this.wasInStance = true;
      this.anchorX = rawWorldX;
      this.anchorZ = rawWorldZ;
    }

    const dx = this.anchorX - hipWorldX;
    const dz = this.anchorZ - hipWorldZ;
    const dist = Math.hypot(dx, dz);
    let tx = this.anchorX;
    let tz = this.anchorZ;
    if (dist > maxHorizontalReach && dist > 1e-5) {
      const s = maxHorizontalReach / dist;
      tx = hipWorldX + dx * s;
      tz = hipWorldZ + dz * s;
    }
    const err = Math.hypot(tx - this.anchorX, tz - this.anchorZ);
    this.lastErrorM = err;
    return { targetX: tx, targetZ: tz, driftAfterClamp: err };
  }
}

export class FootContactTracker {
  private readonly pinL = new StancePinState();
  private readonly pinR = new StancePinState();
  private readonly tmpL = new THREE.Vector3();
  private readonly tmpR = new THREE.Vector3();
  private readonly hipPos = new THREE.Vector3();
  private readonly kneePole = new THREE.Vector3();
  private readonly tgtL = new THREE.Vector3();
  private readonly tgtR = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly right = new THREE.Vector3();

  readonly telemetry: FootContactTelemetry = {
    inStanceL: false,
    inStanceR: false,
    flightActive: false,
    leftDriftM: 0,
    rightDriftM: 0,
    lowestSoleY: SOLE_CLEARANCE_Y,
    leftAnchor: new THREE.Vector3(),
    rightAnchor: new THREE.Vector3(),
    leftTarget: new THREE.Vector3(),
    rightTarget: new THREE.Vector3(),
    leftWeight: 0,
    rightWeight: 0,
  };

  reset(): void {
    this.pinL.reset();
    this.pinR.reset();
    this.telemetry.inStanceL = false;
    this.telemetry.inStanceR = false;
    this.telemetry.flightActive = false;
    this.telemetry.leftDriftM = 0;
    this.telemetry.rightDriftM = 0;
    this.telemetry.leftWeight = 0;
    this.telemetry.rightWeight = 0;
  }

  /**
   * Solve world-space stance-foot locking after FK gait pose has been applied.
   */
  apply(
    model: AthleteModel,
    phase: number,
    style: RunningStyle,
    speedNorm: number,
    speedMs: number,
    isWalking: boolean,
    headingRad: number
  ): FootContactTelemetry {
    const tel = this.telemetry;
    if (model.isFallback || speedMs < 0.25) {
      this.reset();
      model.enforceFloorContact(SOLE_CLEARANCE_Y);
      tel.lowestSoleY = Math.max(SOLE_CLEARANCE_Y, Math.min(model.getFootWorldY('left'), model.getFootWorldY('right')) - ANKLE_HEIGHT_ABOVE_SOLE);
      return tel;
    }

    const timing = getStanceTiming(style, speedNorm, isWalking);
    const stL = evalStanceWeight(phase, 0.0, timing.stanceDuration, timing.blendMargin);
    const stR = evalStanceWeight(phase, 0.5, timing.stanceDuration, timing.blendMargin);

    model.root.updateMatrixWorld(true);
    model.getBoneWorldPosition('leftfoot', this.tmpL);
    model.getBoneWorldPosition('rightfoot', this.tmpR);
    model.getBoneWorldPosition('hips', this.hipPos);

    // Compute forward & lateral direction on track curve or straightaway
    this.fwd.set(Math.cos(headingRad), 0, -Math.sin(headingRad));
    this.right.set(Math.sin(headingRad), 0, Math.cos(headingRad));

    // Max comfortable horizontal reach relative to hip so legs never pop or hyperextend
    const legReach = Math.max(0.45, Math.min(0.68, this.hipPos.y * 0.62));
    const maxHoriz = isWalking ? Math.min(0.52, legReach) : legReach;

    // Slight heel-to-toe target height curve inside stance window
    const ankleYFor = (progress: number) =>
      SOLE_CLEARANCE_Y + ANKLE_HEIGHT_ABOVE_SOLE + (isWalking ? Math.sin(progress * Math.PI) * 0.012 : Math.max(0, progress - 0.65) * 0.055);

    const resL = this.pinL.update(stL.inStance, this.tmpL.x, this.tmpL.z, this.hipPos.x, this.hipPos.z, maxHoriz);
    const resR = this.pinR.update(stR.inStance, this.tmpR.x, this.tmpR.z, this.hipPos.x, this.hipPos.z, maxHoriz);

    if (stL.inStance && stL.weight > 0.01) {
      this.tgtL.set(resL.targetX, ankleYFor(stL.progress), resL.targetZ);
      this.kneePole.copy(this.fwd).addScaledVector(this.right, -0.08).add(new THREE.Vector3(0, 0.28, 0));
      model.solveTwoBoneIK('leftupleg', 'leftleg', 'leftfoot', this.tgtL, this.kneePole, stL.weight * 0.92);
      tel.leftAnchor.set(this.pinL.anchorX, SOLE_CLEARANCE_Y, this.pinL.anchorZ);
      tel.leftTarget.copy(this.tgtL);
    }
    if (stR.inStance && stR.weight > 0.01) {
      this.tgtR.set(resR.targetX, ankleYFor(stR.progress), resR.targetZ);
      this.kneePole.copy(this.fwd).addScaledVector(this.right, 0.08).add(new THREE.Vector3(0, 0.28, 0));
      model.solveTwoBoneIK('rightupleg', 'rightleg', 'rightfoot', this.tgtR, this.kneePole, stR.weight * 0.92);
      tel.rightAnchor.set(this.pinR.anchorX, SOLE_CLEARANCE_Y, this.pinR.anchorZ);
      tel.rightTarget.copy(this.tgtR);
    }

    // Clamp floor so swing or drive feet never sink under y=0
    model.enforceFloorContact(SOLE_CLEARANCE_Y);

    // Measure actual post-IK foot positions for honest drift telemetry
    model.root.updateMatrixWorld(true);
    model.getBoneWorldPosition('leftfoot', this.tmpL);
    model.getBoneWorldPosition('rightfoot', this.tmpR);

    tel.inStanceL = stL.inStance;
    tel.inStanceR = stR.inStance;
    tel.flightActive = !stL.inStance && !stR.inStance && !isWalking;
    tel.leftWeight = stL.weight;
    tel.rightWeight = stR.weight;
    tel.leftDriftM = stL.inStance && stL.weight > 0.65
      ? Math.hypot(this.tmpL.x - this.pinL.anchorX, this.tmpL.z - this.pinL.anchorZ)
      : 0;
    tel.rightDriftM = stR.inStance && stR.weight > 0.65
      ? Math.hypot(this.tmpR.x - this.pinR.anchorX, this.tmpR.z - this.pinR.anchorZ)
      : 0;
    tel.lowestSoleY = Math.min(this.tmpL.y, this.tmpR.y) - ANKLE_HEIGHT_ABOVE_SOLE;
    return tel;
  }
}
