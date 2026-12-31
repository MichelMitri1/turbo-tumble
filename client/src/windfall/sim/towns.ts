/** How each town is laid out: its streets, the buildings it is known for, who lives between them, and what stands in the open. Three-free. */
import { DISTRICTS, ground, roadDist, riverDist, ROADS, type District, type PropName } from './island';
import { lotSize, type Lot } from './place';
import { PLANS, type PlanName, type SkinName } from './plans';
import type { Builder } from './works';

type Street = [x0: number, z0: number, x1: number, z1: number, w: number];
type Mark = [plan: PlanName, x: number, z: number, turn: number, skin?: SkinName];
interface Town { streets: Street[]; stone: boolean; marks: Mark[]; fill: PlanName[]; skins: SkinName[]; count: number; things: Array<[PropName, number, number, number?]>; yard: PropName[]; steep?: number }
/** Places are measured from the middle of the town; turned 0 a building faces +z, 1 +x, 2 −z, 3 −x. */
export const TOWNS: Record<string, Town> = {
  ropewalk: { stone: true, streets: [[-84, 66, 84, 66, 8], [-84, 25, 84, 25, 6], [-41, -64, -41, 66, 6], [30, -34, 30, 66, 6], [-41, -18, 30, -18, 5]], skins: ['wharf', 'lap', 'town'], count: 27,
    marks: [['customs', -4, 53, 0, 'grand'], ['ropewalk', 57, 32.5, 2], ['fishhall', 15, 55, 0], ['inn', -26, 55, 0, 'wharf'], ['warehouse', 44, 52, 0, 'mill'], ['warehouse', 61, 52, 0, 'wharf'], ['boathouse', -62, 56, 0], ['warehouse', 78, 52, 0, 'mill'], ['smoke', -78, 57, 0], ['smoke', -52, 57, 0], ['general', -20, 15, 0, 'wharf'], ['bank', 6, 12, 0], ['chapel', -62, -2, 1]],
    fill: ['row', 'rowhome', 'row', 'porch', 'rowhome', 'weaver', 'inn', 'row', 'bakery', 'cot'], yard: ['pots', 'fishcrates', 'barrels', 'crategroup', 'netrack', 'skiff', 'bollard', 'cablereel', 'bench', 'planter', 'streetlamp'],
    things: [['crane', 40, 74], ['crane', -14, 75], ['shipframe', -76, 78, 1], ['clock', -36, 20], ['lorry', 70, 62, 1], ['lorry', -46, 40], ['kiosk', 25, 20], ['statue', 0, 20], ['watertower', -74, 12], ['fishcrates', 12, 71], ['fishcrates', 16, 71], ['pots', 22, 71], ['pots', 26, 71.5], ['netrack', -30, 72], ['netrack', -34, 72], ['crategroup', 48, 71], ['crategroup', 51, 72], ['cablereel', 58, 71], ['bollard', -60, 74], ['bollard', -8, 75], ['bollard', 30, 75], ['bollard', 66, 75], ['horsetrough', -37, 4], ['adcolumn', 25, -14], ['stall', -20, 62], ['stall', -10, 62], ['stall', 8, 62], ['stall', 20, 62]] },
  marrow: { stone: false, streets: [[-90, -34, 30, -34, 5], [-52, -80, -52, 40, 5], [24, 14, 96, 14, 5]], skins: ['cottage', 'barn', 'lap'], count: 7,
    marks: [['farmhouse', -36, -46, 0], ['barn', -66, -48, 0], ['stables', -34, -24, 2], ['granary', -64, -20, 1], ['dairy', -66, -70, 1], ['farmhouse', 44, 25, 2, 'lap'], ['barn', 66, 29, 2], ['cider', 46, 2, 0], ['barn', -36, 24, 3], ['general', 22, -14, 3], ['smithy', -20, 30, 1, 'barn'], ['chapel', 40, -40, 3]],
    fill: ['cot', 'cotwing', 'shed', 'longhouse', 'dairy', 'cot'], yard: ['haystack', 'bale', 'cart', 'barrels', 'trough', 'sacks', 'crategroup', 'bench', 'horsetrough', 'logs'],
    things: [['mill', -84, -22], ['silo', 84, 26], ['silo', 88.5, 26], ['silo', -80, -58], ['windpump', 24, -52], ['greenhouse', 78, -4], ['greenhouse', 85, -4], ['well', -48, -30], ['well', 32, 10], ['horsetrough', -47, -46], ['haystack', -50, -58], ['haystack', -47, -61], ['trike', 38, 9], ['signpost', 12, 6], ['kiln', 92, 40]] },
  cinder: { stone: true, streets: [[-84, 18, 72, 18, 8], [-40, -80, -40, 80, 7], [28, -60, 28, 70, 7], [-40, -36, 28, -36, 6]], skins: ['mill', 'tin', 'town'], count: 15,
    marks: [['foundry', 2, 34, 2], ['power', -58, 32, 2], ['machines', -6, -48, 2], ['machines', 44, 34, 3, 'mill'], ['worksoffice', 40, 6, 0], ['paper', -58, -4, 1], ['foundry', -62, 60, 1, 'tin'], ['warehouse', 6, 5, 0, 'mill'], ['firehouse', -20, 4, 0, 'mill'], ['sawmill', 46, -46, 3], ['flats', -22, -20, 2, 'town'], ['tenement', 8, -20, 2, 'town'], ['inn', 52, -22, 3, 'wharf']],
    fill: ['rowhome', 'shed', 'row', 'warehouse', 'worksoffice', 'shed', 'rowhome', 'bunkhouse', 'hut'], yard: ['pile', 'barrels', 'crategroup', 'cablereel', 'cart', 'substation', 'logs', 'winch', 'streetlamp', 'sacks', 'tank'],
    things: [['gasometer', 60, 58], ['gasometer', 48, 68], ['furnace', 6, 56], ['furnace', 13, 56], ['furnace', -1, 56], ['stack', -76, 44], ['stack', -46, 48], ['stack', 24, 48], ['watertower', 66, 6], ['steamshovel', -14, 72], ['silo', 34, 52], ['substation', -70, 24], ['substation', -74, 24], ['lorry', -36, 6], ['lorry', 33, -14], ['cablereel', -46, 24], ['kiln', -20, 58], ['kiln', -27, 58], ['pile', 20, 62], ['pile', -12, 62], ['crane', 58, -4]] },
  lantern: { stone: true, steep: 3.4, streets: [[-62, 14, 62, 14, 5], [-60, -26, 44, -26, 5], [38, -60, 38, 60, 5], [-34, -40, -34, 50, 5]], skins: ['timbered', 'chalet', 'town'], count: 22,
    marks: [['chapel', 54, -6, 3], ['school', -12, 24, 2], ['inn', 22, 24, 2, 'timbered'], ['weaver', -14, 5, 0], ['library', 22, -38, 0, 'town'], ['bakery', -44, 4, 1], ['smithy', -46, -14, 1], ['clocktower', 14, -4, 0], ['general', -20, -36, 0, 'lap']],
    fill: ['row', 'cot', 'cottage3', 'rowhome', 'cotwing', 'row', 'toll', 'porch'], yard: ['bench', 'planter', 'barrels', 'streetlamp', 'logs', 'topiary', 'postbox', 'crategroup'],
    things: [['fountain', 28, 4], ['statue', 28, -14], ['watertower', -62, -40], ['signpost', 6, 9], ['clock', 33, 18], ['sundial', 46, 14], ['horsetrough', 33, 28], ['stall', 34, -6, 3], ['stall', 34, 0, 3], ['kiosk', -28, 9]] },
  saltbox: { stone: true, streets: [[-70, 22, 74, 22, 6], [-20, -14, -20, 74, 5], [30, 4, 30, 72, 5], [-70, 52, 60, 52, 5], [-50, -30, -50, 52, 5]], skins: ['lap', 'wharf'], count: 27,
    marks: [['porch', 8, 33, 2], ['general', 10, 12, 0, 'lap'], ['inn', -36, 12, 0, 'lap'], ['boathouse', -34, 60, 2], ['chapel', 46, 36, 3], ['bakery', -34, 32, 2, 'lap'], ['pavilion', 10, 62, 2], ['fishhall', 46, 62, 3], ['school', -66, 0, 1]],
    fill: ['porch', 'cot', 'row', 'rowhome', 'porch', 'cot', 'stiltcot', 'rowhome'], yard: ['planter', 'bench', 'streetlamp', 'skiff', 'barrels', 'postbox', 'pots', 'topiary', 'trike'],
    things: [['beacon', 14, 80], ['fountain', 5, 22], ['clock', -14, 17], ['kiosk', 24, 17], ['statue', 36, 17], ['beachhut', -60, 74], ['beachhut', -57, 74], ['beachhut', -54, 74], ['beachhut', -51, 74], ['beachhut', -48, 74], ['skiff', -40, 74], ['netrack', -30, 74]] },
  osprey: { stone: false, streets: [[-44, 22, 14, 22, 4], [-44, -26, 20, -26, 4]], skins: ['log', 'cottage'], count: 7,
    marks: [['lodge', -24, 34, 2], ['bunkhouse', -26, -34, 0], ['lookout', -40, 4, 1], ['bunkhouse', -24, 14, 0], ['general', -8, -36, 0, 'log'], ['stables', 38, 24, 2]],
    fill: ['hut', 'hut', 'longhouse', 'cot', 'hut', 'shed'], yard: ['logs', 'tent', 'barrels', 'bench', 'crategroup', 'cart', 'trough'],
    things: [['logs', 24, 10], ['logs', -14, 24], ['tent', 30, -6], ['tent', 35, -9], ['tent', 34, -2], ['tent', 26, -14], ['horsetrough', 14, 34], ['signpost', 4, 12], ['telescope', -34, 10], ['watertower', -52, 34]] },
  oldchoir: { stone: false, streets: [[-30, 30, 34, 30, 5]], skins: ['stone', 'cottage'], count: 5,
    marks: [['toll', -34, 8, 1, 'cottage'], ['cotwing', 34, 40, 2]],
    fill: ['cot', 'longhouse', 'hut', 'cotwing'], yard: ['stones', 'bench', 'topiary', 'stones', 'sundial'],
    things: [['obelisk', -14, 34], ['statue', 24, 24], ['well', 38, 6], ['stones', -20, -44], ['stones', -8, -48], ['stones', 6, -50], ['sundial', -26, 24], ['stones', -40, -20]] },
  tinder: { stone: false, streets: [[-44, 8, 40, 8, 4], [20, -44, 20, 40, 4]], skins: ['log', 'barn'], count: 7,
    marks: [['sawmill', -22, 16, 2], ['bunkhouse', 10, -2, 0], ['hut', 32, 16, 3], ['longhouse', 32, -12, 3, 'log'], ['lookout', -40, -4, 1], ['shed', 10, -24, 1, 'barn']],
    fill: ['hut', 'longhouse', 'hut', 'cot', 'shed'], yard: ['logs', 'logs', 'barrels', 'crategroup', 'cart', 'bench', 'pile'],
    things: [['kiln', -30, -20], ['kiln', -36, -22], ['kiln', -33, -28], ['logs', -8, 28], ['logs', -14, 28], ['logs', -36, 26], ['logs', 28, 28], ['cart', -4, 13], ['steamshovel', 40, 34], ['horsetrough', 15, 12]] },
  fennel: { stone: false, streets: [[-52, 20, 40, 20, 5], [-26, -40, -26, 44, 5], [20, -4, 20, 44, 5]], skins: ['cottage', 'timbered'], count: 17,
    marks: [['bakery', -14, 11, 0, 'timbered'], ['weaver', 2, 29, 2, 'cottage'], ['barn', -38, 34, 1], ['smithy', 32, 30, 3, 'cottage'], ['inn', 6, 11, 0, 'timbered'], ['dairy', -40, -12, 1], ['toll', -16, -24, 3]],
    fill: ['cot', 'cotwing', 'cottage3', 'cot', 'longhouse', 'cotwing', 'cottage3'], yard: ['bench', 'planter', 'barrels', 'cart', 'haystack', 'topiary', 'logs', 'postbox'],
    things: [['well', 14, 16], ['horsetrough', -21, 15], ['stall', -20, 25], ['greenhouse', -52, 34], ['hive', -46, 6], ['hive', -43, 6], ['hive', -40, 6], ['sundial', 26, 10], ['signpost', 14, 24]] },
  quarrel: { stone: false, steep: 3.6, streets: [[-34, 26, 34, 26, 5]], skins: ['mill', 'tin', 'log'], count: 5,
    marks: [['winding', 18, 4, 3], ['worksoffice', -18, 16, 0], ['bunkhouse', -26, -8, 1], ['shed', 22, -20, 0, 'tin'], ['machines', 6, 36, 2]],
    fill: ['hut', 'shed', 'bunkhouse', 'hut'], yard: ['pile', 'cart', 'barrels', 'crategroup', 'cablereel', 'logs'],
    things: [['headframe', 0, -4], ['crane', -24, -26], ['silo', 34, 10], ['lorry', -4, 24, 1], ['cablereel', 10, 14], ['substation', -30, 32], ['tank', 28, 30], ['steamshovel', 8, -28]] },
  frostgable: { stone: true, steep: 3.4, streets: [[-56, -24, 54, -24, 5], [-26, -48, -26, 24, 5], [22, -50, 22, 4, 5]], skins: ['chalet', 'log'], count: 17,
    marks: [['hotel', 0, -34, 0, 'chalet'], ['lodge', -40, -10, 1], ['inn', 36, -33, 0, 'chalet'], ['chalet', -10, -10, 2], ['chalet', 8, -10, 2], ['chapel', 44, -6, 3], ['smithy', -38, 8, 1, 'stone'], ['lookout', 36, 32, 3], ['general', -42, -34, 0, 'log']],
    fill: ['chalet', 'hut', 'chalet', 'longhouse', 'chalet', 'cottage3'], yard: ['logs', 'bench', 'barrels', 'streetlamp', 'logs', 'crategroup', 'pile'],
    things: [['fountain', 16, -20], ['clock', -20, -20], ['signpost', 0, 8], ['stall', -12, -20], ['stall', -6, -20], ['watertower', -58, 0], ['logs', -52, -14], ['tent', 52, 12], ['tent', 56, 9]] },
  pennywheel: { stone: true, streets: [[-50, -8, 52, -8, 9], [0, -60, 0, -8, 7], [-22, -8, -22, 26, 5]], skins: ['lap', 'timbered'], count: 8,
    marks: [['theatre', -30, -24, 0], ['pavilion', 22, -20, 0], ['inn', 20, 4, 2, 'lap'], ['general', 42, -22, 0, 'lap'], ['bakery', -40, 4, 2, 'lap']],
    fill: ['cot', 'pavilion', 'porch', 'shed', 'cot'], yard: ['stall', 'bench', 'streetlamp', 'planter', 'barrels', 'tent', 'kiosk', 'adcolumn', 'topiary', 'crategroup', 'stall'],
    things: [['kiosk', -9, -14], ['kiosk', 9, -14], ['adcolumn', 9, -2], ['adcolumn', -9, -2], ['clock', 0, -3], ['topiary', -5, -14], ['topiary', 5, -14], ['statue', 0, -64]] },
  orchard: { stone: false, streets: [[-30, -18, 40, -18, 5], [-24, 16, 34, 16, 4]], skins: ['cottage', 'barn', 'timbered'], count: 6,
    marks: [['farmhouse', -14, -29, 0], ['cider', 16, -28, 0], ['barn', 26, -6, 2], ['cider', 2, 26, 2, 'stone'], ['stables', 24, 26, 2, 'barn'], ['granary', -20, 4, 1]],
    fill: ['cot', 'cotwing', 'shed', 'dairy', 'cot'], yard: ['barrels', 'haystack', 'crategroup', 'cart', 'bench', 'sacks', 'bale'],
    things: [['kiln', 42, 6], ['kiln', 48, 6], ['mill', -10, -52], ['well', 6, -12], ['horsetrough', -6, -14], ['hive', 38, -30], ['hive', 41, -30], ['hive', 44, -30], ['stall', 8, 11], ['trike', -4, 12]] },
  grounding: { stone: false, streets: [[-20, 30, 52, 30, 4], [24, -44, 24, 30, 4]], skins: ['shack', 'tin'], count: 9,
    marks: [['inn', 42, 14, 3, 'wharf'], ['stiltduo', 38, 40, 2], ['shed', 36, -14, 3, 'shack'], ['boathouse', 4, 40, 2]],
    fill: ['hut', 'longhouse', 'shed', 'stiltcot', 'hut', 'longhouse'], yard: ['barrels', 'crategroup', 'logs', 'cablereel', 'netrack', 'tent', 'cart', 'sacks'],
    things: [['tent', 16, -40], ['tent', 20, -43], ['tent', 12, -44], ['skiff', -30, 20], ['lorry', 30, 24, 1], ['tank', 50, 24], ['crategroup', 14, -16], ['crategroup', 13, -13]] },
  sunder: { stone: false, streets: [[-48, 24, 60, 24, 6], [-22, -58, -22, 54, 5], [28, -50, 28, 24, 5]], skins: ['adobe'], count: 17,
    marks: [['pueblo', 2, 10, 0], ['mission', -40, -16, 1], ['trading', 42, 8, 3], ['tower2', 40, -14, 3], ['casa', -8, -30, 1], ['pueblo', 6, -24, 1], ['baths', -40, 34, 2, 'adobe'], ['tower2', -10, 36, 2], ['trading', 10, 36, 2]],
    fill: ['casa', 'pueblo', 'tower2', 'casa', 'trading', 'casa'], yard: ['pots', 'barrels', 'bench', 'plantpot', 'stall', 'cart', 'crategroup', 'sacks'],
    things: [['fountain', -10, 18], ['obelisk', 22, 18], ['well', 22, -4], ['stall', -2, 18], ['stall', 6, 18], ['stall', 14, 18], ['horsetrough', 34, 18], ['kiln', 54, 36]] },
  vane: { stone: false, steep: 3.2, streets: [[-56, 0, 60, 0, 5], [-34, -44, -34, 44, 5], [34, -40, 34, 44, 5]], skins: ['cottage', 'timbered', 'lap'], count: 10,
    marks: [['bakery', -22, 9, 2, 'cottage'], ['granary', 22, -8, 0], ['barn', 20, 11, 2], ['farmhouse', -46, 14, 1], ['smithy', 45, 12, 3, 'stone'], ['granary', -46, -14, 1]],
    fill: ['cot', 'cotwing', 'cottage3', 'dairy', 'longhouse', 'shed'], yard: ['sacks', 'barrels', 'cart', 'haystack', 'bench', 'crategroup', 'logs'],
    things: [['well', 28, 5], ['horsetrough', -28, 5], ['sacks', 14, -3], ['signpost', 6, -5]] },
  tollgate: { stone: true, streets: [[-44, 20, 14, 20, 5], [16, -44, 44, -44, 4]], skins: ['timbered', 'town', 'cottage'], count: 10,
    marks: [['coach', -14, 32, 2], ['toll', -6, 10, 0], ['stables', 26, -34, 2, 'cottage'], ['smithy', -30, 10, 0], ['bank', -38, 32, 1, 'town']],
    fill: ['cottage3', 'cot', 'row', 'toll', 'rowhome', 'cotwing'], yard: ['barrels', 'bench', 'cart', 'streetlamp', 'planter', 'horsetrough', 'luggage'],
    things: [['horsetrough', -4, 24], ['horsetrough', -8, 24], ['signpost', 6, 15], ['coach', 3, 32], ['fountain', -22, 24], ['clock', 9, 25], ['stall', -18, 15]] },
  sawyer: { stone: false, streets: [[-40, -14, 40, -14, 5], [26, -50, 26, 42, 4]], skins: ['log', 'barn', 'shack'], count: 9,
    marks: [['sawmill', -22, -4, 2], ['bunkhouse', 12, -24, 0], ['sawmill', 38, 16, 3, 'log'], ['lodge', -30, -28, 0], ['general', 38, -26, 3, 'log'], ['bunkhouse', -4, 26, 1]],
    fill: ['hut', 'longhouse', 'hut', 'shed', 'cot'], yard: ['logs', 'logs', 'logs', 'barrels', 'crategroup', 'cart', 'pile', 'bench'],
    things: [['logs', -20, 12], ['logs', -26, 12], ['logs', -32, 12], ['logs', -20, 16], ['logs', -26, 16], ['crane', -8, 10], ['lorry', 20, -10, 1], ['watertower', 46, -2], ['steamshovel', -44, 14], ['horsetrough', 21, 8]] },
};
/** Every street on the island, for whoever paints the ground: from, to, width, and whether it is paved. */
type Paved = [number, number, number, number, number, boolean];
let streetList: Paved[] | null = null;
export const streets = (): Paved[] => (streetList ??= Object.entries(TOWNS).flatMap(([id, t]) => { const d = DISTRICTS.find((o) => o.id === id)!; return t.streets.map(([a, b, c, e, w]) => [d.x + a, d.z + b, d.x + c, d.z + e, w, t.stone] as Paved); }));

