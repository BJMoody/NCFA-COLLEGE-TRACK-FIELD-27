import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AthleteBuild, SCHOOLS, SKIN_PALETTE, SPIKE_PALETTE } from '../game/data';
import { PostRaceReaction } from '../sim/PostRaceBehaviour';
import { PostureName } from '../sim/Recorder';
import { BlockContactTargets } from '../world/Track';
import {
  ApparelBottom,
  ApparelTop,
  AthleteModel,
  BibMode,
  HAIR_STYLES,
  HairStyleId,
  LodLevel,
  preloadAllSpikes,
  preloadAthleteGLB,
} from './AthleteModel';
import { ProceduralGait, RunningStyle } from './ProceduralGait';
import { SPIKE_MODELS, SpikeModelId } from './SpikeTextures';

const POST_RACE_REACTIONS: readonly PostRaceReaction[] = [
  'none',
  'victory_fist',
  'arms_raised',
  'hands_on_hips',
  'hands_on_knees',
  'hands_on_head',
  'kneel_one',
  'sit_track',
  'lie_back',
  'disappointed_shake',
  'congratulate_partner',
  'distressed_crouch',
];

const RUN_STYLES: readonly RunningStyle[] = [
  'sprint',
  'long_sprint',
  '800m',
  '1500m',
  '5000m',
];

