/**
 * The maps. All original: a vehicle proving ground, a mountain valley crossed by a divided
 * interstate (overpasses, a lake bridge, a town and a switchback pass), and a desert of mesas
 * with a two-lane highway and dirt trails.
 */
import { Surf } from '../sim/heightfield';
import { Noise, smoothstep } from './noise';
import type { MapDef } from './mapgen';

const ellipse = (cx: number, cz: number, rx: number, rz: number, n: number, wob = 0, seed = 1): [number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const w = 1 + wob * Math.sin(a * 3 + seed) + wob * 0.6 * Math.cos(a * 5 + seed * 2);
    return [cx + Math.cos(a) * rx * w, cz + Math.sin(a) * rz * w] as [number, number];
  });

function stadium(halfLen: number, r: number, z0 = 0): [number, number][] {
  const pts: [number, number][] = [];
  for (let x = -halfLen; x < halfLen; x += 140) pts.push([x, z0 + r]);
  for (let k = 0; k < 8; k++) {
    const a = Math.PI / 2 - (k / 8) * Math.PI;
    pts.push([halfLen + Math.cos(a) * r, z0 + Math.sin(a) * r]);
  }
  for (let x = halfLen; x > -halfLen; x -= 140) pts.push([x, z0 - r]);
  for (let k = 0; k < 8; k++) {
    const a = -Math.PI / 2 - (k / 8) * Math.PI;
    pts.push([-halfLen + Math.cos(a) * r, z0 + Math.sin(a) * r]);
  }
  return pts;
}

