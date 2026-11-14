/**
 * Enchanting rules following Java Edition: experience levels, the enchantment registry with its
 * power ranges/weights/exclusivity, enchanting-table offers, anvil combining/repair/rename and the
 * grindstone. Pure data: no DOM, renderer or world access, so it runs in node checks.
 */
import type { Stack } from './blocks';

// ── Experience ───────────────────────────────────────────────────────────────────────────────────
/** Points needed to go from `level` to `level + 1`. */
export const xpToNext = (level: number): number => (level >= 30 ? 9 * level - 158 : level >= 15 ? 5 * level - 38 : 2 * level + 7);
/** Total points that make up `level` whole levels. */
export function xpForLevel(level: number): number {
  if (level <= 16) return level * level + 6 * level;
  if (level <= 31) return Math.floor(2.5 * level * level - 40.5 * level + 360);
  return Math.floor(4.5 * level * level - 162.5 * level + 2220);
}
/** Orb sizes the game splits an amount into (largest first). */
const ORB_SIZES = [2477, 1237, 617, 307, 149, 73, 37, 17, 7, 3, 1];
export function splitXp(total: number): number[] {
  const out: number[] = [];
  while (total > 0) { const s = ORB_SIZES.find((v) => v <= total)!; out.push(s); total -= s; }
  return out;
}
/** Orb texture frame for a value (0 smallest … 10 largest). */
export const orbFrame = (v: number): number => (v >= 2477 ? 10 : v >= 1237 ? 9 : v >= 617 ? 8 : v >= 307 ? 7 : v >= 149 ? 6 : v >= 73 ? 5 : v >= 37 ? 4 : v >= 17 ? 3 : v >= 7 ? 2 : v >= 3 ? 1 : 0);

// ── Item categories ──────────────────────────────────────────────────────────────────────────────
const ARMOR_PARTS = ['helmet', 'chestplate', 'leggings', 'boots'];
const part = (id: string): string => id.slice(id.lastIndexOf('_') + 1);
const isArmor = (id: string): boolean => ARMOR_PARTS.includes(part(id)) && !id.startsWith('iron_horse') || id === 'turtle_helmet';
const isSword = (id: string): boolean => id.endsWith('_sword');
const isAxe = (id: string): boolean => id.endsWith('_axe') && !id.endsWith('pickaxe');
const isMining = (id: string): boolean => /_(pickaxe|shovel|axe|hoe)$/.test(id);
const DURABLE_EXTRA = new Set(['bow', 'crossbow', 'trident', 'shears', 'flint_and_steel', 'shield', 'elytra', 'fishing_rod', 'carrot_on_a_stick', 'warped_fungus_on_a_stick', 'mace', 'brush']);
const isDurable = (id: string): boolean => isArmor(id) || isSword(id) || isMining(id) || DURABLE_EXTRA.has(id);
/** Wearable items that can carry Binding / Vanishing (pumpkins and heads too). */
const isWearable = (id: string): boolean => isArmor(id) || id === 'elytra' || id === 'carved_pumpkin' || id.endsWith('_head') || id.endsWith('_skull');

export type Category = (id: string) => boolean;
const CAT: Record<string, Category> = {
  armor: isArmor, helmet: (id) => isArmor(id) && part(id) === 'helmet', chest: (id) => isArmor(id) && part(id) === 'chestplate',
  legs: (id) => isArmor(id) && part(id) === 'leggings', boots: (id) => isArmor(id) && part(id) === 'boots',
  sword: isSword, sharp: (id) => isSword(id) || isAxe(id), mining: isMining, durable: isDurable,
  bow: (id) => id === 'bow', crossbow: (id) => id === 'crossbow', trident: (id) => id === 'trident', rod: (id) => id === 'fishing_rod',
  mace: (id) => id === 'mace', weapon: (id) => isSword(id) || isAxe(id) || id === 'mace', sword_mace: (id) => isSword(id) || id === 'mace', wearable: isWearable, vanishable: (id) => isDurable(id) || id === 'compass' || id === 'recovery_compass' || isWearable(id),
};

