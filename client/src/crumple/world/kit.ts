/**
 * What the maps are furnished with, as plain data: buildings, props, yards, paint, fences, wires.
 * No drawing here: the server builds the same maps for its physics. How things look is in
 * render/buildings.ts and render/models.ts; what they are to a car is in the tables below.
 *
 * Local frames: x to the right, z towards the viewer; the front of a building or prop faces +z.
 */
import { Surf } from '../sim/heightfield';
import type { BuildCtx } from './mapgen';

export type Style =
  | 'shop' | 'flats' | 'house' | 'villa' | 'cabin' | 'tower' | 'office' | 'hall' | 'barn' | 'motel' | 'diner' | 'kiosk' | 'church' | 'canopy'
  | 'garage' | 'terminal' | 'hangar' | 'control' | 'pit' | 'stand' | 'school' | 'lodge' | 'chapel' | 'arcade';

export interface House {
  style: Style;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Width along the front, depth, height of the walls. */
  w: number;
  d: number;
  h: number;
  seed: number;
  wall?: string;
  color?: string;
  roof?: string;
  trim?: string;
  sign?: string;
  /** Anything a style wants to know. */
  o: Record<string, number | string | boolean>;
}
export interface Thing {
  kind: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  s: number;
  /** Which of its looks. */
  v: number;
  tint?: string;
  label?: string;
  pitch?: number;
  roll?: number;
}
export type YardKind = 'asphalt' | 'concrete' | 'gravel' | 'dirt' | 'lawn' | 'flags' | 'pavers' | 'setts' | 'sand' | 'field' | 'crop' | 'boards' | 'ice' | 'runoff';
export interface Yard {
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  kind: YardKind;
  lift: number;
}
export interface Mark {
  pts: [number, number][];
  w: number;
  col: 'white' | 'yellow' | 'blue' | 'red' | 'green' | 'black' | 'orange';
  /** Painted length, gap. */
  dash?: [number, number];
  closed?: boolean;
  /** Fill the outline instead of drawing it. */
  fill?: boolean;
}
export interface Lettering {
  text: string;
  x: number;
  z: number;
  yaw: number;
  /** Height of the letters (m). */
  h: number;
  col?: string;
  road?: string;
}
export interface Wire {
  a: [number, number, number];
  b: [number, number, number];
  sag: number;
  /** Steel cable of this thickness instead of a wire. */
  thick?: number;
}

