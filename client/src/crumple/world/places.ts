/**
 * Whole places, composed from the kit: streets, suburbs, filling stations, farms, yards, harbours.
 * Every function takes a `Site` (middle of its plot, front towards +z) or a stretch of road.
 * Plain data and colliders only, so the server builds the same world.
 */
import { Surf } from '../sim/heightfield';
import type { House, HouseOpts, Style, YardKind } from './kit';
import { powerLine, Site } from './kit';
import { catmull, type BuildCtx, type Flat, type RoadDef } from './mapgen';
import { smoothstep } from './noise';

export interface Plot extends Flat {
  yaw: number;
}
/** A plot by its middle. */
export const plot = (x: number, z: number, w: number, d: number, yaw = 0, o: Partial<Flat> = {}): Plot => ({ x, z, w, d, yaw, ...o });
/** A plot beside a road: `at` along it (0 … 1), `side` −1 left / +1 right, `off` metres from its centreline to the plot's middle; it faces the road. */
export function beside(r: Pick<RoadDef, 'pts' | 'closed'>, at: number, side: 1 | -1, off: number, w: number, d: number, o: Partial<Flat> = {}): Plot {
  const p = catmull(r.pts, !!r.closed, 4);
  const i = Math.max(1, Math.min(p.length - 2, Math.round(at * p.length)));
  const tx = p[i + 1]![0] - p[i - 1]![0],
    tz = p[i + 1]![1] - p[i - 1]![1],
    l = Math.hypot(tx, tz);
  const nx = (-tz / l) * side,
    nz = (tx / l) * side;
  return { x: p[i]![0] + nx * off, z: p[i]![1] + nz * off, w, d, yaw: Math.atan2(-nx, -nz), ...o };
}
export const on = (c: BuildCtx, p: Plot): Site => new Site(c, p.x, p.z, p.yaw);

/** Position on a built road: lateral offset (right +), heading along it. */
function along(c: BuildCtx, road: number, i: number, lat: number): { x: number; z: number; y: number; yaw: number } {
  const r = c.map.roads[road]!;
  const k = r.closed ? ((i % r.n) + r.n) % r.n : Math.max(0, Math.min(r.n - 1, i));
  return { x: r.x[k]! - r.tz[k]! * lat, z: r.z[k]! + r.tx[k]! * lat, y: r.y[k]!, yaw: Math.atan2(-r.tx[k]!, -r.tz[k]!) };
}
/** Site beside a road whose front (+z) faces it; `lat` signed (right +). */
export function roadside(c: BuildCtx, road: number, i: number, lat: number): Site {
  const p = along(c, road, i, lat);
  return new Site(c, p.x, p.z, p.yaw + (lat > 0 ? -Math.PI / 2 : Math.PI / 2));
}
const span = (c: BuildCtx, road: number, from: number, to: number): [number, number] => {
  const n = c.map.roads[road]!.n;
  return [Math.round(from * (n - 1)), Math.round(to * (n - 1))];
};

/** Is the ground under a footprint free of roads, yards and other buildings? */
function free(s: Site, w: number, d: number, margin = 1.5): boolean {
  const { hf, map } = s.c;
  const a = w / 2 + margin,
    b = d / 2 + margin;
  const nx = Math.max(2, Math.ceil(a / 1.6)),
    nz = Math.max(2, Math.ceil(b / 1.6));
  for (let i = -nx; i <= nx; i++)
    for (let j = -nz; j <= nz; j++) {
      const [x, z] = s.p((i / nx) * a, (j / nz) * b);
      const k = Math.round((z - hf.z0) / hf.cell) * (hf.n + 1) + Math.round((x - hf.x0) / hf.cell);
      if (map.taken[k]! & 3 || s.c.onRoad(x, z, 1.6)) return false;
    }
  return true;
}
function claim(s: Site, w: number, d: number): void {
  const { hf, map } = s.c;
  for (let a = -w / 2; a <= w / 2 + 0.1; a += 1.5)
    for (let b = -d / 2; b <= d / 2 + 0.1; b += 1.5) {
      const [x, z] = s.p(a, b);
      const k = Math.round((z - hf.z0) / hf.cell) * (hf.n + 1) + Math.round((x - hf.x0) / hf.cell);
      map.taken[k]! |= 1;
    }
}

export const SHOPS = ['LARCH & CO HARDWARE', 'LAKESIDE DINER', 'SUMMIT OUTFITTERS', 'VALLEY PRESS', 'THE BREAD OVEN', 'PINECREST RADIO', 'MOSS PHARMACY', 'NORTH FORK BOOKS', 'EMBER COFFEE', 'QUARRY TOOLS', 'WREN TAILORS', 'CABIN CINEMA', 'OLD MILL BAKERY', 'FERN FLORIST', 'BIRCH BANK', "TOBIAS BARBER", 'SPOKE CYCLES', 'THE TROUT ROOM', 'VELVET RECORDS', 'HOLLIS ANTIQUES'];
export const CITY = ['CALDER BANK', 'GULL & ANCHOR', 'NIGHT OWL NOODLES', 'PIER 9 COFFEE', 'ATLAS GYM', 'HARBOUR HOTEL', 'KITE ELECTRONICS', 'MARLOW SHOES', 'THE SALT ROOM', 'TIDE PHARMACY', 'IRONBRIDGE BOOKS', 'ZEST JUICE', 'ORBIT CINEMA', 'NEEDLE & CO', 'CORNER DELI', 'BLUE DOOR BAR', 'LANTERN DUMPLINGS', 'FOUNDRY PIZZA', 'QUILL STATIONERS', 'METRO CYCLES'];
export const VILLAGE = ['BAR CENTRALE', 'PANETTERIA ROSA', 'GELATERIA', 'TRATTORIA DEL PORTO', 'ALIMENTARI', 'FARMACIA', 'LIBRERIA', 'CAFFE NEREO', 'PESCHERIA', 'TABACCHI', 'OSTERIA VECCHIA', 'FIORI'];

