/**
 * Block registry. A world cell is a uint16: `id << 4 | meta`.
 * Faces are indexed 0:+x(east) 1:-x(west) 2:+y(up) 3:-y(down) 4:+z(south) 5:-z(north).
 * Horizontal facings are 0:south 1:west 2:north 3:east.
 */
import { L, FLUID_FRAMES } from './textures';
import './sprites';
import './textures-more';
import { defineMore, SLAB_FULL } from './blocks-more';

/** Cuboid in 1/16 block units; optional 7th element is a face bitmask (default: all six). */
export type Box = number[];
export type Shape = 'none' | 'cube' | 'cross' | 'crop' | 'fluid' | 'torch' | 'boxes';
export type SoundKind = 'stone' | 'grass' | 'wood' | 'gravel' | 'sand' | 'glass' | 'cloth' | 'snow';
export type ToolKind = '' | 'pickaxe' | 'axe' | 'shovel' | 'hoe' | 'shears' | 'sword';
/** `d` damage, `e` enchantments (stored ones for books), `r` anvil prior-work penalty, `name` anvil rename. */
/** `ch`: projectiles loaded in a crossbow (3 with Multishot). */
/** `mob`: the creature kept in a mob bucket (variant, age, health), as Java's bucket entity data. */
export type Stack = { id: string; n: number; d?: number; e?: Record<string, number>; r?: number; name?: string; ch?: number; mob?: { variant?: string; grow?: number; hp?: number } };

export interface BlockDef {
  id: number; key: string; name: string;
  tex: number[];
  texMode: '' | 'axis' | 'facing' | 'meta';
  metaTex?: number[][];
  shape: Shape;
  /** Full opaque cube: culls neighbours and blocks all light. */
  opaque: boolean;
  /** Has collision. */
  solid: boolean;
  cutout: boolean; translucent: boolean;
  opacity: number; emit: number;
  hardness: number; tool: ToolKind; tier: number; needsTool: boolean;
  sound: SoundKind;
  /** 0 none, 1 grass, 2 foliage, 3 water, 4 fixed (tintColor). */
  tint: number; tintColor: number; tintMask: boolean;
  /** 0 none, 1 plant sway, 2 leaves, 3 water. */
  wave: number;
  replaceable: boolean;
  boxes?: (meta: number, conn: number) => Box[];
  collision?: (meta: number, conn: number) => Box[];
  select?: (meta: number) => Box;
  connects?: boolean; /** A door (its hinge side comes from its neighbours, through `conn`). */ door?: boolean; fullFaces?: boolean; rotTop?: boolean; climbable?: boolean; gravity?: boolean;
  /** Animated 8-frame emissive texture (fire, portals). */
  anim?: boolean;
  /** Counts as water for swimming/rendering (kelp, seagrass, coral). */
  waterlogged?: boolean;
  drops?: (meta: number, tool: string, r: () => number) => Stack[];
  /** Item given by pick-block / default drop. */
  item: string;
  flammable?: boolean;
}

export const defs: BlockDef[] = [];
export const byKey: Record<string, BlockDef> = {};
export type Tex = string | string[];
export function texList(t: Tex): number[] {
  if (typeof t === 'string') { const l = L(t); return [l, l, l, l, l, l]; }
  if (t.length === 3) { const [top, bottom, side] = t.map(L); return [side, side, top, bottom, side, side]; }
  if (t.length === 4) { const [top, bottom, side, front] = t.map(L); return [side, side, top, bottom, front, side]; }
  return t.map(L);
}
export function add(key: string, name: string, tex: Tex, o: Partial<BlockDef> = {}): BlockDef {
  const shape = o.shape ?? 'cube', full = shape === 'cube' && !o.cutout && !o.translucent;
  const d: BlockDef = {
    id: defs.length, key, name, tex: texList(tex), texMode: '', shape, opaque: full, solid: shape === 'cube' || shape === 'boxes',
    cutout: false, translucent: false, opacity: full ? 15 : 0, emit: 0, hardness: 1, tool: '', tier: 0, needsTool: false, sound: 'stone',
    tint: 0, tintColor: 0xffffff, tintMask: false, wave: 0, replaceable: false, item: key, ...o,
  };
  defs.push(d); byKey[key] = d;
  return d;
}
export const rock = (hardness: number, tier = 1): Partial<BlockDef> => ({ hardness, tool: 'pickaxe', tier, needsTool: true });
export const soil = (hardness: number, sound: SoundKind = 'gravel'): Partial<BlockDef> => ({ hardness, tool: 'shovel', sound });
export const wood = (hardness = 2): Partial<BlockDef> => ({ hardness, tool: 'axe', sound: 'wood', flammable: true });
export const plant = (o: Partial<BlockDef> = {}): Partial<BlockDef> => ({
  shape: 'cross', cutout: true, solid: false, hardness: 0, sound: 'grass', wave: 1, select: () => [3, 0, 3, 13, 12, 13], ...o,
});
export const one = (id: string, n = 1): Stack[] => [{ id, n }];

