/**
 * Pictures for the Crumple Zone maps, made from CC0 photo scans by Poly Haven (https://polyhaven.com).
 *
 *   node tools/crumple-world.mjs [textures] [skies] [foliage]     (default: all three)
 *
 * - textures → client/public/assets/crumple/world/<name>.webp (1024) + <name>_n.webp (normals, 512)
 * - skies    → client/public/assets/crumple/world/sky-<name>.webp (4096 × 2048) + skies.json (where the sun is)
 * - foliage  → foliage-c.webp (colour, bled past the edges) + foliage-a.webp (coverage): branches, crowns and
 *              grass put together from scanned twigs and leaves, for the cards in render/flora.ts
 *
 * Downloads are cached in $PH_CACHE (default: a folder in the OS temp dir).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';

const OUT = 'client/public/assets/crumple/world';
const CACHE = process.env.PH_CACHE ?? join(tmpdir(), 'polyhaven');
mkdirSync(OUT, { recursive: true });
const what = process.argv.slice(2).filter((a) => !a.includes('='));
const want = (k) => !what.length || what.includes(k);
const only = process.argv.find((a) => a.startsWith('only='))?.slice(5).split(',');

async function get(url, file) {
  const p = join(CACHE, file);
  if (existsSync(p)) return p;
  mkdirSync(dirname(p), { recursive: true });
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': 'asset-fetch/1.0' } });
    if (r.ok) {
      writeFileSync(p, Buffer.from(await r.arrayBuffer()));
      return p;
    }
    await new Promise((q) => setTimeout(q, 800 * (i + 1)));
  }
  throw new Error(`download failed: ${url}`);
}
const files = async (id) => JSON.parse(readFileSync(await get(`https://api.polyhaven.com/files/${id}`, `${id}/files.json`)));

// ------------------------------------------------------------------ surfaces
/** `tint`: made neutral (this much colour kept, this mean brightness), so the map's own paint shows. */
export const TEX = {
  brick: { id: 'brick_wall_09', tint: [0.55, 0.52] },
  brickold: { id: 'brick_wall_001' },
  stucco: { id: 'white_stucco', tint: [0.3, 0.8] },
  siding: { id: 'exterior_wall_cladding_03', tint: [0.2, 0.78] },
  logs: { id: 'wood_plank_wall' },
  boards: { id: 'wood_planks_grey', tint: [0.6, 0.45] },
  stone: { id: 'castle_brick_01', tint: [0.6, 0.5] },
  precast: { id: 'concrete_wall_008', tint: [0.3, 0.6] },
  ribbed: { id: 'box_profile_metal_sheet', tint: [0.0, 0.62] },
  rust: { id: 'rusty_corrugated_iron' },
  claytile: { id: 'clay_roof_tiles_02' },
  slate: { id: 'grey_roof_01', tint: [0.4, 0.42] },
  leafy: { id: 'leafy_grass' },
  meadow: { id: 'aerial_grass_rock' },
  forest: { id: 'brown_mud_leaves_01' },
  snow: { id: 'snow_02' },
  beach: { id: 'aerial_beach_01' },
  redsand: { id: 'red_sand' },
  redrock: { id: 'cracked_red_ground' },
  playa: { id: 'mud_cracked_dry_03' },
  strata: { id: 'cliff_side' },
  crag: { id: 'rock_face_03' },
  limestone: { id: 'marble_cliff_03' },
  furrows: { id: 'farm_furrows' },
  setts: { id: 'cobblestone_floor_08' },
  flags: { id: 'large_square_pattern_01' },
  pavers: { id: 'concrete_pavers_02' },
  pebbles: { id: 'gravel_floor_02' },
};
if (want('textures'))
  await pool(Object.entries(TEX).filter(([n]) => !only || only.includes(n)), 6, async ([name, o]) => {
    const f = await files(o.id);
    const [d, n] = await Promise.all([get(f.Diffuse['2k'].jpg.url, `${o.id}/d2k.jpg`), get(f.nor_gl['1k'].jpg.url, `${o.id}/n1k.jpg`)]);
    let im = sharp(d).resize(1024, 1024);
    if (o.tint) {
      const [sat, mean] = o.tint;
      const { data, info } = await im.removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let s = 0;
      for (let i = 0; i < data.length; i += 3) s += 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
      const k = (mean * 255) / (s / (data.length / 3));
      for (let i = 0; i < data.length; i += 3) {
        const l = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
        for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, k * (l + (data[i + c] - l) * sat)));
      }
      im = sharp(data, { raw: info });
    }
    await im.webp({ quality: 82 }).toFile(`${OUT}/${name}.webp`);
    await sharp(n).resize(512, 512).webp({ quality: 88 }).toFile(`${OUT}/${name}_n.webp`);
    console.log('texture', name);
  });

