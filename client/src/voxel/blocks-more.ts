/** Block definitions beyond the starter set: every wood, the Nether, the End, caves, oceans, dyes, machines. */
import { add, defs, rock, soil, wood, plant, one, rotBox, texList, type BlockDef, type Box, type Stack } from './blocks';
import { L } from './textures';
import { DYES } from './textures-more';
import './sprites-more';

import { WOOD_KINDS } from './wood-kinds';
export { WOOD_KINDS } from './wood-kinds';
const cap = (s: string): string => s.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const stairBoxes = (m: number): Box[] => (m & 4 ? [[0, 8, 0, 16, 16, 16], rotBox([0, 0, 8, 16, 8, 16], m & 3)] : [[0, 0, 0, 16, 8, 16], rotBox([0, 8, 8, 16, 16, 16], m & 3)]);
const slabBoxes = (m: number): Box[] => [m & 1 ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16]];
export const SLAB_FULL: Record<string, string> = {};
/** Slab + stairs pair sharing a material's textures. */
export function shaped(key: string, name: string, tex: string | string[], o: Partial<BlockDef>, full: string): void {
  add(`${key}_slab`, `${name} Slab`, tex, { ...o, shape: 'boxes', opaque: false, opacity: 0, boxes: slabBoxes });
  add(`${key}_stairs`, `${name} Stairs`, tex, { ...o, shape: 'boxes', opaque: false, opacity: 0, boxes: stairBoxes });
  SLAB_FULL[`${key}_slab`] = full;
}
const fenceBoxes = (h: number) => (_m: number, conn: number): Box[] => {
  const out: Box[] = [[6, 0, 6, 10, h, 10]];
  if (conn & 1) out.push([6, 0, 10, 10, h, 16]); if (conn & 2) out.push([0, 0, 6, 6, h, 10]); if (conn & 4) out.push([6, 0, 0, 10, h, 6]); if (conn & 8) out.push([10, 0, 6, 16, h, 10]);
  return out;
};
const fenceVisual = (_m: number, conn: number): Box[] => {
  const out: Box[] = [[6, 0, 6, 10, 16, 10]];
  for (const y of [6, 12]) { if (conn & 1) out.push([7, y, 10, 9, y + 3, 16]); if (conn & 2) out.push([0, y, 7, 6, y + 3, 9]); if (conn & 4) out.push([7, y, 0, 9, y + 3, 6]); if (conn & 8) out.push([10, y, 7, 16, y + 3, 9]); }
  return out;
};
const paneBoxes = (_m: number, conn: number): Box[] => {
  const out: Box[] = [];
  if (!conn) return [[7, 0, 7, 9, 16, 9]];
  if (conn & 1) out.push([7, 0, 7, 9, 16, 16]); if (conn & 2) out.push([0, 0, 7, 9, 16, 9]); if (conn & 4) out.push([7, 0, 0, 9, 16, 9]); if (conn & 8) out.push([7, 0, 7, 16, 16, 9]);
  if (out.length === 1) out.push([7, 0, 7, 9, 16, 9]);
  return out;
};
const doorBox = (m: number, mirror = 0): Box => rotBox(m & 4 ? (mirror & 1 ? [13, 0, 0, 16, 16, 16] : [0, 0, 0, 3, 16, 16]) : [0, 0, 0, 16, 16, 3], m & 3);
/** Wall-attached quads from a face bitmask (1 south, 2 west, 4 north, 8 east; 0 = ceiling). */
const faceBoxes = (m: number): Box[] => {
  const out: Box[] = [];
  if (m & 1) out.push([0, 0, 15.2, 16, 16, 15.2, 48]); if (m & 2) out.push([0.8, 0, 0, 0.8, 16, 16, 3]); if (m & 4) out.push([0, 0, 0.8, 16, 16, 0.8, 48]); if (m & 8) out.push([15.2, 0, 0, 15.2, 16, 16, 3]);
  if (!m) out.push([0, 15.2, 0, 16, 15.2, 16, 12]);
  return out;
};
const waterlogged = { waterlogged: true, shape: 'cross' as const, cutout: true, solid: false, hardness: 0, sound: 'grass' as const, wave: 1, opacity: 1, select: (): Box => [2, 0, 2, 14, 14, 14] };

