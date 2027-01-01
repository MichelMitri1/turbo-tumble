/**
 * The buildings. Each is drawn in its own frame: x to the right, z out of the front, y = 0 at its
 * ground. Walls carry their windows in the shader (surfaces.ts); roofs, eaves, porches, balconies,
 * chimneys and plant are real geometry. The seed decides everything the map leaves open.
 */
import * as THREE from 'three';
import type { House } from '../world/kit';
import { mulberry } from '../world/noise';
import { lin, WHITE, type M4, type Panes, type Recorder, type RGB } from './batch';
import { banner, dark, plate, shopSign } from './signs';
import { TRIM, type Mat } from './surfaces';

/** Average colour of the photo textures, so that a wall painted '#…' comes out in that colour. */
const MEAN: Partial<Record<Mat, RGB>> = {
  concrete: [0.252, 0.23, 0.189], plaster: [0.539, 0.506, 0.444], clad: [0.385, 0.397, 0.391], shingle: [0.412, 0.403, 0.37], precast: [0.332, 0.316, 0.281], brick: [0.281, 0.221, 0.185], brickold: [0.136, 0.074, 0.048],
  stucco: [0.609, 0.597, 0.591], siding: [0.581, 0.569, 0.554], logs: [0.056, 0.033, 0.026], boards: [0.179, 0.172, 0.158], stone: [0.252, 0.215, 0.161], ribbed: [0.341, 0.341, 0.341], rust: [0.098, 0.023, 0.01],
  claytile: [0.299, 0.083, 0.025], slate: [0.155, 0.155, 0.148], rock: [0.231, 0.143, 0.083], strata: [0.21, 0.09, 0.033], pale: [0.34, 0.215, 0.112],
};
export function hue(mat: Mat, hex: string, k = 1): RGB {
  const c = lin(hex),
    m = MEAN[mat];
  return m ? (c.map((v, i) => Math.min(2, (v * k) / m[i]!)) as RGB) : k === 1 ? c : lin(hex, k);
}
const turn = (m: M4, x: number, y: number, z: number, yaw: number): THREE.Matrix4 => {
  const q = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
  return m ? q.premultiply(m) : q;
};
const METAL: RGB = [0.42, 0.44, 0.46],
  DARK: RGB = [0.035, 0.037, 0.04],
  TAR: RGB = [0.085, 0.085, 0.088],
  GLASS: RGB = [0.03, 0.04, 0.045],
  OFFWHITE: RGB = [0.62, 0.61, 0.57];

type Rnd = () => number;
const pick = <T,>(r: Rnd, l: readonly T[]): T => l[Math.floor(r() * l.length)]!;

/** Four walls; panes per side or none. */
function shell(R: Recorder, m: M4, mat: Mat, col: RGB, w: number, d: number, y0: number, y1: number, f: Panes | null, s: Panes | null, b: Panes | null = s, cx = 0, cz = 0, edge = 0.5): void {
  const x = w / 2,
    z = d / 2;
  R.wall(mat, m, cx - x, cz + z, cx + x, cz + z, y0, y1, col, f, edge);
  R.wall(mat, m, cx + x, cz + z, cx + x, cz - z, y0, y1, col, s, edge);
  R.wall(mat, m, cx + x, cz - z, cx - x, cz - z, y0, y1, col, b, edge);
  R.wall(mat, m, cx - x, cz - z, cx - x, cz + z, y0, y1, col, s, edge);
}
/** Footing that reaches into sloping ground. */
const footing = (R: Recorder, m: M4, w: number, d: number, up = 0.25, cx = 0, cz = 0, col: RGB = [1.1, 1.1, 1.1]) => R.box('concrete', m, cx, (up - 1.6) / 2, cz, w + 0.12, 1.6 + up, d + 0.12, col);
/** Flat roof with a parapet and what stands on it. */
function flat(R: Recorder, m: M4, rnd: Rnd, w: number, d: number, y: number, o: { par?: number; col?: RGB; mat?: Mat; plant?: number; cx?: number; cz?: number } = {}): void {
  const p = o.par ?? 0.7,
    cx = o.cx ?? 0,
    cz = o.cz ?? 0,
    mat = o.mat ?? 'concrete',
    col = o.col ?? ([1.5, 1.5, 1.5] as RGB);
  R.box('flat', m, cx, y + 0.04, cz, w - 0.2, 0.08, d - 0.2, TAR, 1, 'brlfk');
  for (const [x, z, a, b] of [[w / 2, 0, 0.3, d + 0.3], [-w / 2, 0, 0.3, d + 0.3], [0, d / 2, w, 0.3], [0, -d / 2, w, 0.3]] as number[][]) R.box(mat, m, cx + x!, y + p / 2 - 0.1, cz + z!, a!, p + 0.2, b!, col, 1, '');
  const n = Math.round((o.plant ?? 1) * Math.min(6, (w * d) / 60));
  for (let k = 0; k < n; k++) {
    const x = cx + (rnd() - 0.5) * (w - 4),
      z = cz + (rnd() - 0.5) * (d - 4);
    const q = rnd();
    if (q < 0.55) {
      const a = 1.2 + rnd() * 1.2,
        b = 1 + rnd() * 0.8;
      R.box('flat', m, x, y + 0.75, z, a, 1.1, b, [0.42, 0.43, 0.43]);
      R.cyl('flat', m, x, y + 1.3, z, 0.4, 0.4, 0.08, 10, DARK);
    } else if (q < 0.8) {
      R.cyl('steel', m, x, y, z, 0.12, 0.12, 1.1, 7, METAL);
      R.cyl('steel', m, x, y + 1.1, z, 0.24, 0.1, 0.22, 8, METAL);
    } else R.box('flat', m, x, y + 0.25, z, 1.3, 0.4, 1.3, [0.5, 0.52, 0.53]);
  }
}
/** Pitched roof with its gable walls; the ridge runs along z, or along x. */
function gable(R: Recorder, m: M4, wall: Mat, col: RGB, roof: Mat, rcol: RGB, w: number, d: number, y: number, rise: number, over: number, along: 'x' | 'z', o: { edge?: RGB; hip?: number; thick?: number } = {}): void {
  const q = along === 'x' ? turn(m, 0, 0, 0, Math.PI / 2) : m;
  const a = along === 'x' ? d : w,
    b = along === 'x' ? w : d;
  R.roof(roof, q, 0, y, 0, a, b, rise, over, rcol, o);
  if (o.hip) return;
  R.tri(wall, q, [-a / 2, y, b / 2], [a / 2, y, b / 2], [0, y + rise, b / 2], col);
  R.tri(wall, q, [a / 2, y, -b / 2], [-a / 2, y, -b / 2], [0, y + rise, -b / 2], col);
}
function door(R: Recorder, m: M4, x: number, z: number, w: number, h: number, col: RGB, o: { y?: number; trim?: RGB; glass?: boolean; face?: number } = {}): void {
  const q = turn(m, x, o.y ?? 0, z, o.face ?? 0),
    t = o.trim ?? OFFWHITE;
  R.box('flat', q, 0, h / 2 + 0.04, 0.02, w + 0.28, h + 0.24, 0.1, t);
  R.box('gloss', q, 0, h / 2, 0.06, w, h, 0.08, col);
  if (o.glass) R.panel('glass', q, 0, h * 0.56, 0.105, w - 0.3, h * 0.72, 0, GLASS);
  else for (const s of [-1, 1]) for (const u of [0.28, 0.7]) R.box('gloss', q, s * w * 0.22, h * u, 0.1, w * 0.3, h * 0.3, 0.03, col.map((v) => v * 1.25) as RGB);
  R.cyl('steel', q, w * 0.4, h * 0.46, 0.14, 0.03, 0.03, 0.06, 6, [0.6, 0.5, 0.25], { axis: 'z' });
}
/** Roller or sectional door. */
function shutter(R: Recorder, m: M4, x: number, y: number, z: number, w: number, h: number, col: RGB, face = 0): void {
  const q = turn(m, x, y, z, face);
  R.box('flat', q, 0, h / 2 + 0.06, 0, w + 0.36, h + 0.2, 0.16, [0.3, 0.31, 0.32]);
  const n = Math.round(h / 0.55);
  for (let k = 0; k < n; k++) R.box('gloss', q, 0, ((k + 0.5) * h) / n, 0.1, w, h / n - 0.035, 0.07, col);
}
function awning(R: Recorder, m: M4, x: number, y: number, z: number, w: number, out: number, col: RGB, stripe?: RGB): void {
  const n = stripe ? Math.max(3, Math.round(w / 0.5)) : 1;
  for (let k = 0; k < n; k++) {
    const x0 = x - w / 2 + (w * k) / n,
      x1 = x - w / 2 + (w * (k + 1)) / n,
      c = stripe && k % 2 ? stripe : col;
    R.quad('flat', m, [x0, y - out * 0.42, z + out], [x1, y - out * 0.42, z + out], [x0, y, z], [x1, y, z], c);
    R.quad('flat', m, [x1, y - out * 0.42 - 0.02, z + out], [x0, y - out * 0.42 - 0.02, z + out], [x1, y - 0.02, z], [x0, y - 0.02, z], c.map((v) => v * 0.6) as RGB);
    R.quad('flat', m, [x0, y - out * 0.42 - 0.24, z + out], [x1, y - out * 0.42 - 0.24, z + out], [x0, y - out * 0.42, z + out], [x1, y - out * 0.42, z + out], c);
  }
  for (const s of [-1, 1]) R.tri('flat', m, s > 0 ? [x + w / 2, y - out * 0.42, z + out] : [x - w / 2, y, z], s > 0 ? [x + w / 2, y - 0.04, z] : [x - w / 2, y - out * 0.42, z + out], s > 0 ? [x + w / 2, y, z] : [x - w / 2, y - out * 0.42, z], col);
}
function balcony(R: Recorder, m: M4, x: number, y: number, z: number, w: number, out: number, kind: number): void {
  R.box('concrete', m, x, y - 0.09, z + out / 2, w, 0.18, out, [1.7, 1.7, 1.7], 1, '');
  if (kind === 0) {
    R.box('flat', m, x, y + 1.02, z + out - 0.03, w, 0.05, 0.05, DARK, 1, '');
    for (const s of [-1, 1]) R.box('flat', m, x + s * (w / 2 - 0.03), y + 1.02, z + out / 2, 0.05, 0.05, out, DARK, 1, '');
    const n = Math.round(w / 0.22);
    for (let k = 0; k <= n; k++) R.box('flat', m, x - w / 2 + 0.03 + ((w - 0.06) * k) / n, y + 0.5, z + out - 0.03, 0.022, 1.02, 0.022, DARK, 1, 'tb');
  } else if (kind === 1) {
    R.box('glass', m, x, y + 0.52, z + out - 0.03, w, 1.0, 0.03, [0.12, 0.16, 0.17], 1, '');
    R.box('steel', m, x, y + 1.05, z + out - 0.03, w, 0.05, 0.06, METAL, 1, '');
  } else R.box('concrete', m, x, y + 0.5, z + out - 0.06, w, 1.0, 0.12, [1.8, 1.8, 1.8], 1, '');
}
const chimney = (R: Recorder, m: M4, x: number, z: number, y0: number, y1: number, col: RGB, w = 0.75) => {
  R.box('brick', m, x, (y0 + y1) / 2, z, w, y1 - y0, w * 0.8, col);
  R.box('concrete', m, x, y1 + 0.06, z, w + 0.16, 0.14, w * 0.8 + 0.16, WHITE, 1, '');
  for (const s of [-1, 1]) R.cyl('claytile', m, x + s * w * 0.22, y1 + 0.1, z, 0.1, 0.08, 0.34, 8, WHITE);
};
const downpipe = (R: Recorder, m: M4, x: number, z: number, h: number) => R.cyl('flat', m, x, 0, z, 0.05, 0.05, h, 6, [0.3, 0.3, 0.3], { cap: false });
const steps = (R: Recorder, m: M4, x: number, z: number, w: number, n = 2) => {
  for (let k = 0; k < n; k++) R.box('concrete', m, x, -0.35 + (n - k) * 0.08, z + 0.18 + k * 0.3, w, 0.7 + 0.0, 0.36, [1.5, 1.5, 1.5]);
};

