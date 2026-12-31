/**
 * The garage: 46 real cars (realcars.ts, written from the tables in tools/blender/real) and seven
 * original ones, described here. The body curves are the single source of truth: the physics
 * lattice is built from them and so are the Blender models (tools/blender/crumple_cars.py reads
 * the original seven through tools/crumple-export-specs.ts). Coordinates (car local, metres):
 * x right, y up, −z forward; ground at y = 0, the middle of the wheelbase at z = 0.
 */
import { REAL_CARS } from './realcars';

export type Pt = [number, number];

export interface ShapeParams {
  /** Front bumper and rear bumper z. */
  zF: number;
  zR: number;
  halfW: number;
  roofHalfW: number;
  /** Side-view outlines as [z, y] points, front to rear. */
  top: Pt[];
  belt: Pt[];
  bottom: Pt[];
  /** Glasshouse: windshield base, roof front, roof rear, rear glass base. */
  cabin: [number, number, number, number];
  /** B-pillar z (and an optional C-pillar for long cabins). */
  pillars: number[];
  /** Plan-view rounding at nose / tail (metres over which the width tapers). */
  noseRound: number;
  tailRound: number;
  /** Open load bed (pickup) from this z to the tail: drawn as a covered bed. */
  bed?: number;
}

/** Menu groups, in order. */
export const GROUPS = { super: 'Supercars', hyper: 'Hypercars', sport: 'Sports cars', roomy: 'Saloons, SUVs, trucks', icon: 'Icons', own: 'Originals' } as const;
export type Group = keyof typeof GROUPS;

export interface EngineSpec {
  torque: number;
  peakRpm: number;
  redline: number;
  idle: number;
  inertia: number;
  sound: string;
  /** Electric motors: full torque from standstill, held to this power (W). No clutch, no idle. */
  power?: number;
}

export interface CarSpec {
  id: string;
  name: string;
  /** Maker and menu group; the original seven leave these out. */
  make?: string;
  group?: Group;
  klass: string;
  blurb: string;
  shape: ShapeParams;
  paints: string[];
  mass: number;
  frontAxle: number;
  rearAxle: number;
  track: number;
  wheelR: number;
  wheelW: number;
  /** Rear tire width as a multiple of the front. */
  rearW?: number;
  /** Spring rate (N/m) and damping (N·s/m) front / rear, bump-stop travel (m). */
  spring: [number, number];
  damp: [number, number];
  travel: number;
  arb: [number, number];
  engine: EngineSpec;
  gears: number[];
  final: number;
  reverse: number;
  drive: 'fwd' | 'rwd' | 'awd';
  brake: number;
  brakeBias: number;
  steerLock: number;
  grip: number;
  /** Cornering grip as a multiple of what road tires really give, so the cars turn eagerly. Braking and launching stay real. */
  bite: number;
  /** Rear tire grip relative to the front: above 1 the car pushes wide before it swings round. */
  rearGrip: number;
  /** Governed top speed (km/h). */
  vmax: number;
  cdA: number;
  /** Crumple strength multiplier (1 = family car). */
  strength: number;
  /** Fraction of the mass ahead of the cabin (engine). */
  engineFront: number;
  /** Share of the weight on the front wheels. */
  frontShare: number;
  /** Yaw inertia as a multiple of mass × (centre to front axle) × (centre to rear axle); road cars are near 1. */
  yawInertia: number;
  /** How firmly the steering help answers a turn that is too slow or too fast (share of front grip per share of error). */
  poise: number;
  rimStyle: number;
}