// ── Registry ─────────────────────────────────────────────────────────────────────────────────────
export interface EnchantDef {
  id: string; name: string; max: number; weight: number;
  /** Items the enchanting table offers it for (books aside). */
  table: Category;
  /** Items an anvil accepts it on (superset of `table`). */
  anvil: Category;
  min(l: number): number; maxPower(l: number): number;
  treasure?: boolean; curse?: boolean;
  /** Mutually exclusive group(s). */
  group?: string[];
}
const E: EnchantDef[] = [];
function def(id: string, name: string, max: number, weight: number, table: string, min: (l: number) => number, span: (l: number) => number, o: { anvil?: string; treasure?: boolean; curse?: boolean; group?: string[] } = {}): void {
  E.push({ id, name, max, weight, table: CAT[table], anvil: CAT[o.anvil ?? table], min, maxPower: (l) => span(l), treasure: o.treasure, curse: o.curse, group: o.group });
}
const lin = (base: number, per: number) => (l: number): number => base + (l - 1) * per;
const plus = (base: number, per: number, extra: number) => (l: number): number => base + (l - 1) * per + extra;
// Armor
def('protection', 'Protection', 4, 10, 'armor', lin(1, 11), plus(1, 11, 11), { group: ['protection'] });
def('fire_protection', 'Fire Protection', 4, 5, 'armor', lin(10, 8), plus(10, 8, 8), { group: ['protection'] });
def('feather_falling', 'Feather Falling', 4, 5, 'boots', lin(5, 6), plus(5, 6, 6));
def('blast_protection', 'Blast Protection', 4, 2, 'armor', lin(5, 8), plus(5, 8, 8), { group: ['protection'] });
def('projectile_protection', 'Projectile Protection', 4, 5, 'armor', lin(3, 6), plus(3, 6, 6), { group: ['protection'] });
def('respiration', 'Respiration', 3, 2, 'helmet', (l) => 10 * l, (l) => 10 * l + 30);
def('aqua_affinity', 'Aqua Affinity', 1, 2, 'helmet', () => 1, () => 41);
def('thorns', 'Thorns', 3, 1, 'chest', lin(10, 20), plus(10, 20, 50), { anvil: 'armor' });
def('depth_strider', 'Depth Strider', 3, 2, 'boots', (l) => 10 * l, (l) => 10 * l + 15, { group: ['boots_water'] });
def('frost_walker', 'Frost Walker', 2, 2, 'boots', (l) => 10 * l, (l) => 10 * l + 15, { treasure: true, group: ['boots_water'] });
def('binding_curse', 'Curse of Binding', 1, 1, 'wearable', () => 25, () => 50, { treasure: true, curse: true });
def('soul_speed', 'Soul Speed', 3, 1, 'boots', (l) => 10 * l, (l) => 10 * l + 15, { treasure: true });
def('swift_sneak', 'Swift Sneak', 3, 1, 'legs', (l) => 25 * l, (l) => 25 * l + 50, { treasure: true });
// Melee
def('sharpness', 'Sharpness', 5, 10, 'sword', lin(1, 11), plus(1, 11, 20), { anvil: 'sharp', group: ['damage'] });
def('smite', 'Smite', 5, 5, 'sword', lin(5, 8), plus(5, 8, 20), { anvil: 'weapon', group: ['damage'] });
def('bane_of_arthropods', 'Bane of Arthropods', 5, 5, 'sword', lin(5, 8), plus(5, 8, 20), { anvil: 'weapon', group: ['damage'] });
def('knockback', 'Knockback', 2, 5, 'sword', lin(5, 20), plus(5, 20, 50));
def('fire_aspect', 'Fire Aspect', 2, 2, 'sword', lin(10, 20), plus(10, 20, 50), { anvil: 'sword_mace' });
def('looting', 'Looting', 3, 2, 'sword', lin(15, 9), plus(15, 9, 50));
def('sweeping_edge', 'Sweeping Edge', 3, 2, 'sword', lin(5, 9), plus(5, 9, 15));
// Tools
def('efficiency', 'Efficiency', 5, 10, 'mining', lin(1, 10), plus(1, 10, 50), { anvil: 'mining' });
def('silk_touch', 'Silk Touch', 1, 1, 'mining', () => 15, () => 65, { group: ['loot_block'] });
def('unbreaking', 'Unbreaking', 3, 5, 'durable', lin(5, 8), plus(5, 8, 50));
def('fortune', 'Fortune', 3, 2, 'mining', lin(15, 9), plus(15, 9, 50), { group: ['loot_block'] });
// Bows, crossbows, tridents, rods, maces
def('power', 'Power', 5, 10, 'bow', lin(1, 10), plus(1, 10, 15));
def('punch', 'Punch', 2, 2, 'bow', lin(12, 20), plus(12, 20, 25));
def('flame', 'Flame', 1, 2, 'bow', () => 20, () => 50);
def('infinity', 'Infinity', 1, 1, 'bow', () => 20, () => 50, { group: ['infinite'] });
def('luck_of_the_sea', 'Luck of the Sea', 3, 2, 'rod', lin(15, 9), plus(15, 9, 50));
def('lure', 'Lure', 3, 2, 'rod', lin(15, 9), plus(15, 9, 50));
def('loyalty', 'Loyalty', 3, 5, 'trident', lin(12, 7), () => 50, { group: ['riptide'] });
def('impaling', 'Impaling', 5, 2, 'trident', lin(1, 8), plus(1, 8, 20));
def('riptide', 'Riptide', 3, 2, 'trident', lin(17, 7), () => 50, { group: ['riptide', 'riptide_channel'] });
def('channeling', 'Channeling', 1, 1, 'trident', () => 25, () => 50, { group: ['riptide_channel'] });
def('multishot', 'Multishot', 1, 2, 'crossbow', () => 20, () => 50, { group: ['crossbow'] });
def('quick_charge', 'Quick Charge', 3, 5, 'crossbow', lin(12, 20), () => 50);
def('piercing', 'Piercing', 4, 10, 'crossbow', lin(1, 10), () => 50, { group: ['crossbow'] });
def('density', 'Density', 5, 5, 'mace', lin(5, 8), plus(5, 8, 20), { group: ['damage'] });
def('breach', 'Breach', 4, 2, 'mace', lin(15, 9), plus(15, 9, 50), { group: ['damage'] });
def('wind_burst', 'Wind Burst', 3, 2, 'mace', lin(15, 9), plus(15, 9, 50), { treasure: true });
def('mending', 'Mending', 1, 2, 'durable', () => 25, () => 75, { treasure: true, group: ['infinite'] });
def('vanishing_curse', 'Curse of Vanishing', 1, 1, 'vanishable', () => 25, () => 50, { treasure: true, curse: true });

