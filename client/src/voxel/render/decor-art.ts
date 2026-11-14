/**
 * Art for hanging decorations: a 512² canvas atlas holding every painting (original procedural
 * pixel art, 16 px per block, in the 46 sizes Java's placeable paintings come in), the painting
 * back, the item frame and one cloth per banner colour. Also the little cuboid geometries.
 */
import * as T from 'three';
import { DYES } from '../textures-more';

const SIZE = 512;
const canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE;
const g = canvas.getContext('2d')!;
export const decorTexture = new T.CanvasTexture(canvas);
decorTexture.magFilter = decorTexture.minFilter = T.NearestFilter; decorTexture.colorSpace = T.SRGBColorSpace; decorTexture.generateMipmaps = false;

let ax = 0, ay = 0, rowH = 0;
function alloc(w: number, h: number): [number, number] {
  if (ax + w > SIZE) { ax = 0; ay += rowH; rowH = 0; }
  const p: [number, number] = [ax, ay]; ax += w; rowH = Math.max(rowH, h);
  if (ay + h > SIZE) throw new Error('Decor atlas is full');
  return p;
}
export type Rect = [number, number, number, number];
const uvRect = (x: number, y: number, w: number, h: number): Rect => [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE];

// ── Pixel helpers ───────────────────────────────────────────────────────────────────────────────
type Rnd = () => number;
const rng = (seed: number): Rnd => { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; };
const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const lerpC = (a: number, b: number, t: number): number => {
  const ch = (s: number): number => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};
const shade = (c: number, f: number): number => lerpC(c, f > 0 ? 0xffffff : 0x000000, Math.abs(f));
interface Pen { W: number; H: number; px(x: number, y: number, c: number): void; rect(x: number, y: number, w: number, h: number, c: number): void; r: Rnd }
const pen = (ox: number, oy: number, W: number, H: number, r: Rnd): Pen => ({
  W, H, r,
  px(x, y, c) { if (x < 0 || y < 0 || x >= W || y >= H) return; g.fillStyle = hex(c); g.fillRect(ox + Math.floor(x), oy + Math.floor(y), 1, 1); },
  rect(x, y, w, h, c) { g.fillStyle = hex(c); g.fillRect(ox + Math.floor(x), oy + Math.floor(y), Math.ceil(w), Math.ceil(h)); },
});
const skyGrad = (p: Pen, top: number, bottom: number, to = p.H): void => { for (let y = 0; y < to; y++) p.rect(0, y, p.W, 1, lerpC(top, bottom, y / Math.max(1, to - 1))); };
function hills(p: Pen, base: number, col: number, amp: number, freq: number, phase: number): void {
  for (let x = 0; x < p.W; x++) { const h = base - amp * (0.5 + 0.5 * Math.sin(x * freq + phase)) - amp * 0.4 * Math.sin(x * freq * 2.7 + phase * 1.7); for (let y = Math.floor(h); y < p.H; y++) p.px(x, y, y === Math.floor(h) ? shade(col, 0.15) : col); }
}
function disc(p: Pen, cx: number, cy: number, rad: number, c: number): void { for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y <= rad * rad + rad * 0.6) p.px(cx + x, cy + y, c); }
function tree(p: Pen, x: number, ground: number, h: number, leaf: number, trunk: number): void {
  p.rect(x, ground - h, 1, h, trunk);
  const r = Math.max(1, Math.round(h * 0.45)); disc(p, x, ground - h, r, leaf); p.px(x - 1, ground - h - 1, shade(leaf, 0.2));
}

