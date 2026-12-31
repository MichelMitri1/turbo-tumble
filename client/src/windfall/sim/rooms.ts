/** What people keep in their rooms, and where they put it: against the walls, round the fire, in rows, always leaving a way through. Three-free. */
import type { Family, Kind } from './plans';
import { PROPS, propIndex, type PropName } from './props';

/** Wall, floor and ceiling finishes by number; the drawing side holds the paint (render/surface.ts). 0 is outdoors. */
export function finish(k: Kind, f: Family, r: () => number): [number, number, number] {
  const any = (...a: number[]) => a[Math.floor(r() * a.length)]!;
  if (k === 'bath') return [7, 24 - Math.floor(r() * 2), 29];
  if (k === 'nave' || k === 'cloister') return [f === 'adobe' ? 1 : 17, 25, 30];
  if (k === 'vault') return [18, 27, 18];
  if (k === 'veranda') return [0, f === 'adobe' ? 24 : 20, 30];
  if (k === 'terrace') return [0, 0, 0];
  if (k === 'stable' || k === 'forge') return [f === 'mill' || f === 'smart' ? 10 : any(11, 13), 26, 30];
  if (k === 'loft') return [f === 'mill' ? 10 : 13, 20, 30];
  if (k === 'stage' || k === 'seats') return [3, k === 'stage' ? 21 : 28, 31];
  if (f === 'mill') return [k === 'office' || k === 'shop' || k === 'library' || k === 'hall' ? any(15, 16) : k === 'bed' || k === 'guest' || k === 'parlour' ? any(1, 4) : 10, k === 'machine' || k === 'power' ? 27 : k === 'office' || k === 'library' ? 20 : 25, 30];
  if (f === 'rough') return [k === 'kitchen' || k === 'bed' || k === 'mess' ? any(12, 13) : 13, any(20, 21), 30];
  if (f === 'adobe') return [any(14, 14, 1), any(24, 24, 25), 30];
  if (f === 'stone') return [11, 25, 30];
  const tin = f === 'smart' ? 31 : r() < 0.45 ? 30 : 29;
  switch (k) {
    case 'hall': case 'lobby': return f === 'smart' ? [any(19, 5, 4), 23, 31] : f === 'plain' ? [any(15, 12), 20, tin] : [any(1, 5, 1), any(20, 25), tin];
    case 'kitchen': case 'bakery': case 'mess': return [any(8, 9), any(25, 24, 23), tin];
    case 'parlour': return [any(2, 3, 5, 4), f === 'smart' ? 22 : any(20, 21), tin];
    case 'dining': return [any(4, 5, 2), f === 'smart' ? 22 : 20, tin];
    case 'bed': case 'guest': return [any(4, 2, 5, 1, 3), any(20, 21), 29];
    case 'bunk': case 'barrack': return [any(1, 12, 4), 20, 29];
    case 'library': case 'museum': return [6, 22, tin];
    case 'pub': return [any(6, 3, 2), 21, 30];
    case 'bank': return [19, 23, 31];
    case 'office': case 'lab': case 'print': return [any(2, 15, 6), any(20, 21), tin];
    case 'shop': return [any(8, 1, 12), any(20, 23), tin];
    case 'class': return [15, 20, 29];
    case 'machine': case 'power': return [any(10, 9), 25, 30];
    default: return [any(12, 10, 1), any(20, 25), 30];
  }
}

