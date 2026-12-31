/** What people built between the towns: the Short Line and its stations, ropeways, the old aqueduct, telegraph lines, field walls, gardens and hamlets. Three-free. */
import { acres, CRAGS, DISTRICTS, ground, HAMLETS, ISLETS, inland, RAILS, railProfile, RIVER, roadDist, ROADS, SEA, TARN, zoneAt, type Life, type PropName, type Rope, type Solid, type Spot, type Style } from './island';

import { lotSize, type Home, type Lot } from './place';
import type { PlanName, SkinName } from './plans';
import { bandstand } from './towns';
export type { Home };
export interface Builder {
  r: () => number;
  add(kind: Solid['kind'], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: 0 | 1 | 2, hp: number, tint: number, rise?: Solid['rise'], surf?: number, inn?: number): number;
  trim(k: string, x: number, y: number, z: number, rot: number, on: number, sx?: number, tint?: number): void;
  prop(name: PropName, x: number, z: number, quarter?: number, y?: number): number;
  /** Stands a building: turned 0 it faces +z, 1 +x, 2 −z, 3 −x. */
  house(plan: PlanName, x: number, z: number, turn: number, style: Style, lot?: Lot): Home;
  /** Half the width and depth of something, and whether there is such a thing. */
  size(name: PropName): readonly [number, number];
  known(name: string): boolean;
  bunting: Array<[number, number, number, number, number, number]>;
  use(x: number, z: number, w: number, d: number): void;
  free(x: number, z: number, w: number, d: number, gap: number): boolean;
  spots: Spot[]; wires: Array<[number, number, number, number, number, number, number, number]>; ropes: Rope[]; life: Life[]; homes: Home[];
}

/** Stops on the Short Line: the middle of a straight platform, which way it runs, and which side the building is. */
export const STATIONS = [
  { name: 'Marrow Halt', x: -410, z: 470, alongX: true, side: 1, line: 0 },
  { name: 'Highrow South', x: 131, z: 58, alongX: true, side: 1, line: 0 },
  { name: 'Quarrel Sidings', x: 560, z: -335, alongX: false, side: -1, line: 0 },
  { name: 'Cinder Terminus', x: 500, z: -612, alongX: false, side: 1, line: 0 },
  { name: 'Ropewalk Quay', x: 618, z: 215, alongX: true, side: -1, line: 1 },
] as const;
/** Kept clear before the towns are laid out. */
export function reserve(b: Builder): void { for (const s of STATIONS) { const o = s.side * 7; b.use(s.x + (s.alongX ? 0 : o), s.z + (s.alongX ? o : 0), s.alongX ? 46 : 22, s.alongX ? 22 : 46); } }

