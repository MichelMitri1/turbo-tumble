/**
 * Race rules, free of physics, rendering and networking: grid, countdown, laps, timing, standings,
 * wrong-way calls, finishing and recovery poses. There are no checkpoints: a lap is once round, by
 * the distance along the road, and going back over the line takes off what going over it gave.
 * The same class judges solo races, split screen and the online server.
 */
import { distAt, lateral, nearest, poseAt, sampleAt, type Circuit, type Pose } from './circuits';

export type RaceMode = 'race' | 'trial';
export type Phase = 'grid' | 'countdown' | 'green' | 'done';

export interface RacerState {
  id: number;
  name: string;
  /** Laps completed. */
  lap: number;
  started: boolean;
  /** Race clock at the start of the current lap. */
  lapStart: number;
  laps: number[];
  best: number;
  /** Times at a third and two thirds of the current lap, and of the best one. */
  splits: number[];
  bestSplits: number[];
  finish: number | null;
  dnf: boolean;
  left: boolean;
  /** Finishing (or final) position once settled. */
  place: number;
  /** Distance along the road since the start line (m, negative before it): laps and places go by it. */
  progress: number;
  wrongWay: boolean;
  /** Time trial: this lap no longer counts. */
  invalid: boolean;
  offRoad: boolean;
  recoveries: number;
  /** Wrecked and getting nowhere: about to be out of the race. */
  stuck: boolean;
  // Working state.
  near: number;
  px: number;
  pz: number;
  wrongFor: number;
  offFor: number;
}

export type RaceEvent =
  | { type: 'count'; n: number }
  | { type: 'go' }
  | { type: 'split'; id: number; third: number; time: number; delta: number | null }
  | { type: 'lap'; id: number; lap: number; time: number; best: boolean; valid: boolean }
  | { type: 'finalLap'; id: number }
  | { type: 'finish'; id: number; time: number; place: number }
  | { type: 'done' };

export interface CarSample {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface Standing {
  id: number;
  name: string;
  place: number;
  lap: number;
  finish: number | null;
  dnf: boolean;
  best: number;
  /** Seconds behind the leader (finished racers) or metres behind. */
  gap: number;
  gapIsTime: boolean;
}

export interface RaceOptions {
  mode: RaceMode;
  laps: number;
  /** Seconds the others get to finish once the winner is home. */
  grace?: number;
  countdown?: number;
  /** A car put back on the road is repaired too. Without it, it goes on as the crash left it. */
  repairs?: boolean;
}

export class RaceRules {
  readonly circuit: Circuit;
  readonly mode: RaceMode;
  readonly laps: number;
  readonly grace: number;
  readonly countdown: number;
  readonly racers = new Map<number, RacerState>();
  phase: Phase = 'grid';
  /** Race clock (s): negative on the grid, 0 at the green light. */
  time: number;
  firstFinish: number | null = null;
  private finished = 0;
  private lastCount = 99;

  constructor(circuit: Circuit, o: RaceOptions) {
    this.circuit = circuit;
    this.mode = o.mode;
    this.laps = o.laps;
    this.grace = o.grace ?? 60;
    this.countdown = o.countdown ?? 4;
    this.time = -this.countdown;
  }

  add(id: number, name: string): RacerState {
    const r: RacerState = {
      id,
      name,
      lap: 0,
      started: false,
      lapStart: 0,
      laps: [],
      best: Infinity,
      splits: [],
      bestSplits: [],
      finish: null,
      dnf: false,
      left: false,
      place: this.racers.size + 1,
      progress: -8 - 8 * this.racers.size,
      wrongWay: false,
      invalid: false,
      offRoad: false,
      recoveries: 0,
      stuck: false,
      near: -1,
      px: NaN,
      pz: NaN,
      wrongFor: 0,
      offFor: 0,
    };
    this.racers.set(id, r);
    return r;
  }

  /** A racer gives up or disconnects for good: classified where they stopped. */
  retire(id: number): void {
    const r = this.racers.get(id);
    if (!r || r.finish !== null) return;
    r.dnf = true;
    r.left = true;
  }

