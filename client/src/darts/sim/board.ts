/**
 * The regulation dartboard (WDF / PDC): 451 mm across, numbers clockwise from the top. All distances
 * in metres, board-face coordinates: x right, y up, origin at the bull's centre.
 */
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

export const BOARD = {
  /** Whole board face (the number ring sits outside the doubles). */
  radius: 0.2255,
  bullIn: 0.00635, // inner bull (50): 12.7 mm across
  bullOut: 0.0159, // outer bull (25): 31.8 mm across
  trebleIn: 0.099,
  trebleOut: 0.107,
  doubleIn: 0.162,
  doubleOut: 0.17,
  /** Round wire of the spider (~1.4 mm). */
  wire: 0.0007,
  /** The bull's height off the floor, and the oche's distance from the board face. */
  height: 1.73,
  oche: 2.37,
} as const;

export type Ring = 'miss' | 'single' | 'double' | 'treble' | 'outer' | 'bull';

export interface Hit {
  /** Score of the dart (0 off the board). */
  score: number;
  /** The number hit (25 for either bull, 0 for a miss). */
  num: number;
  /** 1 single, 2 double, 3 treble (the bull: 1 outer, 2 inner). */
  mult: number;
  ring: Ring;
  /** How close to a wire it landed (m) — very close darts can bounce out. */
  wireDist: number;
}

const SEG = (Math.PI * 2) / 20;

/** Angle from straight up, clockwise (radians, 0 … 2π). */
function bearing(x: number, y: number): number {
  const a = Math.atan2(x, y);
  return a < 0 ? a + Math.PI * 2 : a;
}

/** Which number's segment a point is in. */
export function segmentAt(x: number, y: number): number {
  const i = Math.floor((bearing(x, y) + SEG / 2) / SEG) % 20;
  return ORDER[i]!;
}

/** Score a dart landing at (x, y) on the board face. */
export function scoreAt(x: number, y: number): Hit {
  const r = Math.hypot(x, y);
  const B = BOARD;
  // Distance to the nearest ring wire and the nearest radial wire (for bounce-outs).
  const rings = [B.bullIn, B.bullOut, B.trebleIn, B.trebleOut, B.doubleIn, B.doubleOut];
  let wd = Math.min(...rings.map((w) => Math.abs(r - w)));
  if (r > B.bullOut && r < B.doubleOut) {
    const b = bearing(x, y);
    const off = (((b + SEG / 2) % SEG) + SEG) % SEG; // 0 … SEG within the segment
    const ang = Math.min(off, SEG - off);
    wd = Math.min(wd, r * Math.sin(ang));
  }
  if (r <= B.bullIn) return { score: 50, num: 25, mult: 2, ring: 'bull', wireDist: wd };
  if (r <= B.bullOut) return { score: 25, num: 25, mult: 1, ring: 'outer', wireDist: wd };
  if (r > B.doubleOut) return { score: 0, num: 0, mult: 0, ring: 'miss', wireDist: wd };
  const num = segmentAt(x, y);
  if (r >= B.doubleIn) return { score: num * 2, num, mult: 2, ring: 'double', wireDist: wd };
  if (r >= B.trebleIn && r <= B.trebleOut) return { score: num * 3, num, mult: 3, ring: 'treble', wireDist: wd };
  return { score: num, num, mult: 1, ring: 'single', wireDist: wd };
}

/** A target to aim at: a number and a bed (or the bull). */
export interface Target {
  num: number; // 1–20, or 25
  mult: 1 | 2 | 3; // 1: the big single (or outer bull), 2: double (bull), 3: treble
}

/** Where to aim for a target (the middle of its bed). */
export function aimPoint(t: Target): [number, number] {
  if (t.num === 25) return [0, 0];
  const i = ORDER.indexOf(t.num as (typeof ORDER)[number]);
  const a = i * SEG;
  const B = BOARD;
  const r = t.mult === 3 ? (B.trebleIn + B.trebleOut) / 2 : t.mult === 2 ? (B.doubleIn + B.doubleOut) / 2 : (B.trebleOut + B.doubleIn) / 2;
  return [Math.sin(a) * r, Math.cos(a) * r];
}

/** "T20", "D16", "BULL", "25", "S5" … */
export function label(h: { num: number; mult: number }): string {
  if (h.num === 0) return 'MISS';
  if (h.num === 25) return h.mult === 2 ? 'BULL' : '25';
  return `${h.mult === 3 ? 'T' : h.mult === 2 ? 'D' : ''}${h.num}`;
}
