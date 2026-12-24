import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE_WIDTH, NUM_LANES, laneCenterZ } from '../game/data';

export const TRACK_WIDTH = LANE_WIDTH * NUM_LANES; // 9.76 m
export const CURVE_R = 36.5;
export const LANE1_CURVE_R = CURVE_R + 0.5 * LANE_WIDTH; // 37.11 m
export const CURVE1_CX = 100.0;
export const CURVE2_CX = 15.61;
export const CURVE_CZ = -CURVE_R; // -36.5
export const BACK_Z = -CURVE_R * 2; // -73.0
export const OVAL_STRAIGHT = CURVE1_CX - CURVE2_CX; // 84.39 m
export const CURVE_ARC_LEN = Math.PI * CURVE_R; // ~114.67 m
export const OVAL_LAP = 2 * OVAL_STRAIGHT + 2 * CURVE_ARC_LEN; // ~398.12 m
export const FINISH_COURSE = OVAL_STRAIGHT; // x = 100, z = laneOffset
export const BREAKLINE_COURSE = FINISH_COURSE + CURVE_ARC_LEN; // Turn-1 exit onto backstretch

/** Physical turning radius (meters) for a runner at continuous lane coordinate (1..8). */
export function laneCurveRadius(laneFloat: number): number {
  return CURVE_R + (laneFloat - 0.5) * LANE_WIDTH;
}

/** Course-meter stagger offset so every lane runs the exact same physical ground distance around Turn 1. */
export function oneTurnStaggerCourse(lane: number): number {
  return CURVE_ARC_LEN * (1 - LANE1_CURVE_R / laneCurveRadius(lane));
}

/** Returns true when a course coordinate lies on either semicircular curve. */
export function isOnCurve(courseMeters: number): boolean {
  return ovalPoint(courseMeters, 1).curvature > 0;
}

export interface OvalSample {
  x: number;
  z: number;
  /** Three.js Y rotation heading (0 = +X, PI/2 = -Z, PI = -X, 3PI/2 = +Z) */
  heading: number;
  /** Signed curvature (1/r on counter-clockwise curves, 0 on straights) */
  curvature: number;
}

