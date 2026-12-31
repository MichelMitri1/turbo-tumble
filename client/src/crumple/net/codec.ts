/**
 * What crosses the wire while racing. Bounded by design: a car is 53 bytes per snapshot (62 with a
 * wheel off), and a bent body is one ~800 byte message, sent at most four times a second and only
 * while its damage is still growing.
 */
import type { Controls, Vehicle } from '../sim/vehicle';

// ------------------------------------------------------------------ inputs

/** Driving aids and switches that belong to the driver, sent with every input packet. */
export const Aid = { abs: 1, tcs: 2, esc: 4, assist: 8, auto: 16, lights: 32 } as const;

/** Controls as they are sent: the client drives its own car with these rounded values too. */
export function packControls(c: Controls): [number, number, number, number] {
  const u = (x: number) => Math.round(Math.max(0, Math.min(1, x || 0)) * 255);
  return [u(c.throttle), u(c.brake), Math.round(Math.max(-1, Math.min(1, c.steer || 0)) * 127), (c.handbrake > 0.5 ? 1 : 0) | (c.shiftUp ? 2 : 0) | (c.shiftDown ? 4 : 0)];
}
/** Anything may arrive from outside: clamp it all. */
export function unpackControls(a: ArrayLike<unknown>, o: number, out: Controls): void {
  const n = (k: number, lo: number, hi: number) => {
    const v = Number(a[o + k]);
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0;
  };
  out.throttle = n(0, 0, 255) / 255;
  out.brake = n(1, 0, 255) / 255;
  out.steer = n(2, -127, 127) / 127;
  const b = n(3, 0, 7) | 0;
  out.handbrake = b & 1;
  out.shiftUp = !!(b & 2);
  out.shiftDown = !!(b & 4);
}
export function setAids(v: Vehicle, bits: number): void {
  v.abs = !!(bits & Aid.abs);
  v.tcs = !!(bits & Aid.tcs);
  v.esc = !!(bits & Aid.esc);
  v.steerAssist = !!(bits & Aid.assist);
  v.autoGearbox = !!(bits & Aid.auto);
}
export const aidBits = (v: Vehicle, lights: boolean): number => (v.abs ? Aid.abs : 0) | (v.tcs ? Aid.tcs : 0) | (v.esc ? Aid.esc : 0) | (v.steerAssist ? Aid.assist : 0) | (v.autoGearbox ? Aid.auto : 0) | (lights ? Aid.lights : 0);

// ------------------------------------------------------------------ snapshots

export interface WheelNet {
  /** Suspension travel from rest (m). */
  dy: number;
  slip: number;
  slipSpeed: number;
  detached: boolean;
  /** Where a lost wheel is, from the car's origin (m), and its axle direction. */
  x: number;
  y: number;
  z: number;
  ax: number;
  ay: number;
  az: number;
}
export interface CarNet {
  id: number;
  engineOn: boolean;
  braking: boolean;
  lights: boolean;
  held: boolean;
  /** Counters: a new body, and put back on the road (with or without one). */
  repairs: number;
  moves: number;
  gear: number;
  /** Chassis frame origin and orientation (x, y, z, w). */
  p: [number, number, number];
  q: [number, number, number, number];
  /** Velocity of the frame origin and rate of turn (world axes). */
  v: [number, number, number];
  w: [number, number, number];
  steer: number;
  throttle: number;
  rpm: number;
  damage: number;
  wheels: [WheelNet, WheelNet, WheelNet, WheelNet];
}
export interface Snapshot {
  tick: number;
  /** How many ticks ahead of the server this client's newest input was. */
  slack: number;
  cars: CarNet[];
}
export const SNAP_HEAD = 6;
export const CAR_BYTES = 54;

