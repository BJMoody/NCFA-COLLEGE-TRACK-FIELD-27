import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { AthleteBuild, School } from '../game/data';
import { getBibTexture, getHipNumberTexture, getJerseyTexture } from './JerseyTextures';
import { CanonicalSpikeModelId, getSpikeTexture, resolveSpikeId, SPIKE_MODELS, SpikeModelId } from './SpikeTextures';

export type LodLevel = 0 | 1 | 2;
export type HandPoseName = 'relaxed' | 'sprint' | 'distance' | 'blocks' | 'fist' | 'knees' | 'open';
export type ApparelTop = 'singlet' | 'crop';
export type ApparelBottom = 'shorts' | 'halftights';
export type BibMode = 'front' | 'front_rear';

export type BoneKey =
  | 'hips' | 'spine' | 'spine1' | 'spine2' | 'neck' | 'head'
  | 'leftshoulder' | 'leftarm' | 'leftforearm' | 'lefthand'
  | 'leftupleg' | 'leftleg' | 'leftfoot'
  | 'rightshoulder' | 'rightarm' | 'rightforearm' | 'righthand'
  | 'rightupleg' | 'rightleg' | 'rightfoot';

const REQUIRED_BONES: readonly BoneKey[] = [
  'hips', 'spine', 'spine1', 'spine2', 'neck', 'head',
  'leftshoulder', 'leftarm', 'leftforearm', 'lefthand',
  'leftupleg', 'leftleg', 'leftfoot',
  'rightshoulder', 'rightarm', 'rightforearm', 'righthand',
  'rightupleg', 'rightleg', 'rightfoot',
];

const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;

export const SIGN = {
  hipFlex: -1,
  kneeFlex: 1,
  shoulderFlex: -1,
  elbowFlex: -1,
  spineLean: 1,
  neckLean: 1,
  anklePlantar: 1,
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
  'Hair_Buzz',
  'Hair_Fade',
  'Hair_ShortCrop',
  'Hair_Curly',
  'Hair_Afro',
  'Hair_Braids',
  'Hair_Locs',
  'Hair_Ponytail',
  'Hair_Bun',
  'Hair_HeadbandCrop',
] as const;
export type HairStyleId = (typeof HAIR_STYLES)[number];

export interface AthleteAppearance {
  school: School;
  skinColor: number;
  spikeColor: number;
  spikeModel?: SpikeModelId;
  bibNumber?: number;
  laneNumber?: number;
  bibMode?: BibMode;
  apparelTop?: ApparelTop;
  apparelBottom?: ApparelBottom;
  hairStyle?: HairStyleId;
  hairColor?: number;
  heightScale?: number;
  buildWidth?: number;
  hasHeadband?: boolean;
  hasArmSleeve?: boolean;
  physique?: 'sprint' | 'distance';
  initialLod?: LodLevel;
}

let cachedContactShadowTex: THREE.CanvasTexture | null = null;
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
  const p = sharedLoader
    .loadAsync(aaaUrl)
    .then((gltf) => {
      cachedGltfScenes.set(key, gltf.scene);
      return gltf.scene;
    })
    .catch((err) => {
      console.warn(`AthleteModel: failed to load ${aaaUrl}`, err);
      return null;
    });

  loadPromises.set(key, p);
  return p;
}

const cachedSpikeScenes = new Map<string, THREE.Group>();
const spikePromises = new Map<string, Promise<THREE.Group | null>>();

export function preloadSpikeGLB(id: SpikeModelId, lod: LodLevel = 0): Promise<THREE.Group | null> {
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
    .catch(() => null);
  spikePromises.set(key, p);
  return p;
}

