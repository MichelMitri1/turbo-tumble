/**
 * Does a crash have weight? npx tsx tools/crumple-weight-test.ts [car,…]
 *
 * Against what real cars do: how fast one comes back off a wall (about a tenth of the impact speed),
 * how much it crumples, how high it bounces off its roof, whether sliding sideways into a curb trips
 * it, and how a rollover goes on (it keeps rolling, stays low, and slows at 0.35 to 0.6 g).
 * T_<name>=<value> overrides a TUNE constant.
 */
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure, TUNE } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { CARS } from '../client/src/crumple/sim/specs';

for (const [k, val] of Object.entries(process.env)) if (k.startsWith('T_')) (TUNE as Record<string, number>)[k.slice(2)] = Number(val);
const only = process.argv[2]?.split(',');
const hf = new Heightfield(512, 2);
hf.surf.fill(4);
const DT = 1 / 60;
const c = new Float64Array(6),
  M = new Float64Array(9);
let bad = 0;
/** Turn the whole car about its length and set it moving. */
function throwIt(v: Vehicle, tilt: number, lift: number, side: number, spin: number): void {
  const a = (tilt * Math.PI) / 180;
  v.centre(c);
  const [x, y] = [c[0]!, c[1]!];
  let low = 1e9;
  for (let i = 0; i < v.n; i++) {
    const p = v.pos[i * 3]! - x,
      q = v.pos[i * 3 + 1]! - y;
    v.pos[i * 3] = x + p * Math.cos(a) + q * Math.sin(a);
    v.pos[i * 3 + 1] = y - p * Math.sin(a) + q * Math.cos(a);
    low = Math.min(low, v.pos[i * 3 + 1]! - (v.hubFlag[i] ? v.spec.wheelR : 0));
  }
  for (let i = 0; i < v.n; i++) {
    v.pos[i * 3 + 1]! += lift - low;
    v.vel[i * 3] = side + spin * (v.pos[i * 3 + 1]! - (y + lift - low));
    v.vel[i * 3 + 1] = -spin * (v.pos[i * 3]! - x);
    v.vel[i * 3 + 2] = 0;
  }
  v.computeFrame();
}
/** Follow a tumbling car until it lies still. */
function tumble(w: PhysicsWorld, v: Vehicle, side: number) {
  let turned = 0,
    top = 0,
    air = 0,
    t = 0,
    still = 0,
    rate = 0;
  v.centre(c);
  const x0 = c[0]!;
  for (; t < 12; t += DT) {
    w.step(DT);
    v.motion(M);
    const d = M[6]! * v.frame.fx + M[7]! * v.frame.fy + M[8]! * v.frame.fz;
    turned += d * DT;
    rate = Math.max(rate, Math.abs(d));
    v.centre(c);
    top = Math.max(top, c[1]!);
    let low = 1e9;
    for (let i = 0; i < v.n; i++) low = Math.min(low, v.pos[i * 3 + 1]! - (v.hubFlag[i] ? v.spec.wheelR : 0));
    if (low > 0.04) air += DT;
    // At rest, and not just balancing on its side for a moment.
    still = Math.hypot(c[3]!, c[4]!, c[5]!) < 0.4 && Math.abs(d) < 0.2 ? still + DT : 0;
    if (still > 0.7) break;
  }
  const far = c[0]! - x0;
  return { rolls: Math.abs(turned) / (2 * Math.PI), top, air, t, far, rate: rate * 57.3, g: (side * side) / (2 * Math.max(1, Math.abs(far)) * 9.81), kJ: v.damage / 1000 };
}
for (const spec of CARS) {
  if (only && !only.includes(spec.id)) continue;
  const shape = buildStructure(spec, procShape(spec.shape));
  const make = (st: Statics) => {
    st.finalize();
    const w = new PhysicsWorld(hf, st);
    const v = new Vehicle(spec, shape);
    w.add(v);
    v.place(0, 0.02, 0, 0);
    for (let i = 0; i < 30; i++) w.step(DT);
    return { w, v };
  };
  const say = (name: string, text: string, no: string[]) => {
    if (no.length) bad++;
    console.log(`${no.length ? 'FAIL' : 'ok  '} ${spec.id.padEnd(10)} ${name.padEnd(16)} ${text}${no.length ? `   ← ${no.join(', ')}` : ''}`);
  };
  const tall = spec.id === 'atlas' || spec.id === 'porter';
  for (const kmh of [40, 64, 100]) {
    const st = new Statics();
    st.addBox(0, 1.5, -12, 20, 3, 2);
    const { w, v } = make(st);
    v.launch(kmh / 3.6);
    let back = 0,
      nose = 0,
      g = 0;
    const mark = v.st.refs.rear[0]! * 3;
    const z0 = v.pos[mark + 2]!;
    let first = NaN,
      pv = -kmh / 3.6;
    for (let i = 0; i < 120; i++) {
      w.step(1 / 120);
      v.centre(c);
      back = Math.max(back, c[5]!);
      if (Number.isNaN(first) && v.damage > 500) first = v.pos[mark + 2]!;
      if (!Number.isNaN(first)) nose = Math.max(nose, first - v.pos[mark + 2]!);
      g = Math.max(g, ((c[5]! - pv) * 120) / 9.81);
      pv = c[5]!;
    }
    void z0;
    const e = back / (kmh / 3.6);
    const no: string[] = [];
    if (e > { 40: 0.24, 64: 0.22, 100: spec.mass > 2800 ? 0.21 : 0.19 }[kmh]!) no.push('bounces off');
    say(`wall ${kmh} km/h`, `comes back at ${(back * 3.6).toFixed(1)} km/h (${(e * 100).toFixed(0)} %), crushed ${(nose * 100).toFixed(0)} cm, at most ${g.toFixed(0)} g, ${(v.damage / 1000).toFixed(0)} kJ`, no);
  }
  {
    const { w, v } = make(new Statics());
    throwIt(v, 180, 1, 0, 0);
    let hit = false,
      up = 0;
    for (let i = 0; i < 240; i++) {
      w.step(1 / 120);
      v.centre(c);
      if (c[4]! > -0.5) hit = true;
      if (hit) up = Math.max(up, c[4]!);
    }
    const cm = ((up * up) / 2 / 9.81) * 100;
    say('drop on roof 1 m', `bounces ${cm.toFixed(0)} cm`, cm > 16 ? ['bounces'] : []);
  }
  // The lower and wider a car, the more it takes: at 60 those get up on their side and fall back.
  const height = Math.max(...spec.shape.top.map((q) => q[1]!));
  const fast = height < 1.25 && spec.mass > 2100 ? 100 : spec.id === 'kestrel' || height < 1.4 ? 85 : height < 1.5 ? 75 : 60;
  for (const kmh of [35, fast]) {
    const st = new Statics();
    st.addBox(6, 0.1, 0, 1.5, 0.2, 30);
    const { w, v } = make(st);
    throwIt(v, 0, 0.01, kmh / 3.6, 0);
    const r = tumble(w, v, kmh / 3.6);
    say(`curb ${kmh} km/h`, `${r.rolls.toFixed(2)} rolls, centre up to ${r.top.toFixed(2)} m, in the air ${r.air.toFixed(2)} s, still after ${r.t.toFixed(1)} s and ${r.far.toFixed(0)} m`, kmh === fast && r.rolls < 0.2 ? ['does not trip'] : []);
  }
  for (const kmh of [50, 80, 110]) {
    const { w, v } = make(new Statics());
    // As on a test sled: leaning 23° into the slide and turning over at the rate of a wheel that size.
    throwIt(v, 23, 0.2, kmh / 3.6, kmh / 3.6 / 3.2);
    const r = tumble(w, v, kmh / 3.6);
    const want = { 50: 0.7, 80: 1.4, 110: 0.8 }[kmh]! * (tall ? 0.8 : 1);
    const no: string[] = [];
    if (r.rolls < want) no.push(`stops rolling (${want.toFixed(1)} wanted)`);
    if (r.air > r.t * 0.74 || r.top > { 50: 3.6, 80: 5, 110: 6.3 }[kmh]!) no.push('floats');
    if (r.g < 0.25 || r.g > 0.75) no.push('wrong slowing');
    say(`roll ${kmh} km/h`, `${r.rolls.toFixed(2)} rolls, up to ${r.rate.toFixed(0)}°/s, centre up to ${r.top.toFixed(2)} m, in the air ${r.air.toFixed(2)} of ${r.t.toFixed(1)} s, ${r.far.toFixed(0)} m (${r.g.toFixed(2)} g), ${r.kJ.toFixed(0)} kJ`, no);
  }
}
process.exit(bad ? 1 : 0);