// ---------------------------------------------------------------- Proving grounds
const pgN = new Noise(11);
const proving: MapDef = {
  id: 'proving',
  name: 'Halvorsen Proving Grounds',
  blurb: 'A test facility: banked 4 km oval, handling circuit, drag strip, skid pad, crash walls, ramps and a dirt hill climb.',
  size: 1800,
  cell: 2,
  seed: 11,
  sky: 'day',
  fog: ['#c3cdd8', 300, 1700],
  height(x, z) {
    const e = Math.max(Math.abs(x) / 1.05, Math.abs(z));
    let h = 20 + 1.2 * pgN.fbm(x / 160, z / 160, 3);
    h += smoothstep(760, 900, e) * (60 + 30 * pgN.fbm(x / 200, z / 200, 4));
    const d = Math.hypot(x - 720, z + 690);
    h += 95 * Math.exp(-(d * d) / (2 * 190 * 190)) * (1 + 0.15 * pgN.fbm(x / 60, z / 60, 3));
    return h;
  },
  ground(_x, _z, h, slope) {
    if (slope > 0.7) return Surf.Rock;
    if (h > 60 && slope > 0.35) return Surf.Dirt;
    return Surf.Grass;
  },
  pads: [
    [-130, -130, 130, 130, Surf.Concrete, 20],
    [170, -120, 330, 120, Surf.Asphalt, 20],
    [-330, -120, -170, 120, Surf.Dirt, 20],
  ],
  roads: [
    { pts: stadium(350, 380), closed: true, kind: 'track', lanes: 3, laneW: 4, speed: 150, bank: 0.26, flatY: 20, rails: 'all', shoulder: 3, oneWay: true, circuit: 'speedbowl', start: 0.045 },
    {
      pts: [
        [-262, -186], [-130, -180], [0, -180], [130, -180], [262, -181], [352, -160], [408, -104], [428, -30], [462, 36], [520, 68], [577, 40], [588, -30], [556, -100],
        [514, -168], [462, -236], [386, -272], [296, -262], [212, -286], [128, -322], [40, -306], [-54, -326], [-160, -330], [-262, -322], [-332, -286], [-346, -230], [-318, -198],
      ],
      closed: true,
      kind: 'road',
      circuit: 'handling',
      start: 0.06,
      lanes: 1,
      laneW: 11,
      shoulder: 2.4,
      speed: 70,
      flatY: 20,
      oneWay: true,
    },
    { pts: [[-330, 285], [0, 285], [330, 285]], kind: 'road', lanes: 2, laneW: 4, speed: 0, flatY: 20, oneWay: true },
    { pts: [[240, 292], [252, 335], [258, 380], [272, 430], [400, 478], [600, 430], [760, 330], [830, 60], [800, -260], [690, -470], [740, -620], [700, -720]], kind: 'dirt', lanes: 1, laneW: 3.5, speed: 0, smooth: 16, maxGrade: 0.3 },
  ],
  trees: { density: 0.55, kinds: ['pine', 'oak', 'oak', 'shrub'], maxSlope: 0.7 },
  build(c) {
    const y = 20;
    // Crash walls.
    c.prop({ kind: 'wall', cx: 0, cy: y + 1.6, cz: -110, sx: 16, sy: 3.2, sz: 1.6 });
    c.prop({ kind: 'wall', cx: -42, cy: y + 1.6, cz: -96, sx: 8, sy: 3.2, sz: 1.6, yaw: 0.6 });
    c.prop({ kind: 'pole', cx: 42, cy: y + 3, cz: -80, sx: 0.5, sy: 6, sz: 0.5 });
    c.prop({ kind: 'pole', cx: 60, cy: y + 3, cz: -80, sx: 0.5, sy: 6, sz: 0.5 });
    // Ramps, low to high.
    const ramp = (x: number, z: number, len: number, pitch: number, w = 5, yaw = 0) => {
      const t = 4;
      c.prop({ kind: 'ramp', cx: x, cy: y + (len / 2) * Math.sin(pitch) - (t / 2) / Math.cos(pitch) + 0.02, cz: z, sx: w, sy: t, sz: len, pitch, yaw });
    };
    ramp(95, 70, 10, 0.18);
    ramp(110, 70, 12, 0.28);
    ramp(-95, 70, 8, 0.12, 4);
    ramp(-250, 20, 10, 0.24, 5);
    ramp(-250, -60, 14, 0.3, 6);
    // Roll-over ramp: one side only.
    c.prop({ kind: 'ramp', cx: 70, cy: y - 0.6, cz: 10, sx: 6, sy: 2, sz: 8, roll: 0.42 });
    // Jersey barriers.
    for (let k = 0; k < 10; k++) c.prop({ kind: 'barrier', cx: -60 + k * 3.1, cy: y + 0.45, cz: 40, sx: 0.6, sy: 0.9, sz: 3, yaw: Math.PI / 2 });
    // Shipping containers.
    const cols = ['#a33a2a', '#2f5d8a', '#3c6e3a', '#c48a2a'];
    for (let k = 0; k < 4; k++) c.prop({ kind: 'container', cx: -110, cy: y + 1.3 + (k > 2 ? 2.6 : 0), cz: -40 + (k % 3) * 6.5, sx: 6.06, sy: 2.6, sz: 2.44, color: cols[k]! });
    // Speed bumps.
    for (let k = 0; k < 4; k++) c.prop({ kind: 'bump', cx: -30, cy: y + 0.05, cz: 90 - k * 12, sx: 6, sy: 0.14, sz: 0.6 });
    // Cones on the skid pad.
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      c.prop({ kind: 'cone', cx: 250 + Math.cos(a) * 45, cy: y + 0.35, cz: Math.sin(a) * 45, sx: 0.4, sy: 0.7, sz: 0.4 });
    }
    for (let k = 0; k < 10; k++) c.prop({ kind: 'cone', cx: 200 + k * 12, cy: y + 0.35, cz: 105, sx: 0.4, sy: 0.7, sz: 0.4 });
    // Dirt-area jumps.
    ramp(-200, -100, 6, 0.32, 4, Math.PI);
    // The facility itself: workshops behind the crash pad, a control tower between the pads.
    c.prop({ kind: 'building', style: 'hall', cx: -40, cy: y + 4, cz: 158, sx: 46, sy: 8, sz: 22, color: '#c9ced2' });
    c.prop({ kind: 'building', style: 'hall', cx: 34, cy: y + 3, cz: 158, sx: 30, sy: 6, sz: 18, color: '#8fa0ab' });
    c.prop({ kind: 'building', style: 'tower', cx: 151, cy: y + 7, cz: -40, sx: 9, sy: 14, sz: 9, color: '#dcdcd6' });
  },
  spawns: [
    { name: 'Crash pad', x: 0, z: 60, yaw: 0 },
    { name: 'Oval start', x: 0, z: 0, yaw: 0, road: 0, at: 0.02 },
    { name: 'Drag strip', x: -322, z: 285, yaw: -Math.PI / 2 },
    { name: 'Handling circuit', x: 0, z: 0, yaw: 0, road: 1, at: 0.05 },
    { name: 'Hill climb', x: 0, z: 0, yaw: 0, road: 3, at: 0.004 },
  ],
};

