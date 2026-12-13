/**
 * Second texture bank: every wood family, the Nether, the End, cave biomes, oceans, villages,
 * crops, colours, machines. Same rules as textures.ts: 16×16, palettes + seeded noise, original art.
 */
import { def, from, sh, mix, h, vn, pick, Tile, sprite, planks, leaves, ore, cobble, blobRock, flat, metalBlock, sandstone, flower, sapling, mushroom, STONE, DIRT, GRASS, WOODS, STEM, type WoodPal } from './textures';
import { hashStr } from './noise';

type Pal = Record<string, number>;
const rgb = (c: number): [number, number, number] => [c >> 16, (c >> 8) & 255, c & 255];
/** Multiply a greyscale/base tile by a colour (used for the 16 dye variants). */
const tintTile = (src: Tile, t: Tile, col: number, strength = 1): void => {
  const [cr, cg, cb] = rgb(col);
  for (let i = 0; i < src.d.length; i += 4) {
    const l = (src.d[i] * 0.3 + src.d[i + 1] * 0.59 + src.d[i + 2] * 0.11) / 255;
    t.d[i] = Math.round(src.d[i] * (1 - strength) + cr * l * strength); t.d[i + 1] = Math.round(src.d[i + 1] * (1 - strength) + cg * l * strength); t.d[i + 2] = Math.round(src.d[i + 2] * (1 - strength) + cb * l * strength); t.d[i + 3] = src.d[i + 3];
  }
};
export const DYES: Record<string, number> = {
  white: 0xf9fffe, light_gray: 0x9d9d97, gray: 0x474f52, black: 0x1d1d21, brown: 0x835432, red: 0xb02e26, orange: 0xf9801d, yellow: 0xfed83d,
  lime: 0x80c71f, green: 0x5e7c16, cyan: 0x169c9c, light_blue: 0x3ab3da, blue: 0x3c44aa, purple: 0x8932b8, magenta: 0xc74ebd, pink: 0xf38baa,
};

