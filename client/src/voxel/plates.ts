/**
 * Pressure plates, with Java Edition's rules. There is no redstone dust, so a plate's power goes
 * straight to the things it touches: the blocks beside it, and the blocks beside the block it sits on
 * (a plate strongly powers a solid block under it). Powered doors, trapdoors and fence gates open
 * (iron ones only open this way), TNT lights.
 *
 * - Stone (and polished-blackstone-like) plates: players and mobs. Wooden plates: any entity, dropped
 *   items and arrows too. Both give 15 and are re-checked every 20 ticks, so they stay down about a
 *   second after you step off.
 * - Light weighted (gold): one signal per entity, up to 15. Heavy weighted (iron): one per 10 entities.
 *   Re-checked every 10 ticks.
 *
 * A plate's meta is its signal, so pressed plates save and sync in realms like any block. Only the
 * dimension's authority runs this (it sees every player through `players`).
 */
import { B, defs, OPAQUE, SOLID } from './blocks';
import { Mob, type Entities } from './entities';
import type { Body } from './physics';

type Kind = 'mobs' | 'all' | 'light' | 'heavy';
const KIND = new Map<number, Kind>();
for (const d of defs) {
  if (!d.key.endsWith('_pressure_plate')) continue;
  KIND.set(d.id, d.key === 'light_weighted_pressure_plate' ? 'light' : d.key === 'heavy_weighted_pressure_plate' ? 'heavy' : d.key.startsWith('stone') ? 'mobs' : 'all');
}
export const isPlate = (id: number): boolean => KIND.has(id);
const INTERVAL: Record<Kind, number> = { mobs: 20, all: 20, light: 10, heavy: 10 };
const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

/** The signal a plate gives for what's on it. */
function signal(kind: Kind, n: { all: number; living: number }): number {
  if (kind === 'mobs') return n.living ? 15 : 0;
  if (kind === 'all') return n.all ? 15 : 0;
  if (kind === 'light') return Math.min(15, n.all);
  return n.all ? Math.min(15, Math.ceil(n.all / 10)) : 0;
}

export interface PlateCtx { ents: Entities; players: Body[]; tick: number }

export class Plates {
  /** Pressed plates and the tick of their next check. */
  private active = new Map<string, number>();
  /** Doors (bottom half), trapdoors, gates and TNT that were powered last tick. */
  private powered = new Set<string>();

  reset(): void { this.active.clear(); this.powered.clear(); }

  tick(c: PlateCtx): void {
    const h = c.ents.h, w = h.world;
    // What stands on which plate this tick.
    const on = new Map<string, { all: number; living: number }>();
    const touch = (b: Body, living: boolean): void => {
      const y = Math.floor(b.y + 1e-3);
      if (b.y - y > 0.25) return;
      const r = b.w / 2, x0 = Math.floor(b.x - r + 1 / 16), x1 = Math.floor(b.x + r - 1 / 16), z0 = Math.floor(b.z - r + 1 / 16), z1 = Math.floor(b.z + r - 1 / 16);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        if (!KIND.has(w.id(x, y, z))) continue;
        const k = `${x},${y},${z}`, n = on.get(k) ?? { all: 0, living: 0 };
        n.all++; if (living) n.living++; on.set(k, n);
      }
    };
    for (const b of c.players) touch(b, true);
    for (const e of c.ents.list) if (!e.dead && !e.puppet) touch(e.body, e instanceof Mob && e.kind !== 'boat');

