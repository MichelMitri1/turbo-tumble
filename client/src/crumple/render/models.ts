/**
 * The props, from traffic cones to ship-to-shore cranes. Each model is drawn once per variant and
 * then instanced (things.ts). Frames: x right, y up, z out of the front; long vehicles lie along z
 * with their nose at −z. Sizes match the colliders in world/kit.ts.
 */
import * as THREE from 'three';
import { mulberry } from '../world/noise';
import { lin, WHITE, type Recorder, type RGB } from './batch';
import { hue } from './buildings';
import { ADS, banner, dark, guide, plate, poster, roadSign } from './signs';

/** Colour of a boulder: `frost` is the blue-grey stone of the north. */
const stoneTone = (tint?: string): RGB => (tint === 'strata' ? [1.7, 1.55, 1.4] : tint === 'frost' ? [0.36, 0.45, 0.62] : [1, 1, 1]);
const stoneMat = (tint?: string) => (tint === 'frost' ? 'pale' : ((tint as 'rock') || 'rock'));
export type Model = (r: Recorder, v: number, label: string, tint?: string) => void;
const STEEL: RGB = [0.5, 0.52, 0.54],
  GALV: RGB = [0.42, 0.44, 0.45],
  BLACK: RGB = [0.022, 0.022, 0.024],
  GREY: RGB = [0.2, 0.21, 0.22],
  PALE: RGB = [0.6, 0.59, 0.56],
  WOOD: RGB = lin('#8a6f50'),
  GLASS: RGB = [0.025, 0.032, 0.037],
  YELLOW: RGB = lin('#e0a614'),
  RED: RGB = lin('#a81f1a'),
  ORANGE: RGB = lin('#e8590f');
const PAINT = ['#a33a2a', '#2f5d8a', '#3c6e3a', '#c48a2a', '#5b6a72', '#7a2f3f', '#d8d4c8', '#1f5a5c'];
const VAN = ['#e8e6df', '#c9d0d3', '#b9c4bd', '#d9c9a4', '#9fb3bd', '#8a2f26'];
const col = (l: string[], v: number) => lin(l[((v % l.length) + l.length) % l.length]!);
const k3 = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

const wheel = (r: Recorder, x: number, y: number, z: number, rad: number, wide: number, rim: RGB = STEEL) => {
  const s = Math.sign(x) || 1;
  r.cyl('rubber', null, s > 0 ? x : x - wide, y, z, rad, rad, wide, 14, BLACK, { axis: 'x', base: true });
  r.cyl('steel', null, s > 0 ? x + wide : x - wide - 0.02, y, z, rad * 0.55, rad * 0.55, 0.02, 10, rim, { axis: 'x', base: true });
};
/** Lattice mast or boom between two points. */
function lattice(r: Recorder, a: number[], b: number[], w0: number, w1: number, c: RGB, bays: number, t = 0.09): void {
  const A = new THREE.Vector3(...(a as [number, number, number])),
    B = new THREE.Vector3(...(b as [number, number, number]));
  const y = B.clone().sub(A).normalize();
  const x = Math.abs(y.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(y).normalize();
  const z = x.clone().cross(y);
  const at = (k: number, i: number, j: number) => {
    const p = A.clone().lerp(B, k),
      w = (w0 + (w1 - w0) * k) / 2;
    return p.addScaledVector(x, i * w).addScaledVector(z, j * w).toArray();
  };
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [i, j] of C) r.beam('flat', null, at(0, i!, j!), at(1, i!, j!), t * 1.5, c);
  for (let q = 0; q < bays; q++)
    for (let e = 0; e < 4; e++) {
      const p = C[e]!,
        n = C[(e + 1) % 4]!;
      const f = (q + e) % 2;
      r.beam('flat', null, at((q + f) / bays, p[0]!, p[1]!), at((q + 1 - f) / bays, n[0]!, n[1]!), t, c);
    }
}
/** Lumpy boulder. */
function rock(r: Recorder, mat: 'rock' | 'strata' | 'pale', v: number, sx: number, sy: number, sz: number, up: number, c: RGB = [1, 1, 1], detail = 2): void {
  const rnd = mulberry(v * 97 + 13);
  const g = new THREE.IcosahedronGeometry(1, detail).toNonIndexed();
  const p = g.attributes.position!;
  const cut = Array.from({ length: 9 }, () => {
    const a = rnd() * 6.28,
      u = rnd() * 1.7 - 0.7;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    return [Math.cos(a) * s, u, Math.sin(a) * s, 0.62 + rnd() * 0.26];
  });
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    // Flat faces where the stone broke.
    for (const [a, b, c2, d] of cut) {
      const e = x * a! + y * b! + z * c2! - d!;
      if (e > 0) {
        x -= a! * e;
        y -= b! * e;
        z -= c2! * e;
      }
    }
    const n = 1 + 0.07 * Math.sin(x * 9 + v) * Math.cos(z * 8 + y * 7);
    p.setXYZ(i, x * sx * n, y * sy * n + up, z * sz * n);
  }
  g.computeVertexNormals();
  const N = g.attributes.normal!;
  const u = g.attributes.uv!;
  for (let i = 0; i < p.count; i += 3) {
    const ax = Math.abs(N.getX(i)),
      ay = Math.abs(N.getY(i)),
      az = Math.abs(N.getZ(i));
    for (let q = i; q < i + 3; q++) u.setXY(q, ax > az && ax > ay ? p.getZ(q) : p.getX(q), ay > ax && ay > az ? p.getZ(q) : p.getY(q));
  }
  r.geo(mat, null, g, c);
}
const pole = (r: Recorder, h: number, w: number, c: RGB, x = 0, z = 0) => r.cyl('flat', null, x, -0.4, z, w, w * 0.75, h + 0.4, 9, c);
/** Sign plate on a post, back in grey. */
function onPost(r: Recorder, uv: readonly number[], w: number, h: number, y: number, posts = 1): void {
  r.panel('signs', null, 0, y, 0.05, w, h, 0, WHITE, uv);
  r.panel('flat', null, 0, y, 0.035, w * 0.8, h * 0.8, Math.PI, GREY);
  for (let k = 0; k < posts; k++) r.box('steel', null, posts > 1 ? (k - (posts - 1) / 2) * w * 0.7 : 0, y / 2, 0, 0.06, y + h * 0.6, 0.06, GALV);
}
function crateBox(r: Recorder, x: number, y: number, z: number, s: number, c: RGB): void {
  r.box('boards', null, x, y + s / 2, z, s * 0.94, s * 0.94, s * 0.94, c, 1, '');
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    r.box('boards', null, x + a * s * 0.45, y + s / 2, z + b * s * 0.45, s * 0.11, s, s * 0.11, k3(c, 1.25), 1, '');
    r.box('boards', null, x + a * s * 0.45, y + s / 2 + b * s * 0.45, z, s * 0.11, s * 0.1, s, k3(c, 1.25), 1, '');
    r.box('boards', null, x, y + s / 2 + b * s * 0.45, z + a * s * 0.45, s, s * 0.1, s * 0.11, k3(c, 1.25), 1, '');
  }
}
/** Simple road vehicle body: a box with windows round it. */
function coach(r: Recorder, w: number, h: number, l: number, y0: number, c: RGB, win: [number, number], n: number, band?: RGB): void {
  r.box('gloss', null, 0, y0 + h / 2, 0, w, h, l, c, 1, '');
  r.box('gloss', null, 0, y0 + h + 0.05, 0, w - 0.3, 0.12, l - 0.4, k3(c, 0.95));
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) r.panel('glass', null, s * (w / 2 + 0.012), (win[0] + win[1]) / 2, -l / 2 + ((k + 0.5) * l) / n, l / n - 0.14, win[1] - win[0], (s * Math.PI) / 2, GLASS);
  r.panel('glass', null, 0, (win[0] + win[1]) / 2, -l / 2 - 0.012, w - 0.3, win[1] - win[0] + 0.3, Math.PI, GLASS);
  if (band) for (const s of [-1, 1]) r.panel('gloss', null, s * (w / 2 + 0.01), win[0] - 0.32, 0, l, 0.26, (s * Math.PI) / 2, band);
  for (const s of [-1, 1]) {
    r.box('glow', null, s * (w / 2 - 0.3), y0 + 0.45, -l / 2 - 0.03, 0.3, 0.18, 0.06, [0.8, 0.8, 0.72], 1, '');
    r.box('gloss', null, s * (w / 2 - 0.2), y0 + 0.5, l / 2 + 0.02, 0.16, 0.36, 0.05, [0.45, 0.02, 0.015], 1, '');
  }
}
const bogie = (r: Recorder, z: number) => {
  r.box('flat', null, 0, 0.62, z, 2.3, 0.4, 2.3, [0.05, 0.05, 0.05], 1, '');
  for (const q of [-0.9, 0.9]) for (const s of [-1, 1]) r.cyl('steel', null, s > 0 ? 0.68 : -0.8, 0.46, z + q, 0.46, 0.46, 0.12, 14, [0.2, 0.18, 0.17], { axis: 'x', base: true });
};
const wagonFrame = (r: Recorder, l: number, c: RGB) => {
  r.box('flat', null, 0, 1.08, 0, 2.7, 0.26, l, c, 1, '');
  for (const s of [-1, 1]) {
    bogie(r, s * (l / 2 - 2.2));
    r.box('flat', null, 0, 1, s * (l / 2 + 0.35), 0.4, 0.4, 0.8, BLACK, 1, '');
  }
};
const bench = (r: Recorder, y = 0.46, w = 1.6, c: RGB = WOOD) => {
  for (const z of [-0.16, 0, 0.16]) r.box('flat', null, 0, y, z, w, 0.045, 0.13, c, 1, '');
  for (const k of [0.2, 0.36]) r.box('flat', null, 0, y + k, -0.26 - k * 0.2, w, 0.13, 0.04, c, 1, '');
  for (const s of [-1, 1]) {
    r.box('flat', null, s * (w / 2 - 0.2), y / 2, 0, 0.06, y, 0.4, BLACK);
    r.box('flat', null, s * (w / 2 - 0.2), y + 0.24, -0.3, 0.05, 0.5, 0.05, BLACK);
  }
};
const ladder = (r: Recorder, x: number, z: number, y0: number, y1: number, c: RGB) => {
  for (const s of [-0.22, 0.22]) r.box('flat', null, x + s, (y0 + y1) / 2, z, 0.05, y1 - y0, 0.05, c);
  for (let y = y0 + 0.3; y < y1; y += 0.4) r.box('flat', null, x, y, z, 0.44, 0.035, 0.035, c, 1, '');
};
const container = (l: number): Model => (r, v, label) => {
  const c = col(PAINT, v),
    dk = k3(c, 0.7);
  r.box('ribbed', null, 0, 1.3, 0, l - 0.12, 2.44, 2.32, hue('ribbed', PAINT[v % PAINT.length]!, 1.05), 0.6);
  for (const x of [-1, 1]) for (const z of [-1, 1]) r.box('flat', null, x * (l / 2 - 0.08), 1.3, z * 1.14, 0.16, 2.6, 0.16, dk);
  for (const y of [0.08, 2.52]) {
    for (const z of [-1, 1]) r.box('flat', null, 0, y, z * 1.16, l, 0.16, 0.12, dk, 1, '');
    for (const x of [-1, 1]) r.box('flat', null, x * (l / 2 - 0.06), y, 0, 0.12, 0.16, 2.4, dk, 1, '');
  }
  for (const z of [-0.8, -0.28, 0.28, 0.8]) r.box('steel', null, l / 2 + 0.02, 1.3, z, 0.05, 2.3, 0.05, STEEL);
  const n = label || ['NORSUND', 'TRADEWIND', 'OSTARA LINE', 'KELP & CO', 'MERIDIAN', ''][v % 6]!;
  if (n) for (const s of [-1, 1]) r.panel('decal', null, s * (l > 8 ? -l * 0.2 : 0), 1.7, s * 1.19, 3.6, 0.7, s > 0 ? 0 : Math.PI, WHITE, plate(n, 'rgba(0,0,0,0)', '#eceae2', 512, 96, { font: 1 }));
};

const lampHead = (r: Recorder, x: number, y: number, z: number) => {
  r.box('flat', null, x, y, z, 0.26, 0.12, 0.66, GREY, 1, '');
  r.box('glow', null, x, y - 0.065, z, 0.2, 0.03, 0.54, [0.95, 0.85, 0.68], 1, '');
};