const SOFT = [0x8f4a3a, 0x3f6f6c, 0xb8893a, 0x5c6c46, 0x7a5a72, 0xc9b48a, 0x47617c], CABIN = [0xe8dfc8, 0x8fa694, 0x7590a0, 0xb8855a, 0x7a5236, 0xc9a08a], WOOD = [0x8f6840, 0x6b4430, 0xa87f50], CLAY = [0xb4614a, 0xe8dcc0, 0x4a7f88];
/** Model, where it goes, how many, how likely, and what it may be dyed. w a wall, W the middle of one, k a corner, c the open floor, >x:distance:turned:aside in front of x, +x beside x, rows facing the far wall, line:distance across the room, comb out from the walls. */
type Item = [PropName, string, number, number, number[]?];
interface Set { items: Item[]; hang?: Array<[string, number]>; rug?: number; lamp?: string }
const ROOMS: Partial<Record<Kind, Set>> = {
  hall: { items: [['clocktall', 'w', 1, 0.35], ['sideboard', 'w', 1, 0.25, CABIN], ['plantpot', 'k', 1, 0.5, CLAY]], hang: [['coats', 0.6], ['mirror', 0.5], ['picture', 0.6], ['pictures', 0.5]], rug: 0.7 },
  lobby: { items: [['reception', 'W', 1, 0.8, CABIN], ['sofa', 'w', 1, 0.7, SOFT], ['armchair', 'w', 2, 0.7, SOFT], ['plantpot', 'k', 2, 0.9, CLAY], ['luggage', 'w', 1, 0.6], ['bust', 'k', 1, 0.5], ['clocktall', 'w', 1, 0.5]], hang: [['keyrack', 0.8], ['picture', 0.9], ['pictures', 0.7], ['mirror', 0.6]], rug: 1, lamp: 'chandelier' },
  parlour: { items: [['fireplace', 'W', 1, 0.92, [0xe8dcc4, 0xb8ab93, 0x8f6a4c]], ['sofa', '>fireplace:2.45:1', 1, 0.9, SOFT], ['teatable', '>fireplace:1.45:0', 1, 0.8], ['armchair', '+fireplace', 2, 0.85, SOFT], ['piano', 'w', 1, 0.4, SOFT], ['bookcase', 'w', 2, 0.65, WOOD], ['gramophone', 'k', 1, 0.4], ['clocktall', 'k', 1, 0.3], ['plantpot', 'k', 1, 0.6, CLAY]], hang: [['picture', 1], ['pictures', 0.8], ['mirror', 0.4], ['antlers', 0.2]], rug: 1 },
  kitchen: { items: [['range', 'W', 1, 1], ['sink', 'w', 1, 1, CABIN], ['kcounter', 'w', 2, 0.9, CABIN], ['dresser', 'w', 1, 0.85, CABIN], ['tableset', 'c', 1, 0.8, SOFT], ['sacks', 'k', 1, 0.3]], hang: [['pans', 0.9], ['wallshelf', 0.9], ['herbs', 0.6]], rug: 0.3 },
  dining: { items: [['longtable', 'c', 1, 0.75, SOFT], ['tableset', 'c', 1, 0.6, SOFT], ['fireplace', 'W', 1, 0.4, [0xe8dcc4, 0xb8ab93]], ['sideboard', 'w', 1, 0.9, WOOD], ['dresser', 'w', 1, 0.5, CABIN], ['plantpot', 'k', 1, 0.5, CLAY]], hang: [['picture', 1], ['pictures', 0.7], ['mirror', 0.4]], rug: 0.8 },
  bed: { items: [['bed_d', 'W', 1, 1, SOFT], ['nightstand', '+bed_d', 2, 0.9, CABIN], ['wardrobe', 'w', 1, 0.95, CABIN], ['drawers', 'w', 1, 0.85, CABIN], ['armchair', 'k', 1, 0.4, SOFT], ['screen', 'k', 1, 0.25, SOFT], ['bookcase', 'w', 1, 0.2, WOOD]], hang: [['picture', 0.9], ['mirror', 0.5], ['pictures', 0.4]], rug: 0.9 },
  guest: { items: [['bed_s', 'W', 1, 1, SOFT], ['nightstand', '+bed_s', 1, 0.9, CABIN], ['wardrobe', 'w', 1, 0.8, CABIN], ['desk', 'w', 1, 0.4, SOFT], ['luggage', 'w', 1, 0.6], ['drawers', 'w', 1, 0.5, CABIN], ['bed_s', 'w', 1, 0.3, SOFT]], hang: [['picture', 0.9], ['coats', 0.4], ['mirror', 0.4]], rug: 0.7 },
  bunk: { items: [['bunk', 'w', 1, 0.8, SOFT], ['bed_s', 'w', 1, 0.7, SOFT], ['drawers', 'w', 1, 0.8, CABIN], ['schooldesk', 'w', 1, 0.5], ['globe', 'k', 1, 0.3], ['bookcase', 'w', 1, 0.4, CABIN]], hang: [['map', 0.5], ['pictures', 0.5], ['coats', 0.5]], rug: 0.8 },
  barrack: { items: [['bunk', 'comb', 6, 1, SOFT], ['stove', 'c', 1, 0.8], ['drawers', 'w', 1, 0.5, CABIN], ['luggage', 'w', 1, 0.5]], hang: [['coats', 0.9], ['pictures', 0.4], ['notices', 0.5]] },
  bath: { items: [['bathtub', 'w', 1, 1, SOFT], ['basin', 'w', 1, 1, CABIN], ['loo', 'w', 1, 1], ['stove', 'k', 1, 0.2], ['plantpot', 'k', 1, 0.3, CLAY]], hang: [['mirror', 0.3], ['picture', 0.3]] },
  shop: { items: [['shelf_tins', 'W', 1, 1, WOOD], ['shopcounter', '>shelf_tins:1.75:0', 1, 1, CABIN], ['shelf_tins', 'w', 3, 0.9, WOOD], ['barrels', 'k', 1, 0.6], ['sacks', 'k', 1, 0.5], ['crategroup', 'c', 1, 0.5]], hang: [['notices', 0.5], ['wallshelf', 0.6], ['picture', 0.4]] },
  store: { items: [['rack', 'w', 3, 0.9], ['sacks', 'k', 2, 0.7], ['barrelstack', 'w', 1, 0.5], ['crategroup', 'c', 2, 0.7], ['shelf_jars', 'w', 1, 0.4, WOOD], ['barrels', 'w', 1, 0.5]], hang: [['wallshelf', 0.5], ['notices', 0.3]], lamp: 'lamp_mill' },
  work: { items: [['workbench', 'W', 1, 1], ['workbench', 'w', 1, 0.7], ['lathe', 'w', 1, 0.5], ['logs', 'c', 1, 0.6], ['grindstone', 'c', 1, 0.6], ['rack', 'w', 2, 0.7], ['stove', 'k', 1, 0.4], ['cablereel', 'k', 1, 0.3]], hang: [['toolwall', 1], ['toolwall', 0.7], ['notices', 0.4]], lamp: 'lamp_mill' },
  office: { items: [['desk', 'c', 1, 1, SOFT], ['filecab', 'w', 2, 0.8, [0x5f7a70, 0x8a7a5a, 0x6b4430]], ['bookcase', 'w', 1, 0.8, WOOD], ['safe', 'k', 1, 0.35], ['desk', 'w', 1, 0.5, SOFT], ['globe', 'k', 1, 0.3], ['plantpot', 'k', 1, 0.5, CLAY]], hang: [['map', 0.8], ['notices', 0.6], ['picture', 0.6]], rug: 0.6 },
  library: { items: [['readtable', 'c', 1, 1, SOFT], ['bookcase', 'w', 7, 0.95, WOOD], ['armchair', 'w', 2, 0.6, SOFT], ['globe', 'k', 1, 0.7], ['lectern', 'c', 1, 0.3, SOFT], ['bust', 'k', 1, 0.4], ['readtable', 'c', 1, 0.6, SOFT]], hang: [['picture', 0.7], ['map', 0.6]], rug: 0.6 },
  museum: { items: [['bust', 'w', 4, 0.9], ['globe', 'c', 1, 0.8], ['telescope', 'c', 1, 0.6]], hang: [['picture', 1], ['picture', 1], ['map', 0.8]] },
  pub: { items: [['backbar', 'W', 1, 1], ['bar', '>backbar:1.5:0', 1, 1], ['pubtable', 'c', 4, 0.9], ['booth', 'w', 2, 0.8, SOFT], ['fireplace', 'w', 1, 0.6, [0xb8ab93, 0x8f6a4c]], ['barrelstack', 'w', 1, 0.5], ['piano', 'w', 1, 0.5, SOFT]], hang: [['dartboard', 0.8], ['antlers', 0.6], ['pictures', 0.8], ['picture', 0.6], ['notices', 0.3]] },
  forge: { items: [['forge', 'W', 1, 1, [0xb8674c, 0x9a5a44]], ['anvil', '>forge:1.75:0', 1, 1], ['workbench', 'w', 1, 0.9], ['grindstone', 'c', 1, 0.8], ['trough', 'w', 1, 0.7], ['rack', 'w', 1, 0.8], ['sacks', 'k', 1, 0.8], ['forge', 'w', 1, 0.5, [0xb8674c]], ['anvil', 'c', 1, 0.4], ['cart', 'c', 1, 0.3]], hang: [['toolwall', 1], ['toolwall', 0.8]], lamp: 'lamp_mill' },
  machine: { items: [['lathe', 'c', 3, 0.9], ['dynamo', 'c', 1, 0.6], ['press', 'c', 1, 0.6], ['workbench', 'w', 3, 0.9], ['panelboard', 'w', 1, 0.8], ['boiler', 'w', 1, 0.6], ['rack', 'w', 2, 0.8], ['crategroup', 'c', 1, 0.7], ['cablereel', 'k', 1, 0.6], ['barrels', 'k', 1, 0.5]], hang: [['toolwall', 0.9], ['notices', 0.6], ['pipes', 0.9], ['pipes', 0.9]], lamp: 'lamp_mill' },
  power: { items: [['dynamo', 'c', 3, 1], ['boiler', 'w', 2, 0.9], ['panelboard', 'w', 3, 1], ['workbench', 'w', 1, 0.7], ['cablereel', 'k', 1, 0.6]], hang: [['notices', 0.5], ['pipes', 1], ['pipes', 1], ['toolwall', 0.5]], lamp: 'lamp_mill' },
  nave: { items: [['altar', 'W', 1, 1, [0xe8dcc4]], ['organ', 'w', 1, 0.7], ['lectern', 'c', 1, 0.8, SOFT], ['pew', 'rows', 24, 1]], lamp: 'chandelier' },
  class: { items: [['desk', '!2.1', 1, 1], ['schooldesk', 'rows', 16, 1], ['globe', 'k', 1, 0.9], ['bookcase', 'w', 2, 0.8, WOOD], ['stove', 'k', 1, 0.8]], hang: [['blackboard', 1], ['map', 1], ['coats', 0.7]] },
  seats: { items: [['seats', 'rows', 20, 1, [0xa03a34]]], lamp: 'chandelier' },
  stage: { items: [['piano', 'k', 1, 0.8, SOFT], ['screen', 'w', 2, 0.9, SOFT], ['mannequin', 'w', 2, 0.8, SOFT], ['crategroup', 'k', 1, 0.7]] },
  lab: { items: [['telescope', 'c', 1, 1], ['desk', 'w', 1, 1, SOFT], ['globe', 'k', 1, 0.9], ['bookcase', 'w', 3, 0.9, WOOD], ['workbench', 'w', 1, 0.6]], hang: [['map', 1], ['blackboard', 0.6], ['picture', 0.4]], rug: 0.5 },
  stable: { items: [['stallpen', 'comb', 7, 1], ['trough', 'w', 2, 0.9], ['haystack', 'k', 2, 0.9], ['bale', 'c', 1, 0.7], ['cart', 'c', 1, 0.5], ['barrels', 'k', 1, 0.5]], hang: [['saddles', 1], ['toolwall', 0.5], ['saddles', 0.6]], lamp: 'lamp_mill' },
  loft: { items: [['haystack', 'k', 2, 0.7], ['sacks', 'w', 2, 0.8], ['crategroup', 'c', 2, 0.7], ['luggage', 'w', 1, 0.6], ['rack', 'w', 1, 0.6], ['screen', 'k', 1, 0.2, SOFT]], lamp: 'lamp_mill' },
  bakery: { items: [['oven', 'W', 1, 1, [0xb8674c, 0xe0d4c0]], ['workbench', 'c', 1, 0.9], ['kcounter', 'w', 2, 1, CABIN], ['sacks', 'k', 2, 1], ['shelf_bread', 'w', 1, 1, WOOD]], hang: [['wallshelf', 1], ['pans', 0.9]] },
  weave: { items: [['loom', 'c', 3, 1, SOFT], ['shelf_cloth', 'w', 3, 0.9, WOOD], ['mannequin', 'k', 1, 0.8, SOFT], ['workbench', 'w', 1, 0.6]], hang: [['wallshelf', 0.5], ['picture', 0.5]] },
  print: { items: [['press', 'c', 3, 1], ['desk', 'w', 2, 0.9, SOFT], ['rack', 'w', 2, 0.9], ['filecab', 'w', 2, 0.8, [0x5f7a70]], ['workbench', 'w', 1, 0.8]], hang: [['notices', 1], ['notices', 0.8], ['map', 0.6], ['pipes', 0.7]], lamp: 'lamp_mill' },
  still: { items: [['vat', 'c', 3, 1, [0xb8674c]], ['barrelstack', 'w', 3, 0.95], ['sacks', 'k', 2, 0.8], ['rack', 'w', 1, 0.8], ['workbench', 'w', 1, 0.7]], hang: [['toolwall', 0.5], ['herbs', 0.6]], lamp: 'lamp_mill' },
  fish: { items: [['fishtable', 'rows', 9, 1], ['fishcrates', 'k', 3, 1], ['barrels', 'w', 2, 0.8], ['netrack', 'w', 2, 0.9], ['pots', 'w', 2, 0.8]], hang: [['notices', 0.8]], lamp: 'lamp_mill' },
  net: { items: [['netrack', 'w', 4, 1], ['skiff', 'c', 1, 0.9], ['workbench', 'w', 2, 0.9], ['cablereel', 'c', 3, 0.9], ['pots', 'k', 2, 0.9], ['rack', 'w', 1, 0.8], ['crategroup', 'c', 1, 0.6]], hang: [['toolwall', 0.9], ['wallshelf', 0.5]], lamp: 'lamp_mill' },
  mess: { items: [['longtable', 'c', 2, 1, SOFT], ['range', 'W', 1, 1], ['kcounter', 'w', 1, 0.9, CABIN], ['dresser', 'w', 1, 0.7, CABIN]], hang: [['pans', 1], ['wallshelf', 0.8]] },
  bank: { items: [['teller', 'line:2.6', 3, 1, [0xe8dcc4]], ['desk', 'w', 1, 0.8, SOFT], ['bust', 'k', 2, 0.8], ['plantpot', 'k', 2, 0.9, CLAY], ['sofa', 'w', 1, 0.7, SOFT]], hang: [['picture', 1], ['notices', 0.5]], rug: 1, lamp: 'chandelier' },
  vault: { items: [['vault', 'w', 1, 1], ['safe', 'w', 4, 1], ['rack', 'w', 1, 0.8], ['crategroup', 'c', 1, 0.8]], lamp: 'lamp_mill' },
  laundry: { items: [['bathtub', 'w', 1, 0.8, SOFT], ['sink', 'w', 2, 1, CABIN], ['shelf_cloth', 'w', 2, 1, WOOD], ['stove', 'k', 1, 1], ['kcounter', 'w', 1, 0.8, CABIN]], hang: [['wallshelf', 0.8]] },
  veranda: { items: [['bench', 'w', 1, 0.8], ['barrels', 'k', 1, 0.4], ['planter', 'k', 1, 0.5, CABIN], ['armchair', 'w', 1, 0.4, SOFT]] },
  terrace: { items: [['planter', 'w', 2, 0.9, CABIN], ['topiary', 'k', 2, 0.6], ['bench', 'w', 1, 0.6], ['tableset', 'c', 1, 0.4, SOFT], ['telescope', 'c', 1, 0.15]] },
};
/** Big rooms hold more of the same: what stands in ranks across the floor, and how much of the floor should be taken. */
const RANKS: Partial<Record<Kind, Array<[PropName, number[]?]>>> = {
  machine: [['lathe'], ['workbench'], ['press'], ['lathe'], ['crategroup']], work: [['workbench'], ['crategroup'], ['workbench'], ['barrelstack']], office: [['desk', SOFT]], store: [['rack'], ['crategroup'], ['rack'], ['barrelstack']],
  library: [['bookcase', WOOD], ['readtable', SOFT]], museum: [['bust'], ['globe'], ['bust'], ['telescope']], print: [['press'], ['workbench'], ['press'], ['crategroup']], weave: [['loom', SOFT]], shop: [['shopcounter', CABIN], ['crategroup'], ['barrels'], ['shelf_tins', WOOD]],
  bath: [['bathtub', SOFT], ['bathtub', SOFT], ['screen', SOFT]], mess: [['longtable', SOFT]], lobby: [['sofa', SOFT], ['planter', CABIN]], loft: [['crategroup'], ['sacks'], ['haystack']], still: [['vat', [0xb8674c]], ['barrelstack']], pub: [['pubtable']],
  dining: [['tableset', SOFT]], net: [['netrack'], ['cablereel'], ['crategroup']], hall: [['planter', CABIN], ['sofa', SOFT], ['bust']], power: [['dynamo'], ['workbench']], forge: [['anvil'], ['workbench']], laundry: [['bathtub', SOFT], ['shelf_cloth', WOOD]], lab: [['desk', SOFT], ['bookcase', WOOD]], stage: [['crategroup'], ['mannequin', SOFT], ['screen', SOFT]], barrack: [['luggage']],
};
/** Things a room has one of. */
const ONCE = new Set<string>(['fireplace', 'range', 'altar', 'organ', 'reception', 'backbar', 'bar', 'vault', 'oven', 'teller', 'clocktall', 'tableset', 'longtable', 'piano', 'gramophone', 'globe', 'forge', 'telescope', 'bed_d', 'sink', 'basin', 'loo', 'cart']);
const EXTRA: Partial<Record<Kind, Item[]>> = { hall: [['bench', 'w', 1, 1], ['plantpot', 'k', 1, 1, CLAY], ['sideboard', 'w', 1, 1, CABIN], ['armchair', 'w', 1, 1, SOFT], ['luggage', 'w', 1, 1], ['bust', 'w', 1, 1], ['bookcase', 'w', 1, 1, WOOD]], bath: [['screen', 'w', 1, 1, SOFT], ['bench', 'w', 1, 1], ['basin', 'w', 1, 1, CABIN], ['plantpot', 'k', 1, 1, CLAY]],
  lobby: [['bench', 'w', 1, 1], ['bookcase', 'w', 1, 1, WOOD]], stage: [['crategroup', 'w', 1, 1]] };
