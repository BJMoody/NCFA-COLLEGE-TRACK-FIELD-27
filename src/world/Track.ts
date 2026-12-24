import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { EventId, LANE_WIDTH, NUM_LANES, VenueId, laneCenterZ } from '../game/data';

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

/** Build a flat rectangular quad strip in the XZ plane with world-planar Mondo UVs. */
function rectStrip(x0: number, x1: number, z0: number, z1: number, y: number, tileM = 0.95): THREE.BufferGeometry {
  const positions = new Float32Array([
    x0, y, z0,
    x1, y, z0,
    x1, y, z1,
    x0, y, z1,
  ]);
  const uvs = new Float32Array([
    x0 / tileM, z0 / tileM,
    x1 / tileM, z0 / tileM,
    x1 / tileM, z1 / tileM,
    x0 / tileM, z1 / tileM,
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
  segs = 96,
  tileM = 0.95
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
    uvs.push(ix / tileM, iz / tileM, ox / tileM, oz / tileM);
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

function makeLabelTexture(text: string, size = 256, color = '#f4f4ee'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = color;
  ctx.font = `900 ${Math.floor(size * 0.66)}px "Arial Narrow", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, size / 2 + size * 0.03);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Subtle worn chalk/rubber paint texture so painted lines blend organically into Mondo rubber. */
function makePaintTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#efefef';
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 650; i++) {
    const x = (i * 47) % s;
    const y = (i * 83) % s;
    const a = 0.04 + ((i * 29) % 10) * 0.012;
    ctx.fillStyle = `rgba(32, 26, 24, ${a.toFixed(3)})`;
    ctx.fillRect(x, y, 2, 1 + (i % 3));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft spike scuff / wear decal texture placed around start zones & turn apex. */
function makeScuffDecalTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  const g = ctx.createRadialGradient(s / 2, s / 2, 6, s / 2, s / 2, s * 0.48);
  g.addColorStop(0, 'rgba(18, 12, 12, 0.22)');
  g.addColorStop(0.55, 'rgba(20, 14, 14, 0.09)');
  g.addColorStop(1, 'rgba(20, 14, 14, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 40; i++) {
    const x = 22 + ((i * 37) % 84);
    const y = 20 + ((i * 53) % 88);
    ctx.strokeStyle = 'rgba(10, 8, 8, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 8 + (i % 6), y + ((i % 3) - 1) * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s * 0.48);
  g.addColorStop(0, 'rgba(6, 8, 12, 0.65)');
  g.addColorStop(0.55, 'rgba(6, 8, 12, 0.24)');
  g.addColorStop(1, 'rgba(6, 8, 12, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export interface BlockContactTargets {
  frontPedalWorld: THREE.Vector3;
  rearPedalWorld: THREE.Vector3;
  frontPedalNormal: THREE.Vector3;
  rearPedalNormal: THREE.Vector3;
  leftHandWorld: THREE.Vector3;
  rightHandWorld: THREE.Vector3;
  startLineWorld: THREE.Vector3;
  hipsMarksWorld: THREE.Vector3;
  hipsSetWorld: THREE.Vector3;
  heading: number;
}

export class Track {
  readonly group = new THREE.Group();
  readonly trees: THREE.InstancedMesh;
  private readonly trunks: THREE.InstancedMesh;
  private readonly outerGround: THREE.Mesh;
  private readonly trackMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  private readonly blockAnchors: THREE.Group[] = [];
  private readonly speakerAnchors: THREE.Group[] = [];
  private readonly laneWedgeAnchors: THREE.Group[] = [];
  private readonly blockFallbacks: THREE.Object3D[] = [];
  private readonly pitFallback: THREE.Object3D[] = [];
  private readonly pvFallback: THREE.Object3D[] = [];
  private readonly pennFieldGroup = new THREE.Group();
  private readonly gltfLoader = new GLTFLoader();
  private currentEventId: EventId = '100m';
  private outerTreesVisible = true;
  private venueId: VenueId = 'hayward';

  constructor(maxAniso: number, highDetailSurface = true) {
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
    const paintMap = makePaintTexture();
    paintMap.anisotropy = maxAniso;

    // Hyper-realistic Mondo synthetic rubber PBR surface
    this.trackMat = highDetailSurface
      ? new THREE.MeshPhysicalMaterial({
          color: 0xb2402f,
          map: albedoMap,
          normalMap,
          normalScale: new THREE.Vector2(0.64, 0.64),
          roughnessMap: roughMap,
          aoMap,
          aoMapIntensity: 0.60,
          roughness: 1.0,
          metalness: 0.04,
          clearcoat: 0.14,
          clearcoatRoughness: 0.54,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xb2402f,
          map: albedoMap,
          normalMap,
          normalScale: new THREE.Vector2(0.52, 0.52),
          roughnessMap: roughMap,
          aoMap,
          aoMapIntensity: 0.45,
          roughness: 1.0,
          metalness: 0.03,
          side: THREE.DoubleSide,
        });

    const apronMat = new THREE.MeshStandardMaterial({
      color: 0x454a52,
      roughness: 0.94,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    // V4 PASS 2: Crisp painted chalk lane lines (no normalMap micro-aliasing, depthWrite:true, zero black border!)
    const makeLineMat = (color: number, polyOffset = -1) =>
      new THREE.MeshStandardMaterial({
        color,
        map: paintMap,
        roughness: 0.86,
        metalness: 0.0,
        depthWrite: true,
        polygonOffset: true,
        polygonOffsetFactor: polyOffset,
        polygonOffsetUnits: polyOffset * 2,
        side: THREE.DoubleSide,
      });

    const lineMat = makeLineMat(0xd8dce0, -1);
    const greenBreakMat = makeLineMat(0x1b8d47, -3);
    const goldStaggerMat = makeLineMat(0xd4aa1e, -3);
    const blueZoneMat = makeLineMat(0x285bc4, -3);

    const staticBatches = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const addFlat = (geo: THREE.BufferGeometry, mat: THREE.Material, receive = true) => {
      if (geo.attributes.uv && !geo.attributes.uv1) {
        geo.setAttribute('uv1', geo.attributes.uv);
      }
      if (mat !== this.trackMat) {
        // Batch static painted markings by material -> 4 draw calls WITH receiveShadow=true!
        let list = staticBatches.get(mat);
        if (!list) {
          list = [];
          staticBatches.set(mat, list);
        }
        list.push(geo);
        return null;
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

    // 2. Concrete apron (outside lane 8 and 1.2m inside kerb)
    addFlat(rectStrip(-12, 127, TRACK_WIDTH, 12.5, -0.005), apronMat);
    addFlat(rectStrip(-12, 127, -1.2, 0, -0.005), apronMat);
    addFlat(arcStrip(CURVE1_CX, CURVE_CZ, CURVE_R + TRACK_WIDTH, CURVE_R + TRACK_WIDTH + 2.74, Math.PI / 2, -Math.PI / 2, -0.005, 128), apronMat);
    addFlat(arcStrip(CURVE1_CX, CURVE_CZ, CURVE_R - 1.2, CURVE_R, Math.PI / 2, -Math.PI / 2, -0.005, 128), apronMat);
    addFlat(rectStrip(CURVE2_CX, CURVE1_CX, BACK_Z - TRACK_WIDTH - 2.74, BACK_Z - TRACK_WIDTH, -0.005), apronMat);
    addFlat(rectStrip(CURVE2_CX, CURVE1_CX, BACK_Z, BACK_Z + 1.2, -0.005), apronMat);
    addFlat(arcStrip(CURVE2_CX, CURVE_CZ, CURVE_R + TRACK_WIDTH, CURVE_R + TRACK_WIDTH + 2.74, -Math.PI / 2, -Math.PI * 1.5, -0.005, 128), apronMat);
    addFlat(arcStrip(CURVE2_CX, CURVE_CZ, CURVE_R - 1.2, CURVE_R, -Math.PI / 2, -Math.PI * 1.5, -0.005, 128), apronMat);

    // 3. Lane lines (0.05m wide painted strips, matched 128 === 128 curve segments, y=0.008 -> ZERO Z-fighting!)
    const lw = 0.05;
    for (let i = 0; i <= NUM_LANES; i++) {
      const z = i * LANE_WIDTH;
      addFlat(rectStrip(-10, 125, z - lw / 2, z + lw / 2, 0.008), lineMat, true);

      const r = CURVE_R + i * LANE_WIDTH;
      addFlat(arcStrip(CURVE1_CX, CURVE_CZ, r - lw / 2, r + lw / 2, Math.PI / 2, -Math.PI / 2, 0.008, 128), lineMat, true);
      const bz = BACK_Z - i * LANE_WIDTH;
      addFlat(rectStrip(CURVE2_CX, CURVE1_CX, bz - lw / 2, bz + lw / 2, 0.008), lineMat, true);
      addFlat(arcStrip(CURVE2_CX, CURVE_CZ, r - lw / 2, r + lw / 2, -Math.PI / 2, -Math.PI * 1.5, 0.008, 128), lineMat, true);
    }

    // 10m straightaway distance tick marks along Lane 1 & Lane 8 edges
    for (let xm = 10; xm <= 90; xm += 10) {
      addFlat(rectStrip(xm - 0.018, xm + 0.018, 0.05, 0.30, 0.0042), lineMat, false);
      addFlat(rectStrip(xm - 0.018, xm + 0.018, TRACK_WIDTH - 0.30, TRACK_WIDTH - 0.05, 0.0042), lineMat, false);
    }

    // Start line (x=0) & Finish line (x=100)
    addFlat(rectStrip(-0.03, 0.03, 0, TRACK_WIDTH, 0.005), lineMat, false);
    addFlat(rectStrip(99.97, 100.03, 0, TRACK_WIDTH, 0.005), lineMat, false);

    // Subtle checkered finish strip
    const darkLineMat = makeLineMat(0x111214, -1);
    for (let k = 0; k < 16; k++) {
      if (k % 2 === 0) {
        const z0 = (k / 16) * TRACK_WIDTH;
        const z1 = ((k + 1) / 16) * TRACK_WIDTH;
        addFlat(rectStrip(100.03, 100.14, z0, z1, 0.004), darkLineMat, false);
      }
    }

    // 1. Curved waterfall start arc for 1500m / 5000m events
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

    // Helper: painted tick/arrow perpendicular to lane direction (batched!)
    const addCourseTick = (course: number, lane: number, mat: THREE.Material, thick = 0.065, widthScale = 0.92) => {
      const pt = ovalPoint(course, lane);
      const geo = new THREE.PlaneGeometry(thick, LANE_WIDTH * widthScale);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(pt.heading);
      geo.translate(pt.x, 0.0054, pt.z);
      addFlat(geo, mat, false);
      return pt;
    };

    const addExchangeTriangle = (course: number, lane: number, mat: THREE.Material, dir: 1 | -1) => {
      const pt = ovalPoint(course, lane);
      const triShape = new THREE.Shape();
      triShape.moveTo(0.28 * dir, 0);
      triShape.lineTo(-0.22 * dir, 0.24);
      triShape.lineTo(-0.22 * dir, -0.24);
      triShape.closePath();
      const geo = new THREE.ShapeGeometry(triShape);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(pt.heading);
      geo.translate(pt.x, 0.0052, pt.z);
      addFlat(geo, mat, false);
    };

    // 400m FULL TWO-TURN STAGGER START LINES (lanes 1..8) + painted lane numbers behind each stagger!
    const start400Course = (((FINISH_COURSE - 400) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const c = start400Course + oneTurnStaggerCourse(lane) * 2;
      addCourseTick(c, lane, lineMat, 0.075, 0.96);
      addCourseTick(c + 0.07, lane, goldStaggerMat, 0.04, 0.92);

      // Painted lane number 1.35m behind each 400m stagger
      const np = ovalPoint(c - 1.55, lane);
      const lTex = makeLabelTexture(String(lane), 128, '#f8fafc');
      const lPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.68, 0.68),
        new THREE.MeshBasicMaterial({ map: lTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })
      );
      lPlane.rotation.order = 'YXZ';
      lPlane.rotation.x = -Math.PI / 2;
      lPlane.rotation.y = np.heading - Math.PI / 2;
      lPlane.position.set(np.x, 0.0062, np.z);
      this.group.add(lPlane);
    }

    // 800m One-Turn Stagger start ticks (lanes 1..8)
    const start800Course = (((FINISH_COURSE - 800) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const c = start800Course + oneTurnStaggerCourse(lane);
      addCourseTick(c, lane, greenBreakMat, 0.09, 0.92);
    }

    // 4×100m YELLOW Exchange Zone Triangles (zones at 100m, 200m, 300m prior to finish)
    for (const backDist of [100, 200, 300]) {
      const zoneMid = (((FINISH_COURSE - backDist) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;
      for (let lane = 1; lane <= NUM_LANES; lane++) {
        const stag = backDist >= 200 ? oneTurnStaggerCourse(lane) : 0;
        addExchangeTriangle(zoneMid - 10 + stag, lane, goldStaggerMat, 1);
        addExchangeTriangle(zoneMid + 10 + stag, lane, goldStaggerMat, -1);
      }
    }

    // 4×400m BLUE Exchange Zone Triangles bracketing the home-straight start/finish (x=90..110 equivalent)
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      addExchangeTriangle(FINISH_COURSE - 10, lane, blueZoneMat, 1);
      addExchangeTriangle(FINISH_COURSE + 10, lane, blueZoneMat, -1);
    }

    // Green/white Turn-1 breakline across lanes 1..8
    for (const [offset, mat] of [
      [-0.045, greenBreakMat],
      [0.045, lineMat],
    ] as const) {
      const brkGeo = new THREE.BufferGeometry();
      const bVerts: number[] = [];
      const brkIdx: number[] = [];
      for (let i = 0; i < 8; i++) {
        const a = ovalPoint(BREAKLINE_COURSE + offset - 0.04, 0.5 + i);
        const b = ovalPoint(BREAKLINE_COURSE + offset + 0.04, 0.5 + i);
        const c = ovalPoint(BREAKLINE_COURSE + offset - 0.04, 1.5 + i);
        const d = ovalPoint(BREAKLINE_COURSE + offset + 0.04, 1.5 + i);
        bVerts.push(a.x, 0.006, a.z, b.x, 0.006, b.z, c.x, 0.006, c.z, d.x, 0.006, d.z);
        const k = i * 4;
        brkIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      }
      brkGeo.setAttribute('position', new THREE.Float32BufferAttribute(bVerts, 3));
      brkGeo.setIndex(brkIdx);
      brkGeo.computeVertexNormals();
      addFlat(brkGeo, mat, false);
    }

    // Subtle spike-scuff wear decals at 100m start, 400m start zone, and Turn 1 apex
    const scuffMat = new THREE.MeshBasicMaterial({
      map: makeScuffDecalTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const sc100 = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9), scuffMat);
      sc100.rotation.x = -Math.PI / 2;
      sc100.position.set(0.35, 0.0046, laneCenterZ(lane));
      this.group.add(sc100);

      const c400 = start400Course + oneTurnStaggerCourse(lane) * 2 + 0.45;
      const p400 = ovalPoint(c400, lane);
      const sc400 = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.85), scuffMat);
      sc400.rotation.order = 'YXZ';
      sc400.rotation.x = -Math.PI / 2;
      sc400.rotation.y = p400.heading;
      sc400.position.set(p400.x, 0.0046, p400.z);
      this.group.add(sc400);
    }

    // Flush batched painted markings (normalize to non-indexed so Plane + Shape + BufferGeometry merge cleanly!)
    staticBatches.forEach((geos, mat) => {
      const norm = geos.map((src) => {
        const g = src.index ? src.toNonIndexed() : src.clone();
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
        if (g.attributes.uv1) g.deleteAttribute('uv1');
        return g;
      });
      const merged = mergeGeometries(norm, false);
      for (const ng of norm) ng.dispose();
      for (const sg of geos) sg.dispose();
      if (merged) {
        const m = new THREE.Mesh(merged, mat);
        m.receiveShadow = true;
        m.renderOrder = 2;
        this.group.add(m);
      }
    });

    // GPU-INSTANCED Regulation Track Cones + Grounded Contact Shadows (2 draw calls total!)
    this.buildInstancedCones();

    // 4. Lane numbers 1..8 at Finish (x=101.5) & Start (x=-1.65)
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const numTex = makeLabelTexture(String(lane));
      const numMat = new THREE.MeshBasicMaterial({
        map: numTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const finPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), numMat);
      finPlane.rotation.x = -Math.PI / 2;
      finPlane.rotation.z = -Math.PI / 2;
      finPlane.position.set(101.5, 0.006, laneCenterZ(lane));
      this.group.add(finPlane);

      const stPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), numMat);
      stPlane.rotation.x = -Math.PI / 2;
      stPlane.rotation.z = -Math.PI / 2;
      stPlane.position.set(-1.65, 0.006, laneCenterZ(lane));
      this.group.add(stPlane);
    }

    // "100" start tick label
    const start100Tex = makeLabelTexture('100', 256);
    const start100 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.4, 0.7),
      new THREE.MeshBasicMaterial({ map: start100Tex, transparent: true, depthWrite: false })
    );
    start100.rotation.x = -Math.PI / 2;
    start100.rotation.z = -Math.PI / 2;
    start100.position.set(-2.45, 0.006, laneCenterZ(4));
    this.group.add(start100);

    // 5. Aluminum inner kerb tube along inside of oval (y=0.05, r=0.025)
    const kerbMat = new THREE.MeshStandardMaterial({ color: 0xd6dbe0, metalness: 0.85, roughness: 0.28 });
    const kerbPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const x = CURVE2_CX + (CURVE1_CX - CURVE2_CX) * (i / 16);
      kerbPts.push(new THREE.Vector3(x, 0.05, 0));
    }
    for (let i = 1; i <= 48; i++) {
      const a = Math.PI / 2 - (Math.PI * i) / 48;
      kerbPts.push(new THREE.Vector3(CURVE1_CX + Math.cos(a) * CURVE_R, 0.05, CURVE_CZ + Math.sin(a) * CURVE_R));
    }
    for (let i = 1; i <= 16; i++) {
      const x = CURVE1_CX - (CURVE1_CX - CURVE2_CX) * (i / 16);
      kerbPts.push(new THREE.Vector3(x, 0.05, BACK_Z));
    }
    for (let i = 1; i <= 48; i++) {
      const a = -Math.PI / 2 - (Math.PI * i) / 48;
      kerbPts.push(new THREE.Vector3(CURVE2_CX + Math.cos(a) * CURVE_R, 0.05, CURVE_CZ + Math.sin(a) * CURVE_R));
    }
    const kerbCurve = new THREE.CatmullRomCurve3(kerbPts, true);
    const kerbMesh = new THREE.Mesh(new THREE.TubeGeometry(kerbCurve, 220, 0.028, 8, true), kerbMat);
    kerbMesh.castShadow = true;
    kerbMesh.receiveShadow = true;
    this.group.add(kerbMesh);

    // 6. Dynamic pooled starting blocks & lane speakers (repositioned for 100m OR 400m staggers!)
    this.buildStartingBlocks();

    // 7. Infield mowed turf + field-event venues + optional Penn Relays midfield yard markings
    this.buildInfield(maxAniso, texLoader);

    // 8. Outer ground fallback (hidden when textured CityEnvironments ground is active!)
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x3a6434,
      roughness: 0.98,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    this.outerGround = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), groundMat);
    this.outerGround.rotation.x = -Math.PI / 2;
    this.outerGround.position.set(55, -0.10, -36);
    this.outerGround.receiveShadow = true;
    this.outerGround.visible = false;
    this.group.add(this.outerGround);

    // 9. Distant ring of organic multi-tier foliage trees (hidden on Franklin Field / Philadelphia!)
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
    this.trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);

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
      this.trunks.setMatrixAt(i, dummy.matrix);
      treeColor.setHex(i % 3 === 0 ? 0x24482a : i % 3 === 1 ? 0x2d5832 : 0x1f3f26);
      this.trees.setColorAt(i, treeColor);
    }
    this.trees.instanceMatrix.needsUpdate = true;
    if (this.trees.instanceColor) this.trees.instanceColor.needsUpdate = true;
    this.trunks.instanceMatrix.needsUpdate = true;
    this.group.add(this.trunks);
    this.group.add(this.trees);

    // 10. Load modular AAA GLB track & field props asynchronously
    void this.loadModularProps();
  }

  private buildInstancedCones(): void {
    // Regulation matte orange cone + white collar base merged into 1 single draw call
    const base = new THREE.BoxGeometry(0.24, 0.024, 0.24);
    base.translate(0, 0.012, 0);
    const body = new THREE.ConeGeometry(0.105, 0.27, 12);
    body.translate(0, 0.145, 0);
    const collar = new THREE.CylinderGeometry(0.056, 0.072, 0.05, 12);
    collar.translate(0, 0.19, 0);

    const baseCol = new Float32Array(base.attributes.position.count * 3).fill(0);
    const bodyCol = new Float32Array(body.attributes.position.count * 3);
    const colCol = new Float32Array(collar.attributes.position.count * 3);
    for (let i = 0; i < base.attributes.position.count; i++) {
      baseCol[i * 3] = 0.09; baseCol[i * 3 + 1] = 0.09; baseCol[i * 3 + 2] = 0.10;
    }
    for (let i = 0; i < body.attributes.position.count; i++) {
      bodyCol[i * 3] = 0.96; bodyCol[i * 3 + 1] = 0.36; bodyCol[i * 3 + 2] = 0.05;
    }
    for (let i = 0; i < collar.attributes.position.count; i++) {
      colCol[i * 3] = 0.96; colCol[i * 3 + 1] = 0.97; colCol[i * 3 + 2] = 0.98;
    }
    base.setAttribute('color', new THREE.BufferAttribute(baseCol, 3));
    body.setAttribute('color', new THREE.BufferAttribute(bodyCol, 3));
    collar.setAttribute('color', new THREE.BufferAttribute(colCol, 3));

    const coneGeo = mergeGeometries([base, body, collar], false)!;
    base.dispose(); body.dispose(); collar.dispose();

    // Collect regulation placements: both curves inner curb (every 4.5m) + breakline gate cones
    const spots: Array<{ x: number; z: number; scale: number }> = [];
    // East curve (Turn 1) inner curb
    for (let d = 2.5; d <= CURVE_ARC_LEN - 2.5; d += 4.5) {
      const pt = ovalPoint(FINISH_COURSE + d, 0.42);
      spots.push({ x: pt.x, z: pt.z, scale: 1.0 });
    }
    // West curve (Turn 2) inner curb
    for (let d = 2.5; d <= CURVE_ARC_LEN - 2.5; d += 4.5) {
      const pt = ovalPoint(BREAKLINE_COURSE + OVAL_STRAIGHT + d, 0.42);
      spots.push({ x: pt.x, z: pt.z, scale: 1.0 });
    }
    // Breakline approach inner cones + outer tall breakline marker cones
    for (let i = 0; i <= 6; i++) {
      const pt = ovalPoint(BREAKLINE_COURSE - 18 + i * 3, 0.65);
      spots.push({ x: pt.x, z: pt.z, scale: 1.0 });
    }
    for (let i = 0; i < 4; i++) {
      const pt = ovalPoint(BREAKLINE_COURSE + i * 1.4, 8.65);
      spots.push({ x: pt.x, z: pt.z, scale: 1.42 });
    }

    const coneMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78, // realistic matte plastic
      metalness: 0.02,
    });
    const coneInst = new THREE.InstancedMesh(coneGeo, coneMat, spots.length);
    coneInst.name = 'track-cones-instanced';
    coneInst.castShadow = true;
    coneInst.receiveShadow = true;

    const shadowGeo = new THREE.PlaneGeometry(0.42, 0.42);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: makeContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    const shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, spots.length);

    const dummy = new THREE.Object3D();
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      dummy.position.set(sp.x, 0.0, sp.z);
      dummy.scale.setScalar(sp.scale);
      dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
      dummy.updateMatrix();
      coneInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(sp.x, 0.006, sp.z);
      dummy.scale.setScalar(sp.scale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      shadowInst.setMatrixAt(i, dummy.matrix);
    }
    coneInst.instanceMatrix.needsUpdate = true;
    shadowInst.instanceMatrix.needsUpdate = true;
    this.group.add(shadowInst);
    this.group.add(coneInst);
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

    const [block, speaker, waterJump, ljPit, pvVenue, throwCage] = await Promise.all([
      loadOne('starting_block.glb'),
      loadOne('lane_speaker.glb'),
      loadOne('water_jump.glb'),
      loadOne('long_jump_pit.glb'),
      loadOne('pole_vault_venue.glb'),
      loadOne('throwing_cage.glb'),
    ]);

    if (block) {
      for (const f of this.blockFallbacks) f.visible = false;
      for (let i = 0; i < NUM_LANES; i++) {
        const c = block.clone(true);
        this.enableShadows(c);
        this.blockAnchors[i].add(c);
      }
    }
    if (speaker) {
      for (let i = 0; i < NUM_LANES; i++) {
        const c = speaker.clone(true);
        this.enableShadows(c);
        this.speakerAnchors[i].add(c);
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
      c.rotation.y = Math.PI;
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
      const anchor = new THREE.Group();
      anchor.name = `starting-block-lane-${lane}`;
      const spkAnchor = new THREE.Group();
      spkAnchor.name = `lane-speaker-lane-${lane}`;

      const bg = new THREE.Group();
      const rail = new THREE.Mesh(railGeo, aluMat);
      rail.position.set(-0.1, 0.02, 0);
      rail.castShadow = true;
      bg.add(rail);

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

      anchor.add(bg);
      this.blockFallbacks.push(bg);
      this.blockAnchors.push(anchor);
      this.speakerAnchors.push(spkAnchor);
      this.group.add(anchor);
      this.group.add(spkAnchor);

      // V3 NCFA Collegiate Lane-Number Wedge Block (original navy/gold aesthetic, London 2012 REF-002/010 feel!)
      const wedge = this.buildLaneWedge(lane);
      this.laneWedgeAnchors.push(wedge);
      this.group.add(wedge);
    }

    // Finish-line lane-number markers (x = 100.35m)
    for (let lane = 1; lane <= NUM_LANES; lane++) {
      const fw = this.buildLaneWedge(lane);
      fw.position.set(100.35, 0, laneCenterZ(lane) + 0.50);
      fw.rotation.y = Math.PI * 0.5;
      fw.scale.setScalar(0.82);
      this.group.add(fw);
    }

    this.setStartingBlocksForEvent('100m');
  }

  private buildLaneWedge(lane: number): THREE.Group {
    const grp = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.28, 0);
    shape.lineTo(0, 0.28);
    shape.closePath();
    const wGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.26, bevelEnabled: false });
    wGeo.translate(-0.14, 0, -0.13);
    const body = new THREE.Mesh(
      wGeo,
      new THREE.MeshStandardMaterial({ color: 0x0b2244, roughness: 0.52, metalness: 0.08 })
    );
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);

    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0b2244';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#f2c318';
    ctx.fillRect(0, 0, 128, 12);
    ctx.fillRect(0, 116, 128, 12);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 84px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(lane), 64, 68);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.25, 0.34),
      new THREE.MeshBasicMaterial({ map: tex })
    );
    face.position.set(0.01, 0.145, 0.005);
    face.rotation.order = 'YXZ';
    face.rotation.y = Math.PI / 2;
    face.rotation.x = -Math.PI / 4;
    grp.add(face);
    return grp;
  }

  /**
   * Position interactive starting blocks & lane speakers cleanly for 100m straightaway,
   * 400m staggered two-turn curves, or hide them completely for standing-start distance events!
   */
  setStartingBlocksForEvent(eventId: EventId): void {
    this.currentEventId = eventId;
    const show = eventId === '100m' || eventId === '400m';
    const start400Course = (((FINISH_COURSE - 400) % OVAL_LAP) + OVAL_LAP) % OVAL_LAP;

    for (let i = 0; i < NUM_LANES; i++) {
      const lane = i + 1;
      const ba = this.blockAnchors[i];
      const sa = this.speakerAnchors[i];
      const wa = this.laneWedgeAnchors[i];
      if (!ba || !sa) continue;
      ba.visible = show;
      sa.visible = show;
      if (wa) wa.visible = show;
      if (!show) continue;

      if (eventId === '100m') {
        ba.position.set(-0.55, 0.0, laneCenterZ(lane));
        ba.rotation.set(0, 0, 0);
        sa.position.set(-1.18, 0.0, laneCenterZ(lane));
        sa.rotation.set(0, 0, 0);
        if (wa) {
          wa.position.set(0.18, 0.0, laneCenterZ(lane) + 0.48);
          wa.rotation.set(0, Math.PI * 0.5, 0);
        }
      } else {
        const c = start400Course + oneTurnStaggerCourse(lane) * 2;
        const bp = ovalPoint(c - 0.55, lane);
        const sp = ovalPoint(c - 1.18, lane);
        const wp = ovalPoint(c + 0.18, lane + 0.4);
        ba.position.set(bp.x, 0.0, bp.z);
        ba.rotation.set(0, bp.heading, 0);
        sa.position.set(sp.x, 0.0, sp.z);
        sa.rotation.set(0, sp.heading, 0);
        if (wa) {
          wa.position.set(wp.x, 0.0, wp.z);
          wa.rotation.set(0, wp.heading + Math.PI * 0.5, 0);
        }
      }
    }
    void this.currentEventId;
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

    const shape = new THREE.Shape();
    shape.moveTo(CURVE2_CX, 0);
    shape.lineTo(CURVE1_CX, 0);
    shape.absarc(CURVE1_CX, CURVE_CZ, CURVE_R - 0.8, Math.PI / 2, -Math.PI / 2, true);
    shape.lineTo(CURVE2_CX, BACK_Z + 0.8);
    shape.absarc(CURVE2_CX, CURVE_CZ, CURVE_R - 0.8, -Math.PI / 2, Math.PI / 2, true);

    const infieldGeo = new THREE.ShapeGeometry(shape, 48);
    infieldGeo.rotateX(Math.PI / 2);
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

    // Penn Relays-style infield football yard lines & subtle center turf crest (visible at Franklin Field!)
    this.pennFieldGroup.name = 'franklin-penn-infield';
    const ylMat = new THREE.MeshBasicMaterial({ color: 0xf4f6f8, transparent: true, opacity: 0.52, depthWrite: false });
    for (let x = 22; x <= 94; x += 9) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 34), ylMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(x, -0.002, -36.5);
      this.pennFieldGroup.add(strip);
    }
    const midP = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), new THREE.MeshBasicMaterial({ color: 0x011f5b, transparent: true, opacity: 0.65, depthWrite: false }));
    midP.rotation.x = -Math.PI / 2;
    midP.position.set(58, -0.001, -36.5);
    this.pennFieldGroup.add(midP);
    this.pennFieldGroup.visible = false;
    this.group.add(this.pennFieldGroup);

    // Field events inside infield
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xd9c298, roughness: 0.96 });
    const runwayMat = new THREE.MeshStandardMaterial({ color: 0xb2402f, roughness: 0.88 });
    const matBlue = new THREE.MeshStandardMaterial({ color: 0x1652a8, roughness: 0.72 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc2c5c8, roughness: 0.9 });

    const ljRunway = new THREE.Mesh(new THREE.BoxGeometry(40, 0.02, 1.3), runwayMat);
    ljRunway.position.set(42, 0.0, -61);
    ljRunway.receiveShadow = true;
    this.group.add(ljRunway);

    const ljPit = new THREE.Mesh(new THREE.BoxGeometry(9, 0.04, 3.2), sandMat);
    ljPit.position.set(67, 0.01, -61);
    ljPit.receiveShadow = true;
    this.pitFallback.push(ljPit);
    this.group.add(ljPit);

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

  /**
   * Exact world-space pedal and start-line hand contact targets for analytical 2-bone IK
   * in BOTH 100m straightaway and all 8 staggered 400m curve lanes!
   */
  getBlockTargets(eventId: EventId, lane: number): BlockContactTargets | null {
    if (eventId !== '100m' && eventId !== '400m') return null;
    const anchor = this.blockAnchors[lane - 1];
    if (!anchor) return null;
    anchor.updateMatrixWorld(true);
    const localToWorld = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(lx, ly, lz).applyMatrix4(anchor.matrixWorld);
    const localDirToWorld = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(lx, ly, lz).applyQuaternion(anchor.quaternion).normalize();

    // Starting block anchor is at 0.55m behind the start line (+X = forward down lane).
    // Front pedal sloped ~50°, rear pedal sloped ~62° facing forward-up (+X, +Y).
    const fSlope = THREE.MathUtils.degToRad(50);
    const rSlope = THREE.MathUtils.degToRad(62);
    return {
      frontPedalWorld: localToWorld(0.10, 0.088, -0.115),
      rearPedalWorld: localToWorld(-0.19, 0.094, 0.115),
      frontPedalNormal: localDirToWorld(Math.sin(fSlope), Math.cos(fSlope), 0),
      rearPedalNormal: localDirToWorld(Math.sin(rSlope), Math.cos(rSlope), 0),
      leftHandWorld: localToWorld(0.49, 0.0, -0.21),
      rightHandWorld: localToWorld(0.49, 0.0, 0.21),
      startLineWorld: localToWorld(0.55, 0.0, 0.0),
      hipsMarksWorld: localToWorld(-0.04, 0.46, 0.0),
      hipsSetWorld: localToWorld(0.06, 0.78, 0.0),
      heading: anchor.rotation.y,
    };
  }

  setVenueMode(venueId: VenueId): void {
    this.venueId = venueId;
    this.pennFieldGroup.visible = venueId === 'franklin';
    const showTrees = this.outerTreesVisible && venueId !== 'franklin';
    this.trees.visible = showTrees;
    this.trunks.visible = showTrees;
  }

  setTreesVisible(visible: boolean): void {
    this.outerTreesVisible = visible;
    const show = visible && this.venueId !== 'franklin';
    this.trees.visible = show;
    this.trunks.visible = show;
  }

  setRubberColor(hex: number): void {
    this.trackMat.color.setHex(hex);
  }
}