export const ENCHANTS: Record<string, EnchantDef> = Object.fromEntries(E.map((e) => [e.id, e]));
export const ENCHANT_IDS = E.map((e) => e.id);

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const roman = (n: number): string => ROMAN[n] ?? String(n);
/** "Sharpness V"; single-level enchantments omit the numeral. */
export function enchantLabel(id: string, level: number): string { const e = ENCHANTS[id]; if (!e) return id; return e.max === 1 && level === 1 ? e.name : `${e.name} ${roman(level)}`; }

/** Applied enchantments of a stack (books store them the same way). */
export const enchantsOf = (s: Stack | null | undefined): Record<string, number> => s?.e ?? {};
export const levelOf = (s: Stack | null | undefined, id: string): number => s?.e?.[id] ?? 0;
export const compatible = (a: string, b: string): boolean => a !== b && !(ENCHANTS[a]?.group?.some((g) => ENCHANTS[b]?.group?.includes(g)));

/** Table enchantability per material/item (0 = not enchantable at the table). */
export function enchantability(id: string): number {
  if (id === 'book') return 1;
  if (id === 'bow' || id === 'crossbow' || id === 'trident' || id === 'fishing_rod') return 1;
  if (id === 'mace') return 15;
  if (isArmor(id)) {
    if (id === 'turtle_helmet') return 9;
    const m = id.slice(0, id.lastIndexOf('_'));
    return ({ leather: 15, chainmail: 12, iron: 9, golden: 25, diamond: 10, netherite: 15 } as Record<string, number>)[m] ?? 0;
  }
  if (isSword(id) || isMining(id)) {
    const m = id.slice(0, id.lastIndexOf('_'));
    return ({ wooden: 15, stone: 5, iron: 14, golden: 22, diamond: 10, netherite: 15 } as Record<string, number>)[m] ?? 0;
  }
  return 0;
}

