import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, COUNT_IN, RK_MAX_BOTS, RK_MAX_PLAYERS, RK_MIN_PLAYERS, RK_VERSION, RkMsg,
  type RkConfig, type RkJoin, type RkLive, type RkPhase, type RkPick, type RkPlayer, type RkResult, type RkState,
} from '../../../client/src/racket/protocol';
import { PARTS, Perf, SONGS, botPlay, chartFor, songById, type ChartNote, type Judge, type Lanes, type PartId } from '../../../client/src/racket/music';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const shuffle = <T>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j]!, b[i]!];
  }
  return b;
};

const T = { parts: 40_000, tune: 14_000, lead: 1_800, tail: 600, playbackExtra: 7_000 };

interface Seat extends RkPlayer {
  session: string;
  skill: number;
  perf?: Perf;
  chart?: ChartNote[];
  judged?: Array<{ j: Judge; o: number } | undefined>;
  /** Bots: their whole song, decided at the start. */
  plan?: { j: Judge[]; o: number[] };
  planAt?: number;
  fresh?: Array<[number, Judge]>;
}

/**
 * Racket: the server runs the show. The VIP (or the screen) picks songs; everyone picks a part,
 * syncs and plays. Phones report each note's judgement as they go; the server keeps the official
 * score, simulates the bots, and builds the playback when the song ends.
 */
