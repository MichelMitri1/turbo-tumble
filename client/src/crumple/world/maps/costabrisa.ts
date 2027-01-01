/**
 * Costa Brisa: a Mediterranean coast. A corniche along limestone cliffs, a harbour village stacked
 * up its bay below a stone railway viaduct, a beach, a motorway striding over the valleys, terraced
 * olive groves, a hill town, a marble quarry and a circuit in the hills behind the sea.
 */
import { Surf } from '../../sim/heightfield';
import { Noise, smoothstep } from '../noise';
import { Site } from '../kit';
import type { BuildCtx, MapDef, RoadDef } from '../mapgen';
import { beside, carPark, churchyard, drive, farm, fenceAlong, gasStation, junction, lineUp, marina, on, plot, portals, powerLine, quay, scatter, shore, signAt, square, street, train, VILLAGE, zebra } from '../places';
import { boxMask, discMask, distTo } from '../shapes';

const N = new Noise(311);
const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
/** Where the sea begins, by x: a cape in the west, a deep bay with the village, a long beach. */
const coast = (x: number) => 236 + 62 * N.fbm(x / 230, 1.7, 3) * (1 - 0.75 * bump(x, 800, 260)) + 370 * bump(x, -880, 165) - 196 * bump(x, 210, 150);
/** The coast road's line: a little inland, straight across the neck of the cape. */
const corniche = (x: number) => coast(x) - 44 - 350 * bump(x, -880, 180) + 10 * bump(x, 210, 120) - 34 * bump(x, 800, 250);
const XS = Array.from({ length: 32 }, (_, i) => -1390 + (i * 2780) / 31);
const MOTORWAY: [number, number][] = [[-1390, -400], [-1000, -330], [-600, -360], [-200, -320], [150, -300], [420, -400], [700, -478], [1000, -486], [1390, -430]];
const TOWN = { x: 214, z: -1118, h: 150 };
const QUARRY = { x: -470, z: -830 };

const R: Record<string, number> = {};
const roads: RoadDef[] = [];
const road = (name: string, d: RoadDef) => {
  R[name] = roads.length;
  roads.push(d);
};
road('coast', { pts: XS.map((x) => [x, corniche(x)] as [number, number]), kind: 'road', lanes: 1, laneW: 3.6, speed: 60, smooth: 90, maxGrade: 0.085, minY: 4.4 });
road('hill', {
  pts: [[232, corniche(232)], [250, -110], [236, -210], [170, -300], [70, -350], [40, -450], [120, -560], [270, -590], [330, -672], [212, -730], [70, -704], [-40, -760], [6, -860], [120, -890], [276, -930], [344, -1000], [320, -1066], [262, -1066]],
  kind: 'road', lanes: 1, laneW: 3.4, speed: 45, smooth: 40, maxGrade: 0.105,
});
road('ridge', {
  over: [3],
  pts: [[166, -1080], [60, -1096], [-130, -1050], [-300, -1096], [-470, -1050], [-640, -1010], [-770, -900], [-740, -770], [-850, -680], [-1010, -650], [-1110, -570], [-1010, -500], [-880, -480], [-850, -420], [-960, -385], [-1040, -300], [-960, -210], [-1060, -140], [-1130, -50], [-1060, 24], [-1000, corniche(-1000)]],
  kind: 'road', lanes: 1, laneW: 3.4, speed: 50, smooth: 50, maxGrade: 0.1,
});
road('motorway', { pts: MOTORWAY, kind: 'highway', lanes: 2, laneW: 3.6, median: 2.6, speed: 110, smooth: 200, viaduct: true, prof: [[0, 60], [0.25, 70], [0.55, 62], [0.75, 66], [1, 58]] });
road('alta', { pts: [[-16, corniche(-16)], [48, 74], [120, -30], [200, -84], [300, -76], [370, 20], [436, corniche(436)]], kind: 'road', lanes: 1, laneW: 3.2, speed: 25, smooth: 40, maxGrade: 0.1 });
road('circuit', {
  pts: [[560, 66], [700, 84], [860, 78], [1000, 90], [1088, 56], [1108, -30], [1040, -90], [960, -62], [900, -112], [960, -190], [1060, -222], [1080, -310], [990, -360], [880, -320], [800, -242], [700, -262], [640, -340], [552, -330], [520, -240], [588, -168], [640, -90], [592, -32], [512, -10], [500, 44]],
  closed: true, kind: 'road', circuit: 'brisa', title: 'AUTODROMO BRISA', start: 0.09, lanes: 1, laneW: 11, shoulder: 2.2, speed: 0, smooth: 150, maxGrade: 0.075, oneWay: true,
});
road('gate', { pts: [[770, corniche(770)], [776, 150], [780, 81]], kind: 'road', lanes: 1, laneW: 3.4, speed: 0, smooth: 30 });
road('cape', { pts: [[-880, corniche(-880)], [-850, 260], [-900, 340], [-862, 430], [-886, 510]], kind: 'road', lanes: 1, laneW: 3, speed: 0, smooth: 30, maxGrade: 0.12 });
road('quarry', { pts: [[-300, -1096], [-352, -1010], [-396, -934], [-520, -950], [-590, -870], [-560, -770], [-470, -740], [-404, -790], [-430, -846]], kind: 'dirt', lanes: 1, laneW: 3.6, speed: 0, smooth: 20, maxGrade: 0.18 });
road('rail', { pts: [[-430, -190], [-250, -170], [-60, -186], [120, -200], [300, -200], [450, -214]], kind: 'rail', lanes: 1, laneW: 1.6, speed: 0, viaduct: true, over: [1], prof: [[0, 47], [0.5, 42], [1, 45]] });
road('track', { pts: [[-40, -760], [-170, -700], [-250, -610], [-390, -560], [-520, -620], [-640, -560], [-740, -610], [-840, -640]], kind: 'dirt', lanes: 1, laneW: 3, speed: 0, smooth: 18, maxGrade: 0.24 });