interface Spec {
  style: Style;
  w: number;
  d: number;
  h: number;
  o?: HouseOpts;
  /** Extra distance from the building line. */
  back?: number;
}
export interface StreetOpts {
  /** Building line behind the kerb. */
  set: number;
  gap: number;
  sides?: (1 | -1)[];
  pick(c: BuildCtx, k: number, side: number): Spec | null;
  lamp?: 'lamp' | 'oldlamp' | 'lamp2';
  every?: number;
  walks?: boolean;
  /** Pavement furniture. */
  props?: string[];
  /** Parked cars along the kerb, share. */
  cars?: number;
  trees?: string;
  /** Dig the houses into the hillside, level with the road (give or take this much). */
  terrace?: number;
}
/** Buildings shoulder to shoulder along both sides of a road, with pavement, lamps and furniture. */
export function street(c: BuildCtx, road: number, from: number, to: number, o: StreetOpts): void {
  const r = c.map.roads[road]!;
  const [i0, i1] = span(c, road, from, to);
  // Parked cars get a lane of their own; the pavement and the houses move back.
  const off = o.cars ? 2.2 : 0;
  if (o.walks !== false) for (const side of o.sides ?? ([-1, 1] as const)) pave(c, road, i0, i1, side, off);
  for (const side of o.sides ?? ([-1, 1] as const)) {
    let s = r.s[i0]! + 2;
    for (let k = 0; s < r.s[i1]!; k++) {
      const b = o.pick(c, k, side);
      if (!b) {
        s += 8;
        continue;
      }
      const i = Math.min(r.n - 1, Math.round((s + b.w / 2) / 2));
      const q = roadside(c, road, i, side * (r.halfW + off + o.set + (b.back ?? 0) + b.d / 2));
      if (free(q, b.w, b.d, 0.4)) {
        if (o.terrace !== undefined) {
          terrace(q, b.w + 5, b.d + 6, r.y[i]!, o.terrace);
          // A bank of another road runs through the plot: leave it empty.
          const g = [-0.46, 0, 0.46].flatMap((a) => [-0.46, 0, 0.46].map((e) => q.ground(a * b.w, e * b.d)));
          if (Math.max(...g) - Math.min(...g) > 3) {
            s += 5;
            continue;
          }
        }
        q.house(b.style, 0, 0, b.w, b.d, b.h, b.o);
        claim(q, b.w, b.d);
        s += b.w + o.gap;
      } else s += 4;
    }
    const step = Math.round((o.every ?? 34) / 2);
    for (let i = i0 + 5 + (side > 0 ? step >> 1 : 0), k = 0; i < i1 - 2; i += step, k++) {
      const q = roadside(c, road, i, side * (r.halfW + off + 1.3));
      if (c.map.roads.some((_, ri) => ri !== road && onOther(c, q, ri, 5))) continue;
      if (o.lamp) q.put(o.lamp, 0, 0, 0);
      if (o.props) for (let u = 6; u < step * 2 - 3; u += 7) {
        const v = roadside(c, road, i + Math.round(u / 2), side * (r.halfW + off + (c.rnd() > 0.6 ? 2.35 : 0.8)));
        if (c.rnd() < 0.62 && !c.map.roads.some((_, ri) => ri !== road && onOther(c, v, ri))) v.put(o.props[Math.floor(c.rnd() * o.props.length)]!, 0, 0);
      }
      if (o.trees) {
        const v = roadside(c, road, i + (step >> 1), side * (r.halfW + off + 1.3));
        if (!c.map.roads.some((_, ri) => ri !== road && onOther(c, v, ri, 5))) v.tree(o.trees, 0, 0, 0.62);
      }
    }
    if (o.cars)
      for (let i = i0 + 4; i < i1 - 4; i += 3) {
        if (c.rnd() > o.cars) continue;
        const p = along(c, road, i, side * (r.halfW + 1.12));
        const q = new Site(c, p.x, p.z, p.yaw + (side > 0 ? 0 : Math.PI));
        if (!c.map.roads.some((_, ri) => ri !== road && onOther(c, q, ri, 9))) parkOnRoad(q);
      }
  }
}
/** Level the ground under a footprint, within `give` metres of height `y`, with banks round it. Roads keep their beds. */
export function terrace(s: Site, w: number, d: number, y: number, give = 2, bank = 9): void {
  const { hf, map } = s.c;
  const Y = y + Math.max(-give, Math.min(give, (s.ground() - y) * 0.5));
  const W = hf.n + 1,
    reach = Math.hypot(w, d) / 2 + bank;
  const cs = Math.cos(s.yaw),
    sn = Math.sin(s.yaw);
  for (let iz = Math.max(0, Math.floor((s.z - reach - hf.z0) / hf.cell)); iz <= Math.min(hf.n, Math.ceil((s.z + reach - hf.z0) / hf.cell)); iz++)
    for (let ix = Math.max(0, Math.floor((s.x - reach - hf.x0) / hf.cell)); ix <= Math.min(hf.n, Math.ceil((s.x + reach - hf.x0) / hf.cell)); ix++) {
      const dx = hf.vx(ix) - s.x,
        dz = hf.vz(iz) - s.z;
      const e = Math.hypot(Math.max(0, Math.abs(dx * cs - dz * sn) - w / 2), Math.max(0, Math.abs(dx * sn + dz * cs) - d / 2));
      if (e >= bank) continue;
      const k = iz * W + ix;
      // Fade out towards any road bed and leave other plots alone.
      const road = smoothstep(7, 12, map.roadDist[k]!);
      if (e > 0 && map.taken[k]! & 1) continue;
      hf.h[k] = hf.h[k]! + (Y - hf.h[k]!) * (1 - smoothstep(0, bank, e)) * road;
    }
}
/** Pavement (and parking lane) along one side: drawn in worldView.ts, felt by the tyres here. */
export function pave(c: BuildCtx, road: number, i0: number, i1: number, side: 1 | -1, off = 0): void {
  c.map.walks.push({ road, i0, i1, off, side });
  const { hf, map } = c;
  const r = map.roads[road]!;
  for (let i = i0; i <= i1; i++)
    for (let d = 0.6; d < off + 3; d += 0.8) {
      const x = r.x[i]! - r.tz[i]! * side * (r.halfW + d),
        z = r.z[i]! + r.tx[i]! * side * (r.halfW + d);
      const ix = Math.floor((x - hf.x0) / hf.cell),
        iz = Math.floor((z - hf.z0) / hf.cell);
      if (ix < 0 || iz < 0 || ix >= hf.n || iz >= hf.n) continue;
      if (hf.surf[iz * hf.n + ix] !== Surf.Asphalt) hf.surf[iz * hf.n + ix] = d < off ? Surf.Asphalt : Surf.Concrete;
      map.taken[iz * (hf.n + 1) + ix]! |= 4;
    }
}
function onOther(c: BuildCtx, s: Site, ri: number, more = 2.4): boolean {
  const r = c.map.roads[ri]!;
  const lim = (r.halfW + more) ** 2;
  for (let j = 0; j < r.n; j += 2) if ((r.x[j]! - s.x) ** 2 + (r.z[j]! - s.z) ** 2 < lim) return true;
  return false;
}
function parkOnRoad(s: Site): void {
  const y = s.c.hf.height(s.x, s.z);
  s.c.map.parked.push({ x: s.x, y, z: s.z, yaw: s.yaw, v: Math.floor(s.c.rnd() * 997), box: s.c.map.statics.addBox(s.x, y + 0.65, s.z, 1.86, 1.25, 4.45, s.yaw, 0, 0, 'car', 0.5) });
}

/** Detached houses with drives, lawns, fences and all that lies about in gardens. */
export function suburb(c: BuildCtx, road: number, from: number, to: number, o: { lot?: number; sides?: (1 | -1)[]; style?: Style; tree?: string[]; dry?: boolean; lamp?: boolean } = {}): void {
  const r = c.map.roads[road]!;
  const [i0, i1] = span(c, road, from, to);
  const lot = o.lot ?? 24;
  for (const side of o.sides ?? ([-1, 1] as const)) {
    for (let s = r.s[i0]! + lot / 2; s < r.s[i1]! - lot / 2; s += lot) {
      const i = Math.round(s / 2);
      const e = r.halfW + 1.5;
      const deep = 32;
      const q = roadside(c, road, i, side * (e + deep / 2));
      if (!free(q, lot - 3, deep - 2, 0)) continue;
      // Leave steep plots to the trees.
      let lo = 1e9,
        hi = -1e9;
      for (const [a, b] of [[-0.5, -0.4], [0.5, -0.4], [-0.5, 0.5], [0.5, 0.5]]) {
        const h = q.ground(a! * lot, b! * deep);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo > 5) continue;
      const f = deep / 2;
      const flip = c.rnd() > 0.5 ? 1 : -1;
      const w = q.between(10.5, 14),
        d = q.between(8, 10);
      if (!o.dry) q.yard('lawn', 0, 0.4, lot - 0.8, deep - 0.8);
      const wing = c.rnd() > 0.45;
      const hz = f - 10.5 - d / 2;
      const b = q.house(o.style ?? 'house', flip * -1.2, hz, w, d, c.rnd() > 0.55 ? 5.8 : 3.1, { o: wing ? { wing: flip > 0 ? 'right' : 'left' } : {} });
      const dx = wing ? flip * (-1.2 * 1 + (w / 2 - 2.6)) : flip * (w / 2 + 1.6);
      const dx2 = Math.max(-lot / 2 + 2.2, Math.min(lot / 2 - 2.2, dx));
      q.yard(o.dry ? 'gravel' : c.rnd() > 0.5 ? 'concrete' : 'asphalt', dx2, f - (wing ? 3.6 : 8), 3.8, wing ? 8.6 : 17, 0, 0.012);
      q.yard('flags', flip * -1.2 - (wing ? flip * (w / 2 - 2.6) * 0.35 : 0), f - 4, 1.3, 8.4, 0, 0.012);
      if (c.rnd() > 0.35) q.car(dx2, f - 5.2, c.rnd() > 0.7 ? 0 : Math.PI);
      q.put('mailbox', dx2 - flip * 2.6, f + 0.2, 0);
      if (c.rnd() > 0.55) for (const u of [0, 0.7]) q.put('wheelie', dx2 + flip * 2.4, f - 7 - u);
      const pick = c.rnd();
      if (pick < 0.4) q.fence('picket', [[-lot / 2 + 0.6, f - 0.4], [lot / 2 - 0.6, f - 0.4]], 2.4, (k) => Math.abs(-lot / 2 + 0.6 + (k + 0.5) * 2.4 - dx2) < 2.8 || Math.abs(-lot / 2 + 0.6 + (k + 0.5) * 2.4 + flip * 1.2) < 1.4);
      else if (pick < 0.62) q.fence('hedge', [[-lot / 2 + 0.6, f - 0.7], [lot / 2 - 0.6, f - 0.7]], 4, (k) => Math.abs(-lot / 2 + 0.6 + (k + 0.5) * 4 - dx2) < 3.8 || Math.abs(-lot / 2 + 0.6 + (k + 0.5) * 4 + flip * 1.2) < 2);
      q.fence(c.rnd() > 0.5 ? 'slatfence' : 'railfence', [[-lot / 2 + 0.3, hz], [-lot / 2 + 0.3, -f + 0.5], [lot / 2 - 0.3, -f + 0.5]], 2.4);
      const back = -f + 4;
      const toys = ['swing', 'slide', 'grill', 'picnic', 'bench', 'gnome', 'canoe', 'grill', 'parasol'];
      for (let k = 0; k < 3; k++) q.put(q.pick(toys), q.between(-lot / 2 + 3, lot / 2 - 3), q.between(back, Math.max(back + 1, hz - d / 2 - 2.4)), c.rnd() * 6);
      if (c.rnd() > 0.7) q.put('gnome', flip * 3, f - 2, 0);
      const T = o.tree ?? ['oak', 'birch', 'oak', 'autumn'];
      q.tree(q.pick(T), -flip * (lot / 2 - 3.6), f - 4.4, 0.8);
      q.tree(q.pick(T), q.between(-lot / 2 + 3, lot / 2 - 3), -f + 3, 0.95);
      for (let k = 0; k < 4; k++) q.tree(o.dry ? 'sage' : 'bush', b.x ? flip * -1.2 + (k - 1.5) * 2.4 + 0.6 : 0, hz + d / 2 + 2.8, 0.7);
    }
  }
  if (o.lamp !== false) for (let i = i0 + 8, k = 0; i < i1; i += 22, k++) roadside(c, road, i, (k % 2 ? 1 : -1) * (r.halfW + 1)).put('lamp', 0, 0);
}

