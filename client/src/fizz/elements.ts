/**
 * Fizzbox element table. Every element is a row of plain numbers so the simulation can read them
 * from flat typed arrays in its hot loop. Temperatures are °C, densities roughly g/cm³.
 */

export const ST = { EMPTY: 0, SOLID: 1, POWDER: 2, LIQUID: 3, GAS: 4, ENERGY: 5 } as const;

export const F = {
  CONDUCT: 1, // carries sparks
  INDESTR: 2, // ignores pressure, acid, void, explosions
  TRANSP: 4, // photons pass through
  AIRWALL: 8, // blocks air flow
  ACIDPROOF: 16,
  NOCLONE: 32, // clone / virus leave it alone
  HIDDEN: 64, // not in the menu
  GLOW: 128, // always emissive
} as const;

export type Cat = 'Powders' | 'Liquids' | 'Gases' | 'Solids' | 'Electric' | 'Explosive' | 'Nuclear' | 'Life' | 'Special';
export const CATS: Cat[] = ['Powders', 'Liquids', 'Gases', 'Solids', 'Electric', 'Explosive', 'Nuclear', 'Life', 'Special'];

const KEYS = [
  'NONE',
  // Powders
  'SAND', 'DUST', 'SALT', 'SNOW', 'GRAVEL', 'BGLASS', 'ASH', 'SEED', 'MAGNESIUM',
  // Liquids
  'WATER', 'SALTWATER', 'OIL', 'LAVA', 'ACID', 'MERCURY', 'LN2', 'ALCOHOL', 'CEMENT', 'MWAX',
  // Gases
  'STEAM', 'SMOKE', 'FIRE', 'PLASMA', 'HYDROGEN', 'OXYGEN', 'METHANE', 'NITROGEN', 'CO2',
  // Solids
  'STONE', 'METAL', 'GLASS', 'WOOD', 'ICE', 'BRICK', 'DIAMOND', 'TITANIUM', 'WAX', 'COAL', 'PLANT', 'VINE', 'SPONGE', 'INSULATOR', 'DRYICE',
  // Electric
  'WIRE', 'BATTERY', 'HEATER', 'COOLER', 'LAMP', 'SENSOR',
  // Explosive
  'GUNPOWDER', 'NITRO', 'C4', 'THERMITE', 'FIREWORK', 'FUSE',
  // Nuclear
  'URANIUM', 'PLUTONIUM', 'NEUTRON', 'PHOTON',
  // Life
  'LIFE', 'VIRUS',
  // Special
  'WALL', 'CLONE', 'VOID', 'BLACKHOLE', 'WHITEHOLE', 'VENT', 'EMBER',
] as const;
export type Key = (typeof KEYS)[number];
export const E = Object.fromEntries(KEYS.map((k, i) => [k, i])) as Record<Key, number>;
export const COUNT = KEYS.length;

interface Def {
  name: string;
  cat: Cat | null;
  desc: string;
  color: number;
  state: number;
  dens?: number;
  /** Heat conductivity 0..1. */
  cond?: number;
  temp?: number;
  /** Above this temperature → element (molten things become LAVA carrying `molten` as ctype). */
  hi?: [number, Key];
  lo?: [number, Key];
  molten?: Key;
  /** Ignition temperature. */
  ign?: number;
  /** Frames it burns once lit (0 = flashes straight to fire). */
  burn?: number;
  burnTo?: Key;
  /** Flame temperature it produces. */
  flame?: number;
  breakP?: [number, Key];
  flags?: number;
  /** How strongly moving air drags it (0..1). */
  drag?: number;
  /** Liquid flow distance per frame. */
  spread?: number;
  /** Render opacity 0..1 (liquids/gases translucent). */
  alpha?: number;
  /** Chance a spark crosses it each frame. */
  condP?: number;
  life?: [number, number];
}

const P = ST.POWDER,
  L = ST.LIQUID,
  G = ST.GAS,
  S = ST.SOLID,
  EN = ST.ENERGY;

