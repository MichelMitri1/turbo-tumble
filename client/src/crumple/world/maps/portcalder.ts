/**
 * Port Calder: a harbour city at dusk. A downtown grid inside an elevated ring expressway, a
 * container port, a waterfront with a big wheel and a marina, a street circuit along the quay, a
 * suspension bridge to the headland and a road up to the lookout over all of it.
 */
import { Surf } from '../../sim/heightfield';
import { Noise, smoothstep } from '../noise';
import { Site, type Style } from '../kit';
import type { BuildCtx, MapDef, RoadDef } from '../mapgen';
import { beside, carPark, churchyard, CITY, cityBlock, construction, court, crossings, drive, fenceAlong, gasStation, grove, junction, junkyard, lineUp, marina, on, park, parkingDeck, plot, portals, quay, scatter, schoolGrounds, shore, signAt, square, stacks, street, substation, suburb, suspension, train, warehouse, zebra } from '../places';
import { boxMask, ellipse, roundRect } from '../shapes';

const N = new Noise(77);
/** Street level, the quay line and the height of the expressway. */
const Y = 4.6,
  QUAY = 300,
  UP = 13;
const XS = [-450, -300, -150, 0, 150, 300, 450];
const ZS = [-540, -430, -320, -210, -100, 10];
const coast = (x: number) => 892 + 26 * N.fbm(x / 170, 3, 3) + 60 * smoothstep(760, 1200, Math.abs(x - 60));

const R: Record<string, number> = {};
const roads: RoadDef[] = [];
const road = (name: string, d: RoadDef) => {
  R[name] = roads.length;
  roads.push(d);
};
const city = { kind: 'road' as const, shoulder: 0.5, smooth: 30 };
road('ring', { pts: roundRect(0, -270, 560, 380, 120), closed: true, kind: 'highway', lanes: 2, laneW: 3.6, median: 2.4, shoulder: 1.6, speed: 95, flatY: UP, viaduct: true });
road('grand', { ...city, pts: [[-1390, -320], [-1000, -320], [-560, -320], [0, -320], [560, -320], [1000, -320], [1390, -320]], lanes: 2, laneW: 3.3, speed: 55 });
road('harbour', { ...city, pts: [[-660, 10], [-300, 10], [0, 10], [300, 10], [640, 10], [1000, 10], [1390, 10]], lanes: 2, laneW: 3.3, speed: 50 });
road('union', { ...city, pts: [[0, 150], [0, 10], [0, -320], [0, -540], [0, -700], [30, -790], [150, -850], [290, -900], [350, -980], [270, -1030], [120, -1010], [-40, -1030], [-120, -1100], [-60, -1170], [70, -1190], [190, -1210]], lanes: 1, laneW: 3.6, speed: 45, smooth: 50, maxGrade: 0.1 });
for (const z of ZS) if (z !== -320 && z !== 10) road(`a${z}`, { ...city, pts: z > -300 ? [[-660, z], [-450, z], [0, z], [450, z], [660, z]] : [[-450, z], [0, z], [450, z]], lanes: 1, laneW: 3.5, speed: 40 });
for (const x of XS) if (x) road(`s${x}`, { ...city, pts: [[x, -540], [x, -200], [x, Math.abs(x) === 300 ? 150 : 10]], lanes: 1, laneW: 3.5, speed: 40 });
road('bridge', { kind: 'road', pts: [[450, 10], [450, 130], [450, 300], [450, 600], [450, 880], [448, 960], [430, 1010]], lanes: 2, laneW: 3.4, speed: 70, viaduct: true, hung: [0.3, 0.86], shoulder: 1.4, smooth: 60, prof: [[0, Y], [0.105, Y], [0.31, 19], [0.6, 20.4], [0.87, 19], [1, 14]] });
road('quayside', { ...city, pts: [[-300, 150], [0, 150], [300, 150]], lanes: 1, laneW: 3.5, speed: 30 });
road('west', { ...city, pts: [[-660, -320], [-660, -150], [-660, 10], [-658, 90]], lanes: 1, laneW: 3.5, speed: 40 });
road('east', { ...city, pts: [[660, -320], [660, -150], [660, 10]], lanes: 1, laneW: 3.5, speed: 40 });
road('gp', {
  pts: [[-760, 262], [-900, 266], [-1060, 266], [-1180, 254], [-1236, 200], [-1212, 140], [-1130, 118], [-1066, 82], [-1076, 16], [-1150, -34], [-1218, -96], [-1194, -182], [-1090, -216], [-980, -192], [-900, -128], [-820, -168], [-736, -134], [-712, -52], [-764, 18], [-862, 48], [-884, 108], [-806, 148], [-722, 164], [-696, 214], [-716, 252]],
  closed: true, kind: 'road', circuit: 'harbour', title: 'PORT CALDER GRAND PRIX', start: 0.07, lanes: 1, laneW: 11.5, shoulder: 2.2, speed: 0, flatY: Y, oneWay: true,
});
road('paddock', { ...city, pts: [[-660, -80], [-690, -76], [-707, -70]], lanes: 1, laneW: 3.5, speed: 0 });
road('head', { kind: 'road', pts: ellipse(60, 1140, 700, 138, 20, 0.06, 4), closed: true, lanes: 1, laneW: 3.4, speed: 55, smooth: 90, maxGrade: 0.08, minY: 5 });
road('dock', { ...city, pts: [[640, 10], [640, 90], [644, 180], [690, 226], [780, 232], [1000, 232], [1230, 232]], lanes: 1, laneW: 4, speed: 30 });
road('heights', { kind: 'road', pts: [[-760, -320], [-776, -430], [-868, -536], [-1010, -556], [-1130, -480], [-1140, -320]], lanes: 1, laneW: 3.4, speed: 35, smooth: 50 });
road('rail', { kind: 'rail', pts: [[1394, -760], [1230, -640], [1080, -480], [1030, -320], [1020, -150], [1020, 10], [1020, 120], [1020, 196]], lanes: 1, laneW: 1.6, speed: 0 });
const slip = (pts: [number, number][]): RoadDef => ({ pts, kind: 'road', lanes: 1, laneW: 5.2, oneWay: true, speed: 0, shoulder: 1, slope: [UP, Y], viaduct: true });
for (const e of [-1, 1]) {
  road(`down${e}`, slip([[e * 310, 120.6], [e * 250, 121], [e * 180, 125], [e * 120, 136], [e * 60, 149]]));
  road(`up${e}`, slip([[e * 350, -639.8], [e * 270, -638.6], [e * 170, -628], [e * 96, -600], [e * 74, -546]]));
}

