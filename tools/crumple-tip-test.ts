/**
 * Hard weaving must not tip a car over or bend it: npx tsx tools/crumple-tip-test.ts [car,…]
 */
import { Heightfield } from '../client/src/crumple/sim/heightfield';
import { Statics } from '../client/src/crumple/sim/statics';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { CARS } from '../client/src/crumple/sim/specs';

const only = process.argv[2]?.split(',');
const hf = new Heightfield(1500, 4);
hf.surf.fill(4);
const st = new Statics();
st.finalize();
let bad = 0;
for (const spec of CARS) {
  if (only && !only.includes(spec.id)) continue;
  const out: string[] = [];
  for (const kmh of [70, 110, 160])
    for (const help of [true, false])
      for (const beat of [36, 48, 66]) {
        const w = new PhysicsWorld(hf, st);
        const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
        w.add(v);
        v.place(0, 0.02, 0, 0);
        v.abs = v.tcs = v.esc = v.steerAssist = help;
        for (let i = 0; i < 30; i++) w.step(1 / 60);
        v.launch(Math.min(kmh, spec.vmax * 0.95) / 3.6);
        let lean = 0;
        for (let i = 0; i < 480; i++) {
          v.ctl.steer = Math.floor(i / beat) % 2 ? 1 : -1;
          v.ctl.throttle = v.fwdSpeed * 3.6 < kmh ? 1 : 0;
          w.step(1 / 60);
          lean = Math.max(lean, Math.acos(Math.max(-1, Math.min(1, v.frame.uy))) * 57.3);
        }
        const over = lean > 35 || v.damage > 5000;
        if (over) bad++;
        out.push(`${kmh}${help ? '' : ' no help'}/${beat}: ${lean.toFixed(0)}°${over ? ` TIPPED ${(v.damage / 1000).toFixed(0)} kJ` : ''}`);
      }
  console.log(`${spec.id.padEnd(10)} ${out.join('  ')}`);
}
console.log(bad ? `BAD ${bad} runs tipped or bent the car` : 'ok: weaving never tips a car');
process.exit(bad ? 1 : 0);
