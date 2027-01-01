/**
 * Do the race drivers get out of trouble? npx tsx tools/crumple-rescue-test.ts [circuit] [repairs]
 * Each car is sent off course with the wheel turned and the throttle down (or in reverse) for a few
 * seconds, then handed back to its driver, who has to finish the lap: with repairs, or with the car as
 * the crash left it. Then a car that lost two wheels, or a wheel in a crash of over 700 kJ (180 km/h into
 * a tyre wall), may be towed away instead, and one on three wheels gets longer to limp home.
 */
import { buildCircuit, circuitById } from '../client/src/crumple/race/circuits';
import { RaceSession } from '../client/src/crumple/race/session';
import { buildMap } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';

const def = circuitById(process.argv[2] ?? 'handling');
const map = buildMap(MAPS.find((m) => m.id === def.map)!);
const c = buildCircuit(map, def);
const repairs = process.argv[3] === 'repairs';
const cars = [def.field[0]!, 'porter'];
let bad = 0;
for (const car of cars)
  for (const [steer, back] of [[0.6, false], [-0.25, false], [0.1, true]] as const) {
    const S = new RaceSession(map, c, [{ id: 1, name: 'A', car, paint: '#fff', skill: 0.95 }], { mode: 'race', laps: 1, grace: 40, countdown: 1, repairs });
    S.start();
    S.run(50 * 14);
    const r = S.racers[0]!,
      d = r.driver!,
      st = S.state(1)!;
    r.driver = null;
    const v = r.v;
    r.input = { throttle: back ? 0 : 1, brake: back ? 1 : 0, steer, handbrake: 0, shiftUp: false, shiftDown: false };
    v.steerAngle = null;
    v.autoReverse = true;
    S.run(50 * 6);
    const kmh = v.fwdSpeed * 3.6,
      kJ = v.damage / 1000;
    v.autoReverse = false;
    r.driver = d;
    const t0 = S.time,
      p0 = st.progress;
    let going = -1;
    const lost = () => v.wheels.filter((w) => w.detached).length;
    while (S.phase !== 'done' && S.time < t0 + (lost() ? 300 : 150)) {
      S.run(10);
      if (going < 0 && st.progress > p0 + 120) going = S.time - t0;
    }
    const off = lost();
    const ok = (st.finish !== null && going >= 0 && going < (off ? 35 : 25)) || (!repairs && r.gone && (off > 1 || (off === 1 && kJ > 700)));
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${def.id.padEnd(9)} ${car.padEnd(9)} ${back ? 'reversed' : `steer ${steer}`}: handed back at ${kmh.toFixed(0)} km/h, ${kJ.toFixed(0)} kJ; racing again after ${going.toFixed(1)} s, ${st.recoveries} recoveries, ${off ? `${off} wheels off, ` : ''}${r.gone ? 'towed away' : st.finish === null ? 'never finished' : `finished ${st.finish.toFixed(1)} s`}`);
  }
process.exit(bad ? 1 : 0);
