/**
 * Headless V3 Locomotion, Contact-Lock, Post-Race & Curve Replay Verification Suite.
 * Run with: npm run motiontest
 */
import {
  evalStanceWeight,
  expectedStepLength,
  getStanceTiming,
  resolveMotionState,
  RunningStyle,
  walkPhaseStep,
} from '../src/athlete/MotionGraph';
import { StancePinState } from '../src/athlete/FootContactIK';
import {
  createPostRaceState,
  isPostRaceTranslating,
  stepPostRace,
} from '../src/sim/PostRaceBehaviour';
import { createEmptyRunnerSample, Recorder } from '../src/sim/Recorder';
import { NUM_LANES } from '../src/game/data';

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${name}: ${detail}`);
  if (!ok) failures++;
}

// 1. MotionGraph state progression for sprint & distance events
{
  const s100 = [
    resolveMotionState({ posture: 'marks', style: 'sprint', xDist: 0, speedMs: 0, leanAmount: 0 }),
    resolveMotionState({ posture: 'set', style: 'sprint', xDist: 0, speedMs: 0, leanAmount: 0 }),
    resolveMotionState({ posture: 'run', style: 'sprint', xDist: 1.5, speedMs: 4.5, leanAmount: 0 }),
    resolveMotionState({ posture: 'run', style: 'sprint', xDist: 14, speedMs: 9.2, leanAmount: 0 }),
    resolveMotionState({ posture: 'run', style: 'sprint', xDist: 65, speedMs: 11.1, leanAmount: 0 }),
    resolveMotionState({ posture: 'lean', style: 'sprint', xDist: 99.6, speedMs: 10.7, leanAmount: 0.9 }),
    resolveMotionState({ posture: 'decel', style: 'sprint', xDist: 104, speedMs: 5.0, leanAmount: 0, postRaceStage: 'run_out' }),
    resolveMotionState({ posture: 'stand', style: 'sprint', xDist: 112, speedMs: 1.4, leanAmount: 0, postRaceStage: 'walk_to_apron' }),
    resolveMotionState({ posture: 'stand', style: 'sprint', xDist: 114, speedMs: 0, leanAmount: 0, postRaceStage: 'react', hasActiveReaction: true }),
    resolveMotionState({ posture: 'stand', style: 'sprint', xDist: 114, speedMs: 1.3, leanAmount: 0, postRaceStage: 'walk_off' }),
  ];
  const expected = [
    'MARKS', 'SET', 'BLOCK_CLEARANCE', 'ACCELERATION', 'RACE_GAIT',
    'FINISH_LEAN', 'RUN_OUT', 'WALK_TO_APRON', 'POST_RACE_REACTION', 'WALK_OFF',
  ];
  const ok = s100.every((st, i) => st === expected[i]);
  check('MotionGraph 100m full lifecycle', ok, s100.join(' -> '));
}

// 2. Flight phase verification: ALL running events < 0.50 stance duty cycle; walk > 0.50 double-support
{
  const styles: RunningStyle[] = ['sprint', 'long_sprint', '800m', '1500m', '5000m'];
  const duties = styles.map((st) => ({ st, t: getStanceTiming(st, 0.9, false) }));
  const walkT = getStanceTiming('1500m', 0.4, true);
  const allFly = duties.every((d) => d.t.stanceDuration < 0.45 && d.t.hasFlightPhase);
  check(
    'Running flight phase vs Walk double-support',
    allFly && !walkT.hasFlightPhase && walkT.stanceDuration > 0.52,
    `${duties.map((d) => `${d.st}=${d.t.stanceDuration.toFixed(2)}`).join(', ')} | walk=${walkT.stanceDuration.toFixed(2)}`
  );
}

// 3. StancePinState world-space locking drift (median <= 2cm, p95 <= 5cm) on straight AND curve!
function simulatePinDrift(curved: boolean, speedMs: number, style: RunningStyle): { medianCm: number; p95Cm: number } {
  const pin = new StancePinState();
  const timing = getStanceTiming(style, Math.min(1, speedMs / 10), false);
  const stepLen = expectedStepLength(style, speedMs);
  const dt = 1 / 60;
  let hipX = 0;
  let hipZ = 0;
  let heading = 0;
  let phase = 0;
  const drifts: number[] = [];

  for (let frame = 0; frame < 300; frame++) {
    if (curved) heading += (speedMs / 36.5) * dt;
    hipX += Math.cos(heading) * speedMs * dt;
    hipZ += -Math.sin(heading) * speedMs * dt;
    phase = (phase + (speedMs / (stepLen * 2)) * dt) % 1;

    const st = evalStanceWeight(phase, 0.0, timing.stanceDuration, timing.blendMargin);
    // Realistic athletic footstrike (~0.42m ahead of COM) tapering rearward during contact
    const rawOffset = 0.42 - st.progress * 0.84;
    const rawX = hipX + Math.cos(heading) * rawOffset;
    const rawZ = hipZ - Math.sin(heading) * rawOffset;

    // Max comfortable horizontal reach for 0.96m leg (~0.68m)
    const res = pin.update(st.inStance, rawX, rawZ, hipX, hipZ, 0.68);
    if (st.inStance && st.weight > 0.65) {
      drifts.push(res.driftAfterClamp);
    }
  }
  drifts.sort((a, b) => a - b);
  const medianCm = drifts[Math.floor(drifts.length * 0.5)] * 100;
  const p95Cm = drifts[Math.min(drifts.length - 1, Math.floor(drifts.length * 0.95))] * 100;
  return { medianCm, p95Cm };
}

const dStraight = simulatePinDrift(false, 11.0, 'sprint');
check(
  'FootContactIK straightaway 100m drift',
  dStraight.medianCm <= 2.0 && dStraight.p95Cm <= 5.0,
  `median=${dStraight.medianCm.toFixed(2)}cm p95=${dStraight.p95Cm.toFixed(2)}cm`
);
const dCurve = simulatePinDrift(true, 6.31, '1500m');
check(
  'FootContactIK curved 1500m drift (22.7 km/h)',
  dCurve.medianCm <= 2.0 && dCurve.p95Cm <= 5.0,
  `median=${dCurve.medianCm.toFixed(2)}cm p95=${dCurve.p95Cm.toFixed(2)}cm`
);

// 4. Post-race stage gating: zero sliding during react/recover; real walk coupling on apron/off
{
  const pr = createPostRaceState();
  pr.stage = 'run_out';
  stepPostRace(pr, 0.8, 0.1, false);
  const afterRunOut: string = pr.stage;
  const moveWalkApron = isPostRaceTranslating(pr.stage);
  stepPostRace(pr, 1.4, 0.1, true);
  const afterArrive: string = pr.stage;
  const moveReact = isPostRaceTranslating(pr.stage);
  stepPostRace(pr, 0, 5.5, false);
  const afterReact: string = pr.stage;
  const moveRecover = isPostRaceTranslating(pr.stage);
  stepPostRace(pr, 0, 6.5, false);
  const afterRecover: string = pr.stage;
  const moveWalkOff = isPostRaceTranslating(pr.stage);
  const wp = walkPhaseStep(1.38, 1.0);
  check(
    'Post-race zero-slide gating & walk coupling',
    afterRunOut === 'walk_to_apron' &&
      moveWalkApron &&
      afterArrive === 'react' &&
      !moveReact &&
      afterReact === 'recover' &&
      !moveRecover &&
      afterRecover === 'walk_off' &&
      moveWalkOff &&
      Math.abs(wp - 1.0) < 0.01,
    `stages=[${afterRunOut},${afterArrive},${afterReact},${afterRecover}] walkCyclePerSec=${wp.toFixed(2)}`
  );
}

// 5. Recorder curved heading wrap-safe round-trip (+PI -> -PI crossing!)
{
  const rec = new Recorder();
  const s0 = Array.from({ length: NUM_LANES }, () => createEmptyRunnerSample());
  const s1 = Array.from({ length: NUM_LANES }, () => createEmptyRunnerSample());
  s0[0].x = 120; s0[0].worldX = 95.2; s0[0].worldZ = -34.0; s0[0].heading = Math.PI - 0.12; s0[0].curveBank = -0.14; s0[0].speedMs = 6.4; s0[0].reaction = 'victory_fist';
  s1[0].x = 120.6; s1[0].worldX = 94.8; s1[0].worldZ = -34.6; s1[0].heading = -Math.PI + 0.12; s1[0].curveBank = -0.16; s1[0].speedMs = 6.6; s1[0].reaction = 'victory_fist';
  rec.record(10.0, s0);
  rec.record(10.1, s1);

  const out = Array.from({ length: NUM_LANES }, () => createEmptyRunnerSample());
  const okSample = rec.sample(10.05, out);
  const headingNearPi = Math.abs(Math.abs(out[0].heading) - Math.PI) < 0.05;
  const posOk = Math.abs(out[0].worldX - 95.0) < 0.01 && Math.abs(out[0].worldZ - (-34.3)) < 0.01;
  check(
    'Recorder curved ±π wrap-safe interpolation',
    okSample && headingNearPi && posOk && out[0].reaction === 'victory_fist',
    `world=(${out[0].worldX.toFixed(2)}, ${out[0].worldZ.toFixed(2)}) heading=${out[0].heading.toFixed(3)} bank=${out[0].curveBank.toFixed(3)} rx=${out[0].reaction}`
  );
}

// 6. Cadence-vs-velocity sanity across all 5 events
{
  const cases: Array<[RunningStyle, number, number, number]> = [
    ['sprint', 11.2, 240, 305],
    ['long_sprint', 8.8, 205, 275],
    ['800m', 7.0, 185, 240],
    ['1500m', 6.31, 175, 225],
    ['5000m', 5.3, 165, 215],
  ];
  const bad: string[] = [];
  const summary: string[] = [];
  for (const [st, v, lo, hi] of cases) {
    const sl = expectedStepLength(st, v);
    const spm = (v / sl) * 60;
    summary.push(`${st}=${spm.toFixed(0)}spm`);
    if (spm < lo || spm > hi) bad.push(`${st}(${spm.toFixed(0)} not in ${lo}-${hi})`);
  }
  check('Cadence-vs-velocity calibration (all 5 events)', bad.length === 0, `${summary.join(', ')}${bad.length ? ' BAD:' + bad.join(',') : ''}`);
}

if (failures > 0) {
  throw new Error(`motiontest FAILED with ${failures} issue(s).`);
}
console.log('\nAll V3 motiontest checks PASSED.');
