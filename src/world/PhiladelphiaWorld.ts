import * as THREE from 'three';

/**
 * Real-world Philadelphia, PA urban & campus surroundings for Franklin Field Drone / Aerial Views:
 * - Immediate UPenn Campus: Weightman Hall (West end), The Palestra (North), Penn Museum dome (SW),
 *   academic red-brick halls, 33rd St street grid & parking structure.
 * - Urban & Geographic Landmarks: South Street & South Street Bridge with iconic illuminated pylons,
 *   I-76 Schuylkill Expressway corridor, animated reflective Schuylkill River.
 * - Center City Philadelphia Skyline: Comcast Technology Center (with lantern spire), Comcast Center,
 *   One & Two Liberty Place, FMC Tower, Cira Centre, BNY Mellon Center + 52 instanced mid-rises.
 *
 * Uses shared canvas PBR/emissive window maps and GPU instancing to keep draw calls minimal!
 */
export class PhiladelphiaWorld {
  readonly group = new THREE.Group();
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly brickMat: THREE.MeshStandardMaterial;
  private readonly windowMat: THREE.MeshStandardMaterial;
  private readonly waterUniforms = { uTime: { value: 0 }, uNight: { value: 0 } };
  private readonly glowAccents: THREE.MeshBasicMaterial[] = [];

