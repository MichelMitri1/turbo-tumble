/** Things to drive. One arcade model for all of them, run by the server and by the driver's own page. Three-free. */
import { MOVE } from './config';
import { ground, HALF, roadDist, ROADS, type Solid } from './island';
import type { World } from './world';

export interface RideDef {
  id: string; name: string;
  /** Half length, half width, and the height of the tub's rim. */
  hl: number; hw: number; top: number;
  /** Where each person's feet rest: right, up, back. The driver is first. */
  seats: ReadonlyArray<readonly [number, number, number]>;
  max: number; boost: number; pull: number; steer: number; grip: number; hp: number;
  /** Axles, half the track, and wheel radius. */
  front: number; rear: number; track: number; r: number;
  /** How hard it is to stop with a hedge. */
  heft: number;
}
export const RIDES: RideDef[] = [
  { id: 'rattler', name: 'Rattler', hl: 2.05, hw: 0.92, top: 1.15, seats: [[-0.42, 0.46, 0.18], [0.42, 0.46, 0.18], [-0.42, 0.58, 1.12], [0.42, 0.58, 1.12]], max: 23, boost: 31, pull: 11, steer: 0.62, grip: 6.5, hp: 420, front: -1.42, rear: 1.32, track: 0.86, r: 0.44, heft: 0.8 },
  { id: 'dray', name: 'Dray', hl: 2.85, hw: 1.08, top: 1.35, seats: [[-0.46, 0.86, -0.85], [0.46, 0.86, -0.85], [-0.5, 0.98, 0.95], [0.5, 0.98, 1.75]], max: 17.5, boost: 23, pull: 7.5, steer: 0.5, grip: 8, hp: 720, front: -1.85, rear: 1.6, track: 0.98, r: 0.52, heft: 1.5 },
  { id: 'midge', name: 'Midge', hl: 1.5, hw: 0.66, top: 0.95, seats: [[0, 0.36, 0.1], [0, 0.5, 0.92]], max: 26, boost: 34, pull: 14, steer: 0.78, grip: 5.2, hp: 260, front: -1.02, rear: 0.98, track: 0.62, r: 0.36, heft: 0.45 },
];
export interface Ride {
  id: number; kind: number;
  x: number; y: number; z: number; yaw: number;
  vx: number; vy: number; vz: number;
  /** Where the front wheels point, how full the boiler is, and how the body lies on the ground. */
  steer: number; steam: number; pitch: number; roll: number; floor: boolean;
  hp: number;
  /** Who sits where; -1 is empty. */
  seats: number[];
  tint: number;
  /** It has been touched, so its place is news. */
  moved: boolean;
  /** When it was last rammed into something, so that one knock counts once. */
  knock: number;
}
export interface Drive { mx: number; mz: number; brake: boolean; boost: boolean }
export const PARKED: Drive = { mx: 0, mz: 0, brake: true, boost: false };
const TINTS = [0xb8432c, 0x1f6b73, 0xe0a03a, 0x4f6a35, 0x24507c, 0xdcd0b6, 0x6d3142, 0x7f989b];