/** Drive from the front of a plot (at `z0`) to the road. */
export function drive(s: Site, lx: number, z0: number, w = 7, kind: YardKind = 'asphalt', max = 40): void {
  let z = z0;
  while (z < z0 + max && !s.c.onRoad(...s.p(lx, z), 0)) z += 0.5;
  if (z > z0 + 0.4 && z < z0 + max) s.yard(kind, lx, (z0 + z + 0.5) / 2, w, z - z0 + 0.5, 0, 0.004);
}
/** Car park with rows of bays, lamps and planted islands. `rows` pairs of bays. */
export function carPark(s: Site, w: number, d: number, o: { full?: number; lamps?: boolean; surface?: 'asphalt' | 'gravel' | 'concrete'; tree?: string } = {}): void {
  s.yard(o.surface ?? 'asphalt', 0, 0, w, d);
  const rows = Math.max(1, Math.floor((d + 1) / 17)),
    n = Math.floor((w - 6) / 2.7);
  for (let k = 0; k < rows; k++) {
    const z = -d / 2 + ((k + 0.5) * d) / rows;
    s.parking(0, z - 2.6, n, { full: o.full });
    s.parking(0, z + 2.6, n, { full: o.full, turn: Math.PI });
    for (const e of [-1, 1]) {
      const x = e * ((n * 2.7) / 2 + 1);
      s.yard('lawn', x, z, 1.7, 10, 0, 0.02);
      if (o.lamps !== false) s.put('lamp2', x, z, Math.PI / 2);
      else if (o.tree) s.tree(o.tree, x, z + 2.4, 0.5);
      if (o.tree) s.tree(o.tree, x, z - 3.2, 0.5);
    }
  }
}

export function gasStation(s: Site, name = 'NORTHBOUND', w = 46, d = 34): void {
  s.yard('concrete', 0, 0, w, d);
  drive(s, -w / 2 + 6, d / 2, 9);
  drive(s, w / 2 - 6, d / 2, 9);
  const accent = name === 'NORTHBOUND' ? '#0d2b45' : '#c33a22';
  s.house('canopy', -4, 4, 22, 13, 5.4, { sign: name, o: { accent } });
  for (const x of [-10, -4, 2]) s.put('pump', x, 4, 0, { tint: accent });
  s.house('kiosk', -3, -d / 2 + 6, 20, 9, 3.9, { sign: 'MARKET · COFFEE', o: { accent } });
  s.parking(-3, -d / 2 + 13.6, 6, { full: 0.4 });
  s.put('totem', w / 2 - 12, d / 2 - 2.4, 0, { label: name, v: name === 'NORTHBOUND' ? 1 : 0 });
  s.put('dumpster', w / 2 - 4, -d / 2 + 3, 0.1);
  s.put('propane', -w / 2 + 4, -d / 2 + 4, 0.4);
  s.put('phone', 9, -d / 2 + 4.6);
  s.put('newsbox', 8, -d / 2 + 11);
  s.put('newsbox', 8.8, -d / 2 + 11);
  s.put('bin', -13.6, 4);
  s.put('bin', -3, -d / 2 + 11.2);
  s.put('aframe', 12, d / 2 - 2, 0.3);
  for (const x of [-w / 2 + 1.4, w / 2 - 1.4]) s.put('lamp2', x, 0, Math.PI / 2);
  s.put('trailer', w / 2 - 5, -2, 0.02);
  s.fence('hedge', [[-w / 2 + 0.6, -d / 2 + 0.6], [w / 2 - 0.6, -d / 2 + 0.6]], 4);
}

export function motel(s: Site, name = 'MOTEL', o: { w?: number; dry?: boolean; accent?: string } = {}): void {
  const w = o.w ?? 58,
    d = 46;
  const accent = o.accent ?? '#1f7a78';
  s.yard('asphalt', 0, 0, w, d);
  drive(s, 4, d / 2, 9);
  s.house('motel', -2, -d / 2 + 6.5, w - 14, 9, 6, { o: { accent } });
  s.house('motel', -w / 2 + 6.5, 4, 26, 9, 3, { o: { accent } }, Math.PI / 2);
  s.house('kiosk', w / 2 - 7, d / 2 - 9, 9, 8, 3.4, { sign: 'OFFICE', o: { accent, glass: true } });
  s.parking(-2, -d / 2 + 15, 14, { full: 0.45 });
  s.parking(-w / 2 + 15.4, 5, 8, { full: 0.4, turn: Math.PI / 2 });
  s.put('pool', 11, 5, 0);
  s.fence('picket', [[5, 1], [17, 1], [17, 9.4], [5, 9.4], [5, 1]], 2.4);
  for (let k = 0; k < 4; k++) s.put('deckchair', 7 + k * 2.4, 8.6, Math.PI + 0.2);
  s.put('parasol', 15.6, 6);
  s.put('neonsign', w / 2 - 13, d / 2 - 2.6, 0, { label: name, v: 0 });
  s.put('dumpster', w / 2 - 3, -d / 2 + 4, 1.57);
  for (let k = 0; k < 3; k++) s.put('newsbox', w / 2 - 10 + k * 0.8, d / 2 - 13.6, Math.PI);
  for (const [x, z] of [[-w / 2 + 2, d / 2 - 3], [2, d / 2 - 4]] as [number, number][]) s.tree(o.dry ? 'palm' : 'oak', x, z, 0.75);
}

export function diner(s: Site, name = "DOTTIE'S", o: { gravel?: boolean } = {}): void {
  const w = 38,
    d = 34;
  s.yard(o.gravel ? 'gravel' : 'asphalt', 0, 0, w, d);
  drive(s, -8, d / 2, 8, o.gravel ? 'gravel' : 'asphalt');
  s.house('diner', 0, -d / 2 + 8, 20, 7.5, 3.4, { sign: name });
  s.parking(-2, d / 2 - 10, 11, { full: 0.55 });
  s.put('totem', w / 2 - 3, d / 2 - 2.5, 0, { label: name, v: 0 });
  s.put('dumpster', w / 2 - 3, -d / 2 + 3, 0.1);
  for (const x of [-13, 13]) {
    s.put('picnic', x, -d / 2 + 11, 0.2);
    s.put('parasol', x + 0.1, -d / 2 + 11);
  }
  s.put('aframe', 4, -d / 2 + 15, 0.2);
  s.put('newsbox', 3.4, -d / 2 + 12.6);
  s.put('bin', -3, -d / 2 + 13);
}

export function farm(s: Site, o: { crops?: number; tree?: string; silo?: number; dry?: boolean } = {}): void {
  s.yard('dirt', 0, 0, 58, 44);
  drive(s, 0, 22, 5, 'dirt', 90);
  s.house('barn', -15, -8, 13, 22, 5.6, {});
  s.house('house', 17, 6, 13, 9, 5.6, { wall: 'siding', color: '#e6e2d4' });
  s.house('hall', 14, -14, 22, 11, 4.6, { wall: 'ribbed', color: '#8f9a94', o: { gable: true } });
  for (let k = 0; k < (o.silo ?? 2); k++) s.put(k % 2 ? 'silo2' : 'silo', -25.5, -14 + k * 6.6);
  s.put('windmill', 27, -4, 0.6);
  s.put('tractor', -2, 6, 0.8, { v: 0 });
  s.put('htank', 1.5, -16, 0);
  for (let k = 0; k < 7; k++) s.put('hay', -6 + (k % 3) * 1.2, 1 + Math.floor(k / 3) * 0.7, 0.05 * k, { up: 0 });
  for (let k = 0; k < 4; k++) s.put('haybig', -24 + k * 2.2, 5.4, 0.1 * k);
  for (const [k, x, z] of [['drum4', 4, -5], ['pallet', 6, -4], ['crate', 7.6, -4.4], ['wheelie', 9, 12], ['picnic', 25, 14], ['swing', 27, 9]] as [string, number, number][]) s.put(k, x, z, 0.3);
  s.car(8, 8, 1.8);
  s.put('mailbox', 3.6, 25);
  for (const [x, z] of [[27, 17], [10, 18], [28, 1]] as [number, number][]) s.tree(o.tree ?? 'oak', x, z, 1.05);
  s.fence('railfence', [[-29, 22], [-3.4, 22]], 2.5);
  s.fence('railfence', [[3.4, 22], [29, 22], [29, -22], [-29, -22], [-29, 22]], 2.5);
  // Fields behind and beside, fenced.
  const n = o.crops ?? 3;
  const plots: [number, number, number, number][] = [[0, -62, 96, 72], [-66, 0, 66, 60], [66, 0, 66, 60], [-96, -66, 74, 60]];
  for (let k = 0; k < n; k++) {
    const [x, z, w, d] = plots[k]!;
    s.yard((['crop', 'field', 'crop', 'field'] as const)[k]!, x, z, w, d);
    s.fence('wirefence', [[x - w / 2 - 1, z - d / 2 - 1], [x + w / 2 + 1, z - d / 2 - 1], [x + w / 2 + 1, z + d / 2 + 1], [x - w / 2 - 1, z + d / 2 + 1], [x - w / 2 - 1, z - d / 2 - 1]], 4.8);
    if (k === 1) for (let q = 0; q < 9; q++) s.put('haybig', x + s.between(-w / 2 + 5, w / 2 - 5), z + s.between(-d / 2 + 5, d / 2 - 5), s.rnd() * 3);
  }
}