function station(b: Builder, s: (typeof STATIONS)[number], y: number): void {
  const at = (u: number, v: number): [number, number] => (s.alongX ? [s.x + u, s.z + v * s.side] : [s.x + v * s.side, s.z + u]), q = s.alongX ? 0 : 1, face = s.alongX ? (s.side > 0 ? 0 : 2) : s.side > 0 ? 1 : 3;
  const deck = (u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, tint: number, surf: number, mat: 0 | 1 | 2 = 1) => { const [a, c] = at(u0, v0), [d, e] = at(u1, v1); return b.add('slab', Math.min(a, d), y0, Math.min(c, e), Math.max(a, d), y1, Math.max(c, e), mat, 900, tint, 0, surf); };
  const top = y + 1.05;
  deck(-15, 1.75, 15, 6.2, y - 1.2, top, 0xb8ae98, 5);
  deck(-15, 1.65, 15, 2.05, top, top + 0.05, 0xe8d8b4, 3);
  // Steps up at both ends.
  for (const e of [-1, 1]) { const [a, c] = at(e * 15, 2.2), [d, f] = at(e * 18.4, 5.6); b.add('stair', Math.min(a, d), y - 0.5, Math.min(c, f), Math.max(a, d), top, Math.max(c, f), 1, 500, 0xb8ae98, s.alongX ? (e > 0 ? 2 : 1) : e > 0 ? 4 : 3, 5); }
  // The booking hall looks out over the platform.
  const LOOK: Record<string, [PlanName, SkinName]> = { 'Marrow Halt': ['toll', 'cottage'], 'Highrow South': ['worksoffice', 'town'], 'Quarrel Sidings': ['dairy', 'cottage'], 'Cinder Terminus': ['worksoffice', 'mill'], 'Ropewalk Quay': ['toll', 'timbered'] }, [plan, skin] = LOOK[s.name]!, [hx, hz] = at(-7.4, 6.35 + lotSize(plan, 0)[1] / 2);
  b.house(plan, hx, hz, s.alongX ? (s.side > 0 ? 2 : 0) : s.side > 0 ? 3 : 1, 'village', { skin, floor: top + 0.03 });
  const [cx, cz] = at(5.5, 4.6), cw = s.alongX ? [4.1, 1.9] : [1.9, 4.1];
  b.trim('shelter', cx, top, cz, (q * Math.PI) / 2 + (s.side > 0 ? 0 : Math.PI), b.add('awning', cx - cw[0]!, top + 2.9, cz - cw[1]!, cx + cw[0]!, top + 3.2, cz + cw[1]!, 2, 300, 0x2f7f86));
  const put = (n: PropName, u: number, v: number, quarter = q, h: number | null = top) => { const [x, z] = at(u, v); b.prop(n, x, z, quarter, h ?? ground(x, z)); };
  put('bench', 11.6, 5.7); put('bench', -11, 5.7); put('clock', 0, 4, q); put('streetlamp', -13.6, 5.2); put('streetlamp', 13.6, 5.2); put('streetlamp', -4, 5.4); put('pile', -2.4, 5.4); put('barrels', 9.3, 5.6);
  put('signal', 19.5, 1.9, face, null); put('signal', -19.5, 1.9, (face + 2) % 4, null); put('watertower', 17.6, 9.8, 0, null); put('postbox', -14.6, 9.4, face, null); put('pile', 4.6, 9.6, q, null); put('pile', 9.4, 12.2, q + 1, null); put('trike', 1.5, 12.4, q, null);
  for (const [u, v, chest] of [[3.4, 3.4, true], [-9, 3.2, false], [8, 9, true]] as const) { const [x, z] = at(u, v); b.spots.push({ x, y: v < 6 ? top : ground(x, z), z, chest }); }
  // A siding on the other side, with something always standing on it.
  const cars: Array<[PropName, number]> = [['wagon', -11.4], ['wagon', -4.6], ['coach', 3.6], ...(s.name === 'Cinder Terminus' ? [['engine', 12.2] as [PropName, number]] : [])];
  for (const [n, u] of cars) { const [x, z] = at(u, -4.4), g = Math.max(ground(x, z), y - 0.1); b.prop(n, x, z, s.alongX ? 1 : 0, g + 0.3); if (n === 'wagon' && b.r() < 0.6) b.spots.push({ x, y: g + 1.35, z, chest: b.r() < 0.4 }); }
  for (const e of [-1, 1]) put('buffers', e * 17.4, -4.4, s.alongX ? 1 : 0, null);
  const [sx, sz] = at(0, -4.4); b.use(sx, sz, s.alongX ? 38 : 4, s.alongX ? 4 : 38);
}

