/**
 * One soft-body vehicle at runtime: nodes (point masses) joined by beams (spring-dampers that
 * yield plastically past a force and tear past a strain), four tire contacts on the hub nodes,
 * and a drivetrain (engine curve, clutch, gearbox, differentials, brakes with ABS).
 * Everything steps at 2 kHz with semi-implicit Euler.
 */
import type { Heightfield } from './heightfield';
import { SURFACE } from './heightfield';
import type { Statics } from './statics';
import { BeamType, TUNE, type Structure } from './structure';
import type { CarSpec } from './specs';

export interface Controls {
  throttle: number;
  brake: number;
  steer: number; // -1 left … 1 right
  handbrake: number;
  shiftUp: boolean;
  shiftDown: boolean;
}

export interface WheelState {
  hub: number;
  front: boolean;
  right: boolean;
  arms: [number, number];
  spring: number;
  springStatic: number;
  radius: number;
  omega: number;
  spin: number;
  steer: number;
  driven: number; // torque share
  load: number;
  slip: number; // combined slip for audio/smoke
  slipSpeed: number;
  contact: boolean;
  surf: number;
  detached: boolean;
  /** Axle direction (world) kept when detached. */
  ax: number;
  ay: number;
  az: number;
  absCut: number;
}

const G = 9.81;
const K_GROUND = 1.6e6;
const C_GROUND = 2600;
const K_STATIC = 5e6;
const C_STATIC = 5200;
const K_TIRE = 2.4e5;
const C_TIRE = 1600;
const MF_C = 1.45;
const MF_B = Math.tan(Math.PI / (2 * MF_C));
const SX_PEAK = 0.11;
const SY_PEAK = 0.15;

const tmp = new Float64Array(8);
const tmp2 = new Float64Array(8);

