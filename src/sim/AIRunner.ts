import { Rng } from '../core/Rng';
import { DIFFICULTY_TABLE, Difficulty } from '../game/data';
import {
  clamp,
  Foot,
  SprintState,
  SprintStats,
  stepPeriod,
  stepPress,
  triggerLean,
} from './SprintPhysics';

export class AIRunner {
  readonly stats: SprintStats;
  readonly reactionTime: number;
  readonly bias: number;
  readonly timingSd: number;
  readonly willLean: boolean;
  readonly leanX: number;
  private nextPressT: number;
  private nextFoot: Foot;

  constructor(rng: Rng, difficulty: Difficulty, gunT = 0) {
    const cfg = DIFFICULTY_TABLE[difficulty];
    this.stats = {
      vmax: rng.range(cfg.vmaxMin, cfg.vmaxMax),
      tau: rng.range(1.15, 1.4),
      endurance: rng.range(0.5, 0.9),
    };
    this.reactionTime = clamp(rng.gaussian(0.145, 0.018), 0.11, 0.22);
    this.bias = rng.range(-0.03, 0.03);
    this.timingSd = cfg.timingSd;
    this.willLean = rng.next() < 0.7;
    this.leanX = rng.range(98.5, 99.4);
    this.nextPressT = gunT + this.reactionTime;
    this.nextFoot = rng.next() < 0.5 ? 'L' : 'R';
  }

  reset(gunT: number): void {
    this.nextPressT = gunT + this.reactionTime;
  }

  update(state: SprintState, rng: Rng, gunT = 0): boolean {
    if (state.finished || state.dq) return false;
    let stepped = false;

    if (state.t >= this.nextPressT) {
      stepPress(state, this.nextFoot, state.t, gunT);
      this.nextFoot = this.nextFoot === 'L' ? 'R' : 'L';
      const period = stepPeriod(state.v, state.x);
      const err = clamp(rng.gaussian(this.bias, this.timingSd), -0.45, 0.45);
      this.nextPressT = state.t + period * (1 + err);
      stepped = true;
    }

    if (this.willLean && !state.leanUsed && state.x >= this.leanX) {
      triggerLean(state);
    }

    return stepped;
  }
}
