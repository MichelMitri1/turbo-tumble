/** Item sprites for animal drops, foods, horse armor and mob buckets (16×16 rows). */
import { item, LUMP, HANDLE } from './sprites';
import { DYES } from './textures-more';
import { BOAT_WOODS, BOAT_COLORS } from './wood-kinds';

const MEAT = [
  '................', '................', '.......dddd.....', '.....ddWMMMdd...', '....dWMMmMMMMd..', '...dWMmMMMmMMd..', '..dMMMMMmMMMmd..', '..dMmMMMMMMmd...',
  '..dMMMMmMMmd....', '.dbdMMMMmdd.....', 'dbBbdmmdd.......', 'dbbbddd.........', '.dbd............', '..d.............', '................', '................',
];
item('rabbit', MEAT, { W: 0xf8c8b8, M: 0xe0948a, m: 0xc0746a, d: 0x6a2a24, b: 0xe8e4d4, B: 0xffffff });
item('cooked_rabbit', MEAT, { W: 0xe8b878, M: 0xb87a3e, m: 0x94602a, d: 0x4a2a10, b: 0xe8e4d4, B: 0xffffff });
item('rabbit_foot', [
  '................', '................', '........dd......', '.......dWWd.....', '.......dWMd.....', '......dWMMd.....', '......dWMMd.....', '.....dWMMmd.....',
  '.....dMMmd......', '....dMMmmd......', '...dMMmmd.......', '..dWMmmd........', '..dWWmd.........', '...ddd..........', '................', '................',
], { W: 0xe8d8c0, M: 0xc0a080, m: 0x8a6a4a, d: 0x3a2818 });
const BOWL_TOP = (soup: string): string[] => [
  '................', '................', '................', '................', '................', '..dddddddddddd..', `.d${soup}d.`, '..dMMMMMMMMMMd..',
  '...dMmmmmmmmd...', '....dmmmmmmd....', '.....dddddd.....', '................', '................', '................', '................', '................',
];
item('rabbit_stew', BOWL_TOP('SsSoSsgSsoSs'), { d: 0x3a2410, M: 0x9a6a3a, m: 0x7a5028, S: 0x8a4a1a, s: 0xb06a2a, o: 0xf09a2a, g: 0x5aa02c });
item('mushroom_stew', BOWL_TOP('SsSSsSSsSSsS'), { d: 0x3a2410, M: 0x9a6a3a, m: 0x7a5028, S: 0xc8a878, s: 0xa88858 });
item('armadillo_scute', LUMP, { W: 0xe8b8a8, M: 0xc08878, m: 0x9a6a5a, k: 0x7a4a3a, d: 0x3a2018 });
item('goat_horn', [
  '................', '................', '..........ddd...', '.........dWMd...', '........dWMmd...', '.......dWMmd....', '......dWMmd.....', '.....dWMmd......',
  '....dWMmd.......', '...dWMmd........', '..dWMmd.........', '..dMmd..........', '..dmd...........', '...d............', '................', '................',
], { W: 0xf0e8d8, M: 0xc8bca0, m: 0x9a8e74, d: 0x4a4030 });
const HORSE_ARMOR = [
  '................', '................', '..........ddd...', '.........dWMd...', '........dWMMd...', '..ddddddWMMd....', '.dWMMMMMMMMd....', 'dWMMMMMMMMmd....',
  'dMMMMMMMMmmd....', 'dMmd.dMmd.dd....', 'dmd..dmd........', 'dd...dd.........', '................', '................', '................', '................',
];
item('leather_horse_armor', HORSE_ARMOR, { W: 0xc08850, M: 0x9a6430, m: 0x6a4420, d: 0x2a1a0a });
item('iron_horse_armor', HORSE_ARMOR, { W: 0xffffff, M: 0xd0d0d0, m: 0x9a9a9a, d: 0x3a3a3a });
item('golden_horse_armor', HORSE_ARMOR, { W: 0xfffaa0, M: 0xf0d040, m: 0xc09a20, d: 0x4a3a08 });
item('diamond_horse_armor', HORSE_ARMOR, { W: 0xd0fff8, M: 0x4ae8d8, m: 0x2aa8a0, d: 0x0a3a38 });
item('carrot_on_a_stick', [
  '................', '..........SS....', '.........S..S...', '.........S...S..', '........HS....S.', '.......Hh.....S.', '......Hh.....gS.', '.....Hh.....gGo.',
  '....Hh.....oOo..', '...Hh......Oo...', '..Hh............', '.Hh.............', 'Hh..............', 'h...............', '................', '................',
], { ...HANDLE, S: 0xd8d8d8, g: 0x3f8a1c, G: 0x6fb33a, o: 0xd06a10, O: 0xf09a2a });
item('golden_carrot', [
  '................', '..........gg....', '.........gGg....', '........gGg.....', '.......yYg......', '......yYWy......', '.....yYYy.......', '.....yYWy.......',
  '....yYYy........', '....yYy.........', '...yYy..........', '...yy...........', '..yy............', '................', '................', '................',
], { g: 0x3f8a1c, G: 0x6fb33a, y: 0xc89a10, Y: 0xf8d840, W: 0xfff8c0 });
item('cookie', [
  '................', '................', '................', '.....dddddd.....', '....dMMMMMMd....', '...dMMcMMMMMd...', '...dMMMMMcMMd...', '...dMcMMMMMMd...',
  '...dMMMMcMMmd...', '...dMMMMMMMmd...', '....dmMcMmmd....', '.....dddddd.....', '................', '................', '................', '................',
], { d: 0x6a3a14, M: 0xd09040, m: 0xa86a28, c: 0x3a1a08 });
item('pumpkin_pie', [
  '................', '................', '................', '................', '.....dddddd.....', '...ddOOOOOOdd...', '..dOOoOOOoOOOd..', '.dCCCCCCCCCCCCd.',
  '.dCcCCcCCcCCcCd.', '.dCCCCCCCCCCCCd.', '..dccccccccccd..', '...dddddddddd...', '................', '................', '................', '................',
], { d: 0x5a3010, O: 0xe08a2a, o: 0xc06a18, C: 0xe8c078, c: 0xc09a50 });
const BUCKET = (fish: string[]): string[] => {
  const rows = [
    '................', '................', '................', '..dddddddddddd..', '.dWMMMMMMMMMMmd.', '.dkFFFFFFFFFFkd.', '..dMFfFFFFfFmd..', '..dWMkkkkkkmmd..',
    '..dWMMMMmmmmmd..', '...dWMMMmmmmd...', '...dWMMMmmmmd...', '...dMMMmmmmkd...', '....dMMmmmkd....', '....ddddddd.....', '................', '................',
  ].map((r) => [...r]);
  fish.forEach((r, y) => [...r].forEach((c, x) => { if (c !== '.') rows[y + 1][x + 4] = c; }));
  return rows.map((r) => r.join(''));
};
const TIN = { W: 0xffffff, M: 0xd0d0d0, m: 0xa0a0a0, k: 0x6a6a6a, d: 0x2e2e2e, F: 0x3f76e4, f: 0x7fa8ff };
item('cod_bucket', BUCKET(['..AAAAA.', '.AaAAAAA', '..AAAAA.']), { ...TIN, A: 0xc1b18b, a: 0x202921 });
item('salmon_bucket', BUCKET(['..AAAAA.', '.AaAAAAA', '..AAAAA.']), { ...TIN, A: 0xb96356, a: 0x151f18 });
item('tropical_fish_bucket', BUCKET(['..AWAWA.', '.AaAWAWA', '..AWAWA.']), { ...TIN, A: 0xf08a2a, W: 0xffffff, a: 0x101010 });
item('pufferfish_bucket', BUCKET(['..YYYY..', '.YaYYaY.', '..YYYY..']), { ...TIN, Y: 0xe8c830, a: 0x101010 });
item('axolotl_bucket', BUCKET(['.P.PP.P.', '..PPPPP.', '.PaPPaP.']), { ...TIN, P: 0xf4a8c8, a: 0x101010 });
item('tadpole_bucket', BUCKET(['...AA...', '..AAAA..', '....A...']), { ...TIN, A: 0x5a4a2a });
item('suspicious_stew', BOWL_TOP('SsSrSsSySsrS'), { d: 0x3a2410, M: 0x9a6a3a, m: 0x7a5028, S: 0xc8a878, s: 0xa88858, r: 0xd02a20, y: 0xf0d030 });
item('cake', [
  '................', '................', '................', '................', '...dddddddddd...', '..dWrWWWWrWWWd..', '.dWWWWWrWWWWWWd.', '.dWWWWWWWWWWWWd.',
  '.dCCCCCCCCCCCCd.', '.dCcCCCCCcCCCCd.', '.dCCCCcCCCCCcCd.', '.dccccccccccccd.', '..dddddddddddd..', '................', '................', '................',
], { d: 0x5a3a1a, W: 0xfcfcf4, r: 0xd02a20, C: 0xd89a5a, c: 0xb07a3a });
item('glistering_melon_slice', [
  '................', '................', '..........Y.....', '......ddddd.....', '....ddGGGGGd....', '...dGRRRYRRGd...', '..dGRRkRRRRRGd..', '..dGRRRRYRkRGd..',
  '..dGRYRRRRRRGd..', '...dGRRkRRRGd...', '....ddGGGGdd....', '......dddd......', '........Y.......', '................', '................', '................',
], { d: 0x2a3a10, G: 0x7ad040, R: 0xe85a4a, k: 0x2a1a10, Y: 0xfff080 });
item('painting', [
  '................', '.dddddddddddddd.', '.dHHHHHHHHHHHHd.', '.dHbbbbbbbbbbHd.', '.dHbbbbbybbbbHd.', '.dHbbbbbbbbbbHd.', '.dHgggbbbbgggHd.', '.dHggggggggggHd.',
  '.dHGGGggGGGGGHd.', '.dHGGGGGGGGGGHd.', '.dHHHHHHHHHHHHd.', '.dddddddddddddd.', '................', '................', '................', '................',
], { d: 0x3a2410, H: 0x9a6a3a, b: 0x7ab0e8, y: 0xfff080, g: 0x5aa040, G: 0x3a7a2a });
item('item_frame', [
  '................', '.dddddddddddddd.', '.dHHHHHHHHHHHHd.', '.dHLLLLLLLLLLHd.', '.dHLLLLLLLLLLHd.', '.dHLLLLLLLLLLHd.', '.dHLLLLLLLLLLHd.', '.dHLLLLLLLLLLHd.',
  '.dHLLLLLLLLLLHd.', '.dHLLLLLLLLLLHd.', '.dHHHHHHHHHHHHd.', '.dddddddddddddd.', '................', '................', '................', '................',
], { d: 0x3a2410, H: 0x9a6a3a, L: 0xb08a5a });
const BANNER = [
  '......dd........', '.dddddddddddd...', '.dWWWWWWWWWWd...', '.dWWWWWWWWWWd...', '.dWWWWWWWWWWd...', '.dWWWWWWWWWWd...', '.dWWWWWWWWWWd...', '.dWWWWWWWWWWd...',
  '.dWWWWWWWWWWd...', '.dWWWWWWWWWWd...', '.dWWWWWWWWWWd...', '.ddddddddddd....', '......dd........', '......dd........', '......dd........', '......dd........',
];
// One banner icon per dye colour.
for (const [c, col] of Object.entries(DYES)) item(`${c}_banner`, BANNER, { d: 0x5a4a3a, W: c === 'white' ? 0xf0f0ea : col });
item('globe_banner_pattern', [
  '................', '...dddddddddd...', '...dPPPPPPPPd...', '...dPPbbbbPPd...', '...dPbbggbbPd...', '...dPbgggbbPd...', '...dPbbbggbPd...', '...dPbbbbbbPd...',
  '...dPPbbbbPPd...', '...dPPPPPPPPd...', '...dddddddddd...', '................', '................', '................', '................', '................',
], { d: 0x6a5a40, P: 0xe8dcc0, b: 0x3a6ad0, g: 0x5aa040 });
item('campfire', [
  '................', '................', '.......Y........', '......YOY.......', '.....YOROY......', '.....ORRRO......', '....YORRROY.....', '....dORRROd.....',
  '...dHdOOOdHd....', '..dHHHddddHHd...', '..dHhHHHHHhHd...', '..ddddddddddd...', '................', '................', '................', '................',
], { d: 0x2a1a0a, H: 0x7a5a2a, h: 0x5a3a1a, O: 0xf09a2a, R: 0xe8501a, Y: 0xfff080 });

// Boats: a hull seen from the side, with a paddle.
const BOAT = [
  '................', '................', '................', '..........h.....', '...........h....', '............h...', '.d...........hd.', '.dWd........dWd.',
  '.dMMddddddddMMd.', '.dMMWWWWWWWWMMd.', '..dMMMMMMMMMMd..', '..dmMMMMMMMMmd..', '...dmmmmmmmmd...', '....dddddddd....', '................', '................',
];
for (const w of BOAT_WOODS) { const [W, M, m] = BOAT_COLORS[w]; item(`${w}_boat`, BOAT, { W, M, m, d: 0x2a1a0c, h: 0x684e1e }); }
