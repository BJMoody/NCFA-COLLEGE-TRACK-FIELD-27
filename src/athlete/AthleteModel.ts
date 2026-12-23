import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { AthleteBuild, School } from '../game/data';
import { getJerseyTexture } from './JerseyTextures';
import { CanonicalSpikeModelId, getSpikeTexture, resolveSpikeId, SPIKE_MODELS, SpikeModelId } from './SpikeTextures';

export type LodLevel = 0 | 1 | 2;

export type BoneKey =
  | 'hips'
  | 'spine'
  | 'spine1'
  | 'spine2'
  | 'neck'
  | 'head'
  | 'leftshoulder'
  | 'leftarm'
  | 'leftforearm'
  | 'lefthand'
  | 'leftupleg'
  | 'leftleg'
  | 'leftfoot'
  | 'rightshoulder'
  | 'rightarm'
  | 'rightforearm'
  | 'righthand'
  | 'rightupleg'
  | 'rightleg'
  | 'rightfoot';

const REQUIRED_BONES: readonly BoneKey[] = [
  'hips', 'spine', 'spine1', 'spine2', 'neck', 'head',
  'leftshoulder', 'leftarm', 'leftforearm', 'lefthand',
  'leftupleg', 'leftleg', 'leftfoot',
  'rightshoulder', 'rightarm', 'rightforearm', 'righthand',
  'rightupleg', 'rightleg', 'rightfoot',
];

/**
 * Centralized anatomical sign conventions for a +Z-forward, +Y-up, +X-left character space.
 * Verified and tuned visually via ?debug=athlete.
 */
export const SIGN = {
  hipFlex: -1,      // thigh forward = negative pitch about character +X
  kneeFlex: 1,      // shin backward = positive pitch about character +X
  shoulderFlex: -1, // arm forward = negative pitch about character +X
  elbowFlex: -1,    // forearm forward/up = negative pitch about character +X
  spineLean: 1,     // torso forward lean = positive pitch about character +X
  neckLean: 1,      // head/neck pitch forward = positive (pass negative to look up)
  anklePlantar: 1,  // toe down = positive pitch
  leftArmAdduct: -1,
  rightArmAdduct: 1,
  leftArmInwardYaw: -1,
  rightArmInwardYaw: 1,
} as const;

interface BoneBasis {
  bone: THREE.Object3D;
  rest: THREE.Quaternion;
  latLocal: THREE.Vector3;
  fwdLocal: THREE.Vector3;
  upLocal: THREE.Vector3;
}

export const HAIR_STYLES = [
  'Hair_Fade',
  'Hair_CurlyTop',
  'Hair_Locs',
  'Hair_Swept',
  'Hair_Ponytail',
] as const;
export type HairStyleId = (typeof HAIR_STYLES)[number];

export interface AthleteAppearance {
  school: School;
  skinColor: number;
  spikeColor: number;
  spikeModel?: SpikeModelId;
  bibNumber?: number;
  hairStyle?: HairStyleId;
  hairColor?: number;
  heightScale?: number;
  buildWidth?: number;
  hasHeadband?: boolean;
  hasArmSleeve?: boolean;
  initialLod?: LodLevel;
}

let cachedFabricBump: THREE.CanvasTexture | null = null;
let cachedSkinBump: THREE.CanvasTexture | null = null;
let cachedContactShadowTex: THREE.CanvasTexture | null = null;

function getFabricBumpTexture(): THREE.CanvasTexture {
  if (cachedFabricBump) return cachedFabricBump;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 4) {
    for (let x = 0; x < s; x += 4) {
      const bright = ((x + y) / 4) % 2 === 0;
      ctx.fillStyle = bright ? '#a8a8a8' : '#5c5c5c';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  cachedFabricBump = tex;
  return tex;
}

function getSkinBumpTexture(): THREE.CanvasTexture {
  if (cachedSkinBump) return cachedSkinBump;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  let seed = 777;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < s * s; i++) {
    const v = Math.floor(110 + r() * 38);
    const o = i * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
    img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  cachedSkinBump = tex;
  return tex;
}

function getContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactShadowTex) return cachedContactShadowTex;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(s / 2, s / 2, s * 0.06, s / 2, s / 2, s * 0.48);
  grad.addColorStop(0, 'rgba(8, 10, 14, 0.72)');
  grad.addColorStop(0.55, 'rgba(8, 10, 14, 0.28)');
  grad.addColorStop(1, 'rgba(8, 10, 14, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  cachedContactShadowTex = tex;
  return tex;
}

