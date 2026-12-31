/**
 * What makes a road read as a race track, and a public road as a road: kerbs, tire walls on the
 * outside of corners, pit wall, grandstand, start gantry, braking boards, chevrons and marker
 * posts. Everything here is placed from the road's own curvature and checked for clearance, and
 * the solid parts get colliders, so the server and the AI meet the same track as the player.
 */
import { Surf } from '../sim/heightfield';
import type { BuildCtx, BuiltRoad } from './mapgen';

/** A run of samples along a road (wraps on closed roads). */
export interface Kerb {
  road: number;
  side: -1 | 1;
  i0: number;
  count: number;
}
/** One 2.4 m length of wall. */
export interface WallPart {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Which wall it belongs to (for drawing them in groups). */
  group: number;
}
export interface Gantry {
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  text: string;
  dirt: boolean;
}
export interface Trackside {
  kerbs: Kerb[];
  tires: WallPart[];
  /** Concrete with advertising (`ad` = which panel) or plastic blocks on dirt. */
  barriers: (WallPart & { len: number; ad: number; plastic: boolean })[];
  gantries: Gantry[];
}

export interface Bend {
  i0: number;
  count: number;
  apex: number;
  /** +1 turns right. */
  dir: 1 | -1;
  angle: number;
  /** Tightest radius (m). */
  radius: number;
}

const shoulder = (r: BuiltRoad): number => r.def.shoulder ?? (r.def.kind === 'highway' ? 3 : r.def.kind === 'dirt' ? 0.6 : 1.4);

