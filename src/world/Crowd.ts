import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../core/Rng';
import { SeatTransform } from './Stadium';

export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private excitement = 0.15;
  private targetExcitement = 0.15;
  private readonly uniforms = {
    uTime: { value: 0 },
    uExcite: { value: 0.15 },
  };

  constructor(
    mainSeats: SeatTransform[],
    backSeats: SeatTransform[],
    maxCount: number,
    primaryHex: string,
    secondaryHex: string
  ) {
    // Build merged low-poly spectator silhouette (torso + head + raised arms)
    const torso = new THREE.CapsuleGeometry(0.2, 0.42, 2, 6);
    torso.translate(0, 0.42, 0);

    const head = new THREE.SphereGeometry(0.11, 8, 6);
    head.translate(0, 0.86, 0);

    const armL = new THREE.CapsuleGeometry(0.05, 0.34, 1, 5);
    armL.rotateZ(0.28);
    armL.translate(-0.26, 0.62, 0);

    const armR = new THREE.CapsuleGeometry(0.05, 0.34, 1, 5);
    armR.rotateZ(-0.28);
    armR.translate(0.26, 0.62, 0);

    const merged = mergeGeometries([torso, head, armL, armR], false);
    if (!merged) {
      throw new Error('Failed to merge crowd geometries');
    }
    torso.dispose();
    head.dispose();
    armL.dispose();
    armR.dispose();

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

    const count = chosen.length;
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) phases[i] = rng.next();
    merged.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));

    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uniforms.uTime;
      shader.uniforms.uExcite = this.uniforms.uExcite;
      shader.vertexShader =
        `attribute float aPhase;\nuniform float uTime;\nuniform float uExcite;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          transformed.y += (0.06 + abs(sin(uTime * (5.0 + aPhase * 3.0) + aPhase * 31.0)) * 0.22) * uExcite;`
        );
    };

    this.mesh = new THREE.InstancedMesh(merged, mat, count);
    this.mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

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

    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const s = chosen[i];
      dummy.position.set(s.x, s.y + 0.02, s.z);
      dummy.rotation.set(0, s.rotY + rng.range(-0.18, 0.18), 0);
      const scale = rng.range(0.92, 1.08);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);

      const roll = rng.next();
      if (roll < 0.45) {
        const c = primary.clone().offsetHSL(0, 0, rng.range(-0.06, 0.06));
        this.mesh.setColorAt(i, c);
      } else if (roll < 0.6) {
        const c = secondary.clone().offsetHSL(0, 0, rng.range(-0.05, 0.05));
        this.mesh.setColorAt(i, c);
      } else {
        this.mesh.setColorAt(i, rng.pick(neutrals));
      }
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.frustumCulled = false;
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
