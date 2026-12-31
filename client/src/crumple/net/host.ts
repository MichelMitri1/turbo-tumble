/**
 * The race as the server runs it: the full soft-body simulation and the rules, fed with
 * tick-stamped inputs. No sockets and no threads in here, so the tests run the very same thing.
 */
import type { Controls } from '../sim/vehicle';
import { buildCircuit, circuitById } from '../race/circuits';
import type { RaceEvent } from '../race/rules';
import { RaceSession, idle, type Entry } from '../race/session';
import { buildMap, type BuiltMap } from '../world/mapgen';
import { MAPS } from '../world/maps';
import { sampleCar, setAids, unpackControls, writeShape, writeSnapshot, Aid } from './codec';
import { SNAP_EVERY, type RaceStateMsg, type ResultRow } from './protocol';

/** A body is sent again once it has taken this much more damage (J) … */
const SHAPE_STEP = 1000;
/** … but never more often than this (ticks). */
const SHAPE_GAP = 12;
/** A damaged car's driver gets to compare notes at least this often (ticks). */
const AUDIT = 100;
/** Without input for this long (ticks) a car coasts to a stop. */
const SILENT = 50;
/** Seconds the race goes on once every person is home. */
const AFTERGLOW = 6;

export interface HostOut {
  snap(bytes: Uint8Array, slack: Map<number, number>): void;
  /** `own` is the fuller version for the car's own driver (null for AI cars). */
  shape(id: number, bytes: Uint8Array, own: Uint8Array | null): void;
  events(ev: RaceEvent[]): void;
  state(s: RaceStateMsg): void;
  done(rows: ResultRow[]): void;
}

interface Driver {
  buf: Map<number, { c: Controls; aids: number }>;
  last: { c: Controls; aids: number };
  /** Newest tick an input was received for. */
  newest: number;
  heard: number;
}

const maps = new Map<string, BuiltMap>();
export function mapFor(id: string): BuiltMap {
  let m = maps.get(id);
  if (!m) {
    maps.clear(); // one at a time: a map is some 60 MB
    maps.set(id, (m = buildMap(MAPS.find((q) => q.id === id)!)));
  }
  return m;
}

export class RaceHost {
  readonly S: RaceSession;
  private readonly out: HostOut;
  private readonly people = new Map<number, Driver>();
  private readonly shaped = new Map<number, { damage: number; tick: number; repairs: number; settle: boolean }>();
  private homeAt = -1;
  private over = false;
  private lastPhase = '';

  constructor(circuit: string, laps: number, grid: readonly Entry[], out: HostOut, repairs = false) {
    const def = circuitById(circuit);
    const map = mapFor(def.map);
    this.out = out;
    this.S = new RaceSession(map, buildCircuit(map, def), grid, { mode: 'race', laps, grace: 60, countdown: 5, repairs });
    for (const e of grid) if (e.skill === null) this.people.set(e.id, { buf: new Map(), last: { c: idle(), aids: 31 }, newest: 0, heard: 0 });
    const inner = this.S.physics.onTick!;
    this.S.physics.onTick = (t) => {
      this.feed(t);
      inner(t);
    };
  }

  get tick(): number {
    return this.S.physics.tick;
  }
  get finished(): boolean {
    return this.over;
  }

  start(): void {
    this.S.start();
    this.state();
  }

  /** Inputs for `n` ticks from `t` on. Late ones are of no use; far-off ones are not believed. */
  input(id: number, t: number, aids: number, c: ArrayLike<unknown>): void {
    const d = this.people.get(id);
    if (!d || !Number.isInteger(t)) return;
    const n = Math.min(16, Math.floor(c.length / 4));
    for (let i = 0; i < n; i++) {
      const k = t + i;
      if (k < this.tick || k > this.tick + 100) continue;
      const ctl = idle();
      unpackControls(c, i * 4, ctl);
      d.buf.set(k, { c: ctl, aids: aids & 63 });
    }
    d.newest = Math.max(d.newest, Math.min(this.tick + 100, t + n - 1));
    d.heard = this.tick;
  }

  /** Slack as measured when a packet arrives: how many ticks early its newest input is. */
  private slack(): Map<number, number> {
    const m = new Map<number, number>();
    for (const [id, d] of this.people) m.set(id, d.newest - this.tick);
    return m;
  }

