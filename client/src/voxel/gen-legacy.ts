/**
 * Terrain generator: a pure function of (seed, chunk) so it can run in workers and in node tests.
 * Climate → biome, spline-ish continental heights, rivers, interpolated 3D cave noise, ore veins,
 * trees that cross chunk borders, plants and snow cover.
 */
import { Noise, hashI, hash01, rng, clamp, lerp, smooth } from './noise';
import { B, mk } from './blocks';

export const H = 128, SEA = 62, CHUNK = 16, VOL = CHUNK * CHUNK * H;
export const BIOMES = ['Plains', 'Forest', 'Birch Forest', 'Taiga', 'Snowy Plains', 'Snowy Taiga', 'Desert', 'Savanna', 'Swamp', 'Badlands', 'Mountains', 'Ocean', 'River', 'Beach'] as const;
export type BiomeName = (typeof BIOMES)[number];
const [PLAINS, FOREST, BIRCH, TAIGA, SNOWY, SNOWY_TAIGA, DESERT, SAVANNA, SWAMP, BADLANDS, MOUNTAINS, OCEAN, RIVER, BEACH] = BIOMES.map((_, i) => i);
export const DRY = new Set([DESERT, SAVANNA, BADLANDS]);
export const COLD = new Set([SNOWY, SNOWY_TAIGA]);

export type Column = { h: number; biome: number; temp: number; wet: number; mount: number };
export type ChunkData = { blocks: Uint16Array; biome: Uint8Array; tint: Uint8Array };

const rgb = (c: number): [number, number, number] => [c >> 16, (c >> 8) & 255, c & 255];
function climateColor(temp: number, wet: number, cold: number, dry: number, lush: number): [number, number, number] {
  const t = clamp(temp, 0, 1), w = clamp(wet, 0, 1) * t, a = rgb(cold), b = rgb(dry), c = rgb(lush);
  return [0, 1, 2].map((i) => Math.round(a[i] * (1 - t) + b[i] * (t - w) + c[i] * w)) as [number, number, number];
}

export class Generator {
  readonly seed: number;
  private n: Noise; private n2: Noise; private n3: Noise;
  private cols = new Map<number, Column>();
  constructor(seed: number) { this.seed = seed; this.n = new Noise(seed); this.n2 = new Noise(seed ^ 0x5bd1e995); this.n3 = new Noise(seed ^ 0x27d4eb2f); }

  column(x: number, z: number): Column {
    const key = (x & 0xfffff) * 1048576 + (z & 0xfffff);
    let c = this.cols.get(key);
    if (c) return c;
    const n = this.n, m = this.n2;
    const cont = n.fbm2(x * 0.0019, z * 0.0019, 5) * 1.35 + 0.12;
    const ero = m.fbm2(x * 0.0031 + 500, z * 0.0031 - 300, 3) * 1.3;
    const ridge = 1 - Math.abs(m.fbm2(x * 0.0065 - 900, z * 0.0065 + 200, 4)) * 2.2;
    const temp = clamp(0.5 + n.fbm2(x * 0.0011 + 4000, z * 0.0011 - 2500, 3) * 1.05 + n.n2(x * 0.02, z * 0.02) * 0.015, 0, 1);
    const wet = clamp(0.5 + m.fbm2(x * 0.0015 - 7000, z * 0.0015 + 1200, 3) * 1.05 + n.n2(x * 0.02 + 90, z * 0.02) * 0.015, 0, 1);
    let h: number;
    const land = smooth(-0.16, -0.02, cont);
    if (cont < -0.12) h = lerp(60.5, 36, smooth(-0.12, -0.5, cont));
    else h = 63.2 + smooth(-0.12, 0.02, cont) * 3 + Math.max(0, cont) * 13;
    const mount = smooth(0.08, 0.42, cont) * smooth(0.12, -0.3, ero);
    h += mount * (14 + Math.max(0, ridge) * 36);
    h += n.fbm2(x * 0.011, z * 0.011, 4) * (4 + mount * 9 + (1 - land) * 3) + m.n2(x * 0.045, z * 0.045) * 1.2 * land;
    const hot = temp > 0.7, swampy = !hot && temp > 0.42 && wet > 0.7 && mount < 0.05 && cont > -0.08 && cont < 0.3;
    if (swampy) h = lerp(h, 61.6 + n.n2(x * 0.06, z * 0.06) * 1.9, 0.85);
    const rv = Math.abs(n.n2(x * 0.0042 + 77, z * 0.0042 - 33) + m.n2(x * 0.012, z * 0.012) * 0.12);
    const river = cont > -0.12 ? smooth(0.05, 0.008, rv) * (1 - Math.min(1, mount * 1.4)) : 0;
    h = lerp(h, 57.5, river);
    h = clamp(Math.floor(h), 8, H - 8);
    let biome: number;
    if (cont < -0.12 && h < SEA) biome = OCEAN;
    else if (river > 0.55 && h < SEA) biome = RIVER;
    else if (h <= SEA + 1 && cont < -0.03 && !swampy) biome = BEACH;
    else if (mount > 0.42) biome = MOUNTAINS;
    else if (temp < 0.27) biome = wet > 0.5 ? SNOWY_TAIGA : SNOWY;
    else if (temp < 0.42) biome = wet > 0.42 ? TAIGA : PLAINS;
    else if (hot) biome = wet < 0.24 ? BADLANDS : wet < 0.52 ? DESERT : SAVANNA;
    else if (swampy) biome = SWAMP;
    else biome = wet > 0.56 ? FOREST : wet > 0.45 ? BIRCH : PLAINS;
    c = { h, biome, temp, wet, mount };
    if (this.cols.size > 60000) this.cols.clear();
    this.cols.set(key, c);
    return c;
  }
  biomeName(x: number, z: number): BiomeName { return BIOMES[this.column(Math.floor(x), Math.floor(z)).biome]; }