/** Bends of a road, from its smoothed curvature. */
export function bends(r: BuiltRoad, minCurv: number, minAngle: number): Bend[] {
  const n = r.n;
  const at = (i: number) => (r.closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
  const k = Float32Array.from({ length: n }, (_, i) => {
    const a = at(i - 4),
      b = at(i + 4);
    return (r.tx[a]! * r.tz[b]! - r.tz[a]! * r.tx[b]!) / 16;
  });
  const out: Bend[] = [];
  // On a closed road begin on a straight so no bend is split.
  let first = 0;
  if (r.closed) while (first < n && Math.abs(k[first]!) > minCurv) first++;
  for (let q = 0; q < n; q++) {
    const i = at(first + q);
    if (Math.abs(k[i]!) < minCurv) continue;
    const dir = k[i]! > 0 ? 1 : -1;
    let count = 0,
      angle = 0,
      apex = i;
    while (q + count < n && k[at(i + count)]! * dir > minCurv * 0.7) {
      const j = at(i + count);
      angle += k[j]! * 2;
      if (Math.abs(k[j]!) > Math.abs(k[apex]!)) apex = j;
      count++;
    }
    if (Math.abs(angle) > minAngle) out.push({ i0: i, count, apex, dir, angle, radius: 1 / Math.abs(k[apex]!) });
    q += count;
  }
  return out;
}

export function buildTrackside(c: BuildCtx): void {
  const { map, hf } = c;
  const T = map.trackside;
  let group = 0;
  map.roads.forEach((r, ri) => {
    if (!r.def.circuit) return;
    const n = r.n;
    const at = (i: number) => ((i % n) + n) % n;
    const dirt = r.def.kind === 'dirt';
    const sh = shoulder(r);
    const pt = (i: number, lat: number): [number, number] => [r.x[at(i)]! - r.tz[at(i)]! * lat, r.z[at(i)]! + r.tx[at(i)]! * lat];
    /** Clear of every road (this one too, except around sample i) and of everything solid. */
    const clear = (x: number, z: number, i: number, margin: number) => {
      for (let qi = 0; qi < map.roads.length; qi++) {
        const q = map.roads[qi]!;
        const lim = q.halfW + shoulder(q) + margin;
        for (let j = 0; j < q.n; j += 2) {
          if (qi === ri) {
            const d = Math.abs(j - at(i));
            if (Math.min(d, n - d) < 8) continue;
          }
          if ((q.x[j]! - x) ** 2 + (q.z[j]! - z) ** 2 < lim * lim) return false;
        }
      }
      return !map.statics.boxes.some((b) => b.kind !== 'rail' && Math.hypot(b.cx - x, b.cz - z) < Math.hypot(b.hx, b.hz) + margin);
    };
    const yawAt = (i: number) => Math.atan2(-r.tx[at(i)]!, -r.tz[at(i)]!);
    const list = r.def.rails === 'all' ? [] : bends(r, dirt ? 1 / 130 : 1 / 120, 0.3);

    for (const b of list) {
      const out = -b.dir as 1 | -1;
      if (!dirt) {
        // Inside through the bend, outside on the way in and on the way out.
        T.kerbs.push({ road: ri, side: b.dir, i0: b.i0 + 1, count: Math.max(6, b.count - 2) });
        T.kerbs.push({ road: ri, side: out, i0: b.i0 + b.count - 4, count: 15 });
        if (b.radius < 60) T.kerbs.push({ road: ri, side: out, i0: b.i0 - 11, count: 12 });
      }
      // Wall round the outside, where a car that misses the bend would go.
      if (b.radius > (dirt ? 95 : 75)) continue;
      const run = dirt ? 4.5 : 9;
      let px = NaN,
        pz = NaN;
      group++;
      let k = 0;
      for (let i = b.i0 + Math.floor(b.count * 0.12); i < b.i0 + b.count + (dirt ? 4 : 9); i++) {
        const lat = out * (r.halfW + sh + run);
        const [x, z] = pt(i, lat);
        const [x2, z2] = pt(i + 1, lat);
        const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x, z2 - z) / 0.4));
        for (let q = 0; q < steps; q++) {
          const ax = x + ((x2 - x) * q) / steps,
            az = z + ((z2 - z) * q) / steps;
          if (Number.isFinite(px) && Math.hypot(ax - px, az - pz) < 2.4) continue;
          const yaw = Number.isFinite(px) ? Math.atan2(-(ax - px), -(az - pz)) : yawAt(i);
          const mx = Number.isFinite(px) ? (ax + px) / 2 : ax,
            mz = Number.isFinite(px) ? (az + pz) / 2 : az;
          const gap = !Number.isFinite(px) || Math.hypot(ax - px, az - pz) > 3.2;
          px = ax;
          pz = az;
          if (gap || !clear(mx, mz, i, 1.2)) continue;
          const y = hf.height(mx, mz);
          if (Math.abs(y - r.y[at(i)]!) > 2.5) continue;
          if (dirt) {
            T.barriers.push({ x: mx, y, z: mz, yaw, group, len: 2.3, ad: k++, plastic: true });
            map.statics.addBox(mx, y + 0.45, mz, 0.6, 1, 2.4, yaw, 0, 0, 'plastic', 0.4);
          } else {
            T.tires.push({ x: mx, y, z: mz, yaw, group });
            map.statics.addBox(mx, y + 0.5, mz, 1.24, 1.1, 2.5, yaw, 0, 0, 'tires', 0.6);
          }
        }
      }
    }

    // Boards counting down to the heavy braking zones, on the outside.
    if (!dirt)
      for (const b of list) {
        if (b.radius > 48) continue;
        const out = -b.dir;
        [150, 100, 50].forEach((d) => {
          const i = b.i0 - Math.round(d / 2);
          // Only if the approach is straight that far back.
          if (list.some((o) => o !== b && inRun(at(i), o, n))) return;
          const [x, z] = pt(i, out * (r.halfW + sh + 0.9));
          if (clear(x, z, i, 0.6)) map.knocks.push({ kind: 'board', x, y: hf.height(x, z), z, yaw: yawAt(i), label: String(d) });
        });
      }

    // Start: gantry across the road, pits on one side and a stand on the other where there is room.
    const i0 = Math.round((r.def.start ?? 0) * n);
    const wide = (r.halfW + sh + (r.def.rails === 'all' ? 1.2 : 0.8)) * 2;
    const gy = r.y[at(i0 + 2)]!;
    T.gantries.push({ x: r.x[at(i0 + 2)]!, y: gy, z: r.z[at(i0 + 2)]!, yaw: yawAt(i0 + 2), width: wide, text: dirt ? 'RED MESA RALLYCROSS' : r.def.rails === 'all' ? 'HALVORSEN SPEEDBOWL' : 'HALVORSEN CIRCUIT', dirt });
    for (const side of [-1, 1]) {
      const [x, z] = pt(i0 + 2, (side * wide) / 2);
      map.statics.addBox(x, gy + 3, z, 0.5, 7, 0.5, yawAt(i0 + 2), 0, 0, 'pole');
    }
    if (dirt) return;
    const place = (side: number, back: number, len: number, depth: number, height: number, style: 'stand' | 'pit', along: number, color: string) => {
      const i = i0 + along;
      const [x, z] = pt(i, side * (r.halfW + sh + back + depth / 2));
      for (const u of [-0.5, 0, 0.5]) {
        const [qx, qz] = pt(i + Math.round((u * len) / 2), side * (r.halfW + sh + back + depth / 2));
        if (!clear(qx, qz, i + Math.round((u * len) / 2), depth / 2 + 1)) return false;
      }
      c.prop({ kind: 'building', style, cx: x, cy: gy + height / 2, cz: z, sx: depth, sy: height, sz: len, yaw: yawAt(i) + (side > 0 ? Math.PI : 0), color });
      return true;
    };
    const walls = r.def.rails !== 'all';
    const pit = [1, -1].find((side) => place(side, walls ? 17 : 12, 64, 12, 7, 'pit', -4, '#d5d8da'));
    for (const side of [1, -1]) if (side !== pit) for (const along of walls ? [-26, 4, 34] : [-30, 0, 30]) place(side, walls ? 9 : 7, 52, 13, 8, 'stand', along, '#9aa3aa');
    if (walls)
      for (const side of [-1, 1]) {
        group++;
        const pitSide = side === pit;
        for (let i = i0 - 44; i < i0 + 56; i += 2) {
          const [x, z] = pt(i, side * (r.halfW + sh + (pitSide ? 1.6 : 4)));
          // A gap in the pit wall for the pit lane at each end.
          if (!clear(x, z, i, 0.5)) continue;
          const y = hf.height(x, z);
          T.barriers.push({ x, y, z, yaw: yawAt(i) + (side > 0 ? Math.PI : 0), group, len: 4, ad: Math.floor((i - i0 + 200) / 4), plastic: false });
          map.statics.addBox(x, y + 0.5, z, 0.45, 1.05, 4.05, yawAt(i), 0, 0, 'barrier', 0.4);
        }
      }
  });

  // Kerbs are paved.
  for (const k of T.kerbs) {
    const r = map.roads[k.road]!;
    for (let q = 0; q < k.count; q++) {
      const i = (((k.i0 + q) % r.n) + r.n) % r.n;
      const lat = k.side * (r.halfW + 0.6);
      const ix = Math.floor((r.x[i]! - r.tz[i]! * lat - hf.x0) / hf.cell),
        iz = Math.floor((r.z[i]! + r.tx[i]! * lat - hf.z0) / hf.cell);
      if (ix >= 0 && iz >= 0 && ix < hf.n && iz < hf.n) hf.surf[iz * hf.n + ix] = Surf.Concrete;
    }
  }
}

