import * as THREE from 'three';

/**
 * Lightweight GPU THREE.Points emitter for dark Mondo rubber / dust kick-up puffs
 * behind active athletes' spikes, scaled by speed & launch acceleration.
 */
export class TrackParticles {
  readonly points: THREE.Points;
  private readonly count = 320;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly life: Float32Array;
  private cursor = 0;

  constructor() {
    this.positions = new Float32Array(this.count * 3);
    this.velocities = new Float32Array(this.count * 3);
    this.life = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      this.positions[i * 3 + 1] = -999;
      this.life[i] = 0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xc28a74,
      size: 0.14,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  emit(x: number, z: number, heading: number, intensity = 1.0): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.count;

    const bx = -Math.cos(heading);
    const bz = Math.sin(heading);

    this.positions[i * 3 + 0] = x + bx * 0.25 + (Math.random() - 0.5) * 0.28;
    this.positions[i * 3 + 1] = 0.04 + Math.random() * 0.06;
    this.positions[i * 3 + 2] = z + bz * 0.25 + (Math.random() - 0.5) * 0.28;

    this.velocities[i * 3 + 0] = bx * (0.8 + Math.random() * 1.4) * intensity + (Math.random() - 0.5) * 0.5;
    this.velocities[i * 3 + 1] = (0.45 + Math.random() * 0.95) * intensity;
    this.velocities[i * 3 + 2] = bz * (0.8 + Math.random() * 1.4) * intensity + (Math.random() - 0.5) * 0.5;

    this.life[i] = 0.32 + Math.random() * 0.28;
  }

  update(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      dirty = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.positions[i * 3 + 1] = -999;
        continue;
      }
      this.positions[i * 3 + 0] += this.velocities[i * 3 + 0] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;
      this.velocities[i * 3 + 1] -= 2.4 * dt;
      this.velocities[i * 3 + 0] *= 0.96;
      this.velocities[i * 3 + 2] *= 0.96;
    }
    if (dirty) {
      this.points.geometry.attributes.position.needsUpdate = true;
    }
  }

  reset(): void {
    for (let i = 0; i < this.count; i++) {
      this.life[i] = 0;
      this.positions[i * 3 + 1] = -999;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
