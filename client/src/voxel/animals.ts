/**
 * Pure Java-Edition rules for animals and villagers: breeding foods, taming odds, baby growth, horse
 * genetics, natural colours/variants, and villager professions with their trade tables. No rendering,
 * so headless tests can import it.
 */
import type { Stack } from './blocks';
import { enchantWithLevels, ENCHANTS, ENCHANT_IDS } from './enchant';

// ── Kinds ──────────────────────────────────────────────────────────────────────────────────────
export const ANIMAL_KINDS = [
  'rabbit', 'wolf', 'cat', 'ocelot', 'fox', 'parrot', 'bat', 'bee', 'horse', 'donkey', 'mule', 'llama', 'trader_llama', 'polar_bear', 'panda', 'goat',
  'squid', 'dolphin', 'turtle', 'axolotl', 'frog', 'tadpole', 'pufferfish', 'tropical_fish', 'camel', 'armadillo', 'slime', 'husk', 'stray', 'zombie_villager', 'wandering_trader',
] as const;
export type AnimalKind = (typeof ANIMAL_KINDS)[number];

const r01 = (r: () => number, n: number): number => Math.floor(r() * (n + 1));
type Drops = (r: () => number, looting: number) => Stack[];
export interface AnimalStats { hp: number; speed: number; hostile: boolean; drops: Drops }
const S = (hp: number, speed: number, drops: Drops = () => [], hostile = false): AnimalStats => ({ hp, speed, hostile, drops });
/** Health, walking speed (blocks/tick scale used by every mob here) and kill drops. */
export const ANIMAL_STATS: Record<AnimalKind, AnimalStats> = {
  // The rabbit's foot (10% + 3%/Looting) only drops from player kills, so entities.ts rolls it.
  rabbit: S(3, 0.07, (r) => [{ id: 'rabbit_hide', n: r01(r, 1) }, { id: 'rabbit', n: r01(r, 1) }]),
  wolf: S(8, 0.066), cat: S(10, 0.066, (r) => [{ id: 'string', n: r01(r, 2) }]), ocelot: S(10, 0.066), fox: S(10, 0.066),
  parrot: S(6, 0.05, (r) => [{ id: 'feather', n: 1 + r01(r, 1) }]), bat: S(6, 0.05), bee: S(10, 0.06),
  horse: S(22, 0.05, (r) => [{ id: 'leather', n: r01(r, 2) }]), donkey: S(22, 0.04, (r) => [{ id: 'leather', n: r01(r, 2) }]), mule: S(22, 0.04, (r) => [{ id: 'leather', n: r01(r, 2) }]),
  llama: S(22, 0.04, (r) => [{ id: 'leather', n: r01(r, 2) }]), trader_llama: S(22, 0.04, (r) => [{ id: 'leather', n: r01(r, 2) }]),
  polar_bear: S(30, 0.055, (r) => [r() < 0.75 ? { id: 'cod', n: r01(r, 2) } : { id: 'salmon', n: r01(r, 2) }]),
  panda: S(20, 0.033, (r) => [{ id: 'bamboo_item', n: r01(r, 2) }]), goat: S(10, 0.044),
  squid: S(10, 0.04, (r, l) => [{ id: 'ink_sac', n: 1 + r01(r, 2 + l) }]), dolphin: S(10, 0.12, (r) => [{ id: 'cod', n: r01(r, 1) }]),
  turtle: S(30, 0.022, (r) => [{ id: 'seagrass', n: r01(r, 2) }]), axolotl: S(14, 0.022), frog: S(10, 0.04), tadpole: S(6, 0.05),
  pufferfish: S(3, 0.05, (r) => [{ id: 'pufferfish', n: 1 }, ...(r() < 0.05 ? [{ id: 'bone_meal', n: 1 }] : [])]),
  tropical_fish: S(3, 0.05, (r) => [{ id: 'tropical_fish', n: 1 }, ...(r() < 0.05 ? [{ id: 'bone_meal', n: 1 }] : [])]),
  camel: S(32, 0.02), armadillo: S(12, 0.031),
  slime: S(16, 0.06, () => [], true),
  husk: S(20, 0.1, (r) => [{ id: 'rotten_flesh', n: r01(r, 2) }], true),
  stray: S(20, 0.1, (r) => [{ id: 'bone', n: r01(r, 2) }, { id: 'arrow', n: r01(r, 2) }], true),
  zombie_villager: S(20, 0.1, (r) => [{ id: 'rotten_flesh', n: r01(r, 2) }], true),
  wandering_trader: S(20, 0.06),
};
/** Melee damage on Normal difficulty. */
export const ANIMAL_MELEE: Partial<Record<AnimalKind, number>> = { wolf: 4, polar_bear: 6, panda: 6, bee: 2, fox: 2, dolphin: 3, axolotl: 2, goat: 2, husk: 3, zombie_villager: 3, ocelot: 3, cat: 3 };
/** Mobs that live in water (they suffocate on land unless amphibious). */
export const WATER_MOBS = new Set<string>(['squid', 'dolphin', 'pufferfish', 'tropical_fish', 'tadpole']);
export const AMPHIBIOUS = new Set<string>(['turtle', 'axolotl', 'frog']);
export const FLYERS = new Set<string>(['bat', 'parrot', 'bee']);
export const RIDEABLE = new Set<string>(['horse', 'donkey', 'mule', 'camel', 'pig', 'llama', 'trader_llama']);
/** Neutral mobs: they only fight back once provoked. */
export const NEUTRAL = new Set<string>(['wolf', 'polar_bear', 'bee', 'dolphin', 'llama', 'trader_llama', 'panda', 'goat']);

