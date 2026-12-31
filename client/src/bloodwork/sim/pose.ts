/** A full-body target pose in world space, with forward kinematics and two-bone reaching. */
import { Quaternion, Vector3 } from 'three';
import { ARMS, LEGS, N, PARTS, type Body } from './body';
import { clamp, smooth } from './math';

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _e = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion();
const LIMBS = [...ARMS, ...LEGS];
/** Descendants of every part (itself included), parents first. */
export const SUB: number[][] = PARTS.map((_, i) => {
  const out: number[] = [];
  for (let k = i; k < N; k++) {
    let j = k;
    while (j >= 0 && j !== i) j = PARTS[j]!.parent;
    if (j === i) out.push(k);
  }
  return out;
});

export class Pose {
  /** Part rotations (bind pose → world) and joint positions. */
  readonly q = PARTS.map(() => new Quaternion());
  readonly p = PARTS.map(() => new Vector3());
  constructor(readonly body: Body) {}

  copy(o: Pose): this {
    for (let i = 0; i < N; i++) (this.q[i]!.copy(o.q[i]!), this.p[i]!.copy(o.p[i]!));
    return this;
  }
  /** Joint positions below `from`, from the rotations. */
  fk(from = 0): this {
    for (const i of SUB[from]!) {
      const pa = PARTS[i]!.parent;
      if (pa >= 0) this.p[i]!.copy(this.body.offset[i]!).applyQuaternion(this.q[pa]!).add(this.p[pa]!);
    }
    return this;
  }
  /** Turn a part and everything beyond it by a world-space rotation. */
  turn(i: number, dq: Quaternion): void {
    for (const k of SUB[i]!) this.q[k]!.premultiply(dq);
    this.fk(i);
  }
  /** Far end of a part (hand tip, ball of the foot, crown). */
  tip(i: number, out: Vector3): Vector3 {
    return out.copy(this.body.dir[i]!).multiplyScalar(this.body.len[i]!).applyQuaternion(this.q[i]!).add(this.p[i]!);
  }

  /**
   * Bend a limb so its end joint lands on `target`: first the hinge (elbow / knee) is opened or closed
   * to the right distance, then the whole limb swings onto the target. `pole` (world direction) swivels
   * the middle joint towards a side. `w` blends from the current pose. The end part keeps its own world
   * rotation unless `carry`.
   */
  reach(limb: readonly [number, number, number], target: Vector3, w = 1, pole?: Vector3, carry = false): void {
    const [u, l, e] = limb;
    const B = this.body;
    const Lu = B.len[u]!, Ll = B.len[l]!;
    const A = this.p[u]!;
    const T = _a.copy(target);
    if (w < 1) T.lerpVectors(this.p[e]!, target, w);
    const d = clamp(T.distanceTo(A), Math.abs(Lu - Ll) + 0.02, Lu + Ll - 0.004);
    const eq = carry ? null : _q2.copy(this.q[e]!);
    const inner = (x: number): number => Math.acos(clamp((Lu * Lu + Ll * Ll - x * x) / (2 * Lu * Ll), -1, 1));
    const now = clamp(this.p[e]!.distanceTo(A), Math.abs(Lu - Ll) + 1e-3, Lu + Ll - 1e-4);
    const ax = _b.copy(B.hinge[l]!).applyQuaternion(this.q[u]!).normalize();
    this.turn(l, _q.setFromAxisAngle(ax, inner(now) - inner(d)));
    this.turn(u, _q.setFromUnitVectors(_b.subVectors(this.p[e]!, A).normalize(), _c.subVectors(T, A).normalize()));
    if (pole) {
      const n = _c.subVectors(T, A).normalize();
      const k = _b.subVectors(this.p[l]!, A);
      k.addScaledVector(n, -k.dot(n));
      const g = _d.copy(pole).addScaledVector(n, -pole.dot(n));
      if (k.lengthSq() > 1e-6 && g.lengthSq() > 1e-6) {
        const ang = Math.atan2(k.cross(g).dot(n), _b.subVectors(this.p[l]!, A).addScaledVector(n, -_b.dot(n)).dot(g));
        this.turn(u, _q.setFromAxisAngle(n, ang * w));
      }
    }
    if (eq) {
      this.q[e]!.copy(eq);
      this.fk(e);
    }
  }

  /**
   * Makes the limbs possible: an elbow or knee bends in the plane of its own hinge (the upper bone turns to suit, no joint
   * moves), and what turning a wrist cannot do its forearm does. Solving for where a hand or foot goes knows nothing of that.
   */
  tidy(): void {
    const B = this.body;
    for (const [u, l, e] of LIMBS) {
      const a = _a.copy(B.dir[u]!).applyQuaternion(this.q[u]!), b = _b.copy(B.dir[l]!).applyQuaternion(this.q[l]!), n = _c.crossVectors(a, b), bend = Math.atan2(n.length(), a.dot(b));
      const w = smooth(0.1, 0.4, bend) * smooth(3.1, 2.9, bend);
      if (w > 0) {
        const h = _d.copy(B.hinge[l]!).applyQuaternion(this.q[u]!);
        this.q[u]!.premultiply(_q.setFromAxisAngle(a, Math.atan2(_e.crossVectors(h, n).dot(a), h.dot(n)) * w));
      }
      if (this.wring(u, PARTS[u]!.parent, PARTS[u]!.range.twist + 0.1) && w > 0) {
        // The upper bone cannot turn that far: then the lower one comes round into the plane that is left.
        const h = _d.copy(B.hinge[l]!).applyQuaternion(this.q[u]!), to = _e.copy(a).applyQuaternion(_q.setFromAxisAngle(h, bend));
        const eq = _q2.copy(this.q[e]!), dq = _q.setFromUnitVectors(b, to);
        this.q[l]!.premultiply(dq);
        this.q[e]!.copy(eq);
        this.fk(e);
      }
      const arm = e === ARMS[0][2] || e === ARMS[1][2];
      if (arm) {
        // The hand keeps facing the way it does; the forearm follows it round.
        const over = this.twist(e, l) - clamp(this.twist(e, l), -0.12, 0.12);
        if (over) this.q[l]!.multiply(_q.setFromAxisAngle(B.dir[l]!, over));
      }
      this.wring(l, u, PARTS[l]!.range.twist + (arm ? 0.05 : 0.02));
      this.wring(e, l, PARTS[e]!.range.twist + 0.05);
      const c = _b.copy(B.cone[e]!).applyQuaternion(this.q[l]!), d = _a.copy(B.dir[e]!).applyQuaternion(this.q[e]!), far = Math.acos(clamp(c.dot(d), -1, 1)) - PARTS[e]!.range.cone - 0.12;
      if (far > 0) this.q[e]!.premultiply(_q.setFromAxisAngle(_c.crossVectors(d, c).normalize(), far));
      for (const i of [u, l, e]) this.q[i]!.normalize();
    }
  }
  /** How far a part is turned about its own bone against the one it hangs on. */
  private twist(i: number, on: number): number {
    const m = _q2.copy(this.body.mid[i]!).invert().multiply(_q3.copy(this.q[on]!).invert()).multiply(this.q[i]!), d = this.body.dir[i]!, s = m.w < 0 ? -1 : 1;
    return 2 * Math.atan2(s * (m.x * d.x + m.y * d.y + m.z * d.z), s * m.w);
  }
  private wring(i: number, on: number, most: number): boolean {
    const t = this.twist(i, on), over = t - clamp(t, -most, most);
    if (over) this.q[i]!.multiply(_q.setFromAxisAngle(this.body.dir[i]!, -over));
    return over !== 0;
  }
}
