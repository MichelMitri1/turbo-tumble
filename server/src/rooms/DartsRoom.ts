import { Room, ServerError, type Client } from '@colyseus/core';
import { Match, type MatchConfig } from '../../../client/src/darts/sim/rules';
import { scoreAt } from '../../../client/src/darts/sim/board';
import { BOT_LEVELS, botTarget, botThrow, type BotLevel } from '../../../client/src/darts/sim/bot';
import { aimVelocity, fly, releasePoint } from '../../../client/src/darts/sim/flight';
import { DART_SETS } from '../../../client/src/darts/sim/sets';
import { DT_MAX, DT_VERSION, DtMsg, type DtBegin, type DtConfig, type DtDart, type DtJoin, type DtLobby, type DtSeat, type DtThrow } from '../../../client/src/darts/net/protocol';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

interface Member {
  id: string;
  name: string;
  dart: string;
  connected: boolean;
}

const clean = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 16) || 'Player';
const VENUES = new Set(['stage', 'pub', 'garage']);
const BOT_NAMES = ['Steady Eddie', 'The Hammer', 'Jackpot', 'The Viking', 'Bully Boy', 'Snakebite', 'The Power', 'Cool Hand'];
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

/**
 * Darts online: the server keeps the match. A player's dart arrives as where it landed (their own
 * throw, their own aim); the server scores it from that spot (so nobody can claim a treble they
 * missed), and relays it with its flight for everyone to watch. Empty seats are bots, thrown here.
 */
export class DartsRoom extends Room {
  override maxClients = DT_MAX;
  private members = new Map<string, Member>();
  private hostId = '';
  private config: DtConfig = { mode: 'x01', start: 501, doubleIn: false, legs: 3, sets: 1, venue: 'stage', bots: 0, level: 'county' };
  private phase: DtLobby['phase'] = 'lobby';
  private match: Match | null = null;
  private seats: DtSeat[] = [];
  private begin: DtBegin | null = null;
  private n = 0;
  private botTimer: { clear(): void } | null = null;
  private rngState = 1;