const DEF: Record<Key, Def> = {
  NONE: { name: 'Nothing', cat: null, desc: '', color: 0, state: ST.EMPTY, flags: F.HIDDEN },
  // ── Powders ──
  SAND: { name: 'Sand', cat: 'Powders', desc: 'Piles up. Melts into glass at 1700°C.', color: 0xdcc27c, state: P, dens: 1.6, cond: 0.3, hi: [1700, 'LAVA'], molten: 'GLASS', drag: 0.25 },
  DUST: { name: 'Dust', cat: 'Powders', desc: 'Light and very flammable. Blows around.', color: 0xc9b393, state: P, dens: 0.4, cond: 0.2, ign: 220, flame: 900, drag: 0.9 },
  SALT: { name: 'Salt', cat: 'Powders', desc: 'Dissolves in water, melts ice.', color: 0xf0f0ee, state: P, dens: 1.2, cond: 0.3, hi: [801, 'LAVA'], molten: 'SALT', drag: 0.3 },
  SNOW: { name: 'Snow', cat: 'Powders', desc: 'Melts above 0°C.', color: 0xe8f3ff, state: P, dens: 0.3, cond: 0.3, temp: -5, hi: [0.5, 'WATER'], drag: 0.8 },
  GRAVEL: { name: 'Gravel', cat: 'Powders', desc: 'Crushed stone.', color: 0x8a8580, state: P, dens: 1.8, cond: 0.4, hi: [1200, 'LAVA'], molten: 'STONE', drag: 0.1 },
  BGLASS: { name: 'Shards', cat: 'Powders', desc: 'Broken glass. Melts back to glass.', color: 0x9fc6ca, state: P, dens: 1.5, cond: 0.4, hi: [1400, 'LAVA'], molten: 'GLASS', drag: 0.2, flags: F.TRANSP | F.ACIDPROOF },
  ASH: { name: 'Ash', cat: 'Powders', desc: 'What is left after burning.', color: 0x6e6a66, state: P, dens: 0.5, cond: 0.2, drag: 0.9 },
  SEED: { name: 'Seed', cat: 'Powders', desc: 'Sprouts plants when it gets wet.', color: 0x8a6232, state: P, dens: 0.9, cond: 0.2, ign: 250, drag: 0.5 },
  MAGNESIUM: { name: 'Magnesium', cat: 'Powders', desc: 'Metal powder. Burns blinding white-hot.', color: 0xb8b8c2, state: P, dens: 1.7, cond: 0.6, ign: 640, flame: 3000, burn: 40, burnTo: 'NONE', drag: 0.2 },
  // ── Liquids ──
  WATER: { name: 'Water', cat: 'Liquids', desc: 'Boils at 100°C, freezes at 0°C. Conducts a little.', color: 0x2c6cf0, state: L, dens: 1.0, cond: 0.55, hi: [100, 'STEAM'], lo: [-0.5, 'ICE'], spread: 6, alpha: 0.55, flags: F.CONDUCT | F.TRANSP, condP: 0.35 },
  SALTWATER: { name: 'Salt Water', cat: 'Liquids', desc: 'Conducts well. Boils off into steam and salt.', color: 0x3a82d8, state: L, dens: 1.03, cond: 0.55, hi: [102, 'STEAM'], lo: [-21, 'ICE'], spread: 6, alpha: 0.6, flags: F.CONDUCT | F.TRANSP, condP: 0.9 },
  OIL: { name: 'Oil', cat: 'Liquids', desc: 'Floats on water. Burns.', color: 0x4c3a1a, state: L, dens: 0.85, cond: 0.25, ign: 250, burn: 30, burnTo: 'SMOKE', flame: 950, spread: 4, alpha: 0.9 },
  LAVA: { name: 'Lava', cat: 'Liquids', desc: 'Molten rock or metal. Freezes into whatever melted.', color: 0xff6a10, state: L, dens: 2.6, cond: 0.45, temp: 1550, molten: 'STONE', spread: 2, flags: F.GLOW },
  ACID: { name: 'Acid', cat: 'Liquids', desc: 'Eats almost everything. Not glass or diamond.', color: 0x9ef01a, state: L, dens: 1.1, cond: 0.3, spread: 5, alpha: 0.75, flags: F.ACIDPROOF, life: [40, 60] },
  MERCURY: { name: 'Mercury', cat: 'Liquids', desc: 'Very heavy liquid metal. Conducts.', color: 0xb9bdc6, state: L, dens: 13.5, cond: 0.8, spread: 5, flags: F.CONDUCT },
  LN2: { name: 'Liquid N₂', cat: 'Liquids', desc: 'Freezing cold (-200°C). Boils into nitrogen.', color: 0xa8d8ff, state: L, dens: 0.81, cond: 0.6, temp: -200, hi: [-196, 'NITROGEN'], spread: 7, alpha: 0.5, flags: F.TRANSP },
  ALCOHOL: { name: 'Alcohol', cat: 'Liquids', desc: 'Light, runny and flammable.', color: 0xd8d0f0, state: L, dens: 0.79, cond: 0.3, ign: 300, flame: 850, spread: 8, alpha: 0.4, flags: F.TRANSP },
  CEMENT: { name: 'Cement', cat: 'Liquids', desc: 'Thick slurry that sets into stone.', color: 0x9a968f, state: L, dens: 2.0, cond: 0.3, spread: 1, life: [500, 800] },
  MWAX: { name: 'Molten Wax', cat: 'Liquids', desc: 'Sets back into wax below 57°C.', color: 0xf3e2a8, state: L, dens: 0.9, cond: 0.3, temp: 70, lo: [57, 'WAX'], ign: 300, burn: 60, burnTo: 'SMOKE', spread: 3 },
  // ── Gases ──
  STEAM: { name: 'Steam', cat: 'Gases', desc: 'Condenses back into water when it cools.', color: 0xb8c6d4, state: G, dens: 0.0006, cond: 0.4, temp: 110, lo: [99, 'WATER'], drag: 1, alpha: 0.35 },
  SMOKE: { name: 'Smoke', cat: 'Gases', desc: 'Drifts up and fades.', color: 0x5a5a5a, state: G, dens: 0.0011, cond: 0.2, temp: 120, drag: 1, alpha: 0.4, life: [90, 240] },
  FIRE: { name: 'Fire', cat: 'Gases', desc: 'Hot. Ignites anything flammable.', color: 0xff7a1a, state: G, dens: 0.0005, cond: 0.9, temp: 850, drag: 1, alpha: 0.85, flags: F.GLOW, life: [30, 70] },
  PLASMA: { name: 'Plasma', cat: 'Gases', desc: '9000°C ionised gas. Melts nearly anything.', color: 0xd890ff, state: G, dens: 0.0002, cond: 0.9, temp: 9000, drag: 1, alpha: 0.9, flags: F.GLOW, life: [25, 55] },
  HYDROGEN: { name: 'Hydrogen', cat: 'Gases', desc: 'Lightest gas. Explodes when lit.', color: 0x7fdfff, state: G, dens: 0.00009, cond: 0.4, ign: 500, flame: 1500, drag: 1, alpha: 0.25 },
  OXYGEN: { name: 'Oxygen', cat: 'Gases', desc: 'Feeds fire: burns hot and fast.', color: 0xa8d8ff, state: G, dens: 0.0014, cond: 0.3, ign: 450, flame: 1600, drag: 1, alpha: 0.2 },
  METHANE: { name: 'Methane', cat: 'Gases', desc: 'Flammable gas. Ignites with a whoomph.', color: 0xc8e8a0, state: G, dens: 0.0007, cond: 0.3, ign: 540, flame: 1300, drag: 1, alpha: 0.25 },
  NITROGEN: { name: 'Nitrogen', cat: 'Gases', desc: 'Inert. Liquefies below -196°C.', color: 0x9a9aff, state: G, dens: 0.00125, cond: 0.3, lo: [-197, 'LN2'], drag: 1, alpha: 0.2 },
  CO2: { name: 'CO₂', cat: 'Gases', desc: 'Heavy gas. Smothers fire. Freezes into dry ice.', color: 0x8c8c8c, state: G, dens: 0.002, cond: 0.3, lo: [-79, 'DRYICE'], drag: 1, alpha: 0.25 },
  // ── Solids ──
  STONE: { name: 'Stone', cat: 'Solids', desc: 'Melts into lava at 1200°C.', color: 0x7f7f80, state: S, dens: 2.6, cond: 0.4, hi: [1200, 'LAVA'], breakP: [26, 'GRAVEL'] },
  METAL: { name: 'Metal', cat: 'Solids', desc: 'Conducts heat and electricity. Melts at 1538°C.', color: 0x7d8a99, state: S, dens: 7.8, cond: 0.9, hi: [1538, 'LAVA'], flags: F.CONDUCT },
  GLASS: { name: 'Glass', cat: 'Solids', desc: 'Transparent. Shatters under pressure.', color: 0x86bfcf, state: S, dens: 2.5, cond: 0.35, hi: [1400, 'LAVA'], breakP: [7, 'BGLASS'], alpha: 0.45, flags: F.TRANSP | F.ACIDPROOF },
  WOOD: { name: 'Wood', cat: 'Solids', desc: 'Burns slowly, leaving ash.', color: 0x8d5a2c, state: S, dens: 0.7, cond: 0.15, ign: 300, burn: 220, burnTo: 'ASH', flame: 800, breakP: [14, 'DUST'] },
  ICE: { name: 'Ice', cat: 'Solids', desc: 'Melts at 0°C.', color: 0xb8e2ff, state: S, dens: 0.92, cond: 0.5, temp: -10, hi: [0.5, 'WATER'], breakP: [9, 'SNOW'], alpha: 0.75, flags: F.TRANSP },
  BRICK: { name: 'Brick', cat: 'Solids', desc: 'Sturdy. Crumbles under big blasts.', color: 0xa4462e, state: S, dens: 1.9, cond: 0.25, hi: [1500, 'LAVA'], breakP: [18, 'GRAVEL'] },
  DIAMOND: { name: 'Diamond', cat: 'Solids', desc: 'Indestructible.', color: 0xc8faff, state: S, dens: 3.5, cond: 0.9, flags: F.INDESTR | F.ACIDPROOF | F.TRANSP | F.NOCLONE },
  TITANIUM: { name: 'Titanium', cat: 'Solids', desc: 'Tough metal: acid-proof, melts at 1668°C.', color: 0xbcc6ce, state: S, dens: 4.5, cond: 0.7, hi: [1668, 'LAVA'], flags: F.CONDUCT | F.ACIDPROOF },
  WAX: { name: 'Wax', cat: 'Solids', desc: 'Melts at 57°C.', color: 0xf6e8c0, state: S, dens: 0.9, cond: 0.2, hi: [57, 'MWAX'], ign: 320, burn: 120, burnTo: 'SMOKE' },
  COAL: { name: 'Coal', cat: 'Solids', desc: 'Burns hot for a long time.', color: 0x262626, state: S, dens: 1.4, cond: 0.3, ign: 450, burn: 1400, burnTo: 'ASH', flame: 1100, breakP: [20, 'DUST'] },
  PLANT: { name: 'Plant', cat: 'Solids', desc: 'Drinks water and grows.', color: 0x1f9e3a, state: S, dens: 0.8, cond: 0.2, ign: 250, burn: 40, burnTo: 'NONE' },
  VINE: { name: 'Vine', cat: 'Solids', desc: 'Creeps across everything by itself.', color: 0x36c24f, state: S, dens: 0.8, cond: 0.2, ign: 250, burn: 40, burnTo: 'NONE' },
  SPONGE: { name: 'Sponge', cat: 'Solids', desc: 'Soaks up water. Dries out when heated.', color: 0xe6cf68, state: S, dens: 0.2, cond: 0.15, ign: 350, burn: 60, burnTo: 'ASH' },
  INSULATOR: { name: 'Insulator', cat: 'Solids', desc: 'Blocks heat and electricity.', color: 0x5a6e7c, state: S, dens: 1.5, cond: 0 },
  DRYICE: { name: 'Dry Ice', cat: 'Solids', desc: 'Frozen CO₂. Sublimates above -78°C.', color: 0xe2eaf2, state: S, dens: 1.5, cond: 0.4, temp: -85, hi: [-78, 'CO2'] },
  // ── Electric ──
  WIRE: { name: 'Wire', cat: 'Electric', desc: 'Copper. Carries sparks fast.', color: 0xc46a32, state: S, dens: 8.9, cond: 0.95, hi: [1085, 'LAVA'], flags: F.CONDUCT },
  BATTERY: { name: 'Battery', cat: 'Electric', desc: 'Keeps sparking whatever conductor it touches.', color: 0x4e8c4e, state: S, dens: 2, cond: 0.3, flags: F.NOCLONE },
  HEATER: { name: 'Heater', cat: 'Electric', desc: 'Gets hot while sparked.', color: 0xb03c30, state: S, dens: 5, cond: 0.9, flags: F.CONDUCT },
  COOLER: { name: 'Cooler', cat: 'Electric', desc: 'Gets cold while sparked.', color: 0x3c6cb4, state: S, dens: 5, cond: 0.9, flags: F.CONDUCT },
  LAMP: { name: 'Lamp', cat: 'Electric', desc: 'Lights up when sparked.', color: 0x6e6a48, state: S, dens: 3, cond: 0.4, flags: F.CONDUCT },
  SENSOR: { name: 'Sensor', cat: 'Electric', desc: 'Sparks nearby conductors when anything touches it.', color: 0xb2b232, state: S, dens: 3, cond: 0.3, flags: F.NOCLONE },
  // ── Explosive ──
  GUNPOWDER: { name: 'Gunpowder', cat: 'Explosive', desc: 'Flashes and pops when lit.', color: 0x3c3c40, state: P, dens: 1.7, cond: 0.3, ign: 230, flame: 1200, drag: 0.2 },
  NITRO: { name: 'Nitro', cat: 'Explosive', desc: 'Liquid explosive. Heat or a shockwave sets it off.', color: 0x31c06c, state: L, dens: 1.6, cond: 0.3, ign: 280, spread: 4, alpha: 0.8 },
  C4: { name: 'C-4', cat: 'Explosive', desc: 'Huge blast when lit or sparked.', color: 0xd8d0b0, state: S, dens: 1.7, cond: 0.2, ign: 400 },
  THERMITE: { name: 'Thermite', cat: 'Explosive', desc: 'Burns at 2800°C, spitting molten iron.', color: 0x8c5244, state: P, dens: 2.4, cond: 0.3, ign: 700, flame: 2800, burn: 80, burnTo: 'NONE', drag: 0.1 },
  FIREWORK: { name: 'Firework', cat: 'Explosive', desc: 'Light it and stand back.', color: 0xd03070, state: P, dens: 1.2, cond: 0.3, ign: 260, drag: 0.1 },
  FUSE: { name: 'Fuse', cat: 'Explosive', desc: 'Burns slowly along its length.', color: 0x8c7246, state: S, dens: 1, cond: 0.05, ign: 200, burn: 30, burnTo: 'NONE', flame: 700 },
  // ── Nuclear ──
  URANIUM: { name: 'Uranium', cat: 'Nuclear', desc: 'Warm and radioactive. Gives off neutrons.', color: 0x48c048, state: P, dens: 19, cond: 0.5, hi: [1132, 'LAVA'], molten: 'URANIUM', drag: 0 },
  PLUTONIUM: { name: 'Plutonium', cat: 'Nuclear', desc: 'Splits when a neutron hits it: chain reactions.', color: 0x5c8c3c, state: P, dens: 19.8, cond: 0.5, hi: [640, 'LAVA'], molten: 'PLUTONIUM', drag: 0 },
  NEUTRON: { name: 'Neutron', cat: 'Nuclear', desc: 'Flies through matter. Triggers fission.', color: 0x2a9cff, state: EN, dens: 0, cond: 0, flags: F.GLOW | F.NOCLONE, life: [200, 400] },
  PHOTON: { name: 'Photon', cat: 'Nuclear', desc: 'Light. Passes glass and water, bounces off metal, heats what absorbs it.', color: 0xffffff, state: EN, dens: 0, cond: 0, flags: F.GLOW | F.NOCLONE, life: [600, 900] },
  // ── Life ──
  LIFE: { name: 'Life', cat: 'Life', desc: 'Cellular automaton (B3/S23 in 2D, B6/S567 in 3D).', color: 0xe8e8e8, state: S, dens: 1, cond: 0, flags: F.NOCLONE },
  VIRUS: { name: 'Virus', cat: 'Life', desc: 'Turns its neighbours into virus. Heat kills it.', color: 0xb030b4, state: S, dens: 1, cond: 0.2, hi: [150, 'SMOKE'], flags: F.NOCLONE },
  // ── Special ──
  WALL: { name: 'Wall', cat: 'Special', desc: 'Indestructible. Blocks air.', color: 0x5c5e6c, state: S, dens: 100, cond: 0, flags: F.INDESTR | F.AIRWALL | F.ACIDPROOF | F.NOCLONE },
  CLONE: { name: 'Clone', cat: 'Special', desc: 'Copies the first thing that touches it, forever.', color: 0xc6c020, state: S, dens: 100, cond: 0, flags: F.INDESTR | F.ACIDPROOF | F.NOCLONE },
  VOID: { name: 'Void', cat: 'Special', desc: 'Deletes whatever touches it.', color: 0x3a2850, state: S, dens: 100, cond: 0, flags: F.INDESTR | F.ACIDPROOF | F.NOCLONE },
  BLACKHOLE: { name: 'Black Hole', cat: 'Special', desc: 'Sucks in air and swallows matter.', color: 0x141018, state: S, dens: 100, cond: 0, flags: F.INDESTR | F.ACIDPROOF | F.NOCLONE },
  WHITEHOLE: { name: 'White Hole', cat: 'Special', desc: 'Pushes air out.', color: 0xf2f2f2, state: S, dens: 100, cond: 0, flags: F.INDESTR | F.ACIDPROOF | F.NOCLONE },
  VENT: { name: 'Vent', cat: 'Special', desc: 'Blows air upward.', color: 0x5e6474, state: S, dens: 100, cond: 0, flags: F.INDESTR | F.ACIDPROOF | F.NOCLONE },
  EMBER: { name: 'Ember', cat: null, desc: 'Spark of a firework.', color: 0xffc040, state: EN, dens: 0, cond: 0, temp: 600, flags: F.GLOW | F.HIDDEN | F.NOCLONE, life: [40, 90] },
};