const BRICKS = ['#8c5a44', '#9a5a40', '#7a4636', '#a87358', '#b58d6c', '#6e4a3c'];
const PLASTERS = ['#d9cdb4', '#c9b48f', '#e3ded1', '#b8a58c', '#a8b0a8', '#d2a988', '#c7c0b2'];
const SIDINGS = ['#e6e4dc', '#c8d0ce', '#8fa3ad', '#b7a98c', '#76836f', '#d8c9a0', '#8e4a3c', '#54606a'];
const DOORS = ['#5a1d18', '#1d3a52', '#22402f', '#2b2623', '#6b4a22', '#8a3a1c'];
const AWN: [string, string | undefined][] = [['#8a2f22', undefined], ['#2e4d3a', '#e8e2d0'], ['#c7b48a', undefined], ['#24405c', '#e8e2d0'], ['#7c1f2a', '#efe9da'], ['#b86a24', undefined]];

/** Wall material and paint from the map's wish or the seed. */
function facing(b: House, rnd: Rnd, list: Mat[], paints: Partial<Record<Mat, string[]>>): [Mat, RGB] {
  const mat = (b.wall as Mat | undefined) ?? pick(rnd, list);
  const hex = b.color ?? pick(rnd, paints[mat] ?? ['#c8c2b4']);
  const k = 0.9 + rnd() * 0.2;
  return [mat, hue(mat, hex, k)];
}
const trimOf = (b: House, fallback: number): number => TRIM[(b.trim ?? '') as keyof typeof TRIM] ?? fallback;

type Draw = (R: Recorder, m: M4, b: House, rnd: Rnd) => void;

/** Shops and flats over them: a main street. */
const shop: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const [mat, col] = facing(b, rnd, ['brick', 'brickold', 'brick', 'stucco', 'plaster'], { brick: BRICKS, brickold: ['#8a5644', '#7a4a3a', '#a06a50'], stucco: PLASTERS, plaster: PLASTERS });
  const g = Math.min(4.2, h),
    trim = trimOf(b, pick(rnd, [0, 2, 3, 4, 1]));
  const seed = b.seed % 97;
  const frame = pick(rnd, ['#1f2a26', '#2c211b', '#1d2733', '#3a3630', '#4a1c18', '#23262a']);
  footing(R, m, w, d);
  R.wall('plaster', m, -w / 2, d / 2, w / 2, d / 2, 0, g, hue('plaster', frame), { bay: 2.6, floor: g, w: 2.2, h: g - 1.55, up: -0.35, kind: 3, trim: 2, seed }, 0.45);
  const side: Panes = { bay: 3.6, floor: 3.4, w: 1.1, h: 1.6, trim, seed: seed + 3, kind: 1 };
  R.wall(mat, m, w / 2, d / 2, w / 2, -d / 2, 0, h, col, rnd() > 0.5 ? side : null);
  R.wall(mat, m, w / 2, -d / 2, -w / 2, -d / 2, 0, h, col, side);
  R.wall(mat, m, -w / 2, -d / 2, -w / 2, d / 2, 0, h, col, rnd() > 0.5 ? side : null);
  if (h > g + 1.5) {
    const kind = pick(rnd, [1, 1, 5, 4] as const);
    R.wall(mat, m, -w / 2, d / 2, w / 2, d / 2, g, h, col, { bay: 2.3 + rnd() * 0.7, floor: 3.4, w: 1.05 + rnd() * 0.25, h: 1.75 + rnd() * 0.25, kind, trim, seed });
  }
  for (const s of [-1, 1]) R.box(mat, m, s * (w / 2 - 0.24), g / 2, d / 2 + 0.06, 0.48, g, 0.16, col);
  // Entrance between the windows.
  door(R, m, (rnd() - 0.5) * (w - 4), d / 2 + 0.05, 1.1, 2.3, lin(frame, 1.6), { glass: true, trim: lin(frame) });
  const sw = Math.min(w - 1, 8);
  R.box('flat', m, 0, g - 0.42, d / 2 + 0.08, w - 0.4, 0.98, 0.18, lin(frame, 1.2));
  R.panel('signs', m, 0, g - 0.42, d / 2 + 0.18, sw, sw / 8, 0, WHITE, shopSign(b.sign ?? 'GENERAL STORE'));
  R.box('concrete', m, 0, g + 0.1, d / 2 + 0.12, w + 0.1, 0.16, 0.34, [1.9, 1.9, 1.85], 1, '');
  if (rnd() > 0.4) {
    const [a, c] = pick(rnd, AWN);
    awning(R, m, 0, g - 0.95, d / 2 + 0.14, w - 0.9, 1.35, lin(a), c ? lin(c) : undefined);
  } else {
    // A sign that hangs over the pavement.
    R.box('flat', m, w / 2 - 0.9, g + 0.75, d / 2 + 0.6, 0.05, 0.05, 1.1, DARK, 1, '');
    R.cyl('flat', m, w / 2 - 0.86, g + 0.25, d / 2 + 0.75, 0.42, 0.42, 0.08, 16, lin(frame, 1.5), { axis: 'x' });
  }
  // Cornice.
  const par = 0.7 + rnd() * 0.8;
  flat(R, m, rnd, w, d, h, { par, mat, col, plant: 0.8 });
  R.box('concrete', m, 0, h + par - 0.02, d / 2 + 0.1, w + 0.36, 0.2, 0.5, [1.7, 1.68, 1.6], 1, '');
  R.box('concrete', m, 0, h + par - 0.24, d / 2 + 0.08, w + 0.16, 0.14, 0.32, [1.6, 1.58, 1.5], 1, '');
  if (rnd() > 0.5) for (let x = -w / 2 + 0.4; x < w / 2; x += 0.62) R.box('concrete', m, x, h + par - 0.38, d / 2 + 0.1, 0.16, 0.2, 0.26, [1.6, 1.58, 1.5], 1, '');
  downpipe(R, m, -w / 2 + 0.1, d / 2 + 0.2, h);
};

/** Apartment house, plain or with balconies. */
const flats: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const [mat, col] = facing(b, rnd, ['brick', 'stucco', 'precast', 'brickold'], { brick: BRICKS, stucco: PLASTERS, brickold: ['#8a5644', '#7a4a3a', '#a06a50'], precast: ['#a7a39a', '#8f9498', '#bdb5a5'] });
  const trim = trimOf(b, pick(rnd, [0, 1, 2, 8]));
  const seed = b.seed % 97,
    fl = 3.05,
    n = Math.max(1, Math.round((h - 0.4) / fl)),
    f = (h - 0.4) / n;
  footing(R, m, w, d, 0.4);
  const big = rnd() > 0.45 && !b.o.plain;
  const P: Panes = { bay: big ? 3.6 : 2.7, floor: f, w: big ? 2.2 : 1.15, h: big ? 2.05 : 1.55, up: big ? -0.1 : 0.05, trim, seed, kind: 1 };
  shell(R, m, mat, col, w, d, 0.4, h, P, { ...P, w: 1.15, h: 1.5, bay: 3.4 }, P);
  R.box(mat, m, 0, 0.2, 0, w, 0.4, d, col, 1, 'tb');
  if (big) {
    const bays = Math.max(1, Math.round((w - 1) / P.bay)),
      kind = Math.floor(rnd() * 3),
      every = rnd() > 0.5 ? 1 : 2;
    for (let q = 1; q < n; q++) for (let k = 0; k < bays; k += every) balcony(R, m, -w / 2 + 0.5 + ((k + 0.5) * (w - 1)) / bays, 0.4 + q * f + 0.05, d / 2, Math.min(3, (w - 1) / bays - 0.3), 1.35, kind);
  } else if (mat === 'brick' || mat === 'brickold') {
    R.box('concrete', m, 0, 0.4 + f, 0, w + 0.14, 0.24, d + 0.14, [1.8, 1.78, 1.7], 1, 'tb');
    if (h > 11 && rnd() > 0.5) {
      // Fire escape.
      const x = (rnd() > 0.5 ? 1 : -1) * (w / 2 - 2.4);
      for (let q = 1; q < n; q++) {
        const y = 0.45 + q * f;
        R.box('steel', m, x, y, d / 2 + 0.55, 2.6, 0.05, 1.05, DARK, 1, '');
        for (const yy of [0.5, 0.95]) R.box('flat', m, x, y + yy, d / 2 + 1.06, 2.6, 0.035, 0.035, DARK, 1, '');
        for (const s of [-1, 0, 1]) R.box('flat', m, x + s * 1.28, y + 0.48, d / 2 + 1.06, 0.035, 0.96, 0.035, DARK, 1, '');
        if (q > 1) R.beam('flat', m, [x - 1.0, y - f + 0.05, d / 2 + 0.75], [x + 1.0, y, d / 2 + 0.75], 0.06, DARK, 0.5);
      }
    }
  }
  const x = big ? 0 : (rnd() - 0.5) * 2;
  steps(R, m, x, d / 2, 2.2, 3);
  door(R, m, x, d / 2, 1.5, 2.3, lin(pick(rnd, DOORS)), { glass: true, y: 0.1 });
  R.box('concrete', m, x, 2.85, d / 2 + 0.7, 2.6, 0.18, 1.5, [1.8, 1.8, 1.8], 1, '');
  flat(R, m, rnd, w, d, h, { par: 0.8, mat, col, plant: 1 });
  R.box(mat, m, (rnd() - 0.5) * w * 0.4, h + 1.4, 0, 3, 2.8, 3.4, col);
};