const HARBOUR = { pts: roads[R.harbour!]!.pts },
  GRAND = { pts: roads[R.grand!]!.pts };
const mid = (i: number, j: number, w: number, d: number, yaw = 0) => plot((XS[i]! + XS[i + 1]!) / 2, (ZS[j]! + ZS[j + 1]!) / 2, w, d, yaw, { y: Y });
const P = {
  square: mid(3, 2, 116, 78),
  park: mid(1, 1, 118, 82),
  deckA: mid(4, 3, 44, 36),
  deckB: mid(0, 3, 44, 36, Math.PI),
  site: mid(5, 0, 70, 56, Math.PI),
  school: beside(GRAND, 0.17, 1, 62, 98, 86, { y: Y }),
  church: plot(-838, -462, 44, 50, 0.3),
  gas: beside(GRAND, 0.235, -1, 26, 46, 36, { y: Y }),
  yardA: beside(HARBOUR, 0.72, 1, 48, 70, 62, { y: Y }),
  yardB: beside(HARBOUR, 0.76, -1, 48, 70, 62, { y: Y }),
  yardC: beside(HARBOUR, 0.92, -1, 48, 78, 62, { y: Y }),
  yardD: beside(GRAND, 0.76, 1, 48, 70, 62, { y: Y }),
  scrap: beside(GRAND, 0.93, 1, 42, 64, 50, { y: Y }),
  power: beside(GRAND, 0.82, 1, 32, 36, 28, { y: Y }),
  top: plot(196, -1246, 60, 44, 0, { blend: 30 }),
  view: plot(20, 978, 60, 34, Math.PI, { blend: 30 }),
};

