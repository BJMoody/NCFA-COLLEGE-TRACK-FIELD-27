import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { LightingPreset } from '../game/data';
import { Renderer } from './Renderer';

export class Lighting {
  readonly sky: Sky;
  readonly keyLight: THREE.DirectionalLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly stars: THREE.Points;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private keyDir = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
  private currentPreset: LightingPreset = 'afternoon';

  constructor(private readonly scene: THREE.Scene, private readonly gfx: Renderer) {
    this.pmrem = new THREE.PMREMGenerator(gfx.renderer);
    this.pmrem.compileEquirectangularShader();

    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    this.scene.add(this.sky);

    // Key sun / floodlight
    this.keyLight = new THREE.DirectionalLight(0xfff1dc, 3.0);
    this.keyLight.castShadow = gfx.quality.shadowsEnabled;
    const sz = gfx.quality.shadowSize;
    this.keyLight.shadow.mapSize.set(sz, sz);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 220;
    const frust = gfx.quality.tier === 'ultra' ? 28 : 22;
    this.keyLight.shadow.camera.left = -frust;
    this.keyLight.shadow.camera.right = frust;
    this.keyLight.shadow.camera.top = frust;
    this.keyLight.shadow.camera.bottom = -frust;
    this.keyLight.shadow.bias = -0.0002;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Secondary fill light (used heavily in night finals)
    this.fillLight = new THREE.DirectionalLight(0xbcd0ff, 0.0);
    this.fillLight.position.set(-50, 60, -60);
    this.scene.add(this.fillLight);

    // Hemisphere sky/ground bounce
    this.hemiLight = new THREE.HemisphereLight(0xcfe3ff, 0x4a5d3a, 0.45);
    this.scene.add(this.hemiLight);

    // Starfield for night mode
    const starCount = 1500;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.85 + 0.12); // upper hemisphere
      const r = 680;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xe6eeff,
      size: 1.2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, starMat);
    this.stars.visible = false;
    this.scene.add(this.stars);

    this.apply('afternoon');
  }

  get preset(): LightingPreset {
    return this.currentPreset;
  }

  apply(preset: LightingPreset): void {
    this.currentPreset = preset;

    const u = this.sky.material.uniforms;
    if (preset === 'afternoon') {
      this.keyDir.set(-0.45, 0.62, 0.64).normalize();
      u['turbidity'].value = 3.5;
      u['rayleigh'].value = 1.1;
      u['mieCoefficient'].value = 0.004;
      u['mieDirectionalG'].value = 0.8;
      u['sunPosition'].value.copy(this.keyDir);

      this.sky.visible = true;
      this.stars.visible = false;
      this.scene.background = new THREE.Color(0x88b4e0);
      this.scene.fog = new THREE.Fog(0xbfd3e6, 260, 1280);

      this.keyLight.color.setHex(0xfff1dc);
      this.keyLight.intensity = 2.65;
      this.fillLight.color.setHex(0xcbe0ff);
      this.fillLight.position.set(140, 32, -95);
      this.fillLight.intensity = 0.85;
      this.hemiLight.color.setHex(0xd8e8ff);
      this.hemiLight.groundColor.setHex(0x526444);
      this.hemiLight.intensity = 0.72;
      this.scene.environmentIntensity = 0.82;

      this.gfx.setExposure(0.88);
      this.gfx.setBloom(0.14, 1.08, 0.35);
      this.bakeEnvironment();
    } else if (preset === 'golden') {
      this.keyDir.set(-0.78, 0.24, 0.58).normalize();
      u['turbidity'].value = 6.2;
      u['rayleigh'].value = 2.4;
      u['mieCoefficient'].value = 0.009;
      u['mieDirectionalG'].value = 0.84;
      u['sunPosition'].value.copy(this.keyDir);

      this.sky.visible = true;
      this.stars.visible = false;
      this.scene.background = new THREE.Color(0xdc9e6c);
      this.scene.fog = new THREE.Fog(0xd8a882, 220, 1080);

      this.keyLight.color.setHex(0xffbe7d);
      this.keyLight.intensity = 2.6;
      this.fillLight.color.setHex(0x88ace0);
      this.fillLight.position.set(120, 48, -110);
      this.fillLight.intensity = 1.05;
      this.hemiLight.color.setHex(0xffd4b0);
      this.hemiLight.groundColor.setHex(0x3f4c3f);
      this.hemiLight.intensity = 0.68;
      this.scene.environmentIntensity = 0.80;

      this.gfx.setExposure(0.90);
      this.gfx.setBloom(0.20, 1.02, 0.42);
      this.bakeEnvironment();
    } else if (preset === 'overcast') {
      // Soft diffuse championship overcast sky — balanced skin readability across all tones!
      this.keyDir.set(-0.25, 0.85, 0.45).normalize();
      u['turbidity'].value = 10.0;
      u['rayleigh'].value = 0.7;
      u['mieCoefficient'].value = 0.02;
      u['mieDirectionalG'].value = 0.55;
      u['sunPosition'].value.copy(this.keyDir);

      this.sky.visible = false;
      this.stars.visible = false;
      this.scene.background = new THREE.Color(0xa6b2be);
      this.scene.fog = new THREE.Fog(0xb2bdc8, 210, 1020);

      this.keyLight.color.setHex(0xeef2f6);
      this.keyLight.intensity = 1.75;
      this.fillLight.color.setHex(0xd4dde8);
      this.fillLight.position.set(95, 55, -80);
      this.fillLight.intensity = 1.2;
      this.hemiLight.color.setHex(0xdbe2ea);
      this.hemiLight.groundColor.setHex(0x525d4c);
      this.hemiLight.intensity = 1.05;
      this.scene.environmentIntensity = 0.78;

      this.gfx.setExposure(0.88);
      this.gfx.setBloom(0.08, 1.15, 0.30);
      this.bakeEnvironment();
    } else {
      // Night meet under stadium floodlights
      this.keyDir.set(0.2, 0.9, 0.45).normalize();
      const nightSun = new THREE.Vector3(-0.3, Math.sin(THREE.MathUtils.degToRad(-6)), -0.95).normalize();
      u['turbidity'].value = 8;
      u['rayleigh'].value = 2.0;
      u['mieCoefficient'].value = 0.005;
      u['mieDirectionalG'].value = 0.7;
      u['sunPosition'].value.copy(nightSun);

      this.sky.visible = false;
      this.stars.visible = true;
      this.scene.background = new THREE.Color(0x050914);
      this.scene.fog = new THREE.Fog(0x070d1c, 220, 1050);

      this.keyLight.color.setHex(0xeef4ff);
      this.keyLight.intensity = 2.6;
      this.fillLight.color.setHex(0xb8d0ff);
      this.fillLight.position.set(-50, 58, -62);
      this.fillLight.intensity = 0.85;
      this.hemiLight.color.setHex(0x415b8c);
      this.hemiLight.groundColor.setHex(0x1a2028);
      this.hemiLight.intensity = 0.22;
      this.scene.environmentIntensity = 0.42;

      this.gfx.setExposure(0.98);
      this.gfx.setBloom(0.46, 0.98, 0.52);
      this.bakeEnvironment();
    }

    this.updateShadowFocus(45);
  }

  private bakeEnvironment(): void {
    const envScene = new THREE.Scene();
    const skyClone = new Sky();
    skyClone.scale.setScalar(100);
    const dst = skyClone.material.uniforms;
    const src = this.sky.material.uniforms;
    dst['turbidity'].value = src['turbidity'].value;
    dst['rayleigh'].value = src['rayleigh'].value;
    dst['mieCoefficient'].value = src['mieCoefficient'].value;
    dst['mieDirectionalG'].value = src['mieDirectionalG'].value;
    dst['sunPosition'].value.copy(src['sunPosition'].value);
    envScene.add(skyClone);

    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    skyClone.geometry.dispose();
    skyClone.material.dispose();
  }

  /**
   * Keep the 22m shadow frustum centered directly on the running pack anywhere around the 400m oval.
   */
  updateShadowFocus(packX: number, packZ = 5): void {
    const cx = THREE.MathUtils.clamp(packX, -40, 155);
    const cz = THREE.MathUtils.clamp(packZ, -95, 20);
    this.keyLight.target.position.set(cx, 0, cz);
    this.keyLight.position.set(
      cx + this.keyDir.x * 80,
      this.keyDir.y * 80,
      cz + this.keyDir.z * 80
    );
    this.keyLight.target.updateMatrixWorld();
  }

  dispose(): void {
    this.envRT?.dispose();
    this.pmrem.dispose();
  }
}
