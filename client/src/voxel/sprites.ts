/**
 * Item, particle and HUD pixel art. Item + particle sprites are registered as extra layers of the
 * block texture array so one material renders every textured thing in the world.
 */
import { def, sprite, from, sh, h, Tile } from './textures';
import { ARMOR_MATERIALS } from './equipment';

export type Pal = Record<string, number>;
export const item = (name: string, rows: string[], pal: Pal): void => def(name, (t) => { t.fill(0, 0); sprite(t, rows, pal); });

// Equipment silhouettes share the existing item palettes and one-pixel outlines.
export const ARMOR_SHAPES:Record<string,string[]>={
 helmet:['................','................','....dddddddd....','...dWWMMMMMMd...','..dWMMMMMMMMMd..','..dMMMMMMMMMMd..','..dMMddddddMMd..','..dMMd....dMMd..','..dMmd....dmMd..','..dMmd....dmMd..','...dd......dd...'],
 chestplate:['................','..ddd......ddd..','.dWWMd....dMMMd.','.dWMMMd..dMMMMd.','.dMMMMddddMMMMd.','.dddMMMMMMMMddd.','...dMMMMMMMMd...','...dMMMMMMMMd...','...dMMMMMMMMd...','...dMMMMMMMMd...','...dMMMMMMMMd...','...dmmmmmmmmd...','....dddddddd....'],
 leggings:['................','...dddddddddd...','..dWWMMMMMMMMd..','..dMMMMMMMMMMd..','..dMMMMMMMMMMd..','..dMMMMddMMMMd..','..dMMMMddMMMMd..','..dMMMMddMMMMd..','..dMMMMddMMMMd..','..dMMMMddMMMMd..','..dmmmMddMmmmd..','...dddd..dddd...'],
 boots:['................','................','...ddd....ddd...','..dWMMd..dMMMd..','..dMMMd..dMMMd..','..dMMMd..dMMMd..','..dMMMd..dMMMd..','.dMMMMd..dMMMMd.','.dMMMMd..dMMMMd.','.dmmmmd..dmmmmd.','..dddd....dddd..'],
};
for(const [tier,m]of Object.entries(ARMOR_MATERIALS))for(const [part,rows]of Object.entries(ARMOR_SHAPES))item(`${tier}_${part}`,rows,{d:sh(m.color,.35),W:sh(m.color,1.15),M:m.color,m:sh(m.color,.7)});
item('shield',['...dddddddddd...','..dWWWWWWWWWWd..','..dWMMMMMMMMWd..','..dWMmMMmMMMWd..','..dWMmMMmMMMWd..','..dWMmMMmMMMWd..','..dWMmMMmMMMWd..','..dWMmMMmMMMWd..','..dWMmMMmMMMWd..','..dWMmMMmMMMWd..','...dWMMMMMMWd...','....dWMMMMWd....','.....dWWWWd.....','......dddd......'],{d:0x343c3c,W:0xb0b8b5,M:0xa7834c,m:0x80613b});
item('bow',['.....ddd........','....dMmd........','...dMmd.d.......','...dMm..d.......','..dMm...d.......','..dMm...d.......','..dMm...d.......','..dMm...d.......','...dMm..d.......','...dMmd.d.......','....dMmd........','.....ddd........'],{d:0x433124,M:0xa67b40,m:0x866034});
item('arrow',['............WW..','...........WMM..','..........WMM...','.........dMd....','........dMd.....','.......dMd......','......dMd.......','.....dMd........','....dMd.........','...dMd..........','..WMW...........','.WWdWW..........','..W.W...........'],{W:0xdeddd1,M:0xb2a283,d:0x776041});
item('spider_eye',['................','......dddd......','....ddRRRRdd....','...dRRRRRRRRd...','..dRRRWKRRRRRd..','..dRRWKKKRRRRd..','...dRRKKRRRRd...','....ddRRRRdd....','......dddd......'],{d:0x391a24,R:0xa52c3c,K:0x421828,W:0xd96363});
for(const [id,color]of [['cod',0xb59f76],['salmon',0xb45b52],['cooked_cod',0xc6a16c],['cooked_salmon',0xda957a]] as const)item(id,['................','...........dd...','.....dddd.dMMd..','...ddMMMMdMMMd..','..dWMMMMMMMMd...','.dWMMKMmMMMdd...','..dMMMMMMMMd....','...ddMMMMdd.....','.....dddd.......'],{d:sh(color,.4),M:color,m:sh(color,.7),W:sh(color,1.2),K:0x1c2520});

