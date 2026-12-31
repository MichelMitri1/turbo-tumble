/**
 * Critically damped springs (after Daniel Holden, "Spring-It-On", theorangeduck.com, and the
 * inertialization code in github.com/orangeduck/Motion-Matching — MIT; written from the maths, not
 * copied). Used to blend between poses without snapping, and to move the face.
 */
import * as THREE from 'three';

const LN2x4 = 4 * Math.LN2;
/** Half-life (s) → damping. */
export const damping = (halflife: number): number => LN2x4 / (halflife + 1e-5);

/** One step of a critically damped spring on a scalar: returns [x, v]. */
export function springScalar(x: number, v: number, goal: number, halflife: number, dt: number): [number, number] {
  const y = damping(halflife) / 2;
  const j0 = x - goal;
  const j1 = v + j0 * y;
  const e = Math.exp(-y * dt);
  return [e * (j0 + j1 * dt) + goal, e * (v - j1 * y * dt)];
}

/** The same on a vector (x, v updated in place). */
export function springVec(x: THREE.Vector3, v: THREE.Vector3, goal: THREE.Vector3, halflife: number, dt: number): void {
  const y = damping(halflife) / 2;
  const e = Math.exp(-y * dt);
  for (const k of ['x', 'y', 'z'] as const) {
    const j0 = x[k] - goal[k];
    const j1 = v[k] + j0 * y;
    x[k] = e * (j0 + j1 * dt) + goal[k];
    v[k] = e * (v[k] - j1 * y * dt);
  }
}

/** Quaternion → rotation vector (axis × angle), shortest way round. */
export function quatLog(q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  let { x, y, z, w } = q;
  if (w < 0) (x = -x), (y = -y), (z = -z), (w = -w);
  const s = Math.sqrt(x * x + y * y + z * z);
  if (s < 1e-8) return out.set(x * 2, y * 2, z * 2);
  const a = 2 * Math.atan2(s, w);
  return out.set((x / s) * a, (y / s) * a, (z / s) * a);
}

/** Rotation vector → quaternion. */
export function quatExp(r: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const a = r.length();
  if (a < 1e-8) return out.set(r.x / 2, r.y / 2, r.z / 2, 1).normalize();
  const s = Math.sin(a / 2) / a;
  return out.set(r.x * s, r.y * s, r.z * s, Math.cos(a / 2));
}
