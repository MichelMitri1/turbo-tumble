import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, CASH_GHOST, CASH_RIGHT, DW_MAX_BOTS, DW_MAX_PLAYERS, DW_VERSION, DwMsg, TRACK,
  type DwJoin, type DwPhase, type DwPlayer, type DwState, type DwQuestion, type DwFinal, type Floor, type FloorInput, type FloorKind, type Slice, sliceAt, wheelAngle,
} from '../../../client/src/dead/protocol';
import { FINAL_SETS, TRIVIA, shuffled, type Trivia } from '../../../client/src/dead/content';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const T = { intro: 15_000, question: 20_000, reveal: 8_000, floorIntro: 10_000, floorResult: 8_000, finalIntro: 16_000, finalQ: 13_000, finalReveal: 7_000 };
const FLOOR_MS: Record<FloorKind, number> = { wheel: 14_000, maths: 22_000, lights: 20_000, jury: 16_000, cups: 22_000, cards: 21_000 };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Seat extends DwPlayer {
  session: string;
  skill: number;
}

/**
 * Dead Wrong: the server runs the whole show — questions, the Back Room games, haunting, and the
 * race for the exit. Phones and the screen just render the state.
 */
export class DeadRoom extends Room {
  override maxClients = DW_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config: DwState['config'] = { bots: 0, length: 'short' };
  private phase: DwPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private extra: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private qNum = 0;
  private qTotal = 8;
  private deck: Trivia[] = [];
  private finalDeck = [...FINAL_SETS];
  private q: (DwQuestion & { right: number }) | undefined;
  private answers: Record<string, number> = {};
  private floor: Floor | undefined;
  private lastFloors: FloorKind[] = [];
  private losers: string[] = [];
  private final: (DwFinal & { truthAll: boolean[] }) | undefined;
  private finalPicks: Record<string, number[]> = {};
  private winner: string | undefined;
  private deaths: string[] | undefined;

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'deadwrong' });

    this.onMessage(DwMsg.Hello, (client) => client.send(DwMsg.State, this.snapshot()));
    this.onMessage(DwMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(DwMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(DwMsg.Config, (client, c: Partial<DwState['config']> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c) return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(DW_MAX_BOTS, DW_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (c.length === 'short' || c.length === 'long') this.config.length = c.length;
      this.push();
    });
    this.onMessage(DwMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (!this.seats.length) return client.send(DwMsg.Error, { msg: 'Somebody has to join first!' });
      for (const s of this.seats) Object.assign(s, { cash: 0, alive: true, done: false, pos: 0, hauntedBy: [], haunting: undefined });
      this.qNum = 0;
      this.qTotal = this.config.length === 'long' ? 12 : 8;
      this.deck = shuffled(TRIVIA);
      this.finalDeck = shuffled(FINAL_SETS);
      this.winner = undefined;
      this.deaths = undefined;
      this.lastFloors = [];
      this.setPhase('intro', T.intro);
    });
    this.onMessage(DwMsg.Answer, (client, m: { i?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && typeof m?.i === 'number') this.answer(s, m.i);
    });
    this.onMessage(DwMsg.Floor, (client, m: FloorInput | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && m && typeof m === 'object') this.floorInput(s, m);
    });
    this.onMessage(DwMsg.Haunt, (client, m: { target?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || s.alive || typeof m?.target !== 'string' || this.phase === 'lobby' || this.phase === 'podium' || this.phase.startsWith('final')) return;
      this.haunt(s, m.target);
    });
    this.onMessage(DwMsg.Final, (client, m: { picks?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && Array.isArray(m?.picks)) this.finalPick(s, m.picks as unknown[]);
    });
    this.onMessage(DwMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (['intro', 'reveal', 'floorIntro', 'floorResult', 'finalIntro', 'finalReveal'].includes(this.phase)) this.advance();
    });
    this.onMessage(DwMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.seats = this.seats.filter((s) => s.bot || s.connected);
      for (const s of this.seats) Object.assign(s, { cash: 0, alive: true, done: false, pos: 0, hauntedBy: [], haunting: undefined });
      this.syncBots();
      this.winner = undefined;
      this.setPhase('lobby', 0);
    });
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: DwJoin): void {
    if (o?.version !== DW_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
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
    if (this.humans().length >= DW_MAX_PLAYERS) throw new ServerError(4003, 'The funhouse is full (8 players).');
    if (this.phase !== 'lobby') throw new ServerError(4002, 'This game already started. Wait for the next one!');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof o.avatar === 'number' && o.avatar >= 0 && o.avatar < 8 && !taken.has(o.avatar) ? Math.floor(o.avatar) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    if (this.seats.length >= DW_MAX_PLAYERS) {
      const bot = [...this.seats].reverse().find((s) => s.bot);
      if (bot) { this.seats = this.seats.filter((s) => s !== bot); this.config.bots = Math.max(0, this.config.bots - 1); }
    }
    this.seats.push(this.newSeat(`p${this.nextKey++}`, client.sessionId, name, avatar, false));
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    this.push();
  }

  private newSeat(id: string, session: string, name: string, avatar: number, bot: boolean): Seat {
    return { id, session, name, avatar, cash: 0, connected: true, bot, vip: false, alive: true, done: false, pos: 0, hauntedBy: [], skill: bot ? rnd(0.45, 0.8) : 1 };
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

  private humans(): Seat[] {
    return this.seats.filter((s) => !s.bot);
  }

  private byId(id: string): Seat | undefined {
    return this.seats.find((s) => s.id === id);
  }

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, DW_MAX_PLAYERS - this.humans().length));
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

  private setPhase(p: DwPhase, ms: number): void {
    this.clearTimers();
    this.phase = p;
    for (const s of this.seats) s.done = false;
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private advance(): void {
    switch (this.phase) {
      case 'intro': return this.nextQuestion();
      case 'question': return this.reveal();
      case 'reveal': return this.afterReveal();
      case 'floorIntro': return this.startFloor();
      case 'floor': return this.endFloor();
      case 'floorResult': return this.afterFloor();
      case 'finalIntro': return this.finalQuestion();
      case 'finalQ': return this.finalReveal();
      case 'finalReveal': return this.afterFinalReveal();
    }
  }

  private alive(): Seat[] {
    return this.seats.filter((s) => s.alive);
  }

  private connectedOrBot = (s: Seat) => s.bot || s.connected;

  // ------------------------------------------------------------------ trivia

  private nextQuestion(): void {
    if (this.qNum >= this.qTotal || this.alive().length === 0) return this.startFinal();
    this.qNum++;
    if (!this.deck.length) this.deck = shuffled(TRIVIA);
    const t = this.deck.pop()!;
    const order = shuffled([0, 1, 2, 3]);
    this.q = { text: t.q, cat: t.cat, opts: order.map((i) => t.a[i]!), right: order.indexOf(0) };
    this.answers = {};
    this.deaths = undefined;
    this.floor = undefined;
    this.setPhase('question', T.question);
    for (const b of this.seats.filter((s) => s.bot)) {
      this.later(rnd(3000, 14000), () => {
        const right = Math.random() < (b.alive ? b.skill : b.skill * 0.9);
        this.answer(b, right ? this.q!.right : shuffled([0, 1, 2, 3].filter((i) => i !== this.q!.right))[0]!);
      });
    }
  }

  private answer(s: Seat, i: number): void {
    if (this.phase !== 'question' || s.done || !Number.isInteger(i) || i < 0 || i > 3) return;
    this.answers[s.id] = i;
    s.done = true;
    this.push();
    this.checkDone();
  }

  private checkDone(): void {
    const need = (f: (s: Seat) => boolean) => this.seats.filter((s) => this.connectedOrBot(s) && f(s)).every((s) => s.done);
    if (this.phase === 'question' && need(() => true)) this.later(600, () => this.phase === 'question' && this.reveal());
    if (this.phase === 'finalQ' && need(() => true)) this.later(600, () => this.phase === 'finalQ' && this.finalReveal());
  }

  private reveal(): void {
    if (this.phase !== 'question') return;
    const q = this.q!;
    this.losers = [];
    for (const s of this.seats) {
      const right = this.answers[s.id] === q.right;
      if (right) s.cash += s.alive ? CASH_RIGHT : CASH_GHOST;
      else if (s.alive) this.losers.push(s.id);
      s.hauntedBy = [];
    }
    for (const s of this.seats) if (!s.alive) s.haunting = undefined;
    this.setPhase('reveal', T.reveal);
  }

  private afterReveal(): void {
    if (!this.losers.length) return this.nextQuestion();
    this.floor = this.makeFloor(this.losers);
    this.setPhase('floorIntro', T.floorIntro);
  }

  // ------------------------------------------------------------------ the Back Room

  private makeFloor(victims: string[]): Floor {
    const others = this.seats.filter((s) => !victims.includes(s.id)).map((s) => s.id);
    const ok: FloorKind[] = ['wheel', 'maths', 'lights', 'cups', 'cards'];
    if (victims.length >= 2 && others.length >= 1) ok.push('jury', 'jury');
    let pool = ok.filter((k) => !this.lastFloors.slice(-3).includes(k));
    if (!pool.length) pool = ok;
    const k = pool[Math.floor(Math.random() * pool.length)]!;
    this.lastFloors.push(k);
    switch (k) {
      case 'wheel': {
        const slices: Slice[] = shuffled<Slice>(['dead', 'dead', 'dead', 'dead', 'cash', 'safe', 'safe', 'safe', 'safe', 'safe', 'safe', 'safe']);
        return { k, victims, slices, t0: 0, speed: rnd(0.55, 0.75), stops: {} };
      }
      case 'maths': {
        const problems: Record<string, Array<{ q: string; opts: number[]; a: number }>> = {};
        for (const v of victims) problems[v] = Array.from({ length: 30 }, () => sum());
        return { k, victims, problems, scores: {}, at: {}, need: 7 };
      }
      case 'lights': return { k, victims, seq: Array.from({ length: 6 }, () => Math.floor(Math.random() * 4)), showAt: 0, step: 650, inputs: {}, failed: [] };
      case 'jury': return { k, victims, voters: others, votes: {} };
      case 'cups': return { k, victims, cups: Math.max(3, victims.length + 1), poisoners: others.filter((id) => this.byId(id)!.alive), poison: {}, picks: {}, switchAt: 0 };
      case 'cards': {
        const cards: number[] = [];
        while (cards.length < 4) {
          const c = 1 + Math.floor(Math.random() * 13);
          if (cards.length && c === cards[cards.length - 1]) continue;
          cards.push(c);
        }
        const guesses: Record<string, Array<'hi' | 'lo' | null>> = {};
        for (const v of victims) guesses[v] = [null, null, null];
        return { k, victims, cards, shown: 1, roundAt: 0, roundMs: 6500, guesses, need: 2 };
      }
    }
  }

  private startFloor(): void {
    const f = this.floor!;
    const now = Date.now();
    const ms = FLOOR_MS[f.k];
    if (f.k === 'wheel') f.t0 = now;
    if (f.k === 'lights') f.showAt = now + 1500;
    if (f.k === 'cups') {
      f.switchAt = now + 10_000;
      // Nobody left to poison the cups: the house does it.
      if (!f.poisoners.length) f.switchAt = now + 1200;
    }
    if (f.k === 'cards') f.roundAt = now + 1000;
    this.setPhase('floor', ms);
    if (f.k === 'cards') for (let r = 1; r <= 3; r++) this.later(1000 + r * f.roundMs, () => { if (this.floor === f) { f.shown = r + 1; this.push(); } });
    if (f.k === 'cups') this.later(f.switchAt - now, () => this.floor === f && this.push());
    this.botsFloor(f);
  }

  private botsFloor(f: Floor): void {
    const bots = this.seats.filter((s) => s.bot);
    for (const b of bots) {
      const skill = b.skill;
      if (f.k === 'wheel' && f.victims.includes(b.id)) this.later(rnd(1500, 11000), () => this.floorInput(b, { k: 'wheel' }));
      if (f.k === 'maths' && f.victims.includes(b.id)) {
        const n = Math.round(rnd(4, 9) + skill * 3);
        for (let i = 0; i < 30; i++) this.later(1200 + i * (19000 / n), () => {
          const p = f.problems[b.id]![f.at[b.id] ?? 0];
          if (p) this.floorInput(b, { k: 'maths', n: f.at[b.id] ?? 0, i: Math.random() < 0.9 ? p.a : (p.a + 1) % 4 });
        });
      }
      if (f.k === 'lights' && f.victims.includes(b.id)) {
        const start = f.showAt - Date.now() + f.seq.length * f.step + 800;
        const slip = Math.random() > 0.35 + skill * 0.55 ? Math.floor(Math.random() * f.seq.length) : -1;
        f.seq.forEach((c, i) => this.later(start + i * rnd(400, 800), () => this.floorInput(b, { k: 'lights', c: i === slip ? (c + 1) % 4 : c })));
      }
      if (f.k === 'jury' && f.voters.includes(b.id)) this.later(rnd(2000, 10000), () => {
        const v = [...f.victims].sort((x, y) => this.byId(y)!.cash - this.byId(x)!.cash);
        this.floorInput(b, { k: 'jury', who: Math.random() < 0.5 ? v[0]! : v[Math.floor(Math.random() * v.length)]! });
      });
      if (f.k === 'cups') {
        if (f.poisoners.includes(b.id)) this.later(rnd(1500, 7000), () => this.floorInput(b, { k: 'cups', cup: Math.floor(Math.random() * f.cups) }));
        if (f.victims.includes(b.id)) this.later(f.switchAt - Date.now() + rnd(1000, 8000), () => this.floorInput(b, { k: 'cups', cup: Math.floor(Math.random() * f.cups) }));
      }
      if (f.k === 'cards' && f.victims.includes(b.id)) {
        for (let r = 0; r < 3; r++) this.later(1000 + r * f.roundMs + rnd(1200, 4500), () => {
          const cur = f.cards[r]!;
          const smart = Math.random() < 0.85 ? (cur <= 7 ? 'hi' : 'lo') : cur <= 7 ? 'lo' : 'hi';
          this.floorInput(b, { k: 'cards', g: smart });
        });
      }
    }
  }

  private floorInput(s: Seat, m: FloorInput): void {
    const f = this.floor;
    if (this.phase !== 'floor' || !f || m.k !== f.k) return;
    const now = Date.now();
    switch (f.k) {
      case 'wheel': {
        if (!f.victims.includes(s.id) || f.stops[s.id] !== undefined) return;
        f.stops[s.id] = wheelAngle(f.t0, f.speed, now);
        s.done = true;
        break;
      }
      case 'maths': {
        const mm = m as Extract<FloorInput, { k: 'maths' }>;
        if (!f.victims.includes(s.id)) return;
        const at = f.at[s.id] ?? 0;
        if (mm.n !== at) return;
        const p = f.problems[s.id]![at];
        if (!p) return;
        if (mm.i === p.a) f.scores[s.id] = (f.scores[s.id] ?? 0) + 1;
        f.at[s.id] = at + 1;
        break;
      }
      case 'lights': {
        const c = (m as Extract<FloorInput, { k: 'lights' }>).c;
        if (!f.victims.includes(s.id) || s.done || now < f.showAt + f.seq.length * f.step || ![0, 1, 2, 3].includes(c)) return;
        const inp = (f.inputs[s.id] ??= []);
        inp.push(c);
        if (c !== f.seq[inp.length - 1]) { f.failed.push(s.id); s.done = true; }
        else if (inp.length === f.seq.length) s.done = true;
        break;
      }
      case 'jury': {
        const who = (m as Extract<FloorInput, { k: 'jury' }>).who;
        if (!f.voters.includes(s.id) || !f.victims.includes(who) || s.done) return;
        f.votes[s.id] = who;
        s.done = true;
        break;
      }
      case 'cups': {
        const cup = (m as Extract<FloorInput, { k: 'cups' }>).cup;
        if (!Number.isInteger(cup) || cup < 0 || cup >= f.cups) return;
        if (now < f.switchAt) {
          if (!f.poisoners.includes(s.id) || f.poison[s.id] !== undefined) return;
          f.poison[s.id] = cup;
          s.done = true;
        } else {
          if (!f.victims.includes(s.id) || f.picks[s.id] !== undefined) return;
          f.picks[s.id] = cup;
          s.done = true;
        }
        break;
      }
      case 'cards': {
        const g = (m as Extract<FloorInput, { k: 'cards' }>).g;
        if (!f.victims.includes(s.id) || (g !== 'hi' && g !== 'lo')) return;
        const r = Math.floor((now - f.roundAt) / f.roundMs);
        if (r < 0 || r > 2 || f.guesses[s.id]![r] !== null) return;
        f.guesses[s.id]![r] = g;
        break;
      }
    }
    this.push();
    // Done early?
    const vs = f.victims.map((id) => this.byId(id)!).filter(this.connectedOrBot);
    let all = false;
    if (f.k === 'wheel' || f.k === 'lights') all = vs.every((v) => v.done);
    if (f.k === 'jury') all = f.voters.map((id) => this.byId(id)!).filter(this.connectedOrBot).every((v) => v.done);
    if (f.k === 'cups') all = now >= f.switchAt && vs.every((v) => f.picks[v.id] !== undefined);
    if (all) this.later(900, () => this.floor === f && this.phase === 'floor' && this.endFloor());
    // Cups: all the poison is in — start drinking.
    if (f.k === 'cups' && now < f.switchAt && f.poisoners.map((id) => this.byId(id)!).filter(this.connectedOrBot).every((p) => f.poison[p.id] !== undefined)) {
      const left = this.deadline - now - 12_000;
      if (left > 0) { f.switchAt = now + 800; this.deadline -= left; this.timer?.clear(); this.timer = this.clock.setTimeout(() => this.advance(), this.deadline - now); this.later(800, () => this.floor === f && this.push()); }
    }
  }

  private endFloor(): void {
    const f = this.floor!;
    const dead: string[] = [];
    const now = Date.now();
    switch (f.k) {
      case 'wheel':
        for (const v of f.victims) {
          if (f.stops[v] === undefined) f.stops[v] = wheelAngle(f.t0, f.speed, now);
          const sl = f.slices[sliceAt(f.stops[v]!, f.slices.length)]!;
          if (sl === 'dead') dead.push(v);
          if (sl === 'cash') this.byId(v)!.cash += 500;
        }
        break;
      case 'maths':
        for (const v of f.victims) if ((f.scores[v] ?? 0) < f.need) dead.push(v);
        break;
      case 'lights':
        for (const v of f.victims) if (f.failed.includes(v) || (f.inputs[v]?.length ?? 0) < f.seq.length) dead.push(v);
        break;
      case 'jury': {
        const count = new Map<string, number>();
        for (const v of Object.values(f.votes)) count.set(v, (count.get(v) ?? 0) + 1);
        const max = Math.max(0, ...count.values());
        const top = max ? [...count].filter(([, n]) => n === max).map(([id]) => id) : f.victims;
        dead.push(top[Math.floor(Math.random() * top.length)]!);
        break;
      }
      case 'cups': {
        const votes = new Map<number, number>();
        for (const c of Object.values(f.poison)) votes.set(c, (votes.get(c) ?? 0) + 1);
        const limit = Math.max(1, Math.floor(f.cups / 2));
        let poisoned = [...votes].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => c);
        if (!poisoned.length) poisoned = [Math.floor(Math.random() * f.cups)];
        f.poisoned = poisoned;
        for (const v of f.victims) {
          if (f.picks[v] === undefined) f.picks[v] = Math.floor(Math.random() * f.cups);
          if (poisoned.includes(f.picks[v]!)) dead.push(v);
        }
        break;
      }
      case 'cards':
        f.shown = 4;
        for (const v of f.victims) {
          let right = 0;
          f.guesses[v]!.forEach((g, r) => { if (g && (g === 'hi') === (f.cards[r + 1]! > f.cards[r]!)) right++; });
          if (right < f.need) dead.push(v);
        }
        break;
    }
    f.dead = dead;
    for (const id of dead) { const s = this.byId(id)!; s.alive = false; s.pos = 0; }
    this.deaths = dead;
    this.setPhase('floorResult', T.floorResult);
  }

  private afterFloor(): void {
    this.nextQuestion();
  }

  private haunt(g: Seat, target: string): void {
    const t = this.byId(target);
    if (!t || !t.alive) return;
    for (const s of this.seats) s.hauntedBy = s.hauntedBy.filter((id) => id !== g.id);
    g.haunting = t.id;
    t.hauntedBy.push(g.id);
    this.push();
  }

  // ------------------------------------------------------------------ the final escape

  private startFinal(): void {
    // Everybody died? The richest corpse gets one more chance.
    if (!this.alive().length) {
      const rich = [...this.seats].sort((a, b) => b.cash - a.cash)[0];
      if (rich) rich.alive = true;
    }
    const alive = this.alive();
    const topCash = Math.max(...alive.map((s) => s.cash));
    for (const s of this.seats) {
      s.hauntedBy = [];
      s.haunting = undefined;
      s.pos = s.alive ? 3 + (s.cash === topCash && alive.filter((a) => a.cash === topCash).length === 1 ? 1 : 0) : 0;
    }
    this.final = undefined;
    this.floor = undefined;
    this.q = undefined;
    this.setPhase('finalIntro', T.finalIntro);
  }

  private finalQuestion(): void {
    if (!this.finalDeck.length) this.finalDeck = shuffled(FINAL_SETS);
    const set = this.finalDeck.pop()!;
    const nYes = Math.random() < 0.5 ? 1 : 2;
    const items = shuffled([...shuffled(set.yes).slice(0, nYes).map((t) => ({ t, y: true })), ...shuffled(set.no).slice(0, 3 - nYes).map((t) => ({ t, y: false }))]);
    // The living leader gets one option fewer.
    const hidden: Record<string, number> = {};
    const alive = this.alive();
    const best = Math.max(...alive.map((s) => s.pos));
    const leaders = alive.filter((s) => s.pos === best);
    if (leaders.length === 1 && alive.length + this.seats.filter((s) => !s.alive).length > 1) hidden[leaders[0]!.id] = Math.floor(Math.random() * 3);
    this.final = { prompt: set.prompt, opts: items.map((i) => i.t), hidden, round: (this.final?.round ?? 0) + 1, truthAll: items.map((i) => i.y) };
    this.finalPicks = {};
    this.setPhase('finalQ', T.finalQ);
    for (const b of this.seats.filter((s) => s.bot)) this.later(rnd(3000, 11000), () => {
      const f = this.final!;
      const picks = [0, 1, 2].filter((i) => f.hidden[b.id] !== i && (Math.random() < b.skill + 0.1 ? f.truthAll[i] : !f.truthAll[i] && Math.random() < 0.5));
      this.finalPick(b, picks);
    });
  }

  private finalPick(s: Seat, raw: unknown[]): void {
    if (this.phase !== 'finalQ' || s.done || !this.final) return;
    const picks = [...new Set(raw.filter((x): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) < 3 && this.final!.hidden[s.id] !== x))];
    this.finalPicks[s.id] = picks;
    s.done = true;
    this.push();
    this.checkDone();
  }

  private finalReveal(): void {
    if (this.phase !== 'finalQ') return;
    const f = this.final!;
    const old = new Map(this.seats.map((s) => [s.id, s.pos]));
    const moves: Record<string, number> = {};
    for (const s of this.seats) {
      const p = this.finalPicks[s.id] ?? [];
      const right = p.filter((i) => f.truthAll[i]).length, wrong = p.filter((i) => !f.truthAll[i]).length;
      // A perfect answer (every true item, nothing false, ignoring a hidden one) earns a bonus step.
      const perfect = wrong === 0 && right > 0 && right === f.truthAll.filter((t, i) => t && f.hidden[s.id] !== i).length;
      const n = Math.max(0, right - wrong) + (perfect ? 1 : 0);
      moves[s.id] = n;
      s.pos = s.alive ? s.pos + n : Math.min(TRACK - 1, s.pos + n);
    }
    // Ghosts who catch up with the living take their bodies.
    const swaps: Array<[string, string]> = [];
    const taken = new Set<string>();
    for (const g of this.seats.filter((s) => !s.alive).sort((a, b) => b.pos - a.pos)) {
      const prey = this.seats.filter((s) => s.alive && !taken.has(s.id) && s.pos < TRACK && g.pos >= s.pos && old.get(g.id)! < old.get(s.id)!).sort((a, b) => b.pos - a.pos)[0];
      if (!prey) continue;
      taken.add(prey.id);
      taken.add(g.id);
      g.alive = true;
      prey.alive = false;
      swaps.push([g.id, prey.id]);
    }
    this.final = { ...f, truth: f.truthAll, picks: this.finalPicks, moves, swaps };
    this.setPhase('finalReveal', T.finalReveal);
  }

  private afterFinalReveal(): void {
    const out = this.alive().filter((s) => s.pos >= TRACK).sort((a, b) => b.pos - a.pos || b.cash - a.cash);
    if (out.length || (this.final?.round ?? 0) >= 10) {
      const w = out[0] ?? [...this.alive()].sort((a, b) => b.pos - a.pos || b.cash - a.cash)[0] ?? [...this.seats].sort((a, b) => b.pos - a.pos)[0];
      this.winner = w?.id;
      return this.setPhase('podium', 0);
    }
    this.finalQuestion();
  }

  // ------------------------------------------------------------------ state

  private snapshot(): DwState {
    const q = this.q;
    const revealQ = this.phase === 'reveal' || this.phase === 'floorIntro' || this.phase === 'floor' || this.phase === 'floorResult';
    let final: DwFinal | undefined;
    if (this.final) {
      const { truthAll: _t, ...rest } = this.final;
      final = rest;
    }
    return {
      code: this.roomId,
      phase: this.phase,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, skill: _k, ...p }) => p),
      config: this.config,
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      qNum: this.qNum,
      qTotal: this.qTotal,
      ...(q ? { q: { text: q.text, cat: q.cat, opts: q.opts, ...(revealQ ? { correct: q.right, picks: this.answers } : {}) } } : {}),
      ...(this.floor ? { floor: this.publicFloor(this.floor) } : {}),
      ...(final ? { final } : {}),
      ...(this.winner ? { winner: this.winner } : {}),
      ...(this.deaths ? { deaths: this.deaths } : {}),
    };
  }

  /** The Back Room as phones may see it: no answers, poison or upcoming cards until the result. */
  private publicFloor(f: Floor): Floor {
    if (this.phase === 'floorResult') return f;
    if (f.k === 'maths') return { ...f, problems: Object.fromEntries(Object.entries(f.problems).map(([id, ps]) => [id, ps.map((p) => ({ q: p.q, opts: p.opts, a: -1 }))])) };
    if (f.k === 'cups') return { ...f, poison: Object.fromEntries(Object.keys(f.poison).map((k) => [k, -1])) };
    if (f.k === 'cards') return { ...f, cards: f.cards.map((c, i) => (i < f.shown ? c : 0)) };
    return f;
  }

  private push(): void {
    this.broadcast(DwMsg.State, this.snapshot());
  }
}

function sum(): { q: string; opts: number[]; a: number } {
  const kind = Math.floor(Math.random() * 3);
  let q: string, ans: number;
  if (kind === 0) { const x = 2 + Math.floor(Math.random() * 30), y = 2 + Math.floor(Math.random() * 30); q = `${x} + ${y}`; ans = x + y; }
  else if (kind === 1) { const x = 20 + Math.floor(Math.random() * 40), y = 2 + Math.floor(Math.random() * 19); q = `${x} − ${y}`; ans = x - y; }
  else { const x = 2 + Math.floor(Math.random() * 10), y = 2 + Math.floor(Math.random() * 10); q = `${x} × ${y}`; ans = x * y; }
  const wrong = new Set<number>();
  while (wrong.size < 3) { const w = ans + (Math.floor(Math.random() * 9) - 4 || 5); if (w !== ans && w >= 0) wrong.add(w); }
  const opts = shuffled([ans, ...wrong]);
  return { q, opts, a: opts.indexOf(ans) };
}
