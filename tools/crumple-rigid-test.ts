/**
 * Does a crash look like bent steel or like jelly? npx tsx tools/crumple-rigid-test.ts [car,…]
 *
 * Follows every node in the car's own frame through five crashes and prints how much shorter the car
 * gets, how far the cabin and the far end are pushed out of shape, how long the body keeps moving,
 * how far nodes still swing to and fro after 0.25 s, and how much springs back.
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
let bad = 0;
const hf = new Heightfield(256, 2);
hf.surf.fill(4);
for (const spec of CARS) {
  if (only && !only.includes(spec.id)) continue;
  for (const [name, kmh, x, wide] of [['wall', 25, 0, 20], ['wall', 60, 0, 20], ['wall', 110, 0, 20], ['half', 80, -10.2, 20], ['pole', 60, 0, 0.4]] as [string, number, number, number][]) {
    const st = new Statics();
    st.addBox(x, 1.5, -12, wide, 3, name === 'pole' ? 0.4 : 2);
    st.finalize();
    const w = new PhysicsWorld(hf, st);
    const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
    w.add(v);
    v.place(0, 0.02, 0, 0);
    for (let i = 0; i < 40; i++) w.step(1 / 60);
    v.launch(kmh / 3.6);
    const n = v.n;
    const snap = () => {
      const f = v.frame,
        q = new Float64Array(n * 3);
      for (let k = 0; k < n; k++) {
        const dx = v.pos[k * 3]! - f.ox,
          dy = v.pos[k * 3 + 1]! - f.oy,
          dz = v.pos[k * 3 + 2]! - f.oz;
        q[k * 3] = dx * f.rx + dy * f.ry + dz * f.rz;
        q[k * 3 + 1] = dx * f.ux + dy * f.uy + dz * f.uz;
        q[k * 3 + 2] = -(dx * f.fx + dy * f.fy + dz * f.fz);
      }
      return q;
    };
    const rest = snap();
    const snaps: Float64Array[] = [];
    let hit = -1;
    for (let i = 0; i < 1100 && (hit < 0 || i < hit + 360); i++) {
      w.step(1 / 240);
      if (hit < 0 && v.damage > 200) hit = i;
      if (hit >= 0) snaps.push(snap());
    }
    if (snaps.length < 70) { console.log(`${spec.id} ${name} ${kmh}: no damage`); continue; }
    const last = snaps[snaps.length - 1]!;
    const off = (a: Float64Array, b: Float64Array, k: number) => Math.hypot(a[k * 3]! - b[k * 3]!, a[k * 3 + 1]! - b[k * 3 + 1]!, a[k * 3 + 2]! - b[k * 3 + 2]!);
    const body = [...Array(n).keys()].filter((k) => !v.hubFlag[k]);
    const cabin = body.filter((k) => rest[k * 3 + 2]! > spec.frontAxle + 0.55 && rest[k * 3 + 2]! < spec.rearAxle - 0.2);
    const tail = body.filter((k) => rest[k * 3 + 2]! > spec.rearAxle);
    const mean = (g: number[], f: (k: number) => number) => g.reduce((s, k) => s + f(k), 0) / g.length;
    // Moving on: mean distance to the final shape over 12 mm.
    let settle = snaps.length - 1;
    while (settle > 0 && mean(body, (k) => off(snaps[settle]!, last, k)) < 0.012) settle--;
    const late = snaps.slice(60);
    const swing = mean(body, (k) => late.reduce((s, q, i) => (i ? s + off(q, late[i - 1]!, k) : 0), 0));
    const most = Math.max(...snaps.slice(0, 200).map((q) => mean(body, (k) => off(q, rest, k))));
    const len = (q: Float64Array) => Math.max(...body.map((k) => q[k * 3 + 2]!)) - Math.min(...body.map((k) => q[k * 3 + 2]!));
    const shift = mean(cabin, (k) => off(last, rest, k));
    const soft = swing > (name === 'half' ? 0.2 : 0.12) || shift > (kmh > 70 ? 0.13 : 0.03);
    if (soft) bad++;
    const cm = (m: number) => (m * 100).toFixed(1).padStart(5);
    console.log(`${spec.id.padEnd(9)} ${name} ${String(kmh).padStart(3)}: ${cm(len(rest) - len(last))} cm shorter | cabin ${cm(mean(cabin, (k) => off(last, rest, k)))} worst ${cm(Math.max(...cabin.map((k) => off(last, rest, k))))} | tail ${cm(mean(tail, (k) => off(last, rest, k)))} | moving for ${((settle / 240) * 1000).toFixed(0).padStart(4)} ms | swing ${cm(swing)} | springs back ${cm(most - mean(body, (k) => off(last, rest, k)))} | ${(v.damage / 1000).toFixed(0)} kJ${soft ? '  <-- SOFT' : ''}`);
  }
}
console.log(bad ? `BAD ${bad} crashes look like jelly` : 'ok: crashes bend the car and leave it still');
process.exit(bad ? 1 : 0);
