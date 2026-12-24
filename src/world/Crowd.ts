import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../core/Rng';
import { SeatTransform } from './Stadium';

interface PlacedSpectator {
  seat: SeatTransform;
  rotY: number;
  scale: number;
  phase: number;
  color: THREE.Color;
  isNear: boolean;
  archetype: number;
}

/**
 * V2 Optimized 16-Archetype Crowd:
 * - Single shared material per archetype using UV-encoded shirt mask (`uv.x < 0.5`)
 *   + baked vertex COLOR_0 for pants/skin/gear/hair.
 * - Splits near main-stand seats (`LOD0`) vs upper/back stands (`LOD1`).
 * - Reduces crowd from 64 draw calls / ~2.05M tris down to <=32 draw calls / ~160k tris!
 */
export class Crowd {
  readonly group = new THREE.Group();
  readonly mesh: THREE.InstancedMesh;
  private excitement = 0.15;
  private targetExcitement = 0.15;
  private readonly uniforms = {
    uTime: { value: 0 },
    uExcite: { value: 0.15 },
  };
  private readonly placed: PlacedSpectator[] = [];
  private readonly forceLod1: boolean;

  constructor(
    mainSeats: SeatTransform[],
    backSeats: SeatTransform[],
    maxCount: number,
    primaryHex: string,
    secondaryHex: string,
    curveSeats: SeatTransform[] = []
  ) {
    this.group.name = 'ncfa-crowd';
    this.forceLod1 = maxCount <= 1200;

    const rng = new Rng(9001);
    const chosen: SeatTransform[] = [];
    const mainCap = Math.min(Math.floor(maxCount * 0.62), mainSeats.length);
    const shuffledMain = rng.shuffle(mainSeats);
    for (let i = 0; i < shuffledMain.length && chosen.length < mainCap; i++) {
      if (rng.next() < 0.86) chosen.push(shuffledMain[i]);
    }
    const backCap = Math.min(Math.floor(maxCount * 0.20), backSeats.length);
    const shuffledBack = rng.shuffle(backSeats);
    for (let i = 0; i < shuffledBack.length && chosen.length < mainCap + backCap; i++) {
      if (rng.next() < 0.65) chosen.push(shuffledBack[i]);
    }
    // Fill East & West continuous 360° curved stands cleanly inside maxCount!
    if (curveSeats.length > 0) {
      const shuffledCurve = rng.shuffle(curveSeats);
      for (let i = 0; i < shuffledCurve.length && chosen.length < maxCount; i++) {
        if (rng.next() < 0.72) chosen.push(shuffledCurve[i]);
      }
    }

    const primary = new THREE.Color(primaryHex);
    const secondary = new THREE.Color(secondaryHex);
    const neutrals = [
      new THREE.Color(0x283242), // navy jacket
      new THREE.Color(0x3a3f47), // charcoal hoodie
      new THREE.Color(0x5b6572), // heather slate
      new THREE.Color(0x7c262c), // burgundy
      new THREE.Color(0x265282), // collegiate blue
      new THREE.Color(0x2a543c), // forest green
      new THREE.Color(0x4b5539), // olive
      new THREE.Color(0x9a7a2c), // muted gold
      new THREE.Color(0x6e3a28), // rust
      new THREE.Color(0x40335c), // plum
      new THREE.Color(0x8e96a0), // storm gray
      new THREE.Color(0xd2cfc6), // warm cream
      new THREE.Color(0x1f242c), // black tee
      new THREE.Color(0x3e5c76), // denim blue
    ];

    for (let i = 0; i < chosen.length; i++) {
      const s = chosen[i];
      const isNear = s.z > 0 && s.z < 16.5;
      const roll = rng.next();
      const color =
        roll < 0.34
          ? primary.clone().offsetHSL(rng.range(-0.02, 0.02), rng.range(-0.08, 0.06), rng.range(-0.08, 0.05))
          : roll < 0.50
            ? secondary.clone().offsetHSL(rng.range(-0.02, 0.02), rng.range(-0.08, 0.05), rng.range(-0.08, 0.05))
            : rng.pick(neutrals).clone().offsetHSL(0, 0, rng.range(-0.06, 0.05));

      const archRoll = rng.next();
      const archetype =
        archRoll < 0.62
          ? Math.floor(rng.next() * 9)
          : archRoll < 0.96
            ? 9 + Math.floor(rng.next() * 5)
            : archRoll < 0.98
              ? 14
              : 15;

      this.placed.push({
        seat: s,
        rotY: s.rotY + rng.range(-0.18, 0.18),
        scale: rng.range(0.92, 1.08),
        phase: rng.next(),
        color,
        isNear,
        archetype,
      });
    }

    // Minimal fallback merged mesh (hidden automatically when GLBs load)
    const torso = new THREE.CapsuleGeometry(0.2, 0.42, 2, 6);
    torso.translate(0, 0.42, 0);
    const head = new THREE.SphereGeometry(0.11, 6, 5);
    head.translate(0, 0.86, 0);
    const merged = mergeGeometries([torso, head], false);
    if (!merged) throw new Error('Failed to merge crowd geometries');
    torso.dispose();
    head.dispose();

    const phases = new Float32Array(this.placed.length);
    const rowXs = new Float32Array(this.placed.length);
    for (let i = 0; i < this.placed.length; i++) {
      phases[i] = this.placed[i].phase;
      rowXs[i] = this.placed[i].seat.x;
    }
    merged.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    merged.setAttribute('aRowX', new THREE.InstancedBufferAttribute(rowXs, 1));

    const fallbackMat = this.makeSimpleAnimatedMaterial();
    this.mesh = new THREE.InstancedMesh(merged, fallbackMat, this.placed.length);
    this.mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.placed.length; i++) {
      const p = this.placed[i];
      dummy.position.set(p.seat.x, p.seat.y + 0.02, p.seat.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
      this.mesh.setColorAt(i, p.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    void this.loadArchetypeGLBs();
  }

  private makeSimpleAnimatedMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uExcite = this.uniforms.uExcite;
      shader.vertexShader =
        `attribute float aPhase;\nattribute float aRowX;\nuniform float uTime;\nuniform float uExcite;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float wave = max(0.0, sin(uTime * 2.1 - aRowX * 0.06));
          float cheer = abs(sin(uTime * (4.8 + aPhase * 3.4) + aPhase * 37.0));
          transformed.y += (0.03 + cheer * 0.17) * uExcite + wave * 0.14 * smoothstep(0.25, 0.85, uExcite);`
        );
    };
    return mat;
  }

  /**
   * Single-draw multi-part shader: `uv.x < 0.5` receives `instanceColor` (shirt),
   * while `uv.x >= 0.5` renders pure baked vertex color (pants, skin, hair, caps, props).
   */
  private makeMaskedAnimatedMaterial(hasVColor: boolean): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.0,
      vertexColors: hasVColor,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uExcite = this.uniforms.uExcite;
      shader.vertexShader =
        `attribute float aPhase;\nattribute float aRowX;\nuniform float uTime;\nuniform float uExcite;\n` +
        shader.vertexShader.replace(
          '#include <color_vertex>',
          `#include <color_vertex>
          float shirtMask = uv.x < 0.5 ? 1.0 : 0.0;
          #ifdef USE_INSTANCING_COLOR
            #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
              vColor.rgb = mix(color.rgb, instanceColor, shirtMask);
            #endif
          #endif`
        ).replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float wave = max(0.0, sin(uTime * 2.1 - aRowX * 0.06));
          float cheer = abs(sin(uTime * (4.8 + aPhase * 3.4) + aPhase * 37.0));
          transformed.y += (0.03 + cheer * 0.17) * uExcite + wave * 0.14 * smoothstep(0.25, 0.85, uExcite);`
        );
    };
    return mat;
  }

  private async loadArchetypeGLBs(): Promise<void> {
    const loader = new GLTFLoader();
    const [gltf0, gltf1] = await Promise.all([
      this.forceLod1 ? Promise.resolve(null) : loader.loadAsync('./models/aaa/crowd/spectators_lod0.glb').catch(() => null),
      loader.loadAsync('./models/aaa/crowd/spectators_lod1.glb').catch(() => null),
    ]);
    if (!gltf0 && !gltf1) return;

    const loadedGroup = new THREE.Group();
    loadedGroup.name = 'crowd-v2-instanced';
    const dummy = new THREE.Object3D();

    const buildTier = (gltf: { scene: THREE.Group }, listAll: PlacedSpectator[], suffix: string) => {
      const archNodes = new Map<number, THREE.Mesh>();
      gltf.scene.traverse((obj) => {
        const m = /^Spec_(\d{2})$/.exec(obj.name);
        if (m) {
          if ((obj as THREE.Mesh).isMesh) archNodes.set(Number(m[1]), obj as THREE.Mesh);
          else {
            obj.traverse((c) => {
              if ((c as THREE.Mesh).isMesh && !archNodes.has(Number(m[1]))) {
                archNodes.set(Number(m[1]), c as THREE.Mesh);
              }
            });
          }
        }
      });

      const buckets: PlacedSpectator[][] = Array.from({ length: 16 }, () => []);
      for (const p of listAll) buckets[p.archetype % 16].push(p);

      for (let i = 0; i < 16; i++) {
        const list = buckets[i];
        const srcMesh = archNodes.get(i);
        if (!srcMesh || list.length === 0) continue;

        const geo = srcMesh.geometry.clone();
        const phases = new Float32Array(list.length);
        const rowXs = new Float32Array(list.length);
        for (let k = 0; k < list.length; k++) {
          phases[k] = list[k].phase;
          rowXs[k] = list[k].seat.x;
        }
        geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
        geo.setAttribute('aRowX', new THREE.InstancedBufferAttribute(rowXs, 1));

        const hasVColor = Boolean(geo.getAttribute('color'));
        const mat = this.makeMaskedAnimatedMaterial(hasVColor);
        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        inst.name = `crowd_${suffix}_${i}`;
        inst.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        for (let k = 0; k < list.length; k++) {
          const p = list[k];
          dummy.position.set(p.seat.x, p.seat.y + 0.01, p.seat.z);
          dummy.rotation.set(0, p.rotY + Math.PI, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          inst.setMatrixAt(k, dummy.matrix);
          inst.setColorAt(k, p.color);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.frustumCulled = false;
        loadedGroup.add(inst);
      }
    };

    if (gltf0 && gltf1) {
      buildTier(gltf0, this.placed.filter((p) => p.isNear), 'lod0');
      buildTier(gltf1, this.placed.filter((p) => !p.isNear), 'lod1');
    } else if (gltf1) {
      buildTier(gltf1, this.placed, 'lod1');
    } else if (gltf0) {
      buildTier(gltf0, this.placed, 'lod0');
    }

    this.mesh.visible = false;
    this.group.add(loadedGroup);
  }

  setExcitement(target: number): void {
    this.targetExcitement = Math.max(0, Math.min(1, target));
  }

  update(dt: number, elapsedTime: number): void {
    this.excitement += (this.targetExcitement - this.excitement) * (1 - Math.exp(-dt * 3));
    this.uniforms.uTime.value = elapsedTime;
    this.uniforms.uExcite.value = this.excitement;
  }
}
