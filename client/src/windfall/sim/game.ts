/** The match: 100 people, the ferry, loot, guns, building and the Squall. Runs the same offline and on the server. */
import { AMMO, CALM, CURES, FERRY, GADGET, GADGETS, GRADES, GUNS, KIT_CAP, KITE_FOLD, KITE_OPEN, LOBBY, MAT_CAP, MAX_HP, MAX_SHIELD, MOVE, PIECE_COST, SALVAGE, SEAM, SLIDE, SQUALL, TICK, TOOL, WIND, type AmmoKind, type GadgetId, type GunDef, type MatId, type PieceKind } from './config';
import { gadgetRay, gadgetSpot, within, type Gadget } from './gadgets';
import { park, PARKED, rideRay, RIDES, seatAt, stepRide, touches, type Ride } from './rides';
import { buildIsland, ground, HALF, rng, SEA, type Rise, type Solid, type Spot } from './island';
import { trainCars, type Car } from './train';
import { doorways, leaf, whole } from './cuts';
import { Paths } from './ways';
import { BUILT, rampY, World, type Piece } from './world';
import { thinkBot, type Brain } from './bots';

export const BIT = { jump: 1, sprint: 2, crouch: 4, aim: 8, fire: 16, reload: 32, use: 64, drop: 128 } as const;
export const PIECES: PieceKind[] = ['wall', 'floor', 'ramp', 'cap'];
export interface Input { seq: number; mx: number; mz: number; yaw: number; pitch: number; bits: number; /** 0 tool, 1–5 items. */ slot: number; /** 0 off, 1–4 piece, 5 a contraption. */ piece: number; /** What to build with; for a contraption, which one. */ mat: MatId | 3; /** How far the picture was between two ticks, 0–1, when the trigger was pulled. */ k: number }
export const idle = (): Input => ({ seq: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, bits: 0, slot: 0, piece: 0, mat: 0, k: 0 });

export type Item = { k: 'gun'; id: string; g: number; mag: number } | { k: 'cure'; id: string; n: number };
export type Loot = Item | { k: 'ammo'; id: AmmoKind; n: number } | { k: 'mat'; id: MatId; n: number } | { k: 'kit'; id: GadgetId; n: number };
/** `by`: whoever put it down on purpose. It does not jump straight back into their pack until they have stepped away. */
export interface Drop { id: number; x: number; y: number; z: number; loot: Loot; by?: number }
/** Things done now and then rather than held down: they travel on their own, not with the 30 Hz input. */
export type Order =
  | { o: 'cut'; id: number; cut: number; rise: Rise }
  | { o: 'move'; from: number; to: number }
  | { o: 'drop'; slot: number; n: number }
  | { o: 'spill'; what: AmmoKind | MatId; n: number }
  /** Hand over some of a contraption you carry. */
  | { o: 'give'; id: GadgetId; n: number }
  /** Change places in whatever you are riding, sound its horn, or do a turn for the crowd. */
  | { o: 'seat' }
  | { o: 'honk' }
  | { o: 'emote'; n: number }
  /** Plant a marker your squad can see, or take it away; and, once winded, stop holding on. */
  | { o: 'mark'; at: [number, number, number] | null }
  | { o: 'yield' };
export const EMOTES = 4;
/** An order as it came over the wire, or null if it is not one. */
export function readOrder(raw: unknown): Order | null {
  const r = raw as Record<string, unknown> | null, n = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  if (!r || typeof r !== 'object') return null;
  if (r.o === 'cut' && n(r.id, BUILT, 1e9) && n(r.cut, 0, 0xffff) && n(r.rise, 0, 4)) return { o: 'cut', id: r.id, cut: r.cut, rise: r.rise as Rise };
  if (r.o === 'move' && n(r.from, 0, 4) && n(r.to, 0, 4)) return { o: 'move', from: r.from, to: r.to };
  if (r.o === 'drop' && n(r.slot, 0, 4) && n(r.n, 1, 999)) return { o: 'drop', slot: r.slot, n: r.n };
  if (r.o === 'spill' && n(r.n, 1, 999) && (n(r.what, 0, 2) || (typeof r.what === 'string' && Object.hasOwn(AMMO, r.what)))) return { o: 'spill', what: r.what as AmmoKind | MatId, n: r.n };
  if (r.o === 'give' && n(r.id, 0, GADGETS.length - 1) && n(r.n, 1, KIT_CAP)) return { o: 'give', id: r.id as GadgetId, n: r.n };
  if (r.o === 'seat' || r.o === 'honk' || r.o === 'yield') return { o: r.o };
  if (r.o === 'mark') { const at = r.at; return at === null ? { o: 'mark', at } : Array.isArray(at) && at.length === 3 && at.every((v) => typeof v === 'number' && Math.abs(v) <= HALF * 1.1) ? { o: 'mark', at: [at[0], at[1], at[2]] } : null; }
  if (r.o === 'emote' && n(r.n, 0, EMOTES)) return { o: 'emote', n: r.n };
  return null;
}
/** How far away you can recut something of yours. */
export const FIT = 6.5;
export type Mode = 'ferry' | 'dive' | 'kite' | 'ground' | 'out' | 'ride';

export interface Body { x: number; y: number; z: number; vx: number; vy: number; vz: number; mode: Mode; crouch: boolean; onFloor: boolean;
  /** Seconds of slide left (below 0: seconds until the next), and how long ago a jump was asked for. */
  slide: number; want: number;
  /** Thrown by a pad: the kite opens at the top. */
  fly: boolean;
  /** The pad that has just thrown them, for whoever wants to show it. */
  flung: number;
  /** Winded: on hands and knees until a mate helps, or time runs out. */
  down: boolean }
export interface Player extends Body {
  idx: number;
  /** Same number, same side. On your own, nobody shares yours. */
  team: number;
  name: string;
  skin: number;
  bot: Brain | null;
  yaw: number;
  pitch: number;
  hp: number;
  shield: number;
  items: Array<Item | null>;
  slot: number;
  ammo: Record<AmmoKind, number>;
  mats: [number, number, number];
  cool: number;
  reload: number;
  using: number;
  bloom: number;
  kills: number;
  place: number;
  input: Input;
  prev: number;
  buildCool: number;
  /** The weak seam in whatever they last struck, and how many they have hit in a row. */
  seam: Seam | null;
  streak: number;
  hurtAt: number;
  hurtBy: number;
  /** How many ticks behind now the picture was that this player aimed at. Their shots are judged against that picture. 0: against now. */
  lag: number;
  hist: Float32Array;
  /** Contraptions in hand, by kind. */
  kit: [number, number, number, number];
  /** What they are riding, or -1, and in which seat. */
  ride: number; seat: number;
  /** When they last fired, and how much longer a press of the trigger still counts. */
  shotAt: number; trigger: number;
  /** The turn they are doing (0 none), and since when. */
  emote: number; emoteAt: number;
  /** Until when a second knock from the same bumper is ignored. */
  bumped: number;
  /** When they were last winded, how often, by whom; how far along being helped up is; and whom they are helping, or -1. */
  downAt: number; downs: number; downBy: number; aid: number; helps: number;
}
export interface Seam { id: number; x: number; y: number; z: number; nx: number; ny: number; nz: number; until: number }
export type Ev =
  /** `m`: what each round struck: 0–2 timber, brick, metal; 3 earth, 4 someone, 5 nothing. `guess`: our own page's forecast of it. */
  | { e: 'shot'; p: number; gun: string; o: [number, number, number]; to: Array<[number, number, number]>; m: number[]; guess?: boolean }
  /** hit 2 is a structure: what it gave, whether it was the seam, and where the next seam is. */
  | { e: 'swing'; p: number; hit: 0 | 1 | 2; at?: [number, number, number]; mat?: number; id?: number; gain?: number; streak?: number; seam?: Seam | null }
  | { e: 'hit'; p: number; by: number; dmg: number; head: boolean; shield: boolean; at: [number, number, number] }
  | { e: 'out'; p: number; by: number; how: string; place: number }
  | { e: 'build'; piece: Piece }
  | { e: 'gone'; ids: number[] }
  | { e: 'cut'; id: number; p: number; cut: number; rise: Rise }
  | { e: 'door'; id: number; k: number; way: number; p: number }
  | { e: 'dent'; id: number; hp: number }
  | { e: 'boom'; at: [number, number, number]; r: number }
  | { e: 'chest'; i: number; p: number }
  | { e: 'drop'; d: Drop }
  | { e: 'took'; id: number; p: number }
  | { e: 'cured'; p: number; id: string }
  | { e: 'squall'; stage: number; closing: boolean }
  | { e: 'win'; p: number }
  | { e: 'set'; g: Gadget }
  /** A contraption goes off: 0 the click before the thorns, 1 the thorns, 2 someone thrown. */
  | { e: 'spring'; id: number; k: 0 | 1 | 2; p: number }
  | { e: 'unset'; id: number }
  | { e: 'ride'; id: number; p: number; seat: number; was: number }
  | { e: 'wreck'; id: number }
  /** A vehicle hits something: how hard. */
  | { e: 'ram'; id: number; at: [number, number, number]; v: number }
  | { e: 'honk'; id: number }
  | { e: 'emote'; p: number; n: number }
  | { e: 'down'; p: number; by: number; how: string }
  /** Starts helping `who` up, or stops (-1). */
  | { e: 'help'; p: number; who: number }
  | { e: 'up'; p: number; by: number }
  | { e: 'mark'; p: number; at: [number, number, number] | null };
export interface Bomb { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; by: number; g: number; life: number }

const HIST = 16;
export const eyeY = (p: { y: number; crouch: boolean }) => p.y + (p.crouch ? 1.05 : 1.55);
/** The point beside the head that the camera sits straight behind, so the crosshair and the bullet share one line. */
export function pivot(p: { x: number; y: number; z: number; crouch: boolean }, yaw: number): [number, number, number] {
  return [p.x + Math.cos(yaw) * 0.55, eyeY(p) + 0.2, p.z - Math.sin(yaw) * 0.55];
}
export function look(yaw: number, pitch: number): [number, number, number] {
  const c = Math.cos(pitch);
  return [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c];
}

