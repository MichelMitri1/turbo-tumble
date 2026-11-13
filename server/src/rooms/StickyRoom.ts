import { Room, ServerError, type Client } from '@colyseus/core';
import { Match, type MatchConfig } from '../../../client/src/sticky/sim/rules';
import { resolveThrow } from '../../../client/src/sticky/sim/physics';
import { BOT_LEVELS, botAim, botThrow, type BotLevel } from '../../../client/src/sticky/sim/bot';
import { COLORS, COLOR_BY_ID, SURFACE_BY_ID, type SurfaceId } from '../../../client/src/sticky/sim/world';
import { SJ_MAX, SJ_VERSION, SjMsg, type SjBegin, type SjConfig, type SjJoin, type SjLobby, type SjSeat, type SjThrow, type SjToss } from '../../../client/src/sticky/net/protocol';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

interface Member {
  id: string;
  name: string;
  color: string;
  connected: boolean;
}

const clean = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 16) || 'Player';
const BOT_NAMES = ['Suzy Sucker', 'Big Plonk', 'Captain Cup', 'Jackie', 'Thwop Thompson', 'Lob Lobster', 'The Kisser', 'Stickman'];
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
const v3 = (a: unknown, lo: number, hi: number): [number, number, number] | null =>
  Array.isArray(a) && a.length === 3 ? [num(a[0], lo, hi), num(a[1], lo, hi), num(a[2], lo, hi)] : null;

/**
 * Sticky Jack online: the server keeps the match and resolves every toss — a player sends how they
 * threw (release point, velocity, the dart's tilt); the server works out what it hit and whether
 * it sealed (its dice), applies it, and sends the outcome to everyone to play out. Empty seats are
 * bots, tossed here.
 */
export class StickyRoom extends Room {
  override maxClients = SJ_MAX;
  private members = new Map<string, Member>();
  private hostId = '';
  private config: SjConfig = { mode: 'classic', goal: 13, surface: 'kitchen', bots: 0, level: 'regular' };
  private phase: SjLobby['phase'] = 'lobby';
  private match: Match | null = null;
  private seats: SjSeat[] = [];
  private begin: SjBegin | null = null;
  private n = 0;
  private botTimer: { clear(): void } | null = null;
  /** No toss is accepted until the last one has played out on everyone's screen. */
  private readyAt = 0;
  private rngState = 1;