export class Vehicle {
  readonly spec: CarSpec;
  readonly st: Structure;
  readonly n: number;
  readonly pos: Float64Array;
  readonly vel: Float64Array;
  readonly frc: Float64Array;
  readonly mass: Float64Array;
  readonly im: Float64Array;
  readonly rest: Float64Array;
  readonly hubFlag: Uint8Array;
  readonly nb: number;
  readonly ba: Int32Array;
  readonly bb: Int32Array;
  readonly bk: Float64Array;
  readonly bc: Float64Array;
  readonly bL0: Float64Array;
  readonly bOrig: Float64Array;
  readonly bYield: Float64Array;
  readonly bBreak: Float64Array;
  readonly bBreakF: Float64Array;
  readonly bAlive: Uint8Array;
  readonly bType: Uint8Array;
  readonly bMin: Float64Array;
  readonly bMax: Float64Array;
  readonly bStress: Float32Array;
  readonly wheels: WheelState[];
  readonly hull: Int32Array;
  readonly totalMass: number;
  /** Chassis frame (world): right, up, forward unit vectors and origin. */
  readonly frame = { rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1, ox: 0, oy: 0, oz: 0 };
  readonly restCentroid: [number, number, number];
  ctl: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: 0, shiftUp: false, shiftDown: false };
  steer = 0;
  rpm = 800;
  gear = 1; // -1 reverse, 0 neutral
  shiftTimer = 0;
  autoGearbox = true;
  abs = true;
  tcs = true;
  private tcsCut = 0;
  engineOn = true;
  /** Plastic energy absorbed this frame / ever (J). */
  crashEnergy = 0;
  damage = 0;
  scrape = 0;
  speed = 0;
  /** Forward speed along the chassis (m/s, negative reversing). */
  fwdSpeed = 0;
  brokenBeams = 0;
  submerged = 0;
  aabb = new Float64Array(6);
  private bRest = new Float64Array(9);
  private bCur = new Float64Array(9);
  private reverseHold = 0;
  private sinceShift = 0;
  private lastShiftReq = 0;
  id = 0;

  constructor(spec: CarSpec, st: Structure) {
    this.spec = spec;
    this.st = st;
    const n = (this.n = st.nodes.length);
    this.pos = new Float64Array(n * 3);
    this.vel = new Float64Array(n * 3);
    this.frc = new Float64Array(n * 3);
    this.mass = new Float64Array(n);
    this.im = new Float64Array(n);
    this.rest = new Float64Array(n * 3);
    this.hubFlag = new Uint8Array(n);
    let tm = 0;
    st.nodes.forEach((nd, i) => {
      this.rest[i * 3] = nd.x;
      this.rest[i * 3 + 1] = nd.y;
      this.rest[i * 3 + 2] = nd.z;
      this.mass[i] = nd.m;
      this.im[i] = 1 / nd.m;
      this.hubFlag[i] = nd.hub ? 1 : 0;
      tm += nd.m;
    });
    this.totalMass = tm;
    const m = (this.nb = st.beams.length);
    this.ba = new Int32Array(m);
    this.bb = new Int32Array(m);
    this.bk = new Float64Array(m);
    this.bc = new Float64Array(m);
    this.bL0 = new Float64Array(m);
    this.bOrig = new Float64Array(m);
    this.bYield = new Float64Array(m);
    this.bBreak = new Float64Array(m);
    this.bBreakF = new Float64Array(m);
    this.bAlive = new Uint8Array(m);
    this.bType = new Uint8Array(m);
    this.bMin = new Float64Array(m);
    this.bMax = new Float64Array(m);
    this.bStress = new Float32Array(m);
    st.beams.forEach((b, i) => {
      this.ba[i] = b.a;
      this.bb[i] = b.b;
      this.bk[i] = b.k;
      this.bc[i] = b.c;
      this.bYield[i] = b.yieldF;
      this.bBreak[i] = b.breakStrain;
      this.bBreakF[i] = b.breakF;
      this.bType[i] = b.type;
      this.bMin[i] = b.Lmin ?? 0;
      this.bMax[i] = b.Lmax ?? 0;
    });
    this.hull = new Int32Array(st.hull);
    let cx = 0,
      cy = 0,
      cz = 0;
    const refs = this.refNodes();
    for (const r of refs) {
      cx += this.rest[r * 3]!;
      cy += this.rest[r * 3 + 1]!;
      cz += this.rest[r * 3 + 2]!;
    }
    this.restCentroid = [cx / refs.length, cy / refs.length, cz / refs.length];
    this.basis(this.rest, this.bRest);
    const driven = spec.drive === 'fwd' ? [1, 1, 0, 0] : spec.drive === 'rwd' ? [0, 0, 1, 1] : [0.4, 0.4, 0.6, 0.6];
    this.wheels = st.wheels.map((w, i) => ({
      ...w,
      radius: spec.wheelR,
      omega: 0,
      spin: 0,
      steer: 0,
      driven: driven[i]! * 0.5,
      load: 0,
      slip: 0,
      slipSpeed: 0,
      contact: false,
      surf: 4,
      detached: false,
      ax: 1,
      ay: 0,
      az: 0,
      absCut: 0,
    }));
    this.repair();
  }

  private refNodes(): number[] {
    const r = this.st.refs;
    return [...r.front, ...r.rear];
  }

  /** Restore every beam and place the car at (x, y, z) facing yaw (0 = −z). */
  repair(): void {
    const st = this.st;
    for (let i = 0; i < this.nb; i++) {
      const a = this.ba[i]!;
      const b = this.bb[i]!;
      const L = Math.hypot(this.rest[a * 3]! - this.rest[b * 3]!, this.rest[a * 3 + 1]! - this.rest[b * 3 + 1]!, this.rest[a * 3 + 2]! - this.rest[b * 3 + 2]!);
      this.bOrig[i] = L;
      this.bL0[i] = st.beams[i]!.L0 ?? L;
      this.bAlive[i] = 1;
    }
    for (const w of this.wheels) {
      w.detached = false;
      w.omega = 0;
    }
    this.damage = 0;
    this.brokenBeams = 0;
    this.engineOn = true;
    this.submerged = 0;
  }

  place(x: number, y: number, z: number, yaw: number): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (let i = 0; i < this.n; i++) {
      const lx = this.rest[i * 3]!;
      const ly = this.rest[i * 3 + 1]!;
      const lz = this.rest[i * 3 + 2]!;
      // Yaw about +y: forward (−z) turns toward −x for positive yaw.
      this.pos[i * 3] = x + lx * c + lz * s;
      this.pos[i * 3 + 1] = y + ly;
      this.pos[i * 3 + 2] = z - lx * s + lz * c;
      this.vel[i * 3] = this.vel[i * 3 + 1] = this.vel[i * 3 + 2] = 0;
    }
    for (const w of this.wheels) w.omega = 0;
    this.rpm = this.spec.engine.idle;
    this.gear = 1;
    this.computeFrame();
  }

  /** Give the whole car a velocity along its forward axis. */
  launch(speed: number): void {
    this.computeFrame();
    const f = this.frame;
    for (let i = 0; i < this.n; i++) {
      this.vel[i * 3] = f.fx * speed;
      this.vel[i * 3 + 1] = f.fy * speed;
      this.vel[i * 3 + 2] = f.fz * speed;
    }
    for (const w of this.wheels) w.omega = speed / w.radius;
  }

  /** Orthonormal [right, up, fwd] (column-major 9) from ref node positions in `P`. */
  private basis(P: Float64Array, out: Float64Array): void {
    const r = this.st.refs;
    const avg = (ids: number[], o: number) => {
      let s = 0;
      for (const i of ids) s += P[i * 3 + o]!;
      return s / ids.length;
    };
    let fx = avg(r.front, 0) - avg(r.rear, 0);
    let fy = avg(r.front, 1) - avg(r.rear, 1);
    let fz = avg(r.front, 2) - avg(r.rear, 2);
    let l = Math.hypot(fx, fy, fz) || 1;
    fx /= l;
    fy /= l;
    fz /= l;
    let rx = avg(r.right, 0) - avg(r.left, 0);
    let ry = avg(r.right, 1) - avg(r.left, 1);
    let rz = avg(r.right, 2) - avg(r.left, 2);
    let ux = ry * fz - rz * fy;
    let uy = rz * fx - rx * fz;
    let uz = rx * fy - ry * fx;
    l = Math.hypot(ux, uy, uz) || 1;
    ux /= l;
    uy /= l;
    uz /= l;
    rx = fy * uz - fz * uy;
    ry = fz * ux - fx * uz;
    rz = fx * uy - fy * ux;
    out[0] = rx;
    out[1] = ry;
    out[2] = rz;
    out[3] = ux;
    out[4] = uy;
    out[5] = uz;
    out[6] = fx;
    out[7] = fy;
    out[8] = fz;
  }

  /**
   * Chassis frame: the rotation that takes the rest basis of the reference nodes to their current
   * basis (the rest basis needn't be level — floors rise toward the bumpers).
   */
  computeFrame(): void {
    const B = this.bCur;
    this.basis(this.pos, B);
    const A = this.bRest;
    // Rot = B · Aᵀ ; frame axes are Rot applied to local x, y and −z.
    const rot = (i: number, j: number) => B[i]! * A[j]! + B[3 + i]! * A[3 + j]! + B[6 + i]! * A[6 + j]!;
    const f = this.frame;
    f.rx = rot(0, 0);
    f.ry = rot(1, 0);
    f.rz = rot(2, 0);
    f.ux = rot(0, 1);
    f.uy = rot(1, 1);
    f.uz = rot(2, 1);
    f.fx = -rot(0, 2);
    f.fy = -rot(1, 2);
    f.fz = -rot(2, 2);
    const P = this.pos;
    const refs = this.refNodes();
    let cx = 0,
      cy = 0,
      cz = 0;
    for (const i of refs) {
      cx += P[i * 3]!;
      cy += P[i * 3 + 1]!;
      cz += P[i * 3 + 2]!;
    }
    cx /= refs.length;
    cy /= refs.length;
    cz /= refs.length;
    const [lx, ly, lz] = this.restCentroid;
    f.ox = cx - (f.rx * lx + f.ux * ly - f.fx * lz);
    f.oy = cy - (f.ry * lx + f.uy * ly - f.fy * lz);
    f.oz = cz - (f.rz * lx + f.uz * ly - f.fz * lz);
  }

  /** Mass-weighted centre and velocity. */
  centre(out: Float64Array): void {
    let x = 0,
      y = 0,
      z = 0,
      vx = 0,
      vy = 0,
      vz = 0;
    for (let i = 0; i < this.n; i++) {
      const m = this.mass[i]!;
      x += this.pos[i * 3]! * m;
      y += this.pos[i * 3 + 1]! * m;
      z += this.pos[i * 3 + 2]! * m;
      vx += this.vel[i * 3]! * m;
      vy += this.vel[i * 3 + 1]! * m;
      vz += this.vel[i * 3 + 2]! * m;
    }
    const M = this.totalMass;
    out[0] = x / M;
    out[1] = y / M;
    out[2] = z / M;
    out[3] = vx / M;
    out[4] = vy / M;
    out[5] = vz / M;
  }

  // ------------------------------------------------------------------ per frame
  /** Driver inputs → steering angle, gear changes. Runs once per rendered frame. */
  frameUpdate(dt: number): void {
    const c = this.ctl;
    const v = Math.abs(this.fwdSpeed);
    const lockF = Math.max(0.2, 1 / (1 + (v * v) / 700));
    const target = c.steer * lockF;
    const rate = 2.6 * dt;
    this.steer += Math.max(-rate, Math.min(rate, target - this.steer));
    const spec = this.spec;
    // Gearbox.
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    const nG = spec.gears.length;
    if (this.autoGearbox) {
      if (this.gear >= 1) {
        // Reverse: brake held at a standstill.
        if (v < 0.8 && c.brake > 0.5 && c.throttle < 0.1) {
          this.reverseHold += dt;
          if (this.reverseHold > 0.35) {
            this.gear = -1;
            this.reverseHold = 0;
          }
        } else this.reverseHold = 0;
        // Shift on road speed, not wheel speed, so wheelspin doesn't run up the gears.
        const red = spec.engine.redline;
        const rpmAt = (g: number) => ((v / spec.wheelR) * spec.gears[g - 1]! * spec.final * 60) / (2 * Math.PI);
        const cur = Math.max(rpmAt(this.gear), Math.min(this.rpm, rpmAt(this.gear) * 1.15));
        const up = red * (0.6 + 0.34 * Math.max(c.throttle, 0.15));
        this.sinceShift += dt;
        if (this.shiftTimer <= 0 && this.sinceShift > 0.6 && this.gear < nG && cur > up && this.anyContact()) {
          this.gear++;
          this.shiftTimer = 0.2;
          this.sinceShift = 0;
        } else if (this.shiftTimer <= 0 && this.sinceShift > 0.6 && this.gear > 1) {
          const down = red * (0.3 + 0.3 * c.throttle);
          if (rpmAt(this.gear) < down && rpmAt(this.gear - 1) < red * 0.86) {
            this.gear--;
            this.shiftTimer = 0.16;
            this.sinceShift = 0;
          }
        }
      } else if (this.gear === -1) {
        if (v < 0.8 && c.throttle > 0.5 && c.brake < 0.1) {
          this.reverseHold += dt;
          if (this.reverseHold > 0.2) {
            this.gear = 1;
            this.reverseHold = 0;
          }
        } else this.reverseHold = 0;
      } else this.gear = 1;
    } else {
      const now = performance.now();
      if ((c.shiftUp || c.shiftDown) && now - this.lastShiftReq > 180) {
        this.lastShiftReq = now;
        if (c.shiftUp && this.gear < nG) this.gear = this.gear === -1 ? 0 : this.gear + 1;
        if (c.shiftDown && this.gear > -1) this.gear = this.gear === 0 ? -1 : this.gear - 1;
        this.shiftTimer = 0.12;
      }
    }
    for (const w of this.wheels) w.spin = (w.spin + w.omega * dt) % (Math.PI * 2);
  }

  private anyContact(): boolean {
    for (const w of this.wheels) if (w.contact) return true;
    return false;
  }

  /** Inputs as the driver means them: in auto reverse, the pedals swap. */
  private pedals(): { thr: number; brk: number } {
    const c = this.ctl;
    if (this.autoGearbox && this.gear === -1) return { thr: c.brake, brk: c.throttle };
    return { thr: c.throttle, brk: c.brake };
  }

  engineTorque(rpm: number): number {
    const e = this.spec.engine;
    const x = rpm / e.peakRpm;
    let k: number;
    if (x < 1) k = 0.5 + 0.5 * Math.sin((Math.PI / 2) * Math.max(0, (rpm - e.idle * 0.5) / (e.peakRpm - e.idle * 0.5)));
    else k = 1 - 0.32 * ((rpm - e.peakRpm) / (e.redline - e.peakRpm)) ** 2;
    return e.torque * Math.max(0.2, k);
  }

  // ------------------------------------------------------------------ substep
  /** Forces: gravity, beams, aero, tires, drivetrain, ground & statics. */
  forces(dt: number, hf: Heightfield, statics: Statics): void {
    const n = this.n;
    const P = this.pos;
    const V = this.vel;
    const F = this.frc;
    for (let i = 0; i < n; i++) {
      F[i * 3] = 0;
      F[i * 3 + 1] = -G * this.mass[i]!;
      F[i * 3 + 2] = 0;
    }
    this.computeFrame();
    const fr = this.frame;
    // Chassis velocity (ref average) for aero.
    let cvx = 0,
      cvy = 0,
      cvz = 0;
    const refs = this.st.refs.front;
    for (const r of refs) {
      cvx += V[r * 3]!;
      cvy += V[r * 3 + 1]!;
      cvz += V[r * 3 + 2]!;
    }
    cvx /= refs.length;
    cvy /= refs.length;
    cvz /= refs.length;
    this.speed = Math.hypot(cvx, cvy, cvz);
    this.fwdSpeed = cvx * fr.fx + cvy * fr.fy + cvz * fr.fz;
    // Aero drag as a deceleration on every node (+ a little downforce with speed).
    const drag = (0.5 * 1.2 * this.spec.cdA * this.speed) / this.totalMass;
    const down = (0.06 * this.speed * this.speed) / this.totalMass;
    for (let i = 0; i < n; i++) {
      const m = this.mass[i]!;
      F[i * 3] -= drag * m * V[i * 3]! + down * m * fr.ux;
      F[i * 3 + 1] -= drag * m * V[i * 3 + 1]! + down * m * fr.uy;
      F[i * 3 + 2] -= drag * m * V[i * 3 + 2]! + down * m * fr.uz;
    }

    // Beams.
    let plastic = 0;
    const nb = this.nb;
    for (let i = 0; i < nb; i++) {
      if (!this.bAlive[i]) continue;
      const a = this.ba[i]! * 3;
      const b = this.bb[i]! * 3;
      const dx = P[b]! - P[a]!;
      const dy = P[b + 1]! - P[a + 1]!;
      const dz = P[b + 2]! - P[a + 2]!;
      const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (L < 1e-6) continue;
      const ix = dx / L;
      const iy = dy / L;
      const iz = dz / L;
      const rv = (V[b]! - V[a]!) * ix + (V[b + 1]! - V[a + 1]!) * iy + (V[b + 2]! - V[a + 2]!) * iz;
      const k = this.bk[i]!;
      let L0 = this.bL0[i]!;
      let f = k * (L - L0);
      const type = this.bType[i]!;
      if (type === BeamType.Spring) {
        const lo = this.bMin[i]!;
        const hi = this.bMax[i]!;
        if (L < lo) f -= k * 14 * (lo - L) + 4 * this.bc[i]! * Math.min(0, rv);
        else if (L > hi) f += k * 10 * (L - hi);
      } else {
        const y = this.bYield[i]!;
        if (y !== Infinity) {
          const orig = this.bOrig[i]!;
          const strain = (L0 - orig) / orig;
          const yEff = y * (1 + TUNE.harden * Math.abs(strain));
          if (f > yEff) {
            const d = (f - yEff) / k;
            L0 += d;
            plastic += yEff * d;
            f = yEff;
          } else if (f < -yEff && L0 > orig * 0.2) {
            const d = (-f - yEff) / k;
            L0 -= d;
            plastic += yEff * d;
            f = -yEff;
          }
          this.bL0[i] = L0;
        }
        if (L > this.bOrig[i]! * (1 + this.bBreak[i]!) || Math.abs(f) > this.bBreakF[i]!) {
          this.bAlive[i] = 0;
          this.brokenBeams++;
          if (type === BeamType.Arm) this.checkDetach();
          continue;
        }
      }
      if (type === BeamType.Spring && Math.abs(f) > this.bBreakF[i]!) {
        this.bAlive[i] = 0;
        this.brokenBeams++;
        this.checkDetach();
        continue;
      }
      f += this.bc[i]! * rv;
      this.bStress[i] = f;
      const fx = f * ix;
      const fy = f * iy;
      const fz = f * iz;
      F[a] += fx;
      F[a + 1] += fy;
      F[a + 2] += fz;
      F[b] -= fx;
      F[b + 1] -= fy;
      F[b + 2] -= fz;
    }
    this.crashEnergy += plastic;
    this.damage += plastic;

    this.antiRoll();
    this.tires(dt, hf, statics);

    // Node contacts with terrain, statics and water.
    const S = tmp;
    let scrape = 0;
    let sub = 0;
    const water = hf.water;
    for (let i = 0; i < n; i++) {
      if (this.hubFlag[i]) continue;
      const o = i * 3;
      const px = P[o]!;
      const py = P[o + 1]!;
      const pz = P[o + 2]!;
      const m = this.mass[i]!;
      if (py < water) {
        sub++;
        const d = Math.min(1, (water - py) * 2);
        F[o + 1] += G * m * 0.62 * d;
        F[o] -= V[o]! * m * 1.6 * d;
        F[o + 1] -= V[o + 1]! * m * 2.4 * d;
        F[o + 2] -= V[o + 2]! * m * 1.6 * d;
      }
      const h = hf.height(px, pz);
      if (py < h + 0.05) {
        hf.sample(px, pz, S);
        const pen = (S[0]! - py) * S[2]!;
        if (pen > 0) scrape += this.contactForce(i, pen, S[1]!, S[2]!, S[3]!, 0.55 * SURFACE[S[4]!]!.grip, dt, K_GROUND, C_GROUND);
      }
      if (statics.contact(px, py, pz, 0.03, tmp2)) scrape += this.contactForce(i, tmp2[0]!, tmp2[1]!, tmp2[2]!, tmp2[3]!, 0.5, dt, K_STATIC, C_STATIC);
    }
    this.scrape = Math.max(this.scrape * 0.995, scrape);
    this.submerged = sub / n;
    if (this.engineOn && P[this.st.intake * 3 + 1]! < water) this.engineOn = false;
  }

  /** Penalty contact on node i; returns sliding speed (for scrape sounds). */
  private contactForce(i: number, pen: number, nx: number, ny: number, nz: number, mu: number, dt: number, K: number, C: number): number {
    const o = i * 3;
    const V = this.vel;
    const F = this.frc;
    const m = this.mass[i]!;
    const vn = V[o]! * nx + V[o + 1]! * ny + V[o + 2]! * nz;
    let fn = K * pen - C * vn;
    if (fn < 0) fn = 0;
    F[o] += fn * nx;
    F[o + 1] += fn * ny;
    F[o + 2] += fn * nz;
    const tx = V[o]! - vn * nx;
    const ty = V[o + 1]! - vn * ny;
    const tz = V[o + 2]! - vn * nz;
    const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
    if (vt > 1e-4) {
      const ft = Math.min(mu * fn, (vt * m) / dt * 0.5) / vt;
      F[o] -= tx * ft;
      F[o + 1] -= ty * ft;
      F[o + 2] -= tz * ft;
    }
    return vt;
  }

  private checkDetach(): void {
    for (const w of this.wheels) {
      if (w.detached) continue;
      const armsGone = !this.bAlive[w.arms[0]] && !this.bAlive[w.arms[1]];
      const springGone = !this.bAlive[w.spring];
      if (armsGone || (springGone && (!this.bAlive[w.arms[0]] || !this.bAlive[w.arms[1]]))) {
        w.detached = true;
        for (const b of [...w.arms, w.spring]) this.bAlive[b] = 0;
      }
    }
  }

  private springLen(w: WheelState): number {
    const a = this.ba[w.spring]! * 3;
    const b = this.bb[w.spring]! * 3;
    const P = this.pos;
    return Math.hypot(P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!);
  }

  private antiRoll(): void {
    const w = this.wheels;
    for (let axle = 0; axle < 2; axle++) {
      const L = w[axle * 2]!;
      const R = w[axle * 2 + 1]!;
      if (L.detached || R.detached) continue;
      const k = this.spec.arb[axle]!;
      const dl = L.springStatic - this.springLen(L);
      const dr = R.springStatic - this.springLen(R);
      const f = k * (dl - dr);
      this.pushSpring(L, -f);
      this.pushSpring(R, f);
    }
  }

  /** Force along a coilover (positive extends it). */
  private pushSpring(w: WheelState, f: number): void {
    const a = this.ba[w.spring]! * 3;
    const b = this.bb[w.spring]! * 3;
    const P = this.pos;
    const F = this.frc;
    const dx = P[b]! - P[a]!;
    const dy = P[b + 1]! - P[a + 1]!;
    const dz = P[b + 2]! - P[a + 2]!;
    const L = Math.hypot(dx, dy, dz) || 1;
    F[b] += (f * dx) / L;
    F[b + 1] += (f * dy) / L;
    F[b + 2] += (f * dz) / L;
    F[a] -= (f * dx) / L;
    F[a + 1] -= (f * dy) / L;
    F[a + 2] -= (f * dz) / L;
  }

  private tires(dt: number, hf: Heightfield, statics: Statics): void {
    const spec = this.spec;
    const fr = this.frame;
    const P = this.pos;
    const V = this.vel;
    const F = this.frc;
    const { thr: thrIn, brk } = this.pedals();
    const thr = thrIn * (1 - this.tcsCut);
    let maxSlip = 0;
    const e = spec.engine;
    const shifting = this.shiftTimer > 0;
    const gear = this.gear;
    const ratio = gear === 0 || shifting ? 0 : (gear > 0 ? spec.gears[gear - 1]! : -spec.reverse) * spec.final;
    // Driven wheel speed → engine.
    let wSum = 0,
      wShare = 0;
    for (const w of this.wheels)
      if (w.driven > 0 && !w.detached) {
        wSum += w.omega * w.driven;
        wShare += w.driven;
      }
    const wAvg = wShare > 0 ? wSum / wShare : 0;
    const coupledRpm = (Math.abs(wAvg * ratio) * 60) / (2 * Math.PI);
    const launchRpm = e.idle + (Math.min(e.redline * 0.55, e.peakRpm * 0.85) - e.idle) * thr;
    let engT = 0;
    let clutchLocked = false;
    if (!this.engineOn) {
      this.rpm += (0 - this.rpm) * Math.min(1, dt * 3);
    } else if (ratio === 0) {
      const target = e.idle + (e.redline - e.idle) * thr;
      this.rpm += (target - this.rpm) * Math.min(1, dt * (thr > 0 ? 6 : 3));
    } else if (coupledRpm < launchRpm && coupledRpm < e.idle * 1.6 + thr * 2000) {
      // Clutch slipping: the engine holds launch revs and pushes what it makes.
      this.rpm += (Math.max(e.idle, launchRpm) - this.rpm) * Math.min(1, dt * 8);
      engT = this.engineTorque(this.rpm) * (thr * 0.9 + 0.08);
    } else {
      clutchLocked = true;
      this.rpm = Math.max(e.idle * 0.85, coupledRpm);
      engT = thr > 0 ? this.engineTorque(this.rpm) * thr : 0;
      engT -= (1 - thr) * (e.torque * 0.08 + this.rpm * 0.006 * (e.torque / 300));
      if (this.rpm > e.redline) engT = Math.min(engT, -e.torque * 0.2);
    }
    const axleT = engT * ratio;
    const reflectedI = clutchLocked ? e.inertia * ratio * ratio : 0;

    for (let wi = 0; wi < 4; wi++) {
      const w = this.wheels[wi]!;
      const h = w.hub * 3;
      const px = P[h]!;
      const py = P[h + 1]!;
      const pz = P[h + 2]!;
      const R = w.radius;
      // Axle direction.
      let ax: number, ay: number, az: number;
      if (w.detached) {
        ax = w.ax;
        ay = w.ay;
        az = w.az;
      } else {
        let st = 0;
        if (w.front) {
          const lock = (spec.steerLock * Math.PI) / 180;
          const base = this.steer * lock;
          // Ackermann: the inside wheel turns more.
          const inside = (base > 0) === w.right;
          st = base * (inside ? 1.08 : 0.93);
        }
        w.steer = st;
        const c = Math.cos(st);
        const s = Math.sin(st);
        // Axle = right·cos − fwd·sin, so the rolling direction (up × axle) turns right for st > 0.
        ax = fr.rx * c - fr.fx * s;
        ay = fr.ry * c - fr.fy * s;
        az = fr.rz * c - fr.fz * s;
        w.ax = ax;
        w.ay = ay;
        w.az = az;
      }
      // Contact: terrain, then statics (bridges, ramps, kerbs).
      hf.sample(px, pz, tmp);
      let pen = R - (py - tmp[0]!) * tmp[2]!;
      let nx = tmp[1]!,
        ny = tmp[2]!,
        nz = tmp[3]!;
      let surf = tmp[4]!;
      let mu = SURFACE[surf]!.grip;
      if (statics.contact(px, py, pz, R, tmp2) && tmp2[0]! > pen) {
        pen = tmp2[0]!;
        nx = tmp2[1]!;
        ny = tmp2[2]!;
        nz = tmp2[3]!;
        surf = tmp2[5]!;
        mu = ny > 0.7 ? SURFACE[surf]!.grip : 0.5;
      }
      const I = 1.1 * R * R * 10 + reflectedI * w.driven;
      let driveT = w.detached ? 0 : axleT * w.driven;
      // Brakes (+ handbrake on the rear).
      let brakeT = brk * spec.brake * 2 * (w.front ? spec.brakeBias : 1 - spec.brakeBias);
      if (!w.front) brakeT += this.ctl.handbrake * spec.brake * 2.2;
      if (w.detached) brakeT = 0;
      w.contact = pen > 0;
      w.surf = surf;
      let Fx = 0;
      if (pen > 0) {
        const vx0 = V[h]!,
          vy0 = V[h + 1]!,
          vz0 = V[h + 2]!;
        const vn = vx0 * nx + vy0 * ny + vz0 * nz;
        let Fz = K_TIRE * pen - C_TIRE * vn;
        if (Fz < 0) Fz = 0;
        if (Fz > 6e4) Fz = 6e4;
        // Forward along the ground: n × axle; side: the axle in the ground plane.
        let fx = ny * az - nz * ay;
        let fy = nz * ax - nx * az;
        let fz = nx * ay - ny * ax;
        let l = Math.hypot(fx, fy, fz) || 1;
        fx /= l;
        fy /= l;
        fz /= l;
        let sx = fy * nz - fz * ny;
        let sy = fz * nx - fx * nz;
        let sz = fx * ny - fy * nx;
        l = Math.hypot(sx, sy, sz) || 1;
        sx /= l;
        sy /= l;
        sz /= l;
        const vlong = vx0 * fx + vy0 * fy + vz0 * fz;
        const vlat = vx0 * sx + vy0 * sy + vz0 * sz;
        const denom = Math.max(Math.abs(vlong), 2.5);
        const wR = w.omega * R;
        const slx = (wR - vlong) / denom / SX_PEAK;
        const sly = -vlat / denom / SY_PEAK;
        const s = Math.sqrt(slx * slx + sly * sly);
        const Fz0 = (this.totalMass * G) / 4;
        const muEff = mu * spec.grip * (1.08 - 0.08 * (Fz / Fz0));
        let Fy = 0;
        if (s > 1e-6) {
          const Fm = muEff * Fz * Math.sin(MF_C * Math.atan(MF_B * s));
          Fx = (Fm * slx) / s;
          Fy = (Fm * sly) / s;
        }
        // Rolling resistance.
        const roll = SURFACE[surf]!.roll * Fz;
        Fx -= Math.abs(vlong) > 0.05 ? Math.sign(vlong) * roll : 0;
        // Surface roughness: small vertical noise on dirt/grass.
        const bump = SURFACE[surf]!.bump;
        const noise = bump > 0 ? (Math.random() - 0.5) * bump * K_TIRE * Math.min(1, Math.abs(vlong) / 8) : 0;
        F[h] += nx * (Fz + noise) + fx * Fx + sx * Fy;
        F[h + 1] += ny * (Fz + noise) + fy * Fx + sy * Fy;
        F[h + 2] += nz * (Fz + noise) + fz * Fx + sz * Fy;
        w.load = Fz;
        w.slip = Math.min(3, s);
        w.slipSpeed = Math.hypot(wR - vlong, vlat);
        // ABS: back off a wheel that's locking under braking.
        if (this.abs && brakeT > 0 && Math.abs(vlong) > 2 && (wR - vlong) / denom < -0.14 * Math.sign(vlong || 1)) w.absCut = Math.min(0.85, w.absCut + dt * 30);
        else w.absCut = Math.max(0, w.absCut - dt * 12);
        brakeT *= 1 - w.absCut;
        if (w.driven > 0) maxSlip = Math.max(maxSlip, ((wR - vlong) / denom) * Math.sign(vlong || 1) * (this.gear < 0 ? -1 : 1));
      } else {
        w.load = 0;
        w.slip = 0;
        w.slipSpeed = 0;
      }
      // Spin: drive − tire reaction, then brakes (which can stop the wheel but not reverse it).
      w.omega += (dt * (driveT - Fx * R)) / I;
      const db = (dt * (brakeT + 1)) / I;
      if (Math.abs(w.omega) <= db) w.omega = 0;
      else w.omega -= Math.sign(w.omega) * db;
    }
    // Traction control: trims the throttle while the driven wheels spin up.
    if (this.tcs && maxSlip > 0.16) this.tcsCut = Math.min(0.9, this.tcsCut + dt * 9 * (maxSlip - 0.16) * 10);
    else this.tcsCut = Math.max(0, this.tcsCut - dt * 3);
  }

  integrate(dt: number): void {
    const n3 = this.n * 3;
    const P = this.pos;
    const V = this.vel;
    const F = this.frc;
    let x0 = 1e9,
      y0 = 1e9,
      z0 = 1e9,
      x1 = -1e9,
      y1 = -1e9,
      z1 = -1e9;
    for (let o = 0; o < n3; o += 3) {
      const im = this.im[o / 3]! * dt;
      V[o] += F[o]! * im;
      V[o + 1] += F[o + 1]! * im;
      V[o + 2] += F[o + 2]! * im;
      const x = (P[o] += V[o]! * dt);
      const y = (P[o + 1] += V[o + 1]! * dt);
      const z = (P[o + 2] += V[o + 2]! * dt);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    const A = this.aabb;
    A[0] = x0;
    A[1] = y0;
    A[2] = z0;
    A[3] = x1;
    A[4] = y1;
    A[5] = z1;
  }

  /** Is anything wrong with the numbers (NaN after a pathological crash)? */
  broken(): boolean {
    return !Number.isFinite(this.pos[0]!) || !Number.isFinite(this.pos[3]!);
  }
}
