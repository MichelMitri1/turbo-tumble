import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, HB_MAX_BOTS, HB_MAX_FILL, HB_MAX_NAME, HB_MAX_PLAYERS, HB_MAX_TAG, HB_MIN_PLAYERS, HB_VERSION, HbMsg, REACTIONS, STAKES,
  type Drawing, type HbInvention, type HbJoin, type HbPhase, type HbPitch, type HbPlayer, type HbState, type HbYou, type Slide,
} from '../../../client/src/baked/protocol';
import { HOUSE_NAMES, HOUSE_TAGLINES, PROBLEMS, fillProblem, houseInvention, shuffled } from '../../../client/src/baked/content';
import { cleanDrawing, isBlank } from '../../../client/src/baked/sketch';
import { smartFills, smartInventions, type BotInvention } from '../baked/brains';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const cleanText = (raw: unknown, max: number) => String(raw ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanPid = (raw: unknown) => (typeof raw === 'string' ? raw.replace(/[^\w-]/g, '').slice(0, 40) : '');
const T = { intro: 16_000, roundIntro: 11_000, problems: 75_000, choose: 20_000, finalPick: 25_000, invest: 45_000, scores: 10_000 };
const DRAW_MS = { regular: 180_000, final: 150_000 };
/** Phones hand in whatever is on the napkin when their clock hits zero; the server waits this long for it. */
const DRAW_GRACE = 3500;
/** A presenter's slide, at most (they press Next sooner). */
const SLIDE_MS = [16_000, 45_000, 20_000];
/** Test hook: HB_SPEED=0.1 runs every timer 10× faster. */
const SPEED = Math.max(0.02, Number(process.env.HB_SPEED ?? 1) || 1);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;
const wordsIn = (t: string) => t.split(/\s+/).filter(Boolean).length;

interface Seat extends HbPlayer { session: string; pid: string }
/** Joined mid-show and waiting to take an empty seat. */
interface Waiting { pid: string; name: string; avatar: unknown }
interface Problem { id: string; author: string; text: string }
interface Invention { id: string; inventor: string; problem: string; name: string; tagline: string; d: Drawing; house: boolean; raised?: number; funded?: boolean; backers?: Array<{ p: string; chip: number }> }

/**
 * Half-Baked: problems → choose one → sketch an invention → pitch it slide by slide → invest chips →
 * funding. Two or three rounds; the finale has everyone solving one problem picked by the player in last place.
 */
export class BakedRoom extends Room {
  override maxClients = HB_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private waiting = new Map<string, Waiting>();
  private config: HbState['config'] = { bots: 0, length: 'short', hostPitches: false };
  private phase: HbPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private extra: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private nextId = 1;
  private round = 0;
  private prompts = new Map<string, Array<{ tpl: number; text?: string }>>();
  private problems: Problem[] = [];
  private offers = new Map<string, string[]>();
  private solving = new Map<string, string>();
  private inventions: Invention[] = [];
  private order: string[] = [];
  private pitchIdx = 0;
  private slide: Slide = 0;
  private slideStart = 0;
  private hostFor = new Set<string>();
  private revealed = new Set<string>();
  private reacts = new Map<string, number>();
  private lastReact = new Map<string, number>();
  private placed = new Map<string, string[]>();
  private picker: string | undefined;
  private finalProblem: string | undefined;
  private winner: string | undefined;
  /** Every player's best-funded invention of the night (the podium shows the winner's). */
  private best = new Map<string, Invention>();
  private usedTpl = new Set<number>();

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'halfbaked' });

    this.onMessage(HbMsg.Hello, (client) => { client.send(HbMsg.State, this.snapshot()); this.sendYou(client); this.sendArt(client); });
    this.onMessage(HbMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(HbMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(HbMsg.Config, (client, c: Partial<HbState['config']> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c) return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(HB_MAX_BOTS, HB_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (c.length === 'short' || c.length === 'long') this.config.length = c.length;
      if (typeof c.hostPitches === 'boolean') this.config.hostPitches = c.hostPitches;
      this.push();
    });
    this.onMessage(HbMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < HB_MIN_PLAYERS) return client.send(HbMsg.Error, { msg: `You need at least ${HB_MIN_PLAYERS} inventors. Add some bots!` });
      this.reset();
      this.setPhase('intro', T.intro);
    });
    this.onMessage(HbMsg.Problem, (client, m: { slot?: unknown; fill?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && typeof m?.slot === 'number') this.writeProblem(s, m.slot, m.fill);
    });
    this.onMessage(HbMsg.Choose, (client, m: { problem?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && typeof m?.problem === 'string') this.choose(s, m.problem);
    });
    this.onMessage(HbMsg.Invent, (client, m: { d?: unknown; name?: unknown; tagline?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && m) this.invent(s, cleanDrawing(m.d), m.name, m.tagline);
    });
    this.onMessage(HbMsg.Next, (client) => {
      const s = this.bySession(client.sessionId);
      const p = this.currentPitch();
      if (!s || !p || p.inventor !== s.id || this.hostFor.has(p.id)) return;
      // A beat on every slide so the room can take it in.
      const wait = Math.max(0, (this.slide === 1 ? 4000 : 1500) - (Date.now() - this.slideStart));
      const at = `${this.pitchIdx}|${this.slide}`;
      this.later(wait, () => this.phase === 'pitch' && `${this.pitchIdx}|${this.slide}` === at && this.nextSlide());
    });
    this.onMessage(HbMsg.HostPitch, (client) => {
      const s = this.bySession(client.sessionId);
      const p = this.currentPitch();
      if (!s || !p || p.inventor !== s.id || this.hostFor.has(p.id)) return;
      this.hostFor.add(p.id);
      this.startSlide(this.slide);
    });
    this.onMessage(HbMsg.React, (client, m: { k?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      const p = this.currentPitch();
      const k = Number(m?.k);
      if (!s || !p || !Number.isInteger(k) || k < 0 || k >= REACTIONS.length) return;
      const now = Date.now();
      if (now - (this.lastReact.get(s.id) ?? 0) < 350) return;
      this.lastReact.set(s.id, now);
      if (p.inventor !== s.id) this.reacts.set(p.id, (this.reacts.get(p.id) ?? 0) + (k === 2 ? -0.5 : 1));
      this.broadcast(HbMsg.React, { p: s.id, k });
    });
    this.onMessage(HbMsg.Invest, (client, m: { chips?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && Array.isArray(m?.chips)) this.invest(s, m.chips);
    });
    this.onMessage(HbMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (['intro', 'roundIntro', 'funding', 'scores'].includes(this.phase)) this.advance();
    });
    this.onMessage(HbMsg.Claim, (client, m: { id?: unknown } | undefined) => {
      const w = this.waiting.get(client.sessionId);
      const seat = typeof m?.id === 'string' ? this.byId(m.id) : undefined;
      if (!w || !seat) return;
      if (seat.bot || seat.connected) return client.send(HbMsg.Error, { msg: 'Someone just took that seat. Pick another.' });
      this.waiting.delete(client.sessionId);
      this.seatClient(seat, client, w.pid);
    });
    this.onMessage(HbMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.seats = this.seats.filter((s) => s.bot || s.connected);
      for (const s of this.seats) Object.assign(s, { score: 0, done: false, wrote: 0 });
      this.syncBots();
      this.winner = undefined;
      for (const [session, w] of [...this.waiting]) {
        const c = this.clients.find((x) => x.sessionId === session);
        if (!c) continue;
        try { this.newcomer(c, w.name, w.avatar, w.pid); this.waiting.delete(session); } catch (e) { c.send(HbMsg.Error, { msg: (e as Error).message }); }
      }
      this.setPhase('lobby', 0);
    });
  }

  private reset(): void {
    for (const s of this.seats) Object.assign(s, { score: 0, done: false, wrote: 0 });
    this.round = 0;
    this.winner = undefined;
    this.best.clear();
    this.usedTpl.clear();
    this.clearRound();
  }

  private clearRound(): void {
    this.prompts.clear();
    this.problems = [];
    this.offers.clear();
    this.solving.clear();
    this.inventions = [];
    this.order = [];
    this.pitchIdx = 0;
    this.hostFor.clear();
    this.revealed.clear();
    this.reacts.clear();
    this.placed.clear();
    this.picker = undefined;
    this.finalProblem = undefined;
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: HbJoin): void {
    if (o?.version !== HB_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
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
      if (!this.seats.some((s) => !s.bot && !s.connected)) throw new ServerError(4002, 'This expo already started and every seat is taken. Catch the next one!');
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
    this.sendArt(client);
  }

  /** A new inventor, in the lobby. */
  private newcomer(client: Client, name: string, av: unknown, pid: string): void {
    if (this.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new ServerError(4001, `Someone here is already called ${name}. Pick another name.`);
    if (this.humans().length >= HB_MAX_PLAYERS) throw new ServerError(4003, 'The expo is full (8 inventors).');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof av === 'number' && av >= 0 && av < 8 && !taken.has(av) ? Math.floor(av) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    if (this.seats.length >= HB_MAX_PLAYERS) {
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
    return { id, session, pid: '', name, avatar, score: 0, connected: true, bot, vip: false, done: false, wrote: 0 };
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
    // An inventor who walks out mid-pitch: Mister Moolah finishes it.
    const p = this.currentPitch();
    if (p && p.inventor === seat.id && !this.hostFor.has(p.id)) { this.hostFor.add(p.id); this.startSlide(this.slide); }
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
    const want = Math.max(0, Math.min(this.config.bots, HB_MAX_PLAYERS - this.humans().length));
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
  private stakes() {
    return this.isFinal() ? STAKES.final : STAKES.regular[Math.min(this.round, 2) - 1] ?? STAKES.regular[0];
  }

  private clearTimers(): void {
    this.timer?.clear();
    for (const t of this.extra) t.clear();
    this.extra = [];
  }

  private later(ms: number, f: () => void): void {
    this.extra.push(this.clock.setTimeout(f, ms * SPEED));
  }

  private setPhase(p: HbPhase, ms: number, keepTimers = false): void {
    if (!keepTimers) this.clearTimers();
    else this.timer?.clear();
    this.phase = p;
    for (const s of this.seats) s.done = false;
    ms *= SPEED;
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private advance(): void {
    switch (this.phase) {
      case 'intro': return this.roundIntro(1);
      case 'roundIntro': return this.startProblems();
      case 'problems': return this.finishProblems();
      case 'choose': return this.finishChoose();
      case 'finalPick': return this.finishFinalPick();
      case 'draw': return this.finishDraw();
      case 'pitch': return this.nextSlide();
      case 'invest': return this.fund();
      case 'funding': return this.isFinal() ? this.podium() : this.setPhase('scores', T.scores);
      case 'scores': return this.roundIntro(this.round + 1);
    }
  }

  private checkDone(): void {
    const all = (f: (s: Seat) => boolean) => this.seats.filter(this.active).every(f);
    let done = false;
    if (this.phase === 'problems') done = all((s) => (this.prompts.get(s.id) ?? []).every((p) => p.text));
    if (this.phase === 'choose') done = all((s) => this.solving.has(s.id));
    if (this.phase === 'finalPick') done = !!this.finalProblem;
    if (this.phase === 'draw') done = all((s) => this.inventions.some((i) => i.inventor === s.id));
    if (this.phase === 'invest') done = all((s) => this.placed.has(s.id) || this.chipsFor(s) === 0);
    if (done) {
      const p = this.phase;
      this.later(800, () => this.phase === p && this.advance());
    }
  }

  private roundIntro(r: number): void {
    this.round = r;
    this.clearRound();
    this.setPhase('roundIntro', T.roundIntro);
  }

  // ------------------------------------------------------------------ problems

  private startProblems(): void {
    const each = this.isFinal() ? 1 : 2;
    let deck = shuffled(PROBLEMS.map((_, i) => i).filter((i) => !this.usedTpl.has(i)));
    if (deck.length < this.seats.length * each) { this.usedTpl.clear(); deck = shuffled(PROBLEMS.map((_, i) => i)); }
    for (const s of this.seats) {
      const mine = deck.splice(0, each);
      mine.forEach((i) => this.usedTpl.add(i));
      this.prompts.set(s.id, mine.map((tpl) => ({ tpl })));
      s.wrote = 0;
    }
    this.setPhase('problems', T.problems);
    const plan = this.seats.filter((s) => s.bot).flatMap((b) => this.prompts.get(b.id)!.map((p, slot) => ({ b, slot, tpl: p.tpl })));
    if (!plan.length) return;
    let smart: string[] | null = null;
    void smartFills(plan.map((p) => PROBLEMS[p.tpl]!.t)).then((r) => { smart = r; });
    plan.forEach((p, i) => this.later(rnd(T.problems * 0.15, T.problems * 0.5) + p.slot * 5000, () => {
      if (this.phase === 'problems') this.writeProblem(p.b, p.slot, smart?.[i] || pick(PROBLEMS[p.tpl]!.fills));
    }));
  }

  private writeProblem(s: Seat, slot: number, raw: unknown): void {
    const p = this.prompts.get(s.id)?.[slot];
    const fill = cleanText(raw, HB_MAX_FILL).replace(/[.!?]+$/, '');
    if (this.phase !== 'problems' || !p || p.text || !fill) return;
    p.text = fillProblem(PROBLEMS[p.tpl]!.t, fill);
    this.problems.push({ id: `q${this.nextId++}`, author: s.id, text: p.text });
    s.wrote++;
    if ((this.prompts.get(s.id) ?? []).every((x) => x.text)) s.done = true;
    this.push();
    this.checkDone();
  }

  private finishProblems(): void {
    // The house finishes any blank left empty.
    for (const s of this.seats) {
      (this.prompts.get(s.id) ?? []).forEach((p) => {
        if (p.text) return;
        p.text = fillProblem(PROBLEMS[p.tpl]!.t, pick(PROBLEMS[p.tpl]!.fills));
        this.problems.push({ id: `q${this.nextId++}`, author: s.id, text: p.text });
      });
    }
    if (this.isFinal()) return this.startFinalPick();
    // Two problems for each inventor, never their own, each offered once where possible.
    const free = new Set(this.problems.map((p) => p.id));
    for (const s of shuffled(this.seats)) {
      const notMine = this.problems.filter((p) => p.author !== s.id);
      const fresh = shuffled(notMine.filter((p) => free.has(p.id)));
      const pickd = fresh.slice(0, 2);
      if (pickd.length < 2) pickd.push(...shuffled(notMine.filter((p) => !pickd.includes(p))).slice(0, 2 - pickd.length));
      for (const p of pickd) free.delete(p.id);
      this.offers.set(s.id, pickd.map((p) => p.id));
    }
    this.setPhase('choose', T.choose);
    for (const b of this.seats.filter((s) => s.bot)) this.later(rnd(2500, 9000), () => this.choose(b, pick(this.offers.get(b.id)!)));
  }

  private choose(s: Seat, problem: string): void {
    if (this.phase === 'finalPick') {
      if (s.id !== this.picker || this.finalProblem || !this.offers.get(s.id)?.includes(problem)) return;
      this.finalProblem = problem;
      s.done = true;
      this.push();
      return this.checkDone();
    }
    if (this.phase !== 'choose' || this.solving.has(s.id) || !this.offers.get(s.id)?.includes(problem)) return;
    this.solving.set(s.id, problem);
    s.done = true;
    this.push();
    this.checkDone();
  }

  private finishChoose(): void {
    for (const s of this.seats) if (!this.solving.has(s.id)) this.solving.set(s.id, pick(this.offers.get(s.id)!));
    this.startDraw();
  }

  /** The finale: the inventor in last place picks the one problem everybody solves. */
  private startFinalPick(): void {
    const low = Math.min(...this.seats.map((s) => s.score));
    const last = this.seats.filter((s) => s.score === low);
    const picker = pick(last.some((s) => this.active(s)) ? last.filter(this.active) : last);
    this.picker = picker.id;
    this.offers.set(picker.id, shuffled(this.problems).map((p) => p.id));
    this.setPhase('finalPick', T.finalPick);
    if (picker.bot) this.later(rnd(4000, 9000), () => this.choose(picker, pick(this.offers.get(picker.id)!)));
  }

  private finishFinalPick(): void {
    this.finalProblem ??= pick(this.problems).id;
    for (const s of this.seats) this.solving.set(s.id, this.finalProblem);
    this.startDraw();
  }

  private problemText = (id: string | undefined) => this.problems.find((p) => p.id === id)?.text ?? '';

  // ------------------------------------------------------------------ drawing

  private startDraw(): void {
    const ms = this.isFinal() ? DRAW_MS.final : DRAW_MS.regular;
    this.setPhase('draw', ms + DRAW_GRACE);
    this.deadline -= DRAW_GRACE * SPEED;
    const bots = this.seats.filter((s) => s.bot);
    const smart = new Map<string, BotInvention | null>();
    for (const b of bots) {
      void smartInventions([this.problemText(this.solving.get(b.id))]).then((r) => { smart.set(b.id, r?.[0] ?? null); });
      // Hand it in once the idea is ready (and it looks like they worked on it); the house sketches if not.
      const tryHandIn = () => {
        if (this.phase !== 'draw') return;
        const got = smart.get(b.id);
        if (got) return this.invent(b, got.d, got.name, got.tagline);
        if (Date.now() < this.deadline - ms * 0.08 * SPEED && got === undefined) return this.later(2500, tryHandIn);
        const h = houseInvention();
        this.invent(b, h.d, h.name, h.tagline);
      };
      this.later(rnd(ms * 0.3, ms * 0.7), tryHandIn);
    }
  }

  private invent(s: Seat, d: Drawing, name: unknown, tagline: unknown, house = false): void {
    const problem = this.solving.get(s.id);
    if (this.phase !== 'draw' || !problem || this.inventions.some((i) => i.inventor === s.id)) return;
    const blank = isBlank(d);
    const h = blank ? houseInvention() : null;
    this.inventions.push({
      id: `i${this.nextId++}`,
      inventor: s.id,
      problem,
      name: cleanText(name, HB_MAX_NAME) || h?.name || pick(HOUSE_NAMES),
      tagline: cleanText(tagline, HB_MAX_TAG) || h?.tagline || pick(HOUSE_TAGLINES),
      d: h?.d ?? d,
      house: house || blank,
    });
    s.done = true;
    this.push();
    this.checkDone();
  }

  private finishDraw(): void {
    for (const s of this.seats) {
      if (this.inventions.some((i) => i.inventor === s.id)) continue;
      const h = houseInvention();
      this.invent(s, h.d, h.name, h.tagline, true);
    }
    this.order = shuffled(this.inventions).map((i) => i.id);
    this.pitchIdx = 0;
    this.startSlide(0);
  }

  // ------------------------------------------------------------------ pitches

  private currentPitch(): Invention | undefined {
    return this.phase === 'pitch' ? this.inventions.find((i) => i.id === this.order[this.pitchIdx]) : undefined;
  }

  private isHost(inv: Invention): boolean {
    const s = this.byId(inv.inventor);
    return this.config.hostPitches || this.hostFor.has(inv.id) || !s || s.bot || !s.connected;
  }

  private startSlide(k: Slide): void {
    const inv = this.inventions.find((i) => i.id === this.order[this.pitchIdx])!;
    this.slide = k;
    this.slideStart = Date.now();
    if (k >= 1 && !this.revealed.has(inv.id)) {
      this.revealed.add(inv.id);
      this.broadcast(HbMsg.Art, { id: inv.id, d: inv.d });
    }
    const host = this.isHost(inv);
    const ms = host
      ? k === 0 ? 2600 + 380 * wordsIn(this.problemText(inv.problem)) : k === 1 ? 7500 : 3400 + 400 * wordsIn(`${inv.name} ${inv.tagline}`)
      : SLIDE_MS[k]!;
    this.setPhase('pitch', ms);
  }

  private nextSlide(): void {
    if (this.slide < 2) return this.startSlide((this.slide + 1) as Slide);
    if (this.pitchIdx + 1 < this.order.length) {
      this.pitchIdx++;
      return this.startSlide(0);
    }
    this.startInvest();
  }

  // ------------------------------------------------------------------ investing + funding

  private chipsFor(s: Seat): number {
    return Math.min(this.stakes().chips.length, this.inventions.filter((i) => i.inventor !== s.id).length);
  }

  private startInvest(): void {
    this.placed.clear();
    this.setPhase('invest', T.invest);
    for (const b of this.seats.filter((s) => s.bot)) this.later(rnd(5000, 20_000), () => {
      // Bots back what the room liked, with a healthy dose of whim.
      const opts = this.inventions.filter((i) => i.inventor !== b.id).map((i) => ({ id: i.id, w: Math.max(0.2, 1 + (this.reacts.get(i.id) ?? 0) * 0.25 + Math.random() * 2.5) }));
      const chips: string[] = [];
      for (let k = 0; k < this.chipsFor(b); k++) {
        const pool = opts.filter((o) => !chips.includes(o.id));
        let x = Math.random() * pool.reduce((a, o) => a + o.w, 0);
        const o = pool.find((p) => (x -= p.w) <= 0) ?? pool[0]!;
        chips.push(o.id);
      }
      this.invest(b, chips);
    });
  }

  private invest(s: Seat, raw: unknown[]): void {
    if (this.phase !== 'invest' || this.placed.has(s.id)) return;
    const n = this.chipsFor(s);
    const ids = raw.map(String);
    const ok = ids.length === n && new Set(ids).size === n && ids.every((id) => this.inventions.some((i) => i.id === id && i.inventor !== s.id));
    if (!ok) return;
    this.placed.set(s.id, ids);
    s.done = true;
    this.push();
    this.checkDone();
  }

  private fund(): void {
    const st = this.stakes();
    for (const inv of this.inventions) {
      inv.backers = [];
      for (const [p, ids] of this.placed) ids.forEach((id, k) => { if (id === inv.id) inv.backers!.push({ p, chip: st.chips[k]! }); });
      inv.backers.sort((a, b) => b.chip - a.chip);
      inv.raised = inv.backers.reduce((a, b) => a + b.chip, 0);
      inv.funded = inv.raised >= st.goal;
      const maker = this.byId(inv.inventor);
      if (maker) maker.score += inv.raised + (inv.funded ? st.bonus : 0);
      // Backers of a funded invention earn a dividend equal to their chip.
      if (inv.funded) for (const b of inv.backers) { const s = this.byId(b.p); if (s) s.score += b.chip; }
      const prev = this.best.get(inv.inventor);
      if (!prev || (inv.raised ?? 0) > (prev.raised ?? 0)) this.best.set(inv.inventor, inv);
    }
    // Biggest raise revealed last.
    this.inventions.sort((a, b) => (a.raised ?? 0) - (b.raised ?? 0));
    this.setPhase('funding', 5000 + 2600 * this.inventions.length);
  }

  private podium(): void {
    const funded = (s: Seat) => [...this.best.values()].filter((i) => i.inventor === s.id && i.funded).length;
    this.winner = [...this.seats].sort((a, b) => b.score - a.score || funded(b) - funded(a))[0]?.id;
    const show = this.winner ? this.best.get(this.winner) : undefined;
    this.clearRound();
    if (show) {
      this.inventions = [show];
      this.revealed.add(show.id);
      this.broadcast(HbMsg.Art, { id: show.id, d: show.d });
    }
    this.setPhase('podium', 0);
  }

  // ------------------------------------------------------------------ state

  private publicInventions(): HbInvention[] {
    const full = this.phase === 'invest' || this.phase === 'funding' || this.phase === 'podium';
    const list = this.phase === 'pitch' ? this.order.slice(0, this.pitchIdx + 1).map((id) => this.inventions.find((i) => i.id === id)!) : full ? this.inventions : [];
    return list.map((inv) => {
      const live = this.phase === 'pitch' && inv.id === this.order[this.pitchIdx];
      const named = !live || this.slide >= 2;
      return {
        id: inv.id,
        inventor: inv.inventor,
        problem: this.problemText(inv.problem),
        problemBy: this.problems.find((p) => p.id === inv.problem)?.author,
        ...(named ? { name: inv.name, tagline: inv.tagline } : {}),
        ...(inv.house ? { house: true } : {}),
        ...(this.phase === 'funding' || this.phase === 'podium' ? { raised: inv.raised ?? 0, funded: !!inv.funded, backers: inv.backers ?? [] } : {}),
      };
    });
  }

  private snapshot(): HbState {
    const st = this.round ? this.stakes() : STAKES.regular[0];
    const cur = this.currentPitch();
    const pitch: HbPitch | undefined = cur ? { idx: this.pitchIdx, total: this.order.length, inv: cur.id, presenter: cur.inventor, slide: this.slide, host: this.isHost(cur) } : undefined;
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
      chips: [...st.chips],
      goal: st.goal,
      bonus: st.bonus,
      problemsEach: this.round && this.isFinal() ? 1 : 2,
      inventions: this.publicInventions(),
      ...(pitch ? { pitch } : {}),
      ...(this.picker ? { picker: this.picker } : {}),
      ...(this.finalProblem && this.phase !== 'finalPick' ? { finalProblem: this.problemText(this.finalProblem) } : {}),
      ...(this.winner ? { winner: this.winner } : {}),
    };
  }

  private you(s: Seat): HbYou {
    const offers = this.phase === 'choose' || (this.phase === 'finalPick' && s.id === this.picker) ? (this.offers.get(s.id) ?? []) : [];
    const mine = this.inventions.find((i) => i.inventor === s.id);
    return {
      me: s.id,
      prompts: (this.prompts.get(s.id) ?? []).map((p, slot) => ({ slot, tpl: PROBLEMS[p.tpl]!.t, ...(p.text ? { text: p.text } : {}) })),
      offers: offers.map((id) => ({ id, text: this.problemText(id) })),
      ...(this.solving.has(s.id) ? { solving: this.problemText(this.solving.get(s.id)) } : {}),
      invented: !!mine,
      ...(mine ? { mine: mine.id } : {}),
      ...(this.placed.has(s.id) ? { placed: this.placed.get(s.id) } : {}),
    };
  }

  private sendYou(client: Client): void {
    const s = this.bySession(client.sessionId);
    if (s) client.send(HbMsg.You, this.you(s));
    else if (this.waiting.has(client.sessionId)) client.send(HbMsg.You, { pending: true, prompts: [], offers: [], invented: false } satisfies HbYou);
  }

  /** Sketches already revealed, for a phone or screen that just (re)joined. */
  private sendArt(client: Client): void {
    for (const inv of this.inventions) if (this.revealed.has(inv.id)) client.send(HbMsg.Art, { id: inv.id, d: inv.d });
  }

  private push(): void {
    this.broadcast(HbMsg.State, this.snapshot());
    for (const c of this.clients) this.sendYou(c);
  }
}
