/**
 * An online race seen from one car. Our own car is simulated here in full, a little ahead of the
 * server, so it answers at once; the server simulates it too, from the same inputs, and its word is
 * final: each snapshot is compared with where our car was at that very tick. If they differ, our car
 * is put back to that tick, set right, and driven up to the present again from the recorded inputs.
 * (Feeding old errors into the present does not work: the tires have long answered them.)
 * The others are puppets (see puppet.ts).
 * No sockets and no DOM in here, so the tests can run it against a server through a bad line.
 */
import type { Vehicle, Controls, Saved } from '../sim/vehicle';
import { PhysicsWorld, TICK_DT } from '../sim/world';
import { gridSlot, type Circuit } from '../race/circuits';
import { RaceRules, type Phase, type RaceEvent, type RacerState, type Standing } from '../race/rules';
import { RECOVERY_HOLD, idle, type RaceLike } from '../race/session';
import { surfaceY, type BuiltMap } from '../world/mapgen';
import { aidBits, frameOf, packControls, quatOf, readShape, readSnapshot, unpackControls, type CarNet, type Quat, type Shape } from './codec';
import type { RaceStateMsg } from './protocol';
import { Puppet, qconj, qexp, qlog, qmul } from './puppet';

/** Inputs should reach the server this many ticks early: enough for an uneven line. */
const SLACK = 3;
/** Inputs repeated in each packet, against loss. */
const REPEAT = 8;
const LOG = 80;
/** Differences below these are rounding, not errors: shift (m), turn (rad), speed (m/s). */
const FINE = [0.03, 0.012, 0.15] as const;

interface Was {
  tick: number;
  /** The whole car as the tick began, and what the driver did in it. */
  car: Saved | null;
  input: [number, number, number, number];
  wait: number;
  p: [number, number, number];
  q: Quat;
  v: [number, number, number];
  w: [number, number, number];
}

export interface GridCar {
  id: number;
  name: string;
  v: Vehicle;
}

const M = new Float64Array(9);

export class OnlineRace implements RaceLike {
  readonly mode = 'race' as const;
  readonly map: BuiltMap;
  readonly circuit: Circuit;
  readonly physics: PhysicsWorld;
  readonly laps: number;
  readonly events: RaceEvent[] = [];
  readonly recovered: number[] = [];
  /** Used as a notebook only: the server fills it in. */
  private readonly rules: RaceRules;
  readonly me: Vehicle;
  readonly myId: number;
  readonly puppets = new Map<number, Puppet>();
  /** Cars that left the race, for the view to remove. */
  readonly gone: number[] = [];
  private readonly log: (Was | undefined)[] = new Array(LOG);
  private readonly input: Controls = idle();
  /** Scripted driver: called every tick to fill in the controls. */
  driver: ((c: Controls) => void) | null = null;
  lights = false;
  private readonly sent: [number, number, number, number][] = [];
  private sinceSend = 0;
  private synced = false;
  private slackAvg = SLACK;
  private repairs = 0;
  private moves = 0;
  private wait = 0;
  private gearOff = 0;
  /** Snapshots in a row that disagreed about each wheel being on. */
  private wheelOff = [0, 0, 0, 0];
  /** Snapshots in a row in which only our own copy of the car was damaged. */
  private phantom = 0;
  /** Driving again from a corrected past: the recorded inputs are used and nothing is sent. */
  private replaying = false;
  private clock = { tick: 0, time: -99 };
  private lastSnap = 0;
  readonly stats = { snaps: 0, hard: 0, err: 0, errMax: 0, reshaped: 0, jumps: 0, reruns: 0, rerunMs: 0 };
  /** Hands over a packet: first tick, aids, four numbers per tick. */
  send: (t: number, aids: number, c: number[]) => void = () => undefined;