// ── Breeding ───────────────────────────────────────────────────────────────────────────────────
const SEEDS = ['wheat_seeds', 'melon_seeds', 'pumpkin_seeds', 'beetroot_seeds'];
const MEAT = ['beef', 'steak', 'porkchop', 'cooked_porkchop', 'chicken', 'cooked_chicken', 'mutton', 'cooked_mutton', 'rabbit', 'cooked_rabbit', 'rotten_flesh'];
const FLOWERS = ['dandelion', 'poppy', 'cornflower', 'oxeye_daisy', 'allium', 'tulip', 'red_tulip', 'blue_orchid', 'azure_bluet', 'lily_of_the_valley', 'sunflower', 'lilac', 'rose_bush', 'peony'];
/** Food that puts an adult into love mode (and speeds a baby's growth by 10%). */
export const BREED_FOOD: Record<string, readonly string[]> = {
  cow: ['wheat'], sheep: ['wheat'], goat: ['wheat'], pig: ['carrot', 'potato', 'beetroot'], chicken: SEEDS,
  rabbit: ['dandelion', 'carrot', 'golden_carrot'], wolf: MEAT, cat: ['cod', 'salmon'], ocelot: ['cod', 'salmon'], fox: ['sweet_berries', 'glow_berries'],
  horse: ['golden_apple', 'golden_carrot'], donkey: ['golden_apple', 'golden_carrot'], llama: ['hay_block'], trader_llama: ['hay_block'], panda: ['bamboo_item'],
  turtle: ['seagrass'], axolotl: ['tropical_fish_bucket'], frog: ['slime_ball'], bee: FLOWERS, camel: ['cactus'], armadillo: ['spider_eye'],
};
/** Items a mob follows the player for (breeding food plus a few extras). */
export const TEMPT: Record<string, readonly string[]> = {
  ...BREED_FOOD, wolf: [], horse: ['wheat', 'sugar', 'apple', 'golden_carrot', 'golden_apple', 'hay_block'], donkey: ['wheat', 'sugar', 'apple', 'golden_carrot', 'golden_apple', 'hay_block'],
  mule: ['wheat', 'sugar', 'apple', 'golden_carrot', 'golden_apple', 'hay_block'], tadpole: [], parrot: SEEDS, fox: [], villager: ['emerald'], wandering_trader: [],
};
/** Ticks of love mode, the cooldown after breeding, and the age a new baby starts at (20 minutes to grow up). */
export const LOVE_TICKS = 600, BREED_COOLDOWN = 6000, BABY_AGE = -24000;
/** Feeding a baby skips 10% of its remaining growth. */
export const feedBaby = (age: number): number => Math.min(0, age + Math.floor(-age / 10));
/** Breeding experience: 1–7. */
export const breedXp = (r: () => number = Math.random): number => 1 + Math.floor(r() * 7);
/** Which kind a pair produces (horse × donkey = mule; anything else = the same kind; mules are sterile). */
export function offspring(a: string, b: string): string | null {
  if (a === 'mule' || b === 'mule') return null;
  if ((a === 'horse' && b === 'donkey') || (a === 'donkey' && b === 'horse')) return 'mule';
  return a === b || (a.endsWith('llama') && b.endsWith('llama')) ? (a === 'trader_llama' ? 'llama' : a) : null;
}

// ── Taming ─────────────────────────────────────────────────────────────────────────────────────
/** Item that tames, and the chance per item (wolf: bone 1/3; cat: raw fish 1/3; parrot: seeds 1/10; ocelot trusts at 1/3). */
export const TAME: Record<string, { items: readonly string[]; chance: number }> = {
  wolf: { items: ['bone'], chance: 1 / 3 }, cat: { items: ['cod', 'salmon'], chance: 1 / 3 }, ocelot: { items: ['cod', 'salmon'], chance: 1 / 3 }, parrot: { items: SEEDS, chance: 1 / 10 },
};
/** Horse temper: mounting tames if a roll under 100 beats it, else it rises by 5 and the horse bucks. */
export const MAX_TEMPER: Record<string, number> = { horse: 100, donkey: 100, mule: 100, llama: 30, trader_llama: 30 };
export const mountTames = (temper: number, kind: string, r: () => number = Math.random): boolean => Math.floor(r() * (MAX_TEMPER[kind] ?? 100)) < temper;
/** Food a horse eats: [health, growth ticks, temper]. */
export const HORSE_FOOD: Record<string, [number, number, number]> = {
  sugar: [1, 30, 3], wheat: [2, 20, 3], apple: [3, 60, 3], golden_carrot: [4, 60, 5], golden_apple: [10, 240, 10], hay_block: [20, 180, 0],
};
/** Wolves heal by the food's hunger value; these are what they eat. */
export const WOLF_FOOD: Record<string, number> = { beef: 3, steak: 8, porkchop: 3, cooked_porkchop: 8, chicken: 2, cooked_chicken: 6, mutton: 2, cooked_mutton: 6, rabbit: 3, cooked_rabbit: 5, rotten_flesh: 4 };

