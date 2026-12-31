/**
 * Getting along on the belly when the legs will not do it: over onto the front, a hand out and down, pull, and whatever
 * leg still works pushes. Like everything else here this only writes a wish. Hands and feet are put down on real ground and
 * stay there while the body is drawn past them; the ragdoll's muscles and the limits of friction decide how far it gets.
 *
 * Planned, not captured: no recording of an injured crawl was free to use.
 */
import { Quaternion, Vector3 } from 'three';
import { ARMS, LEGS, N, P, PARTS, type Body } from './body';
import type { Condition } from './condition';
import type { Level } from './level';
import { angDiff, clamp, clamp01, damp, smooth } from './math';
import type { Pose } from './pose';
import type { Ragdoll } from './ragdoll';

/** Share of a cycle a hand or foot stays put. */
const STANCE = 0.62;
/** Where in a cycle a limb is halfway through the air. */
const MID = (1 + STANCE) / 2;
/** The most a hand's wish runs ahead of the hand (m). */
const LEAD = 0.3;

interface Grip {
  at: Vector3;
  from: Vector3;
  down: boolean;
}
const grip = (): Grip => ({ at: new Vector3(), from: new Vector3(), down: false });

export class Crawl {
  on = false;
  /** Seconds since it began. */
  t = 0;
  yaw = 0;
  /** On the belly (and not still rolling over). */
  prone = false;
  /** Seconds of getting nowhere. */
  stuck = 0;
  /** Just been hit: nothing works for this long. */
  stun = 0;
  /** Metres covered since it began. */
  far = 0;
  /** Hands put down this tick (0 left, 1 right). */
  readonly plants: { hand: 0 | 1; at: Vector3 }[] = [];

  private pos = new Vector3();
  private last = new Vector3();
  private roll = 0;
  private slope = 0;
  private v = 0;
  private u = 0;
  private lift = 0;
  private hands = [grip(), grip()];
  private feet = [grip(), grip()];
  private asked: [Quaternion, Quaternion] = [new Quaternion(), new Quaternion()];
  private rel0 = PARTS.map(() => new Quaternion());
  /** Hand frame in the bind pose: along the fingers, out of the palm. */
  private palm: [Quaternion, Quaternion];

  constructor(readonly body: Body) {
    this.palm = [0, 1].map((k) => {
      const J = body.data.joints, s = k ? 'R' : 'L', a = body.dir[ARMS[k as 0 | 1][2]]!.clone();
      const across = new Vector3(...J[`${s} Finger1`]!).sub(_a.set(...J[`${s} Finger4`]!));
      return basis(a, new Vector3().crossVectors(a, across).multiplyScalar(k ? -1 : 1), new Quaternion()).invert();
    }) as [Quaternion, Quaternion];
  }

  /** Which way the body lies and how far it is from lying on its front (0; ±π = on its back). */
  private rollOf(q: Quaternion): number {
    const r = _q.copy(q).premultiply(_q2.copy(this.frame(this.yaw, 0, 0, _q3)).invert());
    const a = 2 * Math.atan2(r.y, r.w);
    return angDiff(a, 0);
  }
  /** Lying along `yaw`, head end up by `pitch`, turned about its own length by `roll` (positive: left side up). */
  private frame(yaw: number, pitch: number, roll: number, out: Quaternion): Quaternion {
    return out.setFromAxisAngle(UP, yaw).multiply(_r.setFromAxisAngle(X, Math.PI / 2 - pitch)).multiply(_r.setFromAxisAngle(UP, roll));
  }

