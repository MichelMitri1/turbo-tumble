/** The island: ground height, districts, buildings, trees and loot spots, all from one seed. Three-free. */
import { PROPS, propIndex, rng, type PropName } from './props';
import { stand, type Home, type Lamp } from './place';
import { bandstand, dress, gantry, gatearch, layCity, layTown, pergola } from './towns';
import { layDetails, layWorks, reserve, type Builder } from './works';

/** Half the width of the map: ten squares of 240 m each way. */
export const HALF = 1200;
export const SEA = 0;

export { PROPS, rng, type PropName };

export type Style = 'towers' | 'harbour' | 'village' | 'farm' | 'works' | 'camp' | 'ruin' | 'pit' | 'fair' | 'stilts' | 'mesa' | 'mills' | 'wreck';
export interface District { id: string; name: string; x: number; z: number; r: number; h: number; style: Style }
/** Highrow, the packed high-rise quarter, is the hot drop. */
export const DISTRICTS: District[] = [
  { id: 'highrow', name: 'Highrow', x: 60, z: -70, r: 105, h: 17, style: 'towers' },
  { id: 'ropewalk', name: 'Ropewalk Harbour', x: 740, z: 235, r: 95, h: 5, style: 'harbour' },
  { id: 'marrow', name: 'Marrow Fields', x: -500, z: 400, r: 110, h: 12, style: 'farm' },
  { id: 'cinder', name: 'Cinder Works', x: 400, z: -610, r: 100, h: 15, style: 'works' },
  { id: 'lantern', name: 'Lantern Hill', x: -310, z: -450, r: 85, h: 36, style: 'village' },
  { id: 'saltbox', name: 'Saltbox', x: 150, z: 850, r: 90, h: 9, style: 'village' },
  { id: 'osprey', name: 'Osprey Camp', x: -880, z: -130, r: 70, h: 16, style: 'camp' },
  { id: 'oldchoir', name: 'Old Choir', x: 345, z: -160, r: 62, h: 25, style: 'ruin' },
  { id: 'tinder', name: 'Tinder Bend', x: -235, z: -770, r: 65, h: 10, style: 'camp' },
  { id: 'fennel', name: 'Fennel Row', x: -235, z: 265, r: 68, h: 14, style: 'village' },
  { id: 'quarrel', name: 'Quarrel Pit', x: 690, z: -320, r: 105, h: 30, style: 'pit' },
  { id: 'frostgable', name: 'Frostgable', x: -660, z: -630, r: 72, h: 64, style: 'village' },
  { id: 'pennywheel', name: 'Pennywheel Fair', x: -60, z: 565, r: 85, h: 12, style: 'fair' },
  { id: 'orchard', name: 'Orchard Cross', x: 385, z: 705, r: 85, h: 13, style: 'farm' },
  { id: 'mudlark', name: 'Mudlark', x: -760, z: 150, r: 78, h: 0, style: 'stilts' },
  { id: 'grounding', name: 'The Grounding', x: 825, z: 800, r: 75, h: 13, style: 'wreck' },
  { id: 'sunder', name: 'Sunder Gate', x: 760, z: -690, r: 80, h: 23, style: 'mesa' },
  { id: 'vane', name: 'Vane Ridge', x: 905, z: -70, r: 85, h: 34, style: 'mills' },
  { id: 'tollgate', name: 'Tollgate', x: 170, z: 285, r: 62, h: 11, style: 'village' },
  { id: 'sawyer', name: "Sawyer's Rest", x: -480, z: 820, r: 75, h: 15, style: 'camp' },
];

function hash(x: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number): number {
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, z: number) => noise(x, z) * 0.55 + noise(x * 2.1 + 9, z * 2.1 - 4) * 0.28 + noise(x * 4.3 - 7, z * 4.3 + 3) * 0.17;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Mountain ridges: noise folded into sharp crests. */
const ridge = (x: number, z: number) => { let v = 0, a = 0.55, f = 1; for (let k = 0; k < 4; k++) { const n = 1 - Math.abs(noise(x * f + k * 17, z * f - k * 9) * 2 - 1); v += n * n * a; a *= 0.48; f *= 2.05; } return v; };

export type Zone = 'meadow' | 'woods' | 'alpine' | 'canyon' | 'marsh' | 'farm' | 'coast' | 'heath' | 'amber';
/** Where each kind of country is strongest (0..1). */
const country = (cx: number, cz: number, kx: number, kz: number, full: number, none: number, wob: number, f: number, o: number) => (x: number, z: number) => {
  const d = Math.hypot((x - cx) * kx, (z - cz) * kz);
  if (d > none + wob) return 0;
  return 1 - smooth(full, none, d + wob * (noise(x * f + o, z * f + 60 - o) - 0.5));
};
export const alpine = country(-650, -610, 0.85, 1.05, 170, 345, 60, 0.0085, 0);
export const canyon = country(710, -575, 0.86, 1, 190, 300, 66, 0.011, 30);
export const marsh = country(-765, 150, 0.85, 1.1, 92, 185, 44, 0.016, 9);
export const heath = country(800, 830, 0.85, 1, 170, 290, 60, 0.011, 41);
export const amber = country(-215, 735, 0.62, 1.1, 130, 235, 70, 0.01, 17);
export const acres = country(-500, 420, 0.8, 1, 175, 245, 40, 0.012, 53);
export const woods = (x: number, z: number) => smooth(0.46, 0.62, noise(x * 0.0052 + 71, z * 0.0052 + 23) * 0.7 + noise(x * 0.017, z * 0.017) * 0.3);
export function zoneAt(x: number, z: number): Zone {
  if (alpine(x, z) > 0.45) return 'alpine';
  if (canyon(x, z) > 0.5) return 'canyon';
  if (marsh(x, z) > 0.45) return 'marsh';
  if (acres(x, z) > 0.5) return 'farm';
  if (ground(x, z) < 3.4) return 'coast';
  if (heath(x, z) > 0.45) return 'heath';
  if (amber(x, z) > 0.4) return 'amber';
  return woods(x, z) > 0.5 ? 'woods' : 'meadow';
}

