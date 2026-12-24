import { Rng } from '../src/core/Rng';
import { DEFAULT_SETTINGS, EVENTS } from '../src/game/data';
import { AIRunner } from '../src/sim/AIRunner';
import {
  createDistanceState,
  DistanceControls,
  DistanceStats,
  integrateDistance,
} from '../src/sim/DistancePhysics';
import { selectPostRaceReaction } from '../src/sim/PostRaceBehaviour';
import { Race } from '../src/sim/Race';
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
  leanAt = 99.0,
  dt = DT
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
    integrateSprint(st, stats, dt, 0);
  }
  return st;
}

function runDistanceBot(
  distance: number,
  baseSpeed: number,
  effort: number,
  dt = 1 / 60,
  maxT = 1200,
  stopAtX?: number
) {
  const st = createDistanceState(1, 0, 15, 0.8);
  st.started = true;
  st.targetEffort = effort;
  const stats: DistanceStats = { baseSpeed, fitness: 1.01, kickPower: 0.85 };
  const ctrl: DistanceControls = { effortUp: false, effortDown: false, laneOut: false, laneIn: false, surge: false };
  while (st.t < maxT && !st.finished) {
    if (stopAtX != null && st.x >= stopAtX) break;
    integrateDistance(st, stats, ctrl, distance, dt, false);
  }
  return st;
}

const playerStats: SprintStats = { vmax: 11.35, tau: 1.25, endurance: 0.72 };

let ok = true;
function check(label: string, pass: boolean, detail: string) {
  console.log(`${pass ? 'PASS' : 'FAIL'} | ${label}: ${detail}`);
  if (!pass) ok = false;
}

// 1. Original 100m Sprint checks
const perfect = runBot(playerStats, 0.14, () => 0, 101);
check(
  '100m Perfect bot (9.95-10.45s)',
  perfect.finished && perfect.officialTime! >= 9.95 && perfect.officialTime! <= 10.45,
  `official=${perfect.officialTime?.toFixed(2)}s raw=${perfect.finishTime?.toFixed(4)}s steps=${perfect.stepCount} vmax=${playerStats.vmax}`
);

const avgTimes: number[] = [];
for (let s = 0; s < 5; s++) {
  const st = runBot(playerStats, 0.16, (r) => r.gaussian(0, 0.2), 200 + s * 17);
  avgTimes.push(st.officialTime ?? 99);
}
avgTimes.sort((a, b) => a - b);
const avgMedian = avgTimes[2];
check(
  '100m Average bot median (10.6-11.4s)',
  avgMedian >= 10.6 && avgMedian <= 11.4,
  `median=${avgMedian.toFixed(2)}s all=[${avgTimes.map((x) => x.toFixed(2)).join(', ')}]`
);

const coast = runBot(playerStats, 0.14, () => 0, 301, false, -1);
check(
  '100m Single-step coast (DNF in 30s)',
  !coast.finished && coast.x < 100,
  `finished=${coast.finished} x=${coast.x.toFixed(2)}m v=${coast.v.toFixed(2)}m/s`
);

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
check(
  '100m Varsity AI field (all 10.1-11.2s)',
  aiTimes.every((t) => t >= 10.1 && t <= 11.2),
  `times=[${aiTimes.map((x) => x.toFixed(2)).join(', ')}]`
);

// 2. Distance / Long-Sprint realistic collegiate finish times
const d400 = runDistanceBot(400, EVENTS['400m'].baseSpeed, 0.85, 1 / 60, 120);
check('400m collegiate time (44-53s)', d400.finished && d400.officialTime! >= 44 && d400.officialTime! <= 53, `time=${d400.officialTime?.toFixed(2)}s`);

const d800 = runDistanceBot(800, EVENTS['800m'].baseSpeed, 0.78, 1 / 60, 240);
check('800m collegiate time (103-122s)', d800.finished && d800.officialTime! >= 103 && d800.officialTime! <= 122, `time=${d800.officialTime?.toFixed(2)}s`);

const d1500 = runDistanceBot(1500, EVENTS['1500m'].baseSpeed, 0.76, 1 / 60, 400);
check('1500m collegiate time (215-250s)', d1500.finished && d1500.officialTime! >= 215 && d1500.officialTime! <= 250, `time=${d1500.officialTime?.toFixed(2)}s`);

const d5000 = runDistanceBot(5000, EVENTS['5000m'].baseSpeed, 0.74, 1 / 60, 1200);
check('5000m collegiate time (780-910s)', d5000.finished && d5000.officialTime! >= 780 && d5000.officialTime! <= 910, `time=${d5000.officialTime?.toFixed(2)}s`);

// 3. Phase 20 Stamina Integrity
const idleSt = createDistanceState(1, 0, 15, 0.8);
for (let k = 0; k < 300; k++) {
  integrateDistance(idleSt, { baseSpeed: 6.45, fitness: 0.78, kickPower: 0.75 }, { effortUp: false, effortDown: false, laneOut: false, laneIn: false, surge: true }, 1500, 1 / 60, false);
}
check('Phase 20 zero idle drain before gun', idleSt.stamina === 1.0 && idleSt.accumulatedFatigue === 0.0, `stamina=${idleSt.stamina.toFixed(3)} fatigue=${idleSt.accumulatedFatigue.toFixed(3)}`);