  begin(rag: Ragdoll): void {
    this.on = true;
    this.t = this.stuck = this.far = this.v = 0;
    this.prone = false;
    const s = _a.subVectors(rag.p[P.chest]!, rag.p[0]!).setY(0);
    if (s.length() < 0.12) s.subVectors(rag.p[P.head]!, rag.p[0]!).setY(0);
    this.yaw = Math.atan2(s.x, s.z);
    this.roll = this.rollOf(rag.q[0]!);
    this.pos.copy(rag.p[0]!);
    this.last.copy(rag.p[0]!);
    this.slope = 0;
    this.lift = rag.p[0]!.y - rag.ground;
    // The arm that comes out on top reaches first.
    this.u = this.roll > 0 ? STANCE : (STANCE + 0.5) % 1;
    for (const k of [0, 1] as const) {
      for (const [g, i] of [[this.hands[k]!, ARMS[k][2]], [this.feet[k]!, LEGS[k][2]]] as const) (g.at.copy(rag.p[i]!), g.from.copy(g.at), (g.down = false));
    }
    for (let i = 1; i < N; i++) this.rel0[i]!.copy(rag.q[PARTS[i]!.parent]!).invert().multiply(rag.q[i]!);
  }

  /** Height of a part's joint above the floor when it lies on it turned like this. */
  private rests(i: number, q: Quaternion): number {
    const h = this.body.hull[i]!, r = _r2.copy(q);
    // Lowest corner = most along −up; the up axis seen from the part.
    const u = _d.set(0, 1, 0).applyQuaternion(r.invert());
    let y = 0;
    for (let k = 0; k < h.length; k += 3) y = Math.min(y, h[k]! * u.x + h[k + 1]! * u.y + h[k + 2]! * u.z);
    return -y;
  }

  /**
   * One tick. `yaw`: where to, `pace`: how fast they would like to go (m/s; 0 = resting). Writes the wish to `pose`.
   */
  step(dt: number, pose: Pose, rag: Ragdoll, cond: Condition, level: Level, yaw: number, pace: number): void {
    const { body } = this, k0 = body.height / 1.78;
    this.t += dt;
    this.stun = Math.max(0, this.stun - dt);
    this.plants.length = 0;
    const floor = (x: number, z: number, y = rag.ground): number => level.ground(x, y + 0.45, z, 0.9) ?? rag.ground;
    const ready = smooth(0, 0.7, this.t), hurt = this.stun > 0;

    // Over onto the front: the wish runs ahead of the body by less than a radian, so that it is the body that turns.
    const now = this.roll + angDiff(this.rollOf(rag.q[0]!), this.roll);
    if (!hurt) this.roll -= clamp(this.roll, -2.7 * dt, 2.7 * dt);
    this.roll = now + clamp(this.roll - now, -0.85, 0.85);
    const flat = smooth(-0.1, 0.9, Math.cos(this.roll));
    this.prone = Math.cos(now) > 0.62 && this.t > 0.5;

    // Along, as fast as arms and legs draw.
    const arm = [cond.arm[0] > 0.35, cond.arm[1] > 0.35] as const, both = arm[0] && arm[1], only: 0 | 1 = arm[0] ? 0 : 1;
    const turn = angDiff(yaw, this.yaw), go = this.prone && !hurt && pace > 0;
    this.v += ((go ? pace * (1 - 0.7 * clamp01(Math.abs(turn) / 1.3)) : 0) - this.v) * damp(go ? 3 : 6, dt);
    const spin = go ? clamp(turn * 1.6, -0.75, 0.75) * dt : 0, D = (both ? 0.58 : 0.4) * k0;
    const moving = Math.max(this.v, (Math.abs(spin) / dt) * 0.3), air = (this.hands[0]!.down || !arm[0] ? 0 : 1) + (this.hands[1]!.down || !arm[1] ? 0 : 1);
    // (A hand on its way is put down before they rest.)
    this.u = (this.u + Math.max(moving / D, air && this.t > 0.2 && !hurt ? 0.75 : 0) * dt) % 1;
    const ph = [this.u, (this.u + 0.5) % 1] as const, pull = (k: 0 | 1): number => (arm[k] && ph[k] < STANCE ? Math.sin((Math.PI * ph[k]) / STANCE) : 0);
    const draw = both ? (0.3 + 0.7 * Math.max(pull(0), pull(1))) / 0.88 : (0.12 + 1.4 * pull(only)) / 0.67;
    // They turn about the breastbone, not the hips.
    const c = _a.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(0.26 * k0);
    this.pos.add(c);
    this.yaw += spin;
    const F = _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), L = _l.set(F.z, 0, -F.x);
    this.pos.addScaledVector(F, this.v * draw * dt - 0.26 * k0);
    // Never far ahead of the real body.
    const ex = rag.p[0]!.x - this.pos.x, ez = rag.p[0]!.z - this.pos.z, e = Math.hypot(ex, ez);
    if (e > 0.07) {
      const m = ((e - 0.07) / e) * damp(8, dt);
      this.pos.x += ex * m;
      this.pos.z += ez * m;
    }
    const made = (rag.p[0]!.x - this.last.x) * F.x + (rag.p[0]!.z - this.last.z) * F.z;
    this.far += Math.max(0, made);
    this.last.copy(rag.p[0]!);
    this.stuck = go && this.v > 0.12 && made < this.v * dt * 0.3 ? this.stuck + dt : Math.max(0, this.stuck - dt * 1.5);

