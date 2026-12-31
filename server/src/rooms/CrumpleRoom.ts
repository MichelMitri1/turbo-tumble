import { Worker } from 'node:worker_threads';
import { Room, ServerError, type Client } from '@colyseus/core';
import { stampSlack } from '../../../client/src/crumple/net/codec';
import {
  Cz,
  CZ_MAX_PLAYERS,
  CZ_PROTOCOL,
  MAX_LAPS,
  SKILLS,
  type BeginMsg,
  type InputMsg,
  type JoinOptions,
  type LobbyPlayer,
  type LobbySettings,
  type LobbyState,
  type ResultRow,
  type RoomPhase,
} from '../../../client/src/crumple/net/protocol';
import { CIRCUITS } from '../../../client/src/crumple/race/circuits';
import { rivals } from '../../../client/src/crumple/race/session';
import { CARS } from '../../../client/src/crumple/sim/specs';
import type { FromWorker, ToWorker } from '../crumple/messages';
import { FastLane } from '../fastlane';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';

interface Member {
  key: string;
  id: number;
  name: string;
  car: string;
  paint: string;
  ready: boolean;
  connected: boolean;
  loaded: boolean;
}

/** Seconds a dropped player's seat is kept, and the longest wait for slow loaders. */
const SEAT = 20;
const LOAD_WAIT = 40;
const clean = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 16) || 'Driver';
const carOf = (id: unknown) => CARS.find((c) => c.id === id) ?? CARS[0]!;
const whole = (x: unknown, lo: number, hi: number, or: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, Math.round(x))) : or);

/**
 * Crumple Zone race room: a lobby with a code, then a race simulated and judged entirely here (in a
 * worker thread). Clients send tick-stamped inputs and get 25 snapshots a second.
 */
export class CrumpleRoom extends Room {
  // A few seats over the limit, so that a full room can say it is full.
  override maxClients = CZ_MAX_PLAYERS + 4;
  private readonly members = new Map<string, Member>();
  private host = '';
  private settings: LobbySettings = { circuit: CIRCUITS[0]!.id, laps: 3, ai: 0, level: 1, repairs: false };
  private phase: RoomPhase = 'lobby';
  private results: ResultRow[] | null = null;
  private worker: Worker | null = null;
  private lane!: FastLane;
  private begin: Omit<BeginMsg, 'you'> | null = null;
  private raceNo = 0;
  private built = false;
  private started = false;
  private loadTimer: { clear(): void } | null = null;
  private lastState: unknown = null;

