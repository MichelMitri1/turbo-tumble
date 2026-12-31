/**
 * Guard rails against every car, at 60 to 220 km/h and 10 to 45 degrees.
 *
 *   npx tsx tools/crumple-rail-test.ts [car,…]
 *
 * A rail is 90 cm high and narrower than the gaps between a car's nodes. A car may climb it, rest on
 * it or go over ("over"), but must not end up with the rail inside its body. Prints how many low nodes
 * are left on the wrong side (one, a bent corner, is let pass) and complains if the rail speeds a car up.
 */
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { CARS } from '../client/src/crumple/sim/specs';
import { buildMap } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';

const only = process.argv[2]?.split(',');
const hf = new Heightfield(256, 2);
hf.surf.fill(4);
let bad = 0;
/** The fastest node, torn-off parts included. */
const fastest = (v: Vehicle) => {
  let m = 0;
  for (let n = 0; n < v.n; n++) m = Math.max(m, Math.hypot(v.vel[n * 3]!, v.vel[n * 3 + 1]!, v.vel[n * 3 + 2]!));
  return m;
};
const map = buildMap(MAPS[0]!);
const oval = map.roads.find((q) => q.def.circuit === 'speedbowl')!;
for (const spec of CARS) {
  if (!spec.shape || (only && !only.includes(spec.id))) continue;
  const cells: string[] = [];
  for (const kmh of [60, 100, 150, 220])
    for (const deg of [10, 25, 45]) {
      // The rail runs along z at x = 0, in pieces like the ones on the maps. The car comes from x < 0.
      const st = new Statics();
      for (let z = -200; z < 60; z += 4) st.addBox(0, 0.45, z, 0.3, 0.9, 4.2, 0, 0, 0, 'rail', 0.4);
      st.finalize();
      const w = new PhysicsWorld(hf, st);
      const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
      w.add(v);
      const a = (deg * Math.PI) / 180;
      v.place(-4 - 6 * Math.sin(a), 0.02, 20, -a);
      for (let i = 0; i < 20; i++) w.step(1 / 60);
      v.launch(kmh / 3.6);
      let peak = 0;
      let loose = 0;
      for (let i = 0; i < 480; i++) {
        w.step(1 / 60);
        peak = Math.max(peak, v.speed);
        loose = Math.max(loose, fastest(v));
      }
      // Resting on a rail is fine; having it inside the body is not: low nodes on both sides of it. A
      // corner crushed against the rail at 200 km/h may be squeezed up to 20 cm past its face.
      let left = 0, right = 0;
      for (let n = 0; n < v.n; n++) {
        if (v.hubFlag[n] || v.pos[n * 3 + 1]! > 0.7 || v.pos[n * 3 + 2]! < -202) continue;
        if (v.pos[n * 3]! < -0.35) left++;
        else if (v.pos[n * 3]! > 0.35) right++;
      }
      const share = Math.min(left, right);
      if (peak > (kmh / 3.6) * 1.12 + 3) cells.push(`FASTER ${(peak * 3.6).toFixed(0)}`), bad++;
      if (loose > (kmh / 3.6) * 3 + 25) cells.push(`PART AT ${(loose * 3.6).toFixed(0)}`), bad++;
      if (share > 1) bad++;
      cells.push(`${kmh}@${deg}°:${share}${v.frame.ox > 0.5 ? 'over' : ''}`);
    }
  console.log(`${spec.id.padEnd(10)} ${cells.join('  ')}`);
  // The real, banked and curved rails of the speedbowl at 223 km/h.
  let worst = 0, slow = 0;
  for (const k of [40, 130, 200, 310, 420])
    for (const turn of [0.15, 0.5, -0.4]) {
      const w = new PhysicsWorld(map.hf, map.statics);
      const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
      w.add(v);
      const i = k % oval.x.length;
      v.place(oval.x[i]!, oval.y[i]! + 0.3, oval.z[i]!, Math.atan2(-oval.tx[i]!, -oval.tz[i]!) + turn);
      for (let j = 0; j < 20; j++) w.step(1 / 60);
      v.launch(62);
      v.ctl.throttle = 1;
      v.ctl.steer = 0.35;
      for (let j = 0; j < 360; j++) {
        w.step(1 / 60);
        worst = Math.max(worst, fastest(v));
        slow = Math.max(slow, w.stepMs);
      }
    }
  const wild = worst > 62 * 3 + 25;
  if (wild) bad++;
  console.log(`           banked oval: fastest part ${(worst * 3.6).toFixed(0)} km/h${wild ? ' TOO FAST' : ''}, slowest frame ${slow.toFixed(1)} ms`);
}
console.log(bad ? `BAD ${bad} hits left a car with the rail inside it or a part flying off too fast` : 'ok: no rail ended up inside a car');
process.exit(bad ? 1 : 0);
