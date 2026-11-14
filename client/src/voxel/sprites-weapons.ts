/**
 * Crossbow (standby, three pulling stages, loaded), trident, mace, heavy core and breeze rod.
 * Drawn from lines/arcs on a 16×16 grid, then outlined, so the crossbow's draw stages stay consistent.
 */
import { item, HANDLE } from './sprites';

type Grid = string[][];
const blank = (): Grid => Array.from({ length: 16 }, () => Array<string>(16).fill('.'));
function px(g: Grid, x: number, y: number, c: string): void { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < 16 && y >= 0 && y < 16) g[y][x] = c; }
function line(g: Grid, x0: number, y0: number, x1: number, y1: number, c: string | ((i: number, n: number) => string)): void {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) px(g, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, typeof c === 'string' ? c : c(i, n));
}
/** Outline every empty pixel touching paint (except see-through string pixels) with `d`. */
function outline(g: Grid, skip = 's'): string[] {
  const o = g.map((r) => [...r]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (g[y][x] !== '.') continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = g[y + dy]?.[x + dx]; if (c && c !== '.' && !skip.includes(c)) { o[y][x] = 'd'; break; } }
  }
  return o.map((r) => r.join(''));
}

// Crossbow: a two-pixel stock along the diagonal (butt bottom-left), curved limbs across it at the
// top-right with a shadowed underside, and the string drawn back in a V. Pull 0..3 bends the limbs and
// draws the string back; `loaded` lays an arrow along the stock.
const F = [Math.SQRT1_2, -Math.SQRT1_2], P = [Math.SQRT1_2, Math.SQRT1_2];
function crossbow(pull: number, loaded: boolean): string[] {
  const g = blank(), C = [10.6, 5.2];
  for (let k = 0; k < 10; k++) { px(g, 1 + k, 14 - k, k > 1 ? 'H' : 'h'); px(g, 2 + k, 14 - k, 'h'); }
  px(g, 4, 12, 'M'); px(g, 5, 12, 'M');
  const bend = [0, 0.45, 0.9, 1.3][Math.min(3, pull)];
  const limb = (t: number): [number, number] => { const along = 5.7 * t, bow = (1 - t * t) * 1.6 - Math.abs(t) * bend; return [C[0] + P[0] * along + F[0] * bow, C[1] + P[1] * along + F[1] * bow]; };
  const pts = Array.from({ length: 25 }, (_, k) => limb(-1 + k / 12));
  for (let k = 1; k < pts.length; k++) line(g, pts[k - 1][0], pts[k - 1][1] + 1, pts[k][0], pts[k][1] + 1, 'k');
  for (let k = 1; k < pts.length; k++) line(g, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], 'L');
  const back = [0.3, 1.6, 2.7, 3.6][Math.min(3, pull)], nock = [C[0] - F[0] * back, C[1] - F[1] * back + 1];
  for (const tip of [limb(-1), limb(1)]) for (let i = 0; i <= 24; i++) {
    const x = Math.round(tip[0] + (nock[0] - tip[0]) * i / 24), y = Math.round(tip[1] + 1 + (nock[1] - tip[1] - 1) * i / 24);
    if (x >= 0 && x < 16 && y >= 0 && y < 16 && g[y][x] === '.') g[y][x] = 's';
  }
  if (loaded) { line(g, nock[0], nock[1], C[0] + F[0] * 2.6, C[1] + F[1] * 2.6, 'A'); px(g, C[0] + F[0] * 3.3, C[1] + F[1] * 3.3, 'W'); }
  px(g, C[0] + F[0] * 0.2, C[1] + F[1] * 0.2 + 0.5, 'M');
  return outline(g);
}
const CROSSBOW_PAL = { ...HANDLE, d: 0x2a1d0e, H: 0x9a7444, h: 0x6e522c, M: 0xb8b8b8, L: 0x6e5a44, k: 0x3a2c20, s: 0xd8d4c8, A: 0xb0a080, W: 0xe8e8e8 };
item('crossbow', crossbow(0, false), CROSSBOW_PAL);
for (let i = 0; i < 3; i++) item(`crossbow_pulling_${i}`, crossbow(i + 1, false), CROSSBOW_PAL);
item('crossbow_arrow', crossbow(3, true), CROSSBOW_PAL);

// Trident: teal shaft with a crossbar and three prongs.
{
  const g = blank();
  line(g, 1.5, 14.5, 9, 7, (i) => (i % 3 === 2 ? 'm' : 'M'));
  line(g, 7, 5, 11, 9, 'M');
  line(g, 9, 7, 13.5, 2.5, 'M'); px(g, 14, 2, 'W'); px(g, 14, 1, 'W'); px(g, 15, 2, 'W');
  line(g, 7, 5, 10, 2, 'M'); px(g, 10, 1, 'W'); px(g, 11, 1, 'W');
  line(g, 11, 9, 14, 6, 'M'); px(g, 15, 6, 'W'); px(g, 15, 5, 'W');
  px(g, 9, 7, 'k'); px(g, 1, 15, 'k'); px(g, 2, 14, 'k');
  item('trident', outline(g), { d: 0x10302c, M: 0x4fb3a0, m: 0x2f7d70, W: 0xc8fff0, k: 0x2a5048 });
}
// Mace: breeze-rod handle with a dark studded head.
{
  const g = blank();
  line(g, 1.5, 14.5, 8.5, 7.5, (i) => (i % 3 === 0 ? 'b' : 'B'));
  for (let y = 2; y <= 7; y++) for (let x = 8; x <= 13; x++) px(g, x, y, (x === 8 || y === 7) ? 'k' : (x === 9 || y === 2 || x === 13) ? 'K' : 'G');
  for (const [x, y] of [[8, 2], [13, 2], [8, 7], [13, 7]]) px(g, x, y, 'S');
  px(g, 10, 4, 'W'); px(g, 11, 4, 'W'); px(g, 10, 5, 'W');
  item('mace', outline(g), { d: 0x14161a, B: 0xd6e2f2, b: 0x7e94b8, G: 0x5c6068, K: 0x3c4048, k: 0x2a2d33, S: 0x8a9098, W: 0x9aa2ae });
}
// Heavy core: a small dense cube.
{
  const g = blank();
  for (let y = 5; y <= 12; y++) for (let x = 4; x <= 11; x++) px(g, x, y, y === 5 ? 'T' : x === 4 || x === 11 || y === 12 ? 'k' : (x + y) % 3 === 0 ? 'K' : 'G');
  for (let y = 4; y <= 4; y++) for (let x = 5; x <= 10; x++) px(g, x, y, 'T');
  px(g, 7, 8, 'S'); px(g, 8, 8, 'S'); px(g, 7, 9, 'S'); px(g, 8, 9, 'S');
  item('heavy_core', outline(g), { d: 0x101216, T: 0x6a707a, G: 0x4a4e56, K: 0x3a3e46, k: 0x2a2d33, S: 0x8a929e });
}
// Breeze rod: pale banded rod.
{
  const g = blank();
  line(g, 2.5, 13.5, 13.5, 2.5, (i) => (i % 3 === 1 ? 'b' : 'B'));
  px(g, 3, 13, 'W'); px(g, 13, 2, 'W');
  item('breeze_rod', outline(g), { d: 0x2e3a52, B: 0xd8e6f8, b: 0x8aa2cc, W: 0xffffff });
}