// ---------------------------------------------------------------- Pinecrest Valley
const pvN = new Noise(42);
const LAKE = { x: -620, z: -330, r: 270 };
const pinecrest: MapDef = {
  id: 'pinecrest',
  name: 'Pinecrest Valley',
  blurb: 'Pine forest valley ringed by mountains. A 7 km divided interstate with overpasses, a lake bridge, a small town and a switchback pass. Traffic included.',
  size: 2800,
  cell: 2,
  seed: 42,
  sky: 'day',
  water: 24,
  fog: ['#b9c6d2', 400, 2600],
  height(x, z) {
    const r = Math.hypot(x, z / 0.9);
    let h = 30 + 6 * pvN.fbm(x / 420, z / 420, 3);
    h += 16 * pvN.fbm(x / 300 + 7, z / 300, 4) * smoothstep(250, 900, r);
    h += smoothstep(1060, 1380, r) * (110 + 170 * pvN.ridged(x / 700, z / 700, 5));
    const d = Math.hypot(x - LAKE.x, z - LAKE.z);
    h -= 20 * (1 - smoothstep(0, LAKE.r, d)) ** 1.3;
    return h;
  },
  ground(_x, _z, h, slope) {
    if (h < 25.5) return Surf.Sand;
    if (slope > 0.75) return Surf.Rock;
    if (h > 230) return slope > 0.4 ? Surf.Rock : Surf.Snow;
    if (h > 140 && slope > 0.45) return Surf.Rock;
    return slope > 0.5 ? Surf.Dirt : Surf.Grass;
  },
  roads: [
    // 0: Interstate loop.
    { pts: ellipse(30, -40, 900, 760, 18, 0.05, 2), closed: true, kind: 'highway', lanes: 2, median: 3.2, speed: 105, over: [1, 2, 3], smooth: 220, maxGrade: 0.05 },
    // 1: Main road across the valley through town.
    { pts: [[-1020, 140], [-800, 110], [-500, 60], [-150, 10], [150, -10], [500, -60], [820, -110], [1020, -150]], kind: 'road', lanes: 1, laneW: 3.6, speed: 60, smooth: 50 },
    // 2: Switchback pass.
    { pts: [[150, -15], [210, -300], [180, -560], [260, -830], [330, -1060], [540, -1110], [210, -1160], [540, -1215], [250, -1270], [460, -1320]], kind: 'road', lanes: 1, laneW: 3.4, speed: 45, smooth: 30, maxGrade: 0.11 },
    // 3: Lake road with the causeway bridge.
    { pts: [[-150, 10], [-340, -90], [-560, -150], [-640, -330], [-600, -520], [-680, -700], [-760, -820]], kind: 'road', lanes: 1, laneW: 3.5, speed: 55, minY: 27.5, smooth: 50 },
    // 4–6: Town grid.
    { pts: [[-150, -230], [-150, 10], [-150, 250]], kind: 'road', lanes: 1, laneW: 3.4, speed: 40, smooth: 30 },
    { pts: [[150, -260], [150, -10], [150, 230]], kind: 'road', lanes: 1, laneW: 3.4, speed: 40, smooth: 30 },
    { pts: [[-150, 245], [0, 238], [150, 228]], kind: 'road', lanes: 1, laneW: 3.4, speed: 40, smooth: 30 },
    // 7: Forest dirt track.
    { pts: [[500, 300], [620, 400], [740, 330], [780, 200], [700, 110], [580, 170], [520, 60]], kind: 'dirt', lanes: 1, laneW: 3.2, speed: 0, smooth: 14, maxGrade: 0.25 },
  ],
  trees: { density: 0.85, kinds: ['pine', 'pine', 'pine', 'oak'], minH: 26, maxH: 235, maxSlope: 0.75 },
  build(c) {
    const colors = ['#d9cbb0', '#b9b3a6', '#c48e6a', '#9aa7ad', '#e3ddd0', '#a46b4e', '#7d8a72'];
    c.lineRoad(1, 0.36, 0.64, { setback: 4, spacing: 3, depth: [10, 16], height: [5, 14], width: [9, 16], colors });
    c.lineRoad(4, 0.05, 0.95, { setback: 4, spacing: 4, depth: [9, 14], height: [4, 9], width: [8, 13], colors });
    c.lineRoad(5, 0.05, 0.95, { setback: 4, spacing: 4, depth: [9, 14], height: [4, 9], width: [8, 13], colors });
    // Gas station at the town's west edge: shop, canopy on four posts, two pump islands.
    const gx = -330,
      gz = 60;
    const gy = c.ground(gx, gz);
    c.prop({ kind: 'building', style: 'hall', cx: gx, cy: gy + 2, cz: gz + 26, sx: 18, sy: 4, sz: 9, color: '#e9e6df' });
    c.prop({ kind: 'building', style: 'canopy', cx: gx, cy: gy + 5.5, cz: gz + 1, sx: 16, sy: 0.7, sz: 14, color: '#f2efe8' });
    for (const dz of [-4, 6]) for (const dx of [-2.4, 2.4]) c.prop({ kind: 'building', style: 'pump', cx: gx + dx, cy: gy + 0.85, cz: gz + dz, sx: 0.9, sy: 1.7, sz: 0.55, color: '#c33a22' });
    for (const [dx, dz] of [[-6, -4], [6, -4], [-6, 6], [6, 6]] as [number, number][]) c.prop({ kind: 'pole', cx: gx + dx, cy: gy + 2.6, cz: gz + dz, sx: 0.4, sy: 5.2, sz: 0.4 });
  },
  spawns: [
    { name: 'Town centre', x: -60, z: 6, yaw: -Math.PI / 2 + 0.1 },
    { name: 'Interstate', x: 0, z: 0, yaw: 0, road: 0, at: 0.08 },
    { name: 'Lake causeway', x: 0, z: 0, yaw: 0, road: 3, at: 0.3 },
    { name: 'Switchback pass', x: 0, z: 0, yaw: 0, road: 2, at: 0.2 },
  ],
};