/** Small scenes for the open ground between buildings, each thing at its offset and turn from the middle. */
type Scene = Array<[PropName, number, number, number?]>;
const MARKET: Scene = [['stall', -2.6, -2.2, 0], ['stall', 1.6, -2.2, 0], ['stall', -0.6, 2.4, 2], ['crategroup', 4.2, 0.4], ['barrels', -4.2, 0.8], ['sacks', 3.4, 2.6]], GARDEN: Scene = [['planter', -2.8, -2.8], ['planter', 2.8, -2.8], ['planter', -2.8, 2.8], ['planter', 2.8, 2.8], ['bench', 0, -2.7, 0], ['bench', 0, 2.7, 2], ['topiary', 0, 0]],
  SQUARE: Scene = [['fountain', 0, 0], ['bench', 0, -4.2, 0], ['bench', 0, 4.2, 2], ['streetlamp', -4, -4], ['streetlamp', 4, 4], ['planter', 4.1, -3.8], ['planter', -4.1, 3.8]], CARGO: Scene = [['crategroup', -2, -1.4], ['crategroup', 0.6, -1.8, 1], ['barrels', 2.7, -0.8], ['sacks', -1.6, 1.4], ['cart', 1.6, 1.9, 1]], CORNER: Scene = [['streetlamp', 0, 0], ['bench', 1.6, 0.2, 0], ['postbox', -1.2, 0.2], ['planter', 3.6, 0.3]],
  WHARF: Scene = [['pots', -2.4, -1.2], ['fishcrates', 0.2, -1.4], ['netrack', -0.6, 1.6], ['cablereel', 2.9, 0.3], ['barrels', 2.6, 2.4]], WORKS: Scene = [['pile', -2.6, 0], ['pile', 1.4, -1.6], ['cablereel', 2.2, 1.6], ['crategroup', -0.4, 2.3], ['barrels', 4.2, -0.4]], FARM: Scene = [['haystack', -2, 0], ['bale', 1, -1.4], ['cart', 2, 1.4, 1], ['trough', -1, 2.3]], TIMBER: Scene = [['logs', -2.4, 0, 1], ['logs', 0.6, 0, 1], ['grindstone', 2.9, 1.2], ['crategroup', 2.8, -1.3]],
  CAMP: Scene = [['tent', -2.6, 0, 1], ['tent', 1.4, -2.2], ['logs', 0.8, 1.8], ['crategroup', 3.4, 0.6], ['bench', -0.4, 0.2]], KITCHEN: Scene = [['tableset', 0, 0], ['tableset', 2.8, 0.6, 1], ['planter', -2.2, -0.6], ['barrels', 4.8, -0.6]], WASH: Scene = [['horsetrough', 0, 0], ['cart', 2.8, 0.4, 1], ['barrels', -2.4, 0.2], ['bale', 0.4, 2]];
