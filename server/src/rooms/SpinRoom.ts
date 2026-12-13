import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, SP_FINAL_ROUND, SP_FREEZE_MS, SP_HAND_MAX, SP_MAX_ASK, SP_MAX_BOTS, SP_MAX_GUESS, SP_MAX_PLAYERS, SP_MAX_ROUNDS,
  SP_MIN_PLAYERS, SP_RAINBOW_PRIZE, SP_RAINBOW_SLOTS, SP_START_SLICES, SP_VERSION, SP_WEDGES, SP_WIN_SCORE, SpMsg,
  angleFor, matches,
  type PowerKind, type QType, type SpEvent, type SpJoin, type SpPhase, type SpPlayer, type SpPoll, type SpPower,
  type SpQuestionView, type SpSpin, type SpState, type SpYou, type Wedge, type WedgeKind,
} from '../../../client/src/spin/protocol';
import { BRUSH_OFFS, STOCK_ASKS, answerSlots, byType, shuffled, type ListQ, type Question } from '../../../client/src/spin/content';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const cleanText = (raw: unknown, max: number) => String(raw ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pickOf = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]!;
const r50 = (n: number) => Math.round(n / 50) * 50;

const T = {
  ask: 50_000, intro: 15_000, roundIntro: 7_000, qIntro: 6_000, reveal: 9_000, tally: 7_000, place: 35_000,
  spinWait: 15_000, payout: 5_500, poll: 12_000, pollShow: 4_000, powerPick: 12_000, power: 20_000, rainbow: 15_000,
  powerResult: 6_500, winnerWait: 15_000, winnerResult: 6_500, oracleWait: 15_000, oracleShow: 10_000,
};
const Q_MS: Record<QType, number> = { pick: 35_000, number: 25_000, match: 40_000, thisthat: 30_000, list: 45_000, taste: 45_000, think: 45_000 };
const CLUE_MS = 8_000;
const BASE_POT = [0, 3000, 4000, 5000, 6000, 7000, 8000];
const ALL_TYPES: QType[] = ['pick', 'number', 'match', 'thisthat', 'list', 'taste', 'think'];
const POWERS: PowerKind[] = ['kingmaker', 'hide', 'swap', 'steal', 'duplicate', 'rainbow'];

interface Seat extends SpPlayer { session: string; skill: number }

/** Per-player progress on the current question. */
interface Prog {
  picks: Set<number>;
  submitted: boolean;
  guess?: number;
  linked: Map<number, number>;
  frozen: number;
  order: number[];
  idx: number;
  right: number;
  lastRight?: boolean;
  found: Set<number>;
  missed: string[];
  solved?: number;
  wrong: string[];
}
const newProg = (): Prog => ({ picks: new Set(), submitted: false, linked: new Map(), frozen: 0, order: [], idx: 0, right: 0, found: new Set(), missed: [], wrong: [] });

interface Live {
  q: Question;
  type: QType;
  no: number;
  start: number;
  options?: string[]; // pick (shuffled)
  correct?: number[]; // pick
  right?: string[]; // match: shuffled right column
  pairs?: number[]; // match: left i → index in right
  prog: Map<string, Prog>;
}

type PollKind = 'meter' | 'fewest' | 'leaderTax' | 'double' | 'shuffle' | 'everyone';
const POLL_TEXT: Record<PollKind, string> = {
  meter: 'Add one more spin to this round',
  fewest: 'Give 1,500 to whoever has the fewest points',
  leaderTax: 'The leader pays 1,500 to last place',
  double: 'Double the next pot',
  shuffle: 'Shuffle the special wedges',
  everyone: '500 for everyone except the spinner',
};

/**
 * Spinnacle: ask the Gyro → rounds of (3 trivia questions → slices → place → spins) → Winner Wheel at
 * 20,000 → the Gyro answers the champion's question. Answers stay on the server until the reveal;
 * each phone gets its own progress through `sp:you`.
 */
