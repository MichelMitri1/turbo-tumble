/**
 * Red Mesa: a two-lane highway from the oil field over the canyon, through a roadside town of neon
 * and rust, past the rallycross circuit and the pit mine to the wind farm on the rim. Dunes and a
 * dry lake with a forgotten airstrip lie to the east.
 */
import { Surf } from '../../sim/heightfield';
import { Noise, smoothstep } from '../noise';
import { Site } from '../kit';
import type { MapDef } from '../mapgen';
import { beside, churchyard, crossings, diner, drive, fenceAlong, gasStation, junkyard, lineUp, motel, on, plot, portals, powerLine, scatter, signAt, solarFarm, street, substation, trailerPark, train } from '../places';
import { boxMask, distTo, ellipse } from '../shapes';

const N = new Noise(77);
const CANYON: [number, number][] = [[-1500, -260], [-1180, -110], [-900, 80], [-640, 210], [-400, 385], [-210, 560], [40, 640], [250, 800], [380, 1050], [440, 1500]];
const PIT = { x: 420, z: -800, r: 185 };
const HWY: [number, number][] = [[-1120, 950], [-800, 620], [-520, 520], [-260, 200], [-60, 40], [180, -160], [420, -260], [700, -520], [900, -820], [1120, -1000]];
const H = { pts: HWY };
const LAKEBED = [560, 520, 1090, 1010] as const;

const P = {
  gas: beside(H, 0.445, 1, 27, 46, 36),
  motel: beside(H, 0.445, -1, 33, 60, 48),
  diner: beside(H, 0.482, 1, 25, 40, 36),
  main: beside(H, 0.482, -1, 16, 44, 30),
  chapel: beside(H, 0.512, 1, 34, 42, 48),
  park: beside(H, 0.41, 1, 38, 76, 54),
  junk: beside(H, 0.555, 1, 36, 64, 50),
  drivein: beside(H, 0.405, -1, 62, 104, 92),
  oil: beside(H, 0.085, 1, 90, 210, 130),
  solar: beside(H, 0.8, 1, 110, 250, 130),
  service: plot(262, -330, 74, 60, Math.PI / 2 + 0.5),
  mine: plot(622, -742, 66, 60, -1.2),
};