const SCENES: Record<string, Scene[]> = {
  ropewalk: [WHARF, CARGO, MARKET, GARDEN, CORNER, WHARF, KITCHEN], marrow: [FARM, WASH, CARGO, FARM], cinder: [WORKS, CARGO, CORNER, WORKS, KITCHEN], lantern: [GARDEN, CORNER, KITCHEN, MARKET, CARGO], saltbox: [GARDEN, CORNER, KITCHEN, WHARF, MARKET], osprey: [CAMP, TIMBER, CAMP, WASH], oldchoir: [GARDEN, CARGO, CAMP], tinder: [TIMBER, CAMP, WASH], fennel: [GARDEN, FARM, WASH, KITCHEN], quarrel: [WORKS, CARGO],
  frostgable: [TIMBER, KITCHEN, CARGO, CORNER], pennywheel: [MARKET, GARDEN, KITCHEN, SQUARE, MARKET, CORNER], orchard: [FARM, KITCHEN, CARGO, WASH], grounding: [CAMP, CARGO, WHARF], sunder: [MARKET, CARGO, KITCHEN, SQUARE, WASH], vane: [FARM, WASH, GARDEN], tollgate: [WASH, CARGO, MARKET, GARDEN], sawyer: [TIMBER, CAMP, TIMBER],
};

