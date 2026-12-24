import * as THREE from 'three';
import { AnimationDiagnostics } from '../athlete/AnimationDiagnostics';
import { AthleteModel, LodLevel, preloadAllSpikes, preloadAthleteGLB, preloadSpikeGLB } from '../athlete/AthleteModel';
import { walkPhaseStep } from '../athlete/MotionGraph';
import { ProceduralGait, RunningStyle } from '../athlete/ProceduralGait';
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
import { createEmptyRunnerSample, RecordedRunnerSample } from '../sim/Recorder';
import { clamp, Foot, stepPeriod } from '../sim/SprintPhysics';
import { Hud } from '../ui/Hud';
import { PhotoFinishLabel, PhotoFinishMeta, Screens } from '../ui/Screens';
import { Crowd } from '../world/Crowd';
import { CityEnvironments } from '../world/CityEnvironments';
import { FinishTape } from '../world/FinishTape';
import { MeetPersonnel } from '../world/MeetPersonnel';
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

function eventRunningStyle(eventId: EventId): RunningStyle {
  if (eventId === '100m') return 'sprint';
  if (eventId === '400m') return 'long_sprint';
  if (eventId === '800m') return '800m';
  if (eventId === '5000m') return '5000m';
  return '1500m';
}

export class Game {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly gfx: Renderer;
  private readonly lighting: Lighting;
  private readonly track: Track;
  private readonly stadium: Stadium;
  private readonly cityEnv: CityEnvironments;
  private readonly meetPersonnel: MeetPersonnel;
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
  private introTimer = 0;
  private startGuardTimer = 0;
  private bellRang = false;
  private finishTapeSnapped = false;

  // Title 3D Athlete & Gear preview state
  private gearPreviewOpen = false;
  private gearYawOffset = 0.25;
  private gearDragging = false;
  private gearLastX = 0;
  private snapNextCam = false;
  private readonly postRacePos = new Map<number, { x: number; z: number; heading: number; walkPhase: number }>();
  private readonly motionDiag = new AnimationDiagnostics();
  private glbTemplateLod2: THREE.Group | null = null;

  // Replay / Photo-finish state (Phase 11 interactive — NO auto-dismiss!)
  private replayActive = false;
  private replayPlaying = false;
  private replaySpeed = 0.25;
  private replayT = 0;
  private replayStartT = 0;
  private replayFreezeT = 0;
  private replayEndT = 0;
  private replayFrozen = false;
  private replaySlitCanvas: HTMLCanvasElement | null = null;
  private readonly replaySamples: RecordedRunnerSample[];
  private readonly projVec = new THREE.Vector3();

