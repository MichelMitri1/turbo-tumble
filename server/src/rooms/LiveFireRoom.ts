import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, EMP_MS, GUN_LADDER, HP, LETHAL, LF_MAX_BOTS, LF_MAX_PLAYERS, LF_PRIMARIES, LF_SECONDARIES, LF_VERSION, LfMsg, MODES, NADE,
  REGEN_DELAY, REGEN_PER_S, RESPAWN_TIMES, SIG_BINS, STREAKS, STREAK_ORDER, TIME_LIMITS, UAV_MS, hostile, sideKey,
  type LfConfig, type LfEv, type LfFeed, type LfHit, type LfJoin, type LfMode, type LfPhase, type LfPlayer, type LfState, type LfYou, type NadeKind, type Streak,
} from '../../../client/src/live/protocol';
import { WEAPON, damageAt } from '../../../client/src/fps/sim/weapons';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const COUNTDOWN = 5000;
/** LF_DEBUG=1 (tests): fuses and respawns are quick. */
const FAST = process.env.LF_DEBUG === '1';
const BOT_RESPAWN = FAST ? 300 : 5000;
const isColor = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

interface Seat extends LfPlayer {
  session: string;
  lastHit: number;
  frag: number;
  flash: number;
  primary: string;
  secondary: string;
  earned: Streak[];
  /** Shot timestamps for the rate check. */
  shots: number[];
  botShots: number[];
  /** Who damaged me this life (assists). */
  damagers: Set<string>;
}

interface Incoming {
  id: number;
  kind: NadeKind;
  from: string;
  target: string;
  dist: number;
  steps: number;
  need: number;
}

/**
 * Live Fire: real-room deathmatch. Phones decide what they hit (they're the only ones that can see);
 * this room owns everything else: damage from the shared weapon table, health and regen, deaths and
 * respawns, scores, killstreaks, grenade fuses (the victim's phone reports if they ran), and bots.
 */
