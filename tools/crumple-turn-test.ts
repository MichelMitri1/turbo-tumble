/**
 * What a player feels, keys only: how fast the car turns at each speed, whether it still turns on the
 * brakes, and how firmly the wheels sit in the body. npx tsx tools/crumple-turn-test.ts [car,…]
 */
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { CARS, type CarSpec } from '../client/src/crumple/sim/specs';

const only = process.argv[2]?.split(',');
const hf = new Heightfield(1500, 4);
hf.surf.fill(4);
const F = 1 / 60;
const bad: string[] = [];
const car = (spec: CarSpec, kmh: number, box?: number[]) => {
  const st = new Statics();
  if (box) st.addBox(box[0]!, 1.2, box[1]!, box[2]!, 2.4, 1.2);
  st.finalize();
  const w = new PhysicsWorld(hf, st);
  const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
  w.add(v);
  v.place(0, 0.02, 0, 0);
  for (let i = 0; i < 40; i++) w.step(F);
  v.launch(kmh / 3.6);
  return { w, v };
};
const deg = 180 / Math.PI;
const heading = (v: Vehicle) => Math.atan2(v.frame.fx, -v.frame.fz);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
for (const spec of CARS) {
  if (only && !only.includes(spec.id)) continue;
  const turn: string[] = [],
    brake: string[] = [];
  for (const kmh of [30, 60, 100, 150, 200]) {
    if (kmh > spec.vmax * 0.95) continue;
    for (const mode of ['gas', 'brake']) {
      const { w, v } = car(spec, kmh);
      for (let i = 0; i < 12; i++) { v.ctl.throttle = 0.4; w.step(F); }
      const h0 = heading(v);
      v.ctl.steer = 1;
      let first = 0,
        slide = 0;
      for (let i = 0; i < 60; i++) {
        v.ctl.throttle = mode === 'gas' && v.fwdSpeed * 3.6 < kmh ? 1 : 0;
        v.ctl.brake = mode === 'brake' ? 1 : 0;
        w.step(F);
        if (i === 17) first = wrap(heading(v) - h0) * deg;
        const r = v.st.refs.rear[1]! * 3, f = v.frame;
        slide = Math.max(slide, Math.abs(Math.atan2(v.vel[r]! * f.rx + v.vel[r + 2]! * f.rz, Math.max(3, v.vel[r]! * f.fx + v.vel[r + 2]! * f.fz))) * deg);
      }
      const sporty = ['aurelia', 'kestrel', 'vantor'].includes(spec.id);
      const all = wrap(heading(v) - h0) * deg;
      if (kmh === 100 && first < (sporty ? 12 : 9)) bad.push(`${spec.id}: slow to answer at 100 (${mode})`);
      if (kmh === 100 && all < (mode === 'gas' ? (sporty ? 50 : 38) : sporty ? 50 : 32)) bad.push(`${spec.id}: barely turns at 100 (${mode}, ${all.toFixed(0)}°)`);
      if (kmh === 150 && all < (sporty ? 36 : 26)) bad.push(`${spec.id}: barely turns at 150 (${mode}, ${all.toFixed(0)}°)`);
      if (slide > 24) bad.push(`${spec.id}: tail comes round at ${kmh} (${mode}, ${slide.toFixed(0)}°)`);
      (mode === 'gas' ? turn : brake).push(`${kmh}: ${first.toFixed(0)}/${(wrap(heading(v) - h0) * deg).toFixed(0)}° tail ${slide.toFixed(0)}${mode === 'brake' ? ` →${(v.fwdSpeed * 3.6).toFixed(0)}` : ''}`);
    }
  }
  console.log(`${spec.id.padEnd(9)} turned after 0.3 s / 1 s, key held   ${turn.join('  ')}`);
  console.log(`          the same on full brakes             ${brake.join('  ')}`);
  // Wheels against the body: offset from where they belong, along and across the car.
  const out: string[] = [];
  for (const [name, kmh, box] of [['swerve', 110, undefined], ['wall', 50, [0, -14, 20]], ['wall', 90, [0, -14, 20]], ['corner', 60, [-0.95, -14, 1.1]]] as [string, number, number[] | undefined][]) {
    const { w, v } = car(spec, kmh, box);
    const local = (k: number) => {
      const f = v.frame, o = k * 3, x = v.pos[o]! - f.ox, y = v.pos[o + 1]! - f.oy, z = v.pos[o + 2]! - f.oz;
      return [x * f.rx + y * f.ry + z * f.rz, x * f.ux + y * f.uy + z * f.uz, -(x * f.fx + y * f.fy + z * f.fz)];
    };
    const far = [0, 0, 0, 0];
    let late = 0, bob = 0, hit = -1;
    // Against the mounts in the floor, so a floor pushed back by the crash does not count.
    const seat = (q: (typeof v.wheels)[number]) => {
      const h = local(q.hub), a = local(v.ba[q.arms[0]]!), b = local(v.ba[q.arms[1]]!);
      // Along and across the floor right there: a nose bent a few degrees by a hit on one corner takes
      // both its wheels round with it, and they still sit where they belong in it.
      const x = h[0]! - (a[0]! + b[0]!) / 2, z = h[2]! - (a[2]! + b[2]!) / 2;
      const lx = b[0]! - a[0]!, lz = b[2]! - a[2]!, l = Math.hypot(lx, lz) || 1;
      return [(x * lz - z * lx) / l, h[1]!, (x * lx + z * lz) / l, x, z];
    };
    const rest2 = v.wheels.map(seat);
    const last = rest2.map((q) => q.slice());
    for (let i = 0; i < 720; i++) {
      if (!box) { v.ctl.steer = Math.floor(i / 100) % 2 ? 1 : -1; v.ctl.throttle = 0.5; }
      w.step(1 / 240);
      if (hit < 0 && v.damage > 300) hit = i;
      v.wheels.forEach((q, k) => {
        if (q.detached) return;
        const p = seat(q);
        far[k] = Math.max(far[k]!, Math.hypot(p[0]! - rest2[k]![0]!, p[2]! - rest2[k]![2]!));
        if (box && hit >= 0 && i > hit + 60) {
          late += Math.hypot(p[3]! - last[k]![3]!, p[4]! - last[k]![4]!); // shaking, as seen against the body
          bob += Math.abs(p[1]! - last[k]![1]!);
        }
        last[k] = p;
      });
    }
    // A wheel that a post tore off is not a loose one.
    const most = Math.max(...far.filter((_, k) => !v.wheels[k]!.detached));
    if (most > 0.1 || late * 0.25 > 0.085) bad.push(`${spec.id}: wheels sit loose (${name} ${kmh})`);
    out.push(`${name} ${kmh}: out of place ${(most * 100).toFixed(1)} cm${box ? `, then swings ${(late * 25).toFixed(1)} cm, up and down ${(bob * 25).toFixed(0)} cm` : ''}, ${v.wheels.filter((q) => !q.detached).length} on`);
  }
  console.log(`          wheels: ${out.join(' | ')}`);
}
console.log(bad.length ? `FAIL\n${bad.join('\n')}` : 'PASS: turns, turns on the brakes, and the wheels stay put');
process.exit(bad.length ? 1 : 0);
