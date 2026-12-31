import type { Level } from './level';

/**
 * Bot navigation: a 1 m grid of walkable cells, layered by height (ground,
 * stairs, upper floors, crate tops), linked to neighbours you can walk / step to.
 * Paths come from A*.
 */
export interface NavNode {
  x: number;
  y: number;
  z: number;
  links: number[];
}

const CELL = 1;
const CLEAR = 1.7;
const R = 0.3;

export class NavGrid {
  readonly nodes: NavNode[] = [];
  private cells = new Map<number, number[]>();
  private readonly ox: number;
  private readonly oz: number;

  constructor(
    level: Level,
    halfX: number,
    halfZ: number,
  ) {
    this.ox = -halfX;
    this.oz = -halfZ;
    const nx = Math.floor((2 * halfX) / CELL);
    const nz = Math.floor((2 * halfZ) / CELL);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x = this.ox + (i + 0.5) * CELL;
        const z = this.oz + (j + 0.5) * CELL;
        const heights = new Set<number>([0]);
        for (const b of level.query(x - R, z - R, x + R, z + R)) {
          if (b.mat === 'invisible') continue;
          if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) heights.add(+b.y1.toFixed(3));
        }
        const ids: number[] = [];
        for (const y of heights) {
          if (level.blocked(x - R, y + 0.5, z - R, x + R, y + CLEAR, z + R)) continue;
          // Need ground under the whole cell centre.
          if (y > 0 && level.floorAt(x, z, y + 0.01) < y - 0.01) continue;
          ids.push(this.nodes.length);
          this.nodes.push({ x, y, z, links: [] });
        }
        if (ids.length) this.cells.set(i * 10000 + j, ids);
      }
    // Links.
    for (const [key, ids] of this.cells) {
      const i = Math.floor(key / 10000);
      const j = key % 10000;
      for (const a of ids) {
        const na = this.nodes[a]!;
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ] as Array<[number, number]>) {
          const other = this.cells.get((i + di) * 10000 + (j + dj));
          if (!other) continue;
          for (const b of other) {
            const nb = this.nodes[b]!;
            if (Math.abs(nb.y - na.y) > 1.0) continue;
            // Diagonals must not cut corners.
            if (di && dj && (!this.walk(i + di, j, na.y) || !this.walk(i, j + dj, na.y))) continue;
            const mx = (na.x + nb.x) / 2;
            const mz = (na.z + nb.z) / 2;
            const y = Math.max(na.y, nb.y);
            if (level.blocked(mx - R, y + 0.55, mz - R, mx + R, y + CLEAR, mz + R)) continue;
            na.links.push(b);
          }
        }
      }
    }
  }

  private walk(i: number, j: number, y: number): boolean {
    return (this.cells.get(i * 10000 + j) ?? []).some((n) => Math.abs(this.nodes[n]!.y - y) <= 1.0);
  }

  /** Nearest node to a position (same floor preferred). */
  /** The walkable node closest to a point; with `comp`, only nodes of that connected area (searched further out). */
  nearest(x: number, y: number, z: number, maxDy = Infinity, comp = -1): number {
    const i = Math.floor((x - this.ox) / CELL);
    const j = Math.floor((z - this.oz) / CELL);
    let best = -1;
    let bd = Infinity;
    for (let r = 0; r < (comp < 0 ? 4 : 12) && best < 0; r++)
      for (let di = -r; di <= r; di++)
        for (let dj = -r; dj <= r; dj++) {
          for (const n of this.cells.get((i + di) * 10000 + (j + dj)) ?? []) {
            const nd = this.nodes[n]!;
            if (Math.abs(nd.y - y) > maxDy || (comp >= 0 && this.component(n) !== comp)) continue;
            const d = (nd.x - x) ** 2 + (nd.z - z) ** 2 + (nd.y - y) ** 2 * 4;
            if (d < bd) {
              bd = d;
              best = n;
            }
          }
        }
    return best;
  }

  /** The biggest connected area: the playable map (the rest is crate tops, ledges and sealed pockets). */
  private main = -1;
  mainArea(): number {
    if (this.main >= 0 || !this.nodes.length) return this.main;
    const size = new Map<number, number>();
    for (let i = 0; i < this.nodes.length; i++) size.set(this.component(i), (size.get(this.component(i)) ?? 0) + 1);
    return (this.main = [...size].reduce((a, b) => (b[1] > a[1] ? b : a))[0]);
  }

  /** Connected-component id per node (so unreachable goals are rejected instantly). */
  private comp: Int32Array | null = null;
  component(n: number): number {
    if (!this.comp) {
      const c = new Int32Array(this.nodes.length).fill(-1);
      let id = 0;
      for (let i = 0; i < this.nodes.length; i++) {
        if (c[i]! >= 0) continue;
        const st = [i];
        c[i] = id;
        while (st.length) {
          const x = st.pop()!;
          for (const l of this.nodes[x]!.links) if (c[l]! < 0) {
            c[l] = id;
            st.push(l);
          }
        }
        id++;
      }
      this.comp = c;
    }
    return n < 0 ? -1 : this.comp[n]!;
  }

  /** A* path (node ids), or [] if unreachable. Binary heap open list. */
  path(from: number, to: number): number[] {
    if (from < 0 || to < 0 || this.component(from) !== this.component(to)) return [];
    if (from === to) return [to];
    const N = this.nodes;
    // Scratch arrays are reused between searches; `stamp` marks what this one has touched (2n = open, 2n + 1 = closed).
    let S = this.scratch;
    if (!S || S.g.length !== N.length) S = this.scratch = { g: new Float32Array(N.length), came: new Int32Array(N.length), stamp: new Int32Array(N.length), n: 0 };
    const { g, came, stamp } = S;
    const open = ++S.n * 2;
    const closed = open + 1;
    const T = N[to]!;
    const h = (a: number) => {
      const n = N[a]!;
      return Math.hypot(n.x - T.x, n.z - T.z) + Math.abs(n.y - T.y) * 2;
    };
    const keys: number[] = [0];
    const ids: number[] = [from];
    const push = (k: number, id: number) => {
      let i = keys.length;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (keys[p]! <= k) break;
        keys[i] = keys[p]!;
        ids[i] = ids[p]!;
        i = p;
      }
      keys[i] = k;
      ids[i] = id;
    };
    const pop = (): number => {
      const top = ids[0]!;
      const k = keys.pop()!;
      const id = ids.pop()!;
      const len = keys.length;
      if (len) {
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= len) break;
          if (c + 1 < len && keys[c + 1]! < keys[c]!) c++;
          if (keys[c]! >= k) break;
          keys[i] = keys[c]!;
          ids[i] = ids[c]!;
          i = c;
        }
        keys[i] = k;
        ids[i] = id;
      }
      return top;
    };
    g[from] = 0;
    came[from] = -1;
    stamp[from] = open;
    while (keys.length) {
      const cur = pop();
      if (cur === to) {
        const out: number[] = [];
        for (let c = cur; c >= 0; c = came[c]!) out.push(c);
        return out.reverse();
      }
      if (stamp[cur] === closed) continue;
      stamp[cur] = closed;
      const gc = g[cur]!;
      const nc = N[cur]!;
      for (const nb of nc.links) {
        const st = stamp[nb]!;
        if (st === closed) continue;
        const nn = N[nb]!;
        const ng = gc + (nn.x !== nc.x && nn.z !== nc.z ? 1.414 : 1) + Math.abs(nn.y - nc.y);
        if (st !== open || ng < g[nb]!) {
          g[nb] = ng;
          came[nb] = cur;
          stamp[nb] = open;
          push(ng + h(nb), nb);
        }
      }
    }
    return [];
  }
  private scratch: { g: Float32Array; came: Int32Array; stamp: Int32Array; n: number } | null = null;

  /** A random walkable node. */
  random(rand: () => number): number {
    return Math.floor(rand() * this.nodes.length);
  }
}
