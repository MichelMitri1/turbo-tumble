/**
 * Blood on the ground as a liquid film, not as stickers.
 *
 * Everything that lands on a level surface — pools fed by dripping wounds, the spatter of a drop,
 * a body smeared across the floor — is kept as a kernel (a soft footprint with a thickness) and
 * never thrown away. Each frame the kernels are added up into a floor-space thickness map around the
 * camera (and a coarse one for the whole map), and every static surface's own shader reads it: thin
 * films tint the floor, thick ones are opaque, glossy liquid with a meniscus at the edge (normals
 * from the thickness gradient) and a Fresnel sheen; overlapping pools merge like a liquid does. Blood
 * dries over minutes — dark red to brown, gloss to matte, thin stains first.
 */
import * as THREE from 'three';

/** One instanced set of kernels of a kind (pool / textured stamp), growable. */
class Kernels {
  readonly geo = new THREE.InstancedBufferGeometry();
  readonly mesh: THREE.Mesh;
  private cap = 0;
  n = 0;
  private A!: THREE.InstancedBufferAttribute;
  private B!: THREE.InstancedBufferAttribute;
  private C!: THREE.InstancedBufferAttribute;
  constructor(mat: THREE.ShaderMaterial, cap = 512) {
    const q = new THREE.PlaneGeometry(2, 2);
    this.geo.index = q.index;
    this.geo.setAttribute('position', q.getAttribute('position'));
    this.grow(cap);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }
  private grow(cap: number): void {
    const mk = (old?: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      if (old) (a.array as Float32Array).set(old.array as Float32Array);
      return a;
    };
    this.A = mk(this.A);
    this.B = mk(this.B);
    this.C = mk(this.C);
    this.geo.setAttribute('aA', this.A);
    this.geo.setAttribute('aB', this.B);
    this.geo.setAttribute('aC', this.C);
    this.cap = cap;
  }
  /** (x, y, z, rot), (half sizes sx, sz, thickness mm, seed), (born, fed, tile, dry time). */
  add(a: number[], b: number[], c: number[]): number {
    if (this.n >= this.cap) this.grow(this.cap * 2);
    const i = this.n++;
    this.set(i, a, b, c);
    this.geo.instanceCount = this.n;
    return i;
  }
  set(i: number, a: number[] | null, b: number[] | null, c: number[] | null): void {
    if (a) (this.A.array as Float32Array).set(a, i * 4);
    if (b) (this.B.array as Float32Array).set(b, i * 4);
    if (c) (this.C.array as Float32Array).set(c, i * 4);
    this.A.needsUpdate = this.B.needsUpdate = this.C.needsUpdate = true;
  }
  clear(): void {
    this.n = 0;
    this.geo.instanceCount = 0;
  }
}

const KERNEL_VS = /* glsl */ `
attribute vec4 aA, aB, aC;
uniform vec4 uWin;
uniform float uTime, uTexel;
varying vec2 vQ;
varying vec4 vB;
varying float vY, vDry, vTile;
void main() {
  vQ = position.xy;
  vB = aB;
  // A kernel smaller than the map's texels could fall between texel centres and vanish (a drop seen
  // through the coarser maps): pad it to a texel and thin it to roughly keep its volume.
  vec2 hs = max(aB.xy, vec2(uTexel * 0.9));
  vB.z *= sqrt((aB.x * aB.y) / (hs.x * hs.y));
  vB.xy = hs;
  vY = aA.y;
  vTile = aC.z;
  vDry = clamp((uTime - aC.y) / aC.w, 0.0, 1.0);
  float c = cos(aA.w), s = sin(aA.w);
  vec2 l = position.xy * hs;
  vec2 w = aA.xz + vec2(c * l.x - s * l.y, s * l.x + c * l.y);
  gl_Position = vec4((w - uWin.xy) / uWin.z * 2.0 - 1.0, 0.0, 1.0);
}`;
/**
 * A pool: flat-topped with a thin meniscus at the edge (surface tension holds blood up ~1.5 mm, the
 * edge rounds off over ~1 cm of floor whatever the pool's size), lobed outline (blood never spreads
 * in a circle). Pools also go to A (pool depth only), so decals can tell pooled blood from stains.
 */
