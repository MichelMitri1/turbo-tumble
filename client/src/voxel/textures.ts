/**
 * Every block texture in Blockhollow, painted procedurally at 16×16. Nothing here is a Minecraft
 * asset: each tile is generated from palettes + seeded noise so the art stays original while
 * following the same visual grammar (limited palettes, 1px highlights, hand-placed structure).
 *
 * Pure typed-array code (no DOM) so it runs in node tests and workers.
 */
import { hashI, hashStr } from './noise';

export const S = 16;

export class Tile {
  d = new Uint8ClampedArray(S * S * 4);
  set(x: number, y: number, c: number, a = 255): void {
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const i = (y * S + x) * 4;
    this.d[i] = c >> 16; this.d[i + 1] = (c >> 8) & 255; this.d[i + 2] = c & 255; this.d[i + 3] = a;
  }
  get(x: number, y: number): number {
    const i = ((y & 15) * S + (x & 15)) * 4;
    return (this.d[i] << 16) | (this.d[i + 1] << 8) | this.d[i + 2];
  }
  a(x: number, y: number): number { return x < 0 || y < 0 || x >= S || y >= S ? 0 : this.d[(y * S + x) * 4 + 3]; }
  fill(c: number, a = 255): this { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) this.set(x, y, c, a); return this; }
  rect(x: number, y: number, w: number, h: number, c: number, a = 255): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c, a);
    return this;
  }
  each(fn: (x: number, y: number) => number | null, a = 255): this {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const c = fn(x, y); if (c !== null) this.set(x, y, c, a); }
    return this;
  }
  copy(o: Tile): this { this.d.set(o.d); return this; }
  shade(x: number, y: number, f: number): void { if (this.a(x, y)) this.set(x, y, sh(this.get(x, y), f), this.a(x, y)); }
  clear(x: number, y: number): void { if (x >= 0 && y >= 0 && x < S && y < S) this.d[(y * S + x) * 4 + 3] = 0; }
}

export const sh = (c: number, f: number): number => {
  const r = Math.min(255, Math.round((c >> 16) * f)), g = Math.min(255, Math.round(((c >> 8) & 255) * f)), b = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | b;
};
export const mix = (a: number, b: number, t: number): number => {
  const l = (s: number): number => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (l(16) << 16) | (l(8) << 8) | l(0);
};
/** Per-pixel hash in [0,1). */
export const h = (seed: number, x: number, y: number): number => hashI(x, y, 7, seed) / 4294967296;
const sm = (t: number): number => t * t * (3 - 2 * t);
/** Tileable value noise with `fx`×`fy` lattice cells across the 16px tile. */
export function vn(seed: number, x: number, y: number, fx: number, fy: number): number {
  const gx = (x * fx) / S, gy = (y * fy) / S, x0 = Math.floor(gx), y0 = Math.floor(gy), tx = sm(gx - x0), ty = sm(gy - y0);
  const v = (i: number, j: number): number => h(seed, ((i % fx) + fx) % fx, ((j % fy) + fy) % fy);
  const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx, b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx;
  return a + (b - a) * ty;
}
export const pick = (pal: number[], t: number): number => pal[Math.max(0, Math.min(pal.length - 1, Math.floor(t * pal.length)))];

export type Gen = (t: Tile, seed: number) => void;
const gens: [string, Gen][] = [];
const index = new Map<string, number>();
export function def(name: string, g: Gen): void { index.set(name, gens.length); gens.push([name, g]); }
/** Layer index of a tile in the texture array. */
export function L(name: string): number {
  const i = index.get(name);
  if (i === undefined) throw new Error(`Unknown tile ${name}`);
  return i;
}
export const tileNames = (): string[] => gens.map((g) => g[0]);
let cache: Tile[] | null = null;
export function renderTiles(): Tile[] {
  if (cache) return cache;
  const done = new Map<string, Tile>();
  cache = gens.map(([name, g]) => { const t = new Tile(); current = done; g(t, hashStr(name)); done.set(name, t); return t; });
  return cache;
}
let current = new Map<string, Tile>();
/** Reuse a previously painted tile (generators run in definition order). */
export const from = (name: string): Tile => current.get(name)!;

