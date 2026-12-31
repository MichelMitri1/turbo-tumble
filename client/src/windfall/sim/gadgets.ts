/** Contraptions people set down, and the vents the island was born with. Three-free. */
import { CELL, GADGETS, type GadgetId } from './config';
import { DISTRICTS, ground, HAMLETS } from './island';
import type { Solid } from './island';
import type { Piece, World } from './world';

export interface Gadget {
  id: number;
  kind: GadgetId;
  /** Who set it down; -1 is the island itself. */
  owner: number;
  x: number; y: number; z: number; yaw: number;
  /** Which way it faces when it hangs on a wall; both 0 on the flat. */
  nx: number; nz: number;
  /** The built piece it sits on, or -1. */
  on: number;
  hp: number;
  /** When it is next ready, when the thorns come out (0 if not sprung), and how many goes or seconds are left. */
  ready: number; snap: number; left: number;
}
/** Numbers of the island's own vents. */
export const VENT = 900000;
const HALF_W = 0.95;

/** Where a gadget would go for someone at (x, y, z) looking along (yaw, pitch): on the wall they face, or flat on whatever is ahead. */
export function gadgetSpot(w: World, kind: GadgetId, o: readonly [number, number, number], d: readonly [number, number, number], feet: number, yaw: number): Omit<Gadget, 'id' | 'owner' | 'hp' | 'ready' | 'snap' | 'left'> | null {
  const flat = Math.hypot(d[0], d[2]) || 1, h = w.ray(o[0], o[1], o[2], d[0], d[1], d[2], 6.5, true), reach = Math.min(h.t, Math.max(3.1, 1.2 / Math.max(0.05, flat)));
  let x = o[0] + d[0] * Math.min(h.t, 6.5), z = o[2] + d[2] * Math.min(h.t, 6.5), hy = o[1] + d[1] * Math.min(h.t, 6.5);
  const wall = h.solid as Piece | null;
  if (kind === 0 && h.t < 6.5 && wall?.slot && wall.piece === 'wall' && !wall.cut) {
    const along = wall.x1 - wall.x0 < 1, side = along ? (o[0] > (wall.x0 + wall.x1) / 2 ? 1 : -1) : o[2] > (wall.z0 + wall.z1) / 2 ? 1 : -1;
    const at = { x: along ? (side > 0 ? wall.x1 : wall.x0) : (wall.x0 + wall.x1) / 2, y: wall.y0 + 1.25, z: along ? (wall.z0 + wall.z1) / 2 : side > 0 ? wall.z1 : wall.z0 };
    for (const g of w.gadgets.values()) if (Math.hypot(g.x - at.x, g.y - at.y, g.z - at.z) < 1) return null;
    return { kind, ...at, yaw: Math.atan2(-(along ? side : 0), -(along ? 0 : side)), nx: along ? side : 0, nz: along ? 0 : side, on: wall.id };
  }
  if (h.t >= 6.5 || Math.abs(hy - feet) > 2.6) { x = o[0] + (d[0] / flat) * reach; z = o[2] + (d[2] / flat) * reach; hy = feet; }
  // Struck something upright: stand it on the floor in front.
  if (h.t < 6.5 && w.support(x, z, hy + 0.05) < hy - 0.4) { x -= (d[0] / flat) * HALF_W; z -= (d[2] / flat) * HALF_W; hy = feet; }
  const s = w.footing(x, z, Math.max(hy, feet) + 0.4) as Piece | null;
  let on = -1;
  if (s?.slot) { if (s.rise || s.cut) return null; on = s.id; x = (s.cx + 0.5) * CELL; z = (s.cz + 0.5) * CELL; }
  const y = w.support(x, z, Math.max(hy, feet) + 0.4);
  if (Math.abs(y - feet) > 2.4 || Math.hypot(x - o[0], z - o[2]) > 6.6 || w.blocker(x, z, y + 0.05)) return null;
  for (const [a, b] of [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]] as const) if (Math.abs(w.support(x + a, z + b, y + 0.3) - y) > 0.42) return null;
  for (const g of w.gadgets.values()) if (Math.abs(g.y - y) < 1.5 && Math.hypot(g.x - x, g.z - z) < 1.9) return null;
  return { kind, x, y, z, yaw: on >= 0 ? Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2) : yaw, nx: 0, nz: 0, on };
}
/** Is someone standing where it would get them? */
export function within(g: Gadget, x: number, y: number, z: number): boolean {
  if (!g.nx && !g.nz) return Math.abs(x - g.x) < HALF_W + 0.1 && Math.abs(z - g.z) < HALF_W + 0.1 && y - g.y > -0.4 && y - g.y < 0.5;
  const out = (x - g.x) * g.nx + (z - g.z) * g.nz, side = Math.abs((x - g.x) * g.nz - (z - g.z) * g.nx);
  return out > 0 && out < 1.5 && side < 1.15 && y > g.y - 1.9 && y < g.y + 0.8;
}
/** Nearest gadget along a ray, as a flat box or a box on a wall. */
export function gadgetRay(w: World, o: readonly [number, number, number], d: readonly [number, number, number], max: number): { g: Gadget; t: number } | null {
  let best: { g: Gadget; t: number } | null = null;
  for (const g of w.gadgets.values()) {
    if (g.owner < 0 || Math.abs(g.x - o[0]) > max + 1 || Math.abs(g.z - o[2]) > max + 1) continue;
    const up = !g.nx && !g.nz, hx = g.nx ? 0.14 : 0.85, hz = g.nz ? 0.14 : 0.85, y0 = up ? g.y : g.y - 0.85, y1 = up ? g.y + (g.kind === 3 ? 0.75 : 0.22) : g.y + 0.85;
    let a = 0, b = best?.t ?? max;
    for (const [p, q, lo, hi] of [[o[0], d[0], g.x - hx, g.x + hx], [o[1], d[1], y0, y1], [o[2], d[2], g.z - hz, g.z + hz]] as const) {
      if (Math.abs(q) < 1e-9) { if (p < lo || p > hi) b = -1; continue; }
      const m = (lo - p) / q, n = (hi - p) / q;
      a = Math.max(a, Math.min(m, n)); b = Math.min(b, Math.max(m, n));
    }
    if (a <= b) best = { g, t: a };
  }
  return best;
}
let spots: Array<[number, number, number]> | null = null;
/** The island breathes: a stone vent near every town, always open. The same on every page, since they come from the island alone. */
export function vents(w: World): Gadget[] {
  spots ??= [...DISTRICTS.map((d) => ({ x: d.x, z: d.z, r: d.r })), ...HAMLETS.map((h) => ({ x: h.x, z: h.z, r: 30 }))].flatMap(({ x: cx, z: cz, r }) => {
    // Just outside the last houses, on open level ground.
    for (let i = 0; i < 260; i++) {
      const a = i * 2.39996 + cx * 0.01, q = r * (0.78 + 0.0016 * i), x = cx + Math.cos(a) * q, z = cz + Math.sin(a) * q, y = ground(x, z);
      if (y < 1.6 || Math.abs(w.support(x, z, y + 8) - y) > 0.05 || w.blocker(x, z, y)) continue;
      let clear = true;
      for (let k = 0; k < 8 && clear; k++) { const b = (k * Math.PI) / 4, ex = x + Math.cos(b) * 2.3, ez = z + Math.sin(b) * 2.3; clear = Math.abs(ground(ex, ez) - y) < 0.45 && !w.blocker(ex, ez, ground(ex, ez)); }
      // Nothing overhead, or it would only knock people on the head.
      if (clear && w.ray(x, y + 1, z, 0, 1, 0, 40, false).t >= 40) return [[x, y, z] as [number, number, number]];
    }
    return [];
  });
  return spots.map(([x, y, z], i) => ({ id: VENT + i, kind: 1, owner: -1, x, y, z, yaw: 0, nx: 0, nz: 0, on: -1, hp: 1e9, ready: 0, snap: 0, left: 1e9 }));
}
export const gadgetName = (k: number) => GADGETS[k]!.name;
export type { Solid };
