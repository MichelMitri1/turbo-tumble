/**
 * The physical body: sixteen rigid parts on ball joints, driven by muscles.
 *
 *  · Muscles are joint torques (equal and opposite on both sides) that chase the target pose's relative
 *    rotations, limited by strength. They can bend the body but can never hold it up on their own.
 *  · Standing help ("assist") nudges every part towards its place in the target pose. Its sum is then cut
 *    down to what the ground could supply: the net push must correspond to a centre of pressure inside the
 *    feet's outline (linear inverted pendulum), within friction, and vanishes with no foot down. Push the
 *    body's weight past its feet and nothing holds it back; it has to step, or it goes over.
 *  · Joint ranges are enforced on velocities every step, conscious or not.
 *
 * What it does not do: simulate individual muscles, soft tissue, or real reflex timing.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Matrix3, Quaternion, Vector3 } from 'three';
import { ARMS, LEGS, N, P, PARTS, isArm, isLeg, type Body } from './body';
import { charBit, groups, H, type Level } from './level';
import { clamp, clamp01, lerp, qLog, smooth, worldInertia } from './math';
import type { Pose } from './pose';
import { splitHull, type Cut } from './cut';

const G = 9.81;
/** How firmly the assist holds each part of the target pose (hands and head follow loosely). */
const HOLD = PARTS.map((p) => ({ pelvis: 1, abdomen: 0.85, chest: 0.8, head: 0.45, uarm: 0.22, farm: 0.14, hand: 0.1, thigh: 0.75, shin: 0.8, foot: 1 })[p.id.replace(/[LR]$/, '')]!);

const OWNER = new Map<number, { rag: Ragdoll; part: number }>();
export const ownerOf = (handle: number): { rag: Ragdoll; part: number } | undefined => OWNER.get(handle);
/** Own parts collide with each other except neighbours; decided pair by pair here. */
export const HOOKS: RAPIER.PhysicsHooks = {
  filterContactPair(a, b) {
    const x = OWNER.get(a), y = OWNER.get(b);
    if (!x || !y || x.rag !== y.rag) return RAPIER.SolverFlags.COMPUTE_IMPULSE;
    return x.rag.touches(x.part, y.part) ? RAPIER.SolverFlags.COMPUTE_IMPULSE : null;
  },
  filterIntersectionPair: () => true,
};
/** Every part that hangs from a joint, itself included. */
const BELOW = PARTS.map((_, i) => PARTS.map((_, k) => k).filter((k) => { for (let j = k; j >= 0; j = PARTS[j]!.parent) if (j === i) return true; return false; }));
const dist = (a: number, b: number): number => {
  const up = (i: number): number[] => (i < 0 ? [] : [i, ...up(PARTS[i]!.parent)]);
  const A = up(a), B = up(b);
  const c = A.find((x) => B.includes(x))!;
  return A.indexOf(c) + B.indexOf(c);
};
/** Every two parts that do not share a joint keep out of each other. (The wish is cleared of overlaps first, see clear.ts.) */
const PAIR = Array.from({ length: N * N }, (_, k) => (dist(Math.floor(k / N), k % N) >= 2 ? 1 : 0));

export interface Knock {
  part: number;
  /** Speed lost in the contact (m/s). */
  speed: number;
  handle: number;
}

let slot = 0;

export class Ragdoll {
  readonly bodies: RAPIER.RigidBody[] = [];
  readonly colliders: RAPIER.Collider[] = [];
  readonly joints: RAPIER.ImpulseJoint[] = [];
  readonly bit = charBit(slot++);
  readonly mass: number[];
  /** Muscle strength per part, 0…1. */
  readonly strength = new Float32Array(N).fill(1);
  /** What is left in the muscles of someone who has just gone: it drains away over a second or so. */
  tone = 0;
  /** Temporary weakness from a hit, fades by itself. */
  readonly shock = new Float32Array(N);
  /** Extra effort (bracing, pressing). */
  readonly effort = new Float32Array(N).fill(1);
  /** How much the assist lets go of a part that is posed away from the captured motion. */
  readonly loose = new Float32Array(N);
  /** Standing help 0…1, and how much each leg can carry. */
  assist = 1;
  readonly legs: [number, number] = [1, 1];
  /** On the floor on purpose (kneeling, getting up): knees, hands and hips count as support. */
  floor = false;
  upright = true;
  /** Extra room round the feet while moving: a stride carries the weight outside the planted foot on purpose. */
  slack = 0;
  /** 0…1: arrest the body where it is instead of following the speed of the wish (catching a stumble). */
  brake = 0;

  // State read every step.
  readonly q = PARTS.map(() => new Quaternion());
  readonly p = PARTS.map(() => new Vector3());
  readonly v = PARTS.map(() => new Vector3());
  readonly w = PARTS.map(() => new Vector3());
  readonly com = new Vector3();
  readonly comV = new Vector3();
  private I = PARTS.map(() => new Matrix3());
  private inv = PARTS.map(() => new Matrix3());
  private frame = PARTS.map(() => new Quaternion());
  private moment = PARTS.map(() => new Vector3());
  private centre = PARTS.map(() => new Vector3());
  private prev = PARTS.map(() => new Vector3());
  private tw = PARTS.map(() => new Vector3());
  private lastT = PARTS.map(() => new Quaternion());
  private lastP = PARTS.map(() => new Vector3());
  private tv = PARTS.map(() => new Vector3());
  private fresh = true;

  /** Support: outline points on the ground, height of the ground, feet that are down. */
  readonly poly: Vector3[] = [];
  readonly down: [boolean, boolean] = [true, true];
  ground = 0;
  readonly footGround: [number, number] = [0, 0];
  /** How far the weight's projection / the capture point is outside the support (m, negative = inside). */
  over = -0.1;
  reach = -0.1;
  readonly capture = new Vector3();
  /** Contacts this step: part → collider, and the hardest knocks since last taken. */
  readonly touching = new Uint8Array(N);
  private knocks = new Map<number, Knock>();
  kinetic = 0;

