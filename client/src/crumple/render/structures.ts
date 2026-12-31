/**
 * Everything built: houses, shops, workshops, grandstand and pits, crash walls, ramps, containers,
 * guard rails, tire walls, barriers, gantries, lamps. Geometry is merged by material, so a whole
 * town is a few draw calls. Sizes are in metres and texture scale follows them.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxProp, BuiltMap, Knock } from '../world/mapgen';
import { mulberry } from '../world/noise';
import { tex } from './ground';

type Mat = 'concrete' | 'brick' | 'plaster' | 'shingle' | 'clad' | 'steel' | 'flat' | 'glass' | 'signs' | 'rubber' | 'glow';
type RGB = [number, number, number];
const lin = (hex: string): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Collects geometry per material; positions are transformed as they come in. */
class Batch {
  private parts = new Map<Mat, THREE.BufferGeometry[]>();
  add(mat: Mat, g: THREE.BufferGeometry, m: THREE.Matrix4 | null, col: RGB): void {
    const ng = g.index ? g.toNonIndexed() : g;
    if (m) ng.applyMatrix4(m);
    const n = ng.attributes.position!.count;
    if (!ng.attributes.color) {
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      ng.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    let l = this.parts.get(mat);
    if (!l) this.parts.set(mat, (l = []));
    l.push(ng);
  }
  /** Box by centre and size in a local frame, UVs in metres / `scale`. Skips the bottom. */
  box(mat: Mat, m: THREE.Matrix4 | null, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: RGB, scale = 2, bottom = false): void {
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    const u = g.attributes.uv!,
      p = g.attributes.position!,
      n = g.attributes.normal!;
    for (let i = 0; i < u.count; i++) {
      const ax = Math.abs(n.getX(i)),
        ay = Math.abs(n.getY(i));
      const a = ax > 0.5 ? p.getZ(i) : p.getX(i),
        b = ay > 0.5 ? p.getZ(i) : p.getY(i) + sy / 2;
      u.setXY(i, a / scale, b / scale);
    }
    let out: THREE.BufferGeometry = g;
    if (!bottom) out = dropFaces(g, (i) => n.getY(i) < -0.5);
    out.translate(cx, cy, cz);
    this.add(mat, out, m, col);
  }
  /** Flat panel facing +z of the frame `m`, showing cell `r` of the sign sheet. */
  panel(mat: Mat, m: THREE.Matrix4 | null, cx: number, cy: number, cz: number, w: number, h: number, yaw: number, col: RGB, r?: readonly number[]): void {
    const g = new THREE.PlaneGeometry(w, h);
    if (r) {
      const u = g.attributes.uv!;
      for (let i = 0; i < u.count; i++) u.setXY(i, r[0]! + u.getX(i) * (r[2]! - r[0]!), r[1]! + u.getY(i) * (r[3]! - r[1]!));
    }
    g.rotateY(yaw);
    g.translate(cx, cy, cz);
    this.add(mat, g, m, col);
  }
  build(group: THREE.Group, mats: Record<Mat, THREE.Material>): void {
    for (const [k, l] of this.parts) {
      for (const g of l) for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(a)) g.deleteAttribute(a);
      const m = new THREE.Mesh(mergeGeometries(l)!, mats[k]);
      for (const g of l) g.dispose();
      m.castShadow = k !== 'signs' && k !== 'glow';
      m.receiveShadow = true;
      group.add(m);
    }
  }
}
function dropFaces(g: THREE.BufferGeometry, skip: (vertex: number) => boolean): THREE.BufferGeometry {
  const keep: number[] = [];
  for (let i = 0; i < g.attributes.position!.count; i += 3) if (!skip(i)) keep.push(i, i + 1, i + 2);
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const s = a.itemSize;
    out.setAttribute(name, new THREE.BufferAttribute(Float32Array.from({ length: keep.length * s }, (_, k) => (a.array as Float32Array)[keep[Math.floor(k / s)]! * s + (k % s)]!), s));
  }
  return out;
}

