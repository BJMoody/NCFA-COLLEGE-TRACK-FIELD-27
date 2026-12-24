import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { LightingPreset } from '../game/data';
import { Renderer } from './Renderer';

export class Lighting {
  readonly sky: Sky;
  readonly keyLight: THREE.DirectionalLight;
  readonly fillLight: THREE.DirectionalLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly stars: THREE.Points;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private keyDir = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
  private rimDir = new THREE.Vector3(0.42, 0.36, -0.82).normalize();
  private currentPreset: LightingPreset = 'afternoon';

  constructor(private readonly scene: THREE.Scene, private readonly gfx: Renderer) {
    this.pmrem = new THREE.PMREMGenerator(gfx.renderer);
    this.pmrem.compileEquirectangularShader();

    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    this.scene.add(this.sky);

    // Key sun / overhead stadium floodlight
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

    // Cool/warm opposite fill light (natural ambient GI wrap)
    this.fillLight = new THREE.DirectionalLight(0xbcd0ff, 0.65);
    this.fillLight.position.set(-50, 60, -60);
    this.scene.add(this.fillLight);

    // Broadcast Rim Light (Madden / NBA 2K silhouette pop against stadium crowd & dark stands!)
    this.rimLight = new THREE.DirectionalLight(0xfff0d8, 0.95);
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);

    // Hemisphere sky/turf bounce
    this.hemiLight = new THREE.HemisphereLight(0xcfe3ff, 0x4a5d3a, 0.65);
    this.scene.add(this.hemiLight);

