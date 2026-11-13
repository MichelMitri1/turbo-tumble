/**
 * A suction dart's flight: ballistic (40 g of front-weighted silicone over 2–3 m — the air barely
 * matters), its nose following the velocity (the fins keep it pointing where it goes). What you
 * choose is the arc: a flat "dart" throw is accurate in length but arrives at a shallow angle and
 * skids; a high lob comes down cup-first and sticks — but hangs in the air longer.
 */
export const G = 9.81;
export type V3 = [number, number, number];

export interface Launch {
  p0: V3;
  v: V3;
}

/** Where you let go: right hand, in front of the hip/chest, just behind the toss line. */
export function releasePoint(hand: 1 | -1 = 1, tall = 1.32): V3 {
  return [0.17 * hand, 0.18, tall];
}

/** Launch velocity from p0 onto `target` (x, y, z) with the arc rising at `loftDeg` above level. */
export function solveLaunch(p0: V3, target: V3, loftDeg: number): V3 {
  const dx = target[0] - p0[0];
  const dy = target[1] - p0[1];
  const d = Math.max(0.2, Math.hypot(dx, dy));
  const dz = target[2] - p0[2];
  let a = (loftDeg * Math.PI) / 180;
  // The arc must reach: d·tan(a) > dz (always true downhill; clamp for safety).
  const minA = Math.atan2(dz, d) + 0.05;
  if (a < minA) a = minA;
  const c = Math.cos(a);
  const v2 = (G * d * d) / (2 * c * c * (d * Math.tan(a) - dz));
  const v = Math.sqrt(Math.max(0.01, v2));
  const h = v * c;
  return [(h * dx) / d, (h * dy) / d, v * Math.sin(a)];
}

export function pos(l: Launch, t: number): V3 {
  return [l.p0[0] + l.v[0] * t, l.p0[1] + l.v[1] * t, l.p0[2] + l.v[2] * t - 0.5 * G * t * t];
}
export function vel(l: Launch, t: number): V3 {
  return [l.v[0], l.v[1], l.v[2] - G * t];
}

/** When the flight comes down through height z (the later root), or -1 if it never does. */
export function timeToZ(l: Launch, z: number): number {
  const a = -0.5 * G;
  const b = l.v[2];
  const c = l.p0[2] - z;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  return (-b - Math.sqrt(disc)) / (2 * a);
}

/**
 * A human (or bot) throw at `aim`: the ideal velocity, scaled by `speed` (1 = right) and turned by
 * `lateral` radians (+ right). A 2 % harder throw lands ~4 % long.
 */
export function throwAt(p0: V3, aim: V3, loftDeg: number, speed: number, lateral: number): Launch {
  const v = solveLaunch(p0, aim, loftDeg);
  const c = Math.cos(-lateral);
  const s = Math.sin(-lateral);
  return { p0, v: [(v[0] * c - v[1] * s) * speed, (v[0] * s + v[1] * c) * speed, v[2] * speed] };
}
