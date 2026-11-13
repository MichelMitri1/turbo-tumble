/**
 * Structure framework. Structures are deterministic functions of the seed: each type claims a grid
 * of regions, one start per region, and expands into pieces (bounding box + builder). A chunk asks
 * for every piece intersecting it and lets the builder write through a clipped, rotated context.
 */
import { B, mk, defs } from './blocks';
import { hashI, rng, hashStr } from './noise';
import { lootId } from './loot';
import { SPAWNER_MOBS, STRUCTURE_MOBS, type Dim, type Gen, type ChunkData, type Column } from './gen-common';

export type Rng = () => number;
export interface SCtx {
  rng: Rng; rot: number; gen: Gen; ox: number; oy: number; oz: number;
  /** Write a block in structure-local coordinates. Facing metas rotate automatically. */
  set(x: number, y: number, z: number, v: number): void;
  get(x: number, y: number, z: number): number;
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number | (() => number)): void;
  /** Hollow box: walls only. */
  shell(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number | (() => number)): void;
  chest(x: number, y: number, z: number, facing: number, table: string): void;
  spawner(x: number, y: number, z: number, mob: (typeof SPAWNER_MOBS)[number]): void;
  mob(x:number,y:number,z:number,kind:(typeof STRUCTURE_MOBS)[number]):void;
  /** Surface height (world coords) under a local xz. */
  ground(x: number, z: number): number;
  /** Fill below (x,z) down to terrain with v (foundations). */
  pillar(x: number, y: number, z: number, v: number, maxDepth?: number): void;
}
export type Piece = { b: [number, number, number, number, number, number]; build: (c: SCtx) => void };
export type Inst = { id: string; x: number; y: number; z: number; rot: number; pieces: Piece[]; b: [number, number, number, number, number, number] };
export interface StructDef {
  id: string; dim: Dim;
  /** Region size in chunks, minimum separation in chunks, and spawn chance per region. */
  region: number; sep: number; chance: number;
  /** Max half-extent in blocks (for neighbour region scans). */
  radius: number;
  fit(gen: Gen, x: number, z: number, r: Rng, col: Column): number | null;
  build(gen: Gen, x: number, y: number, z: number, rot: number, r: Rng): Piece[];
  /** Explicit positions (strongholds) instead of a region grid. */
  fixed?: (seed: number) => [number, number][];
}
export const REGISTRY: StructDef[] = [];
export const register = (d: StructDef): void => { REGISTRY.push(d); };

// ── Meta rotation for oriented blocks ────────────────────────────────────────────────────────────
const FACING = new Set<string>(), AXIS = new Set<string>();
for (const d of defs) {
  const k = d.key;
  if (k.endsWith('_stairs') || k.endsWith('_door') || k.endsWith('_trapdoor') || k.endsWith('_fence_gate') || ['furnace', 'smoker', 'blast_furnace', 'chest', 'pumpkin', 'jack_o_lantern', 'beehive', 'bed', 'end_portal_frame', 'anvil', 'ladder', 'cocoa', 'lectern', 'loom', 'stonecutter', 'grindstone', 'dispenser'].includes(k)) FACING.add(k);
  if (k.endsWith('_log') || ['basalt', 'polished_basalt', 'quartz_pillar', 'purpur_pillar', 'bone_block', 'hay_block', 'end_rod', 'chain', 'nether_portal', 'rail'].includes(k)) AXIS.add(k);
}
export function rotMeta(id: number, meta: number, rot: number): number {
  if (!rot) return meta;
  const k = defs[id].key;
  if (FACING.has(k)) return (meta & ~3) | (((meta & 3) + rot) & 3);
  if (k === 'torch' || k === 'soul_torch') return meta === 0 ? 0 : ((((meta - 1) + rot) & 3) + 1);
  if (k === 'vine' || k === 'glow_lichen') { let m = 0; for (let i = 0; i < 4; i++) if (meta & (1 << i)) m |= 1 << ((i + rot) & 3); return m; }
  if (k === 'rail') return meta < 2 ? (rot & 1 ? meta ^ 1 : meta) : 2 + (((meta - 2) + rot) & 3);
  if (AXIS.has(k)) { const a = meta & 3; return rot & 1 && a ? (meta & ~3) | (a === 1 ? 2 : 1) : meta; }
  return meta;
}