// ── Styles ──────────────────────────────────────────────────────────────────────────────────────
type Style = (p: Pen) => void;
const STYLES: Record<string, Style> = {
  meadow(p) {
    skyGrad(p, 0x6fa8dc, 0xcfe6f2, Math.ceil(p.H * 0.6)); disc(p, Math.floor(p.W * (0.2 + p.r() * 0.6)), Math.floor(p.H * 0.18), Math.max(1, Math.floor(p.H / 12)), 0xfff3b0);
    hills(p, p.H * 0.62, 0x6b8f4e, p.H * 0.12, 0.18, p.r() * 6); hills(p, p.H * 0.78, 0x4f7a3a, p.H * 0.08, 0.27, p.r() * 6);
    for (let i = 0; i < p.W / 6; i++) tree(p, Math.floor(p.r() * p.W), Math.floor(p.H * (0.72 + p.r() * 0.2)), 2 + Math.floor(p.r() * p.H * 0.12), 0x2f5a2a, 0x4a3420);
    for (let i = 0; i < p.W; i++) if (p.r() < 0.25) p.px(i, p.H - 1 - Math.floor(p.r() * p.H * 0.12), [0xe85a5a, 0xf2e36b, 0xffffff][Math.floor(p.r() * 3)]);
  },
  sea(p) {
    const horizon = Math.floor(p.H * 0.5); skyGrad(p, 0x8ab4d8, 0xf0dcc0, horizon);
    for (let y = horizon; y < p.H; y++) p.rect(0, y, p.W, 1, lerpC(0x3a6a94, 0x1d3a5c, (y - horizon) / (p.H - horizon)));
    for (let i = 0; i < p.W * p.H / 14; i++) p.px(p.r() * p.W, horizon + 1 + p.r() * (p.H - horizon), 0x7fb0d6);
    const bx = Math.floor(p.W * (0.25 + p.r() * 0.5)), by = horizon + 1;
    p.rect(bx - 3, by - 1, 7, 2, 0x5a3a22); p.rect(bx, by - 7, 1, 6, 0x3a2a1a); for (let k = 0; k < 5; k++) p.rect(bx + 1, by - 7 + k, 4 - Math.abs(k - 2), 1, 0xf2ead8);
  },
  dusk(p) {
    skyGrad(p, 0x3a2a5a, 0xf08a4a, Math.ceil(p.H * 0.7)); disc(p, Math.floor(p.W * 0.5), Math.floor(p.H * 0.62), Math.max(2, Math.floor(p.H / 6)), 0xffc070);
    hills(p, p.H * 0.72, 0x2a1a2a, p.H * 0.1, 0.2, p.r() * 6);
    for (let y = Math.ceil(p.H * 0.8); y < p.H; y++) p.rect(0, y, p.W, 1, lerpC(0x5a3040, 0x2a1820, (y - p.H * 0.8) / (p.H * 0.2)));
  },
  night(p) {
    skyGrad(p, 0x0a1030, 0x2a3a6a); for (let i = 0; i < p.W * p.H / 18; i++) p.px(p.r() * p.W, p.r() * p.H * 0.7, p.r() < 0.3 ? 0xfff6c0 : 0xb0c0e0);
    const mx = Math.floor(p.W * (0.15 + p.r() * 0.7)), my = Math.floor(p.H * 0.22), mr = Math.max(2, Math.floor(p.H / 8)); disc(p, mx, my, mr, 0xf4f0d0); disc(p, mx + Math.ceil(mr / 2), my - 1, mr, 0x141c40);
    hills(p, p.H * 0.8, 0x10142a, p.H * 0.25, 0.12, p.r() * 6);
  },
  peaks(p) {
    skyGrad(p, 0x9cc4e4, 0xe6f0f6, Math.ceil(p.H * 0.7));
    for (let k = 0; k < 3; k++) {
      const cx = p.W * (0.2 + k * 0.3 + (p.r() - 0.5) * 0.15), top = p.H * (0.15 + p.r() * 0.2), col = [0x7a8494, 0x5a6474, 0x6a7484][k];
      for (let y = Math.floor(top); y < p.H; y++) { const half = (y - top) * (0.9 + k * 0.15); for (let x = Math.floor(cx - half); x <= cx + half; x++) p.px(x, y, y < top + (p.H - top) * 0.22 ? 0xf2f4f8 : x < cx ? shade(col, 0.1) : col); }
    }
    hills(p, p.H * 0.9, 0x3e6a3a, p.H * 0.05, 0.3, p.r() * 6);
  },
  desert(p) {
    skyGrad(p, 0xf2c48a, 0xfbe6b8, Math.ceil(p.H * 0.6)); disc(p, Math.floor(p.W * 0.75), Math.floor(p.H * 0.2), Math.max(1, Math.floor(p.H / 9)), 0xfff2c8);
    hills(p, p.H * 0.65, 0xd8a860, p.H * 0.1, 0.15, p.r() * 6); hills(p, p.H * 0.8, 0xc89048, p.H * 0.06, 0.22, p.r() * 6);
    const cx = Math.floor(p.W * (0.2 + p.r() * 0.3)), base = Math.floor(p.H * 0.86), ch = Math.max(3, Math.floor(p.H * 0.3));
    p.rect(cx, base - ch, 2, ch, 0x4a7a3a); p.rect(cx - 2, base - ch * 0.7, 2, 1, 0x4a7a3a); p.rect(cx - 2, base - ch * 0.9, 1, ch * 0.2, 0x4a7a3a); p.rect(cx + 2, base - ch * 0.55, 2, 1, 0x4a7a3a); p.rect(cx + 3, base - ch * 0.8, 1, ch * 0.25, 0x4a7a3a);
  },
  grid(p) {
    p.rect(0, 0, p.W, p.H, 0xf0ead8); const cols = [0xc03a2a, 0x2a4ab0, 0xf2c62a, 0x1a1a1a, 0xf0ead8, 0xf0ead8];
    const split = (x: number, y: number, w: number, h: number, d: number): void => {
      if (d > 3 || w < 4 || h < 4 || p.r() < 0.15 * d) { p.rect(x, y, w, h, cols[Math.floor(p.r() * cols.length)]); return; }
      if (w > h) { const s = Math.floor(w * (0.3 + p.r() * 0.4)); split(x, y, s, h, d + 1); split(x + s + 1, y, w - s - 1, h, d + 1); p.rect(x + s, y, 1, h, 0x1a1a1a); }
      else { const s = Math.floor(h * (0.3 + p.r() * 0.4)); split(x, y, w, s, d + 1); split(x, y + s + 1, w, h - s - 1, d + 1); p.rect(x, y + s, w, 1, 0x1a1a1a); }
    };
    split(0, 0, p.W, p.H, 0);
  },
  rings(p) {
    const pal = [[0x1a2a4a, 0x3a6aa0, 0xe0b04a, 0xf2e6c8], [0x3a1a2a, 0xa04a3a, 0xf0a04a, 0xf6e0b0], [0x1a3a2a, 0x3a8a6a, 0xc0e08a, 0xf0f6d8]][Math.floor(p.r() * 3)];
    const cx = p.W * (0.3 + p.r() * 0.4), cy = p.H * (0.3 + p.r() * 0.4);
    for (let y = 0; y < p.H; y++) for (let x = 0; x < p.W; x++) { const d = Math.hypot(x - cx, (y - cy) * 1.1); p.px(x, y, pal[Math.floor(d / Math.max(2, Math.min(p.W, p.H) / 7)) % pal.length]); }
  },
  still(p) {
    p.rect(0, 0, p.W, p.H, 0x4a3a2e); for (let y = 0; y < p.H; y++) if (y % 5 === 0) p.rect(0, y, p.W, 1, 0x54423a);
    const table = Math.floor(p.H * 0.72); p.rect(0, table, p.W, p.H - table, 0x7a4a2a); p.rect(0, table, p.W, 1, 0x9a6a3a);
    const vx = Math.floor(p.W * 0.5), vh = Math.max(3, Math.floor(p.H * 0.28));
    p.rect(vx - 2, table - vh, 5, vh, 0x3a6a9a); p.rect(vx - 1, table - vh - 1, 3, 1, 0x3a6a9a); p.rect(vx + 1, table - vh + 1, 1, vh - 2, 0x6a9aca);
    for (let i = 0; i < 6; i++) { const fx = vx + Math.round((p.r() - 0.5) * p.W * 0.4), fy = table - vh - 2 - Math.floor(p.r() * p.H * 0.25); p.rect(fx, fy, 1, table - vh - fy, 0x3a6a2a); disc(p, fx, fy, Math.max(1, Math.floor(p.W / 14)), [0xe84a4a, 0xf2d24a, 0xf2f2f2, 0xd06ad0][i % 4]); }
    for (let i = 0; i < 2; i++) disc(p, Math.floor(p.W * (0.2 + i * 0.6)), table - 1, Math.max(1, Math.floor(p.W / 16)), [0xd04a2a, 0x8ab03a][i]);
  },
  grove(p) {
    skyGrad(p, 0xa0c8e0, 0xd8ecd0, Math.ceil(p.H * 0.75)); hills(p, p.H * 0.85, 0x5a8a3a, p.H * 0.04, 0.3, p.r() * 6);
    const x = Math.floor(p.W * 0.5), ground = Math.floor(p.H * 0.88), h = Math.floor(p.H * 0.5);
    p.rect(x - 1, ground - h, 3, h, 0x5a3a22); p.rect(x - 1, ground - h, 1, h, 0x4a2a18);
    for (let k = 0; k < 7; k++) disc(p, x + Math.round((p.r() - 0.5) * p.W * 0.5), ground - h - Math.round(p.r() * p.H * 0.15), Math.max(2, Math.floor(p.H * 0.14)), [0x3a6a2a, 0x4a7a32, 0x2e5a24][k % 3]);
    for (let k = 0; k < 6; k++) p.px(x + Math.round((p.r() - 0.5) * p.W * 0.5), ground - h - Math.round(p.r() * p.H * 0.15), 0xe84a3a);
  },
  wanderer(p) {
    skyGrad(p, 0x8aa4c0, 0xe0d0b0, Math.ceil(p.H * 0.65)); hills(p, p.H * 0.7, 0x7a8a5a, p.H * 0.06, 0.25, p.r() * 6);
    const x = Math.floor(p.W * (0.35 + p.r() * 0.3)), feet = Math.floor(p.H * 0.88), hh = Math.max(4, Math.floor(p.H * 0.25));
    p.rect(x, feet - hh, 2, hh, 0x2a2a3a); p.rect(x, feet - hh - 2, 2, 2, 0xc89a7a); p.rect(x - 1, feet - hh, 4, Math.ceil(hh * 0.5), 0x5a3a2a); p.rect(x + 3, feet - hh - 1, 1, hh + 1, 0x6a4a2a);
  },
  storm(p) {
    skyGrad(p, 0x2a3040, 0x5a6070); for (let i = 0; i < p.W * p.H / 10; i++) p.px(p.r() * p.W, p.r() * p.H, 0x6a7080);
    let x = Math.floor(p.W * (0.3 + p.r() * 0.4)); for (let y = 0; y < p.H * 0.8; y++) { p.px(x, y, 0xf6f2c0); if (p.r() < 0.4) x += p.r() < 0.5 ? -1 : 1; }
    hills(p, p.H * 0.85, 0x1a1e28, p.H * 0.06, 0.25, p.r() * 6);
  },
  harbor(p) {
    const horizon = Math.floor(p.H * 0.55); skyGrad(p, 0xb0c8e0, 0xf0e8d8, horizon); p.rect(0, horizon, p.W, p.H - horizon, 0x3a5a7a);
    for (let i = 0; i < p.W / 5; i++) { const bx = Math.floor(p.r() * p.W), bh = 2 + Math.floor(p.r() * p.H * 0.25), bw = 2 + Math.floor(p.r() * 4), col = [0xc8a070, 0xb06a4a, 0xe0d0b0, 0x8a7a6a][i % 4]; p.rect(bx, horizon - bh, bw, bh, col); p.rect(bx, horizon - bh - 1, bw, 1, 0x7a3a2a); if (bw > 2) p.px(bx + 1, horizon - bh + 1, 0x2a2a3a); }
    for (let i = 0; i < p.W * 2; i++) p.px(p.r() * p.W, horizon + 1 + p.r() * (p.H - horizon), 0x6a8aaa);
  },
  blossoms(p) {
    p.rect(0, 0, p.W, p.H, 0xe8f0e0); for (let i = 0; i < p.W * p.H / 20; i++) { const x = p.r() * p.W, y = p.r() * p.H, c = [0xf2a0c0, 0xf8d0e0, 0xffffff, 0xe080a8][Math.floor(p.r() * 4)]; p.px(x, y, c); p.px(x + 1, y, c); p.px(x, y + 1, c); }
    let x = Math.floor(p.W * 0.1); for (let y = p.H - 1; y > p.H * 0.2; y--) { p.px(x, y, 0x4a3a32); if (p.r() < 0.35) x += 1; if (p.r() < 0.2) p.px(x + 1, y - 1, 0x4a3a32); }
  },
};
const STYLE_KEYS = Object.keys(STYLES);