// ── Tools: one silhouette per tool, re-coloured per material tier ────────────────────────────────
export const HANDLE: Pal = { H: 0x896727, h: 0x684e1e, d: 0x281e0b };
export const TIERS: Record<string, Pal> = {
  wooden: { W: 0xb8945f, M: 0x9f844d, m: 0x7e6237, k: 0x5c4326, D: 0x3a2a14 },
  stone: { W: 0xc4c4c4, M: 0x9a9a9a, m: 0x7f7f7f, k: 0x636363, D: 0x3a3a3a },
  iron: { W: 0xffffff, M: 0xd8d8d8, m: 0xa8a8a8, k: 0x7a7a7a, D: 0x353535 },
  golden: { W: 0xffffb5, M: 0xfdf55f, m: 0xe9b115, k: 0xb07a0a, D: 0x4a3505 },
  diamond: { W: 0xd9fffb, M: 0x4aedd9, m: 0x27b29a, k: 0x1a7a6c, D: 0x0e3f36 },
};
export const TOOLS: Record<string, string[]> = {
  pickaxe: [
    '................', '....DDDDDDD.....', '...DWMMMMMmDD...', '....DDDDDHmmkD..', '.........dHhmkD.', '........dHhdDmkD', '.......dHhd.DmkD', '......dHhd..DmkD',
    '.....dHhd...DkD.', '....dHhd.....D..', '...dHhd.........', '..dHhd..........', '.dHhd...........', '.dhd............', '..d.............', '................',
  ],
  axe: [
    '................', '.........DD.....', '........DWMD....', '.......DWMMmDD..', '......DWMMmHmkD.', '.......DMmHhmkD.', '........DdHhDkD.', '........dHhd.D..',
    '.......dHhd.....', '......dHhd......', '.....dHhd.......', '....dHhd........', '...dHhd.........', '..dHhd..........', '..dhd...........', '...d............',
  ],
  shovel: [
    '................', '..........DDD...', '.........DWMMD..', '........DWMMmkD.', '........DMMmmkD.', '........DMmmkD..', '.......dHDkkD...', '......dHhdDD....',
    '.....dHhd.......', '....dHhd........', '...dHhd.........', '..dHhd..........', '.dHhd...........', '.dhd............', '..d.............', '................',
  ],
  sword: [
    '................', '............DDD.', '...........DWMD.', '..........DWMmD.', '.........DWMmD..', '........DWMmD...', '.......DWMmD....', '..DD..DWMmD.....',
    '..DkD.DMmD......', '...DkDMmD.......', '....DkDD........', '....dHDkD.......', '...dHhdDkD......', '..dHhd..DD......', '.DkhD...........', '.DDD............',
  ],
  hoe: [
    '................', '.......DDDDD....', '......DWMMMmD...', '.......DDDHkD...', '.........dHhDD..', '........dHhd....', '.......dHhd.....', '......dHhd......',
    '.....dHhd.......', '....dHhd........', '...dHhd.........', '..dHhd..........', '.dHhd...........', '.dhd............', '..d.............', '................',
  ],
};
for (const [tier, pal] of Object.entries(TIERS)) for (const [tool, rows] of Object.entries(TOOLS)) item(`${tier}_${tool}`, rows, { ...HANDLE, ...pal });
item('stick', [
  '................', '................', '.............dd.', '............dHhd', '...........dHhd.', '..........dHhd..', '.........dHhd...', '........dHhd....',
  '.......dHhd.....', '......dHhd......', '.....dHhd.......', '....dHhd........', '...dHhd.........', '..dHhd..........', '..dhd...........', '...d............',
], HANDLE);