/** A ramp put up where someone stands comes up under them instead of over them. */
export function carry(w: World, q: Body, s: Piece): void {
  if (!s.rise || q.x < s.x0 || q.x > s.x1 || q.z < s.z0 || q.z > s.z1 || q.y < s.y0 - 0.4) return;
  const y = rampY(s, q.x, q.z);
  if (q.y < y && !w.blocker(q.x, q.z, y + 0.02)) { q.y = y; q.vy = 0; q.onFloor = true; }
}
/** Where a body really is, for shots: a stem from the hips' height to the collar, and the head. It leans as it runs and folds forward in a crouch. */
export function hull(p: Pick<Player, 'mode' | 'crouch' | 'vx' | 'vz' | 'yaw' | 'ride' | 'down'>, y: number): { lo: number; hi: number; lean: number; head: number; out: number } {
  const v = Math.hypot(p.vx, p.vz);
  if (p.mode === 'ride') return { lo: y + 0.45, hi: y + 0.98, lean: 0, head: y + 1.24, out: 0 };
  if (p.down) return { lo: y + 0.42, hi: y + 0.56, lean: 0.42, head: y + 0.74, out: 0.62 };
  if (p.mode === 'dive') return { lo: y + 0.7, hi: y + 1.0, lean: 0.45, head: y + 1.0, out: 0.75 };
  if (p.crouch && v > 4.2) return { lo: y + 0.25, hi: y + 0.62, lean: -0.3, head: y + 0.92, out: -0.42 };
  if (p.crouch) return { lo: y + 0.28, hi: y + (v > 0.6 ? 1.0 : 0.88), lean: 0.2, head: y + (v > 0.6 ? 1.29 : 1.14), out: v > 0.6 ? 0.33 : 0.4 };
  const k = Math.min(1, v / MOVE.sprint);
  return { lo: y + 0.3, hi: y + 1.36 - 0.1 * k, lean: 0.14 * k, head: y + 1.68 - 0.1 * k, out: 0.26 * k };
}
/** Half-angle of a gun's cone right now: a settled aim from a standstill puts the first shot exactly on the sights. */
export function coneOf(p: Pick<Player, 'vx' | 'vz' | 'crouch' | 'onFloor' | 'bloom' | 'mode'>, g: GunDef, aiming: boolean): number {
  const run = Math.min(1, Math.hypot(p.vx, p.vz) / MOVE.sprint), [a, b] = aiming ? g.aim : g.hip, air = p.mode === 'ground' && !p.onFloor;
  const c = a + (b - a) * p.bloom + run * (aiming ? 0.004 : 0.011) + (air ? (aiming ? 0.008 : 0.014) : 0);
  return p.crouch && run < 0.2 ? c * 0.7 : c;
}
/** One body step. Pure apart from the body, so the browser can predict with it. Returns fall damage. */
export function stepBody(w: World, p: Body, i: Input, prev: number, slow: boolean, dt: number): number {
  const s = Math.sin(i.yaw), c = Math.cos(i.yaw);
  const len = Math.max(1, Math.hypot(i.mx, i.mz));
  // mz forward, mx right.
  const wx = (c * i.mx - s * i.mz) / len, wz = (-s * i.mx - c * i.mz) / len;
  const jump = !p.down && !!(i.bits & BIT.jump) && !(prev & BIT.jump);
  p.flung = -1;
  if (p.mode === 'dive' || p.mode === 'kite') {
    const kite = p.mode === 'kite';
    const steep = Math.max(0, Math.min(1, -i.pitch / 1.2));
    const sp = kite ? MOVE.kiteGlide : MOVE.glide - 12 * steep;
    const k = 1 - Math.exp(-dt * 2.2);
    p.vx += (wx * sp - p.vx) * k;
    p.vz += (wz * sp - p.vz) * k;
    p.vy += ((kite ? -MOVE.kite : -(24 + (MOVE.dive - 24) * steep)) - p.vy) * (1 - Math.exp(-dt * (kite ? 4 : 1.6)));
    const high = p.y - w.support(p.x, p.z, p.y);
    if (!kite && (jump || high < KITE_OPEN)) p.mode = 'kite';
    // Opened too soon? Fold it and fall on, while there is height to spare.
    else if (kite && jump && high > KITE_FOLD) p.mode = 'dive';
  } else {
    p.crouch = p.down || (!!(i.bits & BIT.crouch) && p.onFloor);
    const fwd = i.mz > 0.3, going = Math.hypot(p.vx, p.vz);
    // Drop into a crouch at a run and you slide: fast at first, further downhill.
    p.slide = p.slide > 0 ? p.slide - dt : Math.min(0, p.slide + dt);
    if (p.crouch && !(prev & BIT.crouch) && p.slide === 0 && going > 5.6 && !p.down) { p.slide = SLIDE.time; const k = SLIDE.speed / going; p.vx *= k; p.vz *= k; }
    if (p.slide > 0 && (!p.crouch || jump)) p.slide = -SLIDE.rest;
    if (p.slide > 0 && going > 1) {
      const down = (ground(p.x, p.z) - ground(p.x + (p.vx / going) * 1.2, p.z + (p.vz / going) * 1.2)) / 1.2;
      if (down > 0.12 && p.y - ground(p.x, p.z) < 0.3) p.slide = Math.min(SLIDE.time, p.slide + dt * Math.min(1, 0.55 + down * 1.6));
      if (p.slide <= dt) p.slide = -SLIDE.rest;
    }
    const wade = p.y < -0.45 ? 0.55 : 1;
    const sp = wade * (p.down ? WIND.crawl : p.crouch ? MOVE.crouch : slow || i.bits & BIT.aim ? MOVE.aim : i.bits & BIT.sprint && fwd ? MOVE.sprint : MOVE.walk);
    if (p.slide > 0) { const want = MOVE.crouch + (SLIDE.speed - MOVE.crouch) * Math.sqrt(p.slide / SLIDE.time), k = going > 0.1 ? 1 + (want / going - 1) * (1 - Math.exp(-dt * 8)) : 1, a = i.mx * dt * 1.1, c0 = Math.cos(a), s0 = Math.sin(a), vx = p.vx * k; p.vx = vx * c0 - p.vz * k * s0; p.vz = vx * s0 + p.vz * k * c0; }
    else {
      const k = 1 - Math.exp(-dt * (p.onFloor ? 13 : p.fly ? 1.6 : 3));
      p.vx += (wx * sp - p.vx) * k;
      p.vz += (wz * sp - p.vz) * k;
    }
    // A jump asked for a moment too early still happens on landing.
    p.want = jump ? 0.13 : Math.max(0, p.want - dt);
    if (p.want > 0 && p.onFloor) { p.vy = MOVE.jump; p.onFloor = false; p.want = 0; }
    p.vy -= MOVE.gravity * dt;
    if (p.fly && p.vy < 3) { p.fly = false; p.mode = 'kite'; }
  }
  const car = (x: number, z: number, y: number) => w.rides.some((r) => Math.abs(r.x - x) < 4 && Math.abs(r.z - z) < 4 && y < r.y + RIDES[r.kind]!.top - 0.45 && y + 1.7 > r.y && touches(r, x, z, MOVE.radius - 0.06));
  const inside = w.blocker(p.x, p.z, p.y) || car(p.x, p.z, p.y);
  // Cliffs are climbed with ramps, not on foot.
  const foot = ground(p.x, p.z), onLand = p.mode === 'ground' && p.y - foot < 0.6;
  const wall = (x: number, z: number) => onLand && ground(x, z) - foot > 0.02 + 1.25 * Math.hypot(x - p.x, z - p.z);
  const nx = Math.max(-HALF + 5, Math.min(HALF - 5, p.x + p.vx * dt));
  if (inside || (!w.blocker(nx, p.z, p.y) && !wall(nx, p.z) && !car(nx, p.z, p.y))) p.x = nx;
  else p.vx = 0;
  const nz = Math.max(-HALF + 5, Math.min(HALF - 5, p.z + p.vz * dt));
  if (inside || (!w.blocker(p.x, nz, p.y) && !wall(p.x, nz) && !car(p.x, nz, p.y))) p.z = nz;
  else p.vz = 0;
  let floor = w.support(p.x, p.z, p.y);
  for (const r of w.rides) { const top = r.y + RIDES[r.kind]!.top; if (Math.abs(r.x - p.x) < 4 && Math.abs(r.z - p.z) < 4 && top > floor && p.y > top - 0.5 && touches(r, p.x, p.z, 0.1)) floor = top; }
  let ny = p.y + p.vy * dt;
  if (p.vy > 0 && !inside && w.blocker(p.x, p.z, ny)) { ny = p.y; p.vy = 0; }
  let fall = 0;
  // Stick to slopes and steps on the way down instead of hopping.
  if (ny <= floor || (p.onFloor && p.vy <= 0 && ny - floor < 0.45)) {
    const pad = p.mode !== 'dive' && !p.down ? w.throwers.find((g) => within(g, p.x, floor, p.z)) : undefined;
    if (pad) {
      // Straight up, keeping whatever way they had; nobody is hurt by landing on one.
      p.y = floor; p.vy = pad.kind === 1 ? GADGET.gust : GADGET.bounce; p.onFloor = false; p.crouch = false; p.slide = 0; p.mode = 'ground'; p.fly = pad.kind === 1; p.flung = pad.id;
      return 0;
    }
    if (p.mode === 'ground' && p.vy < -17) fall = (-p.vy - 17) * 7;
    ny = floor;
    p.vy = 0;
    p.onFloor = true;
    p.fly = false;
    p.mode = 'ground';
  } else p.onFloor = false;
  p.y = Math.max(ny, SEA - 1.1);
  if (p.y === SEA - 1.1) { p.onFloor = true; p.vy = 0; p.mode = 'ground'; }
  return fall;
}

export interface Seat { name: string; skin: number; bot: boolean }
const NAMES = 'Juniper Bexley Tamsin Orrin Pascal Wren Idris Marlo Sorrel Dunstan Pike Yara Cosmo Fable Linus Odette Rafe Bramble Kit Zadie Hollis Inez Jarrah Moss Nell Otto Petra Quill Rue Silas Thea Umber Vesper Wilf Xanthe Yves Zeb Anouk Basil Clem'.split(' ');
export function botName(i: number): string {
  return `${NAMES[(i * 7) % NAMES.length]}${i % 3 ? '' : '_' + ((i * 37) % 90 + 10)}`;
}

