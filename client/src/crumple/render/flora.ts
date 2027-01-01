/**
 * Trees and grass. Near the cameras trees are real branches with leaf cards; beyond that each is
 * one upright picture of the same tree, taken at start-up, so a forest of 25 000 costs a handful
 * of draw calls. Grass tufts and stones are scattered in cells around each camera.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPreset } from '../settings';
import { Surf } from '../sim/heightfield';
import { TREES, type Biome, type BuiltMap, type Tree } from '../world/mapgen';
import { mulberry } from '../world/noise';
import { macroNoise } from './ground';

// ------------------------------------------------------------------ plant sheet
/** Scanned branches, leaves and bark on one 2048 sheet (tools/crumple-world.mjs): colour and cover. */
let sheet: { map: THREE.Texture; alphaMap: THREE.Texture } | null = null;
let ready: Promise<unknown> | null = null;
export function plantSheet(): { map: THREE.Texture; alphaMap: THREE.Texture } {
  if (sheet) return sheet;
  const L = new THREE.TextureLoader();
  const waits: Promise<void>[] = [];
  const get = (f: string, srgb: boolean) => {
    let done: () => void = () => {};
    waits.push(new Promise((r) => (done = r)));
    const t = L.load(`/assets/crumple/world/${f}.webp`, () => done(), undefined, () => done());
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  sheet = { map: get('foliage-c', true), alphaMap: get('foliage-a', false) };
  ready = Promise.all(waits);
  return sheet;
}
/** The far pictures of trees are painted from the sheet, so it has to be there first. */
export const plantsReady = (): Promise<unknown> => (plantSheet(), ready!);
/** Cells in pixels from the top left: x, y, w, h → u0, v0, u1, v1. */
const cell = (x: number, y: number, w: number, h: number): readonly number[] => [(x + 3) / 2048, 1 - (y + h - 3) / 2048, (x + w - 3) / 2048, 1 - (y + 3) / 2048];
const UV = {
  branch: cell(0, 0, 1024, 512), pine: cell(1024, 0, 512, 512), oak: cell(1536, 0, 512, 512), light: cell(0, 512, 512, 512), olive: cell(512, 512, 512, 512), frond: cell(1024, 512, 1024, 256), fern: cell(1024, 768, 1024, 256),
  sage: cell(0, 1024, 512, 512), green: cell(512, 1024, 512, 512), dry: cell(1024, 1024, 512, 512), cypress: cell(1536, 1024, 512, 512),
  bark: cell(0, 1536, 512, 512), barkpine: cell(512, 1536, 512, 512), barkpale: cell(1024, 1536, 512, 512), hedge: cell(1536, 1536, 512, 512),
} as const;

// ------------------------------------------------------------------ tree models
type Shade = (p: THREE.Vector3) => number;
class Cards {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  frost: number[] = [];
  /** Colour of what follows, and how much snow lies on it. */
  tint: [number, number, number] = [1, 1, 1];
  snow: Shade = () => 0;
  /** Quad from a corner and two edges; normals are given (soft, pointing out of the crown). */
  quad(o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: readonly number[], n: (p: THREE.Vector3) => THREE.Vector3, c: Shade): void {
    const P = [o, o.clone().add(a), o.clone().add(a).add(b), o.clone().add(b)];
    const T = [[r[0]!, r[1]!], [r[2]!, r[1]!], [r[2]!, r[3]!], [r[0]!, r[3]!]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = P[i]!;
      this.pos.push(p.x, p.y, p.z);
      const m = n(p);
      this.nor.push(m.x, m.y, m.z);
      this.uv.push(T[i]![0]!, T[i]![1]!);
      const k = c(p);
      this.col.push(k * this.tint[0], k * this.tint[1], k * this.tint[2]);
      this.frost.push(this.snow(p));
    }
  }
  /** Leaf cards spread over a ball. */
  ball(c: THREE.Vector3, r: number, n: number, uv: readonly number[], size: number, rnd: () => number, crown: THREE.Vector3, reach: number, squash = 1): void {
    for (let i = 0; i < n; i++) {
      const u = 1 - (2 * (i + 0.5)) / n,
        a = i * 2.39996 + c.x * 3;
      const d = v(Math.cos(a) * Math.sqrt(1 - u * u), u * squash, Math.sin(a) * Math.sqrt(1 - u * u));
      const m = c.clone().addScaledVector(d, r * (0.55 + rnd() * 0.3));
      const s = size * (0.85 + rnd() * 0.4);
      const e1 = v(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(d).normalize();
      const e2 = d.clone().normalize().cross(e1).normalize().addScaledVector(d, (rnd() - 0.5) * 0.9).normalize();
      this.quad(m.clone().addScaledVector(e1, -s / 2).addScaledVector(e2, -s / 2), e1.clone().multiplyScalar(s), e2.clone().multiplyScalar(s), uv, (p) => p.clone().sub(crown).multiply(v(1, 1.25, 1)).normalize(), (p) => 0.48 + 0.62 * Math.min(1, p.distanceTo(crown) / reach) * (0.68 + 0.32 * Math.min(1, Math.max(0, (p.y - crown.y + reach) / reach / 1.6))));
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('frost', new THREE.Float32BufferAttribute(this.frost, 1));
    return g;
  }
}
/** Tapered limb between two points, mapped onto a bark cell. */
function limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, sides: number, shade: number | [number, number, number] = 1, r: readonly number[] = UV.bark): THREE.BufferGeometry {
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(rb, ra, d.length(), sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  const n = g.toNonIndexed(),
    u = n.attributes.uv!;
  for (let i = 0; i < u.count; i++) u.setXY(i, r[0]! + u.getX(i) * (r[2]! - r[0]!), r[1]! + u.getY(i) * (r[3]! - r[1]!));
  const c = typeof shade === 'number' ? [shade, shade, shade] : shade;
  return tint(n, c[0]!, c[1]!, c[2]!);
}
function tint(g: THREE.BufferGeometry, r: number, gr = r, b = r): THREE.BufferGeometry {
  const n = g.attributes.position!.count;
  g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [r, gr, b][i % 3]!), 3));
  g.setAttribute('frost', new THREE.BufferAttribute(new Float32Array(n), 1));
  return g;
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const up1 = (p: THREE.Vector3) => v(p.x, 0.8, p.z).normalize();

/** Spruce, 13 m: whorls of drooping branches down to the ground. */
function spruce(snow = 0): THREE.BufferGeometry {
  const rnd = mulberry(31);
  const C = new Cards();
  const H = 13;
  C.tint = snow ? [0.85, 0.95, 1] : [1.05, 1.05, 0.95];
  if (snow) C.snow = (p) => snow * (0.35 + 0.65 * Math.min(1, Math.hypot(p.x, p.z) / 1.6));
  for (let y = 0.9; y < H - 0.5; ) {
    const t = y / H;
    const L = 3.1 * (1 - t) ** 0.85 + 0.25;
    const n = t > 0.8 ? 4 : t > 0.45 ? 5 : 6;
    const a0 = rnd() * 6.28;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * 6.283 + (rnd() - 0.5) * 0.5;
      const l = L * (0.78 + rnd() * 0.36);
      const droop = -0.1 - 0.42 * (1 - t) + (rnd() - 0.5) * 0.16;
      const out = v(Math.cos(a), droop, Math.sin(a)).multiplyScalar(l);
      const side = v(-Math.sin(a), 0, Math.cos(a));
      const root = v(0, y, 0);
      const N = (p: THREE.Vector3) => v(p.x, 0.9 + (p.y - y) * 0.2, p.z).normalize();
      const shade = (p: THREE.Vector3) => (0.42 + 0.75 * Math.min(1, Math.hypot(p.x, p.z) / L)) * (0.8 + 0.35 * t);
      // Two halves of a shallow roof, so a branch has depth from every direction.
      for (const s of [-1, 1]) {
        const w = side.clone().multiplyScalar(s * l * 0.32).add(v(0, -l * 0.16, 0));
        const [x0, y0, x1, y1] = UV.branch;
        C.quad(root, out, w, [x0!, (y0! + y1!) / 2, x1!, s > 0 ? y1! : y0!], N, shade);
      }
    }
    y += 0.52 + 0.42 * (1 - t);
  }
  for (const a of [0, 1.57]) C.quad(v(-Math.cos(a) * 0.24, H - 1.5, -Math.sin(a) * 0.24), v(0, 1.9, 0), v(Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48), UV.branch, up1, () => 1.1);
  return mergeGeometries([limb(v(0, -0.5, 0), v(0, H - 0.8, 0), 0.24, 0.03, 7, 0.7), C.geometry()])!;
}
/** Scots pine, 14 m: bare red trunk, flat clouds of needles at the top. */
function pine(): THREE.BufferGeometry {
  const rnd = mulberry(8);
  const C = new Cards();
  C.tint = [0.95, 1.05, 0.9];
  const wood = [limb(v(0, -0.5, 0), v(0.15, 6.4, 0.05), 0.27, 0.2, 8, 0.9, UV.barkpine), limb(v(0.15, 6.4, 0.05), v(-0.1, 12.2, 0.1), 0.2, 0.05, 7, 1.3, UV.barkpine)];
  const crown = v(0, 9.6, 0);
  for (const [x, y, z, r] of [[0, 12.4, 0, 1.6], [1.6, 11, 0.5, 1.5], [-1.6, 11.2, -0.6, 1.4], [0.4, 10.4, -1.8, 1.4], [-0.6, 10, 1.8, 1.45], [2.2, 9.2, -0.8, 1.2], [-2.1, 8.9, 0.8, 1.2], [0.6, 8.1, 1.7, 1.0]] as number[][]) {
    wood.push(limb(v(0.05, y! - 1.5, 0.05), v(x! * 0.85, y! - 0.2, z! * 0.85), 0.08, 0.025, 5, 1.1, UV.barkpine));
    C.ball(v(x!, y!, z!), r!, 11, UV.pine, r! * 1.35, rnd, crown, 3.4, 0.6);
  }
  return mergeGeometries([...wood, C.geometry()])!;
}
/** Broad crown on a forked trunk, 9 m. */
function broad(leaf: readonly number[], tintOf: [number, number, number], seed: number): THREE.BufferGeometry {
  const rnd = mulberry(seed);
  const C = new Cards();
  C.tint = tintOf;
  const wood = [limb(v(0, -0.5, 0), v(0.1, 2.6, 0), 0.33, 0.24, 9, 0.9)];
  const crown = v(0, 5.4, 0);
  for (const [x, y, z, r] of [[0, 6.6, 0, 2.0], [1.9, 5.5, 0.6, 1.7], [-1.8, 5.6, -0.7, 1.75], [0.3, 5.1, -2.0, 1.6], [-0.5, 4.9, 1.95, 1.65], [1.1, 7.4, -0.7, 1.35], [-0.9, 7.5, 0.6, 1.3], [1.7, 4.4, -1.4, 1.1], [-1.9, 4.2, 1.2, 1.1]] as number[][]) {
    wood.push(limb(v(0.1, 2.4, 0), v(x! * 0.8, y! - r! * 0.2, z! * 0.8), 0.15, 0.03, 5, 0.8));
    C.ball(v(x!, y!, z!), r!, Math.round(9.5 * r!), leaf, r! * 1.35, rnd, crown, 3.4);
  }
  return mergeGeometries([...wood, C.geometry()])!;
}
/** Slender, white-stemmed, 10 m. */
function birch(tintOf: [number, number, number] = [0.95, 1.05, 0.85]): THREE.BufferGeometry {
  const rnd = mulberry(54);
  const C = new Cards();
  C.tint = tintOf;
  const wood = [limb(v(0, -0.5, 0), v(0.12, 5, 0.05), 0.16, 0.11, 7, 1.9, UV.barkpale), limb(v(0.12, 5, 0.05), v(-0.05, 9.6, 0), 0.11, 0.03, 6, 1.7, UV.barkpale)];
  const crown = v(0, 6.4, 0);
  for (let k = 0; k < 11; k++) {
    const t = k / 10,
      a = k * 2.4,
      d = (0.5 + 1.0 * Math.sin((t * 0.85 + 0.12) * Math.PI)) * 0.85;
    const y = 3.4 + t * 6;
    wood.push(limb(v(0.05, y - 0.9, 0), v(Math.cos(a) * d, y, Math.sin(a) * d), 0.04, 0.012, 4, 1.4, UV.barkpale));
    C.ball(v(Math.cos(a) * d, y, Math.sin(a) * d), 0.95, 7, UV.light, 1.3, rnd, crown, 3.4, 1.1);
  }
  return mergeGeometries([...wood, C.geometry()])!;
}
/** Old olive, 4.6 m. */
function olive(): THREE.BufferGeometry {
  const rnd = mulberry(19);
  const C = new Cards();
  C.tint = [0.95, 1, 0.92];
  const wood = [limb(v(0, -0.4, 0), v(0.25, 1.1, 0.1), 0.34, 0.24, 8, 1.1), limb(v(0.25, 1.0, 0.1), v(-0.4, 2.3, 0), 0.2, 0.1, 6, 1), limb(v(0.25, 1.0, 0.1), v(0.9, 2.3, 0.2), 0.18, 0.09, 6, 1)];
  const crown = v(0, 2.7, 0);
  for (const [x, y, z, r] of [[-0.7, 3.1, 0.2, 1.15], [0.9, 3.0, 0.3, 1.1], [0.1, 3.5, -0.6, 1.05], [0.2, 2.9, 1.0, 1.0], [-0.4, 2.8, -1.1, 0.95], [1.4, 2.5, -0.7, 0.8], [-1.4, 2.5, -0.2, 0.8]] as number[][]) C.ball(v(x!, y!, z!), r!, Math.round(9 * r!), UV.olive, r! * 1.35, rnd, crown, 2);
  return mergeGeometries([...wood, C.geometry()])!;
}
/** Date palm, 9 m to the crown. */
function palm(): THREE.BufferGeometry {
  const rnd = mulberry(3);
  const C = new Cards();
  const wood: THREE.BufferGeometry[] = [];
  const bend = (t: number) => v(0.5 * t * t, t * 8.4, 0.12 * Math.sin(t * 3));
  for (let k = 0; k < 7; k++) wood.push(limb(bend(k / 7).add(v(0, k ? 0 : -0.5, 0)), bend((k + 1) / 7), 0.24 - k * 0.012, 0.225 - k * 0.012, 8, 0.9, UV.barkpale));
  const top = bend(1);
  for (let k = 0; k < 30; k++) {
    const a = k * 2.39996,
      t = k / 30;
    const lift = 0.95 - t * 1.5;
    const L = 2.9 + rnd() * 0.7;
    const d = v(Math.cos(a), 0, Math.sin(a)),
      side = v(-Math.sin(a), 0, Math.cos(a));
    C.tint = t > 0.86 ? [1.1, 0.8, 0.5] : [0.92, 1.05, 0.72];
    // Each frond in three lengths, arching over.
    let p = top.clone();
    let e = lift;
    for (let q = 0; q < 3; q++) {
      const n = p.clone().addScaledVector(d, (L / 3) * Math.cos(e)).add(v(0, (L / 3) * Math.sin(e), 0));
      const [u0, w0, u1, w1] = UV.frond;
      for (const s of [-1, 1]) {
        const w = side.clone().multiplyScalar(s * 0.52).add(v(0, -0.2, 0));
        C.quad(p, n.clone().sub(p), w, [u0! + ((u1! - u0!) * q) / 3, (w0! + w1!) / 2, u0! + ((u1! - u0!) * (q + 1)) / 3, s > 0 ? w1! : w0!], (z) => v(z.x - top.x, 0.8 + (z.y - top.y) * 0.4, z.z - top.z).normalize(), () => 0.75 + 0.4 * (1 - t));
      }
      p = n;
      e -= 0.55 + rnd() * 0.15;
    }
  }
  return mergeGeometries([...wood, C.geometry()])!;
}
/** Italian cypress, 10 m. */
function cypress(): THREE.BufferGeometry {
  const rnd = mulberry(66);
  const C = new Cards();
  C.tint = [0.85, 0.95, 0.75];
  for (let k = 0; k < 15; k++) {
    const t = k / 14,
      y = 0.7 + t * 8.9,
      r = 0.95 * Math.sin((0.16 + t * 0.8) * Math.PI) ** 0.7 + 0.12;
    C.ball(v((rnd() - 0.5) * 0.15, y, (rnd() - 0.5) * 0.15), r * 0.75, 7, UV.cypress, r * 1.35 + 0.35, rnd, v(0, y - 0.3, 0), r, 1.2);
  }
  return mergeGeometries([limb(v(0, -0.4, 0), v(0, 5, 0), 0.16, 0.06, 6, 0.7), C.geometry()])!;
}
/** Joshua tree, 4.5 m. */
function joshua(): THREE.BufferGeometry {
  const rnd = mulberry(41);
  const C = new Cards();
  C.tint = [0.95, 0.95, 0.6];
  const wood = [limb(v(0, -0.4, 0), v(0.1, 1.8, 0), 0.24, 0.19, 8, 0.8)];
  const grow = (a: THREE.Vector3, d: THREE.Vector3, l: number, r: number, depth: number) => {
    const b = a.clone().addScaledVector(d, l);
    wood.push(limb(a, b, r, r * 0.85, 6, 0.8));
    if (depth) for (const s of [-1, 1]) grow(b, d.clone().add(v(s * (0.5 + rnd() * 0.4), 0.35, (rnd() - 0.5) * 1.5)).normalize(), l * 0.8, r * 0.8, depth - 1);
    else {
      const e = b.clone().addScaledVector(d, 0.22);
      for (let k = 0; k < 9; k++) {
        const a2 = k * 2.4,
          u = v(Math.cos(a2), 0.35 + (k % 3) * 0.4, Math.sin(a2)).normalize();
        const w = u.clone().cross(v(0.2, 1, 0.1)).normalize();
        C.quad(e.clone().addScaledVector(w, -0.3).addScaledVector(u, -0.12), w.clone().multiplyScalar(0.6), u.clone().multiplyScalar(0.62), UV.green, (p) => p.clone().sub(e).add(v(0, 0.2, 0)).normalize(), (p) => 0.6 + 0.6 * p.distanceTo(e));
      }
    }
  };
  grow(v(0.1, 1.7, 0), v(0.5, 0.8, 0.2).normalize(), 0.95, 0.17, 2);
  grow(v(0.1, 1.5, 0), v(-0.6, 0.75, -0.2).normalize(), 0.9, 0.16, 1);
  return mergeGeometries([...wood, C.geometry()])!;
}
function dead(): THREE.BufferGeometry {
  const rnd = mulberry(90);
  const wood = [limb(v(0, -0.4, 0), v(0.2, 3.4, 0), 0.2, 0.13, 7, 1.6, UV.barkpale), limb(v(0.2, 3.4, 0), v(-0.1, 6.6, 0.2), 0.13, 0.02, 6, 1.6, UV.barkpale)];
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4,
      y = 2.2 + k * 0.45,
      l = 1.5 - k * 0.11;
    const b = v(0.1 + Math.cos(a) * l, y + 0.7, Math.sin(a) * l);
    wood.push(limb(v(0.12, y, 0), b, 0.06, 0.02, 4, 1.6, UV.barkpale), limb(b, b.clone().add(v(Math.cos(a + 0.7) * 0.6, 0.35 + rnd() * 0.3, Math.sin(a + 0.7) * 0.6)), 0.02, 0.006, 3, 1.6, UV.barkpale));
  }
  return mergeGeometries(wood)!;
}
/** Low bush of leaf cards. */
function low(leaf: readonly number[], tintOf: [number, number, number], r: number, h: number, seed: number): THREE.BufferGeometry {
  const rnd = mulberry(seed);
  const C = new Cards();
  C.tint = tintOf;
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4,
      d = r * (0.1 + rnd() * 0.65);
    const s = r * (0.95 + rnd() * 0.5);
    const c = v(Math.cos(a) * d, h * (0.3 + rnd() * 0.4), Math.sin(a) * d);
    const e1 = v(-Math.sin(a), rnd() - 0.5, Math.cos(a)).normalize();
    const e2 = v(Math.cos(a) * 0.5, 0.9, Math.sin(a) * 0.5).normalize();
    C.quad(c.clone().addScaledVector(e1, -s / 2).addScaledVector(e2, -s / 2), e1.multiplyScalar(s), e2.multiplyScalar(s), leaf, (p) => v(p.x, p.y + 0.35, p.z).normalize(), (p) => 0.45 + 0.7 * Math.min(1, Math.max(0, p.y / h)));
  }
  return C.geometry();
}

