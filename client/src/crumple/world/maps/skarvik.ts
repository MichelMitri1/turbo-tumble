/**
 * Skarvik Fjord: the far north in winter. A fishing village of red cabins on a fjord, a bridge in
 * one leap across it, a ski resort with lifts and a jump you can drive off, a railway along the
 * water, spruce forest, and an ice circuit ploughed on a frozen lake.
 */
import { Surf } from '../../sim/heightfield';
import { Noise, smoothstep } from '../noise';
import { Site } from '../kit';
import type { BuildCtx, MapDef, RoadDef } from '../mapgen';
import { beside, campground, carPark, churchyard, crossings, fenceAlong, gasStation, junction, lineUp, marina, on, plot, portals, powerLine, quay, sawmill, scatter, shore, signAt, street, suburb, train, zebra } from '../places';
import { distTo, under, type Valley } from '../shapes';

const N = new Noise(905);
/** The fjord's middle line and half width: it comes in from the south and bends to the north-east. */
const FJORD: [number, number][] = [[-420, 1700], [-380, 1250], [-300, 850], [-180, 480], [-60, 150], [60, -150], [130, -420], [100, -640]];
const wide = (z: number) => 96 + 62 * smoothstep(100, 900, z) + 10 * N.fbm(z / 140, 2.2, 3);
const LAKE = { x: 850, z: -210, rx: 300, rz: 230, y: 34 };
/** The ski jump: top of the run-in, the way it faces, and its length. */
const JUMP = { x: -676, z: -437, dx: 0.9, dz: 0.436, top: 150 };

const lakeD = (x: number, z: number) => Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
/** Height of the ski jump's slope at `s` metres from its top. */
function hill(s: number): number {
  const lip = 160;
  if (s < 0) return JUMP.top;
  // Run-in that flattens to the table, the table's drop, the landing slope and the run-out.
  if (s < lip) return JUMP.top - 46 * smoothstep(0, lip - 14, s) + 2.2 * smoothstep(lip - 26, lip + 6, s) * 1.15;
  if (s < lip + 6) return JUMP.top - 43.8 - 4 * ((s - lip) / 6);
  const t = (s - lip - 6) / 205;
  return t < 1 ? JUMP.top - 47.8 - 53 * smoothstep(0, 1, t) : JUMP.top - 100.8;
}

/** The land keeps clear of the mountain roads: their points with the height the hillside has there. */
const VALLEYS: Valley[] = [
  { flat: 16, slope: 0.62, pts: [[-170, 60, 10], [-290, 40, 18], [-400, -20, 28], [-470, -110, 36], [-600, -70, 40], [-760, -120, 54], [-800, -260, 70], [-700, -330, 82], [-800, -430, 96], [-940, -400, 110], [-960, -560, 128], [-830, -620, 142], [-700, -540, 149], [-656, -480, 150]] },
  { flat: 18, slope: 0.6, pts: [[-120, -760, 24], [-260, -900, 38], [-300, -1100, 52], [-240, -1390, 66], [-200, -1900, 90]] },
  { flat: 16, slope: 0.6, pts: [[-300, -1100, 54], [-460, -1060, 70], [-560, -960, 82], [-740, -900, 98], [-900, -960, 112], [-1040, -860, 124], [-1010, -700, 128], [-960, -560, 128]] },
  { flat: 20, slope: 0.55, pts: [[220, 140, 16], [360, 150, 26], [520, 120, 34], [640, 60, 38], [760, 72, 42], [960, 66, 48], [1130, 0, 56], [1390, 20, 62], [1900, 60, 74]] },
  { flat: 14, slope: 0.7, pts: [[392, 1040, 46], [300, 820, 40], [270, 600, 36], [312, 380, 36], [390, 200, 36], [440, 20, 38], [470, -180, 40], [462, -400, 44], [400, -640, 50], [420, -860, 54]] },
  { flat: 14, slope: 0.6, pts: [[-262, 260, 16], [-380, 286, 25], [-480, 240, 31], [-500, 120, 33], [-400, -20, 28]] },
  { flat: 44, slope: 0.34, pts: [[-676, -437, 149], [-532, -367, 104], [-342, -275, 50], [-256, -234, 46]] },
  // The lane of the pistes and the foot of the ski jump.
  { flat: 26, slope: 0.5, pts: [[-545, -95, 45], [-606, -325, 118]] },
  { flat: 26, slope: 0.5, pts: [[-640, -40, 44], [-1010, -260, 142]] },
];

