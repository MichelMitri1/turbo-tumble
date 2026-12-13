import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, SG_MAX_BOTS, SG_MAX_PLAYERS, SG_SNAP_HZ, SG_VERSION, SgMsg,
  type SgAward, type SgJoin, type SgPhase, type SgPlayer, type SgState, type SgStats,
} from '../../../client/src/sling/protocol';
import { GAUNTLETS, LIVES, PRIZES, SERIES, TUTORIAL_TIPS, unlocksFor, type AlienKind, type GauntletId } from '../../../client/src/sling/game';
import { SlingSim, aimFrom } from '../sling/sim';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const T = { gauntlet: 5_000, intro: 4_500, tutorialIntro: 7_500, clear: 6_000, fail: 5_500, gauntletEnd: 6_500, over: 6_000 };
const freshStats = (): SgStats => ({ flings: 0, kills: 0, dmg: 0, revives: 0, kos: 0, hits: 0, powers: 0 });

interface Seat extends SgPlayer {
  session: string;
  skill: number;
  aimUntil?: number;
  aim?: { a: number; p: number };
  thinkAt?: number;
  wasKo?: boolean;
}

/**
 * Slingularity: the server runs the dome's physics and streams it at 20 Hz. Phones send aims and
 * flings; everybody draws the same world.
 */
