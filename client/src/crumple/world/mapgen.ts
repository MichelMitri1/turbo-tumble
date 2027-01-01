/**
 * Turns a map definition into a physical world: noise terrain sampled into the heightfield,
 * roads as splines with smoothed grades, superelevated curves, cut-and-fill embankments baked into
 * the terrain, automatic bridges where the road leaves the ground (deck boxes + rails), guard
 * rails, median barriers, AI lanes, trees with trunk colliders and building blocks.
 */
import { Heightfield, Surf } from '../sim/heightfield';
import { Statics } from '../sim/statics';
import { mulberry, Noise, smoothstep } from './noise';
import type { House, Lettering, Mark, Thing, Wire, Yard } from './kit';
import { buildTrackside, roadsideSigns, type Trackside } from './trackside';

/** `rail` is a railway: ballast, sleepers and steel (one track). Roads cross it on the level unless either bridges `over` the other. */
export type RoadKind = 'highway' | 'road' | 'dirt' | 'track' | 'rail';
export const shoulderOf = (d: RoadDef): number => d.shoulder ?? (d.kind === 'highway' ? 3 : d.kind === 'dirt' ? 0.6 : 1.4);

export interface RoadDef {
  pts: [number, number][];
  closed?: boolean;
  kind: RoadKind;
  /** Lanes per direction. */
  lanes: number;
  laneW?: number;
  median?: number;
  shoulder?: number;
  /** Elevation smoothing window (m) and max grade. */
  smooth?: number;
  maxGrade?: number;
  /** AI speed (km/h); 0 = no AI on this road. */
  speed: number;
  /** Max superelevation (rise per metre of width). */
  bank?: number;
  /** Roads (by index) this one bridges over. */
  over?: number[];
  /** Absolute height floor (keeps roads out of lakes → bridges). */
  minY?: number;
  rails?: 'all' | 'bridge';
  /** Bridges: the road runs straight from the first point to the second (world x, z), whatever is below. */
  spans?: [number, number, number, number][];
  /** Fixed elevation instead of following the terrain (test tracks). */
  flatY?: number;
  oneWay?: boolean;
  /** Stands on pillars wherever it is off the ground, instead of on an embankment. */
  viaduct?: boolean;
  /** Climbs evenly from one height to the other (slip roads). */
  slope?: [number, number];
  /** Hangs from cables between these fractions of its length: no pillars there. */
  hung?: [number, number];
  /** Its own heights: [fraction of the length, height], eased between. */
  prof?: [number, number][];
  /** Race circuit: gets kerbs, run-off, tire walls, boards and a start gantry (world/trackside.ts). */
  circuit?: string;
  /** What its start gantry says. */
  title?: string;
  /** Where that circuit's start line is, as a fraction of the road's length. */
  start?: number;
  /** Earth tabletops across the whole road: take-off at fraction `at`, height, ramp and top lengths (m). */
  jumps?: { at: number; h: number; up: number; top: number; down: number }[];
}

export interface BoxProp {
  kind: 'wall' | 'barrier' | 'ramp' | 'pole' | 'block' | 'bump' | 'log' | 'plate';
  cx: number;
  cy: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  pitch: number;
  roll: number;
  color?: string;
  /** Not drawn as a plain block, because something else draws it. */
  hidden?: boolean;
}

/** Light furniture that a car knocks over (drawn and animated only; it has no collider). Kinds: LOOSE in kit.ts. */
export interface Knock {
  kind: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  label?: string;
  v?: number;
  s?: number;
}

export const TREES = ['spruce', 'pine', 'oak', 'birch', 'olive', 'palm', 'cypress', 'cactus', 'joshua', 'sage', 'bush', 'dead', 'snowspruce', 'autumn'] as const;
export type TreeKind = (typeof TREES)[number];
/** Low plants a car drives through. */
const SOFT = new Set<TreeKind>(['sage', 'bush']);
export type Biome = 'green' | 'alpine' | 'desert' | 'coast' | 'city' | 'winter';
/** Levelled ground for a place: middle, size, turn; its height is that of the nearest road unless given. */
export interface Flat {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw?: number;
  y?: number;
  blend?: number;
}

export interface MapDef {
  id: string;
  name: string;
  blurb: string;
  size: number;
  cell: number;
  seed: number;
  /** The light it was composed for, and how far that sky is turned (radians). */
  sky: 'day' | 'morning' | 'golden' | 'dusk' | 'overcast' | 'winter';
  sunTurn?: number;
  /** Haze: the height it lies at, and the distance where it is thick. */
  haze: [number, number];
  biome: Biome;
  water?: number;
  height(x: number, z: number): number;
  /** Ground surface by position/slope/height. */
  ground(x: number, z: number, h: number, slope: number): Surf;
  roads: RoadDef[];
  /** `wood` gives how thickly trees stand at a place (0 … 1) and may pick the kinds there. */
  trees: { density: number; kinds: TreeKind[]; minH?: number; maxH?: number; maxSlope?: number; grid?: number; wood?(x: number, z: number, h: number): number; pick?(x: number, z: number, h: number, r: number): TreeKind };
  build?(ctx: BuildCtx): void;
  /** Spawn points; with `road`, placed in the right-hand lane at fraction `at` of that road. */
  spawns: { name: string; x: number; z: number; yaw: number; road?: number; at?: number }[];
  /** Paint the flat pad areas: [x0, z0, x1, z1, surf, height]. */
  pads?: [number, number, number, number, Surf, number][];
  flats?: Flat[];
}

export interface BuiltRoad {
  def: RoadDef;
  n: number;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Unit tangent (x, z), right normal is (−tz, tx)… (see `right`). */
  tx: Float32Array;
  tz: Float32Array;
  bank: Float32Array;
  bridge: Uint8Array;
  s: Float32Array;
  halfW: number;
  /** Carriageway half widths for marking: lane offsets from the centre. */
  laneOffsets: number[];
  closed: boolean;
}

export interface Lane {
  pts: Float32Array; // x,y,z
  n: number;
  closed: boolean;
  speed: number; // m/s
  road: number;
}

export interface Tree {
  x: number;
  y: number;
  z: number;
  s: number;
  kind: number;
  rot: number;
}

export interface BuiltMap {
  def: MapDef;
  hf: Heightfield;
  statics: Statics;
  roads: BuiltRoad[];
  lanes: Lane[];
  trees: Tree[];
  props: BoxProp[];
  /** Pillars under bridges. */
  piers: { x: number; z: number; top: number; foot: number; r: number }[];
  rails: { x: Float32Array; y: Float32Array; z: Float32Array; n: number }[];
  barriers: { x: Float32Array; y: Float32Array; z: Float32Array; n: number }[];
  /** Kerbs, tire walls, gantries and the rest of a race track. */
  trackside: Trackside;
  knocks: Knock[];
  /** Street lamps: base position, heading of the arm. */
  lamps: { x: number; y: number; z: number; yaw: number }[];
  /** Pavements in town: road index, sample range, width of the parking lane between road and kerb, only one side. */
  walks: { road: number; i0: number; i1: number; off: number; side?: number }[];
  /** Distance to the nearest road per heightfield vertex (for scattering). */
  roadDist: Float32Array;
  /** Per vertex: 1 = a yard or a building, 2 = under a bridge. */
  taken: Uint8Array;
  houses: House[];
  things: Thing[];
  yards: Yard[];
  marks: Mark[];
  letters: Lettering[];
  wires: Wire[];
  /** Cars that stand about: `box` is their solid block in `statics`. */
  parked: { x: number; y: number; z: number; yaw: number; v: number; box: number }[];
}

