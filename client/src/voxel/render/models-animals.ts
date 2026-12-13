/**
 * Box models for the animals, aquatic mobs, villager professions and the extra undead. Dimensions are
 * in model pixels (16 = 1 block), +z forward; variants are registered as `kind.variant`.
 */
import type { PartSpec, Paint } from './models';
import { hashI } from '../noise';
import { DYES } from '../textures-more';
import { BOAT_WOODS, BOAT_COLORS } from '../wood-kinds';

type V3 = [number, number, number];
const B = (name: string, size: V3, at: V3, pal: number[], pivot?: V3, paint?: Paint): PartSpec => ({ name, size, at, pal, pivot, paint });
const sh = (c: number, k: number): number => (Math.min(255, Math.round(((c >> 16) & 255) * k)) << 16) | (Math.min(255, Math.round(((c >> 8) & 255) * k)) << 8) | Math.min(255, Math.round((c & 255) * k));
const P = (c: number): number[] => [c, sh(c, 0.93), sh(c, 1.05), sh(c, 0.97)];
/** Four legs (front pair at zf, back pair at zb) pivoting at the hip. */
const legs = (w: number, h: number, d: number, x0: number, x1: number, zf: number, zb: number, pal: number[], paint?: Paint): PartSpec[] =>
  [[x0, zf], [x1, zf], [x0, zb], [x1, zb]].map(([x, z], i) => B(`leg${i}`, [w, h, d], [x, 0, z], pal, [x + w / 2, h, z + d / 2], paint));
/** Two eyes on the front face: row y, left eye at x, right eye at w-1-x (white then pupil, inward). */
const eyes = (y: number, x: number, pupil = 0x101010, white = 0xf4f4f4, also?: Paint): Paint => (f, w, h, set) => {
  also?.(f, w, h, set);
  if (f !== 'front') return;
  set(x, y, white); set(x + 1, y, pupil); set(w - 2 - x, y, pupil); set(w - 1 - x, y, white);
};
const dots = (eye: number, y: number, x: number, also?: Paint): Paint => (f, w, h, set) => { also?.(f, w, h, set); if (f === 'front') { set(x, y, eye); set(w - 1 - x, y, eye); } };
const spots = (c: number, density: number, seed: number, also?: Paint): Paint => (f, w, h, set) => {
  also?.(f, w, h, set);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hashI(x >> 1, y >> 1, seed + f.length * 13, 41) / 4294967296 < density) set(x, y, c);
};
const stripes = (c: number, every: number, also?: Paint): Paint => (f, w, h, set) => {
  also?.(f, w, h, set);
  if (f === 'bottom') return;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((f === 'top' ? y : x) % every === 0 && hashI(x, y, 7, 3) % 5) set(x, y, c);
};
const bottomShade = (c: number, also?: Paint): Paint => (f, w, h, set) => { also?.(f, w, h, set); if (f === 'bottom') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, c); };
const tip = (c: number, rows: number, also?: Paint): Paint => (f, w, h, set) => { also?.(f, w, h, set); if (f !== 'top' && f !== 'bottom') for (let y = 0; y < Math.min(rows, h); y++) for (let x = 0; x < w; x++) set(x, h - 1 - y, c); else if (f === 'bottom') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, c); };
const backTip = (c: number, rows: number): Paint => (f, w, h, set) => {
  // Colours the far end of a part that points backwards (-z): the back face and the rear rows of the sides.
  if (f === 'back') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, c);
  if (f === 'left') for (let y = 0; y < h; y++) for (let x = 0; x < rows; x++) set(x, y, c);
  if (f === 'right') for (let y = 0; y < h; y++) for (let x = w - rows; x < w; x++) set(x, y, c);
  if (f === 'top' || f === 'bottom') for (let y = 0; y < rows; y++) for (let x = 0; x < w; x++) set(x, f === 'top' ? y : h - 1 - y, c);
};

const M: Record<string, PartSpec[]> = {};
const SZ: Record<string, [number, number]> = {};

// ── Rabbit ────────────────────────────────────────────────────────────────────────────────────
const RABBIT: Record<string, [number, number?]> = { brown: [0x8a6a4a], white: [0xf2eee8], black: [0x2c2826], black_white: [0xf2eee8, 0x24201e], gold: [0xe8c890], salt: [0x9a8e7c, 0x6a6052] };
for (const [v, [c, spot]] of Object.entries(RABBIT)) {
  const pal = P(c), patch = spot !== undefined ? spots(spot, 0.3, 11) : undefined;
  M[`rabbit.${v}`] = [
    B('body', [6, 5, 8], [-3, 2, -4], pal, undefined, patch), B('head', [5, 5, 5], [-2.5, 5, 3], pal, [0, 6, 4], eyes(2, 0, 0x201810, c === 0x2c2826 ? 0x6a5a4a : 0xf4f4f4, (f, w, h, set) => { if (f === 'front') { set(2, 3, 0xe8a0a0); } patch?.(f, w, h, set); })),
    B('head/earL', [1, 5, 2], [-2, 10, 4.5], pal, [0, 6, 4], (f, _w, h, set) => { if (f === 'front') for (let y = 1; y < h; y++) set(0, y, 0xe8b0b0); }),
    B('head/earR', [1, 5, 2], [1, 10, 4.5], pal, [0, 6, 4], (f, _w, h, set) => { if (f === 'front') for (let y = 1; y < h; y++) set(0, y, 0xe8b0b0); }),
    B('tail', [2, 2, 2], [-1, 4, -5], [0xf8f8f4, 0xeeeeea]),
    B('leg0', [2, 3, 2], [-2.5, 0, 2], pal, [-1.5, 3, 3]), B('leg1', [2, 3, 2], [0.5, 0, 2], pal, [1.5, 3, 3]),
    B('leg2', [2, 2, 5], [-3.5, 0, -4], pal, [-2.5, 2, -1.5]), B('leg3', [2, 2, 5], [1.5, 0, -4], pal, [2.5, 2, -1.5]),
  ];
}
SZ.rabbit = [0.4, 0.5];

