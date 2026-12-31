/**
 * One soft-body vehicle at runtime: nodes (point masses) joined by beams (spring-dampers that
 * yield plastically past a force and tear past a strain), four tire contacts on the hub nodes,
 * and a drivetrain (engine curve, clutch, gearbox, differentials, brakes with ABS).
 * Everything steps at 2 kHz with semi-implicit Euler.
 */
import type { Heightfield } from './heightfield';
import { SURFACE } from './heightfield';
import { CELL, type Statics } from './statics';
import { BeamType, TUNE, type Structure } from './structure';
import { torqueAt, type CarSpec } from './specs';

export interface Controls {
  throttle: number;
  brake: number;
  steer: number; // -1 left … 1 right
  handbrake: number;
  shiftUp: boolean;
  shiftDown: boolean;
}

/** A moment of a car's life (see Vehicle.save). */
export interface Saved {
  keys: string[];
  vals: (number | boolean)[];
  wheels: Partial<WheelState>[];
  pos: Float64Array;
  vel: Float64Array;
  L0: Float64Array;
  alive: Uint8Array;
  esc: Float64Array;
  zones: Float64Array;
  hubs: Float64Array;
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
  /** Toe angle from bent arms (rad): a knocked wheel points the wrong way. */
  toe: number;
}

const G = 9.81;
const K_GROUND = 1.6e6;
const C_GROUND = 2600;
const K_STATIC = 5e6;
const C_STATIC = 5200;
// Per beam lying across a rail; a car on a rail has dozens of them.
const K_RIDGE = 1.5e5;
const C_RIDGE = 450;
const seen: number[] = [];
const reach = [0, 0];
const K_TIRE = 2.4e5;
/** A rim against a curb (N/m). */
const K_RIM = 4e6;
const C_TIRE = 1600;
const MF_C = 1.45;
const MF_B = Math.tan(Math.PI / (2 * MF_C));
const SX_PEAK = 0.11;
const SY_PEAK = 0.12;
/** Loose ground gives way more gradually: its best grip comes at a bigger angle. */
const LOOSE_PEAK = 0.19;
const peakOf = (surf: number): number => (surf === 4 || surf === 6 ? SY_PEAK : LOOSE_PEAK);
/** Lean against the road (sine) from which a car loses side grip, so that it does not tip over. */
const LEAN_FROM = 0.125;
/** Cornering grip grows with speed, as downforce would make it: a held key still turns the car at 200. */
export const gripAt = (v: number): number => 1 + 0.4 * Math.max(0, Math.min(1, (v - 8) / 42));
/** Turn-in help: how hard the car is brought to the rate of turn asked for (1/s), and at most (rad/s²). */
const YAW_GAIN = 9;
const YAW_MOST = 22;
/** Wheel location, fore-and-aft and sideways: stiffness (N/m), damping (N·s/m), and the force that bends it (N). */
const K_HUB = 3.2e6;
const C_HUB = 8e3;
const F_HUB = 2.1e5;
/**
 * Another car pushing the tail out: the push from which it shows, how much more makes a full one, and how
 * long it lasts (s). Then what a full one costs: grip of the rear tires, quickness of an AI driver's hands
 * and share of the steering help. (`tools/crumple-pit-test.ts`: a firm push mostly spins a car, a touch
 * never does, and a player who steers against it at once saves about half.)
 */
const TAIL_FROM = 0.25,
  TAIL_FULL = 0.7,
  TAIL_TIME = 1.1,
  TAIL_SKID = 0.25,
  TAIL_HANDS = 0.65,
  TAIL_AID = 0.12;