const ORIGINALS: CarSpec[] = [
  {
    id: 'aurelia',
    name: 'Aurelia GT',
    klass: 'Grand tourer',
    blurb: 'Long-hood V8 grand tourer. Fast, planted and forgiving until you get greedy with the throttle.',
    shape: {
      zF: -2.32,
      zR: 2.3,
      halfW: 0.965,
      roofHalfW: 0.61,
      top: [[-2.32, 0.42], [-2.24, 0.62], [-1.9, 0.75], [-1.3, 0.84], [-0.6, 0.9], [-0.42, 0.92], [0.34, 1.27], [0.72, 1.29], [1.68, 0.98], [2.16, 0.93], [2.3, 0.72]],
      belt: [[-2.32, 0.4], [-2.24, 0.6], [-1.7, 0.75], [-0.42, 0.87], [0.7, 0.92], [1.68, 0.95], [2.16, 0.91], [2.3, 0.7]],
      bottom: [[-2.32, 0.24], [-1.95, 0.13], [-1.4, 0.125], [1.4, 0.125], [1.95, 0.16], [2.3, 0.32]],
      cabin: [-0.42, 0.34, 0.72, 1.68],
      pillars: [],
      noseRound: 0.5,
      tailRound: 0.4,
    },
    paints: ['#8e0f1c', '#e8e6df', '#2b2e33', '#0f3d7a', '#1f6b3a', '#c99a2e'],
    mass: 1480,
    frontAxle: -1.4,
    rearAxle: 1.4,
    track: 1.62,
    wheelR: 0.36,
    wheelW: 0.26,
    spring: [62000, 68000],
    damp: [4200, 4400],
    travel: 0.11,
    arb: [24000, 13000],
    engine: { torque: 560, peakRpm: 4800, redline: 7200, idle: 850, inertia: 0.22, sound: 'v8gt' },
    gears: [3.36, 2.1, 1.48, 1.14, 0.9, 0.74],
    final: 3.45,
    reverse: 3.2,
    drive: 'rwd',
    brake: 2600,
    brakeBias: 0.62,
    steerLock: 32,
    grip: 1.1,
    bite: 2.55,
    rearGrip: 1.07,
    vmax: 300,
    cdA: 0.68,
    strength: 1.15,
    engineFront: 0.55,
    frontShare: 0.53,
    yawInertia: 0.96,
    poise: 1.2,
    rimStyle: 0,
  },
  {
    id: 'meridian',
    name: 'Covet Meridian',
    klass: 'Family sedan',
    blurb: 'Four-door front-drive sedan. Soft springs, honest brakes, crumples like a real one.',
    shape: {
      zF: -2.38,
      zR: 2.35,
      halfW: 0.9,
      roofHalfW: 0.66,
      top: [[-2.38, 0.55], [-2.3, 0.74], [-2.0, 0.85], [-1.3, 0.91], [-0.92, 0.94], [0.05, 1.44], [0.3, 1.46], [0.85, 1.42], [1.6, 1.04], [2.2, 1.0], [2.35, 0.86]],
      belt: [[-2.38, 0.53], [-2.3, 0.72], [-1.8, 0.83], [-0.92, 0.92], [0.5, 0.96], [1.6, 1.0], [2.2, 0.98], [2.35, 0.85]],
      bottom: [[-2.38, 0.3], [-2.0, 0.17], [-1.4, 0.15], [1.4, 0.15], [2.0, 0.19], [2.35, 0.36]],
      cabin: [-0.92, 0.05, 0.85, 1.6],
      pillars: [0.38],
      noseRound: 0.45,
      tailRound: 0.35,
    },
    paints: ['#9aa3ad', '#16243a', '#efefea', '#5a1520', '#2d3a2a', '#c8c2b4'],
    mass: 1350,
    frontAxle: -1.36,
    rearAxle: 1.34,
    track: 1.55,
    wheelR: 0.33,
    wheelW: 0.22,
    spring: [42000, 46000],
    damp: [3300, 3500],
    travel: 0.13,
    arb: [13000, 6000],
    engine: { torque: 215, peakRpm: 4200, redline: 6500, idle: 750, inertia: 0.17, sound: 'i4' },
    gears: [3.6, 2.08, 1.36, 1.03, 0.84, 0.69],
    final: 4.06,
    reverse: 3.4,
    drive: 'fwd',
    brake: 2000,
    brakeBias: 0.66,
    steerLock: 36,
    grip: 1.0,
    bite: 2.45,
    rearGrip: 1.06,
    vmax: 225,
    cdA: 0.68,
    strength: 1,
    engineFront: 0.6,
    frontShare: 0.635,
    yawInertia: 1.086,
    poise: 1.1,
    rimStyle: 1,
  },
  {
    id: 'kestrel',
    name: 'Ibex Kestrel',
    klass: 'Hot hatch',
    blurb: 'Short, light and eager. Turbo four, tight diff, lift-off oversteer included.',
    shape: {
      zF: -2.05,
      zR: 2.0,
      halfW: 0.88,
      roofHalfW: 0.66,
      top: [[-2.05, 0.5], [-1.98, 0.74], [-1.7, 0.85], [-1.2, 0.92], [-0.98, 0.95], [-0.02, 1.42], [0.6, 1.45], [1.55, 1.38], [1.95, 1.0], [2.0, 0.6]],
      belt: [[-2.05, 0.48], [-1.98, 0.72], [-1.5, 0.84], [-0.98, 0.93], [0.6, 0.99], [1.6, 1.02], [1.95, 0.98], [2.0, 0.6]],
      bottom: [[-2.05, 0.28], [-1.75, 0.15], [-1.3, 0.13], [1.3, 0.13], [1.8, 0.17], [2.0, 0.32]],
      cabin: [-0.98, -0.02, 1.55, 1.95],
      pillars: [0.55],
      noseRound: 0.4,
      tailRound: 0.25,
    },
    paints: ['#d8261f', '#f3f3ef', '#1e1e22', '#1e5bc6', '#f2b705', '#4b5560'],
    mass: 1180,
    frontAxle: -1.3,
    rearAxle: 1.27,
    track: 1.54,
    wheelR: 0.32,
    wheelW: 0.22,
    spring: [48000, 44000],
    damp: [3400, 3300],
    travel: 0.11,
    arb: [15000, 15000],
    engine: { torque: 300, peakRpm: 3600, redline: 6800, idle: 800, inertia: 0.13, sound: 'i4turbo' },
    gears: [3.3, 2.12, 1.45, 1.1, 0.88, 0.75],
    final: 3.95,
    reverse: 3.3,
    drive: 'fwd',
    brake: 2100,
    brakeBias: 0.64,
    steerLock: 36,
    grip: 1.07,
    bite: 2.65,
    rearGrip: 1.03,
    vmax: 245,
    cdA: 0.68,
    strength: 0.95,
    engineFront: 0.6,
    frontShare: 0.615,
    yawInertia: 0.98,
    poise: 1.2,
    rimStyle: 2,
  },
  {
    id: 'vantor',
    name: 'Halcyon Vantor RS',
    klass: 'Sports coupe',
    blurb: 'Low, wide rear-drive coupe with a screaming V10. Respect the throttle.',
    shape: {
      zF: -2.25,
      zR: 2.2,
      halfW: 0.97,
      roofHalfW: 0.62,
      top: [[-2.25, 0.4], [-2.18, 0.58], [-1.8, 0.7], [-0.75, 0.82], [-0.45, 0.86], [0.25, 1.22], [0.6, 1.23], [1.5, 1.0], [2.05, 0.95], [2.2, 0.72]],
      belt: [[-2.25, 0.38], [-2.18, 0.56], [-1.6, 0.68], [-0.45, 0.83], [0.6, 0.9], [1.5, 0.95], [2.05, 0.93], [2.2, 0.7]],
      bottom: [[-2.25, 0.22], [-1.9, 0.12], [-1.4, 0.11], [1.4, 0.11], [1.9, 0.14], [2.2, 0.3]],
      cabin: [-0.45, 0.25, 0.6, 1.5],
      pillars: [],
      noseRound: 0.55,
      tailRound: 0.4,
    },
    paints: ['#f2b705', '#c41e1e', '#111215', '#e9eef2', '#1aa3a3', '#ff6a1a'],
    mass: 1420,
    frontAxle: -1.33,
    rearAxle: 1.32,
    track: 1.64,
    wheelR: 0.34,
    wheelW: 0.28,
    spring: [72000, 80000],
    damp: [4600, 4900],
    travel: 0.09,
    arb: [27000, 15000],
    engine: { torque: 540, peakRpm: 6200, redline: 8500, idle: 950, inertia: 0.16, sound: 'v10' },
    gears: [3.2, 2.2, 1.65, 1.3, 1.06, 0.88, 0.74],
    final: 3.5,
    reverse: 3.0,
    drive: 'rwd',
    brake: 3000,
    brakeBias: 0.6,
    steerLock: 30,
    grip: 1.16,
    bite: 2.6,
    rearGrip: 1.1,
    vmax: 325,
    cdA: 0.66,
    strength: 1.1,
    engineFront: 0.35,
    frontShare: 0.383,
    yawInertia: 1.005,
    poise: 1.15,
    rimStyle: 3,
  },
  {
    id: 'ridgeback',
    name: 'Bastion Ridgeback',
    klass: 'Pickup truck',
    blurb: 'Body-on-frame pickup, V8 and 4×4. Heavy, tall, and happiest off the tarmac.',
    shape: {
      zF: -2.75,
      zR: 2.75,
      halfW: 1.0,
      roofHalfW: 0.82,
      top: [[-2.75, 0.75], [-2.68, 1.16], [-2.35, 1.22], [-1.1, 1.3], [-0.85, 1.33], [-0.3, 1.9], [0.55, 1.92], [0.7, 1.86], [0.78, 1.3], [2.65, 1.3], [2.75, 1.2]],
      belt: [[-2.75, 0.75], [-2.68, 1.14], [-1.5, 1.25], [-0.85, 1.3], [0.7, 1.33], [0.78, 1.3], [2.65, 1.3], [2.75, 1.2]],
      bottom: [[-2.75, 0.55], [-2.4, 0.36], [-1.8, 0.32], [1.8, 0.34], [2.4, 0.4], [2.75, 0.62]],
      cabin: [-0.85, -0.3, 0.55, 0.72],
      pillars: [0.0],
      noseRound: 0.25,
      tailRound: 0.08,
      bed: 0.85,
    },
    paints: ['#2f3b46', '#b9b2a3', '#8a1d14', '#efefea', '#20252b', '#3c5a2c'],
    mass: 2250,
    frontAxle: -1.72,
    rearAxle: 1.72,
    track: 1.72,
    wheelR: 0.41,
    wheelW: 0.28,
    spring: [70000, 85000],
    damp: [5200, 5600],
    travel: 0.18,
    arb: [16000, 6000],
    engine: { torque: 500, peakRpm: 3800, redline: 6000, idle: 650, inertia: 0.3, sound: 'v8truck' },
    gears: [4.0, 2.4, 1.6, 1.2, 1.0, 0.8],
    final: 3.73,
    reverse: 3.8,
    drive: 'awd',
    brake: 3200,
    brakeBias: 0.65,
    steerLock: 34,
    grip: 1.0,
    bite: 2.35,
    rearGrip: 1.05,
    vmax: 185,
    cdA: 1.25,
    strength: 1.45,
    engineFront: 0.55,
    frontShare: 0.56,
    yawInertia: 1.06,
    poise: 1.0,
    rimStyle: 4,
  },
  {
    id: 'atlas',
    name: 'Corsa Atlas',
    klass: 'Mid-size SUV',
    blurb: 'Tall all-wheel-drive SUV. Comfortable on the interstate, alarming on the limit.',
    shape: {
      zF: -2.4,
      zR: 2.38,
      halfW: 0.96,
      roofHalfW: 0.78,
      top: [[-2.4, 0.62], [-2.32, 0.98], [-2.0, 1.06], [-1.2, 1.13], [-0.98, 1.16], [-0.05, 1.72], [1.9, 1.7], [2.3, 1.55], [2.38, 1.0]],
      belt: [[-2.4, 0.6], [-2.32, 0.96], [-1.6, 1.08], [-0.98, 1.13], [1.0, 1.18], [2.2, 1.2], [2.38, 1.0]],
      bottom: [[-2.4, 0.42], [-2.05, 0.24], [-1.5, 0.22], [1.5, 0.22], [2.05, 0.27], [2.38, 0.45]],
      cabin: [-0.98, -0.05, 2.05, 2.34],
      pillars: [0.55, 1.45],
      noseRound: 0.4,
      tailRound: 0.18,
    },
    paints: ['#3a4d5c', '#e4e2db', '#1a1b1e', '#7a2a1c', '#6c7a5c', '#b8bcc2'],
    mass: 1920,
    frontAxle: -1.43,
    rearAxle: 1.42,
    track: 1.64,
    wheelR: 0.37,
    wheelW: 0.25,
    spring: [55000, 60000],
    damp: [4300, 4600],
    travel: 0.15,
    arb: [17000, 9000],
    engine: { torque: 350, peakRpm: 4000, redline: 6400, idle: 700, inertia: 0.22, sound: 'v6' },
    gears: [4.2, 2.6, 1.7, 1.3, 1.0, 0.8, 0.66],
    final: 3.3,
    reverse: 3.6,
    drive: 'awd',
    brake: 2800,
    brakeBias: 0.64,
    steerLock: 34,
    grip: 1.01,
    bite: 2.35,
    rearGrip: 1.05,
    vmax: 215,
    cdA: 1.0,
    strength: 1.25,
    engineFront: 0.58,
    frontShare: 0.56,
    yawInertia: 1.04,
    poise: 1.05,
    rimStyle: 0,
  },
  {
    id: 'porter',
    name: 'Mulehaus Porter',
    klass: 'Panel van',
    blurb: 'Rear-drive delivery van with a towering box. Brakes are a suggestion when loaded.',
    shape: {
      zF: -2.6,
      zR: 2.6,
      halfW: 1.0,
      roofHalfW: 0.94,
      top: [[-2.6, 0.7], [-2.52, 1.02], [-2.2, 1.12], [-1.85, 1.18], [-1.7, 1.2], [-1.0, 2.15], [-0.7, 2.3], [2.5, 2.3], [2.6, 2.1]],
      belt: [[-2.6, 0.68], [-2.52, 1.0], [-2.0, 1.14], [-1.7, 1.2], [-0.4, 1.26], [2.5, 1.3], [2.6, 1.2]],
      bottom: [[-2.6, 0.45], [-2.3, 0.26], [-1.8, 0.24], [1.8, 0.28], [2.3, 0.3], [2.6, 0.42]],
      cabin: [-1.7, -0.85, 2.45, 2.55],
      pillars: [-0.2],
      noseRound: 0.3,
      tailRound: 0.06,
    },
    paints: ['#efefea', '#d9d2b8', '#2d5d8a', '#b81c1c', '#2b2b2e', '#4f7a45'],
    mass: 2100,
    frontAxle: -1.65,
    rearAxle: 1.75,
    track: 1.7,
    wheelR: 0.36,
    wheelW: 0.23,
    spring: [62000, 98000],
    damp: [4800, 6000],
    travel: 0.14,
    arb: [14000, 6000],
    engine: { torque: 330, peakRpm: 2600, redline: 4800, idle: 700, inertia: 0.3, sound: 'diesel' },
    gears: [4.4, 2.6, 1.6, 1.15, 0.9, 0.72],
    final: 3.9,
    reverse: 4.0,
    drive: 'rwd',
    brake: 2700,
    brakeBias: 0.66,
    steerLock: 38,
    grip: 0.95,
    bite: 2.3,
    rearGrip: 1.06,
    vmax: 160,
    cdA: 1.5,
    strength: 1.45,
    engineFront: 0.5,
    frontShare: 0.55,
    yawInertia: 1.08,
    poise: 1.0,
    rimStyle: 4,
  },
];

export const CARS: CarSpec[] = [...REAL_CARS, ...ORIGINALS];
export const groupOf = (c: CarSpec): Group => c.group ?? 'own';

/** Torque at full throttle (N·m). */
export function torqueAt(e: EngineSpec, rpm: number): number {
  if (e.power) return Math.min(e.torque, e.power / Math.max(1, rpm * 0.10472));
  const x = rpm / e.peakRpm;
  let k: number;
  if (x < 1) k = 0.5 + 0.5 * Math.sin((Math.PI / 2) * Math.max(0, (rpm - e.idle * 0.5) / (e.peakRpm - e.idle * 0.5)));
  else k = 1 - 0.32 * ((rpm - e.peakRpm) / (e.redline - e.peakRpm)) ** 2;
  return e.torque * Math.max(0.2, k);
}

export const carById = (id: string): CarSpec => CARS.find((c) => c.id === id) ?? CARS[0]!;
