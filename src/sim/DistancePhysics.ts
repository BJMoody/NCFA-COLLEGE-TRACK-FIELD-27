/**
 * Pure TypeScript distance racing model (800m, 1500m, 5000m) — zero Three.js imports.
 * Tactical effort pacing, lane breaking, drafting behind other runners, and finishing kick.
 */
import { clamp, officialFATTime } from './SprintPhysics';
import { LANE1_CURVE_R, laneCurveRadius } from '../world/Track';

export interface DistanceStats {
  /** Event-calibrated sustainable cruise speed (m/s) */
  baseSpeed: number;
  /** Individual aerobic rating factor (~0.94..1.06) */
  fitness: number;
  /** Finishing kick power multiplier (0.5..1.0) */
  kickPower: number;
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
  t: number;
  laneFloat: number;
  staggerCourse: number;
  breakDistance: number;
  actualMeters: number;
  extraMeters: number;
  targetEffort: number;
  stamina: number;
  kickReserve: number;
  surging: boolean;
  drafting: boolean;
  fatigue: number;
  phase: number;
  started: boolean;
  reaction: number | null;
  finished: boolean;
  finishTime: number | null;
  officialTime: number | null;
  dq: boolean;
}

export interface DistanceAIConfig {
  targetLane: number;
  earlyEffort: number;
  midEffort: number;
  kickDistance: number;
  kickEffort: number;
}

export function createDistanceState(
  startLane: number,
  staggerCourse = 0,
  breakDistance = 15
): DistanceState {
  return {
    x: staggerCourse,
    v: 0,
    t: 0,
    laneFloat: startLane,
    staggerCourse,
    breakDistance,
    actualMeters: 0,
    extraMeters: 0,
    targetEffort: 0.72,
    stamina: 1.0,
    kickReserve: 1.0,
    surging: false,
    drafting: false,
    fatigue: 0,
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
      if (ahead >= 0.8 && ahead <= 2.6 && Math.abs(b.laneFloat - a.laneFloat) <= 0.7) {
        a.drafting = true;
        break;
      }
    }
  }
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
  state.t += dt;

  if (state.dq) {
    state.v = Math.max(0, state.v - 3 * dt);
    return false;
  }

  if (!state.started) {
    return false;
  }

  if (state.finished) {
    state.surging = false;
    state.v = Math.max(0, state.v - 1.9 * dt);
    state.x += state.v * dt;
    const strideLen = clamp(1.3 + state.v * 0.14, 1.3, 2.2);
    state.phase = (state.phase + (state.v / (strideLen * 2)) * dt) % 1;
    return false;
  }

  // Effort adjustments (W/S or Up/Down)
  if (controls.effortUp) state.targetEffort = clamp(state.targetEffort + dt * 0.48, 0.4, 1.0);
  if (controls.effortDown) state.targetEffort = clamp(state.targetEffort - dt * 0.48, 0.4, 1.0);

  // Lane breaking & positioning (locked to assigned lane until the breakline!)
  if (state.x >= state.breakDistance) {
    if (controls.laneOut) state.laneFloat = clamp(state.laneFloat + dt * 1.45, 1.06, 7.6);
    if (controls.laneIn) state.laneFloat = clamp(state.laneFloat - dt * 1.45, 1.06, 7.6);
  }

  // Surge / Kick
  const wantsSurge = controls.surge && state.kickReserve > 0.04;
  state.surging = wantsSurge;
  const surgeBoost = wantsSurge ? 1.12 + 0.04 * stats.kickPower : 1.0;

  // Stamina drain calibrated across event distance
  const raceSecEst = eventDistance / stats.baseSpeed;
  const baseDrain = 1 / Math.max(30, raceSecEst * 1.28);
  const effortFactor = 0.55 + Math.pow(state.targetEffort, 1.9) * 1.05;
  const draftMult = state.drafting ? 0.82 : 1.0;
  const surgeDrain = wantsSurge ? 0.13 : 0.0;

  state.stamina = clamp(state.stamina - (baseDrain * effortFactor * draftMult + surgeDrain * 0.25) * dt, 0, 1);
  if (wantsSurge) {
    state.kickReserve = clamp(state.kickReserve - 0.18 * dt, 0, 1);
  } else {
    state.kickReserve = clamp(state.kickReserve + 0.025 * (1 - state.targetEffort) * dt, 0, 1);
  }
  state.fatigue = clamp(1 - state.stamina * 0.92, 0, 1);

  const staminaCap = 0.78 + 0.22 * Math.sqrt(state.stamina);
  const targetV =
    stats.baseSpeed *
    stats.fitness *
    (0.68 + 0.36 * state.targetEffort) *
    surgeBoost *
    staminaCap;

  const accelRate = targetV > state.v ? 2.2 : 1.8;
  state.v += (targetV - state.v) * Math.min(1, accelRate * dt);

  // Outside lanes on curves physically travel farther (ratio < 1 slows course progress!)
  const groundStep = state.v * dt;
  const curveRatio = onCurve ? Math.min(1.0, LANE1_CURVE_R / laneCurveRadius(state.laneFloat)) : 1.0;
  const courseStep = groundStep * curveRatio;
  state.actualMeters += groundStep;
  state.x += courseStep;
  // Only tally wasted extra distance after the breakline (pre-break stagger is already compensated!)
  if (state.x >= state.breakDistance) {
    state.extraMeters += Math.max(0, groundStep - courseStep);
  }

  // Smooth continuous distance stride phase
  const strideLen = clamp(1.15 + state.v * 0.135, 1.2, 2.15);
  state.phase = (state.phase + (state.v / (strideLen * 2)) * dt) % 1;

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
  if (progress < 0.2) desiredEffort = ai.earlyEffort;
  else if (kickNow) desiredEffort = ai.kickEffort;

  // Smooth break to target rail lane after breakline (stay tight on curves to minimize extra distance)
  const laneErr = state.x >= state.breakDistance ? ai.targetLane - state.laneFloat : 0;

  return {
    effortUp: state.targetEffort < desiredEffort - 0.02,
    effortDown: state.targetEffort > desiredEffort + 0.02,
    laneOut: laneErr > 0.06,
    laneIn: laneErr < -0.06,
    surge: kickNow && remaining < ai.kickDistance * 0.65 && state.kickReserve > 0.12,
  };
}
