/**
 * Chunk mesher. Copies a chunk plus a 1-cell border into padded arrays, then emits quads with
 * per-vertex smooth lighting + ambient occlusion, biome tints and shader flags.
 *
 * Vertex format (32 bytes): position f32×3 · aTex f32×3 (u, v, layer) · aLight u8×4 (sky, block,
 * ao|water depth, face) · aTint u8×4 (r, g, b, flags).
 */
import { B, defs, MAX_IDS, OPAQUE, isWaterlike, texOf, boxesOf, rotBox, type BlockDef } from './blocks';
import { L } from './textures';
import { H } from './gen';
import { hashI } from './noise';
import type { World, Chunk } from './world';

export const KIND = { plain: 0, cutout: 1, mask: 2, water: 3, lava: 4, glow: 5 } as const;
export const F_SWAY = 8, F_LEAF = 16, F_SUB = 32, F_FLAT = 64, F_ANIM = 128;
export const DEFAULT_TINT = [0x91, 0xbd, 0x59, 0x77, 0xab, 0x2f, 0x3f, 0x76, 0xe4];

const PW = 18, SY = PW * PW, SZ = PW, PN = SY * (H + 2);
const pb = new Uint16Array(PN), pl = new Uint8Array(PN);
const OFF = [1, -1, SY, -SY, SZ, -SZ];
/** Corner positions per face, counter-clockwise seen from outside. */
const CORN = [
  [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
  [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
];
/** Tangent strides (u, v) and which position components they follow. */
const TAN = [[SZ, SY, 2, 1], [SZ, SY, 2, 1], [1, SZ, 0, 2], [1, SZ, 0, 2], [1, SY, 0, 1], [1, SY, 0, 1]];
const faceU = (f: number, x: number, _y: number, z: number): number => (f === 0 ? 1 - z : f === 1 ? z : f === 5 ? 1 - x : x);
const faceV = (f: number, _x: number, y: number, z: number): number => (f === 2 || f === 3 ? z : 1 - y);

class Buf {
  pos = new Float32Array(3 * 8192); tex = new Float32Array(3 * 8192); light = new Uint8Array(4 * 8192); tint = new Uint8Array(4 * 8192);
  idx = new Uint32Array(6 * 8192); n = 0; ni = 0;
  reset(): void { this.n = 0; this.ni = 0; }
  private grow(): void {
    if ((this.n + 8) * 3 > this.pos.length) {
      const g = <T extends Float32Array | Uint8Array>(a: T): T => { const b = new (a.constructor as new (n: number) => T)(a.length * 2); b.set(a); return b; };
      this.pos = g(this.pos); this.tex = g(this.tex); this.light = g(this.light); this.tint = g(this.tint);
    }
    if (this.ni + 24 > this.idx.length) { const b = new Uint32Array(this.idx.length * 2); b.set(this.idx); this.idx = b; }
  }
  v(x: number, y: number, z: number, u: number, v: number, layer: number, sky: number, blk: number, ao: number, face: number, r: number, g: number, b: number, flags: number): void {
    const n = this.n++, a = n * 3, c = n * 4;
    this.pos[a] = x; this.pos[a + 1] = y; this.pos[a + 2] = z;
    this.tex[a] = u; this.tex[a + 1] = v; this.tex[a + 2] = layer;
    this.light[c] = sky; this.light[c + 1] = blk; this.light[c + 2] = ao; this.light[c + 3] = face;
    this.tint[c] = r; this.tint[c + 1] = g; this.tint[c + 2] = b; this.tint[c + 3] = flags;
  }
  /** Index the last four vertices as a quad. */
  quad(flip = false, twoSided = false): void {
    this.grow();
    const a = this.n - 4, ix = this.idx;
    let i = this.ni;
    if (flip) { ix[i++] = a + 1; ix[i++] = a + 2; ix[i++] = a + 3; ix[i++] = a + 1; ix[i++] = a + 3; ix[i++] = a; }
    else { ix[i++] = a; ix[i++] = a + 1; ix[i++] = a + 2; ix[i++] = a; ix[i++] = a + 2; ix[i++] = a + 3; }
    if (twoSided) { ix[i++] = a + 2; ix[i++] = a + 1; ix[i++] = a; ix[i++] = a + 3; ix[i++] = a + 2; ix[i++] = a; }
    this.ni = i;
  }
  take(): MeshData | null {
    if (!this.n) return null;
    return { pos: this.pos.slice(0, this.n * 3), tex: this.tex.slice(0, this.n * 3), light: this.light.slice(0, this.n * 4), tint: this.tint.slice(0, this.n * 4), idx: this.idx.slice(0, this.ni) };
  }
}
export type MeshData = { pos: Float32Array; tex: Float32Array; light: Uint8Array; tint: Uint8Array; idx: Uint32Array };
const solidBuf = new Buf(), transBuf = new Buf();

const ROTATE = new Uint8Array(MAX_IDS);
for (const k of ['dirt', 'sand', 'red_sand', 'gravel', 'bedrock', 'snow_block', 'clay']) ROTATE[B[k]] = 2;
ROTATE[B.grass] = 1;
const OFFSET = new Uint8Array(MAX_IDS);
for (const k of ['tall_grass', 'fern', 'poppy', 'dandelion', 'cornflower', 'oxeye_daisy', 'allium', 'tulip']) OFFSET[B[k]] = 1;
OFFSET[B.tall_grass] = OFFSET[B.fern] = 2;
const SNOW_SIDE = L('grass_side_snow'), WATER0 = L('water_0'), LAVA0 = L('lava_0');
const GLOW = new Uint8Array(MAX_IDS);
for (const k of ['glowstone', 'jack_o_lantern', 'torch']) GLOW[B[k]] = 1;

let tints: Uint8Array | number[] = DEFAULT_TINT, tintStride = 0;
const tr = [255, 255, 255];
function setTint(d: BlockDef, ci: number): void {
  if (d.tint === 0) { tr[0] = tr[1] = tr[2] = 255; return; }
  if (d.tint === 4) { tr[0] = d.tintColor >> 16; tr[1] = (d.tintColor >> 8) & 255; tr[2] = d.tintColor & 255; return; }
  const o = ci * tintStride + (d.tint - 1) * 3;
  tr[0] = tints[o]; tr[1] = tints[o + 1]; tr[2] = tints[o + 2];
}

function cube(buf: Buf, d: BlockDef, v: number, i: number, x: number, y: number, z: number, wx: number, wz: number): void {
  const id = v >> 4, meta = v & 15;
  const baseFlags = d.cutout ? KIND.cutout | (d.wave === 2 ? F_LEAF : 0) : GLOW[id] ? KIND.glow : KIND.plain;
  for (let f = 0; f < 6; f++) {
    const ni = i + OFF[f], nv = pb[ni], nid = nv >> 4;
    if (OPAQUE[nid] || (nid === id && (d.translucent || id === B.glass))) continue;
    let layer = texOf(d, meta, f), flags = baseFlags | (d.anim ? F_ANIM : 0), r = tr[0], g = tr[1], b = tr[2];
    if (d.tintMask) {
      if (f === 3) { r = g = b = 255; }
      else if (f !== 2) { const up = pb[i + SY] >> 4; if (up === B.snow || up === B.snow_block) { layer = SNOW_SIDE; r = g = b = 255; } else flags = KIND.mask; }
    }
    if (isWaterlike(nid)) flags |= F_SUB;
    const [su, sv] = TAN[f], cs = CORN[f];
    const rot = ROTATE[id] === 2 || (ROTATE[id] === 1 && f === 2) ? hashI(wx, y, wz, 911) & 3 : 0;
    const sk = [0, 0, 0, 0], bl = [0, 0, 0, 0], ao = [0, 0, 0, 0];
    for (let c = 0; c < 4; c++) {
      const p = cs[c], a = p[TAN[f][2]] ? su : -su, e = p[TAN[f][3]] ? sv : -sv;
      const o1 = OPAQUE[pb[ni + a] >> 4], o2 = OPAQUE[pb[ni + e] >> 4], oc = OPAQUE[pb[ni + a + e] >> 4];
      ao[c] = o1 && o2 ? 0 : 3 - o1 - o2 - oc;
      let l0 = pl[ni], cnt = 1, s = l0 >> 4, t = l0 & 15;
      if (!o1) { l0 = pl[ni + a]; s += l0 >> 4; t += l0 & 15; cnt++; }
      if (!o2) { l0 = pl[ni + e]; s += l0 >> 4; t += l0 & 15; cnt++; }
      if (!oc && !(o1 && o2)) { l0 = pl[ni + a + e]; s += l0 >> 4; t += l0 & 15; cnt++; }
      sk[c] = (s / cnt) * 17; bl[c] = (t / cnt) * 17;
    }
    for (let c = 0; c < 4; c++) {
      const p = cs[c], q = cs[(c + rot) & 3];
      buf.v(x + p[0], y + p[1], z + p[2], faceU(f, q[0], q[1], q[2]), faceV(f, q[0], q[1], q[2]), layer, sk[c], bl[c], ao[c] * 85, f, r, g, b, flags);
    }
    buf.quad(ao[0] + ao[2] + (sk[0] + sk[2] + bl[0] + bl[2]) / 64 < ao[1] + ao[3] + (sk[1] + sk[3] + bl[1] + bl[3]) / 64);
  }
}

function boxes(buf: Buf, d: BlockDef, v: number, i: number, x: number, y: number, z: number, conn: number): void {
  const meta = v & 15, lv = pl[i], flags = (d.cutout ? KIND.cutout : KIND.plain) | (d.anim ? F_ANIM : 0), r = tr[0], g = tr[1], b = tr[2];
  for (const bx of boxesOf(d, meta, conn)) {
    const lo = [bx[0] / 16, bx[1] / 16, bx[2] / 16], hi = [bx[3] / 16, bx[4] / 16, bx[5] / 16], mask = bx[6] ?? 63;
    for (let f = 0; f < 6; f++) {
      if (!(mask & (1 << f))) continue;
      const axis = f >> 1, edge = f & 1 ? lo[axis] <= 0 : hi[axis] >= 1;
      const nv = pb[i + OFF[f]];
      if (edge && OPAQUE[nv >> 4]) continue;
      // Faces flush with the cell boundary take the neighbour's light; inner faces use our own.
      const l0 = edge ? Math.max(pl[i + OFF[f]] >> 4, lv >> 4) << 4 | Math.max(pl[i + OFF[f]] & 15, lv & 15) : lv;
      const layer = texOf(d, meta, f);
      for (let c = 0; c < 4; c++) {
        const p = CORN[f][c], px = p[0] ? hi[0] : lo[0], py = p[1] ? hi[1] : lo[1], pz = p[2] ? hi[2] : lo[2];
        let ux = px, uy = py, uz = pz;
        if (d.fullFaces) { if (axis !== 0) ux = p[0]; if (axis !== 2) uz = p[2]; }
        let u = faceU(f, ux, uy, uz), w = faceV(f, ux, uy, uz);
        if (d.rotTop && f === 2) for (let k = 0; k < (meta & 3); k++) [u, w] = d.id === B.chest ? [w, 1 - u] : [1 - w, u];
        buf.v(x + px, y + py, z + pz, u, w, layer, (l0 >> 4) * 17, (l0 & 15) * 17, 255, f, r, g, b, flags | (isWaterlike(nv >> 4) ? F_SUB : 0));
      }
      buf.quad();
    }
  }
}

function cross(buf: Buf, d: BlockDef, v: number, i: number, x: number, y: number, z: number, wx: number, wz: number): void {
  const id = v >> 4, lv = pl[i], sky = (lv >> 4) * 17, blk = (lv & 15) * 17, layer = texOf(d, v & 15, 4);
  let ox = 0, oy = 0, oz = 0;
  if (OFFSET[id]) {
    const hsh = hashI(wx, 0, wz, 4242);
    ox = ((hsh & 15) / 15 - 0.5) * 0.44; oz = (((hsh >> 4) & 15) / 15 - 0.5) * 0.44;
    if (OFFSET[id] === 2) oy = -(((hsh >> 8) & 15) / 15) * 0.18;
  }
  const flags = KIND.cutout | F_FLAT | (d.anim ? F_ANIM : 0), sway = d.wave === 1 ? F_SWAY : 0, r = tr[0], g = tr[1], b = tr[2];
  const quad = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number): void => {
    buf.v(x + x0 + ox, y + y0 + oy, z + z0 + oz, 0, 1, layer, sky, blk, 255, 6, r, g, b, flags);
    buf.v(x + x1 + ox, y + y0 + oy, z + z1 + oz, 1, 1, layer, sky, blk, 255, 6, r, g, b, flags);
    buf.v(x + x1 + ox, y + y1 + oy, z + z1 + oz, 1, 0, layer, sky, blk, 255, 6, r, g, b, flags | sway);
    buf.v(x + x0 + ox, y + y1 + oy, z + z0 + oz, 0, 0, layer, sky, blk, 255, 6, r, g, b, flags | sway);
    buf.quad(false, true);
  };
  if (d.shape === 'crop') {
    for (const t of [0.25, 0.75]) { quad(t, 0, t, 1, -0.0625, 0.9375); quad(0, t, 1, t, -0.0625, 0.9375); }
  } else { quad(0.05, 0.05, 0.95, 0.95, 0, 1); quad(0.95, 0.05, 0.05, 0.95, 0, 1); }
}

const TORCH = L('torch');
function torch(buf: Buf, v: number, i: number, x: number, y: number, z: number): void {
  const meta = v & 15, lv = pl[i], sky = (lv >> 4) * 17, blk = Math.max(lv & 15, 14) * 17;
  // Stick is a 2×10×2 px column; wall torches lean away from their wall.
  const P = (px: number, py: number, pz: number): [number, number, number] => {
    if (meta === 0) return [px / 16, py / 16, pz / 16];
    const lean = (py / 10) * 4, b = rotBox([px, 0, pz - 6.5 + lean, px, 0, pz - 6.5 + lean], meta - 1);
    return [b[0] / 16, (py + 3) / 16, b[2] / 16];
  };
  const face = (c: [number, number, number][], u0: number, v0: number, u1: number, v1: number, f: number): void => {
    const uv = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
    c.forEach((p, k) => { const w = P(p[0], p[1], p[2]); buf.v(x + w[0], y + w[1], z + w[2], uv[k][0] / 16, uv[k][1] / 16, TORCH, sky, blk, 255, f, 255, 255, 255, KIND.glow | F_FLAT); });
    buf.quad();
  };
  face([[9, 0, 9], [9, 0, 7], [9, 10, 7], [9, 10, 9]], 7, 6, 9, 16, 0);
  face([[7, 0, 7], [7, 0, 9], [7, 10, 9], [7, 10, 7]], 7, 6, 9, 16, 1);
  face([[7, 0, 9], [9, 0, 9], [9, 10, 9], [7, 10, 9]], 7, 6, 9, 16, 4);
  face([[9, 0, 7], [7, 0, 7], [7, 10, 7], [9, 10, 7]], 7, 6, 9, 16, 5);
  face([[7, 10, 9], [9, 10, 9], [9, 10, 7], [7, 10, 7]], 7, 6, 9, 8, 2);
}

const sameFluid = (a: number, b: number): boolean => b === B.water ? isWaterlike(a) : a === b;

function fluidHeight(i: number, id: number): number {
  const v = pb[i];
  if (!sameFluid(v >> 4, id)) return -1;
  if (sameFluid(pb[i + SY] >> 4, id)) return 1;
  const m = v >> 4 === id ? v & 15 : 0;
  return m === 0 || m >= 8 ? 8 / 9 : (8 - m) / 9;
}
function fluid(buf: Buf, d: BlockDef, v: number, i: number, x: number, y: number, z: number): void {
  // Water with level 15 is a tsunami's wall: drawn as solid, churning water (F_FLAT marks it).
  const id = v >> 4, water = id === B.water, layer = water ? WATER0 : LAVA0, flags = water ? KIND.water | ((v & 15) === 15 ? F_FLAT : 0) : KIND.lava;
  const r = water ? tr[0] : 255, g = water ? tr[1] : 255, b = water ? tr[2] : 255;
  const corner = (dx: number, dz: number): number => {
    let sum = 0, w = 0;
    for (const [ax, az] of [[0, 0], [dx, 0], [0, dz], [dx, dz]]) {
      const h = fluidHeight(i + ax + az * SZ, id);
      if (h === 1) return 1;
      if (h < 0) continue;
      const src = h > 0.88 ? 10 : 1; sum += h * src; w += src;
    }
    return w ? sum / w : 0.5;
  };
  const h00 = corner(-1, -1), h10 = corner(1, -1), h11 = corner(1, 1), h01 = corner(-1, 1);
  let depth = 0;
  if (water) for (let j = i - SY, k = 0; k < 7 && j >= 0 && sameFluid(pb[j] >> 4, id); j -= SY, k++) depth++;
  const dep = Math.min(255, 24 + depth * 33);
  const light = (ni: number): number => { const a = pl[ni], o = pl[i]; return (Math.max(a >> 4, o >> 4) << 4) | Math.max(a & 15, o & 15); };
  const above = pb[i + SY] >> 4;
  if (!sameFluid(above, id)) {
    const lv = water ? light(i + SY) : 0xff, sky = (lv >> 4) * 17, blk = (lv & 15) * 17;
    buf.v(x, y + h01, z + 1, 0, 1, layer, sky, blk, dep, 2, r, g, b, flags);
    buf.v(x + 1, y + h11, z + 1, 1, 1, layer, sky, blk, dep, 2, r, g, b, flags);
    buf.v(x + 1, y + h10, z, 1, 0, layer, sky, blk, dep, 2, r, g, b, flags);
    buf.v(x, y + h00, z, 0, 0, layer, sky, blk, dep, 2, r, g, b, flags);
    buf.quad(false, water);
  }
  const below = pb[i - SY] >> 4;
  if (!sameFluid(below, id) && !OPAQUE[below]) {
    const lv = water ? light(i - SY) : 0xff, sky = (lv >> 4) * 17, blk = (lv & 15) * 17;
    for (const p of CORN[3]) buf.v(x + p[0], y, z + p[2], p[0], p[2], layer, sky, blk, dep, 3, r, g, b, flags);
    buf.quad();
  }
  const hs = [[h11, h10], [h00, h01], [], [], [h01, h11], [h10, h00]];
  for (const f of [0, 1, 4, 5]) {
    const nid = pb[i + OFF[f]] >> 4;
    if (sameFluid(nid, id) || OPAQUE[nid]) continue;
    if (nid === B.glass || nid === B.ice) continue;
    const lv = water ? light(i + OFF[f]) : 0xff, sky = (lv >> 4) * 17, blk = (lv & 15) * 17, cs = CORN[f], [ha, hb] = hs[f];
    const hts = [0, 0, hb, ha];
    for (let c = 0; c < 4; c++) {
      const p = cs[c], py = c < 2 ? 0 : hts[c];
      buf.v(x + p[0], y + py, z + p[2], faceU(f, p[0], py, p[2]), 1 - py, layer, sky, blk, dep, f, r, g, b, flags);
    }
    buf.quad(false, water);
  }
  void d;
}

function emit(v: number, i: number, x: number, y: number, z: number, wx: number, wz: number, conn: () => number): void {
  const d = defs[v >> 4];
  if (d.waterlogged) fluid(transBuf, defs[B.water], B.water << 4, i, x, y, z);
  switch (d.shape) {
    case 'cube': cube(d.translucent ? transBuf : solidBuf, d, v, i, x, y, z, wx, wz); break;
    case 'cross': case 'crop': cross(solidBuf, d, v, i, x, y, z, wx, wz); break;
    case 'boxes': boxes(solidBuf, d, v, i, x, y, z, d.connects ? conn() : 0); if (v >> 4 === B.campfire && v & 4) cross(solidBuf, defs[B.fire], B.fire << 4, i, x, y, z, wx, wz); break;
    case 'torch': torch(solidBuf, v, i, x, y, z); break;
    case 'fluid': fluid(v >> 4 === B.water ? transBuf : solidBuf, d, v, i, x, y, z); break;
    default:
  }
}

export function meshChunk(world: World, c: Chunk): { solid: MeshData | null; trans: MeshData | null } {
  // Fill padded arrays: border below is "opaque", above is open sky.
  pb.fill(0); pl.fill(0xf0);
  for (let i = 0; i < SY; i++) { pb[i] = B.bedrock << 4; pl[i] = 0; }
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const n = dx === 0 && dz === 0 ? c : world.chunk(c.cx + dx, c.cz + dz);
    if (!n) continue;
    const x0 = dx < 0 ? 15 : 0, x1 = dx > 0 ? 0 : 15, z0 = dz < 0 ? 15 : 0, z1 = dz > 0 ? 0 : 15;
    const xs = dx === 0 ? 0 : x0, xe = dx === 0 ? 15 : x1, zs = dz === 0 ? 0 : z0, ze = dz === 0 ? 15 : z1;
    for (let y = 0; y < H; y++) for (let z = zs; z <= ze; z++) {
      const src = (y << 8) | (z << 4), dst = (y + 1) * SY + (z + dz * 16 + 1) * SZ + dx * 16 + 1;
      for (let x = xs; x <= xe; x++) { pb[dst + x] = n.blocks[src | x]; pl[dst + x] = n.light[src | x]; }
    }
  }
  solidBuf.reset(); transBuf.reset();
  tints = c.tint; tintStride = 9;
  const ox = c.cx * 16, oz = c.cz * 16;
  for (let y = 0; y < H; y++) for (let z = 0; z < 16; z++) {
    let i = (y + 1) * SY + (z + 1) * SZ + 1;
    for (let x = 0; x < 16; x++, i++) {
      const v = pb[i];
      if (v === 0) continue;
      setTint(defs[v >> 4], z * 16 + x);
      emit(v, i, x, y, z, ox + x, oz + z, () => world.conn(ox + x, y, oz + z));
    }
  }
  return { solid: solidBuf.take(), trans: transBuf.take() };
}

/** A lone block centred on the origin (items in hand, drops, falling sand, break overlay). */
export function meshSingle(v: number, conn = 0, neighbour = 0): MeshData | null {
  pb.fill(0); pl.fill(0xf0);
  const i = 2 * SY + 2 * SZ + 2;
  pb[i] = v;
  if (neighbour) for (const o of OFF) pb[i + o] = neighbour;
  solidBuf.reset(); transBuf.reset();
  tints = DEFAULT_TINT; tintStride = 0;
  setTint(defs[v >> 4], 0);
  emit(v, i, -0.5, -0.5, -0.5, 0, 0, () => conn);
  return solidBuf.take() ?? transBuf.take();
}
