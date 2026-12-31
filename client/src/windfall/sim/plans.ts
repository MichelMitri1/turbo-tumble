/** Every building on the island, drawn as floor plans. Three-free. */

export type Kind = 'hall' | 'parlour' | 'kitchen' | 'dining' | 'bed' | 'guest' | 'bunk' | 'bath' | 'shop' | 'store' | 'work' | 'office' | 'library' | 'pub' | 'forge' | 'machine' | 'nave' | 'lab' | 'stable' | 'loft' | 'seats' | 'class' | 'veranda' | 'terrace' | 'void'
  | 'bakery' | 'weave' | 'print' | 'still' | 'fish' | 'barrack' | 'mess' | 'bank' | 'vault' | 'lobby' | 'stage' | 'net' | 'museum' | 'power' | 'cloister' | 'laundry';
export const LETTER: Record<string, Kind> = { h: 'hall', p: 'parlour', k: 'kitchen', d: 'dining', b: 'bed', q: 'bed', c: 'bunk', t: 'bath', s: 'shop', r: 'store', w: 'work', o: 'office', l: 'library', u: 'pub', g: 'guest', i: 'guest', f: 'forge', m: 'machine', n: 'nave', x: 'lab', e: 'stable', a: 'loft', j: 'seats', y: 'class', v: 'veranda', z: 'terrace', '*': 'void' };

