/** The connection to a race room, and what it means for the game on screen. */
import { Client, type Room } from '@colyseus/sdk';
import { FastLane } from '../../net/fastlane';
import { defaultServerUrl } from '../../net/serverUrl';
import type { Game } from '../main';
import { buildCircuit, circuitById } from '../race/circuits';
import { structureOf } from '../race/session';
import { RaceDriver } from '../race/driver';
import type { RaceEvent } from '../race/rules';
import { carById } from '../sim/specs';
import { Vehicle, type Controls } from '../sim/vehicle';
import { TICK_DT } from '../sim/world';
import { MAPS } from '../world/maps';
import type { SkyName } from '../render/stage';
import { Cz, CZ_PROTOCOL, CRUMPLE_ROOM, type BeginMsg, type InputMsg, type JoinOptions, type LobbySettings, type LobbyState, type RaceStateMsg } from './protocol';
import { OnlineRace } from './race';

type Me = { name: string; car: string; paint: string };
const NO_SERVER = 'The game server could not be reached. Check your connection, or try again in a minute.';

/** What went wrong, in words a player can use. */
function why(e: unknown): Error {
  const x = e as { code?: number; message?: string };
  const m = String(x?.message ?? '');
  if (x?.code !== undefined && x.code >= 4000 && x.code < 4100) return new Error(m);
  if (/not found|invalid room|no rooms/i.test(m) || x?.code === 522) return new Error('There is no room with that code.');
  if (/locked|full/i.test(m)) return new Error('That room is full.');
  if (/expired/i.test(m)) return new Error('Your seat in that room has expired.');
  return new Error(NO_SERVER);
}
const within = <T>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

export class OnlineGame {
  lobby!: LobbyState;
  key = '';
  race: OnlineRace | null = null;
  rtt = 0;
  private readonly game: Game;
  private readonly room: Room;
  private readonly lane: FastLane;
  private left = false;
  private timer = 0;
  /** Counts races, so that a late load of an old one is thrown away. */
  private round = 0;
  /** The server's number of the race we are in. */
  private raceNo = -1;
  private early: (() => void)[] = [];
  private away = false;
  private bytesIn = 0;
  private bytesOut = 0;
  private rate = { t: 0, down: 0, up: 0 };

  static async create(game: Game, me: Me, settings: Partial<LobbySettings>): Promise<OnlineGame> {
    return OnlineGame.enter(game, (c) => c.create(CRUMPLE_ROOM, { version: CZ_PROTOCOL, ...me, settings } satisfies JoinOptions));
  }
  static async join(game: Game, code: string, me: Me): Promise<OnlineGame> {
    return OnlineGame.enter(game, (c) => c.joinById(code.trim().toUpperCase(), { version: CZ_PROTOCOL, ...me } satisfies JoinOptions));
  }
  private static async enter(game: Game, go: (c: Client) => Promise<Room>): Promise<OnlineGame> {
    let room: Room;
    try {
      room = await within(go(new Client(defaultServerUrl())), 12000);
    } catch (e) {
      throw why(e);
    }
    const o = new OnlineGame(game, room);
    try {
      await within(new Promise<void>((yes) => (o.first = yes)), 8000);
    } catch {
      o.leave();
      throw new Error(NO_SERVER);
    }
    return o;
  }
  private first: (() => void) | null = null;

  private constructor(game: Game, room: Room) {
    this.game = game;
    this.room = room;
    this.key = room.sessionId;
    const lane = (this.lane = new FastLane(room));
    room.onMessage(Cz.Lobby, (l: LobbyState) => this.onLobby(l));
    room.onMessage(Cz.Begin, (b: BeginMsg) => void this.onBegin(b));
    room.onMessage(Cz.State, (s: RaceStateMsg) => this.now(() => this.race!.onState(s)));
    room.onMessage(Cz.Events, (e: RaceEvent[]) => this.now(() => this.race!.onEvents(e)));
    room.onMessage(Cz.Shape, (b: Uint8Array) => {
      this.bytesIn += b.byteLength;
      const own = new Uint8Array(b); // the buffer is reused by the socket
      this.now(() => this.race!.onShape(own));
    });
    room.onMessage(Cz.Error, (m: { msg: string }) => this.game.say(m.msg));
    lane.on(
      Cz.Snap,
      (b: Uint8Array) => {
        this.bytesIn += b.byteLength;
        this.race?.onSnap(new Uint8Array(b));
      },
      { latestOnly: true },
    );
    lane.on(Cz.Ping, (m: { t: number }) => {
      const rtt = performance.now() - m.t;
      this.rtt = this.rtt ? this.rtt * 0.8 + rtt * 0.2 : rtt;
    });
    this.timer = window.setInterval(() => {
      if (!this.away) lane.send(Cz.Ping, { t: performance.now() });
      this.rate = { t: 0, down: this.bytesIn, up: this.bytesOut };
      this.bytesIn = this.bytesOut = 0;
    }, 1000);
    room.onDrop(() => {
      this.away = true;
      this.game.notice('Connection lost. Trying to get back in…');
    });
    room.onReconnect(() => {
      this.away = false;
      this.game.notice('');
      this.game.say('Back in the race');
    });
    room.onLeave(() => {
      if (this.left) return;
      this.stop();
      this.game.notice('');
      this.game.lostRoom('The connection to the room was lost and your place could not be kept.');
    });
  }

