/** Stands a building on the island: turns and mirrors its draft, settles its colours, lays its footings and steps. Three-free. */
import { DYE, draft, type Draft, type Slab } from './draft';
import type { Decor, Rise, Shell, Solid, Spot, Style } from './island';
import { PLANS, SKINS, type PlanName, type Skin, type SkinName } from './plans';
import { PROPS, propIndex, type PropName } from './props';

/** `door`: which side the front door is on: 0 −z, 1 +z, 2 −x, 3 +x. */
export interface Home { x: number; z: number; w: number; d: number; door: number; base: number; style: Style; plan: PlanName; /** Every way in from outside: where, and on which side. */ gates: Array<[number, number, number]>;
  /** How the plan was laid on the ground: its drawing, quarter turns, and 1 or −1 if mirrored. */
  draft: Draft; turn: number; m: number }
/** A lamp and the room it lights, hung on solid `on`. */
export interface Lamp { x: number; y: number; z: number; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; k: number; on: number }
/** `lift`: stands on a deck at this height; `floor`: its ground floor is at this height, on footings of its own. */
export interface Lot { skin?: SkinName; lift?: number; floor?: number; ruin?: boolean; mirror?: boolean; v?: number; tint?: number }
export interface Site { r: () => number; solids: Solid[]; decor: Decor[]; spots: Spot[]; shells: Shell[]; lamps: Lamp[]; ground: (x: number, z: number) => number }

/** Turned 0 a building faces +z, 1 +x, 2 −z, 3 −x. */
export const lotSize = (p: PlanName, turn: number): [number, number] => { const f = PLANS[p].f[0]!.split('/'), w = f[0]!.length * 2, d = f.length * 2; return turn % 2 ? [d, w] : [w, d]; };
/** Models that run along +x from their origin, not across it. */
const RUN = new Set(['stairs', 'stairs_i', 'barge', 'tiebeam']);
const RISES: Array<[number, number]> = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

