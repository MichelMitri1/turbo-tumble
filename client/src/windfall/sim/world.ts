/** Everything solid: the island plus what players build. Collision, support heights and ray casts on a hash grid. */
import { CELL, MATS, MOVE, STOREY, type MatId, type PieceKind } from './config';
import { doorways, leaf, remains } from './cuts';
import { ground, type Island, type Rise, type Solid } from './island';
import { vents, type Gadget } from './gadgets';
import type { Ride } from './rides';

const G = 8;
const key = (i: number, j: number) => (i + 256) * 1024 + (j + 256);

export interface Piece extends Solid {
  piece: PieceKind;
  owner: number;
  /** Grid address, and the cluster's own height offset. */
  cx: number; cy: number; cz: number; oy: number;
  grounded: boolean;
  slot: string;
  /** Panels sawn out of it (see cuts.ts). */
  cut: number;
  /** One for each doorway in it: 0 shut, else which way it has swung (1 towards +x or +z, −1 the other). */
  doors: number[];
}
/** `part`: the very box that was struck, when what it belongs to has been recut. */
export interface RayHit { t: number; solid: Solid | null; part: Solid | null }

/** Numbers from here up belong to what players build. */
export const BUILT = 400000;
/** A gable end: solid from its foot up to the slope, where a ramp or a roof is only a sheet. */
const filled = (s: Solid): boolean => s.rise > 0 && s.kind === 'wall' && !(s as Piece).slot;
export function rampY(s: Solid, x: number, z: number): number {
  const c = (v: number) => Math.max(0, Math.min(1, v));
  const u = c((x - s.x0) / (s.x1 - s.x0)), v = c((z - s.z0) / (s.z1 - s.z0));
  const t = s.rise === 1 ? u : s.rise === 2 ? 1 - u : s.rise === 3 ? v : s.rise === 4 ? 1 - v : Math.min(s.rise === 5 || s.rise === 7 ? u : 1 - u, s.rise < 7 ? v : 1 - v);
  return s.y0 + t * (s.y1 - s.y0);
}

export class World {
  readonly solids = new Map<number, Solid>();
  readonly pieces = new Map<string, Piece>();
  private cells = new Map<number, Solid[]>();
  private growing = new Set<Piece>();
  /** Recut pieces stand in the grid as whatever is left of them; everything else about them stays whole. */
  private parts = new Map<number, Solid[]>();
  /** Pieces with a door in them. */
  readonly hung = new Set<Piece>();
  private nextId = 0;
  /** Contraptions set down, the island's own vents among them. */
  readonly gadgets = new Map<number, Gadget>();
  /** The ones that throw people about: every page has to know these to move its own player. */
  throwers: Gadget[] = [];
  readonly rides: Ride[] = [];
  /** Things a driver's own page has already gone through, while it waits to hear that they are gone. */
  readonly hush = new Set<number>();

  constructor(readonly island: Island) {
    for (const s of island.solids) this.insert({ ...s });
    this.nextId = BUILT;
    for (const g of vents(this)) this.set(g);
  }
  set(g: Gadget): void { this.unset(g.id); this.gadgets.set(g.id, g); if (g.kind === 1 || g.kind === 2) this.throwers.push(g); }
  unset(id: number): Gadget | undefined { const g = this.gadgets.get(id); this.gadgets.delete(id); if (g) this.throwers = this.throwers.filter((q) => q !== g); return g; }