// ── Wolf ──────────────────────────────────────────────────────────────────────────────────────
const WOLF: Record<string, [number, number, Paint?]> = {
  pale: [0xd8d4cc, 0xc4beb4], woods: [0x8e7656, 0x5a4a36], ashen: [0x9c9c9c, 0x6c6c6c], black: [0x2c2a28, 0x1a1918], chestnut: [0x8a5a3a, 0x5a3a24],
  rusty: [0xb4743c, 0x7a4c26], spotted: [0xd4ac6c, 0x8a6a3a, spots(0x5a4426, 0.22, 5)], striped: [0xa48862, 0x6a5440, stripes(0x5a4630, 3)], snowy: [0xf4f4f2, 0xdcdcd8],
};
for (const [v, [c, dark, pat]] of Object.entries(WOLF)) {
  const pal = P(c), mane = P(sh(c, 0.96));
  M[`wolf.${v}`] = [
    B('body', [6, 6, 9], [-3, 7, -6], pal, undefined, pat), B('mane', [8, 7, 6], [-4, 6.5, 2], mane, undefined, pat),
    B('collar', [8.6, 1.4, 6.6], [-4.3, 9, 4.6], [0xb02e26, 0x9a2620]),
    B('head', [6, 6, 4], [-3, 8.5, 8], pal, [0, 11.5, 8], eyes(2, 0, 0x101010, 0xf4f4f4, (f, w, h, set) => { if (f === 'front') for (let x = 1; x < w - 1; x++) set(x, 0, dark); pat?.(f, w, h, set); })),
    B('head/snout', [3, 3, 4], [-1.5, 8.5, 12], [0xe0d8cc, 0xd0c8bc], [0, 11.5, 8], (f, _w, _h, set) => { if (f === 'front') { set(1, 0, 0x1a1a1a); } }),
    B('head/earL', [2, 2, 1], [-3, 14.5, 9.5], [dark], [0, 11.5, 8]), B('head/earR', [2, 2, 1], [1, 14.5, 9.5], [dark], [0, 11.5, 8]),
    B('tail', [2, 8, 2], [-1, 5, -8], pal, [0, 12, -7], pat),
    ...legs(2, 8, 2, -2.5, 0.5, 4, -5, pal),
  ];
}
SZ.wolf = [0.6, 0.85];

// ── Cat & ocelot ──────────────────────────────────────────────────────────────────────────────
const CAT: Record<string, [number, Paint?, number?]> = {
  tabby: [0x9a7a54, stripes(0x5a4428, 3)], black: [0x2a2a30, bottomShade(0xf0f0f0)], red: [0xe08a3a, stripes(0xb4602a, 3)], siamese: [0xece0cc, tip(0x4a3a30, 2)],
  british_shorthair: [0x8c96a0], calico: [0xf4f0e8, spots(0xd07a30, 0.25, 3, spots(0x2a2420, 0.15, 9))], persian: [0xf0d8a8], ragdoll: [0xf4efe6, tip(0x8a7a6a, 2)],
  white: [0xf6f6f4], jellie: [0x4a4c54, spots(0xf4f4f4, 0.25, 21)], all_black: [0x18181c, undefined, 0x58c8d8],
};
const cat = (c: number, pat: Paint | undefined, eye = 0x6ad040): PartSpec[] => {
  const pal = P(c);
  return [
    B('body', [4, 5, 13], [-2, 5, -6.5], pal, undefined, pat),
    B('head', [5, 4, 5], [-2.5, 7, 6], pal, [0, 9, 6.5], (f, w, h, set) => { pat?.(f, w, h, set); if (f === 'front') { set(0, 1, eye); set(w - 1, 1, eye); set(2, 2, 0xe8a0a0); } }),
    B('head/nose', [3, 2, 1], [-1.5, 7, 11], P(sh(c, 1.05))),
    B('head/earL', [1, 1, 2], [-2, 11, 8], pal, [0, 9, 6.5]), B('head/earR', [1, 1, 2], [1, 11, 8], pal, [0, 9, 6.5]),
    B('tail', [1, 8, 1], [-0.5, 2, -7.5], pal, [0, 10, -6.5], pat),
    ...legs(2, 5, 2, -2, 0, 4, -5.5, pal, (f, w, h, set) => { pat?.(f, w, h, set); if (c === 0x2a2a30 && f !== 'top') for (let x = 0; x < w; x++) set(x, h - 1, 0xf0f0f0); }),
  ];
};
for (const [v, [c, pat, eye]] of Object.entries(CAT)) M[`cat.${v}`] = cat(c, pat, eye);
M.ocelot = cat(0xe8c060, spots(0x6a4a20, 0.22, 33), 0x6ad040);
SZ.cat = SZ.ocelot = [0.6, 0.7];