// ── Seeded randomness (the enchanting seed makes offers stable until you enchant) ───────────────
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const randInt = (r: () => number, n: number): number => Math.floor(r() * n);
function weighted<T extends { weight: number }>(r: () => number, list: T[]): T | null {
  const total = list.reduce((s, e) => s + e.weight, 0); if (total <= 0) return null;
  let pick = randInt(r, total);
  for (const e of list) { pick -= e.weight; if (pick < 0) return e; }
  return list[list.length - 1];
}

// ── Enchanting table ─────────────────────────────────────────────────────────────────────────────
/** Offsets of bookshelves a table can use (a hollow 5×5 ring, two blocks tall). */
export const SHELF_OFFSETS: [number, number, number][] = [];
for (let y = 0; y <= 1; y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) if (Math.abs(x) === 2 || Math.abs(z) === 2) SHELF_OFFSETS.push([x, y, z]);

/** Level costs of the three buttons for a given bookshelf count (0 = disabled). */
export function tableCosts(seed: number, shelves: number, item: string): [number, number, number] {
  if (!enchantability(item)) return [0, 0, 0];
  const b = Math.min(15, shelves), r = seeded(seed);
  const costs = [0, 1, 2].map((slot) => {
    const base = randInt(r, 8) + 1 + (b >> 1) + randInt(r, b + 1);
    const c = slot === 0 ? Math.max(Math.floor(base / 3), 1) : slot === 1 ? Math.floor(base * 2 / 3) + 1 : Math.max(base, b * 2);
    return c < slot + 1 ? 0 : c;
  });
  return costs as [number, number, number];
}
/** Enchantments rolled for an item at a level (the core of the table and loot "enchant with levels"). */
export function selectEnchants(r: () => number, item: string, level: number, treasure = false, allowed?: ReadonlySet<string>): Record<string, number> {
  const ench = enchantability(item);
  if (!ench) return {};
  let L = level + 1 + randInt(r, Math.floor(ench / 4) + 1) + randInt(r, Math.floor(ench / 4) + 1);
  L = Math.max(1, Math.round(L * (1 + (r() + r() - 1) * 0.15)));
  const book = item === 'book';
  const available = (lv: number): { id: string; level: number; weight: number }[] => {
    const out: { id: string; level: number; weight: number }[] = [];
    for (const e of E) {
      if ((allowed && !allowed.has(e.id)) || (e.treasure && !treasure) || (!book && !(treasure ? e.anvil(item) : e.table(item)))) continue;
      for (let l = e.max; l >= 1; l--) if (lv >= e.min(l) && lv <= e.maxPower(l)) { out.push({ id: e.id, level: l, weight: e.weight }); break; }
    }
    return out;
  };
  let pool = available(L);
  const result: Record<string, number> = {};
  const first = weighted(r, pool);
  if (!first) return result;
  result[first.id] = first.level;
  while (randInt(r, 50) <= L) {
    pool = pool.filter((p) => Object.keys(result).every((k) => compatible(k, p.id)));
    if (!pool.length) break;
    const next = weighted(r, pool)!;
    result[next.id] = next.level;
    L = Math.floor(L / 2);
  }
  return result;
}
export type TableOffer = { cost: number; clue: string | null; clueLevel: number; enchants: Record<string, number> };
/** The three offers shown for an item, given the player's enchanting seed and nearby bookshelves. */
export function tableOffers(seed: number, shelves: number, item: string): TableOffer[] {
  const costs = tableCosts(seed, shelves, item);
  return costs.map((cost, slot) => {
    if (!cost) return { cost: 0, clue: null, clueLevel: 0, enchants: {} };
    const enchants = selectEnchants(seeded(seed + slot * 7919), item, cost);
    const ids = Object.keys(enchants);
    if (!ids.length) return { cost: 0, clue: null, clueLevel: 0, enchants };
    const clue = ids[Math.floor(seeded(seed ^ (slot + 1) * 2654435761)() * ids.length)];
    return { cost, clue, clueLevel: enchants[clue], enchants };
  });
}
/** Apply a table offer: books turn into enchanted books. */
export function applyOffer(item: Stack, offer: TableOffer): Stack {
  return item.id === 'book' ? { id: 'enchanted_book', n: 1, e: { ...offer.enchants } } : { ...item, e: { ...enchantsOf(item), ...offer.enchants } };
}