/** The deck that carries the line over the river, on braced timber legs. */
function trestles(b: Builder): void {
  RAILS.forEach((line, li) => {
    const y = railProfile(li);
    for (let k = 1; k < line.length; k++) {
      const [ax, az] = line[k - 1] as [number, number], [bx, bz] = line[k] as [number, number], mx = (ax + bx) / 2, mz = (az + bz) / 2, h = (y[k - 1]! + y[k]!) / 2;
      if (Math.min(ground(ax, az), ground(bx, bz), ground(mx, mz)) > h - 0.5 || Math.abs(ax - bx) > 0.6) continue;
      const z0 = Math.min(az, bz), z1 = Math.max(az, bz) + 0.05;
      b.add('slab', mx - 1.9, h - 0.34, z0, mx + 1.9, h + 0.02, z1, 0, 900, 0x8c6b45, 0, 0);
      for (const s of [-1.9, 1.75]) b.add('fence', mx + s, h + 0.02, z0, mx + s + 0.15, h + 0.85, z1, 0, 160, 0x7a5a40, 0, 0);
      const floor = Math.min(ground(mx, z0), SEA) - 2;
      for (const s of [-1.75, 1.45]) b.add('fence', mx + s, floor, z0, mx + s + 0.3, h - 0.34, z0 + 0.3, 0, 400, 0x6b5138, 0, 0);
      for (const f of [0.35, 0.7]) b.add('fence', mx - 2.1, h - 0.34 - (h - 0.4) * f, z0 + 0.06, mx + 2.1, h - 0.14 - (h - 0.4) * f, z0 + 0.24, 0, 200, 0x6b5138, 0, 0);
    }
  });
}

/** A cable from one place to another on lattice towers, with something always riding it. */
function ropeway(b: Builder, kind: Rope['kind'], ax: number, az: number, bx: number, bz: number): void {
  const UP = 15.3, len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, rot = Math.atan2(dx, dz);
  const clear = (t: number) => { const x = ax + dx * t, z = az + dz * t; return roadDist(x, z) > 5 && b.free(x, z, 3.4, 3.4, 0.5) && ground(x, z) > 1.5; };
  const settle = (t: number) => { for (let k = 0; k < 16; k++) { const v = t + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 1.6; if (clear(v)) return v; } return t; };
  const stops = [0, len], top = (t: number) => ground(ax + dx * t, az + dz * t) + UP, SAG = 0.00062;
  const span = (t0: number, t1: number, deep: number): void => {
    const y0 = top(t0), y1 = top(t1), L = t1 - t0;
    let worst = 0, where = (t0 + t1) / 2;
    for (let k = 1; k < 12; k++) { const u = k / 12, t = t0 + L * u, y = y0 + (y1 - y0) * u - SAG * L * L * 4 * u * (1 - u), low = ground(ax + dx * t, az + dz * t) + 6.4 - y; if (low > worst) { worst = low; where = t; } }
    if ((L > 62 || worst > 0) && deep < 6 && L > 18) { const m = settle(L > 62 && !worst ? (t0 + t1) / 2 : where); if (m > t0 + 6 && m < t1 - 6) { stops.push(m); span(t0, m, deep + 1); span(m, t1, deep + 1); } }
  };
  span(0, len, 0);
  stops.sort((p, q) => p - q);
  const pts: Rope['pts'] = [];
  for (const t of stops) {
    const x = ax + dx * t, z = az + dz * t, y = ground(x, z), id = b.add('awning', x - 1.3, y - 0.5, z - 1.3, x + 1.3, y + 16, z + 1.3, 0, 900, 0);
    b.trim('pylon', x, y, z, rot, id);
    b.use(x, z, 4, 4);
    pts.push([x, y + UP, z, id]);
  }
  b.ropes.push({ kind, pts });
  for (const [x, z, s] of [[ax, az, -1], [bx, bz, 1]] as const) { const px = x + dx * 7 * s, pz = z + dz * 7 * s; if (b.free(px, pz, 4, 4, 0)) { b.prop('pile', px, pz, 0); b.prop('winch', x + dz * 4 + dx * 2 * s, z - dx * 4 + dz * 2 * s, 0); b.spots.push({ x: px + 2.2, y: ground(px + 2.2, pz + 1.4), z: pz + 1.4, chest: true }); } }
}

