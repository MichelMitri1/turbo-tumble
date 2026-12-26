import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, MS_COMMENTS_EACH, MS_MAX_BOTS, MS_MAX_COMMENT, MS_MAX_LINE, MS_MAX_MOTION, MS_MAX_PLAYERS, MS_MAX_WORD, MS_MIN_PLAYERS, MS_VERSION,
  MsMsg, PTS, REACTIONS, UNDECIDED, bare, speaker, swapWord, words,
  type MsComment, type MsDebate, type MsJoin, type MsPhase, type MsPlayer, type MsResult, type MsState, type MsYou, type Step,
} from '../../../client/src/motion/protocol';
import { HOUSE_HECKLES, HOUSE_MOTIONS, houseAmend, houseSpeech, pick, shuffled } from '../../../client/src/motion/content';
import { smartDebate, smartMotions, smartRebuttals, type DebateBrain } from '../motion/brains';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const cleanText = (raw: unknown, max: number) => String(raw ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanPid = (raw: unknown) => (typeof raw === 'string' ? raw.replace(/[^\w-]/g, '').slice(0, 40) : '');
const cleanWord = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N}'\-]/gu, '').slice(0, MS_MAX_WORD);
const T = { intro: 17_000, roundIntro: 9_000, write: 60_000, scores: 9_000 };
const STEP_MS: Record<Step, number> = { matchup: 9_000, pro: 30_000, con: 30_000, amend: 16_000, switch: 8_000, proR: 20_000, conR: 20_000, vote: 5_000, verdict: 11_000 };
const ORDER: Step[] = ['matchup', 'pro', 'con', 'amend', 'switch', 'proR', 'conR', 'vote', 'verdict'];
/** Test hook: MS_SPEED=0.1 runs every timer 10× faster. */
const SPEED = Math.max(0.02, Number(process.env.MS_SPEED ?? 1) || 1);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
const sideOf = (x: number): 'pro' | 'con' | 'none' => (x <= -UNDECIDED ? 'pro' : x >= UNDECIDED ? 'con' : 'none');

interface Seat extends MsPlayer { session: string; pid: string }
interface Waiting { pid: string; name: string; avatar: unknown }
interface Debate {
  motion: string;
  by: string;
  original?: string;
  amended?: MsDebate['amended'];
  pro: string;
  con: string;
  comments: MsComment[];
  result?: MsResult;
  brain?: DebateBrain | null;
  /** What the bots (or the house, for anyone who isn't here) will say, by speech. */
  lines: Partial<Record<'pro' | 'con' | 'proR' | 'conR', string>>;
  said: { pro?: string; con?: string };
  amends: Map<string, { i: number; w: string }>;
  swing: Record<string, number>;
  bonus: Record<string, number>;
  /** Voters on the speaker's side when their speech began. */
  speechStart: number;
  /** Bots in the crowd: a private bias and how convincing each speech is to them. */
  bias: Map<string, number>;
  pull: number;
}

/**
 * Motion Sickness: write a motion → for each pair: matchup → FOR opens → AGAINST opens → the floor
 * proposes amendments → the switch → rebuttals → the gavel → verdict. Two or three rounds, every
 * player debates once a round (one doubles up when the count is odd); points multiply by the round.
 */
