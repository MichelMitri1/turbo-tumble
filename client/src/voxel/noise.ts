/** Seeded hashing, RNG and Perlin noise for Blockhollow's world generator. */

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export type Rng = () => number;

export function rng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash of a lattice point → uint32. */
export function hashI(x: number, y: number, z: number, seed: number): number {
  let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Hash of a lattice point → [0, 1). */
export function hash01(x: number, y: number, z: number, seed: number): number {
  return hashI(x, y, z, seed) / 4294967296;
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

export class Noise {
  private p = new Uint8Array(512);

  constructor(seed: number) {
    const r = rng(seed);
    const base = new Uint8Array(256);
    for (let i = 0; i < 256; i++) base[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = base[i];
      base[i] = base[j];
      base[j] = t;
    }
    for (let i = 0; i < 512; i++) this.p[i] = base[i & 255];
  }

  private static g2(h: number, x: number, y: number): number {
    switch (h & 7) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      case 3: return -x - y;
      case 4: return x;
      case 5: return -x;
      case 6: return y;
      default: return -y;
    }
  }

  private static g3(h: number, x: number, y: number, z: number): number {
    const k = h & 15;
    const u = k < 8 ? x : y;
    const v = k < 4 ? y : k === 12 || k === 14 ? x : z;
    return ((k & 1) === 0 ? u : -u) + ((k & 2) === 0 ? v : -v);
  }

  /** 2D Perlin noise, roughly in [-1, 1]. */
  n2(x: number, y: number): number {
    const p = this.p;
    const xf = Math.floor(x), yf = Math.floor(y);
    const X = xf & 255, Y = yf & 255;
    x -= xf; y -= yf;
    const u = fade(x), v = fade(y);
    const a = p[X] + Y, b = p[X + 1] + Y;
    const x1 = Noise.g2(p[a], x, y) + u * (Noise.g2(p[b], x - 1, y) - Noise.g2(p[a], x, y));
    const x2 = Noise.g2(p[a + 1], x, y - 1) + u * (Noise.g2(p[b + 1], x - 1, y - 1) - Noise.g2(p[a + 1], x, y - 1));
    return x1 + v * (x2 - x1);
  }

  /** 3D Perlin noise, roughly in [-1, 1]. */
  n3(x: number, y: number, z: number): number {
    const p = this.p;
    const xf = Math.floor(x), yf = Math.floor(y), zf = Math.floor(z);
    const X = xf & 255, Y = yf & 255, Z = zf & 255;
    x -= xf; y -= yf; z -= zf;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
    const B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    const g = Noise.g3;
    const l = (t: number, a: number, b: number): number => a + t * (b - a);
    return l(w,
      l(v, l(u, g(p[AA], x, y, z), g(p[BA], x - 1, y, z)), l(u, g(p[AB], x, y - 1, z), g(p[BB], x - 1, y - 1, z))),
      l(v, l(u, g(p[AA + 1], x, y, z - 1), g(p[BA + 1], x - 1, y, z - 1)), l(u, g(p[AB + 1], x, y - 1, z - 1), g(p[BB + 1], x - 1, y - 1, z - 1))));
  }

  /** Fractal 2D noise, normalised to roughly [-1, 1]. */
  fbm2(x: number, y: number, oct: number): number {
    let amp = 1, sum = 0, norm = 0, f = 1;
    for (let i = 0; i < oct; i++) {
      sum += this.n2(x * f + i * 31.7, y * f - i * 17.3) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2;
    }
    return sum / norm;
  }
}

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