  constructor(map: BuiltMap, circuit: Circuit, laps: number, grid: readonly GridCar[], myId: number) {
    this.map = map;
    this.circuit = circuit;
    this.laps = laps;
    this.myId = myId;
    this.physics = new PhysicsWorld(map.hf, map.statics);
    this.rules = new RaceRules(circuit, { mode: 'race', laps, countdown: 5 });
    let me: Vehicle | null = null;
    grid.forEach((g, k) => {
      const slot = gridSlot(circuit, k);
      g.v.place(slot.x, surfaceY(map, slot.x, slot.z) + 0.08, slot.z, slot.yaw);
      this.rules.add(g.id, g.name);
      this.physics.add(g.v);
      if (g.id === myId) me = g.v;
      else this.puppets.set(g.id, new Puppet(g.v, g.id));
    });
    if (!me) throw new Error('Not on the grid');
    this.me = me;
    this.physics.onTick = (t) => this.tick(t);
    this.physics.onSub = (dt) => {
      const m = this.me.frame;
      for (const p of this.puppets.values()) {
        const f = p.v.frame;
        if (Math.abs(f.ox - m.ox) + Math.abs(f.oz - m.oz) > 24) continue;
        p.pushed(dt);
        p.coast(dt);
      }
    };
  }

  // ------------------------------------------------------------------ RaceLike
  get time(): number {
    // Before the clock is known the lights are still red.
    return this.clock.time < -90 ? -5 : this.clock.time + (this.physics.now - this.clock.tick) * TICK_DT;
  }
  get phase(): Phase {
    const p = this.rules.phase;
    return p === 'countdown' && this.time >= 0 ? 'green' : p;
  }
  state(id: number): RacerState | undefined {
    return this.rules.racers.get(id);
  }
  held(id: number): number {
    return id === this.myId ? Math.max(0, this.wait) : 0;
  }
  standings(): Standing[] {
    return this.rules.standings();
  }

  // ------------------------------------------------------------------ our own car
  /** Advance by real time with the player's present input. */
  step(dt: number, input: Controls): void {
    Object.assign(this.input, { throttle: input.throttle, brake: input.brake, steer: input.steer, handbrake: input.handbrake });
    // A press of the shift paddle must not fall between two ticks.
    this.input.shiftUp ||= input.shiftUp;
    this.input.shiftDown ||= input.shiftDown;
    const off = this.slackAvg - SLACK;
    // Run a touch faster or slower until our inputs arrive as early as they should.
    this.physics.timeScale = this.synced ? 1 - Math.max(-0.05, Math.min(0.05, off * 0.012)) : 1;
    this.physics.step(dt);
    const now = this.physics.now;
    for (const p of this.puppets.values()) {
      p.ease(dt);
      p.pose(now, this.map.hf);
      p.spin(dt);
    }
  }

  private tick(t: number): void {
    for (const p of this.puppets.values()) p.pose(t, this.map.hf);
    const v = this.me;
    // Where we are as this tick begins: the server's snapshot of tick t is compared with it.
    v.computeFrame();
    v.motion(M);
    const f = v.frame;
    const rx = f.ox - M[0]!,
      ry = f.oy - M[1]!,
      rz = f.oz - M[2]!;
    const wx = M[6]!,
      wy = M[7]!,
      wz = M[8]!;
    const old = this.log[t % LOG];
    const h: Was = {
      tick: t,
      car: v.save(old?.car ?? null),
      input: old && this.replaying ? old.input : [0, 0, 0, 0],
      wait: this.replaying && old ? old.wait : this.wait,
      p: [f.ox, f.oy, f.oz],
      q: quatOf(f),
      v: [M[3]! + wy * rz - wz * ry, M[4]! + wz * rx - wx * rz, M[5]! + wx * ry - wy * rx],
      w: [wx, wy, wz],
    };
    this.log[t % LOG] = h;
    if (!this.replaying) {
      this.driver?.(this.input);
      h.input = packControls(this.input);
      this.input.shiftUp = this.input.shiftDown = false;
      this.sent.push(h.input);
      if (this.sent.length > REPEAT) this.sent.shift();
      if (++this.sinceSend >= 2) {
        this.sinceSend = 0;
        this.send(t - this.sent.length + 1, aidBits(v, this.lights), this.sent.flat());
      }
      if (this.wait > 0) this.wait -= TICK_DT;
    }
    unpackControls(h.input, 0, v.ctl);
    v.steerAngle = null;
    if (this.clock.time + (t - this.clock.tick) * TICK_DT < -1e-6 || h.wait > 0 || this.rules.phase === 'grid') {
      v.ctl.brake = 1;
      v.ctl.handbrake = 1;
      if (v.gear < 1 && v.autoGearbox) v.gear = 1;
    }
    if (v.broken()) {
      // Numbers gone bad: stand still until the server's next word puts us right.
      v.repair();
      const s = gridSlot(this.circuit, 0);
      v.place(s.x, surfaceY(this.map, s.x, s.z), s.z, s.yaw);
      this.repairs = -1;
    }
  }

