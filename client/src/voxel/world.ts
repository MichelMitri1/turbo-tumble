/**
 * Chunk storage, flood-fill lighting (sky + block channels), edits, ray casting and collision
 * queries. No rendering code lives here, so the same class runs in node tests.
 */
import { B, OPACITY, OPAQUE, EMIT, defs, emitOf, collisionOf, selectOf, type Box } from './blocks';
import { Generator, H, SEA, VOL, type Dim, type ChunkData } from './gen';
import { hashStr } from './noise';
import { chestPartnerOffset } from './chests';

export { H, SEA };
export class Chunk {
  light = new Uint8Array(VOL);
  /** Lowest y that receives direct sunlight, per column. */
  top = new Uint8Array(256);
  lit = false; dirty = true; urgent = false; meshed = false;
  constructor(public cx: number, public cz: number, public blocks: Uint16Array, public biome: Uint8Array, public tint: Uint8Array, public loot: number[] = [], public spawners: number[] = [], public marks: number[] = []) {}
}
export const ckey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);
const DX = [1, -1, 0, 0, 0, 0], DY = [0, 0, 1, -1, 0, 0], DZ = [0, 0, 0, 0, 1, -1];
export type Hit = { x: number; y: number; z: number; v: number; face: number; dist: number; px: number; py: number; pz: number };

/** Towards a door's hinge edge, by facing. */
const DOOR_DX = [-1, 0, 1, 0], DOOR_DZ = [0, -1, 0, 1];

export class World {
  chunks = new Map<number, Chunk>();
  /** Player/simulation edits per chunk: cell index → block value. */
  edits = new Map<number, Map<number, number>>();
  /** Multiplayer: every local change (not ones arriving from the network). */
  onEdit?: (x: number, y: number, z: number, v: number) => void;
  /** True while an edit from another player is being applied. */
  remote = false;
  /** Multiplayer authority: other players' positions, kept loaded so their creatures live. */
  extraCenters: [number, number][] = [];
  readonly seed: number; readonly gen: Generator;
  private pending = new Set<number>();
  private lastKey = NaN; private last: Chunk | undefined;
  /** Called after any block change (for neighbour updates, fluids, etc.). */
  onChange: ((x: number, y: number, z: number, old: number, v: number) => void) | null = null;
  /** Supplies chunk data asynchronously (workers). */
  request: ((cx: number, cz: number) => void) | null = null;
  onUnload: ((c: Chunk) => void) | null = null;

  onProvide: ((c: Chunk) => void) | null = null;

  constructor(public seedText: string, public readonly dim: Dim = 'overworld', public readonly generation = 2) { this.seed = hashStr(seedText); this.gen = new Generator(this.seed, dim, generation); }

  chunk(cx: number, cz: number): Chunk | undefined {
    const k = ckey(cx, cz);
    if (k === this.lastKey) return this.last;
    const c = this.chunks.get(k);
    if (c) { this.lastKey = k; this.last = c; }
    return c;
  }
  loaded(x: number, z: number): boolean { return !!this.chunk(Math.floor(x) >> 4, Math.floor(z) >> 4); }
  ready(x: number, z: number): boolean { return !!this.chunk(Math.floor(x) >> 4, Math.floor(z) >> 4)?.lit; }

  // ── Blocks ─────────────────────────────────────────────────────────────────────────────────────
  get(x: number, y: number, z: number): number {
    if (y < 0 || y >= H) return 0;
    const c = this.chunk(x >> 4, z >> 4);
    return c ? c.blocks[(y << 8) | ((z & 15) << 4) | (x & 15)] : 0;
  }
  id(x: number, y: number, z: number): number { return this.get(x, y, z) >> 4; }
  /** Floating-point convenience. */
  at(x: number, y: number, z: number): number { return this.get(Math.floor(x), Math.floor(y), Math.floor(z)); }

