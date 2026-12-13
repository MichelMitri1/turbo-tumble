import { Room, ServerError, type Client } from '@colyseus/core';
import {
  PP_MAX_ANSWER, PP_MAX_BOTS, PP_MAX_PLAYERS, PP_MIN_PLAYERS, PP_VERSION, PpMsg,
  type PpConfig, type PpFinal, type PpJoin, type PpMatchup, type PpPhase, type PpPlayer, type PpState, type PpYou,
} from '../../../client/src/press/protocol';
import { BOT_NAMES, FINAL_PROMPTS, PROMPTS } from '../../../client/src/press/prompts';
import { cleanAnswer, pairRing, scoreFinal, scoreMatchup, shuffle } from '../../../client/src/press/rules';
import { smartAnswers, smartAvailable, stockAnswers } from '../press/wit';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';

/** Phase lengths (ms). Write time is a setting. */
const T = {
  intro: 5200,
  introFinal: 6500,
  vote: 25_000,
  reveal: 9_500,
  revealQuick: 6_500, // forfeits / copycats: nothing to count
  scores: 8_000,
  finalWrite: 60_000,
  finalVote: 45_000,
  finalRevealBase: 5_000,
  finalRevealPer: 1_600,
};

interface Seat extends PpPlayer {
  /** Current session (empty while away or for bots). */
  session: string;
}

interface Assignment {
  pid: number;
  prompt: string;
  writers: [string, string];
  answers: Map<string, string>;
}

/**
 * Punchline Press: the server is the show's producer. Players and screens join by code; the first
 * player is the VIP (starts the game, picks bots). Rounds 1–2: each prompt goes to two players,
 * then each head-to-head is voted on by everyone else. Round 3 (The Front Page): one prompt for all,
 * everyone hands out gold / silver / bronze stamps. Phones that drop rejoin their seat by name.
 */