export function warehouse(s: Site, name: string, o: { w?: number; d?: number; color?: string; accent?: string; boxes?: number } = {}): void {
  const w = o.w ?? 70,
    d = o.d ?? 62;
  s.yard('concrete', 0, 0, w, d);
  drive(s, 0, d / 2, 10);
  const hw = w - 22,
    hd = d * 0.42;
  s.house('hall', -4, -d / 2 + hd / 2 + 2, hw, hd, 9.5, { sign: name, color: o.color, wall: 'ribbed', o: { docks: true, accent: o.accent ?? '#24507a' } });
  const doors = Math.max(1, Math.floor((hw - 3) / 8));
  for (let k = 0; k < doors; k++) if (s.rnd() > 0.42) s.put('trailer', -4 - hw / 2 + ((k + 0.5) * (hw - 3)) / doors + 0.4, -d / 2 + hd + 2 + 7.6, Math.PI, { v: k * 5 + 2 });
  s.put('rig', -w / 2 + 6, d / 2 - 8, 0.4, { v: 1 });
  s.put('rig', -w / 2 + 10, d / 2 - 8.6, 0.4, { v: 3 });
  s.put('forklift', 4, d / 2 - 14, 2.2);
  for (let k = 0; k < (o.boxes ?? 5); k++) for (let q = 0; q <= k % 2; q++) s.put('container', w / 2 - 4.5, -d / 2 + 6 + k * 2.7, 0, { up: q * 2.6, v: k * 3 + q });
  for (let k = 0; k < 12; k++) s.put(s.pick(['palletload', 'pallet', 'palletload', 'barrels', 'crate']), -w / 2 + 4 + (k % 4) * 1.6, -2 + Math.floor(k / 4) * 1.5 + d * 0.1, 0.06 * k);
  s.parking(w / 2 - 14, d / 2 - 5, 7, { full: 0.5 });
  s.put('portacabin', -10, d / 2 - 4, Math.PI);
  for (const x of [-w / 2 + 1, w / 2 - 1]) s.put('lamp2', x, d / 2 - 2, Math.PI / 2);
  s.fence('chain', [[-6, d / 2 + 0.6], [-w / 2 - 0.6, d / 2 + 0.6], [-w / 2 - 0.6, -d / 2 - 0.6], [w / 2 + 0.6, -d / 2 - 0.6], [w / 2 + 0.6, d / 2 + 0.6], [6, d / 2 + 0.6]], 2.4);
}

/** Rows of stacked containers with lanes between them. */
export function stacks(s: Site, cols: number, rows: number, o: { high?: number; crane?: boolean; gap?: number } = {}): void {
  const cw = 12.8,
    gap = o.gap ?? 14;
  for (let r = 0; r < rows; r++) {
    const z = (r - (rows - 1) / 2) * (2.55 * 4 + gap);
    for (let k = 0; k < cols; k++)
      for (let q = 0; q < 4; q++) {
        const x = (k - (cols - 1) / 2) * cw;
        const n = Math.max(0, Math.round((o.high ?? 3) * (0.35 + s.rnd() * 0.75)));
        for (let u = 0; u < n; u++) s.put('container40', x, z + (q - 1.5) * 2.55, u % 2 ? Math.PI : 0, { up: u * 2.6 });
      }
    s.line([[(-cols * cw) / 2, z - 6], [(cols * cw) / 2, z - 6]], 0.18, 'yellow');
    s.line([[(-cols * cw) / 2, z + 6], [(cols * cw) / 2, z + 6]], 0.18, 'yellow');
    if (o.crane && r % 2 === 0) s.put('rtg', ((s.rnd() - 0.5) * cols * cw) / 2, z, Math.PI / 2, { v: 0 });
  }
}

/** Concrete frame going up, with crane, diggers and mud. */
export function construction(s: Site, o: { w?: number; d?: number; floors?: number; fence?: boolean } = {}): void {
  const w = o.w ?? 54,
    d = o.d ?? 44;
  s.yard('dirt', 0, 0, w, d);
  drive(s, w / 2 - 8, d / 2, 7, 'dirt');
  const fw = 22,
    fd = 16,
    n = o.floors ?? 4;
  const y = s.ground(-6, -4);
  for (let f = 0; f <= n; f++) {
    const top = f === n;
    const ww = top ? fw * 0.55 : fw;
    const [x, z] = s.p(-6 - (top ? fw * 0.22 : 0), -4);
    s.c.prop({ kind: 'plate', cx: x, cz: z, cy: y + f * 3.4 + 0.05, sx: ww, sy: 0.3, sz: fd, yaw: s.yaw });
    if (f < n) for (const a of [-1, -0.33, 0.33, 1]) for (const b of [-1, 0, 1]) {
      const [px, pz] = s.p(-6 + a * (fw / 2 - 0.5), -4 + b * (fd / 2 - 0.5));
      s.c.prop({ kind: 'plate', cx: px, cz: pz, cy: y + f * 3.4 + 1.7, sx: 0.5, sy: 3.4, sz: 0.5, yaw: s.yaw });
    }
  }
  s.put('towercrane', 11, -10, 0.7);
  s.put('excavator', 14, 8, 2.4, { v: 0 });
  s.put('dozer', 4, 14, 1.2);
  s.put('mixer', w / 2 - 8, -d / 2 + 9, 0.2);
  s.put('portacabin', -w / 2 + 5, d / 2 - 4, 0);
  s.put('portacabin', -w / 2 + 5, d / 2 - 4, 0, { up: 2.8 });
  s.put('pipes', -w / 2 + 6, 4, 0.1);
  for (let k = 0; k < 3; k++) s.put('bigpipe', -w / 2 + 5 + k * 3.4, -d / 2 + 4, 0.02 * k);
  s.put('spools', 0, d / 2 - 5, 0.6);
  s.put('spools', 2.4, d / 2 - 6, 1.4);
  for (let k = 0; k < 10; k++) s.put(s.pick(['palletload', 'pallet', 'barrels', 'drum', 'cone', 'barricade']), s.between(-2, w / 2 - 12), s.between(7, d / 2 - 3), s.rnd() * 3);
  s.put('rock', w / 2 - 6, 2, 0.4, { s: 0.7 });
  if (o.fence !== false) s.fence('chain', [[w / 2 - 12, d / 2 + 0.5], [-w / 2 - 0.5, d / 2 + 0.5], [-w / 2 - 0.5, -d / 2 - 0.5], [w / 2 + 0.5, -d / 2 - 0.5], [w / 2 + 0.5, d / 2 + 0.5], [w / 2 - 4, d / 2 + 0.5]], 2.4);
}

export function churchyard(s: Site, style: 'church' | 'chapel' = 'church', o: { tree?: string; wall?: string; color?: string } = {}): void {
  s.yard('lawn', 0, 0, 40, 46);
  s.yard('gravel', 0, 15, 3.4, 18, 0, 0.012);
  s.house(style, 0, -4, 11, 20, 6.4, { wall: o.wall, color: o.color });
  for (let r = 0; r < 4; r++) for (let k = 0; k < 5; k++) if (s.rnd() > 0.2) s.put('gravestones', 9.6 + k * 2, -16 + r * 4.4, s.between(-0.08, 0.08));
  s.fence('stonewall', [[-3, 22.6], [-19.6, 22.6], [-19.6, -22.6], [19.6, -22.6], [19.6, 22.6], [3, 22.6]], 4);
  for (const [x, z] of [[-14, 14], [-15, -14], [14, 15], [-13, 0]] as [number, number][]) s.tree(o.tree ?? 'oak', x, z, 1.1);
  for (const x of [-3.4, 3.4]) s.put('bench', x, 12, x < 0 ? Math.PI / 2 : -Math.PI / 2);
  s.put('oldlamp', 3, 21);
  s.put('oldlamp', -3, 21);
}

/** Town square: paving, fountain, trees in rows, benches, a market. */
export function square(s: Site, w: number, d: number, o: { paving?: 'setts' | 'pavers' | 'flags'; tree?: string; centre?: 'fountain' | 'statue' | 'gazebo'; market?: number } = {}): void {
  s.yard(o.paving ?? 'pavers', 0, 0, w, d);
  s.put(o.centre ?? 'fountain', 0, 0);
  s.circle(0, 0, 6.4, 0.3, 'white');
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 6.283 + 0.39;
    s.put('bench', Math.sin(a) * 7.6, Math.cos(a) * 7.6, a + Math.PI);
    if (k % 2) s.put('planter', Math.sin(a) * 9.8, Math.cos(a) * 9.8, a);
  }
  const nx = Math.floor((w - 8) / 8);
  for (let k = 0; k <= nx; k++)
    for (const e of [-1, 1]) {
      const x = -w / 2 + 4 + (k * (w - 8)) / nx;
      if (Math.abs(x) > 5) s.tree(o.tree ?? 'birch', x, e * (d / 2 - 2.6), 0.75);
      if (k % 2 === 0) s.put('oldlamp', x + 4, e * (d / 2 - 1.4));
    }
  for (let k = 0; k < (o.market ?? 6); k++) s.put('stall', (k % 2 ? 1 : -1) * (12 + Math.floor(k / 4) * 5), -d / 2 + 8 + (Math.floor(k / 2) % 3) * 5, k % 2 ? -Math.PI / 2 : Math.PI / 2);
  for (const x of [-1, 1]) for (let k = 0; k < 3; k++) {
    s.put('cafe', x * (w / 2 - 6) + s.between(-1, 1), d / 2 - 8 - k * 3.4, s.rnd() * 6);
    s.put('parasol', x * (w / 2 - 6), d / 2 - 8 - k * 3.4);
  }
  s.put('phone', -w / 2 + 2, 0, Math.PI / 2);
  for (const e of [-1, 1]) s.put('bin', e * 10, d / 2 - 4);
}

