/**
 * Pure TypeScript 100m sprint physics model (zero Three.js imports).
 * Shared directly between the live game and the headless calibration test.
 */

export type Foot = 'L' | 'R';
export type StepGrade = 'START' | 'PERFECT' | 'GOOD' | 'EARLY' | 'LATE' | 'BAD' | 'STUMBLE';

export interface SprintStats {
  /** Top-end velocity ceiling (m/s), ~10.6 - 11.9 */
  vmax: number;
  /** Acceleration time constant (s), ~1.10 - 1.45 */
  tau: number;
  /** Speed-endurance rating (0..1) */
  endurance: number;
}

export interface StepResult {
  grade: StepGrade;
  quality: number;
  err: number;
  reaction?: number;
}

export interface SprintState {
  x: number;
  v: number;
  t: number;
  lastStepT: number;
  lastFoot: Foot | null;
  rhythm: number;
  fatigue: number;
  form: number;
  started: boolean;
  reaction: number | null;
  leanT: number;
  leanUsed: boolean;
  leanOffset: number;
  finished: boolean;
  finishTime: number | null;
  officialTime: number | null;
  stepCount: number;
  /** Stride cycle phase in [0, 1): 0 = left foot strike, 0.5 = right foot strike. */
  phase: number;
  dq: boolean;
  lastGrade: StepGrade | null;
  lastErr: number;
  accel: number;
  stumbleTimer: number;
}

export const FINISH_LINE_X = 100;
export const TORSO_OFFSET = 0.12;
export const LEAN_DURATION = 0.45;
export const LEAN_PEAK_OFFSET = 0.25;

// Tuned constants (see scripts/simtest.ts calibration targets)
export const RHYTHM_FLOOR = 0.78;
export const RHYTHM_SPAN = 0.22;
export const FATIGUE_PENALTY = 0.075;
export const FATIGUE_START_X = 50;
export const FATIGUE_RATE = 0.09;

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function stepLen(v: number, x: number): number {
  const base = clamp(0.95 + 0.125 * v, 1.0, 2.45);
  const accelFactor = x < 10 ? 0.75 + 0.025 * x : 1.0;
  return base * accelFactor;
}

export function stepPeriod(v: number, x: number): number {
  return clamp(stepLen(v, x) / Math.max(v, 2.2), 0.19, 0.42);
}

export function createSprintState(): SprintState {
  return {
    x: 0,
    v: 0,
    t: 0,
    lastStepT: 0,
    lastFoot: null,
    rhythm: 0.6,
    fatigue: 0,
    form: 1,
    started: false,
    reaction: null,
    leanT: -1,
    leanUsed: false,
    leanOffset: 0,
    finished: false,
    finishTime: null,
    officialTime: null,
    stepCount: 0,
    phase: 0,
    dq: false,
    lastGrade: null,
    lastErr: 0,
    accel: 0,
    stumbleTimer: 0,
  };
}

export function officialFATTime(rawTime: number): number {
  return Math.ceil(rawTime * 100 - 1e-9) / 100;
}

/**
 * Evaluate a foot press at simulation time `pressTime` (seconds since gun).
 */
export function stepPress(
  state: SprintState,
  foot: Foot,
  pressTime: number,
  gunT = 0
): StepResult {
  if (state.dq) {
    return { grade: 'BAD', quality: 0, err: 0 };
  }

  // First step after the gun records reaction time
  if (!state.started) {
    state.started = true;
    const reaction = pressTime - gunT;
    state.reaction = reaction;
    state.lastStepT = pressTime;
    state.lastFoot = foot;
    state.stepCount = 1;
    state.lastGrade = 'START';
    state.lastErr = 0;

    // Explosive block clearance boost on quick reaction
    if (reaction < 0.16 && reaction >= 0.1) {
      state.v = Math.max(state.v, 1.2);
    } else if (reaction >= 0.16) {
      state.v = Math.max(state.v, 0.85);
    }
    return { grade: 'START', quality: 1.0, err: 0, reaction };
  }

  // Same foot twice in a row -> stumble penalty
  if (state.lastFoot === foot) {
    state.rhythm *= 0.7;
    state.v *= 0.97;
    state.form = Math.max(0.4, state.form - 0.12);
    state.stumbleTimer = 0.45;
    state.lastStepT = pressTime;
    state.stepCount++;
    state.lastGrade = 'STUMBLE';
    state.lastErr = 0;
    return { grade: 'STUMBLE', quality: 0.1, err: 0 };
  }

  const period = stepPeriod(state.v, state.x);
  const expectedT = state.lastStepT + period;
  const err = (pressTime - expectedT) / period;
  const absErr = Math.abs(err);

  let grade: StepGrade;
  let quality: number;
  if (absErr <= 0.12) {
    grade = 'PERFECT';
    quality = 1.0;
  } else if (absErr <= 0.28) {
    grade = 'GOOD';
    quality = 0.75;
  } else if (absErr <= 0.5) {
    grade = err < 0 ? 'EARLY' : 'LATE';
    quality = 0.4;
  } else {
    grade = 'BAD';
    quality = 0.15;
    state.form = Math.max(0.4, state.form - 0.08);
  }

  state.rhythm = 0.82 * state.rhythm + 0.18 * quality;
  state.lastStepT = pressTime;
  state.lastFoot = foot;
  state.stepCount++;
  state.lastGrade = grade;
  state.lastErr = err;

  return { grade, quality, err };
}