/** Detached house: porch or garage wing, gabled or hipped. */
const house: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const [mat, col] = facing(b, rnd, ['siding', 'siding', 'brick', 'stucco', 'siding'], { siding: SIDINGS, brick: BRICKS, stucco: PLASTERS });
  const trim = trimOf(b, pick(rnd, [0, 0, 3, 2])),
    seed = b.seed % 97;
  const rmat: Mat = (b.roof as Mat) ?? pick(rnd, ['shingle', 'shingle', 'slate'] as Mat[]);
  const rcol: RGB = b.o.roofColor ? hue(rmat, String(b.o.roofColor)) : rmat === 'shingle' ? hue('shingle', pick(rnd, ['#4a4541', '#5b4a3e', '#3d4448', '#6a4438']), 1) : [1, 1, 1];
  const n = Math.max(1, Math.round(h / 2.9)),
    P: Panes = { bay: 3, floor: h / n, w: 1.15, h: 1.4, up: 0.1, trim, seed, kind: rnd() > 0.6 ? 4 : 1 };
  footing(R, m, w, d, 0.35);
  shell(R, m, mat, col, w, d, 0.3, h, P, { ...P, kind: 1, bay: 3.4 }, P);
  const edge: RGB = trim === 2 ? [0.06, 0.06, 0.065] : OFFWHITE;
  const along: 'x' | 'z' = rnd() > 0.3 ? 'x' : 'z';
  const span = along === 'x' ? d : w,
    rise = Math.min(4.2, span * (0.28 + rnd() * 0.16));
  gable(R, m, mat, col, rmat, rcol, w, d, h, rise, 0.5, along, { edge, hip: rnd() > 0.72 ? span * 0.42 : 0, thick: 0.2 });
  if (mat === 'siding' || mat === 'stucco') for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as number[][]) R.box('flat', m, x! * (w / 2 - 0.05), h / 2 + 0.15, z! * (d / 2 - 0.05), 0.16, h - 0.3, 0.16, edge, 1, 'tb');
  if (rnd() > 0.35) chimney(R, m, w * (0.18 + rnd() * 0.2) * (rnd() > 0.5 ? 1 : -1), -d * 0.18, h - 0.2, h + rise + 0.7, hue('brick', pick(rnd, BRICKS)));
  const left = b.o.wing === 'left';
  const wing = b.o.wing ? (left ? -1 : 1) * (w / 2 - 2.6) : 0;
  if (b.o.wing) {
    // Garage wing with its own gable over the drive.
    const q = turn(m, wing, 0, d / 2 + 1.6, 0);
    footing(R, q, 5.2, 3.6);
    R.wall(mat, q, -2.6, 1.7, 2.6, 1.7, 0, 2.9, col);
    R.wall(mat, q, 2.6, 1.7, 2.6, -1.7, 0, 2.9, col, { bay: 2.4, floor: 2.9, w: 0.9, h: 1.1, trim, seed });
    R.wall(mat, q, -2.6, -1.7, -2.6, 1.7, 0, 2.9, col);
    R.roof(rmat, q, 0, 2.9, -0.4, 5.2, 4.2, 1.7, 0.4, rcol, { edge, thick: 0.2 });
    R.tri(mat, q, [-2.6, 2.9, 1.7], [2.6, 2.9, 1.7], [0, 4.6, 1.7], col);
    shutter(R, q, 0, 0, 1.68, 4.4, 2.3, edge);
  }
  const px = b.o.wing ? -wing * 0.35 : 0;
  const pw = b.o.wing ? w - 6.4 : w * (rnd() > 0.5 ? 0.92 : 0.45);
  // Porch.
  const pd = 2.1;
  R.box('boards', m, px, 0.16, d / 2 + pd / 2, pw, 0.3, pd, [1.6, 1.55, 1.5]);
  R.box('concrete', m, px, -0.4, d / 2 + pd / 2, pw - 0.2, 0.82, pd - 0.2, [0.8, 0.8, 0.8]);
  const posts = Math.max(2, Math.round(pw / 2.6) + 1);
  for (let k = 0; k < posts; k++) {
    const x = px - pw / 2 + 0.12 + ((pw - 0.24) * k) / (posts - 1);
    R.box('flat', m, x, 1.6, d / 2 + pd - 0.14, 0.15, 2.6, 0.15, edge, 1, 'tb');
    if (k && Math.abs(x - (pw - 0.24) / (posts - 1) / 2 - px) > 1) {
      const c = x - (pw - 0.24) / (posts - 1) / 2,
        l = (pw - 0.24) / (posts - 1) - 0.15;
      for (const y of [0.5, 1.15]) R.box('flat', m, c, y, d / 2 + pd - 0.14, l, 0.06, 0.06, edge, 1, '');
      for (let u = -l / 2 + 0.12; u < l / 2; u += 0.2) R.box('flat', m, c + u, 0.82, d / 2 + pd - 0.14, 0.035, 0.6, 0.035, edge, 1, 'tb');
    }
  }
  R.quad(rmat, m, [px - pw / 2 - 0.3, 2.82, d / 2 + pd + 0.3], [px + pw / 2 + 0.3, 2.82, d / 2 + pd + 0.3], [px - pw / 2 - 0.3, 3.5, d / 2], [px + pw / 2 + 0.3, 3.5, d / 2], rcol, [0, 0, pw + 0.6, pd + 0.5]);
  R.box('flat', m, px, 2.76, d / 2 + pd / 2 + 0.12, pw + 0.5, 0.14, pd + 0.3, edge, 1, 't');
  steps(R, m, px, d / 2 + pd, 1.5, 3);
  door(R, m, px, d / 2, 1.0, 2.1, lin(pick(rnd, DOORS)), { y: 0.3, trim: edge });
};

/** Mediterranean house: lime walls, tiled hip roof, shutters. */
const villa: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const mat: Mat = (b.wall as Mat) ?? (rnd() > 0.75 ? 'stone' : 'stucco');
  const col = mat === 'stone' ? ([1.5, 1.45, 1.4] as RGB) : hue('stucco', b.color ?? pick(rnd, ['#e8dcc4', '#e3c9a0', '#dba883', '#efe8da', '#d9b98c', '#e0a98a', '#e9d5b5', '#c98f6e']));
  const trim = trimOf(b, pick(rnd, [4, 5, 6, 4, 0, 8])),
    seed = b.seed % 97;
  const n = Math.max(1, Math.round(h / 3)),
    P: Panes = { bay: 2.7, floor: h / n, w: 0.95, h: 1.5, trim, seed, kind: 4 };
  footing(R, m, w, d, 0.3);
  R.wall(mat, m, -w / 2, d / 2, w / 2, d / 2, 0, h, col, P);
  R.wall(mat, m, w / 2, d / 2, w / 2, -d / 2, 0, h, col, rnd() > 0.4 ? { ...P, bay: 3.6 } : null);
  R.wall(mat, m, w / 2, -d / 2, -w / 2, -d / 2, 0, h, col, P);
  R.wall(mat, m, -w / 2, -d / 2, -w / 2, d / 2, 0, h, col, rnd() > 0.4 ? { ...P, bay: 3.6 } : null);
  const rc: RGB = [0.95 + rnd() * 0.4, 0.95 + rnd() * 0.35, 0.95 + rnd() * 0.3];
  if (b.o.flat || rnd() < 0.14) {
    flat(R, m, rnd, w, d, h, { par: 0.9, mat, col, plant: 0.4 });
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as number[][]) R.box('flat', m, x! * w * 0.3, h + 1.3, z! * d * 0.28, 0.12, 2.5, 0.12, lin('#6b4a30'));
    for (let k = 0; k < 7; k++) R.box('flat', m, 0, h + 2.6, (k - 3) * d * 0.1, w * 0.72, 0.09, 0.09, lin('#6b4a30'), 1, '');
  } else {
    const along = w > d ? 'x' : 'z';
    gable(R, m, mat, col, 'claytile', rc, w, d, h, Math.min(w, d) * 0.22, 0.55, along, { hip: rnd() > 0.45 ? Math.min(w, d) * 0.5 : 0, edge: lin('#a89070'), thick: 0.14 });
  }
  const x = (rnd() - 0.5) * (w - 4);
  door(R, m, x, d / 2, 1.15, 2.3, lin(pick(rnd, ['#3b5a4a', '#33506b', '#5b3a22', '#6d2a1e'])), { trim: [0.5, 0.45, 0.36] });
  R.box('stone', m, x, 0.02, d / 2 + 0.4, 1.8, 0.2, 0.8, [1.5, 1.4, 1.3]);
  if (n > 1 && rnd() > 0.35) balcony(R, m, x, h / n + 0.12, d / 2, 2.6, 1.0, 0);
  if (rnd() > 0.6) awning(R, m, -x * 0.6, 2.75, d / 2, 2.8, 1.5, lin(pick(rnd, ['#c9772e', '#2f5f7a', '#d9c8a0', '#8a2f22'])), lin('#efe8d8'));
  if (rnd() > 0.5) chimney(R, m, w * 0.28, 0, h, h + 1.9, hue('brick', '#c79b78'), 0.6);
};

const cabin: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const mat: Mat = (b.wall as Mat) ?? pick(rnd, ['logs', 'logs', 'boards'] as Mat[]);
  const col: RGB = b.color ? hue(mat, b.color) : mat === 'logs' ? [2, 1.95, 1.8] : hue('boards', pick(rnd, ['#5a4030', '#7a5a3c', '#3f4a44', '#6b2a20']));
  const trim = trimOf(b, pick(rnd, [4, 7, 0, 6])),
    seed = b.seed % 97;
  const P: Panes = { bay: 2.9, floor: Math.max(2.6, h), w: 1.15, h: 1.2, trim, seed, kind: 1 };
  R.box('stone', m, 0, -0.35, 0, w + 0.2, 1.5, d + 0.2, [1.2, 1.15, 1.1]);
  shell(R, m, mat, col, w, d, 0.35, h + 0.3, P, P, P);
  const rise = w * 0.42;
  const rmat = (b.roof as Mat) ?? pick(rnd, ['shingle', 'ribbed', 'slate'] as Mat[]);
  const rc = rmat === 'ribbed' ? hue('ribbed', pick(rnd, ['#35503c', '#6d2c22', '#4a4d50'])) : ([0.55, 0.52, 0.5] as RGB);
  // Gable to the front, deep eaves over a porch.
  R.roof(rmat, m, 0, h + 0.3, 1, w, d + 2, rise, 0.7, rc, { edge: lin('#4a3526'), thick: 0.24 });
  R.tri(mat, m, [-w / 2, h + 0.3, d / 2], [w / 2, h + 0.3, d / 2], [0, h + 0.3 + rise, d / 2], col);
  R.tri(mat, m, [w / 2, h + 0.3, -d / 2], [-w / 2, h + 0.3, -d / 2], [0, h + 0.3 + rise, -d / 2], col);
  R.box('glass', m, 0, h + 0.3 + rise * 0.36, d / 2 + 0.02, 1.4, 1.1, 0.06, GLASS);
  R.box('boards', m, 0, 0.22, d / 2 + 1, w, 0.26, 2, [1.1, 0.95, 0.8]);
  for (const s of [-1, 1]) {
    R.cyl('logs', m, s * (w / 2 - 0.2), -0.6, d / 2 + 1.8, 0.13, 0.12, h + 1.2, 8, [2, 1.9, 1.7]);
    R.box('boards', m, s * (w / 4 + 0.35), 1.1, d / 2 + 1.85, w / 2 - 0.9, 0.09, 0.09, [1.1, 0.95, 0.8], 1, '');
    R.box('boards', m, s * (w / 4 + 0.35), 0.7, d / 2 + 1.85, w / 2 - 0.9, 0.09, 0.09, [1.1, 0.95, 0.8], 1, '');
  }
  door(R, m, 0, d / 2, 1.0, 2.05, lin(pick(rnd, DOORS)), { y: 0.35, trim: lin('#4a3526') });
  steps(R, m, 0, d / 2 + 2, 1.4, 2);
  R.box('stone', m, w / 2 + 0.35, (h + rise + 1) / 2, -d * 0.1, 0.8, h + rise + 1.4, 1.5, [1.3, 1.2, 1.1]);
};