export class Game {
  readonly world: World;
  /** Ways through the houses, for bots. */
  readonly paths: Paths;
  readonly players: Player[] = [];
  readonly drops = new Map<number, Drop>();
  readonly chests: Array<Spot & { open: boolean }>;
  readonly bombs: Bomb[] = [];
  events: Ev[] = [];
  readonly rand: () => number;
  time = 0;
  tick = 0;
  over = false;
  winner = -1;
  readonly ferry: { x: number; z: number; dx: number; dz: number; len: number };
  squall = { stage: 0, closing: false, left: SQUALL[0].wait as number, x: 0, z: 0, r: CALM, fx: 0, fz: 0, fr: CALM, tx: 0, tz: 0, tr: SQUALL[0].r as number };
  private ids = 1;
  private bombId = 1;

  /** `size`: how many to a side; seats fill the sides in order, and a bot takes any that is empty. */
  constructor(readonly seed: number, seats: Array<Seat | null>, readonly size = 1) {
    this.rand = rng(seed ^ 0x51f3a);
    const island = buildIsland();
    this.world = new World(island);
    this.paths = new Paths(this.world);
    this.chests = island.spots.filter((s) => s.chest).map((s) => ({ ...s, open: false }));
    for (const s of island.spots) if (!s.chest) this.scatter(s.x, s.y, s.z, 1);
    const a = this.rand() * Math.PI * 2, off = (this.rand() - 0.5) * 760;
    const dx = Math.cos(a), dz = Math.sin(a);
    this.ferry = { x: -dx * HALF - dz * off, z: -dz * HALF + dx * off, dx, dz, len: HALF * 2 };
    this.nextEye();
    this.world.rides.push(...park(this.world, this.rand));
    for (let i = 0; i < LOBBY; i++) {
      const seat = seats[i] ?? { name: botName(i), skin: Math.floor(this.rand() * 1000), bot: true };
      this.players.push({
        idx: i, team: Math.floor(i / size), name: seat.name, skin: seat.skin, bot: seat.bot ? newBrain(this.rand) : null,
        x: this.ferry.x, y: FERRY.height, z: this.ferry.z, vx: 0, vy: 0, vz: 0, mode: 'ferry', crouch: false, onFloor: false,
        yaw: Math.atan2(-dx, -dz), pitch: 0, hp: MAX_HP, shield: 0, items: [null, null, null, null, null], slot: 0,
        ammo: { light: 0, heavy: 0, shell: 0, long: 0, bomb: 0 }, mats: [0, 0, 0], cool: 0, reload: 0, using: 0, bloom: 0, kills: 0, place: 0, kit: [0, 0, 0, 0], ride: -1, seat: 0, shotAt: -9, trigger: 0, emote: 0, emoteAt: 0, bumped: 0,
        slide: 0, want: 0, fly: false, flung: -1, down: false, downAt: -9, downs: 0, downBy: -1, aid: 0, helps: -1, input: idle(), prev: 0, buildCool: 0, seam: null, streak: 0, hurtAt: -99, hurtBy: -1, lag: 0, hist: new Float32Array(HIST * 3),
      });
    }
  }

  get alive(): number {
    let n = 0;
    for (const p of this.players) if (p.mode !== 'out') n++;
    return n;
  }
  /** Sides still standing. */
  get sides(): number { return new Set(this.players.filter((p) => p.mode !== 'out').map((p) => p.team)).size; }
  ferryAt(t = this.time): { x: number; z: number; k: number } {
    const d = Math.min(this.ferry.len, t * FERRY.speed);
    return { x: this.ferry.x + this.ferry.dx * d, z: this.ferry.z + this.ferry.dz * d, k: d / this.ferry.len };
  }
  private nextEye(): void {
    const q = this.squall, st = SQUALL[Math.min(q.stage, SQUALL.length - 1)]!;
    q.tr = st.r;
    // The next eye always fits inside the current one, on land where possible.
    for (let k = 0; k < 30; k++) {
      const a = this.rand() * Math.PI * 2, d = Math.sqrt(this.rand()) * Math.max(0, Math.min(q.r - st.r, 600));
      q.tx = q.x + Math.cos(a) * d;
      q.tz = q.z + Math.sin(a) * d;
      if (ground(q.tx, q.tz) > 3) break;
    }
  }

  private pick<T extends { weight: number }>(o: Record<string, T>): T {
    const v = Object.values(o);
    let n = this.rand() * v.reduce((s, g) => s + g.weight, 0);
    for (const g of v) if ((n -= g.weight) <= 0) return g;
    return v[0]!;
  }
  private grade(luck: number): number {
    const r = this.rand() / luck;
    return r < 0.025 ? 4 : r < 0.09 ? 3 : r < 0.24 ? 2 : r < 0.52 ? 1 : 0;
  }
  private putDown(x: number, y: number, z: number, loot: Loot, by?: number): void {
    const d: Drop = { id: this.ids++, x, y: this.world.support(x, z, y + 0.6), z, loot };
    if (by !== undefined) d.by = by;
    this.drops.set(d.id, d);
    this.events.push({ e: 'drop', d });
  }
  private scatter(x: number, y: number, z: number, luck: number): void {
    const j = () => (this.rand() - 0.5) * 1.8;
    if (luck > 1 || this.rand() < 0.72) {
      const g = this.pick(GUNS);
      this.putDown(x + j(), y, z + j(), { k: 'gun', id: g.id, g: this.grade(luck), mag: g.mag });
      this.putDown(x + j(), y, z + j(), { k: 'ammo', id: g.ammo, n: AMMO[g.ammo].pickup });
    }
    if (luck > 1 || this.rand() < 0.4) {
      const c = this.pick(CURES);
      this.putDown(x + j(), y, z + j(), { k: 'cure', id: c.id, n: c.id === 'wrap' ? 5 : c.id === 'tonic' ? 3 : 1 });
    }
    if (this.rand() < (luck > 1 ? 0.55 : 0.15)) {
      let n = this.rand() * GADGETS.reduce((t, g) => t + g.weight, 0), id = 0;
      GADGETS.some((g, i) => ((id = i), (n -= g.weight) <= 0));
      this.putDown(x + j(), y, z + j(), { k: 'kit', id: id as GadgetId, n: GADGETS[id]!.find });
    }
    if (luck > 1) this.putDown(x + j(), y, z + j(), { k: 'mat', id: Math.floor(this.rand() * 3) as MatId, n: 30 });
  }

