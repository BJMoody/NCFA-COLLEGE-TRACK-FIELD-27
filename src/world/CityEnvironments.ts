import * as THREE from 'three';

export type CityVenueId = 'hayward' | 'franklin' | 'sanford' | 'austin';

/**
 * Real-world campus, terrain, water, and skyline environments for ALL 4 NCFA venues!
 *
 * Design rules:
 *  - Photorealistic procedural curtain-wall glass facade PBR (horizontal spandrels, mullions,
 *    contiguous warm/cool office floors, mechanical penthouses — ZERO polka-dot diagonal noise!).
 *  - Multi-scale textured campus/urban ground aprons replacing flat green/grey voids.
 *  - Heavy GPU instancing & shared materials (< 25 draw calls per city).
 */
export class CityEnvironments {
  readonly group = new THREE.Group();
  private readonly venueGroups = new Map<CityVenueId, THREE.Group>();
  private readonly glassMats: THREE.MeshStandardMaterial[] = [];
  private readonly midMats: THREE.MeshStandardMaterial[] = [];
  private readonly waterUniforms = { uTime: { value: 0 }, uNight: { value: 0 } };
  private readonly glowAccents: THREE.MeshBasicMaterial[] = [];
  private readonly utTowerGlow: THREE.MeshStandardMaterial;
  private readonly frostCrownMat: THREE.MeshStandardMaterial;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private currentVenue: CityVenueId = 'hayward';