const open400Cruise = runDistanceBot(1500, EVENTS['1500m'].baseSpeed, 0.72, 1 / 60, 120, 400);
const open400Hot = runDistanceBot(1500, EVENTS['1500m'].baseSpeed, 1.0, 1 / 60, 120, 400);
check(
  'Phase 20 1500m opening 400m stamina > 0.72',
  open400Cruise.stamina > 0.72,
  `cruiseStamina=${open400Cruise.stamina.toFixed(3)} fat=${open400Cruise.accumulatedFatigue.toFixed(3)}`
);
check(
  'Phase 20 overpacing drains faster than cruise',
  open400Hot.stamina < open400Cruise.stamina - 0.1,
  `hot=${open400Hot.stamina.toFixed(3)} vs cruise=${open400Cruise.stamina.toFixed(3)}`
);

// 4. Frame-rate independence (30 / 60 / 120 Hz)
const s30 = runBot(playerStats, 0.14, () => 0, 505, true, 99.0, 1 / 30);
const s60 = runBot(playerStats, 0.14, () => 0, 505, true, 99.0, 1 / 60);
const s120 = runBot(playerStats, 0.14, () => 0, 505, true, 99.0, 1 / 120);
const sSpread = Math.max(s30.finishTime!, s60.finishTime!, s120.finishTime!) - Math.min(s30.finishTime!, s60.finishTime!, s120.finishTime!);
check('100m frame-rate independence (< 0.15s)', sSpread < 0.15, `30=${s30.finishTime?.toFixed(3)} 60=${s60.finishTime?.toFixed(3)} 120=${s120.finishTime?.toFixed(3)} spread=${sSpread.toFixed(4)}s`);

const dist30 = runDistanceBot(1500, EVENTS['1500m'].baseSpeed, 0.76, 1 / 30, 400);
const dist60 = runDistanceBot(1500, EVENTS['1500m'].baseSpeed, 0.76, 1 / 60, 400);
const dist120 = runDistanceBot(1500, EVENTS['1500m'].baseSpeed, 0.76, 1 / 120, 400);
const dSpread = Math.max(dist30.finishTime!, dist60.finishTime!, dist120.finishTime!) - Math.min(dist30.finishTime!, dist60.finishTime!, dist120.finishTime!);
check('1500m frame-rate independence (< 1.0s)', dSpread < 1.0, `30=${dist30.finishTime?.toFixed(2)} 60=${dist60.finishTime?.toFixed(2)} 120=${dist120.finishTime?.toFixed(2)} spread=${dSpread.toFixed(4)}s`);

// 5. Phase 10 Strict-DQ integrity (NEVER fabricate rankings for unfinished runners!)
const dqRace = new Race({ ...DEFAULT_SETTINGS, eventId: '100m', rules: 'strict' }, 999, null);
dqRace.player.state.dq = true;
const dqRows = dqRace.buildResults();
const playerDqOk = dqRows.some((r) => r.isPlayer && r.dq && r.place === null && r.officialTime === null);
const aiDnfOk = dqRows.filter((r) => !r.isPlayer).every((r) => r.dnf && !r.dq && r.place === null && r.officialTime === null);
check('Phase 10 strict-DQ no fabricated ranks', playerDqOk && aiDnfOk && dqRows.length === 8, `playerDQ=${playerDqOk} aiAllDNF=${aiDnfOk}`);

// 6. Phase 18 Post-race determinism & variety
const reactions = new Set<string>();
for (let i = 0; i < 8; i++) {
  const res = selectPostRaceReaction({
    seed: 2027,
    runnerIndex: i,
    lane: i + 1,
    place: i + 1,
    isPB: i === 0,
    fatigue: 0.4 + i * 0.075,
    eventDistance: 1500,
    allowRareDistress: true,
    traits: { expressiveness: 0.35 + (i % 4) * 0.2, recoveryStyle: i % 3 === 0 ? 'seated' : 'bent', social: 0.55 },
  });
  reactions.add(res.reaction);
}
check('Phase 18 post-race varied deterministic reactions', reactions.size >= 3, `unique=${reactions.size} [${[...reactions].join(', ')}]`);

// 7. 400m Authentic Starting-Block Sequence & Two-Turn Stagger Integrity
const race400 = new Race({ ...DEFAULT_SETTINGS, eventId: '400m', venueId: 'franklin', rules: 'strict' }, 4001, null);
const blocksOk = race400.usesBlocks && race400.runners.length === 8;
const staggersAsc = race400.runners.every((r, idx) => idx === 0 || r.distState.staggerCourse > race400.runners[idx - 1].distState.staggerCourse);
race400.fireGun();
const playerWaitsForLaunch = !race400.player.distState.started;
const launched = race400.playerBlockLaunch(0.165);
check(
  '400m starting blocks & two-turn stagger sequence',
  blocksOk && staggersAsc && playerWaitsForLaunch && launched && race400.player.distState.reaction === 0.165,
  `usesBlocks=${race400.usesBlocks} staggersAsc=${staggersAsc} launched=${launched} rt=${race400.player.distState.reaction}`
);

declare const process: { exit(code: number): never };

if (!ok) {
  process.exit(1);
}
