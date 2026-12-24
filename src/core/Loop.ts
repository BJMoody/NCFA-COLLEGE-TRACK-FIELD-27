/**
 * Fixed-timestep simulation loop (60 Hz default, 6-step = 100ms catch-up budget)
 * so simulation time tracks 1.00x real time accurately even at ~20-30 FPS and stays
 * deterministic across 30 / 60 / 120 Hz display refresh rates.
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
    fixedHz = 60,
    maxSteps = 6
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

    const frameDt = Math.min(0.1, Math.max(0, (now - this.lastPerf) / 1000));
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