  /** A stiff shift and turn of the whole car, with a change of speed and rate of turn. */
  private nudge(d: Float64Array): void {
    const v = this.me,
      f = v.frame,
      P = v.pos,
      V = v.vel;
    const q = qexp(d[3]!, d[4]!, d[5]!);
    const turn = (x: number, y: number, z: number): [number, number, number] => {
      const [a, b, c, w] = q;
      const tx = 2 * (b * z - c * y),
        ty = 2 * (c * x - a * z),
        tz = 2 * (a * y - b * x);
      return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
    };
    const { ox, oy, oz } = f;
    // Parts that have come off go their own way: turned about a car far away, they would take off.
    const off = v.cameOff();
    for (let i = 0; i < P.length; i += 3) {
      if (off(i / 3)) continue;
      const [x, y, z] = turn(P[i]! - ox, P[i + 1]! - oy, P[i + 2]! - oz);
      P[i] = ox + x + d[0]!;
      P[i + 1] = oy + y + d[1]!;
      P[i + 2] = oz + z + d[2]!;
      const [a, b, c] = turn(V[i]!, V[i + 1]!, V[i + 2]!);
      V[i] = a + d[6]! + d[10]! * z - d[11]! * y;
      V[i + 1] = b + d[7]! + d[11]! * x - d[9]! * z;
      V[i + 2] = c + d[8]! + d[9]! * y - d[10]! * x;
    }
    v.computeFrame();
  }

  /** Put the whole car where the server has it, now (`ahead` seconds after its word was written). */
  private teleport(s: CarNet, ahead: number): void {
    const v = this.me;
    const T = { rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1, ox: 0, oy: 0, oz: 0 };
    const p = s.p.map((x, k) => x + s.v[k]! * ahead);
    const q = qmul(qexp(s.w[0] * ahead, s.w[1] * ahead, s.w[2] * ahead), s.q);
    v.computeFrame();
    const f = { ...v.frame };
    frameOf(T, p, q);
    // What has come off stays where it lies.
    const off = v.cameOff();
    for (let i = 0; i < v.pos.length; i += 3) {
      if (off(i / 3)) continue;
      const x = v.pos[i]! - f.ox,
        y = v.pos[i + 1]! - f.oy,
        z = v.pos[i + 2]! - f.oz;
      const a = x * f.rx + y * f.ry + z * f.rz,
        b = x * f.ux + y * f.uy + z * f.uz,
        c = x * f.fx + y * f.fy + z * f.fz;
      const X = T.rx * a + T.ux * b + T.fx * c,
        Y = T.ry * a + T.uy * b + T.fy * c,
        Z = T.rz * a + T.uz * b + T.fz * c;
      v.pos[i] = T.ox + X;
      v.pos[i + 1] = T.oy + Y;
      v.pos[i + 2] = T.oz + Z;
      v.vel[i] = s.v[0] + s.w[1] * Z - s.w[2] * Y;
      v.vel[i + 1] = s.v[1] + s.w[2] * X - s.w[0] * Z;
      v.vel[i + 2] = s.v[2] + s.w[0] * Y - s.w[1] * X;
    }
    v.computeFrame();
    const fwd = s.v[0] * v.frame.fx + s.v[1] * v.frame.fy + s.v[2] * v.frame.fz;
    for (const w of v.wheels) if (!w.detached) w.omega = fwd / w.radius;
    v.gear = s.gear;
    v.rpm = s.rpm;
    this.log.fill(undefined);
  }