export class SlingRoom extends Room {
  override maxClients = SG_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config = { bots: 0, all: false };
  private phase: SgPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private loop: { clear(): void } | null = null;
  private nextKey = 1;
  private bank = 0;
  private series: GauntletId[] | null = null;
  private gi = 0;
  private level = 0;
  private lives = LIVES;
  private sim: SlingSim | null = null;
  private aims: Record<string, [number, number]> = {};
  private dirty = false;
  private lastPush = 0;
  private seen = new Set<AlienKind>();
  private newAliens: AlienKind[] = [];
  private levelEnd: SgState['levelEnd'];
  private results: SgState['results'];
  private seed = Math.floor(Math.random() * 1e9);

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'slingularity' });

    this.onMessage(SgMsg.Hello, (client) => {
      client.send(SgMsg.State, this.snapshot());
      if (this.sim) client.send(SgMsg.Bodies, { reset: true, add: this.sim.allDefs() });
    });
    this.onMessage('sg:ping', (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send('sg:pong', { c: m.c, s: Date.now() });
    });
    this.onMessage(SgMsg.Bank, (client, m: { total?: unknown } | undefined) => {
      const n = Number(m?.total);
      if (!Number.isFinite(n) || n < 0) return;
      // The screen's save wins; a phone's counts when there's no screen.
      if (this.screens.has(client.sessionId) || !this.screens.size) { this.bank = Math.max(this.bank, Math.min(1e9, Math.floor(n))); this.push(); }
    });
    this.onMessage(SgMsg.Config, (client, c: { bots?: unknown; all?: unknown } | undefined) => {
      if (!this.canHost(client) || (this.phase !== 'lobby' && this.phase !== 'select') || !c) return;
      if (typeof c.bots === 'number' && this.phase === 'lobby') {
        this.config.bots = Math.max(0, Math.min(SG_MAX_BOTS, SG_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (typeof c.all === 'boolean') this.config.all = c.all;
      this.push();
    });
    this.onMessage(SgMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (!this.seats.length) return client.send(SgMsg.Error, { msg: 'Somebody has to join first!' });
      this.setPhase('select', 0);
    });
    this.onMessage(SgMsg.Pick, (client, m: { g?: unknown } | undefined) => {
      if (!this.canHost(client) || this.phase !== 'select') return;
      const g = m?.g as GauntletId;
      if (!GAUNTLETS[g] || !this.unlocks().gauntlets.includes(g)) return;
      this.series = SERIES[g];
      this.gi = 0;
      this.level = 0;
      this.lives = LIVES;
      this.seen.clear();
      this.results = undefined;
      for (const s of this.seats) { s.score = 0; s.stats = freshStats(); }
      this.setPhase('gauntlet', T.gauntlet);
    });
    this.onMessage(SgMsg.Aim, (client, m: { a?: unknown; p?: unknown } | null) => {
      const s = this.bySession(client.sessionId);
      if (!s || this.phase !== 'play') return;
      if (m && typeof m.a === 'number' && typeof m.p === 'number' && Number.isFinite(m.a) && Number.isFinite(m.p)) this.aims[s.id] = [Math.round(m.a * 1000) / 1000, Math.round(m.p * 1000) / 1000];
      else delete this.aims[s.id];
      this.dirty = true;
    });
    this.onMessage(SgMsg.Fling, (client, m: { a?: unknown; p?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || typeof m?.a !== 'number' || typeof m.p !== 'number' || !Number.isFinite(m.a) || !Number.isFinite(m.p)) return;
      this.fling(s, m.a, m.p);
    });
    this.onMessage(SgMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (['gauntlet', 'intro', 'clear', 'fail', 'gauntletEnd', 'over'].includes(this.phase)) this.advance();
    });
    this.onMessage(SgMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'results') return;
      this.seats = this.seats.filter((s) => s.bot || s.connected);
      this.syncBots();
      this.results = undefined;
      this.series = null;
      this.setPhase('select', 0);
    });
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: SgJoin): void {
    if (o?.version !== SG_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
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
    if (this.phase !== 'lobby' && this.phase !== 'select') throw new ServerError(4002, 'This game already started. Wait for the next one!');
    if (this.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new ServerError(4001, `Someone here is already called ${name}. Pick another name.`);
    if (this.humans().length >= SG_MAX_PLAYERS) throw new ServerError(4003, 'The dome is full (6 players).');
    if (this.seats.length >= SG_MAX_PLAYERS) {
      const bot = [...this.seats].reverse().find((s) => s.bot);
      if (bot) { this.seats = this.seats.filter((s) => s !== bot); this.config.bots = Math.max(0, this.config.bots - 1); }
    }
    const taken = new Set(this.seats.map((s) => s.color));
    let color = typeof o.color === 'number' && o.color >= 0 && o.color < 6 && !taken.has(o.color) ? Math.floor(o.color) : -1;
    if (color < 0) color = [0, 1, 2, 3, 4, 5].find((i) => !taken.has(i)) ?? 0;
    this.seats.push(this.newSeat(`p${this.nextKey++}`, client.sessionId, name, color, false));
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    this.push();
  }

  private newSeat(id: string, session: string, name: string, color: number, bot: boolean): Seat {
    return { id, session, name, color, connected: true, bot, vip: false, hp: 100, ko: false, ready: true, stunned: false, score: 0, stats: freshStats(), skill: bot ? 0.62 + Math.random() * 0.3 : 1 };
  }

  /** A dropped socket (Wi-Fi blip, phone locked) keeps its seat for a while; the SDK rejoins by itself. */
  override async onDrop(client: Client): Promise<void> {
    const seat = this.bySession(client.sessionId);
    if (seat) { seat.connected = false; this.push(); }
    await this.allowReconnection(client, 45);
  }

  override onReconnect(client: Client): void {
    const seat = this.bySession(client.sessionId);
    if (seat) seat.connected = true;
    client.send(SgMsg.State, this.snapshot());
    if (this.sim) client.send(SgMsg.Bodies, { reset: true, add: this.sim.allDefs() });
    this.push();
  }

  override onLeave(client: Client, code?: unknown): void {
    if (process.env.SG_DEBUG) console.log(`[sling] ${this.roomId} leave ${client.sessionId} code=${String(code)} phase=${this.phase}`);
    if (this.screens.delete(client.sessionId)) return this.push();
    const seat = this.bySession(client.sessionId);
    if (!seat) return;
    seat.session = '';
    seat.connected = false;
    delete this.aims[seat.id];
    if (this.phase === 'lobby' || this.phase === 'select') {
      this.seats = this.seats.filter((s) => s !== seat);
      this.syncBots();
    }
    if (seat.vip) { seat.vip = false; this.pickVip(); }
    this.push();
  }

  override onDispose(): void {
    if (process.env.SG_DEBUG) console.log(`[sling] ${this.roomId} disposed in phase ${this.phase}`);
    this.timer?.clear();
    this.loop?.clear();
    releaseRoomCode(this.roomId);
  }

  private pickVip(): void {
    for (const s of this.seats) s.vip = false;
    const next = this.seats.find((s) => !s.bot && s.connected);
    if (next) next.vip = true;
  }
  private canHost(client: Client): boolean { return this.screens.has(client.sessionId) || !!this.bySession(client.sessionId)?.vip; }
  private bySession(id: string): Seat | undefined { return id ? this.seats.find((s) => s.session === id) : undefined; }
  private humans(): Seat[] { return this.seats.filter((s) => !s.bot); }
  private unlocks() { return unlocksFor(this.bank, this.config.all); }

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, SG_MAX_PLAYERS - this.humans().length));
    this.config.bots = want;
    let bots = this.seats.filter((s) => s.bot);
    while (bots.length > want) {
      const b = bots.pop()!;
      this.seats = this.seats.filter((s) => s !== b);
    }
    const names = BOT_NAMES.filter((n) => !this.seats.some((s) => s.name === n));
    while (bots.length < want) {
      const taken = new Set(this.seats.map((s) => s.color));
      const color = [0, 1, 2, 3, 4, 5].find((i) => !taken.has(i)) ?? 0;
      this.seats.push(this.newSeat(`p${this.nextKey++}`, '', names.splice(Math.floor(Math.random() * names.length), 1)[0] ?? `Bot ${bots.length + 1}`, color, true));
      bots = this.seats.filter((s) => s.bot);
    }
  }

  // ------------------------------------------------------------------ the show

  private setPhase(p: SgPhase, ms: number): void {
    this.phase = p;
    this.timer?.clear();
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private gauntlet() { return GAUNTLETS[this.series![this.gi]!]; }

  private advance(): void {
    switch (this.phase) {
      case 'gauntlet': return this.beginLevel();
      case 'intro': return this.beginPlay();
      case 'clear':
        if (this.lives <= 0) return this.setPhase('over', T.over);
        if (this.level < 3) { this.level++; return this.beginLevel(); }
        return this.setPhase('gauntletEnd', T.gauntletEnd);
      case 'fail': return this.lives > 0 ? this.beginLevel() : this.setPhase('over', T.over);
      case 'gauntletEnd':
        if (this.gi + 1 < this.series!.length) { this.gi++; this.level = 0; return this.setPhase('gauntlet', T.gauntlet); }
        return this.finish(true);
      case 'over': return this.finish(false);
    }
  }

  /** Build the level (the arena shows behind the title card), then count in. */
  private beginLevel(): void {
    this.loop?.clear();
    this.aims = {};
    this.levelEnd = undefined;
    const g = this.gauntlet();
    const u = this.unlocks();
    const players = this.seats.map((s) => ({ id: s.id, color: s.color }));
    this.sim = new SlingSim(
      { g, level: this.level, seed: this.seed++, aliens: u.aliens, powers: u.powers, players, guaranteePower: g.id === 'tutorial' && this.level === 2 },
      {
        credit: (p, cash, stat, n = 1) => this.credit(p, cash, stat, n),
        hurt: () => { this.dirty = true; },
      },
    );
    for (const s of this.seats) { s.hp = 100; s.ko = false; s.ready = true; s.stunned = false; s.aimUntil = undefined; s.wasKo = false; }
    const kinds = [...new Set(this.sim.targets().aliens.map((a) => a.kind))];
    this.newAliens = kinds.filter((k) => !this.seen.has(k));
    for (const k of kinds) this.seen.add(k);
    this.broadcast(SgMsg.Bodies, { reset: true, add: this.sim.allDefs() });
    this.setPhase('intro', g.id === 'tutorial' ? T.tutorialIntro : this.newAliens.length ? T.intro + 1500 : T.intro);
  }

  private beginPlay(): void {
    const now = Date.now();
    for (const s of this.seats) s.thinkAt = now + 400 + Math.random() * 1200;
    this.setPhase('play', 0);
    let last = Date.now();
    this.loop = this.clock.setInterval(() => {
      const t = Date.now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      this.tickPlay(dt);
    }, 1000 / SG_SNAP_HZ);
  }

  private tickPlay(dt: number): void {
    const sim = this.sim;
    if (!sim || this.phase !== 'play') return;
    this.bots();
    sim.step(dt);
    const d = sim.drain();
    if (d.added.length) this.broadcast(SgMsg.Bodies, { reset: false, add: d.added });
    this.broadcast(SgMsg.Snap, { t: Date.now(), b: d.b, al: d.al, gone: d.gone, ev: d.ev });
    for (const s of this.seats) {
      const i = sim.playerInfo(s.id);
      if (i.hp !== s.hp || i.ko !== s.ko || i.ready !== s.ready || i.stunned !== s.stunned) {
        if (i.ko && !s.ko) s.stats.kos++;
        Object.assign(s, i);
        this.dirty = true;
      }
    }
    const power = sim.power && sim.power.until > sim.t ? { kind: sim.power.kind, until: Date.now() + (sim.power.until - sim.t) * 1000 } : null;
    if ((power?.kind ?? null) !== (this.powerKind ?? null)) { this.powerKind = power?.kind ?? null; this.dirty = true; }
    this.power = power;
    if (sim.aliensLeft() === 0) return this.endLevel(true);
    if (sim.koAll > 1.5) return this.endLevel(false);
    if (this.dirty && Date.now() - this.lastPush > 150) this.push();
  }
  private power: SgState['power'] = null;
  private powerKind: string | null = null;

  private fling(s: Seat, a: number, p: number): void {
    if (this.phase !== 'play' || !this.sim) return;
    if (!this.sim.fling(s.id, a, Math.max(0, Math.min(1, p)))) return;
    s.stats.flings++;
    s.ready = false;
    delete this.aims[s.id];
    this.dirty = true;
  }

  private credit(p: string, cash: number, stat: 'kills' | 'revives' | 'powers' | 'dmg' | 'hits', n: number): void {
    const s = this.seats.find((x) => x.id === p);
    if (!s) return;
    s.score += cash;
    s.stats[stat] += stat === 'dmg' ? Math.round(n) : 1;
    this.dirty = true;
  }

  private bots(): void {
    const sim = this.sim!;
    const now = Date.now();
    const tg = sim.targets();
    for (const b of this.seats.filter((s) => s.bot)) {
      const me = sim.state(b.id);
      if (!me || me.ko || !me.ready) { if (this.aims[b.id]) { delete this.aims[b.id]; this.dirty = true; } b.aimUntil = undefined; continue; }
      if (b.aimUntil) {
        if (now >= b.aimUntil) {
          b.aimUntil = undefined;
          // Re-aim at the moment of release: things moved.
          this.fling(b, b.aim!.a, b.aim!.p);
          b.thinkAt = now + 150 + Math.random() * 900 * (1.25 - b.skill);
        }
        continue;
      }
      if (now < (b.thinkAt ?? 0)) continue;
      let target: { x: number; y: number } | null = null;
      const mine = tg.aliens.filter((a) => a.status === 4 && a.color === b.color);
      const live = tg.aliens.filter((a) => a.status !== 4);
      const dist = (q: { x: number; y: number }) => Math.hypot(q.x - me.x, q.y - me.y);
      if (tg.ko.length && Math.random() < 0.6) target = tg.ko.sort((x, y) => dist(x) - dist(y))[0]!;
      else if (mine.length) target = mine.sort((x, y) => dist(x) - dist(y))[0]!;
      else if (tg.orb && Math.random() < 0.35) target = tg.orb;
      else if (live.length) {
        const charging = live.filter((a) => a.status === 1 || a.status === 2);
        const pool = charging.length && Math.random() < 0.6 ? charging : live;
        target = pool.sort((x, y) => dist(x) - dist(y))[Math.floor(Math.random() * Math.min(2, pool.length))]!;
      } else if (tg.aliens.length && Math.random() < 0.15) target = { x: 4 + Math.random() * 24, y: 3 + Math.random() * 8 };
      if (!target) { b.thinkAt = now + 500; continue; }
      const aim = aimFrom(me.x, me.y, target.x, target.y, b.skill);
      b.aim = aim;
      b.aimUntil = now + 300 + Math.random() * 600;
      this.aims[b.id] = [aim.a, aim.p];
      this.dirty = true;
    }
  }

  private endLevel(cleared: boolean): void {
    if (this.phase !== 'play') return;
    this.loop?.clear();
    const sim = this.sim!;
    const g = this.gauntlet();
    const floating = cleared ? sim.floating() : [];
    let bonus = 0;
    if (cleared) {
      bonus = Math.round((300 + (floating.length ? 0 : 200)) * g.mult);
      for (const s of this.seats) s.score += bonus;
    }
    const livesLost = cleared ? floating.length : 1;
    this.lives = Math.max(0, this.lives - livesLost);
    this.aims = {};
    this.power = null;
    this.powerKind = null;
    this.levelEnd = { cleared, bonus, floating, livesLost };
    this.setPhase(cleared ? 'clear' : 'fail', cleared ? T.clear : T.fail);
  }

  private finish(won: boolean): void {
    this.loop?.clear();
    this.sim = null;
    const earned = this.seats.reduce((a, s) => a + s.score, 0);
    const before = this.bank;
    this.bank = Math.min(1e9, this.bank + earned);
    const prizes = PRIZES.filter((p) => p.at > before && p.at <= this.bank).map((p) => p.name);
    const best = (f: (s: Seat) => number, min = 1) => {
      const r = [...this.seats].sort((a, b) => f(b) - f(a))[0];
      return r && f(r) >= min ? r : undefined;
    };
    const awards: SgAward[] = [];
    const add = (s: Seat | undefined, title: string, why: string) => { if (s) awards.push({ id: s.id, title, why }); };
    add(best((s) => s.score), 'Crowd Favourite', 'Most Gloobits earned');
    add(best((s) => s.stats.kills), 'Alien Ace', 'Most finishing blows');
    add(best((s) => s.stats.revives), 'Space Medic', 'Bumped the most teammates back to life');
    add(best((s) => s.stats.dmg), 'Heavy Hitter', 'Dealt the most damage');
    add(best((s) => s.stats.flings), 'Frequent Flier', 'Flung the most');
    add(best((s) => s.stats.powers), 'Power Hungry', 'Grabbed the most power-ups');
    add(best((s) => s.stats.kos), 'Glass Helmet', 'Knocked out the most times');
    this.results = { won, earned, before, prizes, awards };
    this.setPhase('results', 0);
  }

  // ------------------------------------------------------------------ state

  private snapshot(): SgState {
    const g = this.series ? this.gauntlet() : null;
    return {
      code: this.roomId,
      phase: this.phase,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, skill: _k, aimUntil: _a, aim: _m, thinkAt: _t, wasKo: _w, ...p }) => p),
      config: this.config,
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      bank: this.bank,
      unlocks: this.unlocks(),
      series: this.series,
      gi: this.gi,
      level: this.level,
      lives: this.lives,
      power: this.power,
      aims: this.aims,
      aliensLeft: this.sim?.aliensLeft() ?? 0,
      ...(g?.id === 'tutorial' && (this.phase === 'intro' || this.phase === 'play') ? { tip: TUTORIAL_TIPS[this.level] } : {}),
      ...(this.phase === 'intro' && this.newAliens.length ? { newAliens: this.newAliens } : {}),
      ...(this.levelEnd ? { levelEnd: this.levelEnd } : {}),
      ...(this.results ? { results: this.results } : {}),
    };
  }

  private push(): void {
    this.dirty = false;
    this.lastPush = Date.now();
    this.broadcast(SgMsg.State, this.snapshot());
  }
}