/** Saguaro with ribs. */
function cactus(): THREE.BufferGeometry {
  const col = (h: number, r: number, bend: THREE.Vector3[]) => {
    void h;
    const path = new THREE.CatmullRomCurve3(bend);
    const segs = 14,
      sides = 18;
    const g = new THREE.TubeGeometry(path, segs, r, sides, false);
    const p = g.attributes.position!;
    const c = new Float32Array(p.count * 3);
    const q = new THREE.Vector3(),
      ctr = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      path.getPointAt(i / segs, ctr);
      const cap = i > segs - 3 ? Math.sqrt(Math.max(0.0004, 1 - ((i - (segs - 3)) / 3) ** 2)) : 1;
      for (let j = 0; j <= sides; j++) {
        const k = i * (sides + 1) + j;
        const rib = j % 2 ? 0.86 : 1;
        q.fromBufferAttribute(p, k).sub(ctr).multiplyScalar(rib * cap).add(ctr);
        p.setXYZ(k, q.x, q.y, q.z);
        const s = j % 2 ? 0.62 : 1;
        c.set([2.1 * s, 1.7 * s, 1.5 * s], k * 3);
      }
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals();
    // A plain green patch of the leaf tile.
    const u = g.attributes.uv!;
    const [h0, h1, h2, h3] = UV.hedge;
    for (let i = 0; i < u.count; i++) u.setXY(i, h0! + (h2! - h0!) * (0.45 + u.getX(i) * 0.03), h1! + (h3! - h1!) * (0.45 + u.getY(i) * 0.03));
    const n = g.toNonIndexed();
    n.setAttribute('frost', new THREE.BufferAttribute(new Float32Array(n.attributes.position!.count), 1));
    return n;
  };
  return mergeGeometries([
    col(3.6, 0.27, [v(0, -0.3, 0), v(0.02, 1.2, 0), v(-0.02, 2.6, 0.02), v(0, 3.7, 0)]),
    col(1.6, 0.17, [v(0.1, 1.5, 0), v(0.55, 1.55, 0.05), v(0.74, 1.95, 0.06), v(0.74, 2.9, 0.06)]),
    col(1.2, 0.15, [v(-0.1, 1.9, 0), v(-0.48, 1.95, -0.08), v(-0.62, 2.3, -0.1), v(-0.62, 3.0, -0.1)]),
  ])!;
}