  // ------------------------------------------------------------------ news from the server
  onSnap(bytes: Uint8Array): void {
    const s = readSnapshot(bytes);
    if (!s || s.tick < this.lastSnap) return;
    this.lastSnap = s.tick;
    this.stats.snaps++;
    if (!this.synced) {
      this.synced = true;
      this.physics.tick = s.tick + 8;
      this.slackAvg = SLACK;
      this.log.fill(undefined);
    } else {
      this.slackAvg += (s.slack - this.slackAvg) * 0.12;
      // Far out (a stall, a hidden tab): jump instead of catching up at walking pace.
      const ahead = this.physics.tick - s.tick;
      if (ahead < -1 || ahead > 75 || (Math.abs(this.slackAvg - SLACK) > 12 && Math.abs(s.slack - SLACK) > 12)) {
        this.physics.tick = ahead < -1 || ahead > 75 ? s.tick + 8 : Math.max(s.tick + 1, this.physics.tick - Math.round(s.slack - SLACK));
        this.slackAvg = SLACK;
        this.log.fill(undefined);
        this.stats.jumps++;
      }
    }
    const here = new Set<number>();
    for (const c of s.cars) {
      here.add(c.id);
      if (c.id === this.myId) this.mine(c, s.tick);
      else {
        const p = this.puppets.get(c.id);
        if (!p) continue;
        if (p.seen && p.moves !== c.moves) this.recovered.push(c.id);
        p.take(c, s.tick, this.physics.now);
      }
    }
    for (const [id, p] of this.puppets)
      if (!here.has(id)) {
        this.puppets.delete(id);
        this.physics.remove(p.v);
        this.gone.push(id);
      }
  }