  private each(s: { x0: number; z0: number; x1: number; z1: number }, fn: (k: number) => void): void {
    for (let i = Math.floor(s.x0 / G); i <= Math.floor(s.x1 / G); i++) for (let j = Math.floor(s.z0 / G); j <= Math.floor(s.z1 / G); j++) fn(key(i, j));
  }
  private insert(s: Solid): void {
    this.solids.set(s.id, s);
    const p = s as Piece;
    if (p.cut) this.parts.set(s.id, [...remains(p), ...doorways(p.piece, p.cut).filter((_, k) => !p.doors[k]).map((d) => leaf(p, d))].map((b) => ({ ...p, ...b })));
    if (p.doors?.length) this.hung.add(p);
    for (const o of this.parts.get(s.id) ?? [s]) this.each(o, (k) => {
      const c = this.cells.get(k);
      if (c) c.push(o);
      else this.cells.set(k, [o]);
    });
  }
  private lift(s: Solid): void {
    for (const o of this.parts.get(s.id) ?? [s]) this.each(o, (k) => {
      const c = this.cells.get(k);
      const i = c ? c.indexOf(o) : -1;
      if (i >= 0) c!.splice(i, 1);
    });
    this.parts.delete(s.id);
    this.hung.delete(s as Piece);
  }
  /** Saw panels out, or put them back; a ramp can also be turned. */
  recut(id: number, cut: number, rise: Rise): Piece | null {
    const p = this.solids.get(id) as Piece | undefined;
    if (!p?.slot) return null;
    this.lift(p);
    p.cut = cut;
    p.doors = doorways(p.piece, cut).map(() => 0);
    if (p.piece === 'ramp' && rise) p.rise = rise;
    this.insert(p);
    return p;
  }
  /** Open or shut one door. */
  swing(id: number, k: number, way: number): Piece | null {
    const p = this.solids.get(id) as Piece | undefined;
    if (!p?.slot || p.doors[k] === undefined) return null;
    this.lift(p);
    p.doors[k] = way;
    this.insert(p);
    return p;
  }
  /** The nearest thing someone built along a line of sight, openings and all, if nothing solid is in the way. */
  aimed(o: [number, number, number], d: [number, number, number], max: number, ours: (owner: number) => boolean): Piece | null {
    let best = max, hit: Piece | null = null;
    for (const p of this.pieces.values()) {
      if (Math.abs(p.x0 - o[0]) > max + CELL || Math.abs(p.z0 - o[2]) > max + CELL || !ours(p.owner)) continue;
      const t = hitSolid(p, ...o, ...d, best);
      if (t < best) { best = t; hit = p; }
    }
    return hit && this.ray(...o, ...d, best).t > best - 0.12 ? hit : null;
  }
  remove(id: number): Solid | undefined {
    const s = this.solids.get(id);
    if (!s) return;
    this.solids.delete(id);
    this.lift(s);
    const p = s as Piece;
    if (p.slot) {
      this.pieces.delete(p.slot);
      this.growing.delete(p);
    }
    return s;
  }