/** In the order of TREES (world/mapgen.ts). `sh`: shape of the far shadow, radius and height. */
const KINDS: { make: () => THREE.BufferGeometry; w: number; h: number; sway: number; sh: ['cone' | 'ball' | 'none', number, number]; hue?: [number, number, number] }[] = [
  { make: () => spruce(), w: 7, h: 13.8, sway: 0.008, sh: ['cone', 2.5, 13] },
  { make: pine, w: 7.4, h: 14.4, sway: 0.006, sh: ['ball', 2.7, 14] },
  { make: () => broad(UV.oak, [0.95, 1.05, 0.8], 12), w: 8.4, h: 9.8, sway: 0.012, sh: ['ball', 3.2, 9] },
  { make: () => birch(), w: 5, h: 11, sway: 0.014, sh: ['ball', 1.7, 10.4] },
  { make: olive, w: 5.2, h: 5, sway: 0.012, sh: ['ball', 2.1, 4.5] },
  { make: palm, w: 8, h: 11, sway: 0.006, sh: ['ball', 2.4, 10.4] },
  { make: cypress, w: 3.4, h: 11, sway: 0.006, sh: ['cone', 1.1, 10.4] },
  { make: cactus, w: 2.2, h: 4.2, sway: 0, sh: ['cone', 0.4, 3.8] },
  { make: joshua, w: 5.6, h: 5.4, sway: 0.003, sh: ['ball', 1.7, 4.8] },
  { make: () => low(UV.sage, [1, 1, 0.92], 0.75, 0.85, 5), w: 2.4, h: 1.6, sway: 0.02, sh: ['none', 0, 0] },
  { make: () => low(UV.oak, [0.85, 1, 0.7], 0.95, 1.3, 9), w: 2.8, h: 2.1, sway: 0.02, sh: ['none', 0, 0] },
  { make: dead, w: 4.4, h: 7.4, sway: 0.003, sh: ['none', 0, 0] },
  { make: () => spruce(0.85), w: 7, h: 13.8, sway: 0.004, sh: ['cone', 2.5, 13] },
  { make: () => broad(UV.light, [1.75, 0.8, 0.22], 27), w: 8.4, h: 9.8, sway: 0.012, sh: ['ball', 3.2, 9], hue: [0.35, 0.5, 0.2] },
];