/** Room for a building here: nothing there already, off the road, dry and near enough level. */
function fits(b: Builder, x: number, z: number, w: number, d: number, gap: number, steep: number): boolean {
  if (!b.free(x, z, w, d, gap) || riverDist(x, z) < 20) return false;
  let lo = 1e9, hi = -1e9;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = x + (i * w) / 2, c = z + (j * d) / 2, y = ground(a, c); if (roadDist(a, c) < 5.2) return false; lo = Math.min(lo, y); hi = Math.max(hi, y); }
  return lo > 2.5 && hi - lo < steep;
}
const pick = (b: Builder, plan: PlanName, skins: SkinName[]): SkinName => { const own = PLANS[plan].skin as readonly SkinName[], both = own.filter((s) => skins.includes(s)), l = both.length ? both : own; return l[Math.floor(b.r() * l.length)]!; };

export function layTown(b: Builder, d: District): void {
  const t = TOWNS[d.id]; if (!t) return;
  const steep = t.steep ?? 2.6; let n = 0;
  for (const [x0, z0, x1, z1, w] of t.streets) b.use(d.x + (x0 + x1) / 2, d.z + (z0 + z1) / 2, Math.abs(x1 - x0) + (x0 === x1 ? w : 0), Math.abs(z1 - z0) + (z0 === z1 ? w : 0));
  const build = (plan: PlanName, x: number, z: number, turn: number, lot: Lot) => { b.house(plan, x, z, turn, d.style, lot); n++; };
  for (const [plan, ox, oz, turn, skin] of t.marks) {
    const [w, e] = lotSize(plan, turn); let done = false;
    for (const q of [0, 2, 4, 7, 10, 14, 19, 25]) { for (let k = 0; k < (q ? 12 : 1) && !done; k++) { const x = d.x + ox + Math.cos(k * 0.524) * q, z = d.z + oz + Math.sin(k * 0.524) * q; if (fits(b, x, z, w, e, 0.9, steep + 0.6)) { build(plan, x, z, turn, { skin: skin ?? pick(b, plan, t.skins) }); done = true; } } if (done) break; }
  }
  const things = (name: PropName, ox: number, oz: number, q = 0) => { const x = d.x + ox, z = d.z + oz, i = b.size(name), w = (q % 2 ? i[1] : i[0]) * 2, e = (q % 2 ? i[0] : i[1]) * 2; for (const r of [0, 2, 4, 7]) for (let k = 0; k < (r ? 8 : 1); k++) { const a = x + Math.cos(k * 0.785) * r, c = z + Math.sin(k * 0.785) * r; if (ground(a, c) < 1.6 || roadDist(a, c) < 3.4 + Math.max(w, e) / 2 || !b.free(a, c, w, e, r ? 0.4 : -0.6)) continue; b.prop(name, a, c, q); b.use(a, c, w + 0.6, e + 0.6); return; } };
  for (const [name, ox, oz, q] of t.things) things(name, ox, oz, q);
  // Terraces and houses along the streets, then along the road through town, then wherever there is room.
  let next = Math.floor(b.r() * t.fill.length);
  const goal = n + t.count, tryAt = (x: number, z: number, turn: number, plan: PlanName): boolean => { const [w, e] = lotSize(plan, turn); if (!fits(b, x, z, w, e, 0.9, steep)) return false; build(plan, x, z, turn, { skin: pick(b, plan, t.skins) }); next++; return true; };
  for (const [x0, z0, x1, z1, w] of t.streets) for (const side of [-1, 1]) {
    const alongX = z0 === z1, len = alongX ? x1 - x0 : z1 - z0, turn = alongX ? (side > 0 ? 2 : 0) : side > 0 ? 3 : 1;
    for (let c = 1; c < len - 5 && n < goal; ) {
      const plan = t.fill[next % t.fill.length]!, [pw, pd] = lotSize(plan, 0), back = w / 2 + 1.3 + pd / 2, m = c + pw / 2;
      if (plan === 'row' || plan === 'rowhome') {
        // A terrace: party walls touching, each house its own colour.
        let k = 2 + Math.floor(b.r() * 3); for (; k > 1; k--) { const l = k * 8.27, mm = c + l / 2, x = d.x + (alongX ? x0 + mm : x0 + side * back), z = d.z + (alongX ? z0 + side * back : z0 + mm); if (mm + l / 2 < len && fits(b, x, z, alongX ? l : pd, alongX ? pd : l, 0.9, steep)) break; }
        if (k > 1) { const skin = pick(b, plan, t.skins); for (let q = 0; q < k; q++) { const mm = c + (q + 0.5) * 8.27; build(q % 2 ? 'row' : plan, d.x + (alongX ? x0 + mm : x0 + side * back), d.z + (alongX ? z0 + side * back : z0 + mm), turn, { skin, v: q % 4 }); } next++; c += k * 8.27 + 2; continue; }
      }
      if (tryAt(d.x + (alongX ? x0 + m : x0 + side * back), d.z + (alongX ? z0 + side * back : z0 + m), turn, plan)) c += pw + 1.6 + b.r() * 3; else c += 2;
    }
  }
  const pts = ROADS.flat().filter((p) => Math.hypot(p[0]! - d.x, p[1]! - d.z) < d.r - 6);
  for (const p of pts) for (const s of [-1, 1]) for (const alongX of [true, false]) { if (n >= goal || b.r() < 0.35) continue; const plan = t.fill[next % t.fill.length]!, pd = lotSize(plan, 0)[1], o = s * (7 + pd / 2 + b.r() * 4); tryAt(p[0]! + (alongX ? 0 : o), p[1]! + (alongX ? o : 0), alongX ? (s > 0 ? 2 : 0) : s > 0 ? 3 : 1, plan); }
  for (let k = 0; k < 260 && n < goal; k++) { const a = b.r() * 6.283, q = Math.sqrt(b.r()) * (d.r - 10); tryAt(d.x + Math.cos(a) * q, d.z + Math.sin(a) * q, Math.floor(b.r() * 4), t.fill[next % t.fill.length]!); }
  // Lamps down the streets, and whatever people leave about in front of their houses.
  for (const [x0, z0, x1, z1, w] of t.streets) {
    const alongX = z0 === z1, len = alongX ? x1 - x0 : z1 - z0;
    for (let c = 5, k = 0; c < len - 3; c += 13 + b.r() * 4, k++) for (const [off, what] of [[k % 2 ? 1 : -1, t.stone || k % 2 ? 'streetlamp' : 'barrels'], [k % 2 ? -1 : 1, t.yard[Math.floor(b.r() * t.yard.length)]!]] as Array<[number, PropName]>) {
      const o = off * (w / 2 - 0.35), cc = c + (off > 0 ? 0 : 4), x = d.x + (alongX ? x0 + cc : x0 + o), z = d.z + (alongX ? z0 + o : z0 + cc);
      if (roadDist(x, z) < 4.2 || ground(x, z) < 2 || b.homes.some((h) => (Math.abs(h.x - x) < h.w / 2 + 0.5 && Math.abs(h.z - z) < h.d / 2 + 0.5) || h.gates.some(([gx, gz]) => Math.hypot(gx - x, gz - z) < 2.6)) || !b.known(what) || Math.max(...b.size(what)) > 1.7) continue;
      b.prop(what, x, z, alongX ? 0 : 1);
    }
    // Flags strung across, here and there.
    if (t.stone) for (let c = 12; c < len - 8; c += 22 + b.r() * 14) { const a = alongX ? [x0 + c, z0 - w / 2 - 1, x0 + c + 3, z0 + w / 2 + 1] : [x0 - w / 2 - 1, z0 + c, x0 + w / 2 + 1, z0 + c + 3], y = ground(d.x + a[0]!, d.z + a[1]!) + 5.4; b.bunting.push([d.x + a[0]!, y, d.z + a[1]!, d.x + a[2]!, y + 0.4, d.z + a[3]!]); }
  }
}