/** A solid part: middle (x, y, z), size, turn. Cars crumple against these. */
type Part = [number, number, number, number, number, number, number?];
/** Solid props: poles, tanks, trailers, rocks… */
export const SOLID: Record<string, Part[]> = {
  container: [[0, 1.3, 0, 6.06, 2.6, 2.44]],
  container40: [[0, 1.3, 0, 12.2, 2.6, 2.44]],
  dumpster: [[0, 0.75, 0, 2.6, 1.5, 1.6]],
  hydrant: [[0, 0.4, 0, 0.3, 0.8, 0.3]],
  bollard: [[0, 0.45, 0, 0.24, 0.9, 0.24]],
  powerpole: [[0, 3, 0, 0.34, 6, 0.34]],
  pylon: [[-2.6, 2, -2.6, 0.5, 4, 0.5], [2.6, 2, -2.6, 0.5, 4, 0.5], [-2.6, 2, 2.6, 0.5, 4, 0.5], [2.6, 2, 2.6, 0.5, 4, 0.5]],
  lamp: [[0, 2, 0, 0.22, 4, 0.22]],
  lamp2: [[0, 2.5, 0, 0.3, 5, 0.3]],
  oldlamp: [[0, 1.6, 0, 0.24, 3.2, 0.24]],
  mast: [[0, 3, 0, 0.6, 6, 0.6]],
  signal: [[0, 2.5, 0, 0.26, 5, 0.26]],
  billboard: [[-2.6, 2, 0, 0.4, 4, 0.4], [2.6, 2, 0, 0.4, 4, 0.4]],
  totem: [[0, 3, 0, 1.0, 6, 0.6]],
  boulder: [[0, 0.7, 0, 2.3, 1.5, 2.0]],
  rock: [[0, 1.5, 0, 4.4, 3.2, 3.8, 0.4]],
  crag: [[0, 3, 0, 7.5, 6.5, 6.5, 0.3]],
  logpile: [[0, 0.95, 0, 6.2, 1.9, 2.6]],
  log: [[0, 0.32, 0, 4.4, 0.64, 0.6]],
  silo: [[0, 6, 0, 5.4, 12, 5.4], [0, 6, 0, 5.4, 12, 5.4, 0.785]],
  silo2: [[0, 5, 0, 4.0, 10, 4.0], [0, 5, 0, 4, 10, 4, 0.785]],
  tank: [[0, 4, 0, 11.4, 8, 11.4], [0, 4, 0, 11.4, 8, 11.4, 0.785]],
  htank: [[0, 1.6, 0, 6.4, 2.6, 2.2]],
  propane: [[0, 0.8, 0, 2.6, 1.3, 1.0]],
  cabinet: [[0, 0.75, 0, 1.1, 1.5, 0.6]],
  transformer: [[0, 1.2, 0, 2.8, 2.4, 2.0]],
  trailer: [[0, 2.35, 0, 2.55, 2.9, 13.4], [0, 0.6, 4.4, 2.3, 1.1, 2.6], [0, 0.55, -4.6, 0.8, 1.1, 0.8]],
  rig: [[0, 1.7, 0, 2.5, 3.2, 6.4]],
  bus: [[0, 1.65, 0, 2.5, 2.9, 11.6]],
  schoolbus: [[0, 1.6, 0.6, 2.4, 2.8, 9.4], [0, 1.0, -4.9, 2.1, 1.6, 1.8]],
  camper: [[0, 1.45, 0, 2.3, 2.5, 5.8]],
  caravan: [[0, 1.35, 0, 2.2, 2.3, 4.8]],
  plane: [[0, 2.6, 0, 3.6, 3.8, 30], [0, 2.2, 2, 30, 0.7, 5], [9, 1.3, 0.5, 1.8, 1.9, 3.4], [-9, 1.3, 0.5, 1.8, 1.9, 3.4], [0, 6, 13.5, 0.5, 6, 4]],
  smallplane: [[0, 1.2, 0, 1.2, 1.4, 6.8], [0, 1.9, -0.6, 10, 0.25, 1.5]],
  heli: [[0, 1.4, 0, 2.0, 2.2, 4.4], [0, 1.7, 4.4, 0.5, 0.6, 5]],
  boat: [[0, 0.9, 0, 2.3, 1.7, 6.4]],
  yacht: [[0, 1.4, 0, 4, 3.2, 13]],
  trawler: [[0, 1.8, 0, 5, 4, 15]],
  boxcar: [[0, 2.35, 0, 3.0, 4.0, 14.6]],
  hopper: [[0, 2.2, 0, 3.0, 3.8, 13.0]],
  tankcar: [[0, 2.3, 0, 2.9, 3.6, 13.6]],
  flatcar: [[0, 0.9, 0, 3.0, 0.9, 16.0]],
  loco: [[0, 2.3, 0, 3.1, 4.2, 17.0]],
  excavator: [[0, 1.6, 0, 3, 3.2, 4.4]],
  haultruck: [[0, 2.7, 0, 6, 5.2, 9.6]],
  forklift: [[0, 1.05, 0, 1.2, 2.1, 2.6]],
  turbine: [[0, 6, 0, 3.4, 12, 3.4]],
  solar: [[0, 1.2, 0, 7.8, 0.2, 3.6], [-2.8, 0.6, 0, 0.2, 1.2, 0.2], [2.8, 0.6, 0, 0.2, 1.2, 0.2]],
  pumpjack: [[0, 0.5, 0.6, 2.4, 1, 7], [0, 2.6, 0.4, 1.2, 4, 1.6]],
  watertower: [[-3, 4, -3, 0.6, 8, 0.6], [3, 4, -3, 0.6, 8, 0.6], [-3, 4, 3, 0.6, 8, 0.6], [3, 4, 3, 0.6, 8, 0.6]],
  radiomast: [[0, 4, 0, 1.6, 8, 1.6]],
  radar: [[0, 4, 0, 6, 8, 6]],
  lighthouse: [[0, 10, 0, 7, 20, 7], [0, 10, 0, 7, 20, 7, 0.785]],
  towercrane: [[0, 1, 0, 5, 2, 5], [0, 14, 0, 1.8, 26, 1.8]],
  sts: [[-9, 3, -8, 1.6, 6, 1.6], [9, 3, -8, 1.6, 6, 1.6], [-9, 3, 8, 1.6, 6, 1.6], [9, 3, 8, 1.6, 6, 1.6]],
  rtg: [[-11, 2.5, -4, 1.4, 5, 2.4], [11, 2.5, -4, 1.4, 5, 2.4], [-11, 2.5, 4, 1.4, 5, 2.4], [11, 2.5, 4, 1.4, 5, 2.4]],
  busstop: [[0, 1.3, -0.6, 4, 2.6, 0.12], [-1.95, 1.3, 0, 0.12, 2.6, 1.3], [1.95, 1.3, 0, 0.12, 2.6, 1.3]],
  portacabin: [[0, 1.4, 0, 7.2, 2.8, 2.6]],
  fountain: [[0, 0.45, 0, 7, 0.9, 7], [0, 0.45, 0, 7, 0.9, 7, 0.785], [0, 2, 0, 1.2, 4, 1.2]],
  statue: [[0, 1.2, 0, 2.6, 2.4, 2.6]],
  gazebo: [[-2, 1.4, -2, 0.25, 2.8, 0.25], [2, 1.4, -2, 0.25, 2.8, 0.25], [-2, 1.4, 2, 0.25, 2.8, 0.25], [2, 1.4, 2, 0.25, 2.8, 0.25], [0, 0.15, 0, 5, 0.3, 5]],
  marquee: [[-3.9, 1.3, -5.9, 0.2, 2.6, 0.2], [3.9, 1.3, -5.9, 0.2, 2.6, 0.2], [-3.9, 1.3, 5.9, 0.2, 2.6, 0.2], [3.9, 1.3, 5.9, 0.2, 2.6, 0.2]],
  bleachers: [[0, 1.1, 0, 10, 2.2, 3.6]],
  scoreboard: [[-3.4, 2, 0, 0.35, 4, 0.35], [3.4, 2, 0, 0.35, 4, 0.35]],
  screen: [[0, 5.5, 0, 24, 9, 1.2], [-9, 1, 0, 0.8, 2.5, 1.2], [9, 1, 0, 0.8, 2.5, 1.2], [0, 1, 0, 0.8, 2.5, 1.2]],
  wreck: [[0, 0.62, 0, 1.8, 1.2, 4.3]],
  wreckpile: [[0, 1.7, 0, 2.2, 3.4, 4.6]],
  skilift: [[0, 4, 0, 0.7, 8, 0.7]],
  gravestones: [[0, 0.4, 0, 0.8, 0.8, 0.25]],
  windmill: [[0, 4, 0, 2.0, 8, 2.0]],
  chimney: [[0, 12, 0, 4, 24, 4]],
  stonewall: [[0, 0.5, 0, 4, 1.0, 0.45]],
  hedge: [[0, 0.7, 0, 4, 1.4, 0.8]],
  parapet: [[0, 0.45, 0, 4, 0.9, 0.35]],
  guardstone: [[0, 0.35, 0, 0.4, 0.7, 0.4]],
  quaybollard: [[0, 0.3, 0, 0.5, 0.6, 0.5]],
  planter: [[0, 0.4, 0, 2.2, 0.8, 0.9]],
  gantrysign: [[-1, 3.4, 0, 0.45, 6.8, 0.45], [1, 3.4, 0, 0.45, 6.8, 0.45]],
  drum4: [[0, 0.45, 0, 1.2, 0.9, 1.2]],
  spools: [[0, 0.9, 0, 1.8, 1.8, 1.2]],
  pipes: [[0, 0.7, 0, 6, 1.4, 2.4]],
  bigpipe: [[-1.35, 1.2, 0, 0.3, 2.4, 3], [1.35, 1.2, 0, 0.3, 2.4, 3], [0, 2.45, 0, 2.6, 0.3, 3]],
  haybig: [[0, 0.7, 0, 1.4, 1.4, 1.3]],
  snowpile: [[0, 0.5, 0, 4, 1.4, 3]],
  neonsign: [[-1.6, 2, 0, 0.32, 4, 0.32], [1.2, 2, 0, 0.32, 4, 0.32]],
  guide: [[-1.36, 1.2, 0, 0.12, 2.4, 0.12], [1.36, 1.2, 0, 0.12, 2.4, 0.12]],
  welcome: [[0, 0.6, 0, 6, 1.6, 0.8]],
  powertrans: [[0, 3, 0, 0.34, 6, 0.34]],
  spire: [[0, 3.5, 0, 5.4, 8, 5]],
  arch: [[-14, 3, 0, 7.4, 9, 8.6], [14, 3, 0, 7.4, 9, 8.6], [-10, 11, 0, 7, 6, 6], [10, 11, 0, 7, 6, 6], [0, 14.6, 0, 15, 5, 6]],
  portal: [[-6, 4, -2, 7, 9, 4], [6, 4, -2, 7, 9, 4], [0, 7.6, -2, 6, 3, 4], [0, 3, -3.6, 6, 7, 0.6]],
  bridgetower: [[-10.6, 6, 0, 3, 40, 3.4], [10.6, 6, 0, 3, 40, 3.4]],
  ship: [[0, 4, 0, 24, 18, 150]],
  ferris: [[0, 1, 0, 12, 2, 8], [-5, 8, 0, 1, 16, 1], [5, 8, 0, 1, 16, 1]],
  carousel: [[0, 1.6, 0, 7, 3.2, 7]],
  tractor: [[0, 1.2, -0.1, 1.9, 2.4, 3.4]],
  dozer: [[0, 1.2, -0.2, 2.8, 2.4, 4.2]],
  mixer: [[0, 1.7, 0, 2.5, 3.2, 6.4]],
  mobilehome: [[0, 1.6, 0, 11, 3.2, 3.8]],
  crossing: [[0, 1.8, 0, 0.4, 3.6, 0.4]],
  tracklight: [[0, 1.5, 0, 1.2, 3, 0.2]],
  windsock: [[0, 3, 0, 0.2, 6, 0.2]],
  crashrig: [[-7, 3, -3, 0.3, 6, 0.3], [7, 3, -3, 0.3, 6, 0.3], [-7, 3, 3, 0.3, 6, 0.3], [7, 3, 3, 0.3, 6, 0.3]],
  flagpole: [[0, 3, 0, 0.16, 6, 0.16]],
  archway: [[-5, 2.6, 0, 0.5, 6, 0.5], [5, 2.6, 0, 0.5, 6, 0.5]],
  pump: [[0, 0.95, 0, 0.8, 1.9, 3.6]],
  pool: [[0, 0.0, 0, 9.4, 0.3, 5.4]],
  jetty: [[0, 0, 0, 2.2, 0.16, 4]],
  acunit: [[0, 0.45, 0, 1, 0.9, 1]],
  chainhigh: [[0, 1.4, 0, 2.4, 2.8, 0.12]],
};
/** Street furniture that must never end up on a carriageway: left out where a row of it runs over a road. */
const KERBSIDE = new Set(['lamp', 'lamp2', 'oldlamp', 'hydrant', 'planter', 'bollard', 'tracklight', 'marquee', 'powerpole', 'flagpole', 'quaybollard', 'hedge', 'boulder', 'rock', 'crag', 'snowpile', 'stonewall', 'totem', 'neonsign']);
/** Light things that a car sends flying: half width, how much they slow nothing and sound like: 'soft' plastic or 'hard'. */
export const LOOSE: Record<string, { r: number; soft?: boolean }> = {
  cone: { r: 0.2, soft: true },
  drum: { r: 0.3, soft: true },
  post: { r: 0.1 },
  chevron: { r: 0.3 },
  board: { r: 0.5 },
  sign: { r: 0.25 },
  bin: { r: 0.3 },
  wheelie: { r: 0.35, soft: true },
  mailbox: { r: 0.25 },
  meter: { r: 0.12 },
  bench: { r: 0.8 },
  picnic: { r: 0.9 },
  cafe: { r: 0.8 },
  parasol: { r: 0.5 },
  crate: { r: 0.45 },
  pallet: { r: 0.6 },
  hay: { r: 0.5 },
  tyres: { r: 0.4, soft: true },
  barricade: { r: 0.9 },
  newsbox: { r: 0.3 },
  aframe: { r: 0.4 },
  trolley: { r: 0.45 },
  stall: { r: 1.3 },
  deckchair: { r: 0.4 },
  surfboards: { r: 0.6 },
  phone: { r: 0.5 },
  snowman: { r: 0.45, soft: true },
  sled: { r: 0.5 },
  skis: { r: 0.4 },
  barrels: { r: 0.5 },
  flag: { r: 0.1 },
  gnome: { r: 0.15 },
  goal: { r: 1.6 },
  swing: { r: 1.6 },
  slide: { r: 1.4 },
  grill: { r: 0.4 },
  tent: { r: 1.2, soft: true },
  campfire: { r: 0.5 },
  canoe: { r: 1.2 },
  lifebuoy: { r: 0.3 },
  lobster: { r: 0.4 },
  jersey: { r: 0.6, soft: true },
  chain: { r: 1.2 },
  picket: { r: 1.1 },
  railfence: { r: 1.3 },
  slatfence: { r: 1.1 },
  rope: { r: 1.1 },
  plastic: { r: 1.0, soft: true },
  palletload: { r: 0.6 },
  canoerack: { r: 1.4 },
  nets: { r: 0.7, soft: true },
  wirefence: { r: 1.2 },
  crowd: { r: 1.1 },
  adboard: { r: 1.4 },
  roadsign: { r: 0.25 },
  plate: { r: 1.0 },
};