// ── Materials ────────────────────────────────────────────────────────────────────────────────────
export const INGOT = [
  '................', '................', '................', '..........dddd..', '........ddWWWWd.', '......ddWWMMmmd.', '....ddWWMMmmmmd.', '..ddWWMMmmmmkkd.',
  '.dWWMMmmmmkkkd..', '.dMMmmmmkkkdd...', '.dmmmmkkkdd.....', '.dkkkkkdd.......', '..ddddd.........', '................', '................', '................',
];
item('iron_ingot', INGOT, { W: 0xffffff, M: 0xd8d8d8, m: 0xa8a8a8, k: 0x727272, d: 0x353535 });
item('gold_ingot', INGOT, { W: 0xffffb5, M: 0xfdf55f, m: 0xe9b115, k: 0xb07a0a, d: 0x4a3505 });
export const LUMP = [
  '................', '................', '.....dddd.......', '....dWMmmdd.....', '...dWMmmmmkd....', '..dMmmWmmkkkd...', '..dmmmmmkkmkd...', '.dMmmmmkkkkkkd..',
  '.dmmmkmmkkkkkd..', '.dmmkkkkkmkkkd..', '..dkkkkkkkkkd...', '..dkkmkkkkkd....', '...ddkkkkdd.....', '.....dddd.......', '................', '................',
];
item('coal', LUMP, { W: 0x5a5a5a, M: 0x444444, m: 0x2e2e2e, k: 0x1a1a1a, d: 0x080808 });
item('charcoal', LUMP, { W: 0x6a5a48, M: 0x4f4234, m: 0x372d22, k: 0x211a13, d: 0x0c0906 });
item('raw_iron', LUMP, { W: 0xf5dcc8, M: 0xd8af93, m: 0xb58a70, k: 0x8a6650, d: 0x4a3426 });
item('raw_gold', LUMP, { W: 0xfffbb0, M: 0xfcdf4b, m: 0xe0aa1e, k: 0xa9790c, d: 0x4a3505 });
item('flint', LUMP, { W: 0x6a6a6a, M: 0x4a4a4a, m: 0x333333, k: 0x202020, d: 0x0a0a0a });
item('clay_ball', LUMP, { W: 0xc4cad6, M: 0xa9afbb, m: 0x959bab, k: 0x7a8090, d: 0x4a4e5a });
item('brick', INGOT, { W: 0xd08a70, M: 0xb5604a, m: 0x96553f, k: 0x74402e, d: 0x3a1e14 });
item('book', [
  '................', '................', '...dddddddd.....', '..dRRRRRRRRd....', '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRrRRyyRRdw...', '..dRrRRyyRRdw...',
  '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRrRRRRRRdw...', '..dRRRRRRRRdw...', '..dddddddddww...', '...wwwwwwwww....', '................', '................',
], { R: 0x8e2f2a, r: 0x6a1e1a, d: 0x3a0e0c, w: 0xe8e4d4, y: 0xe6c21a });
item('diamond', [
  '................', '................', '.....dddddd.....', '....dMWWMMmd....', '...dMWWMMmmmd...', '..dMWWMMmmmkkd..', '..dMWMMmmmkkkd..', '..dMMMmmmkkkkd..',
  '..dmMmmmkkkkkd..', '...dmmmkkkkkd...', '....dmkkkkkd....', '.....dkkkkd.....', '......dkkd......', '.......dd.......', '................', '................',
], { W: 0xffffff, M: 0xa8fff5, m: 0x4aedd9, k: 0x1fae9c, d: 0x0e4a42 });
export const DUST = [
  '................', '................', '................', '................', '.......m........', '....m..Mm..k....', '...mMm.mk.mM....', '..kmMMmkmmMMk...',
  '..mMMmmMMmmMmk..', '.kmMmMMmmMMmmk..', '..kmmmMmkmmMk...', '...kkmmkmmkk....', '.....kk.kk......', '................', '................', '................',
];
item('redstone', DUST, { M: 0xff3a2a, m: 0xd01208, k: 0x7a0500 });
item('gunpowder', DUST, { M: 0x9a9a9a, m: 0x727272, k: 0x444444 });
item('lapis', LUMP, { W: 0x8fb2f5, M: 0x3a6fd0, m: 0x1c53a8, k: 0x0d3585, d: 0x061c4a });