/** Half width and half height of what hangs on a wall, and how high its middle goes. */
const HANG: Record<string, [number, number, number]> = { picture: [0.58, 0.4, 1.72], pictures: [0.78, 0.38, 1.72], mirror: [0.42, 0.6, 1.6], coats: [0.68, 1.0, 1.72], toolwall: [0.92, 0.55, 1.62], wallshelf: [0.67, 0.5, 1.72], pans: [0.76, 0.3, 1.85], notices: [0.72, 0.45, 1.6], map: [0.82, 0.56, 1.65], blackboard: [1.12, 0.64, 1.55], dartboard: [0.52, 0.23, 1.7], antlers: [0.48, 0.5, 1.95], saddles: [0.76, 0.42, 1.5], keyrack: [0.82, 0.5, 1.75], herbs: [0.82, 0.3, 2.75], pipes: [1.0, 0.1, 2.62] };

/** Facing codes: 0 the front, 1 right, 2 the back, 3 left, as (u, v). */
export const FACE = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
export interface Thing { n: PropName; u: number; y: number; v: number; q: number; tint?: number }
export interface Hung { k: string; u: number; y: number; v: number; rot: number; s: number; on: number; tint?: number; tilt?: number; sy?: number; in?: boolean; box?: number }
/** A stretch of wall: which way it faces, where its face is, from where to where, and the openings in it (middle, half width, sill height). */
export interface Wall { q: number; at: number; a: number; b: number; holes: Array<[number, number, number]>; on: (c: number) => number }
type Rect = [number, number, number, number];
export interface Space {
  kind: Kind; family: Family; y: number; has: (u: number, v: number) => boolean; box: Rect; cells: number;
  walls: Wall[]; gates: Array<[number, number]>; keep: Rect[]; /** Under or over the stairs: nowhere to stand. */ shut: Rect[]; ceil: number; stock: string; r: () => number;
  things: Thing[]; hung: Hung[]; lamps: number[][]; spots: Array<[number, number, number]>; floor: number; above: (u: number, v: number) => number;
}