// ── Rock ─────────────────────────────────────────────────────────────────────────────────────────
export const STONE = [0x686868, 0x747474, 0x7f7f7f, 0x7f7f7f, 0x8a8a8a, 0x8f8f8f];
export const stone: Gen = (t, s) => { t.each((x, y) => pick(STONE, vn(s, x, y, 4, 8) * 0.62 + vn(s + 1, x, y, 8, 16) * 0.38)); };
def('blank', (t) => { t.fill(0xffffff); });
def('stone', stone);
export function blobRock(pal: number[], fx = 4, fy = 4): Gen {
  return (t, s) => { t.each((x, y) => pick(pal, vn(s, x, y, fx, fy) * 0.5 + h(s, x, y) * 0.5)); };
}
def('granite', blobRock([0x7f5646, 0x956755, 0x9f6b58, 0xa77562, 0xb98a78, 0x956755]));
def('diorite', blobRock([0x8e8e8e, 0xb5b5b5, 0xc6c6c6, 0xd9d9d9, 0xeaeaea, 0xbfbfbf]));
def('andesite', blobRock([0x6f706f, 0x7f807f, 0x888988, 0x8f908d, 0x9b9c99, 0x858683], 4, 8));
def('deepslate', (t, s) => { t.each((x, y) => pick([0x3d3d43, 0x48484e, 0x505056, 0x58585e, 0x636369], vn(s, x, y, 2, 8) * 0.65 + h(s, x, y) * 0.35)); });
export function cobble(t: Tile, s: number, pal: number[], edge: number): void {
  const pts: [number, number, number][] = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) pts.push([(i + 0.15 + 0.7 * h(s, i, j)) * (S / 3), (j + 0.15 + 0.7 * h(s + 9, i, j)) * (S / 3), h(s + 3, i, j)]);
  t.each((x, y) => {
    let d1 = 99, d2 = 99, best = pts[0];
    for (const p of pts) {
      let dx = Math.abs(x + 0.5 - p[0]), dy = Math.abs(y + 0.5 - p[1]);
      if (dx > 8) dx = 16 - dx; if (dy > 8) dy = 16 - dy;
      const d = Math.hypot(dx, dy * 1.25);
      if (d < d1) { d2 = d1; d1 = d; best = p; } else if (d < d2) d2 = d;
    }
    if (d2 - d1 < 1.25) return sh(edge, 0.9 + h(s, x, y) * 0.25);
    let ox = x + 0.5 - best[0], oy = y + 0.5 - best[1];
    if (ox > 8) ox -= 16; if (ox < -8) ox += 16; if (oy > 8) oy -= 16; if (oy < -8) oy += 16;
    const lit = ox + oy < -1.6 ? 1.13 : ox + oy > 2.2 ? 0.86 : 1;
    return sh(pick(pal, best[2] * 0.75 + h(s + 5, x, y) * 0.25), lit);
  });
}
const COBBLE = [0x7a7a7a, 0x8a8a8a, 0x969696, 0xa6a6a6];
def('cobblestone', (t, s) => cobble(t, s, COBBLE, 0x565656));
def('mossy_cobblestone', (t, s) => {
  cobble(t, hashStr('cobblestone'), COBBLE, 0x565656);
  t.each((x, y) => (vn(s, x, y, 4, 4) + h(s, x, y) * 0.35 > 0.78 ? pick([0x4a6b2c, 0x5a7d34, 0x6b8f3e, 0x3f5c26], h(s + 2, x, y)) : null));
});
def('bedrock', (t, s) => { t.each((x, y) => pick([0x1c1c1c, 0x333333, 0x333333, 0x555555, 0x555555, 0x6e6e6e, 0x979797], vn(s, x, y, 8, 8) * 0.55 + h(s, x, y) * 0.45)); });
def('obsidian', (t, s) => { t.each((x, y) => pick([0x0b0812, 0x100c1c, 0x14101f, 0x1b1530, 0x100c1c, 0x2b2046, 0x3d2c5c], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });
export function ore(name: string, pal: number[]): void {
  // Shared nugget layout so every ore reads as the same "shape language".
  const nuggets: [number, number, string[]][] = [
    [2, 2, ['.ab', 'abc', 'bc.']], [9, 1, ['ab.', 'bbc', '.c.']], [5, 6, ['.aab', 'abbc', '.bc.']],
    [12, 7, ['ab', 'bc', 'c.']], [1, 10, ['ab.', 'bcc']], [8, 11, ['.ab.', 'abbc', '.cc.']], [13, 13, ['ab', 'bc']],
  ];
  def(name, (t) => {
    t.copy(from('stone'));
    for (const [nx, ny, rows] of nuggets) rows.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch === '.') return;
      t.set(nx + i, ny + j, pal[ch === 'a' ? 0 : ch === 'b' ? 1 : 2]);
      if (ch === 'c' && t.a(nx + i + 1, ny + j + 1)) t.shade(nx + i + 1, ny + j + 1, 0.8);
    }));
  });
}
ore('coal_ore', [0x4e4e4e, 0x2e2e2e, 0x161616]);
ore('iron_ore', [0xf0d2bd, 0xd8af93, 0xa9806a]);
ore('gold_ore', [0xfffbb0, 0xfcdf4b, 0xd49a1a]);
ore('diamond_ore', [0xdcfffb, 0x5decf5, 0x1bb5c0]);
ore('redstone_ore', [0xff5a4a, 0xe01208, 0x8f0500]);
ore('lapis_ore', [0x6f9cf0, 0x1c53a8, 0x0d3585]);
def('redstone_ore_glow', (t) => { const o = from('redstone_ore'), st = from('stone'); t.each((x, y) => (o.get(x, y) !== st.get(x, y) ? o.get(x, y) : 0)); });