// ── Food & drops ─────────────────────────────────────────────────────────────────────────────────
item('apple', [
  '................', '.........dd.....', '........dbd.....', '....ddd.bd.ddd..', '...dRRRdbdRRRRd.', '..dRWRRRRRRRRrd.', '..dRWRRRRRRRrrd.', '..dRRRRRRRRRrrd.',
  '..dRRRRRRRRrrrd.', '..dRRRRRRRrrrrd.', '..dRRRRRRrrrrrd.', '...dRRRRrrrrrd..', '...drRrrrrrrrd..', '....drrrddrrd...', '.....ddd..dd....', '................',
], { R: 0xe8261c, r: 0xa81410, W: 0xffb0a0, d: 0x4a0806, b: 0x5c4326 });
item('bread', [
  '................', '................', '................', '................', '....ddddddd.....', '..ddWMMMMMMdd...', '.dWMmMMmMMmMMd..', '.dMmMMmMMmMMmmd.',
  '.dmmmmmmmmmmmkd.', '.dmmmmmmmmmkkkd.', '..dkkkkkkkkkkd..', '...dddddddddd...', '................', '................', '................', '................',
], { W: 0xe8c070, M: 0xc99a3f, m: 0xa87a2a, k: 0x7e5a1c, d: 0x4a3410 });
item('wheat', [
  '................', '..........dM.M..', '.........MdMdM..', '........MdMdMd..', '.......MdMdMd...', '......MdMdMd.M..', '.....MdMdMd.Md..', '....mdMdMd.Md...',
  '...mmdMd.MdM....', '..gmmmd.dMd.....', '.gGgmm.mMd......', '..gGgmmmd.......', '...gGgmd........', '..gGgg..........', '.gGg............', '.gg.............',
], { M: 0xe3c45a, m: 0xc9a43c, d: 0x8f6b1c, g: 0x5a7a22, G: 0x86a83a });
item('wheat_seeds', [
  '................', '................', '................', '................', '.....g..........', '....gGg...g.....', '.....gd..gGg....', '..........gd....',
  '...g............', '..gGg...g.......', '...gd..gGg......', '........gd......', '................', '................', '................', '................',
], { g: 0x5aa02c, G: 0x9ad65a, d: 0x2c5a12 });
const MEAT = [
  '................', '................', '.......dddd.....', '.....ddWMMMdd...', '....dWMMmMMMMd..', '...dWMmMMMmMMd..', '..dMMMMMmMMMmd..', '..dMmMMMMMMmd...',
  '..dMMMMmMMmd....', '.dbdMMMMmdd.....', 'dbBbdmmdd.......', 'dbbbddd.........', '.dbd............', '..d.............', '................', '................',
];
const BONE = { b: 0xe8e4d4, B: 0xffffff };
item('porkchop', MEAT, { W: 0xffc0c0, M: 0xf08a8a, m: 0xd06a6a, d: 0x7a2a2a, ...BONE });
item('cooked_porkchop', MEAT, { W: 0xe8c898, M: 0xc99a5a, m: 0xa87a3a, d: 0x5a3a14, ...BONE });
item('beef', MEAT, { W: 0xf07a6a, M: 0xd0402f, m: 0xa82a1e, d: 0x5a100a, ...BONE });
item('steak', MEAT, { W: 0xb07a4a, M: 0x8a5a32, m: 0x6a4222, d: 0x3a2210, ...BONE });
item('chicken', MEAT, { W: 0xffe8d8, M: 0xf5c8b0, m: 0xdca890, d: 0x8a5a48, ...BONE });
item('cooked_chicken', MEAT, { W: 0xf0c078, M: 0xd09a4a, m: 0xb07a30, d: 0x6a4414, ...BONE });
item('mutton', MEAT, { W: 0xf09a8a, M: 0xd8604f, m: 0xb8443a, d: 0x6a1c14, ...BONE });
item('cooked_mutton', MEAT, { W: 0xb88a5a, M: 0x96683c, m: 0x784e2a, d: 0x402812, ...BONE });
item('rotten_flesh', MEAT, { W: 0xc87a4a, M: 0xa8502a, m: 0x7a5a2a, d: 0x3a2a10, b: 0x8a7a3a, B: 0xb0a050 });
item('leather', [
  '................', '................', '...dd....dd.....', '..dMMd..dMMd....', '..dMMMddMMMd....', '...dMMMMMMmd....', '...dMMMMMmmd....', '..dMMMMMMmmd....',
  '..dMMMMMmmmd....', '.dMMMMMmmmmmd...', '.dMMmdddmmmmd...', '.dmmd...dmmd....', '..dd.....dd.....', '................', '................', '................',
], { M: 0xc65c35, m: 0x9a4526, d: 0x4a1e0e });
item('feather', [
  '................', '...........ddd..', '.........ddWWd..', '.......ddWWWmd..', '......dWWWWmd...', '.....dWWWWmmd...', '....dWWmWmmd....', '....dWWmmmd.....',
  '...dWmWmmd......', '...dmWmmd.......', '..dkdddd........', '..dkd...........', '.dkd............', '.dd.............', '................', '................',
], { W: 0xffffff, m: 0xd0d0d0, k: 0x9a9a9a, d: 0x5a5a5a });
item('bone', [
  '................', '...........dd...', '..........dWWdd.', '..........dWWWd.', '.........dWWmd..', '........dWWmd...', '.......dWWmd....', '......dWWmd.....',
  '.....dWWmd......', '....dWWmd.......', '..ddWWmd........', '.dWWWmd.........', '.dmWWd..........', '..ddmd..........', '....d...........', '................',
], { W: 0xfcfcf0, m: 0xd8d4c0, d: 0x7a7868 });
item('string', [
  '................', '................', '..........WW....', '.........W..W...', '........m...W...', '.......W...m....', '......W...W.....', '.....m...W......',
  '....W...m.......', '...W...W........', '...m..W.........', '...W.m..........', '....W...........', '................', '................', '................',
], { W: 0xf4f4f4, m: 0xc0c0c0 });
const BUCKET = [
  '................', '................', '................', '..dddddddddddd..', '.dWMMMMMMMMMMmd.', '.dkFFFFFFFFFFkd.', '..dMFfFFFFfFmd..', '..dWMkkkkkkmmd..',
  '..dWMMMMmmmmmd..', '...dWMMMmmmmd...', '...dWMMMmmmmd...', '...dMMMmmmmkd...', '....dMMmmmkd....', '....ddddddd.....', '................', '................',
];
const TIN = { W: 0xffffff, M: 0xd0d0d0, m: 0xa0a0a0, k: 0x6a6a6a, d: 0x2e2e2e };
item('bucket', BUCKET, { ...TIN, F: 0x4a4a4a, f: 0x3a3a3a });
item('water_bucket', BUCKET, { ...TIN, F: 0x3f76e4, f: 0x7fa8ff });
item('lava_bucket', BUCKET, { ...TIN, F: 0xe8810f, f: 0xfce474 });
item('flint_and_steel', [
  '................', '................', '....dddd........', '...dWMMmd.......', '..dWMddMmd......', '..dMd..dmd......', '..dMd..dkd......', '..dmd...d.......',
  '..dmkd....ddd...', '...dkkd..dMmkd..', '....ddd.dMmmkd..', '........dmmkkd..', '.........dkkd...', '..........dd....', '................', '................',
], { ...TIN, });
item('shears', [
  '................', '..........d.....', '.........dWd....', '..d.....dWMd....', '.dWd...dWMd.....', '.dMWd.dWMd......', '..dMWdWMd.......', '...dMWMd........',
  '....dMmd........', '...dRdRd........', '..dRd.dRd.......', '.dRd...dRd......', '.dRd...dRd......', '..d.....d.......', '................', '................',
], { ...TIN, R: 0x8e2f2a });
def('oak_door_item', (t) => {
  t.fill(0, 0);
  t.rect(5, 1, 7, 14, 0x9f844d); t.rect(5, 1, 7, 1, 0x5c4326); t.rect(5, 14, 7, 1, 0x5c4326); t.rect(5, 1, 1, 14, 0x5c4326); t.rect(11, 1, 1, 14, 0x5c4326);
  t.rect(7, 3, 1, 2, 0x2a2a2a); t.rect(9, 3, 1, 2, 0x2a2a2a); t.rect(7, 6, 1, 2, 0x2a2a2a); t.rect(9, 6, 1, 2, 0x2a2a2a); t.rect(7, 10, 3, 3, 0x7e6237); t.set(10, 9, 0xd8d8d8);
});
def('bed_item', (t) => {
  t.fill(0, 0);
  t.rect(1, 7, 14, 3, 0xa82a26); t.rect(1, 7, 4, 3, 0xf0f0f0); t.rect(1, 7, 14, 1, 0xc83a34); t.rect(1, 7, 4, 1, 0xffffff);
  t.rect(1, 10, 14, 2, 0x9f844d); t.rect(1, 12, 2, 2, 0x7e6237); t.rect(13, 12, 2, 2, 0x7e6237); t.rect(0, 6, 1, 6, 0x7e6237);
});
def('sugar_cane_item', (t) => { t.copy(from('sugar_cane')); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (x < 6 || x > 9) t.clear(x, y); });
item('paper', [
  '................', '................', '....dddddddd....', '...dWWWWWWWWd...', '...dWWWWWWWmd...', '...dWWWWWWWmd...', '...dWWWWWWWmd...', '...dWWWWWWmmd...',
  '...dWWWWWWmmd...', '...dWWWWWmmmd...', '...dWWWmmmmmd...', '...dmmmmmmmd....', '....ddddddd.....', '................', '................', '................',
], { W: 0xffffff, m: 0xdcdcdc, d: 0x9a9a9a });
item('sugar', DUST, { M: 0xffffff, m: 0xe0e8f0, k: 0xb0b8c8 });

