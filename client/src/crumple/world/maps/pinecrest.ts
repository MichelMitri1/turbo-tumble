/**
 * Pinecrest Valley: a mountain valley ringed by an interstate. A small town with its square,
 * school and suburbs; a river out of the lake; farms and a sawmill along the railway; a
 * switchback pass to a lodge among the peaks.
 */
import { Surf } from '../../sim/heightfield';
import { Noise, smoothstep } from '../noise';
import { Site } from '../kit';
import { catmull, type MapDef } from '../mapgen';
import { allotments, beside, campground, carPark, churchyard, court, crossings, diner, drive, farm, fenceAlong, gasStation, grove, junction, junkyard, lineUp, marina, motel, on, park, plot, portals, powerLine, scatter, schoolGrounds, sawmill, SHOPS, shore, signAt, street, suburb, train, zebra } from '../places';
import { distTo, ellipse } from '../shapes';

const N = new Noise(42);
const LAKE = { x: -620, z: -330, r: 270 };
const RIVER: [number, number][] = [[-560, -150], [-545, -20], [-562, 90], [-608, 210], [-640, 330], [-604, 470], [-660, 600], [-800, 700]];
const POND = { x: -850, z: 720, r: 130 };

const LOOP = ellipse(30, -40, 900, 760, 18, 0.05, 2);
const MAIN: [number, number][] = [[-1020, 140], [-800, 110], [-500, 60], [-150, 10], [150, -10], [500, -60], [820, -110], [1020, -150]];
/** Slip roads between the interstate and the main road where they cross. */
function slips(west: boolean): [number, number][][] {
  const L = catmull(LOOP, true, 4);
  let k = 0,
    best = 1e9;
  L.forEach(([x, z], i) => {
    const d = distTo(x, z, MAIN);
    if (west === x < 0 && d < best) {
      best = d;
      k = i;
    }
  });
  const at = (ds: number, lat: number): [number, number] => {
    const n = L.length,
      i = (((k + Math.round(ds / 4)) % n) + n) % n;
    const [ax, az] = L[(i + n - 1) % n]!,
      [bx, bz] = L[(i + 1) % n]!;
    const l = Math.hypot(bx - ax, bz - az);
    return [L[i]![0] - ((bz - az) / l) * lat, L[i]![1] + ((bx - ax) / l) * lat];
  };
  const M = catmull(MAIN, false, 4);
  /** The point of the main road nearest to one beside the crossing. */
  const foot = (lat: number): [number, number] => {
    const [x, z] = at(0, lat);
    return M.reduce((a, b) => ((b[0] - x) ** 2 + (b[1] - z) ** 2 < (a[0] - x) ** 2 + (a[1] - z) ** 2 ? b : a));
  };
  // Towards the railway in the south-west the interstate climbs again after 150 m, so that pair is short.
  const ramp = (s: number, side: number): [number, number][] => {
    const q = west && s < 0 ? 0.52 : 1;
    return [at(s * 300 * q, side * 10.4), at(s * 240 * q, side * 12), at(s * 170 * q, side * 21), at(s * 95 * q, side * 42), at(s * 40 * q, side * 60), foot(side * 68)];
  };
  return [ramp(-1, 1), ramp(1, 1), ramp(1, -1), ramp(-1, -1)];
}
const SLIPS = [...slips(true), ...slips(false)];
const SOUTH: [number, number][] = [[150, 228], [158, 296], [172, 400], [250, 500], [110, 600], [-130, 588], [-262, 470], [-236, 330], [-150, 246]];
const MAINROAD = { pts: MAIN };

const P = {
  square: plot(0, 78, 92, 104),
  church: plot(0, 172, 44, 50, Math.PI),
  school: plot(0, -112, 98, 86),
  gas: beside(MAINROAD, 0.262, 1, 27, 46, 36),
  diner: beside(MAINROAD, 0.3, -1, 25, 40, 36),
  motel: beside(MAINROAD, 0.725, -1, 34, 60, 48),
  rest: beside(MAINROAD, 0.79, 1, 40, 84, 60),
  mill: plot(262, 400, 80, 58, -Math.PI / 2 + 0.35),
  farmA: plot(-30, 428, 60, 46, Math.PI),
  farmB: plot(20, 662, 60, 46, Math.PI),
  farmC: plot(-360, 520, 60, 46, 1.2),
  junk: beside(MAINROAD, 0.19, -1, 36, 64, 50),
  camp: plot(-505, -470, 62, 66, -Math.PI / 2),
  lodge: plot(505, -1338, 70, 46, -0.4, { y: undefined }),
  view: plot(232, -1100, 34, 26, 0.6),
  lookout: plot(-316, -990, 44, 38, 0.6),
};