export class RacketRoom extends Room {
  override maxClients = RK_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config: RkConfig = { bots: 0, unlockAll: false };
  private phase: RkPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private live: { clear(): void } | null = null;
  private nextKey = 1;
  private songsPlayed = 0;
  private song: string | undefined;
  private startAt = 0;
  private results: RkResult[] | undefined;

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'racket' });

    this.onMessage(RkMsg.Hello, (client) => client.send(RkMsg.State, this.snapshot()));
    this.onMessage(RkMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(RkMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(RkMsg.Config, (client, c: Partial<RkConfig> | undefined) => {
      if (!this.canHost(client) || !c || (this.phase !== 'lobby' && this.phase !== 'setlist')) return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(RK_MAX_BOTS, RK_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (typeof c.unlockAll === 'boolean') this.config.unlockAll = c.unlockAll;
      this.push();
    });
    this.onMessage(RkMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < RK_MIN_PLAYERS) return client.send(RkMsg.Error, { msg: 'Somebody has to join first!' });
      for (const s of this.seats) s.score = 0;
      this.songsPlayed = 0;
      this.setPhase('setlist', 0);
    });
    this.onMessage(RkMsg.Song, (client, m: { id?: unknown } | undefined) => {
      if (!this.canHost(client) || this.phase !== 'setlist' || typeof m?.id !== 'string') return;
      const def = SONGS.find((s) => s.id === m.id);
      if (!def) return;
      if ((def.unlockAfter ?? 0) > this.songsPlayed && !this.config.unlockAll) return client.send(RkMsg.Error, { msg: 'That one’s still locked. Play more songs to unlock it.' });
      this.beginParts(def.id);
    });
    this.onMessage(RkMsg.Pick, (client, m: Partial<RkPick> | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || seat.sitting || this.phase !== 'parts' || !m) return;
      const part = PARTS.find((p) => p.id === m.part);
      if (!part || typeof m.inst !== 'string' || !part.insts.includes(m.inst) || ![3, 4, 5].includes(m.lanes as number)) return;
      seat.pick = { part: part.id, inst: m.inst, lanes: m.lanes as Lanes };
      // A bot on the part a person wants moves over to one nobody has.
      if (!seat.bot) for (const b of this.seats.filter((s) => s.bot && s.pick?.part === part.id)) {
        const used = new Set(this.performers().map((s) => s.pick?.part));
        const free = PARTS.find((p) => !used.has(p.id));
        if (free) b.pick = { part: free.id, inst: free.insts[Math.floor(Math.random() * free.insts.length)]!, lanes: b.pick!.lanes };
      }
      this.push();
    });
    this.onMessage(RkMsg.Ready, (client) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || seat.sitting || this.phase !== 'parts' || !seat.pick) return;
      seat.ready = true;
      this.push();
      if (this.performers().every((s) => s.ready || !s.connected)) this.beginTune();
    });
    this.onMessage(RkMsg.Synced, (client) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || seat.sitting || this.phase !== 'tune') return;
      seat.synced = true;
      this.push();
      if (this.performers().every((s) => s.synced || !s.connected)) this.beginPlay();
    });
    this.onMessage(RkMsg.Hits, (client, m: { k?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || this.phase !== 'play' || !seat.perf || !seat.chart || !Array.isArray(m?.k)) return;
      for (const h of m.k.slice(0, 200)) {
        if (!Array.isArray(h)) continue;
        const [i, j, o, kept] = h as number[];
        if (!Number.isInteger(i) || i! < 0 || i! >= seat.chart.length || seat.judged![i!] || ![0, 1, 2, 3].includes(j!)) continue;
        this.judge(seat, i!, j as Judge, Math.max(-300, Math.min(300, Math.round(Number(o) || 0))), Math.max(0, Math.min(100, Number(kept) || 0)) / 100);
      }
    });
    this.onMessage(RkMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (this.phase === 'parts' || this.phase === 'tune' || this.phase === 'playback') this.advance();
    });
    this.onMessage(RkMsg.End, (client) => {
      if (!this.canHost(client) || (this.phase !== 'setlist' && this.phase !== 'playback')) return;
      this.setPhase('podium', 0);
    });
    this.onMessage(RkMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.seats = this.seats.filter((s) => s.bot || s.connected);
      for (const s of this.seats) { s.score = 0; s.sitting = false; s.pick = undefined; }
      this.syncBots();
      this.songsPlayed = 0;
      this.results = undefined;
      this.song = undefined;
      this.setPhase('lobby', 0);
    });
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: RkJoin): void {
    if (o?.version !== RK_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
    if (o.role === 'screen') {
      this.screens.add(client.sessionId);
      this.push();
      return;
    }
    const name = cleanName(o.name);
    const away = this.seats.find((s) => !s.bot && !s.connected && s.name.toLowerCase() === name.toLowerCase());
    if (away) {
      away.session = client.sessionId;
      away.connected = true;
      if (!this.seats.some((s) => s.vip && s.connected)) this.pickVip();
      this.push();
      return;
    }
    if (this.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new ServerError(4001, `Someone here is already called ${name}. Pick another name.`);
    if (this.humans().length >= RK_MAX_PLAYERS) throw new ServerError(4003, 'The band is full (8 players).');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof o.avatar === 'number' && o.avatar >= 0 && o.avatar < 8 && !taken.has(o.avatar) ? Math.floor(o.avatar) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    // Mid-song arrivals wait in the wings until the next song.
    const midSong = this.phase !== 'lobby' && this.phase !== 'setlist' && this.phase !== 'podium';
    this.seats.push({ id: `p${this.nextKey++}`, session: client.sessionId, name, avatar, score: 0, connected: true, bot: false, vip: false, sitting: midSong, ready: false, synced: false, skill: 1 });
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    if (this.seats.length > RK_MAX_PLAYERS) this.config.bots = Math.max(0, this.config.bots - 1);
    if (!midSong) this.syncBots();
    this.push();
  }

  override onLeave(client: Client): void {
    if (this.screens.delete(client.sessionId)) return this.push();
    const seat = this.bySession(client.sessionId);
    if (!seat) return;
    seat.session = '';
    seat.connected = false;
    if (this.phase === 'lobby' || this.phase === 'setlist') {
      this.seats = this.seats.filter((s) => s !== seat);
      this.syncBots();
    }
    if (seat.vip) { seat.vip = false; this.pickVip(); }
    this.push();
    if (this.phase === 'parts' && this.performers().every((s) => s.ready || !s.connected)) this.beginTune();
    if (this.phase === 'tune' && this.performers().every((s) => s.synced || !s.connected)) this.beginPlay();
  }

  override onDispose(): void {
    this.timer?.clear();
    this.live?.clear();
    releaseRoomCode(this.roomId);
  }

  private pickVip(): void {
    for (const s of this.seats) s.vip = false;
    const next = this.seats.find((s) => !s.bot && s.connected);
    if (next) next.vip = true;
  }

  private canHost(client: Client): boolean {
    return this.screens.has(client.sessionId) || !!this.bySession(client.sessionId)?.vip;
  }

  private bySession(id: string): Seat | undefined {
    return id ? this.seats.find((s) => s.session === id) : undefined;
  }

  private humans(): Seat[] {
    return this.seats.filter((s) => !s.bot);
  }

  /** Who's playing this song. */
  private performers(): Seat[] {
    return this.seats.filter((s) => !s.sitting);
  }

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, RK_MAX_PLAYERS - this.humans().length));
    this.config.bots = want;
    let bots = this.seats.filter((s) => s.bot);
    while (bots.length > want) {
      const b = bots.pop()!;
      this.seats = this.seats.filter((s) => s !== b);
    }
    const names = shuffle(BOT_NAMES.filter((n) => !this.seats.some((s) => s.name === n)));
    while (bots.length < want) {
      const taken = new Set(this.seats.map((s) => s.avatar));
      const avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
      this.seats.push({ id: `p${this.nextKey++}`, session: '', name: names.pop() ?? `Bot ${bots.length + 1}`, avatar, score: 0, connected: true, bot: true, vip: false, sitting: false, ready: true, synced: true, skill: 0.6 + Math.random() * 0.35 });
      bots = this.seats.filter((s) => s.bot);
    }
  }

  // ------------------------------------------------------------------ the show

  private setPhase(p: RkPhase, ms: number): void {
    this.phase = p;
    this.timer?.clear();
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private advance(): void {
    switch (this.phase) {
      case 'parts': return this.beginTune();
      case 'tune': return this.beginPlay();
      case 'play': return this.finishSong();
      case 'playback': this.results = undefined; this.song = undefined; return this.setPhase('setlist', 0);
    }
  }

  private beginParts(id: string): void {
    this.song = id;
    this.results = undefined;
    // Everyone who's here plays; latecomers are welcome now.
    for (const s of this.seats) {
      s.sitting = !s.connected;
      s.ready = s.bot;
      s.synced = s.bot;
      s.perf = undefined;
      if (!s.bot) s.pick = s.pick ? { ...s.pick } : undefined;
    }
    // Bots take parts nobody has, at a difficulty that suits them.
    const used = new Set(this.seats.filter((s) => !s.bot && s.pick).map((s) => s.pick!.part));
    for (const b of this.seats.filter((s) => s.bot)) {
      const free = shuffle(PARTS.filter((p) => !used.has(p.id)));
      const part = free[0] ?? PARTS[Math.floor(Math.random() * PARTS.length)]!;
      used.add(part.id);
      b.pick = { part: part.id, inst: part.insts[Math.floor(Math.random() * part.insts.length)]!, lanes: b.skill > 0.85 ? 5 : b.skill > 0.72 ? 4 : 3 };
    }
    this.setPhase('parts', T.parts);
  }

  private beginTune(): void {
    if (this.phase !== 'parts') return;
    // Anyone who never chose gets a free part on easy.
    const used = new Set(this.performers().filter((s) => s.pick).map((s) => s.pick!.part));
    for (const s of this.performers()) {
      if (!s.pick) {
        const part = PARTS.find((p) => !used.has(p.id)) ?? PARTS[0]!;
        used.add(part.id);
        s.pick = { part: part.id, inst: part.insts[0]!, lanes: 3 };
      }
      s.ready = true;
    }
    this.setPhase('tune', T.tune);
  }

  private beginPlay(): void {
    if (this.phase !== 'tune') return;
    const song = songById(this.song!)!;
    for (const s of this.performers()) {
      s.chart = chartFor(song.id, s.pick!.part, s.pick!.lanes);
      s.perf = new Perf(s.pick!.lanes, s.chart.length);
      s.judged = new Array(s.chart.length);
      s.fresh = [];
      if (s.bot) {
        s.plan = botPlay(s.chart, s.skill, this.seedOf(s));
        s.planAt = 0;
      }
    }
    this.startAt = Date.now() + T.lead + COUNT_IN * song.spb * 1000;
    this.setPhase('play', this.startAt - Date.now() + song.length * 1000 + T.tail);
    this.live?.clear();
    this.live = this.clock.setInterval(() => this.tickLive(), 250);
  }

  private seedOf(s: Seat): number {
    let h = this.songsPlayed * 7919 + this.roomId.charCodeAt(0) * 31;
    for (const c of s.id) h = (h * 33 + c.charCodeAt(0)) >>> 0;
    return h;
  }

  private judge(seat: Seat, i: number, j: Judge, o: number, kept: number): void {
    if (seat.perf!.out) return;
    seat.judged![i] = { j, o };
    seat.perf!.apply(j, kept, seat.chart![i]!.h ? seat.chart![i]!.d : 0);
    seat.fresh!.push([i, j]);
  }

  /** Bots "play" in real time from their plan; everyone's numbers go out to the screens. */
  private tickLive(): void {
    if (this.phase !== 'play') return;
    const t = (Date.now() - this.startAt) / 1000;
    for (const b of this.performers().filter((s) => s.bot && s.plan)) {
      while (b.planAt! < b.chart!.length && b.chart![b.planAt!]!.t <= t) {
        const i = b.planAt!++;
        this.judge(b, i, b.plan!.j[i]!, b.plan!.o[i]!, 1);
      }
    }
    // A phone that went quiet (dropped, or asleep in a pocket): notes long gone by count as misses.
    for (const s of this.performers().filter((x) => !x.bot && x.perf)) {
      const grace = s.connected ? 2 : 0.5;
      for (const n of s.chart!) {
        if (n.t >= t - grace) break;
        if (!s.judged![n.i]) this.judge(s, n.i, 0, 0, 0);
      }
    }
    const live: RkLive = { p: {}, j: {} };
    for (const s of this.performers()) {
      if (!s.perf) continue;
      live.p[s.id] = [s.perf.score, s.perf.combo, Math.round(s.perf.health), s.perf.out ? 1 : 0, s.perf.judged];
      if (s.fresh!.length) { live.j[s.id] = s.fresh!; s.fresh = []; }
    }
    this.broadcast(RkMsg.Live, live);
  }

  private finishSong(): void {
    this.live?.clear();
    const results: RkResult[] = [];
    for (const s of this.performers()) {
      if (!s.perf || !s.chart) continue;
      if (s.bot) while (s.planAt! < s.chart.length) { const i = s.planAt!++; this.judge(s, i, s.plan!.j[i]!, s.plan!.o[i]!, 1); }
      for (const n of s.chart) if (!s.judged![n.i] && !s.perf.out) this.judge(s, n.i, 0, 0, 0);
      results.push({
        id: s.id,
        pick: s.pick!,
        score: s.perf.score,
        accuracy: Math.round(s.perf.accuracy * 1000) / 1000,
        best: s.perf.best,
        out: s.perf.out,
        j: s.chart.map((n) => (s.judged![n.i] ? String(s.judged![n.i]!.j) : '-')).join(''),
        o: s.chart.map((n) => s.judged![n.i]?.o ?? 0),
        awards: [],
      });
      s.score += s.perf.score;
    }
    const by = (f: (r: RkResult) => number) => [...results].sort((a, b) => f(b) - f(a))[0];
    if (results.length) {
      by((r) => r.score)!.awards.push('Headliner');
      if (results.length > 1) {
        by((r) => r.accuracy)!.awards.push('Metronome');
        by((r) => r.best)!.awards.push('On a Roll');
      }
      for (const r of results) if (r.out) r.awards.push('Got the Hook');
    }
    this.results = results;
    this.songsPlayed++;
    const song = songById(this.song!)!;
    this.setPhase('playback', song.length * 1000 + T.playbackExtra);
  }

  // ------------------------------------------------------------------ state

  private snapshot(): RkState {
    const bots: Record<string, { skill: number; seed: number }> = {};
    if (this.phase === 'play') for (const s of this.performers()) if (s.bot) bots[s.id] = { skill: s.skill, seed: this.seedOf(s) };
    return {
      code: this.roomId,
      phase: this.phase,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, skill: _k, perf: _p, chart: _c, judged: _j, plan: _pl, planAt: _pa, fresh: _f, ...p }) => p),
      config: this.config,
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      songsPlayed: this.songsPlayed,
      ...(this.song ? { song: this.song } : {}),
      ...(this.phase === 'play' ? { startAt: this.startAt, bots } : {}),
      ...(this.results ? { results: this.results } : {}),
    };
  }

  private push(): void {
    this.broadcast(RkMsg.State, this.snapshot());
  }
}

export type { PartId };