// ── Loot helpers ─────────────────────────────────────────────────────────────────────────────────
/** "enchant_randomly": one random applicable enchantment (treasure included) at a random level. */
export function enchantRandomly(r: () => number, s: Stack): Stack {
  const book = s.id === 'book' || s.id === 'enchanted_book';
  const pool = E.filter((e) => book || e.anvil(s.id));
  if (!pool.length) return s;
  const e = pool[randInt(r, pool.length)], level = 1 + randInt(r, e.max);
  return book ? { id: 'enchanted_book', n: 1, e: { [e.id]: level } } : { ...s, e: { ...enchantsOf(s), [e.id]: level } };
}
/** "enchant_with_levels": a table roll at a chosen level, optionally allowing treasure. */
export function enchantWithLevels(r: () => number, s: Stack, level: number, treasure: boolean): Stack {
  const e = selectEnchants(r, s.id === 'enchanted_book' ? 'book' : s.id, level, treasure);
  if (!Object.keys(e).length) return s;
  return s.id === 'book' || s.id === 'enchanted_book' ? { id: 'enchanted_book', n: 1, e } : { ...s, e: { ...enchantsOf(s), ...e } };
}

// ── Anvil ────────────────────────────────────────────────────────────────────────────────────────
/** Repair material for an item (anvil "units" restore 25% each). */
export function repairMaterial(id: string): string | null {
  if (id === 'elytra') return 'phantom_membrane';
  if (id === 'turtle_helmet') return 'scute';
  if (id === 'shield') return '#planks';
  if (id === 'mace') return 'breeze_rod';
  const m = id.slice(0, Math.max(0, id.lastIndexOf('_')));
  return ({ wooden: '#planks', stone: '#stone', iron: 'iron_ingot', chainmail: 'iron_ingot', golden: 'gold_ingot', diamond: 'diamond', netherite: 'netherite_ingot', leather: 'leather' } as Record<string, string>)[m] ?? null;
}
const STONE_REPAIR = new Set(['cobblestone', 'cobbled_deepslate', 'blackstone']);
const matches = (mat: string, id: string): boolean => mat === '#planks' ? id.endsWith('_planks') : mat === '#stone' ? STONE_REPAIR.has(id) : mat === id;
/** Anvil cost multiplier by rarity weight (halved when the sacrifice is a book). */
const anvilMultiplier = (e: EnchantDef, book: boolean): number => { const m = e.weight >= 10 ? 1 : e.weight >= 5 ? 2 : e.weight >= 2 ? 4 : 8; return book ? Math.max(1, m / 2) : m; };
/** Prior-work penalty after one more anvil operation. */
export const nextRepairCost = (r: number): number => r * 2 + 1;

export type AnvilResult = { out: Stack | null; cost: number; tooExpensive: boolean; used: number };
/**
 * Combine `left` with `right` (sacrifice, material or book) and an optional new name.
 * `durability(id)` returns max durability (0 = not damageable). `used` is how many of `right` are consumed.
 */
