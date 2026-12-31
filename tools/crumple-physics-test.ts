// Headless physics checks for Crumple Zone: npx tsx tools/crumple-physics-test.ts [car]
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure, TUNE } from '../client/src/crumple/sim/structure';
if (process.env.YS) TUNE.yieldScale = Number(process.env.YS);
if (process.env.HD) TUNE.harden = Number(process.env.HD);
if (process.env.DP) TUNE.damp = Number(process.env.DP);
import { procShape } from '../client/src/crumple/sim/shape';
import { carById } from '../client/src/crumple/sim/specs';

const id = process.argv[2] ?? 'meridian';
const spec = carById(id === 'aurelia' ? 'meridian' : id);
const hf = new Heightfield(256, 2);
hf.surf.fill(4);
const statics = new Statics();
statics.addBox(0, 1.5, -230, 20, 3, 2); // wall ahead
statics.finalize();
const world = new PhysicsWorld(hf, statics);
const st = buildStructure(spec, procShape(spec.shape));
console.log(spec.name, 'nodes', st.nodes.length, 'beams', st.beams.length, 'hull tris', st.hull.length / 3);
const v = new Vehicle(spec, st);
v.place(0, 0.02, 0, 0);
world.add(v);
const c = new Float64Array(6);
const crush = () => {
  let zmin = 1e9, zmax = -1e9;
  for (let i = 0; i < v.n; i++) { if (v.hubFlag[i]) continue; const z = v.pos[i * 3 + 2]!; zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
  return (spec.shape.zR - spec.shape.zF - 0.08) - (zmax - zmin);
};
const log = (t: number, label = '') => {
  v.centre(c);
  const w = v.wheels;
  console.log(`${t.toFixed(1)}s ${label} pos=(${c[0]!.toFixed(2)},${c[1]!.toFixed(2)},${c[2]!.toFixed(2)}) v=${(v.fwdSpeed * 3.6).toFixed(1)}km/h rpm=${v.rpm.toFixed(0)} g=${v.gear} load=${w.map((x) => (x.load / 1000).toFixed(1)).join('/')} dmg=${(v.damage / 1000).toFixed(1)}kJ broken=${v.brokenBeams} crush=${crush().toFixed(2)} up=${v.frame.uy.toFixed(2)}`);
};
let t = 0;
const run = (secs: number, label: string, every = 1) => {
  const frames = Math.round(secs * 60);
  for (let f = 0; f < frames; f++) {
    world.step(1 / 60);
    t += 1 / 60;
    if (f % Math.round(every * 60) === 0) log(t, label);
  }
};
run(2, 'settle');
v.ctl.throttle = 1;
run(10, 'accel');
console.log('0-100 check above');
v.ctl.throttle = 0;
v.ctl.brake = 1;
run(3, 'brake');
v.ctl.brake = 0;
v.ctl.brake = 0;
v.ctl.throttle = 0.5;
v.ctl.steer = 0.6;
run(5, 'turn');
v.ctl.steer = 0;
v.ctl.throttle = 0;
// Crash test: 50 km/h into a wall.
v.repair();
v.place(0, 0.02, -212, 0);
run(1, 'reset');
v.launch(50 / 3.6);
run(2.5, 'crash', 0.5);
// 100 km/h
v.repair();
v.place(0, 0.02, -190, 0);
run(1, 'reset');
v.launch(100 / 3.6);
run(2.5, 'crash100', 0.25);
// 100 km/h into a wall: most of the energy goes into the front, the cabin stays, nothing explodes.
const kJ = v.damage / 1000,
  ke = (0.5 * spec.mass * (100 / 3.6) ** 2) / 1000;
const sane = !v.broken() && crush() > 0.35 && crush() < 1.2 && kJ > ke * 0.35 && kJ < ke * 1.05 && v.frame.uy > 0.95;
console.log(`${sane ? 'PASS' : 'FAIL'} 100 km/h wall: ${kJ.toFixed(0)} of ${ke.toFixed(0)} kJ absorbed, ${crush().toFixed(2)} m shorter`);
if (!sane) process.exitCode = 1;
console.log('steps/frame', world.lastSteps, 'ms', world.stepMs.toFixed(2));