// ── Horse genetics ─────────────────────────────────────────────────────────────────────────────
export interface HorseStats { hp: number; speed: number; jump: number }
/** Wild horse: 15–30 HP, 0.1125–0.3375 speed, 0.4–1.0 jump strength (Java's three-roll distributions). */
export function rollHorse(r: () => number = Math.random): HorseStats {
  return { hp: 15 + Math.floor(r() * 8) + Math.floor(r() * 9), speed: (0.45 + r() * 0.3 + r() * 0.3 + r() * 0.3) * 0.25, jump: 0.4 + r() * 0.2 + r() * 0.2 + r() * 0.2 };
}
/** Foal stats: average of both parents and a fresh random roll. */
export function breedHorse(a: HorseStats, b: HorseStats, r: () => number = Math.random): HorseStats {
  const c = rollHorse(r);
  return { hp: Math.round((a.hp + b.hp + c.hp) / 3), speed: (a.speed + b.speed + c.speed) / 3, jump: (a.jump + b.jump + c.jump) / 3 };
}
export const DONKEY_STATS: HorseStats = { hp: 22, speed: 0.175, jump: 0.5 };
/** Riding speed in travel units: a player's 0.1 walking attribute moves at 0.2158 here. */
export const rideSpeed = (attr: number): number => attr * 2.158;
/** Approximate jump height in blocks for a jump strength (gravity 0.08, drag 0.98). */
export function jumpHeight(strength: number): number { let v = strength, y = 0; while (v > 0) { y += v; v = (v - 0.08) * 0.98; } return y; }
/** Horse armor protection points. */
export const HORSE_ARMOR: Record<string, number> = { leather_horse_armor: 3, iron_horse_armor: 5, golden_horse_armor: 7, diamond_horse_armor: 11 };

// ── Variants ───────────────────────────────────────────────────────────────────────────────────
export const DYE_COLORS = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'] as const;
/** Natural sheep wool: white 81.836%, black/gray/light gray 5% each, brown 3%, pink 0.164%. */
export function sheepColor(r: () => number = Math.random): string {
  const x = r() * 100;
  return x < 5 ? 'black' : x < 10 ? 'gray' : x < 15 ? 'light_gray' : x < 18 ? 'brown' : x < 18.164 ? 'pink' : 'white';
}
/** Lamb colour: mixing the parents' dyes where a recipe exists, otherwise one parent's at random. */
const MIX: Record<string, string> = { 'red+yellow': 'orange', 'blue+white': 'light_blue', 'green+white': 'lime', 'red+white': 'pink', 'black+white': 'gray', 'gray+white': 'light_gray', 'blue+green': 'cyan', 'blue+red': 'purple', 'pink+purple': 'magenta' };
export function lambColor(a: string, b: string, r: () => number = Math.random): string { return a === b ? a : MIX[[a, b].sort().join('+')] ?? (r() < 0.5 ? a : b); }
/** Wool from shearing: 1–3 blocks. */
export const shearCount = (r: () => number = Math.random): number => 1 + Math.floor(r() * 3);
export const woolId = (c: string): string => (c === 'white' ? 'wool' : `${c}_wool`);

export const RABBIT_VARIANTS = ['brown', 'white', 'black', 'black_white', 'gold', 'salt'] as const;
/** Rabbit coat by biome: deserts gold; snowy 80% white / 20% black-and-white; elsewhere brown 50%, salt-and-pepper 40%, black 10%. */
export function rabbitVariant(biome: string, r: () => number = Math.random): string {
  if (biome === 'Desert') return 'gold';
  if (/Snowy|Ice|Frozen|Grove|Jagged/.test(biome)) return r() < 0.8 ? 'white' : 'black_white';
  const x = r(); return x < 0.5 ? 'brown' : x < 0.9 ? 'salt' : 'black';
}
export const WOLF_VARIANTS = ['pale', 'woods', 'ashen', 'black', 'chestnut', 'rusty', 'spotted', 'striped', 'snowy'] as const;
export function wolfVariant(biome: string): string {
  const m: Record<string, string> = { Forest: 'woods', 'Flower Forest': 'woods', 'Birch Forest': 'woods', 'Dark Forest': 'woods', 'Snowy Taiga': 'ashen', 'Old Growth Pine Taiga': 'black', 'Old Growth Spruce Taiga': 'chestnut', 'Sparse Jungle': 'rusty', Jungle: 'rusty', 'Bamboo Jungle': 'rusty', 'Savanna Plateau': 'spotted', Savanna: 'spotted', 'Windswept Savanna': 'spotted', 'Wooded Badlands': 'striped', Badlands: 'striped', Grove: 'snowy', 'Snowy Slopes': 'snowy' };
  return m[biome] ?? 'pale';
}
export const CAT_VARIANTS = ['tabby', 'black', 'red', 'siamese', 'british_shorthair', 'calico', 'persian', 'ragdoll', 'white', 'jellie', 'all_black'] as const;
export const HORSE_COLORS = ['white', 'creamy', 'chestnut', 'brown', 'black', 'gray', 'dark_brown'] as const;
export const LLAMA_COLORS = ['creamy', 'white', 'brown', 'gray'] as const;
export const AXOLOTL_VARIANTS = ['lucy', 'wild', 'gold', 'cyan', 'blue'] as const;
/** Axolotls hatch blue 1 time in 1200; otherwise one of the four common colours. */
export function axolotlBaby(a: string, b: string, r: () => number = Math.random): string { return r() < 1 / 1200 ? 'blue' : r() < 0.5 ? a : b; }
export const FROG_VARIANTS = ['temperate', 'cold', 'warm'] as const;
/** Tadpoles become cold frogs in snowy biomes, warm frogs in deserts/jungles/savannas/badlands/mangroves, temperate elsewhere. */
export function frogVariant(biome: string): string {
  if (/Snowy|Ice|Frozen|Grove|Jagged|Peaks|Slopes/.test(biome)) return 'cold';
  if (/Desert|Jungle|Savanna|Badlands|Mangrove|Warm/.test(biome)) return 'warm';
  return 'temperate';
}
export const PANDA_GENES = ['normal', 'lazy', 'worried', 'playful', 'brown', 'weak', 'aggressive'] as const;
/** Panda main genes: normal 8/15, others 1/15 each except brown and weak 1/15 too, aggressive 2/15 (rounded to Java's table). */
export function pandaGene(r: () => number = Math.random): string {
  const x = Math.floor(r() * 15);
  return x < 6 ? 'normal' : x < 7 ? 'lazy' : x < 8 ? 'worried' : x < 9 ? 'playful' : x < 10 ? 'brown' : x < 11 ? 'weak' : x < 13 ? 'aggressive' : 'normal';
}
export const PARROT_VARIANTS = ['red', 'blue', 'green', 'cyan', 'gray'] as const;
export const TROPICAL_VARIANTS = ['clownfish', 'blue_tang', 'yellow_tang', 'butterflyfish', 'cichlid', 'snapper'] as const;
export const FOX_VARIANTS = ['red', 'snow'] as const;
export const VARIANTS: Record<string, readonly string[]> = {
  rabbit: RABBIT_VARIANTS, wolf: WOLF_VARIANTS, cat: CAT_VARIANTS, horse: HORSE_COLORS, llama: LLAMA_COLORS, trader_llama: LLAMA_COLORS, axolotl: AXOLOTL_VARIANTS,
  frog: FROG_VARIANTS, panda: PANDA_GENES, parrot: PARROT_VARIANTS, tropical_fish: TROPICAL_VARIANTS, fox: FOX_VARIANTS, sheep: DYE_COLORS,
};