export function anvil(left: Stack | null, right: Stack | null, name: string | undefined, creative: boolean, durability: (id: string) => number): AnvilResult {
  const none: AnvilResult = { out: null, cost: 0, tooExpensive: false, used: 0 };
  if (!left) return none;
  const out: Stack = { ...left, e: left.e ? { ...left.e } : undefined };
  let cost = 0, used = 0, renameCost = 0;
  const penalty = (left.r ?? 0) + (right?.r ?? 0);
  const max = durability(left.id);
  if (right) {
    const mat = repairMaterial(left.id);
    if (max && mat && matches(mat, right.id)) {
      // Material repair: each unit restores a quarter of max durability.
      let d = left.d ?? 0;
      if (d <= 0) return none;
      const per = Math.floor(max / 4);
      while (d > 0 && used < right.n) { d = Math.max(0, d - per); used++; cost++; }
      out.d = d || undefined;
    } else {
      const book = right.id === 'enchanted_book';
      if (!book && right.id !== left.id) return none;
      if (!book && !max && !(left.id === 'enchanted_book')) return none;
      used = 1;
      if (!book && max && (left.d ?? 0) > 0) {
        const remain = max - (left.d ?? 0) + (max - (right.d ?? 0)) + Math.floor(max * 12 / 100);
        const d = Math.max(0, max - remain); out.d = d || undefined; cost += 2;
      }
      let anyApplied = false, anyRejected = false;
      const result = { ...enchantsOf(left) };
      for (const [id, lvl] of Object.entries(enchantsOf(right))) {
        const e = ENCHANTS[id]; if (!e) continue;
        let ok = creative || left.id === 'enchanted_book' || e.anvil(left.id);
        for (const other of Object.keys(result)) if (other !== id && !compatible(other, id)) { ok = false; cost += 1; break; }
        if (!ok) { anyRejected = true; continue; }
        anyApplied = true;
        const cur = result[id] ?? 0, level = Math.min(e.max, cur === lvl ? lvl + 1 : Math.max(cur, lvl));
        result[id] = level;
        cost += anvilMultiplier(e, book) * level;
      }
      if (!anyApplied && anyRejected) return none;
      if (!anyApplied && book) return none;
      out.e = Object.keys(result).length ? result : undefined;
    }
  }
  const wanted = name?.trim() ?? '';
  if (wanted && wanted !== (left.name ?? '')) { renameCost = 1; cost += 1; out.name = wanted.slice(0, 50); }
  else if (!wanted && left.name) { renameCost = 1; cost += 1; delete out.name; }
  if (!right && !renameCost) return none;
  let total = cost + penalty;
  if (renameCost && renameCost === cost && total >= 40) total = 39;
  if (cost <= 0) return none;
  // Prior work grows unless the operation was only a rename.
  out.r = renameCost === cost && cost > 0 ? (left.r ?? 0) : nextRepairCost(Math.max(left.r ?? 0, right?.r ?? 0));
  if (!out.e) delete out.e; if (out.d === undefined) delete out.d; if (!out.r) delete out.r;
  if (total >= 40 && !creative) return { out: null, cost: total, tooExpensive: true, used: 0 };
  return { out, cost: total, tooExpensive: false, used: used || (right ? 1 : 0) };
}