    // Hips on the floor, chest a little off it, sides taking turns.
    const g0 = floor(this.pos.x, this.pos.z), g1 = floor(this.pos.x + F.x * 0.4, this.pos.z + F.z * 0.4), g2 = floor(this.pos.x - F.x * 0.5, this.pos.z - F.z * 0.5);
    this.slope += (clamp(Math.atan2(g1 - g2, 0.9), -0.5, 0.5) - this.slope) * damp(6, dt);
    const beat = this.v > 0.03 || air ? Math.cos(2 * Math.PI * (this.u - MID)) * smooth(0, 0.25, this.v + 0.12 * air) * flat : 0;
    const up = flat * (go || air ? 1 : hurt ? 0.1 : 0.38), sl = this.slope;
    this.frame(this.yaw + 0.07 * beat, 0.02 + sl, this.roll - 0.12 * beat, pose.q[0]!);
    this.frame(this.yaw - 0.05 * beat, 0.13 * up + sl, this.roll * 0.93 + 0.03 * beat, pose.q[P.abdomen]!);
    this.frame(this.yaw - 0.2 * beat, 0.33 * up + sl, this.roll * 0.84 + 0.17 * beat, pose.q[P.chest]!);
    this.frame(this.yaw - 0.1 * beat + clamp(turn, -0.5, 0.5) * flat + (up < 0.5 ? 0.35 * flat : 0), (go ? 0.84 : 0.42 * up) + sl, this.roll * 0.7 + 0.05 * beat, pose.q[P.head]!);
    pose.p[0]!.set(this.pos.x, g0 + this.rests(0, pose.q[0]!) + 0.004, this.pos.z);
    pose.fk();
    let lift = 0;
    for (const i of [P.abdomen, P.chest, P.head]) lift = Math.max(lift, floor(pose.p[i]!.x, pose.p[i]!.z) + this.rests(i, pose.q[i]!) - pose.p[i]!.y);
    this.lift += (lift - this.lift) * damp(14, dt);
    pose.p[0]!.y += this.lift;
    pose.fk();

