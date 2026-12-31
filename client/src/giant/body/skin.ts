/**
 * Blood on the skin. Every subject has its own paint layer (a render target laid out like the
 * body's UV atlas) that the body material composites over the skin: premultiplied blood colour in
 * RGB, coverage in A. Things paint it with brush stamps — wound holes, powder tattooing, soaked
 * blots — and "rivulets" run over it: little streams that start at wounds, orifices and drops that
 * land on the body, flow downhill over the actual surface (gravity projected onto the skin at that
 * point), leave a trail, cross onto the next body part, and drip off wherever the skin faces down
 * (fingertips, chin, elbows) or stop where it flattens out. The paint slowly darkens as it dries.
 *
 * Parts in contact with the floor smear what's on them along the ground, and pick up blood from
 * pools they're dragged through.
 */
import * as THREE from 'three';
import { PARTS, PART_INDEX, type PartId } from './anatomy';
import { ATLAS, tileRect, type BodyShape } from './body';
import type { Wound } from './physiology';

const TAU = Math.PI * 2;

export const enum Brush {
  Dot = 0,
  Splat = 1,
  Soak = 2,
  Hole = 3,
  Stipple = 4,
  Smear = 5,
  Bruise = 6,
  Torn = 7,
}

/** Fresh blood (sRGB, as stored in the paint layer) and the paint used for "actual colour" brushes. */
const FRESH = [0.5, 0.02, 0.018];
const WHITE = [1, 1, 1];

// ───────────────────────────── brushes ─────────────────────────────