  /** What E would do right now. */
  reach(p: Player): { mate: Player } | { chest: number } | { drop: Drop } | { door: Piece; k: number } | { ride: Ride } | null {
    if (p.down) return null;
    // One of your own on the ground comes before anything else.
    if (this.size > 1) for (const q of this.side(p)) if (q.down && Math.hypot(q.x - p.x, q.z - p.z) < WIND.reach && Math.abs(q.y - p.y) < 1.5) return { mate: q };
    let best: { chest: number } | { drop: Drop } | { door: Piece; k: number } | { ride: Ride } | null = null, bd = 2.4;
    this.chests.forEach((c, i) => {
      const d = Math.hypot(c.x - p.x, c.z - p.z) + Math.abs(c.y - p.y) * 0.7;
      if (!c.open && d < bd) { bd = d; best = { chest: i }; }
    });
    for (const d of this.drops.values()) {
      if (d.loot.k !== 'gun' && d.loot.k !== 'cure') continue;
      if (Math.abs(d.x - p.x) > 2.4 || Math.abs(d.z - p.z) > 2.4) continue;
      const q = Math.hypot(d.x - p.x, d.z - p.z) + Math.abs(d.y - p.y) * 0.7;
      if (q < bd) { bd = q; best = { drop: d }; }
    }
    // Doors answer to whoever's side hung them; anyone else has to break in.
    for (const s of this.world.hung) {
      if (Math.abs(s.x0 - p.x) > 7 || Math.abs(s.z0 - p.z) > 7 || this.players[s.owner]!.team !== p.team) continue;
      doorways(s.piece, s.cut).forEach((g, k) => {
        const b = leaf(s, g), q = Math.hypot((b.x0 + b.x1) / 2 - p.x, (b.z0 + b.z1) / 2 - p.z) + Math.abs(b.y0 - p.y) * 0.7;
        if (q < bd) { bd = q; best = { door: s, k }; }
      });
    }
    if (!best) for (const r of this.world.rides) if (r.hp > 0 && Math.abs(r.x - p.x) < 5 && Math.abs(r.z - p.z) < 5 && Math.abs(r.y - p.y) < 2 && touches(r, p.x, p.z, 1.25) && r.seats.includes(-1) && r.seats.every((q) => q < 0 || this.players[q]!.team === p.team)) return { ride: r };
    return best;
  }
  private use(p: Player): void {
    const r = this.reach(p);
    if (!r) return;
    if ('mate' in r) { if (!this.side(p).some((q) => q.helps === r.mate.idx)) { p.helps = r.mate.idx; r.mate.aid = 0; p.reload = p.using = 0; this.events.push({ e: 'help', p: p.idx, who: r.mate.idx }); } return; }
    if ('chest' in r) {
      const c = this.chests[r.chest]!;
      c.open = true;
      this.events.push({ e: 'chest', i: r.chest, p: p.idx });
      this.scatter(c.x, c.y, c.z, 1.7);
      return;
    }
    if ('ride' in r) { this.board(p, r.ride); return; }
    if ('door' in r) {
      const s = r.door, b = leaf(s, doorways(s.piece, s.cut)[r.k]!), m = MOVE.radius, thin = s.x1 - s.x0 < 1;
      let way = 0;
      // It swings away from whoever pushes it, and will not shut on anyone.
      if (!s.doors[r.k]) way = (thin ? p.x > s.x0 + 0.1 : p.z > s.z0 + 0.1) ? -1 : 1;
      else if (this.players.some((q) => q.mode === 'ground' && q.x + m > b.x0 && q.x - m < b.x1 && q.z + m > b.z0 && q.z - m < b.z1 && q.y < b.y1 && q.y + MOVE.height > b.y0)) return;
      this.world.swing(s.id, r.k, way);
      this.events.push({ e: 'door', id: s.id, k: r.k, way, p: p.idx });
      return;
    }
    const it = r.drop.loot as Item;
    if (it.k === 'cure') {
      const def = CURES[it.id]!;
      const same = p.items.find((q) => q?.k === 'cure' && q.id === it.id && q.n < def.stack);
      if (same && same.k === 'cure') {
        const n = Math.min(it.n, def.stack - same.n);
        same.n += n;
        it.n -= n;
        if (!it.n) this.take(r.drop, p);
        return;
      }
    }
    let at = p.items.indexOf(null);
    if (at < 0) {
      if (!p.slot) return;
      at = p.slot - 1;
      this.putDown(p.x, p.y, p.z, p.items[at]!);
    }
    p.items[at] = it;
    p.reload = p.using = 0;
    this.take(r.drop, p);
  }
  /** Climb into the first free seat; the driver's is first. */
  private board(p: Player, r: Ride): void {
    const seat = r.seats.indexOf(-1);
    r.seats[seat] = p.idx;
    Object.assign(p, { mode: 'ride', ride: r.id, seat, reload: 0, using: 0, slide: 0, crouch: true, onFloor: true, fly: false, emote: 0, vx: r.vx, vy: 0, vz: r.vz });
    [p.x, p.y, p.z] = seatAt(r, seat);
    r.moved = true;
    this.events.push({ e: 'ride', id: r.id, p: p.idx, seat, was: -1 });
  }
  /** Get down beside it, wherever there is room. */
  leave(p: Player): void {
    const r = this.world.rides[p.ride];
    if (!r) return;
    const d = RIDES[r.kind]!, left = d.seats[p.seat]![0] <= 0 ? -1 : 1, s = Math.sin(r.yaw), c = Math.cos(r.yaw), was = p.seat;
    r.seats[p.seat] = -1;
    Object.assign(p, { mode: 'ground', ride: -1, crouch: false, onFloor: false, vx: r.vx * 0.55, vy: 2.2, vz: r.vz * 0.55, prev: p.input.bits });
    let at: [number, number, number] = [r.x, r.y + d.top, r.z];
    for (const [a, b] of [[left, 0], [-left, 0], [left, 1.4], [-left, 1.4], [0, d.hl + 0.6], [0, -d.hl - 0.6]] as const) {
      const ox = a * (d.hw + 0.5), x = r.x + c * ox + s * b, z = r.z - s * ox + c * b, y = this.world.support(x, z, r.y + 0.5);
      if (!this.world.blocker(x, z, y) && Math.abs(y - r.y) < 1.6) { at = [x, Math.max(y, r.y), z]; break; }
    }
    [p.x, p.y, p.z] = at;
    this.events.push({ e: 'ride', id: r.id, p: p.idx, seat: -1, was });
  }
  /** Toss something onto the ground a step ahead, or at your feet if there is a wall in the way. */
  private toss(p: Player, loot: Loot): void {
    const a = p.yaw + (this.rand() - 0.5) * 0.9, d = 1.35 + this.rand() * 0.45, x = p.x - Math.sin(a) * d, z = p.z - Math.cos(a) * d, free = this.world.clear(p.x, p.y + 0.9, p.z, x, p.y + 0.9, z);
    this.putDown(free ? x : p.x, p.y, free ? z : p.z, loot, p.idx);
  }
  /** Recutting, and sorting through the pack. False if it could not be done. */
  order(p: Player, o: Order): boolean {
    if (p.mode === 'out' || this.over) return false;
    if (o.o === 'mark') { this.events.push({ e: 'mark', p: p.idx, at: o.at }); return true; }
    if (o.o === 'yield') { if (!p.down) return false; this.lose(p, p.downBy, 'faded'); return true; }
    if (p.down) return false;
    if (o.o === 'move') {
      const a = p.items[o.from], b = p.items[o.to];
      if (!a || o.from === o.to) return false;
      // Two part-used stacks of the same thing become one.
      const room = a.k === 'cure' && b?.k === 'cure' && a.id === b.id ? CURES[a.id]!.stack - b.n : 0;
      if (room > 0 && a.k === 'cure' && b?.k === 'cure') { const n = Math.min(room, a.n); b.n += n; a.n -= n; if (!a.n) p.items[o.from] = null; }
      else { p.items[o.to] = a; p.items[o.from] = b ?? null; }
      if (p.slot - 1 === o.from || p.slot - 1 === o.to) p.reload = p.using = 0;
      return true;
    }
    if (o.o === 'seat' || o.o === 'honk') {
      const q = p.mode === 'ride' ? this.world.rides[p.ride] : undefined;
      if (!q) return false;
      if (o.o === 'honk') { if (p.seat) return false; this.events.push({ e: 'honk', id: q.id }); return true; }
      const n = q.seats.length, to = Array.from({ length: n - 1 }, (_, k) => (p.seat + 1 + k) % n).find((k) => q.seats[k]! < 0), was = p.seat;
      if (to === undefined) return false;
      q.seats[was] = -1; q.seats[to] = p.idx; p.seat = to; p.reload = p.using = 0;
      this.events.push({ e: 'ride', id: q.id, p: p.idx, seat: to, was });
      return true;
    }
    if (p.mode !== 'ground') return false;
    if (o.o === 'emote') { if (p.emote === o.n || !p.onFloor) return false; p.emote = o.n; p.emoteAt = this.time; this.events.push({ e: 'emote', p: p.idx, n: o.n }); return true; }
    if (o.o === 'drop') {
      const it = p.items[o.slot];
      if (!it) return false;
      if (it.k === 'cure' && o.n < it.n) { it.n -= o.n; this.toss(p, { ...it, n: o.n }); }
      else { p.items[o.slot] = null; this.toss(p, it); }
      if (p.slot - 1 === o.slot) p.reload = p.using = 0;
      return true;
    }
    if (o.o === 'spill') {
      if (typeof o.what === 'number') { const n = Math.min(o.n, p.mats[o.what]); if (!n) return false; p.mats[o.what] -= n; this.toss(p, { k: 'mat', id: o.what, n }); }
      else { const n = Math.min(o.n, p.ammo[o.what]); if (!n) return false; p.ammo[o.what] -= n; this.toss(p, { k: 'ammo', id: o.what, n }); }
      return true;
    }
    if (o.o === 'give') { const n = Math.min(o.n, p.kit[o.id]); if (!n) return false; p.kit[o.id] -= n; this.toss(p, { k: 'kit', id: o.id, n }); return true; }
    if (o.o !== 'cut') return false;
    const s = this.world.solids.get(o.id) as Piece | undefined;
    if (!s?.slot || this.players[s.owner]!.team !== p.team || o.cut > whole(s.piece)) return false;
    const far = (v: number, lo: number, hi: number) => Math.max(lo - v, 0, v - hi);
    if (Math.hypot(far(p.x, s.x0, s.x1), far(p.y + 1, s.y0, s.y1), far(p.z, s.z0, s.z1)) > FIT) return false;
    // Nothing left of it is the same as taking it down.
    if (o.cut === whole(s.piece)) { this.hurtSolid(s.id, 1e6); return true; }
    if (s.cut === o.cut && (s.piece !== 'ramp' || !o.rise || s.rise === o.rise)) return false;
    this.world.recut(s.id, o.cut, o.rise);
    this.events.push({ e: 'cut', id: s.id, p: p.idx, cut: s.cut, rise: s.rise });
    return true;
  }
  private take(d: Drop, p: Player): void {
    this.drops.delete(d.id);
    this.events.push({ e: 'took', id: d.id, p: p.idx });
  }

