import * as THREE from 'three';
import { School } from '../game/data';

export type KitStyle = 'aero' | 'tristripe' | 'velocity' | 'apex';

const jerseyCache = new Map<string, THREE.CanvasTexture>();
const bibCache = new Map<string, THREE.CanvasTexture>();
const hipCache = new Map<string, THREE.CanvasTexture>();

/**
 * Generates high-resolution 1024x512 UV-mapped collegiate track singlet / crop-top textures.
 * ZERO giant football-style back numbers! Clean collegiate wordmark + speed graphics on front/back.
 * Competition numbers live on separate skinned FrontBibMesh / RearBibMesh / HipNumMesh!
 */
export function getJerseyTexture(
  school: School,
  _bibNumber = 0,
  maxAnisotropy = 8
): THREE.CanvasTexture {
  const key = `v2:${school.id}`;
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

  // Fine technical knit micro-texture (subtle, NO torn holes!)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
  for (let y = 0; y < H; y += 6) {
    const off = (y / 6) % 2 === 0 ? 0 : 3;
    for (let x = off; x < W; x += 6) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Subtle vertical sheen & tension shading
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Front & back speed graphics (original NCFA visual identity)
  drawKitPanel(ctx, 0, 512, H, kit, primary, secondary);
  drawKitPanel(ctx, 512, 512, H, kit, primary, secondary);

  // Clean bonded collar & hem trim
  ctx.fillStyle = secondary;
  ctx.fillRect(0, 0, W, 14);
  ctx.fillRect(0, H - 12, W, 12);

  // Small emblem on right chest
  drawKitEmblem(ctx, 168, 122, kit, secondary);

  // Collegiate arched/bold chest wordmark (sits cleanly above the pinned front competition bib)
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  const fontSize = wordmark.length > 10 ? 44 : 54;
  ctx.font = `900 ${fontSize}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(wordmark, 256, 186);
  ctx.fillStyle = inkOnPrimary;
  ctx.fillText(wordmark, 256, 183);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = secondary;
  ctx.strokeText(wordmark, 256, 183);
  ctx.restore();

  // Back panel: subtle collegiate wordmark / crest only (NO giant football player number!)
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = secondary;
  ctx.font = `900 32px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(school.abbr, 768, 124);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = `800 22px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText('TRACK & FIELD', 768, 158);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.flipY = false;
  tex.needsUpdate = true;
  jerseyCache.set(key, tex);
  return tex;
}

/**
 * Generates crisp pinned competition race bib texture for FrontBibMesh & RearBibMesh.
 */
export function getBibTexture(
  school: School,
  bibNumber: number,
  maxAnisotropy = 8
): THREE.CanvasTexture {
  const key = `bib:${school.id}:${bibNumber}`;
  const cached = bibCache.get(key);
  if (cached) return cached;

  const W = 512;
  const H = 360;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f6f5f0';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#d4d2c8';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, W - 12, H - 12);

  // Header band
  ctx.fillStyle = school.primary;
  ctx.fillRect(10, 10, W - 20, 68);
  ctx.fillStyle = school.secondary;
  ctx.fillRect(10, 74, W - 20, 8);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 30px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NCFA CHAMPIONSHIPS', W / 2, 44);

  // Crisp centered bib number
  ctx.fillStyle = '#11141a';
  ctx.font = '900 182px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(String(bibNumber), W / 2, 206);

  // Subtle school footer
  ctx.fillStyle = '#4a5568';
  ctx.font = '800 24px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(`${school.name.toUpperCase()}  •  2027`, W / 2, 314);

  // Corner safety pins
  ctx.fillStyle = '#8b929a';
  for (const [px, py] of [[28, 28], [W - 28, 28], [28, H - 28], [W - 28, H - 28]]) {
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#333b44';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.flipY = false;
  tex.needsUpdate = true;
  bibCache.set(key, tex);
  return tex;
}

/**
 * Generates adhesive lane hip-number sticker texture for HipNumMesh.
 */
export function getHipNumberTexture(lane: number, maxAnisotropy = 4): THREE.CanvasTexture {
  const key = `hip:${lane}`;
  const cached = hipCache.get(key);
  if (cached) return cached;

  const W = 256;
  const H = 320;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8f8f5';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#181c24';
  ctx.lineWidth = 10;
  ctx.strokeRect(6, 6, W - 12, H - 12);
  ctx.fillStyle = '#11141a';
  ctx.font = '900 210px "Arial Narrow", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(lane), W / 2, H / 2 + 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.flipY = false;
  tex.needsUpdate = true;
  hipCache.set(key, tex);
  return tex;
}

function drawKitPanel(
  ctx: CanvasRenderingContext2D,
  ox: number,
  w: number,
  h: number,
  kit: KitStyle,
  _primary: string,
  secondary: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, 0, w, h);
  ctx.clip();

  if (kit === 'aero') {
    ctx.fillStyle = secondary;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(ox, h * 0.62);
    ctx.quadraticCurveTo(ox + w * 0.35, h * 0.42, ox + w, h * 0.25);
    ctx.lineTo(ox + w, h * 0.30);
    ctx.quadraticCurveTo(ox + w * 0.38, h * 0.48, ox, h * 0.70);
    ctx.closePath();
    ctx.fill();
  } else if (kit === 'tristripe') {
    ctx.fillStyle = secondary;
    for (const base of [ox + 26, ox + w - 82]) {
      ctx.fillRect(base, 0, 12, h);
      ctx.fillRect(base + 20, 0, 12, h);
      ctx.fillRect(base + 40, 0, 12, h);
    }
  } else if (kit === 'velocity') {
    ctx.fillStyle = secondary;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox + w * 0.40, 0);
    ctx.lineTo(ox + w * 0.16, h);
    ctx.lineTo(ox, h);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(ox, 0, w, 108);
    ctx.fillStyle = secondary;
    ctx.fillRect(ox, 102, w, 12);
    ctx.fillRect(ox, 232, w, 8);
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
  if (kit === 'aero') {
    ctx.beginPath();
    ctx.moveTo(x - 22, y - 6);
    ctx.quadraticCurveTo(x - 10, y + 18, x + 28, y - 10);
    ctx.quadraticCurveTo(x - 4, y + 8, x - 22, y - 6);
    ctx.closePath();
    ctx.fill();
  } else if (kit === 'tristripe') {
    ctx.beginPath(); ctx.moveTo(x - 16, y + 10); ctx.lineTo(x - 10, y + 2); ctx.lineTo(x - 2, y + 10); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 4, y + 10); ctx.lineTo(x + 2, y - 4); ctx.lineTo(x + 10, y + 10); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x + 8, y + 10); ctx.lineTo(x + 14, y - 11); ctx.lineTo(x + 22, y + 10); ctx.closePath(); ctx.fill();
  } else if (kit === 'velocity') {
    ctx.font = 'italic 900 26px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VX', x + 2, y + 2);
  } else {
    ctx.beginPath(); ctx.moveTo(x, y - 14); ctx.lineTo(x + 14, y); ctx.lineTo(x, y + 14); ctx.lineTo(x - 14, y); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function isLightColor(hex: string): boolean {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.62;
}
