import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { QualityTier } from '../game/data';

const CinematicPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 800) },
    uDofStrength: { value: 0.0 },
    uMotionBlur: { value: 0.0 },
    uSharpen: { value: 0.0 },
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
    uniform vec2 uResolution;
    uniform float uDofStrength;
    uniform float uMotionBlur;
    uniform float uSharpen;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float distFromCenter = length(centered);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Subtle broadcast micro-contrast sharpen on PC High / Ultra
      if (uSharpen > 0.01) {
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
        vec3 sharp = col * (1.0 + 4.0 * uSharpen) - (n + s + e + w) * uSharpen;
        col = max(vec3(0.0), sharp);
      }

      // Subtle tilt-shift / broadcast depth-of-field on Drone/Title/Intro/Photo-Finish
      if (uDofStrength > 0.01) {
        float edgeMask = smoothstep(0.28, 0.76, distFromCenter) * uDofStrength;
        float rad = edgeMask * 2.5;
        if (rad > 0.15) {
          vec3 blur =
            texture2D(tDiffuse, vUv + vec2(rad, 0.0) * texel).rgb +
            texture2D(tDiffuse, vUv + vec2(-rad, 0.0) * texel).rgb +
            texture2D(tDiffuse, vUv + vec2(0.0, rad) * texel).rgb +
            texture2D(tDiffuse, vUv + vec2(0.0, -rad) * texel).rgb +
            texture2D(tDiffuse, vUv + vec2(rad, rad) * 0.7 * texel).rgb +
            texture2D(tDiffuse, vUv + vec2(-rad, -rad) * 0.7 * texel).rgb;
          col = mix(col, blur / 6.0, clamp(edgeMask * 0.68, 0.0, 0.58));
        }
      }

      // Subtle directional/radial sprint speed motion blur during peak velocity
      if (uMotionBlur > 0.01) {
        vec2 dir = centered * (uMotionBlur * 0.0085);
        vec3 mb = col * 0.44;
        mb += texture2D(tDiffuse, vUv - dir * 0.5).rgb * 0.24;
        mb += texture2D(tDiffuse, vUv - dir * 1.1).rgb * 0.18;
        mb += texture2D(tDiffuse, vUv + dir * 0.5).rgb * 0.14;
        col = mix(col, mb, smoothstep(0.08, 0.55, distFromCenter));
      }

      // Madden-grade broadcast color grade (rich blacks, natural skin highlights, zero grey wash!)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.14);
      vec3 shadows = vec3(0.962, 0.984, 1.032);
      vec3 highlights = vec3(1.038, 1.008, 0.970);
      col *= mix(shadows, highlights, clamp(luma * 1.15, 0.0, 1.0));

      // Gentle telephoto broadcast vignette
      float vig = 1.0 - dot(centered, centered) * 0.34;
      col *= clamp(vig, 0.82, 1.0);

      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

export interface QualityConfig {
  tier: QualityTier;
  shadowSize: number;
  shadowsEnabled: boolean;
  dprMax: number;
  msaaSamples: number;
  bloom: boolean;
  gtao: boolean;
  smaa: boolean;
  dof: boolean;
  motionBlur: boolean;
  sharpen: number;
  volumetrics: boolean;
  crowdCount: number;
  anisotropy: number;
  forceLod: 0 | 1 | null;
}

function normalizeTier(raw?: string | null): QualityTier | null {
  const v = raw?.toLowerCase();
  if (v === 'ultra' || v === 'high' || v === 'medium' || v === 'mobile') return v;
  if (v === 'low') return 'mobile';
  return null;
}

function detectUltraGpu(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '').toLowerCase();
    return /rtx\s*(5090|5080|4090|4080|3090)|rx\s*(7900|9070)/.test(gpu);
  } catch {
    return false;
  }
}

