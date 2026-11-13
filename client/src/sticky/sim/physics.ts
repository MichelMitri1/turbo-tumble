import { DART, groundZ, onSurface, type Surface } from './world';
import { pos, vel, type Launch, type V3 } from './flight';

/**
 * What happens when a suction dart arrives: it meets (first) the back cap of a standing dart, a
 * stem, or the surface. On the surface the cup seals if it comes down close enough to cup-first and
 * not too hard; one that lands on another's cup is shoved aside (they kiss); one that clips a stem
 * may wrap round it (a French kiss), knock it flat, or glance away; one that lands on a back cap
 * sticks on top (a jumpover). A marginal seal can peel off a moment later.
 *
 * Pure and seeded: the server resolves online throws and everyone plays the same outcome.
 */
export interface Piece {
  id: number;
  /** Seat index, or -1 for the jack. */
  owner: number;
  x: number;
  y: number;
  /** Height of the cup's base (the surface, or the back cap it's stacked on). */
  base: number;
  /** Stacked on (piece id) or -1. */
  on: number;
  state: 'up' | 'down' | 'gone';
  /** For show: the standing dart's lean (rad, x and y), and where a fallen one lies. */
  lean: [number, number];
  rest?: { x: number; y: number; z: number; yaw: number };
}

export interface Outcome {
  launch: Launch;
  /** Flight time to the first contact. */
  tHit: number;
  hit: 'surface' | 'stem' | 'top' | 'miss';
  /** Piece hit (stem / top). */
  target: number;
  stuck: boolean;
  x: number;
  y: number;
  base: number;
  on: number;
  lean: [number, number];
  /** Not stuck: where it ends up lying. */
  rest: { x: number; y: number; z: number; yaw: number };
  /** Stuck for a moment, then peels off after this many seconds (doesn't count). */
  peel: number;
  /** Pieces knocked flat (with where each lies). */
  knocked: Array<{ id: number; rest: { x: number; y: number; z: number; yaw: number } }>;
  /** Standing pieces this one's cup touches. */
  kiss: number[];
  /** Wrapped round this piece's stem (-1 = no). */
  french: number;
  /** Arrival: speed (m/s) and how far off cup-first (deg) — for the throw read-out. */
  speed: number;
  tilt: number;
}

const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const hyp = (x: number, y: number) => Math.hypot(x, y);

/** How likely the cup seals at this angle off vertical (deg) and speed. */
export function sealChance(tiltDeg: number, speed: number, grip: number): number {
  const ang = tiltDeg <= 28 ? 0.97 : clamp(0.97 * (1 - (tiltDeg - 28) / 30), 0, 0.97);
  const sp = clamp(1 - Math.max(0, speed - 8) / 3, 0, 1);
  return clamp(ang * sp * grip, 0, 0.985);
}

/** The dart's natural wobble (deg, 1σ): more the longer it hangs in the air. */
export const naturalWobble = (flightT: number) => 3.5 + 4.5 * flightT;

/** Tip a direction (unit) by two small angles (rad) about axes across it. */
function tip(d: V3, a: number, b: number): V3 {
  // Two axes perpendicular to d.
  const up: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let u: V3 = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
  const ul = Math.hypot(...u);
  u = [u[0] / ul, u[1] / ul, u[2] / ul];
  const w: V3 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
  const r: V3 = [d[0] + u[0] * a + w[0] * b, d[1] + u[1] * a + w[1] * b, d[2] + u[2] * a + w[2] * b];
  const l = Math.hypot(...r);
  return [r[0] / l, r[1] / l, r[2] / l];
}

function lying(s: Surface, x: number, y: number, yaw: number): { x: number; y: number; z: number; yaw: number } {
  return { x, y, z: groundZ(s, x, y), yaw };
}

/** Everything standing on piece `id` (stacks fall together). */
function stackAbove(pieces: Piece[], id: number): Piece[] {
  const out: Piece[] = [];
  let cur = id;
  for (let k = 0; k < 8; k++) {
    const p = pieces.find((q) => q.state === 'up' && q.on === cur);
    if (!p) break;
    out.push(p);
    cur = p.id;
  }
  return out;
}

/**
 * Resolve a throw against what's standing. `wobble` is the thrower's extra axis error (rad, two
 * components) on top of the dart's natural wobble (drawn here from `rand`).
 */