// ── Villagers ──────────────────────────────────────────────────────────────────────────────────
/** Workstation block → profession. */
export const WORKSTATIONS: Record<string, string> = {
  composter: 'farmer', barrel: 'fisherman', loom: 'shepherd', fletching_table: 'fletcher', lectern: 'librarian', cartography_table: 'cartographer', brewing_stand: 'cleric',
  blast_furnace: 'armorer', grindstone: 'weaponsmith', smithing_table: 'toolsmith', smoker: 'butcher', cauldron: 'leatherworker', stonecutter: 'mason',
};
export const PROFESSIONS = Object.values(WORKSTATIONS);
export const LEVEL_NAMES = ['Novice', 'Apprentice', 'Journeyman', 'Expert', 'Master'];
/** Villager experience needed for levels 2..5. */
export const LEVEL_XP = [0, 10, 70, 150, 250];
export const levelFor = (xp: number): number => (xp >= 250 ? 5 : xp >= 150 ? 4 : xp >= 70 ? 3 : xp >= 10 ? 2 : 1);
export interface Offer { buy: Stack; buy2?: Stack; sell: Stack; uses: number; max: number; xp: number; mult: number; demand: number; special: number }
/** A trade template: [buy, n, sell, n, max uses, villager xp, (second buy, n), price multiplier]. Enchanted results use `ench`. */
type T = { b: [string, number]; b2?: [string, number]; s: [string, number]; max: number; xp: number; mult?: number; ench?: number; book?: boolean };
const t = (b: string, bn: number, s: string, sn: number, max: number, xp: number, o: Partial<T> = {}): T => ({ b: [b, bn], s: [s, sn], max, xp, mult: o.mult ?? (b === 'emerald' ? 0.05 : 0.05), ...o });
const buy = (id: string, n: number, max: number, xp: number): T => t(id, n, 'emerald', 1, max, xp);
const sell = (e: number, id: string, n: number, max: number, xp: number, o: Partial<T> = {}): T => t('emerald', e, id, n, max, xp, { mult: 0.05, ...o });
const ench = (e: number, id: string, max: number, xp: number): T => t('emerald', e, id, 1, max, xp, { ench: 1, mult: 0.2 });
const book = (xp: number): T => ({ b: ['emerald', 0], b2: ['book', 1], s: ['enchanted_book', 1], max: 12, xp, mult: 0.2, book: true });
/** Java trade pools per profession and level; each level unlocks two of its pool. */
export const TRADES: Record<string, T[][]> = {
  farmer: [[buy('wheat', 20, 16, 2), buy('potato', 26, 16, 2), buy('carrot', 22, 16, 2), buy('beetroot', 15, 16, 2), sell(1, 'bread', 6, 16, 1)],
    [buy('pumpkin', 6, 12, 10), sell(1, 'pumpkin_pie', 4, 12, 5), sell(1, 'apple', 4, 16, 5)], [sell(3, 'cookie', 18, 12, 10), buy('melon', 4, 12, 20)],
    [sell(1, 'cake', 1, 12, 15), sell(1, 'suspicious_stew', 1, 12, 15)], [sell(3, 'golden_carrot', 3, 12, 30), sell(4, 'glistering_melon_slice', 3, 12, 30)]],
  fisherman: [[buy('string', 20, 16, 2), buy('coal', 10, 16, 2), t('emerald', 1, 'cooked_cod', 6, 16, 1, { b2: ['cod', 6] }), sell(3, 'cod_bucket', 1, 16, 1)],
    [buy('cod', 15, 16, 10), t('emerald', 1, 'cooked_salmon', 6, 16, 5, { b2: ['salmon', 6] }), sell(2, 'campfire', 1, 12, 5)],
    [buy('salmon', 13, 16, 20), ench(3, 'fishing_rod', 3, 10)], [buy('tropical_fish', 6, 12, 30)], [buy('pufferfish', 4, 12, 30)]],
  shepherd: [[buy('wool', 18, 16, 2), buy('brown_wool', 18, 16, 2), buy('black_wool', 18, 16, 2), buy('gray_wool', 18, 16, 2), sell(2, 'shears', 1, 12, 1)],
    [buy('white_dye', 12, 16, 10), buy('gray_dye', 12, 16, 10), buy('black_dye', 12, 16, 10), buy('light_blue_dye', 12, 16, 10), buy('lime_dye', 12, 16, 10), ...DYE_COLORS.map((c) => sell(1, woolId(c), 1, 16, 5)), ...DYE_COLORS.map((c) => sell(1, `${c}_carpet`, 4, 16, 5))],
    [buy('light_gray_dye', 12, 16, 20), buy('orange_dye', 12, 16, 20), buy('red_dye', 12, 16, 20), buy('pink_dye', 12, 16, 20), sell(3, 'bed', 1, 12, 10)],
    [buy('brown_dye', 12, 16, 30), buy('purple_dye', 12, 16, 30), buy('blue_dye', 12, 16, 30), buy('green_dye', 12, 16, 30), buy('magenta_dye', 12, 16, 30), buy('yellow_dye', 12, 16, 30), buy('cyan_dye', 12, 16, 30)],
    [sell(2, 'painting', 3, 12, 30)]],
  fletcher: [[buy('stick', 32, 16, 2), sell(1, 'arrow', 16, 12, 1), t('emerald', 1, 'flint', 10, 12, 1, { b2: ['gravel', 10] })],
    [buy('flint', 26, 12, 10), sell(2, 'bow', 1, 12, 5)], [buy('string', 14, 16, 20), sell(3, 'crossbow', 1, 12, 10)], [buy('feather', 24, 16, 30), ench(2, 'bow', 3, 15)],
    [buy('tripwire_hook', 8, 12, 30), ench(3, 'crossbow', 3, 15)]],
  librarian: [[buy('paper', 24, 16, 2), book(1), sell(9, 'bookshelf', 1, 12, 1)], [buy('book', 4, 12, 10), book(5), sell(1, 'lantern', 1, 12, 5)],
    [buy('ink_sac', 5, 12, 20), book(10), sell(1, 'glass', 4, 12, 10)], [buy('writable_book', 2, 12, 30), book(15), sell(5, 'clock', 1, 12, 15), sell(4, 'compass', 1, 12, 15)],
    [sell(20, 'name_tag', 1, 12, 30)]],
  cartographer: [[buy('paper', 24, 16, 2), sell(7, 'map', 1, 12, 1)], [buy('glass_pane', 11, 16, 10), t('emerald', 13, 'map', 1, 12, 5, { b2: ['compass', 1] })],
    [buy('compass', 1, 12, 20), t('emerald', 14, 'map', 1, 12, 10, { b2: ['compass', 1] })], [sell(7, 'item_frame', 1, 12, 15), sell(3, 'white_banner', 1, 12, 15)], [sell(8, 'globe_banner_pattern', 1, 12, 30)]],
  cleric: [[buy('rotten_flesh', 32, 16, 2), sell(1, 'redstone', 2, 12, 1)], [buy('gold_ingot', 3, 12, 10), sell(1, 'lapis', 1, 12, 5)],
    [buy('rabbit_foot', 2, 12, 20), sell(4, 'glowstone', 1, 12, 10)], [buy('scute', 4, 12, 30), buy('glass_bottle', 9, 12, 30), sell(5, 'ender_pearl', 1, 12, 15)],
    [buy('nether_wart', 22, 12, 30), sell(3, 'experience_bottle', 1, 12, 30)]],
  armorer: [[buy('coal', 15, 16, 2), sell(7, 'iron_leggings', 1, 12, 1, { mult: 0.2 }), sell(4, 'iron_boots', 1, 12, 1, { mult: 0.2 }), sell(5, 'iron_helmet', 1, 12, 1, { mult: 0.2 }), sell(9, 'iron_chestplate', 1, 12, 1, { mult: 0.2 })],
    [buy('iron_ingot', 4, 12, 10), sell(36, 'bell', 1, 12, 5, { mult: 0.2 }), sell(1, 'chainmail_boots', 1, 12, 5, { mult: 0.2 }), sell(3, 'chainmail_leggings', 1, 12, 5, { mult: 0.2 })],
    [buy('lava_bucket', 1, 12, 20), buy('diamond', 1, 12, 20), sell(1, 'chainmail_helmet', 1, 12, 10, { mult: 0.2 }), sell(4, 'chainmail_chestplate', 1, 12, 10, { mult: 0.2 }), sell(5, 'shield', 1, 12, 10, { mult: 0.2 })],
    [ench(14, 'diamond_leggings', 3, 15), ench(8, 'diamond_boots', 3, 15)], [ench(8, 'diamond_helmet', 3, 30), ench(16, 'diamond_chestplate', 3, 30)]],
  weaponsmith: [[buy('coal', 15, 16, 2), sell(3, 'iron_axe', 1, 12, 1, { mult: 0.2 }), ench(2, 'iron_sword', 3, 1)], [buy('iron_ingot', 4, 12, 10), sell(36, 'bell', 1, 12, 5, { mult: 0.2 })],
    [buy('flint', 24, 12, 20)], [buy('diamond', 1, 12, 30), ench(12, 'diamond_axe', 3, 15)], [ench(8, 'diamond_sword', 3, 30)]],
  toolsmith: [[buy('coal', 15, 16, 2), sell(1, 'stone_axe', 1, 12, 1, { mult: 0.2 }), sell(1, 'stone_shovel', 1, 12, 1, { mult: 0.2 }), sell(1, 'stone_pickaxe', 1, 12, 1, { mult: 0.2 }), sell(1, 'stone_hoe', 1, 12, 1, { mult: 0.2 })],
    [buy('iron_ingot', 4, 12, 10), sell(36, 'bell', 1, 12, 5, { mult: 0.2 })],
    [buy('flint', 30, 12, 20), ench(1, 'iron_axe', 3, 10), ench(2, 'iron_shovel', 3, 10), ench(3, 'iron_pickaxe', 3, 10), sell(4, 'diamond_hoe', 1, 3, 10, { mult: 0.2 })],
    [buy('diamond', 1, 12, 30), ench(12, 'diamond_axe', 3, 15), ench(5, 'diamond_shovel', 3, 15)], [ench(13, 'diamond_pickaxe', 3, 30)]],
  butcher: [[buy('chicken', 14, 16, 2), buy('porkchop', 7, 16, 2), buy('rabbit', 4, 16, 2), sell(1, 'rabbit_stew', 1, 12, 1)], [buy('coal', 15, 16, 2), sell(1, 'cooked_porkchop', 5, 16, 5), sell(1, 'cooked_chicken', 8, 16, 5)],
    [buy('mutton', 7, 16, 20), buy('beef', 10, 16, 20)], [buy('dried_kelp_block', 10, 12, 30)], [buy('sweet_berries', 10, 12, 30)]],
  leatherworker: [[buy('leather', 6, 16, 2), sell(3, 'leather_leggings', 1, 12, 1, { mult: 0.2 }), sell(7, 'leather_chestplate', 1, 12, 1, { mult: 0.2 })],
    [buy('flint', 26, 12, 10), sell(5, 'leather_helmet', 1, 12, 5, { mult: 0.2 }), sell(4, 'leather_boots', 1, 12, 5, { mult: 0.2 })],
    [buy('rabbit_hide', 9, 12, 20), sell(7, 'leather_chestplate', 1, 12, 10, { mult: 0.2 })], [buy('scute', 4, 12, 30), sell(6, 'leather_horse_armor', 1, 12, 15, { mult: 0.2 })],
    [sell(6, 'saddle', 1, 12, 30, { mult: 0.2 }), sell(5, 'leather_helmet', 1, 12, 30, { mult: 0.2 })]],
  mason: [[buy('clay_ball', 10, 16, 2), sell(1, 'brick_item', 10, 16, 1)], [buy('stone', 20, 16, 10), sell(1, 'chiseled_stone_bricks', 4, 16, 5)],
    [buy('granite', 16, 16, 20), buy('andesite', 16, 16, 20), buy('diorite', 16, 16, 20), sell(1, 'polished_andesite', 4, 16, 10), sell(1, 'polished_diorite', 4, 16, 10), sell(1, 'polished_granite', 4, 16, 10), sell(1, 'dripstone_block', 4, 16, 10)],
    [buy('quartz', 12, 12, 30), ...DYE_COLORS.map((c) => sell(1, `${c}_terracotta`, 1, 12, 15)), ...DYE_COLORS.map((c) => sell(1, `${c}_glazed_terracotta`, 1, 12, 15))],
    [sell(1, 'quartz_pillar', 1, 12, 30), sell(1, 'quartz_block', 1, 12, 30)]],
};
/** Wandering trader: five random "generic" offers plus one rare one. */
export const TRADER: { common: T[]; rare: T[] } = {
  common: [sell(1, 'sea_pickle', 1, 5, 1), sell(1, 'slime_ball', 1, 5, 1), sell(1, 'glowstone', 1, 5, 1), sell(1, 'nautilus_shell', 1, 5, 1), sell(1, 'fern', 1, 12, 1), sell(1, 'sugar_cane_item', 1, 8, 1),
    sell(1, 'pumpkin', 1, 4, 1), sell(1, 'kelp_item', 1, 12, 1), sell(1, 'cactus', 1, 8, 1), sell(1, 'dandelion', 1, 12, 1), sell(1, 'poppy', 1, 12, 1), sell(1, 'oak_sapling', 1, 8, 1), sell(1, 'birch_sapling', 1, 8, 1),
    sell(1, 'spruce_sapling', 1, 8, 1), sell(1, 'jungle_sapling', 1, 8, 1), sell(1, 'acacia_sapling', 1, 8, 1), sell(1, 'dark_oak_sapling', 1, 8, 1), sell(1, 'cherry_sapling', 1, 8, 1), sell(1, 'red_dye', 3, 12, 1), sell(1, 'white_dye', 3, 12, 1),
    sell(1, 'blue_dye', 3, 12, 1), sell(1, 'pink_dye', 3, 12, 1), sell(1, 'black_dye', 3, 12, 1), sell(1, 'green_dye', 3, 12, 1), sell(1, 'brown_coral_block', 1, 8, 1), sell(1, 'tube_coral_block', 1, 8, 1), sell(1, 'vine', 1, 12, 1),
    sell(1, 'brown_mushroom', 1, 12, 1), sell(1, 'red_mushroom', 1, 12, 1), sell(1, 'lily_pad', 2, 5, 1), sell(1, 'small_dripleaf', 2, 5, 1), sell(1, 'sand', 8, 8, 1), sell(1, 'red_sand', 4, 6, 1), sell(1, 'pointed_dripstone', 2, 5, 1),
    sell(1, 'moss_block', 2, 5, 1), sell(1, 'glow_berries', 1, 12, 1), sell(1, 'melon_seeds', 1, 12, 1), sell(1, 'pumpkin_seeds', 1, 12, 1), sell(1, 'wheat_seeds', 1, 12, 1), sell(1, 'beetroot_seeds', 1, 12, 1)],
  rare: [sell(3, 'packed_ice', 1, 6, 1), sell(6, 'blue_ice', 1, 6, 1), sell(5, 'gunpowder', 1, 8, 1), sell(3, 'podzol', 3, 6, 1), sell(1, 'tropical_fish_bucket', 1, 4, 1), sell(5, 'pufferfish_bucket', 1, 4, 1), sell(1, 'nautilus_shell', 1, 5, 1)],
};