export function triggerLean(state: SprintState): boolean {
  if (!state.started || state.finished || state.leanUsed || state.dq) return false;
  state.leanUsed = true;
  state.leanT = 0;
  if (state.x < 95) {
    state.v *= 0.985; // Too early lean penalty
  }
  return true;
}

/**
 * Integrate one fixed simulation step `dt` seconds.
 * Returns true on the exact step the runner's torso crosses 100m.
 */
export function integrateSprint(
  state: SprintState,
  stats: SprintStats,
  dt: number,
  wind = 0
): boolean {
  const prevT = state.t;
  const prevV = state.v;
  const prevTorso = state.x + TORSO_OFFSET + state.leanOffset;
  state.t += dt;
  if (state.stumbleTimer > 0) state.stumbleTimer = Math.max(0, state.stumbleTimer - dt);

  if (state.dq) {
    state.v = Math.max(0, state.v - 3.5 * dt);
    state.x += state.v * dt;
  state.accel = (state.v - prevV) / Math.max(1e-4, dt);
    return false;
  }

  if (!state.started) {
    return false;
  }

  const period = stepPeriod(state.v, state.x);
  const driving = state.t - state.lastStepT < 1.6 * period;

  if (state.finished) {
    // Smooth post-finish deceleration
    state.v = Math.max(0, state.v - 2.6 * dt);
    state.x += state.v * dt;
  state.accel = (state.v - prevV) / Math.max(1e-4, dt);
    if (state.leanT >= 0 && state.leanT <= LEAN_DURATION) {
      state.leanT += dt;
      state.leanOffset = LEAN_PEAK_OFFSET * Math.sin(Math.PI * clamp(state.leanT / LEAN_DURATION, 0, 1));
    } else {
      state.leanOffset *= Math.max(0, 1 - dt * 5);
    }
    state.phase = (state.phase + (state.v / Math.max(stepLen(state.v, state.x) * 2, 1.8)) * dt) % 1;
    return false;
  }

  const vEff =
    stats.vmax *
    (1 + 0.006 * wind) *
    (RHYTHM_FLOOR + RHYTHM_SPAN * state.rhythm) *
    (1 - FATIGUE_PENALTY * state.fatigue) *
    (0.9 + 0.1 * state.form);

  if (driving && state.v < vEff) {
    const effTau = stats.tau / (0.55 + 0.45 * state.rhythm);
    state.v += ((vEff - state.v) / effTau) * dt;
  } else if (driving && state.v > vEff) {
    state.v -= ((state.v - vEff) / 1.5) * dt;
  } else if (!driving) {
    state.v = Math.max(0, state.v - 2.2 * dt);
  }

  if (state.x > FATIGUE_START_X) {
    state.fatigue = clamp(state.fatigue + dt * FATIGUE_RATE * (1.3 - stats.endurance), 0, 1);
  }

  state.form = Math.min(1, state.form + 0.05 * dt);

  if (state.leanT >= 0 && state.leanT <= LEAN_DURATION) {
    state.leanOffset = LEAN_PEAK_OFFSET * Math.sin(Math.PI * clamp(state.leanT / LEAN_DURATION, 0, 1));
    state.v = Math.max(0, state.v - 0.9 * dt);
    state.leanT += dt;
  } else if (state.leanT > LEAN_DURATION) {
    state.leanOffset = 0;
  }

  state.x += state.v * dt;
  state.accel = (state.v - prevV) / Math.max(1e-4, dt);

  // Advance continuous visual phase smoothly between foot strikes
  const cycleSpeed = state.v / Math.max(stepLen(state.v, state.x) * 2, 1.6);
  state.phase = (state.phase + cycleSpeed * dt) % 1;

  const newTorso = state.x + TORSO_OFFSET + state.leanOffset;
  if (!state.finished && newTorso >= FINISH_LINE_X) {
    const denom = newTorso - prevTorso;
    const alpha = denom > 1e-6 ? clamp((FINISH_LINE_X - prevTorso) / denom, 0, 1) : 1;
    const exactT = prevT + alpha * dt;
    state.finished = true;
    state.finishTime = exactT;
    state.officialTime = officialFATTime(exactT);
    return true;
  }

  return false;
}