/** Keep the normals we give the cards, whichever side is seen. */
function soft(sh: { fragmentShader: string }): void {
  sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
}

/** Leaves keep their cover in the smaller mip levels; snow lies on what carries it. */
const leafy = (sh: { vertexShader: string; fragmentShader: string }, frost = true) => {
  if (frost) {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float frost;\nvarying float vFrost;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvFrost = frost;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFrost;').replace('#include <color_fragment>', `#include <color_fragment>
      if (vFrost > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.77, 0.85), vFrost * smoothstep(0.02, 0.10, diffuseColor.g + 0.05 * vFrost));`);
  }
  sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
    vec2 tq = vMapUv * 2048.0;
    float ml = max(0.0, 0.5 * log2(max(dot(dFdx(tq), dFdx(tq)), dot(dFdy(tq), dFdy(tq)))));
    diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + ml * 0.28));`);
};

const TILE = 64;

/** The car this view follows, in camera space, and 1 when seen from outside. */
const uSee = { value: new THREE.Vector4() };
const CAR = new THREE.Vector3();
/** Called before each view is drawn: leaves between the camera and the car turn see-through. */
export function seeCar(x: number, y: number, z: number, cam: THREE.Camera): void {
  cam.updateMatrixWorld();
  CAR.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
  uSee.value.set(CAR.x, CAR.y, CAR.z, CAR.length() > 3.2 ? 1 : 0);
}
const seeThrough = (sh: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }) => {
  sh.uniforms.uSee = uSee;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uSee;').replace(
    '#include <map_fragment>',
    `#include <map_fragment>
    if (uSee.w > 0.5) {
      float along = dot(-vViewPosition, uSee.xyz) / dot(uSee.xyz, uSee.xyz);
      if (along < 1.25) {
        float off = length(-vViewPosition - uSee.xyz * clamp(along, 0.0, 1.0));
        float keep = max(0.06, smoothstep(1.7, 3.2, off / mix(0.45, 1.0, clamp(along, 0.0, 1.0))));
        if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > keep) discard;
      }
    }`,
  );
};