// ------------------------------------------------------------------ skies
export const SKIES = {
  day: 'kloofendal_48d_partly_cloudy_puresky',
  morning: 'table_mountain_1_puresky',
  golden: 'table_mountain_2_puresky',
  dusk: 'evening_road_01_puresky',
  overcast: 'overcast_soil_puresky',
  winter: 'scythian_tombs_puresky',
};
if (want('skies')) {
  const { HDRLoader } = await import('three/examples/jsm/loaders/HDRLoader.js');
  const { FloatType } = await import('three');
  const meta = {};
  await pool(Object.entries(SKIES), 3, async ([name, id]) => {
    const f = await files(id);
    const [jpg, hdr] = await Promise.all([get(f.tonemapped?.url ?? `https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/${id}.jpg`, `${id}/tm.jpg`), get(f.hdri['1k'].hdr.url, `${id}/1k.hdr`)]);
    await sharp(jpg, { limitInputPixels: false }).resize(4096, 2048, { fit: 'fill' }).webp({ quality: 84 }).toFile(`${OUT}/sky-${name}.webp`);
    const b = readFileSync(hdr);
    const t = new HDRLoader().setDataType(FloatType).parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    let best = 0, at = 0;
    for (let i = 0; i < t.width * t.height; i++) {
      const l = t.data[i * 4] + t.data[i * 4 + 1] + t.data[i * 4 + 2];
      if (l > best) (best = l), (at = i);
    }
    const u = ((at % t.width) + 0.5) / t.width, v = (Math.floor(at / t.width) + 0.5) / t.height;
    // Horizon colour of the picture, just above the skyline.
    const s = await sharp(`${OUT}/sky-${name}.webp`).extract({ left: 0, top: 940, width: 4096, height: 70 }).resize(8, 1).raw().toBuffer();
    meta[name] = { id, sunAz: +(u * 2 * Math.PI).toFixed(4), sunEl: +((0.5 - v) * Math.PI).toFixed(4), horizon: [...Array(8)].map((_, i) => '#' + [0, 1, 2].map((c) => s[i * 3 + c].toString(16).padStart(2, '0')).join('')) };
    console.log('sky', name, JSON.stringify(meta[name]));
  });
  writeFileSync(`${OUT}/skies.json`, JSON.stringify(meta, null, 1));
}