/** High-rise: five families by seed. */
const tower: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const type = typeof b.o.type === 'number' ? b.o.type : Math.floor(rnd() * 6);
  const seed = b.seed % 97;
  const pod = Math.min(h * 0.4, 5 + Math.floor(rnd() * 3) * 4);
  footing(R, m, w, d, 0.2);
  const shopw: Panes = { bay: 4, floor: pod > 7 ? pod / Math.round(pod / 4.2) : pod, w: 3.6, h: Math.min(3.2, pod - 1), kind: 3, trim: 2, seed };
  R.box('precast', m, 0, pod + 0.15, 0, w + 0.5, 0.3, d + 0.5, [1.2, 1.2, 1.2], 1, '');
  shell(R, m, 'precast', hue('precast', pick(rnd, ['#4a4c50', '#6e6a62', '#2b2d31', '#8a857a'])), w, d, 0, pod, shopw, shopw, shopw);
  if (b.sign) R.panel('signs', m, 0, pod - 0.65, d / 2 + 0.05, Math.min(9, w * 0.6), Math.min(9, w * 0.6) / 8, 0, WHITE, shopSign(b.sign));
  R.box('steel', m, 0, 3.3, d / 2 + 1, Math.min(7, w * 0.35), 0.14, 2, METAL, 1, '');
  const up = (cx: number, cz: number, ww: number, dd: number, y0: number, y1: number) => {
    if (type === 0) {
      // Dark glass with fins.
      const P: Panes = { bay: 1.6, floor: 3.9, w: 1.5, h: 3.1, up: 0.2, kind: 2, trim: 2, seed };
      shell(R, m, 'precast', hue('precast', pick(rnd, ['#22282e', '#2c3a44', '#3a3f45'])), ww, dd, y0, y1, P, P, P, cx, cz, 0.3);
      for (let x = -ww / 2; x <= ww / 2 + 0.1; x += ww / Math.round(ww / 4.8)) for (const s of [-1, 1]) R.box('steel', m, cx + x, (y0 + y1) / 2, cz + s * (dd / 2 + 0.14), 0.14, y1 - y0, 0.3, [0.2, 0.22, 0.24], 1, 'tb');
    } else if (type === 1) {
      // Masonry with punched windows, piers and a stepped top.
      const [mat, hex] = pick(rnd, [['brick', '#9a7358'], ['brickold', '#8a5a46'], ['stone', '#b9a98c'], ['brick', '#b8a486']] as [Mat, string][]);
      const P: Panes = { bay: 2.1, floor: 3.5, w: 1.15, h: 2.0, kind: 1, trim: 1, seed };
      const c = hue(mat, hex);
      shell(R, m, mat, c, ww, dd, y0, y1, P, P, P, cx, cz);
      const n = Math.max(2, Math.round(ww / 5)),
        k = Math.max(2, Math.round(dd / 5));
      for (let q = 0; q <= n; q++) for (const s of [-1, 1]) R.box(mat, m, cx - ww / 2 + (ww * q) / n, (y0 + y1) / 2 + 0.6, cz + s * (dd / 2 + 0.05), 0.55, y1 - y0 + 1.2, 0.35, c);
      for (let q = 1; q < k; q++) for (const s of [-1, 1]) R.box(mat, m, cx + s * (ww / 2 + 0.05), (y0 + y1) / 2 + 0.6, cz - dd / 2 + (dd * q) / k, 0.35, y1 - y0 + 1.2, 0.55, c);
    } else if (type === 2) {
      // Flats with balconies on every floor.
      const f = 3.1,
        n = Math.round((y1 - y0) / f),
        P: Panes = { bay: 3.4, floor: f, w: 2.6, h: 2.1, up: -0.1, kind: 1, trim: 8, seed };
      shell(R, m, 'stucco', hue('stucco', pick(rnd, ['#d8d4ca', '#b9bdc0', '#cdb79a'])), ww, dd, y0, y1, P, { ...P, bay: 4.2, w: 1.4 }, P, cx, cz);
      for (let q = 0; q < n; q++) for (const s of [-1, 1]) {
        const y = y0 + q * f + 0.05;
        R.box('concrete', m, cx, y, cz + s * (dd / 2 + 0.7), ww * 0.86, 0.2, 1.4, [2, 2, 2], 1, '');
        R.box('glass', m, cx, y + 0.6, cz + s * (dd / 2 + 1.36), ww * 0.86, 1.0, 0.05, [0.16, 0.22, 0.23], 1, '');
      }
    } else if (type === 3) {
      // White frame, deep bays.
      const P: Panes = { bay: 3.2, floor: 3.8, w: 2.6, h: 2.8, kind: 2, trim: 1, seed };
      const c: RGB = hue('precast', pick(rnd, ['#d5d2c8', '#b5a88f', '#c9c4ba']));
      shell(R, m, 'precast', c, ww, dd, y0, y1, P, P, P, cx, cz);
      const n = Math.round((y1 - y0) / 3.8);
      for (let q = 0; q <= n; q += 1) R.box('precast', m, cx, y0 + (q * (y1 - y0)) / n, cz, ww + 0.7, 0.5, dd + 0.7, c, 1, '');
    } else if (type === 4) {
      // Blue-green glass, smooth.
      const P: Panes = { bay: 2.2, floor: 3.9, w: 2.16, h: 3.78, kind: 2, trim: 8, seed };
      shell(R, m, 'precast', hue('precast', '#8f9a9c'), ww, dd, y0, y1, P, P, P, cx, cz, 0.12);
      for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as number[][]) R.box('steel', m, cx + (a! * ww) / 2, (y0 + y1) / 2, cz + (c! * dd) / 2, 0.4, y1 - y0, 0.4, [0.5, 0.52, 0.54], 1, 'tb');
    } else {
      // Strip windows in ribbed concrete.
      const P: Panes = { bay: 6, floor: 3.7, w: 5.9, h: 1.8, up: 0.2, kind: 2, trim: 1, seed };
      shell(R, m, 'precast', hue('precast', pick(rnd, ['#a39a88', '#8b8f91', '#b8a68a'])), ww, dd, y0, y1, P, P, P, cx, cz, 0.6);
    }
  };
  const step = type === 1 || rnd() > 0.55;
  if (step && h > 40) {
    const a = pod + (h - pod) * (0.5 + rnd() * 0.2),
      c = a + (h - a) * 0.6;
    up(0, 0, w * 0.94, d * 0.94, pod, a);
    flat(R, m, rnd, w * 0.94, d * 0.94, a, { plant: 0.4 });
    up(0, 0, w * 0.74, d * 0.74, a, c);
    flat(R, m, rnd, w * 0.74, d * 0.74, c, { plant: 0.3 });
    up(0, 0, w * 0.52, d * 0.52, c, h);
    flat(R, m, rnd, w * 0.52, d * 0.52, h, { plant: 0.6 });
    if (type === 1) {
      R.cyl('precast', m, 0, h, 0, w * 0.2, 0.3, w * 0.42, 4, [1, 1.05, 1], { flat: true });
      R.cyl('steel', m, 0, h + w * 0.4, 0, 0.25, 0.05, 12, 6, METAL);
    } else R.cyl('steel', m, w * 0.1, h, 0, 0.25, 0.06, h * 0.16, 6, METAL);
  } else {
    const s = pod > 6 ? 0.88 : 1;
    up(0, 0, w * s, d * s, pod, h);
    flat(R, m, rnd, w * s, d * s, h, { par: 1.4, plant: 1.2 });
    R.box('precast', m, 0, h + 2.4, 0, w * 0.45, 4.8, d * 0.45, [0.7, 0.7, 0.7]);
    if (rnd() > 0.5) R.cyl('steel', m, w * 0.1, h + 4.8, 0, 0.2, 0.06, 8 + rnd() * 14, 6, METAL);
  }
  if (h > 60) R.box('neon', m, 0, h + 6.2, 0, 0.5, 0.5, 0.5, [0.9, 0.05, 0.03], 1, '');
};

const office: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const seed = b.seed % 97;
  const mat: Mat = (b.wall as Mat) ?? pick(rnd, ['precast', 'brick', 'precast'] as Mat[]);
  const col = hue(mat, b.color ?? (mat === 'brick' ? pick(rnd, BRICKS) : pick(rnd, ['#c9c6bd', '#9da3a6', '#b9ae9a'])));
  const n = Math.max(1, Math.round(h / 3.7));
  const P: Panes = b.o.strip === false ? { bay: 3.2, floor: h / n, w: 1.9, h: 1.8, kind: 1, trim: 1, seed } : { bay: 3, floor: h / n, w: 2.94, h: 1.95, up: 0.1, kind: 2, trim: trimOf(b, 2), seed };
  footing(R, m, w, d, 0.2);
  shell(R, m, mat, col, w, d, 0, h, P, P, P);
  // Glazed entrance hall that stands out of the front.
  const ew = Math.min(9, w * 0.3);
  R.wall('precast', m, -ew / 2, d / 2 + 2.4, ew / 2, d / 2 + 2.4, 0, Math.min(h - 0.4, 6.4), [0.2, 0.21, 0.22], { bay: 1.8, floor: 3.2, w: 1.74, h: 3.1, kind: 2, trim: 8, seed }, 0.05);
  R.wall('precast', m, ew / 2, d / 2 + 2.4, ew / 2, d / 2, 0, Math.min(h - 0.4, 6.4), [0.2, 0.21, 0.22], { bay: 1.8, floor: 3.2, w: 1.74, h: 3.1, kind: 2, trim: 8, seed }, 0.05);
  R.wall('precast', m, -ew / 2, d / 2, -ew / 2, d / 2 + 2.4, 0, Math.min(h - 0.4, 6.4), [0.2, 0.21, 0.22], { bay: 1.8, floor: 3.2, w: 1.74, h: 3.1, kind: 2, trim: 8, seed }, 0.05);
  R.box('flat', m, 0, Math.min(h - 0.4, 6.4) + 0.2, d / 2 + 2, ew + 1.2, 0.4, 5.2, b.o.accent ? lin(String(b.o.accent)) : [0.25, 0.26, 0.27], 1, '');
  door(R, m, 0, d / 2 + 2.42, 2.2, 2.5, [0.05, 0.055, 0.06], { glass: true, trim: METAL });
  if (b.sign) R.panel('signs', m, w * 0.27, h - 1.0, d / 2 + 0.08, Math.min(w * 0.36, 12), Math.min(w * 0.36, 12) / 8, 0, WHITE, plate(b.sign, '#16181b', '#f4f3ee', 768, 96, { font: 1 }));
  flat(R, m, rnd, w, d, h, { par: 0.9, mat, col, plant: 2 });
};

