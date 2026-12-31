/**
 * Nobody's arm goes through their belly. Captured motion comes from other people's bodies, and reaching for a wound or
 * folding up knows nothing about how wide someone is, so the wish itself would have limbs inside each other. Before the
 * muscles see it, each limb is turned at its root just far enough to lie on the surface instead. (What the muscles then
 * make of it is kept apart by real contacts, see `PAIR` in ragdoll.ts.)
 */
import { Quaternion, Vector3 } from 'three';
import { ARMS, LEGS, N, P, PARTS, type Body } from './body';
import { clamp } from './math';
import type { Pose } from './pose';

/** Faces of a convex hull: outward normal and distance, four numbers each. */
function planes(h: Float32Array): Float32Array {
  const n = h.length / 3, out: number[] = [], a = new Vector3(), b = new Vector3(), c = new Vector3(), u = new Vector3(), v = new Vector3();
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        a.fromArray(h, i * 3); b.fromArray(h, j * 3); c.fromArray(h, k * 3);
        u.subVectors(b, a).cross(v.subVectors(c, a));
        if (u.lengthSq() < 1e-14) continue;
        u.normalize();
        let lo = 0, hi = 0;
        const d = u.dot(a);
        for (let q = 0; q < h.length && (lo > -1e-5 || hi < 1e-5); q += 3) {
          const s = u.x * h[q]! + u.y * h[q + 1]! + u.z * h[q + 2]! - d;
          if (s < lo) lo = s;
          if (s > hi) hi = s;
        }
        if (lo < -1e-5 && hi > 1e-5) continue;
        const f = hi > 1e-5 ? -1 : 1;
        let known = false;
        for (let q = 0; q < out.length && !known; q += 4) known = out[q]! * u.x * f + out[q + 1]! * u.y * f + out[q + 2]! * u.z * f > 0.9995 && Math.abs(out[q + 3]! - d * f) < 1e-3;
        if (!known) out.push(u.x * f, u.y * f, u.z * f, d * f);
      }
  return new Float32Array(out);
}

interface Ball {
  part: number;
  at: Vector3;
  r: number;
}
interface Limb {
  root: number;
  parts: readonly [number, number, number];
  balls: Ball[];
  /** What each ball may not enter. */
  shuns: number[][];
}
const FACES = new WeakMap<object, Float32Array[]>();
const TRUNK = [P.pelvis, P.abdomen, P.chest];

export class Clear {
  readonly faces: Float32Array[];
  private readonly mid: Vector3[];
  private readonly size: number[];
  private readonly limbs: Limb[] = [];
  /** What each limb is being turned by now, so that it eases in and out. */
  private readonly fix = [0, 1, 2, 3].map(() => new Quaternion());

