/**
 * What a hit does to posture. The physical shove is applied to the ragdoll separately (and is small: a
 * bullet carries about as much momentum as a thrown tennis ball); what people actually show is muscle:
 * a fold round the hit, a limb pulled away, a leg that stops taking weight, the head turning from it.
 *
 * Each reflex bends the target pose for a moment. Its shape comes from the region, which way the hit was
 * travelling relative to the body, where on the body it landed and how the person was already moving, so the
 * same situation gives the same answer and different ones differ. Reflexes overlap and add up.
 */
import { Quaternion, Vector3 } from 'three';
import { ARMS, LEGS, P, PARTS, isArm, isLeg } from './body';
import type { Hit } from './condition';
import { clamp, clamp01, smooth } from './math';
import type { Pose } from './pose';

const _q = new Quaternion(), _a = new Vector3(), _f = new Vector3(), _l = new Vector3();

interface Reflex {
  t: number;
  /** Seconds until it peaks, holds, and lets go. */
  rise: number;
  hold: number;
  fall: number;
  /** Trunk: forward fold, lean to the left, turn to the left (rad). */
  fold: number;
  lean: number;
  turn: number;
  head: number;
  headTurn: number;
  /** Hips drop (m). */
  sink: number;
  /** Limb drawn in: 0 L arm, 1 R arm, 2 L leg, 3 R leg, or −1; how much. */
  limb: number;
  pull: number;
  part: number;
  salvo: number;
  n: number;
}

export class Reflexes {
  private list: Reflex[] = [];
  /** Leg that is not taking weight right now (0…1 lost), by itself recovering. */
  readonly give: [number, number] = [0, 0];
  /** Recent load: repeated hits don't stack endlessly, they wear posture down instead. */
  sag = 0;

  /** `speed` = how fast they're moving, `yaw` = heading. */
  add(h: Hit, yaw: number, speed: number, rootX: number, rootZ: number): void {
    const s = h.severity;
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    // Travel direction and hit point in the body's own frame (+z ahead, +x left).
    const dz = h.dir.x * sn + h.dir.z * c, dx = h.dir.x * c - h.dir.z * sn;
    const px = (h.point.x - rootX) * c - (h.point.z - rootZ) * sn;
    const pz = (h.point.x - rootX) * sn + (h.point.z - rootZ) * c;
    // A load of shot is one blow, not nine.
    const same = h.salvo ? this.list.find((r) => r.salvo === h.salvo) : undefined;
    if (same) {
      same.n++;
      const k = 1 + 0.32 / Math.sqrt(same.n);
      for (const q of ['fold', 'lean', 'turn', 'head', 'headTurn', 'sink'] as const) same[q] *= k;
      this.sag = Math.min(2.5, this.sag + 0.08);
      return;
    }
    const fresh = 1 / (1 + this.sag * 1.2);
    const r: Reflex = { t: -0.035 - 0.03 * (1 - s), rise: 0.09 + 0.05 * (1 - s), hold: 0.12 + 0.35 * s, fall: 0.55 + 0.7 * s, fold: 0, lean: 0, turn: 0, head: 0, headTurn: 0, sink: 0, limb: -1, pull: 0, part: h.part, salvo: h.salvo, n: 1 };
    // People brace: a small round makes them flinch, a heavy one bends them. The trunk stays a trunk.
    const a = (0.22 + 0.3 * s + 0.48 * h.jolt) * fresh;
    // Off-centre hits turn the trunk: lever arm × direction.
    const lever = pz * dx - px * dz;
    const side = PARTS[h.part]!.side;
    switch (h.region) {
      case 'chest':
      case 'abdomen': {
        const low = h.region === 'abdomen' ? 1.5 : 1;
        // From the front: fold over it. From behind: arch first (the fold turns negative). Side: close up on that side.
        r.fold = (dz < 0 ? 0.3 * low * -dz : -0.2 * dz) * a;
        r.lean = -dx * 0.3 * a;
        r.turn = clamp(lever * 3.4, -0.5, 0.5) * a;
        r.head = (dz < 0 ? 0.2 : -0.16) * a;
        r.sink = 0.03 * a * low;
        break;
      }
      case 'hip':
        r.fold = (dz < 0 ? 0.3 : -0.12) * a;
        r.turn = clamp(lever * 3, -0.35, 0.35) * a;
        r.sink = 0.07 * a;
        this.give[px > 0 ? 0 : 1] = Math.max(this.give[px > 0 ? 0 : 1], 0.7 * s);
        break;
      case 'head':
      case 'neck':
        r.head = (dz < 0 ? -0.2 : 0.35) * a;
        r.headTurn = clamp(-dx, -1, 1) * 0.5 * a;
        r.fold = 0.14 * a;
        r.sink = 0.04 * a;
        break;
      case 'arm':
      case 'hand':
        r.limb = side === 1 ? 0 : 1;
        r.pull = 0.55 + 0.45 * s;
        r.turn = clamp(lever * 2.2, -0.4, 0.4) * a;
        r.lean = side * 0.12 * a;
        r.fold = 0.12 * a;
        r.headTurn = side * 0.25 * a;
        break;
      default: {
        // Legs: the hip and knee give, weight goes to the other foot, the trunk tips over the hit leg.
        const k = side === 1 ? 0 : 1;
        r.limb = 2 + k;
        r.pull = (h.region === 'foot' ? 0.6 : 0.85) * (0.5 + 0.5 * s);
        r.fold = 0.2 * a;
        r.lean = side * 0.1 * a;
        r.head = 0.15 * a;
        r.sink = 0.06 * a;
        this.give[k] = Math.max(this.give[k], clamp01(0.45 + 0.75 * s + speed * 0.06));
      }
    }
    this.list.push(r);
    if (this.list.length > 6) this.list.shift();
    this.sag = Math.min(2.5, this.sag + 0.25 + s * 0.6);
  }

