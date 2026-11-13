/**
 * Fizzbox simulation: one cellular grid that is either 2D (nz = 1) or 3D. Gravity points to +y.
 * Each frame: air, sparks, then every particle once (bottom row first, alternating sweep
 * direction) — heat conduction, phase changes, burning, pressure damage, one neighbour reaction,
 * its own behaviour, and movement by state (powder / liquid / gas / energy).
 */
import { Air } from './air';
import {
  ALPHA, BREAKP, BREAKTO, BURN, BURNTO, COND, CONDP, DENS, DEFT, DRAG, E, F, FLAGS, FLAME, FREEZE, HIT, HITO, IGN,
  LIFE0, LIFE1, LOT, LOTO, MOLTEN, SPREAD, ST, STATE, TOOL,
} from './elements';

export const SPK_ON = 4;
export const TMAX = 9725;
export const TMIN = -273.15;

// xorshift32 — much cheaper than Math.random in the hot loop.
let seed = (Math.random() * 0xffffffff) >>> 0 || 1;
export function rand(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return (seed >>> 0) / 4294967296;
}
const ri = (n: number): number => (rand() * n) | 0;

const SPARK_IGNITES = new Set([E.C4, E.NITRO, E.GUNPOWDER, E.FUSE, E.FIREWORK, E.HYDROGEN, E.METHANE, E.OXYGEN, E.DUST]);

export interface Snapshot {
  nx: number;
  ny: number;
  nz: number;
  type: Uint8Array;
  ctype: Uint8Array;
  temp: Float32Array;
  life: Int16Array;
  tmp: Int16Array;
  burn: Uint16Array;
  shade: Int8Array;
}

export class Sim {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly n: number;
  readonly sxy: number;
  readonly is3D: boolean;
  readonly type: Uint8Array;
  readonly ctype: Uint8Array;
  readonly temp: Float32Array;
  readonly life: Int16Array;
  readonly tmp: Int16Array;
  readonly burn: Uint16Array;
  readonly spark: Uint8Array;
  readonly stamp: Uint32Array;
  readonly shade: Int8Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly air: Air;
  frame = 0;
  count = 0;
  airOn = true;
  heatOn = true;
  ambient = false;
  private sparks: number[] = [];
  private lifeCells: number[] = [];
  private readonly lifeCnt: Uint8Array;
  // Reaction / heat neighbourhood.
  private readonly ndx: number[];
  private readonly ndy: number[];
  private readonly ndz: number[];
  // Sideways directions (x, z).
  private readonly lx: number[];
  private readonly lz: number[];

  constructor(nx: number, ny: number, nz = 1) {
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.sxy = nx * ny;
    this.n = nx * ny * nz;
    this.is3D = nz > 1;
    const n = this.n;
    this.type = new Uint8Array(n);
    this.ctype = new Uint8Array(n);
    this.temp = new Float32Array(n).fill(22);
    this.life = new Int16Array(n);
    this.tmp = new Int16Array(n);
    this.burn = new Uint16Array(n);
    this.spark = new Uint8Array(n);
    this.stamp = new Uint32Array(n);
    this.shade = new Int8Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.vz = new Float32Array(n);
    this.lifeCnt = new Uint8Array(n);
    this.air = new Air(nx, ny, nz);
    if (this.is3D) {
      this.ndx = [1, -1, 0, 0, 0, 0];
      this.ndy = [0, 0, 1, -1, 0, 0];
      this.ndz = [0, 0, 0, 0, 1, -1];
      this.lx = [1, -1, 0, 0];
      this.lz = [0, 0, 1, -1];
    } else {
      this.ndx = [1, -1, 0, 0, 1, 1, -1, -1];
      this.ndy = [0, 0, 1, -1, 1, -1, 1, -1];
      this.ndz = [0, 0, 0, 0, 0, 0, 0, 0];
      this.lx = [1, -1];
      this.lz = [0, 0];
    }
  }

  at(x: number, y: number, z: number): number {
    if (x < 0 || y < 0 || z < 0 || x >= this.nx || y >= this.ny || z >= this.nz) return -1;
    return x + this.nx * (y + this.ny * z);
  }

  xyz(i: number): [number, number, number] {
    const z = (i / this.sxy) | 0;
    const r = i - z * this.sxy;
    const y = (r / this.nx) | 0;
    return [r - y * this.nx, y, z];
  }

  // ───────────────────────────── cell writes ─────────────────────────────

  /** Change a cell's element, keeping its temperature. */
  transform(i: number, t: number): void {
    const old = this.type[i]!;
    if ((FLAGS[old]! | FLAGS[t]!) & F.AIRWALL) {
      const [x, y, z] = this.xyz(i);
      const c = this.air.cell(x, y, z);
      if (FLAGS[old]! & F.AIRWALL) this.air.block[c]--;
      if (FLAGS[t]! & F.AIRWALL) this.air.block[c]++;
    }
    this.type[i] = t;
    this.ctype[i] = 0;
    this.tmp[i] = 0;
    this.burn[i] = 0;
    this.vx[i] = this.vy[i] = this.vz[i] = 0;
    const l0 = LIFE0[t]!;
    this.life[i] = l0 ? l0 + ri(LIFE1[t]! - l0 + 1) : 0;
    if (!(FLAGS[t]! & F.CONDUCT)) this.spark[i] = 0;
    if (t === 0) this.temp[i] = 22;
  }