/** Map course meters + lane float (1..8) onto exact 3D Track coordinates. */
export function ovalPoint(courseMeters: number, laneFloat: number): OvalSample {
  let d = ((courseMeters % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;
  const laneOffset = (laneFloat - 0.5) * LANE_WIDTH;
  const r = CURVE_R + laneOffset;

  // 1. Home straight: x = 15.61 -> 100, z = +laneOffset, heading = 0 (+X)
  if (d < OVAL_STRAIGHT) {
    return { x: CURVE2_CX + d, z: laneOffset, heading: 0, curvature: 0 };
  }
  d -= OVAL_STRAIGHT;

  // 2. East curve (center 100, -36.5): a goes PI/2 -> -PI/2
  if (d < CURVE_ARC_LEN) {
    const u = d / CURVE_R;
    const a = Math.PI / 2 - u;
    return {
      x: CURVE1_CX + Math.cos(a) * r,
      z: CURVE_CZ + Math.sin(a) * r,
      heading: u,
      curvature: 1 / CURVE_R,
    };
  }
  d -= CURVE_ARC_LEN;

  // 3. Back straight: x = 100 -> 15.61, z = -73 - laneOffset, heading = PI (-X)
  if (d < OVAL_STRAIGHT) {
    return { x: CURVE1_CX - d, z: BACK_Z - laneOffset, heading: Math.PI, curvature: 0 };
  }
  d -= OVAL_STRAIGHT;

  // 4. West curve (center 15.61, -36.5): a goes -PI/2 -> -3PI/2
  const u = d / CURVE_R;
  const a = -Math.PI / 2 - u;
  return {
    x: CURVE2_CX + Math.cos(a) * r,
    z: CURVE_CZ + Math.sin(a) * r,
    heading: Math.PI + u,
    curvature: 1 / CURVE_R,
  };
}

/** Build a flat rectangular quad strip in the XZ plane with world-planar UVs (u=x/2, v=z/2). */
function rectStrip(x0: number, x1: number, z0: number, z1: number, y: number): THREE.BufferGeometry {
  const positions = new Float32Array([
    x0, y, z0,
    x1, y, z0,
    x1, y, z1,
    x0, y, z1,
  ]);
  const uvs = new Float32Array([
    x0 / 1.15, z0 / 1.15,
    x1 / 1.15, z0 / 1.15,
    x1 / 1.15, z1 / 1.15,
    x0 / 1.15, z1 / 1.15,
  ]);
  const indices = [0, 2, 1, 0, 3, 2];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a circular arc strip in XZ plane with world-planar UVs. */
function arcStrip(
  cx: number,
  cz: number,
  rInner: number,
  rOuter: number,
  aStart: number,
  aEnd: number,
  y: number,
  segs = 64
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = aStart + (aEnd - aStart) * t;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ix = cx + rInner * ca;
    const iz = cz + rInner * sa;
    const ox = cx + rOuter * ca;
    const oz = cz + rOuter * sa;
    positions.push(ix, y, iz, ox, y, oz);
    uvs.push(ix / 1.15, iz / 1.15, ox / 1.15, oz / 1.15);
    if (i < segs) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeLabelTexture(text: string, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#f8f8f5';
  ctx.font = `900 ${Math.floor(size * 0.68)}px "Arial Narrow", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, size / 2 + size * 0.03);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Track {
  readonly group = new THREE.Group();
  readonly trees: THREE.InstancedMesh;
  private readonly trackMat: THREE.MeshStandardMaterial;
  private readonly blockFallbacks: THREE.Object3D[] = [];
  private readonly coneFallbacks: THREE.Object3D[] = [];
  private readonly pitFallback: THREE.Object3D[] = [];
  private readonly pvFallback: THREE.Object3D[] = [];
  private readonly gltfLoader = new GLTFLoader();

  constructor(maxAniso: number) {
    this.group.name = 'track-complex';

    const texLoader = new THREE.TextureLoader();
    const configureTile = (tex: THREE.Texture, isColor: boolean, repeat = 1) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
      tex.anisotropy = maxAniso;
      if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const albedoMap = configureTile(texLoader.load('./textures/aaa/track/track_albedo.png'), true, 1);
    const normalMap = configureTile(texLoader.load('./textures/aaa/track/track_normal.png'), false, 1);
    const roughMap = configureTile(texLoader.load('./textures/aaa/track/track_roughness.png'), false, 1);
    const aoMap = configureTile(texLoader.load('./textures/aaa/track/track_ao.png'), false, 1);

    this.trackMat = new THREE.MeshStandardMaterial({
      color: 0xb2402f, // Venue-tinted neutral-calibrated Mondo WS rubber
      map: albedoMap,
      normalMap,
      normalScale: new THREE.Vector2(0.56, 0.56),
      roughnessMap: roughMap,
      aoMap,
      aoMapIntensity: 0.55,
      roughness: 1.0,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });

    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x4a4f57,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    const lineMat = new THREE.MeshStandardMaterial({
      color: 0xf4f4f0,
      roughness: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      side: THREE.DoubleSide,
    });

    const addFlat = (geo: THREE.BufferGeometry, mat: THREE.Material, receive = true) => {
      if (geo.attributes.uv && !geo.attributes.uv1) {
        geo.setAttribute('uv1', geo.attributes.uv);
      }
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = receive;
      this.group.add(m);
      return m;
    };

    // 1. Main Mondo Track surfaces (y = 0.0) — high-resolution 128-segment curves
    addFlat(rectStrip(-10, 125, 0, TRACK_WIDTH, 0.0), this.trackMat);
    addFlat(arcStrip(CURVE1_CX, CURVE_CZ, CURVE_R, CURVE_R + TRACK_WIDTH, Math.PI / 2, -Math.PI / 2, 0.0, 128), this.trackMat);
    addFlat(rectStrip(CURVE2_CX, CURVE1_CX, BACK_Z - TRACK_WIDTH, BACK_Z, 0.0), this.trackMat);
    addFlat(arcStrip(CURVE2_CX, CURVE_CZ, CURVE_R, CURVE_R + TRACK_WIDTH, -Math.PI / 2, -Math.PI * 1.5, 0.0, 128), this.trackMat);

    // 2. Concrete apron (outside lane 8 and 1m inside kerb)
    addFlat(rectStrip(-12, 127, TRACK_WIDTH, 12.5, -0.005), apronMat);
    addFlat(rectStrip(-12, 127, -1.2, 0, -0.005), apronMat);
    addFlat(arcStrip(CURVE1_CX, CURVE_CZ, CURVE_R + TRACK_WIDTH, CURVE_R + TRACK_WIDTH + 2.74, Math.PI / 2, -Math.PI / 2, -0.005, 128), apronMat);
    addFlat(arcStrip(CURVE1_CX, CURVE_CZ, CURVE_R - 1.2, CURVE_R, Math.PI / 2, -Math.PI / 2, -0.005, 128), apronMat);
    addFlat(rectStrip(CURVE2_CX, CURVE1_CX, BACK_Z - TRACK_WIDTH - 2.74, BACK_Z - TRACK_WIDTH, -0.005), apronMat);
    addFlat(rectStrip(CURVE2_CX, CURVE1_CX, BACK_Z, BACK_Z + 1.2, -0.005), apronMat);
    addFlat(arcStrip(CURVE2_CX, CURVE_CZ, CURVE_R + TRACK_WIDTH, CURVE_R + TRACK_WIDTH + 2.74, -Math.PI / 2, -Math.PI * 1.5, -0.005, 128), apronMat);
    addFlat(arcStrip(CURVE2_CX, CURVE_CZ, CURVE_R - 1.2, CURVE_R, -Math.PI / 2, -Math.PI * 1.5, -0.005, 128), apronMat);

    // 3. Lane lines (0.05m wide mesh strips at y=0.003) — 96-segment curves
    const lw = 0.05;
    for (let i = 0; i <= NUM_LANES; i++) {
      const z = i * LANE_WIDTH;
      addFlat(rectStrip(-10, 125, z - lw / 2, z + lw / 2, 0.003), lineMat, false);

      const r = CURVE_R + i * LANE_WIDTH;
      addFlat(arcStrip(CURVE1_CX, CURVE_CZ, r - lw / 2, r + lw / 2, Math.PI / 2, -Math.PI / 2, 0.003, 96), lineMat, false);
      const bz = BACK_Z - i * LANE_WIDTH;
      addFlat(rectStrip(CURVE2_CX, CURVE1_CX, bz - lw / 2, bz + lw / 2, 0.003), lineMat, false);
      addFlat(arcStrip(CURVE2_CX, CURVE_CZ, r - lw / 2, r + lw / 2, -Math.PI / 2, -Math.PI * 1.5, 0.003, 96), lineMat, false);
    }

    // Start line (x=0) & Finish line (x=100)
    addFlat(rectStrip(-0.025, 0.025, 0, TRACK_WIDTH, 0.005), lineMat, false);
    addFlat(rectStrip(99.975, 100.025, 0, TRACK_WIDTH, 0.005), lineMat, false);

    // Curved waterfall start arc for 800m / distance events near the home straight entrance
    const wfPts: number[] = [];
    const wfIdx: number[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const lf = 0.6 + t * 7.8;
      const pt = ovalPoint(t * 2.8, lf);
      wfPts.push(pt.x - 0.025, 0.005, pt.z, pt.x + 0.025, 0.005, pt.z);
      if (i < 16) {
        const k = i * 2;
        wfIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const wfGeo = new THREE.BufferGeometry();
    wfGeo.setAttribute('position', new THREE.Float32BufferAttribute(wfPts, 3));
    wfGeo.setIndex(wfIdx);
    wfGeo.computeVertexNormals();
    addFlat(wfGeo, lineMat, false);

    // 800m One-Turn Stagger start ticks (lanes 1..8) near Turn 1 entrance
    const start800Course = (((FINISH_COURSE - 800) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;
    const greenBreakMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const c = start800Course + oneTurnStaggerCourse(lane);
      const pt = ovalPoint(c, lane);
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.12, LANE_WIDTH - 0.14), greenBreakMat);
      tick.rotation.order = 'YXZ';
      tick.rotation.x = -Math.PI / 2;
      tick.rotation.y = pt.heading;
      tick.position.set(pt.x, 0.0055, pt.z);
      this.group.add(tick);
    }

    // Green/white Turn-1 breakline across lanes 1..8 + 3D break cones along inner edge
    for (const [offset, mat] of [
      [-0.04, greenBreakMat],
      [0.04, lineMat],
    ] as const) {
      const brkPts: number[] = [];
      const brkIdx: number[] = [];
      for (let i = 0; i <= 8; i++) {
        const pt = ovalPoint(BREAKLINE_COURSE + offset, 0.5 + i);
        brkPts.push(pt.x, 0.006, pt.z);
      }
      const brkGeo = new THREE.BufferGeometry();
      const bVerts: number[] = [];
      for (let i = 0; i < 8; i++) {
        const a = ovalPoint(BREAKLINE_COURSE + offset - 0.04, 0.5 + i);
        const b = ovalPoint(BREAKLINE_COURSE + offset + 0.04, 0.5 + i);
        const c = ovalPoint(BREAKLINE_COURSE + offset - 0.04, 1.5 + i);
        const d = ovalPoint(BREAKLINE_COURSE + offset + 0.04, 1.5 + i);
        bVerts.push(a.x, 0.006, a.z, b.x, 0.006, b.z, c.x, 0.006, c.z, d.x, 0.006, d.z);
        const k = i * 4;
        brkIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
      void brkPts;
      brkGeo.setAttribute('position', new THREE.Float32BufferAttribute(bVerts, 3));
      brkGeo.setIndex(brkIdx);
      brkGeo.computeVertexNormals();
      addFlat(brkGeo, mat, false);
    }

    const coneGeo = new THREE.ConeGeometry(0.11, 0.28, 10);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
    for (let i = 0; i <= 6; i++) {
      const pt = ovalPoint(BREAKLINE_COURSE - 18 + i * 3, 0.72);
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(pt.x, 0.14, pt.z);
      cone.castShadow = true;
      this.coneFallbacks.push(cone);
      this.group.add(cone);
    }
    for (let i = 0; i < 4; i++) {
      const pt = ovalPoint(BREAKLINE_COURSE + i * 1.4, 8.65);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 12), coneMat);
      cone.position.set(pt.x, 0.21, pt.z);
      cone.castShadow = true;
      this.coneFallbacks.push(cone);
      this.group.add(cone);
    }

    // Subtle checkered edge at finish line for broadcast crispness
    const darkLineMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6, side: THREE.DoubleSide });
    for (let k = 0; k < 16; k++) {
      if (k % 2 === 0) {
        const z0 = (k / 16) * TRACK_WIDTH;
        const z1 = ((k + 1) / 16) * TRACK_WIDTH;
        addFlat(rectStrip(100.025, 100.14, z0, z1, 0.004), darkLineMat, false);
      }
    }

    // 4. Lane numbers 1..8 at x=101.5 readable from start side
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const numTex = makeLabelTexture(String(lane));
      const numMat = new THREE.MeshBasicMaterial({
        map: numTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), numMat);
      plane.rotation.x = -Math.PI / 2;
      plane.rotation.z = -Math.PI / 2; // face toward -X (start)
      plane.position.set(101.5, 0.006, laneCenterZ(lane));
      this.group.add(plane);
    }

    // "100" start tick label
    const start100Tex = makeLabelTexture('100', 256);
    const start100 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 0.7),
      new THREE.MeshBasicMaterial({ map: start100Tex, transparent: true, depthWrite: false })
    );
    start100.rotation.x = -Math.PI / 2;
    start100.rotation.z = -Math.PI / 2;
    start100.position.set(-1.35, 0.006, laneCenterZ(4));
    this.group.add(start100);

    // 5. Aluminum kerb tube along inside of oval (y=0.05, r=0.025)
    const kerbMat = new THREE.MeshStandardMaterial({ color: 0xd6dbe0, metalness: 0.85, roughness: 0.3 });
    const kerbPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const x = CURVE2_CX + (CURVE1_CX - CURVE2_CX) * (i / 16);
      kerbPts.push(new THREE.Vector3(x, 0.05, 0));
    }
    for (let i = 1; i <= 36; i++) {
      const a = Math.PI / 2 - (Math.PI * i) / 36;
      kerbPts.push(new THREE.Vector3(CURVE1_CX + Math.cos(a) * CURVE_R, 0.05, CURVE_CZ + Math.sin(a) * CURVE_R));
    }
    for (let i = 1; i <= 16; i++) {
      const x = CURVE1_CX - (CURVE1_CX - CURVE2_CX) * (i / 16);
      kerbPts.push(new THREE.Vector3(x, 0.05, BACK_Z));
    }
    for (let i = 1; i <= 36; i++) {
      const a = -Math.PI / 2 - (Math.PI * i) / 36;
      kerbPts.push(new THREE.Vector3(CURVE2_CX + Math.cos(a) * CURVE_R, 0.05, CURVE_CZ + Math.sin(a) * CURVE_R));
    }
    const kerbCurve = new THREE.CatmullRomCurve3(kerbPts, true);
    const kerbMesh = new THREE.Mesh(new THREE.TubeGeometry(kerbCurve, 180, 0.025, 8, true), kerbMat);
    kerbMesh.castShadow = true;
    kerbMesh.receiveShadow = true;
    this.group.add(kerbMesh);

    // 6. Starting blocks in all 8 lanes at x=-0.6
    this.buildStartingBlocks();

    // 7. Infield mowed turf + field-event decorative venues
    this.buildInfield(maxAniso, texLoader);

    // 8. Outer ground plane (1200x1200)
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x3a6434,
      roughness: 0.98,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(55, -0.05, -36);
    ground.receiveShadow = true;
    this.group.add(ground);

    // 9. Distant ring of organic multi-tier foliage trees (NO conical primitives!)
    const treeCount = 110;
    const crownA = new THREE.IcosahedronGeometry(3.8, 1);
    crownA.scale(1.15, 0.92, 1.05);
    crownA.translate(0, 9.5, 0);
    const crownB = new THREE.IcosahedronGeometry(3.1, 1);
    crownB.scale(1.0, 0.95, 1.1);
    crownB.translate(2.1, 7.6, 1.4);
    const crownC = new THREE.IcosahedronGeometry(2.9, 1);
    crownC.translate(-1.9, 7.9, -1.2);
    const canopyGeo = mergeGeometries([crownA, crownB, crownC], false)!;
    crownA.dispose();
    crownB.dispose();
    crownC.dispose();

    const treeMat = new THREE.MeshStandardMaterial({ color: 0x264b2c, roughness: 0.94 });
    this.trees = new THREE.InstancedMesh(canopyGeo, treeMat, treeCount);
    const trunkGeo = new THREE.CylinderGeometry(0.42, 0.72, 7.5, 6);
    trunkGeo.translate(0, 3.75, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x453528, roughness: 0.96 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

    const dummy = new THREE.Object3D();
    const treeColor = new THREE.Color();
    for (let i = 0; i < treeCount; i++) {
      const a = (i / treeCount) * Math.PI * 2;
      const dist = 250 + ((i * 73) % 140);
      const scale = 0.85 + ((i * 29) % 10) * 0.1;
      dummy.position.set(55 + Math.cos(a) * dist, -0.2, -36 + Math.sin(a) * dist);
      dummy.scale.set(scale, scale * (0.9 + (i % 4) * 0.08), scale);
      dummy.rotation.y = (i * 1.7) % (Math.PI * 2);
      dummy.updateMatrix();
      this.trees.setMatrixAt(i, dummy.matrix);
      trunks.setMatrixAt(i, dummy.matrix);
      treeColor.setHex(i % 3 === 0 ? 0x24482a : i % 3 === 1 ? 0x2d5832 : 0x1f3f26);
      this.trees.setColorAt(i, treeColor);
    }
    this.trees.instanceMatrix.needsUpdate = true;
    if (this.trees.instanceColor) this.trees.instanceColor.needsUpdate = true;
    trunks.instanceMatrix.needsUpdate = true;
    this.group.add(trunks);
    this.group.add(this.trees);

    // 10. Load modular AAA GLB track & field props asynchronously
    void this.loadModularProps();
  }

  private enableShadows(obj: THREE.Object3D): void {
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  private async loadModularProps(): Promise<void> {
    const loadOne = (file: string) =>
      this.gltfLoader
        .loadAsync(`./models/aaa/track/${file}`)
        .then((g) => g.scene)
        .catch(() => null);

    const [block, speaker, cone, waterJump, ljPit, pvVenue, throwCage] = await Promise.all([
      loadOne('starting_block.glb'),
      loadOne('lane_speaker.glb'),
      loadOne('break_cone.glb'),
      loadOne('water_jump.glb'),
      loadOne('long_jump_pit.glb'),
      loadOne('pole_vault_venue.glb'),
      loadOne('throwing_cage.glb'),
    ]);

    if (block) {
      for (const f of this.blockFallbacks) f.visible = false;
      for (let lane = 1; lane <= NUM_LANES; lane++) {
        const c = block.clone(true);
        c.position.set(-0.55, 0.0, laneCenterZ(lane));
        this.enableShadows(c);
        this.group.add(c);
      }
    }
    if (speaker) {
      for (let lane = 1; lane <= NUM_LANES; lane++) {
        const c = speaker.clone(true);
        c.position.set(-1.18, 0.0, laneCenterZ(lane));
        this.enableShadows(c);
        this.group.add(c);
      }
    }
    if (cone) {
      for (const f of this.coneFallbacks) f.visible = false;
      for (let i = 0; i <= 6; i++) {
        const pt = ovalPoint(BREAKLINE_COURSE - 18 + i * 3, 0.72);
        const c = cone.clone(true);
        c.position.set(pt.x, 0.0, pt.z);
        this.enableShadows(c);
        this.group.add(c);
      }
      for (let i = 0; i < 4; i++) {
        const pt = ovalPoint(BREAKLINE_COURSE + i * 1.4, 8.65);
        const c = cone.clone(true);
        c.scale.setScalar(1.3);
        c.position.set(pt.x, 0.0, pt.z);
        this.enableShadows(c);
        this.group.add(c);
      }
    }
    if (waterJump) {
      const c = waterJump.clone(true);
      c.position.set(22.0, 0.0, -68.2);
      c.rotation.y = Math.PI;
      this.enableShadows(c);
      this.group.add(c);
    }
    if (ljPit) {
      for (const f of this.pitFallback) f.visible = false;
      const c = ljPit.clone(true);
      c.position.set(67.0, 0.0, -61.0);
      this.enableShadows(c);
      this.group.add(c);
    }
    if (pvVenue) {
      for (const f of this.pvFallback) f.visible = false;
      const c = pvVenue.clone(true);
      c.position.set(65.0, 0.0, -18.0);
      this.enableShadows(c);
      this.group.add(c);
    }
    if (throwCage) {
      const c = throwCage.clone(true);
      c.position.set(92.0, 0.0, -36.5);
      c.rotation.y = Math.PI; // open toward -X infield
      this.enableShadows(c);
      this.group.add(c);
    }
  }

  private buildStartingBlocks(): void {
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xc8cdd4, metalness: 0.82, roughness: 0.28 });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.88 });
    const railGeo = new THREE.BoxGeometry(0.82, 0.035, 0.075);
    const pedalGeo = new THREE.BoxGeometry(0.18, 0.14, 0.025);
    const padGeo = new THREE.BoxGeometry(0.17, 0.13, 0.012);

    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const bg = new THREE.Group();
      bg.position.set(-0.55, 0.0, laneCenterZ(lane));

      const rail = new THREE.Mesh(railGeo, aluMat);
      rail.position.set(-0.1, 0.02, 0);
      rail.castShadow = true;
      bg.add(rail);

      // Front (left foot) & Rear (right foot) pedals angled backward toward +X
      for (const [px, pz, tilt] of [
        [0.06, -0.11, -0.68],
        [-0.18, 0.11, -0.78],
      ] as const) {
        const pedal = new THREE.Mesh(pedalGeo, aluMat);
        pedal.position.set(px, 0.08, pz);
        pedal.rotation.z = tilt;
        pedal.castShadow = true;
        bg.add(pedal);

        const pad = new THREE.Mesh(padGeo, rubberMat);
        pad.position.set(px + 0.015, 0.085, pz);
        pad.rotation.z = tilt;
        bg.add(pad);
      }

      // Small angled weatherproof starting-block speaker box behind each lane
      const spkMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.55, metalness: 0.25 });
      const grilleMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.38, metalness: 0.78 });
      const spkBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.20, 0.22), spkMat);
      spkBody.position.set(-0.63, 0.11, 0);
      spkBody.rotation.z = 0.28;
      spkBody.castShadow = true;
      bg.add(spkBody);
      const spkGrille = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.16), grilleMat);
      spkGrille.position.set(-0.535, 0.125, 0);
      spkGrille.rotation.order = 'YXZ';
      spkGrille.rotation.y = Math.PI / 2;
      spkGrille.rotation.x = -0.28;
      bg.add(spkGrille);

      this.blockFallbacks.push(bg);
      this.group.add(bg);
    }
  }

  private buildInfield(maxAniso: number, texLoader: THREE.TextureLoader): void {
    const mowedTex = texLoader.load('./textures/aaa/track/turf_albedo.png');
    mowedTex.wrapS = THREE.RepeatWrapping;
    mowedTex.wrapT = THREE.RepeatWrapping;
    mowedTex.colorSpace = THREE.SRGBColorSpace;
    mowedTex.anisotropy = maxAniso;

    const turfNormal = texLoader.load('./textures/aaa/track/turf_normal.png');
    turfNormal.wrapS = THREE.RepeatWrapping;
    turfNormal.wrapT = THREE.RepeatWrapping;
    turfNormal.anisotropy = maxAniso;

    const turfRough = texLoader.load('./textures/aaa/track/turf_roughness.png');
    turfRough.wrapS = THREE.RepeatWrapping;
    turfRough.wrapT = THREE.RepeatWrapping;
    turfRough.anisotropy = maxAniso;

    const infieldMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: mowedTex,
      normalMap: turfNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: turfRough,
      roughness: 1.0,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    // Build exact oval infield shape matching inner track kerb
    const shape = new THREE.Shape();
    shape.moveTo(CURVE2_CX, 0);
    shape.lineTo(CURVE1_CX, 0);
    shape.absarc(CURVE1_CX, CURVE_CZ, CURVE_R - 0.8, Math.PI / 2, -Math.PI / 2, true);
    shape.lineTo(CURVE2_CX, BACK_Z + 0.8);
    shape.absarc(CURVE2_CX, CURVE_CZ, CURVE_R - 0.8, -Math.PI / 2, Math.PI / 2, true);

    const infieldGeo = new THREE.ShapeGeometry(shape, 48);
    infieldGeo.rotateX(Math.PI / 2); // map shape (x,y) -> world (x,0,z)
    // Normalize UVs to world meters
    const pos = infieldGeo.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = pos.getX(i) / 40;
      uv[i * 2 + 1] = pos.getZ(i) / 40;
    }
    infieldGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    infieldGeo.computeVertexNormals();
    const infield = new THREE.Mesh(infieldGeo, infieldMat);
    infield.position.y = -0.008;
    infield.receiveShadow = true;
    this.group.add(infield);

    // Decorative field events inside infield
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xd9c298, roughness: 0.96 });
    const runwayMat = new THREE.MeshStandardMaterial({ color: 0xb2402f, roughness: 0.88 });
    const matBlue = new THREE.MeshStandardMaterial({ color: 0x1652a8, roughness: 0.72 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc2c5c8, roughness: 0.9 });

    // Long jump runway + sand pit (along back-straight infield side)
    const ljRunway = new THREE.Mesh(new THREE.BoxGeometry(40, 0.02, 1.3), runwayMat);
    ljRunway.position.set(42, 0.0, -61);
    ljRunway.receiveShadow = true;
    this.group.add(ljRunway);

    const ljPit = new THREE.Mesh(new THREE.BoxGeometry(9, 0.04, 3.2), sandMat);
    ljPit.position.set(67, 0.01, -61);
    ljPit.receiveShadow = true;
    this.pitFallback.push(ljPit);
    this.group.add(ljPit);

    // Pole vault runway + landing mat
    const pvRunway = new THREE.Mesh(new THREE.BoxGeometry(42, 0.02, 1.3), runwayMat);
    pvRunway.position.set(40, 0.0, -18);
    pvRunway.receiveShadow = true;
    this.group.add(pvRunway);

    const pvMat = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.7, 5.0), matBlue);
    pvMat.position.set(65, 0.35, -18);
    pvMat.castShadow = true;
    pvMat.receiveShadow = true;
    this.pvFallback.push(pvMat);
    this.group.add(pvMat);

    // Shot put circle + sector lines
    const shotCircle = new THREE.Mesh(new THREE.CylinderGeometry(1.07, 1.07, 0.04, 24), concreteMat);
    shotCircle.position.set(22, 0.01, -36.5);
    shotCircle.receiveShadow = true;
    this.group.add(shotCircle);

    const lineWhite = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5, side: THREE.DoubleSide });
    for (const ang of [-0.3, 0.3]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(24, 0.08), lineWhite);
      strip.rotation.x = -Math.PI / 2;
      strip.rotation.z = -ang;
      strip.position.set(22 + Math.cos(ang) * 12, 0.008, -36.5 + Math.sin(ang) * 12);
      this.group.add(strip);
    }
  }

  setTreesVisible(visible: boolean): void {
    this.trees.visible = visible;
  }

  setRubberColor(hex: number): void {
    this.trackMat.color.setHex(hex);
  }
}