  constructor() {
    this.group.name = 'city-environments';

    const curtainA = this.makeCurtainWallTextures('blue', false);
    const curtainAEm = this.makeCurtainWallTextures('blue', true);
    const curtainB = this.makeCurtainWallTextures('slate', false);
    const curtainBEm = this.makeCurtainWallTextures('slate', true);
    const brickTex = this.makeCampusBrickTexture(false);
    const brickEm = this.makeCampusBrickTexture(true);
    const urbanGroundTex = this.makeUrbanGroundTexture();
    const parkGroundTex = this.makeParkGroundTexture();
    const roadTex = this.makeRoadTexture();

    const glassBlue = new THREE.MeshStandardMaterial({
      color: 0xc2d4e6,
      map: curtainA,
      emissive: new THREE.Color(0xffdfa8),
      emissiveMap: curtainAEm,
      emissiveIntensity: 0.0,
      roughness: 0.16,
      metalness: 0.72,
    });
    const glassSlate = new THREE.MeshStandardMaterial({
      color: 0xadb8c4,
      map: curtainB,
      emissive: new THREE.Color(0xffdca0),
      emissiveMap: curtainBEm,
      emissiveIntensity: 0.0,
      roughness: 0.22,
      metalness: 0.62,
    });
    const midOfficeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: curtainB,
      emissive: new THREE.Color(0xffd796),
      emissiveMap: curtainBEm,
      emissiveIntensity: 0.0,
      roughness: 0.34,
      metalness: 0.44,
    });
    this.glassMats.push(glassBlue, glassSlate);
    this.midMats.push(midOfficeMat);

    const brickMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: brickTex,
      emissive: new THREE.Color(0xffcb80),
      emissiveMap: brickEm,
      emissiveIntensity: 0.0,
      roughness: 0.84,
      metalness: 0.02,
    });
    this.midMats.push(brickMat);

    const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xd9d0be, roughness: 0.80, metalness: 0.02 });
    const pinkGraniteMat = new THREE.MeshStandardMaterial({ color: 0xc89a8b, roughness: 0.76, metalness: 0.04 });
    const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.68, metalness: 0.24 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x7b8896, roughness: 0.32, metalness: 0.82 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8d9196, roughness: 0.88 });
    const roadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: roadTex, roughness: 0.92, metalness: 0.02 });
    const urbanGroundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: urbanGroundTex, roughness: 0.94, metalness: 0.02 });
    const parkGroundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: parkGroundTex, roughness: 0.96, metalness: 0.0 });

    this.utTowerGlow = new THREE.MeshStandardMaterial({
      color: 0xe6ddd0,
      emissive: new THREE.Color(0xc2561a),
      emissiveIntensity: 0.0,
      roughness: 0.65,
    });
    this.frostCrownMat = new THREE.MeshStandardMaterial({
      color: 0xaad4f0,
      emissive: new THREE.Color(0x4694d4),
      emissiveIntensity: 0.0,
      roughness: 0.16,
      metalness: 0.78,
      transparent: true,
      opacity: 0.92,
    });
    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b, toneMapped: false });

    const shared = {
      glassBlue,
      glassSlate,
      midOfficeMat,
      brickMat,
      limestoneMat,
      pinkGraniteMat,
      slateRoofMat,
      steelMat,
      concreteMat,
      roadMat,
      urbanGroundMat,
      parkGroundMat,
    };

    const franklin = this.buildPhiladelphia(shared);
    const hayward = this.buildEugene(shared);
    const sanford = this.buildAthens(shared);
    const austin = this.buildAustin(shared);

    this.venueGroups.set('franklin', franklin);
    this.venueGroups.set('hayward', hayward);
    this.venueGroups.set('sanford', sanford);
    this.venueGroups.set('austin', austin);

    this.group.add(franklin, hayward, sanford, austin);
    this.setVenue('hayward');
  }

  private makeWaterMaterial(dayHex: number, nightHex: number): THREE.ShaderMaterial {
    const dayCol = new THREE.Color(dayHex);
    const nightCol = new THREE.Color(nightHex);
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.waterUniforms.uTime,
        uNight: this.waterUniforms.uNight,
        uDayCol: { value: dayCol },
        uNightCol: { value: nightCol },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uNight;
        uniform vec3 uDayCol;
        uniform vec3 uNightCol;
        varying vec2 vUv;
        void main() {
          float w1 = sin(vUv.y * 110.0 - uTime * 0.8 + sin(vUv.x * 18.0) * 1.4);
          float w2 = sin(vUv.y * 175.0 + uTime * 1.2 + vUv.x * 26.0);
          float sheen = max(0.0, w1 * 0.5 + w2 * 0.5);
          vec3 dayC = uDayCol + vec3(0.22, 0.28, 0.34) * sheen * 0.14;
          vec3 nightC = uNightCol + vec3(0.38, 0.32, 0.22) * sheen * 0.26;
          float bank = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
          vec3 col = mix(dayC, nightC, uNight) * (0.72 + 0.28 * bank);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  private addInstancedDistrict(
    parent: THREE.Group,
    mat: THREE.Material,
    specs: Array<{ x: number; z: number; w: number; h: number; d: number; rot?: number; col: number }>,
    addBeacons = true
  ): void {
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const inst = new THREE.InstancedMesh(boxGeo, mat, specs.length);
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      dummy.position.set(s.x, s.h * 0.5, s.z);
      dummy.scale.set(s.w, s.h, s.d);
      dummy.rotation.y = s.rot ?? 0;
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      c.setHex(s.col);
      inst.setColorAt(i, c);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    parent.add(inst);

    if (addBeacons) {
      const tall = specs.filter((s) => s.h >= 95);
      if (tall.length > 0) {
        const bGeo = new THREE.SphereGeometry(1.4, 6, 4);
        const bInst = new THREE.InstancedMesh(bGeo, this.beaconMat, tall.length);
        for (let i = 0; i < tall.length; i++) {
          const s = tall[i];
          dummy.position.set(s.x, s.h + 1.8, s.z);
          dummy.scale.setScalar(1);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          bInst.setMatrixAt(i, dummy.matrix);
        }
        bInst.instanceMatrix.needsUpdate = true;
        parent.add(bInst);
      }
    }
  }

  private addForestedRidge(
    parent: THREE.Group,
    cx: number,
    cz: number,
    rx: number,
    rz: number,
    peakH: number,
    colorHex: number,
    seed: number
  ): void {
    const geo = new THREE.PlaneGeometry(rx * 2, rz * 2, 36, 20);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const nx = x / rx;
      const nz = z / rz;
      const r2 = nx * nx + nz * nz;
      const env = Math.max(0, 1 - r2);
      const ridge =
        0.55 +
        0.28 * Math.sin(nx * 5.2 + seed) * Math.cos(nz * 4.4 - seed * 0.7) +
        0.17 * Math.sin(nx * 11.5 - nz * 8.2 + seed * 1.9);
      pos.setY(i, env * env * peakH * Math.max(0.1, ridge));
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.96, metalness: 0.0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, -1.0, cz);
    parent.add(mesh);
  }

  // ==================== 1. PHILADELPHIA, PA (FRANKLIN FIELD) ====================
  private buildPhiladelphia(s: Record<string, THREE.Material>): THREE.Group {
    const g = new THREE.Group();
    g.name = 'city-philadelphia';

    // Textured urban city grid apron
    const cityFloor = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), s.urbanGroundMat);
    cityFloor.rotation.x = -Math.PI / 2;
    cityFloor.position.set(180, -0.09, -36);
    cityFloor.receiveShadow = true;
    g.add(cityFloor);

    // UPenn Campus grassy quad (west of Franklin Field)
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(280, 320), s.parkGroundMat);
    quad.rotation.x = -Math.PI / 2;
    quad.position.set(-165, -0.07, -36);
    quad.receiveShadow = true;
    g.add(quad);

    // Weightman Hall (West End)
    const wm = new THREE.Group();
    wm.position.set(-56, 0, -36.5);
    const wmCore = new THREE.Mesh(new THREE.BoxGeometry(16, 22, 68), s.brickMat);
    wmCore.position.y = 11; wm.add(wmCore);
    const wmTrim = new THREE.Mesh(new THREE.BoxGeometry(17.8, 1.4, 70.5), s.limestoneMat);
    wmTrim.position.y = 22.0; wm.add(wmTrim);
    const wmRoof = new THREE.Mesh(new THREE.BoxGeometry(17.2, 2.2, 69.5), s.slateRoofMat);
    wmRoof.position.y = 23.4; wm.add(wmRoof);
    for (const tz of [-36, 36]) {
      const tw = new THREE.Mesh(new THREE.BoxGeometry(14, 34, 14), s.brickMat);
      tw.position.set(2, 17, tz); wm.add(tw);
      const tb = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.8, 15.2), s.limestoneMat);
      tb.position.set(2, 29, tz); wm.add(tb);
      const tc = new THREE.Mesh(new THREE.ConeGeometry(10.5, 11, 4), s.slateRoofMat);
      tc.position.set(2, 39.5, tz); tc.rotation.y = Math.PI / 4; wm.add(tc);
    }
    const arch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 14, 18), s.limestoneMat);
    arch.position.set(8.2, 7, 0); wm.add(arch);
    g.add(wm);

    // The Palestra (North)
    const pal = new THREE.Mesh(new THREE.BoxGeometry(74, 21, 52), s.brickMat);
    pal.position.set(-18, 10.5, -142); g.add(pal);
    const palRoof = new THREE.Mesh(new THREE.BoxGeometry(66, 6.5, 44), s.slateRoofMat);
    palRoof.position.set(-18, 24.5, -142); g.add(palRoof);

    // Penn Museum Dome (SW)
    const musDome = new THREE.Mesh(
      new THREE.SphereGeometry(12, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x4c7c6e, roughness: 0.56, metalness: 0.35 })
    );
    musDome.position.set(-92, 19, 62); g.add(musDome);

    // South St, 33rd St, I-76 roads
    const southSt = new THREE.Mesh(new THREE.PlaneGeometry(760, 18), s.roadMat);
    southSt.rotation.x = -Math.PI / 2; southSt.position.set(165, -0.02, 74); g.add(southSt);
    const st33 = new THREE.Mesh(new THREE.PlaneGeometry(16, 520), s.roadMat);
    st33.rotation.x = -Math.PI / 2; st33.position.set(-98, -0.02, -36); g.add(st33);
    const i76 = new THREE.Mesh(new THREE.PlaneGeometry(24, 1100), s.roadMat);
    i76.rotation.x = -Math.PI / 2; i76.position.set(196, -0.01, -40); g.add(i76);

    // Schuylkill River + retaining walls
    const river = new THREE.Mesh(new THREE.PlaneGeometry(112, 1500), this.makeWaterMaterial(0x1f4968, 0x0a1628));
    river.rotation.x = -Math.PI / 2; river.position.set(272, -0.04, -40); g.add(river);
    for (const wx of [215.5, 328.5]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.5, 1500), s.concreteMat);
      w.position.set(wx, 1.6, -40); g.add(w);
    }

    // South Street Bridge with glowing vertical light pylons
    const deck = new THREE.Mesh(new THREE.BoxGeometry(152, 2.4, 20), s.concreteMat);
    deck.position.set(264, 5.2, 74); g.add(deck);
    const pylonGlow = new THREE.MeshBasicMaterial({ color: 0xe6f2ff, toneMapped: false });
    this.glowAccents.push(pylonGlow);
    for (const px of [214, 246, 282, 314]) {
      for (const bz of [63.8, 84.2]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 22, 8), s.steelMat);
        pylon.position.set(px, 11.5, bz); g.add(pylon);
        const strip = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 9.5, 6), pylonGlow);
        strip.position.set(px, 18.0, bz); g.add(strip);
      }
    }

    // Hero Center City Skyscrapers
    // Comcast Technology Center (stepped supertall + glowing lantern spire)
    const ctc1 = new THREE.Mesh(new THREE.BoxGeometry(44, 155, 44), s.glassBlue); ctc1.position.set(485, 77.5, -145); g.add(ctc1);
    const ctc2 = new THREE.Mesh(new THREE.BoxGeometry(36, 75, 36), s.glassBlue); ctc2.position.set(487, 192, -145); g.add(ctc2);
    const ctc3 = new THREE.Mesh(new THREE.BoxGeometry(28, 55, 28), s.glassBlue); ctc3.position.set(483, 255, -145); g.add(ctc3);
    const lantern = new THREE.Mesh(new THREE.BoxGeometry(6.5, 58, 22), this.frostCrownMat);
    lantern.position.set(485, 305, -145); g.add(lantern);
    // Comcast Center
    const cc = new THREE.Mesh(new THREE.BoxGeometry(38, 252, 46), s.glassBlue); cc.position.set(465, 126, -78); g.add(cc);
    // One & Two Liberty Place (Art Deco pyramid spires)
    for (const [lx, lz, h, hasSpire] of [[520, -25, 240, true], [558, 38, 212, false]] as const) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(34, h * 0.72, 34), s.glassSlate); b.position.set(lx, h * 0.36, lz); g.add(b);
      const m = new THREE.Mesh(new THREE.BoxGeometry(26, h * 0.14, 26), s.glassSlate); m.position.set(lx, h * 0.78, lz); g.add(m);
      const c = new THREE.Mesh(new THREE.ConeGeometry(16, h * 0.18, 4), s.steelMat);
      c.position.set(lx, h * 0.94, lz); c.rotation.y = Math.PI / 4; g.add(c);
      if (hasSpire) {
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.3, 46, 6), s.steelMat);
        sp.position.set(lx, h * 1.03 + 22, lz); g.add(sp);
      }
    }
    // FMC & Cira Centre
    const fmc = new THREE.Mesh(new THREE.BoxGeometry(28, 188, 34), s.glassBlue); fmc.position.set(342, 94, -52); g.add(fmc);
    const cira = new THREE.Mesh(new THREE.CylinderGeometry(16, 22, 134, 6), s.glassBlue); cira.position.set(348, 67, -148); g.add(cira);

    // Instanced Center City + University City infill (2 draw calls!)
    const midSpecs: Array<{ x: number; z: number; w: number; h: number; d: number; rot?: number; col: number }> = [];
    const cols = [0x90a4b8, 0xa8a49c, 0x7c90a6, 0xb8c0c8];
    for (let i = 0; i < 66; i++) {
      const ix = 355 + ((i * 59) % 340);
      const iz = -320 + ((i * 97) % 520);
      midSpecs.push({
        x: ix, z: iz,
        w: 22 + (i % 4) * 7,
        d: 22 + ((i * 3) % 4) * 8,
        h: 42 + ((i * 37) % 128),
        rot: (i % 3) * 0.06,
        col: cols[i % cols.length],
      });
    }
    this.addInstancedDistrict(g, s.midOfficeMat, midSpecs, true);

    const campusSpecs = [
      { x: -92, z: 62, w: 56, h: 19, d: 34, col: 0xd9c2b4 },
      { x: -142, z: -36, w: 36, h: 20, d: 62, col: 0xe6d4c8 },
      { x: -136, z: -120, w: 48, h: 22, d: 32, col: 0xdccac0 },
      { x: -128, z: 32, w: 42, h: 18, d: 28, col: 0xd4c2b8 },
      { x: -196, z: -86, w: 42, h: 26, d: 44, col: 0xe2d4cc },
      { x: -190, z: 12, w: 38, h: 24, d: 38, col: 0xd8cac2 },
      { x: -28, z: 128, w: 78, h: 42, d: 44, col: 0xc2d4e6 },
      { x: 62, z: 134, w: 62, h: 34, d: 38, col: 0xb6c8dc },
    ];
    this.addInstancedDistrict(g, s.brickMat, campusSpecs, false);

    return g;
  }

  // ==================== 2. EUGENE, OR (HAYWARD FIELD) ====================
  private buildEugene(s: Record<string, THREE.Material>): THREE.Group {
    const g = new THREE.Group();
    g.name = 'city-eugene';

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), s.parkGroundMat);
    ground.rotation.x = -Math.PI / 2; ground.position.set(60, -0.09, -36); ground.receiveShadow = true; g.add(ground);

    // Franklin Blvd & Agate St avenues
    const franklinBlvd = new THREE.Mesh(new THREE.PlaneGeometry(900, 18), s.roadMat);
    franklinBlvd.rotation.x = -Math.PI / 2; franklinBlvd.position.set(60, -0.02, -165); g.add(franklinBlvd);
    const agateSt = new THREE.Mesh(new THREE.PlaneGeometry(14, 520), s.roadMat);
    agateSt.rotation.x = -Math.PI / 2; agateSt.position.set(-68, -0.02, -36); g.add(agateSt);

    // Willamette River ribbon (North/East corridor)
    const river = new THREE.Mesh(new THREE.PlaneGeometry(1400, 74), this.makeWaterMaterial(0x1b4c5e, 0x0b1824));
    river.rotation.x = -Math.PI / 2; river.position.set(160, -0.04, -275); g.add(river);

    // Layered Pacific Northwest forested hills: Spencer Butte (S), Skinner Butte (NW), Cascade foothills (E)
    this.addForestedRidge(g, 80, 420, 460, 210, 148, 0x1e3826, 1.3);
    this.addForestedRidge(g, 480, -340, 380, 280, 192, 0x223d2c, 2.7);
    this.addForestedRidge(g, -380, -340, 320, 220, 118, 0x1b3424, 4.1);
    this.addForestedRidge(g, 620, 120, 360, 380, 225, 0x264134, 5.5);

    // Immediate UO Campus Landmarks (Knight Campus, Matthew Knight Arena, historic halls)
    const mka = new THREE.Mesh(new THREE.CylinderGeometry(38, 42, 22, 16), s.concreteMat);
    mka.position.set(-148, 11, -118); g.add(mka);
    const mkaRoof = new THREE.Mesh(new THREE.CylinderGeometry(34, 40, 5, 16), s.slateRoofMat);
    mkaRoof.position.set(-148, 24.5, -118); g.add(mkaRoof);
    // Knight Campus twin glass wings spanning Franklin Blvd
    const kn1 = new THREE.Mesh(new THREE.BoxGeometry(52, 24, 24), s.glassBlue);
    kn1.position.set(110, 12, -198); g.add(kn1);
    const kn2 = new THREE.Mesh(new THREE.BoxGeometry(44, 22, 22), s.glassBlue);
    kn2.position.set(170, 11, -198); g.add(kn2);
    const knBridge = new THREE.Mesh(new THREE.BoxGeometry(46, 5.5, 6), s.glassSlate);
    knBridge.position.set(140, 16, -198); g.add(knBridge);

    // Downtown Eugene Skyline (West/Northwest across UO campus & Willamette)
    const ypt = new THREE.Mesh(new THREE.BoxGeometry(26, 112, 22), s.concreteMat);
    ypt.position.set(-340, 56, -245); g.add(ypt);
    const court = new THREE.Mesh(new THREE.CylinderGeometry(28, 30, 36, 18), s.glassBlue);
    court.position.set(-285, 18, -220); g.add(court);
    const midSpecs: Array<{ x: number; z: number; w: number; h: number; d: number; rot?: number; col: number }> = [];
    const cols = [0x8ea2b2, 0xb4b0a2, 0x768b96, 0x9fa8a0];
    for (let i = 0; i < 46; i++) {
      const ix = -480 + ((i * 61) % 300);
      const iz = -320 + ((i * 89) % 340);
      midSpecs.push({
        x: ix, z: iz,
        w: 20 + (i % 4) * 7,
        d: 18 + ((i * 3) % 4) * 7,
        h: 22 + ((i * 29) % 68),
        rot: (i % 2) * 0.08,
        col: cols[i % cols.length],
      });
    }
    this.addInstancedDistrict(g, s.midOfficeMat, midSpecs, false);

    // Historic UO brick campus halls
    const uoSpecs = [
      { x: -135, z: -32, w: 38, h: 18, d: 52, col: 0xd9b8a6 },
      { x: -145, z: 42, w: 46, h: 16, d: 34, col: 0xe0c8b8 },
      { x: 22, z: -145, w: 54, h: 15, d: 28, col: 0xd4b6a4 },
      { x: 225, z: -120, w: 44, h: 18, d: 38, col: 0xcab0a0 },
    ];
    this.addInstancedDistrict(g, s.brickMat, uoSpecs, false);
    return g;
  }

  // ==================== 3. ATHENS, GA (PEACH STATE / SANFORD) ====================
  private buildAthens(s: Record<string, THREE.Material>): THREE.Group {
    const g = new THREE.Group();
    g.name = 'city-athens';

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), s.parkGroundMat);
    ground.rotation.x = -Math.PI / 2; ground.position.set(60, -0.09, -36); ground.receiveShadow = true; g.add(ground);

    // Sanford Drive / Lumpkin St avenues
    const roadA = new THREE.Mesh(new THREE.PlaneGeometry(900, 16), s.roadMat);
    roadA.rotation.x = -Math.PI / 2; roadA.position.set(55, -0.02, -138); g.add(roadA);
    const roadB = new THREE.Mesh(new THREE.PlaneGeometry(16, 620), s.roadMat);
    roadB.rotation.x = -Math.PI / 2; roadB.position.set(-76, -0.02, -36); g.add(roadB);

    // Rolling Georgia Piedmont wooded hills
    this.addForestedRidge(g, -220, -340, 420, 240, 96, 0x264428, 3.2);
    this.addForestedRidge(g, 380, -290, 380, 260, 112, 0x223e24, 6.0);
    this.addForestedRidge(g, 180, 360, 460, 220, 88, 0x2a4a2c, 1.8);

    // Stegeman Coliseum parabolic vaulted roof
    const steg = new THREE.Mesh(new THREE.BoxGeometry(82, 24, 58), s.limestoneMat);
    steg.position.set(-142, 12, -112); g.add(steg);
    const stegArch = new THREE.Mesh(new THREE.CylinderGeometry(31, 31, 86, 18, 1, false, 0, Math.PI), s.concreteMat);
    stegArch.rotation.z = Math.PI / 2; stegArch.position.set(-142, 16, -112); g.add(stegArch);

    // Downtown Athens / Classic City Skyline (NE across campus)
    const specs: Array<{ x: number; z: number; w: number; h: number; d: number; rot?: number; col: number }> = [];
    const cols = [0xc9b49c, 0xb8a092, 0x92a0ae, 0xd4c2aa];
    for (let i = 0; i < 48; i++) {
      const ix = 280 + ((i * 53) % 280);
      const iz = -290 + ((i * 83) % 360);
      specs.push({
        x: ix, z: iz,
        w: 20 + (i % 4) * 6,
        d: 20 + ((i * 3) % 4) * 6,
        h: 24 + ((i * 31) % 72),
        rot: (i % 3) * 0.05,
        col: cols[i % cols.length],
      });
    }
    this.addInstancedDistrict(g, s.midOfficeMat, specs, false);

    // Historic Georgian Red-Brick UGA Campus buildings with crisp white porticos
    const brickSpecs = [
      { x: -120, z: 36, w: 50, h: 18, d: 30, col: 0xe6d4c8 },
      { x: 185, z: -120, w: 56, h: 20, d: 34, col: 0xdccac0 },
      { x: 205, z: 54, w: 46, h: 18, d: 32, col: 0xe2d0c4 },
      { x: -148, z: -20, w: 38, h: 22, d: 44, col: 0xd8c6bc },
    ];
    this.addInstancedDistrict(g, s.brickMat, brickSpecs, false);
    return g;
  }

  // ==================== 4. AUSTIN, TX (LONE STAR / MYERS) ====================
  private buildAustin(s: Record<string, THREE.Material>): THREE.Group {
    const g = new THREE.Group();
    g.name = 'city-austin';

    const urban = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), s.urbanGroundMat);
    urban.rotation.x = -Math.PI / 2; urban.position.set(140, -0.09, -36); urban.receiveShadow = true; g.add(urban);

    const campusLawn = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), s.parkGroundMat);
    campusLawn.rotation.x = -Math.PI / 2; campusLawn.position.set(-125, -0.07, -36); campusLawn.receiveShadow = true; g.add(campusLawn);

    // Lady Bird Lake (South/SW waterfront cutting across skyline foreground!)
    const lake = new THREE.Mesh(new THREE.PlaneGeometry(1600, 118), this.makeWaterMaterial(0x185272, 0x0a1c30));
    lake.rotation.x = -Math.PI / 2; lake.position.set(220, -0.04, 248); g.add(lake);

    // Congress Ave & MLK Blvd
    const mlk = new THREE.Mesh(new THREE.PlaneGeometry(1100, 18), s.roadMat);
    mlk.rotation.x = -Math.PI / 2; mlk.position.set(140, -0.02, 82); g.add(mlk);
    const congress = new THREE.Mesh(new THREE.PlaneGeometry(20, 920), s.roadMat);
    congress.rotation.x = -Math.PI / 2; congress.position.set(288, -0.02, 60); g.add(congress);

    // ICONIC UT AUSTIN TOWER (Limestone clocktower — prominent in frame, glows BURNT ORANGE at night!)
    const utBase = new THREE.Mesh(new THREE.BoxGeometry(62, 26, 26), s.limestoneMat);
    utBase.position.set(-120, 13, -95); g.add(utBase);
    const utShaft = new THREE.Mesh(new THREE.BoxGeometry(14, 78, 14), this.utTowerGlow);
    utShaft.position.set(-120, 52, -95); g.add(utShaft);
    const utDeck = new THREE.Mesh(new THREE.BoxGeometry(16.5, 6, 16.5), this.utTowerGlow);
    utDeck.position.set(-120, 92, -95); g.add(utDeck);
    const utTop = new THREE.Mesh(new THREE.BoxGeometry(10.5, 11, 10.5), this.utTowerGlow);
    utTop.position.set(-120, 100, -95); g.add(utTop);

    // Darrell K Royal Stadium silhouette (huge limestone horseshoe west/south)
    const dkr = new THREE.Mesh(new THREE.BoxGeometry(120, 42, 48), s.limestoneMat);
    dkr.position.set(-108, 21, 96); g.add(dkr);

    // Pink-Granite Texas State Capitol Dome (mid-ground toward downtown)
    const capBase = new THREE.Mesh(new THREE.BoxGeometry(58, 24, 34), s.pinkGraniteMat);
    capBase.position.set(288, 12, 136); g.add(capBase);
    const capDrum = new THREE.Mesh(new THREE.CylinderGeometry(11, 12, 22, 18), s.pinkGraniteMat);
    capDrum.position.set(288, 34, 136); g.add(capDrum);
    const capDome = new THREE.Mesh(
      new THREE.SphereGeometry(11.2, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      s.pinkGraniteMat
    );
    capDome.position.set(288, 44, 136); g.add(capDome);

    // DOWNTOWN AUSTIN ICONIC MODERN SKYLINE (East / Southeast across Capitol!)
    // 1. Waterline (tallest supertall stepped glass tower)
    const wl1 = new THREE.Mesh(new THREE.BoxGeometry(36, 178, 34), s.glassBlue); wl1.position.set(492, 89, -110); g.add(wl1);
    const wl2 = new THREE.Mesh(new THREE.BoxGeometry(28, 92, 28), s.glassBlue); wl2.position.set(492, 224, -110); g.add(wl2);
    const wl3 = new THREE.Mesh(new THREE.BoxGeometry(20, 34, 22), s.glassBlue); wl3.position.set(492, 286, -110); g.add(wl3);

    // 2. Sixth & Guadalupe (sculpted slender glass spire)
    const sg = new THREE.Mesh(new THREE.BoxGeometry(32, 266, 32), s.glassBlue); sg.position.set(448, 133, -42); g.add(sg);

    // 3. The Independent ("Jenga" cantilevered stacked glass boxes!)
    const jengaOffsets = [[0, 0], [4, 2], [-5, -1], [3, -3], [-4, 2]];
    for (let k = 0; k < jengaOffsets.length; k++) {
      const [ox, oz] = jengaOffsets[k];
      const box = new THREE.Mesh(new THREE.BoxGeometry(30, 40, 26), s.glassBlue);
      box.position.set(392 + ox, 20 + k * 40, -148 + oz); g.add(box);
    }

    // 4. Frost Bank Tower (multi-tiered crystalline glass crown + slender spire!)
    const fb = new THREE.Mesh(new THREE.BoxGeometry(30, 124, 30), s.glassSlate); fb.position.set(468, 62, 38); g.add(fb);
    const fbTier1 = new THREE.Mesh(new THREE.BoxGeometry(24, 16, 24), this.frostCrownMat); fbTier1.position.set(468, 132, 38); g.add(fbTier1);
    const fbTier2 = new THREE.Mesh(new THREE.BoxGeometry(16, 14, 16), this.frostCrownMat); fbTier2.position.set(468, 147, 38); fbTier2.rotation.y = Math.PI / 4; g.add(fbTier2);
    const fbSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 2.2, 22, 4), this.frostCrownMat); fbSpire.position.set(468, 165, 38); fbSpire.rotation.y = Math.PI / 4; g.add(fbSpire);

    // 5. The Austonian
    const aus = new THREE.Mesh(new THREE.BoxGeometry(28, 212, 28), s.glassSlate); aus.position.set(524, 106, 22); g.add(aus);

    // 6. 64 GPU-Instanced Austin Downtown high-rises
    const specs: Array<{ x: number; z: number; w: number; h: number; d: number; rot?: number; col: number }> = [];
    const cols = [0x88a4be, 0xa8b4c0, 0x7692aa, 0xb8bcc2];
    for (let i = 0; i < 64; i++) {
      const ix = 360 + ((i * 57) % 330);
      const iz = -290 + ((i * 93) % 490);
      specs.push({
        x: ix, z: iz,
        w: 22 + (i % 4) * 6,
        d: 22 + ((i * 3) % 4) * 7,
        h: 44 + ((i * 35) % 130),
        rot: (i % 3) * 0.05,
        col: cols[i % cols.length],
      });
    }
    this.addInstancedDistrict(g, s.midOfficeMat, specs, true);
    return g;
  }

  // ==================== PHOTOREALISTIC PROCEDURAL PBR TEXTURES ====================
  private makeCurtainWallTextures(palette: 'blue' | 'slate', emissiveOnly: boolean): THREE.CanvasTexture {
    const w = 256;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;

    if (emissiveOnly) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = palette === 'blue' ? '#3a4c5e' : '#3c434a';
      ctx.fillRect(0, 0, w, h);
    }

    // Horizontal structural spandrel slabs & contiguous realistic lit office floor bands (NO polka dots!)
    const floorH = 16;
    const cols = 16;
    const colW = w / cols;
    for (let fy = 0; fy < h; fy += floorH) {
      const floorIdx = fy / floorH;
      const isMech = floorIdx % 14 === 0 && floorIdx > 0;
      if (isMech) {
        if (!emissiveOnly) {
          ctx.fillStyle = '#252c34';
          ctx.fillRect(0, fy, w, floorH);
        }
        continue;
      }
      // Solid floor spandrel strip
      if (!emissiveOnly) {
        ctx.fillStyle = palette === 'blue' ? '#2c3a48' : '#2d333a';
        ctx.fillRect(0, fy, w, 4);
      }
      // Office lighting runs in realistic contiguous multi-bay suites!
      const suiteLit = ((floorIdx * 17 + (palette === 'blue' ? 3 : 7)) % 5) < 2;
      const warmTint = ((floorIdx * 13) % 3) === 0;
      for (let cx = 0; cx < cols; cx++) {
        const bayLit = suiteLit ? ((cx + floorIdx) % 7 !== 0) : ((cx * 11 + floorIdx * 5) % 13 === 0);
        const x = cx * colW + 1;
        if (emissiveOnly) {
          if (bayLit) {
            ctx.fillStyle = warmTint ? '#ffdea6' : '#d8e8ff';
            ctx.fillRect(x, fy + 4, colW - 2, floorH - 5);
          }
        } else {
          // Subtle sky reflection gradient across curtain-wall pane
          ctx.fillStyle = bayLit
            ? (palette === 'blue' ? '#88a8c4' : '#8d9ba8')
            : (palette === 'blue' ? '#56728e' : '#525f6c');
          ctx.fillRect(x, fy + 4, colW - 2, floorH - 5);
        }
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeCampusBrickTexture(emissiveOnly: boolean): THREE.CanvasTexture {
    const s = 256;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = emissiveOnly ? '#000000' : '#7b3228';
    ctx.fillRect(0, 0, s, s);
    if (!emissiveOnly) {
      for (let y = 0; y < s; y += 8) {
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(0, y, s, 1);
      }
    }
    for (let y = 14; y < s; y += 44) {
      for (let x = 12; x < s; x += 36) {
        const lit = ((x * 7 + y * 13) % 11) < 2;
        if (emissiveOnly) {
          if (lit) {
            ctx.fillStyle = ((x + y) % 3 === 0) ? '#b89462' : '#8a7250';
            ctx.fillRect(x + 2, y + 2, 14, 20);
          }
        } else {
          ctx.fillStyle = '#bfb6a6';
          ctx.fillRect(x - 1, y - 1, 20, 26);
          ctx.fillStyle = lit ? '#465462' : '#1b2430';
          ctx.fillRect(x + 2, y + 2, 14, 20);
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeUrbanGroundTexture(): THREE.CanvasTexture {
    const s = 512;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    // Base muted asphalt/concrete city blocks + grassy courtyards (eliminates flat untextured green!)
    ctx.fillStyle = '#383e44';
    ctx.fillRect(0, 0, s, s);
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const x = gx * 128 + 14;
        const y = gy * 128 + 14;
        const isPark = (gx + gy * 3) % 5 === 0;
        ctx.fillStyle = isPark ? '#2e4e2e' : ((gx + gy) % 2 === 0 ? '#4d5258' : '#43484e');
        ctx.fillRect(x, y, 100, 100);
        if (!isPark) {
          ctx.fillStyle = 'rgba(255,255,255,0.05)';
          ctx.fillRect(x + 8, y + 8, 38, 38);
          ctx.fillRect(x + 54, y + 54, 38, 38);
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(7, 7);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeParkGroundTexture(): THREE.CanvasTexture {
    const s = 512;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#335230';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 420; i++) {
      const x = (i * 73) % s;
      const y = (i * 137) % s;
      const r = 10 + (i % 24);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(66, 102, 54, 0.35)' : i % 3 === 1 ? 'rgba(42, 68, 38, 0.35)' : 'rgba(84, 114, 68, 0.22)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Subtle campus walkways
    ctx.strokeStyle = 'rgba(195, 190, 178, 0.22)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(0, 256); ctx.lineTo(512, 256);
    ctx.moveTo(256, 0); ctx.lineTo(256, 512);
    ctx.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeRoadTexture(): THREE.CanvasTexture {
    const s = 128;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#262a30';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#d4b448';
    ctx.fillRect(62, 0, 4, s);
    ctx.fillStyle = 'rgba(240,240,240,0.45)';
    for (let y = 8; y < s; y += 32) {
      ctx.fillRect(30, y, 2, 16);
      ctx.fillRect(96, y, 2, 16);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 20);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  setVenue(venueId: CityVenueId): void {
    this.currentVenue = venueId;
    this.venueGroups.forEach((grp, id) => {
      grp.visible = id === venueId;
    });
  }

  setNightMode(isNight: boolean): void {
    this.waterUniforms.uNight.value = isNight ? 1.0 : 0.0;
    for (const gm of this.glassMats) gm.emissiveIntensity = isNight ? 0.56 : 0.0;
    for (const mm of this.midMats) mm.emissiveIntensity = isNight ? 0.34 : 0.0;
    for (const ac of this.glowAccents) ac.color.setHex(isNight ? 0xe8f4ff : 0xc8d4e0);
    this.utTowerGlow.emissiveIntensity = isNight ? 0.95 : 0.0;
    this.frostCrownMat.emissiveIntensity = isNight ? 0.52 : 0.0;
    this.beaconMat.color.setHex(isNight ? 0xff2b2b : 0x552222);
  }

  update(elapsed: number): void {
    if (!this.venueGroups.get(this.currentVenue)?.visible) return;
    this.waterUniforms.uTime.value = elapsed;
    const pulse = Math.sin(elapsed * 2.8) > 0.25 ? 0xff2b2b : 0x440c0c;
    this.beaconMat.color.setHex(this.waterUniforms.uNight.value > 0.5 ? pulse : 0x552222);
  }
}
