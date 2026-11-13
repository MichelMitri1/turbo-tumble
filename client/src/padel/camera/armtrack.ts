import { Matrix4, Quaternion, Vector3 } from 'three';
import { armJoints, type LiveArm, type V3 } from '../sim/arm';
import type { Hand } from './swing';

/**
 * Your real racket arm → the player's arm, 1:1 (motion play).
 *
 * Silky: every joint runs through a constant-velocity Kalman filter (position + velocity — the
 * standard for tracking moving things). Noise averages away when you hold still, a fast swing is
 * followed without lag, a frame with a jump no arm could make is down-weighted instead of believed,
 * and the arm is evaluated at the exact moment each display frame is drawn — carried forward over
 * the camera's lag by the filters' own velocities — so it glides between camera frames.
 *
 * Accurate: the pose model's 2D image points are far more precise than its 3D guess, so each arm
 * segment's across / up comes from the image (scaled to metres by your torso) and its depth from your
 * arm's length, blended continuously with the model's depth (no in-front / behind flips).
 *
 * The racket is a rigid rotation (quaternion, slerp-smoothed): from the hand tracker (21 points — the
 * knuckles fix the hand's orientation round a grip) through a per-player calibration, rejecting
 * one-frame flips. When the hand drops out (motion blur mid-swing), the racket keeps its last angle
 * relative to your forearm and swings with it, so it never freezes or snaps.
 */

/** Constant-velocity Kalman filter for one coordinate (white-noise acceleration). */
class Kf {
  x = 0;
  v = 0;
  private p00 = 1;
  private p01 = 0;
  private p11 = 1;
  t = 0;
  live = false;
  private outliers = 0;
  private surprise = 0;
  constructor(
    public q: number,
    private readonly r0: number,
    /** Gate (σ²) beyond which a lone frame is skipped; may sudden moves open the filter up? */
    private readonly gate = 16,
    private readonly maneuver = true,
  ) {}

  update(z: number, t: number, conf = 1): void {
    if (!this.live) {
      this.x = z;
      this.v = 0;
      this.p00 = this.r0;
      this.p01 = 0;
      this.p11 = this.q * 0.002;
      this.t = t;
      this.live = true;
      return;
    }
    const dt = Math.max(1e-3, Math.min(0.25, t - this.t));
    this.t = t;
    this.x += this.v * dt;
    const q = this.q;
    const dt2 = dt * dt;
    this.p00 += dt * (2 * this.p01 + dt * this.p11) + (q * dt2 * dt2) / 4;
    this.p01 += dt * this.p11 + (q * dt2 * dt) / 2;
    this.p11 += q * dt2;
    // Robust: a lone wild frame (a jump no arm could make) is skipped; a real sudden move — the same
    // surprise again, or a moderate one — opens the filter up so it catches up at once (maneuver).
    let r = this.r0 / Math.max(0.05, conf * conf);
    const y = z - this.x;
    let s = this.p00 + r;
    const d2 = (y * y) / s;
    if (d2 > this.gate && this.outliers < 1) {
      this.outliers++;
      this.surprise = Math.sign(y);
      return;
    }
    this.outliers = 0;
    if (d2 > 6) {
      if (this.maneuver && this.surprise === Math.sign(y)) {
        // Two surprised frames in a row, the same way: you really moved — open the filter up.
        const f = Math.min(12, d2 / 6);
        this.p00 *= f;
        this.p01 *= f;
        this.p11 *= f;
      } else r *= d2 / 3; // one surprising frame: believe it less (Huber)
      s = this.p00 + r;
    }
    this.surprise = d2 > 6 ? Math.sign(y) : 0;
    const k0 = this.p00 / s;
    const k1 = this.p01 / s;
    this.x += k0 * y;
    this.v += k1 * y;
    const p00 = this.p00;
    const p01 = this.p01;
    this.p00 -= k0 * p00;
    this.p01 -= k0 * p01;
    this.p11 -= k1 * p01;
  }

  /** The value at time t, carried forward by the velocity (at most `cap` seconds past the last frame). */
  at(t: number, cap: number): number {
    return this.x + this.v * Math.max(0, Math.min(cap, t - this.t));
  }
}

