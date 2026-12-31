/**
 * Somebody else's car. The server decides where it is; between snapshots it is carried on along its
 * last known motion up to the moment our own car lives in, so the two can touch on equal terms.
 * Corrections are spread over a few frames. It is solid: it pushes our car, and gives a little when
 * pushed until the server says what really happened.
 */
import type { Heightfield } from '../sim/heightfield';
import type { Vehicle } from '../sim/vehicle';
import { TICK_DT } from '../sim/world';
import { frameOf, type CarNet, type Quat, type Shape } from './codec';

/** Longest a car is carried on without news (s). */
const FURTHEST = 0.6;
const ERR_TAU = 0.11;
const SHOVE_TAU = 0.22;

export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qconj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
/** Rotation vector (axis × angle) ⇄ quaternion. */
export function qexp(x: number, y: number, z: number): Quat {
  const a = Math.hypot(x, y, z);
  const s = a < 1e-6 ? 0.5 : Math.sin(a / 2) / a;
  return [x * s, y * s, z * s, Math.cos(a / 2)];
}
export function qlog(q: Quat): [number, number, number] {
  const s = q[3] < 0 ? -1 : 1;
  const l = Math.hypot(q[0], q[1], q[2]);
  if (l < 1e-7) return [2 * q[0] * s, 2 * q[1] * s, 2 * q[2] * s];
  const a = (2 * Math.atan2(l, q[3] * s) * s) / l;
  return [q[0] * a, q[1] * a, q[2] * a];
}

export class Puppet {
  readonly v: Vehicle;
  readonly id: number;
  private last: CarNet | null = null;
  private lastTick = 0;
  private acc: [number, number, number] = [0, 0, 0];
  private readonly ep: [number, number, number] = [0, 0, 0];
  private er: [number, number, number] = [0, 0, 0];
  private readonly shove = new Float64Array(6); // offset, speed
  /** Body nodes in the chassis frame: what is shown, and what the server last sent. */
  private readonly local: Float64Array;
  private want: Float64Array | null = null;
  repairs = 0;
  moves = 0;
  /** Lamps on, as its driver has them. */
  lights = false;
  /** Largest correction of late (m): how well the guessing works. */
  miss = 0;
  private news = 0;

  constructor(v: Vehicle, id: number) {
    this.v = v;
    this.id = id;
    v.kinematic = true;
    this.local = Float64Array.from(v.rest);
    v.computeFrame();
  }

  get seen(): boolean {
    return !!this.last;
  }

  private at(tick: number): { p: [number, number, number]; q: Quat; v: [number, number, number] } {
    const s = this.last!;
    const t = Math.max(-FURTHEST, Math.min(FURTHEST, (tick - this.lastTick) * TICK_DT));
    const a = this.acc;
    return {
      p: [s.p[0] + (s.v[0] + 0.5 * a[0] * t) * t, s.p[1] + (s.v[1] + 0.5 * a[1] * t) * t, s.p[2] + (s.v[2] + 0.5 * a[2] * t) * t],
      q: qmul(qexp(s.w[0] * t, s.w[1] * t, s.w[2] * t), s.q),
      v: [s.v[0] + a[0] * t, s.v[1] + a[1] * t, s.v[2] + a[2] * t],
    };
  }

  /** News from the server about `tick`; `now` is our own clock. */
  take(s: CarNet, tick: number, now: number): void {
    const before = this.last ? this.at(now) : null;
    const fresh = !this.last || s.repairs !== this.repairs;
    const jump = fresh || s.moves !== this.moves;
    this.moves = s.moves;
    if (jump || !this.last) this.acc = [0, 0, 0];
    else {
      const dt = Math.max(1, tick - this.lastTick) * TICK_DT;
      for (let k = 0; k < 3; k++) {
        const a = (s.v[k]! - this.last.v[k]!) / dt;
        // Up and down is mostly suspension: not worth guessing at.
        this.acc[k] = k === 1 ? 0 : this.acc[k]! * 0.3 + Math.max(-34, Math.min(34, a)) * 0.7;
      }
    }
    const v = this.v;
    if (fresh) {
      this.repairs = s.repairs;
      this.want = null;
      this.local.set(v.rest);
      v.damage = 0;
      v.zoneDamage.fill(0);
      v.engineHealth = 1;
      v.bAlive.fill(1);
      v.recount();
    }
    this.news += Math.max(0, s.damage - v.damage);
    v.damage = s.damage;
    this.last = s;
    this.lastTick = tick;
    if (before && !jump) {
      const after = this.at(now);
      const d = [0, 1, 2].map((k) => before.p[k]! - after.p[k]!) as [number, number, number];
      const r = qlog(qmul(before.q, qconj(after.q)));
      const far = Math.hypot(...d);
      this.miss = Math.max(this.miss * 0.97, far);
      if (far > 5) this.clear();
      else
        for (let k = 0; k < 3; k++) {
          this.ep[k]! += d[k]!;
          this.er[k]! += r[k]!;
        }
    } else this.clear();
    v.engineOn = s.engineOn;
    v.gear = s.gear;
    v.rpm = s.rpm;
    v.steer = s.steer;
    v.ctl.throttle = s.gear === -1 ? 0 : s.throttle;
    v.ctl.brake = s.gear === -1 ? s.throttle : s.braking ? 0.6 : 0;
    this.lights = s.lights;
    v.wheels.forEach((w, k) => {
      const n = s.wheels[k]!;
      w.slip = n.slip;
      w.slipSpeed = n.slipSpeed;
      w.detached = n.detached;
    });
  }

  private clear(): void {
    this.ep.fill(0);
    this.er = [0, 0, 0];
    this.shove.fill(0);
  }

