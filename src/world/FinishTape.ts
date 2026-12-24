import * as THREE from 'three';
import { TRACK_WIDTH } from './Track';

interface TapeHalf {
  mesh: THREE.Mesh;
  baseVerts: Float32Array;
  posAttr: THREE.BufferAttribute;
  vel: Float32Array;
  anchorSide: -1 | 1;
}

/**
 * Physical breakaway finish-line tape stretched across lanes 1-8 at x=100.0, y=1.12m.
 * When the winner breaks the plane, the tape snaps at the winner's lane Z and both
 * halves physically flutter and whip away with velocity, wind, gravity & drag.
 */
export class FinishTape {
  readonly group = new THREE.Group();
  private intactMesh: THREE.Mesh;
  private posts: THREE.Mesh[] = [];
  private halves: TapeHalf[] = [];
  private snapped = false;
  private elapsed = 0;
  private windX = 0;

  constructor() {
    this.group.name = 'finish-tape';

    const postMat = new THREE.MeshStandardMaterial({ color: 0x262b33, metalness: 0.78, roughness: 0.35 });
    for (const z of [-0.35, TRACK_WIDTH + 0.35]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.38, 10), postMat);
      post.position.set(100.0, 0.69, z);
      post.castShadow = true;
      this.posts.push(post);
      this.group.add(post);
    }

    const tapeMat = new THREE.MeshStandardMaterial({
      color: 0xfefefe,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    const intactGeo = new THREE.PlaneGeometry(TRACK_WIDTH + 0.7, 0.085, 24, 1);
    intactGeo.rotateY(Math.PI / 2);
    this.intactMesh = new THREE.Mesh(intactGeo, tapeMat);
    this.intactMesh.position.set(100.0, 1.12, TRACK_WIDTH / 2);
    this.intactMesh.castShadow = true;
    this.group.add(this.intactMesh);
  }

  setPostsVisible(visible: boolean): void {
    for (const p of this.posts) p.visible = visible;
  }

  reset(): void {
    this.snapped = false;
    this.elapsed = 0;
    this.intactMesh.visible = true;
    for (const h of this.halves) {
      this.group.remove(h.mesh);
      h.mesh.geometry.dispose();
    }
    this.halves = [];
  }

  snap(winnerZ: number, winnerSpeed: number, windMs: number): void {
    if (this.snapped) return;
    this.snapped = true;
    this.elapsed = 0;
    this.windX = windMs;
    this.intactMesh.visible = false;

    const zMin = -0.35;
    const zMax = TRACK_WIDTH + 0.35;
    const breakZ = Math.max(zMin + 0.6, Math.min(zMax - 0.6, winnerZ));
    const mat = new THREE.MeshStandardMaterial({
      color: 0xfefefe,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });

    const makeHalf = (z0: number, z1: number, anchorSide: -1 | 1): TapeHalf => {
      const segs = 14;
      const len = Math.abs(z1 - z0);
      const geo = new THREE.PlaneGeometry(len, 0.085, segs, 1);
      geo.rotateY(Math.PI / 2);
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < posAttr.count; i++) {
        arr[i * 3 + 0] += 100.0;
        arr[i * 3 + 1] += 1.12;
        arr[i * 3 + 2] += 0.5 * (z0 + z1);
      }
      posAttr.needsUpdate = true;
      const baseVerts = new Float32Array(arr);
      const vel = new Float32Array(arr.length);
      // Initial forward kick strongest near the snapped end
      for (let i = 0; i < posAttr.count; i++) {
        const z = arr[i * 3 + 2];
        const freeFactor =
          anchorSide === -1
            ? Math.max(0, (z - zMin) / Math.max(0.1, breakZ - zMin))
            : Math.max(0, (zMax - z) / Math.max(0.1, zMax - breakZ));
        vel[i * 3 + 0] = winnerSpeed * 0.92 * freeFactor;
        vel[i * 3 + 1] = 0.6 * freeFactor;
        vel[i * 3 + 2] = -anchorSide * 0.8 * freeFactor;
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      this.group.add(mesh);
      return { mesh, baseVerts, posAttr, vel, anchorSide };
    };

    this.halves.push(makeHalf(zMin, breakZ, -1));
    this.halves.push(makeHalf(breakZ, zMax, 1));
  }

  update(dt: number, windMs: number): void {
    this.elapsed += dt;
    if (!this.snapped) {
      // Gentle pre-break wind ripple on intact tape
      const pa = this.intactMesh.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pa.array as Float32Array;
      for (let i = 0; i < pa.count; i++) {
        const z = arr[i * 3 + 2];
        const pin = Math.sin(((z + TRACK_WIDTH / 2) / TRACK_WIDTH) * Math.PI);
        arr[i * 3 + 0] = Math.sin(this.elapsed * 5.0 + z * 1.3) * 0.015 * Math.max(0.4, Math.abs(windMs)) * Math.max(0, pin);
      }
      pa.needsUpdate = true;
      return;
    }

    const zMin = -0.35;
    const zMax = TRACK_WIDTH + 0.35;
    for (const h of this.halves) {
      const arr = h.posAttr.array as Float32Array;
      const v = h.vel;
      for (let i = 0; i < h.posAttr.count; i++) {
        const o = i * 3;
        const z0 = h.baseVerts[o + 2];
        const distFromAnchor = h.anchorSide === -1 ? Math.abs(z0 - zMin) : Math.abs(zMax - z0);
        if (distFromAnchor < 0.05) continue;

        const flutter = Math.sin(this.elapsed * 14.0 + i * 0.9) * 0.9;
        v[o + 0] += (this.windX * 0.55 + flutter) * dt;
        v[o + 1] += -3.8 * dt; // gravity
        v[o + 0] *= 0.94;
        v[o + 1] *= 0.94;
        v[o + 2] *= 0.94;

        arr[o + 0] += v[o + 0] * dt;
        arr[o + 1] = Math.max(0.06, arr[o + 1] + v[o + 1] * dt);
        arr[o + 2] += v[o + 2] * dt;

        // Soft tether constraint toward base position
        const maxLen = distFromAnchor * 1.05;
        const az = h.anchorSide === -1 ? zMin : zMax;
        const dx = arr[o + 0] - 100.0;
        const dy = arr[o + 1] - 1.12;
        const dz = arr[o + 2] - az;
        const curLen = Math.hypot(dx, dy, dz);
        if (curLen > maxLen) {
          const s = maxLen / curLen;
          arr[o + 0] = 100.0 + dx * s;
          arr[o + 1] = 1.12 + dy * s;
          arr[o + 2] = az + dz * s;
        }
      }
      h.posAttr.needsUpdate = true;
    }
  }
}