/** Price after demand (and none of the reputation discounts, since there's no gossip system). */
export function price(o: Offer): number { return Math.max(1, Math.min(64, o.buy.n + Math.max(0, Math.floor(o.buy.n * o.mult * o.demand)) + o.special)); }
/** Librarian enchanted book: random tradeable enchantment (not Soul Speed / Swift Sneak); price 2 + rand(5 + 10·lvl) + 3·lvl, doubled for treasure, max 64. */
export function bookOffer(r: () => number): { e: Record<string, number>; cost: number } {
  const pool = ENCHANT_IDS.filter((id) => id !== 'soul_speed' && id !== 'swift_sneak' && id !== 'wind_burst' && id !== 'density' && id !== 'breach');
  const id = pool[Math.floor(r() * pool.length)], d = ENCHANTS[id], lvl = 1 + Math.floor(r() * d.max);
  let cost = 2 + Math.floor(r() * (5 + lvl * 10)) + 3 * lvl; if (d.treasure) cost *= 2;
  return { e: { [id]: lvl }, cost: Math.min(64, cost) };
}
function make(tp: T, r: () => number): Offer {
  const o: Offer = { buy: { id: tp.b[0], n: tp.b[1] }, sell: { id: tp.s[0], n: tp.s[1] }, uses: 0, max: tp.max, xp: tp.xp, mult: tp.mult ?? 0.05, demand: 0, special: 0 };
  if (tp.b2) o.buy2 = { id: tp.b2[0], n: tp.b2[1] };
  if (tp.book) { const b = bookOffer(r); o.buy.n = b.cost; o.sell.e = b.e; }
  if (tp.ench) { const lvl = 5 + Math.floor(r() * 15); o.sell = enchantWithLevels(r, o.sell, lvl, false); o.buy.n = Math.min(64, tp.b[1] + lvl); }
  return o;
}
/** Two new offers for reaching `level` (each picked from that level's pool without repeats). */
export function levelOffers(prof: string, level: number, r: () => number = Math.random, exists: (id: string) => boolean = () => true): Offer[] {
  const pool = (TRADES[prof]?.[level - 1] ?? []).filter((tp) => exists(tp.s[0]) && exists(tp.b[0]) && (!tp.b2 || exists(tp.b2[0])));
  const out: Offer[] = [], left = [...pool];
  while (out.length < 2 && left.length) out.push(make(left.splice(Math.floor(r() * left.length), 1)[0], r));
  return out;
}
export function traderOffers(r: () => number = Math.random, exists: (id: string) => boolean = () => true): Offer[] {
  const pick = (pool: T[], n: number): Offer[] => { const left = pool.filter((tp) => exists(tp.s[0])), out: Offer[] = []; while (out.length < n && left.length) out.push(make(left.splice(Math.floor(r() * left.length), 1)[0], r)); return out; };
  return [...pick(TRADER.common, 5), ...pick(TRADER.rare, 1)];
}
/** Restocking resets uses and updates demand: demand += uses − (max − uses), never below 0. */
export function restock(o: Offer): void { o.demand = Math.max(0, o.demand + o.uses - (o.max - o.uses)); o.uses = 0; }
/** Emerald payout check: does the slot content satisfy an offer's requirement? */
export const covers = (have: Stack | null | undefined, id: string, n: number): boolean => !!have && have.id === id && have.n >= n && !have.e;

