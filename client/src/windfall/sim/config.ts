/** Windfall: an original 100-player battle royale. Rules and numbers; no rendering here (the server imports this). */
export const LOBBY = 100;
export const TICK = 1 / 30;
export const MAX_HP = 100;
export const MAX_SHIELD = 100;

/** Salvage grades, lowest to highest. */
export const GRADES = [
  { id: 'scrap', name: 'Scrap', color: '#8d8478', dmg: 1 },
  { id: 'sound', name: 'Sound', color: '#2fa39a', dmg: 1.06 },
  { id: 'fine', name: 'Fine', color: '#e0793a', dmg: 1.12 },
  { id: 'prized', name: 'Prized', color: '#d6406f', dmg: 1.18 },
  { id: 'heirloom', name: 'Heirloom', color: '#f2e27a', dmg: 1.25 },
] as const;

export type AmmoKind = 'light' | 'heavy' | 'shell' | 'long' | 'bomb';
export interface GunDef {
  id: string;
  name: string;
  sfx: string;
  ammo: AmmoKind;
  dmg: number;
  head: number;
  /** Shots per second. */
  rate: number;
  mag: number;
  reload: number;
  pellets: number;
  /** Half-angle of the cone in radians, [settled, after a long burst]: from the hip, and aiming. */
  hip: readonly [number, number];
  aim: readonly [number, number];
  /** How much of the way to the wide cone each shot goes. */
  heat: number;
  /** What the shot does to your view, in radians: up, and to the side. */
  kick: readonly [number, number];
  /** Full damage up to `near` metres, then falling to 40% at `far`. */
  near: number;
  far: number;
  auto: boolean;
  /** Damage to structures per shot. */
  build: number;
  zoom: number;
  splash?: number;
  /** Relative chance of being found. */
  weight: number;
}
const gun = (g: GunDef): GunDef => g;
export const GUNS: Record<string, GunDef> = Object.fromEntries(
  [
    gun({ id: 'drover', name: 'Drover Rifle', sfx: 'ar15', ammo: 'heavy', dmg: 29, head: 1.6, rate: 5.6, mag: 30, reload: 2.2, pellets: 1, hip: [0.016, 0.034], aim: [0, 0.011], heat: 0.16, kick: [0.0088, 0.0034], near: 55, far: 160, auto: true, build: 29, zoom: 1.5, weight: 26 }),
    gun({ id: 'magpie', name: 'Magpie SMG', sfx: 'ppsh', ammo: 'light', dmg: 17, head: 1.6, rate: 11, mag: 32, reload: 1.9, pellets: 1, hip: [0.02, 0.042], aim: [0.003, 0.02], heat: 0.08, kick: [0.0054, 0.0042], near: 22, far: 70, auto: true, build: 17, zoom: 1.3, weight: 22 }),
    gun({ id: 'gatepost', name: 'Gatepost Shotgun', sfx: 'nova', ammo: 'shell', dmg: 10.5, head: 1.5, rate: 0.95, mag: 5, reload: 3.8, pellets: 9, hip: [0.056, 0.056], aim: [0.044, 0.044], heat: 0, kick: [0.042, 0.008], near: 8, far: 32, auto: false, build: 45, zoom: 1.15, weight: 22 }),
    gun({ id: 'latch', name: 'Latch Pistol', sfx: 'ppq', ammo: 'light', dmg: 23, head: 1.8, rate: 5.5, mag: 14, reload: 1.4, pellets: 1, hip: [0.012, 0.03], aim: [0, 0.013], heat: 0.24, kick: [0.013, 0.003], near: 28, far: 85, auto: false, build: 20, zoom: 1.35, weight: 18 }),
    gun({ id: 'heron', name: 'Heron Long Rifle', sfx: 'mosin', ammo: 'long', dmg: 98, head: 2.2, rate: 0.6, mag: 1, reload: 2.6, pellets: 1, hip: [0.05, 0.05], aim: [0, 0], heat: 0, kick: [0.05, 0.008], near: 300, far: 600, auto: false, build: 95, zoom: 4.6, weight: 7 }),
    gun({ id: 'kettle', name: 'Kettle Launcher', sfx: 'model12', ammo: 'bomb', dmg: 88, head: 1, rate: 0.75, mag: 1, reload: 3, pellets: 1, hip: [0.012, 0.012], aim: [0, 0], heat: 0, kick: [0.036, 0.006], near: 400, far: 500, auto: false, build: 300, zoom: 1.4, splash: 4.5, weight: 4 }),
  ].map((g) => [g.id, g]),
);
export const AMMO: Record<AmmoKind, { name: string; pickup: number; cap: number }> = {
  light: { name: 'Light', pickup: 36, cap: 360 },
  heavy: { name: 'Heavy', pickup: 30, cap: 300 },
  shell: { name: 'Shells', pickup: 8, cap: 60 },
  long: { name: 'Long', pickup: 6, cap: 36 },
  bomb: { name: 'Charges', pickup: 2, cap: 12 },
};