  override onCreate(options: SjJoin): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(options?.visibility !== 'public');
    void this.setMetadata({ code: this.roomId, game: 'sticky-jack' });
    this.onMessage(SjMsg.Config, (client, c: Partial<SjConfig> | undefined) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby' || !c || typeof c !== 'object') return;
      if (c.mode === 'classic' || c.mode === 'target' || c.mode === 'tictac') {
        this.config.mode = c.mode;
        this.config.goal = c.mode === 'classic' ? 13 : c.mode === 'tictac' ? 3 : 21;
      }
      if (typeof c.goal === 'number') this.config.goal = this.config.mode === 'classic' ? ([7, 13, 21].includes(c.goal) ? c.goal : 13) : this.config.mode === 'tictac' ? Math.round(num(c.goal, 1, 5)) : 21;
      if (typeof c.surface === 'string' && c.surface in SURFACE_BY_ID) this.config.surface = c.surface as SurfaceId;
      if (typeof c.bots === 'number') this.config.bots = Math.round(num(c.bots, 0, 3));
      if (typeof c.level === 'string' && c.level in BOT_LEVELS) this.config.level = c.level as BotLevel;
      this.sendLobby();
    });
    this.onMessage(SjMsg.Start, (client) => {
      if (client.sessionId !== this.hostId || this.phase !== 'lobby') return;
      if (this.members.size + this.config.bots < 2) return client.send(SjMsg.Error, { msg: 'Sticky Jack needs two players — add a bot or wait for a friend.' });
      this.startMatch();
    });
    this.onMessage(SjMsg.Throw, (client, t: Partial<SjThrow> | undefined) => {
      const m = this.match;
      if (!m || !t || m.winner >= 0) return;
      const seat = this.seats[m.current];
      if (!seat || seat.id !== client.sessionId || seat.bot) return;
      if (this.clock.currentTime < this.readyAt - 400) return;
      const p0 = v3(t.p0, -1, 3);
      const v = v3(t.v, -15, 15);
      if (!p0 || !v || !Array.isArray(t.wobble)) return;
      // Released from the toss line, not from on top of the jack.
      if (p0[1] > 0.6 || p0[2] < 0.3) return;
      const wobble: [number, number] = [num(t.wobble[0], -0.6, 0.6), num(t.wobble[1], -0.6, 0.6)];
      this.toss(m.current, { p0, v }, wobble);
    });
    this.onMessage(SjMsg.Hello, (client) => {
      client.send(SjMsg.Lobby, this.lobby());
      if (this.begin && this.phase === 'playing') client.send(SjMsg.Begin, this.begin);
    });
  }

  override onJoin(client: Client, o: SjJoin): void {
    if (o?.version !== SJ_VERSION) throw new ServerError(4000, 'Game version mismatch — refresh the page.');
    if (this.phase !== 'lobby') throw new ServerError(4001, 'That match already started.');
    // Everyone gets their own colour.
    const taken = new Set([...this.members.values()].map((m) => m.color));
    const want = typeof o?.color === 'string' && COLOR_BY_ID[o.color] && !taken.has(o.color) ? o.color : COLORS.find((c) => !taken.has(c.id))!.id;
    this.members.set(client.sessionId, { id: client.sessionId, name: clean(o?.name), color: want, connected: true });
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
    if (this.begin && this.phase === 'playing') client.send(SjMsg.Begin, this.begin);
  }

  override onLeave(client: Client): void {
    this.members.delete(client.sessionId);
    // Left mid-match: a bot takes the seat.
    const seat = this.seats.find((s) => s.id === client.sessionId);
    if (seat && this.match) {
      seat.bot = true;
      seat.level = this.config.level;
      this.scheduleBot(1500);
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
    const seats: SjSeat[] = [...this.members.values()].map((m) => ({ id: m.id, name: m.name, bot: false, color: m.color }));
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < this.config.bots && seats.length < SJ_MAX; i++) {
      const used = new Set(seats.map((s) => s.color));
      seats.push({ id: `bot${i}`, name: names[i]!, bot: true, level: this.config.level, color: COLORS.find((c) => !used.has(c.id))!.id });
    }
    const cfg: MatchConfig = { mode: this.config.mode, goal: this.config.goal, darts: 3 };
    this.match = new Match(cfg, seats.map((s) => s.name), SURFACE_BY_ID[this.config.surface]);
    this.seats = seats;
    this.n = 0;
    this.readyAt = 0;
    this.begin = { config: { ...this.config }, seats, lan: LAN_MODE };
    this.phase = 'playing';
    void this.lock();
    this.sendLobby();
    this.broadcast(SjMsg.Begin, this.begin);
    this.scheduleBot(3000);
  }

  private toss(seat: number, launch: { p0: [number, number, number]; v: [number, number, number] }, wobble: [number, number]): void {
    const m = this.match!;
    const round = m.round;
    const outcome = resolveThrow(m.pieces, m.surface, launch, wobble, () => this.rand());
    const ev = m.apply(outcome);
    const t: SjToss = { seat, n: this.n++, outcome };
    this.broadcast(SjMsg.Toss, t);
    // How long it takes to play out: the flight, the settle (or a peel), a round's measuring.
    let wait = outcome.tHit * 1000 + 900 + (outcome.peel ? outcome.peel * 1000 : 0);
    if (m.round !== round || ev.some((e) => e.k === 'visit' || e.k === 'game')) wait += 3600;
    this.readyAt = this.clock.currentTime + wait;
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
    this.scheduleBot(wait + 900);
  }

  /** If it's a bot's turn, toss for it after a natural pause. */
  private scheduleBot(delay = 1500): void {
    this.botTimer?.clear();
    const m = this.match;
    if (!m || m.winner >= 0) return;
    if (!this.seats[m.current]?.bot) return;
    this.botTimer = this.clock.setTimeout(() => {
      const mm = this.match;
      if (!mm || mm.winner >= 0 || !this.seats[mm.current]?.bot) return;
      const s = this.seats[mm.current]!;
      const level = s.level ?? 'regular';
      const aim = botAim(mm, level, () => this.rand());
      const t = botThrow(mm, aim, level, () => this.rand());
      this.toss(mm.current, t.launch, t.wobble);
    }, delay);
  }

  private lobby(): SjLobby {
    return { code: this.roomId, phase: this.phase, hostId: this.hostId, config: this.config, players: [...this.members.values()], lan: LAN_MODE };
  }

  private sendLobby(): void {
    this.broadcast(SjMsg.Lobby, this.lobby());
  }
}