/** Workshop or warehouse in sheet metal. */
const hall: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const mat: Mat = (b.wall as Mat) ?? pick(rnd, ['ribbed', 'clad'] as Mat[]);
  const hex = b.color ?? pick(rnd, ['#c5cace', '#8ea0ab', '#b9b2a0', '#5f7480', '#a9b3a4']);
  const col = hue(mat, hex);
  const accent = lin(String(b.o.accent ?? pick(rnd, ['#c8501c', '#24507a', '#2f5a40', '#8a2a22', '#3a3d40'])));
  const seed = b.seed % 97;
  R.box('concrete', m, 0, -0.1, 0, w + 0.06, 2.2, d + 0.06, [1.5, 1.5, 1.5]);
  const P: Panes = { bay: 4.4, floor: h - 1, w: 3.2, h: 0.95, up: (h - 1) / 2 - 1.1, kind: 2, trim: 8, seed };
  shell(R, m, mat, col, w, d, 1, h, null, P, P);
  R.box('flat', m, 0, h - 0.35, 0, w + 0.12, 0.7, d + 0.12, accent, 1, 'tb');
  const low = !!b.o.gable || (d < 40 && rnd() > 0.4);
  if (low) gable(R, m, mat, col, 'ribbed', hue('ribbed', '#9aa0a4'), w, d, h, Math.min(w, d) * 0.12, 0.35, w > d ? 'x' : 'z', { edge: accent, thick: 0.3 });
  else flat(R, m, rnd, w, d, h, { par: 0.5, mat: 'flat', col: accent, plant: 1.4 });
  const doors = Math.max(1, Math.floor((w - 3) / 8));
  const dh = Math.min(4.6, h * 0.64);
  for (let k = 0; k < doors; k++) {
    const x = -w / 2 + ((k + 0.5) * (w - 3)) / doors + 0.4;
    if (b.o.docks) {
      R.box('rubber', m, x, 2.6, d / 2 + 0.2, 3.7, 3.7, 0.5, DARK);
      shutter(R, m, x, 1.15, d / 2 + 0.42, 2.7, 2.9, [0.62, 0.63, 0.63]);
      for (const s of [-1, 1]) R.box('rubber', m, x + s * 1.1, 0.75, d / 2 + 0.3, 0.35, 0.6, 0.3, DARK);
    } else shutter(R, m, x, 0, d / 2 + 0.04, 4.4, dh, k % 3 === 2 ? accent : [0.55, 0.57, 0.58]);
    R.panel('signs', m, x, (b.o.docks ? 4.4 : dh) + 0.75, d / 2 + 0.09, 0.8, 0.8, 0, WHITE, plate(String(k + 1), '#17191c', '#f4f3ee', 96, 96, { font: 1 }));
  }
  door(R, m, w / 2 - 1.3, d / 2 + 0.03, 1, 2.1, accent);
  if (b.sign) {
    const sw = Math.min(w * 0.5, 14);
    R.panel('signs', m, 0, h - 1.05 - sw / 16, d / 2 + 0.12, sw, sw / 8, 0, WHITE, plate(b.sign, '#f3f1ea', '#1b1e22', 768, 96, { font: 1 }));
  }
  for (const s of [-1, 1]) downpipe(R, m, s * (w / 2 - 0.2), d / 2 + 0.1, h);
};

const barn: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const col = hue('boards', b.color ?? pick(rnd, ['#7a2219', '#6d1f18', '#8a7f70', '#51483f']));
  const white: RGB = [0.62, 0.6, 0.55];
  R.box('stone', m, 0, -0.3, 0, w + 0.1, 1.7, d + 0.1, [1.2, 1.15, 1.1]);
  shell(R, m, 'boards', col, w, d, 0.5, h, null, { bay: 4.4, floor: h, w: 0.9, h: 0.9, up: -0.4, trim: 0, seed: 4 }, null);
  // Gambrel roof.
  const y1 = h + w * 0.26,
    y2 = h + w * 0.38,
    x1 = w * 0.32,
    z = d / 2 + 0.6;
  const rc = hue('ribbed', pick(rnd, ['#6e7477', '#8a8d8e', '#7a4030']));
  for (const s of [-1, 1]) {
    const q = (a: number[], c: number[], e: number[], f: number[]) => (s > 0 ? R.quad('ribbed', m, a, c, e, f, rc, [0, 0, d + 1.2, 5]) : R.quad('ribbed', m, c, a, f, e, rc, [0, 0, d + 1.2, 5]));
    q([s * (w / 2 + 0.45), h - 0.5, z], [s * (w / 2 + 0.45), h - 0.5, -z], [s * x1, y1, z], [s * x1, y1, -z]);
    q([s * x1, y1, z], [s * x1, y1, -z], [0, y2, z], [0, y2, -z]);
    for (const e of [-1, 1]) {
      const zz = (e * d) / 2;
      const T = (a: number[], c: number[], f: number[]) => (e * s > 0 ? R.tri('boards', m, a, c, f, col) : R.tri('boards', m, c, a, f, col));
      T([0, h, zz], [(s * w) / 2, h, zz], [s * x1, y1, zz]);
      T([0, h, zz], [s * x1, y1, zz], [0, y2, zz]);
      R.beam('flat', m, [s * (w / 2 + 0.45), h - 0.5, e * z], [s * x1, y1, e * z], 0.24, white, 0.08);
      R.beam('flat', m, [s * x1, y1, e * z], [0, y2, e * z], 0.24, white, 0.08);
    }
  }
  for (const e of [1, -1]) {
    const q = turn(m, 0, 0, (e * d) / 2, e > 0 ? 0 : Math.PI),
      dw = Math.min(4.6, w * 0.4);
    R.box('boards', q, 0, 2, 0.08, dw, 4, 0.12, col.map((v) => v * 0.8) as RGB);
    for (const s of [-1, 0, 1]) R.box('flat', q, (s * dw) / 2, 2, 0.17, 0.16, 4, 0.06, white);
    for (const y of [0.1, 2, 4]) R.box('flat', q, 0, y, 0.17, dw + 0.16, 0.16, 0.06, white);
    for (const s of [-1, 1]) R.beam('flat', q, [s * 0.1, 0.1, 0.18], [(s * dw) / 2, 2, 0.18], 0.14, white, 0.05);
    R.box('flat', q, 0, h + 0.7, 0.08, 1.7, 1.7, 0.1, white);
    R.box('flat', q, 0, h + 0.7, 0.12, 1.4, 1.4, 0.1, [0.02, 0.02, 0.02]);
  }
  R.box('ribbed', m, 0, y2 + 0.5, 0, 1.6, 1.2, 1.6, rc);
  R.cyl('ribbed', m, 0, y2 + 1.1, 0, 1.25, 0.05, 0.9, 4, rc, { flat: true });
};

/** Two floors of rooms on open galleries, or one: doors, windows, coolers. */
const motel: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const floors = h > 5 ? 2 : 1,
    f = h / floors;
  const col = hue('stucco', b.color ?? '#e3cfa6'),
    accent = lin(String(b.o.accent ?? '#1f7a78'));
  const zf = d / 2 - 2;
  footing(R, m, w, d, 0.15);
  R.wall('stucco', m, -w / 2, zf, w / 2, zf, 0, h, col);
  R.wall('stucco', m, w / 2, zf, w / 2, -d / 2, 0, h, col);
  R.wall('stucco', m, w / 2, -d / 2, -w / 2, -d / 2, 0, h, col, { bay: 4, floor: f, w: 0.8, h: 0.7, up: 0.5, trim: 0, seed: b.seed % 97 });
  R.wall('stucco', m, -w / 2, -d / 2, -w / 2, zf, 0, h, col);
  const n = Math.max(2, Math.round(w / 4.4));
  for (let q = 0; q < floors; q++) {
    const y = q * f;
    R.box('concrete', m, 0, y + 0.02, zf + 1, w, 0.24, 2, [1.6, 1.6, 1.6], 1, '');
    for (let k = 0; k < n; k++) {
      const x = -w / 2 + ((k + 0.5) * w) / n;
      door(R, m, x - 1.1, zf, 0.95, 2.1, accent, { y: y + 0.14 });
      R.panel('signs', m, x - 1.1, y + 1.7, zf + 0.12, 0.26, 0.2, 0, WHITE, plate(String((q + 1) * 100 + k + 1), '#1b1e22', '#f4f3ee', 128, 96));
      R.box('flat', m, x + 0.7, y + 1.5, zf + 0.03, 1.9, 1.35, 0.08, OFFWHITE);
      R.panel('glass', m, x + 0.7, y + 1.5, zf + 0.08, 1.74, 1.19, 0, [0.05, 0.05, 0.045]);
      R.panel('flat', m, x + 0.32, y + 1.5, zf + 0.085, 0.75, 1.15, 0, lin(pick(rnd, ['#c9b48a', '#9c5a3a', '#8aa09a'])));
      R.box('flat', m, x + 0.7, y + 0.5, zf + 0.2, 0.9, 0.42, 0.4, [0.5, 0.5, 0.48]);
      R.box('glow', m, x - 1.75, y + 2.0, zf + 0.1, 0.14, 0.24, 0.14, [1, 0.72, 0.4], 1, '');
    }
    for (let k = 0; k <= n; k++) R.box('flat', m, -w / 2 + 0.1 + (k * (w - 0.2)) / n, y + f / 2, zf + 1.9, 0.13, f, 0.13, OFFWHITE, 1, 'tb');
    if (q) {
      for (const yy of [0.55, 1.1]) R.box('flat', m, 0, y + yy, zf + 1.92, w, 0.05, 0.05, accent, 1, '');
      for (let x = -w / 2 + 0.2; x < w / 2; x += 0.3) R.box('flat', m, x, y + 0.6, zf + 1.92, 0.025, 1, 0.025, accent, 1, 'tb');
    }
  }
  for (const s of [-1, 1]) if (floors > 1) R.beam('concrete', m, [s * (w / 2 + 1), 0.1, zf - 2.6], [s * (w / 2 + 1), f + 0.1, zf + 1.6], 0.2, [1.5, 1.5, 1.5], 1.1);
  R.box('flat', m, 0, h + 0.14, 0.15, w + 1, 0.32, d + 0.5, accent, 1, '');
  R.box('flat', m, 0, h + 0.32, 0.15, w + 0.7, 0.06, d + 0.2, TAR);
};

/** Chrome diner. */
const diner: Draw = (R, m, b) => {
  const { w, d, h } = b;
  const red = lin(String(b.o.accent ?? '#b3201c')),
    chrome: RGB = [0.72, 0.74, 0.76];
  footing(R, m, w, d, 0.5);
  R.box('steel', m, 0, 0.75, 0, w, 0.7, d, chrome);
  for (const y of [0.6, 0.85, 1.05]) R.box('gloss', m, 0, y, 0, w + 0.06, 0.09, d + 0.06, red, 1, '');
  const P: Panes = { bay: 1.9, floor: 1.7, w: 1.74, h: 1.45, kind: 3, trim: 8, seed: b.seed % 97 };
  shell(R, m, 'plaster', [1.2, 1.25, 1.3], w, d, 1.1, 2.8, P, P, null);
  R.box('steel', m, 0, 3.05, 0, w + 0.3, 0.5, d + 0.3, chrome, 1, '');
  R.box('neon', m, 0, 3.05, d / 2 + 0.17, w + 0.2, 0.06, 0.05, [0.9, 0.1, 0.15], 1, '');
  // Rounded roof.
  for (let k = 0; k < 5; k++) R.box('steel', m, 0, 3.35 + 0.16 * k, 0, w - 0.4 - k * k * 0.28, 0.17, d - 0.4 - k * k * 0.28, chrome);
  R.box('steel', m, 0, 1.6, d / 2 + 1, 2.8, 3.2, 2, chrome);
  door(R, m, 0, d / 2 + 2, 1.5, 2.3, red, { glass: true, trim: chrome });
  R.box('concrete', m, 0, 0.1, d / 2 + 2.6, 3, 0.5, 1.2, [1.5, 1.5, 1.5]);
  const sw = Math.min(9, w * 0.6);
  R.box('flat', m, 0, h + 0.7, d / 2 - 0.4, sw + 0.4, sw / 8 + 0.4, 0.3, red, 1, '');
  for (const s of [1, -1]) R.panel('signs', m, 0, h + 0.7, d / 2 - 0.4 + s * 0.17, sw, sw / 8, s > 0 ? 0 : Math.PI, WHITE, plate(b.sign ?? 'DINER', '#fff4e0', '#b3201c', 768, 96, { font: 4 }));
  R.box('ribbed', m, w * 0.28, 1.9, -d / 2 - 1.8, w * 0.36, 3.8, 3.6, hue('ribbed', '#c9ccce'));
  R.cyl('steel', m, w * 0.28, 3.8, -d / 2 - 2, 0.3, 0.3, 1.2, 8, METAL);
};

