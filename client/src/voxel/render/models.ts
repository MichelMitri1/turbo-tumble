/**
 * Box-model creatures with procedurally painted skins (1 skin pixel = 1/16 block, like the
 * terrain), plus 3D item meshes: mini blocks and sprites extruded one pixel thick.
 */
import { MORE_MODELS, MORE_SIZES } from './models-more';
import { ANIMAL_MODELS, ANIMAL_SIZES, undeadVariants, sheepVariants } from './models-animals';
import * as T from 'three';
import { renderTiles, S } from '../textures';
import { hashI } from '../noise';
import { meshSingle, KIND, type MeshData } from '../mesher';
import { defs, mk } from '../blocks';
import { items } from '../items';
import { geometryFrom } from './renderer';
import { paintMobSkin, type Face, type Paint } from './mob-skins';
export type { Face, Paint } from './mob-skins';

// ── Skins ────────────────────────────────────────────────────────────────────────────────────────
const SKIN = 1024;
const canvas = document.createElement('canvas'); canvas.width = canvas.height = SKIN;
const ctx = canvas.getContext('2d')!;
export const skinTexture = new T.CanvasTexture(canvas);
skinTexture.magFilter = skinTexture.minFilter = T.NearestFilter; skinTexture.colorSpace = T.SRGBColorSpace; skinTexture.generateMipmaps = false;
let ax = 0, ay = 0, rowH = 0;
function alloc(w: number, h: number): [number, number] {
  if (ax + w > SKIN) { ax = 0; ay += rowH + 1; rowH = 0; }
  if (ay + h > SKIN) throw new Error('Creature skin atlas is full');
  const p: [number, number] = [ax, ay]; ax += w + 1; rowH = Math.max(rowH, h);
  return p;
}
const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export interface PartSpec { size: [number, number, number]; at: [number, number, number]; pivot?: [number, number, number]; pal: number[]; paint?: Paint; name?: string; grow?: number }
/** A textured cuboid. `at` is its min corner and `pivot` its rotation origin, both in model pixels. */
const partCache = new WeakMap<PartSpec, Map<string, T.BufferGeometry>>();
/** Diagnostics also let the browser regression ensure spawning never repaints the atlas. */
export const skinAtlasStats = (): { size: number; usedRows: number; geometries: number } => ({ size: SKIN, usedRows: ay + rowH, geometries: geometryCount });
let geometryCount = 0;
export function part(spec: PartSpec, mat: T.Material, seed: number, kind = ''): T.Mesh {
  const [w, h, d] = spec.size, pv = spec.pivot ?? [spec.at[0] + w / 2, spec.at[1] + h / 2, spec.at[2] + d / 2], g = spec.grow ?? 0;
  const makeMesh = (geo: T.BufferGeometry): T.Mesh => {
    const mesh = new T.Mesh(geo, mat); mesh.position.set(pv[0] / 16, pv[1] / 16, pv[2] / 16);
    mesh.name = spec.name ?? ''; mesh.layers.enable(1); return mesh;
  };
  const key = `${kind}:${seed}`, cached = partCache.get(spec)?.get(key);
  if (cached) return makeMesh(cached);
  const x0 = (spec.at[0] - pv[0] - g) / 16, y0 = (spec.at[1] - pv[1] - g) / 16, z0 = (spec.at[2] - pv[2] - g) / 16, x1 = x0 + (w + g * 2) / 16, y1 = y0 + (h + g * 2) / 16, z1 = z0 + (d + g * 2) / 16;
  const pos: number[] = [], uv: number[] = [], nrm: number[] = [], idx: number[] = [];
  const face = (name: Face, fw: number, fh: number, corners: number[][], n: number[]): void => {
    const [px, py] = alloc(fw, fh);
    const set = (x: number, y: number, c: number): void => { if (x >= 0 && y >= 0 && x < fw && y < fh) { ctx.fillStyle = css(c); ctx.fillRect(px + x, py + y, 1, 1); } };
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) set(x, y, spec.pal[hashI(x, y, seed + name.length * 7 + name.charCodeAt(0), 77) % spec.pal.length]);
    paintMobSkin(kind, spec.name ?? '', name, fw, fh, set);
    spec.paint?.(name, fw, fh, set);
    const b = pos.length / 3, e = 0.02;
    // corners: top-left, top-right, bottom-right, bottom-left as seen from outside
    const uvs = [[px + e, py + e], [px + fw - e, py + e], [px + fw - e, py + fh - e], [px + e, py + fh - e]];
    corners.forEach((c, i) => { pos.push(c[0], c[1], c[2]); nrm.push(n[0], n[1], n[2]); uv.push(uvs[i][0] / SKIN, 1 - uvs[i][1] / SKIN); });
    idx.push(b, b + 3, b + 2, b, b + 2, b + 1);
  };
  face('front', w, h, [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]], [0, 0, 1]);
  face('back', w, h, [[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]], [0, 0, -1]);
  face('right', d, h, [[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]], [1, 0, 0]);
  face('left', d, h, [[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]], [-1, 0, 0]);
  face('top', w, d, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0]);
  face('bottom', w, d, [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], [0, -1, 0]);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  let variants = partCache.get(spec);
  if (!variants) partCache.set(spec, (variants = new Map()));
  variants.set(key, geo); geometryCount++;
  skinTexture.needsUpdate = true;
  return makeMesh(geo);
}