/** How far each building's solid body reaches: boxes in its own frame [x, y, z, w, h, d]. */
function bodies(b: House): number[][] {
  const { w, d, h } = b;
  switch (b.style) {
    case 'canopy': {
      const px = w / 2 - 1.2,
        pz = d / 2 - 1.4;
      return [[0, h, 0, w, 0.8, d], ...[[-px, -pz], [px, -pz], [-px, pz], [px, pz]].map(([x, z]) => [x!, h / 2, z!, 0.45, h, 0.45])];
    }
    case 'garage': {
      // Open parking decks: slabs, ramps, columns, parapets (see `deck` in places.ts).
      return [];
    }
    case 'motel':
      return [[0, h / 2, -1, w, h, d - 2]];
    case 'arcade':
      return [[0, h / 2 + 1.5, 0, w, h - 3, d], [0, 1.5, -d / 4, w, 3, d / 2], ...Array.from({ length: Math.max(2, Math.round(w / 4)) + 1 }, (_, i, ) => [-w / 2 + 0.4 + (i * (w - 0.8)) / Math.max(2, Math.round(w / 4)), 1.5, d / 2 - 0.4, 0.7, 3, 0.7])];
    case 'hangar':
      return b.o.open ? [[-w / 2 + 0.3, h / 2, 0, 0.6, h, d], [w / 2 - 0.3, h / 2, 0, 0.6, h, d], [0, h / 2, -d / 2 + 0.3, w, h, 0.6], [0, h + 0.4, 0, w, 0.8, d]] : [[0, h / 2, 0, w, h, d]];
    case 'house': {
      const l = b.o.wing ? [[(w / 2 - 2.6) * (b.o.wing === 'left' ? -1 : 1), h / 2, d / 2 + 1.6, 5.2, h, 3.4]] : [];
      return [[0, h / 2, 0, w, h, d], ...l];
    }
    case 'church':
    case 'chapel':
      return [[0, h / 2, 0, w, h, d], [0, h, d / 2 + 1.9, 4.4, h * 2, 4.4]];
    case 'control':
      return [[0, h / 2, 0, w * 0.62, h, d * 0.62]];
    default:
      return [[0, h / 2, 0, w, h, d]];
  }
}