/** The Long Drink: a stone aqueduct from the Tarn towards Highrow. Two of its arches fell years ago. */
function aqueduct(b: Builder): void {
  const Z = -124, X0 = -236, N = 22, W = 1.35;
  let hi = 0;
  for (let k = 0; k <= N; k++) hi = Math.max(hi, ground(X0 + k * 8, Z));
  const top = hi + 7.6, gone = (k: number) => k === 9 || k === 10;
  for (let k = 0; k <= N; k++) {
    const x = X0 + k * 8, y = Math.min(ground(x - 1, Z - 1), ground(x + 1, Z + 1)) - 1.5, stub = gone(k) && gone(k - 1) ? 3 : gone(k) || gone(k - 1) ? 1 : 0;
    const head = stub === 3 ? ground(x, Z) + 2.4 : top - 4.2;
    if (roadDist(x, Z) > 3.4 || head - ground(x, Z) < 3) b.add('wall', x - 0.8, y, Z - W, x + 0.8, head, Z + W, 1, 900, 0xc2b8a2, 0, 5);
    if (stub !== 3) b.add('slab', x - 1, head - 0.25, Z - W - 0.14, x + 1, head, Z + W + 0.14, 1, 900, 0xb3a68e, 0, 5);
    if (k === N) break;
    if (gone(k)) { for (let q = 0; q < 3; q++) { const a = x + 1.4 + q * 2.3, c = Z + (b.r() - 0.5) * 7, g = ground(a, c), s = 0.5 + b.r() * 0.6; b.add('rock', a - s, g - 0.3, c - s, a + s, g + s * 1.2, c + s, 1, 260, 0); } continue; }
    const deck = b.add('awning', x, top - 0.95, Z - W, x + 8, top, Z + W, 1, 700, 0);
    b.trim('arch', x + 4, top - 4.2, Z, 0, deck);
    for (const s of [-1, 1]) b.add('fence', x, top, Z + s * W - (s > 0 ? 0.36 : 0), x + 8, top + 0.42, Z + s * W + (s > 0 ? 0 : 0.36), 1, 260, 0xc2b8a2, 0, 5);
  }
  b.use(X0 + N * 4, Z, N * 8 + 4, 7);
  // Ways up at each end.
  for (const [x, s] of [[X0 - 0.9, -1], [X0 + N * 8 + 0.9, 1]] as const) { const e = x + s * 16, y = ground(e, Z); b.add('stair', Math.min(x, e), y - 0.2, Z - W, Math.max(x, e), top, Z + W, 1, 900, 0xb8ae98, s > 0 ? 2 : 1, 5); b.use((x + e) / 2, Z, 17, 6); }
  b.spots.push({ x: X0 + 44, y: top, z: Z, chest: true }, { x: X0 + 110, y: top, z: Z, chest: false }, { x: X0 + 150, y: top, z: Z, chest: true });
}

/** Posts every thirty-odd metres down one side of each road, and the wire between them. */
function telegraph(b: Builder): void {
  ROADS.forEach((road, ri) => {
    const s = ri % 2 ? 1 : -1;
    let run = 1e9, last: [number, number, number, number, number] | null = null;
    for (let k = 1; k < road.length - 1; k++) {
      const [x0, z0] = road[k - 1] as [number, number], [x1, z1] = road[k] as [number, number], l = Math.hypot(x1 - x0, z1 - z0) || 1, dx = (x1 - x0) / l, dz = (z1 - z0) / l;
      run += l;
      if (run < 31) continue;
      const x = x1 - dz * 6.4 * s, z = z1 + dx * 6.4 * s, y = ground(x, z);
      if (y < 2.6 || roadDist(x, z) < 4.4 || !b.free(x, z, 0.6, 0.6, 1.2) || DISTRICTS[0]!.r > Math.hypot(x - DISTRICTS[0]!.x, z - DISTRICTS[0]!.z)) { if (run > 52) last = null; continue; }
      run = 0;
      const id = b.add('awning', x - 0.16, y - 0.5, z - 0.16, x + 0.16, y + 7.1, z + 0.16, 0, 120, 0), rot = Math.atan2(dx, dz);
      b.trim('pole', x, y, z, rot, id);
      b.use(x, z, 1, 1);
      const cx = Math.cos(rot), cz = -Math.sin(rot);
      if (last) for (const [o, h] of [[-0.82, 6.98], [0.82, 6.98], [-0.6, 6.43], [0.6, 6.43]] as const) b.wires.push([last[4], id, last[0] + last[3] * 0 + o * Math.cos(last[3]), last[1] + h, last[2] - o * Math.sin(last[3]), x + o * cx, y + h, z + o * cz]);
      last = [x, y, z, rot, id];
    }
  });
}

