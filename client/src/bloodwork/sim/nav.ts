/** Walkable grid with floors stacked on top of each other, found by dropping rays through the level; A* over it. */
import { Vector3 } from 'three';
import type { Level } from './level';

const S = 0.4;
interface Cell {
  x: number;
  z: number;
  y: number;
  /** Room to the nearest wall (cells). */
  edge: number;
  next: number[];
}
export class Nav {
  readonly cells: Cell[] = [];
  private at = new Map<number, number[]>();
  private g: Float32Array;
  private from: Int32Array;
  private mark: Int32Array;
  private run = 0;
  constructor(level: Level, lo: Vector3, hi: Vector3) {
    const key = (i: number, k: number): number => i * 4096 + k;
    const ni = Math.ceil((hi.x - lo.x) / S), nk = Math.ceil((hi.z - lo.z) / S);
    const o = new Vector3(), up = new Vector3(0, 1, 0), dn = new Vector3(0, -1, 0);
    for (let i = 0; i < ni; i++)
      for (let k = 0; k < nk; k++) {
        const x = lo.x + (i + 0.5) * S, z = lo.z + (k + 0.5) * S, list: number[] = [];
        for (let y = hi.y, n = 0; n < 5 && y > lo.y; n++) {
          const h = level.ray(o.set(x, y, z), dn, y - lo.y + 0.5, WORLD);
          if (!h) break;
          const f = y - h.t;
          if (h.normal.y > 0.78 && h.t > 0.02 && level.free(o.set(x, f + 0.3, z), up, 1.6) >= 1.55) {
            list.push(this.cells.length);
            this.cells.push({ x, z, y: f, edge: 9, next: [] });
          }
          y = f - 0.3;
        }
        if (list.length) this.at.set(key(i, k), list);
      }
    const d = new Vector3();
    for (const [kk, list] of this.at) {
      const i = Math.floor(kk / 4096), k = kk % 4096;
      for (const a of list) {
        const A = this.cells[a]!;
        for (let di = -1; di <= 1; di++)
          for (let dk = -1; dk <= 1; dk++) {
            if (!di && !dk) continue;
            for (const b of this.at.get(key(i + di, k + dk)) ?? []) {
              const B = this.cells[b]!;
              if (Math.abs(B.y - A.y) > 0.36) continue;
              const y = Math.max(A.y, B.y);
              const l = Math.hypot(di, dk) * S;
              d.set(di * S, 0, dk * S).normalize();
              if (level.free(o.set(A.x, y + 0.45, A.z), d, l + 0.12) >= l + 0.11 && level.free(o.set(A.x, y + 1.3, A.z), d, l + 0.12) >= l + 0.11) A.next.push(b);
            }
          }
        if (A.next.length < 8) A.edge = 0;
      }
    }
    for (let pass = 0; pass < 2; pass++) for (const c of this.cells) for (const n of c.next) c.edge = Math.min(c.edge, this.cells[n]!.edge + 1);
    this.g = new Float32Array(this.cells.length);
    this.from = new Int32Array(this.cells.length);
    this.mark = new Int32Array(this.cells.length);
    this.lo = lo.clone();
  }
  private lo: Vector3;
  nearest(p: Vector3): number {
    const i = Math.floor((p.x - this.lo.x) / S), k = Math.floor((p.z - this.lo.z) / S);
    let best = -1, bd = 1e9;
    for (let r = 0; r < 5 && best < 0; r++)
      for (let di = -r; di <= r; di++)
        for (let dk = -r; dk <= r; dk++)
          for (const c of this.at.get((i + di) * 4096 + k + dk) ?? []) {
            const C = this.cells[c]!, dd = Math.hypot(C.x - p.x, C.z - p.z) + Math.abs(C.y - p.y) * 2 + (C.next.length < 3 ? 3 : 0);
            if (dd < bd) (bd = dd), (best = c);
          }
    return best;
  }
  path(a: Vector3, b: Vector3): Vector3[] {
    const s = this.nearest(a), e = this.nearest(b);
    if (s < 0 || e < 0) return [];
    const run = ++this.run, { g, from, mark, cells } = this, E = cells[e]!;
    const h = (c: number): number => Math.hypot(cells[c]!.x - E.x, cells[c]!.z - E.z) + Math.abs(cells[c]!.y - E.y);
    const open: { c: number; f: number }[] = [{ c: s, f: h(s) }];
    g[s] = 0;
    from[s] = -1;
    mark[s] = run;
    let best = s, bh = h(s);
    for (let n = 0; open.length && n < 9000; n++) {
      // Binary heap pop.
      const top = open[0]!, last = open.pop()!;
      if (open.length) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= open.length) break;
          if (c + 1 < open.length && open[c + 1]!.f < open[c]!.f) c++;
          if (open[c]!.f >= last.f) break;
          open[i] = open[c]!;
          i = c;
        }
        open[i] = last;
      }
      const c = top.c;
      if (top.f > g[c]! + h(c) + 1e-3) continue;
      if (h(c) < bh) (bh = h(c)), (best = c);
      if (c === e) break;
      for (const m of cells[c]!.next) {
        const M = cells[m]!, C = cells[c]!;
        const w = g[c]! + Math.hypot(M.x - C.x, M.z - C.z) * (M.edge === 0 ? 2.6 : M.edge === 1 ? 1.35 : 1) + Math.abs(M.y - C.y) * 1.5;
        if (mark[m] === run && w >= g[m]!) continue;
        mark[m] = run;
        g[m] = w;
        from[m] = c;
        const f = w + h(m);
        let i = open.push({ c: m, f }) - 1;
        const it = open[i]!;
        while (i > 0) {
          const u = (i - 1) >> 1;
          if (open[u]!.f <= f) break;
          open[i] = open[u]!;
          i = u;
        }
        open[i] = it;
      }
    }
    const raw: Vector3[] = [];
    for (let c = mark[e] === run ? e : best; c >= 0; c = from[c]!) raw.push(new Vector3(cells[c]!.x, cells[c]!.y, cells[c]!.z));
    raw.reverse();
    return this.pull(raw);
  }
  /** Drop corners that the straight line does not need. */
  private pull(p: Vector3[]): Vector3[] {
    const out: Vector3[] = [];
    let i = 0;
    while (i < p.length) {
      out.push(p[i]!);
      let j = Math.min(p.length - 1, i + 14);
      while (j > i + 1 && !this.clear(p[i]!, p[j]!)) j--;
      i = j > i ? j : p.length;
    }
    return out;
  }
  clear(a: Vector3, b: Vector3): boolean {
    const l = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(l / 0.2);
    let y = a.y;
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const cell = (this.at.get(Math.floor((x - this.lo.x) / S) * 4096 + Math.floor((z - this.lo.z) / S)) ?? []).map((c) => this.cells[c]!).find((c) => Math.abs(c.y - y) < 0.4);
      if (!cell || cell.edge === 0) return false;
      y = cell.y;
    }
    return Math.abs(y - b.y) < 0.4;
  }
  /** A random standing place at least `min` from a point. */
  random(r: () => number, away?: Vector3, min = 0): Vector3 | null {
    for (let k = 0; k < 40; k++) {
      const c = this.cells[Math.floor(r() * this.cells.length)];
      if (c && c.edge >= 1 && c.next.length === 8 && (!away || Math.hypot(c.x - away.x, c.z - away.z) >= min * (1 - k / 50))) return new Vector3(c.x, c.y, c.z);
    }
    return null;
  }
}
import { groups, LAYER } from './level';
const WORLD = groups(0xffff, LAYER.WORLD);