  /** Put a fresh particle (default temperature) into a cell. */
  create(i: number, t: number): void {
    this.transform(i, t);
    this.temp[i] = DEFT[t]!;
    this.shade[i] = ri(25) - 12;
    this.stamp[i] = this.frame;
  }

  remove(i: number): void {
    this.transform(i, 0);
  }

  private swap(i: number, j: number): void {
    const { type, ctype, temp, life, tmp, burn, spark, shade, vx, vy, vz } = this;
    let a: number;
    a = type[i]!; type[i] = type[j]!; type[j] = a;
    a = ctype[i]!; ctype[i] = ctype[j]!; ctype[j] = a;
    a = temp[i]!; temp[i] = temp[j]!; temp[j] = a;
    a = life[i]!; life[i] = life[j]!; life[j] = a;
    a = tmp[i]!; tmp[i] = tmp[j]!; tmp[j] = a;
    a = burn[i]!; burn[i] = burn[j]!; burn[j] = a;
    a = spark[i]!; spark[i] = spark[j]!; spark[j] = a;
    a = shade[i]!; shade[i] = shade[j]!; shade[j] = a;
    a = vx[i]!; vx[i] = vx[j]!; vx[j] = a;
    a = vy[i]!; vy[i] = vy[j]!; vy[j] = a;
    a = vz[i]!; vz[i] = vz[j]!; vz[j] = a;
    this.stamp[i] = this.frame;
    this.stamp[j] = this.frame;
  }

  sparkAt(i: number): void {
    if (FLAGS[this.type[i]!]! & F.CONDUCT && this.spark[i] === 0) {
      this.spark[i] = SPK_ON;
      this.sparks.push(i);
    }
  }

  clear(): void {
    this.type.fill(0);
    this.ctype.fill(0);
    this.temp.fill(22);
    this.life.fill(0);
    this.tmp.fill(0);
    this.burn.fill(0);
    this.spark.fill(0);
    this.vx.fill(0);
    this.vy.fill(0);
    this.vz.fill(0);
    this.sparks = [];
    this.air.reset();
    this.air.block.fill(0);
    this.count = 0;
  }

  // ───────────────────────────── main step ─────────────────────────────

  step(): void {
    const f = ++this.frame;
    if (this.airOn) this.air.step(this.ambient);
    this.sparkStep();
    this.lifeCells.length = 0;
    const { nx, ny, nz, type, stamp } = this;
    const xr = f & 1,
      zr = (f >> 1) & 1;
    let count = 0;
    for (let y = ny - 1; y >= 0; y--)
      for (let zz = 0; zz < nz; zz++) {
        const z = zr ? nz - 1 - zz : zz;
        const row = nx * (y + ny * z);
        for (let xx = 0; xx < nx; xx++) {
          const x = xr ? nx - 1 - xx : xx;
          const i = row + x;
          const t = type[i]!;
          if (t === 0) continue;
          count++;
          if (stamp[i] === f) continue;
          this.update(i, x, y, z, t);
        }
      }
    this.count = count;
    if (this.lifeCells.length) this.lifeStep();
  }

  private update(i: number, x: number, y: number, z: number, t: number): void {
    const { temp, type, air } = this;
    this.stamp[i] = this.frame;
    const st = STATE[t]!;
    const ac = air.cell(x, y, z);

    // Heat: trade with one random neighbour, and with the air.
    if (this.heatOn && COND[t]! > 0) {
      const d = ri(this.ndx.length);
      const j = this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
      if (j >= 0) {
        const tj = type[j]!;
        if (tj && COND[tj]! > 0) {
          const k = (COND[t]! < COND[tj]! ? COND[t]! : COND[tj]!) * 0.3;
          const dT = (temp[j]! - temp[i]!) * k;
          temp[i] += dT;
          temp[j] -= dT;
        }
      }
      if (this.ambient) {
        const dT = (air.t[ac]! - temp[i]!) * COND[t]! * 0.02;
        temp[i] += dT;
        air.t[ac] -= dT * 0.25;
      } else if (st === ST.GAS && t !== E.FIRE && t !== E.PLASMA) temp[i] += (22 - temp[i]!) * 0.003;
    }

    // Phase changes.
    const T = temp[i]!;
    if (T > HIT[t]!) {
      const to = HITO[t]!;
      if (to === E.LAVA) {
        this.transform(i, E.LAVA);
        this.ctype[i] = MOLTEN[t]!;
      } else if (t === E.SALTWATER && rand() < 0.3) this.transform(i, E.SALT);
      else this.transform(i, to);
      return;
    }
    if (T < LOT[t]!) {
      this.transform(i, LOTO[t]!);
      return;
    }
    if (t === E.LAVA && T < FREEZE[this.ctype[i]! || E.STONE]!) {
      this.transform(i, this.ctype[i]! || E.STONE);
      return;
    }

    // Burning and ignition.
    if (this.burn[i]! > 0) {
      if (this.burnStep(i, x, y, z, t)) return;
    } else if (T > IGN[t]!) {
      this.ignite(i, x, y, z, t);
      if (type[i] !== t) return;
    }

    // Pressure.
    const P = air.p[ac]!;
    if (BREAKP[t]! < 1e9 && (P > BREAKP[t]! || -P > BREAKP[t]!)) {
      this.transform(i, BREAKTO[t]!);
      return;
    }
    if (t === E.GLASS) {
      const dP = P - air.pp[ac]!;
      if (dP > 1.2 || dP < -1.2) {
        this.transform(i, E.BGLASS);
        return;
      }
    }
    if (t === E.NITRO && P > 6) {
      this.explode(i, x, y, z, 20, 2600);
      return;
    }

    if (this.special(i, x, y, z, t)) return;

    // Movement.
    if (st === ST.SOLID) return;
    if (st === ST.ENERGY) {
      this.moveEnergy(i, x, y, z, t);
      return;
    }
    if (this.airOn && DRAG[t]! > 0 && this.airPush(i, x, y, z, t, ac)) return;
    if (st === ST.POWDER) this.movePowder(i, x, y, z, t);
    else if (st === ST.LIQUID) this.moveLiquid(i, x, y, z, t);
    else this.moveGas(i, x, y, z, t);
  }

