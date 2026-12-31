/** The practice yard: people-sized targets on a quiet stretch of the island, every gun to hand, and nobody shooting back. */
import { AMMO, GUNS, type AmmoKind } from './config';
import { BIT, idle, type Game, type Player } from './game';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const AT = { x: 287, z: 33, yaw: Math.PI / 2 };
/** How far ahead, how far to the side, and what they get up to. */
const TARGETS: Array<[number, number, 'still' | 'stroll' | 'dart' | 'hop' | 'run']> = [
  [9, -3.4, 'still'], [14, 3, 'stroll'], [20, -2, 'dart'], [27, 6.5, 'still'], [33, -6, 'hop'], [40, 1, 'dart'], [52, 7, 'run'], [64, -4, 'stroll'], [82, 2, 'still'],
];

/** What the hand does with the mouse: how far each quick turn goes, against how far it had to go. */
export class Hand {
  private t = 0; private yaw = NaN; private rate = 0; private rest = 0; private peak = 0; private dir = 0;
  private turns: Array<{ from: number; to: number; at: number }> = [];
  /** 1 lands on the target in one go; more swings past, less stops short. */
  readonly found = { look: [] as number[], aim: [] as number[] };
  move(t: number, yaw: number): void {
    const dt = t - this.t, d = wrap(yaw - this.yaw);
    this.t = t; this.yaw = yaw;
    if (!(dt > 0 && dt < 0.1) || Number.isNaN(d)) { this.rate = this.dir = 0; this.rest = yaw; return; }
    this.rate += (d / dt - this.rate) * Math.min(1, dt / 0.02);
    if (!this.dir) {
      if (Math.abs(this.rate) < 0.3) this.rest = yaw;
      else if (Math.abs(this.rate) > 1) { this.dir = Math.sign(this.rate); this.peak = 0; }
    }
    if (!this.dir) return;
    this.peak = Math.max(this.peak, this.rate * this.dir);
    if (this.rate * this.dir > this.peak * 0.2) return;
    this.turns = [...this.turns.filter((q) => t - q.at < 1.1), { from: this.rest, to: yaw, at: t }];
    this.dir = 0; this.rest = yaw;
  }
  /** A shot that landed: where it was fired is where the turn before it was meant to end. */
  landed(t: number, sight: 'look' | 'aim'): void {
    // The first real turn, not the correction after it, however big that had to be.
    const l0 = this.turns.filter((k) => t - k.at < 1.1), size = (k: { from: number; to: number }) => Math.abs(wrap(k.to - k.from)), big = Math.max(0, ...l0.map(size)), q = l0.find((k) => size(k) > big * 0.45);
    this.turns = [];
    const need = q ? wrap(this.yaw - q.from) : 0;
    if (!q || Math.abs(need) < 0.09) return;
    const r = wrap(q.to - q.from) / need, l = this.found[sight];
    if (r > 0.3 && r < 2.2) { l.push(r); if (l.length > 24) l.shift(); }
  }
  /** What to multiply a speed by, once there is enough to go on: 1 if it already suits them. */
  advice(sight: 'look' | 'aim'): { by: number; off: number } | null {
    const l = [...this.found[sight]].sort((a, b) => a - b);
    if (l.length < 8) return null;
    const r = l[l.length >> 1]!;
    // Everyone stops a touch short on a quick turn and creeps the rest, so a little under one is right.
    return { off: r - 1, by: r > 1.05 ? Math.max(0.7, 0.95 / r) : r < 0.85 ? Math.min(1.35, 0.95 / r) : 1 };
  }
}