export function resolveThrow(pieces: Piece[], s: Surface, launch: Launch, wobble: [number, number], rand: () => number): Outcome {
  const gauss = () => {
    const u = Math.max(1e-9, rand());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  const up = pieces.filter((p) => p.state === 'up');
  const o: Outcome = { launch, tHit: 0, hit: 'miss', target: -1, stuck: false, x: 0, y: 0, base: 0, on: -1, lean: [0, 0], rest: { x: 0, y: 0, z: 0, yaw: 0 }, peel: 0, knocked: [], kiss: [], french: -1, speed: 0, tilt: 0 };
  const knock = (p: Piece, dir: [number, number]) => {
    for (const q of [p, ...stackAbove(pieces, p.id)]) {
      if (o.knocked.some((k) => k.id === q.id)) continue;
      const d = 0.06 + 0.1 * rand();
      const yaw = Math.atan2(dir[1], dir[0]) + (rand() - 0.5) * 0.8;
      o.knocked.push({ id: q.id, rest: lying(s, q.x + Math.cos(yaw) * d, q.y + Math.sin(yaw) * d, yaw) });
    }
  };
  // Step the flight; the first contact wins.
  const dt = 0.0015;
  let prev = pos(launch, 0);
  for (let t = dt; t < 4; t += dt) {
    const p = pos(launch, t);
    const v = vel(launch, t);
    const speed = Math.hypot(...v);
    const dirH: [number, number] = [v[0] / (hyp(v[0], v[1]) || 1), v[1] / (hyp(v[0], v[1]) || 1)];
    // Standing darts: the back cap, then the stem.
    for (const d of up) {
      const top = d.base + DART.height;
      if (prev[2] > top && p[2] <= top) {
        const f = (prev[2] - top) / (prev[2] - p[2]);
        const cx = prev[0] + (p[0] - prev[0]) * f;
        const cy = prev[1] + (p[1] - prev[1]) * f;
        const e = hyp(cx - d.x, cy - d.y);
        if (e < DART.topR + DART.cupR * 0.5) return finishTop(o, d, e, cx, cy, t, v, speed, dirH);
      }
      const h = p[2] - d.base;
      if (h > DART.cupH && h < DART.height && hyp(p[0] - d.x, p[1] - d.y) < DART.stemR + DART.cupR * 0.7) return finishStem(o, d, h, p, t, speed, dirH);
    }
    const gz = groundZ(s, p[0], p[1]);
    if (p[2] <= gz) {
      const f = (prev[2] - gz) / Math.max(1e-6, prev[2] - p[2]);
      const lx = prev[0] + (p[0] - prev[0]) * f;
      const ly = prev[1] + (p[1] - prev[1]) * f;
      return finishSurface(o, lx, ly, gz, t, v, speed);
    }
    prev = p;
  }
  return o;

  function arrival(v: V3, flightT: number): number {
    const sp = Math.hypot(...v);
    const d: V3 = [v[0] / sp, v[1] / sp, v[2] / sp];
    const nw = naturalWobble(flightT) * DEG;
    const a = tip(d, wobble[0] + gauss() * nw, wobble[1] + gauss() * nw);
    return Math.acos(clamp(-a[2], -1, 1)) / DEG;
  }

  function settle(x: number, y: number, base: number, tilt: number, dirH: [number, number]): void {
    o.stuck = true;
    o.x = x;
    o.y = y;
    o.base = base;
    // The cup flattens; the stem springs most of the way upright, leaning on along the throw.
    const l = Math.min(0.2, tilt * DEG * 0.3);
    o.lean = [dirH[0] * l + (rand() - 0.5) * 0.04, dirH[1] * l + (rand() - 0.5) * 0.04];
  }

  function marginal(q: number): void {
    // A weak seal may let go before it's counted.
    if (rand() < clamp(0.42 * (1 - q), 0, 0.4)) o.peel = 0.8 + rand() * 1.7;
  }

  function bounce(x: number, y: number, speed: number, dirH: [number, number]): void {
    const d = 0.05 + Math.min(0.45, speed * 0.04) * (0.4 + rand());
    const yaw = Math.atan2(dirH[1], dirH[0]) + (rand() - 0.5) * 1.6;
    const rx = x + dirH[0] * d + (rand() - 0.5) * 0.12;
    const ry = y + dirH[1] * d + (rand() - 0.5) * 0.12;
    o.rest = lying(s, rx, ry, yaw);
    o.x = x;
    o.y = y;
  }

  function finishSurface(o: Outcome, lx: number, ly: number, gz: number, t: number, v: V3, speed: number): Outcome {
    o.tHit = t;
    o.speed = speed;
    const dirH: [number, number] = [v[0] / (hyp(v[0], v[1]) || 1), v[1] / (hyp(v[0], v[1]) || 1)];
    o.tilt = arrival(v, t);
    if (!onSurface(s, lx, ly)) {
      o.hit = 'miss';
      bounce(lx, ly, speed * 0.5, dirH);
      return o;
    }
    o.hit = 'surface';
    let x = lx;
    let y = ly;
    let q = sealChance(o.tilt, speed, s.grip);
    // Landing on another cup: shoved aside to touching (and a little less likely to seal).
    const ground = up.filter((d) => d.on < 0);
    const over = ground.filter((d) => hyp(x - d.x, y - d.y) < DART.cupR * 2).sort((a, b) => hyp(x - a.x, y - a.y) - hyp(x - b.x, y - b.y))[0];
    if (over) {
      let ux = x - over.x;
      let uy = y - over.y;
      const l = hyp(ux, uy);
      if (l < 1e-4) {
        ux = -dirH[0];
        uy = -dirH[1];
      } else {
        ux /= l;
        uy /= l;
      }
      x = over.x + ux * (DART.cupR * 2 + 0.0006);
      y = over.y + uy * (DART.cupR * 2 + 0.0006);
      q *= 0.85;
    }
    if (rand() < q) {
      settle(x, y, gz, o.tilt, dirH);
      marginal(q);
      if (!o.peel) o.kiss = ground.filter((d) => hyp(x - d.x, y - d.y) < DART.cupR * 2 + 0.003).map((d) => d.id);
    } else bounce(x, y, speed, dirH);
    return o;
  }

  function finishStem(o: Outcome, d: Piece, h: number, p: V3, t: number, speed: number, dirH: [number, number]): Outcome {
    o.tHit = t;
    o.hit = 'stem';
    o.target = d.id;
    o.speed = speed;
    o.tilt = arrival(vel(launch, t), t);
    // Knocked flat? Silicone mostly bends and springs back; harder and higher hits have more
    // leverage, and a stack is wobblier.
    const pk = clamp((speed - 3) / 12, 0.03, 0.4) * (0.3 + 0.7 * (h / DART.height)) * (d.on >= 0 ? 1.6 : 1);
    if (rand() < pk) knock(d, dirH);
    const standing = !o.knocked.some((k) => k.id === d.id);
    let ux = p[0] - d.x;
    let uy = p[1] - d.y;
    const l = hyp(ux, uy) || 1;
    ux /= l;
    uy /= l;
    const r = rand();
    // Wrapped round the stem: slides down it and seals beside it.
    if (standing && d.on < 0 && r < 0.3) {
      const x = d.x + ux * (DART.cupR * 2 + 0.0006);
      const y = d.y + uy * (DART.cupR * 2 + 0.0006);
      const q = sealChance(20, speed * 0.6, s.grip) * 0.9;
      if (onSurface(s, x, y) && rand() < q) {
        settle(x, y, d.base, 20, [-ux, -uy]);
        o.lean = [-ux * 0.28, -uy * 0.28];
        o.french = d.id;
        o.kiss = up.filter((e) => e.on < 0 && hyp(x - e.x, y - e.y) < DART.cupR * 2 + 0.003).map((e) => e.id);
        return o;
      }
    }
    // Brushed past it and dropped on beside it — tipped by the knock, so a worse seal.
    if (r >= 0.3 && r < 0.68) {
      const gap = DART.cupR * 2 + 0.0006 + rand() * 0.035;
      const x = d.x + (ux * 0.6 + dirH[0] * 0.4) * gap;
      const y = d.y + (uy * 0.6 + dirH[1] * 0.4) * gap;
      const z = groundZ(s, x, y);
      const q = sealChance(o.tilt + 14, speed * 0.85, s.grip);
      if (onSurface(s, x, y) && rand() < q) {
        settle(x, y, z, o.tilt + 14, dirH);
        marginal(q);
        if (!o.peel) o.kiss = up.filter((e) => e.on < 0 && hyp(x - e.x, y - e.y) < DART.cupR * 2 + 0.003 && !o.knocked.some((k) => k.id === e.id)).map((e) => e.id);
        return o;
      }
    }
    // Glanced off.
    bounce(d.x, d.y, speed * 0.7, [dirH[0] + (rand() - 0.5), dirH[1]]);
    return o;
  }

  function finishTop(o: Outcome, d: Piece, e: number, cx: number, cy: number, t: number, v: V3, speed: number, dirH: [number, number]): Outcome {
    o.tHit = t;
    o.target = d.id;
    o.speed = speed;
    o.tilt = arrival(v, t);
    if (e < DART.topR * 0.7) {
      o.hit = 'top';
      // A small cap to seal on: harder than the floor.
      const q = sealChance(o.tilt, speed, s.grip) * 0.55;
      if (rand() < q) {
        settle(cx, cy, d.base + DART.height, o.tilt, dirH);
        o.on = d.id;
        marginal(q);
        return o;
      }
      // Slid off the cap — maybe taking it with it.
      if (rand() < 0.25) knock(d, dirH);
      bounce(d.x, d.y, speed * 0.6, dirH);
      return o;
    }
    // Clipped the rim of the cap: like a stem hit at the top.
    return finishStem(o, d, DART.height - 0.001, [cx, cy, d.base + DART.height], t, speed, dirH);
  }
}