  // ───────────────────────────── fire ─────────────────────────────

  private ignite(i: number, x: number, y: number, z: number, t: number): void {
    switch (t) {
      case E.C4:
        this.explode(i, x, y, z, 34, 4200);
        return;
      case E.NITRO:
        this.explode(i, x, y, z, 20, 2600);
        return;
      case E.GUNPOWDER:
        this.explode(i, x, y, z, 2.5, 1300);
        return;
      case E.HYDROGEN:
        this.explode(i, x, y, z, 5, 1600);
        return;
      case E.METHANE:
        this.explode(i, x, y, z, 3.5, 1300);
        return;
      case E.OXYGEN:
        this.explode(i, x, y, z, 1, 1600);
        return;
      case E.FIREWORK:
        if (this.tmp[i] === 0) {
          this.tmp[i] = 1;
          this.life[i] = 18 + ri(26);
          this.ctype[i] = ri(6);
        }
        return;
    }
    if (BURN[t]! > 0) this.burn[i] = Math.max(1, Math.round(BURN[t]! * (0.7 + rand() * 0.6)));
    else {
      this.transform(i, E.FIRE);
      this.temp[i] = Math.max(this.temp[i]!, FLAME[t]!);
    }
  }

  /** Returns true when the particle is gone or became something else. */
  private burnStep(i: number, x: number, y: number, z: number, t: number): boolean {
    const b = --this.burn[i];
    if (this.temp[i]! < FLAME[t]!) this.temp[i] = FLAME[t]!;
    {
      const j = this.randNb(x, y, z);
      if (j >= 0 && this.type[j] !== 0) {
        const tj = this.type[j]!;
        if (!this.burn[j] && IGN[tj]! < 1e9 && rand() < 0.5) this.temp[j] = Math.max(this.temp[j]!, IGN[tj]! + 1);
      } else if (j >= 0 && rand() < 0.4) {
        if (t === E.THERMITE && rand() < 0.35) {
          this.create(j, E.LAVA);
          this.ctype[j] = E.METAL;
          this.temp[j] = 2600;
        } else if (t === E.MAGNESIUM && rand() < 0.3) {
          this.create(j, E.EMBER);
          this.ctype[j] = 6;
          this.kick(j, 1.2);
        } else {
          this.create(j, E.FIRE);
          this.temp[j] = FLAME[t]!;
        }
      }
    }
    if (b === 0) {
      const to = BURNTO[t]!;
      if (to === 0 && rand() < 0.5) {
        this.transform(i, E.FIRE);
        this.temp[i] = FLAME[t]!;
      } else this.transform(i, to);
      return true;
    }
    return false;
  }

  /** Becomes fire or plasma at `heat` and pumps `power` into the air. */
  explode(i: number, x: number, y: number, z: number, power: number, heat: number): void {
    this.transform(i, power > 15 ? E.PLASMA : E.FIRE);
    this.temp[i] = heat;
    const c = this.air.cell(x, y, z);
    this.air.addP(c, power * (this.is3D ? 0.35 : 1));
    if (this.ambient) this.air.t[c] = Math.min(TMAX, this.air.t[c]! + heat * 0.02);
  }

  // ───────────────────────────── per-element behaviour ─────────────────────────────

  private randNb(x: number, y: number, z: number): number {
    const d = ri(this.ndx.length);
    return this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
  }

