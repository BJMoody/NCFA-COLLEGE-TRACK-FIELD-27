import * as THREE from 'three';

export type SpikeModelId =
  | 'maxfly2'
  | 'victory2'
  | 'dragonfly2'
  | 'sp3'
  | 'sp4'
  | 'ambition'
  | 'avanti'
  | 'sdx'
  | 'mdx'
  | 'ldx'
  | 'md500';

export type CanonicalSpikeModelId = Exclude<SpikeModelId, 'md500'>;

export interface SpikeModelMeta {
  id: CanonicalSpikeModelId;
  label: string;
  brandInspired: string;
  kind: 'sprint' | 'mid' | 'distance';
  pinCount: number;
  plateStyle: string;
}

/**
 * Legacy save-file alias: maps old 'md500' to 'mdx'.
 */
export function resolveSpikeId(id?: SpikeModelId | string): CanonicalSpikeModelId {
  if (!id || id === 'md500') return 'mdx';
  const found = SPIKE_MODELS.find((m) => m.id === id);
  return found ? found.id : 'maxfly2';
}

export const SPIKE_MODELS: readonly SpikeModelMeta[] = [
  { id: 'maxfly2', label: 'Aero Max Sprint 2', brandInspired: 'Aero Sprint', kind: 'sprint', pinCount: 6, plateStyle: 'Full Aero' },
  { id: 'victory2', label: 'Aero Mid Air 2', brandInspired: 'Aero Mid', kind: 'mid', pinCount: 4, plateStyle: 'Dual Pod' },
  { id: 'dragonfly2', label: 'Aero Distance 2', brandInspired: 'Aero Distance', kind: 'distance', pinCount: 4, plateStyle: 'Horseshoe' },
  { id: 'sp3', label: 'Tri-Stripe SP3', brandInspired: 'Tri-Stripe Sprint', kind: 'sprint', pinCount: 6, plateStyle: 'Full Iridescent' },
  { id: 'sp4', label: 'Tri-Stripe SP4', brandInspired: 'Tri-Stripe Sprint', kind: 'sprint', pinCount: 6, plateStyle: 'Bridge Cutout' },
  { id: 'ambition', label: 'Tri-Stripe Ambition', brandInspired: 'Tri-Stripe Mid', kind: 'mid', pinCount: 5, plateStyle: 'Split Heel' },
  { id: 'avanti', label: 'Tri-Stripe Avanti', brandInspired: 'Tri-Stripe Dist', kind: 'distance', pinCount: 6, plateStyle: 'Lattice Rods' },
  { id: 'sdx', label: 'Velocity SD-X', brandInspired: 'Velocity Sprint', kind: 'sprint', pinCount: 8, plateStyle: 'Full Carbon' },
  { id: 'mdx', label: 'Velocity MD-X v3', brandInspired: 'Velocity Mid', kind: 'mid', pinCount: 6, plateStyle: 'Carbon Spine' },
  { id: 'ldx', label: 'Velocity LD-X v3', brandInspired: 'Velocity Dist', kind: 'distance', pinCount: 4, plateStyle: 'Window Rim' },
];

export const SPRINT_SPIKE_IDS: readonly CanonicalSpikeModelId[] = ['maxfly2', 'sp3', 'sp4', 'sdx'];
export const DISTANCE_SPIKE_IDS: readonly CanonicalSpikeModelId[] = [
  'dragonfly2',
  'victory2',
  'ambition',
  'avanti',
  'mdx',
  'ldx',
];

const spikeCache = new Map<CanonicalSpikeModelId, THREE.CanvasTexture>();

/**
 * Generates crisp 512x256 side-profile track spike textures for fallback mannequin
 * compatibility and UI thumbnails. Original NCFA visual identity only.
 */