  /** Top / filler block for a column at depth `d` below its surface. */
  private surface(c: Column, x: number, y: number, z: number): number {
    const d = c.h - y, under = c.h < SEA, s = this.seed;
    if (c.biome === BADLANDS && d < 14 && !under) {
      if (d === 0) return mk(B.red_sand);
      const band = hashI(0, y, 0, s) % 9;
      return mk(B.terracotta, band < 7 ? band : 0);
    }
    if (c.biome === DESERT || c.biome === BEACH) return d < 4 ? mk(B.sand) : d < 8 ? mk(B.sandstone) : mk(B.stone);
    if (c.biome === MOUNTAINS) {
      const rocky = c.h > 90 + this.n.n2(x * 0.05, z * 0.05) * 6;
      if (c.h > 106 + this.n.n2(x * 0.07 + 9, z * 0.07) * 5 && d < 2) return mk(B.snow_block);
      if (rocky) return mk(B.stone);
    }
    if (under) {
      const p = this.n.n2(x * 0.06 + 300, z * 0.06 - 300);
      if (d < 3) return c.biome === SWAMP ? mk(p > 0.25 ? B.clay : B.dirt) : p > 0.42 && SEA - c.h < 6 ? mk(B.clay) : p < -0.3 || SEA - c.h > 12 ? mk(B.gravel) : mk(B.sand);
      return mk(B.stone);
    }
    if (d === 0) return mk(B.grass);
    return d < 4 ? mk(B.dirt) : mk(B.stone);
  }