/** A tumbling car keeps this rate of roll (rad/s); the road takes this share per second of any more. */
const ROLL_FREE = 6.5;
const ROLL_DRAG = 3;
/** Idle creep speed of an automatic (m/s). */
const CREEP = 1.45;
/** Share of its push a contact keeps while the two part at `vn` (m/s). */
const giveBack = (vn: number): number => (vn <= 0.15 ? 1 : 1 - (1 - TUNE.rebound) * Math.min(1, (vn - 0.15) * 2.5));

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
  /** Automatic: holding the brake at a standstill selects reverse. AI drivers pick gears themselves. */
  autoReverse = true;
  abs = true;
  tcs = true;
  /** Stability control: brakes single wheels when the car yaws away from where it is steered. */
  esc = true;
  /** Counter-steer help: the front wheels lean toward the direction of travel, as castor does. */
  steerAssist = true;
  /** Hands on the wheel: the steering input after the time it takes to turn it (−1 … 1). */
  hand = 0;
  /** Where each hub belongs between its arm mounts: along and across the car, per wheel (m). */
  readonly hubAt = new Float64Array(8);
  private readonly hubRest = new Float64Array(8);
  /** Height of the centre of mass above the wheel centres (m). */
  private readonly cgOverHub: number;
  /** Rate of turn asked for (rad/s, + = right) and how much of the help applies (0 … 1). */
  private yawAsk = 0;
  /**
   * How hard the car has just been knocked about, 0 to 1: it takes about a second to get over a big
   * hit, and all of a roll. Meanwhile the tires have the grip of real ones and nothing holds the car
   * upright, so it slides, spins and tumbles with its full weight instead of snapping back in line.
   */
  shaken = 0;
  /** Crash energy of the last moment (J per kg of car). */
  private knock = 0;
  private yawHelp = 0;
  /**
   * How far another car has pushed the tail out of line, 0 to 1. The rear tires then hold like real ones
   * and the driving aids leave the car alone for about a second, so a firm push behind the middle turns
   * it round. Straight shunts, doors rubbing and hits on the nose do not count.
   */
  tailOut = 0;
  /** Sideways push from other cars a moment ago (m/s given to the whole car), and its turning effect (m²/s). */
  private pushed = 0;
  private pushedTurn = 0;
  /** Grip under the front tires (surface × tire), for the steering help. */
  private frontMu = 1;
  /** Slip angle at which the front tires grip best on what they are standing on (rad). */
  private frontPeak = SY_PEAK;
  /** Pedal position after the foot has moved. */
  private foot = 0;
  private tcsI = 0;
  /** Wheel angle (rad) asked for directly, bypassing the steering aids (AI drivers). */
  steerAngle: number | null = null;
  /** Rate of turn an AI driver wants with it (rad/s, + = right). */
  steerYaw = 0;
  /** Parked by the automatic hold: set after a stop, released by the throttle. */
  hold = false;
  private tcsCut = 0;
  private escBrake = new Float64Array(4);
  private noiseSeed = 1;
  private clock = 0;
  engineOn = true;
  /** Moved from outside (a remote player's car): others collide with it, but its own physics is off. */
  kinematic = false;
  /** Share of full engine power left (front-end damage costs power). */
  engineHealth = 1;
  /** Plastic energy taken by the front, rear, left and right of the body (J). */
  readonly zoneDamage = new Float64Array(4);
  /** How hard the left and the right side were pressed against something solid a moment ago. */
  private readonly blow = [0, 0];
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
  private readonly refs: Int32Array;
  /** Lever arms of the reference nodes: along the car, and across it at each axle (m). */
  private readonly refBase: number;
  private readonly refWidth: [number, number];
  private readonly bZone: Uint8Array;
  /** Body nodes close enough to the ground or a collider to need testing (refreshed every few steps). */
  private readonly near: Uint8Array;
  private nearTick = 0;
  /** Beams that may lie across the top of a rail, and the rail: [beam, box, …]. */
  private readonly across = new Int32Array(1024);
  private acrossN = 0;
  /** Nodes that have broken away from the body, worked out for this many broken beams. */
  readonly loose: Uint8Array;
  private readonly looseFor = new Int32Array(1).fill(-1);
  private bRest = new Float64Array(9);
  private bCur = new Float64Array(9);
  private reverseHold = 0;
  private sinceShift = 0;
  private lastShiftReq = -1;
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
    this.cgOverHub = st.nodes.reduce((q, nd) => q + nd.m * nd.y, 0) / tm - spec.wheelR;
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
    this.refs = Int32Array.from([...st.refs.front, ...st.refs.rear]);
    const at = (r: number) => st.nodes[r]!;
    this.refBase = at(st.refs.rear[1]!).z - at(st.refs.front[1]!).z;
    this.refWidth = [at(st.refs.front[2]!).x - at(st.refs.front[0]!).x, at(st.refs.rear[2]!).x - at(st.refs.rear[0]!).x];
    this.near = new Uint8Array(n);
    this.loose = new Uint8Array(n);
    this.bZone = new Uint8Array(m);
    st.beams.forEach((b, i) => {
      const A = st.nodes[b.a]!,
        B = st.nodes[b.b]!;
      const z = (A.z + B.z) / 2,
        x = (A.x + B.x) / 2;
      this.bZone[i] = z < spec.frontAxle + 0.3 ? 0 : z > spec.rearAxle - 0.1 ? 1 : x < 0 ? 2 : 3;
    });
    let cx = 0,
      cy = 0,
      cz = 0;
    const refs = this.refs;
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
      toe: 0,
    }));
    this.repair();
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
    this.seatHubs(this.rest, 0, 1, 0);
    this.hubRest.set(this.hubAt);
    for (const w of this.wheels) {
      w.detached = false;
      w.omega = 0;
      w.toe = 0;
    }
    this.damage = this.shaken = this.knock = this.tailOut = this.pushed = this.pushedTurn = 0;
    this.zoneDamage.fill(0);
    this.blow[0] = this.blow[1] = 0;
    this.engineHealth = 1;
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
    this.still();
  }

  /**
   * Pick the car up as it is, bends and all, and set it down on its wheels: standing still, facing
   * yaw, on ground that slopes like `up`. What has come off stays where it lies.
   */
  setDown(x: number, y: number, z: number, yaw: number, up: readonly [number, number, number] = [0, 1, 0]): void {
    this.computeFrame();
    const f = { ...this.frame };
    const P = this.pos;
    const gone = this.cameOff();
    const [ux, uy, uz] = up;
    let fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const lean = fx * ux + fz * uz;
    fx -= lean * ux;
    let fy = -lean * uy;
    fz -= lean * uz;
    const l = Math.hypot(fx, fy, fz) || 1;
    fx /= l;
    fy /= l;
    fz /= l;
    const rx = fy * uz - fz * uy,
      ry = fz * ux - fx * uz,
      rz = fx * uy - fy * ux;
    // A bent car may hang lower than its wheels: nothing starts out below the ground.
    let low = 0;
    const at = (i: number): [number, number, number] => {
      const a = P[i * 3]! - f.ox,
        b = P[i * 3 + 1]! - f.oy,
        c = P[i * 3 + 2]! - f.oz;
      return [a * f.rx + b * f.ry + c * f.rz, a * f.ux + b * f.uy + c * f.uz, a * f.fx + b * f.fy + c * f.fz];
    };
    for (let i = 0; i < this.n; i++) if (!gone(i)) low = Math.min(low, at(i)[1] - (this.hubFlag[i] ? this.spec.wheelR : 0));
    for (let i = 0; i < this.n; i++) {
      if (gone(i)) continue;
      const [a, b0, c] = at(i);
      const b = b0 - low;
      P[i * 3] = x + a * rx + b * ux + c * fx;
      P[i * 3 + 1] = y + a * ry + b * uy + c * fy;
      P[i * 3 + 2] = z + a * rz + b * uz + c * fz;
      this.vel[i * 3] = this.vel[i * 3 + 1] = this.vel[i * 3 + 2] = 0;
    }
    this.shaken = this.knock = this.tailOut = this.pushed = this.pushedTurn = 0;
    this.blow[0] = this.blow[1] = 0;
    // Out of the water it runs again.
    this.engineOn = true;
    this.submerged = 0;
    this.still();
  }

  /** Which beams hold was set from outside (a body that came over the net): sort out what hangs on what. */
  recount(): void {
    let dead = 0;
    for (let i = 0; i < this.nb; i++) if (!this.bAlive[i]) dead++;
    this.brokenBeams = dead;
    this.findLoose();
  }

  /** Is this node a scrap of bodywork that nothing holds to the car any more? */
  scrap(i: number): boolean {
    return this.loose[i] === 1 && !this.hubFlag[i];
  }

  /** Tells which nodes have come off the car: torn-off bodywork and lost wheels. (`loose` has every wheel in it.) */
  cameOff(): (i: number) => boolean {
    if (this.looseFor[0] !== this.brokenBeams) this.findLoose();
    const lost = new Set(this.wheels.filter((w) => w.detached).map((w) => w.hub));
    return (i) => (this.hubFlag[i] ? lost.has(i) : this.loose[i] === 1);
  }

  /** Everything that moves by itself, at rest. */
  private still(): void {
    for (const w of this.wheels) w.omega = 0;
    this.rpm = this.spec.engine.power ? 0 : this.spec.engine.idle;
    this.gear = 1;
    this.steer = this.hand = this.foot = this.tcsI = 0;
    this.shiftTimer = 0;
    this.reverseHold = 0;
    this.hold = true;
    this.near.fill(1);
    this.escBrake.fill(0);
    this.speed = this.fwdSpeed = 0;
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
    this.speed = Math.abs(speed);
    this.fwdSpeed = speed;
    this.hold = false;
    // A gear that suits the speed, so a rolling start doesn't begin at 11 000 rpm.
    if (speed > 0) {
      const g = this.spec.gears;
      let k = 0;
      while (k < g.length - 1 && ((speed / this.spec.wheelR) * g[k]! * this.spec.final * 60) / (2 * Math.PI) > this.spec.engine.redline * 0.7) k++;
      this.gear = k + 1;
    }
  }

  /** Orthonormal [right, up, fwd] (column-major 9) from ref node positions in `P`. */
  private basis(P: Float64Array, out: Float64Array): void {
    const r = this.st.refs;
    // Three floor nodes per axle: the averages give the forward axis, the sides the right axis.
    const f0 = r.front[0]! * 3,
      f1 = r.front[1]! * 3,
      f2 = r.front[2]! * 3;
    const r0 = r.rear[0]! * 3,
      r1 = r.rear[1]! * 3,
      r2 = r.rear[2]! * 3;
    let fx = (P[f0]! + P[f1]! + P[f2]! - P[r0]! - P[r1]! - P[r2]!) / 3;
    let fy = (P[f0 + 1]! + P[f1 + 1]! + P[f2 + 1]! - P[r0 + 1]! - P[r1 + 1]! - P[r2 + 1]!) / 3;
    let fz = (P[f0 + 2]! + P[f1 + 2]! + P[f2 + 2]! - P[r0 + 2]! - P[r1 + 2]! - P[r2 + 2]!) / 3;
    let l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    fx /= l;
    fy /= l;
    fz /= l;
    let rx = (P[f2]! + P[r2]! - P[f0]! - P[r0]!) / 2;
    let ry = (P[f2 + 1]! + P[r2 + 1]! - P[f0 + 1]! - P[r0 + 1]!) / 2;
    let rz = (P[f2 + 2]! + P[r2 + 2]! - P[f0 + 2]! - P[r0 + 2]!) / 2;
    let ux = ry * fz - rz * fy;
    let uy = rz * fx - rx * fz;
    let uz = rx * fy - ry * fx;
    l = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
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
    const refs = this.refs;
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
  /** Driver inputs → steering angle, gear changes, assists, damage state. Runs once per tick. */
  frameUpdate(dt: number): void {
    this.clock += dt;
    const c = this.ctl;
    const v = Math.abs(this.fwdSpeed);
    // The right foot takes a moment to go down and less to come up.
    this.foot += Math.max(-14 * dt, Math.min(8 * dt, this.pedals().thr - this.foot));
    this.shake(dt);
    this.steerUpdate(dt, v);
    this.yawHelp *= (1 - this.shaken) * (1 - this.tailOut);
    this.stability();
    this.condition();
    this.tearOff(dt);
    // Automatic hold: a car stopped on the brake stays put until the throttle is pressed.
    const thrPressed = this.autoGearbox && this.gear === -1 ? c.brake : c.throttle;
    if (thrPressed > 0.03) this.hold = false;
    else if (this.autoGearbox && v < 0.35 && this.speed < 0.5 && c.brake > 0.1 && this.gear !== -1) this.hold = true;
    const spec = this.spec;
    // Gearbox.
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    const nG = spec.gears.length;
    if (this.autoGearbox) {
      if (this.gear >= 1) {
        // Reverse: brake held at a standstill.
        if (this.autoReverse && v < 0.8 && c.brake > 0.5 && c.throttle < 0.1) {
          this.reverseHold += dt;
          if (this.reverseHold > 0.35) {
            this.gear = -1;
            this.hold = false;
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
      if ((c.shiftUp || c.shiftDown) && this.clock - this.lastShiftReq > 0.18) {
        this.lastShiftReq = this.clock;
        if (c.shiftUp && this.gear < nG) this.gear = this.gear === -1 ? 0 : this.gear + 1;
        if (c.shiftDown && this.gear > -1) this.gear = this.gear === 0 ? -1 : this.gear - 1;
        this.shiftTimer = 0.12;
      }
    }
    for (const w of this.wheels) w.spin = (w.spin + w.omega * dt) % (Math.PI * 2);
  }

  /** Another car presses on node i with this force (N, world axes) during one physics step. */
  leanedOn(i: number, x: number, y: number, z: number, dt: number): void {
    const f = this.frame;
    const s = ((x * f.rx + y * f.ry + z * f.rz) * dt) / this.totalMass;
    this.pushed += s;
    this.pushedTurn += s * (this.rest[i * 3 + 2]! - (this.spec.frontAxle + this.spec.rearAxle) / 2);
  }

  /** Keep track of hits and of tumbling. */
  private shake(dt: number): void {
    this.knock *= Math.exp(-dt / 0.12);
    // Pushed by the tail? Then the push acts behind the middle: the turning effect has its sign.
    const lever = this.pushedTurn * Math.sign(this.pushed) - 0.5 * Math.abs(this.pushed);
    this.tailOut = Math.max(0, this.tailOut - dt / TAIL_TIME, Math.min(1, (lever - TAIL_FROM) / TAIL_FULL));
    this.pushed *= Math.exp(-dt / 0.3);
    this.pushedTurn *= Math.exp(-dt / 0.3);
    this.blow[0] *= Math.exp(-dt / 0.3);
    this.blow[1] *= Math.exp(-dt / 0.3);
    let down = 0;
    for (const w of this.wheels) if (w.contact && !w.detached) down++;
    const over = this.frame.uy < 0.75 && down < 3 ? 1 : 0;
    this.shaken = Math.max(0, this.shaken - dt / 1.1, over, Math.min(1, (this.knock - 2) / 6));
  }

  /** Widest wheel angle the steering reaches at this speed (rad). */
  private steerRange(v: number): number {
    const lock = (this.spec.steerLock * Math.PI) / 180;
    // Full lock for parking; at speed only a little past the tires' best slip angle, so holding a
    // key corners hard without scrubbing the front tires off the road.
    const t = Math.max(0, Math.min(1, (v - 4) / 20));
    const k = t * t * (3 - 2 * t);
    return lock + (Math.min(lock, 0.115 + 1.1 / Math.max(9, v)) - lock) * k;
  }

  /**
   * Wheel angle for this tick. With the steering help on, the input asks for a rate of turn, from
   * nothing up to what the front tires can hold at this speed, and the wheels are pointed that far
   * off the direction the front axle is really moving. So a held key corners at the limit without
   * scrubbing wide, a slide is met with opposite lock, and letting go straightens the car.
   */
  private steerUpdate(dt: number, v: number): void {
    const lock = (this.spec.steerLock * Math.PI) / 180;
    this.yawHelp = 0;
    if (this.steerAngle !== null) {
      const want = Math.max(-1, Math.min(1, this.steerAngle / lock));
      // (Caught out by a push, a driver takes a moment to find the opposite lock.)
      const quick = 4 * (1 - TAIL_HANDS * this.tailOut) * dt;
      this.steer += Math.max(-quick, Math.min(quick, want - this.steer));
      this.hand = this.steer;
      if (this.steerYaw && this.fwdSpeed > 6 && this.ctl.handbrake < 0.3 && this.wheels[0]!.contact && this.wheels[1]!.contact) {
        const most = (0.95 * this.frontMu * G) / v;
        this.yawAsk = Math.max(-most, Math.min(most, this.steerYaw));
        const tail = this.tailSlip() * Math.sign(this.yawAsk);
        if (tail < -0.1) this.yawAsk *= Math.max(-0.4, 1 - (-tail - 0.1) / 0.14);
        this.yawHelp = 0.6 * Math.max(0, Math.min(1, 1.6 - Math.abs(this.yawRate()) / Math.max(0.5, most)));
      }
      return;
    }
    // Hands: quicker to straighten or change direction than to wind lock on, calmer with speed.
    const u = this.ctl.steer;
    const off = u * this.hand < 0 || Math.abs(u) < Math.abs(this.hand);
    const speed = Math.min(1, v / 50);
    const turn = (off ? 16 : 13) - 4 * speed;
    this.hand += Math.max(-turn * dt, Math.min(turn * dt, u - this.hand));
    let angle = this.hand * this.steerRange(v);
    let rate = 1.5;
    if (this.steerAssist && this.fwdSpeed > 3 && (this.wheels[0]!.contact || this.wheels[1]!.contact)) {
      const muG = this.frontMu * G;
      const most = this.mostYaw(v);
      let want = this.hand * most;
      // The tail stepping out: ask for less turn, all the way to none, so braking into a bend swings
      // the car round it and not round itself.
      const tail = this.tailSlip() * Math.sign(want);
      if (this.ctl.handbrake < 0.3 && tail < -0.1) want *= Math.max(-0.4, 1 - (-tail - 0.1) / 0.14);
      const yaw = this.yawRate();
      if (this.ctl.handbrake < 0.3) {
        this.yawAsk = want;
        // Not in a spin (a crash may throw the car round), nor for a wheel that is off the ground or gone.
        const down = (this.wheels[0]!.contact && !this.wheels[0]!.detached ? 0.5 : 0) + (this.wheels[1]!.contact && !this.wheels[1]!.detached ? 0.5 : 0);
        this.yawHelp = down * Math.max(0, Math.min(1, 1.6 - Math.abs(yaw) / Math.max(0.5, most))) * Math.min(1, (this.fwdSpeed - 3) / 4);
      }
      // Share of the front grip to use: what the bend needs, corrected while the car turns too
      // little or too much. A held key keeps some of its bite even then, so slides can be steered.
      let x = (want * v) / muG;
      if (this.ctl.handbrake > 0.3) x = this.hand;
      else {
        const say = 0.75 + 0.9 * (1 - Math.abs(this.hand));
        x += Math.max(-say, Math.min(say, (this.spec.poise * (want - yaw)) / most));
      }
      x = Math.max(-0.985, Math.min(0.985, x));
      // The slip angle that gives this force, from the tire curve run backwards.
      const aim = this.frontSlip() + (this.frontPeak * Math.tan(Math.asin(x) / MF_C)) / MF_B;
      const t = Math.max(0, Math.min(1, (this.fwdSpeed - 3) / 6));
      // Pushed out of line, the car leaves more of the catching to the player.
      angle += (aim - angle) * t * t * (3 - 2 * t) * (1 - TAIL_AID * this.tailOut);
      rate = 1.5 + 3.5 * t;
    }
    const want = Math.max(-lock, Math.min(lock, angle)) / lock;
    this.steer += Math.max((-rate * dt) / lock, Math.min((rate * dt) / lock, want - this.steer));
  }

  /** The quickest turn there is at this speed (rad/s): full lock when slow, all the grip when fast. */
  private mostYaw(v: number): number {
    const slow = (v * Math.tan((this.spec.steerLock * Math.PI * 0.96) / 180)) / (this.spec.rearAxle - this.spec.frontAxle),
      fast = (0.985 * this.frontMu * G) / v;
    return (slow * fast) / Math.pow(slow ** 4 + fast ** 4, 0.25);
  }

  /** How far a person would push the stick to drive as `steerAngle` and `steerYaw` ask (scripted players). */
  handFor(): number {
    const v = this.fwdSpeed;
    const x = v > 4 ? this.steerYaw / this.mostYaw(v) : ((this.steerAngle ?? 0) * 180) / (this.spec.steerLock * Math.PI);
    return Math.max(-1, Math.min(1, x));
  }

  /** Angle between the nose and the front axle's velocity (rad, + = moving right). */
  private frontSlip(): number {
    const f = this.frame;
    const r = this.st.refs.front;
    let x = 0,
      y = 0,
      z = 0;
    for (let i = 0; i < 3; i++) {
      const o = r[i]! * 3;
      x += this.vel[o]!;
      y += this.vel[o + 1]!;
      z += this.vel[o + 2]!;
    }
    return Math.atan2(x * f.rx + y * f.ry + z * f.rz, Math.max(1, x * f.fx + y * f.fy + z * f.fz));
  }

  /** Angle between the nose and the rear axle's velocity (rad, + = moving right). */
  private tailSlip(): number {
    const f = this.frame;
    const r = this.st.refs.rear;
    let x = 0,
      y = 0,
      z = 0;
    for (let i = 0; i < 3; i++) {
      const o = r[i]! * 3;
      x += this.vel[o]!;
      y += this.vel[o + 1]!;
      z += this.vel[o + 2]!;
    }
    return Math.atan2(x * f.rx + y * f.ry + z * f.rz, Math.max(3, x * f.fx + y * f.fy + z * f.fz));
  }

  /** Yaw rate about the car's up axis (rad/s, + = turning right). */
  yawRate(): number {
    const f = this.frame;
    const F = this.st.refs.front,
      R = this.st.refs.rear;
    let s = 0;
    for (let i = 0; i < 3; i++) {
      const a = F[i]! * 3,
        b = R[i]! * 3;
      s += (this.vel[a]! - this.vel[b]!) * f.rx + (this.vel[a + 1]! - this.vel[b + 1]!) * f.ry + (this.vel[a + 2]! - this.vel[b + 2]!) * f.rz;
    }
    return s / 3 / Math.max(1, this.spec.rearAxle - this.spec.frontAxle);
  }

  /** ESC: compare the yaw the driver steers for with the yaw the car has; brake one side to help. */
  private stability(): void {
    const e = this.escBrake;
    e[0] = e[1] = e[2] = e[3] = 0;
    const v = this.fwdSpeed;
    if (!this.esc || v < 9 || this.ctl.handbrake > 0.2 || this.frame.uy < 0.7) return;
    const wb = this.spec.rearAxle - this.spec.frontAxle;
    const delta = (this.steer * this.spec.steerLock * Math.PI) / 180;
    const limit = (0.95 * this.spec.grip * this.spec.bite * gripAt(v) * G) / v;
    const plain = Math.max(-limit, Math.min(limit, (v * delta) / (wb * (1 + (v * v) / 900))));
    const want = this.yawHelp > 0 && Math.abs(this.yawAsk) > Math.abs(plain) ? this.yawAsk : plain;
    const yaw = this.yawRate();
    const over = Math.abs(yaw) - Math.abs(want);
    if (over > 0.24 && Math.abs(yaw) > 0.3) {
      // Oversteer: brake the outside front wheel (left when turning right).
      const k = Math.min(0.75, (over - 0.24) * 1.8) * (1 - this.tailOut);
      e[yaw > 0 ? 0 : 1] = k;
      e[yaw > 0 ? 2 : 3] = k * 0.25;
    }
  }

  /** What the damage does: bent arms steer the wheel off line, a crushed front costs power. */
  private condition(): void {
    if (this.damage < 500) {
      for (const w of this.wheels) w.toe = 0;
      return;
    }
    const f = this.frame;
    const P = this.pos;
    for (const w of this.wheels) {
      if (w.detached) continue;
      const h = w.hub * 3;
      let ax = 0,
        ay = 0,
        az = 0,
        rx = 0,
        rz = 0;
      for (const b of w.arms) {
        const o = this.ba[b]! * 3;
        ax += P[o]! / 2;
        ay += P[o + 1]! / 2;
        az += P[o + 2]! / 2;
        rx += this.rest[o]! / 2;
        rz += this.rest[o + 2]! / 2;
      }
      const dx = P[h]! - ax,
        dy = P[h + 1]! - ay,
        dz = P[h + 2]! - az;
      const lx = dx * f.rx + dy * f.ry + dz * f.rz;
      const lz = -(dx * f.fx + dy * f.fy + dz * f.fz);
      const now = Math.atan2(lz, Math.abs(lx));
      const rest = Math.atan2(this.rest[h + 2]! - rz, Math.abs(this.rest[h]! - rx));
      const bend = now - rest;
      // Rearward hub on the right side toes that wheel out to the right, and the mirror on the left.
      const t = Math.abs(bend) < 0.012 ? 0 : bend * (w.right ? 1 : -1);
      w.toe = Math.max(-0.35, Math.min(0.35, t));
    }
    const front = this.zoneDamage[this.spec.engineFront > 0.45 ? 0 : 1]! / 1000;
    this.engineHealth = 1 - 0.55 * Math.max(0, Math.min(1, (front - 60) / 260));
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
    return torqueAt(this.spec.engine, rpm) * this.engineHealth;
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
    // Bent metal does not spring back. Only during a crash: after it, the beams carry the car, steadily.
    const limp = (1 - TUNE.spring) * Math.min(1, this.knock * 2);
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
        // End stops: rubber that resists closing (bump) or opening (droop) and never pushes along
        // with the motion, so bottoming out loses energy instead of gaining it.
        if (L < lo) f -= k * 9 * (lo - L) - 3 * this.bc[i]! * Math.min(0, rv);
        else if (L > hi) f += k * 5 * (L - hi) + 3 * this.bc[i]! * Math.max(0, rv);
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
            this.zoneDamage[this.bZone[i]!] += yEff * d;
            f = yEff;
          } else if (f < -yEff && L0 > orig * 0.2) {
            const d = (-f - yEff) / k;
            L0 -= d;
            plastic += yEff * d;
            this.zoneDamage[this.bZone[i]!] += yEff * d;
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
        if (f * rv < 0 && (rv > 0.2 || rv < -0.2) && type === BeamType.Body) f *= 1 - limp * Math.min(1, (Math.abs(rv) - 0.2) * 2.5);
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
    this.knock += plastic / this.totalMass;

    this.antiRoll();
    this.locate();
    this.tires(dt, hf, statics);

    // Node contacts with terrain, statics and water.
    const S = tmp;
    let scrape = 0;
    let sub = 0;
    const water = hf.water;
    const near = this.near;
    if (this.nearTick-- <= 0) {
      // Every 4th step: which nodes could touch something before the next check?
      this.nearTick = 3;
      const m = 0.12 + this.speed * 0.004;
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        const x = P[o]!,
          y = P[o + 1]!,
          z = P[o + 2]!;
        near[i] = this.hubFlag[i] ? 0 : y < water + m || y < hf.height(x, z) + 0.05 + m || statics.contact(x, y, z, 0.03 + m, tmp2) ? 1 : 0;
      }
      this.findRidges(statics, m);
      this.calm(dt * 4);
    }
    for (let i = 0; i < n; i++) {
      if (!near[i]) continue;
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
      if (statics.contact(px, py, pz, 0.03, tmp2)) {
        const x0 = this.st.nodes[i]!.x;
        if (x0 < -0.2 || x0 > 0.2) this.blow[x0 < 0 ? 0 : 1] += tmp2[0]! * dt;
        scrape += this.contactForce(i, tmp2[0]!, tmp2[1]!, tmp2[2]!, tmp2[3]!, 0.5, dt, K_STATIC, C_STATIC);
      }
    }
    if (this.acrossN) scrape += this.ridgeForces(dt, statics);
    this.scrape = Math.max(this.scrape * 0.995, scrape);
    this.submerged = sub / n;
    if (this.engineOn && P[this.st.intake * 3 + 1]! < water) this.engineOn = false;
  }

  /** Which nodes still hang together with the rear axle's floor? */
  private findLoose(): void {
    this.looseFor[0] = this.brokenBeams;
    const L = this.loose.fill(this.brokenBeams ? 1 : 0);
    if (!this.brokenBeams) return;
    L[this.st.refs.rear[1]!] = 0;
    for (let more = true; more; ) {
      more = false;
      for (let i = 0; i < this.nb; i++) {
        if (!this.bAlive[i] || this.bType[i] !== BeamType.Body) continue;
        const a = this.ba[i]!,
          b = this.bb[i]!;
        if (L[a] !== L[b]) {
          L[a] = L[b] = 0;
          more = true;
        }
      }
    }
  }

  /**
   * Steel does not swing like jelly. The lattice's beams damp fast ringing but hardly the slow
   * swaying of the whole body, so what is left of each node's speed after taking off the motion of
   * a rigid body dies out here. The same share is taken everywhere, which leaves the car's momentum
   * and spin exactly as they were, and folding metal (fast) is hardly held up.
   */
  private calm(dt: number): void {
    if (this.looseFor[0] !== this.brokenBeams) this.findLoose();
    const P = this.pos,
      V = this.vel,
      M = this.mass,
      n = this.n;
    let m = 0,
      x = 0,
      y = 0,
      z = 0,
      u = 0,
      v = 0,
      w = 0;
    for (let i = 0; i < n; i++) {
      if (this.hubFlag[i] || this.loose[i]) continue;
      const k = M[i]!,
        o = i * 3;
      m += k;
      x += k * P[o]!;
      y += k * P[o + 1]!;
      z += k * P[o + 2]!;
      u += k * V[o]!;
      v += k * V[o + 1]!;
      w += k * V[o + 2]!;
    }
    if (m < 1) return;
    x /= m;
    y /= m;
    z /= m;
    u /= m;
    v /= m;
    w /= m;
    let lx = 0,
      ly = 0,
      lz = 0,
      xx = 0,
      yy = 0,
      zz = 0,
      xy = 0,
      yz = 0,
      zx = 0,
      e = 0;
    for (let i = 0; i < n; i++) {
      if (this.hubFlag[i] || this.loose[i]) continue;
      const k = M[i]!,
        o = i * 3;
      const a = P[o]! - x,
        b = P[o + 1]! - y,
        c = P[o + 2]! - z,
        p = V[o]! - u,
        q = V[o + 1]! - v,
        r = V[o + 2]! - w;
      lx += k * (b * r - c * q);
      ly += k * (c * p - a * r);
      lz += k * (a * q - b * p);
      xx += k * (b * b + c * c);
      yy += k * (a * a + c * c);
      zz += k * (a * a + b * b);
      xy -= k * a * b;
      yz -= k * b * c;
      zx -= k * c * a;
      e += k * (p * p + q * q + r * r);
    }
    // Spin of the body as a whole: inertia⁻¹ · angular momentum.
    const c0 = yy * zz - yz * yz,
      c1 = yz * zx - xy * zz,
      c2 = xy * yz - yy * zx;
    const det = xx * c0 + xy * c1 + zx * c2;
    if (!(det > 1e-6)) return;
    const wx = (c0 * lx + c1 * ly + c2 * lz) / det,
      wy = (c1 * lx + (xx * zz - zx * zx) * ly + (xy * zx - xx * yz) * lz) / det,
      wz = (c2 * lx + (xy * zx - xx * yz) * ly + (xx * yy - xy * xy) * lz) / det;
    // Scraps are flung off, not fired off: no more than 25 m/s away from the car.
    if (this.brokenBeams)
      for (let i = 0; i < n; i++) {
        if (!this.loose[i]) continue;
        const o = i * 3;
        const a = V[o]! - u,
          b = V[o + 1]! - v,
          c = V[o + 2]! - w;
        const q = Math.hypot(a, b, c);
        // (What lies on the road behind is left there, however fast the car drives off.)
        if (q <= 25 || Math.hypot(V[o]!, V[o + 1]!, V[o + 2]!) <= Math.hypot(u, v, w)) continue;
        const s = 25 / q;
        V[o] = u + a * s;
        V[o + 1] = v + b * s;
        V[o + 2] = w + c * s;
      }
    // Mean square of what is not rigid motion.
    const s = Math.max(0, e - (wx * lx + wy * ly + wz * lz)) / m / (TUNE.calmV * TUNE.calmV);
    const f = 1 - Math.exp((-TUNE.calm * dt) / (1 + s));
    for (let i = 0; i < n; i++) {
      if (this.hubFlag[i] || this.loose[i]) continue;
      const o = i * 3;
      const a = P[o]! - x,
        b = P[o + 1]! - y,
        c = P[o + 2]! - z;
      V[o] += f * (u + wy * c - wz * b - V[o]!);
      V[o + 1] += f * (v + wz * a - wx * c - V[o + 1]!);
      V[o + 2] += f * (w + wx * b - wy * a - V[o + 2]!);
    }
    const fr = this.frame;
    // Metal, glass and wheels dig into the road and shed what a tumbling car rolls too fast: real ones
    // turn about once a second, and a round-shouldered body would otherwise go on like a barrel.
    const roll = wx * fr.fx + wy * fr.fy + wz * fr.fz;
    const over = Math.abs(roll) - ROLL_FREE;
    if (over > 0 && this.shaken > 0.9 && this.scrape > 0.05) {
      const d = -Math.sign(roll) * over * Math.min(1, ROLL_DRAG * dt);
      this.spinBy(fr.fx * d, fr.fy * d, fr.fz * d, x, y, z);
    }
    if (this.yawHelp <= 0) return;
    // Turn-in help: the car is brought to the rate of turn the driver asks for, wheels and all.
    const now = -(wx * fr.ux + wy * fr.uy + wz * fr.uz);
    const most = YAW_MOST * this.yawHelp;
    const d = -Math.max(-most, Math.min(most, (this.yawAsk - now) * YAW_GAIN * this.yawHelp)) * dt;
    this.spinBy(fr.ux * d, fr.uy * d, fr.uz * d, x, y, z);
  }

  /** Adds a rate of turn (rad/s, world axes) to the whole car about a point. */
  private spinBy(rx: number, ry: number, rz: number, x: number, y: number, z: number): void {
    const P = this.pos,
      V = this.vel;
    for (let i = 0; i < this.n; i++) {
      if (this.loose[i] || (this.hubFlag[i] && this.wheels.some((q) => q.hub === i && q.detached))) continue;
      const o = i * 3;
      const a = P[o]! - x,
        b = P[o + 1]! - y,
        c = P[o + 2]! - z;
      V[o] += ry * c - rz * b;
      V[o + 1] += rz * a - rx * c;
      V[o + 2] += rx * b - ry * a;
    }
  }

  /** Which beams could lie across the top of a guard rail or barrier? */
  private findRidges(statics: Statics, m: number): void {
    this.acrossN = 0;
    const B = this.aabb;
    const P = this.pos;
    const d = statics.data;
    // Around the body itself: a torn-off wheel may be a long way from it.
    const cx = this.frame.ox,
      cz = this.frame.oz;
    const reach = 4;
    const x0 = Math.floor((cx - reach) / CELL),
      x1 = Math.floor((cx + reach) / CELL),
      z0 = Math.floor((cz - reach) / CELL),
      z1 = Math.floor((cz + reach) / CELL);
    seen.length = 0;
    for (let gx = x0; gx <= x1; gx++)
      for (let gz = z0; gz <= z1; gz++) {
        const list = statics.cellList(gx * CELL + 1, gz * CELL + 1);
        if (!list) continue;
        for (const id of list) {
          if (!statics.ridge[id] || seen.includes(id)) continue;
          seen.push(id);
          const o = id * 18;
          const dx = cx - d[o]!,
            dz = cz - d[o + 2]!;
          if (Math.abs(dx * d[o + 3]! + dz * d[o + 5]!) > reach || Math.abs(dx * d[o + 9]! + dz * d[o + 11]!) > d[o + 14]! + reach || B[1]! > d[o + 1]! + d[o + 13]! + 0.3) continue;
          for (let i = 0; i < this.nb && this.acrossN < 1022; i++) {
            const a = this.ba[i]!,
              b = this.bb[i]!;
            if (!this.bAlive[i] || this.hubFlag[a] || this.hubFlag[b]) continue;
            const la = (P[a * 3]! - d[o]!) * d[o + 3]! + (P[a * 3 + 1]! - d[o + 1]!) * d[o + 4]! + (P[a * 3 + 2]! - d[o + 2]!) * d[o + 5]!;
            const lb = (P[b * 3]! - d[o]!) * d[o + 3]! + (P[b * 3 + 1]! - d[o + 1]!) * d[o + 4]! + (P[b * 3 + 2]! - d[o + 2]!) * d[o + 5]!;
            if (la * lb > 0 && Math.min(Math.abs(la), Math.abs(lb)) > m) continue;
            this.across[this.acrossN++] = i;
            this.across[this.acrossN++] = id;
          }
        }
      }
  }

  /**
   * A rail is narrower than the gap between two nodes, so nodes alone let a car that has climbed a
   * rail sink down around it. The top edge therefore also carries the beams that lie across it.
   */
  private ridgeForces(dt: number, statics: Statics): number {
    const P = this.pos;
    const V = this.vel;
    const F = this.frc;
    const d = statics.data;
    let slide = 0;
    for (let q = 0; q < this.acrossN; q += 2) {
      const i = this.across[q]!;
      if (!this.bAlive[i]) continue;
      const o = this.across[q + 1]! * 18;
      const a = this.ba[i]! * 3;
      const b = this.bb[i]! * 3;
      const la = (P[a]! - d[o]!) * d[o + 3]! + (P[a + 1]! - d[o + 1]!) * d[o + 4]! + (P[a + 2]! - d[o + 2]!) * d[o + 5]!;
      const lb = (P[b]! - d[o]!) * d[o + 3]! + (P[b + 1]! - d[o + 1]!) * d[o + 4]! + (P[b + 2]! - d[o + 2]!) * d[o + 5]!;
      if (la * lb >= 0) continue;
      const t = la / (la - lb);
      const s = 1 - t;
      const x = P[a]! * s + P[b]! * t - d[o]!;
      const y = P[a + 1]! * s + P[b + 1]! * t - d[o + 1]!;
      const z = P[a + 2]! * s + P[b + 2]! * t - d[o + 2]!;
      const ux = d[o + 6]!,
        uy = d[o + 7]!,
        uz = d[o + 8]!;
      const pen = d[o + 13]! + 0.02 - (x * ux + y * uy + z * uz);
      // Deeper than this it did not come from above: the rail's end has run into the car.
      if (pen <= 0 || pen > 0.3 || Math.abs(x * d[o + 9]! + y * d[o + 10]! + z * d[o + 11]!) > d[o + 14]!) continue;
      const vx = V[a]! * s + V[b]! * t;
      const vy = V[a + 1]! * s + V[b + 1]! * t;
      const vz = V[a + 2]! * s + V[b + 2]! * t;
      const vn = vx * ux + vy * uy + vz * uz;
      const fn = K_RIDGE * pen * giveBack(vn) - C_RIDGE * vn;
      if (fn <= 0) continue;
      const tx = vx - vn * ux,
        ty = vy - vn * uy,
        tz = vz - vn * uz;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const mm = Math.min(this.mass[a / 3]!, this.mass[b / 3]!);
      const ft = vt > 1e-4 ? Math.min(0.4 * fn, ((vt * mm) / dt) * 0.05) / vt : 0;
      const fx = fn * ux - ft * tx,
        fy = fn * uy - ft * ty,
        fz = fn * uz - ft * tz;
      F[a] += fx * s;
      F[a + 1] += fy * s;
      F[a + 2] += fz * s;
      F[b] += fx * t;
      F[b + 1] += fy * t;
      F[b + 2] += fz * t;
      slide = Math.max(slide, vt);
    }
    return slide;
  }

  /** Penalty contact on node i; returns sliding speed (for scrape sounds). */
  private contactForce(i: number, pen: number, nx: number, ny: number, nz: number, mu: number, dt: number, K: number, C: number): number {
    const o = i * 3;
    const V = this.vel;
    const F = this.frc;
    const m = this.mass[i]!;
    const vn = V[o]! * nx + V[o + 1]! * ny + V[o + 2]! * nz;
    let fn = K * pen * giveBack(vn) - C * vn;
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

  /** Wheels driven far into the body come off; ones that are off roll on, then fall over. */
  private tearOff(dt: number): void {
    const [a, b, c, d] = this.wheels as [WheelState, WheelState, WheelState, WheelState];
    // Shoved out of its arch, in under the car or along it: that breaks any mounting.
    const H = this.hubAt,
      H0 = this.hubRest;
    this.wheels.forEach((w, k) => {
      if (Math.abs(H[k * 2]! - H0[k * 2]!) > TUNE.shove * 2.5 || Math.abs(H[k * 2 + 1]! - H0[k * 2 + 1]!) > TUNE.shove) this.tear(w);
    });
    if (this.damage > 4e4) {
      // Heavy cars have heavier wheel mounts.
      const tear = TUNE.tear * Math.max(1, Math.min(1.5, this.totalMass / 1500));
      const P = this.pos;
      const wb = this.spec.rearAxle - this.spec.frontAxle;
      const back = (p: WheelState, q: WheelState): number => (p.detached || q.detached ? 0 : wb - Math.hypot(P[p.hub * 3]! - P[q.hub * 3]!, P[p.hub * 3 + 1]! - P[q.hub * 3 + 1]!, P[p.hub * 3 + 2]! - P[q.hub * 3 + 2]!));
      const l = back(a, c),
        r = back(b, d);
      // The end that was hit loses the wheel: the one whose own zone took the blow.
      const nose = this.zoneDamage[0]! >= this.zoneDamage[1]!;
      // A light car is bent sideways by a hit on one corner, and is then shorter on the far side. That
      // wheel took no blow and stays: bent badly enough, it costs the wheel on the side that was hit.
      const L = nose ? a : c,
        R = nose ? b : d;
      const one = !L.detached && !R.detached;
      const [bl, br] = this.blow as [number, number];
      const left = one && ((l - r > tear && bl >= br * 0.5) || (r - l > tear * TUNE.tearBent && bl > br));
      const right = one && ((r - l > tear && br >= bl * 0.5) || (l - r > tear * TUNE.tearBent && br > bl));
      if (l > TUNE.tearBoth || left) this.tear(L);
      if (r > TUNE.tearBoth || right) this.tear(R);
    }
    for (const w of this.wheels) {
      if (!w.detached) continue;
      const h = w.hub * 3;
      const flat = Math.hypot(w.ax, w.az);
      const roll = Math.hypot(this.vel[h]!, this.vel[h + 2]!);
      let lean = Math.asin(Math.max(-1, Math.min(1, w.ay)));
      if (!w.contact || roll > 3 || flat < 1e-3) continue;
      const s = lean < 0 ? -1 : 1;
      lean = s * Math.min(1.5, Math.abs(lean) + dt * (0.25 + 5.5 * Math.sin(Math.abs(lean))));
      w.ax *= Math.cos(lean) / flat;
      w.az *= Math.cos(lean) / flat;
      w.ay = Math.sin(lean);
      if (Math.abs(lean) > 0.6) w.omega *= Math.max(0, 1 - 6 * dt);
    }
  }

  /** Off it comes, sideways and up, out of the wreck's way. */
  private tear(w: WheelState): void {
    if (w.detached) return;
    w.detached = true;
    for (const b of [...w.arms, w.spring]) this.bAlive[b] = 0;
    this.brokenBeams += 3;
    const h = w.hub * 3,
      f = this.frame,
      out = (w.right ? 1 : -1) * (3 + Math.min(4, this.speed * 0.15));
    this.vel[h] += f.rx * out;
    this.vel[h + 1] += 1.6;
    this.vel[h + 2] += f.rz * out;
  }

  /** Online: put a wheel on or off because the server says so; `at` is where a lost one lies. */
  fitWheel(k: number, on: boolean, at?: readonly [number, number, number]): void {
    const w = this.wheels[k]!,
      P = this.pos,
      V = this.vel,
      h = w.hub * 3;
    if (w.detached === !on) return;
    w.detached = !on;
    for (const b of [...w.arms, w.spring]) {
      this.bAlive[b] = on ? 1 : 0;
      this.bL0[b] = this.st.beams[b]!.L0 ?? this.bOrig[b]!;
    }
    this.brokenBeams += on ? -3 : 3;
    if (!on) {
      if (at) for (let j = 0; j < 3; j++) P[h + j] = at[j]!;
      return;
    }
    // Back in its seat between the arms' mounts, moving along with them.
    const f = this.frame,
      R = this.rest,
      a = this.ba[w.arms[0]]! * 3,
      b = this.ba[w.arms[1]]! * 3;
    const dx = R[h]! - (R[a]! + R[b]!) / 2,
      dy = R[h + 1]! - (R[a + 1]! + R[b + 1]!) / 2,
      dz = R[h + 2]! - (R[a + 2]! + R[b + 2]!) / 2;
    P[h] = (P[a]! + P[b]!) / 2 + f.rx * dx + f.ux * dy - f.fx * dz;
    P[h + 1] = (P[a + 1]! + P[b + 1]!) / 2 + f.ry * dx + f.uy * dy - f.fy * dz;
    P[h + 2] = (P[a + 2]! + P[b + 2]!) / 2 + f.rz * dx + f.uz * dy - f.fz * dz;
    for (let j = 0; j < 3; j++) V[h + j] = (V[a + j]! + V[b + j]!) / 2;
    w.omega = this.fwdSpeed / w.radius;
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
      // The compressed side is pushed back out, the other pulled in: the bar resists roll.
      this.pushSpring(L, f);
      this.pushSpring(R, -f);
    }
  }

  /**
   * Holds every wheel in its place along and across the car, as a real wishbone and its bushings do,
   * and leaves it free to go up and down on its spring. Beyond F_HUB the mounting bends for good.
   */
  private locate(): void {
    const P = this.pos,
      V = this.vel,
      F = this.frc,
      f = this.frame;
    for (let k = 0; k < 4; k++) {
      const w = this.wheels[k]!;
      if (w.detached) continue;
      const h = w.hub * 3,
        a = this.ba[w.arms[0]]! * 3,
        b = this.ba[w.arms[1]]! * 3;
      // Along the car between the two arm mounts, and across it, both level with the body: along a
      // floor that buckled in a crash, the wheel's free travel up and down would let it slide back.
      let lx = P[b]! - P[a]!,
        ly = P[b + 1]! - P[a + 1]!,
        lz = P[b + 2]! - P[a + 2]!;
      const tilt = lx * f.ux + ly * f.uy + lz * f.uz;
      lx -= tilt * f.ux;
      ly -= tilt * f.uy;
      lz -= tilt * f.uz;
      const l = Math.hypot(lx, ly, lz) || 1;
      lx /= l;
      ly /= l;
      lz /= l;
      let cx = f.uy * lz - f.uz * ly,
        cy = f.uz * lx - f.ux * lz,
        cz = f.ux * ly - f.uy * lx;
      const c = Math.hypot(cx, cy, cz) || 1;
      cx /= c;
      cy /= c;
      cz /= c;
      const dx = P[h]! - (P[a]! + P[b]!) / 2,
        dy = P[h + 1]! - (P[a + 1]! + P[b + 1]!) / 2,
        dz = P[h + 2]! - (P[a + 2]! + P[b + 2]!) / 2;
      const vx = V[h]! - (V[a]! + V[b]!) / 2,
        vy = V[h + 1]! - (V[a + 1]! + V[b + 1]!) / 2,
        vz = V[h + 2]! - (V[a + 2]! + V[b + 2]!) / 2;
      const H = this.hubAt;
      const most = F_HUB * this.spec.strength;
      const pull = (q: number, ex: number, ey: number, ez: number): number => {
        const off = dx * ex + dy * ey + dz * ez;
        reach[q & 1] = off;
        let force = K_HUB * (off - H[q]!);
        if (Math.abs(force) > most) {
          H[q] = off - (Math.sign(force) * most) / K_HUB;
          force = Math.sign(force) * most;
        }
        // Firm in its place, but like the body it returns little of a knock hard enough to bend it.
        const rv = vx * ex + vy * ey + vz * ez;
        const hard = Math.abs(force) / most;
        if (force * rv < 0 && hard > 0.35) force *= 1 - (1 - giveBack(Math.abs(rv))) * Math.min(1, (hard - 0.35) * 4);
        return force + C_HUB * rv;
      };
      const p = pull(k * 2, lx, ly, lz),
        q = pull(k * 2 + 1, cx, cy, cz);
      const gx = p * lx + q * cx,
        gy = p * ly + q * cy,
        gz = p * lz + q * cz;
      F[h] -= gx;
      F[h + 1] -= gy;
      F[h + 2] -= gz;
      F[a] += gx / 2;
      F[a + 1] += gy / 2;
      F[a + 2] += gz / 2;
      F[b] += gx / 2;
      F[b + 1] += gy / 2;
      F[b + 2] += gz / 2;
      // The body feels the push where the wheel is, not at the mounts: the couples that differ.
      // They go into the chassis at both axles. The two mounts are too light and too close together
      // to take them: a hard knock from the side would set them shaking, faster and faster.
      const far = this.refBase * 3;
      const turn = (p * reach[1]! - q * reach[0]!) / far;
      const up = dx * f.ux + dy * f.uy + dz * f.uz;
      const dive = (p * up) / far;
      const { front, rear } = this.st.refs;
      const tx = turn * cx + dive * f.ux,
        ty = turn * cy + dive * f.uy,
        tz = turn * cz + dive * f.uz;
      for (let i = 0; i < 3; i++) {
        const m = front[i]! * 3,
          n = rear[i]! * 3;
        F[m] += tx;
        F[m + 1] += ty;
        F[m + 2] += tz;
        F[n] -= tx;
        F[n + 1] -= ty;
        F[n + 2] -= tz;
      }
      const side = w.front ? this.st.refs.front : this.st.refs.rear;
      const sl = side[0]! * 3,
        sr = side[2]! * 3;
      const e = (q * up) / this.refWidth[w.front ? 0 : 1]!;
      F[sl] += e * f.ux;
      F[sl + 1] += e * f.uy;
      F[sl + 2] += e * f.uz;
      F[sr] -= e * f.ux;
      F[sr + 1] -= e * f.uy;
      F[sr + 2] -= e * f.uz;
    }
  }

  /** Takes the wheels' present places (in `P`, with the car's up axis) as where they belong. */
  seatHubs(P: Float64Array = this.pos, ux = this.frame.ux, uy = this.frame.uy, uz = this.frame.uz): void {
    this.wheels.forEach((w, k) => {
      const h = w.hub * 3,
        a = this.ba[w.arms[0]]! * 3,
        b = this.ba[w.arms[1]]! * 3;
      let lx = P[b]! - P[a]!,
        ly = P[b + 1]! - P[a + 1]!,
        lz = P[b + 2]! - P[a + 2]!;
      const l = Math.hypot(lx, ly, lz) || 1;
      lx /= l;
      ly /= l;
      lz /= l;
      let cx = uy * lz - uz * ly,
        cy = uz * lx - ux * lz,
        cz = ux * ly - uy * lx;
      const c = Math.hypot(cx, cy, cz) || 1;
      cx /= c;
      cy /= c;
      cz /= c;
      const dx = P[h]! - (P[a]! + P[b]!) / 2,
        dy = P[h + 1]! - (P[a + 1]! + P[b + 1]!) / 2,
        dz = P[h + 2]! - (P[a + 2]! + P[b + 2]!) / 2;
      this.hubAt[k * 2] = dx * lx + dy * ly + dz * lz;
      this.hubAt[k * 2 + 1] = dx * cx + dy * cy + dz * cz;
    });
  }

  /** Couples on the body from a tire force acting a wheel radius below the hub. */
  private tip(w: WheelState, pitch: number, roll: number): void {
    const F = this.frc,
      f = this.frame;
    const { front, rear } = this.st.refs;
    // Pitch: a forward push lifts the nose and squats the tail.
    const p = pitch / (this.refBase * 3);
    for (let i = 0; i < 3; i++) {
      const a = front[i]! * 3,
        b = rear[i]! * 3;
      F[a] += f.ux * p;
      F[a + 1] += f.uy * p;
      F[a + 2] += f.uz * p;
      F[b] -= f.ux * p;
      F[b + 1] -= f.uy * p;
      F[b + 2] -= f.uz * p;
    }
    // Roll: a push to the right at the road leans the body to the left, on this wheel's axle.
    const ax = w.front ? front : rear;
    const q = roll / this.refWidth[w.front ? 0 : 1]!;
    const l = ax[0]! * 3,
      r = ax[2]! * 3;
    F[l] -= f.ux * q;
    F[l + 1] -= f.uy * q;
    F[l + 2] -= f.uz * q;
    F[r] += f.ux * q;
    F[r + 1] += f.uy * q;
    F[r + 2] += f.uz * q;
  }

  /** Cheap repeatable noise in −0.5 … 0.5 (road roughness), so a run can be reproduced. */
  private rnd(): number {
    this.noiseSeed = (Math.imul(this.noiseSeed, 1664525) + 1013904223) | 0;
    return this.noiseSeed / 4294967296;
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
    const brkIn = this.pedals().brk;
    const thrIn = this.foot;
    const brk = this.hold ? Math.max(brkIn, 0.4) : brkIn;
    const thr = thrIn * (1 - this.tcsCut);
    let maxSlip = 0;
    const wreck = this.tcs && this.damage > 2e4,
      light = (this.totalMass * G) / 8;
    let mu1 = 0;
    // Really going sideways, not just turning in?
    const across = Math.sqrt(Math.max(0, this.speed * this.speed - this.fwdSpeed * this.fwdSpeed));
    const skid = across > 4 && across > 0.6 * Math.abs(this.fwdSpeed);
    // Side grip beyond a real tire's: a lot in normal driving, none while the car is knocked about.
    const most = 1 + (spec.bite * gripAt(Math.abs(this.fwdSpeed)) - 1) * (1 - this.shaken),
      mostRear = 1 + (most - 1) * (1 - this.tailOut);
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
    // Signed: positive when the wheels turn the way this gear drives them. Rolling backwards in a
    // forward gear must be resisted by the engine, never pushed along by its braking torque.
    const coupledRpm = (wAvg * ratio * 60) / (2 * Math.PI);
    const launchRpm = e.idle + (Math.min(e.redline * 0.55, e.peakRpm * 0.85) - e.idle) * thr;
    let engT = 0;
    let clutchLocked = false;
    if (!this.engineOn) {
      this.rpm += (0 - this.rpm) * Math.min(1, dt * 3);
    } else if (ratio === 0) {
      const target = e.idle + (e.redline - e.idle) * thr;
      this.rpm += (target - this.rpm) * Math.min(1, dt * (thr > 0 ? 6 : 3));
    } else if (e.power) {
      // Electric: always coupled, pulls from standstill, creeps like an automatic, brakes a little on the motor.
      clutchLocked = true;
      this.rpm = Math.max(0, coupledRpm);
      engT = this.rpm > e.redline || this.fwdSpeed * 3.6 > spec.vmax ? 0 : this.engineTorque(this.rpm) * thr;
      const creepRpm = ((CREEP / spec.wheelR) * Math.abs(ratio) * 60) / (2 * Math.PI);
      if (this.autoGearbox && !this.hold && thr < 0.05 && brk < 0.05 && this.ctl.handbrake < 0.1) engT += e.torque * 0.09 * Math.max(0, Math.min(1, 1 - coupledRpm / creepRpm));
      engT -= (1 - thr) * Math.max(0, Math.min(1, coupledRpm / creepRpm - 1)) * e.torque * 0.05;
    } else if (coupledRpm < launchRpm && coupledRpm < e.idle * 1.6 + thr * 2000) {
      // Clutch slipping: the engine holds launch revs and pushes what it makes.
      this.rpm += (Math.max(e.idle, launchRpm) - this.rpm) * Math.min(1, dt * 8);
      engT = this.engineTorque(this.rpm) * thr * 0.96;
      // Idle creep, automatic only, as a torque converter gives: a gentle push that fades out at
      // walking pace (about 5 km/h) in every car, and is gone on the brake or the hold.
      if (this.autoGearbox && !this.hold && thr < 0.05 && brk < 0.05 && this.ctl.handbrake < 0.1) {
        const creepRpm = ((CREEP / spec.wheelR) * Math.abs(ratio) * 60) / (2 * Math.PI);
        engT += e.torque * 0.09 * Math.max(0, Math.min(1, 1 - coupledRpm / creepRpm));
      }
    } else {
      clutchLocked = true;
      this.rpm = Math.max(e.idle * 0.85, coupledRpm);
      engT = thr > 0 ? this.engineTorque(this.rpm) * thr : 0;
      // Engine braking fades in above idle so the clutch doesn't chatter in and out.
      const drag = Math.max(0, Math.min(1, (coupledRpm - e.idle) / (e.idle * 0.7)));
      // (a big turbo or a hybrid motor adds torque, not friction).
      const own = Math.min(e.torque, 600);
      engT -= (1 - thr) * drag * (own * 0.08 + this.rpm * 0.006 * (own / 300));
      if (this.rpm > e.redline) engT = Math.min(engT, -e.torque * 0.2);
      // Electronic speed limiter (vans and trucks).
      if (this.fwdSpeed * 3.6 > spec.vmax) engT = Math.min(engT, 0);
    }
    const axleT = engT * ratio;
    const reflectedI = clutchLocked ? e.inertia * ratio * ratio : 0;

    for (let wi = 0; wi < 4; wi++) {
      const w = this.wheels[wi]!;
      const h = w.hub * 3;
      const px = P[h]!;
      const py = P[h + 1]!;
      const pz = P[h + 2]!;
      // A wheel lying down rests on its sidewall.
      const lie = w.detached ? Math.min(1, Math.abs(w.ay)) : 0;
      const R = lie ? w.radius * Math.sqrt(1 - lie * lie) + spec.wheelW * 0.5 * lie : w.radius;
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
        st += w.toe;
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
      let curb = 0;
      if (statics.contact(px, py, pz, R, tmp2) && tmp2[0]! > pen) {
        pen = tmp2[0]!;
        nx = tmp2[1]!;
        ny = tmp2[2]!;
        nz = tmp2[3]!;
        surf = tmp2[5]!;
        mu = ny > 0.7 ? SURFACE[surf]!.grip : 0.5;
        // Sideways into a curb: the flat side of the wheel meets its edge, below the hub, and is
        // caught there. (Driven at it or along it, the wheel climbs.)
        const flat = nx * ax + ny * ay + nz * az;
        if (skid && !w.detached && ny > 0.05 && ny < 0.95 && Math.abs(flat) > 0.6) {
          curb = R * ny * Math.sign(flat);
          nx = ax * Math.sign(flat);
          ny = ay * Math.sign(flat);
          nz = az * Math.sign(flat);
        }
      }
      const I = 1.1 * R * R * 10 + reflectedI * w.driven;
      let driveT = w.detached ? 0 : axleT * w.driven;
      // On a wreck that stands on three wheels, traction control brakes the one that hangs in the air
      // and lets the others pull, instead of cutting the engine until nothing moves.
      const hangs = wreck && w.load < light;
      if (hangs) {
        const road = Math.abs(this.fwdSpeed);
        driveT *= Math.max(0, 1 - Math.max(0, (Math.abs(w.omega) * R - road) / Math.max(3, road) - 0.15) * 3);
      }
      // Brakes (+ handbrake on the rear).
      let brakeT = brk * spec.brake * 2 * (w.front ? spec.brakeBias : 1 - spec.brakeBias);
      if (!w.front) brakeT += this.ctl.handbrake * spec.brake * 2.2;
      brakeT += this.escBrake[wi]! * spec.brake * 1.5;
      if (w.detached) brakeT = 0;
      w.contact = pen > 0;
      w.surf = surf;
      let Fx = 0;
      if (pen > 0) {
        const vx0 = V[h]!,
          vy0 = V[h + 1]!,
          vz0 = V[h + 2]!;
        const vn = vx0 * nx + vy0 * ny + vz0 * nz;
        // A wheel rammed into a curb or a wall stays there; on the road it springs back like a tire.
        let Fz = (curb ? K_RIM : K_TIRE) * pen * (ny < 0.7 ? giveBack(vn) : 1) - C_TIRE * vn;
        if (Fz < 0) Fz = 0;
        Fz = Math.min(Fz, curb ? F_HUB * 2 : 6e4);
        if (curb) this.tip(w, 0, Fz * curb);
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
        const sly = -vlat / denom / peakOf(surf);
        const s = Math.sqrt(slx * slx + sly * sly);
        const Fz0 = (this.totalMass * G) / 4;
        if (w.front) {
          mu1 += mu * spec.grip * most;
          this.frontPeak = peakOf(surf);
        }
        const muEff = mu * spec.grip * (w.front ? 1 : spec.rearGrip * (1 - TAIL_SKID * this.tailOut)) * Math.max(0.6, 1.08 - 0.08 * (Fz / Fz0));
        let Fy = 0,
          bite = 1;
        if (s > 1e-6) {
          const Fm = muEff * Fz * Math.sin(MF_C * Math.atan(MF_B * s));
          Fx = (Fm * slx) / s;
          // Braking and pulling take little from the steering: a car on the brakes still turns. A
          // wheel that locks or spins outright does let go.
          const cx = slx * (w.front ? 0.3 : 0.12);
          const sl = Math.sqrt(cx * cx + sly * sly);
          const side = sl > 1e-6 ? (muEff * Fz * Math.sin(MF_C * Math.atan(MF_B * sl)) * sly) / sl : 0;
          // The extra cornering grip fades once the tire slides, so slides stay long and catchable.
          bite = 1 + ((w.front ? most : mostRear) - 1) * Math.max(0, Math.min(1, (4 - sl) / 2.5));
          // Side grip goes as the body leans off its inside wheels: tall cars slide, they do not tip.
          const lean = Math.abs(fr.rx * nx + fr.ry * ny + fr.rz * nz);
          if (lean > LEAN_FROM) bite *= 1 - (1 - this.shaken) * Math.min(0.7, (lean - LEAN_FROM) * 9);
          Fy = side * bite;
        }
        // Rolling resistance.
        const roll = SURFACE[surf]!.roll * Fz;
        Fx -= Math.abs(vlong) > 0.05 ? Math.sign(vlong) * roll : 0;
        // Surface roughness: small vertical noise on dirt/grass.
        const bump = SURFACE[surf]!.bump;
        const noise = bump > 0 ? this.rnd() * bump * K_TIRE * Math.min(1, Math.abs(vlong) / 8) : 0;
        F[h] += nx * (Fz + noise) + fx * Fx + sx * Fy;
        F[h + 1] += ny * (Fz + noise) + fy * Fx + sy * Fy;
        F[h + 2] += nz * (Fz + noise) + fz * Fx + sz * Fy;
        // The tire pushes at the road, not at the hub: the difference tips the body, which is what
        // loads the outside wheels in a bend and the front wheels under braking.
        if (!w.detached) this.tip(w, Fx * R, (Fy * R) / Math.max(1, bite) - Fy * (1 - 1 / Math.max(1, bite)) * this.cgOverHub);
        w.load = Fz;
        w.slip = Math.min(3, s);
        w.slipSpeed = Math.hypot(wR - vlong, vlat);
        // ABS: back off a wheel that's locking under braking.
        if (this.abs && brakeT > 0 && Math.abs(vlong) > 2 && (wR - vlong) / denom < -0.14 * Math.sign(vlong || 1)) w.absCut = Math.min(0.85, w.absCut + dt * 30);
        else w.absCut = Math.max(0, w.absCut - dt * 12);
        brakeT *= 1 - w.absCut;
        if (w.driven > 0 && !hangs) {
          const long = ((wR - vlong) / denom) * (this.gear < 0 ? -1 : 1);
          // Sideways slip uses up part of the same grip.
          maxSlip = Math.max(maxSlip, long * (1 + 0.15 * Math.min(1.5, Math.abs(sly))));
        }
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
    this.frontMu += (mu1 / 2 - this.frontMu) * Math.min(1, dt * 12);
    // Traction control: hold the driven tires near their best slip, less when they are also cornering.
    if (this.tcs) {
      const err = maxSlip - (this.spec.drive === 'rwd' ? 0.17 : 0.13);
      this.tcsI = Math.max(0, Math.min(0.92, this.tcsI + dt * (err > 0 ? 14 : 7) * err));
      this.tcsCut = Math.max(0, Math.min(0.96, this.tcsI + 2.6 * Math.max(0, err)));
    } else this.tcsCut = this.tcsI = 0;
  }

  // ------------------------------------------------------------------ rewinding
  /** Everything that changes while driving, for an online client that has to go back and drive again. */
  save(into: Saved | null): Saved {
    const all = this as unknown as Record<string, unknown>;
    const s: Saved = into ?? {
      keys: Object.keys(this).filter((k) => typeof all[k] === 'number' || typeof all[k] === 'boolean'),
      vals: [],
      wheels: [],
      pos: new Float64Array(this.pos.length),
      vel: new Float64Array(this.pos.length),
      L0: new Float64Array(this.nb),
      alive: new Uint8Array(this.nb),
      esc: new Float64Array(4),
      zones: new Float64Array(4),
      hubs: new Float64Array(8),
    };
    s.keys.forEach((k, i) => (s.vals[i] = all[k] as number));
    this.wheels.forEach((w, i) => (s.wheels[i] = Object.assign(s.wheels[i] ?? {}, w)));
    s.pos.set(this.pos);
    s.vel.set(this.vel);
    s.L0.set(this.bL0);
    s.alive.set(this.bAlive);
    s.esc.set(this.escBrake);
    s.zones.set(this.zoneDamage);
    s.hubs.set(this.hubAt);
    return s;
  }
  load(s: Saved): void {
    const all = this as unknown as Record<string, unknown>;
    s.keys.forEach((k, i) => (all[k] = s.vals[i]));
    this.wheels.forEach((w, i) => Object.assign(w, s.wheels[i]));
    this.pos.set(s.pos);
    this.vel.set(s.vel);
    this.bL0.set(s.L0);
    this.bAlive.set(s.alive);
    this.escBrake.set(s.esc);
    this.zoneDamage.set(s.zones);
    this.hubAt.set(s.hubs);
    this.near.fill(1);
    this.nearTick = 0;
    this.computeFrame();
  }

  /** Centre of mass, its velocity, and the body's rate of turn (rad/s, world axes): 9 numbers. */
  motion(out: Float64Array): void {
    // Of the body alone: a wheel that came off lies somewhere else, and would drag both along.
    let m = 0;
    out.fill(0, 0, 6);
    for (let i = 0; i < this.n; i++) {
      if (this.hubFlag[i] || this.loose[i]) continue;
      const k = this.mass[i]!;
      m += k;
      for (let j = 0; j < 3; j++) {
        out[j]! += this.pos[i * 3 + j]! * k;
        out[j + 3]! += this.vel[i * 3 + j]! * k;
      }
    }
    for (let j = 0; j < 6; j++) out[j]! /= m || 1;
    const [cx, cy, cz, ux, uy, uz] = out as unknown as [number, number, number, number, number, number];
    let xx = 0,
      yy = 0,
      zz = 0,
      xy = 0,
      xz = 0,
      yz = 0,
      lx = 0,
      ly = 0,
      lz = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.hubFlag[i] || this.loose[i]) continue;
      const m = this.mass[i]!,
        o = i * 3;
      const x = this.pos[o]! - cx,
        y = this.pos[o + 1]! - cy,
        z = this.pos[o + 2]! - cz;
      const a = this.vel[o]! - ux,
        b = this.vel[o + 1]! - uy,
        c = this.vel[o + 2]! - uz;
      xx += m * (y * y + z * z);
      yy += m * (x * x + z * z);
      zz += m * (x * x + y * y);
      xy -= m * x * y;
      xz -= m * x * z;
      yz -= m * y * z;
      lx += m * (y * c - z * b);
      ly += m * (z * a - x * c);
      lz += m * (x * b - y * a);
    }
    const A = yy * zz - yz * yz,
      B = xz * yz - xy * zz,
      C = xy * yz - xz * yy;
    const det = xx * A + xy * B + xz * C || 1;
    out[6] = (A * lx + B * ly + C * lz) / det;
    out[7] = (B * lx + (xx * zz - xz * xz) * ly + (xy * xz - xx * yz) * lz) / det;
    out[8] = (C * lx + (xy * xz - xx * yz) * ly + (xx * yy - xy * xy) * lz) / det;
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
      if (this.loose[o / 3] && !this.hubFlag[o / 3]) continue;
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