export class MotionRoom extends Room {
  override maxClients = MS_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private waiting = new Map<string, Waiting>();
  private config: MsState['config'] = { bots: 0, length: 'short' };
  private phase: MsPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private extra: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private nextId = 1;
  private round = 0;
  private motions = new Map<string, string>();
  private debates: Debate[] = [];
  private dIdx = 0;
  private step: Step = 'matchup';
  private stepStart = 0;
  private line: MsDebate['line'];
  private lineN = 0;
  private lastLine = new Map<string, number>();
  private leans = new Map<string, number>();
  private leansDirty = false;
  private left = new Map<string, number>();
  private lastComment = new Map<string, number>();
  private lastReact = new Map<string, number>();
  private doubles = new Map<string, number>();
  private usedMotions = new Set<string>();
  private winner: string | undefined;

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'motion' });
    this.clock.setInterval(() => this.flushLeans(), 125);

    this.onMessage(MsMsg.Hello, (client) => {
      client.send(MsMsg.State, this.snapshot());
      this.sendYou(client);
      client.send(MsMsg.Leans, Object.fromEntries(this.leans));
      if (this.screens.has(client.sessionId)) this.sendLines(client);
    });
    this.onMessage(MsMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(MsMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(MsMsg.Config, (client, c: Partial<MsState['config']> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c) return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(MS_MAX_BOTS, MS_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (c.length === 'short' || c.length === 'long') this.config.length = c.length;
      this.push();
    });
    this.onMessage(MsMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < MS_MIN_PLAYERS) return client.send(MsMsg.Error, { msg: `You need at least ${MS_MIN_PLAYERS} townsfolk. Add some bots!` });
      this.reset();
      this.setPhase('intro', T.intro);
    });
    this.onMessage(MsMsg.Motion, (client, m: { text?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s) this.writeMotion(s, m?.text);
    });
    this.onMessage(MsMsg.Lean, (client, m: { x?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      const x = Number(m?.x);
      if (s && Number.isFinite(x)) this.lean(s, x);
    });
    this.onMessage(MsMsg.Comment, (client, m: { t?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s) this.comment(s, m?.t);
    });
    this.onMessage(MsMsg.Use, (client, m: { id?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && typeof m?.id === 'string') this.useComment(s, m.id);
    });
    this.onMessage(MsMsg.Say, (client, m: { t?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      const d = this.cur();
      const t = cleanText(m?.t, MS_MAX_LINE);
      if (!s || !d || !t || this.phase !== 'debate') return;
      const who = speaker(this.step);
      if (!who || d[who] !== s.id) return;
      const now = Date.now();
      if (now - (this.lastLine.get(s.id) ?? 0) < 1500) return;
      this.lastLine.set(s.id, now);
      this.line = { who: s.id, t, n: ++this.lineN };
      // A typed line makes the bots in the crowd listen a little harder.
      d.pull = Math.min(1.2, d.pull + 0.12);
      this.push();
    });
    this.onMessage(MsMsg.Done, (client) => {
      const s = this.bySession(client.sessionId);
      const d = this.cur();
      const who = speaker(this.step);
      if (!s || !d || this.phase !== 'debate' || !who || d[who] !== s.id) return;
      const at = this.step;
      const wait = Math.max(0, 2500 - (Date.now() - this.stepStart));
      this.later(wait, () => this.phase === 'debate' && this.step === at && this.cur() === d && this.nextStep());
    });
    this.onMessage(MsMsg.Amend, (client, m: { i?: unknown; w?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s) this.amend(s, Number(m?.i), m?.w);
    });
    this.onMessage(MsMsg.React, (client, m: { k?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      const k = Number(m?.k);
      if (!s || this.phase !== 'debate' || !Number.isInteger(k) || k < 0 || k >= REACTIONS.length) return;
      const now = Date.now();
      if (now - (this.lastReact.get(s.id) ?? 0) < 350) return;
      this.lastReact.set(s.id, now);
      this.broadcast(MsMsg.React, { p: s.id, k });
    });
    this.onMessage(MsMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (['intro', 'roundIntro', 'scores'].includes(this.phase)) this.advance();
      else if (this.phase === 'debate' && ['matchup', 'switch', 'verdict'].includes(this.step)) this.nextStep();
    });
    this.onMessage(MsMsg.Claim, (client, m: { id?: unknown } | undefined) => {
      const w = this.waiting.get(client.sessionId);
      const seat = typeof m?.id === 'string' ? this.byId(m.id) : undefined;
      if (!w || !seat) return;
      if (seat.bot || seat.connected) return client.send(MsMsg.Error, { msg: 'Someone just took that seat. Pick another.' });
      this.waiting.delete(client.sessionId);
      this.seatClient(seat, client, w.pid);
    });
    this.onMessage(MsMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.seats = this.seats.filter((s) => s.bot || s.connected);
      for (const s of this.seats) Object.assign(s, { score: 0, done: false });
      this.syncBots();
      this.winner = undefined;
      for (const [session, w] of [...this.waiting]) {
        const c = this.clients.find((x) => x.sessionId === session);
        if (!c) continue;
        try { this.newcomer(c, w.name, w.avatar, w.pid); this.waiting.delete(session); } catch (e) { c.send(MsMsg.Error, { msg: (e as Error).message }); }
      }
      this.setPhase('lobby', 0);
    });
  }

  private reset(): void {
    for (const s of this.seats) Object.assign(s, { score: 0, done: false });
    this.round = 0;
    this.winner = undefined;
    this.doubles.clear();
    this.usedMotions.clear();
    this.clearRound();
  }

  private clearRound(): void {
    this.motions.clear();
    this.debates = [];
    this.dIdx = 0;
    this.line = undefined;
    this.leans.clear();
    this.leansDirty = true;
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: MsJoin): void {
    if (o?.version !== MS_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
    if (o.role === 'screen') {
      this.screens.add(client.sessionId);
      this.push();
      return;
    }
    const name = cleanName(o.name);
    const pid = cleanPid(o.pid);
    const same = (s: Seat) => s.name.toLowerCase() === name.toLowerCase();
    // Same phone: its seat back. If the old connection hasn't dropped yet (a phone that went to sleep), this one replaces it.
    const mine = pid ? this.seats.find((s) => !s.bot && s.pid === pid && (!s.connected || same(s))) : undefined;
    if (mine) {
      if (mine.connected) this.clients.find((c) => c.sessionId === mine.session)?.leave(4004, 'You joined from another tab.');
      return this.seatClient(mine, client, pid);
    }
    const away = this.seats.find((s) => !s.bot && !s.connected && same(s));
    if (away) return this.seatClient(away, client, pid);
    if (this.seats.some(same)) throw new ServerError(4001, `Someone here is already called ${name}. Pick another name.`);
    if (this.phase !== 'lobby') {
      // Mid-show: a newcomer can take over the seat of anyone who left.
      if (!this.seats.some((s) => !s.bot && !s.connected)) throw new ServerError(4002, 'This meeting already started and every seat is taken. Catch the next one!');
      this.waiting.set(client.sessionId, { pid, name, avatar: o.avatar });
      return;
    }
    this.newcomer(client, name, o.avatar, pid);
  }

  private seatClient(seat: Seat, client: Client, pid: string): void {
    seat.session = client.sessionId;
    seat.connected = true;
    if (pid) seat.pid = pid;
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    this.push();
  }

  private newcomer(client: Client, name: string, av: unknown, pid: string): void {
    if (this.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new ServerError(4001, `Someone here is already called ${name}. Pick another name.`);
    if (this.humans().length >= MS_MAX_PLAYERS) throw new ServerError(4003, 'The hall is full (8 townsfolk).');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof av === 'number' && av >= 0 && av < 8 && !taken.has(av) ? Math.floor(av) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    if (this.seats.length >= MS_MAX_PLAYERS) {
      const bot = [...this.seats].reverse().find((s) => s.bot);
      if (bot) { this.seats = this.seats.filter((s) => s !== bot); this.config.bots = Math.max(0, this.config.bots - 1); }
    }
    const seat = this.newSeat(`p${this.nextKey++}`, client.sessionId, name, avatar, false);
    seat.pid = pid;
    this.seats.push(seat);
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    this.push();
  }

  private newSeat(id: string, session: string, name: string, avatar: number, bot: boolean): Seat {
    return { id, session, pid: '', name, avatar, score: 0, connected: true, bot, vip: false, done: false };
  }

  override onLeave(client: Client): void {
    if (this.screens.delete(client.sessionId)) return this.push();
    if (this.waiting.delete(client.sessionId)) return;
    const seat = this.bySession(client.sessionId);
    if (!seat) return;
    seat.session = '';
    seat.connected = false;
    if (this.phase === 'lobby') {
      this.seats = this.seats.filter((s) => s !== seat);
      this.syncBots();
    }
    if (seat.vip) { seat.vip = false; this.pickVip(); }
    this.push();
    this.checkDone();
  }

  override onDispose(): void {
    this.clearTimers();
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

  private byId(id: string | undefined): Seat | undefined {
    return id ? this.seats.find((s) => s.id === id) : undefined;
  }

  private humans(): Seat[] {
    return this.seats.filter((s) => !s.bot);
  }

  private active = (s: Seat) => s.bot || s.connected;

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, MS_MAX_PLAYERS - this.humans().length));
    this.config.bots = want;
    let bots = this.seats.filter((s) => s.bot);
    while (bots.length > want) {
      const b = bots.pop()!;
      this.seats = this.seats.filter((s) => s !== b);
    }
    const names = BOT_NAMES.filter((n) => !this.seats.some((s) => s.name === n));
    while (bots.length < want) {
      const taken = new Set(this.seats.map((s) => s.avatar));
      const avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
      this.seats.push(this.newSeat(`p${this.nextKey++}`, '', names.splice(Math.floor(Math.random() * names.length), 1)[0] ?? `Bot ${bots.length + 1}`, avatar, true));
      bots = this.seats.filter((s) => s.bot);
    }
  }

  // ------------------------------------------------------------------ flow

  private rounds = () => (this.config.length === 'long' ? 3 : 2);
  private isFinal = () => this.round >= this.rounds();

  private clearTimers(): void {
    this.timer?.clear();
    for (const t of this.extra) t.clear();
    this.extra = [];
  }

  private later(ms: number, f: () => void): void {
    this.extra.push(this.clock.setTimeout(f, ms * SPEED));
  }

  private setPhase(p: MsPhase, ms: number): void {
    this.clearTimers();
    this.phase = p;
    for (const s of this.seats) s.done = false;
    this.arm(ms);
    this.push();
  }

  private arm(ms: number): void {
    this.timer?.clear();
    ms *= SPEED;
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
  }

  private advance(): void {
    switch (this.phase) {
      case 'intro': return this.roundIntro(1);
      case 'roundIntro': return this.startWrite();
      case 'write': return this.finishWrite();
      case 'debate': return this.nextStep();
      case 'scores': return this.roundIntro(this.round + 1);
    }
  }

  private checkDone(): void {
    if (this.phase !== 'write') return;
    if (this.seats.filter(this.active).every((s) => this.motions.has(s.id))) this.later(800, () => this.phase === 'write' && this.advance());
  }

  private roundIntro(r: number): void {
    this.round = r;
    this.clearRound();
    this.setPhase('roundIntro', T.roundIntro);
  }

  // ------------------------------------------------------------------ motions

  private startWrite(): void {
    this.setPhase('write', T.write);
    const bots = this.seats.filter((s) => s.bot);
    if (!bots.length) return;
    let smart: string[] | null = null;
    void smartMotions(bots.length, [...this.usedMotions]).then((r) => { smart = r; });
    bots.forEach((b, i) => this.later(rnd(T.write * 0.15, T.write * 0.45), () => {
      if (this.phase !== 'write') return;
      this.writeMotion(b, smart?.[i] ?? this.houseMotion());
    }));
  }

  private houseMotion(): string {
    const fresh = HOUSE_MOTIONS.filter((m) => !this.usedMotions.has(m) && ![...this.motions.values()].includes(m));
    return pick(fresh.length ? fresh : HOUSE_MOTIONS);
  }

  private writeMotion(s: Seat, raw: unknown): void {
    const t = cleanText(raw, MS_MAX_MOTION).replace(/[.]+$/, '');
    if (this.phase !== 'write' || this.motions.has(s.id) || words(t).length < 2) return;
    this.motions.set(s.id, t);
    s.done = true;
    this.push();
    this.checkDone();
  }

  private finishWrite(): void {
    // Pairs: everyone debates once; with an odd count, one player (who's doubled the least) goes twice.
    const order = shuffled(this.seats);
    const pairs: Array<[Seat, Seat]> = [];
    for (let i = 0; i + 1 < order.length; i += 2) pairs.push([order[i]!, order[i + 1]!]);
    if (order.length % 2) {
      const last = order[order.length - 1]!;
      const low = Math.min(...order.slice(0, -1).map((s) => this.doubles.get(s.id) ?? 0));
      const twice = pick(order.slice(0, -1).filter((s) => (this.doubles.get(s.id) ?? 0) === low));
      this.doubles.set(twice.id, low + 1);
      pairs.push([last, twice]);
    }
    // Each pair debates a motion neither of them wrote (a player's own, if there is one, else the house's).
    const pool = shuffled([...this.motions].map(([by, text]) => ({ by, text })));
    this.debates = pairs.map(([a, b]) => {
      const k = pool.findIndex((m) => m.by !== a.id && m.by !== b.id);
      const m = k >= 0 ? pool.splice(k, 1)[0]! : { by: '', text: this.houseMotion() };
      this.usedMotions.add(m.text);
      const [pro, con] = Math.random() < 0.5 ? [a, b] : [b, a];
      return {
        motion: m.text, by: m.by, pro: pro.id, con: con.id, comments: [], said: {}, lines: {}, amends: new Map(), swing: {}, bonus: {}, speechStart: 0, bias: new Map(), pull: 0.6,
      };
    });
    this.dIdx = 0;
    this.phase = 'debate';
    this.startDebate();
  }

  // ------------------------------------------------------------------ debates

  private cur(): Debate | undefined {
    return this.phase === 'debate' ? this.debates[this.dIdx] : undefined;
  }

  private debaters(d: Debate): Set<string> {
    return new Set([d.pro, d.con]);
  }

  private spectators(d: Debate): Seat[] {
    return this.seats.filter((s) => !this.debaters(d).has(s.id));
  }

  /** Bots and anyone who isn't here get their speeches written for them. */
  private needsSpeech(id: string): boolean {
    const s = this.byId(id);
    return !s || s.bot || !s.connected;
  }

  private startDebate(): void {
    const d = this.debates[this.dIdx]!;
    this.leans.clear();
    for (const s of this.spectators(d)) {
      if (s.bot) d.bias.set(s.id, rnd(-0.45, 0.45));
      this.leans.set(s.id, s.bot ? rnd(-0.12, 0.12) : 0);
      this.left.set(s.id, MS_COMMENTS_EACH);
    }
    this.leansDirty = true;
    this.lastLine.clear();
    const need = { pro: this.needsSpeech(d.pro), con: this.needsSpeech(d.con) };
    const botCrowd = this.spectators(d).filter((s) => s.bot).length;
    // House speeches stand by (so the screen can voice them early); Claude's replace them if they come in time.
    if (need.pro) d.lines.pro = houseSpeech('pro', false, d.motion);
    if (need.con) d.lines.con = houseSpeech('con', false, d.motion);
    if (need.pro || need.con || botCrowd) {
      d.brain = undefined;
      void smartDebate(d.motion, need, botCrowd * 2 + 2).then((r) => {
        d.brain = r;
        if (this.debates[this.dIdx] !== d) return;
        const at = ORDER.indexOf(this.step);
        if (r?.pro && at < ORDER.indexOf('pro')) d.lines.pro = r.pro;
        if (r?.con && at < ORDER.indexOf('con')) d.lines.con = r.con;
        this.sendLines();
      });
    } else d.brain = null;
    this.setStep('matchup');
    this.sendLines();
    // The bot crowd heckles now and then.
    for (const b of this.spectators(d).filter((s) => s.bot)) {
      const n = Math.random() < 0.5 ? 1 : 2;
      for (let k = 0; k < n; k++) {
        const at = rnd(STEP_MS.matchup * 0.6, STEP_MS.matchup + STEP_MS.pro + STEP_MS.con + STEP_MS.amend + STEP_MS.switch + STEP_MS.proR) * 0.8;
        this.later(at, () => {
          if (this.cur() !== d || ['vote', 'verdict'].includes(this.step)) return;
          // Claude's heckles are used up one by one; the house's can repeat.
          const smart = d.brain?.heckles ?? [];
          const t = smart.length ? smart.splice(Math.floor(Math.random() * smart.length), 1)[0] : pick(HOUSE_HECKLES);
          this.comment(b, t || pick(HOUSE_HECKLES));
        });
      }
    }
    this.botCrowd(d);
  }

  /** The bots on the floor drift toward whoever's talking, as convinced as that speech is. */
  private botCrowd(d: Debate): void {
    const tick = () => {
      if (this.cur() !== d || this.step === 'verdict') return;
      const who = speaker(this.step);
      for (const s of this.spectators(d).filter((x) => x.bot)) {
        const bias = d.bias.get(s.id) ?? 0;
        const x = this.leans.get(s.id) ?? 0;
        const toward = who === 'pro' ? -1 : who === 'con' ? 1 : 0;
        const target = clamp(bias + toward * d.pull * rnd(0.3, 0.9));
        const next = clamp(x + (target - x) * (who ? 0.22 : 0.08) + rnd(-0.06, 0.06));
        this.leans.set(s.id, Math.round(next * 100) / 100);
        this.leansDirty = true;
        // Once in a while a bot changes its mind about the whole thing.
        if (Math.random() < 0.03) d.bias.set(s.id, clamp(bias + rnd(-0.3, 0.3)));
      }
      this.later(rnd(700, 1300), tick);
    };
    this.later(1000, tick);
  }

  private setStep(st: Step): void {
    const d = this.debates[this.dIdx]!;
    this.clearStepTimers();
    this.step = st;
    this.stepStart = Date.now();
    for (const s of this.seats) s.done = false;
    this.line = undefined;
    const who = speaker(st);
    let ms = STEP_MS[st];
    if (who) {
      d.speechStart = this.count(d, who);
      d.pull = rnd(0.35, 0.95);
      const id = d[who];
      if (this.needsSpeech(id)) {
        const rebuttal = st === 'proR' || st === 'conR';
        const text = d.lines[st as 'pro'] || houseSpeech(who, rebuttal, d.motion);
        if (!rebuttal) d.said[who] = text;
        this.line = { who: id, t: text, n: ++this.lineN };
        ms = Math.min(ms, Math.max(9000, words(text).length * 400 + 3500));
        // A bot in the middle of a speech throws a heckle back at the crowd now and then.
        const ammo = d.comments.filter((c) => !c.used && c.p !== id);
        if (this.byId(id)?.bot && ammo.length && Math.random() < 0.45) this.later(rnd(2000, ms * 0.6), () => this.cur() === d && this.step === st && this.useComment(this.byId(id)!, pick(ammo).id));
      }
    }
    if (st === 'amend') this.startAmend(d);
    if (st === 'switch') this.doSwitch(d);
    if (st === 'verdict') this.verdict(d);
    this.arm(ms);
    this.push();
  }

  private stepTimers: Array<{ clear(): void }> = [];
  private clearStepTimers(): void {
    for (const t of this.stepTimers) t.clear();
    this.stepTimers = [];
  }

  private nextStep(): void {
    const d = this.cur();
    if (!d) return;
    const who = speaker(this.step);
    if (who) {
      const gained = Math.max(0, this.count(d, who) - d.speechStart);
      d.swing[d[who]] = (d.swing[d[who]] ?? 0) + gained;
    }
    const i = ORDER.indexOf(this.step);
    if (i + 1 < ORDER.length) return this.setStep(ORDER[i + 1]!);
    // Next debate, or the end of the round.
    if (this.dIdx + 1 < this.debates.length) {
      this.dIdx++;
      this.clearTimers();
      return this.startDebate();
    }
    this.leans.clear();
    this.leansDirty = true;
    if (this.isFinal()) return this.podium();
    this.setPhase('scores', T.scores);
  }

  private count(_d: Debate, side: 'pro' | 'con'): number {
    let n = 0;
    for (const x of this.leans.values()) if (sideOf(x) === side) n++;
    return n;
  }

  // ------------------------------------------------------------------ the floor

  private lean(s: Seat, x: number): void {
    const d = this.cur();
    if (!d || this.debaters(d).has(s.id) || this.step === 'verdict') return;
    this.leans.set(s.id, Math.round(clamp(x) * 100) / 100);
    this.leansDirty = true;
  }

  private flushLeans(): void {
    if (!this.leansDirty) return;
    this.leansDirty = false;
    this.broadcast(MsMsg.Leans, Object.fromEntries(this.leans));
  }

  private comment(s: Seat, raw: unknown): void {
    const d = this.cur();
    const t = cleanText(raw, MS_MAX_COMMENT);
    if (!d || !t || this.debaters(d).has(s.id) || ['vote', 'verdict'].includes(this.step)) return;
    const left = this.left.get(s.id) ?? 0;
    const now = Date.now();
    if (left <= 0 || now - (this.lastComment.get(s.id) ?? 0) < 2500) return;
    this.left.set(s.id, left - 1);
    this.lastComment.set(s.id, now);
    d.comments.push({ id: `c${this.nextId++}`, p: s.id, t });
    if (d.comments.length > 40) d.comments.shift();
    this.push();
  }

  private useComment(s: Seat, id: string): void {
    const d = this.cur();
    const c = d?.comments.find((x) => x.id === id);
    if (!d || !c || c.used || !this.debaters(d).has(s.id) || this.step === 'verdict' || c.p === s.id) return;
    c.used = s.id;
    d.bonus[c.p] = (d.bonus[c.p] ?? 0) + PTS.ammo;
    // Firing the crowd's words back at them lands.
    d.pull = Math.min(1.2, d.pull + 0.15);
    this.push();
  }

  private startAmend(d: Debate): void {
    d.amends.clear();
    const bots = this.spectators(d).filter((s) => s.bot);
    for (const [k, b] of bots.entries()) {
      this.stepTimers.push(this.clock.setTimeout(() => {
        if (this.cur() !== d || this.step !== 'amend') return;
        const a = k === 0 && d.brain?.amend ? d.brain.amend : houseAmend(d.motion);
        this.amend(b, a.i, a.w);
      }, rnd(3000, STEP_MS.amend * 0.7) * SPEED));
    }
  }

  private amend(s: Seat, i: number, raw: unknown): void {
    const d = this.cur();
    const w = cleanWord(raw);
    if (!d || this.step !== 'amend' || this.debaters(d).has(s.id) || d.amends.has(s.id)) return;
    const ws = words(d.motion);
    if (!Number.isInteger(i) || i < 0 || i >= ws.length || !w || w.toLowerCase() === bare(ws[i]!).toLowerCase()) return;
    d.amends.set(s.id, { i, w });
    s.done = true;
    this.push();
    // Everybody on the floor has proposed: get on with it.
    if (this.spectators(d).filter(this.active).every((x) => d.amends.has(x.id))) {
      this.stepTimers.push(this.clock.setTimeout(() => this.cur() === d && this.step === 'amend' && this.nextStep(), 1200 * SPEED));
    }
  }

  /** The Mayor picks one amendment off the floor (a human's, where there is one). */
  private doSwitch(d: Debate): void {
    const all = [...d.amends].map(([by, a]) => ({ by, ...a }));
    const humans = all.filter((a) => !this.byId(a.by)?.bot);
    const chosen = humans.length ? pick(humans) : all.length ? pick(all) : { by: '', ...houseAmend(d.motion) };
    const old = bare(words(d.motion)[chosen.i] ?? '');
    d.original = d.motion;
    d.motion = swapWord(d.motion, chosen.i, chosen.w);
    d.amended = { i: chosen.i, w: chosen.w, old, by: chosen.by };
    if (chosen.by) d.bonus[chosen.by] = (d.bonus[chosen.by] ?? 0) + PTS.amend;
    const need = { pro: this.needsSpeech(d.pro), con: this.needsSpeech(d.con) };
    if (need.pro) d.lines.proR = houseSpeech('pro', true, d.motion);
    if (need.con) d.lines.conR = houseSpeech('con', true, d.motion);
    this.sendLines();
    void smartRebuttals(d.motion, d.original, need, d.said).then((r) => {
      if (this.debates[this.dIdx] !== d) return;
      const at = ORDER.indexOf(this.step);
      if (r?.pro && at < ORDER.indexOf('proR')) d.lines.proR = r.pro;
      if (r?.con && at < ORDER.indexOf('conR')) d.lines.conR = r.con;
      this.sendLines();
    });
  }

  private verdict(d: Debate): void {
    const mult = this.round;
    const votes: MsResult['votes'] = {};
    let pro = 0, con = 0, undecided = 0;
    for (const s of this.spectators(d)) {
      const v = sideOf(this.leans.get(s.id) ?? 0);
      votes[s.id] = v;
      if (v === 'pro') pro++;
      else if (v === 'con') con++;
      else undecided++;
    }
    const winner = pro > con ? d.pro : con > pro ? d.con : '';
    const points: Record<string, number> = {};
    const add = (id: string, n: number) => { if (n) points[id] = (points[id] ?? 0) + n * mult; };
    add(d.pro, pro * PTS.vote + (d.swing[d.pro] ?? 0) * PTS.swing + (winner === d.pro ? PTS.win : winner ? 0 : PTS.win / 2));
    add(d.con, con * PTS.vote + (d.swing[d.con] ?? 0) * PTS.swing + (winner === d.con ? PTS.win : winner ? 0 : PTS.win / 2));
    for (const [id, n] of Object.entries(d.bonus)) add(id, n);
    for (const [id, n] of Object.entries(points)) { const s = this.byId(id); if (s) s.score += n; }
    d.result = { pro, con, undecided, winner, points, swing: { ...d.swing }, votes };
  }

  private podium(): void {
    const ranked = [...this.seats].sort((a, b) => b.score - a.score);
    this.winner = ranked[0]?.id;
    this.setPhase('podium', 0);
  }

  // ------------------------------------------------------------------ state

  /** The bots' speeches for this debate, so the big screen can voice them ahead of time. */
  private sendLines(to?: Client): void {
    const d = this.cur();
    if (!d) return;
    const msg = { lines: Object.entries(d.lines).filter(([, t]) => !!t).map(([k, t]) => ({ t, who: k.startsWith('pro') ? d.pro : d.con })) };
    if (to) return to.send(MsMsg.Lines, msg);
    for (const c of this.clients) if (this.screens.has(c.sessionId)) c.send(MsMsg.Lines, msg);
  }

  private publicDebate(): MsDebate | undefined {
    const d = this.cur();
    if (!d) return undefined;
    const switched = ORDER.indexOf(this.step) >= ORDER.indexOf('switch');
    return {
      idx: this.dIdx,
      total: this.debates.length,
      motion: d.motion,
      by: d.by,
      ...(switched && d.original ? { original: d.original, amended: d.amended } : {}),
      pro: d.pro,
      con: d.con,
      step: this.step,
      ...(this.line ? { line: this.line } : {}),
      comments: d.comments,
      ...(d.result ? { result: d.result } : {}),
    };
  }

  private snapshot(): MsState {
    const debate = this.publicDebate();
    return {
      code: this.roomId,
      phase: this.phase,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, pid: _p, ...p }) => p),
      config: this.config,
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      round: this.round,
      rounds: this.rounds(),
      final: this.round > 0 && this.isFinal(),
      mult: Math.max(1, this.round),
      ...(debate ? { debate } : {}),
      ...(this.winner ? { winner: this.winner } : {}),
    };
  }

  private you(s: Seat): MsYou {
    const d = this.cur();
    const side = d ? (d.pro === s.id ? 'pro' : d.con === s.id ? 'con' : undefined) : undefined;
    return {
      me: s.id,
      ...(this.motions.has(s.id) ? { wrote: this.motions.get(s.id) } : {}),
      ...(side ? { side } : {}),
      ...(d && !side ? { lean: this.leans.get(s.id) ?? 0 } : {}),
      left: d && !side ? this.left.get(s.id) ?? 0 : 0,
      ...(d?.amends.has(s.id) ? { amended: true } : {}),
    };
  }

  private sendYou(client: Client): void {
    const s = this.bySession(client.sessionId);
    if (s) client.send(MsMsg.You, this.you(s));
    else if (this.waiting.has(client.sessionId)) client.send(MsMsg.You, { pending: true, left: 0 } satisfies MsYou);
  }

  private push(): void {
    this.broadcast(MsMsg.State, this.snapshot());
    for (const c of this.clients) this.sendYou(c);
  }
}
