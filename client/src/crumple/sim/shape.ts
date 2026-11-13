import type { Pt, ShapeParams } from './specs';

/** A car body cross-section at one z (car local). */
export interface Station {
  z: number;
  /** Underside, beltline (window sill / hood surface), top (roof or hood/deck). */
  yb: number;
  belt: number;
  top: number;
  /** Half width at the body sides and at the top. */
  w: number;
  wTop: number;
  cabin: boolean;
}

export interface BodyShape {
  zF: number;
  zR: number;
  at(z: number): Station;
}

/** Smooth curve through sorted [z, y] points (cubic Hermite, monotone-limited tangents). */
export function curve(pts: Pt[]): (z: number) => number {
  const n = pts.length;
  const m: number[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[Math.min(n - 1, i + 1)]!;
    const d0 = i > 0 ? (pts[i]![1] - p0[1]) / (pts[i]![0] - p0[0]) : null;
    const d1 = i < n - 1 ? (p1[1] - pts[i]![1]) / (p1[0] - pts[i]![0]) : null;
    if (d0 === null) m.push(d1!);
    else if (d1 === null) m.push(d0);
    else m.push(d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1));
  }
  return (z: number) => {
    if (z <= pts[0]![0]) return pts[0]![1];
    if (z >= pts[n - 1]![0]) return pts[n - 1]![1];
    let i = 0;
    while (i < n - 2 && z > pts[i + 1]![0]) i++;
    const [z0, y0] = pts[i]!;
    const [z1, y1] = pts[i + 1]!;
    const h = z1 - z0;
    const t = (z - z0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1]!;
  };
}

export function procShape(p: ShapeParams): BodyShape {
  const top = curve(p.top);
  const belt = curve(p.belt);
  const bot = curve(p.bottom);
  const [c0, , , c3] = p.cabin;
  const plan = (z: number): number => {
    // Rounded nose and tail in plan view.
    const df = z - p.zF;
    const dr = p.zR - z;
    let k = 1;
    if (df < p.noseRound) {
      const t = Math.max(0, df / p.noseRound);
      k = Math.min(k, 0.78 + 0.22 * Math.sqrt(t * (2 - t)));
    }
    if (dr < p.tailRound) {
      const t = Math.max(0, dr / p.tailRound);
      k = Math.min(k, 0.84 + 0.16 * Math.sqrt(t * (2 - t)));
    }
    return k;
  };
  return {
    zF: p.zF,
    zR: p.zR,
    at(z: number): Station {
      const k = plan(z);
      const b = belt(z);
      let t = Math.max(top(z), b + 0.015);
      const cabin = z > c0 - 0.02 && z < c3 + 0.02 && t > b + 0.1;
      if (!cabin) t = Math.min(t, b + 0.06);
      const w = p.halfW * k;
      const wTop = cabin ? Math.min(p.roofHalfW * (0.6 + 0.4 * k), w * 0.92) : w * 0.86;
      return { z, yb: bot(z), belt: b, top: t, w, wTop, cabin };
    },
  };
}

/** Shape sampled from a mesh: stations every `step` metres (concept car). */
export function sampledShape(stations: Station[]): BodyShape {
  const zs = stations.map((s) => s.z);
  return {
    zF: zs[0]!,
    zR: zs[zs.length - 1]!,
    at(z: number): Station {
      let i = 0;
      while (i < stations.length - 2 && z > stations[i + 1]!.z) i++;
      const a = stations[i]!;
      const b = stations[i + 1]!;
      const t = Math.max(0, Math.min(1, (z - a.z) / (b.z - a.z || 1)));
      const L = (x: number, y: number) => x + (y - x) * t;
      return { z, yb: L(a.yb, b.yb), belt: L(a.belt, b.belt), top: L(a.top, b.top), w: L(a.w, b.w), wTop: L(a.wTop, b.wTop), cabin: t < 0.5 ? a.cabin : b.cabin };
    },
  };
}
