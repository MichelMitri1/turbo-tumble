import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BF_BONUS, BF_MAX_BOTS, BF_MAX_LINE, BF_MAX_PLAYERS, BF_MAX_WORD, BF_MIN_PLAYERS, BF_POT, BF_ROUNDS, BF_VERSES, BF_VERSION, BOT_NAMES,
  BfMsg, HOUSE_AVATAR, HOUSE_NAME, REACTIONS, rapMs,
  type BfBattle, type BfJoin, type BfPhase, type BfPlayer, type BfRap, type BfShow, type BfState, type BfVerse, type BfYou,
} from '../../../client/src/bars/protocol';
import { CAT_LABEL, FIRST_LINES, SIGNS, botVerse, censor, fillOpp, houseLine, shuffled, suggestions, type Cat } from '../../../client/src/bars/content';
import { smartVerses } from '../bars/wit';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const cleanText = (raw: unknown, max: number) => String(raw ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const T = { intro: 14_000, roundIntro: 8_000, battleIntro: 6_000, result: 10_000, scores: 9_000 };
const WRITE_MS = { normal: 120_000, extended: 200_000 };
const VOTE_MS = { normal: 15_000, extended: 25_000 };
/** The beat starts this long after the rap phase does, so every screen is ready. */
const LEAD_IN = 900;
/** Cheers from one phone that count, per rap. */
const MAX_CHEERS = 25;
/** BF_DEBUG=1 (tests): raps take a moment instead of 25 s. */
const FAST = process.env.BF_DEBUG === '1';
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const r100 = (n: number) => Math.round(n / 100) * 100;

interface Seat extends BfPlayer { session: string }
interface Draft { a: string; cat: Cat; word?: string; b?: string; house?: boolean }

/**
 * Bar Fight: three rounds; everyone is paired for a battle each round (random, random, then by the
 * standings); each player writes two verses (fill the blank, then a line that rhymes); the Beatbots
 * perform them over the beat while the room cheers; then everyone not in the battle votes.
 */
export class BarRoom extends Room {
  override maxClients = BF_MAX_PLAYERS + 200;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private audience = new Map<string, { vote?: number; cheers: number; lastFx: number[] }>();
  private config: BfState['config'] = { bots: 0, family: false, extended: false };
  private phase: BfPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private extra: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private round = 0;
  private pairs: Array<[string, string]> = [];
  private pastPairs = new Set<string>();
  private drafts = new Map<string, Draft[]>();
  private battles: BfBattle[] = [];
  private battleIdx = 0;
  private turn = 0;
  private t0 = 0;
  private fire: [number, number] = [0, 0];
  private boo: [number, number] = [0, 0];
  private cheerCount = new Map<string, number>();
  private votes = new Map<string, number>();
  private result: BfShow['result'];
  private signs: string[] = shuffled(SIGNS).slice(0, 8);
  private winner: string | undefined;
  private fxTimes = new Map<string, number[]>();
  private pushQueued = false;
  private usedWords = new Set<string>();

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'barfight' });

    this.onMessage(BfMsg.Hello, (client) => { client.send(BfMsg.State, this.snapshot()); this.sendYou(client); });
    this.onMessage(BfMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(BfMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(BfMsg.Config, (client, c: Partial<BfState['config']> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c) return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(BF_MAX_BOTS, BF_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (typeof c.family === 'boolean') this.config.family = c.family;
      if (typeof c.extended === 'boolean') this.config.extended = c.extended;
      this.push();
    });
    this.onMessage(BfMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < BF_MIN_PLAYERS) return client.send(BfMsg.Error, { msg: `You need at least ${BF_MIN_PLAYERS} rappers. Add some bots!` });
      this.reset();
      this.setPhase('intro', T.intro);
    });
    this.onMessage(BfMsg.Write, (client, m: { verse?: unknown; word?: unknown; line?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && m) this.write(s, m.verse, m.word, m.line);
    });
    this.onMessage(BfMsg.Cheer, (client, m: { up?: unknown } | undefined) => this.cheer(client.sessionId, m?.up === true));
    this.onMessage(BfMsg.React, (client, m: { k?: unknown } | undefined) => this.react(client.sessionId, m?.k));
    this.onMessage(BfMsg.Vote, (client, m: { side?: unknown } | undefined) => {
      if (m?.side !== 0 && m?.side !== 1) return;
      const a = this.audience.get(client.sessionId);
      if (a) {
        if (this.phase === 'vote' && a.vote === undefined) { a.vote = m.side; this.sendYou(client); this.pushSoon(); }
        return;
      }
      const s = this.bySession(client.sessionId);
      if (s) this.vote(s, m.side);
    });
    this.onMessage(BfMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (['intro', 'roundIntro', 'battleIntro', 'result', 'scores'].includes(this.phase)) this.advance();
    });
    this.onMessage(BfMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.seats = this.seats.filter((s) => !s.house && (s.bot || s.connected));
      for (const s of this.seats) Object.assign(s, { score: 0, done: false, wrote: 0 });
      this.syncBots();
      this.winner = undefined;
      this.signs = shuffled(SIGNS).slice(0, 8);
      this.setPhase('lobby', 0);
    });
  }

  private reset(): void {
    this.seats = this.seats.filter((s) => !s.house);
    for (const s of this.seats) Object.assign(s, { score: 0, done: false, wrote: 0 });
    // An odd lineup gets the house MC as a sparring partner.
    if (this.seats.length % 2) this.seats.push({ ...this.newSeat(`p${this.nextKey++}`, '', HOUSE_NAME, HOUSE_AVATAR, true), house: true });
    this.round = 0;
    this.pairs = [];
    this.pastPairs.clear();
    this.drafts.clear();
    this.battles = [];
    this.winner = undefined;
    this.usedWords.clear();
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: BfJoin): void {
    if (o?.version !== BF_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
    if (o.role === 'screen') {
      this.screens.add(client.sessionId);
      this.push();
      return;
    }
    if (o.role === 'audience') {
      this.audience.set(client.sessionId, { cheers: 0, lastFx: [] });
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
    if (this.humans().length >= BF_MAX_PLAYERS) throw new ServerError(4003, 'The battle is full (8 rappers). Join the audience!');
    if (this.phase !== 'lobby') throw new ServerError(4002, 'This battle already started. Join the audience!');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof o.avatar === 'number' && o.avatar >= 0 && o.avatar < 8 && !taken.has(o.avatar) ? Math.floor(o.avatar) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    if (this.seats.length >= BF_MAX_PLAYERS) {
      const bot = [...this.seats].reverse().find((s) => s.bot);
      if (bot) { this.seats = this.seats.filter((s) => s !== bot); this.config.bots = Math.max(0, this.config.bots - 1); }
    }
    this.seats.push(this.newSeat(`p${this.nextKey++}`, client.sessionId, name, avatar, false));
    if (!this.seats.some((s) => s.vip && s.connected && !s.bot)) this.pickVip();
    this.push();
  }

  private newSeat(id: string, session: string, name: string, avatar: number, bot: boolean): Seat {
    return { id, session, name, avatar, score: 0, connected: true, bot, vip: false, done: false, wrote: 0 };
  }

  override onLeave(client: Client): void {
    if (this.screens.delete(client.sessionId)) return this.push();
    if (this.audience.delete(client.sessionId)) return this.pushSoon();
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

  private byId(id: string): Seat | undefined {
    return this.seats.find((s) => s.id === id);
  }

  private humans(): Seat[] {
    return this.seats.filter((s) => !s.bot);
  }

  private active = (s: Seat) => s.bot || s.connected;

  private syncBots(): void {
    const want = Math.max(0, Math.min(this.config.bots, BF_MAX_PLAYERS - this.humans().length));
    this.config.bots = want;
    let bots = this.seats.filter((s) => s.bot && !s.house);
    while (bots.length > want) {
      const b = bots.pop()!;
      this.seats = this.seats.filter((s) => s !== b);
    }
    const names = BOT_NAMES.filter((n) => !this.seats.some((s) => s.name === n));
    while (bots.length < want) {
      const taken = new Set(this.seats.map((s) => s.avatar));
      const avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
      this.seats.push(this.newSeat(`p${this.nextKey++}`, '', names.splice(Math.floor(Math.random() * names.length), 1)[0] ?? `Bot ${bots.length + 1}`, avatar, true));
      bots = this.seats.filter((s) => s.bot && !s.house);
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

  private setPhase(p: BfPhase, ms: number): void {
    this.clearTimers();
    this.phase = p;
    for (const s of this.seats) s.done = false;
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private advance(): void {
    switch (this.phase) {
      case 'intro': return this.roundIntro(1);
      case 'roundIntro': return this.startWrite();
      case 'write': return this.finishWrite();
      case 'battleIntro': return this.startRap(0);
      case 'rap': return this.turn === 0 ? this.startRap(1) : this.startVote();
      case 'vote': return this.tally();
      case 'result': return this.battleIdx + 1 < this.battles.length ? this.startBattle(this.battleIdx + 1) : this.setPhase('scores', T.scores);
      case 'scores': return this.round < BF_ROUNDS ? this.roundIntro(this.round + 1) : this.finish();
    }
  }

  private checkDone(): void {
    let done = false;
    const live = this.seats.filter(this.active);
    if (this.phase === 'write') done = live.every((s) => s.wrote >= BF_VERSES);
    if (this.phase === 'vote') done = this.voters().filter(this.active).every((s) => this.votes.has(s.id));
    if (done) {
      const p = this.phase;
      this.later(800, () => this.phase === p && this.advance());
    }
  }

  // ------------------------------------------------------------------ rounds + pairing

  private roundIntro(r: number): void {
    this.round = r;
    this.pairs = this.makePairs(r);
    for (const [a, b] of this.pairs) this.pastPairs.add([a, b].sort().join('|'));
    this.battles = [];
    this.setPhase('roundIntro', T.roundIntro);
  }

  /** Rounds 1 and 2 are random (trying not to repeat); round 3 pairs neighbours in the standings, bottom first. */
  private makePairs(r: number): Array<[string, string]> {
    const players = this.seats.filter((s) => !s.house);
    const house = this.seats.find((s) => s.house);
    const toPairs = (list: Seat[]): Array<[string, string]> => {
      const l = [...list];
      if (house) l.push(house);
      const out: Array<[string, string]> = [];
      for (let i = 0; i + 1 < l.length; i += 2) out.push(Math.random() < 0.5 ? [l[i]!.id, l[i + 1]!.id] : [l[i + 1]!.id, l[i]!.id]);
      return out;
    };
    if (r >= 3) {
      const ranked = [...players].sort((a, b) => b.score - a.score);
      return toPairs(ranked).reverse();
    }
    let best = toPairs(shuffled(players));
    for (let k = 0; k < 60; k++) {
      const repeats = best.filter(([a, b]) => this.pastPairs.has([a, b].sort().join('|'))).length;
      if (!repeats) break;
      const next = toPairs(shuffled(players));
      if (next.filter(([a, b]) => this.pastPairs.has([a, b].sort().join('|'))).length < repeats) best = next;
    }
    return best;
  }

  private opponentOf(id: string): Seat | undefined {
    const p = this.pairs.find((x) => x.includes(id));
    return p ? this.byId(p[0] === id ? p[1] : p[0]) : undefined;
  }

  // ------------------------------------------------------------------ writing

  private startWrite(): void {
    this.drafts.clear();
    for (const s of this.seats) {
      s.wrote = 0;
      const opp = this.opponentOf(s.id)?.name ?? 'you';
      const deck = shuffled(FIRST_LINES);
      const picks: typeof deck = [];
      for (const l of deck) {
        if (picks.length >= BF_VERSES) break;
        if (!picks.some((p) => p.cat === l.cat)) picks.push(l);
      }
      this.drafts.set(s.id, picks.map((l) => ({ a: fillOpp(l.a, opp), cat: l.cat })));
    }
    const ms = WRITE_MS[this.config.extended ? 'extended' : 'normal'];
    this.setPhase('write', ms);
    const bots = this.seats.filter((s) => s.bot);
    if (!bots.length) return;
    const items = bots.flatMap((b) => this.drafts.get(b.id)!.map((d, i) => ({ bot: b, i, d })));
    let smart: Array<{ word: string; b: string }> | null = null;
    void smartVerses(items.map((x) => ({ a: x.d.a, kind: CAT_LABEL[x.d.cat] }))).then((r) => { smart = r; });
    items.forEach((x, k) => this.later((x.bot.house ? rnd(0.1, 0.3) : rnd(0.15, 0.55)) * ms + x.i * rnd(3000, 9000), () => {
      if (this.phase !== 'write') return;
      const s = smart?.[k];
      const v = s?.word && s.b ? s : botVerse(x.d.cat, this.usedWords);
      this.setVerse(x.bot, x.i, v.word, v.b);
    }));
  }

  private write(s: Seat, verse: unknown, word: unknown, line: unknown): void {
    if (this.phase !== 'write' || (verse !== 0 && verse !== 1)) return;
    const w = cleanText(word, BF_MAX_WORD);
    const b = cleanText(line, BF_MAX_LINE);
    if (!w || !b) return;
    this.setVerse(s, verse, w, b);
  }

  private setVerse(s: Seat, i: number, word: string, b: string, house = false): void {
    const d = this.drafts.get(s.id)?.[i];
    if (!d || d.word) return;
    const f = this.config.family ? censor : (t: string) => t;
    d.word = f(word);
    d.b = f(b);
    if (house) d.house = true;
    s.wrote = this.drafts.get(s.id)!.filter((x) => x.word).length;
    this.push();
    this.checkDone();
  }

  private finishWrite(): void {
    // Anyone who ran out of time gets the house's help, like pressing "Write for me".
    for (const s of this.seats) {
      this.drafts.get(s.id)?.forEach((d, i) => {
        if (!d.word) this.setVerse(s, i, suggestions(d.cat, 1)[0]!, houseLine(), true);
      });
    }
    const rap = (id: string): BfRap => ({ by: id, verses: (this.drafts.get(id) ?? []).map((d): BfVerse => ({ a: d.a, word: d.word ?? '', b: d.b ?? '', ...(d.house ? { house: true } : {}) })) });
    this.battles = this.pairs.map(([l, r]) => ({ raps: [rap(l), rap(r)] }));
    this.startBattle(0);
  }

  // ------------------------------------------------------------------ battles

  private startBattle(i: number): void {
    this.battleIdx = i;
    this.votes.clear();
    for (const a of this.audience.values()) a.vote = undefined;
    this.result = undefined;
    this.fire = [0, 0];
    this.boo = [0, 0];
    if (!this.battles[i]) return this.setPhase('scores', T.scores);
    this.setPhase('battleIntro', T.battleIntro);
  }

  private inBattle(id: string): boolean {
    const b = this.battles[this.battleIdx];
    return !!b && b.raps.some((r) => r.by === id);
  }

  private startRap(turn: number): void {
    this.turn = turn;
    this.cheerCount.clear();
    for (const a of this.audience.values()) a.cheers = 0;
    this.t0 = Date.now() + LEAD_IN;
    const ms = FAST ? 1500 : LEAD_IN + rapMs();
    this.setPhase('rap', ms);
    // Bots in the crowd react to the rap.
    for (const b of this.seats.filter((s) => s.bot && !s.house && !this.inBattle(s.id))) {
      const n = Math.floor(rnd(0, 5));
      const up = Math.random() < 0.7;
      for (let k = 0; k < n; k++) this.later(rnd(Math.min(ms - 400, LEAD_IN + 2000), ms - 300), () => this.cheerFrom(b.id, up));
    }
  }

  private cheer(session: string, up: boolean): void {
    const a = this.audience.get(session);
    if (a) {
      if (this.phase !== 'rap' || a.cheers >= MAX_CHEERS) return;
      a.cheers++;
      return this.addCheer(up, undefined);
    }
    const s = this.bySession(session);
    if (s) this.cheerFrom(s.id, up);
  }

  private cheerFrom(id: string, up: boolean): void {
    if (this.phase !== 'rap' || this.inBattle(id)) return;
    const n = this.cheerCount.get(id) ?? 0;
    if (n >= MAX_CHEERS) return;
    this.cheerCount.set(id, n + 1);
    this.addCheer(up, this.byId(id)?.name);
  }

  private addCheer(up: boolean, name: string | undefined): void {
    if (up) this.fire[this.turn]++;
    else this.boo[this.turn]++;
    this.broadcast(BfMsg.Fx, { k: up ? 'cheer' : 'boo', side: this.turn, ...(name ? { name } : {}) });
    this.pushSoon();
  }

  /** Reaction buttons: any phone, any time after the lobby, a few per second at most. */
  private react(session: string, k: unknown): void {
    if (this.phase === 'lobby' || !REACTIONS.some((r) => r.k === k)) return;
    const s = this.bySession(session);
    const a = this.audience.get(session);
    if (!s && !a) return;
    const now = Date.now();
    const times = (this.fxTimes.get(session) ?? []).filter((t) => now - t < 1000);
    if (times.length >= 4) return;
    times.push(now);
    this.fxTimes.set(session, times);
    this.broadcast(BfMsg.Fx, { k, ...(s ? { name: s.name } : {}) });
  }

  /** Everyone not in this battle (and not the house MC) votes. */
  private voters(): Seat[] {
    return this.seats.filter((s) => !s.house && !this.inBattle(s.id));
  }

  private startVote(): void {
    if (!this.voters().length && !this.audience.size) return this.tally();
    this.setPhase('vote', VOTE_MS[this.config.extended ? 'extended' : 'normal']);
    const f = this.fire, bo = this.boo;
    for (const v of this.voters().filter((s) => s.bot)) this.later(rnd(2500, 9000), () => {
      // Bots lean toward the rap the room cheered for.
      const lean = 0.5 + Math.max(-0.3, Math.min(0.3, ((f[0] - bo[0]) - (f[1] - bo[1])) * 0.05));
      this.vote(v, Math.random() < lean ? 0 : 1);
    });
  }

  private vote(s: Seat, side: number): void {
    if (this.phase !== 'vote' || this.votes.has(s.id) || !this.voters().includes(s)) return;
    this.votes.set(s.id, side);
    s.done = true;
    this.push();
    this.checkDone();
  }

  private tally(): void {
    const b = this.battles[this.battleIdx]!;
    const voters: [string[], string[]] = [[], []];
    for (const [id, side] of this.votes) voters[side as 0 | 1].push(id);
    const votes: [number, number] = [voters[0].length, voters[1].length];
    let audience: NonNullable<BfShow['result']>['audience'];
    const av = [...this.audience.values()].filter((a) => a.vote !== undefined);
    if (av.length) {
      const left = av.filter((a) => a.vote === 0).length, right = av.length - left;
      const side = left === right ? -1 : left > right ? 0 : 1;
      audience = { left, right, side };
      if (side >= 0) votes[side as 0 | 1]++;
    }
    const pot = BF_POT[this.round] ?? BF_POT[3]!;
    const bonus = BF_BONUS[this.round] ?? BF_BONUS[3]!;
    const total = votes[0] + votes[1];
    let winner: number;
    let tiebreak: 'cheers' | 'coin' | undefined;
    if (votes[0] !== votes[1]) winner = votes[0] > votes[1] ? 0 : 1;
    else {
      const net = [this.fire[0] - this.boo[0], this.fire[1] - this.boo[1]];
      if (net[0] !== net[1]) { winner = net[0]! > net[1]! ? 0 : 1; tiebreak = 'cheers'; }
      else { winner = Math.random() < 0.5 ? 0 : 1; tiebreak = 'coin'; }
    }
    const share = (k: number) => (total ? votes[k]! / total : 0.5);
    const points: [number, number] = [r100(pot * share(0)), r100(pot * share(1))];
    const cheerBonus: [number, number] = [this.fire[0] > 0 ? bonus : 0, this.fire[1] > 0 ? bonus : 0];
    const winBonus: [number, number] = [winner === 0 ? bonus : 0, winner === 1 ? bonus : 0];
    b.raps.forEach((r, k) => {
      const s = this.byId(r.by);
      if (s) s.score += points[k]! + cheerBonus[k]! + winBonus[k]!;
    });
    this.result = { votes, voters, ...(audience ? { audience } : {}), winner, ...(tiebreak ? { tiebreak } : {}), points, cheerBonus, winBonus };
    this.setPhase('result', T.result);
  }

  private finish(): void {
    this.winner = [...this.seats].filter((s) => !s.house).sort((a, b) => b.score - a.score)[0]?.id;
    this.setPhase('podium', 0);
  }

  // ------------------------------------------------------------------ state

  private show(): BfShow | undefined {
    if (!['battleIntro', 'rap', 'vote', 'result'].includes(this.phase)) return undefined;
    const battle = this.battles[this.battleIdx];
    if (!battle) return undefined;
    return {
      round: this.round,
      no: this.battleIdx + 1,
      total: this.battles.length,
      battle,
      turn: this.turn,
      t0: this.phase === 'rap' ? this.t0 : 0,
      fire: [...this.fire],
      boo: [...this.boo],
      ...(this.result ? { result: this.result } : {}),
    };
  }

  private snapshot(): BfState {
    const show = this.show();
    return {
      code: this.roomId,
      phase: this.phase,
      deadline: this.deadline,
      now: Date.now(),
      players: this.seats.map(({ session: _s, ...p }) => p),
      audience: this.audience.size,
      config: this.config,
      hasScreen: this.screens.size > 0,
      lan: LAN_MODE,
      round: this.round,
      pairs: this.pairs,
      signs: this.signs,
      ...(this.battles.length ? { raps: this.battles } : {}),
      ...(show ? { show } : {}),
      ...(this.winner ? { winner: this.winner } : {}),
    };
  }

  private you(client: Client): BfYou {
    const a = this.audience.get(client.sessionId);
    if (a) return { verses: [], audience: true, ...(a.vote !== undefined ? { voted: a.vote } : {}) };
    const s = this.bySession(client.sessionId);
    if (!s) return { verses: [] };
    const opp = this.opponentOf(s.id);
    return {
      ...(opp && this.phase !== 'lobby' ? { opponent: opp.id } : {}),
      verses: (this.drafts.get(s.id) ?? []).map((d) => ({ a: d.a, kind: CAT_LABEL[d.cat], cat: d.cat, done: !!d.word, ...(d.word ? { word: d.word, b: d.b } : {}) })),
      ...(this.votes.has(s.id) ? { voted: this.votes.get(s.id) } : {}),
    };
  }

  private sendYou(client: Client): void {
    if (this.screens.has(client.sessionId)) return;
    client.send(BfMsg.You, this.you(client));
  }

  /** Cheers come in bursts: batch their state updates. */
  private pushSoon(): void {
    if (this.pushQueued) return;
    this.pushQueued = true;
    this.clock.setTimeout(() => { this.pushQueued = false; this.push(); }, 150);
  }

  private push(): void {
    this.broadcast(BfMsg.State, this.snapshot());
    for (const c of this.clients) this.sendYou(c);
  }
}