// ------------------------------------------------------------------ sign sheet
const SHOPS = ['LARCH & CO HARDWARE', 'LAKESIDE DINER', 'SUMMIT OUTFITTERS', 'VALLEY PRESS', 'THE BREAD OVEN', 'PINECREST RADIO', 'MOSS PHARMACY', 'NORTH FORK BOOKS', 'EMBER COFFEE', 'QUARRY TOOLS', 'WREN TAILORS', 'CABIN CINEMA'];
const ADS: [string, string, string][] = [['AURELIA GT', '#9d1420', '#fff'], ['IBEX KESTREL', '#e9e6df', '#16181b'], ['HALCYON', '#16181b', '#f2c21b'], ['BASTION TRUCKS', '#1d3b2c', '#f0ece0'], ['MULEHAUS VANS', '#e9b91c', '#16181b'], ['CORSA ATLAS', '#1c4a86', '#fff'], ['COVET MOTORS', '#f2efe8', '#1c4a86'], ['HALVORSEN PROVING', '#ff6a13', '#16181b']];
const GANTRY = ['HALVORSEN CIRCUIT', 'HALVORSEN SPEEDBOWL', 'RED MESA RALLYCROSS'];
/** 2048 × 2048: shops (24 rows of 85 px, left half), adverts and gantries (right half), boards. */
const CELL = 2048;
const shopUV = (i: number) => uvRect(0, (i % 12) * 100, 1024, 96);
const adUV = (i: number) => uvRect(1024, (i % 8) * 132, 1024, 128);
const gantryUV = (i: number) => uvRect(1024, 1060 + i * 132, 1024, 128);
const boardUV = (label: string) => uvRect(Math.max(0, ['150', '100', '50', '>', '<'].indexOf(label)) * 200, 1300, 192, 192);
const checkUV = uvRect(0, 1540, 512, 128);
const uvRectT = (r: readonly number[]) => r;
function uvRect(x: number, y: number, w: number, h: number): readonly number[] {
  return [(x + 1) / CELL, 1 - (y + h - 1) / CELL, (x + w - 1) / CELL, 1 - (y + 1) / CELL];
}
let sheet: THREE.CanvasTexture | null = null;
function signSheet(): THREE.CanvasTexture {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = c.height = CELL;
  const g = c.getContext('2d')!;
  g.textBaseline = 'middle';
  const text = (t: string, x: number, y: number, w: number, h: number, bg: string, fg: string, font: string, fill = 0.62) => {
    g.fillStyle = bg;
    g.fillRect(x, y, w, h);
    g.fillStyle = fg;
    let px = h * fill;
    g.font = `${px}px ${font}`;
    const m = g.measureText(t).width;
    if (m > w * 0.9) {
      px *= (w * 0.9) / m;
      g.font = `${px}px ${font}`;
    }
    g.textAlign = 'center';
    g.fillText(t, x + w / 2, y + h / 2 + px * 0.05);
  };
  const cond = '"Barlow Condensed", "Arial Narrow", sans-serif',
    wide = '"Russo One", "Arial Black", sans-serif';
  const back = ['#24423a', '#7c2f24', '#2c3e55', '#e8e2d2', '#5a3a24', '#1e2226'];
  SHOPS.forEach((s, i) => text(s, 0, i * 100, 1024, 96, back[i % 6]!, i % 6 === 3 ? '#26221c' : '#f1ead8', `${i % 2 ? '700' : '800'} ${64}px ${cond}`.replace(/\d+px /, ''), 0.66));
  ADS.forEach(([t, bg, fg], i) => text(t, 1024, i * 132, 1024, 128, bg, fg, wide, 0.6));
  GANTRY.forEach((t, i) => text(t, 1024, 1060 + i * 132, 1024, 128, '#17191c', '#f4f3ee', wide, 0.55));
  ['150', '100', '50'].forEach((t, i) => {
    text(t, i * 200, 1300, 192, 192, '#f4f2ea', '#17191c', wide, 0.5);
    g.strokeStyle = '#17191c';
    g.lineWidth = 8;
    g.strokeRect(i * 200 + 8, 1308, 176, 176);
  });
  [1, -1].forEach((s, i) => {
    const x = (3 + i) * 200;
    g.fillStyle = '#17191c';
    g.fillRect(x, 1300, 192, 192);
    g.fillStyle = '#f2c21b';
    g.beginPath();
    const X = (u: number) => x + 96 + s * u;
    g.moveTo(X(-62), 1318);
    g.lineTo(X(8), 1318);
    g.lineTo(X(68), 1396);
    g.lineTo(X(8), 1474);
    g.lineTo(X(-62), 1474);
    g.lineTo(X(-2), 1396);
    g.fill();
  });
  for (let i = 0; i < 16; i++)
    for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? '#f4f3ee' : '#17191c';
      g.fillRect(i * 32, 1540 + j * 32, 32, 32);
    }
  sheet = new THREE.CanvasTexture(c);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = 8;
  return sheet;
}

// ------------------------------------------------------------------ materials
let mats: Record<Mat, THREE.MeshStandardMaterial> | null = null;
function materials(): Record<Mat, THREE.MeshStandardMaterial> {
  if (mats) return mats;
  const photo = (name: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ map: tex(name), normalMap: tex(`${name}_n`, false), roughnessMap: tex(`${name}_r`, false), vertexColors: true, ...o });
  return (mats = {
    concrete: photo('concrete', { roughness: 1 }),
    brick: photo('brick', { roughness: 1 }),
    plaster: photo('plaster', { roughness: 1 }),
    shingle: photo('shingle', { roughness: 1 }),
    clad: photo('corrugated', { roughness: 1, metalness: 0.15 }),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.8, side: THREE.DoubleSide }),
    flat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, envMapIntensity: 1.2 }),
    signs: new THREE.MeshStandardMaterial({ map: signSheet(), vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }),
    rubber: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    glow: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffd9a0', emissiveIntensity: 0.5, roughness: 0.5 }),
  });
}

const WHITE: RGB = [1, 1, 1];
const frameOf = (p: { cx: number; cy: number; cz: number; yaw: number; pitch?: number; roll?: number }) => new THREE.Matrix4().compose(new THREE.Vector3(p.cx, p.cy, p.cz), new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch ?? 0, p.yaw, p.roll ?? 0, 'YXZ')), new THREE.Vector3(1, 1, 1));