// ── Context ──────────────────────────────────────────────────────────────────────────────────────
class Ctx implements SCtx {
  constructor(public gen: Gen, public rng: Rng, public ox: number, public oy: number, public oz: number, public rot: number, private d: ChunkData, private cx: number, private cz: number) {}
  private wx = 0; private wz = 0;
  private world(x: number, z: number): void {
    const r = this.rot;
    if (r === 0) { this.wx = this.ox + x; this.wz = this.oz + z; } else if (r === 1) { this.wx = this.ox - z; this.wz = this.oz + x; } else if (r === 2) { this.wx = this.ox - x; this.wz = this.oz - z; } else { this.wx = this.ox + z; this.wz = this.oz - x; }
  }
  private idx(y: number): number {
    const lx = this.wx - this.cx * 16, lz = this.wz - this.cz * 16, wy = this.oy + y;
    if (lx < 0 || lx > 15 || lz < 0 || lz > 15 || wy < 1 || wy > 126) return -1;
    return (wy << 8) | (lz << 4) | lx;
  }
  set(x: number, y: number, z: number, v: number): void {
    this.world(x, z); const i = this.idx(y);
    if (i < 0) return;
    this.d.blocks[i] = v === 0 ? 0 : mk(v >> 4, rotMeta(v >> 4, v & 15, this.rot));
  }
  get(x: number, y: number, z: number): number { this.world(x, z); const i = this.idx(y); return i < 0 ? -1 : this.d.blocks[i]; }
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number | (() => number)): void {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, z, typeof v === 'number' ? v : v());
  }
  shell(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, v: number | (() => number)): void {
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1) this.set(x, y, z, typeof v === 'number' ? v : v());
  }
  chest(x: number, y: number, z: number, facing: number, table: string): void {
    this.set(x, y, z, mk(B.chest, facing));
    this.world(x, z); const i = this.idx(y);
    if (i >= 0) (this.d.loot ??= []).push(i, lootId(table));
  }
  spawner(x: number, y: number, z: number, mob: (typeof SPAWNER_MOBS)[number]): void {
    this.set(x, y, z, mk(B.spawner));
    this.world(x, z); const i = this.idx(y);
    if (i >= 0) (this.d.spawners ??= []).push(i, SPAWNER_MOBS.indexOf(mob));
  }
  mob(x:number,y:number,z:number,kind:(typeof STRUCTURE_MOBS)[number]):void{this.world(x,z);const i=this.idx(y);if(i>=0)(this.d.marks??=[]).push(i,STRUCTURE_MOBS.indexOf(kind));}
  ground(x: number, z: number): number { this.world(x, z); return this.gen.column(this.wx, this.wz).h; }
  pillar(x: number, y: number, z: number, v: number, maxDepth = 12): void {
    this.world(x, z); const g = this.gen.column(this.wx, this.wz).h;
    for (let yy = this.oy + y - 1; yy > g - 1 && yy > this.oy + y - 1 - maxDepth; yy--) { const i = this.idx(yy - this.oy); if (i >= 0 && (this.d.blocks[i] === 0 || !defs[this.d.blocks[i] >> 4].solid)) this.d.blocks[i] = v; }
  }
}