const R: Record<string, number> = {};
const roads: RoadDef[] = [];
const road = (name: string, d: RoadDef) => {
  R[name] = roads.length;
  roads.push(d);
};
road('west', { pts: [[-760, 1390], [-660, 1100], [-560, 860], [-440, 640], [-352, 470], [-262, 260], [-170, 60], [-90, -120], [-40, -330], [-40, -560], [-120, -760], [-260, -900], [-300, -1100], [-240, -1390]], kind: 'road', lanes: 1, laneW: 3.6, speed: 65, smooth: 120, maxGrade: 0.07, minY: 5 });
road('east', { pts: [[60, 1390], [40, 1060], [20, 820], [90, 600], [170, 380], [220, 140], [300, -90], [330, -330], [330, -560], [250, -760], [60, -830], [-120, -760]], kind: 'road', lanes: 1, laneW: 3.6, speed: 65, smooth: 120, maxGrade: 0.07, minY: 5 });
road('bridge', { pts: [[-540, 822], [-518, 806], [-484, 768], [-430, 728], [-350, 710], [-140, 706], [-50, 702], [30, 700], [54, 697]], kind: 'road', lanes: 1, laneW: 3.8, speed: 60, viaduct: true, hung: [0.22, 0.74], prof: [[0, 8.6], [0.05, 9], [0.28, 21], [0.5, 23], [0.72, 22], [0.97, 10.8], [1, 10.5]] });
road('pass', { pts: [[-170, 60], [-290, 40], [-400, -20], [-470, -110], [-600, -70], [-760, -120], [-800, -260], [-700, -330], [-800, -430], [-940, -400], [-960, -560], [-830, -620], [-700, -540]], kind: 'road', lanes: 1, laneW: 3.4, speed: 45, smooth: 40, maxGrade: 0.1 });
road('lake', { pts: [[220, 140], [360, 150], [520, 120], [640, 60], [760, 72], [960, 66], [1130, 0], [1390, 20]], kind: 'road', lanes: 1, laneW: 3.5, speed: 60, smooth: 70, maxGrade: 0.08 });
road('ice', {
  pts: [[700, -92], [820, -84], [950, -92], [1050, -140], [1074, -216], [1020, -262], [944, -240], [890, -188], [830, -190], [812, -250], [850, -312], [900, -350], [850, -386], [764, -372], [712, -320], [726, -250], [690, -200], [628, -222], [600, -190], [622, -122]],
  closed: true, kind: 'dirt', circuit: 'ice', title: 'SKARVIK ICE RACE', start: 0.06, lanes: 1, laneW: 6.5, shoulder: 1.4, speed: 0, flatY: LAKE.y + 0.06,
});
road('landing', { pts: [[640, 60], [660, 0], [676, -50], [684, -96]], kind: 'dirt', lanes: 1, laneW: 3.4, speed: 0, smooth: 20 });
road('rail', { pts: [[392, 1040], [300, 820], [270, 600], [312, 380], [390, 200], [440, 20], [470, -180], [462, -400], [400, -640], [420, -860]], kind: 'rail', lanes: 1, laneW: 1.6, speed: 0, viaduct: true, prof: [[0, 40], [0.4, 32], [0.75, 38], [1, 52]] });
road('fjall', { pts: [[-300, -1100], [-460, -1060], [-560, -960], [-740, -900], [-900, -960], [-1040, -860], [-1010, -700], [-960, -560]], kind: 'dirt', lanes: 1, laneW: 3.2, speed: 0, smooth: 30, maxGrade: 0.14 });
road('hamlet', { pts: [[-262, 260], [-380, 286], [-480, 240], [-500, 120], [-400, -20]], kind: 'road', lanes: 1, laneW: 3.2, speed: 30, smooth: 50, maxGrade: 0.09 });