// ── Grindstone ───────────────────────────────────────────────────────────────────────────────────
export type GrindResult = { out: Stack | null; xp: number };
/** Remove non-curse enchantments (returning experience) or merge two of the same item. `rng` decides the XP roll. */
export function grind(a: Stack | null, b: Stack | null, durability: (id: string) => number, rng: () => number = Math.random): GrindResult {
  if (!a && !b) return { out: null, xp: 0 };
  if (a && b && a.id !== b.id) return { out: null, xp: 0 };
  const src = (a ?? b)!, max = durability(src.id);
  if (a && b && !max) return { out: null, xp: 0 };
  if (!(a && b) && !src.e && src.id !== 'enchanted_book') return { out: null, xp: 0 };
  let removed = 0;
  const curses: Record<string, number> = {};
  for (const s of [a, b]) for (const [id, l] of Object.entries(enchantsOf(s))) { const e = ENCHANTS[id]; if (!e) continue; if (e.curse) curses[id] = Math.max(curses[id] ?? 0, l); else removed += e.min(l); }
  let out: Stack;
  if (src.id === 'enchanted_book' && !(a && b)) out = Object.keys(curses).length ? { id: 'enchanted_book', n: 1, e: curses } : { id: 'book', n: 1 };
  else {
    out = { id: src.id, n: 1 };
    if (a && b && max) { const remain = (max - (a.d ?? 0)) + (max - (b.d ?? 0)) + Math.floor(max * 5 / 100); const d = Math.max(0, max - remain); if (d) out.d = d; }
    else if (src.d) out.d = src.d;
    if (Object.keys(curses).length) out.e = curses;
    if (src.name && !(a && b)) out.name = src.name;
  }
  const xp = removed > 0 ? Math.ceil(removed / 2) + Math.floor(rng() * (removed - Math.ceil(removed / 2) + 1)) : 0;
  return { out, xp };
}

