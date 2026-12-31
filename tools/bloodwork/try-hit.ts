/** Film a few situations: npx tsx tools/bloodwork/try-hit.ts <out dir> [name…] */
import { Vector3 } from 'three';
import { Film, init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
import { P } from '../../client/src/bloodwork/sim/body';
const lib = await init(), who = shape('m08'), out = process.argv[2]!, only = process.argv.slice(3);
type Do = (s: Sim, f: number) => void;
const at = (s: Sim, part: number, up = 0.1): Vector3 => s.people[0]!.rag.p[part]!.clone().add(new Vector3(0, up, 0));
const shoot = (part: number, from: [number, number, number], up = 0.1, r: keyof typeof ROUNDS = 'pistol', when = 60): Do => (s, f) => {
  if (f !== when) return;
  const t = at(s, part, up), o = new Vector3(...from);
  s.fire(o, t.sub(o).normalize(), { ...ROUNDS[r], spread: ROUNDS[r].pellets > 1 ? ROUNDS[r].spread : 0 });
};
const push = (j: number, dir: [number, number, number], when = 60): Do => (s, f) => {
  if (f !== when) return;
  const d = new Vector3(...dir).normalize();
  s.shove(at(s, P.chest, 0.18).addScaledVector(d, -0.9), d, j);
};
const CASES: Record<string, { level?: string; do: Do; secs?: number; at?: [number, number, number] }> = {
  push30: { do: push(30, [0, 0, -1]) }, push60: { do: push(60, [0, 0, -1]) }, push90: { do: push(90, [0, 0, -1]) }, pushSide: { do: push(60, [1, 0, 0]) }, pushBack: { do: push(60, [0, 0, 1]) },
  chest: { do: shoot(P.chest, [0, 1.6, 5]) }, belly: { do: shoot(P.abdomen, [0.1, 1.6, 5]) }, back: { do: shoot(P.chest, [0, 1.6, -5]) }, armL: { do: shoot(P.uarmL, [1, 1.6, 5], -0.12) }, thigh: { do: shoot(P.thighL, [0.1, 1.6, 5], -0.2) }, shin: { do: shoot(P.shinR, [0, 1.6, 5], -0.15) },
  head: { do: shoot(P.head, [0, 1.6, 5], 0.14) }, buck: { do: shoot(P.chest, [0, 1.6, 3], 0.05, 'shot') }, rifle: { do: shoot(P.chest, [2, 1.6, 4], 0.1, 'rifle') },
  big: { do: push(190, [0, 0.1, -1]), secs: 14 }, bigFwd: { do: push(190, [0, 0.1, 1]), secs: 14 }, bigSide: { do: push(190, [1, 0.1, 0.2]), secs: 14 },
  stairs: { level: 'stairs', at: [0, 1.71, -2.0], do: push(130, [0, 0, 1]), secs: 14 }, slope: { level: 'slope', at: [0, 2.2, -1.5], do: push(130, [0, 0, 1]), secs: 14 }, wall: { level: 'wall', do: push(110, [0, 0, -1]), secs: 8 }, props: { level: 'props', do: push(150, [0, 0, -1]), secs: 14 },
};
for (const [name, c] of Object.entries(CASES)) {
  if (only.length && !only.includes(name)) continue;
  const lv = LEVELS[c.level ?? 'flat']!, s = new Sim(lv, KINDS, lib, 3), a = s.spawn(who, new Vector3(...(c.at ?? [0, 0, 0])), 0), film = new Film(lv, who.body);
  const log: string[] = []; let vmax = 0, jmax = 0, low = 9, emax = 0; const t0 = performance.now(), F = 60 * (c.secs ?? 7);
  for (let f = 0; f < F; f++) {
    c.do(s, f); s.tick();
    for (const e of s.drain()) { const t = (f / 60).toFixed(2); if (e.t === 'person') log.push(`${t} hit ${e.hit.region} sev ${e.hit.severity.toFixed(2)} [${e.hit.through}] J ${e.hit.momentum.toFixed(1)}`); else if (e.t === 'down' || e.t === 'up' || e.t === 'out') log.push(`${t} ${e.t}`); }
    if (a.phase === 'falling' && !log.some((l) => l.endsWith('fall'))) log.push(`${(f / 60).toFixed(2)} (${a.why}, v ${a.speed.toFixed(1)}, over ${a.rag.over.toFixed(2)}, pose ${Math.hypot(a.mp.vel.x, a.mp.vel.z).toFixed(1)}) fall`);
    if (f > 60) { vmax = Math.max(vmax, a.speed); for (let i = 1; i < 16; i++) { const g = a.rag.toWorld([-1, 0, 1, 2, 2, 4, 5, 2, 7, 8, 0, 10, 11, 0, 13, 14][i]!, who.body.offset[i]!, new Vector3()).distanceTo(a.rag.p[i]!); jmax = Math.max(jmax, g); } }
    if (f > 60) { emax = Math.max(emax, a.phase === 'down' && a.t > 1 ? a.rag.kinetic : 0); for (let i = 0; i < 16; i++) { const g = s.level.ground(a.rag.p[i]!.x, a.rag.p[i]!.y + 0.5, a.rag.p[i]!.z, 3); if (g !== null) low = Math.min(low, a.rag.p[i]!.y - g); } }
    if (f % 6 === 0) film.shoot(a.rag);
  }
  console.log(name.padEnd(9), a.phase.padEnd(7), a.mood.padEnd(6), a.cond.status.padEnd(13), 'steps', a.steps, 'falls', a.falls, 'vmax', vmax.toFixed(2), 'jointgap', (jmax * 100).toFixed(1) + 'cm low', (low * 100).toFixed(0), 'restE', emax.toFixed(0), ((performance.now() - t0) / F * 60).toFixed(0) + 'ms/s', '|', log.slice(0, 8).join(' · '));
  film.save(`${out}/${name}.json`); s.dispose();
}