function inRun(i: number, b: Bend, n: number): boolean {
  return (i - b.i0 + n) % n < b.count;
}

/** Marker posts and chevrons on public roads. */
export function roadsideSigns(c: BuildCtx): void {
  const { map, hf } = c;
  const town = (ri: number, i: number) => map.walks.some((w) => w.road === ri && i > w.i0 - 6 && i < w.i1 + 6);
  map.roads.forEach((r, ri) => {
    if (r.def.circuit || r.def.kind === 'dirt' || r.def.kind === 'track' || r.def.flatY !== undefined) return;
    const off = r.halfW + shoulder(r) + (r.def.kind === 'highway' ? 1.2 : 0.35);
    const put = (i: number, side: number, kind: 'post' | 'chevron', yaw: number, label?: string) => {
      const x = r.x[i]! - r.tz[i]! * side * off,
        z = r.z[i]! + r.tx[i]! * side * off;
      if (r.bridge[i] || map.roads.some((q, qi) => qi !== ri && close(q, x, z, q.halfW + 3))) return;
      map.knocks.push({ kind, x, y: hf.height(x, z), z, yaw, label });
    };
    const sharp = r.def.kind === 'road' ? bends(r, 1 / 75, 0.55) : [];
    const inSharp = (i: number) => sharp.some((b) => i >= b.i0 - 2 && i <= b.i0 + b.count + 2);
    for (let i = 12; i < r.n - 12; i += 25) {
      if (town(ri, i) || inSharp(i)) continue;
      for (const side of [-1, 1]) put(i, side, 'post', Math.atan2(-r.tx[i]!, -r.tz[i]!));
    }
    for (const b of sharp) {
      if (town(ri, b.i0)) continue;
      const step = Math.max(4, Math.round(b.count / 5));
      for (let i = b.i0 + 2; i < b.i0 + b.count; i += step) {
        // One for each direction of travel, on the outside, facing the driver.
        const yaw = Math.atan2(-r.tx[i]!, -r.tz[i]!);
        put(i, -b.dir, 'chevron', yaw, b.dir > 0 ? '>' : '<');
        put(Math.min(r.n - 1, i + 1), -b.dir, 'chevron', yaw + Math.PI, b.dir > 0 ? '<' : '>');
      }
    }
  });
}

function close(r: BuiltRoad, x: number, z: number, lim: number): boolean {
  for (let j = 0; j < r.n; j += 2) if ((r.x[j]! - x) ** 2 + (r.z[j]! - z) ** 2 < lim * lim) return true;
  return false;
}