  constructor(readonly level: Level, readonly body: Body, pose: Pose) {
    const w = level.world;
    this.mass = PARTS.map((p) => p.mass * body.mass);
    PARTS.forEach((_, i) => {
      const p = pose.p[i]!, q = pose.q[i]!;
      const b = w.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.02).setAngularDamping(0.35).setAdditionalSolverIterations(i === 0 ? 4 : 0).setCcdEnabled(true).setCanSleep(true),
      );
      const cd = RAPIER.ColliderDesc.convexHull(body.hull[i]!)!;
      const c = w.createCollider(this.dress(cd, i, this.mass[i]!), b);
      OWNER.set(c.handle, { rag: this, part: i });
      level.surface.set(c.handle, 'body');
      this.bodies.push(b);
      this.colliders.push(c);
    });
    w.step(level.events, HOOKS); // (mass properties are computed on the first step)
    PARTS.forEach((d, i) => {
      const b = this.bodies[i]!;
      const p = pose.p[i]!, q = pose.q[i]!;
      b.setTranslation(p, true);
      b.setRotation(q, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.weighed(i);
      if (d.parent < 0) return;
      const x = body.hinge[i] ?? body.dir[i]!;
      this.basis[i]!.setFromUnitVectors(_a.set(1, 0, 0), x);
      const j = w.createImpulseJoint(RAPIER.JointData.generic(body.offset[i]!, { x: 0, y: 0, z: 0 }, x, BALL), this.bodies[d.parent]!, b, true);
      j.setContactsEnabled(false);
      this.joints.push(j);
    });
    this.read();
  }

  /** The joint's own axes in the bind frame, and for how many more steps its stops stay in. */
  private basis = PARTS.map(() => new Quaternion());
  private held = new Uint8Array(N);
  /**
   * The end of a joint's range, as a hard stop inside the solver, where it holds against weight and floor as firmly as the
   * joint itself does. `end` is where the part may be turned to, `inner` a little inside that, which tells the way back.
   * `along` the joint's own axis (bend of a hinge, twist of the others) and `across` it: only what has come to its end is
   * held, the rest stays free.
   */
  private stop(i: number, end: Quaternion, inner: Quaternion, along: boolean, across: boolean): void {
    const B = this.basis[i]!, inv = _s3.copy(B).invert(), e = _s4.copy(inv).multiply(end).multiply(B), n = _s5.copy(inv).multiply(inner).multiply(B);
    if (e.w < 0) e.set(-e.x, -e.y, -e.z, -e.w);
    if (e.dot(n) < 0) n.set(-n.x, -n.y, -n.z, -n.w);
    this.held[i] = 12;
    this.bound(i, 3, e.x, along ? e.x - n.x : 0);
    this.bound(i, 4, e.y, across ? e.y - n.y : 0);
    this.bound(i, 5, e.z, across ? e.z - n.z : 0);
  }
  private bound(i: number, axis: number, end: number, out: number): void {
    const a = 2 * Math.asin(clamp(end, -1, 1));
    limits(this.level.world).jointSetLimits(this.joints[i - 1]!.handle, axis, out < -0.004 ? a : -Math.PI, out > 0.004 ? a : Math.PI);
  }
  /** Where the stop stands this step: at the end of the range, or, past that, only so far back that it does not kick. */
  private reachEnd(k: number, now: number, lo: number, hi: number, live: boolean, near: number): void {
    const up = now - hi > lo - now, past = up ? now - hi : lo - now, o = _ends[k]!;
    o.past = past;
    o.at = o.end = o.inner = now;
    o.on = past > -near;
    if (!o.on) return;
    const e = Math.max(0, past - (live ? 3 + 9 * past : this.calm ? 0.25 + 10 * Math.max(0, past - SLOP) : 3 + 40 * Math.max(0, past - 0.03)) * H);
    o.end = up ? hi + e : lo - e;
    o.inner = up ? o.end - 0.06 : o.end + 0.06;
  }
  private release(i: number): void {
    if (this.held[i] === 0 || --this.held[i]! > 0) return;
    for (let k = 3; k < 6; k++) limits(this.level.world).jointSetLimits(this.joints[i - 1]!.handle, k, -Math.PI, Math.PI);
  }

  /** A limp body that has come to rest: its joints are fixed as they lie, and the engine may put it to sleep. */
  settled = false;
  private quiet = 0;
  private pins: RAPIER.ImpulseJoint[] = [];
  private rest(): void {
    let v = 0, w = 0;
    for (let i = 0; i < N; i++) {
      if (this.piece[i] !== 0 && this.p[i]!.y < this.ground - 3) continue; // (blown off the edge of the world)
      v = Math.max(v, this.v[i]!.lengthSq());
      w = Math.max(w, this.w[i]!.lengthSq());
    }
    this.quiet = (v < 0.03 && w < 0.6) || (this.lain > 0.4 && v < 0.12 && w < 20 && this.kinetic < 0.4 + 0.5 * this.lain) ? this.quiet + 1 : 0;
    if (this.quiet < 24) return;
    this.settled = true;
    const w0 = { x: 0, y: 0, z: 0 }, id = { x: 0, y: 0, z: 0, w: 1 };
    for (let i = 1; i < N; i++) {
      if (this.cut[i]) continue;
      const pa = PARTS[i]!.parent, j = this.level.world.createImpulseJoint(RAPIER.JointData.fixed(this.body.offset[i]!, _s3.copy(this.q[pa]!).invert().multiply(this.q[i]!), w0, id), this.bodies[pa]!, this.bodies[i]!, true);
      j.setContactsEnabled(false);
      this.pins.push(j);
    }
  }
  /** Something has moved a body at rest: it is loose again. */
  private wake(): void {
    this.settled = false;
    this.quiet = 0;
    for (const j of this.pins) this.level.world.removeImpulseJoint(j, true);
    this.pins.length = 0;
  }
  /** At rest: has anything moved it? */
  watch(): void {
    if (!this.settled || this.asleep) return;
    for (const [i, b] of this.bodies.entries()) {
      const v = b.linvel();
      if (this.piece[i] !== 0 && this.p[i]!.y < this.ground - 3) continue;
      if (v.x * v.x + v.y * v.y + v.z * v.z > 0.36) return this.wake();
    }
  }

  /** Feet that are mid-stride. */
  readonly stride: [boolean, boolean] = [false, false];
  private slick: [boolean, boolean] = [false, false];
  /** A foot on its way through the air slides over what it brushes instead of catching on it. */
  private skate(): void {
    for (const s of [0, 1] as const) {
      if (this.slick[s] === this.stride[s]) continue;
      this.slick[s] = this.stride[s];
      const c = this.colliders[LEGS[s][2]]!;
      c.setFriction(this.stride[s] ? 0 : PARTS[LEGS[s][2]]!.friction);
      c.setFrictionCombineRule(this.stride[s] ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average);
    }
  }
  touches(a: number, b: number): boolean {
    if (this.piece[a] !== this.piece[b]) return true;
    // (On their feet an upper arm hangs against the side of the trunk; the wish already keeps it outside.)
    if (this.upright && ((ARMS[0][0] === a || ARMS[1][0] === a) ? b === P.abdomen : (ARMS[0][0] === b || ARMS[1][0] === b) && a === P.abdomen)) return false;
    return PAIR[a * N + b] === 1;
  }

  // ───────────── reading the world ─────────────

  read(): void {
    let M = 0;
    this.com.set(0, 0, 0);
    this.comV.set(0, 0, 0);
    this.kinetic = 0;
    for (let i = 0; i < N; i++) {
      const b = this.bodies[i]!, m = this.mass[i]!;
      const r = b.rotation(), t = b.translation(), v = b.linvel(), w = b.angvel();
      const q = this.q[i]!.set(r.x, r.y, r.z, r.w);
      this.p[i]!.set(t.x, t.y, t.z);
      this.v[i]!.set(v.x, v.y, v.z);
      this.w[i]!.set(w.x, w.y, w.z);
      worldInertia(q, this.frame[i]!, this.moment[i]!, this.I[i]!, this.inv[i]!);
      if (this.piece[i] !== 0) continue;
      const c = _a.copy(this.centre[i]!).applyQuaternion(q).add(this.p[i]!);
      this.com.addScaledVector(c, m);
      this.comV.addScaledVector(this.v[i]!, m);
      this.kinetic += 0.5 * m * this.v[i]!.lengthSq() + 0.5 * _b.copy(this.w[i]!).applyMatrix3(this.I[i]!).dot(this.w[i]!);
      M += m;
    }
    this.com.divideScalar(M);
    this.comV.divideScalar(M);
    this.live = M;
  }
  /** Mass of what is still one body. */
  private live = 1;
  /** Velocity of a joint's end of the body (linvel is of the centre of mass). */
  jointVel(i: number, out: Vector3): Vector3 {
    return out.copy(this.centre[i]!).applyQuaternion(this.q[i]!).negate().cross(this.w[i]!).negate().add(this.v[i]!);
  }
  toWorld(i: number, l: Vector3, out: Vector3): Vector3 {
    return out.copy(l).applyQuaternion(this.q[i]!).add(this.p[i]!);
  }
  toLocal(i: number, w: Vector3, out: Vector3): Vector3 {
    return out.copy(w).sub(this.p[i]!).applyQuaternion(_q.copy(this.q[i]!).invert());
  }

  /** Which feet are down, and the outline they (or knees / hands / hips on the floor) make. */
  private support(): void {
    const poly = this.poly;
    poly.length = 0;
    for (const s of [0, 1] as const) {
      const f = LEGS[s][2];
      const g = this.level.ground(this.p[f]!.x, this.p[f]!.y + 0.35, this.p[f]!.z, 1.1);
      this.footGround[s] = g ?? this.ground;
      let low = 9;
      const pts = this.body.sole[s].map((c) => this.toWorld(f, c, new Vector3()));
      for (const c of pts) low = Math.min(low, c.y);
      this.down[s] = this.piece[f] === 0 && g !== null && low - g < 0.045 && this.legs[s] > 0.12;
      if (this.down[s]) for (const c of pts) if (c.y - g! < 0.09) poly.push(c);
    }
    const g0 = this.down[0] ? this.footGround[0] : null, g1 = this.down[1] ? this.footGround[1] : null;
    if (g0 !== null || g1 !== null) this.ground = Math.max(g0 ?? -1e9, g1 ?? -1e9);
    else {
      const g = this.level.ground(this.p[0]!.x, this.p[0]!.y + 0.1, this.p[0]!.z, 1.6);
      if (g !== null) this.ground = g;
    }
    if (this.floor)
      for (let i = 0; i < N; i++) {
        if (this.piece[i] !== 0 || (isLeg(i) && PARTS[i]!.id.startsWith('foot'))) continue;
        const h = this.body.hull[i]!;
        let y = 9, at = 0;
        const r = _q.copy(this.q[i]!);
        for (let k = 0; k < h.length; k += 3) {
          const c = _a.set(h[k]!, h[k + 1]!, h[k + 2]!).applyQuaternion(r);
          if (c.y < y) (y = c.y), (at = k);
        }
        if (y + this.p[i]!.y - this.ground < 0.05) poly.push(this.toWorld(i, _a.set(h[at]!, h[at + 1]!, h[at + 2]!), new Vector3()));
      }
    const w = Math.sqrt(Math.max(0.25, this.com.y - this.ground) / G);
    this.capture.set(this.com.x + this.comV.x * w, this.ground, this.com.z + this.comV.z * w);
    // How far the weight is past the feet. Weight behind a planted foot and moving onto it is a stride, not a fall:
    // what counts is the closest the weight comes to the feet on its way to the capture point.
    this.over = 9;
    for (let k = 0; k <= 4; k++) this.over = Math.min(this.over, outside(poly, this.com.x + this.comV.x * w * k * 0.2, this.com.z + this.comV.z * w * k * 0.2, null));
    this.reach = outside(poly, this.capture.x, this.capture.z, null);
  }

  // ───────────── control ─────────────

  /** One physics step's worth of muscles, joint ranges and standing help. */
  step(target: Pose): void {
    if (this.settled) this.wake();
    this.read();
    this.support();
    for (let i = 0; i < N; i++) {
      // (What has come off is light: without the air's say in it, a blast would send a hand through the roof.)
      if (this.piece[i] !== 0) (this.v[i]!.clampLength(0, 11), this.w[i]!.clampLength(0, 25));
      this.prev[i]!.copy(this.v[i]!);
      this.lies[i] = this.touching[i]! > 0 ? 1 : 0;
      this.touching[i] = 0;
      if (this.shock[i]! > 0) this.shock[i] = Math.max(0, this.shock[i]! - H * 1.6);
      // How fast the target itself is moving, so the body follows without lagging.
      if (this.fresh) {
        this.tw[i]!.set(0, 0, 0);
        this.tv[i]!.set(0, 0, 0);
      } else {
        qLog(_q.copy(target.q[i]!).multiply(_q2.copy(this.lastT[i]!).invert()), _a).divideScalar(H).clampLength(0, 14);
        this.tw[i]!.lerp(_a, 0.35);
        _a.subVectors(target.p[i]!, this.lastP[i]!).divideScalar(H).clampLength(0, 9);
        this.tv[i]!.lerp(_a, 0.35);
      }
      this.lastT[i]!.copy(target.q[i]!);
      this.lastP[i]!.copy(target.p[i]!);
    }
    this.fresh = false;
    this.skate();
    this.weigh();
    if (this.assist > 0.005) this.hold(target);
    for (let i = 1; i < N; i++) this.muscle(i, target);
    for (let i = N - 1; i > 0; i--) this.muscle(i, target);
    for (let i = 1; i < N; i++) this.range(i, target);
    // The spine once more: a back that folds past its end is what makes a body look like cloth.
    for (let i = P.chest; i > 0; i--) this.range(i, target);
    this.flush();
    this.lain = this.limp ? this.lain + H : 0;
    this.calm = this.lain > 1;
    if (this.limp) this.rest();
    else this.quiet = 0;
  }
  /** Nobody home, and on the floor; and for how long (s). */
  limp = false;
  private lain = 0;
  /** Lying still by now: out of range or not, nothing is to stir it. A body thrown, falling or pulled about is held firmly. */
  private calm = false;
  /** Parts that touched something in the step before. */
  private lies = new Uint8Array(N);
  /** The target jumped (teleport, new clip): don't read a velocity out of it. */
  resync(): void {
    this.fresh = true;
  }

  // ───────────── the body as a chain ─────────────
  //
  // A joint does not turn two parts, it turns everything on one side of it against everything on the other. Each muscle
  // impulse is therefore worked out for the two halves of the body it really moves (joined at that point, every other joint
  // held) and given to all of their parts at once. Momentum stays inside the body to the last digit.

  /** 1 = the joint above this part is gone. */
  readonly cut = new Uint8Array(N);
  /** Topmost part of the piece each part belongs to. */
  readonly piece = new Uint8Array(N);
  private half: Half[] = PARTS.map(() => newHalf());
  private whole: Half[] = PARTS.map(() => newHalf());
  private at = PARTS.map(() => new Vector3());

  private weigh(): void {
    for (let i = 0; i < N; i++) {
      this.at[i]!.copy(this.centre[i]!).applyQuaternion(this.q[i]!).add(this.p[i]!);
      const h = this.half[i]!, e = this.I[i]!.elements;
      h.m = this.mass[i]!;
      h.x = this.at[i]!.x; h.y = this.at[i]!.y; h.z = this.at[i]!.z;
      h.I[0] = e[0]!; h.I[1] = e[3]!; h.I[2] = e[6]!; h.I[3] = e[4]!; h.I[4] = e[7]!; h.I[5] = e[8]!;
    }
    for (let i = N - 1; i > 0; i--) if (!this.cut[i]) join(this.half[PARTS[i]!.parent]!, this.half[i]!);
    for (let i = 0; i < N; i++) if (this.piece[i] === i) copyHalf(this.whole[i]!, this.half[i]!);
  }
  /**
   * Change of relative spin (this side minus the other) wanted at a joint → the impulse that does it, at most `max`,
   * handed to every part. With an axis only the spin about it is asked for.
   *
   * `idle`: nobody is working this joint (a limp body, the end of a joint's range). It may take energy out of the body and
   * never put any in: the halves are only turned as far as that slows them, and the two parts at the joint take up the rest.
   */
  private drive(i: number, want: Vector3, max: number, axis: Vector3 | null = null, idle = false): void {
    const root = this.piece[i]!, S = this.half[i]!, R = _rest;
    less(R, this.whole[root]!, S);
    const p = this.p[i]!;
    const rx = p.x - S.x, ry = p.y - S.y, rz = p.z - S.z, qx = p.x - R.x, qy = p.y - R.y, qz = p.z - R.z;
    const a = symInv(S.I, _A), b = symInv(R.I, _B);
    // U = [r]a + [q]b,  A = (1/ms + 1/mr) − [r]a[r] − [q]b[q]
    const U = _U;
    U[0] = ry * a[2]! - rz * a[1]! + qy * b[2]! - qz * b[1]!; U[1] = ry * a[4]! - rz * a[3]! + qy * b[4]! - qz * b[3]!; U[2] = ry * a[5]! - rz * a[4]! + qy * b[5]! - qz * b[4]!;
    U[3] = rz * a[0]! - rx * a[2]! + qz * b[0]! - qx * b[2]!; U[4] = rz * a[1]! - rx * a[4]! + qz * b[1]! - qx * b[4]!; U[5] = rz * a[2]! - rx * a[5]! + qz * b[2]! - qx * b[5]!;
    U[6] = rx * a[1]! - ry * a[0]! + qx * b[1]! - qy * b[0]!; U[7] = rx * a[3]! - ry * a[1]! + qx * b[3]! - qy * b[1]!; U[8] = rx * a[4]! - ry * a[2]! + qx * b[4]! - qy * b[2]!;
    const k = 1 / S.m + 1 / R.m, M = _M;
    M[0] = k; M[1] = 0; M[2] = 0; M[3] = k; M[4] = 0; M[5] = k;
    swingTerm(M, a, rx, ry, rz);
    swingTerm(M, b, qx, qy, qz);
    const Mi = symInv(M, _Mi);
    // Spin per impulse: (a + b) − Uᵀ A⁻¹ U
    const V = _V;
    for (let c = 0; c < 3; c++) {
      const u0 = U[c]!, u1 = U[3 + c]!, u2 = U[6 + c]!;
      V[c] = Mi[0]! * u0 + Mi[1]! * u1 + Mi[2]! * u2;
      V[3 + c] = Mi[1]! * u0 + Mi[3]! * u1 + Mi[4]! * u2;
      V[6 + c] = Mi[2]! * u0 + Mi[4]! * u1 + Mi[5]! * u2;
    }
    const dot = (r: number, c: number): number => U[r]! * V[c]! + U[3 + r]! * V[3 + c]! + U[6 + r]! * V[6 + c]!;
    const K = _Ks;
    K[0] = a[0]! + b[0]! - dot(0, 0); K[1] = a[1]! + b[1]! - dot(0, 1); K[2] = a[2]! + b[2]! - dot(0, 2); K[3] = a[3]! + b[3]! - dot(1, 1); K[4] = a[4]! + b[4]! - dot(1, 2); K[5] = a[5]! + b[5]! - dot(2, 2);
    let jx: number, jy: number, jz: number;
    if (axis) {
      const e = axis.x * (K[0]! * axis.x + 2 * K[1]! * axis.y + 2 * K[2]! * axis.z) + axis.y * (K[3]! * axis.y + 2 * K[4]! * axis.z) + K[5]! * axis.z * axis.z;
      const w = want.dot(axis) / Math.max(1e-6, e);
      jx = axis.x * w; jy = axis.y * w; jz = axis.z * w;
    } else {
      const Ki = symInv(K, _Kj);
      jx = Ki[0]! * want.x + Ki[1]! * want.y + Ki[2]! * want.z;
      jy = Ki[1]! * want.x + Ki[3]! * want.y + Ki[4]! * want.z;
      jz = Ki[2]! * want.x + Ki[4]! * want.y + Ki[5]! * want.z;
    }
    const l = Math.hypot(jx, jy, jz);
    if (!(l > 1e-9)) return;
    let part = l > max ? max / l : 1;
    if (idle) {
      const u = this.drift(i, true, root, S, a, _s1), o = this.drift(i, false, root, R, b, _s2);
      const gx = V[0]! * jx + V[1]! * jy + V[2]! * jz, gy = V[3]! * jx + V[4]! * jy + V[5]! * jz, gz = V[6]! * jx + V[7]! * jy + V[8]! * jz;
      const work = jx * (u.wx - o.wx) + jy * (u.wy - o.wy) + jz * (u.wz - o.wz)
        + gx * (u.vx + u.wy * rz - u.wz * ry - o.vx - o.wy * qz + o.wz * qy) + gy * (u.vy + u.wz * rx - u.wx * rz - o.vy - o.wz * qx + o.wx * qz) + gz * (u.vz + u.wx * ry - u.wy * rx - o.vz - o.wx * qy + o.wy * qx);
      const cost = jx * (K[0]! * jx + K[1]! * jy + K[2]! * jz) + jy * (K[1]! * jx + K[3]! * jy + K[4]! * jz) + jz * (K[2]! * jx + K[4]! * jy + K[5]! * jz);
      const full = part;
      part = Math.min(part, clamp01(-work / Math.max(1e-9, cost)));
      if (full - part > 0.02) this.pair(i, want, axis, full - part);
      if (part < 0.01) return;
    }
    jx *= part; jy *= part; jz *= part;
    // What the joint itself passes on.
    const fx = V[0]! * jx + V[1]! * jy + V[2]! * jz, fy = V[3]! * jx + V[4]! * jy + V[5]! * jz, fz = V[6]! * jx + V[7]! * jy + V[8]! * jz;
    this.spin(i, true, root, S, a, jx + ry * fz - rz * fy, jy + rz * fx - rx * fz, jz + rx * fy - ry * fx, fx, fy, fz);
    this.spin(i, false, root, R, b, -(jx + qy * fz - qz * fy), -(jy + qz * fx - qx * fz), -(jz + qx * fy - qy * fx), -fx, -fy, -fz);
  }
  private spin(i: number, below: boolean, root: number, h: Half, inv: Float64Array, lx: number, ly: number, lz: number, fx: number, fy: number, fz: number): void {
    const wx = inv[0]! * lx + inv[1]! * ly + inv[2]! * lz, wy = inv[1]! * lx + inv[3]! * ly + inv[4]! * lz, wz = inv[2]! * lx + inv[4]! * ly + inv[5]! * lz;
    const vx = fx / h.m, vy = fy / h.m, vz = fz / h.m;
    for (let k = 0; k < N; k++) {
      if (this.piece[k] !== root || (UNDER[i * N + k] === 1) !== below) continue;
      const c = this.at[k]!, x = c.x - h.x, y = c.y - h.y, z = c.z - h.z, v = this.v[k]!, w = this.w[k]!;
      w.x += wx; w.y += wy; w.z += wz;
      v.x += vx + wy * z - wz * y; v.y += vy + wz * x - wx * z; v.z += vz + wx * y - wy * x;
    }
  }
  /** How one half moves as a lump: speed of its centre and mean spin. */
  private drift(i: number, below: boolean, root: number, h: Half, inv: Float64Array, o: Drift): Drift {
    let px = 0, py = 0, pz = 0, lx = 0, ly = 0, lz = 0;
    for (let k = 0; k < N; k++) {
      if (this.piece[k] !== root || (UNDER[i * N + k] === 1) !== below) continue;
      const c = this.at[k]!, m = this.mass[k]!, v = this.v[k]!, w = this.w[k]!, e = this.I[k]!.elements, x = c.x - h.x, y = c.y - h.y, z = c.z - h.z;
      px += m * v.x; py += m * v.y; pz += m * v.z;
      lx += e[0]! * w.x + e[3]! * w.y + e[6]! * w.z + m * (y * v.z - z * v.y);
      ly += e[1]! * w.x + e[4]! * w.y + e[7]! * w.z + m * (z * v.x - x * v.z);
      lz += e[2]! * w.x + e[5]! * w.y + e[8]! * w.z + m * (x * v.y - y * v.x);
    }
    o.vx = px / h.m; o.vy = py / h.m; o.vz = pz / h.m;
    o.wx = inv[0]! * lx + inv[1]! * ly + inv[2]! * lz; o.wy = inv[1]! * lx + inv[3]! * ly + inv[4]! * lz; o.wz = inv[2]! * lx + inv[4]! * ly + inv[5]! * lz;
    return o;
  }
  /** The same change of spin, taken by the two parts at the joint alone. */
  private pair(i: number, want: Vector3, axis: Vector3 | null, share: number): void {
    const pa = PARTS[i]!.parent, a = this.inv[i]!, b = this.inv[pa]!;
    if (axis) {
      const e = _p1.copy(axis).applyMatrix3(a).dot(axis) + _p2.copy(axis).applyMatrix3(b).dot(axis);
      _p3.copy(axis).multiplyScalar((want.dot(axis) * share) / Math.max(1e-6, e));
    } else {
      const x = a.elements, y = b.elements;
      _K2[0] = x[0]! + y[0]!; _K2[1] = x[3]! + y[3]!; _K2[2] = x[6]! + y[6]!; _K2[3] = x[4]! + y[4]!; _K2[4] = x[7]! + y[7]!; _K2[5] = x[8]! + y[8]!;
      const k = symInv(_K2, _K3), X = want.x * share, Y = want.y * share, Z = want.z * share;
      _p3.set(k[0]! * X + k[1]! * Y + k[2]! * Z, k[1]! * X + k[3]! * Y + k[4]! * Z, k[2]! * X + k[4]! * Y + k[5]! * Z);
    }
    this.w[i]!.add(_p1.copy(_p3).applyMatrix3(a));
    this.w[pa]!.sub(_p2.copy(_p3).applyMatrix3(b));
  }
  /** Hand the worked-out velocities to the physics engine. */
  private flush(): void {
    for (let i = 0; i < N; i++) (this.bodies[i]!.setLinvel(this.v[i]!, true), this.bodies[i]!.setAngvel(this.w[i]!, true));
  }

  private muscle(i: number, T: Pose): void {
    const d = PARTS[i]!, pa = d.parent;
    if (this.cut[i]) return;
    const s = this.piece[i] === 0 ? this.strength[i]! * (1 - 0.92 * clamp01(this.shock[i]!)) : 0;
    const rel = _a.subVectors(this.w[i]!, this.w[pa]!);
    // Flesh and tendon resist being bent whether or not anyone is home: a slack body is heavy, not rope.
    const want = _j.copy(rel).multiplyScalar(-(0.05 + 0.05 * (1 - s)));
    const tone = Math.max(s, this.piece[i] === 0 ? this.tone * (isLeg(i) ? 0.9 : isArm(i) ? 0.5 : 1) : 0);
    // …and a slack joint does not creep: what little moves it is taken up by the tissue round it.
    if (tone < 0.06) want.copy(rel).multiplyScalar(-Math.min(0.9, 0.1 + 0.25 / (rel.length() + 1e-4)));
    if (tone > 0.01) {
      const goal = _q.copy(T.q[pa]!).invert().multiply(T.q[i]!);
      const err = qLog(_q2.copy(this.q[pa]!).multiply(goal).multiply(_q3.copy(this.q[i]!).invert()), _b);
      const kp = (d.id === 'head' ? 16 : 30) * Math.sqrt(this.effort[i]!);
      const ff = _c.subVectors(this.tw[i]!, this.tw[pa]!);
      err.multiplyScalar(kp);
      // (What is left in them once nobody is home holds a joint and eases it straight; it does not kick.)
      if (s < 0.12) err.clampLength(0, LAX);
      else err.add(ff);
      want.addScaledVector(err.sub(rel), 0.85 * Math.min(1, tone * 1.15));
    }
    this.drive(i, want, d.torque * H * (tone > 0.03 ? 0.06 + tone : 0.02) * this.effort[i]!, null, tone < 0.06);
  }

  /** Where a joint is within its range: twist about the bone, and swing out of the cone or bend and side play of a hinge. */
  /** Which way round a joint was last wrung: at half a turn both ways look alike. */
  private wrung = new Int8Array(N);
  private gauge(i: number, rel: Quaternion, o: { twist: number; swing: number; side: number }): Vector3 {
    const B = this.body, bone = B.dir[i]!;
    const m = _s1q.copy(B.mid[i]!).invert().multiply(rel);
    if (m.w < 0) m.set(-m.x, -m.y, -m.z, -m.w);
    const t = 2 * Math.atan2(m.x * bone.x + m.y * bone.y + m.z * bone.z, m.w);
    o.twist = t > Math.PI ? t - 2 * Math.PI : t < -Math.PI ? t + 2 * Math.PI : t;
    const dir = _b.copy(bone).applyQuaternion(rel), h = B.hinge[i];
    if (h) {
      o.side = dir.dot(h) - bone.dot(h);
      o.swing = Math.atan2(_a.crossVectors(bone, dir).dot(h), bone.dot(dir));
    } else {
      o.side = 0;
      o.swing = Math.acos(clamp(dir.dot(B.cone[i]!), -1, 1));
    }
    return dir;
  }
  /**
   * Keep a joint inside its range by cancelling (and gently reversing) motion past the end. What the captured
   * motion does is possible by definition: muscles that are awake may follow it past the nominal end.
   */
  private range(i: number, T: Pose): void {
    if (this.cut[i]) return;
    const d = PARTS[i]!, r = d.range, pa = d.parent, B = this.body, bone = B.dir[i]!;
    const qp = this.q[pa]!;
    const live = this.piece[i] === 0 && this.strength[i]! > 0.2;
    if (live) this.gauge(i, _q.copy(T.q[pa]!).invert().multiply(T.q[i]!), _gt);
    const rel = _r1.copy(qp).invert().multiply(this.q[i]!), dir = _r2.copy(this.gauge(i, rel, _g)), h = B.hinge[i], near = live ? 0 : 0.03;
    const push = (axis: Vector3, err: number): void => {
      if (err <= 0) return;
      const w = _c.subVectors(this.w[i]!, this.w[pa]!).dot(axis);
      const want = i <= P.chest ? Math.min(2.5, err * 15) : live ? Math.min(3, err * 20) : clamp((err - SLOP) * 8, 0, 1);
      if (w < want) this.drive(i, _d.copy(axis).multiplyScalar((want - w) * 0.9), 60, axis, true);
    };
    const [swing, side, twist] = _ends, firm = !live && !this.calm;
    const turn = Math.max(r.twist, live ? Math.abs(_gt.twist) + 0.04 : 0);
    if (Math.abs(_g.twist) > 2.6 && this.wrung[i]! * _g.twist < 0) _g.twist += this.wrung[i]! * 2 * Math.PI;
    this.wrung[i] = Math.abs(_g.twist) > turn ? Math.sign(_g.twist) : 0;
    this.reachEnd(2, _g.twist, -turn, turn, live, near);
    if (h) {
      // Flexion in the hinge plane, and hardly any sideways.
      const lo = Math.min(-B.flex0[i]! - 0.05, live ? _gt.swing - 0.04 : 9), hi = Math.max(r.hinge! - B.flex0[i]!, live ? _gt.swing + 0.04 : -9), lim = Math.max(0.03, live ? Math.abs(_gt.side) + 0.03 : 0);
      // (Bent past straight behind: that is too far bent, not bent the wrong way.)
      if (_g.swing < lo && _g.swing + 2 * Math.PI - hi < lo - _g.swing) _g.swing += 2 * Math.PI;
      this.reachEnd(0, _g.swing, lo, hi, live, near);
      this.reachEnd(1, _g.side, -lim, lim, live, Math.min(near, 0.005));
      push(_e2.copy(h).applyQuaternion(qp).multiplyScalar(_g.swing > hi ? -1 : 1), swing.past);
      push(_e2.crossVectors(dir, h).normalize().applyQuaternion(qp).multiplyScalar(-Math.sign(_g.side)), side.past);
    } else {
      side.on = false;
      side.past = -1;
      side.at = side.end = 0;
      const lim = Math.max(r.cone, live ? _gt.swing + 0.04 : 0);
      this.reachEnd(0, _g.swing, -9, lim, live, near);
      if (swing.past > 0) push(_e2.crossVectors(dir, B.cone[i]!).normalize().applyQuaternion(qp), swing.past);
    }
    push(_e2.copy(bone).applyQuaternion(this.q[i]!).multiplyScalar(-Math.sign(_g.twist)), twist.past);
    if (!swing.on && !side.on && !twist.on) return this.release(i);
    const end = this.turned(i, dir, 'end', _r3);
    if (Math.max(Math.abs(swing.at - swing.end), Math.abs(side.at - side.end), Math.abs(twist.at - twist.end)) > (firm ? 0.005 : FAR) && Math.max(swing.past, side.past, twist.past) > (firm ? 0.04 : 0.2))
      this.restore(i, _r4.copy(qp).multiply(end).multiply(_s3.copy(rel).invert()).multiply(_s4.copy(qp).invert()));
    // (With nobody using the joint there is nothing to keep free: hold it whole.)
    this.stop(i, end, this.turned(i, dir, 'inner', _r5), !live || (h ? swing.on : twist.on), !live || (h ? side.on || twist.on : swing.on));
  }
  /** The part's rotation against its parent with bend, sideways and twist as in `_ends`. */
  private turned(i: number, dir: Vector3, k: 'end' | 'inner', out: Quaternion): Quaternion {
    const B = this.body, bone = B.dir[i]!, h = B.hinge[i], M = B.mid[i]!, [swing, side, twist] = _ends, d = _a;
    if (h) d.copy(bone).applyQuaternion(_r4.setFromAxisAngle(h, swing[k])).multiplyScalar(Math.sqrt(Math.max(0, 1 - side[k] * side[k]))).addScaledVector(h, side[k]).normalize();
    else {
      d.copy(dir);
      const ax = _b.crossVectors(dir, B.cone[i]!);
      if (swing.on && ax.lengthSq() > 1e-8) d.applyQuaternion(_r4.setFromAxisAngle(ax.normalize(), swing.at - swing[k]));
    }
    d.applyQuaternion(_r4.copy(M).invert());
    return out.setFromUnitVectors(bone, d).premultiply(M).multiply(_r4.setFromAxisAngle(bone, twist[k]));
  }

  /** Wrung far out of its range by a blow no joint could stop: everything from here on is turned back a little, as one piece. */
  private restore(i: number, dq: Quaternion): void {
    const o = this.p[i]!;
    // (A leg on the floor is only eased round if turning it at once would push it in. Arms are light enough to be lifted out.)
    const w = 2 * Math.acos(Math.min(1, Math.abs(dq.w)));
    if (isLeg(i) && w > EASE && this.sinks(i, dq)) {
      // …and the limb above rolls about its own length to meet it, as a thigh does when the foot is stuck.
      const pa = PARTS[i]!.parent, up = _p1.subVectors(o, this.p[pa]!).normalize(), roll = 2 * Math.atan2(_p2.set(dq.x, dq.y, dq.z).dot(up), dq.w) * (1 - EASE / w);
      if (pa > P.head) this.bodies[pa]!.setRotation(this.q[pa]!.premultiply(_s5.setFromAxisAngle(up, -(roll > Math.PI ? roll - 2 * Math.PI : roll < -Math.PI ? roll + 2 * Math.PI : roll))).normalize(), true);
      dq.slerp(_s5.identity(), 1 - EASE / w);
    }
    for (let k = i; k < N; k++) {
      if (UNDER[i * N + k] !== 1 || this.piece[k] !== this.piece[i]) continue;
      const b = this.bodies[k]!;
      b.setRotation(this.q[k]!.premultiply(dq).normalize(), true);
      if (k !== i) b.setTranslation(this.p[k]!.sub(o).applyQuaternion(dq).add(o), true);
    }
  }

  /** Would turning everything from joint i on by dq push any of it into the floor? */
  private sinks(i: number, dq: Quaternion): boolean {
    const o = this.p[i]!;
    for (let k = i; k < N; k++) {
      if (UNDER[i * N + k] !== 1 || this.lies[k] !== 1 || this.piece[k] !== this.piece[i]) continue;
      const h = this.body.hull[k]!, q = this.q[k]!, p = this.p[k]!;
      let now = 9, then = 9;
      for (let n = 0; n < h.length; n += 3) {
        _p1.set(h[n]!, h[n + 1]!, h[n + 2]!).applyQuaternion(q).add(p);
        now = Math.min(now, _p1.y);
        then = Math.min(then, _p1.sub(o).applyQuaternion(dq).y + o.y);
      }
      // (A few millimetres into the floor are the solver's to put right. Lying on something else, how high that is is not known.)
      if (then < Math.min(now - 0.0015, Math.abs(now - this.ground) < 0.06 ? this.ground - DIP : 9)) return true;
    }
    return false;
  }

  /** Standing help, limited to what the ground under the feet could really do. */
  private hold(T: Pose): void {
    const n = this.poly.length;
    const M = this.live;
    // Weight past the feet: the help gives way over a hand's breadth, and the body topples.
    // Between two strides nothing is underfoot for a moment: posture is kept, without any net push. A real drop gets none.
    this.air = n ? 0 : this.air + H;
    const grip = n ? 1 - smooth(0.05, 0.24, this.over - this.slack) : 1 - smooth(0.16, 0.4, this.air);
    const legs = !n || this.floor ? 1 : clamp01((this.down[0] ? this.legs[0] : 0) + (this.down[1] ? this.legs[1] : 0));
    const k = this.assist * grip * smooth(0, 0.7, legs);
    let sx = 0, sy = 0, sz = 0;
    for (let i = 0; i < N; i++) {
      if (this.piece[i] !== 0) {
        this.jl[i]!.set(0, 0, 0);
        continue;
      }
      const w = k * HOLD[i]! * clamp01(0.15 + this.strength[i]!) * (1 - 0.6 * clamp01(this.shock[i]!));
      const J = this.jl[i]!;
      const m = this.mass[i]!;
      const wl = w * (1 - clamp01(this.loose[i]!));
      const jv = this.jointVel(i, _b);
      const e = _a.subVectors(T.p[i]!, this.p[i]!).clampLength(0, 0.3).multiplyScalar(11).addScaledVector(this.tv[i]!, 1 - this.brake * (isLeg(i) ? 0 : 1)).sub(jv);
      J.copy(e).multiplyScalar(m * 0.24 * wl);
      const cap = m * (isLeg(i) ? 42 : 16) * H * wl, h = Math.hypot(J.x, J.z);
      if (h > cap) (J.x *= cap / h), (J.z *= cap / h);
      J.y = clamp(J.y, -m * 16 * H * wl, m * 26 * H * wl) + m * G * H * w;
      sx += J.x;
      sy += J.y;
      sz += J.z;
    }
    // Net push → centre of pressure it would need → nearest one the feet can offer.
    let ax = sx / (M * H), az = sz / (M * H);
    if (!n) {
      // Nothing underfoot: posture only, no net force.
      ax = az = 0;
      sy = 0;
    } else {
      const c = Math.max(0.3, this.com.y - this.ground) / Math.max(4, sy / (M * H));
      const px = this.com.x - c * ax, pz = this.com.z - c * az;
      const o = outside(this.poly, px, pz, _v2), room = 0.02 + this.slack;
      if (o > room) {
        ax = (this.com.x - lerp(_v2.x, px, room / o)) / c;
        az = (this.com.z - lerp(_v2.z, pz, room / o)) / c;
      }
      const f = Math.hypot(ax, az), mu = 0.8 * G;
      if (f > mu) (ax *= mu / f), (az *= mu / f);
    }
    const dx = ax - sx / (M * H), dz = az - sz / (M * H), dy = n ? 0 : -this.jl.reduce((s, j) => s + j.y, 0) / (M * H);
    for (let i = 0; i < N; i++) {
      if (this.piece[i] !== 0) continue;
      const J = this.jl[i]!, m = this.mass[i]! * H;
      J.x += m * dx;
      J.y += m * dy;
      J.z += m * dz;
      this.v[i]!.addScaledVector(J, 1 / this.mass[i]!);
      const w = k * HOLD[i]! * clamp01(0.1 + this.strength[i]!) * (1 - clamp01(this.shock[i]!)) * (n ? 1 : 0.6);
      if (w < 0.01) continue;
      const err = qLog(_q.copy(T.q[i]!).multiply(_q2.copy(this.q[i]!).invert()), _a).multiplyScalar(20).add(this.tw[i]!).sub(this.w[i]!);
      const t = err.applyMatrix3(this.I[i]!).multiplyScalar(0.6 * w);
      const cap = 130 * H * w, l = t.length();
      this.w[i]!.add((l > cap ? t.multiplyScalar(cap / l) : t).applyMatrix3(this.inv[i]!));
    }
  }
  /** Seconds since anything of this body bore on the ground. */
  air = 0;
  private jl = PARTS.map(() => new Vector3());

  // ───────────── contacts ─────────────

  /** Report a contact (from the physics events) on one of this body's colliders. */
  touch(handle: number, other: number): void {
    const o = OWNER.get(handle);
    if (!o || o.rag !== this) return;
    this.touching[o.part] = 1;
    const k = this.knocks.get(o.part);
    if (!k) this.knocks.set(o.part, { part: o.part, speed: 0, handle: other });
    else if (k.speed < 0.5) k.handle = other;
  }
  /** After the step: how hard did touching parts stop? */
  settle(): void {
    for (const [i, k] of this.knocks) {
      if (!this.touching[i]) continue;
      const v = this.bodies[i]!.linvel(), u = this.prev[i]!;
      const s = Math.hypot(v.x - u.x, v.y + G * H - u.y, v.z - u.z);
      if (s > k.speed) k.speed = s;
    }
  }
  takeKnocks(min = 0.7): Knock[] {
    const out: Knock[] = [];
    for (const k of this.knocks.values()) if (k.speed >= min) out.push(k);
    this.knocks.clear();
    return out;
  }

  /** Part the body at a joint, and give both sides the shape and weight they have left. */
  part(c: Cut): void {
    if (this.settled) this.wake();
    const { stays, goes, share } = splitHull(this.body, c), m = this.mass[c.part]!;
    if (c.falls >= 0) {
      this.cut[c.falls] = 1;
      this.level.world.removeImpulseJoint(this.joints[c.falls - 1]!, true);
      for (let k = 0; k < N; k++) this.piece[k] = k === 0 || this.cut[k] ? k : this.piece[PARTS[k]!.parent]!;
      if (c.falls === c.part) {
        this.reshape(c.holds, stays, this.mass[c.holds]! + m * share);
        this.reshape(c.part, goes!, m * (1 - share));
      } else {
        this.reshape(c.part, stays, m * share);
        this.reshape(c.falls, goes!, this.mass[c.falls]! + m * (1 - share));
      }
    } else this.reshape(c.part, stays, m * Math.min(0.45, share));
  }
  private reshape(i: number, hull: Float32Array, mass: number): void {
    const w = this.level.world, b = this.bodies[i]!, old = this.colliders[i]!;
    const cd = RAPIER.ColliderDesc.convexHull(hull);
    if (!cd) return;
    OWNER.delete(old.handle);
    this.level.surface.delete(old.handle);
    w.removeCollider(old, true);
    this.mass[i] = mass;
    const c = w.createCollider(this.dress(cd, i, mass), b);
    OWNER.set(c.handle, { rag: this, part: i });
    this.level.surface.set(c.handle, 'body');
    this.colliders[i] = c;
    this.slick[0] = this.slick[1] = false;
    b.recomputeMassPropertiesFromColliders();
    this.weighed(i);
  }
  private dress(cd: RAPIER.ColliderDesc, i: number, mass: number): RAPIER.ColliderDesc {
    return cd.setMass(mass).setFriction(PARTS[i]!.friction).setRestitution(0).setCollisionGroups(groups(this.bit, 0xffff)).setActiveHooks(RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(mass * 12).setContactSkin(0.003);
  }
  private weighed(i: number): void {
    const b = this.bodies[i]!, f = b.principalInertiaLocalFrame(), m = b.principalInertia(), c = b.localCom();
    this.frame[i]!.set(f.x, f.y, f.z, f.w);
    this.moment[i]!.set(m.x, m.y, m.z);
    this.centre[i]!.set(c.x, c.y, c.z);
  }

  /** Push a part at a point (N·s). */
  push(i: number, j: Vector3, at: Vector3): void {
    this.bodies[i]!.applyImpulseAtPoint(j, at, true);
  }
  /** A blow on a body that is one piece of muscle and bone: it shifts the part, and twists it no faster than `spin` (rad/s). */
  strike(i: number, j: Vector3, at: Vector3 | null, spin: number): void {
    const b = this.bodies[i]!;
    b.applyImpulse(j, true);
    if (!at) return;
    const c = _p1.copy(this.centre[i]!).applyQuaternion(this.q[i]!).add(this.p[i]!), w = _p2.subVectors(at, c).cross(j).applyMatrix3(this.inv[i]!).clampLength(0, spin), u = b.angvel();
    b.setAngvel({ x: u.x + w.x, y: u.y + w.y, z: u.z + w.z }, true);
  }
  get asleep(): boolean {
    return this.bodies[0]!.isSleeping();
  }
  dispose(): void {
    for (const c of this.colliders) (OWNER.delete(c.handle), this.level.surface.delete(c.handle));
    for (const b of this.bodies) this.level.world.removeRigidBody(b);
  }
}