  /** Highest thing to stand on at or just above the feet. */
  support(x: number, z: number, feet: number): number {
    let y = ground(x, z);
    const r = 0.26;
    for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++)
      for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++)
        for (const s of this.cells.get(key(i, j)) ?? []) {
          if (x + r <= s.x0 || x - r >= s.x1 || z + r <= s.z0 || z - r >= s.z1) continue;
          const top = s.rise ? rampY(s, x, z) : s.y1;
          if (top > y && top <= feet + 0.55) y = top;
        }
    return y;
  }
  /** The thing underfoot, or null on open ground. */
  footing(x: number, z: number, feet: number): Solid | null {
    let y = ground(x, z) + 0.06, hit: Solid | null = null;
    for (const s of this.cells.get(key(Math.floor(x / G), Math.floor(z / G))) ?? []) {
      if (x <= s.x0 || x >= s.x1 || z <= s.z0 || z >= s.z1) continue;
      const top = s.rise ? rampY(s, x, z) : s.y1;
      if (top > y && top <= feet + 0.4) { y = top; hit = s; }
    }
    return hit;
  }
  /** What stops a body standing here, if anything. */
  blocker(x: number, z: number, feet: number, height: number = MOVE.height): Solid | null {
    const r = MOVE.radius;
    for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++)
      for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++)
        for (const s of this.cells.get(key(i, j)) ?? []) {
          if (x + r <= s.x0 || x - r >= s.x1 || z + r <= s.z0 || z - r >= s.z1) continue;
          if (s.rise) {
            const y = rampY(s, x, z);
            if (filled(s) ? feet < y - 0.5 && feet + height > s.y0 : feet < y - 0.6 && feet + height > y - 0.25) return s;
          } else if (feet < s.y1 - 0.5 && feet + height > s.y0) return s;
        }
    return null;
  }

  /** What a wheeled thing's round flank is pressed into, and the way out. Kerbs and anything it could roll up do not count. */
  press(x: number, z: number, y0: number, y1: number, r: number): { s: Solid; nx: number; nz: number; deep: number } | null {
    let best: { s: Solid; nx: number; nz: number; deep: number } | null = null;
    for (let i = Math.floor((x - r) / G); i <= Math.floor((x + r) / G); i++)
      for (let j = Math.floor((z - r) / G); j <= Math.floor((z + r) / G); j++)
        for (const s of this.cells.get(key(i, j)) ?? []) {
          if (x + r <= s.x0 || x - r >= s.x1 || z + r <= s.z0 || z - r >= s.z1 || s.y0 >= y1 || s.y1 <= y0 || this.hush.has(s.id)) continue;
          if (s.rise) { const y = rampY(s, x, z); if (y < y0 + 0.35 || (!filled(s) && y - 0.2 > y1)) continue; }
          const px = Math.max(s.x0, Math.min(s.x1, x)), pz = Math.max(s.z0, Math.min(s.z1, z)), dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
          if (d >= r) continue;
          let nx = dx / (d || 1), nz = dz / (d || 1), deep = r - d;
          if (d < 1e-4) {
            const out = [x - s.x0, s.x1 - x, z - s.z0, s.z1 - z], k = out.indexOf(Math.min(...out));
            nx = k === 0 ? -1 : k === 1 ? 1 : 0; nz = k === 2 ? -1 : k === 3 ? 1 : 0; deep = r + out[k]!;
          }
          if (!best || deep > best.deep) best = { s: this.solids.get(s.id) ?? s, nx, nz, deep };
        }
    return best;
  }

  ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, terrain = true): RayHit {
    let best = max;
    let hit: Solid | null = null;
    let i = Math.floor(ox / G), j = Math.floor(oz / G);
    const si = dx > 0 ? 1 : -1, sj = dz > 0 ? 1 : -1;
    const tdx = dx ? G / Math.abs(dx) : Infinity, tdz = dz ? G / Math.abs(dz) : Infinity;
    let tx = dx ? ((dx > 0 ? (i + 1) * G - ox : ox - i * G) / Math.abs(dx)) : Infinity;
    let tz = dz ? ((dz > 0 ? (j + 1) * G - oz : oz - j * G) / Math.abs(dz)) : Infinity;
    for (let t = 0; t < best; ) {
      for (const s of this.cells.get(key(i, j)) ?? []) {
        const h = hitSolid(s, ox, oy, oz, dx, dy, dz, best);
        if (h < best) { best = h; hit = s; }
      }
      if (tx < tz) { t = tx; tx += tdx; i += si; } else { t = tz; tz += tdz; j += sj; }
      if (t === Infinity) break;
    }
    if (terrain) {
      let a = 0;
      while (a < best) {
        const b = Math.min(best, a + 3);
        if (oy + dy * b < ground(ox + dx * b, oz + dz * b)) {
          let lo = a, hi = b;
          for (let k = 0; k < 10; k++) {
            const m = (lo + hi) / 2;
            if (oy + dy * m < ground(ox + dx * m, oz + dz * m)) hi = m;
            else lo = m;
          }
          return { t: hi, solid: null, part: null };
        }
        a = b;
        if (b >= best) break;
      }
    }
    return { t: best, solid: hit && (this.solids.get(hit.id) ?? hit), part: hit };
  }
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const d = Math.hypot(bx - ax, by - ay, bz - az) || 1;
    return this.ray(ax, ay, az, (bx - ax) / d, (by - ay) / d, (bz - az) / d, d).t >= d - 0.05;
  }

  /** The built ramp someone is on, or has just hopped off. */
  private rampUnder(x: number, feet: number, z: number): Piece | null {
    let best: Piece | null = null, gap = 1.7;
    for (const s of this.cells.get(key(Math.floor(x / G), Math.floor(z / G))) ?? []) {
      const p = this.solids.get(s.id) as Piece | undefined;
      if (!p?.slot || !p.rise || x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) continue;
      const over = feet - rampY(p, x, z);
      if (over > -0.6 && over < gap) { gap = over; best = p; }
    }
    return best;
  }
  /** Something someone built under these feet, or a hop below them. */
  private builtUnder(x: number, feet: number, z: number): Piece | null {
    let best: Piece | null = null, gap = 1.7;
    for (const s of this.cells.get(key(Math.floor(x / G), Math.floor(z / G))) ?? []) {
      const p = this.solids.get(s.id) as Piece | undefined;
      if (!p?.slot || p.rise || p.piece === 'wall' || x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) continue;
      const over = feet - p.y1;
      if (over > -0.6 && over < gap) { gap = over; best = p; }
    }
    return best;
  }
  /**
   * Where a piece would go for someone at (x, feet, z) looking along yaw: the first free place on the way they are heading.
   * Ramps carry on the slope being climbed, one level up for each square ahead and level for the squares beside. Null when there is nowhere.
   */
  plan(kind: PieceKind, x: number, feet: number, z: number, yaw: number, pitch: number): Omit<Piece, 'id' | 'owner' | 'mat' | 'hp' | 'max' | 'tint' | 'surf' | 'inn' | 'cut' | 'doors'> | null {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), fx = -Math.sin(yaw), fz = -Math.cos(yaw), ax = Math.abs(fx) > Math.abs(fz), dx = ax ? Math.sign(fx) : 0, dz = ax ? 0 : Math.sign(fz) || 1;
    const rise = (dx > 0 ? 1 : dx < 0 ? 2 : dz > 0 ? 3 : 4) as Rise;
    const ramp = this.rampUnder(x, feet, z), under = ramp ?? this.builtUnder(x, feet, z);
    // Join the height of whatever is underfoot or already built beside us, unless that would bury the piece or leave it out of reach.
    let oy = feet, near = Infinity;
    if (under) oy = under.oy;
    else for (const p of this.pieces.values()) {
      const d = Math.abs(p.cx - cx) + Math.abs(p.cz - cz);
      if (d > 2 || d >= near) continue;
      const off = feet - p.oy - Math.round((feet - p.oy) / STOREY) * STOREY;
      if (Math.abs(off) < 0.75) { near = d; oy = p.oy; }
    }
    const level = Math.floor((feet - oy) / STOREY + 0.5), up = ramp?.rise === rise, base = ramp ? (up ? ramp.cy + 1 : ramp.rise === ((rise - 1) ^ 1) + 1 ? ramp.cy : level) : level;
    /** How far across our own square we are, going the way we face, and the squares the next few steps cross. */
    const t = ax ? (dx > 0 ? x / CELL - cx : cx + 1 - x / CELL) : dz > 0 ? z / CELL - cz : cz + 1 - z / CELL;
    const way: Array<[number, number]> = [];
    for (let r = 0.3; r < 3.95; r += 0.3) { const i = Math.floor((x + fx * r) / CELL), j = Math.floor((z + fz * r) / CELL), l = way[way.length - 1]; if ((i !== cx || j !== cz) && (!l || l[0] !== i || l[1] !== j)) way.push([i, j]); }
    const over = ((1 - t) * CELL + 0.05) / Math.max(0.5, Math.abs(ax ? fx : fz)), first: [number, number] = [Math.floor((x + fx * over) / CELL), Math.floor((z + fz * over) / CELL)];
    const along = (i: number, j: number) => (i - cx) * dx + (j - cz) * dz, taken = (i: number, c: number, j: number, k: string) => this.pieces.get(`${i},${c},${j},${k},${Math.round(oy * 100)}`);
    const tries: Array<[number, number, number]> = [];
    if (kind === 'ramp') {
      if (up) for (const [i, j] of way) tries.push([i, ramp!.cy + along(i, j), j]);
      else {
        // From level ground it starts at your feet if there is room for it, and you are lifted onto it; otherwise just ahead.
        if (!ramp && t < 0.45 && !this.blocker(x, z, feet + t * STOREY + 0.3)) tries.push([cx, base, cz]);
        if (!taken(cx, base, cz, 'ramp') || ramp) tries.push([first[0], base, first[1]]);
      }
    } else if (kind === 'floor') {
      if (pitch < -0.9 && !ramp) tries.push([cx, base, cz]);
      if (up) tries.push([first[0], base, first[1]]);
      for (const [i, j] of way) if (!up || along(i, j) > 0) tries.push([i, base, j]);
    } else if (kind === 'cap') tries.push([cx, (ramp ? ramp.cy + 1 : level) + 1, cz]);
    else {
      // A wall stands at the edge ahead: beyond a ramp that is already there, so it shields the climb and never bars it.
      let n = (1 - t) * CELL < 0.45 && !ramp ? 1 : 0, c = ramp ? (up && taken(cx + dx, base, cz + dz, 'ramp') ? base : ramp.cy) : level;
      const next = taken(cx + dx, base, cz + dz, 'ramp') as Piece | undefined;
      if (next?.rise === rise) { n = 1; c = base; }
      const i = ax ? cx + dx * n + (dx > 0 ? 1 : 0) : cx, j = ax ? cz : cz + dz * n + (dz > 0 ? 1 : 0);
      if (pitch < 0.75) tries.push([i, c, j]);
      if (pitch > 0.35) tries.push([i, c + 1, j], [i, c + 2, j]);
    }
    for (const [i, c, j] of tries) { const b = this.fits(kind, i, c, j, oy, ax, rise); if (b) return b; }
    return null;
  }
  /** One place on the grid: the piece that would stand there, or null if it is taken or nothing would hold it up. */
  private fits(kind: PieceKind, gx: number, cy: number, gz: number, oy: number, ax: boolean, face: Rise): ReturnType<World['plan']> {
    const y = oy + cy * STOREY, side = kind === 'wall' ? (ax ? 'x' : 'z') : '', rise: Rise = kind === 'ramp' ? face : 0, slot = `${gx},${cy},${gz},${kind === 'cap' ? 'floor' : kind}${side},${Math.round(oy * 100)}`;
    if (this.pieces.has(slot)) return null;
    const [x0, y0, z0, x1, y1, z1]: [number, number, number, number, number, number] = kind === 'wall' ? (ax ? [gx * CELL - 0.1, y, gz * CELL, gx * CELL + 0.1, y + STOREY, (gz + 1) * CELL] : [gx * CELL, y, gz * CELL - 0.1, (gx + 1) * CELL, y + STOREY, gz * CELL + 0.1]) : kind === 'ramp' ? [gx * CELL, y, gz * CELL, (gx + 1) * CELL, y + STOREY, (gz + 1) * CELL] : [gx * CELL, y - 0.18, gz * CELL, (gx + 1) * CELL, y, (gz + 1) * CELL];
    let low = Infinity;
    for (const px of [x0, (x0 + x1) / 2, x1]) for (const pz of [z0, (z0 + z1) / 2, z1]) low = Math.min(low, y0 - ground(px, pz));
    const body = { x0, y0, z0, x1, y1, z1, rise, kind: 'wall' as const, piece: kind, cx: gx, cy, cz: gz, oy, grounded: low < 0.6, slot };
    if (!body.grounded && !this.touching(body).length && !this.onIsland(body)) return null;
    return body;
  }
  /** Resting on or against part of the island (a roof, a wall). */
  private onIsland(b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }): boolean {
    let yes = false;
    this.each(b, (k) => {
      for (const s of this.cells.get(k) ?? []) if (!(s as Piece).slot && s.kind !== 'tree' && s.x0 < b.x1 + 0.1 && s.x1 > b.x0 - 0.1 && s.z0 < b.z1 + 0.1 && s.z1 > b.z0 - 0.1 && s.y0 < b.y1 + 0.1 && s.y1 > b.y0 - 0.3) yes = true;
    });
    return yes;
  }
  private touching(b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }): Piece[] {
    const out = new Set<Piece>();
    this.each({ x0: b.x0 - 0.2, z0: b.z0 - 0.2, x1: b.x1 + 0.2, z1: b.z1 + 0.2 }, (k) => {
      for (const s of this.cells.get(k) ?? []) {
        // Whatever has been sawn out of it, a piece still holds along its whole frame.
        const p = this.solids.get(s.id) as Piece;
        if (!p?.slot || p === (b as Piece)) continue;
        const ox = Math.min(b.x1, p.x1) - Math.max(b.x0, p.x0), oz = Math.min(b.z1, p.z1) - Math.max(b.z0, p.z0), oy = Math.min(b.y1, p.y1) - Math.max(b.y0, p.y0);
        // Edges count, corners don't.
        if (ox > -0.15 && oz > -0.15 && oy > -0.25 && Math.max(ox, oz) > 1) out.add(p);
      }
    });
    return [...out];
  }
  place(plan: NonNullable<ReturnType<World['plan']>>, owner: number, mat: MatId, id = this.nextId++): Piece {
    const p: Piece = { ...plan, id, owner, mat, hp: MATS[mat].start, max: MATS[mat].hp, tint: 0, surf: mat, inn: 0, cut: 0, doors: [], grounded: plan.grounded || this.onIsland(plan) };
    this.nextId = Math.max(this.nextId, id + 1);
    this.pieces.set(p.slot, p);
    this.insert(p);
    this.growing.add(p);
    return p;
  }
  /** A piece the server says exists. */
  adopt(p: Piece): void {
    if (this.solids.has(p.id)) return;
    this.pieces.set(p.slot, p);
    this.insert(p);
    if (p.hp < p.max) this.growing.add(p);
  }
  grow(dt: number): void {
    for (const p of this.growing) {
      p.hp = Math.min(p.max, p.hp + MATS[p.mat].grow * dt * 4);
      if (p.hp >= p.max) this.growing.delete(p);
    }
  }
  /** Damage something. Returns every id that is gone, including pieces left with nothing holding them up. */
  hurt(id: number, dmg: number): number[] {
    const s = this.solids.get(id);
    if (!s) return [];
    s.hp -= dmg;
    if (s.hp > 0) return [];
    const gone = [id];
    const around = (s as Piece).slot ? this.touching(s) : [...this.touching(s)].map((p) => ((p.grounded = this.rests(p, s)), p));
    this.remove(id);
    const safe = new Set<Piece>();
    for (const start of around) {
      if (safe.has(start) || !this.solids.has(start.id)) continue;
      const seen = new Set<Piece>([start]);
      const stack = [start];
      let held = false;
      while (stack.length) {
        const p = stack.pop()!;
        if (p.grounded || safe.has(p)) held = true;
        for (const n of this.touching(p)) if (!seen.has(n)) { seen.add(n); stack.push(n); }
      }
      if (held) for (const p of seen) safe.add(p);
      else for (const p of seen) { this.remove(p.id); gone.push(p.id); }
    }
    return gone;
  }
  private rests(p: Piece, without: Solid): boolean {
    const mx = (p.x0 + p.x1) / 2, mz = (p.z0 + p.z1) / 2;
    if (p.y0 - ground(mx, mz) < 0.6) return true;
    this.each(without, (k) => { const c = this.cells.get(k); const i = c?.indexOf(without) ?? -1; if (i >= 0) c!.splice(i, 1); });
    const yes = this.onIsland(p);
    this.each(without, (k) => this.cells.get(k)?.push(without));
    return yes;
  }
}