export interface BuildCtx {
  hf: Heightfield;
  map: BuiltMap;
  rnd: () => number;
  prop(p: Partial<BoxProp> & Pick<BoxProp, 'kind' | 'cx' | 'cz' | 'sx' | 'sy' | 'sz'>): void;
  ground(x: number, z: number): number;
  /** On (or within `margin` of) a carriageway, or under a bridge. */
  onRoad(x: number, z: number, margin?: number): boolean;
  inLane(x: number, z: number, y: number, margin: number): boolean;
  /** The road there, if any is near: index, sample, signed offset (right +). */
  roadAt(x: number, z: number): { road: number; i: number; lat: number } | null;
  plant(kind: string, x: number, z: number, s: number): void;
}

const SPACING = 2;

export function catmull(pts: [number, number][], closed: boolean, spacing: number): [number, number][] {
  const P = closed ? pts : [pts[0]!, ...pts, pts[pts.length - 1]!];
  const segs = closed ? P.length : P.length - 3;
  const out: [number, number][] = [];
  const at = (i: number) => P[((i % P.length) + P.length) % P.length]!;
  for (let s = 0; s < segs; s++) {
    const p0 = at(closed ? s - 1 : s),
      p1 = at(closed ? s : s + 1),
      p2 = at(closed ? s + 1 : s + 2),
      p3 = at(closed ? s + 2 : s + 3);
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(2, Math.ceil(len / (spacing * 0.5)));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const t2 = t * t,
        t3 = t2 * t;
      // Centripetal-ish uniform Catmull-Rom.
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(pts[pts.length - 1]!);
  // Resample at uniform spacing (distance measured from the last emitted point).
  const res: [number, number][] = [out[0]!];
  for (let i = 1; i < out.length; i++) {
    const [qx, qz] = out[i]!;
    for (;;) {
      const [px, pz] = res[res.length - 1]!;
      const d = Math.hypot(qx - px, qz - pz);
      if (d < spacing) break;
      const t = spacing / d;
      res.push([px + (qx - px) * t, pz + (qz - pz) * t]);
    }
  }
  if (!closed) res.push(pts[pts.length - 1]!);
  return res;
}

function smoothArr(a: Float32Array, win: number, closed: boolean, passes = 3): void {
  const n = a.length;
  const h = Math.max(1, Math.round(win / 2));
  const tmp = new Float32Array(n);
  for (let p = 0; p < passes; p++) {
    // Prefix sums for a box filter.
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i]! + a[i]!;
    for (let i = 0; i < n; i++) {
      if (closed) {
        let s = 0;
        for (let k = -h; k <= h; k++) s += a[(((i + k) % n) + n) % n]!;
        tmp[i] = s / (2 * h + 1);
      } else {
        const lo = Math.max(0, i - h);
        const hi = Math.min(n - 1, i + h);
        tmp[i] = (pre[hi + 1]! - pre[lo]!) / (hi - lo + 1);
      }
    }
    a.set(tmp);
  }
}

