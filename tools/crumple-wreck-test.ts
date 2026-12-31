/**
 * Driving on after a big crash: on the race tracks at 210 km/h, the gas and one steering key held for
 * nine seconds, whatever gets in the way.
 *
 *   npx tsx tools/crumple-wreck-test.ts [car,…] [runs per car]
 *
 * A wreck may bounce about but must not gain energy: complains about any tick in which the car gets
 * more than its engine and gravity can give, and about any part that goes faster than a crash can throw it.
 */
import { PhysicsWorld, TICK_DT } from '../client/src/crumple/sim/world';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { buildStructure } from '../client/src/crumple/sim/structure';
import { procShape } from '../client/src/crumple/sim/shape';
import { CARS } from '../client/src/crumple/sim/specs';
import { buildMap, surfaceY } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';
import { buildCircuit, CIRCUITS, poseAt } from '../client/src/crumple/race/circuits';

const only = process.argv[2]?.split(',');
const RUNS = Number(process.argv[3] ?? 12);
let seed = 11;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const maps = new Map(CIRCUITS.map((c) => [c.map, buildMap(MAPS.find((m) => m.id === c.map)!)]));
let bad = 0;
for (const spec of CARS) {
  if (!spec.shape || (only && !only.includes(spec.id))) continue;
  const st = buildStructure(spec, procShape(spec.shape));
  let worstPart = 0,
    worstGain = 0,
    hits = 0;
  const notes: string[] = [];
  for (let r = 0; r < RUNS; r++) {
    const def = CIRCUITS[r % CIRCUITS.length]!;
    const map = maps.get(def.map)!;
    const c = buildCircuit(map, def);
    const s = rnd() * c.length;
    const steer = [0.35, -0.35, 1, -1][Math.floor(rnd() * 4)]!;
    const w = new PhysicsWorld(map.hf, map.statics);
    const v = new Vehicle(spec, st);
    w.add(v);
    const p = poseAt(c, s, 0);
    v.place(p.x, surfaceY(map, p.x, p.z), p.z, p.yaw);
    for (let i = 0; i < 25; i++) w.step(TICK_DT);
    v.launch(210 / 3.6);
    let E = 0,
      gain = 0,
      part = 0,
      when = 0;
    for (let i = 0; i < 9 / TICK_DT; i++) {
      Object.assign(v.ctl, { throttle: 1, brake: 0, steer, handbrake: 0 });
      w.step(TICK_DT);
      let e = 0,
        top = 0;
      for (let n = 0; n < v.n; n++) {
        const o = n * 3,
          q = v.vel[o]! ** 2 + v.vel[o + 1]! ** 2 + v.vel[o + 2]! ** 2;
        e += v.mass[n]! * (q / 2 + 9.81 * v.pos[o + 1]!);
        top = Math.max(top, q);
      }
      const d = (e - E) / 1000;
      if (i && d > gain) (gain = d), (when = i);
      part = Math.max(part, Math.sqrt(top));
      E = e;
      if (process.env.RUN === String(r)) console.log(`${(i * TICK_DT).toFixed(2)} s  ${(v.fwdSpeed * 3.6).toFixed(0)} km/h  energy ${(e / 1000).toFixed(0)} kJ (${d.toFixed(1)})  part ${(Math.sqrt(top) * 3.6).toFixed(0)} km/h  damage ${(v.damage / 1000).toFixed(0)} kJ  up ${v.frame.uy.toFixed(2)}  at ${v.frame.ox.toFixed(1)} ${v.frame.oy.toFixed(1)} ${v.frame.oz.toFixed(1)}  wheels ${v.wheels.map((q) => (q.detached ? 'x' : q.contact ? 'o' : '-')).join('')}`);
      if (!Number.isFinite(e) || top > 1e6) break;
    }
    if (v.damage > 5e4) hits++;
    worstPart = Math.max(worstPart, part);
    worstGain = Math.max(worstGain, gain);
    // 600 kW for a tick is 12 kJ.
    if (gain > 60 || part > 160) notes.push(`run ${r} ${def.id} ${s.toFixed(0)} m steer ${steer}: +${gain.toFixed(0)} kJ in a tick at ${(when * TICK_DT).toFixed(2)} s, part at ${(part * 3.6).toFixed(0)} km/h`);
  }
  bad += notes.length;
  console.log(`${notes.length ? 'FAIL' : 'ok  '} ${spec.id.padEnd(10)} ${hits} of ${RUNS} runs crashed hard; most energy gained in a tick ${worstGain.toFixed(0)} kJ, fastest part ${(worstPart * 3.6).toFixed(0)} km/h`);
  for (const n of notes) console.log(`       ${n}`);
}
process.exit(bad ? 1 : 0);
