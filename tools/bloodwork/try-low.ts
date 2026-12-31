/** Where the hips ride low in the walking and running takes. */
import { Vector3 } from 'three';
import { init } from './bench';
const lib = await init(), h = new Vector3();
for (const c of lib.meta.clips) { if (!['move', 'idle', 'daze', 'dread', 'limpL', 'limpR'].includes(c.set)) continue; let lo = 9, sum = 0, low = 0, at = 0; const runs: string[] = []; let st = -1;
  for (let f = 0; f < c.n; f++) { const y = lib.hip(c.start + f, h).y; sum += y; if (y < lo) (lo = y), (at = f); const L = y < 0.84; if (L) low++; if (L && st < 0) st = f; if ((!L || f === c.n - 1) && st >= 0) { if (f - st > 4) runs.push(`${st}-${f}`); st = -1; } }
  if (low) console.log(c.name, c.set, 'start', c.start, 'n', c.n, 'mean', (sum / c.n).toFixed(2), 'min', lo.toFixed(2), '@', at, 'low frames', low, runs.slice(0, 12).join(' ')); }
