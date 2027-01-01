/**
 * Geometry for everything built. A `Recorder` collects shapes per material; a `Batch` keeps one
 * recorder per square of ground, and turns each material into a single draw call in which every
 * square is culled on its own. Sizes are metres and textures follow them.
 */
import * as THREE from 'three';
import type { Mat } from './surfaces';

export type RGB = [number, number, number];
export type M4 = THREE.Matrix4 | null;
const cache = new Map<string, RGB>();
/** Linear colour from a CSS one, scaled. */
export function lin(hex: string, k = 1): RGB {
  let c = cache.get(hex);
  if (!c) {
    const q = new THREE.Color(hex);
    cache.set(hex, (c = [q.r, q.g, q.b]));
  }
  return k === 1 ? c : [c[0] * k, c[1] * k, c[2] * k];
}
export const WHITE: RGB = [1, 1, 1];

/** Windows of a wall, in metres. The first bay starts at u = 0, the first floor at v = 0. */
export interface Panes {
  bay: number;
  floor: number;
  w: number;
  h: number;
  /** Middle of the window above the middle of its floor. */
  up?: number;
  /** 1 framed, 2 curtain wall, 3 shop window, 4 with shutters, 5 round-headed. */
  kind?: 1 | 2 | 3 | 4 | 5;
  /** Index into the frame colours in surfaces.ts. */
  trim?: number;
  seed?: number;
}

class Floats {
  a: Float32Array;
  n = 0;
  constructor(start = 1536) {
    this.a = new Float32Array(start);
  }
  room(k: number): number {
    const at = this.n;
    this.n += k;
    if (this.n > this.a.length) {
      const b = new Float32Array(Math.max(this.n, this.a.length * 2));
      b.set(this.a);
      this.a = b;
    }
    return at;
  }
}
class Part {
  pos = new Floats();
  nor = new Floats();
  uv = new Floats(1024);
  col = new Floats();
  win = new Floats(64);
  idx: number[] = [];
  n = 0;
  walls = false;
}

const V = new THREE.Vector3();
const FACES: [number, number, number, number, number, number, number, number, number][] = [
  // normal, then the directions of u and v
  [1, 0, 0, 0, 0, -1, 0, 1, 0],
  [-1, 0, 0, 0, 0, 1, 0, 1, 0],
  [0, 1, 0, 1, 0, 0, 0, 0, -1],
  [0, -1, 0, 1, 0, 0, 0, 0, 1],
  [0, 0, 1, 1, 0, 0, 0, 1, 0],
  [0, 0, -1, -1, 0, 0, 0, 1, 0],
];

export class Recorder {
  readonly parts = new Map<Mat, Part>();
  part(mat: Mat): Part {
    let p = this.parts.get(mat);
    if (!p) this.parts.set(mat, (p = new Part()));
    return p;
  }
  private vertex(p: Part, m: M4, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, c: RGB): void {
    if (m) {
      const e = m.elements;
      const a = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!,
        b = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!,
        d = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
      x = a;
      y = b;
      z = d;
      const na = e[0]! * nx + e[4]! * ny + e[8]! * nz,
        nb = e[1]! * nx + e[5]! * ny + e[9]! * nz,
        nd = e[2]! * nx + e[6]! * ny + e[10]! * nz;
      const l = Math.hypot(na, nb, nd) || 1;
      nx = na / l;
      ny = nb / l;
      nz = nd / l;
    }
    let i = p.pos.room(3);
    p.pos.a[i] = x;
    p.pos.a[i + 1] = y;
    p.pos.a[i + 2] = z;
    i = p.nor.room(3);
    p.nor.a[i] = nx;
    p.nor.a[i + 1] = ny;
    p.nor.a[i + 2] = nz;
    i = p.uv.room(2);
    p.uv.a[i] = u;
    p.uv.a[i + 1] = v;
    i = p.col.room(3);
    p.col.a[i] = c[0];
    p.col.a[i + 1] = c[1];
    p.col.a[i + 2] = c[2];
    p.n++;
  }

