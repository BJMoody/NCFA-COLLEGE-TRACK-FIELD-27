import { Rng } from '../core/Rng';
import {
  CLASS_YEARS,
  DIFFICULTY_TABLE,
  Difficulty,
  EventId,
  EventMeta,
  EVENTS,
  FIRST_NAMES,
  GameSettings,
  laneCenterZ,
  LAST_NAMES,
  NUM_LANES,
  SCHOOLS,
  School,
  SKIN_PALETTE,
  SPIKE_PALETTE,
} from '../game/data';
import { BREAKLINE_COURSE, FINISH_COURSE, isOnCurve, oneTurnStaggerCourse, OVAL_LAP, ovalPoint } from '../world/Track';
import { ApparelBottom, ApparelTop, BibMode, DiversityMorphs, HAIR_STYLES, HairStyleId } from '../athlete/AthleteModel';
import { AIRunner } from './AIRunner';
import {
  computeDistanceAIControls,
  createDistanceState,
  DistanceAIConfig,
  DistanceControls,
  DistanceState,
  DistanceStats,
  integrateDistance,
  TacticalProfile,
  triggerDistanceBlockStart,
  updateDistanceDrafting,
  updateDistancePackTactics,
} from './DistancePhysics';
import {
  createPostRaceState,
  PostRaceState,
  PostRaceTraits,
  selectPostRaceReaction,
  stepPostRace,
} from './PostRaceBehaviour';
import { createEmptyRunnerSample, PostureName, RecordedRunnerSample, Recorder } from './Recorder';
import {
  clamp,
  createSprintState,
  Foot,
  integrateSprint,
  LEAN_DURATION,
  SprintState,
  SprintStats,
  StepResult,
  stepPress,
  triggerLean,
} from './SprintPhysics';

export interface RunnerEntry {
  index: number;
  lane: number;
  isPlayer: boolean;
  name: string;
  school: School;
  classYear: string;
  pb: number;
  sb: number;
  skinColor: number;
  spikeColor: number;
  hairStyle: HairStyleId;
  hairColor: number;
  apparelTop: ApparelTop;
  apparelBottom: ApparelBottom;
  bibMode: BibMode;
  heightScale: number;
  buildWidth: number;
  hasHeadband: boolean;
  hasArmSleeve: boolean;
  individualOffset: number;
  diversityMorphs: DiversityMorphs;
  stats: SprintStats;
  state: SprintState;
  ai: AIRunner | null;
  distStats: DistanceStats;
  distState: DistanceState;
  distAi: DistanceAIConfig | null;
  postRace: PostRaceState;
  traits: PostRaceTraits;
  posture: PostureName;
  leanAmount: number;
  celebrateTimer: number;
  worldX: number;
  worldZ: number;
  heading: number;
  curveBank: number;
}

export interface RaceResultRow {
  /** Null when athlete is DQ or DNF — NEVER fabricate rankings for unfinished runners! */
  place: number | null;
  lane: number;
  index: number;
  isPlayer: boolean;
  name: string;
  school: School;
  reaction: number | null;
  officialTime: number | null;
  rawTime: number | null;
  dq: boolean;
  dnf: boolean;
  windLegal: boolean;
  pbTag: '' | 'PB' | 'SB';
}

export interface RaceCallbacks {
  onStep?: (runner: RunnerEntry, res: StepResult | null) => void;
  onFinish?: (runner: RunnerEntry) => void;
  onLeaderChange?: (leader: RunnerEntry) => void;
  onCloseFinishCall?: () => void;
  onGreatStart?: (runner: RunnerEntry) => void;
}

const TACTICAL_PROFILES: readonly TacticalProfile[] = [
  'frontRunner', 'evenPacer', 'tacticalKicker', 'aggressiveStarter',
];

export class Race {
  readonly event: EventMeta;
  readonly eventId: EventId;
  readonly isDistance: boolean;
  readonly usesBlocks: boolean;
  readonly startCourse: number;
  readonly seed: number;
  readonly rng: Rng;
  readonly wind: number;
  readonly allowRareDistress: boolean;
  readonly runners: RunnerEntry[] = [];
  readonly player: RunnerEntry;
  readonly recorder = new Recorder();
  readonly playerPB: number | null;

  simTime = 0;
  gunT = 0;
  running = false;
  firstFinishTime: number | null = null;
  winnerIndex: number | null = null;
  private lastLeaderIdx = -1;
  private closeCallFired = false;
  private greatStartFired = false;
  private readonly sampleScratch: RecordedRunnerSample[];