let bays: Array<[number, number, number]> | null = null;
/** Lay-bys: level, clear places beside the roads, with which way to face. */
function layBys(w: World): Array<[number, number, number]> {
  if (bays) return bays;
  bays = [];
  for (const r of ROADS) {
    let gone = 0, side = 1;
    for (let i = 2; i < r.length - 1; i++) {
      const [ax, az] = r[i - 1] as [number, number], [bx, bz] = r[i + 1] as [number, number], l = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / l, uz = (bz - az) / l;
      gone += l / 2;
      if (gone < 14) continue;
      side = -side;
      // The road wanders off its line, so feel for its edge.
      let x = ax, z = az, ok = false;
      for (let o = 1; o < 12 && !ok; o += 0.5) { x = r[i]![0]! - uz * o * side; z = r[i]![1]! + ux * o * side; const d = roadDist(x, z); ok = d > 2.4 && d < 4.4; }
      if (!ok || bays.some((q) => Math.hypot(q[0] - x, q[1] - z) < 24)) continue;
      const y = ground(x, z), yaw = Math.atan2(-ux, -uz) + (side > 0 ? 0 : Math.PI);
      let clear = y > 1.5;
      for (let a = -3.4; a <= 3.4 && clear; a += 0.85) for (const b of [-1.2, 0, 1.2]) { const px = x - Math.sin(yaw) * a + Math.cos(yaw) * b, pz = z - Math.cos(yaw) * a - Math.sin(yaw) * b, g = ground(px, pz); if (Math.abs(g - y) > 0.9 || w.support(px, pz, g + 3) > g + 0.05 || w.blocker(px, pz, g)) clear = false; }
      if (clear) { bays.push([x, z, yaw]); gone = 0; }
    }
  }
  return bays;
}
/** This match's vehicles: a different third of the lay-bys each time, spread out. */
export function park(w: World, rand: () => number, n = 52): Ride[] {
  const all = [...layBys(w)], out: Ride[] = [];
  while (all.length && out.length < n) {
    const [x, z, yaw] = all.splice(Math.floor(rand() * all.length), 1)![0]!, k = rand();
    if (out.some((r) => Math.hypot(r.x - x, r.z - z) < 58)) continue;
    const kind = k < 0.5 ? 0 : k < 0.72 ? 1 : 2, r: Ride = { id: out.length, kind, x, y: ground(x, z), z, yaw, vx: 0, vy: 0, vz: 0, steer: 0, steam: 1, pitch: 0, roll: 0, floor: true, hp: RIDES[kind]!.hp, seats: RIDES[kind]!.seats.map(() => -1), tint: TINTS[Math.floor(rand() * TINTS.length)]!, moved: false, knock: -9 };
    stepRide(w, r, PARKED, 1 / 30);
    out.push(r);
  }
  return out;
}
/** From the ride's own axes (right, up, back) to the world. */
export function onRide(r: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }, a: number, b: number, c: number): [number, number, number] {
  const s = Math.sin(r.yaw), k = Math.cos(r.yaw), up = b - a * r.roll - c * r.pitch;
  a += b * r.roll; c += b * r.pitch;
  return [r.x + k * a + s * c, r.y + up, r.z - s * a + k * c];
}
export const seatAt = (r: Ride, seat: number): [number, number, number] => { const q = RIDES[r.kind]!.seats[seat]!; return onRide(r, q[0], q[1], q[2]); };
/** Does a person standing at (x, z) touch it? */
export function touches(r: Ride, x: number, z: number, pad: number): boolean {
  const d = RIDES[r.kind]!, s = Math.sin(r.yaw), c = Math.cos(r.yaw), ex = x - r.x, ez = z - r.z;
  return Math.abs(c * ex - s * ez) < d.hw + pad && Math.abs(s * ex + c * ez) < d.hl + pad;
}
/** A ray against its body: the tub, not the people in it. */
export function rideRay(r: Ride, o: readonly [number, number, number], d: readonly [number, number, number], max: number): number {
  const q = RIDES[r.kind]!, s = Math.sin(r.yaw), c = Math.cos(r.yaw), ex = o[0] - r.x, ez = o[2] - r.z;
  let a = 0, b = max;
  for (const [p, v, lo, hi] of [[c * ex - s * ez, c * d[0] - s * d[2], -q.hw, q.hw], [o[1] - r.y, d[1], 0.2, q.top], [s * ex + c * ez, s * d[0] + c * d[2], -q.hl, q.hl]] as const) {
    if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return Infinity; continue; }
    const m = (lo - p) / v, n = (hi - p) / v;
    a = Math.max(a, Math.min(m, n)); b = Math.min(b, Math.max(m, n));
    if (a > b) return Infinity;
  }
  return a;
}
/** What gives way when it is hit hard enough. */
export function frail(s: Solid): boolean {
  if (s.kind === 'fence' || s.kind === 'crate' || s.kind === 'awning') return s.max < 500;
  if (s.kind === 'prop') return s.max <= 260 && s.x1 - s.x0 < 4 && s.z1 - s.z0 < 4;
  return s.kind === 'tree';
}
export interface Knock { smash: Solid[]; hard: Solid | null; speed: number }
const NONE: Solid[] = [];
/** One step of 1/30 s. Reports what it went through and what stopped it; the match decides what that costs. */
export function stepRide(w: World, r: Ride, i: Drive, dt: number): Knock {
  const q = RIDES[r.kind]!, out: Knock = { smash: NONE, hard: null, speed: 0 };
  const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw), rx = -fz, rz = fx;
  let vf = r.vx * fx + r.vz * fz, vr = r.vx * rx + r.vz * rz;
  const wreck = r.hp <= 0, wet = r.y < -0.55, boost = i.boost && i.mz > 0 && r.steam > 0 && !wreck && !wet;
  r.steam = boost ? Math.max(0, r.steam - dt / 3.2) : Math.min(1, r.steam + dt / 9);
  // ---- steering: quick at a crawl, calm at speed
  const want = -i.mx * q.steer / (1 + Math.max(0, Math.abs(vf) - 5) * 0.085);
  r.steer += (want - r.steer) * (1 - Math.exp(-dt * 9));
  if (r.floor) {
    const rough = roadDist(r.x, r.z) > 4.6 ? 0.8 : 1, top = (boost ? q.boost : q.max) * rough * (wet ? 0.28 : 1);
    if (wreck) vf *= Math.exp(-dt * 3);
    else if (i.mz > 0) vf += (vf < 0 ? q.pull * 2.4 : q.pull * (boost ? 1.5 : 1) * Math.max(0, 1 - vf / top)) * i.mz * dt;
    else if (i.mz < 0) vf += (vf > 0.5 ? -q.pull * 2.4 : -q.pull * 0.8 * Math.max(0, 1 + vf / (q.max * 0.42))) * -i.mz * dt;
    if (vf > top) vf -= (vf - top) * (1 - Math.exp(-dt * 1.6));
    vf *= Math.exp(-dt * (i.mz ? 0.05 : 0.55));
    if (i.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), (i.mz ? 7 : 13) * dt);
    // Hills pull.
    vf -= r.pitch * 9 * dt * (Math.abs(vf) < 0.4 && i.brake ? 0 : 1);
    const L = q.rear - q.front, turn = (vf / L) * Math.tan(r.steer), loose = i.brake && Math.abs(vf) > 5;
    r.yaw += Math.max(-2.6, Math.min(2.6, turn * (loose ? 1.45 : 1))) * dt;
    vr *= Math.exp(-dt * q.grip * (loose ? 0.22 : 1));
  } else r.yaw += r.steer * 0.35 * dt;
  const gx = -Math.sin(r.yaw), gz = -Math.cos(r.yaw);
  // Grip turns the way it is going to follow the way it points.
  r.vx = gx * vf - gz * vr; r.vz = gz * vf + gx * vr;
  r.vy -= MOVE.gravity * dt;
  const px = r.x, pz = r.z;
  r.x = Math.max(-HALF + 6, Math.min(HALF - 6, r.x + r.vx * dt));
  r.z = Math.max(-HALF + 6, Math.min(HALF - 6, r.z + r.vz * dt));
  // ---- three circles along its length push it out of whatever it has run into
  const sp = Math.hypot(r.vx, r.vz), rad = q.hw * 0.96;
  for (const o of [-(q.hl - rad), 0, q.hl - rad]) for (let n = 0; n < 2; n++) {
    const cx = r.x - gx * o, cz = r.z - gz * o, y = r.y - o * r.pitch, h = w.press(cx, cz, y + 0.5, y + 1.5, rad);
    if (!h) break;
    if (frail(h.s) && sp > 6 && !wreck) {
      if (out.smash === NONE) out.smash = [];
      if (out.smash.includes(h.s)) break;
      out.smash.push(h.s);
      const lose = Math.min(0.55, (h.s.kind === 'tree' ? 0.34 : 0.1) / q.heft);
      r.vx *= 1 - lose; r.vz *= 1 - lose;
      break;
    }
    r.x += h.nx * h.deep; r.z += h.nz * h.deep;
    const into = -(r.vx * h.nx + r.vz * h.nz);
    if (into > 0) {
      r.vx += h.nx * into * 1.25; r.vz += h.nz * into * 1.25;
      // A glancing knock turns it along the wall.
      r.yaw += (o * -(gx * h.nz - gz * h.nx)) * Math.min(0.06, into * 0.006);
      if (into > out.speed) { out.speed = into; out.hard = h.s; }
    }
  }
  // ---- sit on the ground at four wheels
  const at = (a: number, c: number) => { const x = r.x - gz * a - gx * c, z = r.z + gx * a - gz * c; return w.support(x, z, r.y - c * r.pitch - a * r.roll + 0.35); };
  const a = at(-q.track, q.front), b = at(q.track, q.front), c = at(-q.track, q.rear), d = at(q.track, q.rear), f = (a + b) / 2, k = (c + d) / 2, L = q.rear - q.front, base = f + ((k - f) * -q.front) / L;
  if (base - r.y > 1.15 || (sp > 0.5 && ((f - k) / L) * Math.sign(vf || 1) > 1.05)) {
    // Too steep to climb.
    r.x = px; r.z = pz; r.vx *= -0.2; r.vz *= -0.2;
  }
  const ny = r.y + r.vy * dt;
  if (ny <= base + 0.02) {
    const rise = (base - r.y) / dt;
    r.vy = r.floor ? Math.max(-14, Math.min(9, rise)) : Math.max(0, Math.min(3, -r.vy * 0.18));
    r.y = base; r.floor = true;
  } else { r.y = ny; r.floor = ny - base < 0.12; }
  const ease = 1 - Math.exp(-dt * (r.floor ? 12 : 1.4));
  r.pitch += ((r.floor ? (f - k) / L : -0.12) - r.pitch) * ease;
  r.roll += ((r.floor ? ((a + c) / 2 - (b + d) / 2) / (2 * q.track) : 0) - r.roll) * ease;
  if (r.y < -1.05) { r.y = -1.05; r.vy = 0; r.floor = true; }
  if (sp > 0.4 || !r.floor) r.moved = true;
  return out;
}