  // ------------------------------------------------------------------ lobby
  private onLobby(l: LobbyState): void {
    const was = this.lobby?.phase;
    const host = this.lobby?.players.find((p) => p.host)?.key;
    this.lobby = l;
    this.first?.();
    this.first = null;
    const g = this.game;
    if (g.online !== this) return;
    g.screens.setLobby(l, this.key);
    const now = l.players.find((p) => p.host);
    if (host && now && now.key !== host) g.say(now.key === this.key ? 'You are the host now' : `${now.name} is the host now`);
    if (l.phase === 'lobby' && was && was !== 'lobby') {
      this.round++;
      this.race = null;
      g.toLobby();
    } else if (l.phase === 'results' && l.results && this.race) g.onlineResults(l.results, this.race.myId, now?.key === this.key);
  }
  set(p: object): void {
    this.room.send(Cz.Set, p);
  }
  setRace(p: object): void {
    this.room.send(Cz.Race, p);
  }
  start(): void {
    this.room.send(Cz.Start);
  }
  get isHost(): boolean {
    return !!this.lobby.players.find((p) => p.key === this.key)?.host;
  }
  /** Host only: start the running race over for everyone. */
  restart(): void {
    this.room.send(Cz.Start, { restart: true });
  }
  back(): void {
    this.room.send(Cz.Back);
  }
  recover(): void {
    this.room.send(Cz.Recover);
  }
  giveUp(): void {
    this.room.send(Cz.GiveUp);
  }
  leave(): void {
    if (this.left) return;
    this.stop();
    void this.room.leave(true).catch(() => undefined);
  }
  private stop(): void {
    this.left = true;
    this.round++;
    clearInterval(this.timer);
    this.lane.close();
    this.race = null;
  }

  // ------------------------------------------------------------------ race
  /** News that arrives while the track is still loading waits its turn. */
  private now(f: () => void): void {
    if (this.race) f();
    else this.early.push(f);
  }

  private async onBegin(b: BeginMsg): Promise<void> {
    const g = this.game;
    // Reconnected into the race we are already in: the server only wanted to be sure.
    if (this.race && g.playing && this.raceNo === b.no) {
      this.room.send(Cz.Loaded);
      return;
    }
    if (!b.grid.some((q) => q.id === b.you)) return;
    const round = ++this.round;
    this.raceNo = b.no;
    this.race = null;
    this.early = [];
    try {
      const def = circuitById(b.circuit);
      g.beginOnline();
      const sky = (MAPS.find((m) => m.id === def.map)?.sky ?? 'day') as SkyName;
      if (!(await g.prepare(def.map, b.grid.map((q) => q.car), sky)) || round !== this.round) return;
      const cars = b.grid.map((q) => ({ ...q, v: new Vehicle(carById(q.car), structureOf(carById(q.car))) }));
      const race = new OnlineRace(g.map!, buildCircuit(g.map!, def), b.laps, cars, b.you);
      race.send = (t, a, c) => {
        if (this.away) return;
        this.bytesOut += 24 + c.length * 3;
        this.lane.send(Cz.Input, { t, a, c } satisfies InputMsg);
      };
      const auto = Number(new URLSearchParams(location.search).get('autodrive') ?? 0);
      if (auto) this.autodrive(race, auto);
      g.enterRace(race, cars.map((c) => ({ v: c.v, id: c.id, name: c.name, paint: c.paint })), b.you);
      await g.go();
      if (round !== this.round) return;
      this.race = race;
      for (const f of this.early.splice(0)) f();
      this.room.send(Cz.Loaded);
      if (b.restart) g.say('The host restarted the race');
    } catch (e) {
      console.error(e);
      if (round === this.round) g.lostRoom(e instanceof Error ? e.message : String(e));
    }
  }

  /** Scripted driver, for tests: works through the same inputs as a person. */
  private autodrive(race: OnlineRace, skill: number): void {
    const d = new RaceDriver(race.me, race.circuit, skill, race.myId);
    race.me.autoReverse = true;
    let repairs = 0;
    race.driver = (c) => {
      const g = race.me.gear;
      const n = race.state(race.myId)!.recoveries;
      if (n !== repairs) d.reset();
      repairs = n;
      d.update(TICK_DT, race.state(race.myId)!, race.physics.vehicles, race.phase === 'green' && race.held(race.myId) <= 0);
      // Only pedals and wheel reach the server, so the gear lever is left to the automatic box.
      race.me.gear = g;
      if (g === -1 && d.mood !== 'reverse') Object.assign(race.me.ctl, { throttle: 0.8, brake: 0 });
      if (d.wantsRecovery) {
        d.reset();
        this.recover();
      }
      Object.assign(c, { throttle: race.me.ctl.throttle, brake: race.me.ctl.brake, handbrake: race.me.ctl.handbrake, steer: race.me.handFor() });
    };
  }

  step(dt: number, input: Controls): void {
    const r = this.race;
    if (!r) return;
    r.lights = this.game.lightsOn(r.myId);
    r.step(dt, input);
    for (const id of r.gone.splice(0)) this.game.dropCar(id);
    for (const [id, p] of r.puppets) this.game.setLights(id, p.lights);
  }

  debugLine(): string {
    const s = this.race?.stats;
    return `ping ${this.rtt.toFixed(0)} ms${this.lane.open ? ' (fast lane)' : ''}   down ${(this.rate.down / 1000).toFixed(1)} kB/s   up ${(this.rate.up / 1000).toFixed(1)} kB/s${s ? `   own car off by ${(s.err * 100).toFixed(1)} cm, ${s.reruns} corrections, ${s.jumps} jumps` : ''}`;
  }
}
