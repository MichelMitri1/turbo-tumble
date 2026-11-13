/**
 * Terrain for physics and rendering: a square grid of heights (bilinear between samples) plus a
 * surface id per cell (asphalt, grass, dirt…). Roads are baked into it, so a wheel on a road and
 * a node scraping the verge both read the same surface.
 */
export const enum Surf {
  Grass = 0,
  Dirt = 1,
  Rock = 2,
  Sand = 3,
  Asphalt = 4,
  Gravel = 5,
  Concrete = 6,
  Snow = 7,
  Mud = 8,
}

/** Peak tire grip, rolling drag and dust colour per surface. */
export const SURFACE: { grip: number; roll: number; bump: number; name: string }[] = [
  { grip: 0.72, roll: 0.035, bump: 0.012, name: 'grass' },
  { grip: 0.78, roll: 0.03, bump: 0.01, name: 'dirt' },
  { grip: 0.85, roll: 0.02, bump: 0.008, name: 'rock' },
  { grip: 0.6, roll: 0.06, bump: 0.006, name: 'sand' },
  { grip: 1.05, roll: 0.012, bump: 0, name: 'asphalt' },
  { grip: 0.74, roll: 0.03, bump: 0.008, name: 'gravel' },
  { grip: 1.0, roll: 0.012, bump: 0, name: 'concrete' },
  { grip: 0.42, roll: 0.03, bump: 0.004, name: 'snow' },
  { grip: 0.5, roll: 0.08, bump: 0.01, name: 'mud' },
];

export class Heightfield {
  readonly n: number; // cells per side
  readonly cell: number;
  readonly x0: number;
  readonly z0: number;
  readonly h: Float32Array; // (n+1)^2 samples
  readonly surf: Uint8Array; // n^2 cells
  readonly size: number;
  water = -1e9;

  constructor(n: number, cell: number) {
    this.n = n;
    this.cell = cell;
    this.size = n * cell;
    this.x0 = -this.size / 2;
    this.z0 = -this.size / 2;
    this.h = new Float32Array((n + 1) * (n + 1));
    this.surf = new Uint8Array(n * n);
  }

  /** Height at (x, z). */
  height(x: number, z: number): number {
    const n = this.n;
    let fx = (x - this.x0) / this.cell;
    let fz = (z - this.z0) / this.cell;
    if (fx < 0) fx = 0;
    else if (fx > n - 1e-4) fx = n - 1e-4;
    if (fz < 0) fz = 0;
    else if (fz > n - 1e-4) fz = n - 1e-4;
    const ix = fx | 0;
    const iz = fz | 0;
    const tx = fx - ix;
    const tz = fz - iz;
    const w = n + 1;
    const i = iz * w + ix;
    const h = this.h;
    const a = h[i]!;
    const b = h[i + 1]!;
    const c = h[i + w]!;
    const d = h[i + w + 1]!;
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  /** Height and surface normal at (x, z) into out = [h, nx, ny, nz, surf]. */
  sample(x: number, z: number, out: Float64Array): void {
    const n = this.n;
    let fx = (x - this.x0) / this.cell;
    let fz = (z - this.z0) / this.cell;
    if (fx < 0) fx = 0;
    else if (fx > n - 1e-4) fx = n - 1e-4;
    if (fz < 0) fz = 0;
    else if (fz > n - 1e-4) fz = n - 1e-4;
    const ix = fx | 0;
    const iz = fz | 0;
    const tx = fx - ix;
    const tz = fz - iz;
    const w = n + 1;
    const i = iz * w + ix;
    const h = this.h;
    const a = h[i]!;
    const b = h[i + 1]!;
    const c = h[i + w]!;
    const d = h[i + w + 1]!;
    const k = a - b - c + d;
    out[0] = a + (b - a) * tx + (c - a) * tz + k * tx * tz;
    const dx = (b - a + k * tz) / this.cell;
    const dz = (c - a + k * tx) / this.cell;
    const inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
    out[1] = -dx * inv;
    out[2] = inv;
    out[3] = -dz * inv;
    out[4] = this.surf[iz * n + ix]!;
  }

  surfaceAt(x: number, z: number): number {
    const ix = Math.min(this.n - 1, Math.max(0, Math.floor((x - this.x0) / this.cell)));
    const iz = Math.min(this.n - 1, Math.max(0, Math.floor((z - this.z0) / this.cell)));
    return this.surf[iz * this.n + ix]!;
  }

  /** Sample index helpers for generators. */
  vx(ix: number): number {
    return this.x0 + ix * this.cell;
  }
  vz(iz: number): number {
    return this.z0 + iz * this.cell;
  }
}
