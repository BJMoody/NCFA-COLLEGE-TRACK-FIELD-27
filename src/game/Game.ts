import * as THREE from 'three';
import { AthleteModel, preloadAllSpikes, preloadAthleteGLB } from '../athlete/AthleteModel';
import { ProceduralGait } from '../athlete/ProceduralGait';
import { DISTANCE_SPIKE_IDS, SPRINT_SPIKE_IDS, SpikeModelId } from '../athlete/SpikeTextures';
import { Announcer } from '../audio/Announcer';
import { AudioEngine } from '../audio/AudioEngine';
import { CameraDirector } from '../camera/CameraDirector';
import { Input, InputEvent } from '../core/Input';
import { Loop } from '../core/Loop';
import { StateMachine } from '../core/StateMachine';
import { Lighting } from '../render/Lighting';
import { getQualityConfig, Renderer, resolveQualityTier } from '../render/Renderer';
import { Race, RunnerEntry } from '../sim/Race';
import { createRaceStateMachine, RacePhase } from '../sim/RaceStateMachine';
import { RecordedRunnerSample, PostureName } from '../sim/Recorder';
import { clamp, Foot, stepPeriod } from '../sim/SprintPhysics';
import { Hud } from '../ui/Hud';
import { PhotoFinishLabel, Screens } from '../ui/Screens';
import { Crowd } from '../world/Crowd';
import { FinishTape } from '../world/FinishTape';
import { Stadium } from '../world/Stadium';
import { Track } from '../world/Track';
import { TrackParticles } from '../world/TrackParticles';
import { DEFAULT_SETTINGS, EventId, EVENTS, formatRaceTime, GameSettings, laneCenterZ, LightingPreset, NUM_LANES, SCHOOLS, VenueId, VENUES } from './data';

const SETTINGS_KEY = 'ncfa-next:settings';

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed, eventId: EVENTS[parsed.eventId as EventId] ? parsed.eventId : '100m' };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore storage errors
  }
}

function loadPB(eventId: EventId): number | null {
  try {
    const raw = localStorage.getItem(EVENTS[eventId].pbKey);
    const val = raw ? Number(raw) : NaN;
    return Number.isFinite(val) && val > 8 && val < 3000 ? val : null;
  } catch {
    return null;
  }
}

function savePB(eventId: EventId, t: number): void {
  try {
    localStorage.setItem(EVENTS[eventId].pbKey, t.toFixed(2));
  } catch {
    // ignore
  }
}

export class Game {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly gfx: Renderer;
  private readonly lighting: Lighting;
  private readonly track: Track;
  private readonly stadium: Stadium;
  private readonly crowd: Crowd;
  private readonly finishTape = new FinishTape();
  private readonly trackParticles = new TrackParticles();
  private readonly camDirector: CameraDirector;
  private readonly audio = new AudioEngine();
  private readonly announcer = new Announcer(this.audio);
  private readonly input = new Input();
  private readonly hud: Hud;
  private readonly screens: Screens;
  private readonly loop: Loop;
  private readonly fsm: StateMachine<RacePhase>;

  private settings: GameSettings = loadSettings();
  private playerPB: number | null = loadPB(loadSettings().eventId);
  private glbTemplate: THREE.Group | null = null;
  private glbTemplateLod1: THREE.Group | null = null;
  private simSpeed = 1;

  private race: Race;
  private athleteModels: AthleteModel[] = [];
  private gaits: ProceduralGait[] = [];
  private athletesGroup = new THREE.Group();

  private paused = false;
  private elapsed = 0;
  private raceStartPerf = 0;
  private boardAccum = 0;
  private setHoldDuration = 1.65;
  private falseStartCount = 0;
  private falseStartCooldown = 0;
  private lastFalseStartMsg = '';
  private introIndex = 0;
  private introBusy = false;
  private bellRang = false;
  private finishTapeSnapped = false;

  // Replay / Photo-finish state
  private replayActive = false;
  private replayT = 0;
  private replayStartT = 0;
  private replayFreezeT = 0;
  private replayEndT = 0;
  private replayFrozen = false;
  private pfHoldTimer = 0;
  private readonly replaySamples: RecordedRunnerSample[];
  private readonly projVec = new THREE.Vector3();

