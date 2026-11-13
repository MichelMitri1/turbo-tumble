/**
 * Built-in example scenes. Written in normalised coordinates (u across, v down, w depth) so the
 * same scene builds in the 2D and the 3D world.
 */
import { E } from './elements';
import type { Sim } from './sim';

class Kit {
  constructor(readonly sim: Sim) {}
  X(u: number): number {
    return Math.round(u * (this.sim.nx - 1));
  }
  Y(v: number): number {
    return Math.round(v * (this.sim.ny - 1));
  }
  Z(w: number): number {
    return this.sim.is3D ? Math.round(w * (this.sim.nz - 1)) : 0;
  }
  set(x: number, y: number, z: number, el: number, ctype = 0): void {
    const i = this.sim.at(x, y, z);
    if (i < 0) return;
    if (el === 0) this.sim.remove(i);
    else {
      this.sim.remove(i);
      this.sim.create(i, el);
      if (ctype) this.sim.ctype[i] = ctype;
      if (el === E.NEUTRON || el === E.PHOTON) this.sim.kick(i, 2);
    }
  }
  box(el: number, u0: number, v0: number, u1: number, v1: number, w0 = 0, w1 = 1, ctype = 0): void {
    for (let z = this.Z(w0); z <= this.Z(w1); z++)
      for (let y = this.Y(v0); y <= this.Y(v1); y++) for (let x = this.X(u0); x <= this.X(u1); x++) this.set(x, y, z, el, ctype);
  }
  /** Like box, but only fills empty cells (liquids poured into containers). */
  pour(el: number, u0: number, v0: number, u1: number, v1: number, w0 = 0, w1 = 1, ctype = 0): void {
    for (let z = this.Z(w0); z <= this.Z(w1); z++)
      for (let y = this.Y(v0); y <= this.Y(v1); y++)
        for (let x = this.X(u0); x <= this.X(u1); x++) {
          const i = this.sim.at(x, y, z);
          if (i >= 0 && this.sim.type[i] === 0) this.set(x, y, z, el, ctype);
        }
  }
  /** Sets the temperature of every `el` cell inside a box. */
  heat(el: number, T: number, u0: number, v0: number, u1: number, v1: number, w0 = 0, w1 = 1): void {
    for (let z = this.Z(w0); z <= this.Z(w1); z++)
      for (let y = this.Y(v0); y <= this.Y(v1); y++)
        for (let x = this.X(u0); x <= this.X(u1); x++) {
          const i = this.sim.at(x, y, z);
          if (i >= 0 && this.sim.type[i] === el) this.sim.temp[i] = T;
        }
  }
  /** Hollow container: floor and walls one cell thick (open top). */
  tank(el: number, u0: number, v0: number, u1: number, v1: number, w0 = 0.2, w1 = 0.8): void {
    const x0 = this.X(u0),
      x1 = this.X(u1),
      y0 = this.Y(v0),
      y1 = this.Y(v1),
      z0 = this.Z(w0),
      z1 = this.Z(w1);
    const is3 = this.sim.is3D;
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const edge = x === x0 || x === x1 || y === y1 || (is3 && (z === z0 || z === z1));
          if (edge) this.set(x, y, z, el);
        }
  }
  /** Cone (2D: triangle) standing on v = vBase, apex at vTop. */
  cone(el: number, uc: number, wc: number, vTop: number, vBase: number, halfBase: number, ctype = 0): void {
    const yT = this.Y(vTop),
      yB = this.Y(vBase);
    const cx = this.X(uc),
      cz = this.Z(wc);
    const R = halfBase * this.sim.nx;
    for (let y = yT; y <= yB; y++) {
      const r = (R * (y - yT)) / Math.max(1, yB - yT);
      if (this.sim.is3D) {
        for (let z = Math.floor(cz - r); z <= Math.ceil(cz + r); z++)
          for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++)
            if ((x - cx) ** 2 + (z - cz) ** 2 <= r * r) this.set(x, y, z, el, ctype);
      } else for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) this.set(x, y, 0, el, ctype);
    }
  }
}

export interface Demo {
  id: string;
  name: string;
  build(sim: Sim): void;
}