road('grove', { pts: [[-650, corniche(-650)], [-618, -30], [-540, -110], [-474, -56], [-380, -30], [-310, 50], [-292, corniche(-292)]], kind: 'dirt', lanes: 1, laneW: 3, speed: 0, smooth: 18, maxGrade: 0.2 });

const COAST = { pts: roads[0]!.pts };
const P = {
  town: plot(214, -1112, 96, 84, 0, { y: TOWN.h, blend: 24 }),
  townChurch: plot(214, -1184, 44, 50, 0, { y: TOWN.h, blend: 24 }),
  piazza: plot(214, corniche(214) - 40, 60, 34, 0, { y: 5.4, blend: 18 }),
  gas: beside(COAST, 0.2, 1, 27, 46, 36),
  farmA: plot(-250, -260, 60, 46, 0.4),
  farmB: plot(560, -660, 60, 46, -0.3, { blend: 40 }),
  farmC: plot(1210, -120, 60, 46, -1.2, { blend: 34 }),
  beachPark: beside(COAST, 0.76, 1, 38, 96, 34),
  view: beside(COAST, 0.36, 1, 21, 46, 18),
  view2: plot(-776, -832, 40, 26, 1.2, { blend: 30 }),
  pits: plot(772, 26, 210, 92, 0, { blend: 60 }),
  chapel: plot(88, -104, 44, 50, 0.4, { blend: 30 }),
  light: plot(-884, 536, 40, 36, 0, { blend: 14 }),
};