// ------------------------------------------------------------------ buildings
/** Walls run along local z (width sz) with fronts at ±x (depth sx); origin at the box centre. */
function building(B: Batch, p: BoxProp, seed: number): void {
  const m = frameOf(p);
  const rnd = mulberry(seed);
  const { sx, sy, sz } = p;
  const base = lin(p.color ?? '#ccc');
  const y0 = -sy / 2;
  const style = p.style ?? 'block';
  const GLASS: RGB = [0.045, 0.06, 0.072];
  const trim: RGB = [0.72, 0.7, 0.66];
  /** Window on a wall: `side` 0/1 = ±x walls (u along z), 2/3 = ±z walls (u along x). */
  const window = (side: number, u: number, y: number, w: number, h: number, sill = true, frame = trim) => {
    const s = side % 2 ? -1 : 1;
    const long = side < 2;
    const at = (d: number, uu: number): [number, number] => (long ? [s * (sx / 2 + d), uu] : [uu, s * (sz / 2 + d)]);
    const [fx, fz] = at(0.0, u);
    B.box('flat', m, fx, y, fz, long ? 0.1 : w + 0.16, h + 0.16, long ? w + 0.16 : 0.1, frame);
    const [gx, gz] = at(0.056, u);
    B.panel('glass', m, gx, y, gz, w, h, long ? (s * Math.PI) / 2 : s > 0 ? 0 : Math.PI, GLASS);
    const [bx, bz] = at(0.06, u);
    if (w > 0.8) B.box('flat', m, bx, y, bz, long ? 0.03 : 0.05, h, long ? 0.05 : 0.03, frame);
    if (sill) {
      const [qx, qz] = at(0.1, u);
      B.box('concrete', m, qx, y - h / 2 - 0.12, qz, long ? 0.24 : w + 0.3, 0.09, long ? w + 0.3 : 0.24, WHITE);
    }
  };
  const door = (side: number, u: number, w = 1.0, h = 2.1, col: RGB = [0.13, 0.09, 0.06]) => {
    const s = side % 2 ? -1 : 1,
      long = side < 2;
    const [x, z] = long ? [s * (sx / 2 + 0.03), u] : [u, s * (sz / 2 + 0.03)];
    B.box('flat', m, x, y0 + 0.5 + h / 2, z, long ? 0.1 : w + 0.2, h + 0.1, long ? w + 0.2 : 0.1, trim);
    B.box('flat', m, x + (long ? s * 0.03 : 0), y0 + 0.5 + h / 2 - 0.04, z + (long ? 0 : s * 0.03), long ? 0.1 : w, h, long ? w : 0.1, col);
  };
  // Buildings are sunk half a metre into the ground so slopes never show daylight.
  const g0 = y0 + 0.5;

  if (style === 'canopy') {
    B.box('flat', m, 0, 0, 0, sx, sy, sz, base, 2, true);
    B.box('flat', m, 0, 0, 0, sx + 0.04, sy * 0.4, sz + 0.04, lin('#c33a22'), 2, true);
    return;
  }
  if (style === 'pump') {
    B.box('flat', m, 0, 0, 0, sx, sy, sz, [0.8, 0.8, 0.78]);
    B.box('flat', m, 0, 0.35, 0, sx + 0.02, sy * 0.34, sz + 0.02, base);
    B.box('concrete', m, 0, -sy / 2 + 0.06, 0, sx + 1.4, 0.14, sz + 0.9, WHITE);
    return;
  }
  if (style === 'stand') {
    // Raked seating facing +x… the road; open steel frame and a cantilevered roof.
    const rows = 8;
    for (let k = 0; k < rows; k++) {
      const x = sx / 2 - 1.2 - (k * (sx - 2.4)) / rows,
        y = y0 + 1.1 + k * 0.52;
      B.box('concrete', m, x - 0.6, y - 0.26, 0, (sx - 2.4) / rows + 0.05, 0.52, sz, WHITE, 3);
      const seats = Math.floor(sz / 0.56);
      const cols = [lin('#c8421c'), lin('#d9d7cf'), lin('#2a3f58')];
      for (let q = 0; q < seats; q += 4) {
        if (q % 28 > 22) continue; // stairs
        B.box('flat', m, x - 0.72, y + 0.2, -sz / 2 + (q + 2) * 0.56, 0.4, 0.4, 2.1, cols[(Math.floor(q / 28) + (k > 4 ? 1 : 0)) % 3]!);
      }
    }
    B.box('concrete', m, sx / 2 - 0.4, y0 + 0.55, 0, 0.3, 1.3, sz, WHITE, 3);
    for (let z = -sz / 2 + 0.4; z <= sz / 2; z += (sz - 0.8) / 6) {
      B.box('steel', m, -sx / 2 + 0.4, 0.2, z, 0.3, sy + 0.4, 0.3, [0.35, 0.37, 0.4]);
      const g = new THREE.BoxGeometry(sx + 0.6, 0.24, 0.16).toNonIndexed();
      g.rotateZ(0.09);
      g.translate(0.2, sy / 2 + 0.05, z);
      B.add('steel', g, m, [0.35, 0.37, 0.4]);
    }
    const roof = new THREE.BoxGeometry(sx + 1.2, 0.1, sz + 0.6).toNonIndexed();
    roof.rotateZ(0.09);
    roof.translate(0.3, sy / 2 + 0.24, 0);
    B.add('clad', roof, m, [1.1, 1.12, 1.15]);
    B.box('clad', m, -sx / 2, 0, 0, 0.12, sy, sz, [0.7, 0.75, 0.8], 1.4);
    return;
  }
  if (style === 'pit') {
    // Garages facing +x, a glazed control floor above.
    B.box('concrete', m, 0, y0 + 2, 0, sx, 4, sz, [1.5, 1.5, 1.48], 3);
    B.box('clad', m, -0.8, y0 + 5.5, 0, sx - 1.6, 3, sz, [...base] as RGB, 1.4);
    B.box('flat', m, 0.3, sy / 2 + 0.12, 0, sx + 1.6, 0.26, sz + 0.8, [0.6, 0.62, 0.64], 2, true);
    const bays = Math.floor(sz / 5.3);
    for (let k = 0; k < bays; k++) {
      const z = -sz / 2 + (k + 0.5) * (sz / bays);
      B.box('flat', m, sx / 2 - 0.02, y0 + 1.6, z, 0.12, 3.2, 4.2, [0.42, 0.44, 0.46]);
      for (let q = 0; q < 5; q++) B.box('flat', m, sx / 2 + 0.05, y0 + 0.45 + q * 0.62, z, 0.03, 0.5, 4.0, k % 3 === 1 ? [0.05, 0.055, 0.06] : [0.62, 0.64, 0.66]);
      B.panel('signs', m, sx / 2 + 0.03, y0 + 3.6, z, 4.2, 0.52, Math.PI / 2, WHITE, adUV(k));
      B.panel('glass', m, sx / 2 - 1.58, y0 + 5.6, z, sz / bays - 0.3, 1.8, Math.PI / 2, GLASS);
    }
    B.box('steel', m, sx / 2 - 0.15, y0 + 4.9, 0, 0.05, 0.05, sz, [0.6, 0.62, 0.65]);
    B.box('steel', m, sx / 2 - 0.15, y0 + 4.5, 0, 0.04, 0.04, sz, [0.6, 0.62, 0.65]);
    return;
  }
  if (style === 'hall') {
    B.box('concrete', m, 0, y0 + 0.6, 0, sx + 0.1, 1.2, sz + 0.1, WHITE, 3);
    B.box('clad', m, 0, 0.6, 0, sx, sy - 1.2, sz, base, 1.6);
    B.box('flat', m, 0, sy / 2 + 0.05, 0, sx + 0.3, 0.3, sz + 0.3, [0.2, 0.21, 0.22]);
    const lw = Math.min(4.6, sx * 0.22);
    for (const s of [2, 3]) {
      const f = s === 2 ? 1 : -1;
      const n = Math.max(1, Math.floor(sx / 11));
      for (let k = 0; k < n; k++) {
        const x = -sx / 2 + (k + 0.5) * (sx / n);
        const h = Math.min(4.4, sy * 0.66);
        B.box('flat', m, x, y0 + h / 2 + 0.05, f * (sz / 2 + 0.02), lw + 0.3, h + 0.2, 0.14, [0.75, 0.62, 0.12]);
        for (let q = 0; q * 0.55 < h - 0.2; q++) B.box('flat', m, x, y0 + 0.32 + q * 0.55, f * (sz / 2 + 0.09), lw, 0.48, 0.08, [0.5, 0.52, 0.54]);
        if (sy > 5) window(s, x + lw / 2 + 1.9, y0 + sy - 1.6, 2.4, 0.9, false);
      }
    }
    for (let k = 0; k < sx / 9; k++) B.box('steel', m, -sx / 2 + 4 + k * 9, sy / 2 + 0.55, 0, 1.4, 0.8, 1.4, [0.6, 0.62, 0.64]);
    return;
  }
  if (style === 'tower') {
    B.box('concrete', m, 0, -1.6, 0, sx * 0.62, sy - 3.2, sz * 0.62, [1.7, 1.7, 1.66], 3);
    B.box('flat', m, 0, sy / 2 - 3.3, 0, sx, 0.4, sz, [0.62, 0.63, 0.63], 2, true);
    B.box('glass', m, 0, sy / 2 - 1.9, 0, sx * 0.9, 2.4, sz * 0.9, GLASS);
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [0, -1], [1, 0], [-1, 0]]) B.box('flat', m, x! * sx * 0.45, sy / 2 - 1.9, z! * sz * 0.45, 0.16, 2.4, 0.16, [0.7, 0.7, 0.7]);
    B.box('flat', m, 0, sy / 2 - 0.5, 0, sx + 0.8, 0.4, sz + 0.8, [0.7, 0.71, 0.7], 2, true);
    B.box('steel', m, 1.5, sy / 2 + 1.6, 1.5, 0.08, 4, 0.08, [0.6, 0.6, 0.62]);
    for (let k = 0; k < 3; k++) window(0, 0, 0, 0, 0, false);
    B.panel('signs', m, sx * 0.31 + 0.02, 1.5, 0, 5.2, 0.65, Math.PI / 2, WHITE, adUV(7));
    return;
  }

  const wall: Mat = rnd() > 0.55 ? 'brick' : 'plaster';
  const tint: RGB = wall === 'brick' ? [0.75 + rnd() * 0.6, 0.72 + rnd() * 0.6, 0.72 + rnd() * 0.55] : (base.map((v) => v * 1.5) as RGB);
  B.box(wall, m, 0, 0, 0, sx, sy, sz, tint, wall === 'brick' ? 1.7 : 3.2);
  const floors = Math.max(1, Math.round((sy - 0.6) / 3.1));
  const fh = (sy - 0.6) / floors;
  const row = (side: number, span: number, y: number, w: number, h: number, skip?: (u: number) => boolean) => {
    const n = Math.max(1, Math.floor(span / 2.9));
    for (let k = 0; k < n; k++) {
      const u = -span / 2 + (k + 0.5) * (span / n);
      if (!skip?.(u)) window(side, u, y, w, h);
    }
  };
  if (style === 'house') {
    // Gable roof with overhanging eaves, chimney, porch step.
    const rise = Math.min(3.4, sx * 0.3),
      ov = 0.5;
    const hx = sx / 2 + ov,
      hz = sz / 2 + ov * 0.7,
      drop = (ov / (sx / 2)) * rise;
    const slope = Math.hypot(hx, rise + drop);
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(slope, 0.14, hz * 2).toNonIndexed();
      const u = g.attributes.uv!,
        q = g.attributes.position!;
      for (let i = 0; i < u.count; i++) u.setXY(i, q.getZ(i) / 2.2, q.getX(i) / 2.2);
      g.rotateZ(-s * Math.atan2(rise + drop, hx));
      g.translate((s * hx) / 2, sy / 2 + (rise - drop) / 2 + 0.07, 0);
      const k = 0.55 + rnd() * 0.12;
      B.add('shingle', g, m, [k * 1.0, k * 0.93, k * 0.88]);
    }
    for (const s of [-1, 1]) {
      const g = new THREE.BufferGeometry();
      const z = (s * sz) / 2;
      g.setAttribute('position', new THREE.Float32BufferAttribute(s > 0 ? [-sx / 2, sy / 2, z, sx / 2, sy / 2, z, 0, sy / 2 + rise, z] : [sx / 2, sy / 2, z, -sx / 2, sy / 2, z, 0, sy / 2 + rise, z], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, sx / 1.7, 0, sx / 3.4, rise / 1.7], 2));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, s, 0, 0, s, 0, 0, s], 3));
      B.add(wall, g, m, tint);
    }
    B.box('brick', m, sx * 0.2, sy / 2 + rise * 0.75, sz * 0.24, 0.7, rise * 0.9 + 0.6, 0.7, [0.8, 0.75, 0.72], 1.7);
    for (const s of [0, 1]) {
      door(s, 0, 1.0, 2.1, lin(['#5a2a1e', '#27405a', '#2f4a35', '#3a3330'][Math.floor(rnd() * 4)]!));
      for (let f = 0; f < floors; f++) row(s, sz - 1, g0 + f * fh + fh * 0.52, 1.1, Math.min(1.35, fh * 0.45), (u) => f === 0 && Math.abs(u) < 1.4);
    }
    for (const s of [2, 3]) for (let f = 0; f < floors; f++) row(s, sx - 2, g0 + f * fh + fh * 0.52, 1.0, Math.min(1.25, fh * 0.45));
    return;
  }
  // Flat roofs: parapet, and plant on the bigger ones.
  for (const [cx, cz, w, d] of [[sx / 2, 0, 0.35, sz + 0.35], [-sx / 2, 0, 0.35, sz + 0.35], [0, sz / 2, sx, 0.35], [0, -sz / 2, sx, 0.35]] as number[][]) B.box('concrete', m, cx!, sy / 2 + 0.3, cz!, w!, 0.6, d!, WHITE, 3);
  B.box('flat', m, 0, sy / 2 + 0.03, 0, sx - 0.3, 0.06, sz - 0.3, [0.12, 0.12, 0.125]);
  for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) B.box('flat', m, (rnd() - 0.5) * sx * 0.6, sy / 2 + 0.65, (rnd() - 0.5) * sz * 0.6, 1.2 + rnd(), 1.1, 1.0 + rnd(), [0.5, 0.52, 0.52]);
  for (const s of [0, 1]) {
    if (style === 'shop') {
      // Glazed shopfront under a sign band.
      B.box('flat', m, (s ? -1 : 1) * (sx / 2 + 0.02), g0 + 1.45, 0, 0.12, 2.9, sz - 0.8, lin(['#23302b', '#33261f', '#25303c', '#3d3a34'][Math.floor(rnd() * 4)]!));
      const n = Math.max(2, Math.round((sz - 1.4) / 2.4));
      const dk = Math.floor(n / 2);
      for (let k = 0; k < n; k++) {
        const u = -(sz - 1.4) / 2 + (k + 0.5) * ((sz - 1.4) / n),
          w = (sz - 1.4) / n - 0.22;
        if (k === dk) B.panel('glass', m, (s ? -1 : 1) * (sx / 2 + 0.09), g0 + 1.1, u, Math.min(1.1, w), 2.15, s ? -Math.PI / 2 : Math.PI / 2, [0.03, 0.035, 0.04]);
        else B.panel('glass', m, (s ? -1 : 1) * (sx / 2 + 0.09), g0 + 1.35, u, w, 1.75, s ? -Math.PI / 2 : Math.PI / 2, [0.07, 0.075, 0.075]);
      }
      const sw = Math.min(sz - 1, 9);
      B.panel('signs', m, (s ? -1 : 1) * (sx / 2 + 0.1), g0 + 2.62, 0, sw, Math.min(0.66, sw * 0.094), s ? -Math.PI / 2 : Math.PI / 2, WHITE, shopUV(seed + s * 5));
      // Awning.
      if (rnd() > 0.45) {
        const g = new THREE.BoxGeometry(1.25, 0.06, sz - 1.2).toNonIndexed();
        g.rotateZ(s ? 0.35 : -0.35);
        g.translate((s ? -1 : 1) * (sx / 2 + 0.6), g0 + 2.2 + 0.05, 0);
        B.add('flat', g, m, lin(['#8a2f22', '#2e4d3a', '#c7b48a', '#2c3e55'][Math.floor(rnd() * 4)]!));
      }
      for (let f = 1; f < floors; f++) row(s, sz - 1, g0 + f * fh + fh * 0.5, 1.2, Math.min(1.6, fh * 0.52));
    } else {
      door(s, 0, 1.4, 2.2, [0.1, 0.11, 0.12]);
      for (let f = 0; f < floors; f++) row(s, sz - 1, g0 + f * fh + fh * 0.52, 1.25, Math.min(1.5, fh * 0.5), (u) => f === 0 && Math.abs(u) < 1.6);
    }
  }
  for (const s of [2, 3]) for (let f = style === 'shop' ? 1 : 0; f < floors; f++) row(s, sx - 2, g0 + f * fh + fh * 0.52, 1.1, Math.min(1.4, fh * 0.48));
}