/** Town park: lawns between paved walks, a bandstand in the middle, tree-lined edges, flower beds, a playground. */
export function park(s: Site, w: number, d: number, o: { tree?: string[]; centre?: 'fountain' | 'statue' | 'gazebo'; paving?: 'pavers' | 'flags' | 'gravel'; market?: number } = {}): void {
  const pave = o.paving ?? 'pavers',
    trees = o.tree ?? ['autumn', 'oak'];
  s.yard('lawn', 0, 0, w, d);
  for (const e of [-1, 1]) {
    s.yard(pave, 0, e * (d / 2 - 2.5), w, 5);
    s.yard(pave, e * (w / 2 - 2), 0, 4, d - 10);
  }
  s.yard(pave, 0, 0, 4.4, d - 9);
  s.yard(pave, 0, 0, w - 7, 4.4);
  s.yard(pave, 0, 0, 21, 21);
  s.yard(pave, 0, 0, 21, 21, Math.PI / 4);
  s.put(o.centre ?? 'gazebo', 0, 0);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 6.283 + 0.39;
    s.put(k % 2 ? 'bench' : 'planter', Math.sin(a) * 9.4, Math.cos(a) * 9.4, a + (k % 2 ? Math.PI : 0));
  }
  // Walks: a tree, a lamp and a bench in turn, on both sides.
  const walk = (x0: number, z0: number, x1: number, z1: number) => {
    const l = Math.hypot(x1 - x0, z1 - z0),
      n = Math.max(2, Math.round(l / 7));
    const a = Math.atan2(-(z1 - z0), x1 - x0);
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n,
        z = z0 + ((z1 - z0) * k) / n;
      if (k % 2 === 0) s.tree(s.pick(trees), x, z, s.between(0.7, 0.95));
      else if (k % 4 === 1) s.put('oldlamp', x, z);
      else s.put('bench', x, z, a + (z0 === z1 ? (z > 0 ? Math.PI : 0) : x > 0 ? 0 : Math.PI));
    }
  };
  for (const e of [-1, 1]) {
    walk(-w / 2 + 7, e * (d / 2 - 6.6), w / 2 - 7, e * (d / 2 - 6.6));
    walk(e * (w / 2 - 5.6), -d / 2 + 12, e * (w / 2 - 5.6), d / 2 - 12);
    for (const f of [-1, 1]) {
      walk(e * 4, f * 15, e * 4, f * (d / 2 - 12));
      s.fence('hedge', [[e * 14, f * 4.2], [e * (w / 2 - 9), f * 4.2]], 4);
      // Loose clumps on the open grass.
      for (let k = 0; k < 2; k++) s.tree(s.pick(trees), e * s.between(w * 0.16, w * 0.33), f * s.between(d * 0.18, d * 0.36), s.between(0.8, 1.15));
    }
  }
  // One quarter for children, one for picnics.
  s.yard('sand', w / 4, d / 4, 13, 11);
  s.put('swing', w / 4 - 3, d / 4, 0.2);
  s.put('slide', w / 4 + 3.4, d / 4 + 1, 1.2);
  for (let k = 0; k < 4; k++) s.put('picnic', -w / 4 + (k % 2) * 6 - 3, d / 4 + (k >> 1) * 5 - 2, s.rnd() * 3);
  for (let k = 0; k < (o.market ?? 0); k++) s.put('stall', -w / 2 + 8 + ((w - 16) * k) / Math.max(1, (o.market ?? 1) - 1), -d / 2 + 2.6, 0);
  for (const e of [-1, 1]) s.put('bin', e * 5, d / 2 - 5);
}

/** Hard court with a high fence round it: a goal at each end. */
export function court(s: Site, w = 18, d = 32): void {
  s.yard('asphalt', 0, 0, w + 2, d + 2);
  s.line([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2]], 0.1);
  s.line([[-w / 2, 0], [w / 2, 0]], 0.1);
  s.circle(0, 0, 2.6, 0.1, 'white');
  for (const e of [-1, 1]) s.put('goal', 0, e * (d / 2 - 0.6), e > 0 ? Math.PI : 0);
  s.fence('chainhigh', [[-w / 2 - 1, d / 2 + 1], [-w / 2 - 1, -d / 2 - 1], [w / 2 + 1, -d / 2 - 1], [w / 2 + 1, d / 2 + 1]], 2.4);
  for (const e of [-1, 1]) s.put('lamp2', e * (w / 2 + 2.2), 0, Math.PI / 2);
}

/** Allotments: small beds, sheds and hedges. */
export function allotments(s: Site, cols: number, rows: number): void {
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = (i - (cols - 1) / 2) * 13,
        z = (j - (rows - 1) / 2) * 15;
      s.yard(s.rnd() > 0.4 ? 'crop' : 'field', x, z + 1.5, 9, 8);
      if (s.rnd() > 0.3) s.house('cabin', x - 2.4, z - 5, 3.4, 2.6, 2.3, { color: s.pick(['#6d8a6a', '#8a5a3c', '#5d7486', '#b9ad8f']) });
      if (s.rnd() > 0.5) s.put(s.pick(['barrels', 'crate', 'gnome', 'pallet']), x + 2.6, z - 4.6, s.rnd() * 6);
    }
  const w = cols * 13 + 1,
    d = rows * 15 + 1;
  s.fence('hedge', [[2.6, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2], [-w / 2, d / 2], [-2.6, d / 2]], 4);
}

/** Trees at random over a rectangle, clear of whatever is there already. */
export function grove(s: Site, w: number, d: number, n: number, kinds: string[], size: [number, number] = [0.75, 1.2]): void {
  const { hf, map } = s.c;
  for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
    const lx = (s.rnd() - 0.5) * w,
      lz = (s.rnd() - 0.5) * d;
    const [x, z] = s.p(lx, lz);
    if (map.taken[Math.round((z - hf.z0) / hf.cell) * (hf.n + 1) + Math.round((x - hf.x0) / hf.cell)] || s.c.onRoad(x, z, 4)) continue;
    s.tree(s.pick(kinds), lx, lz, s.between(...size));
    k++;
  }
}

export function schoolGrounds(s: Site, name: string): void {
  s.yard('lawn', 0, 0, 96, 84);
  s.yard('asphalt', 0, 31, 92, 18);
  s.yard('concrete', 0, 4, 60, 12, 0, 0.008);
  drive(s, -34, 41, 7);
  drive(s, 34, 41, 7);
  s.house('school', 0, 10, 62, 14, 7.6, { sign: name });
  s.put('flagpole', 10, 23.6);
  for (let k = 0; k < 3; k++) s.put('schoolbus', -26 + k * 14, 35.6, -Math.PI / 2);
  s.parking(22, 27.4, 10, { full: 0.5 });
  // Sports field.
  const z = -20;
  s.line([[-32, z - 16], [32, z - 16], [32, z + 16], [-32, z + 16]], 0.12, 'white', { closed: true });
  s.line([[0, z - 16], [0, z + 16]], 0.12);
  s.circle(0, z, 5, 0.12);
  s.put('goal', -32, z, Math.PI / 2);
  s.put('goal', 32, z, -Math.PI / 2);
  s.put('bleachers', 0, z - 19.6, 0);
  s.put('scoreboard', 40, z - 8, -Math.PI / 2, { label: 'HOME 21|AWAY 14' });
  for (const x of [-38, 38]) s.put('mast', x, z + 18, x < 0 ? 2.4 : -2.4, { s: 0.7 });
  // Playground.
  s.yard('sand', -39, 6, 14, 14);
  s.put('swing', -41, 4);
  s.put('slide', -36, 8, 0.6);
  s.fence('chain', [[-47.6, 41], [-47.6, -41.6], [47.6, -41.6], [47.6, 41]], 2.4);
  for (const x of [-44, -20, 20, 44]) s.tree('oak', x, -38, 0.95);
}

export function sawmill(s: Site): void {
  s.yard('dirt', 0, 0, 78, 56);
  drive(s, 0, 28, 9, 'dirt');
  s.house('hall', -12, -14, 36, 16, 7.5, { sign: 'LARCH & CO TIMBER', wall: 'clad', color: '#7f8f86', o: { gable: true, accent: '#2f5a40' } });
  s.house('hall', 22, -18, 20, 12, 5.5, { wall: 'boards', color: '#8a6a4a', o: { gable: true } });
  for (let k = 0; k < 8; k++) for (let q = 0; q < 2; q++) s.put('logpile', -31 + k * 6.6 + (k > 3 ? 7 : 0), 12 + q * 4.4, 0);
  for (let k = 0; k < 6; k++) s.put('log', 28 + (k % 2) * 4.6, 2 + k * 0.8, 0.1 * (k % 3));
  s.put('excavator', 14, 2, 1.1, { v: 1 });
  s.put('rig', 31, 18, 0.3, { v: 2 });
  s.put('chimney', 34, -24, 0, { s: 0.5 });
  s.put('silo', 6, -25);
  s.put('forklift', 2, 0, 0.6);
  for (let k = 0; k < 14; k++) s.put(s.pick(['pallet', 'palletload', 'crate', 'barrels']), 8 + (k % 5) * 1.8, -8 + Math.floor(k / 5) * 1.7, 0.05 * k);
  s.put('portacabin', -33, -4, Math.PI / 2);
  for (const x of [-37, 37]) s.put('lamp2', x, 24, Math.PI / 2);
}

