import { Room, ServerError, type Client } from '@colyseus/core';
import {
  BOT_NAMES, TC_MAX_BOTS, TC_MAX_PLAYERS, TC_MAX_PUNCH, TC_MAX_WORD, TC_MAX_WORDS_EACH, TC_MIN_PLAYERS, TC_VERSION, TcMsg,
  type TcBeat, type TcEntry, type TcJoin, type TcPhase, type TcPlayer, type TcShow, type TcState, type TcYou,
} from '../../../client/src/crowd/protocol';
import { CATEGORIES, SETUPS, fillSetup, shuffled, type Category } from '../../../client/src/crowd/content';
import { smartPunch, stockPunch } from '../crowd/wit';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { LAN_MODE } from '../lan';

const cleanName = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 14) || 'Player';
const cleanText = (raw: unknown, max: number) => String(raw ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const T = { intro: 13_000, words: 50_000, roundIntro: 10_000, pick: 20_000, vote: 15_000, result: 8_000, scores: 8_000, topWrite: 75_000 };
const WRITE_MS = { short: 150_000, long: 210_000 };
const MULT = [0, 1, 1.5, 2];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const cleanPid = (raw: unknown) => (typeof raw === 'string' ? raw.replace(/[^\w-]/g, '').slice(0, 40) : '');
const wordsIn = (t: string) => t.split(/\s+/).filter(Boolean).length;

interface Seat extends TcPlayer { session: string; pid: string }
/** Joined mid-show and waiting to take an empty seat. */
interface Waiting { pid: string; name: string; avatar: unknown }
interface Joke { id: string; author: string; setup: string; punch: string; top: boolean; used: boolean; house?: boolean }
interface Bout { entries: Array<{ performer: string; joke: string }>; shared: boolean }

/**
 * Tough Crowd: words → writing → three rounds of stand-up (head-to-head, top that, the finale).
 * Phones get their private jokes and writing offers through `tc:you`.
 */
export class CrowdRoom extends Room {
  override maxClients = TC_MAX_PLAYERS + 8;
  private seats: Seat[] = [];
  private screens = new Set<string>();
  private waiting = new Map<string, Waiting>();
  private config: TcState['config'] = { bots: 0, length: 'short', hostReads: false };
  private phase: TcPhase = 'lobby';
  private deadline = 0;
  private timer: { clear(): void } | null = null;
  private extra: Array<{ clear(): void }> = [];
  private nextKey = 1;
  private nextJoke = 1;
  private round = 0;
  private category: Category = CATEGORIES[0]!;
  private words: string[] = [];
  private myWords = new Map<string, string[]>();
  private jokesEach = 2;
  private jokes: Joke[] = [];
  private offers = new Map<string, Array<number[] | null>>();
  private topTask = new Map<string, string>();
  private picks = new Map<string, string>();
  private bouts: Bout[] = [];
  private boutIdx = 0;
  private beats: TcBeat[] = [];
  private beat = 0;
  private beatStart = 0;
  private votes = new Map<string, number>();
  private result: { winners: number[]; ovation: boolean; points: number[]; voters: string[][] } | null = null;
  private winner: string | undefined;
  private usedPunch = new Set<string>();

  override onCreate(): void {
    this.roomId = claimRoomCode();
    void this.setPrivate(true);
    void this.setMetadata({ code: this.roomId, game: 'toughcrowd' });

    this.onMessage(TcMsg.Hello, (client) => { client.send(TcMsg.State, this.snapshot()); this.sendYou(client); });
    this.onMessage(TcMsg.Ping, (client, m: { c?: unknown } | undefined) => {
      if (typeof m?.c === 'number') client.send(TcMsg.Pong, { c: m.c, s: Date.now() });
    });
    this.onMessage(TcMsg.Config, (client, c: Partial<TcState['config']> | undefined) => {
      if (!this.canHost(client) || this.phase !== 'lobby' || !c) return;
      if (typeof c.bots === 'number' && Number.isFinite(c.bots)) {
        this.config.bots = Math.max(0, Math.min(TC_MAX_BOTS, TC_MAX_PLAYERS - this.humans().length, Math.round(c.bots)));
        this.syncBots();
      }
      if (c.length === 'short' || c.length === 'long') this.config.length = c.length;
      if (typeof c.hostReads === 'boolean') this.config.hostReads = c.hostReads;
      this.push();
    });
    this.onMessage(TcMsg.Start, (client) => {
      if (!this.canHost(client) || this.phase !== 'lobby') return;
      if (this.seats.length < TC_MIN_PLAYERS) return client.send(TcMsg.Error, { msg: `You need at least ${TC_MIN_PLAYERS} comedians. Add some bots!` });
      this.reset();
      this.setPhase('intro', T.intro);
    });
    this.onMessage(TcMsg.Word, (client, m: { w?: unknown; remove?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (!s || this.phase !== 'words' || !m) return;
      if (typeof m.remove === 'string') this.removeWord(s, m.remove);
      else this.addWord(s, m.w);
    });
    this.onMessage(TcMsg.Done, (client) => {
      const s = this.bySession(client.sessionId);
      if (s && this.phase === 'words') { s.done = true; this.push(); this.checkDone(); }
    });
    this.onMessage(TcMsg.Write, (client, m: { slot?: unknown; tpl?: unknown; word?: unknown; punch?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && m) this.write(s, m.slot, m.tpl, m.word, m.punch);
    });
    this.onMessage(TcMsg.Pick, (client, m: { joke?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && typeof m?.joke === 'string') this.pick(s, m.joke);
    });
    this.onMessage(TcMsg.Next, (client) => {
      const s = this.bySession(client.sessionId);
      const b = this.beats[this.beat];
      if (!s || this.phase !== 'act' || !b || b.performer !== s.id || b.host) return;
      // Give the room a moment to read a punchline before moving on.
      const wait = b.kind === 'punch' ? Math.max(0, 2500 - (Date.now() - this.beatStart)) : 0;
      const at = this.beat;
      this.later(wait, () => this.phase === 'act' && this.beat === at && this.nextBeat());
    });
    this.onMessage(TcMsg.Read, (client) => {
      const s = this.bySession(client.sessionId);
      if (!s || this.phase !== 'act') return;
      for (let i = this.beat; i < this.beats.length; i++) if (this.beats[i]!.performer === s.id) this.beats[i]!.host = true;
      this.startBeat(this.beat);
    });
    this.onMessage(TcMsg.Top, (client, m: { punch?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s) this.writeTop(s, m?.punch);
    });
    this.onMessage(TcMsg.Vote, (client, m: { entry?: unknown } | undefined) => {
      const s = this.bySession(client.sessionId);
      if (s && typeof m?.entry === 'number') this.vote(s, m.entry);
    });
    this.onMessage(TcMsg.Skip, (client) => {
      if (!this.canHost(client)) return;
      if (['intro', 'roundIntro', 'result', 'scores'].includes(this.phase)) this.advance();
    });
    this.onMessage(TcMsg.Claim, (client, m: { id?: unknown } | undefined) => {
      const w = this.waiting.get(client.sessionId);
      const seat = typeof m?.id === 'string' ? this.byId(m.id) : undefined;
      if (!w || !seat) return;
      if (seat.bot || seat.connected) return client.send(TcMsg.Error, { msg: 'Someone just took that seat. Pick another.' });
      this.waiting.delete(client.sessionId);
      this.seatClient(seat, client, w.pid);
    });
    this.onMessage(TcMsg.Again, (client) => {
      if (!this.canHost(client) || this.phase !== 'podium') return;
      this.seats = this.seats.filter((s) => s.bot || s.connected);
      for (const s of this.seats) Object.assign(s, { score: 0, done: false, wrote: 0 });
      this.syncBots();
      this.winner = undefined;
      // Anyone who was waiting for a seat boards for the next show.
      for (const [session, w] of [...this.waiting]) {
        const c = this.clients.find((x) => x.sessionId === session);
        if (!c) continue;
        try { this.newcomer(c, w.name, w.avatar, w.pid); this.waiting.delete(session); } catch (e) { c.send(TcMsg.Error, { msg: (e as Error).message }); }
      }
      this.setPhase('lobby', 0);
    });
  }

  private reset(): void {
    for (const s of this.seats) Object.assign(s, { score: 0, done: false, wrote: 0 });
    this.round = 0;
    this.category = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)]!;
    this.words = [];
    this.myWords.clear();
    this.jokes = [];
    this.offers.clear();
    this.topTask.clear();
    this.picks.clear();
    this.bouts = [];
    this.winner = undefined;
    this.usedPunch.clear();
    this.jokesEach = this.config.length === 'long' ? 3 : 2;
  }

  // ------------------------------------------------------------------ joining

  override onJoin(client: Client, o: TcJoin): void {
    if (o?.version !== TC_VERSION) throw new ServerError(4000, 'This game was updated — refresh the page.');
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
      if (!this.seats.some((s) => !s.bot && !s.connected)) throw new ServerError(4002, 'This show already started and every seat is taken. Catch the next one!');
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

  /** A new comedian, in the lobby. */
  private newcomer(client: Client, name: string, av: unknown, pid: string): void {
    if (this.seats.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new ServerError(4001, `Someone here is already called ${name}. Pick another name.`);
    if (this.humans().length >= TC_MAX_PLAYERS) throw new ServerError(4003, 'The showboat is full (8 players).');
    const taken = new Set(this.seats.map((s) => s.avatar));
    let avatar = typeof av === 'number' && av >= 0 && av < 8 && !taken.has(av) ? Math.floor(av) : -1;
    if (avatar < 0) avatar = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !taken.has(i)) ?? 0;
    if (this.seats.length >= TC_MAX_PLAYERS) {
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
    // A comedian who walks out mid-bit: the Admiral finishes it.
    if (this.phase === 'act') {
      let changed = false;
      for (let i = this.beat; i < this.beats.length; i++) if (this.beats[i]!.performer === seat.id && !this.beats[i]!.host) { this.beats[i]!.host = true; changed = true; }
      if (changed) this.startBeat(this.beat);
    }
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
    const want = Math.max(0, Math.min(this.config.bots, TC_MAX_PLAYERS - this.humans().length));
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

  private setPhase(p: TcPhase, ms: number, keepTimers = false): void {
    if (!keepTimers) this.clearTimers();
    else this.timer?.clear();
    this.phase = p;
    for (const s of this.seats) s.done = false;
    this.deadline = ms > 0 ? Date.now() + ms : 0;
    this.timer = ms > 0 ? this.clock.setTimeout(() => this.advance(), ms) : null;
    this.push();
  }

  private advance(): void {
    switch (this.phase) {
      case 'intro': return this.startWords();
      case 'words': return this.startWrite();
      case 'write': return this.finishWrite();
      case 'roundIntro': return this.round === 2 ? this.startBout(0) : this.startPick();
      case 'pick': return this.finishPick();
      case 'act': return this.nextBeat();
      case 'vote': return this.tally();
      case 'result': return this.boutIdx + 1 < this.bouts.length ? this.startBout(this.boutIdx + 1) : this.endRound();
      case 'scores': return this.round === 1 ? this.startTopWrite() : this.roundIntro(3);
      case 'topWrite': return this.finishTop();
    }
  }

  private checkDone(): void {
    const all = (f: (s: Seat) => boolean) => this.seats.filter(this.active).every(f);
    let done = false;
    if (this.phase === 'words') done = this.humans().filter((s) => s.connected).every((s) => s.done);
    if (this.phase === 'write') done = all((s) => s.wrote >= this.jokesEach);
    if (this.phase === 'pick') done = all((s) => this.picks.has(s.id));
    if (this.phase === 'topWrite') done = all((s) => !this.topTask.has(s.id) || this.jokes.some((j) => j.top && j.author === s.id));
    if (this.phase === 'vote') done = this.voters().filter(this.active).every((s) => this.votes.has(s.id));
    if (done) {
      const p = this.phase;
      this.later(700, () => this.phase === p && this.advance());
    }
  }

  // ------------------------------------------------------------------ words

  private startWords(): void {
    this.setPhase('words', T.words);
    for (const b of this.seats.filter((s) => s.bot)) {
      const mine = shuffled(this.category.words).slice(0, 3 + Math.floor(Math.random() * 2));
      mine.forEach((w, i) => this.later(rnd(3000, 9000) + i * rnd(3000, 7000), () => this.addWord(b, w)));
    }
  }

  private addWord(s: Seat, raw: unknown): void {
    const w = cleanText(raw, TC_MAX_WORD);
    if (!w || this.phase !== 'words') return;
    const mine = this.myWords.get(s.id) ?? [];
    if (mine.length >= TC_MAX_WORDS_EACH) return;
    if (this.words.some((x) => x.toLowerCase() === w.toLowerCase())) return;
    mine.push(w);
    this.myWords.set(s.id, mine);
    this.words.push(w);
    this.push();
  }

  private removeWord(s: Seat, raw: string): void {
    const mine = this.myWords.get(s.id) ?? [];
    const i = mine.findIndex((x) => x.toLowerCase() === raw.toLowerCase());
    if (i < 0) return;
    const [w] = mine.splice(i, 1);
    this.words = this.words.filter((x) => x !== w);
    this.push();
  }

  // ------------------------------------------------------------------ writing

  private startWrite(): void {
    // Top up a thin pot with the category's own words.
    for (const w of shuffled(this.category.words)) {
      if (this.words.length >= 12) break;
      if (!this.words.some((x) => x.toLowerCase() === w.toLowerCase())) this.words.push(w);
    }
    for (const s of this.seats) {
      const deck = shuffled(SETUPS.map((_, i) => i));
      this.offers.set(s.id, Array.from({ length: this.jokesEach }, (_, k) => deck.slice(k * 3, k * 3 + 3)));
      s.wrote = 0;
    }
    const ms = WRITE_MS[this.config.length];
    this.setPhase('write', ms);
    // Bots: choose setups now, ask the writers' room, then hand jokes in over time.
    const plan: Array<{ bot: Seat; slot: number; tpl: number; word: string; setup: string }> = [];
    for (const b of this.seats.filter((s) => s.bot)) {
      for (let k = 0; k < this.jokesEach; k++) {
        const tpl = this.offers.get(b.id)![k]![Math.floor(Math.random() * 3)]!;
        const word = this.words[Math.floor(Math.random() * this.words.length)]!;
        plan.push({ bot: b, slot: k, tpl, word, setup: fillSetup(SETUPS[tpl]!, word) });
      }
    }
    if (!plan.length) return;
    const stock = stockPunch(plan.length, this.usedPunch);
    let smart: string[] | null = null;
    void smartPunch(plan.map((p) => ({ setup: p.setup }))).then((r) => { smart = r; });
    plan.forEach((p, i) => this.later(rnd(ms * 0.12, ms * 0.5) + p.slot * 4000, () => {
      if (this.phase !== 'write') return;
      const punch = smart?.[i] || stock[i]!;
      this.addJoke(p.bot, p.slot, p.tpl, p.word, punch);
    }));
  }

  private write(s: Seat, slot: unknown, tpl: unknown, word: unknown, punch: unknown): void {
    if (this.phase !== 'write' || typeof slot !== 'number' || typeof tpl !== 'number') return;
    const offer = this.offers.get(s.id)?.[slot];
    const t = offer?.[tpl];
    if (t === undefined) return;
    const w = this.words.find((x) => x.toLowerCase() === String(word ?? '').toLowerCase());
    const p = cleanText(punch, TC_MAX_PUNCH);
    if (!w || !p) return;
    this.addJoke(s, slot, t, w, p);
  }

  private addJoke(s: Seat, slot: number, tpl: number, word: string, punch: string, house = false): void {
    const offers = this.offers.get(s.id);
    if (!offers?.[slot]) return;
    offers[slot] = null;
    this.jokes.push({ id: `j${this.nextJoke++}`, author: s.id, setup: fillSetup(SETUPS[tpl]!, word), punch, top: false, used: false, house });
    s.wrote++;
    this.push();
    this.checkDone();
  }

  private finishWrite(): void {
    // Anyone who ran out of time gets a joke from the house.
    for (const s of this.seats) {
      const offers = this.offers.get(s.id) ?? [];
      offers.forEach((o, k) => {
        if (!o) return;
        this.addJoke(s, k, o[0]!, this.words[Math.floor(Math.random() * this.words.length)]!, stockPunch(1, this.usedPunch)[0]!, true);
      });
    }
    this.roundIntro(1);
  }

  // ------------------------------------------------------------------ rounds

  private roundIntro(r: 1 | 2 | 3): void {
    this.round = r;
    this.boutIdx = 0;
    this.setPhase('roundIntro', T.roundIntro);
  }

  private pickable(s: Seat): Joke[] {
    const mine = this.jokes.filter((j) => j.author === s.id);
    if (this.round === 3) return mine;
    const fresh = mine.filter((j) => !j.used && !j.top);
    return fresh.length ? fresh : mine.filter((j) => !j.top);
  }

  private startPick(): void {
    this.picks.clear();
    this.setPhase('pick', T.pick);
    for (const b of this.seats.filter((s) => s.bot)) this.later(rnd(2000, 8000), () => {
      const opts = this.pickable(b);
      if (opts.length) this.pick(b, opts[Math.floor(Math.random() * opts.length)]!.id);
    });
  }

  private pick(s: Seat, joke: string): void {
    if (this.phase !== 'pick' || !this.pickable(s).some((j) => j.id === joke)) return;
    this.picks.set(s.id, joke);
    s.done = true;
    this.push();
    this.checkDone();
  }

  private finishPick(): void {
    for (const s of this.seats) {
      if (this.picks.has(s.id)) continue;
      const opts = this.pickable(s);
      if (opts.length) this.picks.set(s.id, opts[Math.floor(Math.random() * opts.length)]!.id);
    }
    const order = shuffled(this.seats.filter((s) => this.picks.has(s.id)));
    if (this.round === 3) {
      this.bouts = [{ entries: order.map((s) => ({ performer: s.id, joke: this.picks.get(s.id)! })), shared: false }];
    } else {
      this.bouts = [];
      for (let i = 0; i < order.length; i += 2) {
        const pair = order.slice(i, i + 2);
        if (pair.length === 1 && this.bouts.length) this.bouts[this.bouts.length - 1]!.entries.push({ performer: pair[0]!.id, joke: this.picks.get(pair[0]!.id)! });
        else this.bouts.push({ entries: pair.map((s) => ({ performer: s.id, joke: this.picks.get(s.id)! })), shared: false });
      }
    }
    this.startBout(0);
  }

  // ------------------------------------------------------------------ top that

  private startTopWrite(): void {
    this.topTask.clear();
    const order = shuffled(this.seats);
    const plan: Array<{ writer: Seat; joke: Joke }> = [];
    order.forEach((writer, i) => {
      const author = order[(i + 1) % order.length]!;
      const mine = this.jokes.filter((j) => j.author === author.id && !j.top);
      const pickFrom = mine.filter((j) => !j.used);
      const joke = (pickFrom.length ? pickFrom : mine)[Math.floor(Math.random() * (pickFrom.length || mine.length))];
      if (!joke) return;
      this.topTask.set(writer.id, joke.id);
      plan.push({ writer, joke });
    });
    this.setPhase('topWrite', T.topWrite);
    const bots = plan.filter((p) => p.writer.bot);
    if (!bots.length) return;
    const stock = stockPunch(bots.length, this.usedPunch);
    let smart: string[] | null = null;
    void smartPunch(bots.map((p) => ({ setup: p.joke.setup, toTop: p.joke.punch }))).then((r) => { smart = r; });
    bots.forEach((p, i) => this.later(rnd(12_000, 40_000), () => this.phase === 'topWrite' && this.writeTop(p.writer, smart?.[i] || stock[i]!)));
  }

  private writeTop(s: Seat, raw: unknown, house = false): void {
    const jid = this.topTask.get(s.id);
    const orig = this.jokes.find((j) => j.id === jid);
    const punch = cleanText(raw, TC_MAX_PUNCH);
    if (this.phase !== 'topWrite' || !orig || !punch || this.jokes.some((j) => j.top && j.author === s.id)) return;
    this.jokes.push({ id: `j${this.nextJoke++}`, author: s.id, setup: orig.setup, punch, top: true, used: false, house });
    s.done = true;
    this.push();
    this.checkDone();
  }

  private finishTop(): void {
    this.bouts = [];
    for (const [writer, jid] of this.topTask) {
      const s = this.byId(writer)!;
      if (!this.jokes.some((j) => j.top && j.author === writer)) this.writeTop(s, stockPunch(1, this.usedPunch)[0]!, true);
      const orig = this.jokes.find((j) => j.id === jid)!;
      const top = this.jokes.find((j) => j.top && j.author === writer)!;
      if (orig && top) this.bouts.push({ entries: [{ performer: orig.author, joke: orig.id }, { performer: writer, joke: top.id }], shared: true });
    }
    // Writing just ended inside 'topWrite', so writeTop above may have run with that phase; fine.
    this.roundIntro(2);
  }

  // ------------------------------------------------------------------ on stage

  private startBout(i: number): void {
    this.boutIdx = i;
    const b = this.bouts[i];
    if (!b) return this.endRound();
    const joke = (id: string) => this.jokes.find((j) => j.id === id)!;
    const host = (p: string) => this.config.hostReads || !!this.byId(p)?.bot || !this.byId(p)?.connected;
    this.beats = [];
    if (b.shared) {
      const [a, t] = b.entries;
      this.beats.push({ entry: 0, kind: 'setup', performer: a!.performer, host: host(a!.performer), text: joke(a!.joke).setup });
      this.beats.push({ entry: 0, kind: 'punch', performer: a!.performer, host: host(a!.performer), text: joke(a!.joke).punch });
      this.beats.push({ entry: 1, kind: 'punch', performer: t!.performer, host: host(t!.performer), text: joke(t!.joke).punch });
    } else {
      b.entries.forEach((e, k) => {
        this.beats.push({ entry: k, kind: 'setup', performer: e.performer, host: host(e.performer), text: joke(e.joke).setup });
        this.beats.push({ entry: k, kind: 'punch', performer: e.performer, host: host(e.performer), text: joke(e.joke).punch });
      });
    }
    for (const e of b.entries) joke(e.joke).used = true;
    this.votes.clear();
    this.result = null;
    this.startBeat(0);
  }

  private startBeat(i: number): void {
    this.beat = i;
    this.beatStart = Date.now();
    const b = this.beats[i]!;
    const ms = b.host ? 1600 + 400 * wordsIn(b.text) + (b.kind === 'punch' ? 1800 : 0) : b.kind === 'setup' ? 16_000 : 9_000;
    this.setPhase('act', ms);
  }

  private nextBeat(): void {
    if (this.beat + 1 < this.beats.length) return this.startBeat(this.beat + 1);
    if (!this.voters().length) return this.tally();
    this.setPhase('vote', T.vote);
    const entries = this.bouts[this.boutIdx]!.entries;
    for (const v of this.voters().filter((s) => s.bot)) this.later(rnd(2500, 10_000), () => {
      const ok = entries.map((_, k) => k).filter((k) => entries[k]!.performer !== v.id);
      this.vote(v, ok[Math.floor(Math.random() * ok.length)]!);
    });
  }

  private voters(): Seat[] {
    const b = this.bouts[this.boutIdx];
    if (!b) return [];
    const audience = this.seats.filter((s) => !b.entries.some((e) => e.performer === s.id));
    // The finale, or a bout with everyone on stage: all vote, just not for themselves.
    return this.round === 3 || !audience.length ? [...this.seats] : audience;
  }

  private vote(s: Seat, entry: number): void {
    const b = this.bouts[this.boutIdx];
    if (this.phase !== 'vote' || !b || this.votes.has(s.id) || !this.voters().includes(s)) return;
    if (!Number.isInteger(entry) || entry < 0 || entry >= b.entries.length || b.entries[entry]!.performer === s.id) return;
    this.votes.set(s.id, entry);
    s.done = true;
    this.push();
    this.checkDone();
  }

  private tally(): void {
    const b = this.bouts[this.boutIdx]!;
    const m = MULT[this.round] ?? 1;
    const count = b.entries.map((_, k) => [...this.votes.values()].filter((v) => v === k).length);
    const voters = b.entries.map((_, k) => [...this.votes].filter(([, v]) => v === k).map(([id]) => id));
    const max = Math.max(0, ...count);
    const winners = max > 0 ? count.map((c, k) => (c === max ? k : -1)).filter((k) => k >= 0) : [];
    const total = this.votes.size;
    const ovation = total >= 2 && count.some((c) => c === total);
    const points = count.map((c, k) => Math.round((c * 100 + (winners.includes(k) ? 100 : 0) + (ovation && c === total ? 100 : 0)) * m));
    b.entries.forEach((e, k) => { const s = this.byId(e.performer); if (s) s.score += points[k]!; });
    this.result = { winners, ovation, points, voters };
    this.setPhase('result', T.result);
  }

  private endRound(): void {
    if (this.round === 3) {
      this.winner = [...this.seats].sort((a, b) => b.score - a.score)[0]?.id;
      return this.setPhase('podium', 0);
    }
    this.setPhase('scores', T.scores);
  }

  // ------------------------------------------------------------------ state

  private show(): TcShow | undefined {
    if (!['act', 'vote', 'result'].includes(this.phase)) return undefined;
    const b = this.bouts[this.boutIdx];
    if (!b) return undefined;
    const reached = (k: number) => this.phase !== 'act' || k <= this.beat;
    const entries: TcEntry[] = b.entries.map((e, k) => {
      const j = this.jokes.find((x) => x.id === e.joke)!;
      const setupBeat = this.beats.findIndex((x) => x.kind === 'setup' && (x.entry === k || b.shared));
      const punchBeat = this.beats.findIndex((x) => x.kind === 'punch' && x.entry === k);
      return {
        performer: e.performer,
        ...(setupBeat >= 0 && reached(setupBeat) ? { setup: j.setup } : {}),
        ...(punchBeat >= 0 && reached(punchBeat) ? { punch: j.punch } : {}),
        ...(b.shared && k === 1 ? { topper: true } : {}),
        ...(j.house ? { house: true } : {}),
        ...(this.result ? { votes: this.result.voters[k]!.length, voters: this.result.voters[k], points: this.result.points[k] } : {}),
      };
    });
    return {
      round: this.round as 1 | 2 | 3,
      boutNo: this.boutIdx + 1,
      boutTotal: this.bouts.length,
      entries,
      shared: b.shared,
      beat: this.beat,
      beats: this.beats.map((x, k) => ({ ...x, text: reached(k) ? x.text : '' })),
      ...(this.result ? { winners: this.result.winners, ovation: this.result.ovation } : {}),
    };
  }

  private snapshot(): TcState {
    const show = this.show();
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
      ...(this.phase !== 'lobby' ? { category: this.category.prompt } : {}),
      words: this.words,
      jokesEach: this.jokesEach,
      ...(show ? { show } : {}),
      ...(this.winner ? { winner: this.winner } : {}),
    };
  }

  private you(s: Seat): TcYou {
    const offers = this.offers.get(s.id) ?? [];
    const tj = this.jokes.find((j) => j.id === this.topTask.get(s.id));
    return {
      me: s.id,
      jokes: this.jokes.filter((j) => j.author === s.id).map((j) => ({ id: j.id, setup: j.setup, punch: j.punch, top: j.top, used: j.used, ...(j.house ? { house: true } : {}) })),
      offers: offers.map((o, slot) => (o ? { slot, tpls: o.map((i) => SETUPS[i]!) } : null)).filter((x): x is { slot: number; tpls: string[] } => !!x),
      myWords: this.myWords.get(s.id) ?? [],
      ...(tj ? { top: { setup: tj.setup, punch: tj.punch, author: this.byId(tj.author)?.name ?? '', done: this.jokes.some((j) => j.top && j.author === s.id) } } : {}),
      pickable: this.phase === 'pick' ? this.pickable(s).map((j) => j.id) : [],
      ...(this.picks.has(s.id) ? { picked: this.picks.get(s.id) } : {}),
    };
  }

  private sendYou(client: Client): void {
    const s = this.bySession(client.sessionId);
    if (s) client.send(TcMsg.You, this.you(s));
    else if (this.waiting.has(client.sessionId)) client.send(TcMsg.You, { pending: true, jokes: [], offers: [], myWords: [], pickable: [] } satisfies TcYou);
  }

  private push(): void {
    this.broadcast(TcMsg.State, this.snapshot());
    for (const c of this.clients) this.sendYou(c);
  }
}
