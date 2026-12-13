import { Room, ServerError, type Client } from '@colyseus/core';
import {
  FINAL_ROUND, LIKES_EACH, OC_MAX_ANSWER, OC_MAX_BOTS, OC_MAX_FACE, OC_MAX_PLAYERS, OC_MAX_SLOT, OC_MIN_PLAYERS, OC_VERSION, OcMsg,
  type OcConfig, type OcFinal, type OcJoin, type OcPhase, type OcPlayer, type OcPost, type OcState, type OcYou,
} from '../../../client/src/ooc/protocol';
import { BOT_NAMES, PHOTOS, PHOTO_TEMPLATES, QUESTIONS, STOCK_ANSWERS, STOCK_COMMENTS, TEMPLATES, VIRALS, type Template } from '../../../client/src/ooc/content';
import { cleanText, scoreComments, scorePosts, shuffle, twistRing } from '../../../client/src/ooc/rules';
import { botAnswers, botComments, botTwists, smartAvailable } from '../ooc/bots';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';

/** Phase lengths (ms). Answer time is a setting; twisting gets a bit more. */
const T = {
  intro: 6_500,
  introFinal: 7_000,
  twistExtra: 15_000,
  showLead: 5_000,
  showPer: 9_500,
  vote: 35_000,
  resultsLead: 3_500,
  resultsPer: 10_500,
  scores: 8_500,
  finalWrite: 60_000,
  finalVote: 40_000,
  finalResultsBase: 6_000,
  finalResultsPer: 2_000,
};

interface Seat extends OcPlayer {
  session: string;
  face: string;
}

interface Entry {
  author: string;
  twister: string;
  question: string;
  answer?: string;
  autoAnswer?: boolean;
  tpl: Template;
  photos?: string[];
  slot?: string;
  photo?: string;
  autoSlot?: boolean;
}

/**
 * Out of Context: everyone answers an innocent question about themselves; each answer is handed to
 * someone else, who puts it somewhere it really doesn't belong (a one-star review, a reply to Mom,
 * a job interview …). The room votes for the most damning post; twisters score. Round 3 adds photos,
 * round 4 is a comment battle on a viral post. Phones that drop rejoin their seat by name.
 */
