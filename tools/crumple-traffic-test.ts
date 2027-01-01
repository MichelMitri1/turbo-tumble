/**
 * Does traffic drive the public roads without hurting itself? npx tsx tools/crumple-traffic-test.ts map [seconds] [cars] [seed]
 * Lets cars loose on a map's lanes, much more densely than the game does, and reports every hit: where, how
 * fast, on which road, and what stood there. Wrecks are taken away and put somewhere else, as in the game.
 * Fails when there is more than one hit of over 5 kJ per 15 km driven.
 */
import { AIDriver } from '../client/src/crumple/ai';
import { CARS } from '../client/src/crumple/sim/specs';
import { structureOf } from '../client/src/crumple/race/session';
import { Vehicle } from '../client/src/crumple/sim/vehicle';
import { PhysicsWorld } from '../client/src/crumple/sim/world';
import { buildMap } from '../client/src/crumple/world/mapgen';
import { MAPS } from '../client/src/crumple/world/maps';

const [id = 'skarvik', secs = '60', count = '12', seed = '1'] = process.argv.slice(2);
let s = Number(seed) * 7919;
Math.random = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const map = buildMap(MAPS.find((m) => m.id === id)!);
const W = new PhysicsWorld(map.hf, map.statics);
interface Car { v: Vehicle; ai: AIDriver; kJ: number; name: string; bad: number; x: number; z: number }
const cars: Car[] = [];
const total = map.lanes.reduce((a, l) => a + l.n, 0);
function place(c: Car | null, name: string, v: Vehicle): Car | null {
  for (let a = 0; a < 60; a++) {
    let pick = Math.random() * total;
    const lane = map.lanes.find((l) => (pick -= l.n) <= 0) ?? map.lanes[0]!;
    const i = lane.closed ? Math.floor(Math.random() * lane.n) : 12 + Math.floor(Math.random() * Math.max(1, lane.n - 60));
    const [x, y, z] = [lane.pts[i * 3]!, lane.pts[i * 3 + 1]!, lane.pts[i * 3 + 2]!];
    if (cars.some((q) => q !== c && Math.hypot(q.v.frame.ox - x, q.v.frame.oz - z) < 30)) continue;
    const j = Math.min(lane.n - 1, i + 2);
    v.place(x, y + 0.08, z, Math.atan2(-(lane.pts[j * 3]! - x), -(lane.pts[j * 3 + 2]! - z)));
    v.launch(lane.speed * 0.6);
    v.autoReverse = false;
    return { v, ai: new AIDriver(v, lane, i, map.lanes), kJ: 0, name, bad: 0, x, z };
  }
  return null;
}
for (let k = 0; k < Number(count); k++) {
  const spec = CARS[Math.floor(Math.random() * CARS.length)]!;
  const v = new Vehicle(spec, structureOf(spec));
  const c = place(null, spec.id, v);
  if (c) W.add(v), cars.push(c);
}
const near = (x: number, z: number): string => {
  const o = cars.filter((q) => { const d = Math.hypot(q.v.frame.ox - x, q.v.frame.oz - z); return d > 0.01 && d < 7; }).map((q) => q.name);
  const t = map.trees.filter((q) => Math.hypot(q.x - x, q.z - z) < 3.5).length;
  const p = map.things.filter((q) => Math.hypot(q.x - x, q.z - z) < 5).map((q) => q.kind);
  return [...o, ...(t ? ['tree'] : []), ...new Set(p)].join(', ') || 'road edge, rail or ground';
};
let hits = 0,
  metres = 0;
const why: Record<string, number> = {};
const dt = 1 / 50;
for (let t = 0; t < Number(secs); t += dt) {
  const all = cars.map((c) => c.v);
  for (const c of cars) c.ai.update(dt, all);
  const before = cars.map((c) => Math.round(c.v.fwdSpeed * 3.6));
  W.step(dt);
  cars.forEach((c, k) => {
    const f = c.v.frame;
    metres += Math.hypot(f.ox - c.x, f.oz - c.z);
    c.x = f.ox;
    c.z = f.oz;
    const kJ = c.v.damage / 1000;
    if (kJ - c.kJ > 5) {
      if (t - c.bad > 3 || !c.bad) {
        hits++;
        console.log(`  ${t.toFixed(1)} s ${c.name} ${before[k]} km/h, +${(kJ - c.kJ).toFixed(0)} kJ at ${f.ox.toFixed(0)} ${f.oz.toFixed(0)}, road ${c.ai.lane.road} sample ${c.ai.idx} of ${c.ai.lane.n}: ${near(f.ox, f.oz)}`);
      }
      c.bad = t;
    }
    c.kJ = Math.max(c.kJ, kJ);
    if (c.ai.wrecked) {
      const w = c.ai.ended ? 'dead end' : c.ai.why;
      why[w] = (why[w] ?? 0) + 1;
      if (!c.ai.ended) console.log(`  ${t.toFixed(1)} s ${c.name} gave up (${w}) at ${f.ox.toFixed(0)} ${f.oz.toFixed(0)}, road ${c.ai.lane.road} sample ${c.ai.idx} of ${c.ai.lane.n}`);
      c.v.repair();
      const q = place(c, c.name, c.v);
      if (q) Object.assign(c, q);
    }
  });
}
const lost = Object.entries(why).filter(([k]) => k !== 'dead end').reduce((a, [, n]) => a + n, 0);
const ok = hits + lost <= metres / 15000 + 1;
console.log(`${ok ? 'ok  ' : 'FAIL'} ${id}: ${cars.length} cars, ${(metres / 1000).toFixed(1)} km, ${hits} hits, gave up: ${Object.entries(why).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
process.exit(ok ? 0 : 1);