  /** Out of the race, but still here. */
  giveUp(id: number): void {
    const r = this.racers.get(id);
    if (r && r.finish === null) r.dnf = true;
  }

  start(): void {
    if (this.phase === 'grid') this.phase = 'countdown';
  }

  /** Cars may move. */
  get live(): boolean {
    return this.phase === 'green' || this.phase === 'done';
  }

  update(dt: number, cars: readonly CarSample[]): RaceEvent[] {
    const ev: RaceEvent[] = [];
    if (this.phase === 'grid' || this.phase === 'done') {
      for (const c of cars) this.remember(c);
      return ev;
    }
    const t0 = this.time;
    this.time += dt;
    if (this.phase === 'countdown') {
      const n = Math.ceil(-this.time);
      if (n < this.lastCount && n >= 1 && n <= 3) ev.push({ type: 'count', n });
      this.lastCount = n;
      if (this.time >= -1e-9) {
        this.time = Math.max(0, this.time);
        this.phase = 'green';
        ev.push({ type: 'go' });
      }
      for (const c of cars) this.remember(c);
      return ev;
    }
    for (const c of cars) {
      const r = this.racers.get(c.id);
      if (!r || r.dnf) continue;
      this.advance(r, c, t0, dt, ev);
    }
    this.rank();
    this.settle(ev);
    return ev;
  }

  private remember(c: CarSample): void {
    const r = this.racers.get(c.id);
    if (!r) return;
    r.px = c.x;
    r.pz = c.z;
  }

  private advance(r: RacerState, c: CarSample, t0: number, dt: number, ev: RaceEvent[]): void {
    const C = this.circuit;
    const px = r.px,
      pz = r.pz;
    r.px = c.x;
    r.pz = c.z;
    if (!Number.isFinite(px)) return;
    r.near = nearest(C, c.x, c.z, r.near);
    if (r.finish === null) {
      // The same spot is a lap further each time round: of all those readings, the one next to the last.
      const s = distAt(C, r.near, c.x, c.z);
      const was = r.progress;
      r.progress = s + C.length * Math.round((was - s) / C.length);
      // Exactly when the car was over the line, by how far off it was before and after.
      const a = (px - C.x[0]!) * C.tx[0]! + (pz - C.z[0]!) * C.tz[0]!,
        b = (c.x - C.x[0]!) * C.tx[0]! + (c.z - C.z[0]!) * C.tz[0]!;
      const at = t0 + dt * (a < 0 && b >= 0 ? a / (a - b) : 1);
      if (r.progress >= (r.started ? (r.lap + 1) * C.length : 0)) this.line(r, at, ev);
      else if (r.started && r.splits.length < 2 && r.progress >= (r.lap + (r.splits.length + 1) / 3) * C.length) {
        const goal = (r.lap + (r.splits.length + 1) / 3) * C.length;
        const t = t0 + dt * Math.max(0, Math.min(1, (goal - was) / Math.max(1e-6, r.progress - was))) - r.lapStart;
        const best = r.bestSplits[r.splits.length];
        r.splits.push(t);
        ev.push({ type: 'split', id: r.id, third: r.splits.length, time: t, delta: best === undefined ? null : t - best });
      }
    }
    // Wrong way: moving against the road for a moment.
    const along = c.vx * C.tx[r.near]! + c.vz * C.tz[r.near]!;
    const speed = Math.hypot(c.vx, c.vz);
    r.wrongFor = along < -3 && along < -0.5 * speed ? r.wrongFor + dt : Math.max(0, r.wrongFor - dt * 3);
    r.wrongWay = r.finish === null && (r.wrongWay ? r.wrongFor > 0.05 : r.wrongFor > 0.8);
    r.wrongFor = Math.min(r.wrongFor, 1.2);
    const off = Math.abs(lateral(C, r.near, c.x, c.z)) > C.halfW + 1.6;
    r.offFor = off ? r.offFor + dt : 0;
    r.offRoad = off;
    if (this.mode === 'trial' && r.started && r.offFor > 0.6) r.invalid = true;
  }