export const costabrisa: MapDef = {
  id: 'costabrisa',
  name: 'Costa Brisa',
  blurb: 'A Mediterranean coast: a corniche on limestone cliffs, a harbour village under a stone viaduct, a long beach, a motorway on stilts, hairpins to a hill town, a marble quarry and a rolling 2.6 km circuit.',
  size: 2800,
  cell: 2,
  seed: 311,
  sky: 'day',
  haze: [0, 6400],
  biome: 'coast',
  water: 0,
  height(x, z) {
    const d = coast(x) - z + 9 * N.fbm(x / 46, z / 46, 3);
    const beach = smoothstep(500, 600, x) * (1 - smoothstep(1040, 1150, x));
    const bay = bump(x, 210, 170) ** 0.7;
    const soft = Math.max(beach, bay > 0.55 ? 1 : bay / 0.55);
    if (d < 0) return Math.max(-24, -0.6 + d * (0.3 - 0.24 * beach)) + 1.2 * N.fbm(x / 60, z / 60, 2) * smoothstep(0, -40, d);
    const cliff = smoothstep(0, 15, d) * (25 + 12 * N.fbm(x / 170, z / 170, 3)) + Math.min(d, 420) * 0.05;
    const low = -0.6 + d * 0.085 * (1 - smoothstep(50, 60, d) * 0.4) + smoothstep(70, 420, d) * 30;
    let h = cliff + (low - cliff) * soft;
    const calm = 1 - 0.8 * boxMask(x, z, 480, -390, 1130, 200, 130);
    h += smoothstep(300, 1250, d) * (58 + 104 * N.ridged(x / 720, z / 720, 4)) * calm;
    h += 11 * N.fbm(x / 150 + 9, z / 150, 4) * smoothstep(120, 420, d) * (0.4 + 0.6 * calm);
    h += smoothstep(1420, 2500, d) * 260 * N.ridged(x / 900, z / 900, 4);
    // The hills lie back from the motorway; the hill town stands on its own summit.
    const m = distTo(x, z, MOTORWAY);
    const cap = 57 + Math.max(0, m - 24) * 0.44 + 7 * N.fbm(x / 70, z / 70, 3) * smoothstep(24, 120, m);
    if (h > cap) h = cap + (h - cap) * 0.12 * smoothstep(24, 160, m);
    const far = Math.hypot(x - TOWN.x, z - TOWN.z);
    const top = TOWN.h - Math.max(0, far - 66) * 0.42 + 6 * N.fbm(x / 60, z / 60, 3) * smoothstep(60, 120, far);
    h = Math.max(top, h + (Math.min(h, top) - h) * (1 - smoothstep(130, 330, far)));
    // Old terraces for olives and vines.
    const t = smoothstep(0.02, 0.14, N.fbm(x / 210 + 3, z / 210, 3)) * smoothstep(34, 50, h) * (1 - smoothstep(170, 220, h)) * calm;
    if (t > 0) {
      const f = h / 4.2,
        k = Math.floor(f);
      h += (4.2 * (k + smoothstep(0.62, 1, f - k)) - h) * t * 0.85;
    }
    // The quarry steps down into its hill.
    const q = discMask(x, z, QUARRY.x, QUARRY.z, 150);
    if (q > 0) h -= 46 * (Math.floor(Math.min(0.999, q * 1.5) * 5) / 5 + 0.2 * smoothstep(0.8, 1, (Math.min(0.999, q * 1.5) * 5) % 1));
    return h;
  },
  ground(x, z, h, slope) {
    const beach = x > 520 && x < 1130;
    if (h < (beach ? 3.2 : 1.6)) return slope > 0.6 ? Surf.Rock : Surf.Sand;
    if (Math.hypot(x - QUARRY.x, z - QUARRY.z) < 138) return slope > 0.6 ? Surf.Rock : Surf.Gravel;
    if (slope > 0.82) return Surf.Rock;
    if (slope > 0.6 || N.fbm(x / 34, z / 34, 3) > 0.33) return Surf.Dirt;
    return Surf.Grass;
  },
  flats: Object.values(P),
  roads,
  trees: {
    density: 0.85,
    kinds: ['olive', 'cypress', 'pine', 'bush', 'palm'],
    minH: 4,
    maxSlope: 1.05,
    grid: 8.5,
    wood(x, z, h) {
      const n = N.fbm(x / 140, z / 140, 3);
      const olives = smoothstep(0.02, 0.14, N.fbm(x / 210 + 3, z / 210, 3)) * (h > 36 && h < 200 ? 1 : 0);
      if (Math.hypot(x - QUARRY.x, z - QUARRY.z) < 150) return 0;
      return Math.max(olives * 0.7, 0.2 + 0.7 * smoothstep(0.0, 0.26, n), 0.62 * smoothstep(120, 200, h)) * (h < 6 ? 0.25 : 1);
    },
    pick(x, z, h, r) {
      if (h < 9 && x > 480) return r < 0.6 ? 'palm' : 'bush';
      const olives = N.fbm(x / 210 + 3, z / 210, 3) > 0.05 && h > 36 && h < 200;
      if (olives) return r < 0.84 ? 'olive' : r < 0.93 ? 'cypress' : 'bush';
      if (h > 210) return r < 0.6 ? 'pine' : r < 0.9 ? 'bush' : 'cypress';
      return r < 0.36 ? 'pine' : r < 0.52 ? 'cypress' : r < 0.66 ? 'olive' : 'bush';
    },
  },
  build(c) {
    const T = new Site(c, 0, 0);
    village(c, T);
    hillTown(c);
    beach(c, T);
    circuit(c, T);
    // ------------------------------------------------------------ along the corniche
    gasStation(on(c, P.gas), 'STELLA');
    for (const [a, b, s] of [[0.02, 0.17, 1], [0.24, 0.46, 1], [0.86, 0.98, 1]] as [number, number, 1 | -1][]) {
      fenceAlong(c, R.coast!, a, b, s, 1.2, 'parapet', 4);
    }
    fenceAlong(c, R.coast!, 0.05, 0.44, -1, 1.3, 'guardstone', 6);
    const villas = { set: 7, gap: 16, walks: false, terrace: 3, lamp: 'oldlamp' as const, every: 46 };
    for (const [a, b] of [[0.05, 0.16], [0.28, 0.45], [0.87, 0.96]]) street(c, R.coast!, a!, b!, { ...villas, sides: [-1], pick: (q, k) => (k % 4 === 3 ? null : { style: 'villa', w: 12 + q.rnd() * 6, d: 11, h: 6 + (q.rnd() > 0.6 ? 3 : 0), back: q.rnd() * 7 }) });
    const V = on(c, P.view);
    V.yard('gravel', 0, 0, 44, 15);
    V.parking(-4, 2, 8, { full: 0.5 });
    V.fence('parapet', [[-21, -7.4], [21, -7.4]], 4);
    for (const x of [8, 13, 18]) V.put('bench', x, -6, Math.PI);
    V.put('plate', 20, 4, 0, { v: 0, label: 'BELVEDERE|COSTA BRISA' });
    // ------------------------------------------------------------ the cape
    const L = on(c, P.light);
    L.yard('gravel', 0, 0, 38, 34);
    L.put('lighthouse', 4, 6);
    L.house('villa', -11, 0, 12, 9, 5.6, { color: '#efe8da' }, Math.PI / 2);
    L.fence('stonewall', [[-19, -17], [-19, 17], [19, 17], [19, -17]], 4);
    L.car(10, -10, 0.4);
    signAt(c, R.cape!, 0.06, 1, 'plate', 'FARO|DEAD END');
    // ------------------------------------------------------------ farms, quarry, viewpoint
    for (const [p, crops] of [[P.farmA, 1], [P.farmB, 2], [P.farmC, 3]] as const) farm(on(c, p), { crops, tree: 'cypress', silo: 0, dry: true });
    quarry(c);
    const W = on(c, P.view2);
    W.yard('gravel', 0, 0, 36, 22);
    W.parking(0, 0, 6, { full: 0.5 });
    W.fence('parapet', [[-18, -11], [18, -11]], 4);
    W.put('caravan', 13, 5, 0.4);
    // ------------------------------------------------------------ railway, motorway
    portals(c, R.rail!);
    train(c, R.rail!, 0.3, ['loco', 'boxcar', 'boxcar', 'tankcar', 'tankcar'], 1);
    for (const [at, l] of [[0.12, 'Capo Brisa|Quarry~2 km'], [0.38, 'Costa Brisa|Beach~3 km'], [0.7, 'Autodromo|Beach~1 km']] as [number, string][]) for (const d of [1, -1] as const) signAt(c, R.motorway!, at + d * 0.012, d, 'gantrysign', l, 3.4);
    fenceAlong(c, R.hill!, 0.25, 0.96, 1, 1.2, 'parapet', 4);
    fenceAlong(c, R.ridge!, 0.08, 0.92, -1, 1.2, 'guardstone', 6);
    for (const [r, at, l] of [['hill', 0.12, 'warn:bend'], ['hill', 0.5, 'warn:rocks'], ['ridge', 0.2, 'warn:bend'], ['ridge', 0.7, 'warn:bend'], ['coast', 0.06, 'limit:45'], ['coast', 0.44, 'limit:25'], ['coast', 0.62, 'limit:25']] as [string, number, string][]) signAt(c, R[r]!, at, 1, 'sign', l);
    signAt(c, R.coast!, 0.43, 1, 'guide', 'Porto Brisa~0.5 km|Hill town');
    signAt(c, R.coast!, 0.68, -1, 'guide', 'Porto Brisa~0.5 km|Hill town');
    signAt(c, R.coast!, 0.7, 1, 'guide', '#Beach|Autodromo');
    powerLine(c, [[-1300, 60], [-1000, -20], [-700, -60], [-420, -40]], 46, 'powerpole');
    powerLine(c, [[-1390, -760], [-1000, -700], [-560, -640], [300, -640], [1390, -720]], 190, 'pylon');
    for (const [x, z] of [[620, -760], [760, -790], [900, -770], [1050, -800], [1200, -760]] as [number, number][]) T.put('turbine', x, z, 0.4);
    scatter(c, 'boulder', 190, (_x, _z, h) => h > 14 && h < 230, { s: [0.4, 1.4], tint: 'pale' });
    scatter(c, 'rock', 70, (_x, _z, h) => h > 40 && h < 240, { s: [0.5, 1.2], tint: 'pale', margin: 9 });
    scatter(c, 'stonewall', 60, (x, _z, h) => h > 40 && h < 170 && x < 480, { s: [1, 1] });
  },
  spawns: [
    { name: 'Porto Brisa', x: 0, z: 0, yaw: 0, road: R.coast, at: 0.555 },
    { name: 'Corniche', x: 0, z: 0, yaw: 0, road: R.coast, at: 0.26 },
    { name: 'Motorway', x: 0, z: 0, yaw: 0, road: R.motorway, at: 0.3 },
    { name: 'Autodromo Brisa', x: 0, z: 0, yaw: 0, road: R.circuit, at: 0.05 },
    { name: 'Beach', x: 0, z: 0, yaw: 0, road: R.coast, at: 0.76 },
    { name: 'Hill town', x: 0, z: 0, yaw: 0, road: R.hill, at: 0.94 },
    { name: 'Ridge road', x: 0, z: 0, yaw: 0, road: R.ridge, at: 0.34 },
  ],
};