// ── Creature definitions (dimensions in pixels; +z is forward) ───────────────────────────────────
const eyes = (y: number, xs: number[], white = 0xffffff, pupil = 0x101010, inward = true): Paint => (f, w, _h, set) => {
  if (f !== 'front') return;
  for (const x of xs) { const left = x < w / 2; set(x, y, inward === left ? white : pupil); set(x + 1, y, inward === left ? pupil : white); }
};
export const MODELS: Record<string, PartSpec[]> = {
  pig: [
    { name: 'body', size: [10, 8, 16], at: [-5, 6, -8], pal: [0xf0a5a2, 0xeea09d, 0xf3aeab, 0xe89a97] },
    { name: 'head', size: [8, 8, 8], at: [-4, 8, 6], pivot: [0, 12, 8], pal: [0xf0a5a2, 0xeea09d, 0xf3aeab], paint: eyes(3, [0, 6]) },
    { name: 'head/snout', size: [4, 3, 1], at: [-2, 9, 14], pivot: [0, 12, 8], pal: [0xf7b7b3, 0xf3aeab], paint: (f, _w, _h, set) => { if (f === 'front') { set(0, 1, 0x9a5a58); set(3, 1, 0x9a5a58); } } },
    ...[[-5, 5], [1, 5], [-5, -7], [1, -7]].map(([x, z], i): PartSpec => ({ name: `leg${i}`, size: [4, 6, 4], at: [x, 0, z], pivot: [x + 2, 6, z + 2], pal: [0xf0a5a2, 0xe89a97], paint: (f, w, h, set) => { if (f !== 'top' && f !== 'bottom') for (let k = 0; k < w; k++) set(k, h - 1, 0xc98582); } })),
  ],
  cow: [
    { name: 'body', size: [12, 10, 18], at: [-6, 12, -9], pal: [0x443626, 0x3f3223, 0x4a3b2a], paint: (f, w, h, set) => { const s = f.charCodeAt(0); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const n = Math.sin((x + s) * 0.7) + Math.cos((y + s * 2) * 0.6 + x * 0.3); if (n > 0.9) set(x, y, 0xf2f2f2); } if (f === 'bottom') for (let x = 4; x < 8; x++) for (let y = 2; y < 6; y++) set(x, y, 0xf0a5a2); } },
    { name: 'head', size: [8, 8, 6], at: [-4, 16, 9], pivot: [0, 20, 9], pal: [0x443626, 0x3f3223], paint: (f, w, h, set) => { if (f !== 'front') return; for (let y = 4; y < h; y++) for (let x = 1; x < w - 1; x++) set(x, y, y > 5 ? 0xd8d8d8 : 0xf2f2f2); set(1, 2, 0xffffff); set(2, 2, 0x101010); set(5, 2, 0x101010); set(6, 2, 0xffffff); set(2, 6, 0x555555); set(5, 6, 0x555555); for (let x = 3; x < 5; x++) for (let y = 0; y < 3; y++) set(x, y, 0xf2f2f2); } },
    { name: 'head/hornL', size: [1, 3, 1], at: [-5, 22, 11], pivot: [0, 20, 9], pal: [0xd8d2c0, 0xc4bea8] },
    { name: 'head/hornR', size: [1, 3, 1], at: [4, 22, 11], pivot: [0, 20, 9], pal: [0xd8d2c0, 0xc4bea8] },
    ...[[-6, 5], [2, 5], [-6, -9], [2, -9]].map(([x, z], i): PartSpec => ({ name: `leg${i}`, size: [4, 12, 4], at: [x, 0, z], pivot: [x + 2, 12, z + 2], pal: [0x443626, 0x3f3223], paint: (f, w, h, set) => { if (f !== 'top' && f !== 'bottom') for (let k = 0; k < w; k++) { set(k, h - 1, 0x8a8a8a); set(k, h - 2, i % 2 ? 0xf2f2f2 : 0x443626); } } })),
  ],
  sheep: [
    { name: 'skin', size: [8, 7, 14], at: [-4, 12, -7], pal: [0xd8b8a4, 0xcca894, 0xe0c4b0] },
    { name: 'body', size: [10, 9, 16], at: [-5, 11, -8], pal: [0xf4f4f4, 0xe8e8e8, 0xfafafa, 0xdedede] },
    { name: 'head', size: [6, 6, 8], at: [-3, 16, 5], pivot: [0, 19, 7], pal: [0xb39680, 0xa98c76], paint: (f, w, h, set) => { if (f === 'front') { set(0, 2, 0xffffff); set(1, 2, 0x101010); set(4, 2, 0x101010); set(5, 2, 0xffffff); set(2, 4, 0xf0a5a2); set(3, 4, 0xf0a5a2); } else if (f !== 'bottom') for (let y = 0; y < (f === 'top' ? h - 2 : h); y++) for (let x = 0; x < (f === 'top' ? w : w - 2); x++) set(f === 'left' ? x + 0 : f === 'right' ? x + 2 : x, y, (x + y) % 3 ? 0xf4f4f4 : 0xe4e4e4); } },
    ...[[-5, 4], [1, 4], [-5, -8], [1, -8]].map(([x, z], i): PartSpec => ({ name: `leg${i}`, size: [4, 12, 4], at: [x, 0, z], pivot: [x + 2, 12, z + 2], pal: [0xb39680, 0xa98c76], paint: (f, w, h, set) => { if (f !== 'bottom') for (let y = 0; y < (f === 'top' ? h : 6); y++) for (let k = 0; k < w; k++) set(k, y, (k + y) % 3 ? 0xf4f4f4 : 0xe4e4e4); } })),
  ],
  chicken: [
    { name: 'body', size: [6, 6, 8], at: [-3, 5, -4], pal: [0xffffff, 0xf2f2f2, 0xe8e8e8] },
    { name: 'head', size: [4, 6, 3], at: [-2, 9, 3], pivot: [0, 10, 3], pal: [0xffffff, 0xf2f2f2], paint: eyes(1, [0, 2], 0x101010, 0x101010) },
    { name: 'head/beak', size: [4, 2, 2], at: [-2, 11, 6], pivot: [0, 10, 3], pal: [0xd9a520, 0xc4921a] },
    { name: 'head/wattle', size: [2, 2, 2], at: [-1, 9, 5], pivot: [0, 10, 3], pal: [0xd01208, 0xb00e06] },
    { name: 'wingL', size: [1, 4, 6], at: [-4, 7, -3], pivot: [-3, 11, 0], pal: [0xf2f2f2, 0xe2e2e2] },
    { name: 'wingR', size: [1, 4, 6], at: [3, 7, -3], pivot: [3, 11, 0], pal: [0xf2f2f2, 0xe2e2e2] },
    ...[[-3, 0], [0, 0]].map(([x, z], i): PartSpec => ({ name: `leg${i}`, size: [3, 5, 3], at: [x, 0, z - 1], pivot: [x + 1.5, 5, z], pal: [0xd9a520], paint: (f, w, h, set) => { if (f === 'top' || f === 'bottom') return; for (let y = 0; y < h - 1; y++) for (let k = 0; k < w; k++) if (k !== 1) set(k, y, 0xffffff); } })),
  ],
  zombie: [
    { name: 'body', size: [8, 12, 4], at: [-4, 12, -2], pal: [0x00a8a8, 0x009c9c, 0x00b0b0], paint: (f, w, h, set) => { if (f === 'front') { set(3, 0, 0x5a8a4a); set(4, 0, 0x5a8a4a); set(3, 1, 0x5a8a4a); } for (let x = 0; x < w; x++) if (f !== 'top' && f !== 'bottom') set(x, h - 1, 0x3d3a9a); } },
    { name: 'head', size: [8, 8, 8], at: [-4, 24, -4], pivot: [0, 24, 0], pal: [0x5a8a4a, 0x527f44, 0x629352], paint: (f, _w, _h, set) => { if (f !== 'front') return; for (const x of [1, 2, 5, 6]) set(x, 4, 0x101010); for (let x = 2; x < 6; x++) set(x, 6, 0x2f4a26); set(3, 5, 0x456b38); set(4, 5, 0x456b38); } },
    { name: 'armL', size: [4, 12, 4], at: [-8, 12, -2], pivot: [-6, 22, 0], pal: [0x5a8a4a, 0x527f44], paint: (f, w, _h, set) => { if (f !== 'top' && f !== 'bottom') for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, 0x00a8a8); } },
    { name: 'armR', size: [4, 12, 4], at: [4, 12, -2], pivot: [6, 22, 0], pal: [0x5a8a4a, 0x527f44], paint: (f, w, _h, set) => { if (f !== 'top' && f !== 'bottom') for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, 0x00a8a8); } },
    { name: 'leg0', size: [4, 12, 4], at: [-4, 0, -2], pivot: [-2, 12, 0], pal: [0x463aa5, 0x3d3a9a, 0x4c40b0], paint: (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) set(x, h - 1, 0x4a4a4a); } },
    { name: 'leg1', size: [4, 12, 4], at: [0, 0, -2], pivot: [2, 12, 0], pal: [0x463aa5, 0x3d3a9a, 0x4c40b0], paint: (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) set(x, h - 1, 0x4a4a4a); } },
  ],
  // Drowned: waterlogged zombie with tattered teal shirt, kelp strands and glowing cyan eyes.
  drowned: [
    { name: 'body', size: [8, 12, 4], at: [-4, 12, -2], pal: [0x3f7f78, 0x37716b, 0x478a82], paint: (f, w, h, set) => { if (f === 'front' || f === 'back') { for (let x = 0; x < w; x++) for (let y = 0; y < 3; y++) if ((x * 7 + y * 3) % 5 < 2) set(x, h - 1 - y, 0x5a8f6a); for (const x of [1, 5]) for (let y = 2; y < 9; y++) if (y % 3) set(x, y, 0x2f6a3a); } } },
    { name: 'head', size: [8, 8, 8], at: [-4, 24, -4], pivot: [0, 24, 0], pal: [0x5f9e94, 0x56938a, 0x67a89e], paint: (f, w, _h, set) => { if (f === 'top') { for (let x = 0; x < w; x++) if (x % 3 !== 1) set(x, 0, 0x2f6a3a); return; } if (f !== 'front') { for (let x = 0; x < w; x += 2) set(x, 0, 0x2f6a3a); return; } for (const x of [1, 2, 5, 6]) set(x, 4, 0x6ff7ff); for (let x = 2; x < 6; x++) set(x, 6, 0x24504a); set(3, 5, 0x3f7a72); set(4, 5, 0x3f7a72); for (let x = 0; x < w; x += 2) set(x, 0, 0x2f6a3a); } },
    { name: 'armL', size: [4, 12, 4], at: [-8, 12, -2], pivot: [-6, 22, 0], pal: [0x5f9e94, 0x56938a], paint: (f, w, _h, set) => { if (f !== 'top' && f !== 'bottom') for (let y = 0; y < 3; y++) for (let x = 0; x < w; x++) if ((x + y) % 3) set(x, y, 0x3f7f78); } },
    { name: 'armR', size: [4, 12, 4], at: [4, 12, -2], pivot: [6, 22, 0], pal: [0x5f9e94, 0x56938a], paint: (f, w, _h, set) => { if (f !== 'top' && f !== 'bottom') for (let y = 0; y < 3; y++) for (let x = 0; x < w; x++) if ((x + y) % 3) set(x, y, 0x3f7f78); } },
    { name: 'leg0', size: [4, 12, 4], at: [-4, 0, -2], pivot: [-2, 12, 0], pal: [0x5a5a8a, 0x50507e, 0x62629a], paint: (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) { if (x % 2) set(x, h - 1, 0x5f9e94); set(x, h - 2, 0x5f9e94); } } },
    { name: 'leg1', size: [4, 12, 4], at: [0, 0, -2], pivot: [2, 12, 0], pal: [0x5a5a8a, 0x50507e, 0x62629a], paint: (f, w, h, set) => { if (f !== 'top') for (let x = 0; x < w; x++) { if (x % 2 === 0) set(x, h - 1, 0x5f9e94); set(x, h - 2, 0x5f9e94); } } },
  ],
  creeper: [
    { name: 'body', size: [8, 12, 4], at: [-4, 6, -2], pal: [0x5fb349, 0x4f9f3c, 0x74c45c, 0x3f8a30, 0x8ad471, 0xb8e6a8] },
    { name: 'head', size: [8, 8, 8], at: [-4, 18, -4], pivot: [0, 18, 0], pal: [0x5fb349, 0x4f9f3c, 0x74c45c, 0x3f8a30, 0x8ad471, 0xb8e6a8], paint: (f, _w, _h, set) => { if (f !== 'front') return; for (const [x, y] of [[1, 2], [2, 2], [1, 3], [2, 3], [5, 2], [6, 2], [5, 3], [6, 3], [3, 4], [4, 4], [2, 5], [3, 5], [4, 5], [5, 5], [2, 6], [3, 6], [4, 6], [5, 6], [2, 7], [5, 7]]) set(x, y, y < 4 ? 0x0a0a0a : 0x161616); } },
    ...[[-4, 2], [0, 2], [-4, -6], [0, -6]].map(([x, z], i): PartSpec => ({ name: `leg${i}`, size: [4, 6, 4], at: [x, 0, z], pivot: [x + 2, 6, z + (z > 0 ? 0 : 4)], pal: [0x5fb349, 0x4f9f3c, 0x3f8a30], paint: (f, w, h, set) => { if (f === 'front' || f === 'back') for (let k = 0; k < w; k += 2) set(k, h - 1, 0x1c1c1c); } })),
  ],
  skeleton: [
    {name:'body',size:[6,12,3],at:[-3,12,-1.5],pal:[0xc7c6b6,0xd8d7c6],paint:(f,w,h,set)=>{if(f==='front'||f==='back')for(let y=1;y<h;y+=3)for(let x=0;x<w;x++)if(x!==2&&x!==3)set(x,y,0x6f7169);}},
    {name:'head',size:[8,8,8],at:[-4,24,-4],pivot:[0,24,0],pal:[0xc9c8b8,0xd9d8c7,0xbcbdae],paint:(f,_w,_h,set)=>{if(f==='front'){for(let y=3;y<5;y++)for(const x of [1,2,5,6])set(x,y,0x383d37);set(3,5,0x62665b);set(4,5,0x62665b);for(let x=1;x<7;x++)set(x,6,x%2?0x73776a:0xa3a697);}}},
    ...[-1,1].map((sign):PartSpec=>({name:sign<0?'armL':'armR',size:[2,12,2],at:[sign<0?-6:4,12,-1],pivot:[sign*5,22,0],pal:[0xcac9b9,0xb3b6a8,0xe1dfcf]})),
    ...[-1,1].map((sign,i):PartSpec=>({name:`leg${i}`,size:[2,12,2],at:[sign<0?-3:1,0,-1],pivot:[sign*2,12,0],pal:[0xcac9b9,0xb3b6a8,0xe1dfcf]})),
    {name:'armR/bowGrip',size:[1,6,1],at:[5,9,-4],pivot:[5,12,0],pal:[0x805b33,0x9e7847]},
    {name:'armR/bowTop',size:[1,3,1],at:[5,15,-3],pivot:[5,12,0],pal:[0x805b33,0x9e7847]},
    {name:'armR/bowBottom',size:[1,3,1],at:[5,6,-3],pivot:[5,12,0],pal:[0x805b33,0x9e7847]},
    {name:'armR/bowTipTop',size:[1,1,3],at:[5,18,-3],pivot:[5,12,0],pal:[0x805b33,0x9e7847]},
    {name:'armR/bowTipBottom',size:[1,1,3],at:[5,5,-3],pivot:[5,12,0],pal:[0x805b33,0x9e7847]},
    {name:'armR/string',size:[1,13,1],at:[5,6,0],pivot:[5,12,0],pal:[0xc7c9b7]},
  ],
  spider: [
    {name:'body',size:[10,8,12],at:[-5,4,-8],pal:[0x302c29,0x39322d,0x494037]},
    {name:'thorax',size:[6,6,6],at:[-3,5,2],pal:[0x39322d,0x443a32]},
    {name:'head',size:[8,8,8],at:[-4,4,7],pivot:[0,8,7],pal:[0x352f2b,0x443a32],paint:(f,_w,_h,set)=>{if(f==='front')for(const [x,y]of [[0,2],[2,1],[5,1],[7,2],[1,4],[3,3],[4,3],[6,4]])set(x,y,0xd65035);}},
    ...Array.from({length:8},(_,i):PartSpec=>{const sign=i%2===0?-1:1;return {name:`leg${i}`,size:[12,2,2],at:[sign<0?-15:3,5,-4+Math.floor(i/2)*3],pivot:[sign*3,6,-3+Math.floor(i/2)*3],pal:[0x332d29,0x443930,0x514235]};}),
  ],
  cod: [
    {name:'body',size:[3,4,9],at:[-1.5,0,-4.5],pal:[0xad9d78,0xc1b18b,0x968968]},
    {name:'head',size:[3,4,3],at:[-1.5,0,4.5],pivot:[0,2,4.5],pal:[0xb8a782,0xcdba92],paint:(f,w,_h,set)=>{if(f==='left'||f==='right'){set(f==='left'?w-1:0,1,0x202921);}}},
    {name:'tail',size:[1,5,4],at:[-.5,-.5,-8.5],pivot:[0,2,-4.5],pal:[0x9c8c64,0xb8a67b]},
    {name:'fin',size:[1,2,5],at:[-.5,4,-2],pal:[0x8c805e,0xb09e72]},
  ],
  salmon: [
    {name:'body',size:[4,5,13],at:[-2,0,-6.5],pal:[0xa9534b,0xb96356,0xc87361]},
    {name:'head',size:[4,5,4],at:[-2,0,6.5],pivot:[0,2.5,6.5],pal:[0x637863,0x7d8d70],paint:(f,w,_h,set)=>{if(f==='left'||f==='right'){set(f==='left'?w-1:0,1,0x151f18);}}},
    {name:'tail',size:[1,6,5],at:[-.5,-.5,-11.5],pivot:[0,2.5,-6.5],pal:[0x914b43,0xb46a56]},
    {name:'fin',size:[1,3,7],at:[-.5,5,-4],pal:[0x78553f,0x9b7154]},
  ],
  arm: [
    { name: 'arm', size: [4, 12, 4], at: [-2, -10, -2], pivot: [0, 0, 0], pal: [0xc68e6f, 0xbf876a, 0xcd9676], paint: (f, w, h, set) => { if (f === 'top') { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 0x3f9a8f); return; } if (f === 'bottom') return; for (let y = 0; y < 4; y++) for (let x = 0; x < w; x++) set(x, y, y === 3 ? 0x34837a : 0x3f9a8f); } },
  ],
};
export const MOB_SIZE: Record<string, [number, number]> = { pig: [0.9, 0.9], cow: [0.9, 1.4], sheep: [0.9, 1.3], chicken: [0.4, 0.7],skeleton:[.6,1.99],spider:[1.4,.9],cod:[.5,.3],salmon:[.7,.4], zombie: [0.6, 1.95], drowned: [0.6, 1.95], creeper: [0.6, 1.7] };

