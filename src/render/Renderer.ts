import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { QualityTier } from '../game/data';

const BroadcastGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;
      // Subtle filmic contrast & vibrancy boost
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.10);
      // Gentle warm-highlight / cool-shadow split tone
      vec3 shadows = vec3(0.97, 0.99, 1.03);
      vec3 highlights = vec3(1.03, 1.005, 0.97);
      col *= mix(shadows, highlights, clamp(luma * 1.15, 0.0, 1.0));
      // Subtle telephoto broadcast vignette
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot(centered, centered) * 0.42;
      col *= clamp(vig, 0.78, 1.0);
      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

export interface QualityConfig {
  tier: QualityTier;
  shadowSize: number;
  bloom: boolean;
  crowdCount: number;
}

export function resolveQualityTier(): QualityTier {
  const param = new URLSearchParams(window.location.search).get('quality')?.toLowerCase();
  if (param === 'high' || param === 'medium' || param === 'low') return param;
  const isTouch =
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
    (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  return isTouch ? 'low' : 'high';
}

export function getQualityConfig(tier: QualityTier): QualityConfig {
  if (tier === 'low') return { tier, shadowSize: 1024, bloom: false, crowdCount: 650 };
  if (tier === 'medium') return { tier, shadowSize: 1024, bloom: true, crowdCount: 1100 };
  return { tier, shadowSize: 2048, bloom: true, crowdCount: 1800 };
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly quality: QualityConfig;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  constructor(canvas: HTMLCanvasElement, quality: QualityConfig) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  initComposer(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!this.quality.bloom) {
      this.composer = null;
      this.bloomPass = null;
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: this.quality.tier === 'high' ? 2 : 0,
    });
    const composer = new EffectComposer(this.renderer, rt);
    composer.addPass(new RenderPass(scene, camera));

    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.25, 0.4, 1.0);
    composer.addPass(bloom);
    composer.addPass(new ShaderPass(BroadcastGradeShader));
    composer.addPass(new OutputPass());

    this.composer = composer;
    this.bloomPass = bloom;
  }

  setBloom(strength: number, threshold: number, radius = 0.45): void {
    if (!this.bloomPass) return;
    this.bloomPass.strength = strength;
    this.bloomPass.threshold = threshold;
    this.bloomPass.radius = radius;
  }

  setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = exposure;
  }

  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.composer?.setSize(width, height);
    this.bloomPass?.setSize(width, height);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  dispose(): void {
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
