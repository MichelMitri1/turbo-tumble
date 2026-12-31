/**
 * A race as a simulation: the map, the soft-body cars, the rules and the AI, advanced in fixed
 * 50 Hz ticks. No rendering and no network, so the browser, the server and the tests all run the
 * same thing.
 */
import { carById, type CarSpec } from '../sim/specs';
import { PACE } from './pace';
import { procShape } from '../sim/shape';
import { buildStructure, type Structure } from '../sim/structure';
import { Vehicle, type Controls } from '../sim/vehicle';
import { PhysicsWorld, TICK_DT, TICK_STEPS } from '../sim/world';
import { slopeAt, surfaceY, type BuiltMap } from '../world/mapgen';
import { gridSlot, type Circuit, type Pose } from './circuits';
import { RaceDriver } from './driver';
import { RaceRules, type CarSample, type Phase, type RaceEvent, type RaceMode, type RaceOptions, type RacerState, type Standing } from './rules';

/** What the game needs from a race, whether it runs here or on the server. */
export interface RaceLike {
  readonly map: BuiltMap;
  readonly circuit: Circuit;
  readonly physics: PhysicsWorld;
  readonly mode: RaceMode;
  readonly laps: number;
  readonly events: RaceEvent[];
  readonly recovered: number[];
  readonly time: number;
  readonly phase: Phase;
  state(id: number): RacerState | undefined;
  held(id: number): number;
  standings(): Standing[];
}

export interface Entry {
  id: number;
  name: string;
  car: string;
  paint: string;
  /** Null for people; 0.8 … 1 for AI drivers. */
  skill: number | null;
}

export interface Racer extends Entry {
  spec: CarSpec;
  v: Vehicle;
  input: Controls;
  driver: RaceDriver | null;
  /** Seconds left standing still after a recovery. */
  held: number;
  /** Bumped by every repair and every time the car is put back, so remote views can tell. */
  repairs: number;
  moves: number;
  /** Furthest point reached (m) and the seconds since; where it was last put back, and how often in vain. */
  reached: number;
  idle: number;
  mark: number;
  tries: number;
  /** Sitting still on purpose: disconnected, not yet loaded. */
  parked: boolean;
  /** Left the race: the car is no longer on the track. */
  gone: boolean;
}

/** Standstill after being put back on the road: a recovery costs time but not the race. */
export const RECOVERY_HOLD = 2.5;
/** Without repairs: how often an AI driver is put back in vain before the wreck is towed away … */
const TRIES = 3;
/** … and the seconds a person's wreck may get nowhere before a warning, and before it is out. */
const STUCK = [35, 60] as const;

export const DRIVERS = ['Ferrand', 'Okafor', 'Lindqvist', 'Castellan', 'Ito', 'Novak', 'Amari', 'Whitlock'];

/**
 * AI entries for a grid: different cars that lap this circuit about as fast as `car`, each driver a
 * little different in skill.
 */
export function rivals(count: number, car: string, skill: number, firstId: number, seed: number, circuit = 'handling'): Entry[] {
  const pace = PACE[circuit] ?? PACE.handling!;
  const own = pace[car] ?? 45;
  const pool = Object.keys(pace)
    .sort((a, b) => Math.abs(pace[a]! - own) - Math.abs(pace[b]! - own))
    .slice(0, 9);
  return Array.from({ length: count }, (_, k) => {
    const id = pool[(k + seed) % pool.length]!;
    const paints = carById(id).paints;
    return { id: firstId + k, name: DRIVERS[(k + seed) % DRIVERS.length]!, car: id, paint: paints[(k * 2 + seed + 1) % paints.length]!, skill: skill - (k % 4) * 0.012 };
  });
}

const structures = new Map<string, Structure>();
export function structureOf(spec: CarSpec): Structure {
  let s = structures.get(spec.id);
  if (!s) structures.set(spec.id, (s = buildStructure(spec, procShape(spec.shape))));
  return s;
}

export const idle = (): Controls => ({ throttle: 0, brake: 0, steer: 0, handbrake: 0, shiftUp: false, shiftDown: false });

export class RaceSession implements RaceLike {
  readonly map: BuiltMap;
  readonly circuit: Circuit;
  readonly physics: PhysicsWorld;
  readonly rules: RaceRules;
  readonly repairs: boolean;
  readonly racers: Racer[] = [];
  /** Events of the latest ticks; the owner drains them. */
  readonly events: RaceEvent[] = [];
  /** Racers put back on the road since last asked. */
  readonly recovered: number[] = [];
  private readonly samples: CarSample[] = [];

  constructor(map: BuiltMap, circuit: Circuit, entries: readonly Entry[], o: RaceOptions, makeVehicle: (spec: CarSpec) => Vehicle = (s) => new Vehicle(s, structureOf(s))) {
    this.map = map;
    this.circuit = circuit;
    this.physics = new PhysicsWorld(map.hf, map.statics);
    this.rules = new RaceRules(circuit, o);
    this.repairs = !!o.repairs;
    entries.forEach((e, k) => {
      const spec = carById(e.car);
      const v = makeVehicle(spec);
      this.physics.add(v);
      const slot = gridSlot(circuit, k);
      v.place(slot.x, this.ground(slot) + 0.08, slot.z, slot.yaw);
      const r: Racer = { ...e, spec, v, input: idle(), driver: e.skill === null ? null : new RaceDriver(v, circuit, e.skill, e.id + 3), held: 0, repairs: 0, moves: 0, reached: -1e9, idle: 0, mark: 0, tries: 0, parked: false, gone: false };
      this.racers.push(r);
      this.rules.add(e.id, e.name);
      this.samples.push({ id: e.id, x: slot.x, z: slot.z, vx: 0, vz: 0 });
    });
    this.physics.onTick = () => this.tick();
  }