export type Smoothing = 'responsive' | 'balanced' | 'smooth';
/** q: how fast the filters believe you can accelerate; lead: share of the lag predicted; rot: racket smoothing (Hz). */
const PRESET: Record<Smoothing, { q: number; lead: number; rot: number }> = {
  // Tuned on a synthetic benchmark (arm circles, camera noise, glitch frames, 50 ms lag).
  responsive: { q: 1.5, lead: 0.9, rot: 9 },
  balanced: { q: 1, lead: 0.8, rot: 6 },
  smooth: { q: 0.5, lead: 0.8, rot: 3.5 },
};
/** Tuning hook (benchmarks): override a preset. */
export function tunePreset(s: Smoothing, v: Partial<{ q: number; lead: number; rot: number }>): void {
  Object.assign(PRESET[s], v);
}

/** The racket in the hand's own frame (from calibration): shaft and face normal. */
export interface RacketCal {
  dir: V3;
  normal: V3;
}

export interface PoseIn {
  image: Float32Array;
  world: Float32Array;
}
export interface HandIn {
  image: Float32Array;
  world: Float32Array;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (...terms: Array<[V3, number]>): V3 => terms.reduce<V3>((s, [v, k]) => [s[0] + v[0] * k, s[1] + v[1] * k, s[2] + v[2] * k], [0, 0, 0]);
const ok = (v: V3) => Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A rotation from its y (shaft) and z (face normal) axes. */
const quatOf = (dir: V3, normal: V3): Quaternion => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...cross(dir, normal)), new Vector3(...dir), new Vector3(...normal)));
const axis = (q: Quaternion, x: number, y: number, z: number): V3 => new Vector3(x, y, z).applyQuaternion(q).toArray() as V3;

/** Pose landmarks used (left, right). */
const SH = [11, 12];
const EL = [13, 14];
const WR = [15, 16];

/** Image coords (height = 1): steady-motion process noise (sudden moves open the filter up); landmark noise ~0.004. */
const Q_IMG = 32;
const R_IMG = 0.004 ** 2;
/** Model depth (m): noisier. */
const Q_Z = 5;
const R_Z = 0.05 ** 2;

/** A joint: image x, image y, model depth — each filtered. */
class Joint {
  readonly x: Kf;
  readonly y: Kf;
  readonly z: Kf;
  constructor(qs: number) {
    this.x = new Kf(Q_IMG * qs, R_IMG);
    this.y = new Kf(Q_IMG * qs, R_IMG);
    // The model's depth is its least reliable output: gated hard, never trusted to jump.
    this.z = new Kf(Q_Z * qs, R_Z, 9, false);
  }
  update(x: number, y: number, z: number, t: number, conf: number): void {
    this.x.update(x, t, conf);
    this.y.update(y, t, conf);
    this.z.update(z, t, conf);
  }
  set q(qs: number) {
    this.x.q = this.y.q = Q_IMG * qs;
    this.z.q = Q_Z * qs;
  }
  get live(): boolean {
    return this.x.live;
  }
  /**
   * The joint at time t. Carried forward by its velocity only as much as it's really moving: a
   * still arm's velocity is mostly noise, and extrapolating noise is jitter.
   */
  at(t: number, cap: number): V3 {
    const sp = Math.hypot(this.x.v, this.y.v);
    const c = cap * smoothstep(0.06, 0.45, sp);
    return [this.x.at(t, c), this.y.at(t, c), this.z.at(t, c)];
  }
}

interface Geometry {
  yaw: number;
  upper: V3;
  fore: V3;
}

export class ArmTracker {
  hand: Hand = 'right';
  private smoothingV: Smoothing = 'balanced';
  /** Calibrated racket-in-hand (null = a typical padel grip). */
  cal: RacketCal | null = null;
  /** Pipeline lag estimate (s): detection + half a frame + display. */
  latency = 0.05;
  /** Is the hand tracker seeing the racket hand (reliably, right now)? */
  handSeen = false;
  /** For the preview: the racket line in image coords (wrist → tip), or null. */
  racket2d: [number, number, number, number] | null = null;