  set(x: number, y: number, z: number, v: number): boolean {
    if (y < 1 || y >= H) return false;
    const c = this.chunk(x >> 4, z >> 4);
    if (!c) return false;
    const i = (y << 8) | ((z & 15) << 4) | (x & 15), old = c.blocks[i];
    if (old === v) return false;
    c.blocks[i] = v;
    const k = ckey(c.cx, c.cz);
    let e = this.edits.get(k);
    if (!e) this.edits.set(k, (e = new Map()));
    e.set(i, v);
    if (c.lit) this.relight(x, y, z, v);
    this.touch(c, x & 15, z & 15, true);
    this.onChange?.(x, y, z, old, v);
    if (!this.remote) this.onEdit?.(x, y, z, v);
    // Breaking/reorienting one half restores its surviving partner to a single
    // chest. Metadata changes preserve the block entity and its contents.
    if (old >> 4 === B.chest && old & 12 && (v >> 4 !== B.chest || (old & 15) !== (v & 15))) {
      const [dx, dz] = chestPartnerOffset(old & 15), partner = this.get(x + dx, y, z + dz);
      const expected = (old & 3) | (old & 4 ? 8 : 4);
      if (partner >> 4 === B.chest && (partner & 15) === expected) this.set(x + dx, y, z + dz, (B.chest << 4) | (partner & 3));
    }
    return true;
  }

  /** A passing change that skips lighting, block updates, saving and the network: the frames of a
   *  disaster that every client draws for itself (a tsunami's wall of water). */
  setFast(x: number, y: number, z: number, v: number, urgent = true): boolean {
    if (y < 1 || y >= H) return false;
    const c = this.chunk(x >> 4, z >> 4);
    if (!c) return false;
    const i = (y << 8) | ((z & 15) << 4) | (x & 15);
    if (c.blocks[i] === v) return false;
    c.blocks[i] = v; this.touch(c, x & 15, z & 15, urgent);
    return true;
  }

