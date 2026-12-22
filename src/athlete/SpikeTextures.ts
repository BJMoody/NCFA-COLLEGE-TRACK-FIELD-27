import * as THREE from 'three';

export type SpikeModelId =
  | 'maxfly2'
  | 'dragonfly2'
  | 'victory2'
  | 'sp4'
  | 'ambition'
  | 'md500';

export interface SpikeModelMeta {
  id: SpikeModelId;
  label: string;
  brandInspired: string;
  kind: 'sprint' | 'mid' | 'distance';
}

export const SPIKE_MODELS: readonly SpikeModelMeta[] = [
  { id: 'maxfly2', label: 'Maxfly 2 (Air Sprint)', brandInspired: 'Aero Sprint', kind: 'sprint' },
  { id: 'dragonfly2', label: 'Dragonfly 2 Elite', brandInspired: 'Aero Distance', kind: 'distance' },
  { id: 'victory2', label: 'Victory 2 (Mid-Dist)', brandInspired: 'Aero Mid', kind: 'mid' },
  { id: 'sp4', label: 'Prime SP4 (Sprint)', brandInspired: 'Tri-Stripe Sprint', kind: 'sprint' },
  { id: 'ambition', label: 'Ambition (Mid-Dist)', brandInspired: 'Tri-Stripe Mid', kind: 'mid' },
  { id: 'md500', label: 'MD-500 / MD-X', brandInspired: 'Velocity Mid', kind: 'mid' },
];

export const SPRINT_SPIKE_IDS: readonly SpikeModelId[] = ['maxfly2', 'sp4', 'victory2'];
export const DISTANCE_SPIKE_IDS: readonly SpikeModelId[] = ['dragonfly2', 'victory2', 'ambition', 'md500'];

const spikeCache = new Map<SpikeModelId, THREE.CanvasTexture>();

/**
 * Generates crisp 512x256 side-profile track spike textures matching
 * tools/blender/build_athlete_v2.py shoe UVs (u: 0=heel -> 1=toe, v: 0=sole -> 1=collar).
 */
export function getSpikeTexture(id: SpikeModelId, maxAnisotropy = 8): THREE.CanvasTexture {
  const cached = spikeCache.get(id);
  if (cached) return cached;

  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Base colorway & design per iconic pro spike
  if (id === 'maxfly2') {
    // Volt / Hyper Pink / White knit with translucent turquoise forefoot air-pod
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#f5f6f8');
    grad.addColorStop(0.55, '#fff4ec');
    grad.addColorStop(1, '#ff4d6d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(0,0,0,0.08)');
    // Forefoot translucent Air-Pod window
    ctx.fillStyle = '#18d4e8';
    ctx.fillRect(250, 178, 168, 42);
    ctx.strokeStyle = '#0a5e6b';
    ctx.lineWidth = 4;
    ctx.strokeRect(250, 178, 168, 42);
    // Heel collar trim + speed swoosh
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, 130, 56);
    drawSpeedSwoosh(ctx, 130, 118, 250, '#ff2d55', '#111418');
    // Carbon plate midsole line
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 220, W, 36);
  } else if (id === 'dragonfly2') {
    // Proto White / Total Orange / Black featherweight distance spike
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
    // Black speed heel
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, 95, 70);
    drawSpeedSwoosh(ctx, 120, 112, 270, '#111418', '#ff5a1f');
    ctx.fillStyle = '#ff5a1f';
    ctx.fillRect(0, 224, W, 32);
  } else if (id === 'victory2') {
    // Mint / Volt / Obsidian mid-distance spike with dual forefoot pods
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#0f1722');
    grad.addColorStop(0.5, '#19c29c');
    grad.addColorStop(1, '#d8ff2e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(0,0,0,0.09)');
    // Dual air-pod chambers
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(245, 180, 74, 34);
    ctx.fillRect(334, 180, 74, 34);
    drawSpeedSwoosh(ctx, 110, 115, 250, '#ffffff', '#0b131e');
    ctx.fillStyle = '#0d131a';
    ctx.fillRect(0, 220, W, 36);
  } else if (id === 'sp4') {
    // Prime SP4: Core Black / Lucid Lemon / Cloud White with sharp triple diagonal stripes
    ctx.fillStyle = '#12151a';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(255,255,255,0.06)');
    // Lucid Lemon forefoot glow
    ctx.fillStyle = '#d4ff24';
    ctx.beginPath();
    ctx.moveTo(270, 225);
    ctx.lineTo(W, 130);
    ctx.lineTo(W, 225);
    ctx.closePath();
    ctx.fill();
    // Crisp triple diagonal side stripes
    ctx.fillStyle = '#ffffff';
    for (const ox of [150, 200, 250]) {
      ctx.beginPath();
      ctx.moveTo(ox, 195);
      ctx.lineTo(ox + 34, 65);
      ctx.lineTo(ox + 60, 65);
      ctx.lineTo(ox + 26, 195);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#d4ff24';
    ctx.fillRect(0, 220, W, 36);
  } else if (id === 'ambition') {
    // Adizero Ambition: Solar Red / Cloud White / Core Black triple stripes
    ctx.fillStyle = '#e62e2d';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(0,0,0,0.09)');
    // Black sculpted collar & heel
    ctx.fillStyle = '#14161a';
    ctx.fillRect(0, 0, 120, 92);
    // Triple white speed stripes
    ctx.fillStyle = '#f8f9fb';
    for (const ox of [165, 212, 259]) {
      ctx.beginPath();
      ctx.moveTo(ox, 198);
      ctx.lineTo(ox + 28, 72);
      ctx.lineTo(ox + 52, 72);
      ctx.lineTo(ox + 24, 198);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 220, W, 36);
  } else {
    // MD-500 / MD-X: Crisp White / Cobalt Blue / Crimson chevron
    ctx.fillStyle = '#f4f6f9';
    ctx.fillRect(0, 0, W, H);
    drawKnitMesh(ctx, W, H, 'rgba(15,35,75,0.06)');
    // Cobalt blue midsole heel wrap
    ctx.fillStyle = '#1850b8';
    ctx.beginPath();
    ctx.moveTo(0, 120);
    ctx.lineTo(290, 175);
    ctx.lineTo(W, 195);
    ctx.lineTo(W, 228);
    ctx.lineTo(0, 228);
    ctx.closePath();
    ctx.fill();
    // Crimson speed chevron emblem
    ctx.fillStyle = '#d92338';
    ctx.font = 'italic 900 72px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VX', 265, 118);
    ctx.fillStyle = '#141820';
    ctx.fillRect(0, 224, W, 32);
  }

  // Laces detail strip across vamp
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(150 + i * 28, 12 + i * 6, 12, 22);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.flipY = false;
  tex.needsUpdate = true;
  spikeCache.set(id, tex);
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

function drawSpeedSwoosh(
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