const WEST = { pts: roads[R.west!]!.pts },
  EAST = { pts: roads[R.east!]!.pts },
  LK = { pts: roads[R.lake!]!.pts };
const P = {
  resort: plot(-560, -24, 116, 62, Math.PI),
  church: plot(-330, 180, 44, 50, 0.6),
  gas: beside(WEST, 0.19, -1, 27, 46, 36),
  mill: beside(EAST, 0.62, -1, 44, 80, 58),
  camp: beside(LK, 0.78, 1, 46, 62, 66),
  paddock: plot(648, 6, 84, 44, 0.2),
  top: plot(-656, -512, 56, 40, 0, { y: 150, blend: 22 }),
  view: beside(EAST, 0.3, -1, 24, 44, 22),
};

export const skarvik: MapDef = {
  id: 'skarvik',
  name: 'Skarvik Fjord',
  blurb: 'Deep winter in the north: a red-cabin fishing village on a fjord, a bridge across it in one leap, a ski resort with a jump you can drive off, snowed-in mountain roads and an ice circuit on a frozen lake.',
  size: 2800,
  cell: 2,
  seed: 905,
  sky: 'winter',
  haze: [6, 4200],
  biome: 'winter',
  water: 0,
  height(x, z) {
    const f = distTo(x, z, FJORD) - wide(z);
    const n = N.fbm(x / 90, z / 90, 4);
    // Under water, the shelf the village stands on, then the mountains.
    if (f < 0) return Math.max(-30, -0.8 + f * 0.62 + n * 3 * smoothstep(0, -30, f));
    let h = -0.8 + 5.4 * smoothstep(0, 16, f) + Math.min(f, 700) * 0.045 + 3 * n * smoothstep(20, 90, f);
    const rise = smoothstep(150, 760, f);
    h += rise * (150 + 210 * N.ridged(x / 620, z / 620, 5)) + smoothstep(700, 1900, f) * 190 * N.ridged(x / 820 + 5, z / 820, 4);
    if (h > 24) {
      const cap = under(x, z, VALLEYS) + 9 * n;
      if (h > cap) h = cap + (h - cap) * 0.08;
    }
    // The lake lies in a wide bowl.
    const l = lakeD(x, z);
    if (l < 2.3) {
      const bowl = l < 1 ? LAKE.y - 0.1 : LAKE.y + 1 + 26 * smoothstep(1, 2.3, l) + 3 * n * smoothstep(1, 1.4, l);
      h = l < 1 ? bowl : bowl + (h - bowl) * smoothstep(1.15, 2.3, l);
    }
    // Ski slopes: smoother and evenly pitched above the resort.
    const px = x - JUMP.x,
      pz = z - JUMP.z;
    const s = px * JUMP.dx + pz * JUMP.dz,
      across = Math.abs(-px * JUMP.dz + pz * JUMP.dx);
    if (s > -90 && s < 590) {
      const m = (1 - smoothstep(12 + 14 * smoothstep(150, 190, s) + 30 * smoothstep(290, 360, s), 74 + 40 * smoothstep(290, 360, s), across)) * smoothstep(-90, -30, s) * (1 - smoothstep(460, 590, s));
      h += (hill(s) - h) * m;
    }
    return h;
  },
  ground(x, z, h, slope) {
    if (h < 1.2) return slope > 0.7 ? Surf.Rock : Surf.Gravel;
    if (slope > 0.95) return Surf.Rock;
    if (slope > 0.75 && N.fbm(x / 30, z / 30, 3) > 0) return Surf.Rock;
    return Surf.Snow;
  },
  flats: Object.values(P),
  roads,
  trees: {
    density: 0.92,
    kinds: ['snowspruce', 'dead'],
    minH: 3,
    maxH: 215,
    maxSlope: 0.95,
    grid: 8.5,
    wood(x, z, h) {
      const f = distTo(x, z, FJORD) - wide(z);
      if (lakeD(x, z) < 1.04) return 0;
      const s = (x - JUMP.x) * JUMP.dx + (z - JUMP.z) * JUMP.dz,
        across = Math.abs(-(x - JUMP.x) * JUMP.dz + (z - JUMP.z) * JUMP.dx);
      if (s > -40 && s < 480 && across < 58) return 0;
      if (piste(x, z)) return 0;
      const n = N.fbm(x / 130, z / 130, 3);
      return (0.08 + 0.85 * smoothstep(-0.05, 0.22, n)) * (0.25 + 0.75 * smoothstep(60, 180, f)) * (1 - 0.8 * smoothstep(150, 215, h));
    },
    pick: (_x, _z, h, r) => (h > 160 ? (r < 0.85 ? 'snowspruce' : 'dead') : r < 0.88 ? 'snowspruce' : 'dead'),
  },
  build(c) {
    const T = new Site(c, 0, 0);
    lake(c, T);
    resort(c, T);
    harbour(c, T);
    churchyard(on(c, P.church), 'church', { tree: 'snowspruce', wall: 'boards', color: '#ece9e0' });
    gasStation(on(c, P.gas), 'NORDLYS');
    sawmill(on(c, P.mill));
    campground(on(c, P.camp), 'LAKE SKARVIK', { tree: 'snowspruce' });
    suburb(c, R.hamlet!, 0.1, 0.92, { style: 'cabin', tree: ['snowspruce', 'dead'], dry: true, lot: 26 });
    const V = on(c, P.view);
    V.yard('gravel', 0, 0, 40, 18);
    V.parking(0, 2, 7, { full: 0.5 });
    V.fence('parapet', [[-20, -8.6], [20, -8.6]], 4);
    V.put('plate', 15, -6, 0, { v: 0, label: 'FJORD VIEW|SKARVIK' });
    // ------------------------------------------------------------ railway, bridge, roads
    crossings(c, R.rail!);
    portals(c, R.rail!);
    train(c, R.rail!, 0.3, ['loco', 'loco', 'hopper', 'hopper', 'hopper', 'hopper', 'boxcar', 'boxcar', 'flatcar'], 1);
    suspensionLike(c);
    for (const [r, a, b, s] of [['west', 0.06, 0.94, 1], ['east', 0.04, 0.7, -1]] as [string, number, number, 1 | -1][]) fenceAlong(c, R[r]!, a, b, s, 1.2, 'guardstone', 6);
    fenceAlong(c, R.pass!, 0.3, 0.96, -1, 1.2, 'parapet', 4);
    for (const r of ['west', 'east', 'lake', 'pass']) lineUp(c, R[r]!, 0.03, 0.97, 46, 4.3, 'snowpile', { jitter: 0.8 });
    lineUp(c, R.west!, 0.3, 0.48, 40, 1.6, 'lamp', { sides: [-1], face: 'road' });
    for (const [r, at, d, l] of [['west', 0.24, 1, 'limit:35'], ['west', 0.52, -1, 'limit:35'], ['pass', 0.3, 1, 'warn:bend'], ['pass', 0.55, 1, 'warn:bend'], ['lake', 0.2, 1, 'warn:deer'], ['east', 0.2, 1, 'warn:deer'], ['west', 0.75, 1, 'warn:rocks']] as [string, number, 1 | -1, string][]) signAt(c, R[r]!, at, d, 'sign', l);
    signAt(c, R.west!, 0.26, 1, 'guide', 'Skarvik~0.5 km|Ski resort');
    signAt(c, R.pass!, 0.06, 1, 'guide', '#Ski resort|Ski jump');
    signAt(c, R.lake!, 0.12, 1, 'guide', '#Lake|Ice circuit');
    signAt(c, R.east!, 0.7, -1, 'guide', 'Sawmill~1 km|Ice circuit');
    powerLine(c, [[-700, 1300], [-520, 900], [-400, 680], [-330, 520]], 46, 'powerpole');
    powerLine(c, [[240, 160], [380, 176], [540, 146], [700, 104], [960, 96]], 46, 'powerpole');
    powerLine(c, [[-1390, 500], [-900, 420], [-620, 380]], 190, 'pylon');
    scatter(c, 'boulder', 170, (x, z, h) => h > 1 && h < 150 && lakeD(x, z) > 1.1 && !piste(x, z) && !run(x, z), { s: [0.4, 1.1], tint: 'frost' });
    scatter(c, 'crag', 50, (x, z, h) => h > 60 && h < 170 && !piste(x, z) && !run(x, z), { s: [0.7, 1.7], margin: 12, tint: 'frost' });
    scatter(c, 'log', 26, (x, z, h) => h > 10 && lakeD(x, z) > 1.1 && !piste(x, z) && !run(x, z));
    scatter(c, 'snowman', 9, (x, z) => Math.hypot(x + 420, z - 160) < 190);
  },
  spawns: [
    { name: 'Skarvik village', x: 0, z: 0, yaw: 0, road: R.west, at: 0.36 },
    { name: 'Ski resort', x: 0, z: 0, yaw: 0, road: R.pass, at: 0.24 },
    { name: 'Ski jump', x: JUMP.x - JUMP.dx * 6, z: JUMP.z - JUMP.dz * 6, yaw: Math.atan2(-JUMP.dx, -JUMP.dz) },
    { name: 'Fjord bridge', x: 0, z: 0, yaw: 0, road: R.bridge, at: 0.22 },
    { name: 'Ice circuit', x: 0, z: 0, yaw: 0, road: R.ice, at: 0.03 },
    { name: 'Lake road', x: 0, z: 0, yaw: 0, road: R.lake, at: 0.3 },
    { name: 'Mountain track', x: 0, z: 0, yaw: 0, road: R.fjall, at: 0.8 },
  ],
};