/** Smooth curve through a few points, sampled every few metres. */
function curve(p: number[][], step = 5, loop = false): number[][] {
  const n0 = p.length, out: number[][] = [], at = (i: number) => (loop ? p[((i % n0) + n0) % n0]! : p[Math.max(0, Math.min(n0 - 1, i))]!);
  for (let i = 0; i < (loop ? n0 : n0 - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], n = Math.max(2, Math.round(Math.hypot(c[0]! - b[0]!, c[1]! - b[1]!) / step));
    for (let k = 0; k < n; k++) { const t = k / n, q = (j: number) => 0.5 * (2 * b[j]! + (c[j]! - a[j]!) * t + (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t * t + (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t * t * t); out.push([q(0), q(1)]); }
  }
  if (!loop) out.push(at(n0 - 1));
  return out;
}
/** The coastline: a fjord cut into the north, a wide bay in the east, and a hook of heath closing round it. */
const COAST = curve([[-880, -720], [-660, -950], [-330, -1010], [-150, -935], [-92, -720], [-42, -585], [14, -700], [72, -930], [330, -1040], [640, -985], [860, -820], [1010, -570], [965, -330], [1062, -120], [1025, 110], [890, 285], [655, 330], [512, 440], [545, 590], [715, 668], [925, 640], [1045, 770], [955, 930], [700, 1010], [430, 945], [190, 1030], [-60, 975], [-270, 1060], [-560, 990], [-800, 830], [-930, 570], [-862, 330], [-1010, 130], [-1080, -150], [-965, -430]], 14, true);
/** Rocks and small islands off the shore: x, z, radius. */
export const ISLETS = [[770, 487, 58], [-1035, 770, 66], [1050, -850, 58], [-560, -1075, 40]] as const;
/** The Tarn, and the river that runs from it across the island into the eastern bay. */
export const TARN = { x: -350, z: -160, r: 88 };
export const RIVER = curve([[-350, -160], [-318, -20], [-215, 98], [-100, 158], [30, 222], [170, 285], [300, 352], [420, 426], [560, 470]]);
export const ROADS = [
  [[70, 40], [120, 130], [170, 205], [170, 370], [110, 470], [-10, 545]], [[170, 370], [255, 520], [330, 640], [385, 700]], [[385, 705], [290, 800], [150, 850]], [[150, 850], [60, 720], [-50, 575]],
  [[-45, -90], [-150, -232], [-235, -360], [-310, -450]], [[-310, -450], [-430, -505], [-545, -550], [-660, -630]], [[-660, -630], [-760, -480], [-812, -300], [-880, -130]], [[-880, -130], [-846, 0], [-800, 82]],
  [[-700, 212], [-620, 305], [-500, 400]], [[-500, 400], [-370, 338], [-235, 265]], [[-235, 265], [-140, 246], [-100, 226], [-100, 90], [-60, 10], [-40, -30]], [[-500, 400], [-545, 560], [-505, 700], [-480, 820]],
  [[-480, 820], [-330, 762], [-190, 645], [-70, 570]], [[70, -180], [130, -330], [262, -480], [400, -610]], [[-310, -450], [-296, -620], [-235, -770]], [[400, -610], [560, -700], [760, -690]], [[760, -690], [845, -540], [812, -400], [745, -330]],
  [[600, -290], [462, -225], [345, -160], [240, -110], [165, -70]], [[770, -262], [850, -170], [905, -70]], [[905, -70], [886, 80], [820, 165], [740, 235]], [[740, 235], [600, 160], [470, 50], [392, -60], [345, -160]],
  [[650, 250], [520, 278], [420, 345], [420, 512], [398, 600], [385, 700]], [[385, 705], [530, 786], [680, 832], [825, 800]], [[-880, -130], [-700, -50], [-570, 50], [-430, 160], [-235, 265]],
].map((r) => curve(r));
/** The Short Line, from Marrow Fields to Cinder Works, and its branch down to the harbour. */
export const RAILS = [
  [[-462, 470], [-440, 470], [-410, 470], [-380, 470], [-310, 452], [-235, 374], [-120, 352], [-40, 338], [4, 306], [10, 280], [10, 250], [10, 215], [10, 170], [10, 130], [28, 82], [66, 59], [100, 58], [131, 58], [166, 58], [230, 42], [300, 12], [372, -40], [440, -92], [505, -142], [548, -205], [560, -270], [560, -300], [560, -335], [560, -370], [546, -440], [520, -505], [502, -555], [500, -585], [500, -612], [500, -652]],
  [[131, 58], [166, 58], [225, 62], [300, 66], [370, 98], [430, 156], [490, 200], [550, 214], [585, 215], [618, 215], [650, 215]],
].map((r) => curve(r));
/** Places too small to be on anyone's list but their own. */
export const HAMLETS: Array<{ name: string; x: number; z: number; style: Style }> = [
  { name: 'Nettlebridge', x: -62, z: 92, style: 'village' }, { name: 'Cold Kettle', x: -768, z: -330, style: 'village' }, { name: 'Thrift', x: 478, z: 326, style: 'harbour' }, { name: 'Halfpenny', x: -446, z: 96, style: 'farm' },
  { name: 'Lower Vane', x: 844, z: 74, style: 'mills' }, { name: 'Crumb Street', x: 180, z: 484, style: 'village' }, { name: "Pike's Elbow", x: -268, z: 652, style: 'farm' }, { name: 'Haverly', x: 592, z: 762, style: 'village' }, { name: 'Tallow', x: 318, z: -444, style: 'mesa' },
];
/** Bridges: where a road runs due south over the river. */
const BRIDGES = [[170, 288], [-100, 160], [420, 428]] as const;
/** Crags standing out of the country between towns: x, z, radius, height, and which way the easy path up faces. */
export const CRAGS = [[-560, 60, 62, 34, 2.4], [500, -10, 58, 30, 0.6], [210, -380, 50, 30, 4.2], [-90, -380, 56, 36, 5.2], [560, 130, 44, 24, 3.4], [-690, 640, 58, 32, 5.6], [280, 480, 44, 25, 1.1], [-330, 520, 46, 26, 0.2], [540, 880, 50, 24, 4.8], [960, 700, 40, 26, 2.8], [-960, 40, 40, 24, 0.4], [150, -760, 58, 34, 1.8], [-130, 860, 46, 26, 4.4], [640, 30, 40, 26, 2.2], [-420, 640, 40, 22, 3.6], [260, 120, 38, 22, 5.0]] as const;

/** A coarse grid of distances, so the slow part is worked out once. */
function field(step: number, fn: (x: number, z: number) => number): (x: number, z: number) => number {
  const n = Math.ceil((HALF * 2) / step) + 2, g = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) g[j * n + i] = fn(i * step - HALF, j * step - HALF);
  return (x, z) => {
    const fx = Math.max(0, Math.min(n - 1.001, (x + HALF) / step)), fz = Math.max(0, Math.min(n - 1.001, (z + HALF) / step)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * n + i;
    return (g[k]! * (1 - u) + g[k + 1]! * u) * (1 - v) + (g[k + n]! * (1 - u) + g[k + n + 1]! * u) * v;
  };
}
function nearest(line: number[][], x: number, z: number): number {
  let b = 1e9;
  for (const p of line) { const dx = p[0]! - x, dz = p[1]! - z, d = dx * dx + dz * dz; if (d < b) b = d; }
  return Math.sqrt(b);
}
let shore: ((x: number, z: number) => number) | null = null, stream: ((x: number, z: number) => number) | null = null;
/** Metres in from the shore (negative out at sea). */
export function inland(x: number, z: number): number {
  shore ??= field(16, (x, z) => {
    let inside = false;
    for (let i = 0, j = COAST.length - 1; i < COAST.length; j = i++) { const [ax, az] = COAST[i] as [number, number], [bx, bz] = COAST[j] as [number, number]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside; }
    let d = nearest(COAST, x, z) * (inside ? 1 : -1);
    for (const [a, b, r] of ISLETS) d = Math.max(d, r - Math.hypot(x - a, z - b));
    return d;
  });
  return shore(x, z) + 46 * (fbm(x * 0.011 + 40, z * 0.011 + 40) - 0.5) + 9 * (noise(x * 0.06, z * 0.06 + 5) - 0.5);
}
export function riverDist(x: number, z: number): number {
  stream ??= field(8, (x, z) => Math.min(120, nearest(RIVER, x, z)));
  const lake = Math.hypot((x - TARN.x) * 0.82, z - TARN.z) - TARN.r;
  return Math.min(stream(x, z), lake > 90 ? 120 : Math.max(0, lake + 9 + 44 * (noise(x * 0.018 + 14, z * 0.018) - 0.5) + 14 * (noise(x * 0.07, z * 0.07 + 6) - 0.5)));
}
/** Quarrel Pit: three terraces down to a flat floor, with a haul road on the north-east side. */
function pit(q: number, dx: number, dz: number): number {
  const steps = 9 * (smooth(98, 93, q) + smooth(74, 69, q) + smooth(51, 46, q)), a = Math.atan2(dz, dx) - Math.atan2(-0.42, 1), off = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * q, way = 1 - smooth(7, 15, off);
  return steps + (27 * (1 - smooth(34, 104, q)) - steps) * way * (dx > 0 ? 1 : 0);
}

function rawHeight(x: number, z: number): number {
  const deep = inland(x, z);
  if (deep < -30) return -9;
  // Some of the shore is beach, some of it drops off as cliffs.
  const cliff = smooth(0.5, 0.64, noise(x * 0.0058 + 5, z * 0.0058 - 12)), run = 120 - 92 * cliff;
  const land = smooth(-22, run, deep);
  let h = 7 + 30 * fbm(x * 0.0048 + 11, z * 0.0048 + 5) + 32 * smooth(0.5, 0.85, fbm(x * 0.0031 - 20, z * 0.0031 + 31)) + 3.2 * (fbm(x * 0.03, z * 0.03) - 0.5);
  const he = heath(x, z);
  if (he > 0) h += he * (4 + 9 * ridge(x * 0.012 + 9, z * 0.012));
  const al = alpine(x, z);
  if (al > 0) h += al * (18 + 136 * ridge(x * 0.0056 + 3, z * 0.0056 + 8) * smooth(0, 0.9, al));
  const ca = canyon(x, z);
  if (ca > 0) {
    // Mesas: broad steps with steep faces, cut by dry washes.
    const v = fbm(x * 0.0094 + 7, z * 0.0094 - 3) * 5.4, st = Math.floor(v) + smooth(0.66, 0.98, v - Math.floor(v));
    h += (6 + st * 12 - h) * smooth(0, 0.35, ca);
  }
  const ma = marsh(x, z);
  if (ma > 0) h += (-1.5 + 3.4 * noise(x * 0.045, z * 0.045) + 1.5 * noise(x * 0.11, z * 0.11) - h) * smooth(0, 0.8, ma);
  for (const [cx, cz, r, up, face] of CRAGS) {
    const dx = x - cx, dz = z - cz, q = Math.hypot(dx, dz) * (1 + 0.34 * (noise(x * 0.045, z * 0.045 + cx) - 0.5));
    if (q > r) continue;
    // Bare faces on two shelves, and a grassy way up one side.
    const a = Math.atan2(dz, dx) - face, way = 1 - smooth(0.35, 0.85, Math.abs(Math.atan2(Math.sin(a), Math.cos(a)))), steep = 0.55 * (1 - smooth(0.62, 0.84, q / r)) + 0.45 * (1 - smooth(0.28, 0.44, q / r));
    h += up * (steep + (1 - smooth(0.12, 1, q / r) - steep) * way) * smooth(0, 40, deep);
  }
  return -9 + land * (9 + h);
}

/** Height grid, triangulated the way it is drawn, so the ground you see is exactly the ground you walk on. */
export const STEP = 4;
export const N = (HALF * 2) / STEP + 1;
let grid: Float32Array | null = null;
let paths: Float32Array | null = null;
const profiles: number[][] = [];
/** Height of the track bed at each point of a line. */
export const railProfile = (line: number): number[] => (heights(), profiles[line]!);
export function heights(): Float32Array {
  if (grid) return grid;
  const g = new Float32Array(N * N);
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = i * STEP - HALF, z = j * STEP - HALF;
      let h = rawHeight(x, z);
      if (h > -8.5) {
        for (const d of DISTRICTS) {
          if (d.style === 'stilts') continue;
          const dx = x - d.x, dz = z - d.z, q = Math.hypot(dx, dz);
          if (q > d.r + 70) continue;
          h += (d.h - h) * (1 - smooth(d.r, d.r + 70, q)) * smooth(-8, 12, inland(x, z));
          if (d.style === 'pit') h -= pit(q, dx, dz);
        }
        // The valley first, then the channel cut into its floor. All water on the island is at sea level.
        const q = riverDist(x, z);
        if (q < 95) { h = Math.min(h, 3 + (h - 3) * smooth(16, 95, q) + 0.5 * smooth(10, 40, q)); h += (-3.6 - h) * (1 - smooth(8, 20, q)); }
      }
      g[j * N + i] = h;
    }
  // Roads follow a smoothed line over the ground and level a strip either side.
  const w = new Float32Array(N * N), to = new Float32Array(N * N), near = new Float32Array(N * N).fill(1e9);
  for (const road of ROADS) {
    const y = road.map((p) => g[Math.round((p[1]! + HALF) / STEP) * N + Math.round((p[0]! + HALF) / STEP)]!);
    for (let k = 0; k < 22; k++) for (let i = 1; i < y.length - 1; i++) y[i] = (y[i - 1]! + y[i]! + y[i + 1]!) / 3;
    road.forEach((p, k) => {
      const ci = Math.round((p[0]! + HALF) / STEP), cj = Math.round((p[1]! + HALF) / STEP);
      for (let j = cj - 5; j <= cj + 5; j++) for (let i = ci - 5; i <= ci + 5; i++) {
        const q = Math.hypot(i * STEP - HALF - p[0]!, j * STEP - HALF - p[1]!), at = j * N + i;
        if (q < near[at]!) { near[at] = q; to[at] = y[k]!; w[at] = 1 - smooth(4.5, 17, q); }
      }
    });
  }
  // The railway is graded far more gently, and stays well above the river.
  RAILS.forEach((line, li) => {
    const y = line.map((p) => Math.max(5.6, g[Math.round((p[1]! + HALF) / STEP) * N + Math.round((p[0]! + HALF) / STEP)]!));
    const tie = li ? RAILS[0]!.map((p, k) => [Math.hypot(p[0]! - line[0]![0]!, p[1]! - line[0]![1]!), k] as const).sort((a, b) => a[0] - b[0])[0]![1] : -1;
    for (let k = 0; k < 190; k++) { if (tie >= 0) for (let i = 0; i < 9; i++) y[i] = profiles[0]![tie + i]!; const o = y.slice(); for (let i = 1; i < y.length - 1; i++) y[i] = (o[i - 1]! + o[i]! + o[i + 1]!) / 3; }
    profiles[li] = y;
    line.forEach((p, k) => {
      const ci = Math.round((p[0]! + HALF) / STEP), cj = Math.round((p[1]! + HALF) / STEP);
      for (let j = cj - 7; j <= cj + 7; j++) for (let i = ci - 7; i <= ci + 7; i++) {
        const q = Math.hypot(i * STEP - HALF - p[0]!, j * STEP - HALF - p[1]!), at = j * N + i, v = 1 - smooth(8, 27, q);
        if (q < near[at]! || v > w[at]!) { if (q < near[at]!) near[at] = q; to[at] = w[at]! > 0 && q > 8 ? (to[at]! * w[at]! + y[k]! * v) / (w[at]! + v) : y[k]!; w[at] = Math.max(w[at]!, v); }
      }
    });
  });
  for (let i = 0; i < g.length; i++) if (w[i]! > 0 && g[i]! > 2.2) g[i] = g[i]! + (Math.max(2.4, to[i]!) - g[i]!) * w[i]!;
  paths = near;
  return (grid = g);
}
/** Distance to the nearest road, from the grid. */
export function roadDist(x: number, z: number): number {
  heights();
  return paths![Math.max(0, Math.min(N - 1, Math.round((z + HALF) / STEP))) * N + Math.max(0, Math.min(N - 1, Math.round((x + HALF) / STEP)))]!;
}
export function ground(x: number, z: number): number {
  const g = grid ?? heights();
  const fx = Math.max(0, Math.min(N - 1.001, (x + HALF) / STEP)), fz = Math.max(0, Math.min(N - 1.001, (z + HALF) / STEP));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = g[j * N + i]!, b = g[j * N + i + 1]!, c = g[(j + 1) * N + i]!, d = g[(j + 1) * N + i + 1]!;
  // Same diagonal as the drawn triangles.
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

/** 1–4 climb towards +x, −x, +z, −z; 5–8 are the corners of a hipped roof, climbing away from (−,−), (+,−), (−,+) and (+,+). */
export type Rise = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export interface Solid {
  id: number;
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
  rise: Rise;
  /** 0 timber, 1 brick, 2 copper: what harvesting it gives. */
  mat: 0 | 1 | 2;
  hp: number;
  max: number;
  tint: number;
  kind: 'wall' | 'slab' | 'stair' | 'tree' | 'rock' | 'crate' | 'fence' | 'prop' | 'awning';
  /** Painted surface for boxes: 0 planks, 1 brick, 2 copper, 3 plaster, 4 roof tiles, 5 dressed stone. */
  surf: number;
  /** Which way indoors lies (1 +x, 2 −x, 3 +z, 4 −z), 5 for floors between rooms; for props, quarter turns. */
  inn: number;
  /** Rooms: which way a wall or floor is thin (1 x, 2 up, 3 z), how it is finished on each face, and how high its floor is. */
  ax?: 0 | 1 | 2 | 3; fa?: number; fb?: number; fy?: number;
  /** Props: a colour of their own, and whether they stand indoors. */
  dye?: number; room?: boolean;
}
/** Trim with no collision, hung on a solid: it goes when the solid goes. */
export interface Decor { k: string; x: number; y: number; z: number; rot: number; s: number; on: number; tint?: number; /** Leaning up along its own +x. */ tilt?: number; sy?: number; /** Hangs indoors. */ in?: boolean }
export interface Spot { x: number; y: number; z: number; chest: boolean }
/** Part of a building's outline, drawn instead of it from far off. `foot`: the ground it covers. */
export interface Shell { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; rise: Rise; tint: number; surf: number; foot: boolean }
/** A cable on towers: each point is where it rests, and the tower holding it. */
export interface Rope { kind: 'bucket' | 'gondola'; pts: Array<[number, number, number, number]> }
/** Things that move but never get in the way. */
export interface Life { k: 'sheep' | 'hen' | 'gull' | 'boat' | 'buoy' | 'balloon'; x: number; z: number; v: number }
export interface Island { solids: Solid[]; spots: Spot[]; decor: Decor[]; shells: Shell[]; lamps: Lamp[]; homes: Home[]; wires: Builder['wires']; ropes: Rope[]; life: Life[]; bunting: Array<[number, number, number, number, number, number]> }

/** What stands about in the squares and yards of each kind of town. */
const COMMON: PropName[] = ['barrels', 'pile', 'bench', 'streetlamp', 'cart', 'logs', 'postbox', 'trike', 'streetlamp'];
const CLUTTER: Partial<Record<Style, PropName[]>> = {
  harbour: ['pile', 'pile', 'barrels', 'barrels', 'skiff', 'winch', 'stall', 'streetlamp', 'streetlamp', 'cart', 'bench', 'trike', 'postbox', 'logs'],
  fair: ['stall', 'stall', 'bench', 'bench', 'streetlamp', 'streetlamp', 'streetlamp', 'barrels', 'trike', 'clock', 'postbox', 'table', 'pile', 'tent'],
  works: ['pile', 'pile', 'barrels', 'cart', 'cart', 'winch', 'streetlamp', 'streetlamp', 'tank', 'logs', 'steamshovel', 'barrels', 'trike'],
};

let made: Island | null = null;
/** The island is the same in every match, so it is only worked out once. */
export const buildIsland = (): Island => (made ??= layIsland(7));
export function layIsland(seed: number): Island {
  const r = rng(seed);
  const solids: Solid[] = [];
  const spots: Spot[] = [], decor: Decor[] = [], shells: Shell[] = [];
  const add = (kind: Solid['kind'], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: 0 | 1 | 2, hp: number, tint: number, rise: Rise = 0, surf: number = mat, inn = 0): number => solids.push({ id: solids.length, x0, y0, z0, x1, y1, z1, rise, mat, hp, max: hp, tint, kind, surf, inn }) - 1;
  const trim = (k: string, x: number, y: number, z: number, rot: number, on: number, sx = 1, tint?: number) => { decor.push({ k, x, y, z, rot, s: sx, on, tint }); };
  const prop = (name: PropName, x: number, z: number, quarter = 0, y = ground(x, z)): number => {
    const i = PROPS.findIndex((p) => p[0] === name), [, a, b, h, mat] = PROPS[i]!, w = quarter % 2 ? b : a, d = quarter % 2 ? a : b;
    return add('prop', x - w, y - 0.05, z - d, x + w, y + h, z + d, mat, name === 'streetlamp' || name === 'signal' || name === 'clock' || name === 'postbox' ? 60 : h > 6 ? 900 : 110, i, 0, 0, quarter);
  };
  // Ground already taken, kept in 24 m squares so asking is quick.
  const taken = new Map<number, Array<[number, number, number, number]>>(), square = (x: number, z: number, w: number, d: number, fn: (l: number) => boolean) => { for (let i = Math.floor((x - w / 2) / 24); i <= Math.floor((x + w / 2) / 24); i++) for (let j = Math.floor((z - d / 2) / 24); j <= Math.floor((z + d / 2) / 24); j++) if (!fn((i + 100) * 256 + j + 100)) return false; return true; };
  const used = { push: (...all: Array<[number, number, number, number]>) => { for (const o of all) square(...o, (k) => { const l = taken.get(k); if (l) l.push(o); else taken.set(k, [o]); return true; }); } };
  const free = (x: number, z: number, w: number, d: number, gap: number) => square(x, z, w + gap * 2, d + gap * 2, (k) => (taken.get(k) ?? []).every(([a, b, c, e]) => Math.abs(x - a) > (w + c) / 2 + gap || Math.abs(z - b) > (d + e) / 2 + gap));
  const homes: Home[] = [], wires: Builder['wires'] = [], ropes: Rope[] = [], life: Life[] = [], bunting: Island['bunting'] = [];

  const lamps: Lamp[] = [], site = { r, solids, decor, spots, shells, lamps, ground };
  const house: Builder['house'] = (plan, x, z, turn, style, lot = {}) => { const h = stand(site, plan, x, z, turn, style, lot); used.push([x, z, h.w + 1.2, h.d + 1.2]); for (const [gx, gz, q] of h.gates) { const [ox, oz] = [[0, -1], [0, 1], [-1, 0], [1, 0]][q] as [number, number]; used.push([gx + ox * 1.7, gz + oz * 1.7, 2.4, 2.4]); } if (lot.lift === undefined && !lot.ruin) homes.push(h); return h; };

  const b: Builder = { r, add, trim, prop, house, bunting, size: (n) => { const p = PROPS[propIndex(n)]!; return [p[1], p[2]]; }, known: (n) => propIndex(n as PropName) !== undefined, use: (x, z, w, d) => used.push([x, z, w, d]), free, spots, wires, ropes, life, homes };
  reserve(b);
  const level = (x: number, z: number, q: number) => { let lo = 1e9, hi = -1e9; for (const [a, b] of [[0, 0], [q, q], [-q, q], [q, -q], [-q, -q]] as const) { const y = ground(x + a, z + b); lo = Math.min(lo, y); hi = Math.max(hi, y); } return hi - lo; };
  /** The nearest bit of road, and which way an arch over it should stand. */
  const arch = (x: number, z: number): [number, number, boolean] => { let best = ROADS[0]![0]!, bd = 1e9, along = true; for (const road of ROADS) for (let k = 1; k < road.length; k++) { const p = road[k]!, q = road[k - 1]!, l = Math.hypot(p[0]! - x, p[1]! - z); if (l < bd) { bd = l; best = p; along = Math.abs(p[1]! - q[1]!) > Math.abs(p[0]! - q[0]!); } } return [best[0]!, best[1]!, along]; };
  for (const d of DISTRICTS) {
    if (d.style === 'towers') {
      layCity(b, d);
      continue;
    }
    const at = (n: PropName, ox: number, oz: number, q = 0, room = 5) => { prop(n, d.x + ox, d.z + oz, q); used.push([d.x + ox, d.z + oz, room, room]); };
    const chest = (ox: number, y: number, oz: number, sure = true) => spots.push({ x: d.x + ox, y, z: d.z + oz, chest: sure || r() < 0.3 });
    if (d.style === 'stilts') {
      // Houses over the water, each on its own deck, joined by boardwalks.
      const deck = 2.5, plank = (x0: number, z0: number, x1: number, z1: number) => {
        add('slab', x0, deck - 0.28, z0, x1, deck, z1, 0, 420, 0xa58a6c, 0, 0);
        for (const px of [x0 + 0.3, x1 - 0.3]) for (const pz of [z0 + 0.3, z1 - 0.3]) add('fence', px - 0.17, Math.min(ground(px, pz), 0) - 2, pz - 0.17, px + 0.17, deck - 0.28, pz + 0.17, 0, 300, 0x6b5138, 0, 0);
      };
      const cells = new Set<string>();
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if (Math.hypot(i, j) < 2.3 && (r() < 0.86 || (!i && !j))) cells.add(`${i},${j}`);
      for (const c of cells) {
        const [i, j] = c.split(',').map(Number) as [number, number], x = d.x + i * 25, z = d.z + j * 23, plan = (['stiltcot', 'stiltduo', 'stiltcot', 'shed', 'boathouse', 'stiltcot'] as const)[Math.abs(i * 3 + j * 2 + 9) % 6]!;
        plank(x - 7.4, z - 6.5, x + 7.4, z + 6.5);
        if (i || j) { house(plan, x, plan === 'stiltduo' ? z : z - 1.2, 0, 'stilts', { lift: deck + 0.08, ...(plan === 'shed' ? { skin: 'shack' as const } : {}) }); prop((['pots', 'fishcrates', 'barrels', 'crategroup'] as const)[Math.abs(i + j * 2) % 4]!, x - 6, z + 5.5, 0, deck); } else { prop('stall', x - 3, z - 3, 0, deck); prop('barrels', x + 4, z + 3, 0, deck); chest(0, deck, 2); used.push([x, z, 14, 13]); }
        for (const [di, dj] of [[1, 0], [0, 1]] as const) if (cells.has(`${i + di},${j + dj}`)) { if (di) plank(x + 7.4, z + 3.6, x + 17.6, z + 6.2); else plank(x - 1.4, z + 6.5, x + 1.4, z + 16.5); }
        // Steps down where a boardwalk would lead nowhere.
        if (!cells.has(`${i + 1},${j}`)) add('stair', x + 7.4, Math.max(-1.2, ground(x + 12, z)) - 0.3, z + 3.6, x + 12.4, deck, z + 6.2, 0, 260, 0x8c7458, 2, 0);
        if (!cells.has(`${i},${j - 1}`)) add('stair', x - 1.3, Math.max(-1.2, ground(x, z - 11.5)) - 0.3, z - 11.5, x + 1.3, deck, z - 6.5, 0, 260, 0x8c7458, 3, 0);
        if (r() < 0.6) prop('skiff', x + 9.5, z + 5 * (r() < 0.5 ? 1 : -1), 0, -0.45);
      }
      continue;
    }
    if (d.style === 'fair') {
      at('bigwheel', 0, -40, 0, 14); at('roundabout', 30, 6, 0, 12); at('headframe', -44, -26, 0, 7);
      for (const [ox, oz, c] of [[-32, 12, 0xd2553b], [34, -28, 0x2f7f86], [6, 40, 0xe8a53a]] as const) {
        const y = ground(d.x + ox, d.z + oz), on = add('awning', d.x + ox - 5, y + 4.3, d.z + oz - 5, d.x + ox + 5, y + 4.6, d.z + oz + 5, 0, 240, c);
        trim('bigtop', d.x + ox, y, d.z + oz, r(), on, 1, c);
        add('fence', d.x + ox - 0.16, y, d.z + oz - 0.16, d.x + ox + 0.16, y + 6.6, d.z + oz + 0.16, 0, 200, 0x7a5a40, 0, 0);
        used.push([d.x + ox, d.z + oz, 17, 17]);
        chest(ox + 1.6, y, oz, true); chest(ox - 2, y, oz + 1.5, false);
      }
      for (let k = -3; k <= 3; k++) for (const s of [-1, 1]) if (Math.abs(k) > 0) { at('stall', k * 6.4, s * 7 - 8, s > 0 ? 2 : 0, 4); if (k % 2) { const lx = d.x + k * 6.4 + 3.2, lz = d.z + s * 4 - 8, ly = ground(lx, lz) + 3.3; prop('streetlamp', lx, lz); if (k < 3) bunting.push([lx, ly, lz, lx + 12.8, ground(lx + 12.8, lz) + 3.3, lz]); if (s < 0) bunting.push([lx, ly, lz, lx, ground(lx, lz + 8) + 3.3, lz + 8]); spots.push({ x: d.x + k * 6.4, y: ground(d.x + k * 6.4, d.z - 8), z: d.z - 8 + s * 3, chest: false }); } }
    }
    if (d.style === 'pit') { at('headframe', 4, 2, 0, 9); at('crane', -20, -16, 1, 8); at('crane', 62, 86, 0, 8); at('silo', -14, 24, 0, 5); for (let k = 0; k < 9; k++) { const a = k * 0.7 + 1, q = k % 2 ? 60 : 84; chest(Math.cos(a) * q, ground(d.x + Math.cos(a) * q, d.z + Math.sin(a) * q), Math.sin(a) * q, k % 3 === 0); at(k % 2 ? 'cart' : 'logs', Math.cos(a + 0.12) * q, Math.sin(a + 0.12) * q, k, 4); } }
    if (d.style === 'mills') for (let k = 0; k < 6; k++) at('mill', -62 + k * 25, k % 2 ? 26 : -30, 0, 9);
    if (d.style === 'wreck') {
      // The ferry's sister ship, down in the heather with her keel dug in.
      const y = ground(d.x, d.z) - 1, X = d.x, Z = d.z, box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hp = 900) => add('awning', X + x0, y + y0, Z + z0, X + x1, y + y1, Z + z1, 0, hp, 0xa8432f);
      const hull = box(-3.6, -1, -11.5, 3.6, 2.45, 7.5, 4000); box(-2.4, -1, 7.5, 2.4, 2.6, 11.5); box(-2.5, 2.45, -7, 2.5, 5.16, 4); box(-3.1, 4.94, -7.7, 3.1, 5.16, 4.7); box(-1.7, 5.16, -0.8, 1.7, 7.14, 3.2);
      trim('ferry', X, y, Z, 0, hull);
      add('stair', X + 3.6, y + 0.9, Z - 10.6, X + 8.4, y + 2.45, Z - 8.4, 0, 300, 0x9c7a58, 2, 0); add('stair', X - 3.1, y + 2.45, Z - 11.2, X - 1.4, y + 5.16, Z - 7.7, 0, 300, 0x8c7458, 3, 0);
      chest(0, y + 5.2, -5.5); chest(0, y + 2.6, 9.4); chest(2.9, y + 2.5, -10, false);
      used.push([X, Z, 36, 30]);
      for (const [n, ox, oz, q] of [['logs', 14, 18, 0], ['skiff', -22, 16, 1], ['cart', 21, -14, 0], ['signpost', 12, -22, 0], ['barrels', 9, 14, 0]] as const) at(n, ox, oz, q);
    }
    if (d.id === 'orchard') {
      // Four blocks of fruit trees in straight rows.
      for (const [bx, bz] of [[-46, -44], [44, -48], [-50, 42], [46, 40]] as const) { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const x = d.x + bx + i * 6.5, z = d.z + bz + j * 6.5, y = ground(x, z), h = 4.1 + r() * 0.7; if (roadDist(x, z) > 5) add('tree', x - 0.2, y - 0.4, z - 0.2, x + 0.2, y + h, z + 0.2, 0, 120, 6); } used.push([d.x + bx, d.z + bz, 32, 32]); }
    }
    if (d.style === 'ruin') {
      // The old choir: a roofless abbey church, its cloister, and what the storms left of the village round it.
      house('abbey', d.x - 2, d.z - 18, 0, 'ruin', { skin: 'stone', ruin: true, v: 0, mirror: false }); house('cloister', d.x + 24, d.z - 14, 1, 'ruin', { skin: 'stone', ruin: true, v: 1, mirror: false });
      for (const [plan, ox, oz, q] of [['longhouse', -36, -18, 1], ['chapel', -36, 36, 0], ['cot', -12, 44, 2], ['longhouse', 8, 42, 0], ['toll', 44, 8, 3]] as const) if (free(d.x + ox, d.z + oz, 16, 16, 0.5) && roadDist(d.x + ox, d.z + oz) > 13) house(plan, d.x + ox, d.z + oz, q, 'ruin', { skin: 'stone', ruin: true });
      chest(-2, ground(d.x - 2, d.z - 24) + 0.4, -24); chest(-2, ground(d.x - 2, d.z - 12) + 0.4, -12); chest(24, ground(d.x + 24, d.z - 14) + 0.4, -14);
      for (let k = 0; k < 22; k++) { const x = d.x + (r() - 0.5) * 80, z = d.z + (r() - 0.5) * 80, q = 0.3 + r() * 0.5, y = ground(x, z); if (free(x, z, q * 2, q * 2, 0.3) && roadDist(x, z) > 5) add('rock', x - q, y - 0.2, z - q, x + q, y + q, z + q, 1, 200, 0); }
    }
    if (d.id === 'saltbox') bandstand(b, d.x + 6, d.z + 43);
    if (d.id === 'pennywheel') { bandstand(b, d.x - 34, d.z + 30); gatearch(b, d.x, d.z - 66, true); }
    if (d.id === 'tollgate') gatearch(b, ...arch(d.x, d.z + 44));
    if (d.id === 'sunder') { gatearch(b, ...arch(d.x + 28, d.z + 50)); gatearch(b, d.x - 22, d.z - 62, true); }
    if (d.id === 'cinder') { gantry(b, d.x - 40, d.z + 30, true); gantry(b, d.x + 28, d.z - 52, true); }
    if (d.id === 'ropewalk') { gantry(b, d.x + 70, d.z + 66, false); gantry(b, d.x - 70, d.z + 66, false); }
    if (d.id === 'fennel' || d.id === 'orchard' || d.id === 'lantern') pergola(b, d.x + (d.id === 'lantern' ? 48 : 36), d.z + (d.id === 'orchard' ? -4 : 6));
    layTown(b, d);
    // Miners' huts round the rim, out of the wind.
    if (d.style === 'pit') for (let k = 0, tries = 0; k < 8 && tries < 200; tries++) { const a = r() * 6.283, q = 114 + r() * 16, x = d.x + Math.cos(a) * q, z = d.z + Math.sin(a) * q, plan = (['hut', 'bunkhouse', 'shed', 'hut', 'winding', 'longhouse', 'hut', 'worksoffice'] as const)[k]!; if (!free(x, z, 17, 17, 2) || roadDist(x, z) < 12 || level(x, z, 6) > 2.6) continue; house(plan, x, z, Math.abs(Math.cos(a)) > 0.7 ? (Math.cos(a) > 0 ? 3 : 1) : Math.sin(a) > 0 ? 2 : 0, 'camp', plan === 'longhouse' ? { skin: 'log' } : {}); k++; }
    if (d.style === 'harbour') for (const ox of [-58, -22, 14, 50]) {
      // Piers run out over the bay on posts.
      let z = d.z + 20;
      while (ground(d.x + ox, z) > 1.7 && z < d.z + 200) z += 2;
      for (let k = 0; k < 6; k++) {
        const z0 = z - 6 + k * 8, x = d.x + ox;
        add('slab', x - 2.6, 2.05, z0, x + 2.6, 2.4, z0 + 8, 0, 500, 0xa58a6c, 0, 0);
        for (const s of [-2.4, 2.1]) add('fence', x + s, Math.min(0, ground(x + s, z0 + 4)) - 2, z0 + 3.8, x + s + 0.32, 3.1, z0 + 4.15, 0, 300, 0x6b5138, 0, 0);
        if (k > 1 && r() < 0.6) prop('skiff', x + 4.3 * (r() < 0.5 ? 1 : -1), z0 + 4, 0, -0.45);
        if (k && r() < 0.5) prop('barrels', x + 1.5, z0 + 6, 0, 2.4);
      }
      spots.push({ x: d.x + ox, y: 2.4, z: z + 38, chest: r() < 0.6 }, { x: d.x + ox, y: 2.4, z: z + 16, chest: false });
    }
  }

  // Bridges where the road meets the river: a deck laid from bank to bank on stone piers.
  for (const [bx, bz] of BRIDGES) {
    const deck = 6.4;
    let a = bz, b = bz;
    while (ground(bx, a) < deck - 0.35 && a > bz - 80) a -= 1;
    while (ground(bx, b) < deck - 0.35 && b < bz + 80) b += 1;
    for (let z = a; z < b; z += 8) {
      const e = Math.min(b, z + 8);
      add('slab', bx - 3.6, deck - 0.4, z, bx + 3.6, deck, e, 0, 700, 0xb08a5c, 0, 0);
      for (const s of [-3.6, 3.4]) add('fence', bx + s, deck, z, bx + s + 0.2, deck + 1, e, 0, 160, 0x8c6b45);
      if (z > a) for (const s of [-3, 1.8]) add('wall', bx + s, Math.min(ground(bx + s, z), 0) - 2, z - 0.6, bx + s + 1.2, deck - 0.4, z + 0.6, 1, 900, 0xb8ae98, 0, 5);
    }
    used.push([bx, (a + b) / 2, 12, b - a]);
  }

  layWorks(b);
  for (const d of DISTRICTS) dress(b, d);

  // Homesteads, lookouts, camps and stone rings scattered between the towns, most of them just off a road.
  const slope = (x: number, z: number) => Math.hypot(ground(x + 2, z) - ground(x - 2, z), ground(x, z + 2) - ground(x, z - 2)) / 4;
  /** Which way to turn a house so that it looks at the nearest road. */
  const facing = (x: number, z: number): number => { const q = 5, a = roadDist(x - q, z) - roadDist(x + q, z), c = roadDist(x, z - q) - roadDist(x, z + q); return Math.abs(a) > Math.abs(c) ? (a > 0 ? 1 : 3) : c > 0 ? 0 : 2; };
  const lone: Array<[number, number]> = [], small = (n: PropName, x: number, z: number, q = 0) => { prop(n, x, z, q); used.push([x, z, 3, 3]); }, loot = (x: number, z: number, chest: boolean) => spots.push({ x, y: ground(x, z), z, chest });
  for (let tries = 0; tries < 16000 && lone.length < 96; tries++) {
    let x: number, z: number;
    if (r() < 0.62) { const road = ROADS[Math.floor(r() * ROADS.length)]!, p = road[Math.floor(r() * road.length)]!, a = r() * 6.283, q = 13 + r() * 14; x = p[0]! + Math.cos(a) * q; z = p[1]! + Math.sin(a) * q; }
    else { x = (r() * 2 - 1) * (HALF - 120); z = (r() * 2 - 1) * (HALF - 120); }
    if (ground(x, z) < 4 || riverDist(x, z) < 34 || roadDist(x, z) < 10 || level(x, z, 7) > 2.6) continue;
    if (DISTRICTS.some((d) => Math.hypot(d.x - x, d.z - z) < d.r + 48) || lone.some(([a, b]) => Math.hypot(a - x, b - z) < 78) || HAMLETS.some((h) => Math.hypot(h.x - x, h.z - z) < 74) || !free(x, z, 18, 18, 4)) continue;
    lone.push([x, z]);
    const zone = zoneAt(x, z), k = lone.length % 9;
    if (zone === 'canyon') { house((['casa', 'tower2', 'trading'] as const)[k % 3]!, x, z, k % 4, 'mesa', { skin: 'adobe' }); loot(x + 9.5, z + 3, true); small('pots', x - 9.5, z + 2); }
    else if (k === 0) { house('lookout', x, z, k % 4, 'camp', { skin: 'log' }); loot(x + 6, z, true); small('signpost', x + 8, z + 5); }
    else if (k === 1) { for (const [a, b, q] of [[-3.4, -2, 1], [3.6, -1.6, 1], [0, 4.4, 0]] as const) small('tent', x + a, z + b, q); small('logs', x + 6, z + 5); loot(x, z, true); loot(x - 4, z + 4, false); }
    else if (k === 2) { house((['cot', 'longhouse', 'chapel', 'toll'] as const)[lone.length % 4]!, x, z, lone.length % 2 ? 0 : 1, 'ruin', { skin: 'stone', ruin: true }); loot(x + 1, z + 2, true); }
    else if (k === 3 && zone !== 'alpine') { for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; prop('stones', x + Math.cos(a) * 7.5, z + Math.sin(a) * 7.5, Math.abs(Math.cos(a)) > 0.7 ? 1 : 0); } used.push([x, z, 18, 18]); loot(x, z, true); loot(x + 2.5, z + 1, false); }
    else if (k === 4) { house((['farmhouse', 'barn', 'granary', 'stables'] as const)[lone.length % 4]!, x, z, facing(x, z), 'farm'); small('bale', x + 12, z + 2); small('cart', x - 12, z - 1); small('haystack', x + 12, z + 6); loot(x + 12, z - 4, true); }
    else if (k === 6) { prop('watertower', x, z); used.push([x, z, 5, 5]); prop('steamshovel', x + 8, z + 3, 1); used.push([x + 8, z + 3, 6, 4]); small('pile', x - 5, z + 4); small('barrels', x - 4, z - 4); small('logs', x + 3, z - 6); loot(x - 5.5, z, true); loot(x + 4, z + 6, false); }
    else if (k === 7) { prop('greenhouse', x, z); used.push([x, z, 5, 7]); prop('greenhouse', x + 6.5, z); used.push([x + 6.5, z, 5, 7]); small('hive', x - 5, z - 2); small('hive', x - 5, z + 1); small('well', x + 2, z + 8); loot(x + 3.2, z + 4.6, true); for (const o of [-3, -1, 1, 3]) trim('veg', x + o + 2, ground(x + o + 2, z - 7), z - 7, 0, -1); }
    else if (k === 8) { house((['porch', 'general', 'inn'] as const)[lone.length % 3]!, x, z, facing(x, z), 'harbour'); small('postbox', x + 10, z + 5); small('trike', x - 10, z + 3); loot(x + 10, z - 2, true); }
    else { const plan = zone === 'alpine' ? (['chalet', 'hut', 'lodge'] as const)[lone.length % 3]! : zone === 'woods' || zone === 'amber' ? (['longhouse', 'hut', 'cot', 'cottage3'] as const)[lone.length % 4]! : (['cot', 'cotwing', 'cottage3', 'smithy', 'dairy'] as const)[lone.length % 5]!; house(plan, x, z, facing(x, z), 'village', zone === 'woods' && plan !== 'hut' && plan !== 'cottage3' ? { skin: plan === 'cot' ? 'timbered' : 'log' } : {}); small('bench', x + 9.5, z + 6); loot(x - 9.5, z + 4, true); }
  }
  for (const [x, z] of CRAGS) { loot(x + 1.5, z, true); loot(x - 2, z + 2, false); small('stones', x - 3.5, z - 2); small('tent', x + 4, z + 3, 1); }
  for (const [k, [x, z]] of ISLETS.entries()) {
    if (ground(x, z) < 2) continue;
    if (k === 0) { small('beacon', x - 9, z); house('cotwing', x + 10, z + 3, 3, 'village', { skin: 'cottage' }); } else if (k === 1) house('chapel', x, z, 0, 'ruin', { skin: 'stone', ruin: true }); else house('longhouse', x, z, 0, 'camp', { skin: 'log' });
    loot(x, z + 11, true); loot(x + 3, z - 9, true);
  }

  layDetails(b);

  // Plants and rocks belong to their zone. `tint` picks the species: 0 amber oak, 1 red maple, 2 green oak, 3 spruce, 4 birch, 5 bare thorn, 6 fruit tree.
  for (let k = 0; k < 56000; k++) {
    const x = (r() * 2 - 1) * (HALF - 60), z = (r() * 2 - 1) * (HALF - 60), y = ground(x, z), roll = r(), size = r(), rocky = r();
    if (y < 1.6 || roadDist(x, z) < 6.5) continue;
    const town = DISTRICTS.find((d) => Math.hypot(x - d.x, z - d.z) < d.r * 0.94);
    if ((town && (roll > 0.035 || town.style === 'works' || town.style === 'harbour' || town.style === 'pit' || town.style === 'fair')) || !free(x, z, 1, 1, 3)) continue;
    const zone = zoneAt(x, z), steep = slope(x, z);
    const [trees, kinds, rocks] = ({ woods: [0.92, [0, 1, 2, 0, 2, 4], 0.05], meadow: [0.13, [0, 2, 4, 2], 0.03], alpine: [y > 92 ? 0 : 0.62, [3], 0.26], canyon: [0.13, [5], 0.34], marsh: [0.5, [4, 4, 2], 0.03], farm: [0.05, [0, 2], 0.01], coast: [0.03, [4, 5], 0.14], heath: [0.05, [5, 4], 0.06], amber: [0.86, [0, 1, 0, 1, 1, 4], 0.03] } as Record<Zone, [number, number[], number]>)[zone];
    if (roll < trees && steep < 0.75) {
      const kind = kinds[Math.floor(size * 997) % kinds.length]!, h = (kind === 3 ? 8 + size * 8 : kind === 5 ? 3 + size * 2.5 : kind === 4 ? 7 + size * 4 : 6.5 + size * 5), w = kind === 5 ? 0.2 : 0.2 + h * 0.018;
      add('tree', x - w, y - 0.5, z - w, x + w, y + h, z + w, 0, 250, kind);
    } else if (rocky < rocks) {
      const s = 0.6 + size * size * (zone === 'alpine' || zone === 'canyon' ? 3.2 : 1.7);
      add('rock', x - s, y - s * 0.5, z - s, x + s, y + s * 1.05, z + s, 1, 260, zone === 'canyon' ? 1 : zone === 'alpine' ? 2 : 0);
    }
  }
  for (const d of DISTRICTS)
    for (let k = 0; k < (d.style === 'stilts' || d.style === 'pit' ? 0 : CLUTTER[d.style] ? 150 : 44); k++) {
      const x = d.x + (r() * 2 - 1) * d.r * 0.88, z = d.z + (r() * 2 - 1) * d.r * 0.88, list = CLUTTER[d.style] ?? COMMON, name = list[Math.floor(r() * list.length)]!, q = Math.floor(r() * 4), tight = CLUTTER[d.style] ? 0.7 : 1;
      if (Math.hypot(x - d.x, z - d.z) > d.r * 0.92 || !free(x, z, 3, 3, tight) || roadDist(x, z) < 4.5 || ground(x, z) < 1.2) continue;
      const y = ground(x, z), kind = r();
      if (kind < 0.76) {
        prop(name, x, z, q); used.push([x, z, 3, 3]);
        // Things in a yard come in groups: more of the same, or something to go with it.
        if (kind < 0.34) for (const [ox, oz] of [[2.6, 0.5], [-0.4, 2.7]] as const) if (free(x + ox, z + oz, 1.6, 1.6, 0.3) && roadDist(x + ox, z + oz) > 4.5) { const n = kind < 0.2 ? (['barrels', 'pile', 'bench', 'barrels'] as const)[Math.floor(r() * 4)]! : name; prop(n, x + ox, z + oz, q + 1); used.push([x + ox, z + oz, 1.6, 1.6]); }
        continue;
      }
      if (CLUTTER[d.style] && kind < 0.86) { const h = 4.6 + r() * 1.6; add('tree', x - 0.22, y - 0.5, z - 0.22, x + 0.22, y + h, z + 0.22, 0, 250, [0, 1, 4][Math.floor(r() * 3)]!); used.push([x, z, 2, 2]); continue; }
      add('crate', x - 0.6, y, z - 0.6, x + 0.6, y + 1.2, z + 0.6, k % 3 ? 0 : 2, 90, k % 3 ? 0xa8773f : 0xb5683a);
      if (r() < 0.5) spots.push({ x: x + 1.5, y, z, chest: false });
    }
  return { solids, spots, decor, shells, lamps, homes, wires, ropes, life, bunting };
}