  override onCreate(o: JoinOptions): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'crumple' });
    this.take(o?.settings);
    this.onMessage(Cz.Set, (c, m: Partial<Member> | undefined) => {
      const me = this.members.get(c.sessionId);
      if (!me || !m || typeof m !== 'object') return;
      if (m.name !== undefined) me.name = clean(m.name);
      if (this.phase !== 'lobby' && this.phase !== 'results') return;
      if (m.car !== undefined) me.car = carOf(m.car).id;
      const paints = carOf(me.car).paints;
      if (m.paint !== undefined || m.car !== undefined) me.paint = paints.includes(String(m.paint)) ? String(m.paint) : paints.includes(me.paint) ? me.paint : paints[0]!;
      if (typeof m.ready === 'boolean') me.ready = m.ready;
      this.lobby();
    });
    this.onMessage(Cz.Race, (c, m: Partial<LobbySettings> | undefined) => {
      if (c.sessionId !== this.host || this.phase !== 'lobby') return;
      this.take(m);
      this.lobby();
    });
    this.onMessage(Cz.Start, (c, m?: { restart?: boolean }) => {
      if (c.sessionId !== this.host || this.phase === 'loading') return;
      if (this.phase === 'racing') {
        if (m?.restart) this.launch(true);
        return;
      }
      const others = [...this.members.values()].filter((m) => m.connected && m.key !== this.host);
      if (this.phase === 'lobby' && others.some((m) => !m.ready)) return c.send(Cz.Error, { msg: 'Not everyone is ready yet.' });
      this.launch();
    });
    this.onMessage(Cz.Back, (c) => {
      if (c.sessionId !== this.host || this.phase !== 'results') return;
      this.toLobby();
    });
    this.onMessage(Cz.Loaded, (c) => {
      const me = this.members.get(c.sessionId);
      if (!me || me.loaded) return;
      me.loaded = true;
      this.lobby();
      this.green();
    });
    this.onMessage(Cz.Recover, (c) => this.phase === 'racing' && this.tell({ t: 'recover', id: this.members.get(c.sessionId)?.id ?? 0 }));
    this.onMessage(Cz.GiveUp, (c) => this.phase === 'racing' && this.tell({ t: 'giveup', id: this.members.get(c.sessionId)?.id ?? 0 }));
    this.lane = new FastLane(this);
    this.lane.on(Cz.Input, (c, m: InputMsg) => {
      const me = this.members.get(c.sessionId);
      if (!me || this.phase !== 'racing' || !Array.isArray(m?.c) || m.c.length > 64 || typeof m.t !== 'number' || typeof m.a !== 'number') return;
      this.tell({ t: 'input', id: me.id, tick: m.t, aids: m.a, c: m.c });
    });
    this.lane.on(Cz.Ping, (c, m: { t?: unknown } | undefined) => this.lane.send(c, Cz.Ping, { t: typeof m?.t === 'number' ? m.t : 0 }));
    console.log(`[crumple ${this.roomId}] created`);
  }

  override onJoin(c: Client, o: JoinOptions): void {
    if (o?.version !== CZ_PROTOCOL) throw new ServerError(4000, 'Your game is out of date. Refresh the page.');
    if (this.members.size >= CZ_MAX_PLAYERS) throw new ServerError(4002, 'That room is full.');
    if (this.phase !== 'lobby') throw new ServerError(4001, 'That race has already started. Ask the host to go back to the lobby.');
    const car = carOf(o.car);
    let id = 1;
    while ([...this.members.values()].some((m) => m.id === id)) id++;
    this.members.set(c.sessionId, { key: c.sessionId, id, name: clean(o.name), car: car.id, paint: car.paints.includes(o.paint) ? o.paint : car.paints[0]!, ready: false, connected: true, loaded: false });
    if (!this.host) this.host = c.sessionId;
    this.lobby();
  }

  override async onDrop(c: Client): Promise<void> {
    const m = this.members.get(c.sessionId);
    if (m) m.connected = false;
    if (this.host === c.sessionId) this.newHost();
    this.lobby();
    this.green();
    // Meanwhile the car rolls to a stop by itself: no inputs, no throttle.
    await this.allowReconnection(c, SEAT);
  }

  override onReconnect(c: Client): void {
    const m = this.members.get(c.sessionId);
    if (!m) return;
    m.connected = true;
    if (!this.host) this.host = c.sessionId;
    this.lobby();
    if (this.begin && this.phase !== 'lobby') {
      c.send(Cz.Begin, { ...this.begin, you: m.id });
      if (this.lastState) c.send(Cz.State, this.lastState);
      this.tell({ t: 'shapes', id: m.id });
    }
  }

  override onLeave(c: Client): void {
    this.lane.drop(c.sessionId);
    const m = this.members.get(c.sessionId);
    if (!m) return;
    this.members.delete(c.sessionId);
    if (this.phase === 'racing' || this.phase === 'loading') this.tell({ t: 'leave', id: m.id });
    if (this.host === c.sessionId) this.newHost();
    this.lobby();
    this.green();
  }

  override onDispose(): void {
    this.loadTimer?.clear();
    this.lane.dispose();
    void this.worker?.terminate();
    releaseRoomCode(this.roomId);
    console.log(`[crumple ${this.roomId}] closed`);
  }

  // ------------------------------------------------------------------ lobby
  private take(s: Partial<LobbySettings> | undefined): void {
    if (!s || typeof s !== 'object') return;
    if (CIRCUITS.some((q) => q.id === s.circuit)) this.settings.circuit = s.circuit!;
    this.settings.laps = whole(s.laps, 1, MAX_LAPS, this.settings.laps);
    this.settings.ai = whole(s.ai, 0, CZ_MAX_PLAYERS - 1, this.settings.ai);
    this.settings.level = whole(s.level, 0, SKILLS.length - 1, this.settings.level);
    if (typeof s.repairs === 'boolean') this.settings.repairs = s.repairs;
  }

  private newHost(): void {
    const next = [...this.members.values()].find((m) => m.connected && m.key !== this.host);
    // Nobody else is here: the seat stays theirs in case they come back.
    if (next) this.host = next.key;
    else if (!this.members.has(this.host)) this.host = this.members.keys().next().value ?? '';
  }

  private aiCount(): number {
    return Math.min(this.settings.ai, CZ_MAX_PLAYERS - this.members.size);
  }

  private lobby(): void {
    const players: LobbyPlayer[] = [...this.members.values()].map((m) => ({ ...m, host: m.key === this.host, ai: false }));
    const ids = players.map((p) => p.id);
    const first = this.begin && this.phase !== 'lobby' ? this.begin.grid.filter((g) => g.ai) : rivals(this.aiCount(), players[0]?.car ?? 'aurelia', 1, Math.max(0, ...ids) + 1, 0, this.settings.circuit);
    for (const a of first) players.push({ key: `ai${a.id}`, id: a.id, name: a.name, car: a.car, paint: a.paint, ready: true, host: false, connected: true, loaded: true, ai: true });
    const l: LobbyState = { code: this.roomId, phase: this.phase, players, settings: this.settings, results: this.results };
    this.broadcast(Cz.Lobby, l);
  }

  private toLobby(): void {
    this.phase = 'lobby';
    this.results = null;
    this.begin = null;
    this.tell({ t: 'stop' });
    for (const m of this.members.values()) m.ready = false;
    this.lobby();
  }

  // ------------------------------------------------------------------ race
  private tell(m: ToWorker): void {
    this.worker?.postMessage(m);
  }

  private launch(restart = false): void {
    // Whoever is away right now does not get a car, unless they were in the race that starts over.
    const people = [...this.members.values()].filter((m) => m.connected || (restart && this.begin?.grid.some((g) => g.id === m.id)));
    for (const m of this.members.values()) {
      m.loaded = false;
      m.ready = false;
    }
    const top = Math.max(...[...this.members.values()].map((m) => m.id));
    const ai = rivals(this.aiCount(), people[0]?.car ?? 'aurelia', SKILLS[this.settings.level]!, top + 1, Math.floor(Math.random() * 97), this.settings.circuit);
    const grid = [...ai, ...people.map((m) => ({ id: m.id, name: m.name, car: m.car, paint: m.paint, skill: null }))];
    this.begin = { no: ++this.raceNo, restart, circuit: this.settings.circuit, laps: this.settings.laps, grid: grid.map((g) => ({ id: g.id, name: g.name, car: g.car, paint: g.paint, ai: g.skill !== null })) };
    this.phase = 'loading';
    this.results = null;
    this.built = this.started = false;
    this.lastState = null;
    if (!this.worker) {
      this.worker = new Worker(new URL('../crumple/worker.ts', import.meta.url), { execArgv: ['--import', 'tsx'] });
      this.worker.on('message', (m: FromWorker) => this.hear(m));
      this.worker.on('error', (e) => this.failed(e instanceof Error ? e.message : String(e)));
    }
    this.tell({ t: 'build', circuit: this.settings.circuit, laps: this.settings.laps, repairs: this.settings.repairs, grid });
    this.lobby();
    for (const c of this.clients) {
      const m = this.members.get(c.sessionId);
      if (m) c.send(Cz.Begin, { ...this.begin, you: m.id });
    }
    this.loadTimer?.clear();
    this.loadTimer = this.clock.setTimeout(() => this.green(true), LOAD_WAIT * 1000);
    console.log(`[crumple ${this.roomId}] race: ${people.length} players, ${ai.length} AI, ${this.settings.circuit} × ${this.settings.laps}`);
  }

  /** Start the countdown once the track is built and everyone has loaded it (or has had long enough). */
  private green(late = false): void {
    if (this.phase !== 'loading' || !this.built || this.started) return;
    if (!late && [...this.members.values()].some((m) => m.connected && !m.loaded)) return;
    this.started = true;
    this.phase = 'racing';
    this.loadTimer?.clear();
    this.tell({ t: 'go' });
    this.lobby();
  }

  private client(id: number): Client | undefined {
    for (const c of this.clients) if (this.members.get(c.sessionId)?.id === id) return c;
    return undefined;
  }

  private hear(m: FromWorker): void {
    // Until the new track is built, news is still from the race before it.
    if (this.phase === 'loading' && !this.built && m.t !== 'built' && m.t !== 'failed') return;
    if (m.t === 'snap') {
      const slack = new Map(m.slack);
      for (const c of this.clients) {
        const me = this.members.get(c.sessionId);
        if (me?.loaded) this.lane.sendBytes(c, Cz.Snap, stampSlack(m.bytes, slack.get(me.id) ?? 0));
      }
    } else if (m.t === 'shape') {
      for (const c of this.clients) c.sendBytes(Cz.Shape, m.own && this.members.get(c.sessionId)?.id === m.id ? m.own : m.bytes);
    } else if (m.t === 'shapeFor') this.client(m.id)?.sendBytes(Cz.Shape, m.bytes);
    else if (m.t === 'events') this.broadcast(Cz.Events, m.ev);
    else if (m.t === 'state') {
      this.lastState = m.s;
      this.broadcast(Cz.State, m.s);
    } else if (m.t === 'built') {
      this.built = true;
      console.log(`[crumple ${this.roomId}] track built in ${m.ms} ms`);
      this.green();
    } else if (m.t === 'done') {
      this.phase = 'results';
      this.results = m.rows;
      this.lobby();
      // The cars may roll on behind the results for a while, but not for ever.
      this.clock.setTimeout(() => this.phase === 'results' && this.results === m.rows && this.tell({ t: 'stop' }), 30000);
    } else if (m.t === 'perf') {
      if (m.load > 0.7 || m.dropped) console.warn(`[crumple ${this.roomId}] heavy: ${(m.load * 100).toFixed(0)} % of a core for ${m.cars} cars, slowest tick ${m.slowest.toFixed(0)} ms, ${m.dropped} ticks dropped`);
    } else if (m.t === 'failed') this.failed(m.msg);
  }

  private failed(msg: string): void {
    console.error(`[crumple ${this.roomId}] race stopped:`, msg);
    void this.worker?.terminate();
    this.worker = null;
    this.broadcast(Cz.Error, { msg: 'The race stopped because of a server problem. You are back in the lobby.' });
    this.toLobby();
  }
}