export function getCachedSpikeGLB(id: SpikeModelId, lod: LodLevel = 0): THREE.Group | null {
  return cachedSpikeScenes.get(`${resolveSpikeId(id)}:lod${lod}`) ?? null;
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
  readonly totalBoneCount: number;
  readonly leftArmAdductRest: number;
  readonly rightArmAdductRest: number;
  readonly activeSpikeId: CanonicalSpikeModelId;
  hasAttachedSpikes = false;
  skeletonHelper: THREE.SkeletonHelper | null = null;

  private readonly bases = new Map<BoneKey, BoneBasis>();
  private readonly fingerBones: Array<{ side: 'left' | 'right'; finger: string; seg: number; basis: BoneBasis }> = [];
  private readonly morphMeshes: THREE.Mesh[] = [];
  private readonly hipsRestPos = new THREE.Vector3();
  private readonly hipsBone: THREE.Object3D | null = null;
  private readonly shoeLodNodes: Record<LodLevel, THREE.Object3D[]> = { 0: [], 1: [], 2: [] };
  private forcedLod: LodLevel | null = null;
  private currentLod: LodLevel = 0;
  private currentHandPose: HandPoseName | '' = '';
  private wrapperRef: THREE.Group | null = null;

  private readonly windUniforms = {
    uTime: { value: 0 },
    uWind: { value: 1.0 },
    uHairBounce: { value: 0 },
    uHairSway: { value: 0 },
    uSweat: { value: 0 },
  };
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly qPitch = new THREE.Quaternion();
  private readonly qRoll = new THREE.Quaternion();
  private readonly qYaw = new THREE.Quaternion();
  private readonly qOut = new THREE.Quaternion();
  private readonly tmpVec = new THREE.Vector3();

  constructor(appearance: AthleteAppearance, template: THREE.Group | null) {
    this.root.name = `athlete-${appearance.school.abbr}`;
    this.activeSpikeId = resolveSpikeId(appearance.spikeModel ?? 'maxfly2');
    this.currentLod = appearance.initialLod ?? 0;

    // Ground-contact AO shadow disc directly under runner root
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.74, 0.74),
      new THREE.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: 0.40,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.009;
    contactShadow.renderOrder = 1;
    this.root.add(contactShadow);

    const wrapper = new THREE.Group();
    this.wrapperRef = wrapper;
    this.root.add(wrapper);

    if (template) {
      const cloned = cloneSkeleton(template) as THREE.Group;
      wrapper.add(cloned);

      const boneLookup = new Map<string, THREE.Object3D>();
      let allBones = 0;
      cloned.traverse((obj) => {
        if ((obj as THREE.Bone).isBone || obj.type === 'Bone') {
          allBones++;
          const norm = normalizeBoneName(obj.name);
          if (!boneLookup.has(norm)) boneLookup.set(norm, obj);
        }
      });
      this.totalBoneCount = allBones;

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
        const curYaw = Math.atan2(fwdChar.x, fwdChar.z);
        this.facingYaw = Math.PI / 2 - curYaw;
        wrapper.rotation.y = this.facingYaw;
        this.root.updateMatrixWorld(true);

        const wrapWorldQ = new THREE.Quaternion();
        wrapper.getWorldQuaternion(wrapWorldQ);
        const invRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -curYaw);
        const charFrameInv = invRot.clone().multiply(wrapWorldQ).invert();

        // Bake arm-down adduction BEFORE computing bone axes so sagittal swing stays dead-straight!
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

        this.attachSpikes(boneLookup.get('leftfoot')!, boneLookup.get('rightfoot')!, wrapper, hScale);

        const boneWorldQ = new THREE.Quaternion();
        const rel = new THREE.Quaternion();
        const relInv = new THREE.Quaternion();
        const makeBasis = (bone: THREE.Object3D): BoneBasis => {
          bone.getWorldQuaternion(boneWorldQ);
          rel.copy(charFrameInv).multiply(boneWorldQ);
          relInv.copy(rel).invert();
          return {
            bone,
            rest: bone.quaternion.clone(),
            latLocal: new THREE.Vector3(1, 0, 0).applyQuaternion(relInv).normalize(),
            fwdLocal: new THREE.Vector3(0, 0, 1).applyQuaternion(relInv).normalize(),
            upLocal: new THREE.Vector3(0, 1, 0).applyQuaternion(relInv).normalize(),
          };
        };

        for (const key of REQUIRED_BONES) {
          this.boneNames.push(key);
          this.bases.set(key, makeBasis(boneLookup.get(key)!));
        }

        // Index all 30 articulated finger bones!
        for (const side of ['left', 'right'] as const) {
          for (const finger of FINGER_NAMES) {
            for (const seg of [1, 2, 3]) {
              const fb = boneLookup.get(`${side}hand${finger}${seg}`);
              if (fb) {
                this.fingerBones.push({ side, finger, seg, basis: makeBasis(fb) });
              }
            }
          }
        }

        const hips = boneLookup.get('hips')!;
        this.hipsBone = hips;
        this.hipsRestPos.copy(hips.position);
        this.applyShoeLodVisibility(this.currentLod);
        this.setPhysique(appearance.physique ?? 'sprint');
        this.setHandPose('relaxed');
        return;
      }

      wrapper.remove(cloned);
    }

    // Fallback mannequin (debug safety net only)
    this.isFallback = true;
    this.totalBoneCount = 20;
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
      if ((obj as THREE.Mesh).isMesh && obj.name.startsWith(prefix)) found = obj;
      else if (obj.name.startsWith(prefix) && obj.children.length > 0) found = obj;
    });
    if (found) return found;
    const meshes: THREE.Object3D[] = [];
    scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    if (meshes.length === 2) {
      return side === 'L'
        ? meshes.sort((a, b) => b.position.x - a.position.x)[0]
        : meshes.sort((a, b) => a.position.x - b.position.x)[0];
    }
    return meshes[0] ?? null;
  }

  private attachSpikes(leftFoot: THREE.Object3D, rightFoot: THREE.Object3D, wrapper: THREE.Group, heightScale: number): void {
    const lod0Scene = getCachedSpikeGLB(this.activeSpikeId, 0);
    if (!lod0Scene) { this.hasAttachedSpikes = false; return; }

    const wrapWorldPos = new THREE.Vector3();
    const wrapWorldQ = new THREE.Quaternion();
    wrapper.getWorldPosition(wrapWorldPos);
    wrapper.getWorldQuaternion(wrapWorldQ);
    const shoeScale = THREE.MathUtils.clamp(heightScale * 0.98, 0.88, 1.12);

    const mountSide = (footBone: THREE.Object3D, side: 'L' | 'R') => {
      const refSrc = this.findShoeMesh(lod0Scene, side);
      if (!refSrc) return;
      const refClone = refSrc.clone(true);
      refClone.position.set(0, 0, 0);
      refClone.rotation.set(0, 0, 0);
      refClone.scale.set(1, 1, 1);
      refClone.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(refClone);
      const centerX = (box.min.x + box.max.x) * 0.5;
      const minY = box.min.y;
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
      for (const node of this.shoeLodNodes[lv]) node.visible = lv === lod;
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

  setSkeletonDebugVisible(visible: boolean, parentScene: THREE.Scene): void {
    if (visible && !this.skeletonHelper && this.wrapperRef) {
      this.skeletonHelper = new THREE.SkeletonHelper(this.wrapperRef);
      parentScene.add(this.skeletonHelper);
    } else if (!visible && this.skeletonHelper) {
      parentScene.remove(this.skeletonHelper);
      this.skeletonHelper.dispose();
      this.skeletonHelper = null;
    }
  }

  getFootWorldY(side: 'left' | 'right'): number {
    const b = this.bases.get(side === 'left' ? 'leftfoot' : 'rightfoot')?.bone;
    if (!b) return 0;
    b.getWorldPosition(this.tmpVec);
    return this.tmpVec.y;
  }

  private measureArmAdduct(armBone: THREE.Object3D, forearmBone: THREE.Object3D, charFrameInv: THREE.Quaternion): number {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    armBone.getWorldPosition(a);
    forearmBone.getWorldPosition(b);
    const dir = b.sub(a).applyQuaternion(charFrameInv).normalize();
    return Math.max(0.04, Math.atan2(Math.abs(dir.x), Math.max(0.05, -dir.y)) + 0.04);
  }

  private configureMaterials(root: THREE.Group, app: AthleteAppearance): void {
    const shortsColor = new THREE.Color(app.school.shorts);
    const skinColor = new THREE.Color(app.skinColor);
    const jerseyTex = getJerseyTexture(app.school, app.bibNumber ?? 104);
    const bibTex = getBibTexture(app.school, app.bibNumber ?? 104);
    const hipTex = getHipNumberTexture(app.laneNumber ?? 4);
    const spikeTex = getSpikeTexture(app.spikeModel ?? 'maxfly2');
    const chosenHair = app.hairStyle ?? 'Hair_Fade';
    const hairTint = app.hairColor ?? 0x18130f;
    const headbandColor = new THREE.Color(app.school.secondary);
    const sleeveColor = new THREE.Color(app.school.primary);
    const wantCrop = (app.apparelTop ?? 'singlet') === 'crop';
    const wantTights = (app.apparelBottom ?? 'shorts') === 'halftights';
    const bibMode: BibMode = app.bibMode ?? 'front_rear';

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const fullName = `${mesh.parent?.name || ''} ${mesh.name || ''}`;

      // Toggle hairstyles (10 styles)
      const matchedHair = HAIR_STYLES.find((hs) => fullName.includes(hs));
      if (matchedHair) {
        mesh.visible = matchedHair === chosenHair;
        if (!mesh.visible) return;
      } else if (fullName.includes('Acc_Headband')) {
        mesh.visible = Boolean(app.hasHeadband || chosenHair === 'Hair_HeadbandCrop');
        if (!mesh.visible) return;
      } else if (fullName.includes('Acc_ArmSleeve')) {
        mesh.visible = Boolean(app.hasArmSleeve);
        if (!mesh.visible) return;
      } else if (fullName.includes('SingletMesh')) {
        mesh.visible = !wantCrop;
        if (!mesh.visible) return;
      } else if (fullName.includes('CropTopMesh')) {
        mesh.visible = wantCrop;
        if (!mesh.visible) return;
      } else if (fullName.includes('ShortsMesh')) {
        mesh.visible = !wantTights;
        if (!mesh.visible) return;
      } else if (fullName.includes('HalfTightsMesh')) {
        mesh.visible = wantTights;
        if (!mesh.visible) return;
      } else if (fullName.includes('RearBibMesh')) {
        mesh.visible = bibMode === 'front_rear';
        if (!mesh.visible) return;
      }

      if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        this.morphMeshes.push(mesh);
      }

      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const orig = m as THREE.MeshStandardMaterial;
        const name = (m.name || '').toLowerCase();

        if (fullName.includes('FrontBibMesh') || fullName.includes('RearBibMesh') || name.includes('racebib')) {
          return new THREE.MeshStandardMaterial({
            name: 'RaceBib',
            map: bibTex,
            roughness: 0.72,
            metalness: 0.0,
            side: THREE.DoubleSide,
          });
        }
        if (fullName.includes('HipNumMesh') || name.includes('hipnumber')) {
          return new THREE.MeshStandardMaterial({
            name: 'HipNumber',
            map: hipTex,
            roughness: 0.56,
            metalness: 0.0,
            side: THREE.DoubleSide,
          });
        }
        if (name.includes('skin')) {
          const skinMat = new THREE.MeshPhysicalMaterial({
            name: m.name,
            map: orig.map ?? null,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.11, 0.11),
            roughnessMap: orig.roughnessMap ?? null,
            color: skinColor,
            roughness: orig.roughnessMap ? 1.0 : 0.54,
            metalness: 0.0,
            sheen: 0.22,
            sheenColor: new THREE.Color(0xa64830),
            clearcoat: 0.08,
            clearcoatRoughness: 0.56,
          });
          // Madden-grade wrap-diffuse Subsurface Scattering (SSS) + dynamic sweat specular sheen!
          skinMat.onBeforeCompile = (shader) => {
            shader.uniforms.uSweat = this.windUniforms.uSweat;
            shader.fragmentShader =
              `uniform float uSweat;\n` +
              shader.fragmentShader.replace(
                '#include <lights_fragment_end>',
                `#include <lights_fragment_end>
                float sssRim = pow(clamp(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 0.0, 1.0), 2.4);
                reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.28, 0.09, 0.05) * (0.35 + 0.65 * sssRim);
                reflectedLight.directSpecular *= (1.0 + uSweat * 0.85);`
              );
          };
          this.ownedMaterials.push(skinMat);
          return skinMat;
        }
        if (name.includes('singlet')) {
          const sm = new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: 0xffffff,
            map: jerseyTex,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.20, 0.20),
            roughnessMap: orig.roughnessMap ?? null,
            roughness: orig.roughnessMap ? 1.0 : 0.70,
            metalness: 0.0,
            sheen: 0.22,
            sheenRoughness: 0.76,
            sheenColor: new THREE.Color(0xffffff),
            side: THREE.DoubleSide,
          });
          sm.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.windUniforms.uTime;
            shader.uniforms.uWind = this.windUniforms.uWind;
            shader.vertexShader =
              `uniform float uTime;\nuniform float uWind;\n` +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                float hemMask = clamp((1.30 - position.y) / 0.36, 0.0, 1.0);
                float ripple = sin(uTime * (8.5 + uWind * 1.4) + position.x * 22.0 + position.y * 14.0);
                transformed.z -= (0.003 + ripple * 0.004) * hemMask * clamp(uWind * 0.20, 0.0, 1.6);`
              );
          };
          return sm;
        }
        if (name.includes('shorts')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: shortsColor,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.18, 0.18),
            roughnessMap: orig.roughnessMap ?? null,
            roughness: orig.roughnessMap ? 1.0 : 0.68,
            metalness: 0.0,
            sheen: 0.18,
            sheenRoughness: 0.76,
            side: THREE.DoubleSide,
          });
        }
        if (name.includes('haircards')) {
          const hc = new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: new THREE.Color(hairTint),
            map: orig.map ?? null,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.32, 0.32),
            roughness: 0.48,
            metalness: 0.04,
            alphaTest: 0.22,
            transparent: false,
            side: THREE.DoubleSide,
            sheen: 0.16,
            sheenColor: new THREE.Color(0x2e1f16),
            sheenRoughness: 0.46,
          });
          // Kajiya-Kay anisotropic specular highlight + tip-weighted dynamic wind/stride sway!
          hc.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.windUniforms.uTime;
            shader.uniforms.uWind = this.windUniforms.uWind;
            shader.uniforms.uHairBounce = this.windUniforms.uHairBounce;
            shader.uniforms.uHairSway = this.windUniforms.uHairSway;
            shader.vertexShader =
              `uniform float uTime;\nuniform float uWind;\nuniform float uHairBounce;\nuniform float uHairSway;\nvarying float vHairTip;\n` +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                vHairTip = uv.y;
                float tipW = vHairTip * vHairTip;
                float flutter = sin(uTime * 18.0 + position.x * 46.0 + position.z * 38.0);
                transformed.y += uHairBounce * 0.022 * tipW;
                transformed.z -= (abs(uHairBounce) * 0.010 + flutter * 0.003 * clamp(uWind * 0.22, 0.0, 1.5)) * tipW;
                transformed.x += uHairSway * 0.010 * tipW;`
              );
            shader.fragmentShader =
              `varying float vHairTip;\n` +
              shader.fragmentShader
                .replace(
                  '#include <map_fragment>',
                  `#include <map_fragment>
                  diffuseColor.rgb *= vec3(0.18, 0.14, 0.11);`
                )
                .replace(
                  '#include <lights_fragment_end>',
                  `#include <lights_fragment_end>
                  float anisoBand = pow(sin(clamp(vHairTip, 0.0, 1.0) * 3.14159), 3.0);
                  reflectedLight.directSpecular += vec3(0.05, 0.038, 0.028) * anisoBand;`
                );
          };
          this.ownedMaterials.push(hc);
          return hc;
        }
        if (name.includes('hairscalp') || name.includes('hair')) {
          const hm = new THREE.MeshStandardMaterial({
            name: m.name,
            color: hairTint,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.18, 0.18),
            roughnessMap: orig.roughnessMap ?? null,
            roughness: orig.roughnessMap ? 1.0 : 0.78,
            metalness: 0.03,
            transparent: false,
            depthWrite: true,
          });
          if (name.includes('hairscalp')) {
            hm.onBeforeCompile = (shader) => {
              shader.vertexShader = shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>\ntransformed += objectNormal * 0.0042;`
              );
            };
          }
          this.ownedMaterials.push(hm);
          return hm;
        }
        if (name.includes('headband')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: headbandColor,
            normalMap: orig.normalMap ?? null,
            roughnessMap: orig.roughnessMap ?? null,
            roughness: 0.78,
            sheen: 0.25,
          });
        }
        if (name.includes('armsleeve') || name.includes('sleeve')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: sleeveColor,
            normalMap: orig.normalMap ?? null,
            roughnessMap: orig.roughnessMap ?? null,
            roughness: 0.64,
            sheen: 0.24,
          });
        }
        if (name.includes('eye')) {
          // Preserve baked UV radial iris + dark limbal ring + glossy cornea!
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            map: orig.map ?? null,
            color: 0xffffff,
            roughness: 0.06,
            metalness: 0.0,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
          });
        }
        if (name.includes('spike')) {
          return new THREE.MeshPhysicalMaterial({ name: m.name, color: 0xffffff, map: spikeTex, roughness: 0.34 });
        }
        return m.clone();
      });

      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });
  }

  /**
   * Drive all 30 finger bones cleanly per pose — ZERO permanently splayed claw hands!
   */
  setHandPose(pose: HandPoseName): void {
    if (pose === this.currentHandPose || this.fingerBones.length === 0) return;
    this.currentHandPose = pose;

    let curlBase = 0.28;
    let curlMid = 0.32;
    let thumbCurl = 0.18;
    let spread = 0.0;

    if (pose === 'relaxed') {
      curlBase = 0.48; curlMid = 0.56; thumbCurl = 0.30; spread = 0.0;
    } else if (pose === 'sprint') {
      curlBase = 0.48; curlMid = 0.56; thumbCurl = 0.32; spread = -0.02;
    } else if (pose === 'distance') {
      curlBase = 0.62; curlMid = 0.72; thumbCurl = 0.44; spread = -0.04;
    } else if (pose === 'fist') {
      curlBase = 1.25; curlMid = 1.35; thumbCurl = 0.72; spread = -0.05;
    } else if (pose === 'blocks') {
      curlBase = 0.06; curlMid = 0.04; thumbCurl = 0.05; spread = 0.16;
    } else if (pose === 'knees') {
      curlBase = 0.32; curlMid = 0.28; thumbCurl = 0.20; spread = 0.10;
    } else {
      curlBase = 0.05; curlMid = 0.04; thumbCurl = 0.04; spread = 0.08;
    }

    for (const fb of this.fingerBones) {
      const sideSign = fb.side === 'left' ? 1 : -1;
      const fIdx = FINGER_NAMES.indexOf(fb.finger as typeof FINGER_NAMES[number]);
      const spreadAngle = (fIdx - 2) * spread * sideSign;
      if (fb.finger === 'thumb') {
        const c = thumbCurl * (fb.seg === 1 ? 0.6 : fb.seg === 2 ? 0.9 : 0.7);
        this.qPitch.setFromAxisAngle(fb.basis.latLocal, c);
        this.qRoll.setFromAxisAngle(fb.basis.fwdLocal, -sideSign * 0.25);
        this.qOut.copy(fb.basis.rest).multiply(this.qRoll).multiply(this.qPitch);
      } else {
        const c = fb.seg === 1 ? curlBase : curlMid * (fb.seg === 2 ? 1.0 : 0.85);
        // Curl fingers inward toward palm smoothly!
        this.qPitch.setFromAxisAngle(fb.basis.fwdLocal, sideSign * c);
        this.qRoll.setFromAxisAngle(fb.basis.upLocal, fb.seg === 1 ? spreadAngle : 0);
        this.qOut.copy(fb.basis.rest).multiply(this.qRoll).multiply(this.qPitch);
      }
      fb.basis.bone.quaternion.copy(this.qOut);
    }
  }

  setPhysique(style: 'sprint' | 'distance'): void {
    this.setMorph('PhysiqueSprint', style === 'sprint' ? 0.7 : 0.0);
    this.setMorph('PhysiqueDistance', style === 'distance' ? 0.8 : 0.0);
  }

  setExpression(blink: number, squint: number, breath: number, smile = 0): void {
    this.setMorph('Blink', blink);
    this.setMorph('EffortSquint', squint);
    this.setMorph('MouthBreath', breath);
    this.setMorph('Smile', smile);
  }

  private setMorph(name: string, value: number): void {
    for (const m of this.morphMeshes) {
      const idx = m.morphTargetDictionary?.[name];
      if (idx != null && m.morphTargetInfluences) {
        m.morphTargetInfluences[idx] = THREE.MathUtils.clamp(value, 0, 1);
      }
    }
  }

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

  setSweat(amount: number): void {
    this.windUniforms.uSweat.value = THREE.MathUtils.clamp(amount, 0, 1);
  }

  dispose(): void {
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;
  }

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

  private buildFallbackMannequin(wrapper: THREE.Group, app: AthleteAppearance): void {
    const skinMat = new THREE.MeshStandardMaterial({ color: app.skinColor, roughness: 0.52 });
    const singletMat = new THREE.MeshStandardMaterial({ color: app.school.primary, roughness: 0.65 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: app.school.shorts, roughness: 0.6 });
    const spikeMat = new THREE.MeshStandardMaterial({ color: app.spikeColor, roughness: 0.3 });
    const register = (key: BoneKey, obj: THREE.Object3D) => {
      this.boneNames.push(key);
      this.bases.set(key, { bone: obj, rest: obj.quaternion.clone(), latLocal: new THREE.Vector3(1, 0, 0), fwdLocal: new THREE.Vector3(0, 0, 1), upLocal: new THREE.Vector3(0, 1, 0) });
    };
    const hips = new THREE.Group(); hips.position.set(0, 0.96, 0); wrapper.add(hips);
    hips.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.12, 4, 8), shortsMat)); register('hips', hips);
    const spine = new THREE.Group(); spine.position.set(0, 0.12, 0); hips.add(spine); register('spine', spine);
    const spine1 = new THREE.Group(); spine1.position.set(0, 0.16, 0); spine.add(spine1);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.26, 4, 8), singletMat); torso.position.y = 0.1; spine1.add(torso); register('spine1', spine1);
    const spine2 = new THREE.Group(); spine2.position.set(0, 0.18, 0); spine1.add(spine2); register('spine2', spine2);
    const neck = new THREE.Group(); neck.position.set(0, 0.1, 0); spine2.add(neck); register('neck', neck);
    const head = new THREE.Group(); head.position.set(0, 0.08, 0); neck.add(head);
    const hm = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), skinMat); hm.position.y = 0.1; head.add(hm); register('head', head);
    for (const [side, sx] of [['left', 1], ['right', -1]] as const) {
      const sh = new THREE.Group(); sh.position.set(sx * 0.18, 0.06, 0); spine2.add(sh); register(`${side}shoulder` as BoneKey, sh);
      const arm = new THREE.Group(); sh.add(arm); arm.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.22, 4, 8), skinMat)); register(`${side}arm` as BoneKey, arm);
      const fa = new THREE.Group(); fa.position.set(0, -0.28, 0); arm.add(fa); fa.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.2, 4, 8), skinMat)); register(`${side}forearm` as BoneKey, fa);
      const hand = new THREE.Group(); hand.position.set(0, -0.24, 0); fa.add(hand); register(`${side}hand` as BoneKey, hand);
      const ul = new THREE.Group(); ul.position.set(sx * 0.1, -0.02, 0); hips.add(ul); ul.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.3, 4, 8), skinMat)); register(`${side}upleg` as BoneKey, ul);
      const lg = new THREE.Group(); lg.position.set(0, -0.44, 0); ul.add(lg); lg.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.32, 4, 8), skinMat)); register(`${side}leg` as BoneKey, lg);
      const ft = new THREE.Group(); ft.position.set(0, -0.42, 0); lg.add(ft); ft.add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.24), spikeMat)); register(`${side}foot` as BoneKey, ft);
    }
  }
}
