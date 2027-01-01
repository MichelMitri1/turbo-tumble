/** Small helpers for drawing maps: outlines of roads and soft masks for terrain. */
import { smoothstep } from './noise';

export const ellipse = (cx: number, cz: number, rx: number, rz: number, n: number, wob = 0, seed = 1): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const w = 1 + wob * Math.sin(a * 3 + seed) + wob * 0.6 * Math.cos(a * 5 + seed * 2);
    return [cx + Math.cos(a) * rx * w, cz + Math.sin(a) * rz * w] as [number, number];
  });

/** Two straights joined by half circles. */
export function stadium(halfLen: number, r: number, z0 = 0): [number, number][] {
  const pts: [number, number][] = [];
  for (let x = -halfLen; x < halfLen; x += 140) pts.push([x, z0 + r]);
  for (let k = 0; k < 8; k++) {
    const a = Math.PI / 2 - (k / 8) * Math.PI;
    pts.push([halfLen + Math.cos(a) * r, z0 + Math.sin(a) * r]);
  }
  for (let x = halfLen; x > -halfLen; x -= 140) pts.push([x, z0 - r]);
  for (let k = 0; k < 8; k++) {
    const a = -Math.PI / 2 - (k / 8) * Math.PI;
    pts.push([-halfLen + Math.cos(a) * r, z0 + Math.sin(a) * r]);
  }
  return pts;
}

/** 1 inside a box, falling to 0 over `soft` metres outside it. */
export const boxMask = (x: number, z: number, x0: number, z0: number, x1: number, z1: number, soft: number): number => 1 - smoothstep(0, soft, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)));
/** 1 at the middle, 0 from radius r. */
export const discMask = (x: number, z: number, cx: number, cz: number, r: number): number => 1 - smoothstep(0, r, Math.hypot(x - cx, z - cz));
/** Distance from a point to a line of points. */
export function distTo(x: number, z: number, pts: readonly (readonly [number, number])[]): number {
  let best = 1e18;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!,
      [bx, bz] = pts[i + 1]!;
    const dx = bx - ax,
      dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2);
  }
  return Math.sqrt(best);
}
/** Rectangle with round corners, clockwise seen from above. */
export function roundRect(cx: number, cz: number, hx: number, hz: number, r: number, gap = 90): [number, number][] {
  const out: [number, number][] = [];
  const side = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / gap));
    for (let k = 0; k <= n; k++) out.push([cx + ax + ((bx - ax) * k) / n, cz + az + ((bz - az) * k) / n]);
  };
  const turn = (x: number, z: number, a0: number) => {
    for (let k = 1; k < 5; k++) {
      const a = a0 + (k / 5) * (Math.PI / 2);
      out.push([cx + x + Math.cos(a) * r, cz + z + Math.sin(a) * r]);
    }
  };
  side(-hx + r, -hz, hx - r, -hz);
  turn(hx - r, -hz + r, -Math.PI / 2);
  side(hx, -hz + r, hx, hz - r);
  turn(hx - r, hz - r, 0);
  side(hx - r, hz, -hx + r, hz);
  turn(-hx + r, hz - r, Math.PI / 2);
  side(-hx, hz - r, -hx, -hz + r);
  turn(-hx + r, -hz + r, Math.PI);
  return out;
}
/** A line with a height at every point: how high the land may stand near it (sides rise at `slope`). */
export interface Valley {
  pts: [number, number, number][];
  flat: number;
  slope: number;
}
export function under(x: number, z: number, list: readonly Valley[]): number {
  let cap = 1e9;
  for (const v of list)
    for (let i = 0; i + 1 < v.pts.length; i++) {
      const [ax, az, ay] = v.pts[i]!,
        [bx, bz, by] = v.pts[i + 1]!;
      const dx = bx - ax,
        dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const y = ay + (by - ay) * t;
      // Cheap reject before the square root.
      if (y >= cap) continue;
      cap = Math.min(cap, y + Math.max(0, Math.hypot(ax + dx * t - x, az + dz * t - z) - v.flat) * v.slope);
    }
  return cap;
}
