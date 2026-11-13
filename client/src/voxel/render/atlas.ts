/** GPU texture array of every tile, plus 2D canvases / inventory icons derived from the same pixels. */
import * as T from 'three';
import { renderTiles, S } from '../textures';
import { HUD, type Sprite } from '../sprites';
import { defs, boxesOf, texOf, type BlockDef } from '../blocks';
import { items } from '../items';
import { DEFAULT_TINT } from '../mesher';

export function buildArrayTexture(): T.DataArrayTexture {
  const tiles = renderTiles(), data = new Uint8Array(tiles.length * S * S * 4);
  tiles.forEach((t, i) => data.set(t.d, i * S * S * 4));
  const tex = new T.DataArrayTexture(data, S, S, tiles.length);
  tex.format = T.RGBAFormat; tex.type = T.UnsignedByteType; tex.colorSpace = T.SRGBColorSpace;
  tex.magFilter = T.NearestFilter; tex.minFilter = T.NearestMipmapLinearFilter; tex.generateMipmaps = true;
  tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping; tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const tileCache = new Map<string, HTMLCanvasElement>();
/** A tile as a 16×16 canvas, optionally tinted (masked tiles only tint their alpha-128 pixels) and shaded. */
export function tileCanvas(layer: number, tint: number[] | null = null, shade = 1, masked = false): HTMLCanvasElement {
  const key = `${layer}|${tint?.join(',')}|${shade}|${masked}`;
  let c = tileCache.get(key);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(S, S), src = renderTiles()[layer].d;
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3], on = tint && (!masked || a === 128);
    for (let k = 0; k < 3; k++) img.data[i + k] = Math.round(src[i + k] * (on ? tint![k] / 255 : 1) * shade);
    img.data[i + 3] = a === 0 ? 0 : masked || a > 200 ? 255 : a;
  }
  ctx.putImageData(img, 0, 0);
  tileCache.set(key, c);
  return c;
}
export function spriteCanvas(s: Sprite, scale = 1): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = s.w; c.height = s.h;
  const ctx = c.getContext('2d')!, img = ctx.createImageData(s.w, s.h); img.data.set(s.d); ctx.putImageData(img, 0, 0);
  if (scale === 1) return c;
  const o = document.createElement('canvas'); o.width = s.w * scale; o.height = s.h * scale;
  const oc = o.getContext('2d')!; oc.imageSmoothingEnabled = false; oc.drawImage(c, 0, 0, o.width, o.height);
  return o;
}
export const hudUrl = (name: string): string => spriteCanvas(HUD[name]).toDataURL();

const tintFor = (d: BlockDef): number[] | null => (d.tint === 1 ? DEFAULT_TINT.slice(0, 3) : d.tint === 2 ? DEFAULT_TINT.slice(3, 6) : d.tint === 3 ? DEFAULT_TINT.slice(6, 9) : d.tint === 4 ? [d.tintColor >> 16, (d.tintColor >> 8) & 255, d.tintColor & 255] : null);
const iconCache = new Map<string, string>();
const ICON = 48;
/** Inventory icon: flat sprite for items, a little isometric model for blocks (top 100%, left 80%, right 60%). */
export function iconUrl(id: string): string {
  let url = iconCache.get(id);
  if (url) return url;
  const def = items[id], c = document.createElement('canvas'); c.width = c.height = ICON;
  const ctx = c.getContext('2d')!; ctx.imageSmoothingEnabled = false;
  const block = def?.block !== undefined ? defs[def.block] : null;
  if (!def) { ctx.fillStyle = '#f0f'; ctx.fillRect(8, 8, 32, 32); }
  else if (def.flat || !block) {
    const tint = block && def.icon === block.tex[4] ? tintFor(block) : null;
    ctx.drawImage(tileCanvas(def.icon, tint), 0, 0, ICON, ICON);
  } else {
    const proj = (x: number, y: number, z: number): [number, number] => [(0.5 + (x - z) * 0.45) * ICON, ((x + z) * 0.225 + (1 - y) * 0.55) * ICON];
    const face = (img: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number, o: [number, number], pu: [number, number], pv: [number, number]): void => {
      if (sw <= 0 || sh <= 0) return;
      ctx.setTransform((pu[0] - o[0]) / sw, (pu[1] - o[1]) / sw, (pv[0] - o[0]) / sh, (pv[1] - o[1]) / sh, o[0], o[1]);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    };
    const meta = block.key.endsWith('_stairs') ? 3 : 0, tint = tintFor(block);
    const boxes = [...boxesOf(block, meta, block.connects ? 10 : 0)].sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
    for (const b of boxes) {
      const [x0, y0, z0, x1, y1, z1] = b.map((n) => n / 16), m = block.tintMask;
      face(tileCanvas(texOf(block, meta, 2), tint, 1), x0 * 16, z0 * 16, (x1 - x0) * 16, (z1 - z0) * 16, proj(x0, y1, z0), proj(x1, y1, z0), proj(x0, y1, z1));
      face(tileCanvas(texOf(block, meta, 4), tint, 0.8, m), x0 * 16, (1 - y1) * 16, (x1 - x0) * 16, (y1 - y0) * 16, proj(x0, y1, z1), proj(x1, y1, z1), proj(x0, y0, z1));
      face(tileCanvas(texOf(block, meta, 0), tint, 0.6, m), (1 - z1) * 16, (1 - y1) * 16, (z1 - z0) * 16, (y1 - y0) * 16, proj(x1, y1, z1), proj(x1, y1, z0), proj(x1, y0, z1));
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  url = c.toDataURL();
  iconCache.set(id, url);
  return url;
}
