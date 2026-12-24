/**
 * Fixed 60 Hz ring-buffer recorder for 8 runners (V3 Curve & Pack Aware).
 * Stores 13 fields per runner so 400m/800m/1500m/5000m replays match live world paths exactly!
 */
import { CODE_TO_REACTION, PostRaceReaction, REACTION_CODES } from './PostRaceBehaviour';

export const POSTURE_CODES = {
  stand: 0,
  marks: 1,
  set: 2,
  run: 3,
  lean: 4,
  decel: 5,
  celebrate: 6,
} as const;

export type PostureName = keyof typeof POSTURE_CODES;

const CODE_TO_POSTURE: PostureName[] = [
  'stand',
  'marks',
  'set',
  'run',
  'lean',
  'decel',
  'celebrate',
];

export interface RecordedRunnerSample {
  /** Course distance along track (meters) */
  x: number;
  /** Authoritative world X coordinate (meters) */
  worldX: number;
  /** Authoritative world Z coordinate (meters) */
  worldZ: number;
  /** Wrap-safe facing heading (radians) */
  heading: number;
  /** Curve inward lean bank (radians) */
  curveBank: number;
  /** Continuous lane coordinate (1..8) */
  laneFloat: number;
  /** Stride cycle phase [0, 1) */
  phase: number;
  /** Normalized speed [0..1] */
  s: number;
  /** Physical speed (m/s) */
  speedMs: number;
  leanAmount: number;
  posture: PostureName;
  fatigue: number;
  reaction: PostRaceReaction;
}

export function createEmptyRunnerSample(): RecordedRunnerSample {
  return {
    x: 0,
    worldX: 0,
    worldZ: 0,
    heading: 0,
    curveBank: 0,
    laneFloat: 1,
    phase: 0,
    s: 0,
    speedMs: 0,
    leanAmount: 0,
    posture: 'run',
    fatigue: 0,
    reaction: 'none',
  };
}

const FIELDS = 13;
const RUNNERS = 8;
const STRIDE = RUNNERS * FIELDS;

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export class Recorder {
  readonly rateHz = 60;
  readonly capacitySec = 30;
  readonly maxFrames: number;
  private readonly buffer: Float32Array;
  private readonly times: Float32Array;
  private writeIdx = 0;
  private count = 0;
  private nextSampleT = 0;

  constructor() {
    this.maxFrames = this.rateHz * this.capacitySec;
    this.buffer = new Float32Array(this.maxFrames * STRIDE);
    this.times = new Float32Array(this.maxFrames);
  }

  reset(): void {
    this.writeIdx = 0;
    this.count = 0;
    this.nextSampleT = 0;
  }

  get frameCount(): number {
    return this.count;
  }

  maybeRecord(simTime: number, samples: readonly RecordedRunnerSample[]): void {
    if (simTime < this.nextSampleT) return;
    this.nextSampleT = simTime + 1 / this.rateHz;
    this.record(simTime, samples);
  }

  record(simTime: number, samples: readonly RecordedRunnerSample[]): void {
    const slot = this.writeIdx;
    this.times[slot] = simTime;
    const base = slot * STRIDE;
    for (let r = 0; r < RUNNERS; r++) {
      const s = samples[r];
      const o = base + r * FIELDS;
      if (!s) continue;
      this.buffer[o + 0] = s.x;
      this.buffer[o + 1] = s.worldX;
      this.buffer[o + 2] = s.worldZ;
      this.buffer[o + 3] = s.heading;
      this.buffer[o + 4] = s.curveBank;
      this.buffer[o + 5] = s.laneFloat;
      this.buffer[o + 6] = s.phase;
      this.buffer[o + 7] = s.s;
      this.buffer[o + 8] = s.speedMs;
      this.buffer[o + 9] = s.leanAmount;
      this.buffer[o + 10] = POSTURE_CODES[s.posture];
      this.buffer[o + 11] = s.fatigue;
      this.buffer[o + 12] = REACTION_CODES[s.reaction];
    }
    this.writeIdx = (slot + 1) % this.maxFrames;
    if (this.count < this.maxFrames) this.count++;
  }

  sample(simTime: number, out: RecordedRunnerSample[]): boolean {
    if (this.count < 2) return false;

    const oldestSlot = (this.writeIdx - this.count + this.maxFrames) % this.maxFrames;
    const oldestT = this.times[oldestSlot];
    const newestSlot = (this.writeIdx - 1 + this.maxFrames) % this.maxFrames;
    const newestT = this.times[newestSlot];

    const targetT = Math.max(oldestT, Math.min(newestT, simTime));

    let lo = 0;
    let hi = this.count - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      const midT = this.times[(oldestSlot + mid) % this.maxFrames];
      if (midT <= targetT) lo = mid;
      else hi = mid;
    }

    const s0 = (oldestSlot + lo) % this.maxFrames;
    const s1 = (oldestSlot + hi) % this.maxFrames;
    const t0 = this.times[s0];
    const t1 = this.times[s1];
    const alpha = t1 > t0 ? (targetT - t0) / (t1 - t0) : 0;

    const b0 = s0 * STRIDE;
    const b1 = s1 * STRIDE;

    for (let r = 0; r < RUNNERS; r++) {
      const o0 = b0 + r * FIELDS;
      const o1 = b1 + r * FIELDS;
      const dst = out[r];
      dst.x = this.buffer[o0 + 0] + (this.buffer[o1 + 0] - this.buffer[o0 + 0]) * alpha;
      dst.worldX = this.buffer[o0 + 1] + (this.buffer[o1 + 1] - this.buffer[o0 + 1]) * alpha;
      dst.worldZ = this.buffer[o0 + 2] + (this.buffer[o1 + 2] - this.buffer[o0 + 2]) * alpha;
      dst.heading = lerpAngle(this.buffer[o0 + 3], this.buffer[o1 + 3], alpha);
      dst.curveBank = this.buffer[o0 + 4] + (this.buffer[o1 + 4] - this.buffer[o0 + 4]) * alpha;
      dst.laneFloat = this.buffer[o0 + 5] + (this.buffer[o1 + 5] - this.buffer[o0 + 5]) * alpha;

      // Wrap-safe phase interpolation
      let dp = this.buffer[o1 + 6] - this.buffer[o0 + 6];
      if (dp < -0.5) dp += 1;
      if (dp > 0.5) dp -= 1;
      dst.phase = (this.buffer[o0 + 6] + dp * alpha + 1) % 1;

      dst.s = this.buffer[o0 + 7] + (this.buffer[o1 + 7] - this.buffer[o0 + 7]) * alpha;
      dst.speedMs = this.buffer[o0 + 8] + (this.buffer[o1 + 8] - this.buffer[o0 + 8]) * alpha;
      dst.leanAmount = this.buffer[o0 + 9] + (this.buffer[o1 + 9] - this.buffer[o0 + 9]) * alpha;
      const pCode = Math.round(this.buffer[o0 + 10]);
      dst.posture = CODE_TO_POSTURE[pCode] ?? 'run';
      dst.fatigue = this.buffer[o0 + 11] + (this.buffer[o1 + 11] - this.buffer[o0 + 11]) * alpha;
      const rCode = Math.round(this.buffer[o0 + 12]);
      dst.reaction = CODE_TO_REACTION[rCode] ?? 'none';
    }

    return true;
  }
}
