import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VenueId, VENUES } from '../game/data';
import { BACK_Z, CURVE1_CX, CURVE2_CX, CURVE_CZ, CURVE_R } from './Track';

export interface SeatTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export class Stadium {
  readonly group = new THREE.Group();
  readonly mainSeats: SeatTransform[] = [];
  readonly backSeats: SeatTransform[] = [];
  readonly curveSeats: SeatTransform[] = [];
  readonly floodBanks: THREE.Mesh[] = [];
  readonly floodHalos: THREE.Sprite[] = [];
  private readonly floodBeams: THREE.Mesh[] = [];
  private volumetricsEnabled = true;
  private isNightActive = false;
  private hasTowerGlb = false;
  private readonly nightAccents: THREE.Mesh[] = [];
  private readonly nightPointLights: THREE.PointLight[] = [];

  private readonly venueGroups = new Map<VenueId, THREE.Group>();
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly fasciaMat: THREE.MeshStandardMaterial;
  private readonly seatInst: THREE.InstancedMesh;
  private readonly seatBaseTransforms: { count: number; offsets: number[] };

  private readonly ribbonCanvas: HTMLCanvasElement;
  private readonly ribbonCtx: CanvasRenderingContext2D;
  private readonly ribbonTex: THREE.CanvasTexture;

  private readonly videoCanvas: HTMLCanvasElement;
  private readonly videoCtx: CanvasRenderingContext2D;
  private readonly videoTex: THREE.CanvasTexture;

  private readonly clockCanvas: HTMLCanvasElement;
  private readonly clockCtx: CanvasRenderingContext2D;
  private readonly clockTex: THREE.CanvasTexture;

  private readonly flashSprites: THREE.Sprite[] = [];
  private readonly poleFallbacks: THREE.Object3D[] = [];
  private readonly sbFallback: THREE.Object3D[] = [];
  private readonly pfFallback: THREE.Object3D[] = [];
  private readonly hayTowerFallback: THREE.Object3D[] = [];
  private readonly frTowerFallback: THREE.Object3D[] = [];
  private readonly ausTowerFallback: THREE.Object3D[] = [];
  private readonly gltfLoader = new GLTFLoader();
  private currentVenue: VenueId = 'hayward';

  constructor() {
    this.group.name = 'ncfa-stadium';

    const texLoader = new THREE.TextureLoader();
    const loadPbr = (name: string, repeatX = 1, repeatY = 1) => {
      const prep = (t: THREE.Texture, srgb: boolean) => {
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeatX, repeatY);
        t.anisotropy = 8;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        return t;
      };
      return {
        map: prep(texLoader.load(`./textures/aaa/stadium/${name}_albedo.png`), true),
        normalMap: prep(texLoader.load(`./textures/aaa/stadium/${name}_normal.png`), false),
        roughnessMap: prep(texLoader.load(`./textures/aaa/stadium/${name}_roughness.png`), false),
      };
    };

    const concPbr = loadPbr('concrete', 4, 2);
    const brickPbr = loadPbr('brick', 6, 3);
    const timberPbr = loadPbr('timber', 3, 2);
    const limePbr = loadPbr('limestone', 4, 2);
    const steelPbr = loadPbr('steel', 2, 2);

