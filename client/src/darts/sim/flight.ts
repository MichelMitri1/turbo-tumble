import { BOARD } from './board';

/**
 * A dart's flight: released at the oche, a ballistic arc onto the board (a dart is heavy and fast
 * enough that air barely matters over 2 m). World metres: the board face is the plane z = 0 with the
 * bull at (0, BOARD.height, 0); the thrower stands at +z.
 */
export const G = 9.81;
/** A comfortable throw's speed (m/s) — the one your aim assumes. */
export const IDEAL_SPEED = 6.2;

export interface Launch {
  p0: [number, number, number];
  v: [number, number, number];
  /** Flight time (s) and where it meets the board (board coords, m from the bull). */
  t: number;
  impact: [number, number];
}

/** Where a right-handed thrower lets go: in front of the eye, an arm's reach over the oche. */
export function releasePoint(hand: 1 | -1 = 1): [number, number, number] {
  return [0.11 * hand, BOARD.height - 0.07, BOARD.oche - 0.38];
}

/** The velocity that lands on `aim` (board coords) at `speed` (the low, direct arc). */
export function aimVelocity(p0: [number, number, number], aim: [number, number], speed = IDEAL_SPEED): [number, number, number] {
  const dx = aim[0] - p0[0];
  const dy = aim[1] + BOARD.height - p0[1];
  const dz = p0[2];
  // Search the flight time whose launch speed is `speed` (speed falls as the time grows, at first).
  let lo = 0.05;
  let hi = 1.2;
  const sp = (t: number) => Math.hypot(dx / t, (dy + 0.5 * G * t * t) / t, dz / t);
  // Minimum speed is at some t*; take the shorter (flatter) arc below it.
  let tMin = lo;
  let best = Infinity;
  for (let t = lo; t < hi; t += 0.005) {
    const s = sp(t);
    if (s < best) {
      best = s;
      tMin = t;
    }
  }
  hi = tMin;
  if (speed <= best) return [dx / tMin, (dy + 0.5 * G * tMin * tMin) / tMin, -dz / tMin];
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (sp(m) > speed) lo = m;
    else hi = m;
  }
  const t = (lo + hi) / 2;
  return [dx / t, (dy + 0.5 * G * t * t) / t, -dz / t];
}

/** Fly a launch to the board plane. */
export function fly(p0: [number, number, number], v: [number, number, number]): Launch {
  const t = p0[2] / Math.max(0.5, -v[2]);
  const x = p0[0] + v[0] * t;
  const y = p0[1] + v[1] * t - 0.5 * G * t * t;
  return { p0, v, t, impact: [x, y - BOARD.height] };
}

/** Where the dart is at time t of its flight (world), and its heading (unit velocity). */
export function at(l: Launch, t: number): { pos: [number, number, number]; dir: [number, number, number] } {
  const [x0, y0, z0] = l.p0;
  const [vx, vy, vz] = l.v;
  const pos: [number, number, number] = [x0 + vx * t, y0 + vy * t - 0.5 * G * t * t, z0 + vz * t];
  const d: [number, number, number] = [vx, vy - G * t, vz];
  const n = Math.hypot(...d);
  return { pos, dir: [d[0] / n, d[1] / n, d[2] / n] };
}

/**
 * A human throw: aimed at `aim`, but at `speed` (too slow drops low, too fast flies high) and with a
 * sideways error `lateral` (radians, from a crooked flick). Heavier darts hold their line better.
 */
export function humanThrow(aim: [number, number], speed: number, lateral: number, weightG: number, hand: 1 | -1 = 1): Launch {
  const p0 = releasePoint(hand);
  const v = aimVelocity(p0, aim, IDEAL_SPEED);
  const k = speed / IDEAL_SPEED;
  const steady = Math.sqrt(22 / Math.max(14, weightG));
  const a = lateral * steady;
  const vx = v[0] * Math.cos(a) - v[2] * Math.sin(a);
  const vz = v[0] * Math.sin(a) + v[2] * Math.cos(a);
  return fly(p0, [vx * k, v[1] * k, vz * k]);
}