function blobPath(g: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, jag: number): void {
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const rr = r * (1 - jag / 2 + Math.random() * jag);
    if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

let brushTex: THREE.CanvasTexture | null = null;
function brushes(): THREE.CanvasTexture {
  if (brushTex) return brushTex;
  const C = 256;
  const cv = document.createElement('canvas');
  cv.width = C * 4;
  cv.height = C * 2;
  const g = cv.getContext('2d')!;
  const cell = (b: number, draw: (cx: number, cy: number, r: number) => void): void => {
    g.save();
    g.beginPath();
    g.rect((b % 4) * C, Math.floor(b / 4) * C, C, C);
    g.clip();
    draw((b % 4) * C + C / 2, Math.floor(b / 4) * C + C / 2, C / 2);
    g.restore();
  };
  // Dot: a round bead with a soft edge.
  cell(Brush.Dot, (x, y, r) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 0.95);
    gr.addColorStop(0, 'rgba(235,235,235,1)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.95)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  });
  // Splat: a drop that hit the skin — irregular body, satellite droplets.
  cell(Brush.Splat, (x, y, r) => {
    g.filter = 'blur(1.5px)';
    g.fillStyle = 'rgba(230,230,230,1)';
    blobPath(g, x, y, r * 0.38, 18, 0.35);
    g.fill();
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * TAU,
        d = r * (0.42 + Math.random() * 0.45);
      g.fillStyle = `rgba(255,255,255,${0.6 + Math.random() * 0.4})`;
      g.beginPath();
      g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.015 + Math.random() * 0.05) * (1 - d / r + 0.3), 0, 7);
      g.fill();
    }
    g.filter = 'none';
  });
  // Soak: blood spread through the skin's surface, darker where it's drying at the rim.
  cell(Brush.Soak, (x, y, r) => {
    g.filter = 'blur(6px)';
    for (let i = 0; i < 5; i++) {
      g.fillStyle = 'rgba(255,255,255,0.35)';
      blobPath(g, x + (Math.random() - 0.5) * r * 0.25, y + (Math.random() - 0.5) * r * 0.25, r * (0.55 + Math.random() * 0.2), 16, 0.3);
      g.fill();
    }
    g.strokeStyle = 'rgba(150,150,150,0.5)';
    g.lineWidth = r * 0.06;
    blobPath(g, x, y, r * 0.7, 20, 0.15);
    g.stroke();
    g.filter = 'none';
  });
  // Hole: a bullet entry — black centre, dark red channel, a ring of abraded skin, a little bruising.
  cell(Brush.Hole, (x, y, r) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(8,0,0,1)');
    gr.addColorStop(0.16, 'rgba(14,1,1,1)');
    gr.addColorStop(0.28, 'rgba(70,6,5,1)');
    gr.addColorStop(0.4, 'rgba(110,35,25,0.95)');
    gr.addColorStop(0.55, 'rgba(120,45,40,0.5)');
    gr.addColorStop(0.8, 'rgba(90,40,60,0.18)');
    gr.addColorStop(1, 'rgba(90,40,60,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
    g.fillStyle = 'rgba(30,2,2,0.9)';
    blobPath(g, x, y, r * 0.2, 9, 0.45);
    g.fill();
  });
  // Stipple: powder tattooing from a close shot — burnt grains embedded in the skin.
  cell(Brush.Stipple, (x, y, r) => {
    for (let i = 0; i < 520; i++) {
      const d = r * Math.pow(Math.random(), 0.75) * 0.95,
        a = Math.random() * TAU;
      g.fillStyle = Math.random() < 0.7 ? `rgba(${30 + Math.random() * 30},${15 + Math.random() * 15},${10 + Math.random() * 10},0.9)` : 'rgba(120,20,15,0.8)';
      g.beginPath();
      g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.8 + Math.random() * 1.8, 0, 7);
      g.fill();
    }
  });
  // Smear: dragged blood — streaks along x with gaps, thinning at the ends.
  cell(Brush.Smear, (x, y, r) => {
    g.filter = 'blur(1px)';
    for (let i = 0; i < 70; i++) {
      const yy = y + (Math.random() - 0.5) * r * 1.6;
      const len = r * (0.8 + Math.random() * 1.1);
      const x0 = x - len / 2 + (Math.random() - 0.5) * r * 0.3;
      const lg = g.createLinearGradient(x0, 0, x0 + len, 0);
      const a = 0.25 + Math.random() * 0.6;
      lg.addColorStop(0, 'rgba(255,255,255,0)');
      lg.addColorStop(0.2, `rgba(240,240,240,${a})`);
      lg.addColorStop(0.75, `rgba(255,255,255,${a * 0.8})`);
      lg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = lg;
      g.fillRect(x0, yy, len, 1 + Math.random() * 6);
    }
    g.filter = 'none';
  });
  // Bruise.
  cell(Brush.Bruise, (x, y, r) => {
    g.filter = 'blur(8px)';
    for (let i = 0; i < 6; i++) {
      g.fillStyle = i < 3 ? 'rgba(80,30,70,0.35)' : 'rgba(110,40,50,0.3)';
      blobPath(g, x + (Math.random() - 0.5) * r * 0.4, y + (Math.random() - 0.5) * r * 0.4, r * (0.35 + Math.random() * 0.3), 12, 0.4);
      g.fill();
    }
    g.filter = 'none';
  });
  // Torn: an exit / laceration — ragged split skin, meat and fat showing, abraded edges.
  cell(Brush.Torn, (x, y, r) => {
    g.filter = 'blur(2px)';
    g.fillStyle = 'rgba(110,30,25,0.7)';
    blobPath(g, x, y, r * 0.62, 22, 0.55);
    g.fill();
    g.filter = 'none';
    g.fillStyle = 'rgba(60,4,4,1)';
    g.beginPath();
    const n = 13;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const rr = r * (i % 2 ? 0.2 + Math.random() * 0.12 : 0.4 + Math.random() * 0.18);
      if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.fill();
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU,
        d = Math.random() * r * 0.3;
      g.fillStyle = Math.random() < 0.25 ? 'rgba(225,200,150,0.9)' : Math.random() < 0.5 ? 'rgba(150,25,20,0.95)' : 'rgba(25,0,0,0.9)';
      blobPath(g, x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.03 + Math.random() * 0.06), 7, 0.5);
      g.fill();
    }
  });
  brushTex = new THREE.CanvasTexture(cv);
  brushTex.flipY = false;
  brushTex.generateMipmaps = true;
  brushTex.minFilter = THREE.LinearMipmapLinearFilter;
  return brushTex;
}

// ───────────────────────────── painter ─────────────────────────────

const STRIDE = 15;
const MAX_STAMPS = 4096;