/** Rotate a south-facing box a quarter turn `k` times about the block centre. */
export function rotBox(b: Box, k: number): Box {
  let [x0, y0, z0, x1, y1, z1] = b; let mask = b[6] ?? 63;
  for (let i = 0; i < (k & 3); i++) {
    [x0, z0, x1, z1] = [16 - z1, x0, 16 - z0, x1];
    // south→west→north→east
    const m = mask; mask = (m & 12) | ((m & 16) ? 2 : 0) | ((m & 2) ? 32 : 0) | ((m & 32) ? 1 : 0) | ((m & 1) ? 16 : 0);
  }
  return [x0, y0, z0, x1, y1, z1, mask];
}
const FULL: Box = [0, 0, 0, 16, 16, 16];

add('air', 'Air', 'blank', { shape: 'none', solid: false, opaque: false, opacity: 0, replaceable: true });
add('stone', 'Stone', 'stone', { ...rock(1.5), drops: () => one('cobblestone') });
add('granite', 'Granite', 'granite', rock(1.5));
add('diorite', 'Diorite', 'diorite', rock(1.5));
add('andesite', 'Andesite', 'andesite', rock(1.5));
add('deepslate', 'Deepslate', 'deepslate', rock(3));
add('cobblestone', 'Cobblestone', 'cobblestone', rock(2));
add('mossy_cobblestone', 'Mossy Cobblestone', 'mossy_cobblestone', rock(2));
add('bedrock', 'Bedrock', 'bedrock', { hardness: -1 });
add('dirt', 'Dirt', 'dirt', soil(0.5));
add('grass', 'Grass Block', ['grass_top', 'dirt', 'grass_side'], { ...soil(0.6, 'grass'), tint: 1, tintMask: true, drops: () => one('dirt') });
add('farmland', 'Farmland', ['farmland_dry', 'dirt', 'dirt'], {
  ...soil(0.6), shape: 'boxes', opaque: false, opacity: 0, texMode: 'meta', boxes: () => [[0, 0, 0, 16, 15, 16]], drops: () => one('dirt'), item: 'dirt',
  metaTex: [texList(['farmland_dry', 'dirt', 'dirt']), texList(['farmland_wet', 'dirt', 'dirt'])],
});
add('sand', 'Sand', 'sand', { ...soil(0.5, 'sand'), gravity: true });
add('red_sand', 'Red Sand', 'red_sand', { ...soil(0.5, 'sand'), gravity: true });
add('gravel', 'Gravel', 'gravel', { ...soil(0.6), gravity: true, drops: (_m, _t, r) => one(r() < 0.1 ? 'flint' : 'gravel') });
add('clay', 'Clay', 'clay', { ...soil(0.6), drops: () => one('clay_ball', 4) });
add('snow_block', 'Snow Block', 'snow', soil(0.2, 'snow'));
add('snow', 'Snow', 'snow', {
  ...soil(0.1, 'snow'), shape: 'boxes', opaque: false, opacity: 0, solid: false, replaceable: true, boxes: () => [[0, 0, 0, 16, 2, 16]],
  select: () => [0, 0, 0, 16, 2, 16], drops: () => [],
});
add('ice', 'Ice', 'ice', { hardness: 0.5, tool: 'pickaxe', sound: 'glass', translucent: true, opacity: 1, drops: () => [] });
add('sandstone', 'Sandstone', ['sandstone_top', 'sandstone_bottom', 'sandstone_side'], rock(0.8));
add('red_sandstone', 'Red Sandstone', ['red_sandstone_top', 'red_sandstone_bottom', 'red_sandstone_side'], rock(0.8));
add('terracotta', 'Terracotta', 'terracotta', {
  ...rock(1.25), texMode: 'meta',
  metaTex: ['terracotta', 'terracotta_white', 'terracotta_orange', 'terracotta_yellow', 'terracotta_red', 'terracotta_brown', 'terracotta_gray'].map(texList),
});
add('obsidian', 'Obsidian', 'obsidian', rock(50, 4));
add('coal_ore', 'Coal Ore', 'coal_ore', { ...rock(3), drops: () => one('coal') });
add('iron_ore', 'Iron Ore', 'iron_ore', { ...rock(3, 2), drops: () => one('raw_iron') });
add('gold_ore', 'Gold Ore', 'gold_ore', { ...rock(3, 3), drops: () => one('raw_gold') });
add('diamond_ore', 'Diamond Ore', 'diamond_ore', { ...rock(3, 3), drops: () => one('diamond') });
add('redstone_ore', 'Redstone Ore', 'redstone_ore', { ...rock(3, 3), drops: (_m, _t, r) => one('redstone', 4 + Math.floor(r() * 2)) });
add('lapis_ore', 'Lapis Lazuli Ore', 'lapis_ore', { ...rock(3, 2), drops: (_m, _t, r) => one('lapis', 4 + Math.floor(r() * 6)) });
for (const w of ['oak', 'birch', 'spruce', 'acacia']) {
  const cap = w[0].toUpperCase() + w.slice(1);
  add(`${w}_log`, `${cap} Log`, [`${w}_log_top`, `${w}_log_top`, `${w}_log`], { ...wood(), texMode: 'axis' });
}
for (const w of ['oak', 'birch', 'spruce', 'acacia']) add(`${w}_planks`, `${w[0].toUpperCase() + w.slice(1)} Planks`, `${w}_planks`, wood());
const LEAF_TINT: Record<string, [number, number]> = { oak: [2, 0], birch: [4, 0x80a755], spruce: [4, 0x619961], acacia: [2, 0] };
for (const w of ['oak', 'birch', 'spruce', 'acacia']) {
  add(`${w}_leaves`, `${w[0].toUpperCase() + w.slice(1)} Leaves`, `${w}_leaves`, {
    cutout: true, opacity: 1, hardness: 0.2, tool: 'shears', sound: 'grass', tint: LEAF_TINT[w][0], tintColor: LEAF_TINT[w][1], wave: 2, flammable: true,
    drops: (_m, tool, r) => {
      if (tool === 'shears') return one(`${w}_leaves`);
      const out: Stack[] = [];
      if (r() < 0.05 && w !== 'acacia') out.push({ id: `${w}_sapling`, n: 1 });
      if (r() < 0.02) out.push({ id: 'stick', n: 1 + Math.floor(r() * 2) });
      if (w === 'oak' && r() < 0.005) out.push({ id: 'apple', n: 1 });
      return out;
    },
  });
}
add('glass', 'Glass', 'glass', { cutout: true, hardness: 0.3, sound: 'glass', drops: () => [] });
add('bricks', 'Bricks', 'bricks', rock(2));
add('stone_bricks', 'Stone Bricks', 'stone_bricks', rock(1.5));
add('iron_block', 'Block of Iron', 'iron_block', rock(5, 2));
add('gold_block', 'Block of Gold', 'gold_block', rock(3, 3));
add('diamond_block', 'Block of Diamond', 'diamond_block', rock(5, 3));
add('glowstone', 'Glowstone', 'glowstone', { hardness: 0.3, sound: 'glass', emit: 15 });
add('wool', 'White Wool', 'wool', { hardness: 0.8, tool: 'shears', sound: 'cloth', flammable: true });
add('bookshelf', 'Bookshelf', ['oak_planks', 'oak_planks', 'bookshelf'], { ...wood(1.5), drops: () => one('book', 3) });
add('tnt', 'TNT', ['tnt_top', 'tnt_bottom', 'tnt_side'], { hardness: 0, sound: 'grass' });
add('crafting_table', 'Crafting Table', ['crafting_table_side', 'crafting_table_side', 'crafting_table_top', 'oak_planks', 'crafting_table_front', 'crafting_table_front'], wood(2.5));
add('furnace', 'Furnace', ['furnace_top', 'furnace_top', 'furnace_side', 'furnace_front'], {
  ...rock(3.5), texMode: 'facing', metaTex: [texList(['furnace_top', 'furnace_top', 'furnace_side', 'furnace_front_lit'])],
});
add('chest', 'Chest', ['chest_top', 'chest_top', 'chest_side', 'chest_front'], {
  ...wood(2.5), shape: 'boxes', opaque: false, opacity: 0, cutout: true, texMode: 'facing', rotTop: true,
  // The UVs follow the inset model coordinates, matching the painted pixel border.
  boxes: (meta) => [rotBox(meta & 4 ? [1, 0, 1, 16, 14, 15, 62] : meta & 8 ? [0, 0, 1, 15, 14, 15, 61] : [1, 0, 1, 15, 14, 15], meta & 3)],
});
add('pumpkin', 'Carved Pumpkin', ['pumpkin_top', 'pumpkin_top', 'pumpkin_side', 'pumpkin_face'], { ...wood(1), texMode: 'facing', flammable: false });
add('jack_o_lantern', "Jack o'Lantern", ['pumpkin_top', 'pumpkin_top', 'pumpkin_side', 'pumpkin_face'], { ...wood(1), texMode: 'facing', emit: 15, flammable: false });
add('cactus', 'Cactus', ['cactus_top', 'cactus_top', 'cactus_side'], {
  shape: 'boxes', opaque: false, opacity: 0, cutout: true, hardness: 0.4, sound: 'cloth', fullFaces: true, boxes: () => [[1, 0, 1, 15, 16, 15]],
  collision: () => [[1, 0, 1, 15, 15, 15]],
});
add('water', 'Water', 'water_0', { shape: 'fluid', solid: false, translucent: true, opacity: 1, hardness: 100, tint: 3, wave: 3, replaceable: true, drops: () => [] });
add('lava', 'Lava', 'lava_0', { shape: 'fluid', solid: false, opacity: 0, emit: 15, hardness: 100, replaceable: true, drops: () => [] });
add('tall_grass', 'Grass', 'tall_grass', plant({ tint: 1, replaceable: true, drops: (_m, tool, r) => (tool === 'shears' ? one('tall_grass') : r() < 0.125 ? one('wheat_seeds') : []) }));
add('fern', 'Fern', 'fern', plant({ tint: 1, replaceable: true, drops: (_m, tool, r) => (tool === 'shears' ? one('fern') : r() < 0.125 ? one('wheat_seeds') : []) }));
for (const [k, n] of [['poppy', 'Poppy'], ['dandelion', 'Dandelion'], ['cornflower', 'Cornflower'], ['oxeye_daisy', 'Oxeye Daisy'], ['allium', 'Allium'], ['tulip', 'Orange Tulip']]) {
  add(k, n, k, plant({ select: () => [5, 0, 5, 11, 10, 11] }));
}
add('dead_bush', 'Dead Bush', 'dead_bush', plant({ replaceable: true, drops: (_m, tool, r) => (tool === 'shears' ? one('dead_bush') : one('stick', Math.floor(r() * 3))) }));
add('sugar_cane', 'Sugar Cane', 'sugar_cane', plant({ wave: 0, select: () => [2, 0, 2, 14, 16, 14], item: 'sugar_cane' }));
for (const w of ['oak', 'birch', 'spruce']) add(`${w}_sapling`, `${w[0].toUpperCase() + w.slice(1)} Sapling`, `${w}_sapling`, plant({ select: () => [2, 0, 2, 14, 12, 14] }));
add('red_mushroom', 'Red Mushroom', 'red_mushroom', plant({ wave: 0, select: () => [5, 0, 5, 11, 6, 11] }));
add('brown_mushroom', 'Brown Mushroom', 'brown_mushroom', plant({ wave: 0, emit: 1, select: () => [5, 0, 5, 11, 6, 11] }));
add('lily_pad', 'Lily Pad', 'lily_pad', {
  shape: 'boxes', opaque: false, opacity: 0, cutout: true, solid: true, hardness: 0, sound: 'grass', tint: 4, tintColor: 0x208030,
  boxes: () => [[0, 0.25, 0, 16, 0.25, 16, 12]], collision: () => [[1, 0, 1, 15, 1.5, 15]], select: () => [1, 0, 1, 15, 1.5, 15],
});
add('wheat', 'Wheat Crops', 'wheat_0', {
  ...plant({ shape: 'crop', select: () => [0, 0, 0, 16, 8, 16] }), texMode: 'meta', item: 'wheat_seeds',
  metaTex: Array.from({ length: 8 }, (_, i) => texList(`wheat_${i}`)),
  drops: (meta, _t, r) => (meta >= 7 ? [{ id: 'wheat', n: 1 }, { id: 'wheat_seeds', n: 1 + Math.floor(r() * 3) }] : one('wheat_seeds')),
});
add('torch', 'Torch', 'torch', {
  shape: 'torch', cutout: true, solid: false, opaque: false, opacity: 0, emit: 14, hardness: 0, sound: 'wood',
  select: (m) => (m === 0 ? [6, 0, 6, 10, 10, 10] : rotBox([5.5, 3, 0, 10.5, 13, 5], m - 1)),
});
add('ladder', 'Ladder', 'ladder', {
  ...wood(0.4), shape: 'boxes', opaque: false, opacity: 0, cutout: true, climbable: true, solid: false,
  boxes: (m) => [rotBox([0, 0, 0.8, 16, 16, 0.8, 48], m & 3)], select: (m) => rotBox([0, 0, 0, 16, 16, 3], m & 3),
});
/** A door leaf: shut across the near edge; open it swings about its hinge — the other corner when it's the mirrored leaf of a pair (see World.doorMirror). */
const doorBox = (m: number, mirror = 0): Box => rotBox(m & 4 ? (mirror & 1 ? [13, 0, 0, 16, 16, 16] : [0, 0, 0, 3, 16, 16]) : [0, 0, 0, 16, 16, 3], m & 3);
add('oak_door', 'Oak Door', 'door_bottom', {
  ...wood(3), shape: 'boxes', opaque: false, opacity: 0, cutout: true, texMode: 'meta', item: 'oak_door', connects: true, door: true,
  metaTex: Array.from({ length: 16 }, (_, m) => texList(m & 8 ? 'door_top' : 'door_bottom')),
  boxes: (m, conn) => [doorBox(m, conn)], drops: () => one('oak_door'),
});
add('bed', 'Red Bed', 'bed_side', {
  hardness: 0.2, sound: 'wood', shape: 'boxes', opaque: false, opacity: 0, cutout: true, texMode: 'meta', item: 'bed', rotTop: true,
  metaTex: Array.from({ length: 8 }, (_, m) => (m & 4 ? [L('bed_side_head'), L('bed_side_head'), L('bed_top_head'), L('oak_planks'), L('bed_side'), L('bed_side')] : [L('bed_side'), L('bed_side'), L('bed_top_foot'), L('oak_planks'), L('bed_side'), L('bed_side')])),
  boxes: () => [[0, 3, 0, 16, 9, 16], [0, 0, 0, 3, 3, 3], [13, 0, 0, 16, 3, 3], [0, 0, 13, 3, 3, 16], [13, 0, 13, 16, 3, 16]],
  collision: () => [[0, 0, 0, 16, 9, 16]], select: () => [0, 0, 0, 16, 9, 16], drops: (m) => (m & 4 ? one('bed') : []),
});
const fenceBoxes = (h: number) => (_m: number, conn: number): Box[] => {
  const out: Box[] = [[6, 0, 6, 10, h, 10]];
  if (conn & 1) out.push([6, 0, 10, 10, h, 16]);
  if (conn & 2) out.push([0, 0, 6, 6, h, 10]);
  if (conn & 4) out.push([6, 0, 0, 10, h, 6]);
  if (conn & 8) out.push([10, 0, 6, 16, h, 10]);
  return out;
};
add('oak_fence', 'Oak Fence', 'fence_post', {
  ...wood(2), shape: 'boxes', opaque: false, opacity: 0, connects: true, collision: fenceBoxes(24), select: () => [6, 0, 6, 10, 16, 10],
  boxes: (_m, conn) => {
    const out: Box[] = [[6, 0, 6, 10, 16, 10]];
    for (const y of [6, 12]) {
      if (conn & 1) out.push([7, y, 10, 9, y + 3, 16]);
      if (conn & 2) out.push([0, y, 7, 6, y + 3, 9]);
      if (conn & 4) out.push([7, y, 0, 9, y + 3, 6]);
      if (conn & 8) out.push([10, y, 7, 16, y + 3, 9]);
    }
    return out;
  },
});
const SHAPED: [string, string, Tex, Partial<BlockDef>][] = [
  ['oak', 'Oak', 'oak_planks', wood()], ['cobblestone', 'Cobblestone', 'cobblestone', rock(2)], ['stone_brick', 'Stone Brick', 'stone_bricks', rock(1.5)],
  ['brick', 'Brick', 'bricks', rock(2)], ['sandstone', 'Sandstone', ['sandstone_top', 'sandstone_bottom', 'sandstone_side'], rock(0.8)],
];
for (const [k, n, tex, o] of SHAPED) {
  add(`${k}_slab`, `${n} Slab`, tex, { ...o, shape: 'boxes', opaque: false, opacity: 0, boxes: (m) => [m & 1 ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16]] });
  add(`${k}_stairs`, `${n} Stairs`, tex, {
    ...o, shape: 'boxes', opaque: false, opacity: 0,
    boxes: (m) => (m & 4 ? [[0, 8, 0, 16, 16, 16], rotBox([0, 0, 8, 16, 8, 16], m & 3)] : [[0, 0, 0, 16, 8, 16], rotBox([0, 8, 8, 16, 16, 16], m & 3)]),
  });
}

