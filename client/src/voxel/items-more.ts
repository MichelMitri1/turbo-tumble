/** Items, foods, recipes and smelting for the expanded block set. */
import { reg, food, shaped, shapeless, items, SMELT, TAGS } from './items';
import { DYES } from './textures-more';
import { WOOD_KINDS, BOAT_WOODS } from './wood-kinds';
import { byKey } from './blocks';
import { defineAnimalItems } from './items-animals';

export function defineMoreItems(): void {
  reg('nether_brick','Nether Brick','brick_item');SMELT.netherrack='nether_brick';
  // Netherite tier
  for (const [kind, dmg, cd] of [['pickaxe', 6, 0.83], ['axe', 10, 1], ['shovel', 6.5, 1], ['sword', 8, 0.625], ['hoe', 1, 0.25]] as [string, number, number][]) {
    reg(`netherite_${kind}`, `Netherite ${kind[0].toUpperCase() + kind.slice(1)}`, `netherite_${kind}`, { stack: 1, tool: { kind: kind as 'pickaxe', tier: 4, speed: kind === 'sword' ? 1.5 : 9, damage: dmg, durability: 2031, cooldown: cd } });
  }
  reg('netherite_ingot', 'Netherite Ingot', 'netherite_ingot'); reg('netherite_scrap', 'Netherite Scrap', 'netherite_scrap');
  reg('copper_ingot', 'Copper Ingot', 'copper_ingot'); reg('raw_copper', 'Raw Copper', 'raw_iron'); reg('emerald', 'Emerald', 'emerald'); reg('quartz', 'Nether Quartz', 'quartz'); reg('amethyst_shard', 'Amethyst Shard', 'amethyst_shard');
  reg('ender_pearl', 'Ender Pearl', 'ender_pearl', { stack: 16 }); reg('eye_of_ender', 'Eye of Ender', 'eye_of_ender'); reg('blaze_rod', 'Blaze Rod', 'blaze_rod', { fuel: 2400 }); reg('blaze_powder', 'Blaze Powder', 'blaze_powder');
  reg('magma_cream', 'Magma Cream', 'magma_cream'); reg('ghast_tear', 'Ghast Tear', 'ghast_tear'); reg('nether_wart', 'Nether Wart', 'nether_wart', { block: byKey.nether_wart.id }); reg('nether_star', 'Nether Star', 'nether_star');
  reg('shulker_shell', 'Shulker Shell', 'shulker_shell'); reg('elytra', 'Elytra', 'elytra', { stack: 1, durability: 432 }); reg('end_crystal', 'End Crystal', 'end_crystal'); reg('dragon_breath', "Dragon's Breath", 'glass_bottle');
  reg('iron_nugget', 'Iron Nugget', 'iron_nugget'); reg('gold_nugget', 'Gold Nugget', 'gold_nugget'); reg('bone_meal', 'Bone Meal', 'bone_meal'); reg('slime_ball', 'Slimeball', 'slime_ball');
  reg('prismarine_shard', 'Prismarine Shard', 'prismarine_shard'); reg('prismarine_crystals', 'Prismarine Crystals', 'prismarine_crystals'); reg('nautilus_shell', 'Nautilus Shell', 'nautilus_shell'); reg('heart_of_the_sea', 'Heart of the Sea', 'heart_of_the_sea');
  reg('glass_bottle', 'Glass Bottle', 'glass_bottle'); reg('water_bottle', 'Water Bottle', 'water_bottle', { stack: 1 }); reg('honeycomb', 'Honeycomb', 'honeycomb'); reg('saddle', 'Saddle', 'saddle', { stack: 1 }); reg('totem_of_undying', 'Totem of Undying', 'totem_of_undying', { stack: 1 });
  reg('compass', 'Compass', 'compass', { stack: 1 }); reg('clock', 'Clock', 'clock', { stack: 1 }); reg('fire_charge', 'Fire Charge', 'fire_charge'); reg('crossbow', 'Crossbow', 'crossbow', { stack: 1, durability: 465 }); reg('trident', 'Trident', 'trident', { stack: 1, durability: 250, tool: { kind: 'sword', tier: 1, speed: 1.5, damage: 9, durability: 250, cooldown: 0.9 } });
  reg('wither_skeleton_skull', 'Wither Skeleton Skull', 'wither_skeleton_skull'); reg('egg', 'Egg', 'egg', { stack: 16 }); reg('milk_bucket', 'Milk Bucket', 'milk_bucket', { stack: 1 }); reg('name_tag', 'Name Tag', 'name_tag'); reg('lead', 'Lead', 'lead');
  reg('ink_sac', 'Ink Sac', 'ink_sac'); reg('glow_ink_sac', 'Glow Ink Sac', 'glow_ink_sac'); reg('phantom_membrane', 'Phantom Membrane', 'phantom_membrane'); reg('rabbit_hide', 'Rabbit Hide', 'rabbit_hide'); reg('scute', 'Scute', 'scute');
  reg('enchanted_book', 'Enchanted Book', 'enchanted_book', { stack: 1 }); reg('experience_bottle', "Bottle o' Enchanting", 'experience_bottle'); reg('writable_book', 'Book and Quill', 'book_and_quill', { stack: 1 }); reg('map', 'Map', 'map_item');
  reg('cocoa_beans', 'Cocoa Beans', 'cocoa_beans', { block: byKey.cocoa.id }); reg('melon_seeds', 'Melon Seeds', 'wheat_seeds'); reg('pumpkin_seeds', 'Pumpkin Seeds', 'wheat_seeds'); reg('beetroot_seeds', 'Beetroot Seeds', 'beetroot_seeds', { block: byKey.beetroots.id });
  reg('kelp_item', 'Kelp', 'kelp_item', { block: byKey.kelp.id }); reg('bamboo_item', 'Bamboo', 'bamboo'); reg('brick_item', 'Brick', 'brick_item');
  // Foods
  food('golden_apple', 'Golden Apple', 4, 9.6); food('carrot', 'Carrot', 3, 3.6); food('potato', 'Potato', 1, 0.6); food('baked_potato', 'Baked Potato', 5, 6); food('beetroot', 'Beetroot', 1, 1.2);
  food('melon_slice', 'Melon Slice', 2, 1.2); food('sweet_berries', 'Sweet Berries', 2, 0.4); food('glow_berries', 'Glow Berries', 2, 0.4); food('dried_kelp', 'Dried Kelp', 1, 0.6); food('chorus_fruit', 'Chorus Fruit', 4, 2.4); reg('popped_chorus_fruit', 'Popped Chorus Fruit', 'popped_chorus_fruit');
  items.carrot.block = byKey.carrots.id; items.potato.block = byKey.potatoes.id; items.sweet_berries.block = byKey.sweet_berry_bush.id;
  for (const id of ['golden_apple', 'carrot', 'potato', 'baked_potato', 'beetroot', 'melon_slice', 'sweet_berries', 'glow_berries', 'dried_kelp', 'chorus_fruit']) items[id].flat = true;
  // Fuels
  for (const w of WOOD_KINDS) for (const k of ['planks', 'log', 'slab', 'stairs', 'fence', 'fence_gate', 'door', 'trapdoor']) { const it = items[`${w}_${k}`]; if (it && !it.fuel && w !== 'crimson' && w !== 'warped') it.fuel = k === 'slab' ? 150 : k === 'door' ? 200 : 300; }
  items.bamboo.fuel = 50; items.scaffolding.fuel = 400; items.dried_kelp.fuel = 200; items.hay_block.fuel = 100;
  for (const c of Object.keys(DYES)) { const w = items[c === 'white' ? 'wool' : `${c}_wool`]; if (w) w.fuel = 100; const cp = items[`${c}_carpet`]; if (cp) cp.fuel = 67; }
  // Smelting
  Object.assign(SMELT, {
    raw_copper: 'copper_ingot', copper_ore: 'copper_ingot', deepslate_copper_ore: 'copper_ingot', deepslate_iron_ore: 'iron_ingot', deepslate_gold_ore: 'gold_ingot', deepslate_coal_ore: 'coal', deepslate_diamond_ore: 'diamond', emerald_ore: 'emerald', deepslate_emerald_ore: 'emerald',
    nether_gold_ore: 'gold_ingot', nether_quartz_ore: 'quartz', ancient_debris: 'netherite_scrap', netherrack: 'brick_item', stone: 'smooth_stone', sandstone: 'smooth_sandstone', red_sandstone: 'smooth_red_sandstone', stone_bricks: 'cracked_stone_bricks', nether_bricks: 'cracked_nether_bricks',
    potato: 'baked_potato', kelp_item: 'dried_kelp', chorus_fruit: 'popped_chorus_fruit', wet_sponge: 'sponge', cactus: 'green_dye', sea_pickle: 'lime_dye', cobbled_deepslate: 'deepslate', basalt: 'smooth_basalt',
    jungle_log: 'charcoal', dark_oak_log: 'charcoal', mangrove_log: 'charcoal', cherry_log: 'charcoal', pale_oak_log: 'charcoal',
  });
  for (const c of Object.keys(DYES)) { SMELT[`${c}_terracotta`] = `${c}_terracotta`; reg(`${c}_dye`, `${c.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')} Dye`, 'bone_meal'); }
  SMELT.clay = 'terracotta';
  delete SMELT['white_terracotta']; delete SMELT.cactus; delete SMELT.sea_pickle; delete SMELT.basalt;
  // Recipes
  TAGS['#stone_bricks'] = ['stone_bricks'];
  for (const w of WOOD_KINDS) {
    shaped(`${w}_slab`, 6, ['ppp'], { p: `${w}_planks` }); shaped(`${w}_stairs`, 4, ['p  ', 'pp ', 'ppp'], { p: `${w}_planks` });
    shaped(`${w}_fence`, 3, ['psp', 'psp'], { p: `${w}_planks`, s: 'stick' }); shaped(`${w}_fence_gate`, 1, ['sps', 'sps'], { p: `${w}_planks`, s: 'stick' });
    shaped(`${w}_door`, 3, ['pp', 'pp', 'pp'], { p: `${w}_planks` }); shaped(`${w}_trapdoor`, 2, ['ppp', 'ppp'], { p: `${w}_planks` });
    shaped(`${w}_pressure_plate`, 1, ['pp'], { p: `${w}_planks` }); const plate = items[`${w}_pressure_plate`]; if (plate && w !== 'crimson' && w !== 'warped') plate.fuel = 300;
  }
  // Pressure plates and the iron door/trapdoor they open.
  shaped('stone_pressure_plate', 1, ['ss'], { s: 'stone' }); shaped('light_weighted_pressure_plate', 1, ['gg'], { g: 'gold_ingot' }); shaped('heavy_weighted_pressure_plate', 1, ['ii'], { i: 'iron_ingot' });
  shaped('iron_door', 3, ['ii', 'ii', 'ii'], { i: 'iron_ingot' }); shaped('iron_trapdoor', 1, ['ii', 'ii'], { i: 'iron_ingot' });
  // Boats: five planks in a U. They burn for 60 s.
  for (const w of BOAT_WOODS) { reg(`${w}_boat`, `${w.split('_').map((x) => x[0].toUpperCase() + x.slice(1)).join(' ')} Boat`, `${w}_boat`, { stack: 1, fuel: 1200 }); shaped(`${w}_boat`, 1, ['p p', 'ppp'], { p: `${w}_planks` }); }
  const stoney: [string, string][] = [['stone', 'stone'], ['smooth_stone', 'smooth_stone'], ['mossy_cobblestone', 'mossy_cobblestone'], ['mossy_stone_brick', 'mossy_stone_bricks'], ['granite', 'granite'], ['diorite', 'diorite'], ['andesite', 'andesite'], ['cobbled_deepslate', 'cobbled_deepslate'], ['deepslate_brick', 'deepslate_bricks'], ['deepslate_tile', 'deepslate_tiles'], ['polished_deepslate', 'polished_deepslate'], ['red_sandstone', 'red_sandstone'], ['smooth_sandstone', 'smooth_sandstone'], ['quartz', 'quartz_block'], ['purpur', 'purpur_block'], ['end_stone_brick', 'end_stone_bricks'], ['prismarine', 'prismarine'], ['prismarine_brick', 'prismarine_bricks'], ['dark_prismarine', 'dark_prismarine'], ['nether_brick', 'nether_bricks'], ['red_nether_brick', 'red_nether_bricks'], ['blackstone', 'blackstone'], ['polished_blackstone_brick', 'polished_blackstone_bricks']];
  for (const [k, m] of stoney) { shaped(`${k}_slab`, 6, ['mmm'], { m }); shaped(`${k}_stairs`, 4, ['m  ', 'mm ', 'mmm'], { m }); }
  shaped('stone_brick_wall', 6, ['sss', 'sss'], { s: 'stone_bricks' }); shaped('cobblestone_wall', 6, ['ccc', 'ccc'], { c: 'cobblestone' });
  shaped('nether_bricks', 1, ['bb', 'bb'], { b: 'nether_brick' }); shaped('nether_brick_fence', 6, ['bnb', 'bnb'], { b: 'nether_bricks', n: 'nether_brick' }); shaped('red_nether_bricks', 1, ['wb', 'bw'], { w: 'nether_wart', b: 'nether_brick' });
  shaped('quartz_block', 1, ['qq', 'qq'], { q: 'quartz' }); shaped('quartz_pillar', 2, ['q', 'q'], { q: 'quartz_block' }); shaped('chiseled_quartz_block', 1, ['q', 'q'], { q: 'quartz_slab' });
  shaped('purpur_block', 4, ['pp', 'pp'], { p: 'popped_chorus_fruit' }); shaped('purpur_pillar', 1, ['p', 'p'], { p: 'purpur_slab' }); shaped('end_rod', 4, ['b', 'p'], { b: 'blaze_rod', p: 'popped_chorus_fruit' });
  shaped('end_stone_bricks', 4, ['ee', 'ee'], { e: 'end_stone' }); shaped('end_crystal', 1, ['ggg', 'geg', 'gtg'], { g: 'glass', e: 'eye_of_ender', t: 'ghast_tear' });
  shapeless('eye_of_ender', 1, 'ender_pearl', 'blaze_powder'); shapeless('blaze_powder', 2, 'blaze_rod'); shapeless('magma_cream', 1, 'blaze_powder', 'slime_ball'); shaped('fire_charge', 3, ['bc', 'g '], { b: 'blaze_powder', c: '#coal', g: 'gunpowder' });
  shaped('golden_apple', 1, ['ggg', 'gag', 'ggg'], { g: 'gold_ingot', a: 'apple' }); shaped('iron_nugget', 9, ['i'], { i: 'iron_ingot' }); shaped('iron_ingot', 1, ['nnn', 'nnn', 'nnn'], { n: 'iron_nugget' }); shaped('gold_nugget', 9, ['g'], { g: 'gold_ingot' }); shaped('gold_ingot', 1, ['nnn', 'nnn', 'nnn'], { n: 'gold_nugget' });
  shapeless('netherite_ingot', 1, 'netherite_scrap', 'netherite_scrap', 'netherite_scrap', 'netherite_scrap', 'gold_ingot', 'gold_ingot', 'gold_ingot', 'gold_ingot');
  for (const kind of ['pickaxe', 'axe', 'shovel', 'sword', 'hoe', 'helmet', 'chestplate', 'leggings', 'boots']) shapeless(`netherite_${kind}`, 1, `diamond_${kind}`, 'netherite_ingot');
  shaped('lantern', 1, ['nnn', 'ntn', 'nnn'], { n: 'iron_nugget', t: 'torch' }); shaped('soul_lantern', 1, ['nnn', 'ntn', 'nnn'], { n: 'iron_nugget', t: 'soul_torch' }); shaped('soul_torch', 4, ['c', 's', 'o'], { c: '#coal', s: 'stick', o: 'soul_soil' }); shaped('chain', 1, ['n', 'i', 'n'], { n: 'iron_nugget', i: 'iron_ingot' });
  shaped('iron_bars', 16, ['iii', 'iii'], { i: 'iron_ingot' }); shaped('glass_pane', 16, ['ggg', 'ggg'], { g: 'glass' }); shaped('rail', 16, ['i i', 'isi', 'i i'], { i: 'iron_ingot', s: 'stick' });
  shaped('enchanting_table', 1, [' b ', 'dod', 'ooo'], { b: 'book', d: 'diamond', o: 'obsidian' }); shaped('anvil', 1, ['bbb', ' i ', 'iii'], { b: 'iron_block', i: 'iron_ingot' }); shaped('cauldron', 1, ['i i', 'i i', 'iii'], { i: 'iron_ingot' }); shaped('brewing_stand', 1, [' b ', 'ccc'], { b: 'blaze_rod', c: 'cobblestone' });
  shaped('barrel', 1, ['psp', 'p p', 'psp'], { p: '#planks', s: 'oak_slab' }); shaped('smoker', 1, [' l ', 'lfl', ' l '], { l: '#logs', f: 'furnace' }); shaped('blast_furnace', 1, ['iii', 'ifi', 'sss'], { i: 'iron_ingot', f: 'furnace', s: 'smooth_stone' }); shaped('composter', 1, ['s s', 's s', 'sss'], { s: 'oak_slab' });
  shaped('stonecutter', 1, [' i ', 'sss'], { i: 'iron_ingot', s: 'stone' }); shaped('grindstone', 1, ['sps', 'w w'], { s: 'stick', p: 'stone_slab', w: '#planks' }); shaped('lectern', 1, ['sss', ' b ', ' s '], { s: 'oak_slab', b: 'bookshelf' }); shaped('loom', 1, ['tt', 'pp'], { t: 'string', p: '#planks' });
  shaped('fletching_table', 1, ['ff', 'pp', 'pp'], { f: 'flint', p: '#planks' }); shaped('smithing_table', 1, ['ii', 'pp', 'pp'], { i: 'iron_ingot', p: '#planks' }); shaped('cartography_table', 1, ['pp', 'ww', 'ww'], { p: 'paper', w: '#planks' });
  shaped('scaffolding', 6, ['bsb', 'b b', 'b b'], { b: 'bamboo_item', s: 'string' }); shaped('hay_block', 1, ['www', 'www', 'www'], { w: 'wheat' }); shapeless('wheat', 9, 'hay_block'); shaped('bone_block', 1, ['bbb', 'bbb', 'bbb'], { b: 'bone_meal' }); shapeless('bone_meal', 3, 'bone'); shapeless('bone_meal', 9, 'bone_block');
  shaped('melon', 1, ['mmm', 'mmm', 'mmm'], { m: 'melon_slice' }); shapeless('melon_seeds', 1, 'melon_slice'); shapeless('pumpkin_seeds', 4, 'pumpkin'); shaped('dried_kelp_block', 1, ['kkk', 'kkk', 'kkk'], { k: 'dried_kelp' });
  shaped('amethyst_block', 1, ['aa', 'aa'], { a: 'amethyst_shard' }); shaped('sea_lantern', 1, ['sps', 'ppp', 'sps'], { s: 'prismarine_shard', p: 'prismarine_crystals' }); shaped('prismarine', 1, ['ss', 'ss'], { s: 'prismarine_shard' }); shaped('prismarine_bricks', 1, ['sss', 'sss', 'sss'], { s: 'prismarine_shard' }); shaped('dark_prismarine', 1, ['sss', 'sis', 'sss'], { s: 'prismarine_shard', i: 'ink_sac' });
  shaped('copper_block', 1, ['cc', 'cc'], { c: 'copper_ingot' }); shaped('emerald_block', 1, ['eee', 'eee', 'eee'], { e: 'emerald' }); shapeless('emerald', 9, 'emerald_block');
  shaped('cut_sandstone', 4, ['ss', 'ss'], { s: 'sandstone' }); shaped('chiseled_sandstone', 1, ['s', 's'], { s: 'sandstone_slab' }); shaped('cut_red_sandstone', 4, ['ss', 'ss'], { s: 'red_sandstone' }); shaped('chiseled_stone_bricks', 1, ['s', 's'], { s: 'stone_brick_slab' }); shapeless('mossy_stone_bricks', 1, 'stone_bricks', 'vine');
  shaped('polished_deepslate', 4, ['dd', 'dd'], { d: 'cobbled_deepslate' }); shaped('deepslate_bricks', 4, ['dd', 'dd'], { d: 'polished_deepslate' }); shaped('deepslate_tiles', 4, ['dd', 'dd'], { d: 'deepslate_bricks' }); shaped('polished_basalt', 4, ['bb', 'bb'], { b: 'basalt' }); shaped('polished_blackstone_bricks', 4, ['bb', 'bb'], { b: 'blackstone' });
  shaped('packed_ice', 1, ['iii', 'iii', 'iii'], { i: 'ice' }); shaped('blue_ice', 1, ['iii', 'iii', 'iii'], { i: 'packed_ice' }); shaped('moss_carpet', 3, ['mm'], { m: 'moss_block' }); shapeless('coarse_dirt', 4, 'dirt', 'dirt', 'gravel', 'gravel'); shaped('mud_bricks', 4, ['mm', 'mm'], { m: 'packed_mud' });
  shaped('crafting_table', 1, ['pp', 'pp'], { p: '#planks' }); shaped('bookshelf', 1, ['ppp', 'bbb', 'ppp'], { p: '#planks', b: 'book' }); shaped('beehive', 1, ['ppp', 'hhh', 'ppp'], { p: '#planks', h: 'honeycomb' }); shaped('target', 1, [' r ', 'rhr', ' r '], { r: 'redstone', h: 'hay_block' });
  shaped('note_block', 1, ['ppp', 'prp', 'ppp'], { p: '#planks', r: 'redstone' }); shaped('jukebox', 1, ['ppp', 'pdp', 'ppp'], { p: '#planks', d: 'diamond' }); shaped('piston', 1, ['ppp', 'cic', 'crc'], { p: '#planks', c: 'cobblestone', i: 'iron_ingot', r: 'redstone' }); shaped('dispenser', 1, ['ccc', 'cbc', 'crc'], { c: 'cobblestone', b: 'bow', r: 'redstone' });
  shaped('crossbow', 1, ['sis', 'tjt', ' s '], { s: 'stick', i: 'iron_ingot', t: 'string', j: 'tripwire_hook' }); shaped('compass', 1, [' i ', 'iri', ' i '], { i: 'iron_ingot', r: 'redstone' }); shaped('clock', 1, [' g ', 'grg', ' g '], { g: 'gold_ingot', r: 'redstone' }); shaped('glass_bottle', 3, ['g g', ' g '], { g: 'glass' });
  shaped('lead', 2, ['tt ', 'ts ', '  t'], { t: 'string', s: 'slime_ball' }); shaped('name_tag', 1, ['s', 'p'], { s: 'string', p: 'paper' }); shaped('map', 1, ['ppp', 'pcp', 'ppp'], { p: 'paper', c: 'compass' }); shapeless('writable_book', 1, 'book', 'ink_sac', 'feather');
  for (const c of Object.keys(DYES)) {
    const wool = c === 'white' ? 'wool' : `${c}_wool`;
    if (c !== 'white') shapeless(wool, 1, 'wool', `${c}_dye`);
    shaped(`${c}_carpet`, 3, ['ww'], { w: wool }); shaped(`${c}_terracotta`, 8, ['ttt', 'tdt', 'ttt'], { t: 'terracotta', d: `${c}_dye` });
    shaped(`${c}_concrete_powder`, 8, ['ssg', 'sdg', 'ggg'], { s: 'sand', g: 'gravel', d: `${c}_dye` }); shaped(`${c}_stained_glass`, 8, ['ggg', 'gdg', 'ggg'], { g: 'glass', d: `${c}_dye` }); shaped(`${c}_stained_glass_pane`, 16, ['ggg', 'ggg'], { g: `${c}_stained_glass` });
  }
  for (const [dye, src] of [['red', 'poppy'], ['red', 'red_tulip'], ['red', 'rose_bush'], ['yellow', 'dandelion'], ['yellow', 'sunflower'], ['blue', 'cornflower'], ['blue', 'lapis'], ['white', 'bone_meal'], ['white', 'lily_of_the_valley'], ['light_gray', 'oxeye_daisy'], ['light_gray', 'azure_bluet'], ['light_gray', 'white_tulip'], ['magenta', 'allium'], ['magenta', 'lilac'], ['orange', 'tulip'], ['pink', 'peony'], ['pink', 'pink_tulip'], ['light_blue', 'blue_orchid'], ['black', 'ink_sac'], ['black', 'wither_rose'], ['brown', 'cocoa_beans'], ['green', 'cactus'], ['cyan', 'pitcher_plant']]) if (items[src]) shapeless(`${dye}_dye`, src === 'sunflower' || src === 'rose_bush' || src === 'lilac' || src === 'peony' ? 2 : 1, src);
  shapeless('orange_dye', 2, 'red_dye', 'yellow_dye'); shapeless('pink_dye', 2, 'red_dye', 'white_dye'); shapeless('light_blue_dye', 2, 'blue_dye', 'white_dye'); shapeless('lime_dye', 2, 'green_dye', 'white_dye'); shapeless('gray_dye', 2, 'black_dye', 'white_dye'); shapeless('light_gray_dye', 2, 'gray_dye', 'white_dye'); shapeless('cyan_dye', 2, 'blue_dye', 'green_dye'); shapeless('purple_dye', 2, 'blue_dye', 'red_dye'); shapeless('magenta_dye', 2, 'purple_dye', 'pink_dye');
  // Blocks that have no texture-backed block item yet but recipes reference.
  for (const id of ['copper_block', 'emerald_block', 'dried_kelp_block', 'packed_mud', 'mud_bricks', 'smooth_basalt', 'pitcher_plant']) if (!items[id]) reg(id, id.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' '), id === 'copper_block' ? 'copper_ingot' : id === 'emerald_block' ? 'emerald' : id === 'dried_kelp_block' ? 'dried_kelp' : id === 'smooth_basalt' ? 'basalt_top' : 'mud');
  // Crossbow draw stages (render only), the mace and its parts.
  for (const v of ['crossbow_pulling_0', 'crossbow_pulling_1', 'crossbow_pulling_2', 'crossbow_arrow']) reg(v, 'Crossbow', v, { stack: 1, hidden: true });
  reg('mace', 'Mace', 'mace', { stack: 1, durability: 500, tool: { kind: '', tier: 0, speed: 1, damage: 6, durability: 500, cooldown: 1 / 0.6 } });
  reg('heavy_core', 'Heavy Core', 'heavy_core', { stack: 64 }); reg('breeze_rod', 'Breeze Rod', 'breeze_rod');
  shaped('mace', 1, ['h', 'r'], { h: 'heavy_core', r: 'breeze_rod' });
  defineAnimalItems();
}