export function hitSolid(s: Solid, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
  let a = 0, b = max;
  const slab = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let p = (lo - o) / d, q = (hi - o) / d;
    if (p > q) [p, q] = [q, p];
    a = Math.max(a, p);
    b = Math.min(b, q);
    return a <= b;
  };
  if (!slab(ox, dx, s.x0, s.x1) || !slab(oz, dz, s.z0, s.z1) || !slab(oy, dy, s.y0, s.y1)) return Infinity;
  if (!s.rise) return a;
  // A ramp is a sheet: find where the ray crosses it inside the box. A hip folds along its diagonal, so each half is asked in turn.
  const f = (t: number) => oy + dy * t - rampY(s, ox + dx * t, oz + dz * t), fold = s.rise > 4, w = s.x1 - s.x0, d = s.z1 - s.z0, flip = s.rise === 6 || s.rise === 7;
  const cut = fold ? (flip ? 1 - (ox - s.x0) / w - (oz - s.z0) / d : (ox - s.x0) / w - (oz - s.z0) / d) : 0, per = fold ? (flip ? dx / w + dz / d : dz / d - dx / w) : 0, mid = fold && Math.abs(per) > 1e-9 ? cut / per : a;
  if (filled(s) && f(a) <= 0) return a;
  for (const [p, q] of mid > a && mid < b ? [[a, mid], [mid, b]] as const : [[a, b]] as const) { const fp = f(p), fq = f(q); if (fp * fq <= 0) return p + ((q - p) * Math.abs(fp)) / (Math.abs(fp) + Math.abs(fq) || 1); }
  return Infinity;
}
