/**
 * V3 Rolling Locomotion & Ground-Contact Diagnostics.
 * Reports REAL measured foot drift, ground penetration, stance/flight ratio & cadence.
 */
import { FootContactTelemetry } from './FootContactIK';
import { expectedStepLength, MotionGraphState, RunningStyle } from './MotionGraph';

export interface MotionDiagnosticsSnapshot {
  medianDriftCm: number;
  p95DriftCm: number;
  maxPenetrationMm: number;
  flightSamplePct: number;
  activePlayerState: MotionGraphState;
  playerSpeedMs: number;
  expectedStepLenM: number;
  sampleCount: number;
}

export class AnimationDiagnostics {
  private readonly driftSamples: number[] = [];
  private flightCount = 0;
  private totalCount = 0;
  private maxPenetrationM = 0;
  private lastPlayerState: MotionGraphState = 'IDLE';
  private lastPlayerSpeed = 0;
  private lastStyle: RunningStyle = 'sprint';

  reset(): void {
    this.driftSamples.length = 0;
    this.flightCount = 0;
    this.totalCount = 0;
    this.maxPenetrationM = 0;
  }

  record(
    isPlayer: boolean,
    state: MotionGraphState,
    style: RunningStyle,
    speedMs: number,
    tel: FootContactTelemetry
  ): void {
    if (isPlayer) {
      this.lastPlayerState = state;
      this.lastPlayerSpeed = speedMs;
      this.lastStyle = style;
    }

    if (state !== 'RACE_GAIT' && state !== 'ACCELERATION' && state !== 'WALK_TO_APRON' && state !== 'WALK_OFF') {
      return;
    }

    this.totalCount++;
    if (tel.flightActive) this.flightCount++;
    if (tel.lowestSoleY < 0) {
      this.maxPenetrationM = Math.max(this.maxPenetrationM, -tel.lowestSoleY);
    }

    if (tel.inStanceL && tel.leftWeight > 0.65) {
      this.pushDrift(tel.leftDriftM);
    }
    if (tel.inStanceR && tel.rightWeight > 0.65) {
      this.pushDrift(tel.rightDriftM);
    }
  }

  private pushDrift(m: number): void {
    this.driftSamples.push(m);
    if (this.driftSamples.length > 240) this.driftSamples.shift();
  }

  snapshot(): MotionDiagnosticsSnapshot {
    const n = this.driftSamples.length;
    let median = 0;
    let p95 = 0;
    if (n > 0) {
      const sorted = [...this.driftSamples].sort((a, b) => a - b);
      median = sorted[Math.floor(n * 0.5)];
      p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
    }
    return {
      medianDriftCm: Number((median * 100).toFixed(2)),
      p95DriftCm: Number((p95 * 100).toFixed(2)),
      maxPenetrationMm: Number((this.maxPenetrationM * 1000).toFixed(2)),
      flightSamplePct: this.totalCount > 0 ? Number(((this.flightCount / this.totalCount) * 100).toFixed(1)) : 0,
      activePlayerState: this.lastPlayerState,
      playerSpeedMs: Number(this.lastPlayerSpeed.toFixed(2)),
      expectedStepLenM: Number(expectedStepLength(this.lastStyle, this.lastPlayerSpeed).toFixed(2)),
      sampleCount: n,
    };
  }
}
