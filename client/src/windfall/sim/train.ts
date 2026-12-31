/** The Short Line's one train. Where it is depends only on the clock, so every page and the server agree without a word. */
import { railProfile, RAILS } from './island';
import { STATIONS } from './works';

export interface Car { k: 'engine' | 'coach' | 'wagon'; x: number; y: number; z: number; yaw: number; pitch: number; half: number }
/** From the head backwards: model, and half its length with couplings. */
const MAKE = [['engine', 4.15], ['coach', 4.45], ['wagon', 3.4], ['wagon', 3.4]] as const;
const LENGTH = MAKE.reduce((t, [, h]) => t + h * 2, 0), V = 10.5, A = 0.85, DWELL = 13;
interface Leg { t: number; go: number; from: number; to: number }
let made: { s: number[]; y: number[]; end: number; legs: Leg[]; loop: number } | null = null;
function line() {
  if (made) return made;
  const pts = RAILS[0]!, s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1]! + Math.hypot(pts[i]![0]! - pts[i - 1]![0]!, pts[i]![1]! - pts[i - 1]![1]!));
  const end = s[s.length - 1]!, at = STATIONS.filter((q) => q.line === 0).map((q) => { let b = 0, d = 1e9; pts.forEach((p, i) => { const e = Math.hypot(p[0]! - q.x, p[1]! - q.z); if (e < d) { d = e; b = i; } }); return Math.max(LENGTH + 3, Math.min(end - 3, s[b]! + LENGTH / 2)); });
  // Out and back, pausing at every platform.
  const stops = [...at, ...at.slice(1, -1).reverse()], legs: Leg[] = [];
  let t = 0;
  stops.forEach((from, i) => { const to = stops[(i + 1) % stops.length]!, D = Math.abs(to - from), go = D > (V * V) / A ? D / V + V / A : 2 * Math.sqrt(D / A); legs.push({ t: t + DWELL, go, from, to }); t += DWELL + go; });
  return (made = { s, y: railProfile(0), end, legs, loop: t });
}
/** A point on the main line, `s` metres from Marrow Halt. */
export function railAt(s: number): [number, number, number] {
  const m = line(), p = RAILS[0]!;
  let a = 0, b = m.s.length - 1;
  s = Math.max(0, Math.min(m.end, s));
  while (b - a > 1) { const c = (a + b) >> 1; if (m.s[c]! <= s) a = c; else b = c; }
  const u = (s - m.s[a]!) / (m.s[b]! - m.s[a]! || 1);
  return [p[a]![0]! + (p[b]![0]! - p[a]![0]!) * u, m.y[a]! + (m.y[b]! - m.y[a]!) * u, p[a]![1]! + (p[b]![1]! - p[a]![1]!) * u];
}
/** How far along the head of the train is, how fast it is going (negative: backing up), and seconds since it set off. */
export function trainAt(time: number): { s: number; v: number; since: number } {
  const m = line(), t = ((time % m.loop) + m.loop) % m.loop;
  let l = m.legs[m.legs.length - 1]!;
  for (const q of m.legs) if (t < q.t + q.go) { l = q; break; }
  const D = Math.abs(l.to - l.from), dir = Math.sign(l.to - l.from), u = t - l.t;
  if (u <= 0) return { s: l.from, v: 0, since: u };
  const top = Math.min(V, A * (l.go / 2)), up = top / A, d = u < up ? 0.5 * A * u * u : u < l.go - up ? 0.5 * A * up * up + top * (u - up) : D - 0.5 * A * Math.max(0, l.go - u) ** 2;
  return { s: l.from + dir * d, v: dir * (u < up ? A * u : u < l.go - up ? top : A * Math.max(0, l.go - u)), since: u };
}
export function trainCars(time: number, out: Car[] = []): Car[] {
  let s = trainAt(time).s;
  MAKE.forEach(([k, half], i) => {
    const mid = s - half, a = railAt(mid + half * 0.6), b = railAt(mid - half * 0.6), c = (out[i] ??= { k, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, half });
    c.x = (a[0] + b[0]) / 2; c.y = (a[1] + b[1]) / 2 + 0.3; c.z = (a[2] + b[2]) / 2;
    c.yaw = Math.atan2(a[0] - b[0], a[2] - b[2]); c.pitch = Math.atan2(b[1] - a[1], half * 1.2);
    s -= half * 2;
  });
  return out;
}
