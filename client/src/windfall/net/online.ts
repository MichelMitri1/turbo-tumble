import { Client, type Room } from '@colyseus/sdk';
import { FastLane } from '../../net/fastlane';
import { defaultServerUrl } from '../../net/serverUrl';
import { TICK } from '../sim/config';
import { BIT, carry, Game, stepBody, type Ev, type Input, type Order, type Player } from '../sim/game';
import { PARKED, RIDES, seatAt, stepRide } from '../sim/rides';
import { heldItem, Msg, packInputs, unpackSnap, WF_ROOM, WF_VERSION, type Join, type Lobby, type Other, type Pack, type Rolling, type Snap, type Start, type Welcome } from './protocol';

/** Ticks we show other people behind the newest news, so there is always a next position to move towards. */
const DELAY = 3;

/** A match running on the server. This copy mirrors its world, predicts our own body, and eases everyone else between snapshots. */
export class OnlineSession {
  readonly online = true;
  readonly game: Game;
  readonly me: number;
  private snaps: Snap[] = [];
  private tracks = new Map<number, Array<{ t: number; o: Other }>>();
  private roll = new Map<number, Array<{ t: number; o: Rolling }>>();
  /** Our shots already shown, that the server has yet to speak of. */
  private early = 0;
  private sent: Input[] = [];
  private clock = 0;
  private fresh: Snap | null = null;
  private inbox: Ev[] = [];
  lost = '';
  watch: number;

