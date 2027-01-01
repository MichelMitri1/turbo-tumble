/** Sky, sun, fog, shadows and image quality. */
import * as THREE from 'three';
import type { QualityPreset } from '../settings';
import type { BuiltMap } from '../world/mapgen';
import { beforeTone, patchShaders } from './atmosphere';

export type SkyName = 'day' | 'morning' | 'golden' | 'dusk' | 'overcast' | 'winter';
interface Sky {
  /** Where the sun is in the picture, and how high the light comes from. */
  sunAz: number;
  sunEl: number;
  horizon: string;
  sun: string;
  sunI: number;
  hemi: number;
  ground: string;
  env: number;
  exposure: number;
  /** How far lit windows and lamps show, 0 … 1. */
  lamps: number;
}
const SKY: Record<SkyName, Sky> = {
  day: { sunAz: 3.7398, sunEl: 0.8376, horizon: '#b6c0cf', sun: '#fff1dc', sunI: 3.6, hemi: 0.3, ground: '#6b6250', env: 0.8, exposure: 0.9, lamps: 0 },
  morning: { sunAz: 4.0037, sunEl: 0.5, horizon: '#c2d0d8', sun: '#ffe6c2', sunI: 3.7, hemi: 0.25, ground: '#66604e', env: 0.85, exposure: 0.92, lamps: 0 },
  golden: { sunAz: 4.0098, sunEl: 0.33, horizon: '#c6d2d2', sun: '#ffc78a', sunI: 4.1, hemi: 0.22, ground: '#6a5038', env: 0.85, exposure: 0.95, lamps: 0.15 },
  dusk: { sunAz: 3.8196, sunEl: 0.2, horizon: '#96999a', sun: '#ff9d62', sunI: 2.5, hemi: 0.22, ground: '#5a4538', env: 0.8, exposure: 0.95, lamps: 0.85 },
  overcast: { sunAz: 2.936, sunEl: 0.8, horizon: '#868280', sun: '#e8ecf0', sunI: 0.9, hemi: 0.5, ground: '#55524c', env: 1.25, exposure: 1.05, lamps: 0.45 },
  winter: { sunAz: 3.7644, sunEl: 0.3, horizon: '#bdb5a8', sun: '#ffd9ae', sunI: 3.0, hemi: 0.3, ground: '#8b8f98', env: 0.9, exposure: 0.88, lamps: 0.3 },
};
/** What the light menu offers besides the map's own sky. */
export const LIGHTS: [string, string][] = [['auto', 'As designed'], ['day', 'Day'], ['golden', 'Golden hour'], ['dusk', 'Dusk'], ['overcast', 'Overcast']];
/** Lit windows and lamps, 0 by day … 1 (shared by every material that glows). */
export const uLamps = { value: 0 };

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly sun = new THREE.DirectionalLight('#fff', 3);
  /** Gives no light of its own: it carries the sun's shadow map of the whole country. */
  readonly far = new THREE.DirectionalLight('#fff', 0);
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
    patchShaders();
    this.renderer = renderer;
    this.preset = preset;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.info.autoReset = false;
    this.scene.add(this.sun, this.sun.target, this.far, this.far.target, this.hemi);
    this.far.castShadow = true;
    this.far.shadow.autoUpdate = false;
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
    const big = p.shadow >= 2048 && p.lod >= 1 ? 4096 : 2048;
    const far = this.far.shadow;
    if (far.mapSize.x !== big) {
      far.mapSize.set(big, big);
      far.map?.dispose();
      far.map = null;
    }
    this.farSoon = true;
    this.auto = 1;
    this.resize();
  }

  /** The big shadow map is out of date. */
  farSoon = false;
  private size = 2000;
  private low = 0;
  private high = 200;
  /** Draw the shadows of the whole map again: needed when it is loaded and when the sun moves. */
  private aimFar(): void {
    const d = this.sunDir,
      c = this.far.shadow.camera;
    const flat = Math.hypot(d.x, d.z) || 1;
    const half = (this.size / 2) * ((Math.abs(d.x) + Math.abs(d.z)) / flat),
      tall = (this.high - this.low) / 2;
    const up = half * d.y + tall * flat + 5,
      deep = half * flat + tall * d.y + 5;
    c.left = -half;
    c.right = half;
    c.top = up;
    c.bottom = -up;
    c.near = 1;
    c.far = deep * 2 + 2;
    c.updateProjectionMatrix();
    this.far.target.position.set(0, (this.low + this.high) / 2, 0);
    this.far.position.copy(this.far.target.position).addScaledVector(d, deep + 1);
    this.far.target.updateMatrixWorld();
    this.far.updateMatrixWorld();
    const sh = this.far.shadow,
      texel = (half * 2) / sh.mapSize.x;
    sh.normalBias = 0.6 + texel * 0.9;
    sh.bias = -(0.5 + texel * 0.8) / c.far;
    // Read by the shader: how far towards the sun the sharp map reaches.
    sh.radius = 185 / c.far;
    sh.needsUpdate = true;
  }
  /** Before the first view of a frame. `proxies` shows or hides what only casts far shadows. */
  freshen(proxies: (on: boolean) => void, draw: () => void): void {
    if (!this.farSoon) return draw();
    this.farSoon = false;
    this.aimFar();
    proxies(true);
    draw();
    proxies(false);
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
      const bg = await new THREE.TextureLoader().loadAsync(`/assets/crumple/world/sky-${name}.webp`);
      bg.mapping = THREE.EquirectangularReflectionMapping;
      bg.colorSpace = THREE.SRGBColorSpace;
      const pm = new THREE.PMREMGenerator(this.renderer);
      e = { bg, env: pm.fromEquirectangular(bg).texture };
      pm.dispose();
      this.skies.set(name, e);
    }
    const s = SKY[name];
    // The map may turn the sky, so that the light falls where it was composed to.
    const turn = map?.def.sunTurn ?? 0;
    this.scene.background = e.bg;
    this.scene.backgroundRotation.set(0, turn, 0);
    this.scene.environment = e.env;
    this.scene.environmentRotation.set(0, turn, 0);
    this.scene.environmentIntensity = s.env;
    this.renderer.toneMappingExposure = s.exposure;
    const az = s.sunAz - Math.PI - turn;
    this.sunDir.set(Math.cos(az) * Math.cos(s.sunEl), Math.sin(s.sunEl), Math.sin(az) * Math.cos(s.sunEl)).normalize();
    this.sun.color.set(s.sun);
    this.sun.intensity = s.sunI;
    this.hemi.intensity = s.hemi;
    this.hemi.groundColor.set(s.ground);
    uLamps.value = s.lamps;
    this.lamps = s.lamps;
    const fog = map?.def.haze;
    this.scene.fog = new THREE.Fog(beforeTone(s.horizon, s.exposure), fog?.[0] ?? 0, fog?.[1] ?? 2500);
    if (map) {
      const h = map.hf.h;
      let lo = 1e9,
        hi = -1e9;
      for (let i = 0; i < h.length; i += 7) {
        if (h[i]! < lo) lo = h[i]!;
        if (h[i]! > hi) hi = h[i]!;
      }
      this.size = map.hf.size;
      this.low = lo;
      this.high = hi + 60;
    }
    this.farSoon = true;
  }
  /** How dark it is: 0 by day … 1. */
  lamps = 0;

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