// ── Effects used by gameplay ─────────────────────────────────────────────────────────────────────
export const UNDEAD = new Set(['zombie', 'skeleton', 'wither_skeleton', 'zombified_piglin', 'husk', 'stray', 'drowned', 'phantom', 'wither', 'zoglin', 'skeleton_horse', 'zombie_villager', 'bogged']);
export const ARTHROPODS = new Set(['spider', 'cave_spider', 'silverfish', 'endermite', 'bee']);
/** Impaling targets (Java: water animals and guardians, not drowned). */
export const AQUATIC = new Set(['cod', 'salmon', 'pufferfish', 'tropical_fish', 'squid', 'glow_squid', 'dolphin', 'turtle', 'axolotl', 'guardian', 'elder_guardian']);
/** Extra melee damage from the held weapon's enchantments against a mob kind. */
export function bonusDamage(s: Stack | null, kind: string): number {
  const sharp = levelOf(s, 'sharpness'), smite = levelOf(s, 'smite'), bane = levelOf(s, 'bane_of_arthropods');
  let d = sharp ? 0.5 * sharp + 0.5 : 0;
  if (smite && UNDEAD.has(kind)) d += 2.5 * smite;
  if (bane && ARTHROPODS.has(kind)) d += 2.5 * bane;
  const imp = levelOf(s, 'impaling'); if (imp && AQUATIC.has(kind)) d += 2.5 * imp;
  return d;
}
/** Protection "EPF" from worn armor for a damage cause, capped at 20 (each point = 4% reduction). */
const FIRE_CAUSES = new Set(['fire', 'lava', 'magma', 'blaze']), PROJECTILE_CAUSES = new Set(['skeleton', 'pillager', 'blaze', 'arrow']);
const BYPASS = new Set(['void', 'starve', 'kill']);
export function protectionFactor(armor: (Stack | null)[], cause: string): number {
  if (BYPASS.has(cause)) return 0;
  let epf = 0;
  for (const s of armor) {
    if (!s?.e) continue;
    epf += levelOf(s, 'protection');
    if (FIRE_CAUSES.has(cause)) epf += 2 * levelOf(s, 'fire_protection');
    if (cause === 'explosion') epf += 2 * levelOf(s, 'blast_protection');
    if (PROJECTILE_CAUSES.has(cause)) epf += 2 * levelOf(s, 'projectile_protection');
    if (cause === 'fall' || cause === 'pearl') epf += 3 * levelOf(s, 'feather_falling');
  }
  return Math.min(20, epf);
}
/** Unbreaking: does this use actually cost durability? Armor ignores 60% of the protection chance. */
export function wears(s: Stack, armor: boolean, r: () => number = Math.random): boolean {
  const u = levelOf(s, 'unbreaking');
  if (!u) return true;
  if (armor) return !(r() < 0.6 && Math.floor(r() * (u + 1)) > 0);
  return Math.floor(r() * (u + 1)) === 0;
}
/** Fortune multiplier for "ore" style drops: max(0, rand(fortune + 2) - 1) + 1. */
export const fortuneOre = (fortune: number, r: () => number = Math.random): number => Math.max(0, Math.floor(r() * (fortune + 2)) - 1) + 1;
/** Rarity-coloured display name class: enchanted items are "rare" (aqua), books "uncommon" (yellow). */
export function rarity(s: Stack): 'common' | 'uncommon' | 'rare' | 'epic' {
  const base: Record<string, 'common' | 'uncommon' | 'rare' | 'epic'> = { enchanted_book: 'uncommon', experience_bottle: 'uncommon', golden_apple: 'rare', enchanted_golden_apple: 'epic', dragon_egg: 'epic', elytra: 'uncommon', heart_of_the_sea: 'uncommon', nether_star: 'uncommon', totem_of_undying: 'uncommon', end_crystal: 'rare', beacon: 'rare', trident: 'rare', mace: 'epic' };
  const r = base[s.id] ?? 'common';
  if (!s.e || s.id === 'enchanted_book') return r;
  return r === 'common' || r === 'uncommon' ? 'rare' : 'epic';
}
/** XP dropped by ores when mined without Silk Touch. */
export const ORE_XP: Record<string, [number, number]> = {
  coal_ore: [0, 2], deepslate_coal_ore: [0, 2], diamond_ore: [3, 7], deepslate_diamond_ore: [3, 7], emerald_ore: [3, 7], deepslate_emerald_ore: [3, 7],
  lapis_ore: [2, 5], deepslate_lapis_ore: [2, 5], redstone_ore: [1, 5], deepslate_redstone_ore: [1, 5], nether_quartz_ore: [2, 5], nether_gold_ore: [0, 1], spawner: [15, 43], sculk: [1, 1], sculk_catalyst: [5, 5], sculk_shrieker: [5, 5], sculk_sensor: [5, 5],
};
/** Furnace experience per item smelted. */
export const SMELT_XP: Record<string, number> = {
  iron_ingot: 0.7, gold_ingot: 1, copper_ingot: 0.7, diamond: 1, emerald: 1, lapis: 0.2, redstone: 0.3, coal: 0.1, quartz: 0.2, netherite_scrap: 2,
  cooked_porkchop: 0.35, cooked_beef: 0.35, cooked_chicken: 0.35, cooked_mutton: 0.35, cooked_rabbit: 0.35, cooked_cod: 0.35, cooked_salmon: 0.35, baked_potato: 0.35, dried_kelp: 0.1,
  stone: 0.1, smooth_stone: 0.1, glass: 0.1, charcoal: 0.15, brick: 0.3, nether_brick: 0.1, terracotta: 0.35, green_dye: 1, lime_dye: 0.1, sponge: 0.15, popped_chorus_fruit: 0.1, cracked_stone_bricks: 0.1, deepslate: 0.1, smooth_sandstone: 0.1, smooth_quartz: 0.1,
};
/** Mob kill experience (only when the player was involved). */
export function mobXp(kind: string, r: () => number = Math.random): number {
  const fixed: Record<string, number> = { blaze: 10, guardian: 10, evoker: 10, ender_dragon: 500, villager: 0, magma_cube: 4, shulker: 5 };
  if (kind in fixed) return fixed[kind];
  if (kind === 'wandering_trader') return 0;
  if (['pig', 'cow', 'sheep', 'chicken', 'cod', 'salmon', 'rabbit', 'wolf', 'cat', 'ocelot', 'fox', 'parrot', 'bat', 'bee', 'horse', 'donkey', 'mule', 'llama', 'trader_llama', 'polar_bear', 'panda', 'goat',
    'squid', 'dolphin', 'turtle', 'axolotl', 'frog', 'tadpole', 'pufferfish', 'tropical_fish', 'camel', 'armadillo'].includes(kind)) return 1 + Math.floor(r() * 3);
  return 5;
}