export type Roof = 'gable' | 'hip' | 'flat' | 'mansard' | 'gambrel' | 'saw';
export type Family = 'cosy' | 'smart' | 'plain' | 'rough' | 'mill' | 'adobe' | 'stone';
/** How a building is dressed: its walls, what hangs in each bay, its roof, and the taste of whoever lives there. */
export interface Skin {
  mat: 0 | 1 | 2; wall: number; tints: number[];
  /** The ground floor, when it is built of something else: surface and colours. */
  low?: [number, number[]];
  win: string; door: string; side: string;
  /** Panels for blank bays, window bays and door bays. */
  blank?: string[]; lit?: string; way?: string;
  post?: string; band?: string; crown?: string; rib?: string;
  roof: Roof; pitch: number; tile: number; tiles: number[]; ridge: string; eave: string; stack: string | null;
  glaze: number; accents: number[]; trims: number[]; rail: string; family: Family;
}
export const SKINS = {
  cottage: { mat: 1, wall: 14, tints: [0xdccfb6, 0xcbbfa8, 0xdcc4a0], win: 'win_cot', door: 'door_cot', side: 'door_cot', post: 'corner_rubble', roof: 'gable', pitch: 0.95, tile: 21, tiles: [0xcfa85e, 0xbd9a54, 0xc99f62], ridge: 'ridge_t', eave: 'eave_t', stack: 'chim_stone', glaze: 0.8, accents: [0x5f8088, 0x8a4a3a, 0x5a7a4a, 0xb8842f], trims: [0x6b4a34], rail: 'rail_wood', family: 'cosy' },
  timbered: { mat: 0, wall: 3, tints: [0xf2e6ce, 0xeacb98, 0xe0a486, 0xd6dcc6, 0xe8d8b8], low: [14, [0xc8bda6, 0xd2c2a4]], win: 'win_frame', door: 'door_cot', side: 'door_cot', blank: ['beams_x', 'beams_v', 'beams_k', 'beams_v'], lit: 'beams_w', roof: 'gable', pitch: 1.0, tile: 4, tiles: [0xb4482f, 0x8f3d2c, 0xa65f3c], ridge: 'ridge', eave: 'eave', stack: 'chim_tall', glaze: 0.72, accents: [0x2f6a66, 0x9a3b2c, 0x4a6a3a, 0x3f5a7a], trims: [0x4a3426], rail: 'rail_wood', family: 'cosy' },
  lap: { mat: 0, wall: 16, tints: [0xf2ecdc, 0x9fbab6, 0xe0b48c, 0xcf7f6c, 0xaebc94, 0x92a8bc, 0xe8cf86], win: 'win_lap', door: 'door_lap', side: 'door_lap', post: 'corner_lap', roof: 'gable', pitch: 0.85, tile: 15, tiles: [0x66767f, 0x7f4c42, 0x54706a], ridge: 'ridge', eave: 'eave', stack: 'chim_tall', glaze: 0.8, accents: [0x9a3b2c, 0x2f5f6a, 0xd8a03a, 0x3f5a3a], trims: [0xf4efe4], rail: 'rail_wood', family: 'cosy' },
  town: { mat: 1, wall: 1, tints: [0xc4694c, 0xad5a40, 0xd38f60, 0x935c50, 0xcd9e70], low: [28, [0xbcae96, 0xa99d88]], win: 'win_sash', door: 'door_town', side: 'door_lap', post: 'quoin', band: 'string', crown: 'dentil', roof: 'mansard', pitch: 1.5, tile: 15, tiles: [0x5f6f78, 0x4f5f5e, 0x6f5a58], ridge: 'ridge', eave: 'eave', stack: 'chim_tall', glaze: 0.9, accents: [0x2c5a52, 0x8a2f2a, 0x2f4a6a, 0x3b332c], trims: [0xefe8da], rail: 'rail_iron', family: 'smart' },
  grand: { mat: 1, wall: 28, tints: [0xdcd0b6, 0xcfc4ae, 0xe4d2aa], win: 'win_grand', door: 'door_grand', side: 'door_town', post: 'quoin', band: 'string', crown: 'corbel', roof: 'mansard', pitch: 1.5, tile: 15, tiles: [0x5a6e74, 0x5f7f74], ridge: 'ridge', eave: 'eave', stack: 'chim_tall', glaze: 0.95, accents: [0x7a2f2a, 0x2c5a52, 0xb8893a], trims: [0xefe8da], rail: 'balus', family: 'smart' },
  wharf: { mat: 0, wall: 16, tints: [0x5f8088, 0xbc5640, 0xdcc89c, 0x55676c, 0xd2965a], low: [1, [0x9f5e48, 0xb0705a]], win: 'win_frame', door: 'door_lap', side: 'door_lap', post: 'corner_lap', roof: 'gable', pitch: 0.95, tile: 4, tiles: [0x9f4a34, 0x5f6f78, 0x7a4a3c], ridge: 'ridge', eave: 'eave', stack: 'chim_tall', glaze: 0.7, accents: [0xe8dcc0, 0x2f5f6a, 0xd8a03a], trims: [0xf0e6d0], rail: 'rail_wood', family: 'plain' },
  mill: { mat: 1, wall: 1, tints: [0xad634c, 0x945a48, 0xbc7e5a], win: 'win_mill', door: 'door_mill', side: 'door_mill', band: 'string', crown: 'dentil', rib: 'pier', roof: 'saw', pitch: 0.7, tile: 22, tiles: [0x9fb0ae, 0x8a7a6a], ridge: 'ridge', eave: 'eave', stack: null, glaze: 0.9, accents: [0x2c5a52, 0x4a5a6a, 0x7a3a2a], trims: [0x9a5a44], rail: 'rail_iron', family: 'mill' },
  tin: { mat: 2, wall: 22, tints: [0xaeb9b8, 0xa07e64, 0x84a099, 0xbca47c], win: 'win_mill', door: 'door_mill', side: 'door_shack', roof: 'gable', pitch: 0.5, tile: 22, tiles: [0x9a8a7a, 0x8f9f9c, 0xa8664a], ridge: 'ridge', eave: 'eave', stack: 'stovepipe', glaze: 0.6, accents: [0x4a6a64, 0xb8602f, 0x8f8a4a], trims: [0x7f8a8a], rail: 'rail_iron', family: 'mill' },
  adobe: { mat: 1, wall: 3, tints: [0xe0a878, 0xebc49e, 0xd29266, 0xf2dcbc], win: 'win_adobe', door: 'door_adobe', side: 'door_adobe', crown: 'viga', roof: 'flat', pitch: 0, tile: 3, tiles: [0xd8a880], ridge: 'ridge', eave: 'eave', stack: null, glaze: 0.5, accents: [0x2f7f86, 0xb8452f, 0x4a6a9a, 0xd8963a], trims: [0xe8c8a0], rail: 'rail_wood', family: 'adobe' },
  log: { mat: 0, wall: 0, tints: [0x9a7048, 0x8a6a48, 0xa87f50], win: 'win_cot', door: 'door_cot', side: 'door_cot', blank: ['logs_full'], lit: 'logs_win', way: 'logs_door', post: 'corner_log', roof: 'gable', pitch: 0.8, tile: 16, tiles: [0x8f7258, 0x77705f, 0x7f5f46], ridge: 'ridge', eave: 'eave', stack: 'chim_stone', glaze: 0.65, accents: [0x9a3b2c, 0x4a6a3a, 0xb8842f], trims: [0x6b4a34], rail: 'rail_wood', family: 'rough' },
  shack: { mat: 0, wall: 16, tints: [0xa3937a, 0x86a49c, 0xb89068, 0x96868f, 0xc4b48e], win: 'win_shack', door: 'door_shack', side: 'door_shack', roof: 'gable', pitch: 0.55, tile: 22, tiles: [0xa8744f, 0x94a09a, 0x8a7a68], ridge: 'ridge', eave: 'eave', stack: 'stovepipe', glaze: 0.65, accents: [0x3f7f86, 0xb8523a, 0xd8a24c], trims: [0x8a6a4c], rail: 'rail_wood', family: 'rough' },
  stone: { mat: 1, wall: 14, tints: [0xc9bda4, 0xb8ab94], win: 'win_slot', door: 'arch_stone', side: 'door_cot', post: 'corner_rubble', roof: 'gable', pitch: 1.25, tile: 15, tiles: [0x5f6f78, 0x6a6a72], ridge: 'ridge', eave: 'eave', stack: null, glaze: 0.6, accents: [0x7a2f2a], trims: [0x6b4a34], rail: 'balus', family: 'stone' },
  barn: { mat: 0, wall: 16, tints: [0xb0482f, 0xa15e3c, 0xd0ba8e, 0x7f8f86], win: 'win_shack', door: 'door_barn', side: 'door_shack', post: 'corner_lap', roof: 'gambrel', pitch: 0.6, tile: 15, tiles: [0x6a6a66, 0x7a5a48, 0x5f706e], ridge: 'ridge', eave: 'eave', stack: null, glaze: 0.35, accents: [0xb0482f, 0xe8dcc0], trims: [0xf4efe4], rail: 'rail_wood', family: 'rough' },
  chalet: { mat: 0, wall: 0, tints: [0xb8804c, 0xa87048, 0xc4935c], low: [14, [0xd6cfc2, 0xc4bcae]], win: 'win_frame', door: 'door_cot', side: 'door_cot', post: 'corner_log', roof: 'gable', pitch: 0.75, tile: 12, tiles: [0xe9eef4], ridge: 'ridge', eave: 'eave', stack: 'chim_stone', glaze: 0.8, accents: [0x9a3b2c, 0x2f6a4a, 0x2f5f8a], trims: [0x7a4f32], rail: 'rail_wood', family: 'cosy' },
} satisfies Record<string, Skin>;
export type SkinName = keyof typeof SKINS;