  /** Returns true when the particle should not move this frame. */
  private special(i: number, x: number, y: number, z: number, t: number): boolean {
    const { type, temp } = this;
    switch (t) {
      case E.FIRE: {
        if (temp[i]! < 500) temp[i] += 40;
        if (--this.life[i] <= 0) {
          if (rand() < 0.25) this.transform(i, E.SMOKE);
          else this.remove(i);
          return true;
        }
        const j = this.randNb(x, y, z);
        if (j >= 0) {
          const tj = type[j]!;
          if (tj === E.WATER || tj === E.SALTWATER || tj === E.CO2 || tj === E.SNOW) {
            this.remove(i);
            return true;
          }
          if (tj && !this.burn[j] && IGN[tj]! < 1e9 && rand() < 0.2) temp[j] = Math.max(temp[j]!, IGN[tj]! + 1);
        }
        return false;
      }
      case E.PLASMA:
        if (--this.life[i] <= 0) {
          this.transform(i, E.FIRE);
          return true;
        }
        return false;
      case E.SMOKE:
        if (--this.life[i] <= 0) {
          this.remove(i);
          return true;
        }
        return false;
      case E.CEMENT:
        if (--this.life[i] <= 0) {
          this.transform(i, E.STONE);
          return true;
        }
        return false;
      case E.WATER:
      case E.SALTWATER: {
        const j = this.randNb(x, y, z);
        if (j < 0) return false;
        const tj = type[j]!;
        if (tj === E.LAVA && rand() < 0.15) {
          this.transform(i, E.STEAM);
          temp[i] = 120;
          this.transform(j, this.ctype[j]! || E.STONE);
          return true;
        }
        if (t === E.WATER && tj === E.SALT && rand() < 0.03) {
          this.remove(j);
          this.transform(i, E.SALTWATER);
          return true;
        }
        return false;
      }
      case E.SALT: {
        const j = this.randNb(x, y, z);
        if (j >= 0 && type[j] === E.ICE && rand() < 0.02) this.transform(j, E.WATER);
        return false;
      }
      case E.PLANT: {
        const j = this.randNb(x, y, z);
        if (j >= 0 && (type[j] === E.WATER || type[j] === E.SALTWATER) && rand() < (this.is3D ? 0.012 : 0.04)) this.transform(j, E.PLANT);
        return false;
      }
      case E.SEED: {
        const j = this.randNb(x, y, z);
        if (j >= 0 && type[j] === E.WATER) {
          this.transform(i, E.PLANT);
          this.transform(j, E.PLANT);
          return true;
        }
        return false;
      }
      case E.VINE: {
        if (rand() < 0.03) {
          const j = this.randNb(x, y, z);
          if (j >= 0 && type[j] === 0) {
            this.create(j, E.VINE);
            temp[j] = temp[i]!;
          }
        }
        return false;
      }
      case E.SPONGE: {
        const j = this.randNb(x, y, z);
        if (j < 0) return false;
        const tj = type[j]!;
        if ((tj === E.WATER || tj === E.SALTWATER) && this.tmp[i]! < 40) {
          this.remove(j);
          this.tmp[i]++;
        } else if (tj === 0 && this.tmp[i]! > 0 && temp[i]! > 100) {
          this.create(j, E.STEAM);
          this.tmp[i]--;
        }
        return false;
      }
      case E.ACID: {
        const j = this.randNb(x, y, z);
        if (j < 0) return false;
        const tj = type[j]!;
        if (tj && !(FLAGS[tj]! & (F.ACIDPROOF | F.INDESTR)) && rand() < 0.12) {
          if (rand() < 0.15) this.transform(j, E.SMOKE);
          else this.remove(j);
          temp[i] += 6;
          if (--this.life[i] <= 0) {
            this.remove(i);
            return true;
          }
        }
        return false;
      }
      case E.CLONE: {
        const ct = this.ctype[i]!;
        for (let d = 0; d < this.ndx.length; d++) {
          const j = this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
          if (j < 0) continue;
          const tj = type[j]!;
          if (!ct) {
            if (tj && !(FLAGS[tj]! & F.NOCLONE) && tj !== E.FIRE) {
              this.ctype[i] = tj;
              break;
            }
          } else if (tj === 0 && rand() < 0.5) {
            this.create(j, ct);
            if (STATE[ct] === ST.ENERGY) this.kick(j, 2);
          }
        }
        return true;
      }
      case E.VOID:
      case E.BLACKHOLE: {
        if (t === E.BLACKHOLE) {
          const c = this.air.cell(x, y, z);
          if (this.air.p[c]! > -20) this.air.addP(c, -2);
        }
        for (let d = 0; d < this.ndx.length; d++) {
          const j = this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
          if (j >= 0 && type[j] && !(FLAGS[type[j]!]! & F.INDESTR)) this.remove(j);
        }
        return true;
      }
      case E.WHITEHOLE: {
        const c = this.air.cell(x, y, z);
        if (this.air.p[c]! < 20) this.air.addP(c, 2);
        return true;
      }
      case E.VENT: {
        const c = this.air.cell(x, y, z);
        const a = y >= 4 ? c - this.air.ax : c;
        this.air.vy[a] -= 0.35;
        return true;
      }
      case E.BATTERY:
        for (let d = 0; d < this.ndx.length; d++) {
          const j = this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
          if (j >= 0) this.sparkAt(j);
        }
        return true;
      case E.SENSOR: {
        let hit = false;
        for (let d = 0; d < this.ndx.length && !hit; d++) {
          const j = this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
          if (j >= 0) {
            const s = STATE[type[j]!]!;
            hit = s === ST.POWDER || s === ST.LIQUID || s === ST.GAS || s === ST.ENERGY;
          }
        }
        if (hit) {
          this.tmp[i] = 8;
          for (let d = 0; d < this.ndx.length; d++) {
            const j = this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
            if (j >= 0) this.sparkAt(j);
          }
        } else if (this.tmp[i]! > 0) this.tmp[i]--;
        return true;
      }
      case E.LAMP:
        if (this.tmp[i]! > 0) this.tmp[i]--;
        return true;
      case E.URANIUM:
        temp[i] += 0.04;
        if (this.tmp[i]! > 0) {
          this.tmp[i] = 0;
          this.emit(x, y, z, E.NEUTRON, 2);
        }
        if (rand() < 0.0006) this.emit(x, y, z, E.NEUTRON, 2);
        return false;
      case E.PLUTONIUM:
        if (this.tmp[i]! > 0) {
          this.tmp[i] = 0;
          this.fission(i);
          return type[i] !== E.PLUTONIUM;
        }
        if (rand() < 0.0004) this.emit(x, y, z, E.NEUTRON, 2);
        return false;
      case E.VIRUS: {
        const j = this.randNb(x, y, z);
        if (j >= 0) {
          const tj = type[j]!;
          if (tj && tj !== E.VIRUS && !(FLAGS[tj]! & (F.NOCLONE | F.INDESTR)) && STATE[tj] !== ST.ENERGY && tj !== E.FIRE && rand() < 0.035) {
            this.transform(j, E.VIRUS);
            this.stamp[j] = this.frame;
          }
        }
        return false;
      }
      case E.LIFE:
        if ((this.frame & 1) === 0) this.lifeCells.push(i);
        return true;
      case E.FIREWORK:
        if (this.tmp[i] === 1) {
          this.flyFirework(i, x, y, z);
          return true;
        }
        return false;
      case E.CO2: {
        const j = this.randNb(x, y, z);
        if (j >= 0 && type[j] === E.FIRE) this.remove(j);
        return false;
      }
    }
    return false;
  }