/** Open ground, which paving always lies on top of. */
const OPEN = new Set<YardKind>(['gravel', 'dirt', 'lawn', 'sand', 'field', 'crop', 'ice']);
/** Yard kind → what the tyres feel. */
const FEEL: Record<YardKind, Surf> = { asphalt: Surf.Asphalt, concrete: Surf.Concrete, gravel: Surf.Gravel, dirt: Surf.Dirt, lawn: Surf.Grass, flags: Surf.Concrete, pavers: Surf.Concrete, setts: Surf.Concrete, sand: Surf.Sand, field: Surf.Dirt, crop: Surf.Grass, boards: Surf.Concrete, ice: Surf.Snow, runoff: Surf.Asphalt };

export type HouseOpts = Partial<Omit<House, 'style' | 'x' | 'z' | 'w' | 'd' | 'h' | 'o'>> & { o?: House['o'] };
export type ThingOpts = Partial<Omit<Thing, 'kind' | 'x' | 'z' | 'yaw'>> & { up?: number };

/** A place on the map with its own axes: everything in it is laid out in metres from its middle. */
export class Site {
  readonly c: BuildCtx;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  private readonly cs: number;
  private readonly sn: number;
  constructor(c: BuildCtx, x: number, z: number, yaw = 0) {
    this.c = c;
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.cs = Math.cos(yaw);
    this.sn = Math.sin(yaw);
  }
  /** Local to world. */
  p(lx: number, lz: number): [number, number] {
    return [this.x + lx * this.cs + lz * this.sn, this.z - lx * this.sn + lz * this.cs];
  }
  at(lx: number, lz: number, yaw = 0): Site {
    const [x, z] = this.p(lx, lz);
    return new Site(this.c, x, z, this.yaw + yaw);
  }
  ground(lx = 0, lz = 0): number {
    const [x, z] = this.p(lx, lz);
    return this.c.hf.height(x, z);
  }
  rnd(): number {
    return this.c.rnd();
  }
  pick<T>(l: readonly T[]): T {
    return l[Math.floor(this.c.rnd() * l.length)]!;
  }
  between(a: number, b: number): number {
    return a + (b - a) * this.c.rnd();
  }

