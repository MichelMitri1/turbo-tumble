/**
 * Repairs off, reckless drivers: npx tsx tools/crumple-derby-test.ts [circuit] [seed]
 * Four people hold the gas, steer at whoever is nearest and are put back every few seconds, among four
 * AI drivers, for 40 s. However often a wreck is hit, no body may stretch, fly off or gain energy.
 */
import { buildCircuit, circuitById } from '../client/src/crumple/race/circuits';
import { RaceSession, rivals, type Entry } from '../client/src/crumple/race/session';
import { buildMap } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';
import { CARS } from '../client/src/crumple/sim/specs';

const def = circuitById(process.argv[2] ?? 'handling'), seed = Number(process.argv[3] ?? 1);
let q = seed * 7919 + 13;
const rnd = () => ((q = (Math.imul(q, 1664525) + 1013904223) >>> 0) / 4294967296);
const map = buildMap(MAPS.find((m) => m.id === def.map)!);
const c = buildCircuit(map, def);
const people: Entry[] = Array.from({ length: 4 }, (_, k) => ({ id: k + 1, name: `P${k + 1}`, car: CARS[Math.floor(rnd() * CARS.length)]!.id, paint: '#fff', skill: null }));
const S = new RaceSession(map, c, [...people, ...rivals(4, people[0]!.car, 0.95, 5, seed, def.id)], { mode: 'race', laps: 9, countdown: 0.5 });
S.start();
const size = S.racers.map((r) => { let m = 0; for (let i = 0; i < r.v.n; i++) if (!r.v.hubFlag[i]) m = Math.max(m, Math.hypot(r.v.rest[i * 3]!, r.v.rest[i * 3 + 1]!, r.v.rest[i * 3 + 2]!)); return m; });
const far = S.racers.map(() => 0), fast = S.racers.map(() => 0), backs = S.racers.map(() => 0), aim = [0, 0, 0, 0];
const bad: string[] = [];
for (let t = 0; t < 50 * 40; t++) {
  S.run(1);
  S.racers.forEach((r, k) => {
    if (r.gone) return;
    const v = r.v, f = v.frame, off = v.cameOff();
    for (let i = 0; i < v.n; i++) {
      if (!off(i)) far[k] = Math.max(far[k]!, Math.hypot(v.pos[i * 3]! - f.ox, v.pos[i * 3 + 1]! - f.oy, v.pos[i * 3 + 2]! - f.oz) - size[k]!);
      fast[k] = Math.max(fast[k]!, Math.hypot(v.vel[i * 3]!, v.vel[i * 3 + 1]!, v.vel[i * 3 + 2]!));
    }
    if (k > 3) return;
    if (t % 10 === 0) {
      let best = 1e9;
      aim[k] = 0;
      for (const o of S.racers) {
        if (o === r || o.gone) continue;
        const x = o.v.frame.ox - f.ox, z = o.v.frame.oz - f.oz, d = Math.hypot(x, z), ahead = x * f.fx + z * f.fz;
        if (d < best && d < 70 && ahead > 0) { best = d; aim[k] = Math.max(-1, Math.min(1, ((x * f.rx + z * f.rz) / Math.max(4, d)) * 3)); }
      }
      if (best > 1e8) aim[k] = (rnd() - 0.5) * 0.4;
    }
    r.input = { throttle: 1, brake: 0, steer: aim[k]!, handbrake: 0, shiftUp: false, shiftDown: false };
    if (t % 350 === 60 + k * 80 && t > 200) { S.recover(r.id); backs[k]!++; }
  });
}
S.racers.forEach((r, k) => {
  const why = [far[k]! > 0.9 && `stretched ${far[k]!.toFixed(1)} m`, fast[k]! > 125 && `a part went ${(fast[k]! * 3.6).toFixed(0)} km/h`, r.v.damage > 3e6 && 'more energy than there was'].filter(Boolean).join(', ');
  if (why) bad.push(`${r.car}: ${why}`);
  console.log(`${why ? 'BAD ' : 'ok  '} ${r.car.padEnd(10)} ${(r.v.damage / 1000).toFixed(0).padStart(5)} kJ, put back ${S.state(r.id)!.recoveries}×, ${r.v.wheels.filter((w) => w.detached).length} wheels off${r.gone ? ', towed away' : ''}, furthest part ${(far[k]! * 100).toFixed(0)} cm out, fastest ${(fast[k]! * 3.6).toFixed(0)} km/h${why ? `   ${why}` : ''}`);
});
console.log(bad.length ? `FAIL ${def.id} ${seed}` : `PASS ${def.id} ${seed}`);
process.exit(bad.length ? 1 : 0);
