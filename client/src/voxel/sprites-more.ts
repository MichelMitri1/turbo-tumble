/** Item sprites for the Nether, the End, caves, oceans, crops and netherite. */
import { def, sprite, from, sh, h } from './textures';
import { item, TOOLS, HANDLE, LUMP, INGOT, DUST, type Pal } from './sprites';

const NETHERITE: Pal = { W: 0x6a5a62, M: 0x4a3f46, m: 0x362e33, k: 0x241e22, D: 0x120e10 };
for (const [tool, rows] of Object.entries(TOOLS)) item(`netherite_${tool}`, rows, { ...HANDLE, ...NETHERITE });
item('netherite_ingot', INGOT, { W: 0x6a5a62, M: 0x4a3f46, m: 0x3a3137, k: 0x2a2328, d: 0x120e10 });
item('netherite_scrap', LUMP, { W: 0x7a6060, M: 0x5e4848, m: 0x4a3838, k: 0x362828, d: 0x1a1212 });
item('copper_ingot', INGOT, { W: 0xf0b89a, M: 0xe0905a, m: 0xc17a52, k: 0x8a5a3a, d: 0x4a2e1a });
item('emerald', [
  '................', '................', '......dddd......', '.....dWMMMd.....', '....dWMMMMmd....', '....dMMMMmmd....', '....dMMMMmmd....', '....dMMMmmkd....',
  '....dMMmmkkd....', '....dMmmkkkd....', '.....dmkkkd.....', '......dddd......', '................', '................', '................', '................',
], { W: 0xd8ffe8, M: 0x3ce874, m: 0x17b84e, k: 0x0a7a32, d: 0x05401a });
item('quartz', LUMP, { W: 0xffffff, M: 0xf3ece6, m: 0xe0d4cc, k: 0xb8a9a0, d: 0x6a6058 });
item('amethyst_shard', [
  '................', '.......d........', '......dWd.......', '.....dWMPd......', '.....dWMPd......', '....dWMMPPd.....', '....dMMPPpd.....', '...dMMPPppd.....',
  '...dMPPpppd.....', '...dPPpppd......', '....dppppd......', '....dpppd.......', '.....ddd........', '................', '................', '................',
], { W: 0xe8d8ff, M: 0xc8a8f8, P: 0x9a70dc, p: 0x6a3fa8, d: 0x3a1f68 });
item('ender_pearl', [
  '................', '................', '.....dddddd.....', '....dGggggGd....', '...dGggkkggGd...', '...dggkKKkggd...', '...dgkKWKKkgd...', '...dgkKKKKkgd...',
  '...dggkKKkggd...', '...dGggkkggGd...', '....dGggggGd....', '.....dddddd.....', '................', '................', '................', '................',
], { d: 0x0a2a24, G: 0x3a8a74, g: 0x1f6a56, k: 0x0f4a3c, K: 0x1a7a64, W: 0x9af0d8 });
item('eye_of_ender', [
  '................', '................', '.....dddddd.....', '....dGggggGd....', '...dGggkkggGd...', '...dggkKKkggd...', '...dgkKWWKkgd...', '...dgkKWWKkgd...',
  '...dggkKKkggd...', '...dGggkkggGd...', '....dGggggGd....', '.....dddddd.....', '................', '................', '................', '................',
], { d: 0x1a3a1a, G: 0x7ab86a, g: 0x4a8a4a, k: 0x2a5a2a, K: 0x0a2a24, W: 0x9af0d8 });
item('blaze_rod', [
  '............dd..', '...........dYd..', '..........dYyd..', '..........dYyd..', '.........dYyd...', '........dYyod...', '........dYyod...', '.......dYyod....',
  '......dYyod.....', '......dYyod.....', '.....dYyod......', '....dYyod.......', '....dyod........', '...dyod.........', '...dod..........', '....d...........',
], { d: 0x6a3a08, Y: 0xffe060, y: 0xf7b02a, o: 0xe08a14 });
item('blaze_powder', DUST, { M: 0xffd24a, m: 0xf7a01a, k: 0xd06a0a });
item('magma_cream', LUMP, { W: 0xffe08a, M: 0xf0a040, m: 0xd87a2a, k: 0xa85a1a, d: 0x6a3a0a });
item('ghast_tear', [
  '................', '................', '.......d........', '......dWd.......', '......dWd.......', '.....dWMd.......', '.....dWMmd......', '....dWMMmd......',
  '....dWMMmmd.....', '....dMMMmmd.....', '....dMMmmmd.....', '.....dmmmd......', '......ddd.......', '................', '................', '................',
], { d: 0x8a9aa8, W: 0xffffff, M: 0xe8f0f8, m: 0xc8d8e8 });
item('nether_wart', [
  '................', '................', '................', '.....rr..rr.....', '....rRRrrRRr....', '....rRRRRRRr....', '.....rRRRRr.....', '......rRRr......',
  '.......gg.......', '.......gg.......', '......gg........', '......gg........', '.....gg.........', '................', '................', '................',
], { r: 0x6a0e0e, R: 0xa82828, g: 0x8a1a1a });
item('chorus_fruit', LUMP, { W: 0xaa7cc2, M: 0x8a5aa0, m: 0x6e4a82, k: 0x5a3a6e, d: 0x3a2a4a });
item('popped_chorus_fruit', LUMP, { W: 0xd8c8e8, M: 0xb8a0cc, m: 0x9a84b0, k: 0x7a6490, d: 0x4a3a5a });
item('shulker_shell', [
  '................', '................', '....dddddddd....', '...dWMMMMMMMd...', '..dWMMMMMMMMMd..', '..dMMMMMMMMMMd..', '..dMMmmmmmmMMd..', '..dmmkkkkkkmmd..',
  '...dmkkkkkkmd...', '....dddddddd....', '................', '................', '................', '................', '................', '................',
], { d: 0x4a2a5a, W: 0xc8a8d8, M: 0x9a6ab0, m: 0x7a4e90, k: 0x5a3a6e });
item('elytra', [
  '................', '......dddd......', '.....dMMMMd.....', '....dMMddMMd....', '...dMMd..dMMd...', '...dMMd..dMMd...', '..dMMd....dMMd..', '..dMmd....dmMd..',
  '..dMmd....dmMd..', '..dmmd....dmmd..', '.dmmd......dmmd.', '.dmd........dmd.', '.dd..........dd.', '................', '................', '................',
], { d: 0x2a2a3a, M: 0x7a7a8a, m: 0x5a5a6a });
item('end_crystal', [
  '................', '.......dd.......', '......dPPd......', '.....dPWWPd.....', '....dPWWWWPd....', '....dPWWWWPd....', '.....dPWWPd.....', '......dPPd......',
  '.......dd.......', '......dkkd......', '.....dkkkkd.....', '....dkkkkkkd....', '....dddddddd....', '................', '................', '................',
], { d: 0x3a1a5a, P: 0xb070e0, W: 0xe8c0ff, k: 0x1a1a1a });
item('golden_apple', [
  '................', '.........dd.....', '........dbd.....', '....ddd.bd.ddd..', '...dYYYdbdYYYYd.', '..dYWYYYYYYYYyd.', '..dYWYYYYYYYyyd.', '..dYYYYYYYYYyyd.',
  '..dYYYYYYYYyyyd.', '..dYYYYYYYyyyyd.', '..dYYYYYYyyyyyd.', '...dYYYYyyyyyd..', '...dyYyyyyyyyd..', '....dyyyddyyd...', '.....ddd..dd....', '................',
], { Y: 0xfce45a, y: 0xd8a820, W: 0xfff6b0, d: 0x6a4a08, b: 0x5c4326 });
item('carrot', [
  '................', '..........gg....', '.........gGg....', '........gGg.....', '.......oOg......', '......oOOo......', '.....oOOo.......', '.....oOOo.......',
  '....oOOo........', '....oOo.........', '...oOo..........', '...oo...........', '..oo............', '................', '................', '................',
], { g: 0x3f8a1c, G: 0x6fb33a, o: 0xd06a10, O: 0xf09a2a });
item('potato', LUMP, { W: 0xf0d8a0, M: 0xd8b068, m: 0xc09a50, k: 0x9a7a3a, d: 0x5a4420 });
item('baked_potato', LUMP, { W: 0xf0c880, M: 0xd0a050, m: 0xa87a3a, k: 0x7a5a2a, d: 0x4a3414 });
item('beetroot', [
  '................', '......gg........', '.....gGg..g.....', '......gg.gGg....', '.......gggg.....', '......dRRRd.....', '.....dRRrRRd....', '.....dRrRRRd....',
  '.....dRRRRrd....', '......dRRRd.....', '.......drd......', '........d.......', '................', '................', '................', '................',
], { g: 0x3f8a1c, G: 0x6fb33a, d: 0x4a0a1a, R: 0xa0204a, r: 0xc02a5a });
item('beetroot_seeds', DUST, { M: 0x9a6a4a, m: 0x7a4a2a, k: 0x4a2a1a });
item('melon_slice', [
  '................', '................', '...d............', '...dRd..........', '...dRRd.........', '...dRkRd........', '...dRRRRd.......', '...dRkRRRd......',
  '...dRRRRkRd.....', '...dRRkRRRRd....', '...dRRRRRRRRd...', '...dgggggggggd..', '...dGGGGGGGGGd..', '....ddddddddd...', '................', '................',
], { d: 0x3a6a1a, R: 0xe85a3a, k: 0x2a1a0a, g: 0xa0d070, G: 0x5a9a3a });
item('sweet_berries', [
  '................', '................', '......g.g.......', '.....gGgGg......', '....rRgrRr......', '...rRRrRRRr.....', '...rRRRrRRr.....', '....rRr.rRr.....',
  '.....r..rRr.....', '........rr......', '................', '................', '................', '................', '................', '................',
], { g: 0x3f8a1c, G: 0x6fb33a, r: 0xa02020, R: 0xe03a3a });
item('glow_berries', [
  '................', '................', '......g.g.......', '.....gGgGg......', '....yYgyYy......', '...yYYyYYYy.....', '...yYYYyYYy.....', '....yYy.yYy.....',
  '.....y..yYy.....', '........yy......', '................', '................', '................', '................', '................', '................',
], { g: 0x5a8a3a, G: 0x7ab84a, y: 0xd09a20, Y: 0xffd24a });
item('cocoa_beans', DUST, { M: 0xa0522d, m: 0x7a3a1a, k: 0x4a2010 });
item('bamboo', [
  '............dG..', '...........dGg..', '...........dGg..', '..........dGg...', '..........dGg...', '.........dGg....', '.........dkg....', '........dGg.....',
  '........dGg.....', '.......dGg......', '.......dkg......', '......dGg.......', '......dGg.......', '.....dGg........', '.....dGg........', '....dgg.........',
], { d: 0x3a6a1a, G: 0x8acf4a, g: 0x5aa02c, k: 0x4a8a22 });
item('dried_kelp', [
  '................', '................', '....dddddddd....', '...dMMMMMMMMd...', '...dMmMMmMMMd...', '...dMMMMMMmMd...', '...dMmMMMMMMd...', '...dMMMmMMmMd...',
  '...dMMMMMMMMd...', '....dddddddd....', '................', '................', '................', '................', '................', '................',
], { d: 0x1a2a10, M: 0x3a5a22, m: 0x2a4a18 });
item('kelp_item', [
  '................', '.......gG.......', '......gGg.......', '......gGg.......', '.....gGg.g......', '.....gGggGg.....', '......gGGg......', '......gGg.......',
  '.....gGg........', '.....gGg........', '......gGg.......', '......gGg.......', '.......gg.......', '................', '................', '................',
], { g: 0x3f7a1c, G: 0x5a9a2c });
item('iron_nugget', [
  '................', '................', '................', '................', '......dddd......', '.....dWMMmd.....', '.....dMMmmd.....', '.....dMmmkd.....',
  '.....dmmkkd.....', '......dddd......', '................', '................', '................', '................', '................', '................',
], { W: 0xffffff, M: 0xd8d8d8, m: 0xa8a8a8, k: 0x727272, d: 0x353535 });
item('gold_nugget', [
  '................', '................', '................', '................', '......dddd......', '.....dWMMmd.....', '.....dMMmmd.....', '.....dMmmkd.....',
  '.....dmmkkd.....', '......dddd......', '................', '................', '................', '................', '................', '................',
], { W: 0xffffb5, M: 0xfdf55f, m: 0xe9b115, k: 0xb07a0a, d: 0x4a3505 });
item('bone_meal', DUST, { M: 0xf8f8f0, m: 0xe0e0d0, k: 0xb8b8a8 });
item('slime_ball', LUMP, { W: 0xc8f0a0, M: 0x8ad06a, m: 0x6ab04a, k: 0x4a8a3a, d: 0x2a5a1a });
item('prismarine_shard', [
  '................', '................', '......dd........', '.....dWMd.......', '....dWMMmd......', '....dMMmmd......', '...dMMmmkd......', '...dMmmkkd......',
  '....dmkkd.......', '.....ddd........', '................', '................', '................', '................', '................', '................',
], { d: 0x2a4a44, W: 0xc8f0e8, M: 0x8ac8bc, m: 0x5a9a8a, k: 0x3f7a6e });
item('prismarine_crystals', DUST, { M: 0xeaf9f6, m: 0xc4e0d8, k: 0x8ab8b0 });
item('nautilus_shell', LUMP, { W: 0xf8f0e8, M: 0xe0d0c0, m: 0xc8b8a8, k: 0x9a8a7a, d: 0x5a4a3a });
item('heart_of_the_sea', LUMP, { W: 0x9af0ff, M: 0x3ab8e0, m: 0x1a88c0, k: 0x0a5a90, d: 0x062a50 });
item('glass_bottle', [
  '................', '......dddd......', '......dWWd......', '......dWWd......', '.....dWWWWd.....', '....dWWWWWWd....', '....dWWWWWWd....', '....dWWWWWWd....',
  '....dWWWWWWd....', '....dWWWWWWd....', '....dWWWWWWd....', '.....dWWWWd.....', '......dddd......', '................', '................', '................',
], { d: 0x8aa8b8, W: 0xdcf4f8 });
item('water_bottle', [
  '................', '......dddd......', '......dWWd......', '......dWWd......', '.....dWWWWd.....', '....dWBBBBWd....', '....dBBBBBBd....', '....dBBBBBBd....',
  '....dBBBBBBd....', '....dBBBBBBd....', '....dBBBBBBd....', '.....dBBBBd.....', '......dddd......', '................', '................', '................',
], { d: 0x8aa8b8, W: 0xdcf4f8, B: 0x3f76e4 });
item('honeycomb', LUMP, { W: 0xffd870, M: 0xf0a830, m: 0xd08820, k: 0xa06810, d: 0x5a3a08 });
item('saddle', [
  '................', '................', '................', '....dddddddd....', '...dMMMMMMMMd...', '..dMMmmmmmmMMd..', '..dMmd....dmMd..', '..dMd......dMd..',
  '..dkd......dkd..', '..dkd......dkd..', '...d........d...', '................', '................', '................', '................', '................',
], { d: 0x3a2010, M: 0x8a5a2a, m: 0x6a4420, k: 0x9a9a9a });
item('totem_of_undying', [
  '................', '......dddd......', '.....dYYYYd.....', '.....dYkkYd.....', '.....dYYYYd.....', '..ddddYGGYdddd..', '.dYYYYGGGGYYYYd.', '..ddddGGGGdddd..',
  '.....dGGGGd.....', '.....dGGGGd.....', '......dGGd......', '......dGGd......', '.....dYYYYd.....', '......dddd......', '................', '................',
], { d: 0x3a5a2a, Y: 0xf0d040, k: 0x1a1a1a, G: 0x6aa84a });
item('compass', [
  '................', '................', '....dddddddd....', '...dWWWWWWWWd...', '..dWWWWrWWWWWd..', '..dWWWWrWWWWWd..', '..dWWWWkWWWWWd..', '..dWWWWkWWWWWd..',
  '..dWWWWWWWWWWd..', '...dWWWWWWWWd...', '....dddddddd....', '................', '................', '................', '................', '................',
], { d: 0x4a4a4a, W: 0xb8b8b8, r: 0xe02020, k: 0x2a2a2a });
item('clock', [
  '................', '................', '....dddddddd....', '...dYYYYYYYYd...', '..dYYYYBBYYYYd..', '..dYYYYBBYYYYd..', '..dYYYYkkYYYYd..', '..dYYYYkkYYYYd..',
  '..dYYYYYYYYYYd..', '...dYYYYYYYYd...', '....dddddddd....', '................', '................', '................', '................', '................',
], { d: 0x6a4a10, Y: 0xe0b030, B: 0x3a8ad8, k: 0x2a2a2a });
item('fire_charge', LUMP, { W: 0xffe080, M: 0xf08a20, m: 0xc05a10, k: 0x4a2a1a, d: 0x1a0a08 });
item('crossbow', [
  '................', '..d..........d..', '..dMd......dMd..', '...dMd....dMd...', '....dMd..dMd....', '.....dMddMd.....', '......dHhd......', '.....dHhhhd.....',
  '......dHhd......', '......dHhd......', '......dHhd......', '......dHhd......', '.......dd.......', '................', '................', '................',
], { ...HANDLE, d: 0x281e0b, M: 0x9a9a9a });
item('trident', [
  '................', '...........dd...', '..........dMMd..', '.........dMMd...', '......ddMMMd....', '.....dMMMMd.....', '....dMMMMd......', '......dHhd......',
  '.....dHhd.......', '....dHhd........', '...dHhd.........', '..dHhd..........', '.dHhd...........', '.dhd............', '..d.............', '................',
], { ...HANDLE, d: 0x1a3a3a, M: 0x5ab8b0 });
item('wither_skeleton_skull', [
  '................', '................', '....dddddddd....', '...dMMMMMMMMd...', '...dMMMMMMMMd...', '...dMkkMMkkMd...', '...dMkkMMkkMd...', '...dMMMMMMMMd...',
  '...dMMMkkMMMd...', '...dMMkMMkMMd...', '....dddddddd....', '................', '................', '................', '................', '................',
], { d: 0x0a0a0a, M: 0x2a2a2a, k: 0x000000 });
item('nether_star', [
  '................', '.......WW.......', '.......WW.......', '......WWWW......', '.W....WWWW....W.', '..WW.WWWWWW.WW..', '...WWWWWWWWWW...', '....WWWWWWWW....',
  '....WWWWWWWW....', '...WWWWWWWWWW...', '..WW.WWWWWW.WW..', '.W....WWWW....W.', '......WWWW......', '.......WW.......', '.......WW.......', '................',
], { W: 0xf0f8ff });
item('brick_item', INGOT, { W: 0xd08a70, M: 0xb5604a, m: 0x96553f, k: 0x74402e, d: 0x3a1e14 });
item('egg', LUMP, { W: 0xffffff, M: 0xf0ead8, m: 0xe0d8c0, k: 0xc0b8a0, d: 0x8a8070 });
item('milk_bucket', [
  '................', '................', '................', '..dddddddddddd..', '.dWMMMMMMMMMMmd.', '.dkFFFFFFFFFFkd.', '..dMFfFFFFfFmd..', '..dWMkkkkkkmmd..',
  '..dWMMMMmmmmmd..', '...dWMMMmmmmd...', '...dWMMMmmmmd...', '...dMMMmmmmkd...', '....dMMmmmkd....', '....ddddddd.....', '................', '................',
], { W: 0xffffff, M: 0xd0d0d0, m: 0xa0a0a0, k: 0x6a6a6a, d: 0x2e2e2e, F: 0xffffff, f: 0xf0f0f0 });
item('name_tag', [
  '................', '................', '................', '......ddddddd...', '.....dWWWWWWWd..', '....dWWWWWWWWd..', '...dWdWWWWWWWd..', '....dWWWWWWWWd..',
  '.....dWWWWWWWd..', '......ddddddd...', '................', '................', '................', '................', '................', '................',
], { d: 0x5a4a30, W: 0xd8c8a0 });
item('lead', [
  '................', '......dd........', '.....d..d.......', '....d....d......', '....d....d......', '.....d..d.......', '......dd........', '......dd........',
  '.......d........', '.......d........', '........d.......', '........d.......', '.......d........', '......d.........', '................', '................',
], { d: 0x8a6a3a });
item('ink_sac', LUMP, { W: 0x3a3a4a, M: 0x1a1a2a, m: 0x101018, k: 0x0a0a10, d: 0x000000 });
item('glow_ink_sac', LUMP, { W: 0x9af8e8, M: 0x3ad8c0, m: 0x1aa890, k: 0x0a7868, d: 0x043a30 });
item('phantom_membrane', [
  '................', '................', '....dddddddd....', '...dMMMMMMMMMd..', '..dMMmMMmMMmMd..', '..dMMMMMMMMMMd..', '..dMmMMmMMmMMd..', '...dMMMMMMMMd...',
  '....dddddddd....', '................', '................', '................', '................', '................', '................', '................',
], { d: 0x3a4a5a, M: 0xb8c8d8, m: 0x8a9aaa });
item('rabbit_hide', LUMP, { W: 0xd0a070, M: 0xb08050, m: 0x8a6030, k: 0x6a4820, d: 0x3a2810 });
item('scute', LUMP, { W: 0x9ad070, M: 0x5aa040, m: 0x3a8030, k: 0x2a6020, d: 0x1a3a10 });
item('enchanted_book', (() => { const b = ['................', '................', '...dddddddd.....', '..dRRRRRRRRd....', '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRrRRyyRRdw...', '..dRrRRyyRRdw...', '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRRRRRRRRdw...', '..dddddddddww...', '...wwwwwwwww....', '................', '................']; return b; })(), { R: 0x8a2a8a, r: 0x6a1a6a, d: 0x3a0a3a, w: 0xe8e4d4, y: 0xe6c21a });
item('experience_bottle', [
  '................', '......dddd......', '......dWWd......', '......dWWd......', '.....dWWWWd.....', '....dWGGGGWd....', '....dGGGGGGd....', '....dGGgGGGd....',
  '....dGGGGgGd....', '....dGgGGGGd....', '....dGGGGGGd....', '.....dGGGGd.....', '......dddd......', '................', '................', '................',
], { d: 0x8aa8b8, W: 0xdcf4f8, G: 0x8ad830, g: 0xe0ff80 });
item('book_and_quill', [
  '................', '................', '...dddddddd.....', '..dRRRRRRRRd....', '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRrRRRRRRdwW..', '..dRrRRRRRRdW...',
  '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRRRRRRRRdw...', '..dddddddddww...', '...wwwwwwwww....', '................', '................',
], { R: 0x5a4a30, r: 0x3a2a18, d: 0x1a1008, w: 0xe8e4d4, W: 0xffffff });
def('map_item', (t) => { t.fill(0xd8c8a0, 0); t.rect(2, 2, 12, 12, 0xd8c8a0); t.rect(2, 2, 12, 1, 0xb8a880); t.rect(2, 13, 12, 1, 0xb8a880); for (let i = 0; i < 6; i++) t.rect(4 + ((i * 3) % 8), 4 + ((i * 5) % 8), 2, 1, 0x5a8a3a); void from; void sh; void h; void sprite; });
