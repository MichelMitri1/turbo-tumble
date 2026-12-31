/**
 * Procedural postures (kneeling, on all fours, sitting, lying) for the transitions the animation
 * clips don't have: getting up off the floor, sitting down when the blood's running out, lying back.
 *
 * A posture is authored in the subject's own heading frame (x = their left, y = up, z = forward):
 * trunk parts and feet by pitch / roll, limbs by the direction the bone points (its twist follows the
 * part it hangs off). `build` turns one (or a blend of two) into world rotations per part, then runs
 * forward kinematics from the pelvis and drops the whole thing onto the floor (nothing below it), so
 * the ragdoll's pins have a full-body target: rotations + joint positions.
 */
import * as THREE from 'three';
import { PARTS, PART_INDEX, type BodyPlan, type PartId } from './anatomy';

type V3 = [number, number, number];
/** Trunk / foot: pitch (+ forward), roll (+ toward the right side going down), yaw (+ left). Limb: bone direction. */
export interface Spec {
  pitch?: number;
  roll?: number;
  yaw?: number;
  dir?: V3;
  /** Foot: angle relative to the shin (+ toes down). */
  ankle?: number;
}
export interface Posture {
  parts: Partial<Record<PartId, Spec>>;
  /** Pelvis offset from the spot (heading frame: x left, z forward). */
  at?: [number, number];
  /** Tilt the trunk until the hands and the knees both touch (all fours). */
  level?: boolean;
}

const I = Object.fromEntries(PARTS.map((p, i) => [p.id, i])) as Record<PartId, number>;
const PARENT = PARTS.map((p) => (p.parent ? PART_INDEX.get(p.parent)! : -1));
const TRUNK = new Set([I.pelvis, I.abdomen, I.chest, I.head]);
const ARM_ANCHOR = I.chest;

/** Mirror a posture left ↔ right. */
function mirror(p: Posture): Posture {
  const parts: Posture['parts'] = {};
  for (const [k, s] of Object.entries(p.parts) as [PartId, Spec][]) {
    const m = k.endsWith('L') ? (k.slice(0, -1) + 'R') as PartId : k.endsWith('R') ? (k.slice(0, -1) + 'L') as PartId : k;
    parts[m] = { ...s, dir: s.dir ? [-s.dir[0], s.dir[1], s.dir[2]] : undefined, roll: s.roll !== undefined ? -s.roll : undefined, yaw: s.yaw !== undefined ? -s.yaw : undefined };
  }
  return { ...p, parts, at: p.at ? [-p.at[0], p.at[1]] : undefined };
}

