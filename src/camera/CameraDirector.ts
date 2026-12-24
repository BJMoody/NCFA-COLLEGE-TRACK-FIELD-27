import * as THREE from 'three';
import { laneCenterZ, VenueId } from '../game/data';
import { RacePhase } from '../sim/RaceStateMachine';

export type CameraMode = 'broadcast' | 'chase' | 'tactical' | 'drone';

export interface CameraInputs {
  phase: RacePhase;
  phaseTime: number;
  simTime: number;
  isDistance?: boolean;
  venueId?: VenueId;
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
  /** True when player opened the 3D Athlete & Gear studio drawer on Title */
  gearPreview?: boolean;
  gearYawOffset?: number;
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
    this.mode =
      this.mode === 'broadcast'
        ? 'chase'
        : this.mode === 'chase'
          ? 'tactical'
          : this.mode === 'tactical'
            ? 'drone'
            : 'broadcast';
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

    const posAlpha = 1 - Math.exp(-dt * (inputs.phase === 'RUNNING' ? 8.2 : 4.6));
    const lookAlpha = 1 - Math.exp(-dt * 9.5);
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

    // 3D Athlete & Gear Studio Preview inside Title screen
    if (inp.phase === 'TITLE' && inp.gearPreview) {
      const px = inp.playerX ?? 0;
      const pz = inp.playerZ ?? pZ;
      const yaw = (inp.playerHeading ?? 0) + (inp.gearYawOffset ?? 0);
      const dist = 3.1;
      this.tgtPos.set(px + Math.cos(yaw) * dist, 1.32, pz - Math.sin(yaw) * dist);
      this.tgtLook.set(px, 0.98, pz);
      this.tgtFov = 36;
      return;
    }

    if (inp.phase === 'TITLE' || inp.phase === 'INTRO_FLYOVER') {
      if (inp.venueId === 'franklin') {
        const ang = Math.sin(t * 0.12) * 0.25;
        this.tgtPos.set(-132 + Math.sin(ang) * 24, 62 + Math.sin(t * 0.2) * 4, 48 + Math.cos(ang) * 26);
        this.tgtLook.set(220, 48, -36);
        this.tgtFov = 54;
        return;
      }
      if (inp.venueId === 'austin') {
        // Frames UT Austin Tower -> Lone Star Stadium -> Capitol Dome -> Downtown Austin Skyline!
        const ang = Math.sin(t * 0.10) * 0.20;
        this.tgtPos.set(-125 + Math.sin(ang) * 22, 64, 54 + Math.cos(ang) * 24);
        this.tgtLook.set(215, 52, -24);
        this.tgtFov = 54;
        return;
      }
      if (inp.venueId === 'hayward') {
        // Frames Hayward Field -> UO Knight Campus / MKA -> Downtown Eugene + forested Spencer/Cascade hills!
        const ang = Math.sin(t * 0.10) * 0.20;
        this.tgtPos.set(175 + Math.sin(ang) * 24, 58, 56 + Math.cos(ang) * 22);
        this.tgtLook.set(-155, 22, -135);
        this.tgtFov = 52;
        return;
      }
      // Sanford / Peach State Complex (Athens, GA): frames stadium + Stegeman + Classic City skyline & Piedmont hills!
      const ang = Math.sin(t * 0.10) * 0.22;
      this.tgtPos.set(-122 + Math.sin(ang) * 20, 56, 48 + Math.cos(ang) * 22);
      this.tgtLook.set(185, 24, -85);
      this.tgtFov = 52;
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
      this.tgtPos.set(ix + fx * 3.0 + rx * 1.15, 1.48, iz + fz * 3.0 + rz * 1.15);
      this.tgtLook.set(ix, 1.24, iz);
      this.tgtFov = 30;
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
      const push = inp.phase === 'SET' ? THREE.MathUtils.clamp(t / 1.4, 0, 1) * 1.15 : 0;
      // Low trackside championship lens framing lane wedge blocks, hands behind white line, and packed bowl!
      const distFwd = inp.isDistance ? 5.2 - push * 0.4 : 4.2 - push * 0.85;
      this.tgtPos.set(px + fx * distFwd + rx * 1.52, inp.isDistance ? 1.18 : 0.64, pz + fz * distFwd + rz * 1.52);
      this.tgtLook.set(px - fx * 0.35, inp.isDistance ? 1.00 : 0.48, pz - fz * 0.35);
      this.tgtFov = 33;
      return;
    }

    if (inp.phase === 'PHOTO_FINISH') {
      this.tgtPos.set(100, 1.22, 12.2);
      this.tgtLook.set(100, 0.98, 4.4);
      this.tgtFov = 19;
      return;
    }