MORE_MODELS.cave_spider=MODELS.spider;Object.assign(MODELS,MORE_MODELS);Object.assign(MOB_SIZE,MORE_SIZES);
undeadVariants(MODELS.zombie, MODELS.skeleton); sheepVariants(MODELS.sheep); Object.assign(MODELS, ANIMAL_MODELS); Object.assign(MOB_SIZE, ANIMAL_SIZES);
/** Model for a kind, optionally in a variant (`rabbit.gold`, `villager.farmer`); kinds with only variants fall back to their first. */
export function modelKey(kind: string, variant?: string): string {
  if (variant && MODELS[`${kind}.${variant}`]) return `${kind}.${variant}`;
  return MODELS[kind] ? kind : Object.keys(MODELS).find((k) => k.startsWith(`${kind}.`)) ?? kind;
}

export function buildModel(kind: string, mat: T.Material, variant?: string): { group: T.Group; parts: Record<string, T.Mesh> } {
  const group = new T.Group(), parts: Record<string, T.Mesh> = {};
  MODELS[modelKey(kind, variant)].forEach((spec, i) => {
    const m = part(spec, mat, i * 31 + kind.length, kind), name = spec.name ?? `p${i}`;
    if (name.includes('/')) { const parent = parts[name.split('/')[0]]; m.position.sub(parent.position); parent.add(m); }
    else group.add(m);
    parts[name] = m;
  });
  return { group, parts };
}