export class Yard {
  /** Which way the targets are. */
  static readonly yaw = AT.yaw;
  readonly tally = { shots: 0, on: 0, heads: 0, downed: 0, far: 0 };
  readonly hand = new Hand();
  private own: number[] = [];
  private up: number[] = [];
  private t0: number;
  private now = 0;
  constructor(private g: Game) {
    this.t0 = g.time;
    for (const p of g.players) { p.bot = null; if (p.idx > TARGETS.length) p.mode = 'out'; }
    this.stand();
    TARGETS.forEach((_, i) => this.raise(i));
    const me = g.players[0]!;
    me.items = (['drover', 'magpie', 'gatepost', 'latch', 'heron'] as const).map((id) => ({ k: 'gun', id, g: 2, mag: GUNS[id]!.mag }));
  }
  private spot(ahead: number, across: number): { x: number; y: number; z: number } {
    const s = Math.sin(AT.yaw), c = Math.cos(AT.yaw), x = AT.x - s * ahead + c * across, z = AT.z - c * ahead - s * across;
    return { x, y: this.g.world.support(x, z, 300), z };
  }
  private stand(): void { Object.assign(this.g.players[0]!, { mode: 'ground', ...this.spot(0, 0), vx: 0, vy: 0, vz: 0, hp: 100 }); }
  private raise(i: number): void {
    const [a, s] = TARGETS[i]!;
    Object.assign(this.g.players[i + 1]!, { name: 'Target', mode: 'ground', ...this.spot(a, s), vx: 0, vy: 0, vz: 0, down: false, crouch: false, downs: 0, input: { ...idle(), yaw: AT.yaw + Math.PI } });
    this.own[i] = 100; this.up[i] = 0;
    Object.assign(this.g.players[i + 1]!, { hp: 1000, shield: i % 2 ? 50 : 0 });
  }
  /** Before every tick: keep us stocked and unhurt, the weather away, and the targets on the move. */
  before(): void {
    const g = this.g, me = g.players[0]!, t = g.time - this.t0;
    g.squall.left = 600; g.squall.closing = false;
    if (me.mode === 'out' || Math.hypot(me.x - AT.x, me.z - AT.z) > 220) this.stand();
    me.hp = me.shield = 100; me.mats = [500, 500, 500]; me.kit = [3, 3, 3, 3];
    for (const k of Object.keys(AMMO) as AmmoKind[]) me.ammo[k] = AMMO[k].cap;
    TARGETS.forEach(([ahead, across, how], i) => {
      const p = g.players[i + 1]!, home = this.spot(ahead, across), off = p.z - home.z, inp = idle();
      if (this.up[i]) { if (g.time > this.up[i]!) this.raise(i); return; }
      p.hp = 900 + this.own[i]!;
      inp.yaw = Math.atan2(-(me.x - p.x), -(me.z - p.z));
      const span = { still: 0, stroll: 3, dart: 3.5, hop: 2.5, run: 8 }[how], beat = { still: 1, stroll: 2.6, dart: 0.9, hop: 1.7, run: 4 }[how], n = Math.floor(t / beat + i * 0.37);
      if (span) {
        // Facing us, their right is our left. Turning at uneven moments, but always back towards their own spot.
        const right = -Math.sin(inp.yaw), way = Math.abs(off) > span ? -Math.sign(off) : how === 'run' ? (n % 2 ? 1 : -1) : ((n * 7919 + i * 31) % 5) % 2 ? 1 : -1;
        inp.mx = way * Math.sign(right || 1);
        inp.bits = (how === 'dart' || how === 'run' ? BIT.sprint : 0) | (how === 'hop' && t % 1.7 < 0.1 ? BIT.jump : 0);
      }
      p.input = inp;
    });
  }
  /** After it: count what landed, and lay down whoever has had enough. */
  after(from: number, sight: 'look' | 'aim' | null): void {
    const g = this.g, mine = g.events.slice(from), hits = mine.filter((e) => e.e === 'hit' && e.by === 0 && e.p > 0);
    if (mine.some((e) => e.e === 'shot' && e.p === 0)) {
      this.tally.shots++;
      if (hits.length) {
        this.tally.on++;
        if (hits.some((e) => e.e === 'hit' && e.head)) this.tally.heads++;
        const q = g.players[(hits[0] as { p: number }).p]!, me = g.players[0]!;
        this.tally.far = Math.round(Math.hypot(q.x - me.x, q.z - me.z));
        if (sight) this.hand.landed(this.now, sight);
      }
    }
    TARGETS.forEach((_, i) => {
      const p = g.players[i + 1]!;
      if (this.up[i]) return;
      this.own[i] = p.hp - 900;
      if (this.own[i]! > 0) return;
      this.up[i] = g.time + 1.8; this.tally.downed++;
      Object.assign(p, { down: true, downAt: g.time, downs: 1, crouch: true, hp: 900, shield: 0, input: { ...p.input, bits: 0, mx: 0, mz: 0 } } satisfies Partial<Player>);
      g.events.push({ e: 'down', p: p.idx, by: 0, how: 'drover' });
    });
  }
  /** Every frame, with where they are looking. */
  watch(now: number, yaw: number): void { this.now = now; this.hand.move(now, yaw); }
  clear(): void { Object.assign(this.tally, { shots: 0, on: 0, heads: 0, downed: 0, far: 0 }); }
}