    this.wallMat = new THREE.MeshStandardMaterial({
      color: 0x9aa0a6,
      map: concPbr.map,
      normalMap: concPbr.normalMap,
      roughnessMap: concPbr.roughnessMap,
      roughness: 1.0,
    });
    this.fasciaMat = new THREE.MeshStandardMaterial({ color: 0x0b5d3b, roughness: 0.7 });
    const timberMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: timberPbr.map,
      normalMap: timberPbr.normalMap,
      roughnessMap: timberPbr.roughnessMap,
      roughness: 1.0,
    });
    const brickMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: brickPbr.map,
      normalMap: brickPbr.normalMap,
      roughnessMap: brickPbr.roughnessMap,
      roughness: 1.0,
    });
    const limestoneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: limePbr.map,
      normalMap: limePbr.normalMap,
      roughnessMap: limePbr.roughnessMap,
      roughness: 1.0,
    });
    const crimsonMat = new THREE.MeshStandardMaterial({ color: 0x9b1322, roughness: 0.62 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xc2561a, roughness: 0.58 });
    const roofMat = new THREE.MeshPhysicalMaterial({
      color: 0xf2f0ea,
      roughness: 0.55,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const darkRoofMat = new THREE.MeshStandardMaterial({
      color: 0x1b2029,
      roughness: 0.45,
      metalness: 0.4,
      side: THREE.DoubleSide,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e3346,
      metalness: 0.2,
      roughness: 0.1,
      transparent: true,
      opacity: 0.78,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x8b939e,
      map: steelPbr.map,
      normalMap: steelPbr.normalMap,
      roughnessMap: steelPbr.roughnessMap,
      metalness: 0.82,
      roughness: 0.85,
    });
    const whiteSteelMat = new THREE.MeshStandardMaterial({ color: 0xe8ecf2, metalness: 0.5, roughness: 0.35 });
    const bermMat = new THREE.MeshStandardMaterial({ color: 0x3a6f35, roughness: 0.98, side: THREE.DoubleSide });

    // Shared Main Grandstand Base (+Z side, x: -15..125, 28 rows starting z=13, y=0.8)
    const rows = 28;
    const rowDepth = 0.85;
    const rowRise = 0.42;
    const standStartX = -15;
    const standLen = 140;
    const startZ = 13;
    const startY = 0.8;

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0, startY);
    for (let r = 0; r < rows; r++) {
      shape.lineTo(r * rowDepth, startY + (r + 1) * rowRise);
      shape.lineTo((r + 1) * rowDepth, startY + (r + 1) * rowRise);
    }
    shape.lineTo(rows * rowDepth, 0);
    shape.closePath();

    const standGeo = new THREE.ExtrudeGeometry(shape, { depth: standLen, bevelEnabled: false });
    standGeo.rotateY(-Math.PI / 2);
    const standMesh = new THREE.Mesh(standGeo, this.wallMat);
    standMesh.position.set(standStartX + standLen, 0, startZ);
    standMesh.receiveShadow = true;
    standMesh.castShadow = true;
    this.group.add(standMesh);

    // Front wall fascia below row 1 + Animated LED Trackside Ribbon Board
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(standLen, 1.25, 0.35), this.fasciaMat);
    fascia.position.set(standStartX + standLen / 2, 0.62, startZ - 0.12);
    fascia.receiveShadow = true;
    this.group.add(fascia);

    this.ribbonCanvas = document.createElement('canvas');
    this.ribbonCanvas.width = 1024;
    this.ribbonCanvas.height = 96;
    this.ribbonCtx = this.ribbonCanvas.getContext('2d')!;
    this.ribbonTex = new THREE.CanvasTexture(this.ribbonCanvas);
    this.ribbonTex.colorSpace = THREE.SRGBColorSpace;
    this.ribbonTex.wrapS = THREE.RepeatWrapping;
    this.ribbonTex.wrapT = THREE.ClampToEdgeWrapping;
    this.ribbonTex.repeat.set(4, 1);

    const ribbon = new THREE.Mesh(
      new THREE.PlaneGeometry(standLen - 2, 0.78),
      new THREE.MeshBasicMaterial({ map: this.ribbonTex, toneMapped: false, side: THREE.DoubleSide })
    );
    ribbon.position.set(standStartX + standLen / 2, 0.68, startZ - 0.31);
    ribbon.rotation.y = Math.PI;
    this.group.add(ribbon);

    // Main stand seats (recolored dynamically when switching stadiums!)
    const seatMatrices: THREE.Matrix4[] = [];
    const seatColors: THREE.Color[] = [];
    const offsets: number[] = [];
    const dummy = new THREE.Object3D();
    const baseSeat = new THREE.Color(0x0f5a32);

    for (let r = 0; r < rows; r++) {
      const sz = startZ + r * rowDepth + rowDepth * 0.55;
      const sy = startY + (r + 1) * rowRise;
      for (let x = standStartX + 1.0; x < standStartX + standLen - 1.0; x += 0.55) {
        this.mainSeats.push({ x, y: sy, z: sz, rotY: Math.PI });
        if ((Math.round(x * 2) + r) % 2 === 0) {
          dummy.position.set(x, sy + 0.22, sz + 0.18);
          dummy.rotation.set(0, 0, 0);
          dummy.updateMatrix();
          seatMatrices.push(dummy.matrix.clone());
          const off = (Math.random() - 0.5) * 0.08;
          offsets.push(off);
          const c = baseSeat.clone();
          c.offsetHSL(0, 0, off);
          seatColors.push(c);
        }
      }
    }

    this.seatBaseTransforms = { count: seatMatrices.length, offsets };
    this.seatInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.45, 0.4, 0.08),
      new THREE.MeshStandardMaterial({ roughness: 0.65 }),
      seatMatrices.length
    );
    for (let i = 0; i < seatMatrices.length; i++) {
      this.seatInst.setMatrixAt(i, seatMatrices[i]);
      this.seatInst.setColorAt(i, seatColors[i]);
    }
    this.seatInst.instanceMatrix.needsUpdate = true;
    if (this.seatInst.instanceColor) this.seatInst.instanceColor.needsUpdate = true;
    this.seatInst.receiveShadow = true;
    this.group.add(this.seatInst);

    // Back-wall glazing panels behind top row
    const glaze = new THREE.Mesh(new THREE.PlaneGeometry(standLen, 11.5), glassMat);
    glaze.position.set(standStartX + standLen / 2, 16.5, 37.3);
    glaze.rotation.y = Math.PI;
    this.group.add(glaze);

    // Shared Back Stand (-Z side beyond z=-86, 14 rows)
    const bRows = 14;
    const bStartX = 0;
    const bLen = 115;
    const bStartZ = -86;
    const bShape = new THREE.Shape();
    bShape.moveTo(0, 0);
    bShape.lineTo(0, 0.8);
    for (let r = 0; r < bRows; r++) {
      bShape.lineTo(r * rowDepth, 0.8 + (r + 1) * rowRise);
      bShape.lineTo((r + 1) * rowDepth, 0.8 + (r + 1) * rowRise);
    }
    bShape.lineTo(bRows * rowDepth, 0);
    bShape.closePath();

    const bGeo = new THREE.ExtrudeGeometry(bShape, { depth: bLen, bevelEnabled: false });
    bGeo.rotateY(Math.PI / 2);
    const backStand = new THREE.Mesh(bGeo, this.wallMat);
    backStand.position.set(bStartX, 0, bStartZ);
    backStand.receiveShadow = true;
    this.group.add(backStand);

    const bCanopy = new THREE.Mesh(new THREE.BoxGeometry(bLen + 4, 0.45, 13), roofMat);
    bCanopy.position.set(bStartX + bLen / 2, 11.5, bStartZ - 8.5);
    bCanopy.castShadow = true;
    this.group.add(bCanopy);

    for (let r = 0; r < bRows; r++) {
      const sz = bStartZ - r * rowDepth - rowDepth * 0.55;
      const sy = 0.8 + (r + 1) * rowRise;
      for (let x = bStartX + 1.5; x < bStartX + bLen - 1.5; x += 0.8) {
        this.backSeats.push({ x, y: sy, z: sz, rotY: 0 });
      }
    }

    // V3 Continuous 360° Curved East & West Endzone Grandstands (replaces bare grass berms!)
    const endRows = 14;
    const endInnerR = CURVE_R + 15.0; // outside Lane 8 apron + camera perimeter
    const endSegs = 22;
    const endArcSpan = Math.PI * 0.72; // 130° wrapping behind both turns cleanly!
    const buildCurvedStand = (cx: number, cz: number, midAng: number) => {
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let r = 0; r < endRows; r++) {
        const r0 = endInnerR + r * rowDepth;
        const r1 = r0 + rowDepth;
        const yBot = startY + r * rowRise;
        const yTop = startY + (r + 1) * rowRise;
        const baseIdx = positions.length / 3;
        for (let s = 0; s <= endSegs; s++) {
          const u = s / endSegs;
          const ang = midAng - endArcSpan * 0.5 + u * endArcSpan;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          positions.push(cx + ca * r0, yBot, cz + sa * r0);
          uvs.push(u * 6, r * 0.3);
          positions.push(cx + ca * r0, yTop, cz + sa * r0);
          uvs.push(u * 6, r * 0.3 + 0.15);
          positions.push(cx + ca * r1, yTop, cz + sa * r1);
          uvs.push(u * 6, r * 0.3 + 0.3);
          if (s < endSegs && r % 1 === 0) {
            const seatR = r0 + rowDepth * 0.55;
            this.curveSeats.push({
              x: cx + ca * seatR,
              y: yTop,
              z: cz + sa * seatR,
              rotY: Math.atan2(-(cx + ca * seatR - cx), -(cz + sa * seatR - cz)),
            });
          }
        }
        for (let s = 0; s < endSegs; s++) {
          const i0 = baseIdx + s * 3;
          const i1 = i0 + 3;
          // Riser face
          indices.push(i0, i0 + 1, i1, i1, i0 + 1, i1 + 1);
          // Tread face
          indices.push(i0 + 1, i0 + 2, i1 + 1, i1 + 1, i0 + 2, i1 + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const standCurveMat = new THREE.MeshStandardMaterial({
        color: 0x3b4450,
        roughness: 0.88,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, standCurveMat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      // Curved perimeter back parapet wall strictly behind top row (outerR + 0.8m)
      const outerR = endInnerR + endRows * rowDepth + 0.8;
      const topH = startY + endRows * rowRise + 1.8;
      const wallGeo = new THREE.CylinderGeometry(outerR, outerR, topH, endSegs, 1, true, Math.PI / 2 - midAng - endArcSpan * 0.5, endArcSpan);
      const wall = new THREE.Mesh(wallGeo, new THREE.MeshStandardMaterial({ color: 0x162230, roughness: 0.72, side: THREE.DoubleSide }));
      wall.position.set(cx, topH * 0.5, cz);
      this.group.add(wall);
    };
    buildCurvedStand(CURVE1_CX, CURVE_CZ, 0.0); // East curve stand
    buildCurvedStand(CURVE2_CX, CURVE_CZ, Math.PI); // West curve stand
    void bermMat;

    // ================= VENUE 1: HAYWARD CLASSIC (Timber Roof + Helical Tower) =================
    const hayward = new THREE.Group();
    const ribPts = (x: number) => [
      new THREE.Vector3(x, 12.5, 37.5),
      new THREE.Vector3(x, 22 + 2 * Math.sin(x * 0.05), 30),
      new THREE.Vector3(x, 24.5, 22),
      new THREE.Vector3(x, 21.5, 13),
    ];
    for (let x = standStartX; x <= standStartX + standLen; x += 5) {
      const curve = new THREE.CatmullRomCurve3(ribPts(x));
      const rib = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.35, 8, false), timberMat);
      rib.castShadow = true;
      rib.receiveShadow = true;
      hayward.add(rib);

      const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, 13.0, 0.65), timberMat);
      col.position.set(x, 6.5, 37.5);
      col.castShadow = true;
      hayward.add(col);
    }
    const segX = 90;
    const segZ = 18;
    const mPos: number[] = [];
    const mIdx: number[] = [];
    for (let ix = 0; ix <= segX; ix++) {
      const x = standStartX + (ix / segX) * standLen;
      const curve = new THREE.CatmullRomCurve3(ribPts(x));
      for (let iz = 0; iz <= segZ; iz++) {
        const pt = curve.getPoint(iz / segZ);
        mPos.push(pt.x, pt.y + 0.35, pt.z);
      }
    }
    for (let ix = 0; ix < segX; ix++) {
      for (let iz = 0; iz < segZ; iz++) {
        const a = ix * (segZ + 1) + iz;
        const b = a + 1;
        const c = a + (segZ + 1);
        const d = c + 1;
        mIdx.push(a, c, b, b, c, d);
      }
    }
    const memGeo = new THREE.BufferGeometry();
    memGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    memGeo.setIndex(mIdx);
    memGeo.computeVertexNormals();
    const membrane = new THREE.Mesh(memGeo, roofMat);
    membrane.castShadow = true;
    membrane.receiveShadow = true;
    hayward.add(membrane);

    const hTower = new THREE.Group();
    hTower.position.set(135, 0, -100);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 7.0, 52, 24), glassMat);
    core.position.y = 26;
    core.castShadow = true;
    hTower.add(core);
    for (let k = 0; k < 16; k++) {
      const baseA = (k / 16) * Math.PI * 2;
      const finPts: THREE.Vector3[] = [];
      for (let s = 0; s <= 12; s++) {
        const t = s / 12;
        const r = 7.2 - 2.6 * t;
        const a = baseA + t * 1.1;
        finPts.push(new THREE.Vector3(Math.cos(a) * r, t * 52, Math.sin(a) * r));
      }
      const fin = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(finPts), 16, 0.28, 6, false), timberMat);
      fin.castShadow = true;
      hTower.add(fin);
    }
    const crown = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.45, 10, 32), roofMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 51.5;
    hTower.add(crown);
    const crownGlow = new THREE.Mesh(
      new THREE.TorusGeometry(5.2, 0.26, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe48a, toneMapped: false })
    );
    crownGlow.rotation.x = Math.PI / 2;
    crownGlow.position.y = 52.0;
    this.nightAccents.push(crownGlow);
    hTower.add(crownGlow);
    hayward.add(hTower);
    this.hayTowerFallback.push(hTower);
    this.venueGroups.set('hayward', hayward);
    this.group.add(hayward);

    // ================= VENUE 2: LIBERTY RELAYS BOWL (Brick Arches + Classic Infield Rail) =================
    const franklin = new THREE.Group();
    const upperWall = new THREE.Mesh(new THREE.BoxGeometry(standLen + 4, 10.5, 1.8), brickMat);
    upperWall.position.set(standStartX + standLen / 2, 18.0, 38.2);
    franklin.add(upperWall);
    const archTrim = new THREE.Mesh(new THREE.BoxGeometry(standLen + 6, 0.9, 2.5), limestoneMat);
    archTrim.position.set(standStartX + standLen / 2, 23.4, 38.2);
    franklin.add(archTrim);
    const pilPositions: number[] = [];
    for (let x = standStartX + 4; x < standStartX + standLen; x += 9) pilPositions.push(x);
    const pilInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 11.2, 2.4), brickMat, pilPositions.length);
    const winInst = new THREE.InstancedMesh(new THREE.BoxGeometry(5.2, 5.4, 0.2), glassMat, pilPositions.length);
    const fDummy = new THREE.Object3D();
    for (let i = 0; i < pilPositions.length; i++) {
      const px = pilPositions[i];
      fDummy.position.set(px, 18.0, 37.6);
      fDummy.rotation.set(0, 0, 0);
      fDummy.updateMatrix();
      pilInst.setMatrixAt(i, fDummy.matrix);
      fDummy.position.set(px + 4.5, 17.6, 37.2);
      fDummy.updateMatrix();
      winInst.setMatrixAt(i, fDummy.matrix);
    }
    pilInst.instanceMatrix.needsUpdate = true;
    winInst.instanceMatrix.needsUpdate = true;
    franklin.add(pilInst, winInst);
    // Iconic Franklin Field DOUBLE INNER RAIL setup (Penn Relays signature!)
    const railBlueMat = new THREE.MeshStandardMaterial({ color: 0x011f5b, roughness: 0.42, metalness: 0.45 });
    const railSteelMat = new THREE.MeshStandardMaterial({ color: 0xe6eaf0, roughness: 0.28, metalness: 0.80 });
    const makeOvalCurve = (inset: number, y: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 18; i++) pts.push(new THREE.Vector3(CURVE2_CX + (CURVE1_CX - CURVE2_CX) * (i / 18), y, -inset));
      for (let i = 1; i <= 32; i++) {
        const a = Math.PI / 2 - (Math.PI * i) / 32;
        pts.push(new THREE.Vector3(CURVE1_CX + Math.cos(a) * (CURVE_R - inset), y, CURVE_CZ + Math.sin(a) * (CURVE_R - inset)));
      }
      for (let i = 1; i <= 18; i++) pts.push(new THREE.Vector3(CURVE1_CX - (CURVE1_CX - CURVE2_CX) * (i / 18), y, BACK_Z + inset));
      for (let i = 1; i <= 32; i++) {
        const a = -Math.PI / 2 - (Math.PI * i) / 32;
        pts.push(new THREE.Vector3(CURVE2_CX + Math.cos(a) * (CURVE_R - inset), y, CURVE_CZ + Math.sin(a) * (CURVE_R - inset)));
      }
      return new THREE.CatmullRomCurve3(pts, true);
    };
    // Rail 1: Inner oval curb safety rail (r = CURVE_R - 0.65m)
    const rCurve1 = makeOvalCurve(0.65, 0.92);
    franklin.add(new THREE.Mesh(new THREE.TubeGeometry(rCurve1, 180, 0.042, 6, true), railSteelMat));
    // Rail 2: Franklin Field's signature EXTRA inner rail divider (double horizontal bars at r = CURVE_R - 2.10m!)
    const rCurve2Top = makeOvalCurve(2.10, 0.88);
    const rCurve2Mid = makeOvalCurve(2.10, 0.46);
    franklin.add(new THREE.Mesh(new THREE.TubeGeometry(rCurve2Top, 180, 0.036, 6, true), railSteelMat));
    franklin.add(new THREE.Mesh(new THREE.TubeGeometry(rCurve2Mid, 180, 0.026, 6, true), railSteelMat));

    // GPU-Instanced Penn-blue stanchions for BOTH rails (2 draw calls total!)
    const postGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.94, 6);
    const stanchionCount = 72;
    const pInst1 = new THREE.InstancedMesh(postGeo, railBlueMat, stanchionCount);
    const pInst2 = new THREE.InstancedMesh(postGeo, railBlueMat, stanchionCount);
    const sDummy = new THREE.Object3D();
    for (let i = 0; i < stanchionCount; i++) {
      const p1 = rCurve1.getPoint(i / stanchionCount);
      sDummy.position.set(p1.x, 0.47, p1.z);
      sDummy.updateMatrix();
      pInst1.setMatrixAt(i, sDummy.matrix);
      const p2 = rCurve2Top.getPoint(i / stanchionCount);
      sDummy.position.set(p2.x, 0.45, p2.z);
      sDummy.updateMatrix();
      pInst2.setMatrixAt(i, sDummy.matrix);
    }
    pInst1.instanceMatrix.needsUpdate = true;
    pInst2.instanceMatrix.needsUpdate = true;
    franklin.add(pInst1);
    franklin.add(pInst2);

    // Double-decker cantilevered upper tier (South & North) + dark concrete roof cap + East red-brick horseshoe bowl!
    const fUpperDeckS = new THREE.Mesh(new THREE.BoxGeometry(standLen + 4, 8.2, 16), brickMat);
    fUpperDeckS.position.set(standStartX + standLen / 2, 19.5, 34.5);
    franklin.add(fUpperDeckS);
    const fUpperRoofCap = new THREE.Mesh(new THREE.BoxGeometry(standLen + 4.8, 0.7, 16.8), new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.88 }));
    fUpperRoofCap.position.set(standStartX + standLen / 2, 23.9, 34.5);
    franklin.add(fUpperRoofCap);
    const fUpperFascia = new THREE.Mesh(new THREE.BoxGeometry(standLen + 4.4, 1.35, 0.6), new THREE.MeshStandardMaterial({ color: 0x011f5b, roughness: 0.6 }));
    fUpperFascia.position.set(standStartX + standLen / 2, 15.6, 26.2);
    franklin.add(fUpperFascia);

    // Curved East Horseshoe Red-Brick Colonnade around Turn 1 (GPU-instanced: 2 draw calls!)
    const horseSegs = 22;
    const hBrickInst = new THREE.InstancedMesh(new THREE.BoxGeometry(10.5, 19.0, 2.2), brickMat, horseSegs + 1);
    const hCorniceInst = new THREE.InstancedMesh(new THREE.BoxGeometry(10.8, 1.0, 2.8), limestoneMat, horseSegs + 1);
    const hDummy = new THREE.Object3D();
    for (let i = 0; i <= horseSegs; i++) {
      const a = Math.PI / 2 - (Math.PI * i) / horseSegs;
      const hx = CURVE1_CX + Math.cos(a) * (CURVE_R + 17.5);
      const hz = CURVE_CZ + Math.sin(a) * (CURVE_R + 17.5);
      hDummy.position.set(hx, 9.5, hz);
      hDummy.rotation.set(0, -a + Math.PI / 2, 0);
      hDummy.updateMatrix();
      hBrickInst.setMatrixAt(i, hDummy.matrix);
      hDummy.position.set(hx, 19.3, hz);
      hDummy.updateMatrix();
      hCorniceInst.setMatrixAt(i, hDummy.matrix);
    }
    hBrickInst.instanceMatrix.needsUpdate = true;
    hCorniceInst.instanceMatrix.needsUpdate = true;
    franklin.add(hBrickInst, hCorniceInst);
    // Historic brick clock tower
    const fTower = new THREE.Group();
    fTower.position.set(135, 0, -100);
    const fBody = new THREE.Mesh(new THREE.BoxGeometry(10, 44, 10), brickMat);
    fBody.position.y = 22;
    fTower.add(fBody);
    const fCap = new THREE.Mesh(new THREE.ConeGeometry(8.2, 12, 4), darkRoofMat);
    fCap.position.y = 50;
    fCap.rotation.y = Math.PI / 4;
    fTower.add(fCap);
    franklin.add(fTower);
    this.frTowerFallback.push(fTower);
    this.venueGroups.set('franklin', franklin);
    this.group.add(franklin);

    // ================= VENUE 3: PEACH STATE COMPLEX (Crimson/Black Steel Trusses) =================
    const sanford = new THREE.Group();
    const sDeck = new THREE.Mesh(new THREE.BoxGeometry(standLen + 4, 1.4, 24), darkRoofMat);
    sDeck.position.set(standStartX + standLen / 2, 22.8, 26.5);
    sDeck.castShadow = true;
    sanford.add(sDeck);
    const sBand = new THREE.Mesh(new THREE.BoxGeometry(standLen + 4.4, 1.2, 0.6), crimsonMat);
    sBand.position.set(standStartX + standLen / 2, 22.8, 14.3);
    sanford.add(sBand);
    for (let x = standStartX + 2; x <= standStartX + standLen; x += 10) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.9, 23, 1.1), steelMat);
      col.position.set(x, 11.5, 37.8);
      sanford.add(col);
      const truss = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.85, 24), crimsonMat);
      truss.position.set(x, 22.0, 26.5);
      sanford.add(truss);
    }
    for (const tz of [-56, -17]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(3.2, 34, 3.2), crimsonMat);
      col.position.set(150.5, 17, tz);
      sanford.add(col);
    }
    this.venueGroups.set('sanford', sanford);
    this.group.add(sanford);

    // ================= VENUE 4: LONE STAR STADIUM (Blue Track + Limestone & Burnt Orange) =================
    const austin = new THREE.Group();
    const aRoof = new THREE.Mesh(new THREE.BoxGeometry(standLen + 6, 0.9, 25), whiteSteelMat);
    aRoof.position.set(standStartX + standLen / 2, 23.6, 26);
    aRoof.castShadow = true;
    austin.add(aRoof);
    const aTrim = new THREE.Mesh(new THREE.BoxGeometry(standLen + 6.4, 1.0, 0.7), orangeMat);
    aTrim.position.set(standStartX + standLen / 2, 23.6, 13.3);
    austin.add(aTrim);
    for (let x = standStartX + 2; x <= standStartX + standLen; x += 8) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.1, 23.5, 1.4), limestoneMat);
      col.position.set(x, 11.75, 37.9);
      austin.add(col);
    }
    const aTower = new THREE.Group();
    aTower.position.set(135, 0, -100);
    const aBase = new THREE.Mesh(new THREE.BoxGeometry(8.5, 48, 8.5), limestoneMat);
    aBase.position.y = 24;
    aTower.add(aBase);
    const aTop = new THREE.Mesh(new THREE.BoxGeometry(7.2, 8, 7.2), orangeMat);
    aTop.position.y = 50;
    aTower.add(aTop);
    austin.add(aTower);
    this.ausTowerFallback.push(aTower);
    this.venueGroups.set('austin', austin);
    this.group.add(austin);

    // ================= 6 DRAMATIC FLOODLIGHT TOWERS + VOLUMETRIC BEAMS =================
    const haloTex = this.makeHaloTexture();
    const beamTex = this.makeBeamTexture();
    const bankMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const lightCorners: [number, number][] = [
      [-25, 30],
      [55, 38],
      [140, 30],
      [-25, -105],
      [55, -110],
      [140, -105],
    ];
    for (const [lx, lz] of lightCorners) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.78, 38, 10), steelMat);
      pole.position.set(lx, 19, lz);
      pole.castShadow = true;
      this.poleFallbacks.push(pole);
      this.group.add(pole);

      const bank = new THREE.Mesh(new THREE.BoxGeometry(9.5, 3.4, 0.85), bankMat.clone());
      bank.position.set(lx, 38.5, lz);
      bank.lookAt(55, 0, -25);
      this.floodBanks.push(bank);
      this.group.add(bank);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: haloTex,
          color: 0xe6f0ff,
          transparent: true,
          opacity: 0.52,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );
      halo.position.set(lx, 38.5, lz);
      halo.scale.set(26, 26, 1);
      halo.visible = false;
      this.floodHalos.push(halo);
      this.group.add(halo);

      // Volumetric downward floodlight beam cone (visible at night!)
      const target = new THREE.Vector3(
        THREE.MathUtils.clamp(lx * 0.55 + 25, 10, 105),
        0,
        lz > -36 ? -12 : -58
      );
      const beamOrigin = new THREE.Vector3(lx, 38.5, lz);
      const beamVec = target.clone().sub(beamOrigin);
      const beamLen = beamVec.length();
      const beamGeo = new THREE.CylinderGeometry(2.4, 24, beamLen, 24, 1, true);
      // V3 Soft Fresnel edge-faded volumetric shaft shader (ZERO hard vertical cylinder edges!)
      const beamMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        uniforms: {
          uColor: { value: new THREE.Color(0xdceaff) },
          uOpacity: { value: 0.048 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewPos = -mv.xyz;
            vNormalV = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vNormalV;
          varying vec3 vViewPos;
          void main() {
            float fresnel = pow(max(0.0, abs(dot(normalize(vNormalV), normalize(vViewPos)))), 3.4);
            float vFade = smoothstep(0.0, 0.58, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
            float alpha = fresnel * vFade * uOpacity;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      });
      void beamTex;
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.copy(beamOrigin).addScaledVector(beamVec, 0.5);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), beamVec.clone().normalize());
      beam.visible = false;
      this.floodBeams.push(beam);
      this.group.add(beam);
    }

    // Glowing architectural under-roof & press-box light strips (night mode)
    const stripMat = new THREE.MeshBasicMaterial({ color: 0xfff0cc, toneMapped: false });
    const mainStrip = new THREE.Mesh(new THREE.BoxGeometry(standLen - 2, 0.35, 0.45), stripMat);
    mainStrip.position.set(standStartX + standLen / 2, 20.6, 14.2);
    this.nightAccents.push(mainStrip);
    this.group.add(mainStrip);

    const pressStrip = new THREE.Mesh(new THREE.BoxGeometry(standLen - 8, 1.4, 0.25), new THREE.MeshBasicMaterial({ color: 0xffe4ad, toneMapped: false }));
    pressStrip.position.set(standStartX + standLen / 2, 16.5, 36.8);
    this.nightAccents.push(pressStrip);
    this.group.add(pressStrip);

    const backStrip = new THREE.Mesh(new THREE.BoxGeometry(bLen, 0.32, 0.4), stripMat);
    backStrip.position.set(bStartX + bLen / 2, 11.2, bStartZ - 2.3);
    this.nightAccents.push(backStrip);
    this.group.add(backStrip);

    // 4 real night-time PointLight pools lighting the track, athletes, and roof undersides
    const poolCoords: [number, number, number][] = [
      [10, 18, 4],
      [55, 18, 4],
      [100, 18, 4],
      [55, 18, -73],
    ];
    for (const [px, py, pz] of poolCoords) {
      const pl = new THREE.PointLight(0xeef4ff, 0, 95, 1.45);
      pl.position.set(px, py, pz);
      this.nightPointLights.push(pl);
      this.group.add(pl);
    }

    // Live Video Board at (150, 14, -36.5) facing -X (26x12m)
    this.videoCanvas = document.createElement('canvas');
    this.videoCanvas.width = 1024;
    this.videoCanvas.height = 512;
    this.videoCtx = this.videoCanvas.getContext('2d')!;
    this.videoTex = new THREE.CanvasTexture(this.videoCanvas);
    this.videoTex.colorSpace = THREE.SRGBColorSpace;

    const vbFrame = new THREE.Mesh(new THREE.BoxGeometry(1.4, 13.5, 27.6), steelMat);
    vbFrame.position.set(150.7, 14, -36.5);
    this.sbFallback.push(vbFrame);
    this.group.add(vbFrame);
    const vbScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 12),
      new THREE.MeshBasicMaterial({ map: this.videoTex, toneMapped: false })
    );
    vbScreen.position.set(149.95, 14, -36.5);
    vbScreen.rotation.y = -Math.PI / 2;
    this.group.add(vbScreen);
    for (const dz of [-9, 9]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8, 1.2), steelMat);
      leg.position.set(150.7, 4, -36.5 + dz);
      this.sbFallback.push(leg);
      this.group.add(leg);
    }

    // Finish-line Digital Clock at (103, 1.8, -2.5) facing +Z
    this.clockCanvas = document.createElement('canvas');
    this.clockCanvas.width = 512;
    this.clockCanvas.height = 192;
    this.clockCtx = this.clockCanvas.getContext('2d')!;
    this.clockTex = new THREE.CanvasTexture(this.clockCanvas);
    this.clockTex.colorSpace = THREE.SRGBColorSpace;
    const cBody = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.15, 0.45), steelMat);
    cBody.position.set(103, 1.8, -2.5);
    this.group.add(cBody);
    const cLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 8), steelMat);
    cLeg.position.set(103, 0.75, -2.5);
    this.group.add(cLeg);
    const cFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.96),
      new THREE.MeshBasicMaterial({ map: this.clockTex, toneMapped: false })
    );
    cFace.position.set(103, 1.8, -2.26);
    this.group.add(cFace);

    // Photo-Finish Camera Stand at (100, 0, 13.5) + Trackside Photographer Flash Sprites
    const pfStand = new THREE.Group();
    pfStand.position.set(100, 0, 13.5);
    const pfPost = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.2, 0.6), steelMat);
    pfPost.position.y = 1.6;
    pfStand.add(pfPost);
    const pfCam = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.9), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.4, metalness: 0.5 }));
    pfCam.position.set(0, 3.4, -0.1);
    pfStand.add(pfCam);
    this.pfFallback.push(pfStand);
    this.group.add(pfStand);

    const flashSpots: [number, number, number][] = [
      [96, 1.15, -2.0],
      [98.5, 1.2, -2.3],
      [101.2, 1.18, -2.0],
      [103.5, 1.12, -1.8],
      [97, 2.1, 13.2],
      [100.5, 2.2, 13.2],
      [103, 2.0, 13.2],
    ];
    for (const [fx, fy, fz] of flashSpots) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: haloTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        })
      );
      sp.position.set(fx, fy, fz);
      sp.scale.set(2.4, 2.4, 1);
      this.flashSprites.push(sp);
      this.group.add(sp);
    }

    this.setVenue('hayward');
    this.setNightMode(false);
    this.updateClock('0.00');
    this.updateVideoBoard('NCFA 100M FINAL', '0.00', []);
    void this.loadModularStadiumGLBs(lightCorners, standStartX, standLen);
  }

  private async loadModularStadiumGLBs(
    lightCorners: [number, number][],
    standStartX: number,
    standLen: number
  ): Promise<void> {
    const loadOne = (file: string) =>
      this.gltfLoader
        .loadAsync(`./models/aaa/stadium/${file}`)
        .then((g) => g.scene)
        .catch(() => null);

    const [
      tower,
      sbTruss,
      pfBooth,
      hayBay,
      hayTower,
      frBay,
      frTower,
      sanBay,
      ausBay,
      ausTower,
    ] = await Promise.all([
      loadOne('floodlight_tower.glb'),
      loadOne('scoreboard_truss.glb'),
      loadOne('photo_finish_booth.glb'),
      loadOne('hayward_canopy_bay.glb'),
      loadOne('hayward_tower.glb'),
      loadOne('franklin_brick_bay.glb'),
      loadOne('franklin_tower.glb'),
      loadOne('sanford_truss_bay.glb'),
      loadOne('austin_colonnade_bay.glb'),
      loadOne('austin_tower.glb'),
    ]);

    const addShadows = (obj: THREE.Object3D, cast = true) => {
      obj.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = cast;
          o.receiveShadow = true;
        }
      });
    };

    // V3 Draw-Call Optimizer: batch repeated modular GLB bays/towers into single InstancedMeshes!
    const addInstancedGlb = (targetParent: THREE.Object3D, tpl: THREE.Group, matrices: THREE.Matrix4[], cast = false) => {
      if (matrices.length === 0) return;
      tpl.updateMatrixWorld(true);
      tpl.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const m = o as THREE.Mesh;
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        const inst = new THREE.InstancedMesh(m.geometry, mat, matrices.length);
        const combined = new THREE.Matrix4();
        for (let i = 0; i < matrices.length; i++) {
          combined.multiplyMatrices(matrices[i], m.matrixWorld);
          inst.setMatrixAt(i, combined);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.castShadow = cast;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        targetParent.add(inst);
      });
    };

    const dummyM = new THREE.Object3D();
    if (tower) {
      this.hasTowerGlb = true;
      for (const f of this.poleFallbacks) f.visible = false;
      for (const b of this.floodBanks) b.visible = false;
      const mats: THREE.Matrix4[] = [];
      for (const [lx, lz] of lightCorners) {
        dummyM.position.set(lx, 0, lz);
        dummyM.lookAt(55, 0, -25);
        dummyM.updateMatrix();
        mats.push(dummyM.matrix.clone());
      }
      addInstancedGlb(this.group, tower, mats, false);
    }
    if (sbTruss) {
      for (const f of this.sbFallback) f.visible = false;
      sbTruss.position.set(150.7, 0, -36.5);
      sbTruss.rotation.y = -Math.PI / 2;
      addShadows(sbTruss, false);
      this.group.add(sbTruss);
    }
    if (pfBooth) {
      for (const f of this.pfFallback) f.visible = false;
      pfBooth.position.set(100, 0, 13.5);
      addShadows(pfBooth, true);
      this.group.add(pfBooth);
    }

    const buildBayMats = (zPos: number) => {
      const mats: THREE.Matrix4[] = [];
      for (let x = standStartX + 5; x < standStartX + standLen; x += 10) {
        dummyM.position.set(x, 0, zPos);
        dummyM.rotation.set(0, Math.PI, 0);
        dummyM.updateMatrix();
        mats.push(dummyM.matrix.clone());
      }
      return mats;
    };

    const hayGrp = this.venueGroups.get('hayward');
    if (hayGrp && hayBay) {
      for (const ch of [...hayGrp.children]) {
        if (!this.hayTowerFallback.includes(ch)) ch.visible = false;
      }
      addInstancedGlb(hayGrp, hayBay, buildBayMats(25.0), false);
    }
    if (hayGrp && hayTower) {
      for (const f of this.hayTowerFallback) f.visible = false;
      hayTower.position.set(135, 0, -100);
      addShadows(hayTower, false);
      hayGrp.add(hayTower);
    }

    const frGrp = this.venueGroups.get('franklin');
    if (frGrp && frBay) {
      addInstancedGlb(frGrp, frBay, buildBayMats(38.2), false);
    }
    if (frGrp && frTower) {
      for (const f of this.frTowerFallback) f.visible = false;
      frTower.position.set(135, 0, -100);
      addShadows(frTower, false);
      frGrp.add(frTower);
    }

    const sanGrp = this.venueGroups.get('sanford');
    if (sanGrp && sanBay) {
      for (const ch of [...sanGrp.children]) ch.visible = false;
      addInstancedGlb(sanGrp, sanBay, buildBayMats(26.5), false);
    }

    const ausGrp = this.venueGroups.get('austin');
    if (ausGrp && ausBay) {
      for (const ch of [...ausGrp.children]) {
        if (!this.ausTowerFallback.includes(ch)) ch.visible = false;
      }
      addInstancedGlb(ausGrp, ausBay, buildBayMats(26.0), false);
    }

    // Finish-area recovery water station & towel table (Phase 18)
    const station = new THREE.Group();
    station.position.set(112, 0, -4.2);
    const tblMat = new THREE.MeshStandardMaterial({ color: 0xf0f2f4, roughness: 0.65 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x262c34, metalness: 0.7, roughness: 0.4 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.85), tblMat);
    top.position.y = 0.78;
    top.castShadow = true;
    station.add(top);
    for (const [lx, lz] of [[-1.1, -0.32], [1.1, -0.32], [-1.1, 0.32], [1.1, 0.32]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 0.06), legMat);
      leg.position.set(lx, 0.39, lz);
      station.add(leg);
    }
    const cooler = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.56, 12), new THREE.MeshStandardMaterial({ color: 0xe65100, roughness: 0.45 }));
    cooler.position.set(-0.75, 1.1, 0);
    station.add(cooler);
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.36), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92 }));
    towel.position.set(0.55, 0.89, 0);
    station.add(towel);
    this.group.add(station);
    if (ausGrp && ausTower) {
      for (const f of this.ausTowerFallback) f.visible = false;
      ausTower.position.set(135, 0, -100);
      ausTower.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (mat && 'emissive' in mat) {
            mat.emissive = new THREE.Color(0xc2561a);
            mat.emissiveIntensity = 0.0;
          }
        }
      });
      addShadows(ausTower, false);
      ausGrp.add(ausTower);
    }
  }

  private makeHaloTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.25, 'rgba(210,228,255,0.55)');
    g.addColorStop(1, 'rgba(180,210,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeBeamTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.25, 'rgba(220,235,255,0.38)');
    g.addColorStop(0.85, 'rgba(195,220,255,0.08)');
    g.addColorStop(1, 'rgba(195,220,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private redrawRibbon(primaryCss: string, accentColor: string, text: string): void {
    const ctx = this.ribbonCtx;
    const grad = ctx.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0, '#070b12');
    grad.addColorStop(0.5, primaryCss);
    grad.addColorStop(1, '#070b12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 96);
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, 1024, 6);
    ctx.fillRect(0, 90, 1024, 6);
    ctx.font = '900 28px "Arial Narrow", Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(text, 512, 50);
    this.ribbonTex.needsUpdate = true;
  }

  setVenue(venueId: VenueId): void {
    this.currentVenue = venueId;
    const meta = VENUES.find((v) => v.id === venueId) ?? VENUES[0];
    this.venueGroups.forEach((grp, id) => {
      grp.visible = id === venueId;
    });
    this.wallMat.color.setHex(meta.wallColor);
    this.fasciaMat.color.setHex(meta.fasciaColor);
    this.redrawRibbon(meta.primaryCss, meta.accentColor, meta.ribbonText);

    const baseSeat = new THREE.Color(meta.seatColor);
    const tmp = new THREE.Color();
    for (let i = 0; i < this.seatBaseTransforms.count; i++) {
      tmp.copy(baseSeat).offsetHSL(0, 0, this.seatBaseTransforms.offsets[i]);
      this.seatInst.setColorAt(i, tmp);
    }
    if (this.seatInst.instanceColor) this.seatInst.instanceColor.needsUpdate = true;
  }

  setVolumetricsEnabled(enabled: boolean): void {
    this.volumetricsEnabled = enabled;
    for (const bm of this.floodBeams) {
      bm.visible = this.isNightActive && enabled;
    }
  }

  setNightMode(isNight: boolean): void {
    this.isNightActive = isNight;
    for (const b of this.floodBanks) {
      b.visible = !this.hasTowerGlb;
      (b.material as THREE.MeshBasicMaterial).color.setHex(isNight ? 0xffffff : 0xc8d0da);
    }
    for (const h of this.floodHalos) {
      h.visible = isNight;
    }
    for (const bm of this.floodBeams) {
      bm.visible = isNight && this.volumetricsEnabled;
    }
    for (const ac of this.nightAccents) {
      ac.visible = isNight;
    }
    for (const pl of this.nightPointLights) {
      pl.intensity = isNight ? 160 : 0;
    }
    const ausGrp = this.venueGroups.get('austin');
    if (ausGrp) {
      ausGrp.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.parent?.position?.x === 135) {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (mat && 'emissive' in mat) mat.emissiveIntensity = isNight ? 0.55 : 0.0;
        }
      });
    }
  }

  updateAtmosphere(elapsed: number, exciteFlashes: boolean): void {
    this.ribbonTex.offset.x = (elapsed * 0.09) % 1;
    for (let i = 0; i < this.flashSprites.length; i++) {
      const sp = this.flashSprites[i];
      const mat = sp.material as THREE.SpriteMaterial;
      if (!exciteFlashes) {
        mat.opacity *= 0.85;
        continue;
      }
      const pulse = Math.sin(elapsed * 23 + i * 2.17) * Math.sin(elapsed * 11.3 + i * 4.9);
      mat.opacity = pulse > 0.89 ? 0.95 : mat.opacity * 0.78;
    }
  }

  updateClock(timeStr: string): void {
    const ctx = this.clockCtx;
    ctx.fillStyle = '#080b10';
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = '#f2c318';
    ctx.font = '900 120px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeStr, 256, 102);
    this.clockTex.needsUpdate = true;
  }

  updateVideoBoard(
    title: string,
    clockStr: string,
    lines: Array<{ label: string; value: string; color?: string }>
  ): void {
    const meta = VENUES.find((v) => v.id === this.currentVenue) ?? VENUES[0];
    const ctx = this.videoCtx;
    ctx.fillStyle = '#07111a';
    ctx.fillRect(0, 0, 1024, 512);

    ctx.fillStyle = meta.primaryCss;
    ctx.fillRect(0, 0, 1024, 92);
    ctx.fillStyle = meta.accentColor;
    ctx.font = '900 44px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(title, 36, 62);

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.font = '900 58px "Arial Narrow", Arial, sans-serif';
    ctx.fillText(clockStr, 988, 66);

    ctx.textAlign = 'left';
    let y = 165;
    for (const row of lines.slice(0, 5)) {
      ctx.fillStyle = row.color ?? meta.accentColor;
      ctx.fillRect(36, y - 34, 10, 44);
      ctx.fillStyle = '#e8eef5';
      ctx.font = '800 38px "Arial Narrow", Arial, sans-serif';
      ctx.fillText(row.label, 62, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = meta.accentColor;
      ctx.fillText(row.value, 984, y);
      ctx.textAlign = 'left';
      y += 66;
    }

    this.videoTex.needsUpdate = true;
  }
}