export function defineMore(): void {
  // ── Wood families ──────────────────────────────────────────────────────────────────────────────
  for (const w of WOOD_KINDS) {
    const name = cap(w), fungal = w === 'crimson' || w === 'warped';
    if (!['oak', 'birch', 'spruce', 'acacia'].includes(w)) {
      add(`${w}_log`, fungal ? `${name} Stem` : `${name} Log`, [`${w}_log_top`, `${w}_log_top`, `${w}_log`], { ...wood(), texMode: 'axis', flammable: !fungal });
      add(`${w}_planks`, `${name} Planks`, `${w}_planks`, { ...wood(), flammable: !fungal });
    }
    shaped(w, name, `${w}_planks`, { ...wood(), flammable: !fungal }, `${w}_planks`);
    if (w !== 'oak') add(`${w}_fence`, `${name} Fence`, `${w}_planks`, { ...wood(2), shape: 'boxes', opaque: false, opacity: 0, connects: true, collision: fenceBoxes(24), select: () => [6, 0, 6, 10, 16, 10], boxes: fenceVisual });
    add(`${w}_fence_gate`, `${name} Fence Gate`, `${w}_planks`, {
      ...wood(2), shape: 'boxes', opaque: false, opacity: 0,
      boxes: (m) => (m & 4 ? [rotBox([0, 5, 7, 2, 16, 9], m & 3), rotBox([14, 5, 7, 16, 16, 9], m & 3), rotBox([0, 6, 9, 2, 15, 15], m & 3), rotBox([14, 6, 9, 16, 15, 15], m & 3)] : [rotBox([0, 5, 7, 2, 16, 9], m & 3), rotBox([14, 5, 7, 16, 16, 9], m & 3), rotBox([2, 6, 7, 14, 9, 9], m & 3), rotBox([2, 12, 7, 14, 15, 9], m & 3), rotBox([6, 9, 7, 10, 12, 9], m & 3)]),
      collision: (m) => (m & 4 ? [] : [rotBox([0, 0, 6, 16, 24, 10], m & 3)]), select: (m) => rotBox([0, 0, 6, 16, 16, 10], m & 3),
    });
    if (w !== 'oak') add(`${w}_door`, `${name} Door`, `${w}_door_bottom`, {
      ...wood(3), shape: 'boxes', opaque: false, opacity: 0, cutout: true, texMode: 'meta', item: `${w}_door`, connects: true, door: true,
      metaTex: Array.from({ length: 16 }, (_, m) => texList(m & 8 ? `${w}_door_top` : `${w}_door_bottom`)), boxes: (m, conn) => [doorBox(m, conn)], drops: () => one(`${w}_door`),
    });
    add(`${w}_trapdoor`, `${name} Trapdoor`, w === 'oak' ? 'door_top' : `${w}_door_top`, { ...wood(3), shape: 'boxes', opaque: false, opacity: 0, cutout: true, boxes: (m) => [m & 4 ? rotBox([0, 0, 13, 16, 16, 16], m & 3) : m & 8 ? [0, 13, 0, 16, 16, 16] : [0, 0, 0, 16, 3, 16]] });
  }
  const LEAF: [string, number, number][] = [['jungle', 2, 0], ['dark_oak', 2, 0], ['mangrove', 4, 0x8db127], ['azalea', 2, 0], ['flowering_azalea', 2, 0], ['cherry', 0, 0], ['pale_oak', 0, 0]];
  for (const [w, tint, tintColor] of LEAF) {
    add(`${w}_leaves`, `${cap(w)} Leaves`, `${w}_leaves`, {
      cutout: true, opacity: 1, hardness: 0.2, tool: 'shears', sound: 'grass', tint, tintColor, wave: 2, flammable: true,
      drops: (_m, tool, r) => (tool === 'shears' ? one(`${w}_leaves`) : r() < 0.05 && !w.includes('azalea') ? one(w === 'mangrove' ? 'mangrove_propagule' : `${w}_sapling`) : r() < 0.02 ? one('stick') : []),
    });
  }
  for (const w of ['jungle', 'dark_oak', 'cherry', 'pale_oak']) add(`${w}_sapling`, `${cap(w)} Sapling`, `${w}_sapling`, plant({ select: () => [2, 0, 2, 14, 12, 14] }));
  add('mangrove_propagule', 'Mangrove Propagule', 'mangrove_propagule', plant({ select: () => [5, 0, 5, 11, 16, 11] }));
  add('azalea', 'Azalea', 'azalea', { ...plant(), shape: 'boxes', solid: true, cutout: true, opaque: false, opacity: 0, boxes: () => [[0, 8, 0, 16, 16, 16], [4, 0, 4, 12, 8, 12]], hardness: 0 });
  add('flowering_azalea', 'Flowering Azalea', 'flowering_azalea', { ...plant(), shape: 'boxes', solid: true, cutout: true, opaque: false, opacity: 0, boxes: () => [[0, 8, 0, 16, 16, 16], [4, 0, 4, 12, 8, 12]], hardness: 0 });
  add('crimson_fungus', 'Crimson Fungus', 'crimson_fungus', plant({ wave: 0, select: () => [4, 0, 4, 12, 9, 12] }));
  add('warped_fungus', 'Warped Fungus', 'warped_fungus', plant({ wave: 0, select: () => [4, 0, 4, 12, 9, 12] }));
  add('crimson_roots', 'Crimson Roots', 'crimson_roots', plant({ replaceable: true }));
  add('warped_roots', 'Warped Roots', 'warped_roots', plant({ replaceable: true }));
  add('nether_sprouts', 'Nether Sprouts', 'nether_sprouts', plant({ replaceable: true, select: () => [3, 0, 3, 13, 6, 13] }));
  add('nether_wart_block', 'Nether Wart Block', 'nether_wart_block', { hardness: 1, tool: 'hoe', sound: 'grass' });
  add('warped_wart_block', 'Warped Wart Block', 'warped_wart_block', { hardness: 1, tool: 'hoe', sound: 'grass' });
  add('shroomlight', 'Shroomlight', 'shroomlight', { hardness: 1, tool: 'hoe', sound: 'grass', emit: 15 });

  // ── Soils, stones, caves ───────────────────────────────────────────────────────────────────────
  add('podzol', 'Podzol', ['podzol_top', 'dirt', 'podzol_side'], { ...soil(0.5), drops: () => one('dirt') });
  add('coarse_dirt', 'Coarse Dirt', 'coarse_dirt', soil(0.5));
  add('rooted_dirt', 'Rooted Dirt', 'rooted_dirt', soil(0.5));
  add('mycelium', 'Mycelium', ['mycelium_top', 'dirt', 'mycelium_side'], { ...soil(0.6, 'grass'), drops: () => one('dirt') });
  add('mud', 'Mud', 'mud', { ...soil(0.5), shape: 'boxes', opaque: false, opacity: 15, boxes: () => [[0, 0, 0, 16, 14, 16]] });
  add('dirt_path', 'Dirt Path', ['dirt_path_top', 'dirt', 'dirt_path_side'], { ...soil(0.65, 'grass'), shape: 'boxes', opaque: false, opacity: 0, boxes: () => [[0, 0, 0, 16, 15, 16]], drops: () => one('dirt') });
  add('packed_ice', 'Packed Ice', 'packed_ice', { hardness: 0.5, tool: 'pickaxe', sound: 'glass', drops: () => [] });
  add('blue_ice', 'Blue Ice', 'blue_ice', { hardness: 2.8, tool: 'pickaxe', sound: 'glass', drops: () => [] });
  add('powder_snow', 'Powder Snow', 'powder_snow', { hardness: 0.25, sound: 'snow', solid: false, opaque: false, opacity: 1, drops: () => [] });
  add('moss_block', 'Moss Block', 'moss_block', { hardness: 0.1, tool: 'hoe', sound: 'grass' });
  add('moss_carpet', 'Moss Carpet', 'moss_block', { hardness: 0.1, sound: 'grass', shape: 'boxes', opaque: false, opacity: 0, boxes: () => [[0, 0, 0, 16, 1, 16]] });
  add('calcite', 'Calcite', 'calcite', rock(0.75));
  add('tuff', 'Tuff', 'tuff', rock(1.5));
  add('dripstone_block', 'Dripstone Block', 'dripstone_block', rock(1.5));
  add('pointed_dripstone', 'Pointed Dripstone', 'pointed_dripstone_up', { ...plant({ wave: 0, select: () => [3, 0, 3, 13, 16, 13] }), tool: 'pickaxe', hardness: 1.5, texMode: 'meta', metaTex: [texList('pointed_dripstone_up'), texList('pointed_dripstone_down')] });
  add('sculk', 'Sculk', 'sculk', { hardness: 0.2, tool: 'hoe', sound: 'cloth', drops: () => [] });
  add('sculk_catalyst', 'Sculk Catalyst', ['sculk_catalyst_top', 'sculk', 'sculk'], { hardness: 3, tool: 'hoe', sound: 'cloth', emit: 6, drops: () => [] });
  add('cobbled_deepslate', 'Cobbled Deepslate', 'cobbled_deepslate', rock(3.5));
  add('deepslate_bricks', 'Deepslate Bricks', 'deepslate_bricks', rock(3.5));
  add('deepslate_tiles', 'Deepslate Tiles', 'deepslate_tiles', rock(3.5));
  add('polished_deepslate', 'Polished Deepslate', 'polished_deepslate', rock(3.5));
  add('smooth_stone', 'Smooth Stone', 'smooth_stone', rock(2));
  add('cracked_stone_bricks', 'Cracked Stone Bricks', 'cracked_stone_bricks', rock(1.5));
  add('mossy_stone_bricks', 'Mossy Stone Bricks', 'mossy_stone_bricks', rock(1.5));
  add('chiseled_stone_bricks', 'Chiseled Stone Bricks', 'chiseled_stone_bricks', rock(1.5));
  add('smooth_sandstone', 'Smooth Sandstone', 'smooth_sandstone', rock(2));
  add('cut_sandstone', 'Cut Sandstone', ['sandstone_top', 'sandstone_top', 'cut_sandstone'], rock(0.8));
  add('chiseled_sandstone', 'Chiseled Sandstone', ['sandstone_top', 'sandstone_top', 'chiseled_sandstone'], rock(0.8));
  add('smooth_red_sandstone', 'Smooth Red Sandstone', 'smooth_red_sandstone', rock(2));
  add('cut_red_sandstone', 'Cut Red Sandstone', ['red_sandstone_top', 'red_sandstone_top', 'cut_red_sandstone'], rock(0.8));
  add('quartz_block', 'Block of Quartz', 'quartz_block', rock(0.8));
  add('quartz_pillar', 'Quartz Pillar', ['quartz_pillar_top', 'quartz_pillar_top', 'quartz_pillar'], { ...rock(0.8), texMode: 'axis' });
  add('chiseled_quartz_block', 'Chiseled Quartz Block', 'chiseled_quartz', rock(0.8));
  add('bone_block', 'Bone Block', ['bone_block_top', 'bone_block_top', 'bone_block_side'], { ...rock(2), texMode: 'axis' });
  add('hay_block', 'Hay Bale', ['hay_top', 'hay_top', 'hay_side'], { hardness: 0.5, tool: 'hoe', sound: 'grass', texMode: 'axis', flammable: true });
  add('melon', 'Melon', ['melon_top', 'melon_top', 'melon_side'], { hardness: 1, tool: 'axe', sound: 'wood', drops: (_m, _t, r) => one('melon_slice', 3 + Math.floor(r() * 5)) });
  for (const [k, n] of [['copper_ore', 'Copper Ore'], ['emerald_ore', 'Emerald Ore']]) add(k, n, k, { ...rock(3, k === 'emerald_ore' ? 2 : 1), drops: () => one(k === 'copper_ore' ? 'raw_copper' : 'emerald', 1) });
  const ORE_DROPS: Record<string, (r: () => number) => Stack[]> = { coal_ore: () => one('coal'), iron_ore: () => one('raw_iron'), gold_ore: () => one('raw_gold'), diamond_ore: () => one('diamond'), redstone_ore: (r) => one('redstone', 4 + Math.floor(r() * 2)), lapis_ore: (r) => one('lapis', 4 + Math.floor(r() * 6)), copper_ore: () => one('raw_copper'), emerald_ore: () => one('emerald') };
  const ORE_TIER: Record<string, number> = { coal_ore: 1, iron_ore: 2, gold_ore: 3, diamond_ore: 3, redstone_ore: 3, lapis_ore: 2, copper_ore: 1, emerald_ore: 2 };
  for (const k of Object.keys(ORE_DROPS)) add(`deepslate_${k}`, `Deepslate ${cap(k)}`, `deepslate_${k}`, { ...rock(4.5, ORE_TIER[k]), drops: (_m, _t, r) => ORE_DROPS[k](r) });
  add('amethyst_block', 'Block of Amethyst', 'amethyst_block', { ...rock(1.5), sound: 'glass' });
  add('budding_amethyst', 'Budding Amethyst', 'budding_amethyst', { ...rock(1.5), sound: 'glass', drops: () => [] });
  add('amethyst_cluster', 'Amethyst Cluster', 'amethyst_cluster', { ...plant({ wave: 0, select: () => [3, 0, 3, 13, 14, 13] }), sound: 'glass', emit: 5, tool: 'pickaxe', hardness: 1.5, drops: (_m, tool, r) => one('amethyst_shard', tool === 'pickaxe' ? 4 : r() < 0.5 ? 2 : 1) });
  add('spawner', 'Monster Spawner', 'spawner', { ...rock(5), cutout: true, opacity: 0, opaque: false, drops: () => [] });
  add('cobweb', 'Cobweb', 'cobweb', { ...plant({ wave: 0, select: () => [0, 0, 0, 16, 16, 16] }), hardness: 4, tool: 'sword', drops: (_m, tool) => (tool === 'shears' ? one('cobweb') : one('string')) });
  add('rail', 'Rail', 'rail', { hardness: 0.7, tool: 'pickaxe', sound: 'stone', shape: 'boxes', opaque: false, opacity: 0, solid: false, texMode: 'meta', rotTop: true, metaTex: [texList('rail'), texList('rail'), texList('rail_corner'), texList('rail_corner'), texList('rail_corner'), texList('rail_corner')], boxes: () => [[0, 0.5, 0, 16, 0.5, 16, 12]], select: () => [0, 0, 0, 16, 2, 16], cutout: true });
  add('iron_bars', 'Iron Bars', 'iron_bars', { ...rock(5), shape: 'boxes', opaque: false, opacity: 0, cutout: true, connects: true, boxes: paneBoxes, select: () => [7, 0, 7, 9, 16, 9] });
  add('glass_pane', 'Glass Pane', ['glass_pane_top', 'glass_pane_top', 'glass'], { hardness: 0.3, sound: 'glass', shape: 'boxes', opaque: false, opacity: 0, cutout: true, connects: true, boxes: paneBoxes, select: () => [7, 0, 7, 9, 16, 9], drops: () => [] });
  add('lantern', 'Lantern', 'lantern', { ...rock(3.5), shape: 'boxes', opaque: false, opacity: 0, cutout: true, emit: 15, boxes: (m) => (m ? [[5, 1, 5, 11, 8, 11], [6, 8, 6, 10, 10, 10], [7, 10, 7, 9, 16, 9]] : [[5, 0, 5, 11, 7, 11], [6, 7, 6, 10, 9, 10]]), select: (m) => (m ? [5, 1, 5, 11, 16, 11] : [5, 0, 5, 11, 9, 11]) });
  add('soul_lantern', 'Soul Lantern', 'soul_lantern', { ...rock(3.5), shape: 'boxes', opaque: false, opacity: 0, cutout: true, emit: 10, boxes: (m) => (m ? [[5, 1, 5, 11, 8, 11], [6, 8, 6, 10, 10, 10], [7, 10, 7, 9, 16, 9]] : [[5, 0, 5, 11, 7, 11], [6, 7, 6, 10, 9, 10]]), select: (m) => (m ? [5, 1, 5, 11, 16, 11] : [5, 0, 5, 11, 9, 11]) });
  add('soul_torch', 'Soul Torch', 'soul_torch', { shape: 'torch', cutout: true, solid: false, opaque: false, opacity: 0, emit: 10, hardness: 0, sound: 'wood', select: (m) => (m === 0 ? [6, 0, 6, 10, 10, 10] : rotBox([5.5, 3, 0, 10.5, 13, 5], m - 1)) });
  add('chain', 'Chain', 'chain', { ...rock(5), shape: 'boxes', opaque: false, opacity: 0, cutout: true, solid: false, boxes: () => [[6.5, 0, 8, 9.5, 16, 8, 48], [8, 0, 6.5, 8, 16, 9.5, 3]], select: () => [6, 0, 6, 10, 16, 10] });
  add('barrel', 'Barrel', ['barrel_top', 'barrel_top', 'barrel_side'], wood(2.5));
  add('enchanting_table', 'Enchanting Table', ['enchanting_table_top', 'obsidian', 'enchanting_table_side'], { ...rock(5), shape: 'boxes', opaque: false, opacity: 0, emit: 7, boxes: () => [[0, 0, 0, 16, 12, 16]] });
  add('bell', 'Bell', 'bell', { ...rock(5), shape: 'boxes', opaque: false, opacity: 0, cutout: true, boxes: () => [[4, 4, 4, 12, 13, 12], [0, 13, 7, 16, 15, 9], [2, 0, 7, 4, 16, 9], [12, 0, 7, 14, 16, 9]] });
  add('brewing_stand', 'Brewing Stand', 'brewing_stand', { ...plant({ wave: 0, select: () => [1, 0, 1, 15, 14, 15] }), tool: 'pickaxe', hardness: 0.5, emit: 1 });
  add('cauldron', 'Cauldron', ['cauldron_side', 'cauldron_side', 'cauldron_side'], { ...rock(2), shape: 'boxes', opaque: false, opacity: 0, boxes: () => [[0, 0, 0, 16, 4, 16], [0, 4, 0, 2, 16, 16], [14, 4, 0, 16, 16, 16], [2, 4, 0, 14, 16, 2], [2, 4, 14, 14, 16, 16]] });
  add('anvil', 'Anvil', ['anvil_top', 'anvil_side', 'anvil_side'], { ...rock(5), shape: 'boxes', opaque: false, opacity: 0, gravity: true, boxes: (m) => [rotBox([2, 0, 2, 14, 4, 14], m & 3), rotBox([4, 4, 3, 12, 5, 13], m & 3), rotBox([6, 5, 4, 10, 10, 12], m & 3), rotBox([3, 10, 0, 13, 16, 16], m & 3)] });
  add('beehive', 'Beehive', ['beehive_side', 'beehive_side', 'beehive_side', 'beehive_front'], { ...wood(0.6), texMode: 'facing' });
  add('composter', 'Composter', ['composter_side', 'composter_side', 'composter_side'], { ...wood(0.6), shape: 'boxes', opaque: false, opacity: 0, boxes: () => [[0, 0, 0, 16, 2, 16], [0, 2, 0, 2, 16, 16], [14, 2, 0, 16, 16, 16], [2, 2, 0, 14, 16, 2], [2, 2, 14, 14, 16, 16]] });
  for (const [k, n, tex] of [['fletching_table', 'Fletching Table', 'fletching_table_side'], ['smithing_table', 'Smithing Table', 'smithing_table_side'], ['cartography_table', 'Cartography Table', 'cartography_table_side'], ['loom', 'Loom', 'loom_side'], ['lectern', 'Lectern', 'lectern_side'], ['note_block', 'Note Block', 'note_block'], ['jukebox', 'Jukebox', 'jukebox_top'], ['target', 'Target', 'target'], ['piston', 'Piston', 'piston_side'], ['dispenser', 'Dispenser', 'dispenser_front']]) add(k, n, tex, k === 'target' || k === 'dispenser' ? rock(2) : wood(2.5));
  add('stonecutter', 'Stonecutter', ['stonecutter_side', 'stonecutter_side', 'stonecutter_side'], { ...rock(3.5), shape: 'boxes', opaque: false, opacity: 0, boxes: () => [[0, 0, 0, 16, 9, 16], [1, 9, 7, 15, 13, 9]] });
  add('grindstone', 'Grindstone', 'grindstone_side', { ...rock(2), shape: 'boxes', opaque: false, opacity: 0, boxes: () => [[2, 4, 4, 14, 16, 12], [2, 0, 6, 4, 4, 10], [12, 0, 6, 14, 4, 10]] });
  add('smoker', 'Smoker', ['furnace_top', 'furnace_top', 'furnace_side', 'smoker_front'], { ...rock(3.5), texMode: 'facing' });
  add('blast_furnace', 'Blast Furnace', ['furnace_top', 'furnace_top', 'furnace_side', 'blast_furnace_front'], { ...rock(3.5), texMode: 'facing' });
  add('scaffolding', 'Scaffolding', ['scaffolding_top', 'scaffolding_top', 'scaffolding_top'], { hardness: 0, sound: 'wood', shape: 'boxes', opaque: false, opacity: 0, cutout: true, climbable: true, solid: false, boxes: () => [[0, 14, 0, 16, 16, 16], [0, 0, 0, 2, 14, 2], [14, 0, 0, 16, 14, 2], [0, 0, 14, 2, 14, 16], [14, 0, 14, 16, 14, 16]] });
  add('cocoa', 'Cocoa', 'cocoa_2', { ...plant({ wave: 0, select: () => [4, 5, 4, 12, 12, 12] }), drops: (_m, _t, r) => one('cocoa_beans', 2 + Math.floor(r() * 2)) });
  add('bamboo', 'Bamboo', 'bamboo_stalk', { shape: 'boxes', opaque: false, opacity: 0, cutout: true, hardness: 1, tool: 'sword', sound: 'wood', flammable: true, boxes: () => [[6.5, 0, 6.5, 9.5, 16, 9.5]], select: () => [6, 0, 6, 10, 16, 10] });
  add('bamboo_leaves', 'Bamboo Leaves', 'bamboo_leaves', plant({ wave: 1, tint: 2, drops:()=>[] }));

  // ── Plants, crops, flowers ─────────────────────────────────────────────────────────────────────
  add('kelp', 'Kelp', 'kelp', { ...waterlogged, texMode: 'meta', metaTex: [texList('kelp'), texList('kelp_top')], drops: () => one('kelp_item') });
  add('seagrass', 'Seagrass', 'seagrass', { ...waterlogged, tint: 1, drops: (_m, tool) => (tool === 'shears' ? one('seagrass') : []) });
  add('sea_pickle', 'Sea Pickle', 'sea_pickle', { ...waterlogged, wave: 0, emit: 6, select: () => [4, 0, 4, 12, 6, 12] });
  for (const c of ['tube', 'brain', 'bubble', 'fire', 'horn']) {
    add(`${c}_coral_block`, `${cap(c)} Coral Block`, `${c}_coral_block`, { ...rock(1.5), drops: () => one('dead_coral_block') });
    add(`${c}_coral`, `${cap(c)} Coral`, `${c}_coral`, { ...waterlogged, wave: 0, drops: () => [] });
    add(`${c}_coral_fan`, `${cap(c)} Coral Fan`, `${c}_coral_fan`, { ...waterlogged, wave: 0, drops: () => [] });
  }
  add('dead_coral_block', 'Dead Coral Block', 'dead_coral_block', rock(1.5));
  add('vine', 'Vines', 'vine', { shape: 'boxes', solid: false, opaque: false, opacity: 0, cutout: true, hardness: 0.2, tool: 'shears', sound: 'grass', tint: 2, climbable: true, replaceable: true, flammable: true, boxes: faceBoxes, select: () => [0, 0, 0, 16, 16, 16], drops: (_m, tool) => (tool === 'shears' ? one('vine') : []) });
  add('glow_lichen', 'Glow Lichen', 'glow_lichen', { shape: 'boxes', solid: false, opaque: false, opacity: 0, cutout: true, hardness: 0.2, tool: 'shears', sound: 'grass', emit: 7, replaceable: true, boxes: faceBoxes, select: () => [0, 0, 0, 16, 16, 16], drops: (_m, tool) => (tool === 'shears' ? one('glow_lichen') : []) });
  add('weeping_vines', 'Weeping Vines', 'weeping_vines', plant({ wave: 1, climbable: true, select: () => [4, 0, 4, 12, 16, 12], drops: (_m, tool, r) => (tool === 'shears' || r() < 0.33 ? one('weeping_vines') : []) }));
  add('twisting_vines', 'Twisting Vines', 'twisting_vines', plant({ wave: 1, climbable: true, select: () => [4, 0, 4, 12, 16, 12], drops: (_m, tool, r) => (tool === 'shears' || r() < 0.33 ? one('twisting_vines') : []) }));
  add('cave_vines', 'Cave Vines', 'cave_vines', { ...plant({ wave: 1, climbable: true, select: () => [4, 0, 4, 12, 16, 12] }), texMode: 'meta', metaTex: [texList('cave_vines'), texList('cave_vines_berries')], drops: (m) => (m ? one('glow_berries') : []), emit: 0 });
  add('hanging_roots', 'Hanging Roots', 'hanging_roots', plant({ wave: 1, drops: (_m, tool) => (tool === 'shears' ? one('hanging_roots') : []) }));
  add('spore_blossom', 'Spore Blossom', 'spore_blossom', plant({ wave: 0, select: () => [2, 13, 2, 14, 16, 14] }));
  add('pink_petals', 'Pink Petals', 'pink_petals', { hardness: 0, sound: 'grass', shape: 'boxes', opaque: false, opacity: 0, solid: false, cutout: true, boxes: () => [[0, 0.5, 0, 16, 0.5, 16, 12]], select: () => [0, 0, 0, 16, 3, 16] });
  add('sweet_berry_bush', 'Sweet Berry Bush', 'sweet_berry_bush_0', { ...plant({ wave: 0, select: () => [1, 0, 1, 15, 15, 15] }), texMode: 'meta', metaTex: [0, 1, 2, 3].map((i) => texList(`sweet_berry_bush_${i}`)), item: 'sweet_berries', drops: (m, _t, r) => (m >= 2 ? one('sweet_berries', (m === 3 ? 2 : 1) + Math.floor(r() * 2)) : []) });
  for (const k of ['sunflower', 'lilac', 'rose_bush', 'peony', 'tall_grass', 'large_fern']) {
    const double = k === 'tall_grass' || k === 'large_fern';
    add(double ? `${k}_double` : k, cap(k === 'tall_grass' ? 'tall grass' : k), `${k}_bottom`, { ...plant({ tint: double ? 1 : 0, replaceable: double, select: () => [2, 0, 2, 14, 16, 14] }), texMode: 'meta', metaTex: Array.from({ length: 16 }, (_, m) => texList(m & 8 ? `${k}_top` : `${k}_bottom`)), item: double ? `${k}_double` : k, drops: (m, tool, r) => (m & 8 ? [] : double ? (tool === 'shears' ? one(`${k}_double`, 2) : r() < 0.125 ? one('wheat_seeds') : []) : one(k)) });
  }
  for (const k of ['blue_orchid', 'azure_bluet', 'lily_of_the_valley', 'wither_rose', 'torchflower', 'red_tulip', 'white_tulip', 'pink_tulip']) add(k, cap(k), k, plant({ select: () => [5, 0, 5, 11, 10, 11] }));
  for (const [k, n, seed, crop] of [['carrots', 'Carrots', 'carrot', 'carrot'], ['potatoes', 'Potatoes', 'potato', 'potato'], ['beetroots', 'Beetroots', 'beetroot_seeds', 'beetroot']]) {
    add(k, n, `${k}_0`, { ...plant({ shape: 'crop', select: () => [0, 0, 0, 16, 8, 16] }), texMode: 'meta', item: seed, metaTex: Array.from({ length: 8 }, (_, i) => texList(`${k}_${Math.min(3, i >> 1)}`)), drops: (m, _t, r) => (m >= 7 ? [{ id: crop, n: 1 + Math.floor(r() * 3) }, ...(k === 'beetroots' ? [{ id: 'beetroot_seeds', n: 1 + Math.floor(r() * 2) }] : [])] : one(seed)) });
  }
  add('nether_wart', 'Nether Wart', 'nether_wart_0', { ...plant({ shape: 'crop', select: () => [0, 0, 0, 16, 8, 16] }), texMode: 'meta', item: 'nether_wart', metaTex: [0, 1, 1, 2].map((i) => texList(`nether_wart_${i}`)), drops: (m, _t, r) => one('nether_wart', m >= 3 ? 2 + Math.floor(r() * 3) : 1) });

  // ── Nether ─────────────────────────────────────────────────────────────────────────────────────
  add('netherrack', 'Netherrack', 'netherrack', rock(0.4));
  add('soul_sand', 'Soul Sand', 'soul_sand', { ...soil(0.5, 'sand'), shape: 'boxes', opaque: false, opacity: 15, boxes: () => [[0, 0, 0, 16, 14, 16]] });
  add('soul_soil', 'Soul Soil', 'soul_soil', soil(0.5, 'sand'));
  add('basalt', 'Basalt', ['basalt_top', 'basalt_top', 'basalt_side'], { ...rock(1.25), texMode: 'axis' });
  add('polished_basalt', 'Polished Basalt', ['polished_basalt_top', 'polished_basalt_top', 'polished_basalt_side'], { ...rock(1.25), texMode: 'axis' });
  add('blackstone', 'Blackstone', ['blackstone_top', 'blackstone', 'blackstone'], rock(1.5));
  add('polished_blackstone_bricks', 'Polished Blackstone Bricks', 'polished_blackstone_bricks', rock(1.5));
  add('gilded_blackstone', 'Gilded Blackstone', 'gilded_blackstone', { ...rock(1.5), drops: (_m, _t, r) => (r() < 0.1 ? one('gold_nugget', 2 + Math.floor(r() * 4)) : one('gilded_blackstone')) });
  add('nether_bricks', 'Nether Bricks', 'nether_bricks', rock(2));
  add('red_nether_bricks', 'Red Nether Bricks', 'red_nether_bricks', rock(2));
  add('cracked_nether_bricks', 'Cracked Nether Bricks', 'cracked_nether_bricks', rock(2));
  add('nether_brick_fence', 'Nether Brick Fence', 'nether_bricks', { ...rock(2), shape: 'boxes', opaque: false, opacity: 0, connects: true, collision: fenceBoxes(24), select: () => [6, 0, 6, 10, 16, 10], boxes: fenceVisual });
  add('nether_quartz_ore', 'Nether Quartz Ore', 'nether_quartz_ore', { ...rock(3), drops: () => one('quartz') });
  add('nether_gold_ore', 'Nether Gold Ore', 'nether_gold_ore', { ...rock(3), drops: (_m, _t, r) => one('gold_nugget', 2 + Math.floor(r() * 5)) });
  add('ancient_debris', 'Ancient Debris', ['ancient_debris_top', 'ancient_debris_top', 'ancient_debris_side'], rock(30, 3));
  add('magma_block', 'Magma Block', 'magma', { ...rock(0.5), emit: 3 });
  add('crimson_nylium', 'Crimson Nylium', ['crimson_nylium', 'netherrack', 'crimson_nylium_side'], { ...rock(0.4), drops: () => one('netherrack') });
  add('warped_nylium', 'Warped Nylium', ['warped_nylium', 'netherrack', 'warped_nylium_side'], { ...rock(0.4), drops: () => one('netherrack') });
  add('crying_obsidian', 'Crying Obsidian', 'crying_obsidian', { ...rock(50, 4), emit: 10 });
  add('lodestone', 'Lodestone', ['lodestone_side', 'lodestone_side', 'lodestone_side'], rock(3.5));
  add('nether_portal', 'Nether Portal', 'nether_portal_0', { shape: 'boxes', solid: false, opaque: false, opacity: 0, translucent: true, anim: true, emit: 11, hardness: -1, sound: 'glass', boxes: (m) => (m ? [[6, 0, 0, 10, 16, 16, 3]] : [[0, 0, 6, 16, 16, 10, 48]]), select: (m) => (m ? [6, 0, 0, 10, 16, 16] : [0, 0, 6, 16, 16, 10]), drops: () => [] });
  add('end_portal', 'End Portal', 'end_portal_0', { shape: 'boxes', solid: false, opaque: false, opacity: 0, anim: true, emit: 15, hardness: -1, boxes: () => [[0, 12, 0, 16, 12, 16, 4]], select: () => [0, 0, 0, 16, 12, 16], drops: () => [] });
  add('end_portal_frame', 'End Portal Frame', ['end_portal_frame_top', 'end_stone', 'end_portal_frame_side'], { hardness: -1, shape: 'boxes', opaque: false, opacity: 0, texMode: 'meta', rotTop: true, emit: 1, metaTex: Array.from({ length: 16 }, (_, m) => texList(m & 4 ? ['end_portal_frame_eye', 'end_stone', 'end_portal_frame_side'] : ['end_portal_frame_top', 'end_stone', 'end_portal_frame_side'])), boxes: (m) => (m & 4 ? [[0, 0, 0, 16, 13, 16], [4, 13, 4, 12, 16, 12]] : [[0, 0, 0, 16, 13, 16]]), drops: () => [] });
  add('end_stone', 'End Stone', 'end_stone', rock(3));
  add('end_stone_bricks', 'End Stone Bricks', 'end_stone_bricks', rock(3));
  add('purpur_block', 'Purpur Block', 'purpur_block', rock(1.5));
  add('purpur_pillar', 'Purpur Pillar', ['purpur_pillar_top', 'purpur_pillar_top', 'purpur_pillar'], { ...rock(1.5), texMode: 'axis' });
  add('end_rod', 'End Rod', 'end_rod', { shape: 'boxes', opaque: false, opacity: 0, cutout: true, emit: 14, hardness: 0, sound: 'wood', texMode: 'axis', boxes: (m) => ((m & 3) === 1 ? [[0, 7, 7, 16, 9, 9], [0, 6, 6, 4, 10, 10]] : (m & 3) === 2 ? [[7, 7, 0, 9, 9, 16], [6, 6, 0, 10, 10, 4]] : [[7, 0, 7, 9, 16, 9], [6, 0, 6, 10, 4, 10]]), select: (m) => ((m & 3) === 1 ? [0, 6, 6, 16, 10, 10] : (m & 3) === 2 ? [6, 6, 0, 10, 10, 16] : [6, 0, 6, 10, 16, 10]) });
  add('chorus_plant', 'Chorus Plant', 'chorus_plant', { hardness: 0.4, tool: 'axe', sound: 'wood', shape: 'boxes', opaque: false, opacity: 0, connects: true, boxes: (_m, conn) => { const out: Box[] = [[4, 4, 4, 12, 12, 12]]; if (conn & 1) out.push([4, 4, 12, 12, 12, 16]); if (conn & 2) out.push([0, 4, 4, 4, 12, 12]); if (conn & 4) out.push([4, 4, 0, 12, 12, 4]); if (conn & 8) out.push([12, 4, 4, 16, 12, 12]); if (conn & 16) out.push([4, 12, 4, 12, 16, 12]); if (conn & 32) out.push([4, 0, 4, 12, 4, 12]); return out; }, drops: (_m, _t, r) => (r() < 0.5 ? one('chorus_fruit') : []) });
  add('chorus_flower', 'Chorus Flower', 'chorus_flower', { hardness: 0.4, tool: 'axe', sound: 'wood', shape: 'boxes', opaque: false, opacity: 0, texMode: 'meta', metaTex: Array.from({ length: 16 }, (_, m) => texList(m >= 5 ? 'chorus_flower_dead' : 'chorus_flower')), boxes: () => [[2, 2, 2, 14, 14, 14]], drops: () => [] });
  add('dragon_egg', 'Dragon Egg', 'dragon_egg', { hardness: 3, sound: 'stone', emit: 1, shape: 'boxes', opaque: false, opacity: 0, gravity: true, boxes: () => [[1, 0, 1, 15, 2, 15], [2, 2, 2, 14, 7, 14], [3, 7, 3, 13, 11, 13], [5, 11, 5, 11, 14, 11], [6, 14, 6, 10, 16, 10]] });
  add('fire', 'Fire', 'fire_0', { shape: 'cross', cutout: true, anim: true, solid: false, opaque: false, opacity: 0, emit: 15, hardness: 0, sound: 'cloth', replaceable: true, select: () => [0, 0, 0, 16, 1, 16], drops: () => [] });
  add('soul_fire', 'Soul Fire', 'soul_fire_0', { shape: 'cross', cutout: true, anim: true, solid: false, opaque: false, opacity: 0, emit: 10, hardness: 0, sound: 'cloth', replaceable: true, select: () => [0, 0, 0, 16, 1, 16], drops: () => [] });

  // ── Ocean ──────────────────────────────────────────────────────────────────────────────────────
  add('prismarine', 'Prismarine', 'prismarine', rock(1.5));
  add('prismarine_bricks', 'Prismarine Bricks', 'prismarine_bricks', rock(1.5));
  add('dark_prismarine', 'Dark Prismarine', 'dark_prismarine', rock(1.5));
  add('sea_lantern', 'Sea Lantern', 'sea_lantern', { hardness: 0.3, sound: 'glass', emit: 15, drops: (_m, _t, r) => one('prismarine_crystals', 2 + Math.floor(r() * 2)) });
  add('sponge', 'Sponge', 'sponge', { hardness: 0.6, tool: 'hoe', sound: 'grass' });
  add('wet_sponge', 'Wet Sponge', 'wet_sponge', { hardness: 0.6, tool: 'hoe', sound: 'grass' });

  // ── Dyed families ──────────────────────────────────────────────────────────────────────────────
  for (const c of Object.keys(DYES)) {
    const n = cap(c);
    if (c !== 'white') add(`${c}_wool`, `${n} Wool`, `${c}_wool`, { hardness: 0.8, tool: 'shears', sound: 'cloth', flammable: true });
    add(`${c}_carpet`, `${n} Carpet`, c === 'white' ? 'wool' : `${c}_wool`, { hardness: 0.1, sound: 'cloth', shape: 'boxes', opaque: false, opacity: 0, flammable: true, boxes: () => [[0, 0, 0, 16, 1, 16]] });
    add(`${c}_terracotta`, `${n} Terracotta`, `${c}_terracotta`, rock(1.25));
    add(`${c}_concrete`, `${n} Concrete`, `${c}_concrete`, rock(1.8));
    add(`${c}_concrete_powder`, `${n} Concrete Powder`, `${c}_concrete_powder`, { ...soil(0.5, 'sand'), gravity: true });
    add(`${c}_stained_glass`, `${n} Stained Glass`, `${c}_stained_glass`, { hardness: 0.3, sound: 'glass', translucent: true, opacity: 1, drops: () => [] });
    add(`${c}_stained_glass_pane`, `${n} Stained Glass Pane`, `${c}_stained_glass`, { hardness: 0.3, sound: 'glass', shape: 'boxes', opaque: false, opacity: 0, translucent: true, connects: true, boxes: paneBoxes, select: () => [7, 0, 7, 9, 16, 9], drops: () => [] });
  }

  // ── Slabs & stairs for stone-likes ────────────────────────────────────────────────────────────
  const STONEY: [string, string, string | string[], Partial<BlockDef>][] = [
    ['stone', 'Stone', 'stone', rock(1.5)], ['smooth_stone', 'Smooth Stone', ['smooth_stone', 'smooth_stone', 'smooth_stone_slab_side'], rock(2)], ['mossy_cobblestone', 'Mossy Cobblestone', 'mossy_cobblestone', rock(2)],
    ['mossy_stone_brick', 'Mossy Stone Brick', 'mossy_stone_bricks', rock(1.5)], ['granite', 'Granite', 'granite', rock(1.5)], ['diorite', 'Diorite', 'diorite', rock(1.5)], ['andesite', 'Andesite', 'andesite', rock(1.5)],
    ['cobbled_deepslate', 'Cobbled Deepslate', 'cobbled_deepslate', rock(3.5)], ['deepslate_brick', 'Deepslate Brick', 'deepslate_bricks', rock(3.5)], ['deepslate_tile', 'Deepslate Tile', 'deepslate_tiles', rock(3.5)], ['polished_deepslate', 'Polished Deepslate', 'polished_deepslate', rock(3.5)],
    ['red_sandstone', 'Red Sandstone', ['red_sandstone_top', 'red_sandstone_bottom', 'red_sandstone_side'], rock(0.8)], ['smooth_sandstone', 'Smooth Sandstone', 'smooth_sandstone', rock(2)], ['quartz', 'Quartz', 'quartz_block', rock(0.8)],
    ['purpur', 'Purpur', 'purpur_block', rock(1.5)], ['end_stone_brick', 'End Stone Brick', 'end_stone_bricks', rock(3)], ['prismarine', 'Prismarine', 'prismarine', rock(1.5)], ['prismarine_brick', 'Prismarine Brick', 'prismarine_bricks', rock(1.5)], ['dark_prismarine', 'Dark Prismarine', 'dark_prismarine', rock(1.5)],
    ['nether_brick', 'Nether Brick', 'nether_bricks', rock(2)], ['red_nether_brick', 'Red Nether Brick', 'red_nether_bricks', rock(2)], ['blackstone', 'Blackstone', 'blackstone', rock(1.5)], ['polished_blackstone_brick', 'Polished Blackstone Brick', 'polished_blackstone_bricks', rock(1.5)], ['polished_basalt_pillar', 'Polished Basalt', 'polished_basalt_side', rock(1.25)],
  ];
  const FULL: Record<string, string> = { smooth_stone: 'smooth_stone', deepslate_brick: 'deepslate_bricks', deepslate_tile: 'deepslate_tiles', mossy_stone_brick: 'mossy_stone_bricks', quartz: 'quartz_block', purpur: 'purpur_block', end_stone_brick: 'end_stone_bricks', prismarine_brick: 'prismarine_bricks', nether_brick: 'nether_bricks', red_nether_brick: 'red_nether_bricks', polished_blackstone_brick: 'polished_blackstone_bricks', polished_basalt_pillar: 'polished_basalt' };
  for (const [k, n, tex, o] of STONEY) shaped(k, n, tex, o, FULL[k] ?? k);
  add('stone_brick_wall', 'Stone Brick Wall', 'stone_bricks', { ...rock(1.5), shape: 'boxes', opaque: false, opacity: 0, connects: true, collision: fenceBoxes(24), select: () => [4, 0, 4, 12, 16, 12], boxes: (_m, conn) => { const out: Box[] = [[4, 0, 4, 12, 16, 12]]; if (conn & 1) out.push([5, 0, 12, 11, 14, 16]); if (conn & 2) out.push([0, 0, 5, 4, 14, 11]); if (conn & 4) out.push([5, 0, 0, 11, 14, 4]); if (conn & 8) out.push([12, 0, 5, 16, 14, 11]); return out; } });
  add('cobblestone_wall', 'Cobblestone Wall', 'cobblestone', { ...rock(2), shape: 'boxes', opaque: false, opacity: 0, connects: true, collision: fenceBoxes(24), select: () => [4, 0, 4, 12, 16, 12], boxes: (_m, conn) => { const out: Box[] = [[4, 0, 4, 12, 16, 12]]; if (conn & 1) out.push([5, 0, 12, 11, 14, 16]); if (conn & 2) out.push([0, 0, 5, 4, 14, 11]); if (conn & 4) out.push([5, 0, 0, 11, 14, 4]); if (conn & 8) out.push([12, 0, 5, 16, 14, 11]); return out; } });
  add('end_gateway', 'End Gateway', 'end_portal_0', { shape: 'cube', anim: true, emit: 15, hardness: -1, drops: () => [] });
  add('stone_pressure_plate','Stone Pressure Plate','stone',{hardness:.5,shape:'boxes',opaque:false,opacity:0,solid:false,boxes:()=>[[1,0,1,15,1,15]]});
  add('reinforced_deepslate','Reinforced Deepslate','deepslate_tiles',{...rock(-1),drops:()=>[]});
  add('end_crystal_block','End Crystal','end_crystal',{shape:'boxes',opaque:false,opacity:0,cutout:true,emit:15,hardness:0,boxes:()=>[[3,0,3,13,16,13]],drops:()=>[]});
  add('mangrove_roots','Mangrove Roots','mangrove_roots',{...wood(.7),cutout:true,opaque:false,opacity:1});
  add('mushroom_stem','Mushroom Stem','mushroom_stem',{hardness:.2,tool:'axe',sound:'wood',drops:()=>[]});
  for(const color of ['red','brown'])add(`${color}_mushroom_block`,`${cap(color)} Mushroom Block`,`${color}_mushroom_block`,{hardness:.2,tool:'axe',sound:'wood',drops:(_m,_t,r)=>r()<.5?one(`${color}_mushroom`):[]});
  // Appended last so existing saves keep their block ids. Anvils chip with use; frosted ice is Frost Walker's.
  const anvilBoxes = (m: number): Box[] => [rotBox([2, 0, 2, 14, 4, 14], m & 3), rotBox([4, 4, 3, 12, 5, 13], m & 3), rotBox([6, 5, 4, 10, 10, 12], m & 3), rotBox([3, 10, 0, 13, 16, 16], m & 3)];
  add('chipped_anvil', 'Chipped Anvil', ['chipped_anvil_top', 'anvil_side', 'anvil_side'], { ...rock(5), shape: 'boxes', opaque: false, opacity: 0, gravity: true, boxes: anvilBoxes });
  add('damaged_anvil', 'Damaged Anvil', ['damaged_anvil_top', 'anvil_side', 'anvil_side'], { ...rock(5), shape: 'boxes', opaque: false, opacity: 0, gravity: true, boxes: anvilBoxes });
  add('frosted_ice', 'Frosted Ice', 'frosted_ice', { hardness: 0.5, sound: 'glass', translucent: true, opacity: 1, drops: () => [] });
  // Campfire (Java model): two logs along z, two across on top, an ash bed; bit 4 = lit.
  const campBoxes = (m: number): Box[] => [rotBox([1, 0, 0, 5, 4, 16], m & 3), rotBox([11, 0, 0, 15, 4, 16], m & 3), rotBox([0, 3, 11, 16, 7, 15], m & 3), rotBox([0, 3, 1, 16, 7, 5], m & 3), rotBox([5, 0, 0, 11, 1, 16], m & 3)];
  add('campfire', 'Campfire', ['campfire_log_end', 'campfire_log_end', 'campfire_log'], { ...wood(2), flammable: false, shape: 'boxes', opaque: false, opacity: 0, emit: 15, texMode: 'meta',
    metaTex: Array.from({ length: 8 }, (_, m) => texList(m & 4 ? ['campfire_log_end', 'campfire_log_end', 'campfire_log_lit'] : ['campfire_log_end', 'campfire_log_end', 'campfire_log'])),
    boxes: campBoxes, collision: () => [[0, 0, 0, 16, 7, 16]], select: () => [0, 0, 0, 16, 7, 16], drops: () => [{ id: 'charcoal', n: 2 }] });
  // Pressure plates (see plates.ts): meta is the signal; any signal draws the plate pressed in.
  const plateBoxes = (m: number): Box[] => [[1, 0, 1, 15, m ? 0.5 : 1, 15]];
  const plate = { shape: 'boxes' as const, opaque: false, opacity: 0, solid: false, boxes: plateBoxes, select: (m: number): Box => plateBoxes(m)[0] };
  Object.assign(defs[defs.findIndex((d) => d.key === 'stone_pressure_plate')], rock(0.5, 0), plate);
  for (const w of WOOD_KINDS) add(`${w}_pressure_plate`, `${cap(w)} Pressure Plate`, `${w}_planks`, { ...wood(0.5), flammable: false, ...plate });
  add('light_weighted_pressure_plate', 'Light Weighted Pressure Plate', 'gold_block', { ...rock(0.5, 0), ...plate });
  add('heavy_weighted_pressure_plate', 'Heavy Weighted Pressure Plate', 'iron_block', { ...rock(0.5, 0), ...plate });
  // Iron doors and trapdoors: only power (a plate) opens them.
  add('iron_door', 'Iron Door', 'iron_door_bottom', {
    ...rock(5, 0), shape: 'boxes', opaque: false, opacity: 0, cutout: true, texMode: 'meta', item: 'iron_door', connects: true, door: true,
    metaTex: Array.from({ length: 16 }, (_, m) => texList(m & 8 ? 'iron_door_top' : 'iron_door_bottom')), boxes: (m, conn) => [doorBox(m, conn)], drops: () => one('iron_door'),
  });
  add('iron_trapdoor', 'Iron Trapdoor', 'iron_trapdoor', { ...rock(5, 0), shape: 'boxes', opaque: false, opacity: 0, cutout: true, boxes: (m) => [m & 4 ? rotBox([0, 0, 13, 16, 16, 16], m & 3) : m & 8 ? [0, 13, 0, 16, 16, 16] : [0, 0, 0, 16, 3, 16]] });
  void L;
}