    // Newly stepped-on plates go down at once; pressed ones are re-checked on their interval.
    for (const [k, n] of on) {
      if (this.active.has(k)) continue;
      const [x, y, z] = k.split(',').map(Number), v = w.get(x, y, z), kind = KIND.get(v >> 4)!, s = signal(kind, n);
      if (!s) continue;
      w.set(x, y, z, (v & ~15) | s); this.active.set(k, c.tick + INTERVAL[kind]);
      h.sound.play('click', x + 0.5, y, z + 0.5, 0.3, kind === 'all' ? 0.8 : 0.6);
    }
    for (const [k, due] of this.active) {
      const [x, y, z] = k.split(',').map(Number), v = w.get(x, y, z), kind = KIND.get(v >> 4);
      if (!kind) { this.active.delete(k); continue; }
      if (c.tick < due) continue;
      const s = signal(kind, on.get(k) ?? { all: 0, living: 0 });
      if (s !== (v & 15)) w.set(x, y, z, (v & ~15) | s);
      if (!s) { this.active.delete(k); h.sound.play('click', x + 0.5, y, z + 0.5, 0.3, kind === 'all' ? 0.7 : 0.5); }
      else this.active.set(k, c.tick + INTERVAL[kind]);
    }
    // Plates left pressed (a loaded save, a new authority) are picked up and checked soon.
    if (c.tick % 40 === 0) for (const p of c.players) {
      const px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
      for (let x = px - 12; x <= px + 12; x++) for (let z = pz - 12; z <= pz + 12; z++) {
        if (!w.ready(x, z)) continue;
        for (let y = py - 8; y <= py + 8; y++) { const v = w.get(x, y, z); if (v & 15 && KIND.has(v >> 4) && !this.active.has(`${x},${y},${z}`)) this.active.set(`${x},${y},${z}`, c.tick + 1); }
      }
    }
    if (this.active.size || this.powered.size) this.power(c);
  }

  /** Work out what the pressed plates power, and switch whatever changed. */
  private power(c: PlateCtx): void {
    const h = c.ents.h, w = h.world, now = new Set<string>();
    const reach = (x: number, y: number, z: number): void => {
      const v = w.get(x, y, z), d = defs[v >> 4];
      if (d.door) { now.add(`${x},${v & 8 ? y - 1 : y},${z}`); return; }
      if (v >> 4 === B.tnt || d.key.endsWith('_trapdoor') || d.key.endsWith('_fence_gate')) now.add(`${x},${y},${z}`);
    };
    for (const k of this.active.keys()) {
      const [x, y, z] = k.split(',').map(Number);
      if (!(w.get(x, y, z) & 15)) continue;
      for (const [dx, dy, dz] of N6) reach(x + dx, y + dy, z + dz);
      // The block underneath carries the power on to its own neighbours if it's a solid full block.
      const under = w.id(x, y - 1, z);
      if (OPAQUE[under] && SOLID[under]) for (const [dx, dy, dz] of N6) if (dy !== 1) reach(x + dx, y - 1 + dy, z + dz);
    }
    for (const k of now) if (!this.powered.has(k)) this.switch(h, k, true);
    for (const k of this.powered) if (!now.has(k)) this.switch(h, k, false);
    this.powered = now;
  }

  private switch(h: Entities['h'], k: string, on: boolean): void {
    const [x, y, z] = k.split(',').map(Number), w = h.world, v = w.get(x, y, z), id = v >> 4, d = defs[id];
    if (id === B.tnt) { if (on) { w.set(x, y, z, 0); h.sim.hooks.primeTnt(x, y, z, 80); h.sound.play('ignite', x + 0.5, y + 0.5, z + 0.5); } return; }
    if (d.door) {
      if (!!(v & 4) === on) return;
      for (const yy of [y, y + 1]) { const o = w.get(x, yy, z); if (o >> 4 === id) w.set(x, yy, z, on ? o | 4 : o & ~4); }
      h.sound.play('door', x + 0.5, y + 1, z + 0.5, 1, (on ? 1.1 : 0.9) * (d.key.startsWith('iron') ? 0.8 : 1));
      return;
    }
    if (d.key.endsWith('_trapdoor') || d.key.endsWith('_fence_gate')) {
      if (!!(v & 4) === on) return;
      w.set(x, y, z, on ? v | 4 : v & ~4); h.sound.play('door', x + 0.5, y + 0.5, z + 0.5, 0.8, d.key.startsWith('iron') ? 0.8 : 1);
    }
  }
}