  private flyFirework(i: number, x: number, y: number, z: number): void {
    if (--this.life[i] <= 0) {
      this.burst(i, x, y, z);
      return;
    }
    const up = this.at(x + (rand() < 0.15 ? ri(3) - 1 : 0), y - 1, z);
    if (up < 0 || (this.type[up] !== 0 && STATE[this.type[up]!] !== ST.GAS)) {
      this.burst(i, x, y, z);
      return;
    }
    if (this.type[up] !== 0) this.remove(up);
    this.swap(i, up);
    if (rand() < 0.7) {
      this.create(i, rand() < 0.5 ? E.FIRE : E.SMOKE);
      this.life[i] = 6 + ri(8);
    }
  }

  private burst(i: number, x: number, y: number, z: number): void {
    const color = this.ctype[i]!;
    this.explode(i, x, y, z, 3, 900);
    const n = this.is3D ? 70 : 34;
    for (let k = 0; k < n; k++) {
      const j = this.emit(x, y, z, E.EMBER, 1 + rand() * 1.8, 2);
      if (j >= 0) this.ctype[j] = color;
    }
  }

  /** Random unit direction (2D in the xy plane). */
  private randDir(out: number[]): void {
    if (this.is3D) {
      const u = rand() * 2 - 1,
        a = rand() * Math.PI * 2,
        s = Math.sqrt(1 - u * u);
      out[0] = s * Math.cos(a);
      out[1] = u;
      out[2] = s * Math.sin(a);
    } else {
      const a = rand() * Math.PI * 2;
      out[0] = Math.cos(a);
      out[1] = Math.sin(a);
      out[2] = 0;
    }
  }
  private dirBuf = [0, 0, 0];

  /** Spawn an energy particle near (x,y,z) flying outward; returns its cell or -1. */
  emit(x: number, y: number, z: number, t: number, speed: number, reach = 1): number {
    const d = this.dirBuf;
    this.randDir(d);
    if (t === E.NEUTRON) return this.neutronRay(x, y, z, d, speed);
    for (let r = 1; r <= reach + 1; r++) {
      const j = this.at(Math.round(x + d[0]! * r), Math.round(y + d[1]! * r), Math.round(z + d[2]! * r));
      if (j < 0) return -1;
      if (this.type[j] === 0) {
        this.create(j, t);
        this.vx[j] = d[0]! * speed;
        this.vy[j] = d[1]! * speed;
        this.vz[j] = d[2]! * speed;
        return j;
      }
    }
    return -1;
  }

  /**
   * A neutron leaving packed matter: walk the ray until it finds open space (and becomes a real
   * particle there), gets absorbed, or strikes plutonium (which then fissions on its next update).
   */
  private neutronRay(x: number, y: number, z: number, d: Float32Array | number[], speed: number): number {
    const { type } = this;
    for (let r = 1; r <= 40; r++) {
      const j = this.at(Math.round(x + d[0]! * r), Math.round(y + d[1]! * r), Math.round(z + d[2]! * r));
      if (j < 0) return -1;
      const tj = type[j]!;
      if (tj === 0) {
        this.create(j, E.NEUTRON);
        this.vx[j] = d[0]! * speed;
        this.vy[j] = d[1]! * speed;
        this.vz[j] = d[2]! * speed;
        return j;
      }
      if (this.absorb(j, tj)) return -1;
    }
    return -1;
  }

  /** What matter does to a neutron passing through it. True = the neutron is gone. */
  private absorb(j: number, tj: number): boolean {
    if (tj === E.PLUTONIUM) {
      if (rand() < 0.12) {
        this.tmp[j] = 1;
        return true;
      }
      return false;
    }
    if (tj === E.URANIUM) {
      if (rand() < 0.25) {
        this.temp[j] = Math.min(TMAX, this.temp[j]! + 80);
        if (rand() < 0.5) this.tmp[j] = 1;
        return true;
      }
      return false;
    }
    if (tj === E.WATER || tj === E.SALTWATER) return rand() < 0.015;
    if (FLAGS[tj]! & F.INDESTR) return true;
    return rand() < 0.004;
  }

  /** Give a freshly created energy particle a random velocity. */
  kick(j: number, speed: number): void {
    const d = this.dirBuf;
    this.randDir(d);
    this.vx[j] = d[0]! * speed;
    this.vy[j] = d[1]! * speed;
    this.vz[j] = d[2]! * speed;
  }

  private fission(j: number): void {
    const [x, y, z] = this.xyz(j);
    this.temp[j] = Math.min(TMAX, this.temp[j]! + 400);
    this.air.addP(this.air.cell(x, y, z), 1.5);
    const k = 2 + ri(2);
    for (let q = 0; q < k; q++) this.emit(x, y, z, E.NEUTRON, 2.2, 2);
    if (this.temp[j]! > 4000) this.explode(j, x, y, z, 40, 9000);
  }