export function buildMap(def: MapDef): BuiltMap {
  const n = Math.round(def.size / def.cell);
  const hf = new Heightfield(n, def.cell);
  hf.water = def.water ?? -1e9;
  const W = n + 1;
  // Natural terrain.
  const natural = new Float32Array(W * W);
  for (let iz = 0; iz <= n; iz++)
    for (let ix = 0; ix <= n; ix++) natural[iz * W + ix] = def.height(hf.vx(ix), hf.vz(iz));
  const tH = (x: number, z: number) => {
    const fx = Math.max(0, Math.min(n - 1e-4, (x - hf.x0) / def.cell));
    const fz = Math.max(0, Math.min(n - 1e-4, (z - hf.z0) / def.cell));
    const ix = fx | 0,
      iz = fz | 0;
    const tx = fx - ix,
      tz = fz - iz;
    const i = iz * W + ix;
    const a = natural[i]!,
      b = natural[i + 1]!,
      c = natural[i + W]!,
      d = natural[i + W + 1]!;
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };
  // Pads flatten the ground first.
  for (const [x0, z0, x1, z1, , h] of def.pads ?? []) {
    for (let iz = 0; iz <= n; iz++)
      for (let ix = 0; ix <= n; ix++) {
        const x = hf.vx(ix),
          z = hf.vz(iz);
        const dx = Math.max(x0 - x, 0, x - x1);
        const dz = Math.max(z0 - z, 0, z - z1);
        const d = Math.hypot(dx, dz);
        if (d < 40) {
          const i = iz * W + ix;
          natural[i] = h + (natural[i]! - h) * smoothstep(0, 40, d);
        }
      }
  }

  // Roads: centrelines, elevation, banking.
  const roads: BuiltRoad[] = def.roads.map((r) => {
    const pts = catmull(r.pts, !!r.closed, SPACING);
    const m = pts.length;
    const x = new Float32Array(m),
      z = new Float32Array(m),
      y = new Float32Array(m),
      tx = new Float32Array(m),
      tz = new Float32Array(m),
      s = new Float32Array(m),
      bank = new Float32Array(m);
    pts.forEach(([px, pz], i) => {
      x[i] = px;
      z[i] = pz;
    });
    for (let i = 0; i < m; i++) {
      const a = r.closed ? (i - 1 + m) % m : Math.max(0, i - 1);
      const b = r.closed ? (i + 1) % m : Math.min(m - 1, i + 1);
      const dx = x[b]! - x[a]!,
        dz = z[b]! - z[a]!;
      const l = Math.hypot(dx, dz) || 1;
      tx[i] = dx / l;
      tz[i] = dz / l;
      if (i > 0) s[i] = s[i - 1]! + Math.hypot(x[i]! - x[i - 1]!, z[i]! - z[i - 1]!);
      y[i] = r.flatY ?? Math.max(tH(x[i]!, z[i]!), r.minY ?? -1e9);
    }
    const laneW = r.laneW ?? 3.6;
    const median = r.kind === 'highway' ? (r.median ?? 3) : 0;
    const halfW = r.kind === 'highway' ? median / 2 + r.lanes * laneW : r.oneWay ? (r.lanes * laneW) / 2 : r.lanes * laneW;
    const laneOffsets: number[] = [];
    if (r.oneWay) for (let k = 0; k < r.lanes; k++) laneOffsets.push(-halfW + laneW * (k + 0.5));
    else for (let k = 0; k < r.lanes; k++) laneOffsets.push(median / 2 + laneW * (k + 0.5));
    return { def: r, n: m, x, y, z, tx, tz, bank, bridge: new Uint8Array(m), s, halfW, laneOffsets, closed: !!r.closed };
  });
  const profile = (r: BuiltRoad) => {
    const d = r.def;
    if (d.flatY !== undefined) return;
    if (d.slope) {
      for (let i = 0; i < r.n; i++) r.y[i] = d.slope[0] + (d.slope[1] - d.slope[0]) * smoothstep(0.08, 0.92, i / (r.n - 1));
      return;
    }
    if (d.prof) {
      const L = r.s[r.n - 1]!;
      for (let i = 0, k = 0; i < r.n; i++) {
        const t = r.s[i]! / L;
        while (k + 2 < d.prof.length && t > d.prof[k + 1]![0]) k++;
        const [t0, y0] = d.prof[k]!,
          [t1, y1] = d.prof[k + 1]!;
        r.y[i] = y0 + (y1 - y0) * Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
      }
      smoothArr(r.y, (d.smooth ?? 50) / SPACING, r.closed);
      return;
    }
    const level = () => {
      for (const [ax, az, bx, bz] of d.spans ?? []) {
        const at = (x: number, z: number) => {
          let k = 0,
            e = 1e18;
          for (let i = 0; i < r.n; i++) {
            const q = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
            if (q < e) {
              e = q;
              k = i;
            }
          }
          return k;
        };
        const p = at(ax, az),
          q = at(bx, bz);
        const i0 = Math.min(p, q),
          i1 = Math.max(p, q);
        const y0 = r.y[i0]!,
          y1 = r.y[i1]!;
        for (let i = i0; i <= i1; i++) r.y[i] = y0 + ((y1 - y0) * (i - i0)) / (i1 - i0);
      }
    };
    level();
    smoothArr(r.y, (d.smooth ?? (d.kind === 'rail' ? 260 : d.kind === 'highway' ? 160 : d.kind === 'dirt' ? 20 : 60)) / SPACING, r.closed);
    const g = (d.maxGrade ?? (d.kind === 'rail' ? 0.025 : d.kind === 'highway' ? 0.055 : d.kind === 'dirt' ? 0.25 : 0.1)) * SPACING;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < r.n; i++) r.y[i] = Math.max(Math.min(r.y[i]!, r.y[i - 1]! + g), r.y[i - 1]! - g);
      for (let i = r.n - 2; i >= 0; i--) r.y[i] = Math.max(Math.min(r.y[i]!, r.y[i + 1]! + g), r.y[i + 1]! - g);
    }
    if (d.minY !== undefined) for (let i = 0; i < r.n; i++) r.y[i] = Math.max(r.y[i]!, d.minY);
  };
  roads.forEach(profile);
  for (const r of roads)
    for (const j of r.def.jumps ?? []) {
      const s0 = j.at * r.s[r.n - 1]!;
      for (let i = 0; i < r.n; i++) {
        const d = r.s[i]! - s0;
        if (d < 0 || d > j.up + j.top + j.down) continue;
        // Concave run-up to a crisp lip, flat top, smooth landing.
        r.y[i] = r.y[i]! + j.h * (d < j.up ? (d / j.up) ** 1.35 : d < j.up + j.top ? 1 : 1 - smoothstep(0, j.down, d - j.up - j.top));
      }
    }
  // Level crossings: the road comes up or down to the rails.
  roads.forEach((q, qi) => {
    if (q.def.kind !== 'rail') return;
    roads.forEach((r, ri) => {
      if (r.def.kind === 'rail' || r.def.over?.includes(qi) || q.def.over?.includes(ri)) return;
      let last = -99;
      for (let i = 0; i < r.n; i++) {
        if (i - last < 25) continue;
        for (let j = 0; j < q.n; j++) {
          if ((q.x[j]! - r.x[i]!) ** 2 + (q.z[j]! - r.z[i]!) ** 2 > 2.5) continue;
          last = i;
          const dy = q.y[j]! + 0.02 - r.y[i]!,
            reach = Math.max(36, Math.abs(dy) * 16);
          for (let k = 0; k < r.n; k++) {
            let ds = Math.abs(r.s[k]! - r.s[i]!);
            if (r.closed) ds = Math.min(ds, r.s[r.n - 1]! - ds);
            if (ds < reach) r.y[k] = r.y[k]! + dy * (1 - smoothstep(4, reach, ds));
          }
          break;
        }
      }
    });
  });
  // Junctions: a road that starts or ends on another road meets it at that road's height.
  roads.forEach((r, ri) => {
    if (r.closed || r.def.kind === 'rail' || r.def.slope) return;
    for (const end of [0, r.n - 1]) {
      const ex = r.x[end]!,
        ez = r.z[end]!;
      let bd = 1e9,
        by = 0,
        bh = 0;
      roads.forEach((o, oi) => {
        if (oi === ri || o.def.kind === 'rail' || (o.def.viaduct && !r.def.viaduct)) return;
        for (let j = 0; j < o.n; j++) {
          const d = Math.hypot(o.x[j]! - ex, o.z[j]! - ez);
          if (d < bd) {
            bd = d;
            by = o.y[j]!;
            bh = o.halfW;
          }
        }
      });
      if (bd > bh + 6) continue;
      // Far enough back that a big difference does not make a wall of it.
      const dy = by - r.y[end]!,
        blend = Math.min(r.s[r.n - 1]!, Math.max(40, Math.abs(dy) * (r.def.kind === 'dirt' ? 14 : 16)));
      for (let i = 0; i < r.n; i++) {
        const ds = Math.abs(r.s[i]! - r.s[end]!);
        if (ds >= blend) continue;
        const t = ds / blend;
        const w = 1 - t * t * (3 - 2 * t);
        r.y[i] = r.y[i]! + (blend > 40 ? dy : by - r.y[i]!) * w;
      }
    }
  });
  // Overpasses: lift over the roads listed in `over`.
  const crossings: { a: number; ia: number; b: number; ib: number }[] = [];
  roads.forEach((ra, a) => {
    for (const b of ra.def.over ?? []) {
      const rb = roads[b]!;
      // Every place the two centrelines come within 14 m, at least 150 m apart along A.
      const cand: { d: number; i: number; j: number }[] = [];
      for (let i = 0; i < ra.n; i += 2)
        for (let j = 0; j < rb.n; j += 2) {
          const d = (ra.x[i]! - rb.x[j]!) ** 2 + (ra.z[i]! - rb.z[j]!) ** 2;
          if (d < 196) cand.push({ d, i, j });
        }
      cand.sort((p, q) => p.d - q.d);
      const picked: { i: number; j: number }[] = [];
      for (const c of cand) if (picked.every((p) => Math.abs(ra.s[p.i]! - ra.s[c.i]!) > 150)) picked.push(c);
      for (const { i: bi, j: bj } of picked) {
        crossings.push({ a, ia: bi, b, ib: bj });
        const target = rb.y[bj]! + 7.6;
        const ramp = (ra.def.maxGrade ?? 0.05) * 0.9;
        for (let i = 0; i < ra.n; i++) {
          let ds = Math.abs(ra.s[i]! - ra.s[bi]!);
          if (ra.closed) ds = Math.min(ds, ra.s[ra.n - 1]! - ds);
          const want = target - Math.max(0, ds - 30) * ramp;
          if (want > ra.y[i]!) ra.y[i] = want;
        }
      }
      if (picked.length) smoothArr(ra.y, 20 / SPACING, ra.closed, 2);
    }
  });
  // Banking from curvature, then roads that meet, then bridges where the road leaves the ground.
  for (const r of roads) {
    const maxBank = r.def.bank ?? (r.def.kind === 'highway' ? 0.06 : r.def.kind === 'road' || r.def.kind === 'rail' ? 0.04 : 0);
    const curv = new Float32Array(r.n);
    for (let i = 0; i < r.n; i++) {
      const a = r.closed ? (i - 3 + r.n) % r.n : Math.max(0, i - 3);
      const b = r.closed ? (i + 3) % r.n : Math.min(r.n - 1, i + 3);
      const cross = r.tx[a]! * r.tz[b]! - r.tz[a]! * r.tx[b]!;
      curv[i] = cross / (SPACING * 6);
    }
    smoothArr(curv, 10, r.closed, 2);
    // Positive curvature turns right; bank > 0 drops the right (inside) edge.
    for (let i = 0; i < r.n; i++) r.bank[i] = Math.max(-1, Math.min(1, curv[i]! * 260)) * maxBank;
  }
  roads.forEach((r, ri) => merge(roads, r, ri));
  for (const r of roads) {
    for (let i = 0; i < r.n; i++) {
      const ground = tH(r.x[i]!, r.z[i]!);
      const lift = r.y[i]! - ground;
      if (r.def.kind !== 'dirt' && (lift > (r.def.viaduct ? 1.3 : 10) || (hf.water > -1e8 && ground < hf.water + 0.3))) r.bridge[i] = 1;
    }
    for (const c of crossings)
      if (roads[c.a] === r)
        for (let i = 0; i < r.n; i++) {
          let ds = Math.abs(r.s[i]! - r.s[c.ia]!);
          if (r.closed) ds = Math.min(ds, r.s[r.n - 1]! - ds);
          if (ds < 34) r.bridge[i] = 1;
        }
    // Close tiny gaps / islands.
    for (let pass = 0; pass < 2; pass++)
      for (let i = 1; i + 1 < r.n; i++) {
        if (!r.bridge[i] && r.bridge[i - 1] && r.bridge[Math.min(r.n - 1, i + 4)]) r.bridge[i] = 1;
      }
  }

  // Building plots, level with the road that serves them.
  for (const f of def.flats ?? []) {
    let y = f.y;
    if (y === undefined) {
      let d = 1e9;
      for (const r of roads)
        for (let i = 0; i < r.n; i += 2) {
          const e = Math.hypot(r.x[i]! - f.x, r.z[i]! - f.z);
          if (e < d && !r.bridge[i]) {
            d = e;
            y = r.y[i]!;
          }
        }
    }
    const cs = Math.cos(f.yaw ?? 0),
      sn = Math.sin(f.yaw ?? 0),
      blend = f.blend ?? 26;
    const reach = Math.hypot(f.w, f.d) / 2 + blend;
    const i0 = Math.max(0, Math.floor((f.x - reach - hf.x0) / def.cell)),
      i1 = Math.min(n, Math.ceil((f.x + reach - hf.x0) / def.cell)),
      j0 = Math.max(0, Math.floor((f.z - reach - hf.z0) / def.cell)),
      j1 = Math.min(n, Math.ceil((f.z + reach - hf.z0) / def.cell));
    for (let iz = j0; iz <= j1; iz++)
      for (let ix = i0; ix <= i1; ix++) {
        const dx = hf.vx(ix) - f.x,
          dz = hf.vz(iz) - f.z;
        const d = Math.hypot(Math.max(0, Math.abs(dx * cs - dz * sn) - f.w / 2), Math.max(0, Math.abs(dx * sn + dz * cs) - f.d / 2));
        if (d >= blend) continue;
        const i = iz * W + ix;
        natural[i] = y! + (natural[i]! - y!) * smoothstep(0, blend, d);
      }
  }

  // Bake roads into the heightfield.
  const best = new Float32Array(W * W).fill(1e9);
  const bestD = new Float32Array(W * W).fill(1e9);
  const bestH = new Float32Array(W * W);
  const bestKind = new Int8Array(W * W).fill(-1);
  const bestEmb = new Float32Array(W * W);
  const bestI = new Int32Array(W * W).fill(-1);
  const taken = new Uint8Array(W * W);
  /** Ground that more than one road runs over: smoothed below, so that crossroads have no edges in them. */
  const shared = new Uint8Array(W * W);
  roads.forEach((r, ri) => {
    const sh = shoulderOf(r.def);
    for (let i = 0; i < r.n; i++) {
      if (r.bridge[i]) {
        const rc = Math.ceil((r.halfW + 2) / def.cell),
          ix = Math.round((r.x[i]! - hf.x0) / def.cell),
          iz = Math.round((r.z[i]! - hf.z0) / def.cell);
        for (let b = Math.max(0, iz - rc); b <= Math.min(n, iz + rc); b++) for (let a = Math.max(0, ix - rc); a <= Math.min(n, ix + rc); a++) taken[b * W + a]! |= 2;
        continue;
      }
      const cx = r.x[i]!,
        cz = r.z[i]!;
      // Grade and change of bank along the road, so the surface is continuous between samples.
      const ia = r.closed ? (i - 1 + r.n) % r.n : Math.max(0, i - 1),
        ib = r.closed ? (i + 1) % r.n : Math.min(r.n - 1, i + 1);
      const run = Math.hypot(r.x[ib]! - r.x[ia]!, r.z[ib]! - r.z[ia]!) || 1;
      const grade = (r.y[ib]! - r.y[ia]!) / run,
        twist = (r.bank[ib]! - r.bank[ia]!) / run;
      // Embankment widens with the cut / fill depth (≈ 1 : 2.2 slopes).
      const emb = Math.min(90, (r.def.kind === 'track' ? 26 : 16) + 2.2 * Math.abs(r.y[i]! - tH(cx, cz)));
      const reach = r.halfW + sh + emb;
      const rc = Math.ceil(reach / def.cell);
      const ix0 = Math.round((cx - hf.x0) / def.cell);
      const iz0 = Math.round((cz - hf.z0) / def.cell);
      for (let dz = -rc; dz <= rc; dz++)
        for (let dx = -rc; dx <= rc; dx++) {
          const ix = ix0 + dx,
            iz = iz0 + dz;
          if (ix < 0 || iz < 0 || ix > n || iz > n) continue;
          const px = hf.vx(ix) - cx,
            pz = hf.vz(iz) - cz;
          const along = px * r.tx[i]! + pz * r.tz[i]!;
          if (Math.abs(along) > SPACING * 0.75) continue;
          const lat = -px * r.tz[i]! + pz * r.tx[i]!; // right positive
          const d = Math.abs(lat);
          if (d > reach) continue;
          const k = iz * W + ix;
          // The closest road edge wins (of any road), but a track never cuts through a paved one's bed.
          if (d <= r.halfW + 1 && r.def.kind !== 'rail') {
            if (shared[k] && shared[k] !== ri + 1) shared[k] = 255;
            else shared[k] = ri + 1;
          }
          const q = d - r.halfW + Math.abs(along) * 0.5 + (r.def.kind === 'dirt' || r.def.kind === 'rail' ? 10 : 0);
          if (q < bestD[k]!) {
            bestD[k] = q;
            best[k] = d;
            const crown = r.def.kind === 'highway' || r.def.kind === 'rail' ? 0 : -0.015 * Math.min(d, r.halfW);
            bestH[k] = r.y[i]! + grade * along + (r.bank[i]! + twist * along) * Math.max(-r.halfW - sh, Math.min(r.halfW + sh, -lat)) + crown;
            bestKind[k] = ri;
            bestI[k] = i;
            bestEmb[k] = emb;
          }
        }
    }
  });
  const roadDist = best;
  for (let k = 0; k < W * W; k++) {
    let h = natural[k]!;
    const ri = bestKind[k]!;
    if (ri >= 0) {
      const r = roads[ri]!;
      const sh = shoulderOf(r.def);
      const emb = bestEmb[k]!;
      const d = best[k]!;
      const inner = r.halfW + sh;
      if (d <= inner) h = bestH[k]!;
      else h = bestH[k]! + (h - bestH[k]!) * smoothstep(0, emb, d - inner);
    }
    hf.h[k] = h;
  }
  // Cuttings: from the edge of a road the hill rises no steeper than rock would stand (deserts keep their cliffs).
  if (def.biome !== 'desert') {
    const cap = new Float32Array(W * W).fill(1e9);
    for (let k = 0; k < W * W; k++) {
      const ri = bestKind[k]!;
      if (ri >= 0 && best[k]! <= roads[ri]!.halfW + shoulderOf(roads[ri]!.def) + def.cell) cap[k] = hf.h[k]!;
    }
    const up = def.cell * 1.15,
      slant = up * Math.SQRT2;
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 1; j <= n; j++) for (let i = 1; i < n; i++) {
        const k = j * W + i;
        cap[k] = Math.min(cap[k]!, cap[k - 1]! + up, cap[k - W]! + up, cap[k - W - 1]! + slant, cap[k - W + 1]! + slant);
      }
      for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 1; i--) {
        const k = j * W + i;
        cap[k] = Math.min(cap[k]!, cap[k + 1]! + up, cap[k + W]! + up, cap[k + W + 1]! + slant, cap[k + W - 1]! + slant);
      }
    }
    const rough = new Noise(def.seed + 77);
    for (let k = 0; k < W * W; k++) {
      if (hf.h[k]! <= cap[k]! + 0.5 || cap[k]! > 1e8) continue;
      const ri = bestKind[k]!;
      // The bed of a road above is not cut away for one below it.
      if (ri >= 0 && best[k]! <= roads[ri]!.halfW + shoulderOf(roads[ri]!.def) + def.cell * 1.5) continue;
      const off = ri >= 0 ? best[k]! - roads[ri]!.halfW - 3 : 90;
      const x = hf.vx(k % W),
        z = hf.vz(Math.floor(k / W));
      const f = 1 + 0.55 * smoothstep(2, 40, off) * rough.fbm(x / 34, z / 34, 4);
      const base = hf.h[k]!;
      const lift = Math.min(base - cap[k]!, 60 * smoothstep(4, 70, off)) * 0.3 * Math.max(0, f - 0.8);
      hf.h[k] = Math.min(base, cap[k]! + lift);
    }
  }
  // Crossroads: ease out what is left between the roads' surfaces.
  const mixed: number[] = [];
  for (let k = W; k < W * W - W; k++) if (shared[k] === 255) mixed.push(k);
  for (let pass = 0; pass < 8; pass++) for (const k of mixed) hf.h[k] = (hf.h[k]! * 2 + hf.h[k - 1]! + hf.h[k + 1]! + hf.h[k - W]! + hf.h[k + W]!) / 6;
  // Nothing pokes up through a bridge deck.
  for (const r of roads) {
    const rc = Math.ceil((r.halfW + 1) / def.cell);
    for (let i = 2; i + 2 < r.n; i++) {
      if (!r.bridge[i] || !r.bridge[i - 2] || !r.bridge[i + 2]) continue;
      const ix = Math.round((r.x[i]! - hf.x0) / def.cell),
        iz = Math.round((r.z[i]! - hf.z0) / def.cell);
      for (let b = Math.max(0, iz - rc); b <= Math.min(n, iz + rc); b++)
        for (let a = Math.max(0, ix - rc); a <= Math.min(n, ix + rc); a++) {
          const px = hf.vx(a) - r.x[i]!,
            pz = hf.vz(b) - r.z[i]!;
          const lat = -px * r.tz[i]! + pz * r.tx[i]!;
          if (Math.abs(px * r.tx[i]! + pz * r.tz[i]!) > SPACING * 0.75 || Math.abs(lat) > r.halfW + 1) continue;
          const top = r.y[i]! - r.bank[i]! * lat - 0.04;
          if (hf.h[b * W + a]! > top && hf.h[b * W + a]! < top + 1.5) hf.h[b * W + a] = top;
        }
    }
  }
  // Pads keep exact heights.
  for (const [x0, z0, x1, z1, , ph] of def.pads ?? [])
    for (let iz = 0; iz <= n; iz++)
      for (let ix = 0; ix <= n; ix++) {
        const x = hf.vx(ix),
          z = hf.vz(iz);
        if (x < x0 || x > x1 || z < z0 || z > z1) continue;
        hf.h[iz * W + ix] = ph;
        taken[iz * W + ix]! |= 1;
      }
  // Surfaces.
  for (let iz = 0; iz < n; iz++)
    for (let ix = 0; ix < n; ix++) {
      const k = iz * W + ix;
      const x = hf.vx(ix) + def.cell / 2,
        z = hf.vz(iz) + def.cell / 2;
      const h = hf.h[k]!;
      const sl = Math.hypot(hf.h[k + 1]! - h, hf.h[k + W]! - h) / def.cell;
      let surf = def.ground(x, z, h, sl);
      const ri = bestKind[k]!;
      if (ri >= 0) {
        const r = roads[ri]!;
        const d = best[k]!;
        const sh = shoulderOf(r.def);
        if (d <= r.halfW + def.cell * 0.5) surf = r.def.kind === 'dirt' ? (def.biome === 'winter' ? Surf.Snow : Surf.Dirt) : r.def.kind === 'rail' ? Surf.Gravel : Surf.Asphalt;
        else if (d <= r.halfW + sh) surf = r.def.kind === 'dirt' ? (def.biome === 'winter' ? Surf.Snow : Surf.Dirt) : Surf.Gravel;
      }
      for (const [x0, z0, x1, z1, ps] of def.pads ?? []) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) surf = ps;
      hf.surf[iz * n + ix] = surf;
    }

  const statics = new Statics();
  const map: BuiltMap = { def, hf, statics, roads, lanes: [], trees: [], props: [], piers: [], rails: [], barriers: [], trackside: { kerbs: [], tires: [], barriers: [], gantries: [] }, knocks: [], lamps: [], walks: [], roadDist, taken, houses: [], things: [], yards: [], marks: [], letters: [], wires: [], parked: [] };

  // Guard rails open where another road comes through on the level.
  const opening = (r: BuiltRoad, x: number, z: number, y: number): boolean =>
    roads.some((q) => {
      if (q === r || !near(q, x, z, q.halfW + 2)) return false;
      let k = 0,
        d = 1e9;
      for (let i = 0; i < q.n; i++) {
        const e = Math.hypot(q.x[i]! - x, q.z[i]! - z);
        if (e < d) {
          d = e;
          k = i;
        }
      }
      return Math.abs(q.y[k]! - y) < (q.bridge[k] ? 1.1 : 2.5);
    });

  // Bridges, rails and median barriers.
  for (const r of roads) {
    const step = 2; // samples per collider (4 m)
    const railSides: number[] = [];
    if (r.def.kind === 'highway' || r.def.rails === 'all') railSides.push(-1, 1);
    for (let i = 0; i + step < r.n + (r.closed ? step : 0); i += step) {
      const a = i % r.n,
        b = (i + step) % r.n;
      if (!r.closed && b >= r.n) break;
      const ax = r.x[a]!,
        az = r.z[a]!,
        bx = r.x[b]!,
        bz = r.z[b]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5 || len > 10) continue;
      const yaw = Math.atan2(-(bx - ax), -(bz - az));
      const ya = r.y[a]!,
        yb = r.y[b]!;
      const pitch = Math.atan2(yb - ya, len);
      const mx = (ax + bx) / 2,
        mz = (az + bz) / 2,
        my = (ya + yb) / 2;
      const bankA = (r.bank[a]! + r.bank[b]!) / 2;
      const roll = Math.atan(-bankA);
      const isBridge = r.bridge[a] || r.bridge[b];
      if (isBridge) {
        const t = 0.8;
        // Deck: top surface at road height (box centre half a thickness lower along its up axis).
        statics.addBox(mx, my - t / 2, mz, (r.halfW + 1.2) * 2, t, len + 0.6, yaw, pitch, roll, 'deck', 1, Surf.Concrete);
      }
      const sides = r.def.kind === 'rail' ? [] : isBridge ? [-1, 1] : railSides;
      for (const side of sides) {
        // Right normal = (−tz, tx).
        const nx = -(r.tz[a]! + r.tz[b]!) / 2,
          nz = (r.tx[a]! + r.tx[b]!) / 2;
        const off = (r.halfW + (r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : 1.4)) * (isBridge ? 0.4 : 0.92)) * side;
        const rx = mx + nx * off,
          rz = mz + nz * off;
        if (opening(r, rx, rz, my)) continue;
        const ry = isBridge ? my - bankA * off : Math.max(hf.height(rx, rz), my - bankA * off - 0.4);
        statics.addBox(rx, ry + 0.45, rz, 0.3, 0.9, len + 0.2, yaw, pitch, 0, 'rail', 0.4);
      }
      if (r.def.kind === 'highway' && (r.def.median ?? 3) > 0.5) statics.addBox(mx, my + 0.45 - 0.02, mz, 0.6, 0.95, len + 0.1, yaw, pitch, roll, 'barrier', 0.4);
    }
    // Rail / barrier polylines for drawing.
    for (const side of [-1, 1]) {
      const pts: number[] = [];
      const flush = () => {
        if (pts.length >= 6) map.rails.push({ x: Float32Array.from(pts.filter((_, k) => k % 3 === 0)), y: Float32Array.from(pts.filter((_, k) => k % 3 === 1)), z: Float32Array.from(pts.filter((_, k) => k % 3 === 2)), n: pts.length / 3 });
        pts.length = 0;
      };
      for (let i = 0; i < r.n + (r.closed ? 1 : 0); i += 2) {
        const a = i % r.n;
        const isBridge = !!r.bridge[a];
        const has = r.def.kind !== 'rail' && (isBridge || railSides.includes(side));
        if (!has) {
          flush();
          continue;
        }
        const nx = -r.tz[a]!,
          nz = r.tx[a]!;
        const off = (r.halfW + (r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : 1.4)) * (isBridge ? 0.4 : 0.92)) * side;
        const rx = r.x[a]! + nx * off,
          rz = r.z[a]! + nz * off;
        if (opening(r, rx, rz, r.y[a]!)) {
          flush();
          continue;
        }
        const ry = isBridge ? r.y[a]! - r.bank[a]! * off : Math.max(hf.height(rx, rz), r.y[a]! - r.bank[a]! * off - 0.4);
        pts.push(rx, ry, rz);
      }
      flush();
    }
    if (r.def.kind === 'highway' && (r.def.median ?? 3) > 0.5) {
      const m = r.n + (r.closed ? 1 : 0);
      const bx = new Float32Array(m),
        by = new Float32Array(m),
        bz = new Float32Array(m);
      for (let i = 0; i < m; i++) {
        const a = i % r.n;
        bx[i] = r.x[a]!;
        by[i] = r.y[a]!;
        bz[i] = r.z[a]!;
      }
      map.barriers.push({ x: bx, y: by, z: bz, n: m });
    }
  }

  // Pillars every 32 m, clear of whatever passes below.
  roads.forEach((r, ri) => {
    if (r.def.kind === 'rail') return;
    for (let i = 0; i < r.n; ) {
      if (!r.bridge[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < r.n && r.bridge[j]) j++;
      for (let k0 = i + 6; k0 < j - 3; k0 += 16)
        for (const side of r.halfW < 3.4 ? [0] : [-1, 1]) {
          for (const nudge of [0, 3, -3, 6, -6]) {
            const k = k0 + nudge;
            if (k <= i || k >= j || (r.def.hung && k > r.def.hung[0] * r.n && k < r.def.hung[1] * r.n)) continue;
            const lat = r.halfW * 0.55 * side;
            const x = r.x[k]! - r.tz[k]! * lat,
              z = r.z[k]! + r.tx[k]! * lat;
            const top = r.y[k]! - 0.8,
              ground = hf.height(x, z);
            if (top - ground < 0.4) break;
            if (roads.some((q, qi) => qi !== ri && under(q, x, z, r.y[k]!))) continue;
            map.piers.push({ x, z, top, foot: ground - 2, r: 0.85 });
            statics.addBox(x, (top + ground) / 2 - 0.5, z, 1.5, top - ground + 1, 1.5, 0, 0, 0, 'pillar', 0.6, Surf.Concrete);
            break;
          }
        }
      i = j;
    }
  });

  // AI lanes: right-hand traffic.
  roads.forEach((r, ri) => {
    if (!r.def.speed || r.def.kind === 'rail') return;
    const dirs = r.def.oneWay ? [1] : [1, -1];
    for (const dir of dirs)
      for (const off0 of r.laneOffsets) {
        const off = r.def.oneWay ? off0 : off0 * dir;
        const pts = new Float32Array(r.n * 3);
        for (let k = 0; k < r.n; k++) {
          const i = dir > 0 ? k : r.n - 1 - k;
          const nx = -r.tz[i]!,
            nz = r.tx[i]!;
          const x = r.x[i]! + nx * off,
            z = r.z[i]! + nz * off;
          pts[k * 3] = x;
          pts[k * 3 + 1] = r.y[i]! - r.bank[i]! * off;
          pts[k * 3 + 2] = z;
        }
        map.lanes.push({ pts, n: r.n, closed: r.closed, speed: r.def.speed / 3.6, road: ri });
      }
  });

  const rnd = mulberry(def.seed * 7 + 3);
  const vertex = (x: number, z: number) => Math.max(0, Math.min(n, Math.round((z - hf.z0) / def.cell))) * W + Math.max(0, Math.min(n, Math.round((x - hf.x0) / def.cell)));
  const roadAt: BuildCtx['roadAt'] = (x, z) => {
    const k = vertex(x, z),
      ri = bestKind[k]!;
    if (ri < 0) return null;
    const r = roads[ri]!;
    let d = 1e9,
      at = bestI[k]!;
    for (let q = -3; q <= 3; q++) {
      const i = r.closed ? (bestI[k]! + q + r.n) % r.n : Math.max(0, Math.min(r.n - 1, bestI[k]! + q));
      const e = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
      if (e < d) {
        d = e;
        at = i;
      }
    }
    return { road: ri, i: at, lat: -(x - r.x[at]!) * r.tz[at]! + (z - r.z[at]!) * r.tx[at]! };
  };
  /** On the carriageway of any road at that height? Exact, where `onRoad` only knows the nearest one. */
  const inLane = (x: number, z: number, y: number, margin: number): boolean =>
    roads.some((r) => {
      const lim = (r.halfW + margin) ** 2;
      for (let i = 0; i < r.n; i++) {
        const e = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
        if (e < lim && Math.abs(r.y[i]! - y) < 2.6) return true;
        // Far away: skip ahead by as many samples as it takes to get here.
        if (e > 3600) i += Math.floor((Math.sqrt(e) - 40) / SPACING / 1.2);
      }
      return false;
    });
  const plant = (kind: string, x: number, z: number, s: number, solid = true) => {
    const h = hf.height(x, z);
    if (roadDist[vertex(x, z)]! < 30 && inLane(x, z, h, 0.8)) return;
    map.trees.push({ x, y: h, z, s, kind: TREES.indexOf(kind as TreeKind), rot: rnd() * Math.PI * 2 });
    if (solid && !SOFT.has(kind as TreeKind)) statics.addBox(x, h + 2, z, 0.45 * s, 4, 0.45 * s, 0, 0, 0, 'trunk', 0.5);
  };
  const ctx: BuildCtx = {
    hf,
    map,
    rnd,
    ground: (x, z) => hf.height(x, z),
    roadAt,
    plant,
    inLane,
    onRoad(x, z, margin = 0) {
      if (taken[vertex(x, z)]! & 2) return true;
      const q = roadAt(x, z);
      return !!q && Math.abs(q.lat) < roads[q.road]!.halfW + margin && Math.hypot(roads[q.road]!.x[q.i]! - x, roads[q.road]!.z[q.i]! - z) < roads[q.road]!.halfW + margin + 2;
    },
    prop(p) {
      const full: BoxProp = { cy: hf.height(p.cx, p.cz) + p.sy / 2, yaw: 0, pitch: 0, roll: 0, ...p };
      map.props.push(full);
      statics.addBox(full.cx, full.cy, full.cz, full.sx, full.sy, full.sz, full.yaw, full.pitch, full.roll, full.kind, full.kind === 'ramp' || full.kind === 'plate' ? 0.9 : 0.5, Surf.Concrete);
    },
  };
  def.build?.(ctx);
  buildTrackside(ctx);
  roadsideSigns(ctx);

  // Trees, clear of buildings, stands and tire walls.
  for (const b of statics.boxes) {
    if (b.kind === 'rail' || b.kind === 'barrier' || b.kind === 'deck' || b.kind === 'trunk') continue;
    const r = Math.hypot(b.hx, b.hz) + 2.5;
    for (let u = -r; u <= r; u += 2)
      for (let w = -r; w <= r; w += 2) {
        const x = b.cx + u,
          z = b.cz + w;
        const lx = u * b.az[2] - w * b.az[0],
          lz = u * b.az[0] + w * b.az[2];
        if (Math.abs(lx) < b.hx + 2.5 && Math.abs(lz) < b.hz + 2.5 && Math.abs(x) < hf.size / 2 && Math.abs(z) < hf.size / 2) taken[vertex(x, z)]! |= 1;
      }
  }
  const T = def.trees;
  const maxSlope = T.maxSlope ?? 0.6;
  const cellT = T.grid ?? 8;
  for (let z = hf.z0 + 12; z < -hf.z0 - 12; z += cellT)
    for (let x = hf.x0 + 12; x < -hf.x0 - 12; x += cellT) {
      const px = x + (rnd() - 0.5) * cellT,
        pz = z + (rnd() - 0.5) * cellT;
      const roll = rnd(),
        which = rnd(),
        size = rnd();
      const k = vertex(px, pz);
      const h = hf.height(px, pz);
      if (taken[k] || h < (T.minH ?? -1e9) || h > (T.maxH ?? 1e9) || h < hf.water + 0.5) continue;
      const wood = T.wood ? T.wood(px, pz, h) : 0.5 + 0.5 * Math.sin(px * 0.011 + Math.cos(pz * 0.007) * 2) * Math.cos(pz * 0.013 - px * 0.004);
      if (roll > T.density * wood) continue;
      const ri = bestKind[k]!;
      if (ri >= 0) {
        const q = roads[ri]!;
        if (roadDist[k]! < q.halfW + (q.def.shoulder ?? 1.4) + (q.def.circuit ? (q.def.kind === 'dirt' ? 14 : 24) : q.def.kind === 'dirt' ? 2.6 : 4.4)) continue;
      }
      const sl = Math.hypot(hf.height(px + 2, pz) - h, hf.height(px, pz + 2) - h) / 2;
      if (sl > maxSlope) continue;
      const sfc = hf.surfaceAt(px, pz);
      if (sfc === Surf.Asphalt || sfc === Surf.Concrete || sfc === Surf.Gravel) continue;
      const kind = T.pick ? T.pick(px, pz, h, which) : T.kinds[Math.floor(which * T.kinds.length)]!;
      plant(kind, px, pz, 0.72 + size * size * 0.75, roadDist[k]! < 80);
    }
  statics.finalize();
  return map;
}