/** On the slope of the ski jump. */
const run = (x: number, z: number): boolean => distTo(x, z, [[JUMP.x - 30, JUMP.z - 15], [-240, -226]]) < 60;
/** Cleared runs above the resort: two lanes down the mountain. */
function piste(x: number, z: number): boolean {
  for (const [ax, az, bx, bz, w] of PISTES) if (distTo(x, z, [[ax, az], [bx, bz]]) < w) return true;
  return false;
}
const PISTES: [number, number, number, number, number][] = [
  [-606, -325, -545, -95, 26],
  [-1010, -260, -640, -40, 24],
];

/** Harbour front: red cabins on the quay, trawlers, racks of nets, a fish hall. */
function harbour(c: BuildCtx, T: Site): void {
  const REDS = ['#8a2a20', '#8a2a20', '#96382a', '#d9a63a', '#e6e2d8', '#3f5a6a', '#8a2a20', '#5a6a4a'];
  const q = shore(c, -300, 330, 0.92, 0.3, 1.6);
  const Q = new Site(c, q.x, q.z, q.yaw);
  Q.yard('concrete', 0, -12, 74, 26);
  quay(c, [Q.p(-37, 1.4), Q.p(37, 1.4)], Math.max(2.2, Q.ground(0, -4)), -5, '#8f9296');
  Q.house('hall', -12, -16, 34, 14, 7, { sign: 'SKARVIK FISK', wall: 'ribbed', color: '#8a2a20' });
  Q.put('trawler', -6, 9, Math.PI / 2, { y: -0.6, v: 2 });
  Q.put('trawler', 22, 9, Math.PI / 2, { y: -0.6, v: 5 });
  for (let k = 0; k < 8; k++) Q.put(Q.pick(['palletload', 'nets', 'crate', 'lobster', 'forklift']), 12 + (k % 4) * 6, -14 + Math.floor(k / 4) * 6, k);
  for (let x = -34; x < 36; x += 10) Q.put('quaybollard', x, -0.4);
  const row = { set: 3.4, gap: 3.4, terrace: 2.4, lamp: 'oldlamp' as const, every: 30, props: ['bin', 'bench', 'snowpile', 'barrels', 'sled', 'mailbox'], cars: 0.26 };
  let shop = 0;
  const SIGNS = ['SKARVIK FISK', 'KAFFE & KAKE', 'BAKERI', 'NORDLYS HOTEL', 'SKI & SPORT', 'APOTEK', 'THE COD', 'POST'];
  street(c, R.west!, 0.31, 0.46, { ...row, pick: (q, k) => (k % 3 === 1 ? { style: 'shop', w: 11 + q.rnd() * 3, d: 11, h: 7.6, o: { sign: SIGNS[shop++ % SIGNS.length], wall: 'boards', color: REDS[Math.floor(q.rnd() * REDS.length)] } } : { style: 'cabin', w: 10 + q.rnd() * 3, d: 9, h: 4 + q.rnd() * 1.6, o: { wall: 'boards', color: REDS[Math.floor(q.rnd() * REDS.length)] } }) });
  street(c, R.hamlet!, 0.02, 0.1, { ...row, pick: (q) => ({ style: 'cabin', w: 10.5, d: 9, h: 4.6, o: { wall: 'boards', color: REDS[Math.floor(q.rnd() * REDS.length)] } }) });
  street(c, R.east!, 0.38, 0.52, { ...row, cars: 0.1, gap: 14, walks: false, pick: (q) => ({ style: 'cabin', w: 10 + q.rnd() * 3, d: 9, h: 4.6, back: q.rnd() * 5, o: { wall: 'boards', color: REDS[Math.floor(q.rnd() * REDS.length)] } }) });
  zebra(c, R.west!, 0.385);
  junction(c, R.west!, R.pass!);
  // Boats at two landings, with cabins on the shore between them.
  for (const [x, z, piers] of [[-250, 214, 3], [-146, -20, 2]] as [number, number, number][]) {
    const m = shore(c, x, z, 0.92, 0.3, 0.9);
    const S = new Site(c, m.x, m.z, m.yaw);
    marina(S, { piers, len: 34, water: 0 });
    for (const e of [-1, 1]) S.put('trawler', e * (piers * 11 + 14), 22, 0, { y: -0.6, v: e + 3 });
    for (let k = 0; k < 8; k++) S.put(S.pick(['nets', 'lobster', 'barrels', 'crate', 'canoerack']), -22 + k * 6, -3 - (k % 2) * 2, k);
  }
  const l = shore(c, 60, 560, -0.9, 0.2, 3);
  T.put('lighthouse', l.x + 6, l.z, 0.3, { s: 0.7 });
}