export function getSpikeTexture(id: SpikeModelId, maxAnisotropy = 8): THREE.CanvasTexture {
  const cid = resolveSpikeId(id);
  const cached = spikeCache.get(cid);
  if (cached) return cached;

  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  if (cid === 'maxfly2') {
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#f5f6f8');
    grad.addColorStop(0.55, '#fff4ec');
    grad.addColorStop(1, '#ff4d6d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = '#18d4e8';
    ctx.fillRect(250, 178, 168, 42);
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, 130, 56);
    drawSpeedArc(ctx, 130, 118, 250, '#ff2d55', '#111418');
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 220, W, 36);
  } else if (cid === 'dragonfly2') {
    ctx.fillStyle = '#f6f7f9';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(20,25,35,0.07)');
    ctx.fillStyle = '#ff5a1f';
    ctx.beginPath();
    ctx.moveTo(0, 175);
    ctx.lineTo(W, 135);
    ctx.lineTo(W, 225);
    ctx.lineTo(0, 225);
    ctx.closePath();
    ctx.fill();
    drawSpeedArc(ctx, 120, 112, 270, '#111418', '#ff5a1f');
    ctx.fillStyle = '#ff5a1f';
    ctx.fillRect(0, 224, W, 32);
  } else if (cid === 'victory2') {
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#0f1722');
    grad.addColorStop(0.5, '#19c29c');
    grad.addColorStop(1, '#d8ff2e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(0,0,0,0.09)');
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(245, 180, 74, 34);
    ctx.fillRect(334, 180, 74, 34);
    drawSpeedArc(ctx, 110, 115, 250, '#ffffff', '#0b131e');
    ctx.fillStyle = '#0d131a';
    ctx.fillRect(0, 220, W, 36);
  } else if (cid === 'sp3') {
    ctx.fillStyle = '#1b2029';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(255,255,255,0.08)');
    drawTripleStripes(ctx, '#ff6b1a');
    ctx.fillStyle = '#6ee7ff';
    ctx.fillRect(0, 220, W, 36);
  } else if (cid === 'sp4') {
    ctx.fillStyle = '#12151a';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(255,255,255,0.06)');
    ctx.fillStyle = '#d4ff24';
    ctx.beginPath();
    ctx.moveTo(270, 225);
    ctx.lineTo(W, 130);
    ctx.lineTo(W, 225);
    ctx.closePath();
    ctx.fill();
    drawTripleStripes(ctx, '#ffffff');
    ctx.fillStyle = '#d4ff24';
    ctx.fillRect(0, 220, W, 36);
  } else if (cid === 'ambition') {
    ctx.fillStyle = '#e62e2d';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(0,0,0,0.09)');
    ctx.fillStyle = '#14161a';
    ctx.fillRect(0, 0, 120, 92);
    drawTripleStripes(ctx, '#f8f9fb');
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 220, W, 36);
  } else if (cid === 'avanti') {
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#eef2f6');
    grad.addColorStop(0.6, '#d9f99d');
    grad.addColorStop(1, '#10b981');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(0,0,0,0.06)');
    drawTripleStripes(ctx, '#111827');
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 222, W, 34);
  } else if (cid === 'sdx') {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(10,20,40,0.06)');
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 165, W, 55);
    drawChevronMark(ctx, '#111827');
    ctx.fillStyle = '#141820';
    ctx.fillRect(0, 220, W, 36);
  } else if (cid === 'mdx') {
    ctx.fillStyle = '#f4f6f9';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(15,35,75,0.06)');
    ctx.fillStyle = '#1850b8';
    ctx.beginPath();
    ctx.moveTo(0, 120);
    ctx.lineTo(290, 175);
    ctx.lineTo(W, 195);
    ctx.lineTo(W, 228);
    ctx.lineTo(0, 228);
    ctx.closePath();
    ctx.fill();
    drawChevronMark(ctx, '#d92338');
    ctx.fillStyle = '#141820';
    ctx.fillRect(0, 224, W, 32);
  } else {
    // ldx
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(20,25,35,0.06)');
    ctx.fillStyle = '#7c3aed';
    ctx.fillRect(0, 148, W, 72);
    ctx.fillStyle = '#f4f6f9';
    ctx.fillRect(140, 180, 160, 28);
    drawChevronMark(ctx, '#0f172a');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 222, W, 34);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(150 + i * 28, 12 + i * 6, 12, 22);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.flipY = false;
  tex.needsUpdate = true;
  spikeCache.set(cid, tex);
  return tex;
}

function drawKnitMesh(ctx: CanvasRenderingContext2D, w: number, h: number, col: string): void {
  ctx.fillStyle = col;
  for (let y = 0; y < h; y += 8) {
    const off = (y / 8) % 2 === 0 ? 0 : 4;
    for (let x = off; x < w; x += 8) {
      ctx.fillRect(x, y, 3, 2);
    }
  }
}

function drawTripleStripes(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.fillStyle = color;
  for (const ox of [150, 200, 250]) {
    ctx.beginPath();
    ctx.moveTo(ox, 195);
    ctx.lineTo(ox + 34, 65);
    ctx.lineTo(ox + 60, 65);
    ctx.lineTo(ox + 26, 195);
    ctx.closePath();
    ctx.fill();
  }
}

function drawChevronMark(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.fillStyle = color;
  ctx.font = 'italic 900 72px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VX', 265, 118);
}

function drawSpeedArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  fill: string,
  stroke: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y - 16);
  ctx.quadraticCurveTo(x + len * 0.22, y + 48, x + len, y - 22);
  ctx.quadraticCurveTo(x + len * 0.28, y + 20, x, y - 16);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}
