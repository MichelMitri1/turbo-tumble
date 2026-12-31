/**
 * Race rules, checked with scripted cars on a synthetic ring road (no physics):
 * npx tsx tools/crumple-rules-test.ts
 */
import { buildCircuit, gridSlot, poseAt, type Circuit, type CircuitDef } from '../client/src/crumple/race/circuits';
import { RaceRules, type RaceEvent, type RaceOptions } from '../client/src/crumple/race/rules';
import type { BuiltMap } from '../client/src/crumple/world/mapgen';

const R = 160,
  N = 502;
const ang = (i: number) => (i / N) * Math.PI * 2;
const road = {
  def: {}, n: N, closed: true, halfW: 5,
  x: Float32Array.from({ length: N }, (_, i) => Math.cos(ang(i)) * R), z: Float32Array.from({ length: N }, (_, i) => Math.sin(ang(i)) * R), y: new Float32Array(N),
  tx: Float32Array.from({ length: N }, (_, i) => -Math.sin(ang(i))), tz: Float32Array.from({ length: N }, (_, i) => Math.cos(ang(i))), bank: new Float32Array(N), s: new Float32Array(N), bridge: new Uint8Array(N), laneOffsets: [0],
};
const def: CircuitDef = { id: 't', name: 'Test ring', map: 't', road: 0, start: 0, laps: 2, surface: 'asphalt', blurb: '', field: [] };
const C: Circuit = buildCircuit({ roads: [road] } as unknown as BuiltMap, def);
const L = C.length;
const DT = 0.02;

class Rig {
  rules: RaceRules;
  ev: RaceEvent[] = [];
  cars: { id: number; s: number; lat: number; x: number; z: number; vx: number; vz: number }[];
  constructor(n: number, o: Partial<RaceOptions> = {}) {
    this.rules = new RaceRules(C, { mode: 'race', laps: 2, countdown: 1, grace: 10, ...o });
    this.cars = Array.from({ length: n }, (_, k) => {
      this.rules.add(k + 1, `R${k + 1}`);
      const p = gridSlot(C, k);
      return { id: k + 1, s: -8 - k * 8, lat: 0, x: p.x, z: p.z, vx: 0, vz: 0 };
    });
    this.rules.start();
  }
  tick(move: (c: Rig['cars'][number]) => void): void {
    for (const c of this.cars) {
      const x = c.x, z = c.z;
      move(c);
      c.vx = (c.x - x) / DT;
      c.vz = (c.z - z) / DT;
    }
    this.ev.push(...this.rules.update(DT, this.cars.filter((c) => !this.rules.racers.get(c.id)?.left)));
  }
  /** Drive car(s) along the road by speed (m/s) for some seconds. */
  drive(sec: number, speed: Record<number, number>, lat = 0): this {
    for (let t = 0; t < sec; t += DT)
      this.tick((c) => {
        const v = speed[c.id] ?? 0;
        if (!this.rules.live) return;
        c.s += v * DT;
        const p = poseAt(C, c.s, lat);
        // Between samples, move along the tangent.
        let i = 0;
        const s = ((c.s % L) + L) % L;
        while (i < C.n - 1 && C.s[i + 1]! <= s) i++;
        const e = s - C.s[i]!;
        c.x = p.x + C.tx[i]! * e;
        c.z = p.z + C.tz[i]! * e;
      });
    return this;
  }
  /** Straight line to a point, ignoring the road. */
  cut(id: number, x: number, z: number, speed: number): this {
    const c = this.cars.find((q) => q.id === id)!;
    while (Math.hypot(x - c.x, z - c.z) > speed * DT) this.tick((q) => {
      if (q !== c) return;
      const d = Math.hypot(x - c.x, z - c.z);
      c.x += ((x - c.x) / d) * speed * DT;
      c.z += ((z - c.z) / d) * speed * DT;
    });
    return this;
  }
  r(id: number) { return this.rules.racers.get(id)!; }
  of<T extends RaceEvent['type']>(t: T) { return this.ev.filter((e) => e.type === t) as Extract<RaceEvent, { type: T }>[]; }
}

