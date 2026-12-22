/**
 * Fixed-timestep simulation loop (120 Hz default) with clamped accumulator
 * and variable-rate render callback.
 */
export class Loop {
  readonly fixedDt: number;
  private readonly maxSteps: number;
  private rafId = 0;
  private running = false;
  private lastPerf = 0;
  private accumulator = 0;

  constructor(
    private readonly onStep: (dt: number) => void,
    private readonly onRender: (frameDt: number, nowPerf: number) => void,
    fixedHz = 120,
    maxSteps = 5
  ) {
    this.fixedDt = 1 / fixedHz;
    this.maxSteps = maxSteps;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastPerf = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    const frameDt = Math.min(0.05, Math.max(0, (now - this.lastPerf) / 1000));
    this.lastPerf = now;
    this.accumulator += frameDt;

    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSteps) {
      this.onStep(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === this.maxSteps) {
      this.accumulator = 0;
    }

    this.onRender(frameDt, now);
  };
}