defineMore();
export { SLAB_FULL };
export const B: Record<string, number> = Object.fromEntries(defs.map((d) => [d.key, d.id]));
export const AIR = 0;
export const N_BLOCKS = defs.length;

// Flat lookup tables: the mesher and light engine touch these millions of times.
export const MAX_IDS = 1024;
if (defs.length > MAX_IDS) throw new Error('Too many block ids');
export const OPAQUE = new Uint8Array(MAX_IDS), SOLID = new Uint8Array(MAX_IDS), OPACITY = new Uint8Array(MAX_IDS), EMIT = new Uint8Array(MAX_IDS), REPLACEABLE = new Uint8Array(MAX_IDS), WATERLIKE = new Uint8Array(MAX_IDS);
for (const d of defs) { OPAQUE[d.id] = +d.opaque; SOLID[d.id] = +d.solid; OPACITY[d.id] = d.opacity; EMIT[d.id] = d.emit; REPLACEABLE[d.id] = +d.replaceable; WATERLIKE[d.id] = +(d.waterlogged || d.key === 'water'); }

export const bid = (v: number): number => v >> 4;
export const bmeta = (v: number): number => v & 15;
export const mk = (id: number, meta = 0): number => (id << 4) | meta;
export const defOf = (v: number): BlockDef => defs[v >> 4];