/** Porto Brisa: harbour, piazza and two terraced streets. */
function village(c: BuildCtx, T: Site): void {
  square(on(c, P.piazza), 56, 30, { paving: 'setts', tree: 'olive', centre: 'fountain', market: 4 });
  let shop = 0;
  const COLOURS = ['#e8b48a', '#dc9a78', '#e9cf9c', '#d98f7a', '#efe0c0', '#c97f66', '#e6c27a', '#b9c4b0', '#e3a99a'];
  const old = { set: 3, gap: 0.15, lamp: 'oldlamp' as const, every: 24, terrace: 2.2, props: ['bin', 'bench', 'planter', 'aframe', 'cafe', 'planter', 'newsbox'], cars: 0.3 };
  const house = (q: BuildCtx, k: number, tall: number) => {
    const color = COLOURS[Math.floor(q.rnd() * COLOURS.length)]!;
    return k % 3 === 0
      ? { style: 'arcade' as const, w: 11 + q.rnd() * 5, d: 11, h: 8 + q.rnd() * tall, o: { sign: VILLAGE[shop++ % VILLAGE.length], color } }
      : { style: 'villa' as const, w: 8.5 + q.rnd() * 4, d: 10.5, h: 8 + q.rnd() * tall, o: { color } };
  };
  // Land side of the harbour road, both sides of the upper street, and up the hill.
  street(c, R.coast!, 0.5, 0.548, { ...old, sides: [-1], pick: (q, k) => house(q, k, 4) });
  street(c, R.coast!, 0.578, 0.64, { ...old, sides: [-1], pick: (q, k) => house(q, k, 4) });
  street(c, R.alta!, 0.06, 0.94, { ...old, cars: 0.16, pick: (q, k) => house(q, k, 4) });
  street(c, R.hill!, 0.04, 0.2, { ...old, cars: 0.12, pick: (q, k) => house(q, k, 3) });
  // Second rows, higher up, reached by steps.
  const upper = { set: 19, gap: 0.6, walks: false, terrace: 6, pick: (q: BuildCtx, k: number) => ({ ...house(q, k, 5), back: q.rnd() * 3 }) };
  street(c, R.coast!, 0.5, 0.64, { ...upper, sides: [-1] });
  street(c, R.alta!, 0.06, 0.94, upper);
  street(c, R.alta!, 0.1, 0.9, { ...upper, set: 36, sides: [-1, 1] });
  street(c, R.hill!, 0.05, 0.16, upper);
  junction(c, R.alta!, R.hill!);
  zebra(c, R.coast!, 0.566);
  churchyard(on(c, P.chapel), 'chapel', { tree: 'cypress' });
  // Harbour: quay along the head of the bay with boats on it.
  const m = shore(c, 212, corniche(212) + 14, 0, 1, 0.4);
  const zq = m.z - 1;
  T.yard('setts', 212, (corniche(212) + zq) / 2 + 3, 150, zq - corniche(212) - 6);
  quay(c, [[132, zq], [292, zq]], 3.4, -4, '#b8ab92');
  marina(new Site(c, 212, zq + 2, 0), { piers: 4, len: 52, water: 0 });
  for (let k = 0; k < 9; k++) {
    const x = 142 + k * 17;
    T.put('oldlamp', x, zq - 3.4);
    T.put(T.pick(['nets', 'lobster', 'crate', 'bench', 'barrels', 'quaybollard']), x + 6, zq - 4, k);
    if (k % 2) {
      T.put('cafe', x + 3, zq - 12, k);
      T.put('parasol', x + 3, zq - 12);
    }
  }
  for (const [x, z, y] of [[150, 24, 0.4], [270, 30, -0.6], [210, 70, 1.5]] as [number, number, number][]) T.put('trawler', x, zq + z + 40, y, { y: -0.6, v: Math.round(x) });
  T.put('yacht', 330, zq + 130, 0.7, { y: -0.5 });
  T.put('yacht', 90, zq + 150, 2.2, { y: -0.5 });
}

