import * as THREE from 'three';
import { acres, alpine, amber, canyon, DISTRICTS, ground, HALF, heath, heights, inland, marsh, N, riverDist, roadDist, STEP, woods, type Solid } from '../sim/island';
import { streets } from '../sim/towns';
import { PLOT } from '../sim/works';
import { SUN, U } from './surface';

/** What covers the ground, and where distant shadows fall: worked out once per page, since every match shares the island. */
const R = HALF, CELL = (HALF * 2) / R;
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
function sheet(d: Uint8Array): THREE.DataTexture {
  const t = new THREE.DataTexture(d as Uint8Array<ArrayBuffer>, R, R, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
let done = false;
/** The island as a picture for the maps on screen. */
export const chart = { size: R, data: null as Uint8ClampedArray | null };
export function bakeLand(list: Solid[]): void {
  if (done) return;
  done = true;
  const paper = (chart.data = new Uint8ClampedArray(R * R * 4));
  const lanes = streets(), h = heights(), A = new Uint8Array(R * R * 4), B = new Uint8Array(R * R * 4), S = new Uint8Array(R * R * 4), y = new Float32Array(R * R), top = new Float32Array(R * R), clear = new Float32Array(R * R).fill(1);
  for (let j = 0, k = 0; j < R; j++) for (let i = 0; i < R; i++, k++) y[k] = top[k] = ground((i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF);
  const cells = (x0: number, z0: number, x1: number, z1: number, fn: (k: number, x: number, z: number) => void) => {
    for (let j = Math.max(0, Math.floor((z0 + HALF) / CELL)); j <= Math.min(R - 1, Math.floor((z1 + HALF) / CELL)); j++) for (let i = Math.max(0, Math.floor((x0 + HALF) / CELL)); i <= Math.min(R - 1, Math.floor((x1 + HALF) / CELL)); i++) fn(j * R + i, (i + 0.5) * CELL - HALF, (j + 0.5) * CELL - HALF);
  };
  for (const s of list) {
    if (s.kind === 'tree') { const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, t = (s.y1 - s.y0) * (s.tint === 3 ? 0.17 : s.tint === 5 ? 0.1 : 0.32); cells(cx - t, cz - t, cx + t, cz + t, (k, x, z) => { if (Math.hypot(x - cx, z - cz) < t) { top[k] = Math.max(top[k]!, s.y0 + (s.y1 - s.y0) * 0.95); clear[k] = Math.min(clear[k]!, 0.75); } }); }
    else if (s.kind === 'slab' || s.kind === 'stair' || s.kind === 'rock' || s.kind === 'crate') { cells(s.x0, s.z0, s.x1, s.z1, (k) => { top[k] = Math.max(top[k]!, s.y1); if (s.y0 < y[k]! + 1.5) clear[k] = 0; }); }
  }
  // Distant shadow: walk each cell towards the sun over the height of everything.
  const flat = Math.hypot(SUN.x, SUN.z), sx = SUN.x / flat, sz = SUN.z / flat, rise = SUN.y / flat;
  for (let j = 0, k = 0; j < R; j++) for (let i = 0; i < R; i++, k++) {
    const x = (i + 0.5) * CELL - HALF, z = (j + 0.5) * CELL - HALF, py = y[k]!;
    let lit = 1, ao = 0;
    if (py > -2) {
      for (let d = 2.5; d < 210 && lit > 0; d += d < 40 ? 2 : 5) { const a = Math.floor(i + (sx * d) / CELL + 0.5), b = Math.floor(j + (sz * d) / CELL + 0.5); if (a < 0 || b < 0 || a >= R || b >= R) break; const over = top[b * R + a]! - (py + rise * d); if (over > 0) lit = Math.min(lit, 1 - smooth(0, 0.6 + d * 0.05, over)); }
      for (let q = 0; q < 8; q++) { const c = Math.cos(q * 0.785), n = Math.sin(q * 0.785); let m = 0; for (const d of [2.5, 5.5, 11]) { const a = Math.round(i + (c * d) / CELL), b = Math.round(j + (n * d) / CELL); if (a >= 0 && b >= 0 && a < R && b < R) m = Math.max(m, (top[b * R + a]! - py) / d); } ao += Math.min(1, m * 0.75) / 8; }
    }
    S[k * 4] = lit * 255; S[k * 4 + 1] = 255 * (1 - ao * 0.75);
    if (py < -4) { A.set([0, 0, 0, 255], k * 4); const t = Math.min(1, -py / 9); paper.set([44 - 22 * t, 118 - 46 * t, 128 - 40 * t, 255], k * 4); continue; }
    const al = alpine(x, z), ca = canyon(x, z), ma = marsh(x, z), wo = woods(x, z), rd = roadDist(x, z), he = heath(x, z), am = amber(x, z), ac = acres(x, z);
    let pave = 0, soil = 0;
    for (const d of DISTRICTS) { const q = Math.hypot(x - d.x, z - d.z); if (d.style === 'towers') { const i = Math.round((x - d.x) / 24), j = Math.round((z - d.z) / 24); if (Math.hypot(i, j) <= 3.7) pave = 1; } else if (d.style === 'harbour' || d.style === 'works' || d.style === 'fair') pave = Math.max(pave, 1 - smooth(d.r * 0.96, d.r * 1.08, q)); else soil = Math.max(soil, 0.55 * (1 - smooth(d.r * 0.3, d.r * 0.95, q))); }
    // Streets: setts with a soft edge in the bigger towns, beaten earth in the villages.
    for (const [a, b0, c, e, w, stone] of lanes) { if (x < a - 12 || x > c + 12 || z < b0 - 12 || z > e + 12) continue; const q = Math.hypot(Math.max(a - x, 0, x - c), Math.max(b0 - z, 0, z - e)) - w / 2; if (stone) pave = Math.max(pave, 1 - smooth(-0.2, 1.1, q)); else soil = Math.max(soil, 1 - smooth(-0.6, 1.6, q)); }
    const river = py < 9 ? 1 - smooth(10, 27, riverDist(x, z)) : 0;
    const shore = Math.max(1 - smooth(2.0, 4.2, py), 0), sand = Math.max(shore > 0 ? shore * (1 - ma) * (inland(x, z) < 95 ? 1 : 0.35) : 0, river * 0.7), mud = ma * (1 - smooth(1, 3.2, py));
    const field = ac > 0.45 ? (Math.floor(x / PLOT.x) + Math.floor(z / PLOT.z)) & 1 : 0;
    const road = 1 - smooth(2.6, 4.6, rd), dirt = Math.min(1, Math.max(road, soil, mud, ca * 0.8, wo * 0.34, am * 0.42, shore * ma)), straw = Math.min(1, Math.max(field * 0.95, (1 - wo) * 0.22, ca * 0.2)) * (1 - al);
    const snow = al * smooth(44, 62, py), keep = 1 - pave;
    A.set([straw * keep * (1 - road) * 255, dirt * keep * 255, Math.min(1, al * smooth(34, 70, py) * 0.7 + ca * 0.25) * keep * 255, sand * keep * (1 - road) * 255], k * 4);
    const green = clear[k]! * keep * (1 - 1.4 * Math.min(0.7, road)) * (1 - sand) * (1 - Math.min(1, snow * 1.6)) * (1 - ca * 0.86) * (1 - mud * 0.6) * (1 - soil * 0.6) * (py > 0.5 ? 1 : 0) * (field ? 0.85 : 1);
    B.set([snow * 255, pave * 255, ca * 255, Math.max(0, green) * 255], k * 4);
    S[k * 4 + 2] = he * 255; S[k * 4 + 3] = am * 255;
    // Painted from the same measurements, so the map shows the country you will find.
    let r0 = 152, g0 = 158, b0 = 74;
    const over = (r: number, g: number, b: number, t: number) => { t = Math.max(0, Math.min(1, t)); r0 += (r - r0) * t; g0 += (g - g0) * t; b0 += (b - b0) * t; };
    over(94, 122, 58, wo); over(214, 180, 84, field ? 0.85 : ac * 0.5); over(150, 98, 140, he * 0.85); over(196, 112, 52, am * 0.7); over(198, 104, 66, ca); over(104, 116, 82, ma * 0.8); over(140, 134, 122, A[k * 4 + 2]! / 255); over(236, 214, 164, sand); over(240, 244, 248, snow * 1.4); over(168, 158, 142, pave); over(236, 212, 164, rd < 4.6 ? 0.95 : 0);
    if (py < -0.15) { const t = Math.min(1, -py / 5); r0 = 78 - 34 * t; g0 = 156 - 38 * t; b0 = 158 - 30 * t; }
    const l = py < -0.15 ? 1 : 0.62 + 0.46 * lit - 0.10 * ao + (top[k]! - py > 1.6 && clear[k]! > 0.5 ? -0.09 : 0);
    paper.set([r0 * l, g0 * l, b0 * l, 255], k * 4);
  }
  U.tA.value = sheet(A); U.tB.value = sheet(B); U.tS.value = sheet(S);
  const t = new THREE.DataTexture(h as Float32Array<ArrayBuffer>, N, N, THREE.RedFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  U.tH.value = t;
}
/** The ground in square chunks, each at three levels of detail; a hanging edge hides the seams between them. */
export class Land {
  readonly group = new THREE.Group();
  private tiles: Array<{ m: THREE.Mesh; g: THREE.BufferGeometry[]; x: number; y: number; z: number }> = [];
  constructor(mat: THREE.Material) {
    const h = heights(), C = 30, n = C + 1, norm = new Float32Array(N * N * 3), at = (i: number, j: number) => h[Math.max(0, Math.min(N - 1, j)) * N + Math.max(0, Math.min(N - 1, i))]!;
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 3) { const x = at(i - 1, j) - at(i + 1, j), z = at(i, j - 1) - at(i, j + 1), y = 2 * STEP, l = Math.hypot(x, y, z); norm[k] = x / l; norm[k + 1] = y / l; norm[k + 2] = z / l; }
    // Skirt vertices follow the grid: north, south, west, east.
    const skirt = (side: number, i: number) => n * n + side * n + i, index = [1, 2, 3].map((s) => {
      const idx: number[] = [];
      for (let j = 0; j < C; j += s) for (let i = 0; i < C; i += s) { const q = j * n + i, d = s * n; idx.push(q, q + d, q + s, q + s, q + d, q + d + s); }
      for (let i = 0; i < C; i += s) for (const [side, a, b, flip] of [[0, i, i + s, 0], [1, C * n + i, C * n + i + s, 1], [2, i * n, (i + s) * n, 1], [3, i * n + C, (i + s) * n + C, 0]] as const) { const c = skirt(side, i), d = skirt(side, i + s); if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
      return new THREE.BufferAttribute(new Uint16Array(idx), 1);
    });
    for (let cj = 0; cj < N - 1; cj += C) for (let ci = 0; ci < N - 1; ci += C) {
      const count = n * n + 4 * n, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
      let high = -99, low = 99;
      const put = (k: number, i: number, j: number, drop: number) => { const a = Math.min(N - 1, ci + i), b = Math.min(N - 1, cj + j), y = at(a, b); high = Math.max(high, y); low = Math.min(low, y); pos.set([a * STEP - HALF, y - drop, b * STEP - HALF], k * 3); nor.set(norm.subarray((b * N + a) * 3, (b * N + a) * 3 + 3), k * 3); };
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) put(j * n + i, i, j, 0);
      for (let i = 0; i < n; i++) { put(skirt(0, i), i, 0, 4); put(skirt(1, i), i, C, 4); put(skirt(2, i), 0, i, 4); put(skirt(3, i), C, i, 4); }
      if (high < -8.9) continue;
      const P = new THREE.BufferAttribute(pos, 3), Q = new THREE.BufferAttribute(nor, 3), mid = new THREE.Vector3((ci + C / 2) * STEP - HALF, (high + low) / 2, (cj + C / 2) * STEP - HALF), ball = new THREE.Sphere(mid, Math.hypot((C * STEP) / 2, (C * STEP) / 2, (high - low) / 2 + 4));
      const g = index.map((ix) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', P); q.setAttribute('normal', Q); q.setIndex(ix); q.boundingSphere = ball; return q; }), m = new THREE.Mesh(g[2], mat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      this.tiles.push({ m, g, x: mid.x, y: mid.y, z: mid.z });
    }
  }
  update(c: THREE.Vector3, zoom: number): void { for (const t of this.tiles) { const d = Math.hypot(t.x - c.x, t.y - c.y, t.z - c.z) / zoom; t.m.geometry = t.g[d < 250 ? 0 : d < 640 ? 1 : 2]!; } }
}