// ------------------------------------------------------------------ test-site props
function prop(B: Batch, p: BoxProp): void {
  const m = frameOf(p);
  const { sx, sy, sz } = p;
  if (p.kind === 'container') {
    const c = lin(p.color ?? '#a33');
    B.box('clad', m, 0, 0, 0, sx - 0.12, sy - 0.16, sz - 0.12, c.map((v) => v * 1.9) as RGB, 0.9);
    const dark = c.map((v) => v * 0.8) as RGB;
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) B.box('flat', m, x * (sx / 2 - 0.08), 0, z * (sz / 2 - 0.08), 0.16, sy, 0.16, dark);
      for (const y of [-1, 1]) B.box('flat', m, x * (sx / 2 - 0.06), y * (sy / 2 - 0.08), 0, 0.12, 0.16, sz, dark, 2, true);
    }
    for (const y of [-1, 1]) for (const z of [-1, 1]) B.box('flat', m, 0, y * (sy / 2 - 0.08), z * (sz / 2 - 0.06), sx, 0.16, 0.12, dark, 2, true);
    // Door bars on one end.
    for (const z of [-0.75, -0.25, 0.25, 0.75]) B.box('steel', m, sx / 2 + 0.02, 0, z * (sz / 2 - 0.2), 0.05, sy - 0.3, 0.05, [0.5, 0.5, 0.5]);
    return;
  }
  if (p.kind === 'wall') {
    // Crash block: hazard stripes on the face edges, steel edge plates.
    B.box('concrete', m, 0, 0, 0, sx, sy, sz, [1.35, 1.33, 1.28], 3);
    for (const s of [-1, 1]) {
      const n = Math.round(sx / 0.5);
      for (let k = 0; k < n; k++) B.panel('flat', m, -sx / 2 + (k + 0.5) * (sx / n), sy / 2 - 0.22, s * (sz / 2 + 0.006), sx / n, 0.44, s > 0 ? 0 : Math.PI, k % 2 ? [0.02, 0.02, 0.022] : [0.72, 0.5, 0.02]);
      for (let k = 1; k * 2 < sx; k++) B.panel('flat', m, -sx / 2 + k * 2, -0.2, s * (sz / 2 + 0.006), 0.05, sy - 0.8, s > 0 ? 0 : Math.PI, [0.6, 0.6, 0.58]);
    }
    return;
  }
  if (p.kind === 'barrier') return jersey(B, m, sy, sz);
  if (p.kind === 'pole') {
    const g = new THREE.CylinderGeometry(sx / 2, sx / 2, sy, 18).toNonIndexed();
    B.add('steel', g, m, [0.5, 0.52, 0.55]);
    if (sy > 5.5) for (let k = 0; k < 4; k++) B.add('flat', new THREE.CylinderGeometry(sx / 2 + 0.012, sx / 2 + 0.012, 0.3, 18, 1, true).translate(0, -sy / 2 + 0.6 + k * 0.6, 0), m, k % 2 ? [0.02, 0.02, 0.02] : [0.72, 0.5, 0.02]);
    return;
  }
  if (p.kind === 'bump') {
    const n = Math.round(sx / 0.5);
    for (let k = 0; k < n; k++) B.box('rubber', m, -sx / 2 + (k + 0.5) * (sx / n), 0, 0, sx / n, sy, sz, k % 2 ? [0.03, 0.03, 0.03] : [0.6, 0.42, 0.03]);
    return;
  }
  if (p.kind === 'ramp') {
    B.box('concrete', m, 0, 0, 0, sx, sy, sz, [0.95, 0.94, 0.92], 3);
    // Painted edges and grip bars on the running surface.
    for (const s of [-1, 1]) B.box('flat', m, s * (sx / 2 - 0.1), sy / 2 + 0.004, 0, 0.2, 0.012, sz, [0.72, 0.5, 0.02]);
    for (let z = -sz / 2 + 0.5; z < sz / 2; z += 1) B.box('flat', m, 0, sy / 2 + 0.003, z, sx - 0.6, 0.008, 0.1, [0.09, 0.09, 0.09]);
    return;
  }
  B.box('concrete', m, 0, 0, 0, sx, sy, sz, WHITE, 3);
}