export function resolveQualityTier(savedTier?: string): QualityTier {
  const param = normalizeTier(new URLSearchParams(window.location.search).get('quality'));
  if (param) return param;
  const saved = normalizeTier(savedTier);
  if (saved) return saved;
  const isTouch =
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
    (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
  if (isTouch) return 'mobile';
  if (detectUltraGpu()) return 'ultra';
  return 'high';
}

export function getQualityConfig(tier: QualityTier): QualityConfig {
  if (tier === 'ultra') {
    return {
      tier,
      shadowSize: 4096,
      shadowsEnabled: true,
      dprMax: 2.0,
      msaaSamples: 0, // SMAA handles crisp AA cleanly alongside GTAO!
      bloom: true,
      gtao: true,
      smaa: true,
      dof: true,
      motionBlur: true,
      sharpen: 0.14,
      volumetrics: true,
      crowdCount: 2800,
      anisotropy: 16,
      forceLod: null,
    };
  }
  if (tier === 'mobile') {
    return {
      tier,
      shadowSize: 1024,
      shadowsEnabled: false,
      dprMax: 1.35,
      msaaSamples: 0,
      bloom: false,
      gtao: false,
      smaa: false,
      dof: false,
      motionBlur: false,
      sharpen: 0.0,
      volumetrics: false,
      crowdCount: 520,
      anisotropy: 4,
      forceLod: 1,
    };
  }
  if (tier === 'medium') {
    return {
      tier,
      shadowSize: 1024,
      shadowsEnabled: true,
      dprMax: 1.5,
      msaaSamples: 0,
      bloom: true,
      gtao: false,
      smaa: false,
      dof: false,
      motionBlur: false,
      sharpen: 0.0,
      volumetrics: true,
      crowdCount: 1100,
      anisotropy: 8,
      forceLod: null,
    };
  }
  return {
    tier: 'high',
    shadowSize: 2048,
    shadowsEnabled: true,
    dprMax: 2.0,
    msaaSamples: 0,
    bloom: true,
    gtao: false,
    smaa: true,
    dof: true,
    motionBlur: true,
    sharpen: 0.10,
    volumetrics: true,
    crowdCount: 1800,
    anisotropy: 8,
    forceLod: null,
  };
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly quality: QualityConfig;
  private composer: EffectComposer | null = null;
  private gtaoPass: GTAOPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private postPass: ShaderPass | null = null;

  constructor(canvas: HTMLCanvasElement, quality: QualityConfig) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality.tier === 'medium' || quality.tier === 'mobile',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.shadowMap.enabled = quality.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.dprMax));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  initComposer(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (!this.quality.bloom) {
      this.composer = null;
      this.gtaoPass = null;
      this.smaaPass = null;
      this.bloomPass = null;
      this.postPass = null;
      return;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: this.quality.msaaSamples,
    });
    const composer = new EffectComposer(this.renderer, rt);
    composer.addPass(new RenderPass(scene, camera));

    // Real-time GTAO ground/contact ambient occlusion on Ultra tier!
    if (this.quality.gtao) {
      try {
        const gtao = new GTAOPass(scene, camera, Math.max(256, Math.floor(w * 0.75)), Math.max(256, Math.floor(h * 0.75)));
        gtao.output = GTAOPass.OUTPUT.Default;
        gtao.blendIntensity = 0.62;
        gtao.updateGtaoMaterial({
          radius: 0.48,
          distanceExponent: 1.5,
          thickness: 1.4,
          scale: 1.1,
          samples: 12,
          distanceFallOff: 1.0,
          screenSpaceRadius: false,
        });
        composer.addPass(gtao);
        this.gtaoPass = gtao;
      } catch (err) {
        console.warn('GTAOPass unavailable, continuing without GTAO:', err);
        this.gtaoPass = null;
      }
    }

    const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.18, 0.36, 1.35);
    composer.addPass(bloom);

    // V4 PASS 2: ACES Filmic tone-mapping OutputPass executes BEFORE CinematicPostShader & SMAA
    // so HDR pixels convert cleanly to [0..1] sRGB first — zero black unsharp ringing halo on lane lines!
    composer.addPass(new OutputPass());

    const post = new ShaderPass(CinematicPostShader);
    post.uniforms.uResolution.value.set(w, h);
    post.uniforms.uSharpen.value = 0.0;
    composer.addPass(post);

    if (this.quality.smaa) {
      const smaa = new SMAAPass();
      composer.addPass(smaa);
      this.smaaPass = smaa;
    }

    this.composer = composer;
    this.bloomPass = bloom;
    this.postPass = post;
  }

  setBloom(strength: number, threshold: number, radius = 0.42): void {
    if (!this.bloomPass) return;
    this.bloomPass.strength = strength;
    this.bloomPass.threshold = threshold;
    this.bloomPass.radius = radius;
  }

  setPostEffects(dofStrength: number, motionBlur: number): void {
    if (!this.postPass) return;
    this.postPass.uniforms.uDofStrength.value = this.quality.dof ? dofStrength : 0.0;
    this.postPass.uniforms.uMotionBlur.value = this.quality.motionBlur ? motionBlur : 0.0;
  }

  setExposure(exposure: number): void {
    this.renderer.toneMappingExposure = exposure;
  }

  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.dprMax));
    this.renderer.setSize(width, height, false);
    this.composer?.setSize(width, height);
    this.gtaoPass?.setSize(Math.max(256, Math.floor(width * 0.75)), Math.max(256, Math.floor(height * 0.75)));
    this.smaaPass?.setSize(width, height);
    this.bloomPass?.setSize(width, height);
    this.postPass?.uniforms.uResolution.value.set(width, height);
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