// ── Fox ───────────────────────────────────────────────────────────────────────────────────────
for (const [v, c, belly, dark] of [['red', 0xe0782a, 0xf4ece0, 0x2a1e18], ['snow', 0xf0f0f0, 0xffffff, 0x3a3436]] as [string, number, number, number][]) {
  const pal = P(c);
  M[`fox.${v}`] = [
    B('body', [6, 6, 10], [-3, 4, -5], pal, undefined, bottomShade(belly)),
    B('head', [8, 6, 6], [-4, 5, 5], pal, [0, 8, 5.5], (f, w, h, set) => { if (f === 'front') { for (let x = 0; x < w; x++) for (let y = 3; y < h; y++) set(x, y, belly); set(1, 2, dark); set(2, 2, 0x101010); set(w - 3, 2, 0x101010); set(w - 2, 2, dark); } }),
    B('head/snout', [4, 2, 3], [-2, 5, 11], [belly], [0, 8, 5.5], (f, _w, _h, set) => { if (f === 'front') { set(1, 1, 0x1a1a1a); set(2, 1, 0x1a1a1a); } }),
    B('head/earL', [2, 2, 1], [-4, 11, 7], [dark, c], [0, 8, 5.5]), B('head/earR', [2, 2, 1], [2, 11, 7], [dark, c], [0, 8, 5.5]),
    B('tail', [4, 4, 9], [-2, 4.5, -13], pal, [0, 8, -5], backTip(belly, 2)),
    ...legs(2, 4, 2, -3, 1, 3, -5, [dark, sh(dark, 1.2)]),
  ];
}
SZ.fox = [0.6, 0.7];

// ── Parrot ────────────────────────────────────────────────────────────────────────────────────
const PARROT: Record<string, [number, number, number]> = { red: [0xd02a20, 0x2a5ad0, 0xf0c020], blue: [0x2a58d0, 0xf0c020, 0x3a3a3a], green: [0x5ad030, 0x2a5ad0, 0xd02a20], cyan: [0x30c8d8, 0xf0c020, 0x2a5ad0], gray: [0xa8aaa8, 0xf0c020, 0x3a3a3a] };
for (const [v, [c, wing, crest]] of Object.entries(PARROT)) {
  const pal = P(c);
  M[`parrot.${v}`] = [
    B('body', [3, 6, 3], [-1.5, 3, -1.5], pal), B('head', [2, 3, 2], [-1, 9, -1], pal, [0, 9, 0], dots(0x101010, 1, 0)),
    B('head/beak', [1, 2, 1], [-0.5, 9.5, 1], [0x4a4a4a, 0x5a5a5a], [0, 9, 0]), B('head/crest', [1, 3, 3], [-0.5, 11.5, -2], [crest], [0, 9, 0]),
    B('wingL', [1, 5, 3], [-2.5, 4, -1.5], P(wing), [-1.5, 9, 0]), B('wingR', [1, 5, 3], [1.5, 4, -1.5], P(wing), [1.5, 9, 0]),
    B('tail', [3, 4, 1], [-1.5, 0, -2.5], [wing, crest]),
    B('leg0', [1, 3, 1], [-1.5, 0, 0], [0x5a5a5a], [-1, 3, 0.5]), B('leg1', [1, 3, 1], [0.5, 0, 0], [0x5a5a5a], [1, 3, 0.5]),
  ];
}
SZ.parrot = [0.5, 0.9];

// ── Bat ───────────────────────────────────────────────────────────────────────────────────────
M.bat = [
  B('body', [4, 6, 3], [-2, 3, -1.5], P(0x4a3a2e)), B('head', [4, 4, 4], [-2, 9, -2], P(0x4a3a2e), [0, 9, 0], dots(0x101010, 2, 0)),
  B('head/earL', [1, 2, 1], [-2, 13, -0.5], [0x3a2c22], [0, 9, 0]), B('head/earR', [1, 2, 1], [1, 13, -0.5], [0x3a2c22], [0, 9, 0]),
  B('wingL', [8, 6, 1], [-10, 4, -0.5], P(0x2a201a), [-2, 9, 0]), B('wingR', [8, 6, 1], [2, 4, -0.5], P(0x2a201a), [2, 9, 0]),
];
SZ.bat = [0.5, 0.9];

// ── Bee ───────────────────────────────────────────────────────────────────────────────────────
M.bee = [
  B('body', [7, 7, 10], [-3.5, 2, -5], [0xf0c030, 0xe8b828], undefined, (f, w, h, set) => {
    if (f === 'front') { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 0xf0c030); for (const x of [0, 1, w - 2, w - 1]) for (const y of [2, 3]) set(x, y, 0x1a1410); return; }
    if (f === 'left' || f === 'right' || f === 'top' || f === 'bottom') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const z = f === 'top' || f === 'bottom' ? y : x; if (z % 4 === 1 || z % 4 === 2 && z > 2) set(x, y, 0x3a2410); }
    if (f === 'back') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 0x3a2410);
  }),
  B('stinger', [1, 1, 2], [-0.5, 5, -7], [0xd8d8d0]),
  B('wingL', [6, 0.5, 5], [-7, 9, -3], [0xd8f0ff, 0xc8e4f4], [-1, 9, 0]), B('wingR', [6, 0.5, 5], [1, 9, -3], [0xd8f0ff, 0xc8e4f4], [1, 9, 0]),
  B('antL', [1, 3, 1], [-2, 8, 5], [0x1a1410]), B('antR', [1, 3, 1], [1, 8, 5], [0x1a1410]),
  ...legs(1, 2, 1, -2, 1, 1, -2, [0x1a1410]),
];
SZ.bee = [0.7, 0.6];