export const NAME: string[] = [];
export const DESC: string[] = [];
export const CAT: (Cat | null)[] = [];
export const STATE = new Uint8Array(COUNT);
export const DENS = new Float32Array(COUNT);
export const COND = new Float32Array(COUNT);
export const DEFT = new Float32Array(COUNT);
export const HIT = new Float32Array(COUNT);
export const HITO = new Uint8Array(COUNT);
export const LOT = new Float32Array(COUNT);
export const LOTO = new Uint8Array(COUNT);
export const MOLTEN = new Uint8Array(COUNT);
export const IGN = new Float32Array(COUNT);
export const BURN = new Uint16Array(COUNT);
export const BURNTO = new Uint8Array(COUNT);
export const FLAME = new Float32Array(COUNT);
export const BREAKP = new Float32Array(COUNT);
export const BREAKTO = new Uint8Array(COUNT);
export const FLAGS = new Uint16Array(COUNT);
export const DRAG = new Float32Array(COUNT);
export const SPREAD = new Uint8Array(COUNT);
export const ALPHA = new Float32Array(COUNT);
export const CONDP = new Float32Array(COUNT);
export const LIFE0 = new Int16Array(COUNT);
export const LIFE1 = new Int16Array(COUNT);
export const CR = new Uint8Array(COUNT);
export const CG = new Uint8Array(COUNT);
export const CB = new Uint8Array(COUNT);

