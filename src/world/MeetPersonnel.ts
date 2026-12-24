/**
 * V3 Championship Trackside Life & Meet Equipment (`src/world/MeetPersonnel.ts`).
 * Low-draw-call instanced officials, starter with raised arm, photographers on tripods,
 * infield event shade tents, and perimeter camera crews (100% original NCFA identity!).
 * Closes the "empty arena" gap against the London 2012 visual quality benchmark.
 */
import * as THREE from 'three';
import { EventId, laneCenterZ, NUM_LANES } from '../game/data';
import { FINISH_COURSE, oneTurnStaggerCourse, OVAL_LAP, ovalPoint } from './Track';

interface PersonSpec {
  x: number;
  z: number;
  rotY: number;
  crouch?: boolean;
  shirtColor: number;
  pantsColor: number;
  skinColor: number;
  hatColor?: number;
  hasCamera?: boolean;
}

export class MeetPersonnel {
  readonly group = new THREE.Group();
  private readonly starterGroup = new THREE.Group();

  constructor() {
    this.group.name = 'ncfa-meet-personnel';

    // Trackside photographers kneeling/crouching behind low perimeter boards + finish judges
    const people: PersonSpec[] = [
      // Finish-line judges & timing staff (+Z and -Z behind tape)
      { x: 99.6, z: -3.4, rotY: 0.0, shirtColor: 0x0b2c5e, pantsColor: 0x1a1e24, skinColor: 0xc89674, hatColor: 0xf4f4f0 },
      { x: 100.8, z: -3.7, rotY: -0.2, shirtColor: 0x0b2c5e, pantsColor: 0x1a1e24, skinColor: 0x6b4430, hatColor: 0xf4f4f0 },
      { x: 102.2, z: -3.3, rotY: -0.45, shirtColor: 0xf0c218, pantsColor: 0x1c2128, skinColor: 0xe2b89b },
      { x: 98.4, z: 12.1, rotY: Math.PI, shirtColor: 0x0b2c5e, pantsColor: 0x1a1e24, skinColor: 0x8d5b3e },
      { x: 101.6, z: 12.1, rotY: Math.PI, shirtColor: 0x0b2c5e, pantsColor: 0x1a1e24, skinColor: 0xd9ab88 },

      // Photographers crouching along inside edge of home straight & east curve
      { x: 104.2, z: -3.2, rotY: -Math.PI * 0.65, crouch: true, shirtColor: 0x262d36, pantsColor: 0x14171c, skinColor: 0xdab08c, hasCamera: true },
      { x: 106.5, z: -3.0, rotY: -Math.PI * 0.72, crouch: true, shirtColor: 0x3b424c, pantsColor: 0x1a1f24, skinColor: 0x633c29, hasCamera: true },
      { x: 108.8, z: -2.8, rotY: -Math.PI * 0.78, crouch: true, shirtColor: 0x1e3a5f, pantsColor: 0x14171c, skinColor: 0xb98562, hasCamera: true },
      { x: 95.0, z: -2.9, rotY: Math.PI * 0.35, crouch: true, shirtColor: 0x2e3440, pantsColor: 0x14171c, skinColor: 0xe2ba9c, hasCamera: true },
      { x: 92.4, z: -3.2, rotY: Math.PI * 0.25, crouch: true, shirtColor: 0x5c2b29, pantsColor: 0x191d22, skinColor: 0x7b4e35, hasCamera: true },
      { x: 64.0, z: -2.8, rotY: Math.PI * 0.08, crouch: true, shirtColor: 0x1e242c, pantsColor: 0x14171c, skinColor: 0xcf9b76, hasCamera: true },
      { x: 35.0, z: -2.9, rotY: Math.PI * 0.12, crouch: true, shirtColor: 0x2f3c4f, pantsColor: 0x14171c, skinColor: 0x8d5b3e, hasCamera: true },

      // Infield field-event officials & crews
      { x: 40.0, z: -22.5, rotY: 0.4, shirtColor: 0xc2410c, pantsColor: 0x1b2026, skinColor: 0xc89674, hatColor: 0x181c22 },
      { x: 42.5, z: -24.0, rotY: 1.1, shirtColor: 0x0f5132, pantsColor: 0x1e2329, skinColor: 0x7a4e37 },
      { x: 63.0, z: -22.5, rotY: -0.6, shirtColor: 0x0b2c5e, pantsColor: 0x1b2026, skinColor: 0xdab08c, hatColor: 0xf4f4f0 },
      { x: 70.5, z: -56.5, rotY: 2.3, shirtColor: 0x0b2c5e, pantsColor: 0x1b2026, skinColor: 0x6b4430 },
      { x: 73.2, z: -57.2, rotY: 1.8, shirtColor: 0xf0c218, pantsColor: 0x1b2026, skinColor: 0xc89674 },
      { x: 86.0, z: -34.0, rotY: 2.9, shirtColor: 0x0b2c5e, pantsColor: 0x1a1e24, skinColor: 0xd9ab88, hatColor: 0x1e293b },
      { x: 88.2, z: -38.8, rotY: -2.4, shirtColor: 0x9b1322, pantsColor: 0x1a1e24, skinColor: 0x5c3624 },

      // Broadcast rail/tripod camera operators
      { x: 25.0, z: -4.4, rotY: 0.2, shirtColor: 0x151921, pantsColor: 0x111318, skinColor: 0xcf9b76, hasCamera: true },
      { x: 78.0, z: -4.4, rotY: -0.3, shirtColor: 0x151921, pantsColor: 0x111318, skinColor: 0x82553c, hasCamera: true },
    ];

    const n = people.length;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // Instanced torsos, pants/legs, heads, hats & camera bodies -> ONLY 5 draw calls for all 21 officials/photogs!
    const torsoInst = new THREE.InstancedMesh(
      new THREE.CapsuleGeometry(0.18, 0.36, 3, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.78 }),
      n
    );
    const legsInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.30, 0.62, 0.20),
      new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      n
    );
    const headInst = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.115, 10, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.60 }),
      n
    );
    const hats = people.filter((p) => p.hatColor != null);
    const hatInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.125, 0.135, 0.08, 10),
      new THREE.MeshStandardMaterial({ roughness: 0.82 }),
      Math.max(1, hats.length)
    );
    const cams = people.filter((p) => p.hasCamera);
    const camInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.18, 0.16, 0.44),
      new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.42, metalness: 0.45 }),
      Math.max(1, cams.length)
    );

    let hi = 0;
    let ci = 0;
    for (let i = 0; i < n; i++) {
      const p = people[i];
      const yBase = p.crouch ? 0.56 : 0.92;
      dummy.position.set(p.x, yBase + 0.14, p.z);
      dummy.rotation.set(p.crouch ? 0.36 : 0, p.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      torsoInst.setMatrixAt(i, dummy.matrix);
      torsoInst.setColorAt(i, col.setHex(p.shirtColor));

      dummy.position.set(p.x, p.crouch ? 0.24 : 0.44, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.set(1, p.crouch ? 0.65 : 1.0, 1);
      dummy.updateMatrix();
      legsInst.setMatrixAt(i, dummy.matrix);
      legsInst.setColorAt(i, col.setHex(p.pantsColor));

      dummy.position.set(p.x + (p.crouch ? Math.sin(p.rotY) * 0.14 : 0), yBase + (p.crouch ? 0.50 : 0.60), p.z + (p.crouch ? Math.cos(p.rotY) * 0.14 : 0));
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      headInst.setMatrixAt(i, dummy.matrix);
      headInst.setColorAt(i, col.setHex(p.skinColor));

      if (p.hatColor != null) {
        dummy.position.set(p.x + (p.crouch ? Math.sin(p.rotY) * 0.14 : 0), yBase + (p.crouch ? 0.59 : 0.69), p.z + (p.crouch ? Math.cos(p.rotY) * 0.14 : 0));
        dummy.updateMatrix();
        hatInst.setMatrixAt(hi, dummy.matrix);
        hatInst.setColorAt(hi, col.setHex(p.hatColor));
        hi++;
      }

      if (p.hasCamera) {
        dummy.position.set(
          p.x + Math.sin(p.rotY) * 0.40,
          yBase + (p.crouch ? 0.42 : 0.50),
          p.z + Math.cos(p.rotY) * 0.40
        );
        dummy.rotation.set(0, p.rotY, 0);
        dummy.updateMatrix();
        camInst.setMatrixAt(ci, dummy.matrix);
        ci++;
      }
    }

    for (const inst of [torsoInst, legsInst, headInst, hatInst, camInst]) {
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.group.add(inst);
    }

    // Dynamic Starter Official on raised platform near the active start line (London 2012 REF-002 vibe!)
    this.buildStarterOfficial();
    this.group.add(this.starterGroup);

    // Infield Official Timing & Shade Tents + Championship Perimeter NCFA Low Boards
    this.buildInfieldTents();
    this.buildPerimeterBoards();
  }

  private buildStarterOfficial(): void {
    const plat = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 0.36, 0.95),
      new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.68, metalness: 0.25 })
    );
    plat.position.y = 0.18;
    plat.castShadow = true;
    plat.receiveShadow = true;
    this.starterGroup.add(plat);

    const pants = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.80, 0.20),
      new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.85 })
    );
    pants.position.y = 0.76;
    pants.castShadow = true;
    this.starterGroup.add(pants);

    const jacket = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.19, 0.38, 4, 10),
      new THREE.MeshStandardMaterial({ color: 0x9b1322, roughness: 0.62 })
    );
    jacket.position.y = 1.38;
    jacket.castShadow = true;
    this.starterGroup.add(jacket);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xd09f7b, roughness: 0.58 })
    );
    head.position.y = 1.78;
    this.starterGroup.add(head);

    // Raised starter arm holding starter pistol
    const arm = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.44, 3, 8),
      new THREE.MeshStandardMaterial({ color: 0x9b1322, roughness: 0.62 })
    );
    arm.position.set(0.24, 1.82, 0.08);
    arm.rotation.z = -0.35;
    this.starterGroup.add(arm);

    const pistol = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.14, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x1e2228, metalness: 0.85, roughness: 0.25 })
    );
    pistol.position.set(0.33, 2.08, 0.14);
    this.starterGroup.add(pistol);
  }

  private buildInfieldTents(): void {
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.72, side: THREE.DoubleSide });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.75, roughness: 0.32 });
    const spots: Array<[number, number, number]> = [
      [33.0, -20.5, 0.0],
      [74.0, -61.5, Math.PI],
      [108.5, -24.0, -Math.PI / 2],
      [21.0, -52.0, Math.PI / 2],
    ];
    for (const [tx, tz, ry] of spots) {
      const tent = new THREE.Group();
      tent.position.set(tx, 0, tz);
      tent.rotation.y = ry;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.15, 4), canopyMat);
      roof.position.y = 2.95;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      tent.add(roof);
      for (const [lx, lz] of [[-1.65, -1.65], [1.65, -1.65], [-1.65, 1.65], [1.65, 1.65]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.45, 6), legMat);
        leg.position.set(lx, 1.22, lz);
        tent.add(leg);
      }
      this.group.add(tent);
    }
  }

  private buildPerimeterBoards(): void {
    // Original NCFA trackside low LED/sponsor boards (NOT Olympic branding!)
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0, '#091b33');
    grad.addColorStop(0.5, '#12386b');
    grad.addColorStop(1, '#091b33');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 128);
    ctx.fillStyle = '#f2c318';
    ctx.fillRect(0, 0, 1024, 8);
    ctx.fillRect(0, 120, 1024, 8);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 48px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NCFA CHAMPIONSHIPS   •   COLLEGIATE TRACK & FIELD 27   •   TIMING', 512, 66);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(4, 1);

    const boardMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.45,
      metalness: 0.1,
    });

    // Along inside infield edge of home straight & back straight (leaves track clear!)
    const homeBoard = new THREE.Mesh(new THREE.BoxGeometry(82, 0.88, 0.18), boardMat);
    homeBoard.position.set(57.8, 0.44, -1.55);
    homeBoard.receiveShadow = true;
    this.group.add(homeBoard);

    const backBoard = new THREE.Mesh(new THREE.BoxGeometry(82, 0.88, 0.18), boardMat);
    backBoard.position.set(57.8, 0.44, -71.45);
    backBoard.receiveShadow = true;
    this.group.add(backBoard);
  }

  /** Reposition Starter Official cleanly next to the active race start line! */
  setEvent(eventId: EventId): void {
    if (eventId === '100m') {
      this.starterGroup.position.set(-1.6, 0, laneCenterZ(1) - 2.3);
      this.starterGroup.rotation.y = Math.PI * 0.15;
    } else if (eventId === '400m') {
      const start400 = (((FINISH_COURSE - 400) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;
      const sp = ovalPoint(start400 + oneTurnStaggerCourse(1) - 1.5, 0.2);
      this.starterGroup.position.set(sp.x, 0, sp.z - 1.8);
      this.starterGroup.rotation.y = sp.heading + 0.2;
    } else {
      const dist = eventId === '800m' ? 800 : eventId === '5000m' ? 5000 : 1500;
      const sc = (((FINISH_COURSE - dist) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;
      const sp = ovalPoint(sc - 1.5, Math.max(1, NUM_LANES) * 0.1);
      this.starterGroup.position.set(sp.x, 0, sp.z - 1.9);
      this.starterGroup.rotation.y = sp.heading;
    }
  }
}
