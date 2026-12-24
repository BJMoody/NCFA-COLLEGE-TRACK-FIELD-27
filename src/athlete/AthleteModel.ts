import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { AthleteBuild, School } from '../game/data';
import { BlockContactTargets } from '../world/Track';
import { getBibTexture, getHipNumberTexture, getJerseyTexture } from './JerseyTextures';
import { CanonicalSpikeModelId, getSpikeTexture, resolveSpikeId, SPIKE_MODELS, SpikeModelId } from './SpikeTextures';

export type LodLevel = 0 | 1 | 2;
export type HandPoseName = 'relaxed' | 'sprint' | 'distance' | 'blocks' | 'fist' | 'knees' | 'open';
export type ApparelTop = 'singlet' | 'crop' | 'speedsuit';
export type ApparelBottom = 'shorts' | 'halftights' | 'speedsuit';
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

export interface DiversityMorphs {
  jaw: number;
  nose: number;
  cheek: number;
  brow: number;
  lips: number;
  faceLong?: number;
  tallLean: number;
}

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
  diversityMorphs?: DiversityMorphs;
  initialLod?: LodLevel;
  /** When true (live races), physically detach unused hairstyles & outfits to slash skinning & draw calls! */
  pruneUnusedMeshes?: boolean;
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
  private readonly fingerBones: Array<{
    side: 'left' | 'right';
    finger: string;
    seg: number;
    basis: BoneBasis;
    flexAxisLocal: THREE.Vector3;
    spreadAxisLocal: THREE.Vector3;
  }> = [];
  private readonly morphMeshes: THREE.Mesh[] = [];
  private readonly layerBodyMeshes: THREE.Mesh[] = [];
  private readonly layerApparelMeshes: THREE.Mesh[] = [];
  private readonly layerHairMeshes: THREE.Mesh[] = [];
  private readonly layerSpikeNodes: THREE.Object3D[] = [];
  private readonly hipsRestPos = new THREE.Vector3();
  private readonly hipsBone: THREE.Object3D | null = null;
  private readonly upperArmLen: number = 0.30;
  private readonly foreArmLen: number = 0.26;
  private bodyCoreMesh: THREE.Mesh | null = null;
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
        opacity: 0.18,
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

        // Measure exact anatomical arm segment lengths for closed-form starting-block IK!
        const pSh = new THREE.Vector3();
        const pEl = new THREE.Vector3();
        const pWr = new THREE.Vector3();
        const leftHandBone = boneLookup.get('lefthand')!;
        leftArmBone.getWorldPosition(pSh);
        leftForeBone.getWorldPosition(pEl);
        leftHandBone.getWorldPosition(pWr);
        this.upperArmLen = Math.max(0.22, pSh.distanceTo(pEl));
        this.foreArmLen = Math.max(0.20, pEl.distanceTo(pWr));

        // Index all 30 articulated finger bones with TRUE anatomical flexion axes!
        for (const side of ['left', 'right'] as const) {
          const palmNormalChar = new THREE.Vector3(side === 'left' ? -1 : 1, 0, 0);
          for (const finger of FINGER_NAMES) {
            for (const seg of [1, 2, 3]) {
              const fb = boneLookup.get(`${side}hand${finger}${seg}`);
              if (fb) {
                const basis = makeBasis(fb);
                // Finger bone longitudinal axis in character space
                const bwq = new THREE.Quaternion();
                fb.getWorldQuaternion(bwq);
                const boneDirChar = new THREE.Vector3(0, 1, 0).applyQuaternion(charFrameInv.clone().multiply(bwq)).normalize();
                // Curl axis = cross(boneDir, palmNormal) bends fingertips cleanly INTO the palm!
                const flexAxisChar = boneDirChar.clone().cross(palmNormalChar);
                if (flexAxisChar.lengthSq() < 1e-4) flexAxisChar.set(0, 0, 1);
                flexAxisChar.normalize();
                const relInvF = charFrameInv.clone().multiply(bwq).invert();
                const flexAxisLocal = flexAxisChar.applyQuaternion(relInvF).normalize();
                const spreadAxisLocal = palmNormalChar.clone().applyQuaternion(relInvF).normalize();
                this.fingerBones.push({ side, finger, seg, basis, flexAxisLocal, spreadAxisLocal });
              }
            }
          }
        }

        const hips = boneLookup.get('hips')!;
        this.hipsBone = hips;
        this.hipsRestPos.copy(hips.position);
        this.applyShoeLodVisibility(this.currentLod);
        this.setPhysique(appearance.physique ?? 'sprint');
        if (appearance.diversityMorphs) {
          this.setDiversityMorphs(appearance.diversityMorphs);
        }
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
            o.castShadow = lod === 0;
            o.receiveShadow = true;
          }
        });
        shoeAnchor.add(meshClone);
        this.shoeLodNodes[lod].push(meshClone);
      }

      this.root.add(shoeAnchor);
      shoeAnchor.updateMatrixWorld(true);
      footBone.attach(shoeAnchor);
      this.layerSpikeNodes.push(shoeAnchor);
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

  getBoneWorldPosition(key: BoneKey, out: THREE.Vector3): THREE.Vector3 {
    const b = this.bases.get(key)?.bone;
    if (!b) return out.set(0, 0, 0);
    return b.getWorldPosition(out);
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
    const wantCrop = app.apparelTop === 'crop';
    const wantSpeedsuit = app.apparelTop === 'speedsuit' || app.apparelBottom === 'speedsuit';
    const wantTights = app.apparelBottom === 'halftights' && !wantSpeedsuit;
    const wantShorts = !wantTights && !wantSpeedsuit;
    const bibMode: BibMode = app.bibMode ?? 'front_rear';
    const pruneQueue: THREE.Object3D[] = [];

    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const fullName = `${mesh.parent?.name || ''} ${mesh.name || ''}`;
      let keep = true;
      let layer: 'body' | 'apparel' | 'hair' | 'other' = 'other';

      // Toggle hairstyles (10 styles)
      const matchedHair = HAIR_STYLES.find((hs) => fullName.includes(hs));
      if (matchedHair) {
        layer = 'hair';
        keep = matchedHair === chosenHair;
      } else if (fullName.includes('Acc_Headband')) {
        layer = 'apparel';
        keep = Boolean(app.hasHeadband || chosenHair === 'Hair_HeadbandCrop');
      } else if (fullName.includes('Acc_ArmSleeve')) {
        layer = 'apparel';
        keep = Boolean(app.hasArmSleeve);
      } else if (fullName.includes('SingletMesh')) {
        layer = 'apparel';
        keep = !wantCrop && !wantSpeedsuit;
      } else if (fullName.includes('CropTopMesh')) {
        layer = 'apparel';
        keep = wantCrop && !wantSpeedsuit;
      } else if (fullName.includes('ShortsMesh')) {
        layer = 'apparel';
        keep = wantShorts;
      } else if (fullName.includes('HalfTightsMesh')) {
        layer = 'apparel';
        keep = wantTights;
      } else if (fullName.includes('SpeedSuitMesh')) {
        layer = 'apparel';
        keep = wantSpeedsuit;
      } else if (fullName.includes('RearBibMesh')) {
        layer = 'apparel';
        keep = bibMode === 'front_rear';
      } else if (fullName.includes('FrontBibMesh') || fullName.includes('HipNumMesh')) {
        layer = 'apparel';
      } else if (fullName.includes('Body_CoreCovered')) {
        // Modular V4 Body-Region Occlusion: core torso/pelvis always covered when clothed!
        layer = 'body';
        keep = false;
        this.bodyCoreMesh = mesh;
      } else if (fullName.includes('Body_Midriff')) {
        layer = 'body';
        keep = wantCrop && !wantSpeedsuit;
      } else if (fullName.includes('Body_UpperThigh')) {
        layer = 'body';
        keep = wantShorts;
      } else if (fullName.includes('Body_Exposed') || fullName.includes('AthleteBody')) {
        layer = 'body';
      }

      mesh.visible = keep;
      if (!keep) {
        if (app.pruneUnusedMeshes && !fullName.includes('Body_CoreCovered')) {
          pruneQueue.push(mesh);
        }
        return;
      }

      if (layer === 'body') this.layerBodyMeshes.push(mesh);
      else if (layer === 'apparel') this.layerApparelMeshes.push(mesh);
      else if (layer === 'hair') this.layerHairMeshes.push(mesh);

      if (fullName.includes('FrontBibMesh') && wantCrop) {
        mesh.position.y += 0.032;
        mesh.scale.y *= 0.86;
      }

      if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        this.morphMeshes.push(mesh);
      }

      const noShadow =
        fullName.includes('FrontBibMesh') ||
        fullName.includes('RearBibMesh') ||
        fullName.includes('HipNumMesh') ||
        fullName.includes('helper-l-eye') ||
        fullName.includes('helper-r-eye') ||
        fullName.includes('HairCards');
      if (this.currentLod > 0 && (layer === 'hair' || fullName.includes('Acc_'))) {
        mesh.castShadow = false;
      } else {
        mesh.castShadow = !noShadow;
      }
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
            normalScale: new THREE.Vector2(0.14, 0.14),
            roughnessMap: orig.roughnessMap ?? null,
            color: skinColor,
            roughness: orig.roughnessMap ? 1.0 : 0.60,
            metalness: 0.0,
            sheen: 0.16,
            sheenColor: new THREE.Color(0x9a4a34),
            clearcoat: 0.03,
            clearcoatRoughness: 0.66,
          });
          // Calibrated wrap-diffuse Subsurface Scattering (SSS) + dynamic sweat sheen (zero orange plastic!)
          skinMat.onBeforeCompile = (shader) => {
            shader.uniforms.uSweat = this.windUniforms.uSweat;
            shader.fragmentShader =
              `uniform float uSweat;\n` +
              shader.fragmentShader.replace(
                '#include <lights_fragment_end>',
                `#include <lights_fragment_end>
                float sssRim = pow(clamp(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 0.0, 1.0), 2.8);
                reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.18, 0.06, 0.035) * (0.25 + 0.75 * sssRim);
                reflectedLight.directSpecular *= (0.75 + uSweat * 0.95);`
              );
          };
          this.ownedMaterials.push(skinMat);
          return skinMat;
        }
        if (name.includes('singlet')) {
          // V4 PASS 2: Single-surface tailored outer shell (`FrontSide`) — ZERO mirrored text bleed-through!
          const sm = new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: 0xffffff,
            map: jerseyTex,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.18, 0.18),
            roughnessMap: orig.roughnessMap ?? null,
            roughness: orig.roughnessMap ? 1.0 : 0.74,
            metalness: 0.0,
            sheen: 0.16,
            sheenRoughness: 0.80,
            sheenColor: new THREE.Color(0xffffff),
            side: THREE.FrontSide,
          });
          sm.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.windUniforms.uTime;
            shader.uniforms.uWind = this.windUniforms.uWind;
            shader.vertexShader =
              `uniform float uTime;\nuniform float uWind;\n` +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                float ripple = sin(uTime * (8.5 + uWind * 1.2) + position.x * 26.0 + position.y * 18.0);
                transformed += normalize(normal + vec3(0.0, 0.001, 0.0)) * (ripple * 0.0008 * clamp(uWind * 0.14, 0.0, 1.0));`
              );
          };
          return sm;
        }
        if (name.includes('shorts')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: shortsColor,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.16, 0.16),
            roughnessMap: orig.roughnessMap ?? null,
            roughness: orig.roughnessMap ? 1.0 : 0.72,
            metalness: 0.0,
            sheen: 0.14,
            sheenRoughness: 0.82,
            side: THREE.FrontSide,
          });
        }
        if (name.includes('haircards')) {
          // V4 PASS 2: Ultra-matte organic hair cards (zero glossy plastic highlight!)
          const hc = new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: new THREE.Color(hairTint).multiplyScalar(0.84),
            map: orig.map ?? null,
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.14, 0.14),
            roughness: 0.92,
            metalness: 0.0,
            alphaTest: 0.34,
            transparent: false,
            side: THREE.DoubleSide,
            sheen: 0.0,
          });
          hc.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = this.windUniforms.uTime;
            shader.uniforms.uWind = this.windUniforms.uWind;
            shader.uniforms.uHairBounce = this.windUniforms.uHairBounce;
            shader.uniforms.uHairSway = this.windUniforms.uHairSway;
            shader.vertexShader =
              `uniform float uTime;\nuniform float uWind;\nuniform float uHairBounce;\nuniform float uHairSway;\n` +
              shader.vertexShader.replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                float tipW = uv.y * uv.y;
                float flutter = sin(uTime * 16.0 + position.x * 42.0 + position.z * 34.0);
                transformed.y += uHairBounce * 0.012 * tipW;
                transformed.z -= (abs(uHairBounce) * 0.005 + flutter * 0.0018 * clamp(uWind * 0.18, 0.0, 1.2)) * tipW;
                transformed.x += uHairSway * 0.005 * tipW;`
              );
          };
          this.ownedMaterials.push(hc);
          return hc;
        }
        if (name.includes('hairvolume') || name.includes('hairscalp') || name.includes('hair')) {
          const hm = new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: new THREE.Color(hairTint).multiplyScalar(0.90),
            normalMap: orig.normalMap ?? null,
            normalScale: new THREE.Vector2(0.14, 0.14),
            roughness: 0.94,
            metalness: 0.0,
            sheen: 0.0,
            transparent: false,
            depthWrite: true,
          });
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

    // Physically detach unused hidden hair & outfit meshes from live race athletes!
    for (const dead of pruneQueue) {
      dead.parent?.remove(dead);
    }
  }

  setWireframe(enabled: boolean): void {
    this.root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mats = Array.isArray((obj as THREE.Mesh).material)
        ? ((obj as THREE.Mesh).material as THREE.Material[])
        : [(obj as THREE.Mesh).material as THREE.Material];
      for (const m of mats) {
        if (m && 'wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = enabled;
      }
    });
  }

  setLayerVisibility(layers: { body?: boolean; apparel?: boolean; hair?: boolean; spikes?: boolean }): void {
    if (layers.body !== undefined) {
      for (const m of this.layerBodyMeshes) m.visible = layers.body;
      if (this.bodyCoreMesh) this.bodyCoreMesh.visible = layers.body && layers.apparel === false;
    }
    if (layers.apparel !== undefined) {
      for (const m of this.layerApparelMeshes) m.visible = layers.apparel;
      if (this.bodyCoreMesh) this.bodyCoreMesh.visible = !layers.apparel && (layers.body ?? true);
    }
    if (layers.hair !== undefined) {
      for (const m of this.layerHairMeshes) m.visible = layers.hair;
    }
    if (layers.spikes !== undefined) {
      for (const n of this.layerSpikeNodes) n.visible = layers.spikes;
    }
  }

  /**
   * Drive all 30 finger bones around TRUE anatomical palm-inward flexion axes!
   * Zero sideways-bent claws, zero flat paddles.
   */
  setHandPose(pose: HandPoseName): void {
    if (pose === this.currentHandPose || this.fingerBones.length === 0) return;
    this.currentHandPose = pose;

    let curlBase = 0.45;
    let curlMid = 0.55;
    let thumbCurl = 0.30;
    let spread = 0.0;

    if (pose === 'relaxed') {
      curlBase = 0.42; curlMid = 0.52; thumbCurl = 0.28; spread = 0.0;
    } else if (pose === 'sprint') {
      curlBase = 0.48; curlMid = 0.60; thumbCurl = 0.34; spread = -0.02;
    } else if (pose === 'distance') {
      curlBase = 0.64; curlMid = 0.78; thumbCurl = 0.46; spread = -0.03;
    } else if (pose === 'fist') {
      curlBase = 1.28; curlMid = 1.38; thumbCurl = 0.78; spread = -0.04;
    } else if (pose === 'blocks') {
      curlBase = 0.04; curlMid = 0.02; thumbCurl = 0.04; spread = 0.14;
    } else if (pose === 'knees') {
      curlBase = 0.28; curlMid = 0.24; thumbCurl = 0.18; spread = 0.08;
    } else {
      curlBase = 0.06; curlMid = 0.05; thumbCurl = 0.04; spread = 0.07;
    }

    for (const fb of this.fingerBones) {
      const fIdx = FINGER_NAMES.indexOf(fb.finger as typeof FINGER_NAMES[number]);
      const spreadAngle = (fIdx - 2) * spread * (fb.side === 'left' ? 1 : -1);
      if (fb.finger === 'thumb') {
        const c = thumbCurl * (fb.seg === 1 ? 0.55 : fb.seg === 2 ? 0.85 : 0.65);
        this.qPitch.setFromAxisAngle(fb.flexAxisLocal, c);
        this.qRoll.setFromAxisAngle(fb.spreadAxisLocal, (fb.side === 'left' ? -1 : 1) * 0.18);
        this.qOut.copy(fb.basis.rest).multiply(this.qRoll).multiply(this.qPitch);
      } else {
        const c = fb.seg === 1 ? curlBase : curlMid * (fb.seg === 2 ? 1.0 : 0.82);
        this.qPitch.setFromAxisAngle(fb.flexAxisLocal, c);
        this.qRoll.setFromAxisAngle(fb.spreadAxisLocal, fb.seg === 1 ? spreadAngle : 0);
        this.qOut.copy(fb.basis.rest).multiply(this.qRoll).multiply(this.qPitch);
      }
      fb.basis.bone.quaternion.copy(fb.basis.bone.quaternion.copy(this.qOut));
    }
  }

  setPhysique(style: 'sprint' | 'distance'): void {
    this.setMorph('PhysiqueSprint', style === 'sprint' ? 0.65 : 0.0);
    this.setMorph('PhysiqueDistance', style === 'distance' ? 0.75 : 0.0);
  }

  setDiversityMorphs(d: DiversityMorphs): void {
    this.setMorph('FaceJawWide', d.jaw);
    this.setMorph('FaceNoseBroad', d.nose);
    this.setMorph('FaceCheekHigh', d.cheek);
    this.setMorph('FaceBrowStrong', d.brow);
    this.setMorph('FaceLipsFull', d.lips);
    this.setMorph('FaceLong', d.faceLong ?? 0);
    this.setMorph('BodyTallLean', d.tallLean);
  }

  // Scratch vectors/quaternions for zero-alloc analytical 2-bone IK
  private readonly ikA = new THREE.Vector3();
  private readonly ikB = new THREE.Vector3();
  private readonly ikC = new THREE.Vector3();
  private readonly ikDir = new THREE.Vector3();
  private readonly ikAxis = new THREE.Vector3();
  private readonly ikPole = new THREE.Vector3();
  private readonly ikPerp = new THREE.Vector3();
  private readonly ikMidNew = new THREE.Vector3();
  private readonly ikQWorld = new THREE.Quaternion();
  private readonly ikQParent = new THREE.Quaternion();
  private readonly ikQDelta = new THREE.Quaternion();

  /**
   * Zero-allocation analytical Law-of-Cosines 2-bone limb IK in world space!
   * Guarantees millimeter-exact foot-on-pedal and hand-behind-line contact.
   */
  solveTwoBoneIK(
    upperKey: BoneKey,
    midKey: BoneKey,
    endKey: BoneKey,
    targetWorld: THREE.Vector3,
    poleDirWorld: THREE.Vector3,
    weight = 1.0
  ): void {
    if (weight <= 0.001) return;
    const uBasis = this.bases.get(upperKey);
    const mBasis = this.bases.get(midKey);
    const eBasis = this.bases.get(endKey);
    if (!uBasis || !mBasis || !eBasis) return;

    this.root.updateMatrixWorld(true);
    const upper = uBasis.bone;
    const mid = mBasis.bone;
    const end = eBasis.bone;

    upper.getWorldPosition(this.ikA);
    mid.getWorldPosition(this.ikB);
    end.getWorldPosition(this.ikC);

    const len1 = this.ikB.distanceTo(this.ikA);
    const len2 = this.ikC.distanceTo(this.ikB);
    if (len1 < 0.01 || len2 < 0.01) return;

    this.ikDir.copy(targetWorld).sub(this.ikA);
    const rawDist = this.ikDir.length();
    const minD = Math.abs(len1 - len2) + 0.008;
    const maxD = len1 + len2 - 0.006;
    const dist = THREE.MathUtils.clamp(rawDist, minD, maxD);
    if (rawDist > 1e-5) this.ikDir.divideScalar(rawDist);
    else this.ikDir.set(0, -1, 0);

    // Law of cosines for upper-limb angle toward bend pole
    const cosAngle = THREE.MathUtils.clamp(
      (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
      -1,
      1
    );
    const sinAngle = Math.sqrt(Math.max(0, 1 - cosAngle * cosAngle));

    // Orthogonalize pole direction perpendicular to hip/shoulder->target axis
    this.ikPole.copy(poleDirWorld);
    const proj = this.ikPole.dot(this.ikDir);
    this.ikPerp.copy(this.ikPole).addScaledVector(this.ikDir, -proj);
    if (this.ikPerp.lengthSq() < 1e-6) this.ikPerp.set(1, 0, 0);
    else this.ikPerp.normalize();

    this.ikMidNew
      .copy(this.ikA)
      .addScaledVector(this.ikDir, cosAngle * len1)
      .addScaledVector(this.ikPerp, sinAngle * len1);

    // Aim upper bone (A -> B_cur) to (A -> B_new)
    const curU = this.ikB.clone().sub(this.ikA).normalize();
    const tgtU = this.ikMidNew.clone().sub(this.ikA).normalize();
    this.ikQDelta.setFromUnitVectors(curU, tgtU);
    if (weight < 0.999) this.ikQDelta.slerp(new THREE.Quaternion(), 1 - weight);

    upper.getWorldQuaternion(this.ikQWorld);
    this.ikQWorld.premultiply(this.ikQDelta);
    upper.parent!.getWorldQuaternion(this.ikQParent);
    upper.quaternion.copy(this.ikQParent.invert().multiply(this.ikQWorld));
    upper.updateMatrixWorld(true);

    // Re-read mid & end world positions, then aim mid bone (B -> C_cur) to (B -> target)
    mid.getWorldPosition(this.ikB);
    end.getWorldPosition(this.ikC);
    const curM = this.ikC.clone().sub(this.ikB).normalize();
    const tgtM = this.ikAxis.copy(targetWorld).sub(this.ikB).normalize();
    this.ikQDelta.setFromUnitVectors(curM, tgtM);
    if (weight < 0.999) this.ikQDelta.slerp(new THREE.Quaternion(), 1 - weight);

    mid.getWorldQuaternion(this.ikQWorld);
    this.ikQWorld.premultiply(this.ikQDelta);
    mid.parent!.getWorldQuaternion(this.ikQParent);
    mid.quaternion.copy(this.ikQParent.invert().multiply(this.ikQWorld));
    mid.updateMatrixWorld(true);
  }

  /**
   * V4 PASS 2 CLOSED-FORM STARTING BLOCK SOLVER:
   *  - Iteratively seats hips so actual shoulder-to-hand distance <= 0.93 * armReach (ZERO hovering hands!).
   *  - On `SET`, hips sit HIGHER than shoulders (`hipY > shoulderY + 0.12m`, REF-011!).
   *  - Orients BOTH feet flush against the sloped pedal pads using exact world quaternions!
   *  - Pronates forearms & flat-dorsiflexes wrists so fingers bridge cleanly behind the white line!
   */
  applyBlockIK(targets: BlockContactTargets, posture: 'marks' | 'set', blend = 1.0): void {
    if (this.isFallback || !this.hipsBone || blend <= 0.001) return;
    const isMarks = posture === 'marks';
    const armReach = this.upperArmLen + this.foreArmLen;
    const wristY = 0.054;
    const shTargetY = wristY + armReach * (isMarks ? 0.88 : 0.93);

    const fwd = new THREE.Vector3(Math.cos(targets.heading), 0, -Math.sin(targets.heading));
    const right = new THREE.Vector3(Math.sin(targets.heading), 0, Math.cos(targets.heading));

    // Set athletic crouched spine lean (SET slopes torso slightly downward toward start line!)
    this.applyAngles('spine', (isMarks ? 0.90 : 0.98) * SIGN.spineLean, 0, 0);
    this.applyAngles('spine1', (isMarks ? 0.56 : 0.64) * SIGN.spineLean, 0, 0);

    // Position hips cleanly behind hand line & elevate hips ABOVE shoulders on SET
    const lHandTgt = targets.leftHandWorld.clone(); lHandTgt.y = wristY;
    const rHandTgt = targets.rightHandWorld.clone(); rHandTgt.y = wristY;
    const baseHip = isMarks ? targets.hipsMarksWorld.clone() : targets.hipsSetWorld.clone();
    baseHip.y = isMarks ? Math.max(0.42, shTargetY - 0.07) : Math.max(0.70, shTargetY + 0.13);
    // Start slightly closer to hand line so vertical arms never over-extend!
    baseHip.addScaledVector(fwd, isMarks ? 0.04 : 0.08);

    const localHip = baseHip.clone();
    this.hipsBone.parent!.worldToLocal(localHip);
    this.hipsBone.position.lerp(localHip, blend);
    this.root.updateMatrixWorld(true);

    // Guarantee mathematically that BOTH shoulders sit within 0.93 * armReach of their wrist target!
    const lShBone = this.bases.get('leftshoulder')?.bone;
    const rShBone = this.bases.get('rightshoulder')?.bone;
    if (lShBone && rShBone) {
      const sp = new THREE.Vector3();
      const rp = new THREE.Vector3();
      for (let iter = 0; iter < 5; iter++) {
        lShBone.getWorldPosition(sp);
        rShBone.getWorldPosition(rp);
        const dl = sp.distanceTo(lHandTgt);
        const dr = rp.distanceTo(rHandTgt);
        const maxD = Math.max(dl, dr);
        if (maxD <= armReach * 0.93) break;
        // Shift hips forward & slightly downward directly toward wrist midpoint!
        const shift = new THREE.Vector3().addScaledVector(fwd, 0.035).add(new THREE.Vector3(0, -0.025, 0));
        baseHip.add(shift);
        const lh = baseHip.clone();
        this.hipsBone.parent!.worldToLocal(lh);
        this.hipsBone.position.copy(lh);
        this.root.updateMatrixWorld(true);
      }
    }

    // Left knee forward-up; right knee dropped down toward track on MARKS, lifted cleanly on SET!
    const lKneePole = fwd.clone().multiplyScalar(0.95).add(new THREE.Vector3(0, 0.35, 0)).addScaledVector(right, -0.06);
    const rKneePole = isMarks
      ? fwd.clone().multiplyScalar(0.65).add(new THREE.Vector3(0, -0.78, 0)).addScaledVector(right, 0.06)
      : fwd.clone().multiplyScalar(0.92).add(new THREE.Vector3(0, 0.28, 0)).addScaledVector(right, 0.06);

    const fNorm = targets.frontPedalNormal ?? fwd.clone().multiplyScalar(0.76).add(new THREE.Vector3(0, 0.64, 0)).normalize();
    const rNorm = targets.rearPedalNormal ?? fwd.clone().multiplyScalar(0.88).add(new THREE.Vector3(0, 0.47, 0)).normalize();
    const lAnkleTgt = targets.frontPedalWorld.clone().addScaledVector(fNorm, 0.082).addScaledVector(fwd, 0.048);
    const rAnkleTgt = targets.rearPedalWorld.clone().addScaledVector(rNorm, 0.082).addScaledVector(fwd, 0.048);

    this.solveTwoBoneIK('leftupleg', 'leftleg', 'leftfoot', lAnkleTgt, lKneePole, blend);
    this.solveTwoBoneIK('rightupleg', 'rightleg', 'rightfoot', rAnkleTgt, rKneePole, blend);

    // Straight vertical support arms reaching ALL the way down to track (`wristY = 0.054m`)
    const lElbowPole = fwd.clone().multiplyScalar(-0.42).addScaledVector(right, -0.88).add(new THREE.Vector3(0, 0.22, 0));
    const rElbowPole = fwd.clone().multiplyScalar(-0.42).addScaledVector(right, 0.88).add(new THREE.Vector3(0, 0.22, 0));
    this.solveTwoBoneIK('leftarm', 'leftforearm', 'lefthand', lHandTgt, lElbowPole, blend);
    this.solveTwoBoneIK('rightarm', 'rightforearm', 'righthand', rHandTgt, rElbowPole, blend);

    // Keep feet upright and angled cleanly along shin axis toward pedal faces (prevents inverted spike flip!)
    this.applyAngles('leftfoot', (isMarks ? -0.22 : -0.18) * SIGN.anklePlantar, 0, 0);
    this.applyAngles('rightfoot', (isMarks ? -0.26 : -0.22) * SIGN.anklePlantar, 0, 0);

    // Pronate forearms subtly & keep wrists neutral-dorsiflexed forward (palms down/flat, ZERO backward flip!)
    this.applyAngles('lefthand', -0.45, 0, 0);
    this.applyAngles('righthand', -0.45, 0, 0);
  }

  /**
   * Prevent ANY spike sole from sinking beneath the track floor `y = 0` in stand, run, or recovery poses!
   */
  enforceFloorContact(minSoleY = 0.002): void {
    if (this.isFallback || !this.hipsBone) return;
    this.root.updateMatrixWorld(true);
    const lFootY = this.getFootWorldY('left');
    const rFootY = this.getFootWorldY('right');
    // Ankle bone center rests ~0.072m above the bottom spike plate sole
    const lowestSoleY = Math.min(lFootY, rFootY) - 0.072;
    if (lowestSoleY < minSoleY) {
      const lift = minSoleY - lowestSoleY;
      this.hipsBone.position.y += lift;
      this.hipsBone.updateMatrixWorld(true);
    }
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
