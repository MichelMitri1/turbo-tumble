import { Room, ServerError, type Client } from '@colyseus/core';
import {
  FINAL_ROUND, RAPID_POINTS, RB_MAX_BOTS, RB_MAX_FACE, RB_MAX_GUESS, RB_MAX_PLAYERS, RB_MIN_PLAYERS, RB_VERSION, RbMsg,
  type RbConfig, type RbGuess, type RbJoin, type RbPart, type RbPhase, type RbPlayer, type RbRapid, type RbState, type RbTurn, type RbYou,
} from '../../../client/src/roundabout/protocol';
import { BOT_NAMES, PROMPTS, TEMPLATES, type Cat, type Prompt, type Slot } from '../../../client/src/roundabout/content';
import { HELPER_POINTS, cleanText, judge, norm, planSentences, plausibleWrong, shuffle, slotsOf, solvePoints, templateOf, wordLists, type PlannedSentence } from '../../../client/src/roundabout/rules';
import { smartAvailable, smartGuesses } from '../roundabout/bots';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';

const T = {
  intro: 6_500,
  introFinal: 8_000,
  pick: 25_000,
  reveal: 8_000,
  scores: 8_500,
  /** Gap between the final round's automatic sentences. */
  rapidEvery: 6_500,
  rapidTail: 9_000,
  rapidReveal: 7_000,
  /** Minimum gap between a presenter's sentences, and between one player's guesses. */
  sentenceGap: 1_500,
  guessGap: 700,
};

interface Seat extends RbPlayer {
  session: string;
  face: string;
  /** Bots: 0.4 (hopeless) – 1 (sharp). */
  skill: number;
}

/**
 * Roundabout: each turn one player (the presenter) picks a secret person, place, thing or story and
 * describes it only with fill-in-the-blank sentences whose blanks take words from short lists. Everyone
 * else shouts guesses (typed). The first right guess ends the turn: the faster, the more both score.
 * Wrong guesses go up on the board, and the presenter can work them into sentences ("It's like X, but
 * bigger"); a guess that helped earns its guesser a bonus. Round two doubles points. The final round has
 * the game itself describe three things while everyone races.
 */