  private seedCounter = 2027;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, screensRoot: HTMLElement) {
    const qTier = resolveQualityTier();
    const qCfg = getQualityConfig(qTier);
    this.gfx = new Renderer(canvas, qCfg);

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 5000);
    this.gfx.initComposer(this.scene, this.camera);

    this.lighting = new Lighting(this.scene, this.gfx);
    this.track = new Track(this.gfx.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.track.group);

    this.stadium = new Stadium();
    this.scene.add(this.stadium.group);
    this.scene.add(this.finishTape.group);
    this.scene.add(this.trackParticles.points);

    const homeSchool = SCHOOLS.find((s) => s.id === this.settings.schoolId) ?? SCHOOLS[0];
    this.crowd = new Crowd(
      this.stadium.mainSeats,
      this.stadium.backSeats,
      qCfg.crowdCount,
      homeSchool.primary,
      homeSchool.secondary
    );
    this.scene.add(this.crowd.group);

    this.scene.add(this.athletesGroup);
    this.camDirector = new CameraDirector(this.camera);

    this.replaySamples = Array.from({ length: NUM_LANES }, () => ({
      x: 0,
      phase: 0,
      s: 0,
      leanAmount: 0,
      posture: 'run' as PostureName,
      fatigue: 0,
    }));

    this.race = new Race(this.settings, this.seedCounter++, this.playerPB);

    this.hud = new Hud(hudRoot, this.input.isTouch, (action) => {
      this.audio.unlock();
      this.input.push(action, performance.now());
    });

    this.screens = new Screens(
      screensRoot,
      this.settings,
      (nextSettings) => this.startNewRace(nextSettings),
      () => this.setPaused(false),
      () => this.startNewRace({ ...this.settings }),
      () => this.quitToTitle(),
      (preset) => this.applyLighting(preset),
      (venueId) => this.applyVenue(venueId)
    );

    this.applyVenue(this.settings.venueId ?? 'hayward');
    this.applyLighting(this.settings.lighting);

    // Handle immediate global utility keys (mute, camera, pause, skips)
    this.input.onPress((ev) => this.handleImmediateInput(ev));

    this.fsm = createRaceStateMachine({
      TITLE: {
        enter: () => {
          this.paused = false;
          this.replayActive = false;
          this.screens.showTitle();
          this.hud.setLetterbox(false);
          this.hud.setRaceChromeVisible(false);
          this.hud.setRhythmVisible(false);
          this.hud.setDistanceHudVisible(false);
          this.hud.resetForRace();
          this.crowd.setExcitement(0.15);
          this.audio.setExcitement(0.15);
          this.audio.startBrassLoop();
          this.race.setAllPosture('stand');
        },
      },
      INTRO_FLYOVER: {
        enter: () => {
          this.screens.hideAll();
          this.hud.resetForRace();
          this.hud.setLetterbox(true);
          this.hud.setRaceChromeVisible(true);
          this.hud.setRhythmVisible(false);
          this.hud.setDistanceHudVisible(false);
          this.hud.setEventLabel(this.race.event.shortLabel);
          this.hud.updateWind(this.race.wind, this.race.isDistance);
          this.hud.updateClock(0);
          this.audio.stopBrassLoop();
          this.crowd.setExcitement(0.32);
          this.audio.setExcitement(0.32);
          this.audio.triggerApplause(2.4);
          this.announcer.introFlyover(this.race.event.label);
          window.setTimeout(() => {
            if (this.fsm.current === 'INTRO_FLYOVER') this.announcer.eventCall(this.race.eventId);
          }, 2600);
          this.hud.showCommentary(`Welcome to NCFA Outdoor Championships • ${this.race.event.label} Final`);
          this.race.setAllPosture('stand');
        },
        update: (_dt, t) => {
          if (t >= 5.0) this.fsm.transition('ATHLETE_INTROS');
        },
      },
      ATHLETE_INTROS: {
        enter: () => {
          this.introIndex = 0;
          this.introBusy = false;
          this.showIntroLane(0);
        },
        update: () => {
          // Advances strictly via async Promise inside showIntroLane() so announcer is NEVER cut off!
        },
        exit: () => {
          this.announcer.cancel();
          this.hud.showLowerThird(null);
        },
      },
      ON_YOUR_MARKS: {
        enter: () => {
          this.input.clear();
          this.hud.setLetterbox(false);
          this.hud.setRaceChromeVisible(true);
          this.hud.setRhythmVisible(false);
          if (this.race.isDistance) {
            this.setHoldDuration = this.race.rng.range(2.6, 3.6);
            this.hud.showBigCall('ON YOUR MARKS', 'Standing start — wait for the gun');
          } else {
            this.hud.showBigCall('ON YOUR MARKS', 'Stand by for the starter');
          }
          this.race.setAllPosture('marks');
          this.crowd.setExcitement(0.05);
          this.audio.setExcitement(0.05);
          this.announcer.starterMarks(this.race.isDistance);
        },
        update: (_dt, t) => {
          if (this.race.isDistance) {
            if (t >= this.setHoldDuration) this.fsm.transition('GUN');
          } else {
            if (t >= 3.0) this.fsm.transition('SET');
          }
        },
      },
      SET: {
        enter: () => {
          this.setHoldDuration = this.race.rng.range(1.3, 2.2);
          this.race.setAllPosture('set');
          this.hud.showBigCall('SET', 'Wait for the gun');
          this.crowd.setExcitement(0.04);
          this.audio.setExcitement(0.04);
          this.announcer.starterSet();
        },
        update: (_dt, t) => {
          if (t >= this.setHoldDuration) this.fsm.transition('GUN');
        },
      },
      GUN: {
        enter: () => {
          this.raceStartPerf = performance.now();
          this.race.fireGun();
          this.audio.playGun(false);
          this.crowd.setExcitement(0.6);
          this.audio.setExcitement(0.6);
          this.announcer.gunStart(this.race.isDistance);
          this.hud.showBigCall('GO!', '');
          this.hud.setRhythmVisible(!this.race.isDistance);
          this.hud.setDistanceHudVisible(this.race.isDistance);
          this.fsm.transition('RUNNING');
        },
      },
      RUNNING: {
        update: (dt, t) => {
          if (t > 0.45) this.hud.showBigCall('');
          if (this.race.isDistance) {
            this.race.step(dt, this.raceCallbacks, {
              effortUp: this.input.isHeld('KeyW') || this.input.isHeld('ArrowUp'),
              effortDown: this.input.isHeld('KeyS') || this.input.isHeld('ArrowDown'),
              laneOut: this.input.isHeld('KeyA') || this.input.isHeld('ArrowLeft'),
              laneIn: this.input.isHeld('KeyD') || this.input.isHeld('ArrowRight'),
              surge: this.input.isHeld('Space'),
            });
            const rem = this.race.event.distance - this.race.getLeaderX();
            if (rem < 220) {
              this.crowd.setExcitement(1.0);
              this.audio.setExcitement(1.0);
            }
          } else {
            this.processRaceInputs();
            this.race.step(dt, this.raceCallbacks);
            if (this.race.getLeaderX() > 70) {
              this.crowd.setExcitement(1.0);
              this.audio.setExcitement(1.0);
            }
          }
          if (this.race.firstFinishTime !== null) {
            this.fsm.transition('FINISHING');
          }
        },
      },
      FINISHING: {
        update: (dt, t) => {
          if (this.race.isDistance) {
            this.race.step(dt, this.raceCallbacks, {
              effortUp: this.input.isHeld('KeyW') || this.input.isHeld('ArrowUp'),
              effortDown: this.input.isHeld('KeyS') || this.input.isHeld('ArrowDown'),
              laneOut: this.input.isHeld('KeyA') || this.input.isHeld('ArrowLeft'),
              laneIn: this.input.isHeld('KeyD') || this.input.isHeld('ArrowRight'),
              surge: this.input.isHeld('Space'),
            });
          } else {
            this.processRaceInputs();
            this.race.step(dt, this.raceCallbacks);
          }
          if (this.race.allFinished() || t >= 4.0) {
            this.fsm.transition(this.race.isDistance ? 'RESULTS' : 'PHOTO_FINISH');
          }
        },
      },
      PHOTO_FINISH: {
        enter: () => {
          this.hud.setRhythmVisible(false);
          this.hud.showBigCall('');
          const results = this.race.buildResults();
          const top2Gap =
            results.length >= 2 && results[0].officialTime != null && results[1].officialTime != null
              ? Math.abs(results[1].officialTime - results[0].officialTime)
              : 1;
          const playerInTop3 = results.slice(0, 3).some((r) => r.isPlayer);
          const shouldReplay =
            this.race.firstFinishTime !== null &&
            this.race.recorder.frameCount > 10 &&
            (top2Gap <= 0.03 || playerInTop3);

          if (!shouldReplay) {
            this.fsm.transition('RESULTS');
            return;
          }

          this.replayActive = true;
          this.replayFrozen = false;
          this.pfHoldTimer = 0;
          const winT = this.race.firstFinishTime!;
          const thirdT = results[2]?.rawTime ?? winT + 0.18;
          this.replayStartT = Math.max(0, winT - 1.2);
          this.replayFreezeT = winT;
          this.replayEndT = Math.min(this.race.simTime, thirdT + 0.2);
          this.replayT = this.replayStartT;
          this.hud.setLetterbox(true, true);
          this.hud.showCommentary('Instant Replay • Official Photo Finish');
          this.crowd.setExcitement(0.85);
          this.audio.setExcitement(0.85);
        },
        update: (dt) => {
          if (!this.replayActive) return;
          if (!this.replayFrozen) {
            this.replayT += dt * 0.25;
            if (this.replayT >= this.replayFreezeT) {
              this.replayT = this.replayFreezeT;
              this.replayFrozen = true;
              this.pfHoldTimer = 0;
            }
          } else {
            this.pfHoldTimer += dt;
            if (this.pfHoldTimer >= 2.5) {
              this.fsm.transition('RESULTS');
            }
          }
        },
        exit: () => {
          this.replayActive = false;
          this.hud.setLetterbox(false, false);
          this.screens.showPhotoFinish(null, []);
        },
      },
      RESULTS: {
        enter: () => {
          const rows = this.race.buildResults();
          const playerRow = rows.find((r) => r.isPlayer);
          if (playerRow && playerRow.pbTag === 'PB' && playerRow.officialTime != null) {
            this.playerPB = playerRow.officialTime;
            savePB(this.race.eventId, this.playerPB);
          }
          this.hud.setRhythmVisible(false);
          this.hud.setDistanceHudVisible(false);
          this.hud.setLetterbox(false, false);
          this.screens.showResults(rows, this.race.wind, this.race.event.label, this.race.isDistance);
          this.crowd.setExcitement(0.45);
          this.audio.setExcitement(0.45);
          this.audio.triggerApplause(3.2);
          if (rows[0] && rows[0].officialTime != null && !rows[0].dq) {
            const pRow = rows.find((x) => x.isPlayer);
            const place = pRow ? pRow.place : 1;
            const isPR = Boolean(pRow && pRow.pbTag === 'PB');
            this.announcer.finishWinner(place, isPR);
          }
          this.announcer.officialResults();
          this.audio.startBrassLoop();
          this.updateVenueDisplays();
        },
      },
      FALSE_START: {
        enter: () => {
          this.audio.playGun(true); // recall double-shot
          this.hud.setRhythmVisible(false);
          this.crowd.setExcitement(0.5);
          this.audio.setExcitement(0.5);
          const isDQ = this.settings.rules === 'strict' || this.falseStartCount >= 2;
          this.falseStartCooldown = 2.4;
          if (isDQ) {
            this.race.player.state.dq = true;
            this.lastFalseStartMsg = 'RED CARD — DISQUALIFIED';
            this.hud.showBigCall('FALSE START', this.lastFalseStartMsg, 'red');
          } else {
            this.lastFalseStartMsg = 'YELLOW CARD — FIELD WARNING';
            this.hud.showBigCall('FALSE START', this.lastFalseStartMsg, 'yellow');
          }
          this.announcer.falseStart(isDQ);
        },
        update: (dt) => {
          this.falseStartCooldown -= dt;
          if (this.falseStartCooldown <= 0) {
            if (this.race.player.state.dq) {
              this.fsm.transition('RESULTS');
            } else {
              this.race.resetForRestart();
              this.fsm.transition('ON_YOUR_MARKS');
            }
          }
        },
      },
    });

    window.addEventListener('resize', this.onResize);
    this.loop = new Loop(
      (dt) => this.step(dt),
      (frameDt) => this.render(frameDt),
      120,
      5
    );
    this.loop.start();
    void this.initAssets();
  }

  private readonly raceCallbacks = {
    onStep: (runner: RunnerEntry, res: { grade: string; reaction?: number } | null) => {
      this.audio.playFootstep(runner.isPlayer, runner.index);
      if (runner.isPlayer && res) {
        this.hud.showGrade(res.grade as never);
        if (res.reaction != null) {
          this.hud.setReaction(res.reaction);
        }
      }
    },
    onFinish: (runner: RunnerEntry) => {
      if (!this.finishTapeSnapped) {
        this.finishTapeSnapped = true;
        const spd = this.race.isDistance ? runner.distState.v : runner.state.v;
        this.finishTape.snap(runner.worldZ, Math.max(6.5, spd), this.race.wind);
      }
    },
    onGreatStart: (runner: RunnerEntry) => {
      this.announcer.greatStart(runner.name, runner.lane);
      this.hud.showCommentary(`Great reaction out of the blocks by ${runner.name}!`);
    },
    onLeaderChange: (leader: RunnerEntry) => {
      if (leader.state.x > 18 || leader.distState.x > 80) {
        const mark = this.race.isDistance ? Math.round(leader.distState.x / 50) * 50 : Math.round(leader.state.x / 10) * 10;
        this.announcer.leaderUpdate(leader.name, leader.school.name, mark);
        this.hud.showCommentary(`${leader.name} (${leader.school.abbr}) takes the lead!`);
      }
    },
    onCloseFinishCall: () => {
      this.announcer.finalStretch(this.race.getRankedLive()[0]?.name ?? '', true);
      this.hud.showCommentary('Neck and neck heading for the tape — photo finish!');
    },
  };

  private async initAssets(): Promise<void> {
    const [lod0, lod1] = await Promise.all([
      preloadAthleteGLB(this.settings.athleteBuild, 0),
      preloadAthleteGLB(this.settings.athleteBuild, 1),
      preloadAllSpikes(),
    ]);
    this.glbTemplate = lod0;
    this.glbTemplateLod1 = lod1 ?? lod0;
    this.spawnAthletes();
    this.screens.setReady();
  }

  private spawnAthletes(): void {
    while (this.athletesGroup.children.length > 0) {
      this.athletesGroup.remove(this.athletesGroup.children[0]);
    }
    this.athleteModels = [];
    this.gaits = [];

    const aiSpikePool: readonly SpikeModelId[] = this.race.isDistance
      ? DISTANCE_SPIKE_IDS
      : SPRINT_SPIKE_IDS;

    for (const r of this.race.runners) {
      const spikeModel: SpikeModelId = r.isPlayer
        ? this.settings.spikeModel
        : aiSpikePool[(r.index + this.race.seed) % aiSpikePool.length];
      const tpl = r.isPlayer ? this.glbTemplate : (this.glbTemplateLod1 ?? this.glbTemplate);
      const model = new AthleteModel(
        {
          school: r.school,
          skinColor: r.skinColor,
          spikeColor: r.spikeColor,
          spikeModel,
          bibNumber: 101 + r.lane + (r.isPlayer ? 0 : r.index * 7),
          hairStyle: r.hairStyle,
          hairColor: r.hairColor,
          heightScale: r.heightScale,
          buildWidth: r.buildWidth,
          hasHeadband: r.hasHeadband,
          hasArmSleeve: r.hasArmSleeve,
          initialLod: r.isPlayer ? 0 : 1,
        },
        tpl
      );
      model.root.position.set(r.worldX, 0, r.worldZ);
      model.setWorldHeading(r.heading, r.curveBank);
      this.athletesGroup.add(model.root);
      const gait = new ProceduralGait(model);
      gait.snap({
        posture: 'stand',
        style: this.race.isDistance ? 'distance' : 'sprint',
        phase: 0,
        s: 0,
        xDist: 0,
        leanAmount: 0,
        fatigue: 0,
        time: 0,
      });
      this.athleteModels.push(model);
      this.gaits.push(gait);
    }
  }

  private applyLighting(preset: LightingPreset): void {
    this.lighting.apply(preset);
    this.stadium.setNightMode(preset === 'night');
    this.track.setTreesVisible(preset !== 'night');
  }

  private applyVenue(venueId: VenueId): void {
    const meta = VENUES.find((v) => v.id === venueId) ?? VENUES[0];
    this.stadium.setVenue(meta.id);
    this.track.setRubberColor(meta.trackColor);
  }

  private async startNewRace(nextSettings: GameSettings): Promise<void> {
    const buildChanged = nextSettings.athleteBuild !== this.settings.athleteBuild;
    this.settings = nextSettings;
    saveSettings(this.settings);
    this.playerPB = loadPB(this.settings.eventId);
    this.audio.unlock();
    this.announcer.cancel();
    this.applyVenue(this.settings.venueId ?? 'hayward');
    this.applyLighting(this.settings.lighting);
    if (buildChanged) {
      const [lod0, lod1] = await Promise.all([
        preloadAthleteGLB(this.settings.athleteBuild, 0),
        preloadAthleteGLB(this.settings.athleteBuild, 1),
      ]);
      this.glbTemplate = lod0;
      this.glbTemplateLod1 = lod1 ?? lod0;
    }
    this.paused = false;
    this.simSpeed = 1;
    this.falseStartCount = 0;
    this.bellRang = false;
    this.finishTapeSnapped = false;
    this.finishTape.reset();
    this.trackParticles.reset();
    this.race = new Race(this.settings, this.seedCounter++, this.playerPB);
    this.spawnAthletes();
    this.fsm.transition('INTRO_FLYOVER');
  }

  private quitToTitle(): void {
    this.paused = false;
    this.announcer.cancel();
    this.screens.setPaused(false);
    this.race.resetForRestart();
    this.fsm.transition('TITLE');
  }

  private setPaused(p: boolean): void {
    if (this.fsm.current === 'TITLE') return;
    this.paused = p;
    this.screens.setPaused(p);
  }

  private showIntroLane(idx: number): void {
    const r = this.race.runners[idx];
    if (!r || this.introBusy) return;
    this.introBusy = true;
    this.audio.triggerApplause(0.9);
    this.hud.showLowerThird({
      name: r.name,
      school: r.school,
      classYear: r.classYear,
      pb: r.pb,
      sb: r.sb,
      lane: r.lane,
    });
    const myIdx = idx;
    void this.announcer.introAthlete(r.lane, r.name, r.school.name).then(() => {
      this.introBusy = false;
      if (this.fsm.current !== 'ATHLETE_INTROS' || this.introIndex !== myIdx) return;
      this.introIndex++;
      if (this.introIndex >= NUM_LANES) {
        this.hud.showLowerThird(null);
        this.fsm.transition('ON_YOUR_MARKS');
      } else {
        this.showIntroLane(this.introIndex);
      }
    });
  }

  private handleImmediateInput(ev: InputEvent): void {
    if (ev.action === 'mute') {
      const m = this.audio.toggleMute();
      if (m) this.announcer.cancel();
      this.hud.showCommentary(m ? 'Audio muted' : 'Audio on');
      return;
    }
    if (ev.action === 'camera') {
      const mode = this.camDirector.toggleMode();
      this.hud.showCommentary(mode === 'chase' ? 'Camera: Player Chase' : 'Camera: TV Broadcast');
      return;
    }
    if (ev.action === 'pause') {
      if (this.fsm.current !== 'TITLE') {
        this.setPaused(!this.paused);
      }
      return;
    }
    if (this.paused) return;

    if (ev.action === 'confirm') {
      if (this.fsm.current === 'INTRO_FLYOVER') {
        this.fsm.transition('ATHLETE_INTROS');
      } else if (this.fsm.current === 'ATHLETE_INTROS') {
        this.hud.showLowerThird(null);
        this.fsm.transition('ON_YOUR_MARKS');
      } else if (this.fsm.current === 'PHOTO_FINISH') {
        this.fsm.transition('RESULTS');
      } else if (this.fsm.current === 'RESULTS') {
        this.startNewRace({ ...this.settings });
      }
      return;
    }

    if (ev.action === 'back' && this.fsm.current === 'RESULTS') {
      this.quitToTitle();
      return;
    }

    if (ev.action === 'simSpeed' && this.race.isDistance) {
      this.simSpeed = this.simSpeed === 1 ? 2 : this.simSpeed === 2 ? 4 : 1;
      this.hud.showCommentary(`Simulation speed: ${this.simSpeed}×`);
      return;
    }
    // Detect false start during ON_YOUR_MARKS or SET (sprint events only)
    if (
      !this.race.isDistance &&
      (ev.action === 'stepL' || ev.action === 'stepR') &&
      (this.fsm.current === 'ON_YOUR_MARKS' || this.fsm.current === 'SET')
    ) {
      this.falseStartCount++;
      this.fsm.transition('FALSE_START');
    }
  }

  private processRaceInputs(): void {
    const events = this.input.drain(
      (ev) => ev.action === 'stepL' || ev.action === 'stepR' || ev.action === 'lean'
    );
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.action === 'lean') {
        this.race.playerLean();
        continue;
      }
      const simT = Math.max(0, (ev.timestamp - this.raceStartPerf) / 1000);
      // Reaction < 0.100s triggers false start penalty
      if (!this.race.player.state.started && simT < 0.1) {
        this.falseStartCount++;
        this.fsm.transition('FALSE_START');
        return;
      }
      const foot: Foot = ev.action === 'stepL' ? 'L' : 'R';
      this.race.playerStep(foot, simT, this.raceCallbacks);
    }
  }

  private step(dt: number): void {
    if (this.paused) return;
    const scale =
      this.race.isDistance && (this.fsm.current === 'RUNNING' || this.fsm.current === 'FINISHING')
        ? this.simSpeed
        : 1;
    const effDt = dt * scale;
    this.elapsed += dt;
    if (scale === 1) {
      this.fsm.update(dt);
    } else {
      for (let k = 0; k < scale; k++) {
        this.fsm.update(dt);
      }
    }
    void effDt;
    this.crowd.update(dt, this.elapsed);
    this.audio.update(dt);
  }

  private render(frameDt: number): void {
    this.input.pollGamepads();

    const isRaceActive = this.fsm.current === 'RUNNING' || this.fsm.current === 'FINISHING';
    const playerSpeed = this.race.isDistance ? this.race.player.distState.v : this.race.player.state.v;
    this.audio.setSpikesSpeed(playerSpeed, isRaceActive && !this.paused);
    if (this.race.isDistance && isRaceActive && !this.bellRang) {
      const rem = this.race.event.distance - this.race.getLeaderX();
      if (rem <= 400 && rem > 350) {
        this.bellRang = true;
        this.announcer.bellLap();
      }
    }

    // Update athlete transforms, wind cloth/hair shader, reactive inertia & track particles
    if (this.replayActive && this.race.recorder.sample(this.replayT, this.replaySamples)) {
      for (let i = 0; i < this.race.runners.length; i++) {
        const s = this.replaySamples[i];
        const model = this.athleteModels[i];
        const gait = this.gaits[i];
        if (!model || !gait) continue;
        model.root.position.set(s.x, 0, laneCenterZ(this.race.runners[i].lane));
        model.setWind(this.elapsed, Math.abs(this.race.wind) + s.s * 7.5, s.phase, s.s);
        gait.update(frameDt, {
          posture: s.posture,
          phase: s.phase,
          s: s.s,
          xDist: s.x,
          leanAmount: s.leanAmount,
          fatigue: s.fatigue,
          time: this.elapsed,
        });
      }
    } else {
      const style = this.race.isDistance ? 'distance' : 'sprint';
      for (let i = 0; i < this.race.runners.length; i++) {
        const r = this.race.runners[i];
        const model = this.athleteModels[i];
        const gait = this.gaits[i];
        if (!model || !gait) continue;
        model.root.position.set(r.worldX, 0, r.worldZ);
        model.setWorldHeading(r.heading, r.curveBank);
        model.updateLOD(this.camera.position.distanceTo(model.root.position));
        const speedMs = this.race.isDistance ? r.distState.v : r.state.v;
        const stridePhase = this.race.isDistance ? r.distState.phase : r.state.phase;
        const speedNorm = this.race.isDistance
          ? clamp(r.distState.v / 8.5, 0, 1)
          : clamp(r.state.v / 11, 0, 1);
        model.setWind(
          this.elapsed,
          Math.abs(this.race.wind) + speedMs * 0.65,
          stridePhase,
          r.posture === 'run' || r.posture === 'lean' || r.posture === 'decel' ? speedNorm : 0
        );

        if (isRaceActive && speedMs > 4.2 && Math.random() < (r.isPlayer ? 0.55 : 0.25)) {
          this.trackParticles.emit(r.worldX, r.worldZ, r.heading, Math.min(1.5, speedMs / 8));
        }

        if (this.race.isDistance) {
          gait.update(frameDt, {
            posture: r.posture,
            style,
            phase: r.distState.phase,
            s: clamp(r.distState.v / 8.5, 0, 1),
            xDist: r.distState.x,
            leanAmount: 0,
            fatigue: r.distState.fatigue,
            time: this.elapsed,
          });
        } else {
          gait.update(frameDt, {
            posture: r.posture,
            style,
            phase: r.state.phase,
            s: clamp(r.state.v / 11, 0, 1),
            xDist: r.state.x,
            leanAmount: r.leanAmount,
            fatigue: r.state.fatigue,
            time: this.elapsed,
            accel: r.state.accel,
            stumbleTimer: r.state.stumbleTimer,
          });
        }
      }
    }

    this.finishTape.update(frameDt, this.race.wind);
    this.trackParticles.update(frameDt);
    const leaderDistRem = this.race.event.distance - this.race.getLeaderX();
    this.stadium.updateAtmosphere(this.elapsed, isRaceActive && leaderDistRem <= 40);

    // Track dynamic shadow frustum onto pack center anywhere around the oval
    const packX = this.replayActive ? 98 : this.race.getPackCenterX();
    const packZ = this.replayActive ? 5 : this.race.getPackCenterZ();
    this.lighting.updateShadowFocus(packX, packZ);

    const winner =
      this.race.winnerIndex != null ? this.race.runners[this.race.winnerIndex] : this.race.player;
    const introRunner = this.race.runners[this.introIndex % NUM_LANES];

    this.camDirector.update(frameDt, {
      phase: this.fsm.current,
      phaseTime: this.fsm.timeInState,
      simTime: this.race.simTime,
      isDistance: this.race.isDistance,
      leadX: this.race.getLeaderX(),
      packX,
      packZ: this.race.getPackCenterZ(),
      playerX: this.race.player.worldX,
      playerZ: this.race.player.worldZ,
      playerHeading: this.race.player.heading,
      playerLane: this.race.player.lane,
      introX: introRunner?.worldX,
      introZ: introRunner?.worldZ,
      introHeading: introRunner?.heading,
      winnerX: winner.worldX,
      winnerZ: winner.worldZ,
      winnerLane: winner.lane,
      introLane: (this.introIndex % NUM_LANES) + 1,
      distanceRemaining: this.race.event.distance - this.race.getLeaderX(),
    });

    // Update live HUD
    if (this.fsm.current === 'RUNNING' || this.fsm.current === 'FINISHING') {
      if (this.race.isDistance) {
        const dp = this.race.player.distState;
        const totalLaps = Math.max(1, Math.ceil(this.race.event.distance / 400));
        const curLap = Math.min(totalLaps, Math.floor(dp.x / 400) + 1);
        let laneStatus: string | undefined;
        if (this.race.eventId === '800m' && dp.x < dp.breakDistance) {
          laneStatus = `IN LANE ${this.race.player.lane}`;
        } else if (this.race.eventId === '800m' && dp.x < dp.breakDistance + 18) {
          laneStatus = 'BREAK TO RAIL!';
        } else if (dp.extraMeters >= 0.4) {
          laneStatus = `+${dp.extraMeters.toFixed(1)}m WIDE`;
        }
        this.hud.updateDistanceHud({
          lapText: `LAP ${curLap} / ${totalLaps}`,
          distLeft: Math.max(0, this.race.event.distance - dp.x),
          effort: dp.targetEffort,
          stamina: dp.stamina,
          kickReserve: dp.kickReserve,
          speedMs: dp.v,
          drafting: dp.drafting,
          simSpeed: this.simSpeed,
          laneStatus,
        });
      } else {
        const p = this.race.player.state;
        const period = stepPeriod(p.v, p.x);
        const cursor = p.started ? (p.t - p.lastStepT) / period : 0.0;
        const nextFoot: Foot | null = p.lastFoot === 'L' ? 'R' : p.lastFoot === 'R' ? 'L' : 'L';
        this.hud.updateRhythm(cursor, nextFoot, p.v, p.rhythm, p.fatigue);
      }
      this.hud.updateClock(this.race.simTime);

      const ranked = this.race.getRankedLive();
      const leadDist = this.race.isDistance ? ranked[0]?.distState.x ?? 0 : ranked[0]?.state.x ?? 0;
      this.hud.updateLadder(
        ranked.slice(0, 3).map((r, i) => {
          const rs = this.race.isDistance ? r.distState : r.state;
          return {
            place: i + 1,
            name: r.name,
            schoolColor: r.school.primary,
            gapText:
              i === 0
                ? rs.officialTime != null
                  ? formatRaceTime(rs.officialTime, this.race.isDistance)
                  : `${Math.min(this.race.event.distance, Math.round(rs.x))}m`
                : rs.officialTime != null
                  ? formatRaceTime(rs.officialTime, this.race.isDistance)
                  : `-${(leadDist - rs.x).toFixed(1)}m`,
            isPlayer: r.isPlayer,
          };
        })
      );
    }

    // Photo finish frozen line overlay
    if (this.fsm.current === 'PHOTO_FINISH' && this.replayFrozen) {
      this.projVec.set(100, 0.5, 5).project(this.camera);
      const lineX = (this.projVec.x * 0.5 + 0.5) * window.innerWidth;
      const results = this.race.buildResults();
      const labels: PhotoFinishLabel[] = results.slice(0, 4).map((row) => {
        this.projVec.set(100.1, 1.05, laneCenterZ(row.lane)).project(this.camera);
        return {
          screenX: lineX,
          screenY: (-this.projVec.y * 0.5 + 0.5) * window.innerHeight,
          text: `${row.place}. ${row.school.abbr} ${row.officialTime?.toFixed(2) ?? '--'}`,
          color: row.school.primary,
        };
      });
      this.screens.showPhotoFinish(lineX, labels);
    }

    // Update stadium digital clock & jumbotron at 10 Hz
    this.boardAccum += frameDt;
    if (this.boardAccum >= 0.1) {
      this.boardAccum = 0;
      this.updateVenueDisplays();
    }

    // Avoid unused warning for replayEndT (reserved for future scrubbing)
    void this.replayEndT;

    this.gfx.render(this.scene, this.camera);
    this.recordPerfSample(frameDt);
  }

  private perfSamples: number[] = [];
  private perfHudEl: HTMLElement | null = null;
  private perfHudTimer = 0;

  private recordPerfSample(frameDt: number): void {
    const ms = frameDt * 1000;
    if (ms <= 0 || ms > 1000) return;
    this.perfSamples.push(ms);
    if (this.perfSamples.length > 120) this.perfSamples.shift();

    this.perfHudTimer += frameDt;
    if (this.perfHudTimer < 0.25) return;
    this.perfHudTimer = 0;

    const n = this.perfSamples.length;
    if (n === 0) return;
    const sum = this.perfSamples.reduce((a, b) => a + b, 0);
    const avgMs = sum / n;
    const avgFps = 1000 / Math.max(0.1, avgMs);
    const sorted = [...this.perfSamples].sort((a, b) => a - b);
    const p95FrameMs = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
    const minFps = 1000 / Math.max(0.1, sorted[n - 1]);
    const info = this.gfx.renderer.info.render;

    (window as unknown as Record<string, unknown>).__ncfaPerf = {
      avgFps: Number(avgFps.toFixed(1)),
      minFps: Number(minFps.toFixed(1)),
      p95FrameMs: Number(p95FrameMs.toFixed(2)),
      drawCalls: info.calls,
      triangles: info.triangles,
      qualityTier: this.gfx.quality.tier,
      sampleCount: n,
    };

    const wantHud = new URLSearchParams(window.location.search).get('perf') === '1';
    if (wantHud) {
      if (!this.perfHudEl) {
        this.perfHudEl = document.createElement('div');
        this.perfHudEl.style.cssText = `
          position:fixed; bottom:12px; left:12px; z-index:999;
          background:rgba(8,12,18,.88); color:#f2f5f8; padding:6px 10px;
          border-left:3px solid #22c55e; border-radius:3px;
          font:700 11px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace;
          pointer-events:none;
        `;
        document.body.appendChild(this.perfHudEl);
      }
      this.perfHudEl.textContent = `${avgFps.toFixed(0)} FPS | p95 ${p95FrameMs.toFixed(1)}ms | ${info.calls} dc | ${(info.triangles / 1000).toFixed(0)}k tris`;
    }
  }

  private updateVenueDisplays(): void {
    const tStr = formatRaceTime(this.race.simTime);
    this.stadium.updateClock(tStr);
    const ranked = this.race.getRankedLive();
    this.stadium.updateVideoBoard(
      this.fsm.current === 'RESULTS'
        ? `OFFICIAL RESULTS • ${this.race.event.label.toUpperCase()}`
        : this.race.event.shortLabel,
      tStr,
      ranked.slice(0, 5).map((r, i) => {
        const rs = this.race.isDistance ? r.distState : r.state;
        return {
          label: `${i + 1}. ${r.name} (${r.school.abbr})`,
          value: rs.dq
            ? 'DQ'
            : rs.officialTime != null
              ? formatRaceTime(rs.officialTime, this.race.isDistance)
              : `${Math.min(this.race.event.distance, Math.round(rs.x))}m`,
          color: r.school.primary,
        };
      })
    );
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.gfx.resize(window.innerWidth, window.innerHeight);
  };
}