  /** A building by the middle of its floor plan. It stands on the lowest corner's ground. */
  house(style: Style, lx: number, lz: number, w: number, d: number, h: number, o: HouseOpts = {}, turn = 0): House {
    const [x, z] = this.p(lx, lz);
    const yaw = this.yaw + turn + (o.yaw ?? 0);
    const q = new Site(this.c, x, z, yaw);
    let y = o.y ?? 1e9;
    if (o.y === undefined) for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0]]) y = Math.min(y, q.ground(a! * w, b! * d));
    const b: House = { style, x, z, w, d, h, seed: Math.floor(this.c.rnd() * 9973), wall: o.wall, color: o.color, roof: o.roof, trim: o.trim, sign: o.sign, o: o.o ?? {}, ...(o.seed !== undefined ? { seed: o.seed } : {}), y, yaw };
    this.c.map.houses.push(b);
    for (const [bx, by, bz, bw, bh, bd] of bodies(b)) {
      const [px, pz] = q.p(bx!, bz!);
      this.c.map.statics.addBox(px, y + by! - 0.3, pz, bw!, bh! + 0.6, bd!, yaw, 0, 0, 'building', 0.5);
    }
    return b;
  }

  /** A prop: solid ones get their colliders, light ones can be knocked over. */
  put(kind: string, lx: number, lz: number, turn = 0, o: ThingOpts = {}): void {
    const [x, z] = this.p(lx, lz);
    const yaw = this.yaw + turn,
      s = o.s ?? 1;
    const y = (o.y ?? this.c.hf.height(x, z)) + (o.up ?? 0);
    const v = o.v ?? Math.floor(this.c.rnd() * 64);
    if (LOOSE[kind]) {
      this.c.map.knocks.push({ kind, x, y, z, yaw, label: o.label, v, s });
      return;
    }
    if (KERBSIDE.has(kind) && this.c.inLane(x, z, y, 0.5)) return;
    this.c.map.things.push({ kind, x, y, z, yaw, s, v, tint: o.tint, label: o.label, pitch: o.pitch, roll: o.roll });
    const q = new Site(this.c, x, z, yaw);
    for (const [bx, by, bz, bw, bh, bd, t] of SOLID[kind] ?? []) {
      const [px, pz] = q.p(bx * s, bz * s);
      const k = kind === 'powerpole' || kind === 'lamp' || kind === 'signal' || kind === 'oldlamp' || kind === 'bollard' || kind === 'flagpole' || kind === 'windsock' || kind === 'crossing' ? 'pole' : kind === 'stonewall' || kind === 'parapet' ? 'barrier' : kind;
      this.c.map.statics.addBox(px, y + by * s, pz, bw * s, bh * s, bd * s, yaw + (t ?? 0), 0, 0, k, 0.5);
    }
  }
  /** The same prop along a line, about `gap` apart, facing across it. */
  row(kind: string, x0: number, z0: number, x1: number, z1: number, gap: number, turn = 0, o: ThingOpts = {}): void {
    const len = Math.hypot(x1 - x0, z1 - z0),
      n = Math.max(1, Math.round(len / gap));
    const a = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i <= n; i++) this.put(kind, x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, a + turn, o);
  }
  /** A run of fence, wall or hedge through points; pieces of `len` metres follow the ground. */
  fence(kind: string, pts: [number, number][], len = 2.4, skip: (i: number) => boolean = () => false): void {
    let k = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i]!,
        [bx, bz] = pts[i + 1]!;
      const l = Math.hypot(bx - ax, bz - az),
        n = Math.max(1, Math.round(l / len));
      const a = Math.atan2(-(bz - az), bx - ax);
      for (let q = 0; q < n; q++, k++) {
        if (skip(k)) continue;
        const t = (q + 0.5) / n;
        const lx = ax + (bx - ax) * t,
          lz = az + (bz - az) * t;
        const [wx, wz] = this.p(lx, lz);
        if (this.c.onRoad(wx, wz, 0.4)) continue;
        this.put(kind, lx, lz, a, { s: l / n / len });
      }
    }
  }

  /** Surfaced ground. */
  yard(kind: YardKind, lx: number, lz: number, w: number, d: number, turn = 0, lift = 0): void {
    const [x, z] = this.p(lx, lz);
    const yaw = this.yaw + turn;
    const { hf, map } = this.c;
    map.yards.push({ x, z, yaw, w, d, kind, lift: 0.016 + (OPEN.has(kind) ? 0 : 0.01) + lift + (map.yards.length % 7) * 0.0012 });
    const q = new Site(this.c, x, z, yaw);
    const W = hf.n + 1;
    const r = Math.hypot(w, d) / 2 + 3;
    const i0 = Math.max(0, Math.floor((x - r - hf.x0) / hf.cell)),
      i1 = Math.min(hf.n - 1, Math.ceil((x + r - hf.x0) / hf.cell));
    const j0 = Math.max(0, Math.floor((z - r - hf.z0) / hf.cell)),
      j1 = Math.min(hf.n - 1, Math.ceil((z + r - hf.z0) / hf.cell));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const gx = hf.vx(i) + hf.cell / 2 - x,
          gz = hf.vz(j) + hf.cell / 2 - z;
        const lx2 = gx * q.cs - gz * q.sn,
          lz2 = gx * q.sn + gz * q.cs;
        if (Math.abs(lx2) < w / 2 + 2 && Math.abs(lz2) < d / 2 + 2) map.taken[j * W + i]! |= 1;
        if (Math.abs(lx2) > w / 2 || Math.abs(lz2) > d / 2) continue;
        // Roads through a yard keep their own surface.
        const s = hf.surf[j * hf.n + i]!;
        if (s !== Surf.Asphalt) hf.surf[j * hf.n + i] = FEEL[kind];
      }
  }
  /** Painted line through points. */
  line(pts: [number, number][], w = 0.12, col: Mark['col'] = 'white', o: Partial<Mark> = {}): void {
    this.c.map.marks.push({ pts: pts.map(([a, b]) => this.p(a, b)), w, col, ...o });
  }
  circle(lx: number, lz: number, r: number, w = 0.15, col: Mark['col'] = 'white', o: Partial<Mark> = {}): void {
    const n = Math.max(24, Math.round(r * 1.6));
    this.line(Array.from({ length: n }, (_, i) => [lx + Math.cos((i / n) * 6.28319) * r, lz + Math.sin((i / n) * 6.28319) * r]), w, col, { closed: true, ...o });
  }
  /** Letters on the ground, read from +z. */
  text(text: string, lx: number, lz: number, h: number, turn = 0, col?: string): void {
    const [x, z] = this.p(lx, lz);
    this.c.map.letters.push({ text, x, z, yaw: this.yaw + turn, h, col });
  }
  /** A bay of parking spaces, `n` wide along x; noses point to −z. Some hold a car. */
  parking(lx: number, lz: number, n: number, o: { full?: number; w?: number; d?: number; turn?: number; col?: Mark['col'] } = {}): void {
    const w = o.w ?? 2.7,
      d = o.d ?? 5.2;
    const s = this.at(lx, lz, o.turn ?? 0);
    for (let i = 0; i <= n; i++) s.line([[(i - n / 2) * w, -d / 2], [(i - n / 2) * w, d / 2]], 0.1, o.col ?? 'white');
    for (let i = 0; i < n; i++) if (this.c.rnd() < (o.full ?? 0.45)) s.car((i - n / 2 + 0.5) * w + s.between(-0.12, 0.12), s.between(-0.2, 0.2), (this.c.rnd() < 0.25 ? Math.PI : 0) + s.between(-0.03, 0.03));
  }
  /** A parked car, nose to −z. */
  car(lx: number, lz: number, turn = 0): void {
    const [x, z] = this.p(lx, lz);
    if (this.c.onRoad(x, z, 0.8)) return;
    const yaw = this.yaw + turn;
    const y = this.c.hf.height(x, z);
    this.c.map.parked.push({ x, y, z, yaw, v: Math.floor(this.c.rnd() * 997), box: this.c.map.statics.addBox(x, y + 0.65, z, 1.86, 1.25, 4.45, yaw, 0, 0, 'car', 0.5) });
  }
  tree(kind: string, lx: number, lz: number, s = 1): void {
    const [x, z] = this.p(lx, lz);
    if (!this.c.onRoad(x, z, 1.5)) this.c.plant(kind, x, z, s * this.between(0.88, 1.14));
  }
  /** Solid block with no look of its own. */
  solid(lx: number, y: number, lz: number, w: number, h: number, d: number, turn = 0, kind = 'wall', pitch = 0, roll = 0): void {
    const [x, z] = this.p(lx, lz);
    this.c.map.statics.addBox(x, y, z, w, h, d, this.yaw + turn, pitch, roll, kind, 0.8, Surf.Concrete);
  }
}