export const redmesa: MapDef = {
  id: 'redmesa',
  name: 'Red Mesa Desert',
  blurb: 'Sun-baked mesas, a canyon with a highway bridge and a railway trestle, a neon roadside town, an open-pit mine, dunes, a dry lake airstrip and a rallycross circuit with real jumps.',
  size: 2400,
  cell: 2,
  seed: 77,
  sky: 'golden',
  sunTurn: 2.2,
  haze: [10, 4200],
  biome: 'desert',
  water: -30,
  height(x, z) {
    let h = 12 + 5 * N.fbm(x / 380, z / 380, 4);
    const m = N.fbm(x / 520 + 3, z / 520 - 2, 3);
    const mask = smoothstep(0.22, 0.27, m);
    const mask2 = smoothstep(0.34, 0.375, m);
    h += mask * (48 + 8 * N.fbm(x / 90, z / 90, 3)) + mask2 * 34;
    // Dunes in the east, a dry lake beyond them.
    const dry = boxMask(x, z, LAKEBED[0], LAKEBED[1], LAKEBED[2], LAKEBED[3], 130);
    const dz = smoothstep(350, 650, x) * (1 - dry);
    h += dz * (4 + 3.5 * Math.sin(x / 34 + 3 * N.fbm(x / 200, z / 200, 2)) + 3 * N.fbm(x / 70, z / 70, 2));
    const far = Math.max(Math.abs(x), Math.abs(z));
    h += smoothstep(1000, 1180, far) * 90 * (0.75 + 0.6 * N.ridged(x / 420, z / 420, 3)) * (1 - 0.0 * dry);
    h += smoothstep(1300, 2600, far) * 150 * smoothstep(-0.1, 0.25, N.fbm(x / 900, z / 900, 3));
    h += (9 - h) * dry * (1 - smoothstep(1000, 1160, far));
    // The mine: benches a haul truck wide.
    const d = Math.hypot(x - PIT.x, z - PIT.z);
    if (d < PIT.r + 40) {
      const t = Math.max(0, (PIT.r - d) / 34);
      const step = Math.floor(t) + smoothstep(0.55, 0.98, t % 1);
      h += (14 - h) * (1 - smoothstep(PIT.r - 10, PIT.r + 40, d));
      h -= Math.min(4, step) * 10;
    }
    // The canyon, cut in ledges.
    const c = distTo(x, z, CANYON) + 9 * N.fbm(x / 70, z / 70, 3);
    if (c < 74) {
      const k = 1 - smoothstep(12, 72, c);
      const ledge = 0.5 * k + 0.5 * (Math.floor(k * 4) + smoothstep(0.15, 0.6, (k * 4) % 1)) / 4;
      h += (-33 - h) * ledge * (c < 12 ? 1 : 0.985);
    }
    return h;
  },
  ground(x, z, h, slope) {
    if (h < -28.5) return Surf.Gravel;
    if (slope > 0.75) return Surf.Rock;
    if (h > 40 && slope > 0.25) return Surf.Rock;
    if (Math.hypot(x - PIT.x, z - PIT.z) < PIT.r + 12) return slope > 0.35 ? Surf.Rock : Surf.Gravel;
    if (boxMask(x, z, LAKEBED[0], LAKEBED[1], LAKEBED[2], LAKEBED[3], 90) + 0.35 * N.fbm(x / 60, z / 60, 2) > 0.6 && h < 14) return Surf.Grass;
    if (x > 380 && z > -420) return Surf.Sand;
    return slope > 0.3 ? Surf.Dirt : N.fbm(x / 140, z / 140, 3) > 0.16 ? Surf.Gravel : Surf.Dirt;
  },
  flats: Object.values(P),
  roads: [
    { pts: HWY, kind: 'road', lanes: 1, laneW: 3.7, speed: 85, smooth: 140, maxGrade: 0.06, rails: 'bridge', spans: [[-560, 530, -330, 300]] },
    { pts: ellipse(-200, -380, 380, 300, 14, 0.12, 5), closed: true, kind: 'dirt', circuit: 'mesa', title: 'RED MESA RALLYCROSS', start: 0.0, lanes: 1, laneW: 5, shoulder: 1.6, speed: 0, smooth: 64, maxGrade: 0.12, jumps: [0.1, 0.35, 0.62, 0.85].map((at) => ({ at, h: 0.95, up: 16, top: 6, down: 26 })) },
    { pts: [[180, -160], [400, 120], [620, 300], [800, 200], [900, -60], [760, -300], [640, -458]], kind: 'dirt', lanes: 1, laneW: 4, speed: 0, smooth: 10, maxGrade: 0.4 },
    // 3: the railway, over the canyon on a trestle.
    { pts: [[-560, 1012], [-500, 940], [-350, 740], [-200, 520], [-50, 290], [90, 96], [250, -36], [470, -130], [700, -250], [880, -470], [985, -668]], kind: 'rail', lanes: 1, laneW: 1.6, speed: 0, spans: [[-290, 660, -110, 380]] },
    // 4: haul road down into the pit.
    { pts: [[700, -520], [640, -600], [600, -690], [560, -720], [500, -668], [410, -652], [310, -700], [268, -800], [310, -900], [410, -935], [500, -900], [530, -810], [480, -740], [410, -732], [365, -775], [390, -825], [440, -815]], kind: 'dirt', lanes: 1, laneW: 5, speed: 0, smooth: 36, maxGrade: 0.13 },
    // 5: to the dry lake. 6: along the canyon rim.
    { pts: [[620, 300], [700, 400], [800, 470], [838, 526]], kind: 'dirt', lanes: 1, laneW: 3.6, speed: 0, smooth: 30, maxGrade: 0.2 },
    { pts: [[-800, 620], [-900, 420], [-840, 240], [-700, 330], [-590, 400], [-572, 500], [-556, 543]], kind: 'dirt', lanes: 1, laneW: 3.4, speed: 0, smooth: 20, maxGrade: 0.25 },
  ],
  trees: {
    density: 0.8,
    kinds: ['cactus', 'sage', 'sage', 'joshua'],
    maxSlope: 0.5,
    grid: 8,
    minH: -27,
    wood(x, z, h) {
      if (h < -20) return 0.8;
      if (x > 480 && z > -300) return boxMask(x, z, LAKEBED[0], LAKEBED[1], LAKEBED[2], LAKEBED[3], 40) > 0.4 ? 0 : 0.05;
      return 0.16 + 0.55 * smoothstep(0, 0.35, N.fbm(x / 120 + 9, z / 120, 3));
    },
    pick: (x, z, h, r) => (h < -20 ? (r < 0.7 ? 'bush' : 'palm') : r < 0.74 ? 'sage' : r < 0.84 ? 'cactus' : N.fbm(x / 300, z / 300 + 5, 2) > 0 ? 'joshua' : r < 0.9 ? 'dead' : 'sage'),
  },
  build(c) {
    const W = new Site(c, 0, 0);
    // ------------------------------------------------------------ Dustwater, along the highway
    gasStation(on(c, P.gas), 'LAST GAS');
    motel(on(c, P.motel), 'THUNDERBIRD', { dry: true });
    diner(on(c, P.diner), "DOTTIE'S", { gravel: true });
    churchyard(on(c, P.chapel), 'chapel', { tree: 'joshua', wall: 'plaster', color: '#e6d9c2' });
    trailerPark(on(c, P.park), 'DUSTWATER PARK');
    junkyard(on(c, P.junk), "OTTO'S SCRAP");
    let k = 0;
    const NAMES = ['TRADING POST', 'DUSTWATER BANK', 'SALOON', 'BAIT & AMMO', 'CURIOS', 'POST OFFICE', 'SHERIFF', 'FEED STORE'];
    street(c, 0, 0.462, 0.535, { set: 4.5, gap: 1.4, sides: [-1, 1], lamp: 'lamp', every: 44, props: ['bin', 'bench', 'newsbox', 'barrels', 'aframe', 'phone', 'mailbox'], cars: 0, pick: (q) => ({ style: 'shop', w: 9 + q.rnd() * 4, d: 11, h: q.rnd() > 0.6 ? 7.6 : 4.8, o: { sign: NAMES[k++ % NAMES.length], wall: q.rnd() > 0.5 ? 'boards' : 'plaster', color: ['#c9a886', '#b5714a', '#d8c7a4', '#8f9a94', '#a85a3c'][Math.floor(q.rnd() * 5)] } }) });
    const D = on(c, P.drivein);
    D.yard('gravel', 0, 0, 100, 88);
    drive(D, 40, 44, 8, 'gravel');
    D.put('screen', -4, -36, 0);
    for (let r = 0; r < 5; r++) D.parking(-4, -14 + r * 11, 24, { full: r < 3 ? 0.42 : 0.12, w: 3.4 });
    D.house('kiosk', -4, 38, 12, 6, 3.4, { sign: 'SNACKS', o: { accent: '#c33a22' } }, Math.PI);
    D.put('neonsign', 30, 42, 0, { label: 'STARLITE DRIVE-IN|TONIGHT 9 PM', v: 1 });
    D.fence('slatfence', [[-50, 44], [-50, -44], [50, -44], [50, 40]], 2.4);
    W.put('watertower', ...at(c, 0, 0.47, 46), 0, { label: 'DUSTWATER' });
    // ------------------------------------------------------------ oil field at the west end
    const O = on(c, P.oil);
    O.yard('dirt', 0, 0, 200, 120);
    drive(O, 0, 60, 7, 'dirt', 70);
    for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) O.put('pumpjack', -72 + q * 34, -38 + r * 34, 0.3 + 0.05 * q);
    for (let q = 0; q < 3; q++) O.put('tank', 78, -40 + q * 15, 0, { s: 0.85 });
    O.fence('chain', [[68, -52], [92, -52], [92, 2], [68, 2]], 2.4);
    O.put('portacabin', 60, 34);
    O.put('rig', 66, 22, 0.4, { v: 1 });
    for (let q = 0; q < 14; q++) O.put(O.pick(['drum4', 'barrels', 'pipes', 'spools', 'drum']), O.between(-90, 90), O.pick([52, -54]), O.rnd() * 3);
    // ------------------------------------------------------------ rallycross service park
    const S = on(c, P.service);
    S.yard('gravel', 0, 0, 72, 58);
    drive(S, 0, 29, 9, 'dirt', 60);
    for (let q = 0; q < 5; q++) {
      S.put('marquee', -26 + q * 13, -14, 0, { v: q });
      S.put('trailer', -26 + q * 13 + 5.8, -16, 0.02, { v: q * 3 });
      S.car(-26 + q * 13, -4, 0.1);
      S.put('tyres', -29 + q * 13, -6);
      S.put('barrels', -23 + q * 13, -7);
    }
    for (let q = 0; q < 3; q++) S.put('bleachers', -20 + q * 14, 20, Math.PI);
    S.put('archway', 0, 28, 0, { label: 'RALLYCROSS PADDOCK' });
    S.put('scoreboard', 30, 14, Math.PI * 0.75, { label: 'LAP RECORD|1:41.6' });
    for (let q = 0; q < 7; q++) S.put('flagpole', -30 + q * 10, 26.6, 0, { v: q });
    for (const i of [0.04, 0.3, 0.55, 0.8]) lineUp(c, 1, i, i + 0.05, 9, 8, 'adboard', { sides: [1], face: 'road' });
    // ------------------------------------------------------------ the mine
    const M = on(c, P.mine);
    M.yard('dirt', 0, 0, 64, 58);
    M.house('hall', -14, -16, 28, 16, 9, { sign: 'RED MESA COPPER', wall: 'rust', o: { gable: true } });
    M.put('silo', 14, -20);
    M.put('silo', 21, -20);
    M.put('chimney', -30, -24, 0, { s: 0.7 });
    for (let q = 0; q < 3; q++) M.put('haultruck', -20 + q * 11, 12, 0.1 * q, { v: q });
    M.put('portacabin', 22, 16, -Math.PI / 2);
    M.parking(12, 22, 6, { full: 0.6 });
    const pit = new Site(c, PIT.x, PIT.z);
    pit.put('excavator', -34, 34, 0.6, { v: 0 });
    pit.put('haultruck', -16, -6, 2.2, { v: 1 });
    pit.put('dozer', 24, 14, 1.2);
    for (let q = 0; q < 26; q++) {
      const a = pit.rnd() * 6.28,
        d = pit.between(20, 170);
      const [x, z] = pit.p(Math.cos(a) * d, Math.sin(a) * d);
      if (!c.onRoad(x, z, 4)) pit.put(q % 3 ? 'boulder' : 'rock', Math.cos(a) * d, Math.sin(a) * d, a, { s: pit.between(0.6, 1.2) });
    }
    // ------------------------------------------------------------ dry lake: airstrip and boneyard
    const A = new Site(c, 830, 760, 0.1);
    A.yard('asphalt', 0, 0, 24, 460);
    A.line([[0, -215], [0, 215]], 0.6, 'white', { dash: [18, 14] });
    A.text('36', 0, 208, 9);
    A.text('18', 0, -208, 9, Math.PI);
    for (let q = 0; q < 12; q++) for (const x of [-13.6, 13.6]) A.put('rwlight', x, -220 + q * 40);
    A.house('hangar', 62, 60, 34, 26, 8, { wall: 'rust', o: { open: true } }, -Math.PI / 2);
    A.house('hall', 62, 100, 18, 9, 4, { wall: 'rust', sign: 'LAKEBED AIR', o: { gable: true } }, -Math.PI / 2);
    A.yard('dirt', 40, 80, 36, 76);
    A.put('windsock', 24, 128, 1);
    for (let q = 0; q < 3; q++) A.put('smallplane', 36, 44 + q * 14, 2.4 + 0.2 * q, { v: q });
    for (let q = 0; q < 8; q++) A.put('plane', -58 - (q % 2) * 46, -140 + Math.floor(q / 2) * 58, 1.35 + (q % 2) * 0.12, { v: q * 5 + 2 });
    for (let q = 0; q < 16; q++) A.put(A.pick(['wreck', 'barrels', 'tyres', 'spools', 'crate']), A.between(-130, -24), A.between(-200, 60), A.rnd() * 6);
    A.circle(110, -120, 60, 1.2, 'black');
    A.circle(110, -120, 44, 0.8, 'black');
    // ------------------------------------------------------------ energy
    solarFarm(on(c, P.solar), 26, 14);
    substation(new Site(c, ...at(c, 0, 0.86, 60), 0.6));
    for (const [x, z] of [[-1090, 420], [-1096, 180], [-1090, -40], [-1100, -420], [-1080, -700], [-700, -1090], [-420, -1100], [-120, -1096], [180, -1100], [1096, -300], [1090, 60]] as [number, number][]) W.put('turbine', x, z, 0.9);
    // ------------------------------------------------------------ railway
    crossings(c, 3);
    portals(c, 3);
    train(c, 3, 0.36, ['loco', 'loco', 'hopper', 'hopper', 'hopper', 'hopper', 'hopper', 'tankcar', 'tankcar', 'boxcar', 'boxcar', 'flatcar'], 1);
    // ------------------------------------------------------------ rock
    const arch = at(c, 2, 0.28, 0);
    const r2 = c.map.roads[2]!,
      i2 = Math.round(0.28 * (r2.n - 1));
    new Site(c, arch[0], arch[1], Math.atan2(-r2.tx[i2]!, -r2.tz[i2]!)).put('arch', 0, 0, 0, { v: 1, s: 1.15 });
    for (const [x, z, s] of [[-330, 420, 1.3], [-560, 300, 1.6], [-90, -60, 1.1], [330, -60, 1.4], [-700, 80, 1.8], [560, 60, 1.5], [-960, 560, 1.7], [30, 420, 1.3], [250, 520, 1.6], [-420, -20, 1.5], [860, -640, 1.4]] as [number, number, number][])
      for (let q = 0; q < 3; q++) {
        const a = q * 2.3 + x,
          d = q * 13 * s;
        const px = x + Math.cos(a) * d,
          pz = z + Math.sin(a) * d;
        if (!c.onRoad(px, pz, 10)) new Site(c, px, pz, a).put(q ? 'crag' : 'spire', 0, 0, 0, { s: s * (q ? 0.9 : 1), tint: 'strata', v: q + Math.floor(s * 10) });
      }
    scatter(c, 'crag', 90, (_x, _z, h) => h > 20 || h < -10, { s: [0.7, 1.6], tint: 'strata', margin: 12 });
    scatter(c, 'rock', 150, (x) => x < 520, { s: [0.5, 1.3], tint: 'strata', margin: 9 });
    scatter(c, 'boulder', 260, (x) => x < 520, { s: [0.5, 1.4], tint: 'strata' });
    // ------------------------------------------------------------ signs and wires
    for (const [q, d] of [[0.16, 1], [0.29, 1], [0.36, -1], [0.57, 1], [0.66, -1], [0.75, 1], [0.9, -1]] as [number, 1 | -1][]) signAt(c, 0, q, d, 'billboard', '', 8);
    signAt(c, 0, 0.37, 1, 'guide', 'Dustwater~500 m|Rallycross~2 km');
    signAt(c, 0, 0.6, -1, 'guide', 'Dustwater~500 m|Canyon bridge~2 km');
    signAt(c, 0, 0.7, 1, 'guide', 'Red Mesa Copper|Dunes~1 km');
    signAt(c, 0, 0.21, 1, 'guide', '#Canyon view');
    for (const q of [0.12, 0.33, 0.63, 0.83]) for (const d of [1, -1] as const) signAt(c, 0, q + d * 0.006, d, 'sign', q > 0.5 ? 'limit:65' : 'shield:66');
    signAt(c, 0, 0.4, 1, 'sign', 'limit:35');
    signAt(c, 0, 0.56, -1, 'sign', 'limit:35');
    signAt(c, 2, 0.01, 1, 'plate', 'DUNES|NO SERVICES');
    signAt(c, 4, 0.02, 1, 'plate', 'MINE TRAFFIC|KEEP RIGHT');
    signAt(c, 5, 0.05, 1, 'plate', 'DRY LAKE|AIRSTRIP');
    signAt(c, 6, 0.04, 1, 'plate', 'CANYON RIM|NO GUARD RAIL');
    powerLine(c, [[-1090, 900], [-790, 588], [-560, 500]], 46, 'powerpole');
    powerLine(c, [[-300, 214], [-90, 40], [160, -172], [410, -290], [670, -530], [870, -830]], 46, 'powerpole');
    powerLine(c, [[-1160, -640], [-760, -820], [-300, -860], [220, -1010], [700, -960], [1160, -640]], 180, 'pylon');
    fenceAlong(c, 0, 0.02, 0.2, -1, 5, 'wirefence', 4);
    fenceAlong(c, 0, 0.56, 0.74, 1, 5, 'wirefence', 4);
  },
  spawns: [
    { name: 'Desert highway', x: 0, z: 0, yaw: 0, road: 0, at: 0.4 },
    { name: 'Dirt loop', x: 0, z: 0, yaw: 0, road: 1, at: 0.0 },
    { name: 'Dunes', x: 0, z: 0, yaw: 0, road: 2, at: 0.36 },
    { name: 'Canyon bridge', x: 0, z: 0, yaw: 0, road: 0, at: 0.2 },
    { name: 'Copper mine', x: 0, z: 0, yaw: 0, road: 4, at: 0.05 },
    { name: 'Dry lake', x: 838, z: 880, yaw: 0.1 },
  ],
};

/** World point beside a road: fraction, metres right of its edge (left if negative). */
function at(c: Parameters<NonNullable<MapDef['build']>>[0], road: number, f: number, off: number): [number, number] {
  const r = c.map.roads[road]!,
    i = Math.round(f * (r.n - 1));
  const lat = off ? off + Math.sign(off) * r.halfW : 0;
  return [r.x[i]! - r.tz[i]! * lat, r.z[i]! + r.tx[i]! * lat];
}