// ── More wood families ───────────────────────────────────────────────────────────────────────────
const MORE_WOODS: Record<string, WoodPal> = {
  jungle: { plank: [0xb88764, 0xa87a5a, 0x9e6f4e, 0x8f6445, 0x6e4a31], bark: [0x4a3b1f, 0x544326, 0x5e4a2c, 0x6a5533, 0x7d6540], ring: [0xa87a5a, 0x8a6240] },
  dark_oak: { plank: [0x4f3218, 0x472c15, 0x432a14, 0x3d2612, 0x2c1a0c], bark: [0x2b1d0e, 0x352414, 0x3d2a18, 0x45301b, 0x513a22], ring: [0x472c15, 0x33200f] },
  mangrove: { plank: [0x7c3c33, 0x72362d, 0x6c3229, 0x632d25, 0x4b211b], bark: [0x4e3b2d, 0x574334, 0x5f4a39, 0x66503e, 0x735a46], ring: [0x72362d, 0x5a2a22] },
  cherry: { plank: [0xe5bdb5, 0xdcb0a8, 0xd6a89f, 0xcb9b92, 0xa97c74], bark: [0x2f1d1c, 0x3a2422, 0x442a28, 0x4a2e2c, 0x5a3836], ring: [0xdcb0a8, 0xb88d86] },
  pale_oak: { plank: [0xe6dede, 0xdcd4d4, 0xd4cccc, 0xc8c0c0, 0x9f9797], bark: [0x5b5556, 0x666061, 0x716b6c, 0x7a7475, 0x8a8485], ring: [0xdcd4d4, 0xb4acac] },
  crimson: { plank: [0x7e3a56, 0x74354f, 0x6c314a, 0x622c44, 0x4a2033], bark: [0x5f1f30, 0x6e2538, 0x7a2b41, 0x8a3b50, 0xa44a60], ring: [0x74354f, 0x52243a] },
  warped: { plank: { 0: 0x3a8e8c, 1: 0x348482, 2: 0x2f7a78, 3: 0x2a6f6d, 4: 0x1f5453 } as unknown as number[], bark: [0x2d6c70, 0x337a7d, 0x3a8a8c, 0x4a9c9a, 0x5aa9a3], ring: [0x348482, 0x256262] },
};
MORE_WOODS.warped.plank = [0x3a8e8c, 0x348482, 0x2f7a78, 0x2a6f6d, 0x1f5453];
for (const [name, pal] of Object.entries(MORE_WOODS)) {
  def(`${name}_planks`, (t, s) => planks(t, s, pal.plank));
  def(`${name}_log`, (t, s) => {
    if (name === 'crimson' || name === 'warped') {
      // Stems: vertical streaks with brighter veins.
      t.each((x, y) => { const v = vn(s, x, y, 8, 2) * 0.7 + h(s, x, y) * 0.3; const c = pick(pal.bark, v); return h(s + 3, x >> 1, y >> 2) < 0.12 ? pal.bark[4] : c; });
      for (let x = 1; x < 16; x += 5) for (let y = 0; y < 16; y++) if (h(s + 9, x, y) < 0.7) t.set(x, y, name === 'crimson' ? 0xc24a5a : 0x5ad0c0);
      return;
    }
    t.each((x, y) => { const v = vn(s, x, y, 8, 2) * 0.72 + h(s, x, y) * 0.28; return h(s + 3, x, y >> 2) < 0.07 ? pal.bark[0] : pick(pal.bark, v); });
    if (name === 'cherry') for (let i = 0; i < 6; i++) { const x0 = Math.floor(h(s, i, 60) * 16), y0 = Math.floor(h(s, i, 61) * 16); for (let k = 0; k < 3; k++) t.set((x0 + k) & 15, y0, 0x6b4a48); }
  });
  def(`${name}_log_top`, (t, s) => {
    t.each((x, y) => {
      const r = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (r > 7) return pick(pal.bark, 0.2 + h(s, x, y) * 0.6);
      if (r > 6) return sh(pal.ring[1], 0.86);
      return sh(Math.floor(r) % 2 === 0 ? pal.ring[0] : pal.ring[1], 0.95 + h(s, x, y) * 0.1);
    });
  });
}
leaves('jungle_leaves', [0x5a5a5a, 0x6c6c6c, 0x7f7f7f, 0x939393, 0xa6a6a6, 0xbababa], 0.26);
leaves('dark_oak_leaves', [0x4a4a4a, 0x5a5a5a, 0x6b6b6b, 0x7a7a7a, 0x8a8a8a], 0.22);
leaves('mangrove_leaves', [0x5c5c5c, 0x6e6e6e, 0x808080, 0x929292, 0xa4a4a4], 0.28);
leaves('azalea_leaves', [0x5f5f5f, 0x707070, 0x858585, 0x979797, 0xababab], 0.3);
def('cherry_leaves', (t, s) => {
  t.fill(0xeaa4c6, 0);
  t.each((x, y) => { const v = vn(s, x, y, 8, 8) * 0.6 + h(s, x, y) * 0.4; return v < 0.3 ? null : pick([0xd77fa8, 0xe28fb5, 0xeaa4c6, 0xf3b6d2, 0xf8c7dc, 0xffd9e8], (v - 0.3) / 0.7); });
});
def('pale_oak_leaves', (t, s) => {
  t.fill(0x8a8e8e, 0);
  t.each((x, y) => { const v = vn(s, x, y, 8, 8) * 0.6 + h(s, x, y) * 0.4; return v < 0.3 ? null : pick([0x6e7272, 0x7c8080, 0x8a8e8e, 0x999d9d, 0xa8abab, 0xb6b9b9], (v - 0.3) / 0.7); });
});
def('flowering_azalea_leaves', (t, s) => { t.copy(from('azalea_leaves')); for (let i = 0; i < 7; i++) { const x = Math.floor(h(s, i, 1) * 16), y = Math.floor(h(s, i, 2) * 16); if (t.a(x, y)) { t.set(x, y, 0xe96cb0); t.set((x + 1) & 15, y, 0xf5a3d0); } } });
sapling('jungle_sapling', [0x2f6b14, 0x48932a, 0x5fb23a], 0x5e4a2c);
sapling('dark_oak_sapling', [0x1f4a16, 0x2f6b22, 0x3d8a2e], 0x3d2a18);
sapling('cherry_sapling', [0xd77fa8, 0xeaa4c6, 0xf8c7dc], 0x4a2e2c);
sapling('pale_oak_sapling', [0x6e7272, 0x8a8e8e, 0xa8abab], 0x716b6c);
def('mangrove_propagule', (t) => { t.fill(0x5aa84a, 0); for (let y = 2; y < 14; y++) t.set(7, y, y < 6 ? 0x3e7a2e : 0x5aa84a); t.set(7, 14, 0x8a5a3a); t.set(8, 13, 0x8a5a3a); t.set(6, 4, 0x6cc45a); t.set(8, 7, 0x6cc45a); });
def('azalea', (t, s) => { t.fill(0x5a8a3a, 0); t.each((x, y) => { const d = Math.hypot(x - 7.5, (y - 7) * 1.2); return d < 6 - h(s, x, y) * 2 ? pick([0x4a7a2e, 0x5a9a3a, 0x6fb24a], h(s + 1, x, y)) : null; }); for (let y = 11; y < 16; y++) { t.set(7, y, 0x6b4e2c); t.set(8, y, 0x5a3f22); } });
def('flowering_azalea', (t, s) => { t.copy(from('azalea')); for (let i = 0; i < 6; i++) { const x = 3 + Math.floor(h(s, i, 1) * 10), y = 2 + Math.floor(h(s, i, 2) * 8); if (t.a(x, y)) t.set(x, y, 0xe96cb0); } });
def('crimson_fungus', (t) => { t.fill(0x8a2b3f, 0); sprite(t, ['..cCCc..', '.cCCCCc.', 'cCoCCoCc', 'ckkkkkkc', '...ss...', '...sS...', '...ss...', '...ss...'], { c: 0x8e2b3d, C: 0xb0394d, o: 0xe6a24a, k: 0x5a1a2a, s: 0x7a4a3a, S: 0x9a6a5a }, 4, 7); });
def('warped_fungus', (t) => { t.fill(0x3a8e8c, 0); sprite(t, ['..cCCc..', '.cCCCCc.', 'cCoCCoCc', 'ckkkkkkc', '...ss...', '...sS...', '...ss...', '...ss...'], { c: 0x2f7a78, C: 0x3fa29c, o: 0xe6833f, k: 0x1f5453, s: 0x4a7a6a, S: 0x6a9a8a }, 4, 7); });
def('crimson_roots', (t, s) => { t.fill(0xa0334a, 0); for (let x = 1; x < 16; x += 2) { const top = 5 + Math.floor(h(s, x, 0) * 8); for (let y = top; y < 16; y++) t.set(x + (y % 4 === 0 ? 1 : 0), y, pick([0x8a2b3f, 0xa0334a, 0xc44a5e], h(s, x, y))); } });
def('warped_roots', (t, s) => { t.fill(0x1aa0a0, 0); for (let x = 1; x < 16; x += 2) { const top = 5 + Math.floor(h(s, x, 0) * 8); for (let y = top; y < 16; y++) t.set(x + (y % 4 === 0 ? 1 : 0), y, pick([0x14837f, 0x1aa0a0, 0x2fc0b8], h(s, x, y))); } });
def('nether_sprouts', (t, s) => { t.fill(0x14b4a0, 0); for (let x = 2; x < 15; x += 3) { const top = 9 + Math.floor(h(s, x, 0) * 4); for (let y = top; y < 16; y++) t.set(x, y, 0x14b4a0); t.set(x + 1, top, 0x5ad8c8); } });
def('nether_wart_block', (t, s) => { t.each((x, y) => pick([0x6e0e0e, 0x7a1414, 0x8a1a1a, 0x961f1f, 0xa62828], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });
def('warped_wart_block', (t, s) => { t.each((x, y) => pick([0x167070, 0x1a7c7c, 0x1f8a8a, 0x249696, 0x2ca6a4], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });
def('shroomlight', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4; return pick([0xd97a2a, 0xe8922f, 0xf2a93a, 0xf7bf5a, 0xfcd98a, 0xfff0c0], v); }); });

// ── Soil & stone variants ────────────────────────────────────────────────────────────────────────
def('podzol_top', (t, s) => { t.each((x, y) => pick([0x4a3418, 0x5a3f1d, 0x6b4a22, 0x7a5628, 0x8a6530], vn(s, x, y, 8, 8) * 0.5 + h(s, x, y) * 0.5)); });
def('podzol_side', (t, s) => { t.copy(from('dirt')); for (let x = 0; x < 16; x++) { const d = 2 + Math.floor(h(s, x, 0) * 3); for (let y = 0; y < d; y++) t.set(x, y, pick([0x5a3f1d, 0x6b4a22, 0x7a5628], h(s, x, y))); } });
def('coarse_dirt', (t, s) => { t.each((x, y) => (h(s, x, y) < 0.3 ? pick([0x55514f, 0x6c6866, 0x7f7b79], h(s + 1, x, y)) : pick(DIRT, h(s, x, y) * 0.7 + vn(s, x, y, 8, 8) * 0.3))); });
def('rooted_dirt', (t, s) => { t.copy(from('dirt')); for (let i = 0; i < 10; i++) { const x = Math.floor(h(s, i, 1) * 16), y = Math.floor(h(s, i, 2) * 16); t.set(x, y, 0xa07a50); t.set(x, (y + 1) & 15, 0x8a6540); } });
def('mycelium_top', (t, s) => { t.each((x, y) => pick([0x6a5c6c, 0x76657a, 0x7e6c82, 0x8a778e, 0x95829a], vn(s, x, y, 8, 8) * 0.4 + h(s, x, y) * 0.6)); });
def('mycelium_side', (t, s) => { t.copy(from('dirt')); for (let x = 0; x < 16; x++) { const d = 2 + Math.floor(h(s, x, 0) * 3); for (let y = 0; y < d; y++) t.set(x, y, pick([0x6a5c6c, 0x7e6c82, 0x95829a], h(s, x, y))); } });
def('mud', (t, s) => { t.each((x, y) => pick([0x393640, 0x3f3b46, 0x44404b, 0x4a4652, 0x514d5a], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('dirt_path_top', (t, s) => { t.each((x, y) => pick([0x8a7240, 0x97804a, 0xa38a52, 0xad9459, 0xb89f63], vn(s, x, y, 8, 8) * 0.4 + h(s, x, y) * 0.6)); });
def('dirt_path_side', (t, s) => { t.copy(from('dirt')); for (let x = 0; x < 16; x++) { const d = 1 + Math.floor(h(s, x, 0) * 2); for (let y = 0; y < d; y++) t.set(x, y, 0x97804a); } });
def('packed_ice', (t, s) => { t.each((x, y) => pick([0x8db4e0, 0x98bde6, 0xa2c5ec, 0xabcbef, 0xb6d3f3], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('blue_ice', (t, s) => { t.each((x, y) => pick([0x6aa0e8, 0x74a8ec, 0x7eb0f0, 0x88b8f4, 0x94c0f8], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('powder_snow', (t, s) => { t.each((x, y) => pick([0xf4f8fa, 0xf8fbfc, 0xfbfdfd, 0xffffff], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('moss_block', (t, s) => { t.each((x, y) => pick([0x4a6a1f, 0x567a26, 0x5f862a, 0x68922f, 0x729e35], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });
def('calcite', (t, s) => { t.each((x, y) => pick([0xd0d1cb, 0xd9dad4, 0xdfe0db, 0xe4e5e0, 0xebece7], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('tuff', (t, s) => { t.each((x, y) => pick([0x5c5e55, 0x65675e, 0x6e7066, 0x75776d, 0x7e8074], vn(s, x, y, 4, 8) * 0.55 + h(s, x, y) * 0.45)); });
def('dripstone_block', (t, s) => { t.each((x, y) => pick([0x6b5444, 0x785f4d, 0x836856, 0x8c705d, 0x967966], vn(s, x, y, 8, 4) * 0.55 + h(s, x, y) * 0.45)); });
def('pointed_dripstone_down', (t) => { t.fill(0x836856, 0); for (let y = 0; y < 16; y++) { const w = Math.max(1, Math.round(5 - y * 0.33)); for (let x = 8 - Math.ceil(w / 2); x < 8 + Math.floor(w / 2) + (w % 2); x++) t.set(x, y, x === 8 - Math.ceil(w / 2) ? 0x6b5444 : 0x8c705d); } });
def('pointed_dripstone_up', (t) => { const d = from('pointed_dripstone_down'); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (d.a(x, 15 - y)) t.set(x, y, d.get(x, 15 - y)); else t.clear(x, y); });
def('sculk', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4; return v > 0.82 ? 0x2fd6e0 : pick([0x0b1a22, 0x0f2630, 0x12303b, 0x163a46], v); }); });
def('sculk_catalyst_top', (t, s) => { t.copy(from('sculk')); for (let i = 0; i < 8; i++) t.set(Math.floor(h(s, i, 1) * 16), Math.floor(h(s, i, 2) * 16), 0xe6f3f0); });
def('deepslate_top', (t, s) => { t.each((x, y) => pick([0x3d3d43, 0x48484e, 0x505056, 0x58585e], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('cobbled_deepslate', (t, s) => cobble(t, s, [0x44444a, 0x4d4d53, 0x55555b, 0x5e5e64], 0x2e2e33));
def('deepslate_bricks', (t, s) => { t.each((x, y) => { const row = y >> 3, ly = y & 7, lx = (x + row * 8) & 15, base = pick([0x44444a, 0x4d4d53, 0x55555b], h(s, x, y)); if (ly === 7 || lx === 15) return 0x2e2e33; if (ly === 0 || lx === 0) return sh(base, 1.2); return base; }); });
def('deepslate_tiles', (t, s) => { t.each((x, y) => { const ly = y & 7, lx = x & 7, base = pick([0x3e3e44, 0x46464c, 0x4e4e54], h(s, x, y)); if (ly === 7 || lx === 7) return 0x28282d; if (ly === 0 || lx === 0) return sh(base, 1.18); return base; }); });
def('polished_deepslate', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x34343a : pick([0x48484e, 0x4e4e54, 0x53535a], h(s, x, y)); }); });
def('smooth_stone', (t, s) => { t.each((x, y) => pick([0x9a9a9a, 0xa0a0a0, 0xa5a5a5, 0xaaaaaa], h(s, x, y) * 0.5 + vn(s, x, y, 4, 4) * 0.5)); });
def('smooth_stone_slab_side', (t) => { t.copy(from('smooth_stone')); t.rect(0, 7, 16, 1, 0x707070); t.rect(0, 8, 16, 1, 0xb8b8b8); });
def('cracked_stone_bricks', (t, s) => { t.copy(from('stone_bricks')); let x = 3, y = 1; for (let i = 0; i < 14; i++) { t.set(x & 15, y & 15, 0x3a3a3a); if (h(s, i, 0) < 0.5) x++; else y++; } });
def('mossy_stone_bricks', (t, s) => { t.copy(from('stone_bricks')); t.each((x, y) => (vn(s, x, y, 4, 4) + h(s, x, y) * 0.3 > 0.78 ? pick([0x4a6b2c, 0x5a7d34, 0x6b8f3e], h(s + 2, x, y)) : null)); });
def('chiseled_stone_bricks', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y), base = pick([0x6f6f6f, 0x787878, 0x7d7d7d], h(s, x, y)); if (e === 0) return 0x4f4f4f; if (e === 1) return sh(base, 1.2); if (e === 4 || e === 5) return e === 4 ? 0x4f4f4f : sh(base, 0.85); return base; }); });
def('stone_slab_side', (t) => { t.copy(from('stone')); });
def('smooth_sandstone', (t, s) => { t.each((x, y) => pick([0xd4c38b, 0xd8c890, 0xdfd3a2, 0xe3d8a8], h(s, x, y) * 0.6 + vn(s, x, y, 4, 4) * 0.4)); });
def('cut_sandstone', (t, s) => { t.each((x, y) => { const base = pick([0xd4c38b, 0xd8c890, 0xdfd3a2], h(s, x, y)); if (y === 0 || y === 15) return y === 0 ? 0xe6dcb0 : 0xb9a66a; if ((y === 7 || y === 8) && x % 8 !== 0) return y === 7 ? 0xb9a66a : 0xe6dcb0; return base; }); });
def('chiseled_sandstone', (t, s) => { t.copy(from('sandstone_side')); sprite(t, ['....dddddddd....', '...d.dd..dd.d...', '..d..d....d..d..', '..d.dd....dd.d..', '...dd.dddd.dd...', '....dd....dd....', '.....dddddd.....'], { d: 0xb08e4a }, 0, 4); void s; });
def('smooth_red_sandstone', (t, s) => { t.each((x, y) => pick([0xb5601d, 0xbb6520, 0xc46d24, 0xc9742a], h(s, x, y) * 0.6 + vn(s, x, y, 4, 4) * 0.4)); });
def('cut_red_sandstone', (t, s) => { t.each((x, y) => { const base = pick([0xb5601d, 0xbb6520, 0xc46d24], h(s, x, y)); if (y === 0 || y === 15) return y === 0 ? 0xcf7a2e : 0x9a4c14; if ((y === 7 || y === 8) && x % 8 !== 0) return y === 7 ? 0x9a4c14 : 0xcf7a2e; return base; }); });
def('quartz_block', (t, s) => { t.each((x, y) => pick([0xe6e1d9, 0xece7df, 0xf0ece5, 0xf4f0ea], h(s, x, y) * 0.5 + vn(s, x, y, 4, 4) * 0.5)); });
def('quartz_pillar', (t, s) => { t.each((x, y) => { const base = pick([0xe6e1d9, 0xece7df, 0xf0ece5], h(s, x, y)); return x === 0 || x === 15 ? 0xc9c2b8 : x === 1 || x === 14 ? 0xf8f5f0 : base; }); });
def('quartz_pillar_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0xc9c2b8 : e === 1 ? 0xf8f5f0 : pick([0xe6e1d9, 0xece7df, 0xf0ece5], h(s, x, y)); }); });
def('chiseled_quartz', (t, s) => { t.copy(from('quartz_block')); t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0xc9c2b8 : e === 1 ? 0xf8f5f0 : e === 4 ? 0xc9c2b8 : e === 5 ? 0xd9d2c8 : null; }); void s; });
def('bone_block_side', (t, s) => { t.each((x, y) => { const base = pick([0xd1cdb2, 0xd9d5bb, 0xe1dec4, 0xe8e5cc], h(s, x, y)); return y === 2 || y === 13 ? 0xb3ae95 : y === 0 || y === 15 ? 0xc5c0a6 : base; }); });
def('bone_block_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0xb3ae95 : e === 3 ? 0xc5c0a6 : pick([0xd1cdb2, 0xd9d5bb, 0xe1dec4], h(s, x, y)); }); });
def('hay_side', (t, s) => { t.each((x, y) => { const base = pick([0xb08a1e, 0xc29a26, 0xd0a82c, 0xdcb43a], h(s, x >> 1, y)); return y === 4 || y === 11 ? 0x6a4e14 : y === 5 || y === 12 ? 0x8a6a1a : base; }); });
def('hay_top', (t, s) => { t.each((x, y) => { const r = Math.hypot(x - 7.5, y - 7.5); return Math.floor(r) % 2 ? pick([0xb08a1e, 0xc29a26], h(s, x, y)) : pick([0xd0a82c, 0xdcb43a], h(s, x, y)); }); });
def('melon_side', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 8) + h(s, x, y) * 0.3; return pick([0x5f8f2e, 0x6fa03a, 0x7fb045, 0x8fc050, 0xa0cf60], v * 0.7); }); for (let x = 0; x < 16; x += 4) for (let y = 0; y < 16; y++) if (h(s, x, y) < 0.7) t.set(x + ((y >> 2) & 1), y, 0x4a7a22); });
def('melon_top', (t, s) => { t.copy(from('melon_side')); for (let x = 6; x < 10; x++) for (let y = 6; y < 10; y++) t.set(x, y, 0xcfd978); void s; });
def('cocoa_2', (t) => { t.fill(0xa0522d, 0); sprite(t, ['..bb..', '.bBBb.', 'bBBBBb', 'bBBBBb', 'bBBBBb', 'bBBBBb', 'bBBBBb', '.bbbb.'], { b: 0x6b3416, B: 0xa0522d }, 5, 5); t.rect(7, 2, 2, 3, 0x4a7a22); });
def('bamboo_stalk', (t, s) => { t.fill(0x5aa02c, 0); for (let y = 0; y < 16; y++) { const node = y % 6 === 2; t.set(6, y, node ? 0x4a8a22 : 0x6fb33a); t.set(7, y, node ? 0x3f7a1c : 0x8acf4a); t.set(8, y, node ? 0x4a8a22 : 0x6fb33a); } void s; });
def('bamboo_leaves', (t, s) => { t.fill(0x5aa02c, 0); for (let i = 0; i < 7; i++) { const x0 = Math.floor(h(s, i, 1) * 10), y0 = 2 + Math.floor(h(s, i, 2) * 10), dir = h(s, i, 3) < 0.5 ? 1 : -1; for (let k = 0; k < 6; k++) { t.set(x0 + 3 + k * dir, y0 + (k >> 1), 0x6fb33a); } } });
def('kelp', (t, s) => { t.fill(0x3f7a1c, 0); for (let y = 0; y < 16; y++) { const sx = 7 + Math.round(Math.sin(y * 0.8) * 1.5); t.set(sx, y, 0x3f7a1c); t.set(sx + 1, y, 0x4a8a22); if (y % 3 === 0) { t.set(sx - 2, y, 0x5a9a2c); t.set(sx - 1, y, 0x5a9a2c); t.set(sx + 2, y, 0x5a9a2c); t.set(sx + 3, y + 1, 0x5a9a2c); } } void s; });
def('kelp_top', (t) => { t.copy(from('kelp')); for (let y = 0; y < 5; y++) for (let x = 0; x < 16; x++) t.clear(x, y); t.set(7, 5, 0x7ab84a); t.set(8, 5, 0x7ab84a); });
def('seagrass', (t, s) => { t.fill(0x3f7a1c, 0); for (let x = 1; x < 16; x += 3) { const top = 3 + Math.floor(h(s, x, 0) * 6); for (let y = top; y < 16; y++) t.set(x + (y < top + 4 ? 1 : 0), y, pick([0x2f6a1c, 0x3f7a1c, 0x4f9a2c], h(s, x, y))); } });
def('sea_pickle', (t) => { t.fill(0x5a7a3a, 0); sprite(t, ['.gg.', 'gGGg', 'gGGg', 'gGGg', 'gggg'], { g: 0x5a7a3a, G: 0x7a9a4a }, 6, 11); t.set(7, 10, 0xd8f0a0); });
def('vine', (t, s) => { t.fill(0x4a7a2a, 0); for (let x = 1; x < 16; x += 3) { const len = 10 + Math.floor(h(s, x, 0) * 6); for (let y = 0; y < len; y++) { t.set(x + (y % 5 === 0 ? 1 : 0), y, pick([0x3f6a22, 0x4a7a2a, 0x5a8a36], h(s, x, y))); if (y % 4 === 1) { t.set(x - 1, y, 0x5a8a36); t.set(x + 1, y + 1, 0x5a8a36); } } } });
def('weeping_vines', (t, s) => { t.fill(0x8a1a2a, 0); for (let x = 2; x < 16; x += 4) { const len = 9 + Math.floor(h(s, x, 0) * 7); for (let y = 0; y < len; y++) { t.set(x, y, pick([0x6a1222, 0x8a1a2a, 0xa82838], h(s, x, y))); if (y % 3 === 2) t.set(x + 1, y, 0xc43a4a); } } });
def('twisting_vines', (t, s) => { t.fill(0x148a8a, 0); for (let x = 2; x < 16; x += 4) { const top = 2 + Math.floor(h(s, x, 0) * 5); for (let y = top; y < 16; y++) { t.set(x + (y % 4 < 2 ? 0 : 1), y, pick([0x0f6a6a, 0x148a8a, 0x1aa8a0], h(s, x, y))); if (y % 3 === 0) t.set(x - 1, y, 0x2ac8b8); } } });
def('cave_vines', (t, s) => { t.copy(from('vine')); void s; });
def('cave_vines_berries', (t, s) => { t.copy(from('vine')); for (let i = 0; i < 5; i++) { const x = Math.floor(h(s, i, 1) * 15), y = 2 + Math.floor(h(s, i, 2) * 12); if (t.a(x, y)) { t.set(x, y, 0xf9b23a); t.set(x + 1, y, 0xffd24a); } } });
def('hanging_roots', (t, s) => { t.fill(0xa07a50, 0); for (let x = 2; x < 16; x += 3) { const len = 6 + Math.floor(h(s, x, 0) * 8); for (let y = 0; y < len; y++) t.set(x + (y % 5 === 3 ? 1 : 0), y, pick([0x8a6540, 0xa07a50, 0xb58c5c], h(s, x, y))); } });
def('glow_lichen', (t, s) => { t.fill(0x6ea09a, 0); t.each((x, y) => (vn(s, x, y, 4, 4) + h(s, x, y) * 0.4 > 0.78 ? pick([0x5a8a86, 0x6ea09a, 0x86b8b0, 0xa8d4cc], h(s + 1, x, y)) : null)); });
def('spore_blossom', (t) => { t.fill(0xe9719f, 0); sprite(t, ['...pPp...', '..pPPPp..', '.pPPgPPp.', 'pPPgggPPp', '.pPPgPPp.', '..pPPPp..', '...pPp...'], { p: 0xd45a8a, P: 0xe9719f, g: 0x6fb24a }, 3, 3); });
def('pink_petals', (t, s) => { t.fill(0xf3b6d2, 0); for (let i = 0; i < 4; i++) { const x = 1 + Math.floor(h(s, i, 1) * 10), y = 1 + Math.floor(h(s, i, 2) * 10); sprite(t, ['.pp.', 'pPPp', 'pPPp', '.pp.'], { p: 0xe28fb5, P: 0xf8c7dc }, x, y); t.set(x + 1, y + 1, 0xfff0a0); } });
def('sweet_berry_bush_0', (t, s) => { t.fill(0x4a8a2e, 0); t.each((x, y) => { const d = Math.hypot(x - 7.5, (y - 10) * 1.5); return d < 4 - h(s, x, y) * 1.5 ? pick([0x3f7a22, 0x4a8a2e, 0x5a9a3a], h(s + 1, x, y)) : null; }); });
def('sweet_berry_bush_1', (t, s) => { t.fill(0x4a8a2e, 0); t.each((x, y) => { const d = Math.hypot(x - 7.5, (y - 8) * 1.3); return d < 6 - h(s, x, y) * 2 ? pick([0x3f7a22, 0x4a8a2e, 0x5a9a3a], h(s + 1, x, y)) : null; }); });
def('sweet_berry_bush_2', (t, s) => { t.copy(from('sweet_berry_bush_1')); for (let i = 0; i < 4; i++) { const x = 3 + Math.floor(h(s, i, 1) * 10), y = 5 + Math.floor(h(s, i, 2) * 8); if (t.a(x, y)) t.set(x, y, 0xd8422a); } });
def('sweet_berry_bush_3', (t, s) => { t.copy(from('sweet_berry_bush_1')); for (let i = 0; i < 8; i++) { const x = 2 + Math.floor(h(s, i, 1) * 12), y = 4 + Math.floor(h(s, i, 2) * 9); if (t.a(x, y)) { t.set(x, y, 0xd8422a); t.set(x + 1, y, 0xf25a3a); } } });
for (const [name, pal, head] of [['sunflower', { y: 0xf2c81a, Y: 0xffec4f, o: 0x5a3a12 }, ['.yYYYYy.', 'yYooooYy', 'YoooooooY'.slice(0, 8), 'YoooooooY'.slice(0, 8), 'yYooooYy', '.yYYYYy.']], ['lilac', { y: 0xc98acb, Y: 0xe3a7e6, o: 0xb272b4 }, ['..yY..', '.yYYy.', 'yYoYYy', '.yYYy.', '..yo..']], ['rose_bush', { y: 0xd02020, Y: 0xee3a3a, o: 0x8a1010 }, ['.yY..yY.', 'yYYy.YYy', '.yy..yy.', '..yY.yY.', '.yYYyYYy']], ['peony', { y: 0xe69ab8, Y: 0xf5c0d4, o: 0xd47aa0 }, ['..yYy...', '.yYYYy..', 'yYoYYYy.', '.yYYYy..', '..yyy.yY']]] as [string, Pal, string[]][]) {
  def(`${name}_top`, (t) => { t.fill(0x3f7a1c, 0); for (let y = 10; y < 16; y++) t.set(7, y, STEM.g); sprite(t, head, pal, 8 - Math.floor(head[0].length / 2), 10 - head.length); if (name === 'sunflower') { for (let y = 6; y < 16; y++) t.set(7, y, STEM.g); } });
  def(`${name}_bottom`, (t, s) => { t.fill(0x3f7a1c, 0); for (let y = 0; y < 16; y++) t.set(7, y, y % 3 ? STEM.g : STEM.d); for (let i = 0; i < 6; i++) { const x = 2 + Math.floor(h(s, i, 1) * 11), y = 2 + Math.floor(h(s, i, 2) * 12); sprite(t, ['.G', 'Gg'], STEM, x, y); } });
}
def('tall_grass_top', (t, s) => { t.fill(0x979797, 0); for (let x = 0; x < 16; x += 2) { const top = 2 + Math.floor(h(s, x, 1) * 8); for (let y = top; y < 16; y++) t.set(x + (y < top + 2 ? 1 : 0), y, pick([0xc6c6c6, 0xb0b0b0, 0x9c9c9c, 0x868686], (y - top) / 14)); } });
def('tall_grass_bottom', (t, s) => { t.copy(from('tall_grass')); void s; });
def('large_fern_top', (t) => { t.copy(from('fern')); });
def('large_fern_bottom', (t, s) => { t.fill(0x8a8a8a, 0); for (let y = 0; y < 16; y++) { const w = 6 + (y % 2); for (let x = 8 - w; x < 8 + w; x++) if ((x + y) % 2 === 0 || Math.abs(x - 7.5) < 1) t.set(x, y, pick([0xbcbcbc, 0xa2a2a2, 0x8a8a8a], Math.abs(x - 7.5) / 8 + h(s, x, y) * 0.3)); } });
flower('blue_orchid', ['.bB.', 'bBwB', '.Bb.'], { b: 0x2a9ad0, B: 0x4ab8e8, w: 0xf0f8ff }, 8);
flower('azure_bluet', ['w.w', 'wyw', 'w.w'], { w: 0xf0f0f0, y: 0xf2c81a }, 10);
flower('lily_of_the_valley', ['w..w', '.ww.', 'w..w'], { w: 0xffffff }, 9);
flower('wither_rose', ['.kK.', 'kKKk', '.kk.'], { k: 0x1a1a1a, K: 0x2e2e2e }, 9);
flower('torchflower', ['.oO.', 'oOYo', '.oo.'], { o: 0xe07a1a, O: 0xf79a2a, Y: 0xffe060 }, 9);
for (const [name, pal] of [['red_tulip', 0xd02020], ['white_tulip', 0xf4f4f4], ['pink_tulip', 0xf0a0c0]] as [string, number][]) flower(name, ['o.o', 'oOo', 'oOo', '.o.'], { o: pal, O: sh(pal, 1.15) }, 9);
for (const stage of [0, 1, 2, 3]) {
  def(`carrots_${stage}`, (t, s) => { t.fill(0x3f8a1c, 0); const hgt = 4 + stage * 3; for (const x0 of [2, 6, 10, 13]) { const top = 16 - hgt - Math.floor(h(s, x0, 0) * 2); for (let y = top; y < 16; y++) { t.set(x0, y, 0x3f8a1c); if (y % 2 === 0) { t.set(x0 - 1, y, 0x5aa82c); t.set(x0 + 1, y + 1, 0x5aa82c); } } if (stage === 3) { t.set(x0, 15, 0xe8821a); t.set(x0, 14, 0xf09a2a); } } });
  def(`potatoes_${stage}`, (t, s) => { t.fill(0x3f8a1c, 0); const hgt = 3 + stage * 3; for (const x0 of [3, 8, 12]) { const top = 16 - hgt - Math.floor(h(s, x0, 0) * 2); for (let y = top; y < 16; y++) { t.set(x0, y, 0x3f7a1c); t.set(x0 + 1, y - 1, 0x5aa82c); t.set(x0 - 1, y - 1, 0x5aa82c); } if (stage === 3) { t.set(x0, 14, 0xd8b068); t.set(x0 + 1, 15, 0xd8b068); } } });
  def(`beetroots_${stage}`, (t, s) => { t.fill(0x3f8a1c, 0); const hgt = 3 + stage * 2; for (const x0 of [2, 6, 10, 13]) { const top = 16 - hgt - Math.floor(h(s, x0, 0) * 2); for (let y = top; y < 16; y++) { t.set(x0, y, stage === 3 ? 0x8a2a4a : 0x3f8a1c); t.set(x0 + 1, y, 0x5aa82c); } if (stage === 3) { t.set(x0, 15, 0xa0204a); t.set(x0 + 1, 15, 0xc02a5a); } } });
}
def('nether_wart_0', (t) => { t.fill(0x8a1a1a, 0); for (const x of [3, 8, 12]) { t.set(x, 13, 0x8a1a1a); t.set(x, 14, 0xa82828); t.set(x + 1, 14, 0x8a1a1a); t.set(x, 15, 0x6a0e0e); } });
def('nether_wart_1', (t) => { t.fill(0x8a1a1a, 0); for (const x of [2, 7, 12]) { for (let y = 10; y < 16; y++) t.set(x, y, 0x8a1a1a); t.set(x + 1, 11, 0xa82828); t.set(x - 1, 12, 0xa82828); t.set(x + 1, 14, 0xa82828); t.set(x, 9, 0xc43a3a); } });
def('nether_wart_2', (t) => { t.fill(0x8a1a1a, 0); for (const x of [2, 7, 12]) { for (let y = 6; y < 16; y++) { t.set(x, y, 0x8a1a1a); if (y % 3 === 0) { t.set(x - 1, y, 0xa82828); t.set(x + 1, y, 0xa82828); } } t.set(x, 5, 0xc43a3a); t.set(x + 1, 6, 0xd84a4a); t.set(x - 1, 7, 0xd84a4a); } });

// ── Nether ───────────────────────────────────────────────────────────────────────────────────────
def('netherrack', (t, s) => { t.each((x, y) => pick([0x5a1c1c, 0x6a2222, 0x722727, 0x7a2b2b, 0x863333, 0x6e2424], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });
def('soul_sand', (t, s) => { t.each((x, y) => pick([0x3d2e24, 0x47362a, 0x4f3d30, 0x574434, 0x5e4a39], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); for (const [x, y] of [[3, 4], [10, 9], [6, 12]]) { t.set(x, y, 0x241b15); t.set(x + 2, y, 0x241b15); t.set(x, y + 2, 0x241b15); t.set(x + 1, y + 2, 0x241b15); t.set(x + 2, y + 2, 0x241b15); } });
def('soul_soil', (t, s) => { t.each((x, y) => pick([0x3a2b22, 0x443329, 0x4c3a2f, 0x544034, 0x5a4639], vn(s, x, y, 8, 8) * 0.4 + h(s, x, y) * 0.6)); });
def('basalt_side', (t, s) => { t.each((x, y) => { const base = pick([0x434349, 0x4a4a50, 0x505057, 0x56565c], h(s, x >> 1, y)); return x % 4 === 0 ? sh(base, 0.78) : x % 4 === 2 ? sh(base, 1.1) : base; }); });
def('basalt_top', (t, s) => { t.each((x, y) => { const base = pick([0x4a4a50, 0x505057, 0x56565c], h(s, x, y)); return (x % 4 === 0 || y % 4 === 0) ? sh(base, 0.78) : (x % 4 === 1 && y % 4 === 1) ? sh(base, 1.12) : base; }); });
def('polished_basalt_side', (t, s) => { t.each((x, y) => { const base = pick([0x56565c, 0x5c5c62, 0x626268], h(s, x, y)); return x === 0 || x === 15 ? 0x3e3e44 : x === 7 ? 0x4a4a50 : base; }); });
def('polished_basalt_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x3e3e44 : e === 4 ? 0x4a4a50 : pick([0x56565c, 0x5c5c62, 0x626268], h(s, x, y)); }); });
def('blackstone', (t, s) => { t.each((x, y) => pick([0x1e1b22, 0x25222a, 0x2b2831, 0x322e38, 0x3a3540], vn(s, x, y, 4, 8) * 0.55 + h(s, x, y) * 0.45)); });
def('blackstone_top', (t, s) => { t.each((x, y) => pick([0x25222a, 0x2b2831, 0x322e38], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4)); });
def('polished_blackstone_bricks', (t, s) => { t.each((x, y) => { const row = y >> 2, ly = y & 3, lx = (x + (row & 1) * 4) & 7, base = pick([0x2b2831, 0x322e38, 0x3a3540], h(s, x, y)); if (ly === 3 || lx === 7) return 0x15131a; if (ly === 0 || lx === 0) return sh(base, 1.25); return base; }); });
def('gilded_blackstone', (t, s) => { t.copy(from('blackstone')); for (let i = 0; i < 9; i++) { const x = Math.floor(h(s, i, 1) * 15), y = Math.floor(h(s, i, 2) * 15); t.set(x, y, 0xf6d85a); t.set(x + 1, y, 0xd9a827); if (i % 2) t.set(x, y + 1, 0xb8861a); } });
def('nether_bricks', (t, s) => { t.each((x, y) => { const row = y >> 2, ly = y & 3, lx = (x + (row & 1) * 4) & 7, base = pick([0x2d161a, 0x33191d, 0x3a1d21, 0x412125], h(s, x, y)); if (ly === 3 || lx === 7) return 0x1b0d10; if (ly === 0) return sh(base, 1.2); return base; }); });
def('red_nether_bricks', (t, s) => { t.each((x, y) => { const row = y >> 2, ly = y & 3, lx = (x + (row & 1) * 4) & 7, base = pick([0x4a0f12, 0x561316, 0x621619, 0x6e1a1d], h(s, x, y)); if (ly === 3 || lx === 7) return 0x2e080a; if (ly === 0) return sh(base, 1.2); return base; }); });
def('cracked_nether_bricks', (t, s) => { t.copy(from('nether_bricks')); let x = 2, y = 2; for (let i = 0; i < 13; i++) { t.set(x & 15, y & 15, 0x120709); if (h(s, i, 0) < 0.5) x++; else y++; } });
def('nether_quartz_ore', (t) => { t.copy(from('netherrack')); for (const [nx, ny, rows] of [[2, 2, ['.ab', 'abc', 'bc.']], [9, 1, ['ab.', 'bbc']], [5, 7, ['.ab', 'abbc', '.bc.']], [12, 8, ['ab', 'bc']], [1, 11, ['ab.', 'bcc']], [8, 12, ['.ab', 'abc']]] as [number, number, string[]][]) rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') t.set(nx + i, ny + j, ch === 'a' ? 0xf3ece6 : ch === 'b' ? 0xe0d4cc : 0xb8a9a0); })); });
def('nether_gold_ore', (t) => { t.copy(from('netherrack')); for (const [nx, ny] of [[2, 3], [9, 2], [5, 8], [12, 9], [2, 12], [8, 13]]) { t.set(nx, ny, 0xfcdf4b); t.set(nx + 1, ny, 0xd49a1a); t.set(nx, ny + 1, 0xd49a1a); t.set(nx + 1, ny + 1, 0xfcdf4b); } });
def('ancient_debris_side', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4; return pick([0x5e4038, 0x6a4a40, 0x76554a, 0x806054, 0x8a6a5c], v); }); for (const [x, y] of [[3, 3], [10, 5], [6, 10], [12, 12]]) { t.set(x, y, 0x3d2a24); t.set(x + 1, y, 0x3d2a24); t.set(x, y + 1, 0x3d2a24); } });
def('ancient_debris_top', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4; return pick([0x5e4038, 0x6a4a40, 0x76554a, 0x806054], v); }); t.each((x, y) => (Math.abs(x - y) < 1 || Math.abs(x + y - 15) < 1 ? 0x4a332c : null)); });
def('magma', (t, s) => { t.each((x, y) => { const v = Math.abs(vn(s, x, y, 4, 4) - vn(s + 1, x, y, 4, 4)); return v < 0.1 ? pick([0xf7b02a, 0xfce474], v * 10) : v < 0.2 ? 0xe8810f : pick([0x3a1a14, 0x4a2219, 0x5a2a1e], h(s, x, y)); }); });
def('crimson_nylium', (t, s) => { t.each((x, y) => pick([0x7a1f36, 0x8a2540, 0x962b48, 0xa23250, 0xb13a5a], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });
def('crimson_nylium_side', (t, s) => { t.copy(from('netherrack')); for (let x = 0; x < 16; x++) { const d = 2 + Math.floor(h(s, x, 0) * 3); for (let y = 0; y < d; y++) t.set(x, y, pick([0x7a1f36, 0x962b48, 0xb13a5a], h(s, x, y))); } });
def('warped_nylium', (t, s) => { t.each((x, y) => pick([0x1f6a6a, 0x247878, 0x2a8686, 0x2f9290, 0x389e9a], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });
def('warped_nylium_side', (t, s) => { t.copy(from('netherrack')); for (let x = 0; x < 16; x++) { const d = 2 + Math.floor(h(s, x, 0) * 3); for (let y = 0; y < d; y++) t.set(x, y, pick([0x1f6a6a, 0x2a8686, 0x389e9a], h(s, x, y))); } });
def('crying_obsidian', (t, s) => { t.copy(from('obsidian')); t.each((x, y) => (vn(s, x, y, 4, 4) + h(s, x, y) * 0.3 > 0.82 ? pick([0x5a2ab8, 0x7a3ad8, 0x9a5af0], h(s + 1, x, y)) : null)); });
def('lodestone_side', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x5a5a60 : e === 1 ? 0x8a8a90 : pick([0x6e6e74, 0x747479, 0x7a7a80], h(s, x, y)); }); });
def('respawn_anchor_top', (t, s) => { t.copy(from('crying_obsidian')); void s; });
def('nether_portal_base', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4; return pick([0x3e1a7a, 0x4f2496, 0x5f2db0, 0x7a3ac8, 0x9a52e0, 0xb86cf0], v); }, 200); });
for (let f = 0; f < 8; f++) def(`nether_portal_${f}`, (t) => { const s = 7001; t.each((x, y) => { const a = vn(s, x + f * 2, y, 4, 4), b = vn(s + 1, x, y - f * 2, 4, 4), v = Math.abs(a - b) * 1.6 + vn(s + 2, x, y, 8, 8) * 0.3; return pick([0x2a0f5a, 0x3e1a7a, 0x4f2496, 0x5f2db0, 0x7a3ac8, 0x9a52e0, 0xc484ff], v); }, 210); });
for (let f = 0; f < 8; f++) def(`end_portal_${f}`, (t) => { const s = 7101; t.each((x, y) => { const v = h(s, (x + f) & 15, y), w = h(s + 1, x, (y + f * 2) & 15); return v > 0.93 ? 0x9ad0c8 : w > 0.95 ? 0x5a9a8a : pick([0x02050a, 0x05090f, 0x070d16, 0x0a1220], vn(s + 2, x + f, y, 4, 4)); }); });
def('end_portal_frame_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y), base = pick([0x3a6a56, 0x427a62, 0x4a8a6c], h(s, x, y)); return e === 0 ? 0x2a4a3c : e === 3 ? 0x5a9a7c : e > 3 ? 0x2e5244 : base; }); });
def('end_portal_frame_side', (t, s) => { t.each((x, y) => { const base = pick([0x3a6a56, 0x427a62, 0x4a8a6c], h(s, x, y)); if (y < 3) return y === 2 ? 0x2a4a3c : 0x5a9a7c; if (y > 12) return 0xd9d9a8; return x % 4 === 0 ? sh(base, 0.8) : base; }); });
def('end_portal_frame_eye', (t) => { t.copy(from('end_portal_frame_top')); t.rect(4, 4, 8, 8, 0x1a6a5a); t.rect(5, 5, 6, 6, 0x2a8a70); t.rect(6, 6, 4, 4, 0x0a2a24); t.rect(7, 7, 2, 2, 0x6adac0); });
def('end_stone', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 8, 8) * 0.45 + h(s, x, y) * 0.55; return pick([0xc8c99a, 0xd3d4a2, 0xdbdca8, 0xe0e1ae, 0xe6e7b5, 0xd8d9a6], v); }); for (let i = 0; i < 6; i++) { const x = Math.floor(h(s, i, 1) * 15), y = Math.floor(h(s, i, 2) * 15); t.set(x, y, 0xa8a97e); t.set(x + 1, y, 0xb4b588); } });
def('end_stone_bricks', (t, s) => { t.each((x, y) => { const row = y >> 3, ly = y & 7, lx = (x + row * 8) & 15, base = pick([0xd3d4a2, 0xdbdca8, 0xe0e1ae], h(s, x, y)); if (ly === 7 || lx === 15) return 0xa8a97e; if (ly === 0 || lx === 0) return 0xeeefc0; return base; }); });
def('purpur_block', (t, s) => { t.each((x, y) => { const base = pick([0xa279a2, 0xa97fa9, 0xb088b0, 0xb690b6], h(s, x, y)); const lx = x & 7, ly = y & 7; if (lx === 7 || ly === 7) return 0x8a608a; if (lx === 0 || ly === 0) return 0xc4a0c4; return base; }); });
def('purpur_pillar', (t, s) => { t.each((x, y) => { const base = pick([0xa279a2, 0xa97fa9, 0xb088b0], h(s, x, y)); return x === 0 || x === 15 ? 0x8a608a : x === 1 || x === 14 ? 0xc4a0c4 : base; }); });
def('purpur_pillar_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x8a608a : e === 1 ? 0xc4a0c4 : pick([0xa279a2, 0xa97fa9, 0xb088b0], h(s, x, y)); }); });
def('end_rod', (t) => { t.fill(0xf0e6f8, 0); for (let y = 0; y < 16; y++) { t.set(7, y, 0xf4ecfc); t.set(8, y, 0xe0d4ec); } t.rect(6, 12, 4, 4, 0xc8b8d8); t.rect(7, 13, 2, 2, 0xa890c0); });
def('chorus_plant', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e < 2 ? 0x4a2a5a : pick([0x5c3a6e, 0x66427a, 0x6e4a82, 0x76508a], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4); }); });
def('chorus_flower', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e < 2 ? 0x5a3a6e : pick([0x8a5aa0, 0x9664ac, 0xa070b8, 0xaa7cc2], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4); }); });
def('chorus_flower_dead', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e < 2 ? 0x4a3a52 : pick([0x6a5a72, 0x74627c, 0x7e6c86], vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4); }); });
def('dragon_egg', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.6 + h(s, x, y) * 0.4; return v > 0.88 ? 0x8a2ad0 : pick([0x0a0812, 0x100c1c, 0x16101f, 0x1c1428], v); }); });