function jersey(B: Batch, m: THREE.Matrix4, h: number, len: number, col: RGB = [1.4, 1.39, 1.35]): void {
  const w = [[0.3, 0], [0.3, 0.07], [0.13, 0.32], [0.09, 1]];
  const s = new THREE.Shape();
  w.forEach(([x, y], i) => (i ? s.lineTo(x!, y! * h) : s.moveTo(x!, y! * h)));
  [...w].reverse().forEach(([x, y]) => s.lineTo(-x!, y! * h));
  const g = new THREE.ExtrudeGeometry(s, { depth: len - 0.03, bevelEnabled: false });
  g.translate(0, -h / 2, -(len - 0.03) / 2);
  const u = g.attributes.uv!;
  for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) / 3, u.getY(i) / 3);
  B.add('concrete', g, m, col);
}

/** A tire stack three high: one lathe with three bulges and a dark well. */
function stackGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let k = 0; k < 3; k++) {
    const y = k * 0.36;
    pts.push(new THREE.Vector2(0.24, y), new THREE.Vector2(0.285, y + 0.03), new THREE.Vector2(0.31, y + 0.11), new THREE.Vector2(0.31, y + 0.25), new THREE.Vector2(0.285, y + 0.33), new THREE.Vector2(0.24, y + 0.36));
  }
  pts.push(new THREE.Vector2(0.15, 1.06), new THREE.Vector2(0.15, 0.9), new THREE.Vector2(0, 0.9));
  return new THREE.LatheGeometry(pts, 14);
}