  // ───────────────────────────── electricity ─────────────────────────────

  private sparkStep(): void {
    const list = this.sparks;
    this.sparks = [];
    const { type, spark, temp } = this;
    for (let q = 0; q < list.length; q++) {
      const i = list[q]!;
      const t = type[i]!;
      const s = spark[i]!;
      if (!(FLAGS[t]! & F.CONDUCT) || s === 0) {
        spark[i] = 0;
        continue;
      }
      if (s === SPK_ON) {
        if (t === E.HEATER) temp[i] = Math.min(900, temp[i]! + 20);
        else if (t === E.COOLER) temp[i] = Math.max(TMIN, temp[i]! - 30);
        else if (t === E.LAMP) this.tmp[i] = 24;
        const [x, y, z] = this.xyz(i);
        for (let d = 0; d < this.ndx.length; d++) {
          const j = this.at(x + this.ndx[d]!, y + this.ndy[d]!, z + this.ndz[d]!);
          if (j < 0) continue;
          const tj = type[j]!;
          if (FLAGS[tj]! & F.CONDUCT) {
            if (spark[j] === 0 && rand() < CONDP[tj]!) {
              spark[j] = SPK_ON;
              this.sparks.push(j);
            }
          } else if (SPARK_IGNITES.has(tj) && rand() < 0.3) temp[j] = Math.max(temp[j]!, IGN[tj]! + 20);
        }
      }
      spark[i] = s - 1;
      if (s - 1 > 0) this.sparks.push(i);
    }
  }

  // ───────────────────────────── life ─────────────────────────────

  private lifeStep(): void {
    const cells = this.lifeCells;
    const cnt = this.lifeCnt;
    const touched: number[] = [];
    const is3 = this.is3D;
    const R = 1;
    for (const i of cells) {
      const [x, y, z] = this.xyz(i);
      for (let dz = is3 ? -R : 0; dz <= (is3 ? R : 0); dz++)
        for (let dy = -R; dy <= R; dy++)
          for (let dx = -R; dx <= R; dx++) {
            if (!dx && !dy && !dz) continue;
            const j = this.at(x + dx, y + dy, z + dz);
            if (j < 0) continue;
            if (cnt[j] === 0) touched.push(j);
            cnt[j]++;
          }
    }
    for (const i of cells) if (cnt[i] === 0) this.remove(i);
    for (const j of touched) {
      const c = cnt[j]!;
      cnt[j] = 0;
      const tj = this.type[j]!;
      if (tj === E.LIFE) {
        const live = is3 ? c >= 5 && c <= 7 : c === 2 || c === 3;
        if (!live) this.remove(j);
      } else if (tj === 0 && (is3 ? c === 6 : c === 3)) this.create(j, E.LIFE);
    }
  }

  // ───────────────────────────── movement ─────────────────────────────

  /** Can element t move into cell j? dir: 1 down, -1 up, 0 sideways. */
  private canMove(t: number, j: number, dir: number): boolean {
    const tj = this.type[j]!;
    if (tj === 0) return true;
    const sj = STATE[tj]!;
    if (sj === ST.SOLID || sj === ST.ENERGY || sj === ST.POWDER) return false;
    if (dir === 1) return DENS[t]! > DENS[tj]! && (sj === ST.GAS || rand() < 0.5);
    if (dir === -1) return DENS[t]! < DENS[tj]! && (STATE[t] === ST.GAS || rand() < 0.3);
    return sj === ST.GAS && STATE[t] !== ST.GAS;
  }

  private movePowder(i: number, x: number, y: number, z: number, t: number): void {
    const d = this.at(x, y + 1, z);
    if (d < 0) return;
    if (this.canMove(t, d, 1)) {
      this.swap(i, d);
      return;
    }
    const nl = this.lx.length;
    const k0 = ri(nl);
    for (let k = 0; k < 2; k++) {
      const q = (k0 + k * (nl === 2 ? 1 : 1 + ri(nl - 1))) % nl;
      const j = this.at(x + this.lx[q]!, y + 1, z + this.lz[q]!);
      if (j >= 0 && this.canMove(t, j, 1)) {
        this.swap(i, j);
        return;
      }
    }
  }

  private moveLiquid(i: number, x: number, y: number, z: number, t: number): void {
    const d = this.at(x, y + 1, z);
    if (d >= 0 && this.canMove(t, d, 1)) {
      this.swap(i, d);
      return;
    }
    // Lighter than what is above? Rise (oil through water).
    const u = this.at(x, y - 1, z);
    if (u >= 0 && STATE[this.type[u]!] === ST.LIQUID && DENS[this.type[u]!]! > DENS[t]! && rand() < 0.3) {
      this.swap(i, u);
      return;
    }
    const nl = this.lx.length;
    const q = ri(nl);
    const ddx = this.lx[q]!,
      ddz = this.lz[q]!;
    if (d >= 0) {
      const j = this.at(x + ddx, y + 1, z + ddz);
      if (j >= 0 && this.canMove(t, j, 1)) {
        this.swap(i, j);
        return;
      }
    }
    // Flow sideways up to SPREAD cells.
    let best = -1;
    const s = SPREAD[t]!;
    for (let k = 1; k <= s; k++) {
      const j = this.at(x + ddx * k, y, z + ddz * k);
      if (j < 0 || !this.canMove(t, j, 0)) break;
      best = j;
      const below = this.at(x + ddx * k, y + 1, z + ddz * k);
      if (below >= 0 && this.type[below] === 0) break;
    }
    if (best >= 0) this.swap(i, best);
  }