// ── Soil ─────────────────────────────────────────────────────────────────────────────────────────
export const DIRT = [0x593d29, 0x79553a, 0x866043, 0x866043, 0x866043, 0x966c4a, 0xb9855c];
export const dirt: Gen = (t, s) => { t.each((x, y) => { const r = h(s, x, y) * 0.7 + vn(s, x, y, 8, 8) * 0.3; return pick(DIRT, r); }); };
def('dirt', dirt);
export const GRASS = [0x7d7d7d, 0x8c8c8c, 0x979797, 0x979797, 0xa5a5a5, 0xb2b2b2, 0xc2c2c2];
def('grass_top', (t, s) => { t.each((x, y) => pick(GRASS, h(s, x, y) * 0.62 + vn(s, x, y, 8, 8) * 0.38)); });
/** Alpha 128 marks "tint me" pixels on otherwise opaque tiles (see terrain shader). */
def('grass_side', (t, s) => {
  t.copy(from('dirt'));
  for (let x = 0; x < S; x++) {
    const depth = 2 + Math.floor(h(s, x, 0) * 3.2) - (h(s, x, 1) < 0.2 ? 1 : 0);
    for (let y = 0; y < depth; y++) t.set(x, y, sh(pick(GRASS, h(s + 1, x, y)), y === depth - 1 ? 0.8 : 1), 128);
    if (h(s, x, 2) < 0.3) t.shade(x, depth, 0.78);
  }
});
def('grass_side_snow', (t, s) => {
  t.copy(from('dirt'));
  for (let x = 0; x < S; x++) {
    const depth = 3 + Math.floor(h(s, x, 0) * 2.4);
    for (let y = 0; y < depth; y++) t.set(x, y, y === depth - 1 ? 0xd8e6ea : pick([0xffffff, 0xf4fbfc, 0xeaf4f6], h(s, x, y)));
  }
});
def('farmland_dry', (t, s) => { t.each((x, y) => sh(pick(DIRT, h(s, x, y) * 0.6 + 0.1), x % 4 === 1 ? 0.72 : x % 4 === 2 ? 1.05 : 0.9)); });
def('farmland_wet', (t) => { const d = from('farmland_dry'); t.each((x, y) => sh(d.get(x, y), 0.52)); });
def('sand', (t, s) => { t.each((x, y) => pick([0xc6ae71, 0xd5c496, 0xdbd3a0, 0xdbd3a0, 0xdbd3a0, 0xe0d8a8, 0xe7e4bb], h(s, x, y) * 0.75 + vn(s, x, y, 4, 8) * 0.25)); });
def('red_sand', (t, s) => { t.each((x, y) => pick([0x9c4f17, 0xb25d1d, 0xbe6621, 0xbe6621, 0xc66d24, 0xd3782c], h(s, x, y) * 0.75 + vn(s, x, y, 4, 8) * 0.25)); });
def('gravel', (t, s) => { t.each((x, y) => pick([0x55514f, 0x6c6866, 0x7f7b79, 0x837f7e, 0x8d837b, 0x9a9594, 0xaaa5a3], vn(s, x, y, 8, 8) * 0.55 + h(s, x, y) * 0.45)); });
def('clay', (t, s) => { t.each((x, y) => pick([0x959bab, 0x9aa0ac, 0xa0a6b3, 0xa0a6b3, 0xa9afbb], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('snow', (t, s) => { t.each((x, y) => pick([0xe6f0f2, 0xf2fafb, 0xffffff, 0xffffff, 0xfafdfd], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('ice', (t, s) => {
  t.each((x, y) => pick([0x7dadff, 0x8ab6ff, 0x91b4fe, 0x9cc0ff, 0xa9caff], vn(s, x, y, 4, 4) * 0.7 + h(s, x, y) * 0.3), 165);
  for (let i = 0; i < 5; i++) { const x0 = Math.floor(h(s, i, 40) * 12), y0 = Math.floor(h(s, i, 41) * 13); for (let k = 0; k < 4; k++) t.set(x0 + k, y0 + 3 - k, 0xd6e8ff, 200); }
});
export function sandstone(pre: string, pal: number[]): void {
  def(`${pre}_top`, (t, s) => { t.each((x, y) => pick(pal, 0.35 + vn(s, x, y, 4, 4) * 0.4 + h(s, x, y) * 0.2)); });
  def(`${pre}_bottom`, (t, s) => { t.each((x, y) => pick(pal, vn(s, x, y, 8, 8) * 0.6 + h(s, x, y) * 0.3)); });
  def(`${pre}_side`, (t, s) => {
    t.each((x, y) => {
      const base = pick(pal, 0.4 + h(s, x, y) * 0.35);
      if (y === 0) return pal[pal.length - 1];
      if (y === 3 || y === 15) return pal[0];
      if (y === 4) return pal[pal.length - 1];
      if ((y === 8 || y === 12) && h(s, x >> 2, y) < 0.75) return pal[1];
      return base;
    });
  });
}
sandstone('sandstone', [0xb9a66a, 0xc9b77c, 0xd4c38b, 0xd8c890, 0xdfd3a2, 0xe6dcb0]);
sandstone('red_sandstone', [0x9a4c14, 0xab571a, 0xb5601d, 0xbb6520, 0xc46d24, 0xcf7a2e]);
export function flat(name: string, base: number, vary = 0.07): void {
  def(name, (t, s) => { t.each((x, y) => sh(base, 1 - vary + vn(s, x, y, 4, 4) * vary + h(s, x, y) * vary)); });
}
flat('terracotta', 0x985f45);
flat('terracotta_white', 0xd1b1a1);
flat('terracotta_orange', 0xa05325);
flat('terracotta_yellow', 0xba8523);
flat('terracotta_red', 0x8e3c2e);
flat('terracotta_brown', 0x4d3323);
flat('terracotta_gray', 0x876a61);

// ── Wood ─────────────────────────────────────────────────────────────────────────────────────────
export type WoodPal = { plank: number[]; bark: number[]; ring: number[] };
export const WOODS: Record<string, WoodPal> = {
  oak: { plank: [0xc29d62, 0xb8945f, 0xaf8f55, 0x9f844d, 0x7e6237], bark: [0x4c3d26, 0x5e4a2c, 0x6b5334, 0x745a36, 0x8f7446], ring: [0xb8945f, 0x9a7b4a] },
  birch: { plank: [0xd7cb8d, 0xc8b77a, 0xc0af70, 0xb4a368, 0x9d8c56], bark: [0xbdbcb4, 0xcfcdc6, 0xd9d8d2, 0xe2e1dc, 0xeae9e4], ring: [0xc8b77a, 0xa89860] },
  spruce: { plank: [0x886541, 0x7a5a34, 0x735330, 0x664a2a, 0x4e371f], bark: [0x231607, 0x2e1e0c, 0x3b2812, 0x45301a, 0x553c22], ring: [0x7a5a34, 0x5f4427] },
  acacia: { plank: [0xc26d3f, 0xb05d34, 0xa85a32, 0x99502b, 0x7c3f21], bark: [0x4f4a42, 0x5d574d, 0x676157, 0x736c61, 0x857d70], ring: [0xb05d34, 0x8a4526] },
};
export function planks(t: Tile, s: number, pal: number[]): void {
  const joints = [3, 11, 6, 14];
  t.each((x, y) => {
    const board = y >> 2, row = y & 3;
    if (row === 3) return sh(pal[4], 0.94 + h(s, x, y) * 0.12);
    if (x === joints[board]) return pal[4];
    const streak = h(s + board, x >> 1, board * 3 + (row >> 1));
    let c = pal[1 + Math.floor(h(s + 7, board, 0) * 2)];
    if (row === 0) c = pal[0];
    if (streak < 0.2) c = pal[3]; else if (streak > 0.86) c = pal[0];
    if (x === (joints[board] + 1) % 16) c = sh(c, 1.06);
    return c;
  });
}
for (const [name, pal] of Object.entries(WOODS)) {
  def(`${name}_planks`, (t, s) => planks(t, s, pal.plank));
  def(`${name}_log`, (t, s) => {
    if (name === 'birch') {
      t.each((x, y) => pick(pal.bark, 0.2 + vn(s, x, y, 8, 2) * 0.5 + h(s, x, y) * 0.3));
      for (let i = 0; i < 9; i++) {
        const x0 = Math.floor(h(s, i, 60) * 16), y0 = Math.floor(h(s, i, 61) * 16), len = 2 + Math.floor(h(s, i, 62) * 4);
        for (let k = 0; k < len; k++) { t.set((x0 + k) & 15, y0, k === 0 || k === len - 1 ? 0x4a4a44 : 0x24241f); if (h(s, i, k) < 0.5) t.set((x0 + k) & 15, (y0 + 1) & 15, 0xbdbcb4); }
      }
      return;
    }
    t.each((x, y) => {
      const v = vn(s, x, y, 8, 2) * 0.72 + h(s, x, y) * 0.28;
      return h(s + 3, x, y >> 2) < 0.07 ? pal.bark[0] : pick(pal.bark, v);
    });
  });
  def(`${name}_log_top`, (t, s) => {
    t.each((x, y) => {
      const r = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (r > 7) return pick(pal.bark, 0.2 + h(s, x, y) * 0.6);
      if (r > 6) return sh(pal.ring[1], 0.86);
      const ring = Math.floor(r) % 2 === 0;
      return sh(ring ? pal.ring[0] : pal.ring[1], 0.95 + h(s, x, y) * 0.1);
    });
  });
}
export function leaves(name: string, pal: number[], density: number): void {
  def(name, (t, s) => {
    t.fill(mixAvg(pal), 0);
    t.each((x, y) => {
      const v = vn(s, x, y, 8, 8) * 0.62 + h(s, x, y) * 0.38;
      return v < density ? null : pick(pal, (v - density) / (1 - density) * 0.999);
    });
    // 1px drop shadow under each leaf clump gives the canopy depth.
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (t.a(x, y) && !t.a(x, (y + 15) & 15) && h(s + 4, x, y) < 0.6) t.shade(x, y, 1.12);
  });
}
const mixAvg = (pal: number[]): number => pal[Math.floor(pal.length / 2)];
leaves('oak_leaves', [0x5f5f5f, 0x707070, 0x858585, 0x979797, 0xababab, 0xbdbdbd], 0.3);
leaves('birch_leaves', [0x6a6a6a, 0x7c7c7c, 0x929292, 0xa3a3a3, 0xb6b6b6, 0xc7c7c7], 0.32);
leaves('spruce_leaves', [0x4c4c4c, 0x5e5e5e, 0x6f6f6f, 0x7f7f7f, 0x8f8f8f], 0.24);
leaves('acacia_leaves', [0x666666, 0x7a7a7a, 0x8e8e8e, 0xa0a0a0, 0xb4b4b4], 0.33);

// ── Built blocks ─────────────────────────────────────────────────────────────────────────────────
def('bricks', (t, s) => {
  t.each((x, y) => {
    const row = y >> 2, ox = (x + (row % 2) * 4) & 7;
    if ((y & 3) === 3 || ox === 7) return pick([0x8f8279, 0x9a8d84, 0xa3968d], h(s, x, y));
    const b = h(s + 1, (x + (row % 2) * 4) >> 3, row);
    const c = pick([0x874a37, 0x96553f, 0x9a5943, 0xa9614a], b * 0.8 + h(s, x, y) * 0.2);
    return (y & 3) === 0 ? sh(c, 1.1) : (y & 3) === 2 ? sh(c, 0.9) : c;
  });
});
def('stone_bricks', (t, s) => {
  t.each((x, y) => {
    const row = y >> 3, ly = y & 7, lx = (x + row * 8) & 15;
    const base = pick([0x6f6f6f, 0x787878, 0x7d7d7d, 0x848484], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5);
    if (ly === 7 || lx === 15) return 0x4f4f4f;
    if (ly === 0 || lx === 0) return sh(base, 1.22);
    if (ly === 6 || lx === 14) return sh(base, 0.8);
    return base;
  });
});
def('glass', (t, s) => {
  t.fill(0xd8f1f4, 0);
  for (let i = 0; i < S; i++) for (const [x, y] of [[i, 0], [i, 15], [0, i], [15, i]]) t.set(x, y, h(s, x, y) < 0.3 ? 0xc0dfe4 : 0xdff5f8);
  for (const [x, y] of [[3, 5], [4, 4], [5, 3], [4, 6], [5, 5], [6, 4], [10, 11], [11, 10], [12, 9]]) t.set(x, y, 0xffffff, 230);
  for (const [x, y] of [[1, 1], [14, 14]]) t.set(x, y, 0xc0dfe4);
});
export function metalBlock(name: string, pal: number[]): void {
  def(name, (t, s) => {
    t.each((x, y) => {
      const e = Math.min(x, y, 15 - x, 15 - y);
      if (e === 0) return x === 15 || y === 15 ? pal[3] : pal[0];
      if (e === 1) return x === 14 || y === 14 ? pal[2] : sh(pal[0], 0.97);
      return y % 4 === 3 ? pal[2] : sh(pal[1], 0.97 + h(s, x, y) * 0.05);
    });
  });
}
metalBlock('iron_block', [0xffffff, 0xdcdcdc, 0xbfbfbf, 0x8c8c8c]);
metalBlock('gold_block', [0xfffdb0, 0xf9d849, 0xe6b422, 0xa9790c]);
metalBlock('diamond_block', [0xd9fffb, 0x62ede4, 0x33c6bd, 0x1a8a84]);
def('glowstone', (t, s) => { t.each((x, y) => pick([0x7a5627, 0x9c7434, 0xc08f46, 0xe3b965, 0xf9d49c, 0xfff0c0, 0xffffff], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('wool', (t, s) => { t.each((x, y) => sh(0xe9ecec, ((x + y * 3) & 3) === 0 ? 0.9 : ((x * 3 + y) & 3) === 1 ? 1.04 : 0.95 + h(s, x, y) * 0.07)); });
def('bookshelf', (t, s) => {
  t.copy(from('oak_planks'));
  const cols = [0x8e2f2a, 0x2f6b3a, 0x2d4f8e, 0x8e7a2a, 0x6a2d7a, 0x3a3a3a, 0xa0522d];
  for (const y0 of [1, 9]) {
    t.rect(0, y0, 16, 6, 0x2f2314);
    let x = 1;
    for (let i = 0; x < 15; i++) {
      const w = 1 + Math.floor(h(s, i, y0) * 2.2), c = cols[Math.floor(h(s + 1, i, y0) * cols.length)], top = h(s + 2, i, y0) < 0.3 ? 1 : 0;
      for (let k = 0; k < w && x < 15; k++, x++) for (let y = y0 + top; y < y0 + 6; y++) t.set(x, y, sh(c, (k === 0 ? 1.15 : 0.9) * (y === y0 + 2 ? 1.35 : 1)));
      if (h(s + 3, i, y0) < 0.25) x++;
    }
  }
});
def('tnt_side', (t, s) => {
  t.each((x, y) => (y >= 5 && y <= 10 ? (y === 5 || y === 10 ? 0xcfcfcf : 0xffffff) : sh(x % 4 === 3 ? 0x8f1f12 : 0xd4391f, 0.92 + h(s, x, y) * 0.12)));
  const glyph = ['###.#..#.###', '.#..##.#..#.', '.#..#.##..#.', '.#..#..#..#.'];
  glyph.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') t.set(2 + i, 6 + j, 0x1c1c1c); }));
});
def('tnt_top', (t, s) => { t.each((x, y) => sh(x % 4 === 3 || y % 4 === 3 ? 0x8f1f12 : 0xd4391f, 0.92 + h(s, x, y) * 0.12)); t.rect(6, 6, 4, 4, 0x3a3a3a); t.rect(7, 7, 2, 2, 0xc9c9c9); });
def('tnt_bottom', (t, s) => { t.each((x, y) => sh(x % 4 === 3 || y % 4 === 3 ? 0x8f1f12 : 0xd4391f, 0.8 + h(s, x, y) * 0.1)); });
def('crafting_table_top', (t, s) => {
  planks(t, s, WOODS.oak.plank);
  t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x4a3520 : e === 1 ? 0x6b4e2c : x === 5 || x === 10 || y === 5 || y === 10 ? 0x7e6237 : null; });
});
def('crafting_table_side', (t, s) => {
  planks(t, s, WOODS.oak.plank);
  t.rect(0, 0, 16, 1, 0x4a3520); t.rect(0, 1, 16, 2, 0x8f7446); t.rect(0, 3, 16, 1, 0x4a3520);
  for (const x of [0, 15]) t.rect(x, 3, 1, 13, 0x5c4326);
  // Saw
  t.rect(3, 6, 5, 1, 0x9a9a9a); t.rect(3, 7, 5, 1, 0xd0d0d0); for (let i = 0; i < 5; i += 2) t.set(3 + i, 8, 0x9a9a9a); t.rect(8, 6, 2, 3, 0x4a3520);
  // Hammer
  t.rect(11, 6, 3, 2, 0x6e6e6e); t.set(11, 6, 0xa8a8a8); t.rect(12, 8, 1, 5, 0x4a3520);
});
def('crafting_table_front', (t, s) => {
  planks(t, s, WOODS.oak.plank);
  t.rect(0, 0, 16, 1, 0x4a3520); t.rect(0, 1, 16, 2, 0x8f7446); t.rect(0, 3, 16, 1, 0x4a3520);
  for (const x of [0, 15]) t.rect(x, 3, 1, 13, 0x5c4326);
  // Shears + chisel
  t.rect(3, 6, 1, 6, 0xbdbdbd); t.rect(5, 6, 1, 6, 0xbdbdbd); t.rect(3, 10, 3, 1, 0x7a7a7a); t.rect(2, 12, 2, 2, 0x8e2f2a); t.rect(5, 12, 2, 2, 0x8e2f2a);
  t.rect(10, 6, 2, 4, 0xd0d0d0); t.rect(10, 10, 2, 4, 0x4a3520); t.set(10, 6, 0xffffff);
});
def('furnace_side', (t, s) => {
  cobble(t, s, [0x6a6a6a, 0x767676, 0x828282], 0x4a4a4a);
  t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? (x === 0 || y === 0 ? 0x8f8f8f : 0x3f3f3f) : null; });
});
def('furnace_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x4a4a4a : e === 1 ? 0x8a8a8a : pick([0x626262, 0x6c6c6c, 0x747474], h(s, x, y)); }); });
function furnaceFront(lit: boolean): Gen {
  return (t, s) => {
    t.copy(from('furnace_side'));
    t.rect(3, 2, 10, 4, 0x2a2a2a); t.rect(4, 3, 8, 2, 0x111111); t.rect(3, 2, 10, 1, 0x555555);
    t.rect(2, 8, 12, 7, 0x3a3a3a); t.rect(3, 9, 10, 6, 0x141414); t.set(2, 8, 0x767676); t.set(13, 8, 0x767676);
    if (lit) {
      for (let x = 3; x < 13; x++) { const top = 10 + Math.floor(h(s, x, 0) * 3.5); for (let y = top; y < 15; y++) t.set(x, y, pick([0xfff3a0, 0xffd23a, 0xff9a14, 0xe85a0a], (y - top) / 5 + h(s, x, y) * 0.2)); }
      t.rect(4, 3, 8, 2, 0x7a2a0a);
    } else for (let x = 3; x < 13; x += 2) t.rect(x, 12, 1, 3, 0x2e2e2e);
  };
}
def('furnace_front', furnaceFront(false));
def('furnace_front_lit', furnaceFront(true));
function chestFace(front: boolean): Gen {
  return (t, s) => {
    t.each((x, y) => {
      if (x < 1 || x > 14 || y < 2) return null;
      const e = Math.min(x - 1, 14 - x, y - 2, 15 - y);
      if (e === 0) return 0x3e2a10;
      if (y === 6) return 0x2a1c0a;
      if (y === 5 || y === 7) return 0x5c4016;
      return sh(pick([0x9a6c22, 0xa87a2a, 0xb4862f], h(s, x >> 1, y)), (x & 3) === 2 ? 0.9 : 1);
    });
    for (let y = 0; y < 2; y++) for (let x = 0; x < S; x++) t.clear(x, y);
    for (let y = 0; y < S; y++) { t.clear(0, y); t.clear(15, y); }
    if (front) { t.rect(7, 5, 2, 4, 0xc8c8c8); t.set(7, 5, 0xffffff); t.rect(7, 8, 2, 1, 0x6a6a6a); }
  };
}
def('chest_side', chestFace(false));
def('chest_front', chestFace(true));
def('chest_top', (t, s) => {
  t.each((x, y) => {
    if (x < 1 || x > 14 || y < 1 || y > 14) return null;
    const e = Math.min(x - 1, 14 - x, y - 1, 14 - y);
    return e === 0 ? 0x3e2a10 : e === 1 ? 0x5c4016 : sh(pick([0x9a6c22, 0xa87a2a, 0xb4862f], h(s, x >> 1, y)), (x & 3) === 2 ? 0.9 : 1);
  });
  for (let i = 0; i < S; i++) { t.clear(i, 0); t.clear(i, 15); t.clear(0, i); t.clear(15, i); }
});
// A double chest is painted in a continuous 30px-wide local coordinate system.
// Both halves use the same grain seed, so the lid seam and bands meet at x=16.
function wideChest(half: 'left' | 'right', face: 'front' | 'back' | 'top'): Gen {
  return (t) => {
    const start = half === 'left' ? 0 : 16, seed = hashStr('chest-wide-wood');
    t.each((x, y) => {
      const gx = start + (face === 'back' ? 15 - x : x);
      if (gx < 1 || gx > 30 || (face === 'top' ? y < 1 || y > 14 : y < 2)) return null;
      const edge = face === 'top' ? Math.min(gx - 1, 30 - gx, y - 1, 14 - y) : Math.min(gx - 1, 30 - gx, y - 2, 15 - y);
      if (edge === 0) return 0x3e2a10;
      if (face === 'top' && edge === 1) return 0x5c4016;
      if (face !== 'top' && y === 6) return 0x2a1c0a;
      if (face !== 'top' && (y === 5 || y === 7)) return 0x5c4016;
      if (face === 'front' && gx >= 15 && gx <= 16 && y >= 5 && y <= 8) return y === 8 ? 0x6a6a6a : y === 5 ? 0xffffff : 0xc8c8c8;
      return sh(pick([0x9a6c22, 0xa87a2a, 0xb4862f], h(seed, gx >> 1, y)), (gx & 3) === 2 ? 0.9 : 1);
    });
    // The central latch crosses the lid seam instead of being hidden by it.
    if (face === 'front') { const x = half === 'left' ? 15 : 0; t.rect(x, 5, 1, 4, 0xc8c8c8); t.set(x, 5, 0xffffff); t.set(x, 8, 0x6a6a6a); }
  };
}
for (const half of ['left', 'right'] as const) for (const face of ['front', 'back', 'top'] as const) def(`chest_${half}_${face}`, wideChest(half, face));
def('pumpkin_side', (t, s) => { t.each((x, y) => sh(pick([0xb8650e, 0xcf7a14, 0xe08a1a, 0xe9981f], vn(s, x, y, 8, 1) * 0.8 + h(s, x, y) * 0.2), x % 5 === 0 ? 0.72 : y === 0 ? 1.1 : y === 15 ? 0.8 : 1)); });
def('pumpkin_face', (t) => {
  t.copy(from('pumpkin_side'));
  const face = ['................', '................', '................', '..##......##....', '..###....###....', '..####..####....', '................', '.......##.......', '..#..........#..', '..##.#..#.##.#..'.slice(0, 16), '..############..', '...##########...', '....##.##.##....'];
  face.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') t.set(i + 1, j + 1, j > 9 ? 0x2a1403 : 0x1e0e02); }));
});
def('pumpkin_top', (t, s) => {
  t.each((x, y) => sh(pick([0xb8650e, 0xcf7a14, 0xe08a1a], h(s, x, y)), Math.abs(x - 7.5) < 0.6 || Math.abs(y - 7.5) < 0.6 || Math.abs(x - y) < 1 || Math.abs(x + y - 15) < 1 ? 0.78 : 1));
  t.rect(6, 6, 4, 4, 0x4a6b2c); t.rect(7, 7, 2, 2, 0x6b8f3e);
});
def('cactus_side', (t, s) => {
  t.each((x, y) => {
    if (x < 1 || x > 14) return null;
    const c = pick([0x4a7a23, 0x58902a, 0x64a030], h(s, x, y));
    return (x - 1) % 3 === 0 ? sh(c, 0.72) : (x - 1) % 3 === 1 ? sh(c, 1.1) : c;
  });
  for (let y = 0; y < S; y++) { t.clear(0, y); t.clear(15, y); }
  for (let i = 0; i < 10; i++) { const x = 1 + 3 * Math.floor(h(s, i, 70) * 5), y = Math.floor(h(s, i, 71) * 16); t.set(x, y, 0xdfe6b0); if (x === 1) t.set(0, y, 0x2a2a1a); if (x === 13) t.set(15, y, 0x2a2a1a); }
});
def('cactus_top', (t, s) => {
  t.each((x, y) => {
    if (x < 1 || x > 14 || y < 1 || y > 14) return null;
    const e = Math.min(x - 1, 14 - x, y - 1, 14 - y);
    return e === 0 ? 0x3b631c : sh(pick([0x58902a, 0x64a030, 0x70ae38], h(s, x, y)), e % 3 === 2 ? 0.82 : 1);
  });
  for (let i = 0; i < S; i++) { t.clear(i, 0); t.clear(i, 15); t.clear(0, i); t.clear(15, i); }
});

// ── Plants (cut-out) ─────────────────────────────────────────────────────────────────────────────
export const sprite = (t: Tile, rows: string[], pal: Record<string, number>, ox = 0, oy = 0): void => {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (pal[ch] !== undefined) t.set(ox + i, oy + j, pal[ch]); }));
};
def('tall_grass', (t, s) => {
  t.fill(0x979797, 0);
  for (let x = 0; x < S; x++) {
    if (h(s, x, 0) < 0.22) continue;
    const top = 3 + Math.floor(h(s, x, 1) * 9), lean = h(s, x, 2) < 0.5 ? -1 : 1;
    for (let y = top; y < S; y++) {
      const xx = x + (y < top + 3 ? lean * (y < top + 1 ? 1 : 0) : 0);
      t.set(xx, y, pick([0xc6c6c6, 0xb0b0b0, 0x9c9c9c, 0x868686, 0x727272], (y - top) / (S - top) * 0.8 + h(s, x, y) * 0.2));
    }
  }
});
def('fern', (t, s) => {
  t.fill(0x8a8a8a, 0);
  for (let y = 3; y < S; y++) {
    const w = Math.floor((y - 2) * 0.55) + (y % 2);
    for (let x = 8 - w; x < 8 + w; x++) if ((x + y) % 2 === 0 || Math.abs(x - 7.5) < 1) t.set(x, y, pick([0xbcbcbc, 0xa2a2a2, 0x8a8a8a, 0x747474], Math.abs(x - 7.5) / 8 + h(s, x, y) * 0.3));
  }
});
export const STEM = { g: 0x3f7a1c, G: 0x5a9e2c, d: 0x2c5a12 };
export function flower(name: string, head: string[], pal: Record<string, number>, stemTop = 8): void {
  def(name, (t) => {
    t.fill(0x3f7a1c, 0);
    for (let y = stemTop; y < S; y++) t.set(7, y, y % 3 === 0 ? STEM.d : STEM.g);
    sprite(t, ['G.', 'gG'], STEM, 8, 11); sprite(t, ['.G', 'Gg'], STEM, 5, 12);
    sprite(t, head, pal, 8 - Math.ceil(head[0].length / 2), stemTop - head.length + 1);
  });
}
flower('poppy', ['.rR.', 'rRRr', 'RkkR', 'rRRr', '.rr.'], { r: 0xb81f1b, R: 0xed302c, k: 0x2a0a0a }, 9);
flower('dandelion', ['.yY.', 'yYYy', 'yYYy', '.oy.'], { y: 0xf2c81a, Y: 0xffec4f, o: 0xd89a10 }, 10);
flower('cornflower', ['b.B.b', '.bBb.', 'BbkbB', '.bBb.'], { b: 0x3a55c8, B: 0x6f86ee, k: 0x1f2e7a }, 8);
flower('oxeye_daisy', ['.wWw.', 'wWyWw', 'WyYyW', 'wWyWw', '.wWw.'], { w: 0xd9d9d9, W: 0xffffff, y: 0xe6c21a, Y: 0xffe94a }, 8);
flower('allium', ['.pP.', 'pPPp', 'PpPP', 'pPPp', '.pp.'], { p: 0x9a5bd0, P: 0xc79bf0 }, 7);
flower('tulip', ['o.o', 'oOo', 'oOo', '.o.'], { o: 0xe0621a, O: 0xff8f3a }, 9);
def('dead_bush', (t) => {
  t.fill(0x6b4a22, 0);
  sprite(t, ['...b......b.....', '....b....b..b...', '.b..b...b..b....', '..b..b.b..b.....', '...b.bb..b......', '....bbb.b...b...', '.b...bbb...b....', '..b...bb..b.....', '...bb.bb.b......', '.....bbbb.......', '......bb........', '......bb........'], { b: 0x6b4a22 }, 0, 4);
  for (let y = 4; y < S; y++) for (let x = 0; x < S; x++) if (t.a(x, y) && (x + y) % 3 === 0) t.set(x, y, 0x8f6a35);
});
def('sugar_cane', (t, s) => {
  t.fill(0x7fbf4a, 0);
  for (const x0 of [2, 7, 12]) for (let y = 0; y < S; y++) {
    const node = (y + x0) % 5 === 0;
    t.set(x0, y, node ? 0x5a8f32 : 0x8fd058); t.set(x0 + 1, y, node ? 0x4c7a2a : 0x74b344);
    if (node && h(s, x0, y) < 0.7) { t.set(x0 + 2, y - 1, 0x8fd058); t.set(x0 + 3, y - 2, 0x74b344); }
  }
});
export function sapling(name: string, leaf: number[], trunk: number): void {
  def(name, (t, s) => {
    t.fill(leaf[1], 0);
    for (let y = 9; y < S; y++) t.set(7 + (y === 11 ? 1 : 0), y, sh(trunk, y % 2 ? 1 : 0.8));
    for (let y = 2; y < 11; y++) for (let x = 2; x < 14; x++) {
      const d = Math.hypot(x - 7.5, (y - 6) * 1.25);
      if (d < 5.2 - h(s, x, y) * 2.6) t.set(x, y, pick(leaf, h(s + 1, x, y)));
    }
  });
}
sapling('oak_sapling', [0x2f6b14, 0x48932a, 0x5fb23a], 0x6b5334);
sapling('birch_sapling', [0x4f8a2a, 0x6aa83e, 0x86c257], 0xdedcd4);
sapling('spruce_sapling', [0x1f4a22, 0x2c6130, 0x3a7a3f], 0x3b2812);
export function mushroom(name: string, cap: Record<string, number>): void {
  def(name, (t) => {
    t.fill(0xd0c8b8, 0);
    sprite(t, ['..cCCc..', '.cCsCCc.', 'cCCCCsCc', 'ckkkkkkc', '...ww...', '...wW...', '...ww...'], { ...cap, w: 0xd8d0c0, W: 0xf0eadc }, 4, 9);
  });
}
mushroom('red_mushroom', { c: 0xb81a14, C: 0xe22a22, s: 0xffffff, k: 0x8a100c });
mushroom('brown_mushroom', { c: 0x8a6a4c, C: 0xa9825f, s: 0xb99170, k: 0x6b5039 });
def('lily_pad', (t, s) => {
  t.fill(0x8a8a8a, 0);
  t.each((x, y) => {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 7.2 || (x > 7 && Math.abs(y - 7.5) < (x - 7) * 0.45)) return null;
    return d > 6.2 ? 0x6f6f6f : Math.abs(x - y) < 1 || Math.abs(x + y - 15) < 1 ? 0x7c7c7c : pick([0x929292, 0xa2a2a2, 0xb0b0b0], h(s, x, y));
  });
});
for (let stage = 0; stage < 8; stage++) {
  def(`wheat_${stage}`, (t, s) => {
    t.fill(0x5a9e2c, 0);
    const height = 3 + stage * 1.75, ripe = stage / 7;
    for (const x0 of [1, 3, 6, 8, 11, 13]) {
      const top = Math.round(16 - height + h(s, x0, 0) * 2), lean = h(s, x0, 3) < 0.5 ? 0 : 1;
      for (let y = Math.max(0, top); y < S; y++) {
        const up = (y - top) / height, x = x0 + lean * (up < 0.3 ? 1 : 0);
        t.set(x, y, mix(mix(0x1f8a1c, 0x62b02c, 1 - up), mix(0xd5b03f, 0x9a7a22, up), ripe * ripe));
        if (stage >= 6 && up < 0.42) { t.set(x + 1, y, stage === 7 ? 0xe3c45a : 0xa9b040); if (y % 2 === 0) t.set(x - 1, y, stage === 7 ? 0xb08a28 : 0x7f9a30); }
      }
    }
  });
}
def('torch', (t) => {
  t.fill(0x9f844d, 0);
  for (let y = 9; y < S; y++) { t.set(7, y, y % 3 === 0 ? 0x8f7446 : 0x9f844d); t.set(8, y, 0x6b5334); }
  t.set(7, 8, 0x3a2c18); t.set(8, 8, 0x2a2010);
  t.set(7, 6, 0xffffc8); t.set(8, 6, 0xffe066); t.set(7, 7, 0xffc21a); t.set(8, 7, 0xff9a0a);
});
def('ladder', (t) => {
  t.fill(0x9f844d, 0);
  for (let y = 0; y < S; y++) { for (const x of [2, 12]) { t.set(x, y, 0xb8945f); t.set(x + 1, y, 0x7e6237); } }
  for (const y of [1, 5, 9, 13]) { t.rect(1, y, 14, 1, 0xaf8f55); t.rect(1, y + 1, 14, 1, 0x6b5334); t.set(2, y, 0xc8c8c8); t.set(13, y, 0xc8c8c8); }
});
def('door_top', (t, s) => {
  planks(t, s, WOODS.oak.plank);
  t.each((x, y) => (x === 0 || x === 15 || y === 0 ? 0x5c4326 : x === 1 || x === 14 || y === 1 ? 0xc29d62 : null));
  for (const [x0, y0] of [[3, 3], [9, 3], [3, 9], [9, 9]]) { t.rect(x0 - 1, y0 - 1, 6, 6, 0x6b4e2c); for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 4; x++) t.clear(x, y); }
});
def('door_bottom', (t, s) => {
  planks(t, s, WOODS.oak.plank);
  t.each((x, y) => (x === 0 || x === 15 || y === 15 ? 0x5c4326 : x === 1 || x === 14 ? 0xc29d62 : null));
  for (const x0 of [3, 9]) { t.rect(x0 - 1, 4, 6, 9, 0x6b4e2c); t.rect(x0, 5, 4, 7, 0x9f844d); t.rect(x0, 5, 4, 1, 0x7e6237); }
  t.rect(12, 1, 2, 2, 0xd8d8d8); t.set(13, 2, 0x8a8a8a);
});
def('bed_top_head', (t, s) => { t.each((x, y) => (y < 8 ? sh(0xf4f4f4, (y === 0 || y === 7 || x === 1 || x === 14 ? 0.86 : 1) - h(s, x, y) * 0.04) : sh(0xa82a26, (x === 0 || x === 15 ? 0.8 : 1) - h(s, x, y) * 0.06))); t.rect(0, 0, 16, 1, 0x7e6237); });
def('bed_top_foot', (t, s) => { t.each((x, y) => sh(0xa82a26, (x === 0 || x === 15 || y === 15 ? 0.8 : y === 13 ? 1.12 : 1) - h(s, x, y) * 0.06)); });
def('bed_side', (t, s) => {
  t.fill(0xa82a26, 0);
  t.each((x, y) => (y < 7 ? null : y < 10 ? sh(0xa82a26, y === 7 ? 1.1 : 0.9 - h(s, x, y) * 0.05) : y < 13 ? pick(WOODS.oak.plank, 0.2 + h(s, x, y) * 0.5) : x < 3 || x > 12 ? 0x7e6237 : null));
});
def('bed_side_head', (t, s) => {
  t.fill(0xa82a26, 0);
  t.each((x, y) => (y < 7 ? null : y < 10 ? (x > 7 ? 0xe8e8e8 : sh(0xa82a26, y === 7 ? 1.1 : 0.9)) : y < 13 ? pick(WOODS.oak.plank, 0.2 + h(s, x, y) * 0.5) : x < 3 || x > 12 ? 0x7e6237 : null));
});
def('fence_post', (t, s) => planks(t, s + 4, WOODS.oak.plank));

// ── Fluids (animated: 16 looping frames) ─────────────────────────────────────────────────────────
export const FLUID_FRAMES = 16;
for (let f = 0; f < FLUID_FRAMES; f++) {
  def(`water_${f}`, (t) => {
    const s = 9001;
    t.each((x, y) => {
      const a = vn(s, x + f, y, 4, 4), b = vn(s + 1, x, y + f, 4, 8), c = vn(s + 2, x - f, y - f, 8, 8);
      const v = a * 0.4 + b * 0.4 + c * 0.2, crest = Math.abs(a - b) < 0.035 ? 0.14 : 0;
      return sh(0xb8b8b8, 0.8 + v * 0.34 + crest);
    }, 190);
  });
}
for (let f = 0; f < FLUID_FRAMES; f++) {
  def(`lava_${f}`, (t) => {
    const s = 9101;
    t.each((x, y) => {
      const a = vn(s, x + f, y, 4, 4), b = vn(s + 1, x, y - f, 4, 4), c = vn(s + 2, x, y, 8, 8);
      return pick([0xb53a07, 0xcf5a0a, 0xd96a0c, 0xe8810f, 0xf09a1a, 0xf7b02a, 0xfce474], Math.abs(a - b) * 1.5 + c * 0.35);
    });
  });
}

// ── Mining cracks: ten stages of the same growing fracture ───────────────────────────────────────
for (let stage = 0; stage < 10; stage++) {
  def(`destroy_${stage}`, (t) => {
    const s = 5150;
    t.fill(0, 0);
    for (let branch = 0; branch < 7; branch++) {
      let x = 7.5 + (h(s, branch, 0) - 0.5) * 4, y = 7.5 + (h(s, branch, 1) - 0.5) * 4, ang = (branch / 7) * Math.PI * 2 + h(s, branch, 2);
      const len = Math.floor(1.5 + (stage + 1) * (0.75 + h(s, branch, 3) * 0.55));
      for (let i = 0; i < len; i++) {
        t.set(Math.round(x), Math.round(y), 0x000000, i < len - 2 ? 190 : 110);
        if (stage > 5 && i % 3 === 1) t.set(Math.round(x + Math.sin(ang)), Math.round(y - Math.cos(ang)), 0x000000, 90);
        ang += (h(s + branch, i, 5) - 0.5) * 1.5; x += Math.cos(ang); y += Math.sin(ang);
      }
    }
  });
}