  private mine(c: CarNet, tick: number): void {
    const v = this.me;
    if (c.repairs !== this.repairs) {
      if (this.repairs >= 0 && c.repairs > 0) this.recovered.push(this.myId);
      this.repairs = c.repairs;
      this.moves = c.moves;
      v.repair();
      this.wheelOff.fill(0);
      // Back in its factory shape first: a crumpled body with straight beams would burst open.
      v.place(c.p[0]!, c.p[1]!, c.p[2]!, 0);
      this.teleport(c, 0);
      const late = (this.physics.tick - tick) * TICK_DT;
      this.wait = c.held ? RECOVERY_HOLD - late : 0;
      return;
    }
    if (c.moves !== this.moves) {
      // Put back on the road as it is.
      this.moves = c.moves;
      this.recovered.push(this.myId);
      this.wheelOff.fill(0);
      v.setDown(c.p[0]!, c.p[1]!, c.p[2]!, 0);
      this.teleport(c, 0);
      this.wait = c.held ? RECOVERY_HOLD - (this.physics.tick - tick) * TICK_DT : 0;
      return;
    }
    // The gearbox may round differently for a tick; a lasting difference is the server's to settle.
    this.gearOff = c.gear === v.gear ? 0 : this.gearOff + 1;
    if (this.gearOff > 12) {
      v.gear = c.gear;
      this.gearOff = 0;
    }
    const h = this.log[tick % LOG];
    if (!h || h.tick !== tick) {
      // Nothing to compare with (just started, or a jump): go there if we are clearly elsewhere.
      const f = v.frame;
      if (Math.hypot(f.ox - c.p[0], f.oy - c.p[1], f.oz - c.p[2]) > 6 + v.speed * 0.4) {
        this.teleport(c, Math.min(0.3, Math.max(0, (this.physics.tick - tick) * TICK_DT)));
        this.stats.hard++;
      }
      return;
    }
    // A wheel is on or off as the server says, once it is clear that the two crashes went differently.
    let refit = false;
    c.wheels.forEach((n, k) => {
      const off = h.car ? h.car.wheels[k]!.detached : v.wheels[k]!.detached;
      this.wheelOff[k] = n.detached === off ? 0 : this.wheelOff[k]! + 1;
      if (this.wheelOff[k]! < (n.detached ? 3 : 8)) return;
      this.wheelOff[k] = 0;
      const f = v.frame;
      v.fitWheel(k, !n.detached, [f.ox + n.x, f.oy + n.y, f.oz + n.z]);
      if (n.detached) Object.assign(v.wheels[k]!, { ax: n.ax, ay: n.ay, az: n.az });
      refit = true;
    });
    if (refit) {
      // The past must not take it off (or put it on) again.
      this.log.fill(undefined);
      return;
    }
    // How hard a crash was is the server's to say, once ours has stopped adding to it.
    const dmg = h.car ? (h.car.vals[h.car.keys.indexOf('damage')] as number) : -1;
    if (c.damage === 0 && dmg > 100) {
      // We ran into something that was not there on the server, which will not send a body it has
      // never seen bent: knock ours straight again.
      if (dmg === v.damage && ++this.phantom > 5) {
        v.damage = this.phantom = 0;
        this.reshape({ id: this.myId, repairs: c.repairs, engineHealth: 1, zones: [0, 0, 0, 0], local: Float64Array.from(v.rest), alive: new Uint8Array(Math.ceil(v.nb / 8)).fill(255), bent: [] });
        this.log.fill(undefined);
        return;
      }
    } else {
      this.phantom = 0;
      if (dmg === v.damage && Math.abs(dmg - c.damage) > 100) v.damage = c.damage;
    }
    const d = new Float64Array(12);
    const r = qlog(qmul(c.q, qconj(h.q)));
    for (let k = 0; k < 3; k++) {
      d[k] = c.p[k]! - h.p[k]!;
      d[3 + k] = r[k]!;
      d[6 + k] = c.v[k]! - h.v[k]!;
      d[9 + k] = c.w[k]! - h.w[k]!;
    }
    const far = Math.hypot(d[0]!, d[1]!, d[2]!);
    this.stats.err = this.stats.err * 0.95 + far * 0.05;
    this.stats.errMax = Math.max(this.stats.errMax, far);
    const now = this.physics.tick;
    if (!h.car || now - tick > LOG - 4) return;
    if (far < FINE[0] && Math.hypot(...r) < FINE[1] && Math.hypot(d[6]!, d[7]!, d[8]!) < FINE[2]) return;
    // Back to that moment, set right, and forward again.
    const t0 = performance.now();
    const loud = v.crashEnergy;
    v.load(h.car);
    v.rpm = c.rpm;
    if (this.gearOff === 0 || Math.abs(v.gear - c.gear) > 1) v.gear = c.gear;
    this.nudge(d);
    // Wheels keep turning with the road.
    const dv = (d[6]! * v.frame.fx + d[7]! * v.frame.fy + d[8]! * v.frame.fz);
    for (const w of v.wheels) if (!w.detached) w.omega += dv / w.radius;
    this.replaying = true;
    this.physics.rerun(tick);
    this.replaying = false;
    // Crashing twice is still one crash.
    v.crashEnergy = Math.max(loud, 0);
    this.stats.reruns++;
    this.stats.rerunMs += performance.now() - t0;
    if (far > 3) this.stats.hard++;
  }

  onShape(bytes: Uint8Array): void {
    const v = bytes[0] === this.myId ? this.me : this.puppets.get(bytes[0]!)?.v;
    const s = v && readShape(bytes, v.nb);
    if (!s) return;
    if (s.id !== this.myId) return this.puppets.get(s.id)?.bend(s);
    if (s.repairs === (this.repairs & 255)) this.reshape(s);
  }