export const portcalder: MapDef = {
  id: 'portcalder',
  name: 'Port Calder',
  blurb: 'A harbour city at dusk: skyscrapers inside an elevated ring expressway, a container port, a marina with a big wheel, a Grand Prix circuit on the quay, a 580 m suspension bridge and a lookout above it all.',
  size: 2800,
  cell: 2,
  seed: 77,
  sky: 'dusk',
  haze: [2, 5600],
  biome: 'city',
  water: 0,
  height(x, z) {
    if (z > QUAY && z < 860) {
      return -12 + 1.5 * N.fbm(x / 90, z / 90, 2);
    }
    if (z >= 860) {
      const d = z - coast(x);
      if (d < 0) return -12 + 8 * smoothstep(-40, 0, d) + 1.5 * N.fbm(x / 90, z / 90, 2);
      const hill = smoothstep(20, 240, d) * (34 + 46 * N.ridged(x / 420, z / 420, 4)) * (0.55 + 0.45 * smoothstep(-500, 200, x));
      return -4 + 10.5 * smoothstep(0, 34, d) + hill;
    }
    // Yacht basin cut into the quay.
    if (x > 62 && x < 300 && z > 196) return -7;
    const north = smoothstep(715, 1330, -z);
    const side = smoothstep(560, 1000, -z) * smoothstep(620, 1300, Math.abs(x));
    let h = Y + north * (150 + 90 * N.ridged(x / 520 + 4, z / 520, 5)) + side * 36 * (1 + N.fbm(x / 240, z / 240, 3));
    h += smoothstep(1330, 2300, -z) * 160 * N.ridged(x / 800, z / 800, 4);
    h += 9 * smoothstep(380, 520, -z) * boxMask(x, z, -1300, -700, -760, -460, 60) * (1 + 0.5 * N.fbm(x / 120, z / 120, 3));
    return h;
  },
  ground(x, z, h, slope) {
    if (z > 190 && z < 310 && Math.abs(x) < 1400 && slope > 0.4) return Surf.Concrete;
    if (h < 1.4) return z > 860 && h > -2 && slope < 0.5 ? Surf.Sand : Surf.Rock;
    if (slope > 0.72) return Surf.Rock;
    if (z > 134 && z < 310 && x > 560) return Surf.Concrete;
    return slope > 0.55 ? Surf.Dirt : Surf.Grass;
  },
  flats: Object.values(P),
  roads,
  trees: {
    density: 0.9,
    kinds: ['oak', 'pine', 'birch', 'bush'],
    minH: 2.4,
    maxSlope: 0.9,
    grid: 9,
    wood(x, z) {
      if (z > 860) return 0.12 + 0.8 * smoothstep(0.0, 0.3, N.fbm(x / 130, z / 130, 3));
      if (z > -640 && z < 20 && Math.abs(x) < 462) return 0;
      if (z > -650 && z < 5 && Math.abs(x) < 700) return 0.34;
      if (z > 80 && Math.abs(x) < 700) return 0;
      if (z > -380) return x < -640 ? 0.03 : 0.05;
      return smoothstep(640, 860, -z) * (0.25 + 0.7 * smoothstep(-0.1, 0.25, N.fbm(x / 150, z / 150, 3))) + 0.04;
    },
    pick: (_x, z, h, r) => (z > 860 ? (r < 0.6 ? 'pine' : r < 0.85 ? 'oak' : 'bush') : h > 90 ? (r < 0.6 ? 'pine' : r < 0.9 ? 'oak' : 'bush') : r < 0.5 ? 'oak' : r < 0.75 ? 'birch' : r < 0.9 ? 'pine' : 'bush'),
  },
  build(c) {
    const T = new Site(c, 0, 0);
    downtown(c, T);
    waterfront(c, T);
    port(c, T);
    circuit(c, T);
    // ------------------------------------------------------------ the heights in the west, the hill in the north
    suburb(c, R.heights!, 0.08, 0.92, { tree: ['oak', 'birch', 'oak'] });
    schoolGrounds(on(c, P.school), 'HARBOUR HIGH');
    churchyard(on(c, P.church), 'church', { tree: 'oak', wall: 'brick', color: '#9a6a50' });
    gasStation(on(c, P.gas), 'CALDER FUEL');
    street(c, R.union!, 0.35, 0.6, { terrace: 2.5, set: 7, gap: 14, walks: false, lamp: 'lamp', every: 40, pick: (q, k) => (k % 5 === 4 ? null : { style: 'villa', w: 14 + q.rnd() * 5, d: 11, h: 6.4, back: q.rnd() * 5 }) });
    const L = on(c, P.top);
    carPark(L.at(-10, 6), 36, 30, { full: 0.55, tree: 'pine' });
    L.fence('parapet', [[-28, 21], [-28, 21.5]], 4);
    L.house('control', 20, -6, 11, 11, 12, { wall: 'plaster', color: '#dcdad2' });
    L.put('radiomast', 26, -20);
    L.put('radiomast', -24, -20);
    L.put('radar', 8, -18, 0.6);
    const V = on(c, P.view);
    carPark(V, 54, 30, { full: 0.5 });
    for (const e of [-1, 1]) V.yard('asphalt', e * 18, -19, 8, 10);
    V.fence('parapet', [[-28, 16.4], [28, 16.4]], 4);
    for (let k = 0; k < 5; k++) V.put('bench', -20 + k * 10, 15, 0);
    V.put('plate', 24, 14, Math.PI, { v: 0, label: 'GULL HEAD|CITY VIEW' });
    // ------------------------------------------------------------ Gull Head
    street(c, R.head!, 0.04, 0.2, { terrace: 2.5, set: 8, gap: 16, walks: false, lamp: 'lamp', every: 44, pick: (q) => ({ style: 'villa', w: 13 + q.rnd() * 5, d: 11, h: 6.2, back: q.rnd() * 6 }) });
    street(c, R.head!, 0.3, 0.46, { terrace: 2.5, set: 8, gap: 12, walks: false, lamp: 'lamp', every: 44, pick: (q, k) => (k % 4 === 3 ? null : { style: 'house', w: 11 + q.rnd() * 3, d: 9, h: 5.6, back: q.rnd() * 4 }) });
    const tip = shore(c, -640, 1080, -1, -0.5, 6);
    T.put('lighthouse', tip.x, tip.z, 0.4);
    const m = shore(c, 640, 1060, 0.4, -1, 0.8);
    marina(new Site(c, m.x, m.z, m.yaw), { piers: 2, len: 40, water: 0 });
    const S = new Site(c, 0, 0);
    for (const at of [0.62, 0.78, 0.9]) signAt(c, R.head!, at, 1, 'sign', at > 0.8 ? 'warn:bend' : 'limit:35');
    signAt(c, R.head!, 0.24, 1, 'guide', 'City centre~2 km|Lighthouse');
    S.put('welcome', 470, 1030, Math.PI - 0.3, { label: 'GULL HEAD|LIGHTHOUSE' });
    fenceAlong(c, R.union!, 0.52, 0.97, 1, 1.3, 'parapet', 4);
    signAt(c, R.union!, 0.42, 1, 'guide', '#Calder Lookout|Radio station');
    signAt(c, R.union!, 0.5, 1, 'sign', 'warn:bend');
    scatter(c, 'boulder', 110, (_x, z, h) => h > 2 && h < 130 && (z > 880 || z < -760), { s: [0.5, 1.5] });
    scatter(c, 'crag', 26, (_x, z, h) => h > 40 && h < 150 && z < -800, { s: [0.7, 1.5], margin: 12 });
  },
  spawns: [
    { name: 'Downtown', x: 0, z: 0, yaw: 0, road: R.union, at: 0.17 },
    { name: 'Expressway', x: 0, z: 0, yaw: 0, road: 0, at: 0.62 },
    { name: 'Suspension bridge', x: 0, z: 0, yaw: 0, road: R.bridge, at: 0.28 },
    { name: 'Container port', x: 0, z: 0, yaw: 0, road: R.dock, at: 0.45 },
    { name: 'Grand Prix circuit', x: 0, z: 0, yaw: 0, road: R.gp, at: 0.04 },
    { name: 'Calder lookout', x: 0, z: 0, yaw: 0, road: R.union, at: 0.94 },
    { name: 'Gull Head', x: 0, z: 0, yaw: 0, road: R.head, at: 0.6 },
  ],
};