  private joints = new Map<string, Joint>();
  private k = 0;
  private lu = 0;
  private lf = 0;
  /** Camera clock → performance.now (ms): frame time × 1000 + offset ≈ when it reached us. */
  private clockOff: number | null = null;
  private lastT = 0;
  private seenAt = 0;
  private handAt = 0;
  private prevHead: V3 | null = null;
  private prevHeadT = 0;
  private vel: V3 = [0, 0, 0];
  private basis: [V3, V3, V3] | null = null;
  /** The racket's rotation (smoothed), the geometry it was set at, and its pose relative to the forearm. */
  private rotation: Quaternion | null = null;
  private rotGeo: Geometry | null = null;
  private candidate: Quaternion | null = null;
  private rel: Quaternion | null = null;
  private relAt = 0;
  private calib: { until: number; started: number; last: number; dir: V3; normal: V3; n: number; done: (ok: boolean) => void } | null = null;

  get smoothing(): Smoothing {
    return this.smoothingV;
  }
  set smoothing(s: Smoothing) {
    this.smoothingV = s;
    for (const j of this.joints.values()) j.q = PRESET[s].q;
  }

  private joint(key: string): Joint {
    let j = this.joints.get(key);
    if (!j) this.joints.set(key, (j = new Joint(PRESET[this.smoothingV].q)));
    return j;
  }

  /** One camera frame: t = frame time (s, camera clock), arrival = when it got to us (ms, performance.now). */
  feed(t: number, arrival: number, aspect: number, pose: PoseIn, handLm: HandIn | null): void {
    if (!Number.isFinite(t) || !Number.isFinite(aspect) || aspect <= 0) return;
    if (this.lastT && t <= this.lastT) return;
    if (this.lastT && t - this.lastT > 0.3) this.reset();
    const dt = this.lastT ? t - this.lastT : 1 / 30;
    this.lastT = t;
    // Map the camera clock onto ours (the least-delayed arrival wins; a slow upward drift follows clock skew).
    const off = arrival - t * 1000;
    this.clockOff = this.clockOff === null ? off : Math.min(this.clockOff + dt * 20, off);
    const side = this.hand === 'left' ? 0 : 1;
    const w3 = (i: number): V3 => [pose.world[i * 4]!, pose.world[i * 4 + 1]!, pose.world[i * 4 + 2]!];
    const put = (i: number, key: string) => {
      const vis = pose.image[i * 4 + 3]!;
      const p: V3 = [pose.image[i * 4]! * aspect, pose.image[i * 4 + 1]!, pose.world[i * 4 + 2]!];
      if (!(vis >= 0.3) || !ok(p)) return false;
      this.joint(key).update(p[0], p[1], p[2], t, Math.min(1, vis * 1.1));
      return true;
    };
    const okArm = [put(SH[side]!, 'sh'), put(SH[1 - side]!, 'osh'), put(EL[side]!, 'el'), put(WR[side]!, 'wr')].every(Boolean);
    if (!okArm) {
      this.handSeen = false;
      if (t - this.seenAt > 0.5) this.reset();
      return;
    }
    this.seenAt = t;
    // Metres per image unit, from the torso (upright, so barely foreshortened).
    if (pose.image[23 * 4 + 3]! > 0.3 && pose.image[24 * 4 + 3]! > 0.3) {
      const im = (i: number) => [pose.image[i * 4]! * aspect, pose.image[i * 4 + 1]!] as const;
      const imgT = Math.hypot((im(11)[0] + im(12)[0] - im(23)[0] - im(24)[0]) / 2, (im(11)[1] + im(12)[1] - im(23)[1] - im(24)[1]) / 2);
      const mid = (a: number, b: number): V3 => mix([w3(a), 0.5], [w3(b), 0.5]);
      const worldT = len(sub(mid(11, 12), mid(23, 24)));
      if (imgT > 0.05 && worldT > 0.2 && Number.isFinite(worldT)) this.k = this.k ? this.k + (worldT / imgT - this.k) * 0.03 : worldT / imgT;
    }
    if (!this.k) return;
    // Arm segment lengths (m): the model's 3D lengths, never shorter than what the image shows.
    // (From the filtered joints: one bad frame mustn't stretch the arm.)
    const flat = (a: string, b: string) => {
      const p = this.joint(a);
      const q = this.joint(b);
      return Math.hypot(q.x.x - p.x.x, q.y.x - p.y.x) * this.k;
    };
    const learn = (L: number, world: number, fl: number) => {
      const target = Number.isFinite(world) ? Math.max(world, fl) : fl;
      return L ? L + (target - L) * (fl > L ? 0.15 : 0.02) : target;
    };
    const wu = len(sub(w3(EL[side]!), w3(SH[side]!)));
    const wf = len(sub(w3(WR[side]!), w3(EL[side]!)));
    // The model's 3D lengths jitter frame to frame too: ignore wild ones.
    this.lu = learn(this.lu, this.lu && Math.abs(wu - this.lu) > 0.12 ? this.lu : wu, flat('sh', 'el'));
    this.lf = learn(this.lf, this.lf && Math.abs(wf - this.lf) > 0.12 ? this.lf : wf, flat('el', 'wr'));
    const g = this.geometry(t, 0);
    if (!g) return;
    this.seq++;
    this.racketFrom(g, handLm, t, dt, arrival);
    // The racket head's velocity (on the player's arm: what hits the ball), at frame times.
    const arm = this.armAt(t, 0);
    if (arm) {
      const head = armJoints(arm).head;
      if (this.prevHead && t > this.prevHeadT) {
        const v = sub(head, this.prevHead).map((x) => x / (t - this.prevHeadT)) as V3;
        this.vel = [0, 1, 2].map((i) => this.vel[i]! + (v[i]! - this.vel[i]!) * 0.75) as V3;
      }
      this.prevHead = head;
      this.prevHeadT = t;
      const wr = this.joint('wr');
      const tipLen = 0.45 / this.k;
      this.racket2d = [wr.x.x / aspect, wr.y.x, (wr.x.x - arm.dir[0] * tipLen) / aspect, wr.y.x - arm.dir[1] * tipLen];
    }
  }

