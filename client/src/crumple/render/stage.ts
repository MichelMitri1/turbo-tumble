/** Sky, sun, fog, shadows and image quality. */
import * as THREE from 'three';
import type { QualityPreset } from '../settings';
import type { BuiltMap } from '../world/mapgen';

export type SkyName = 'day' | 'dusk' | 'overcast';
interface Sky {
  sunAz: number;
  sunEl: number;
  horizon: string;
  sun: string;
  sunI: number;
  hemi: number;
  ground: string;
  env: number;
  exposure: number;
}
const SKY: Record<SkyName, Sky> = {
  day: { sunAz: 3.7368, sunEl: 0.8376, horizon: '#bec7d2', sun: '#fff1dc', sunI: 3.5, hemi: 0.35, ground: '#6b6250', env: 0.85, exposure: 0.92 },
  dusk: { sunAz: 3.7981, sunEl: 0.2, horizon: '#c79c80', sun: '#ffad72', sunI: 3.0, hemi: 0.3, ground: '#6a4a38', env: 0.9, exposure: 1.02 },
  overcast: { sunAz: 3.657, sunEl: 0.6, horizon: '#a4a9b0', sun: '#e8ecf0', sunI: 1.0, hemi: 0.55, ground: '#55524c', env: 1.1, exposure: 1 },
};

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly sun = new THREE.DirectionalLight('#fff', 3);
  readonly hemi = new THREE.HemisphereLight('#cfe3ff', '#5a5040', 0.5);
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  private readonly skies = new Map<SkyName, { bg: THREE.Texture; env: THREE.Texture }>();
  private range = 52;
  /** Resolution factor chosen by the frame-rate guard. */
  auto = 1;
  private preset: QualityPreset;
  private slow = 0;
  private fast = 0;

  constructor(renderer: THREE.WebGLRenderer, preset: QualityPreset) {
    this.renderer = renderer;
    this.preset = preset;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.quality(preset);
  }

  quality(p: QualityPreset): void {
    this.preset = p;
    this.range = p.shadowRange;
    const sh = this.sun.shadow;
    const c = sh.camera;
    c.left = c.bottom = -p.shadowRange;
    c.right = c.top = p.shadowRange;
    c.near = 1;
    c.far = 420;
    c.updateProjectionMatrix();
    sh.normalBias = 0.022 + (p.shadowRange / p.shadow) * 0.9;
    if (sh.mapSize.x !== p.shadow) {
      sh.mapSize.set(p.shadow, p.shadow);
      sh.map?.dispose();
      sh.map = null;
    }
    this.auto = 1;
    this.resize();
  }

  resize(): void {
    const r = Math.min(devicePixelRatio || 1, this.preset.maxRatio) * this.preset.scale * this.auto;
    if (Math.abs(this.renderer.getPixelRatio() - r) > 0.001) this.renderer.setPixelRatio(r);
    this.renderer.setSize(innerWidth, innerHeight);
  }

  /** Give up resolution, in steps, while frames keep coming late; win it back slowly. */
  guard(frameMs: number, on: boolean): void {
    if (!on) {
      if (this.auto !== 1) {
        this.auto = 1;
        this.resize();
      }
      return;
    }
    this.slow = frameMs > 19.5 ? this.slow + 1 : Math.max(0, this.slow - 2);
    this.fast = frameMs < 17.2 ? this.fast + 1 : 0;
    if (this.slow > 70 && this.auto > 0.6) {
      this.auto = Math.max(0.6, this.auto - 0.1);
      this.slow = 0;
      this.resize();
    } else if (this.fast > 900 && this.auto < 1) {
      this.auto = Math.min(1, this.auto + 0.1);
      this.fast = 0;
      this.resize();
    }
  }

  async setSky(name: SkyName, map: BuiltMap | null): Promise<void> {
    let e = this.skies.get(name);
    if (!e) {
      const bg = await new THREE.TextureLoader().loadAsync(`/assets/fps/sky/${name}.webp`);
      bg.mapping = THREE.EquirectangularReflectionMapping;
      bg.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.PMREMGenerator(this.renderer);
      e = { bg, env: pm.fromEquirectangular(bg).texture };
      pm.dispose();
      this.skies.set(name, e);
    }
    const s = SKY[name];
    this.scene.background = e.bg;
    this.scene.environment = e.env;
    this.scene.environmentIntensity = s.env;
    this.renderer.toneMappingExposure = s.exposure;
    const az = s.sunAz - Math.PI;
    this.sunDir.set(Math.cos(az) * Math.cos(s.sunEl), Math.sin(s.sunEl), Math.sin(az) * Math.cos(s.sunEl)).normalize();
    this.sun.color.set(s.sun);
    this.sun.intensity = s.sunI;
    this.hemi.intensity = s.hemi;
    this.hemi.groundColor.set(s.ground);
    const fog = map?.def.fog;
    this.scene.fog = new THREE.Fog(s.horizon, fog?.[1] ?? 400, fog?.[2] ?? 2500);
  }

  /** Aim the shadow map a little ahead of a camera's subject, in whole texels so edges don't crawl. */
  aim(x: number, y: number, z: number, cam: THREE.Camera): void {
    const f = FWD.set(0, 0, -1).applyQuaternion(cam.quaternion);
    f.y = 0;
    f.normalize();
    P.set(x + f.x * this.range * 0.45, y, z + f.z * this.range * 0.45);
    const t = (this.range * 2) / this.preset.shadow;
    R.crossVectors(UP, this.sunDir).normalize();
    U.crossVectors(this.sunDir, R).normalize();
    const a = P.dot(R),
      b = P.dot(U);
    P.addScaledVector(R, Math.round(a / t) * t - a).addScaledVector(U, Math.round(b / t) * t - b);
    this.sun.target.position.copy(P);
    this.sun.position.copy(P).addScaledVector(this.sunDir, 200);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }
}
const P = new THREE.Vector3(),
  FWD = new THREE.Vector3(),
  R = new THREE.Vector3(),
  U = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0);