// ------------------------------------------------------------------ the whole map
export class Structures {
  readonly group = new THREE.Group();

  constructor(map: BuiltMap) {
    const B = new Batch();
    const M = materials();
    M.glow.emissiveIntensity = 0.4;
    map.props.forEach((p, i) => (p.kind === 'building' ? building(B, p, i * 31 + 7) : prop(B, p)));

    // W-beam guard rail on posts; the retaining wall of a banked track is plain concrete.
    const RAIL: [number, number][] = [[0, 0.46], [0.035, 0.5], [0.035, 0.57], [-0.02, 0.63], [-0.02, 0.67], [0.035, 0.73], [0.035, 0.8], [0, 0.84]];
    for (const r of map.rails) {
      const pos: number[] = [],
        idx: number[] = [];
      for (let i = 0; i < r.n; i++) {
        const a = Math.max(0, i - 1),
          b = Math.min(r.n - 1, i + 1);
        const tx = r.x[b]! - r.x[a]!,
          tz = r.z[b]! - r.z[a]!,
          l = Math.hypot(tx, tz) || 1;
        for (const [d, h] of RAIL) pos.push(r.x[i]! - (tz / l) * d * 1.4, r.y[i]! + h, r.z[i]! + (tx / l) * d * 1.4);
        if (i)
          for (let q = 0; q + 1 < RAIL.length; q++) {
            const u = (i - 1) * RAIL.length + q,
              v = i * RAIL.length + q;
            idx.push(u, v, u + 1, u + 1, v, v + 1);
          }
        if (i % 2 === 0) B.box('steel', null, r.x[i]!, r.y[i]! + 0.35, r.z[i]!, 0.1, 1.0, 0.1, [0.4, 0.42, 0.44]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      B.add('steel', g, null, [0.62, 0.64, 0.66]);
    }
    // Median barriers follow the road.
    for (const b of map.barriers)
      for (let i = 0; i + 2 < b.n; i += 2) {
        const dx = b.x[i + 2]! - b.x[i]!,
          dy = b.y[i + 2]! - b.y[i]!,
          dz = b.z[i + 2]! - b.z[i]!,
          len = Math.hypot(dx, dz);
        jersey(B, frameOf({ cx: (b.x[i]! + b.x[i + 2]!) / 2, cy: (b.y[i]! + b.y[i + 2]!) / 2 + 0.45, cz: (b.z[i]! + b.z[i + 2]!) / 2, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, len) }), 0.95, len + 0.06);
      }

    // Track furniture.
    const T = map.trackside;
    for (const b of T.barriers) {
      const m = frameOf({ cx: b.x, cy: b.y, cz: b.z, yaw: b.yaw });
      if (b.plastic) {
        const c: RGB = b.ad % 2 ? [0.72, 0.7, 0.66] : [0.55, 0.05, 0.03];
        B.box('flat', m, 0, 0.18, 0, 0.62, 0.36, b.len, c);
        B.box('flat', m, 0, 0.62, 0, 0.36, 0.66, b.len, c);
        continue;
      }
      B.box('concrete', m, 0, 0.5, 0, 0.42, 1.04, b.len, [1.4, 1.4, 1.36], 3);
      B.panel('signs', m, 0.216, 0.52, 0, b.len - 0.04, 0.82, Math.PI / 2, WHITE, adUV(b.ad * 3));
      // Debris fence.
      B.box('steel', m, 0, 1.9, b.len / 2, 0.07, 1.8, 0.07, [0.4, 0.42, 0.44]);
      for (const y of [1.4, 1.9, 2.4, 2.8]) B.box('steel', m, 0, y, 0, 0.015, 0.015, b.len, [0.5, 0.52, 0.54], 2, true);
    }
    for (const k of T.gantries) {
      const m = frameOf({ cx: k.x, cy: k.y, cz: k.z, yaw: k.yaw });
      const w = k.width;
      const steel: RGB = k.dirt ? [0.45, 0.46, 0.48] : [0.16, 0.17, 0.18];
      for (const s of [-1, 1]) {
        for (const [a, b] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) B.box('steel', m, (s * w) / 2 + a!, 3.1, b!, 0.07, 7, 0.07, steel);
        for (let y = 0.4; y < 6.4; y += 0.75) {
          B.box('steel', m, (s * w) / 2, y, 0.22, 0.44, 0.04, 0.04, steel);
          B.box('steel', m, (s * w) / 2, y, -0.22, 0.44, 0.04, 0.04, steel);
        }
        B.box('concrete', m, (s * w) / 2, 0.15, 0, 1.2, 0.8, 1.2, WHITE);
      }
      for (const y of [5.6, 6.8]) for (const z of [-0.22, 0.22]) B.box('steel', m, 0, y, z, w + 0.5, 0.07, 0.07, steel, 2, true);
      const gi = Math.max(0, GANTRY.indexOf(k.text));
      for (const s of [1, -1]) {
        const pw = Math.min(w - 1, 9.6);
        B.panel('signs', m, 0, 6.2, s * 0.27, pw, pw / 8, s > 0 ? 0 : Math.PI, WHITE, gantryUV(gi));
        for (const q of [-1, 1]) if (w - pw > 2.4) B.panel('signs', m, q * (pw / 2 + (w - pw) / 4), 6.2, s * 0.27, (w - pw) / 2 - 0.2, 1.1, s > 0 ? 0 : Math.PI, WHITE, uvRectT(checkUV));
      }
      // Start lights.
      for (let q = -2; q <= 2; q++) B.box('flat', m, q * 0.6, 5.2, 0.24, 0.42, 0.5, 0.2, [0.02, 0.02, 0.022], 2, true);
    }
    for (const l of map.lamps) {
      const m = frameOf({ cx: l.x, cy: l.y, cz: l.z, yaw: l.yaw });
      B.add('steel', new THREE.CylinderGeometry(0.055, 0.1, 6.6, 8).translate(0, 3.3, 0), m, [0.13, 0.15, 0.15]);
      B.box('steel', m, 0, 6.55, -0.7, 0.07, 0.07, 1.5, [0.13, 0.15, 0.15], 2, true);
      B.box('flat', m, 0, 6.52, -1.45, 0.24, 0.12, 0.6, [0.13, 0.15, 0.15], 2, true);
      B.box('glow', m, 0, 6.45, -1.45, 0.18, 0.04, 0.5, [1, 0.95, 0.85], 2, true);
    }
    B.build(this.group, M);

    // Tire walls: one instanced mesh per wall so far ones are skipped.
    const walls = new Map<number, typeof T.tires>();
    for (const t of T.tires) walls.set(t.group, [...(walls.get(t.group) ?? []), t]);
    if (walls.size) {
      const geo = stackGeometry();
      const belt = new THREE.BoxGeometry(0.04, 0.82, 2.46);
      const q = new THREE.Matrix4(),
        o = new THREE.Matrix4();
      const beltMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
      const col = new THREE.Color();
      let bi = 0;
      for (const w of walls.values()) {
        const im = new THREE.InstancedMesh(geo, M.rubber, w.length * 8);
        const bm = new THREE.InstancedMesh(belt, beltMat, w.length * 2);
        let n = 0;
        w.forEach((t, i) => {
          const m = frameOf({ cx: t.x, cy: t.y, cz: t.z, yaw: t.yaw });
          for (const r of [-0.31, 0.31])
            for (let k = 0; k < 4; k++) {
              im.setMatrixAt(n, q.multiplyMatrices(m, o.makeTranslation(r, 0, -0.93 + k * 0.62)));
              const s = 0.022 + ((n * 7) % 5) * 0.005;
              im.setColorAt(n++, col.setRGB(s, s, s * 1.05));
            }
          for (const s of [-1, 1]) {
            bm.setMatrixAt(i * 2 + (s + 1) / 2, q.multiplyMatrices(m, o.makeTranslation(s * 0.64, 0.56, 0)));
            bm.setColorAt(i * 2 + (s + 1) / 2, (bi + i) % 2 ? col.setRGB(0.62, 0.6, 0.57) : col.setRGB(0.5, 0.035, 0.025));
          }
        });
        bi++;
        for (const x of [im, bm]) {
          x.computeBoundingSphere();
          x.castShadow = x.receiveShadow = true;
          this.group.add(x);
        }
      }
      if (!geo.attributes.color) geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position!.count * 3).fill(1), 3));
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
  }
}