/** Drystone walls round the ploughed plots, with gates, crops, stock and the odd scarecrow. */
export const PLOT = { x: 46, z: 38 };
function fields(b: Builder): void {
  const M = DISTRICTS.find((d) => d.id === 'marrow')!, wall = (x: number, z: number, alongX: boolean, len: number) => {
    if (acres(x, z) < 0.42 || roadDist(x, z) < 6.5 || !b.free(x, z, alongX ? len : 0.6, alongX ? 0.6 : len, 0.6)) return;
    const h = len / 2, a = alongX ? ground(x - h, z) : ground(x, z - h), c = alongX ? ground(x + h, z) : ground(x, z + h), lo = Math.min(a, c), hi = Math.max(a, c);
    if (lo < 2.6 || hi - lo > 1.7) return;
    b.add('fence', alongX ? x - h : x - 0.24, lo - 0.6, alongX ? z - 0.24 : z - h, alongX ? x + h : x + 0.24, (lo + hi) / 2 + 0.95, alongX ? z + 0.24 : z + h, 1, 160, 0xb5a98f, 0, 5);
  };
  for (let i = Math.floor((M.x - 270) / PLOT.x); i <= (M.x + 270) / PLOT.x; i++) for (let j = Math.floor((M.z - 230) / PLOT.z); j <= (M.z + 250) / PLOT.z; j++) {
    const X = i * PLOT.x, Z = j * PLOT.z;
    for (let k = 0; k < 8; k++) { if (k === 4 || b.r() < 0.07) { if (k === 4 && b.r() < 0.45 && acres(X + 25.9, Z) > 0.5 && roadDist(X + 25.9, Z) > 6.5 && b.free(X + 25.9, Z, 3.2, 1, 0.5)) b.prop('gate', X + 25.9, Z, 0); continue; } wall(X + (k + 0.5) * 5.75, Z, true, 5.75); }
    for (let k = 0; k < 8; k++) { if (k === 3 || b.r() < 0.07) continue; wall(X, Z + (k + 0.5) * 4.75, false, 4.75); }
    const cx = X + PLOT.x / 2, cz = Z + PLOT.z / 2, roll = b.r();
    if (acres(cx, cz) < 0.5 || roadDist(cx, cz) < 14 || !b.free(cx, cz, 26, 22, 0) || ground(cx, cz) < 3) continue;
    if ((i + j) & 1) {
      if (roll < 0.5) for (let q = 0; q < 6; q++) { const x = cx + (b.r() - 0.5) * 30, z = cz + (b.r() - 0.5) * 24; b.prop('bale', x, z, q % 2); b.use(x, z, 2, 2); }
      b.prop('scarecrow', cx, cz, 0); b.use(cx, cz, 1, 1);
    } else if (roll < 0.45) { for (let q = -3; q <= 3; q++) for (let w = -2; w <= 2; w++) b.trim('veg', cx + q * 3.1, ground(cx + q * 3.1, cz + w * 4.7), cz + w * 4.7, 0, -1); b.use(cx, cz, 24, 24); }
    else { flock(b, 'sheep', cx, cz, 7, 9); if (roll < 0.75) { b.prop('windpump', cx - 9, cz - 8, 0); b.use(cx - 9, cz - 8, 4, 4); } }
  }
}
const flock = (b: Builder, k: Life['k'], x: number, z: number, n: number, q: number) => { for (let i = 0; i < n; i++) { const a = b.r() * 6.283, d = Math.sqrt(b.r()) * q; b.life.push({ k, x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, v: b.r() }); } };