// ── Particles ────────────────────────────────────────────────────────────────────────────────────
for (let f = 0; f < 8; f++) {
  def(`p_smoke_${f}`, (t, s) => {
    t.fill(0xffffff, 0);
    const r = 5.5 - f * 0.6;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5) + (h(s, x >> 1, y >> 1) - 0.5) * 2.4;
      if (d < r && (f < 4 || h(s + f, x >> 1, y >> 1) > (f - 3) * 0.16)) t.set(x, y, sh(0xffffff, 0.8 + h(s, x >> 1, y >> 1) * 0.2));
    }
  });
}
def('p_flame', (t) => {
  t.fill(0, 0);
  sprite(t, ['...yy...', '..yWWy..', '.yWWWWy.', '.oyWWyo.', '.ooyyoo.', '..oooo..', '...rr...'], { W: 0xffffd0, y: 0xffd83a, o: 0xff9a14, r: 0xd04a08 }, 4, 4);
});
def('p_crit', (t) => { t.fill(0, 0); sprite(t, ['...W...', '...W...', '.W.W.W.', '..WWW..', 'WWWWWWW', '..WWW..', '.W.W.W.', '...W...'], { W: 0xffffff }, 4, 4); });
def('p_bubble', (t) => { t.fill(0, 0); sprite(t, ['.wwww.', 'wW...w', 'wW...w', 'w....w', 'w....w', '.wwww.'], { w: 0xbfe0ff, W: 0xffffff }, 5, 5); });
def('p_splash', (t) => { t.fill(0, 0); sprite(t, ['..w..', '..W..', '.wWw.', '.WWW.', '.wWw.'], { w: 0xdcecff, W: 0xffffff }, 5, 5); });
def('p_heart', (t) => { t.fill(0, 0); sprite(t, ['.rr.rr.', 'rRRrRRr', 'rRWRRRr', 'rRRRRRr', '.rRRRr.', '..rRr..', '...r...'], { r: 0xa81410, R: 0xff2a2a, W: 0xffb0b0 }, 4, 4); });
def('p_dot', (t) => { t.fill(0, 0); t.rect(6, 6, 4, 4, 0xffffff); });
// Enchanting-table glyphs (several runes picked at random) and the sword-sweep arc.
for (const [i, rows] of [['W.W', 'WWW', '.W.', '.W.'], ['WW.', 'W.W', 'WW.', 'W..'], ['.W.', 'WWW', 'W.W', 'W.W'], ['W..', 'WWW', '..W', 'WWW'], ['W.W', '.W.', 'W.W', 'W.W'], ['WWW', 'W..', 'WW.', 'W..']].entries())
  def(`p_glyph_${i}`, (t) => { t.fill(0, 0); (rows as string[]).forEach((r, y) => [...r].forEach((c, x) => { if (c === 'W') t.rect(5 + x * 2, 4 + y * 2, 2, 2, 0xffffff); })); });