export type Quat = [number, number, number, number];
/** Orientation of a chassis frame (columns right, up, back). */
export function quatOf(f: Vehicle['frame']): Quat {
  const m00 = f.rx,
    m10 = f.ry,
    m20 = f.rz,
    m01 = f.ux,
    m11 = f.uy,
    m21 = f.uz,
    m02 = -f.fx,
    m12 = -f.fy,
    m22 = -f.fz;
  const t = m00 + m11 + m22;
  let q: Quat;
  if (t > 0) {
    const s = 0.5 / Math.sqrt(t + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(Math.max(1e-9, 1 + m00 - m11 - m22));
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(Math.max(1e-9, 1 + m11 - m00 - m22));
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(Math.max(1e-9, 1 + m22 - m00 - m11));
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  const l = Math.hypot(...q) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
export function frameOf(f: Vehicle['frame'], p: ArrayLike<number>, q: Quat): void {
  const [x, y, z, w] = q;
  f.rx = 1 - 2 * (y * y + z * z);
  f.ry = 2 * (x * y + z * w);
  f.rz = 2 * (x * z - y * w);
  f.ux = 2 * (x * y - z * w);
  f.uy = 1 - 2 * (x * x + z * z);
  f.uz = 2 * (y * z + x * w);
  f.fx = -2 * (x * z + y * w);
  f.fy = -2 * (y * z - x * w);
  f.fz = -(1 - 2 * (x * x + y * y));
  f.ox = p[0]!;
  f.oy = p[1]!;
  f.oz = p[2]!;
}

const M = new Float64Array(9);
const i8 = (x: number) => Math.max(-127, Math.min(127, Math.round(x)));
const u8 = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
const i16 = (x: number) => Math.max(-32767, Math.min(32767, Math.round(x)));

/** Read a simulated car into its network form. */
export function sampleCar(v: Vehicle, id: number, repairs: number, moves: number, held: boolean, lights: boolean): CarNet {
  const f = v.frame;
  v.motion(M);
  const rx = f.ox - M[0]!,
    ry = f.oy - M[1]!,
    rz = f.oz - M[2]!;
  const [wx, wy, wz] = [M[6]!, M[7]!, M[8]!];
  const wheel = (k: number): WheelNet => {
    const w = v.wheels[k]!;
    const h = w.hub * 3;
    const dx = v.pos[h]! - f.ox,
      dy = v.pos[h + 1]! - f.oy,
      dz = v.pos[h + 2]! - f.oz;
    return { dy: dx * f.ux + dy * f.uy + dz * f.uz - v.rest[h + 1]!, slip: w.slip, slipSpeed: w.slipSpeed, detached: w.detached, x: dx, y: dy, z: dz, ax: w.ax, ay: w.ay, az: w.az };
  };
  return {
    id,
    engineOn: v.engineOn,
    braking: (v.gear !== -1 ? v.ctl.brake : v.ctl.throttle) > 0.05,
    lights,
    held,
    repairs: repairs & 255,
    moves: moves & 255,
    gear: v.gear,
    p: [f.ox, f.oy, f.oz],
    q: quatOf(f),
    v: [M[3]! + wy * rz - wz * ry, M[4]! + wz * rx - wx * rz, M[5]! + wx * ry - wy * rx],
    w: [wx, wy, wz],
    steer: v.steer,
    throttle: Math.max(v.ctl.throttle, v.gear === -1 ? v.ctl.brake : 0),
    rpm: v.rpm,
    damage: v.damage,
    wheels: [wheel(0), wheel(1), wheel(2), wheel(3)],
  };
}

export function writeSnapshot(tick: number, cars: readonly CarNet[]): Uint8Array {
  let size = SNAP_HEAD;
  for (const c of cars) size += CAR_BYTES + 9 * c.wheels.filter((w) => w.detached).length;
  const out = new Uint8Array(size);
  const d = new DataView(out.buffer);
  d.setUint32(0, tick >>> 0, true);
  out[5] = cars.length;
  let o = SNAP_HEAD;
  for (const c of cars) {
    out[o] = c.id;
    let fl = (c.engineOn ? 1 : 0) | (c.braking ? 2 : 0) | (c.lights ? 4 : 0) | (c.held ? 8 : 0);
    c.wheels.forEach((w, k) => (fl |= w.detached ? 16 << k : 0));
    out[o + 1] = fl;
    out[o + 2] = c.repairs;
    d.setInt8(o + 3, c.gear);
    for (let k = 0; k < 3; k++) {
      d.setFloat32(o + 4 + k * 4, c.p[k]!, true);
      d.setInt16(o + 24 + k * 2, i16(c.v[k]! * 100), true);
      d.setInt16(o + 30 + k * 2, i16(c.w[k]! * 1000), true);
    }
    for (let k = 0; k < 4; k++) d.setInt16(o + 16 + k * 2, i16(c.q[k]! * 32767), true);
    c.wheels.forEach((w, k) => {
      d.setInt8(o + 36 + k * 3, i8(w.dy * 400));
      out[o + 37 + k * 3] = u8(w.slip * 80);
      out[o + 38 + k * 3] = u8(w.slipSpeed * 5);
    });
    d.setInt8(o + 48, i8(c.steer * 120));
    out[o + 49] = u8(c.throttle * 255);
    out[o + 50] = u8(c.rpm / 40);
    d.setUint16(o + 51, Math.min(65535, Math.round(c.damage / 100)), true);
    out[o + 53] = c.moves;
    o += CAR_BYTES;
    for (const w of c.wheels) {
      if (!w.detached) continue;
      d.setInt16(o, i16(w.x * 100), true);
      d.setInt16(o + 2, i16(w.y * 100), true);
      d.setInt16(o + 4, i16(w.z * 100), true);
      d.setInt8(o + 6, i8(w.ax * 127));
      d.setInt8(o + 7, i8(w.ay * 127));
      d.setInt8(o + 8, i8(w.az * 127));
      o += 9;
    }
  }
  return out;
}
/** Each client gets the same snapshot with its own slack in byte 4. */
export function stampSlack(snap: Uint8Array, slack: number): Uint8Array {
  const out = snap.slice();
  new DataView(out.buffer).setInt8(4, i8(slack));
  return out;
}

export function readSnapshot(b: Uint8Array): Snapshot | null {
  if (b.length < SNAP_HEAD) return null;
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const cars: CarNet[] = [];
  let o = SNAP_HEAD;
  for (let i = 0; i < b[5]!; i++) {
    if (o + CAR_BYTES > b.length) return null;
    const fl = b[o + 1]!;
    const f3 = (at: number, s: number): [number, number, number] => [d.getInt16(at, true) / s, d.getInt16(at + 2, true) / s, d.getInt16(at + 4, true) / s];
    const q: Quat = [0, 0, 0, 1];
    for (let k = 0; k < 4; k++) q[k] = d.getInt16(o + 16 + k * 2, true) / 32767;
    const l = Math.hypot(...q) || 1;
    const at = o;
    const wheels = [0, 1, 2, 3].map((k) => ({ dy: d.getInt8(at + 36 + k * 3) / 400, slip: b[at + 37 + k * 3]! / 80, slipSpeed: b[at + 38 + k * 3]! / 5, detached: !!(fl & (16 << k)), x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 })) as CarNet['wheels'];
    o += CAR_BYTES;
    for (const w of wheels) {
      if (!w.detached) continue;
      if (o + 9 > b.length) return null;
      [w.x, w.y, w.z] = f3(o, 100);
      w.ax = d.getInt8(o + 6) / 127;
      w.ay = d.getInt8(o + 7) / 127;
      w.az = d.getInt8(o + 8) / 127;
      o += 9;
    }
    cars.push({
      id: b[at]!,
      engineOn: !!(fl & 1),
      braking: !!(fl & 2),
      lights: !!(fl & 4),
      held: !!(fl & 8),
      repairs: b[at + 2]!,
      moves: b[at + 53]!,
      gear: d.getInt8(at + 3),
      p: [d.getFloat32(at + 4, true), d.getFloat32(at + 8, true), d.getFloat32(at + 12, true)],
      q: [q[0] / l, q[1] / l, q[2] / l, q[3] / l],
      v: f3(at + 24, 100),
      w: f3(at + 30, 1000),
      steer: d.getInt8(at + 48) / 120,
      throttle: b[at + 49]! / 255,
      rpm: b[at + 50]! * 40,
      damage: d.getUint16(at + 51, true) * 100,
      wheels,
    });
  }
  return { tick: d.getUint32(0, true), slack: d.getInt8(4), cars };
}

// ------------------------------------------------------------------ bent bodies

export interface Shape {
  id: number;
  repairs: number;
  engineHealth: number;
  zones: [number, number, number, number];
  /** Node positions in the chassis frame (m), 2 mm steps. */
  local: Float64Array;
  /** One bit per beam: still holding. */
  alive: Uint8Array;
  /** For the driver of the car: [beam, permanent length change as a share] of every bent beam. */
  bent: [number, number][] | null;
}
const SHAPE_HEAD = 9;

/** `full` adds the bent beams, for the one client that simulates this car. */
export function writeShape(v: Vehicle, id: number, repairs: number, full = false): Uint8Array {
  const bits = Math.ceil(v.nb / 8);
  const bent: [number, number][] = [];
  if (full)
    for (let i = 0; i < v.nb; i++) {
      const r = v.bL0[i]! / v.bOrig[i]! - (v.st.beams[i]!.L0 ?? v.bOrig[i]!) / v.bOrig[i]!;
      if (v.bAlive[i] && Math.abs(r) > 0.0004) bent.push([i, r]);
    }
  const base = SHAPE_HEAD + v.n * 6 + bits;
  const out = new Uint8Array(base + (full ? 2 + bent.length * 4 : 0));
  const d = new DataView(out.buffer);
  out[0] = id;
  out[1] = repairs & 255;
  out[2] = u8(v.engineHealth * 255);
  for (let k = 0; k < 4; k++) out[3 + k] = u8(v.zoneDamage[k]! / 1000);
  d.setUint16(7, v.n, true);
  const f = v.frame;
  for (let i = 0; i < v.n; i++) {
    const x = v.pos[i * 3]! - f.ox,
      y = v.pos[i * 3 + 1]! - f.oy,
      z = v.pos[i * 3 + 2]! - f.oz;
    d.setInt16(SHAPE_HEAD + i * 6, i16((x * f.rx + y * f.ry + z * f.rz) * 500), true);
    d.setInt16(SHAPE_HEAD + i * 6 + 2, i16((x * f.ux + y * f.uy + z * f.uz) * 500), true);
    d.setInt16(SHAPE_HEAD + i * 6 + 4, i16(-(x * f.fx + y * f.fy + z * f.fz) * 500), true);
  }
  for (let i = 0; i < v.nb; i++) if (v.bAlive[i]) out[SHAPE_HEAD + v.n * 6 + (i >> 3)]! |= 1 << (i & 7);
  if (full) {
    d.setUint16(base, bent.length, true);
    bent.forEach(([i, r], k) => {
      d.setUint16(base + 2 + k * 4, i, true);
      d.setInt16(base + 4 + k * 4, i16(r * 32000), true);
    });
  }
  return out;
}
export function readShape(b: Uint8Array, beams: number): Shape | null {
  if (b.length < SHAPE_HEAD) return null;
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = d.getUint16(7, true);
  if (b.length < SHAPE_HEAD + n * 6) return null;
  const local = new Float64Array(n * 3);
  for (let i = 0; i < n * 3; i++) local[i] = d.getInt16(SHAPE_HEAD + i * 2, true) / 500;
  const base = SHAPE_HEAD + n * 6 + Math.ceil(beams / 8);
  let bent: Shape['bent'] = null;
  if (b.length >= base + 2) {
    bent = [];
    const m = d.getUint16(base, true);
    if (b.length < base + 2 + m * 4) return null;
    for (let k = 0; k < m; k++) bent.push([d.getUint16(base + 2 + k * 4, true), d.getInt16(base + 4 + k * 4, true) / 32000]);
  }
  return { id: b[0]!, repairs: b[1]!, engineHealth: b[2]! / 255, zones: [b[3]! * 1000, b[4]! * 1000, b[5]! * 1000, b[6]! * 1000], local, alive: b.slice(SHAPE_HEAD + n * 6, base), bent };
}