KEYS.forEach((k, i) => {
  const d = DEF[k];
  NAME[i] = d.name;
  DESC[i] = d.desc;
  CAT[i] = d.cat;
  STATE[i] = d.state;
  DENS[i] = d.dens ?? 1;
  COND[i] = d.cond ?? 0.3;
  DEFT[i] = d.temp ?? 22;
  HIT[i] = d.hi ? d.hi[0] : Infinity;
  HITO[i] = d.hi ? E[d.hi[1]] : 0;
  LOT[i] = d.lo ? d.lo[0] : -Infinity;
  LOTO[i] = d.lo ? E[d.lo[1]] : 0;
  MOLTEN[i] = d.molten ? E[d.molten] : i;
  IGN[i] = d.ign ?? Infinity;
  BURN[i] = d.burn ?? 0;
  BURNTO[i] = d.burnTo ? E[d.burnTo] : 0;
  FLAME[i] = d.flame ?? 850;
  BREAKP[i] = d.breakP ? d.breakP[0] : Infinity;
  BREAKTO[i] = d.breakP ? E[d.breakP[1]] : 0;
  FLAGS[i] = d.flags ?? 0;
  DRAG[i] = d.drag ?? (d.state === ST.LIQUID ? 0.15 : 0);
  SPREAD[i] = d.spread ?? 3;
  ALPHA[i] = d.alpha ?? 1;
  CONDP[i] = d.condP ?? 1;
  LIFE0[i] = d.life ? d.life[0] : 0;
  LIFE1[i] = d.life ? d.life[1] : 0;
  CR[i] = (d.color >> 16) & 255;
  CG[i] = (d.color >> 8) & 255;
  CB[i] = d.color & 255;
});
// Lava freezes back into whatever melted, a little below that thing's melting point.
export const FREEZE = new Float32Array(COUNT);
for (let i = 0; i < COUNT; i++) FREEZE[i] = Number.isFinite(HIT[i]!) && HITO[i] === E.LAVA ? HIT[i]! - 60 : 1000;

