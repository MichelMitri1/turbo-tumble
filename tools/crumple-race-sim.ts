/**
 * AI race on one circuit, headless: npx tsx tools/crumple-race-sim.ts handling [laps] [skill] [cars] [seed]
 * Prints lap times, excursions and recoveries; exits 1 if a car fails to finish cleanly.
 */
import { CIRCUITS, buildCircuit, circuitById } from '../client/src/crumple/race/circuits';
import { RaceSession } from '../client/src/crumple/race/session';
import { fmtTime } from '../client/src/crumple/race/rules';
import { buildMap } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';

const [id = 'handling', laps = '1', skill = '0.95', cars = '4', seed = '0'] = process.argv.slice(2);
const def = circuitById(id);
const map = buildMap(MAPS.find((m) => m.id === def.map)!);
const c = buildCircuit(map, def);
const field = process.env.FIELD ? process.env.FIELD.split(',') : def.field;
const S = new RaceSession(map, c, Array.from({ length: Number(cars) }, (_, k) => ({ id: k + 1 + Number(seed) * 10, name: `AI ${k + 1}`, car: field[k % field.length]!, paint: '#fff', skill: Number(skill) - k * 0.02 })), { mode: 'race', laps: Number(laps), grace: 40, countdown: 1, repairs: process.env.REPAIRS === '1' });
S.start();
const stat = S.racers.map(() => ({ off: 0, vmax: 0, passes: 0, place: 0, dmg: 0 }));
const t0 = performance.now();
let ticks = 0;
const off: boolean[] = [], hurt: number[] = S.racers.map(() => 0);
const log = process.env.LOG ? (s: string) => console.log(s) : () => {};
while (S.rules.phase !== 'done' && ticks < 50 * 60 * 12) {
  S.run(5);
  ticks += 5;
  S.racers.forEach((r, i) => {
    const st = S.rules.racers.get(r.id)!;
    const q = stat[i]!;
    if (process.env.DIAG) {
      const d = r.driver!, kJ = r.v.damage / 1000;
      const at = `${r.car} s=${c.s[Math.max(0, d.near)]!.toFixed(0)} lat=${d.lat.toFixed(1)} line=${c.line[Math.max(0, d.near)]!.toFixed(1)} v=${(r.v.fwdSpeed * 3.6).toFixed(0)} want=${(d.profile[Math.max(0, d.near)]! * 3.6).toFixed(0)} thr=${r.v.ctl.throttle.toFixed(1)} brk=${r.v.ctl.brake.toFixed(1)} steer=${r.v.steer.toFixed(2)} yaw=${r.v.yawRate().toFixed(2)} up=${r.v.frame.uy.toFixed(2)} air=${r.v.wheels.filter((w) => !w.contact).length}`;
      const [lo, hi] = (process.env.SEG ?? '1,0').split(',').map(Number) as [number, number];
      const sNow = c.s[Math.max(0, d.near)]!;
      if (sNow > lo && sNow < hi) console.log('SEG ', at);
      if (st.offRoad && !off[i]) console.log('OFF ', at);
      if (kJ > hurt[i]! + 4) console.log(`HIT +${(kJ - hurt[i]!).toFixed(0)}`, at);
      off[i] = st.offRoad;
      hurt[i] = kJ;
    }
    if (st.offRoad) q.off += 0.1;
    q.vmax = Math.max(q.vmax, r.v.speed * 3.6);
    if (q.place && st.place < q.place) q.passes++;
    q.place = st.place;
    q.dmg = Math.max(q.dmg, r.v.damage / 1000);
    if (process.env.LOG && ticks % 50 === 0 && i === 0) log(`${S.rules.time.toFixed(0)}s s=${c.s[r.driver!.near]!.toFixed(0)} lat=${r.driver!.lat.toFixed(1)} line=${c.line[r.driver!.near]!.toFixed(1)} v=${(r.v.speed * 3.6).toFixed(0)} want=${(r.driver!.profile[r.driver!.near]! * 3.6).toFixed(0)} ${r.driver!.mood} gear=${r.v.gear}`);
  });
  for (const id2 of S.recovered.splice(0)) log(`  recovery car ${id2} at ${S.rules.time.toFixed(1)}`);
}
let bad = 0;
console.log(`${def.name}: ${c.length.toFixed(0)} m, simulated ${(ticks / 50).toFixed(0)} s in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
for (const p of S.rules.standings()) {
  const i = S.racers.findIndex((r) => r.id === p.id);
  const st = S.rules.racers.get(p.id)!;
  const r = S.racers[i]!;
  if (p.dnf || st.recoveries > 1) bad++;
  console.log(`  P${p.place} ${r.car.padEnd(9)} ${p.dnf ? 'DNF     ' : fmtTime(p.finish!)} best ${fmtTime(p.best)} vmax ${stat[i]!.vmax.toFixed(0)} off ${stat[i]!.off.toFixed(1)}s rec ${st.recoveries} dmg ${stat[i]!.dmg.toFixed(0)} kJ gained ${stat[i]!.passes}`);
}
process.exit(bad ? 1 : 0);
void CIRCUITS;