def('p_sweep', (t) => { t.fill(0, 0); for (let x = 0; x < 16; x++) { const y = Math.round(9 - Math.sin((x / 15) * Math.PI) * 6); t.set(x, y, 0xffffff, 230); t.set(x, y + 1, 0xdcdcdc, 160); if (x > 2 && x < 13) t.set(x, y + 2, 0xbdbdbd, 90); } });
def('p_rain', (t) => { t.fill(0, 0); for (const [x, y0, len] of [[2, 0, 7], [6, 5, 9], [10, 1, 6], [13, 8, 8], [4, 11, 5], [9, 10, 6]]) for (let y = y0; y < y0 + len; y++) t.set(x, y & 15, 0xa8c4ff, y === y0 ? 110 : 170); });
def('p_snow', (t, s) => { t.fill(0, 0); for (let i = 0; i < 9; i++) { const x = Math.floor(h(s, i, 0) * 15), y = Math.floor(h(s, i, 1) * 15); t.set(x, y, 0xffffff, 230); if (i % 2) t.set(x + 1, y, 0xffffff, 230); } });

// ── HUD sprites (9×9, drawn straight to canvases by the UI) ──────────────────────────────────────
export type Sprite = { w: number; h: number; d: Uint8ClampedArray };
function hud(rows: string[], pal: Pal, keep?: (x: number, y: number, ch: string) => boolean): Sprite {
  const w = rows[0].length, hh = rows.length, d = new Uint8ClampedArray(w * hh * 4);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const c = pal[ch];
    if (c === undefined || (keep && !keep(x, y, ch))) return;
    const i = (y * w + x) * 4; d[i] = c >> 16; d[i + 1] = (c >> 8) & 255; d[i + 2] = c & 255; d[i + 3] = 255;
  }));
  return { w, h: hh, d };
}
const HEART = ['.dd...dd.', 'dRRd.dRRd', 'dRWRdRRRd', 'dRRRRRRRd', 'dRRRRRRrd', '.dRRRRrd.', '..dRRrd..', '...dRd...', '....d....'];
const FOOD = ['....ddd..', '...dMMMd.', '..dMWMmMd', '..dMMmMmd', '..dMmMmd.', '.ddmmmd..', 'dwwddd...', 'dwWd.....', '.dd......'];
const BUBBLE = ['..ddddd..', '.dWW...d.', 'dW.....bd', 'dW......d', 'd.......d', 'd.......d', 'db.....bd', '.d....bd.', '..ddddd..'];
const ARMOR = ['dd.ddd.dd', 'dMdMMMdMd', 'dMMMMMMmd', 'dMMMMMmmd', 'dMMMMMmmd', 'dMMMMmmmd', '.dMMmmmd.', '..dmmmd..', '...ddd...'];
const half = (x: number, _y: number, ch: string): boolean => ch === 'd' || x < 5;
export const HUD: Record<string, Sprite> = {
  heart_empty: hud(HEART, { d: 0x1a0a0a, R: 0x4a1414, r: 0x4a1414, W: 0x4a1414 }),
  heart_full: hud(HEART, { R: 0xff1a1a, r: 0xc00a0a, W: 0xffc8c8 }),
  heart_half: hud(HEART, { R: 0xff1a1a, r: 0xc00a0a, W: 0xffc8c8 }, half),
  heart_flash: hud(HEART, { d: 0xffffff, R: 0x4a1414, r: 0x4a1414, W: 0x4a1414 }),
  food_empty: hud(FOOD, { d: 0x1a120a, M: 0x3a2a1a, m: 0x3a2a1a, W: 0x3a2a1a, w: 0x3a2a1a }),
  food_full: hud(FOOD, { M: 0xb8703a, m: 0x8a4e22, W: 0xdc9a5a, w: 0xf0ead8 }),
  food_half: hud(FOOD, { M: 0xb8703a, m: 0x8a4e22, W: 0xdc9a5a, w: 0xf0ead8 }, (x) => x < 5),
  bubble: hud(BUBBLE, { d: 0x1c3a8a, W: 0xffffff, b: 0x7fa8ff, '.': 0 }, (_x, _y, ch) => ch !== '.'),
  bubble_pop: hud(['.........', '..d...d..', '.d.d.d.d.', '.........', '..d...d..', '.........', '.d.d.d.d.', '..d...d..', '.........'], { d: 0x7fa8ff }),
  armor: hud(ARMOR, { d: 0x1a1a1a, M: 0xe0e0e0, m: 0x9a9a9a }),
};
export function spriteFromTile(t: Tile): Sprite { return { w: 16, h: 16, d: t.d }; }