  /** Box by centre and size; `scale` metres per texture tile, `skip` leaves out faces: r l t b f k (front +z, back −z). */
  box(mat: Mat, m: M4, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: RGB, scale = 1, skip = 'b'): void {
    const p = this.part(mat);
    const hx = sx / 2,
      hy = sy / 2,
      hz = sz / 2;
    for (let f = 0; f < 6; f++) {
      if (skip.includes('rltbfk'[f]!)) continue;
      const [nx, ny, nz, ux, uy, uz, vx, vy, vz] = FACES[f]!;
      const o = p.n;
      const hu = Math.abs(ux) * hx + Math.abs(uy) * hy + Math.abs(uz) * hz,
        hv = Math.abs(vx) * hx + Math.abs(vy) * hy + Math.abs(vz) * hz;
      for (let k = 0; k < 4; k++) {
        const s = k & 1 ? 1 : -1,
          t = k & 2 ? 1 : -1;
        this.vertex(p, m, cx + nx * hx + ux * hu * s + vx * hv * t, cy + ny * hy + uy * hu * s + vy * hv * t, cz + nz * hz + uz * hu * s + vz * hv * t, nx, ny, nz, (hu * (s + 1)) / scale, (hv * (t + 1)) / scale, col);
      }
      p.idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
  }

  /** Flat quad, corners bottom left, bottom right, top left, top right as seen from its front. */
  quad(mat: Mat, m: M4, a: number[], b: number[], c: number[], d: number[], col: RGB, uv: readonly number[] = [0, 0, 1, 1]): void {
    const p = this.part(mat);
    const ux = b[0]! - a[0]!,
      uy = b[1]! - a[1]!,
      uz = b[2]! - a[2]!,
      vx = c[0]! - a[0]!,
      vy = c[1]! - a[1]!,
      vz = c[2]! - a[2]!;
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const o = p.n;
    [a, b, c, d].forEach((q, k) => this.vertex(p, m, q[0]!, q[1]!, q[2]!, nx, ny, nz, k & 1 ? uv[2]! : uv[0]!, k & 2 ? uv[3]! : uv[1]!, col));
    p.idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }
  tri(mat: Mat, m: M4, a: number[], b: number[], c: number[], col: RGB, scale = 1): void {
    const p = this.part(mat);
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    const lu = Math.hypot(ux, uy, uz) || 1;
    const o = p.n;
    for (const q of [a, b, c]) {
      const dx = q[0]! - a[0]!, dy = q[1]! - a[1]!, dz = q[2]! - a[2]!;
      this.vertex(p, m, q[0]!, q[1]!, q[2]!, n[0]! / l, n[1]! / l, n[2]! / l, (dx * ux + dy * uy + dz * uz) / lu / scale, dy / scale, col);
    }
    p.idx.push(o, o + 1, o + 2);
  }
  /** Upright panel facing `yaw` (0 = +z), by its centre; `uv` = cell of a picture. */
  panel(mat: Mat, m: M4, cx: number, cy: number, cz: number, w: number, h: number, yaw: number, col: RGB, uv?: readonly number[]): void {
    const c = Math.cos(yaw) * (w / 2),
      s = Math.sin(yaw) * (w / 2);
    this.quad(mat, m, [cx - c, cy - h / 2, cz + s], [cx + c, cy - h / 2, cz - s], [cx - c, cy + h / 2, cz + s], [cx + c, cy + h / 2, cz - s], col, uv);
  }

  /**
   * A wall from (x0, z0) to (x1, z1), seen from the side where that runs left to right, from y0 to
   * y1. With `panes` it has windows: bays of about that width, fitted between `edge` margins.
   */
  wall(mat: Mat, m: M4, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, col: RGB, panes?: Panes | null, edge = 0.5): void {
    const p = this.part(mat);
    p.walls = true;
    const len = Math.hypot(x1 - x0, z1 - z0) || 1,
      hgt = y1 - y0;
    const nx = -(z1 - z0) / len,
      nz = (x1 - x0) / len;
    let bays = 0,
      bay = 1,
      fl = 1;
    if (panes) {
      bays = Math.max(0, Math.round((len - edge * 2) / panes.bay));
      if (bays < 1 && len - edge * 2 > panes.w + 0.2) bays = 1;
      bay = bays ? (len - edge * 2) / bays : 1;
      const floors = Math.max(1, Math.round(hgt / panes.floor));
      fl = hgt / floors;
    }
    const o = p.n;
    for (let k = 0; k < 4; k++) {
      const u = k & 1 ? 1 : 0,
        v = k & 2 ? 1 : 0;
      this.vertex(p, m, x0 + (x1 - x0) * u, y0 + hgt * v, z0 + (z1 - z0) * u, nx, 0, nz, u * len - (panes ? edge : 0), v * hgt, col);
    }
    // Vertices without windows were added before: keep the two lists in step.
    p.win.room(o * 8 + 32 - p.win.n);
    const w = Math.min(panes?.w ?? 0, bay - 0.02);
    for (let k = 0; k < 4; k++) p.win.a.set(panes && bays ? [bay, fl, w, Math.min(panes.h, fl - 0.02), panes.up ?? 0, (panes.kind ?? 1) + (panes.trim ?? 0) / 16 + 0.01, (panes.seed ?? 0) % 97, bays * bay] : [1, 1, 0, 0, 0, 0, 0, 0], (o + k) * 8);
    p.idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
  }

  /** Cylinder or cone standing on (x, y, z), or lying along x or z. */
  cyl(mat: Mat, m: M4, x: number, y: number, z: number, r0: number, r1: number, h: number, seg: number, col: RGB, o: { cap?: boolean; axis?: 'x' | 'y' | 'z'; scale?: number; flat?: boolean; base?: boolean } = {}): void {
    const p = this.part(mat);
    const ax = o.axis ?? 'y';
    const put = (cx: number, cy: number, cz: number, nx: number, ny: number, nz: number, u: number, v: number) => {
      if (ax === 'y') this.vertex(p, m, x + cx, y + cy, z + cz, nx, ny, nz, u, v, col);
      else if (ax === 'x') this.vertex(p, m, x + cy, y - cx, z + cz, ny, -nx, nz, u, v, col);
      else this.vertex(p, m, x + cx, y - cz, z + cy, nx, -nz, ny, u, v, col);
    };
    const sc = o.scale ?? 1,
      sl = (r0 - r1) / (h || 1);
    const base = p.n;
    if (o.flat) {
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2,
          b = ((i + 1) / seg) * Math.PI * 2,
          c = (a + b) / 2;
        const q = p.n;
        for (const [t, r, yy] of [[a, r0, 0], [b, r0, 0], [a, r1, h], [b, r1, h]] as number[][]) put(Math.sin(t!) * r!, yy!, Math.cos(t!) * r!, Math.sin(c), sl, Math.cos(c), (t! * r0) / sc, yy! / sc);
        p.idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3);
      }
    } else {
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2,
          s = Math.sin(a),
          c = Math.cos(a);
        put(s * r0, 0, c * r0, s, sl, c, (a * r0) / sc, 0);
        put(s * r1, h, c * r1, s, sl, c, (a * r0) / sc, h / sc);
      }
      for (let i = 0; i < seg; i++) {
        const q = base + i * 2;
        p.idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
      }
    }
    for (const [r, yy, d] of [[r1, h, 1], [r0, 0, -1]] as number[][]) {
      if (r! < 0.005 || o.cap === false || (d! < 0 && !o.base && ax === 'y')) continue;
      const q = p.n;
      put(0, yy!, 0, 0, d!, 0, 0, 0);
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        put(Math.sin(a) * r!, yy!, Math.cos(a) * r!, 0, d!, 0, (Math.sin(a) * r!) / sc, (Math.cos(a) * r!) / sc);
      }
      for (let i = 1; i <= seg; i++) d! > 0 ? p.idx.push(q, q + i, q + i + 1) : p.idx.push(q, q + i + 1, q + i);
    }
  }
  /** Round body from a profile of [radius, height] pairs. */
  lathe(mat: Mat, m: M4, x: number, y: number, z: number, prof: number[][], seg: number, col: RGB, scale = 1): void {
    for (let i = 0; i + 1 < prof.length; i++) {
      const [r0, h0] = prof[i]!,
        [r1, h1] = prof[i + 1]!;
      this.cyl(mat, m, x, y + h0!, z, r0!, r1!, h1! - h0! || 1e-4, seg, col, { cap: false, scale });
    }
  }
  /** Beam between two points. */
  beam(mat: Mat, m: M4, a: number[], b: number[], t: number, col: RGB, u = t, sides = 4): void {
    const d = V.set(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const l = d.length();
    if (l < 1e-4) return;
    const y = d.clone().divideScalar(l);
    const x = Math.abs(y.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(y).normalize();
    const z = x.clone().cross(y);
    const q = new THREE.Matrix4().makeBasis(x, y, z).setPosition(a[0]!, a[1]!, a[2]!);
    if (m) q.premultiply(m);
    if (sides === 4) this.box(mat, q, 0, l / 2, 0, t, l, u, col, 1, '');
    else this.cyl(mat, q, 0, 0, 0, t / 2, t / 2, l, sides, col, { base: true });
  }
  /** Pitched roof over a rectangle centred on (0, 0): ridge along z, or hipped. */
  roof(mat: Mat, m: M4, cx: number, y: number, cz: number, w: number, d: number, rise: number, over: number, col: RGB, o: { hip?: number; scale?: number; thick?: number; edge?: RGB } = {}): void {
    const sc = o.scale ?? 1,
      th = o.thick ?? 0.16;
    const hx = w / 2 + over,
      hz = d / 2 + over;
    const y0 = y - (over / (w / 2)) * rise,
      y1 = y + rise;
    const hip = o.hip ?? 0;
    const rz = Math.max(0.02, hz - hip);
    const slope = Math.hypot(hx, y1 - y0) / sc;
    // Two long sides.
    this.quad(mat, m, [cx + hx, y0, cz + hz], [cx + hx, y0, cz - hz], [cx, y1, cz + rz], [cx, y1, cz - rz], col, [0, 0, (2 * hz) / sc, slope]);
    this.quad(mat, m, [cx - hx, y0, cz - hz], [cx - hx, y0, cz + hz], [cx, y1, cz - rz], [cx, y1, cz + rz], col, [0, 0, (2 * hz) / sc, slope]);
    if (hip) {
      this.tri(mat, m, [cx - hx, y0, cz + hz], [cx + hx, y0, cz + hz], [cx, y1, cz + rz], col, sc);
      this.tri(mat, m, [cx + hx, y0, cz - hz], [cx - hx, y0, cz - hz], [cx, y1, cz - rz], col, sc);
    }
    // Fascia and soffit.
    const e = o.edge ?? [0.6, 0.58, 0.54];
    for (const s of [-1, 1]) {
      this.box('flat', m, cx + s * (hx - 0.03), y0 - th / 2, cz, 0.06, th, hz * 2, e, 1, '');
      if (!hip) for (const q of [-1, 1]) this.beam('flat', m, [cx + s * hx, y0 - th * 0.4, cz + q * (hz - 0.03)], [cx, y1 - th * 0.4, cz + q * (hz - 0.03)], th, e, 0.06);
      else this.box('flat', m, cx, y0 - th / 2, cz + s * (hz - 0.03), hx * 2, th, 0.06, e, 1, '');
    }
    this.quad('flat', m, [cx - hx, y0 - 0.02, cz - hz], [cx + hx, y0 - 0.02, cz - hz], [cx - hx, y0 - 0.02, cz + hz], [cx + hx, y0 - 0.02, cz + hz], [0.42, 0.4, 0.37]);
  }
  /** Any three.js geometry. */
  geo(mat: Mat, m: M4, g: THREE.BufferGeometry, col: RGB, uvScale = 1): void {
    const p = this.part(mat);
    const o = p.n;
    const P = g.attributes.position!,
      N = g.attributes.normal!,
      U = g.attributes.uv,
      C = g.attributes.color;
    for (let i = 0; i < P.count; i++) this.vertex(p, m, P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), U ? U.getX(i) * uvScale : 0, U ? U.getY(i) * uvScale : 0, C ? [C.getX(i) * col[0], C.getY(i) * col[1], C.getZ(i) * col[2]] : col);
    if (g.index) for (let i = 0; i < g.index.count; i++) p.idx.push(o + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) p.idx.push(o + i);
    g.dispose();
  }

  /** Finished geometry of one material, in compact form. */
  geometry(mat: Mat, walls: boolean): THREE.BufferGeometry {
    const p = this.parts.get(mat)!;
    const g = new THREE.BufferGeometry();
    const n = p.n;
    const nor = new Int8Array(n * 4),
      col = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 3; k++) {
        nor[i * 4 + k] = Math.round(p.nor.a[i * 3 + k]! * 127);
        // Colours reach a little past 1 on purpose: they are stored halved.
        col[i * 4 + k] = Math.min(255, Math.round(Math.sqrt(p.col.a[i * 3 + k]! / 2) * 255));
      }
    g.setAttribute('position', new THREE.BufferAttribute(p.pos.a.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(p.uv.a.slice(0, n * 2), 2));
    g.setAttribute('tint', new THREE.BufferAttribute(col, 4, true));
    if (walls) {
      const w = new Float32Array(n * 8);
      w.set(p.win.a.subarray(0, Math.min(p.win.n, n * 8)));
      const a = new Float32Array(n * 4),
        b = new Float32Array(n * 4);
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 4; k++) {
          a[i * 4 + k] = w[i * 8 + k]!;
          b[i * 4 + k] = w[i * 8 + 4 + k]!;
        }
      g.setAttribute('win', new THREE.BufferAttribute(a, 4));
      g.setAttribute('wio', new THREE.BufferAttribute(b, 4));
    }
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(p.idx), 1));
    return g;
  }
}

