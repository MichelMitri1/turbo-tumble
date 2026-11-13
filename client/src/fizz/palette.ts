/**
 * Particle colours shared by the 2D and 3D renderers: element colour + per-particle shade,
 * fire/spark/lamp effects, incandescence for hot matter, and the heat / pressure / velocity views.
 */
import { ALPHA, CB, CG, CR, E, F, FLAGS, ST, STATE } from './elements';
import type { Sim } from './sim';

export const VIEW = { NORMAL: 0, HEAT: 1, PRESSURE: 2, VELOCITY: 3 } as const;
export const VIEW_NAMES = ['Normal', 'Heat', 'Pressure', 'Air flow'];

/** Output of colorOf: 0..255 channels, opacity 0..1, glow 0..1. */
export const out = { r: 0, g: 0, b: 0, a: 1, glow: 0 };

const EMBER_COLORS = [
  [255, 70, 70],
  [80, 255, 120],
  [90, 150, 255],
  [255, 220, 60],
  [230, 90, 255],
  [80, 240, 255],
  [255, 255, 255],
];

// Heat colormap on a square-root temperature scale (-273 °C … 9725 °C).
const HEAT_LUT = new Uint8Array(256 * 3);
{
  const stops: [number, number, number, number][] = [
    [0, 0, 0, 70],
    [0.09, 0, 40, 255],
    [0.165, 0, 150, 150],
    [0.2, 40, 200, 40],
    [0.28, 230, 220, 0],
    [0.4, 255, 120, 0],
    [0.6, 255, 20, 40],
    [0.8, 255, 120, 220],
    [1, 255, 255, 255],
  ];
  for (let k = 0; k < 256; k++) {
    const u = k / 255;
    let s = 0;
    while (s < stops.length - 2 && u > stops[s + 1]![0]) s++;
    const [u0, r0, g0, b0] = stops[s]!;
    const [u1, r1, g1, b1] = stops[s + 1]!;
    const f = Math.min(1, Math.max(0, (u - u0) / (u1 - u0)));
    HEAT_LUT[k * 3] = r0 + (r1 - r0) * f;
    HEAT_LUT[k * 3 + 1] = g0 + (g1 - g0) * f;
    HEAT_LUT[k * 3 + 2] = b0 + (b1 - b0) * f;
  }
}
export function heatIndex(T: number): number {
  const u = Math.sqrt(Math.max(0, T + 273.15) / 10000);
  return Math.min(255, (u * 255) | 0) * 3;
}
export { HEAT_LUT };