  step(dt: number): void {
    this.sag = Math.max(0, this.sag - dt * 0.5);
    for (const k of [0, 1] as const) this.give[k] = Math.max(0, this.give[k] - dt * (this.give[k] > 0.5 ? 0.9 : 0.6));
    for (const r of this.list) r.t += dt;
    this.list = this.list.filter((r) => r.t < r.rise + r.hold + r.fall);
  }
  clear(): void {
    this.list.length = 0;
    this.sag = this.give[0] = this.give[1] = 0;
  }
  /** How much the strongest reflex currently owns the body, 0…1. */
  get grip(): number {
    let g = 0;
    for (const r of this.list) g = Math.max(g, r.t <= 0 ? 0.5 : this.level(r));
    return g;
  }
  get active(): boolean {
    return this.list.length > 0;
  }
  private level(r: Reflex): number {
    if (r.t <= 0) return 0;
    if (r.t < r.rise) return smooth(0, r.rise, r.t);
    return 1 - smooth(r.rise + r.hold, r.rise + r.hold + r.fall, r.t);
  }

  /** Total hip drop this frame (the caller lowers the hips and re-plants the feet). */
  get sink(): number {
    let s = 0;
    for (const r of this.list) s += r.sink * this.level(r);
    return Math.min(0.16, s + this.sag * 0.008);
  }

  /** Bend the trunk, head and limbs of a target pose. */
  apply(pose: Pose, yaw: number): void {
    let fold = this.sag * 0.02, lean = 0, turn = 0, head = 0, headTurn = 0;
    const limb = [0, 0, 0, 0];
    for (const r of this.list) {
      const k = this.level(r);
      fold += r.fold * k;
      lean += r.lean * k;
      turn += r.turn * k;
      head += r.head * k;
      headTurn += r.headTurn * k;
      if (r.limb >= 0) limb[r.limb] = Math.max(limb[r.limb]!, r.pull * k);
    }
    bendTrunk(pose, yaw, clamp(fold, -0.35, 0.55), clamp(lean, -0.4, 0.4), clamp(turn, -0.6, 0.6));
    bendHead(pose, yaw, clamp(head, -0.4, 0.55), clamp(headTurn, -0.7, 0.7));
    for (const s of [0, 1] as const) {
      const w = limb[s]!;
      if (w > 0.01) {
        // Arm pulled in against the ribs, elbow closed.
        const [u, , h] = ARMS[s];
        const sd = s === 0 ? 1 : -1;
        const t = _a.set(sd * 0.09, -0.24, 0.2).applyQuaternion(pose.q[P.chest]!).add(pose.p[u]!).lerp(pose.p[h]!, 1 - Math.min(1, w));
        pose.reach(ARMS[s], t, 1, _f.set(sd * 0.5, -1, -0.5).applyQuaternion(pose.q[P.chest]!), true);
      }
      const l = limb[2 + s]!;
      if (l > 0.01) {
        // Leg gives: hip flexes a little, knee folds.
        _l.set(1, 0, 0).applyQuaternion(pose.q[0]!);
        pose.turn(LEGS[s][0], _q.setFromAxisAngle(_l, -0.42 * l));
        pose.turn(LEGS[s][1], _q.setFromAxisAngle(_l.copy(pose.body.hinge[LEGS[s][1]]!).applyQuaternion(pose.q[LEGS[s][0]]!), 0.95 * l));
      }
    }
    void isArm;
    void isLeg;
  }
}

/** Fold forward, lean left, turn left, shared between waist and chest. Arms and head ride along. */
export function bendTrunk(pose: Pose, yaw: number, fold: number, lean: number, turn: number): void {
  if (Math.abs(fold) + Math.abs(lean) + Math.abs(turn) < 1e-4) return;
  _f.set(Math.sin(yaw), 0, Math.cos(yaw));
  _l.set(_f.z, 0, -_f.x);
  for (const [i, k] of [[P.abdomen, 0.5], [P.chest, 0.5]] as const) {
    pose.turn(i, _q.setFromAxisAngle(_l, fold * k));
    pose.turn(i, _q.setFromAxisAngle(_f, -lean * k));
    pose.turn(i, _q.setFromAxisAngle(_a.set(0, 1, 0), turn * k));
  }
}
export function bendHead(pose: Pose, yaw: number, nod: number, turn: number): void {
  _l.set(Math.cos(yaw), 0, -Math.sin(yaw));
  pose.turn(P.head, _q.setFromAxisAngle(_l, nod));
  pose.turn(P.head, _q.setFromAxisAngle(_a.set(0, 1, 0), turn));
}