  bend(s: Shape): void {
    if (s.repairs !== this.repairs || s.local.length !== this.local.length) return;
    this.want = s.local;
    const v = this.v;
    v.engineHealth = s.engineHealth;
    s.zones.forEach((z, k) => (v.zoneDamage[k] = z));
    for (let i = 0; i < v.nb; i++) v.bAlive[i] = (s.alive[i >> 3]! >> (i & 7)) & 1;
    v.recount();
  }

  /** What our car did to it during the last physics step. */
  pushed(dt: number): void {
    const F = this.v.frc;
    let x = 0,
      y = 0,
      z = 0;
    for (let i = 0; i < F.length; i += 3) {
      x += F[i]!;
      y += F[i + 1]!;
      z += F[i + 2]!;
    }
    if (!x && !y && !z) return;
    F.fill(0);
    const k = dt / this.v.totalMass;
    this.shove[3]! += x * k;
    this.shove[4]! += y * k * 0.3;
    this.shove[5]! += z * k;
  }

  /** Let the spread-out errors shrink; once a frame. */
  ease(dt: number): void {
    const k = Math.exp(-dt / ERR_TAU),
      s = Math.exp(-dt / SHOVE_TAU);
    for (let i = 0; i < 3; i++) {
      this.ep[i]! *= k;
      this.er[i]! *= k;
      this.shove[i] = this.shove[i]! * s + this.shove[i + 3]! * dt;
      this.shove[i + 3]! *= s;
    }
    if (this.want) {
      const g = 1 - Math.exp(-dt / 0.05);
      const L = this.local,
        W = this.want;
      for (let i = 0; i < L.length; i++) L[i]! += (W[i]! - L[i]!) * g;
    }
    this.v.crashEnergy = this.news;
    this.news = 0;
  }

  /** Pose the whole car for a moment of our clock. */
  pose(now: number, hf: Heightfield): void {
    if (!this.last) return;
    const s = this.last,
      v = this.v,
      f = v.frame;
    const a = this.at(now);
    const q = qmul(qexp(...this.er), a.q);
    const p = [a.p[0] + this.ep[0] + this.shove[0]!, a.p[1] + this.ep[1] + this.shove[1]!, a.p[2] + this.ep[2] + this.shove[2]!];
    frameOf(f, p, q);
    const vx = a.v[0] + this.shove[3]!,
      vy = a.v[1] + this.shove[4]!,
      vz = a.v[2] + this.shove[5]!;
    const [wx, wy, wz] = s.w;
    const P = v.pos,
      V = v.vel,
      L = this.local;
    const set = (i: number, lx: number, ly: number, lz: number) => {
      const x = f.rx * lx + f.ux * ly - f.fx * lz,
        y = f.ry * lx + f.uy * ly - f.fy * lz,
        z = f.rz * lx + f.uz * ly - f.fz * lz;
      P[i] = f.ox + x;
      P[i + 1] = f.oy + y;
      P[i + 2] = f.oz + z;
      V[i] = vx + wy * z - wz * y;
      V[i + 1] = vy + wz * x - wx * z;
      V[i + 2] = vz + wx * y - wy * x;
    };
    for (let i = 0; i < v.n; i++) set(i * 3, L[i * 3]!, L[i * 3 + 1]!, L[i * 3 + 2]!);
    v.speed = Math.hypot(vx, vy, vz);
    v.fwdSpeed = vx * f.fx + vy * f.fy + vz * f.fz;
    const lock = (v.spec.steerLock * Math.PI) / 180;
    v.wheels.forEach((w, k) => {
      const n = s.wheels[k]!;
      const h = w.hub * 3;
      if (n.detached) {
        P[h] = s.p[0] + n.x;
        P[h + 1] = s.p[1] + n.y;
        P[h + 2] = s.p[2] + n.z;
        V[h] = V[h + 1] = V[h + 2] = 0;
        w.ax = n.ax;
        w.ay = n.ay;
        w.az = n.az;
        w.contact = false;
        return;
      }
      set(h, L[h]!, v.rest[h + 1]! + n.dy, L[h + 2]!);
      const st = w.front ? s.steer * lock : 0;
      const c = Math.cos(st),
        d = Math.sin(st);
      w.ax = f.rx * c - f.fx * d;
      w.ay = f.ry * c - f.fy * d;
      w.az = f.rz * c - f.fz * d;
      w.contact = P[h + 1]! - hf.height(P[h]!, P[h + 2]!) < w.radius + 0.12 || Math.abs(n.dy) < 0.05;
      w.surf = hf.surfaceAt(P[h]!, P[h + 2]!);
      w.load = (v.totalMass * 9.81) / 4;
      w.omega = v.fwdSpeed / w.radius;
    });
    this.box();
  }

  /** Between two poses: straight on at the present speed. */
  coast(dt: number): void {
    const P = this.v.pos,
      V = this.v.vel;
    for (let i = 0; i < P.length; i++) P[i]! += V[i]! * dt;
    const A = this.v.aabb;
    const dx = V[0]! * dt,
      dy = V[1]! * dt,
      dz = V[2]! * dt;
    A[0]! += dx;
    A[3]! += dx;
    A[1]! += dy;
    A[4]! += dy;
    A[2]! += dz;
    A[5]! += dz;
  }

  spin(dt: number): void {
    for (const w of this.v.wheels) if (!w.detached) w.spin = (w.spin + w.omega * dt) % (Math.PI * 2);
  }

  private box(): void {
    const P = this.v.pos,
      A = this.v.aabb;
    A[0] = A[1] = A[2] = 1e9;
    A[3] = A[4] = A[5] = -1e9;
    for (let i = 0; i < P.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const x = P[i + k]!;
        if (x < A[k]!) A[k] = x;
        if (x > A[k + 3]!) A[k + 3] = x;
      }
  }
}
