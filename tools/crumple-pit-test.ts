/**
 * Pushing somebody's tail out (a PIT manoeuvre): npx tsx tools/crumple-pit-test.ts [AI|player|catcher]
 * On the oval's straight, one car leans on another at 100-220 km/h. The other one is an AI driver or a
 * player who holds the gas and leaves the wheel alone, or one who steers against the slide 0.3 s after it starts.
 *   push:  nose against the rear corner, steering in for 0.7 s   → most must spin or slide wide, but about
 *          half of those who steer against it are saved
 *   touch: the same place, a light brush                         → caught again
 *   rub:   side by side, door to door                            → nobody spins
 *   shunt: square into the back                                  → nobody spins
 * The one who pushes must keep control.
 */
import { buildCircuit, circuitById } from '../client/src/crumple/race/circuits';
import { RaceSession } from '../client/src/crumple/race/session';
import { buildMap } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';
import type { Vehicle } from '../client/src/crumple/sim/vehicle';

const def = circuitById('speedbowl');
const map = buildMap(MAPS.find((m) => m.id === def.map)!);
const c = buildCircuit(map, def);
// The start of the longest straight.
let from = 0, longest = 0;
for (let i = 0; i < c.n; i++) {
  let k = 0;
  while (k < c.n && Math.abs(c.curv[(i + k) % c.n]!) < 5e-4) k++;
  if (k > longest) (longest = k), (from = i);
}
const at = (from + 10) % c.n;
const slide = (v: Vehicle): number => {
  const f = v.frame, r = v.st.refs.front[1]! * 3, q = v.st.refs.rear[1]! * 3;
  const x = v.vel[r]! + v.vel[q]!, z = v.vel[r + 2]! + v.vel[q + 2]!;
  return Math.hypot(x, z) < 6 ? 0 : (Math.abs(Math.atan2(x * f.rx + z * f.rz, x * f.fx + z * f.fz)) * 180) / Math.PI;
};
/** Which way the car is sliding: −1 left, 1 right. */
const way = (v: Vehicle): number => {
  const f = v.frame, q = v.st.refs.rear[1]! * 3, r = v.st.refs.front[1]! * 3;
  return Math.sign((v.vel[q]! + v.vel[r]!) * f.rx + (v.vel[q + 2]! + v.vel[r + 2]!) * f.rz);
};
const half = (v: Vehicle, k: number): [number, number] => {
  let a = 1e9, b = -1e9;
  for (let i = 0; i < v.n; i++) if (!v.hubFlag[i]) (a = Math.min(a, v.rest[i * 3 + k]!)), (b = Math.max(b, v.rest[i * 3 + k]!));
  return [a, b];
};
const pairs = [['sf90', 'gt3rs'], ['m4', '720s'], ['gt3rs', 'm4'], ['huayra', 'taycan'], ['urus', 'sf90'], ['r35', 'gt500']] as const;
const sum: Record<string, { n: number; spun: number; slid: number; self: number; most: number[]; kJ: number }> = {};
for (const how of ['push', 'touch', 'rub', 'shunt'] as const)
  for (const who of (['AI', 'player', 'catcher'] as const).filter((q) => !process.argv[2] || q === process.argv[2]))
    for (const kmh of [100, 160, 220])
      pairs.forEach(([ca, cb], n) => {
        const right = n % 2 ? 1 : -1; // which side of the other car the pushing one is on
        const S = new RaceSession(map, c, [
          { id: 1, name: 'A', car: ca, paint: '#fff', skill: null },
          { id: 2, name: 'B', car: cb, paint: '#fff', skill: who === 'AI' ? 0.95 : null },
        ], { mode: 'race', laps: 9, countdown: 0.2 });
        S.start();
        S.run(60);
        const [A, B] = S.racers as [(typeof S.racers)[0], (typeof S.racers)[0]];
        const a = A.v, b = B.v, yaw = Math.atan2(-c.tx[at]!, -c.tz[at]!);
        const tail = half(b, 2)[1], nose = -half(a, 2)[0];
        const side = how === 'shunt' ? 0.15 : (half(a, 0)[1] - half(a, 0)[0] + half(b, 0)[1] - half(b, 0)[0]) / 2 + 0.12;
        const back = how === 'rub' ? 0 : how === 'shunt' ? tail + nose + 0.4 : tail + nose - 0.9;
        const put = (v: Vehicle, along: number, across: number, speed: number) => {
          const x = c.x[at]! + c.tx[at]! * along - c.tz[at]! * across, z = c.z[at]! + c.tz[at]! * along + c.tx[at]! * across;
          v.place(x, map.hf.height(x, z) + 0.05, z, yaw);
          v.launch(speed);
        };
        const v0 = kmh / 3.6;
        put(b, 0, 0, v0);
        put(a, -back, side * right, v0 + (how === 'shunt' ? 4 : how === 'rub' ? 0 : 1));
        const hold = { push: 35, touch: 9, rub: 35, shunt: 0 }[how], steer = { push: 0.6, touch: 0.35, rub: 0.35, shunt: 0 }[how];
        let most = 0, self = 0, sees = 0;
        for (let t = 0; t < 50 * 4; t++) {
          A.input = { throttle: 1, brake: 0, steer: t < hold ? -right * steer : 0, handbrake: 0, shiftUp: false, shiftDown: false };
          sees = slide(b) > 5 ? sees + 1 : 0;
          const against = who === 'catcher' && sees > 15 ? way(b) : 0;
          if (who !== 'AI') B.input = { throttle: against ? 0.3 : 1, brake: 0, steer: against, handbrake: 0, shiftUp: false, shiftDown: false };
          S.run(1);
          if (t < 150) (most = Math.max(most, slide(b))), (self = Math.max(self, t < 75 ? slide(a) : 0));
        }
        const q = (sum[`${how} ${who}`] ??= { n: 0, spun: 0, slid: 0, self: 0, most: [], kJ: 0 });
        q.n++;
        if (most > 75) q.spun++;
        else if (most > 20) q.slid++;
        if (self > 30) q.self++;
        q.most.push(most);
        q.kJ += (a.damage + b.damage) / 1000;
        if (process.env.LOG) console.log(how, who, kmh, ca, '→', cb, `other ${most.toFixed(0)}°, self ${self.toFixed(0)}°, ${((a.damage + b.damage) / 1000).toFixed(0)} kJ`);
      });
let bad = 0;
for (const [k, q] of Object.entries(sum)) {
  q.most.sort((x, y) => x - y);
  const gone = (q.spun + q.slid) / q.n;
  const ok = (k === 'push catcher' ? gone >= 0.25 && gone <= 0.75 : k.startsWith('push') ? gone >= 0.6 : gone <= 0.12) && q.self <= q.n * 0.2;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'BAD '} ${k.padEnd(13)} spun ${q.spun}, slid ${q.slid} of ${q.n}; slide median ${q.most[q.n >> 1]!.toFixed(0)}°, most ${q.most[q.n - 1]!.toFixed(0)}°; the pusher lost it ${q.self}×; ${(q.kJ / q.n).toFixed(0)} kJ each`);
}
process.exit(bad ? 1 : 0);