// ------------------------------------------------------------------ knock-over furniture
interface Loose {
  k: Knock;
  mesh: number;
  index: number;
  /** Flying or lying: pose and motion. */
  moving: boolean;
  down: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
}

/** Cones, boards and posts that go flying when a car touches them. For show: they push nothing back. */
export class Knockables {
  readonly group = new THREE.Group();
  private items: Loose[] = [];
  private grid = new Map<number, Loose[]>();
  private meshes: THREE.InstancedMesh[] = [];
  private live = new Set<Loose>();
  private map: BuiltMap;

  constructor(map: BuiltMap) {
    this.map = map;
    const M = materials();
    const sets = new Map<string, Knock[]>();
    for (const k of map.knocks) {
      const key = `${k.kind}${k.label ?? ''}`;
      sets.set(key, [...(sets.get(key) ?? []), k]);
    }
    for (const list of sets.values()) {
      const { geo, mat } = shapeOf(list[0]!, M);
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      im.castShadow = im.receiveShadow = true;
      im.frustumCulled = false;
      const mi = this.meshes.push(im) - 1;
      list.forEach((k, i) => {
        const it: Loose = { k, mesh: mi, index: i, moving: false, down: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3() };
        this.stand(it);
        this.items.push(it);
        const key = Math.floor(k.x / 16) * 4096 + Math.floor(k.z / 16);
        this.grid.set(key, [...(this.grid.get(key) ?? []), it]);
      });
      this.group.add(im);
    }
  }

  private stand(it: Loose): void {
    it.moving = it.down = false;
    it.p.set(it.k.x, it.k.y, it.k.z);
    it.q.setFromAxisAngle(UPV, it.k.yaw);
    this.write(it);
  }
  private write(it: Loose): void {
    this.meshes[it.mesh]!.setMatrixAt(it.index, MX.compose(it.p, it.q, ONE));
    this.meshes[it.mesh]!.instanceMatrix.needsUpdate = true;
  }

  /** Stand everything up again. */
  reset(): void {
    for (const it of this.items) if (it.down || it.moving) this.stand(it);
    this.live.clear();
  }