const sharedLoader = new GLTFLoader();
const cachedGltfScenes = new Map<string, THREE.Group>();
const loadPromises = new Map<string, Promise<THREE.Group | null>>();

export function preloadAthleteGLB(
  build: AthleteBuild = 'male',
  lod: LodLevel = 0
): Promise<THREE.Group | null> {
  const key = `${build}:lod${lod}`;
  const cached = cachedGltfScenes.get(key);
  if (cached) return Promise.resolve(cached);
  const existing = loadPromises.get(key);
  if (existing) return existing;

  const aaaUrl = `./models/aaa/athlete_${build}_lod${lod}.glb`;
  const legacyUrl = build === 'female' ? './models/athlete_female.glb' : './models/athlete.glb';

  const p = sharedLoader
    .loadAsync(aaaUrl)
    .then((gltf) => {
      cachedGltfScenes.set(key, gltf.scene);
      return gltf.scene;
    })
    .catch((err) => {
      console.warn(`AthleteModel: AAA GLB failed (${aaaUrl}), trying legacy ${legacyUrl}`, err);
      return sharedLoader
        .loadAsync(legacyUrl)
        .then((gltf) => {
          cachedGltfScenes.set(key, gltf.scene);
          return gltf.scene;
        })
        .catch((err2) => {
          console.warn(`AthleteModel: failed to load ${legacyUrl}, using fallback mannequin.`, err2);
          return null;
        });
    });

  loadPromises.set(key, p);
  return p;
}

const cachedSpikeScenes = new Map<string, THREE.Group>();
const spikePromises = new Map<string, Promise<THREE.Group | null>>();

export function preloadSpikeGLB(
  id: SpikeModelId,
  lod: LodLevel = 0
): Promise<THREE.Group | null> {
  const cid = resolveSpikeId(id);
  const key = `${cid}:lod${lod}`;
  const cached = cachedSpikeScenes.get(key);
  if (cached) return Promise.resolve(cached);
  const existing = spikePromises.get(key);
  if (existing) return existing;

  const url = `./models/aaa/spikes/${cid}_lod${lod}.glb`;
  const p = sharedLoader
    .loadAsync(url)
    .then((gltf) => {
      cachedSpikeScenes.set(key, gltf.scene);
      return gltf.scene;
    })
    .catch((err) => {
      console.warn(`AthleteModel: failed to load spike GLB ${url}`, err);
      return null;
    });

  spikePromises.set(key, p);
  return p;
}

export function getCachedSpikeGLB(id: SpikeModelId, lod: LodLevel = 0): THREE.Group | null {
  const cid = resolveSpikeId(id);
  return cachedSpikeScenes.get(`${cid}:lod${lod}`) ?? null;
}

let allSpikesPromise: Promise<void> | null = null;

export function preloadAllSpikes(): Promise<void> {
  if (allSpikesPromise) return allSpikesPromise;
  const tasks: Promise<unknown>[] = [];
  for (const m of SPIKE_MODELS) {
    tasks.push(preloadSpikeGLB(m.id, 0));
    tasks.push(preloadSpikeGLB(m.id, 1));
    tasks.push(preloadSpikeGLB(m.id, 2));
  }
  allSpikesPromise = Promise.all(tasks).then(() => undefined);
  return allSpikesPromise;
}

