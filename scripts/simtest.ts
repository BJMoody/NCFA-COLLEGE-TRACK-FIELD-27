import { Rng } from '../src/core/Rng';
import { AIRunner } from '../src/sim/AIRunner';
import {
  clamp,
  createSprintState,
  Foot,
  integrateSprint,
  SprintStats,
  stepPeriod,
  stepPress,
  triggerLean,
} from '../src/sim/SprintPhysics';

const DT = 1 / 120;
const MAX_T = 30;

function runBot(
  stats: SprintStats,
  reaction: number,
  errFn: (rng: Rng) => number,
  seed: number,
  pressAfterFirst = true,
  leanAt = 99.0
) {
  const rng = new Rng(seed);
  const st = createSprintState();
  let nextPress = reaction;
  let foot: Foot = 'L';
  let firstDone = false;

  while (st.t < MAX_T && !st.finished) {
    if (st.t >= nextPress && (!firstDone || pressAfterFirst)) {
      stepPress(st, foot, st.t, 0);
      foot = foot === 'L' ? 'R' : 'L';
      firstDone = true;
      const p = stepPeriod(st.v, st.x);
      const err = clamp(errFn(rng), -0.45, 0.45);
      nextPress = st.t + p * (1 + err);
    }
    if (leanAt > 0 && !st.leanUsed && st.x >= leanAt) {
      triggerLean(st);
    }
    integrateSprint(st, stats, DT, 0);
  }
  return st;
}

const playerStats: SprintStats = { vmax: 11.35, tau: 1.25, endurance: 0.72 };

let ok = true;
function check(label: string, pass: boolean, detail: string) {
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${label}: ${detail}`);
  if (!pass) ok = false;
}

// (a) Perfect bot: 9.95 - 10.45 s
const perfect = runBot(playerStats, 0.14, () => 0, 101);
check(
  'Perfect bot (9.95-10.45s)',
  perfect.finished && perfect.officialTime! >= 9.95 && perfect.officialTime! <= 10.45,
  `official=${perfect.officialTime?.toFixed(2)}s raw=${perfect.finishTime?.toFixed(4)}s steps=${perfect.stepCount} vmax=${playerStats.vmax}`
);

// (b) Average bot: err ~ N(0, 0.2), 10.6 - 11.4 s (median of 5 seeds)
const avgTimes: number[] = [];
for (let s = 0; s < 5; s++) {
  const st = runBot(playerStats, 0.16, (r) => r.gaussian(0, 0.2), 200 + s * 17);
  avgTimes.push(st.officialTime ?? 99);
}
avgTimes.sort((a, b) => a - b);
const avgMedian = avgTimes[2];
check(
  'Average bot median (10.6-11.4s)',
  avgMedian >= 10.6 && avgMedian <= 11.4,
  `median=${avgMedian.toFixed(2)}s all=[${avgTimes.map((x) => x.toFixed(2)).join(', ')}]`
);

// (c) No presses after first step: never finishes in 30s
const coast = runBot(playerStats, 0.14, () => 0, 301, false, -1);
check(
  'Single-step coast (DNF in 30s)',
  !coast.finished && coast.x < 100,
  `finished=${coast.finished} x=${coast.x.toFixed(2)}m v=${coast.v.toFixed(2)}m/s`
);

// (d) Varsity AI field (7 runners): all between 10.1 and 11.2 s
const rng = new Rng(4242);
const aiTimes: number[] = [];
for (let i = 0; i < 7; i++) {
  const ai = new AIRunner(rng, 'varsity', 0);
  const st = createSprintState();
  while (st.t < MAX_T && !st.finished) {
    ai.update(st, rng, 0);
    integrateSprint(st, ai.stats, DT, 0);
  }
  aiTimes.push(st.officialTime ?? 99);
}
const allInRange = aiTimes.every((t) => t >= 10.1 && t <= 11.2);
check(
  'Varsity AI field (all 10.1-11.2s)',
  allInRange,
  `times=[${aiTimes.map((x) => x.toFixed(2)).join(', ')}]`
);

declare const process: { exit(code: number): never };

if (!ok) {
  process.exit(1);
}