/** Fills the open ground of a town with small scenes, more of them where it is paved. */
export function dress(b: Builder, d: District): void {
  const list = SCENES[d.id], t = TOWNS[d.id]; if (!list || !t) return;
  let left = t.stone ? 26 : 13, k = 0;
  for (let n = 0; n < 420 && left > 0; n++) {
    const a = b.r() * 6.283, q = Math.sqrt(b.r()) * (d.r - 8), x = d.x + Math.cos(a) * q, z = d.z + Math.sin(a) * q, scene = list[k % list.length]!, turn = Math.floor(b.r() * 4);
    let w = 0, e = 0; const put = scene.map(([name, u, v, o = 0]) => { const s = b.size(name), [c, f] = turn === 0 ? [u, v] : turn === 1 ? [v, -u] : turn === 2 ? [-u, -v] : [-v, u], y = (o + turn) % 4, hw = y % 2 ? s[1] : s[0], hd = y % 2 ? s[0] : s[1]; w = Math.max(w, Math.abs(c) + hw); e = Math.max(e, Math.abs(f) + hd); return [name, x + c, z + f, y] as const; });
    if (!b.free(x, z, w * 2, e * 2, 0.7) || roadDist(x, z) < 4 + Math.max(w, e) || riverDist(x, z) < 20 || b.homes.some((h) => h.gates.some(([gx, gz]) => Math.abs(gx - x) < w + 1.9 && Math.abs(gz - z) < e + 1.9))) continue;
    const ys = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([i, j]) => ground(x + i! * w, z + j! * e)); if (Math.min(...ys) < 1.8 || Math.max(...ys) - Math.min(...ys) > 0.9) continue;
    for (const [name, px, pz, y] of put) b.prop(name, px, pz, y);
    b.use(x, z, w * 2 + 0.8, e * 2 + 0.8); left--; k++;
  }
}