const POOL_FS = /* glsl */ `
varying vec2 vQ;
varying vec4 vB;
varying float vY, vDry, vTile;
void main() {
  float r = length(vQ);
  float a = atan(vQ.y, vQ.x);
  float sd = vB.w * 37.0;
  float lob = 0.5 + 0.5 * (0.5 * sin(3.0 * a + sd) + 0.32 * sin(5.0 * a + sd * 1.7) + 0.18 * sin(8.0 * a + sd * 2.3));
  float R = 1.0 - 0.22 * lob;
  float rim = min(0.6 * R, 0.011 / max(vB.x, 1e-4));
  float e = clamp((R - r) / rim, 0.0, 1.0);
  // Meniscus: a circular-ish shoulder (steep at the contact line, flat on top).
  float t = vB.z * sqrt(e * (2.0 - e));
  if (t <= 0.0) discard;
  gl_FragColor = vec4(t, t * vY, t * vDry, t);
}`;
/**
 * A stamp from a texture atlas (2×2 tiles): spatter, smears. Spatter drops are little domes of
 * liquid (they go to A like pools); a smear is a stain (A = 0).
 */
const STAMP_FS = /* glsl */ `
uniform sampler2D uAtlas;
uniform float uBead;
varying vec2 vQ;
varying vec4 vB;
varying float vY, vDry, vTile;
void main() {
  vec2 uv = (vQ * 0.5 + 0.5) * 0.5 + vec2(mod(vTile, 2.0), floor(vTile / 2.0)) * 0.5;
  float al = texture2D(uAtlas, uv).a;
  float t = vB.z * al;
  if (t <= 0.002) discard;
  gl_FragColor = vec4(t, t * vY, t * vDry, t * uBead);
}`;

export interface FieldPool {
  p: THREE.Vector3;
  vol: number;
  r: number;
  seed: number;
  fed: number;
  idx: number;
  lobes: { i: number; a: number; d: number; k: number }[];
  lobeAcc: number;
  dirty: boolean;
}

// Thickness maps: a fine one just ahead of the camera (6.25 mm texels), a mid one (1.25 cm), the whole map (2048).
// Window sizes are whole numbers of texels per snap step so moving the window never resamples.
const RES = 2048,
  FAR = 2048,
  NEAR_SIZE = 12.8,
  NEAR_SNAP = 1.6,
  MID_SIZE = 25.6,
  MID_SNAP = 3.2,
  CELL = 0.5;
/** Display thickness of a pool kernel (mm). */
const POOL_H = 1.6;

function atlas(canvases: HTMLCanvasElement[]): THREE.CanvasTexture {
  const s = canvases[0]!.width;
  const c = document.createElement('canvas');
  c.width = c.height = s * 2;
  const g = c.getContext('2d')!;
  canvases.slice(0, 4).forEach((cv, i) => g.drawImage(cv, (i % 2) * s, Math.floor(i / 2) * s));
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  return t;
}