/** Streets lined with buildings that grow towards the middle; plazas, decks and yards in between. */
function downtown(c: BuildCtx, T: Site): void {
  square(on(c, P.square), 112, 74, { paving: 'flags', tree: 'oak', centre: 'fountain', market: 4 });
  const G = on(c, P.park);
  G.yard('lawn', 0, 0, 118, 80);
  G.yard('gravel', 0, 0, 112, 3.4, 0, 0.012);
  G.yard('gravel', 0, 0, 3.4, 74, 0, 0.014);
  G.put('statue', 0, 0);
  for (let k = 0; k < 34; k++) {
    const x = G.between(-55, 55),
      z = G.between(-36, 36);
    if (Math.abs(x) > 5 && Math.abs(z) > 5) G.tree(G.pick(['oak', 'birch', 'oak']), x, z, 0.95);
  }
  for (let k = 0; k < 12; k++) G.put(k % 3 ? 'bench' : 'oldlamp', -50 + k * 9.2, k % 2 ? 3 : -3, k % 2 ? Math.PI : 0);
  G.put('gazebo', 30, 20);
  G.put('slide', -36, 18);
  G.put('swing', -28, 22);
  parkingDeck(on(c, P.deckA), 4);
  parkingDeck(on(c, P.deckB), 3);
  construction(on(c, P.site), { w: 66, d: 52, floors: 7 });

  let shop = 0;
  const furniture = ['bin', 'bench', 'newsbox', 'meter', 'hydrant', 'planter', 'aframe', 'mailbox', 'phone'];
  /** One side of one block. */
  const front = (road: number, a: number, b: number, x: number, z: number, main: boolean) => {
    const d = Math.hypot(x, (z + 265) * 1.25);
    const tall = 1 - smoothstep(120, 430, d);
    street(c, road, a, b, {
      set: 3.1, gap: 0.6, lamp: 'lamp', every: 32, props: furniture, cars: 0.34, trees: d > 260 || main ? 'oak' : undefined,
      pick(q) {
        const r = q.rnd();
        const sign = CITY[shop++ % CITY.length];
        let style: Style = 'shop',
          w = 10 + q.rnd() * 5,
          dd = 15,
          h = [8, 11, 14.5][Math.floor(q.rnd() * 3)]!;
        if (r < tall * 1.05) {
          style = 'tower';
          w = 21 + q.rnd() * 8;
          dd = 21;
          h = 34 + tall * 62 * (0.5 + q.rnd()) + (q.rnd() > 0.82 ? 42 * tall : 0);
        } else if (r < 0.5 + tall * 0.4) {
          style = q.rnd() > 0.45 ? 'office' : 'flats';
          w = style === 'office' ? 20 + q.rnd() * 9 : 14 + q.rnd() * 5;
          dd = 16;
          h = 14 + q.rnd() * 12 + tall * 14;
        }
        return { style, w, d: dd, h, o: { sign: style === 'office' || style === 'flats' ? undefined : sign, o: { strip: q.rnd() > 0.5 } } };
      },
    });
  };
  const at = (name: string, x: number, z: number) => {
    const r = c.map.roads[R[name]!]!;
    let k = 0,
      e = 1e18;
    for (let i = 0; i < r.n; i++) {
      const q = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
      if (q < e) {
        e = q;
        k = i;
      }
    }
    return k / (r.n - 1);
  };
  const g = 0.0;
  // Avenues first: they get the big fronts.
  for (const z of ZS) {
    const name = z === -320 ? 'grand' : z === 10 ? 'harbour' : `a${z}`;
    for (let k = 0; k + 1 < XS.length; k++) front(R[name]!, at(name, XS[k]! + 9, z) + g, at(name, XS[k + 1]! - 9, z), (XS[k]! + XS[k + 1]!) / 2, z, true);
  }
  for (const x of XS) {
    const name = x === 0 ? 'union' : `s${x}`;
    for (let k = 0; k + 1 < ZS.length; k++) {
      const p = at(name, x, ZS[k]! + 10),
        q = at(name, x, ZS[k + 1]! - 10);
      front(R[name]!, Math.min(p, q), Math.max(p, q), x, (ZS[k]! + ZS[k + 1]!) / 2, false);
    }
  }
  // Back yards: car parks and bins behind the fronts.
  for (let i = 0; i + 1 < XS.length; i++)
    for (let j = 0; j + 1 < ZS.length; j++) {
      const x = (XS[i]! + XS[i + 1]!) / 2,
        z = (ZS[j]! + ZS[j + 1]!) / 2;
      if (Object.values(P).some((p) => Math.abs(p.x - x) < 5 && Math.abs(p.z - z) < 5 && p.w > 60)) continue;
      const B = new Site(c, x, z);
      B.yard('asphalt', 0, 0, 133, 90);
      if (Object.values(P).some((p) => Math.abs(p.x - x) < 5 && Math.abs(p.z - z) < 5)) continue;
      B.parking(0, 0, 26, { full: 0.55 });
      for (let k = 0; k < 5; k++) B.put(B.pick(['dumpster', 'wheelie', 'palletload', 'crate']), B.between(-40, 40), B.rnd() > 0.5 ? 6 : -6, B.rnd() > 0.5 ? 0 : Math.PI);
      B.put('lamp2', 0, 4.4, 0);
    }
  for (const a of ['grand', 'harbour', 'a-540', 'a-430', 'a-210', 'a-100']) for (const x of XS) junction(c, R[a]!, R[x === 0 ? 'union' : `s${x}`]!, { lights: a === 'grand' || a === 'harbour' || Math.abs(x) < 200 });
  // Both sides of the avenues outside the ring, and the strip between Harbour Street and the expressway.
  const low = { set: 3.1, gap: 3, lamp: 'lamp' as const, every: 36, props: furniture, cars: 0.25, trees: 'oak' };
  for (const [name, a, b] of [['grand', 0.205, 0.33], ['grand', 0.668, 0.74], ['harbour', 0.0, 0.1], ['west', 0.05, 0.62]] as [string, number, number][])
    street(c, R[name]!, a, b, { ...low, pick: (q, k) => (k % 3 === 0 ? { style: 'office', w: 24, d: 15, h: 11 + q.rnd() * 10 } : { style: q.rnd() > 0.5 ? 'flats' : 'shop', w: 13 + q.rnd() * 5, d: 13, h: 8 + q.rnd() * 7, o: { sign: CITY[shop++ % CITY.length] } }) });
  for (const a of ['a-210', 'a-100']) for (const [p, q] of [[0.02, 0.145], [0.855, 0.98]] as const) street(c, R[a]!, p, q, { ...low, pick: (g2, k) => (k % 2 ? { style: 'flats', w: 14 + g2.rnd() * 5, d: 13, h: 9 + g2.rnd() * 8 } : { style: 'shop', w: 11 + g2.rnd() * 4, d: 12, h: 8, o: { sign: CITY[shop++ % CITY.length] } }) });
  street(c, R.east!, 0.05, 0.95, { ...low, pick: (g2, k) => (k % 3 === 0 ? { style: 'garage', w: 20, d: 14, h: 6, o: { sign: ['TYRE BAY', 'BAY SPEED', 'CALDER MOTORS'][k % 3]! } } : { style: g2.rnd() > 0.5 ? 'office' : 'hall', w: 22 + g2.rnd() * 6, d: 16, h: 8 + g2.rnd() * 6 }) });
  for (const a of ['a-210', 'a-100']) for (const b of ['west', 'east']) junction(c, R[a]!, R[b]!);
  // Between Harbour Street and the expressway: gardens, courts, two more blocks and the bus depot.
  for (const [name, x] of [['union', 0], ['s-300', -300], ['s300', 300]] as [string, number][])
    // Not up to the quay: cars cut that corner.
    street(c, R[name]!, Math.min(at(name, x, 26), at(name, x, 122)), Math.max(at(name, x, 26), at(name, x, 122)), { set: 3, gap: 0, lamp: 'lamp', every: 32, props: furniture, trees: 'oak', pick: () => null });
  park(T.at(-84, 71), 146, 48, { tree: ['oak', 'birch', 'oak'], centre: 'fountain', paving: 'flags' });
  carPark(T.at(-226, 71), 112, 46, { full: 0.6, tree: 'birch' });
  T.yard('lawn', 60, 71, 96, 48);
  for (const x of [28, 58, 88]) court(T.at(x, 71), 18, 32);
  T.fence('hedge', [[13, 47.5], [106, 47.5], [106, 94.5], [13, 94.5]], 4);
  cityBlock(T.at(202, 71), 172, 46, { h: [9, 22], mix: ['flats', 'office', 'shop'], tree: 'oak' });
  cityBlock(T.at(-374, 71), 124, 46, { h: [9, 18], mix: ['shop', 'flats', 'office'], tree: 'oak' });
  const D = T.at(370, 71);
  D.yard('concrete', 0, 0, 116, 46);
  D.house('garage', -34, -14, 40, 14, 7, { sign: 'CALDER TRANSIT' });
  for (let k = 0; k < 9; k++) if (k !== 4) D.put('bus', -4 + k * 6.4, 8, 0, { v: k });
  for (const e of [-1, 1]) D.put('lamp2', e * 50, 20, 0);
  for (const x of [-1, 1]) grove(T.at(x * 160, 133), 250, 14, 16, ['birch', 'oak', 'bush'], [0.5, 0.8]);
  for (const x of [-1, 1]) grove(T.at(x * 545, 66), 160, 80, 26, ['oak', 'birch', 'pine', 'bush']);
  // Under the expressway: parking and clutter between the pillars.
  for (const [x, z, yaw] of [[-380, 110, 0], [-60, 110, 0], [60, 110, 0], [380, 110, 0], [-560, -120, Math.PI / 2], [-560, -210, Math.PI / 2], [560, -120, Math.PI / 2], [560, -430, Math.PI / 2], [-560, -430, Math.PI / 2], [560, -210, Math.PI / 2]] as number[][]) {
    const U = T.at(x!, z!, yaw!);
    U.yard('asphalt', 0, 0, 62, 17);
    for (let k = 0; k < 4; k++) U.put(U.pick(['drum', 'jersey', 'dumpster', 'palletload', 'barrels', 'cone']), U.between(-28, 28), U.between(-7, 7), U.rnd() * 3);
  }
  for (const at2 of [0.04, 0.2, 0.36, 0.55, 0.72, 0.88]) signAt(c, R.grand!, at2, at2 < 0.5 ? 1 : -1, 'guide', at2 < 0.5 ? 'City centre~1 km|Container port' : 'City centre~1 km|Grand Prix circuit');
}