export class OocRoom extends Room {
  override maxClients = OC_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config: OcConfig = { bots: 0, smartBots: true, writeTime: 60 };
  private phase: OcPhase = 'lobby';
  private round = 0;
  private idx = -1;
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private botTimers: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private used = { questions: new Set<string>(), templates: new Set<Template>(), photos: new Set<string>(), virals: new Set<number>() };
  private entries: Entry[] = [];
  private posts: OcPost[] = [];
  private order: string[] = [];
  private votes = new Map<string, string>();
  private final: OcFinal | undefined;
  private commentBy = new Map<string, string>(); // comment key → writer id
  private comments = new Map<string, string>(); // writer id → text
  private likes = new Map<string, string[]>();
  private gains: Record<string, number> = {};
  /** Bot lines written ahead (by Claude or the notebook), delivered on a typing delay. */
  private botReady = new Map<string, () => void>();

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'out-of-context' });

    this.onMessage(OcMsg.Hello, (client) => {
      this.sendTo(client);
      client.send(OcMsg.Faces, Object.fromEntries(this.seats.filter((s) => s.face).map((s) => [s.id, s.face])));
    });
    this.onMessage(OcMsg.Face, (client, m: { data?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      const data = typeof m?.data === 'string' ? m.data : '';
      if (!seat || (data && (!/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > OC_MAX_FACE))) return;
      seat.face = data;
      seat.hasFace = !!data;
      this.broadcast(OcMsg.Faces, { [seat.id]: data });
      this.push();
    });
    this.onMessage(OcMsg.Config, (client, c: Partial<OcConfig> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c || typeof c !== 'object') return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(OC_MAX_BOTS, OC_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (typeof c.smartBots === 'boolean') this.config.smartBots = c.smartBots;
      if (typeof c.writeTime === 'number' && [45, 60, 75, 90, 120].includes(c.writeTime)) this.config.writeTime = c.writeTime;
      this.push();
    });
    this.onMessage(OcMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < OC_MIN_PLAYERS) return client.send(OcMsg.Error, { msg: `You need ${OC_MIN_PLAYERS} players — add a bot or two.` });
      for (const s of this.seats) s.score = 0;
      this.round = 0;
      this.nextRound();
    });
    this.onMessage(OcMsg.Again, (client) => {
      if (this.canHost(client) && this.phase === 'podium') this.toLobby();
    });
    this.onMessage(OcMsg.Skip, (client) => {
      if (this.canHost(client) && this.timer) this.advance();
    });
    this.onMessage(OcMsg.Answer, (client, m: { text?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || !m) return;
      const text = cleanText(m.text, OC_MAX_ANSWER);
      if (!text) return;
      if (this.phase === 'answer') {
        const e = this.entries.find((x) => x.author === seat.id);
        if (!e || e.answer) return;
        e.answer = text;
      } else if (this.phase === 'final-write') {
        if (this.comments.has(seat.id)) return;
        this.comments.set(seat.id, text);
      } else return;
      this.afterTask();
    });
    this.onMessage(OcMsg.Twist, (client, m: { slot?: unknown; photo?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || !m || this.phase !== 'twist') return;
      const e = this.entries.find((x) => x.twister === seat.id);
      const slot = cleanText(m.slot, OC_MAX_SLOT);
      if (!e || e.slot || !slot) return;
      if (e.photos) {
        if (typeof m.photo !== 'string' || !e.photos.includes(m.photo)) return;
        e.photo = m.photo;
      }
      e.slot = slot;
      this.afterTask();
    });
    this.onMessage(OcMsg.Vote, (client, m: { key?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || this.phase !== 'vote' || this.votes.has(seat.id) || typeof m?.key !== 'string') return;
      const p = this.posts.find((x) => x.key === m.key);
      if (!p || this.twisterOf(p.key) === seat.id) return;
      this.votes.set(seat.id, p.key);
      this.afterTask();
    });
    this.onMessage(OcMsg.Likes, (client, m: { keys?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || this.phase !== 'final-vote' || this.likes.has(seat.id) || !Array.isArray(m?.keys)) return;
      const keys = [...new Set(m.keys.filter((k): k is string => typeof k === 'string' && this.commentBy.has(k) && this.commentBy.get(k) !== seat.id))];
      if (keys.length !== this.likesFor(seat.id)) return;
      this.likes.set(seat.id, keys);
      this.afterTask();
    });
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: OcJoin): void {
    if (o?.version !== OC_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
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
    if (this.humans().length >= OC_MAX_PLAYERS) throw new ServerError(4003, `That game is full (${OC_MAX_PLAYERS} players).`);
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof o.avatar === 'number' && o.avatar >= 0 && o.avatar < 8 && !taken.has(o.avatar) ? Math.floor(o.avatar) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    this.seats.push({ id: `p${this.nextKey++}`, session: client.sessionId, name, avatar, score: 0, connected: true, bot: false, vip: false, done: false, hasFace: false, face: '' });
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    if (this.seats.length > OC_MAX_PLAYERS) this.config.bots = Math.max(0, this.config.bots - 1);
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
      if (seat.face) this.broadcast(OcMsg.Faces, { [seat.id]: '' });
      this.syncBots();
    }
    if (seat.vip) {
      seat.vip = false;
      this.pickVip();
    }
    this.push();
    this.afterTask();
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
  private seat(id: string): Seat | undefined {
    return this.seats.find((s) => s.id === id);
  }

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, OC_MAX_PLAYERS - this.humans().length));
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
      this.seats.push({ id: `p${this.nextKey++}`, session: '', name: names.pop() ?? `Bot ${bots.length + 1}`, avatar, score: 0, connected: true, bot: true, vip: false, done: false, hasFace: false, face: '' });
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
    this.posts = [];
    this.final = undefined;
    this.gains = {};
    this.setPhase('lobby', 0);
  }

  private nextRound(): void {
    this.round++;
    this.gains = Object.fromEntries(this.seats.map((s) => [s.id, 0]));
    this.posts = [];
    this.order = [];
    this.final = undefined;
    this.setPhase('intro', this.round === FINAL_ROUND ? T.introFinal : T.intro);
  }

  /** The current timer ran out (or the host skipped). */
  private advance(): void {
    /** Next item of show / results; false when there are no more. */
    const step = (per: number, n: number): boolean => {
      if (this.idx + 1 >= n) return false;
      this.setStep(this.idx + 1, per);
      return true;
    };
    switch (this.phase) {
      case 'intro': return this.round === FINAL_ROUND ? this.beginFinalWrite() : this.beginAnswer();
      case 'answer': return this.beginTwist();
      case 'twist': return this.beginShow();
      case 'show': return void (step(T.showPer, this.posts.length) || this.beginVote());
      case 'vote': return this.beginResults();
      case 'results': return void (step(T.resultsPer, this.order.length) || this.setPhase('scores', T.scores));
      case 'scores': return this.nextRound();
      case 'final-write': return this.beginFinalVote();
      case 'final-vote': return this.finalResults();
      case 'final-results': return this.setPhase('podium', 0);
      default:
    }
  }

  private setPhase(p: OcPhase, ms: number, idx = -1): void {
    this.clearTimers();
    this.phase = p;
    this.idx = idx;
    for (const s of this.seats) s.done = false;
    this.armTimer(ms);
    this.push();
  }

  /** Next item within show / results. */
  private setStep(idx: number, ms: number): void {
    this.idx = idx;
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
    this.botReady.clear();
  }

  private pick<T>(pool: T[], used: Set<T>, n: number): T[] {
    let fresh = shuffle(pool.filter((p) => !used.has(p)));
    if (fresh.length < n) {
      for (const p of pool) used.delete(p);
      fresh = shuffle(pool);
    }
    const out = fresh.slice(0, n);
    for (const p of out) used.add(p);
    return out;
  }

  /** Bots "type" their line somewhere in the first part of the timer (sooner once every human is done). */
  private botDeliver(key: string, apply: () => void, ms: number, started: number): void {
    const run = () => {
      if (!this.botReady.has(key)) return;
      this.botReady.delete(key);
      apply();
      this.afterTask();
    };
    this.botReady.set(key, run);
    const at = this.everyHumanDone() ? 500 + Math.random() * 1500 : Math.max(800, Math.min(ms * 0.7, 5000 + Math.random() * ms * 0.5) - (Date.now() - started));
    this.botTimers.push(this.clock.setTimeout(run, at));
  }

  private smart(): boolean {
    return this.config.smartBots && smartAvailable();
  }

  // ---- answer

  private beginAnswer(): void {
    const ring = twistRing(this.seats.map((s) => s.id));
    const qs = this.pick(QUESTIONS, this.used.questions, ring.size);
    const photoRound = this.round === 3;
    const tpls = this.pick(photoRound ? PHOTO_TEMPLATES : TEMPLATES, this.used.templates, ring.size);
    this.entries = [...ring].map(([author, twister], i) => ({
      author, twister, question: qs[i]!, tpl: tpls[i]!,
      ...(photoRound ? { photos: this.pick(Object.keys(PHOTOS), this.used.photos, 4) } : {}),
    }));
    this.setPhase('answer', this.config.writeTime * 1000);
    const bots = this.entries.filter((e) => this.seat(e.author)?.bot);
    if (!bots.length) return;
    const phase = this.phase, round = this.round, started = Date.now(), ms = this.deadline - started;
    void botAnswers(bots.map((e) => e.question), this.smart()).then((texts) => {
      if (this.phase !== phase || this.round !== round) return;
      bots.forEach((e, i) => this.botDeliver(`a:${e.author}`, () => { e.answer ??= texts[i]; }, ms, started));
    });
  }

  // ---- twist

  private beginTwist(): void {
    // Anyone who ran out of time gets an answer from autocorrect.
    const stock = shuffle(STOCK_ANSWERS);
    this.entries.forEach((e, i) => {
      if (!e.answer) { e.answer = stock[i % stock.length]!; e.autoAnswer = true; }
    });
    this.setPhase('twist', this.config.writeTime * 1000 + T.twistExtra);
    const bots = this.entries.filter((e) => this.seat(e.twister)?.bot);
    if (!bots.length) return;
    const phase = this.phase, round = this.round, started = Date.now(), ms = this.deadline - started;
    void botTwists(bots.map((e) => ({ answer: e.answer!, tpl: e.tpl, photos: e.photos })), this.smart()).then((res) => {
      if (this.phase !== phase || this.round !== round) return;
      bots.forEach((e, i) => this.botDeliver(`t:${e.twister}`, () => {
        if (e.slot) return;
        e.slot = res[i]!.slot;
        if (e.photos) e.photo = res[i]!.photo ?? e.photos[0];
      }, ms, started));
    });
  }

  // ---- show + vote + results

  private beginShow(): void {
    this.entries.forEach((e) => {
      if (!e.slot) { e.slot = shuffle(e.tpl.stock)[0]!; e.autoSlot = true; }
      if (e.photos && !e.photo) e.photo = e.photos[0];
    });
    this.posts = shuffle(this.entries).map((e, i) => ({
      key: `k${this.round}${i}`,
      tpl: e.tpl.id,
      slot: e.slot!,
      answer: e.answer!,
      author: e.author,
      ...(e.photo ? { photo: e.photo } : {}),
      ...(e.autoAnswer ? { autoAnswer: true } : {}),
      ...(e.autoSlot ? { autoSlot: true } : {}),
    }));
    this.setPhase('show', T.showLead);
  }

  private twisterOf(key: string): string | undefined {
    const p = this.posts.find((x) => x.key === key);
    return p ? this.entries.find((e) => e.author === p.author)?.twister : undefined;
  }

  private beginVote(): void {
    this.votes.clear();
    this.setPhase('vote', T.vote);
    for (const s of this.seats) if (s.bot) this.botTimers.push(this.clock.setTimeout(() => this.botVote(s.id), 5000 + Math.random() * 14000));
  }

  private botVote(id: string): void {
    if (this.phase !== 'vote' || this.votes.has(id)) return;
    const options = this.posts.filter((p) => this.twisterOf(p.key) !== id);
    if (options.length) this.votes.set(id, options[Math.floor(Math.random() * options.length)]!.key);
    this.afterTask();
  }

  private beginResults(): void {
    scorePosts(this.posts, this.votes, this.round);
    for (const p of this.posts) {
      const e = this.entries.find((x) => x.author === p.author)!;
      p.twister = e.twister;
      p.question = e.question;
      this.award(e.twister, p.points ?? 0);
    }
    // Fewest votes first: the big ones come last.
    this.order = [...this.posts].sort((a, b) => a.votes!.length - b.votes!.length || Math.random() - 0.5).map((p) => p.key);
    this.setPhase('results', T.resultsLead);
  }

  private award(id: string, pts: number): void {
    const s = this.seat(id);
    if (!s || !pts) return;
    s.score += pts;
    this.gains[id] = (this.gains[id] ?? 0) + pts;
  }

  // ---- final: Trending

  private beginFinalWrite(): void {
    const v = this.pick(VIRALS.map((_, i) => i), this.used.virals, 1)[0]!;
    const viral = VIRALS[v]!;
    this.final = { photo: viral.photo, caption: viral.caption, poster: viral.poster, comments: [] };
    this.comments.clear();
    this.commentBy.clear();
    this.likes.clear();
    this.setPhase('final-write', T.finalWrite);
    const bots = this.seats.filter((s) => s.bot);
    if (!bots.length) return;
    const started = Date.now(), ms = this.deadline - started;
    void botComments(viral.caption, viral.photo, bots.length, this.smart()).then((texts) => {
      if (this.phase !== 'final-write') return;
      bots.forEach((b, i) => this.botDeliver(`c:${b.id}`, () => { if (!this.comments.has(b.id)) this.comments.set(b.id, texts[i]!); }, ms, started));
    });
  }

  private beginFinalVote(): void {
    const stock = shuffle(STOCK_COMMENTS);
    let n = 0;
    for (const s of this.seats) if (s.bot && !this.comments.has(s.id)) this.comments.set(s.id, stock[n++ % stock.length]!);
    const entries = shuffle([...this.comments]);
    this.final!.comments = entries.map(([id, text], i) => {
      this.commentBy.set(`c${i}`, id);
      return { key: `c${i}`, text };
    });
    if (entries.length < 2) return this.finalResults();
    this.setPhase('final-vote', T.finalVote);
    for (const s of this.seats) if (s.bot) this.botTimers.push(this.clock.setTimeout(() => this.botLike(s.id), 6000 + Math.random() * 15000));
  }

  /** Likes a player hands out: three, or fewer if there aren't enough other comments. */
  private likesFor(id: string): number {
    return Math.min(LIKES_EACH, [...this.commentBy.values()].filter((w) => w !== id).length);
  }

  private botLike(id: string): void {
    if (this.phase !== 'final-vote' || this.likes.has(id)) return;
    const keys = shuffle([...this.commentBy].filter(([, w]) => w !== id).map(([k]) => k));
    this.likes.set(id, keys.slice(0, this.likesFor(id)));
    this.afterTask();
  }

  private finalResults(): void {
    const f = this.final!;
    f.comments = f.comments.map((c) => ({ ...c, id: this.commentBy.get(c.key) }));
    scoreComments(f.comments, this.likes);
    for (const c of f.comments) this.award(c.id!, c.points ?? 0);
    this.setPhase('final-results', T.finalResultsBase + T.finalResultsPer * f.comments.length);
  }

  // ------------------------------------------------------------------ progress

  private isDone(s: Seat): boolean {
    switch (this.phase) {
      case 'answer': return !!this.entries.find((e) => e.author === s.id)?.answer;
      case 'twist': return !!this.entries.find((e) => e.twister === s.id)?.slot;
      case 'vote': return this.votes.has(s.id) || this.posts.every((p) => this.twisterOf(p.key) === s.id);
      case 'final-write': return this.comments.has(s.id);
      case 'final-vote': return this.likes.has(s.id) || this.likesFor(s.id) === 0;
      default: return false;
    }
  }

  private everyHumanDone(): boolean {
    return this.seats.filter((s) => !s.bot && s.connected).every((s) => this.isDone(s));
  }

  /** Someone finished (or left): move on when everyone's done; hurry the bots when only they remain. */
  private afterTask(): void {
    if (!['answer', 'twist', 'vote', 'final-write', 'final-vote'].includes(this.phase)) return;
    for (const s of this.seats) s.done = this.isDone(s);
    if (this.seats.every((s) => s.done || (!s.bot && !s.connected))) return this.advance();
    if (this.everyHumanDone()) {
      for (const [key, run] of this.botReady) {
        this.botReady.set(key, run);
        this.botTimers.push(this.clock.setTimeout(run, 300 + Math.random() * 1200));
      }
      if (this.phase === 'vote') for (const s of this.seats) if (s.bot && !s.done) this.botTimers.push(this.clock.setTimeout(() => this.botVote(s.id), 500 + Math.random() * 1500));
      if (this.phase === 'final-vote') for (const s of this.seats) if (s.bot && !s.done) this.botTimers.push(this.clock.setTimeout(() => this.botLike(s.id), 500 + Math.random() * 1500));
    }
    this.push();
  }

  // ------------------------------------------------------------------ sync

  private snapshot(): OcState {
    const reveal = this.phase === 'results' || this.phase === 'scores';
    return {
      code: this.roomId,
      phase: this.phase,
      round: this.round,
      idx: this.idx,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, face: _f, ...p }) => p),
      config: { ...this.config },
      smartAvailable: smartAvailable(),
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      ...(this.posts.length ? { posts: reveal ? this.posts : this.posts.map(({ twister: _t, question: _q, votes: _v, points: _p, trending: _tr, ...p }) => p) } : {}),
      ...(reveal ? { order: this.order } : {}),
      // Who wrote which comment stays secret until the results.
      ...(this.final ? { final: this.phase === 'final-results' || this.phase === 'podium' ? this.final : { ...this.final, comments: this.final.comments.map(({ key, text }) => ({ key, text })) } } : {}),
      ...(this.phase === 'scores' || this.phase === 'podium' ? { gains: this.gains } : {}),
    };
  }

  private you(seat: Seat): OcYou {
    switch (this.phase) {
      case 'answer': {
        const e = this.entries.find((x) => x.author === seat.id);
        return e ? { question: { text: e.question, done: !!e.answer } } : {};
      }
      case 'twist': {
        const e = this.entries.find((x) => x.twister === seat.id);
        return e ? { twist: { answer: e.answer!, author: e.author, tpl: e.tpl.id, ...(e.photos ? { photos: e.photos } : {}), done: !!e.slot } } : {};
      }
      case 'show':
      case 'vote':
        return { ownKey: this.posts.find((p) => this.twisterOf(p.key) === seat.id)?.key, voted: this.votes.has(seat.id) };
      case 'final-write': return { done: this.comments.has(seat.id) };
      case 'final-vote': return { ownKey: [...this.commentBy].find(([, w]) => w === seat.id)?.[0], voted: this.likes.has(seat.id) };
      default: return {};
    }
  }

  private sendTo(client: Client): void {
    client.send(OcMsg.State, this.snapshot());
    const seat = this.bySession(client.sessionId);
    if (seat) client.send(OcMsg.You, this.you(seat));
  }

  private push(): void {
    const st = this.snapshot();
    for (const c of this.clients) {
      c.send(OcMsg.State, st);
      const seat = this.bySession(c.sessionId);
      if (seat) c.send(OcMsg.You, this.you(seat));
    }
  }
}

