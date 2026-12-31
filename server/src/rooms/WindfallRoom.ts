import { Room, ServerError, type Client, type RoomException, type RoomMethodName } from '@colyseus/core';
import { LOBBY, SQUAD, TICK } from '../../../client/src/windfall/sim/config';
import { BIT, Game, idle, newBrain, readOrder, type Ev, type Input, type Player } from '../../../client/src/windfall/sim/game';
import { Msg, packSnap, unpackInputs, WF_MAX, WF_VERSION, type Join, type Lobby, type Pack, type Start } from '../../../client/src/windfall/net/protocol';
import { claimRoomCode, releaseRoomCode } from '../matchmaking/RoomCodes';
import { FastLane } from '../fastlane';

/**
 * One Windfall match. The server runs the whole thing at 30 Hz with the same code the page uses offline: people send
 * inputs, bots fill every seat up to 100, and a seat someone leaves is taken over by a bot.
 */
interface Member { client: Client; id: string; name: string; skin: number; idx: number; ready: boolean; queue: Array<Input & { view: number }>; got: number; done: number; pack: string; missed: Ev[]; low: number; dry: number; watch: number; orders: number;
  /** Which squad they stand with in the lobby. */
  side: number; asks: number }
const WAIT = Number(process.env.WF_WAIT ?? 25);
const clean = (raw: unknown) => String(raw ?? '').replace(/[^\p{L}\p{N} _.\-!?']/gu, '').trim().slice(0, 16) || 'Player';
/** Seconds of play kept going after the last knockout, so everyone sees the result. */
const AFTER = 25;
/** Inputs that count once when pressed, as opposed to held. */
const PRESS = BIT.jump | BIT.reload | BIT.use | BIT.drop;
/** News that leaves the world different, and so must reach everyone sooner or later. */
const LASTING = new Set<Ev['e']>(['build', 'cut', 'door', 'gone', 'dent', 'chest', 'drop', 'took', 'out', 'win', 'set', 'unset', 'ride', 'wreck', 'down', 'help', 'up']);
/** No more squads than there are seats for. */
const SIDES = Math.floor(LOBBY / SQUAD);

export class WindfallRoom extends Room {
  override maxClients = WF_MAX;
  private members = new Map<string, Member>();
  private lane!: FastLane;
  private game: Game | null = null;
  private open = true;
  /** Somebody made this room, rather than the queue. */
  private hosted = false;
  private squads = false;
  private left = WAIT;
  private host = '';
  private owed = 0;
  private said = 0;
  private ended = 0;

  override onCreate(o: Join): void {
    this.roomId = claimRoomCode();
    this.open = o?.open !== false;
    this.hosted = !this.open;
    this.squads = o?.squads === true;
    void this.setPrivate(!this.open);
    // `squads` is what the queue matches people on (filterBy in index.ts); this replaces the whole label, so it has to be named again.
    void this.setMetadata({ code: this.roomId, game: 'windfall', squads: this.squads });
    this.lane = new FastLane(this);
    this.lane.on(Msg.Input, (c, raw: Uint8Array) => this.input(c, raw));
    // Bytes that come over the WebSocket instead of the lane have their own kind of handler.
    this.onMessageBytes(Msg.Input, (c: Client, raw: Uint8Array) => this.input(c, raw));
    this.onMessage(Msg.Go, (c) => {
      const m = this.members.get(c.sessionId);
      if (!m) return;
      if (this.game) this.ready(m);
      else if (c.sessionId === this.host && this.hosted) this.launch();
    });
    this.onMessage(Msg.Side, (c, n: unknown) => {
      const m = this.members.get(c.sessionId);
      if (!m || this.game || !this.squads || !Number.isInteger(n) || (n as number) < 0 || (n as number) >= SIDES || n === m.side || this.count(n as number) >= SQUAD || ++m.asks > 60) return;
      m.side = n as number;
      this.lobby();
    });
    this.onMessage(Msg.Doors, (c, on: unknown) => {
      if (this.game || !this.hosted || c.sessionId !== this.host || typeof on !== 'boolean' || on === this.open || ++this.members.get(c.sessionId)!.asks > 60) return;
      this.open = on;
      this.left = WAIT;
      void this.setPrivate(!on);
      this.lobby();
    });
    this.onMessage(Msg.Order, (c, raw: unknown) => {
      const m = this.members.get(c.sessionId), g = this.game, o = readOrder(raw);
      // Twenty a second is quicker than any hand.
      if (m && g && m.idx >= 0 && o && ++m.orders <= 20) g.order(g.players[m.idx]!, o);
    });
    this.setSimulationInterval((ms) => this.beat(ms), 1000 * TICK);
    console.log(`[windfall ${this.roomId}] created`);
  }
  override onUncaughtException(err: RoomException, method: RoomMethodName): void { console.error(`[windfall ${this.roomId}] error in ${method}:`, err); }

  override onJoin(client: Client, o: Join): void {
    if (o?.version !== WF_VERSION) throw new ServerError(4000, 'Windfall has been updated. Refresh the page.');
    if (this.game) throw new ServerError(4001, 'That lobby has already left.');
    this.members.set(client.sessionId, { client, id: client.sessionId, name: clean(o.name), skin: Number.isInteger(o.skin) ? Math.abs(o.skin) % 1000 : 0, idx: -1, ready: false, queue: [], got: 0, done: 0, pack: '', missed: [], low: 9, dry: 0, watch: -1, orders: 0, side: this.newcomer(), asks: 0 });
    this.host ||= client.sessionId;
    client.send(Msg.Welcome, { code: this.roomId, me: client.sessionId });
    this.lobby();
  }
  /** From here on they hear everything; first, whatever happened while their page was loading or cut off. */
  private ready(m: Member): void {
    m.ready = true;
    m.pack = '';
    if (m.missed.length) m.client.send(Msg.Events, m.missed);
    m.missed = [];
  }
  override async onDrop(client: Client): Promise<void> {
    const m = this.members.get(client.sessionId);
    if (!m || !this.game) return;
    m.ready = false;
    await this.allowReconnection(client, 12).catch(() => {}); // not back in time: onLeave gives the seat to a bot
  }
  override onReconnect(client: Client): void {
    const m = this.members.get(client.sessionId);
    if (m) { m.client = client; this.ready(m); }
  }
  override onLeave(client: Client): void {
    this.lane.drop(client.sessionId);
    const m = this.members.get(client.sessionId), g = this.game;
    this.members.delete(client.sessionId);
    if (g && m) { const p = g.players[m.idx]!; p.input = idle(); p.lag = 0; p.bot = newBrain(g.rand); return; }
    if (this.host === client.sessionId) this.host = this.members.keys().next().value ?? '';
    this.lobby();
  }
  override onDispose(): void { this.lane.dispose(); releaseRoomCode(this.roomId); }

  private count(side: number): number { let n = 0; for (const m of this.members.values()) if (m.side === side) n++; return n; }
  /** Where a newcomer stands: the host's squad if there is room, so friends end up together, then the fullest that has room. */
  private newcomer(): number {
    if (!this.squads) return 0;
    const host = this.members.get(this.host);
    if (host && this.count(host.side) < SQUAD) return host.side;
    let best = -1, n = 0;
    for (let s = 0; s < SIDES; s++) { const k = this.count(s); if (k < SQUAD && k > n) { best = s; n = k; } }
    if (best >= 0) return best;
    for (let s = 0; s < SIDES; s++) if (!this.count(s)) return s;
    return 0;
  }
  private lobby(): void {
    if (this.game) return;
    const l: Lobby = { people: [...this.members.values()].map((m) => ({ id: m.id, name: m.name, side: m.side })), hosted: this.hosted, left: this.open ? Math.max(0, Math.ceil(this.left)) : -1, host: this.host, open: this.open, squads: this.squads };
    this.broadcast(Msg.Lobby, l);
  }
  private launch(): void {
    if (this.game || !this.members.size) return;
    void this.lock();
    const seed = (Math.random() * 1e9) | 0, list = [...this.members.values()], size = this.squads ? SQUAD : 1, seats: Start['seats'] = [];
    // Squads sit together, each with bots in whatever places its people leave empty.
    const sides = [...new Set(list.map((m) => m.side))].sort((a, b) => a - b);
    if (this.squads) sides.forEach((s, k) => list.filter((m) => m.side === s).forEach((m, n) => (m.idx = k * SQUAD + n)));
    else list.forEach((m, n) => (m.idx = n));
    for (const m of list) seats[m.idx] = { name: m.name, skin: m.skin };
    for (let i = 0; i < seats.length; i++) seats[i] ??= null;
    this.game = new Game(seed, seats.map((s) => s && { ...s, bot: false }), size);
    // The page builds the same opening loot from the seed.
    this.game.events = [];
    for (const m of list) { const s: Start = { seed, seats, me: m.idx, size }; m.client.send(Msg.Start, s); }
    console.log(`[windfall ${this.roomId}] left with ${list.length} people and ${this.game.players.length - list.length} bots`);
  }
  private input(c: Client, raw: Uint8Array): void {
    const m = this.members.get(c.sessionId), g = this.game;
    if (!m || !g || m.idx < 0 || !(raw instanceof Uint8Array)) return;
    const u = unpackInputs(raw);
    if (!u) return;
    u.list.forEach((i, n) => { if (i.seq > m.got && i.seq < m.got + 600) { m.got = i.seq; m.queue.push({ ...i, view: u.view - (u.list.length - 1 - n) }); } });
    // Never let a backlog build: fold the oldest presses into the next input instead of dropping them.
    while (m.queue.length > 6) this.fold(m);
    m.watch = u.watch;
  }

  private fold(m: Member): void { const a = m.queue.shift()!; m.queue[0]!.bits |= a.bits & PRESS; }

  private beat(ms: number): void {
    const g = this.game;
    if (!g) {
      if (!this.open || !this.members.size) return;
      const was = Math.ceil(this.left);
      this.left -= ms / 1000;
      if (Math.ceil(this.left) !== was) this.lobby();
      if (this.left <= 0) this.launch();
      return;
    }
    this.owed = Math.min(this.owed + ms / 1000, 0.25);
    while (this.owed >= TICK) { this.owed -= TICK; this.step(g); }
    if (g.over) { this.ended += ms / 1000; if (this.ended > AFTER) void this.disconnect(); }
  }
  private step(g: Game): void {
    for (const m of this.members.values()) {
      const p = g.players[m.idx]!;
      // Two or more always waiting is pure delay: catch up by one.
      m.low = Math.min(m.low, m.queue.length);
      if (this.said % 30 === 0) { if (m.low > 2) this.fold(m); m.low = 9; m.orders = 0; }
      const next = m.queue.shift();
      // Their picture lay between the two ticks before the one they sent this from.
      if (next) { p.input = next; m.done = next.seq; m.dry = 0; p.lag = Math.max(1, Math.min(14, g.tick + 1 - (next.view - 2 + next.k))); }
      // Nothing arrived: hold the same stance, but never repeat a press. After a third of a second, stand still.
      else p.input = ++m.dry > 10 ? { ...p.input, mx: 0, mz: 0, bits: p.input.bits & BIT.crouch } : { ...p.input, bits: p.input.bits & ~PRESS };
    }
    g.step();
    const last = new Map<number, Ev>();
    for (const e of g.events) if (e.e === 'dent') last.set(e.id, e);
    // Ten pellets in one wall are one piece of news.
    const news = g.events.filter((e) => e.e !== 'dent' || last.get(e.id) === e);
    g.events = [];
    this.said++;
    for (const m of this.members.values()) {
      const me = g.players[m.idx]!;
      if (!m.ready) { for (const e of news) if (LASTING.has(e.e)) m.missed.push(e); continue; }
      const eye = me.mode === 'out' ? g.players[m.watch] ?? me : me, mine = news.filter((e) => this.matters(g, me, eye, e));
      if (mine.length) m.client.send(Msg.Events, mine);
      // People close by every tick, the rest of the island in thirds.
      const who = g.players.filter((p) => p !== me && (p.mode !== 'out' || this.said % 30 === p.idx % 30) && (p === eye || p.team === me.team || Math.hypot(p.x - eye.x, p.z - eye.z) < 110 || (p.idx + this.said) % 3 === 0));
      // Vehicles on the move nearby every tick; any that have ever moved, once a second.
      const what = g.world.rides.filter((r) => r.moved && !(me.ride === r.id && me.mode === 'ride' && !me.seat) && ((Math.hypot(r.x - eye.x, r.z - eye.z) < 160 && Math.hypot(r.vx, r.vz) + Math.abs(r.vy) > 0.05) || (r.id + this.said) % 30 === 0));
      this.lane.sendBytes(m.client, Msg.Snap, packSnap(g, me, m.done, who, what));
      if (this.said % 2 === 0) this.packOf(m, me);
    }
  }
  private packOf(m: Member, p: Player): void {
    const k: Pack = { items: p.items, ammo: p.ammo, mats: p.mats, kit: p.kit, kills: p.kills }, s = JSON.stringify(k);
    if (s !== m.pack) { m.pack = s; m.client.send(Msg.Pack, k); }
  }
  /** Anything that changes the world goes to everyone; shots and swings only to those who could notice. */
  private matters(g: Game, me: Player, eye: Player, e: Ev): boolean {
    const near = (x: number, z: number, r: number) => Math.hypot(x - eye.x, z - eye.z) < r;
    if (e.e === 'shot') return e.p === me.idx || near(e.o[0], e.o[2], 280);
    if (e.e === 'swing') return e.p === me.idx || near(g.players[e.p]!.x, g.players[e.p]!.z, 70);
    if (e.e === 'hit') return e.p === me.idx || e.by === me.idx || near(e.at[0], e.at[2], 120);
    if (e.e === 'ram') return near(e.at[0], e.at[2], 150);
    if (e.e === 'honk') return near(g.world.rides[e.id]!.x, g.world.rides[e.id]!.z, 220);
    if (e.e === 'emote') return near(g.players[e.p]!.x, g.players[e.p]!.z, 130);
    if (e.e === 'spring') { const q = g.world.gadgets.get(e.id); return e.p === me.idx || !q || near(q.x, q.z, 130); }
    if (e.e === 'cured') return e.p === me.idx;
    // Markers are the squad's own business.
    if (e.e === 'mark') return g.players[e.p]!.team === me.team;
    return true;
  }
}