  override onCreate(options: DtJoin): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(options?.visibility !== 'public');
    void this.setMetadata({ code: this.roomId, game: 'darts' });
    this.onMessage(DtMsg.Config, (client, c: Partial<DtConfig> | undefined) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby' || !c || typeof c !== 'object') return;
      if (c.mode === 'x01' || c.mode === 'cricket' || c.mode === 'clock') this.config.mode = c.mode;
      if (c.start === 301 || c.start === 501 || c.start === 701) this.config.start = c.start;
      if (typeof c.doubleIn === 'boolean') this.config.doubleIn = c.doubleIn;
      if (typeof c.legs === 'number') this.config.legs = Math.round(num(c.legs, 1, 11));
      if (typeof c.sets === 'number') this.config.sets = Math.round(num(c.sets, 1, 7));
      if (typeof c.venue === 'string' && VENUES.has(c.venue)) this.config.venue = c.venue as DtConfig['venue'];
      if (typeof c.bots === 'number') this.config.bots = Math.round(num(c.bots, 0, 3));
      if (typeof c.level === 'string' && c.level in BOT_LEVELS) this.config.level = c.level as BotLevel;
      this.sendLobby();
    });
    this.onMessage(DtMsg.Start, (client) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby') return;
      if (this.members.size + this.config.bots < 2) return client.send(DtMsg.Error, { msg: 'Darts needs two players — add a bot or wait for a friend.' });
      this.startMatch();
    });
    this.onMessage(DtMsg.Throw, (client, t: Partial<DtThrow> | undefined) => {
      const m = this.match;
      if (!m || !t || m.winner >= 0) return;
      const seat = this.seats[m.current];
      if (!seat || seat.id !== client.sessionId) return;
      const x = num(t.x, -0.6, 0.6);
      const y = num(t.y, -0.6, 0.6);
      const f = t.flight;
      if (!f || !Array.isArray(f.p0) || !Array.isArray(f.v)) return;
      const flight = { p0: f.p0.map((v) => num(v, -5, 5)) as [number, number, number], v: f.v.map((v) => num(v, -20, 20)) as [number, number, number], t: num(f.t, 0.05, 2) };
      // A bounce-out only where a wire is.
      const hit = scoreAt(x, y);
      this.play(m.current, x, y, !!t.bounced && hit.wireDist < 0.0012, flight);
    });
    this.onMessage(DtMsg.Hello, (client) => {
      client.send(DtMsg.Lobby, this.lobby());
      if (this.begin && this.phase === 'playing') client.send(DtMsg.Begin, this.begin);
    });
  }

  override onJoin(client: Client, o: DtJoin): void {
    if (o?.version !== DT_VERSION) throw new ServerError(4000, 'Game version mismatch — refresh the page.');
    if (this.phase !== 'lobby') throw new ServerError(4001, 'That match already started.');
    const dart = DART_SETS.some((d) => d.id === o?.dart) ? o.dart : DART_SETS[0]!.id;
    this.members.set(client.sessionId, { id: client.sessionId, name: clean(o?.name), dart, connected: true });
    if (!this.hostId) this.hostId = client.sessionId;
    this.sendLobby();
  }

  override async onDrop(client: Client): Promise<void> {
    const m = this.members.get(client.sessionId);
    if (m) m.connected = false;
    this.sendLobby();
    await this.allowReconnection(client, 30);
  }

  override onReconnect(client: Client): void {
    const m = this.members.get(client.sessionId);
    if (m) m.connected = true;
    this.sendLobby();
    if (this.begin && this.phase === 'playing') client.send(DtMsg.Begin, this.begin);
  }

  override onLeave(client: Client): void {
    this.members.delete(client.sessionId);
    // A player who leaves mid-match: a bot takes their seat.
    const seat = this.seats.find((s) => s.id === client.sessionId);
    if (seat && this.match) {
      seat.bot = true;
      seat.level = this.config.level;
      this.scheduleBot();
    }
    if (this.hostId === client.sessionId) this.hostId = this.members.keys().next().value ?? '';
    this.sendLobby();
  }

  override onDispose(): void {
    this.botTimer?.clear();
    releaseRoomCode(this.roomId);
  }

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private startMatch(): void {
    this.rngState = (Math.random() * 2 ** 31) | 0;
    const seats: DtSeat[] = [...this.members.values()].map((m) => ({ id: m.id, name: m.name, bot: false, dart: m.dart }));
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < this.config.bots && seats.length < DT_MAX; i++) seats.push({ id: `bot${i}`, name: names[i]!, bot: true, level: this.config.level, dart: DART_SETS[(i + 1) % DART_SETS.length]!.id });
    const cfg: MatchConfig = { mode: this.config.mode, start: this.config.start, doubleIn: this.config.doubleIn, legs: this.config.legs, sets: this.config.sets };
    this.match = new Match(cfg, seats.map((s) => s.name));
    this.seats = seats;
    this.n = 0;
    this.begin = { config: { ...this.config }, seats, lan: LAN_MODE };
    this.phase = 'playing';
    void this.lock();
    this.sendLobby();
    this.broadcast(DtMsg.Begin, this.begin);
    this.scheduleBot(2500);
  }

  private play(seat: number, x: number, y: number, bounced: boolean, flight: DtDart['flight']): void {
    const m = this.match!;
    const before = m.visit.length;
    const ev = m.dart(x, y, scoreAt(x, y), bounced);
    const d: DtDart = { seat, n: this.n++, x, y, bounced, flight };
    this.broadcast(DtMsg.Dart, d);
    if (m.winner >= 0) {
      this.phase = 'over';
      this.sendLobby();
      this.clock.setTimeout(() => {
        this.phase = 'lobby';
        this.match = null;
        this.begin = null;
        void this.unlock();
        this.sendLobby();
      }, 25000);
      return;
    }
    // The visit ended (a new thrower): give the board a moment before the next one.
    const visitOver = ev.some((e) => e.k === 'visit') || m.visit.length < before + 1;
    this.scheduleBot(visitOver ? 2600 : 1200);
  }

  /** If it's a bot's turn, throw for it after a natural pause. */
  private scheduleBot(delay = 1200): void {
    this.botTimer?.clear();
    const m = this.match;
    if (!m || m.winner >= 0) return;
    const seat = this.seats[m.current];
    if (!seat?.bot) return;
    this.botTimer = this.clock.setTimeout(() => {
      const mm = this.match;
      if (!mm || mm.winner >= 0 || !this.seats[mm.current]?.bot) return;
      const s = this.seats[mm.current]!;
      const t = botTarget(mm);
      const d = botThrow(t, s.level ?? 'county', () => this.rand());
      const p0 = releasePoint();
      const l = fly(p0, aimVelocity(p0, [d.x, d.y]));
      this.play(mm.current, d.x, d.y, d.bounced, { p0, v: l.v, t: l.t });
    }, delay);
  }

  private lobby(): DtLobby {
    return { code: this.roomId, phase: this.phase, hostId: this.hostId, config: this.config, players: [...this.members.values()], lan: LAN_MODE };
  }

  private sendLobby(): void {
    this.broadcast(DtMsg.Lobby, this.lobby());
  }
}