// ── Horse family ──────────────────────────────────────────────────────────────────────────────
const HORSE: Record<string, [number, number]> = { white: [0xeeeae2, 0xd8d0c4], creamy: [0xd8b484, 0xa8885c], chestnut: [0xa45e2a, 0x6a3a18], brown: [0x6c4628, 0x3a2414], black: [0x2c2826, 0x161412], gray: [0x8c8884, 0x5c5854], dark_brown: [0x3c2a1a, 0x1e140c] };
const horse = (c: number, mane: number, o: { scale?: number; ears?: number; body?: number[] } = {}): PartSpec[] => {
  const pal = o.body ?? P(c), mp = P(mane), e = o.ears ?? 3;
  return [
    B('body', [10, 10, 22], [-5, 11, -11], pal), B('neck', [4, 11, 6], [-2, 18, 7], pal), B('mane', [2, 13, 3], [-1, 18, 5.5], mp),
    B('head', [5, 5, 10], [-2.5, 27, 8], pal, [0, 28, 9], eyes(1, 0, 0x101010, sh(c, 0.7), (f, w, h, set) => { if (f === 'front') for (let x = 1; x < w - 1; x++) set(x, h - 1, sh(c, 0.75)); })),
    B('head/earL', [2, e, 1], [-2.5, 32, 9], pal, [0, 28, 9]), B('head/earR', [2, e, 1], [0.5, 32, 9], pal, [0, 28, 9]),
    B('tail', [3, 12, 4], [-1.5, 7, -14], mp, [0, 20, -11]),
    B('saddle', [10.6, 2, 9], [-5.3, 21, -4], [0x6a3a1a, 0x5a3014], undefined, (f, w, _h, set) => { if (f === 'top') for (let x = 0; x < w; x++) set(x, 0, 0x8a5a2a); }),
    B('armor', [10.6, 10.6, 22.6], [-5.3, 10.7, -11.3], [0xcbd2d3, 0xb8c0c2]),
    ...legs(4, 11, 4, -5, 1, 6, -10, pal, (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) { set(x, h - 1, 0x2a2420); set(x, h - 2, sh(c, 0.8)); } }),
  ];
};
for (const [v, [c, mane]] of Object.entries(HORSE)) M[`horse.${v}`] = horse(c, mane);
M.donkey = horse(0x8a7a6a, 0x4a4038, { ears: 7, body: [0x8a7a6a, 0x82725f, 0x948472] });
M.mule = horse(0x5a3a24, 0x2a1a10, { ears: 5 });
SZ.horse = [1.3965, 1.6]; SZ.donkey = [1.3965, 1.5]; SZ.mule = [1.3965, 1.6];

// ── Llama ─────────────────────────────────────────────────────────────────────────────────────
const LLAMA: Record<string, number> = { creamy: 0xe0c89c, white: 0xf0ece4, brown: 0x8a6440, gray: 0x9c9690 };
const llama = (c: number, decor?: number): PartSpec[] => {
  const pal = P(c), deco: Paint | undefined = decor === undefined ? undefined : (f, w, _h, set) => { if (f !== 'bottom') for (let x = 0; x < w; x++) { set(x, 0, decor); set(x, 1, 0xf0c030); } };
  return [
    B('body', [12, 10, 18], [-6, 12, -9], pal, undefined, deco), B('neck', [6, 14, 6], [-3, 18, 7], pal),
    B('head', [7, 5, 6], [-3.5, 30, 7], pal, [0, 32, 9], eyes(1, 0)), B('head/snout', [4, 4, 4], [-2, 29, 13], pal, [0, 32, 9]),
    B('head/earL', [2, 4, 2], [-3.5, 35, 9], pal, [0, 32, 9]), B('head/earR', [2, 4, 2], [1.5, 35, 9], pal, [0, 32, 9]),
    B('tail', [4, 6, 2], [-2, 16, -11], pal), B('chest', [8, 8, 3], [-4, 13, -2], [0x8a6a3a], undefined),
    ...legs(4, 12, 4, -5, 1, 4, -8, pal),
  ];
};
for (const [v, c] of Object.entries(LLAMA)) { M[`llama.${v}`] = llama(c); M[`trader_llama.${v}`] = llama(c, 0x3c44aa); }
SZ.llama = SZ.trader_llama = [0.9, 1.87];