/** The forest goes on past the edge of the map. */
function beyond(map: BuiltMap): Tree[] {
  const { def, hf } = map;
  const T = def.trees;
  const out: Tree[] = [];
  const here = new Set(map.trees.map((t) => t.kind));
  const rnd = mulberry(def.seed * 31 + 7);
  const H = hf.size / 2,
    W = 700,
    step = 15;
  for (let z = -H - W; z < H + W; z += step)
    for (let x = -H - W; x < H + W; x += step) {
      const px = x + rnd() * step,
        pz = z + rnd() * step;
      const roll = rnd(),
        which = rnd(),
        size = rnd();
      const away = Math.max(Math.abs(px), Math.abs(pz)) - H;
      if (away < -4 || away > W) continue;
      const h = def.height(px, pz);
      if (h < (T.minH ?? -1e9) || h > (T.maxH ?? 1e9) || h < hf.water + 1) continue;
      if (roll > T.density * (T.wood ? T.wood(px, pz, h) : 0.5)) continue;
      if (Math.hypot(def.height(px + 4, pz) - h, def.height(px, pz + 4) - h) / 4 > (T.maxSlope ?? 0.6)) continue;
      const kind = TREES.indexOf(T.pick ? T.pick(px, pz, h, which) : T.kinds[Math.floor(which * T.kinds.length)]!);
      // Fewer and larger, since they are far away.
      if (here.has(kind)) out.push({ x: px, y: h - 0.3, z: pz, s: 0.95 + size * size * 0.7, kind, rot: which * 40 });
    }
  return out;
}

const NEAR_MAX = 900,
  TUFT_MAX = 12000;
interface Tuft {
  cell: 'green' | 'dry';
  /** Tries per 12 m square, share of stones, size, reach. */
  n: number;
  share: number;
  size: number;
  reach: number;
  col: [[number, number, number], [number, number, number]];
  stones?: string;
  /** Not only on grass. */
  anywhere?: boolean;
}
const TUFTS: Record<Biome, Tuft> = {
  green: { cell: 'green', n: 175, share: 0, size: 0.74, reach: 46, col: [[0.42, 0.5, 0.33], [0.8, 0.76, 0.46]] },
  alpine: { cell: 'green', n: 175, share: 0.02, size: 0.74, reach: 46, col: [[0.4, 0.48, 0.33], [0.7, 0.7, 0.42]], stones: '#7d776c' },
  city: { cell: 'green', n: 100, share: 0, size: 0.8, reach: 44, col: [[0.55, 0.66, 0.42], [0.85, 0.9, 0.55]] },
  desert: { cell: 'dry', n: 22, share: 0.55, size: 1, reach: 64, col: [[0.75, 0.6, 0.42], [0.95, 0.75, 0.52]], stones: '#9a5b3e', anywhere: true },
  coast: { cell: 'dry', n: 95, share: 0.05, size: 0.9, reach: 50, col: [[0.5, 0.55, 0.32], [0.72, 0.64, 0.42]], stones: '#b9a88c' },
  winter: { cell: 'dry', n: 12, share: 0.25, size: 0.9, reach: 50, col: [[0.55, 0.5, 0.45], [0.7, 0.62, 0.52]], stones: '#6d7078' },
};