export class RoundaboutRoom extends Room {
  override maxClients = RB_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config: RbConfig = { bots: 0, smartBots: true, turnTime: 120, rounds: 2 };
  private phase: RbPhase = 'lobby';
  private round = 0;
  private order: string[] = [];
  private turnNo = 0;
  private deadline = 0;
  private phaseStart = 0;
  private timer: { clear(): void } | null = null;
  private botTimers: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private used = new Set<string>();
  private gains: Record<string, number> = {};
  // the current turn
  private options: Prompt[] = [];
  private prompt: Prompt | null = null;
  private words: Record<string, string[]> = {};
  private turn: RbTurn | undefined;
  private mine = new Map<string, RbGuess[]>();
  private lastSentence = 0;
  private lastGuess = new Map<string, number>();
  private helpers = new Set<string>();
  private n = 0;
  private plan: PlannedSentence[] = [];
  /** Smart-bot guesses, cached per sentence count. */
  private smartCache = new Map<number, Promise<string[] | null>>();
  // the final
  private rapidPrompts: Prompt[] = [];
  private rapid: RbRapid | undefined;

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'roundabout' });

    this.onMessage(RbMsg.Hello, (client) => {
      this.sendTo(client);
      client.send(RbMsg.Faces, Object.fromEntries(this.seats.filter((s) => s.face).map((s) => [s.id, s.face])));
    });
    this.onMessage(RbMsg.Face, (client, m: { data?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      const data = typeof m?.data === 'string' ? m.data : '';
      if (!seat || (data && (!/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > RB_MAX_FACE))) return;
      seat.face = data;
      seat.hasFace = !!data;
      this.broadcast(RbMsg.Faces, { [seat.id]: data });
      this.push();
    });
    this.onMessage(RbMsg.Config, (client, c: Partial<RbConfig> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c || typeof c !== 'object') return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(RB_MAX_BOTS, RB_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (typeof c.smartBots === 'boolean') this.config.smartBots = c.smartBots;
      if (typeof c.turnTime === 'number' && [60, 90, 120, 150].includes(c.turnTime)) this.config.turnTime = c.turnTime;
      if (c.rounds === 1 || c.rounds === 2) this.config.rounds = c.rounds;
      this.push();
    });
    this.onMessage(RbMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < RB_MIN_PLAYERS) return client.send(RbMsg.Error, { msg: `You need ${RB_MIN_PLAYERS} players — add a bot.` });
      for (const s of this.seats) s.score = 0;
      this.order = shuffle(this.seats.map((s) => s.id));
      this.round = 0;
      this.nextRound();
    });
    this.onMessage(RbMsg.Again, (client) => {
      if (this.canHost(client) && this.phase === 'podium') this.toLobby();
    });
    this.onMessage(RbMsg.Skip, (client) => {
      if (this.canHost(client) && this.timer) this.advance();
    });
    this.onMessage(RbMsg.Pick, (client, m: { id?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || this.phase !== 'pick' || seat.id !== this.presenter()) return;
      const p = this.options.find((o) => o.id === m?.id);
      if (p) this.beginDescribe(p);
    });
    this.onMessage(RbMsg.Sentence, (client, m: { tpl?: unknown; words?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || seat.id !== this.presenter() || this.phase !== 'describe' || typeof m?.tpl !== 'string' || !Array.isArray(m.words)) return;
      this.sentence(m.tpl, m.words.map((w) => String(w ?? '')));
    });
    this.onMessage(RbMsg.Guess, (client, m: { text?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (seat) this.guess(seat, cleanText(m?.text, RB_MAX_GUESS));
    });
    this.onMessage(RbMsg.GiveUp, (client) => {
      const seat = this.bySession(client.sessionId);
      if (seat && this.phase === 'describe' && seat.id === this.presenter() && this.turn!.sentences.length) {
        this.turn!.gaveUp = true;
        this.beginReveal();
      }
    });
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: RbJoin): void {
    if (o?.version !== RB_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
    if (o.role === 'screen') {
      this.screens.add(client.sessionId);
      return this.push();
    }
    const name = cleanName(o.name);
    const away = this.seats.find((s) => !s.bot && !s.connected && s.name.toLowerCase() === name.toLowerCase());
    if (away) {
      away.session = client.sessionId;
      away.connected = true;
      if (!this.seats.some((s) => s.vip && s.connected)) this.pickVip();
      return this.push();
    }
    const clash = this.seats.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new ServerError(4001, `Someone here is already called ${clash.name}. Pick another name.`);
    if (this.phase !== 'lobby') throw new ServerError(4002, 'That game has already started. Wait for the next one!');
    if (this.humans().length >= RB_MAX_PLAYERS) throw new ServerError(4003, `That game is full (${RB_MAX_PLAYERS} players).`);
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof o.avatar === 'number' && o.avatar >= 0 && o.avatar < 8 && !taken.has(o.avatar) ? Math.floor(o.avatar) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    this.seats.push({ id: `p${this.nextKey++}`, session: client.sessionId, name, avatar, score: 0, connected: true, bot: false, vip: false, done: false, hasFace: false, face: '', skill: 1 });
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    if (this.seats.length > RB_MAX_PLAYERS) this.config.bots = Math.max(0, this.config.bots - 1);
    this.syncBots();
    this.push();
  }

  override onLeave(client: Client): void {
    if (this.screens.delete(client.sessionId)) return this.push();
    const seat = this.bySession(client.sessionId);
    if (!seat) return;
    seat.session = '';
    seat.connected = false;
    if (this.phase === 'lobby') {
      this.seats = this.seats.filter((s) => s !== seat);
      if (seat.face) this.broadcast(RbMsg.Faces, { [seat.id]: '' });
      this.syncBots();
    }
    if (seat.vip) {
      seat.vip = false;
      this.pickVip();
    }
    // A presenter who drops is covered by the autopilot.
    if (seat.id === this.presenter()) {
      if (this.phase === 'pick') this.botTimers.push(this.clock.setTimeout(() => this.autoPick(), 1500));
      if (this.phase === 'describe') this.autoDescribe();
    }
    this.push();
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
  private seat(id: string | undefined): Seat | undefined {
    return this.seats.find((s) => s.id === id);
  }
  private presenter(): string | undefined {
    return this.phase === 'pick' || this.phase === 'describe' || this.phase === 'reveal' ? this.order[this.turnNo] : undefined;
  }
  private autopilot(id: string | undefined): boolean {
    const s = this.seat(id);
    return !s || s.bot || !s.connected;
  }

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, RB_MAX_PLAYERS - this.humans().length));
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
      this.seats.push({ id: `p${this.nextKey++}`, session: '', name: names.pop() ?? `Bot ${bots.length + 1}`, avatar, score: 0, connected: true, bot: true, vip: false, done: false, hasFace: false, face: '', skill: 0.45 + Math.random() * 0.5 });
      bots = this.seats.filter((s) => s.bot);
    }
  }

  // ------------------------------------------------------------------ flow

  private toLobby(): void {
    this.clearTimers();
    this.seats = this.seats.filter((s) => s.bot || s.connected);
    for (const s of this.seats) { s.score = 0; s.done = false; }
    this.syncBots();
    this.round = 0;
    this.turn = undefined;
    this.rapid = undefined;
    this.gains = {};
    this.setPhase('lobby', 0);
  }

  private nextRound(): void {
    this.round = this.round >= this.config.rounds ? FINAL_ROUND : this.round + 1;
    this.gains = Object.fromEntries(this.seats.map((s) => [s.id, 0]));
    // Players who left for good drop out of the presenting order.
    this.order = this.order.filter((id) => this.seat(id));
    this.turnNo = 0;
    this.turn = undefined;
    this.rapid = undefined;
    this.setPhase('intro', this.round === FINAL_ROUND ? T.introFinal : T.intro);
  }

  private advance(): void {
    switch (this.phase) {
      case 'intro': return this.round === FINAL_ROUND ? this.beginRapid(0) : this.beginPick();
      case 'pick': return this.autoPick();
      case 'describe': return this.beginReveal();
      case 'reveal':
        if (this.turnNo + 1 < this.order.length) {
          this.turnNo++;
          return this.beginPick();
        }
        return this.setPhase('scores', T.scores);
      case 'scores': return this.nextRound();
      case 'rapid': return this.rapidReveal();
      case 'rapid-reveal': return this.rapid!.idx + 1 < this.rapidPrompts.length ? this.beginRapid(this.rapid!.idx + 1) : this.setPhase('podium', 0);
      default:
    }
  }

  private setPhase(p: RbPhase, ms: number): void {
    this.clearTimers();
    this.phase = p;
    this.phaseStart = Date.now();
    for (const s of this.seats) s.done = false;
    this.armTimer(ms);
    this.push();
  }

  private armTimer(ms: number): void {
    this.timer?.clear();
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
  }

  private clearTimers(): void {
    this.timer?.clear();
    this.timer = null;
    for (const t of this.botTimers) t.clear();
    this.botTimers = [];
  }

  private later(ms: number, f: () => void): void {
    this.botTimers.push(this.clock.setTimeout(f, ms));
  }

  private smart(): boolean {
    return this.config.smartBots && smartAvailable();
  }

  private freshPrompts(cat: Cat, n: number): Prompt[] {
    let pool = PROMPTS.filter((p) => p.cat === cat && !this.used.has(p.id));
    if (pool.length < n) {
      for (const p of PROMPTS) if (p.cat === cat) this.used.delete(p.id);
      pool = PROMPTS.filter((p) => p.cat === cat);
    }
    return shuffle(pool).slice(0, n);
  }

  // ---- pick

  private beginPick(): void {
    const cats = shuffle(['thing', 'person', 'place', 'story'] as Cat[]).slice(0, 3);
    this.options = cats.map((c) => this.freshPrompts(c, 1)[0]!);
    this.turn = undefined;
    this.prompt = null;
    this.setPhase('pick', T.pick);
    if (this.autopilot(this.presenter())) this.later(2500 + Math.random() * 2000, () => this.autoPick());
  }

  private autoPick(): void {
    if (this.phase !== 'pick') return;
    this.beginDescribe(this.options[Math.floor(Math.random() * this.options.length)]!);
  }

  // ---- describe

  private beginDescribe(p: Prompt): void {
    this.used.add(p.id);
    this.prompt = p;
    this.words = wordLists(p, `${this.roomId}|${this.round}|${this.turnNo}|${p.id}`);
    this.turn = { presenter: this.presenter()!, cat: p.cat, diff: p.diff, sentences: [], guesses: [] };
    this.mine.clear();
    this.helpers.clear();
    this.smartCache.clear();
    this.lastGuess.clear();
    this.lastSentence = 0;
    this.n = 0;
    this.setPhase('describe', this.config.turnTime * 1000);
    if (this.autopilot(this.turn.presenter)) this.autoDescribe();
  }

  /** A bot (or a presenter who dropped) describes from the plan, working in a close guess now and then. */
  private autoDescribe(): void {
    if (this.phase !== 'describe' || !this.prompt) return;
    const p = this.prompt;
    this.plan = planSentences(p).filter((s) => !this.turn!.sentences.some((x) => x.text === this.planText(s)));
    const step = () => {
      if (this.phase !== 'describe' || this.prompt !== p || !this.autopilot(this.turn!.presenter)) return;
      const close = [...this.turn!.guesses].reverse().find((g) => g.close && !this.turn!.sentences.some((s) => s.parts.some((x) => x.g && x.t === g.text)));
      const tpls = this.templates(p);
      if (close && Math.random() < 0.5) {
        const like = tpls.find((t) => /\{guess\}, but/.test(t.text))!;
        this.sentence(like.id, [close.text, p.words.adj[Math.floor(Math.random() * p.words.adj.length)]!]);
      } else if (this.plan.length) {
        const s = this.plan.shift()!;
        this.sentence(s.tpl, s.words);
      } else {
        const wrong = this.turn!.guesses.filter((g) => !g.close).at(-1);
        const not = tpls.find((t) => /not \{guess\}/.test(t.text))!;
        if (wrong) this.sentence(not.id, [wrong.text]);
      }
      this.later(6500 + Math.random() * 4000, step);
    };
    this.later(this.turn!.sentences.length ? 3000 : 2500 + Math.random() * 1500, step);
  }

  private templates(p: Prompt) {
    return TEMPLATES[p.cat];
  }

  private planText(s: PlannedSentence): string {
    const t = this.prompt && templateOf(this.prompt, s.tpl);
    return t ? this.build(t.text, s.words.map((w) => ({ t: w, w: 1 as const }))).text : '';
  }

  /** Assemble parts; "a" → "an" before a vowel. */
  private build(text: string, fills: RbPart[]): { parts: RbPart[]; text: string } {
    const parts: RbPart[] = [];
    let i = 0;
    for (const bit of text.split(/(\{\w+\})/)) {
      if (!bit) continue;
      if (/^\{\w+\}$/.test(bit)) parts.push(fills[i++] ?? { t: '___' });
      else parts.push({ t: bit });
    }
    for (let k = 0; k < parts.length - 1; k++) {
      const next = parts[k + 1]!.t;
      if (/\ba $/.test(parts[k]!.t) && /^[aeiou]/i.test(next)) parts[k] = { ...parts[k]!, t: parts[k]!.t.replace(/a $/, 'an ') };
    }
    return { parts, text: parts.map((x) => x.t).join('') };
  }

  private sentence(tplId: string, words: string[]): void {
    const p = this.prompt;
    if (!p || this.phase !== 'describe' || Date.now() - this.lastSentence < T.sentenceGap) return;
    const t = templateOf(p, tplId);
    if (!t) return;
    const slots = slotsOf(t);
    if (words.length !== slots.length) return;
    const fills: RbPart[] = [];
    for (let i = 0; i < slots.length; i++) {
      const slot: Slot = slots[i]!;
      const w = words[i]!;
      if (slot === 'guess') {
        const g = this.turn!.guesses.find((x) => x.text === w);
        if (!g) return;
        fills.push({ t: g.text, g: g.id });
      } else {
        if (!this.words[slot]?.includes(w)) return;
        fills.push({ t: w, w: 1 });
      }
    }
    const built = this.build(t.text, fills);
    if (this.turn!.sentences.at(-1)?.text === built.text) return;
    for (const f of fills) if (f.g) this.helpers.add(f.g);
    this.lastSentence = Date.now();
    this.turn!.sentences.push({ n: ++this.n, ...built });
    this.push();
    this.botsListen();
  }

  // ---- guessing

  private guess(seat: Seat, text: string): void {
    if (!text) return;
    const now = Date.now();
    if (now - (this.lastGuess.get(seat.id) ?? 0) < T.guessGap) return;
    if (this.phase === 'describe') {
      if (seat.id === this.turn!.presenter || this.turn!.solvedBy || !this.turn!.sentences.length) return;
      const mine = this.mine.get(seat.id) ?? [];
      if (mine.some((g) => norm(g.text) === norm(text))) return;
      this.lastGuess.set(seat.id, now);
      const v = judge(text, this.prompt!);
      const g: RbGuess = { n: ++this.n, id: seat.id, text, ...(v === 'close' ? { close: true } : {}), ...(v === 'right' ? { right: true } : {}) };
      this.mine.set(seat.id, [...mine, g]);
      if (v === 'right') {
        this.turn!.solvedBy = seat.id;
        seat.done = true;
        return this.beginReveal();
      }
      // The same wrong guess from two people shows once.
      if (!this.turn!.guesses.some((x) => norm(x.text) === norm(text))) this.turn!.guesses.push(g);
      this.push();
    } else if (this.phase === 'rapid') {
      const r = this.rapid!;
      if (seat.done || !r.sentences.length) return;
      const mine = this.mine.get(seat.id) ?? [];
      if (mine.some((g) => norm(g.text) === norm(text))) return;
      this.lastGuess.set(seat.id, now);
      const v = judge(text, this.prompt!);
      const g: RbGuess = { n: ++this.n, id: seat.id, text, ...(v === 'close' ? { close: true } : {}), ...(v === 'right' ? { right: true } : {}) };
      this.mine.set(seat.id, [...mine, g]);
      if (v === 'right') {
        seat.done = true;
        const pts = RAPID_POINTS[r.solved.length] ?? 100;
        r.solved.push(seat.id);
        r.points = { ...r.points, [seat.id]: pts };
        this.award(seat.id, pts);
        if (this.seats.every((s) => s.done || (!s.bot && !s.connected))) return this.rapidReveal();
      } else if (!r.guesses.some((x) => norm(x.text) === norm(text))) {
        r.guesses.push(g);
        if (r.guesses.length > 40) r.guesses.shift();
      }
      this.push();
    }
  }

  /** A new sentence went up: every unsolved bot has a think and maybe a guess. */
  private botsListen(): void {
    const sentences = this.phase === 'rapid' ? this.rapid!.sentences : this.turn!.sentences;
    const count = sentences.length;
    const p = this.prompt!;
    const bots = this.seats.filter((s) => s.bot && !s.done && s.id !== this.presenter());
    if (!bots.length) return;
    let smart: Promise<string[] | null> | null = null;
    if (this.smart()) {
      const ruled = (this.phase === 'rapid' ? this.rapid!.guesses : this.turn!.guesses).map((g) => g.text);
      smart = this.smartCache.get(count) ?? smartGuesses(p.cat, sentences.map((s) => s.text), ruled.slice(-15));
      this.smartCache.set(count, smart);
    }
    const phase = this.phase;
    for (const b of bots) {
      const delay = (this.phase === 'rapid' ? 1500 : 2500) + Math.random() * 5000 * (1.4 - b.skill);
      this.later(delay, () => void this.botGuess(b, p, count, phase, smart));
    }
  }

  private async botGuess(b: Seat, p: Prompt, count: number, phase: RbPhase, smart: Promise<string[] | null> | null): Promise<void> {
    if (this.phase !== phase || this.prompt !== p || b.done) return;
    const tried = new Set((this.mine.get(b.id) ?? []).map((g) => norm(g.text)));
    const seen = (this.phase === 'rapid' ? this.rapid!.sentences : this.turn!.sentences).flatMap((s) => s.parts.filter((x) => x.w).map((x) => x.t));
    const diffK = p.diff === 3 ? 0.65 : p.diff === 2 ? 0.85 : 1;
    let text: string | null = null;
    const list = smart ? await smart : null;
    if (this.phase !== phase || this.prompt !== p || b.done) return;
    // Even when the model sees it, a bot only "gets" the answer as often as a person might: early clues rarely, later ones usually.
    const sees = Math.random() < Math.min(0.9, (0.04 + count * 0.12 * b.skill) * diffK);
    if (list?.length) {
      // Sharp bots take the top pick; others wander down the list.
      const options = list.filter((g) => !tried.has(norm(g)) && (sees || judge(g, p) !== 'right'));
      const k = Math.min(options.length - 1, Math.floor(Math.random() * (1 - b.skill) * 4));
      text = options[Math.max(0, k)] ?? plausibleWrong(p, seen, tried);
    } else {
      text = sees && !tried.has(norm(p.answer)) ? p.answer : plausibleWrong(p, seen, tried);
    }
    if (text) this.guess(b, text);
  }

  // ---- reveal

  private beginReveal(): void {
    const t = this.turn!;
    const p = this.prompt!;
    t.answer = p.answer;
    t.points = {};
    t.secs = Math.round((Date.now() - this.phaseStart) / 1000);
    if (t.solvedBy) {
      const frac = Math.max(0, (this.deadline - Date.now()) / (this.config.turnTime * 1000));
      const pts = solvePoints(frac, this.round);
      t.points[t.solvedBy] = pts.guesser;
      t.points[t.presenter] = pts.presenter;
      t.helpers = [...this.helpers].filter((id) => id !== t.solvedBy && id !== t.presenter && this.seat(id));
      for (const id of t.helpers) t.points[id] = (t.points[id] ?? 0) + HELPER_POINTS * this.round;
      for (const [id, pts2] of Object.entries(t.points)) this.award(id, pts2);
    }
    const solver = t.solvedBy;
    this.setPhase('reveal', T.reveal);
    if (solver) this.seat(solver)!.done = true;
  }

  private award(id: string, pts: number): void {
    const s = this.seat(id);
    if (!s || !pts) return;
    s.score += pts;
    this.gains[id] = (this.gains[id] ?? 0) + pts;
  }

  // ---- final: everyone guesses while the game itself describes

  private beginRapid(idx: number): void {
    if (idx === 0) {
      const cats = shuffle(['thing', 'person', 'place', 'story'] as Cat[]).slice(0, 3);
      this.rapidPrompts = cats.map((c) => this.freshPrompts(c, 1)[0]!);
    }
    const p = this.rapidPrompts[idx]!;
    this.used.add(p.id);
    this.prompt = p;
    this.mine.clear();
    this.smartCache.clear();
    this.lastGuess.clear();
    this.n = 0;
    const plan = planSentences(p).slice(0, 7);
    this.rapid = { idx, total: this.rapidPrompts.length, cat: p.cat, sentences: [], guesses: [], solved: [], points: {} };
    this.setPhase('rapid', 1800 + plan.length * T.rapidEvery + T.rapidTail);
    const next = () => {
      if (this.phase !== 'rapid' || this.prompt !== p) return;
      const s = plan.shift();
      if (!s) return;
      const t = templateOf(p, s.tpl)!;
      const built = this.build(t.text, s.words.map((w) => ({ t: w, w: 1 as const })));
      this.rapid!.sentences.push({ n: ++this.n, ...built });
      this.push();
      this.botsListen();
      if (plan.length) this.later(T.rapidEvery, next);
    };
    this.later(1800, next);
  }

  private rapidReveal(): void {
    const r = this.rapid!;
    r.answer = this.prompt!.answer;
    const solved = this.seats.filter((s) => s.done).map((s) => s.id);
    this.setPhase('rapid-reveal', T.rapidReveal);
    for (const id of solved) this.seat(id)!.done = true;
  }

  // ------------------------------------------------------------------ sync

  private snapshot(): RbState {
    const reveal = this.phase === 'reveal';
    const t = this.turn;
    return {
      code: this.roomId,
      phase: this.phase,
      round: this.round,
      rounds: this.config.rounds,
      turnNo: this.turnNo,
      turns: this.order.length,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, face: _f, skill: _k, ...p }) => p),
      config: { ...this.config },
      smartAvailable: smartAvailable(),
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      ...(t ? { turn: reveal ? t : { ...t, answer: undefined } } : this.phase === 'pick' ? { turn: { presenter: this.presenter()!, cat: 'thing' as Cat, diff: 0, sentences: [], guesses: [] } } : {}),
      ...(this.rapid ? { rapid: this.phase === 'rapid-reveal' ? this.rapid : { ...this.rapid, answer: undefined } } : {}),
      ...(this.phase === 'scores' || this.phase === 'podium' ? { gains: this.gains } : {}),
    };
  }

  private you(seat: Seat): RbYou {
    const presenting = seat.id === this.presenter();
    if (this.phase === 'pick' && presenting) return { presenting, options: this.options.map((p) => ({ id: p.id, cat: p.cat, diff: p.diff, answer: p.answer })) };
    if (this.phase === 'describe' && presenting && this.prompt) return { presenting, kit: { answer: this.prompt.answer, cat: this.prompt.cat, words: this.words } };
    if (this.phase === 'describe' || this.phase === 'rapid' || this.phase === 'reveal' || this.phase === 'rapid-reveal') return { presenting, mine: this.mine.get(seat.id) ?? [], solved: seat.done };
    return { presenting };
  }

  private sendTo(client: Client): void {
    client.send(RbMsg.State, this.snapshot());
    const seat = this.bySession(client.sessionId);
    if (seat) client.send(RbMsg.You, this.you(seat));
  }

  private push(): void {
    const st = this.snapshot();
    for (const c of this.clients) {
      c.send(RbMsg.State, st);
      const seat = this.bySession(c.sessionId);
      if (seat) c.send(RbMsg.You, this.you(seat));
    }
  }
}