  generate(cx: number, cz: number): ChunkData {
    const blocks = new Uint16Array(VOL), biome = new Uint8Array(256), tint = new Uint8Array(256 * 9), seed = this.seed;
    const ox = cx * 16, oz = cz * 16, PAD = 4, W = 16 + PAD * 2;
    const cols: Column[] = new Array(W * W);
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) cols[z * W + x] = this.column(ox + x - PAD, oz + z - PAD);
    const col = (x: number, z: number): Column => cols[(z + PAD) * W + x + PAD];
    const put = (x: number, y: number, z: number, v: number): void => { if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < H) blocks[(y << 8) | (z << 4) | x] = v; };
    const get = (x: number, y: number, z: number): number => (x >= 0 && x < 16 && z >= 0 && z < 16 && y >= 0 && y < H ? blocks[(y << 8) | (z << 4) | x] : 0);

    // Cave density lattice (4-block spacing, world-aligned so neighbouring chunks agree).
    const LX = W / 4 + 1, LY = H / 4 + 1, lat = new Float32Array(LX * LX * LY * 3), nn = this.n3, n = this.n;
    for (let j = 0; j < LY; j++) for (let k = 0; k < LX; k++) for (let i = 0; i < LX; i++) {
      const wx = ox - PAD + i * 4, wy = j * 4, wz = oz - PAD + k * 4, o = ((j * LX + k) * LX + i) * 3;
      lat[o] = nn.n3(wx * 0.017, wy * 0.026, wz * 0.017);
      lat[o + 1] = nn.n3(wx * 0.017 + 100, wy * 0.026 + 50, wz * 0.017 - 70);
      lat[o + 2] = n.n3(wx * 0.011 - 40, wy * 0.019, wz * 0.011 + 40) + n.n3(wx * 0.05, wy * 0.05, wz * 0.05) * 0.18;
    }
    const tri = (x: number, y: number, z: number, ch: number): number => {
      const fx = (x + PAD) / 4, fy = y / 4, fz = (z + PAD) / 4, i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), tx = fx - i, ty = fy - j, tz = fz - k;
      const at = (a: number, b: number, c: number): number => lat[(((j + b) * LX + k + c) * LX + i + a) * 3 + ch];
      const l = (a: number, b: number, t: number): number => a + (b - a) * t;
      return l(l(l(at(0, 0, 0), at(1, 0, 0), tx), l(at(0, 0, 1), at(1, 0, 1), tx), tz), l(l(at(0, 1, 0), at(1, 1, 0), tx), l(at(0, 1, 1), at(1, 1, 1), tx), tz), ty);
    };
    const carved = (x: number, y: number, z: number): boolean => {
      if (y < 5 || y > 118) return false;
      const c = col(x, z);
      if (y > c.h) return false;
      if (c.h <= SEA + 1 && y > c.h - 7) return false; // never drain oceans, rivers or swamps
      const a = tri(x, y, z, 0), b = tri(x, y, z, 1), width = 0.0052 + (y < 40 ? 0.0025 : 0) - (y > c.h - 4 ? 0.002 : 0);
      if (a * a + b * b < width) return true;
      return y < 56 && tri(x, y, z, 2) > 0.5 + Math.max(0, y - 40) * 0.012;
    };

    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const c = col(x, z), wx = ox + x, wz = oz + z, ci = z * 16 + x;
      biome[ci] = c.biome;
      const swamp = c.biome === SWAMP, bad = c.biome === BADLANDS;
      const g = swamp ? rgb(0x6a7039) : bad ? rgb(0x90814d) : climateColor(c.temp, c.wet, 0x80b497, 0xbfb755, 0x59c93c);
      const f = swamp ? rgb(0x6a7039) : bad ? rgb(0x9e814d) : climateColor(c.temp, c.wet, 0x60a17b, 0xaea42a, 0x30bb0b);
      const w = swamp ? rgb(0x617b64) : c.temp < 0.27 ? rgb(0x3d57d6) : c.temp > 0.75 ? rgb(0x44aff5) : rgb(0x3f76e4);
      tint.set([...g, ...f, ...w], ci * 9);
      const top = Math.max(c.h, SEA);
      for (let y = 0; y <= top; y++) {
        let v: number;
        if (y === 0 || (y < 5 && hash01(wx, y, wz, seed) < 1 - y * 0.2)) v = mk(B.bedrock);
        else if (y > c.h) v = y === SEA && c.temp < 0.27 ? mk(B.ice) : mk(B.water);
        else if (carved(x, y, z)) v = y <= 10 ? mk(B.lava) : 0;
        else v = this.surface(c, wx, y, wz);
        blocks[(y << 8) | (z << 4) | x] = v;
      }
    }

    // Ore and stone-variety veins from this chunk and its eight neighbours (clipped).
    const VEINS: [number, number, number, number, number][] = [
      [B.dirt, 7, 26, 8, 120], [B.gravel, 6, 26, 8, 120], [B.granite, 5, 30, 8, 90], [B.diorite, 5, 30, 8, 90], [B.andesite, 5, 30, 8, 90],
      [B.coal_ore, 18, 13, 8, 126], [B.iron_ore, 16, 8, 6, 66], [B.gold_ore, 3, 8, 6, 33], [B.redstone_ore, 6, 7, 6, 17], [B.diamond_ore, 2, 6, 6, 16], [B.lapis_ore, 2, 6, 6, 32],
    ];
    const STONE = mk(B.stone);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const r = rng(hashI(cx + dx, 77, cz + dz, seed));
      for (const [id, tries, size, y0, y1] of VEINS) for (let t = 0; t < tries; t++) {
        let x = dx * 16 + r() * 16, y = y0 + r() * (y1 - y0), z = dz * 16 + r() * 16;
        const len = Math.ceil(size * (0.5 + r() * 0.5));
        for (let i = 0; i < len; i++) {
          const bx = Math.floor(x), by = Math.floor(y), bz = Math.floor(z);
          if (bx >= 0 && bx < 16 && bz >= 0 && bz < 16 && by > 0 && by < H && blocks[(by << 8) | (bz << 4) | bx] === STONE) blocks[(by << 8) | (bz << 4) | bx] = mk(id);
          x += (r() - 0.5) * 2.2; y += (r() - 0.5) * 1.8; z += (r() - 0.5) * 2.2;
        }
      }
    }

    // Trees (iterating a padded area so crowns cross chunk borders seamlessly).
    const TREES: Record<number, [number, string]> = {
      [PLAINS]: [0.0012, 'oak'], [FOREST]: [0.05, 'mix'], [BIRCH]: [0.045, 'birch'], [TAIGA]: [0.04, 'spruce'], [SNOWY]: [0.0015, 'spruce'],
      [SNOWY_TAIGA]: [0.035, 'spruce'], [SAVANNA]: [0.005, 'acacia'], [SWAMP]: [0.012, 'oak'], [MOUNTAINS]: [0.004, 'spruce'],
    };
    const leaf = (x: number, y: number, z: number, v: number): void => { const cur = get(x, y, z); if (cur === 0 || (cur >> 4) === B.tall_grass) put(x, y, z, v); };
    for (let z = -PAD; z < 16 + PAD; z++) for (let x = -PAD; x < 16 + PAD; x++) {
      const c = col(x, z), spec = TREES[c.biome], wx = ox + x, wz = oz + z;
      if (!spec || c.h <= SEA || c.h > 104 || hash01(wx, 1, wz, seed) >= spec[0]) continue;
      if (c.biome === MOUNTAINS && c.h > 92) continue;
      if (carved(x, c.h, z) || hash01(wx + 1, 1, wz, seed) < spec[0] || hash01(wx, 1, wz + 1, seed) < spec[0]) continue;
      const r = rng(hashI(wx, 2, wz, seed));
      let kind = spec[1];
      if (kind === 'mix') kind = r() < 0.2 ? 'birch' : 'oak';
      const y0 = c.h + 1;
      if (x >= 0 && x < 16 && z >= 0 && z < 16) put(x, c.h, z, mk(B.dirt));
      if (kind === 'oak' || kind === 'birch') {
        const th = (kind === 'oak' ? 4 : 5) + Math.floor(r() * 3), top = c.h + th, lv = mk(kind === 'oak' ? B.oak_leaves : B.birch_leaves);
        for (let ly = -2; ly <= 1; ly++) {
          const rad = ly < 0 ? 2 : 1;
          for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) {
            if (Math.abs(dx) === rad && Math.abs(dz) === rad && (ly === 1 || r() < 0.5)) continue;
            leaf(x + dx, top + ly, z + dz, lv);
          }
        }
        for (let y = y0; y <= top; y++) put(x, y, z, mk(kind === 'oak' ? B.oak_log : B.birch_log));
      } else if (kind === 'spruce') {
        const th = 6 + Math.floor(r() * 4), top = c.h + th, lv = mk(B.spruce_leaves);
        leaf(x, top + 1, z, lv);
        let rad = 1;
        for (let y = top; y >= y0 + 1 + Math.floor(r() * 2); y--) {
          for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) if (Math.abs(dx) + Math.abs(dz) <= rad + (rad > 1 ? 1 : 0)) leaf(x + dx, y, z + dz, lv);
          rad = rad === 1 ? Math.min(3, 2 + Math.floor((top - y) / 4)) : 1;
        }
        for (let y = y0; y <= top; y++) put(x, y, z, mk(B.spruce_log));
      } else {
        const th = 4 + Math.floor(r() * 2), dir = Math.floor(r() * 4), ddx = [1, -1, 0, 0][dir], ddz = [0, 0, 1, -1][dir];
        let tx = x, tz = z, y = y0;
        for (let i = 0; i < th; i++, y++) { if (i >= th - 2) { tx += ddx; tz += ddz; } put(tx, y, tz, mk(B.acacia_log)); }
        const lv = mk(B.acacia_leaves);
        for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
          const d = Math.abs(dx) + Math.abs(dz);
          if (d <= 4 && Math.max(Math.abs(dx), Math.abs(dz)) <= 3 && !(Math.abs(dx) === 3 && Math.abs(dz) === 3)) leaf(tx + dx, y - 1, tz + dz, lv);
          if (d <= 2) leaf(tx + dx, y, tz + dz, lv);
        }
      }
    }

    // Ground cover.
    const FLOWERS = [B.poppy, B.dandelion, B.cornflower, B.oxeye_daisy, B.allium, B.tulip];
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const c = col(x, z), wx = ox + x, wz = oz + z, y = c.h + 1, r = hash01(wx, 3, wz, seed), r2 = hash01(wx, 4, wz, seed);
      const ground = get(x, c.h, z) >> 4;
      if (c.h < SEA) {
        if (c.biome === SWAMP && get(x, SEA, z) === mk(B.water) && r < 0.07) put(x, SEA + 1, z, mk(B.lily_pad));
        continue;
      }
      if (get(x, y, z) !== 0) continue;
      const wetEdge = c.h === SEA && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => col(x + dx, z + dz).h < SEA);
      if (wetEdge && (ground === B.grass || ground === B.sand || ground === B.dirt) && r < 0.16 && c.temp > 0.3) {
        for (let i = 0; i < 1 + Math.floor(r2 * 3); i++) put(x, y + i, z, mk(B.sugar_cane));
        continue;
      }
      if (ground === B.sand || ground === B.red_sand) {
        if (c.biome === DESERT || c.biome === BADLANDS) {
          if (r < 0.006 && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => col(x + dx, z + dz).h <= c.h)) for (let i = 0; i < 1 + Math.floor(r2 * 3); i++) put(x, y + i, z, mk(B.cactus));
          else if (r < 0.014) put(x, y, z, mk(B.dead_bush));
        }
        continue;
      }
      if (ground !== B.grass) continue;
      const patch = n.n2(wx * 0.045 + 600, wz * 0.045 - 600), fl = n.n2(wx * 0.03 - 200, wz * 0.03 + 900);
      const grassy = c.biome === PLAINS ? 0.2 + patch * 0.25 : c.biome === SAVANNA ? 0.3 : c.biome === FOREST || c.biome === BIRCH ? 0.07 : c.biome === SWAMP ? 0.1 : c.biome === TAIGA ? 0.1 : c.biome === MOUNTAINS ? 0.04 : 0;
      if (COLD.has(c.biome)) continue;
      if (fl > 0.42 && r < (c.biome === PLAINS ? 0.22 : 0.09) && !DRY.has(c.biome)) put(x, y, z, mk(FLOWERS[hashI(Math.floor(wx / 24), 5, Math.floor(wz / 24), seed) % FLOWERS.length]));
      else if (r < grassy) put(x, y, z, mk(c.biome === TAIGA ? B.fern : B.tall_grass));
      else if (r2 < 0.004 && (c.biome === FOREST || c.biome === TAIGA || c.biome === SWAMP)) put(x, y, z, mk(r < 0.5 ? B.red_mushroom : B.brown_mushroom));
      else if (r2 > 0.9992 && hash01(Math.floor(wx / 12), 6, Math.floor(wz / 12), seed) < 0.3) put(x, y, z, mk(B.pumpkin, hashI(wx, 7, wz, seed) & 3));
      else if (c.biome === SAVANNA && r2 < 0.003) put(x, y, z, mk(B.dead_bush));
    }

    // Snow cover on whatever is topmost in cold columns.
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const c = col(x, z);
      if (!(c.temp < 0.27 || (c.biome === MOUNTAINS && c.h > 100))) continue;
      for (let y = Math.min(H - 2, c.h + 14); y >= c.h; y--) {
        const id = get(x, y, z) >> 4;
        if (id === 0) continue;
        if (id !== B.water && id !== B.ice && id !== B.snow_block && id !== B.lava && get(x, y + 1, z) === 0) put(x, y + 1, z, mk(B.snow));
        break;
      }
    }
    return { blocks, biome, tint };
  }

  /** A dry, treeless-enough place to start. */
  findSpawn(): [number, number] {
    for (let r = 0; r < 4000; r += 12) for (let a = 0; a < 8; a++) {
      const x = Math.round(Math.cos(a * 0.785) * r), z = Math.round(Math.sin(a * 0.785) * r), c = this.column(x, z);
      if (c.h > SEA + 1 && c.h < 84 && c.biome !== DESERT && c.biome !== BADLANDS && c.biome !== MOUNTAINS && c.biome !== BEACH) return [x, z];
    }
    return [0, 0];
  }
}
