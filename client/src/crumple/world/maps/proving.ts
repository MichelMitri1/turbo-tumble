/**
 * Halvorsen Proving Grounds: a car maker's test centre in green hills. Inside the banked oval lie
 * the handling circuit, crash pad, skid pad, a mock town and the drag strip; outside it the
 * campus with its gate, an airfield with a boneyard, a stunt park and an off-road course.
 */
import { Surf } from '../../sim/heightfield';
import { Noise, smoothstep } from '../noise';
import { Site } from '../kit';
import type { BuildCtx, MapDef } from '../mapgen';
import { carPark, construction, drive, farm, fenceAlong, gasStation, halfPipe, junction, lineUp, parkingDeck, plot, powerLine, ramp, scatter, signAt, solarFarm, street, substation, warehouse } from '../places';
import { boxMask, discMask, stadium } from '../shapes';

const N = new Noise(11);
const Y = 20;
const campus = plot(170, 640, 200, 170, 0, { y: Y });
const lab = plot(-75, 640, 190, 170, 0, { y: Y });
const stunt = plot(-500, 600, 440, 260, 0, { y: Y });
const town = plot(-530, 0, 250, 270, 0, { y: Y });
const field = plot(-235, -590, 1130, 230, 0, { y: Y });

function site(c: BuildCtx, x: number, z: number, yaw = 0): Site {
  return new Site(c, x, z, yaw);
}