/** Monte Brisa: square, church and stone houses on the summit. */
function hillTown(c: BuildCtx): void {
  const S = on(c, P.town);
  square(S.at(0, 0), 52, 40, { paving: 'flags', tree: 'cypress', centre: 'statue', market: 3 });
  const ring: [number, number, number][] = [];
  for (const x of [-38, -26, -14, -2, 10, 22, 34]) ring.push([x, -32, 0]);
  for (const z of [-18, -5, 8]) ring.push([-38, z, Math.PI / 2], [38, z, -Math.PI / 2]);
  ring.forEach(([x, z, yaw], k) => S.house(k % 4 === 1 ? 'arcade' : 'villa', x, z, 11.4, 11, 7 + S.rnd() * 5, { wall: k % 3 ? 'stone' : undefined, sign: k % 4 === 1 ? VILLAGE[(k * 5) % VILLAGE.length] : undefined }, yaw));
  churchyard(on(c, P.townChurch), 'chapel', { tree: 'cypress' });
  S.house('control', 44, -34, 9, 9, 19, { wall: 'stone' });
  S.parking(-22, 32, 9, { full: 0.6, turn: 0 });
  for (let k = 0; k < 6; k++) S.put('oldlamp', -25 + k * 10, 22);
  S.put('welcome', 30, 36, 0.2, { label: 'MONTE BRISA|150 M' });
}