    if (inp.phase === 'RESULTS') {
      const wx = inp.winnerX;
      const wz = inp.winnerZ ?? laneCenterZ(inp.winnerLane);
      const ang = t * 0.28 + 0.45;
      this.tgtPos.set(wx + Math.cos(ang) * 5.8, 1.75, Math.min(12.2, wz + Math.sin(ang) * 5.8));
      this.tgtLook.set(wx, 1.05, wz);
      this.tgtFov = 35;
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
      // Dynamic muscular rear-3/4 chase (REF-012 vibe: crisp shadows & clear flight phases!)
      this.tgtPos.set(px - fx * 3.85 + rx * 0.78, 1.62, pz - fz * 3.85 + rz * 0.78);
      this.tgtLook.set(px + fx * 5.2, 1.06, pz + fz * 5.2);
      this.tgtFov = 44;
      return;
    }

    if (this.mode === 'tactical') {
      const pkX = inp.packX;
      const pkZ = inp.packZ ?? 4.9;
      this.tgtPos.set(pkX - 4, 14.5, pkZ + 22);
      this.tgtLook.set(pkX + 4, 0.8, pkZ);
      this.tgtFov = 40;
      return;
    }

    if (this.mode === 'drone') {
      const sweep = Math.sin(inp.simTime * 0.14) * 22;
      if (inp.venueId === 'franklin') {
        this.tgtPos.set(-128, 64, 52 + sweep);
        this.tgtLook.set(220, 48, -36);
        this.tgtFov = 54;
      } else if (inp.venueId === 'austin') {
        this.tgtPos.set(-125, 64, 54 + sweep);
        this.tgtLook.set(215, 52, -24);
        this.tgtFov = 54;
      } else if (inp.venueId === 'hayward') {
        this.tgtPos.set(175, 58, 56 + sweep);
        this.tgtLook.set(-155, 22, -135);
        this.tgtFov = 52;
      } else {
        this.tgtPos.set(-122, 56, 48 + sweep);
        this.tgtLook.set(185, 24, -85);
        this.tgtFov = 52;
      }
      return;
    }

    // TIGHTENED DISTANCE BROADCAST: athletes dominate the frame (~38-45% height, less empty grass!)
    if (inp.isDistance) {
      const pkX = inp.packX;
      const pkZ = inp.packZ ?? 4.9;
      const rem = inp.distanceRemaining ?? 400;
      if (rem < 80 && pkX > 20) {
        this.tgtPos.set(100, 2.8, -6.5);
        this.tgtLook.set(pkX + 2.0, 1.08, pkZ);
        this.tgtFov = 28;
        return;
      }
      const cx = 57.8;
      const cz = -36.5;
      let dx = cx - pkX;
      let dz = cz - pkZ;
      const dLen = Math.hypot(dx, dz) || 1;
      dx /= dLen;
      dz /= dLen;
      // Closer 8.4m infield rail tracking + narrower 29° broadcast lens!
      this.tgtPos.set(pkX + dx * 8.4, 1.72, pkZ + dz * 8.4);
      this.tgtLook.set(pkX, 1.08, pkZ);
      this.tgtFov = 29;
      return;
    }

    // TIGHTENED SPRINT BROADCAST: dramatic low rail-cam with athletes large in frame
    const lead = inp.leadX;
    const pack = inp.packX;
    const shakeX = (Math.sin(t * 7.3) + Math.sin(t * 11.7)) * 0.008;
    const shakeY = (Math.sin(t * 6.1) + Math.sin(t * 13.3)) * 0.006;

    if (inp.simTime < 1.45) {
      // Explosive low block-clearance tracking hold (REF-010 angle!)
      this.tgtPos.set(Math.max(2.6, pack + 2.8) + shakeX, 0.76 + shakeY, -3.6);
      this.tgtLook.set(Math.max(0.8, pack + 0.6), 0.78, 4.9);
      this.tgtFov = 31;
    } else if (lead < 55) {
      this.tgtPos.set(lead - 1.5 + shakeX, 1.52 + shakeY, -5.4);
      this.tgtLook.set(lead + 2.2, 1.04, 4.9);
      this.tgtFov = 30;
    } else if (lead < 85) {
      const dist = Math.max(12, 155 - pack);
      const fovDeg = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(5 / dist)), 3, 20);
      this.tgtPos.set(155, 1.85, 4.9);
      this.tgtLook.set(pack, 1.08, 4.9);
      this.tgtFov = fovDeg;
    } else {
      this.tgtPos.set(100, 2.8, -6.5);
      this.tgtLook.set(100, 1.0, 4.9);
      this.tgtFov = 26;
    }
  }
}