/** Small flat-roofed shop: petrol station store, ticket office, gate house. */
const kiosk: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const accent = lin(String(b.o.accent ?? '#c33a22'));
  const mat: Mat = (b.wall as Mat) ?? 'stucco';
  const col = hue(mat, b.color ?? '#e9e6df');
  footing(R, m, w, d, 0.15);
  R.wall(mat, m, -w / 2, d / 2, w / 2, d / 2, 0, h, col, { bay: 2.2, floor: h, w: 2, h: h - 1.5, up: -0.25, kind: 3, trim: 8, seed: b.seed % 97 });
  R.wall(mat, m, w / 2, d / 2, w / 2, -d / 2, 0, h, col, b.o.glass ? { bay: 2.2, floor: h, w: 2, h: h - 1.5, up: -0.25, kind: 3, trim: 8, seed: 3 } : null);
  R.wall(mat, m, w / 2, -d / 2, -w / 2, -d / 2, 0, h, col);
  R.wall(mat, m, -w / 2, -d / 2, -w / 2, d / 2, 0, h, col, b.o.glass ? { bay: 2.2, floor: h, w: 2, h: h - 1.5, up: -0.25, kind: 3, trim: 8, seed: 5 } : null);
  door(R, m, 0, d / 2 + 0.02, 1.7, 2.3, [0.05, 0.055, 0.06], { glass: true, trim: METAL });
  R.box('flat', m, 0, h + 0.1, 0.25, w + 0.9, 0.8, d + 1.1, accent, 1, '');
  R.box('flat', m, 0, h + 0.52, 0.25, w + 0.6, 0.06, d + 0.8, TAR);
  if (b.sign) {
    const sw = Math.min(w * 0.7, 9);
    R.panel('signs', m, 0, h + 0.12, d / 2 + 0.82, sw, sw / 11, 0, WHITE, plate(b.sign, '#f3f1ea', '#1b1e22', 768, 70, { font: 1 }));
  }
  if (rnd() > 0.5) R.box('flat', m, w * 0.2, h + 1, -d * 0.2, 1.6, 0.9, 1.4, [0.45, 0.46, 0.46]);
};

const canopy: Draw = (R, m, b) => {
  const { w, d, h } = b;
  const accent = lin(String(b.o.accent ?? '#c33a22'));
  R.box('flat', m, 0, h, 0, w, 0.8, d, OFFWHITE, 1, '');
  R.box('flat', m, 0, h - 0.08, 0, w + 0.05, 0.34, d + 0.05, accent, 1, 'tb');
  for (let x = -w / 2 + 2; x < w / 2 - 1; x += 3.4) for (const z of [-d / 4, d / 4]) R.box('glow', m, x, h - 0.41, z, 1.1, 0.04, 1.1, [0.95, 0.95, 0.9], 1, 't');
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    R.box('flat', m, x * (w / 2 - 1.2), h / 2, z * (d / 2 - 1.4), 0.45, h, 0.45, OFFWHITE);
    R.box('concrete', m, x * (w / 2 - 1.2), 0.3, z * (d / 2 - 1.4), 0.7, 0.8, 0.7, [1.6, 1.6, 1.6]);
  }
  if (b.sign) for (const s of [1, -1]) R.panel('signs', m, 0, h + 0.02, s * (d / 2 + 0.03), 5.2, 0.65, s > 0 ? 0 : Math.PI, WHITE, plate(b.sign, '#0d2b45', '#f5b942', 768, 96, { font: 1 }));
};

const church: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const mat: Mat = (b.wall as Mat) ?? pick(rnd, ['siding', 'stone'] as Mat[]);
  const col: RGB = mat === 'stone' ? [1.4, 1.35, 1.3] : hue(mat, b.color ?? '#eceae2');
  const rmat: Mat = (b.roof as Mat) ?? 'slate',
    rcol: RGB = [1, 1, 1];
  const edge: RGB = [0.6, 0.58, 0.54];
  footing(R, m, w, d, 0.5);
  R.box(mat, m, 0, 0.25, 0, w, 0.5, d, col, 1, 'tb');
  const P: Panes = { bay: 3.4, floor: h - 0.5, w: 1.1, h: h * 0.62, kind: 5, trim: 1, seed: 7 };
  shell(R, m, mat, col, w, d, 0.5, h, null, P, null);
  gable(R, m, mat, col, rmat, rcol, w, d, h, w * 0.62, 0.4, 'z', { edge, thick: 0.24 });
  // Tower over the door.
  const t = 4.4,
    zt = d / 2 + 1.9,
    top = h * 2;
  shell(R, m, mat, col, t, t, 0, top, { bay: 3, floor: top / 3, w: 1, h: 2.2, kind: 5, trim: 1, seed: 2 }, { bay: 3, floor: top / 3, w: 1, h: 2.2, kind: 5, trim: 1, seed: 2 }, null, 0, zt);
  R.box('concrete', m, 0, top + 0.1, zt, t + 0.5, 0.35, t + 0.5, [1.8, 1.8, 1.8], 1, '');
  const q = turn(m, 0, 0, zt, Math.PI / 4);
  R.cyl(rmat, q, 0, top + 0.25, 0, (t + 0.2) * 0.707, 0.05, h * 1.35, 4, rcol, { flat: true });
  R.box('steel', m, 0, top + h * 1.35 + 1, zt, 0.1, 2, 0.1, [0.6, 0.5, 0.25]);
  R.box('steel', m, 0, top + h * 1.35 + 1.4, zt, 0.9, 0.1, 0.1, [0.6, 0.5, 0.25]);
  door(R, m, 0, zt + t / 2, 1.9, 3, lin('#4a2216'), { y: 0.3, trim: edge });
  steps(R, m, 0, zt + t / 2, 3.4, 4);
  for (const s of [-1, 1]) {
    // Clock.
    void s;
  }
  R.cyl('flat', m, 0, top - 1.7, zt + t / 2, 0.8, 0.8, 0.08, 20, [0.7, 0.68, 0.6], { axis: 'z' });
  R.box('flat', m, 0, top - 1.5, zt + t / 2 + 0.1, 0.06, 0.5, 0.03, DARK);
  R.box('flat', m, 0.18, top - 1.7, zt + t / 2 + 0.1, 0.4, 0.06, 0.03, DARK);
};
/** Whitewashed southern church with a dome. */
const chapel: Draw = (R, m, b) => {
  const { w, d, h } = b;
  const col = hue('stucco', b.color ?? '#efe6d2'),
    rim: RGB = hue('stucco', '#c9a572');
  footing(R, m, w, d, 0.4);
  shell(R, m, 'stucco', col, w, d, 0, h, null, { bay: 4.4, floor: h, w: 1, h: 2.4, kind: 5, up: 0.8, trim: 1, seed: 3 }, null);
  gable(R, m, 'stucco', col, 'claytile', [1.1, 1.1, 1.1], w, d, h, w * 0.24, 0.3, 'z', { edge: lin('#c9a572') });
  // Front with a curved gable.
  R.box('stucco', m, 0, (h + w * 0.18) / 2, d / 2 + 0.2, w + 0.8, h + w * 0.18, 0.5, col);
  R.cyl('stucco', m, 0, h + w * 0.18, d / 2 - 0.05, w * 0.26, w * 0.26, 0.5, 24, col, { axis: 'z', base: true });
  for (const y of [h * 0.55, h + w * 0.18]) R.box('stucco', m, 0, y, d / 2 + 0.3, w + 1, 0.3, 0.6, rim, 1, '');
  R.cyl('glass', m, 0, h * 0.82, d / 2 + 0.44, 0.9, 0.9, 0.06, 20, GLASS, { axis: 'z' });
  door(R, m, 0, d / 2 + 0.45, 2, 3.2, lin('#5b3a22'), { trim: rim });
  steps(R, m, 0, d / 2 + 0.5, 4.4, 4);
  // Dome.
  R.cyl('stucco', m, 0, h, -d * 0.22, w * 0.3, w * 0.3, 2.6, 24, col);
  const prof = Array.from({ length: 9 }, (_, k) => [Math.cos((k / 8) * 1.5) * w * 0.31, 2.6 + Math.sin((k / 8) * 1.5) * w * 0.31]);
  R.lathe('gloss', m, 0, h, -d * 0.22, prof, 24, lin('#2f6f86'));
  R.cyl('stucco', m, 0, h + 2.5 + w * 0.31, -d * 0.22, 0.5, 0.4, 1, 10, col);
  // Bell tower beside the front.
  const t = 3.6,
    x = w / 2 + 1.6,
    z = d / 2 - 1.4,
    top = h * 2.1;
  R.box('stucco', m, x, top / 2 - 0.5, z, t, top + 1, t, col);
  for (const y of [top * 0.66, top]) R.box('stucco', m, x, y, z, t + 0.5, 0.3, t + 0.5, rim, 1, '');
  for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as number[][]) R.box('stucco', m, x + a! * 1.4, top + 1.4, z + c! * 1.4, 0.8, 2.6, 0.8, col, 1, 'tb');
  R.lathe('steel', m, x, top + 0.9, z, [[0.75, 0], [0.55, 0.4], [0.4, 1.1], [0.05, 1.3]], 14, [0.5, 0.36, 0.14]);
  R.box('stucco', m, x, top + 2.85, z, t + 0.3, 0.3, t + 0.3, rim, 1, '');
  R.cyl('claytile', turn(m, x, 0, z, Math.PI / 4), 0, top + 3, 0, t * 0.72, 0.05, 2.2, 4, [1.1, 1.1, 1.1], { flat: true });
};