  /** The racket's rotation this frame: the hand tracker's, or the forearm's carried with the last relative angle. */
  private racketFrom(g: Geometry, handLm: HandIn | null, t: number, dt: number, arrival: number): void {
    const qFore = foreQuat(g);
    let target: Quaternion | null = null;
    let reliable = false;
    this.basis = null;
    if (handLm) {
      const hp = (i: number): V3 => [-handLm.world[i * 3]!, -handLm.world[i * 3 + 1]!, -handLm.world[i * 3 + 2]!];
      const acrossHand = sub(hp(5), hp(17));
      const alongHand = sub(hp(9), hp(0));
      const area = len(cross(acrossHand, alongHand));
      // A palm frame is usable only when its two measured axes are clearly there.
      if (ok(acrossHand) && ok(alongHand) && len(acrossHand) > 0.015 && len(alongHand) > 0.02 && area / (len(acrossHand) * len(alongHand)) > 0.25) {
        const ay = unit(alongHand);
        const az = unit(cross(acrossHand, ay));
        const ax = unit(cross(ay, az));
        const c = this.cal ?? DEFAULT_CAL;
        const dir = unit(mix([ax, c.dir[0]], [ay, c.dir[1]], [az, c.dir[2]]));
        const face = mix([ax, c.normal[0]], [ay, c.normal[1]], [az, c.normal[2]]);
        const normal = unit(sub(face, mix([dir, dot(face, dir)])));
        if (ok(dir) && ok(normal) && len(normal) > 0.5) {
          const q = quatOf(dir, normal);
          // Reject an isolated big flip; accept a new orientation once it repeats.
          const jump = this.rotation?.angleTo(q) ?? 0;
          const consistent = this.candidate !== null && this.candidate.angleTo(q) < 0.35;
          this.candidate = q;
          if (jump < 1.2 || consistent) {
            target = q;
            reliable = true;
            this.basis = [ax, ay, az];
            this.handAt = arrival;
            if (qFore) {
              const rel = qFore.clone().invert().multiply(q);
              if (!this.rel || t - this.relAt > 0.5) this.rel = rel;
              else this.rel.slerp(rel, 1 - Math.exp(-dt * 12));
              this.relAt = t;
            }
          }
        }
      }
    }
    this.handSeen = reliable;
    if (this.calib) {
      if (reliable) this.calibSample();
      else this.calib.n = 0;
    }
    // Hand not usable: the racket swings with the forearm at its last angle to it (for a few seconds),
    // else simply along the forearm.
    if (!target && qFore) target = this.rel && t - this.relAt < 4 ? qFore.clone().multiply(this.rel) : qFore.clone();
    if (!target) return;
    if (!this.rotation) this.rotation = target.clone();
    else {
      const jump = this.rotation.angleTo(target);
      const hz = PRESET[this.smoothingV].rot + Math.min(10, (jump / Math.max(dt, 1e-3)) * 0.12);
      this.rotation.slerp(target, 1 - Math.exp(-2 * Math.PI * hz * dt));
    }
    this.rotGeo = g;
  }

