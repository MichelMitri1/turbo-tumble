/** Loot tables for generated chests. Pure: (table, rng) → 27 slots. */
import type { Stack } from './blocks';

export type Slot = Stack | null;
type Entry = [string, number, number, number]; // id, weight, min, max
type Table = { rolls: [number, number]; entries: Entry[] }[];
const T: Record<string, Table> = {
  dungeon: [
    { rolls: [1, 3], entries: [['saddle', 20, 1, 1], ['golden_apple', 15, 1, 1], ['name_tag', 20, 1, 1], ['music_disc', 0, 1, 1], ['iron_horse_armor', 0, 1, 1], ['enchanted_book', 10, 1, 1]] },
    { rolls: [1, 4], entries: [['iron_ingot', 10, 1, 4], ['bucket', 10, 1, 1], ['redstone', 15, 1, 4], ['coal', 15, 1, 4], ['melon_seeds', 10, 2, 4], ['pumpkin_seeds', 10, 2, 4], ['wheat_seeds', 10, 2, 4], ['beetroot_seeds', 10, 2, 4]] },
    { rolls: [3, 3], entries: [['bone', 10, 1, 8], ['gunpowder', 10, 1, 8], ['rotten_flesh', 10, 1, 8], ['string', 10, 1, 8]] },
  ],
  mineshaft: [
    { rolls: [1, 1], entries: [['golden_apple', 20, 1, 1], ['name_tag', 30, 1, 1], ['enchanted_book', 10, 1, 1], ['iron_pickaxe', 5, 1, 1], ['map', 5, 1, 1]] },
    { rolls: [2, 4], entries: [['iron_ingot', 10, 1, 5], ['gold_ingot', 5, 1, 3], ['redstone', 5, 4, 9], ['lapis', 5, 4, 9], ['diamond', 3, 1, 2], ['coal', 10, 3, 8], ['bread', 15, 1, 3], ['melon_seeds', 10, 2, 4], ['pumpkin_seeds', 10, 2, 4], ['beetroot_seeds', 10, 2, 4]] },
    { rolls: [3, 3], entries: [['rail', 20, 4, 8], ['torch', 15, 1, 16], ['oak_planks', 10, 1, 8]] },
  ],
  stronghold_corridor: [{ rolls: [2, 3], entries: [['ender_pearl', 10, 1, 1], ['emerald', 2, 1, 3], ['diamond', 3, 1, 3], ['iron_ingot', 10, 1, 5], ['gold_ingot', 5, 1, 3], ['redstone', 5, 4, 9], ['bread', 15, 1, 3], ['apple', 15, 1, 3], ['iron_pickaxe', 5, 1, 1], ['iron_sword', 5, 1, 1], ['iron_chestplate', 5, 1, 1], ['iron_helmet', 5, 1, 1], ['golden_apple', 1, 1, 1], ['saddle', 1, 1, 1], ['enchanted_book', 6, 1, 1]] }],
  stronghold_library: [{ rolls: [2, 10], entries: [['book', 20, 1, 3], ['paper', 20, 2, 7], ['map', 1, 1, 1], ['compass', 1, 1, 1], ['enchanted_book', 10, 1, 5]] }],
  desert_pyramid: [
    { rolls: [2, 4], entries: [['diamond', 5, 1, 3], ['iron_ingot', 15, 1, 5], ['gold_ingot', 15, 2, 7], ['emerald', 15, 1, 3], ['bone', 25, 4, 6], ['spider_eye', 25, 1, 3], ['rotten_flesh', 25, 3, 7], ['saddle', 20, 1, 1], ['iron_horse_armor', 0, 1, 1], ['enchanted_book', 20, 1, 1], ['golden_apple', 20, 1, 1]] },
    { rolls: [4, 4], entries: [['bone', 10, 1, 8], ['gunpowder', 10, 1, 8], ['rotten_flesh', 10, 1, 8], ['string', 10, 1, 8], ['sand', 10, 1, 8]] },
  ],
  jungle_temple: [{ rolls: [2, 6], entries: [['diamond', 3, 1, 3], ['iron_ingot', 10, 1, 5], ['gold_ingot', 15, 2, 7], ['bamboo_item', 15, 1, 3], ['emerald', 2, 1, 3], ['bone', 20, 4, 6], ['rotten_flesh', 16, 3, 7], ['saddle', 3, 1, 1], ['enchanted_book', 1, 1, 1]] }],
  igloo: [{ rolls: [2, 8], entries: [['apple', 15, 1, 3], ['coal', 15, 1, 4], ['gold_nugget', 10, 1, 3], ['stone_axe', 2, 1, 1], ['rotten_flesh', 10, 1, 1], ['emerald', 1, 1, 1], ['wheat', 10, 2, 3]] }, { rolls: [1, 1], entries: [['golden_apple', 1, 1, 1]] }],
  village_house: [{ rolls: [3, 8], entries: [['dandelion', 2, 1, 1], ['poppy', 1, 1, 1], ['potato', 10, 1, 7], ['bread', 10, 1, 4], ['apple', 10, 1, 5], ['book', 1, 1, 1], ['feather', 1, 1, 1], ['emerald', 2, 1, 4], ['oak_sapling', 5, 1, 2], ['wheat_seeds', 5, 1, 3]] }],
  village_desert: [{ rolls: [3, 8], entries: [['clay_ball', 1, 1, 1], ['green_dye', 1, 1, 1], ['cactus', 10, 1, 4], ['dead_bush', 2, 1, 1], ['emerald', 1, 1, 3], ['bread', 10, 1, 4], ['book', 1, 1, 1], ['cut_sandstone', 5, 1, 3]] }],
  village_savanna: [{ rolls: [3, 8], entries: [['gold_nugget', 1, 1, 3], ['tall_grass_double', 5, 1, 1], ['wheat', 10, 1, 7], ['emerald', 2, 1, 4], ['acacia_sapling', 10, 1, 2], ['saddle', 1, 1, 1], ['bread', 10, 1, 4], ['bucket', 1, 1, 1]] }],
  village_taiga: [{ rolls: [3, 8], entries: [['iron_nugget', 1, 1, 5], ['fern', 2, 1, 1], ['large_fern_double', 2, 1, 1], ['potato', 10, 1, 7], ['sweet_berries', 5, 1, 7], ['bread', 10, 1, 4], ['spruce_sapling', 5, 1, 5], ['spruce_log', 10, 1, 5], ['emerald', 2, 1, 4], ['iron_axe', 1, 1, 1]] }],
  village_snowy: [{ rolls: [3, 8], entries: [['blue_ice', 1, 1, 1], ['snow_block', 4, 1, 1], ['potato', 10, 1, 7], ['bread', 10, 1, 4], ['beetroot_seeds', 5, 1, 5], ['beetroot', 5, 1, 3], ['coal', 5, 1, 4], ['emerald', 1, 1, 4], ['furnace', 1, 1, 1], ['snow', 3, 1, 3]] }],
  village_blacksmith: [{ rolls: [3, 8], entries: [['diamond', 3, 1, 3], ['iron_ingot', 10, 1, 5], ['gold_ingot', 5, 1, 3], ['bread', 15, 1, 3], ['apple', 15, 1, 3], ['iron_pickaxe', 5, 1, 1], ['iron_sword', 5, 1, 1], ['iron_chestplate', 5, 1, 1], ['iron_helmet', 5, 1, 1], ['iron_leggings', 5, 1, 1], ['iron_boots', 5, 1, 1], ['obsidian', 5, 3, 7], ['oak_sapling', 5, 3, 7], ['saddle', 3, 1, 1]] }],
  pillager_outpost: [{ rolls: [2, 3], entries: [['crossbow', 1, 1, 1], ['wheat', 7, 3, 5], ['potato', 5, 2, 5], ['carrot', 5, 3, 5], ['dark_oak_log', 10, 2, 3], ['experience_bottle', 7, 1, 1], ['string', 4, 1, 6], ['arrow', 4, 2, 7], ['tripwire_hook', 0, 1, 1], ['iron_ingot', 3, 1, 3], ['enchanted_book', 1, 1, 1], ['goat_horn', 0, 1, 1]] }],
  woodland_mansion: [{ rolls: [1, 3], entries: [['lead', 20, 1, 1], ['golden_apple', 15, 1, 1], ['name_tag', 20, 1, 1], ['chainmail_chestplate', 10, 1, 1], ['diamond_chestplate', 15, 1, 1], ['enchanted_book', 10, 1, 1]] }, { rolls: [1, 4], entries: [['iron_ingot', 10, 1, 4], ['gold_ingot', 5, 1, 4], ['bread', 20, 1, 1], ['wheat', 20, 1, 4], ['bucket', 10, 1, 1], ['redstone', 15, 1, 4], ['coal', 15, 1, 4], ['melon_seeds', 10, 2, 4], ['pumpkin_seeds', 10, 2, 4], ['beetroot_seeds', 10, 2, 4]] }, { rolls: [3, 3], entries: [['bone', 10, 1, 8], ['gunpowder', 10, 1, 8], ['rotten_flesh', 10, 1, 8], ['string', 10, 1, 8]] }],
  shipwreck_treasure: [{ rolls: [3, 6], entries: [['iron_ingot', 90, 1, 5], ['gold_ingot', 10, 1, 5], ['emerald', 40, 1, 5], ['diamond', 5, 1, 1], ['experience_bottle', 5, 1, 1]] }, { rolls: [2, 5], entries: [['iron_nugget', 50, 1, 10], ['gold_nugget', 10, 1, 10], ['lapis', 20, 1, 10]] }],
  shipwreck_supply: [{ rolls: [3, 10], entries: [['paper', 8, 1, 12], ['potato', 7, 2, 6], ['moss_block', 7, 1, 4], ['carrot', 7, 4, 8], ['wheat', 7, 8, 21], ['coal', 6, 2, 8], ['rotten_flesh', 5, 5, 24], ['pumpkin', 2, 1, 3], ['bamboo_item', 2, 1, 3], ['gunpowder', 3, 1, 5], ['tnt', 1, 1, 2], ['leather_helmet', 3, 1, 1], ['leather_chestplate', 3, 1, 1]] }],
  shipwreck_map: [{ rolls: [1, 1], entries: [['map', 1, 1, 1]] }, { rolls: [3, 3], entries: [['compass', 1, 1, 1], ['map', 1, 1, 1], ['clock', 1, 1, 1], ['paper', 20, 1, 10], ['feather', 10, 1, 5], ['book', 5, 1, 5]] }],
  buried_treasure: [{ rolls: [1, 1], entries: [['heart_of_the_sea', 1, 1, 1]] }, { rolls: [5, 8], entries: [['iron_ingot', 20, 1, 4], ['gold_ingot', 10, 1, 4], ['tnt', 5, 1, 2]] }, { rolls: [1, 3], entries: [['emerald', 5, 4, 8], ['diamond', 5, 1, 2], ['prismarine_crystals', 5, 1, 5]] }, { rolls: [0, 1], entries: [['leather_chestplate', 1, 1, 1], ['iron_sword', 1, 1, 1]] }, { rolls: [2, 2], entries: [['cooked_cod', 1, 2, 4], ['cooked_salmon', 1, 2, 4]] }],
  underwater_ruin: [{ rolls: [2, 8], entries: [['coal', 10, 1, 4], ['gold_nugget', 10, 1, 3], ['emerald', 1, 1, 1], ['wheat', 10, 2, 3]] }, { rolls: [1, 1], entries: [['golden_apple', 1, 1, 1], ['enchanted_book', 5, 1, 1], ['leather_chestplate', 1, 1, 1], ['golden_helmet', 1, 1, 1], ['fishing_rod', 0, 1, 1], ['map', 5, 1, 1]] }],
  ruined_portal: [{ rolls: [4, 8], entries: [['obsidian', 40, 1, 2], ['flint', 40, 1, 4], ['iron_nugget', 40, 9, 18], ['flint_and_steel', 40, 1, 1], ['fire_charge', 40, 1, 1], ['golden_apple', 15, 1, 1], ['gold_nugget', 15, 4, 24], ['golden_sword', 15, 1, 1], ['golden_axe', 15, 1, 1], ['golden_hoe', 15, 1, 1], ['golden_shovel', 15, 1, 1], ['golden_pickaxe', 15, 1, 1], ['golden_boots', 15, 1, 1], ['golden_chestplate', 15, 1, 1], ['golden_helmet', 15, 1, 1], ['golden_leggings', 15, 1, 1], ['glistering_melon_slice', 0, 1, 1], ['light_weighted_pressure_plate', 0, 1, 1], ['gold_ingot', 5, 2, 8], ['clock', 5, 1, 1], ['gold_block', 1, 1, 2], ['bell', 1, 1, 1], ['enchanted_golden_apple', 0, 1, 1]] }],
  nether_bridge: [{ rolls: [2, 4], entries: [['diamond', 5, 1, 3], ['iron_ingot', 5, 1, 5], ['gold_ingot', 15, 1, 3], ['golden_sword', 5, 1, 1], ['golden_chestplate', 5, 1, 1], ['flint_and_steel', 5, 1, 1], ['nether_wart', 5, 3, 7], ['saddle', 10, 1, 1], ['golden_horse_armor', 0, 1, 1], ['obsidian', 2, 2, 4]] }],
  bastion_treasure: [{ rolls: [3, 3], entries: [['netherite_ingot', 15, 1, 1], ['ancient_debris', 10, 1, 2], ['netherite_scrap', 8, 1, 1], ['diamond_sword', 6, 1, 1], ['diamond_chestplate', 6, 1, 1], ['diamond_helmet', 6, 1, 1], ['diamond_boots', 6, 1, 1], ['diamond_leggings', 6, 1, 1], ['diamond', 5, 2, 6]] }, { rolls: [3, 4], entries: [['spectral_arrow', 0, 1, 1], ['gold_block', 1, 2, 5], ['iron_block', 1, 2, 5], ['gold_ingot', 1, 3, 9], ['iron_ingot', 1, 3, 9], ['crying_obsidian', 1, 3, 5], ['quartz', 1, 8, 23], ['gilded_blackstone', 1, 5, 15], ['magma_cream', 1, 3, 8]] }],
  bastion_other: [{ rolls: [1, 2], entries: [['diamond_pickaxe', 6, 1, 1], ['diamond_shovel', 6, 1, 1], ['crossbow', 6, 1, 1], ['ancient_debris', 12, 1, 1], ['netherite_scrap', 4, 1, 1], ['spectral_arrow', 0, 1, 1], ['piglin_banner_pattern', 0, 1, 1], ['music_disc', 0, 1, 1], ['golden_carrot', 0, 1, 1], ['golden_apple', 6, 1, 1], ['enchanted_book', 10, 1, 1]] }, { rolls: [2, 4], entries: [['iron_sword', 2, 1, 1], ['iron_block', 2, 1, 1], ['golden_boots', 2, 1, 1], ['golden_axe', 2, 1, 1], ['golden_block', 0, 1, 1], ['crossbow', 2, 1, 1], ['gold_ingot', 2, 1, 6], ['iron_ingot', 2, 1, 6], ['golden_sword', 2, 1, 1], ['golden_chestplate', 2, 1, 1], ['golden_helmet', 2, 1, 1], ['golden_leggings', 2, 1, 1], ['crying_obsidian', 2, 1, 5]] }, { rolls: [3, 4], entries: [['gilded_blackstone', 2, 1, 5], ['chain', 1, 2, 10], ['magma_cream', 2, 2, 6], ['bone_block', 1, 3, 6], ['iron_nugget', 1, 2, 8], ['obsidian', 1, 4, 6], ['gold_nugget', 1, 2, 8], ['string', 1, 4, 6], ['arrow', 2, 5, 17], ['cooked_porkchop', 1, 1, 1]] }],
  end_city: [{ rolls: [2, 6], entries: [['breeze_rod', 1, 1, 3], ['diamond', 5, 2, 7], ['iron_ingot', 10, 4, 8], ['gold_ingot', 15, 2, 7], ['emerald', 2, 2, 6], ['beetroot_seeds', 5, 1, 10], ['saddle', 3, 1, 1], ['iron_horse_armor', 0, 1, 1], ['diamond_sword', 3, 1, 1], ['diamond_boots', 3, 1, 1], ['diamond_chestplate', 3, 1, 1], ['diamond_leggings', 3, 1, 1], ['diamond_helmet', 3, 1, 1], ['diamond_pickaxe', 3, 1, 1], ['diamond_shovel', 3, 1, 1], ['iron_sword', 3, 1, 1], ['iron_boots', 3, 1, 1], ['iron_chestplate', 3, 1, 1], ['iron_leggings', 3, 1, 1], ['iron_helmet', 3, 1, 1], ['iron_pickaxe', 3, 1, 1], ['iron_shovel', 3, 1, 1], ['enchanted_book', 6, 1, 1]] }],
  end_ship: [{ rolls: [1, 1], entries: [['elytra', 1, 1, 1]] }, { rolls: [2, 6], entries: [['diamond', 5, 2, 7], ['iron_ingot', 10, 4, 8], ['gold_ingot', 15, 2, 7], ['emerald', 2, 2, 6], ['diamond_sword', 3, 1, 1], ['diamond_chestplate', 3, 1, 1], ['enchanted_book', 6, 1, 1]] }],
  ancient_city: [{ rolls: [5, 10], entries: [['heavy_core', 1, 1, 1], ['breeze_rod', 1, 1, 3], ['enchanted_book', 6, 1, 1], ['book', 3, 3, 10], ['compass', 2, 1, 2], ['sculk', 2, 4, 10], ['name_tag', 2, 1, 1], ['diamond_horse_armor', 0, 1, 1], ['lead', 2, 1, 1], ['diamond_hoe', 2, 1, 1], ['saddle', 2, 1, 1], ['music_disc', 0, 1, 1], ['bone', 2, 1, 15], ['soul_torch', 2, 1, 15], ['coal', 2, 6, 15], ['candle', 0, 1, 4], ['amethyst_shard', 2, 1, 15], ['experience_bottle', 2, 1, 3], ['glow_berries', 2, 1, 15], ['ice', 2, 1, 15], ['soul_lantern', 2, 1, 3], ['potion', 0, 1, 1], ['golden_apple', 2, 1, 1], ['enchanted_golden_apple', 0, 1, 1], ['diamond_leggings', 2, 1, 1], ['echo_shard', 0, 1, 3]] }],
};
export const LOOT_TABLES = Object.keys(T);
export const lootId = (name: string): number => LOOT_TABLES.indexOf(name);