// ── Items as geometry ────────────────────────────────────────────────────────────────────────────
const geoCache = new Map<string, T.BufferGeometry>();
/** Sprite extruded 1px thick (centred, 1 unit wide): two faces plus an edge wall around every opaque pixel. */
function extrude(layer: number): MeshData {
  const t = renderTiles()[layer], pos: number[] = [], tex: number[] = [], light: number[] = [], tint: number[] = [], idx: number[] = [];
  const quad = (p: number[][], uv: number[][], face: number): void => {
    const b = pos.length / 3;
    p.forEach((q, i) => { pos.push(q[0], q[1], q[2]); tex.push(uv[i][0], uv[i][1], layer); light.push(255, 0, 255, face); tint.push(255, 255, 255, KIND.cutout); });
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const z = 1 / 32;
  quad([[-0.5, -0.5, z], [0.5, -0.5, z], [0.5, 0.5, z], [-0.5, 0.5, z]], [[0, 1], [1, 1], [1, 0], [0, 0]], 4);
  quad([[0.5, -0.5, -z], [-0.5, -0.5, -z], [-0.5, 0.5, -z], [0.5, 0.5, -z]], [[1, 1], [0, 1], [0, 0], [1, 0]], 5);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    if (t.a(x, y) < 90) continue;
    const x0 = x / S - 0.5, x1 = x0 + 1 / S, y1 = 0.5 - y / S, y0 = y1 - 1 / S, u = (x + 0.5) / S, v = (y + 0.5) / S, uv = [[u, v], [u, v], [u, v], [u, v]];
    if (t.a(x - 1, y) < 90) quad([[x0, y0, -z], [x0, y0, z], [x0, y1, z], [x0, y1, -z]], uv, 1);
    if (t.a(x + 1, y) < 90) quad([[x1, y0, z], [x1, y0, -z], [x1, y1, -z], [x1, y1, z]], uv, 0);
    if (t.a(x, y - 1) < 90) quad([[x0, y1, z], [x1, y1, z], [x1, y1, -z], [x0, y1, -z]], uv, 2);
    if (t.a(x, y + 1) < 90) quad([[x0, y0, -z], [x1, y0, -z], [x1, y0, z], [x0, y0, z]], uv, 3);
  }
  return { pos: new Float32Array(pos), tex: new Float32Array(tex), light: new Uint8Array(light), tint: new Uint8Array(tint), idx: new Uint32Array(idx) };
}
/** Geometry for any item id. Blocks are unit cubes centred on the origin; flat items are 1×1 sprites. */
export function itemGeometry(id: string): { geo: T.BufferGeometry; flat: boolean } {
  const def = items[id], flat = !def || def.flat || def.block === undefined;
  let geo = geoCache.get(id);
  if (!geo) {
    let data: MeshData | null = null;
    if (!flat) { const d = defs[def.block!]; data = meshSingle(mk(def.block!, d.key.endsWith('_stairs') ? 1 : 0), d.connects ? 10 : 0); }
    geo = geometryFrom(data ?? extrude(def?.icon ?? 0));
    geoCache.set(id, geo);
  }
  return { geo, flat };
}
export function blockGeometry(v: number): T.BufferGeometry {
  const key = `#${v}`;
  let geo = geoCache.get(key);
  if (!geo) { geo = geometryFrom(meshSingle(v) ?? extrude(0)); geoCache.set(key, geo); }
  return geo;
}