/** Highrow: a tight grid of streets, a square with a clock tower in the middle, and something different on every plot. */
export function layCity(b: Builder, d: District): void {
  const at = (i: number, j: number): [number, number] => [d.x + i * 24, d.z + j * 24], done = new Set<string>();
  const plots: Array<[number, number, PlanName, number, SkinName?, number?]> = [[0, 0, 'clocktower', 0, 'grand', 2], [1, 0, 'bank', 3], [-1, 0, 'hotel', 1, 'grand'], [0, -1, 'theatre', 0], [0, 1, 'market', 2, 'mill'], [1, 1, 'store3', 2], [-1, 1, 'paper', 1], [1, -1, 'offices', 0, 'grand', 3], [-1, -1, 'library', 0], [2, 0, 'stepped', 3, 'grand'], [-2, 0, 'offices', 1, 'grand', 2], [0, 2, 'baths', 2, 'grand'], [0, -2, 'stepped', 0, 'town'], [2, 1, 'firehouse', 3], [-2, 1, 'flatroof', 1, 'town', 3], [-2, -1, 'flats', 1, 'town', 3], [2, -1, 'flatroof', 3, 'town', 3], [1, 2, 'flats', 2, 'town', 2], [-1, -2, 'flatroof', 0, 'town', 3], [1, -2, 'flats', 0, 'town', 3], [-1, 2, 'tenement', 2, 'town', 3], [2, 2, 'inn', 2], [-2, -2, 'tenement', 0, 'town', 2], [2, -2, 'tenement', 0, 'town', 3], [-3, 0, 'chapel', 1], [3, 0, 'tenement', 3, 'town', 2]];
  for (const [i, j, plan, turn, skin, v] of plots) { const [x, z] = at(i, j); done.add(`${i},${j}`); b.house(plan, x, z, turn, 'towers', { ...(skin ? { skin } : {}), ...(v === undefined ? {} : { v }) }); }
  // A little park behind the corner.
  const [px, pz] = at(-2, 2); done.add('-2,2'); b.use(px, pz, 17, 17); b.prop('fountain', px, pz); b.prop('statue', px + 6, pz - 5.5); b.prop('kiosk', px - 6, pz + 5.5);
  for (const [a, c] of [[-6.5, -6.5], [6.5, 6.5], [-3.5, -7], [3.5, 7], [7, 2.5], [-7, -2.5]] as const) b.prop('topiary', px + a, pz + c);
  for (const [a, c, q] of [[0, 4.6, 2], [0, -4.6, 0], [4.8, 0, 3], [-4.8, 0, 1]] as const) b.prop('bench', px + a, pz + c, q);
  for (const [a, c] of [[-7.4, 7.2], [7.2, -7.4]] as const) { const y = ground(px + a, pz + c); b.add('tree', px + a - 0.26, y - 0.5, pz + c - 0.26, px + a + 0.26, y + 7, pz + c + 0.26, 0, 150, a < 0 ? 0 : 4); }
  const rest: PlanName[] = ['row', 'tenement', 'rowhome', 'general', 'flats', 'row', 'bakery', 'warehouse', 'rowhome', 'school']; let k = 0;
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    if (Math.hypot(i, j) > 3.7 || done.has(`${i},${j}`)) continue;
    const [x, z] = at(i, j), plan = rest[k++ % rest.length]!, turn = Math.abs(i) >= Math.abs(j) ? (i > 0 ? 3 : 1) : j > 0 ? 2 : 0;
    if (plan === 'row' || plan === 'rowhome') for (const s of [-1, 1]) b.house(s > 0 ? 'row' : 'rowhome', x + (turn % 2 ? 0 : s * 4.14), z + (turn % 2 ? s * 4.14 : 0), turn, 'towers', { skin: 'town', v: s > 0 ? k % 4 : (k + 2) % 4 });
    else b.house(plan, x, z, turn, 'towers', plan === 'flats' ? { skin: 'town', v: 1 } : plan === 'warehouse' ? { skin: 'mill' } : plan === 'general' || plan === 'bakery' ? {} : { v: 0 });
  }
  const street = (n: PropName, x: number, z: number, q: number) => { const s = b.size(n), w = q % 2 ? s[1] : s[0], e = q % 2 ? s[0] : s[1]; if (b.free(x, z, w * 2, e * 2, 0.25)) { b.prop(n, x, z, q); b.use(x, z, w * 2, e * 2); } };
  // The tramway: rails and wires down two of the streets, and two cars out on them.
  for (const [line, alongX] of [[12, false], [-12, true]] as const) {
    let last: [number, number, number, number] | null = null;
    for (let c = -84; c <= 84; c += 4) { const x = d.x + (alongX ? c : line), z = d.z + (alongX ? line : c); if (Math.hypot(x - d.x, z - d.z) < 92) b.trim('tramrail', x, ground(x, z) + 0.02, z, alongX ? Math.PI / 2 : 0, -1); }
    for (let c = -76; c <= 76; c += 19) { const x = d.x + (alongX ? c : line + 3.55), z = d.z + (alongX ? line + 3.55 : c); if (Math.hypot(x - d.x, z - d.z) > 90 || !b.free(x, z, 0.4, 0.4, 0.1)) continue; const id = b.prop('trampole', x, z, alongX ? 2 : 3), y = ground(x, z) + 4.78; const wx = alongX ? x : x - 3.55, wz = alongX ? z - 3.55 : z; if (last) b.wires.push([last[3], id, last[0], last[1], last[2], wx, y, wz]); last = [wx, y, wz, id]; }
  }
  b.prop('tram', d.x + 12, d.z + 30, 0); b.use(d.x + 12, d.z + 30, 3, 9); b.prop('tram', d.x - 34, d.z - 12, 1); b.use(d.x - 34, d.z - 12, 9, 3); b.prop('lorry', d.x - 15, d.z + 22, 0); b.use(d.x - 15, d.z + 22, 3, 6); b.prop('lorry', d.x + 38, d.z - 38, 0); b.use(d.x + 38, d.z - 38, 3, 6);
  for (const [ox, oz, q] of [[-7.5, 9.6, 2], [7.5, 9.6, 2], [-8.2, -8.6, 0], [8.2, -8.6, 0]] as const) street('stall', d.x + ox, d.z + oz, q);
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    if (Math.hypot(i, j) > 3.4) continue;
    const [x, z] = at(i, j);
    for (const [ox, oz] of [[8.9, 8.9], [15.1, -8.9]] as const) if (b.r() < 0.85) street('streetlamp', x + ox, z + oz, b.r() < 0.5 ? 1 : 0);
    if (b.r() < 0.5) { const tx = x - 8.9, tz = z + 8.9, ty = ground(tx, tz), h = 5.6 + b.r() * 1.8; if (b.free(tx, tz, 0.6, 0.6, 0.2)) b.add('tree', tx - 0.26, ty - 0.5, tz - 0.26, tx + 0.26, ty + h, tz + 0.26, 0, 150, b.r() < 0.5 ? 4 : 0); }
    if (Math.hypot(i + 1, j) <= 3.7 && (i || j) && (i + 1 || j) && b.r() < 0.7) { const y = ground(x + 12, z) + 6.2 + b.r() * 1.5; b.bunting.push([x + 8.2, y, z + 3, x + 15.8, y + 0.6, z + 3]); }
    for (let n = 0; n < 3; n++) { const what = (['bench', 'postbox', 'planter', 'bollard', 'barrels', 'crategroup', 'adcolumn', 'kiosk', 'trike', 'topiary', 'horsetrough', 'clock', 'stall', 'planter', 'bench'] as const)[Math.floor(b.r() * 15)]!, along = b.r() < 0.5, o = (b.r() - 0.5) * 13; street(what, x + (along ? o : 8.95), z + (along ? 8.95 : o), along ? 0 : 1); }
  }
}