// ------------------------------------------------------------------ foliage
if (want('foliage')) {
  const src = { fir: ['fir_tree_01', 'twig_'], pine: ['pine_tree_01', 'twig_'], leaf: ['island_tree_01', 'leaves_'], heart: ['shrub_03', ''], olive: ['shrub_02', ''], sage: ['shrub_04', ''], blade: ['grass_medium_02', ''], fern: ['fern_02', ''], oval: ['searsia_lucida', ''] };
  const img = {};
  await pool(Object.entries(src), 6, async ([k, [id, pre]]) => {
    const f = await files(id);
    const d = f[`${pre}diff`] ?? f.Diffuse, a = f[`${pre}alpha`] ?? f.Alpha;
    const [df, af] = await Promise.all([get(d['1k'].jpg.url, `${id}/leaf_d.jpg`), get((a['1k'].png ?? a['1k'].jpg).url, `${id}/leaf_a`)]);
    const al = await sharp(af).resize(1024, 1024).greyscale().extractChannel(0).raw().toBuffer();
    for (let i = 0; i < al.length; i++) al[i] = Math.max(0, Math.min(255, (al[i] - 110) * 3.4)); // scans leave a faint halo
    const rgb = await sharp(df).resize(1024, 1024).removeAlpha().raw().toBuffer();
    img[k] = `data:image/png;base64,${(await sharp(rgb, { raw: { width: 1024, height: 1024, channels: 3 } }).joinChannel(al, { raw: { width: 1024, height: 1024, channels: 1 } }).png().toBuffer()).toString('base64')}`;
  });
  const barks = {};
  for (const [k, id] of [['oak', 'bark_brown_02'], ['pine', 'pine_bark'], ['palm', 'palm_tree_bark']]) barks[k] = `data:image/png;base64,${(await sharp(await get((await files(id)).Diffuse['1k'].jpg.url, `${id}/d1k.jpg`)).resize(512, 512).png().toBuffer()).toString('base64')}`;
  const puppeteer = (await import('puppeteer-core')).default;
  const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('page', e.message));
  const png = await page.evaluate(paint, img, barks);
  await browser.close();
  const { data, info } = await sharp(Buffer.from(png.split(',')[1], 'base64')).raw().toBuffer({ resolveWithObject: true });
  const W = info.width, N = W * W;
  const alpha = Buffer.alloc(N), rgb = Buffer.alloc(N * 3);
  // Bleed colour outwards from the leaves, or mipmaps pull in black.
  let acc = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const a = data[i * 4 + 3];
    alpha[i] = a;
    if (a > 40) for (let c = 0; c < 4; c++) acc[i * 4 + c] = c < 3 ? data[i * 4 + c] : 1;
  }
  const solid = acc.slice();
  for (let r = 1; r <= 64; r *= 2) {
    const nx = acc.slice();
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (acc[i * 4 + 3]) continue;
        let n = 0, s = [0, 0, 0];
        for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
          const X = x + dx, Y = y + dy;
          // Stay inside the picture's own cell.
          if (X < 0 || Y < 0 || X >= W || Y >= W || (X >> 9) !== (x >> 9) || (Y >> 9) !== (y >> 9)) continue;
          const j = (Y * W + X) * 4;
          if (acc[j + 3]) n++, (s[0] += acc[j]), (s[1] += acc[j + 1]), (s[2] += acc[j + 2]);
        }
        if (n) nx.set([s[0] / n, s[1] / n, s[2] / n, 1], i * 4);
      }
    acc = nx;
  }
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = solid[i * 4 + 3] ? solid[i * 4 + c] : acc[i * 4 + 3] ? acc[i * 4 + c] : [60, 70, 40][c];
  await sharp(rgb, { raw: { width: W, height: W, channels: 3 } }).webp({ quality: 86 }).toFile(`${OUT}/foliage-c.webp`);
  await sharp(alpha, { raw: { width: W, height: W, channels: 1 } }).webp({ quality: 90 }).toFile(`${OUT}/foliage-a.webp`);
  console.log('foliage');
}