/**
 * Signed distance from (x, z) to the convex outline of some ground points: positive outside. Writes the
 * nearest point of the outline to `near` when outside.
 */
export function outside(pts: readonly Vector3[], x: number, z: number, near: Vector3 | null): number {
  if (!pts.length) return 9;
  const s = [...pts].sort((a, b) => a.x - b.x || a.z - b.z);
  const half = (l: Vector3[]): Vector3[] => {
    const o: Vector3[] = [];
    for (const p of l) {
      while (o.length > 1 && (o[o.length - 1]!.x - o[o.length - 2]!.x) * (p.z - o[o.length - 2]!.z) - (o[o.length - 1]!.z - o[o.length - 2]!.z) * (p.x - o[o.length - 2]!.x) <= 0) o.pop();
      o.push(p);
    }
    return o;
  };
  const lo = half(s), up = half(s.reverse());
  const h = [...lo.slice(0, -1), ...up.slice(0, -1)];
  if (h.length < 2) {
    near?.copy(pts[0]!);
    return Math.hypot(x - pts[0]!.x, z - pts[0]!.z);
  }
  let best = 1e9, inside = h.length > 2;
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!, b = h[(i + 1) % h.length]!;
    const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
    const t = l2 < 1e-10 ? 0 : clamp01(((x - a.x) * ex + (z - a.z) * ez) / l2);
    const qx = a.x + ex * t, qz = a.z + ez * t, d = Math.hypot(x - qx, z - qz);
    if (ex * (z - a.z) - ez * (x - a.x) < 0) inside = false;
    if (d < best) {
      best = d;
      near?.set(qx, a.y, qz);
    }
  }
  return inside ? -best : best;
}