/** Draws batches of brush stamps into a paint layer, and the slow "drying" darkening pass. */
class Painter {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private geo: THREE.InstancedBufferGeometry;
  private attrs: { name: string; size: number; arr: Float32Array; attr: THREE.InstancedBufferAttribute }[];
  private mesh: THREE.Mesh;
  private dry: THREE.Mesh;
  private dryMat: THREE.ShaderMaterial;
  constructor() {
    const base = new THREE.PlaneGeometry(2, 2);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    const mk = (name: string, size: number) => {
      const arr = new Float32Array(MAX_STAMPS * size);
      const attr = new THREE.InstancedBufferAttribute(arr, size);
      attr.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, attr);
      return { name, size, arr, attr };
    };
    this.attrs = [mk('iCenter', 2), mk('iBasis', 4), mk('iColor', 4), mk('iBrush', 1), mk('iTile', 4)];
    const mat = new THREE.ShaderMaterial({
      uniforms: { tBrush: { value: brushes() } },
      vertexShader: `attribute vec2 iCenter; attribute vec4 iBasis; attribute vec4 iColor; attribute float iBrush; attribute vec4 iTile;
        varying vec2 vB; varying vec2 vA; varying vec4 vC; varying vec4 vT; varying float vBr;
        void main() {
          vec2 p = iCenter + iBasis.xy * position.x + iBasis.zw * position.y;
          vA = p; vB = position.xy * 0.5 + 0.5; vC = iColor; vT = iTile; vBr = iBrush;
          gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
        }`,
      fragmentShader: `uniform sampler2D tBrush; varying vec2 vB; varying vec2 vA; varying vec4 vC; varying vec4 vT; varying float vBr;
        void main() {
          if (vA.x < vT.x || vA.y < vT.y || vA.x > vT.x + vT.z || vA.y > vT.y + vT.w) discard;
          float b = floor(vBr + 0.5);
          vec2 cell = vec2(mod(b, 4.0), floor(b / 4.0));
          vec4 t = texture2D(tBrush, (cell + clamp(vB, 0.004, 0.996)) / vec2(4.0, 2.0));
          float a = t.a * vC.a;
          gl_FragColor = vec4(vC.rgb * t.rgb * a, a);
        }`,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    // Drying: multiply the stored colour (alpha untouched) — fresh red turns dark brown-red.
    this.dryMat = new THREE.ShaderMaterial({
      uniforms: { k: { value: new THREE.Vector3(1, 1, 1) } },
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform vec3 k; void main(){ gl_FragColor = vec4(k, 1.0); }',
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.dry = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dryMat);
    this.dry.frustumCulled = false;
  }

  draw(r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, data: number[]): void {
    const prevRT = r.getRenderTarget(),
      prevAuto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(rt);
    for (let off = 0; off < data.length; off += MAX_STAMPS * STRIDE) {
      const n = Math.min(MAX_STAMPS, (data.length - off) / STRIDE);
      for (let i = 0; i < n; i++) {
        const o = off + i * STRIDE;
        let k = o;
        for (const a of this.attrs) for (let c = 0; c < a.size; c++) a.arr[i * a.size + c] = data[k++]!;
      }
      for (const a of this.attrs) {
        a.attr.needsUpdate = true;
        a.attr.clearUpdateRanges();
        a.attr.addUpdateRange(0, n * a.size);
      }
      this.geo.instanceCount = n;
      r.render(this.scene, this.cam);
    }
    r.setRenderTarget(prevRT);
    r.autoClear = prevAuto;
  }

  darken(r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget, k: THREE.Vector3): void {
    const prevRT = r.getRenderTarget(),
      prevAuto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(rt);
    this.dryMat.uniforms.k!.value.copy(k);
    this.scene.remove(this.mesh);
    this.scene.add(this.dry);
    r.render(this.scene, this.cam);
    this.scene.remove(this.dry);
    this.scene.add(this.mesh);
    r.setRenderTarget(prevRT);
    r.autoClear = prevAuto;
  }
}
let painter: Painter | null = null;

// ───────────────────────────── skin ─────────────────────────────

export interface SkinHost {
  partMatrix(part: number, out: THREE.Matrix4): THREE.Matrix4;
  readonly wounds: Wound[];
  readonly alive: boolean;
  readonly map: number;
}

/** What the skin needs from the world: floor rays, drops, pools and floor smears. */
export interface SkinWorld {
  rayDown(from: THREE.Vector3, max: number, outN: THREE.Vector3): number;
  drip(p: THREE.Vector3, v: THREE.Vector3, vol: number, owner: number): void;
  poolAt(p: THREE.Vector3): number;
  smear(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, w: number, l: number, strength: number): void;
}

interface Riv {
  part: number;
  phi: number;
  v: number;
  /** Blood left in the stream (ml). */
  vol: number;
  /** Trail width (m). */
  w: number;
  /** Metres since the last stamp. */
  acc: number;
  /** Hanging at a low point: seconds until the next drop falls. */
  hang: number;
  wig: number;
  seed: number;
  age: number;
  /** No crossing to another part until this runs out (and never straight back). */
  xfer: number;
  from: number;
}

const ADJ: number[][] = PARTS.map((p, i) => [...(p.parent ? [PART_INDEX.get(p.parent as PartId)!] : []), ...PARTS.flatMap((q, k) => (q.parent === PARTS[i]!.id ? [k] : []))]);
// The thighs sit inside the pelvis' lower rim, the abdomen's top inside the chest.
const _im = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _qi = new THREE.Quaternion(),
  _p = new THREE.Vector3(),
  _p2 = new THREE.Vector3(),
  _tp = new THREE.Vector3(),
  _tv = new THREE.Vector3(),
  _n = new THREE.Vector3(),
  _g = new THREE.Vector3(),
  _w = new THREE.Vector3(),
  _w2 = new THREE.Vector3(),
  _s = new THREE.Vector3(),
  _v = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

export class BloodSkin {
  readonly rt: THREE.WebGLRenderTarget;
  private stamps: number[] = [];
  private rivs: Riv[] = [];
  /** Liquid blood sitting on each part (ml): what gets smeared on the floor. */
  readonly wet = new Float32Array(PARTS.length);
  private dryT = 0;
  private seen = new WeakSet<Wound>();
  private flowAcc = new WeakMap<Wound, { riv: number; drop: number; soak: number }>();
  private needClear = true;
  /** Gravity in each part's body frame (this frame). */
  private grav: THREE.Vector3[] = PARTS.map(() => new THREE.Vector3(0, -1, 0));
  private mats: THREE.Matrix4[] = PARTS.map(() => new THREE.Matrix4());
  private prevC: THREE.Vector3[] = PARTS.map(() => new THREE.Vector3());
  private smearAcc = new Float32Array(PARTS.length);
  private hasPrev = false;
  /** Collision bit of the owner (drops skip their own body for a moment). */
  owner = 0;

  constructor(readonly shape: BodyShape) {
    this.rt = new THREE.WebGLRenderTarget(ATLAS * 2, ATLAS * 2, { depthBuffer: false, stencilBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.rt.texture.anisotropy = 4;
  }

  get texture(): THREE.Texture {
    return this.rt.texture;
  }

  clear(): void {
    this.needClear = true;
    this.stamps.length = 0;
    this.rivs.length = 0;
    this.wet.fill(0);
    this.seen = new WeakSet();
  }

  dispose(): void {
    this.rt.dispose();
  }

  // ── geometry helpers ──

  /** Surface tangents (m per radian of φ, m per unit v) and outward normal, body frame. */
  private frame(i: number, phi: number, v: number): { lp: number; lv: number } {
    const sh = this.shape;
    const vc = Math.min(0.997, Math.max(0.003, v));
    sh.surf(i, phi + 0.01, vc, _p);
    sh.surf(i, phi - 0.01, vc, _p2);
    _tp.subVectors(_p, _p2).divideScalar(0.02);
    sh.surf(i, phi, Math.min(1, vc + 0.004), _p);
    sh.surf(i, phi, Math.max(0, vc - 0.004), _p2);
    _tv.subVectors(_p, _p2).divideScalar(Math.min(1, vc + 0.004) - Math.max(0, vc - 0.004));
    sh.normal(i, phi, vc, _n);
    return { lp: _tp.length(), lv: _tv.length() };
  }

  /** Surface coordinates of a world point on a part (using this frame's matrices). */
  locate(i: number, world: THREE.Vector3): { phi: number; v: number; rad: number; R: number } {
    _im.copy(this.mats[i]!).invert();
    return this.shape.param(i, _v.copy(world).applyMatrix4(_im));
  }

  /** World position of a skin point. */
  worldAt(i: number, phi: number, v: number, out: THREE.Vector3): THREE.Vector3 {
    return this.shape.surf(i, phi, v, out).applyMatrix4(this.mats[i]!);
  }

  // ── painting ──

  /**
   * One brush stamp centred on (φ, v) of a part: w × h metres, rotated `ang` (radians, 0 = around
   * the part, π/2 = along it), colour rgb (premultiplied in the shader) and opacity a.
   */
  paint(i: number, phi: number, v: number, w: number, h: number, ang: number, brush: Brush, rgb: number[], a: number): void {
    const { lp, lv } = this.frame(i, phi, v);
    const t = tileRect(i);
    const sx = t.w / (TAU * Math.max(0.004, lp)),
      sy = t.h / Math.max(0.004, lv);
    const c = Math.cos(ang),
      s = Math.sin(ang);
    let Xx = c * (w / 2) * sx,
      Yx = -s * (h / 2) * sx;
    const Xy = s * (w / 2) * sy,
      Yy = c * (h / 2) * sy;
    // Near the poles of a part a stamp would wrap all the way round: cap it.
    const ex = Math.abs(Xx) + Math.abs(Yx);
    if (ex > t.w * 0.5) {
      const k = (t.w * 0.5) / ex;
      Xx *= k;
      Yx *= k;
    }
    const [cu, cv] = this.shape.uv(i, phi, v);
    const push = (du: number): void => {
      this.stamps.push(cu + du, cv, Xx, Xy, Yx, Yy, rgb[0]!, rgb[1]!, rgb[2]!, a, brush, t.x, t.y, t.w, t.h);
    };
    push(0);
    const e = Math.abs(Xx) + Math.abs(Yx);
    if (cu - e < t.x) push(t.w);
    if (cu + e > t.x + t.w) push(-t.w);
  }

  /** Paint at a world point (on part i). */
  paintAt(i: number, world: THREE.Vector3, w: number, h: number, ang: number, brush: Brush, rgb: number[], a: number): { phi: number; v: number } {
    const q = this.locate(i, world);
    const v = Math.min(1, Math.max(0, q.v));
    this.paint(i, q.phi, v, w, h, ang, brush, rgb, a);
    return { phi: q.phi, v };
  }

  /** The look of a fresh wound, painted once into the skin. */
  private paintWound(w: Wound): void {
    const q = this.shape.param(w.part, w.local);
    const v = Math.min(1, Math.max(0, q.v));
    const i = w.part;
    const rot = Math.random() * TAU;
    const cr = w.crater ?? 0;
    switch (w.kind) {
      case 'entry': {
        const d = Math.max(w.size * 1.9, cr * 2.4);
        this.paint(i, q.phi, v, d * 3.2, d * 3.2, rot, Brush.Splat, FRESH, 0.55);
        this.paint(i, q.phi, v, d, d, rot, Brush.Hole, WHITE, 1);
        const r = w.range ?? 99;
        if (r < 1.1) {
          // Powder tattooing: burnt grains spread wider the further the muzzle was.
          const s = 0.03 + r * 0.16;
          this.paint(i, q.phi, v, s, s, rot, Brush.Stipple, WHITE, Math.min(1, 1.25 - r));
        }
        if (r < 0.12) {
          // Contact / near-contact: a ring of soot and a seared muzzle mark.
          this.paint(i, q.phi, v, 0.06, 0.06, rot, Brush.Soak, [0.12, 0.1, 0.09], 0.75);
          this.paint(i, q.phi, v, d * 1.6, d * 1.6, rot, Brush.Hole, WHITE, 0.8);
        }
        break;
      }
      case 'exit': {
        const d = Math.max(w.size * 1.6, cr * 2.6);
        this.paint(i, q.phi, v, d * 2.6, d * 2.6, rot, Brush.Splat, FRESH, 0.75);
        this.paint(i, q.phi, v, d, d * (0.8 + Math.random() * 0.4), rot, Brush.Torn, WHITE, 1);
        break;
      }
      case 'stab':
        this.paint(i, q.phi, v, 0.05, 0.05, rot, Brush.Splat, FRESH, 0.5);
        this.paint(i, q.phi, v, 0.03, 0.007, rot, Brush.Hole, WHITE, 1);
        break;
      case 'cut':
        this.paint(i, q.phi, v, w.size * 2.4, w.size * 2.4, rot, Brush.Splat, FRESH, 0.6);
        this.paint(i, q.phi, v, w.size * 1.3, w.size * 0.6, rot, Brush.Torn, WHITE, 1);
        break;
      case 'stump':
        this.paint(i, q.phi, v, w.size * 2.5, w.size * 2.5, rot, Brush.Soak, FRESH, 0.9);
        this.paint(i, q.phi, v, w.size * 1.6, w.size * 1.6, rot, Brush.Torn, WHITE, 1);
        break;
      case 'bruise':
        this.paint(i, q.phi, v, w.size * 1.7, w.size * 1.5, rot, Brush.Bruise, WHITE, 0.75);
        break;
      case 'orifice':
        break;
    }
  }

  /** A drop of blood landed on the skin (world point on part i). */
  splash(i: number, world: THREE.Vector3, vol: number, speed: number): void {
    const q = this.locate(i, world);
    const v = Math.min(1, Math.max(0, q.v));
    const s = Math.min(0.03, 0.004 + Math.sqrt(vol) * 0.012 + speed * 0.0015);
    this.paint(i, q.phi, v, s, s, Math.random() * TAU, speed > 2 ? Brush.Splat : Brush.Dot, FRESH, 0.9);
    this.wet[i] = this.wet[i]! + vol;
    if (vol > 0.12) this.spawn(i, q.phi, v, vol * 0.8);
  }

  private spawn(part: number, phi: number, v: number, vol: number, from = -1): void {
    if (this.rivs.length > 160) {
      // Merge into the closest stream on this part instead.
      let best: Riv | null = null;
      for (const r of this.rivs) if (r.part === part && (!best || Math.abs(r.v - v) < Math.abs(best.v - v))) best = r;
      if (best) best.vol += vol;
      return;
    }
    this.rivs.push({ part, phi, v, vol, w: 0, acc: 1, hang: 0.25 + Math.random() * 0.4, wig: (Math.random() - 0.5) * 0.6, seed: Math.random() * 100, age: 0, xfer: 0.15, from });
  }

  // ── simulation ──

  update(dt: number, host: SkinHost, world: SkinWorld): void {
    for (let i = 0; i < PARTS.length; i++) {
      host.partMatrix(i, this.mats[i]!);
      this.mats[i]!.decompose(_w, _q, _s);
      this.grav[i]!.copy(DOWN).applyQuaternion(_qi.copy(_q).invert());
    }
    this.wounds(dt, host, world);
    this.flow(dt, world);
    this.contacts(dt, world);
    for (let i = 0; i < PARTS.length; i++) this.wet[i] = this.wet[i]! * Math.exp(-dt / 45);
    this.dryT += dt;
  }

  /** Blood leaving each wound: some runs over the skin as streams, the rest falls as drops. */
  private wounds(dt: number, host: SkinHost, world: SkinWorld): void {
    for (const w of host.wounds) {
      if (!this.seen.has(w)) {
        this.seen.add(w);
        this.paintWound(w);
      }
      if (w.kind === 'bruise') continue;
      const rate = w.rate ?? 0; // L/min
      if (rate < 0.0015) continue;
      let a = this.flowAcc.get(w);
      if (!a) this.flowAcc.set(w, (a = { riv: Math.random() * 0.3, drop: 0, soak: Math.random() * 0.3 }));
      const mls = (rate * 1000) / 60;
      const g = this.grav[w.part]!;
      const down = w.normal.dot(g); // 1 = the wound faces straight down
      // Pumping arteries mostly jet clear of the skin (see Gore.jet); a downward-facing wound pours.
      const pumping = w.arterial && host.alive && host.map > 35 && w.kind !== 'orifice';
      let toSkin = down > 0.55 ? 0.15 : down > 0.1 ? 0.5 : 0.9;
      if (pumping) toSkin *= 0.35;
      if (w.kind === 'stump') toSkin *= 0.3;
      a.riv += mls * dt * toSkin;
      a.drop += mls * dt * (1 - toSkin);
      const q = this.shape.param(w.part, w.local);
      const v0 = Math.min(1, Math.max(0, q.v));
      // Streams: one every so often, bigger ones when it's pouring.
      const each = Math.max(0.35, Math.min(4, mls * 0.25));
      while (a.riv >= each) {
        a.riv -= each;
        const r = (w.kind === 'orifice' ? 0.004 : w.size * 0.45) * Math.random();
        const ang = Math.random() * TAU;
        const { lp, lv } = this.frame(w.part, q.phi, v0);
        this.spawn(w.part, q.phi + (Math.cos(ang) * r) / Math.max(0.01, lp), Math.min(1, Math.max(0, v0 + (Math.sin(ang) * r) / Math.max(0.01, lv))), each);
        this.wet[w.part] = this.wet[w.part]! + each * 0.3;
      }
      // Drops straight off the wound.
      if (a.drop > 0.05) {
        const n = Math.min(4, Math.ceil(a.drop / 0.4));
        const vol = a.drop / n;
        a.drop = 0;
        this.mats[w.part]!.decompose(_w, _q, _s);
        const wp = _p.copy(w.local).applyMatrix4(this.mats[w.part]!);
        const wn = _n.copy(w.normal).applyQuaternion(_q);
        for (let k = 0; k < n; k++)
          world.drip(wp.clone().addScaledVector(wn, 0.006), wn.clone().multiplyScalar(0.1 + Math.random() * 0.25 * Math.min(2, rate)).add(_v.set((Math.random() - 0.5) * 0.1, 0, (Math.random() - 0.5) * 0.1)), vol, this.owner);
      }
      // The skin around it soaks up and stains, spreading as more comes out.
      a.soak += dt;
      if (a.soak > 0.35) {
        a.soak = 0;
        const s = Math.min(0.2, Math.max(w.size * 1.6, 0.012) + Math.sqrt(w.soaked) * 0.3);
        const lead = s * 0.25;
        // Centre pulled downhill a little.
        const gt = _g.copy(g).addScaledVector(w.normal, -g.dot(w.normal));
        const p = _p2.copy(w.local).addScaledVector(gt, lead);
        const qq = this.shape.param(w.part, p);
        this.paint(w.part, qq.phi, Math.min(1, Math.max(0, qq.v)), s, s * 1.15, Math.random() * TAU, Brush.Soak, FRESH, 0.1);
      }
    }
  }

  /** Move every stream downhill over the skin. */
  private flow(dt: number, world: SkinWorld): void {
    const sh = this.shape;
    let k = 0;
    for (let ri = 0; ri < this.rivs.length; ri++) {
      const r = this.rivs[ri]!;
      r.age += dt;
      r.xfer -= dt;
      const i = r.part;
      const g = this.grav[i]!;
      const vc = Math.min(0.997, Math.max(0.003, r.v));
      const { lp, lv } = this.frame(i, r.phi, vc);
      const n = _n;
      const gn = g.dot(n);
      // Gravity along the skin, as a step in (φ, v).
      _g.copy(g).addScaledVector(n, -gn);
      const slope = _g.length();
      const a11 = _tp.dot(_tp),
        a12 = _tp.dot(_tv),
        a22 = _tv.dot(_tv);
      const b1 = _tp.dot(_g),
        b2 = _tv.dot(_g);
      const det = a11 * a22 - a12 * a12;
      let dphi = det > 1e-12 ? (b1 * a22 - b2 * a12) / det : 0;
      let dv = det > 1e-12 ? (b2 * a11 - b1 * a12) / det : 0;
      r.w = Math.min(0.011, 0.0032 + Math.sqrt(r.vol) * 0.0032);
      // Hanging off a low point: a drop forms and falls.
      if (gn > 0.6 || (slope > 0.2 && ((r.v >= 0.997 && dv > 0) || (r.v <= 0.003 && dv < 0)))) {
        r.hang -= dt * (0.6 + r.vol);
        if (r.hang <= 0) {
          const vol = Math.min(r.vol, 0.06 + Math.random() * 0.06);
          r.vol -= vol;
          r.hang = 0.12 + Math.random() * 0.35 / (0.5 + r.vol);
          this.worldAt(i, r.phi, vc, _w);
          world.drip(_w.addScaledVector(DOWN, 0.004).clone(), _v.set((Math.random() - 0.5) * 0.04, -0.05, (Math.random() - 0.5) * 0.04), vol, this.owner);
          this.paint(i, r.phi, vc, r.w * 1.5, r.w * 1.5, 0, Brush.Dot, FRESH, 0.8);
        }
        if (gn > 0.6) {
          if (r.vol > 0.02) this.rivs[k++] = r;
          continue;
        }
      }
      // Speed: thicker streams run faster; skin friction makes them stop and start.
      const stick = 0.35 + 0.65 * Math.max(0, Math.sin(r.age * 2.3 + r.seed) * 0.5 + Math.sin(r.age * 5.1 + r.seed * 1.7) * 0.5 + 0.4);
      const speed = (0.018 + 0.075 * Math.min(1, r.vol / 1.2)) * slope * stick;
      const ds = speed * dt;
      if (slope > 0.12 && ds > 0) {
        // Meander: rotate the downhill direction a little, wandering over time.
        const wig = Math.sin(r.age * 0.9 + r.seed) * 0.12 + r.wig * 0.25;
        const mp = dphi * lp,
          mv = dv * lv;
        const ang = Math.atan2(mv, mp) + wig;
        const mag = Math.hypot(mp, mv);
        dphi = (Math.cos(ang) * mag) / Math.max(0.003, lp);
        dv = (Math.sin(ang) * mag) / Math.max(0.003, lv);
        const kk = ds / Math.max(1e-6, slope);
        r.phi = (r.phi + dphi * kk + TAU) % TAU;
        r.v += dv * kk;
        r.acc += ds;
        // Blood stays behind on the skin as it goes.
        r.vol -= ds * (1.6 + r.w * 300);
        this.wet[i] = this.wet[i]! + ds * 2;
        if (r.acc > r.w * 0.35) {
          r.acc = 0;
          const va = Math.min(1, Math.max(0, r.v));
          this.paint(i, r.phi, va, r.w, r.w * 1.25, Math.atan2(dv * lv, dphi * lp) + Math.PI / 2, Brush.Dot, FRESH, 0.9);
        }
      } else if (slope <= 0.12) {
        // Flat (lying on its back): it collects into a little puddle on the skin.
        const s = Math.min(0.03, 0.006 + Math.sqrt(r.vol) * 0.012);
        if (r.age % 0.3 < dt) this.paint(i, r.phi, vc, s, s, Math.random() * TAU, Brush.Soak, FRESH, 0.5);
        r.vol -= dt * 0.8;
      }
      // Crossing onto a neighbouring part (or tucked under its skin at a joint).
      if (r.xfer <= 0 && r.v > -0.05 && r.v < 1.05) {
        this.worldAt(i, r.phi, Math.min(1, Math.max(0, r.v)), _w2);
        for (const j of ADJ[i]!) {
          if (j === r.from) continue;
          const q = this.locate(j, _w2);
          if (q.v < 0.01 || q.v > 0.99 || q.rad > q.R + 0.003) continue;
          r.from = i;
          r.part = j;
          r.phi = q.phi;
          r.v = q.v;
          r.xfer = 0.3;
          break;
        }
      }
      // Off the end of a part with no neighbour to take it: hang there and drip.
      if (r.part === i && (r.v > 1 || r.v < 0)) r.v = Math.min(1, Math.max(0, r.v));
      if (r.vol > 0.02 && r.age < 40) this.rivs[k++] = r;
      void sh;
    }
    this.rivs.length = k;
  }

  /** Floor contact: smear what's on the skin along the floor, and pick up blood from pools. */
  private contacts(dt: number, world: SkinWorld): void {
    const plan = this.shape.plan;
    for (let i = 0; i < PARTS.length; i++) {
      const f = plan.fits[i]!;
      const cLocal = f.box ? f.box.center : _v.copy(f.capsule!.a).add(f.capsule!.b).multiplyScalar(0.5);
      const c = _w.copy(cLocal).applyMatrix4(this.mats[i]!);
      const prev = this.prevC[i]!;
      const move = _w2.subVectors(c, prev);
      prev.copy(c);
      if (!this.hasPrev) continue;
      const R = f.box ? Math.min(f.box.half.x, f.box.half.z) : f.capsule!.r;
      const t = world.rayDown(c, R + 0.05, _n);
      if (t < 0 || t > R + 0.035) continue;
      const ground = _p.copy(c).addScaledVector(DOWN, t);
      // The skin point touching the floor.
      const q = this.locate(i, _p2.copy(c).addScaledVector(DOWN, Math.max(0, t - 0.004)));
      const vq = Math.min(1, Math.max(0, q.v));
      const pool = world.poolAt(ground);
      if (pool > 0) {
        // Lying / dragged in a pool: the underside soaks up blood.
        this.wet[i] = Math.min(30, this.wet[i]! + dt * 4 * pool);
        if (Math.random() < dt * 6) this.paint(i, q.phi, vq, 0.03 + R * 0.6, 0.03 + R * 0.6, Math.random() * TAU, Brush.Soak, FRESH, 0.35 * pool);
      }
      move.y = 0;
      const d = move.length();
      if (d < 1e-4 || d > 0.5) continue;
      this.smearAcc[i] = this.smearAcc[i]! + d;
      const step = 0.03;
      if (this.smearAcc[i]! < step) continue;
      this.smearAcc[i] = 0;
      const wet = this.wet[i]! + pool * 3;
      if (wet < 0.15) continue;
      const strength = Math.min(1, wet / 4);
      const along = move.normalize();
      world.smear(ground.addScaledVector(along, -step * 0.5), _n, along, Math.max(0.04, R * 1.5), step * 2.4, strength);
      this.wet[i] = Math.max(0, this.wet[i]! - 0.25 * strength);
      // The skin rubbing the floor smears too.
      const al = this.locate(i, _p2.copy(c).addScaledVector(DOWN, Math.max(0, t - 0.004)).addScaledVector(along, 0.02));
      const { lp, lv } = this.frame(i, q.phi, vq);
      const ang = Math.atan2((al.v - q.v) * lv, (((al.phi - q.phi + 3 * Math.PI) % TAU) - Math.PI) * lp);
      this.paint(i, q.phi, vq, 0.06, R * 1.2, ang, Brush.Smear, FRESH, 0.35 * strength + 0.15 * pool);
    }
    this.hasPrev = true;
  }

  /** Send queued paint to the GPU (and dry what's there). */
  flush(r: THREE.WebGLRenderer): void {
    painter ??= new Painter();
    if (this.needClear) {
      const prev = r.getRenderTarget();
      const cc = r.getClearColor(new THREE.Color()),
        ca = r.getClearAlpha();
      r.setRenderTarget(this.rt);
      r.setClearColor(0x000000, 0);
      r.clear(true, false, false);
      r.setRenderTarget(prev);
      r.setClearColor(cc, ca);
      this.needClear = false;
    }
    if (this.stamps.length) {
      painter.draw(r, this.rt, this.stamps);
      this.stamps.length = 0;
    }
    if (this.dryT > 0.5) {
      // Fresh blood darkens over a minute or two as it dries.
      painter.darken(r, this.rt, _v.set(0.9945, 0.993, 0.993));
      this.dryT = 0;
    }
  }
}