// ── Ocean ────────────────────────────────────────────────────────────────────────────────────────
def('prismarine', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5; return v > 0.86 ? 0x8ac0b0 : pick([0x5a9a8a, 0x63a893, 0x6fb39d, 0x78bba6], v); }); for (let x = 0; x < 16; x += 4) for (let y = 0; y < 16; y++) if ((x + y) % 7 < 2) t.set((x + (y >> 2)) & 15, y, 0x3f7a6e); });
def('prismarine_bricks', (t, s) => { t.each((x, y) => { const row = y >> 2, ly = y & 3, lx = (x + (row & 1) * 2) & 3, base = pick([0x63a893, 0x6fb39d, 0x78bba6], h(s, x, y)); if (ly === 3 || lx === 3) return 0x3f7a6e; if (ly === 0 || lx === 0) return sh(base, 1.15); return base; }); });
def('dark_prismarine', (t, s) => { t.each((x, y) => { const row = y >> 2, ly = y & 3, lx = (x + (row & 1) * 4) & 7, base = pick([0x2d5a4e, 0x346356, 0x3b6c5e], h(s, x, y)); if (ly === 3 || lx === 7) return 0x1b3a32; if (ly === 0) return sh(base, 1.15); return base; }); });
def('sea_lantern', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); const v = vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5; return e === 0 ? 0xa8c8c0 : pick([0xc4e0d8, 0xd2ebe4, 0xdff3ee, 0xeaf9f6, 0xf6fffd], v); }); });
def('sponge', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 8, 8) * 0.5 + h(s, x, y) * 0.5; return v < 0.18 ? 0x8a7a2a : pick([0xb8a83a, 0xc6b640, 0xd2c248, 0xdccd52], v); }); });
def('wet_sponge', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 8, 8) * 0.5 + h(s, x, y) * 0.5; return v < 0.18 ? 0x6a5a1a : pick([0x9a8a28, 0xa89630, 0xb2a038, 0xbcaa40], v); }); });
for (const [name, col] of [['tube', 0x3a5fd8], ['brain', 0xd86aa8], ['bubble', 0xa43ab8], ['fire', 0xd0302a], ['horn', 0xe6c83a]] as [string, number][]) {
  def(`${name}_coral_block`, (t, s) => { t.each((x, y) => sh(col, 0.82 + vn(s, x, y, 4, 4) * 0.25 + h(s, x, y) * 0.12)); if (name === 'brain') for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (((x >> 1) + (y >> 1)) % 2 === 0 && h(s, x >> 1, y >> 1) < 0.5) t.shade(x, y, 0.8); if (name === 'bubble') for (let i = 0; i < 10; i++) { const x = Math.floor(h(s, i, 1) * 14), y = Math.floor(h(s, i, 2) * 14); t.rect(x, y, 2, 2, sh(col, 0.7)); t.set(x, y, sh(col, 1.3)); } });
  def(`${name}_coral`, (t, s) => { t.fill(col, 0); for (let i = 0; i < 5; i++) { let x = 3 + Math.floor(h(s, i, 1) * 10), y = 15; const len = 6 + Math.floor(h(s, i, 2) * 8); for (let k = 0; k < len; k++) { t.set(x, y, sh(col, 0.85 + h(s, x, y) * 0.3)); if (k % 3 === 2) t.set(x + (h(s, k, i) < 0.5 ? 1 : -1), y, sh(col, 1.1)); y--; if (h(s + i, k, 7) < 0.3) x += h(s + i, k, 8) < 0.5 ? 1 : -1; } } });
  def(`${name}_coral_fan`, (t, s) => { t.fill(col, 0); for (let x = 0; x < 16; x++) { const top = 6 + Math.floor(Math.abs(x - 7.5) * 1.1); for (let y = top; y < 16; y++) if ((x + y) % 3 !== 0 || y > 12) t.set(x, y, sh(col, 0.85 + h(s, x, y) * 0.3)); } });
}
def('dead_coral_block', (t, s) => { t.each((x, y) => pick([0x7a7872, 0x85837c, 0x8e8c85, 0x96948d], vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5)); });