/** Glazed car showroom or repair shop. */
const garage: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const accent = lin(String(b.o.accent ?? '#1c4a86'));
  const mat: Mat = (b.wall as Mat) ?? 'brick';
  const col = hue(mat, b.color ?? '#b9ada0');
  footing(R, m, w, d);
  shell(R, m, mat, col, w, d, 0, h, null, { bay: 4, floor: h, w: 1.6, h: 1, up: 0.8, trim: 1, seed: b.seed % 97 });
  const n = Math.max(1, Math.floor((w * 0.62) / 4.6));
  for (let k = 0; k < n; k++) shutter(R, m, w / 2 - 2.6 - k * 4.6, 0, d / 2 + 0.03, 3.6, 3.3, k % 2 ? [0.6, 0.6, 0.58] : [0.52, 0.54, 0.55]);
  const gw = w - n * 4.6 - 1;
  if (gw > 2) R.wall('plaster', m, -w / 2 + 0.3, d / 2 + 0.06, -w / 2 + 0.3 + gw, d / 2 + 0.06, 0, h - 0.9, [0.06, 0.07, 0.08], { bay: 2.2, floor: h - 0.9, w: 2.05, h: h - 1.7, kind: 3, trim: 8, seed: 8 }, 0.1);
  R.box('flat', m, 0, h - 0.4, d / 2 + 0.1, w + 0.1, 0.9, 0.3, accent, 1, '');
  R.panel('signs', m, 0, h - 0.4, d / 2 + 0.26, Math.min(w * 0.7, 7), Math.min(w * 0.7, 7) / 8.5, 0, WHITE, plate(b.sign ?? 'AUTO REPAIR', '#f3f1ea', '#1b1e22', 768, 90, { font: 1 }));
  flat(R, m, rnd, w, d, h, { par: 0.5, mat, col, plant: 1 });
};

/** Arched steel hall over parked aircraft. */
const hangar: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const hex = b.color ?? pick(rnd, ['#a8adae', '#7f8a86', '#9a9284']);
  const col = hue('ribbed', hex);
  const rise = w * 0.17,
    n = 12;
  const arc = (k: number) => [(-w / 2) * Math.cos((k / n) * Math.PI), h + Math.sin((k / n) * Math.PI) * rise];
  for (let k = 0; k < n; k++) {
    const [ax, ay] = arc(k) as [number, number],
      [bx, by] = arc(k + 1) as [number, number];
    R.quad('ribbed', m, [ax, ay, d / 2 + 0.4], [bx, by, d / 2 + 0.4], [ax, ay, -d / 2], [bx, by, -d / 2], col, [k * 2, 0, k * 2 + 2, d]);
    R.quad('ribbed', m, [bx, by - 0.12, d / 2 + 0.4], [ax, ay - 0.12, d / 2 + 0.4], [bx, by - 0.12, -d / 2], [ax, ay - 0.12, -d / 2], [0.4, 0.4, 0.4], [k * 2, 0, k * 2 + 2, d]);
    R.tri('ribbed', m, [bx, h, -d / 2], [ax, h, -d / 2], [(ax + bx) / 2, (ay + by) / 2, -d / 2], col);
    R.tri('ribbed', m, [ax, h, d / 2], [bx, h, d / 2], [bx, by, d / 2], col);
    R.tri('ribbed', m, [ax, h, d / 2], [bx, by, d / 2], [ax, ay, d / 2], col);
    if (b.o.open) for (let z = -d / 2 + 2; z < d / 2; z += 6) R.beam('flat', m, [ax, ay - 0.35, z], [bx, by - 0.35, z], 0.18, [0.5, 0.5, 0.48], 0.18);
  }
  footing(R, m, w, d, 0.1);
  R.box('concrete', m, 0, 0.02, 0, w - 0.4, 0.06, d - 0.2, [1.2, 1.2, 1.2], 1, 'b');
  for (const s of [-1, 1]) {
    const x = (s * w) / 2;
    if (s > 0) R.wall('ribbed', m, x, d / 2, x, -d / 2, 0, h, col, { bay: 5, floor: h, w: 3.4, h: 1, up: h * 0.28, kind: 2, trim: 8, seed: 3 });
    else R.wall('ribbed', m, x, -d / 2, x, d / 2, 0, h, col, { bay: 5, floor: h, w: 3.4, h: 1, up: h * 0.28, kind: 2, trim: 8, seed: 3 });
    R.box('ribbed', m, s * (w / 2 - 0.25), h / 2, 0, 0.1, h, d, [0.8, 0.8, 0.8]);
  }
  R.wall('ribbed', m, w / 2, -d / 2, -w / 2, -d / 2, 0, h, col);
  R.box('ribbed', m, 0, h / 2, -d / 2 + 0.2, w, h, 0.1, [0.8, 0.8, 0.8]);
  const leaf = (x: number, z: number) => {
    R.box('ribbed', m, x, h / 2, z, w / 4 - 0.1, h - 0.1, 0.14, hue('ribbed', '#c8ccc9'), 1, '');
    R.box('flat', m, x, h * 0.72, z + 0.09, w / 4 - 1.4, 1.1, 0.04, GLASS);
  };
  if (b.o.open) for (const s of [-1, 1]) (leaf(s * (w * 0.375 + w * 0.0), d / 2 + 0.2), leaf(s * (w * 0.375 - 0.7), d / 2 + 0.42));
  else for (let k = 0; k < 4; k++) leaf(-w * 0.375 + (k * w) / 4, d / 2 + (k % 2 ? 0.2 : 0.4));
  if (b.sign) R.panel('signs', m, 0, h + rise * 0.42, d / 2 + 0.12, Math.min(12, w * 0.4), Math.min(12, w * 0.4) / 8, 0, WHITE, plate(b.sign, '#22262a', '#f4f3ee', 768, 96, { font: 1 }));
};

/** Airfield or race control tower. */
const control: Draw = (R, m, b) => {
  const { w, d, h } = b;
  const col = hue('precast', b.color ?? '#d5d4ce');
  const a = w * 0.62,
    c = d * 0.62;
  footing(R, m, a, c);
  shell(R, m, 'precast', col, a, c, 0, h - 3.6, { bay: 3, floor: 3.4, w: 1.2, h: 1.6, trim: 2, seed: 1 }, null);
  R.box('precast', m, 0, h - 3.5, 0, w, 0.4, d, col, 1, '');
  for (const [x, z, ww] of [[0, d / 2, w], [0, -d / 2, w], [w / 2, 0, d], [-w / 2, 0, d]] as number[][]) R.box('steel', m, x!, h - 2.4, z!, x ? 0.05 : ww!, 0.05, x ? ww! : 0.05, METAL, 1, '');
  R.box('glass', m, 0, h - 1.9, 0, w * 0.84, 2.6, d * 0.84, GLASS);
  for (let k = 0; k < 12; k++) {
    const t = k / 12;
    const q = t * 4;
    const s = Math.floor(q),
      u = (q - s) * 2 - 1;
    const [x, z] = [[u, 1], [1, -u], [-u, -1], [-1, u]][s]!;
    R.box('flat', m, x! * w * 0.42, h - 1.9, z! * d * 0.42, 0.12, 2.6, 0.12, OFFWHITE, 1, 'tb');
  }
  R.box('flat', m, 0, h - 0.4, 0, w + 0.8, 0.45, d + 0.8, [0.55, 0.1, 0.05], 1, '');
  R.cyl('steel', m, w * 0.2, h, 0, 0.08, 0.04, 6, 6, METAL);
  R.cyl('flat', m, -w * 0.2, h, 0, 0.5, 0.5, 0.9, 12, OFFWHITE);
  door(R, m, 0, c / 2, 1.1, 2.1, lin('#24507a'));
};

/** Pit building: garages with a glazed floor above. */
const pit: Draw = (R, m, b) => {
  const { w, d, h } = b;
  const n = Math.max(3, Math.round(w / 5.4));
  footing(R, m, w, d, 0.1);
  R.box('precast', m, 0, 2.1, 0, w, 4.2, d, hue('precast', '#dcdcd8'));
  const P: Panes = { bay: w / n, floor: h - 4.2, w: w / n - 0.12, h: h - 5, kind: 2, trim: 8, seed: b.seed % 97 };
  shell(R, m, 'precast', hue('precast', '#3a3e42'), w, d - 2, 4.2, h, P, P, P, 0, -1, 0);
  R.box('concrete', m, 0, 4.25, d / 2 - 0.6, w + 0.3, 0.3, 2.6, [1.7, 1.7, 1.7], 1, '');
  for (const y of [4.95, 5.35]) R.box('steel', m, 0, y, d / 2 + 0.6, w, 0.05, 0.05, METAL, 1, '');
  R.box('flat', m, 0, h + 0.16, 0.2, w + 1.6, 0.34, d + 1.4, [0.62, 0.62, 0.6], 1, '');
  R.box('gloss', m, 0, h + 0.16, d / 2 + 0.92, w + 1.6, 0.36, 0.04, lin('#ff6a13'), 1, '');
  for (let k = 0; k < n; k++) {
    const x = -w / 2 + ((k + 0.5) * w) / n;
    if (k % 3 === 1) {
      R.box('flat', m, x, 1.6, d / 2 - 0.02, 4.3, 3.2, 0.1, [0.02, 0.02, 0.022]);
      R.box('gloss', m, x - 1.2, 0.6, d / 2 + 0.05, 1, 1.2, 0.06, lin('#b3201c'));
    } else shutter(R, m, x, 0, d / 2, 4.2, 3.1, [0.6, 0.61, 0.62]);
    R.panel('signs', m, x, 3.72, d / 2 + 0.03, 4.4, 0.55, 0, WHITE, banner(k));
    R.box('flat', m, x + w / n / 2, 2.1, d / 2 + 0.05, 0.3, 4.2, 0.3, [0.5, 0.5, 0.5], 1, 'tb');
  }
};

/** Raked seating under a cantilevered roof; it faces +z. */
const stand: Draw = (R, m, b) => {
  const { w, d, h } = b;
  const rows = Math.max(6, Math.round((d - 2) / 1.1));
  const SEATS = [lin('#c8421c'), lin('#d9d7cf'), lin('#24405c')];
  for (let k = 0; k < rows; k++) {
    const z = d / 2 - 1 - (k * (d - 2.2)) / rows,
      y = 0.95 + k * 0.5;
    R.box('concrete', m, 0, y / 2 - 0.1, z - 0.5, w, y + 0.2, (d - 2.2) / rows + 0.02, [1.5, 1.5, 1.5], 1, 'bk');
    for (let q = 0; q * 2.3 < w - 1.6; q++) {
      if (q % 7 === 6) continue;
      R.box('gloss', m, -w / 2 + 1.7 + q * 2.3, y + 0.24, z - 0.6, 2.1, 0.44, 0.42, SEATS[(Math.floor(q / 7) + (k > rows / 2 ? 1 : 0)) % 3]!);
    }
  }
  R.box('concrete', m, 0, 0.6, d / 2 - 0.2, w, 1.4, 0.25, [1.7, 1.7, 1.7]);
  R.panel('signs', m, 0, 0.62, d / 2 - 0.06, 8, 1, 0, WHITE, banner(3));
  for (const s of [-1, 1]) R.panel('signs', m, s * 8.4, 0.62, d / 2 - 0.06, 8, 1, 0, WHITE, banner(5 + s));
  const n = Math.max(3, Math.round(w / 8));
  for (let k = 0; k <= n; k++) {
    const x = -w / 2 + 0.3 + ((w - 0.6) * k) / n;
    R.box('steel', m, x, h / 2, -d / 2 + 0.3, 0.32, h, 0.4, [0.3, 0.32, 0.34], 1, 'tb');
    R.beam('steel', m, [x, h, -d / 2 + 0.2], [x, h + 1.1, d / 2 + 0.8], 0.24, [0.3, 0.32, 0.34], 0.36);
    R.beam('steel', m, [x, h * 0.62, -d / 2 + 0.3], [x, h + 0.5, 0], 0.12, [0.3, 0.32, 0.34], 0.16);
  }
  R.quad('ribbed', m, [-w / 2 - 0.4, h + 1.3, d / 2 + 0.9], [w / 2 + 0.4, h + 1.3, d / 2 + 0.9], [-w / 2 - 0.4, h + 0.15, -d / 2 - 0.2], [w / 2 + 0.4, h + 0.15, -d / 2 - 0.2], hue('ribbed', '#d8dcde'), [0, 0, w, d]);
  R.quad('ribbed', m, [w / 2 + 0.4, h + 1.2, d / 2 + 0.9], [-w / 2 - 0.4, h + 1.2, d / 2 + 0.9], [w / 2 + 0.4, h + 0.05, -d / 2 - 0.2], [-w / 2 - 0.4, h + 0.05, -d / 2 - 0.2], [0.6, 0.6, 0.6], [0, 0, w, d]);
  R.box('ribbed', m, 0, h / 2, -d / 2, w, h, 0.12, hue('ribbed', '#8c99a3'), 1, '');
};