    // Hands: out, down, and past them.
    for (const k of [0, 1] as const) {
      const g = this.hands[k]!, side = k ? -1 : 1, sh = pose.p[ARMS[k][0]]!;
      const to = _t.copy(sh).addScaledVector(F, arm[k] ? 0.42 * k0 : -0.36 * k0).addScaledVector(L, side * (arm[k] ? 0.05 : 0.16) * k0);
      to.y = floor(to.x, to.z) + 0.036;
      if (!arm[k]) g.at.lerp(to, damp(5, dt));
      else if (ph[k] >= STANCE) {
        if (g.down) (g.down = false), g.from.copy(g.at);
        const w = (ph[k] - STANCE) / (1 - STANCE), s = smooth(0, 1, w);
        // (A hand that was lain on is the wrong way up: it needs room to turn over.)
        const wrong = clamp01(rag.q[ARMS[k][2]]!.angleTo(this.asked[k]) - 0.8);
        g.at.lerpVectors(g.from, to, s);
        g.at.y += (0.075 + 0.13 * wrong) * Math.sin(Math.PI * Math.sqrt(w));
        // Round the outside of the shoulder, not through the chest.
        g.at.addScaledVector(L, side * 0.05 * Math.sin(Math.PI * w));
      } else if (!g.down && this.t > 0.2) {
        g.down = true;
        g.at.copy(to);
        this.plants.push({ hand: k, at: to.clone() });
      }
      // Slid too far off to hold on: it comes along.
      const d = _b.subVectors(g.at, sh), far = d.length(), most = (body.len[ARMS[k][0]]! + body.len[ARMS[k][1]]!) * 0.97;
      if (far > most) g.at.copy(sh).addScaledVector(d, most / far);
      const pole = _c.copy(L).multiplyScalar(side).addScaledVector(F, arm[k] ? -0.5 : 0.1).addScaledVector(UP, 0.25);
      // An arm caught behind the back is led round, not flung.
      const at = _e.copy(g.at), real = rag.p[ARMS[k][2]]!, off = at.distanceTo(real);
      if (off > LEAD) at.lerpVectors(real, g.at, LEAD / off);
      pose.reach(ARMS[k], at, 1, pole, true);
      this.press(pose, k, F, L, side, arm[k] ? 1 : 0.5);
      this.asked[k].copy(pose.q[ARMS[k][2]]!);
    }

    // Legs: the one that works pushes while the other side's hand pulls; the rest is dragged.
    for (const k of [0, 1] as const) {
      const [th, sn, ft] = LEGS[k], g = this.feet[k]!, side = k ? -1 : 1, hip = pose.p[th]!, whole = rag.piece[ft] === 0;
      const works = whole && cond.leg[k] > 0.3, l = body.legLen, p = ph[both ? (k ? 0 : 1) : only];
      const to = _t.copy(hip);
      if (works) to.addScaledVector(F, -0.44 * l).addScaledVector(L, side * 0.36 * l);
      else to.addScaledVector(F, -(whole ? 0.95 : 0.88) * l).addScaledVector(L, side * 0.13 * l);
      to.y = floor(to.x, to.z) + (works ? 0.055 : whole ? 0.075 : 0.15 + 0.03 * beat);
      if (!works) g.at.lerp(to, damp(7, dt)), (g.down = false);
      else if (p >= STANCE || !go) {
        if (g.down) (g.down = false), g.from.copy(g.at);
        if (go) g.at.lerpVectors(g.from, to, smooth(0, 1, (p - STANCE) / (1 - STANCE)));
        else g.from.copy(g.at);
      } else if (!g.down) (g.down = true), g.at.copy(to);
      const d = _b.subVectors(g.at, hip), far = d.length();
      if (far > l * 0.985) g.at.copy(hip).addScaledVector(d, (l * 0.985) / far);
      if (works) pose.reach(LEGS[k], g.at, 1, _c.copy(L).multiplyScalar(side).addScaledVector(F, 0.3).addScaledVector(UP, 0.08));
      else pose.reach(LEGS[k], g.at, 1, _c.copy(L).multiplyScalar(side * 0.25).addScaledVector(UP, -1));
      // Working: on the inner edge of the foot, sole to the back. Dragged: laid out flat.
      if (works) basis(_b.copy(L).multiplyScalar(side).addScaledVector(F, -0.15).addScaledVector(UP, -0.12), _c.copy(F).addScaledVector(L, -side * 0.35), _q);
      else _q.copy(pose.q[sn]!).multiply(_q2.setFromAxisAngle(X, 0.75));
      pose.q[ft]!.copy(_q);
    }