export function furnish(s: Space): void {
  const { r, y } = s, set = ROOMS[s.kind], taken: Array<{ r: Rect; h: number; n: string; u: number; v: number; q: number }> = [], [bu0, bv0, bu1, bv1] = s.box;
  const hits = (a: Rect, b: Rect, g: number) => a[0] < b[2] + g && a[2] > b[0] - g && a[1] < b[3] + g && a[3] > b[1] - g;
  const within = (a: Rect) => { const m = 0.02; for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) if (!s.has(a[0] - m + ((a[2] - a[0] + 2 * m) * i) / 2, a[1] - m + ((a[3] - a[1] + 2 * m) * j) / 2)) return false; return true; };
  // Where a person could stand, on a grid finer than a stride.
  const G = 0.4, nu = Math.max(1, Math.floor((bu1 - bu0) / G)), nv = Math.max(1, Math.floor((bv1 - bv0) / G)), pt = (k: number): [number, number] => [bu0 + ((k % nu) + 0.5) * ((bu1 - bu0) / nu), bv0 + (Math.floor(k / nu) + 0.5) * ((bv1 - bv0) / nv)], open: boolean[] = [];
  const e = 0.54; for (let k = 0; k < nu * nv; k++) { const [u, v] = pt(k); open.push(!s.shut.some((q) => hits(q, [u - 0.4, v - 0.4, u + 0.4, v + 0.4], 0)) && s.has(u - e, v - e) && s.has(u + e, v - e) && s.has(u - e, v + e) && s.has(u + e, v + e)); }
  const near = (u: number, v: number, l: boolean[]) => { let b = -1, bd = 1.1; for (let k = 0; k < l.length; k++) if (l[k]) { const [a, c] = pt(k), d = Math.hypot(a - u, c - v); if (d < bd) { bd = d; b = k; } } return b; };
  const flood = (extra?: Rect): boolean[] | null => {
    const l = open.map((o, k) => { if (!o) return false; const [u, v] = pt(k), me: Rect = [u - 0.42, v - 0.42, u + 0.42, v + 0.42]; return !(extra && hits(extra, me, 0)) && !taken.some((t) => t.h > 0.5 && hits(t.r, me, 0)); });
    const gates = s.gates.map(([u, v]) => near(u, v, l)), first = gates.length ? gates[0]! : l.indexOf(true);
    if (first < 0 || gates.includes(-1)) return null;
    const seen = l.map(() => false), stack = [first]; seen[first] = true; let n = 0;
    while (stack.length) { const k = stack.pop()!; n++; for (const [q, ok] of [[k - 1, k % nu > 0], [k + 1, k % nu < nu - 1], [k - nu, k >= nu], [k + nu, k + nu < l.length]] as const) if (ok && l[q] && !seen[q]) { seen[q] = true; stack.push(q); } }
    return gates.every((g) => seen[g]) && n > l.filter(Boolean).length * 0.72 ? seen : null;
  };
  const size = (n: string) => PROPS[propIndex(n)]!, tint = (p?: number[]) => (p ? p[Math.floor(r() * p.length)] : undefined);
  const put = (n: PropName, u: number, v: number, q: number, dye?: number, loose = false): boolean => {
    const [, a, b, h] = size(n), w = q % 2 ? b : a, d = q % 2 ? a : b, box: Rect = [u - w, v - d, u + w, v + d];
    if (!within(box) || taken.some((t) => hits(t.r, box, loose ? -0.05 : 0.03)) || s.keep.some((k) => hits(k, box, 0)) || (h > 0.5 && !flood(box))) return false;
    taken.push({ r: box, h, n, u, v, q }); s.things.push({ n, u, y, v, q, ...(dye === undefined ? {} : { tint: dye }) });
    return true;
  };
  const byWall = (n: PropName, how: string, dye?: number): boolean => {
    const [, a, b, h] = size(n), list: Array<[number, number, number, number]> = [];
    for (const w of s.walls) {
      const mid = (w.a + w.b) / 2, span = (w.b - w.a) / 2;
      if (how === 'comb') { for (let c = w.a + 1; c < w.b - 0.5; c += 2) list.push([r() * 0.2 + (w.q % 2 ? 0 : 1), c + (n === 'stallpen' ? 1 : 0), w.at, w.q]); continue; }
      for (let c = w.a + a + 0.04; c <= w.b - a - 0.04 + 1e-6; c += 0.25) {
        if (w.holes.some(([m, hw, sill]) => Math.abs(m - c) < hw + a + 0.06 && h > sill - 0.04)) continue;
        const edge = Math.min(c - w.a, w.b - c) - a, u = (how === 'k' ? edge * 1.3 : how === 'W' ? Math.abs(c - mid) * 0.8 - span * 0.35 : Math.min(edge, Math.abs(c - mid)) * 0.45) + r() * (how === 'W' ? 0.7 : 1.3) + (w.q === 2 && how === 'W' ? 0.5 : 0);
        list.push([u, c, w.at, w.q]);
      }
    }
    list.sort((p, q) => p[0] - q[0]);
    for (const [, c, at, q] of list.slice(0, how === 'comb' ? 40 : 14)) { const f = FACE[q]!, o = at + (f[0] + f[1]) * (b + 0.02); if (s.walls.some((w) => w.q === q && w.at === at && w.holes.some(([m, hw, sill]) => Math.abs(m - c) < hw + a + 0.04 && h > sill - 0.04))) continue; if (put(n, q % 2 ? o : c, q % 2 ? c : o, q, dye)) return true; }
    return false;
  };
  const openFloor = (n: PropName, dye?: number): boolean => {
    const list: Array<[number, number, number]> = [], cu = (bu0 + bu1) / 2, cv = (bv0 + bv1) / 2;
    for (let u = bu0 + 0.5; u < bu1; u += 0.5) for (let v = bv0 + 0.5; v < bv1; v += 0.5) list.push([(Math.abs(u - cu) + Math.abs(v - cv)) * 0.6 + r() * 1.4, u, v]);
    list.sort((p, q) => p[0] - q[0]);
    for (const [, u, v] of list.slice(0, 16)) if (put(n, u, v, Math.floor(r() * 4), dye)) return true;
    return false;
  };
  for (const [n0, how, many, odds, dyes] of set?.items ?? []) {
    const n = (n0 === 'shelf_tins' ? `shelf_${s.stock}` : n0) as PropName, dye = tint(dyes);
    if (n0 !== n && n === 'shelf_cloth' && how === 'w' && r() < 0.8) byWall('mannequin', 'k', tint(SOFT));
    if (how === 'rows') {
      // Facing the back of the room, either side of an aisle.
      const [, a, b] = size(n), cu = (bu0 + bu1) / 2, step = b * 2 + (n === 'fishtable' ? 1.5 : 0.62), across = Math.max(1, Math.floor((bu1 - bu0) / 2 / (a * 2 + 0.05) - 0.45)); let left = many;
      for (let v = bv0 + (n === 'fishtable' ? 1.7 : 3.1); v < bv1 - 1.4; v += step) for (let k = 0; k < across; k++) for (const sd of [-1, 1]) if (left > 0 && put(n, cu + sd * (0.72 + a + k * (a * 2 + 0.02)), v, n === 'fishtable' ? 0 : 0, dye, true)) left--;
      continue;
    }
    if (how.startsWith('line')) { const [, a] = size(n), d = Number(how.split(':')[1]), span = bu1 - bu0, k = Math.min(many, Math.floor((span - 1.5) / (a * 2))); for (let i = 0; i < k; i++) put(n, bu0 + 0.2 + a + i * a * 2, bv0 + d, 0, dye, true); continue; }
    if (how.startsWith('!')) { put(n, (bu0 + bu1) / 2 + 1.2, bv0 + Number(how.slice(1)), 0, dye); continue; }
    for (let k = 0; k < many; k++) {
      if (r() > odds) continue;
      if (how[0] === '>' || how[0] === '+') {
        const [name, dist, turned, aside] = how.slice(1).split(':'), a = taken.find((t) => t.n === (name === 'shelf_tins' ? `shelf_${s.stock}` : name));
        if (a) {
          const f = FACE[a.q]!, sx = f[1], sz = -f[0], mine = size(n), his = size(a.n);
          if (how[0] === '>') { const back = (PROPS[propIndex(a.n)]![2]) as number, d = Number(dist) - back, o = Number(aside ?? 0); if (put(n, a.u + f[0] * d + sx * o, a.v + f[1] * d + sz * o, (a.q + (turned === '1' ? 2 : 0)) % 4, dye, n === 'teatable')) continue; }
          else { const sd = k % 2 ? -1 : 1, o = his[1] + mine[1] + (n === 'armchair' ? 0.35 : 0.06), d = n === 'armchair' ? 0.9 : mine[2] - his[2]; if (put(n, a.u + f[0] * d + sx * o * sd, a.v + f[1] * d + sz * o * sd, n === 'armchair' ? (a.q + (sd > 0 ? 3 : 1)) % 4 : a.q, dye)) continue; }
        }
        if (n === 'teatable' || n === 'nightstand' || n === 'anvil') continue;
        byWall(n, 'w', dye);
      } else if (how === 'c') openFloor(n, dye); else byWall(n, how, dye);
    }
  }
  if (s.cells >= 8 && set && s.kind !== 'nave' && s.kind !== 'terrace' && s.kind !== 'veranda' && s.kind !== 'cloister') {
    const full = () => taken.reduce((a, t) => a + (t.r[2] - t.r[0]) * (t.r[3] - t.r[1]), 0) / (s.cells * 4), ranks = RANKS[s.kind];
    if (ranks && s.cells >= (s.kind === 'hall' ? 14 : 10)) {
      // Everything in a rank faces the same way, with an aisle all round.
      const wide = bu1 - bu0 > bv1 - bv0, q = wide ? 1 : 0; let row = 0;
      for (let along = 1.5; along < (wide ? bu1 - bu0 : bv1 - bv0) - 1.2 && full() < (s.kind === 'hall' ? 0.1 : 0.27); row++) {
        const [n0, dyes] = ranks[row % ranks.length]!, n = (n0 === 'shelf_tins' ? `shelf_${s.stock}` : n0) as PropName, [, a, b] = size(n), dye = tint(dyes), span = (wide ? bv1 - bv0 : bu1 - bu0) - 2, k = Math.max(1, Math.floor((span + 0.9) / (a * 2 + 0.9)));
        for (let i = 0; i < k; i++) { const c = 1 + ((i + 0.5) * span) / k; put(n, wide ? bu0 + along + b : bu0 + c, wide ? bv0 + c : bv0 + along + b, q, dye); }
        along += b * 2 + (n === 'seats' ? 0.6 : 1.25);
      }
    }
    const more = [...set.items.filter(([n, how]) => (how === 'w' || how === 'k') && !ONCE.has(n)), ...(EXTRA[s.kind] ?? [])];
    for (let miss = 0, k = 0; more.length && miss < 5 && k < 26 && full() < (s.kind === 'hall' || s.kind === 'lobby' ? 0.13 : 0.33); k++) { const [n0, how, , , dyes] = more[Math.floor(r() * more.length)]!; if (!byWall((n0 === 'shelf_tins' ? `shelf_${s.stock}` : n0) as PropName, how, tint(dyes))) miss++; }
  }
  // On the walls, wherever nothing tall stands in front.
  const long = s.walls.reduce((a, w) => a + w.b - w.a, 0), hung = Array.from({ length: Math.max(1, Math.min(4, Math.round(long / 15))) }, () => set?.hang ?? []).flat();
  const used: Array<[number, number, number, number]> = [];
  for (const [k, odds] of hung) {
    if (r() > odds) continue;
    const [hw, hh, up] = HANG[k]!, list: Array<[number, Wall, number]> = [];
    for (const w of s.walls) for (let c = w.a + hw + 0.12; c <= w.b - hw - 0.12; c += 0.3) {
      if (k !== 'pipes' && w.holes.some(([m, h]) => Math.abs(m - c) < h + hw + 0.14)) continue;
      const f = FACE[w.q]!, face = (t: Rect) => (f[0] > 0 ? t[0] - w.at : f[0] < 0 ? w.at - t[2] : f[1] > 0 ? t[1] - w.at : w.at - t[3]), lo = w.q % 2 ? 1 : 0;
      if (taken.some((t) => t.h > up - hh - 0.02 && face(t.r) < 0.3 && t.r[lo] < c + hw && t.r[lo + 2] > c - hw) || used.some(([q, at, m, h]) => q === w.q && at === w.at && Math.abs(m - c) < h + hw + 0.12)) continue;
      const over = taken.some((t) => face(t.r) < 0.3 && t.r[lo] < c && t.r[lo + 2] > c) ? 0 : 0.5; list.push([over + r() + (k === 'blackboard' && w.q !== 0 ? 5 : 0), w, c]);
    }
    list.sort((p, q) => p[0] - q[0]);
    const best = list[0]; if (!best) continue;
    const [, w, c] = best, f = FACE[w.q]!, off = k === 'herbs' ? 0.42 : 0, at = w.at + (f[0] + f[1]) * off;
    used.push([w.q, w.at, c, hw]);
    s.hung.push({ k, u: w.q % 2 ? at : c, y: y + up, v: w.q % 2 ? c : at, rot: (w.q * Math.PI) / 2, s: 1, on: w.on(c), in: true });
  }
  // A light in every room, more in the big ones; a rug where people sit.
  const kind = set?.lamp ?? (s.family === 'mill' || s.family === 'rough' ? 'lamp_mill' : s.family === 'smart' && s.cells > 7 && r() < 0.6 ? 'chandelier' : 'pendant'), shade = [0xf2dcae, 0xd8674a, 0x6f9a90, 0xe8b45a, 0xe8e0d0][Math.floor(r() * 5)]!;
  if (s.kind !== 'terrace') {
    const step = 6.4, mu = Math.max(1, Math.round((bu1 - bu0) / step)), mv = Math.max(1, Math.round((bv1 - bv0) / step)), tall = s.ceil > 4;
    for (let i = 0; i < mu; i++) for (let j = 0; j < mv; j++) {
      let u = bu0 + ((i + 0.5) * (bu1 - bu0)) / mu, v = bv0 + ((j + 0.5) * (bv1 - bv0)) / mv;
      if (!s.has(u - 0.4, v) || !s.has(u + 0.4, v) || s.above(u, v) < 0) { let b = 9; const [ou, ov] = [u, v]; for (let k = 0; k < open.length; k++) if (open[k]) { const p = pt(k), d = Math.hypot(p[0] - ou, p[1] - ov); if (d < b && s.above(...p) >= 0) { b = d; [u, v] = p; } } if (b > 4) continue; }
      const top = y + s.ceil; s.hung.push({ k: kind, u, y: top, v, rot: 0, s: tall && kind === 'chandelier' ? 1.6 : 1, on: s.above(u, v), tint: shade, in: true });
      s.lamps.push([u, top - (kind === 'chandelier' ? 0.7 : 0.95), v, bu0, y - 0.05, bv0, bu1, y + s.ceil + (tall ? 5 : 0.3), bv1, s.cells > 14 ? 1.5 : 1]);
    }
  }
  if (r() < (set?.rug ?? 0)) {
    const t = taken.find((o) => o.n === 'teatable') ?? taken.find((o) => o.n === 'tableset' || o.n === 'longtable' || o.n === 'desk' || o.n === 'readtable'), cu = t?.u ?? (bu0 + bu1) / 2, cv = t?.v ?? (bv0 + bv1) / 2, wide = bu1 - bu0 > bv1 - bv0, dye = [0xa03f38, 0x3f6070, 0xb8803a, 0x5f7048, 0x7a4a68][Math.floor(r() * 5)]!;
    for (const [k, w, d] of t && t.n !== 'teatable' && t.n !== 'desk' ? ([['rug_o', 1.1, 1.1]] as const) : ([['rug', 1.38, 0.86], ['rug_o', 1.1, 1.1], ['rug_r', 1.0, 0.44]] as const)) {
      const turn = (t ? t.q % 2 === 1 : !wide) ? 1 : 0, a = turn ? d : w, b = turn ? w : d;
      if (!within([cu - a, cv - b, cu + a, cv + b])) continue;
      s.hung.push({ k, u: cu, y: y + 0.004, v: cv, rot: (turn * Math.PI) / 2, s: 1, on: s.floor, tint: dye, in: true });
      break;
    }
  }
  const free = flood();
  if (free) { const all = free.flatMap((f, k) => (f ? [k] : [])), deep = Math.min(y > 1 && s.cells > 7 ? 2.4 : 0.8, Math.min(bu1 - bu0, bv1 - bv0) * 0.36), inner = all.filter((k) => { const [u, v] = pt(k); return Math.min(u - bu0, bu1 - u, v - bv0, bv1 - v) > deep; }), l = inner.length ? inner : all; for (let n = s.cells > 12 ? 2 : 1; n > 0 && l.length; n--) if (r() < (s.kind === 'hall' ? 0.14 : 0.35)) { const [u, v] = pt(l[Math.floor(r() * l.length)]!); s.spots.push([u, y, v]); } }
}