/** Promenade, big wheel, funfair and the yacht basin. */
function waterfront(c: BuildCtx, T: Site): void {
  street(c, R.quayside!, 0.02, 0.98, { set: 3, gap: 0, sides: [-1], lamp: 'oldlamp', every: 24, props: ['bin', 'bench', 'planter', 'newsbox'], cars: 0.3, pick: () => null });
  T.yard('flags', -127.5, 228, 375, 142);
  // Bands in the paving, and the avenue from the arch to the big wheel.
  for (let x = -294; x < 50; x += 28) if (Math.abs(x + 110) > 16) T.yard('setts', x, 221, 1.6, 128, 0, 0.01);
  T.yard('pavers', -127.5, 279, 375, 7, 0, 0.013);
  T.yard('pavers', -127.5, 196.5, 375, 7, 0, 0.013);
  T.yard('pavers', -110, 200, 15, 86, 0, 0.015);
  for (const turn of [0, Math.PI / 4]) T.yard('setts', -110, 250, 44, 44, turn, turn ? 0.0165 : 0.018);
  T.yard('setts', -152, 240, 20, 20, 0, 0.016);
  for (let z = 164; z < 228; z += 12) for (const e of [-1, 1]) {
    T.put('oldlamp', -110 + e * 8.6, z);
    if (Math.abs(z + 6 - 196.5) > 5) T.put(z % 24 === 20 ? 'planter' : 'bench', -110 + e * 8.6, z + 6, (e * Math.PI) / 2);
  }
  T.yard('boards', -127.5, 292, 375, 13, 0, 0.02);
  // Gardens between the walks.
  for (const [x, z, w, d] of [[-262, 232, 60, 22], [-20, 232, 66, 40], [22, 196, 46, 18], [-196, 262, 70, 26], [-232, 188, 90, 12]] as number[][]) {
    T.yard('lawn', x!, z!, w!, d!, 0, 0.02);
    for (let k = 0; k < (w! * d!) / 130; k++) T.tree(T.pick(['oak', 'birch', 'oak']), x! + T.between(-0.42, 0.42) * w!, z! + T.between(-0.36, 0.36) * d!, 0.8);
    for (const e of [-1, 1]) for (let q = -w! / 2 + 5; q < w! / 2; q += 11) T.put(q % 2 ? 'planter' : 'bench', x! + q, z! + e * (d! / 2 + 1.2), e > 0 ? 0 : Math.PI);
  }
  T.put('fountain', -20, 232);
  T.put('statue', -262, 232);
  T.put('bleachers', -196, 262, 0);
  T.put('swing', 14, 196);
  T.put('slide', 28, 198);
  for (let k = 0; k < 4; k++) T.put('marquee', -93 + k * 12, 214, 0, { v: k });
  for (const [x, l] of [[-150, 'DODGEMS|3 RIDES FOR 2'], [-50, 'ARCADE|OPEN TILL LATE'], [-140, 'CANDY FLOSS|TOFFEE APPLES']] as [number, string][]) T.put('neonsign', x, 262, 0, { label: l });
  T.house('kiosk', -52, 268, 13, 7, 4, { sign: 'ARCADE' });
  T.house('kiosk', -146, 269, 11, 6, 4, { sign: 'FISH & CHIPS' });
  T.house('kiosk', 14, 267, 11, 6, 4, { sign: 'GELATO' });
  T.house('terminal', -272, 263, 48, 20, 9, { sign: 'CALDER AQUARIUM' });
  // Amusement halls with their backs to the road.
  for (const [k, sign] of ['PENNY ARCADE', 'BOWLING', 'CRAZY GOLF'].entries()) T.house('arcade', -84 + k * 25, 184, 24, 12, 8 + (k % 2) * 1.5, { sign });
  // Tables by the water, trees and deck chairs along the boards, boats alongside.
  for (let k = 0; k < 8; k++) {
    T.put('cafe', -34 + k * 6 + (k > 4 ? 18 : 0), 262 + (k % 2) * 4, k);
    T.put('parasol', -34 + k * 6 + (k > 4 ? 18 : 0), 262 + (k % 2) * 4);
  }
  for (let x = -303; x < 56; x += 14) {
    T.tree('oak', x, 274, 0.62);
    if (x % 4) for (const q of [-1.2, 1.2]) T.put('deckchair', x + 4 + q, 291, 0);
  }
  for (const [x, kind] of [[-286, 'trawler'], [-246, 'yacht'], [-222, 'yacht'], [-176, 'trawler'], [-60, 'yacht'], [-36, 'yacht'], [4, 'trawler']] as [number, string][]) T.put(kind, x, 305.5, Math.PI / 2, { y: 0 });
  for (let k = 0; k < 7; k++) T.put('crowd', -150 + k * 15, 204 + (k % 3) * 24, k);
  T.put('ferris', -110, 250, 0);
  T.put('carousel', -152, 240);
  for (let k = 0; k < 14; k++) {
    const z = k % 2 ? 206 : 218;
    T.put('stall', -205 + k * 7 - (k % 2) * 7, z, k % 2 ? 0 : Math.PI);
  }
  for (let k = 0; k < 4; k++) {
    T.put('cafe', -250 + k * 6, 252, k);
    T.put('parasol', -250 + k * 6, 252);
    T.put('marquee', -262 + k * 13, 200, 0);
  }
  T.put('neonsign', -94, 166, Math.PI, { label: 'BIG WHEEL|OPEN TILL LATE' });
  T.put('archway', -110, 172, 0, { label: 'CALDER PIER' });
  for (let x = -296; x < 40; x += 14) {
    if (Math.abs(x + 110) > 12) T.tree('oak', x, 176, 0.72);
    T.put('oldlamp', x + 7, 283);
    if (x % 3) T.put('bench', x, 283.6, 0);
    T.put('planter', x + 4, 190);
  }
  T.fence('rope', [[-304, 298], [54, 298]], 3);
  for (let x = -296; x < 40; x += 42) T.put('lifebuoy', x, 296);
  // The yacht basin and its buildings.
  T.yard('setts', 181, 176, 236, 38);
  marina(new Site(c, 181, 196.5, 0), { piers: 5, len: 74, big: true, water: 0 });
  T.house('arcade', 92, 170, 26, 11, 9, { sign: 'YACHT CLUB' });
  for (let k = 0; k < 6; k++) {
    T.put('parasol', 120 + k * 7, 186);
    T.put('cafe', 120 + k * 7, 186, k);
  }
  T.put('totem', 232, 172, 0, { label: 'MARINA', v: 2 });
  T.house('shop', 256, 171, 14, 11, 8, { sign: 'PIER 9 COFFEE' });
  for (let x = 70; x < 296; x += 9) T.put('quaybollard', x, 194.6);
  // West of the promenade: ferry quay with a freighter alongside.
  T.yard('concrete', -440, 226, 250, 146);
  T.put('ship', -436, 317, Math.PI / 2, { y: 0, v: 1 });
  T.house('terminal', -440, 196, 84, 26, 11, { sign: 'FERRY TERMINAL' });
  carPark(T.at(-520, 256), 74, 34, { full: 0.6 });
  for (let x = -560; x < -316; x += 13) T.put('quaybollard', x, 298.4);
  for (let k = 0; k < 4; k++) T.put('bus', -400 + k * 7, 262, 0.02, { v: k });
  drive(T.at(-300, 226, Math.PI / 2), 0, 0, 9);
  zebra(c, R.quayside!, 0.32);
  quay(c, [[-1398, QUAY + 0.4], [62, QUAY + 0.4]], Y + 0.12);
  quay(c, [[62.4, QUAY], [62.4, 196]], Y + 0.12);
  quay(c, [[62, 195.6], [300, 195.6]], Y + 0.12);
  quay(c, [[299.6, 196], [299.6, QUAY]], Y + 0.12);
  quay(c, [[300, QUAY + 0.4], [1398, QUAY + 0.4]], Y + 0.12);
  suspension(c, R.bridge!, 0.3, 0.86, { v: 0 });
  // Land between the basin and the bridge.
  T.yard('concrete', 372, 226, 118, 146);
  carPark(T.at(366, 252), 74, 34, { full: 0.5 });
  T.house('hall', 366, 200, 60, 26, 9, { sign: 'FISH MARKET', wall: 'ribbed', color: '#8aa0a8' });
  for (let k = 0; k < 6; k++) T.put(T.pick(['lobster', 'nets', 'crate', 'palletload']), 336 + k * 9, 219, k);
  for (let k = 0; k < 3; k++) T.put('trawler', 330 + k * 34, 307, Math.PI / 2, { y: -0.6, v: k });
}

