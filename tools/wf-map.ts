/** Windfall: a shaded relief map of the island, to judge the land without a browser. tsx tools/wf-map.ts out.jpg */
import sharp from 'sharp';
import { acres, alpine, amber, buildIsland, canyon, DISTRICTS, ground, HALF, heath, marsh, roadDist, woods } from '../client/src/windfall/sim/island';
const n = 1080, px = Buffer.alloc(n * n * 3), k = (HALF * 2) / n;
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
let top = 0;
for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
  const x = i * k - HALF, z = j * k - HALF, y = ground(x, z), gx = ground(x + 2, z) - ground(x - 2, z), gz = ground(x, z + 2) - ground(x, z - 2), sl = Math.hypot(gx, gz) / 4;
  top = Math.max(top, y);
  let c = mix([176, 160, 84], [98, 122, 58], woods(x, z));
  c = mix(c, [186, 96, 58], canyon(x, z)); c = mix(c, [96, 104, 66], marsh(x, z)); c = mix(c, [120, 128, 104], alpine(x, z) * 0.8);
  c = mix(c, [206, 176, 78], acres(x, z)); c = mix(c, [142, 92, 128], heath(x, z) * 0.8); c = mix(c, [186, 102, 46], amber(x, z) * 0.7);
  if (y < 3) c = mix(c, [230, 206, 150], 0.8);
  c = mix(c, [128, 116, 104], Math.min(1, Math.max(0, sl - 0.5) * 2.5));
  if (y > 78 && sl < 1.3) c = [240, 244, 248];
  if (roadDist(x, z) < 4) c = [214, 190, 150];
  const light = Math.max(0.35, Math.min(1.35, 1 - (gx * 0.7 + gz * 0.5) * 0.13));
  if (y < 0) c = mix([58, 150, 152], [24, 92, 110], Math.min(1, -y / 9)); else c = c.map((v) => v * light);
  for (let q = 0; q < 3; q++) px[(j * n + i) * 3 + q] = Math.max(0, Math.min(255, c[q]!));
}
const isl = buildIsland(); const dot = (x: number, z: number, r: number, c: number[]) => { const a = Math.round((x + HALF) / k), b = Math.round((z + HALF) / k); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (a + i >= 0 && b + j >= 0 && a + i < n && b + j < n) for (let q = 0; q < 3; q++) px[((b + j) * n + a + i) * 3 + q] = c[q]!; };
for (const s of isl.solids) if (s.kind === 'tree') dot(s.x0, s.z0, 0, [[190, 120, 40], [176, 60, 44], [58, 84, 34], [30, 64, 50], [170, 170, 90], [110, 84, 60], [120, 130, 40]][s.tint]!);
  else if (s.kind === 'slab') for (let x = s.x0; x < s.x1; x += k) for (let z = s.z0; z < s.z1; z += k) dot(x, z, 0, [92, 62, 56]);
const svg = `<svg width="${n}" height="${n}">${DISTRICTS.map((d) => `<text x="${(d.x + HALF) / k}" y="${(d.z + HALF) / k - 46}" font-family="Georgia" font-weight="700" font-size="17" text-anchor="middle" fill="#fff" stroke="#222" stroke-width="3" paint-order="stroke">${d.name}</text>`).join('')}</svg>`;
await sharp(px, { raw: { width: n, height: n, channels: 3 } }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 90 }).toFile(process.argv[2]!);
console.log('highest', top.toFixed(0), 'm');
