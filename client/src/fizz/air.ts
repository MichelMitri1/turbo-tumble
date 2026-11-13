/**
 * Coarse air field (one air cell per 4 particle cells per axis): pressure, velocity and, when
 * "ambient heat" is on, air temperature. Velocity follows the pressure gradient, pressure follows
 * the velocity divergence, then both are advected and lightly smoothed. Walls block flow; the edges
 * of the world are open, so pressure slowly leaks out.
 */
export const AIR_CELL = 4;

const TV = 0.45; // velocity response to pressure gradient
const TP = 0.45; // pressure response to divergence
const VLOSS = 0.995;
const PLOSS = 0.9985;
const ADV = 0.7;
const SMOOTH = 0.05;
const PMAX = 256;

export class Air {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly n: number;
  p: Float32Array;
  /** Pressure one step ago (sudden changes shatter brittle things). */
  pp: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  t: Float32Array;
  /** Number of air-blocking particles inside each air cell. */
  readonly block: Uint16Array;
  private blocked: Uint8Array;
  private readonly thr: number;
  private np: Float32Array;
  private nvx: Float32Array;
  private nvy: Float32Array;
  private nvz: Float32Array;
  private nt: Float32Array;

  constructor(nx: number, ny: number, nz: number) {
    this.ax = Math.ceil(nx / AIR_CELL);
    this.ay = Math.ceil(ny / AIR_CELL);
    this.az = nz === 1 ? 1 : Math.ceil(nz / AIR_CELL);
    this.n = this.ax * this.ay * this.az;
    const m = this.n;
    this.p = new Float32Array(m);
    this.pp = new Float32Array(m);
    this.vx = new Float32Array(m);
    this.vy = new Float32Array(m);
    this.vz = new Float32Array(m);
    this.t = new Float32Array(m).fill(22);
    this.block = new Uint16Array(m);
    this.blocked = new Uint8Array(m);
    this.np = new Float32Array(m);
    this.nvx = new Float32Array(m);
    this.nvy = new Float32Array(m);
    this.nvz = new Float32Array(m);
    this.nt = new Float32Array(m);
    this.thr = nz === 1 ? AIR_CELL : AIR_CELL * AIR_CELL;
  }

  reset(): void {
    this.p.fill(0);
    this.pp.fill(0);
    this.vx.fill(0);
    this.vy.fill(0);
    this.vz.fill(0);
    this.t.fill(22);
  }

  /** Air cell of a particle cell. */
  cell(x: number, y: number, z: number): number {
    return ((x / AIR_CELL) | 0) + this.ax * (((y / AIR_CELL) | 0) + this.ay * ((z / AIR_CELL) | 0));
  }

  addP(c: number, v: number): void {
    const q = this.p[c]! + v;
    this.p[c] = q > PMAX ? PMAX : q < -PMAX ? -PMAX : q;
  }