let fails = 0;
const ok = (name: string, cond: boolean, info = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : `  ${info}`}`);
};

{
  const g = new Rig(2);
  g.drive(0.9, { 1: 40, 2: 40 });
  ok('no movement counts before the green light', !g.rules.live && g.r(1).progress < 0);
  g.drive(0.2, { 1: 40 });
  ok('countdown ends in a single "go"', g.of('go').length === 1 && g.of('count').length === 1);
  g.drive((L * 2 + 30) / 40, { 1: 40, 2: 30 });
  const f = g.of('finish');
  ok('two clean laps finish the race', f.length === 1 && f[0]!.id === 1 && f[0]!.place === 1, JSON.stringify(f));
  ok('finish time is exact to the tick', Math.abs(f[0]!.time - (L * 2 + 8) / 40) < DT, `${f[0]!.time} vs ${(L * 2 + 8) / 40}`);
  ok('lap times add up to the race time', Math.abs(g.r(1).laps.reduce((a, b) => a + b, 0) - g.r(1).finish!) < 1e-6);
  ok('final-lap call comes once', g.of('finalLap').filter((e) => e.id === 1).length === 1);
  ok('second car is still racing', g.rules.phase === 'green' && g.r(2).place === 2);
  g.drive(11, { 1: 10, 2: 1 });
  ok('grace period closes the race, late car is DNF', g.rules.phase === 'done' && g.r(2).dnf && g.of('done').length === 1);
  const st = g.rules.standings();
  ok('standings: winner first', st[0]!.id === 1 && st[1]!.dnf);
}
{
  const g = new Rig(1);
  g.drive(1.2, { 1: 0 }).drive(3, { 1: 20 });
  const lap0 = g.r(1).lap, p0 = g.r(1).progress;
  // Back and forth across the start line.
  for (let k = 0; k < 6; k++) g.drive(4, { 1: -20 }).drive(4, { 1: 20 });
  ok('shuttling across the line earns nothing', g.r(1).lap === lap0 && Math.abs(g.r(1).progress - p0) < 5, `lap ${g.r(1).lap} progress ${g.r(1).progress}`);
}
{
  const g = new Rig(1);
  g.drive(1.2, { 1: 0 }).drive(1.2, { 1: 20 });
  g.drive(L / 20, { 1: -20 });
  ok('a whole lap in reverse is not a lap', g.r(1).lap === 0);
  ok('driving backwards raises wrong way', g.r(1).wrongWay);
  g.drive(2, { 1: 20 });
  ok('wrong way clears when turned round', !g.r(1).wrongWay);
}
{
  // No checkpoints: thrown off the road, a car goes on from wherever it gets back on.
  const g = new Rig(1);
  g.drive(1.2, { 1: 0 }).drive(3, { 1: 20 });
  const c = g.cars[0]!;
  const p = poseAt(C, L * 0.4, 0);
  g.cut(1, p.x, p.z, 40);
  c.s = L * 0.4;
  ok('rejoining further on counts from there', Math.abs(g.r(1).progress - L * 0.4) < 5, `${g.r(1).progress} of ${L}`);
  g.drive((L * 0.62) / 40, { 1: 40 });
  ok('and the lap counts', g.r(1).lap === 1 && g.of('lap').length === 1, `lap ${g.r(1).lap}`);
  ok('nothing is ever called a missed checkpoint', !g.ev.some((e) => (e.type as string) === 'missed' || (e.type as string) === 'gate'));
}
{
  // Over the grass to just before the line: that is going back, not a lap.
  const g = new Rig(1);
  g.drive(1.2, { 1: 0 }).drive(3, { 1: 20 });
  const p = poseAt(C, L * 0.9, 0);
  g.cut(1, p.x, p.z, 40);
  g.cars[0]!.s = L * 0.9;
  g.drive((L * 0.12) / 40, { 1: 40 });
  ok('straight to the end of the lap is no lap', g.r(1).lap === 0, `lap ${g.r(1).lap} progress ${g.r(1).progress}`);
  g.drive(L / 40, { 1: 40 });
  ok('a real lap after that counts once', g.r(1).lap === 1, `lap ${g.r(1).lap}`);
}
{
  // Off the road beside the line: it still counts.
  const g = new Rig(1);
  g.drive(1.2, { 1: 0 }).drive((L - 40) / 40, { 1: 40 }).drive(2.4, { 1: 40 }, 18);
  ok('crossing the line on the grass counts', g.r(1).lap === 1, `lap ${g.r(1).lap} progress ${g.r(1).progress}`);
}
{
  const g = new Rig(2);
  g.drive(1.2, { 1: 0 }).drive(3, { 1: 20, 2: 30 });
  g.rules.giveUp(2);
  ok('who gives up is last, and still here', g.r(2).dnf && !g.r(2).left);
  g.drive(1, { 1: 20 });
  ok('and drops behind', g.r(2).place === 2);
}
{
  const g = new Rig(1, { mode: 'trial', laps: 0 });
  g.drive(1.2, { 1: 0 }).drive((L + 20) / 40, { 1: 40 });
  const lap = g.of('lap')[0];
  ok('time trial laps start at the line', !!lap && Math.abs(lap.time - L / 40) < DT && lap.valid && lap.best, JSON.stringify(lap));
  g.drive(3, { 1: 40 }).drive(1, { 1: 40 }, 8).drive(L / 40, { 1: 40 });
  const l2 = g.of('lap')[1];
  ok('leaving the track voids the lap', !!l2 && !l2.valid && !l2.best, JSON.stringify(l2));
  ok('time trial never ends by itself', g.rules.phase === 'green');
  ok('splits report a delta to the best lap', g.of('split').some((e) => e.delta !== null && Math.abs(e.delta) < 0.1));
}
{
  const g = new Rig(3);
  g.drive(1.2, { 1: 0 }).drive(10, { 1: 20, 2: 30, 3: 25 });
  ok('places follow distance covered', g.r(2).place === 1 && g.r(3).place === 2 && g.r(1).place === 3);
  g.rules.retire(2);
  g.drive(1, { 1: 20, 3: 25 });
  ok('a retired racer drops to the back', g.r(2).place === 3 && g.r(3).place === 1);
  g.drive((L * 2) / 25 + 6, { 1: 25, 3: 25 });
  ok('race ends when everyone left is home', g.rules.phase === 'done' && !g.r(1).dnf && !g.r(3).dnf);
}
{
  const g = new Rig(1);
  g.drive(1.2, { 1: 0 }).drive(5, { 1: 20 });
  const at = g.rules.recoverPose(1);
  const free = g.rules.recoverPose(1, [at]);
  ok('recovery avoids an occupied spot', Math.hypot(at.x - free.x, at.z - free.z) > 2);
  const pr = g.r(1).progress;
  g.rules.recovered(1);
  const c = g.cars[0]!;
  c.x = at.x; c.z = at.z; c.s = pr - 2;
  g.tick(() => {});
  ok('recovery never gains ground', g.r(1).progress <= pr + 0.01);
}
console.log(fails ? `${fails} FAILED` : 'PASS: all race rules hold');
process.exit(fails ? 1 : 0);
