import * as THREE from 'three';
import { laneCenterZ } from '../game/data';
import { RacePhase } from '../sim/RaceStateMachine';

export type CameraMode = 'broadcast' | 'chase';

export interface CameraInputs {
  phase: RacePhase;
  phaseTime: number;
  simTime: number;
  isDistance?: boolean;
  leadX: number;
  packX: number;
  packZ?: number;
  playerX: number;
  playerZ?: number;
  playerHeading?: number;
  playerLane: number;
  introX?: number;
  introZ?: number;
  introHeading?: number;
  winnerX: number;
  winnerZ?: number;
  winnerLane: number;
  introLane: number;
  distanceRemaining?: number;
}

export class CameraDirector {
  mode: CameraMode = 'broadcast';
  private readonly tgtPos = new THREE.Vector3(0, 45, 110);
  private readonly tgtLook = new THREE.Vector3(55, 0, -36);
  private readonly curLook = new THREE.Vector3(55, 0, -36);
  private tgtFov = 45;
  private initialized = false;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  toggleMode(): CameraMode {
    this.mode = this.mode === 'broadcast' ? 'chase' : 'broadcast';
    return this.mode;
  }

  snap(inputs: CameraInputs): void {
    this.computeShot(inputs);
    this.camera.position.copy(this.tgtPos);
    this.curLook.copy(this.tgtLook);
    this.camera.lookAt(this.curLook);
    this.camera.fov = this.tgtFov;
    this.camera.updateProjectionMatrix();
    this.initialized = true;
  }

  update(dt: number, inputs: CameraInputs): void {
    this.computeShot(inputs);
    if (!this.initialized) {
      this.snap(inputs);
      return;
    }

    const posAlpha = 1 - Math.exp(-dt * (inputs.phase === 'RUNNING' ? 7.5 : 4.2));
    const lookAlpha = 1 - Math.exp(-dt * 9.0);
    const fovAlpha = 1 - Math.exp(-dt * 6.0);

    this.camera.position.lerp(this.tgtPos, posAlpha);
    this.curLook.lerp(this.tgtLook, lookAlpha);
    this.camera.lookAt(this.curLook);

    if (Math.abs(this.camera.fov - this.tgtFov) > 0.02) {
      this.camera.fov += (this.tgtFov - this.camera.fov) * fovAlpha;
      this.camera.updateProjectionMatrix();
    }
  }