export function fillLoot(table: string, r: () => number, exists: (id: string) => boolean): Slot[] {
  const slots = Array<Slot>(27).fill(null), t = T[table];
  if (!t) return slots;
  const out: Stack[] = [];
  for (const pool of t) {
    const rolls = pool.rolls[0] + Math.floor(r() * (pool.rolls[1] - pool.rolls[0] + 1));
    const entries = pool.entries.filter((e) => e[1] > 0 && exists(e[0]));
    const total = entries.reduce((s, e) => s + e[1], 0);
    for (let i = 0; i < rolls && total > 0; i++) {
      let pick = r() * total;
      for (const e of entries) { pick -= e[1]; if (pick <= 0) { out.push({ id: e[0], n: e[2] + Math.floor(r() * (e[3] - e[2] + 1)) }); break; } }
    }
  }
  // Scatter stacks across the chest, splitting some for a hand-filled look.
  const free = Array.from({ length: 27 }, (_, i) => i);
  for (const s of out) {
    if (!free.length) break;
    if (s.n > 1 && r() < 0.4 && free.length > 1) { const half = Math.ceil(s.n / 2); const i = free.splice(Math.floor(r() * free.length), 1)[0]; slots[i] = { id: s.id, n: half }; s.n -= half; }
    const i = free.splice(Math.floor(r() * free.length), 1)[0]; slots[i] = { ...s };
  }
  return slots;
}
