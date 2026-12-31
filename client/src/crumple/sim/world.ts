/**
 * The physics world: terrain, static colliders and every soft-body vehicle, stepped at 2 kHz.
 * Vehicles collide with each other node-against-hull-triangle, so a crash pushes nodes of both
 * cars and the beams do the crumpling.
 */
import type { Heightfield } from './heightfield';
import type { Statics } from './statics';
import type { Vehicle } from './vehicle';

export const HZ = 2000;
export const DT = 1 / HZ;
/** Driver inputs, gearbox and assists run at a fixed 50 Hz so every machine (and the server) agrees. */
export const TICK_STEPS = 40;
export const TICK_DT = TICK_STEPS / HZ;
const K_CAR = 3.2e6;
const C_CAR = 4200;
const THICK = 0.32;
const MAX_SEP = 2.5;

export class PhysicsWorld {
  readonly hf: Heightfield;
  readonly statics: Statics;
  readonly vehicles: Vehicle[] = [];
  timeScale = 1;
  paused = false;
  private acc = 0;
  /** Substeps run in the last frame (perf HUD). */
  lastSteps = 0;
  stepMs = 0;
  private nodeBuf = new Int32Array(512);
  private triBuf = new Int32Array(2048);
  private nextId = 1;
  /** What this step's contacts between cars have done so far to the speed of each car's nodes. */
  private readonly hits = new Map<Vehicle, { dv: Float64Array; used: boolean }>();

  constructor(hf: Heightfield, statics: Statics) {
    this.hf = hf;
    this.statics = statics;
  }

  add(v: Vehicle): void {
    v.id = this.nextId++;
    this.vehicles.push(v);
  }

  remove(v: Vehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    this.hits.delete(v);
  }

  /** Fixed ticks run so far. */
  tick = 0;
  private sub = 0;
  /** Runs right before each tick (set inputs here for repeatable runs). */
  onTick: ((tick: number) => void) | null = null;
  /** Runs after each physics step (moves the kinematic cars). */
  onSub: ((dt: number) => void) | null = null;
  /** Ticks run so far, with the part of the current one. */
  get now(): number {
    return this.sub === 0 ? this.tick : this.tick - 1 + this.sub / TICK_STEPS;
  }

  /** Advance by real time (scaled). */
  step(frameDt: number): void {
    for (const v of this.vehicles) v.crashEnergy = 0;
    if (this.paused) return;
    this.acc += Math.min(frameDt, 1 / 20) * this.timeScale;
    const maxSteps = Math.ceil(HZ / 20);
    const t0 = performance.now();
    const steps = Math.min(maxSteps, Math.floor(this.acc / DT));
    this.acc -= steps * DT;
    if (steps === maxSteps) this.acc = 0;
    this.substeps(steps);
    this.lastSteps = steps;
    this.stepMs = performance.now() - t0;
  }

  /** Go back to the start of tick `t` (the owner has restored the cars) and run up to the present again. */
  rerun(t: number): void {
    const steps = (this.sub === 0 ? this.tick : this.tick - 1) * TICK_STEPS + this.sub - t * TICK_STEPS;
    this.tick = t;
    this.sub = 0;
    this.substeps(steps);
  }

  /** Advance an exact number of physics steps. */
  substeps(count: number): void {
    const vs = this.vehicles;
    for (let k = 0; k < count; k++) {
      if (this.sub === 0) {
        this.onTick?.(this.tick);
        for (const v of vs) if (!v.kinematic) v.frameUpdate(TICK_DT);
        this.tick++;
      }
      this.sub = (this.sub + 1) % TICK_STEPS;
      for (let i = 0; i < vs.length; i++) if (!vs[i]!.kinematic) vs[i]!.forces(DT, this.hf, this.statics);
      for (const h of this.hits.values())
        if (h.used) {
          h.dv.fill(0);
          h.used = false;
        }
      for (let i = 0; i < vs.length; i++)
        for (let j = i + 1; j < vs.length; j++) {
          const a = vs[i]!.aabb;
          const b = vs[j]!.aabb;
          if (a[0]! > b[3]! + 0.6 || b[0]! > a[3]! + 0.6 || a[1]! > b[4]! + 0.6 || b[1]! > a[4]! + 0.6 || a[2]! > b[5]! + 0.6 || b[2]! > a[5]! + 0.6) continue;
          if (vs[i]!.kinematic && vs[j]!.kinematic) continue;
          this.collide(vs[i]!, vs[j]!);
          this.collide(vs[j]!, vs[i]!);
        }
      for (let i = 0; i < vs.length; i++) if (!vs[i]!.kinematic) vs[i]!.integrate(DT);
      this.onSub?.(DT);
    }
  }