function normalizeBoneName(raw: string): string {
  return raw.replace(/^mixamorig:/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
}

export class AthleteModel {
  readonly root = new THREE.Group();
  readonly isFallback: boolean;
  readonly facingYaw: number;
  readonly boneNames: string[] = [];
  readonly leftArmAdductRest: number;
  readonly rightArmAdductRest: number;
  readonly activeSpikeId: CanonicalSpikeModelId;
  hasAttachedSpikes = false;

  private readonly bases = new Map<BoneKey, BoneBasis>();
  private readonly hipsRestPos = new THREE.Vector3();
  private readonly hipsUpLocal = new THREE.Vector3(0, 1, 0);
  private readonly hipsBone: THREE.Object3D | null = null;
  private readonly shoeLodNodes: Record<LodLevel, THREE.Object3D[]> = { 0: [], 1: [], 2: [] };
  private forcedLod: LodLevel | null = null;
  private currentLod: LodLevel = 0;

  private readonly windUniforms = {
    uTime: { value: 0 },
    uWind: { value: 1.0 },
    uHairBounce: { value: 0 },
    uHairSway: { value: 0 },
  };

  // Scratch math objects (zero per-frame allocations)
  private readonly qPitch = new THREE.Quaternion();
  private readonly qRoll = new THREE.Quaternion();
  private readonly qYaw = new THREE.Quaternion();
  private readonly qOut = new THREE.Quaternion();

  constructor(appearance: AthleteAppearance, template: THREE.Group | null) {
    this.root.name = `athlete-${appearance.school.abbr}`;
    this.activeSpikeId = resolveSpikeId(appearance.spikeModel ?? 'maxfly2');
    this.currentLod = appearance.initialLod ?? 0;

    // Ground-contact AO shadow disc directly under runner root
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.76, 0.76),
      new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.009;
    contactShadow.renderOrder = 1;
    this.root.add(contactShadow);

    const wrapper = new THREE.Group();
    this.root.add(wrapper);

    if (template) {
      const cloned = cloneSkeleton(template) as THREE.Group;
      wrapper.add(cloned);

      const boneLookup = new Map<string, THREE.Object3D>();
      cloned.traverse((obj) => {
        if ((obj as THREE.Bone).isBone || obj.type === 'Bone') {
          const norm = normalizeBoneName(obj.name);
          if (!boneLookup.has(norm)) boneLookup.set(norm, obj);
        }
      });

      const missing = REQUIRED_BONES.filter((k) => !boneLookup.has(k));
      if (missing.length === 0) {
        this.isFallback = false;
        this.configureMaterials(cloned, appearance);
        const hScale = appearance.heightScale ?? 1.0;
        const wScale = appearance.buildWidth ?? 1.0;
        wrapper.scale.set(wScale, hScale, wScale);
        cloned.updateMatrixWorld(true);

        // Auto-detect character forward from LeftFoot bone direction projected onto XZ
        const leftFoot = boneLookup.get('leftfoot')!;
        const footPos = new THREE.Vector3();
        leftFoot.getWorldPosition(footPos);
        let fwdChar = new THREE.Vector3(0, 0, 1);
        const toeChild = leftFoot.children[0];
        if (toeChild) {
          const toePos = new THREE.Vector3();
          toeChild.getWorldPosition(toePos);
          const dir = toePos.sub(footPos);
          dir.y = 0;
          if (dir.lengthSq() > 1e-6) fwdChar = dir.normalize();
        }
        // Rotate wrapper so character forward aligns with world +X
        const curYaw = Math.atan2(fwdChar.x, fwdChar.z);
        this.facingYaw = Math.PI / 2 - curYaw;
        wrapper.rotation.y = this.facingYaw;
        this.root.updateMatrixWorld(true);

        // Precompute character-space frame (before wrapper yaw so character space is +Z fwd, +Y up, +X left)
        const wrapWorldQ = new THREE.Quaternion();
        wrapper.getWorldQuaternion(wrapWorldQ);
        const invRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -curYaw);
        const charFrameInv = invRot.clone().multiply(wrapWorldQ).invert();

        // CRITICAL ARM-SWING FIX:
        // First measure & BAKE the arm-down adduction directly into LeftArm & RightArm quaternions,
        // THEN updateMatrixWorld(true), and ONLY THEN precompute latLocal/fwdLocal/upLocal for every bone!
        const leftArmBone = boneLookup.get('leftarm')!;
        const leftForeBone = boneLookup.get('leftforearm')!;
        const rightArmBone = boneLookup.get('rightarm')!;
        const rightForeBone = boneLookup.get('rightforearm')!;

        this.leftArmAdductRest = this.measureArmAdduct(leftArmBone, leftForeBone, charFrameInv);
        this.rightArmAdductRest = this.measureArmAdduct(rightArmBone, rightForeBone, charFrameInv);

        const bakeAdduct = (bone: THREE.Object3D, sign: number, amount: number) => {
          const bwq = new THREE.Quaternion();
          bone.getWorldQuaternion(bwq);
          const relInv = charFrameInv.clone().multiply(bwq).invert();
          const fwdLocal = new THREE.Vector3(0, 0, 1).applyQuaternion(relInv).normalize();
          const qAdd = new THREE.Quaternion().setFromAxisAngle(fwdLocal, sign * amount);
          bone.quaternion.multiply(qAdd);
        };
        bakeAdduct(leftArmBone, SIGN.leftArmAdduct, this.leftArmAdductRest);
        bakeAdduct(rightArmBone, SIGN.rightArmAdduct, this.rightArmAdductRest);
        this.root.updateMatrixWorld(true);

        // Mount modular 3D spike GLB pair onto LeftFoot / RightFoot in exact rest ground orientation!
        this.attachSpikes(
          boneLookup.get('leftfoot')!,
          boneLookup.get('rightfoot')!,
          wrapper,
          hScale
        );

        const boneWorldQ = new THREE.Quaternion();
        const rel = new THREE.Quaternion();
        const relInv = new THREE.Quaternion();

        for (const key of REQUIRED_BONES) {
          const bone = boneLookup.get(key)!;
          this.boneNames.push(key);
          bone.getWorldQuaternion(boneWorldQ);
          rel.copy(charFrameInv).multiply(boneWorldQ);
          relInv.copy(rel).invert();

          this.bases.set(key, {
            bone,
            rest: bone.quaternion.clone(),
            latLocal: new THREE.Vector3(1, 0, 0).applyQuaternion(relInv).normalize(),
            fwdLocal: new THREE.Vector3(0, 0, 1).applyQuaternion(relInv).normalize(),
            upLocal: new THREE.Vector3(0, 1, 0).applyQuaternion(relInv).normalize(),
          });
        }

        // Hips rest position & local up axis for bob/crouch drop
        const hips = boneLookup.get('hips')!;
        this.hipsBone = hips;
        this.hipsRestPos.copy(hips.position);
        const hipsBasis = this.bases.get('hips')!;
        this.hipsUpLocal.copy(hipsBasis.upLocal);
        this.applyShoeLodVisibility(this.currentLod);
        return;
      }

      console.warn('AthleteModel: GLB missing bones:', missing, 'falling back to mannequin.');
      wrapper.remove(cloned);
    }

    // Minimal smooth capsule mannequin fallback (always keeps exact same pose API)
    this.isFallback = true;
    this.facingYaw = Math.PI / 2;
    wrapper.rotation.y = this.facingYaw;
    this.leftArmAdductRest = 0.08;
    this.rightArmAdductRest = 0.08;
    this.buildFallbackMannequin(wrapper, appearance);
    this.hipsBone = this.bases.get('hips')?.bone ?? null;
    if (this.hipsBone) this.hipsRestPos.copy(this.hipsBone.position);
  }

  private findShoeMesh(scene: THREE.Group, side: 'L' | 'R'): THREE.Object3D | null {
    const prefix = `Spike_${side}_`;
    let found: THREE.Object3D | null = null;
    scene.traverse((obj) => {
      if (found) return;
      if ((obj as THREE.Mesh).isMesh && obj.name.startsWith(prefix)) {
        found = obj;
      } else if (obj.name.startsWith(prefix) && obj.children.length > 0) {
        found = obj;
      }
    });
    if (found) return found;
    // Fallback by side x sign among top-level children
    const meshes: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o);
    });
    if (meshes.length === 2) {
      return side === 'L'
        ? meshes.sort((a, b) => b.position.x - a.position.x)[0]
        : meshes.sort((a, b) => a.position.x - b.position.x)[0];
    }
    return meshes[0] ?? null;
  }

  private attachSpikes(
    leftFoot: THREE.Object3D,
    rightFoot: THREE.Object3D,
    wrapper: THREE.Group,
    heightScale: number
  ): void {
    const lod0Scene = getCachedSpikeGLB(this.activeSpikeId, 0);
    if (!lod0Scene) {
      this.hasAttachedSpikes = false;
      return;
    }

    const wrapWorldPos = new THREE.Vector3();
    const wrapWorldQ = new THREE.Quaternion();
    wrapper.getWorldPosition(wrapWorldPos);
    wrapper.getWorldQuaternion(wrapWorldQ);
    const shoeScale = THREE.MathUtils.clamp(heightScale * 0.98, 0.88, 1.12);

    const mountSide = (footBone: THREE.Object3D, side: 'L' | 'R') => {
      const refSrc = this.findShoeMesh(lod0Scene, side);
      if (!refSrc) return;

      // Measure LOD0 bounding box in shoe-local space (with position reset so recentering is exact)
      const refClone = refSrc.clone(true);
      refClone.position.set(0, 0, 0);
      refClone.rotation.set(0, 0, 0);
      refClone.scale.set(1, 1, 1);
      refClone.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(refClone);
      const centerX = (box.min.x + box.max.x) * 0.5;
      const minY = box.min.y;
      // Place heel counter ~6.8 cm behind the ankle center for anatomical cup alignment
      const shiftZ = -(box.min.z + 0.068);

      const shoeAnchor = new THREE.Group();
      shoeAnchor.name = `MountedSpike_${side}_${this.activeSpikeId}`;

      const ankleWorld = new THREE.Vector3();
      footBone.getWorldPosition(ankleWorld);
      shoeAnchor.position.set(ankleWorld.x, wrapWorldPos.y, ankleWorld.z);
      shoeAnchor.quaternion.copy(wrapWorldQ);
      shoeAnchor.scale.setScalar(shoeScale);

      for (const lod of [0, 1, 2] as const) {
        const sceneLod = getCachedSpikeGLB(this.activeSpikeId, lod) ?? lod0Scene;
        const src = this.findShoeMesh(sceneLod, side);
        if (!src) continue;
        const meshClone = src.clone(true);
        meshClone.position.set(-centerX, -minY, shiftZ);
        meshClone.rotation.set(0, 0, 0);
        meshClone.scale.set(1, 1, 1);
        meshClone.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            o.castShadow = lod < 2;
            o.receiveShadow = true;
          }
        });
        shoeAnchor.add(meshClone);
        this.shoeLodNodes[lod].push(meshClone);
      }

      this.root.add(shoeAnchor);
      shoeAnchor.updateMatrixWorld(true);
      footBone.attach(shoeAnchor);
      this.hasAttachedSpikes = true;
    };

    mountSide(leftFoot, 'L');
    mountSide(rightFoot, 'R');
  }

  private applyShoeLodVisibility(lod: LodLevel): void {
    for (const lv of [0, 1, 2] as const) {
      const show = lv === lod;
      for (const node of this.shoeLodNodes[lv]) {
        node.visible = show;
      }
    }
  }

  forceLOD(lod: LodLevel | null): void {
    this.forcedLod = lod;
    if (lod != null) {
      this.currentLod = lod;
      this.applyShoeLodVisibility(lod);
    }
  }

  updateLOD(distMeters: number): void {
    if (this.forcedLod != null) return;
    const next: LodLevel = distMeters < 14 ? 0 : distMeters < 32 ? 1 : 2;
    if (next !== this.currentLod) {
      this.currentLod = next;
      this.applyShoeLodVisibility(next);
    }
  }

  private measureArmAdduct(
    armBone: THREE.Object3D,
    forearmBone: THREE.Object3D,
    charFrameInv: THREE.Quaternion
  ): number {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    armBone.getWorldPosition(a);
    forearmBone.getWorldPosition(b);
    const dir = b.sub(a).applyQuaternion(charFrameInv).normalize();
    const angXY = Math.atan2(Math.abs(dir.x), Math.max(0.05, -dir.y));
    return Math.max(0.04, angXY + 0.04);
  }

  private configureMaterials(root: THREE.Group, app: AthleteAppearance): void {
    const shortsColor = new THREE.Color(app.school.shorts);
    const skinColor = new THREE.Color(app.skinColor);
    const jerseyTex = getJerseyTexture(app.school, app.bibNumber ?? 104);
    const spikeTex = getSpikeTexture(app.spikeModel ?? 'maxfly2');
    const fabricBump = getFabricBumpTexture();
    const skinBump = getSkinBumpTexture();
    const chosenHair = app.hairStyle ?? 'Hair_Fade';
    const hairTint = app.hairColor ?? 0x16120f;
    const headbandColor = new THREE.Color(app.school.secondary);
    const sleeveColor = new THREE.Color(app.school.primary);

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const objName = mesh.name || '';
      const parentName = mesh.parent?.name || '';
      const fullName = `${parentName} ${objName}`;

      // Toggle per-runner 3D hairstyles (show ONLY the selected style!)
      const matchedHair = HAIR_STYLES.find((hs) => fullName.includes(hs));
      if (matchedHair) {
        mesh.visible = matchedHair === chosenHair;
        if (!mesh.visible) return;
      } else if (fullName.includes('Acc_Headband')) {
        mesh.visible = Boolean(app.hasHeadband);
        if (!mesh.visible) return;
      } else if (fullName.includes('Acc_ArmSleeve')) {
        mesh.visible = Boolean(app.hasArmSleeve);
        if (!mesh.visible) return;
      }

      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        mesh.frustumCulled = false;
      }

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const orig = m as THREE.MeshStandardMaterial;
        const name = (m.name || '').toLowerCase();

        if (name.includes('skin')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            map: orig.map ?? null,
            normalMap: orig.normalMap ?? null,
            normalScale: orig.normalScale ? orig.normalScale.clone() : new THREE.Vector2(0.85, 0.85),
            roughnessMap: orig.roughnessMap ?? null,
            bumpMap: orig.normalMap ? null : skinBump,
            bumpScale: 0.0018,
            color: skinColor,
            roughness: orig.roughnessMap ? 1.0 : 0.48,
            metalness: 0.0,
            sheen: 0.28,
            sheenColor: new THREE.Color(0x993a24),
            clearcoat: 0.14,
            clearcoatRoughness: 0.52,
          });
        }

        if (name.includes('singlet')) {
          const sm = new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: 0xffffff,
            map: jerseyTex,
            normalMap: orig.normalMap ?? null,
            normalScale: orig.normalScale ? orig.normalScale.clone() : new THREE.Vector2(0.9, 0.9),
            roughnessMap: orig.roughnessMap ?? null,
            bumpMap: orig.normalMap ? null : fabricBump,
            bumpScale: 0.0032,
            roughness: orig.roughnessMap ? 1.0 : 0.78,
            metalness: 0.0,
            sheen: 0.45,
            sheenRoughness: 0.72,
            sheenColor: new THREE.Color(0xffffff),
          });
          // Smart wind cloth ripple shader on the loose lower torso & hem (shoulders stay pinned!)
          sm.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.windUniforms.uTime;
            shader.uniforms.uWind = this.windUniforms.uWind;
            shader.vertexShader =
              `uniform float uTime;\nuniform float uWind;\n` +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                float hemMask = clamp((1.35 - position.y) / 0.40, 0.0, 1.0);
                float ripple = sin(uTime * (8.5 + uWind * 1.4) + position.x * 22.0 + position.y * 14.0);
                float billow = cos(uTime * (5.5 + uWind * 0.9) + position.y * 10.0) * 0.006;
                transformed.z -= (0.006 + ripple * 0.007 + billow) * hemMask * clamp(uWind * 0.25, 0.0, 2.2);
                transformed.x += ripple * 0.003 * hemMask * clamp(uWind * 0.22, 0.0, 1.8);`
              );
          };
          return sm;
        }

        if (name.includes('shorts')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: shortsColor,
            normalMap: orig.normalMap ?? null,
            normalScale: orig.normalScale ? orig.normalScale.clone() : new THREE.Vector2(0.85, 0.85),
            roughnessMap: orig.roughnessMap ?? null,
            bumpMap: orig.normalMap ? null : fabricBump,
            bumpScale: 0.0028,
            roughness: orig.roughnessMap ? 1.0 : 0.76,
            metalness: 0.0,
            sheen: 0.4,
            sheenRoughness: 0.75,
          });
        }

        if (name === 'spikeplate' || name.includes('plate')) {
          return new THREE.MeshStandardMaterial({
            name: m.name,
            color: 0x1d2026,
            roughness: 0.24,
            metalness: 0.62,
          });
        }
        if (name === 'spikepins' || name.includes('pin')) {
          return new THREE.MeshStandardMaterial({
            name: m.name,
            color: 0xe6eaf0,
            roughness: 0.18,
            metalness: 0.92,
          });
        }
        if (name.includes('spike')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: 0xffffff,
            map: spikeTex,
            roughness: 0.34,
            metalness: 0.04,
            clearcoat: 0.25,
            clearcoatRoughness: 0.38,
          });
        }

        if (name.includes('hair')) {
          const hm = new THREE.MeshStandardMaterial({
            name: m.name,
            color: hairTint,
            normalMap: orig.normalMap ?? null,
            normalScale: orig.normalScale ? orig.normalScale.clone() : new THREE.Vector2(1.0, 1.0),
            roughnessMap: orig.roughnessMap ?? null,
            roughness: orig.roughnessMap ? 1.0 : 0.76,
            metalness: 0.05,
          });
          hm.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.windUniforms.uTime;
            shader.uniforms.uWind = this.windUniforms.uWind;
            shader.uniforms.uHairBounce = this.windUniforms.uHairBounce;
            shader.uniforms.uHairSway = this.windUniforms.uHairSway;
            shader.vertexShader =
              `uniform float uTime;\nuniform float uWind;\nuniform float uHairBounce;\nuniform float uHairSway;\n` +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                // Slight outward bias on crown hair prevents scalp z-fighting/poke-through across all LODs
                transformed += objectNormal * 0.0045;
                float backDrop = clamp((-position.z - 0.045) / 0.14, 0.0, 1.0);
                float crownLift = clamp((position.y - 1.79) / 0.12, 0.0, 1.0);
                float flutter = sin(uTime * 19.0 + position.x * 40.0 + position.z * 35.0);
                transformed.y += uHairBounce * 0.036 * backDrop + max(0.0, uHairBounce) * 0.018 * crownLift;
                transformed.z -= (abs(uHairBounce) * 0.018 + max(0.0, uHairBounce) * 0.014) * backDrop;
                transformed.z -= flutter * 0.004 * (backDrop + crownLift * 0.35) * clamp(uWind * 0.22, 0.0, 1.8);
                transformed.x += uHairSway * 0.018 * backDrop;`
              );
          };
          return hm;
        }

        if (name.includes('headband')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: headbandColor,
            normalMap: orig.normalMap ?? null,
            roughnessMap: orig.roughnessMap ?? null,
            bumpMap: orig.normalMap ? null : fabricBump,
            bumpScale: 0.003,
            roughness: orig.roughnessMap ? 1.0 : 0.84,
            sheen: 0.35,
          });
        }

        if (name.includes('armsleeve') || name.includes('sleeve')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: sleeveColor,
            normalMap: orig.normalMap ?? null,
            roughnessMap: orig.roughnessMap ?? null,
            bumpMap: orig.normalMap ? null : fabricBump,
            bumpScale: 0.0022,
            roughness: orig.roughnessMap ? 1.0 : 0.66,
            sheen: 0.3,
          });
        }

        const cloned = m.clone() as THREE.MeshStandardMaterial;
        if (name.includes('eye')) {
          cloned.color.setHex(0xcfcac0);
          cloned.roughness = 0.28;
        } else if (name.includes('iris')) {
          cloned.color.setHex(0x1b120d);
          cloned.roughness = 0.1;
        }
        return cloned;
      });

      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });
  }

  private buildFallbackMannequin(wrapper: THREE.Group, app: AthleteAppearance): void {
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: app.skinColor,
      roughness: 0.5,
      sheen: 0.25,
      sheenColor: new THREE.Color(0x803020),
      clearcoat: 0.12,
    });
    const singletMat = new THREE.MeshStandardMaterial({ color: app.school.primary, roughness: 0.65 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: app.school.shorts, roughness: 0.6 });
    const spikeMat = new THREE.MeshStandardMaterial({ color: app.spikeColor, roughness: 0.3 });

    const register = (key: BoneKey, obj: THREE.Object3D) => {
      this.boneNames.push(key);
      this.bases.set(key, {
        bone: obj,
        rest: obj.quaternion.clone(),
        latLocal: new THREE.Vector3(1, 0, 0),
        fwdLocal: new THREE.Vector3(0, 0, 1),
        upLocal: new THREE.Vector3(0, 1, 0),
      });
    };

    const hips = new THREE.Group();
    hips.position.set(0, 0.96, 0);
    wrapper.add(hips);
    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.12, 6, 12), shortsMat);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.castShadow = true;
    hips.add(pelvis);
    register('hips', hips);

    const spine = new THREE.Group();
    spine.position.set(0, 0.12, 0);
    hips.add(spine);
    register('spine', spine);

    const spine1 = new THREE.Group();
    spine1.position.set(0, 0.16, 0);
    spine.add(spine1);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.26, 6, 12), singletMat);
    torso.scale.set(1.05, 1, 0.72);
    torso.position.y = 0.1;
    torso.castShadow = true;
    spine1.add(torso);
    register('spine1', spine1);

    const spine2 = new THREE.Group();
    spine2.position.set(0, 0.18, 0);
    spine1.add(spine2);
    register('spine2', spine2);

    const neck = new THREE.Group();
    neck.position.set(0, 0.1, 0);
    spine2.add(neck);
    register('neck', neck);

    const head = new THREE.Group();
    head.position.set(0, 0.08, 0);
    neck.add(head);
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), skinMat);
    headMesh.position.y = 0.1;
    headMesh.scale.set(0.92, 1.08, 0.98);
    headMesh.castShadow = true;
    head.add(headMesh);
    register('head', head);

    for (const [side, sx] of [['left', 1], ['right', -1]] as const) {
      const sh = new THREE.Group();
      sh.position.set(sx * 0.18, 0.06, 0);
      spine2.add(sh);
      register(`${side}shoulder` as BoneKey, sh);

      const arm = new THREE.Group();
      sh.add(arm);
      const ua = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.22, 4, 8), skinMat);
      ua.position.y = -0.14;
      ua.castShadow = true;
      arm.add(ua);
      register(`${side}arm` as BoneKey, arm);

      const fa = new THREE.Group();
      fa.position.set(0, -0.28, 0);
      arm.add(fa);
      const la = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.2, 4, 8), skinMat);
      la.position.y = -0.12;
      la.castShadow = true;
      fa.add(la);
      register(`${side}forearm` as BoneKey, fa);

      const hand = new THREE.Group();
      hand.position.set(0, -0.24, 0);
      fa.add(hand);
      register(`${side}hand` as BoneKey, hand);

      const uleg = new THREE.Group();
      uleg.position.set(sx * 0.1, -0.02, 0);
      hips.add(uleg);
      const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.3, 4, 10), skinMat);
      th.position.y = -0.2;
      th.castShadow = true;
      uleg.add(th);
      const sht = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.076, 0.2, 10), shortsMat);
      sht.position.y = -0.08;
      uleg.add(sht);
      register(`${side}upleg` as BoneKey, uleg);

      const leg = new THREE.Group();
      leg.position.set(0, -0.44, 0);
      uleg.add(leg);
      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.32, 4, 10), skinMat);
      shin.position.y = -0.2;
      shin.castShadow = true;
      leg.add(shin);
      register(`${side}leg` as BoneKey, leg);

      const foot = new THREE.Group();
      foot.position.set(0, -0.42, 0);
      leg.add(foot);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.24), spikeMat);
      shoe.position.set(0, -0.03, 0.07);
      shoe.castShadow = true;
      foot.add(shoe);
      register(`${side}foot` as BoneKey, foot);
    }
  }

  /**
   * Apply character-space pitch, roll, yaw relative to bind pose (zero allocations).
   */
  applyAngles(key: BoneKey, pitch: number, roll = 0, yaw = 0): void {
    const basis = this.bases.get(key);
    if (!basis) return;
    this.qPitch.setFromAxisAngle(basis.latLocal, pitch);
    this.qRoll.setFromAxisAngle(basis.fwdLocal, roll);
    this.qYaw.setFromAxisAngle(basis.upLocal, yaw);
    this.qOut.copy(basis.rest).multiply(this.qPitch).multiply(this.qRoll).multiply(this.qYaw);
    basis.bone.quaternion.copy(this.qOut);
  }

  setWind(timeSec: number, effectiveWindMs: number, stridePhase = 0, speedNorm = 0): void {
    this.windUniforms.uTime.value = timeSec;
    this.windUniforms.uWind.value = Math.max(0.2, effectiveWindMs);
    const amp = Math.max(0, Math.min(1.2, speedNorm));
    this.windUniforms.uHairBounce.value = amp * Math.sin(Math.PI * 4 * (stridePhase - 0.12));
    this.windUniforms.uHairSway.value = amp * Math.sin(Math.PI * 2 * (stridePhase - 0.18));
  }

  /** Orient the athlete root in world XZ space (+heading = counter-clockwise from +X toward -Z). */
  setWorldHeading(headingRad: number, curveBankRad = 0): void {
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = headingRad;
    this.root.rotation.x = curveBankRad;
  }

  setHipDrop(dropMeters: number): void {
    if (!this.hipsBone) return;
    this.hipsBone.position.set(
      this.hipsRestPos.x,
      this.hipsRestPos.y - dropMeters,
      this.hipsRestPos.z
    );
  }
}