    // Crisp Night Starfield
    const starCount = 1800;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 0.85 + 0.12);
      const r = 680;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xe6eeff,
      size: 1.35,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.92,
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
      this.rimDir.set(0.42, 0.34, -0.82).normalize();
      u['turbidity'].value = 3.2;
      u['rayleigh'].value = 1.05;
      u['mieCoefficient'].value = 0.004;
      u['mieDirectionalG'].value = 0.82;
      u['sunPosition'].value.copy(this.keyDir);

      this.sky.visible = true;
      this.stars.visible = false;
      this.scene.background = new THREE.Color(0x80afe0);
      this.scene.fog = new THREE.Fog(0xbfd4e8, 320, 1580);

      this.keyLight.color.setHex(0xfff1dc);
      this.keyLight.intensity = 2.85;
      this.fillLight.color.setHex(0xcbe0ff);
      this.fillLight.position.set(140, 34, -95);
      this.fillLight.intensity = 0.82;
      this.rimLight.color.setHex(0xfff2d6);
      this.rimLight.intensity = 0.92;
      this.hemiLight.color.setHex(0xd8e8ff);
      this.hemiLight.groundColor.setHex(0x526444);
      this.hemiLight.intensity = 0.72;
      this.scene.environmentIntensity = 0.92;

      this.gfx.setExposure(0.92);
      this.gfx.setBloom(0.14, 1.06, 0.34);
      this.bakeStadiumEnvironment(false);
    } else if (preset === 'golden') {
      this.keyDir.set(-0.78, 0.24, 0.58).normalize();
      this.rimDir.set(0.68, 0.28, -0.68).normalize();
      u['turbidity'].value = 5.8;
      u['rayleigh'].value = 2.3;
      u['mieCoefficient'].value = 0.009;
      u['mieDirectionalG'].value = 0.84;
      u['sunPosition'].value.copy(this.keyDir);

      this.sky.visible = true;
      this.stars.visible = false;
      this.scene.background = new THREE.Color(0xdc9e6c);
      this.scene.fog = new THREE.Fog(0xd8a882, 260, 1380);

      this.keyLight.color.setHex(0xffbe7d);
      this.keyLight.intensity = 2.8;
      this.fillLight.color.setHex(0x88ace0);
      this.fillLight.position.set(120, 48, -110);
      this.fillLight.intensity = 1.05;
      this.rimLight.color.setHex(0xffc988);
      this.rimLight.intensity = 1.15;
      this.hemiLight.color.setHex(0xffd4b0);
      this.hemiLight.groundColor.setHex(0x3f4c3f);
      this.hemiLight.intensity = 0.68;
      this.scene.environmentIntensity = 0.90;

      this.gfx.setExposure(0.92);
      this.gfx.setBloom(0.20, 1.02, 0.42);
      this.bakeStadiumEnvironment(false);
    } else if (preset === 'overcast') {
      this.keyDir.set(-0.25, 0.85, 0.45).normalize();
      this.rimDir.set(0.35, 0.48, -0.80).normalize();
      u['turbidity'].value = 10.0;
      u['rayleigh'].value = 0.7;
      u['mieCoefficient'].value = 0.02;
      u['mieDirectionalG'].value = 0.55;
      u['sunPosition'].value.copy(this.keyDir);

      this.sky.visible = false;
      this.stars.visible = false;
      this.scene.background = new THREE.Color(0xa6b2be);
      this.scene.fog = new THREE.Fog(0xb2bdc8, 250, 1280);

      this.keyLight.color.setHex(0xeef2f6);
      this.keyLight.intensity = 1.85;
      this.fillLight.color.setHex(0xd4dde8);
      this.fillLight.position.set(95, 55, -80);
      this.fillLight.intensity = 1.25;
      this.rimLight.color.setHex(0xe4ebf5);
      this.rimLight.intensity = 0.65;
      this.hemiLight.color.setHex(0xdbe2ea);
      this.hemiLight.groundColor.setHex(0x525d4c);
      this.hemiLight.intensity = 1.05;
      this.scene.environmentIntensity = 0.86;

      this.gfx.setExposure(0.90);
      this.gfx.setBloom(0.08, 1.15, 0.30);
      this.bakeStadiumEnvironment(false);
    } else {
      // Primetime Night Meet under Stadium Floodlights
      this.keyDir.set(0.2, 0.9, 0.45).normalize();
      this.rimDir.set(-0.35, 0.46, -0.82).normalize();
      const nightSun = new THREE.Vector3(-0.3, Math.sin(THREE.MathUtils.degToRad(-6)), -0.95).normalize();
      u['turbidity'].value = 8;
      u['rayleigh'].value = 2.0;
      u['mieCoefficient'].value = 0.005;
      u['mieDirectionalG'].value = 0.7;
      u['sunPosition'].value.copy(nightSun);

      this.sky.visible = false;
      this.stars.visible = true;
      this.scene.background = new THREE.Color(0x060b18);
      this.scene.fog = new THREE.Fog(0x081020, 280, 1380);

      this.keyLight.color.setHex(0xf2f6ff);
      this.keyLight.intensity = 2.75;
      this.fillLight.color.setHex(0xb8d0ff);
      this.fillLight.position.set(-50, 58, -62);
      this.fillLight.intensity = 0.90;
      this.rimLight.color.setHex(0xdcebff);
      this.rimLight.intensity = 1.45; // Crisp night stadium floodlight halo around athletes!
      this.hemiLight.color.setHex(0x4a689e);
      this.hemiLight.groundColor.setHex(0x222830);
      this.hemiLight.intensity = 0.28;
      this.scene.environmentIntensity = 0.65;

      this.gfx.setExposure(1.02);
      this.gfx.setBloom(0.42, 1.00, 0.48);
      this.bakeStadiumEnvironment(true);
    }

    this.updateShadowFocus(45);
  }

  /**
   * Bake a rich miniature Stadium HDRI Light-Rig into PMREMGenerator:
   * - Sky dome + bright sun disc (day/golden) OR 6 intense overhead stadium floodlight banks (night)
   * - Lower-hemisphere turf/terracotta/stand bounce for authentic GI reflections on skin, eyes, spikes & glass towers!
   */
  private bakeStadiumEnvironment(isNight: boolean): void {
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
    if (!isNight) {
      envScene.add(skyClone);
    } else {
      envScene.background = new THREE.Color(0x0b152a);
    }

    // Lower hemisphere stadium turf + terracotta bounce disc (prevents dead black shadows on skin & glass!)
    const turfBounce = new THREE.Mesh(
      new THREE.CircleGeometry(65, 24),
      new THREE.MeshBasicMaterial({ color: isNight ? 0x1e2c22 : 0x3b5834 })
    );
    turfBounce.rotation.x = -Math.PI / 2;
    turfBounce.position.y = -4;
    envScene.add(turfBounce);

    const trackBounce = new THREE.Mesh(
      new THREE.RingGeometry(24, 34, 32),
      new THREE.MeshBasicMaterial({ color: isNight ? 0x321c18 : 0x8f3f30 })
    );
    trackBounce.rotation.x = -Math.PI / 2;
    trackBounce.position.y = -3.8;
    envScene.add(trackBounce);

    // Warm concrete grandstands bounce wall
    const standBounce = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 42, 12, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: isNight ? 0x222a3a : 0x767c82, side: THREE.BackSide })
    );
    standBounce.position.y = 2;
    envScene.add(standBounce);

    // Overhead HDR Specular Highlights (6 bright floodlight banks at night, sun disc in day)
    if (isNight) {
      const floodMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(12.0, 12.6, 14.0) });
      for (const [fx, fy, fz] of [
        [-28, 22, 18], [0, 24, 22], [28, 22, 18],
        [-28, 22, -18], [0, 24, -22], [28, 22, -18],
      ]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), floodMat);
        panel.position.set(fx, fy, fz);
        panel.lookAt(0, 0, 0);
        envScene.add(panel);
      }
    } else {
      const sunDisc = new THREE.Mesh(
        new THREE.SphereGeometry(6.5, 16, 12),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(10.0, 9.2, 7.6) })
      );
      sunDisc.position.copy(this.keyDir).multiplyScalar(68);
      envScene.add(sunDisc);
    }

    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(envScene, 0.035);
    this.scene.environment = this.envRT.texture;
    skyClone.geometry.dispose();
    skyClone.material.dispose();
  }

  /**
   * Keep the shadow frustum and broadcast rim light tightly centered on the running pack!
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

    this.rimLight.target.position.set(cx, 1.0, cz);
    this.rimLight.position.set(
      cx + this.rimDir.x * 45,
      this.rimDir.y * 45,
      cz + this.rimDir.z * 45
    );
    this.rimLight.target.updateMatrixWorld();
  }

  dispose(): void {
    this.envRT?.dispose();
    this.pmrem.dispose();
  }
}