// ── Bears, pandas, goats ──────────────────────────────────────────────────────────────────────
M.polar_bear = [
  B('body', [14, 12, 22], [-7, 9, -11], P(0xf4f4ee)), B('head', [7, 7, 7], [-3.5, 13, 11], P(0xf4f4ee), [0, 16, 11], eyes(2, 0)),
  B('head/snout', [5, 3, 3], [-2.5, 13, 18], P(0xeeeee6), [0, 16, 11], (f, _w, _h, set) => { if (f === 'front') { set(1, 0, 0x1a1a1a); set(2, 0, 0x1a1a1a); set(3, 0, 0x1a1a1a); } }),
  B('head/earL', [2, 2, 1], [-4, 20, 13], P(0xeeeee6), [0, 16, 11]), B('head/earR', [2, 2, 1], [2, 20, 13], P(0xeeeee6), [0, 16, 11]),
  ...legs(5, 9, 5, -7, 2, 5, -10, P(0xeeeee6)),
];
SZ.polar_bear = [1.4, 1.4];
const panda = (white: number, black: number, eye = 0x101010): PartSpec[] => [
  B('body', [14, 14, 20], [-7, 8, -10], P(white), undefined, (f, w, h, set) => { if (f !== 'back' && f !== 'bottom') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const z = f === 'front' ? 99 : f === 'top' ? h - 1 - y : f === 'left' ? w - 1 - x : x; if (z < 6) set(x, y, black); } }),
  B('head', [12, 10, 9], [-6, 11, 9], P(white), [0, 16, 9], (f, w, _h, set) => { if (f === 'front') { for (const [x, y] of [[2, 3], [3, 3], [2, 4], [3, 4], [2, 5], [w - 3, 3], [w - 4, 3], [w - 3, 4], [w - 4, 4], [w - 3, 5]]) set(x, y, black); set(3, 4, eye); set(w - 4, 4, eye); set(5, 7, black); set(6, 7, black); } }),
  B('head/earL', [3, 3, 1], [-6, 21, 12], [black], [0, 16, 9]), B('head/earR', [3, 3, 1], [3, 21, 12], [black], [0, 16, 9]),
  ...legs(5, 8, 5, -7, 2, 4, -9, P(black)),
];
for (const g of ['normal', 'lazy', 'worried', 'playful', 'weak', 'aggressive']) M[`panda.${g}`] = panda(0xf4f4ee, 0x1e1e20, g === 'worried' ? 0x6a6a6a : 0x101010);
M['panda.brown'] = panda(0xe8dcc8, 0x6a4a30);
SZ.panda = [1.3, 1.25];
M.goat = [
  B('body', [9, 8, 14], [-4.5, 10, -7], P(0xf0ece2)), B('head', [5, 7, 8], [-2.5, 14, 6], P(0xf0ece2), [0, 19, 7], eyes(3, 0, 0x1a1a1a, 0xc8a040)),
  B('head/hornL', [1, 5, 1], [-2, 21, 8], [0xc8c0a8, 0xb0a890], [0, 19, 7]), B('head/hornR', [1, 5, 1], [1, 21, 8], [0xc8c0a8, 0xb0a890], [0, 19, 7]),
  B('head/beard', [1, 3, 1], [-0.5, 11, 13], [0xd8d4c8], [0, 19, 7]),
  ...legs(3, 10, 3, -4, 1, 4, -6, P(0xe8e2d6), (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) set(x, h - 1, 0x4a4038); }),
];
SZ.goat = [0.9, 1.3];