  private seedCounter = 2027;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement, screensRoot: HTMLElement) {
    const qTier = resolveQualityTier(this.settings.qualityTier);
    const qCfg = getQualityConfig(qTier);
    this.gfx = new Renderer(canvas, qCfg);

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.45, 4200);
    this.gfx.initComposer(this.scene, this.camera);

    this.lighting = new Lighting(this.scene, this.gfx);
    this.track = new Track(
      Math.min(qCfg.anisotropy, this.gfx.renderer.capabilities.getMaxAnisotropy()),
      qTier === 'ultra' || qTier === 'high'
    );
    this.scene.add(this.track.group);

    this.stadium = new Stadium();
    this.stadium.setVolumetricsEnabled(qCfg.volumetrics);
    this.scene.add(this.stadium.group);

    this.cityEnv = new CityEnvironments();
    this.scene.add(this.cityEnv.group);

    this.meetPersonnel = new MeetPersonnel();
    this.scene.add(this.meetPersonnel.group);

    this.scene.add(this.finishTape.group);
    this.scene.add(this.trackParticles.points);

    const homeSchool = SCHOOLS.find((s) => s.id === this.settings.schoolId) ?? SCHOOLS[0];
    this.crowd = new Crowd(
      this.stadium.mainSeats,
      this.stadium.backSeats,
      qCfg.crowdCount,
      homeSchool.primary,
      homeSchool.secondary,
      this.stadium.curveSeats
    );
    this.scene.add(this.crowd.group);

    this.scene.add(this.athletesGroup);
    this.camDirector = new CameraDirector(this.camera);

    this.replaySamples = Array.from({ length: NUM_LANES }, () => createEmptyRunnerSample());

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
      (venueId) => this.applyVenue(venueId),
      (open, previewDraft) => this.handleGearPreviewChange(open, previewDraft),
      (nextQuality) => {
        this.settings.qualityTier = nextQuality;
        saveSettings(this.settings);
      },
      {
        onTogglePlay: () => {
          this.replayPlaying = !this.replayPlaying;
          this.replayFrozen = !this.replayPlaying;
          this.syncPhotoFinishUI();
        },
        onSetSpeed: (spd) => {
          this.replaySpeed = spd;
          this.syncPhotoFinishUI();
        },
        onScrub: (norm) => {
          this.replayT = this.replayStartT + norm * Math.max(0.01, this.replayEndT - this.replayStartT);
          this.replayPlaying = false;
          this.replayFrozen = true;
          this.syncPhotoFinishUI();
        },
        onContinueResults: () => {
          this.fsm.transition('RESULTS');
        },
      }
    );

    const canvasEl = this.gfx.renderer.domElement;
    canvasEl.addEventListener('pointerdown', (e) => {
      if (this.fsm.current === 'TITLE' && this.gearPreviewOpen) {
        this.gearDragging = true;
        this.gearLastX = e.clientX;
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.gearDragging) return;
      const dx = e.clientX - this.gearLastX;
      this.gearLastX = e.clientX;
      this.gearYawOffset -= dx * 0.01;
    });
    window.addEventListener('pointerup', () => {
      this.gearDragging = false;
    });

    this.applyVenue(this.settings.venueId ?? 'hayward');
    this.applyLighting(this.settings.lighting);
    this.track.setStartingBlocksForEvent(this.race.eventId);
    this.meetPersonnel.setEvent(this.race.eventId);

    // Handle immediate global utility keys (mute, camera, pause, skips)
    this.input.onPress((ev) => this.handleImmediateInput(ev));

    this.fsm = createRaceStateMachine({
      TITLE: {
        enter: () => {
          this.paused = false;
          this.replayActive = false;
          this.postRacePos.clear();
          this.screens.showTitle();
          this.hud.setLetterbox(false);
          this.hud.setIntroSkipVisible(false);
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
          this.introTimer = 0;
          this.hud.setIntroSkipVisible(true);
          this.showIntroLane(0);
        },
        update: (dt) => {
          // Phase 9: Authoritative clock advances introductions regardless of TTS availability!
          this.introTimer += dt;
          if (this.introTimer >= 2.65) {
            this.introTimer = 0;
            this.introIndex++;
            if (this.introIndex >= NUM_LANES) {
              this.hud.showLowerThird(null);
              this.fsm.transition('ON_YOUR_MARKS');
            } else {
              this.showIntroLane(this.introIndex);
            }
          }
        },
        exit: () => {
          this.announcer.cancel();
          this.hud.setIntroSkipVisible(false);
          this.hud.showLowerThird(null);
        },
      },
      ON_YOUR_MARKS: {
        enter: () => {
          this.input.clear();
          this.startGuardTimer = 0.25;
          this.hud.setLetterbox(false);
          this.hud.setIntroSkipVisible(false);
          this.hud.setRaceChromeVisible(true);
          this.hud.setRhythmVisible(false);
          if (!this.race.usesBlocks) {
            this.setHoldDuration = this.race.rng.range(2.6, 3.6);
            this.hud.showBigCall('ON YOUR MARKS', 'Standing start — wait for the gun');
          } else {
            this.hud.showBigCall('ON YOUR MARKS', this.race.eventId === '400m' ? 'Load into staggered blocks — stand by' : 'Stand by for the starter');
          }
          this.race.setAllPosture('marks');
          this.crowd.setExcitement(0.05);
          this.audio.setExcitement(0.05);
          this.announcer.starterMarks(!this.race.usesBlocks);
        },
        update: (dt, t) => {
          if (this.startGuardTimer > 0) this.startGuardTimer = Math.max(0, this.startGuardTimer - dt);
          if (!this.race.usesBlocks) {
            if (t >= this.setHoldDuration) this.fsm.transition('GUN');
          } else {
            if (t >= 3.0) this.fsm.transition('SET');
          }
        },
      },
      SET: {
        enter: () => {
          this.input.clear();
          this.startGuardTimer = 0.15;
          this.setHoldDuration = this.race.rng.range(1.3, 2.2);
          this.race.setAllPosture('set');
          this.hud.showBigCall('SET', 'Wait for the gun');
          this.crowd.setExcitement(0.04);
          this.audio.setExcitement(0.04);
          this.announcer.starterSet();
        },
        update: (dt, t) => {
          if (this.startGuardTimer > 0) this.startGuardTimer = Math.max(0, this.startGuardTimer - dt);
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
            if (this.race.eventId === '400m' && !this.race.player.distState.started) {
              const launchEvents = this.input.drain(
                (ev) => ev.action === 'stepL' || ev.action === 'stepR' || ev.action === 'lean'
              );
              if (launchEvents.length > 0) {
                const simT = Math.max(0, (launchEvents[0].timestamp - this.raceStartPerf) / 1000);
                if (simT < 0.1) {
                  this.falseStartCount++;
                  this.fsm.transition('FALSE_START');
                  return;
                }
                this.race.playerBlockLaunch(simT);
                if (this.race.player.distState.reaction != null) {
                  this.hud.setReaction(this.race.player.distState.reaction);
                  this.hud.showCommentary(`Block reaction: ${this.race.player.distState.reaction.toFixed(3)}s`);
                }
              }
            }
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
          const finishedRows = results.filter((r) => !r.dq && !r.dnf && r.officialTime != null);
          const top2Gap =
            finishedRows.length >= 2
              ? Math.abs(finishedRows[1].officialTime! - finishedRows[0].officialTime!)
              : 1;
          const playerInTop3 = finishedRows.slice(0, 3).some((r) => r.isPlayer);
          const shouldReplay =
            this.race.firstFinishTime !== null &&
            this.race.recorder.frameCount > 10 &&
            (top2Gap <= 0.15 || playerInTop3);

          if (!shouldReplay) {
            this.fsm.transition('RESULTS');
            return;
          }

          this.replayActive = true;
          this.replayPlaying = true;
          this.replayFrozen = false;
          this.replaySpeed = 0.25;
          this.finishTape.setPostsVisible(false);
          const winT = this.race.firstFinishTime!;
          const thirdT = finishedRows[2]?.rawTime ?? winT + 0.25;
          this.replayStartT = Math.max(0, winT - 1.0);
          this.replayFreezeT = winT;
          this.replayEndT = Math.min(this.race.simTime, Math.max(winT + 0.35, thirdT + 0.2));
          this.replayT = this.replayStartT;
          this.replaySlitCanvas = this.buildSlitScanCanvas(winT);
          this.hud.setLetterbox(true, true);
          this.hud.showCommentary('Photo Finish Replay — Scrub or press Official Results when ready');
          this.crowd.setExcitement(0.85);
          this.audio.setExcitement(0.85);
          this.syncPhotoFinishUI();
        },
        update: (dt) => {
          if (!this.replayActive || !this.replayPlaying) return;
          this.replayT += dt * this.replaySpeed;
          if (this.replayT >= this.replayEndT) {
            this.replayT = this.replayFreezeT;
            this.replayPlaying = false;
            this.replayFrozen = true;
          }
          this.syncPhotoFinishUI();
        },
        exit: () => {
          this.replayActive = false;
          this.replayPlaying = false;
          this.finishTape.setPostsVisible(true);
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
          this.hud.hideCommentary();
          this.screens.showResults(rows, this.race.wind, this.race.event.label, this.race.isDistance);
          this.crowd.setExcitement(0.45);
          this.audio.setExcitement(0.45);
          this.audio.triggerApplause(3.2);
          if (rows[0] && rows[0].officialTime != null && !rows[0].dq) {
            const pRow = rows.find((x) => x.isPlayer);
            const place = pRow?.place ?? 8;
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
    // Phase 19: Fixed 60 Hz sim clock with max 6 catch-up steps (100ms budget) prevents slow-motion clocks at lower FPS
    this.loop = new Loop(
      (dt) => this.step(dt),
      (frameDt) => this.render(frameDt),
      60,
      6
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
    const activeSpike = (this.settings.spikeModel ?? 'maxfly2') as SpikeModelId;
    const [lod0, lod1] = await Promise.all([
      preloadAthleteGLB(this.settings.athleteBuild, 0),
      preloadAthleteGLB(this.settings.athleteBuild, 1),
      preloadSpikeGLB(activeSpike, 0),
    ]);
    this.glbTemplate = lod0;
    this.glbTemplateLod1 = lod1 ?? lod0;
    this.spawnAthletes();
    this.screens.setReady();

    // Non-blocking background streaming for LOD2, remaining spikes & opposite build
    void preloadAthleteGLB(this.settings.athleteBuild, 2).then((t) => {
      this.glbTemplateLod2 = t;
    });
    void preloadAllSpikes();
  }

  private spawnAthletes(): void {
    for (const prev of this.athleteModels) {
      prev.dispose();
    }
    while (this.athletesGroup.children.length > 0) {
      this.athletesGroup.remove(this.athletesGroup.children[0]);
    }
    this.athleteModels = [];
    this.gaits = [];

    const aiSpikePool: readonly SpikeModelId[] = this.race.isDistance
      ? DISTANCE_SPIKE_IDS
      : SPRINT_SPIKE_IDS;

    const style = eventRunningStyle(this.race.eventId);
    const forceLod = this.gfx.quality.forceLod;
    for (const r of this.race.runners) {
      const spikeModel: SpikeModelId = r.isPlayer
        ? this.settings.spikeModel
        : aiSpikePool[(r.index + this.race.seed) % aiSpikePool.length];
      const useLod: LodLevel = forceLod ?? (r.isPlayer ? 0 : Math.abs(r.lane - (this.race.player?.lane ?? 4)) <= 1 ? 1 : 2);
      const tpl =
        useLod === 0
          ? this.glbTemplate
          : useLod === 1
            ? (this.glbTemplateLod1 ?? this.glbTemplate)
            : (this.glbTemplateLod2 ?? this.glbTemplateLod1 ?? this.glbTemplate);
      const model = new AthleteModel(
        {
          school: r.school,
          skinColor: r.skinColor,
          spikeColor: r.spikeColor,
          spikeModel,
          bibNumber: 101 + r.lane + (r.isPlayer ? 0 : r.index * 7),
          laneNumber: r.lane,
          bibMode: r.bibMode,
          apparelTop: r.apparelTop,
          apparelBottom: r.apparelBottom,
          hairStyle: r.hairStyle,
          hairColor: r.hairColor,
          heightScale: r.heightScale,
          buildWidth: r.buildWidth,
          hasHeadband: r.hasHeadband,
          hasArmSleeve: r.hasArmSleeve,
          physique: this.race.isDistance && this.race.eventId !== '400m' ? 'distance' : 'sprint',
          diversityMorphs: r.diversityMorphs,
          initialLod: useLod,
          pruneUnusedMeshes: true,
        },
        tpl
      );
      model.root.position.set(r.worldX, 0, r.worldZ);
      model.setWorldHeading(r.heading, r.curveBank);
      this.athletesGroup.add(model.root);
      const gait = new ProceduralGait(model);
      gait.snap({
        posture: 'stand',
        style,
        phase: 0,
        s: 0,
        xDist: 0,
        leanAmount: 0,
        fatigue: 0,
        time: 0,
        individualOffset: r.individualOffset,
      });
      this.athleteModels.push(model);
      this.gaits.push(gait);
    }
  }

  private applyLighting(preset: LightingPreset): void {
    this.lighting.apply(preset);
    this.stadium.setNightMode(preset === 'night');
    this.cityEnv.setNightMode(preset === 'night');
    this.track.setTreesVisible(preset !== 'night');
  }

  private applyVenue(venueId: VenueId): void {
    const meta = VENUES.find((v) => v.id === venueId) ?? VENUES[0];
    this.stadium.setVenue(meta.id);
    this.track.setRubberColor(meta.trackColor);
    this.track.setVenueMode(meta.id);
    this.cityEnv.setVenue(meta.id);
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
    this.track.setStartingBlocksForEvent(this.race.eventId);
    this.meetPersonnel.setEvent(this.race.eventId);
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
    this.postRacePos.clear();
    this.motionDiag.reset();
    this.race = new Race(this.settings, this.seedCounter++, this.playerPB);
    this.track.setStartingBlocksForEvent(this.race.eventId);
    this.meetPersonnel.setEvent(this.race.eventId);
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

  private async handleGearPreviewChange(open: boolean, previewDraft?: GameSettings): Promise<void> {
    if (this.gearPreviewOpen !== open) {
      this.snapNextCam = true;
    }
    this.gearPreviewOpen = open;
    if (!previewDraft) return;
    const buildChanged = previewDraft.athleteBuild !== this.settings.athleteBuild;
    this.settings = { ...this.settings, ...previewDraft };
    saveSettings(this.settings);
    if (buildChanged) {
      const [lod0, lod1] = await Promise.all([
        preloadAthleteGLB(this.settings.athleteBuild, 0),
        preloadAthleteGLB(this.settings.athleteBuild, 1),
      ]);
      this.glbTemplate = lod0;
      this.glbTemplateLod1 = lod1 ?? lod0;
    }
    this.race = new Race(this.settings, this.seedCounter, this.playerPB);
    this.race.setAllPosture('stand');
    this.spawnAthletes();
  }

  private buildSlitScanCanvas(winT: number): HTMLCanvasElement {
    const w = 360;
    const h = 112;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#070b11';
    ctx.fillRect(0, 0, w, h);

    const tStart = winT - 0.35;
    const tSpan = 0.85;
    const rowH = h / NUM_LANES;
    const finishDist = this.race.event.distance;
    const scratch: RecordedRunnerSample[] = Array.from({ length: NUM_LANES }, () => createEmptyRunnerSample());

    // Lane dividers
    for (let l = 0; l < NUM_LANES; l++) {
      ctx.fillStyle = l % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(0, l * rowH, w, rowH - 1);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.font = 'bold 9px ui-monospace, monospace';
      ctx.fillText(`L${l + 1}`, 4, l * rowH + rowH * 0.72);
    }

    // Slit-scan torso crossing trace across recorded 60Hz snapshots
    for (let px = 0; px < w; px++) {
      const sampleT = tStart + (px / w) * tSpan;
      if (!this.race.recorder.sample(sampleT, scratch)) continue;
      for (let i = 0; i < this.race.runners.length; i++) {
        const r = this.race.runners[i];
        const s = scratch[i];
        const torsoX = s.x + s.leanAmount * 0.14;
        const delta = torsoX - finishDist;
        if (Math.abs(delta) < 0.28) {
          const y = (r.lane - 1) * rowH;
          const intensity = 1 - Math.abs(delta) / 0.28;
          ctx.fillStyle = r.school.primary;
          ctx.globalAlpha = Math.min(1, 0.35 + intensity * 0.75);
          ctx.fillRect(px, y + 2, 2, rowH - 4);
        }
      }
    }
    ctx.globalAlpha = 1;

    // Red official finish trigger plane (at winning timestamp)
    const winPx = Math.round(((winT - tStart) / tSpan) * w);
    ctx.fillStyle = '#ff3b3b';
    ctx.fillRect(winPx, 0, 2, h);
    ctx.fillStyle = '#f2c318';
    ctx.font = 'bold 9px ui-monospace, monospace';
    ctx.fillText('SIMULATED LINE-SCAN (TORSO PLANE)', Math.max(24, winPx - 80), 10);
    return c;
  }

  private syncPhotoFinishUI(): void {
    if (this.fsm.current !== 'PHOTO_FINISH' || !this.replayActive) return;
    this.projVec.set(100, 0.5, 5).project(this.camera);
    const lineX = (this.projVec.x * 0.5 + 0.5) * window.innerWidth;
    const results = this.race.buildResults();
    const labels: PhotoFinishLabel[] = results.slice(0, 5).map((row) => {
      this.projVec.set(100.1, 1.05, laneCenterZ(row.lane)).project(this.camera);
      const rankTxt = row.dq ? 'DQ' : row.dnf ? 'DNF' : `${row.place}.`;
      const timeTxt = row.officialTime != null ? formatRaceTime(row.officialTime, this.race.isDistance) : '--';
      return {
        screenX: lineX,
        screenY: (-this.projVec.y * 0.5 + 0.5) * window.innerHeight,
        text: `${rankTxt} ${row.school.abbr} ${timeTxt}`,
        color: row.school.primary,
      };
    });
    const span = Math.max(0.01, this.replayEndT - this.replayStartT);
    const meta: PhotoFinishMeta = {
      playing: this.replayPlaying,
      speed: this.replaySpeed,
      progress: clamp((this.replayT - this.replayStartT) / span, 0, 1),
      timeSec: this.replayT,
      slitCanvas: this.replaySlitCanvas,
    };
    this.screens.showPhotoFinish(lineX, labels, meta);
  }

  private showIntroLane(idx: number): void {
    const r = this.race.runners[idx];
    if (!r) return;
    this.audio.triggerApplause(0.9);
    this.hud.showLowerThird({
      name: r.name,
      school: r.school,
      classYear: r.classYear,
      pb: r.pb,
      sb: r.sb,
      lane: r.lane,
    });
    // Fire-and-forget narration so audio delays/failures NEVER freeze intros (Phase 9)
    void this.announcer.introAthlete(r.lane, r.name, r.school.name).catch(() => {});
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
      const label =
        mode === 'chase'
          ? 'Camera: Player Chase'
          : mode === 'tactical'
            ? 'Camera: Elevated Tactical'
            : mode === 'drone'
              ? this.settings.venueId === 'franklin'
                ? 'Camera: Philadelphia Drone Aerial'
                : 'Camera: Stadium Drone Aerial'
              : 'Camera: TV Broadcast';
      this.hud.showCommentary(label);
      return;
    }
    if (ev.action === 'pause') {
      if (this.fsm.current !== 'TITLE') {
        this.setPaused(!this.paused);
      }
      return;
    }
    if (this.paused) return;

    if (ev.action === 'confirm' || (ev.action === 'lean' && this.fsm.current === 'ATHLETE_INTROS')) {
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
    // Phase 10: Guard prevents residual menu/skip presses from causing accidental false starts (100m AND 400m blocks!)
    if (
      this.race.usesBlocks &&
      this.startGuardTimer <= 0 &&
      (ev.action === 'stepL' || ev.action === 'stepR' || (this.race.eventId === '400m' && ev.action === 'lean')) &&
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
    const style = eventRunningStyle(this.race.eventId);
    if (this.replayActive && this.race.recorder.sample(this.replayT, this.replaySamples)) {
      for (let i = 0; i < this.race.runners.length; i++) {
        const s = this.replaySamples[i];
        const model = this.athleteModels[i];
        const gait = this.gaits[i];
        if (!model || !gait) continue;
        // V3 Curve & Pack Replay: restore authoritative world transform + heading + bank!
        model.root.position.set(s.worldX, 0, s.worldZ);
        model.setWorldHeading(s.heading, s.curveBank);
        model.forceLOD(0);
        model.setWind(this.elapsed, Math.abs(this.race.wind) + s.speedMs * 0.65, s.phase, s.s);
        gait.update(frameDt, {
          posture: s.posture,
          style,
          phase: s.phase,
          s: s.s,
          speedMs: s.speedMs,
          worldHeading: s.heading,
          xDist: s.x,
          leanAmount: s.leanAmount,
          fatigue: s.fatigue,
          time: this.elapsed,
          reaction: s.reaction,
          individualOffset: this.race.runners[i].individualOffset,
        });
      }
    } else {
      const heroIdx =
        this.fsm.current === 'ATHLETE_INTROS'
          ? this.introIndex % NUM_LANES
          : this.fsm.current === 'RESULTS' && this.race.winnerIndex != null
            ? this.race.winnerIndex
            : this.race.player.index;

      for (let i = 0; i < this.race.runners.length; i++) {
        const r = this.race.runners[i];
        const model = this.athleteModels[i];
        const gait = this.gaits[i];
        if (!model || !gait) continue;

        // V3 Post-Race Action Graph: translate ONLY during run_out, walk_to_apron, or walk_off!
        let drawX = r.worldX;
        let drawZ = r.worldZ;
        let drawHeading = r.heading;
        let drawBank = r.curveBank;
        let isWalking = false;
        let walkPhase = this.race.isDistance ? r.distState.phase : r.state.phase;
        let effectiveSpeedMs = this.race.isDistance ? r.distState.v : r.state.v;

        if (r.postRace.stage === 'walk_to_apron' || r.postRace.stage === 'walk_off') {
          isWalking = true;
          drawBank = 0;
          const prev = this.postRacePos.get(r.index) ?? {
            x: r.worldX,
            z: r.worldZ,
            heading: r.heading,
            walkPhase: 0,
          };
          const tx = r.postRace.stage === 'walk_to_apron' ? r.postRace.destX : r.postRace.walkOffX;
          const tz = r.postRace.stage === 'walk_to_apron' ? r.postRace.destZ : r.postRace.walkOffZ;
          const dx = tx - prev.x;
          const dz = tz - prev.z;
          const dist = Math.hypot(dx, dz);
          const walkSpeed = r.postRace.stage === 'walk_off' ? 1.32 : 1.48;
          if (dist > 0.08) {
            const stepM = Math.min(dist, walkSpeed * frameDt);
            prev.x += (dx / dist) * stepM;
            prev.z += (dz / dist) * stepM;
            prev.heading = Math.atan2(-dz, dx);
            prev.walkPhase = (prev.walkPhase + walkPhaseStep(walkSpeed, frameDt)) % 1;
            effectiveSpeedMs = walkSpeed;
          } else {
            effectiveSpeedMs = 0;
            if (r.postRace.stage === 'walk_to_apron') {
              r.postRace.stage = 'react';
              r.postRace.stageTime = 0;
            }
          }
          this.postRacePos.set(r.index, prev);
          drawX = prev.x;
          drawZ = prev.z;
          drawHeading = prev.heading;
          walkPhase = prev.walkPhase;
        } else if (r.postRace.stage === 'react' || r.postRace.stage === 'recover') {
          // STRICT ZERO-SLIDE GUARANTEE: lock runner position during static reaction/recovery!
          const prev = this.postRacePos.get(r.index) ?? {
            x: r.worldX,
            z: r.worldZ,
            heading: r.heading,
            walkPhase: 0,
          };
          this.postRacePos.set(r.index, prev);
          drawX = prev.x;
          drawZ = prev.z;
          drawHeading = prev.heading;
          drawBank = 0;
          effectiveSpeedMs = 0;
        } else if (r.postRace.stage === 'run_out') {
          this.postRacePos.set(r.index, { x: r.worldX, z: r.worldZ, heading: r.heading, walkPhase: 0 });
        }

        model.root.position.set(drawX, 0, drawZ);
        model.setWorldHeading(drawHeading, drawBank);
        const camDist = this.camera.position.distanceTo(model.root.position);
        const desiredLod: LodLevel =
          i === heroIdx || this.gearPreviewOpen || camDist < 14
            ? 0
            : camDist < 32
              ? 1
              : 2;
        model.forceLOD(i === heroIdx || this.gearPreviewOpen ? 0 : null);
        if (i !== heroIdx && !this.gearPreviewOpen) model.updateLOD(camDist);
        void desiredLod;

        const speedNorm = isWalking
          ? clamp(effectiveSpeedMs / 2.2, 0, 1)
          : this.race.isDistance
            ? clamp(effectiveSpeedMs / 8.5, 0, 1)
            : clamp(effectiveSpeedMs / 11, 0, 1);
        model.setWind(
          this.elapsed,
          Math.abs(this.race.wind) + effectiveSpeedMs * 0.65,
          walkPhase,
          isWalking || r.posture === 'run' || r.posture === 'lean' || r.posture === 'decel' ? speedNorm : 0
        );
        const curFatigue = this.race.isDistance ? r.distState.accumulatedFatigue : r.state.fatigue;
        model.setSweat(clamp(curFatigue * 1.15 + (isRaceActive ? 0.12 : 0), 0, 1));

        // Phase 19: Subtle sprint push-off specks only (no smoky distance clouds!)
        if (!this.race.isDistance && isRaceActive && !isWalking && effectiveSpeedMs > 5.0 && Math.random() < (r.isPlayer ? 0.25 : 0.14)) {
          this.trackParticles.emit(drawX, drawZ, drawHeading, Math.min(1.0, effectiveSpeedMs / 10.5));
        }

        const reaction =
          r.postRace.stage === 'react' || r.postRace.stage === 'recover'
            ? r.postRace.reaction
            : 'none';

        const blockTargets =
          this.race.usesBlocks && (r.posture === 'marks' || r.posture === 'set')
            ? this.track.getBlockTargets(this.race.eventId, r.lane)
            : null;

        if (this.race.isDistance) {
          gait.update(frameDt, {
            posture: r.posture,
            style,
            phase: walkPhase,
            s: speedNorm,
            speedMs: effectiveSpeedMs,
            worldHeading: drawHeading,
            xDist: r.distState.x,
            leanAmount: 0,
            fatigue: r.distState.fatigue,
            time: this.elapsed,
            postRaceStage: r.postRace.stage,
            reaction,
            isWalking,
            individualOffset: r.individualOffset,
            blockTargets,
          });
        } else {
          gait.update(frameDt, {
            posture: r.posture,
            style,
            phase: walkPhase,
            s: speedNorm,
            speedMs: effectiveSpeedMs,
            worldHeading: drawHeading,
            xDist: r.state.x,
            leanAmount: r.leanAmount,
            fatigue: r.state.fatigue,
            time: this.elapsed,
            accel: r.state.accel,
            stumbleTimer: r.state.stumbleTimer,
            postRaceStage: r.postRace.stage,
            reaction,
            isWalking,
            individualOffset: r.individualOffset,
            blockTargets,
          });
        }
        this.motionDiag.record(r.isPlayer, gait.lastMotionState, style, effectiveSpeedMs, gait.lastTelemetry);
      }
      (window as unknown as Record<string, unknown>).__ncfaMotion = this.motionDiag.snapshot();
    }

    this.finishTape.update(frameDt, this.race.wind);
    this.trackParticles.update(frameDt);
    this.cityEnv.update(this.elapsed);
    const leaderDistRem = this.race.event.distance - this.race.getLeaderX();
    this.stadium.updateAtmosphere(this.elapsed, isRaceActive && leaderDistRem <= 40);

    // Cinematic DoF (drone/intro/photo-finish) & sprint speed motion blur
    const dofOn =
      this.fsm.current === 'TITLE' ||
      this.fsm.current === 'INTRO_FLYOVER' ||
      this.fsm.current === 'ATHLETE_INTROS' ||
      this.fsm.current === 'PHOTO_FINISH' ||
      this.camDirector.mode === 'drone';
    const dofAmt = this.gearPreviewOpen ? 0.25 : dofOn ? 0.42 : 0.0;
    const motionAmt = isRaceActive && playerSpeed > 8.6 ? clamp((playerSpeed - 8.6) / 3.0, 0, 0.42) : 0.0;
    this.gfx.setPostEffects(dofAmt, motionAmt);

    // Track dynamic shadow frustum onto pack center anywhere around the oval
    const packX = this.replayActive ? 98 : this.race.getPackCenterX();
    const packZ = this.replayActive ? 5 : this.race.getPackCenterZ();
    this.lighting.updateShadowFocus(packX, packZ);

    const winner =
      this.race.winnerIndex != null ? this.race.runners[this.race.winnerIndex] : this.race.player;
    const introRunner = this.race.runners[this.introIndex % NUM_LANES];

    const camInputs = {
      phase: this.fsm.current,
      phaseTime: this.fsm.timeInState,
      simTime: this.race.simTime,
      isDistance: this.race.isDistance,
      venueId: this.settings.venueId,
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
      gearPreview: this.gearPreviewOpen,
      gearYawOffset: this.gearYawOffset,
    };
    if (this.snapNextCam) {
      this.snapNextCam = false;
      this.camDirector.snap(camInputs);
    } else {
      this.camDirector.update(frameDt, camInputs);
    }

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

    // Photo finish frozen line overlay is synced directly via syncPhotoFinishUI() (no auto-dismiss)
    if (this.fsm.current === 'PHOTO_FINISH' && this.replayFrozen) {
      this.syncPhotoFinishUI();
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
          position:fixed; bottom:max(8px, env(safe-area-inset-bottom)); right:max(8px, env(safe-area-inset-right)); z-index:999;
          background:rgba(8,12,18,.88); color:#f2f5f8; padding:5px 8px; max-width:calc(100vw - 16px);
          border-left:3px solid #22c55e; border-radius:3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
          font:700 10px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace;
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