/** Sand, parasols in rows, a promenade with palms, a pier. */
function beach(c: BuildCtx, T: Site): void {
  street(c, R.coast!, 0.705, 0.83, { set: 3, gap: 7, sides: [-1], lamp: 'lamp', every: 34, terrace: 2, props: ['bin', 'bench', 'planter', 'newsbox', 'phone'], cars: 0.4, trees: 'palm', pick: (q, k) => (k % 5 === 4 ? { style: 'tower', w: 24, d: 15, h: 25, o: { sign: 'HOTEL MIRAMAR', o: { type: 2 } } } : k % 2 ? { style: 'arcade', w: 15 + q.rnd() * 5, d: 12, h: 9 + q.rnd() * 4, o: { sign: VILLAGE[k % VILLAGE.length] } } : { style: 'villa', w: 13 + q.rnd() * 4, d: 11, h: 6 + q.rnd() * 4 }) });
  street(c, R.coast!, 0.705, 0.83, { set: 3, gap: 0, sides: [1], lamp: 'oldlamp', every: 30, props: ['bench', 'bin', 'planter'], trees: 'palm', pick: () => null });
  carPark(on(c, P.beachPark), 92, 32, { full: 0.7, tree: 'palm' });
  for (let x = 590; x < 1050; x += 6.5) {
    if (Math.abs(x - 800) < 9) continue;
    for (let q = 0; q < 3; q++) {
      const z = coast(x) - 9 - q * 7 + 2.4 * N.fbm(x / 20, q, 2);
      if (T.rnd() < 0.24 || c.hf.height(x, z) < 0.4) continue;
      T.put('parasol', x, z);
      T.put('deckchair', x - 1.2, z + 0.6, 0.1);
      if (T.rnd() > 0.4) T.put('deckchair', x + 1.2, z + 0.6, -0.1);
    }
  }
  for (const x of [640, 760, 860, 980]) {
    const z = coast(x) - 34;
    const y = c.hf.height(x, z);
    if (y < 1) continue;
    T.house('kiosk', x, z, 9, 6, 3.6, { sign: x % 40 ? 'GELATO' : 'SURF BAR' });
    T.put('surfboards', x + 8, z + 1, 0.2);
    T.put('lifebuoy', x - 7, z + 3);
    for (let k = 0; k < 3; k++) T.put('cafe', x - 6 + k * 5, z + 6, k);
  }
  const p = shore(c, 800, coast(800) - 26, 0, 1, 1);
  for (let k = 0; k < 24; k++) T.put('jetty', p.x, p.z + k * 4, 0, { y: 1.4 });
  for (let k = 0; k < 7; k++) T.put(k % 2 ? 'boat' : 'yacht', 700 + k * 44, coast(800) + 80 + ((k * 37) % 60), k * 1.3, { y: k % 2 ? -0.38 : -0.5 });
}