/** Ski hotel, lifts, chalets, and the ski jump. */
function resort(c: BuildCtx, T: Site): void {
  const S = on(c, P.resort);
  carPark(S.at(24, 2), 62, 52, { full: 0.7, tree: 'snowspruce' });
  S.house('lodge', -34, -8, 32, 17, 11, { sign: 'SKARVIK SKI HOTEL' });
  S.house('cabin', -48, 18, 12, 8, 4, { sign: 'SKI HIRE', wall: 'boards', color: '#8a2a20' });
  for (let k = 0; k < 9; k++) S.put(S.pick(['skis', 'sled', 'picnic', 'skis', 'bench']), -32 + k * 3.4, 10 + (k % 2) * 3, 0.1 * k);
  for (const x of [-10, -4, 2]) S.put('flag', x, 26);
  S.put('campfire', -24, 20);
  S.put('snowman', -18, 22, 0.4);
  // Lifts beside the runs: pylons with a cable between them.
  for (const [ax, az, bx, bz] of PISTES) {
    const dx = ax - bx,
      dz = az - bz,
      len = Math.hypot(dx, dz);
    const ox = (-dz / len) * 32,
      oz = (dx / len) * 32;
    const yaw = Math.atan2(-dx, -dz);
    let prev: [number, number, number] | null = null;
    for (let s = 0; s <= len; s += 38) {
      const x = bx + (dx * s) / len + ox,
        z = bz + (dz * s) / len + oz;
      if (c.onRoad(x, z, 3)) continue;
      T.put('skilift', x, z, yaw);
      const top: [number, number, number] = [x, c.hf.height(x, z) + 8.4, z];
      if (prev) for (const e of [-1.6, 1.6]) {
        const a: [number, number, number] = [prev[0] + (ox / 32) * e, prev[1], prev[2] + (oz / 32) * e],
          b: [number, number, number] = [top[0] + (ox / 32) * e, top[1], top[2] + (oz / 32) * e];
        c.map.wires.push({ a, b, sag: 1.4, thick: 0.05 });
      }
      prev = top;
    }
    const hut = T.at(bx + ox, bz + oz, yaw);
    if (!c.onRoad(hut.x, hut.z, 9)) hut.house('cabin', 0, 9, 9, 7, 4, { wall: 'boards', color: '#4a5a66' });
    // Nets and flags down the run.
    for (let s = 20; s < len - 10; s += 26) for (const e of [-1, 1]) {
      const x = bx + (dx * s) / len + (e * (dz / len)) * 21,
        z = bz + (dz * s) / len - (e * (dx / len)) * 21;
      if (!c.onRoad(x, z, 3)) T.put('goal', x, z, yaw, { s: 0.5 });
    }
  }
  // The jump: judges' tower, a stand at the foot, lights along the run-in, distance marks on the landing.
  const J = T.at(JUMP.x, JUMP.z, Math.atan2(JUMP.dx, JUMP.dz));
  const Top = on(c, P.top);
  carPark(Top, 50, 34, { full: 0.3, surface: 'gravel' });
  J.house('control', 27, 236, 7, 7, 15, { wall: 'boards', color: '#8a2a20' }, -Math.PI / 2);
  for (let s = 8; s < 156; s += 18) for (const e of [-1, 1]) J.put('lamp', e * 11, s, (e * Math.PI) / 2 + Math.PI);
  for (let s = 180; s < 360; s += 20) {
    J.line([[-9, s], [9, s]], 0.5, s === 300 ? 'red' : 'blue');
    if (s % 40 === 0) for (const e of [-1, 1]) J.put('flag', e * 12, s);
  }
  J.line([[-4, 0], [-4, 156]], 0.3, 'blue');
  J.line([[4, 0], [4, 156]], 0.3, 'blue');
  J.line([[-7, 158], [7, 158]], 0.6, 'red');
  for (const x of [-34, 34]) J.house('stand', x, 398, 40, 12, 7, { color: '#9aa3aa' }, x < 0 ? Math.PI / 2 : -Math.PI / 2);
  J.put('screen', 0, 452, Math.PI);
  J.put('archway', 0, 376, 0, { label: 'SKARVIK JUMP' });
  for (const x of [-24, 24]) J.put('crowd', x, 398, x < 0 ? Math.PI / 2 : -Math.PI / 2);
}

