import * as THREE from 'three';

/**
 * Lightweight GPU THREE.Points emitter for subtle Mondo rubber kick-up puffs
 * behind active athletes' spikes on hard push-off ONLY (no persistent dust trails!).
 */
export class TrackParticles {
  readonly points: THREE.Points;
  private readonly count = 160;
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
      color: 0xd8a898,
      size: 0.08,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  emit(x: number, z: number, heading: number, intensity = 0.8): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.count;

    const bx = -Math.cos(heading);
    const bz = Math.sin(heading);

    this.positions[i * 3 + 0] = x + bx * 0.22 + (Math.random() - 0.5) * 0.22;
    this.positions[i * 3 + 1] = 0.03 + Math.random() * 0.04;
    this.positions[i * 3 + 2] = z + bz * 0.22 + (Math.random() - 0.5) * 0.22;

    this.velocities[i * 3 + 0] = bx * (0.4 + Math.random() * 0.7) * intensity;
    this.velocities[i * 3 + 1] = (0.28 + Math.random() * 0.55) * intensity;
    this.velocities[i * 3 + 2] = bz * (0.4 + Math.random() * 0.7) * intensity;

    this.life[i] = 0.18 + Math.random() * 0.14;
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
      this.velocities[i * 3 + 1] -= 2.8 * dt;
      this.velocities[i * 3 + 0] *= 0.92;
      this.velocities[i * 3 + 2] *= 0.92;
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