  private feed(t: number): void {
    for (const [id, d] of this.people) {
      const r = this.S.racer(id)!;
      const got = d.buf.get(t);
      if (got) d.last = got;
      else if (d.last.c.shiftUp || d.last.c.shiftDown) d.last = { ...d.last, c: { ...d.last.c, shiftUp: false, shiftDown: false } };
      for (const k of d.buf.keys()) if (k <= t) d.buf.delete(k);
      r.parked = t - d.heard > SILENT;
      Object.assign(r.input, d.last.c);
      setAids(r.v, d.last.aids);
      r.v.steerAngle = null;
    }
  }

  recover(id: number): void {
    const r = this.S.racer(id);
    if (r && this.S.rules.live && r.held <= 0) this.S.recover(id);
  }

  giveUp(id: number): void {
    if (!this.S.rules.live) return;
    this.S.rules.giveUp(id);
    this.state();
  }

  leave(id: number): void {
    this.S.withdraw(id);
    this.people.delete(id);
    this.state();
  }

  /** Everything a client that (re)connects needs to see the cars as they are. */
  shapes(id: number): Uint8Array[] {
    return this.S.racers.filter((r) => !r.gone && r.v.damage > 0).map((r) => writeShape(r.v, r.id, r.repairs, r.id === id));
  }

  /** Run one tick and report. */
  step(): void {
    const S = this.S;
    S.run(1);
    const t = this.tick;
    S.recovered.length = 0;
    if (S.events.length) this.out.events(S.events.splice(0));
    if (t % SNAP_EVERY === 0) {
      const cars = S.racers.filter((r) => !r.gone).map((r) => sampleCar(r.v, r.id, r.repairs, r.moves, r.held > 0, !!((this.people.get(r.id)?.last.aids ?? 0) & Aid.lights)));
      this.out.snap(writeSnapshot(t, cars), this.slack());
    }
    for (const r of S.racers) {
      if (r.gone) continue;
      let q = this.shaped.get(r.id);
      if (!q) this.shaped.set(r.id, (q = { damage: 0, tick: -99, repairs: r.repairs, settle: false }));
      if (q.repairs !== r.repairs) Object.assign(q, { damage: 0, repairs: r.repairs, settle: false });
      if (t - q.tick < SHAPE_GAP) continue;
      const grew = r.v.damage - q.damage > SHAPE_STEP;
      // One more once it has stopped folding, so everyone ends up with the final shape.
      const audit = r.skill === null && r.v.damage > 0 && t - q.tick >= AUDIT;
      if (!grew && !q.settle && !audit) continue;
      Object.assign(q, { damage: r.v.damage, tick: t, settle: grew });
      this.out.shape(r.id, writeShape(r.v, r.id, r.repairs), r.skill === null ? writeShape(r.v, r.id, r.repairs, true) : null);
    }
    if (t % 10 === 0 || S.phase !== this.lastPhase) this.state();
    this.lastPhase = S.phase;
    // Everyone who is still here is home: no need to wait for the AI.
    if (S.phase === 'green') {
      const open = [...this.people.keys()].some((id) => {
        const st = S.state(id)!;
        return st.finish === null && !st.dnf;
      });
      if (open) this.homeAt = -1;
      else if (this.homeAt < 0) this.homeAt = S.time;
      else if (S.time - this.homeAt > AFTERGLOW) S.rules.close();
    }
    if (S.phase === 'done' && !this.over) {
      this.over = true;
      this.state();
      this.out.done(this.rows());
    }
  }

  private state(): void {
    const S = this.S;
    const n = (x: number | null) => (x === null || !Number.isFinite(x) ? -1 : +x.toFixed(3));
    this.out.state({
      tick: this.tick,
      time: +S.time.toFixed(3),
      phase: S.phase,
      r: S.racers.map((q) => {
        const s = S.state(q.id)!;
        const fl = (s.started ? 1 : 0) | (s.dnf ? 2 : 0) | (s.stuck ? 4 : 0) | (q.held > 0 ? 8 : 0) | (s.left ? 16 : 0) | (s.wrongWay ? 32 : 0);
        return [q.id, s.place, s.lap, +s.progress.toFixed(1), n(s.lapStart), n(s.best), n(s.finish), fl, s.recoveries];
      }),
    });
  }

  private rows(): ResultRow[] {
    return this.S.standings().map((p) => {
      const r = this.S.racer(p.id)!;
      return { id: r.id, name: r.name, car: r.car, paint: r.paint, place: p.place, finish: p.finish, best: Number.isFinite(p.best) ? p.best : null, gap: p.gap, dnf: p.dnf, ai: r.skill !== null };
    });
  }
}
