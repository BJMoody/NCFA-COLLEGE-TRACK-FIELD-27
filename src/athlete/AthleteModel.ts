import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { AthleteBuild, School } from '../game/data';
import { getJerseyTexture } from './JerseyTextures';
import { getSpikeTexture, SpikeModelId } from './SpikeTextures';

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
}

let cachedFabricBump: THREE.CanvasTexture | null = null;
let cachedSkinBump: THREE.CanvasTexture | null = null;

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

const cachedGltfScenes = new Map<AthleteBuild, THREE.Group>();
const loadPromises = new Map<AthleteBuild, Promise<THREE.Group | null>>();

export function preloadAthleteGLB(build: AthleteBuild = 'male'): Promise<THREE.Group | null> {
  const cached = cachedGltfScenes.get(build);
  if (cached) return Promise.resolve(cached);
  const existing = loadPromises.get(build);
  if (existing) return existing;

  const url = build === 'female' ? './models/athlete_female.glb' : './models/athlete.glb';
  const loader = new GLTFLoader();
  const p = loader
    .loadAsync(url)
    .then((gltf) => {
      cachedGltfScenes.set(build, gltf.scene);
      return gltf.scene;
    })
    .catch((err) => {
      console.warn(`AthleteModel: failed to load ${url}, using fallback mannequin.`, err);
      return null;
    });

  loadPromises.set(build, p);
  return p;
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

  private readonly bases = new Map<BoneKey, BoneBasis>();
  private readonly hipsRestPos = new THREE.Vector3();
  private readonly hipsUpLocal = new THREE.Vector3(0, 1, 0);
  private readonly hipsBone: THREE.Object3D | null = null;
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
        // This guarantees LeftForeArm & RightForeArm's pitch axis is 100% aligned with character +X
        // so arms pump pure BACK-AND-FORTH parallel to the torso (zero side-to-side swing!).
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
    // Measure lateral angle in XY plane only so forward A-pose arm pitch stays intact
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
        const name = (m.name || '').toLowerCase();
        if (name.includes('skin')) {
          const origMap = (m as THREE.MeshStandardMaterial).map ?? null;
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            map: origMap,
            bumpMap: skinBump,
            bumpScale: 0.0018,
            color: skinColor,
            roughness: 0.46,
            metalness: 0.0,
            sheen: 0.28,
            sheenColor: new THREE.Color(0x993a24),
            clearcoat: 0.14,
            clearcoatRoughness: 0.55,
          });
        }
        if (name.includes('singlet')) {
          const sm = new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: 0xffffff,
            map: jerseyTex,
            bumpMap: fabricBump,
            bumpScale: 0.0032,
            roughness: 0.78,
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
            bumpMap: fabricBump,
            bumpScale: 0.0028,
            roughness: 0.76,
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
        const cloned = m.clone() as THREE.MeshStandardMaterial;
        if (name.includes('hair')) {
          const hm = new THREE.MeshStandardMaterial({
            name: m.name,
            color: hairTint,
            roughness: 0.78,
            metalness: 0.04,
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
                // Scalp-anchored tip-weighted mask (+Z = face front, -Z = hanging back locs/ponytail, +Y = up)
                float backDrop = clamp((-position.z - 0.045) / 0.14, 0.0, 1.0);
                float crownLift = clamp((position.y - 1.79) / 0.12, 0.0, 1.0);
                float flutter = sin(uTime * 19.0 + position.x * 40.0 + position.z * 35.0);
                // Hanging tails bounce freely up/down; crown volume only lifts upward so it never dips inside the scalp!
                transformed.y += uHairBounce * 0.036 * backDrop + max(0.0, uHairBounce) * 0.018 * crownLift;
                transformed.z -= (abs(uHairBounce) * 0.018 + max(0.0, uHairBounce) * 0.014) * backDrop;
                transformed.z -= flutter * 0.004 * (backDrop + crownLift * 0.35) * clamp(uWind * 0.22, 0.0, 1.8);
                transformed.x += uHairSway * 0.018 * backDrop;`
              );
          };
          return hm;
        } else if (name.includes('headband')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: headbandColor,
            bumpMap: fabricBump,
            bumpScale: 0.003,
            roughness: 0.84,
            sheen: 0.35,
          });
        } else if (name.includes('armsleeve') || name.includes('sleeve')) {
          return new THREE.MeshPhysicalMaterial({
            name: m.name,
            color: sleeveColor,
            bumpMap: fabricBump,
            bumpScale: 0.0022,
            roughness: 0.66,
            sheen: 0.3,
          });
        } else if (name.includes('eye')) {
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
    // Outer qPitch acts AFTER inner qRoll so arms first adduct down to sides, then swing cleanly
    // forward/backward in the character's true sagittal plane (zero sideways flare!).
    this.qOut.copy(basis.rest).multiply(this.qPitch).multiply(this.qRoll).multiply(this.qYaw);
    basis.bone.quaternion.copy(this.qOut);
  }

  setWind(timeSec: number, effectiveWindMs: number, stridePhase = 0, speedNorm = 0): void {
    this.windUniforms.uTime.value = timeSec;
    this.windUniforms.uWind.value = Math.max(0.2, effectiveWindMs);
    const amp = Math.max(0, Math.min(1.2, speedNorm));
    // Two inertial bounces per stride cycle lagging slightly behind footstrike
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
    if (this.isFallback) {
      this.hipsBone.position.set(
        this.hipsRestPos.x,
        this.hipsRestPos.y - dropMeters,
        this.hipsRestPos.z
      );
    } else {
      // Shift hips downward along precomputed character-up axis in parent local space
      this.hipsBone.position.set(
        this.hipsRestPos.x,
        this.hipsRestPos.y - dropMeters,
        this.hipsRestPos.z
      );
    }
  }
}