export class Flora {
  readonly group = new THREE.Group();
  private near: THREE.InstancedMesh[] = [];
  private far: THREE.InstancedMesh[] = [];
  private tiles = new Map<number, number[]>();
  private readonly uNear = { value: 110 };
  private readonly uFar = { value: 1300 };
  private readonly uTime = { value: 0 };
  private last: THREE.Vector3[] = [];
  private grass: THREE.InstancedMesh;
  private stones: THREE.InstancedMesh | null = null;
  private cells = new Map<string, Float32Array>();
  private grassKey = '';
  private density = 1;
  private readonly map: BuiltMap;

  /** Rough crowns that only cast the far shadows. */
  private proxies: THREE.InstancedMesh[] = [];
  private readonly look: Tuft;
  /** Those on the map, then those beyond its edge, which are only ever pictures. */
  private readonly trees: Tree[];

  constructor(map: BuiltMap, renderer: THREE.WebGLRenderer) {
    this.map = map;
    this.look = TUFTS[map.def.biome];
    const tx = plantSheet();
    this.trees = [...map.trees, ...beyond(map)];
    map.trees.forEach((t, i) => {
      const k = Math.floor(t.x / TILE) * 1000 + Math.floor(t.z / TILE);
      let l = this.tiles.get(k);
      if (!l) this.tiles.set(k, (l = []));
      l.push(i);
    });
    KINDS.forEach((K, kind) => {
      const count = map.trees.reduce((n, t) => n + (t.kind === kind ? 1 : 0), 0);
      if (!count) return;
      const all = this.trees.reduce((n, t) => n + (t.kind === kind ? 1 : 0), 0);
      const g = K.make();
      const mat = new THREE.MeshStandardMaterial({ ...tx, vertexColors: true, roughness: 0.85, alphaTest: 0.36, alphaToCoverage: true, side: THREE.DoubleSide, envMapIntensity: 0.75 });
      const cut = this.uNear;
      const sway = K.sway;
      const time = this.uTime;
      const bend = (s: string) =>
        s
          .replace('#include <common>', '#include <common>\nuniform float uTime;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>\nfloat sw = uTime * 1.1 + instanceMatrix[3].x * 0.2 + instanceMatrix[3].z * 0.13;\ntransformed.xz += vec2(sin(sw), cos(sw * 0.83)) * position.y * position.y * ${sway.toFixed(4)} * 0.35;`);
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time;
        sh.uniforms.uNear = cut;
        // Beyond the switch distance the picture takes over (measured per camera, so split screen works).
        sh.vertexShader = bend(sh.vertexShader).replace('#include <common>', '#include <common>\nuniform float uNear;').replace('#include <project_vertex>', '#include <project_vertex>\nif (distance(instanceMatrix[3].xz, cameraPosition.xz) > uNear) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
        soft(sh);
        seeThrough(sh);
        leafy(sh);
      };
      mat.customProgramCacheKey = () => `cz-tree-${sway}`;
      const im = new THREE.InstancedMesh(g, mat, Math.min(NEAR_MAX, count));
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = im.receiveShadow = true;
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, ...tx, alphaTest: 0.4, side: THREE.DoubleSide });
      depth.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = time;
        sh.vertexShader = bend(sh.vertexShader);
      };
      depth.customProgramCacheKey = () => `cz-treedepth-${sway}`;
      im.customDepthMaterial = depth;
      im.userData.kind = kind;
      this.near[kind] = im;
      this.group.add(im);
      this.far[kind] = this.pictures(kind, g, tx, K.w, K.h, all, renderer);
      this.group.add(this.far[kind]!);
      const [shape, r, h] = K.sh;
      if (shape !== 'none') {
        const pg = shape === 'cone' ? new THREE.ConeGeometry(r, h, 7, 1, true).translate(0, h / 2, 0) : new THREE.IcosahedronGeometry(1, 1).scale(r, h * 0.3, r).translate(0, h * 0.68, 0);
        const pm = new THREE.InstancedMesh(pg, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), count);
        pm.castShadow = true;
        pm.frustumCulled = false;
        pm.visible = false;
        let n = 0;
        map.trees.forEach((t, i) => t.kind === kind && pm.setMatrixAt(n++, this.matrix(i, M)));
        this.proxies.push(pm);
        this.group.add(pm);
      }
    });
    this.grass = this.tufts(tx, this.look);
    this.group.add(this.grass);
    if (this.look.stones) {
      const g = new THREE.IcosahedronGeometry(0.5, 1);
      const p = g.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const k = 0.75 + 0.35 * Math.abs(Math.sin(p.getX(i) * 9 + p.getY(i) * 7) * Math.cos(p.getZ(i) * 8));
        p.setXYZ(i, p.getX(i) * k * 1.2, p.getY(i) * k * 0.7, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      this.stones = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: this.look.stones, roughness: 0.95, flatShading: true }), 1400);
      this.stones.count = 0;
      this.stones.frustumCulled = false;
      this.stones.receiveShadow = this.stones.castShadow = true;
      this.group.add(this.stones);
    }
  }
  /** Show the stand-ins while the shadows of the whole map are drawn. */
  bake(on: boolean): void {
    for (const p of this.proxies) p.visible = on;
  }

  quality(q: QualityPreset): void {
    this.uNear.value = 45 + 65 * Math.min(1.3, q.lod);
    this.uFar.value = q.treeFar;
    this.density = q.grass;
    this.last = [];
    this.grassKey = '';
    this.cells.clear();
    for (const m of this.near) if (m) m.castShadow = q.lod > 0.6;
  }

  private matrix(i: number, m: THREE.Matrix4): THREE.Matrix4 {
    const t = this.trees[i]!;
    return m.compose(P.set(t.x, t.y - 0.1, t.z), Q.setFromAxisAngle(UP, t.rot), S.set(t.s, t.s * (0.88 + ((t.rot * 7) % 1) * 0.3), t.s));
  }
  /** Individual colour: a little warmer, cooler, lighter or darker. */
  private hue(i: number, kind: number, c: THREE.Color): THREE.Color {
    const t = this.trees[i]!;
    const a = (t.rot * 13) % 1,
      b = (t.rot * 29) % 1;
    const [r, g, l] = KINDS[kind]!.hue ?? [0.3, 0.22, 0.12];
    return c.setRGB(0.86 + a * r, 0.88 + b * g, 0.82 + a * l);
  }

  /** One camera-facing card per tree, painted with a picture of the model. */
  private pictures(kind: number, geo: THREE.BufferGeometry, tx: { map: THREE.Texture; alphaMap: THREE.Texture }, w: number, h: number, count: number, renderer: THREE.WebGLRenderer): THREE.InstancedMesh {
    const rt = new THREE.WebGLRenderTarget(256, h < 3 ? 192 : 448, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const scene = new THREE.Scene();
    const pic = new THREE.MeshBasicMaterial({ ...tx, vertexColors: true, alphaTest: 0.36, side: THREE.DoubleSide, toneMapped: false });
    pic.onBeforeCompile = (sh) => leafy(sh);
    scene.add(new THREE.Mesh(geo, pic));
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h - 0.3, -0.3, -20, 20);
    cam.updateMatrixWorld();
    const old = renderer.getRenderTarget(),
      ca = renderer.getClearAlpha(),
      cc = renderer.getClearColor(new THREE.Color());
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(old);
    renderer.setClearColor(cc, ca);
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2 - 0.3, 0);
    const mat = new THREE.MeshStandardMaterial({ map: rt.texture, roughness: 0.95, alphaTest: 0.3, alphaToCoverage: true, envMapIntensity: 0.7 });
    const near = this.uNear,
      far = this.uFar;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNear = near;
      sh.uniforms.uFar = far;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uNear, uFar;\nvarying vec2 vSide;')
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 at = instanceMatrix[3].xyz;
          vec3 toCam = normalize(vec3(cameraPosition.x - at.x, 0.0, cameraPosition.z - at.z));
          vec3 rightW = vec3(toCam.z, 0.0, -toCam.x);
          vec3 objectNormal = toCam;`,
        )
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = (viewMatrix * vec4(objectNormal, 0.0)).xyz;\nvSide = vec2(position.x / ' + (w / 2).toFixed(2) + ', uv.y);')
        .replace('#include <begin_vertex>', 'vec3 transformed = position;')
        .replace(
          '#include <project_vertex>',
          `float sx = length(instanceMatrix[0].xyz), sy = length(instanceMatrix[1].xyz);
          vec4 mvPosition = viewMatrix * vec4(at + rightW * position.x * sx + vec3(0.0, position.y * sy, 0.0), 1.0);
          float dc = distance(at.xz, cameraPosition.xz);
          gl_Position = dc <= uNear || dc > uFar ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mvPosition;`,
        )
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(at + rightW * position.x * sx + vec3(0.0, position.y * sy, 0.0), 1.0);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSide;')
        // Averaged with empty texels: undo that, and keep thin parts from vanishing far away.
        .replace('#include <map_fragment>', 'vec4 tc = texture2D(map, vMapUv);\ndiffuseColor.rgb *= tc.rgb / max(tc.a, 0.02);\ndiffuseColor.a = min(1.0, tc.a * 1.55);')
        // A round crown: normals fan out to the sides and up.
        .replace('#include <normal_fragment_begin>', 'vec3 nz = normalize(vNormal);\nvec3 upV = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));\nvec3 nx = normalize(cross(upV, nz));\nvec3 normal = normalize(nz * 0.55 + nx * vSide.x * 0.9 + upV * (0.25 + 0.6 * vSide.y));\nvec3 nonPerturbedNormal = normal;');
    };
    mat.customProgramCacheKey = () => `cz-treepic-${w}-${h}`;
    const im = new THREE.InstancedMesh(g, mat, count);
    im.frustumCulled = false;
    let n = 0;
    this.trees.forEach((t, i) => {
      if (t.kind !== kind) return;
      im.setMatrixAt(n, this.matrix(i, M));
      im.setColorAt(n++, this.hue(i, kind, COL));
    });
    im.userData.rt = rt;
    return im;
  }

  private tufts(tx: { map: THREE.Texture; alphaMap: THREE.Texture }, L: Tuft): THREE.InstancedMesh {
    const C = new Cards();
    for (const a of [0.2, 1.3, 2.4]) C.quad(v(-Math.cos(a) * 0.5, -0.05, -Math.sin(a) * 0.5), v(Math.cos(a), 0, Math.sin(a)), v(0, 0.62, 0), UV[L.cell], () => v(0, 1, 0), (p) => 0.55 + p.y * 1.1);
    const mat = new THREE.MeshStandardMaterial({ ...tx, vertexColors: true, roughness: 0.9, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, envMapIntensity: 0.7 });
    const time = this.uTime;
    const R = L.reach;
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float gd = distance(instanceMatrix[3].xz, cameraPosition.xz);
          transformed *= 1.0 - smoothstep(${(R * 0.6).toFixed(1)}, ${R.toFixed(1)}, gd);
          transformed.xz += position.y * 0.22 * vec2(sin(uTime * 1.7 + instanceMatrix[3].x * 0.35), cos(uTime * 1.3 + instanceMatrix[3].z * 0.3));`);
      soft(sh);
      leafy(sh, false);
    };
    mat.customProgramCacheKey = () => `cz-tuft-${R}`;
    const im = new THREE.InstancedMesh(C.geometry(), mat, TUFT_MAX);
    im.count = 0;
    im.frustumCulled = false;
    im.receiveShadow = true;
    im.setColorAt(0, COL.setRGB(1, 1, 1));
    return im;
  }

  /** Tufts (or stones, scale < 0) of one 12 m cell: x, y, z, scale, rotation, tint. */
  private cell(cx: number, cz: number): Float32Array {
    const key = `${cx},${cz}`;
    const old = this.cells.get(key);
    if (old) return old;
    if (this.cells.size > 900) this.cells.clear();
    const { hf, taken, roadDist } = this.map;
    const L = this.look;
    const rnd = mulberry(((cx * 73856093) ^ (cz * 19349663)) >>> 0);
    const out: number[] = [];
    const n = Math.round(L.n * this.density);
    for (let i = 0; i < n; i++) {
      const x = (cx + rnd()) * 12,
        z = (cz + rnd()) * 12,
        s = rnd(),
        r = rnd() * 6.28,
        q = rnd();
      const sf = hf.surfaceAt(x, z);
      const stone = q < L.share;
      if (sf === Surf.Asphalt || sf === Surf.Concrete || (sf === Surf.Rock && !stone) || (sf !== Surf.Grass && !L.anywhere && !stone)) continue;
      const k = Math.round((z - hf.z0) / hf.cell) * (hf.n + 1) + Math.round((x - hf.x0) / hf.cell);
      if (taken[k] || roadDist[k]! < 6.5) continue;
      const y = hf.height(x, z);
      if (y < hf.water + 0.35) continue;
      const m = macroNoise(x, z);
      if (stone) out.push(x, y, z, -(0.1 + s * s * 0.5), r, m);
      // Longer where the ground is lush.
      else out.push(x, y, z, (0.45 + s * 0.75) * (1.2 - 0.5 * m) * L.size, r, m);
    }
    const a = Float32Array.from(out);
    this.cells.set(key, a);
    return a;
  }

  update(cams: THREE.Vector3[], dt: number): void {
    this.uTime.value += dt;
    const moved = cams.length !== this.last.length || cams.some((c, i) => c.distanceToSquared(this.last[i]!) > 100);
    if (moved) {
      this.last = cams.map((c) => c.clone());
      const R = this.uNear.value + 14;
      const n: number[] = KINDS.map(() => 0);
      const seen = new Set<number>();
      for (const c of cams)
        for (let tx = Math.floor((c.x - R) / TILE); tx <= Math.floor((c.x + R) / TILE); tx++)
          for (let tz = Math.floor((c.z - R) / TILE); tz <= Math.floor((c.z + R) / TILE); tz++) {
            const k = tx * 1000 + tz;
            if (seen.has(k)) continue;
            seen.add(k);
            for (const i of this.tiles.get(k) ?? []) {
              const t = this.trees[i]!;
              const im = this.near[t.kind]!;
              if (n[t.kind]! >= NEAR_MAX || !cams.some((q) => (q.x - t.x) ** 2 + (q.z - t.z) ** 2 < R * R)) continue;
              im.setMatrixAt(n[t.kind]!, this.matrix(i, M));
              im.setColorAt(n[t.kind]!, this.hue(i, t.kind, COL));
              n[t.kind]!++;
            }
          }
      this.near.forEach((im, k) => {
        im.count = n[k]!;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      });
    }
    // Grass cells.
    const L = this.look;
    const R = L.reach;
    const key = cams.map((c) => `${Math.floor(c.x / 6)},${Math.floor(c.z / 6)}`).join('|');
    if (key === this.grassKey || (!this.density && this.grass.count === 0 && !this.stones)) return;
    this.grassKey = key;
    let n = 0,
      st = 0;
    const seen = new Set<string>();
    for (const c of cams)
      for (let cx = Math.floor((c.x - R) / 12); cx <= Math.floor((c.x + R) / 12); cx++)
        for (let cz = Math.floor((c.z - R) / 12); cz <= Math.floor((c.z + R) / 12); cz++) {
          const id = `${cx},${cz}`;
          if (seen.has(id) || Math.hypot((cx + 0.5) * 12 - c.x, (cz + 0.5) * 12 - c.z) > R + 9) continue;
          seen.add(id);
          const a = this.cell(cx, cz);
          for (let i = 0; i < a.length; i += 6) {
            const s = a[i + 3]!,
              m = a[i + 5]!;
            Q.setFromAxisAngle(UP, a[i + 4]!);
            if (s < 0) {
              if (!this.stones || st >= 1400) continue;
              this.stones.setMatrixAt(st++, M.compose(P.set(a[i]!, a[i + 1]!, a[i + 2]!), Q, S.setScalar(-s)));
              continue;
            }
            if (n >= TUFT_MAX) continue;
            this.grass.setMatrixAt(n, M.compose(P.set(a[i]!, a[i + 1]!, a[i + 2]!), Q, S.set(1.05 * s, s * 0.82, 1.05 * s)));
            const [c0, c1] = L.col,
              w = (a[i + 4]! * 5) % 1;
            COL.setRGB(c0[0] + (c1[0] - c0[0]) * m, c0[1] + (c1[1] - c0[1]) * m, c0[2] + (c1[2] - c0[2]) * m).multiplyScalar(0.8 + 0.4 * w);
            this.grass.setColorAt(n++, COL);
          }
        }
    this.grass.count = n;
    this.grass.instanceMatrix.needsUpdate = true;
    this.grass.instanceColor!.needsUpdate = true;
    if (this.stones) {
      this.stones.count = st;
      this.stones.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of [...this.near, ...this.far, ...this.proxies, this.grass, this.stones]) {
      if (!m) continue;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      (m.userData.rt as THREE.WebGLRenderTarget | undefined)?.dispose();
      m.dispose();
    }
  }
}
const M = new THREE.Matrix4(),
  P = new THREE.Vector3(),
  S = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  UP = new THREE.Vector3(0, 1, 0),
  COL = new THREE.Color();