  constructor(settings: GameSettings, seed: number, playerPB: number | null) {
    this.eventId = settings.eventId;
    this.event = EVENTS[this.eventId];
    this.isDistance = this.event.kind === 'distance';
    this.usesBlocks = Boolean(this.event.usesBlocks);
    this.allowRareDistress = settings.allowRareDistress ?? true;
    this.startCourse = this.isDistance
      ? (((FINISH_COURSE - this.event.distance) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP
      : 0;
    this.seed = seed;
    this.rng = new Rng(seed);
    this.playerPB = playerPB;
    this.wind = this.isDistance ? 0 : Math.round(this.rng.range(-1.5, 2.6) * 10) / 10;

    this.sampleScratch = Array.from({ length: NUM_LANES }, () => createEmptyRunnerSample());

    const diffCfg = DIFFICULTY_TABLE[settings.difficulty as Difficulty];
    const playerSchool = SCHOOLS.find((s) => s.id === settings.schoolId) ?? SCHOOLS[0];
    const otherSchools = this.rng.shuffle(SCHOOLS.filter((s) => s.id !== playerSchool.id));
    const firstPool = this.rng.shuffle(FIRST_NAMES);
    const lastPool = this.rng.shuffle(LAST_NAMES);
    const hairPalette = [0x14100d, 0x1f1610, 0x3a2617, 0x5d3d22, 0x8b6236];
    const hairPool = this.rng.shuffle([...HAIR_STYLES]);
    const isFemale = settings.athleteBuild === 'female';

    let aiCursor = 0;
    let foundPlayer: RunnerEntry | null = null;

    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const idx = lane - 1;
      const isPlayer = lane === settings.lane;
      const school = isPlayer ? playerSchool : otherSchools[aiCursor % otherSchools.length];
      const name = isPlayer
        ? (settings.athleteName.trim() || 'Jordan Carter').toUpperCase()
        : `${firstPool[aiCursor % firstPool.length]} ${lastPool[aiCursor % lastPool.length]}`.toUpperCase();
      const classYear = isPlayer ? 'JR' : this.rng.pick(CLASS_YEARS);

      const ai = isPlayer ? null : new AIRunner(this.rng, settings.difficulty as Difficulty, 0);
      const stats: SprintStats = isPlayer
        ? { vmax: 11.35, tau: 1.25, endurance: 0.72 }
        : ai!.stats;

      const profile = TACTICAL_PROFILES[(idx + seed) % TACTICAL_PROFILES.length];
      const distStats: DistanceStats = isPlayer
        ? { baseSpeed: this.event.baseSpeed, fitness: 1.01, kickPower: 0.85, profile: 'evenPacer', arousalTrait: 0.85 }
        : {
            baseSpeed: this.event.baseSpeed,
            fitness: this.rng.range(diffCfg.distFactorMin, diffCfg.distFactorMax),
            kickPower: this.rng.range(0.55, 0.98),
            profile,
            arousalTrait: this.rng.range(0.65, 1.0),
          };

      const isOneTurn = this.eventId === '800m' || this.eventId === '400m';
      const stagger = this.eventId === '400m'
        ? oneTurnStaggerCourse(lane) * 2
        : this.eventId === '800m'
          ? oneTurnStaggerCourse(lane)
          : 0;
      const breakDist = isOneTurn
        ? this.eventId === '400m'
          ? 400
          : Math.max(15, (((BREAKLINE_COURSE - this.startCourse) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP)
        : 15;

      const distAi: DistanceAIConfig | null = isPlayer
        ? null
        : {
            profile,
            targetLane: this.eventId === '400m' ? lane : 1.08 + this.rng.range(0, 0.72),
            earlyEffort: this.eventId === '400m' ? this.rng.range(0.84, 0.92) : this.rng.range(0.68, 0.78),
            midEffort: this.eventId === '400m' ? this.rng.range(0.82, 0.90) : this.rng.range(0.72, 0.82),
            kickDistance: this.event.distance <= 400 ? 120 : this.event.distance <= 800 ? this.rng.range(180, 260) : this.rng.range(240, 380),
            kickEffort: this.rng.range(0.92, 1.0),
          };

      const estPb = isPlayer
        ? playerPB ?? this.event.defaultPB
        : this.isDistance
          ? Math.round((this.event.distance / (distStats.baseSpeed * distStats.fitness) + this.rng.range(-1.5, 2.0)) * 100) / 100
          : Math.round((10.05 + (11.8 - stats.vmax) * 0.85 + this.rng.range(-0.1, 0.15)) * 100) / 100;
      const estSb = Math.round((estPb + (this.isDistance ? this.rng.range(0.4, 2.5) : this.rng.range(0.0, 0.14))) * 100) / 100;

      const initReadiness = this.rng.range(0.62, 0.96);
      const entry: RunnerEntry = {
        index: idx,
        lane,
        isPlayer,
        name,
        school,
        classYear,
        pb: estPb,
        sb: estSb,
        skinColor: SKIN_PALETTE[this.rng.int(0, SKIN_PALETTE.length - 1)],
        spikeColor: SPIKE_PALETTE[this.rng.int(0, SPIKE_PALETTE.length - 1)],
        hairStyle: isPlayer && settings.hairStyle && HAIR_STYLES.includes(settings.hairStyle as HairStyleId)
          ? (settings.hairStyle as HairStyleId)
          : hairPool[idx % hairPool.length],
        hairColor: hairPalette[this.rng.int(0, hairPalette.length - 1)],
        apparelTop: isPlayer && settings.apparelTop ? settings.apparelTop : (isFemale && idx % 2 === 0 ? 'crop' : 'singlet'),
        apparelBottom: isPlayer && settings.apparelBottom ? settings.apparelBottom : (idx % 3 === 0 ? 'halftights' : 'shorts'),
        bibMode: settings.bibMode ?? 'front_rear',
        heightScale: this.isDistance ? this.rng.range(0.95, 1.03) : this.rng.range(0.97, 1.05),
        buildWidth: this.isDistance ? this.rng.range(0.91, 0.97) : this.rng.range(1.01, 1.07),
        hasHeadband: this.rng.range(0, 1) < (this.isDistance ? 0.36 : 0.18),
        hasArmSleeve: this.rng.range(0, 1) < (this.isDistance ? 0.12 : 0.36),
        individualOffset: this.rng.range(0, 1),
        diversityMorphs: {
          jaw: this.rng.range(0, 0.95),
          nose: this.rng.range(0, 0.92),
          cheek: this.rng.range(0, 0.88),
          brow: this.rng.range(0, 0.85),
          lips: this.rng.range(0, 0.85),
          faceLong: this.rng.range(0, 0.85),
          tallLean: this.isDistance ? this.rng.range(0.35, 0.95) : this.rng.range(0, 0.45),
        },
        stats,
        state: createSprintState(initReadiness),
        ai,
        distStats,
        distState: createDistanceState(lane, stagger, breakDist, initReadiness),
        distAi,
        postRace: createPostRaceState(),
        traits: {
          expressiveness: this.rng.range(0.2, 0.95),
          recoveryStyle: this.rng.pick(['upright', 'bent', 'seated'] as const),
          social: this.rng.range(0.2, 0.95),
        },
        posture: 'stand',
        leanAmount: 0,
        celebrateTimer: 0,
        worldX: 0,
        worldZ: laneCenterZ(lane),
        heading: 0,
        curveBank: 0,
      };
      this.runners.push(entry);
      if (isPlayer) foundPlayer = entry;
      else aiCursor++;
    }

    this.player = foundPlayer ?? this.runners[3];
    this.syncWorldCoords();
  }

  private syncWorldCoords(): void {
    for (const r of this.runners) {
      if (this.isDistance) {
        const pt = ovalPoint(this.startCourse + r.distState.x, r.distState.laneFloat);
        r.worldX = pt.x;
        r.worldZ = pt.z;
        r.heading = pt.heading;
        r.curveBank = pt.curvature > 0
          ? -Math.min(0.24, Math.atan((r.distState.v * r.distState.v * pt.curvature) / 9.81) * 0.72)
          : 0;
      } else {
        r.worldX = r.state.x;
        r.worldZ = laneCenterZ(r.lane);
        r.heading = 0;
        r.curveBank = 0;
      }
    }
  }

  resetForRestart(): void {
    this.simTime = 0;
    this.gunT = 0;
    this.running = false;
    this.firstFinishTime = null;
    this.winnerIndex = null;
    this.lastLeaderIdx = -1;
    this.closeCallFired = false;
    this.greatStartFired = false;
    this.recorder.reset();
    for (const r of this.runners) {
      const isOneTurn = this.eventId === '800m' || this.eventId === '400m';
      const stagger = this.eventId === '400m'
        ? oneTurnStaggerCourse(r.lane) * 2
        : this.eventId === '800m'
          ? oneTurnStaggerCourse(r.lane)
          : 0;
      const breakDist = isOneTurn
        ? this.eventId === '400m'
          ? 400
          : Math.max(15, (((BREAKLINE_COURSE - this.startCourse) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP)
        : 15;
      r.state = createSprintState(this.rng.range(0.62, 0.96));
      r.distState = createDistanceState(r.lane, stagger, breakDist, this.rng.range(0.62, 0.96));
      r.postRace = createPostRaceState();
      r.posture = 'stand';
      r.leanAmount = 0;
      r.celebrateTimer = 0;
      r.ai?.reset(0);
    }
    this.syncWorldCoords();
  }

  setAllPosture(posture: PostureName): void {
    for (const r of this.runners) {
      if (!r.state.dq && !r.distState.dq) r.posture = posture;
    }
  }

  fireGun(): void {
    this.simTime = 0;
    this.gunT = 0;
    this.running = true;
    this.recorder.reset();
    for (const r of this.runners) {
      r.ai?.reset(0);
      if (this.eventId === '400m') {
        // 400m authentic block launch: AI reacts in 0.13–0.22s; player waits for launch press (or 0.38s auto-release)
        r.distState.started = false;
        r.distState.v = 0;
        r.distState.reaction = null;
        r.posture = 'set';
        if (!r.isPlayer) {
          r.distState.reaction = this.rng.range(0.135, 0.225);
        }
      } else {
        r.distState.started = true;
        r.distState.v = 1.4;
        r.distState.reaction = r.isPlayer ? 0.14 : this.rng.range(0.14, 0.24);
      }
    }
    this.captureSample();
  }

  playerBlockLaunch(simTime: number): boolean {
    if (this.eventId !== '400m') return false;
    if (this.player.distState.started || this.player.distState.dq) return false;
    triggerDistanceBlockStart(this.player.distState, simTime);
    this.player.posture = 'run';
    return true;
  }

  playerStep(foot: Foot, simTime: number, cb?: RaceCallbacks): StepResult {
    const res = stepPress(this.player.state, foot, simTime, this.gunT);
    cb?.onStep?.(this.player, res);
    if (res.grade === 'START' && !this.greatStartFired && res.reaction != null && res.reaction < 0.13) {
      this.greatStartFired = true;
      cb?.onGreatStart?.(this.player);
    }
    return res;
  }

  playerLean(): boolean {
    return triggerLean(this.player.state);
  }

  private triggerRunnerPostRace(r: RunnerEntry, fatigue: number, finishPlace: number): void {
    if (r.postRace.stage !== 'racing') return;
    const isPB = r.isPlayer && ((this.isDistance ? r.distState.officialTime : r.state.officialTime) ?? 9999) < (this.playerPB ?? 9999);
    const choice = selectPostRaceReaction({
      seed: this.seed,
      runnerIndex: r.index,
      lane: r.lane,
      place: finishPlace,
      isPB,
      fatigue,
      eventDistance: this.event.distance,
      allowRareDistress: this.allowRareDistress,
      traits: r.traits,
    });
    r.postRace.stage = 'run_out';
    r.postRace.stageTime = 0;
    r.postRace.reaction = choice.reaction;
    r.postRace.destX = choice.destX;
    r.postRace.destZ = choice.destZ;
    r.postRace.reason = choice.reason;
  }

  step(dt: number, cb?: RaceCallbacks, playerDistControls?: DistanceControls): void {
    this.simTime += dt;

    if (this.isDistance) {
      updateDistanceDrafting(this.runners.map((r) => ({ state: r.distState })));
      updateDistancePackTactics(
        this.runners.map((r) => ({ state: r.distState, ai: r.distAi, isPlayer: r.isPlayer })),
        dt
      );
      let leaderIdx = -1;
      let leaderX = -1;

      for (let i = 0; i < this.runners.length; i++) {
        const r = this.runners[i];
        const controls: DistanceControls = r.isPlayer
          ? (playerDistControls ?? { effortUp: false, effortDown: false, laneOut: false, laneIn: false, surge: false })
          : computeDistanceAIControls(r.distState, r.distAi!, this.event.distance);

        if (this.eventId === '400m' && this.running && !r.distState.started && !r.distState.dq) {
          if (!r.isPlayer && r.distState.reaction != null && this.simTime >= r.distState.reaction) {
            triggerDistanceBlockStart(r.distState, r.distState.reaction);
          } else if (r.isPlayer && this.simTime >= 0.38) {
            triggerDistanceBlockStart(r.distState, 0.38);
          }
        }

        const onCurveNow = isOnCurve(this.startCourse + r.distState.x);
        const crossed = integrateDistance(r.distState, r.distStats, controls, this.event.distance, dt, onCurveNow);
        if (crossed) {
          if (this.firstFinishTime === null) {
            this.firstFinishTime = r.distState.finishTime!;
            this.winnerIndex = r.index;
          }
          const placeNow = this.runners.filter((x) => x.distState.finished && (x.distState.finishTime ?? 9999) <= (r.distState.finishTime ?? 9999)).length;
          this.triggerRunnerPostRace(r, r.distState.accumulatedFatigue, placeNow);
          cb?.onFinish?.(r);
        }

        if (r.distState.finished) {
          stepPostRace(r.postRace, r.distState.v, dt);
          r.posture = r.distState.v > 0.7 ? 'decel' : 'stand';
        } else if (this.running) {
          r.posture = r.distState.started ? 'run' : 'set';
        }

        if (!r.distState.dq && r.distState.x > leaderX) {
          leaderX = r.distState.x;
          leaderIdx = i;
        }
      }

      if (this.running && this.simTime > 4 && leaderIdx >= 0 && leaderIdx !== this.lastLeaderIdx) {
        this.lastLeaderIdx = leaderIdx;
        if (this.firstFinishTime === null) cb?.onLeaderChange?.(this.runners[leaderIdx]);
      }

      this.syncWorldCoords();
      this.captureSample();
      return;
    }

    // 100m Sprint path
    let leaderIdx = -1;
    let leaderX = -1;
    let secondX = -1;

    for (let i = 0; i < this.runners.length; i++) {
      const r = this.runners[i];
      if (r.ai && this.running) {
        const stepped = r.ai.update(r.state, this.rng, this.gunT);
        if (stepped) cb?.onStep?.(r, null);
      }

      const crossed = integrateSprint(r.state, r.stats, dt, this.wind);
      if (crossed) {
        if (this.firstFinishTime === null) {
          this.firstFinishTime = r.state.finishTime!;
          this.winnerIndex = r.index;
        }
        const placeNow = this.runners.filter((x) => x.state.finished && (x.state.finishTime ?? 9999) <= (r.state.finishTime ?? 9999)).length;
        this.triggerRunnerPostRace(r, r.state.fatigue, placeNow);
        cb?.onFinish?.(r);
      }

      if (r.state.leanT >= 0 && r.state.leanT <= LEAN_DURATION) {
        r.leanAmount = Math.sin(Math.PI * clamp(r.state.leanT / LEAN_DURATION, 0, 1));
      } else {
        r.leanAmount = Math.max(0, r.leanAmount - dt * 4);
      }

      if (r.state.finished) {
        stepPostRace(r.postRace, r.state.v, dt);
        r.posture = r.state.v > 0.7 ? 'decel' : 'stand';
      } else if (this.running) {
        r.posture = r.state.started ? (r.leanAmount > 0.15 ? 'lean' : 'run') : 'set';
      }

      if (!r.state.dq && r.state.x > leaderX) {
        secondX = leaderX;
        leaderX = r.state.x;
        leaderIdx = i;
      } else if (!r.state.dq && r.state.x > secondX) {
        secondX = r.state.x;
      }
    }

    if (this.running && this.simTime > 1.2 && leaderIdx >= 0 && leaderIdx !== this.lastLeaderIdx) {
      this.lastLeaderIdx = leaderIdx;
      if (this.firstFinishTime === null) cb?.onLeaderChange?.(this.runners[leaderIdx]);
    }

    if (this.running && !this.closeCallFired && this.firstFinishTime === null && leaderX >= 90 && secondX >= 0 && leaderX - secondX < 0.4) {
      this.closeCallFired = true;
      cb?.onCloseFinishCall?.();
    }

    this.syncWorldCoords();
    this.captureSample();
  }

  private captureSample(): void {
    for (let i = 0; i < this.runners.length; i++) {
      const r = this.runners[i];
      const dst = this.sampleScratch[i];
      if (this.isDistance) {
        dst.x = r.distState.x;
        dst.worldX = r.worldX;
        dst.worldZ = r.worldZ;
        dst.heading = r.heading;
        dst.curveBank = r.curveBank;
        dst.laneFloat = r.distState.laneFloat;
        dst.phase = r.distState.phase;
        dst.s = clamp(r.distState.v / 8.5, 0, 1);
        dst.speedMs = r.distState.v;
        dst.leanAmount = 0;
        dst.posture = r.posture;
        dst.fatigue = r.distState.fatigue;
        dst.reaction = r.postRace.stage === 'react' || r.postRace.stage === 'recover' ? r.postRace.reaction : 'none';
      } else {
        dst.x = r.state.x;
        dst.worldX = r.worldX;
        dst.worldZ = r.worldZ;
        dst.heading = r.heading;
        dst.curveBank = r.curveBank;
        dst.laneFloat = r.lane;
        dst.phase = r.state.phase;
        dst.s = clamp(r.state.v / 11, 0, 1);
        dst.speedMs = r.state.v;
        dst.leanAmount = r.leanAmount;
        dst.posture = r.posture;
        dst.fatigue = r.state.fatigue;
        dst.reaction = r.postRace.stage === 'react' || r.postRace.stage === 'recover' ? r.postRace.reaction : 'none';
      }
    }
    this.recorder.maybeRecord(this.simTime, this.sampleScratch);
  }

  allFinished(): boolean {
    return this.runners.every((r) =>
      this.isDistance ? r.distState.finished || r.distState.dq : r.state.finished || r.state.dq
    );
  }

  getRankedLive(): RunnerEntry[] {
    return [...this.runners].sort((a, b) => {
      const sa = this.isDistance ? a.distState : a.state;
      const sb = this.isDistance ? b.distState : b.state;
      if (sa.dq !== sb.dq) return sa.dq ? 1 : -1;
      if (sa.finished && sb.finished) return (sa.finishTime ?? 99999) - (sb.finishTime ?? 99999);
      if (sa.finished) return -1;
      if (sb.finished) return 1;
      return sb.x - sa.x;
    });
  }

  getPackCenterX(): number {
    let sum = 0, count = 0;
    for (const r of this.runners) {
      const s = this.isDistance ? r.distState : r.state;
      if (!s.dq) { sum += r.worldX; count++; }
    }
    return count ? sum / count : 0;
  }

  getPackCenterZ(): number {
    let sum = 0, count = 0;
    for (const r of this.runners) {
      const s = this.isDistance ? r.distState : r.state;
      if (!s.dq) { sum += r.worldZ; count++; }
    }
    return count ? sum / count : 4.9;
  }

  getLeaderX(): number {
    let mx = 0;
    for (const r of this.runners) {
      const s = this.isDistance ? r.distState : r.state;
      if (!s.dq && s.x > mx) mx = s.x;
    }
    return mx;
  }

  /**
   * Phase 10 Integrity: NEVER fabricate numerical placements (1..7) for unfinished athletes!
   * Only athletes with a valid finishTime receive a place; DQ gets `dq: true`, unfinished gets `dnf: true` with `place: null`.
   */
  buildResults(): RaceResultRow[] {
    const sorted = this.getRankedLive();
    const windLegal = this.isDistance || this.wind <= 2.0;
    let nextPlace = 1;
    return sorted.map((r) => {
      const s = this.isDistance ? r.distState : r.state;
      const dq = Boolean(s.dq);
      const dnf = !dq && !s.finished;
      const place = dq || dnf ? null : nextPlace++;
      let pbTag: '' | 'PB' | 'SB' = '';
      if (r.isPlayer && !dq && !dnf && s.officialTime != null && windLegal) {
        if (this.playerPB == null || s.officialTime < this.playerPB) pbTag = 'PB';
        else if (s.officialTime < r.sb) pbTag = 'SB';
      }
      return {
        place,
        lane: r.lane,
        index: r.index,
        isPlayer: r.isPlayer,
        name: r.name,
        school: r.school,
        reaction: s.reaction,
        officialTime: dq || dnf ? null : s.officialTime,
        rawTime: dq || dnf ? null : s.finishTime,
        dq,
        dnf,
        windLegal,
        pbTag,
      };
    });
  }
}
