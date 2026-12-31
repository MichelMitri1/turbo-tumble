/**
 * When do wheels come off? npx tsx tools/crumple-wheel-test.ts [car,car]
 * Each car hits a narrow concrete post with its front left corner, and a wall square on, at rising
 * speeds. City speeds must leave all four wheels on (a heavy car or a low sports car may lose the wheel
 * it hits a post with at 64, as in small-overlap crash tests); a motorway-speed corner hit must cost one.
 */
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { structureOf } from '../client/src/crumple/race/session';
import { CARS, carById } from '../client/src/crumple/sim/specs';

const hf = new Heightfield(128, 2);
hf.surf.fill(4);
let bad = 0;
for (const id of (process.argv[2] ?? CARS.map((c) => c.id).join(',')).split(',')) {
  const spec = carById(id);
  const row: string[] = [];
  for (const [kind, w, at] of [['corner', 1.1, -0.95], ['wall', 8, 0]] as const)
    for (const kmh of [40, 64, 100, 150]) {
      const st = new Statics();
      st.addBox(at, 0.6, -12, w, 2.4, 1.2, 0);
      st.finalize();
      const world = new PhysicsWorld(hf, st);
      const v = new Vehicle(spec, structureOf(spec));
      world.add(v);
      v.place(0, 0.02, 0, 0);
      world.substeps(1000);
      v.launch(kmh / 3.6);
      world.substeps(2000 * 3);
      v.computeFrame();
      const off = v.wheels.map((q) => +q.detached).join('');
      const n = v.wheels.filter((q) => q.detached).length;
      const far = Math.max(0, ...v.wheels.map((q) => (q.detached ? Math.hypot(v.pos[q.hub * 3]! - v.frame.ox, v.pos[q.hub * 3 + 2]! - v.frame.oz) : 0)));
      row.push(`${kind} ${kmh}: ${off}${n ? ` ${far.toFixed(0)}m` : ''}`);
      const ok = !v.broken() && (kmh > 64 || n === 0 || (kind === 'corner' && kmh === 64 && n === 1 && (spec.mass > 1900 || Math.max(...spec.shape.top.map((q) => q[1]!)) < 1.35))) && (kind !== 'corner' || kmh < 100 || n >= 1) && n <= 2;
      if (!ok) {
        bad++;
        row[row.length - 1] += ' <-- FAIL';
      }
    }
  console.log(id.padEnd(10), row.join('  '));
}
console.log(bad ? `FAILED (${bad})` : 'PASS');
process.exit(bad ? 1 : 0);
