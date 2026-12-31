/** Finding the way: how a bot walks into, through, up and out of a house. Three-free. */
import type { Home } from './place';
import type { World } from './world';

type P = [number, number];
const OUT = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
/** Homes by 64 m square, so that asking costs nothing. */
const grids = new WeakMap<Home[], Map<number, Home[]>>(), key = (x: number, z: number) => Math.floor(x / 64) * 1000 + Math.floor(z / 64);
function near(homes: Home[], x: number, z: number): Home[] {
  let g = grids.get(homes);
  if (!g) { g = new Map(); for (const h of homes) for (let i = Math.floor((h.x - h.w / 2 - 2) / 64); i <= Math.floor((h.x + h.w / 2 + 2) / 64); i++) for (let j = Math.floor((h.z - h.d / 2 - 2) / 64); j <= Math.floor((h.z + h.d / 2 + 2) / 64); j++) { const k = i * 1000 + j, l = g.get(k); if (l) l.push(h); else g.set(k, [h]); } grids.set(homes, g); }
  return g.get(key(x, z)) ?? [];
}
export const homeAt = (homes: Home[], x: number, z: number, y?: number): Home | null => near(homes, x, z).find((h) => Math.abs(x - h.x) < h.w / 2 && Math.abs(z - h.z) < h.d / 2 && (y === undefined || (y > h.base - 1 && y < h.base + 2.4))) ?? null;
/** The room a point is in, or −1 for outdoors. */
export function roomAt(h: Home, x: number, z: number): number {
  const a = x - h.x, c = z - h.z, [u0, v] = h.turn === 0 ? [a, c] : h.turn === 1 ? [-c, a] : h.turn === 2 ? [-a, -c] : [c, -a], u = u0! * h.m, w = h.draft.W, d = h.draft.D, i = Math.floor((u + w / 2) / 2), j = Math.floor((v! + d / 2) / 2);
  return i < 0 || j < 0 || i >= w / 2 || j >= d / 2 ? -1 : h.draft.place[j * (w / 2) + i] ?? -1;
}
const put = (h: Home, u: number, v: number): P => { u *= h.m; return h.turn === 0 ? [h.x + u, h.z + v] : h.turn === 1 ? [h.x + v, h.z - u] : h.turn === 2 ? [h.x - u, h.z - v] : [h.x - v, h.z + u]; };
/** Whether the straight way from a to b keeps clear of a house. */
function clear(h: Home, a: P, b: P): boolean {
  const x0 = h.x - h.w / 2 - 0.45, x1 = h.x + h.w / 2 + 0.45, z0 = h.z - h.d / 2 - 0.45, z1 = h.z + h.d / 2 + 0.45; let lo = 0, hi = 1;
  for (const [p, d, n, m] of [[a[0], b[0] - a[0], x0, x1], [a[1], b[1] - a[1], z0, z1]] as const) { if (Math.abs(d) < 1e-6) { if (p < n || p > m) return true; continue; } const s = (n - p) / d, t = (m - p) / d; lo = Math.max(lo, Math.min(s, t)); hi = Math.min(hi, Math.max(s, t)); }
  return lo >= hi;
}
/** A quick answer until a house has been mapped: the points to walk through from a to b by way of the doors of one house, the last being b; null when straight on will do. */
function route(h: Home, a: P, b: P): P[] | null {
  const ra = roomAt(h, ...a), rb = roomAt(h, ...b);
  if (ra === rb && (ra >= 0 || clear(h, a, b))) return null;
  // Points: a, b, each doorway, a step outside each outer door, and the four corners outside.
  const pts: P[] = [a, b], room: Array<[number, number]> = [[ra, ra], [rb, rb]], link: Array<[number, number]> = [];
  for (const [u, v, p, q] of h.draft.ways) {
    const at = put(h, u, v), n = pts.push(at) - 1; room.push([p, q]);
    if (q < 0 || p < 0) { room[n] = [Math.max(p, q), Math.max(p, q)]; const g = h.gates.reduce((s, o) => (Math.hypot(o[0] - at[0], o[1] - at[1]) < Math.hypot(s[0] - at[0], s[1] - at[1]) ? o : s), h.gates[0]!); if (!g) continue; const o = OUT[g[2]]!; pts.push([at[0] + o[0] * 1.7, at[1] + o[1] * 1.7]); room.push([-1, -1]); link.push([n, n + 1]); }
  }
  for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { pts.push([h.x + i * (h.w / 2 + 1.3), h.z + j * (h.d / 2 + 1.3)]); room.push([-1, -1]); }
  const steps = new Set(link.map(([, o]) => o)), n = pts.length, cost = pts.map(() => 1e9), from = pts.map(() => -1), done = pts.map(() => false); cost[0] = 0;
  const joined = (i: number, j: number): boolean => {
    if (link.some(([p, q]) => (p === i && q === j) || (p === j && q === i))) return true;
    const [p, q] = room[i]!, [r, s] = room[j]!;
    if (p === -1 && r === -1) { if (clear(h, pts[i]!, pts[j]!)) return true; const o = steps.has(i) ? i : steps.has(j) ? j : -1; if (o < 0) return false; const e = o === i ? j : i, d = link.find((l) => l[1] === o)![0]; return (pts[e]![0] - pts[o]![0]) * (pts[o]![0] - pts[d]![0]) + (pts[e]![1] - pts[o]![1]) * (pts[o]![1] - pts[d]![1]) > -0.01 && Math.hypot(pts[e]![0] - pts[o]![0], pts[e]![1] - pts[o]![1]) < 14; }
    return (p >= 0 && (p === r || p === s)) || (q >= 0 && (q === r || q === s));
  };
  for (;;) {
    let k = -1; for (let i = 0; i < n; i++) if (!done[i] && cost[i]! < 1e9 && (k < 0 || cost[i]! < cost[k]!)) k = i;
    if (k < 0) return null; if (k === 1) break; done[k] = true;
    for (let j = 1; j < n; j++) if (!done[j] && joined(k, j)) { const c = cost[k]! + Math.hypot(pts[j]![0] - pts[k]![0], pts[j]![1] - pts[k]![1]) + 0.2; if (c < cost[j]!) { cost[j] = c; from[j] = k; } }
  }
  const out: P[] = []; for (let k = 1; k > 0; k = from[k]!) out.unshift(pts[k]!);
  return out.length > 1 ? out : null;
}