/** Long, two-storey, many windows, a flagpole. */
const school: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const col = hue('brick', b.color ?? '#a4674c'),
    seed = b.seed % 97;
  const n = Math.max(1, Math.round(h / 3.8)),
    P: Panes = { bay: 3.6, floor: h / n, w: 2.9, h: 2, trim: 0, seed, kind: 1 };
  footing(R, m, w, d, 0.4);
  shell(R, m, 'brick', col, w, d, 0, h, P, P);
  for (let q = 1; q <= n; q++) R.box('concrete', m, 0, (q * h) / n - 0.1, 0, w + 0.12, 0.28, d + 0.12, [1.9, 1.87, 1.8], 1, 'tb');
  R.box('brick', m, 0, h / 2 + 0.7, d / 2 + 1.1, 9, h + 1.4, 2.4, col);
  R.box('concrete', m, 0, h + 1.5, d / 2 + 1.1, 9.5, 0.3, 2.9, [1.9, 1.87, 1.8], 1, '');
  R.panel('signs', m, 0, h - 0.4, d / 2 + 2.34, 7.4, 0.92, 0, WHITE, plate(b.sign ?? 'PINECREST SCHOOL', '#e9e2d0', '#26221c', 768, 96, { font: 2 }));
  for (const s of [-1, 0, 1]) door(R, m, s * 1.7, d / 2 + 2.32, 1.4, 2.5, lin('#7a1f1a'), { glass: true });
  steps(R, m, 0, d / 2 + 2.4, 7, 4);
  flat(R, m, rnd, w, d, h, { par: 0.7, mat: 'brick', col, plant: 2 });
};

/** Alpine hotel: stone ground floor, timber above, deep roof, balconies. */
const lodge: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const seed = b.seed % 97,
    trim = trimOf(b, 4);
  const wood = hue('boards', b.color ?? '#6b4a30');
  const f = 3,
    n = Math.max(2, Math.round(h / f));
  footing(R, m, w, d, 0.3);
  shell(R, m, 'stone', [1.5, 1.45, 1.4], w, d, 0, f, { bay: 3, floor: f, w: 1.5, h: 1.7, kind: 5, trim, seed }, { bay: 3.4, floor: f, w: 1.2, h: 1.5, trim, seed });
  const P: Panes = { bay: 2.8, floor: f, w: 1.1, h: 1.6, kind: 4, trim, seed };
  shell(R, m, 'boards', wood, w, d, f, n * f, P, P);
  for (let q = 1; q < n; q++) {
    const y = q * f + 0.05;
    R.box('boards', m, 0, y, d / 2 + 0.65, w * 0.94, 0.16, 1.3, wood, 1, '');
    R.box('boards', m, 0, y + 0.55, d / 2 + 1.26, w * 0.94, 0.85, 0.07, wood.map((v) => v * 1.25) as RGB, 1, '');
    for (let k = 0; k < Math.round(w / 2.8); k++) R.box('hedge', m, -w * 0.47 + 1.2 + k * 2.8, y + 1.05, d / 2 + 1.36, 1.6, 0.3, 0.28, k % 3 ? [1.6, 0.4, 0.4] : [1.5, 1, 0.5]);
  }
  gable(R, m, 'boards', wood, (b.roof as Mat) ?? 'slate', [0.9, 0.9, 0.9], w, d, n * f, w > d * 1.4 ? d * 0.4 : w * 0.34, 1.5, w > d * 1.4 ? 'x' : 'z', { edge: lin('#4a3526'), thick: 0.34 });
  for (const s of [-1, 1]) R.box('stone', m, s * w * 0.28, n * f + 2.4, -d * 0.1, 1.2, 6, 1, [1.3, 1.25, 1.2]);
  door(R, m, 0, d / 2, 1.9, 2.4, lin('#3b2417'), { glass: true });
  steps(R, m, 0, d / 2, 3.4, 3);
  if (b.sign) R.panel('signs', m, 0, f + 0.02, d / 2 + 1.36, Math.min(8, w * 0.5), Math.min(8, w * 0.5) / 8, 0, WHITE, shopSign(b.sign));
  void rnd;
};

/** Old town house whose upper floors stand on arches over the pavement. */
const arcade: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  const mat: Mat = (b.wall as Mat) ?? pick(rnd, ['stucco', 'stucco', 'stone'] as Mat[]);
  const col: RGB = mat === 'stone' ? [1.5, 1.45, 1.4] : hue('stucco', b.color ?? pick(rnd, ['#e3c9a0', '#dba883', '#e8dcc4', '#d9b98c', '#cfa27c']));
  const stone: RGB = [1.7, 1.65, 1.6];
  const seed = b.seed % 97,
    trim = trimOf(b, pick(rnd, [4, 5, 6])),
    y = 3.6;
  footing(R, m, w, d, 0.1);
  const n = Math.max(2, Math.round((h - y) / 3.2)),
    P: Panes = { bay: 2.6, floor: (h - y) / n, w: 1, h: 1.7, kind: 4, trim, seed };
  shell(R, m, mat, col, w, d, y, h, P, P);
  R.wall('plaster', m, -w / 2, 0, w / 2, 0, 0, y, [0.35, 0.32, 0.28], { bay: 2.6, floor: y, w: 2.1, h: 2.4, up: -0.3, kind: 3, trim: 6, seed });
  R.wall(mat, m, w / 2, 0, w / 2, -d / 2, 0, y, col);
  R.wall(mat, m, w / 2, -d / 2, -w / 2, -d / 2, 0, y, col, P);
  R.wall(mat, m, -w / 2, -d / 2, -w / 2, 0, 0, y, col);
  R.box('plaster', m, 0, y - 0.04, d / 4, w, 0.08, d / 2, [0.7, 0.66, 0.6], 1, 't');
  const k = Math.max(2, Math.round(w / 4));
  for (let q = 0; q <= k; q++) R.box('stone', m, -w / 2 + 0.4 + (q * (w - 0.8)) / k, 1.5, d / 2 - 0.35, 0.7, 3.2, 0.7, stone);
  for (let q = 0; q < k; q++) {
    // Arch between two pillars, in steps.
    const x0 = -w / 2 + 0.4 + (q * (w - 0.8)) / k,
      s = (w - 0.8) / k,
      r = s / 2 - 0.35;
    for (let a = 0; a < 8; a++) {
      const u0 = Math.cos((a / 8) * Math.PI) * r,
        u1 = Math.cos(((a + 1) / 8) * Math.PI) * r,
        t = Math.sin(((a + 0.5) / 8) * Math.PI) * r * 0.62;
      R.box(mat, m, x0 + s / 2 + (u0 + u1) / 2, (2.1 + t + y) / 2, d / 2 - 0.35, Math.abs(u1 - u0) + 0.01, Math.max(0.05, y - 2.1 - t), 0.66, col, 1, '');
    }
  }
  R.box('stone', m, 0, y + 0.1, d / 2, w + 0.1, 0.22, 0.4, stone, 1, '');
  gable(R, m, mat, col, 'claytile', [1.05, 1, 1], w, d, h, d * 0.2, 0.5, 'x', { edge: lin('#a89070') });
  if (b.sign) R.panel('signs', m, 0, y + 0.7, d / 2 + 0.05, Math.min(5, w * 0.6), Math.min(5, w * 0.6) / 8, 0, WHITE, shopSign(b.sign));
};

/** Station or airport building with a long roof. */
const terminal: Draw = (R, m, b, rnd) => {
  const { w, d, h } = b;
  footing(R, m, w, d, 0.1);
  const P: Panes = { bay: 2.8, floor: h, w: 2.7, h: h - 0.8, kind: 2, trim: 8, seed: b.seed % 97 };
  shell(R, m, 'precast', hue('precast', b.color ?? '#c5c3ba'), w, d, 0, h, P, P);
  R.quad('ribbed', m, [-w / 2 - 1.5, h + 1.7, d / 2 + 3.4], [w / 2 + 1.5, h + 1.7, d / 2 + 3.4], [-w / 2 - 1.5, h + 0.2, -d / 2 - 1], [w / 2 + 1.5, h + 0.2, -d / 2 - 1], hue('ribbed', '#c9ced2'), [0, 0, w, d]);
  R.quad('boards', m, [w / 2 + 1.5, h + 1.6, d / 2 + 3.4], [-w / 2 - 1.5, h + 1.6, d / 2 + 3.4], [w / 2 + 1.5, h + 0.1, -d / 2 - 1], [-w / 2 - 1.5, h + 0.1, -d / 2 - 1], [1.6, 1.2, 0.8], [0, 0, w, d]);
  R.box('steel', m, 0, h + 1.66, d / 2 + 3.4, w + 3, 0.24, 0.08, METAL, 1, '');
  const n = Math.max(2, Math.round(w / 9));
  for (let k = 0; k <= n; k++) R.cyl('steel', m, -w / 2 + (k * w) / n, 0, d / 2 + 2.6, 0.16, 0.16, h + 1.4, 10, OFFWHITE, { cap: false });
  R.wall('precast', m, -w / 2, d / 2 + 0.01, w / 2, d / 2 + 0.01, h, h + 1.2, [0.3, 0.3, 0.3], { bay: 2.8, floor: 1.2, w: 2.7, h: 1.1, kind: 2, trim: 8, seed: 2 });
  door(R, m, 0, d / 2 + 0.04, 3.2, 2.6, [0.05, 0.055, 0.06], { glass: true, trim: METAL });
  if (b.sign) R.panel('signs', m, 0, h - 0.6, d / 2 + 0.1, 8, 1, 0, WHITE, plate(b.sign, '#16314a', '#f4f3ee', 768, 96, { font: 1 }));
  void rnd;
};

const DRAW: Record<House['style'], Draw> = { shop, flats, house, villa, cabin, tower, office, hall, barn, motel, diner, kiosk, church, canopy, garage, terminal, hangar, control, pit, stand, school, lodge, chapel, arcade };

export function drawHouse(R: Recorder, b: House): void {
  const m = new THREE.Matrix4().makeRotationY(b.yaw).setPosition(b.x, b.y, b.z);
  DRAW[b.style](R, m, b, mulberry(b.seed * 131 + 7));
  void dark;
}
