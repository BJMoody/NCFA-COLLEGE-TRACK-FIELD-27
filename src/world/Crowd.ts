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
  isMain: boolean;
  archetype: number;
}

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
  private readonly useLod1ByDefault: boolean;

  constructor(
    mainSeats: SeatTransform[],
    backSeats: SeatTransform[],
    maxCount: number,
    primaryHex: string,
    secondaryHex: string
  ) {
    this.group.name = 'ncfa-crowd';
    this.useLod1ByDefault = maxCount <= 1000;

    const rng = new Rng(9001);
    const chosen: SeatTransform[] = [];
    const mainCap = Math.min(Math.floor(maxCount * 0.72), mainSeats.length);
    const shuffledMain = rng.shuffle(mainSeats);
    for (let i = 0; i < shuffledMain.length && chosen.length < mainCap; i++) {
      if (rng.next() < 0.85) chosen.push(shuffledMain[i]);
    }
    const shuffledBack = rng.shuffle(backSeats);
    for (let i = 0; i < shuffledBack.length && chosen.length < maxCount; i++) {
      if (rng.next() < 0.55) chosen.push(shuffledBack[i]);
    }

    const primary = new THREE.Color(primaryHex);
    const secondary = new THREE.Color(secondaryHex);
    const neutrals = [
      new THREE.Color(0xd8dde5),
      new THREE.Color(0x282d35),
      new THREE.Color(0x52606d),
      new THREE.Color(0x8e2424),
      new THREE.Color(0x28548e),
      new THREE.Color(0xcaa032),
      new THREE.Color(0xe6e6e0),
    ];

    for (let i = 0; i < chosen.length; i++) {
      const s = chosen[i];
      const isMain = s.z > 0;
      const roll = rng.next();
      let color: THREE.Color;
      if (roll < 0.45) {
        color = primary.clone().offsetHSL(0, 0, rng.range(-0.06, 0.06));
      } else if (roll < 0.6) {
        color = secondary.clone().offsetHSL(0, 0, rng.range(-0.05, 0.05));
      } else {
        color = rng.pick(neutrals).clone();
      }
      // Archetypes 0..8 seated, 9..13 standing fans, 14 coach, 15 photographer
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
        isMain,
        archetype,
      });
    }

    // Immediate fallback merged silhouette (hidden automatically once GLB archetypes load)
    const torso = new THREE.CapsuleGeometry(0.2, 0.42, 2, 6);
    torso.translate(0, 0.42, 0);
    const head = new THREE.SphereGeometry(0.11, 8, 6);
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

    const fallbackMat = this.makeAnimatedMaterial(0xffffff, 0.82);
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

  private makeAnimatedMaterial(color: number | THREE.Color, roughness: number): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.0 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uExcite = this.uniforms.uExcite;
      shader.vertexShader =
        `attribute float aPhase;\nattribute float aRowX;\nuniform float uTime;\nuniform float uExcite;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float wave = max(0.0, sin(uTime * 2.2 - aRowX * 0.065));
          float cheer = abs(sin(uTime * (5.2 + aPhase * 3.1) + aPhase * 31.0));
          transformed.y += (0.04 + cheer * 0.20) * uExcite + wave * 0.16 * smoothstep(0.2, 0.85, uExcite);`
        );
    };
    return mat;
  }

  private async loadArchetypeGLBs(): Promise<void> {
    const loader = new GLTFLoader();
    const file = this.useLod1ByDefault
      ? './models/aaa/crowd/spectators_lod1.glb'
      : './models/aaa/crowd/spectators_lod0.glb';
    const gltf = await loader.loadAsync(file).catch(() => null);
    if (!gltf) return;

    // Group placed spectators by archetype (0..15)
    const buckets: PlacedSpectator[][] = Array.from({ length: 16 }, () => []);
    for (const p of this.placed) {
      buckets[p.archetype % 16].push(p);
    }

    const archNodes = new Map<number, THREE.Object3D>();
    gltf.scene.traverse((obj) => {
      const m = /^Spec_(\d{2})$/.exec(obj.name);
      if (m) archNodes.set(Number(m[1]), obj);
    });
    if (archNodes.size === 0) return;

    const dummy = new THREE.Object3D();
    const loadedGroup = new THREE.Group();
    loadedGroup.name = 'crowd-16-archetypes';

    for (let archIdx = 0; archIdx < 16; archIdx++) {
      const list = buckets[archIdx];
      const node = archNodes.get(archIdx);
      if (!node || list.length === 0) continue;

      const phases = new Float32Array(list.length);
      const rowXs = new Float32Array(list.length);
      for (let i = 0; i < list.length; i++) {
        phases[i] = list[i].phase;
        rowXs[i] = list[i].seat.x;
      }

      const subMeshes: THREE.Mesh[] = [];
      node.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) subMeshes.push(o as THREE.Mesh);
      });

      for (const sm of subMeshes) {
        const srcMat = sm.material as THREE.MeshStandardMaterial;
        const matName = (srcMat?.name || '').toLowerCase();
        const tintShirt = matName.includes('shirt');

        const geo = sm.geometry.clone();
        geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
        geo.setAttribute('aRowX', new THREE.InstancedBufferAttribute(rowXs, 1));

        const baseColor = tintShirt ? 0xffffff : (srcMat?.color ?? new THREE.Color(0x555555));
        const mat = this.makeAnimatedMaterial(baseColor, srcMat?.roughness ?? 0.8);

        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        inst.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          dummy.position.set(p.seat.x, p.seat.y + 0.01, p.seat.z);
          // glTF spectator faces +Z/-Z aligned with stadium rotY
          dummy.rotation.set(0, p.rotY + Math.PI, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          if (tintShirt) inst.setColorAt(i, p.color);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.frustumCulled = false;
        loadedGroup.add(inst);
      }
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