/**
 * Where a road runs into, across or alongside a bigger one, it takes on the bigger one's surface, height and
 * tilt, and eases back to its own from there. Otherwise the ground would have a step in the middle of a lane.
 */
function merge(roads: BuiltRoad[], r: BuiltRoad, ri: number): void {
  if (r.closed || r.def.kind === 'rail' || r.def.slope) return;
  const err = new Float32Array(r.n),
    tilt = new Float32Array(r.n),
    near = new Float32Array(r.n).fill(1e9),
    met = new Uint8Array(r.n);
  roads.forEach((o, oi) => {
    if (oi === ri || o.def.kind === 'rail' || o.def.viaduct) return;
    const wider = o.halfW - r.halfW;
    if (wider < -0.2 || (wider <= 0.2 && oi > ri)) return;
    if (r.def.kind !== 'dirt' && o.def.kind === 'dirt') return;
    const apart = r.def.over?.includes(oi) || o.def.over?.includes(ri);
    const lim = o.halfW + r.halfW + 2;
    for (let i = 0; i < r.n; i++) {
      let d = 1e9,
        j = 0;
      const look = (k: number) => {
        const e = (o.x[k]! - r.x[i]!) ** 2 + (o.z[k]! - r.z[i]!) ** 2;
        if (e < d) {
          d = e;
          j = k;
        }
      };
      for (let k = 0; k < o.n; k += 5) look(k);
      if (d > (lim + 12) ** 2) continue;
      for (let k = Math.max(0, j - 5), e = Math.min(o.n - 1, j + 5); k <= e; k++) look(k);
      d = Math.sqrt(d);
      if (d > lim || d - o.halfW > near[i]!) continue;
      const dot = o.tx[j]! * r.tx[i]! + o.tz[j]! * r.tz[i]!;
      if (apart && Math.abs(dot) < 0.9) continue;
      const lat = -(r.x[i]! - o.x[j]!) * o.tz[j]! + (r.z[i]! - o.z[j]!) * o.tx[j]!;
      const w = o.halfW + shoulderOf(o.def);
      const dy = o.y[j]! - o.bank[j]! * Math.max(-w, Math.min(w, lat)) - r.y[i]!;
      const end = Math.min(r.s[i]!, r.s[r.n - 1]! - r.s[i]!);
      if (Math.abs(dy) > (end < 40 ? 14 : r.def.viaduct ? 0 : 5)) continue;
      near[i] = d - o.halfW;
      met[i] = 1;
      err[i] = dy;
      tilt[i] = o.bank[j]! * dot;
    }
  });
  const from = new Float32Array(r.n),
    sum = new Float32Array(r.n),
    bank = new Float32Array(r.n);
  const spread = (a: number, step: 1 | -1) => {
    const reach = Math.max(40, Math.abs(err[a]!) * 16);
    for (let k = a + step; k >= 0 && k < r.n && !met[k]; k += step) {
      const w = 1 - smoothstep(0, reach, Math.abs(r.s[k]! - r.s[a]!));
      if (w <= 0) break;
      from[k]! += w;
      sum[k]! += w * err[a]!;
      bank[k]! += w * tilt[a]!;
    }
  };
  for (let i = 0; i < r.n; i++)
    if (met[i]) {
      if (i && !met[i - 1]) spread(i, -1);
      if (i + 1 < r.n && !met[i + 1]) spread(i, 1);
    }
  for (let i = 0; i < r.n; i++) {
    if (met[i]) {
      r.y[i]! += err[i]!;
      r.bank[i] = tilt[i]!;
    } else if (from[i]! > 0) {
      const f = Math.max(1, from[i]!);
      r.y[i]! += sum[i]! / f;
      r.bank[i] = r.bank[i]! * (1 - Math.min(1, from[i]!)) + bank[i]! / f;
    }
  }
}