// ── Natural spawning ───────────────────────────────────────────────────────────────────────────
/** [kind, weight, min group, max group] — Java's biome spawn lists (passive "creature" category). */
export type SpawnEntry = [string, number, number, number];
const FARM: SpawnEntry[] = [['sheep', 12, 2, 4], ['pig', 10, 2, 4], ['chicken', 10, 2, 4], ['cow', 8, 2, 4]];
export function landSpawns(biome: string): SpawnEntry[] {
  switch (biome) {
    case 'Plains': case 'Sunflower Plains': return [...FARM, ['horse', 5, 2, 6], ['donkey', 1, 1, 3], ['bee', 2, 1, 3]];
    case 'Savanna': case 'Windswept Savanna': return [...FARM, ['horse', 1, 2, 6], ['donkey', 1, 1, 1], ['armadillo', 10, 2, 3]];
    case 'Savanna Plateau': return [...FARM, ['horse', 1, 2, 6], ['donkey', 1, 1, 1], ['llama', 8, 4, 4], ['armadillo', 10, 2, 3], ['wolf', 8, 4, 8]];
    case 'Windswept Hills': case 'Windswept Gravelly Hills': case 'Windswept Forest': return [...FARM, ['llama', 5, 4, 6]];
    case 'Forest': case 'Birch Forest': case 'Old Growth Birch Forest': return [...FARM, ['wolf', 5, 4, 4]];
    case 'Flower Forest': return [...FARM, ['rabbit', 4, 2, 3], ['bee', 4, 1, 3]];
    case 'Taiga': case 'Old Growth Pine Taiga': case 'Old Growth Spruce Taiga': return [...FARM, ['wolf', 8, 4, 4], ['rabbit', 4, 2, 3], ['fox', 8, 2, 4]];
    case 'Snowy Taiga': return [...FARM, ['wolf', 8, 4, 4], ['rabbit', 4, 2, 3], ['fox', 8, 2, 4]];
    case 'Snowy Plains': case 'Ice Spikes': return [['rabbit', 10, 2, 3], ['polar_bear', 1, 1, 2]];
    case 'Jungle': return [...FARM, ['parrot', 40, 1, 2], ['panda', 1, 1, 2], ['ocelot', 2, 1, 3]];
    case 'Sparse Jungle': return [...FARM, ['parrot', 40, 1, 2], ['wolf', 2, 2, 4]];
    case 'Bamboo Jungle': return [...FARM, ['parrot', 40, 1, 2], ['panda', 80, 1, 2], ['ocelot', 2, 1, 1]];
    case 'Desert': return [['rabbit', 4, 2, 3], ['camel', 1, 1, 1]];
    case 'Badlands': case 'Eroded Badlands': return [['armadillo', 6, 1, 2]];
    case 'Wooded Badlands': return [['armadillo', 6, 1, 2], ['wolf', 2, 4, 8]];
    case 'Swamp': return [...FARM, ['frog', 10, 2, 5]];
    case 'Mangrove Swamp': return [['frog', 10, 2, 5]];
    case 'Meadow': return [['donkey', 1, 1, 2], ['rabbit', 2, 2, 6], ['sheep', 2, 2, 4], ['bee', 4, 1, 3]];
    case 'Cherry Grove': return [['pig', 1, 1, 2], ['rabbit', 2, 2, 6], ['bee', 4, 1, 3]];
    case 'Grove': return [['wolf', 1, 1, 1], ['rabbit', 8, 2, 3], ['fox', 8, 2, 4]];
    case 'Snowy Slopes': return [['rabbit', 4, 2, 3], ['goat', 5, 1, 3]];
    case 'Jagged Peaks': case 'Frozen Peaks': return [['goat', 5, 1, 3]];
    case 'Beach': return [['turtle', 5, 2, 5]];
    case 'Stony Peaks': case 'Snowy Beach': case 'Stony Shore': case 'Mushroom Fields': case 'Pale Garden': case 'Deep Dark': return [];
    default: return FARM;
  }
}
/** Ocean/river "water creature" and "water ambient" lists. */
export function waterSpawns(biome: string): SpawnEntry[] {
  switch (biome) {
    case 'Warm Ocean': return [['pufferfish', 15, 1, 3], ['tropical_fish', 25, 4, 8], ['squid', 10, 1, 2]];
    case 'Lukewarm Ocean': case 'Deep Lukewarm Ocean': return [['pufferfish', 5, 1, 3], ['tropical_fish', 25, 4, 8], ['dolphin', 2, 1, 2], ['squid', 10, 1, 4]];
    case 'Ocean': case 'Deep Ocean': return [['squid', 10, 1, 4], ['dolphin', 1, 1, 2]];
    case 'Cold Ocean': case 'Deep Cold Ocean': return [['squid', 3, 1, 4]];
    case 'Frozen Ocean': case 'Deep Frozen Ocean': return [['squid', 1, 1, 4]];
    case 'River': return [['squid', 2, 1, 4]];
    case 'Mangrove Swamp': return [['tropical_fish', 25, 4, 8]];
    case 'Lush Caves': return [['axolotl', 10, 4, 6], ['tropical_fish', 25, 4, 8]];
    default: return [];
  }
}
export function pickSpawn(list: SpawnEntry[], r: () => number = Math.random): SpawnEntry | null {
  const total = list.reduce((s, e) => s + e[1], 0); if (!total) return null;
  let x = r() * total; for (const e of list) if ((x -= e[1]) < 0) return e; return list[list.length - 1];
}
/** Hostile variants: husks replace 80% of desert zombies, strays 80% of skeletons under open sky in snowy biomes; 5% of zombies are zombie villagers. */
export function hostileVariant(kind: string, biome: string, open: boolean, r: () => number = Math.random): string {
  if (kind === 'zombie') { if (biome === 'Desert' && open && r() < 0.8) return 'husk'; if (r() < 0.05) return 'zombie_villager'; }
  if (kind === 'skeleton' && open && /Snowy|Ice|Frozen/.test(biome) && r() < 0.8) return 'stray';
  return kind;
}
/** Slime chunks: one in ten chunks (seeded), below y 40. */
export const slimeChunk = (cx: number, cz: number, seed: number): boolean => ((Math.imul(cx * 0x4c1906 + cx * cx * 0x5ac0db, 1) + Math.imul(cz * cz, 0x4307a7) + Math.imul(cz, 0x5f24f) ^ seed ^ 0x3ad8025f) >>> 0) % 10 === 0;
/** Wandering trader: one try per day; 25%, then 50%, then 75% after each failed day. */
export const traderChance = (fails: number): number => Math.min(0.75, 0.25 * (fails + 1));