  constructor(private room: Room, private lane: FastLane, s: Start) {
    this.me = this.watch = s.me;
    // The same seed and seats build the same island, loot and ferry line as the server's.
    this.game = new Game(s.seed, s.seats.map((q) => q && { ...q, bot: false }), s.size);
    for (const p of this.game.players) p.bot = null;
    lane.on(Msg.Snap, (b: Uint8Array) => this.take(unpackSnap(b instanceof Uint8Array ? b : new Uint8Array(b))), { latestOnly: true });
    room.onMessage(Msg.Events, (e: Ev[]) => this.inbox.push(...e));
    room.onMessage(Msg.Pack, (p: Pack) => Object.assign(this.game.players[this.me]!, p));
    room.onLeave((code: number) => { if (!this.lost) this.lost = code >= 4000 || code === 1006 ? 'The connection was lost' : 'The match has closed'; });
    room.send(Msg.Go, {});
  }
  private take(s: Snap): void {
    this.fresh = s;
    this.snaps.push(s);
    if (this.snaps.length > 3) this.snaps.shift();
    for (const o of s.others) { let t = this.tracks.get(o.idx); if (!t) this.tracks.set(o.idx, (t = [])); t.push({ t: s.tick, o }); if (t.length > 14) t.shift(); }
    for (const o of s.rides) { let t = this.roll.get(o.id); if (!t) this.roll.set(o.id, (t = [])); t.push({ t: s.tick, o }); if (t.length > 14) t.shift(); }
    if (!this.clock || Math.abs(s.tick - this.clock) > 12) this.clock = s.tick;
  }
  tick(raw: Input): void {
    const g = this.game, p = g.players[this.me]!, i: Input = { ...raw, yaw: Math.fround(raw.yaw), pitch: Math.fround(raw.pitch) }, last = this.snaps[this.snaps.length - 1];
    this.clock++;
    if (last) this.clock += Math.max(-0.2, Math.min(0.2, (last.tick - this.clock) * 0.08));
    const view = this.clock - DELAY;
    this.sent.push(i);
    if (this.sent.length > 90) this.sent.shift();
    if (!this.lost) this.lane.sendBytes(Msg.Input, packInputs(this.sent.slice(-4), Math.max(0, view), this.watch));
    g.time = this.clock * TICK;
    g.tick = Math.round(this.clock);
    g.world.grow(TICK);
    this.events();
    if (g.time - p.shotAt > 1) this.early = 0;
    if (g.foresee(p, i, this.early, TICK)) this.early++;
    // Ourselves: start from what the server last confirmed, then replay what it has not seen yet.
    p.input = i;
    p.yaw = i.yaw;
    p.pitch = i.pitch;
    p.slot = i.slot;
    const s = this.fresh;
    if (s) {
      this.fresh = null;
      const q = s.self;
      this.sent = this.sent.filter((k) => k.seq > q.ack);
      p.hp = q.hp; p.shield = q.shield; p.reload = q.reload; p.using = q.using;
      Object.assign(g.squall, s.squall);
      g.bombs.length = 0;
      for (const b of s.bombs) g.bombs.push({ id: 0, vx: 0, vy: 0, vz: 0, by: 0, g: 0, life: 1, ...b });
      Object.assign(p, { x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, vz: q.vz, mode: q.mode, down: q.down, crouch: q.crouch, onFloor: q.floor, slide: q.slide, want: q.want, fly: q.fly, seat: q.seat });
      if (q.ride !== p.ride) this.seat(this.me, q.ride, q.seat);
      if (q.car) Object.assign(g.world.rides[q.ride]!, q.car);
      g.world.hush.clear();
      let prev = q.prev;
      for (const k of this.sent) { this.move(p, k, prev); prev = k.bits; }
      p.prev = prev;
    } else { this.move(p, i, p.prev); p.prev = i.bits; }
    if (p.mode === 'ferry') { const f = g.ferryAt(); p.x = f.x; p.z = f.z; }
    // How far along everyone being helped up is: the server says when it starts and ends.
    for (const q of g.players) if (q.helps >= 0) g.players[q.helps]!.aid += TICK;
    for (const [id, t] of this.roll) this.wheel(id, t, view);
    if (p.mode === 'ride' && g.world.rides[p.ride]) { const r = g.world.rides[p.ride]!; [p.x, p.y, p.z] = seatAt(r, p.seat); p.vx = r.vx; p.vy = r.vy; p.vz = r.vz; }
    for (const [idx, t] of this.tracks) if (idx !== this.me) this.follow(idx, t, view);
  }
  /** Off to the server. Shuffling your own pack shows at once; everything else waits to hear that it happened. */
  order(o: Order): void {
    if (this.lost) return;
    if (o.o === 'move') this.game.order(this.game.players[this.me]!, o);
    this.room.send(Msg.Order, o);
  }
  private seat(idx: number, ride: number, seat: number): void {
    const { players, world } = this.game, p = players[idx]!;
    for (const r of world.rides) r.seats.forEach((k, n) => { if (k === idx) r.seats[n] = -1; });
    p.ride = ride; p.seat = Math.max(0, seat);
    if (ride >= 0) world.rides[ride]!.seats[p.seat] = idx;
    if (ride >= 0) { p.mode = 'ride'; p.crouch = true; p.emote = 0; } else if (p.mode === 'ride') { p.mode = 'ground'; p.crouch = false; }
  }
  /** Someone else's vehicle, between the two latest things we heard about it. */
  private wheel(id: number, t: Array<{ t: number; o: Rolling }>, view: number): void {
    const r = this.game.world.rides[id]!;
    if (r.seats[0] === this.me && this.game.players[this.me]!.mode === 'ride') { t.length = 0; return; }
    let k = t.length - 1;
    if (k < 0) return;
    while (k > 0 && t[k]!.t > view) k--;
    const a = t[k]!, b = t[k + 1] ?? a, span = b.t - a.t, u = span ? Math.max(0, Math.min(1, (view - a.t) / span)) : 0, o = a.o, n = b.o, x = r.x, y = r.y, z = r.z, mix = (p: number, q: number) => p + (q - p) * u;
    r.x = mix(o.x, n.x); r.y = mix(o.y, n.y); r.z = mix(o.z, n.z);
    r.yaw = o.yaw + Math.atan2(Math.sin(n.yaw - o.yaw), Math.cos(n.yaw - o.yaw)) * u;
    r.pitch = mix(o.pitch, n.pitch); r.roll = mix(o.roll, n.roll); r.steer = mix(o.steer, n.steer);
    r.hp = n.hp * RIDES[r.kind]!.hp; r.moved = true;
    const vx = (r.x - x) / TICK, vz = (r.z - z) / TICK;
    if (Math.hypot(vx, vz) < 60) { r.vx += (vx - r.vx) * 0.35; r.vz += (vz - r.vz) * 0.35; r.vy = (r.y - y) / TICK; }
    r.floor = r.y - this.game.world.support(r.x, r.z, r.y + 0.5) < 0.2;
  }
  private move(p: Player, i: Input, prev: number): void {
    if (p.mode === 'ride') {
      const r = this.game.world.rides[p.ride];
      if (r && !p.seat) for (const s of stepRide(this.game.world, r, r.hp > 0 ? { mx: i.mx, mz: i.mz, brake: !!(i.bits & BIT.jump), boost: !!(i.bits & BIT.sprint) } : PARKED, TICK).smash) this.game.world.hush.add(s.id);
      return;
    }
    if (p.mode === 'ferry' || p.mode === 'out') return;
    stepBody(this.game.world, p, this.game.kneels(p) ? { ...i, mx: 0, mz: 0 } : i, prev, p.using > 0, TICK);
    if (p.helps >= 0 && p.onFloor) p.crouch = true;
  }
  private follow(idx: number, t: Array<{ t: number; o: Other }>, view: number): void {
    const p = this.game.players[idx]!;
    let k = t.length - 1;
    while (k > 0 && t[k]!.t > view) k--;
    const a = t[k]!, b = t[k + 1] ?? a, span = b.t - a.t, u = span ? Math.max(0, Math.min(1, (view - a.t) / span)) : 0, o = a.o, n = b.o, ox = p.x, oz = p.z, oy = p.y;
    if (p.mode === 'out') return;
    if (o.mode === 'ferry') { const f = this.game.ferryAt(); p.x = f.x; p.z = f.z; p.y = o.y; p.mode = 'ferry'; return; }
    p.x = o.x + (n.x - o.x) * u; p.y = o.y + (n.y - o.y) * u; p.z = o.z + (n.z - o.z) * u;
    p.yaw = o.yaw + Math.atan2(Math.sin(n.yaw - o.yaw), Math.cos(n.yaw - o.yaw)) * u; p.pitch = o.pitch + (n.pitch - o.pitch) * u;
    const ease = 0.35, vx = (p.x - ox) / TICK, vz = (p.z - oz) / TICK;
    if (Math.hypot(vx, vz) < 60) { p.vx += (vx - p.vx) * ease; p.vz += (vz - p.vz) * ease; p.vy = (p.y - oy) / TICK; }
    if (o.mode !== 'out') p.mode = o.mode === 'ride' && p.ride < 0 ? 'ground' : o.mode;
    if (p.mode === 'ride') { const r = this.game.world.rides[p.ride]!; [p.x, p.y, p.z] = seatAt(r, p.seat); p.vx = r.vx; p.vz = r.vz; }
    p.crouch = o.crouch; p.onFloor = o.floor; p.hp = o.hp; p.shield = o.shield;
    p.using = o.using ? Math.max(0.1, p.using + TICK) : 0; p.reload = o.reload ? Math.max(0.1, p.reload + TICK) : 0;
    p.input.piece = o.build ? (o.gear ? 5 : 1) : 0; p.input.bits = (o.sprint ? BIT.sprint : 0) | (o.aim ? BIT.aim : 0); p.input.mx = o.mx; p.input.mz = o.mz; p.slide = o.slide ? 0.5 : 0;
    p.slot = o.hold ? 1 : 0;
    if (o.hold && (p.items[0] as { id: string } | null)?.id !== o.hold) p.items[0] = heldItem(o.hold);
  }
  /** World news keeps this copy of the island true to the server's; the screen then plays the same events. */
  private events(): void {
    const g = this.game;
    for (const e of this.inbox) {
      if (e.e === 'shot' && e.p === this.me && this.early > 0) { this.early--; continue; }
      if (e.e === 'build') { g.world.adopt(e.piece); const p = g.players[this.me]!; if (p.mode === 'ground') carry(g.world, p, e.piece); }
      else if (e.e === 'set') g.world.set(e.g);
      else if (e.e === 'unset') g.world.unset(e.id);
      else if (e.e === 'ride') this.seat(e.p, e.seat < 0 ? -1 : e.id, e.seat);
      else if (e.e === 'wreck') g.world.rides[e.id]!.hp = 0;
      else if (e.e === 'emote') { const p = g.players[e.p]!; p.emote = e.n; p.emoteAt = g.time; }
      else if (e.e === 'dent') { const s = g.world.solids.get(e.id); if (s) s.hp = e.hp; }
      else if (e.e === 'cut') g.world.recut(e.id, e.cut, e.rise);
      else if (e.e === 'door') g.world.swing(e.id, e.k, e.way);
      else if (e.e === 'gone') for (const id of e.ids) g.world.remove(id);
      else if (e.e === 'drop') g.drops.set(e.d.id, e.d);
      else if (e.e === 'took') g.drops.delete(e.id);
      else if (e.e === 'chest') g.chests[e.i]!.open = true;
      else if (e.e === 'out') { const p = g.players[e.p]!; p.mode = 'out'; p.down = false; p.place = e.place; if (e.by >= 0 && e.by !== this.me) g.players[e.by]!.kills++; }
      else if (e.e === 'down') { const p = g.players[e.p]!; Object.assign(p, { down: true, downAt: g.time, downs: p.downs + 1, downBy: e.by, aid: 0, emote: 0 }); if (p.mode === 'dive' || p.mode === 'kite') p.mode = 'ground'; }
      else if (e.e === 'help') { const p = g.players[e.p]!, q = g.players[e.who < 0 ? p.helps : e.who]; if (q) q.aid = 0; p.helps = e.who; }
      else if (e.e === 'up') { const p = g.players[e.p]!; p.down = false; p.aid = 0; if (e.by >= 0) g.players[e.by]!.helps = -1; }
      else if (e.e === 'win') { g.over = true; g.winner = e.p; }
      g.events.push(e);
    }
    this.inbox.length = 0;
  }
  /** For checks: how far ahead of the last confirmed input we are. */
  get waiting(): number { return this.sent.length; }
  get fast(): boolean { return this.lane.open; }
  close(): void { this.lost ||= 'left'; this.lane.close(); void this.room.leave().catch(() => undefined); }
}