const G = 0.4, M = 2.8, HOPS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Everywhere a body can stand in and round one house, found by walking it from its doors with the game's own collision, a little each tick. */
class Nav {
  private ys: number[] = []; private cell: number[] = []; private to: number[][] = []; private at = new Map<number, number[]>(); private head = 0;
  private x0: number; private z0: number; private nx: number; private nz: number;
  constructor(private w: World, h: Home, readonly made: number) {
    this.x0 = h.x - h.w / 2 - M; this.z0 = h.z - h.d / 2 - M; this.nx = Math.ceil((h.w + M * 2) / G); this.nz = Math.ceil((h.d + M * 2) / G);
    for (const [gx, gz, q] of h.gates) for (const d of [1.2, 2, 2.6]) { const x = gx + OUT[q]![0] * d, z = gz + OUT[q]![1] * d, i = Math.round((x - this.x0) / G), j = Math.round((z - this.z0) / G), f = w.support(x, z, h.base + 0.5); if (i >= 0 && j >= 0 && i < this.nx && j < this.nz && !w.blocker(this.x0 + i * G, this.z0 + j * G, f)) this.node(i, j, f); }
  }
  get ready(): boolean { return this.head >= this.ys.length; }
  has(x: number, z: number): boolean { return x > this.x0 + 0.3 && z > this.z0 + 0.3 && x < this.x0 + (this.nx - 1) * G - 0.3 && z < this.z0 + (this.nz - 1) * G - 0.3; }
  private node(i: number, j: number, y: number): number {
    const c = j * this.nx + i, l = this.at.get(c); if (l) { for (const k of l) if (Math.abs(this.ys[k]! - y) < 0.5) return k; }
    const k = this.ys.push(y) - 1; this.cell.push(c); this.to.push([]); if (l) l.push(k); else this.at.set(c, [k]); return k;
  }
  /** Walks on from `n` more places; gives back what was not needed. */
  grow(n: number): number {
    for (; n > 0 && this.head < this.ys.length; n--) {
      const k = this.head++, c = this.cell[k]!, i = c % this.nx, j = (c - i) / this.nx, y = this.ys[k]!;
      for (const [a, b] of HOPS) { const p = i + a, q = j + b; if (p < 0 || q < 0 || p >= this.nx || q >= this.nz) continue; const x = this.x0 + p * G, z = this.z0 + q * G, f = this.w.support(x, z, y); if (f < y - 1.1 || this.w.blocker(x, z, f)) continue; this.to[k]!.push(this.node(p, q, f)); }
    }
    return n;
  }
  private nearest(x: number, y: number, z: number): number {
    const i0 = Math.round((x - this.x0) / G), j0 = Math.round((z - this.z0) / G); let best = -1, bd = 9;
    for (let i = i0 - 3; i <= i0 + 3; i++) for (let j = j0 - 3; j <= j0 + 3; j++) { if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue; for (const k of this.at.get(j * this.nx + i) ?? []) { const d = Math.hypot(this.x0 + i * G - x, this.z0 + j * G - z) + Math.abs(this.ys[k]! - y) * 1.5; if (d < bd) { bd = d; best = k; } } }
    return best;
  }
  private open(a: number, b: number): boolean {
    const [ax, az] = this.point(a), [bx, bz] = this.point(b), ay = this.ys[a]!, by = this.ys[b]!, n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2);
    for (let k = 1; k < n; k++) { const t = k / n, i = Math.round((ax + (bx - ax) * t - this.x0) / G), j = Math.round((az + (bz - az) * t - this.z0) / G), y = ay + (by - ay) * t; if (!this.at.get(j * this.nx + i)?.some((q) => Math.abs(this.ys[q]! - y) < 0.6)) return false; }
    return true;
  }
  private point(k: number): P { const c = this.cell[k]!, i = c % this.nx; return [this.x0 + i * G, this.z0 + ((c - i) / this.nx) * G]; }
  /** From one place to another; whichever of them lies outside the map is met at its edge. */
  path(x: number, y: number, z: number, gx: number, gy: number, gz: number): P[] | null {
    const here = this.has(x, z), there = this.has(gx, gz); if (!here && !there) return null;
    const [sx, sy, sz, tx, ty, tz] = here ? [x, y, z, gx, gy, gz] : [gx, gy, gz, x, y, z], start = this.nearest(sx, sy, sz); if (start < 0) return null;
    const goal = here && there ? this.nearest(tx, ty, tz) : -1; if (here && there && goal < 0) return null;
    const from = new Int32Array(this.ys.length).fill(-1), hops = new Int32Array(this.ys.length), list = [start]; from[start] = start; let end = -1, bd = 1e9;
    for (let n = 0; n < list.length; n++) {
      const k = list[n]!; if (k === goal) { end = k; break; }
      if (goal < 0) { const c = this.cell[k]!, i = c % this.nx, j = (c - i) / this.nx; if (i < 2 || j < 2 || i > this.nx - 3 || j > this.nz - 3) { const [a, b] = this.point(k), d = Math.hypot(a - tx, b - tz) + hops[k]! * G * 0.9; if (d < bd) { bd = d; end = k; } } }
      for (const m of this.to[k]!) if (from[m]! < 0) { from[m] = k; hops[m] = hops[k]! + 1; list.push(m); }
    }
    if (end < 0) return null;
    const all = [end]; while (all[0] !== start) all.unshift(from[all[0]!]!);
    if (!here) all.reverse();
    const out: P[] = []; for (let a = 0; a < all.length - 1; ) { let b = Math.min(all.length - 1, a + 40); while (b > a + 1 && !this.open(all[a]!, all[b]!)) b--; out.push(this.point(all[b]!)); a = b; }
    out.push([gx, gz]); return out;
  }
}
export class Paths {
  private navs = new Map<Home, Nav>(); private queue: Nav[] = [];
  constructor(private w: World) {}
  tick(): void { let left = 140; while (left > 0 && this.queue.length) { left = this.queue[0]!.grow(left); if (this.queue[0]!.ready) this.queue.shift(); } }
  private map(h: Home, now: number): Nav { let n = this.navs.get(h); if (!n) { n = new Nav(this.w, h, now); this.navs.set(h, n); this.queue.push(n); } return n; }
  /** Something is in the way that the map does not show: walk that house again. */
  renew(x: number, z: number, now: number): void { const h = homeAt(this.w.island.homes, x, z), n = h && this.navs.get(h); if (h && n?.ready && now - n.made > 8) this.navs.delete(h); }
  /** The points to walk through from (x, y, z) to the goal, or none when straight on will do. A goal without a height is on the ground floor. */
  find(x: number, y: number, z: number, gx: number, gy: number, gz: number, now: number): P[] {
    const homes = this.w.island.homes, far = Math.hypot(gx - x, gz - z), a: P = [x, z], b: P = [gx, gz];
    let h = homeAt(homes, x, z) ?? (far < 60 ? homeAt(homes, gx, gz) : null);
    // Out in the open: a house standing between here and there is walked round.
    for (let d = 2; !h && d < Math.min(far, 14); d += 3) h = homeAt(homes, x + ((gx - x) * d) / far, z + ((gz - z) * d) / far);
    if (!h) return [];
    const n = this.map(h, now); if (Number.isNaN(gy)) gy = h.base + 0.1;
    return (n.ready ? n.path(x, y, z, gx, gy, gz) : null) ?? (y < h.base + 2.4 ? route(h, a, b) : null) ?? [];
  }
}