export interface CureDef { id: string; name: string; hp: number; shield: number; /** Highest value it can bring you to. */ cap: number; time: number; stack: number; weight: number }
export const CURES: Record<string, CureDef> = {
  wrap: { id: 'wrap', name: 'Linen Wrap', hp: 15, shield: 0, cap: 75, time: 3, stack: 10, weight: 30 },
  satchel: { id: 'satchel', name: 'Medic Satchel', hp: 100, shield: 0, cap: 100, time: 8, stack: 3, weight: 10 },
  tonic: { id: 'tonic', name: 'Amber Tonic', hp: 0, shield: 25, cap: 50, time: 2, stack: 6, weight: 28 },
  flask: { id: 'flask', name: 'Storm Flask', hp: 0, shield: 50, cap: 100, time: 4.5, stack: 3, weight: 18 },
};

/** Structures: three materials, four pieces, on a 4 m grid. */
export const CELL = 4;
export const STOREY = 3.2;
export const PIECE_COST = 10;
export const MAT_CAP = 500;
export const MATS = [
  { id: 'timber', name: 'Timber', start: 80, hp: 150, grow: 3 },
  { id: 'brick', name: 'Brick', start: 90, hp: 300, grow: 9 },
  { id: 'copper', name: 'Copper', start: 100, hp: 450, grow: 16 },
] as const;
export type MatId = 0 | 1 | 2;
export type PieceKind = 'wall' | 'floor' | 'ramp' | 'cap';

/** The Squall: seconds waiting, seconds closing, radius after closing, damage per second outside. */
export const SQUALL = [
  { wait: 120, close: 90, r: 720, dps: 1 },
  { wait: 75, close: 75, r: 430, dps: 1 },
  { wait: 65, close: 60, r: 240, dps: 2 },
  { wait: 50, close: 50, r: 125, dps: 5 },
  { wait: 40, close: 40, r: 55, dps: 8 },
  { wait: 25, close: 35, r: 20, dps: 10 },
  { wait: 15, close: 30, r: 0, dps: 10 },
] as const;

/** Contraptions carried beside the pack and set down like a building piece. */
export type GadgetId = 0 | 1 | 2 | 3;
export const GADGETS = [
  { id: 'bramble', name: 'Bramble Plate', note: 'Springs on anyone but your side', hp: 120, find: 2, weight: 30 },
  { id: 'gust', name: 'Gust Pad', note: 'Throws anyone sky high, kite open', hp: 160, find: 1, weight: 18 },
  { id: 'spring', name: 'Springboard', note: 'A big bounce, and soft to land on', hp: 160, find: 2, weight: 26 },
  { id: 'brazier', name: 'Brazier', note: 'Heals your side while it burns', hp: 80, find: 1, weight: 22 },
] as const;
export const KIT_CAP = 4;
/** Squads: with a mate still standing you are winded rather than out. How long you last the first, second and later times; how long a mate needs to get you up, from how near, and the health you come back with; crawling speed; a moment's mercy right after going down. */
export const WIND = { last: [60, 40, 22], help: 5, reach: 2, back: 35, crawl: 1.45, mercy: 0.6 } as const;
/** Bramble: seconds to arm, seconds between the click and the thorns, damage, seconds to wind back, times it can do so. Speeds straight up off a pad and a springboard. Brazier: metres, health a second, seconds. */
export const GADGET = { arm: 0.7, warn: 0.24, dmg: 125, rewind: 4, uses: 3, gust: 39, bounce: 14.5, warmth: 4.5, heal: 4, burn: 24 } as const;
/** Sliding: how fast it starts, how long it lasts on the level, and the wait before another. */
export const SLIDE = { speed: 9.6, time: 0.95, rest: 0.35 } as const;

export const MOVE = { walk: 4.6, sprint: 6.9, crouch: 2.5, aim: 3.2, jump: 7.4, gravity: 19, dive: 38, kite: 6.5, kiteGlide: 17, glide: 33, radius: 0.38, height: 1.8 } as const;
export const TOOL = { range: 2.7, rate: 1.75, dmg: 20, structure: 50 } as const;
/** After the first strike on something, a weak seam shows; strike within `r` metres of it for `mult` times the damage and salvage. */
export const SEAM = { r: 0.36, mult: 2, life: 6, streak: 5 } as const;
/** What one plain strike with the hook gives. */
export const SALVAGE = { tree: 9, prop: 8, other: 6 } as const;
/** High enough to glide from its path to any shore of the island. */
export const FERRY = { height: 700, speed: 78 } as const;
/** The Squall's ring before it first moves: wider than the island. */
export const CALM = 1340;
/** People in a squad, when a match is played in squads. */
export const SQUAD = 4;
/** The kite opens by itself this far above the ground. */
export const KITE_OPEN = 70;
/** Above this it may be folded again. */
export const KITE_FOLD = 95;
/** How much of a crowd each district draws when bots choose where to land. */
export const DISTRICT_PULL: Record<string, number> = { highrow: 3.4, cinder: 1.4, ropewalk: 1.6, pennywheel: 1.5, sunder: 1.4, mudlark: 1.2, oldchoir: 0.8, osprey: 0.7, tinder: 0.7, sawyer: 0.8 };