  /** Over the line, having been all the way round. */
  private line(r: RacerState, at: number, ev: RaceEvent[]): void {
    const C = this.circuit;
    if (!r.started) {
      r.started = true;
      // A race lap is timed from the green light, a time-trial lap from the line.
      r.lapStart = this.mode === 'trial' ? at : 0;
      r.splits = [];
      return;
    }
    const time = at - r.lapStart;
    r.lap++;
    r.laps.push(time);
    const valid = !r.invalid;
    const best = valid && time < r.best;
    if (best) {
      r.best = time;
      r.bestSplits = r.splits.slice();
    }
    ev.push({ type: 'lap', id: r.id, lap: r.lap, time, best, valid });
    r.lapStart = at;
    r.splits = [];
    r.invalid = false;
    if (this.mode !== 'race') return;
    if (r.lap >= this.laps) {
      r.finish = at;
      r.progress = r.lap * C.length;
      r.place = ++this.finished;
      this.firstFinish ??= at;
      ev.push({ type: 'finish', id: r.id, time: at, place: r.place });
    } else if (r.lap === this.laps - 1) ev.push({ type: 'finalLap', id: r.id });
  }

  private order(): RacerState[] {
    return [...this.racers.values()].sort((a, b) => {
      if (a.finish !== null || b.finish !== null) return (a.finish ?? Infinity) - (b.finish ?? Infinity);
      if (a.dnf !== b.dnf) return a.dnf ? 1 : -1;
      return b.progress - a.progress || a.id - b.id;
    });
  }

  private rank(): void {
    this.order().forEach((r, i) => (r.place = i + 1));
  }

  private settle(ev: RaceEvent[]): void {
    if (this.mode !== 'race' || !this.racers.size) return;
    const open = [...this.racers.values()].filter((r) => r.finish === null && !r.dnf);
    const late = this.firstFinish !== null && this.time > this.firstFinish + this.grace;
    if (open.length && !late) return;
    for (const r of open) r.dnf = true;
    this.rank();
    this.phase = 'done';
    ev.push({ type: 'done' });
  }

  /** Close the race now (host ends it, or every human is home). */
  close(): void {
    if (this.phase !== 'green') return;
    for (const r of this.racers.values()) if (r.finish === null) r.dnf = true;
    this.rank();
    this.phase = 'done';
  }

  standings(): Standing[] {
    const o = this.order();
    const lead = o[0];
    return o.map((r, i) => {
      const timed = r.finish !== null && lead?.finish !== null && lead !== undefined;
      return { id: r.id, name: r.name, place: i + 1, lap: r.lap, finish: r.finish, dnf: r.dnf, best: r.best, gap: timed ? r.finish! - lead.finish! : (lead?.progress ?? 0) - r.progress, gapIsTime: timed };
    });
  }

  /**
   * Where a car goes back on the road: beside the place it has come to, on the centreline, moved
   * back or sideways until it is clear of `others`.
   */
  recoverPose(id: number, others: readonly { x: number; z: number }[] = []): Pose {
    const C = this.circuit;
    const r = this.racers.get(id);
    const s = !r ? -8 : r.finish !== null && r.near >= 0 ? C.s[r.near]! : r.progress - 2;
    for (let back = 0; back < 12; back++)
      for (const lat of [0, -C.halfW * 0.5, C.halfW * 0.5]) {
        const p = poseAt(C, s - back * 7, lat);
        if (others.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > 6)) return p;
      }
    return poseAt(C, s, 0);
  }

  /** Call when a car is put back: its next move starts from the new place. */
  recovered(id: number): void {
    const r = this.racers.get(id);
    if (!r) return;
    r.px = r.pz = NaN;
    r.near = r.finish === null ? sampleAt(this.circuit, r.progress) : r.near;
    r.wrongFor = 0;
    r.wrongWay = false;
    r.recoveries++;
    if (this.mode === 'trial') r.invalid = true;
  }
}

export function fmtTime(t: number): string {
  if (!Number.isFinite(t)) return '–:––.–––';
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000);
  return `${m}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