/** A fence or hedge round a house, and what people keep in a garden. */
function garden(b: Builder, h: Home): void {
  const m = 2.5, kind: PropName = h.style === 'farm' || b.r() < 0.35 ? 'hedge' : 'picket', X = h.w / 2 + m, Z = h.d / 2 + m;
  for (let s = 0; s < 4; s++) {
    const alongX = s < 2, half = alongX ? X : Z, n = Math.floor(half), step = (half * 2) / (n * 1);
    for (let k = 0; k < n; k++) {
      const u = -half + (k + 0.5) * step, x = h.x + (alongX ? u : s === 3 ? X : -X), z = h.z + (alongX ? (s === 1 ? Z : -Z) : u), y = ground(x, z);
      if (h.gates.some(([gx, gz, gs]) => gs === s && Math.abs((alongX ? gx - h.x : gz - h.z) - u) < 1.7) || roadDist(x, z) < 4.2 || Math.abs(y - h.base) > 2.4 || y < 2 || !b.free(x, z, 0.5, 0.5, 0.45)) continue;
      b.prop(kind, x, z, alongX ? (s ? 0 : 2) : s === 3 ? 1 : 3);
    }
  }
  const spot = (n: number) => { const a = b.r() * 6.283; return [h.x + Math.cos(a) * (X + n), h.z + Math.sin(a) * (Z + n)] as const; };
  const beside = (name: PropName, gap: number, room: number) => { for (let t = 0; t < 8; t++) { const [x, z] = spot(gap); if (b.free(x, z, room, room, 0.6) && roadDist(x, z) > 5 && Math.abs(ground(x, z) - h.base) < 2 && ground(x, z) > 2) { b.prop(name, x, z, Math.floor(b.r() * 4)); b.use(x, z, room, room); return true; } } return false; };
  const roll = b.r();
  if (roll < 0.24) beside('well', 3.2, 3); else if (roll < 0.36) beside('hive', 2.4, 1.6); else if (roll < 0.46 && h.style !== 'mills') beside('greenhouse', 5.5, 7); else if (roll < 0.62) beside('pile', 2.6, 3);
  if (b.r() < 0.4) { const u = (b.r() < 0.5 ? -1 : 1) * (h.door < 2 ? X - 0.7 : Z - 0.7), x = h.x + (h.door < 2 ? u : h.door === 3 ? X + 0.6 : -X - 0.6), z = h.z + (h.door < 2 ? (h.door ? Z + 0.6 : -Z - 0.6) : u); if (b.free(x, z, 0.6, 0.6, 0.3) && roadDist(x, z) > 3.5) b.prop('postbox', x, z, h.door < 2 ? (h.door ? 0 : 2) : h.door === 3 ? 1 : 3); }
  if (b.r() < 0.34) for (let t = 0; t < 6; t++) { const [x, z] = spot(3.4); if (b.free(x, z, 5, 5, 0) && roadDist(x, z) > 5) { b.trim('laundry', x, ground(x, z), z, b.r() * 3, -1); b.use(x, z, 5, 5); break; } }
  if (b.r() < (h.style === 'farm' ? 0.9 : 0.3)) { const [x, z] = spot(3); flock(b, 'hen', x, z, 5, 3.5); }
  if (h.style === 'farm' || b.r() < 0.25) for (let t = 0; t < 6; t++) { const [x, z] = spot(5); if (b.free(x, z, 6, 5, 0) && roadDist(x, z) > 6) { for (const o of [-1.9, 0, 1.9]) b.trim('veg', x + o, ground(x + o, z), z, 0, -1); b.use(x, z, 6, 5); break; } }
}