export class PressRoom extends Room {
  override maxClients = PP_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private config: PpConfig = { bots: 0, smartBots: true, writeTime: 75 };
  private phase: PpPhase = 'lobby';
  private round = 0;
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private botTimers: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private usedPrompts = new Set<string>();
  private assignments: Assignment[] = [];
  private queue: PpMatchup[] = [];
  private matchup: PpMatchup | undefined;
  private votes = new Map<string, 'a' | 'b'>();
  private final: PpFinal | undefined;
  private finalKeys = new Map<string, string>(); // answer key → writer id
  private finalAnswers = new Map<string, string>(); // writer id → text
  private ranks = new Map<string, string[]>();
  private gains: Record<string, number> = {};
  private botText = new Map<string, string>(); // `${pid}:${botId}` → answer, once written

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'punchline-press' });

    this.onMessage(PpMsg.Hello, (client) => this.sendTo(client));
    this.onMessage(PpMsg.Config, (client, c: Partial<PpConfig> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c || typeof c !== 'object') return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        const room = PP_MAX_PLAYERS - this.humans().length;
        this.config.bots = Math.max(0, Math.min(PP_MAX_BOTS, room, Math.round(c.bots)));
        this.syncBots();
      }
      if (typeof c.smartBots === 'boolean') this.config.smartBots = c.smartBots;
      if (typeof c.writeTime === 'number' && [45, 60, 75, 90, 120].includes(c.writeTime)) this.config.writeTime = c.writeTime;
      this.push();
    });
    this.onMessage(PpMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < PP_MIN_PLAYERS) return client.send(PpMsg.Error, { msg: `You need ${PP_MIN_PLAYERS} players — add a bot or two.` });
      this.startGame();
    });
    this.onMessage(PpMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.toLobby();
    });
    this.onMessage(PpMsg.Skip, (client) => {
      if (!this.canHost(client) || !this.timer) return;
      this.advance();
    });
    this.onMessage(PpMsg.Answer, (client, m: { pid?: unknown; text?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || !m) return;
      const text = cleanAnswer(m.text, PP_MAX_ANSWER);
      if (!text) return;
      if (this.phase === 'write') {
        const a = this.assignments.find((x) => x.pid === m.pid && x.writers.includes(seat.id));
        if (!a || a.answers.has(seat.id)) return;
        a.answers.set(seat.id, text);
        this.afterAnswer();
      } else if (this.phase === 'final-write') {
        if (m.pid !== -1 || this.finalAnswers.has(seat.id)) return;
        this.finalAnswers.set(seat.id, text);
        this.afterAnswer();
      }
    });
    this.onMessage(PpMsg.Vote, (client, m: { pick?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || this.phase !== 'vote' || !this.matchup || !m || (m.pick !== 'a' && m.pick !== 'b')) return;
      if (!this.matchup.voters.includes(seat.id) || this.votes.has(seat.id)) return;
      this.votes.set(seat.id, m.pick);
      this.afterVote();
    });
    this.onMessage(PpMsg.Rank, (client, m: { picks?: unknown } | undefined) => {
      const seat = this.bySession(client.sessionId);
      if (!seat || this.phase !== 'final-vote' || !this.final || !m || !Array.isArray(m.picks) || this.ranks.has(seat.id)) return;
      const picks = [...new Set(m.picks.filter((k): k is string => typeof k === 'string' && this.finalKeys.has(k) && this.finalKeys.get(k) !== seat.id))];
      if (picks.length !== this.stampsFor(seat.id)) return;
      this.ranks.set(seat.id, picks);
      this.afterVote();
    });
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: PpJoin): void {
    if (o?.version !== PP_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
    if (o.role === 'screen') {
      this.screens.add(client.sessionId);
      this.push();
      return;
    }
    const name = cleanName(o.name);
    // A phone that dropped (or reloaded) takes its seat back by name.
    const away = this.seats.find((s) => !s.bot && !s.connected && s.name.toLowerCase() === name.toLowerCase());
    if (away) {
      away.session = client.sessionId;
      away.connected = true;
      if (!this.seats.some((s) => s.vip && s.connected)) this.pickVip();
      this.push();
      return;
    }
    const clash = this.seats.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (clash) throw new ServerError(4001, `Someone here is already called ${clash.name}. Pick another name.`);
    if (this.phase !== 'lobby') throw new ServerError(4002, 'That game has already started. Wait for the next one!');
    if (this.humans().length >= PP_MAX_PLAYERS) throw new ServerError(4003, 'That game is full (8 players).');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof o.avatar === 'number' && o.avatar >= 0 && o.avatar < 8 && !taken.has(o.avatar) ? Math.floor(o.avatar) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    const seat: Seat = { id: `p${this.nextKey++}`, session: client.sessionId, name, avatar, score: 0, connected: true, bot: false, vip: false, done: false };
    this.seats.push(seat);
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    // Room for the newcomer: a bot gives up its seat.
    if (this.seats.length > PP_MAX_PLAYERS) {
      this.config.bots = Math.max(0, this.config.bots - 1);
      this.syncBots();
    } else this.syncBots();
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
      this.syncBots();
    }
    if (seat.vip) {
      seat.vip = false;
      this.pickVip();
    }
    this.push();
    // Whoever's left may now all be done.
    if (this.phase === 'write' || this.phase === 'final-write') this.afterAnswer();
    if (this.phase === 'vote' || this.phase === 'final-vote') this.afterVote();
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

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, PP_MAX_PLAYERS - this.humans().length));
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
      const b: Seat = { id: `p${this.nextKey++}`, session: '', name: names.pop() ?? `Bot ${bots.length + 1}`, avatar, score: 0, connected: true, bot: true, vip: false, done: false };
      this.seats.push(b);
      bots = this.seats.filter((s) => s.bot);
    }
  }

  // ------------------------------------------------------------------ flow

  private startGame(): void {
    for (const s of this.seats) s.score = 0;
    this.round = 0;
    this.nextRound();
  }

  private toLobby(): void {
    this.clearTimers();
    this.seats = this.seats.filter((s) => s.bot || s.connected);
    for (const s of this.seats) { s.score = 0; s.done = false; }
    this.syncBots();
    this.round = 0;
    this.matchup = undefined;
    this.final = undefined;
    this.gains = {};
    this.setPhase('lobby', 0);
  }

  private nextRound(): void {
    this.round++;
    this.gains = {};
    this.matchup = undefined;
    this.final = undefined;
    for (const s of this.seats) this.gains[s.id] = 0;
    this.setPhase('intro', this.round === 3 ? T.introFinal : T.intro);
  }

  /** The current timer ran out (or the VIP skipped it). */
  private advance(): void {
    this.clearTimers();
    switch (this.phase) {
      case 'intro':
        return this.round === 3 ? this.beginFinalWrite() : this.beginWrite();
      case 'write':
        return this.endWrite();
      case 'vote':
        return this.reveal();
      case 'reveal':
        return this.nextMatchup();
      case 'scores':
        return this.nextRound();
      case 'final-write':
        return this.endFinalWrite();
      case 'final-vote':
        return this.finalReveal();
      case 'final-reveal':
        return this.setPhase('podium', 0);
      default:
    }
  }

  private setPhase(p: PpPhase, ms: number): void {
    this.phase = p;
    for (const s of this.seats) s.done = false;
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer?.clear();
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private clearTimers(): void {
    this.timer?.clear();
    this.timer = null;
    for (const t of this.botTimers) t.clear();
    this.botTimers = [];
  }

  private pickPrompts(pool: string[], n: number): string[] {
    let fresh = shuffle(pool.filter((p) => !this.usedPrompts.has(p)));
    if (fresh.length < n) {
      for (const p of pool) this.usedPrompts.delete(p);
      fresh = shuffle(pool);
    }
    const out = fresh.slice(0, n);
    for (const p of out) this.usedPrompts.add(p);
    return out;
  }

  // ---- rounds 1–2: write

  private beginWrite(): void {
    const ids = shuffle(this.seats.map((s) => s.id));
    const pairs = pairRing(ids);
    const prompts = this.pickPrompts(PROMPTS, pairs.length);
    this.assignments = pairs.map((w, i) => ({ pid: this.round * 100 + i, prompt: prompts[i]!, writers: w, answers: new Map() }));
    this.botText.clear();
    this.setPhase('write', this.config.writeTime * 1000);
    this.scheduleBots();
  }

  /** Bot answers: Claude (one call for all of them) or stock lines; typed in over the timer. */
  private scheduleBots(): void {
    const jobs: Array<{ key: string; prompt: string; bot: string; apply: (t: string) => void }> = [];
    if (this.phase === 'write') {
      for (const a of this.assignments) for (const w of a.writers) {
        const s = this.seats.find((x) => x.id === w);
        if (s?.bot) jobs.push({ key: `${a.pid}:${w}`, prompt: a.prompt, bot: w, apply: (t) => { if (!a.answers.has(w)) a.answers.set(w, t); } });
      }
    } else {
      for (const s of this.seats) if (s.bot) jobs.push({ key: `-1:${s.id}`, prompt: this.final!.prompt, bot: s.id, apply: (t) => { if (!this.finalAnswers.has(s.id)) this.finalAnswers.set(s.id, t); } });
    }
    if (!jobs.length) return;
    const phase = this.phase;
    const ms = this.deadline - Date.now();
    const deliver = (texts: string[]) => {
      if (this.phase !== phase) return;
      jobs.forEach((j, i) => {
        this.botText.set(j.key, texts[i] || stockAnswers(1, new Set())[0]!);
        // Each bot "finishes typing" somewhere in the first two-thirds of the timer.
        const at = Math.max(600, Math.min(ms * 0.66, 4000 + Math.random() * ms * 0.55) - (Date.now() - started));
        this.botTimers.push(this.clock.setTimeout(() => this.botWrite(j), this.everyoneHumanDone() ? 400 + Math.random() * 900 : at));
      });
    };
    const started = Date.now();
    const stock = () => stockAnswers(jobs.length, new Set());
    if (this.config.smartBots && smartAvailable()) void smartAnswers(jobs.map((j) => j.prompt)).then((t) => deliver(t ?? stock()));
    else deliver(stock());
    // Keep a pointer to the jobs for "hurry up" when every human is done.
    this.pendingBots = jobs;
  }

  private pendingBots: Array<{ key: string; apply: (t: string) => void }> = [];

  private botWrite(j: { key: string; apply: (t: string) => void }): void {
    const t = this.botText.get(j.key);
    if (!t || (this.phase !== 'write' && this.phase !== 'final-write')) return;
    j.apply(t);
    this.afterAnswer();
  }

  private everyoneHumanDone(): boolean {
    return this.seats.filter((s) => !s.bot && s.connected).every((s) => this.isDone(s));
  }

  private isDone(s: Seat): boolean {
    if (this.phase === 'write') return this.assignments.every((a) => !a.writers.includes(s.id) || a.answers.has(s.id));
    if (this.phase === 'final-write') return this.finalAnswers.has(s.id);
    if (this.phase === 'vote') return !this.matchup?.voters.includes(s.id) || this.votes.has(s.id);
    if (this.phase === 'final-vote') return this.stampsFor(s.id) === 0 || this.ranks.has(s.id);
    return false;
  }

  private afterAnswer(): void {
    if (this.phase !== 'write' && this.phase !== 'final-write') return;
    for (const s of this.seats) s.done = this.isDone(s);
    if (this.seats.every((s) => s.done || (!s.bot && !s.connected))) return this.advance();
    // Humans are all done: the bots stop dawdling (if their lines are ready).
    if (this.everyoneHumanDone()) {
      for (const j of this.pendingBots) if (this.botText.has(j.key)) {
        this.botTimers.push(this.clock.setTimeout(() => this.botWrite(j), 300 + Math.random() * 1200));
      }
      this.pendingBots = this.pendingBots.filter((j) => !this.botText.has(j.key));
    }
    this.push();
  }

  private endWrite(): void {
    // Late bots: anything not written by the deadline comes from the notebook.
    const avoid = new Set<string>();
    for (const a of this.assignments) for (const w of a.writers) {
      if (this.seats.find((s) => s.id === w)?.bot && !a.answers.has(w)) a.answers.set(w, this.botText.get(`${a.pid}:${w}`) ?? stockAnswers(1, avoid)[0]!);
    }
    this.queue = this.assignments.map((a, i) => {
      const [wa, wb] = shuffle([...a.writers]) as [string, string];
      return {
        idx: i,
        total: this.assignments.length,
        prompt: a.prompt,
        a: { id: wa, text: a.answers.get(wa) ?? '' },
        b: { id: wb, text: a.answers.get(wb) ?? '' },
        voters: this.seats.filter((s) => s.id !== wa && s.id !== wb).map((s) => s.id),
      };
    });
    this.nextMatchup();
  }

  // ---- rounds 1–2: vote + reveal

  private nextMatchup(): void {
    const m = this.queue.shift();
    if (!m) {
      this.matchup = undefined;
      return this.setPhase('scores', T.scores);
    }
    this.matchup = m;
    this.votes.clear();
    const quick = !m.a.text || !m.b.text || scoreMatchup(m, [], [], this.round).special === 'copycats';
    if (quick) return this.reveal();
    this.setPhase('vote', T.vote);
    for (const id of m.voters) {
      const s = this.seats.find((x) => x.id === id);
      if (!s?.bot) continue;
      this.botTimers.push(this.clock.setTimeout(() => this.botVote(s.id), 4500 + Math.random() * 11000));
    }
  }

  private botVote(id: string): void {
    if (this.phase !== 'vote' || !this.matchup || this.votes.has(id)) return;
    this.votes.set(id, Math.random() < 0.5 ? 'a' : 'b');
    this.afterVote();
  }

  private afterVote(): void {
    if (this.phase !== 'vote' && this.phase !== 'final-vote') return;
    for (const s of this.seats) s.done = this.isDone(s);
    const waiting = this.seats.filter((s) => !s.done && (s.bot || s.connected));
    if (waiting.length === 0) return this.advance();
    // Only bots left to vote: they make up their minds quickly.
    if (waiting.every((s) => s.bot)) {
      for (const s of waiting) this.botTimers.push(this.clock.setTimeout(() => (this.phase === 'vote' ? this.botVote(s.id) : this.botRank(s.id)), 500 + Math.random() * 1500));
    }
    this.push();
  }

  private reveal(): void {
    const m = this.matchup!;
    const votesA = [...this.votes].filter(([, v]) => v === 'a').map(([id]) => id);
    const votesB = [...this.votes].filter(([, v]) => v === 'b').map(([id]) => id);
    m.result = scoreMatchup(m, votesA, votesB, this.round);
    this.award(m.a.id, m.result.pointsA);
    this.award(m.b.id, m.result.pointsB);
    this.setPhase('reveal', m.result.special === 'forfeit' || m.result.special === 'copycats' || m.result.special === 'blank' ? T.revealQuick : T.reveal);
  }

  private award(id: string, pts: number): void {
    const s = this.seats.find((x) => x.id === id);
    if (!s) return;
    s.score += pts;
    this.gains[id] = (this.gains[id] ?? 0) + pts;
  }

  // ---- round 3: The Front Page

  private beginFinalWrite(): void {
    this.final = { prompt: this.pickPrompts(FINAL_PROMPTS, 1)[0]!, answers: [] };
    this.finalAnswers.clear();
    this.finalKeys.clear();
    this.ranks.clear();
    this.botText.clear();
    this.setPhase('final-write', T.finalWrite);
    this.scheduleBots();
  }

  private endFinalWrite(): void {
    for (const s of this.seats) if (s.bot && !this.finalAnswers.has(s.id)) this.finalAnswers.set(s.id, this.botText.get(`-1:${s.id}`) ?? stockAnswers(1, new Set())[0]!);
    const entries = shuffle([...this.finalAnswers]);
    this.final!.answers = entries.map(([id, text], i) => {
      this.finalKeys.set(`k${i}`, id);
      return { key: `k${i}`, text };
    });
    if (entries.length < 2) return this.finalReveal();
    this.setPhase('final-vote', T.finalVote);
    for (const s of this.seats) if (s.bot) this.botTimers.push(this.clock.setTimeout(() => this.botRank(s.id), 6000 + Math.random() * 16000));
  }

  /** How many stamps a player hands out: three, or fewer if there aren't enough other answers. */
  private stampsFor(id: string): number {
    const others = [...this.finalKeys.values()].filter((w) => w !== id).length;
    return Math.min(3, others);
  }

  private botRank(id: string): void {
    if (this.phase !== 'final-vote' || this.ranks.has(id)) return;
    const keys = shuffle([...this.finalKeys].filter(([, w]) => w !== id).map(([k]) => k));
    this.ranks.set(id, keys.slice(0, this.stampsFor(id)));
    this.afterVote();
  }

  private finalReveal(): void {
    const f = this.final!;
    f.answers = f.answers.map((a) => ({ ...a, id: this.finalKeys.get(a.key) }));
    f.results = scoreFinal(this.finalKeys, this.ranks);
    for (const r of f.results) this.award(r.id, r.points);
    this.setPhase('final-reveal', T.finalRevealBase + T.finalRevealPer * f.answers.length);
  }

  // ------------------------------------------------------------------ sync

  private snapshot(): PpState {
    return {
      code: this.roomId,
      phase: this.phase,
      round: this.round,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, ...p }) => p),
      config: { ...this.config },
      smartAvailable: smartAvailable(),
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      // Who wrote which answer stays secret until the reveal.
      ...(this.matchup ? { matchup: this.phase === 'vote' ? { ...this.matchup, a: { id: '', text: this.matchup.a.text }, b: { id: '', text: this.matchup.b.text } } : this.matchup } : {}),
      ...(this.final ? { final: this.final } : {}),
      ...(this.phase === 'scores' || this.phase === 'podium' ? { gains: this.gains } : {}),
    };
  }

  private you(seat: Seat): PpYou {
    if (this.phase === 'write') {
      return { prompts: this.assignments.filter((a) => a.writers.includes(seat.id)).map((a) => ({ pid: a.pid, text: a.prompt, answered: a.answers.has(seat.id) })) };
    }
    if (this.phase === 'final-write' && this.final) return { prompts: [{ pid: -1, text: this.final.prompt, answered: this.finalAnswers.has(seat.id) }] };
    if (this.phase === 'final-vote') return { prompts: [], ownKey: [...this.finalKeys].find(([, w]) => w === seat.id)?.[0], voted: this.ranks.has(seat.id) };
    if (this.phase === 'vote') return { prompts: [], voted: this.votes.has(seat.id) };
    return { prompts: [] };
  }

  private sendTo(client: Client): void {
    client.send(PpMsg.State, this.snapshot());
    const seat = this.bySession(client.sessionId);
    if (seat) client.send(PpMsg.You, this.you(seat));
  }

  private push(): void {
    const st = this.snapshot();
    for (const c of this.clients) {
      c.send(PpMsg.State, st);
      const seat = this.bySession(c.sessionId);
      if (seat) c.send(PpMsg.You, this.you(seat));
    }
  }
}
