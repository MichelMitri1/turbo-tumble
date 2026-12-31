/**
 * Turns a map definition into a physical world: noise terrain sampled into the heightfield,
 * roads as splines with smoothed grades, superelevated curves, cut-and-fill embankments baked into
 * the terrain, automatic bridges where the road leaves the ground (deck boxes + rails), guard
 * rails, median barriers, AI lanes, trees with trunk colliders and building blocks.
 */
import { Heightfield, Surf } from '../sim/heightfield';
import { Statics } from '../sim/statics';
import { mulberry, smoothstep } from './noise';
import { buildTrackside, roadsideSigns, type Trackside } from './trackside';

export type RoadKind = 'highway' | 'road' | 'dirt' | 'track';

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
  /** Fixed elevation instead of following the terrain (test tracks). */
  flatY?: number;
  oneWay?: boolean;
  /** Race circuit: gets kerbs, run-off, tire walls, boards and a start gantry (world/trackside.ts). */
  circuit?: string;
  /** Where that circuit's start line is, as a fraction of the road's length. */
  start?: number;
  /** Earth tabletops across the whole road: take-off at fraction `at`, height, ramp and top lengths (m). */
  jumps?: { at: number; h: number; up: number; top: number; down: number }[];
}

export interface BoxProp {
  kind: 'wall' | 'barrier' | 'ramp' | 'container' | 'pole' | 'block' | 'building' | 'tire' | 'cone' | 'bump';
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
  /** How a building is drawn. */
  style?: 'house' | 'shop' | 'block' | 'hall' | 'pit' | 'tower' | 'stand' | 'canopy' | 'pump';
}

/** Light roadside furniture that a car knocks over (drawn and animated only; it has no collider). */
export interface Knock {
  kind: 'cone' | 'post' | 'chevron' | 'board' | 'sign';
  x: number;
  y: number;
  z: number;
  yaw: number;
  label?: string;
}

export interface MapDef {
  id: string;
  name: string;
  blurb: string;
  size: number;
  cell: number;
  seed: number;
  sky: 'day' | 'dusk' | 'overcast';
  water?: number;
  height(x: number, z: number): number;
  /** Ground surface by position/slope/height. */
  ground(x: number, z: number, h: number, slope: number): Surf;
  roads: RoadDef[];
  trees: { density: number; kinds: ('pine' | 'oak' | 'cactus' | 'shrub')[]; minH?: number; maxH?: number; maxSlope?: number };
  build?(ctx: BuildCtx): void;
  /** Spawn points; with `road`, placed in the right-hand lane at fraction `at` of that road. */
  spawns: { name: string; x: number; z: number; yaw: number; road?: number; at?: number }[];
  fog: [string, number, number];
  /** Paint the flat pad areas: [x0, z0, x1, z1, surf, height]. */
  pads?: [number, number, number, number, Surf, number][];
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
  rails: { x: Float32Array; y: Float32Array; z: Float32Array; n: number }[];
  barriers: { x: Float32Array; y: Float32Array; z: Float32Array; n: number }[];
  /** Kerbs, tire walls, gantries and the rest of a race track. */
  trackside: Trackside;
  knocks: Knock[];
  /** Street lamps: base position, heading of the arm. */
  lamps: { x: number; y: number; z: number; yaw: number }[];
  /** Pavements in town: road index, sample range. */
  walks: { road: number; i0: number; i1: number }[];
  /** Distance to the nearest road per heightfield vertex (for scattering). */
  roadDist: Float32Array;
}