const FOLK: Partial<Record<Style, Array<[PlanName, SkinName]>>> = {
  village: [['inn', 'timbered'], ['cot', 'cottage'], ['cottage3', 'timbered'], ['smithy', 'stone'], ['cotwing', 'cottage'], ['bakery', 'timbered'], ['cot', 'timbered'], ['chapel', 'stone']],
  farm: [['farmhouse', 'cottage'], ['barn', 'barn'], ['cot', 'cottage'], ['dairy', 'cottage'], ['granary', 'barn'], ['cotwing', 'cottage'], ['shed', 'barn'], ['general', 'lap']],
  harbour: [['inn', 'lap'], ['porch', 'lap'], ['boathouse', 'wharf'], ['cot', 'lap'], ['smoke', 'wharf'], ['general', 'lap'], ['porch', 'wharf'], ['cot', 'lap']],
  mesa: [['trading', 'adobe'], ['casa', 'adobe'], ['pueblo', 'adobe'], ['tower2', 'adobe'], ['casa', 'adobe'], ['casa', 'adobe'], ['mission', 'adobe'], ['casa', 'adobe']],
  camp: [['lodge', 'log'], ['hut', 'log'], ['longhouse', 'log'], ['bunkhouse', 'log'], ['hut', 'log'], ['general', 'log'], ['hut', 'shack'], ['longhouse', 'log']],
};
function hamlets(b: Builder): void {
  for (const [hi, h] of HAMLETS.entries()) {
    const room = (x: number, z: number, w: number, d: number) => { if (!b.free(x, z, w, d, 4.4) || ground(x, z) < 3) return false; let lo = 1e9, hi2 = -1e9; for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { const u = x + (i * w) / 2, v = z + (j * d) / 2, y = ground(u, v); if (roadDist(u, v) < 5.4) return false; lo = Math.min(lo, y); hi2 = Math.max(hi2, y); } return hi2 - lo < 3; };
    if (hi % 3 === 1 && b.free(h.x, h.z, 8, 9, 0.5) && roadDist(h.x, h.z) > 9) bandstand(b, h.x, h.z);
    else if (b.free(h.x, h.z, 5, 5, 1) && roadDist(h.x, h.z) > 5) { b.prop(h.style === 'village' ? 'fountain' : 'well', h.x, h.z, 0); b.use(h.x, h.z, 7, 7); }
    const list = FOLK[h.style] ?? FOLK.village!;
    for (let k = 0, t = 0; k < 7 && t < 260; t++) {
      // Doors look towards the green.
      const [plan, skin] = list[(k + hi) % list.length]!, a = b.r() * 6.283, q = 14 + b.r() * 32, x = h.x + Math.cos(a) * q, z = h.z + Math.sin(a) * q, dx = h.x - x, dz = h.z - z, turn = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 1 : 3) : dz > 0 ? 0 : 2, [w, d] = lotSize(plan, turn);
      if (!room(x, z, w, d)) continue;
      b.house(plan, x, z, turn, h.style, { skin });
      k++;
    }
    for (const n of ['clock', 'postbox', 'signpost', 'bench', 'stall', 'trike', 'streetlamp', 'streetlamp', 'streetlamp', 'bench', 'watertower', 'pile'] as const) for (let t = 0; t < 14; t++) {
      const a = b.r() * 6.283, q = 5 + b.r() * 26, x = h.x + Math.cos(a) * q, z = h.z + Math.sin(a) * q, s = n === 'watertower' ? 4.4 : n === 'stall' ? 3 : 1.6;
      if (!b.free(x, z, s, s, 1.2) || roadDist(x, z) < 4.6 + s / 2 || ground(x, z) < 2.6) continue;
      b.prop(n, x, z, Math.floor(b.r() * 4)); b.use(x, z, s, s);
      break;
    }
    b.spots.push({ x: h.x + 4.5, y: ground(h.x + 4.5, h.z), z: h.z, chest: true });
    if (b.r() < 0.6) b.life.push({ k: 'balloon', x: h.x + 16, z: h.z - 14, v: b.r() });
  }
}

