/** Which joints lag while running, and by how much of it the joint ranges are to blame. */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { N, PARTS } from '../../client/src/bloodwork/sim/body';
const lib = await init(), IDS = ['m08', 'f08', 'm12', 'f05'], e = new Float64Array(N), w = new Float64Array(N), ph: Record<string, number> = {}; let n = 0, off = 0;
for (const [k, id] of IDS.entries()) { const s = new Sim(LEVELS.flat!, KINDS, lib, 11 + k), a = s.spawn(shape(id), new Vector3(), k), T = new Vector3(3, 1.6, 0); s.threat = T;
  for (let f = 0; f < 720; f++) { if (f % 240 === 0) T.set(Math.sin(f + k) * 6, 1.6, Math.cos(f * 1.7 + k) * 6); a.mood = 'flee'; a.moodT = 0.5; s.tick(); s.drain(); ph[a.phase] = (ph[a.phase] ?? 0) + 1; if (f < 60 || a.phase !== 'up') continue; n++; const m = a as unknown as { pin: number; ward: number; guardW: number }; off += m.pin > 0.1 ? 1 : 0;
    for (let i = 1; i < N; i++) { const pa = PARTS[i]!.parent, want = a.pose.q[pa]!.clone().invert().multiply(a.pose.q[i]!), r = a.rag.q[pa]!.clone().invert().multiply(a.rag.q[i]!); e[i] += want.angleTo(r) * 57.3; w[i] += a.pose.q[i]!.angleTo(a.rag.q[i]!) * 57.3; } } s.dispose(); }
console.log(JSON.stringify(ph), 'pinned', (off / n).toFixed(2)); PARTS.forEach((p, i) => i && console.log(p.id.padEnd(8), (e[i]! / n).toFixed(1).padStart(6), '° in the joint', (w[i]! / n).toFixed(1).padStart(6), '° in the world'));