// ── Ores (deepslate + new) ───────────────────────────────────────────────────────────────────────
ore('copper_ore', [0xe0a07a, 0xc17a52, 0x8a5a3a]);
ore('emerald_ore', [0xa6f7c8, 0x17dd62, 0x0a8a3a]);
const deepOre = (name: string, pal: number[]): void => def(`deepslate_${name}`, (t) => { const o = from(name), st = from('stone'), ds = from('deepslate'); t.copy(ds); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (o.get(x, y) !== st.get(x, y)) t.set(x, y, o.get(x, y)); void pal; });
for (const [n, pal] of [['coal_ore', [0]], ['iron_ore', [0]], ['gold_ore', [0]], ['diamond_ore', [0]], ['redstone_ore', [0]], ['lapis_ore', [0]], ['copper_ore', [0]], ['emerald_ore', [0]]] as [string, number[]][]) deepOre(n, pal);
def('amethyst_block', (t, s) => { t.each((x, y) => { const v = vn(s, x, y, 4, 4) * 0.5 + h(s, x, y) * 0.5; return pick([0x6a3fa8, 0x7a4fc0, 0x8a5fd0, 0x9a70dc, 0xb08aec, 0xc8a8f8], v); }); for (let i = 0; i < 6; i++) { const x = Math.floor(h(s, i, 1) * 14), y = Math.floor(h(s, i, 2) * 14); t.set(x, y, 0xe8d8ff); t.set(x + 1, y + 1, 0xe8d8ff); } });
def('budding_amethyst', (t, s) => { t.copy(from('amethyst_block')); for (let i = 0; i < 4; i++) { const x = 2 + Math.floor(h(s, i, 3) * 11), y = 2 + Math.floor(h(s, i, 4) * 11); t.rect(x, y, 2, 2, 0x4a2a80); t.set(x, y, 0xd8c8ff); } });
def('amethyst_cluster', (t) => { t.fill(0x9a70dc, 0); sprite(t, ['......w.........', '.....wPw...w....', '....wPPPw.wPw...', '....wPpPw.wPw...', '...wPPpPPwwPPw..', '...wPpPPPPPpPw..', '..wPPPPpPPPPPPw.', '..wPpPPPPPPpPPw.', '.wPPPPpPPPpPPPPw', '.wPPpPPPPPPPPpPw', 'wPPPPPPpPPPPPPPw', 'wPpPPPPPPPpPPPPw'], { w: 0xe8d8ff, P: 0x9a70dc, p: 0x7a4fc0 }, 0, 4); });
def('spawner', (t, s) => { t.each((x, y) => { const lx = x & 3, ly = y & 3; return (lx === 0 || ly === 0) ? pick([0x1a2630, 0x22303a, 0x2a3a46], h(s, x, y)) : (lx === 2 && ly === 2) ? 0x0b1118 : 0x0f1a22; }); });
def('cobweb', (t) => { t.fill(0xe8e8e8, 0); for (let i = 0; i < 16; i++) { t.set(i, i, 0xf0f0f0); t.set(15 - i, i, 0xf0f0f0); t.set(i, 7, 0xe0e0e0); t.set(7, i, 0xe0e0e0); } for (const r of [3, 6]) for (let a = 0; a < 32; a++) { const x = Math.round(7.5 + Math.cos(a * 0.196) * r), y = Math.round(7.5 + Math.sin(a * 0.196) * r); t.set(x, y, 0xd8d8d8); } });
def('rail', (t) => { t.fill(0x8a6a3a, 0); for (const y of [1, 5, 9, 13]) t.rect(0, y, 16, 2, 0x7a5a30); for (const x of [2, 12]) { t.rect(x, 0, 2, 16, 0x9a9a9a); t.rect(x, 0, 1, 16, 0xb8b8b8); } });
def('rail_corner', (t) => { t.fill(0x8a6a3a, 0); for (let i = 0; i < 16; i++) { t.set(i, 15 - i, 0x9a9a9a); t.set(i + 1, 15 - i, 0xb8b8b8); t.set(Math.min(15, i + 10), 15 - i, 0x9a9a9a); } for (const y of [2, 7, 12]) t.rect(y, y, 16 - y, 2, 0x7a5a30); });
def('iron_bars', (t) => { t.fill(0x9a9a9a, 0); for (const x of [0, 7, 8, 15]) for (let y = 0; y < 16; y++) t.set(x, y, x === 0 || x === 15 ? 0xa8a8a8 : x === 7 ? 0xb8b8b8 : 0x8a8a8a); for (const y of [0, 15]) t.rect(0, y, 16, 1, 0xa0a0a0); });
def('glass_pane_top', (t) => { t.fill(0xd8f1f4, 0); t.rect(7, 0, 2, 16, 0xc0dfe4); });
def('lantern', (t) => { t.fill(0x4a4a4a, 0); sprite(t, ['..ii..', '.i..i.', 'iiiiii', 'iyYyYi', 'iYyYyi', 'iyYyYi', 'iYyYyi', 'iiiiii', '.iiii.'], { i: 0x4a4a4a, y: 0xffd24a, Y: 0xffee9a }, 5, 5); });
def('soul_lantern', (t) => { t.fill(0x4a4a4a, 0); sprite(t, ['..ii..', '.i..i.', 'iiiiii', 'iyYyYi', 'iYyYyi', 'iyYyYi', 'iYyYyi', 'iiiiii', '.iiii.'], { i: 0x4a4a4a, y: 0x3ac8d8, Y: 0x9af0f8 }, 5, 5); });
def('soul_torch', (t) => { t.copy(from('torch')); t.set(7, 6, 0xb8f8ff); t.set(8, 6, 0x5ad0e8); t.set(7, 7, 0x3ab0d0); t.set(8, 7, 0x2a90c0); });
def('chain', (t) => { t.fill(0x3a3a44, 0); for (let y = 0; y < 16; y++) { const link = (y >> 2) & 1; if (link) { t.set(6, y, 0x4a4a56); t.set(9, y, 0x4a4a56); if (y % 4 === 0 || y % 4 === 3) { t.set(7, y, 0x4a4a56); t.set(8, y, 0x4a4a56); } } else { t.set(7, y, 0x5a5a66); t.set(8, y, 0x3a3a44); } } });
def('barrel_side', (t, s) => { t.copy(from('spruce_planks')); for (const y of [1, 14]) t.rect(0, y, 16, 2, 0x4a4a4a); void s; });
def('barrel_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x4a4a4a : e === 1 ? 0x5a4a30 : pick(WOODS.spruce.plank, 0.2 + h(s, x, y) * 0.5); }); });
def('enchanting_table_top', (t, s) => { t.each((x, y) => { const e = Math.min(x, y, 15 - x, 15 - y); return e === 0 ? 0x1a1a1a : e === 1 ? 0x7a2a3a : pick([0x5a1a2a, 0x6a2232, 0x7a2a3a], h(s, x, y)); }); t.rect(5, 5, 6, 6, 0xd8d0b8); t.rect(6, 6, 4, 4, 0x3a2a1a); });
def('enchanting_table_side', (t, s) => { t.copy(from('obsidian')); t.rect(0, 0, 16, 4, 0x7a2a3a); t.rect(0, 3, 16, 1, 0x1a1a1a); for (let i = 0; i < 6; i++) t.set(2 + i * 2, 1 + (i & 1), 0xd8d8f8); void s; });
def('bell', (t) => { t.fill(0xe0b020, 0); sprite(t, ['...dd...', '..dMMd..', '.dMMMMd.', '.dMMMMd.', 'dMMMMMMd', 'dMMMMMMd', 'dMMMMMMd', 'dddddddd', '...kk...'], { d: 0x9a7010, M: 0xf2c82a, k: 0x3a3a3a }, 4, 4); });
def('brewing_stand', (t) => { t.fill(0x8a8a8a, 0); for (let y = 2; y < 16; y++) t.set(7, y, 0x9a9a9a); t.rect(3, 12, 10, 2, 0x6a6a6a); t.rect(6, 1, 3, 2, 0xd0d0d0); });
def('cauldron_side', (t, s) => { t.each((x, y) => { const e = Math.min(x, 15 - x, y); return e === 0 || y === 15 ? 0x2a2a2a : (x === 2 || x === 13) && y > 2 ? 0x3a3a3a : pick([0x4a4a4a, 0x505050, 0x565656], h(s, x, y)); }); });
def('anvil_top', (t) => { t.fill(0x3a3a3a); t.rect(3, 0, 10, 16, 0x4a4a4a); t.rect(4, 1, 8, 14, 0x5a5a5a); t.rect(4, 1, 1, 14, 0x6a6a6a); });
def('anvil_side', (t) => { t.fill(0x3a3a3a); t.rect(0, 0, 16, 4, 0x4a4a4a); t.rect(4, 4, 8, 4, 0x383838); t.rect(2, 8, 12, 3, 0x3e3e3e); t.rect(1, 11, 14, 5, 0x444444); });
def('beehive_side', (t, s) => { t.copy(from('oak_planks')); for (const y of [3, 7, 11]) t.rect(0, y, 16, 1, 0x6b5334); void s; });
def('beehive_front', (t) => { t.copy(from('beehive_side')); t.rect(5, 9, 6, 3, 0x3a2a14); t.rect(6, 10, 4, 1, 0xd8a030); });
def('composter_side', (t) => { t.copy(from('oak_planks')); for (const x of [0, 5, 10, 15]) t.rect(x, 0, 1, 16, 0x5c4326); });
def('fletching_table_side', (t) => { t.copy(from('birch_planks')); t.rect(2, 3, 2, 8, 0xd8d8d8); t.rect(5, 4, 1, 7, 0xc0a040); t.rect(9, 2, 4, 2, 0x8a6a3a); });
def('smithing_table_side', (t) => { t.copy(from('spruce_planks')); t.rect(0, 0, 16, 4, 0x2a2a2a); t.rect(3, 6, 3, 6, 0x5a5a5a); t.rect(9, 7, 4, 4, 0xa88a40); });
def('cartography_table_side', (t) => { t.copy(from('dark_oak_planks')); t.rect(2, 4, 12, 8, 0xd8c8a0); t.rect(4, 6, 4, 4, 0x8a6a3a); });
def('loom_side', (t) => { t.copy(from('oak_planks')); t.rect(2, 2, 12, 10, 0xe8e8e8); for (let y = 3; y < 11; y += 2) t.rect(2, y, 12, 1, 0xc08080); });
def('stonecutter_side', (t) => { t.copy(from('stone')); t.rect(0, 0, 16, 2, 0x4a4a4a); t.rect(0, 2, 16, 1, 0x8a8a8a); });
// Campfire logs: bark (charred along the bottom), glowing embers when lit, ringed ends.
const campBark = (t: Tile, s: number, lit: boolean): void => {
  t.each((x, y) => { const n = h(s, x, y), stripe = (x * 7 + (y >> 2)) % 5 === 0 ? 0.88 : 1; return sh(mix(0x5a4228, 0x3a2a18, n), stripe); });
  for (let x = 0; x < 16; x++) for (let y = 12; y < 16; y++) { const f = (y - 12) / 4; t.set(x, y, lit && y >= 13 && h(s + 3, x, y) < 0.3 + f * 0.15 ? mix(0xc8401a, 0xf0802a, h(s + 5, x, y) * 0.7) : sh(t.get(x, y), 0.7 - f * 0.3)); }
};
def('campfire_log', (t, s) => campBark(t, s, false));
def('campfire_log_lit', (t, s) => campBark(t, s, true));
def('campfire_log_end', (t, s) => { t.each((x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return d > 6.5 ? 0x3a2a18 : sh(0xa07a4a, Math.floor(d) % 2 ? 0.86 : 1 + 0.06 * h(s, x, y)); }); });
def('grindstone_side', (t) => { t.fill(0x8a8a8a, 0); t.rect(2, 2, 12, 12, 0x7a7a7a); t.rect(3, 3, 10, 10, 0x9a9a9a); t.rect(7, 7, 2, 2, 0x3a3a3a); });
def('lectern_side', (t) => { t.copy(from('oak_planks')); t.rect(0, 0, 16, 3, 0x9f844d); t.rect(6, 3, 4, 13, 0x7e6237); });
def('smoker_front', (t) => { t.copy(from('furnace_front')); t.rect(0, 0, 16, 2, 0x5a4a3a); });
def('blast_furnace_front', (t) => { t.copy(from('furnace_front')); for (let x = 0; x < 16; x++) t.set(x, 0, 0x3a3a3a); t.rect(0, 7, 16, 1, 0x5a5a5a); });
def('target', (t) => { t.each((x, y) => { const r = Math.hypot(x - 7.5, y - 7.5); return r < 2 ? 0xd02020 : r < 4 ? 0xf0f0f0 : r < 6 ? 0xd02020 : 0xe8e0c8; }); });
def('note_block', (t) => { t.copy(from('oak_planks')); t.rect(4, 4, 8, 8, 0x5c4326); t.rect(6, 6, 4, 4, 0x3a2a1a); });
def('jukebox_top', (t) => { t.copy(from('note_block')); t.rect(5, 5, 6, 6, 0x1a1a1a); t.rect(7, 7, 2, 2, 0x8a8a8a); });
def('dispenser_front', (t) => { t.copy(from('furnace_side')); t.rect(4, 4, 8, 8, 0x1a1a1a); t.rect(5, 5, 6, 6, 0x2a2a2a); });
def('piston_side', (t) => { t.copy(from('oak_planks')); t.rect(0, 0, 16, 4, 0x8a8a8a); t.rect(0, 12, 16, 4, 0x6a6a6a); });
def('scaffolding_top', (t) => { t.fill(0xc8a858, 0); for (let i = 0; i < 16; i++) { t.set(i, 0, 0xc8a858); t.set(i, 15, 0xc8a858); t.set(0, i, 0xc8a858); t.set(15, i, 0xc8a858); t.set(i, i, 0xa88838); t.set(15 - i, i, 0xa88838); } });

// ── Dyed families: wool, terracotta, concrete, carpet, stained glass ─────────────────────────────
for (const [name, col] of Object.entries(DYES)) {
  if (name !== 'white') def(`${name}_wool`, (t) => tintTile(from('wool'), t, col, 0.95));
  def(`${name}_terracotta`, (t, s) => { const [r, g, b] = rgb(col); const base = ((Math.round(r * 0.55 + 90) & 255) << 16) | ((Math.round(g * 0.55 + 70) & 255) << 8) | (Math.round(b * 0.55 + 60) & 255); t.each((x, y) => sh(base, 0.93 + vn(s, x, y, 4, 4) * 0.07 + h(s, x, y) * 0.07)); });
  def(`${name}_concrete`, (t, s) => { t.each((x, y) => sh(col, 0.9 + h(s, x, y) * 0.08)); });
  def(`${name}_concrete_powder`, (t, s) => { t.each((x, y) => sh(col, 0.72 + h(s, x, y) * 0.5)); });
  def(`${name}_stained_glass`, (t) => { t.copy(from('glass')); t.each((x, y) => (t.a(x, y) ? sh(col, 1.1) : null), 255); for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) t.set(x, y, col, 110); });
}
const TERRA_OVERRIDE: Record<string, number> = { terracotta_white: 0xd1b1a1, terracotta_orange: 0xa05325, terracotta_yellow: 0xba8523, terracotta_red: 0x8e3c2e, terracotta_brown: 0x4d3323, terracotta_gray: 0x876a61 };
void TERRA_OVERRIDE;
for (const [name, col] of [['light_gray', 0x876a61], ['cyan', 0x575b5b], ['purple', 0x764656], ['blue', 0x4a3b5b], ['green', 0x4b532a], ['lime', 0x677534], ['pink', 0xa14e4e], ['magenta', 0x95586c], ['light_blue', 0x716c89], ['black', 0x251610]] as [string, number][]) flat(`terracotta_${name}`, col);