export class SpinRoom extends Room {
  override maxClients = SP_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config: SpState['config'] = { bots: 0, ownQuestions: true };
  private phase: SpPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private extra: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private round = 0;
  private types: QType[] = [];
  private used = new Set<Question>();
  private live: Live | null = null;
  private reveal: SpQuestionView['answer'] | undefined;
  private wheel: Wedge[] = [];
  private angle = 0;
  private spin: SpSpin | undefined;
  private pot = 0;
  private meter = { done: 0, total: 0 };
  private order: string[] = [];
  private spinner: string | undefined;
  private event: SpEvent | undefined;
  private poll: (SpPoll & { kinds: PollKind[] }) | undefined;
  private power: SpPower | undefined;
  private rainbowEnd = 0;
  private winner: SpState['winner'];
  private oracle: SpState['oracle'];
  private asks = new Map<string, string>();
  private champion: string | undefined;
  private powerUsed = false;
  private doubleNext = false;
  private pending: { poll: boolean; power: string | null } = { poll: false, power: null };
  private lastTry = new Map<string, number>();
  private landed = -1;

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'spinnacle' });

    this.onMessage(SpMsg.Hello, (client) => { client.send(SpMsg.State, this.snapshot()); this.sendYou(this.bySession(client.sessionId)); });
    this.onMessage(SpMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(SpMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(SpMsg.Config, (client, c: Partial<SpState['config']> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c) return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(SP_MAX_BOTS, SP_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (typeof c.ownQuestions === 'boolean') this.config.ownQuestions = c.ownQuestions;
      this.push();
    });
    this.onMessage(SpMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < SP_MIN_PLAYERS) return client.send(SpMsg.Error, { msg: `You need at least ${SP_MIN_PLAYERS} players. Add some bots!` });
      this.reset();
      this.startAsk();
    });
    this.onMessage(SpMsg.Ask, (client, m: { q?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || this.phase !== 'ask') return;
      let q = cleanText(m?.q, SP_MAX_ASK);
      if (!q) return;
      if (!/[?!.]$/.test(q)) q += '?';
      this.asks.set(s.id, q);
      s.done = true;
      this.sendYou(s);
      this.push();
      this.checkDone();
    });
    this.onMessage(SpMsg.Answer, (client, m: Record<string, unknown> | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && m && this.phase === 'question') this.answer(s, m);
    });
    this.onMessage(SpMsg.Place, (client, m: { wedge?: unknown; delta?: unknown; power?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || !m || this.phase !== 'place') return;
      if (typeof m.power === 'number') this.placePower(s, m.power);
      else if (typeof m.wedge === 'number') this.place(s, m.wedge, m.delta === -1 ? -1 : 1);
    });
    this.onMessage(SpMsg.Ready, (client) => {
      const s = this.bySession(client.sessionId);
      if (!s) return;
      if (this.phase === 'place' || (this.phase === 'question' && (this.live?.type === 'list' || this.live?.type === 'taste'))) {
        s.done = true;
        this.push();
        this.checkDone();
      }
    });
    this.onMessage(SpMsg.Spin, (client, m: { power?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      const p = typeof m?.power === 'number' && Number.isFinite(m.power) ? Math.max(0.1, Math.min(1, m.power)) : 0.5;
      if (s) this.spinFor(s, p);
    });
    this.onMessage(SpMsg.Vote, (client, m: { option?: unknown; player?: unknown; wedge?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && m) this.vote(s, m);
    });
    this.onMessage(SpMsg.Power, (client, m: Record<string, unknown> | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && m) this.powerMsg(s, m);
    });
    this.onMessage(SpMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (['intro', 'roundIntro', 'qIntro', 'reveal', 'tally', 'payout', 'powerResult', 'winnerResult'].includes(this.phase)) this.advance();
    });
    // Tests only (SP_DEBUG=1): fire a given power for the asking player during a spin turn.
    if (process.env.SP_DEBUG) this.onMessage('sp:debug', (client, m: { power?: PowerKind; win?: boolean } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && this.phase === 'spinWait' && m?.win) { this.champion = s.id; return this.startOracle(); }
      if (!s || this.phase !== 'spinWait' || !m?.power || !POWERS.includes(m.power)) return;
      this.startPowerPick(s.id, [m.power]);
    });
    this.onMessage(SpMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.seats = this.seats.filter((s) => s.bot || s.connected);
      this.syncBots();
      this.reset();
      this.setPhase('lobby', 0);
    });
  }

  private reset(): void {
    for (const s of this.seats) Object.assign(s, { score: 0, done: false, hand: 0, earned: 0, power: false, qpts: 0, tries: 0 });
    this.round = 0;
    this.used.clear();
    this.live = null;
    this.reveal = undefined;
    this.wheel = this.layout();
    this.angle = 0;
    this.spin = undefined;
    this.pot = 0;
    this.meter = { done: 0, total: 0 };
    this.spinner = undefined;
    this.event = undefined;
    this.poll = undefined;
    this.power = undefined;
    this.winner = undefined;
    this.oracle = undefined;
    this.asks.clear();
    this.champion = undefined;
    this.powerUsed = false;
    this.doubleNext = false;
    this.pending = { poll: false, power: null };
    this.lastTry.clear();
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: SpJoin): void {
    if (o?.version !== SP_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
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
    if (this.humans().length >= SP_MAX_PLAYERS) throw new ServerError(4003, 'This game is full (8 players).');
    if (this.phase !== 'lobby') throw new ServerError(4002, 'This game already started. Catch the next one!');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof o.avatar === 'number' && o.avatar >= 0 && o.avatar < 8 && !taken.has(o.avatar) ? Math.floor(o.avatar) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    if (this.seats.length >= SP_MAX_PLAYERS) {
      const bot = [...this.seats].reverse().find((s) => s.bot);
      if (bot) { this.seats = this.seats.filter((s) => s !== bot); this.config.bots = Math.max(0, this.config.bots - 1); }
    }
    this.seats.push(this.newSeat(`p${this.nextKey++}`, client.sessionId, name, avatar, false));
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    this.push();
  }

  private newSeat(id: string, session: string, name: string, avatar: number, bot: boolean): Seat {
    return { id, session, name, avatar, score: 0, connected: true, bot, vip: false, done: false, hand: 0, earned: 0, power: false, qpts: 0, tries: 0, skill: rnd(0.45, 0.85) };
  }

  override onLeave(client: Client): void {
    if (this.screens.delete(client.sessionId)) return this.push();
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
    const want = Math.max(0, Math.min(this.config.bots, SP_MAX_PLAYERS - this.humans().length));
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

  private clearTimers(): void {
    this.timer?.clear();
    for (const t of this.extra) t.clear();
    this.extra = [];
  }

  private later(ms: number, f: () => void): void {
    this.extra.push(this.clock.setTimeout(f, ms));
  }

  private setPhase(p: SpPhase, ms: number): void {
    this.clearTimers();
    this.phase = p;
    for (const s of this.seats) s.done = false;
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private advance(): void {
    switch (this.phase) {
      case 'ask': return this.finishAsk();
      case 'intro': return this.startRound();
      case 'roundIntro': return this.startQIntro();
      case 'qIntro': return this.startQuestion();
      case 'question': return this.finishQuestion();
      case 'reveal': return this.live && this.live.no < 3 ? this.startQIntro() : this.startTally();
      case 'tally': return this.startPlace();
      case 'place': return this.finishPlace();
      case 'spinWait': return this.spinFor(this.byId(this.spinner)!, rnd(0.3, 0.8), true);
      case 'spinning': return this.land();
      case 'payout': return this.next();
      case 'poll': return this.poll?.result === undefined ? this.closePoll() : this.next();
      case 'powerPick': return this.choosePower(this.power!.offers ? pickOf(this.power!.offers) : 'swap');
      case 'power': return this.resolvePower();
      case 'powerResult': return this.next();
      case 'winnerWait': return this.spinFor(this.byId(this.winner?.player)!, rnd(0.3, 0.8), true);
      case 'winnerSpin': return this.winnerLanded();
      case 'winnerResult': return this.winner?.won ? this.startOracle() : this.next();
      case 'oracle': return this.oracle?.answer ? this.startPodium() : this.spinFor(this.byId(this.oracle?.player)!, rnd(0.3, 0.8), true);
    }
  }

  private checkDone(): void {
    const act = this.seats.filter(this.active);
    let done = false;
    if (this.phase === 'ask') done = this.humans().filter((s) => s.connected).every((s) => s.done);
    if (this.phase === 'question') done = act.every((s) => s.done);
    if (this.phase === 'place') done = act.every((s) => s.done);
    if (done) {
      const p = this.phase;
      this.later(700, () => this.phase === p && this.advance());
    }
  }

  // ------------------------------------------------------------------ ask the Gyro

  private startAsk(): void {
    for (const b of this.seats.filter((s) => s.bot)) this.asks.set(b.id, pickOf(STOCK_ASKS));
    if (!this.config.ownQuestions) return this.finishAsk();
    this.setPhase('ask', T.ask);
    for (const b of this.seats.filter((s) => s.bot)) b.done = true;
    this.push();
  }

  private finishAsk(): void {
    const left = shuffled(STOCK_ASKS.filter((q) => ![...this.asks.values()].includes(q)));
    for (const s of this.seats) if (!this.asks.has(s.id)) this.asks.set(s.id, left.pop() ?? pickOf(STOCK_ASKS));
    for (const s of this.seats) this.sendYou(s);
    this.setPhase('intro', T.intro);
  }

  // ------------------------------------------------------------------ rounds and questions

  private startRound(): void {
    this.round++;
    for (const s of this.seats) Object.assign(s, { hand: SP_START_SLICES, earned: 0, power: false, qpts: 0 });
    // Three different kinds of question each round, favouring kinds not seen lately.
    const seen = new Set(this.types.slice(-4));
    this.types = [...shuffled(ALL_TYPES.filter((t) => !seen.has(t))), ...shuffled(ALL_TYPES.filter((t) => seen.has(t)))].slice(0, 3);
    this.live = null;
    this.setPhase('roundIntro', T.roundIntro);
  }

  private get final(): boolean {
    return this.round >= SP_FINAL_ROUND;
  }

  private startQIntro(): void {
    const no = (this.live?.no ?? 0) + 1;
    const type = this.types[no - 1]!;
    let pool = byType(type).filter((q) => !this.used.has(q));
    if (!pool.length) { for (const q of byType(type)) this.used.delete(q); pool = byType(type); }
    const q = pickOf(pool);
    this.used.add(q);
    const live: Live = { q, type, no, start: 0, prog: new Map() };
    if (q.type === 'pick') {
      const right = shuffled(q.right).slice(0, Math.min(q.right.length, 7));
      const opts = shuffled([...right, ...shuffled(q.wrong).slice(0, 12 - right.length)]);
      live.options = opts;
      live.correct = opts.map((o, i) => (right.includes(o) ? i : -1)).filter((i) => i >= 0);
    }
    if (q.type === 'match') {
      const rights = shuffled(q.pairs.map((p) => p[1]));
      live.right = rights;
      live.pairs = q.pairs.map((p) => rights.indexOf(p[1]));
    }
    this.live = live;
    this.reveal = undefined;
    for (const s of this.seats) s.qpts = 0;
    this.setPhase('qIntro', T.qIntro);
  }

  private startQuestion(): void {
    const L = this.live!;
    L.start = Date.now();
    for (const s of this.seats) {
      const p = newProg();
      if (L.q.type === 'thisthat') p.order = shuffled(L.q.items.map((_, i) => i));
      L.prog.set(s.id, p);
    }
    this.setPhase('question', Q_MS[L.type]);
    if (L.q.type === 'think') for (let i = 1; i < 5; i++) this.later(i * CLUE_MS, () => this.push());
    for (const s of this.seats) this.sendYou(s);
    for (const b of this.seats.filter((s) => s.bot)) this.botAnswer(b);
  }

  private cluesShown(): number {
    const L = this.live;
    if (!L || L.q.type !== 'think') return 0;
    if (this.phase !== 'question') return 5;
    return Math.min(5, 1 + Math.floor((Date.now() - L.start) / CLUE_MS));
  }

  private answer(s: Seat, m: Record<string, unknown>): void {
    const L = this.live!;
    const p = L.prog.get(s.id);
    if (!p || s.done) return;
    const q = L.q;
    const now = Date.now();
    switch (q.type) {
      case 'pick': {
        if (typeof m.toggle === 'number' && m.toggle >= 0 && m.toggle < 12) {
          const i = Math.floor(m.toggle);
          if (p.picks.has(i)) p.picks.delete(i); else p.picks.add(i);
        }
        if (Array.isArray(m.picks)) p.picks = new Set(m.picks.filter((x): x is number => typeof x === 'number' && x >= 0 && x < 12).map(Math.floor));
        if (m.submit === true) { p.submitted = true; s.done = true; }
        break;
      }
      case 'number': {
        const v = Number(m.guess);
        if (!Number.isFinite(v)) return;
        p.guess = Math.max(0, Math.min(99_999, Math.round(v)));
        s.done = true;
        break;
      }
      case 'match': {
        const l = Number(m.left), r = Number(m.right);
        if (now < p.frozen || !Number.isInteger(l) || !Number.isInteger(r) || l < 0 || l >= 6 || r < 0 || r >= 6) return;
        if (p.linked.has(l) || [...p.linked.values()].includes(r)) return;
        if (L.pairs![l] === r) { p.linked.set(l, r); p.lastRight = true; } else { p.frozen = now + SP_FREEZE_MS; p.lastRight = false; }
        if (p.linked.size >= 6) s.done = true;
        break;
      }
      case 'thisthat': {
        const bin = Number(m.bin);
        if (now < p.frozen || (bin !== 0 && bin !== 1) || p.idx >= p.order.length) return;
        const item = q.items[p.order[p.idx]!]!;
        if (item[1] === bin) { p.right++; p.lastRight = true; } else { p.frozen = now + SP_FREEZE_MS; p.lastRight = false; }
        p.idx++;
        if (p.idx >= p.order.length) s.done = true;
        break;
      }
      case 'list':
      case 'taste': {
        const g = cleanText(m.guess, SP_MAX_GUESS);
        if (!g) return;
        const i = q.answers.findIndex((sp) => matches(g, sp));
        if (i >= 0) { if (p.found.has(i)) return; p.found.add(i); p.lastRight = true; } else {
          if (p.missed.length < 30) p.missed.push(g);
          p.lastRight = false;
        }
        if (p.found.size >= q.answers.length) s.done = true;
        break;
      }
      case 'think': {
        const g = cleanText(m.guess, SP_MAX_GUESS);
        if (!g || p.solved) return;
        if (matches(g, q.answer)) { p.solved = this.cluesShown(); s.done = true; } else if (p.wrong.length < 20) p.wrong.push(g);
        break;
      }
    }
    this.sendYou(s);
    this.push();
    this.checkDone();
  }

  private finishQuestion(): void {
    const L = this.live!;
    const q = L.q;
    const act = this.seats;
    const pts = new Map<string, number>();
    const ans: NonNullable<SpQuestionView['answer']> = {};
    if (q.type === 'pick') {
      const right = new Set(L.correct);
      for (const s of act) {
        const p = L.prog.get(s.id)!;
        let n = 0;
        for (const i of p.picks) n += right.has(i) ? 1 : -1;
        pts.set(s.id, Math.max(0, n));
      }
      ans.correct = L.correct;
    }
    if (q.type === 'number') {
      const g: Record<string, number> = {};
      const dist = act.map((s) => ({ s, d: L.prog.get(s.id)!.guess === undefined ? Infinity : Math.abs(L.prog.get(s.id)!.guess! - q.value) }));
      const ds = [...new Set(dist.filter((x) => x.d < Infinity).map((x) => x.d))].sort((a, b) => a - b);
      for (const { s, d } of dist) {
        if (L.prog.get(s.id)!.guess !== undefined) g[s.id] = L.prog.get(s.id)!.guess!;
        pts.set(s.id, d === Infinity ? 0 : Math.max(1, 5 - ds.indexOf(d)) + (d === 0 ? 2 : 0));
      }
      ans.value = q.value;
      ans.guesses = g;
    }
    if (q.type === 'match') {
      for (const s of act) pts.set(s.id, L.prog.get(s.id)!.linked.size);
      ans.pairs = L.pairs;
    }
    if (q.type === 'thisthat') {
      for (const s of act) pts.set(s.id, L.prog.get(s.id)!.right);
      ans.items = q.items.map(([text, bin]) => ({ text, bin }));
    }
    if (q.type === 'list' || q.type === 'taste') {
      const by = q.answers.map(() => [] as string[]);
      for (const s of act) for (const i of L.prog.get(s.id)!.found) by[i]!.push(s.id);
      for (const s of act) {
        const f = L.prog.get(s.id)!.found;
        let n = f.size;
        for (const i of f) if (by[i]!.length === 1) n++;
        pts.set(s.id, n);
      }
      ans.list = q.answers.map((sp, i) => ({ text: sp[0]!, by: by[i]! }));
    }
    if (q.type === 'think') {
      const g: Record<string, number> = {};
      for (const s of act) {
        const p = L.prog.get(s.id)!;
        if (p.solved) g[s.id] = p.solved;
        pts.set(s.id, p.solved ? 6 - p.solved : 0);
      }
      ans.thing = q.answer[0];
      ans.guesses = g;
    }
    for (const s of act) s.qpts = pts.get(s.id) ?? 0;
    this.reveal = ans;
    this.awardSlices();
    this.setPhase('reveal', T.reveal);
  }

  /** Best on the question: +2 slices (+1 each if tied); close behind: +1. Final round, last question: the Power Slice. */
  private awardSlices(): void {
    const top = Math.max(0, ...this.seats.map((s) => s.qpts));
    const best = this.seats.filter((s) => s.qpts === top);
    if (this.final && this.live?.no === 3) pickOf(best).power = true;
    if (top <= 0) return;
    const give = (s: Seat, n: number) => {
      const add = Math.max(0, Math.min(n, SP_HAND_MAX - s.hand));
      s.hand += add;
      s.earned += add;
    };
    for (const s of this.seats) {
      if (s.qpts === top) give(s, best.length === 1 ? 2 : 1);
      else if (s.qpts >= top * 0.6) give(s, 1);
    }
  }

  private startTally(): void {
    this.setPhase('tally', T.tally);
  }

  // ------------------------------------------------------------------ the wheel

  /** 16 wedges: 2 double, 1 pot-share, 1 crowd, skulls once a Power Slice has fired, the rest open. */
  private layout(): Wedge[] {
    const special: WedgeKind[] = ['x2', 'x2', 'share', 'crowd', ...(this.powerUsed ? (['skull', 'skull'] as WedgeKind[]) : [])];
    for (let tries = 0; ; tries++) {
      const kinds: WedgeKind[] = Array.from({ length: SP_WEDGES }, () => 'open');
      const spots = shuffled(Array.from({ length: SP_WEDGES }, (_, i) => i)).slice(0, special.length);
      spots.forEach((w, i) => (kinds[w] = special[i]!));
      const ok = kinds.every((k, i) => k === 'open' || (kinds[(i + 1) % SP_WEDGES] === 'open' && kinds[(i + SP_WEDGES - 1) % SP_WEDGES] === 'open'));
      if (ok || tries > 200) return kinds.map((kind) => ({ kind, slices: {} }));
    }
  }

  private startPlace(): void {
    this.wheel = this.layout();
    this.setPhase('place', T.place);
    for (const b of this.seats.filter((s) => s.bot)) this.botPlace(b);
  }

  private placeable = (w: Wedge) => w.kind === 'open' || w.kind === 'x2';

  private place(s: Seat, wi: number, delta: 1 | -1): void {
    const w = this.wheel[Math.floor(wi)];
    if (!w || !this.placeable(w) || s.done) return;
    const mine = w.slices[s.id] ?? 0;
    if (delta === 1) {
      if (s.hand <= 0) return;
      s.hand--;
      w.slices[s.id] = mine + 1;
    } else {
      if (mine <= 0) return;
      s.hand++;
      if (mine === 1) delete w.slices[s.id]; else w.slices[s.id] = mine - 1;
    }
    this.push();
  }

  private placePower(s: Seat, wi: number): void {
    if (!s.power || s.done) return;
    const w = this.wheel[Math.floor(wi)];
    const old = this.wheel.find((x) => x.kind === 'power' && x.owner === s.id);
    if (old) { old.kind = 'open'; delete old.owner; }
    if (w && w.kind === 'open' && !Object.keys(w.slices).length && w !== old) { w.kind = 'power'; w.owner = s.id; }
    this.push();
  }

  private finishPlace(): void {
    // Unplaced slices go on for you, at random. A Power Slice is never wasted.
    for (const s of this.seats) {
      if (s.power && !this.wheel.some((w) => w.kind === 'power' && w.owner === s.id)) {
        const free = this.wheel.filter((w) => w.kind === 'open' && !Object.keys(w.slices).length);
        const w = free.length ? pickOf(free) : pickOf(this.wheel.filter((w) => w.kind === 'open'));
        if (w) { w.kind = 'power'; w.owner = s.id; w.slices = {}; }
      }
      while (s.hand > 0) {
        const w = pickOf(this.wheel.filter(this.placeable));
        w.slices[s.id] = (w.slices[s.id] ?? 0) + 1;
        s.hand--;
      }
    }
    const n = this.seats.length;
    this.meter = { done: 0, total: Math.min(8, Math.max(4, n)) };
    const lowFirst = shuffled(this.seats).sort((a, b) => a.score - b.score).map((s) => s.id);
    this.order = Array.from({ length: this.meter.total }, (_, i) => lowFirst[i % lowFirst.length]!);
    this.pot = BASE_POT[Math.min(this.round, BASE_POT.length - 1)]!;
    this.nextSpin();
  }

  private get basePot(): number {
    return BASE_POT[Math.min(this.round, BASE_POT.length - 1)]!;
  }

  private nextSpin(): void {
    if (this.champion) return;
    if (this.meter.done >= this.meter.total) return this.endRound();
    this.spinner = this.order[this.meter.done] ?? this.seats[0]!.id;
    const sp = this.byId(this.spinner);
    if (!sp) { this.meter.done++; return this.nextSpin(); }
    this.event = undefined;
    this.setPhase('spinWait', T.spinWait);
    if (sp.bot || !sp.connected) this.later(sp.bot ? rnd(1800, 3200) : 2500, () => this.phase === 'spinWait' && this.spinFor(sp, rnd(0.3, 1), true));
  }

  /** One spin: the main wheel, the Winner Wheel, the Answer Wheel or the Rainbow Wheel. */
  private spinFor(s: Seat, power: number, auto = false): void {
    if (!s) return;
    const now = Date.now();
    const turnTo = (from: number, slots: number, dur: number, turns: number) => {
      const w = Math.floor(Math.random() * slots);
      const target = angleFor(w, rnd(-0.38, 0.38), slots);
      const base = from + turns * 360;
      const to = base + ((((target - base) % 360) + 360) % 360);
      return { from, to, t0: now + 150, dur, wedge: w } satisfies SpSpin;
    };
    if (this.phase === 'spinWait' && s.id === this.spinner && (auto || s.connected)) {
      const add = r50(500 + power * 1500) * (this.doubleNext ? 2 : 1);
      this.doubleNext = false;
      this.pot += add;
      this.spin = turnTo(this.angle, SP_WEDGES, 4200 + power * 2600, 3 + Math.round(power * 5));
      this.landed = this.spin.wedge;
      this.event = { kind: 'info', text: `+${add.toLocaleString()} to the pot`, gains: {} };
      this.setPhase('spinning', this.spin.dur + 600);
      return;
    }
    if (this.phase === 'winnerWait' && this.winner?.player === s.id) {
      this.winner.spin = turnTo(0, this.winner.slots.length, 4200 + power * 2000, 3 + Math.round(power * 4));
      this.setPhase('winnerSpin', this.winner.spin.dur + 600);
      return;
    }
    if (this.phase === 'oracle' && this.oracle && this.oracle.player === s.id && !this.oracle.spin) {
      this.oracle.spin = turnTo(0, this.oracle.slots.length, 4500 + power * 2000, 3 + Math.round(power * 4));
      const sp = this.oracle.spin;
      this.clearTimers();
      this.deadline = 0;
      this.push();
      this.later(sp.dur + 500, () => {
        if (!this.oracle) return;
        this.oracle.answer = this.oracle.slots[sp.wedge];
        this.setPhase('oracle', T.oracleShow);
      });
      return;
    }
    if (this.phase === 'power' && this.power?.kind === 'rainbow' && this.power.owner === s.id && this.power.rainbow) {
      const rb = this.power.rainbow;
      if (now > this.rainbowEnd || (rb.spin && !(now >= rb.spin.t0 + rb.spin.dur))) return;
      rb.spin = turnTo(rb.spin ? rb.spin.to : 0, SP_RAINBOW_SLOTS, 1500, 2);
      const sp = rb.spin;
      this.push();
      this.later(sp.dur + 150, () => {
        if (this.phase !== 'power' || this.power?.rainbow !== rb) return;
        const who = rb.slots[sp.wedge]!;
        rb.hits.push({ slot: sp.wedge, who });
        const seat = this.byId(who);
        if (seat) seat.score += SP_RAINBOW_PRIZE;
        this.push();
        if (s.bot) this.later(rnd(250, 700), () => this.spinFor(s, 0.6));
      });
    }
  }

  private land(): void {
    const sp = this.spin!;
    this.angle = sp.to % 360;
    this.spin = undefined;
    const wi = this.landed;
    const w = this.wheel[wi]!;
    const spinner = this.byId(this.spinner)!;
    const gains: Record<string, number> = {};
    const add = (id: string, n: number) => {
      const s = this.byId(id);
      if (!s) return;
      const real = n < 0 ? -Math.min(s.score, -n) : n;
      s.score += real;
      gains[id] = (gains[id] ?? 0) + real;
    };
    const pot = this.pot;
    const name = (id: string) => this.byId(id)?.name ?? '?';
    let ev: SpEvent;
    // Shared wedges split by slices: stack more slices there for a bigger share.
    const splitTo = (slices: Record<string, number>, total: number) => {
      const ids = Object.keys(slices);
      const n = ids.reduce((a, id) => a + slices[id]!, 0);
      for (const id of ids) add(id, r50((total * slices[id]!) / n));
      return ids;
    };
    if (w.kind === 'open' || w.kind === 'x2') {
      const ids = Object.keys(w.slices);
      if (!ids.length) {
        ev = { kind: 'empty', text: 'Nobody’s there! The pot rolls over.', gains };
      } else {
        splitTo(w.slices, w.kind === 'x2' ? pot * 2 : pot);
        ev = {
          kind: w.kind === 'x2' ? 'x2' : 'paid',
          text: ids.length === 1 ? `${name(ids[0]!)} takes the${w.kind === 'x2' ? ' doubled' : ''} pot!` : `${ids.length} players split the${w.kind === 'x2' ? ' doubled' : ''} pot!`,
          gains,
        };
        this.pot = this.basePot;
      }
    } else if (w.kind === 'share') {
      const n = SP_WEDGES;
      const near = new Set<string>([spinner.id]);
      for (const j of [(wi + n - 1) % n, (wi + 1) % n]) for (const id of Object.keys(this.wheel[j]!.slices)) near.add(id);
      for (const id of near) add(id, r50(pot * 0.4));
      ev = { kind: 'share', text: `Pot Share! The spinner and both neighbours get 40% each.`, gains };
      this.pot = this.basePot;
    } else if (w.kind === 'crowd') {
      add(spinner.id, pot);
      ev = { kind: 'crowd', text: `Crowd Wedge! ${spinner.name} takes the whole pot, and everyone else gets a vote.`, gains };
      this.pot = this.basePot;
      this.pending.poll = true;
    } else if (w.kind === 'skull') {
      const loss = Math.min(spinner.score, this.basePot);
      add(spinner.id, -loss);
      const others = this.seats.filter((s) => s !== spinner);
      for (const o of others) add(o.id, r50(loss / Math.max(1, others.length)));
      ev = { kind: 'skull', text: `Skull! ${spinner.name} loses ${loss.toLocaleString()}, shared out to everyone else.`, gains };
    } else {
      const owner = w.owner!;
      add(owner, pot);
      ev = { kind: 'power', text: `The Power Slice! ${name(owner)} takes the pot and gets a power.`, gains };
      this.pot = this.basePot;
      this.pending.power = owner;
    }
    this.event = ev;
    this.meter.done++;
    this.setPhase('payout', T.payout);
  }

  /** After a payout (and after each follow-up): crowd poll → power → Winner Wheel → next spin. */
  private next(): void {
    if (this.champion) return;
    if (this.pending.poll) { this.pending.poll = false; return this.startPoll(); }
    if (this.pending.power) { const o = this.pending.power; this.pending.power = null; return this.startPowerPick(o); }
    const cand = this.seats
      .filter((s) => s.score >= SP_WIN_SCORE && (this.lastTry.get(s.id) ?? -1) < s.score)
      .sort((a, b) => b.score - a.score)[0];
    if (cand) return this.startWinner(cand);
    this.nextSpin();
  }

  private endRound(): void {
    this.spinner = undefined;
    if (this.round >= SP_MAX_ROUNDS) {
      // The Gyro has run out of patience: the leader takes it.
      const top = [...this.seats].sort((a, b) => b.score - a.score)[0]!;
      this.champion = top.id;
      return this.startOracle();
    }
    this.startRound();
  }

  // ------------------------------------------------------------------ crowd poll

  private startPoll(): void {
    const kinds = shuffled<PollKind>(['meter', 'fewest', 'leaderTax', 'double', 'shuffle', 'everyone']).slice(0, 2);
    this.poll = { question: 'The crowd decides!', options: kinds.map((k) => POLL_TEXT[k]), votes: {}, kinds };
    this.setPhase('poll', T.poll);
    for (const b of this.voters().filter((s) => s.bot)) this.later(rnd(1500, 5000), () => this.vote(b, { option: Math.floor(Math.random() * 2) }));
  }

  private voters(): Seat[] {
    return this.seats.filter((s) => s.id !== this.spinner && this.active(s));
  }

  private closePoll(): void {
    const P = this.poll!;
    const tally = [0, 0];
    for (const v of Object.values(P.votes)) tally[v]!++;
    const res = tally[0]! === tally[1]! ? Math.floor(Math.random() * 2) : tally[0]! > tally[1]! ? 0 : 1;
    P.result = res;
    const gains: Record<string, number> = {};
    const add = (s: Seat | undefined, n: number) => { if (s) { const r = n < 0 ? -Math.min(s.score, -n) : n; s.score += r; gains[s.id] = (gains[s.id] ?? 0) + r; return r; } return 0; };
    const sorted = [...this.seats].sort((a, b) => a.score - b.score);
    switch (P.kinds[res]!) {
      case 'meter': this.meter.total++; this.order.push(sorted[0]!.id); break;
      case 'fewest': add(sorted[0], 1500); break;
      case 'leaderTax': { const paid = -add(sorted[sorted.length - 1], -1500); add(sorted[0], paid); break; }
      case 'double': this.doubleNext = true; break;
      case 'shuffle': {
        const free = this.wheel.map((w, i) => ({ w, i })).filter(({ w }) => !Object.keys(w.slices).length && w.kind !== 'power');
        const kinds = shuffled(free.map(({ w }) => w.kind));
        free.forEach(({ w }, j) => (w.kind = kinds[j]!));
        break;
      }
      case 'everyone': for (const s of this.seats) if (s.id !== this.spinner) add(s, 500); break;
    }
    this.event = { kind: 'info', text: `The crowd chose: ${P.options[res]}`, gains };
    this.clearTimers();
    this.deadline = Date.now() + T.pollShow;
    this.timer = this.clock.setTimeout(() => this.advance(), T.pollShow);
    this.push();
  }

  private vote(s: Seat, m: { option?: unknown; player?: unknown; wedge?: unknown }): void {
    if (this.phase === 'poll' && this.poll && this.poll.result === undefined && s.id !== this.spinner) {
      if (m.option !== 0 && m.option !== 1) return;
      this.poll.votes[s.id] = m.option;
      this.push();
      if (this.voters().every((v) => this.poll!.votes[v.id] !== undefined)) this.later(600, () => this.phase === 'poll' && this.poll?.result === undefined && this.closePoll());
      return;
    }
    if (this.phase === 'power' && this.power && s.id !== this.power.owner) {
      const P = this.power;
      P.votes ??= {};
      if (P.kind === 'kingmaker' && typeof m.player === 'string' && this.byId(m.player) && m.player !== s.id) P.votes[s.id] = m.player;
      else if (P.kind === 'hide' && typeof m.wedge === 'number' && m.wedge >= 0 && m.wedge < SP_WEDGES) P.votes[s.id] = Math.floor(m.wedge);
      else return;
      this.push();
      this.checkPowerDone();
    }
  }

  // ------------------------------------------------------------------ the Power Slice

  private startPowerPick(owner: string, only?: PowerKind[]): void {
    const offers = only ?? shuffled(POWERS).slice(0, 3);
    this.power = { owner, offers, bonus: this.basePot, votes: {} };
    this.setPhase('powerPick', T.powerPick);
    const o = this.byId(owner);
    if (o && (o.bot || !o.connected)) this.later(rnd(2000, 4000), () => this.phase === 'powerPick' && this.choosePower(pickOf(offers)));
  }

  private powerMsg(s: Seat, m: Record<string, unknown>): void {
    const P = this.power;
    if (!P || s.id !== P.owner) return;
    if (this.phase === 'powerPick' && typeof m.pick === 'string' && P.offers?.includes(m.pick as PowerKind)) return this.choosePower(m.pick as PowerKind);
    if (this.phase !== 'power') return;
    P.votes ??= {};
    if ((P.kind === 'hide' || P.kind === 'steal' || P.kind === 'duplicate') && typeof m.wedge === 'number' && m.wedge >= 0 && m.wedge < SP_WEDGES) {
      const w = this.wheel[Math.floor(m.wedge)]!;
      if (P.kind === 'steal' && !Object.keys(w.slices).some((id) => id !== s.id)) return;
      if (P.kind === 'duplicate' && !Object.keys(w.slices).length) return;
      P.votes[s.id] = Math.floor(m.wedge);
    } else if (P.kind === 'swap' && typeof m.a === 'string' && typeof m.b === 'string' && m.a !== m.b && this.byId(m.a) && this.byId(m.b)) {
      P.votes[s.id] = `${m.a}|${m.b}`;
    } else return;
    this.push();
    this.checkPowerDone();
  }

  private choosePower(kind: PowerKind): void {
    const P = this.power!;
    P.kind = kind;
    P.offers = undefined;
    P.votes = {};
    const owner = this.byId(P.owner)!;
    if (kind === 'rainbow') {
      const others = this.seats.filter((s) => s.id !== P.owner).sort((a, b) => b.score - a.score);
      const pool = others.length >= 7 ? others.slice(0, -1) : others;
      const theirs = Array.from({ length: 6 }, (_, i) => pool[i % Math.max(1, pool.length)]?.id ?? P.owner);
      const slots: string[] = [];
      for (let i = 0; i < 6; i++) slots.push(P.owner, theirs[i]!);
      P.rainbow = { slots, hits: [] };
      this.rainbowEnd = Date.now() + T.rainbow;
      this.setPhase('power', T.rainbow + 2200);
      if (owner.bot || !owner.connected) this.later(1200, () => this.spinFor(owner, 0.6));
      return;
    }
    this.setPhase('power', T.power);
    // Bots (and absent players) act on their own.
    const others = this.seats.filter((s) => s.id !== P.owner);
    if (owner.bot || !owner.connected) this.later(rnd(2500, 5000), () => this.phase === 'power' && this.autoOwner());
    if (kind === 'kingmaker') {
      const fav = pickOf(others);
      for (const b of others.filter((s) => s.bot)) this.later(rnd(2000, 6000), () => this.vote(b, { player: Math.random() < 0.6 && fav.id !== b.id ? fav.id : pickOf(this.seats.filter((x) => x.id !== b.id)).id }));
    }
    if (kind === 'hide') for (const b of others.filter((s) => s.bot)) this.later(rnd(2000, 6000), () => this.vote(b, { wedge: Math.floor(Math.random() * SP_WEDGES) }));
    if (kind === 'swap' || kind === 'steal' || kind === 'duplicate') this.push();
  }

  private autoOwner(): void {
    const P = this.power!;
    const o = P.owner;
    P.votes ??= {};
    if (P.votes[o] !== undefined) return;
    const withOthers = this.wheel.map((w, i) => ({ i, n: Object.entries(w.slices).filter(([id]) => id !== o).reduce((a, [, c]) => a + c, 0) }));
    switch (P.kind) {
      case 'hide': P.votes[o] = Math.floor(Math.random() * SP_WEDGES); break;
      case 'steal': { const b = withOthers.sort((a, b) => b.n - a.n)[0]; if (b && b.n > 0) P.votes[o] = b.i; break; }
      case 'duplicate': {
        const mine = this.wheel.map((w, i) => ({ i, n: w.slices[o] ?? 0 })).filter((x) => x.n > 0);
        const any = this.wheel.map((w, i) => ({ i, n: Object.keys(w.slices).length })).filter((x) => x.n > 0);
        const c = mine.length ? pickOf(mine) : any.length ? pickOf(any) : null;
        if (c) P.votes[o] = c.i;
        break;
      }
      case 'swap': {
        const sorted = [...this.seats].sort((a, b) => b.score - a.score);
        const lead = sorted[0]!.id === o ? sorted[1] : sorted[0];
        if (lead) P.votes[o] = `${o}|${lead.id}`;
        break;
      }
      default: break;
    }
    this.push();
    this.checkPowerDone();
  }

  private checkPowerDone(): void {
    const P = this.power;
    if (!P || this.phase !== 'power') return;
    const v = P.votes ?? {};
    const others = this.seats.filter((s) => s.id !== P.owner && this.active(s));
    let done = false;
    if (P.kind === 'kingmaker') done = others.every((s) => v[s.id] !== undefined);
    if (P.kind === 'hide') done = v[P.owner] !== undefined && others.every((s) => v[s.id] !== undefined);
    if (P.kind === 'steal' || P.kind === 'duplicate' || P.kind === 'swap') done = v[P.owner] !== undefined;
    if (done) this.later(700, () => this.phase === 'power' && this.resolvePower());
  }

  private resolvePower(): void {
    const P = this.power!;
    const v = P.votes ?? {};
    const owner = this.byId(P.owner)!;
    const gains: Record<string, number> = {};
    const add = (s: Seat | undefined, n: number) => { if (!s) return 0; const r = n < 0 ? -Math.min(s.score, -n) : n; s.score += r; gains[s.id] = (gains[s.id] ?? 0) + r; return r; };
    if (v[P.owner] === undefined && P.kind !== 'kingmaker' && P.kind !== 'rainbow') this.autoOwner();
    const ov = v[P.owner];
    let text = '';
    switch (P.kind) {
      case 'kingmaker': {
        const picks = this.seats.filter((s) => s.id !== P.owner).map((s) => v[s.id]).filter((x): x is string => typeof x === 'string');
        const all = this.seats.filter((s) => s.id !== P.owner && this.active(s)).length;
        const one = picks.length && picks.length >= all && picks.every((x) => x === picks[0]) ? this.byId(picks[0]) : undefined;
        if (one) { add(one, P.bonus); text = `Unanimous! ${one.name} gets ${P.bonus.toLocaleString()}.`; } else { add(owner, P.bonus); text = `No agreement, so ${owner.name} keeps the ${P.bonus.toLocaleString()}.`; }
        break;
      }
      case 'hide': {
        P.hidden = typeof ov === 'number' ? ov : Math.floor(Math.random() * SP_WEDGES);
        const finders = this.seats.filter((s) => s.id !== P.owner && v[s.id] === P.hidden);
        if (finders.length) {
          for (const f of finders) add(f, r50(P.bonus / finders.length));
          text = `Found! ${finders.map((f) => f.name).join(' and ')} split ${P.bonus.toLocaleString()}.`;
        } else { add(owner, P.bonus); text = `Nobody found ${owner.name}. ${P.bonus.toLocaleString()} for the hider!`; }
        break;
      }
      case 'swap': {
        const [a, b] = typeof ov === 'string' ? ov.split('|').map((id) => this.byId(id)) : [];
        if (a && b) {
          const sa = a.score, sb = b.score;
          add(a, sb - sa);
          add(b, sa - sb);
          text = `${a.name} and ${b.name} swap scores!`;
        } else text = 'Nobody swapped.';
        break;
      }
      case 'steal': {
        const w = typeof ov === 'number' ? this.wheel[ov] : undefined;
        let took = 0;
        for (const id of Object.keys(w?.slices ?? {})) if (id !== P.owner) took += -add(this.byId(id), -1500);
        add(owner, took);
        text = took ? `${owner.name} steals ${took.toLocaleString()}!` : 'Nothing to steal.';
        break;
      }
      case 'duplicate': {
        const i = typeof ov === 'number' ? ov : -1;
        const w = this.wheel[i];
        if (w) {
          for (const j of [(i + SP_WEDGES - 1) % SP_WEDGES, (i + 1) % SP_WEDGES]) {
            const n = this.wheel[j]!;
            if (!this.placeable(n)) continue;
            for (const [id, c] of Object.entries(w.slices)) n.slices[id] = (n.slices[id] ?? 0) + c;
          }
          text = `${owner.name} copies those slices onto the neighbouring wedges.`;
        } else text = 'Nothing to copy.';
        break;
      }
      case 'rainbow': {
        for (const h of P.rainbow?.hits ?? []) gains[h.who] = (gains[h.who] ?? 0) + SP_RAINBOW_PRIZE;
        const mine = (P.rainbow?.hits ?? []).filter((h) => h.who === P.owner).length;
        text = `${P.rainbow?.hits.length ?? 0} spins! ${owner.name} landed on their own slot ${mine} time${mine === 1 ? '' : 's'}.`;
        break;
      }
    }
    P.result = text;
    this.event = { kind: 'power', text, gains };
    if (!this.powerUsed) {
      // From now on the wheel grows skulls.
      this.powerUsed = true;
      const free = shuffled(this.wheel.map((w, i) => ({ w, i })).filter(({ w, i }) => w.kind === 'open' && !Object.keys(w.slices).length
        && this.wheel[(i + 1) % SP_WEDGES]!.kind !== 'skull' && this.wheel[(i + SP_WEDGES - 1) % SP_WEDGES]!.kind !== 'skull'));
      for (const { w } of free.slice(0, 2)) w.kind = 'skull';
    }
    this.setPhase('powerResult', T.powerResult);
  }

  // ------------------------------------------------------------------ the Winner Wheel

  private startWinner(s: Seat): void {
    this.lastTry.set(s.id, s.score);
    const wins = Math.min(8, 2 * (s.tries + 1));
    s.tries++;
    const slots = shuffled<'win' | 'skull'>([...Array(wins).fill('win'), ...Array(8 - wins).fill('skull')]);
    this.winner = { player: s.id, slots };
    this.setPhase('winnerWait', T.winnerWait);
    if (s.bot || !s.connected) this.later(rnd(2000, 3500), () => this.phase === 'winnerWait' && this.spinFor(s, rnd(0.3, 1), true));
  }

  private winnerLanded(): void {
    const W = this.winner!;
    W.won = W.slots[W.spin!.wedge] === 'win';
    if (W.won) this.champion = W.player;
    this.setPhase('winnerResult', T.winnerResult);
  }

  // ------------------------------------------------------------------ the end

  private startOracle(): void {
    const c = this.byId(this.champion)!;
    const q = this.asks.get(c.id) ?? pickOf(STOCK_ASKS);
    this.oracle = { player: c.id, question: q, slots: answerSlots(q, this.seats.map((s) => s.name)) };
    this.spinner = undefined;
    this.setPhase('oracle', T.oracleWait);
    if (c.bot || !c.connected) this.later(rnd(5000, 7000), () => this.phase === 'oracle' && this.spinFor(c, rnd(0.4, 1), true));
  }

  private startPodium(): void {
    const offs = shuffled(BRUSH_OFFS);
    this.questions = this.seats.filter((s) => s.id !== this.champion).map((s, i) => ({ player: s.id, q: this.asks.get(s.id) ?? '', reply: offs[i % offs.length]! }));
    this.setPhase('podium', 0);
  }

  private questions: SpState['questions'];

  // ------------------------------------------------------------------ bots

  private botAnswer(b: Seat): void {
    const L = this.live!;
    const q = L.q;
    const sk = b.skill;
    const dur = Q_MS[L.type];
    const at = (ms: number, f: () => void) => this.later(Math.min(ms, dur - 400), () => this.phase === 'question' && this.live === L && f());
    switch (q.type) {
      case 'pick': {
        const right = new Set(L.correct);
        const choose = L.options!.map((_, i) => i).filter((i) => (right.has(i) ? Math.random() < sk : Math.random() < (1 - sk) * 0.3));
        choose.forEach((i, k) => at(3000 + k * rnd(1200, 2600), () => this.answer(b, { toggle: i })));
        at(4000 + choose.length * 2400, () => this.answer(b, { submit: true }));
        break;
      }
      case 'number': {
        const err = (Math.random() * 2 - 1) * (0.65 - sk * 0.6);
        at(rnd(6000, 16000), () => this.answer(b, { guess: Math.round(q.value * (1 + err) + (q.value < 20 ? Math.round((Math.random() * 2 - 1) * 3 * (1 - sk)) : 0)) }));
        break;
      }
      case 'match': {
        const step = (l: number, t: number) => {
          if (l >= 6) return;
          at(t, () => {
            const p = L.prog.get(b.id)!;
            const right = Math.random() < sk ? L.pairs![l]! : pickOf([0, 1, 2, 3, 4, 5].filter((r) => ![...p.linked.values()].includes(r)));
            this.answer(b, { left: l, right });
            const ok = p.linked.has(l);
            step(ok ? l + 1 : l, ok ? rnd(2000, 4500) : SP_FREEZE_MS + rnd(600, 1600));
          });
        };
        step(0, rnd(3000, 6000));
        break;
      }
      case 'thisthat': {
        const step = (t: number) => at(t, () => {
          const p = L.prog.get(b.id)!;
          if (p.idx >= p.order.length) return;
          const item = q.items[p.order[p.idx]!]!;
          const bin = Math.random() < sk ? item[1] : (1 - item[1]) as 0 | 1;
          this.answer(b, { bin });
          step(p.lastRight ? rnd(1300, 2600) : SP_FREEZE_MS + rnd(300, 900));
        });
        step(rnd(2500, 4000));
        break;
      }
      case 'list':
      case 'taste': {
        const k = q.answers.filter(() => Math.random() < sk * (q.type === 'taste' ? 0.45 : 0.6));
        k.forEach((sp, i) => at(4000 + i * rnd(3000, 6000), () => this.answer(b, { guess: sp[0] })));
        if (Math.random() < 0.6) at(rnd(8000, 20000), () => this.answer(b, { guess: pickOf(['Banana', 'Cheese', 'Nope', 'Seven', 'Blue', 'Mars']) }));
        break;
      }
      case 'think': {
        const clue = Math.random() < sk ? Math.min(5, 1 + Math.floor(Math.random() * 4 * (1.1 - sk))) : Math.random() < 0.5 ? 5 : 0;
        if (clue) at((clue - 1) * CLUE_MS + rnd(2500, 6500), () => this.answer(b, { guess: q.answer[0] }));
        at(rnd(4000, 9000), () => this.answer(b, { guess: pickOf(['Sun', 'Cheese', 'Cat', 'Car', 'Tree', 'Ocean']) }));
        break;
      }
    }
  }

  private botPlace(b: Seat): void {
    const go = (t: number) => this.later(t, () => {
      if (this.phase !== 'place') return;
      if (b.power && !this.wheel.some((w) => w.kind === 'power' && w.owner === b.id)) {
        const free = this.wheel.map((w, i) => ({ w, i })).filter(({ w }) => w.kind === 'open' && !Object.keys(w.slices).length);
        if (free.length) this.placePower(b, pickOf(free).i);
        return go(rnd(600, 1400));
      }
      if (b.hand <= 0) { b.done = true; this.push(); return this.checkDone(); }
      const ok = this.wheel.map((w, i) => ({ w, i })).filter(({ w }) => this.placeable(w));
      const mine = ok.filter(({ w }) => w.slices[b.id]);
      const x2 = ok.filter(({ w }) => w.kind === 'x2');
      const c = Math.random() < 0.2 && mine.length ? pickOf(mine) : Math.random() < 0.3 && x2.length ? pickOf(x2) : pickOf(ok);
      this.place(b, c.i, 1);
      go(rnd(700, 1600));
    });
    go(rnd(2500, 5000));
  }

  // ------------------------------------------------------------------ state

  private questionView(): SpQuestionView | undefined {
    const L = this.live;
    if (!L || !['qIntro', 'question', 'reveal'].includes(this.phase)) return undefined;
    const q = L.q;
    const v: SpQuestionView = { type: L.type, no: L.no, prompt: q.prompt };
    if (this.phase === 'qIntro') return v;
    if (q.type === 'pick') v.options = L.options;
    if (q.type === 'match') { v.left = q.pairs.map((p) => p[0]); v.right = L.right; }
    if (q.type === 'thisthat') v.bins = q.bins;
    if (q.type === 'number') v.unit = q.unit;
    if (q.type === 'think') v.clues = q.clues.slice(0, this.cluesShown());
    if (q.type === 'list' || q.type === 'taste') {
      const all: string[] = [];
      for (const p of L.prog.values()) all.push(...p.missed);
      v.misses = all.slice(-24);
    }
    if (this.phase === 'reveal') {
      v.answer = this.reveal;
      if (q.type === 'taste' && q.reason) v.prompt = `${q.prompt} — ${q.reason}`;
    }
    return v;
  }

  private snapshot(): SpState {
    const end = this.phase === 'podium';
    return {
      code: this.roomId,
      phase: this.phase,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, skill: _k, ...p }) => p),
      config: { ...this.config },
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      round: this.round,
      final: this.final,
      question: this.questionView(),
      wheel: this.wheel,
      angle: this.angle,
      spin: this.spin,
      pot: this.pot,
      basePot: this.basePot,
      meter: this.meter,
      spinner: this.spinner,
      event: this.event,
      poll: this.poll && ['poll'].includes(this.phase) ? { question: this.poll.question, options: this.poll.options, votes: this.poll.votes, result: this.poll.result } : undefined,
      power: this.power && ['powerPick', 'power', 'powerResult'].includes(this.phase) ? this.publicPower() : undefined,
      winner: this.winner && ['winnerWait', 'winnerSpin', 'winnerResult'].includes(this.phase) ? this.winner : undefined,
      oracle: this.oracle && ['oracle', 'podium'].includes(this.phase) ? this.oracle : undefined,
      asked: Object.fromEntries(this.seats.map((s) => [s.id, this.asks.has(s.id)])),
      questions: end ? this.questions : undefined,
      champion: this.champion,
    };
  }

  /** Hide & Seek: nobody sees where the owner hid (or who guessed where) until the result. */
  private publicPower(): SpPower {
    const P = this.power!;
    if (this.phase === 'power' && P.kind === 'hide') {
      const votes: Record<string, number> = {};
      for (const k of Object.keys(P.votes ?? {})) votes[k] = -1;
      return { ...P, votes, hidden: undefined };
    }
    return P;
  }

  private sendYou(s: Seat | undefined): void {
    if (!s || s.bot || !s.session) return;
    const c = this.clients.find((x) => x.sessionId === s.session);
    if (!c) return;
    const y: SpYou = { asked: this.asks.get(s.id) };
    const L = this.live;
    const p = L?.prog.get(s.id);
    if (L && p && this.phase === 'question') {
      const q = L.q;
      if (q.type === 'pick') { y.picks = [...p.picks]; y.submitted = p.submitted; }
      if (q.type === 'number') y.guess = p.guess;
      if (q.type === 'match') { y.linked = Object.fromEntries(p.linked); y.frozen = p.frozen; y.lastRight = p.lastRight; }
      if (q.type === 'thisthat') {
        y.item = p.idx < p.order.length ? q.items[p.order[p.idx]!]![0] : undefined;
        y.itemNo = p.idx;
        y.itemTotal = p.order.length;
        y.frozen = p.frozen;
        y.lastRight = p.lastRight;
      }
      if (q.type === 'list' || q.type === 'taste') {
        y.found = [...p.found].map((i) => (q as ListQ).answers[i]![0]!);
        y.missed = p.missed;
        y.lastRight = p.lastRight;
      }
      if (q.type === 'think') { y.solved = p.solved; y.wrong = p.wrong; }
    }
    c.send(SpMsg.You, y);
  }

  private push(): void {
    this.broadcast(SpMsg.State, this.snapshot());
  }
}