/** Waiting in a lobby until the ferry leaves. */
export class Dock {
  private sdk = new Client(defaultServerUrl());
  private room: Room | null = null;
  code = '';
  me = '';
  onLobby: ((l: Lobby) => void) | null = null;
  onStart: ((s: OnlineSession) => void) | null = null;
  onClosed: ((why: string) => void) | null = null;

  async enter(how: 'quick' | 'host' | 'join', code: string, name: string, skin: number, squads = false): Promise<void> {
    const o: Join = { version: WF_VERSION, name, skin, open: how === 'quick', squads };
    if (how === 'join' && !code) throw new Error('Type the room code first.');
    let room: Room;
    try {
      room = await (how === 'quick' ? this.sdk.joinOrCreate(WF_ROOM, o) : how === 'host' ? this.sdk.create(WF_ROOM, o) : this.sdk.joinById(code, o));
    } catch (e) {
      const m = (e as Error).message ?? '';
      throw new Error(/not found|invalid room/i.test(m) ? 'No lobby with that code. It may have left already.' : /locked/i.test(m) ? 'That lobby has already left.' : m || 'Could not reach the server.');
    }
    this.room = room;
    const lane = new FastLane(room);
    let gone = false;
    room.onMessage(Msg.Welcome, (w: Welcome) => { this.code = w.code; this.me = w.me; });
    room.onMessage(Msg.Lobby, (l: Lobby) => this.onLobby?.(l));
    room.onMessage(Msg.Start, (s: Start) => { gone = true; this.onStart?.(new OnlineSession(room, lane, s)); });
    room.onLeave(() => { if (!gone) { lane.close(); this.onClosed?.('The lobby closed.'); } });
  }
  go(): void { this.room?.send(Msg.Go, {}); }
  /** Stand with another squad; and, for whoever made the room, let strangers in or keep them out. */
  side(n: number): void { this.room?.send(Msg.Side, n); }
  doors(open: boolean): void { this.room?.send(Msg.Doors, open); }
  leave(): void { void this.room?.leave().catch(() => undefined); this.room = null; }
}