export class BloodField {
  private near: THREE.WebGLRenderTarget;
  private mid: THREE.WebGLRenderTarget;
  private far: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private pools: Kernels;
  private spatter: Kernels;
  private smears: Kernels;
  private win = new THREE.Vector4(0, 0, NEAR_SIZE, 0);
  private time = { value: 0 };
  private texel = { value: 0.01 };
  private poolList: FieldPool[] = [];
  private hash = new Map<number, FieldPool[]>();
  /** Bumped on every change; each map remembers the version it last drew. */
  private ver = 1;
  private drawn = { near: 0, mid: 0, far: 0 };
  private nearAt = -1;
  private midAt = -1;
  private farAt = -1;
  private nearKey = '';
  private midKey = '';
  // What wet blood mirrors: the room, captured once from its middle (box-projected in the shader).
  private env = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private cubeCam = new THREE.CubeCamera(0.05, 500, this.env);
  private envFrom: { scene: THREE.Scene; keep: THREE.Object3D } | null = null;
  /** Uniforms read by the patched surface shaders. */
  readonly uniforms = {
    uBwNear: { value: null as THREE.Texture | null },
    uBwMid: { value: null as THREE.Texture | null },
    uBwFar: { value: null as THREE.Texture | null },
    uBwNearWin: { value: new THREE.Vector4(0, 0, NEAR_SIZE, 0) },
    uBwMidWin: { value: new THREE.Vector4(0, 0, MID_SIZE, 0) },
    uBwFarWin: { value: new THREE.Vector4(-80, -80, 160, 0) },
    uBwSky: { value: new THREE.Color(0.42, 0.43, 0.46) },
    uBwEnv: { value: null as THREE.CubeTexture | null },
    uBwEnvOn: { value: 0 },
    uBwBoxMin: { value: new THREE.Vector3(-1e4, -1e4, -1e4) },
    uBwBoxMax: { value: new THREE.Vector3(1e4, 1e4, 1e4) },
    uBwProbe: { value: new THREE.Vector3() },
  };