  step(ambient: boolean): void {
    const { ax, ay, az, p, vx, vy, vz, block, blocked, thr } = this;
    const sy = ax,
      sz = ax * ay;
    const is3 = az > 1;
    this.pp.set(p);
    for (let c = 0; c < this.n; c++) blocked[c] = block[c]! >= thr ? 1 : 0;
    // 1. Velocity from the pressure gradient (outside the world is at zero pressure).
    for (let z = 0; z < az; z++)
      for (let y = 0; y < ay; y++)
        for (let x = 0; x < ax; x++) {
          const c = x + sy * y + sz * z;
          if (blocked[c]) {
            vx[c] = vy[c] = vz[c] = 0;
            continue;
          }
          const pc = p[c]!;
          const pl = x > 0 ? (blocked[c - 1] ? pc : p[c - 1]!) : 0;
          const pr = x < ax - 1 ? (blocked[c + 1] ? pc : p[c + 1]!) : 0;
          const pu = y > 0 ? (blocked[c - sy] ? pc : p[c - sy]!) : 0;
          const pd = y < ay - 1 ? (blocked[c + sy] ? pc : p[c + sy]!) : 0;
          vx[c] = vx[c]! * VLOSS + (pl - pr) * TV * 0.5;
          vy[c] = vy[c]! * VLOSS + (pu - pd) * TV * 0.5;
          if (is3) {
            const pb = z > 0 ? (blocked[c - sz] ? pc : p[c - sz]!) : 0;
            const pf = z < az - 1 ? (blocked[c + sz] ? pc : p[c + sz]!) : 0;
            vz[c] = vz[c]! * VLOSS + (pb - pf) * TV * 0.5;
          }
        }
    // 2. Pressure from the divergence.
    for (let z = 0; z < az; z++)
      for (let y = 0; y < ay; y++)
        for (let x = 0; x < ax; x++) {
          const c = x + sy * y + sz * z;
          if (blocked[c]) continue;
          const vl = x > 0 ? (blocked[c - 1] ? 0 : vx[c - 1]!) : vx[c]!;
          const vr = x < ax - 1 ? (blocked[c + 1] ? 0 : vx[c + 1]!) : vx[c]!;
          const vu = y > 0 ? (blocked[c - sy] ? 0 : vy[c - sy]!) : vy[c]!;
          const vd = y < ay - 1 ? (blocked[c + sy] ? 0 : vy[c + sy]!) : vy[c]!;
          let div = (vr - vl + vd - vu) * 0.5;
          if (is3) {
            const vb = z > 0 ? (blocked[c - sz] ? 0 : vz[c - sz]!) : vz[c]!;
            const vf = z < az - 1 ? (blocked[c + sz] ? 0 : vz[c + sz]!) : vz[c]!;
            div += (vf - vb) * 0.5;
          }
          let q = p[c]! * PLOSS - div * TP;
          if (q > PMAX) q = PMAX;
          else if (q < -PMAX) q = -PMAX;
          p[c] = q;
        }
    // 3. Advect (semi-Lagrangian) and smooth.
    const { np, nvx, nvy, nvz, nt, t } = this;
    for (let z = 0; z < az; z++)
      for (let y = 0; y < ay; y++)
        for (let x = 0; x < ax; x++) {
          const c = x + sy * y + sz * z;
          if (blocked[c]) {
            np[c] = p[c]!;
            nvx[c] = nvy[c] = nvz[c] = 0;
            nt[c] = t[c]!;
            continue;
          }
          const bx = x - vx[c]! * ADV,
            by = y - vy[c]! * ADV,
            bz = is3 ? z - vz[c]! * ADV : 0;
          // Neighbour average for smoothing.
          let n = 0,
            sp = 0,
            svx = 0,
            svy = 0,
            svz = 0,
            st = 0;
          const acc = (k: number): void => {
            if (blocked[k]) return;
            n++;
            sp += p[k]!;
            svx += vx[k]!;
            svy += vy[k]!;
            svz += vz[k]!;
            st += t[k]!;
          };
          if (x > 0) acc(c - 1);
          if (x < ax - 1) acc(c + 1);
          if (y > 0) acc(c - sy);
          if (y < ay - 1) acc(c + sy);
          if (is3) {
            if (z > 0) acc(c - sz);
            if (z < az - 1) acc(c + sz);
          }
          const a = this.sample(vx, bx, by, bz),
            b = this.sample(vy, bx, by, bz),
            d = is3 ? this.sample(vz, bx, by, bz) : 0;
          if (n) {
            const k = SMOOTH,
              inv = 1 / n;
            np[c] = p[c]! * (1 - k) + sp * inv * k;
            nvx[c] = a * (1 - k) + svx * inv * k;
            nvy[c] = b * (1 - k) + svy * inv * k;
            nvz[c] = d * (1 - k) + svz * inv * k;
            if (ambient) {
              const ta = this.sample(t, bx, by, bz);
              nt[c] = ta * 0.9 + st * inv * 0.1;
            } else nt[c] = 22;
          } else {
            np[c] = p[c]!;
            nvx[c] = a;
            nvy[c] = b;
            nvz[c] = d;
            nt[c] = ambient ? t[c]! : 22;
          }
          // Open edges: air escapes and the edge drifts back to room temperature.
          if (x === 0 || y === 0 || x === ax - 1 || y === ay - 1 || (is3 && (z === 0 || z === az - 1))) {
            np[c] = np[c]! * 0.97;
            nt[c] = nt[c]! + (22 - nt[c]!) * 0.01;
          }
        }
    this.p = np;
    this.np = p;
    this.vx = nvx;
    this.nvx = vx;
    this.vy = nvy;
    this.nvy = vy;
    this.vz = nvz;
    this.nvz = vz;
    this.t = nt;
    this.nt = t;
  }

  private sample(f: Float32Array, x: number, y: number, z: number): number {
    const { ax, ay, az } = this;
    x = x < 0 ? 0 : x > ax - 1 ? ax - 1 : x;
    y = y < 0 ? 0 : y > ay - 1 ? ay - 1 : y;
    z = z < 0 ? 0 : z > az - 1 ? az - 1 : z;
    const x0 = x | 0,
      y0 = y | 0,
      z0 = z | 0;
    const x1 = x0 + 1 < ax ? x0 + 1 : x0,
      y1 = y0 + 1 < ay ? y0 + 1 : y0,
      z1 = z0 + 1 < az ? z0 + 1 : z0;
    const fx = x - x0,
      fy = y - y0,
      fz = z - z0;
    const sy = ax,
      sz = ax * ay;
    const c00 = f[x0 + sy * y0 + sz * z0]! * (1 - fx) + f[x1 + sy * y0 + sz * z0]! * fx;
    const c10 = f[x0 + sy * y1 + sz * z0]! * (1 - fx) + f[x1 + sy * y1 + sz * z0]! * fx;
    const c0 = c00 * (1 - fy) + c10 * fy;
    if (az === 1) return c0;
    const c01 = f[x0 + sy * y0 + sz * z1]! * (1 - fx) + f[x1 + sy * y0 + sz * z1]! * fx;
    const c11 = f[x0 + sy * y1 + sz * z1]! * (1 - fx) + f[x1 + sy * y1 + sz * z1]! * fx;
    const c1 = c01 * (1 - fy) + c11 * fy;
    return c0 * (1 - fz) + c1 * fz;
  }
}