// ── Aquatic ───────────────────────────────────────────────────────────────────────────────────
M.squid = [
  B('body', [12, 16, 12], [-6, 8, -6], P(0x2a4a6a), undefined, eyes(3, 1, 0x101010, 0xd0d8e0)),
  ...Array.from({ length: 8 }, (_, i) => { const a = i / 8 * Math.PI * 2, x = Math.round(Math.sin(a) * 4.5) - 1, z = Math.round(Math.cos(a) * 4.5) - 1; return B(`tent${i}`, [2, 12, 2], [x, -4, z], P(0x24405e), [x + 1, 8, z + 1]); }),
];
SZ.squid = [0.8, 0.8];
M.dolphin = [
  B('body', [8, 7, 13], [-4, 0, -6.5], P(0x6c8290), undefined, bottomShade(0xc8d0d4)),
  B('head', [8, 7, 6], [-4, 0, 6.5], P(0x6c8290), [0, 3.5, 6.5], (f, w, h, set) => { if (f === 'left' || f === 'right') set(f === 'left' ? w - 2 : 1, 3, 0x101010); if (f === 'bottom') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 0xc8d0d4); }),
  B('head/nose', [2, 2, 4], [-1, 0, 12.5], P(0x6c8290), [0, 3.5, 6.5]),
  B('tail', [4, 4, 10], [-2, 1.5, -16.5], P(0x62788a), [0, 3.5, -6.5]), B('tail/fluke', [10, 1, 4], [-5, 3, -20], P(0x5a7080), [0, 3.5, -6.5]),
  B('fin', [1, 4, 5], [-0.5, 7, -2], P(0x5a7080)), B('finL', [6, 1, 3], [-10, 1, 1], P(0x5a7080), [-4, 1.5, 2.5]), B('finR', [6, 1, 3], [4, 1, 1], P(0x5a7080), [4, 1.5, 2.5]),
];
SZ.dolphin = [0.9, 0.6];
M.turtle = [
  B('shell', [16, 5, 18], [-8, 3, -9], P(0x4a7a3a), undefined, (f, w, h, set) => { if (f === 'top') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + 1) % 5 === 0 || (y + 2) % 6 === 0) set(x, y, 0x2e5226); if (f !== 'top' && f !== 'bottom') for (let x = 0; x < w; x++) set(x, h - 1, 0xd8d0a0); }),
  B('belly', [13, 2, 15], [-6.5, 1.5, -7.5], P(0xd8d0a0)),
  B('head', [6, 5, 6], [-3, 2, 8], P(0x6aa04a), [0, 4, 8], dots(0x101010, 1, 0)),
  B('leg0', [5, 1, 8], [-12, 1, 3], P(0x6aa04a), [-7, 1.5, 5]), B('leg1', [5, 1, 8], [7, 1, 3], P(0x6aa04a), [7, 1.5, 5]),
  B('leg2', [4, 1, 6], [-10, 1, -9], P(0x6aa04a), [-6, 1.5, -6]), B('leg3', [4, 1, 6], [6, 1, -9], P(0x6aa04a), [6, 1.5, -6]),
];
SZ.turtle = [1.2, 0.4];
const AXO: Record<string, [number, number]> = { lucy: [0xf4a8c8, 0xd0407a], wild: [0x8a6a4a, 0x5a4a2a], gold: [0xf0c040, 0xd0901a], cyan: [0xd4f0f8, 0xf4a8c8], blue: [0x4a6af0, 0xf0d030] };
for (const [v, [c, gill]] of Object.entries(AXO)) {
  const pal = P(c);
  M[`axolotl.${v}`] = [
    B('body', [8, 4, 10], [-4, 1, -5], pal), B('head', [8, 5, 5], [-4, 1, 5], pal, [0, 3, 5], (f, w, _h, set) => { if (f === 'front') { set(0, 2, 0x101010); set(w - 1, 2, 0x101010); for (let x = 2; x < w - 2; x++) set(x, 3, sh(c, 0.75)); } }),
    B('head/gillL', [3, 5, 1], [-7, 3, 7], [gill], [0, 3, 5]), B('head/gillR', [3, 5, 1], [4, 3, 7], [gill], [0, 3, 5]), B('head/gillT', [8, 3, 1], [-4, 6, 7], [gill], [0, 3, 5]),
    B('tail', [1, 5, 12], [-0.5, 1, -17], pal, [0, 3, -5]),
    B('leg0', [3, 1, 2], [-7, 1, 2], pal, [-4, 1.5, 3]), B('leg1', [3, 1, 2], [4, 1, 2], pal, [4, 1.5, 3]), B('leg2', [3, 1, 2], [-7, 1, -4], pal, [-4, 1.5, -3]), B('leg3', [3, 1, 2], [4, 1, -4], pal, [4, 1.5, -3]),
  ];
}
SZ.axolotl = [0.75, 0.42];
const FROG: Record<string, [number, number]> = { temperate: [0xc8783a, 0xe8c890], cold: [0x5a8a4a, 0xc8d8b0], warm: [0xe4dcc4, 0xf4ecd8] };
for (const [v, [c, belly]] of Object.entries(FROG)) {
  const pal = P(c);
  M[`frog.${v}`] = [
    B('body', [7, 3, 9], [-3.5, 1, -4.5], pal, undefined, bottomShade(belly)), B('head', [7, 2, 7], [-3.5, 4, -2], pal, [0, 4, 0], (f, w, h, set) => { if (f === 'front') for (let x = 0; x < w; x++) set(x, h - 1, belly); }),
    B('head/eyeL', [3, 2, 2], [-3.5, 6, 2], pal, [0, 4, 0], (f, _w, _h, set) => { if (f === 'front') { set(1, 0, 0x101010); set(1, 1, 0x101010); } }),
    B('head/eyeR', [3, 2, 2], [0.5, 6, 2], pal, [0, 4, 0], (f, _w, _h, set) => { if (f === 'front') { set(1, 0, 0x101010); set(1, 1, 0x101010); } }),
    B('leg0', [2, 2, 2], [-3.5, 0, 3], pal, [-2.5, 2, 4]), B('leg1', [2, 2, 2], [1.5, 0, 3], pal, [2.5, 2, 4]),
    B('leg2', [3, 2, 4], [-5, 0, -4.5], pal, [-3.5, 2, -2.5]), B('leg3', [3, 2, 4], [2, 0, -4.5], pal, [3.5, 2, -2.5]),
  ];
}
SZ.frog = [0.5, 0.5];
M.tadpole = [B('body', [3, 2, 3], [-1.5, 0, -1], P(0x5a4a2a), undefined, dots(0x101010, 0, 0)), B('tail', [1, 2, 6], [-0.5, 0, -7], P(0x6a5a3a), [0, 1, -1])];
SZ.tadpole = [0.4, 0.3];
M.pufferfish = [
  B('body', [6, 6, 6], [-3, 0, -3], P(0xe8c830), undefined, (f, w, h, set) => { if (f === 'front') { set(0, 1, 0x101010); set(w - 1, 1, 0x101010); } if (f === 'bottom') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 0xf4ecc0); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x + y) % 3 === 0 && f !== 'bottom' && f !== 'front') set(x, y, 0xc8a020); }),
  B('tail', [1, 3, 2], [-0.5, 1.5, -5], [0x3a8ac8], [0, 3, -3]), B('finL', [1, 2, 2], [-4, 2, 0], [0x3a8ac8]), B('finR', [1, 2, 2], [3, 2, 0], [0x3a8ac8]),
];
SZ.pufferfish = [0.7, 0.7];
const TROP: Record<string, [number, number]> = { clownfish: [0xf08a2a, 0xffffff], blue_tang: [0x2a58d0, 0x101010], yellow_tang: [0xf0d030, 0xf8f0b0], butterflyfish: [0xf4f0e0, 0x101010], cichlid: [0x5ad0c8, 0xd04aa0], snapper: [0xd0402a, 0xf0d030] };
for (const [v, [c, band]] of Object.entries(TROP)) M[`tropical_fish.${v}`] = [
  B('body', [2, 5, 6], [-1, 0, -3], P(c), undefined, (f, w, h, set) => { if (f === 'left' || f === 'right') { for (let y = 0; y < h; y++) { set(2, y, band); if (v === 'clownfish' || v === 'butterflyfish') set(4, y, band); } set(f === 'left' ? w - 1 : 0, 1, 0x101010); } }),
  B('tail', [1, 4, 3], [-0.5, 0.5, -6], [band, c], [0, 2.5, -3]), B('fin', [1, 2, 4], [-0.5, 5, -2], [band]),
];
SZ.tropical_fish = [0.5, 0.4];