/** One side of a joint taken as a single lump: mass, centre, inertia about the centre (xx xy xz yy yz zz). */
interface Half {
  m: number;
  x: number;
  y: number;
  z: number;
  I: Float64Array;
}
const newHalf = (): Half => ({ m: 1, x: 0, y: 0, z: 0, I: new Float64Array(6) });
function copyHalf(o: Half, h: Half): void {
  o.m = h.m; o.x = h.x; o.y = h.y; o.z = h.z;
  o.I.set(h.I);
}
const shift = (I: Float64Array, m: number, x: number, y: number, z: number): void => {
  I[0]! += m * (y * y + z * z); I[1]! -= m * x * y; I[2]! -= m * x * z; I[3]! += m * (x * x + z * z); I[4]! -= m * y * z; I[5]! += m * (x * x + y * y);
};
/** a := a and b together. */
function join(a: Half, b: Half): void {
  const m = a.m + b.m, x = a.x - b.x, y = a.y - b.y, z = a.z - b.z;
  for (let k = 0; k < 6; k++) a.I[k]! += b.I[k]!;
  shift(a.I, (a.m * b.m) / m, x, y, z);
  a.x = (a.x * a.m + b.x * b.m) / m; a.y = (a.y * a.m + b.y * b.m) / m; a.z = (a.z * a.m + b.z * b.m) / m;
  a.m = m;
}
/** out := all without s. */
function less(out: Half, all: Half, s: Half): void {
  const m = Math.max(1e-3, all.m - s.m);
  out.m = m;
  out.x = (all.x * all.m - s.x * s.m) / m; out.y = (all.y * all.m - s.y * s.m) / m; out.z = (all.z * all.m - s.z * s.m) / m;
  for (let k = 0; k < 6; k++) out.I[k] = all.I[k]! - s.I[k]!;
  shift(out.I, -(m * s.m) / all.m, out.x - s.x, out.y - s.y, out.z - s.z);
}
function symInv(m: Float64Array, o: Float64Array): Float64Array {
  const [a, b, c, d, e, f] = m as unknown as [number, number, number, number, number, number];
  const A = d * f - e * e, B = c * e - b * f, C = b * e - c * d, k = 1 / (a * A + b * B + c * C);
  o[0] = A * k; o[1] = B * k; o[2] = C * k; o[3] = (a * f - c * c) * k; o[4] = (b * c - a * e) * k; o[5] = (a * d - b * b) * k;
  return o;
}
/** M −= [r] a [r] */
function swingTerm(M: Float64Array, a: Float64Array, x: number, y: number, z: number): void {
  // Rows of [r]a, then times −[r].
  const p0 = y * a[2]! - z * a[1]!, p1 = y * a[4]! - z * a[3]!, p2 = y * a[5]! - z * a[4]!;
  const q0 = z * a[0]! - x * a[2]!, q1 = z * a[1]! - x * a[4]!, q2 = z * a[2]! - x * a[5]!;
  const r0 = x * a[1]! - y * a[0]!, r1 = x * a[3]! - y * a[1]!;
  M[0]! += p2 * y - p1 * z; M[1]! += p0 * z - p2 * x; M[2]! += p1 * x - p0 * y;
  M[3]! += q0 * z - q2 * x; M[4]! += q1 * x - q0 * y; M[5]! += r1 * x - r0 * y;
}
interface Drift {
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
}
const _s1: Drift = { vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0 }, _s2: Drift = { ..._s1 };
/** Is k part i or anything beyond it? */
const UNDER = new Uint8Array(N * N);
for (let i = 0; i < N; i++) for (const k of BELOW[i]!) UNDER[i * N + k] = 1;
interface End { on: boolean; past: number; at: number; end: number; inner: number }
/** One step's worth of turning back (rad) from which the solver is not left to do it alone: some 20° out of range. */
const FAR = 0.04;
/** The same for a leg that lies on something (rad per step), and how far that may push it into the floor (m). */
const EASE = 0.02, DIP = 0.008;
/** A limp joint a little past its end is held there, not pushed back: pushing would keep a body at rest trembling. */
const SLOP = 0.12;
const _s1q = new Quaternion(), _s3 = new Quaternion(), _s4 = new Quaternion(), _s5 = new Quaternion(), _r1 = new Quaternion(), _r2 = new Vector3(), _r3 = new Quaternion(), _r4 = new Quaternion(), _r5 = new Quaternion();
const _ends = [0, 1, 2].map(() => ({ on: false, past: 0, at: 0, end: 0, inner: 0 })) as [End, End, End];
/** A ball joint (no sliding, free to turn); its stops are set on the engine's own joint, which the wrapper only offers for hinges. */
const BALL = RAPIER.JointAxesMask.LinX | RAPIER.JointAxesMask.LinY | RAPIER.JointAxesMask.LinZ;
type Limits = { jointSetLimits(handle: number, axis: number, min: number, max: number): void };
const limits = (w: RAPIER.World): Limits => (w.impulseJoints as unknown as { raw: Limits }).raw;
const _g = { twist: 0, swing: 0, side: 0 }, _gt = { twist: 0, swing: 0, side: 0 };
const _rest = newHalf();
const _A = new Float64Array(6), _B = new Float64Array(6), _U = new Float64Array(9), _M = new Float64Array(6), _Mi = new Float64Array(6), _V = new Float64Array(9), _Ks = new Float64Array(6), _Kj = new Float64Array(6);
const LAX = 5;
const _K2 = new Float64Array(6), _K3 = new Float64Array(6), _p1 = new Vector3(), _p2 = new Vector3(), _p3 = new Vector3();
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _e2 = new Vector3(), _j = new Vector3(), _v2 = new Vector3();
const _q = new Quaternion(), _q2 = new Quaternion(), _q3 = new Quaternion();
void ARMS;