  private moveGas(i: number, x: number, y: number, z: number, t: number): void {
    let buoy = (0.0012 - DENS[t]!) / 0.0012;
    buoy += (this.temp[i]! - 100) / 800;
    if (buoy > 1) buoy = 1;
    else if (buoy < -1) buoy = -1;
    const r = rand();
    let j: number,
      dir = 0;
    if (r < 0.45) {
      dir = rand() < 0.5 + 0.45 * buoy ? -1 : 1;
      j = this.at(x, y + dir, z);
    } else {
      const q = ri(this.lx.length);
      j = this.at(x + this.lx[q]!, y, z + this.lz[q]!);
    }
    if (j < 0) return;
    const tj = this.type[j]!;
    if (tj === 0) this.swap(i, j);
    else if (dir !== 0 && STATE[tj] === ST.GAS && (dir === -1 ? DENS[t]! < DENS[tj]! : DENS[t]! > DENS[tj]!) && rand() < 0.5) this.swap(i, j);
    else if (dir === -1 && STATE[tj] === ST.LIQUID && rand() < 0.5) this.swap(i, j);
  }

  /** Air drags light things along. Returns true when it moved the particle. */
  private airPush(i: number, x: number, y: number, z: number, t: number, ac: number): boolean {
    const air = this.air;
    const k = DRAG[t]! * 0.8;
    const ax = air.vx[ac]! * k,
      ay = air.vy[ac]! * k,
      az = this.is3D ? air.vz[ac]! * k : 0;
    const dx = Math.abs(ax) > rand() ? Math.sign(ax) : 0;
    const dy = Math.abs(ay) > rand() ? Math.sign(ay) : 0;
    const dz = Math.abs(az) > rand() ? Math.sign(az) : 0;
    if (!(dx | dy | dz)) return false;
    const j = this.at(x + dx, y + dy, z + dz);
    if (j < 0) return false;
    const tj = this.type[j]!;
    if (tj === 0 || (STATE[tj] === ST.GAS && STATE[t] !== ST.GAS)) {
      this.swap(i, j);
      return true;
    }
    return false;
  }

  private moveEnergy(i: number, x: number, y: number, z: number, t: number): void {
    if (--this.life[i] <= 0) {
      this.remove(i);
      return;
    }
    const { vx, vy, vz, type } = this;
    if (t === E.EMBER) {
      vy[i] += 0.035;
      vx[i] *= 0.985;
      vz[i] *= 0.985;
    }
    const sp = Math.max(Math.abs(vx[i]!), Math.abs(vy[i]!), Math.abs(vz[i]!));
    const steps = Math.min(4, Math.ceil(sp));
    let cur = i,
      cx = x,
      cy = y,
      cz = z;
    for (let s = 0; s < steps; s++) {
      const fx = vx[cur]! / steps,
        fy = vy[cur]! / steps,
        fz = vz[cur]! / steps;
      const dx = Math.floor(fx + rand()),
        dy = Math.floor(fy + rand()),
        dz = this.is3D ? Math.floor(fz + rand()) : 0;
      if (!(dx | dy | dz)) continue;
      const j = this.at(cx + dx, cy + dy, cz + dz);
      if (j < 0) {
        this.remove(cur);
        return;
      }
      const tj = type[j]!;
      if (tj === 0) {
        this.swap(cur, j);
        cur = j;
        cx += dx;
        cy += dy;
        cz += dz;
        continue;
      }
      if (t === E.EMBER) {
        if (IGN[tj]! < 2000) this.temp[j] = Math.max(this.temp[j]!, IGN[tj]! + 10);
        this.remove(cur);
        return;
      }
      if (t === E.NEUTRON) {
        if (FLAGS[tj]! & F.INDESTR) {
          this.reflect(cur, cx, cy, cz, dx, dy, dz);
          return;
        }
        if (this.absorb(j, tj)) {
          this.remove(cur);
          return;
        }
        // Wade through liquids and gases by trading places.
        if (STATE[tj] === ST.LIQUID || STATE[tj] === ST.GAS) {
          this.swap(cur, j);
          cur = j;
          cx += dx;
          cy += dy;
          cz += dz;
          continue;
        }
      } else if (t === E.PHOTON && !(FLAGS[tj]! & F.TRANSP)) {
        if (FLAGS[tj]! & F.CONDUCT && STATE[tj] === ST.SOLID) {
          this.reflect(cur, cx, cy, cz, dx, dy, dz);
          return;
        }
        this.temp[j] = Math.min(TMAX, this.temp[j]! + 12);
        this.remove(cur);
        return;
      }
      // Pass through matter: hop to the next empty cell along the ray.
      let hopped = false;
      for (let k = 2; k <= 40; k++) {
        const h = this.at(cx + dx * k, cy + dy * k, cz + dz * k);
        if (h < 0) break;
        const th = type[h]!;
        if (th === 0) {
          this.swap(cur, h);
          cur = h;
          cx += dx * k;
          cy += dy * k;
          cz += dz * k;
          hopped = true;
          break;
        }
        if (t === E.PHOTON && !(FLAGS[th]! & F.TRANSP)) break;
        if (t === E.NEUTRON && this.absorb(h, th)) {
          this.remove(cur);
          return;
        }
      }
      if (!hopped) {
        this.remove(cur);
        return;
      }
    }
  }

