import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { AthleteBuild, SCHOOLS, SKIN_PALETTE, SPIKE_PALETTE } from '../game/data';
import { PostureName } from '../sim/Recorder';
import {
  AthleteModel,
  HAIR_STYLES,
  HairStyleId,
  LodLevel,
  preloadAllSpikes,
  preloadAthleteGLB,
} from './AthleteModel';
import { ProceduralGait, RunningStyle } from './ProceduralGait';
import { SPIKE_MODELS, SpikeModelId } from './SpikeTextures';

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

  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 100);
  camera.position.set(1.2, 1.35, 3.6);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.92, 0);
  controls.enableDamping = true;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xdce8ff, 0x3b4438, 1.25));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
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

  // Preload male/female LOD0/1/2 and all 10 3D spike models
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
  let hairStyle: HairStyleId = 'Hair_CurlyTop';
  let hasHeadband = true;
  let hasArmSleeve = true;

  const createCurrentModel = () => {
    const m = new AthleteModel(
      {
        school: SCHOOLS[0],
        skinColor: SKIN_PALETTE[0],
        spikeColor: SPIKE_PALETTE[0],
        spikeModel,
        hairStyle,
        hasHeadband,
        hasArmSleeve,
        bibNumber: 104,
        initialLod: lod,
      },
      templates[build][lod]
    );
    m.forceLOD(lod);
    return m;
  };

  let model = createCurrentModel();
  scene.add(model.root);
  let gait = new ProceduralGait(model);

  let posture: PostureName = 'stand';
  let style: RunningStyle = 'sprint';
  let playing = false;
  let phase = 0.25;
  let speedNorm = 0.95;
  let leanAmount = 0;
  let lastFrameT = performance.now();

  const ui = document.createElement('div');
  ui.style.cssText = `
    position:fixed; left:16px; top:16px; z-index:20;
    background:rgba(8,11,16,.88); color:#f2f5f8; padding:14px 16px;
    border-left:3px solid #f2c318; font:600 12px/1.45 "Helvetica Neue", Arial, sans-serif;
    min-width:260px; max-width:300px; border-radius:4px; backdrop-filter:blur(8px);
  `;
  ui.innerHTML = `
    <div style="font-size:14px;font-weight:800;letter-spacing:.06em;margin-bottom:8px;">ATHLETE RIG DEBUG (?debug=athlete)</div>
    <div style="display:flex;gap:6px;margin-bottom:6px;">
      <button id="dbg-build-m" style="flex:1;background:#f2c318;color:#080b10;border:none;padding:5px 8px;cursor:pointer;font-weight:900;font-size:11px;">MALE</button>
      <button id="dbg-build-f" style="flex:1;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:5px 8px;cursor:pointer;font-weight:900;font-size:11px;">FEMALE</button>
      <select id="dbg-lod" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px 6px;font-weight:800;font-size:11px;">
        <option value="0">LOD0</option>
        <option value="1">LOD1</option>
        <option value="2">LOD2</option>
      </select>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:8px;">
      <button id="dbg-style-sprint" style="flex:1;background:#f2c318;color:#080b10;border:none;padding:5px 8px;cursor:pointer;font-weight:900;font-size:11px;">SPRINT</button>
      <button id="dbg-style-dist" style="flex:1;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:5px 8px;cursor:pointer;font-weight:900;font-size:11px;">DISTANCE</button>
      <button id="dbg-play" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:5px 10px;cursor:pointer;font-weight:900;font-size:11px;">PLAY</button>
    </div>
    <div id="dbg-btns" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
      ${(['stand', 'marks', 'set', 'run', 'lean', 'celebrate'] as PostureName[])
        .map(
          (p) =>
            `<button data-p="${p}" style="background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:5px 9px;cursor:pointer;font-weight:700;text-transform:uppercase;font-size:11px;">${p}</button>`
        )
        .join('')}
    </div>
    <label style="display:block;margin:6px 0;">Spikes (10 AAA models):
      <select id="dbg-spike" style="width:100%;margin-top:2px;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px;font-weight:700;">
        ${SPIKE_MODELS.map((m) => `<option value="${m.id}">${m.label} (${m.pinCount} pins)</option>`).join('')}
      </select>
    </label>
    <label style="display:block;margin:6px 0;">Hair Style:
      <select id="dbg-hair" style="width:100%;margin-top:2px;background:#1c2633;color:#fff;border:1px solid #3c4d63;padding:4px;font-weight:700;">
        ${HAIR_STYLES.map((h) => `<option value="${h}" ${h === 'Hair_CurlyTop' ? 'selected' : ''}>${h.replace('Hair_', '')}</option>`).join('')}
      </select>
    </label>
    <div style="display:flex;gap:12px;margin:6px 0;font-size:11px;">
      <label style="cursor:pointer;"><input id="dbg-hb" type="checkbox" checked /> Headband</label>
      <label style="cursor:pointer;"><input id="dbg-sl" type="checkbox" checked /> Arm Sleeve</label>
    </div>
    <label style="display:block;margin:6px 0;">Phase φ: <span id="dbg-phi-v">0.25</span>
      <input id="dbg-phi" type="range" min="0" max="1" step="0.01" value="0.25" style="width:100%;" />
    </label>
    <label style="display:block;margin:6px 0;">Speed s: <span id="dbg-s-v">0.95</span>
      <input id="dbg-s" type="range" min="0" max="1" step="0.01" value="0.95" style="width:100%;" />
    </label>
    <div id="dbg-info" style="margin-top:10px;font-size:11px;color:#b8c4d4;white-space:pre-wrap;"></div>
    <div style="margin-top:8px;font-size:10px;color:#f2c318;">Red = +X (forward), Green = +Y, Blue = +Z</div>
  `;
  document.body.appendChild(ui);

  const infoEl = ui.querySelector('#dbg-info')!;
  const updateInfo = () => {
    const meta = SPIKE_MODELS.find((m) => m.id === model.activeSpikeId);
    infoEl.textContent = [
      `Fallback mannequin: ${model.isFallback}`,
      `Build: ${build.toUpperCase()}  |  LOD: ${lod}`,
      `Spike: ${meta?.label ?? model.activeSpikeId} (attached: ${model.hasAttachedSpikes})`,
      `Facing yaw (deg): ${THREE.MathUtils.radToDeg(model.facingYaw).toFixed(1)}`,
      `Arm adduct L/R: ${model.leftArmAdductRest.toFixed(2)} / ${model.rightArmAdductRest.toFixed(2)}`,
      `Bones (${model.boneNames.length}): ok`,
    ].join('\n');
  };
  updateInfo();

  const applyNow = () => {
    const nowSec = performance.now() * 0.001;
    model.setWind(nowSec, 2.0 + speedNorm * 6.0, phase, posture === 'run' ? speedNorm : 0);
    gait.snap({
      posture,
      style,
      phase,
      s: speedNorm,
      xDist: 45,
      leanAmount: posture === 'lean' ? 1 : leanAmount,
      fatigue: 0,
      time: nowSec,
    });
  };

  const respawn = () => {
    scene.remove(model.root);
    model = createCurrentModel();
    scene.add(model.root);
    gait = new ProceduralGait(model);
    updateInfo();
    applyNow();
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

  const btnSprint = ui.querySelector<HTMLButtonElement>('#dbg-style-sprint')!;
  const btnDist = ui.querySelector<HTMLButtonElement>('#dbg-style-dist')!;
  const btnPlay = ui.querySelector<HTMLButtonElement>('#dbg-play')!;
  const syncStyleBtns = () => {
    btnSprint.style.background = style === 'sprint' ? '#f2c318' : '#1c2633';
    btnSprint.style.color = style === 'sprint' ? '#080b10' : '#fff';
    btnDist.style.background = style === 'distance' ? '#f2c318' : '#1c2633';
    btnDist.style.color = style === 'distance' ? '#080b10' : '#fff';
  };
  btnSprint.addEventListener('click', () => {
    style = 'sprint';
    syncStyleBtns();
    applyNow();
  });
  btnDist.addEventListener('click', () => {
    style = 'distance';
    syncStyleBtns();
    applyNow();
  });
  btnPlay.addEventListener('click', () => {
    playing = !playing;
    btnPlay.textContent = playing ? 'PAUSE' : 'PLAY';
    if (playing && posture === 'stand') posture = 'run';
  });

  ui.querySelectorAll<HTMLButtonElement>('[data-p]').forEach((btn) => {
    btn.addEventListener('click', () => {
      posture = btn.dataset.p as PostureName;
      leanAmount = posture === 'lean' ? 1 : 0;
      applyNow();
    });
  });

  ui.querySelector<HTMLSelectElement>('#dbg-spike')!.addEventListener('change', (e) => {
    spikeModel = (e.target as HTMLSelectElement).value as SpikeModelId;
    respawn();
  });
  ui.querySelector<HTMLSelectElement>('#dbg-hair')!.addEventListener('change', (e) => {
    hairStyle = (e.target as HTMLSelectElement).value as HairStyleId;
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
      const freq = style === 'sprint' ? 2.2 : 1.55;
      phase = (phase + dt * freq) % 1;
      phiEl.value = phase.toFixed(2);
      phiV.textContent = phase.toFixed(2);
      model.setWind(now * 0.001, 2.0 + speedNorm * 6.0, phase, speedNorm);
      gait.update(dt, {
        posture,
        style,
        phase,
        s: speedNorm,
        xDist: 45,
        leanAmount: 0,
        fatigue: 0,
        time: now * 0.001,
      });
    } else {
      model.setWind(now * 0.001, 2.0 + speedNorm * 6.0, phase, posture === 'run' ? speedNorm : 0);
    }
    controls.update();
    renderer.render(scene, camera);
  };
  tick();
}