  constructor(spatterCanvases: HTMLCanvasElement[], smearCanvases: HTMLCanvasElement[]) {
    const rt = (s: number): THREE.WebGLRenderTarget =>
      new THREE.WebGLRenderTarget(s, s, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
    this.near = rt(RES);
    this.mid = rt(RES);
    this.far = rt(FAR);
    this.uniforms.uBwNear.value = this.near.texture;
    this.uniforms.uBwMid.value = this.mid.texture;
    this.uniforms.uBwFar.value = this.far.texture;
    const mat = (fs: string, tex?: THREE.Texture, bead = 1): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        vertexShader: KERNEL_VS,
        fragmentShader: fs,
        uniforms: { uWin: { value: this.win }, uTime: this.time, uTexel: this.texel, uAtlas: { value: tex ?? null }, uBead: { value: bead } },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      });
    this.pools = new Kernels(mat(POOL_FS), 256);
    this.spatter = new Kernels(mat(STAMP_FS, atlas(spatterCanvases)), 1024);
    this.smears = new Kernels(mat(STAMP_FS, atlas(smearCanvases), 0), 512);
    this.scene.add(this.smears.mesh, this.spatter.mesh, this.pools.mesh);
  }

  /**
   * The map: its bounds (the whole-map window, and the box the reflections are projected onto), the
   * fallback colour reflected in wet blood, and the scene to capture the reflections from (only
   * `keep` and lights are drawn into it — not bodies or blood).
   */
  setWorld(box: THREE.Box3, outdoor: boolean, scene?: THREE.Scene, keep?: THREE.Object3D): void {
    const he = Math.max(10, Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z));
    const s = Math.min(400, he * 2 + 4);
    this.uniforms.uBwFarWin.value.set(-s / 2, -s / 2, s, 0);
    this.uniforms.uBwSky.value.set(...((outdoor ? [0.5, 0.58, 0.7] : [0.42, 0.43, 0.46]) as [number, number, number]));
    const c = box.getCenter(new THREE.Vector3());
    const probe = new THREE.Vector3(c.x, Math.max(box.min.y + 0.5, Math.min(box.max.y - 0.3, box.min.y + 1.6)), c.z);
    this.uniforms.uBwProbe.value.copy(probe);
    if (outdoor) {
      this.uniforms.uBwBoxMin.value.set(-1e4, -1e4, -1e4);
      this.uniforms.uBwBoxMax.value.set(1e4, 1e4, 1e4);
    } else {
      this.uniforms.uBwBoxMin.value.copy(box.min);
      this.uniforms.uBwBoxMax.value.copy(box.max);
    }
    this.cubeCam.position.copy(probe);
    this.cubeCam.updateMatrixWorld(true);
    this.envFrom = scene && keep ? { scene, keep } : null;
    this.uniforms.uBwEnvOn.value = 0;
  }

  /** Capture the room into the reflection cube (once per map). */
  private captureEnv(renderer: THREE.WebGLRenderer): void {
    const { scene, keep } = this.envFrom!;
    this.envFrom = null;
    const hidden: THREE.Object3D[] = [];
    for (const o of scene.children) {
      if (o === keep || (o as THREE.Light).isLight || !o.visible) continue;
      o.visible = false;
      hidden.push(o);
    }
    // (The floors read the cube themselves: unbind it while it's being drawn.)
    this.uniforms.uBwEnv.value = null;
    const auto = renderer.autoClear;
    renderer.autoClear = true;
    this.cubeCam.update(renderer, scene);
    renderer.autoClear = auto;
    for (const o of hidden) o.visible = true;
    this.uniforms.uBwEnv.value = this.env.texture;
    this.uniforms.uBwEnvOn.value = 1;
  }

  private key(x: number, z: number): number {
    return (Math.floor(x / CELL) + 4096) * 8192 + (Math.floor(z / CELL) + 4096);
  }

  /** The pool covering this point (centre within reach), if any. */
  private find(p: THREE.Vector3, reach: number): FieldPool | null {
    let best: FieldPool | null = null,
      bd = 1e9;
    const n = Math.ceil(1.5 / CELL);
    const cx = Math.floor(p.x / CELL),
      cz = Math.floor(p.z / CELL);
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) {
        const list = this.hash.get((cx + i + 4096) * 8192 + (cz + j + 4096));
        if (!list) continue;
        for (const pl of list) {
          if (Math.abs(pl.p.y - p.y) > 0.08) continue;
          const d = Math.hypot(pl.p.x - p.x, pl.p.z - p.z);
          // (By the size it's spreading to: blood poured next to a pool still filling runs into it.)
          if (d < Math.max(pl.r, this.eqR(pl.vol)) * reach + this.reachPad && d < bd) {
            best = pl;
            bd = d;
          }
        }
      }
    return best;
  }

  private reachPad = 0.03;

  private eqR(vol: number): number {
    // A ~1.8 mm film (ml → m³); small amounts bead up thicker.
    return Math.min(1.6, Math.sqrt(vol / 1e6 / (Math.PI * 0.0018)) + Math.min(0.012, vol * 0.003));
  }

  /** Blood arriving at a level spot (ml): feeds the pool there, or starts one. */
  pour(p: THREE.Vector3, vol: number, t: number): FieldPool {
    // (Touching the edge of the pool there — its rim plus this drop's own spread — joins it.)
    this.reachPad = 0.01 + this.eqR(vol) * 0.8;
    let pl = this.find(p, 1);
    this.reachPad = 0.03;
    if (!pl) {
      pl = { p: p.clone(), vol: 0, r: 0.004, seed: Math.random(), fed: t, idx: -1, lobes: [], lobeAcc: 0, dirty: true };
      pl.idx = this.pools.add([p.x, p.y, p.z, Math.random() * 6.28], [0.004, 0.004, POOL_H, pl.seed], [t, t, 0, 240]);
      this.poolList.push(pl);
      const k = this.key(p.x, p.z);
      (this.hash.get(k) ?? this.hash.set(k, []).get(k)!).push(pl);
    }
    pl.vol += vol;
    pl.fed = t;
    pl.dirty = true;
    // Blood landing off-centre drags the pool a little that way.
    const w = Math.min(0.12, vol / (pl.vol + 1e-6));
    pl.p.x += (p.x - pl.p.x) * w;
    pl.p.z += (p.z - pl.p.z) * w;
    // A growing pool doesn't stay round: it pushes out lobes (rivulets) here and there.
    pl.lobeAcc += vol;
    const R = this.eqR(pl.vol);
    if (R > 0.05 && pl.lobes.length < 7 && pl.lobeAcc > 6 + pl.vol * 0.12) {
      pl.lobeAcc = 0;
      const a = Math.random() * Math.PI * 2;
      const lobe = { i: this.pools.add([pl.p.x, pl.p.y, pl.p.z, Math.random() * 6.28], [0.004, 0.004, POOL_H, Math.random()], [t, t, 0, 240]), a, d: 0.55 + Math.random() * 0.35, k: 0.3 + Math.random() * 0.3 };
      pl.lobes.push(lobe);
    }
    this.ver++;
    return pl;
  }

  /** How much pooled blood is under a point (0…1). */
  poolAt(p: THREE.Vector3): number {
    const pl = this.find(p, 0.85);
    if (!pl) return 0;
    const d = Math.hypot(pl.p.x - p.x, pl.p.z - p.z);
    return Math.min(1, (1 - d / (pl.r * 0.85 + 1e-6)) * 1.5) * Math.min(1, pl.vol / 60);
  }

  /** How many stamps already cover each ~4 cm cell (a spot soaked already doesn't need more). */
  private cover = new Map<number, number>();

  /**
   * A stamp: spatter (a splat texture) or a smear, size in m (half extents), rot about y. Returns
   * false when the spot is already covered (nothing new to show — keeps storage bounded by area).
   */
  stamp(kind: 'spatter' | 'smear', p: THREE.Vector3, sx: number, sz: number, rot: number, thick: number, tile: number, t: number): boolean {
    const c = kind === 'spatter' ? 0.04 : 0.05;
    const ck = (Math.floor(p.x / c) + 65536) * 131072 + (Math.floor(p.z / c) + 65536) + (kind === 'smear' ? 0.5 : 0);
    const nc = this.cover.get(ck) ?? 0;
    if (nc >= (kind === 'spatter' ? 2 : 3) || (kind === 'spatter' && this.poolAt(p) > 0.6)) return false;
    this.cover.set(ck, nc + 1);
    const k = kind === 'spatter' ? this.spatter : this.smears;
    // (Spatter / smears are thin films: they dry in a minute or two.)
    k.add([p.x, p.y, p.z, rot], [sx, sz, thick, Math.random()], [t, t, tile, kind === 'spatter' ? 70 : 100]);
    this.ver++;
    return true;
  }

  /** Spread the pools that are still filling. */
  update(dt: number, t: number): void {
    this.time.value = t;
    for (const pl of this.poolList) {
      if (!pl.dirty) continue;
      const R = this.eqR(pl.vol);
      // Blood is viscous: a pool takes a moment to spread to its size.
      pl.r += (R - pl.r) * Math.min(1, dt * 1.6);
      if (Math.abs(R - pl.r) < 0.0005) pl.dirty = false;
      this.pools.set(pl.idx, [pl.p.x, pl.p.y, pl.p.z, pl.seed * 6.28], [pl.r, pl.r, POOL_H, pl.seed], [-1, pl.fed, 0, 120 + pl.r * 600]);
      for (const lb of pl.lobes) {
        const d = pl.r * lb.d,
          s = pl.r * lb.k;
        this.pools.set(lb.i, [pl.p.x + Math.cos(lb.a) * d, pl.p.y, pl.p.z + Math.sin(lb.a) * d, lb.a], [s * 1.5, s, POOL_H * 0.9, lb.k], [-1, pl.fed, 0, 100 + s * 600]);
      }
      this.ver++;
    }
  }

  /** Redraw the thickness maps when something changed or the view moved (and now and then as blood dries). */
  render(renderer: THREE.WebGLRenderer, camPos: THREE.Vector3, camFwd: THREE.Vector3): void {
    const t = this.time.value;
    const snap = (v: number, k: number): number => Math.round(v / k) * k;
    const nx = snap(camPos.x + camFwd.x * 4, NEAR_SNAP),
      nz = snap(camPos.z + camFwd.z * 4, NEAR_SNAP);
    const mx = snap(camPos.x + camFwd.x * 8, MID_SNAP),
      mz = snap(camPos.z + camFwd.z * 8, MID_SNAP);
    const nk = `${nx},${nz}`,
      mk = `${mx},${mz}`;
    const nearDue = nk !== this.nearKey || (this.ver !== this.drawn.near && t - this.nearAt > 1 / 45) || t - this.nearAt > 0.5;
    const midDue = mk !== this.midKey || (this.ver !== this.drawn.mid && t - this.midAt > 0.15) || t - this.midAt > 1;
    const farDue = (this.ver !== this.drawn.far && t - this.farAt > 0.4) || t - this.farAt > 2 || this.farAt < 0;
    if (this.envFrom) this.captureEnv(renderer);
    if (!nearDue && !midDue && !farDue) return;
    const prevRT = renderer.getRenderTarget();
    const prevClear = renderer.getClearColor(new THREE.Color());
    const prevA = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    const draw = (rt: THREE.WebGLRenderTarget, x0: number, z0: number, s: number): void => {
      this.win.set(x0, z0, s, 0);
      this.texel.value = s / rt.width;
      renderer.setRenderTarget(rt);
      renderer.clear(true, false, false);
      if (this.pools.n + this.spatter.n + this.smears.n) renderer.render(this.scene, this.cam);
    };
    if (nearDue) {
      const x0 = nx - NEAR_SIZE / 2,
        z0 = nz - NEAR_SIZE / 2;
      draw(this.near, x0, z0, NEAR_SIZE);
      this.uniforms.uBwNearWin.value.set(x0, z0, NEAR_SIZE, 0);
      this.nearAt = t;
      this.nearKey = nk;
      this.drawn.near = this.ver;
    }
    if (midDue) {
      const x0 = mx - MID_SIZE / 2,
        z0 = mz - MID_SIZE / 2;
      draw(this.mid, x0, z0, MID_SIZE);
      this.uniforms.uBwMidWin.value.set(x0, z0, MID_SIZE, 0);
      this.midAt = t;
      this.midKey = mk;
      this.drawn.mid = this.ver;
    }
    if (farDue) {
      const w = this.uniforms.uBwFarWin.value;
      draw(this.far, w.x, w.y, w.z);
      this.farAt = t;
      this.drawn.far = this.ver;
    }
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(prevClear, prevA);
    renderer.autoClear = prevAuto;
  }

  clear(): void {
    this.pools.clear();
    this.spatter.clear();
    this.smears.clear();
    this.poolList = [];
    this.hash.clear();
    this.cover.clear();
    this.ver++;
    this.farAt = -1;
    this.midAt = -1;
  }

  get count(): number {
    return this.pools.n + this.spatter.n + this.smears.n;
  }

  /** Make a static surface's material show the blood film (level surfaces only). */
  patch(mat: THREE.Material): void {
    if ((mat as { __bwField?: boolean }).__bwField) return;
    (mat as { __bwField?: boolean }).__bwField = true;
    const std = (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      prev?.call(mat, sh, r);
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBwW;\nvarying vec3 vBwN;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvBwW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvBwN = normalize(mat3(modelMatrix) * normal);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FLOOR_PARS)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + FLOOR_COLOR);
      if (std)
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.62, mix(0.14, 0.03, bwPool), bwWet), bwCov);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.0, bwCov);')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (bwCov > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(bwNrm, 0.0)).xyz), bwCov));')
          .replace(
            '#include <opaque_fragment>',
            `if (bwWet > 0.0) {
              // Wet blood is a mirror: Fresnel-weighted reflection of the room (box-projected cube).
              vec3 bwV = normalize(vBwW - cameraPosition);
              vec3 bwR = reflect(bwV, bwNrm);
              float bwCos = clamp(dot(-bwV, bwNrm), 0.0, 1.0);
              float bwFr = (0.045 + 0.955 * pow(1.0 - bwCos, 4.0)) * bwWet;
              vec3 bwEnvC = uBwEnvOn > 0.5 ? textureCube(uBwEnv, bwBox(vBwW, bwR)).rgb : uBwSky;
              outgoingLight = outgoingLight * (1.0 - bwFr) + bwEnvC * bwFr * 1.35;
            }
            #include <opaque_fragment>`,
          );
    };
    const key = mat.customProgramCacheKey?.bind(mat);
    mat.customProgramCacheKey = () => (key ? key() : '') + '|bwfield';
    mat.needsUpdate = true;
  }
}