export class LiveFireRoom extends Room {
  override maxClients = LF_MAX_PLAYERS + 16;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config: LfConfig = { mode: 'tdm', minutes: 10, limit: 25, bots: 0, respawn: 8 };
  private phase: LfPhase = 'lobby';
  private deadline = 0;
  private scores: [number, number] = [0, 0];
  private feed: LfFeed[] = [];
  private uav: Record<string, number> = {};
  private emp: Record<string, number> = {};
  private winner: string | undefined;
  private winTeam: number | undefined;
  private mvp: string | undefined;
  private nextKey = 1;
  private nextNade = 1;
  private incoming = new Map<number, Incoming>();
  private timers: Array<{ clear(): void }> = [];
  private dirty = false;
  private tick: { clear(): void } | null = null;

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'livefire' });
    this.tick = this.clock.setInterval(() => this.step(), 250);

    this.onMessage(LfMsg.Hello, (client) => { client.send(LfMsg.State, this.snapshot()); this.sendYou(client); });
    this.onMessage(LfMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(LfMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(LfMsg.Config, (client, c: Partial<LfConfig> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c) return;
      if (c.mode && c.mode in MODES && c.mode !== this.config.mode) {
        this.config.mode = c.mode as LfMode;
        const l = MODES[this.config.mode].limits;
        this.config.limit = l[Math.min(1, l.length - 1)]!;
        this.balance();
      }
      if (typeof c.limit === 'number' && MODES[this.config.mode].limits.includes(c.limit)) this.config.limit = c.limit;
      if (typeof c.minutes === 'number' && TIME_LIMITS.includes(c.minutes)) this.config.minutes = c.minutes;
      if (typeof c.respawn === 'number' && RESPAWN_TIMES.includes(c.respawn)) this.config.respawn = c.respawn;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(LF_MAX_BOTS, Math.round(c.bots)));
        this.syncBots();
      }
      this.push();
    });
    this.onMessage(LfMsg.Team, (client, m: { team?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || (m?.team !== 0 && m?.team !== 1)) return;
      if (this.phase === 'live' && !s.alive) return;
      s.team = m.team;
      this.balance();
      this.push();
    });
    this.onMessage(LfMsg.Sig, (client, m: { sig?: unknown; swatch?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || !Array.isArray(m?.sig) || m.sig.length !== SIG_BINS) return;
      const sig = m.sig.map((x) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0));
      const sum = sig.reduce((a, b) => a + b, 0) || 1;
      s.sig = sig.map((x) => Math.round((x / sum) * 1000) / 1000);
      s.swatch = Array.isArray(m.swatch) ? m.swatch.filter(isColor).slice(0, 3) as string[] : [];
      s.ready = true;
      this.push();
    });
    this.onMessage(LfMsg.Loadout, (client, m: { primary?: unknown; secondary?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s) return;
      if (typeof m?.primary === 'string' && LF_PRIMARIES.includes(m.primary)) s.primary = m.primary;
      if (typeof m?.secondary === 'string' && LF_SECONDARIES.includes(m.secondary)) s.secondary = m.secondary;
      if (this.config.mode !== 'gun' && (this.phase !== 'live' || !s.alive)) s.weapon = s.primary;
      this.sendYou(client);
      this.push();
    });
    this.onMessage(LfMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (!this.seats.some((s) => !s.bot)) return;
      this.begin();
    });
    this.onMessage(LfMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'end') return;
      this.toLobby();
    });
    this.onMessage(LfMsg.Hit, (client, h: LfHit | undefined) => this.onHit(client, h));
    this.onMessage(LfMsg.BotShot, (client, m: { bot?: unknown; dmg?: unknown } | undefined) => this.onBotShot(client, m));
    this.onMessage(LfMsg.Nade, (client, m: unknown) => this.onNade(client, m));
    this.onMessage(LfMsg.Dodge, (client, m: { id?: unknown; steps?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      const inc = typeof m?.id === 'number' ? this.incoming.get(m.id) : undefined;
      if (!s || !inc || inc.target !== s.id || typeof m?.steps !== 'number') return;
      inc.steps = Math.max(inc.steps, Math.min(50, m.steps));
    });
    this.onMessage(LfMsg.Streak, (client, m: { kind?: unknown; target?: unknown } | undefined) => this.onStreak(client, m));
    this.onMessage(LfMsg.Cam, (client, m: { victim?: unknown; jpg?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || typeof m?.victim !== 'string' || typeof m.jpg !== 'string' || m.jpg.length > 400_000 || !m.jpg.startsWith('data:image/jpeg;base64,')) return;
      const v = this.byId(m.victim);
      if (!v) return;
      const ev: LfEv = { k: 'cam', victim: v.id, killer: s.id, jpg: m.jpg };
      for (const c of this.clients) if (this.screens.has(c.sessionId) || c.sessionId === v.session) c.send(LfMsg.Ev, ev);
    });
  }

  override onJoin(client: Client, o: LfJoin): void {
    if (o?.version !== LF_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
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
      if (!this.seats.some((s) => s.host && s.connected)) this.pickHost();
      this.assignBots();
      this.push();
      return;
    }
    if (this.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new ServerError(4001, `Someone here is already called ${name}. Pick another name.`);
    if (this.humans().length >= LF_MAX_PLAYERS) throw new ServerError(4003, `The match is full (${LF_MAX_PLAYERS} players).`);
    const counts = [0, 1].map((t) => this.humans().filter((s) => s.team === t).length);
    const seat = this.newSeat(`p${this.nextKey++}`, client.sessionId, name, counts[0]! <= counts[1]! ? 0 : 1, false);
    if (this.phase === 'live' || this.phase === 'countdown') {
      seat.alive = this.phase === 'live';
      seat.weapon = this.config.mode === 'gun' ? GUN_LADDER[0]! : seat.primary;
    }
    this.seats.push(seat);
    if (!this.seats.some((s) => s.host && s.connected && !s.bot)) this.pickHost();
    this.syncBots();
    this.push();
  }

  override onLeave(client: Client): void {
    if (this.screens.delete(client.sessionId)) return this.push();
    const seat = this.bySession(client.sessionId);
    if (!seat) return;
    seat.session = '';
    seat.connected = false;
    if (this.phase === 'lobby') this.seats = this.seats.filter((s) => s !== seat);
    if (seat.host) { seat.host = false; this.pickHost(); }
    this.syncBots();
    this.push();
  }

  override onDispose(): void {
    this.tick?.clear();
    for (const t of this.timers) t.clear();
    releaseRoomCode(this.roomId);
  }

  // ------------------------------------------------------------------ seats

  private newSeat(id: string, session: string, name: string, team: 0 | 1, bot: boolean): Seat {
    return {
      id, session, name, team, bot, connected: true, ready: bot, kills: 0, deaths: 0, score: 0, streak: 0, alive: true, hp: HP,
      respawnAt: 0, weapon: 'm13', level: 0, lastHit: 0, frag: LETHAL.frag, flash: LETHAL.flash, primary: bot ? (['m13', 'kr47', 'viper', 'carbine'][Math.floor(Math.random() * 4)]!) : 'm13',
      secondary: 'x9', earned: [], shots: [], botShots: [], damagers: new Set(),
    };
  }

  private humans(): Seat[] {
    return this.seats.filter((s) => !s.bot);
  }
  private bySession(id: string): Seat | undefined {
    return this.seats.find((s) => s.session === id && !s.bot);
  }
  private byId(id: string): Seat | undefined {
    return this.seats.find((s) => s.id === id);
  }
  private pickHost(): void {
    for (const s of this.seats) s.host = false;
    const next = this.seats.find((s) => !s.bot && s.connected);
    if (next) next.host = true;
  }
  private canHost(client: Client): boolean {
    return this.screens.has(client.sessionId) || !!this.bySession(client.sessionId)?.host;
  }

  /** Bots fill the requested count; in team modes they even out the sides. */
  private syncBots(): void {
    const want = this.humans().some((s) => s.connected) ? this.config.bots : 0;
    let bots = this.seats.filter((s) => s.bot);
    while (bots.length > want) {
      const b = bots.pop()!;
      this.seats = this.seats.filter((s) => s !== b);
    }
    const used = new Set(this.seats.map((s) => s.name));
    while (bots.length < want) {
      const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${bots.length + 1}`;
      used.add(name);
      const b = this.newSeat(`b${this.nextKey++}`, '', name, 1, true);
      if (this.phase === 'live') { b.weapon = this.config.mode === 'gun' ? GUN_LADDER[0]! : b.primary; b.alive = false; b.respawnAt = Date.now() + BOT_RESPAWN; }
      this.seats.push(b);
      bots = this.seats.filter((s) => s.bot);
    }
    this.balance();
  }

  /**
   * Team modes: the bots all fight for the side with fewer humans (each bot hunts an enemy human
   * on that human's phone, so a bot needs enemy humans to exist).
   */
  private balance(): void {
    if (MODES[this.config.mode].teams) {
      const n = [0, 1].map((t) => this.humans().filter((s) => s.team === t).length);
      const side: 0 | 1 = n[0]! < n[1]! ? 0 : 1;
      for (const b of this.seats) if (b.bot) b.team = side;
    }
    this.assignBots();
  }

  /** Each live bot hunts one connected enemy human (its phone runs the bot), spread evenly. */
  private assignBots(): void {
    const load = new Map<string, number>();
    for (const b of this.seats.filter((s) => s.bot)) {
      const st = this.stateLite();
      const prey = this.humans().filter((h) => h.connected && hostile(st, b, h));
      const cur = b.target && prey.find((h) => h.id === b.target);
      if (cur) { load.set(cur.id, (load.get(cur.id) ?? 0) + 1); continue; }
      prey.sort((x, y) => (load.get(x.id) ?? 0) - (load.get(y.id) ?? 0));
      b.target = prey[0]?.id;
      if (b.target) load.set(b.target, (load.get(b.target) ?? 0) + 1);
    }
  }

  // ------------------------------------------------------------------ flow

  private begin(): void {
    this.phase = 'countdown';
    this.scores = [0, 0];
    this.feed = [];
    this.uav = {};
    this.emp = {};
    this.winner = this.winTeam = this.mvp = undefined;
    for (const s of this.seats) {
      Object.assign(s, { kills: 0, deaths: 0, score: 0, streak: 0, alive: true, hp: HP, respawnAt: 0, level: 0, lastHit: 0, frag: LETHAL.frag, flash: LETHAL.flash, earned: [] });
      s.damagers.clear();
      s.weapon = this.config.mode === 'gun' ? GUN_LADDER[0]! : s.primary;
    }
    this.syncBots();
    this.deadline = Date.now() + (FAST ? 300 : COUNTDOWN);
    this.later(FAST ? 300 : COUNTDOWN, () => {
      this.phase = 'live';
      this.deadline = Date.now() + this.config.minutes * 60_000;
      this.push();
    });
    this.push();
    for (const c of this.clients) this.sendYou(c);
  }

  private toLobby(): void {
    for (const t of this.timers) t.clear();
    this.timers = [];
    this.incoming.clear();
    this.phase = 'lobby';
    this.deadline = 0;
    this.seats = this.seats.filter((s) => s.bot || s.connected);
    for (const s of this.seats) Object.assign(s, { alive: true, hp: HP, respawnAt: 0, streak: 0 });
    this.push();
  }

  private finish(winner?: Seat): void {
    if (this.phase !== 'live') return;
    this.phase = 'end';
    this.deadline = 0;
    const teams = MODES[this.config.mode].teams;
    if (winner) {
      this.winner = winner.id;
      if (teams) this.winTeam = winner.team;
    } else if (teams) {
      this.winTeam = this.scores[0] === this.scores[1] ? undefined : this.scores[0] > this.scores[1] ? 0 : 1;
    } else {
      const top = [...this.seats].sort((a, b) => b.level - a.level || b.kills - a.kills || a.deaths - b.deaths)[0];
      this.winner = top?.id;
    }
    const best = [...this.seats].sort((a, b) => b.score - a.score || b.kills - a.kills)[0];
    this.mvp = best?.id;
    this.incoming.clear();
    this.push();
  }

  /** Every 250 ms: regen, respawns, the clock, bot targets. */
  private step(): void {
    if (this.phase !== 'live') return;
    const now = Date.now();
    if (now >= this.deadline) return this.finish();
    for (const s of this.seats) {
      if (!s.alive && s.respawnAt && now >= s.respawnAt) {
        Object.assign(s, { alive: true, hp: HP, respawnAt: 0, frag: LETHAL.frag, flash: LETHAL.flash, lastHit: 0 });
        s.damagers.clear();
        if (this.config.mode !== 'gun') s.weapon = s.primary;
        this.event({ k: 'respawn', id: s.id });
        if (!s.bot) this.sendYouSeat(s);
        this.dirty = true;
      }
      if (s.alive && s.hp < HP && now - s.lastHit > REGEN_DELAY) {
        s.hp = Math.min(HP, s.hp + REGEN_PER_S * 0.25);
        if (s.hp >= HP) s.damagers.clear();
        this.dirty = true;
      }
    }
    if (this.dirty) this.push();
  }

  // ------------------------------------------------------------------ combat

  private rateOk(list: number[], minGap: number, burst: number): boolean {
    const now = Date.now();
    while (list.length && now - list[0]! > minGap * burst) list.shift();
    if (list.length >= burst) return false;
    list.push(now);
    return true;
  }

  private onHit(client: Client, h: LfHit | undefined): void {
    const s = this.bySession(client.sessionId);
    if (!s || !h || this.phase !== 'live' || !s.alive || typeof h.target !== 'string') return;
    const t = this.byId(h.target);
    if (!t || !t.alive) return;
    const st = this.stateLite();
    if (!hostile(st, s, t)) {
      if (t.id !== s.id) client.send(LfMsg.Ev, { k: 'friendly', target: t.id } satisfies LfEv);
      return;
    }
    // The gun must be one this player is holding.
    const allowed = this.config.mode === 'gun' ? [s.weapon] : [s.primary, s.secondary];
    const w = WEAPON[h.weapon];
    if (!w || !allowed.includes(h.weapon)) return;
    // No faster than the gun fires (with slack for network bunching).
    if (!this.rateOk(s.shots, 60_000 / w.rpm, 6)) return;
    const dist = Math.max(0.5, Math.min(80, Number(h.dist) || 8));
    const region = h.region === 'head' || h.region === 'limb' ? h.region : 'body';
    const mult = region === 'head' ? w.head : region === 'limb' ? w.limb : 1;
    const pellets = w.pellets ? Math.max(1, Math.min(w.pellets, Math.round(Number(h.pellets) || 1))) : 1;
    const dmg = Math.round(damageAt(w, dist) * mult * pellets);
    const shot = typeof h.shot === 'number' ? h.shot : 0;
    const kill = this.damage(t, s, dmg, region === 'head', h.weapon, 'gun', shot);
    client.send(LfMsg.Ev, { k: 'hitc', target: t.id, dmg, head: region === 'head', kill, shot } satisfies LfEv);
  }

  /** A bot (run on this phone) shot its owner. */
  private onBotShot(client: Client, m: { bot?: unknown; dmg?: unknown } | undefined): void {
    const s = this.bySession(client.sessionId);
    const b = typeof m?.bot === 'string' ? this.byId(m.bot) : undefined;
    if (!s || !b || !b.bot || b.target !== s.id || !b.alive || !s.alive || this.phase !== 'live') return;
    if (!this.rateOk(s.botShots, 150, 8)) return;
    const dmg = Math.max(1, Math.min(40, Math.round(Number(m?.dmg) || 0)));
    this.damage(s, b, dmg, false, b.weapon, 'bot');
  }

  /** Apply damage; returns true on a kill. */
  private damage(t: Seat, from: Seat, dmg: number, head: boolean, weapon: string, how: LfFeed['how'], shot?: number): boolean {
    if (!t.alive || this.phase !== 'live') return false;
    t.hp = Math.max(0, t.hp - dmg);
    t.lastHit = Date.now();
    if (from.id !== t.id) t.damagers.add(from.id);
    if (!t.bot) this.sendTo(t, { k: 'hurt', from: from.id, dmg, hp: t.hp, head });
    this.dirty = true;
    if (t.hp > 0) {
      this.pushSoon();
      return false;
    }
    this.kill(t, from, weapon, head, how, shot);
    return true;
  }

  private kill(t: Seat, killer: Seat, weapon: string, head: boolean, how: LfFeed['how'], shot?: number): void {
    t.alive = false;
    t.hp = 0;
    t.deaths++;
    t.streak = 0;
    t.respawnAt = Date.now() + (t.bot ? BOT_RESPAWN : FAST ? 400 : this.config.respawn * 1000);
    const self = killer.id === t.id;
    if (!self) {
      killer.kills++;
      killer.streak++;
      killer.score += head ? 150 : 100;
      for (const id of t.damagers) {
        const a = this.byId(id);
        if (a && a !== killer) a.score += 25;
      }
      if (MODES[this.config.mode].teams) this.scores[killer.team]++;
      // Killstreak earned?
      if (!killer.bot && this.config.mode !== 'gun') {
        for (const k of STREAK_ORDER) {
          if (killer.streak === STREAKS[k].kills) {
            killer.earned.push(k);
            this.sendTo(killer, { k: 'earned', kind: k });
            this.sendYouSeat(killer);
          }
        }
      }
    } else killer.score = Math.max(0, killer.score - 50);
    t.damagers.clear();
    const entry: LfFeed = { t: Date.now(), killer: killer.id, victim: t.id, weapon, head, how };
    this.feed = [entry, ...this.feed].slice(0, 8);
    this.event({ k: 'kill', killer: killer.id, victim: t.id, weapon, head, how, shot });
    if (!t.bot) this.sendYouSeat(t);
    // Win checks.
    const mode = this.config.mode;
    if (mode === 'gun' && !self) {
      if (how === 'gun' || how === 'bot') {
        killer.level++;
        if (killer.level >= GUN_LADDER.length) return this.finish(killer);
        killer.weapon = GUN_LADDER[killer.level]!;
        this.event({ k: 'level', id: killer.id, level: killer.level, weapon: killer.weapon });
      }
    } else if (mode === 'tdm') {
      if (this.scores[killer.team] >= this.config.limit) return this.finish(killer);
    } else if (mode === 'ffa' && killer.kills >= this.config.limit) return this.finish(killer);
    this.push();
  }

  private onNade(client: Client, raw: unknown): void {
    const s = this.bySession(client.sessionId);
    const m = raw as { kind?: unknown; victims?: unknown } | undefined;
    if (!s || !s.alive || this.phase !== 'live' || (m?.kind !== 'frag' && m?.kind !== 'flash')) return;
    const kind = m.kind;
    if (s[kind] <= 0) return;
    s[kind]--;
    this.sendYouSeat(s);
    const st = this.stateLite();
    const spec = NADE[kind];
    const list = Array.isArray(m.victims) ? (m.victims as Array<{ id?: unknown; dist?: unknown }>).slice(0, 12) : [];
    const seen = new Set<string>();
    for (const v of list) {
      const t = typeof v?.id === 'string' ? this.byId(v.id) : undefined;
      const dist = Number(v?.dist);
      if (!t || seen.has(t.id) || !t.alive || !Number.isFinite(dist) || dist > spec.radius) continue;
      seen.add(t.id);
      if (t.id !== s.id && !hostile(st, s, t)) continue;
      this.launch(kind, s, t, Math.max(0, dist));
    }
  }

  private onStreak(client: Client, m: { kind?: unknown; target?: unknown } | undefined): void {
    const s = this.bySession(client.sessionId);
    const kind = m?.kind as Streak;
    if (!s || this.phase !== 'live' || !s.alive || !s.earned.includes(kind)) return;
    const st = this.stateLite();
    const key = sideKey(st, s);
    if (kind === 'strike') {
      const t = typeof m?.target === 'string' ? this.byId(m.target) : undefined;
      if (!t || !t.alive || !hostile(st, s, t)) return;
      this.launch('strike', s, t, 0);
    } else if (kind === 'uav' || kind === 'emp') {
      const until = Date.now() + (kind === 'uav' ? UAV_MS : EMP_MS);
      (kind === 'uav' ? this.uav : this.emp)[key] = until;
      this.event({ k: 'streak', kind, owner: s.id, team: s.team, until });
    } else if (kind === 'nuke') {
      this.event({ k: 'streak', kind, owner: s.id, team: s.team, until: Date.now() + 3000 });
      s.earned.splice(s.earned.indexOf(kind), 1);
      this.later(FAST ? 50 : 3000, () => {
        for (const t of this.seats) if (t.alive && hostile(st, s, t)) { t.alive = false; t.deaths++; t.respawnAt = 0; }
        this.feed = [{ t: Date.now(), killer: s.id, victim: s.id, weapon: 'nuke', how: 'nuke' as const }, ...this.feed].slice(0, 8);
        this.finish(s);
      });
      this.sendYouSeat(s);
      return this.push();
    }
    s.earned.splice(s.earned.indexOf(kind), 1);
    this.sendYouSeat(s);
    this.push();
  }

  /** A grenade / strike on its way to `t`: humans get a warning and a chance to run; bots just take it. */
  private launch(kind: NadeKind, from: Seat, t: Seat, dist: number): void {
    const spec = NADE[kind];
    const id = this.nextNade++;
    const fuse = FAST ? 200 : spec.fuse;
    const inc: Incoming = { id, kind, from: from.id, target: t.id, dist, steps: 0, need: spec.steps };
    this.incoming.set(id, inc);
    if (!t.bot) this.sendTo(t, { k: 'incoming', id, kind, from: from.id, fuse, steps: spec.steps });
    // A little grace for the victim's last report to arrive.
    this.later(fuse + (FAST ? 60 : 350), () => this.detonate(id));
  }

  private detonate(id: number): void {
    const inc = this.incoming.get(id);
    this.incoming.delete(id);
    if (!inc || this.phase !== 'live') return;
    const t = this.byId(inc.target);
    const from = this.byId(inc.from);
    if (!t || !from || !t.alive) return;
    const dodged = !t.bot && inc.steps >= inc.need;
    let dmg = 0;
    if (inc.kind === 'frag') {
      const f = NADE.frag;
      dmg = Math.round(f.max * Math.max(0.25, 1 - inc.dist / f.radius) * (dodged ? 0.15 : 1));
    } else if (inc.kind === 'strike') dmg = dodged ? 0 : NADE.strike.max;
    const ev: LfEv = { k: 'blast', id, kind: inc.kind, target: t.id, dmg, dodged };
    this.sendTo(t, ev);
    this.sendTo(from, ev);
    if (dmg > 0) this.damage(t, from, dmg, false, inc.kind === 'strike' ? 'strike' : 'frag', inc.kind === 'strike' ? 'strike' : 'frag');
  }

  // ------------------------------------------------------------------ messaging

  private later(ms: number, fn: () => void): void {
    const t = this.clock.setTimeout(() => {
      this.timers = this.timers.filter((x) => x !== t);
      fn();
    }, ms);
    this.timers.push(t);
  }

  private event(ev: LfEv): void {
    this.broadcast(LfMsg.Ev, ev);
  }

  private sendTo(s: Seat, ev: LfEv): void {
    if (s.bot || !s.session) return;
    this.clients.find((c) => c.sessionId === s.session)?.send(LfMsg.Ev, ev);
  }

  private you(s: Seat): LfYou {
    return { id: s.id, streaks: [...s.earned], frag: s.frag, flash: s.flash, primary: s.primary, secondary: s.secondary };
  }
  private sendYou(client: Client): void {
    const s = this.bySession(client.sessionId);
    if (s) client.send(LfMsg.You, this.you(s));
  }
  private sendYouSeat(s: Seat): void {
    if (!s.bot && s.session) this.clients.find((c) => c.sessionId === s.session)?.send(LfMsg.You, this.you(s));
  }

  /** Just enough state for the hostility helpers. */
  private stateLite(): LfState {
    return { config: this.config } as LfState;
  }

  private snapshot(): LfState {
    const now = Date.now();
    for (const k of Object.keys(this.uav)) if (this.uav[k]! < now) delete this.uav[k];
    for (const k of Object.keys(this.emp)) if (this.emp[k]! < now) delete this.emp[k];
    return {
      code: this.roomId,
      phase: this.phase,
      now,
      deadline: this.deadline,
      config: { ...this.config },
      players: this.seats.map((s) => ({
        id: s.id, name: s.name, team: s.team, bot: s.bot || undefined, host: s.host || undefined, connected: s.connected, ready: s.ready,
        sig: s.sig, swatch: s.swatch, kills: s.kills, deaths: s.deaths, score: s.score, streak: s.streak, alive: s.alive,
        hp: Math.round(s.hp), respawnAt: s.respawnAt, weapon: s.weapon, level: s.level, target: s.target,
      })),
      scores: [...this.scores] as [number, number],
      feed: this.feed,
      uav: { ...this.uav },
      emp: { ...this.emp },
      hasScreen: this.screens.size > 0,
      winner: this.winner,
      winTeam: this.winTeam,
      mvp: this.mvp,
    };
  }

  private pushQueued = false;
  private pushSoon(): void {
    if (this.pushQueued) return;
    this.pushQueued = true;
    this.clock.setTimeout(() => {
      this.pushQueued = false;
      if (this.dirty) this.push();
    }, 120);
  }

  private push(): void {
    this.dirty = false;
    this.assignBots();
    this.broadcast(LfMsg.State, this.snapshot());
  }
}