/** Rails, stations and lines first; they decide where houses can go. */
export function layWorks(b: Builder): void {
  trestles(b);
  for (const s of STATIONS) station(b, s, ground(s.x, s.z));
  for (const [li, line] of RAILS.entries()) for (const [k, p] of [[0, line[0]!], [line.length - 1, line[line.length - 1]!]] as const) if (li === 0 || k > 0) b.prop('buffers', p[0]!, p[1]!, STATIONS.find((s) => s.line === li)!.alongX && !(li === 0 && k > 0) ? (k ? 1 : 3) : 2);
  ropeway(b, 'bucket', 622, -402, 452, -580);
  ropeway(b, 'gondola', -372, -492, -604, -588);
  ropeway(b, 'bucket', 858, -14, 792, 158);
  ropeway(b, 'gondola', 166, -96, 292, -148);
  ropeway(b, 'bucket', 712, -642, 478, -700);
  aqueduct(b);
  hamlets(b);
}
/** After every house is up. */
export function layDetails(b: Builder): void {
  for (const h of b.homes) if (h.style === 'village' || h.style === 'farm' || h.style === 'mills') garden(b, h);
  telegraph(b);
  fields(b);
  // Pastures out in the open country.
  const pit = DISTRICTS.find((d) => d.style === 'pit')!;
  for (let t = 0, n = 0; t < 900 && n < 26; t++) {
    const x = (b.r() * 2 - 1) * 1000, z = (b.r() * 2 - 1) * 1000, zone = zoneAt(x, z);
    if ((zone !== 'meadow' && zone !== 'heath') || ground(x, z) < 4 || roadDist(x, z) < 14 || !b.free(x, z, 14, 14, 2) || CRAGS.some(([a, c, q]) => Math.hypot(a - x, c - z) < q)) continue;
    n++;
    flock(b, 'sheep', x, z, 5 + Math.floor(b.r() * 5), 9);
    if (n % 3 === 0) { b.prop('windpump', x + 11, z, 0); b.use(x + 11, z, 4, 4); }
  }
  // Boats out on the bay and up the fjord, buoys off the harbour, and a few balloons on long tethers.
  for (let t = 0, n = 0; t < 4000 && n < 26; t++) { const x = (b.r() * 2 - 1) * 1240, z = (b.r() * 2 - 1) * 1240, d = inland(x, z); if (d > -34 || d < -240 || ISLETS.some(([a, c, q]) => Math.hypot(a - x, c - z) < q + 40)) continue; n++; b.life.push({ k: n % 3 ? 'boat' : 'buoy', x, z, v: b.r() }); }
  for (const [x, z] of [[760, 430], [840, 470], [700, 400], [930, 440], [800, 540], [-40, -760], [10, -860]] as const) if (ground(x, z) < -1.5) b.life.push({ k: 'boat', x, z, v: b.r() });
  for (const [x, z] of [[-20, 500], [-110, 610], [330, 640], [-300, -380], [820, 860], [-560, 470], [pit.x - 110, pit.z - 60]] as const) b.life.push({ k: 'balloon', x, z, v: b.r() });
  for (const p of [[TARN.x, TARN.z], RIVER[Math.floor(RIVER.length / 2)]!, [740, 330], [890, 200], [120, 940], [-20, -640], [-900, 240], [900, 620], [-1020, -250], [430, 900]] as const) for (let k = 0; k < 9; k++) b.life.push({ k: 'gull', x: p[0]! + (b.r() - 0.5) * 60, z: p[1]! + (b.r() - 0.5) * 60, v: b.r() });
}