/** The bigger pieces that you can stand on, walk under or walk through. */
export function bandstand(b: Builder, x: number, z: number): void { const y = ground(x, z), on = b.add('awning', x - 2.8, y - 0.4, z - 2.8, x + 2.8, y + 0.92, z + 2.8, 1, 700, 0); b.trim('bandstand', x, y, z, 0, on); for (let k = 0; k < 3; k++) b.add('awning', x - 1, y - 0.3, z + 2.8 + k * 0.32, x + 1, y + 0.72 - k * 0.24, z + 3.25 + k * 0.32, 1, 300, 0); b.add('awning', x - 3, y + 3.45, z - 3, x + 3, y + 3.75, z + 3, 2, 300, 0); for (const [a, c] of [[-2.8, -1.1], [2.8, -1.1], [-1.1, -2.8], [1.1, -2.8]] as const) b.add('awning', x + a - 0.1, y, z + c - 0.1, x + a + 0.1, y + 3.4, z + c + 0.1, 2, 200, 0); b.use(x, z, 8, 9); b.spots.push({ x, y: y + 0.92, z, chest: true }); }
export function gatearch(b: Builder, x: number, z: number, alongX: boolean): void { const y = ground(x, z), box = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number) => (alongX ? b.add('awning', x + u0, y + y0, z + v0, x + u1, y + y1, z + v1, 1, 900, 0) : b.add('awning', x + v0, y + y0, z - u1, x + v1, y + y1, z - u0, 1, 900, 0)); const on = box(-4.85, -0.5, -1.1, -3, 7.3, 1.1); box(3, -0.5, -1.1, 4.85, 7.3, 1.1); box(-3, 5.3, -0.9, 3, 6.45, 0.9); b.trim('gatearch', x, y - 0.05, z, alongX ? 0 : Math.PI / 2, on); b.use(x, z, alongX ? 11 : 4, alongX ? 4 : 11); }
export function pergola(b: Builder, x: number, z: number): void { const y = ground(x, z), on = b.add('awning', x - 2.2, y + 2.6, z - 1.4, x + 2.2, y + 2.85, z + 1.4, 0, 160, 0); for (const u of [-1.8, 0, 1.8]) for (const v of [-1.1, 1.1]) b.add('awning', x + u - 0.1, y - 0.2, z + v - 0.1, x + u + 0.1, y + 2.6, z + v + 0.1, 0, 90, 0); b.trim('pergola', x, y, z, 0, on); b.use(x, z, 5, 4); }
export function gantry(b: Builder, x: number, z: number, alongX: boolean): void { const y = ground(x, z), on = alongX ? b.add('awning', x - 2.9, y + 5.1, z - 1, x + 2.9, y + 5.5, z + 1, 2, 500, 0) : b.add('awning', x - 1, y + 5.1, z - 2.9, x + 1, y + 5.5, z + 2.9, 2, 500, 0); for (const u of [-2.7, 2.7]) for (const v of [-0.9, 0.9]) { const [a, c] = alongX ? [u, v] : [v, u]; b.add('awning', x + a - 0.12, y - 0.3, z + c - 0.12, x + a + 0.12, y + 5.1, z + c + 0.12, 2, 300, 0); } b.trim('gantry', x, y, z, alongX ? 0 : Math.PI / 2, on); b.use(x, z, alongX ? 6.4 : 2.6, alongX ? 2.6 : 6.4); }