  /** Install freshly generated data (then re-apply saved edits). */
  provide(cx: number, cz: number, d: ChunkData): Chunk {
    const k = ckey(cx, cz);
    this.pending.delete(k);
    const c = new Chunk(cx, cz, d.blocks, d.biome, d.tint, d.loot, d.spawners, d.marks);
    const e = this.edits.get(k);
    if (e) for (const [i, v] of e) c.blocks[i] = v;
    for (let ci = 0; ci < 256; ci++) {
      let y = H - 1;
      for (; y >= 0; y--) { const i = (y << 8) | ci; if (OPACITY[c.blocks[i] >> 4] !== 0) break; c.light[i] = 0xf0; }
      c.top[ci] = y + 1;
    }
    this.chunks.set(k, c);
    this.lastKey = NaN;
    this.onProvide?.(c);
    return c;
  }
  genSync(cx: number, cz: number): Chunk { return this.chunk(cx, cz) ?? this.provide(cx, cz, this.gen.generate(cx, cz)); }
  /** Synchronously make a (2r+1)² area fully generated and lit (tests, spawn). */
  ensure(cx: number, cz: number, r = 1): void {
    for (let dz = -r - 1; dz <= r + 1; dz++) for (let dx = -r - 1; dx <= r + 1; dx++) this.genSync(cx + dx, cz + dz);
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const c = this.chunk(cx + dx, cz + dz)!; if (!c.lit) this.lightChunk(c); }
  }

  /** Stream chunks around a point: request data, light what is ready, unload what is far. */
  stream(px: number, pz: number, radius: number, budgetMs = 4): void {
    const pcx = Math.floor(px) >> 4, pcz = Math.floor(pz) >> 4, R = radius + 2, t0 = performance.now();
    let requests = 0;
    for (let d = 0; d <= R; d++) for (let dz = -d; dz <= d; dz++) for (let dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
      const cx = pcx + dx, cz = pcz + dz, k = ckey(cx, cz), c = this.chunks.get(k);
      if (!c) {
        if (!this.pending.has(k) && this.pending.size < 12 && requests < 4) { this.pending.add(k); requests++; if (this.request) this.request(cx, cz); else this.provide(cx, cz, this.gen.generate(cx, cz)); }
        continue;
      }
      if (!c.lit && d <= radius + 1 && performance.now() - t0 < budgetMs && this.neighbours(cx, cz, false)) this.lightChunk(c);
    }
    // Small loaded areas around other players (multiplayer authority).
    const ex = this.extraCenters.map(([x, z]): [number, number] => [Math.floor(x) >> 4, Math.floor(z) >> 4]), ER = 4;
    for (const [ecx, ecz] of ex) for (let dz = -ER; dz <= ER; dz++) for (let dx = -ER; dx <= ER; dx++) {
      const cx = ecx + dx, cz = ecz + dz, k = ckey(cx, cz), c = this.chunks.get(k);
      if (!c) { if (!this.pending.has(k) && this.pending.size < 12 && requests < 6) { this.pending.add(k); requests++; if (this.request) this.request(cx, cz); else this.provide(cx, cz, this.gen.generate(cx, cz)); } }
      else if (!c.lit && Math.max(Math.abs(dx), Math.abs(dz)) < ER && performance.now() - t0 < budgetMs && this.neighbours(cx, cz, false)) this.lightChunk(c);
    }
    for (const [k, c] of this.chunks) if ((Math.abs(c.cx - pcx) > R + 2 || Math.abs(c.cz - pcz) > R + 2) && !ex.some(([x, z]) => Math.abs(c.cx - x) <= ER + 2 && Math.abs(c.cz - z) <= ER + 2)) { this.onUnload?.(c); this.chunks.delete(k); this.lastKey = NaN; }
  }
  neighbours(cx: number, cz: number, lit: boolean): boolean {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const n = this.chunk(cx + dx, cz + dz); if (!n || (lit && !n.lit)) return false; }
    return true;
  }
  /** Mark a chunk (and border neighbours) for re-meshing. */
  touch(c: Chunk, lx: number, lz: number, urgent = false): void {
    c.dirty = true; if (urgent) c.urgent = true;
    if (lx > 0 && lx < 15 && lz > 0 && lz < 15) return;
    const ddx = lx === 0 ? -1 : lx === 15 ? 1 : 0, ddz = lz === 0 ? -1 : lz === 15 ? 1 : 0;
    for (const [ax, az] of [[ddx, 0], [0, ddz], [ddx, ddz]]) {
      if (!ax && !az) continue;
      const n = this.chunk(c.cx + ax, c.cz + az);
      if (n) { n.dirty = true; if (urgent) n.urgent = true; }
    }
  }

  // ── Light ──────────────────────────────────────────────────────────────────────────────────────
  sky(x: number, y: number, z: number): number {
    if (y >= H) return 15; if (y < 0) return 0;
    const c = this.chunk(x >> 4, z >> 4);
    return c ? c.light[(y << 8) | ((z & 15) << 4) | (x & 15)] >> 4 : 15;
  }
  blockLight(x: number, y: number, z: number): number {
    if (y < 0 || y >= H) return 0;
    const c = this.chunk(x >> 4, z >> 4);
    return c ? c.light[(y << 8) | ((z & 15) << 4) | (x & 15)] & 15 : 0;
  }
  private propagate(q: number[], sky: boolean): void {
    for (let hd = 0; hd < q.length; hd += 3) {
      const x = q[hd], y = q[hd + 1], z = q[hd + 2], c = this.chunk(x >> 4, z >> 4);
      if (!c) continue;
      const lv = c.light[(y << 8) | ((z & 15) << 4) | (x & 15)], lgt = sky ? lv >> 4 : lv & 15;
      if (lgt <= 1) continue;
      for (let d = 0; d < 6; d++) {
        const ny = y + DY[d];
        if (ny < 0 || ny >= H) continue;
        const nx = x + DX[d], nz = z + DZ[d], nc = (nx >> 4) === c.cx && (nz >> 4) === c.cz ? c : this.chunk(nx >> 4, nz >> 4);
        if (!nc) continue;
        const lx = nx & 15, lz = nz & 15, ni = (ny << 8) | (lz << 4) | lx, op = OPACITY[nc.blocks[ni] >> 4];
        if (op >= 15) continue;
        const nl = sky && d === 3 && lgt === 15 && op === 0 ? 15 : lgt - (op > 1 ? op : 1), cur = nc.light[ni];
        if (sky) { if (nl <= cur >> 4) continue; nc.light[ni] = (nl << 4) | (cur & 15); } else { if (nl <= (cur & 15)) continue; nc.light[ni] = (cur & 0xf0) | nl; }
        nc.dirty = true;
        if (lx === 0 || lx === 15 || lz === 0 || lz === 15) this.touch(nc, lx, lz);
        q.push(nx, ny, nz);
      }
    }
  }
  /** Darken everything lit from (x,y,z); returns seeds that must re-propagate. */
  private darken(x: number, y: number, z: number, sky: boolean, seeds: number[]): void {
    const c0 = this.chunk(x >> 4, z >> 4)!, i0 = (y << 8) | ((z & 15) << 4) | (x & 15), v0 = c0.light[i0], val0 = sky ? v0 >> 4 : v0 & 15;
    if (val0 === 0) return;
    c0.light[i0] = sky ? v0 & 15 : v0 & 0xf0;
    const q = [x, y, z, val0];
    for (let hd = 0; hd < q.length; hd += 4) {
      const qx = q[hd], qy = q[hd + 1], qz = q[hd + 2], val = q[hd + 3];
      for (let d = 0; d < 6; d++) {
        const ny = qy + DY[d];
        if (ny < 0 || ny >= H) continue;
        const nx = qx + DX[d], nz = qz + DZ[d], nc = this.chunk(nx >> 4, nz >> 4);
        if (!nc) continue;
        const lx = nx & 15, lz = nz & 15, ni = (ny << 8) | (lz << 4) | lx, cur = nc.light[ni], nl = sky ? cur >> 4 : cur & 15;
        if (nl === 0) continue;
        if (nl < val || (sky && d === 3 && val === 15)) {
          nc.light[ni] = sky ? cur & 15 : cur & 0xf0;
          this.touch(nc, lx, lz);
          q.push(nx, ny, nz, nl);
        } else seeds.push(nx, ny, nz);
      }
    }
  }
  private relight(x: number, y: number, z: number, v: number): void {
    const c = this.chunk(x >> 4, z >> 4)!, i = (y << 8) | ((z & 15) << 4) | (x & 15);
    for (const sky of [true, false]) {
      const seeds: number[] = [];
      this.darken(x, y, z, sky, seeds);
      if (!sky) { const e = emitOf(v); if (e > 0) { c.light[i] = (c.light[i] & 0xf0) | e; seeds.push(x, y, z); } }
      for (let d = 0; d < 6; d++) seeds.push(x + DX[d], y + DY[d], z + DZ[d]);
      if (sky && y === H - 1 && OPACITY[v >> 4] === 0) { c.light[i] |= 0xf0; seeds.push(x, y, z); }
      this.propagate(seeds, sky);
    }
  }
  lightChunk(c: Chunk): void {
    const ox = c.cx * 16, oz = c.cz * 16, skyQ: number[] = [], blkQ: number[] = [];
    const topAt = (x: number, z: number): number => {
      if (x >= 0 && x < 16 && z >= 0 && z < 16) return c.top[z * 16 + x];
      const n = this.chunk(c.cx + (x >> 4), c.cz + (z >> 4));
      return n ? n.top[(z & 15) * 16 + (x & 15)] : 0;
    };
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const t = c.top[z * 16 + x], m = Math.max(topAt(x + 1, z), topAt(x - 1, z), topAt(x, z + 1), topAt(x, z - 1));
      for (let y = t; y <= Math.min(H - 1, Math.max(t, m - 1)); y++) skyQ.push(ox + x, y, oz + z);
    }
    const b = c.blocks;
    for (let i = 0; i < VOL; i++) {
      const id = b[i] >> 4;
      if (EMIT[id] === 0 && id !== B.furnace) continue;
      const e = emitOf(b[i]);
      if (e > 0) { c.light[i] = (c.light[i] & 0xf0) | e; blkQ.push(ox + (i & 15), i >> 8, oz + ((i >> 4) & 15)); }
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = this.chunk(c.cx + dx, c.cz + dz);
      if (!n?.lit) continue;
      for (let y = 0; y < H; y++) for (let t = 0; t < 16; t++) {
        const lx = dx === 1 ? 0 : dx === -1 ? 15 : t, lz = dz === 1 ? 0 : dz === -1 ? 15 : t, lv = n.light[(y << 8) | (lz << 4) | lx];
        if (lv >> 4 > 1) skyQ.push(n.cx * 16 + lx, y, n.cz * 16 + lz);
        if ((lv & 15) > 1) blkQ.push(n.cx * 16 + lx, y, n.cz * 16 + lz);
      }
    }
    this.propagate(skyQ, true);
    this.propagate(blkQ, false);
    c.lit = true; c.dirty = true;
  }

  // ── Shapes ─────────────────────────────────────────────────────────────────────────────────────
  /** Fence-style connection mask: 1 south, 2 west, 4 north, 8 east. */
  conn(x: number, y: number, z: number): number {
    const v = this.get(x, y, z);
    if (defs[v >> 4].door) return this.doorMirror(x, y, z, v) ? 1 : 0;
    const link = (ax: number, az: number): number => { const id = this.id(ax, y, az); return (defs[id].connects && !defs[id].door) || defs[id].key.endsWith('_fence_gate') || OPAQUE[id] ? 1 : 0; };
    return link(x, z + 1) | (link(x - 1, z) << 1) | (link(x, z - 1) << 2) | (link(x + 1, z) << 3);
  }
  /**
   * Double doors: a door whose hinge-side neighbour is another door facing the same way hangs from
   * its other edge, so the two open away from each other. (Worked out from the neighbours, not
   * stored: every door in every old world pairs up by itself. In a longer row they alternate.)
   */
  doorMirror(x: number, y: number, z: number, v = this.get(x, y, z), depth = 0): boolean {
    const f = v & 3, n = this.get(x + DOOR_DX[f], y, z + DOOR_DZ[f]);
    if (!defs[n >> 4].door || (n & 3) !== f || ((n ^ v) & 8)) return false;
    return depth < 8 && !this.doorMirror(x + DOOR_DX[f], y, z + DOOR_DZ[f], n, depth + 1);
  }
  /** The other leaf of a double door (its x, z), or null. */
  doorPartner(x: number, y: number, z: number): [number, number] | null {
    const v = this.get(x, y, z), f = v & 3;
    if (this.doorMirror(x, y, z, v)) return [x + DOOR_DX[f], z + DOOR_DZ[f]];
    const ox = x - DOOR_DX[f], oz = z - DOOR_DZ[f], n = this.get(ox, y, oz);
    return defs[n >> 4].door && (n & 3) === f && !((n ^ v) & 8) && this.doorMirror(ox, y, oz, n) ? [ox, oz] : null;
  }
  /** World-space collision boxes overlapping an AABB (pushed as 6 numbers each). */
  boxes(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, out: number[]): void {
    out.length = 0;
    for (let y = Math.floor(y0) - 1; y <= Math.floor(y1); y++) for (let z = Math.floor(z0); z <= Math.floor(z1); z++) for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
      const v = this.get(x, y, z);
      if (v === 0) continue;
      const d = defs[v >> 4];
      if (!d.solid) continue;
      if (d.shape === 'cube') { out.push(x, y, z, x + 1, y + 1, z + 1); continue; }
      for (const b of collisionOf(d, v & 15, d.connects ? this.conn(x, y, z) : 0)) out.push(x + b[0] / 16, y + b[1] / 16, z + b[2] / 16, x + b[3] / 16, y + b[4] / 16, z + b[5] / 16);
    }
  }
  selection(x: number, y: number, z: number): Box[] {
    const v = this.get(x, y, z), d = defs[v >> 4];
    return selectOf(d, v & 15, d.connects ? this.conn(x, y, z) : 0);
  }
  /** Voxel DDA with exact tests against each block's selection boxes. */
  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, fluids = false): Hit | null {
    let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
    const sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
    const tdx = dx ? Math.abs(1 / dx) : Infinity, tdy = dy ? Math.abs(1 / dy) : Infinity, tdz = dz ? Math.abs(1 / dz) : Infinity;
    let tx = dx ? ((dx > 0 ? x + 1 : x) - ox) / dx : Infinity, ty = dy ? ((dy > 0 ? y + 1 : y) - oy) / dy : Infinity, tz = dz ? ((dz > 0 ? z + 1 : z) - oz) / dz : Infinity;
    for (let n = 0; n < 64; n++) {
      const v = this.get(x, y, z), id = v >> 4;
      if (id !== 0 && ((id !== B.water && id !== B.lava) || (fluids && (v & 15) === 0))) {
        let best = Infinity, face = 0;
        for (const b of this.selection(x, y, z)) {
          // Slab test
          let t0 = 0, t1 = reach, f = -1;
          const lo = [x + b[0] / 16, y + b[1] / 16, z + b[2] / 16], hi = [x + b[3] / 16, y + b[4] / 16, z + b[5] / 16], o = [ox, oy, oz], dir = [dx, dy, dz];
          let ok = true;
          for (let a = 0; a < 3 && ok; a++) {
            if (dir[a] === 0) { if (o[a] < lo[a] || o[a] > hi[a]) ok = false; continue; }
            let ta = (lo[a] - o[a]) / dir[a], tb = (hi[a] - o[a]) / dir[a], fa = a === 0 ? 1 : a === 1 ? 3 : 5;
            if (ta > tb) { const s = ta; ta = tb; tb = s; fa -= 1; }
            if (ta > t0) { t0 = ta; f = fa; }
            if (tb < t1) t1 = tb;
            if (t0 > t1) ok = false;
          }
          if (ok && t0 < best) { best = t0; face = f < 0 ? 2 : f; }
        }
        if (best <= reach) return { x, y, z, v, face, dist: best, px: ox + dx * best, py: oy + dy * best, pz: oz + dz * best };
      }
      if (tx < ty && tx < tz) { if (tx > reach) return null; x += sx; tx += tdx; } else if (ty < tz) { if (ty > reach) return null; y += sy; ty += tdy; } else { if (tz > reach) return null; z += sz; tz += tdz; }
    }
    return null;
  }

  // ── Persistence ────────────────────────────────────────────────────────────────────────────────
  /** An edit from another player: applied now if the chunk is loaded, else when it loads. */
  applyRemote(x: number, y: number, z: number, v: number): void {
    if (this.chunk(x >> 4, z >> 4)) { this.remote = true; try { this.set(x, y, z, v); } finally { this.remote = false; } return; }
    const k = ckey(x >> 4, z >> 4); let e = this.edits.get(k); if (!e) this.edits.set(k, (e = new Map()));
    e.set((y << 8) | ((z & 15) << 4) | (x & 15), v);
  }
  exportEdits(): [number, number[]][] { return [...this.edits].map(([k, m]) => [k, [...m].flat()]); }
  importEdits(data: [number, number[]][]): void {
    this.edits.clear();
    for (const [k, flat] of data) { const m = new Map<number, number>(); for (let i = 0; i < flat.length; i += 2) m.set(flat[i], flat[i + 1]); this.edits.set(k, m); }
  }
}