/** Poles and wires through points (world), sagging between them. */
export function powerLine(c: BuildCtx, pts: [number, number][], gap: number, kind: 'powerpole' | 'pylon'): void {
  const big = kind === 'pylon';
  let prev: { x: number; y: number; z: number; a: number } | null = null;
  const poles: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!,
      [bx, bz] = pts[i + 1]!;
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / gap));
    for (let q = i ? 1 : 0; q <= n; q++) poles.push([ax + ((bx - ax) * q) / n, az + ((bz - az) * q) / n]);
  }
  poles.forEach(([x, z], i) => {
    const a = poles[Math.max(0, i - 1)]!,
      b = poles[Math.min(poles.length - 1, i + 1)]!;
    const yaw = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
    // Step aside rather than stand in the road.
    let px = x,
      pz = z;
    for (let k = 1; k < 8 && c.onRoad(px, pz, big ? 6 : 1.4); k++) {
      const s = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 5;
      px = x + (b[0] - a[0] ? s * 0.7 : 0);
      pz = z + s * 0.7;
    }
    if (c.onRoad(px, pz, big ? 5 : 1)) return;
    const y = c.hf.height(px, pz);
    new Site(c, px, pz, yaw).put(kind, 0, 0);
    if (prev) {
      const arms: [number, number][] = big ? [[-6.2, 22.2], [6.2, 22.2], [-7.6, 17.6], [7.6, 17.6], [0, 27.6]] : [[-1.05, 8.62], [0.4, 8.62], [1.05, 8.62], [0, 7.2]];
      for (const [d, h] of arms) {
        const at = (p: { x: number; y: number; z: number; a: number }): [number, number, number] => [p.x + Math.cos(p.a) * d, p.y + h, p.z - Math.sin(p.a) * d];
        c.map.wires.push({ a: at(prev), b: at({ x: px, y, z: pz, a: yaw }), sag: big ? 5 : 1.1 });
      }
    }
    prev = { x: px, y, z: pz, a: yaw };
  });
}