const HALF_PI = Math.PI / 2;
/** Postures for the left side (…L); the right-side ones are mirrored. */
const BASE: Record<string, Posture> = {
  // Propped up on the hands, face down, toes tucked: the first push off the floor.
  pushup: {
    level: true,
    parts: {
      pelvis: { pitch: 1.45 }, abdomen: { pitch: 1.25 }, chest: { pitch: 1.05 }, head: { pitch: 0.7 },
      thighL: { dir: [0.08, -0.05, -1] }, thighR: { dir: [-0.08, -0.05, -1] },
      shinL: { dir: [0.08, 0.02, -1] }, shinR: { dir: [-0.08, 0.02, -1] },
      footL: { ankle: 0.15 }, footR: { ankle: 0.15 },
      uarmL: { dir: [0.3, -0.75, -0.6] }, uarmR: { dir: [-0.3, -0.75, -0.6] },
      farmL: { dir: [0.05, -0.95, 0.3] }, farmR: { dir: [-0.05, -0.95, 0.3] },
    },
  },
  // Hands and knees.
  quad: {
    level: true,
    parts: {
      pelvis: { pitch: 1.35 }, abdomen: { pitch: 1.3 }, chest: { pitch: 1.22 }, head: { pitch: 0.95 },
      thighL: { dir: [0.1, -1, -0.04] }, thighR: { dir: [-0.1, -1, -0.04] },
      shinL: { dir: [0.06, -0.06, -1] }, shinR: { dir: [-0.06, -0.06, -1] },
      footL: { ankle: 0.2 }, footR: { ankle: 0.2 },
      uarmL: { dir: [0.14, -1, 0.05] }, uarmR: { dir: [-0.14, -1, 0.05] },
      farmL: { dir: [0.04, -1, 0.1] }, farmR: { dir: [-0.04, -1, 0.1] },
    },
  },
  // One knee down (the right), left foot planted in front, left hand on the knee, right hand on the floor.
  halfKneelL: {
    at: [0, 0.04],
    parts: {
      pelvis: { pitch: 0.28 }, abdomen: { pitch: 0.36 }, chest: { pitch: 0.45 }, head: { pitch: 0.2 },
      thighL: { dir: [0.14, -0.18, 1] }, shinL: { dir: [0.04, -1, 0.06] }, footL: { pitch: 0 },
      thighR: { dir: [-0.1, -1, -0.12] }, shinR: { dir: [-0.06, -0.08, -1] }, footR: { ankle: 0.25 },
      uarmL: { dir: [0.12, -0.72, 0.68] }, farmL: { dir: [0.04, -0.62, 0.78] },
      uarmR: { dir: [-0.3, -0.95, 0.12] }, farmR: { dir: [-0.16, -1, 0.14] },
    },
  },
  // Deep squat, a hand going down to the floor (sitting down from standing).
  crouchL: {
    parts: {
      pelvis: { pitch: 0.42 }, abdomen: { pitch: 0.45 }, chest: { pitch: 0.5 }, head: { pitch: 0.25 },
      thighL: { dir: [0.28, -0.12, 1] }, thighR: { dir: [-0.28, -0.12, 1] },
      shinL: { dir: [0.06, -1, -0.32] }, shinR: { dir: [-0.06, -1, -0.32] },
      footL: { pitch: 0 }, footR: { pitch: 0 },
      uarmL: { dir: [0.35, -0.94, -0.1] }, farmL: { dir: [0.2, -1, -0.05] },
      uarmR: { dir: [-0.1, -0.7, 0.7] }, farmR: { dir: [0.1, -0.5, 0.86] },
    },
  },
  // Sitting on the floor, knees up, leaning back on the hands.
  sit: {
    at: [0, -0.22],
    parts: {
      pelvis: { pitch: -0.32 }, abdomen: { pitch: -0.2 }, chest: { pitch: -0.12 }, head: { pitch: 0.08 },
      thighL: { dir: [0.14, 0.28, 1] }, thighR: { dir: [-0.14, 0.28, 1] },
      shinL: { dir: [0.06, -0.6, 0.8] }, shinR: { dir: [-0.06, -0.6, 0.8] },
      footL: { pitch: -0.1 }, footR: { pitch: -0.1 },
      uarmL: { dir: [0.28, -0.82, -0.5] }, uarmR: { dir: [-0.28, -0.82, -0.5] },
      farmL: { dir: [0.14, -0.92, -0.36] }, farmR: { dir: [-0.14, -0.92, -0.36] },
    },
  },
  // Sitting slumped: the hands fall into the lap, the legs slide out.
  sitLap: {
    at: [0, -0.22],
    parts: {
      pelvis: { pitch: -0.42 }, abdomen: { pitch: -0.05 }, chest: { pitch: 0.25 }, head: { pitch: 0.75 },
      thighL: { dir: [0.2, 0.1, 1] }, thighR: { dir: [-0.2, 0.1, 1] },
      shinL: { dir: [0.12, -0.3, 1] }, shinR: { dir: [-0.12, -0.3, 1] },
      footL: { pitch: -0.3, roll: -0.35 }, footR: { pitch: -0.3, roll: 0.35 },
      uarmL: { dir: [0.16, -0.95, 0.3] }, uarmR: { dir: [-0.16, -0.95, 0.3] },
      farmL: { dir: [-0.05, -0.45, 0.9] }, farmR: { dir: [0.05, -0.45, 0.9] },
    },
  },
  // Lying on the back (the end of lying back down).
  lie: {
    at: [0, -0.25],
    parts: {
      pelvis: { pitch: -1.48 }, abdomen: { pitch: -1.52 }, chest: { pitch: -1.55 }, head: { pitch: -1.3 },
      thighL: { dir: [0.14, 0.1, 1] }, thighR: { dir: [-0.14, 0.1, 1] },
      shinL: { dir: [0.14, -0.05, 1] }, shinR: { dir: [-0.14, -0.05, 1] },
      footL: { pitch: -1.1, roll: -0.4 }, footR: { pitch: -1.1, roll: 0.4 },
      uarmL: { dir: [0.4, -0.25, 0.88] }, uarmR: { dir: [-0.4, -0.25, 0.88] },
      farmL: { dir: [0.3, -0.2, 0.93] }, farmR: { dir: [-0.3, -0.2, 0.93] },
    },
  },
  // Rolled onto the left side (from the back): the right knee and the right hand come across.
  sideL: {
    parts: {
      pelvis: { pitch: HALF_PI, roll: -HALF_PI * 0.8 }, abdomen: { pitch: HALF_PI, roll: -HALF_PI * 0.85 }, chest: { pitch: HALF_PI, roll: -HALF_PI * 0.9 }, head: { pitch: 1.3, roll: -HALF_PI * 0.75 },
      thighL: { dir: [0.05, -0.05, -1] }, shinL: { dir: [0.1, 0.0, -1] }, footL: { ankle: 0.2 },
      thighR: { dir: [-0.7, -0.35, -0.55] }, shinR: { dir: [-0.2, -0.3, -0.92] }, footR: { ankle: 0.2 },
      uarmL: { dir: [-0.25, -0.35, 0.9] }, farmL: { dir: [-0.4, -0.3, 0.86] },
      uarmR: { dir: [-0.7, -0.65, 0.3] }, farmR: { dir: [-0.3, -0.95, 0.1] },
    },
  },
  // ── On the floor in pain. All of these lie head-forward (pitch π/2) and differ by the roll about the
  //    body's long axis, so blending from one to the next is a roll: side ↔ back ↔ other side, or side ↔ front.
  // Curled up on the left side: knees drawn to the belly, back rounded, chin down.
  fetalL: {
    parts: {
      pelvis: { pitch: HALF_PI - 0.3, roll: -HALF_PI }, abdomen: { pitch: HALF_PI + 0.12, roll: -HALF_PI }, chest: { pitch: HALF_PI + 0.5, roll: -HALF_PI * 0.95 }, head: { pitch: HALF_PI + 0.95, roll: -HALF_PI * 0.9 },
      thighL: { dir: [-0.9, -0.02, 0.38] }, shinL: { dir: [0.55, 0.0, -0.84] }, footL: { ankle: 0.3 },
      thighR: { dir: [-0.82, -0.2, 0.5] }, shinR: { dir: [0.45, -0.1, -0.88] }, footR: { ankle: 0.3 },
      uarmL: { dir: [-0.55, -0.05, -0.8] }, farmL: { dir: [-0.5, 0.05, 0.86] },
      uarmR: { dir: [-0.5, -0.45, -0.72] }, farmR: { dir: [-0.6, -0.3, 0.72] },
    },
  },
  // On the back, the left knee drawn up, the other leg out; head rolled to one side.
  supKneeL: {
    parts: {
      pelvis: { pitch: HALF_PI + 0.05, roll: Math.PI * 0.97 }, abdomen: { pitch: HALF_PI, roll: Math.PI * 0.97 }, chest: { pitch: HALF_PI + 0.06, roll: Math.PI }, head: { pitch: HALF_PI + 0.1, roll: Math.PI * 0.8 },
      thighL: { dir: [-0.22, 0.8, -0.55] }, shinL: { dir: [-0.05, -0.85, -0.5] }, footL: { ankle: -0.2 },
      thighR: { dir: [0.16, 0.12, -1] }, shinR: { dir: [0.14, -0.06, -1] }, footR: { ankle: 0.5 },
      uarmL: { dir: [-0.5, -0.25, -0.82] }, farmL: { dir: [0.45, 0.3, -0.7] },
      uarmR: { dir: [0.5, -0.25, -0.82] }, farmR: { dir: [-0.45, 0.3, -0.7] },
    },
  },
  // On the back, arched: head driven back, chest up, heels dug in.
  arch: {
    parts: {
      pelvis: { pitch: HALF_PI + 0.12, roll: Math.PI }, abdomen: { pitch: HALF_PI - 0.2, roll: Math.PI }, chest: { pitch: HALF_PI - 0.4, roll: Math.PI }, head: { pitch: HALF_PI - 1.0, roll: Math.PI },
      thighL: { dir: [-0.14, 0.32, -1] }, thighR: { dir: [0.14, 0.32, -1] },
      shinL: { dir: [-0.1, -0.5, -0.86] }, shinR: { dir: [0.1, -0.5, -0.86] },
      footL: { ankle: 0.2 }, footR: { ankle: 0.2 },
      uarmL: { dir: [-0.6, -0.3, -0.7] }, uarmR: { dir: [0.6, -0.3, -0.7] },
      farmL: { dir: [-0.3, -0.5, -0.8] }, farmR: { dir: [0.3, -0.5, -0.8] },
    },
  },
  // Face down, up on the forearms, head lifted: about to drag themselves along.
  prone: {
    parts: {
      pelvis: { pitch: HALF_PI + 0.02 }, abdomen: { pitch: HALF_PI - 0.12 }, chest: { pitch: HALF_PI - 0.34 }, head: { pitch: HALF_PI - 0.75 },
      thighL: { dir: [0.1, -0.02, -1] }, thighR: { dir: [-0.1, -0.02, -1] },
      shinL: { dir: [0.1, 0.0, -1] }, shinR: { dir: [-0.1, 0.0, -1] },
      footL: { ankle: 0.6 }, footR: { ankle: 0.6 },
      uarmL: { dir: [0.45, -0.7, 0.55] }, uarmR: { dir: [-0.45, -0.7, 0.55] },
      farmL: { dir: [-0.15, -0.2, 0.97] }, farmR: { dir: [0.15, -0.2, 0.97] },
    },
  },
  // Kneeling up (tall), the hands on the thighs.
  kneel: {
    parts: {
      pelvis: { pitch: 0.12 }, abdomen: { pitch: 0.2 }, chest: { pitch: 0.32 }, head: { pitch: 0.4 },
      thighL: { dir: [0.12, -1, 0.25] }, thighR: { dir: [-0.12, -1, 0.25] },
      shinL: { dir: [0.08, -0.08, -1] }, shinR: { dir: [-0.08, -0.08, -1] },
      footL: { ankle: 0.25 }, footR: { ankle: 0.25 },
      uarmL: { dir: [0.14, -0.85, 0.4] }, uarmR: { dir: [-0.14, -0.85, 0.4] },
      farmL: { dir: [0.04, -0.85, 0.5] }, farmR: { dir: [-0.04, -0.85, 0.5] },
    },
  },
};
export const POSTURES: Record<string, Posture> = { ...BASE };
for (const [k, p] of Object.entries(BASE)) if (k.endsWith('L')) POSTURES[k.slice(0, -1) + 'R'] = mirror(p);