export const pinecrest: MapDef = {
  id: 'pinecrest',
  name: 'Pinecrest Valley',
  blurb: 'A mountain town in autumn: main street, suburbs, farms and a sawmill by the railway, a lake with a causeway, and a switchback pass to the lodge. Ringed by a 5 km interstate full of traffic.',
  size: 2800,
  cell: 2,
  seed: 42,
  sky: 'day',
  haze: [24, 5200],
  biome: 'alpine',
  water: 24,
  height(x, z) {
    const r = Math.hypot(x, z / 0.9);
    let h = 30 + 6 * N.fbm(x / 420, z / 420, 3);
    h += 16 * N.fbm(x / 300 + 7, z / 300, 4) * smoothstep(250, 900, r);
    h += smoothstep(1060, 1380, r) * (110 + 170 * N.ridged(x / 700, z / 700, 5));
    h += smoothstep(1380, 2600, r) * 170 * N.ridged(x / 900 + 3, z / 900, 4);
    h -= 20 * (1 - smoothstep(0, LAKE.r, Math.hypot(x - LAKE.x, z - LAKE.z))) ** 1.3;
    // The river and the pond it ends in lie in the valley floor.
    const w = Math.min(distTo(x, z, RIVER) + 3.5 * N.fbm(x / 40, z / 40, 2), Math.hypot(x - POND.x, z - POND.z) - POND.r + 30);
    if (w < 60) h = 21 + (Math.max(h, 25.5) - 21) * smoothstep(6, 60, w) ** 0.8;
    return h;
  },
  ground(x, z, h, slope) {
    if (h < 25.3) return distTo(x, z, RIVER) < 40 ? Surf.Gravel : Surf.Sand;
    if (slope > 0.8) return Surf.Rock;
    if (h > 235) return slope > 0.45 ? Surf.Rock : Surf.Snow;
    if (h > 140 && slope > 0.5) return Surf.Rock;
    return slope > 0.55 ? Surf.Dirt : Surf.Grass;
  },
  flats: Object.values(P),
  roads: [
    // 0: Interstate loop.
    { pts: LOOP, closed: true, kind: 'highway', lanes: 2, median: 3.2, speed: 105, over: [1, 2, 3, 9], smooth: 220, maxGrade: 0.05 },
    // 1: Main road across the valley through town.
    { pts: MAIN, kind: 'road', lanes: 1, laneW: 3.6, speed: 60, smooth: 50 },
    // 2: Switchback pass.
    { pts: [[150, -15], [210, -300], [180, -560], [260, -830], [330, -1060], [512, -1092], [546, -1112], [512, -1131], [240, -1144], [206, -1162], [240, -1180], [512, -1197], [546, -1216], [512, -1235], [280, -1253], [246, -1271], [280, -1289], [460, -1320]], kind: 'road', lanes: 1, laneW: 3.4, speed: 45, smooth: 30, maxGrade: 0.11 },
    // 3: Lake road with the causeway bridge.
    { pts: [[-150, 10], [-340, -90], [-560, -150], [-640, -330], [-600, -520], [-680, -700], [-760, -820]], kind: 'road', lanes: 1, laneW: 3.5, speed: 55, minY: 27.5, smooth: 50 },
    // 4–6: Town grid.
    { pts: [[-150, -230], [-150, 10], [-150, 250]], kind: 'road', lanes: 1, laneW: 3.4, speed: 40, smooth: 30 },
    { pts: [[150, -260], [150, -10], [150, 230]], kind: 'road', lanes: 1, laneW: 3.4, speed: 40, smooth: 30 },
    { pts: [[-150, 245], [0, 238], [150, 228]], kind: 'road', lanes: 1, laneW: 3.4, speed: 40, smooth: 30 },
    // 7: Forest dirt track.
    { pts: [[500, 300], [620, 400], [740, 330], [780, 200], [700, 110], [580, 170], [520, 60], [505, -56]], kind: 'dirt', lanes: 1, laneW: 3.2, speed: 0, smooth: 14, maxGrade: 0.25 },
    // 8: South loop past the farms and the sawmill.
    { pts: SOUTH, kind: 'road', lanes: 1, laneW: 3.3, speed: 50, smooth: 40 },
    // 9: The railway.
    { pts: [[-1078, 462], [-820, 384], [-480, 330], [-160, 304], [0, 300], [158, 300], [420, 326], [740, 384], [1068, 352]], kind: 'rail', lanes: 1, laneW: 1.6, speed: 0, minY: 28.5 },
    // 10–11: Suburbs.
    { pts: [[150, 112], [262, 128], [382, 116], [446, 52], [462, -52]], kind: 'road', lanes: 1, laneW: 3.3, speed: 35, smooth: 40 },
    { pts: [[-150, 112], [-262, 142], [-368, 128], [-400, 44]], kind: 'road', lanes: 1, laneW: 3.3, speed: 35, smooth: 40 },
    // 12: Up to the fire lookout.
    { pts: [[-680, -700], [-560, -760], [-470, -860], [-540, -960], [-440, -1050], [-352, -1016]], kind: 'dirt', lanes: 1, laneW: 3, speed: 0, smooth: 24, maxGrade: 0.2 },
    ...SLIPS.map((pts) => ({ pts, kind: 'road' as const, lanes: 1, laneW: 5.4, speed: 0, smooth: 60, shoulder: 1.6, oneWay: true })),
  ],
  trees: {
    density: 0.92,
    kinds: ['spruce', 'pine', 'birch', 'autumn'],
    minH: 25.4,
    maxH: 236,
    maxSlope: 0.95,
    grid: 8.5,
    wood(x, z, h) {
      const n = N.fbm(x / 130, z / 130, 3);
      const r = Math.hypot(x, z / 0.9);
      const slopes = smoothstep(700, 1080, r);
      const town = 1 - smoothstep(190, 420, Math.hypot(x, (z - 40) * 1.2));
      const open = smoothstep(0.02, 0.3, n);
      return (Math.max(open * 0.85, slopes * 0.95) * (1 - town) + 0.02) * (h > 200 ? 1 - smoothstep(200, 236, h) * 0.8 : 1);
    },
    pick(x, z, h, r) {
      if (h > 70) return r < 0.72 ? 'spruce' : r < 0.9 ? 'pine' : r < 0.96 ? 'autumn' : 'dead';
      const wet = h < 28 || distTo(x, z, RIVER) < 60;
      if (wet) return r < 0.55 ? 'birch' : r < 0.8 ? 'autumn' : 'bush';
      return r < 0.4 ? 'spruce' : r < 0.62 ? 'pine' : r < 0.78 ? 'birch' : r < 0.94 ? 'autumn' : 'bush';
    },
  },
  build(c) {
    // ------------------------------------------------------------ town: square first, so the streets leave room for it
    park(on(c, P.square), 88, 100, { tree: ['autumn', 'autumn', 'oak'], centre: 'gazebo', market: 9 });
    // Behind the shops: car parks that open on the side streets, allotments, a ball court.
    for (const e of [-1, 1]) {
      const lot = new Site(c, e * 94, 72, (e * Math.PI) / 2);
      carPark(lot, 50, 52, { full: 0.55, tree: 'autumn' });
      drive(lot, 0, 26, 7.5);
    }
    allotments(new Site(c, -84, 160, 0), 4, 3);
    court(new Site(c, 66, 160, 0));
    court(new Site(c, 94, 160, 0));
    const lot = new Site(c, 96, -106, Math.PI / 2);
    carPark(lot, 50, 36, { full: 0.6, tree: 'autumn' });
    drive(lot, 0, 18, 7.5);
    allotments(new Site(c, -92, -112, 0), 3, 4);
    churchyard(on(c, P.church), 'church', { tree: 'oak', wall: 'boards', color: '#eceae2' });
    schoolGrounds(on(c, P.school), 'PINECREST SCHOOL');
    const shops = { set: 3, gap: 0.5, lamp: 'oldlamp' as const, every: 26, props: ['bin', 'bench', 'newsbox', 'meter', 'hydrant', 'planter', 'aframe', 'mailbox', 'phone'], cars: 0.3, trees: 'autumn' };
    let shop = 0;
    street(c, 1, 0.368, 0.638, { ...shops, pick: (q, k) => (k % 9 === 8 ? { style: 'arcade', w: 20, d: 14, h: 11, o: { sign: 'PINECREST HOTEL' } } : { style: 'shop', w: 8.5 + q.rnd() * 5.5, d: 11 + q.rnd() * 3, h: [4.8, 8.2, 8.2, 11.4][Math.floor(q.rnd() * 4)]!, o: { sign: SHOPS[shop++ % SHOPS.length] } }) });
    for (const r of [4, 5]) street(c, r, 0.53, 0.72, { ...shops, pick: (q, k) => (k % 3 === 2 ? { style: 'flats', w: 13, d: 11, h: 9 + q.rnd() * 3 } : { style: 'shop', w: 9 + q.rnd() * 4, d: 11, h: q.rnd() > 0.5 ? 4.8 : 8.2, o: { sign: SHOPS[shop++ % SHOPS.length] } }) });
    street(c, 6, 0.02, 0.98, { ...shops, cars: 0.12, pick: (q, k) => (k % 2 ? { style: 'flats', w: 14, d: 11, h: 8 + q.rnd() * 3 } : { style: 'shop', w: 11, d: 11, h: 4.8, o: { sign: SHOPS[shop++ % SHOPS.length] } }) });
    for (const r of [4, 5]) {
      junction(c, 1, r, { lights: true });
      suburb(c, r, 0.02, 0.4, { tree: ['autumn', 'birch', 'oak'] });
      suburb(c, r, 0.74, 0.98, { tree: ['autumn', 'birch', 'spruce'] });
    }
    suburb(c, 10, 0.05, 0.94, { tree: ['autumn', 'oak', 'birch'] });
    suburb(c, 11, 0.05, 0.9, { tree: ['autumn', 'oak', 'birch'] });
    for (const at of [0.46, 0.54]) zebra(c, 1, at);
    const leaves = ['autumn', 'autumn', 'birch', 'oak'];
    for (const e of [-1, 1]) {
      grove(new Site(c, e * 90, 125, 0), 84, 190, 46, leaves);
      grove(new Site(c, e * 92, -120, 0), 86, 180, 44, leaves);
      grove(new Site(c, e * 215, 60, 0), 110, 90, 26, leaves);
      grove(new Site(c, e * 215, -90, 0), 110, 110, 26, leaves);
    }
    const T = new Site(c, 0, 0);
    T.put('watertower', 205, 236, 0, { label: 'PINECREST' });
    T.put('welcome', -322, 48, 0.5 + Math.PI / 2 - 0.35, { label: 'WELCOME TO|PINECREST' });
    T.put('welcome', 322, -52, -Math.PI / 2 - 0.25, { label: 'WELCOME TO|PINECREST' });
    // ------------------------------------------------------------ along the main road
    gasStation(on(c, P.gas), 'NORTHBOUND');
    diner(on(c, P.diner), "DOTTIE'S");
    motel(on(c, P.motel), 'PINE LODGE MOTEL', { accent: '#7c2f24' });
    junkyard(on(c, P.junk));
    const R = on(c, P.rest);
    R.yard('asphalt', 0, 0, 82, 58);
    drive(R, -26, 29, 9);
    drive(R, 26, 29, 9);
    R.house('kiosk', 0, -19, 26, 10, 4.4, { sign: 'TRUCK STOP', o: { accent: '#7c2f24' } });
    for (let k = 0; k < 6; k++) {
      R.put('trailer', -32 + k * 5, 3, 0.02, { v: k * 5 });
      if (k % 2) R.put('rig', -32 + k * 5, -7.4, 0.02, { v: k });
    }
    R.parking(20, 4, 11, { full: 0.5 });
    R.put('totem', 34, 25, 0, { label: 'TRUCK STOP', v: 1 });
    // ------------------------------------------------------------ farms and the sawmill by the railway
    sawmill(on(c, P.mill));
    farm(on(c, P.farmA), { crops: 1 });
    farm(on(c, P.farmB), { crops: 3 });
    farm(on(c, P.farmC), { crops: 2, silo: 3 });
    crossings(c, 9);
    portals(c, 9);
    train(c, 9, 0.52, ['loco', 'loco', 'boxcar', 'flatcar', 'flatcar', 'hopper', 'hopper', 'hopper', 'tankcar', 'tankcar', 'boxcar'], -1);
    const St = new Site(c, 60, 281, Math.PI);
    St.yard('gravel', 0, 0, 70, 14);
    St.house('cabin', 0, 1, 20, 7, 4, { sign: 'PINECREST DEPOT', wall: 'boards', color: '#8a4a34' });
    St.put('boxcar', 26, 2, Math.PI / 2);
    for (let k = 0; k < 5; k++) St.put(St.pick(['palletload', 'crate', 'barrels', 'bench']), -14 - k * 2, 2);
    // ------------------------------------------------------------ lake
    campground(on(c, P.camp), 'LAKE PINECREST', { tree: 'spruce' });
    const m = shore(c, -470, -260, -1, -0.2);
    marina(new Site(c, m.x, m.z, m.yaw), { piers: 3, len: 40, water: 24 });
    const B = new Site(c, m.x, m.z, m.yaw + Math.PI).at(0, 24);
    if (!c.onRoad(B.x, B.z, 12)) {
      B.yard('gravel', 0, 0, 50, 24);
      B.house('cabin', -10, -1, 14, 9, 4, { sign: 'BOAT HIRE', wall: 'boards', color: '#3f6272' });
      B.parking(12, 0, 7, { full: 0.6 });
      for (let k = 0; k < 4; k++) B.put('canoerack', -22 + k * 3, 8);
    }
    for (const [x, z] of [[-700, -260], [-560, -390], [-720, -420]] as [number, number][]) T.put('boat', x, z, x, { y: 23.6 });
    // ------------------------------------------------------------ the pass
    const L = on(c, P.lodge);
    carPark(L.at(-14, 6), 38, 32, { full: 0.6, surface: 'gravel' });
    L.house('lodge', 18, 0, 26, 15, 8, { sign: 'SUMMIT LODGE' }, -Math.PI / 2);
    for (let k = 0; k < 5; k++) L.put(L.pick(['picnic', 'bench', 'campfire']), 2 + k * 1.2, 16, k);
    L.put('flagpole', 6, 14, 0, { v: 2 });
    const V = on(c, P.view);
    V.yard('gravel', 0, 0, 30, 20);
    V.parking(0, 2, 6, { full: 0.5 });
    V.fence('parapet', [[-15, -10], [15, -10]], 4);
    for (const x of [-10, 0, 10]) V.put('bench', x, -8, 0);
    V.put('plate', 0, -6, 0, { v: 0, label: 'VALLEY VIEW|ELEV. 240 M' });
    fenceAlong(c, 2, 0.42, 0.98, -1, 1.2, 'parapet', 4);
    fenceAlong(c, 2, 0.42, 0.98, 1, 1.2, 'guardstone', 5);
    // Fire lookout.
    const F = new Site(c, -312, -984, 0.6);
    F.house('control', 0, -8, 8, 8, 13, { wall: 'boards', color: '#6b4a34' });
    F.put('radiomast', 14, -12);
    F.put('picnic', 5, 2);
    F.car(-6, 2, 0.8);
    // ------------------------------------------------------------ signs, wires and scatter
    for (const [at, l] of [[0.05, 'Pinecrest|Lake road~2 km'], [0.3, 'Farm road|Truck stop'], [0.55, 'Pinecrest|Summit pass~4 km'], [0.8, 'Truck stop|Pinecrest~3 km']] as [number, string][]) {
      signAt(c, 0, at, 1, 'gantrysign', l, 3.4);
      signAt(c, 0, at + 0.02, -1, 'gantrysign', l, 3.4);
    }
    for (const at of [0.14, 0.44, 0.7, 0.93]) for (const d of [1, -1] as const) signAt(c, 0, at + d * 0.01, d, 'sign', at > 0.6 ? 'shield:9' : 'limit:65', 3.6);
    signAt(c, 1, 0.33, 1, 'sign', 'limit:35');
    signAt(c, 1, 0.67, -1, 'sign', 'limit:35');
    signAt(c, 1, 0.2, 1, 'guide', 'Pinecrest~1 km|Interstate 9');
    signAt(c, 1, 0.8, -1, 'guide', 'Pinecrest~1 km|Summit pass');
    signAt(c, 2, 0.1, 1, 'guide', 'Summit lodge~5 km');
    signAt(c, 2, 0.4, 1, 'sign', 'warn:bend');
    signAt(c, 2, 0.46, 1, 'sign', 'warn:rocks');
    signAt(c, 2, 0.2, 1, 'sign', 'warn:deer');
    signAt(c, 3, 0.1, 1, 'guide', '#Lake Pinecrest|Campground');
    signAt(c, 3, 0.6, 1, 'sign', 'warn:deer');
    signAt(c, 12, 0.03, 1, 'plate', 'FIRE LOOKOUT|ROUGH ROAD');
    signAt(c, 7, 0.97, -1, 'plate', 'FOREST ROAD 7|4×4 ONLY');
    for (const at of [0.24, 0.76]) signAt(c, 1, at, at < 0.5 ? 1 : -1, 'billboard', '', 9);
    for (const at of [0.12, 0.37, 0.62, 0.87]) signAt(c, 0, at, 1, 'billboard', '', 16);
    lineUp(c, 0, 0, 1, 90, 2.2, 'lamp2', { sides: [1], face: 'road' });
    powerLine(c, [[-1000, 172], [-800, 140], [-500, 92], [-420, 80]], 44, 'powerpole');
    powerLine(c, [[330, -16], [500, -36], [820, -84], [1000, -124]], 44, 'powerpole');
    powerLine(c, [[190, 404], [282, 520], [120, 622], [-140, 612], [-290, 480]], 44, 'powerpole');
    powerLine(c, [[-1380, -260], [-900, -560], [-400, -700], [200, -720], [900, -480], [1380, -300]], 190, 'pylon');
    fenceAlong(c, 8, 0.1, 0.92, 1, 3, 'railfence', 2.5);
    fenceAlong(c, 1, 0.06, 0.3, -1, 3.4, 'wirefence', 4);
    fenceAlong(c, 1, 0.74, 0.96, 1, 3.4, 'wirefence', 4);
    scatter(c, 'boulder', 170, (x, z, h) => (h > 60 && h < 150) || distTo(x, z, RIVER) < 34, { s: [0.5, 1.4], tint: 'pale' });
    scatter(c, 'crag', 60, (_x, _z, h) => h > 95 && h < 150, { s: [0.8, 1.9], margin: 12 });
    scatter(c, 'rock', 90, (_x, _z, h) => h > 80 && h < 150, { s: [0.6, 1.3], margin: 9 });
    scatter(c, 'log', 40, (x, z) => Math.hypot(x, z) > 500);
    scatter(c, 'haybig', 26, (x, z, h) => h < 40 && z > 400 && Math.abs(x) < 500);
  },
  spawns: [
    { name: 'Town centre', x: 0, z: 0, yaw: 0, road: 1, at: 0.44 },
    { name: 'Interstate', x: 0, z: 0, yaw: 0, road: 0, at: 0.08 },
    { name: 'Lake causeway', x: 0, z: 0, yaw: 0, road: 3, at: 0.3 },
    { name: 'Switchback pass', x: 0, z: 0, yaw: 0, road: 2, at: 0.2 },
    { name: 'Farm road', x: 0, z: 0, yaw: 0, road: 8, at: 0.3 },
    { name: 'Summit lodge', x: 0, z: 0, yaw: 0, road: 2, at: 0.9 },
    { name: 'Forest track', x: 0, z: 0, yaw: 0, road: 7, at: 0.03 },
  ],
};