/** Runs in the page. Cells of 512: see UV in render/flora.ts. */
async function paint(src, barks) {
  const load = (u) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
  const I = {}, B = {};
  for (const k in src) I[k] = await load(src[k]);
  for (const k in barks) B[k] = await load(barks[k]);
  const W = 2048, cv = document.createElement('canvas');
  cv.width = cv.height = W;
  const g = cv.getContext('2d');
  let seed = 11;
  const R = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const between = (a, b) => a + (b - a) * R();
  // Sprites in the scans, in 400ths of the picture: x0 y0 x1 y1, then where the stem is.
  const S = {
    fir: [[118, 158, 258, 312, 193, 309], [252, 180, 383, 332, 316, 329], [260, 14, 377, 148, 323, 146]],
    pine: [[12, 12, 90, 178, 55, 174]],
    leaf: [[4, 6, 62, 165, 34, 160], [65, 5, 123, 158, 108, 154], [142, 10, 194, 165, 166, 162], [205, 16, 262, 146, 237, 142], [276, 8, 328, 166, 300, 162], [5, 250, 73, 396, 38, 392], [85, 230, 143, 398, 124, 394], [167, 240, 226, 398, 198, 394]],
    heart: [[20, 14, 106, 118, 66, 114], [124, 46, 206, 142, 172, 138], [10, 122, 125, 258, 72, 254], [184, 150, 238, 230, 212, 222], [190, 240, 301, 372, 246, 364]],
    olive: [[66, 108, 124, 344, 106, 338], [206, 124, 254, 346, 228, 340], [272, 160, 320, 330, 312, 326], [328, 142, 380, 326, 374, 322]],
    sage: [[52, 38, 92, 128, 56, 124], [210, 28, 246, 150, 226, 144], [148, 250, 192, 340, 158, 336], [92, 252, 132, 372, 118, 368], [218, 270, 256, 350, 244, 346]],
    blade: [[8, 6, 48, 388, 18, 384], [50, 58, 112, 390, 64, 386], [138, 90, 166, 292, 150, 288], [262, 62, 334, 360, 276, 354], [352, 6, 392, 392, 370, 388]],
    fern: [[34, 42, 94, 384, 64, 380], [126, 8, 180, 308, 152, 304], [284, 40, 338, 360, 310, 356]],
    oval: [[20, 28, 74, 88, 72, 86], [90, 26, 136, 66, 92, 62], [112, 56, 178, 98, 176, 60], [10, 82, 68, 156, 66, 152], [72, 90, 130, 158, 128, 154], [136, 90, 200, 150, 138, 146]],
  };
  /** Draw a sprite: stem at (x, y), pointing along angle a, `len` pixels long; b = brightness, h = hue turn. */
  const put = (k, i, x, y, a, len, b = 1, h = 0, wide = 1, sat = 1) => {
    const s = S[k][i % S[k].length], f = 1024 / 400;
    const w = (s[2] - s[0]) * f, hh = (s[3] - s[1]) * f, z = len / hh;
    g.save();
    g.translate(x, y);
    g.rotate(a + Math.PI / 2);
    g.scale(z * wide * (R() > 0.5 ? 1 : -1), z);
    g.filter = `brightness(${b.toFixed(2)}) hue-rotate(${h.toFixed(0)}deg) saturate(${sat})`;
    g.drawImage(I[k], s[0] * f, s[1] * f, w, hh, -(s[4] - s[0]) * f, -(s[5] - s[1]) * f, w, hh);
    g.restore();
  };
  const cell = (x, y, w, h, fn) => { g.save(); g.beginPath(); g.rect(x + 3, y + 3, w - 6, h - 6); g.clip(); g.translate(x, y); fn(w, h); g.restore(); };
  const stroke = (pts, w0, w1, col) => {
    g.strokeStyle = col;
    g.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) { g.lineWidth = w0 + (w1 - w0) * (i / pts.length); g.beginPath(); g.moveTo(...pts[i - 1]); g.lineTo(...pts[i]); g.stroke(); }
  };
  // Spruce branch: stem from the left edge to the tip on the right.
  cell(0, 0, 1024, 512, (w, h) => {
    const mid = h / 2;
    for (const layer of [0, 1, 2]) {
      if (layer === 1) stroke([[0, mid], [300, mid + 4], [700, mid - 4], [960, mid]], 13, 3, '#3d2f22');
      for (let x = 20; x < 930; x += layer ? 24 : 17) {
        const t = x / 960, reach = 235 * Math.pow(1 - t, 0.62) * (x < 120 ? 0.55 + x / 270 : 1) + 34;
        for (const s of [-1, 1]) {
          const n = Math.max(1, Math.round(reach / 62));
          const a = s * between(0.7, 1.05);
          for (let q = 0; q < n; q++) {
            const d = (q / n) * reach * 0.8 + R() * 10;
            put('fir', Math.floor(R() * 3), x + Math.cos(a) * d, mid + Math.sin(a) * d, a + (R() - 0.5) * 0.45, between(74, 118) * (1 - 0.3 * t), [0.42, 0.72, 1.02][layer] * between(0.85, 1.15), between(-8, 10));
          }
        }
      }
      put('fir', 1, 890, mid, (R() - 0.5) * 0.3, 122, [0.6, 0.85, 1.1][layer]);
    }
  });
  /** A rounded spray of leaves on forking twigs, dark inside and light outside. */
  const clump = (k, n, len, o = {}) => (w, h) => {
    const c = w / 2, rad = w * (o.r ?? 0.4);
    const twigs = [];
    for (let i = 0; i < (o.twigs ?? 17); i++) {
      const a = i * 2.39996 + R() * 0.4, d = rad * (0.45 + 0.55 * Math.sqrt(R()));
      const e = [c + Math.cos(a) * d, c + Math.sin(a) * d], m = [c + Math.cos(a + 0.3) * d * 0.5, c + Math.sin(a + 0.3) * d * 0.5];
      twigs.push([[c, c], m, e]);
      stroke([[c, c], m, e], 5, 1.5, o.wood ?? '#3a3026');
    }
    for (let layer = 0; layer < 3; layer++)
      for (let i = 0; i < n; i++) {
        const t = twigs[Math.floor(R() * twigs.length)], u = Math.pow(R(), 0.6);
        const [p, q] = u < 0.5 ? [t[0], t[1]] : [t[1], t[2]], f = u < 0.5 ? u * 2 : u * 2 - 1;
        const x = p[0] + (q[0] - p[0]) * f + (R() - 0.5) * 34, y = p[1] + (q[1] - p[1]) * f + (R() - 0.5) * 34;
        const a = Math.atan2(y - c, x - c) + (R() - 0.5) * 2.2;
        const rim = Math.min(1, Math.hypot(x - c, y - c) / rad);
        put(k, Math.floor(R() * 8), x, y, a, len * between(0.75, 1.25), ([0.4, 0.68, 0.98][layer] * between(0.82, 1.18) + 0.12 * rim) * (o.b ?? 1), between(...(o.hue ?? [-8, 8])), o.wide ?? 1, o.sat ?? 1);
      }
  };
  cell(1024, 0, 512, 512, clump('pine', 85, 108, { twigs: 22, r: 0.33, b: 1.35, hue: [-4, 14], sat: 1.15 }));
  cell(1536, 0, 512, 512, clump('leaf', 640, 31, { twigs: 24, r: 0.42, hue: [-2, 18], b: 1.12, sat: 0.9 }));
  cell(0, 512, 512, 512, clump('heart', 640, 24, { twigs: 24, r: 0.42, hue: [0, 22], b: 1.0, sat: 0.85 }));
  cell(512, 512, 512, 512, clump('olive', 460, 44, { twigs: 24, r: 0.4, b: 1.25, hue: [-10, 6], sat: 0.85 }));
  // Palm frond: rib from the left to the tip.
  cell(1024, 512, 1024, 256, (w, h) => {
    const m = h / 2;
    for (const s of [-1, 1])
      for (let x = 60; x < 985; x += 9) {
        const t = x / 1000, len = 128 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.9)) ** 0.6;
        put('blade', x % 2 ? 0 : 4, x, m, s * between(0.78, 1.0) * (1 - 0.35 * t), len * between(0.92, 1.12), between(0.75, 1.2), between(-10, 5), 1.5, 1.1);
      }
    stroke([[0, m], [400, m], [1000, m]], 12, 3, '#6d6a35');
  });
  // Fern, for forest floors.
  cell(1024, 768, 1024, 256, (w, h) => { for (let i = 0; i < 26; i++) { const u = i / 25; put('fern', i, 60 + u * 900 + (R() - 0.5) * 30, h - 4, -Math.PI / 2 + (R() - 0.5) * 1.5, between(150, 235), between(0.6, 1.1), between(-6, 8), 1.25); } });
  cell(0, 1024, 512, 512, clump('sage', 760, 25, { twigs: 26, r: 0.4, b: 1.2, hue: [-6, 8], sat: 0.75 }));
  const tuft = (n, hMin, hMax, b, hue, sat) => (w, h) => {
    for (let layer = 0; layer < 3; layer++)
      for (let i = 0; i < n; i++) {
        const x = w / 2 + (R() - 0.5) * w * 0.56, lean = (x - w / 2) / w;
        put('blade', Math.floor(R() * 5), x, h + 6, -Math.PI / 2 + lean * 1.5 + (R() - 0.5) * 0.5, between(hMin, hMax), [0.6, 0.85, 1.1][layer] * between(0.85, 1.15) * b, hue + between(-6, 6), 0.7, sat);
      }
  };
  cell(512, 1024, 512, 512, tuft(95, 200, 470, 1.05, 4, 1.15));
  cell(1024, 1024, 512, 512, tuft(85, 180, 480, 1.35, -22, 0.8));
  // Cypress and juniper: short sprays all pointing up.
  cell(1536, 1024, 512, 512, (w, h) => {
    for (let layer = 0; layer < 3; layer++)
      for (let i = 0; i < 120; i++) {
        const a = R() * 6.28, d = Math.sqrt(R()) * w * 0.33;
        put('fir', Math.floor(R() * 3), w / 2 + Math.cos(a) * d, h * 0.62 + Math.sin(a) * d * 1.1, -Math.PI / 2 + (R() - 0.5) * 0.9 + Math.cos(a) * 0.3, between(60, 105), [0.4, 0.68, 0.95][layer] * between(0.85, 1.15), between(-4, 12));
      }
  });
  // Bark, and a clipped hedge.
  ['oak', 'pine', 'palm'].forEach((k, i) => g.drawImage(B[k], i * 512, 1536, 512, 512));
  cell(1536, 1536, 512, 512, (w, h) => {
    g.fillStyle = '#1c2412';
    g.fillRect(0, 0, w, h);
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 620; i++) put('oval', Math.floor(R() * 6), R() * w, R() * h, R() * 6.28, between(24, 38), [0.42, 0.62, 0.86][layer] * between(0.8, 1.2), between(4, 26));
  });
  return cv.toDataURL('image/png');
}

async function pool(list, n, fn) {
  const it = list[Symbol.iterator]();
  await Promise.all(Array.from({ length: n }, async () => { for (const x of it) await fn(x); }));
}