const _q = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _qy = new THREE.Quaternion(),
  _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _e = new THREE.Euler();
const X = new THREE.Vector3(1, 0, 0),
  Y = new THREE.Vector3(0, 1, 0);

/** Sample points (body frame) and radii per part, for the floor. */
interface Hull {
  pts: THREE.Vector3[];
  r: number[];
}

export class PoseBuilder {
  private hull: Hull[];
  private rest: THREE.Vector3[];
  /** Per-part canonical rotations of the two postures being blended. */
  private qa = PARTS.map(() => new THREE.Quaternion());
  private qb = PARTS.map(() => new THREE.Quaternion());
  readonly q = PARTS.map(() => new THREE.Quaternion());
  readonly p = PARTS.map(() => new THREE.Vector3());
  /** Parts that don't count for the floor (toes tucked under: the ankle gives). */
  private float = new Uint8Array(PARTS.length);
  constructor(private plan: BodyPlan) {
    this.rest = plan.fits.map((f) => f.origin.clone());
    this.hull = plan.fits.map((f) => {
      const pts: THREE.Vector3[] = [],
        r: number[] = [];
      if (f.capsule) {
        pts.push(f.capsule.a.clone(), f.capsule.b.clone());
        r.push(f.capsule.r, f.capsule.r);
      }
      if (f.box) {
        const { center: c, half: h } = f.box;
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          pts.push(new THREE.Vector3(c.x + sx * h.x, c.y + sy * h.y, c.z + sz * h.z));
          r.push(0);
        }
      }
      for (const e of f.extra ?? []) {
        pts.push(e.a.clone(), e.b.clone());
        r.push(e.r, e.r);
      }
      if (!pts.length) {
        pts.push(new THREE.Vector3());
        r.push(0.04);
      }
      return { pts, r };
    });
  }

  /** Canonical (heading-frame) rotations of a posture, with extra trunk flexion `slump`. */
  private rotations(post: Posture, out: THREE.Quaternion[], slump: number, tilt: number): void {
    const S = post.parts;
    for (let i = 0; i < PARTS.length; i++) {
      const id = PARTS[i]!.id;
      const s = S[id];
      const par = PARENT[i]!;
      if (TRUNK.has(i) || id.startsWith('foot')) {
        if (s?.ankle !== undefined && par >= 0) {
          out[i]!.copy(out[par]!).multiply(_q.setFromAxisAngle(X, s.ankle));
          continue;
        }
        if (!s) {
          out[i]!.copy(par >= 0 ? out[par]! : _q.identity());
          continue;
        }
        let pitch = s.pitch ?? 0;
        if (i === I.abdomen) pitch += slump * 0.35 + tilt * 0.6;
        if (i === I.chest) pitch += slump * 0.5 + tilt;
        if (i === I.head) pitch += slump * 0.65 + tilt;
        if (i === I.pelvis) pitch += tilt * 0.3;
        // Roll about the heading's forward axis, then pitch about the body's left axis, then twist.
        _e.set(pitch, s.yaw ?? 0, s.roll ?? 0, 'ZXY');
        out[i]!.setFromEuler(_e);
        continue;
      }
      if (s?.dir) {
        const a = id.startsWith('uarm') || id.startsWith('farm') ? ARM_ANCHOR : I.pelvis;
        const qa = out[a]!;
        _v.set(...s.dir).normalize().applyQuaternion(_q2.copy(qa).invert());
        out[i]!.copy(qa).multiply(_q.setFromUnitVectors(this.plan.fits[i]!.axis, _v));
      } else out[i]!.copy(par >= 0 ? out[par]! : _q.identity());
    }
  }

  /** Forward kinematics from a pelvis position (rotations in world). */
  fk(q: THREE.Quaternion[], pelvis: THREE.Vector3, out: THREE.Vector3[]): void {
    out[0]!.copy(pelvis);
    for (let i = 1; i < PARTS.length; i++) {
      const par = PARENT[i]!;
      out[i]!.copy(this.rest[i]!).sub(this.rest[par]!).applyQuaternion(q[par]!).add(out[par]!);
    }
  }

  /** Lowest point of the body (world y) for a pose. */
  lowest(q: THREE.Quaternion[], p: THREE.Vector3[], parts?: number[]): number {
    let lo = Infinity;
    for (const i of parts ?? PARTS.keys()) {
      if (!parts && this.float[i]) continue;
      const h = this.hull[i]!;
      for (let k = 0; k < h.pts.length; k++) lo = Math.min(lo, _v2.copy(h.pts[k]!).applyQuaternion(q[i]!).add(p[i]!).y - h.r[k]!);
    }
    return lo;
  }

  /**
   * World pose for posture `a` blended toward `b` by `u` (or toward the given world rotations `from`,
   * when `a` is null), facing `yaw`, pelvis over `spot` (x/z), dropped onto `ground`.
   * Result in `this.q` / `this.p`.
   */
  build(a: Posture | THREE.Quaternion[], b: Posture | null, u: number, yaw: number, spot: THREE.Vector3, ground: number, slump = 0, fromPelvis?: THREE.Vector3): void {
    _qy.setFromAxisAngle(Y, yaw);
    this.float.fill(0);
    // (A foot swinging through to plant only counts for the floor once it's nearly there.)
    for (const [P, on] of [[a, u < 0.85 || !b], [b, true]] as const)
      if (P && on && !Array.isArray(P)) for (const [k, sp] of Object.entries((P as Posture).parts)) if (sp?.ankle !== undefined) this.float[PART_INDEX.get(k as PartId)!] = 1;
    const solve = (tilt: number): void => {
      if (Array.isArray(a)) for (let i = 0; i < PARTS.length; i++) this.qa[i]!.copy(a[i]!);
      else {
        this.rotations(a, this.qa, slump, a.level ? tilt : 0);
        for (const q of this.qa) q.premultiply(_qy);
      }
      if (b) {
        this.rotations(b, this.qb, slump, b.level ? tilt : 0);
        for (let i = 0; i < PARTS.length; i++) this.q[i]!.copy(this.qa[i]!).slerp(this.qb[i]!.premultiply(_qy), u);
      } else for (let i = 0; i < PARTS.length; i++) this.q[i]!.copy(this.qa[i]!);
      const atA = Array.isArray(a) ? null : a.at,
        atB = b?.at;
      const ax = (atA?.[0] ?? 0) * (b ? 1 - u : 1) + (atB?.[0] ?? 0) * (b ? u : 0),
        az = (atA?.[1] ?? 0) * (b ? 1 - u : 1) + (atB?.[1] ?? 0) * (b ? u : 0);
      const c = Math.cos(yaw),
        s = Math.sin(yaw);
      _v.set(spot.x + ax * c + az * s, 0, spot.z - ax * s + az * c);
      if (fromPelvis && Array.isArray(a)) _v.lerp(_v2.set(fromPelvis.x, 0, fromPelvis.z), 1 - u);
      this.fk(this.q, _v, this.p);
      const lo = this.lowest(this.q, this.p);
      const dy = ground - lo;
      for (const p of this.p) p.y += dy;
    };
    const lv = b?.level || (!Array.isArray(a) && a.level);
    if (!lv) return solve(0);
    // All fours: tip the trunk until the hands and the knees are equally low.
    const hands = [I.farmL, I.farmR],
      knees = [I.shinL, I.shinR];
    const gap = (t: number): number => {
      solve(t);
      return this.lowest(this.q, this.p, hands) - this.lowest(this.q, this.p, knees);
    };
    let t0 = -0.9,
      t1 = 0.5,
      g0 = gap(t0),
      g1 = gap(t1);
    for (let k = 0; k < 6 && g0 * g1 < 0; k++) {
      const tm = (t0 + t1) / 2,
        gm = gap(tm);
      if (gm * g0 > 0) {
        t0 = tm;
        g0 = gm;
      } else {
        t1 = tm;
        g1 = gm;
      }
    }
    solve(Math.abs(g0) < Math.abs(g1) ? t0 : t1);
  }
}

/** Smoothstep ease. */
export const ease = (u: number): number => {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
};