/** Quay cranes, ships, stacks, sheds, a rail head. */
function port(c: BuildCtx, T: Site): void {
  for (const [p, name, color] of [[P.yardA, 'CALDER FREIGHT', '#8a9aa6'], [P.yardB, 'IRONBRIDGE COLD STORE', '#b8b2a4'], [P.yardC, 'NORTH SEA TIMBER', '#7d8c78'], [P.yardD, 'MERIDIAN LOGISTICS', '#93a0b0']] as const) warehouse(on(c, p), name, { w: p.w, d: p.d, color });
  junkyard(on(c, P.scrap), 'DOCKSIDE SCRAP');
  substation(on(c, P.power));
  T.yard('concrete', 935, 190, 640, 214);
  stacks(T.at(760, 164), 7, 3, { high: 4, crane: true });
  stacks(T.at(905, 164), 6, 3, { high: 3, crane: true });
  stacks(T.at(1150, 164), 9, 3, { high: 4, crane: true });
  for (let k = 0; k < 8; k++) T.put('sts', 730 + k * 66, 286, 0, { v: k });
  T.put('ship', 850, 317, Math.PI / 2, { y: 0, v: 0 });
  T.put('ship', 1110, 317, -Math.PI / 2, { y: 0, v: 2 });
  T.line([[640, 270], [1240, 270]], 0.25, 'yellow');
  T.line([[640, 296], [1240, 296]], 0.25, 'yellow', { dash: [3, 3] });
  for (let x = 650; x < 1245; x += 14) T.put('quaybollard', x, 298.4);
  for (let k = 0; k < 9; k++) {
    const x = 700 + k * 58;
    T.put(k % 3 ? 'trailer' : 'rig', x, 250, Math.PI / 2, { v: k * 3 });
    if (k % 2) T.put('forklift', x + 20, 258, k);
    T.put('mast', x + 30, 262);
  }
  T.house('office', 676, 158, 26, 14, 14, { o: { strip: true } });
  signAt(c, R.dock!, 0.09, 1, 'gantrysign', 'Port Calder|Container terminal', 1.6);
  crossings(c, R.rail!);
  portals(c, R.rail!);
  train(c, R.rail!, 0.985, ['loco', 'flatcar', 'flatcar', 'boxcar'], -1);
  train(c, R.rail!, 0.4, ['tankcar', 'tankcar', 'tankcar', 'hopper', 'hopper', 'hopper', 'loco'], -1);
  // Tank farm between the two avenues.
  const F = T.at(1180, -150);
  F.yard('gravel', 0, 0, 210, 170);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) F.put(i === 4 ? 'htank' : 'tank', -72 + i * 34, -48 + j * 46, 0, { v: i + j });
  F.put('chimney', 92, -60);
  F.put('chimney', 92, -36);
  F.put('pipes', 60, 62, 0);
  F.fence('chainhigh', [[-105, 85], [105, 85], [105, -85], [-105, -85], [-105, 85]], 2.4, (i) => i > 34 && i < 40);
  // Sheds along the inner side.
  for (const [x, z, n] of [[720, -150, 'FOUNDRY 41'], [830, -150, 'BOAT WORKS'], [900, -240, 'CALDER STEEL']] as [number, number, string][]) {
    const H = T.at(x, z);
    H.yard('concrete', 0, 0, 84, 74);
    H.house('hall', 0, -8, 58, 36, 11, { sign: n, wall: 'brick', color: '#8a5a46' });
    for (let k = 0; k < 10; k++) H.put(H.pick(['palletload', 'spools', 'barrels', 'crate', 'bigpipe', 'dumpster']), -34 + k * 7, 20 + (k % 3) * 4, k);
    H.parking(20, 30, 8, { full: 0.6 });
  }
  T.house('garage', 742, -372, 26, 16, 6, { sign: 'BAY SPEED SHOP' }, 0);
}