  private hit(v: Vehicle): { dv: Float64Array; used: boolean } {
    let h = this.hits.get(v);
    if (!h) this.hits.set(v, (h = { dv: new Float64Array(v.n * 3), used: false }));
    return h;
  }

  /** Nodes of A against the hull triangles of B. Scraps that have come off are part of neither. */
  private collide(A: Vehicle, B: Vehicle): void {
    const bb = B.aabb;
    const ab = A.aabb;
    const m = 0.5;
    // A's nodes inside B's box.
    let nn = 0;
    const PA = A.pos;
    for (let i = 0; i < A.n && nn < this.nodeBuf.length; i++) {
      const x = PA[i * 3]!,
        y = PA[i * 3 + 1]!,
        z = PA[i * 3 + 2]!;
      if (x < bb[0]! - m || x > bb[3]! + m || y < bb[1]! - m || y > bb[4]! + m || z < bb[2]! - m || z > bb[5]! + m || A.scrap(i)) continue;
      this.nodeBuf[nn++] = i;
    }
    if (!nn) return;
    // B's triangles touching A's box.
    const PB = B.pos;
    const H = B.hull;
    let nt = 0;
    for (let t = 0; t < H.length && nt < this.triBuf.length; t += 3) {
      const a = H[t]! * 3,
        b = H[t + 1]! * 3,
        c = H[t + 2]! * 3;
      const x0 = Math.min(PB[a]!, PB[b]!, PB[c]!),
        x1 = Math.max(PB[a]!, PB[b]!, PB[c]!);
      if (x1 < ab[0]! - m || x0 > ab[3]! + m) continue;
      const z0 = Math.min(PB[a + 2]!, PB[b + 2]!, PB[c + 2]!),
        z1 = Math.max(PB[a + 2]!, PB[b + 2]!, PB[c + 2]!);
      if (z1 < ab[2]! - m || z0 > ab[5]! + m) continue;
      const y0 = Math.min(PB[a + 1]!, PB[b + 1]!, PB[c + 1]!),
        y1 = Math.max(PB[a + 1]!, PB[b + 1]!, PB[c + 1]!);
      if (y1 < ab[1]! - m || y0 > ab[4]! + m) continue;
      if (B.scrap(H[t]!) || B.scrap(H[t + 1]!) || B.scrap(H[t + 2]!)) continue;
      this.triBuf[nt++] = t;
    }
    if (!nt) return;
    const VA = A.vel,
      VB = B.vel,
      FA = A.frc,
      FB = B.frc;
    const hA = this.hit(A),
      hB = this.hit(B);
    const DA = hA.dv,
      DB = hB.dv;
    for (let k = 0; k < nn; k++) {
      const i = this.nodeBuf[k]!;
      const o = i * 3;
      const px = PA[o]!,
        py = PA[o + 1]!,
        pz = PA[o + 2]!;
      const r = A.hubFlag[i] ? A.spec.wheelR * 0.85 : 0.05;
      // Push out through the face of least penetration (the nearest way out of the hull).
      let best = -1,
        bestPen = 1e9,
        bnx = 0,
        bny = 0,
        bnz = 0,
        bu = 0,
        bv = 0,
        bw = 0;
      for (let q = 0; q < nt; q++) {
        const t = this.triBuf[q]!;
        const ia = H[t]!,
          ib = H[t + 1]!,
          ic = H[t + 2]!;
        const a = ia * 3,
          b = ib * 3,
          c = ic * 3;
        const e1x = PB[b]! - PB[a]!,
          e1y = PB[b + 1]! - PB[a + 1]!,
          e1z = PB[b + 2]! - PB[a + 2]!;
        const e2x = PB[c]! - PB[a]!,
          e2y = PB[c + 1]! - PB[a + 1]!,
          e2z = PB[c + 2]! - PB[a + 2]!;
        let nx = e1y * e2z - e1z * e2y,
          ny = e1z * e2x - e1x * e2z,
          nz = e1x * e2y - e1y * e2x;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (nl < 1e-8) continue;
        nx /= nl;
        ny /= nl;
        nz /= nl;
        const wx = px - PB[a]!,
          wy = py - PB[a + 1]!,
          wz = pz - PB[a + 2]!;
        const d = wx * nx + wy * ny + wz * nz;
        if (d > r || d < -THICK) continue;
        // Barycentric of the projection.
        const d00 = e1x * e1x + e1y * e1y + e1z * e1z;
        const d01 = e1x * e2x + e1y * e2y + e1z * e2z;
        const d11 = e2x * e2x + e2y * e2y + e2z * e2z;
        const d20 = wx * e1x + wy * e1y + wz * e1z;
        const d21 = wx * e2x + wy * e2y + wz * e2z;
        const den = d00 * d11 - d01 * d01;
        if (den < 1e-10) continue;
        const v = (d11 * d20 - d01 * d21) / den;
        const w = (d00 * d21 - d01 * d20) / den;
        const u = 1 - v - w;
        if (u < -0.05 || v < -0.05 || w < -0.05) continue;
        const pen = r - d;
        if (pen > 0 && pen < bestPen) {
          bestPen = pen;
          best = t;
          bnx = nx;
          bny = ny;
          bnz = nz;
          bu = u;
          bv = v;
          bw = w;
        }
      }
      if (best < 0) continue;
      const a = H[best]! * 3,
        b = H[best + 1]! * 3,
        c = H[best + 2]! * 3;
      bu = Math.max(0, bu);
      bv = Math.max(0, bv);
      bw = Math.max(0, bw);
      const s = bu + bv + bw || 1;
      bu /= s;
      bv /= s;
      bw /= s;
      const tvx = VB[a]! * bu + VB[b]! * bv + VB[c]! * bw;
      const tvy = VB[a + 1]! * bu + VB[b + 1]! * bv + VB[c + 1]! * bw;
      const tvz = VB[a + 2]! * bu + VB[b + 2]! * bv + VB[c + 2]! * bw;
      const rvx = VA[o]! - tvx,
        rvy = VA[o + 1]! - tvy,
        rvz = VA[o + 2]! - tvz;
      const vn = rvx * bnx + rvy * bny + rvz * bnz;
      let fn = K_CAR * bestPen - C_CAR * vn;
      if (fn <= 0) continue;
      // Never push the pair apart faster than MAX_SEP this step. A folded, non-convex hull can
      // suddenly put a node deep "behind" a face; an unbounded spring would fire it off at
      // hundreds of m/s. Contacts take turns: each one counts what the ones before it have already done,
      // or several nodes pushing at the same light one would each correct the whole of its speed, throw it
      // back harder than it came and so make energy out of nothing.
      const MA = A.mass,
        MB = B.mass;
      const invM = 1 / MA[i]! + (bu * bu) / MB[H[best]!]! + (bv * bv) / MB[H[best + 1]!]! + (bw * bw) / MB[H[best + 2]!]!;
      const done =
        (DA[o]! - DB[a]! * bu - DB[b]! * bv - DB[c]! * bw) * bnx +
        (DA[o + 1]! - DB[a + 1]! * bu - DB[b + 1]! * bv - DB[c + 1]! * bw) * bny +
        (DA[o + 2]! - DB[a + 2]! * bu - DB[b + 2]! * bv - DB[c + 2]! * bw) * bnz;
      const fCap = (MAX_SEP - vn - done) / (DT * invM);
      if (fCap <= 0) continue;
      if (fn > fCap) fn = fCap;
      let fx = fn * bnx,
        fy = fn * bny,
        fz = fn * bnz;
      // Sliding friction between panels.
      const tx = rvx - vn * bnx,
        ty = rvy - vn * bny,
        tz = rvz - vn * bnz;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (vt > 1e-3) {
        const ft = Math.min(0.35 * fn, (vt * Math.min(0.3 * MA[i]!, 1 / invM)) / DT) / vt;
        fx -= tx * ft;
        fy -= ty * ft;
        fz -= tz * ft;
      }
      FA[o] += fx;
      FA[o + 1] += fy;
      FA[o + 2] += fz;
      FB[a] -= fx * bu;
      FB[a + 1] -= fy * bu;
      FB[a + 2] -= fz * bu;
      FB[b] -= fx * bv;
      FB[b + 1] -= fy * bv;
      FB[b + 2] -= fz * bv;
      FB[c] -= fx * bw;
      FB[c + 1] -= fy * bw;
      FB[c + 2] -= fz * bw;
      if (!A.kinematic) A.leanedOn(i, fx, fy, fz, DT);
      if (!B.kinematic) {
        B.leanedOn(H[best]!, -fx * bu, -fy * bu, -fz * bu, DT);
        B.leanedOn(H[best + 1]!, -fx * bv, -fy * bv, -fz * bv, DT);
        B.leanedOn(H[best + 2]!, -fx * bw, -fy * bw, -fz * bw, DT);
      }
      const ma = DT / MA[i]!,
        m1 = (DT * bu) / MB[H[best]!]!,
        m2 = (DT * bv) / MB[H[best + 1]!]!,
        m3 = (DT * bw) / MB[H[best + 2]!]!;
      DA[o] += fx * ma;
      DA[o + 1] += fy * ma;
      DA[o + 2] += fz * ma;
      DB[a] -= fx * m1;
      DB[a + 1] -= fy * m1;
      DB[a + 2] -= fz * m1;
      DB[b] -= fx * m2;
      DB[b + 1] -= fy * m2;
      DB[b + 2] -= fz * m2;
      DB[c] -= fx * m3;
      DB[c + 1] -= fy * m3;
      DB[c + 2] -= fz * m3;
      hA.used = hB.used = true;
    }
  }
}
