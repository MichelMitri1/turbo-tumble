/** Small allocation-free helpers and a seeded random source for the simulation. */
import { Matrix3, Quaternion, Vector3 } from 'three';

export const TAU = Math.PI * 2;
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const angDiff = (a: number, b: number): number => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
/** Frame-rate independent approach factor. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** Seeded random numbers (mulberry32): the same seed always replays the same scene. */
export class Rng {
  constructor(private s: number) {}
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  sign(): 1 | -1 {
    return this.next() < 0.5 ? -1 : 1;
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.min(a.length - 1, Math.floor(this.next() * a.length))]!;
  }
}

/** Rotation vector (axis × angle) of a quaternion, shortest way round. */
export function qLog(q: Quaternion, out: Vector3): Vector3 {
  const s = q.w < 0 ? -1 : 1;
  const l = Math.hypot(q.x, q.y, q.z);
  const k = l < 1e-8 ? 2 * s : (2 * Math.atan2(l, q.w * s) * s) / l;
  return out.set(q.x * k, q.y * k, q.z * k);
}
export function qExp(v: Vector3, out: Quaternion): Quaternion {
  const a = v.length();
  const k = a < 1e-8 ? 0.5 : Math.sin(a / 2) / a;
  return out.set(v.x * k, v.y * k, v.z * k, Math.cos(a / 2));
}

/** Critically damped decay of an offset towards zero (inertialisation). */
export function decayVec(x: Vector3, v: Vector3, halfLife: number, dt: number): void {
  const y = 2.7726 / (halfLife + 1e-5) / 2;
  const e = Math.exp(-y * dt);
  const jx = v.x + x.x * y,
    jy = v.y + x.y * y,
    jz = v.z + x.z * y;
  x.set(e * (x.x + jx * dt), e * (x.y + jy * dt), e * (x.z + jz * dt));
  v.set(e * (v.x - jx * y * dt), e * (v.y - jy * y * dt), e * (v.z - jz * y * dt));
}
/** Critically damped spring towards a goal. */
export class Spring {
  x = 0;
  v = 0;
  step(goal: number, halfLife: number, dt: number): number {
    const y = 2.7726 / (halfLife + 1e-5) / 2;
    const j0 = this.x - goal,
      j1 = this.v + j0 * y,
      e = Math.exp(-y * dt);
    this.x = e * (j0 + j1 * dt) + goal;
    this.v = e * (this.v - j1 * y * dt);
    return this.x;
  }
}

/** World inertia (and its inverse) from principal moments and the principal frame. */
export function worldInertia(q: Quaternion, f: Quaternion, d: Vector3, I: Matrix3, inv: Matrix3): void {
  _q.copy(q).multiply(f);
  const { x, y, z, w } = _q;
  const r = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  const put = (m: Matrix3, a: number, b: number, c: number): void => {
    const e = m.elements;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) e[j * 3 + i] = r[i * 3]! * a * r[j * 3]! + r[i * 3 + 1]! * b * r[j * 3 + 1]! + r[i * 3 + 2]! * c * r[j * 3 + 2]!;
  };
  put(I, d.x, d.y, d.z);
  put(inv, 1 / d.x, 1 / d.y, 1 / d.z);
}
const _q = new Quaternion();
export const UP = new Vector3(0, 1, 0);