export function campground(s: Site, name: string, o: { tree?: string } = {}): void {
  s.yard('dirt', 0, 0, 5, 64);
  s.yard('dirt', 0, 0, 58, 5, 0, 0.004);
  drive(s, 0, 32, 5, 'dirt', 60);
  s.put('archway', 0, 30, 0, { label: name });
  s.house('cabin', -11, 23, 9, 7, 2.8, { sign: 'OFFICE' }, 0.3);
  let k = 0;
  for (const z of [-24, -12, 12, -30])
    for (const x of [-22, -10, 10, 22]) {
      if (Math.abs(z) < 4 || (z > 8 && x === -10)) continue;
      const q = s.at(x + s.between(-1.5, 1.5), z + s.between(-1.5, 1.5), s.rnd() * 6);
      q.yard('dirt', 0, 0, 9, 8);
      const kind = k++ % 3;
      if (kind === 0) q.put('camper', -1.5, 0, 0.2);
      else if (kind === 1) {
        q.put('tent', -2, 0.4, 0.4);
        q.put('tent', 2, -1.6, -0.6);
      } else q.put('caravan', -1.6, 0, 0.1);
      if (kind !== 2) q.car(3.4, 2.2, 0.3);
      q.put('campfire', 1.2, 2.8);
      q.put('picnic', 1.6, 0.4, 0.8);
      q.put('bench', 2.6, 3.6, 2.4);
      s.tree(o.tree ?? 'spruce', x + 6, z + 4, 0.9);
    }
  s.put('canoerack', -4.4, 8, 0.4);
  s.put('bin', 3.4, 5);
  s.put('oldlamp', 3.4, 26);
}

/** Jetties with boats: the site stands on the shore and looks out over the water (+z). */
export function marina(s: Site, o: { piers?: number; len?: number; big?: boolean; water: number } = { water: 0 }): void {
  const y = o.water + 0.75;
  const n = o.piers ?? 3,
    len = o.len ?? 36;
  for (let k = 0; k < n; k++) {
    const x = (k - (n - 1) / 2) * 22;
    for (let z = 0; z < len; z += 4) s.put('jetty', x, z, 0, { y });
    for (let z = 7; z < len - 2; z += o.big ? 9 : 6)
      for (const e of [-1, 1]) {
        if (s.rnd() < 0.16) continue;
        const big = o.big && s.rnd() > 0.35;
        const [wx, wz] = s.p(x + e * 6, z);
        if (s.c.hf.height(wx, wz) > o.water - 0.5) continue;
        s.put(big ? 'yacht' : 'boat', x + e * (big ? 7.8 : 4.6), z, (e * Math.PI) / 2, { y: o.water - (big ? 0.5 : 0.38) });
      }
    s.put('lifebuoy', x + 0.9, 3, 0, { y: y + 0.08 });
    for (let z = 6; z < len; z += 14) s.put('oldlamp', x - 0.95, z, 0, { y: y + 0.08, s: 0.8 });
  }
}
/** Walk from a point towards the water; returns where the ground meets it. */
export function shore(c: BuildCtx, x: number, z: number, dx: number, dz: number, level = 0.5): { x: number; z: number; yaw: number } {
  const l = Math.hypot(dx, dz);
  for (let k = 0; k < 400 && c.hf.height(x, z) > c.hf.water + level; k++) {
    x += dx / l;
    z += dz / l;
  }
  return { x, z, yaw: Math.atan2(dx, dz) };
}

/** Quay wall along straight stretches (world points), its top just above the ground behind it. */
export function quay(c: BuildCtx, pts: [number, number][], top: number, foot = -3, color = '#8d8a80'): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!,
      [bx, bz] = pts[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az),
      n = Math.max(1, Math.round(len / 24));
    const yaw = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      c.prop({ kind: 'plate', cx: ax + (bx - ax) * t, cz: az + (bz - az) * t, cy: (top + foot) / 2, sx: len / n + 0.02, sy: top - foot, sz: 3.4, yaw, color });
    }
  }
}

export function junkyard(s: Site, name = "OTTO'S SCRAP"): void {
  s.yard('dirt', 0, 0, 62, 48);
  drive(s, 0, 24, 7, 'dirt');
  for (let r = 0; r < 4; r++) for (let k = 0; k < 9; k++) {
    if (r === 1 && k > 2 && k < 6) continue;
    const x = -26 + k * 6 + s.between(-0.5, 0.5),
      z = -18 + r * 9 + s.between(-0.5, 0.5);
    if (Math.abs(x) < 4 && z > 0) continue;
    s.put(s.rnd() > 0.45 ? 'wreckpile' : 'wreck', x, z, s.between(-0.2, 0.2) + (r % 2 ? Math.PI / 2 : 0));
  }
  s.put('excavator', 2, -8, 0.8, { v: 1 });
  s.house('hall', 22, 14, 14, 9, 4.6, { sign: name, wall: 'rust', o: { gable: true } });
  for (let k = 0; k < 9; k++) s.put('tyres', -20 + (k % 5) * 0.8, 17 + Math.floor(k / 5) * 0.8);
  for (let k = 0; k < 4; k++) s.put('barrels', -12 + k * 1.4, 19);
  s.fence('slatfence', [[-4.6, 24.4], [-31.4, 24.4], [-31.4, -24.4], [31.4, -24.4], [31.4, 24.4], [4.6, 24.4]], 2.4);
}

export function trailerPark(s: Site, name: string): void {
  s.yard('gravel', 0, 0, 74, 52);
  drive(s, 0, 26, 7, 'gravel');
  s.put('archway', 0, 24, 0, { label: name });
  for (const z of [-19, -5, 9]) for (const x of [-25, -8.5, 8.5, 25]) {
    if (z === 9 && Math.abs(x) < 10) continue;
    s.put('mobilehome', x, z, 0);
    if (s.rnd() > 0.35) s.car(x - 2, z + 5.2, Math.PI / 2 + s.between(-0.1, 0.1));
    for (let k = 0; k < 3; k++) s.put(s.pick(['grill', 'gnome', 'deckchair', 'bin', 'propane', 'picnic', 'tyres', 'parasol']), x + s.between(1, 5), z + s.between(3.4, 5), s.rnd() * 6);
  }
  s.put('caravan', -2, 10, 1.3);
  for (const x of [-34, 34]) s.put('lamp', x, 0, x < 0 ? Math.PI / 2 : -Math.PI / 2);
}

/** Poles with solar panels in rows. */
export function solarFarm(s: Site, cols: number, rows: number): void {
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) s.put('solar', (k - (cols - 1) / 2) * 8.4, (r - (rows - 1) / 2) * 7.5, 0);
  s.put('transformer', (cols * 8.4) / 2 + 6, 0);
  s.put('cabinet', (cols * 8.4) / 2 + 6, 4);
  s.fence('chain', [[(-cols * 8.4) / 2 - 3, (rows * 7.5) / 2 + 2], [(cols * 8.4) / 2 + 10, (rows * 7.5) / 2 + 2], [(cols * 8.4) / 2 + 10, (-rows * 7.5) / 2 - 2], [(-cols * 8.4) / 2 - 3, (-rows * 7.5) / 2 - 2], [(-cols * 8.4) / 2 - 3, (rows * 7.5) / 2 + 2]], 2.4);
}
export function substation(s: Site): void {
  s.yard('gravel', 0, 0, 36, 28);
  for (const x of [-9, 0, 9]) s.put('transformer', x, -4);
  for (const x of [-12, -4, 4, 12]) s.put('cabinet', x, 6);
  s.house('hall', 0, -10.4, 12, 5, 3.4, { wall: 'brick', color: '#9a6a50' });
  s.fence('chainhigh', [[-18, 14], [18, 14], [18, -14], [-18, -14], [-18, 14]], 2.4);
  s.put('plate', 0, 14.6, 0, { v: 3, label: 'DANGER|HIGH VOLTAGE' });
}

