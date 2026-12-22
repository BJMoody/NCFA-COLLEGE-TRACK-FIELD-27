/**
 * Fixed 60 Hz ring-buffer recorder for 8 runners.
 * Stores [x, phase, speedNorm, leanAmount, postureCode, fatigue] per runner.
 */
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
  x: number;
  phase: number;
  s: number;
  leanAmount: number;
  posture: PostureName;
  fatigue: number;
}

const FIELDS = 6;
const RUNNERS = 8;
const STRIDE = RUNNERS * FIELDS;

export class Recorder {
  readonly rateHz = 60;
  readonly capacitySec = 25;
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
      this.buffer[o + 1] = s.phase;
      this.buffer[o + 2] = s.s;
      this.buffer[o + 3] = s.leanAmount;
      this.buffer[o + 4] = POSTURE_CODES[s.posture];
      this.buffer[o + 5] = s.fatigue;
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

    // Binary search for bounding frame indices in [0, count-1]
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
      dst.x = this.buffer[o0] + (this.buffer[o1] - this.buffer[o0]) * alpha;

      // Wrap-safe phase interpolation
      let dp = this.buffer[o1 + 1] - this.buffer[o0 + 1];
      if (dp < -0.5) dp += 1;
      if (dp > 0.5) dp -= 1;
      dst.phase = (this.buffer[o0 + 1] + dp * alpha + 1) % 1;

      dst.s = this.buffer[o0 + 2] + (this.buffer[o1 + 2] - this.buffer[o0 + 2]) * alpha;
      dst.leanAmount = this.buffer[o0 + 3] + (this.buffer[o1 + 3] - this.buffer[o0 + 3]) * alpha;
      const code = Math.round(this.buffer[o0 + 4]);
      dst.posture = CODE_TO_POSTURE[code] ?? 'run';
      dst.fatigue = this.buffer[o0 + 5] + (this.buffer[o1 + 5] - this.buffer[o0 + 5]) * alpha;
    }

    return true;
  }
}