// Fishing equipment and the two additional raw fish use dedicated inventory sprites.
item('fishing_rod', ['.............dd.', '............dMd.', '...........dMdd.', '..........dMd.d.', '.........dMd..d.', '........dMd...d.', '.......dMd....d.', '......dMd.....d.', '.....dMd......d.', '....dMd.......d.', '...dMd.......ddd', '..dMd........dRd', '.dMd..........d.', '.dd.............'], { d: 0x392d24, M: 0xa5834d, R: 0xdd453d });
item('bowl', ['................', '................', '................', '................', '................', '..dddddddddddd..', '.dWWWWWWWWWWWWd.', '..dMMMMMMMMMMd..', '...dMmmmmmmMd...', '....dmmmmmmd....', '.....dddddd.....'], { d: 0x493024, W: 0xbb955d, M: 0x9b7247, m: 0x765033 });
item('tripwire_hook', ['................', '......dddd......', '.....dWWWMd.....', '.....dWMMMd.....', '.....dWMMMd.....', '......dMMd......', '......dWWddd....', '......dWWWWMd...', '.......ddddMd...', '..........dMd...', '..........ddd...'], { d: 0x403a32, W: 0xd4d3c7, M: 0x9b997d });
item('tropical_fish', ['................', '...........dd...', '......dddd.dOd..', '....ddOWOWdOOd..', '..ddOWOWOWOWd...', '.dOOOKOWOWOWd...', '..ddOWOWOWOWd...', '....ddOWOWdd....', '......dddd......'], { d: 0x71371b, O: 0xf69a35, W: 0xffecd2, K: 0x222829 });
item('pufferfish', ['................', '......d..d......', '.....dYddYd.....', '...ddYYYYYYdd...', '..dYWYYYYYYWYd..', '..dYYKYYYYKYYd..', '.dYYYYYYYYYYYYd.', '..dYWWWWWWWWYd..', '...ddWWWWWWdd...', '.....dYddYd.....', '......d..d......'], { d: 0x756039, Y: 0xe4ba55, W: 0xf5e7b3, K: 0x25302d });