// ── The 46 placeable paintings (Java's sizes; original titles and art) ──────────────────────────
const SIZES: [number, number, number][] = [[1, 1, 8], [2, 1, 5], [1, 2, 3], [2, 2, 8], [3, 3, 8], [3, 4, 2], [4, 2, 5], [4, 3, 2], [4, 4, 5]];
const TITLES = [
  'Lantern Hill', 'Quiet Pond', 'Red Door', 'Small Hours', 'Bloom', 'Pebble', 'Thistle', 'Kettle',
  'Low Tide', 'Long Field', 'Two Ships', 'Evening Road', 'Saltmarsh',
  'The Walker', 'Tall Pine', 'Stair of Clouds',
  'Orchard', 'Morning Bowl', 'Blue Hour', 'Ridge', 'Copper Sky', 'Dune', 'Rain Coming', 'Old Harbor',
  'Garden Wall', 'Fox Moon', 'Spring Branch', 'Still Water', 'High Pass', 'Lamplight', 'Squares', 'Drift',
  'Watchtower', 'Hollow Oak',
  'The Long Shore', 'Five Hills', 'Afterglow', 'Market Day', 'Plains Wind',
  'Northern Sea', 'Summit',
  'Great Orchard', 'Circles', 'Night Valley', 'Grand Harbor', 'The Wanderers',
];
export interface Motif { key: string; title: string; w: number; h: number; uv: Rect }
export const MOTIFS: Motif[] = [];
const BORDER = 0x3a2616;
{
  let i = 0;
  for (const [w, h, n] of SIZES) for (let k = 0; k < n; k++, i++) {
    const W = w * 16, H = h * 16, [x, y] = alloc(W, H), r = rng(9173 + i * 7919), style = STYLES[STYLE_KEYS[(i * 5 + k) % STYLE_KEYS.length]];
    g.save(); g.beginPath(); g.rect(x, y, W, H); g.clip();
    const p = pen(x, y, W, H, r); style(p);
    // Brush texture, then a thin dark frame drawn into the canvas like Java's paintings.
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (r() < 0.12) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.08)'; g.fillRect(x + xx, y + yy, 1, 1); }
    p.rect(0, 0, W, 1, BORDER); p.rect(0, H - 1, W, 1, BORDER); p.rect(0, 0, 1, H, BORDER); p.rect(W - 1, 0, 1, H, BORDER);
    g.restore();
    MOTIFS.push({ key: `p${i}`, title: TITLES[i] ?? `Untitled ${i}`, w, h, uv: uvRect(x, y, W, H) });
  }
}