/** Wagons standing on a railway, from fraction `at`, one after another. */
export function train(c: BuildCtx, road: number, at: number, cars: string[], dir: 1 | -1 = 1): void {
  const LEN: Record<string, number> = { loco: 18.4, boxcar: 16, hopper: 14.4, tankcar: 15, flatcar: 17.4 };
  const r = c.map.roads[road]!;
  let s = at * r.s[r.n - 1]!;
  cars.forEach((k, q) => {
    const L = LEN[k] ?? 16;
    const m = Math.max(1, Math.min(r.n - 2, Math.round((s + dir * (L / 2)) / 2)));
    const a = along(c, road, m, 0);
    const p0 = r.y[Math.max(0, m - 3)]!,
      p1 = r.y[Math.min(r.n - 1, m + 3)]!;
    const pitch = Math.atan2(p1 - p0, 12) * dir;
    new Site(c, a.x, a.z, a.yaw + (dir < 0 ? Math.PI : 0)).put(k, 0, 0, 0, { y: a.y + 0.34, pitch, v: q * 5 + Math.floor(c.rnd() * 7) });
    s += dir * L;
  });
}
/** Where a railway runs into the hillside at the end of the map. */
export function portals(c: BuildCtx, rail: number): void {
  const r = c.map.roads[rail]!;
  for (const e of [0, r.n - 1]) {
    const p = along(c, rail, e, 0);
    new Site(c, p.x, p.z, p.yaw + (e ? 0 : Math.PI)).put('portal', 0, 0, 0, { y: p.y });
  }
}
/** Lights and warnings where a road meets the railway on the level. */
export function crossings(c: BuildCtx, rail: number): void {
  const q = c.map.roads[rail]!;
  c.map.roads.forEach((r, ri) => {
    if (ri === rail || r.def.kind === 'rail') return;
    let last = -99;
    for (let i = 0; i < r.n; i++) {
      if (i - last < 20 || r.bridge[i]) continue;
      for (let j = 0; j < q.n; j++) {
        if (q.bridge[j] || (q.x[j]! - r.x[i]!) ** 2 + (q.z[j]! - r.z[i]!) ** 2 > 3) continue;
        last = i;
        for (const e of [-1, 1]) {
          // Clear of the rails, also where the road crosses them at a slant.
          let p = along(c, ri, i + e * 4, -e * (r.halfW + 1.3));
          for (let k = 5; k < 14; k++) {
            const o = p;
            if (!q.x.some((x, u) => (x - o.x) ** 2 + (q.z[u]! - o.z) ** 2 < 12)) break;
            p = along(c, ri, i + e * k, -e * (r.halfW + 1.3));
          }
          new Site(c, p.x, p.z, p.yaw + (e > 0 ? Math.PI : 0)).put('crossing', 0, 0);
          const w = along(c, ri, i + e * 45, -e * (r.halfW + 1.4));
          new Site(c, w.x, w.z, w.yaw + (e > 0 ? Math.PI : 0)).put('sign', 0, 0, 0, { label: 'warn:train' });
        }
        break;
      }
    }
  });
}

/** Towers, main cables and hangers for the stretch of a bridge between two fractions. */
export function suspension(c: BuildCtx, road: number, from: number, to: number, o: { v?: number; side?: number } = {}): void {
  const r = c.map.roads[road]!;
  const [i0, i1] = span(c, road, from, to);
  const len = i1 - i0;
  const ta = i0 + Math.round(len * 0.22),
    tb = i1 - Math.round(len * 0.22);
  const lat0 = 10.6;
  for (const i of [ta, tb]) {
    const p = along(c, road, i, 0);
    new Site(c, p.x, p.z, p.yaw).put('bridgetower', 0, 0, 0, { v: o.v ?? 0, y: p.y - 16.5 });
  }
  const top = 45.6;
  for (const s of [-1, 1]) {
    const pt = (i: number, h: number): [number, number, number] => {
      const p = along(c, road, i, s * lat0);
      return [p.x, r.y[Math.max(0, Math.min(r.n - 1, i))]! + h, p.z];
    };
    const main = Math.hypot(r.x[tb]! - r.x[ta]!, r.z[tb]! - r.z[ta]!);
    c.map.wires.push({ a: pt(ta, top), b: pt(tb, top), sag: top - 3, thick: 0.42 });
    c.map.wires.push({ a: pt(i0, 0.6), b: pt(ta, top), sag: 5, thick: 0.42 });
    c.map.wires.push({ a: pt(tb, top), b: pt(i1, 0.6), sag: 5, thick: 0.42 });
    for (let i = ta + 6; i < tb - 3; i += 6) {
      const t = ((i - ta) * 2) / main;
      c.map.wires.push({ a: pt(i, 0), b: pt(i, top - (top - 3) * 4 * t * (1 - t)), sag: 0, thick: 0.1 });
    }
    for (let i = i0 + 8; i < ta - 4; i += 7) {
      const t = (i - i0) / (ta - i0);
      c.map.wires.push({ a: pt(i, 0), b: pt(i, 0.6 + (top - 0.6) * t - 20 * t * (1 - t)), sag: 0, thick: 0.1 }, { a: pt(i1 - (i - i0), 0), b: pt(i1 - (i - i0), 0.6 + (top - 0.6) * t - 20 * t * (1 - t)), sag: 0, thick: 0.1 });
    }
  }
}

/** Something every `gap` metres beside a road, facing the traffic of its side. */
export function lineUp(c: BuildCtx, road: number, from: number, to: number, gap: number, off: number, kind: string, o: { sides?: (1 | -1)[]; face?: 'traffic' | 'road'; label?: string; jitter?: number; s?: number } = {}): void {
  const r = c.map.roads[road]!;
  const [i0, i1] = span(c, road, from, to);
  const step = Math.max(1, Math.round(gap / 2));
  for (const side of o.sides ?? ([1, -1] as const))
    for (let i = i0 + (side > 0 ? 0 : step >> 1); i <= i1; i += step) {
      if (r.bridge[Math.min(r.n - 1, i)]) continue;
      const p = along(c, road, i, side * (r.halfW + off + (o.jitter ? c.rnd() * o.jitter : 0)));
      const s = new Site(c, p.x, p.z, o.face === 'road' ? p.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2) : p.yaw + (side > 0 ? 0 : Math.PI));
      if (c.onRoad(p.x, p.z, 1.2) || c.map.taken[Math.round((p.z - c.hf.z0) / c.hf.cell) * (c.hf.n + 1) + Math.round((p.x - c.hf.x0) / c.hf.cell)]) continue;
      s.put(kind, 0, 0, 0, { label: o.label, s: o.s });
    }
}
/** One sign beside a road for traffic going up (dir 1) or down it. */
export function signAt(c: BuildCtx, road: number, at: number, dir: 1 | -1, kind: string, label: string, off = 2.6): void {
  const r = c.map.roads[road]!;
  let i = Math.round(at * (r.n - 1));
  // Off bridges, and out of side roads.
  for (let k = 0; k < 60; k++) {
    const q = along(c, road, i, dir * (r.halfW + off));
    if (!r.bridge[Math.max(0, Math.min(r.n - 1, i))] && !c.map.roads.some((o, oi) => oi !== road && o.def.kind !== 'rail' && onOther(c, new Site(c, q.x, q.z), oi, 1))) break;
    i -= dir * 3;
  }
  const p = along(c, road, i, dir * (r.halfW + off));
  new Site(c, p.x, p.z, p.yaw + (dir > 0 ? 0 : Math.PI)).put(kind, 0, 0, 0, { label });
}
/** Fence, wall or hedge that follows a road. */
export function fenceAlong(c: BuildCtx, road: number, from: number, to: number, side: 1 | -1, off: number, kind: string, len = 2.4): void {
  const r = c.map.roads[road]!;
  const [i0, i1] = span(c, road, from, to);
  let px = NaN,
    pz = NaN;
  for (let i = i0; i <= i1; i++) {
    const p = along(c, road, i, side * (r.halfW + off));
    const d = Math.hypot(p.x - px, p.z - pz);
    if (d < len) continue;
    if (d < len * 1.9 && !c.onRoad((p.x + px) / 2, (p.z + pz) / 2, 1) && !r.bridge[Math.min(r.n - 1, i)]) {
      const s = new Site(c, (p.x + px) / 2, (p.z + pz) / 2, Math.atan2(-(p.z - pz), p.x - px));
      const y = Math.min(c.hf.height(p.x, p.z), c.hf.height(px, pz));
      if (free(s, len * 0.5, 0.3, 0)) s.put(kind, 0, 0, 0, { s: Math.max(1, d / len), y: Math.max(y, s.ground() - 0.25) });
    }
    px = p.x;
    pz = p.z;
  }
}
/** Loose scatter over the country, clear of roads and yards. */
export function scatter(c: BuildCtx, kind: string, n: number, where: (x: number, z: number, h: number) => boolean, o: { s?: [number, number]; tint?: string; margin?: number } = {}): void {
  const H = c.hf.size / 2 - 30;
  for (let k = 0, tries = 0; k < n && tries < n * 30; tries++) {
    const x = (c.rnd() * 2 - 1) * H,
      z = (c.rnd() * 2 - 1) * H;
    const h = c.hf.height(x, z);
    const u = c.map.taken[Math.round((z - c.hf.z0) / c.hf.cell) * (c.hf.n + 1) + Math.round((x - c.hf.x0) / c.hf.cell)];
    if (u || h < c.hf.water + 0.3 || c.onRoad(x, z, o.margin ?? 6) || !where(x, z, h)) continue;
    const [a, b] = o.s ?? [0.7, 1.3];
    new Site(c, x, z, c.rnd() * 6.283).put(kind, 0, 0, 0, { s: a + (b - a) * c.rnd(), tint: o.tint });
    k++;
  }
}
/** Crosswalk over a road at sample fraction `at`. */
export function zebra(c: BuildCtx, road: number, at: number, w = 3): void {
  const r = c.map.roads[road]!;
  const i = Math.round(at * (r.n - 1));
  const p = along(c, road, i, 0);
  const s = new Site(c, p.x, p.z, p.yaw);
  const n = Math.floor((r.halfW * 2 - 0.6) / 0.95);
  for (let k = 0; k < n; k++) {
    const x = (k - (n - 1) / 2) * 0.95;
    s.line([[x, -w / 2], [x, w / 2]], 0.46, 'white');
  }
  for (const e of [-1, 1]) s.line([[-e * 0.2, e * (w / 2 + 1.4)], [-e * (r.halfW - 0.3), e * (w / 2 + 1.4)]], 0.3, 'white');
}
/** Stop lines, crosswalks and traffic lights where two roads cross. */
export function junction(c: BuildCtx, a: number, b: number, o: { lights?: boolean } = {}): void {
  const A = c.map.roads[a]!,
    B = c.map.roads[b]!;
  let bd = 1e9,
    ia = 0,
    ib = 0;
  for (let i = 0; i < A.n; i++) for (let j = 0; j < B.n; j++) {
    const d = (A.x[i]! - B.x[j]!) ** 2 + (A.z[i]! - B.z[j]!) ** 2;
    if (d < bd) {
      bd = d;
      ia = i;
      ib = j;
    }
  }
  if (bd > 100) return;
  for (const [R, ri, i, o2] of [[A, a, ia, B], [B, b, ib, A]] as const)
    for (const e of [-1, 1]) {
      const k = i + e * Math.round((o2.halfW + 4) / 2);
      if (k < 4 || k > R.n - 5) continue;
      zebra(c, ri, k / (R.n - 1), 2.6);
      if (o.lights) {
        // Beyond the crossing, over the lanes that come towards it.
        const p = along(c, ri, i + e * Math.round((o2.halfW + 2.2) / 2), e * (R.halfW + 1));
        const q = new Site(c, p.x, p.z, p.yaw + (e > 0 ? Math.PI : 0) + Math.PI);
        // Not in the mouth of a third road.
        if (!c.map.roads.some((_, k2) => k2 !== a && k2 !== b && onOther(c, q, k2, 1.2))) q.put('signal', 0, 0, 0);
      }
    }
}