const HCYCLE = [4, 1, 5, 0];
const HINDEX = [3, 1, -1, -1, 0, 2];
/** Texture layer for a face of a block, honouring axis / facing / meta variants. */
export function texOf(d: BlockDef, meta: number, face: number): number {
  switch (d.texMode) {
    case 'axis': {
      const axis = meta & 3; // 0:y 1:x 2:z
      if (axis === 0) return d.tex[face];
      const end = axis === 1 ? face < 2 : face > 3;
      return end ? d.tex[2] : d.tex[0];
    }
    case 'facing': {
      let t = meta & 4 && d.metaTex ? d.metaTex[0] : d.tex;
      if (d.key === 'chest' && meta & 12) {
        const half = meta & 4 ? 'left' : 'right';
        t = [L('chest_side'), L('chest_side'), L(`chest_${half}_top`), L(`chest_${half}_top`), L(`chest_${half}_front`), L(`chest_${half}_back`)];
      }
      if (face === 2 || face === 3) return t[face];
      return t[HCYCLE[(HINDEX[face] - (meta & 3) + 4) & 3]];
    }
    case 'meta': return (d.metaTex![meta] ?? d.metaTex![0])[face];
    default: return d.tex[face];
  }
}
/** Emitted light, including lit furnaces. */
export function emitOf(v: number): number {
  const id = v >> 4;
  if (id === B.furnace) return v & 4 ? 13 : 0;
  if (id === B.campfire) return v & 4 ? 15 : 0;
  return EMIT[id];
}
export const boxesOf = (d: BlockDef, meta: number, conn: number): Box[] => (d.boxes ? d.boxes(meta, conn) : [FULL]);
export function collisionOf(d: BlockDef, meta: number, conn: number): Box[] {
  if (!d.solid) return [];
  if (d.collision) return d.collision(meta, conn);
  return d.boxes ? d.boxes(meta, conn) : [FULL];
}
export function selectOf(d: BlockDef, meta: number, conn: number): Box[] {
  if (d.select && !d.connects) return [d.select(meta)];
  return d.boxes ? d.boxes(meta, conn) : [FULL];
}
export const isFluid = (id: number): boolean => id === B.water || id === B.lava;
const LOGS = new Uint8Array(MAX_IDS), LEAVES = new Uint8Array(MAX_IDS);
for (const d of defs) { if (d.key.endsWith('_log')) LOGS[d.id] = 1; if (d.key.endsWith('_leaves')) LEAVES[d.id] = 1; }
export const isLog = (id: number): boolean => LOGS[id] === 1;
export const isLeaves = (id: number): boolean => LEAVES[id] === 1;
export const isWaterlike = (id: number): boolean => WATERLIKE[id] === 1;
export { FLUID_FRAMES };
