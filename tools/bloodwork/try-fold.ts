/** Where a shotgun blast bends the trunk: the most each joint of the spine is bent and when, by distance. */
import { Quaternion, Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
const lib = await init();
for (const [g, d, up] of [['shot', 1.2, 0.06], ['shot', 3, 0.06], ['shot', 7, 0.06], ['shot', 14, 0.06], ['shot', 3, -0.2], ['heavy', 3, 0.06]] as const) { const best = [0, 0, 0], when = [0, 0, 0]; let v = 0, foot = 0;
  for (const [k, id] of ['m08', 'f08', 'm12', 'f05'].entries()) { const s = new Sim(LEVELS.flat!, KINDS, lib, 4 + k), a = s.spawn(shape(id), new Vector3(), 0); for (let f = 0; f < 50; f++) s.tick(); const t = a.rag.p[2]!.clone().add(new Vector3(0, up, 0)), o = t.clone().add(new Vector3(0, 0.1, d)); s.fire(o, t.sub(o).normalize(), ROUNDS[g], g === 'shot' ? 1 : 0);
    for (let f = 0; f < 90; f++) { s.tick(); s.drain(); v = Math.max(v, Math.hypot(a.rag.comV.x, a.rag.comV.z)); foot = Math.max(foot, Math.max(a.rag.p[12]!.y, a.rag.p[15]!.y) - a.rag.p[0]!.y); const U = (i: number): Vector3 => new Vector3(0, 1, 0).applyQuaternion(a.rag.q[i] as Quaternion); [U(0).angleTo(U(1)), U(1).angleTo(U(2)), U(0).angleTo(U(2))].forEach((x, i) => { if (x * 57 > best[i]!) (best[i] = x * 57), (when[i] = f / 60); }); } s.dispose(); }
  console.log(`${g} ${d} m`.padEnd(12), `waist ${best[0]!.toFixed(0)}° at ${when[0]!.toFixed(2)} s, chest ${best[1]!.toFixed(0)}° at ${when[1]!.toFixed(2)}, both ${best[2]!.toFixed(0)}° at ${when[2]!.toFixed(2)}, thrown at ${v.toFixed(1)} m/s, foot over hips ${(foot * 100).toFixed(0)} cm`); }