// ── Placement ────────────────────────────────────────────────────────────────────────────────────
const cache = new Map<string, Inst | null>();
export function rotateBox(b: number[], rot: number, ox: number, oz: number): [number, number, number, number, number, number] {
  const pts = [[b[0], b[2]], [b[3], b[2]], [b[0], b[5]], [b[3], b[5]]].map(([x, z]) => (rot === 0 ? [ox + x, oz + z] : rot === 1 ? [ox - z, oz + x] : rot === 2 ? [ox - x, oz - z] : [ox + z, oz - x]));
  return [Math.min(...pts.map((p) => p[0])), b[1], Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), b[4], Math.max(...pts.map((p) => p[1]))];
}
function instance(def: StructDef, gen: Gen, x: number, z: number, salt: number): Inst | null {
  const key = `${gen.seed}:${gen.dim}:${def.id}:${x}:${z}`;
  if (cache.has(key)) return cache.get(key)!;
  const r = rng(hashI(x, salt, z, gen.seed ^ 0x9e3779b9)), col = gen.column(x, z), y = def.fit(gen, x, z, r, col);
  let inst: Inst | null = null;
  if (y !== null) {
    const rot = Math.floor(r() * 4), pieces = def.build(gen, x, y, z, rot, r);
    let b: [number, number, number, number, number, number] | null = null;
    for (const p of pieces) { const pb = rotateBox(p.b, rot, x, z);pb[1]+=y;pb[4]+=y; b = b ? [Math.min(b[0], pb[0]), Math.min(b[1], pb[1]), Math.min(b[2], pb[2]), Math.max(b[3], pb[3]), Math.max(b[4], pb[4]), Math.max(b[5], pb[5])] : pb; }
    if (b) inst = { id: def.id, x, y, z, rot, pieces, b };
  }
  if (cache.size > 4000) cache.clear();
  cache.set(key, inst);
  return inst;
}
/** Every structure instance whose bounding box touches chunk (cx, cz). */
export function instancesFor(gen: Gen, cx: number, cz: number): Inst[] {
  const out: Inst[] = [], x0 = cx * 16, z0 = cz * 16, x1 = x0 + 15, z1 = z0 + 15;
  for (const def of REGISTRY) {
    if (def.dim !== gen.dim) continue;
    const salt = hashStr(def.id);
    const cand: [number, number][] = [];
    if (def.fixed) { for (const [px, pz] of def.fixed(gen.seed)) if (Math.abs(px - x0) < def.radius + 24 && Math.abs(pz - z0) < def.radius + 24) cand.push([px, pz]); }
    else {
      const R = def.region, span = Math.ceil(def.radius / 16 / R) + 1, rx0 = Math.floor(cx / R), rz0 = Math.floor(cz / R);
      for (let rz = rz0 - span; rz <= rz0 + span; rz++) for (let rx = rx0 - span; rx <= rx0 + span; rx++) {
        const rr = rng(hashI(rx, salt, rz, gen.seed));
        if (rr() >= def.chance) continue;
        const ccx = rx * R + Math.floor(rr() * Math.max(1, R - def.sep)), ccz = rz * R + Math.floor(rr() * Math.max(1, R - def.sep));
        const px = ccx * 16 + 8, pz = ccz * 16 + 8;
        if (Math.abs(px - x0 - 8) > def.radius + 16 || Math.abs(pz - z0 - 8) > def.radius + 16) continue;
        cand.push([px, pz]);
      }
    }
    for (const [px, pz] of cand) {
      const inst = instance(def, gen, px, pz, salt);
      if (inst && inst.b[0] <= x1 && inst.b[3] >= x0 && inst.b[2] <= z1 && inst.b[5] >= z0) out.push(inst);
    }
  }
  return out;
}
/** Write every intersecting piece into the chunk. */
export function applyStructures(gen: Gen, cx: number, cz: number, d: ChunkData): string[] {
  const x0 = cx * 16, z0 = cz * 16, x1 = x0 + 15, z1 = z0 + 15, touched: string[] = [];
  for (const inst of instancesFor(gen, cx, cz)) {
    touched.push(inst.id);
    inst.pieces.forEach((p, i) => {
      const pb = rotateBox(p.b, inst.rot, inst.x, inst.z);
      if (pb[0] > x1 || pb[3] < x0 || pb[2] > z1 || pb[5] < z0) return;
      p.build(new Ctx(gen, rng(hashI(inst.x + i * 7, i, inst.z, gen.seed ^ 0x51ed27)), inst.x, inst.y, inst.z, inst.rot, d, cx, cz));
    });
  }
  return touched;
}
/** Nearest structure start of a type to a point (eyes of ender, locate). */
export function nearest(gen: Gen, id: string, x: number, z: number): [number, number] | null {
  const def = REGISTRY.find((d) => d.id === id);
  if (!def) return null;
  let best: [number, number] | null = null, bd = Infinity;
  const consider = (px: number, pz: number): void => { const d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = [px, pz]; } };
  if (def.fixed) { for (const [px, pz] of def.fixed(gen.seed)) consider(px, pz); return best; }
  const salt = hashStr(def.id), R = def.region, cx = Math.floor(x / 16 / R), cz = Math.floor(z / 16 / R);
  for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const rx = cx + dx, rz = cz + dz, rr = rng(hashI(rx, salt, rz, gen.seed));
    if (rr() >= def.chance) continue;
    const px = (rx * R + Math.floor(rr() * Math.max(1, R - def.sep))) * 16 + 8, pz = (rz * R + Math.floor(rr() * Math.max(1, R - def.sep))) * 16 + 8;
    if (instance(def, gen, px, pz, salt)) consider(px, pz);
  }
  return best;
}
export const ri = (r: Rng, a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
export const pickOf = <T>(r: Rng, arr: T[]): T => arr[Math.floor(r() * arr.length)];