const FLOOR_PARS = /* glsl */ `
uniform sampler2D uBwNear, uBwMid, uBwFar;
uniform vec4 uBwNearWin, uBwMidWin, uBwFarWin;
uniform vec3 uBwSky, uBwBoxMin, uBwBoxMax, uBwProbe;
uniform samplerCube uBwEnv;
uniform float uBwEnvOn;
varying vec3 vBwW;
varying vec3 vBwN;
float bwHash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bwNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bwHash2(i), bwHash2(i + vec2(1, 0)), f.x), mix(bwHash2(i + vec2(0, 1)), bwHash2(i + vec2(1, 1)), f.x), f.y);
}
// Cubic B-spline sampling from 4 bilinear taps: no texel grid, smooth (C2) contours and slopes.
vec4 bwCubic(sampler2D tx, vec2 uv, float n) {
  vec2 st = uv * n - 0.5;
  vec2 i = floor(st);
  vec2 f = st - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 s0 = w0 + w1, s1 = w2 + w3;
  vec2 c0 = (i - 0.5 + w1 / s0) / n, c1 = (i + 1.5 + w3 / s1) / n;
  return s0.y * (s0.x * texture2D(tx, c0) + s1.x * texture2D(tx, vec2(c1.x, c0.y)))
       + s1.y * (s0.x * texture2D(tx, vec2(c0.x, c1.y)) + s1.x * texture2D(tx, c1));
}
// How far inside a window (0 at its edge → 1 a few % in).
float bwIn(vec2 u) { return smoothstep(0.0, 0.06, min(min(u.x, u.y), min(1.0 - u.x, 1.0 - u.y))); }
// The film at a floor point: the fine map near the camera, the mid one further out, then the whole map.
vec4 bwField(vec2 xz) {
  float wn = bwIn((xz - uBwNearWin.xy) / uBwNearWin.z);
  vec4 f = vec4(0.0);
  if (wn > 0.0) f = wn * bwCubic(uBwNear, (xz - uBwNearWin.xy) / uBwNearWin.z, ${RES}.0);
  if (wn < 1.0) {
    float wm = bwIn((xz - uBwMidWin.xy) / uBwMidWin.z);
    vec4 g = vec4(0.0);
    if (wm > 0.0) g = wm * bwCubic(uBwMid, (xz - uBwMidWin.xy) / uBwMidWin.z, ${RES}.0);
    if (wm < 1.0) g += (1.0 - wm) * bwCubic(uBwFar, (xz - uBwFarWin.xy) / uBwFarWin.z, ${FAR}.0);
    f += (1.0 - wn) * g;
  }
  return f;
}
// Displayed film height (mm): overlapping pools saturate instead of stacking into ridges.
// (tanh: linear for thin films, flat for anything pooled — overlapping lobes read as one level surface.)
float bwH(float t) { float x = exp(-2.0 * t / 1.1); return 1.5 * (1.0 - x) / (1.0 + x) / 0.97; }
vec3 bwBox(vec3 p, vec3 r) {
  r += vec3(1e-5);
  vec3 a = (uBwBoxMax - p) / r, b = (uBwBoxMin - p) / r;
  vec3 f = max(a, b);
  return p + r * min(min(f.x, f.y), f.z) - uBwProbe;
}
`;
const FLOOR_COLOR = /* glsl */ `
float bwCov = 0.0, bwWet = 0.0, bwPool = 0.0;
vec3 bwNrm = vec3(0.0, 1.0, 0.0);
if (vBwN.y > 0.95) {
  // A gentle, low-frequency wander of the outline (a few mm over ~10 cm) — no pixel-scale noise.
  vec2 bwXZ = vBwW.xz + (vec2(bwNoise(vBwW.xz * 9.0), bwNoise(vBwW.xz * 9.0 + 17.3)) - 0.5) * 0.008;
  vec4 bwF = bwField(bwXZ);
  if (bwF.r > 0.003 && abs(vBwW.y - bwF.g / bwF.r) < 0.05) {
    float dry = clamp(bwF.b / bwF.r, 0.0, 1.0);
    float H = bwH(bwF.r);
    // Pools and drops stand up steeply at their contact line (only stains thin out gradually): their
    // colour reaches full depth within a few mm of the edge.
    float Hc = bwH(bwF.r + 2.5 * bwF.a);
    // The contact line: a crisp, anti-aliased contour of the smooth film height.
    float aa = max(fwidth(H), 0.002);
    bwCov = smoothstep(0.045 - aa, 0.045 + aa, H);
    // Blood is a strongly absorbing, red-transmitting liquid (Beer–Lambert, light goes down and back):
    // a thin film stains the floor bright red, a pool is near-black crimson. Dried: brown, matte.
    vec3 sig = mix(vec3(0.9, 13.0, 15.0), vec3(2.6, 6.5, 8.5), dry);
    vec3 T = exp(-sig * Hc * 2.0);
    // (Oxygenated blood in room light: a saturated deep red, not brown — it only browns as it dries.)
    vec3 alb = mix(vec3(0.2, 0.0035, 0.0045), vec3(0.04, 0.011, 0.007), dry);
    // Deep pools go darker in the middle (more cells between you and the floor).
    alb *= mix(1.0, 0.5, smoothstep(0.5, 1.4, Hc) * (1.0 - dry));
    vec3 col = diffuseColor.rgb * T + alb * (1.0 - T);
    // Dried stains keep a darker ring where the edge dried first.
    col *= 1.0 - 0.45 * dry * (1.0 - smoothstep(0.045, 0.35, Hc));
    diffuseColor.rgb = mix(diffuseColor.rgb, col, bwCov);
    bwPool = smoothstep(0.3, 1.0, H);
    bwWet = bwCov * (1.0 - dry) * mix(0.6, 1.0, smoothstep(0.1, 0.8, H));
    // The liquid's surface: flat on top, curving down at the meniscus — normals from the film's gradient.
    float e = uBwNearWin.z / ${RES}.0 * 1.5;
    // (Same steep profile as the colour: a pool's top is level wherever its lobes overlap.)
    vec4 bwA = bwField(bwXZ + vec2(e, 0.0)), bwB = bwField(bwXZ - vec2(e, 0.0));
    vec4 bwC = bwField(bwXZ + vec2(0.0, e)), bwD = bwField(bwXZ - vec2(0.0, e));
    float hx = bwH(bwA.r + 2.5 * bwA.a) - bwH(bwB.r + 2.5 * bwB.a);
    float hz = bwH(bwC.r + 2.5 * bwC.a) - bwH(bwD.r + 2.5 * bwD.a);
    // (Thin stains barely have a surface of their own: weaker relief there, so no glitter.)
    float k = 0.001 / (2.0 * e) * mix(1.2, 3.0, smoothstep(0.3, 1.0, Hc));
    bwNrm = normalize(vec3(-hx * k, 1.0, -hz * k));
  }
}
`;