/** The frozen lake: cleared ice, huts, a rink, the paddock of the ice race. */
function lake(c: BuildCtx, T: Site): void {
  // Where the wind has swept the ice bare.
  for (let k = 0; k < 26; k++) {
    const a = k * 2.4,
      r = Math.sqrt((k + 0.5) / 26) * 0.84;
    T.yard('ice', LAKE.x + Math.cos(a) * r * LAKE.rx, LAKE.z + Math.sin(a) * r * LAKE.rz, T.between(60, 150), T.between(34, 80), T.between(-0.6, 0.6));
  }
  const k2 = T.at(980, -330, 0.3);
  k2.yard('ice', 0, 0, 46, 24, 0, 0.02);
  k2.line([[-22, -11], [22, -11], [22, 11], [-22, 11]], 0.2, 'red', { closed: true });
  k2.line([[0, -11], [0, 11]], 0.3, 'red');
  k2.circle(0, 0, 4, 0.12, 'blue');
  for (const e of [-1, 1]) k2.put('goal', e * 18, 0, (e * Math.PI) / 2);
  for (const [x, z, yaw] of [[1010, -178, 0.4], [780, -140, 2], [900, -408, 1], [590, -270, 3], [1090, -300, 5], [700, -410, 0.2]] as number[][]) {
    if (c.onRoad(x!, z!, 8) || lakeD(x!, z!) > 0.96) continue;
    const H = T.at(x!, z!, yaw!);
    H.house('cabin', 0, 0, 5, 4, 2.6, { wall: 'boards', color: '#5a6a4a' });
    H.put('sled', 4, 2, 1);
    H.put('deckchair', -3.6, 3, 0.4);
    H.put('barrels', 3.6, -1);
  }
  const G = on(c, P.paddock);
  G.yard('gravel', 0, 0, 82, 42);
  for (let k = 0; k < 6; k++) {
    if (c.inLane(...G.p(-34 + k * 9, -10), G.ground(-34 + k * 9, -10), 6.5)) continue;
    G.put(k % 2 ? 'marquee' : 'trailer', -34 + k * 9, -10, 0.02, { v: k * 3 });
    if (k % 3 === 0) G.put('rig', -34 + k * 9, 6, 0, { v: k });
  }
  G.parking(18, 12, 14, { full: 0.7 });
  G.put('welcome', -36, 17, 0.2, { label: 'ICE RACE|LAKE SKARVIK' });
  for (const [x, z, yaw] of [[820, -58, Math.PI], [900, -58, Math.PI], [1010, -218, -1.2]] as number[][]) if (!c.onRoad(x!, z!, 7)) {
    T.put('bleachers', x!, z!, yaw!);
    T.at(x!, z!, yaw!).put('crowd', 0, 4.4);
  }
  lineUp(c, R.ice!, 0, 1, 24, 2.4, 'adboard', { sides: [1], face: 'road' });
  lineUp(c, R.ice!, 0, 1, 16, 1.8, 'snowpile', { sides: [-1], jitter: 1, s: 0.8 });
}

/** One tower each side of the fjord bridge with fans of cables. */
function suspensionLike(c: BuildCtx): void {
  const r = c.map.roads[R.bridge!]!;
  for (const at of [0.325, 0.665]) {
    const i = Math.round(at * r.n);
    const yaw = Math.atan2(-r.tx[i]!, -r.tz[i]!);
    new Site(c, r.x[i]!, r.z[i]!, yaw).put('bridgetower', 0, 0, 0, { v: 2, y: r.y[i]! - 16.5 });
    for (let k = -9; k <= 9; k++) {
      const j = i + k * 5;
      if (!k || j < 2 || j > r.n - 3) continue;
      for (const e of [-1, 1]) {
        const a: [number, number, number] = [r.x[i]! - r.tz[i]! * e * 10.4, r.y[i]! + 44 - Math.abs(k) * 0.6, r.z[i]! + r.tx[i]! * e * 10.4];
        const b: [number, number, number] = [r.x[j]! - r.tz[j]! * e * 5.2, r.y[j]! + 0.2, r.z[j]! + r.tx[j]! * e * 5.2];
        c.map.wires.push({ a, b, sag: 0, thick: 0.16 });
      }
    }
  }
}