  /** Shoulder turn + arm directions at time t (camera clock), from the filtered joints. */
  private geometry(t: number, cap: number): Geometry | null {
    const sh = this.joints.get('sh');
    const osh = this.joints.get('osh');
    const el = this.joints.get('el');
    const wr = this.joints.get('wr');
    if (!sh?.live || !osh?.live || !el?.live || !wr?.live || !this.k || !this.lu || !this.lf) return null;
    const k = this.k;
    const S = sh.at(t, cap);
    const O = osh.at(t, cap);
    const E = el.at(t, cap);
    const W = wr.at(t, cap);
    // Image → body frame (metres): your right is image −x, up is −y, towards the screen is −z.
    const seg = (a: V3, b: V3, L: number): V3 => {
      const r = -(b[0] - a[0]) * k;
      const u = -(b[1] - a[1]) * k;
      const dzModel = -(b[2] - a[2]);
      const mag = Math.sqrt(Math.max(0, L * L - r * r - u * u));
      // Depth from the arm's length where the model is sure which way; its own guess where it isn't.
      const w = smoothstep(0.08, 0.35, Math.abs(dzModel) / Math.max(0.05, L));
      const depth = Math.sign(dzModel) * mag * w + Math.max(-L, Math.min(L, dzModel)) * (1 - w);
      return unit([r, u, depth]);
    };
    const upper = seg(S, E, this.lu);
    const fore = seg(E, W, this.lf);
    const side = this.hand === 'left' ? 0 : 1;
    const L = side === 1 ? O : S;
    const R = side === 1 ? S : O;
    const across = -(R[0] - L[0]) * k;
    const yaw = Math.max(-1.1, Math.min(1.1, Math.atan2(R[2] - L[2], Math.max(0.05, across))));
    if (!ok(upper) || !ok(fore) || !Number.isFinite(yaw)) return null;
    return { yaw, upper, fore };
  }

  private armAt(t: number, cap: number): LiveArm | null {
    const g = this.geometry(t, cap);
    if (!g || !this.rotation) return null;
    // The racket rides along with the arm's predicted motion (the forearm's change since it was set);
    // its own wrist rotation isn't extrapolated (too ambiguous from a camera).
    let q = this.rotation;
    const q0 = this.rotGeo ? foreQuat(this.rotGeo) : null;
    const q1 = cap > 0 ? foreQuat(g) : null;
    if (q0 && q1) q = q1.clone().multiply(q0.clone().invert()).multiply(this.rotation);
    const dir = unit(axis(q, 0, 1, 0));
    const normal = unit(axis(q, 0, 0, 1));
    if (!ok(dir) || !ok(normal)) return null;
    return { side: this.hand === 'left' ? 2 : 1, yaw: g.yaw, upper: g.upper, fore: g.fore, dir, normal, vel: [...this.vel] };
  }

  /** Camera frames seen (to spot a new one). */
  seq = 0;

  /**
   * The latest camera frame's arm, for fusing with a phone: when it was taken (our clock, ms), the
   * shoulder turn, the elbow's direction, and the wrist relative to the shoulder (at arm lengths l1, l2).
   */
  cameraSample(l1: number, l2: number): { seq: number; t: number; yaw: number; upper: V3; wrist: V3 } | null {
    if (this.clockOff === null || !this.lastT) return null;
    const g = this.geometry(this.lastT, 0);
    if (!g) return null;
    const wrist: V3 = [g.upper[0] * l1 + g.fore[0] * l2, g.upper[1] * l1 + g.fore[1] * l2, g.upper[2] * l1 + g.fore[2] * l2];
    return { seq: this.seq, t: this.lastT * 1000 + this.clockOff - this.latency * 1000, yaw: g.yaw, upper: g.upper, wrist };
  }