    // Ease in from however they lay.
    if (ready < 1)
      for (let i = 1; i < N; i++) {
        const pa = PARTS[i]!.parent;
        _rel[i]!.copy(pose.q[pa]!).invert().multiply(pose.q[i]!);
        if (_rel[i]!.dot(this.rel0[i]!) < 0) _rel[i]!.set(-_rel[i]!.x, -_rel[i]!.y, -_rel[i]!.z, -_rel[i]!.w);
        _rel[i]!.copy(_q.copy(this.rel0[i]!).slerp(_rel[i]!, ready));
      }
    if (ready < 1) {
      for (let i = 1; i < N; i++) pose.q[i]!.copy(pose.q[PARTS[i]!.parent]!).multiply(_rel[i]!);
      pose.fk();
    }
    // Nothing of the wish below the floor.
    for (const i of [P.handL, P.handR, P.farmL, P.farmR, P.shinL, P.shinR, P.footL, P.footR]) pose.p[i]!.y = Math.max(pose.p[i]!.y, floor(pose.p[i]!.x, pose.p[i]!.z) + 0.035);
  }

  /** Palm to the floor, fingers ahead; the forearm takes its share of the twist. */
  private press(pose: Pose, k: 0 | 1, F: Vector3, L: Vector3, side: number, w: number): void {
    const [, fa, hd] = ARMS[k];
    const want = basis(_b.copy(F).addScaledVector(L, side * 0.22).addScaledVector(UP, -0.05), _c.copy(UP).negate(), _q).multiply(this.palm[k]);
    const bone = this.body.dir[fa]!, rel = _q2.copy(pose.q[fa]!).invert().multiply(want);
    const twist = angDiff(2 * Math.atan2(rel.x * bone.x + rel.y * bone.y + rel.z * bone.z, rel.w), 0);
    const p = _d.copy(pose.p[hd]!);
    pose.q[fa]!.multiply(_q3.setFromAxisAngle(bone, clamp(twist * 0.75, -1.3, 1.3) * w));
    pose.p[hd]!.copy(p);
    pose.q[hd]!.copy(pose.q[fa]!).slerp(want, w);
  }
}

/** Rotation that takes +Z to `z` and +Y as near as can be to `y`. */
function basis(z: Vector3, y: Vector3, out: Quaternion): Quaternion {
  const a = _m1.copy(z).normalize(), b = _m2.copy(y).addScaledVector(a, -y.dot(a)).normalize(), c = _m3.crossVectors(b, a);
  // Columns c, b, a.
  const t = c.x + b.y + a.z;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return out.set((b.z - a.y) / s, (a.x - c.z) / s, (c.y - b.x) / s, s / 4);
  }
  if (c.x > b.y && c.x > a.z) {
    const s = Math.sqrt(1 + c.x - b.y - a.z) * 2;
    return out.set(s / 4, (b.x + c.y) / s, (a.x + c.z) / s, (b.z - a.y) / s);
  }
  if (b.y > a.z) {
    const s = Math.sqrt(1 + b.y - c.x - a.z) * 2;
    return out.set((b.x + c.y) / s, s / 4, (a.y + b.z) / s, (a.x - c.z) / s);
  }
  const s = Math.sqrt(1 + a.z - c.x - b.y) * 2;
  return out.set((a.x + c.z) / s, (a.y + b.z) / s, s / 4, (c.y - b.x) / s);
}
const X = new Vector3(1, 0, 0), UP = new Vector3(0, 1, 0);
const _m1 = new Vector3(), _m2 = new Vector3(), _m3 = new Vector3();
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _e = new Vector3(), _f = new Vector3(), _l = new Vector3(), _t = new Vector3();
const _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion(), _r = new Quaternion(), _r2 = new Quaternion();
const _rel = PARTS.map(() => new Quaternion());