export function stand(s: Site, name: PlanName, x: number, z: number, turn: number, style: Style, lot: Lot = {}): Home {
  const plan = PLANS[name] as (typeof PLANS)[PlanName] & { skin: SkinName[] }, { r } = s, skins: readonly SkinName[] = plan.skin, skinName = lot.skin ?? skins[Math.floor(r() * skins.length)]!, skin: Skin = SKINS[skinName];
  const d = draft(name, skinName, lot.v ?? Math.floor(r() * 4), lot.ruin), m = lot.mirror ?? r() < 0.5 ? -1 : 1, any = (l: number[]) => l[Math.floor(r() * l.length)]!;
  const dye = [0, lot.tint ?? any(skin.tints), skin.low ? any(skin.low[1]) : 0, any(skin.tiles), any(skin.trims), any(skin.accents)], shade = (t: number) => (t < 0 ? dye[-t]! : t);
  const at = (u: number, v: number): [number, number] => { u *= m; return turn === 0 ? [x + u, z + v] : turn === 1 ? [x + v, z - u] : turn === 2 ? [x - u, z - v] : [x - v, z + u]; };
  const way = (u: number, v: number): [number, number] => { const [a, b] = at(u, v); return [Math.round(a - x), Math.round(b - z)]; };
  // Stand clear of the highest ground it covers.
  let low = 1e9, high = -1e9;
  for (const [u0, v0, u1, v1] of d.feet) for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const [a, b] = at(u0 + ((u1 - u0) * i) / 4, v0 + ((v1 - v0) * j) / 4), y = s.ground(a, b); low = Math.min(low, y); high = Math.max(high, y); }
  const Y = lot.lift ?? lot.floor ?? high + 0.14, snowy = Y > 56, first = s.solids.length;
  const box = (b: Slab): { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number; rise: Rise; ax: 0 | 1 | 2 | 3; fa: number; fb: number; tint: number; surf: number } => {
    const [ax, az] = at(b.u0, b.v0), [bx, bz] = at(b.u1, b.v1), rise = b.rise ? (() => { const [p, q] = way(...RISES[b.rise]!); return RISES.findIndex(([c, e]) => c === p && e === q) as Rise; })() : 0;
    let thin = b.thin, fa = b.fa, fb = b.fb;
    if (thin === 1 || thin === 3) { const [p, q] = way(thin === 1 ? 1 : 0, thin === 3 ? 1 : 0); thin = p ? 1 : 3; if (p + q < 0) [fa, fb] = [fb, fa]; }
    const roof = snowy && b.tint === DYE.roof;
    return { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz), y0: b.y0 + Y, y1: b.y1 + Y, rise, ax: thin as 0 | 1 | 2 | 3, fa, fb, tint: roof ? 0xe9eef4 : shade(b.tint), surf: roof ? 12 : b.surf };
  };
  const push = (o: Partial<Solid> & Pick<Solid, 'x0' | 'y0' | 'z0' | 'x1' | 'y1' | 'z1' | 'kind' | 'mat' | 'hp'>): number => s.solids.push({ id: s.solids.length, rise: 0, tint: 0xb8ac98, surf: 5, inn: 0, max: o.hp, ...o }) - 1;
  for (const b of d.slabs) push({ ...box(b), kind: b.k, mat: b.mat, hp: b.hp, ...(b.fa || b.fb ? { fy: b.fy < -50 ? b.fy : b.fy + Y } : {}) });
  for (const h of d.shells) s.shells.push({ ...box(h), foot: h.k === 'wall' && h.y0 < 0 });
  if (lot.lift === undefined) for (const [u0, v0, u1, v1] of d.feet) { const [ax, az] = at(u0, v0), [bx, bz] = at(u1, v1); push({ kind: 'slab', x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz), y0: low - 0.8, y1: Y - 0.06, mat: 1, hp: 900, surf: skin.family === 'smart' ? 5 : 14 }); }
  // Stone steps wherever a door stands above the ground outside it.
  if (lot.lift === undefined) for (const [u, v, f, h] of d.steps) {
    const [ou, ov] = [[0, 1], [1, 0], [0, -1], [-1, 0]][f]! as [number, number], [gx, gz] = at(u + ou * 0.9, v + ov * 0.9), drop = Y - s.ground(gx, gz), n = Math.min(14, Math.ceil((drop - 0.12) / 0.2)), w = Math.min(h, 1.2) + 0.35;
    for (let k = 0; k < n; k++) { const top = Y - 0.02 - k * 0.2, a = at(u + ou * (0.1 + k * 0.3) - Math.abs(ov) * w, v + ov * (0.1 + k * 0.3) - Math.abs(ou) * w), b = at(u + ou * (0.44 + k * 0.3 + (k ? 0 : 0.2)) + Math.abs(ov) * w, v + ov * (0.44 + k * 0.3 + (k ? 0 : 0.2)) + Math.abs(ou) * w); push({ kind: 'slab', x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]), y0: Math.min(top - 0.24, low - 0.3), y1: top, mat: 1, hp: 400, tint: 0xc4b89f }); }
  }
  for (const h of d.hung) {
    const [a, b] = at(h.u, h.v), run = RUN.has(h.k) || h.tilt !== undefined, rot = (m < 0 ? (run ? Math.PI : 0) - h.rot : h.rot) + (turn * Math.PI) / 2, snow = snowy && h.tint === DYE.roof;
    s.decor.push({ k: h.k, x: a, y: h.y + Y, z: b, rot, s: h.s, on: first + h.on, ...(h.tint === undefined ? {} : { tint: snow ? 0xe9eef4 : shade(h.tint) }), ...(h.tilt === undefined ? {} : { tilt: h.tilt }), ...(h.sy === undefined ? {} : { sy: h.sy }), ...(h.in ? { in: true } : {}) });
  }
  for (const t of d.things) {
    const i = propIndex(t.n), [, a, b, h, mat] = PROPS[i]!, q = ((((m < 0 ? 4 - t.q : t.q) + turn) % 4) + 4) % 4, w = q % 2 ? b : a, e = q % 2 ? a : b, [px, pz] = at(t.u, t.v);
    push({ kind: 'prop', x0: px - w, x1: px + w, z0: pz - e, z1: pz + e, y0: Y + t.y - 0.05, y1: Y + t.y + h, mat, hp: h > 1.4 ? 110 : 70, tint: i, surf: 0, inn: q, room: true, ...(t.tint === undefined ? {} : { dye: t.tint }) });
  }
  for (const [n, u, v, q] of (plan as { by?: Array<[PropName, number, number, number]> }).by ?? []) if (lot.lift === undefined) { const i = propIndex(n), [, a, b, h, mat] = PROPS[i]!, t = (((m < 0 ? 4 - q : q) + turn) % 4 + 4) % 4, w = t % 2 ? b : a, e = t % 2 ? a : b, [px, pz] = at(u, v), y = s.ground(px, pz); push({ kind: 'prop', x0: px - w, x1: px + w, z0: pz - e, z1: pz + e, y0: y - 0.05, y1: y + h, mat, hp: 110, tint: i, surf: 0, inn: t }); }
  for (const [u, y, v] of d.spots) { const [a, b] = at(u, v); s.spots.push({ x: a, y: Y + y, z: b, chest: r() < 0.27 }); }
  for (const l of d.lamps) { const [a, b] = at(l[0]!, l[2]!), [x0, z0] = at(l[3]!, l[5]!), [x1, z1] = at(l[6]!, l[8]!); s.lamps.push({ x: a, y: l[1]! + Y, z: b, x0: Math.min(x0, x1) - 0.02, x1: Math.max(x0, x1) + 0.02, z0: Math.min(z0, z1) - 0.02, z1: Math.max(z0, z1) + 0.02, y0: l[4]! + Y, y1: l[7]! + Y, k: l[9]!, on: first }); }
  const [w, e] = lotSize(name, turn), f = d.doors.find((o) => o[2] === 0) ?? d.doors[0], [dx, dz] = f ? way(...([[0, 1], [1, 0], [0, -1], [-1, 0]][f[2]] as [number, number])) : [0, 1];
  return { x, z, w, d: e, door: dz < 0 ? 0 : dz > 0 ? 1 : dx < 0 ? 2 : 3, base: Y - 0.1, style, plan: name, draft: d, turn, m, gates: d.steps.map(([u, v, q]) => { const [gx, gz] = at(u, v), [p, o] = way(...([[0, 1], [1, 0], [0, -1], [-1, 0]][q] as [number, number])); return [gx, gz, o < 0 ? 0 : o > 0 ? 1 : p < 0 ? 2 : 3]; }) };
}