/** Colour of particle cell i (type t) in the normal view. */
export function colorOf(sim: Sim, i: number, t: number): void {
  let r = CR[t]!,
    g = CG[t]!,
    b = CB[t]!;
  let a = ALPHA[t]!,
    glow = FLAGS[t]! & F.GLOW ? 1 : 0;
  const sh = sim.shade[i]!;
  r += sh;
  g += sh;
  b += sh;
  const T = sim.temp[i]!;
  switch (t) {
    case E.FIRE: {
      const f = Math.min(1, sim.life[i]! / 45);
      const h = Math.min(1, Math.max(0, (T - 600) / 1500));
      r = 255;
      g = 40 + 170 * f + 60 * h;
      b = 10 + 60 * f * f + 120 * h * h;
      a = 0.35 + 0.6 * f;
      break;
    }
    case E.PLASMA: {
      const f = Math.min(1, sim.life[i]! / 40);
      r = 200 + 55 * f;
      g = 120 + 120 * f;
      b = 255;
      break;
    }
    case E.SMOKE:
      a = Math.min(0.55, sim.life[i]! / 260);
      break;
    case E.LAVA: {
      const ct = sim.ctype[i]!;
      const k = Math.min(1, Math.max(0, (T - 700) / 1400));
      r = 200 + 55 * k;
      g = 50 + 150 * k * k + (ct === E.GLASS ? 30 : 0);
      b = 10 + 60 * k * k * k;
      glow = 0.55 + 0.45 * k;
      break;
    }
    case E.EMBER:
    case E.FIREWORK: {
      if (t === E.FIREWORK && sim.tmp[i] !== 1) break;
      const c = EMBER_COLORS[sim.ctype[i]! % EMBER_COLORS.length]!;
      const f = t === E.EMBER ? Math.min(1, sim.life[i]! / 50) : 1;
      r = c[0]! * f;
      g = c[1]! * f;
      b = c[2]! * f;
      glow = 1;
      break;
    }
    case E.LAMP:
      if (sim.tmp[i]! > 0) {
        r = 255;
        g = 238;
        b = 160;
        glow = 1;
      }
      break;
    case E.SENSOR:
      if (sim.tmp[i]! > 0) {
        r = 255;
        g = 255;
        b = 90;
        glow = 0.6;
      }
      break;
    case E.SPONGE: {
      const w = Math.min(1, sim.tmp[i]! / 40);
      r -= 90 * w;
      g -= 90 * w;
      b -= 30 * w;
      break;
    }
    case E.CLONE:
      if (sim.ctype[i]) {
        r = (r + CR[sim.ctype[i]!]!) >> 1;
        g = (g + CG[sim.ctype[i]!]!) >> 1;
        b = (b + CB[sim.ctype[i]!]!) >> 1;
      }
      break;
  }
  const st = STATE[t]!;
  // Glowing hot (anything that isn't a gas or energy).
  if (st !== ST.GAS && st !== ST.ENERGY && T > 480 && t !== E.LAVA) {
    const k = Math.min(1, (T - 480) / 1600);
    const br = 255,
      bg = 60 + 195 * k * k,
      bb = 20 + 200 * k * k * k;
    r = r * (1 - k) + br * k;
    g = g * (1 - k) + bg * k;
    b = b * (1 - k) + bb * k;
    if (k > glow) glow = k;
  }
  if (sim.burn[i]! > 0) {
    const fl = 0.5 + 0.5 * Math.random();
    r = r * 0.4 + 255 * 0.6;
    g = g * 0.4 + 120 * fl * 0.6;
    b = b * 0.4;
    glow = Math.max(glow, 0.7);
  }
  const s = sim.spark[i]!;
  if (s) {
    const k = s >= 4 ? 1 : 0.5;
    r = r * (1 - k) + 255 * k;
    g = g * (1 - k) + 245 * k;
    b = b * (1 - k) + 140 * k;
    glow = Math.max(glow, k);
  }
  out.r = r < 0 ? 0 : r > 255 ? 255 : r;
  out.g = g < 0 ? 0 : g > 255 ? 255 : g;
  out.b = b < 0 ? 0 : b > 255 ? 255 : b;
  out.a = a;
  out.glow = glow;
}

/** Background colour of an empty cell (or a particle's tint) in the field views. */
export function fieldColor(sim: Sim, view: number, x: number, y: number, z: number): void {
  const air = sim.air;
  const c = air.cell(x, y, z);
  if (view === VIEW.PRESSURE) {
    const p = air.p[c]!;
    const k = Math.min(1, Math.abs(p) / 12);
    out.r = p > 0 ? 255 * k : 0;
    out.g = 30 * k;
    out.b = p < 0 ? 255 * k : 0;
  } else if (view === VIEW.VELOCITY) {
    const vx = air.vx[c]!,
      vy = air.vy[c]!,
      vz = air.vz[c]!;
    const m = Math.min(1, Math.sqrt(vx * vx + vy * vy + vz * vz) * 1.5);
    const ang = Math.atan2(vy, vx);
    out.r = m * 255 * (0.5 + 0.5 * Math.cos(ang));
    out.g = m * 255 * (0.5 + 0.5 * Math.cos(ang - 2.1));
    out.b = m * 255 * (0.5 + 0.5 * Math.cos(ang + 2.1));
  } else if (view === VIEW.HEAT && sim.ambient) {
    const h = heatIndex(air.t[c]!);
    out.r = HEAT_LUT[h]! * 0.35;
    out.g = HEAT_LUT[h + 1]! * 0.35;
    out.b = HEAT_LUT[h + 2]! * 0.35;
  } else {
    out.r = out.g = out.b = 0;
  }
  out.a = 1;
  out.glow = 0;
}