// ── Camel, armadillo, slime ───────────────────────────────────────────────────────────────────
const sand = P(0xd8a868);
M.camel = [
  B('body', [15, 12, 27], [-7.5, 20, -13.5], sand), B('hump', [8, 5, 10], [-4, 32, -5], P(0xc89858)),
  B('neck', [6, 14, 6], [-3, 24, 11], sand), B('head', [7, 7, 13], [-3.5, 36, 10], sand, [0, 38, 13], eyes(1, 0, 0x101010, 0xb88848)),
  B('head/earL', [3, 1, 2], [-6.5, 41, 12], sand, [0, 38, 13]), B('head/earR', [3, 1, 2], [3.5, 41, 12], sand, [0, 38, 13]),
  B('tail', [3, 12, 1], [-1.5, 14, -14.5], P(0xb88848), [0, 26, -14]),
  B('saddle', [12, 3, 10], [-6, 37, -6], [0x7a2a1a, 0x5a3014], undefined, (f, w, _h, set) => { if (f !== 'bottom') for (let x = 0; x < w; x++) set(x, 0, 0x3c44aa); }),
  ...legs(5, 21, 5, -7, 2, 7, -12, sand),
];
SZ.camel = [1.7, 2.375];
const plate = P(0xb47a6a);
M.armadillo = [
  B('body', [7, 7, 10], [-3.5, 2, -5], plate, undefined, (f, w, h, set) => { if (f !== 'bottom' && f !== 'front' && f !== 'back') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((f === 'top' ? y : x) % 3 === 0) set(x, y, 0x8a5848); if (f === 'bottom') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 0xe8b8a8); }),
  B('head', [3, 4, 4], [-1.5, 3, 5], P(0xd09484), [0, 5, 5], dots(0x101010, 1, 0)), B('head/earL', [2, 3, 1], [-2.5, 6, 6], P(0xd09484), [0, 5, 5]), B('head/earR', [2, 3, 1], [0.5, 6, 6], P(0xd09484), [0, 5, 5]),
  B('tail', [2, 1, 6], [-1, 2.5, -11], plate, [0, 3, -5]),
  ...legs(2, 2, 2, -3, 1, 2, -4, P(0xd09484)),
];
SZ.armadillo = [0.7, 0.65];
M.slime = [
  B('core', [6, 6, 6], [-3, 1, -3], [0x5ab84a, 0x4aa83a], undefined, (f, w, _h, set) => { if (f === 'front') { set(0, 1, 0x1a3a10); set(1, 1, 0x1a3a10); set(w - 1, 1, 0x1a3a10); set(w - 2, 1, 0x1a3a10); set(3, 4, 0x2a5a20); } }),
  B('body', [8, 8, 8], [-4, 0, -4], [0x7cd468, 0x6cc458, 0x8ce078]),
];
SZ.slime = [0.52, 0.52];

// ── Villager professions, trader, zombie villager, husk, stray ────────────────────────────────
const skin = [0xb18b70, 0xa87e66, 0xc09a7a];
const face: Paint = (f, w, h, set) => { if (f === 'front') { for (const x of [1, w - 3]) { set(x, Math.floor(h * 0.4), 0xd5c1b4); set(x + 1, Math.floor(h * 0.4), 0x2a6a3a); } set(2, 2, 0x5a3a2a); set(3, 2, 0x5a3a2a); set(w - 3, 2, 0x5a3a2a); set(w - 4, 2, 0x5a3a2a); } };
const robeOf = (c: number, belt = 0x5a3a1e): Paint => (f, w, h, set) => { if (f !== 'top' && f !== 'bottom') { for (let x = 0; x < w; x++) set(x, Math.floor(h * 0.45), belt); } void c; };
const villager = (robe: number, o: { head?: number[]; hat?: [V3, V3, number[]][]; apron?: number; skinC?: number[]; nose?: number[] } = {}): PartSpec[] => {
  const s = o.skinC ?? skin, rp = P(robe);
  return [
    B('head', [8, 10, 8], [-4, 24, -4], o.head ?? s, [0, 24, 0], face), B('head/nose', [2, 4, 2], [-1, 25, 4], o.nose ?? s, [0, 24, 0]),
    B('body', [8, 12, 6], [-4, 12, -3], rp, undefined, robeOf(robe)), B('robe', [8.4, 6, 6.4], [-4.2, 6, -3.2], rp),
    B('armL', [4, 8, 4], [-8, 14, -2], rp, [-6, 22, 0], (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) for (let y = h - 3; y < h; y++) set(x, y, s[0]); }),
    B('armR', [4, 8, 4], [4, 14, -2], rp, [6, 22, 0], (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) for (let y = h - 3; y < h; y++) set(x, y, s[0]); }),
    B('leg0', [4, 12, 4], [-4, 0, -2], P(sh(robe, 0.8)), [-2, 12, 0]), B('leg1', [4, 12, 4], [0, 0, -2], P(sh(robe, 0.8)), [2, 12, 0]),
    ...(o.apron !== undefined ? [B('apron', [7, 11, 0.6], [-3.5, 7, 3], P(o.apron))] : []),
    ...(o.hat ?? []).map(([size, at, pal], i) => B(`head/hat${i}`, size, at, pal, [0, 24, 0])),
  ];
};
const brim = (pal: number[], h = 1): [V3, V3, number[]] => [[12, h, 12], [-6, 33, -6], pal];
const cap = (pal: number[], tall = 3): [V3, V3, number[]] => [[8.6, tall, 8.6], [-4.3, 33, -4.3], pal];
M.villager = villager(0x73523b);
const PROF: Record<string, PartSpec[]> = {
  farmer: villager(0x7a5a3a, { hat: [brim(P(0xe8c860)), cap(P(0xd8b850), 2)], apron: 0xa88040 }),
  fisherman: villager(0x6a5a3a, { hat: [brim(P(0x3a6a5a)), cap(P(0x2a5a4a), 2)], apron: 0x8a7a50 }),
  shepherd: villager(0x7a5a3a, { hat: [cap(P(0x8a6a4a), 2)], apron: 0xe8e4dc }),
  fletcher: villager(0x6a6a3a, { hat: [cap(P(0x4a6a2a), 2), [[1, 5, 3], [3, 34, -1], [0xd02a20, 0xf0f0f0]]] }),
  librarian: villager(0x7a5a3a, { hat: [cap(P(0xb03a2a), 3)], apron: 0xd8c8a0 }),
  cartographer: villager(0x7a5a3a, { hat: [cap(P(0x3a4a7a), 2)], apron: 0xc8b890 }),
  cleric: villager(0x6a3a7a, { hat: [cap(P(0x4a2a5a), 2)] }),
  armorer: villager(0x4a4a4a, { hat: [[[8.6, 6, 1], [-4.3, 25, 4], P(0x3a3a3a)]], apron: 0x2a2a2a }),
  weaponsmith: villager(0x4a4a4a, { hat: [[[8.6, 1, 8.6], [-4.3, 29, -4.3], P(0x1a1a1a)]], apron: 0x2a2a2a }),
  toolsmith: villager(0x4a4a4a, { apron: 0x2a2a2a }),
  butcher: villager(0x7a5a3a, { hat: [[[8.6, 1.5, 8.6], [-4.3, 30, -4.3], P(0xc02a20)]], apron: 0xf0f0ec }),
  leatherworker: villager(0x7a5a3a, { apron: 0x8a5a2a }),
  mason: villager(0x7a5a3a, { apron: 0x6a6a6a }),
  nitwit: villager(0x4a7a3a),
};
for (const [p, m] of Object.entries(PROF)) M[`villager.${p}`] = m;
M.wandering_trader = villager(0x3c44aa, { apron: 0x2a3080, hat: [cap(P(0x3c44aa), 3)] });
const zskin = [0x5a8a4a, 0x527f44, 0x629352];
M.zombie_villager = villager(0x6a4a30, { skinC: zskin, nose: zskin });
SZ.zombie_villager = [0.6, 1.95]; SZ.wandering_trader = [0.6, 1.95];