/** Concrete ramp a car can take off from: rises along −z of the site. */
export function ramp(s: Site, lx: number, lz: number, len: number, pitch: number, w = 5, turn = 0, color?: string): void {
  const t = 4;
  const [x, z] = s.p(lx, lz);
  const y = s.ground(lx, lz);
  s.c.prop({ kind: 'ramp', cx: x, cy: y + (len / 2) * Math.sin(pitch) - t / 2 / Math.cos(pitch) + 0.02, cz: z, sx: w, sy: t, sz: len, pitch, yaw: s.yaw + turn, color });
}

/** Grown-up city block: pavement all round, buildings along the edges, a yard in the middle. */
export function cityBlock(s: Site, w: number, d: number, o: { h: [number, number]; mix: Style[]; names?: string[]; plaza?: boolean; tree?: string }): void {
  s.yard('flags', 0, 0, w, d, 0, 0.03);
  const names = o.names ?? CITY;
  const place = (style: Style, x: number, z: number, bw: number, bd: number, turn: number) => {
    let h = s.between(o.h[0], o.h[1]);
    if (style === 'shop') h = Math.min(h, s.pick([8, 11, 14.5]));
    if (style === 'flats') h = Math.min(h, s.between(13, 26));
    if (style === 'office') h = Math.min(h, s.between(12, 30));
    s.house(style, x, z, bw, bd, h, { sign: style === 'shop' || style === 'tower' ? s.pick(names) : undefined, o: style === 'office' ? { strip: s.rnd() > 0.5 } : {} }, turn);
  };
  const e = 3.4;
  const bd = Math.min(18, (d - e * 2) * 0.42);
  // Two long fronts, then the short ends between them.
  for (const f of [1, -1]) {
    let x = -w / 2 + e;
    while (x < w / 2 - e - 8) {
      const style = s.pick(o.mix);
      let bw = style === 'tower' ? s.between(18, 26) : style === 'office' ? s.between(18, 30) : s.between(9, 15);
      if (x + bw > w / 2 - e - 7) bw = w / 2 - e - x;
      const deep = style === 'tower' ? Math.min(22, (d - e * 2) * 0.46) : bd;
      place(style, x + bw / 2, f * (d / 2 - e - deep / 2), bw, deep, f > 0 ? 0 : Math.PI);
      x += bw + (s.rnd() > 0.8 ? 3 : 0.05);
    }
  }
  const mid = d - e * 2 - bd * 2 - 8;
  if (mid > 14) {
    s.yard('asphalt', 0, 0, w - e * 2 - 4, mid, 0, 0.02);
    s.parking(0, 0, Math.floor((w - 20) / 2.7), { full: 0.6 });
    for (let k = 0; k < 4; k++) s.put('dumpster', s.between(-w / 2 + 8, w / 2 - 8), (k % 2 ? 1 : -1) * (mid / 2 - 1.2));
  }
  for (const f of [1, -1]) {
    for (let x = -w / 2 + 6; x < w / 2 - 3; x += 15) {
      s.put('lamp', x, f * (d / 2 - 0.8), f > 0 ? 0 : Math.PI);
      if (o.tree) s.tree(o.tree, x + 7.5, f * (d / 2 - 1.5), 0.6);
      if (s.rnd() > 0.4) s.put(s.pick(['bin', 'bench', 'newsbox', 'meter', 'aframe', 'planter', 'phone', 'hydrant']), x + 3.4, f * (d / 2 - 1.3), f > 0 ? 0 : Math.PI);
      if (s.rnd() > 0.88) s.put('busstop', x + 5, f * (d / 2 - 1.7), f > 0 ? 0 : Math.PI);
    }
    for (let z = -d / 2 + 9; z < d / 2 - 6; z += 16) s.put('lamp', f * (w / 2 - 0.8), z, (f * Math.PI) / 2);
  }
}

/** Open parking decks joined by ramps: every level can be driven. */
export function parkingDeck(s: Site, floors: number): void {
  const w = 44,
    d = 36,
    H = 3.3;
  s.yard('concrete', 0, 0, w, d);
  const y0 = s.ground();
  const box = (lx: number, y: number, lz: number, bw: number, bh: number, bd: number, pitch = 0) => {
    const [x, z] = s.p(lx, lz);
    s.c.prop({ kind: 'plate', cx: x, cz: z, cy: y, sx: bw, sy: bh, sz: bd, yaw: s.yaw, pitch });
  };
  // The ramp lane runs along the right side: 8 m wide; the decks fill the rest.
  const rw = 8,
    dw = w - rw;
  const rl = 24;
  for (let f = 1; f <= floors; f++) {
    const y = y0 + f * H;
    box(-rw / 2, y - 0.15, 0, dw, 0.3, d);
    // Landings front and back of the ramp lane.
    const land = (d - rl) / 2;
    for (const e of [-1, 1]) box(w / 2 - rw / 2, y - 0.15, e * (d / 2 - land / 2), rw, 0.3, land);
    // Ramp from the level below: up towards −z on every floor.
    const pitch = Math.atan2(H, rl);
    box(w / 2 - rw / 2, y - H / 2 - 0.15 / Math.cos(pitch), 0, rw - 0.6, 0.3, Math.hypot(H, rl) + 0.25, pitch);
    // Parapets.
    for (const [x, z, a, b] of [[0, d / 2 - 0.1, w, 0.2], [0, -d / 2 + 0.1, w, 0.2], [-w / 2 + 0.1, 0, 0.2, d], [w / 2 - 0.1, 0, 0.2, d]] as number[][]) box(x!, y + 0.45, z!, a!, 0.95, b!);
  }
  for (let f = 0; f < floors; f++) for (const x of [-w / 2 + 0.6, -7, w / 2 - rw - 0.4]) for (const z of [-d / 2 + 0.6, -6, 6, d / 2 - 0.6]) box(x, y0 + f * H + H / 2 - 0.15, z, 0.6, H - 0.3, 0.6);
  s.put('plate', w / 2 - rw / 2, d / 2 + 0.6, 0, { v: 2, label: 'P  PARKING|OPEN 24 H', y: y0 + H });
  s.parking(-8, -d / 2 + 4, 10, { full: 0.6 });
  s.parking(-8, d / 2 - 4, 6, { full: 0.3, turn: Math.PI });
}

/** Half-pipe along z, open at both ends, in short straight facets. */
export function halfPipe(s: Site, len: number, r: number, color = '#8a8f92'): void {
  const n = 6;
  const y = s.ground();
  for (const e of [-1, 1])
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * 1.22,
        a1 = ((k + 1) / n) * 1.22,
        a = (a0 + a1) / 2;
      const L = 2 * r * Math.sin((a1 - a0) / 2) + 0.12;
      // Facet centre on the circle, moved outwards by half its thickness.
      const t = 0.5;
      const cx = e * (4 + r * Math.sin(a) + (t / 2) * Math.sin(a)),
        cy = y + r - r * Math.cos(a) - (t / 2) * Math.cos(a) + 0.02;
      const [x, z] = s.p(cx, 0);
      s.c.prop({ kind: 'plate', cx: x, cz: z, cy, sx: L, sy: t, sz: len, yaw: s.yaw, roll: e * a, color });
    }
}

export type { House };
export { powerLine };