  /** Our own bodywork: ours if it is close, the server's if the two crashes went differently. */
  private reshape(s: Shape): void {
    const v = this.me,
      f = v.frame;
    if (s.local.length !== v.n * 3) return;
    v.computeFrame();
    let worst = 0;
    const L = s.local;
    for (let i = 0; i < v.n; i++) {
      if (v.hubFlag[i]) continue;
      const x = v.pos[i * 3]! - f.ox,
        y = v.pos[i * 3 + 1]! - f.oy,
        z = v.pos[i * 3 + 2]! - f.oz;
      const a = x * f.rx + y * f.ry + z * f.rz - L[i * 3]!,
        b = x * f.ux + y * f.uy + z * f.uz - L[i * 3 + 1]!,
        c = -(x * f.fx + y * f.fy + z * f.fz) - L[i * 3 + 2]!;
      worst = Math.max(worst, a * a + b * b + c * c);
    }
    v.engineHealth = s.engineHealth;
    s.zones.forEach((z, k) => (v.zoneDamage[k] = z));
    let off = 0;
    if (s.bent) {
      const bent = new Map(s.bent);
      for (let i = 0; i < v.nb; i++) if (v.bAlive[i]) off = Math.max(off, Math.abs(v.bL0[i]! - (v.st.beams[i]!.L0 ?? v.bOrig[i]!) - (bent.get(i) ?? 0) * v.bOrig[i]!));
    }
    // Bent wheel mountings: the server's, whether or not the rest of the body needs putting right.
    const seats = v.hubAt.slice();
    v.seatHubs(L, 0, 1, 0);
    let moved = 0;
    v.wheels.forEach((w, k) => {
      if (!w.detached) moved = Math.max(moved, Math.abs(seats[k * 2]! - v.hubAt[k * 2]!), Math.abs(seats[k * 2 + 1]! - v.hubAt[k * 2 + 1]!));
    });
    if (moved < 0.008) v.hubAt.set(seats);
    else for (const h of this.log) h?.car?.hubs.set(v.hubAt);
    if (worst < 0.05 * 0.05 && off < 0.01) return;
    this.stats.reshaped++;
    for (let i = 0; i < v.n; i++) {
      if (v.hubFlag[i]) continue;
      const x = L[i * 3]!,
        y = L[i * 3 + 1]!,
        z = L[i * 3 + 2]!;
      v.pos[i * 3] = f.ox + f.rx * x + f.ux * y - f.fx * z;
      v.pos[i * 3 + 1] = f.oy + f.ry * x + f.uy * y - f.fy * z;
      v.pos[i * 3 + 2] = f.oz + f.rz * x + f.uz * y - f.fz * z;
    }
    // The beams get the lengths the server's have settled at (or, without those, rest as they are).
    const bent = s.bent && new Map(s.bent);
    for (let i = 0; i < v.nb; i++) {
      const up = (s.alive[i >> 3]! >> (i & 7)) & 1;
      const a = v.ba[i]!,
        b = v.bb[i]!;
      // What holds a wheel comes and goes with that wheel (see `mine`), never by itself.
      if (!v.hubFlag[a] && !v.hubFlag[b]) v.bAlive[i] = up;
      if (bent) {
        v.bL0[i] = (v.st.beams[i]!.L0 ?? v.bOrig[i]!) + (bent.get(i) ?? 0) * v.bOrig[i]!;
        continue;
      }
      if (!up || v.hubFlag[a] || v.hubFlag[b]) continue;
      v.bL0[i] = Math.hypot(v.pos[a * 3]! - v.pos[b * 3]!, v.pos[a * 3 + 1]! - v.pos[b * 3 + 1]!, v.pos[a * 3 + 2]! - v.pos[b * 3 + 2]!);
    }
    v.recount();
    // The past must not bring the old body back.
    this.log.fill(undefined);
  }

  onState(m: RaceStateMsg): void {
    this.clock = { tick: m.tick, time: m.time };
    this.rules.phase = m.phase as Phase;
    this.rules.time = m.time;
    for (const a of m.r) {
      const r = this.rules.racers.get(a[0]!);
      if (!r) continue;
      const fl = a[7]!;
      r.place = a[1]!;
      r.lap = a[2]!;
      r.progress = a[3]!;
      r.lapStart = Math.max(0, a[4]!);
      r.best = a[5]! < 0 ? Infinity : a[5]!;
      r.finish = a[6]! < 0 ? null : a[6]!;
      r.started = !!(fl & 1);
      r.dnf = !!(fl & 2);
      r.stuck = !!(fl & 4);
      r.left = !!(fl & 16);
      r.wrongWay = !!(fl & 32);
      r.recoveries = a[8] ?? 0;
    }
  }

  onEvents(ev: RaceEvent[]): void {
    for (const e of ev) {
      const r = 'id' in e ? this.rules.racers.get(e.id) : undefined;
      if (r && e.type === 'lap') r.laps.push(e.time);
      if (e.type === 'go') this.rules.phase = 'green';
      this.events.push(e);
    }
  }
}