export const proving: MapDef = {
  id: 'proving',
  name: 'Halvorsen Proving Grounds',
  blurb: 'A car maker’s test centre: banked 4 km oval, handling circuit, crash lab, airfield, stunt park, off-road course and a mock town built to be driven through.',
  size: 1800,
  cell: 2,
  seed: 11,
  sky: 'morning',
  sunTurn: 0.6,
  haze: [20, 3400],
  biome: 'green',
  water: 13,
  height(x, z) {
    // Wooded hills on three sides, open farmland to the south.
    const e = Math.max(Math.abs(x) / 1.05, -z);
    let h = Y + 1.2 * N.fbm(x / 160, z / 160, 3);
    h += smoothstep(770, 930, e) * (52 + 34 * N.fbm(x / 220, z / 220, 4)) * (0.35 + 0.65 * (1 - smoothstep(500, 860, z)));
    h += smoothstep(900, 2200, z) * 30 * (1 + N.fbm(x / 500, z / 500, 3));
    h += smoothstep(1000, 2400, Math.max(e, 0)) * 90 * (1 + 0.7 * N.fbm(x / 600, z / 600, 4));
    const d = Math.hypot(x - 720, z + 690);
    h += 95 * Math.exp(-(d * d) / (2 * 190 * 190)) * (1 + 0.15 * N.fbm(x / 60, z / 60, 3));
    // Off-road course: moguls, whoops, a pond and a bowl to climb out of.
    h += boxMask(x, z, 370, 530, 440, 600, 14) * 0.85 * Math.sin(x / 2.6) * Math.sin(z / 2.6);
    h += boxMask(x, z, 480, 520, 600, 536, 6) * 0.55 * Math.sin(x / 1.9);
    h -= 10 * discMask(x, z, 655, 640, 84) ** 0.7;
    const b = Math.hypot(x - 520, z - 640);
    h += b < 62 ? -7 * (1 - smoothstep(14, 40, b)) + 3.4 * smoothstep(28, 42, b) * (1 - smoothstep(46, 62, b)) : 0;
    return h;
  },
  ground(x, z, h, slope) {
    if (slope > 0.75) return Surf.Rock;
    if (h > 60 && slope > 0.35) return Surf.Dirt;
    if (h < 14.4) return Surf.Mud;
    if (boxMask(x, z, 350, 512, 620, 700, 40) * (0.62 + 0.6 * N.fbm(x / 26, z / 26, 3)) > 0.5) return Surf.Dirt;
    return Surf.Grass;
  },
  pads: [
    [-130, -130, 130, 130, Surf.Concrete, Y],
    [170, -120, 330, 120, Surf.Asphalt, Y],
    [-330, -120, -170, 120, Surf.Dirt, Y],
  ],
  flats: [campus, lab, stunt, town, field, plot(0, 190, 560, 90, 0, { y: Y }), plot(655, 0, 60, 300, 0, { y: Y }), plot(-60, 335, 560, 50, 0, { y: Y, blend: 10 })],
  roads: [
    { pts: stadium(350, 380), closed: true, kind: 'track', lanes: 3, laneW: 4, speed: 150, bank: 0.26, flatY: Y, rails: 'all', shoulder: 3, oneWay: true, circuit: 'speedbowl', title: 'HALVORSEN SPEEDBOWL', start: 0.045 },
    {
      pts: [
        [-262, -186], [-130, -180], [0, -180], [130, -180], [262, -181], [352, -160], [408, -104], [428, -30], [462, 36], [520, 68], [577, 40], [588, -30], [556, -100],
        [514, -168], [462, -236], [386, -272], [296, -262], [212, -286], [128, -322], [40, -306], [-54, -326], [-160, -330], [-262, -322], [-332, -286], [-346, -230], [-318, -198],
      ],
      closed: true,
      kind: 'road',
      circuit: 'handling',
      title: 'HALVORSEN CIRCUIT',
      start: 0.06,
      lanes: 1,
      laneW: 11,
      shoulder: 2.4,
      speed: 70,
      flatY: Y,
      oneWay: true,
    },
    { pts: [[-330, 285], [0, 285], [330, 285]], kind: 'road', lanes: 2, laneW: 4, speed: 0, flatY: Y, oneWay: true },
    { pts: [[400, 478], [600, 430], [760, 330], [830, 60], [800, -260], [690, -470], [740, -620], [700, -720]], kind: 'dirt', lanes: 1, laneW: 3.5, speed: 0, smooth: 16, maxGrade: 0.3 },
    // 4: from the public road past the gate, over the oval and the drag strip, to the crash pad.
    { pts: [[60, 808], [60, 700], [60, 560], [60, 380], [60, 285], [60, 200], [60, 134]], kind: 'road', lanes: 1, laneW: 3.8, speed: 45, flatY: Y, over: [0, 2], maxGrade: 0.066 },
    // 5: service road round the west to the airfield. 6: to the off-road course.
    { pts: [[60, 446], [-200, 444], [-430, 440], [-640, 372], [-768, 220], [-790, 0], [-768, -220], [-690, -370], [-540, -432], [-300, -434], [0, -434], [300, -430], [430, -424]], kind: 'road', lanes: 1, laneW: 3.3, speed: 55, flatY: Y },
    { pts: [[60, 446], [180, 446], [300, 460], [400, 478]], kind: 'road', lanes: 1, laneW: 3.3, speed: 0, flatY: Y },
    // 7: the county road.
    { pts: [[-899, 826], [-600, 812], [-250, 806], [60, 808], [400, 812], [700, 822], [899, 842]], kind: 'road', lanes: 1, laneW: 3.6, speed: 75, smooth: 60 },
    // 8–11: streets of the mock town.
    { pts: [[-650, -60], [-530, -60], [-410, -60]], kind: 'road', lanes: 1, laneW: 3.6, speed: 0, flatY: Y },
    { pts: [[-650, 60], [-530, 60], [-410, 60]], kind: 'road', lanes: 1, laneW: 3.6, speed: 0, flatY: Y },
    { pts: [[-585, -130], [-585, 0], [-585, 130]], kind: 'road', lanes: 1, laneW: 3.6, speed: 0, flatY: Y },
    { pts: [[-475, -130], [-475, 0], [-475, 130]], kind: 'road', lanes: 1, laneW: 3.6, speed: 0, flatY: Y },
  ],
  trees: {
    density: 0.95,
    kinds: ['oak', 'birch', 'pine', 'spruce'],
    maxSlope: 0.8,
    grid: 7,
    wood(x, z) {
      const e = Math.max(Math.abs(x) / 1.05, -z);
      const n = N.fbm(x / 90, z / 90, 3);
      if (e > 772) return 0.5 + 0.9 * n + 0.35;
      const oval = Math.hypot(Math.max(0, Math.abs(x) - 350), z);
      // Copses on the grass, a belt round the oval, hedgerow trees by the farmland.
      if (oval < 365) return n > 0.3 ? 0.4 : 0.012;
      if (z > 850) return n > 0.24 ? 0.7 : 0.02;
      return n > 0.14 ? 0.75 : 0.05;
    },
    pick: (_x, _z, h, r) => (h > 48 ? (r < 0.6 ? 'spruce' : r < 0.85 ? 'pine' : 'birch') : r < 0.5 ? 'oak' : r < 0.78 ? 'birch' : r < 0.9 ? 'pine' : 'bush'),
  },
  build(c) {
    const O = site(c, 0, 0);
    // ------------------------------------------------------------ crash pad
    c.prop({ kind: 'wall', cx: 0, cy: Y + 1.6, cz: -110, sx: 16, sy: 3.2, sz: 1.6 });
    c.prop({ kind: 'wall', cx: -42, cy: Y + 1.6, cz: -96, sx: 8, sy: 3.2, sz: 1.6, yaw: 0.6 });
    for (const x of [42, 60]) c.prop({ kind: 'pole', cx: x, cy: Y + 3, cz: -80, sx: 0.5, sy: 6, sz: 0.5 });
    ramp(O, 95, 70, 10, 0.18);
    ramp(O, 110, 70, 12, 0.28);
    ramp(O, -95, 70, 8, 0.12, 4);
    ramp(O, -250, 20, 10, 0.24, 5);
    ramp(O, -250, -60, 14, 0.3, 6);
    ramp(O, -200, -100, 6, 0.32, 4, Math.PI);
    // Roll-over ramp: one side only.
    c.prop({ kind: 'ramp', cx: 70, cy: Y - 0.6, cz: 10, sx: 6, sy: 2, sz: 8, roll: 0.42 });
    for (let k = 0; k < 10; k++) c.prop({ kind: 'barrier', cx: -60 + k * 3.1, cy: Y + 0.45, cz: 40, sx: 0.6, sy: 0.9, sz: 3, yaw: Math.PI / 2 });
    for (let k = 0; k < 4; k++) c.prop({ kind: 'bump', cx: -30, cy: Y + 0.05, cz: 90 - k * 12, sx: 6, sy: 0.14, sz: 0.6 });
    O.put('container', -110, -40, 0, { v: 0 });
    O.put('container', -110, -33.5, 0, { v: 1 });
    O.put('container', -110, -27, 0, { v: 2 });
    O.put('container', -110, -40, 0, { v: 3, up: 2.6 });
    // Run-up lanes to the walls, distances, impact zones.
    for (const x of [-4, 4]) O.line([[x, -104], [x, 126]], 0.4, 'yellow');
    O.line([[0, -100], [0, 126]], 0.2, 'white', { dash: [3, 5] });
    for (const [x0, x1] of [[-76, -12], [12, 88]] as [number, number][]) for (const z of [-52, 60, 122]) O.line([[x0, z], [x1, z]], 0.3);
    for (const x of [-76, 88]) O.line([[x, -52], [x, 122]], 0.3);
    O.line([[-13, 122], [13, 122], [13, 104], [-13, 104]], 0.3, 'green', { closed: true });
    O.text('START', 0, 108, 3.4);
    [['A1', -44, 0], ['A2', 50, 0], ['B1', -44, 92], ['B2', 50, 92]].forEach(([t, x, z]) => O.text(t as string, x as number, z as number, 9));
    for (const d of [25, 50, 100, 150, 200]) {
      O.line([[-4, -109 + d], [4, -109 + d]], 0.2, 'white');
      O.text(String(d), 8, -109 + d, 4);
    }
    O.line([[-12, -106], [12, -106], [12, -92], [-12, -92]], 1, 'red', { fill: true });
    O.text('FRONTAL', 0, -86, 4);
    O.text('POLE', 51, -60, 4);
    O.circle(51, -80, 15, 0.25, 'yellow');
    O.text('OFFSET', -37, -82, 3.4, 0.6);
    O.line([[-128, -128], [128, -128], [128, 128], [-128, 128]], 0.3, 'white', { closed: true });
    O.put('crashrig', 0, -100);
    for (const [x, z, a] of [[-20, -100, 1.2], [20, -100, -1.2], [70, -66, -2.4], [-60, -84, 1.8]] as [number, number, number][]) O.put('tracklight', x, z, a);
    for (let k = 0; k < 9; k++) O.put(k % 3 === 2 ? 'wreckpile' : 'wreck', 116 + (k % 2) * 5, -118 + k * 6.6, O.between(-0.2, 0.2));
    for (let k = 0; k < 16; k++) O.put('jersey', -126, -110 + k * 2.6, Math.PI / 2);
    for (const [x, z] of [[-126, 126], [126, 126], [-126, -126], [126, -126]] as [number, number][]) O.put('mast', x, z, Math.atan2(-x, -z), { s: 1.2 });
    // ------------------------------------------------------------ skid pad: painted circles, slalom, braking lane
    for (const r of [20, 30, 45, 60]) O.circle(250, 0, r, r === 45 ? 0.3 : 0.18, r === 45 ? 'yellow' : 'white');
    O.text('R 45', 250, 48.5, 2.6);
    O.text('SKID PAD', 250, 0, 5);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      O.put('cone', 250 + Math.cos(a) * 45, Math.sin(a) * 45);
    }
    for (let k = 0; k < 10; k++) O.put('cone', 200 + k * 12, 105);
    O.line([[180, 105], [324, 105]], 0.12, 'white', { dash: [1, 2] });
    for (let k = 0; k <= 10; k++) O.line([[176, -112 + k * 10], [k % 5 ? 179 : 182, -112 + k * 10]], 0.16, 'yellow');
    O.house('control', 151, -40, 12, 12, 15, { y: Y });
    O.put('scoreboard', 336, 60, -Math.PI / 2, { label: 'LATERAL|1.04 G' });
    for (const z of [-90, -30, 30, 90]) O.put('lamp2', 334, z, -Math.PI / 2);
    // Loose-surface pad.
    for (let k = 0; k < 14; k++) O.put('tyres', -330 + k * 12, 124);
    O.put('plate', -250, 128, 0, { v: 3, label: 'LOOSE SURFACE|TEST AREA 3' });
    // ------------------------------------------------------------ workshops between the pads and the drag strip
    const shops = site(c, -40, 190);
    shops.yard('concrete', -90, 0, 360, 74);
    shops.house('hall', -40, 14, 62, 26, 9, { sign: 'CRASH LABORATORY', color: '#c9ced2', o: { accent: '#b3261e' } }, Math.PI);
    shops.house('hall', -112, 14, 54, 24, 8, { sign: 'PROTOTYPE WORKSHOP', color: '#8fa0ab', o: { accent: '#24507a' } }, Math.PI);
    shops.house('hangar', -178, 14, 40, 26, 8, { color: '#b9c0c4', o: { open: true } }, Math.PI);
    shops.house('office', -230, 12, 34, 18, 10, { sign: 'ENGINEERING', o: { strip: true } }, Math.PI);
    shops.parking(-108, -14, 22, { full: 0.6 });
    shops.parking(-40, -14, 14, { full: 0.5 });
    for (let k = 0; k < 5; k++) shops.car(-190 + k * 6, 14, Math.PI + 0.02 * k);
    for (const x of [-4, -8, -200]) shops.put('rig', x, -8, 0.2, { v: x });
    shops.put('trailer', 2, 14, 0.04);
    shops.put('forklift', -70, -6, 1.2);
    for (let k = 0; k < 12; k++) shops.put(shops.pick(['palletload', 'crate', 'barrels', 'tyres', 'drum4']), -76 + (k % 6) * 1.5, 0 + Math.floor(k / 6) * 1.6, 0.07 * k);
    for (let k = 0; k < 7; k++) shops.put('lamp2', -260 + k * 45, -34, Math.PI);
    const mall = site(c, 190, 190);
    mall.yard('concrete', 0, 0, 220, 74);
    gasStation(site(c, 240, 196, Math.PI), 'HALVORSEN FUEL');
    mall.house('pit', -44, 14, 60, 13, 6.4, { color: '#d5d8da', sign: 'TEST GARAGES' }, Math.PI);
    mall.parking(-44, -12, 18, { full: 0.55 });
    // ------------------------------------------------------------ drag strip
    const D = site(c, 0, 285);
    D.line([[-296, -4], [-296, 4]], 0.4);
    D.line([[-300, -4], [-300, 4]], 0.15);
    D.line([[106, -4], [106, 4]], 0.5, 'red');
    for (const x of [-284, -262, -240]) D.text('▲', x, 0, 1.6, -Math.PI / 2);
    D.put('tracklight', -281, 0, Math.PI / 2);
    D.text('400 M', 112, 0, 2.6, -Math.PI / 2);
    for (const z of [-6.2, 6.2]) for (let k = 0; k < 30; k++) if (Math.abs(-292 + k * 15 - 60) > 12) D.put('adboard', -292 + k * 15, z > 0 ? 6.4 : -6.4, z > 0 ? Math.PI : 0, { v: k });
    for (let k = 0; k < 4; k++) D.house('stand', -262 + k * 40, 24, 36, 12, 7, { y: Y, color: '#7f8a92' }, Math.PI);
    for (const x of [100, 118]) D.put('scoreboard', x, 16, Math.PI, { label: x < 110 ? 'LANE 1|9.86 S' : 'LANE 2|10.4 S' });
    D.house('control', -316, 20, 9, 9, 9, {});
    for (let k = 0; k < 6; k++) D.put('mast', -300 + k * 80 + (k === 4 ? 24 : 0), -13, 0, { s: 0.9 });
    for (const x of [-322, -318, -314]) D.put('tyres', x, -8);
    D.put('marquee', -318, -22, 0, { v: 1 });
    D.put('marquee', -304, -22, 0, { v: 2 });
    // ------------------------------------------------------------ campus and gate
    const G = site(c, 60, 770);
    for (const s of [-1, 1]) {
      G.house('kiosk', s * 9.5, 0, 5, 5, 3.2, { o: { accent: '#24507a' } });
      G.put('barricade', s * 5.6, -4, 0);
      G.put('flagpole', s * 14, 8, 0, { v: s > 0 ? 1 : 0 });
      G.put('flagpole', s * 18, 8, 0, { v: s > 0 ? 2 : 3 });
    }
    G.house('canopy', 0, 0, 13, 8, 5.6, { sign: 'HALVORSEN PROVING GROUNDS', o: { accent: '#24507a' } });
    G.put('welcome', 24, 22, 0.3, { label: 'HALVORSEN|PROVING GROUNDS' });
    G.fence('chainhigh', [[-14, 0], [-860, 0]], 2.4);
    G.fence('chainhigh', [[14, 0], [800, 0]], 2.4);
    const C = site(c, campus.x, campus.z);
    C.house('office', 6, 26, 84, 22, 15, { sign: 'HALVORSEN', o: { strip: true } });
    C.house('office', 42, -14, 20, 56, 11, { o: { strip: true } });
    C.yard('pavers', 0, 48, 86, 20);
    C.put('fountain', 0, 48);
    for (const x of [-28, -16, 16, 28]) {
      C.tree('birch', x, 52, 0.7);
      C.put('bench', x, 47, 0);
    }
    carPark(site(c, campus.x - 14, campus.z - 34), 88, 70, { full: 0.62, tree: 'oak' });
    drive(site(c, campus.x - 14, campus.z - 34, -Math.PI / 2), 0, 44, 8);
    C.yard('lawn', 0, 72, 90, 24);
    for (let k = 0; k < 9; k++) C.tree('oak', -88 + k * 22, 80, 0.95);
    drive(site(c, campus.x, campus.z + 48, -Math.PI / 2), 0, 43, 8, 'pavers', 80);
    C.put('billboard', 84, 66, 0.4, { v: 2 });
    warehouse(site(c, -10, 640, Math.PI / 2), 'PARTS & LOGISTICS', { w: 74, d: 66, accent: '#24507a' });
    warehouse(site(c, -90, 604, 0), 'TYRE CENTRE', { w: 78, d: 56, accent: '#e0a614' });
    substation(site(c, -150, 700));
    construction(site(c, -92, 690, 0), { w: 60, d: 50, floors: 3 });
    solarFarm(site(c, 655, 0, Math.PI / 2), 28, 5);
    // ------------------------------------------------------------ mock town
    const opts = { set: 3, gap: 0.6, lamp: 'lamp' as const, every: 40, props: ['bin', 'bench', 'newsbox', 'meter', 'hydrant', 'planter', 'aframe'], cars: 0.12 };
    for (const r of [8, 9])
      street(c, r, 0.3, 0.68, { ...opts, pick: (q, k) => ({ style: k % 3 === 1 ? 'flats' : 'shop', w: 11 + q.rnd() * 4, d: 11, h: 8 + q.rnd() * 6, o: { sign: ['CORNER SHOP', 'TEST BANK', 'CAFE 404', 'DUMMY BOOKS', 'IMPACT PIZZA', 'CRUMPLE & SONS'][Math.floor(q.rnd() * 6)] } }) });
    for (const r of [10, 11]) street(c, r, 0.02, 0.98, { ...opts, pick: (q, k) => (k % 4 === 3 ? null : { style: k % 2 ? 'flats' : 'shop', w: 10 + q.rnd() * 5, d: 11, h: 7 + q.rnd() * 8, o: { sign: ['LAB CAFE', 'SAFETY FIRST', 'BELT & CO', 'AIRBAG INN'][Math.floor(q.rnd() * 4)] } }) });
    for (const a of [8, 9]) for (const b of [10, 11]) junction(c, a, b, { lights: true });
    const T = site(c, town.x, town.z);
    T.yard('setts', 0, 0, 74, 80);
    T.put('statue', 0, 0);
    T.circle(0, 0, 9, 0.2);
    for (const [x, z] of [[-26, -26], [26, -26], [-26, 26], [26, 26], [0, -30], [0, 30]] as [number, number][]) T.tree('birch', x, z, 0.8);
    for (let k = 0; k < 10; k++) T.put(T.pick(['bench', 'cafe', 'parasol', 'planter', 'stall']), T.between(-30, 30), T.between(-28, 28), T.rnd() * 6);
    T.put('plate', 118, 0, Math.PI / 2, { v: 2, label: 'URBAN TEST AREA|NO REAL PEOPLE' });
    parkingDeck(site(c, -440, 0, Math.PI / 2), 3);
    // ------------------------------------------------------------ airfield
    const A = site(c, field.x, -640);
    A.yard('asphalt', 0, 0, 1110, 38);
    A.line([[-520, 0], [520, 0]], 0.9, 'white', { dash: [30, 20] });
    for (const z of [-17.4, 17.4]) A.line([[-552, z], [552, z]], 0.8);
    for (const e of [-1, 1]) {
      for (let k = 0; k < 8; k++) A.line([[e * 548, -14 + k * 4], [e * 524, -14 + k * 4]], 1.7);
      A.text(e < 0 ? '09' : '27', e * 506, 0, 12, e < 0 ? -Math.PI / 2 : Math.PI / 2);
      for (const d of [400, 340, 280]) for (const z of [-7, 7]) A.line([[e * d, z], [e * (d - 22), z]], d === 400 ? 4 : 2);
    }
    for (let x = -550; x <= 550; x += 50) for (const z of [-20.5, 20.5]) A.put('rwlight', x, z, 0, { v: 0 });
    A.yard('asphalt', 0, 62, 960, 16);
    A.line([[-478, 62], [478, 62]], 0.3, 'yellow');
    for (const x of [-440, -160, 160, 440]) {
      A.yard('asphalt', x, 36, 18, 40, 0, 0.003);
      A.line([[x, 20], [x, 62]], 0.3, 'yellow');
      A.line([[x - 8, 26], [x + 8, 26]], 0.5, 'yellow');
    }
    A.yard('concrete', 40, 100, 520, 62);
    for (let k = 0; k < 4; k++) A.house('hangar', -150 + k * 56, 146, 48, 32, 12, { color: ['#c9ced2', '#9fb0b8', '#d0c9b4', '#aeb8a8'][k], sign: k === 1 ? 'HALVORSEN AIR' : undefined, o: { open: k === 2 } }, Math.PI);
    A.house('control', 96, 146, 15, 15, 24, { sign: 'TOWER' }, Math.PI);
    A.house('terminal', 160, 146, 66, 20, 9, { sign: 'HALVORSEN FIELD' }, Math.PI);
    A.put('plane', -36, 102, 0.4, { v: 0 });
    A.put('plane', 214, 100, -0.5, { v: 2 });
    for (let k = 0; k < 6; k++) A.put('smallplane', 60 + k * 15, 88, Math.PI * 0.86, { v: k });
    for (const x of [-120, -96]) {
      A.circle(x, 98, 8, 0.4, 'yellow');
      A.text('H', x, 98, 6);
      A.put('heli', x, 98, 0.5, { v: x });
    }
    A.put('windsock', 320, 32, 0.8);
    A.put('radar', 330, 130);
    for (const x of [268, 282]) A.put('tank', x, 150, 0, { s: 0.8 });
    for (let k = 0; k < 5; k++) A.put('mast', -200 + k * 116, 132, Math.PI, { s: 1.3 });
    // Boneyard: airliners without a future, and what fell off them.
    A.yard('dirt', -400, 104, 280, 66);
    for (let k = 0; k < 5; k++) A.put('plane', -512 + k * 52, 104, 0.18, { v: k * 3 + 1 });
    for (let k = 0; k < 22; k++) A.put(A.pick(['wreck', 'barrels', 'tyres', 'crate', 'spools', 'palletload', 'drum4']), A.between(-530, -270), A.pick([134, 136, 75]), A.rnd() * 6);
    // ------------------------------------------------------------ stunt park
    const S = site(c, stunt.x, stunt.z);
    S.yard('asphalt', 0, 0, 430, 240);
    drive(site(c, stunt.x + 130, stunt.z, Math.PI), 0, 120, 12);
    S.text('STUNT PARK', 130, -108, 6, Math.PI);
    // Over the buses.
    const jump = (z: number, len: number, a: number, gap: number, w: number, color: string) => {
      ramp(S.at(-60, z, -Math.PI / 2), 0, 0, len, a, w, 0, color);
      const h = Math.sin(a) * len;
      const L = h / Math.sin(0.26);
      ramp(S.at(-60 + (len * Math.cos(a)) / 2 + gap + (L * Math.cos(0.26)) / 2, z, Math.PI / 2), 0, 0, L, 0.26, w + 5, 0, color);
      return -60 + (len * Math.cos(a)) / 2;
    };
    const x0 = jump(-40, 24, 0.3, 27, 9, '#b5402c');
    for (let k = 0; k < 7; k++) S.put('schoolbus', x0 + 4 + k * 3.2, -40, 0, { v: k });
    const x1 = jump(0, 14, 0.24, 15, 8, '#2f6d9c');
    for (let k = 0; k < 5; k++) S.put('wreck', x1 + 3 + k * 2.4, 0, 0);
    const x2 = jump(40, 36, 0.36, 46, 11, '#c9862a');
    for (let k = 0; k < 5; k++) S.put('container40', x2 + 7 + k * 8, 40, Math.PI / 2, { v: k });
    for (const [z, name] of [[-40, 'BUS JUMP'], [0, 'WRECK HOP'], [40, 'THE BIG ONE']] as [number, string][]) {
      S.put('archway', -168, z, -Math.PI / 2, { label: name });
      S.text(name, -84, z, 1.7, -Math.PI / 2);
      for (const e of [-1, 1]) {
        for (let k = 0; k < 5; k++) S.put('plastic', -160 + k * 2.1, z + e * 6.2, 0, { v: k });
        for (let k = 0; k < 3; k++) S.put('tyres', -76 + k * 1.2, z + e * 7.4);
        S.put('flagpole', -168, z + e * 7, 0, { v: Math.abs(z) / 40 + (e > 0 ? 2 : 0) });
      }
      for (let k = 0; k < 6; k++) S.line([[-190 + k * 18, z - 2.4], [-186 + k * 18, z], [-190 + k * 18, z + 2.4]], 0.6, 'yellow');
      S.line([[-200, z - 5], [-76, z - 5]], 0.2);
      S.line([[-200, z + 5], [-76, z + 5]], 0.2);
    }
    // Grass islands between the lanes and along the south side.
    for (const z of [-20, 20]) for (const [x, w] of [[-116, 76], [34, 46]] as const) {
      S.yard('lawn', x, z, w, 9, 0, 0.02);
      for (let q = -w / 2 + 5; q < w / 2; q += 12) S.put('adboard', x + q, z + 3, 0, { v: Math.round(q) & 7 });
      for (let q = -w / 2 + 5; q < w / 2; q += 12) S.put('adboard', x + q + 4, z - 3, Math.PI, { v: Math.round(q + 3) & 7 });
    }
    S.yard('lawn', -38, 104, 150, 16, 0, 0.02);
    for (let x = -106; x < 34; x += 11) S.tree(S.pick(['birch', 'oak', 'birch']), x, 106 + S.between(-3, 3), 0.7);
    // Gymkhana: a box, a slalom and a garage to stop in.
    for (let k = 0; k < 8; k++) S.put('cone', 62 + k * 9, 104);
    for (const [x, z, t] of [[178, 98, 0], [178, 110, 0], [187, 104, 1]] as const) for (const e of [-1, 0, 1]) S.put('plastic', x + (t ? 0 : e * 2.1), z + (t ? e * 2.1 : 0), (t * Math.PI) / 2, { v: e + 1 });
    S.text('GYMKHANA', 92, 92, 2.6);
    S.line([[58, 98], [168, 98]], 0.25, 'yellow');
    S.line([[58, 111], [168, 111]], 0.25, 'yellow');
    halfPipe(S.at(150, 30, 0), 70, 9, '#4f7f9c');
    S.text('HALF-PIPE', 150, 78, 2.4);
    // Drift circle, giant bowling, and the marks everybody leaves.
    for (const [q, w] of [[17, 0.3], [9, 0.3]] as const) S.circle(88, -58, q, w, 'yellow');
    for (let k = 0; k < 14; k++) S.put(k % 2 ? 'tyres' : 'cone', 88 + Math.cos(k * 0.449) * 2.2, -58 + Math.sin(k * 0.449) * 2.2);
    S.text('DRIFT', 88, -36, 2.6);
    for (const [x, z, q] of [[88, -58, 12.4], [88.6, -57.4, 13.2], [87.2, -58.8, 11.6], [40, -84, 6.5], [40.8, -84.6, 7.1], [20, 82, 6.2], [118, -22, 7.4]] as [number, number, number][]) for (const g of [0, 1.5]) S.circle(x, z, q + g, 0.2, 'black');
    for (let row = 0; row < 4; row++) for (let k = 0; k <= row; k++) S.put('drum', 40 + row * 1.7, 74 + (k - row / 2) * 1.9);
    for (const e of [-1, 1]) S.line([[-60, 74 + e * 4.4], [48, 74 + e * 4.4]], 0.25, 'white');
    S.text('STRIKE', -30, 74, 2, -Math.PI / 2);
    // Container canyon with a deck on top, reached by a ramp.
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) for (let u = 0; u < 2; u++) S.put('container', -170 + k * 6.2, 88 + s * 5.4, 0, { up: u * 2.6, v: k * 3 + u + (s > 0 ? 5 : 0) });
    ramp(S.at(-196, 93.4, -Math.PI / 2), 0, 0, 24, 0.22, 2.44, 0);
    for (let k = 0; k < 9; k++) S.put('tyres', -120 + k * 1.1, 104);
    // Side-roll kickers, seesaw blocks and a wall ride.
    for (const [x, z, r] of [[60, 90, 0.42], [80, 90, -0.42]] as [number, number, number][]) S.c.prop({ kind: 'ramp', cx: S.p(x, z)[0], cz: S.p(x, z)[1], cy: Y - 0.6, sx: 6, sy: 2, sz: 9, roll: r });
    for (let k = 0; k < 9; k++) S.c.prop({ kind: 'bump', cx: S.p(110, 0)[0], cz: S.p(0, 70 + k * 4)[1], cy: Y + 0.06, sx: 7, sy: 0.18, sz: 0.7 });
    for (let k = 0; k < 40; k++) S.put(k % 5 ? 'cone' : 'drum', -205 + (k % 20) * 7, k < 20 ? -74 : -84);
    // Stands behind a wall of tyres, flags on top, a board for the record.
    for (let k = 0; k < 5; k++) {
      S.house('stand', -188 + k * 42, -111, 39, 13, 7.5, { color: ['#b5402c', '#d8d4c8', '#2f6d9c', '#d8d4c8', '#c9862a'][k]! });
      for (const e of [-1, 1]) S.put('flagpole', -188 + k * 42 + e * 20.4, -103.6, 0, { v: k + (e > 0 ? 1 : 0) });
    }
    for (let k = 0; k < 86; k++) S.put('tirewall', -208 + k * 2.4, -98, Math.PI / 2, { v: k >> 1 });
    S.solid(-106, Y + 0.55, -98, 207, 1.3, 1.3, 0, 'tires');
    S.put('scoreboard', 30, -112, 0, { label: 'BUS JUMP|BEST 41.6 M' });
    // Paddock: show trucks, tents and visitors' cars.
    S.yard('concrete', 184, -76, 54, 76);
    S.parking(184, -106, 18, { full: 0.75, turn: Math.PI });
    for (const [k, x] of [164, 172].entries()) {
      S.put('trailer', x, -62, 0, { v: k + 2 });
      S.put('rig', x, -72.6, 0, { v: k });
    }
    for (let k = 0; k < 3; k++) S.put('marquee', 184 + k * 10, -68, 0, { v: k + 1 });
    for (let k = 0; k < 9; k++) S.put(S.pick(['tyres', 'barrels', 'crate', 'pallet', 'cone']), S.between(180, 206), S.pick([-58, -80]), S.rnd() * 6);
    S.put('camper', 200, -48, 1.2);
    for (let k = 0; k < 20; k++) S.put('adboard', -110 + k * 7.4, 95.4, Math.PI, { v: k });
    for (let k = 0; k < 10; k++) S.put('flagpole', -205 + k * 45, 117, 0, { v: k });
    for (const [x, z] of [[-212, -116], [212, -116], [-212, 116], [212, 116], [0, 116], [0, -116]] as [number, number][]) S.put('mast', x, z, Math.atan2(-x, -z), { s: 1.2 });
    S.put('portacabin', 56, -112, 0);
    S.put('marquee', 72, -110, 1.57, { v: 3 });
    // ------------------------------------------------------------ off-road course
    const F = site(c, 480, 600);
    for (let k = 0; k < 9; k++) c.prop({ kind: 'log', cx: 470 + k * 6, cz: 560, sx: 8, sy: 0.45 + (k % 3) * 0.12, sz: 0.5, yaw: Math.PI / 2 + 0.05 * (k % 3), cy: c.ground(470 + k * 6, 560) + 0.12 });
    for (let k = 0; k < 46; k++) F.put('boulder', F.between(88, 128), F.between(-50, 0), F.rnd() * 6, { s: F.between(0.3, 0.75) });
    for (let k = 0; k < 7; k++) F.put('rock', F.between(-124, 200), F.pick([-88, 128]), F.rnd() * 6, { s: F.between(0.7, 1.2), tint: 'pale' });
    for (const [x, z, t] of [[-90, -78, 'MOGULS'], [10, -84, 'WHOOPS'], [108, -58, 'ROCK GARDEN'], [40, 0, 'THE BOWL'], [120, -4, 'DEEP WATER']] as [number, number, string][]) F.put('plate', x, z, Math.PI, { v: 3, label: t });
    const W = site(c, 330, 520, Math.PI);
    W.yard('gravel', 0, 0, 56, 38);
    W.house('hall', 10, -10, 24, 12, 5.6, { sign: 'OFF-ROAD CENTRE', wall: 'clad', color: '#5f7a64', o: { gable: true } });
    W.parking(-6, 8, 12, { full: 0.5 });
    drive(W, 0, 19, 7, 'gravel', 60);
    for (let k = 0; k < 8; k++) W.put(W.pick(['tyres', 'barrels', 'drum', 'spools']), -24 + k * 2, -14);
    // ------------------------------------------------------------ outside the fence
    farm(site(c, -420, 862, Math.PI), { crops: 0 });
    farm(site(c, 480, 866, Math.PI), { crops: 0 });
    for (const [x, w, k] of [[-760, 220, 'crop'], [-190, 200, 'field'], [250, 210, 'crop'], [740, 200, 'field']] as [number, number, 'crop' | 'field'][]) O.yard(k, x, 864, w, 54);
    powerLine(c, [[-890, 790], [-200, 786], [30, 786]], 46, 'powerpole');
    powerLine(c, [[90, 786], [890, 806]], 46, 'powerpole');
    for (const [x, z] of [[-600, -850], [-300, -862], [30, -846], [330, -864], [-866, -330], [-868, 60], [-862, 420]] as [number, number][]) O.put('turbine', x, z, 0.5);
    O.put('radiomast', 706, -742);
    O.put('gazebo', 672, -738);
    signAt(c, 7, 0.4, 1, 'guide', '#HALVORSEN|Proving Grounds~400 m');
    signAt(c, 7, 0.62, -1, 'guide', '#HALVORSEN|Proving Grounds~400 m');
    signAt(c, 4, 0.06, 1, 'sign', 'limit:20');
    signAt(c, 4, 0.12, 1, 'guide', 'Crash lab~600 m|Drag strip~500 m|Airfield~2 km');
    signAt(c, 5, 0.6, 1, 'guide', '#Airfield|Runway 09/27');
    signAt(c, 5, 0.08, 1, 'guide', '#Stunt park');
    signAt(c, 6, 0.3, 1, 'guide', '#Off-road|Hill climb');
    signAt(c, 3, 0.02, 1, 'sign', 'warn:hill');
    lineUp(c, 5, 0.02, 0.97, 64, 1.6, 'lamp2', { sides: [1], face: 'road' });
    lineUp(c, 4, 0.02, 0.3, 40, 1.2, 'lamp', { face: 'road' });
    fenceAlong(c, 5, 0.3, 0.55, 1, 9, 'chain');
    scatter(c, 'boulder', 60, (x, z, h) => h > 40 || (x > 300 && z > 480), { tint: 'pale' });
  },
  spawns: [
    { name: 'Crash pad', x: 0, z: 60, yaw: 0 },
    { name: 'Oval start', x: 0, z: 0, yaw: 0, road: 0, at: 0.02 },
    { name: 'Drag strip', x: -322, z: 285, yaw: -Math.PI / 2 },
    { name: 'Handling circuit', x: 0, z: 0, yaw: 0, road: 1, at: 0.05 },
    { name: 'Hill climb', x: 0, z: 0, yaw: 0, road: 3, at: 0.004 },
    { name: 'Runway 09', x: -770, z: -640, yaw: -Math.PI / 2 },
    { name: 'Stunt park', x: -700, z: 640, yaw: -Math.PI / 2 },
    { name: 'Mock town', x: 0, z: 0, yaw: 0, road: 8, at: 0.04 },
    { name: 'Main gate', x: 0, z: 0, yaw: 0, road: 4, at: 0.03 },
  ],
};