// ── Fire & misc animated ─────────────────────────────────────────────────────────────────────────
for (let f = 0; f < 8; f++) {
  def(`fire_${f}`, (t) => { const s = 8001 + f; t.fill(0xff9a14, 0); for (let x = 0; x < 16; x++) { const top = 2 + Math.floor(Math.abs(Math.sin(x * 1.3 + f * 0.9)) * 7 + h(s, x, 0) * 3); for (let y = top; y < 16; y++) { const up = (y - top) / (16 - top); t.set(x, y, up < 0.25 ? 0xffe55a : up < 0.55 ? 0xffb02a : up < 0.85 ? 0xf27a14 : 0xd84a0a); } if (h(s, x, 1) < 0.3) t.clear(x, top); } });
}
for (let f = 0; f < 8; f++) {
  def(`soul_fire_${f}`, (t) => { const s = 8101 + f; t.fill(0x3ac8d8, 0); for (let x = 0; x < 16; x++) { const top = 2 + Math.floor(Math.abs(Math.sin(x * 1.3 + f * 0.9)) * 7 + h(s, x, 0) * 3); for (let y = top; y < 16; y++) { const up = (y - top) / (16 - top); t.set(x, y, up < 0.25 ? 0xbcf8ff : up < 0.55 ? 0x5ad8f0 : up < 0.85 ? 0x2aa8d0 : 0x1a78a8); } } });
}
def('end_crystal_tex', (t) => { t.fill(0xd090f0, 0); t.rect(4, 4, 8, 8, 0xb070e0); t.rect(5, 5, 6, 6, 0xe8c0ff); t.rect(6, 6, 4, 4, 0x8a40c0); });
def('bedrock_fountain', (t) => { t.copy(from('bedrock')); });
void mix; void blobRock; void leaves; void metalBlock; void sandstone; void mushroom; void STONE; void GRASS; void hashStr; void flat;
for (const [name, pal] of Object.entries({ ...WOODS, ...MORE_WOODS })) {
  if (name === 'oak') continue;
  def(`${name}_door_top`, (t) => tintTile(from('door_top'), t, pal.plank[1], 0.9));
  def(`${name}_door_bottom`, (t) => tintTile(from('door_bottom'), t, pal.plank[1], 0.9));
}
export const dyeColor = (name: string): number => DYES[name];