export const DEMOS: Demo[] = [
  {
    id: 'volcano',
    name: 'Volcano',
    build(sim) {
      const k = new Kit(sim);
      k.box(E.STONE, 0, 0.93, 1, 1);
      k.cone(E.STONE, 0.55, 0.5, 0.4, 0.93, 0.26);
      // Magma chamber and vent; an endless lava source sits in the crater and spills over the rim.
      k.cone(E.LAVA, 0.55, 0.5, 0.62, 0.9, 0.1, E.STONE);
      k.box(E.LAVA, 0.53, 0.4, 0.57, 0.66, 0.46, 0.54, E.STONE);
      k.box(0, 0.53, 0.36, 0.57, 0.39, 0.46, 0.54);
      k.box(E.CLONE, 0.535, 0.39, 0.565, 0.4, 0.47, 0.53, E.LAVA);
      k.heat(E.STONE, 900, 0.4, 0.38, 0.7, 0.92, 0.3, 0.7);
      // Lake on the left, sand and a tree on the right.
      k.tank(E.STONE, 0.02, 0.72, 0.25, 0.92, 0.1, 0.9);
      k.pour(E.WATER, 0.02, 0.76, 0.25, 0.92, 0.1, 0.9);
      k.box(E.PLANT, 0.06, 0.66, 0.08, 0.75, 0.3, 0.34);
      k.box(E.PLANT, 0.18, 0.68, 0.2, 0.75, 0.6, 0.64);
      k.box(E.SAND, 0.82, 0.86, 0.98, 0.92, 0.1, 0.9);
      k.box(E.WOOD, 0.88, 0.7, 0.9, 0.85, 0.4, 0.44);
      k.box(E.WOOD, 0.84, 0.68, 0.94, 0.7, 0.35, 0.5);
    },
  },
  {
    id: 'lab',
    name: 'Circuit lab',
    build(sim) {
      const k = new Kit(sim);
      k.box(E.WALL, 0, 0.95, 1, 1);
      // Battery → copper wire → heater under a beaker of water.
      k.box(E.BATTERY, 0.04, 0.86, 0.08, 0.94, 0.45, 0.55);
      k.box(E.WIRE, 0.08, 0.92, 0.3, 0.93, 0.48, 0.52);
      k.box(E.HEATER, 0.2, 0.87, 0.32, 0.92, 0.35, 0.65);
      k.tank(E.GLASS, 0.2, 0.62, 0.32, 0.87, 0.35, 0.65);
      k.pour(E.WATER, 0.2, 0.66, 0.32, 0.87, 0.35, 0.65);
      // Lamps strung off the same wire.
      k.box(E.WIRE, 0.08, 0.6, 0.09, 0.92, 0.48, 0.52);
      k.box(E.WIRE, 0.09, 0.6, 0.15, 0.61, 0.48, 0.52);
      for (const u of [0.1, 0.125, 0.15]) k.box(E.LAMP, u, 0.55, u + 0.012, 0.59, 0.46, 0.54);
      k.box(E.WIRE, 0.1, 0.59, 0.162, 0.6, 0.48, 0.52);
      // Ice block on a cooler-less shelf, an oil slick on water, a sand hourglass.
      k.box(E.ICE, 0.4, 0.8, 0.5, 0.94, 0.4, 0.6);
      k.tank(E.GLASS, 0.55, 0.7, 0.72, 0.94, 0.3, 0.7);
      k.pour(E.WATER, 0.55, 0.8, 0.72, 0.94, 0.3, 0.7);
      k.pour(E.OIL, 0.55, 0.74, 0.72, 0.79, 0.3, 0.7);
      // A lit fuse running into a rack of fireworks.
      k.box(E.FUSE, 0.75, 0.93, 0.97, 0.94, 0.48, 0.52);
      for (const u of [0.8, 0.85, 0.9, 0.95]) k.box(E.FIREWORK, u, 0.9, u + 0.012, 0.92, 0.47, 0.53);
      k.heat(E.FUSE, 400, 0.75, 0.93, 0.76, 0.94, 0.48, 0.52);
    },
  },
  {
    id: 'reactor',
    name: 'Reactor',
    build(sim) {
      const k = new Kit(sim);
      k.box(E.WALL, 0, 0.95, 1, 1);
      k.tank(E.TITANIUM, 0.3, 0.45, 0.7, 0.94, 0.25, 0.75);
      k.box(E.PLUTONIUM, 0.46, 0.7, 0.54, 0.93, 0.45, 0.55);
      k.box(E.URANIUM, 0.36, 0.78, 0.39, 0.93, 0.45, 0.55);
      k.box(E.URANIUM, 0.61, 0.78, 0.64, 0.93, 0.45, 0.55);
      k.pour(E.WATER, 0.3, 0.5, 0.7, 0.94, 0.25, 0.75);
      k.box(E.GLASS, 0.3, 0.44, 0.7, 0.45, 0.25, 0.75);
      k.box(E.NEUTRON, 0.5, 0.6, 0.5, 0.6, 0.5, 0.5);
    },
  },
  {
    id: 'storm',
    name: 'Sand & water',
    build(sim) {
      const k = new Kit(sim);
      k.box(E.STONE, 0, 0.96, 1, 1);
      k.box(E.SAND, 0.05, 0.1, 0.35, 0.3, 0.2, 0.8);
      k.box(E.WATER, 0.6, 0.05, 0.95, 0.35, 0.2, 0.8);
      k.box(E.SALT, 0.4, 0.05, 0.55, 0.12, 0.3, 0.7);
      k.box(E.WOOD, 0.1, 0.7, 0.9, 0.72, 0.1, 0.9);
      k.box(E.SEED, 0.2, 0.6, 0.3, 0.62, 0.3, 0.7);
      k.box(E.DUST, 0.45, 0.4, 0.55, 0.5, 0.4, 0.6);
    },
  },
];