  constructor(readonly body: Body) {
    this.faces = FACES.get(body.data) ?? body.hull.map(planes);
    FACES.set(body.data, this.faces);
    this.mid = body.hull.map((h) => { const c = new Vector3(); for (let k = 0; k < h.length; k += 3) c.add(_a.fromArray(h, k)); return c.divideScalar(h.length / 3); });
    this.size = body.hull.map((h, i) => { let r = 0; for (let k = 0; k < h.length; k += 3) r = Math.max(r, _a.fromArray(h, k).distanceTo(this.mid[i]!)); return r; });
    const ball = (part: number, t: number): Ball => {
      const at = body.dir[part]!.clone().multiplyScalar(body.len[part]! * t);
      // Middle of the limb there, and its mean thickness.
      const x = new Vector3(1, 0, 0).cross(body.dir[part]!).lengthSq() > 0.1 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1), u = x.cross(body.dir[part]!).normalize(), w = u.clone().cross(body.dir[part]!), f = this.faces[part]!, c = new Vector3();
      let r = 0;
      const reach: number[] = [];
      for (let k = 0; k < 12; k++) {
        const d = _a.copy(u).multiplyScalar(Math.cos((k * Math.PI) / 6)).addScaledVector(w, Math.sin((k * Math.PI) / 6));
        let m = 0.2;
        for (let q = 0; q < f.length; q += 4) { const s = f[q]! * d.x + f[q + 1]! * d.y + f[q + 2]! * d.z; if (s > 1e-4) m = Math.min(m, Math.max(0, f[q + 3]! - (f[q]! * at.x + f[q + 1]! * at.y + f[q + 2]! * at.z)) / s); }
        reach.push(m);
        c.addScaledVector(d, m / 6);
      }
      for (let k = 0; k < 6; k++) r += (reach[k]! + reach[k + 6]!) / 12;
      return { part, at: at.add(c), r };
    };
    // Hands and feet are flat, not round: their outermost points.
    const corners = (part: number): Ball[] => {
      const h = body.hull[part]!, got = new Set<number>();
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        if (!x && !y && !z) continue;
        let m = -9, at = 0;
        for (let q = 0; q < h.length; q += 3) { const d = h[q]! * x + h[q + 1]! * y + h[q + 2]! * z; if (d > m) (m = d), (at = q); }
        got.add(at);
      }
      return [...got].map((q) => ({ part, at: new Vector3().fromArray(h, q), r: 0 }));
    };
    for (const k of [0, 1] as const) {
      const [u, f, h] = ARMS[k], o = ARMS[1 - k]!, balls = [ball(u, 0.55), ball(u, 0.85), ball(f, 0.12), ball(f, 0.4), ball(f, 0.68), ball(f, 0.92), ...corners(h), ...corners(u).filter((b) => b.at.dot(body.dir[u]!) > 0.35 * body.len[u]!)];
      this.limbs.push({ root: u, parts: ARMS[k], balls, shuns: balls.map((b) => (b.part === u ? [P.pelvis, P.abdomen, ...(b === balls[1] ? [P.chest] : [])] : [...TRUNK, P.head, P.thighL, P.thighR, ...o])) });
    }
    for (const k of [0, 1] as const) {
      const [t, s, f] = LEGS[k], o = LEGS[1 - k]!, balls = [ball(t, 0.4), ball(t, 0.65), ball(t, 0.92), ball(s, 0.2), ball(s, 0.45), ball(s, 0.7), ball(s, 0.93), ...corners(f)];
      this.limbs.push({ root: t, parts: LEGS[k], balls, shuns: balls.map(() => [...o]) });
    }
  }

  /** How deep a ball sits in a part (m, ≤ 0 = clear); `_n` is the way out. */
  private depth(p: Vector3, r: number, part: number, T: Pose): number {
    const q = T.q[part]!, o = T.p[part]!, c = _l.subVectors(p, o).applyQuaternion(_qi.copy(q).invert());
    const reach = this.size[part]! + r;
    if (c.distanceToSquared(this.mid[part]!) > reach * reach) return -1;
    const f = this.faces[part]!;
    let s = -9, at = 0;
    for (let k = 0; k < f.length; k += 4) { const d = f[k]! * c.x + f[k + 1]! * c.y + f[k + 2]! * c.z - f[k + 3]!; if (d > s) (s = d), (at = k); }
    if (s >= r) return -1;
    if (s <= 0) { _n.set(f[at]!, f[at + 1]!, f[at + 2]!).applyQuaternion(q); return r - s; }
    // Outside: nearest point of the hull.
    const h = _h.copy(c);
    for (let i = 0; i < 8 && s > 5e-4; i++) {
      h.x -= f[at]! * s; h.y -= f[at + 1]! * s; h.z -= f[at + 2]! * s;
      s = -9;
      for (let k = 0; k < f.length; k += 4) { const d = f[k]! * h.x + f[k + 1]! * h.y + f[k + 2]! * h.z - f[k + 3]!; if (d > s) (s = d), (at = k); }
    }
    _n.subVectors(c, h);
    const d = _n.length();
    if (d >= r || d < 1e-5) return -1;
    _n.divideScalar(d).applyQuaternion(q);
    return r - d;
  }

  /**
   * Turn limbs out of whatever they are in. `ease`: the wish is made afresh every tick (then the correction carries over and
   * fades); otherwise it starts from nothing.
   */
  apply(T: Pose, dt: number, gone: Uint8Array, piece: Uint8Array, ease: boolean): void {
    const fade = Math.exp(-7 * dt);
    const keep = [_f0.copy(T.q[P.footL]!), _f1.copy(T.q[P.footR]!)];
    for (let k = 0; k < 4; k++) {
      const L = this.limbs[k]!, f = this.fix[k]!;
      if (!ease || gone[L.root] || piece[L.root] !== 0) { f.identity(); continue; }
      f.slerp(_id, 1 - fade);
      if (f.w < 0.999999) T.turn(L.root, _q.copy(f));
    }
    // The foot that is higher gives way; with both down the knees do.
    const lift = T.p[P.footL]!.y - T.p[P.footR]!.y, give = [clamp(0.5 + lift * 12, 0, 1), clamp(0.5 - lift * 12, 0, 1)];
    for (let round = 0; round < 3; round++) {
      let any = false;
      for (let k = 0; k < 4; k++) {
        const L = this.limbs[k]!, leg = k > 1;
        if (gone[L.root] || piece[L.root] !== 0) continue;
        let worst = 0.001;
        for (let b = 0; b < L.balls.length; b++) {
          const B = L.balls[b]!;
          if (piece[B.part] !== 0) continue;
          _p.copy(B.at).applyQuaternion(T.q[B.part]!).add(T.p[B.part]!);
          for (const o of L.shuns[b]!) {
            if (piece[o] !== 0) continue;
            // (Just off the surface: a wish that pushes against a contact makes a hand tremble.)
            const d = this.depth(_p, B.r + (leg ? 0.002 : 0.012), o, T);
            if (d > worst) (worst = d), _at.copy(_p), _out.copy(_n), (_other = o);
          }
        }
        if (worst <= 0.001) continue;
        any = true;
        const both = leg || PARTS[_other]!.side !== 0 && ARMS[1 - k as 0 | 1]?.includes(_other as never), share = leg ? Math.max(0.12, give[k - 2]!) : both ? 0.5 : 1;
        const root = T.p[L.root]!, r = _r.subVectors(_at, root);
        let ax: Vector3, arm: number;
        // Both feet down: swing the knee out and leave the foot where it is.
        const line = _u.subVectors(T.p[L.parts[2]]!, root).normalize(), side = _c.crossVectors(line, r).dot(_out);
        if (leg && give[k - 2]! < 0.8 && Math.abs(side) > 0.03) (ax = line.multiplyScalar(Math.sign(side))), (arm = Math.abs(side));
        else (ax = _c.crossVectors(r, _out)), (arm = Math.max(0.05, ax.length())), ax.normalize();
        const dq = _q.setFromAxisAngle(ax, Math.min(0.3, (worst * share) / arm));
        T.turn(L.root, dq);
        this.fix[k]!.premultiply(dq);
      }
      if (!any) break;
    }
    // Feet stay flat however the leg was turned.
    for (const k of [0, 1] as const) { const ft = LEGS[k][2]; if (piece[ft] === 0) T.q[ft]!.copy(keep[k]!); }
  }
}
let _other = 0;
const _id = new Quaternion(), _q = new Quaternion(), _qi = new Quaternion(), _f0 = new Quaternion(), _f1 = new Quaternion();
const _a = new Vector3(), _l = new Vector3(), _h = new Vector3(), _n = new Vector3(), _p = new Vector3(), _at = new Vector3(), _out = new Vector3(), _r = new Vector3(), _c = new Vector3(), _u = new Vector3();
void N;
