import * as THREE from 'three';
import { School } from '../game/data';

export type KitStyle = 'aero' | 'tristripe' | 'velocity' | 'apex';

const jerseyCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates high-resolution 1024x512 UV-mapped collegiate track singlet textures.
 * Layout matches tools/blender/build_athlete_v2.py planar Singlet UVs:
 *   - Left half  [0..512,   0..512] = FRONT of singlet
 *   - Right half [512..1024, 0..512] = BACK of singlet
 * All kit designs are original fictional designs inspired by pro/NCAA Nike (aero),
 * Adidas (tristripe), New Balance (velocity), and Under Armour/Brooks (apex) singlets.
 */
export function getJerseyTexture(
  school: School,
  bibNumber: number,
  maxAnisotropy = 8
): THREE.CanvasTexture {
  const key = `${school.id}:${bibNumber}`;
  const cached = jerseyCache.get(key);
  if (cached) return cached;

  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const primary = school.primary;
  const secondary = school.secondary;
  const inkOnPrimary = isLightColor(primary) ? '#11151b' : '#f7f8fa';
  const wordmark = school.wordmark || school.name.toUpperCase();
  const kit: KitStyle = school.kitStyle;

  // Base fill
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, W, H);

  // Subtle athletic knit micro-dot mesh weave
  ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
  for (let y = 0; y < H; y += 6) {
    const off = (y / 6) % 2 === 0 ? 0 : 3;
    for (let x = off; x < W; x += 6) {
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle vertical sheen gradient
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.12)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Paint FRONT (x=0..512) and BACK (x=512..1024) kit geometry
  drawKitPanel(ctx, 0, 512, H, kit, primary, secondary, inkOnPrimary);
  drawKitPanel(ctx, 512, 512, H, kit, primary, secondary, inkOnPrimary);

  // Subtle contrast neck/armhole trim along top and edges
  ctx.fillStyle = secondary;
  ctx.fillRect(0, 0, W, 16);
  ctx.fillRect(0, H - 14, W, 14);

  // --- FRONT GRAPHICS (x: 0..512, center=256) ---
  // Small stylized brand-inspired emblem on right chest (viewer's left: ~158)
  drawKitEmblem(ctx, 168, 128, kit, secondary);

  // Collegiate arched / bold chest wordmark
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#00000055';
  const fontSize = wordmark.length > 10 ? 44 : 54;
  ctx.font = `900 ${fontSize}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(wordmark, 256, 200);
  ctx.fillStyle = inkOnPrimary;
  ctx.fillText(wordmark, 256, 197);
  ctx.lineWidth = 3;
  ctx.strokeStyle = secondary;
  ctx.strokeText(wordmark, 256, 197);
  ctx.restore();

  // Pinned NCFA Race Bib on lower front chest (cleanly below wordmark & away from neckline)
  const bx = 176;
  const by = 292;
  const bw = 160;
  const bh = 116;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(bx + 3, by + 4, bw, bh);
  ctx.fillStyle = '#f8f7f2';
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = '#d4d4cc';
  ctx.lineWidth = 3;
  ctx.strokeRect(bx + 2, by + 2, bw - 4, bh - 4);
  // Colored top strip on bib
  ctx.fillStyle = primary;
  ctx.fillRect(bx + 2, by + 2, bw - 4, 24);
  ctx.fillStyle = '#fff';
  ctx.font = '900 15px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NCFA CHAMPIONSHIPS', bx + bw / 2, by + 14);
  // Big bib number
  ctx.fillStyle = '#111418';
  ctx.font = '900 66px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(String(bibNumber), bx + bw / 2, by + 78);
  // School sub-line
  ctx.fillStyle = '#4a5058';
  ctx.font = '800 12px Arial, sans-serif';
  ctx.fillText(school.abbr + ' • 2027', bx + bw / 2, by + 114);
  // Corner safety pins
  ctx.fillStyle = '#8b929a';
  for (const [px, py] of [
    [bx + 10, by + 10],
    [bx + bw - 10, by + 10],
    [bx + 10, by + bh - 10],
    [bx + bw - 10, by + bh - 10],
  ]) {
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // --- BACK GRAPHICS (x: 512..1024, center=768) ---
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = secondary;
  ctx.font = '900 30px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(school.abbr, 768, 128);
  ctx.fillStyle = inkOnPrimary;
  ctx.font = '900 165px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(String(bibNumber), 768, 286);
  ctx.lineWidth = 4;
  ctx.strokeStyle = secondary;
  ctx.strokeText(String(bibNumber), 768, 286);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  // glTF UV origin is top-left, so flipY=false puts wordmark at chest & bib at lower torso right-side-up!
  tex.flipY = false;
  tex.needsUpdate = true;
  jerseyCache.set(key, tex);
  return tex;
}

function drawKitPanel(
  ctx: CanvasRenderingContext2D,
  ox: number,
  w: number,
  h: number,
  kit: KitStyle,
  _primary: string,
  secondary: string,
  _ink: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, 0, w, h);
  ctx.clip();

  if (kit === 'aero') {
    // Nike Pro Elite / Oregon-inspired sweeping curved speed wing & aero slashes
    ctx.fillStyle = secondary;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(ox, h * 0.62);
    ctx.quadraticCurveTo(ox + w * 0.35, h * 0.42, ox + w, h * 0.25);
    ctx.lineTo(ox + w, h * 0.31);
    ctx.quadraticCurveTo(ox + w * 0.38, h * 0.49, ox, h * 0.72);
    ctx.closePath();
    ctx.fill();

    // Subtle secondary diagonal speed-lines
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 6; i++) {
      const y = 70 + i * 62;
      ctx.beginPath();
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + w, y - 55);
      ctx.lineTo(ox + w, y - 44);
      ctx.lineTo(ox, y + 11);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (kit === 'tristripe') {
    // Adidas collegiate-inspired triple vertical racing stripes down both flanks
    ctx.fillStyle = secondary;
    for (const base of [ox + 26, ox + w - 82]) {
      ctx.fillRect(base, 0, 12, h);
      ctx.fillRect(base + 20, 0, 12, h);
      ctx.fillRect(base + 40, 0, 12, h);
    }
    // Crisp shoulder accent block
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox, 0, w, 78);
    ctx.globalAlpha = 1;
  } else if (kit === 'velocity') {
    // New Balance-inspired dynamic angled diagonal speed-chevron blocking
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox + w * 0.42, 0);
    ctx.lineTo(ox + w * 0.18, h);
    ctx.lineTo(ox, h);
    ctx.closePath();
    ctx.globalAlpha = 0.85;
    ctx.fill();

    ctx.fillStyle = '#000000';
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.moveTo(ox + w * 0.45, 0);
    ctx.lineTo(ox + w * 0.56, 0);
    ctx.lineTo(ox + w * 0.32, h);
    ctx.lineTo(ox + w * 0.21, h);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  } else {
    // Apex (Under Armour / Brooks-inspired) bold chest band + yoke contrast
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(ox, 0, w, 108);
    ctx.fillStyle = secondary;
    ctx.fillRect(ox, 102, w, 14);
    ctx.fillRect(ox, 232, w, 10);
  }

  ctx.restore();
}

function drawKitEmblem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  kit: KitStyle,
  color: string
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  if (kit === 'aero') {
    // Stylized original speed swoosh arc
    ctx.beginPath();
    ctx.moveTo(x - 22, y - 6);
    ctx.quadraticCurveTo(x - 10, y + 18, x + 28, y - 10);
    ctx.quadraticCurveTo(x - 4, y + 8, x - 22, y - 6);
    ctx.closePath();
    ctx.fill();
  } else if (kit === 'tristripe') {
    // Three slanted speed bars
    ctx.beginPath();
    ctx.moveTo(x - 16, y + 10); ctx.lineTo(x - 10, y + 2); ctx.lineTo(x - 2, y + 10); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - 4, y + 10); ctx.lineTo(x + 2, y - 4); ctx.lineTo(x + 10, y + 10); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 8, y + 10); ctx.lineTo(x + 14, y - 11); ctx.lineTo(x + 22, y + 10); ctx.closePath(); ctx.fill();
  } else if (kit === 'velocity') {
    // Bold italic 'NB'-inspired velocity glyph
    ctx.font = 'italic 900 26px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VX', x + 2, y + 2);
  } else {
    // Geometric diamond shield
    ctx.beginPath();
    ctx.moveTo(x, y - 14);
    ctx.lineTo(x + 14, y);
    ctx.lineTo(x, y + 14);
    ctx.lineTo(x - 14, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function isLightColor(hex: string): boolean {
  const c = new THREE.Color(hex);
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return lum > 0.62;
}