  private computeShot(inp: CameraInputs): void {
    const t = inp.phaseTime;
    const pZ = laneCenterZ(inp.playerLane);

    if (inp.phase === 'TITLE' || inp.phase === 'INTRO_FLYOVER') {
      const ang = t * 0.14 + 0.7;
      this.tgtPos.set(55 + Math.cos(ang) * 160, 45 + Math.sin(ang * 0.7) * 5, -36 + Math.sin(ang) * 160);
      this.tgtLook.set(55, 2, -25);
      this.tgtFov = 46;
      return;
    }

    if (inp.phase === 'ATHLETE_INTROS') {
      const ix = inp.introX ?? 0;
      const iz = inp.introZ ?? laneCenterZ(inp.introLane);
      const h = inp.introHeading ?? 0;
      const fx = Math.cos(h);
      const fz = -Math.sin(h);
      const rx = -fz;
      const rz = fx;
      this.tgtPos.set(ix + fx * 3.1 + rx * 1.4, 1.55, iz + fz * 3.1 + rz * 1.4);
      this.tgtLook.set(ix, 1.25, iz);
      this.tgtFov = 32;
      return;
    }

    if (inp.phase === 'ON_YOUR_MARKS' || inp.phase === 'SET' || inp.phase === 'FALSE_START') {
      const px = inp.playerX ?? 0;
      const pz = inp.playerZ ?? pZ;
      const h = inp.playerHeading ?? 0;
      const fx = Math.cos(h);
      const fz = -Math.sin(h);
      const rx = -fz;
      const rz = fx;
      const push = inp.phase === 'SET' ? THREE.MathUtils.clamp(t / 1.5, 0, 1) * 1.8 : 0;
      const distFwd = inp.isDistance ? 6.8 - push * 0.6 : 7.0 - push;
      this.tgtPos.set(px + fx * distFwd + rx * 1.1, inp.isDistance ? 1.25 : 0.58, pz + fz * distFwd + rz * 1.1);
      this.tgtLook.set(px, inp.isDistance ? 1.05 : 0.52, pz);
      this.tgtFov = 35;
      return;
    }

    if (inp.phase === 'PHOTO_FINISH') {
      // Unobstructed apron-edge camera right at the finish line looking across all 8 lanes
      this.tgtPos.set(100, 1.25, 12.4);
      this.tgtLook.set(100, 1.0, 4.2);
      this.tgtFov = 19;
      return;
    }

    if (inp.phase === 'RESULTS') {
      const wx = inp.winnerX;
      const wz = inp.winnerZ ?? laneCenterZ(inp.winnerLane);
      const ang = t * 0.35 + 0.4;
      this.tgtPos.set(wx + Math.cos(ang) * 5.2, 1.75, Math.min(12.2, wz + Math.sin(ang) * 5.2));
      this.tgtLook.set(wx, 1.15, wz);
      this.tgtFov = 38;
      return;
    }

    // RUNNING / FINISHING / GUN
    if (this.mode === 'chase') {
      const px = inp.playerX;
      const pz = inp.playerZ ?? pZ;
      const h = inp.playerHeading ?? 0;
      const fx = Math.cos(h);
      const fz = -Math.sin(h);
      const rx = -fz;
      const rz = fx;
      this.tgtPos.set(px - fx * 5.8 + rx * 0.9, 2.35, pz - fz * 5.8 + rz * 0.9);
      this.tgtLook.set(px + fx * 6.0, 1.15, pz + fz * 6.0);
      this.tgtFov = 48;
      return;
    }

    // Distance oval broadcast camera: smooth infield tracking camera following the pack around all 400m
    if (inp.isDistance) {
      const pkX = inp.packX;
      const pkZ = inp.packZ ?? 4.9;
      const rem = inp.distanceRemaining ?? 400;
      if (rem < 80 && pkX > 20) {
        this.tgtPos.set(100, 3.6, -8.5);
        this.tgtLook.set(pkX, 1.05, pkZ);
        this.tgtFov = 34;
        return;
      }
      // Position inside the oval toward center (57.8, -36.5) looking outward across the runners!
      const cx = 57.8;
      const cz = -36.5;
      let dx = cx - pkX;
      let dz = cz - pkZ;
      const dLen = Math.hypot(dx, dz) || 1;
      dx /= dLen;
      dz /= dLen;
      this.tgtPos.set(pkX + dx * 12.5, 2.35, pkZ + dz * 12.5);
      this.tgtLook.set(pkX, 1.05, pkZ);
      this.tgtFov = 42;
      return;
    }

    // Broadcast camera choreography — infield rail side (z < 0) gives completely unobstructed
    // views of all 8 runners + shadows with the Hayward timber-ribbed grandstand behind them!
    const lead = inp.leadX;
    const pack = inp.packX;
    const shakeX = (Math.sin(t * 7.3) + Math.sin(t * 11.7)) * 0.012;
    const shakeY = (Math.sin(t * 6.1) + Math.sin(t * 13.3)) * 0.01;

    if (inp.simTime < 2.0) {
      this.tgtPos.set(10 + shakeX, 1.65 + shakeY, -7.5);
      this.tgtLook.set(Math.max(4, pack + 2), 1.05, 4.9);
      this.tgtFov = 42;
    } else if (lead < 55) {
      // Dynamic infield rail cam tracking alongside the leader with full crowd backdrop
      this.tgtPos.set(lead - 2.5 + shakeX, 1.75 + shakeY, -6.8);
      this.tgtLook.set(lead + 3.0, 1.05, 4.9);
      this.tgtFov = 38;
    } else if (lead < 85) {
      // Head-on telephoto compression down the home straight
      const dist = Math.max(12, 170 - pack);
      const fovDeg = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(6 / dist)), 3, 22);
      this.tgtPos.set(170, 2.0, 4.9);
      this.tgtLook.set(pack, 1.1, 4.9);
      this.tgtFov = fovDeg;
    } else {
      // High unobstructed finish-line broadcast angle from infield edge
      this.tgtPos.set(100, 3.8, -8.5);
      this.tgtLook.set(100, 1.0, 4.9);
      this.tgtFov = 32;
    }
  }
}