/** The marble quarry: benches of cut stone, diggers and trucks. */
function quarry(c: BuildCtx): void {
  const Q = new Site(c, QUARRY.x, QUARRY.z);
  Q.put('excavator', 20, 6, 0.8);
  Q.put('haultruck', -24, -20, 2.2);
  Q.put('haultruck', 30, 44, 0.6);
  Q.put('dozer', -30, 22, 1);
  for (let k = 0; k < 40; k++) {
    const a = k * 2.4,
      r = 18 + (k % 7) * 9;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    if (c.onRoad(QUARRY.x + x, QUARRY.z + z, 3)) continue;
    const y = Q.ground(x, z);
    const s = 1.6 + Q.rnd() * 1.6;
    c.prop({ kind: 'plate', cx: QUARRY.x + x, cz: QUARRY.z + z, cy: y + s * 0.42, sx: s * 1.5, sy: s, sz: s, yaw: a, color: k % 3 ? '#e9e4d8' : '#d6cfc0' });
  }
  Q.put('portacabin', -40, -10, 1.2);
  Q.put('gravestones', 0, -34, 0);
}

/** Paddock, stands and cypress rows of the Autodromo. */
function circuit(c: BuildCtx, T: Site): void {
  lineUp(c, R.circuit!, 0, 1, 30, 11.6, 'adboard', { sides: [1], face: 'road' });
  for (const [x, z, yaw] of [[1010, 16, Math.PI * 0.9], [1010, -270, -0.5], [600, -250, -1.2], [560, 14, 2.6]] as number[][]) {
    const S = T.at(x!, z!, yaw!);
    if (c.onRoad(x!, z!, 16)) continue;
    S.put('bleachers', 0, 0);
    S.put('crowd', 0, 5);
    S.put('marquee', 16, 0);
  }
  const G = T.at(760, 20);
  G.yard('asphalt', 0, 0, 110, 44);
  for (let k = 0; k < 9; k++) {
    G.put(k % 2 ? 'marquee' : 'trailer', -46 + k * 11.5, -10, 0.02, { v: k * 3 });
    if (k % 3 === 0) G.put('rig', -46 + k * 11.5, 6, 0, { v: k });
  }
  G.parking(0, 14, 30, { full: 0.6 });
  T.put('screen', 720, -30, 0.3);
  T.put('heli', 860, 10, 0.5);
  T.put('archway', 777, 118, 0, { label: 'AUTODROMO' });
  carPark(T.at(700, 136), 84, 34, { full: 0.6, tree: 'pine' });
  drive(T.at(742, 136, Math.PI / 2), 0, 0, 8);
}