def('mangrove_roots',(t,s)=>{t.fill(0x5d4937,0);for(let y=0;y<16;y++)for(let x=0;x<16;x++)if((x+Math.floor(y/4))%5<2||(y+Math.floor(x/4))%7<2)t.set(x,y,pick([0x4e3c2b,0x65503a,0x796247],h(s,x,y)));});
def('mushroom_stem',(t,s)=>t.each((x,y)=>pick([0xc8c0ac,0xdad3bf,0xe6ddcc],h(s,x>>1,y)*.7+vn(s,x,y,8,2)*.3)));
def('red_mushroom_block',(t,s)=>{t.fill(0xb7382c);for(let y=1;y<16;y+=6)for(let x=1;x<16;x+=7)if(h(s,x,y)>.15)t.rect(x,y,3,3,0xe8d9c6);});
def('brown_mushroom_block',blobRock([0x8b6a50,0x99785c,0xa9886a,0xb29273],4,4));
// Anvil wear stages and Frost Walker ice (cracks spread as it ages).
const crack = (t: Tile, s: number, n: number): void => { for (let i = 0; i < n; i++) { let x = 4 + Math.floor(h(s, i, 7) * 8), y = 1 + Math.floor(h(s, i, 8) * 13); for (let k = 0; k < 5; k++) { t.set(x, y, 0x1e1e1e); x += h(s, i, k) < 0.5 ? 1 : 0; y += h(s, k, i) < 0.6 ? 1 : -1; if (x > 11 || y < 1 || y > 14) break; } } };
def('chipped_anvil_top', (t, s) => { t.copy(from('anvil_top')); crack(t, s, 2); });
def('damaged_anvil_top', (t, s) => { t.copy(from('anvil_top')); crack(t, s, 5); t.rect(4, 6, 2, 3, 0x2a2a2a); });
def('frosted_ice', (t, s) => { t.copy(from('ice')); for (let i = 0; i < 9; i++) { const x0 = Math.floor(h(s, i, 50) * 14), y0 = Math.floor(h(s, i, 51) * 14); t.set(x0, y0, 0xeef6ff, 230); t.set(x0 + 1, y0, 0xd6e8ff, 210); t.set(x0, y0 + 1, 0xd6e8ff, 210); } });
// Iron door and trapdoor: riveted grey plates; the top half and the trapdoor have little windows.
const ironPlate = (t: Tile, s: number): void => {
  t.each((x, y) => sh(0xc9c9c9, 0.97 + h(s, x, y) * 0.05));
  t.each((x) => (x === 0 || x === 15 ? 0x6e6e6e : x === 1 || x === 14 ? 0xe4e4e4 : null));
  for (const x of [5, 10]) for (let y = 0; y < 16; y++) t.set(x, y, 0xa8a8a8);
};
def('iron_door_top', (t, s) => {
  ironPlate(t, s); t.rect(0, 0, 16, 1, 0x6e6e6e);
  for (const x0 of [2, 7, 11]) { const w = x0 === 7 ? 2 : 3; t.rect(x0 - 1, 2, w + 2, 7, 0x8a8a8a); for (let y = 3; y < 8; y++) for (let x = x0; x < x0 + w; x++) t.clear(x, y); }
  for (const [x, y] of [[2, 11], [13, 11], [2, 14], [13, 14]]) t.set(x, y, 0x7a7a7a);
});
def('iron_door_bottom', (t, s) => {
  ironPlate(t, s); t.rect(0, 15, 16, 1, 0x6e6e6e);
  t.rect(3, 3, 10, 1, 0x8a8a8a); t.rect(3, 9, 10, 1, 0x8a8a8a);
  for (const [x, y] of [[2, 1], [13, 1], [2, 13], [13, 13], [2, 7], [13, 7]]) t.set(x, y, 0x7a7a7a);
  t.rect(12, 5, 2, 2, 0x5a5a5a);
});
def('iron_trapdoor', (t, s) => {
  ironPlate(t, s); t.each((_x, y) => (y === 0 || y === 15 ? 0x6e6e6e : null));
  for (const [x0, y0] of [[2, 2], [9, 2], [2, 9], [9, 9]]) { t.rect(x0 - 1, y0 - 1, 7, 7, 0x8a8a8a); for (let y = y0; y < y0 + 5; y++) for (let x = x0; x < x0 + 5; x++) if ((x + y) % 2 === 0) t.clear(x, y); }
});
