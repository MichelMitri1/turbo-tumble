/** Items, tools, food, fuel, smelting and crafting recipes. */
import { ARMOR_MATERIALS, armorInfo } from './equipment';
import { L } from './textures';
import { DYES } from './textures-more';
import { defineMoreItems } from './items-more';
import { defs, byKey, type Stack, type ToolKind } from './blocks';

export interface ItemDef {
  id: string; name: string; icon: number; stack: number;
  /** Block id placed by this item. */
  block?: number;
  /** Render as a flat sprite (true) or a little cube/model (false). */
  flat: boolean;
  tool?: { kind: ToolKind; tier: number; speed: number; damage: number; durability: number; cooldown: number };
  food?: { hunger: number; sat: number };
  fuel?: number;
  durability?: number;
  armor?: NonNullable<ReturnType<typeof armorInfo>>;
  /** Render-only variants (crossbow draw stages) kept out of the creative palette. */
  hidden?: boolean;
}
export const items: Record<string, ItemDef> = {};
export const reg = (id: string, name: string, icon: string, o: Partial<ItemDef> = {}): ItemDef => (items[id] = { id, name, icon: L(icon), stack: 64, flat: true, ...o });

const HIDDEN = new Set(['frosted_ice', 'end_crystal_block', 'air', 'water', 'lava', 'wheat', 'farmland', 'bedrock', 'carrots', 'potatoes', 'beetroots', 'nether_wart', 'sweet_berry_bush', 'cocoa', 'fire', 'soul_fire', 'nether_portal', 'end_portal', 'end_gateway', 'bamboo_leaves', 'cave_vines', 'chorus_plant', 'kelp', 'tall_grass_double', 'large_fern_double', 'dirt_path', 'cocoa']);
const FLAT_ICON: Record<string, string> = { oak_door: 'oak_door_item', bed: 'bed_item', sugar_cane: 'sugar_cane_item', bamboo: 'bamboo', vine: 'vine', glow_lichen: 'glow_lichen', weeping_vines: 'weeping_vines', twisting_vines: 'twisting_vines', rail: 'rail', iron_bars: 'iron_bars', glass_pane: 'glass', chain: 'chain', lantern: 'lantern', soul_lantern: 'soul_lantern', end_rod: 'end_rod', pink_petals: 'pink_petals', pointed_dripstone: 'pointed_dripstone_up', amethyst_cluster: 'amethyst_cluster', mangrove_propagule: 'mangrove_propagule', brewing_stand: 'brewing_stand', bell: 'bell', scaffolding: 'scaffolding_top', hanging_roots: 'hanging_roots', spore_blossom: 'spore_blossom', seagrass: 'seagrass', sea_pickle: 'sea_pickle' };
for (const w of ['birch', 'spruce', 'acacia', 'jungle', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped']) FLAT_ICON[`${w}_door`] = 'oak_door_item';
FLAT_ICON.iron_door = 'iron_door_item';
for (const c of ['tube', 'brain', 'bubble', 'fire', 'horn']) { FLAT_ICON[`${c}_coral`] = `${c}_coral`; FLAT_ICON[`${c}_coral_fan`] = `${c}_coral_fan`; }
for (const c of Object.keys(DYES)) FLAT_ICON[`${c}_stained_glass_pane`] = `${c}_stained_glass`;
for (const d of defs) {
  if (HIDDEN.has(d.key) && d.key !== 'bedrock') continue;
  const flat = d.shape === 'cross' || d.shape === 'torch' || d.shape === 'crop' || d.key === 'ladder' || d.key === 'lily_pad' || d.key in FLAT_ICON;
  items[d.key] = { id: d.key, name: d.name, icon: FLAT_ICON[d.key] ? L(FLAT_ICON[d.key]) : d.tex[4], stack: d.key === 'bed' ? 1 : 64, block: d.id, flat };
  if (d.key.endsWith('_double')) items[d.key].name = d.name;
}
const FUEL: Record<string, number> = { coal: 1600, charcoal: 1600, stick: 100, lava_bucket: 20000, bookshelf: 300, chest: 300, crafting_table: 300, wool: 100, oak_fence: 300, ladder: 300, oak_door: 200 };
for (const w of ['oak', 'birch', 'spruce', 'acacia']) { FUEL[`${w}_log`] = 300; FUEL[`${w}_planks`] = 300; FUEL[`${w}_sapling`] = 100; }
FUEL.oak_slab = 150; FUEL.oak_stairs = 300;

const TIER = { wooden: [0, 2, 59, 'Wooden'], stone: [1, 4, 131, 'Stone'], iron: [2, 6, 250, 'Iron'], golden: [0, 12, 32, 'Golden'], diamond: [3, 8, 1561, 'Diamond'] } as const;
const DAMAGE: Record<string, number[]> = { sword: [4, 5, 6, 4, 7], axe: [7, 9, 9, 7, 9], pickaxe: [2, 3, 4, 2, 5], shovel: [2.5, 3.5, 4.5, 2.5, 5.5], hoe: [1, 1, 1, 1, 1] };
const COOLDOWN: Record<string, number> = { sword: 0.625, axe: 1.1, pickaxe: 0.83, shovel: 1, hoe: 0.5 };
Object.entries(TIER).forEach(([tier, [level, speed, durability, label]], i) => {
  for (const kind of ['pickaxe', 'axe', 'shovel', 'sword', 'hoe'] as const) {
    reg(`${tier}_${kind}`, `${label} ${kind[0].toUpperCase() + kind.slice(1)}`, `${tier}_${kind}`, {
      stack: 1, fuel: tier === 'wooden' ? 200 : undefined,
      tool: { kind, tier: level + 1, speed: kind === 'sword' ? 1.5 : speed, damage: DAMAGE[kind][i], durability, cooldown: COOLDOWN[kind] },
    });
  }
});
reg('shears', 'Shears', 'shears', { stack: 1, tool: { kind: 'shears', tier: 1, speed: 5, damage: 1, durability: 238, cooldown: 0.25 } });
reg('flint_and_steel', 'Flint and Steel', 'flint_and_steel', { stack: 1, tool: { kind: '', tier: 0, speed: 1, damage: 1, durability: 64, cooldown: 0.25 } });
for(const [material,m]of Object.entries(ARMOR_MATERIALS))for(const part of ['helmet','chestplate','leggings','boots']){
 const id=`${material}_${part}`,armor=armorInfo(id)!;reg(id,`${m.label} ${part[0].toUpperCase()+part.slice(1)}`,id,{stack:1,armor,durability:armor.durability});
}
reg('fishing_rod', 'Fishing Rod', 'fishing_rod', { stack: 1, durability: 64, fuel: 300 });
reg('bowl', 'Bowl', 'bowl', { fuel: 100 });
reg('tripwire_hook', 'Tripwire Hook', 'tripwire_hook');
reg('shield','Shield','shield',{stack:1,durability:336});
reg('bow','Bow','bow',{stack:1,durability:384});reg('arrow','Arrow','arrow');reg('spider_eye','Spider Eye','spider_eye');
reg('stick', 'Stick', 'stick');
reg('coal', 'Coal', 'coal'); reg('charcoal', 'Charcoal', 'charcoal');
reg('raw_iron', 'Raw Iron', 'raw_iron'); reg('raw_gold', 'Raw Gold', 'raw_gold');
reg('iron_ingot', 'Iron Ingot', 'iron_ingot'); reg('gold_ingot', 'Gold Ingot', 'gold_ingot');
reg('diamond', 'Diamond', 'diamond'); reg('redstone', 'Redstone Dust', 'redstone'); reg('lapis', 'Lapis Lazuli', 'lapis');
reg('flint', 'Flint', 'flint'); reg('clay_ball', 'Clay Ball', 'clay_ball'); reg('brick', 'Brick', 'brick');
reg('gunpowder', 'Gunpowder', 'gunpowder'); reg('string', 'String', 'string'); reg('feather', 'Feather', 'feather');
reg('leather', 'Leather', 'leather'); reg('bone', 'Bone', 'bone'); reg('paper', 'Paper', 'paper'); reg('book', 'Book', 'book'); reg('sugar', 'Sugar', 'sugar');
reg('wheat', 'Wheat', 'wheat'); reg('wheat_seeds', 'Wheat Seeds', 'wheat_seeds', { block: byKey.wheat.id });
reg('bucket', 'Bucket', 'bucket', { stack: 16 }); reg('water_bucket', 'Water Bucket', 'water_bucket', { stack: 1 }); reg('lava_bucket', 'Lava Bucket', 'lava_bucket', { stack: 1 });
export const food = (id: string, name: string, hunger: number, sat: number): ItemDef => reg(id, name, id, { food: { hunger, sat } });
food('apple', 'Apple', 4, 2.4); food('bread', 'Bread', 5, 6);
food('porkchop', 'Raw Porkchop', 3, 1.8); food('cooked_porkchop', 'Cooked Porkchop', 8, 12.8);
food('beef', 'Raw Beef', 3, 1.8); food('steak', 'Steak', 8, 12.8);
food('chicken', 'Raw Chicken', 2, 1.2); food('cooked_chicken', 'Cooked Chicken', 6, 7.2);
food('mutton', 'Raw Mutton', 2, 1.2); food('cooked_mutton', 'Cooked Mutton', 6, 9.6);
food('tropical_fish', 'Tropical Fish', 1, 0.2); food('pufferfish', 'Pufferfish', 1, 0.2);
food('cod','Raw Cod',2,.4);food('salmon','Raw Salmon',2,.4);food('cooked_cod','Cooked Cod',5,6);food('cooked_salmon','Cooked Salmon',6,9.6);
food('rotten_flesh', 'Rotten Flesh', 4, 0.8);
for (const [id, ticks] of Object.entries(FUEL)) if (items[id]) items[id].fuel = ticks;

export const SMELT: Record<string, string> = {
  cod:'cooked_cod',salmon:'cooked_salmon',
  raw_iron: 'iron_ingot', iron_ore: 'iron_ingot', raw_gold: 'gold_ingot', gold_ore: 'gold_ingot', sand: 'glass', red_sand: 'glass', cobblestone: 'stone',
  clay_ball: 'brick', clay: 'terracotta', porkchop: 'cooked_porkchop', beef: 'steak', chicken: 'cooked_chicken', mutton: 'cooked_mutton',
  oak_log: 'charcoal', birch_log: 'charcoal', spruce_log: 'charcoal', acacia_log: 'charcoal', coal_ore: 'coal', diamond_ore: 'diamond',
};
export const SMELT_TICKS = 200;

// ── Recipes ──────────────────────────────────────────────────────────────────────────────────────
export const TAGS: Record<string, string[]> = {
  '#planks': ['oak', 'birch', 'spruce', 'acacia', 'jungle', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped'].map((w) => `${w}_planks`),
  '#logs': ['oak', 'birch', 'spruce', 'acacia', 'jungle', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped'].map((w) => `${w}_log`),
  '#coal': ['coal', 'charcoal'],
  '#wool': Object.keys(DYES).map((c) => (c === 'white' ? 'wool' : `${c}_wool`)),
  '#stone_tool': ['cobblestone', 'cobbled_deepslate', 'blackstone'],
};
const matches = (want: string, have: string | null): boolean => (want === '' ? have === null : have !== null && (want[0] === '#' ? TAGS[want].includes(have) : want === have));
export type Recipe = { out: Stack; rows?: string[][]; any?: string[] };
export const recipes: Recipe[] = [];
export function shaped(out: string, n: number, pattern: string[], key: Record<string, string>): void {
  recipes.push({ out: { id: out, n }, rows: pattern.map((row) => [...row].map((ch) => (ch === ' ' ? '' : key[ch]))) });
}
export const shapeless = (out: string, n: number, ...any: string[]): void => { recipes.push({ out: { id: out, n }, any }); };

for (const w of ['oak', 'birch', 'spruce', 'acacia', 'jungle', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped']) shapeless(`${w}_planks`, 4, `${w}_log`);
shaped('fishing_rod', 1, ['  s', ' sl', 's l'], { s: 'stick', l: 'string' });
shaped('bowl', 4, ['p p', ' p '], { p: '#planks' });
shaped('tripwire_hook', 2, ['i', 's', 'p'], { i: 'iron_ingot', s: 'stick', p: '#planks' });
shaped('stick', 4, ['p', 'p'], { p: '#planks' });
shaped('crafting_table', 1, ['pp', 'pp'], { p: '#planks' });
shaped('furnace', 1, ['ccc', 'c c', 'ccc'], { c: 'cobblestone' });
shaped('chest', 1, ['ppp', 'p p', 'ppp'], { p: '#planks' });
shaped('torch', 4, ['c', 's'], { c: '#coal', s: 'stick' });
shaped('ladder', 3, ['s s', 'sss', 's s'], { s: 'stick' });
shaped('oak_door', 3, ['pp', 'pp', 'pp'], { p: '#planks' });
shaped('bed', 1, ['www', 'ppp'], { w: '#wool', p: '#planks' });
shaped('oak_fence', 3, ['psp', 'psp'], { p: '#planks', s: 'stick' });
shaped('bookshelf', 1, ['ppp', 'bbb', 'ppp'], { p: '#planks', b: 'book' });
shaped('tnt', 1, ['gsg', 'sgs', 'gsg'], { g: 'gunpowder', s: 'sand' });
shaped('bucket', 1, ['i i', ' i '], { i: 'iron_ingot' });
shaped('shears', 1, [' i', 'i '], { i: 'iron_ingot' });
shaped('bread', 1, ['www'], { w: 'wheat' });
shaped('paper', 3, ['ccc'], { c: 'sugar_cane' });
shaped('wool', 1, ['ss', 'ss'], { s: 'string' });
shaped('stone_bricks', 4, ['ss', 'ss'], { s: 'stone' });
shaped('bricks', 1, ['bb', 'bb'], { b: 'brick' });
shaped('clay', 1, ['cc', 'cc'], { c: 'clay_ball' });
shaped('sandstone', 1, ['ss', 'ss'], { s: 'sand' });
shaped('red_sandstone', 1, ['ss', 'ss'], { s: 'red_sand' });
shaped('snow_block', 1, ['ss', 'ss'], { s: 'snow' });
shaped('jack_o_lantern', 1, ['p', 't'], { p: 'pumpkin', t: 'torch' });
shaped('glowstone', 1, ['rr', 'rr'], { r: 'redstone' });
shaped('mossy_cobblestone', 1, ['cv'], { c: 'cobblestone', v: 'tall_grass' });
shapeless('book', 1, 'paper', 'paper', 'paper', 'leather');
shapeless('sugar', 1, 'sugar_cane');
shapeless('flint_and_steel', 1, 'iron_ingot', 'flint');
for (const [block, ingot] of [['iron_block', 'iron_ingot'], ['gold_block', 'gold_ingot'], ['diamond_block', 'diamond']]) {
  shaped(block, 1, ['iii', 'iii', 'iii'], { i: ingot });
  shapeless(ingot, 9, block);
}
for (const [k, mat] of [['oak', '#planks'], ['cobblestone', 'cobblestone'], ['stone_brick', 'stone_bricks'], ['brick', 'bricks'], ['sandstone', 'sandstone']]) {
  shaped(`${k}_slab`, 6, ['mmm'], { m: mat });
  shaped(`${k}_stairs`, 4, ['m  ', 'mm ', 'mmm'], { m: mat });
}
const HEAD: Record<string, string> = { wooden: '#planks', stone: '#stone_tool', iron: 'iron_ingot', golden: 'gold_ingot', diamond: 'diamond' };
for(const [material,input]of [['leather','leather'],['golden','gold_ingot'],['iron','iron_ingot'],['diamond','diamond']]){
 shaped(`${material}_helmet`,1,['mmm','m m'],{m:input});
 shaped(`${material}_chestplate`,1,['m m','mmm','mmm'],{m:input});
 shaped(`${material}_leggings`,1,['mmm','m m','m m'],{m:input});
 shaped(`${material}_boots`,1,['m m','m m'],{m:input});
}
shaped('shield',1,['pip','ppp',' p '],{p:'#planks',i:'iron_ingot'});
shaped('bow',1,[' st','s t',' st'],{s:'stick',t:'string'});
shaped('arrow',4,['f','s','e'],{f:'flint',s:'stick',e:'feather'});
for (const [tier, m] of Object.entries(HEAD)) {
  shaped(`${tier}_pickaxe`, 1, ['mmm', ' s ', ' s '], { m, s: 'stick' });
  shaped(`${tier}_axe`, 1, ['mm', 'ms', ' s'], { m, s: 'stick' });
  shaped(`${tier}_shovel`, 1, ['m', 's', 's'], { m, s: 'stick' });
  shaped(`${tier}_sword`, 1, ['m', 'm', 's'], { m, s: 'stick' });
  shaped(`${tier}_hoe`, 1, ['mm', ' s', ' s'], { m, s: 'stick' });
}

defineMoreItems();

/** Match a square crafting grid (row-major ids or null) against every recipe. */
export function craft(grid: (string | null)[], size: number): Stack | null {
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  grid.forEach((id, i) => { if (id) { const x = i % size, y = Math.floor(i / size); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } });
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, hgt = y1 - y0 + 1, at = (x: number, y: number): string | null => grid[(y0 + y) * size + x0 + x];
  const present = grid.filter((id): id is string => !!id);
  for (const r of recipes) {
    if (r.any) {
      if (r.any.length !== present.length) continue;
      const left = [...present];
      if (r.any.every((want) => { const i = left.findIndex((have) => matches(want, have)); if (i < 0) return false; left.splice(i, 1); return true; })) return { ...r.out };
      continue;
    }
    const rows = r.rows!;
    if (rows.length !== hgt || rows[0].length !== w) continue;
    for (const mirror of [false, true]) {
      let ok = true;
      for (let y = 0; y < hgt && ok; y++) for (let x = 0; x < w; x++) if (!matches(rows[y][mirror ? w - 1 - x : x], at(x, y))) { ok = false; break; }
      if (ok) return { ...r.out };
    }
  }
  return null;
}
export const maxStack = (id: string): number => items[id]?.stack ?? 64;
export const itemName = (id: string): string => items[id]?.name ?? id;

export const durabilityOf=(id:string):number=>items[id]?.durability??items[id]?.tool?.durability??0;