// ---------------------------------------------------------------- Red Mesa
const rmN = new Noise(77);
const redmesa: MapDef = {
  id: 'redmesa',
  name: 'Red Mesa Desert',
  blurb: 'Sun-baked desert of red mesas and dunes. A two-lane desert highway, washboard dirt trails and natural jumps.',
  size: 2400,
  cell: 2,
  seed: 77,
  sky: 'dusk',
  fog: ['#d9b48f', 500, 2300],
  height(x, z) {
    let h = 12 + 5 * rmN.fbm(x / 380, z / 380, 4);
    const m = rmN.fbm(x / 520 + 3, z / 520 - 2, 3);
    const mask = smoothstep(0.22, 0.27, m);
    h += mask * (55 + 8 * rmN.fbm(x / 90, z / 90, 3));
    // Dunes in the east.
    const dz = smoothstep(350, 650, x);
    h += dz * (4 + 3.5 * Math.sin(x / 34 + 3 * rmN.fbm(x / 200, z / 200, 2)) + 3 * rmN.fbm(x / 70, z / 70, 2));
    h += smoothstep(1000, 1180, Math.max(Math.abs(x), Math.abs(z))) * 90;
    return h;
  },
  ground(x, _z, h, slope) {
    if (slope > 0.8) return Surf.Rock;
    if (h > 40 && slope > 0.25) return Surf.Rock;
    if (x > 380) return Surf.Sand;
    return slope > 0.3 ? Surf.Dirt : (Math.sin(x * 0.01) > 0.6 ? Surf.Gravel : Surf.Dirt);
  },
  roads: [
    { pts: [[-1120, 950], [-800, 620], [-520, 520], [-260, 200], [-60, 40], [180, -160], [420, -260], [700, -520], [900, -820], [1120, -1000]], kind: 'road', lanes: 1, laneW: 3.7, speed: 95, smooth: 140, maxGrade: 0.06, rails: 'bridge' },
    { pts: ellipse(-200, -380, 380, 300, 14, 0.12, 5), closed: true, kind: 'dirt', circuit: 'mesa', start: 0.0, lanes: 1, laneW: 5, shoulder: 1.6, speed: 0, smooth: 64, maxGrade: 0.12, jumps: [0.1, 0.35, 0.62, 0.85].map((at) => ({ at, h: 0.95, up: 16, top: 6, down: 26 })) },
    { pts: [[180, -160], [400, 120], [620, 300], [800, 200], [900, -60], [760, -300]], kind: 'dirt', lanes: 1, laneW: 4, speed: 0, smooth: 10, maxGrade: 0.4 },
  ],
  trees: { density: 0.18, kinds: ['cactus', 'shrub', 'shrub'], maxSlope: 0.5 },
  build(c) {
    // A few shacks.
    for (const [x, z] of [[-60, 90], [-40, 110], [200, -210]] as [number, number][]) c.prop({ kind: 'building', style: 'house', cx: x, cz: z, sx: 8, sy: 3.5, sz: 6, color: '#b69a7a', cy: c.ground(x, z) + 1.6 });
  },
  spawns: [
    { name: 'Desert highway', x: 0, z: 0, yaw: 0, road: 0, at: 0.45 },
    { name: 'Dirt loop', x: 0, z: 0, yaw: 0, road: 1, at: 0.0 },
    { name: 'Dunes', x: 0, z: 0, yaw: 0, road: 2, at: 0.3 },
  ],
};

export const MAPS: MapDef[] = [proving, pinecrest, redmesa];