export interface Plan {
  /** Floors from the ground up; rows are joined by '/', the last row is the front. A letter is a room, a capital has an outside door, two capitals side by side a barn door; < > ^ _ is a flight of stairs, three cells long. */
  f: string[];
  /** This floor is repeated between so many and so many times. */
  tall?: [number, number, number];
  skin: SkinName[];
  /** What a letter stands for here, when it is not the usual thing. */
  as?: Record<string, Kind>;
  /** What the shop sells. */
  stock?: Array<'bread' | 'jars' | 'cloth' | 'tins' | 'boots'>;
  roof?: Roof; pitch?: number;
  /** Open to the rafters. */
  open?: boolean;
  sign?: string;
  /** Things fixed to the outside: model, u, height above the ground floor, v, quarter turns, size, colour. */
  on?: Array<[string, number, number, number, number, number?, number?]>;
  /** Things standing outside: model, u, v, quarter turns. */
  by?: Array<[string, number, number, number]>;
  /** Ground it needs round it at the front. */
  yard?: number;
}
export const PLANS = {
  // ---- homes
  cot: { f: ['kKkrr/kkkh^/ppph^/ppph^/pppHh', 'bbbhh/bbbhh/ccchh/ccchh/ccctt'], skin: ['cottage', 'timbered', 'lap'] },
  cotwing: { f: ['kkk..../kkKt.../dddhbbb/ppphbbb/pppHccc'], skin: ['cottage', 'timbered', 'log'] },
  cottage3: { f: ['.kkkk../.kkKk../ddh<<<h/ddhhhhh/pppHooo/ppp.ooo', '......./......./bbhhhhh/bbhhhqq/bbbhqqq/bbb.qqq'], skin: ['timbered', 'cottage', 'chalet'] },
  longhouse: { f: ['pppkkktt/ppphhKbb/pppHhhbb/pppvvvbb'], skin: ['log', 'cottage', 'shack'] },
  porch: { f: ['kkkdddd/kKkdddd/h>>>htt/hhhhhtt/ppphooo/pppHooo/vvvVvvv', 'bbbqqqq/bbbqqqq/hhhhhtt/hhhhhtt/ccchggg/ccchggg/.......'], skin: ['lap', 'wharf'] },
  row: { f: ['rrrR/kkkh/kkk^/sss^/sss^/sSsH', 'tthh/bbbh/bbb^/ppp^/ppp^/ppph', 'ccch/ccch/ccch/qqqh/qqqh/qqqh'], skin: ['town', 'lap', 'wharf', 'timbered'], roof: 'gable', stock: ['jars', 'cloth', 'boots', 'tins'] },
  rowhome: { f: ['kkkK/kkkh/ddd^/ddd^/ppp^/pppH', 'tthh/bbbh/bbb^/bbb^/ccc^/ccch', 'qqqh/qqqh/qqqh/gggh/gggh/gggh'], skin: ['town', 'lap', 'wharf'], roof: 'gable' },
  manor: { f: ['kkkkhhoooo/kKkkhhoooo/rrhhhhhhll/pph>>>hhll/pphhhhhhll/pphhhhhhll/pphhHhhhll', 'bbbbttqqqq/bbbbttqqqq/bbhhhhhhqq/cchhhhhhgg/cch****hgg/cch****hgg/cchhhhhhgg'], skin: ['grand', 'town'], roof: 'hip', pitch: 0.8, on: [['pediment', -1, 6.5, 7.1, 0, 0.62]] },
  chalet: { f: ['kkktt.../kKkhh.../ppph^rr./ppph^rr./ppph^rR./pppHhrr.', 'bbbbh.../bbbbh.../bbbhhqq./ccchhqq./ccchhqq./zzzzzzz.'], skin: ['chalet'] },
  stiltcot: { f: ['kkkbb/kkkbb/ppPbb'], skin: ['shack'] },
  stiltduo: { f: ['kkkrr/kkkh^/ppph^/ppph^/pppHh', 'bbbhh/bbbhh/zzzhh/zzzhh/zzztt'], skin: ['shack'] },
  // ---- trades
  bakery: { f: ['wwWrr/wwwh^/sssh^/sssh^/sSsHh', 'bbbhh/bbbhh/ccchh/ccchh/ccctt'], as: { w: 'bakery' }, stock: ['bread'], sign: 'loaf', skin: ['timbered', 'cottage', 'lap'] },
  general: { f: ['rrh<<<H/ssshooo/ssssooo/sssssss/sssSsss/vvvVvvv', 'tthhhhh/bbbhccc/bbbhccc/bbbhccc/bbbhccc/.......'], stock: ['tins', 'jars', 'cloth', 'boots'], sign: 'key', skin: ['lap', 'log', 'wharf'] },
  smithy: { f: ['rrffffff/rrffffff/ooffffff/oOffFFff'], open: true, sign: 'anvil', skin: ['stone', 'barn', 'cottage'], roof: 'gable', pitch: 0.8 },
  weaver: { f: ['wwwww../wwwWw../h>>>hrr/hhhhhrr/ssssSrr', 'wwwww../wwwww../hhhhhbb/hhhhhbb/kkkkkbb'], as: { w: 'weave' }, stock: ['cloth'], skin: ['timbered', 'mill', 'cottage'], roof: 'gable', pitch: 0.95 },
  inn: { f: ['kKkh<<<h/hhhhhhhh/uuuuuudd/uuuuuudd/uuuUuudd', 'tthhhhhh/hhhhhhhh/ggiiggii/ggiiggii/ggiiggii'], sign: 'mug', skin: ['timbered', 'wharf', 'chalet', 'lap'] },
  coach: { f: ['kkkkhttteee/kkKkhtttEEe/h>>>hrrr.../hhhhhrrr.../uuuuuddd.../uuuuuddd.../uuUuuddd...', 'bbbbhtt..../bbbbhtt..../hhhhhggg.../hhhhhggg.../iiihhggg.../iiihhqqq.../iiihhqqq...'], sign: 'bed', skin: ['timbered', 'wharf'] },
  hotel: { f: ['kkkkkhuu/kkKkkhuu/dddh>>>h/dddhhhhh/dddhhhll/pphhhhll/pphhHhll', 'ggtttiii/ggtttiii/gghhhhhh/ggh>>>hh/hhhhhhhh/iiiggbbb/iiiggbbb', 'ggtttiii/ggtttiii/gghhhhhh/gghhhhhh/hhhhhhhh/iiiggbbb/iiiggbbb'], as: { h: 'lobby' }, sign: 'bed', skin: ['grand', 'chalet', 'town'] },
  school: { f: ['yyyyhoot/yyyyhoot/yyyyhlll/yyyyhlll/yyyyHlll'], skin: ['mill', 'lap', 'town'], roof: 'hip', pitch: 0.8, on: [['cupola', 0, 6.2, 0, 0, 0.8]], sign: 'book' },
  library: { f: ['lllllll/lllllll/llhhhll/h>>>hll/hhhhhll/llhhhtt/oohHhtt', 'lllllll/ll***ll/ll***ll/hhhhhll/hhhhhll/lllhooo/lllhooo'], skin: ['grand', 'town'], roof: 'hip', pitch: 0.7, sign: 'book', on: [['cupola', 0, 9.2, 0, 0, 1.1]] },
  chapel: { f: ['.nnnnn./.nnnnn./.nnnnn./.nnnnn./.nnnnn./.nnnnn./.Nnnnn./..hhh../..hhh../..hHh..', '.*****./.*****./.*****./.*****./.*****./.*****./.*****./..***../..***../..***..', '......./......./......./......./......./......./......./..***../..***../..***..', '......./......./......./......./......./......./......./..***../..***../..***..'], skin: ['stone'], open: true, on: [['clockface', 0, 11.3, 9.12, 0, 1], ['rose', 0, 4.6, -9.12, 2, 1.2]] },
  mission: { f: ['..nnnn../..nnnn../zznnnnoo/zznnnnoo/zznnnnOo/..hhhh../..hHhh..', '..****../..****../..****../..****../..****../..****../..****..'], skin: ['adobe'], on: [['port', 0, 5.2, 7.02, 0, 1.6]] },
  lodge: { f: ['kkkkhtt/kkKkhtt/h>>>hhh/hhhhhll/pppppll/ppppPll/vvvvVvv', 'gggghtt/gggghtt/hhhhhhh/hhhhhhh/***hiii/***hiii/.......'], skin: ['log', 'chalet'], roof: 'gable' },
  bunkhouse: { f: ['cccccctt/cccccchh/cCcccchh/kkkkddhH'], as: { c: 'barrack', d: 'mess' }, skin: ['log', 'shack', 'tin'] },
  lookout: { f: ['h>>>h/hhhhh/rrrRh', 'h>>>h/hhhhh/ooohh', 'h>>>h/hhhhh/ccchh', 'xxxxx/xxxxx/xxxxx'], skin: ['log', 'timbered'], roof: 'hip', pitch: 0.7 },
  sawmill: { f: ['wwwwwwwwoo/wwwwwwwwoo/wwwwwwwwtr/wwWWwwwwRr'], open: true, skin: ['barn', 'tin'], roof: 'gable', pitch: 0.7 },
  boathouse: { f: ['wwwwwrr/wwwwwrr/wwwwwoo/wWWwwoO'], as: { w: 'net' }, open: true, skin: ['wharf', 'shack'], roof: 'gable', pitch: 0.8, sign: 'fish' },
  fishhall: { f: ['mmmmmmmmm/mmmmmmmmm/mmmmmmmmm/mmmmmmmmm/MMmmMmmMM'], as: { m: 'fish' }, open: true, skin: ['wharf', 'tin'], roof: 'hip', pitch: 0.55, sign: 'fish', on: [['cupola', 0, 5.0, 0, 0, 0.9]] },
  ropewalk: { f: ['wwwwwwwwwwwwwwooo/wwwwwwwwwwwwwwooo/wwWWwwwwwWWwwwoOo'], as: { w: 'net' }, open: true, skin: ['wharf'], roof: 'gable', pitch: 0.85, on: [['cupola', 0, 5.3, 0, 0, 0.7]] },
  customs: { f: ['oorhhrr/oorh^rr/oooh^rr/oooh^rr/hhhhhhh/oooHlll/ooohlll', 'ppphhqq/ppph^qq/ppph^qq/ppph^qq/hhhhhhh/ooohlll/ooohlll', 'xxxxxxx/xxxxxxx/xxxxxxx/xxxxxxx/xxxxxxx/zzzzzzz/zzzzzzz'], skin: ['grand', 'town'], roof: 'hip', pitch: 0.7, on: [['flag', 0, 9.7, 5.5, 0, 1, 0xb8452f]] },
  warehouse: { f: ['rrrrrrh/rrrrrrh/rrrrrr^/rrrrrr^/rrrrrr^/rrrrrrh/rrrrooo/rRRrooO', 'rrrrrrh/rrrrrrh/rrrrrr^/rrrrrr^/rrrrrr^/rrrrrrh/wwwwwww/wwwwwww', 'rrrrrrh/rrrrrrh/rrrrrrh/rrrrrrh/rrrrrrh/rrrrrrh/aaaaaaa/aaaaaaa'], skin: ['mill', 'wharf'], roof: 'gable', pitch: 0.7, on: [['gantry', 0, 5.6, 8.2, 0, 0.35]] },
  // ---- farms
  farmhouse: { f: ['rrkkkk./rRkkkk./h>>>hdd/hhhhhdd/pppphdd/ppppHoo', 'ttqqqq./ttqqqq./hhhhhbb/hhhhhbb/cccchbb/cccchbb'], skin: ['cottage', 'lap', 'timbered'] },
  barn: { f: ['eeEEeee/eeeeeee/^eeeeee/^eeeeee/^eeeeee/heeeeee/eeeeeee/eeEEeee', 'aaaaaaa/aaaaaaa/*******/*******/*******/*******/*******/*******'], open: true, skin: ['barn'], on: [['cupola', 0, 10.4, 0, 0, 0.7]] },
  stables: { f: ['eeeeeeeeer/eeeeeeeeer/eEEeeEEeOo/vVVvvVVvVv'], open: true, skin: ['barn', 'cottage'], roof: 'gable', pitch: 0.75 },
  granary: { f: ['h>>>hrr/hhhhhrr/rrrrrrr/rRRrrrr', 'h>>>hrr/hhhhhrr/aaaaaaa/aaaaaaa', 'aaaaaaa/aaaaaaa/aaaaaaa/aaaaaaa'], skin: ['barn', 'mill', 'wharf'], roof: 'gable', pitch: 0.9 },
  cider: { f: ['wwwwwwrr/wwwwwwrr/wwwwwwrr/ssswwwoo/sSswWWoO'], as: { w: 'still' }, stock: ['jars'], open: true, sign: 'mug', skin: ['stone', 'barn', 'cottage'], roof: 'gable', pitch: 0.9 },
  dairy: { f: ['wwwwrr/wwwwrr/sswwoo/sSwWoo'], as: { w: 'still' }, stock: ['jars'], skin: ['cottage', 'lap'], roof: 'hip', pitch: 0.7 },
  // ---- works
  foundry: { f: ['h>>>hffffff/hhhhhffffff/mmmmmmfffff/mmmmmmfffff/mmmmmmffFFf/mmmmmmffooo/mmMMmmffoOo', '****aaaaaaa/*********aa/*********aa/*********aa/*********aa/*********aa/*********aa'], skin: ['mill', 'tin'], roof: 'saw', open: true },
  machines: { f: ['mmmmmmmmtt/mmmmmmmmhh/mmmmmmmmhh/mmmmmmmmoo/mMMmmMMmoO'], skin: ['mill'], roof: 'saw', open: true },
  power: { f: ['mmmmmmmm/mmmmmmmm/mmmmmmmm/mmmmmmoo/mmMMmmoO', '********/********/********/********/********'], as: { m: 'power' }, open: true, skin: ['mill', 'grand'], roof: 'hip', pitch: 0.5, on: [['vent', -3, 8.2, 0, 0, 1.4], ['vent', 0, 8.6, 0, 0, 1.4], ['vent', 3, 8.2, 0, 0, 1.4]] },
  worksoffice: { f: ['ooh<<<h/oohhhhh/ooohttt/oooHkkk', 'llhhhhh/llhhhhh/ooohxxx/ooohxxx'], skin: ['mill', 'town'], roof: 'hip', pitch: 0.7 },
  shed: { f: ['wwww/wwww/wWWw'], open: true, skin: ['tin', 'shack', 'barn'], roof: 'gable', pitch: 0.55 },
  hut: { f: ['bbt/kkh/kkH'], skin: ['log', 'shack', 'tin'] },
  winding: { f: ['mmmmm/mmmmm/mmmmm/oOmMM', '*****/*****/*****/*****'], as: { m: 'power' }, open: true, skin: ['mill', 'tin'], roof: 'gable', pitch: 0.7 },
  smoke: { f: ['www/www/wWw', '***/***/***'], as: { w: 'still' }, open: true, skin: ['wharf', 'barn'], roof: 'gable', pitch: 1.1 },
  // ---- the dry country
  pueblo: { f: ['bbbkkkkk/bbbkkkkk/h>>>hkkr/hhhhhkkr/pppphddd/pppPhddD', 'cccqqq../cccqqq../hhhhhz../hhhhhz../zzzzzz../zzzzzz..'], skin: ['adobe'] },
  casa: { f: ['kkbbb/kkbbb/hHhtt/pphvV/pppvv'], skin: ['adobe'] },
  trading: { f: ['rrrrhtt/rrrrhtt/sssshoo/ssssHoo/sSssvVv'], stock: ['cloth', 'jars', 'tins'], sign: 'boot', skin: ['adobe'] },
  tower2: { f: ['h>>>h/hhhhh/rrRhh', 'h>>>h/hhhhh/ccchh', 'h>>>h/hhhhh/bbbhh'], skin: ['adobe', 'stone'], roof: 'flat' },
  // ---- the fair
  theatre: { f: ['ssssssss/ssssssss/jjjjjjjj/jjjjjjjj/jjjjjjjj/h>>>hhuu/hhhhhhuu/hhhHhhhh', '********/********/********/********/********/hhhhhhoo/hhhhhhoo/hhhhhhoo'], as: { s: 'stage', h: 'lobby' }, skin: ['grand', 'town'], on: [['marquee', -1, 2.9, 8.1, 0, 1]] },
  pavilion: { f: ['uuuuuuu/uuuuuuu/uuuUuuu/vvvVvvv'], skin: ['lap', 'wharf'], roof: 'hip', pitch: 0.8, on: [['cupola', 0, 5.3, -1, 0, 0.8], ['flag', -6, 3.4, 3.2, 0, 0.7, 0xd8593c], ['flag', 6, 3.4, 3.2, 0, 0.7, 0x3a8f96]] },
  toll: { f: ['oohhh/oohh^/oohh^/kkkh^/kkkHh', 'bbbhh/bbbhh/ccchh/ccchh/ccctt'], skin: ['cottage', 'stone', 'timbered'], roof: 'hip', pitch: 0.9, sign: 'key' },
  // ---- Highrow, where the plots are eight cells square at most
  flats: { f: ['rrrkkoo/rRrkkoo/h>>>hoo/hhhhhhh/ssshuuu/ssshuuu/sSsHuUu', 'pppkkbb/pppkkbb/h>>>hbb/hhhhhtt/qqqhddd/qqqhddd/qqqhddd', 'pppkkbb/pppkkbb/hhhhhbb/hhhhhtt/qqqhddd/qqqhddd/qqqhddd'], tall: [1, 1, 5], stock: ['tins', 'boots', 'cloth', 'jars', 'bread'], skin: ['town', 'grand', 'town'] },
  flatroof: { f: ['rrrkkoo/rRrkkoo/h>>>hoo/hhhhhhh/ssshuuu/ssshuuu/sSsHuUu', 'pppkkbb/pppkkbb/h>>>hbb/hhhhhtt/qqqhddd/qqqhddd/qqqhddd', 'pppkkbb/pppkkbb/h>>>hbb/hhhhhtt/qqqhddd/qqqhddd/qqqhddd'], tall: [1, 2, 6], stock: ['jars', 'bread', 'cloth', 'boots'], skin: ['town', 'mill'], roof: 'flat' },
  tenement: { f: ['kkkhhooo/kkKhhooo/h<<<hrrr/hhhhhrrr/ssshhsss/sSsHhsSs', 'bbbhhqqq/bbbhhqqq/h<<<hkkk/hhhhhkkk/ccchhppp/ccchhppp', 'bbbhhqqq/bbbhhqqq/hhhhhkkk/hhhhhkkk/ccchhppp/ccchhppp'], tall: [1, 2, 4], stock: ['tins', 'jars', 'bread'], skin: ['town', 'mill'], roof: 'flat' },
  offices: { f: ['ooohhooo/ooohhooo/rrh>>>hr/rrhhhhhr/llhhhhuu/llhhhhuu/llhHhhuu', 'ooohhxxx/ooohhxxx/tth>>>hr/tthhhhhr/oohhhhoo/oohhhhoo/oohhhhoo', 'ooohhxxx/ooohhxxx/tthhhhhr/tthhhhhr/oohhhhoo/oohhhhoo/oohhhhoo'], tall: [1, 3, 8], skin: ['grand', 'town'], as: { u: 'lobby' } },
  stepped: { f: ['kkkrrrrr/kkKrrrrr/h>>>hrrr/hhhhhhhh/uuuuhsss/uuuuhsss/uuuuhsss/uUuuHsSs', 'bbbttqqq/bbbttqqq/h>>>hqqq/hhhhhhhh/ppphhiii/ppphhiii/zzzzzzzz/zzzzzzzz', 'bbbttqqq/bbbttqqq/h>>>hqqq/hhhhhhhh/zzzzzzzz/zzzzzzzz/......../........', 'llllloo./llllloo./hhhhhoo./zzzzzzz./......../......../......../........'], stock: ['cloth', 'boots'], skin: ['grand', 'town'] },
  bank: { f: ['rrrooooo/rrrooooo/h>>>hooo/hhhhhhhh/ssssssss/ssssssss/ssssssss/ssssSsss', 'ooottddd/ooottddd/hhhhhddd/hhhhhhhh/h******h/h******h/h******h/hhhhhhhh'], as: { s: 'bank', r: 'vault' }, skin: ['grand'], on: [['pediment', 1, 6.7, 8.0, 0, 1], ['clockface', 1, 7.6, 9.1, 0, 0.55]] },
  store3: { f: ['rrhh<<<h/rrhhhhhh/ssssssss/ssssssss/ssssssss/ssssssss/sSssssSs', 'oohh<<<h/oohhhhhh/ss****ss/ss****ss/ss****ss/ssssssss/ssssssss', 'aahhhhhh/aahhhhhh/uu****uu/uu****uu/uu****uu/uuuuuuuu/uuuuuuuu'], stock: ['cloth', 'boots', 'jars', 'tins'], skin: ['grand', 'town'], roof: 'flat', on: [['cupola', 0, 9.7, 0, 0, 1.6]] },
  paper: { f: ['wwwwwwrr/wwwwwwrr/wwwwwwrr/wwwwwwrr/h>>>hooo/hhhhhooo/oooohooo/ooooHoOo', 'xxxxxxtt/xxxxxxtt/xxxxxxtt/xxxxxxtt/h>>>hooo/hhhhhooo/oooohlll/oooohlll', 'oooooott/oooooott/oooooott/oooooott/hhhhhooo/hhhhhooo/oooohlll/oooohlll'], as: { w: 'print', x: 'print' }, skin: ['mill', 'town'], roof: 'flat', on: [['clockface', 0, 8.2, 8.05, 0, 0.8]] },
  baths: { f: ['tttttttt/tttttttt/tttttttt/tttttttt/wwwhhrrr/wwwhhrrr/wwwhHrrr'], as: { w: 'laundry', t: 'bath' }, skin: ['grand', 'adobe'], roof: 'hip', pitch: 0.6, on: [['cupola', 0, 5.6, 0, 0, 1.3]] },
  firehouse: { f: ['kkkkhhrr/kkkkh^rr/kkkkh^rr/rrrrh^rr/hhhhhhrr/eeeeeeoo/eeeeeeoo/eEEeEEoO', 'ccccchtt/ccccchtt/ccccchtt/ccccchtt/hhhhhhtt/dddddppp/dddddppp/dddddppp'], as: { e: 'machine', c: 'barrack' }, skin: ['town', 'mill'], roof: 'flat', on: [['banner', -4, 6.0, 8.1, 0, 1, 0xb8302a]] },
  market: { f: ['ssssssss/ssssssss/ssssssss/ssssssss/ssssssss/sSSssSSs', '********/********/********/********/********/********'], stock: ['bread', 'jars', 'tins', 'cloth'], open: true, skin: ['mill', 'lap'], roof: 'hip', pitch: 0.7, on: [['cupola', 0, 9.8, 0, 0, 1.4]] },
  clocktower: { f: ['h>>>h/hhhhh/ooooh/oOooH', 'h>>>h/hhhhh/llllh/llllh', 'h>>>h/hhhhh/xxxxh/xxxxh', 'hhhhh/hhhhh/xxxxx/xxxxx'], tall: [1, 3, 3], skin: ['grand'], roof: 'hip', pitch: 2.3, on: [['clockface', 0, 17.6, 4.1, 0, 1.5], ['clockface', 0, 17.6, -4.1, 2, 1.5], ['clockface', 5.1, 17.6, 0, 1, 1.5], ['clockface', -5.1, 17.6, 0, 3, 1.5]] },
  // ---- what is left of the old abbey
  abbey: { f: ['..nnnnnn../..nnnnnn../..nnnnnn../nnnnnnnnnn/NnnnnnnnnN/..nnnnnn../..nnnnnn../..nnnnnn../..nnnnnn../..nnNnnn..', '..******../..******../..******../**********/**********/..******../..******../..******../..******../..******..'], skin: ['stone'] },
  cloister: { f: ['ooooollll/ooooollll/dddzzzzll/dddzzzzlL/dDdzzzzll/hhhhhhhhh/hhhhHhhhh'], as: { h: 'cloister', z: 'terrace' }, skin: ['stone'] },
} satisfies Record<string, Plan>;
export type PlanName = keyof typeof PLANS;