/** One recorder per square of ground. */
export class Batch {
  private readonly cells = new Map<string, { x: number; z: number; r: Recorder }>();
  readonly size: number;
  constructor(size = 160) {
    this.size = size;
  }
  /** The recorder for things standing at (x, z). */
  at(x: number, z: number): Recorder {
    const i = Math.floor(x / this.size),
      j = Math.floor(z / this.size);
    const k = `${i},${j}`;
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = { x: (i + 0.5) * this.size, z: (j + 0.5) * this.size, r: new Recorder() }));
    return c.r;
  }
  /** One mesh per material, each square a separately culled part of it. */
  build(mats: (m: Mat) => THREE.Material, walls: (m: Mat) => boolean, shadow: (m: Mat) => boolean): Cells {
    const byMat = new Map<Mat, { x: number; z: number; g: THREE.BufferGeometry }[]>();
    for (const c of this.cells.values())
      for (const mat of c.r.parts.keys()) {
        if (!c.r.parts.get(mat)!.n) continue;
        const l = byMat.get(mat) ?? [];
        l.push({ x: c.x, z: c.z, g: c.r.geometry(mat, walls(mat)) });
        byMat.set(mat, l);
      }
    this.cells.clear();
    const out: Cells['meshes'] = [];
    for (const [mat, list] of byMat) {
      const mesh = new THREE.BatchedMesh(list.length, list.reduce((n, q) => n + q.g.attributes.position!.count, 0), list.reduce((n, q) => n + q.g.index!.count, 0), mats(mat));
      mesh.sortObjects = false;
      mesh.castShadow = shadow(mat);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const at = list.map((q) => {
        const id = mesh.addInstance(mesh.addGeometry(q.g));
        mesh.setMatrixAt(id, I4);
        q.g.dispose();
        return { id, x: q.x, z: q.z, on: true };
      });
      out.push({ mesh, at });
    }
    return new Cells(out, this.size);
  }
}
const I4 = new THREE.Matrix4();

export class Cells {
  readonly group = new THREE.Group();
  constructor(
    readonly meshes: { mesh: THREE.BatchedMesh; at: { id: number; x: number; z: number; on: boolean }[] }[],
    readonly size: number,
  ) {
    for (const m of meshes) this.group.add(m.mesh);
  }
  /** Show only the squares within `far` of a camera. */
  near(cams: THREE.Vector3[], far: number): void {
    const lim = (far + this.size * 0.7) ** 2;
    for (const { mesh, at } of this.meshes)
      for (const q of at) {
        const on = cams.some((c) => (c.x - q.x) ** 2 + (c.z - q.z) ** 2 < lim);
        if (on !== q.on) mesh.setVisibleAt(q.id, (q.on = on));
      }
  }
  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.meshes) m.mesh.dispose();
  }
}