// Painting back: boards.
export const BACK_UV = ((): Rect => {
  const [x, y] = alloc(16, 16), r = rng(41), p = pen(x, y, 16, 16, r);
  for (let yy = 0; yy < 16; yy++) for (let xx = 0; xx < 16; xx++) p.px(xx, yy, lerpC(0x9a7a4a, 0x7a5a32, ((yy % 4) === 3 ? 0.8 : 0) + r() * 0.25));
  return uvRect(x, y, 16, 16);
})();
// Item frame: birch rim + leather back.
export const FRAME_RIM_UV = ((): Rect => { const [x, y] = alloc(16, 2), r = rng(77), p = pen(x, y, 16, 2, r); for (let xx = 0; xx < 16; xx++) for (let yy = 0; yy < 2; yy++) p.px(xx, yy, lerpC(0xd8c88a, 0xb8a46a, r() * 0.6)); return uvRect(x, y, 16, 2); })();
export const FRAME_BACK_UV = ((): Rect => { const [x, y] = alloc(10, 10), r = rng(78), p = pen(x, y, 10, 10, r); for (let xx = 0; xx < 10; xx++) for (let yy = 0; yy < 10; yy++) p.px(xx, yy, lerpC(0x8a5a32, 0x6a4022, r() * 0.7)); return uvRect(x, y, 10, 10); })();
// Banner pole/bar (dark oak) and one cloth per dye colour.
export const POLE_UV = ((): Rect => { const [x, y] = alloc(4, 16), r = rng(91), p = pen(x, y, 4, 16, r); for (let xx = 0; xx < 4; xx++) for (let yy = 0; yy < 16; yy++) p.px(xx, yy, lerpC(0x6a4a2a, 0x4a3018, r() * 0.6)); return uvRect(x, y, 4, 16); })();
export const CLOTH_UV: Record<string, Rect> = {};
for (const [c, col] of Object.entries(DYES)) {
  const [x, y] = alloc(20, 40), r = rng(c.length * 131 + col), p = pen(x, y, 20, 40, r);
  for (let yy = 0; yy < 40; yy++) for (let xx = 0; xx < 20; xx++) p.px(xx, yy, shade(col, (r() - 0.5) * 0.12 - (xx === 0 || xx === 19 ? 0.08 : 0)));
  CLOTH_UV[c] = uvRect(x, y, 20, 40);
}
decorTexture.needsUpdate = true;

// ── Geometry ────────────────────────────────────────────────────────────────────────────────────
/**
 * A cuboid in block units with its min corner at `lo`; `front` is the +z face's UV and `side`
 * every other face's. Local +z points out of the wall.
 */
export function cuboid(lo: [number, number, number], size: [number, number, number], front: Rect, side: Rect = front, back: Rect = side): T.BufferGeometry {
  const [x0, y0, z0] = lo, x1 = x0 + size[0], y1 = y0 + size[1], z1 = z0 + size[2];
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  const quad = (c: number[][], n: number[], r: Rect): void => {
    const b = pos.length / 3; c.forEach((p) => { pos.push(p[0], p[1], p[2]); nrm.push(n[0], n[1], n[2]); });
    uv.push(r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3]); idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], front);
  quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], back);
  quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], side);
  quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], side);
  quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], side);
  quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], side);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  return geo;
}
/** A thin strip of a rect (for edges): take the first column/row of pixels. */
export const edgeOf = (r: Rect): Rect => [r[0], r[1], r[0] + (r[2] - r[0]) / 16, r[3]];
