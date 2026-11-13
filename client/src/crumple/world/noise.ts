/** Seeded 2D gradient noise + fBm / ridged helpers for terrain. */
export class Noise {
  private perm = new Uint8Array(512);
  private gx = new Float32Array(256);
  private gy = new Float32Array(256);

  constructor(seed: number) {
    let s = seed >>> 0 || 1;
    const rnd = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j]!, p[i]!];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255]!;
    for (let i = 0; i < 256; i++) {
      const a = rnd() * Math.PI * 2;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }

  /** −1 … 1 */
  n2(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const P = this.perm;
    const g = (ix: number, iy: number, dx: number, dy: number) => {
      const h = P[P[ix]! + iy]!;
      return this.gx[h]! * dx + this.gy[h]! * dy;
    };
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const a = g(X, Y, xf, yf);
    const b = g(X + 1, Y, xf - 1, yf);
    const c = g(X, Y + 1, xf, yf - 1);
    const d = g(X + 1, Y + 1, xf - 1, yf - 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.414;
  }

  fbm(x: number, y: number, oct: number, lac = 2, gain = 0.5): number {
    let s = 0,
      a = 1,
      f = 1,
      t = 0;
    for (let i = 0; i < oct; i++) {
      s += a * this.n2(x * f, y * f);
      t += a;
      a *= gain;
      f *= lac;
    }
    return s / t;
  }

  ridged(x: number, y: number, oct: number): number {
    let s = 0,
      a = 0.5,
      f = 1,
      w = 1;
    for (let i = 0; i < oct; i++) {
      let n = 1 - Math.abs(this.n2(x * f, y * f));
      n *= n * w;
      w = Math.min(1, n * 2);
      s += n * a;
      a *= 0.5;
      f *= 2.03;
    }
    return s;
  }
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