  constructor() {
    this.group.name = 'philadelphia-world';

    const winTex = this.makeSkyscraperTexture(false);
    const winEmissive = this.makeSkyscraperTexture(true);
    const brickTex = this.makeBrickHallTexture();

    this.glassMat = new THREE.MeshStandardMaterial({
      color: 0xbcd0e4,
      map: winTex,
      emissive: new THREE.Color(0xffe0a8),
      emissiveMap: winEmissive,
      emissiveIntensity: 0.0,
      roughness: 0.24,
      metalness: 0.62,
    });

    this.windowMat = new THREE.MeshStandardMaterial({
      color: 0x9aaec4,
      map: winTex,
      emissive: new THREE.Color(0xffd288),
      emissiveMap: winEmissive,
      emissiveIntensity: 0.0,
      roughness: 0.42,
      metalness: 0.38,
    });

    this.brickMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: brickTex,
      roughness: 0.88,
      metalness: 0.02,
    });

    const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xd8d0be, roughness: 0.84, metalness: 0.02 });
    const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.72, metalness: 0.22 });
    const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.94, metalness: 0.02 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x9a9da2, roughness: 0.88 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x6f7a88, roughness: 0.38, metalness: 0.78 });

    // 1. Urban Ground Apron (replaces empty green void with realistic city/campus pavement)
    const cityGround = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.96 }));
    cityGround.rotation.x = -Math.PI / 2;
    cityGround.position.set(180, -0.09, -36);
    cityGround.receiveShadow = true;
    this.group.add(cityGround);

    // UPenn Campus grassy quad overlays west & north of Franklin Field
    const campusLawn = new THREE.Mesh(new THREE.PlaneGeometry(240, 260), new THREE.MeshStandardMaterial({ color: 0x3d6836, roughness: 0.96 }));
    campusLawn.rotation.x = -Math.PI / 2;
    campusLawn.position.set(-155, -0.07, -36);
    campusLawn.receiveShadow = true;
    this.group.add(campusLawn);

    // 2. WEIGHTMAN HALL (West End of Franklin Field: twin Gothic brick & limestone towers + monumental arch)
    const weightman = new THREE.Group();
    weightman.name = 'upenn-weightman-hall';
    weightman.position.set(-56, 0, -36.5);
    const wmCenter = new THREE.Mesh(new THREE.BoxGeometry(16, 22, 68), this.brickMat);
    wmCenter.position.y = 11;
    wmCenter.castShadow = true;
    weightman.add(wmCenter);
    const wmRoof = new THREE.Mesh(new THREE.BoxGeometry(17.5, 2.2, 70), slateRoofMat);
    wmRoof.position.y = 23.1;
    weightman.add(wmRoof);
    const wmCornice = new THREE.Mesh(new THREE.BoxGeometry(17.8, 1.4, 70.5), limestoneMat);
    wmCornice.position.y = 21.8;
    weightman.add(wmCornice);
    // Twin corner towers
    for (const tz of [-36, 36]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(14, 34, 14), this.brickMat);
      tower.position.set(2, 17, tz);
      tower.castShadow = true;
      weightman.add(tower);
      const tBand = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.8, 15.2), limestoneMat);
      tBand.position.set(2, 29, tz);
      weightman.add(tBand);
      const tCap = new THREE.Mesh(new THREE.ConeGeometry(10.5, 11, 4), slateRoofMat);
      tCap.position.set(2, 39.5, tz);
      tCap.rotation.y = Math.PI / 4;
      weightman.add(tCap);
    }
    // Monumental West-End brick arch framing view into Franklin Field
    const archTrim = new THREE.Mesh(new THREE.BoxGeometry(1.4, 14, 18), limestoneMat);
    archTrim.position.set(8.2, 7, 0);
    weightman.add(archTrim);
    const archOpening = new THREE.Mesh(new THREE.BoxGeometry(1.6, 11, 13), new THREE.MeshBasicMaterial({ color: 0x0d1015 }));
    archOpening.position.set(8.3, 5.5, 0);
    weightman.add(archOpening);
    this.group.add(weightman);

    // 3. THE PALESTRA ("Cathedral of College Basketball", directly North of Franklin Field)
    const palestra = new THREE.Group();
    palestra.name = 'upenn-palestra';
    palestra.position.set(-18, 0, -142);
    const pBody = new THREE.Mesh(new THREE.BoxGeometry(74, 21, 52), this.brickMat);
    pBody.position.y = 10.5;
    pBody.castShadow = true;
    palestra.add(pBody);
    const pTrim = new THREE.Mesh(new THREE.BoxGeometry(76, 1.3, 54), limestoneMat);
    pTrim.position.y = 21.0;
    palestra.add(pTrim);
    const pRoof = new THREE.Mesh(new THREE.BoxGeometry(66, 6.5, 44), slateRoofMat);
    pRoof.position.y = 24.5;
    palestra.add(pRoof);
    const pClerestory = new THREE.Mesh(new THREE.BoxGeometry(44, 4.2, 22), new THREE.MeshStandardMaterial({ color: 0xd8e4ee, roughness: 0.3, metalness: 0.3 }));
    pClerestory.position.y = 29.2;
    palestra.add(pClerestory);
    this.group.add(palestra);

    // 4. Immediate UPenn Academic Brick Halls, Penn Museum Dome, CHOP / Penn Med & Parking Garage
    const campusBuildings: Array<[number, number, number, number, number, THREE.Material]> = [
      // Penn Museum + Rotunda Wing (South-West)
      [-92, 62, 56, 19, 34, this.brickMat],
      // UPenn Academic Brick Halls (West & NW)
      [-142, -36, 36, 20, 62, this.brickMat],
      [-136, -120, 48, 22, 32, this.brickMat],
      [-128, 32, 42, 18, 28, this.brickMat],
      [-196, -86, 42, 26, 44, this.brickMat],
      [-190, 12, 38, 24, 38, this.brickMat],
      // 33rd Street Parking Structure (NE edge of stadium)
      [62, -148, 72, 16, 28, concreteMat],
      // Penn Medicine / CHOP Glass Pavilion (South)
      [-28, 128, 78, 42, 44, this.glassMat],
      [62, 134, 62, 34, 38, this.glassMat],
    ];
    for (const [bx, bz, w, h, d, mat] of campusBuildings) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(bx, h / 2, bz);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    // Iconic Penn Museum copper dome
    const museumDome = new THREE.Mesh(
      new THREE.SphereGeometry(12, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x4c7c6e, roughness: 0.56, metalness: 0.35 })
    );
    museumDome.position.set(-92, 19, 62);
    this.group.add(museumDome);

    // 5. Street Grid (South Street, 33rd St, Spruce St) + I-76 Expressway
    const southSt = new THREE.Mesh(new THREE.PlaneGeometry(660, 18), asphaltMat);
    southSt.rotation.x = -Math.PI / 2;
    southSt.position.set(165, -0.02, 74);
    this.group.add(southSt);

    const st33 = new THREE.Mesh(new THREE.PlaneGeometry(16, 420), asphaltMat);
    st33.rotation.x = -Math.PI / 2;
    st33.position.set(-98, -0.02, -36);
    this.group.add(st33);

    const i76 = new THREE.Mesh(new THREE.PlaneGeometry(24, 980), asphaltMat);
    i76.rotation.x = -Math.PI / 2;
    i76.position.set(196, -0.01, -40);
    this.group.add(i76);

    // 6. SCHUYLKILL RIVER (x = +218..+324, running N-S with subtle animated flow ripples!)
    const riverGeo = new THREE.PlaneGeometry(108, 1300, 1, 1);
    riverGeo.rotateX(-Math.PI / 2);
    const riverMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.waterUniforms.uTime,
        uNight: this.waterUniforms.uNight,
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
        varying vec2 vUv;
        void main() {
          float w1 = sin(vUv.y * 95.0 - uTime * 0.9 + sin(vUv.x * 16.0) * 1.4);
          float w2 = sin(vUv.y * 160.0 + uTime * 1.3 + vUv.x * 24.0);
          float sheen = (w1 * 0.5 + w2 * 0.5) * 0.045;
          vec3 dayCol = vec3(0.11, 0.24, 0.34) + vec3(0.18, 0.26, 0.32) * max(0.0, sheen);
          vec3 nightCol = vec3(0.03, 0.06, 0.12) + vec3(0.28, 0.34, 0.45) * max(0.0, sheen * 2.2);
          float bankShade = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
          vec3 col = mix(dayCol, nightCol, uNight) * (0.76 + 0.24 * bankShade);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const river = new THREE.Mesh(riverGeo, riverMat);
    river.position.set(272, -0.04, -40);
    this.group.add(river);

    // Schuylkill river retaining walls
    for (const wx of [217.5, 326.5]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.5, 1300), concreteMat);
      wall.position.set(wx, 1.6, -40);
      this.group.add(wall);
    }

    // 7. SOUTH STREET BRIDGE (with Philadelphia's iconic glowing vertical light pylons!)
    const bridge = new THREE.Group();
    bridge.name = 'south-street-bridge';
    const bDeck = new THREE.Mesh(new THREE.BoxGeometry(148, 2.4, 20), concreteMat);
    bDeck.position.set(264, 5.2, 74);
    bridge.add(bDeck);
    for (const bz of [64.2, 83.8]) {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(148, 1.6, 0.8), steelMat);
      girder.position.set(264, 6.8, bz);
      bridge.add(girder);
    }
    const pylonGlowMat = new THREE.MeshBasicMaterial({ color: 0xe6f2ff, toneMapped: false });
    this.glowAccents.push(pylonGlowMat);
    for (const px of [214, 246, 282, 314]) {
      for (const bz of [63.8, 84.2]) {
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 22, 8), steelMat);
        pylon.position.set(px, 11.5, bz);
        bridge.add(pylon);
        const strip = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 9.5, 6), pylonGlowMat);
        strip.position.set(px, 18.0, bz);
        bridge.add(strip);
      }
    }
    this.group.add(bridge);

    // 8. CENTER CITY PHILADELPHIA SKYLINE (East/Northeast across the Schuylkill River)
    this.buildSkyline(steelMat, concreteMat);
    this.group.visible = false;
  }

  private buildSkyline(steelMat: THREE.Material, concreteMat: THREE.Material): void {
    const sky = new THREE.Group();
    sky.name = 'philadelphia-skyline';

    // A) Comcast Technology Center (tallest — stepped glass + iconic glowing vertical spire lantern!)
    const ctc = new THREE.Group();
    ctc.position.set(485, 0, -145);
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(44, 155, 44), this.glassMat); c1.position.y = 77.5; ctc.add(c1);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(36, 75, 36), this.glassMat); c2.position.set(2, 192, 0); ctc.add(c2);
    const c3 = new THREE.Mesh(new THREE.BoxGeometry(28, 55, 28), this.glassMat); c3.position.set(-2, 255, 0); ctc.add(c3);
    const lanternMat = new THREE.MeshBasicMaterial({ color: 0xfff4d4, toneMapped: false });
    this.glowAccents.push(lanternMat);
    const lantern = new THREE.Mesh(new THREE.BoxGeometry(6.5, 58, 22), lanternMat);
    lantern.position.set(0, 305, 0);
    ctc.add(lantern);
    sky.add(ctc);

    // B) Comcast Center (sculpted tapered glass obelisk)
    const comcast = new THREE.Mesh(new THREE.BoxGeometry(38, 252, 46), this.glassMat);
    comcast.position.set(465, 126, -78);
    sky.add(comcast);

    // C) One Liberty Place & Two Liberty Place (iconic twin Art Deco stepped pyramid spires!)
    const buildLiberty = (lx: number, lz: number, h: number, hasSpire: boolean) => {
      const lg = new THREE.Group();
      lg.position.set(lx, 0, lz);
      const base = new THREE.Mesh(new THREE.BoxGeometry(34, h * 0.72, 34), this.glassMat); base.position.y = h * 0.36; lg.add(base);
      const mid = new THREE.Mesh(new THREE.BoxGeometry(26, h * 0.14, 26), this.glassMat); mid.position.y = h * 0.78; lg.add(mid);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(16, h * 0.18, 4), steelMat);
      crown.position.y = h * 0.94;
      crown.rotation.y = Math.PI / 4;
      lg.add(crown);
      if (hasSpire) {
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.3, 46, 6), steelMat);
        sp.position.y = h * 1.03 + 22;
        lg.add(sp);
      }
      sky.add(lg);
    };
    buildLiberty(520, -25, 240, true);
    buildLiberty(558, 38, 212, false);

    // D) FMC Tower (riverfront slanted glass tower)
    const fmc = new THREE.Mesh(new THREE.BoxGeometry(28, 188, 34), this.glassMat);
    fmc.position.set(342, 94, -52);
    sky.add(fmc);

    // E) Cira Centre (faceted silver glass tower)
    const cira = new THREE.Mesh(new THREE.CylinderGeometry(16, 22, 134, 6), this.glassMat);
    cira.position.set(348, 67, -148);
    sky.add(cira);

    // F) BNY Mellon Center + 52 GPU-instanced Center City mid-rise infill buildings (1 draw call!)
    const bny = new THREE.Mesh(new THREE.BoxGeometry(36, 198, 36), this.windowMat);
    bny.position.set(518, 99, -205);
    sky.add(bny);

    const infillGeo = new THREE.BoxGeometry(1, 1, 1);
    const count = 52;
    const infill = new THREE.InstancedMesh(infillGeo, this.windowMat, count);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const ix = 355 + ((i * 59) % 340);
      const iz = -295 + ((i * 97) % 470);
      const iw = 20 + (i % 4) * 7;
      const id = 20 + ((i * 3) % 4) * 8;
      const ih = 38 + ((i * 37) % 120);
      dummy.position.set(ix, ih / 2, iz);
      dummy.scale.set(iw, ih, id);
      dummy.rotation.y = (i % 3) * 0.08;
      dummy.updateMatrix();
      infill.setMatrixAt(i, dummy.matrix);
      col.setHex(i % 4 === 0 ? 0x8ea0b5 : i % 4 === 1 ? 0xa39f9a : i % 4 === 2 ? 0x76889e : 0xb4bcc4);
      infill.setColorAt(i, col);
    }
    infill.instanceMatrix.needsUpdate = true;
    if (infill.instanceColor) infill.instanceColor.needsUpdate = true;
    sky.add(infill);

    // Distant riverfront horizon pad so skyline sits grounded on land
    const eastLand = new THREE.Mesh(new THREE.PlaneGeometry(580, 1300), concreteMat);
    eastLand.rotation.x = -Math.PI / 2;
    eastLand.position.set(610, -0.05, -40);
    sky.add(eastLand);

    this.group.add(sky);
  }

  private makeSkyscraperTexture(emissiveOnly: boolean): THREE.CanvasTexture {
    const w = 128;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = emissiveOnly ? '#000000' : '#4a5a6c';
    ctx.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 10) {
      for (let x = 4; x < w; x += 8) {
        const lit = ((x * 31 + y * 17) % 11) < 4;
        if (emissiveOnly) {
          if (lit) {
            ctx.fillStyle = ((x + y) % 3 === 0) ? '#ffe4ad' : '#cfe2ff';
            ctx.fillRect(x, y, 5, 6);
          }
        } else {
          ctx.fillStyle = lit ? '#8ba6c4' : '#3a4a5c';
          ctx.fillRect(x, y, 5, 6);
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 4);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeBrickHallTexture(): THREE.CanvasTexture {
    const s = 128;
    const c = document.createElement('canvas');
    c.width = s;
    c.height = s;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#7e2f26';
    ctx.fillRect(0, 0, s, s);
    for (let y = 10; y < s; y += 28) {
      for (let x = 10; x < s; x += 24) {
        ctx.fillStyle = '#d4cab8';
        ctx.fillRect(x - 1, y - 1, 12, 16);
        ctx.fillStyle = '#202b38';
        ctx.fillRect(x + 1, y + 1, 8, 12);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  setNightMode(isNight: boolean): void {
    this.waterUniforms.uNight.value = isNight ? 1.0 : 0.0;
    this.glassMat.emissiveIntensity = isNight ? 0.95 : 0.0;
    this.windowMat.emissiveIntensity = isNight ? 0.85 : 0.0;
    for (const gm of this.glowAccents) {
      gm.color.setHex(isNight ? 0xe8f4ff : 0xc8d2de);
    }
  }

  update(elapsed: number): void {
    if (!this.group.visible) return;
    this.waterUniforms.uTime.value = elapsed;
  }
}