  /** A car's frame, half size and velocity; returns how hard it hit something (0 = nothing), negative if that was wood or metal rather than a plastic cone. */
  car(f: { ox: number; oy: number; oz: number; rx: number; rz: number; fx: number; fz: number }, hw: number, hl: number, vx: number, vy: number, vz: number): number {
    let hit = 0;
    let hard = false;
    const sp = Math.hypot(vx, vz);
    if (sp < 0.5) return 0;
    const cx = Math.floor(f.ox / 16),
      cz = Math.floor(f.oz / 16);
    for (let a = cx - 1; a <= cx + 1; a++)
      for (let b = cz - 1; b <= cz + 1; b++)
        for (const it of this.grid.get(a * 4096 + b) ?? []) {
          if (it.down && !it.moving) continue;
          const dx = it.p.x - f.ox,
            dz = it.p.z - f.oz;
          if (it.moving || Math.abs(it.p.y - f.oy) > 2) continue;
          if (Math.abs(dx * f.rx + dz * f.rz) > hw || Math.abs(dx * f.fx + dz * f.fz) > hl) continue;
          it.moving = it.down = true;
          this.live.add(it);
          const k = it.k.kind === 'cone' ? 0.85 : 0.55;
          it.v.set(vx * k + (Math.random() - 0.5) * sp * 0.25, 1.2 + sp * 0.13 + Math.max(0, vy), vz * k + (Math.random() - 0.5) * sp * 0.25);
          // Tip over away from the car.
          it.w.set(vz, (Math.random() - 0.5) * sp, -vx).multiplyScalar(0.55);
          hit = Math.max(hit, sp);
          hard ||= it.k.kind !== 'cone';
        }
    return hard ? -hit : hit;
  }

  update(dt: number): void {
    for (const it of this.live) {
      it.v.y -= 9.81 * dt;
      it.p.addScaledVector(it.v, dt);
      const w = it.w.length();
      if (w > 0.01) it.q.premultiply(QT.setFromAxisAngle(AX.copy(it.w).multiplyScalar(1 / w), w * dt));
      const g = this.map.hf.height(it.p.x, it.p.z) + 0.06;
      if (it.p.y < g) {
        it.p.y = g;
        if (it.v.y < -1.5) it.v.y *= -0.3;
        else {
          // Lie down: turn the long axis flat, then stop.
          it.v.y = 0;
          AX.set(0, 1, 0).applyQuaternion(it.q);
          const up = AX.y;
          it.w.set(AX.z, 0, -AX.x).multiplyScalar(up > 0.02 ? 7 * up : up < -0.02 ? 7 * up : 0);
        }
        const drag = Math.max(0, 1 - 4.5 * dt);
        it.v.x *= drag;
        it.v.z *= drag;
        if (it.v.lengthSq() < 0.03 && Math.abs(AX.y) < 0.06) {
          it.moving = false;
          this.live.delete(it);
        }
      }
      this.write(it);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
  }
}
const UPV = new THREE.Vector3(0, 1, 0),
  ONE = new THREE.Vector3(1, 1, 1),
  AX = new THREE.Vector3(),
  QT = new THREE.Quaternion(),
  MX = new THREE.Matrix4();

function shapeOf(k: Knock, M: Record<Mat, THREE.Material>): { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[] } {
  const paint = (g: THREE.BufferGeometry, c: RGB) => {
    const n = g.index ? g.toNonIndexed() : g;
    const cnt = n.attributes.position!.count;
    const a = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) a.set(c, i * 3);
    n.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return n;
  };
  if (k.kind === 'cone') {
    const O: RGB = [0.85, 0.14, 0.015],
      W: RGB = [0.8, 0.8, 0.78];
    const ring = (y0: number, y1: number, c: RGB) => {
      const r = (y: number) => 0.155 - (y / 0.7) * 0.125;
      return paint(new THREE.CylinderGeometry(r(y1), r(y0), y1 - y0, 16, 1, true).translate(0, (y0 + y1) / 2, 0), c);
    };
    return { geo: mergeGeometries([paint(new THREE.BoxGeometry(0.4, 0.045, 0.4).translate(0, 0.022, 0), [0.03, 0.03, 0.03]), ring(0.04, 0.28, O), ring(0.28, 0.4, W), ring(0.4, 0.5, O), ring(0.5, 0.58, W), ring(0.58, 0.72, O), paint(new THREE.CircleGeometry(0.026, 10).rotateX(-Math.PI / 2).translate(0, 0.72, 0), O)])!, mat: M.flat };
  }
  if (k.kind === 'post')
    return { geo: mergeGeometries([paint(new THREE.BoxGeometry(0.1, 1.0, 0.05).translate(0, 0.45, 0), [0.78, 0.78, 0.76]), paint(new THREE.BoxGeometry(0.104, 0.18, 0.054).translate(0, 0.78, 0), [0.02, 0.02, 0.02]), paint(new THREE.BoxGeometry(0.05, 0.11, 0.06).translate(0, 0.78, 0), [0.9, 0.35, 0.05])])!, mat: M.flat };
  // Boards and chevrons: a square plate with a label on the traffic side (+z faces the driver).
  const r = boardUV(k.label ?? '100');
  const s = k.kind === 'board' ? 1.15 : 0.75,
    y = k.kind === 'board' ? 1.0 : 1.35;
  const face = new THREE.PlaneGeometry(s, s);
  const u = face.attributes.uv!;
  for (let i = 0; i < u.count; i++) u.setXY(i, r[0]! + u.getX(i) * (r[2]! - r[0]!), r[1]! + u.getY(i) * (r[3]! - r[1]!));
  // The back and legs use a dark corner of the sheet.
  const dark = (g: THREE.BufferGeometry) => {
    const n = g.toNonIndexed(),
      q = n.attributes.uv!;
    const c = boardUV('>');
    for (let i = 0; i < q.count; i++) q.setXY(i, c[0]! + 0.002, c[1]! + 0.002);
    return paint(n, [1.6, 1.6, 1.6]);
  };
  return { geo: mergeGeometries([paint(face.translate(0, y, 0.03).toNonIndexed(), WHITE), dark(new THREE.BoxGeometry(s, s, 0.03).translate(0, y, 0.008)), ...[-0.3, 0.3].map((x) => dark(new THREE.BoxGeometry(0.05, y, 0.05).translate(x * s, y / 2, -0.02)))])!, mat: M.signs };
}