/** Does this road pass under (x, z), below height y? */
function under(q: BuiltRoad, x: number, z: number, y: number): boolean {
  const lim = (q.halfW + 2.4) ** 2;
  for (let j = 0; j < q.n; j++) if ((q.x[j]! - x) ** 2 + (q.z[j]! - z) ** 2 < lim && q.y[j]! < y - 1.2) return true;
  return false;
}
/** Is a road's centreline within `lim` metres of a point? */
export function near(r: BuiltRoad, x: number, z: number, lim: number): boolean {
  for (let j = 0; j < r.n; j += 2) if ((r.x[j]! - x) ** 2 + (r.z[j]! - z) ** 2 < lim * lim) return true;
  return false;
}

/** World position and heading of a spawn. */
export function spawnPose(map: BuiltMap, k: number): { x: number; y: number; z: number; yaw: number; name: string } {
  const sp = map.def.spawns[k % map.def.spawns.length]!;
  let { x, z, yaw } = sp;
  if (sp.road !== undefined) {
    const r = map.roads[sp.road]!;
    const i = Math.min(r.n - 1, Math.floor((sp.at ?? 0) * r.n));
    const off = r.laneOffsets[r.laneOffsets.length - 1]!;
    x = r.x[i]! - r.tz[i]! * off;
    z = r.z[i]! + r.tx[i]! * off;
    yaw = Math.atan2(-r.tx[i]!, -r.tz[i]!);
  }
  return { x, y: surfaceY(map, x, z), z, yaw, name: sp.name };
}

/** Ground height including bridge decks (spawn helper). */
export function surfaceY(map: BuiltMap, x: number, z: number): number {
  return Math.max(map.hf.height(x, z), map.statics.topAt(x, z));
}
/** Which way is up on the ground there, from its height a metre either side. */
export function slopeAt(map: BuiltMap, x: number, z: number): [number, number, number] {
  const a = (surfaceY(map, x - 1, z) - surfaceY(map, x + 1, z)) / 2,
    b = (surfaceY(map, x, z - 1) - surfaceY(map, x, z + 1)) / 2;
  // A step beside the spot (a wall, a ledge) is not a slope.
  if (Math.hypot(a, b) > 0.9) return [0, 1, 0];
  const l = Math.hypot(a, 1, b);
  return [a / l, 1 / l, b / l];
}
