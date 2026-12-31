/** How far the arms stray from their pose in calm standing and walking, per person. argv: a | b | c … variants set on globalThis. */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, person, skinData } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { HitSkin } from '../../client/src/bloodwork/sim/rig';
const lib = await init(), v = process.argv[2] ?? '';
(globalThis as unknown as { BW: string }).BW = v;
for (const id of ['m08', 'f08', 'm12', 'f05']) {
  const b = person(id), s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn({ body: b, skin: new HitSkin(skinData(id, b)) }, new Vector3(), 0);
  if (v.includes('n')) { const t = a.rag.touches.bind(a.rag); a.rag.touches = (x, y) => (x > 3 && x < 10) || (y > 3 && y < 10) ? false : t(x, y); }
  const e = { still: [0, 0, 0], walk: [0, 0, 0] }, w = { still: 0, walk: 0 };
  let jit = 0;
  for (let i = 0; i < 60 * 40; i++) {
    s.tick();
    if (i < 60) continue;
    const k = a.speed > 0.4 ? 'walk' : a.speed < 0.05 ? 'still' : null;
    if (!k) continue;
    w[k]++;
    for (const j of [4, 7]) for (let q = 0; q < 2; q++) { const n = a.rag.p[j + q + 1]!.clone().sub(a.rag.p[j + q]!).normalize(), t = a.pose.p[j + q + 1]!.clone().sub(a.pose.p[j + q]!).normalize(); const ang = n.angleTo(t) * 57.3; e[k][q]! += ang / 2; e[k][2] = Math.max(e[k][2]!, ang); }
    if (k === 'still') jit += a.rag.w[6]!.length();
  }
  console.log(v.padEnd(4), id, 'still upper', (e.still[0]! / w.still).toFixed(1), 'fore', (e.still[1]! / w.still).toFixed(1), 'max', e.still[2]!.toFixed(0), '| walk upper', (e.walk[0]! / w.walk).toFixed(1), 'fore', (e.walk[1]! / w.walk).toFixed(1), 'max', e.walk[2]!.toFixed(0), '| hand turn rate at rest', (jit / w.still).toFixed(2));
}