export interface BuildCtx {
  hf: Heightfield;
  map: BuiltMap;
  rnd: () => number;
  prop(p: Partial<BoxProp> & Pick<BoxProp, 'kind' | 'cx' | 'cz' | 'sx' | 'sy' | 'sz'>): void;
  ground(x: number, z: number): number;
  /** Buildings lining a road (both sides). */
  lineRoad(road: number, from: number, to: number, opts: { setback: number; spacing: number; depth: [number, number]; height: [number, number]; width: [number, number]; colors: string[] }): void;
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
    smoothArr(r.y, (d.smooth ?? (d.kind === 'highway' ? 160 : d.kind === 'dirt' ? 20 : 60)) / SPACING, r.closed);
    const g = (d.maxGrade ?? (d.kind === 'highway' ? 0.055 : d.kind === 'dirt' ? 0.25 : 0.1)) * SPACING;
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
  // Junctions: a road that starts or ends on another road meets it at that road's height.
  roads.forEach((r, ri) => {
    if (r.closed) return;
    for (const end of [0, r.n - 1]) {
      const ex = r.x[end]!,
        ez = r.z[end]!;
      let bd = 1e9,
        by = 0,
        bh = 0;
      roads.forEach((o, oi) => {
        if (oi === ri) return;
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
      const blend = 40;
      for (let i = 0; i < r.n; i++) {
        const ds = Math.abs(r.s[i]! - r.s[end]!);
        if (ds >= blend) continue;
        const t = ds / blend;
        const w = 1 - t * t * (3 - 2 * t);
        r.y[i] = r.y[i]! + (by - r.y[i]!) * w;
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
  // Banking from curvature, bridges where the road leaves the ground.
  for (const r of roads) {
    const maxBank = r.def.bank ?? (r.def.kind === 'highway' ? 0.06 : r.def.kind === 'road' ? 0.04 : 0);
    const curv = new Float32Array(r.n);
    for (let i = 0; i < r.n; i++) {
      const a = r.closed ? (i - 3 + r.n) % r.n : Math.max(0, i - 3);
      const b = r.closed ? (i + 3) % r.n : Math.min(r.n - 1, i + 3);
      const cross = r.tx[a]! * r.tz[b]! - r.tz[a]! * r.tx[b]!;
      curv[i] = cross / (SPACING * 6);
    }
    smoothArr(curv, 10, r.closed, 2);
    for (let i = 0; i < r.n; i++) {
      // Positive curvature turns right; bank > 0 drops the right (inside) edge.
      r.bank[i] = Math.max(-1, Math.min(1, curv[i]! * 260)) * maxBank;
      const ground = tH(r.x[i]!, r.z[i]!);
      const lift = r.y[i]! - ground;
      if (r.def.kind !== 'dirt' && (lift > 10 || (hf.water > -1e8 && ground < hf.water + 0.3))) r.bridge[i] = 1;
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

  // Bake roads into the heightfield.
  const best = new Float32Array(W * W).fill(1e9);
  const bestD = new Float32Array(W * W).fill(1e9);
  const bestH = new Float32Array(W * W);
  const bestKind = new Int8Array(W * W).fill(-1);
  const bestEmb = new Float32Array(W * W);
  roads.forEach((r, ri) => {
    const sh = r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : r.def.kind === 'dirt' ? 0.6 : 1.4);
    for (let i = 0; i < r.n; i++) {
      if (r.bridge[i]) continue;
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
          // The closest sample wins (of any road), but a track never cuts through a paved one's bed.
          const q = d + Math.abs(along) * 0.5 + (r.def.kind === 'dirt' ? 10 : 0);
          if (q < bestD[k]!) {
            bestD[k] = q;
            best[k] = d;
            const crown = r.def.kind === 'highway' ? 0 : -0.015 * Math.min(d, r.halfW);
            bestH[k] = r.y[i]! + grade * along + (r.bank[i]! + twist * along) * Math.max(-r.halfW - sh, Math.min(r.halfW + sh, -lat)) + crown;
            bestKind[k] = ri;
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
      const sh = r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : r.def.kind === 'dirt' ? 0.6 : 1.4);
      const emb = bestEmb[k]!;
      const d = best[k]!;
      const inner = r.halfW + sh;
      if (d <= inner) h = bestH[k]!;
      else h = bestH[k]! + (h - bestH[k]!) * smoothstep(0, emb, d - inner);
    }
    hf.h[k] = h;
  }
  // Pads keep exact heights.
  for (const [x0, z0, x1, z1, , ph] of def.pads ?? [])
    for (let iz = 0; iz <= n; iz++)
      for (let ix = 0; ix <= n; ix++) {
        const x = hf.vx(ix),
          z = hf.vz(iz);
        if (x >= x0 && x <= x1 && z >= z0 && z <= z1) hf.h[iz * W + ix] = ph;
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
        const sh = r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : r.def.kind === 'dirt' ? 0.6 : 1.4);
        if (d <= r.halfW + def.cell * 0.5) surf = r.def.kind === 'dirt' ? Surf.Dirt : Surf.Asphalt;
        else if (d <= r.halfW + sh) surf = r.def.kind === 'dirt' ? Surf.Dirt : Surf.Gravel;
      }
      for (const [x0, z0, x1, z1, ps] of def.pads ?? []) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) surf = ps;
      hf.surf[iz * n + ix] = surf;
    }

  const statics = new Statics();
  const map: BuiltMap = { def, hf, statics, roads, lanes: [], trees: [], props: [], rails: [], barriers: [], trackside: { kerbs: [], tires: [], barriers: [], gantries: [] }, knocks: [], lamps: [], walks: [], roadDist };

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
      return !q.bridge[k] && Math.abs(q.y[k]! - y) < 2.5;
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
      const sides = isBridge ? [-1, 1] : railSides;
      for (const side of sides) {
        // Right normal = (−tz, tx).
        const nx = -(r.tz[a]! + r.tz[b]!) / 2,
          nz = (r.tx[a]! + r.tx[b]!) / 2;
        const off = (r.halfW + (r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : 1.4)) * (isBridge ? 0.4 : 0.92)) * side;
        const rx = mx + nx * off,
          rz = mz + nz * off;
        if (!isBridge && opening(r, rx, rz, my)) continue;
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
        const has = isBridge || railSides.includes(side);
        if (!has) {
          flush();
          continue;
        }
        const nx = -r.tz[a]!,
          nz = r.tx[a]!;
        const off = (r.halfW + (r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : 1.4)) * (isBridge ? 0.4 : 0.92)) * side;
        const rx = r.x[a]! + nx * off,
          rz = r.z[a]! + nz * off;
        if (!isBridge && opening(r, rx, rz, r.y[a]!)) {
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

  // AI lanes: right-hand traffic.
  roads.forEach((r, ri) => {
    if (!r.def.speed) return;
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
  const ctx: BuildCtx = {
    hf,
    map,
    rnd,
    ground: (x, z) => hf.height(x, z),
    prop(p) {
      const full: BoxProp = { cy: hf.height(p.cx, p.cz) + p.sy / 2, yaw: 0, pitch: 0, roll: 0, ...p };
      if (full.kind === 'cone') {
        map.knocks.push({ kind: 'cone', x: full.cx, y: full.cy - full.sy / 2, z: full.cz, yaw: rnd() * 6 });
        return;
      }
      map.props.push(full);
      statics.addBox(full.cx, full.cy, full.cz, full.sx, full.sy, full.sz, full.yaw, full.pitch, full.roll, full.kind, full.kind === 'ramp' ? 0.9 : 0.5, Surf.Concrete);
    },
    lineRoad(ri, from, to, o) {
      const r = roads[ri]!;
      const i0 = Math.floor(from * (r.n - 1)),
        i1 = Math.floor(to * (r.n - 1));
      map.walks.push({ road: ri, i0, i1 });
      // Street lamps, alternating sides.
      for (let i = i0 + 6, k = 0; i < i1; i += 17, k++) {
        const side = k % 2 ? 1 : -1;
        const x = r.x[i]! - r.tz[i]! * side * (r.halfW + 1.2),
          z = r.z[i]! + r.tx[i]! * side * (r.halfW + 1.2);
        if (roads.some((q, qi) => qi !== ri && near(q, x, z, q.halfW + 2.5))) continue;
        const y = hf.height(x, z);
        map.lamps.push({ x, y, z, yaw: Math.atan2(r.tz[i]! * side, -r.tx[i]! * side) });
        statics.addBox(x, y + 2, z, 0.22, 4, 0.22, 0, 0, 0, 'pole');
      }
      for (const side of [-1, 1]) {
        let s = r.s[Math.floor(from * (r.n - 1))]!;
        const sEnd = r.s[Math.floor(to * (r.n - 1))]!;
        while (s < sEnd) {
          const wid = o.width[0] + rnd() * (o.width[1] - o.width[0]);
          const i = Math.min(r.n - 1, Math.round(s / SPACING));
          const dep = o.depth[0] + rnd() * (o.depth[1] - o.depth[0]);
          const hgt = o.height[0] + rnd() * (o.height[1] - o.height[0]);
          const nx = -r.tz[i]!,
            nz = r.tx[i]!;
          const off = side * (r.halfW + o.setback + dep / 2);
          const cx = r.x[i]! + nx * off,
            cz = r.z[i]! + nz * off;
          const yaw = Math.atan2(-r.tx[i]!, -r.tz[i]!);
          const base = Math.min(hf.height(cx, cz), r.y[i]!) - 0.5;
          // Keep blocks off every other road (cross streets, the highway, ...).
          const ca = Math.cos(yaw),
            sa = Math.sin(yaw);
          let clear = true;
          for (let u = -1; u <= 1 && clear; u += 0.5)
            for (let w = -1; w <= 1 && clear; w += 0.5) {
              const lx = (u * dep) / 2 + u * 2,
                lz = (w * wid) / 2 + w * 2;
              const qx = cx + lx * ca + lz * sa,
                qz = cz - lx * sa + lz * ca;
              for (let oi = 0; oi < roads.length && clear; oi++) {
                const o = roads[oi]!;
                const lim = o.halfW + (oi === ri ? 0.5 : 2.5);
                for (let j = 0; j < o.n; j += 2) {
                  const ex = o.x[j]! - qx,
                    ez = o.z[j]! - qz;
                  if (ex * ex + ez * ez < lim * lim) {
                    clear = false;
                    break;
                  }
                }
              }
            }
          if (clear && rnd() > 0.12) {
            const b: BoxProp = { kind: 'building', cx, cy: base + hgt / 2, cz, sx: dep, sy: hgt, sz: wid, yaw, pitch: 0, roll: 0, color: o.colors[Math.floor(rnd() * o.colors.length)]!, style: hgt < 6.6 ? 'house' : ri === 1 ? 'shop' : 'block' };
            map.props.push(b);
            statics.addBox(b.cx, b.cy, b.cz, b.sx, b.sy, b.sz, yaw, 0, 0, 'building');
          }
          s += wid + o.spacing;
        }
      }
    },
  };
  def.build?.(ctx);
  buildTrackside(ctx);
  roadsideSigns(ctx);

  // Trees, clear of buildings, stands and tire walls.
  const occupied = new Set<string>();
  for (const b of statics.boxes) {
    if (b.kind === 'rail' || b.kind === 'barrier' || b.kind === 'deck') continue;
    const r = Math.hypot(b.hx, b.hz) + 5;
    for (let u = -r; u <= r; u += 4) for (let w = -r; w <= r; w += 4) occupied.add(`${Math.floor((b.cx + u) / 4)},${Math.floor((b.cz + w) / 4)}`);
  }
  const blocked = (x: number, z: number) => occupied.has(`${Math.floor(x / 4)},${Math.floor(z / 4)}`);
  const T = def.trees;
  const maxSlope = T.maxSlope ?? 0.6;
  const cellT = 9;
  for (let z = hf.z0 + 20; z < -hf.z0 - 20; z += cellT)
    for (let x = hf.x0 + 20; x < -hf.x0 - 20; x += cellT) {
      const px = x + (rnd() - 0.5) * cellT,
        pz = z + (rnd() - 0.5) * cellT;
      const ix = Math.round((px - hf.x0) / def.cell),
        iz = Math.round((pz - hf.z0) / def.cell);
      const k = iz * W + ix;
      if (roadDist[k]! < 14) continue;
      const h = hf.height(px, pz);
      if (h < (T.minH ?? -1e9) || h > (T.maxH ?? 1e9) || h < hf.water + 0.5) continue;
      const sl = Math.hypot(hf.height(px + 2, pz) - h, hf.height(px, pz + 2) - h) / 2;
      if (sl > maxSlope) continue;
      const sfc = hf.surfaceAt(px, pz);
      if (sfc === Surf.Asphalt || sfc === Surf.Concrete || sfc === Surf.Gravel) continue;
      if (blocked(px, pz)) continue;
      const dens = T.density * (0.5 + 0.5 * Math.sin(px * 0.011 + Math.cos(pz * 0.007) * 2) * Math.cos(pz * 0.013 - px * 0.004));
      if (rnd() > dens) continue;
      const kind = Math.floor(rnd() * T.kinds.length);
      const kname = T.kinds[kind]!;
      const s = 0.7 + rnd() * 0.7;
      map.trees.push({ x: px, y: h, z: pz, s, kind: ['pine', 'oak', 'cactus', 'shrub'].indexOf(kname), rot: rnd() * Math.PI * 2 });
      if (kname !== 'shrub' && roadDist[k]! < 80) statics.addBox(px, h + 2, pz, 0.45 * s, 4, 0.45 * s, 0, 0, 0, 'trunk', 0.5);
    }
  statics.finalize();
  return map;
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