  private reflect(i: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    const solid = (a: number, b: number, c: number): boolean => {
      const j = this.at(a, b, c);
      return j < 0 || this.type[j] !== 0;
    };
    let flipped = false;
    if (dx && solid(x + dx, y, z)) {
      this.vx[i] = -this.vx[i]!;
      flipped = true;
    }
    if (dy && solid(x, y + dy, z)) {
      this.vy[i] = -this.vy[i]!;
      flipped = true;
    }
    if (dz && solid(x, y, z + dz)) {
      this.vz[i] = -this.vz[i]!;
      flipped = true;
    }
    if (!flipped) {
      this.vx[i] = -this.vx[i]!;
      this.vy[i] = -this.vy[i]!;
      this.vz[i] = -this.vz[i]!;
    }
  }

  // ───────────────────────────── brush ─────────────────────────────

  /**
   * Apply an element or tool in a sphere/disc (round) or cube/square around (cx,cy,cz).
   * `wind` is the drag direction for the wind tool. `rate` < 1 places sparsely.
   */
  paint(cx: number, cy: number, cz: number, r: number, round: boolean, item: number, wind: [number, number, number] = [0, 0, 0], rate = 1): void {
    const { nx, ny, nz } = this;
    const z0 = this.is3D ? Math.max(0, Math.floor(cz - r)) : 0,
      z1 = this.is3D ? Math.min(nz - 1, Math.ceil(cz + r)) : 0;
    const r2 = (r + 0.5) * (r + 0.5);
    const air = this.air;
    if (item === TOOL.WIND || item === TOOL.VACUUM || item === TOOL.PRESSURE) {
      const seen = new Set<number>();
      for (let z = z0; z <= z1; z += 2)
        for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(ny - 1, Math.ceil(cy + r)); y += 2)
          for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(nx - 1, Math.ceil(cx + r)); x += 2) {
            const c = air.cell(x, y, z);
            if (seen.has(c)) continue;
            seen.add(c);
            if (item === TOOL.WIND) {
              air.vx[c] += wind[0] * 0.5;
              air.vy[c] += wind[1] * 0.5;
              if (this.is3D) air.vz[c] += wind[2] * 0.5;
            } else air.addP(c, item === TOOL.PRESSURE ? 1.2 : -1.2);
          }
      return;
    }
    for (let z = z0; z <= z1; z++)
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(ny - 1, Math.ceil(cy + r)); y++)
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(nx - 1, Math.ceil(cx + r)); x++) {
          if (round) {
            const ddx = x - cx,
              ddy = y - cy,
              ddz = this.is3D ? z - cz : 0;
            if (ddx * ddx + ddy * ddy + ddz * ddz > r2) continue;
          }
          const i = x + nx * (y + ny * z);
          const t = this.type[i]!;
          switch (item) {
            case TOOL.ERASE:
              if (t) this.remove(i);
              break;
            case TOOL.HEAT:
              if (t) this.temp[i] = Math.min(TMAX, this.temp[i]! + 6);
              else if (this.ambient) air.t[air.cell(x, y, z)] = Math.min(TMAX, air.t[air.cell(x, y, z)]! + 0.5);
              break;
            case TOOL.COOL:
              if (t) this.temp[i] = Math.max(TMIN, this.temp[i]! - 6);
              else if (this.ambient) air.t[air.cell(x, y, z)] = Math.max(TMIN, air.t[air.cell(x, y, z)]! - 0.5);
              break;
            case TOOL.SPARK:
              this.sparkAt(i);
              break;
            default:
              if (t === 0 && (rate >= 1 || rand() < rate)) {
                this.create(i, item);
                if (STATE[item] === ST.ENERGY) this.kick(i, item === E.EMBER ? 1 : 2.5);
              }
          }
        }
  }

  // ───────────────────────────── snapshots ─────────────────────────────

  snapshot(): Snapshot {
    return {
      nx: this.nx,
      ny: this.ny,
      nz: this.nz,
      type: this.type.slice(),
      ctype: this.ctype.slice(),
      temp: this.temp.slice(),
      life: this.life.slice(),
      tmp: this.tmp.slice(),
      burn: this.burn.slice(),
      shade: this.shade.slice(),
    };
  }

  restore(s: Snapshot): void {
    if (s.nx !== this.nx || s.ny !== this.ny || s.nz !== this.nz) throw new Error('size mismatch');
    this.type.set(s.type);
    this.ctype.set(s.ctype);
    this.temp.set(s.temp);
    this.life.set(s.life);
    this.tmp.set(s.tmp);
    this.burn.set(s.burn);
    this.shade.set(s.shade);
    this.spark.fill(0);
    this.vx.fill(0);
    this.vy.fill(0);
    this.vz.fill(0);
    this.sparks = [];
    this.air.reset();
    this.rebuildAirBlock();
    // Energy particles lost their velocity: give them a new one.
    for (let i = 0; i < this.n; i++) if (STATE[this.type[i]!] === ST.ENERGY) this.kick(i, 2);
  }

  rebuildAirBlock(): void {
    const b = this.air.block;
    b.fill(0);
    for (let i = 0; i < this.n; i++)
      if (FLAGS[this.type[i]!]! & F.AIRWALL) {
        const [x, y, z] = this.xyz(i);
        b[this.air.cell(x, y, z)]++;
      }
  }
}

/** Opacity used by the renderers (exported here to keep element data in one place). */
export { ALPHA };