/** Zombie and skeleton variants share the base model layout with new skins. */
export function undeadVariants(zombie: PartSpec[], skeleton: PartSpec[]): void {
  const recolor = (specs: PartSpec[], map: (c: number, part: string) => number): PartSpec[] => specs.map((s) => ({ ...s, pal: s.pal.map((c) => map(c, s.name ?? '')), paint: s.paint ? (f, w, h, set) => s.paint!(f, w, h, (x, y, c) => set(x, y, map(c, s.name ?? ''))) : undefined }));
  M.husk = recolor(zombie, (c) => { const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255; return g > r && g > b ? sh(0xb8a070, (g / 150)) : b > r ? sh(0x8a7a5a, b / 170) : sh(c, 0.9); });
  M.stray = recolor(skeleton, (c, part) => part.startsWith('arm') && part.includes('/') ? c : sh(c, 0.92) & 0xe0f0ff);
  M.stray.push(B('rags', [6.4, 8, 3.4], [-3.2, 15, -1.7], [0x6a8a8a, 0x5a7a7a]));
  SZ.husk = [0.6, 1.95]; SZ.stray = [0.6, 1.99];
}

/** Sheep wool in every dye colour (`sheep.<colour>`). */
export function sheepVariants(sheep: PartSpec[]): void {
  for (const [color, c] of Object.entries(DYES)) {
    if (color === 'white') continue;
    const tuft: Paint = (_f, w, h, set) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = (y + ((x / 3) & 1)) % 3; set(x, y, t === 2 ? sh(c, 0.86) : x % 3 === 0 ? sh(c, 0.94) : sh(c, hashI(x, y, 3, 9) % 4 ? 1 : 1.06)); } };
    M[`sheep.${color}`] = sheep.map((s) => s.name === 'body' || s.name === 'head/wool' ? { ...s, pal: P(c), paint: tuft } : s.name?.startsWith('leg') ? { ...s, paint: (f, w, h, set) => { s.paint?.(f, w, h, set); if (f !== 'bottom') for (let y = 0; y < (f === 'top' ? h : 6); y++) for (let x = 0; x < w; x++) set(x, y, (x + y) % 3 ? c : sh(c, 0.9)); } } : s);
  }
}

// ── Boats ─────────────────────────────────────────────────────────────────────────────────────
// A hollow hull 20×28 px (+z is the bow) with two paddles on oarlocks; one variant per wood.
const seams = (c: number): Paint => (f, w, h, set) => { if (f === 'top' || f === 'bottom') { for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (x % 4 === 3) set(x, y, c); } else for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (y % 3 === 2) set(x, y, c); };
for (const w of BOAT_WOODS) {
  const [hi, mid, lo] = BOAT_COLORS[w], pal = [mid, sh(mid, 0.96), hi, sh(mid, 1.03)], s = seams(lo), oar = [0x7a5a30, 0x6a4e28], blade = [hi, mid];
  M[`boat.${w}`] = [
    B('bottom', [20, 3, 28], [-10, 0, -14], pal, undefined, s),
    B('sideL', [2, 6, 28], [8, 3, -14], pal, undefined, s), B('sideR', [2, 6, 28], [-10, 3, -14], pal, undefined, s),
    B('bow', [16, 6, 2], [-8, 3, 12], pal, undefined, s), B('stern', [16, 6, 2], [-8, 3, -14], pal, undefined, s),
    B('paddleL', [1, 1, 16], [10.5, 7, -12], oar, [11, 7.5, 2]), B('paddleL/blade', [1, 4, 5], [10.5, 5.5, -15], blade),
    B('paddleR', [1, 1, 16], [-11.5, 7, -12], oar, [-11, 7.5, 2]), B('paddleR/blade', [1, 4, 5], [-11.5, 5.5, -15], blade),
  ];
}
SZ.boat = [1.375, 0.5625];

export const ANIMAL_MODELS = M;
export const ANIMAL_SIZES = SZ;