/** Brush tools that act on the field instead of placing an element. */
export const TOOL = { ERASE: 240, HEAT: 241, COOL: 242, WIND: 243, VACUUM: 244, PRESSURE: 245, SPARK: 246 } as const;
export const TOOLS: { id: number; name: string; desc: string; color: number }[] = [
  { id: TOOL.ERASE, name: 'Erase', desc: 'Removes particles.', color: 0x303038 },
  { id: TOOL.HEAT, name: 'Heat', desc: 'Warms whatever is under the brush.', color: 0xd04020 },
  { id: TOOL.COOL, name: 'Cool', desc: 'Chills whatever is under the brush.', color: 0x2060d0 },
  { id: TOOL.WIND, name: 'Wind', desc: 'Drag to blow air in that direction.', color: 0x70a0b0 },
  { id: TOOL.VACUUM, name: 'Vacuum', desc: 'Sucks the air out (negative pressure).', color: 0x404060 },
  { id: TOOL.PRESSURE, name: 'Pressure', desc: 'Pumps air in (positive pressure).', color: 0xa06040 },
  { id: TOOL.SPARK, name: 'Spark', desc: 'Electrifies conductors under the brush.', color: 0xf0e040 },
];

export function itemName(id: number): string {
  if (id >= 240) return TOOLS.find((t) => t.id === id)?.name ?? '?';
  return NAME[id] ?? '?';
}
export function itemColor(id: number): number {
  if (id >= 240) return TOOLS.find((t) => t.id === id)?.color ?? 0;
  return (CR[id]! << 16) | (CG[id]! << 8) | CB[id]!;
}
export function itemDesc(id: number): string {
  if (id >= 240) return TOOLS.find((t) => t.id === id)?.desc ?? '';
  return DESC[id] ?? '';
}