  damage(p: Player, dmg: number, by: number, how: string, at: [number, number, number], head = false, pierce = false): void {
    if (p.mode === 'out' || this.over || dmg <= 0 || (by >= 0 && by !== p.idx && this.players[by]!.team === p.team) || (p.down && this.time - p.downAt < WIND.mercy)) return;
    dmg = Math.round(dmg);
    const soak = pierce ? 0 : Math.min(p.shield, dmg);
    p.shield -= soak;
    p.hp -= dmg - soak;
    if (by >= 0 && by !== p.idx) { p.hurtAt = this.time; p.hurtBy = by; }
    if (!pierce) this.events.push({ e: 'hit', p: p.idx, by, dmg, head, shield: soak > 0, at });
    if (p.emote) { p.emote = 0; this.events.push({ e: 'emote', p: p.idx, n: 0 }); }
    if (p.hp > 0) return;
    p.hp = 0;
    if (p.mode === 'ride') this.leave(p);
    // A bleed-out in the dust still counts for whoever hit them last.
    const killer = by >= 0 && by !== p.idx ? by : this.time - p.hurtAt < 12 ? p.hurtBy : -1;
    if (!p.down && this.side(p).some((q) => q !== p && !q.down)) this.fell(p, killer, how);
    else this.lose(p, p.down && p.downBy >= 0 ? p.downBy : killer, how);
  }
  /** Everyone of their side still in it, themselves included. */
  side(p: Player): Player[] { return this.players.slice(p.team * this.size, (p.team + 1) * this.size).filter((q) => q.mode !== 'out'); }
  /** Winded: down on hands and knees, with a while to be helped. */
  private fell(p: Player, by: number, how: string): void {
    this.letGo(p);
    Object.assign(p, { mode: 'ground', down: true, downAt: this.time, downs: p.downs + 1, downBy: by, aid: 0, hp: MAX_HP, shield: 0, crouch: true, fly: false, slide: 0, reload: 0, using: 0, emote: 0 });
    this.events.push({ e: 'down', p: p.idx, by, how });
  }
  private letGo(p: Player): void { if (p.helps < 0) return; this.players[p.helps]!.aid = 0; p.helps = -1; this.events.push({ e: 'help', p: p.idx, who: -1 }); }
  /** Seconds they last this time, if nobody comes. */
  static lasts(p: Player): number { return WIND.last[Math.min(p.downs, WIND.last.length) - 1] ?? WIND.last[0]; }
  /** One tick on the ground: fading, or on the way up again. */
  private fade(p: Player, dt: number): void {
    if (this.over) return;
    const h = this.side(p).find((q) => q.helps === p.idx);
    if (!h) { p.hp -= (MAX_HP / Game.lasts(p)) * dt; if (p.hp <= 0) this.lose(p, p.downBy, 'faded'); return; }
    p.aid += dt;
    if (p.aid < WIND.help) return;
    Object.assign(p, { down: false, crouch: false, hp: WIND.back, aid: 0, cool: 0.4 });
    h.helps = -1;
    this.events.push({ e: 'up', p: p.idx, by: h.idx });
  }
  /** Out for good: everything they carried is left behind, and mates still on the ground have nobody left to help them. */
  private lose(p: Player, killer: number, how: string): void {
    this.letGo(p);
    p.hp = 0;
    p.place = this.sides;
    p.mode = 'out'; p.down = false;
    if (killer >= 0) this.players[killer]!.kills++;
    this.events.push({ e: 'out', p: p.idx, by: killer, how, place: p.place });
    const j = () => (this.rand() - 0.5) * 2.4;
    for (const it of p.items) if (it) this.putDown(p.x + j(), p.y, p.z + j(), it);
    p.items.fill(null);
    for (const k of Object.keys(p.ammo) as AmmoKind[]) if (p.ammo[k]) this.putDown(p.x + j(), p.y, p.z + j(), { k: 'ammo', id: k, n: p.ammo[k] });
    p.mats.forEach((n, m) => n && this.putDown(p.x + j(), p.y, p.z + j(), { k: 'mat', id: m as MatId, n }));
    p.kit.forEach((n, k) => n && this.putDown(p.x + j(), p.y, p.z + j(), { k: 'kit', id: k as GadgetId, n }));
    p.kit = [0, 0, 0, 0];
    const left = this.side(p);
    if (left.length && left.every((q) => q.down)) { for (const q of left) if (q.mode !== 'out') this.lose(q, q.downBy, 'faded'); return; }
    if (this.sides <= 1 && !this.over) {
      this.over = true;
      const w = this.players.find((q) => q.mode !== 'out');
      this.winner = w ? w.idx : p.idx;
      // The whole side shares the win, whoever is left of it.
      for (const q of this.players) if (q.team === this.players[this.winner]!.team) { q.place = 1; this.events.push({ e: 'win', p: q.idx }); }
    }
  }
  private hurtSolid(id: number, dmg: number): void {
    const gone = this.world.hurt(id, dmg);
    if (gone.length) {
      this.events.push({ e: 'gone', ids: gone });
      for (const g of [...this.world.gadgets.values()]) if (g.on >= 0 && gone.includes(g.on)) this.scrap(g);
    }
    else this.events.push({ e: 'dent', id, hp: Math.round(this.world.solids.get(id)?.hp ?? 0) });
  }
  private scrap(g: Gadget): void { if (this.world.unset(g.id)) this.events.push({ e: 'unset', id: g.id }); }
  private hurtGadget(g: Gadget, dmg: number): void { g.hp -= dmg; if (g.hp <= 0) this.scrap(g); }
  /** Damage to a vehicle; at nothing left it goes up, and throws everyone out. */
  hurtRide(r: Ride, dmg: number, by = -1): void {
    if (r.hp <= 0) return;
    r.hp -= dmg; r.moved = true;
    if (r.hp > 0) return;
    r.hp = 0;
    this.events.push({ e: 'boom', at: [r.x, r.y + 0.8, r.z], r: 4 }, { e: 'wreck', id: r.id });
    for (const k of [...r.seats]) if (k >= 0) { const q = this.players[k]!; this.leave(q); q.vy = 7; this.damage(q, 45, by, 'wreck', [q.x, q.y + 1, q.z]); }
    r.vy = 5; r.floor = false;
    for (const q of this.players) if (q.mode === 'ground') { const d = Math.hypot(q.x - r.x, q.z - r.z); if (d < 4.2 && Math.abs(q.y - r.y) < 3) this.damage(q, 55 * (1 - d / 6), by, 'wreck', [q.x, q.y + 1, q.z]); }
    for (const o of this.world.rides) if (o !== r && Math.hypot(o.x - r.x, o.z - r.z) < 4.5) this.hurtRide(o, 140, by);
  }
  /** Nearest vehicle along a ray, but for the one you are in. */
  private carRay(me: Player, o: [number, number, number], d: [number, number, number], max: number): { r: Ride; t: number } | null {
    let best: { r: Ride; t: number } | null = null;
    for (const r of this.world.rides) {
      if (r.id === me.ride || Math.abs(r.x - o[0]) > max + 4 || Math.abs(r.z - o[2]) > max + 4) continue;
      const t = rideRay(r, o, d, best?.t ?? max);
      if (t < (best?.t ?? max)) best = { r, t };
    }
    return best;
  }
  /** Where someone was `ago` ticks before the end of this one, between ticks if need be. */
  private past(q: Player, ago: number): [number, number, number] {
    const t = this.tick - Math.max(1.001, Math.min(HIST - 2, ago)), a = Math.floor(t), u = t - a, i = ((a % HIST + HIST) % HIST) * 3, j = (((a + 1) % HIST + HIST) % HIST) * 3, h = q.hist;
    if (!h[i + 1] || !h[j + 1] || Math.hypot(h[i]! - h[j]!, h[i + 2]! - h[j + 2]!) > 4) return [q.x, q.y, q.z];
    return [h[i]! + (h[j]! - h[i]!) * u, h[i + 1]! + (h[j + 1]! - h[i + 1]!) * u, h[i + 2]! + (h[j + 2]! - h[i + 2]!) * u];
  }
  private log(p: Player): void { const h = (this.tick % HIST) * 3; p.hist[h] = p.x; p.hist[h + 1] = p.y; p.hist[h + 2] = p.z; }
  /** Nearest body along a ray, with others placed where the shooter saw them. */
  bodyRay(me: Player, o: [number, number, number], d: [number, number, number], max: number): { p: Player; t: number; head: boolean } | null {
    let best: { p: Player; t: number; head: boolean } | null = null;
    for (const q of this.players) {
      if (q === me || q.team === me.team || q.mode === 'out' || q.mode === 'ferry') continue;
      let { x, y, z } = q;
      if (me.lag) [x, y, z] = this.past(q, me.lag);
      const rx = x - o[0], ry = y + 0.9 - o[1], rz = z - o[2], mid = rx * d[0] + ry * d[1] + rz * d[2];
      if (mid < -1.5 || mid > max + 1.5 || rx * rx + ry * ry + rz * rz - mid * mid > 4) continue;
      const h = hull(q, y), s = -Math.sin(q.yaw), c = -Math.cos(q.yaw), cap = best?.t ?? max;
      // The head is a ball; the rest is a stem from hips to collar, both a touch more generous with distance.
      const hx = rx + s * h.out, hy = h.head - o[1], hz = rz + c * h.out, th = hx * d[0] + hy * d[1] + hz * d[2], rh = 0.185 + Math.max(0, th) * 0.0005, off = hx * hx + hy * hy + hz * hz - th * th;
      if (th > 0 && off < rh * rh) { const t = Math.max(0, th - Math.sqrt(rh * rh - off)); if (t < cap) { best = { p: q, t, head: true }; continue; } }
      const ex = s * h.lean, ey = h.hi - h.lo, ez = c * h.lean, wx = -rx, wy = o[1] - h.lo, wz = -rz, bb = d[0] * ex + d[1] * ey + d[2] * ez, cc = ex * ex + ey * ey + ez * ez, dd = d[0] * wx + d[1] * wy + d[2] * wz, ee = ex * wx + ey * wy + ez * wz, den = cc - bb * bb;
      const u = Math.max(0, Math.min(1, den > 1e-6 ? (ee - bb * dd) / den : 0)), t0 = Math.max(0, bb * u - dd), rad = 0.33 + Math.min(0.1, t0 * 0.0006), px = wx + d[0] * t0 - ex * u, py = wy + d[1] * t0 - ey * u, pz = wz + d[2] * t0 - ez * u, gap = px * px + py * py + pz * pz;
      if (gap >= rad * rad) continue;
      const t = Math.max(0, t0 - Math.sqrt(rad * rad - gap));
      if (t < cap) best = { p: q, t, head: false };
    }
    return best;
  }
  /** Where one pull of the trigger goes, and what each round meets. Nothing is harmed by asking. */
  private cast(p: Player, g: GunDef, rnd: () => number) {
    // From where they stood in the picture they aimed with, so the round goes where the sights were.
    const [ax, ay, az] = p.lag ? this.past(p, 2 - p.input.k) : [p.x, p.y, p.z], at = { x: ax, y: ay, z: az, crouch: p.crouch }, pv = pivot(at, p.yaw), eye: [number, number, number] = [ax, eyeY(at), az], o = this.world.clear(...eye, ...pv) ? pv : eye;
    const cone = coneOf(p, g, !!(p.input.bits & BIT.aim)), spin = rnd() * Math.PI * 2;
    if (g.splash) return { o, d: look(p.yaw + Math.cos(spin) * cone, p.pitch + Math.sin(spin) * cone), rays: [] };
    const rays = Array.from({ length: g.pellets }, (_, k) => {
      // Shot lands in an even rosette, one in the middle; a single round falls anywhere in its cone, mostly near the centre.
      const a = g.pellets > 1 ? spin + (k < 4 ? k * 2.094 : (k - 4) * 1.257 + 0.5) : spin, q = cone * (g.pellets > 1 ? (k ? (k < 4 ? 0.42 : 0.92) : 0) * (0.9 + rnd() * 0.2) : rnd() ** 0.7);
      const d = look(p.yaw + (Math.cos(a) * q) / Math.max(0.3, Math.cos(p.pitch)), p.pitch + Math.sin(a) * q);
      const wall = this.world.ray(...o, ...d, g.far), car = this.carRay(p, o, d, wall.t), trap = gadgetRay(this.world, o, d, car?.t ?? wall.t), reach = trap?.t ?? car?.t ?? wall.t;
      const b = this.bodyRay(p, o, d, reach), t = b ? b.t : reach, at: [number, number, number] = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
      return { at, t, b, trap: b ? null : trap, car: b || trap ? null : car, solid: b || trap || car ? null : wall.solid, m: b ? 4 : trap || car ? 2 : wall.solid ? wall.solid.mat : wall.t < g.far ? 3 : 5 };
    });
    return { o, d: look(p.yaw, p.pitch), rays };
  }
  private fire(p: Player, it: Extract<Item, { k: 'gun' }>): void {
    const g = GUNS[it.id]!, mult = GRADES[it.g]!.dmg, { o, d, rays } = this.cast(p, g, this.rand);
    p.cool = 1 / g.rate; p.trigger = 0; p.shotAt = this.time; p.bloom = Math.min(1, p.bloom + g.heat);
    it.mag--;
    this.events.push({ e: 'shot', p: p.idx, gun: g.id, o, to: rays.map((r) => r.at), m: rays.map((r) => r.m) });
    if (g.splash) { this.bombs.push({ id: this.bombId++, x: o[0], y: o[1], z: o[2], vx: d[0] * 48, vy: d[1] * 48, vz: d[2] * 48, by: p.idx, g: it.g, life: 6 }); return; }
    const hits = new Map<Player, { dmg: number; head: boolean; at: [number, number, number] }>(), dents = new Map<number, number>();
    for (const { at, t, b, trap, car, solid } of rays) {
      const fall = 1 - 0.6 * Math.max(0, Math.min(1, (t - g.near) / (g.far - g.near)));
      if (b) {
        const h = hits.get(b.p) ?? { dmg: 0, head: false, at };
        h.dmg += g.dmg * mult * fall * (b.head ? g.head : 1);
        h.head ||= b.head;
        hits.set(b.p, h);
      } else if (trap) this.hurtGadget(trap.g, g.dmg * mult);
      else if (car) this.hurtRide(car.r, g.dmg * mult * fall, p.idx);
      else if (solid) dents.set(solid.id, (dents.get(solid.id) ?? 0) + g.build / g.pellets);
    }
    for (const [id, dmg] of dents) this.hurtSolid(id, dmg);
    for (const [q, h] of hits) this.damage(q, h.dmg, p.idx, g.id, h.at, h.head);
  }
  /** For a page whose match runs elsewhere: would this input fire now? Then show the shot at once; the server's word on it comes later. `out`: rounds shown but not yet confirmed. */
  foresee(p: Player, i: Input, out: number, dt: number): boolean {
    const down = i.bits & ~p.prev, rest = this.time - p.shotAt;
    if (p.down || p.helps >= 0) return false;
    p.cool = Math.max(0, p.cool - dt);
    p.bloom = Math.max(0, p.bloom - dt * (rest < 0.12 ? 0 : rest < 0.3 ? 1.2 : 5));
    p.trigger = down & BIT.fire ? 0.2 : Math.max(0, p.trigger - dt);
    if (i.slot !== p.slot) p.cool = Math.max(p.cool, 0.28);
    const it = i.slot ? p.items[i.slot - 1] : null;
    if (it?.k !== 'gun' || i.piece || p.reload > 0 || p.cool || it.mag - out <= 0 || !(p.mode === 'ground' || (p.mode === 'ride' && p.seat))) return false;
    const g = GUNS[it.id]!;
    if (!(g.auto ? i.bits & BIT.fire : p.trigger > 0)) return false;
    p.input = i; p.yaw = i.yaw; p.pitch = i.pitch;
    const { o, rays } = this.cast(p, g, Math.random);
    p.cool = 1 / g.rate; p.trigger = 0; p.shotAt = this.time; p.bloom = Math.min(1, p.bloom + g.heat);
    this.events.push({ e: 'shot', p: p.idx, gun: g.id, o, to: rays.map((r) => r.at), m: rays.map((r) => r.m), guess: true });
    return true;
  }
  private swing(p: Player): void {
    p.cool = 1 / TOOL.rate;
    const o = pivot(p, p.yaw), d = look(p.yaw, p.pitch);
    const wall = this.world.ray(...o, ...d, TOOL.range + 0.6, false);
    const b = this.bodyRay(p, o, d, wall.t);
    if (b) {
      const at: [number, number, number] = [o[0] + d[0] * b.t, o[1] + d[1] * b.t, o[2] + d[2] * b.t];
      this.events.push({ e: 'swing', p: p.idx, hit: 1, at });
      this.damage(b.p, TOOL.dmg, p.idx, 'tool', at);
      return;
    }
    const trap = gadgetRay(this.world, o, d, wall.t), car = trap ? null : this.carRay(p, o, d, wall.t), t = trap?.t ?? car?.t ?? 0;
    if (trap || car) {
      // Hammering on a vehicle or a contraption shakes a little copper out of it.
      const gain = Math.min(MAT_CAP - p.mats[2], car ? 6 : 0);
      p.mats[2] += gain; p.streak = 0;
      this.events.push({ e: 'swing', p: p.idx, hit: 2, at: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], mat: 2, gain, streak: 0, seam: null });
      if (trap) this.hurtGadget(trap.g, TOOL.structure); else this.hurtRide(car!.r, TOOL.structure * 0.6, p.idx);
    } else if (wall.solid) {
      const s = wall.solid, at: [number, number, number] = [o[0] + d[0] * wall.t, o[1] + d[1] * wall.t, o[2] + d[2] * wall.t], m = p.seam;
      let clean = false;
      if (m && m.id === s.id && m.until > this.time) {
        // How near the line of the swing passes to the seam.
        const t = (m.x - o[0]) * d[0] + (m.y - o[1]) * d[1] + (m.z - o[2]) * d[2];
        clean = Math.hypot(o[0] + d[0] * t - m.x, o[1] + d[1] * t - m.y, o[2] + d[2] * t - m.z) < SEAM.r;
      }
      p.streak = clean ? p.streak + 1 : 0;
      const each = s.kind === 'tree' ? SALVAGE.tree : s.kind === 'prop' ? SALVAGE.prop : SALVAGE.other;
      // What players built gives nothing back.
      const gain = (s as Piece).slot ? 0 : Math.min(MAT_CAP - p.mats[s.mat], clean ? each * SEAM.mult + Math.min(SEAM.streak, p.streak) : each);
      p.mats[s.mat] += gain;
      const ev: Ev = { e: 'swing', p: p.idx, hit: 2, at, mat: s.mat, id: s.id, gain, streak: p.streak, seam: null };
      this.events.push(ev);
      this.hurtSolid(s.id, TOOL.structure * (clean ? SEAM.mult : 1));
      ev.seam = p.seam = this.world.solids.has(s.id) ? this.nextSeam(p, wall.part ?? s, at) : null;
    } else { p.streak = 0; this.events.push({ e: 'swing', p: p.idx, hit: 0 }); }
  }
  /** Somewhere else on the same face, within reach of where they stand. */
  private nextSeam(p: Player, s: Solid, at: [number, number, number]): Seam {
    const until = this.time + SEAM.life, far = (lo: number, hi: number, v: number, a: number, b: number) => {
      if (hi - lo < 0.1) return (lo + hi) / 2;
      const step = a + this.rand() * (b - a), up = v + step <= hi, down = v - step >= lo;
      return up && (!down || this.rand() < 0.5) ? v + step : down ? v - step : v - lo > hi - v ? lo : hi;
    };
    const y = far(Math.max(s.y0 + 0.2, p.y + 0.35), Math.min(s.y1 - 0.12, p.y + 2.15), at[1], 0.3, 0.8);
    if (s.kind === 'tree') {
      // Round the trunk, on the side facing them.
      const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, w = (s.x1 - s.x0) / 2, a = Math.atan2(p.x - cx, p.z - cz) + (this.rand() - 0.5) * 0.7, nx = Math.sin(a), nz = Math.cos(a);
      return { id: s.id, x: cx + nx * w, y, z: cz + nz * w, nx, ny: 0, nz, until };
    }
    const gaps = [at[0] - s.x0, s.x1 - at[0], at[2] - s.z0, s.z1 - at[2], s.y1 - at[1], at[1] - s.y0], face = s.rise ? 4 : gaps.indexOf(Math.min(...gaps));
    if (face >= 4) {
      const x = far(s.x0 + 0.15, s.x1 - 0.15, at[0], 0.25, 0.7), z = far(s.z0 + 0.15, s.z1 - 0.15, at[2], 0.25, 0.7), up = face === 4 ? 1 : -1;
      return { id: s.id, x, y: s.rise ? rampY(s, x, z) : up > 0 ? s.y1 : s.y0, z, nx: 0, ny: up, nz: 0, until };
    }
    const alongZ = face < 2, u = alongZ ? far(s.z0 + 0.15, s.z1 - 0.15, at[2], 0.3, 0.8) : far(s.x0 + 0.15, s.x1 - 0.15, at[0], 0.3, 0.8);
    return alongZ ? { id: s.id, x: face ? s.x1 : s.x0, y, z: u, nx: face ? 1 : -1, ny: 0, nz: 0, until } : { id: s.id, x: u, y, z: face === 3 ? s.z1 : s.z0, nx: 0, ny: 0, nz: face === 3 ? 1 : -1, until };
  }
  private explode(b: Bomb): void {
    const g = GUNS.kettle!, r = g.splash!;
    const at: [number, number, number] = [b.x, b.y, b.z];
    this.events.push({ e: 'boom', at, r });
    for (const q of this.players) {
      if (q.mode === 'out' || q.mode === 'ferry') continue;
      const d = Math.hypot(q.x - b.x, q.y + 0.9 - b.y, q.z - b.z);
      if (d < r && this.world.clear(b.x, b.y + 0.2, b.z, q.x, q.y + 1, q.z)) this.damage(q, g.dmg * GRADES[b.g]!.dmg * (1 - 0.6 * (d / r)), b.by, g.id, [q.x, q.y + 1, q.z]);
    }
    const near: number[] = [];
    for (const s of this.world.solids.values()) {
      if (s.x0 > b.x + 2.5 || s.x1 < b.x - 2.5 || s.z0 > b.z + 2.5 || s.z1 < b.z - 2.5 || s.y0 > b.y + 2.5 || s.y1 < b.y - 2.5) continue;
      near.push(s.id);
    }
    for (const id of near) if (this.world.solids.has(id)) this.hurtSolid(id, g.build);
    for (const q of this.world.rides) { const d = Math.hypot(q.x - b.x, q.z - b.z); if (d < r + 1.5 && Math.abs(q.y - b.y) < r) this.hurtRide(q, g.dmg * GRADES[b.g]!.dmg * 1.6 * (1 - 0.5 * Math.min(1, d / (r + 1.5))), b.by); }
    for (const q of [...this.world.gadgets.values()]) if (q.owner >= 0 && Math.hypot(q.x - b.x, q.y - b.y, q.z - b.z) < r * 0.8) this.hurtGadget(q, 150);
  }

  private act(p: Player, dt: number): void {
    const i = p.input, bits = i.bits, down = bits & ~p.prev;
    p.cool = Math.max(0, p.cool - dt);
    p.buildCool = Math.max(0, p.buildCool - dt);
    // Holds for a moment after each shot, then settles; fast once you let go.
    const rest = this.time - p.shotAt;
    p.bloom = Math.max(0, p.bloom - dt * (rest < 0.12 ? 0 : rest < 0.3 ? 1.2 : 5));
    p.trigger = down & BIT.fire ? 0.2 : Math.max(0, p.trigger - dt);
    if (i.slot !== p.slot) { p.slot = i.slot; p.reload = p.using = 0; p.cool = Math.max(p.cool, 0.28); }
    for (const d of this.drops.values()) {
      if (d.loot.k === 'gun' || d.loot.k === 'cure' || Math.abs(d.x - p.x) > 1.6 || Math.abs(d.z - p.z) > 1.6 || Math.abs(d.y - p.y) > 1.6) continue;
      if (d.by === p.idx) continue;
      // Take what there is room for and leave the rest lying.
      const n = Math.min(d.loot.n, d.loot.k === 'ammo' ? AMMO[d.loot.id].cap - p.ammo[d.loot.id] : d.loot.k === 'kit' ? KIT_CAP - p.kit[d.loot.id] : MAT_CAP - p.mats[d.loot.id]);
      if (n <= 0) continue;
      if (d.loot.k === 'ammo') p.ammo[d.loot.id] += n;
      else if (d.loot.k === 'kit') p.kit[d.loot.id] += n;
      else p.mats[d.loot.id] += n;
      d.loot.n -= n;
      if (d.loot.n <= 0) this.take(d, p);
    }
    if (p.emote && (i.mx || i.mz || i.piece || bits & (BIT.fire | BIT.jump | BIT.crouch))) { p.emote = 0; this.events.push({ e: 'emote', p: p.idx, n: 0 }); }
    if (p.helps >= 0) {
      // Kneeling by a mate: moving off, or reaching for anything, lets go of them.
      const q = this.players[p.helps]!, busy = q.aid > 0.5 && !!(i.mx || i.mz || i.piece || bits & (BIT.fire | BIT.jump));
      if (busy || down & BIT.use || !q.down || Math.hypot(q.x - p.x, q.z - p.z) > WIND.reach + 0.7 || Math.abs(q.y - p.y) > 2) this.letGo(p);
      else p.reload = p.using = 0;
      return;
    }
    if (down & BIT.use) { this.use(p); if (p.mode !== 'ground' || p.helps >= 0) return; }
    const it = p.slot ? p.items[p.slot - 1] ?? null : null;
    if (down & BIT.drop && it) {
      this.putDown(p.x + i.mx, p.y, p.z, it);
      p.items[p.slot - 1] = null;
      return;
    }
    if (i.piece === 5) {
      p.reload = p.using = 0;
      if (down & BIT.fire && p.kit[i.mat] > 0) {
        const at = gadgetSpot(this.world, i.mat, pivot(p, p.yaw), look(p.yaw, p.pitch), p.y, p.yaw);
        if (at) {
          const g: Gadget = { ...at, id: this.ids++, owner: p.idx, hp: GADGETS[i.mat]!.hp, ready: this.time + GADGET.arm, snap: 0, left: i.mat === 3 ? GADGET.burn : GADGET.uses };
          p.kit[i.mat]--;
          this.world.set(g);
          this.events.push({ e: 'set', g: { ...g } });
        }
      }
      return;
    }
    if (i.piece) {
      const mat = Math.min(2, i.mat) as MatId;
      p.reload = p.using = 0;
      if (bits & BIT.fire && !p.buildCool && p.mats[mat] >= PIECE_COST) {
        const plan = this.world.plan(PIECES[i.piece - 1]!, p.x, p.y, p.z, p.yaw, p.pitch);
        if (plan) {
          p.mats[mat] -= PIECE_COST;
          p.buildCool = 0.12;
          const piece = this.world.place(plan, p.idx, mat);
          this.events.push({ e: 'build', piece });
          for (const q of this.players) if (q.mode === 'ground') carry(this.world, q, piece);
        }
      }
      return;
    }
    if (!p.slot) {
      if (bits & BIT.fire && !p.cool) this.swing(p);
      return;
    }
    this.work(p, it, dt);
  }
  /** Use whatever is in hand: on foot, or from the back seat. */
  private work(p: Player, it: Item | null, dt: number): void {
    const bits = p.input.bits, down = bits & ~p.prev;
    if (!it) return;
    if (it.k === 'cure') {
      const c = CURES[it.id]!;
      const can = (c.hp && p.hp < c.cap) || (c.shield && p.shield < c.cap);
      if (!(bits & BIT.fire) || !can) { p.using = 0; return; }
      p.using += dt;
      if (p.using < c.time) return;
      p.using = 0;
      if (c.hp) p.hp = Math.min(c.cap, p.hp + c.hp);
      if (c.shield) p.shield = Math.min(c.cap, MAX_SHIELD, p.shield + c.shield);
      this.events.push({ e: 'cured', p: p.idx, id: c.id });
      if (--it.n <= 0) p.items[p.slot - 1] = null;
      return;
    }
    const g = GUNS[it.id]!;
    if (p.reload > 0) {
      p.reload -= dt;
      if (p.reload <= 0) {
        const n = Math.min(g.mag - it.mag, p.ammo[g.ammo]);
        it.mag += n;
        p.ammo[g.ammo] -= n;
        p.reload = 0;
      }
      return;
    }
    if (it.mag < g.mag && p.ammo[g.ammo] > 0 && (down & BIT.reload || (!it.mag && (!p.cool || this.time - p.shotAt > 0.2)))) { p.reload = g.reload; return; }
    if (it.mag > 0 && !p.cool && (g.auto ? bits & BIT.fire : p.trigger > 0)) this.fire(p, it);
  }

  /** The train gives way to nobody: it smashes what is built across the line and shoves people off it. */
  private cars: Car[] = [];
  private railway(): void {
    for (const c of trainCars(this.time, this.cars)) {
      const s = Math.sin(c.yaw), k = Math.cos(c.yaw), hx = Math.abs(s) * c.half + Math.abs(k) * 1.2, hz = Math.abs(k) * c.half + Math.abs(s) * 1.2;
      if (c.k === 'engine' || c === this.cars[this.cars.length - 1]) for (const p of this.world.pieces.values()) if (p.x1 > c.x - hx && p.x0 < c.x + hx && p.z1 > c.z - hz && p.z0 < c.z + hz && p.y1 > c.y && p.y0 < c.y + 3) { this.hurtSolid(p.id, 1e5); break; }
      for (const r of this.world.rides) if (r.hp > 0 && Math.abs(r.x - c.x) < hx + 1.2 && Math.abs(r.z - c.z) < hz + 1.2 && Math.abs(r.y - c.y) < 2.5 && touches(r, c.x + s * Math.max(-c.half, Math.min(c.half, (r.x - c.x) * s + (r.z - c.z) * k)), c.z + k * Math.max(-c.half, Math.min(c.half, (r.x - c.x) * s + (r.z - c.z) * k)), 1.1)) this.hurtRide(r, 1e5);
      for (const p of this.players) {
        if (p.mode !== 'ground' || Math.abs(p.x - c.x) > hx + 1 || Math.abs(p.z - c.z) > hz + 1 || p.y > c.y + 3.2 || p.y < c.y - 2) continue;
        const dx = p.x - c.x, dz = p.z - c.z, along = dx * s + dz * k, side = dx * k - dz * s, way = side < 0 ? -1 : 1;
        if (Math.abs(along) > c.half + 0.3 || Math.abs(side) > 1.55) continue;
        const nx = c.x + s * along + k * way * 1.6, nz = c.z + k * along - s * way * 1.6;
        if (!this.world.blocker(nx, nz, p.y)) { p.x = nx; p.z = nz; }
        p.vx = k * way * 7; p.vz = -s * way * 7; p.vy = Math.max(p.vy, 3.4); p.onFloor = false;
      }
    }
  }
  /** Everything on wheels: driven, coasting or shunted, with whoever is aboard, and whoever is in the way. */
  private traffic(dt: number): void {
    const { rides } = this.world;
    for (const r of rides) {
      const d = r.seats[0]! >= 0 ? this.players[r.seats[0]!]! : null, sp = Math.hypot(r.vx, r.vz);
      if (!d && sp < 0.05 && r.floor && (this.tick + r.id) % 15) { r.vx = r.vz = 0; continue; }
      const i = d?.input, k = stepRide(this.world, r, i ? { mx: i.mx, mz: i.mz, brake: !!(i.bits & BIT.jump), boost: !!(i.bits & BIT.sprint) } : PARKED, dt), q = RIDES[r.kind]!, by = d ? d.idx : -1;
      for (const s of k.smash) { this.hurtSolid(s.id, 1e6); this.hurtRide(r, (s.kind === 'tree' ? 16 : 5) / q.heft, by); }
      if (k.smash.length || (k.hard && k.speed > 5)) this.events.push({ e: 'ram', id: r.id, at: [r.x - Math.sin(r.yaw) * q.hl, r.y + 0.7, r.z - Math.cos(r.yaw) * q.hl], v: Math.max(k.speed, k.smash.length ? 6 : 0) });
      if (k.hard && k.speed > 6 && this.time - r.knock > 0.3) {
        r.knock = this.time;
        this.hurtSolid(k.hard.id, k.speed * 13 * q.heft);
        this.hurtRide(r, ((k.speed - 5) * 4.5) / q.heft, by);
      }
      const v = Math.hypot(r.vx, r.vz);
      if (v > 4.5) for (const p of this.players) {
        if (p.mode !== 'ground' || p.bumped > this.time || Math.abs(p.x - r.x) > 5 || Math.abs(p.z - r.z) > 5 || p.y > r.y + 1.2 || p.y + 1.7 < r.y || !touches(r, p.x, p.z, 0.45)) continue;
        p.bumped = this.time + 0.8;
        const side = (p.x - r.x) * r.vz - (p.z - r.z) * r.vx > 0 ? 1 : -1;
        p.vx = r.vx * 0.9 + (r.vz / v) * side * 5; p.vz = r.vz * 0.9 - (r.vx / v) * side * 5; p.vy = 5.5; p.onFloor = false;
        this.damage(p, Math.min(80, (v - 4) * 3.4 * Math.sqrt(q.heft)), by, 'wheels', [p.x, p.y + 1, p.z]);
        r.vx *= 0.93; r.vz *= 0.93;
      }
      for (const o of rides) {
        const dx = o.x - r.x, dz = o.z - r.z, gap = q.hw + RIDES[o.kind]!.hw + 0.55, l = Math.hypot(dx, dz);
        if (o === r || l > 7 || l < 1e-3 || Math.abs(o.y - r.y) > 1.6) continue;
        // Two capsules, near enough: whichever pair of its three circles is closest.
        for (const a of [-0.62, 0, 0.62]) for (const b of [-0.62, 0, 0.62]) {
          const ax = r.x - Math.sin(r.yaw) * q.hl * a, az = r.z - Math.cos(r.yaw) * q.hl * a, bx = o.x - Math.sin(o.yaw) * RIDES[o.kind]!.hl * b, bz = o.z - Math.cos(o.yaw) * RIDES[o.kind]!.hl * b, ex = bx - ax, ez = bz - az, e = Math.hypot(ex, ez) || 1;
          if (e >= gap - 0.35) continue;
          const nx = ex / e, nz = ez / e, push = (gap - 0.35 - e) / 2, into = (r.vx - o.vx) * nx + (r.vz - o.vz) * nz, share = RIDES[o.kind]!.heft / (q.heft + RIDES[o.kind]!.heft);
          r.x -= nx * push; r.z -= nz * push; o.x += nx * push; o.z += nz * push; o.moved = true;
          if (into > 0) { r.vx -= nx * into * share * 1.2; r.vz -= nz * into * share * 1.2; o.vx += nx * into * (1 - share) * 1.2; o.vz += nz * into * (1 - share) * 1.2; if (into > 7 && this.time - r.knock > 0.3) { r.knock = this.time; this.events.push({ e: 'ram', id: r.id, at: [(ax + bx) / 2, r.y + 0.7, (az + bz) / 2], v: into }); this.hurtRide(r, (into - 5) * 4, by); this.hurtRide(o, (into - 5) * 6, by); } }
        }
      }
    }
    for (const r of rides) r.seats.forEach((k, seat) => { if (k < 0) return; const p = this.players[k]!; [p.x, p.y, p.z] = seatAt(r, seat); p.vx = r.vx; p.vy = r.vy; p.vz = r.vz; this.log(p); });
  }
  /** Brambles listen for feet, braziers warm whoever is on their side. */
  private contraptions(dt: number): void {
    for (const g of [...this.world.gadgets.values()]) {
      if (g.owner < 0 || g.kind === 1 || g.kind === 2) continue;
      const team = this.players[g.owner]!.team;
      if (g.kind === 3) {
        g.left -= dt;
        if (g.left <= 0) { this.scrap(g); continue; }
        if (this.tick % 15 === g.id % 15) for (const p of this.players) if (p.team === team && p.mode === 'ground' && !p.down && p.hp < MAX_HP && Math.hypot(p.x - g.x, p.z - g.z) < GADGET.warmth && Math.abs(p.y - g.y) < 2.5) p.hp = Math.min(MAX_HP, p.hp + GADGET.heal / 2);
        continue;
      }
      const caught = (p: Player) => p.team !== team && p.mode === 'ground' && within(g, p.x, p.y, p.z);
      if (g.snap) {
        if (this.time < g.snap) continue;
        g.snap = 0; g.ready = this.time + GADGET.rewind; g.left--;
        this.events.push({ e: 'spring', id: g.id, k: 1, p: g.owner });
        for (const p of this.players) if (caught(p)) this.damage(p, GADGET.dmg, g.owner, 'bramble', [p.x, p.y + 0.8, p.z]);
        if (g.left <= 0) this.scrap(g);
      } else if (this.time >= g.ready) { const p = this.players.find(caught); if (p) { g.snap = this.time + GADGET.warn; this.events.push({ e: 'spring', id: g.id, k: 0, p: p.idx }); } }
    }
  }
  /** Just got down beside a mate: whatever key was still held does not count yet. */
  kneels(p: Player): boolean { return p.helps >= 0 && this.players[p.helps]!.aid <= 0.5; }
  step(dt = TICK): void {
    this.time += dt;
    this.railway();
    this.tick++;
    this.paths.tick();
    const f = this.ferryAt();
    for (const p of this.players) {
      if (p.mode === 'out') continue;
      if (p.bot) thinkBot(this, p, p.bot, dt);
      const i = p.input;
      p.yaw = i.yaw;
      p.pitch = Math.max(-1.45, Math.min(1.45, i.pitch));
      if (p.mode === 'ferry') {
        p.x = f.x; p.z = f.z; p.y = FERRY.height;
        const wants = i.bits & BIT.jump && !(p.prev & BIT.jump) && f.k > 0.06;
        if (wants || f.k >= 0.97) { p.mode = 'dive'; p.vx = this.ferry.dx * 26; p.vz = this.ferry.dz * 26; p.vy = -8; }
      } else if (p.mode === 'ride') {
        const down = i.bits & ~p.prev;
        p.cool = Math.max(0, p.cool - dt);
        p.trigger = down & BIT.fire ? 0.2 : Math.max(0, p.trigger - dt);
        p.bloom = Math.max(0, p.bloom - dt * (this.time - p.shotAt < 0.12 ? 0 : 3));
        if (down & BIT.use) this.leave(p);
        else if (p.seat) {
          if (i.slot !== p.slot) { p.slot = i.slot; p.reload = p.using = 0; p.cool = Math.max(p.cool, 0.28); }
          this.work(p, p.slot ? p.items[p.slot - 1] ?? null : null, dt);
        } else { p.reload = p.using = 0; if (down & BIT.fire) this.order(p, { o: 'honk' }); }
      } else {
        const fall = stepBody(this.world, p, this.kneels(p) ? { ...i, mx: 0, mz: 0 } : i, p.prev, p.using > 0, dt);
        if (p.helps >= 0 && p.onFloor) p.crouch = true;
        if (p.flung >= 0) this.events.push({ e: 'spring', id: p.flung, k: 2, p: p.idx });
        if (fall && !p.down) this.damage(p, fall, -1, 'fall', [p.x, p.y, p.z], false, true);
        if (p.mode === 'ground') { if (p.down) this.fade(p, dt); else this.act(p, dt); }
      }
      p.prev = i.bits;
      this.log(p);
    }
    this.traffic(dt);
    this.contraptions(dt);
    for (let k = this.bombs.length - 1; k >= 0; k--) {
      const b = this.bombs[k]!;
      b.life -= dt;
      b.vy -= 5 * dt;
      const sp = Math.hypot(b.vx, b.vy, b.vz), d: [number, number, number] = [b.vx / sp, b.vy / sp, b.vz / sp];
      const wall = this.world.ray(b.x, b.y, b.z, ...d, sp * dt), car = this.carRay(this.players[b.by]!, [b.x, b.y, b.z], d, wall.t), reach = car?.t ?? wall.t;
      const body = this.bodyRay(this.players[b.by]!, [b.x, b.y, b.z], d, reach);
      const t = body ? body.t : reach;
      b.x += d[0] * t; b.y += d[1] * t; b.z += d[2] * t;
      if (body || t < sp * dt - 1e-4 || b.life <= 0) { this.bombs.splice(k, 1); this.explode(b); }
    }
    if (this.tick % 10 === 0) for (const d of this.drops.values()) if (d.by !== undefined) { const p = this.players[d.by]!; if (p.mode === 'out' || Math.hypot(d.x - p.x, d.z - p.z) > 2.6) delete d.by; }
    this.world.grow(dt);
    this.stepSquall(dt);
  }
  private stepSquall(dt: number): void {
    const q = this.squall;
    if (q.stage < SQUALL.length) {
      const st = SQUALL[q.stage]!;
      q.left -= dt;
      if (q.closing) {
        const k = 1 - Math.max(0, q.left) / st.close;
        q.x = q.fx + (q.tx - q.fx) * k;
        q.z = q.fz + (q.tz - q.fz) * k;
        q.r = q.fr + (q.tr - q.fr) * k;
      }
      if (q.left <= 0) {
        if (!q.closing) { q.closing = true; q.left = st.close; q.fx = q.x; q.fz = q.z; q.fr = q.r; }
        else {
          q.closing = false;
          q.stage++;
          if (q.stage < SQUALL.length) { q.left = SQUALL[q.stage]!.wait; this.nextEye(); }
        }
        this.events.push({ e: 'squall', stage: q.stage, closing: q.closing });
      }
    }
    if (this.tick % 30) return;
    const dps = SQUALL[Math.min(q.stage, SQUALL.length - 1)]!.dps;
    for (const p of this.players) if ((p.mode === 'ground' || p.mode === 'ride') && Math.hypot(p.x - q.x, p.z - q.z) > q.r) this.damage(p, dps, -1, 'squall', [p.x, p.y, p.z], false, true);
  }
}

export function newBrain(rand: () => number): Brain {
  return { skill: 0.15 + rand() * rand() * 0.85, jumpAt: 0.08 + rand() * 0.84, gx: 0, gz: 0, kind: 'none', loot: -1, think: rand() * 0.4, foe: -1, saw: 0, ex: 0, ey: 0, px: 0, pz: 0, check: 1, map: rand(), path: [], gy: NaN, stuck: 0, dodge: 0, side: 1, skip: new Set(), until: 0, smash: 0, raised: 0, mark: -1, hold: 0, car: -1, mate: -1, held: 0, walk: 0, rig: 0, party: 0, score: 0 };
}
