/** Animal drops, foods, horse armor and mob buckets (registered after the core item set). */
import { reg, food, shaped, shapeless, items, SMELT } from './items';
import { L } from './textures';
import { DYE_COLORS, woolId } from './animals';

/** What a campfire cooks (30 s each, up to four at once). */
export const CAMPFIRE_COOK: Record<string, string> = {};
export function defineAnimalItems(): void {
  food('rabbit', 'Raw Rabbit', 3, 1.8); food('cooked_rabbit', 'Cooked Rabbit', 5, 6); food('rabbit_stew', 'Rabbit Stew', 10, 12); food('mushroom_stew', 'Mushroom Stew', 6, 7.2);
  food('golden_carrot', 'Golden Carrot', 6, 14.4); food('cookie', 'Cookie', 2, 0.4); food('pumpkin_pie', 'Pumpkin Pie', 8, 4.8);
  for (const id of ['rabbit_stew', 'mushroom_stew']) items[id].stack = 1;
  for (const id of ['rabbit', 'cooked_rabbit', 'rabbit_stew', 'mushroom_stew', 'golden_carrot', 'cookie', 'pumpkin_pie']) items[id].flat = true;
  reg('rabbit_foot', "Rabbit's Foot", 'rabbit_foot'); reg('armadillo_scute', 'Armadillo Scute', 'armadillo_scute'); reg('goat_horn', 'Goat Horn', 'goat_horn', { stack: 1 });
  for (const [id, name] of [['leather_horse_armor', 'Leather Horse Armor'], ['iron_horse_armor', 'Iron Horse Armor'], ['golden_horse_armor', 'Golden Horse Armor'], ['diamond_horse_armor', 'Diamond Horse Armor']]) reg(id, name, id, { stack: 1 });
  reg('carrot_on_a_stick', 'Carrot on a Stick', 'carrot_on_a_stick', { stack: 1, durability: 25 });
  for (const [id, name] of [['cod_bucket', 'Bucket of Cod'], ['salmon_bucket', 'Bucket of Salmon'], ['tropical_fish_bucket', 'Bucket of Tropical Fish'], ['pufferfish_bucket', 'Bucket of Pufferfish'], ['axolotl_bucket', 'Bucket of Axolotl'], ['tadpole_bucket', 'Bucket of Tadpole']]) reg(id, name, id, { stack: 1 });
  // Villager trade goods (decorations are items only for now: they can't be placed).
  food('suspicious_stew', 'Suspicious Stew', 6, 7.2); food('cake', 'Cake', 14, 2.8); items.suspicious_stew.stack = 1; items.cake.stack = 1; items.cake.flat = true; items.suspicious_stew.flat = true;
  reg('glistering_melon_slice', 'Glistering Melon Slice', 'glistering_melon_slice'); reg('painting', 'Painting', 'painting'); reg('item_frame', 'Item Frame', 'item_frame');
  reg('white_banner', 'White Banner', 'white_banner', { stack: 16 }); reg('globe_banner_pattern', 'Banner Pattern', 'globe_banner_pattern', { stack: 1 }); items.campfire.flat = true; items.campfire.icon = L('campfire');
  shaped('glistering_melon_slice', 1, ['nnn', 'nmn', 'nnn'], { n: 'gold_nugget', m: 'melon_slice' });
  shaped('cake', 1, ['mmm', 'ses', 'www'], { m: 'milk_bucket', s: 'sugar', e: 'egg', w: 'wheat' });
  shaped('painting', 1, ['sss', 'sws', 'sss'], { s: 'stick', w: '#wool' }); shaped('item_frame', 1, ['sss', 'sls', 'sss'], { s: 'stick', l: 'leather' });
  // Banners in all 16 colours (6 matching wool + a stick); they hang on walls or stand on the floor.
  for (const c of DYE_COLORS) { const id = `${c}_banner`; if (!items[id]) reg(id, `${c.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')} Banner`, id, { stack: 16 }); if (items[woolId(c)]) shaped(id, 1, ['www', 'www', ' s '], { w: woolId(c), s: 'stick' }); } if (items.coal) shaped('campfire', 1, [' s ', 'scs', 'lll'], { s: 'stick', c: 'coal', l: '#logs' });
  SMELT.rabbit = 'cooked_rabbit';
  for (const [raw, done] of Object.entries({ beef: 'steak', porkchop: 'cooked_porkchop', chicken: 'cooked_chicken', mutton: 'cooked_mutton', rabbit: 'cooked_rabbit', cod: 'cooked_cod', salmon: 'cooked_salmon', potato: 'baked_potato', kelp: 'dried_kelp' })) if (items[raw] && items[done]) CAMPFIRE_COOK[raw] = done;
  shaped('golden_carrot', 1, ['nnn', 'ncn', 'nnn'], { n: 'gold_nugget', c: 'carrot' });
  if (items.cocoa_beans) shaped('cookie', 8, ['wcw'], { w: 'wheat', c: 'cocoa_beans' });
  shapeless('pumpkin_pie', 1, 'pumpkin', 'sugar', 'egg');
  if (items.brown_mushroom && items.baked_potato) shapeless('rabbit_stew', 1, 'cooked_rabbit', 'carrot', 'baked_potato', 'brown_mushroom', 'bowl');
  if (items.brown_mushroom && items.red_mushroom) shapeless('mushroom_stew', 1, 'brown_mushroom', 'red_mushroom', 'bowl');
  shaped('leather_horse_armor', 1, ['l l', 'lll', 'l l'], { l: 'leather' });
  shaped('carrot_on_a_stick', 1, ['r ', ' c'], { r: 'fishing_rod', c: 'carrot' });
}