export const MODELS: Record<string, Model> = {
  // ---------------------------------------------------------------- street
  lamp: (r) => {
    r.cyl('flat', null, 0, -0.3, 0, 0.12, 0.12, 0.9, 9, GREY);
    r.cyl('flat', null, 0, 0.5, 0, 0.085, 0.055, 6.2, 9, GREY);
    r.beam('flat', null, [0, 6.6, 0], [0, 6.95, 1.3], 0.07, GREY);
    lampHead(r, 0, 6.95, 1.6);
  },
  lamp2: (r) => {
    r.cyl('flat', null, 0, -0.3, 0, 0.17, 0.09, 10.2, 10, GALV);
    for (const s of [-1, 1]) {
      r.beam('flat', null, [0, 9.7, 0], [0, 10, s * 1.7], 0.09, GALV);
      lampHead(r, 0, 9.98, s * 2);
    }
  },
  oldlamp: (r) => {
    r.lathe('flat', null, 0, -0.2, 0, [[0.2, 0], [0.2, 0.4], [0.12, 0.55], [0.07, 0.9], [0.05, 3.1], [0.09, 3.2], [0.04, 3.3]], 10, BLACK);
    r.lathe('glow', null, 0, 3.12, 0, [[0.1, 0], [0.2, 0.42], [0.16, 0.44]], 6, [1, 0.82, 0.55]);
    r.cyl('flat', null, 0, 3.56, 0, 0.25, 0.03, 0.22, 6, BLACK, { flat: true });
  },
  signal: (r) => {
    r.cyl('flat', null, 0, -0.3, 0, 0.12, 0.09, 6.3, 10, GREY);
    r.beam('flat', null, [0, 5.7, 0], [-5.2, 6.1, 0], 0.11, GREY);
    const light = (x: number, y: number, on: number) => {
      r.box('flat', null, x, y, 0.02, 0.36, 1.05, 0.24, BLACK, 1, '');
      [RED, YELLOW, lin('#1f9a4a')].forEach((c, k) => r.cyl(k === on ? 'neon' : 'flat', null, x, y + 0.32 - k * 0.32, 0.14, 0.11, 0.11, 0.04, 12, k === on ? c : k3(c, 0.12), { axis: 'z' }));
    };
    light(-4.9, 5.5, 2);
    light(-2.6, 5.35, 2);
    light(0.24, 3.1, 2);
    r.box('flat', null, 0.16, 1.2, 0, 0.14, 0.24, 0.12, YELLOW, 1, '');
  },
  hydrant: (r) => {
    r.lathe('gloss', null, 0, 0, 0, [[0.16, 0], [0.16, 0.06], [0.11, 0.08], [0.11, 0.52], [0.15, 0.55], [0.13, 0.66], [0.05, 0.76], [0.03, 0.82]], 12, RED);
    for (const s of [-1, 1]) r.cyl('gloss', null, s > 0 ? 0.08 : -0.2, 0.42, 0, 0.06, 0.06, 0.12, 8, PALE, { axis: 'x', base: true });
    r.cyl('gloss', null, 0, 0.36, 0.08, 0.08, 0.08, 0.12, 8, PALE, { axis: 'z' });
  },
  bollard: (r, v) => {
    r.cyl('flat', null, 0, -0.2, 0, 0.1, 0.1, 1.05, 10, v % 2 ? YELLOW : BLACK);
    for (const y of [0.55, 0.7]) r.cyl('flat', null, 0, y, 0, 0.104, 0.104, 0.08, 10, v % 2 ? BLACK : PALE, { cap: false });
  },
  dumpster: (r, v) => {
    const c = col(['#2f5a40', '#24507a', '#7a3a22', '#4a4d50'], v);
    r.box('gloss', null, 0, 0.72, 0, 2.5, 1.1, 1.45, c);
    for (let k = -4; k <= 4; k++) r.box('gloss', null, k * 0.28, 0.72, 0.74, 0.06, 1.05, 0.05, k3(c, 0.8), 1, '');
    for (const s of [-1, 1]) r.quad('rubber', null, [s * 0.62 - 0.6, 1.3, 0.76], [s * 0.62 + 0.6, 1.3, 0.76], [s * 0.62 - 0.6, 1.5, -0.74], [s * 0.62 + 0.6, 1.5, -0.74], [0.04, 0.045, 0.045]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) r.cyl('rubber', null, x * 1.05, 0, z * 0.55, 0.09, 0.09, 0.17, 8, BLACK);
  },
  busstop: (r) => {
    for (const x of [-1.95, 1.95]) for (const z of [-0.65, 0.65]) r.box('steel', null, x, 1.25, z, 0.08, 2.5, 0.08, GREY);
    r.box('gloss', null, 0, 2.56, 0, 4.3, 0.12, 1.8, GREY, 1, '');
    r.box('glass', null, 0, 1.3, -0.66, 3.8, 1.9, 0.03, [0.1, 0.13, 0.14], 1, '');
    r.box('steel', null, -1.95, 1.2, 0, 0.1, 1.8, 1.2, BLACK, 1, '');
    r.panel('signs', null, -1.89, 1.2, 0, 1.1, 1.65, Math.PI / 2, WHITE, plate('VELLUM|98.4|ALL NIGHT', '#4a1d5c', '#ffd9f2', 256, 384, { font: 1 }));
    r.box('flat', null, 0.3, 0.46, -0.35, 2.6, 0.06, 0.4, WOOD, 1, '');
    for (const x of [-0.8, 1.4]) r.box('steel', null, x, 0.22, -0.35, 0.06, 0.46, 0.3, GREY);
  },
  billboard: (r, v) => {
    for (const x of [-2.6, 2.6]) r.cyl('flat', null, x, -0.6, 0, 0.17, 0.17, 7.6, 8, GREY);
    r.box('flat', null, 0, 5.4, 0, 9.4, 3.8, 0.24, GREY, 1, '');
    r.panel('signs', null, 0, 5.4, 0.13, 9.1, 3.5, 0, WHITE, poster(v));
    r.panel('signs', null, 0, 5.4, -0.13, 9.1, 3.5, Math.PI, WHITE, poster(v + 5));
    r.box('flat', null, 0, 3.35, 0.7, 9.4, 0.06, 0.9, GALV, 1, '');
    for (const x of [-3, 0, 3]) r.beam('flat', null, [x, 3.4, 1.1], [x, 3.7, 1.7], 0.06, GREY);
  },
  totem: (r, v, label) => {
    const c = col(['#c33a22', '#0d2b45', '#1f7a78'], v);
    r.box('flat', null, 0, 3.3, 0, 0.5, 6.8, 0.4, PALE);
    r.box('gloss', null, 0, 5.6, 0, 2.6, 2.2, 0.55, c, 1, '');
    for (const s of [1, -1]) r.panel('signs', null, 0, 5.75, s * 0.285, 2.4, 0.9, s > 0 ? 0 : Math.PI, WHITE, plate(label || 'NORTHBOUND', v % 3 === 1 ? '#0d2b45' : '#f3f1ea', v % 3 === 1 ? '#f5b942' : '#1b1e22', 512, 192, { font: 1 }));
    r.box('flat', null, 0, 3.6, 0, 2.2, 1.6, 0.44, BLACK, 1, '');
    for (const s of [1, -1]) r.panel('signs', null, 0, 3.6, s * 0.23, 2.0, 1.45, s > 0 ? 0 : Math.PI, WHITE, plate('REGULAR 3.49|DIESEL 3.89', '#111417', '#ffcf5a', 384, 256, { font: 1 }));
  },
  neonsign: (r, v, label) => {
    // Motel pylon with an arrow of bulbs.
    r.box('flat', null, -1.6, 4, 0, 0.3, 8.6, 0.3, GREY);
    r.box('flat', null, 1.2, 4, 0, 0.3, 8.6, 0.3, GREY);
    r.box('gloss', null, 0, 7.4, 0, 5.4, 2.6, 0.5, lin('#1f7a78'), 1, '');
    r.box('gloss', null, 0, 5.3, 0, 4, 1, 0.45, lin('#e9c05a'), 1, '');
    for (const s of [1, -1]) {
      r.panel('signs', null, 0, 7.5, s * 0.26, 5, 1.6, s > 0 ? 0 : Math.PI, WHITE, plate(label?.split('|')[0] || 'MOTEL', '#1f7a78', '#fff4e0', 512, 160, { font: 4 }));
      r.panel('signs', null, 0, 5.3, s * 0.235, 3.7, 0.8, s > 0 ? 0 : Math.PI, WHITE, plate(label?.split('|')[1] ?? (v % 2 ? 'POOL · TV · VACANCY' : 'VACANCY · ICE COLD AC'), '#e9c05a', '#5a1d18', 512, 110, { font: 0 }));
    }
    for (const y of [6.12, 8.68]) r.box('neon', null, 0, y, 0, 5.5, 0.08, 0.56, [1, 0.25, 0.4], 1, '');
    for (const x of [-2.72, 2.72]) r.box('neon', null, x, 7.4, 0, 0.08, 2.6, 0.56, [1, 0.25, 0.4], 1, '');
    for (let k = 0; k < 9; k++) r.box('neon', null, 3.2 + Math.sin(k * 0.35) * 0.9, 8.8 - k * 0.5, 0, 0.18, 0.18, 0.4, [1, 0.8, 0.4], 1, '');
  },
  // ---------------------------------------------------------------- signs
  roadsign: (r, _v, label) => {
    onPost(r, roadSign(label || 'limit:35'), label.startsWith('limit') ? 0.8 : 0.85, label.startsWith('limit') ? 0.95 : 0.85, 2.2);
  },
  guide: (r, _v, label) => {
    const lines = label.replace(/^#/, '').split('|');
    const h = 0.55 * lines.length + 0.2;
    onPost(r, guide(lines, { bg: label.startsWith('#') ? '#1c4f9c' : undefined }), 3.9, h, 2.1 + h / 2, 2);
  },
  plate: (r, v, label) => {
    const [bg, fg] = ([['#4a3221', '#f0e4c8'], ['#0b5a3a', '#f7f7f2'], ['#1c4f9c', '#f7f7f2'], ['#17191c', '#f2c21b'], ['#f3f1ea', '#1b1e22']] as const)[v % 5]!;
    onPost(r, plate(label, bg, fg, 512, 192, { border: fg }), 3.2, 1.2, 1.6, 2);
  },
  welcome: (r, _v, label) => {
    r.box('stone', null, 0, 0.35, 0, 6, 1.1, 0.8, [1.4, 1.35, 1.3]);
    for (const s of [-1, 1]) r.box('boards', null, s * 2.9, 1.5, 0, 0.3, 3, 0.3, [1.2, 1, 0.8]);
    for (const s of [1, -1]) r.panel('signs', null, 0, 1.9, s * 0.1, 5.4, 1.7, s > 0 ? 0 : Math.PI, WHITE, plate(label, '#2b4a35', '#f1e6c8', 768, 240, { font: 2, border: '#c8a24a' }));
    r.box('boards', null, 0, 1.9, 0, 5.6, 1.9, 0.16, [1.2, 1, 0.8], 1, '');
  },
  gantrysign: (r, _v, label) => {
    // Over the carriageway: arm to −x.
    for (const x of [-1, 1]) r.cyl('flat', null, x * 0.3, -0.5, 0, 0.2, 0.16, 7.6, 10, GALV);
    lattice(r, [0, 6.8, 0], [-9.5, 6.8, 0], 0.9, 0.9, GALV, 9, 0.07);
    const p = label.split('/');
    p.forEach((t, k) => {
      const lines = t.split('|'),
        h = 0.62 * lines.length + 0.3;
      r.box('flat', null, -3 - k * 4.4, 6.9, 0.52, 4.2, h, 0.06, GREY, 1, '');
      r.panel('signs', null, -3 - k * 4.4, 6.9, 0.56, 4.1, h, 0, WHITE, guide(lines));
    });
  },
  // ---------------------------------------------------------------- power
  powerpole: (r) => {
    r.cyl('logs', null, 0, -0.8, 0, 0.19, 0.13, 10, 9, [1.9, 1.75, 1.55]);
    r.box('boards', null, 0, 8.4, 0, 2.5, 0.13, 0.13, [1, 0.9, 0.8], 1, '');
    for (const x of [-1.05, 0.4, 1.05]) r.cyl('gloss', null, x, 8.46, 0, 0.05, 0.06, 0.18, 7, lin('#5a6a5a'));
    r.box('boards', null, 0, 7.2, 0, 1, 0.1, 0.1, [1, 0.9, 0.8], 1, '');
    for (const s of [-1, 1]) r.beam('flat', null, [0, 7.8, 0.08], [s * 0.8, 8.36, 0.08], 0.05, GREY);
  },
  powertrans: (r) => {
    MODELS.powerpole!(r, 0, '');
    r.cyl('flat', null, 0.42, 6.4, 0, 0.27, 0.27, 0.95, 10, GALV);
  },
  pylon: (r) => {
    lattice(r, [0, -0.5, 0], [0, 15, 0], 5.4, 1.9, GALV, 7, 0.1);
    lattice(r, [0, 15, 0], [0, 28, 0], 1.9, 0.5, GALV, 8, 0.08);
    for (const [y, w] of [[17.8, 7.6], [22.4, 6.2]] as number[][]) for (const s of [-1, 1]) {
      r.beam('flat', null, [s * 0.6, y! + 0.9, 0.3], [s * w!, y!, 0], 0.1, GALV);
      r.beam('flat', null, [s * 0.6, y! + 0.9, -0.3], [s * w!, y!, 0], 0.1, GALV);
      r.beam('flat', null, [s * 0.6, y! - 0.3, 0], [s * w!, y!, 0], 0.1, GALV);
      r.cyl('gloss', null, s * w!, y! - 1.3, 0, 0.1, 0.1, 1.2, 7, lin('#6a7a70'));
    }
  },
  // ---------------------------------------------------------------- nature
  boulder: (r, v, _l, tint) => rock(r, stoneMat(tint), v % 5, 1.35, 0.95, 1.15, 0.45, stoneTone(tint)),
  rock: (r, v, _l, tint) => rock(r, stoneMat(tint), v % 5, 2.6, 2.1, 2.2, 1.0, stoneTone(tint)),
  crag: (r, v, _l, tint) => rock(r, stoneMat(tint), v % 5, 4.6, 4.2, 4.0, 2.2, stoneTone(tint), 3),
  spire: (r, v, _l, tint) => {
    // Desert hoodoo: stacked, with a hard cap.
    const q = v % 3;
    rock(r, (tint as 'rock') || 'strata', q, 3.2, 5, 3, 3.2, [1.7, 1.5, 1.35], 3);
    rock(r, (tint as 'rock') || 'strata', q + 7, 2.1, 5.5, 2, 9.5, [1.9, 1.6, 1.4], 3);
    rock(r, (tint as 'rock') || 'strata', q + 11, 2.7, 1.6, 2.6, 15, [1.2, 1.05, 1], 2);
  },
  log: (r) => {
    r.cyl('logs', null, -2.2, 0.32, 0, 0.32, 0.27, 4.4, 10, [2, 1.9, 1.7], { axis: 'x', base: true });
  },
  logpile: (r, v) => {
    const rnd = mulberry(v % 3 + 5);
    for (let row = 0; row < 4; row++) for (let k = 0; k < 5 - row; k++) {
      const c: RGB = [2, 1.8, 1.5].map((q) => q * (0.8 + rnd() * 0.3)) as RGB;
      r.cyl('logs', null, -3.05 + rnd() * 0.2, 0.26 + row * 0.44, (k - (4 - row) / 2) * 0.52, 0.26, 0.24, 5.9, 9, c, { axis: 'x' });
      for (const e of [-3.06, 2.98]) r.cyl('flat', null, e, 0.26 + row * 0.44, (k - (4 - row) / 2) * 0.52, 0.235, 0.235, 0.04, 9, lin('#c09a68'), { axis: 'x', base: true });
    }
  },
  snowpile: (r, v) => rock(r, 'pale', v % 3, 2.4, 0.9, 1.7, 0.2, [1.5, 1.85, 2.5]),
  // ---------------------------------------------------------------- walls and fences
  stonewall: (r, v) => {
    r.box('stone', null, 0, 0.2, 0, 4.02, 1.4, 0.46, [1.4, 1.35, 1.3]);
    for (let k = 0; k < 9; k++) r.box('stone', null, -1.8 + k * 0.45, 0.96, 0, 0.42, 0.18 + ((k * 7 + v) % 3) * 0.03, 0.5, [1.2, 1.15, 1.1]);
  },
  parapet: (r) => {
    r.box('stucco', null, 0, 0.3, 0, 4.02, 1.1, 0.34, hue('stucco', '#e8dcc4'));
    r.box('stone', null, 0, 0.88, 0, 4.02, 0.12, 0.46, [1.6, 1.5, 1.4], 1, '');
  },
  hedge: (r) => {
    r.box('hedge', null, 0, 0.62, 0, 4.06, 1.5, 0.8, [0.9, 1, 0.8]);
    r.box('hedge', null, 0, 1.36, 0, 4.0, 0.12, 0.62, [1.05, 1.15, 0.9]);
  },
  planter: (r, v) => {
    r.box('concrete', null, 0, 0.3, 0, 2.2, 0.7, 0.9, [1.8, 1.8, 1.75]);
    r.box('hedge', null, 0, 0.8, 0, 2, 0.4, 0.7, v % 2 ? [1.6, 0.6, 0.6] : [0.9, 1, 0.7]);
  },
  guardstone: (r) => r.lathe('stone', null, 0, -0.1, 0, [[0.2, 0], [0.18, 0.6], [0.1, 0.8], [0.01, 0.82]], 8, [1.9, 1.85, 1.8]),
  quaybollard: (r) => r.lathe('flat', null, 0, 0, 0, [[0.28, 0], [0.18, 0.08], [0.17, 0.32], [0.3, 0.4], [0.28, 0.52], [0.02, 0.58]], 12, BLACK),
  // ---------------------------------------------------------------- farm
  silo: (r) => {
    r.cyl('ribbed', null, 0, 0, 0, 2.7, 2.7, 11, 20, hue('ribbed', '#c3c8ca'));
    r.lathe('ribbed', null, 0, 11, 0, [[2.75, 0], [2.3, 1], [1.3, 1.75], [0.05, 2]], 20, hue('ribbed', '#a4aaad'));
    for (let y = 1.5; y < 11; y += 1.6) r.cyl('flat', null, 0, y, 0, 2.73, 2.73, 0.08, 20, GALV, { cap: false });
    ladder(r, 0, 2.86, 0.5, 11.6, GALV);
  },
  silo2: (r) => {
    r.cyl('precast', null, 0, 0, 0, 2, 2, 9.4, 18, hue('precast', '#b9b2a2'));
    r.lathe('gloss', null, 0, 9.4, 0, [[2.05, 0], [1.75, 0.9], [1.0, 1.55], [0.03, 1.8]], 18, lin('#24507a'));
    for (let y = 0.8; y < 9.4; y += 0.8) r.cyl('flat', null, 0, y, 0, 2.02, 2.02, 0.05, 18, GREY, { cap: false });
  },
  haybig: (r) => r.cyl('boards', null, -0.65, 0.68, 0, 0.68, 0.68, 1.3, 18, hue('boards', '#c9a24e', 0.9), { axis: 'x', base: true }),
  windmill: (r) => {
    lattice(r, [0, -0.3, 0], [0, 10, 0], 2.2, 0.5, GALV, 6, 0.07);
    r.box('flat', null, 0, 10.2, 0, 0.4, 0.4, 0.8, GREY, 1, '');
    r.box('steel', null, 0, 10.2, -1.7, 0.05, 1, 1.3, lin('#a8b2b5'), 1, '');
  },
  windmillrotor: (r) => {
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 6.283;
      r.quad('steel', null, [Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0], [Math.cos(a + 0.12) * 0.4, Math.sin(a + 0.12) * 0.4, 0.08], [Math.cos(a) * 1.7, Math.sin(a) * 1.7, 0], [Math.cos(a + 0.28) * 1.7, Math.sin(a + 0.28) * 1.7, 0.2], [0.55, 0.57, 0.58]);
    }
  },
  arch: (r, v) => {
    // Natural arch, 34 m across and 17 m high: room for a road underneath.
    const g = new THREE.TorusGeometry(14, 3.4, 9, 22, Math.PI).toNonIndexed();
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const n = 1 + 0.12 * Math.sin(x * 0.9 + v) * Math.cos(z * 1.1 + y * 0.5) + 0.07 * Math.sin(y * 2.3 + x);
      const foot = 1 + 0.5 * Math.max(0, 1 - y / 7);
      p.setXYZ(i, x * n * (1 + (foot - 1) * 0.12), y * 1.02 * n - 1.2, z * n * foot);
    }
    g.computeVertexNormals();
    const N = g.attributes.normal!,
      u = g.attributes.uv!;
    for (let i = 0; i < p.count; i++) u.setXY(i, Math.abs(N.getX(i)) > Math.abs(N.getZ(i)) ? p.getZ(i) : p.getX(i), p.getY(i));
    r.geo('strata', null, g, [1.75, 1.5, 1.35]);
  },
  portal: (r) => {
    // Tunnel mouth in dressed stone, facing +z; the line goes on in the dark.
    const c: RGB = [1.35, 1.3, 1.22];
    for (const s of [-1, 1]) {
      r.box('stone', null, s * 5.9, 3.2, -1.6, 6.6, 9.6, 3.2, c);
      r.box('stone', null, s * 3.1, 3, 0.2, 0.9, 9.2, 0.9, k3(c, 1.15));
      r.box('concrete', null, s * 5.9, 8.2, -1.6, 7, 0.5, 3.6, [1.7, 1.7, 1.65], 1, '');
      r.beam('stone', null, [s * 9, 6, -1.4], [s * 16, 1, -1.4], 2, c);
    }
    r.box('stone', null, 0, 7.2, -1.6, 6, 2.2, 3.2, c, 1, '');
    r.box('concrete', null, 0, 8.6, -1.6, 7.4, 0.6, 3.8, [1.7, 1.7, 1.65], 1, '');
    // Arch stones.
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * Math.PI;
      r.box('stone', new THREE.Matrix4().makeRotationZ(a - Math.PI / 2).setPosition(Math.cos(a) * 2.9, 3.9 + Math.sin(a) * 2.4, 0.1), 0, 0, 0, 1, 0.7, 0.7, k3(c, 1.2), 1, '');
    }
    r.panel('flat', null, 0, 3, -2.6, 6, 7, 0, [0.004, 0.004, 0.005]);
    for (const s of [-1, 1]) r.panel('flat', null, s * 2.66, 3, -1.2, 3, 7, (-s * Math.PI) / 2, [0.02, 0.02, 0.022]);
  },
  bridgetower: (r, v) => {
    // Suspension bridge tower: the deck passes 16.5 m over the water, the cables leave at 62 m.
    const c = lin(['#8f3a26', '#5d7480', '#c9c4b6'][v % 3]!);
    for (const s of [-1, 1]) {
      r.box('gloss', null, s * 10.6, 18, 0, 2.6, 88, 3, c);
      r.box('concrete', null, s * 10.6, -14, 0, 6, 30, 9, [1.5, 1.5, 1.45], 1, '');
      r.box('gloss', null, s * 10.6, 62.6, 0, 3.4, 1.2, 3.8, k3(c, 0.8), 1, '');
    }
    for (const y of [10, 26, 40, 58]) r.box('gloss', null, 0, y, 0, 21.2, y > 50 ? 3 : 2, 2.2, c, 1, '');
    for (const [a, b] of [[27, 39], [41, 56.6]]) for (const s of [-1, 1]) r.beam('gloss', null, [s * 9.4, a!, 0], [-s * 9.4, b!, 0], 0.9, c);
    r.cyl('neon', null, 0, 59.6, 0, 0.3, 0.3, 1, 8, [1, 0.1, 0.06]);
  },
  ship: (r, v) => {
    // Container ship, 168 m, bow at −z.
    const c = lin(['#1c2f4a', '#6b1f1c', '#23463a'][v % 3]!),
      red: RGB = lin('#6d1a16');
    const half = (z: number) => 12 * (z < -52 ? Math.sqrt(Math.max(0, 1 - ((-52 - z) / 33) ** 2)) : z > 70 ? 1 - ((z - 70) / 14) * 0.25 : 1);
    const Z = [-85, -82, -77, -70, -61, -52, 0, 70, 84];
    for (let k = 0; k + 1 < Z.length; k++) {
      const a = Z[k]!,
        b = Z[k + 1]!;
      const up = (z: number) => 9 + Math.max(0, (-60 - z) / 25) * 3.4;
      for (const s of [-1, 1]) {
        const p = (z: number, y: number, k2: number) => [s * half(z) * k2, y, z];
        const quad = (y0: (z: number) => number, y1: (z: number) => number, k0: number, k1: number, col2: RGB) => (s > 0 ? r.quad('gloss', null, p(b, y0(b), k0), p(a, y0(a), k0), p(b, y1(b), k1), p(a, y1(a), k1), col2) : r.quad('gloss', null, p(a, y0(a), k0), p(b, y0(b), k0), p(a, y1(a), k1), p(b, y1(b), k1), col2));
        quad(() => -5, () => 0.6, 0.86, 0.95, red);
        quad(() => 0.6, up, 0.95, 1, c);
      }
      r.quad('flat', null, [-half(b), up(b) - 0.8, b], [half(b), up(b) - 0.8, b], [-half(a), up(a) - 0.8, a], [half(a), up(a) - 0.8, a], [0.12, 0.05, 0.04]);
    }
    r.box('gloss', null, 0, 3, 84, 17.6, 12, 0.4, c, 1, '');
    // Bridge house and funnel.
    r.box('gloss', null, 0, 18, 62, 21, 20, 11, PALE, 1, '');
    r.box('gloss', null, 0, 28.6, 60, 27, 2.6, 7, PALE, 1, '');
    r.panel('glass', null, 0, 28.8, 56.45, 26, 1.4, Math.PI, GLASS);
    for (let q = 0; q < 6; q++) r.panel('glass', null, 0, 11 + q * 2.8, 56.45, 17, 0.9, Math.PI, GLASS);
    r.box('gloss', null, 0, 24, 73, 6, 14, 6, c, 1, '');
    r.cyl('flat', null, 0, 30, 60, 0.3, 0.15, 9, 8, PALE);
    // Boxes on deck, bay by bay.
    const rnd = mulberry(v * 31 + 5);
    for (let bay = 0; bay < 8; bay++) {
      const z = -58 + bay * 13.4,
        n = Math.max(4, Math.min(9, Math.floor((half(z - 6) * 2) / 2.5)));
      const high = 2 + Math.floor(rnd() * 3);
      for (let q = 0; q < n; q++) {
        const h = Math.max(1, high - (rnd() > 0.7 ? 1 : 0));
        for (let u = 0; u < h; u++) r.box('ribbed', null, (q - (n - 1) / 2) * 2.5, 9.6 + u * 2.6, z, 2.42, 2.55, 12.2, hue('ribbed', PAINT[Math.floor(rnd() * 8)]!, 1), 0.6, u === h - 1 ? 'b' : 'tb');
      }
    }
  },
  ferris: (r) => {
    for (const z of [-2.6, 2.6]) for (const s of [-1, 1]) r.beam('gloss', null, [s * 11, 0, z * 1.5], [0, 25, z], 0.8, PALE);
    r.cyl('gloss', null, 0, 25, -3.2, 1.1, 1.1, 6.4, 16, RED, { axis: 'z', base: true });
    r.box('boards', null, 0, 0.5, 0, 12, 1, 8, [1.4, 1.3, 1.15], 1, '');
    r.box('gloss', null, 8.6, 1.5, 3.6, 2.2, 2.6, 2.2, RED, 1, '');
    r.panel('signs', null, 0, 1.7, 4.06, 8, 1, 0, WHITE, plate('THE BIG WHEEL', '#a81f1a', '#fff4e0', 512, 64, { font: 1 }));
  },
  ferriswheel: (r) => {
    const n = 20,
      R = 21;
    for (const z of [-1.7, 1.7])
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 6.28319,
          b = ((k + 1) / n) * 6.28319;
        r.beam('gloss', null, [Math.cos(a) * R, Math.sin(a) * R, z], [Math.cos(b) * R, Math.sin(b) * R, z], 0.36, PALE);
        r.beam('gloss', null, [Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.62, z], [Math.cos(b) * R * 0.62, Math.sin(b) * R * 0.62, z], 0.2, PALE);
        r.beam('gloss', null, [0, 0, z], [Math.cos(a) * R, Math.sin(a) * R, z], 0.15, PALE);
        r.beam('neon', null, [Math.cos(a) * (R + 0.25), Math.sin(a) * (R + 0.25), z], [Math.cos(b) * (R + 0.25), Math.sin(b) * (R + 0.25), z], 0.12, k % 2 ? [1, 0.7, 0.35] : [0.4, 0.75, 1]);
      }
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28319;
      const x = Math.cos(a) * R,
        y = Math.sin(a) * R;
      r.cyl('gloss', null, x, y, -1.2, 1.05, 1.05, 2.4, 10, col(['#a8281f', '#24507a', '#e0a614', '#2f5a40'], k), { axis: 'z', base: true });
      r.beam('gloss', null, [x, y, -1.7], [x, y, 1.7], 0.2, PALE);
    }
  },
  carousel: (r) => {
    r.cyl('boards', null, 0, 0, 0, 4.4, 4.4, 0.5, 24, [1.4, 1.2, 1]);
    r.cyl('gloss', null, 0, 0.5, 0, 0.7, 0.7, 3.4, 12, YELLOW);
    r.lathe('gloss', null, 0, 3.6, 0, [[4.7, 0], [4.7, 0.6], [2.4, 1.7], [0.1, 2.5]], 24, RED);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283,
        x = Math.cos(a) * 3.4,
        z = Math.sin(a) * 3.4;
      r.cyl('steel', null, x, 0.5, z, 0.04, 0.04, 3.2, 6, YELLOW);
      r.box('gloss', new THREE.Matrix4().makeRotationY(-a), 3.4, 1.4 + (k % 3) * 0.25, 0, 0.35, 0.5, 1.2, col(['#e8e6df', '#8a6a4a', '#3a3a3c'], k), 1, '');
      r.box('neon', null, Math.cos(a) * 4.72, 3.9, Math.sin(a) * 4.72, 0.16, 0.16, 0.16, [1, 0.8, 0.45], 1, '');
    }
  },
  tractor: (r, v) => {
    const c = col(['#2f6b34', '#a8281f', '#24507a'], v);
    r.box('gloss', null, 0, 1.2, -0.9, 0.9, 0.7, 1.9, c, 1, '');
    r.box('gloss', null, 0, 2.6, 0.75, 1.5, 0.1, 1.5, c, 1, '');
    r.box('glass', null, 0, 1.95, 0.75, 1.4, 1.2, 1.35, [0.08, 0.1, 0.1], 1, '');
    r.cyl('flat', null, 0.3, 1.5, -1.2, 0.05, 0.05, 1.1, 7, BLACK);
    for (const s of [-1, 1]) {
      wheel(r, s * 0.62, 0.85, 0.85, 0.85, 0.42, YELLOW);
      wheel(r, s * 0.5, 0.48, -1.4, 0.48, 0.28, YELLOW);
      r.box('gloss', null, s * 0.86, 1.65, 0.8, 0.5, 0.08, 1.3, c, 1, '');
    }
  },
  // ---------------------------------------------------------------- industry
  tank: (r, v) => {
    const c = hue('precast', ['#e6e4dc', '#c8cdd0', '#d9cfb4'][v % 3]!);
    r.cyl('precast', null, 0, 0, 0, 5.7, 5.7, 8, 28, c);
    r.cyl('steel', null, 0, 8, 0, 5.75, 0.4, 0.9, 28, PALE);
    for (const y of [8.4, 9]) r.cyl('flat', null, 0, y, 0, 5.72, 5.72, 0.05, 28, YELLOW, { cap: false });
    // Stairs round the shell.
    for (let k = 0; k < 24; k++) {
      const a = k * 0.09;
      r.box('flat', new THREE.Matrix4().makeRotationY(a), 0, 0.3 + k * 0.33, 6.05, 0.5, 0.05, 0.7, GALV, 1, '');
    }
    r.panel('decal', null, 0, 5.4, 5.76, 3.4, 1.2, 0, WHITE, plate(`T-${(v % 9) + 1}`, 'rgba(0,0,0,0)', '#24507a', 256, 96, { font: 1 }));
  },
  htank: (r, v) => {
    r.cyl('gloss', null, -3, 1.7, 0, 1.1, 1.1, 6, 18, v % 2 ? PALE : lin('#b9bfc2'), { axis: 'x' });
    for (const s of [-1, 1]) {
      r.cyl('gloss', null, s > 0 ? 3 : -3.25, 1.7, 0, s > 0 ? 1.1 : 0.7, s > 0 ? 0.7 : 1.1, 0.25, 18, PALE, { axis: 'x', base: true });
      r.box('concrete', null, s * 1.9, 0.4, 0, 0.5, 1.1, 2, [1.5, 1.5, 1.5]);
    }
  },
  propane: (r) => {
    r.cyl('gloss', null, -1.05, 0.85, 0, 0.48, 0.48, 2.1, 14, PALE, { axis: 'x' });
    for (const s of [-1, 1]) {
      r.cyl('gloss', null, s > 0 ? 1.05 : -1.3, 0.85, 0, s > 0 ? 0.48 : 0.2, s > 0 ? 0.2 : 0.48, 0.25, 14, PALE, { axis: 'x', base: true });
      r.box('concrete', null, s * 0.7, 0.2, 0, 0.25, 0.5, 0.9, [1.5, 1.5, 1.5]);
    }
    r.cyl('flat', null, 0, 1.3, 0, 0.14, 0.14, 0.14, 8, RED);
  },
  cabinet: (r) => {
    r.box('flat', null, 0, 0.75, 0, 1.1, 1.5, 0.6, lin('#8d988f'));
    r.box('flat', null, 0, 0.8, 0.31, 0.03, 1.3, 0.02, BLACK, 1, '');
    r.panel('signs', null, 0.28, 1.1, 0.315, 0.24, 0.24, 0, WHITE, roadSign('warn:!'));
  },
  transformer: (r) => {
    r.box('concrete', null, 0, 0.05, 0, 3.2, 0.5, 2.4, [1.5, 1.5, 1.5]);
    r.box('flat', null, 0, 1.3, 0, 2.2, 2, 1.4, lin('#77847c'));
    for (let k = -5; k <= 5; k++) for (const s of [-1, 1]) r.box('flat', null, k * 0.18, 1.2, s * 0.85, 0.05, 1.5, 0.3, lin('#6a766e'), 1, '');
    for (const x of [-0.6, 0, 0.6]) r.lathe('gloss', null, x, 2.3, 0, [[0.1, 0], [0.14, 0.1], [0.09, 0.2], [0.13, 0.3], [0.08, 0.4], [0.12, 0.5], [0.03, 0.8]], 8, lin('#6b3a28'));
  },
  pipes: (r) => {
    for (let row = 0; row < 3; row++) for (let k = 0; k < 4 - row; k++) r.cyl('steel', null, -3, 0.3 + row * 0.5, (k - (3 - row) / 2) * 0.58, 0.28, 0.28, 6, 12, lin('#6e7f86'), { axis: 'x', base: true, cap: false });
  },
  bigpipe: (r) => {
    const g = new THREE.CylinderGeometry(1.5, 1.5, 3, 24, 1, true).rotateX(Math.PI / 2).translate(0, 1.2, 0);
    r.geo('concrete', null, g, [1.7, 1.7, 1.65], 4);
    const q = new THREE.CylinderGeometry(1.24, 1.24, 3, 24, 1, true).rotateX(Math.PI / 2).translate(0, 1.2, 0);
    q.scale(-1, 1, 1);
    r.geo('concrete', null, q, [1.1, 1.1, 1.05], 4);
    for (const s of [-1, 1]) {
      const e = new THREE.RingGeometry(1.24, 1.5, 24).translate(0, 1.2, 1.5);
      if (s < 0) e.rotateY(Math.PI);
      r.geo('concrete', null, e, [1.8, 1.8, 1.75]);
    }
  },
  spools: (r) => {
    for (const x of [-0.5, 0.5]) r.cyl('boards', null, x - 0.05, 0.9, 0, 0.9, 0.9, 0.1, 20, [1.8, 1.5, 1.2], { axis: 'x', base: true });
    r.cyl('rubber', null, -0.45, 0.9, 0, 0.6, 0.6, 0.9, 16, BLACK, { axis: 'x' });
  },
  drum4: (r, v) => {
    const c = col(['#24507a', '#a8281f', '#3a3d40'], v);
    for (const x of [-0.3, 0.3]) for (const z of [-0.3, 0.3]) {
      r.cyl('gloss', null, x, 0, z, 0.29, 0.29, 0.88, 14, c);
      for (const y of [0.29, 0.58]) r.cyl('gloss', null, x, y, z, 0.3, 0.3, 0.03, 14, c, { cap: false });
    }
  },
  portacabin: (r, v) => {
    const c = hue('ribbed', ['#d9dcd8', '#7f9aa8', '#c9b784'][v % 3]!);
    r.box('ribbed', null, 0, 1.4, 0, 7.2, 2.5, 2.6, c);
    r.box('flat', null, 0, 2.72, 0, 7.4, 0.14, 2.8, GREY, 1, '');
    r.box('flat', null, -2.4, 1.2, 1.31, 0.9, 2.05, 0.06, lin('#24507a'), 1, '');
    for (const x of [-0.3, 2]) {
      r.box('flat', null, x, 1.55, 1.31, 1.5, 1.1, 0.06, PALE, 1, '');
      r.panel('glass', null, x, 1.55, 1.35, 1.36, 0.96, 0, GLASS);
    }
    r.box('steel', null, -2.4, 0.1, 1.7, 1.1, 0.12, 0.7, GALV, 1, '');
  },
  chimney: (r) => {
    r.cyl('brick', null, 0, 0, 0, 2.1, 1.3, 26, 20, hue('brick', '#a0674e'));
    for (const y of [22.6, 24]) r.cyl('flat', null, 0, y, 0, 1.44, 1.4, 0.8, 20, y > 23 ? PALE : RED, { cap: false });
  },
  towercrane: (r) => {
    const c = YELLOW;
    r.box('concrete', null, 0, 0.5, 0, 5, 1.6, 5, [1.6, 1.6, 1.6]);
    lattice(r, [0, 1, 0], [0, 36, 0], 1.8, 1.8, c, 18, 0.12);
    r.box('gloss', null, 0.2, 37, 0, 2, 2, 2, c, 1, '');
    r.box('glass', null, 1.6, 36.8, 0, 1.4, 1.6, 1.5, GLASS, 1, '');
    lattice(r, [0, 38, 0], [0, 44, 0], 1.4, 0.3, c, 4, 0.1);
    lattice(r, [0, 38.4, 0], [38, 38.4, 0], 1.3, 0.9, c, 22, 0.1);
    lattice(r, [0, 38.4, 0], [-12, 38.4, 0], 1.3, 1.1, c, 7, 0.1);
    r.box('concrete', null, -11, 37, 0, 2.4, 2.8, 1.6, [1.4, 1.4, 1.4], 1, '');
    r.beam('flat', null, [0, 44, 0], [26, 39, 0], 0.08, GREY);
    r.beam('flat', null, [0, 44, 0], [-11, 39, 0], 0.08, GREY);
    r.beam('flat', null, [22, 38, 0], [22, 14, 0], 0.05, BLACK);
    r.box('flat', null, 22, 13.6, 0, 0.5, 0.8, 0.4, YELLOW, 1, '');
  },
  sts: (r, v) => {
    // Quay crane: its boom reaches out to −z, over the water.
    const c = lin(['#24507a', '#a8281f', '#d9d4c4'][v % 3]!);
    for (const x of [-9, 9]) for (const z of [-8, 8]) {
      r.box('gloss', null, x, 14, z, 1.3, 27, 1.3, c);
      r.box('flat', null, x, 0.8, z, 1.5, 1.6, 3.4, BLACK);
    }
    for (const z of [-8, 8]) r.box('gloss', null, 0, 27, z, 19.4, 1.7, 1.3, c, 1, '');
    for (const x of [-9, 9]) {
      r.box('gloss', null, x, 12, 0, 0.9, 1.2, 16, c, 1, '');
      r.box('gloss', null, x, 27, 0, 1, 1.5, 16, c, 1, '');
      r.beam('gloss', null, [x, 12.5, -8], [x, 26.5, 8], 0.55, c);
    }
    for (const x of [-2.4, 2.4]) {
      r.box('gloss', null, x, 29.4, -8, 0.8, 1.6, 74, c, 1, '');
      r.beam('gloss', null, [x, 29, -7], [x * 0.6, 48, -4], 0.8, c);
      r.beam('gloss', null, [x, 29, 8], [x * 0.6, 48, -4], 0.6, c);
      r.beam('flat', null, [x * 0.6, 48, -4], [x, 30, -40], 0.22, c);
      r.beam('flat', null, [x * 0.6, 48, -4], [x, 30, -24], 0.22, c);
      r.beam('flat', null, [x * 0.6, 48, -4], [x, 30, 26], 0.22, c);
    }
    for (let z = -44; z < 28; z += 8) r.box('gloss', null, 0, 29.4, z, 4.8, 0.4, 0.4, c, 1, '');
    r.box('ribbed', null, 0, 32.4, 15, 6, 4, 9, hue('ribbed', '#d5d8d6'), 1, '');
    r.box('flat', null, 0, 28, -20, 4, 0.9, 4.6, YELLOW, 1, '');
    r.box('glass', null, 0, 26.6, -17.4, 2, 1.9, 1.9, GLASS, 1, '');
    for (const x of [-1.6, 1.6]) r.beam('flat', null, [x, 27.6, -20], [x, 18, -20], 0.06, BLACK);
    r.box('flat', null, 0, 17.8, -20, 6, 0.4, 2.3, YELLOW, 1, '');
    r.box('neon', null, 0, 48.8, -4, 0.4, 0.4, 0.4, [0.9, 0.05, 0.03], 1, '');
    r.panel('signs', null, 0, 27, 8.68, 12, 1.5, 0, WHITE, plate('PORT CALDER', '#24507a', '#f4f3ee', 768, 96, { font: 1 }));
  },
  rtg: (r, v) => {
    const c = lin(['#c9772e', '#a8281f', '#24507a'][v % 3]!);
    for (const x of [-11, 11]) {
      for (const z of [-3.4, 3.4]) r.box('gloss', null, x, 8.6, z, 0.9, 16, 0.9, c);
      r.box('gloss', null, x, 1.9, 0, 1, 0.9, 9, c, 1, '');
      for (const z of [-3.6, 3.6]) for (const q of [-0.7, 0.7]) wheel(r, x > 0 ? x - 0.25 : x + 0.25, 0.8, z + q, 0.8, 0.5);
      r.box('ribbed', null, x + Math.sign(x) * 1.1, 3.4, 0, 1.3, 2, 4, hue('ribbed', '#d5d8d6'), 1, '');
    }
    for (const z of [-3.4, 3.4]) r.box('gloss', null, 0, 17, z, 23, 1.5, 0.9, c, 1, '');
    r.box('flat', null, -3, 17.8, 0, 4, 1.4, 6, GREY, 1, '');
    r.box('glass', null, -5.6, 15.4, 0, 1.6, 1.9, 1.6, GLASS, 1, '');
    for (const x of [-4.4, -1.6]) r.beam('flat', null, [x, 17, 0], [x, 10, 0], 0.05, BLACK);
    r.box('flat', null, -3, 9.8, 0, 6, 0.35, 2.2, YELLOW, 1, '');
  },
  excavator: (r, v) => {
    const c = v % 2 ? ORANGE : YELLOW;
    for (const s of [-1, 1]) {
      r.box('rubber', null, s * 1.15, 0.5, 0, 0.6, 0.95, 4, BLACK, 1, '');
      for (const z of [-1.5, 0, 1.5]) r.cyl('flat', null, s > 0 ? 1.44 : -1.5, 0.5, z, 0.3, 0.3, 0.06, 10, GREY, { axis: 'x', base: true });
    }
    r.box('gloss', null, 0, 1.75, 0.7, 2.7, 1.2, 3.2, c, 1, '');
    r.box('gloss', null, 0, 1.9, 2.3, 2.6, 1.1, 0.5, GREY, 1, '');
    r.box('glass', null, -0.8, 2.6, -0.5, 1, 1.5, 1.5, GLASS, 1, '');
    r.box('gloss', null, -0.8, 3.38, -0.5, 1.1, 0.1, 1.6, c, 1, '');
    r.beam('gloss', null, [0.4, 1.9, -0.6], [0.4, 4.9, -3.4], 0.5, c, 0.6);
    r.beam('gloss', null, [0.4, 4.9, -3.4], [0.4, 2.2, -5.8], 0.36, c, 0.45);
    r.box('flat', null, 0.4, 1.5, -5.8, 1.1, 1.1, 1, GREY, 1, '');
    r.beam('steel', null, [0.4, 2.8, -1], [0.4, 4.4, -2.9], 0.14, STEEL);
  },
  dozer: (r) => {
    for (const s of [-1, 1]) r.box('rubber', null, s * 1.05, 0.55, 0, 0.55, 1.05, 3.4, BLACK, 1, '');
    r.box('gloss', null, 0, 1.45, -0.5, 1.4, 1, 2, YELLOW, 1, '');
    r.box('glass', null, 0, 2.3, 0.8, 1.4, 1.3, 1.3, GLASS, 1, '');
    r.box('gloss', null, 0, 3, 0.8, 1.6, 0.12, 1.5, YELLOW, 1, '');
    r.box('gloss', null, 0, 0.75, -2.4, 3.2, 1.25, 0.16, YELLOW, 1, '');
  },
  haultruck: (r) => {
    const c = YELLOW;
    r.box('gloss', null, 0, 2.2, 0, 3.4, 1, 8.6, c, 1, '');
    r.box('gloss', null, 0, 2.6, -4, 5.2, 1.9, 1.6, c, 1, '');
    r.box('glass', null, -1.6, 4.2, -3.2, 1.6, 1.4, 1.6, GLASS, 1, '');
    for (const s of [-1, 1]) {
      wheel(r, s * 1.9, 1.5, -2.8, 1.5, 1, c);
      wheel(r, s * 1.7, 1.5, 2.5, 1.5, 1.3, c);
      r.quad('gloss', null, s > 0 ? [2.7, 3.4, 4.6] : [-2.7, 3.4, -2.2], s > 0 ? [2.7, 3.4, -2.2] : [-2.7, 3.4, 4.6], s > 0 ? [3, 5.6, 5] : [-3, 5.6, -2.6], s > 0 ? [3, 5.6, -2.6] : [-3, 5.6, 5], k3(c, 0.92));
    }
    r.box('gloss', null, 0, 3.4, 1.2, 5.4, 0.3, 6.8, c, 1, '');
    r.box('gloss', null, 0, 5.5, -3.4, 5.8, 0.2, 2.6, c, 1, '');
    r.box('gloss', null, 0, 4.4, -2.3, 5.6, 2.2, 0.2, k3(c, 0.85), 1, '');
    rock(r, 'rock', 3, 2.4, 1, 2.8, 4.6, [1, 0.9, 0.8]);
    ladder(r, 1.2, -4.85, 0.8, 3.4, BLACK);
  },
  forklift: (r) => {
    r.box('gloss', null, 0, 0.75, 0.3, 1.1, 0.8, 1.7, ORANGE, 1, '');
    for (const x of [-0.5, 0.5]) for (const z of [-0.4, 0.9]) r.box('flat', null, x, 1.6, z, 0.07, 1.2, 0.07, BLACK);
    r.box('flat', null, 0, 2.2, 0.25, 1.1, 0.06, 1.5, BLACK, 1, '');
    for (const s of [-1, 1]) {
      r.box('steel', null, s * 0.35, 1.3, -0.75, 0.1, 2.6, 0.12, GREY);
      r.box('steel', null, s * 0.3, 0.1, -1.35, 0.12, 0.05, 1.1, STEEL, 1, '');
      wheel(r, s * 0.42, 0.32, -0.3, 0.32, 0.18, YELLOW);
      wheel(r, s * 0.42, 0.27, 0.9, 0.27, 0.16, YELLOW);
    }
  },
  mixer: (r) => {
    MODELS.rig!(r, 6, '');
    r.lathe('gloss', new THREE.Matrix4().makeRotationX(1.2).setPosition(0, 1.9, 0.4), 0, 0, 0, [[0.5, 0], [1.25, 1], [1.3, 2], [0.6, 4], [0.5, 4.2]], 14, PALE);
  },
  pumpjack: (r) => {
    r.box('concrete', null, 0, 0.1, 0.6, 2, 0.6, 7, [1.4, 1.4, 1.4]);
    for (const s of [-1, 1]) for (const z of [-0.5, 1.7]) r.beam('flat', null, [s * 0.9, 0.4, z], [s * 0.1, 4.6, 0.5], 0.16, GREY);
    r.box('gloss', null, 0, 1.2, 3, 1.1, 1.5, 1.3, lin('#2f5a40'), 1, '');
  },
  pumpbeam: (r) => {
    r.box('gloss', null, 0, 0.1, 0, 0.35, 0.5, 6.6, lin('#a8281f'), 1, '');
    r.box('gloss', null, 0, -0.5, -3.4, 0.4, 1.7, 0.5, lin('#a8281f'), 1, '');
    r.box('flat', null, 0, -0.1, 2.8, 0.9, 1.1, 0.9, GREY, 1, '');
    r.box('steel', null, 0, -2.6, -3.5, 0.05, 3, 0.05, STEEL, 1, '');
  },
  solar: (r) => {
    const m = new THREE.Matrix4().makeRotationX(0.42).setPosition(0, 1.5, 0);
    r.box('glass', m, 0, 0, 0, 7.8, 0.06, 3.6, [0.012, 0.022, 0.06], 1, '');
    for (let x = -3.9; x <= 3.95; x += 1.3) r.box('steel', m, x, 0.035, 0, 0.04, 0.02, 3.6, STEEL, 1, '');
    for (const z of [-1.8, 0, 1.8]) r.box('steel', m, 0, 0.035, z, 7.8, 0.02, 0.05, STEEL, 1, '');
    for (const x of [-2.8, 2.8]) r.box('steel', null, x, 0.6, 0, 0.12, 1.9, 0.12, GALV);
  },
  turbine: (r) => {
    r.cyl('gloss', null, 0, -0.5, 0, 1.9, 1.05, 62.5, 20, [0.66, 0.67, 0.67]);
    r.box('gloss', null, 0, 62.9, -1.4, 3, 3, 8, [0.66, 0.67, 0.67], 1, '');
    r.box('flat', null, 0, 1.2, 1.86, 0.9, 2, 0.1, GREY, 1, '');
    r.box('neon', null, 0, 64.8, -3, 0.4, 0.4, 0.4, [0.9, 0.05, 0.03], 1, '');
  },
  rotor: (r) => {
    r.lathe('gloss', new THREE.Matrix4().makeRotationX(Math.PI / 2), 0, -0.8, 0, [[1.3, 0], [1.3, 1.2], [0.8, 2], [0.02, 2.4]], 16, [0.66, 0.67, 0.67]);
    for (let k = 0; k < 3; k++) {
      const m = new THREE.Matrix4().makeRotationZ((k / 3) * 6.2832);
      let py = 1,
        pw = 1;
      for (const [y, w, t] of [[3, 1.1, 0.7], [7, 2.6, 0.5], [16, 1.9, 0.3], [26, 1.1, 0.18], [33, 0.25, 0.06]] as number[][]) {
        for (const s of [1, -1]) {
          const a = [-pw * 0.35, py, s * t! * 0.4],
            b = [pw * 0.65, py, 0],
            c = [-w! * 0.35, y!, s * t! * 0.4],
            d = [w! * 0.65, y!, 0];
          if (s > 0) r.quad('gloss', m, a, b, c, d, [0.66, 0.67, 0.67]);
          else r.quad('gloss', m, b, a, d, c, [0.6, 0.61, 0.61]);
        }
        py = y!;
        pw = w!;
      }
    }
  },
  watertower: (r, _v, label) => {
    for (const x of [-3, 3]) for (const z of [-3, 3]) r.beam('flat', null, [x, -0.5, z], [x * 0.75, 17, z * 0.75], 0.36, PALE);
    for (const y of [5, 11]) {
      const w = 3 - y * 0.045;
      for (const s of [-1, 1]) {
        r.beam('flat', null, [-w, y, s * w], [w, y, s * w], 0.14, PALE);
        r.beam('flat', null, [s * w, y, -w], [s * w, y, w], 0.14, PALE);
        r.beam('flat', null, [-w, y, s * w], [w, y + 5.6, s * w], 0.07, GREY);
        r.beam('flat', null, [w, y, s * w], [-w, y + 5.6, s * w], 0.07, GREY);
      }
    }
    r.lathe('gloss', null, 0, 15.8, 0, [[0.5, 0], [3.2, 0.8], [4.3, 2.1], [4.4, 6.4], [2.6, 8.3], [0.2, 8.9], [0.02, 9.4]], 24, lin('#cfd6d3'));
    r.cyl('steel', null, 0, 17.6, 0, 5.1, 5.1, 0.1, 24, GALV, { base: true });
    r.cyl('flat', null, 0, 18.7, 0, 5.08, 5.08, 0.05, 24, PALE, { cap: false });
    r.cyl('flat', null, 0, -0.4, 0, 0.5, 0.5, 16.6, 12, PALE);
    for (const a of [0, Math.PI]) r.panel('decal', null, 0, 20.4, Math.cos(a) * 4.52, 6.4, 1.6, a, WHITE, plate(label || 'PINECREST', 'rgba(0,0,0,0)', '#24507a', 512, 128, { font: 1 }));
  },
  radiomast: (r) => {
    lattice(r, [0, -0.3, 0], [0, 58, 0], 1.7, 0.7, RED, 30, 0.09);
    for (let k = 0; k < 4; k++) r.cyl('gloss', null, 0.6, 30 + k * 6, 0.5, 0.9, 0.9, 0.4, 14, PALE, { axis: 'z' });
    for (const y of [29, 58.4]) r.box('neon', null, 0, y, 0, 0.6, 0.6, 0.6, [0.9, 0.05, 0.03], 1, '');
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * 6.283;
      for (const y of [26, 50]) r.beam('flat', null, [Math.cos(a) * 24, 0, Math.sin(a) * 24], [0, y, 0], 0.05, GREY);
    }
  },
  radar: (r) => {
    r.cyl('precast', null, 0, 0, 0, 3, 2.6, 7, 14, hue('precast', '#cfd0cc'));
    r.lathe('gloss', null, 0, 7, 0, [[2.6, 0], [4.1, 1.8], [4.6, 4], [4.1, 6.2], [2.5, 7.8], [0.05, 8.5]], 20, [0.68, 0.68, 0.66]);
  },
  lighthouse: (r) => {
    r.cyl('stucco', null, 0, -1, 0, 3.7, 2.4, 25, 28, hue('stucco', '#f0ede4'));
    for (const y of [5.5, 14.5]) {
      const a = 3.7 - ((y + 1) / 25) * 1.3,
        b = 3.7 - ((y + 5) / 25) * 1.3;
      r.cyl('gloss', null, 0, y, 0, a + 0.03, b + 0.03, 4, 28, RED, { cap: false });
    }
    r.cyl('flat', null, 0, 24, 0, 3.3, 3.3, 0.3, 24, GREY, { base: true });
    for (const y of [24.8, 25.3]) r.cyl('flat', null, 0, y, 0, 3.2, 3.2, 0.05, 24, BLACK, { cap: false });
    r.cyl('glass', null, 0, 24.3, 0, 1.7, 1.7, 2.8, 12, [0.1, 0.12, 0.12]);
    r.cyl('glow', null, 0, 25, 0, 0.6, 0.6, 1.3, 10, [1, 0.9, 0.65]);
    r.lathe('gloss', null, 0, 27.1, 0, [[2, 0], [1.4, 0.9], [0.3, 1.5], [0.05, 2.4]], 20, RED);
    r.box('gloss', null, 0, 1.2, 3.6, 1.1, 2.3, 0.3, lin('#24507a'));
    for (let k = 0; k < 4; k++) r.box('flat', new THREE.Matrix4().makeRotationY(k * 1.7), 0, 6 + k * 4.4, 3.35 - k * 0.2, 0.6, 1, 0.2, BLACK, 1, '');
  },
  // ---------------------------------------------------------------- vehicles that stand about
  trailer: (r, v, label) => {
    const c = col(VAN, v);
    r.box('gloss', null, 0, 2.45, 0, 2.55, 2.75, 13.4, c, 1, '');
    for (const s of [-1, 1]) {
      r.panel('signs', null, s * 1.285, 2.6, -0.6, 8, 1.0, (s * Math.PI) / 2, WHITE, plate(label || ['KELP & CO FREIGHT', 'OSPREY TOOLS', 'NORSUND LOGISTICS', 'LARCH DAIRY'][v % 4]!, VAN[v % VAN.length]!, '#1c3a5a', 768, 96, { font: 1 }));
      for (const z of [3.6, 4.8]) wheel(r, s * 0.85, 0.5, z, 0.5, 0.4);
      r.box('flat', null, s * 0.8, 0.55, -4.2, 0.12, 1.1, 0.12, GREY);
      r.box('flat', null, s * 1.1, 0.7, 0.4, 0.06, 0.5, 4, PALE, 1, '');
    }
    r.box('flat', null, 0, 1, 0, 1, 0.3, 13, BLACK, 1, '');
    r.box('flat', null, 0, 2.45, 6.72, 0.04, 2.6, 0.03, GREY, 1, '');
  },
  rig: (r, v) => {
    const c = col(['#a8281f', '#24507a', '#2f5a40', '#d9d4c4', '#3a3d40', '#c9772e'], v);
    r.box('flat', null, 0, 0.85, 0.2, 1, 0.35, 6.4, BLACK, 1, '');
    r.box('gloss', null, 0, 2.15, -1.7, 2.45, 2.4, 2, c, 1, '');
    r.box('gloss', null, 0, 3.45, -1.5, 2.35, 0.7, 1.6, c, 1, '');
    r.panel('glass', null, 0, 2.6, -2.71, 2.2, 1, Math.PI, GLASS);
    r.box('steel', null, 0, 1.4, -2.72, 1.6, 0.9, 0.06, STEEL, 1, '');
    r.box('steel', null, 0, 0.7, -2.8, 2.45, 0.4, 0.2, STEEL, 1, '');
    for (const s of [-1, 1]) {
      r.panel('glass', null, s * 1.235, 2.65, -1.9, 1.1, 0.85, (s * Math.PI) / 2, GLASS);
      r.cyl('steel', null, s * 1.05, 1.1, -0.45, 0.08, 0.08, 3, 8, STEEL);
      wheel(r, s * 0.9, 0.52, -1.9, 0.52, 0.32);
      for (const z of [1.3, 2.5]) wheel(r, s * 0.7, 0.52, z, 0.52, 0.52);
      r.box('glow', null, s * 0.95, 1, -2.76, 0.3, 0.2, 0.08, [0.8, 0.8, 0.72], 1, '');
    }
  },
  bus: (r, v) => {
    const c = col(['#d9d4c4', '#24507a', '#2f6b5a'], v);
    coach(r, 2.5, 2.75, 11.6, 0.45, c, [1.55, 2.6], 7, col(['#24507a', '#e0a614', '#e9e6df'], v));
    for (const s of [-1, 1]) for (const z of [-3.6, 3.4]) wheel(r, s * 0.95, 0.5, z, 0.5, 0.3);
    r.panel('signs', null, 0, 3.0, -5.83, 1.9, 0.24, Math.PI, WHITE, plate('12  HARBOUR', '#111417', '#ffb03a', 512, 64));
  },
  schoolbus: (r) => {
    coach(r, 2.4, 2.4, 9.4, 0.65, lin('#e8a313'), [1.7, 2.5], 8, BLACK);
    r.box('gloss', null, 0, 1.25, -5.3, 2.1, 1.1, 1.5, lin('#e8a313'), 1, '');
    for (const s of [-1, 1]) for (const z of [-4.6, 2.6]) wheel(r, s * 0.9, 0.5, z, 0.5, 0.3);
    r.panel('signs', null, 0, 2.82, -4.72, 1.9, 0.3, Math.PI, WHITE, plate('SCHOOL BUS', '#e8a313', '#111417', 512, 80));
    r.panel('signs', null, 0, 2.82, 4.72, 1.9, 0.3, 0, WHITE, plate('SCHOOL BUS', '#e8a313', '#111417', 512, 80));
  },
  camper: (r, v) => {
    const c = PALE;
    r.box('gloss', null, 0, 1.75, 0.6, 2.25, 2.2, 4.8, c, 1, '');
    r.box('gloss', null, 0, 2.55, -2.2, 2.1, 0.7, 1.4, c, 1, '');
    r.box('gloss', null, 0, 1.15, -2.6, 2, 1, 1.4, c, 1, '');
    r.quad('glass', null, [0.9, 1.5, -2.95], [-0.9, 1.5, -2.95], [0.85, 2.2, -2.3], [-0.85, 2.2, -2.3], GLASS);
    const b = col(['#1f7a78', '#c9772e', '#7a2f3f'], v);
    for (const s of [-1, 1]) {
      r.panel('gloss', null, s * 1.13, 1.1, 0.6, 4.8, 0.2, (s * Math.PI) / 2, b);
      r.panel('gloss', null, s * 1.13, 0.86, 0.6, 4.8, 0.1, (s * Math.PI) / 2, k3(b, 1.4));
      r.panel('glass', null, s * 1.135, 1.9, 1.4, 1.3, 0.6, (s * Math.PI) / 2, GLASS);
      for (const z of [-2.3, 1.7]) wheel(r, s * 0.82, 0.36, z, 0.36, 0.22);
    }
    r.box('flat', null, 1.14, 1.55, -0.4, 0.04, 1.7, 0.7, [0.5, 0.5, 0.48], 1, '');
  },
  caravan: (r, v) => {
    const c = col(['#d8dedb', '#e6d9b8', '#a9c2c4'], v);
    r.box('gloss', null, 0, 1.45, 0, 2.15, 1.9, 4.6, c, 1, '');
    r.box('gloss', null, 0, 2.45, 0, 1.9, 0.14, 4.2, c, 1, '');
    const b = col(['#1f7a78', '#a8281f', '#c9772e'], v);
    for (const s of [-1, 1]) {
      r.panel('gloss', null, s * 1.08, 1, 0, 4.6, 0.34, (s * Math.PI) / 2, b);
      r.panel('glass', null, s * 1.085, 1.75, -1.1, 1.3, 0.65, (s * Math.PI) / 2, GLASS);
      wheel(r, s * 0.8, 0.33, 0.3, 0.33, 0.2);
    }
    r.box('flat', null, 1.09, 1.35, 1.1, 0.04, 1.75, 0.7, k3(c, 0.8), 1, '');
    r.box('flat', null, 0, 0.5, -2.9, 0.1, 0.1, 1.4, BLACK, 1, '');
    r.cyl('flat', null, 0, 0, -3.4, 0.05, 0.05, 0.6, 6, GREY);
    awn(r, 1.1, 2.3, 0.6, 2.4, 1.7, b);
  },
  mobilehome: (r, v) => {
    const mat = 'siding' as const,
      c = hue(mat, ['#d9d4c2', '#9fb3b0', '#c9a78a', '#b7bdb0'][v % 4]!);
    r.box(mat, null, 0, 1.85, 0, 11, 2.5, 3.8, c, 1, '');
    r.box('boards', null, 0, 0.3, 0, 10.9, 0.9, 3.7, [0.9, 0.85, 0.8]);
    r.roof('ribbed', new THREE.Matrix4().makeRotationY(Math.PI / 2), 0, 3.1, 0, 3.8, 11, 0.55, 0.2, hue('ribbed', '#a9aeb0'));
    for (const x of [-3.8, -1.5, 3.4]) {
      r.box('flat', null, x, 2.1, 1.92, 1.3, 1, 0.08, PALE, 1, '');
      r.panel('glass', null, x, 2.1, 1.97, 1.14, 0.84, 0, GLASS);
    }
    r.box('flat', null, 1, 1.7, 1.93, 0.9, 2.05, 0.08, col(['#5a1d18', '#1d3a52', '#6b4a22'], v), 1, '');
    r.box('boards', null, 1, 0.42, 2.9, 2.6, 0.12, 2, [1.4, 1.3, 1.2], 1, '');
    for (const x of [-0.2, 2.2]) r.box('boards', null, x, 0.6, 3.8, 0.1, 1.5, 0.1, [1.4, 1.3, 1.2]);
    r.box('boards', null, 1, 1.3, 3.8, 2.5, 0.08, 0.08, [1.4, 1.3, 1.2], 1, '');
  },
  plane: (r, v) => {
    // Airliner on its wheels; `v` odd: a stripped hulk.
    const hulk = v % 2 === 1;
    const c: RGB = hulk ? [0.45, 0.45, 0.43] : [0.66, 0.67, 0.67],
      b = hulk ? lin('#8a6a4a') : lin('#24507a');
    r.cyl('gloss', null, 0, 2.7, -11.5, 1.75, 1.75, 21, 22, c, { axis: 'z' });
    const nose = [[1.75, 0], [1.6, 1.2], [1.2, 2.3], [0.6, 3], [0.03, 3.3]];
    for (let i = 0; i + 1 < nose.length; i++) r.cyl('gloss', null, 0, 2.7, -11.5 - nose[i + 1]![1]!, nose[i + 1]![0]!, nose[i]![0]!, nose[i + 1]![1]! - nose[i]![1]!, 22, c, { axis: 'z', cap: false });
    for (const [a, z0, z1, u] of [[1.75, 9.5, 12.5, 1.25], [1.25, 12.5, 15.4, 0.3]] as number[][]) r.cyl('gloss', null, 0, 2.7 + (1.75 - a!) * 0.6, z0!, a!, u!, z1! - z0!, 18, c, { axis: 'z', cap: false });
    for (const s of [-1, 1]) {
      for (let z = -9.5; z < 9; z += 0.8) r.panel('flat', null, s * 1.755, 3.05, z, 0.32, 0.42, (s * Math.PI) / 2, BLACK);
      r.panel('gloss', null, s * 1.76, 2.55, -1, 21, 0.26, (s * Math.PI) / 2, b);
      // Wings, tailplane.
      const q = (y: number, a: number[], e: number[]) => {
        const up = s > 0;
        r.quad('gloss', null, up ? [a[0]!, y, a[2]!] : [-e[0]!, y + e[3]!, e[2]!], up ? [e[0]!, y + e[3]!, e[2]!] : [-a[0]!, y, a[2]!], up ? [a[0]!, y + 0.12, a[1]!] : [-e[0]!, y + e[3]! + 0.1, e[1]!], up ? [e[0]!, y + e[3]! + 0.1, e[1]!] : [-a[0]!, y + 0.12, a[1]!], c);
        r.quad('gloss', null, up ? [e[0]!, y + e[3]! - 0.1, e[2]!] : [-a[0]!, y - 0.3, a[2]!], up ? [a[0]!, y - 0.3, a[2]!] : [-e[0]!, y + e[3]! - 0.1, e[2]!], up ? [e[0]!, y + e[3]!, e[1]!] : [-a[0]!, y - 0.2, a[1]!], up ? [a[0]!, y - 0.2, a[1]!] : [-e[0]!, y + e[3]!, e[1]!], k3(c, 0.7));
      };
      q(2.0, [1.3, -3.6, 3.4], [15, 3.6, 5.2, 0.9]);
      q(3.4, [0.6, 11.2, 14.2], [5.6, 13.6, 15, 0.4]);
      if (!hulk || s > 0) {
        r.cyl('gloss', null, s * 5.2, 1.35, -3.2, 0.95, 0.75, 3.4, 16, hulk ? c : b, { axis: 'z', base: true });
        r.cyl('flat', null, s * 5.2, 1.35, -3.22, 0.8, 0.8, 0.05, 16, BLACK, { axis: 'z', base: true });
      }
      r.cyl('flat', null, s * 2.4, 0.4, 1.6, 0.1, 0.1, 1.6, 8, GREY);
      wheel(r, s * 2.2, 0.5, 1.6, 0.5, 0.36);
    }
    r.quad('gloss', null, [0.1, 4.2, 14.2], [0.1, 4.2, 10], [0.1, 9.6, 15.4], [0.1, 9.6, 13.4], b);
    r.quad('gloss', null, [-0.1, 4.2, 10], [-0.1, 4.2, 14.2], [-0.1, 9.6, 13.4], [-0.1, 9.6, 15.4], b);
    r.cyl('flat', null, 0, 0.3, -10, 0.09, 0.09, 1.2, 8, GREY);
    wheel(r, 0.05, 0.36, -10, 0.36, 0.2);
    r.quad('glass', null, [0.9, 3.25, -13.4], [-0.9, 3.25, -13.4], [0.8, 3.75, -12.8], [-0.8, 3.75, -12.8], GLASS);
  },
  smallplane: (r, v) => {
    const c = col(['#e6e4dc', '#d9b93a', '#a8281f'], v),
      b = col(['#24507a', '#3a3d40', '#e6e4dc'], v);
    r.box('gloss', null, 0, 1.2, -1, 1.05, 1.1, 3, c, 1, '');
    r.box('gloss', null, 0, 1.15, -3, 0.9, 0.8, 1.2, c, 1, '');
    r.box('glass', null, 0, 1.75, -0.8, 1.0, 0.5, 1.7, GLASS, 1, '');
    r.beam('gloss', null, [0, 1.3, 0.4], [0, 1.6, 3.6], 0.45, c);
    r.box('gloss', null, 0, 2.05, -1.1, 10.4, 0.14, 1.4, c, 1, '');
    for (const s of [-1, 1]) {
      r.box('gloss', null, s * 4.2, 2.06, -1.1, 1.6, 0.16, 1.42, b, 1, '');
      r.beam('flat', null, [s * 0.5, 0.9, -1], [s * 2.6, 2, -1], 0.07, c);
      wheel(r, s * 0.95, 0.24, -1, 0.24, 0.14);
      r.beam('flat', null, [s * 0.4, 0.7, -1], [s * 1, 0.25, -1], 0.07, GREY);
    }
    r.box('gloss', null, 0, 1.7, 3.6, 3.2, 0.08, 0.8, c, 1, '');
    r.box('gloss', null, 0, 2.2, 3.7, 0.08, 1.2, 0.9, b, 1, '');
    r.box('flat', null, 0, 1.15, -3.72, 1.9, 0.12, 0.05, BLACK, 1, '');
    wheel(r, 0.02, 0.2, -2.9, 0.2, 0.12);
  },
  heli: (r) => {
    const c = lin('#a8281f');
    r.lathe('gloss', new THREE.Matrix4().makeRotationX(Math.PI / 2), 0, -2, -1.5, [[0.1, 0], [0.8, 0.6], [1.05, 1.6], [0.95, 3], [0.3, 4.2]], 16, c);
    r.quad('glass', null, [0.72, 1.4, -1.75], [-0.72, 1.4, -1.75], [0.6, 2.15, -1], [-0.6, 2.15, -1], GLASS);
    r.beam('gloss', null, [0, 1.7, 2], [0, 2.1, 6.6], 0.34, c);
    r.box('gloss', null, 0, 2.7, 6.7, 0.1, 1.5, 0.8, c, 1, '');
    r.box('flat', null, 0.12, 2.5, 6.8, 0.04, 1.7, 0.14, BLACK, 1, '');
    r.cyl('flat', null, 0, 2.4, 0, 0.1, 0.1, 0.7, 8, GREY);
    for (const a of [0.4, 1.97]) r.box('flat', new THREE.Matrix4().makeRotationY(a), 0, 3.05, 0, 10.4, 0.05, 0.28, BLACK, 1, '');
    for (const s of [-1, 1]) {
      r.box('flat', null, s * 0.95, 0.1, 0, 0.08, 0.08, 3.4, GREY, 1, '');
      for (const z of [-0.8, 0.9]) r.beam('flat', null, [s * 0.95, 0.1, z], [s * 0.5, 0.9, z], 0.06, GREY);
    }
  },
  boat: (r, v) => {
    const c = col(['#e6e4dc', '#24507a', '#a8281f', '#2f6b5a'], v);
    hull(r, 6.2, 2.1, 1.0, 0.25, c);
    r.box('gloss', null, 0, 1.45, -0.3, 1.3, 0.5, 1.4, PALE, 1, '');
    r.quad('glass', null, [0.6, 1.65, -1.1], [-0.6, 1.65, -1.1], [0.55, 2.1, -0.7], [-0.55, 2.1, -0.7], GLASS);
    r.box('flat', null, 0, 1.2, 3.3, 0.5, 1, 0.5, BLACK, 1, '');
  },
  yacht: (r, v) => {
    hull(r, 13, 3.8, 2, -0.6, v % 3 === 1 ? lin('#16314a') : PALE);
    r.box('gloss', null, 0, 1.8, 0.6, 2.7, 0.9, 5.4, PALE, 1, '');
    for (const s of [-1, 1]) r.panel('glass', null, s * 1.36, 1.85, 0.6, 4.6, 0.4, (s * Math.PI) / 2, GLASS);
    if (v % 2) {
      r.cyl('steel', null, 0, 1.4, -1, 0.09, 0.06, 15, 8, STEEL);
      r.beam('steel', null, [0, 3, -1], [0, 2.9, 4.6], 0.12, STEEL);
      r.box('flat', null, 0, 3.15, 1.8, 0.3, 0.3, 5, lin('#24507a'), 1, '');
      for (const z of [-6.3, 6]) r.beam('flat', null, [0, 1.4, z], [0, 16.2, -1], 0.03, GREY);
    } else {
      r.box('gloss', null, 0, 2.8, 1, 2.4, 1, 3.2, PALE, 1, '');
      r.box('glass', null, 0, 2.9, -0.62, 2.2, 0.6, 0.06, GLASS, 1, '');
      r.box('gloss', null, 0, 3.7, 1.2, 2.6, 0.12, 3.4, PALE, 1, '');
    }
  },
  trawler: (r, v) => {
    const c = col(['#24507a', '#a8281f', '#2f5a40'], v);
    hull(r, 15, 5, 3, -1.1, c);
    r.box('gloss', null, 0, 3.4, 3.4, 3.2, 2.9, 3.8, PALE, 1, '');
    r.box('glass', null, 0, 4.2, 1.46, 2.8, 0.8, 0.08, GLASS, 1, '');
    for (const s of [-1, 1]) r.panel('glass', null, s * 1.62, 4.2, 3.2, 2.6, 0.7, (s * Math.PI) / 2, GLASS);
    r.box('gloss', null, 0, 4.95, 3.4, 3.7, 0.16, 4.4, c, 1, '');
    r.cyl('flat', null, 0, 1.8, -2, 0.16, 0.1, 8, 8, YELLOW);
    r.beam('flat', null, [0, 3, -2], [0, 8.6, -6], 0.14, YELLOW);
    r.beam('flat', null, [0, 9.6, -2], [0, 8.6, -6], 0.04, BLACK);
    for (const x of [-1, 0.4]) r.box('flat', null, x, 2.2, -0.2, 1.1, 0.7, 1.1, ORANGE, 1, '');
  },
  boxcar: (r, v) => {
    wagonFrame(r, 14.6, BLACK);
    r.box('ribbed', null, 0, 2.8, 0, 2.9, 3.1, 14.4, hue('ribbed', ['#7a3a28', '#5a6a4a', '#3a5a72', '#8a6a3a'][v % 4]!), 1, '');
    r.box('flat', null, 0, 4.4, 0, 2.7, 0.14, 14.4, GALV, 1, '');
    for (const s of [-1, 1]) {
      r.box('gloss', null, s * 1.48, 2.7, 0, 0.08, 2.8, 2.8, lin(['#6a3020', '#4a5a3c', '#2f4c62', '#76592f'][v % 4]!), 1, '');
      r.panel('decal', null, s * 1.47, 3.2, s * 4.4, 3.4, 0.64, (s * Math.PI) / 2, WHITE, plate(['P & N VALLEY', 'RED MESA RY', 'CALDER LINE'][v % 3]!, 'rgba(0,0,0,0)', '#eceae2', 512, 96, { font: 1 }));
    }
  },
  hopper: (r, v) => {
    wagonFrame(r, 13, BLACK);
    const c = hue('ribbed', ['#77797a', '#4a4d50', '#7a4a30'][v % 3]!);
    for (const s of [-1, 1]) r.box('ribbed', null, s * 1.4, 2.8, 0, 0.12, 2.6, 12.6, c, 1, '');
    for (const s of [-1, 1]) r.box('ribbed', null, 0, 2.8, s * 6.3, 2.8, 2.6, 0.12, c, 1, '');
    r.box('ribbed', null, 0, 1.6, 0, 2.6, 0.5, 11, c, 1, '');
    rock(r, 'rock', v % 3, 1.25, 0.55, 6, 3.7, v % 3 === 1 ? [0.12, 0.14, 0.2] : [1.1, 1, 0.9], 3);
  },
  tankcar: (r, v) => {
    wagonFrame(r, 13.6, BLACK);
    r.cyl('gloss', null, 0, 2.6, -6, 1.4, 1.4, 12, 20, col(['#2a2c2f', '#c9ccc9', '#a8281f'], v), { axis: 'z', base: true });
    r.cyl('gloss', null, 0, 3.9, -0.4, 0.5, 0.5, 0.5, 12, GREY);
    for (const s of [-1, 1]) r.box('flat', null, s * 0.75, 4.0, 0, 0.5, 0.05, 11, GALV, 1, '');
    ladder(r, 0, 0, 0, 0.1, GREY);
  },
  flatcar: (r, v) => {
    wagonFrame(r, 16, GREY);
    r.box('boards', null, 0, 1.24, 0, 2.9, 0.1, 15.8, [1.2, 1, 0.85], 1, '');
    if (v % 2) for (const s of [-1, 1]) {
      const c = hue('ribbed', PAINT[(v + s + 8) % PAINT.length]!);
      r.box('ribbed', null, 0, 2.6, s * 3.6, 2.4, 2.6, 6, c, 0.6, '');
    } else for (let row = 0; row < 3; row++) for (let k = 0; k < 5 - row; k++) r.cyl('logs', null, (k - (4 - row) / 2) * 0.54, 1.56 + row * 0.46, -7.2, 0.27, 0.25, 14.4, 8, [2, 1.8, 1.5], { axis: 'z', base: true });
  },
  loco: (r, v) => {
    const c = col(['#1d3b5c', '#8a2a22', '#2f5a40'], v),
      y = YELLOW;
    wagonFrame(r, 17, BLACK);
    r.box('flat', null, 0, 1.35, 0, 3, 0.3, 16.8, y, 1, '');
    r.box('gloss', null, 0, 2.7, 2, 1.9, 2.5, 11, c, 1, '');
    r.box('gloss', null, 0, 3, -4.6, 2.9, 3, 2.4, c, 1, '');
    r.box('gloss', null, 0, 2.3, -6.8, 1.9, 1.7, 2.2, c, 1, '');
    r.box('gloss', null, 0, 4.55, -4.6, 3, 0.16, 2.6, c, 1, '');
    r.panel('glass', null, 0, 3.85, -5.82, 2.5, 0.75, Math.PI, GLASS);
    for (const s of [-1, 1]) {
      r.panel('glass', null, s * 1.46, 3.8, -4.6, 1.6, 0.8, (s * Math.PI) / 2, GLASS);
      r.panel('gloss', null, s * 0.96, 2.1, 2, 11, 0.4, (s * Math.PI) / 2, y);
      r.box('glow', null, s * 0.4, 3.0, -7.95, 0.3, 0.3, 0.1, [0.9, 0.88, 0.75], 1, '');
      r.box('flat', null, s * 1.45, 2.35, 2, 0.05, 0.05, 11, PALE, 1, '');
      for (let z = -3; z <= 7.6; z += 1.8) r.box('flat', null, s * 1.45, 1.9, z, 0.05, 0.95, 0.05, PALE);
    }
    for (const z of [0, 2.4, 5]) r.cyl('flat', null, 0, 3.95, z, 0.6, 0.6, 0.2, 12, GREY);
    r.box('flat', null, 0, 0.6, -8.6, 2.6, 0.9, 0.3, y, 1, '');
  },
  wreck: (r, v) => {
    // Burnt or crushed car hulk.
    const c = hue('rust', ['#6a3a22', '#7a5a48', '#4a3a34', '#5a6a6a'][v % 4]!, 0.8);
    r.box('rust', null, 0, 0.55, 0, 1.75, 0.5, 4.2, c, 1, '');
    r.box('rust', null, 0, 0.98, 0.3, 1.45, 0.45, 1.9, k3(c, 0.7), 1, '');
    for (const s of [-1, 1]) for (const z of [-1.35, 1.3]) r.cyl('flat', null, s > 0 ? 0.66 : -0.86, 0.3, z, 0.28, 0.28, 0.2, 10, BLACK, { axis: 'x', base: true });
    r.box('flat', null, 0, 0.98, -0.68, 1.3, 0.36, 0.05, BLACK, 1, '');
  },
  wreckpile: (r, v) => {
    for (let k = 0; k < 4; k++) {
      const c = hue('rust', ['#6a3a22', '#8a4a3a', '#3f5a6a', '#7a6a4a', '#5a5a5a'][(v + k * 2) % 5]!, 0.9);
      const m = new THREE.Matrix4().makeRotationY((((v * 7 + k * 13) % 9) - 4) * 0.035).setPosition(((k * 5 + v) % 3) * 0.08 - 0.08, k * 0.82, 0);
      r.box('rust', m, 0, 0.45, 0, 1.85, 0.42, 4.3, c, 1, '');
      r.box('rust', m, 0, 0.72, 0.2, 1.5, 0.2, 2.1, k3(c, 0.7), 1, '');
      r.box('flat', m, 0, 0.16, 0, 1.3, 0.2, 3.4, BLACK, 1, '');
    }
  },
  // ---------------------------------------------------------------- town and leisure
  fountain: (r) => {
    r.cyl('stone', null, 0, 0, 0, 3.6, 3.6, 0.8, 24, [1.5, 1.45, 1.4], { cap: false });
    r.cyl('stone', null, 0, 0.8, 0, 3.7, 3.7, 0.12, 24, [1.7, 1.65, 1.6]);
    r.cyl('glass', null, 0, 0.55, 0, 3.3, 3.3, 0.39, 24, [0.04, 0.09, 0.1]);
    r.lathe('stone', null, 0, 0.6, 0, [[0.6, 0], [0.4, 0.5], [0.35, 1.5], [1.6, 2.0], [1.7, 2.15], [0.3, 2.2], [0.22, 3.1], [0.7, 3.4], [0.05, 3.5]], 18, [1.6, 1.55, 1.5]);
  },
  statue: (r) => {
    r.box('stone', null, 0, 0.35, 0, 3, 0.9, 3, [1.4, 1.35, 1.3]);
    r.box('stone', null, 0, 1.5, 0, 1.5, 1.7, 1.5, [1.6, 1.55, 1.5]);
    const c = lin('#3f6a58');
    r.lathe('steel', null, 0, 2.35, 0, [[0.4, 0], [0.32, 0.9], [0.42, 1.5], [0.4, 1.9], [0.12, 2.05]], 10, c);
    r.lathe('steel', null, 0, 4.4, 0, [[0.05, 0], [0.18, 0.12], [0.18, 0.28], [0.03, 0.4]], 10, c);
    r.beam('steel', null, [0.36, 4.1, 0], [1.1, 4.7, 0.3], 0.16, c);
  },
  gazebo: (r) => {
    r.cyl('boards', null, 0, 0, 0, 2.9, 2.9, 0.3, 8, [1.6, 1.5, 1.4], { flat: true });
    for (let k = 0; k < 8; k++) {
      const a = ((k + 0.5) / 8) * 6.283;
      r.box('flat', null, Math.sin(a) * 2.6, 1.6, Math.cos(a) * 2.6, 0.14, 2.7, 0.14, PALE);
      const b = ((k + 1.5) / 8) * 6.283;
      if (k !== 7) for (const y of [0.7, 1.2]) r.beam('flat', null, [Math.sin(a) * 2.6, y, Math.cos(a) * 2.6], [Math.sin(b) * 2.6, y, Math.cos(b) * 2.6], 0.07, PALE);
    }
    r.cyl('shingle', null, 0, 2.9, 0, 3.3, 0.3, 1.5, 8, hue('shingle', '#3f5a4a'), { flat: true, base: true });
    r.cyl('flat', null, 0, 4.4, 0, 0.3, 0.05, 0.6, 8, PALE);
  },
  marquee: (r, v) => {
    const c = col(['#e6e4dc', '#c33a22', '#24507a'], v);
    for (const x of [-3.9, 0, 3.9]) for (const z of [-5.9, 5.9]) r.box('steel', null, x, 1.3, z, 0.08, 2.6, 0.08, PALE);
    r.roof('flat', null, 0, 2.6, 0, 8, 12, 1.5, 0.1, c, { edge: c, thick: 0.35 });
  },
  tentpeak: (r, v) => {
    const c = col(['#e6e4dc', '#c33a22', '#24507a', '#e0a614', '#2f5a40'], v);
    for (const x of [-1.45, 1.45]) for (const z of [-1.45, 1.45]) r.box('steel', null, x, 1.1, z, 0.05, 2.2, 0.05, PALE);
    r.cyl('flat', new THREE.Matrix4().makeRotationY(Math.PI / 4), 0, 2.2, 0, 2.15, 0.02, 1, 4, c, { flat: true, base: true });
    for (const s of [-1, 1]) {
      r.box('flat', null, 0, 2.1, s * 1.5, 3, 0.26, 0.02, c, 1, '');
      r.box('flat', null, s * 1.5, 2.1, 0, 0.02, 0.26, 3, c, 1, '');
    }
  },
  bleachers: (r) => {
    for (let k = 0; k < 5; k++) {
      r.box('steel', null, 0, 0.45 + k * 0.42, 1.4 - k * 0.72, 10, 0.05, 0.32, [0.6, 0.62, 0.64], 1, '');
      r.box('steel', null, 0, 0.15 + k * 0.42, 1.0 - k * 0.72, 10, 0.04, 0.4, GALV, 1, '');
    }
    for (let x = -4.8; x <= 5; x += 1.6) {
      r.beam('flat', null, [x, 0, 1.4], [x, 2.05, -1.5], 0.06, GREY);
      r.box('flat', null, x, 1, -1.5, 0.06, 2, 0.06, GREY);
    }
  },
  scoreboard: (r, _v, label) => {
    for (const x of [-3.4, 3.4]) r.box('flat', null, x, 3, 0, 0.3, 6.4, 0.3, GREY);
    r.box('flat', null, 0, 5, 0, 8, 3.4, 0.4, BLACK, 1, '');
    r.panel('signs', null, 0, 5, 0.22, 7.8, 3.2, 0, WHITE, plate(label || 'HOME 21|AWAY 14', '#10151a', '#ffcf5a', 512, 220, { font: 1 }));
  },
  screen: (r) => {
    for (const x of [-10, -5, 0, 5, 10]) {
      r.beam('flat', null, [x, 0, -3.4], [x, 9.4, -0.4], 0.26, GREY);
      r.box('flat', null, x, 5, -0.4, 0.26, 10.4, 0.26, GREY);
    }
    r.box('flat', null, 0, 5.9, 0, 24, 9.4, 0.3, GREY, 1, '');
    r.panel('flat', null, 0, 5.9, 0.16, 23.4, 8.9, 0, [0.68, 0.68, 0.66]);
  },
  treadmark: (r) => r.box('flat', null, 0, 0.01, 0, 0.3, 0.02, 3, BLACK),
  gravestones: (r, v) => {
    const c: RGB = [1.3, 1.3, 1.25];
    r.box('stone', null, 0, 0.35, 0, 0.62, 1, 0.16, c);
    if (v % 3 === 0) r.cyl('stone', null, 0, 0.85, -0.08, 0.31, 0.31, 0.16, 14, c, { axis: 'z', base: true });
    if (v % 3 === 1) {
      r.box('stone', null, 0, 1.2, 0, 0.16, 0.9, 0.14, c, 1, '');
      r.box('stone', null, 0, 1.3, 0, 0.6, 0.15, 0.14, c, 1, '');
    }
  },
  skilift: (r) => {
    r.cyl('flat', null, 0, -0.5, 0, 0.36, 0.26, 9.5, 12, GALV);
    r.box('flat', null, 0, 8.9, 0, 5.4, 0.3, 0.4, GALV, 1, '');
    for (const s of [-1, 1]) r.box('flat', null, s * 2.5, 9.15, 0, 0.2, 0.3, 1.8, YELLOW, 1, '');
  },
  chair: (r) => {
    r.box('flat', null, 0, 1.55, 0, 0.06, 2.4, 0.06, GREY, 1, '');
    r.box('flat', null, 0, 0.2, 0.2, 1.9, 0.08, 0.5, RED, 1, '');
    r.box('flat', null, 0, 0.55, -0.05, 1.9, 0.5, 0.06, RED, 1, '');
  },
  crossing: (r) => {
    // Level crossing: lights and a raised arm.
    r.cyl('flat', null, 0, -0.3, 0, 0.09, 0.09, 4.1, 9, GALV);
    r.box('flat', null, 0, 0.5, 0, 0.5, 1.2, 0.5, GALV);
    for (const a of [0.78, -0.78]) r.box('gloss', new THREE.Matrix4().makeRotationZ(a).setPosition(0, 3.5, 0.08), 0, 0, 0, 1.4, 0.2, 0.03, PALE, 1, '');
    for (const s of [-1, 1]) {
      r.cyl('flat', null, s * 0.42, 2.6, 0.04, 0.24, 0.24, 0.05, 14, BLACK, { axis: 'z' });
      r.cyl('neon', null, s * 0.42, 2.6, 0.08, 0.12, 0.12, 0.04, 12, k3(RED, 0.7), { axis: 'z' });
    }
    for (let k = 0; k < 8; k++) r.beam('flat', null, [0.35 + k * 0.1, 1 + k * 0.72, -0.1], [0.45 + k * 0.1, 1.72 + k * 0.72, -0.1], 0.1, k % 2 ? RED : PALE, 0.04);
  },
  tracklight: (r) => {
    for (const s of [-1, 1]) r.box('flat', null, s * 0.5, 1.2, 0, 0.08, 2.4, 0.08, BLACK);
    r.box('flat', null, 0, 2.4, 0, 1.4, 1.5, 0.2, BLACK, 1, '');
    [YELLOW, YELLOW, YELLOW, lin('#1f9a4a'), RED].forEach((c, k) => {
      for (const s of [-1, 1]) r.cyl('neon', null, s * 0.34, 2.95 - k * 0.27, 0.11, 0.1, 0.1, 0.03, 10, k3(c, k === 3 ? 1 : 0.35), { axis: 'z' });
    });
  },
  rwlight: (r, v) => {
    r.cyl('flat', null, 0, 0, 0, 0.05, 0.05, 0.24, 7, YELLOW);
    r.cyl('neon', null, 0, 0.24, 0, 0.08, 0.05, 0.14, 8, v % 2 ? [0.3, 0.5, 1] : [1, 0.85, 0.6]);
  },
  windsock: (r) => {
    pole(r, 7, 0.07, PALE);
    for (let k = 0; k < 5; k++) r.cyl('flat', null, 0, 6.7 - k * 0.05, 0.1 + k * 0.6, 0.42 - k * 0.05, 0.37 - k * 0.05, 0.6, 12, k % 2 ? PALE : ORANGE, { axis: 'z', cap: false });
  },
  crashrig: (r) => {
    // Camera and light gantry of the crash hall.
    for (const x of [-7, 7]) for (const z of [-3, 3]) r.box('flat', null, x, 3.2, z, 0.24, 6.6, 0.24, YELLOW);
    for (const z of [-3, 3]) lattice(r, [-7, 6.6, z], [7, 6.6, z], 0.5, 0.5, YELLOW, 14, 0.05);
    for (let x = -5; x <= 5; x += 2.5) {
      r.box('flat', null, x, 6.2, 0, 1.6, 0.16, 5.6, GREY, 1, '');
      r.box('glow', null, x, 6.1, 0, 1.3, 0.05, 5.2, [0.95, 0.95, 0.9], 1, 't');
    }
  },
  flagpole: (r, v, _l, tint) => {
    pole(r, 9, 0.07, PALE);
    const c = lin(tint ?? ['#a8281f', '#24507a', '#2f5a40', '#e0a614'][v % 4]!);
    for (let k = 0; k < 6; k++) {
      const z = (q: number) => Math.sin(q * 1.1) * 0.12;
      const x0 = 0.06 + k * 0.38,
        x1 = x0 + 0.38;
      for (const s of [1, -1]) s > 0 ? r.quad('flat', null, [x0, 7.4, z(k)], [x1, 7.4, z(k + 1)], [x0, 8.8, z(k)], [x1, 8.8, z(k + 1)], c) : r.quad('flat', null, [x1, 7.4, z(k + 1) - 0.01], [x0, 7.4, z(k) - 0.01], [x1, 8.8, z(k + 1) - 0.01], [x0, 8.8, z(k) - 0.01], c);
    }
  },
  mast: (r) => {
    // Floodlights.
    r.cyl('flat', null, 0, -0.5, 0, 0.32, 0.16, 20, 10, GALV);
    r.box('flat', null, 0, 19, 0, 4, 2, 0.2, GREY, 1, '');
    for (let x = -1.5; x <= 1.6; x += 1) for (const y of [18.5, 19.5]) r.box('glow', null, x, y, 0.16, 0.7, 0.6, 0.12, [0.95, 0.95, 0.9], 1, '');
  },
  archway: (r, _v, label) => {
    // Gate over a drive.
    for (const s of [-1, 1]) r.box('logs', null, s * 5, 2.6, 0, 0.5, 6, 0.5, [2, 1.8, 1.5]);
    r.box('logs', null, 0, 5.6, 0, 11.4, 0.5, 0.5, [2, 1.8, 1.5], 1, '');
    r.box('boards', null, 0, 4.7, 0, 7, 1, 0.12, [1.1, 0.95, 0.8], 1, '');
    for (const s of [1, -1]) r.panel('signs', null, 0, 4.7, s * 0.07, 6.6, 0.82, s > 0 ? 0 : Math.PI, WHITE, plate(label || 'RANCH', '#4a3221', '#f0e4c8', 768, 96, { font: 2 }));
  },
  // ---------------------------------------------------------------- light things that fly
  cone: (r) => {
    r.box('rubber', null, 0, 0.022, 0, 0.4, 0.045, 0.4, BLACK);
    const at = (y: number) => 0.155 - (y / 0.7) * 0.125;
    for (const [a, b, w] of [[0.04, 0.28, 0], [0.28, 0.4, 1], [0.4, 0.5, 0], [0.5, 0.58, 1], [0.58, 0.72, 0]] as number[][]) r.cyl('gloss', null, 0, a!, 0, at(a!), at(b!), b! - a!, 14, w ? [0.7, 0.7, 0.68] : [0.85, 0.14, 0.015], { cap: b! > 0.7 });
  },
  drum: (r) => {
    for (const [a, b, w] of [[0.05, 0.28, 0], [0.28, 0.45, 1], [0.45, 0.62, 0], [0.62, 0.78, 1], [0.78, 0.95, 0]] as number[][]) r.cyl('gloss', null, 0, a!, 0, 0.3 - a! * 0.05, 0.3 - b! * 0.05, b! - a!, 14, w ? [0.7, 0.7, 0.68] : [0.85, 0.14, 0.015], { cap: b! > 0.9 });
    r.cyl('rubber', null, 0, 0, 0, 0.38, 0.38, 0.06, 14, BLACK);
  },
  post: (r) => {
    r.box('flat', null, 0, 0.45, 0, 0.1, 1.0, 0.05, [0.68, 0.68, 0.66]);
    r.box('flat', null, 0, 0.78, 0, 0.104, 0.18, 0.054, BLACK, 1, '');
    r.box('gloss', null, 0, 0.78, 0, 0.05, 0.11, 0.06, [0.9, 0.35, 0.05], 1, '');
  },
  chevron: (r, _v, label) => onPost(r, roadSign(`arrow:${label}`), 0.75, 0.75, 1.35),
  board: (r, _v, label) => onPost(r, roadSign(`board:${label}`), 1.15, 1.15, 1.0, 2),
  sign: (r, _v, label) => onPost(r, roadSign(label || 'stop'), 0.72, 0.72, 2.1),
  bin: (r, v) => {
    r.cyl('steel', null, 0, 0, 0, 0.26, 0.3, 0.8, 12, col(['#4a5450', '#5a4a3a', '#3a3d40'], v), { cap: false });
    r.cyl('flat', null, 0, 0.78, 0, 0.31, 0.12, 0.14, 12, BLACK);
  },
  wheelie: (r, v) => {
    const c = col(['#2f5a40', '#24405c', '#3a3d40', '#8a5a22'], v);
    r.box('gloss', null, 0, 0.55, 0, 0.55, 0.95, 0.6, c);
    r.box('gloss', null, 0, 1.06, 0.03, 0.6, 0.08, 0.7, k3(c, 0.8), 1, '');
    for (const s of [-1, 1]) wheel(r, s * 0.2, 0.12, -0.3, 0.12, 0.06);
  },
  mailbox: (r, v) => {
    r.box('boards', null, 0, 0.5, 0, 0.1, 1.1, 0.1, [1.4, 1.2, 1]);
    r.box('gloss', null, 0, 1.12, 0.05, 0.2, 0.2, 0.46, col(['#3a3d40', '#a8281f', '#24507a', '#d9d4c4'], v), 1, '');
    r.box('gloss', null, 0.12, 1.2, 0, 0.02, 0.18, 0.05, RED, 1, '');
  },
  meter: (r) => {
    r.cyl('steel', null, 0, 0, 0, 0.03, 0.03, 1.1, 7, GALV);
    r.lathe('gloss', null, 0, 1.1, 0, [[0.06, 0], [0.1, 0.1], [0.1, 0.24], [0.04, 0.34]], 8, GREY);
  },
  bench: (r) => bench(r),
  picnic: (r) => {
    r.box('boards', null, 0, 0.75, 0, 1.8, 0.06, 0.8, [1.6, 1.3, 1], 1, '');
    for (const s of [-1, 1]) {
      r.box('boards', null, 0, 0.45, s * 0.75, 1.8, 0.05, 0.28, [1.6, 1.3, 1], 1, '');
      r.beam('boards', null, [s * 0.65, 0, 0.7], [s * 0.65, 0.74, -0.24], 0.09, [1.3, 1.1, 0.85]);
      r.beam('boards', null, [s * 0.65, 0, -0.7], [s * 0.65, 0.74, 0.24], 0.09, [1.3, 1.1, 0.85]);
    }
  },
  cafe: (r, v) => {
    r.cyl('flat', null, 0, 0.7, 0, 0.38, 0.38, 0.03, 16, PALE, { base: true });
    r.cyl('flat', null, 0, 0, 0, 0.04, 0.03, 0.7, 7, BLACK);
    const c = col(['#8a5a34', '#24507a', '#a8281f', '#2f5a40'], v);
    for (const a of [0.4, 2.4, 4.4]) {
      const m = new THREE.Matrix4().makeRotationY(a);
      r.box('flat', m, 0, 0.44, 0.7, 0.4, 0.03, 0.4, c, 1, '');
      r.box('flat', m, 0, 0.68, 0.89, 0.4, 0.4, 0.03, c, 1, '');
      for (const x of [-0.17, 0.17]) for (const z of [0.54, 0.87]) r.box('flat', m, x, 0.22, z, 0.03, 0.44, 0.03, BLACK);
    }
  },
  parasol: (r, v) => {
    r.cyl('concrete', null, 0, 0, 0, 0.28, 0.26, 0.1, 12, WHITE);
    r.cyl('flat', null, 0, 0, 0, 0.03, 0.03, 2.5, 7, PALE);
    const a = col(['#c9772e', '#24507a', '#a8281f', '#e6dcc0', '#2f6b5a'], v);
    const q = new THREE.Matrix4();
    for (let k = 0; k < 8; k++) {
      const t0 = (k / 8) * 6.283,
        t1 = ((k + 1) / 8) * 6.283;
      const c = k % 2 ? a : [0.62, 0.6, 0.55] as RGB;
      r.tri('flat', q, [Math.sin(t0) * 1.4, 2.05, Math.cos(t0) * 1.4], [Math.sin(t1) * 1.4, 2.05, Math.cos(t1) * 1.4], [0, 2.6, 0], c);
      r.tri('flat', q, [Math.sin(t1) * 1.4, 2.04, Math.cos(t1) * 1.4], [Math.sin(t0) * 1.4, 2.04, Math.cos(t0) * 1.4], [0, 2.55, 0], k3(c, 0.6));
    }
  },
  crate: (r) => crateBox(r, 0, 0, 0, 0.85, [1.7, 1.35, 1]),
  pallet: (r) => {
    for (const y of [0.03, 0.13]) for (let k = 0; k < 5; k++) r.box('boards', null, 0, y, -0.5 + k * 0.25, 1.2, 0.025, 0.14, [1.8, 1.5, 1.1], 1, '');
    for (const x of [-0.5, 0, 0.5]) r.box('boards', null, x, 0.08, 0, 0.1, 0.08, 1.1, [1.5, 1.2, 0.9], 1, '');
  },
  palletload: (r, v) => {
    MODELS.pallet!(r, 0, '');
    r.box('flat', null, 0, 0.72, 0, 1.1, 1.1, 1.0, col(['#a88a5c', '#c9c4b4', '#7a8a92'], v), 1, '');
  },
  hay: (r) => {
    r.box('boards', null, 0, 0.24, 0, 1.1, 0.48, 0.55, hue('boards', '#cda850'));
    for (const x of [-0.3, 0.3]) r.box('flat', null, x, 0.24, 0, 0.02, 0.49, 0.56, lin('#5a4a2a'), 1, '');
  },
  tyres: (r) => {
    for (let k = 0; k < 3; k++) r.lathe('rubber', null, 0, k * 0.24, 0, [[0.2, 0], [0.32, 0.03], [0.34, 0.12], [0.32, 0.21], [0.2, 0.24]], 14, [0.03, 0.03, 0.032]);
  },
  barricade: (r) => {
    for (const y of [0.55, 0.9]) for (let k = 0; k < 6; k++) r.box('gloss', null, -0.75 + k * 0.3, y, 0, 0.3, 0.2, 0.04, k % 2 ? ORANGE : PALE, 1, '');
    for (const x of [-0.75, 0.75]) for (const s of [-1, 1]) r.beam('flat', null, [x, 0, s * 0.3], [x, 1.1, 0], 0.05, GREY);
    r.box('neon', null, 0.75, 1.18, 0, 0.12, 0.14, 0.08, [1, 0.5, 0.05], 1, '');
  },
  newsbox: (r, v) => {
    r.box('gloss', null, 0, 0.6, 0, 0.5, 0.9, 0.42, col(['#24507a', '#a8281f', '#e0a614'], v));
    r.panel('glass', null, 0, 0.8, 0.215, 0.38, 0.36, 0, GLASS);
    for (const x of [-0.18, 0.18]) r.box('flat', null, x, 0.08, 0, 0.05, 0.2, 0.3, BLACK);
  },
  aframe: (r, v) => {
    const t = ['PIE|TODAY', 'COFFEE', 'SALE', 'FRESH|FISH', 'SOUP'][v % 5]!;
    for (const s of [1, -1]) {
      const m = new THREE.Matrix4().makeRotationX(s * -0.18).setPosition(0, 0, s * 0.16);
      r.panel('signs', m, 0, 0.5, s * 0.02, 0.6, 0.9, s > 0 ? 0 : Math.PI, WHITE, plate(t, '#23282b', '#f1ead8', 192, 288, { font: 4 }));
    }
  },
  trolley: (r) => {
    r.box('mesh', null, 0, 0.72, 0, 0.55, 0.45, 0.85, [0.8, 0.82, 0.85], 1, 't');
    r.box('gloss', null, 0, 1.0, 0.45, 0.55, 0.05, 0.05, RED, 1, '');
    for (const x of [-0.22, 0.22]) for (const z of [-0.35, 0.35]) {
      r.box('steel', null, x, 0.28, z, 0.03, 0.5, 0.03, STEEL);
      r.cyl('rubber', null, x, 0, z, 0.05, 0.05, 0.08, 8, BLACK);
    }
  },
  stall: (r, v) => {
    r.box('boards', null, 0, 0.45, 0, 2.4, 0.9, 1, [1.6, 1.3, 1]);
    const goods = [['#c9382a', '#e0a614', '#5a8a34'], ['#e6dcc0', '#b9c4bd', '#8aa09a'], ['#7a2f3f', '#c9772e', '#3f6a3a']][v % 3]!;
    for (let k = 0; k < 6; k++) for (let q = 0; q < 2; q++) {
      r.box('boards', null, -1 + k * 0.4, 0.96, -0.24 + q * 0.48, 0.38, 0.12, 0.44, [1.8, 1.5, 1.2], 1, '');
      r.box('hedge', null, -1 + k * 0.4, 1.02, -0.24 + q * 0.48, 0.32, 0.1, 0.38, k3(lin(goods[(k + q) % 3]!), 7).map((c) => Math.min(2, c)) as RGB, 1, '');
    }
    for (const x of [-1.2, 1.2]) for (const z of [-0.5, 0.5]) r.box('flat', null, x, 1.25, z, 0.05, 2.5, 0.05, PALE);
    const a = col(['#a8281f', '#24507a', '#2f5a40', '#c9772e'], v);
    for (let k = 0; k < 6; k++) for (const s of [1, -1]) {
      const c = k % 2 ? a : PALE,
        x0 = -1.32 + k * 0.44,
        x1 = x0 + 0.44;
      s > 0 ? r.quad('flat', null, [x0, 2.3, 0.95], [x1, 2.3, 0.95], [x0, 2.85, -0.6], [x1, 2.85, -0.6], c) : r.quad('flat', null, [x1, 2.28, 0.95], [x0, 2.28, 0.95], [x1, 2.83, -0.6], [x0, 2.83, -0.6], k3(c, 0.6));
    }
  },
  deckchair: (r, v) => {
    const c = col(['#24507a', '#c9772e', '#a8281f', '#2f6b5a'], v);
    r.quad('flat', null, [-0.3, 0.34, 0.75], [0.3, 0.34, 0.75], [-0.3, 0.3, -0.2], [0.3, 0.3, -0.2], c);
    r.quad('flat', null, [-0.3, 0.3, -0.2], [0.3, 0.3, -0.2], [-0.3, 0.8, -0.75], [0.3, 0.8, -0.75], c);
    for (const x of [-0.32, 0.32]) {
      r.box('flat', null, x, 0.3, 0.25, 0.04, 0.05, 1.2, PALE, 1, '');
      for (const z of [-0.3, 0.7]) r.box('flat', null, x, 0.15, z, 0.04, 0.3, 0.04, PALE);
    }
  },
  surfboards: (r) => {
    ['#e0a614', '#24507a', '#c33a22'].forEach((c, k) => r.lathe('gloss', new THREE.Matrix4().makeRotationZ((k - 1) * 0.1).setPosition((k - 1) * 0.6, 0, 0).scale(new THREE.Vector3(1, 1, 0.16)), 0, 0, 0, [[0.05, 0], [0.24, 0.5], [0.28, 1.2], [0.2, 1.8], [0.02, 2.2]], 12, lin(c)));
  },
  phone: (r) => {
    r.box('flat', null, 0, 1.1, 0, 0.9, 2.2, 0.9, GREY, 1, '');
    for (const [x, z, a] of [[0, 0.46, 0], [0.46, 0, Math.PI / 2], [-0.46, 0, -Math.PI / 2]] as number[][]) r.panel('glass', null, x!, 1.05, z!, 0.7, 1.7, a!, [0.1, 0.13, 0.14]);
    r.box('gloss', null, 0, 2.25, 0, 1, 0.26, 1, RED, 1, '');
  },
  snowman: (r) => {
    for (const [y, s] of [[0.36, 0.42], [0.92, 0.3], [1.34, 0.2]] as number[][]) r.geo('flat', null, new THREE.IcosahedronGeometry(s, 2).translate(0, y!, 0), [0.85, 0.88, 0.92]);
    r.cyl('flat', null, 0, 1.34, 0.18, 0.04, 0.005, 0.24, 6, ORANGE, { axis: 'z' });
    r.cyl('flat', null, 0, 1.5, 0, 0.26, 0.26, 0.03, 12, BLACK);
    r.cyl('flat', null, 0, 1.5, 0, 0.16, 0.16, 0.26, 12, BLACK);
    r.cyl('flat', null, 0, 1.12, 0, 0.22, 0.2, 0.09, 12, RED);
  },
  sled: (r) => {
    for (const x of [-0.25, 0.25]) r.box('flat', null, x, 0.06, 0, 0.04, 0.05, 1.3, RED, 1, '');
    for (let k = 0; k < 4; k++) r.box('flat', null, -0.24 + k * 0.16, 0.26, 0, 0.13, 0.03, 1.1, WOOD, 1, '');
  },
  skis: (r) => {
    for (const s of [-1, 1]) r.box('flat', null, s * 0.9, 0.55, 0, 0.08, 1.1, 0.4, WOOD);
    r.box('flat', null, 0, 1, 0, 1.9, 0.07, 0.07, WOOD, 1, '');
    ['#a8281f', '#24507a', '#e0a614', '#2f5a40', '#e6e4dc', '#c9772e'].forEach((c, k) => r.box('gloss', new THREE.Matrix4().makeRotationX(-0.16), -0.75 + k * 0.3, 0.9, 0.22, 0.08, 1.8, 0.02, lin(c), 1, ''));
  },
  barrels: (r, v) => {
    const c = col(['#24507a', '#a8281f', '#c9772e'], v);
    for (const [x, z] of [[-0.3, 0], [0.3, 0.05], [0, 0.55]] as number[][]) {
      r.cyl('gloss', null, x!, 0, z!, 0.28, 0.28, 0.88, 12, c);
      for (const y of [0.29, 0.58]) r.cyl('gloss', null, x!, y, z!, 0.29, 0.29, 0.03, 12, c, { cap: false });
    }
  },
  flag: (r, v) => {
    r.cyl('flat', null, 0, 0, 0, 0.02, 0.02, 2.6, 6, PALE);
    const c = col(['#ff6a13', '#a8281f', '#24507a', '#e0a614'], v);
    for (const s of [1, -1]) s > 0 ? r.quad('flat', null, [0.02, 0.7, 0], [0.6, 0.8, 0], [0.02, 2.5, 0], [0.5, 2.4, 0], c) : r.quad('flat', null, [0.6, 0.8, -0.005], [0.02, 0.7, -0.005], [0.5, 2.4, -0.005], [0.02, 2.5, -0.005], c);
  },
  gnome: (r) => {
    r.cyl('gloss', null, 0, 0, 0, 0.12, 0.08, 0.24, 9, lin('#24507a'));
    r.geo('gloss', null, new THREE.IcosahedronGeometry(0.075, 1).translate(0, 0.3, 0), lin('#d9a88a'));
    r.cyl('gloss', null, 0, 0.33, 0, 0.09, 0.005, 0.2, 9, RED);
  },
  goal: (r) => {
    for (const x of [-1.8, 1.8]) {
      r.box('gloss', null, x, 1, 0, 0.09, 2, 0.09, PALE);
      r.beam('flat', null, [x, 0.05, -1.2], [x, 2, 0], 0.05, PALE);
    }
    r.box('gloss', null, 0, 2, 0, 3.7, 0.09, 0.09, PALE, 1, '');
    r.quad('mesh', null, [-1.8, 0, -1.2], [1.8, 0, -1.2], [-1.8, 2, 0], [1.8, 2, 0], [0.9, 0.9, 0.9], [0, 0, 3.6, 2.3]);
  },
  swing: (r) => {
    for (const x of [-1.5, 1.5]) for (const s of [-1, 1]) r.beam('gloss', null, [x, 0, s * 0.8], [x, 2.3, 0], 0.08, lin('#a8281f'));
    r.box('gloss', null, 0, 2.3, 0, 3.1, 0.09, 0.09, lin('#a8281f'), 1, '');
    for (const x of [-0.65, 0.65]) {
      r.box('rubber', null, x, 0.5, 0, 0.44, 0.04, 0.2, BLACK, 1, '');
      for (const q of [-0.2, 0.2]) r.box('flat', null, x + q, 1.4, 0, 0.02, 1.8, 0.02, GREY);
    }
  },
  slide: (r) => {
    r.beam('gloss', null, [0, 0.25, 1.3], [0, 1.7, -0.5], 0.5, YELLOW, 0.06);
    ladder(r, 0, -0.8, 0, 1.8, lin('#24507a'));
    r.box('gloss', null, 0, 1.7, -0.65, 0.6, 0.06, 0.5, lin('#24507a'), 1, '');
  },
  grill: (r) => {
    r.lathe('gloss', null, 0, 0.55, 0, [[0.05, 0], [0.26, 0.12], [0.3, 0.28], [0.26, 0.44], [0.05, 0.55]], 12, BLACK);
    for (let k = 0; k < 3; k++) r.beam('flat', null, [Math.cos(k * 2.09) * 0.3, 0, Math.sin(k * 2.09) * 0.3], [Math.cos(k * 2.09) * 0.12, 0.62, Math.sin(k * 2.09) * 0.12], 0.04, GREY);
  },
  tent: (r, v) => {
    const c = col(['#c9772e', '#2f6b5a', '#24507a', '#a8281f', '#e0a614'], v);
    r.lathe('flat', null, 0, 0, 0, [[1.3, 0], [1.25, 0.4], [0.95, 0.9], [0.4, 1.25], [0.02, 1.32]], 12, c);
    r.box('flat', null, 0, 0.45, 1.06, 0.8, 0.8, 0.3, k3(c, 0.45), 1, '');
  },
  campfire: (r) => {
    for (let k = 0; k < 9; k++) r.geo('stone', null, new THREE.IcosahedronGeometry(0.13, 0).translate(Math.cos(k * 0.698) * 0.5, 0.07, Math.sin(k * 0.698) * 0.5), [1.3, 1.3, 1.25]);
    for (let k = 0; k < 4; k++) r.beam('logs', null, [Math.cos(k * 1.57) * 0.35, 0.04, Math.sin(k * 1.57) * 0.35], [0, 0.34, 0], 0.1, [1.2, 1, 0.9]);
    r.cyl('neon', null, 0, 0.05, 0, 0.16, 0.01, 0.34, 6, [0.9, 0.28, 0.03]);
  },
  canoe: (r, v) => hull(r, 4.6, 0.85, 0.42, 0.02, col(['#a8281f', '#2f5a40', '#e0a614'], v)),
  canoerack: (r) => {
    for (const x of [-1.4, 1.4]) for (const z of [-0.5, 0.5]) r.box('boards', null, x, 0.9, z, 0.1, 1.9, 0.1, [1.5, 1.3, 1]);
    ['#a8281f', '#2f5a40', '#e0a614'].forEach((c, k) => hull(r, 4.6, 0.8, 0.4, 0.35 + k * 0.6, lin(c), Math.PI / 2));
  },
  lifebuoy: (r) => {
    r.box('boards', null, 0, 0.7, 0, 0.12, 1.5, 0.1, [1.6, 1.4, 1.2]);
    r.geo('gloss', null, new THREE.TorusGeometry(0.28, 0.07, 8, 16).translate(0, 1.25, 0.09), ORANGE);
  },
  lobster: (r) => {
    for (let k = 0; k < 3; k++) {
      r.box('mesh', null, (k % 2) * 0.1, 0.2 + k * 0.36, 0, 0.9, 0.34, 0.5, [0.35, 0.5, 0.4], 1, '');
      r.box('boards', null, (k % 2) * 0.1, 0.04 + k * 0.36, 0, 0.92, 0.04, 0.52, [1.4, 1.2, 1], 1, '');
    }
  },
  nets: (r) => {
    r.geo('flat', null, new THREE.IcosahedronGeometry(0.8, 2).scale(1.3, 0.55, 1).translate(0, 0.25, 0), lin('#2f5a5a'));
    for (let k = 0; k < 5; k++) r.geo('gloss', null, new THREE.IcosahedronGeometry(0.14, 1).translate(Math.cos(k * 1.3) * 0.7, 0.55, Math.sin(k * 1.3) * 0.6), ORANGE);
  },
  jersey: (r, v) => {
    const c = v % 2 ? PALE : ORANGE;
    r.box('gloss', null, 0, 0.18, 0, 1.9, 0.36, 0.5, c);
    r.box('gloss', null, 0, 0.6, 0, 1.9, 0.52, 0.22, c);
  },
  // Fence panels, 2.4 m; they give way.
  chain: (r) => {
    r.panel('mesh', null, 0, 1.02, 0, 2.4, 1.96, 0, [0.62, 0.64, 0.66], [0, 0, 2.4, 1.96]);
    r.cyl('steel', null, -1.2, -0.3, 0, 0.035, 0.035, 2.4, 7, GALV);
    r.cyl('steel', null, -1.2, 2.02, 0, 0.025, 0.025, 2.4, 6, GALV, { axis: 'x', cap: false });
  },
  chainhigh: (r) => {
    r.panel('mesh', null, 0, 1.35, 0, 2.4, 2.6, 0, [0.62, 0.64, 0.66], [0, 0, 2.4, 2.6]);
    r.cyl('steel', null, -1.2, -0.3, 0, 0.04, 0.04, 3, 7, GALV);
    r.beam('steel', null, [-1.2, 2.7, 0], [-1.2, 3.05, 0.3], 0.05, GALV);
    for (const k of [0, 0.5, 1]) r.beam('flat', null, [-1.2, 2.72 + k * 0.33, k * 0.3], [1.2, 2.72 + k * 0.33, k * 0.3], 0.018, GREY);
  },
  picket: (r, v) => {
    const c = v % 5 === 4 ? lin('#8a7a64') : PALE;
    for (let k = 0; k < 12; k++) r.box('flat', null, -1.1 + k * 0.2, 0.48, 0, 0.09, 0.96, 0.025, c);
    for (const y of [0.3, 0.72]) r.box('flat', null, 0, y, -0.03, 2.4, 0.08, 0.04, c, 1, '');
    r.box('flat', null, -1.2, 0.5, -0.03, 0.1, 1.15, 0.1, c);
  },
  railfence: (r) => {
    r.box('boards', null, -1.2, 0.5, 0, 0.14, 1.5, 0.14, [1.5, 1.3, 1.1]);
    for (const y of [0.45, 0.85, 1.15]) r.box('boards', null, 0, y, (y * 7) % 0.05, 2.5, 0.1, 0.06, [1.5, 1.3, 1.1], 1, '');
  },
  slatfence: (r, v) => {
    const c = hue('boards', ['#7a5a3c', '#8a8378', '#5a4a3c'][v % 3]!);
    r.box('boards', null, 0, 0.85, 0, 2.4, 1.8, 0.04, c);
    r.box('boards', null, -1.2, 0.9, -0.03, 0.1, 1.95, 0.1, c);
  },
  wirefence: (r) => {
    r.box('boards', null, -1.2, 0.5, 0, 0.1, 1.4, 0.1, [1.4, 1.2, 1]);
    for (const y of [0.4, 0.75, 1.05]) r.box('flat', null, 0, y, 0, 2.4, 0.012, 0.012, GREY, 1, '');
  },
  rope: (r) => {
    r.cyl('flat', null, -1.2, -0.1, 0, 0.05, 0.05, 1, 8, PALE);
    r.beam('flat', null, [-1.2, 0.75, 0], [0, 0.6, 0], 0.03, lin('#c9b48a'));
    r.beam('flat', null, [0, 0.6, 0], [1.2, 0.75, 0], 0.03, lin('#c9b48a'));
  },
  plastic: (r, v) => {
    const c = v % 2 ? PALE : RED;
    r.box('gloss', null, 0, 0.2, 0, 2.0, 0.4, 0.6, c);
    r.box('gloss', null, 0, 0.62, 0, 2.0, 0.5, 0.36, c);
  },
  crowd: (r) => {
    // Steel crowd barrier.
    for (const y of [0.15, 1.05]) r.box('steel', null, 0, y, 0, 2.2, 0.04, 0.04, STEEL, 1, '');
    for (let k = 0; k < 14; k++) r.box('steel', null, -1.08 + k * 0.166, 0.6, 0, 0.02, 0.9, 0.02, STEEL);
    for (const x of [-0.8, 0.8]) r.box('steel', null, x, 0.03, 0, 0.05, 0.05, 0.6, STEEL, 1, '');
  },
  adboard: (r, v) => {
    r.box('flat', null, 0, 0.5, -0.03, 3, 0.96, 0.05, GREY);
    r.panel('signs', null, 0, 0.5, 0.01, 2.96, 0.37, 0, WHITE, banner(v));
    r.panel('gloss', null, 0, 0.84, 0.005, 2.96, 0.3, 0, lin(ADS[v % ADS.length]![1]));
    r.panel('gloss', null, 0, 0.17, 0.005, 2.96, 0.3, 0, lin(ADS[v % ADS.length]![1]));
  },
  tirewall: (r, v) => {
    // 2.4 m along z: two rows of stacks behind a painted belt.
    for (const x of [-0.31, 0.31]) for (let k = 0; k < 4; k++) {
      const c: RGB = [0.022 + ((k * 7 + v) % 5) * 0.005, 0.022 + ((k * 7 + v) % 5) * 0.005, 0.026];
      for (let q = 0; q < 3; q++) r.lathe('rubber', null, x, q * 0.36, -0.93 + k * 0.62, [[0.24, 0], [0.3, 0.05], [0.31, 0.18], [0.3, 0.31], [0.24, 0.36]], 10, c);
    }
    for (const s of [-1, 1]) r.box('gloss', null, s * 0.64, 0.56, 0, 0.04, 0.82, 2.46, v % 2 ? [0.6, 0.58, 0.55] : [0.5, 0.035, 0.025], 1, '');
  },
  pump: (r, _v, _l, tint) => {
    r.box('concrete', null, 0, 0.06, 0, 1.5, 0.18, 4.4, [1.8, 1.8, 1.8]);
    for (const z of [-1.2, 1.2]) {
      r.box('gloss', null, 0, 1.0, z, 0.65, 1.8, 1, PALE);
      r.box('gloss', null, 0, 1.75, z, 0.68, 0.4, 1.04, lin(tint ?? '#c33a22'), 1, '');
      for (const s of [-1, 1]) {
        r.box('flat', null, s * 0.33, 1.32, z, 0.03, 0.34, 0.6, BLACK, 1, '');
        r.box('rubber', null, s * 0.38, 0.95, z + 0.36, 0.08, 0.5, 0.12, BLACK, 1, '');
      }
    }
    for (const z of [-2.4, 2.4]) r.cyl('flat', null, 0, 0, z, 0.08, 0.08, 1, 8, YELLOW);
  },
  acunit: (r) => {
    r.box('flat', null, 0, 0.45, 0, 1, 0.9, 1, [0.5, 0.5, 0.48]);
    r.cyl('flat', null, 0, 0.9, 0, 0.4, 0.4, 0.05, 12, BLACK);
  },
  pool: (r) => {
    r.box('concrete', null, 0, 0.0, 0, 9.4, 0.3, 5.4, [2, 2, 1.95]);
    r.box('gloss', null, 0, 0.02, 0, 8.4, 0.3, 4.4, [0.05, 0.42, 0.5]);
    for (const z of [-0.3, 0.3]) r.box('steel', null, 4.3, 0.6, z, 0.05, 1, 0.05, STEEL);
  },
  jetty: (r) => {
    r.box('boards', null, 0, 0, 0, 2.2, 0.16, 4, [1.7, 1.55, 1.35], 1, '');
    for (const x of [-1, 1]) r.cyl('logs', null, x, -4, 1.6, 0.13, 0.13, 4.7, 8, [1.7, 1.5, 1.3]);
  },
  girder: (r) => {
    // Bridge truss panel, 8 m along x.
    const c = lin('#7a3a28');
    r.box('flat', null, 0, 0.2, 0, 8, 0.4, 0.3, c, 1, '');
    r.box('flat', null, 0, 5.4, 0, 8, 0.36, 0.3, c, 1, '');
    r.beam('flat', null, [-4, 0.3, 0], [0, 5.3, 0], 0.24, c);
    r.beam('flat', null, [0, 5.3, 0], [4, 0.3, 0], 0.24, c);
    r.box('flat', null, -4, 2.8, 0, 0.22, 5.2, 0.24, c, 1, '');
  },
  trestle: (r) => {
    // Timber bent, 1 m tall unit: scaled by the map.
    for (const x of [-1.6, -0.6, 0.6, 1.6]) r.beam('logs', null, [x * 1.5, 0, 0], [x, 10, 0], 0.4, [1.5, 1.3, 1.1]);
    for (const y of [0.4, 3.4, 6.6, 9.8]) r.box('logs', null, 0, y, 0, 4.9 - y * 0.14, 0.34, 0.4, [1.5, 1.3, 1.1], 1, '');
    r.beam('logs', null, [-2.3, 0.4, 0.2], [1.9, 6.6, 0.2], 0.2, [1.5, 1.3, 1.1]);
    r.beam('logs', null, [2.3, 0.4, 0.2], [-1.9, 6.6, 0.2], 0.2, [1.5, 1.3, 1.1]);
  },
};
/** Boat hull, bow at −z. */
function hull(r: Recorder, l: number, w: number, h: number, y: number, c: RGB, turn = 0): void {
  const m = turn ? new THREE.Matrix4().makeRotationY(turn) : null;
  const n = 7;
  const sec = (k: number) => {
    const t = k / n,
      b = Math.min(1, Math.sin(Math.min(1, t * 1.5) * 1.5708)) * (t > 0.8 ? 1 - (t - 0.8) * 0.7 : 1);
    return { z: -l / 2 + l * t, w: (w / 2) * b, k: (w / 2) * b * 0.45, y1: y + h * (1 + 0.28 * (1 - t) ** 2), y0: y + h * 0.18 * (1 - t) ** 3 };
  };
  for (let k = 0; k < n; k++) {
    const a = sec(k),
      b = sec(k + 1);
    for (const s of [-1, 1]) {
      const q = (p0: number[], p1: number[], p2: number[], p3: number[], col2: RGB) => (s > 0 ? r.quad('gloss', m, p0, p1, p2, p3, col2) : r.quad('gloss', m, p1, p0, p3, p2, col2));
      q([s * b.k, b.y0, b.z], [s * a.k, a.y0, a.z], [s * b.w, b.y1, b.z], [s * a.w, a.y1, a.z], c);
      q([0, b.y0 - 0.02, b.z], [0, a.y0 - 0.02, a.z], [s * b.k, b.y0, b.z], [s * a.k, a.y0, a.z], k3(c, 0.5));
      q([s * b.w * 0.86, b.y1 - h * 0.18, b.z], [s * a.w * 0.86, a.y1 - h * 0.18, a.z], [0, b.y1 - h * 0.18, b.z], [0, a.y1 - h * 0.18, a.z], lin('#a88a64'));
      q([s * a.w * 0.88, a.y1 - h * 0.18, a.z], [s * b.w * 0.88, b.y1 - h * 0.18, b.z], [s * a.w * 0.94, a.y1, a.z], [s * b.w * 0.94, b.y1, b.z], PALE);
      q([s * b.w, b.y1, b.z], [s * a.w, a.y1, a.z], [s * b.w * 0.92, b.y1 + 0.02, b.z], [s * a.w * 0.92, a.y1 + 0.02, a.z], PALE);
    }
  }
  const e = sec(n);
  r.quad('gloss', m, [-e.k, e.y0, e.z], [e.k, e.y0, e.z], [-e.w, e.y1, e.z], [e.w, e.y1, e.z], c);
}
function awn(r: Recorder, x: number, y: number, z: number, w: number, out: number, c: RGB): void {
  r.quad('flat', null, [x + out, y - 0.35, z + w / 2], [x + out, y - 0.35, z - w / 2], [x, y, z + w / 2], [x, y, z - w / 2], c);
  r.quad('flat', null, [x + out, y - 0.37, z - w / 2], [x + out, y - 0.37, z + w / 2], [x, y - 0.02, z - w / 2], [x, y - 0.02, z + w / 2], k3(c, 0.6));
  for (const s of [-1, 1]) r.box('flat', null, x + out - 0.05, (y - 0.35) / 2, z + s * (w / 2 - 0.05), 0.04, y - 0.35, 0.04, PALE);
}
MODELS.container = container(6.06);
MODELS.container40 = container(12.2);
void dark;
