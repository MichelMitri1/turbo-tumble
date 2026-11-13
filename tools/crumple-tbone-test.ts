// Headless car-vs-car T-bone energy audit: npx tsx tools/crumple-tbone-test.ts [kmh...]
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { carById } from '../client/src/crumple/sim/specs';

const pairs: [string, string][] = [['meridian', 'kestrel'], ['vantor', 'atlas'], ['ridgeback', 'meridian'], ['porter', 'vantor']];
const speeds = process.argv.slice(2).map(Number);
for (const kmh of speeds.length ? speeds : [50, 75, 110]) for (const [a, b] of pairs) for (const off of [0, 0.7, -1.3]) {
  const hf = new Heightfield(256, 2);
  hf.surf.fill(4);
  const st = new Statics();
  st.finalize();
  const w = new PhysicsWorld(hf, st);
  const sa = carById(a), sb = carById(b);
  const A = new Vehicle(sa, buildStructure(sa, procShape(sa.shape!)));
  const B = new Vehicle(sb, buildStructure(sb, procShape(sb.shape!)));
  A.place(off, 0.05, 12, 0);
  B.place(0, 0.05, 0, Math.PI / 2);
  w.add(A);
  w.add(B);
  for (let f = 0; f < 60; f++) w.step(1 / 60);
  A.launch(kmh / 3.6);
  const mA = A.mass.reduce((s, m) => s + m, 0);
  const ke = 0.5 * mA * (kmh / 3.6) ** 2;
  let vmax = 0;
  for (let f = 0; f < 240; f++) {
    w.step(1 / 60);
    for (const v of [A, B]) for (let i = 0; i < v.n; i++) vmax = Math.max(vmax, Math.hypot(v.vel[i * 3]!, v.vel[i * 3 + 1]!, v.vel[i * 3 + 2]!));
  }
  const dmg = (A.damage + B.damage) / 1000;
  const bad = dmg > (ke / 1000) * 1.05 || A.broken() || B.broken() || vmax > kmh / 3.6 * 3;
  console.log(`${bad ? 'BAD ' : 'ok  '}${kmh}km/h ${a}->${b} off ${off}: KE ${(ke / 1000).toFixed(0)} kJ, absorbed ${dmg.toFixed(0)} kJ (${A.brokenBeams}/${B.brokenBeams} beams), node vmax ${vmax.toFixed(1)} m/s`);
}