/** Paddock, stands, trees and lights round the circuit on the quay. */
function circuit(c: BuildCtx, T: Site): void {
  lineUp(c, R.gp!, 0, 1, 78, 13, 'tracklight', { face: 'road' });
  lineUp(c, R.gp!, 0, 1, 26, 11.6, 'adboard', { sides: [1], face: 'road' });
  T.yard('asphalt', -800, 82, 60, 46);
  for (let k = 0; k < 6; k++) {
    T.put('trailer', -822 + k * 9, 76, 0.02, { v: k * 3 });
    if (k % 2) T.put('marquee', -822 + k * 9, 94, 0);
  }
  // Tarmac run-off outside the slow bends and gravel beyond it.
  for (const [x, z, w, d, yaw] of [[-1246, 216, 40, 90, 0], [-1226, -140, 44, 120, 0], [-1096, -238, 130, 34, 0], [-690, -60, 26, 90, 0], [-1046, 50, 30, 70, 0], [-700, 236, 30, 60, 0], [-900, -104, 60, 30, -0.7]] as number[][]) T.yard('runoff', x!, z!, w!, d!, yaw!);
  const list: [number, number, number][] = [[-1150, 186, 0], [-1096, 186, 0], [-1000, -84, 0.35 + Math.PI], [-946, -62, 0.6 + Math.PI], [-800, -92, 0], [-812, 196, Math.PI], [-940, 88, -Math.PI / 2]];
  for (const [x, z, yaw] of list) {
    T.house('stand', x, z, 48, 12, 7.5, { color: '#9aa3aa' }, yaw);
    for (const e of [-16, 0, 16]) T.at(x, z, yaw).put('crowd', e, 8.5);
  }
  for (const [x, z] of [[-1180, 60], [-1120, 160], [-980, 0], [-776, 200]] as [number, number][]) for (let k = 0; k < 3; k++) T.put(k ? 'marquee' : 'camper', x + k * 10, z, 0.2, { v: k });
  T.put('screen', -985, 200, 0.2);
  T.put('heli', -960, 60, 0.6);
  T.circle(-960, 60, 8, 0.3, 'white');
  const S = T.at(-960, 200);
  for (let k = 0; k < 26; k++) S.tree(S.pick(['oak', 'birch']), S.between(-120, 160), S.between(-60, 30), 0.8);
  for (let x = -1230; x < -680; x += 13) T.put('quaybollard', x, 298.4);
  T.fence('chain', [[-1240, 294], [-680, 294]], 2.4);
  carPark(T.at(-600, 150), 60, 86, { full: 0.45, tree: 'oak' });
  T.put('totem', -676, -96, Math.PI / 2, { label: 'GP CIRCUIT', v: 1 });
}