  /** The arm right now (performance.now ms): carried forward over the lag by the filters. */
  predict(now: number): LiveArm | null {
    if (this.clockOff === null || !this.lastT) return null;
    if (now - this.handAt > 150) this.handSeen = false;
    const camNow = (now - this.clockOff) / 1000;
    if (camNow - this.lastT > 0.5) return null;
    // Look ahead by (most of) the lag; never more than 80 ms past the last frame.
    return this.armAt(camNow + this.latency * PRESET[this.smoothingV].lead, 0.08);
  }

  /** Calibrate the racket in the hand: hold it straight up, face to the screen, for two seconds. */
  calibrate(done: (ok: boolean) => void): void {
    this.calib?.done(false);
    const now = performance.now();
    const calibration = { until: now + 1800, started: now, last: now, dir: [0, 0, 0] as V3, normal: [0, 0, 0] as V3, n: 0, done };
    this.calib = calibration;
    setTimeout(() => {
      const c = this.calib;
      if (c !== calibration) return;
      this.calib = null;
      if (c.n < 12 || c.last - c.started < 650 || performance.now() - c.last > 300 || len(c.dir) / c.n < 0.98 || len(c.normal) / c.n < 0.98) return done(false);
      const dir = unit(c.dir);
      const normal = unit(sub(c.normal, mix([dir, dot(c.normal, dir)])));
      if (!ok(normal) || len(normal) < 0.5) return done(false);
      this.cal = { dir, normal };
      this.rotation = null;
      this.candidate = null;
      this.rel = null;
      this.prevHead = null;
      this.vel = [0, 0, 0];
      done(true);
    }, 1900);
  }

  private calibSample(): void {
    const c = this.calib!;
    const b = this.basis;
    if (!b || performance.now() > c.until) return;
    // The true racket: shaft up, face towards the screen. In the hand's frame:
    const local = (v: V3): V3 => [dot(v, b[0]), dot(v, b[1]), dot(v, b[2])];
    const d = local([0, 1, 0]);
    const n = local([0, 0, 1]);
    const now = performance.now();
    // Require a contiguous still hold; moving or losing the hand restarts the sample window.
    if (c.n && (now - c.last > 200 || dot(d, unit(c.dir)) < 0.97 || dot(n, unit(c.normal)) < 0.97)) {
      c.n = 0;
      c.dir = [0, 0, 0];
      c.normal = [0, 0, 0];
    }
    if (!c.n) c.started = now;
    c.last = now;
    c.dir = [c.dir[0] + d[0], c.dir[1] + d[1], c.dir[2] + d[2]];
    c.normal = [c.normal[0] + n[0], c.normal[1] + n[1], c.normal[2] + n[2]];
    c.n++;
  }

  reset(clearCal = false): void {
    this.calib?.done(false);
    this.calib = null;
    this.joints = new Map();
    this.k = this.lu = this.lf = 0;
    this.clockOff = null;
    this.lastT = 0;
    this.rotation = null;
    this.rotGeo = null;
    this.candidate = null;
    this.rel = null;
    this.basis = null;
    this.handAt = 0;
    this.prevHead = null;
    this.vel = [0, 0, 0];
    this.handSeen = false;
    this.racket2d = null;
    if (clearCal) this.cal = null;
  }
}

/** The forearm's own frame as a rotation (y along the forearm), for carrying the racket with it. */
function foreQuat(g: Geometry): Quaternion | null {
  const y = unit(g.fore);
  let x = cross(g.fore, g.upper);
  if (len(x) < 0.15) x = cross(g.fore, [0, 1, 0]);
  if (len(x) < 0.15) x = cross(g.fore, [0, 0, 1]);
  x = unit(x);
  const z = unit(cross(x, y));
  if (!ok(x) || !ok(y) || !ok(z)) return null;
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z)));
}

/** A typical padel grip: the racket leaves the hand on the index side, tilted towards the fingers. */
const DEFAULT_CAL: RacketCal = { dir: unit([0.75, 0.62, 0]), normal: [0, 0, 1] };