export async function startAthleteDebug(canvas: HTMLCanvasElement): Promise<void> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x18202c);

  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.05, 100);
  camera.position.set(1.2, 1.32, 3.4);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.92, 0);
  controls.enableDamping = true;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xdce8ff, 0x3b4438, 1.25));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
  sun.position.set(3, 5, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xaecbff, 0.9);
  rim.position.set(-3, 3, -3);
  scene.add(rim);

  const grid = new THREE.GridHelper(6, 12, 0x557799, 0x2c3642);
  scene.add(grid);

  const axes = new THREE.AxesHelper(1.2);
  axes.position.y = 0.01;
  scene.add(axes);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshStandardMaterial({ color: 0x242c36, roughness: 0.9 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Painted white starting line at x = 0 + actual modular starting_block.glb at (-0.55, 0, 0)!
  const startLine = new THREE.Mesh(
    new THREE.PlaneGeometry(0.055, 1.4),
    new THREE.MeshStandardMaterial({ color: 0xf4f4ee, roughness: 0.6 })
  );
  startLine.rotation.x = -Math.PI / 2;
  startLine.position.set(0.0, 0.002, 0);
  scene.add(startLine);

  const blockAnchor = new THREE.Group();
  blockAnchor.position.set(-0.55, 0, 0);
  blockAnchor.visible = false;
  scene.add(blockAnchor);
  new GLTFLoader().loadAsync('./models/aaa/track/starting_block.glb').then((gltf) => {
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    blockAnchor.add(gltf.scene);
  }).catch(() => undefined);

  const debugBlockTargets: BlockContactTargets = {
    frontPedalWorld: new THREE.Vector3(-0.45, 0.088, -0.115),
    rearPedalWorld: new THREE.Vector3(-0.74, 0.094, 0.115),
    frontPedalNormal: new THREE.Vector3(Math.sin(THREE.MathUtils.degToRad(50)), Math.cos(THREE.MathUtils.degToRad(50)), 0).normalize(),
    rearPedalNormal: new THREE.Vector3(Math.sin(THREE.MathUtils.degToRad(62)), Math.cos(THREE.MathUtils.degToRad(62)), 0).normalize(),
    leftHandWorld: new THREE.Vector3(-0.06, 0.0, -0.21),
    rightHandWorld: new THREE.Vector3(-0.06, 0.0, 0.21),
    startLineWorld: new THREE.Vector3(0.0, 0.0, 0.0),
    hipsMarksWorld: new THREE.Vector3(-0.59, 0.46, 0.0),
    hipsSetWorld: new THREE.Vector3(-0.49, 0.78, 0.0),
    heading: 0,
  };

  const ikMarkers = new THREE.Group();
  ikMarkers.visible = false;
  const markerGeo = new THREE.SphereGeometry(0.028, 10, 8);
  const addMarker = (pos: THREE.Vector3, col: number) => {
    const m = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color: col }));
    m.position.copy(pos);
    ikMarkers.add(m);
  };
  addMarker(debugBlockTargets.frontPedalWorld, 0x22c55e);
  addMarker(debugBlockTargets.rearPedalWorld, 0x22c55e);
  addMarker(debugBlockTargets.leftHandWorld, 0xf59e0b);
  addMarker(debugBlockTargets.rightHandWorld, 0xf59e0b);
  scene.add(ikMarkers);

  const [m0, m1, m2, f0, f1, f2] = await Promise.all([
    preloadAthleteGLB('male', 0),
    preloadAthleteGLB('male', 1),
    preloadAthleteGLB('male', 2),
    preloadAthleteGLB('female', 0),
    preloadAthleteGLB('female', 1),
    preloadAthleteGLB('female', 2),
    preloadAllSpikes(),
  ]);

  const templates: Record<AthleteBuild, Record<LodLevel, THREE.Group | null>> = {
    male: { 0: m0, 1: m1, 2: m2 },
    female: { 0: f0, 1: f1, 2: f2 },
  };

  let build: AthleteBuild = 'male';
  let lod: LodLevel = 0;
  let spikeModel: SpikeModelId = 'maxfly2';
  let hairStyle: HairStyleId = 'Hair_Curly';
  let apparelTop: ApparelTop = 'singlet';
  let apparelBottom: ApparelBottom = 'shorts';
  let bibMode: BibMode = 'front_rear';
  let physique: 'sprint' | 'distance' = 'sprint';
  let hasHeadband = false;
  let hasArmSleeve = false;
  let showSkeleton = false;
  let wireframe = false;
  let showBody = true;
  let showApparel = true;
  let showHair = true;
  let showSpikes = true;

  const createCurrentModel = () => {
    const m = new AthleteModel(
      {
        school: SCHOOLS[0],
        skinColor: SKIN_PALETTE[0],
        spikeColor: SPIKE_PALETTE[0],
        spikeModel,
        hairStyle,
        apparelTop,
        apparelBottom,
        bibMode,
        laneNumber: 4,
        physique,
        hasHeadband,
        hasArmSleeve,
        bibNumber: 104,
        initialLod: lod,
      },
      templates[build][lod]
    );
    m.forceLOD(lod);
    if (showSkeleton) m.setSkeletonDebugVisible(true, scene);
    m.setLayerVisibility({ body: showBody, apparel: showApparel, hair: showHair, spikes: showSpikes });
    if (wireframe) m.setWireframe(true);
    return m;
  };

  let model = createCurrentModel();
  scene.add(model.root);
  let gait = new ProceduralGait(model);

  let posture: PostureName = 'stand';
  let style: RunningStyle = 'sprint';
  let reaction: PostRaceReaction = 'none';
  let playing = false;
  let phase = 0.25;
  let speedNorm = 0.95;
  let leanAmount = 0;
  let isWalking = false;
  let isBlockClear = false;
  let lastFrameT = performance.now();

  const ui = document.createElement('div');
  ui.style.cssText = `
    position:fixed; left:14px; top:14px; bottom:14px; z-index:20;
    background:rgba(8,11,16,.90); color:#f2f5f8; padding:12px 14px;
    border-left:3px solid #f2c318; font:600 11px/1.4 "Helvetica Neue", Arial, sans-serif;
    width:288px; border-radius:4px; backdrop-filter:blur(10px);
    overflow-y:auto;
  `;
  ui.innerHTML = `
    <div style="font-size:13px;font-weight:900;letter-spacing:.06em;margin-bottom:8px;color:#f2c318;">ATHLETE V3 RIG &amp; IK DEBUG (?debug=athlete)</div>

    <div style="display:flex;gap:4px;margin-bottom:6px;">
      <button id="dbg-build-m" style="flex:1;background:#f2c318;color:#080b10;border:none;padding:4px 6px;cursor:pointer;font-weight:900;font-size:10px;">MALE</button>
      <button id="dbg-build-f" style="flex:1;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px 6px;cursor:pointer;font-weight:900;font-size:10px;">FEMALE</button>
      <select id="dbg-lod" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 5px;font-weight:800;font-size:10px;">
        <option value="0">LOD0</option>
        <option value="1">LOD1</option>
        <option value="2">LOD2</option>
      </select>
    </div>

    <div style="margin-bottom:6px;display:grid;grid-template-columns:1fr 1fr;gap:4px;">
      <label>Top:
        <select id="dbg-top" style="width:100%;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;">
          <option value="singlet">Singlet</option>
          <option value="crop">Crop Top</option>
          <option value="speedsuit">SpeedSuit</option>
        </select>
      </label>
      <label>Bottom:
        <select id="dbg-bottom" style="width:100%;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;">
          <option value="shorts">Shorts</option>
          <option value="halftights">Half-Tights</option>
          <option value="speedsuit">SpeedSuit</option>
        </select>
      </label>
      <label>Bib:
        <select id="dbg-bib" style="width:100%;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;">
          <option value="front_rear">Front + Rear</option>
          <option value="front">Front Only</option>
        </select>
      </label>
      <label>Physique:
        <select id="dbg-phys" style="width:100%;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;">
          <option value="sprint">Sprint</option>
          <option value="distance">Distance</option>
        </select>
      </label>
    </div>

    <label style="display:block;margin:4px 0;">Hair Style (10):
      <select id="dbg-hair" style="width:100%;margin-top:2px;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;font-weight:700;">
        ${HAIR_STYLES.map((h) => `<option value="${h}" ${h === 'Hair_Curly' ? 'selected' : ''}>${h.replace('Hair_', '')}</option>`).join('')}
      </select>
    </label>

    <label style="display:block;margin:4px 0;">Spikes (10 AAA models):
      <select id="dbg-spike" style="width:100%;margin-top:2px;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;font-weight:700;">
        ${SPIKE_MODELS.map((m) => `<option value="${m.id}">${m.label} (${m.pinCount}P)</option>`).join('')}
      </select>
    </label>

    <div style="display:flex;gap:8px;margin:6px 0;font-size:10px;flex-wrap:wrap;">
      <label style="cursor:pointer;"><input id="dbg-hb" type="checkbox" /> Headband</label>
      <label style="cursor:pointer;"><input id="dbg-sl" type="checkbox" /> Sleeve</label>
      <label style="cursor:pointer;"><input id="dbg-skel" type="checkbox" /> Skeleton</label>
      <label style="cursor:pointer;"><input id="dbg-ik" type="checkbox" /> IK Targets</label>
      <label style="cursor:pointer;"><input id="dbg-wire" type="checkbox" /> Wireframe</label>
      <label style="cursor:pointer;"><input id="dbg-lbody" type="checkbox" checked /> Body</label>
      <label style="cursor:pointer;"><input id="dbg-lapp" type="checkbox" checked /> Apparel</label>
      <label style="cursor:pointer;"><input id="dbg-lhair" type="checkbox" checked /> Hair</label>
      <label style="cursor:pointer;"><input id="dbg-lspk" type="checkbox" checked /> Spikes</label>
    </div>

    <div style="display:flex;gap:4px;margin:4px 0;font-size:10px;align-items:center;">
      <span style="color:#f2c318;">LIGHT:</span>
      <button data-light="studio" style="background:#f2c318;color:#080b10;border:none;padding:2px 6px;cursor:pointer;font-size:10px;font-weight:800;">Studio</button>
      <button data-light="day" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:2px 6px;cursor:pointer;font-size:10px;">Day</button>
      <button data-light="golden" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:2px 6px;cursor:pointer;font-size:10px;">Golden</button>
      <button data-light="night" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:2px 6px;cursor:pointer;font-size:10px;">Night</button>
    </div>

    <div style="margin:6px 0;">
      <div style="color:#f2c318;font-size:10px;margin-bottom:3px;">CAMERA PRESETS</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        <button data-cam="front" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Front</button>
        <button data-cam="side" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Side</button>
        <button data-cam="rear" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Rear</button>
        <button data-cam="3q" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">3/4</button>
        <button data-cam="face" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Face/Hair</button>
        <button data-cam="shoulders" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Shoulders</button>
        <button data-cam="waist" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Waist</button>
        <button data-cam="hands" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Hands</button>
        <button data-cam="knees" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Knees</button>
        <button data-cam="feet" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Feet/Spikes</button>
        <button data-cam="blocks" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px 6px;cursor:pointer;font-size:10px;">Blocks</button>
      </div>
    </div>

    <div style="margin:6px 0;display:flex;gap:4px;align-items:center;">
      <select id="dbg-runstyle" style="flex:1;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;font-size:10px;">
        ${RUN_STYLES.map((st) => `<option value="${st}">${st.toUpperCase()}</option>`).join('')}
      </select>
      <button id="dbg-play" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px 10px;cursor:pointer;font-weight:900;font-size:10px;">PLAY</button>
    </div>

    <div id="dbg-btns" style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;">
      ${(['stand', 'marks', 'set', 'run', 'lean', 'celebrate'] as PostureName[])
        .map(
          (p) =>
            `<button data-p="${p}" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px 7px;cursor:pointer;font-weight:700;text-transform:uppercase;font-size:10px;">${p}</button>`
        )
        .join('')}
      <button id="dbg-walk" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px 7px;cursor:pointer;font-weight:700;font-size:10px;">WALK</button>
      <button id="dbg-clear" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px 7px;cursor:pointer;font-weight:700;font-size:10px;">BLOCK CLR</button>
    </div>

    <label style="display:block;margin:4px 0;">Post-Race Reaction (Phase 18):
      <select id="dbg-reaction" style="width:100%;margin-top:2px;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:3px;font-weight:700;">
        ${POST_RACE_REACTIONS.map((r) => `<option value="${r}">${r}</option>`).join('')}
      </select>
    </label>

    <label style="display:block;margin:4px 0;">Phase &phi;: <span id="dbg-phi-v">0.25</span>
      <input id="dbg-phi" type="range" min="0" max="1" step="0.01" value="0.25" style="width:100%;" />
    </label>
    <label style="display:block;margin:4px 0;">Speed s: <span id="dbg-s-v">0.95</span>
      <input id="dbg-s" type="range" min="0" max="1" step="0.01" value="0.95" style="width:100%;" />
    </label>
    <div id="dbg-info" style="margin-top:8px;font-size:10px;color:#b8c4d4;white-space:pre-wrap;font-family:ui-monospace,monospace;"></div>
  `;
  document.body.appendChild(ui);

  const infoEl = ui.querySelector('#dbg-info')!;
  const updateInfo = () => {
    const meta = SPIKE_MODELS.find((m) => m.id === model.activeSpikeId);
    infoEl.textContent = [
      `Fallback mannequin: ${model.isFallback}`,
      `Build: ${build.toUpperCase()} | LOD: ${lod} | ${physique}`,
      `Bones: ${model.totalBoneCount} (${model.boneNames.length} core + 30 fingers)`,
      `Apparel: ${apparelTop} / ${apparelBottom} (${bibMode})`,
      `Hair: ${hairStyle}`,
      `Spike: ${meta?.label ?? model.activeSpikeId} (${model.hasAttachedSpikes})`,
      `State: ${posture} | MG: ${gait.lastMotionState} | Style: ${style}`,
      `React: ${reaction} | Flight: ${gait.lastTelemetry.flightActive}`,
      `Stance L/R: ${gait.lastTelemetry.inStanceL ? 'ON' : '-'} / ${gait.lastTelemetry.inStanceR ? 'ON' : '-'} | Drift: ${(Math.max(gait.lastTelemetry.leftDriftM, gait.lastTelemetry.rightDriftM) * 100).toFixed(2)}cm`,
      `Phase: ${phase.toFixed(2)} | Speed s: ${speedNorm.toFixed(2)}`,
    ].join('\n');
  };

  const applyNow = () => {
    const nowSec = performance.now() * 0.001;
    const onBlocks = (style === 'sprint' || style === 'long_sprint') && (posture === 'marks' || posture === 'set');
    blockAnchor.visible = onBlocks;
    model.setWind(nowSec, 2.0 + speedNorm * 6.0, phase, posture === 'run' ? speedNorm : 0);
    gait.snap({
      posture,
      style,
      phase,
      s: speedNorm,
      xDist: isBlockClear ? 1.8 : 45,
      isWalking,
      leanAmount: posture === 'lean' ? 1 : leanAmount,
      fatigue: 0,
      time: nowSec,
      reaction,
      blockTargets: onBlocks ? debugBlockTargets : null,
    });
    updateInfo();
  };

  const respawn = () => {
    if (model.skeletonHelper) {
      model.setSkeletonDebugVisible(false, scene);
    }
    scene.remove(model.root);
    model = createCurrentModel();
    scene.add(model.root);
    gait = new ProceduralGait(model);
    applyNow();
  };

  const setCamPreset = (preset: string) => {
    if (preset === 'front') {
      camera.position.set(2.9, 1.15, 0.0);
      controls.target.set(0, 0.92, 0);
    } else if (preset === 'side') {
      camera.position.set(0.0, 1.15, 2.9);
      controls.target.set(0, 0.92, 0);
    } else if (preset === 'rear') {
      camera.position.set(-2.9, 1.15, 0.0);
      controls.target.set(0, 0.92, 0);
    } else if (preset === '3q') {
      camera.position.set(2.1, 1.32, 2.1);
      controls.target.set(0, 0.92, 0);
    } else if (preset === 'hands') {
      camera.position.set(0.75, 0.98, 0.95);
      controls.target.set(0.05, 0.88, 0.28);
    } else if (preset === 'face') {
      camera.position.set(0.95, 1.66, 0.42);
      controls.target.set(0, 1.59, 0);
    } else if (preset === 'shoulders') {
      camera.position.set(1.25, 1.48, 0.72);
      controls.target.set(0, 1.38, 0);
    } else if (preset === 'waist') {
      camera.position.set(1.25, 1.02, 0.85);
      controls.target.set(0, 0.96, 0);
    } else if (preset === 'knees') {
      camera.position.set(1.2, 0.56, 0.92);
      controls.target.set(0, 0.48, 0);
    } else if (preset === 'feet') {
      camera.position.set(0.75, 0.22, 0.72);
      controls.target.set(0, 0.08, 0);
    } else if (preset === 'blocks') {
      camera.position.set(-0.22, 0.58, 2.05);
      controls.target.set(-0.32, 0.42, 0);
    }
    controls.update();
  };

  const btnM = ui.querySelector<HTMLButtonElement>('#dbg-build-m')!;
  const btnF = ui.querySelector<HTMLButtonElement>('#dbg-build-f')!;
  const syncBuildBtns = () => {
    btnM.style.background = build === 'male' ? '#f2c318' : '#1c2633';
    btnM.style.color = build === 'male' ? '#080b10' : '#fff';
    btnF.style.background = build === 'female' ? '#f2c318' : '#1c2633';
    btnF.style.color = build === 'female' ? '#080b10' : '#fff';
  };
  btnM.addEventListener('click', () => {
    build = 'male';
    syncBuildBtns();
    respawn();
  });
  btnF.addEventListener('click', () => {
    build = 'female';
    syncBuildBtns();
    respawn();
  });

  ui.querySelector<HTMLSelectElement>('#dbg-lod')!.addEventListener('change', (e) => {
    lod = Number((e.target as HTMLSelectElement).value) as LodLevel;
    respawn();
  });
  ui.querySelector<HTMLSelectElement>('#dbg-top')!.addEventListener('change', (e) => {
    apparelTop = (e.target as HTMLSelectElement).value as ApparelTop;
    respawn();
  });
  ui.querySelector<HTMLSelectElement>('#dbg-bottom')!.addEventListener('change', (e) => {
    apparelBottom = (e.target as HTMLSelectElement).value as ApparelBottom;
    respawn();
  });
  ui.querySelector<HTMLSelectElement>('#dbg-bib')!.addEventListener('change', (e) => {
    bibMode = (e.target as HTMLSelectElement).value as BibMode;
    respawn();
  });
  ui.querySelector<HTMLSelectElement>('#dbg-phys')!.addEventListener('change', (e) => {
    physique = (e.target as HTMLSelectElement).value as 'sprint' | 'distance';
    respawn();
  });
  ui.querySelector<HTMLSelectElement>('#dbg-hair')!.addEventListener('change', (e) => {
    hairStyle = (e.target as HTMLSelectElement).value as HairStyleId;
    respawn();
  });
  ui.querySelector<HTMLSelectElement>('#dbg-spike')!.addEventListener('change', (e) => {
    spikeModel = (e.target as HTMLSelectElement).value as SpikeModelId;
    respawn();
  });
  ui.querySelector<HTMLInputElement>('#dbg-hb')!.addEventListener('change', (e) => {
    hasHeadband = (e.target as HTMLInputElement).checked;
    respawn();
  });
  ui.querySelector<HTMLInputElement>('#dbg-sl')!.addEventListener('change', (e) => {
    hasArmSleeve = (e.target as HTMLInputElement).checked;
    respawn();
  });
  ui.querySelector<HTMLInputElement>('#dbg-skel')!.addEventListener('change', (e) => {
    showSkeleton = (e.target as HTMLInputElement).checked;
    model.setSkeletonDebugVisible(showSkeleton, scene);
  });
  ui.querySelector<HTMLInputElement>('#dbg-ik')!.addEventListener('change', (e) => {
    ikMarkers.visible = (e.target as HTMLInputElement).checked;
  });
  ui.querySelector<HTMLInputElement>('#dbg-wire')!.addEventListener('change', (e) => {
    wireframe = (e.target as HTMLInputElement).checked;
    model.setWireframe(wireframe);
  });
  const syncLayers = () => model.setLayerVisibility({ body: showBody, apparel: showApparel, hair: showHair, spikes: showSpikes });
  ui.querySelector<HTMLInputElement>('#dbg-lbody')!.addEventListener('change', (e) => { showBody = (e.target as HTMLInputElement).checked; syncLayers(); });
  ui.querySelector<HTMLInputElement>('#dbg-lapp')!.addEventListener('change', (e) => { showApparel = (e.target as HTMLInputElement).checked; syncLayers(); });
  ui.querySelector<HTMLInputElement>('#dbg-lhair')!.addEventListener('change', (e) => { showHair = (e.target as HTMLInputElement).checked; syncLayers(); });
  ui.querySelector<HTMLInputElement>('#dbg-lspk')!.addEventListener('change', (e) => { showSpikes = (e.target as HTMLInputElement).checked; syncLayers(); });

  ui.querySelectorAll<HTMLButtonElement>('[data-light]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const l = btn.dataset.light!;
      ui.querySelectorAll<HTMLButtonElement>('[data-light]').forEach((b) => {
        b.style.background = b === btn ? '#f2c318' : '#1c2633';
        b.style.color = b === btn ? '#080b10' : '#fff';
      });
      if (l === 'day') { scene.background = new THREE.Color(0x80afe0); sun.color.setHex(0xfff1dc); sun.intensity = 2.8; rim.color.setHex(0xdcebff); rim.intensity = 0.85; }
      else if (l === 'golden') { scene.background = new THREE.Color(0xdc9e6c); sun.color.setHex(0xffbe7d); sun.intensity = 2.7; rim.color.setHex(0xffc988); rim.intensity = 1.1; }
      else if (l === 'night') { scene.background = new THREE.Color(0x060b18); sun.color.setHex(0xf2f6ff); sun.intensity = 2.5; rim.color.setHex(0xdcebff); rim.intensity = 1.45; }
      else { scene.background = new THREE.Color(0x18202c); sun.color.setHex(0xfff1dc); sun.intensity = 2.5; rim.color.setHex(0xaecbff); rim.intensity = 0.9; }
    });
  });

  ui.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => setCamPreset(btn.dataset.cam!));
  });

  ui.querySelector<HTMLSelectElement>('#dbg-runstyle')!.addEventListener('change', (e) => {
    style = (e.target as HTMLSelectElement).value as RunningStyle;
    applyNow();
  });

  const btnPlay = ui.querySelector<HTMLButtonElement>('#dbg-play')!;
  btnPlay.addEventListener('click', () => {
    playing = !playing;
    btnPlay.textContent = playing ? 'PAUSE' : 'PLAY';
    if (playing && posture === 'stand') posture = 'run';
  });

  ui.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((btn) => {
    btn.addEventListener('click', () => {
      posture = btn.dataset.p as PostureName;
      isWalking = false;
      isBlockClear = false;
      if (posture !== 'stand') reaction = 'none';
      leanAmount = posture === 'lean' ? 1 : 0;
      applyNow();
    });
  });

  ui.querySelector('#dbg-walk')!.addEventListener('click', () => {
    posture = 'run';
    reaction = 'none';
    isWalking = true;
    isBlockClear = false;
    playing = true;
    btnPlay.textContent = 'PAUSE';
    applyNow();
  });

  ui.querySelector('#dbg-clear')!.addEventListener('click', () => {
    posture = 'run';
    style = 'sprint';
    reaction = 'none';
    isWalking = false;
    isBlockClear = true;
    leanAmount = 0;
    applyNow();
  });

  ui.querySelector<HTMLSelectElement>('#dbg-reaction')!.addEventListener('change', (e) => {
    reaction = (e.target as HTMLSelectElement).value as PostRaceReaction;
    posture = 'stand';
    applyNow();
  });

  const phiEl = ui.querySelector<HTMLInputElement>('#dbg-phi')!;
  const phiV = ui.querySelector('#dbg-phi-v')!;
  phiEl.addEventListener('input', () => {
    phase = Number(phiEl.value);
    phiV.textContent = phase.toFixed(2);
    applyNow();
  });

  const sEl = ui.querySelector<HTMLInputElement>('#dbg-s')!;
  const sV = ui.querySelector('#dbg-s-v')!;
  sEl.addEventListener('input', () => {
    speedNorm = Number(sEl.value);
    sV.textContent = speedNorm.toFixed(2);
    applyNow();
  });

  applyNow();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  const tick = () => {
    requestAnimationFrame(tick);
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameT) / 1000));
    lastFrameT = now;
    if (playing && posture === 'run') {
      const freq = style === 'sprint' ? 2.2 : style === 'long_sprint' ? 1.95 : style === '800m' ? 1.72 : 1.55;
      phase = (phase + dt * freq) % 1;
      phiEl.value = phase.toFixed(2);
      phiV.textContent = phase.toFixed(2);
      model.setWind(now * 0.001, 2.0 + speedNorm * 6.0, phase, speedNorm);
      gait.update(dt, {
        posture,
        style,
        phase,
        s: speedNorm,
        xDist: isBlockClear ? 1.8 : 45,
        isWalking,
        leanAmount: 0,
        fatigue: 0,
        time: now * 0.001,
        reaction,
      });
    } else {
      model.setWind(now * 0.001, 2.0 + speedNorm * 6.0, phase, posture === 'run' ? speedNorm : 0);
    }
    controls.update();
    renderer.render(scene, camera);
  };
  tick();
}