  get mode(): RaceMode {
    return this.rules.mode;
  }
  get laps(): number {
    return this.rules.laps;
  }
  get time(): number {
    return this.rules.time;
  }
  get phase(): Phase {
    return this.rules.phase;
  }
  state(id: number): RacerState | undefined {
    return this.rules.racers.get(id);
  }
  held(id: number): number {
    return this.racer(id)?.held ?? 0;
  }
  standings(): Standing[] {
    return this.rules.standings();
  }

  racer(id: number): Racer | undefined {
    return this.racers.find((r) => r.id === id);
  }

  /** Somebody left for good: classify them where they stopped and clear the car off the track. */
  withdraw(id: number): void {
    const r = this.racer(id);
    if (!r || r.gone) return;
    r.gone = true;
    this.physics.remove(r.v);
    this.rules.retire(id);
  }

  /** Let the AI drive a person's car (demo and automated tests). */
  takeOver(id: number, skill: number): void {
    const r = this.racer(id);
    if (r) r.driver = new RaceDriver(r.v, this.circuit, skill, id + 3);
  }

  private ground(p: { x: number; z: number }): number {
    return surfaceY(this.map, p.x, p.z);
  }

  start(): void {
    this.rules.start();
  }

  /** Advance whole ticks without a clock (server, tests). */
  run(ticks: number): void {
    this.physics.substeps(ticks * TICK_STEPS);
  }

  private tick(): void {
    const live = this.rules.live;
    const vs = this.physics.vehicles;
    this.racers.forEach((r, k) => {
      if (r.gone) return;
      const v = r.v;
      const st = this.rules.racers.get(r.id)!;
      if (r.held > 0) r.held -= TICK_DT;
      if (v.broken()) this.recover(r.id, true);
      const racing = live && st.finish === null && !st.dnf;
      if (racing) this.patience(r, st);
      if (r.driver) {
        r.driver.update(TICK_DT, st, vs, live && r.held <= 0 && !st.dnf);
        if (r.driver.wantsRecovery && racing) {
          // Nobody mends it, and it will not get round like this.
          const hopeless = !this.repairs && (r.tries >= TRIES || v.wheels.filter((w) => w.detached).length > 1);
          if (!hopeless) {
            r.tries++;
            r.mark = st.progress;
            this.recover(r.id);
          } else if (r.skill === null) this.rules.giveUp(r.id);
          else this.withdraw(r.id);
        }
      } else {
        Object.assign(v.ctl, r.input);
        if (!live || r.held > 0) {
          // On the grid the engine may be revved, but the car is held.
          v.ctl.brake = 1;
          v.ctl.handbrake = 1;
          if (v.gear < 1 && v.autoGearbox) v.gear = 1;
        } else if (r.parked) {
          // Nobody at the wheel: roll to a stop. (A firm brake at a standstill would select reverse.)
          Object.assign(v.ctl, idle(), { brake: 0.45, handbrake: Math.abs(v.fwdSpeed) < 3 ? 1 : 0 });
          if (v.gear < 1) v.gear = 1;
        }
      }
      const s = this.samples[k]!;
      const f = v.frame;
      s.x = f.ox;
      s.z = f.oz;
      s.vx = f.fx * v.fwdSpeed;
      s.vz = f.fz * v.fwdSpeed;
    });
    this.events.push(...this.rules.update(TICK_DT, this.samples));
  }

  /** Has a car got any further lately? A person's wreck that has not is out, or the race would never end. */
  private patience(r: Racer, st: RacerState): void {
    r.idle += TICK_DT;
    if (st.progress > r.reached + 15) {
      r.reached = st.progress;
      r.idle = 0;
    }
    if (st.progress > r.mark + 100) r.tries = 0;
    const wreck = !this.repairs && this.mode === 'race' && r.skill === null && r.v.damage > 5000;
    st.stuck = wreck && r.idle > STUCK[0];
    if (wreck && r.idle > STUCK[1]) this.rules.giveUp(r.id);
  }

  /** Put a car back on the road beside the place it has come to: repaired, or as the crash left it. */
  recover(id: number, mend = this.repairs): void {
    const r = this.racer(id);
    if (!r || r.gone) return;
    const others = this.racers.filter((o) => o !== r && !o.gone).map((o) => ({ x: o.v.frame.ox, z: o.v.frame.oz }));
    const p: Pose = this.rules.recoverPose(id, others);
    if (mend) {
      r.v.repair();
      r.v.place(p.x, this.ground(p) + 0.12, p.z, p.yaw);
      r.repairs++;
    } else r.v.setDown(p.x, this.ground(p) + 0.12, p.z, p.yaw, slopeAt(this.map, p.x, p.z));
    r.moves++;
    r.held = RECOVERY_HOLD;
    r.driver?.reset();
    this.rules.recovered(id);
    this.recovered.push(id);
  }
}
