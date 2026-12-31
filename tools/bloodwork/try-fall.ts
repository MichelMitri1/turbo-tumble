/** How the dead go down: lean of the trunk (+ = towards where they faced), height of hips, head and the higher foot, every 0.1 s. A foot above the hips is a somersault. */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
import { P } from '../../client/src/bloodwork/sim/body';
const lib = await init(), IDS = ['m08', 'f08', 'm12', 'f05'], sh = IDS.map(shape), full = process.argv[2] === 'v';
for (const [name, r, part, up, d] of [['nothing, just out', '', 3, 0, 0], ['pistol head', 'pistol', 3, 0.13, 3], ['heavy head', 'heavy', 3, 0.13, 3], ['shotgun head', 'shot', 3, 0.12, 1.3], ['shotgun chest', 'shot', 2, 0.06, 1.4], ['shotgun back', 'shot', 2, 0.06, -1.4]] as const) { let high = 0, fwd = 0, down = 0, span = 0, spin = 0;
  for (const [k, s0] of sh.entries()) { const s = new Sim(LEVELS.flat!, KINDS, lib, 4 + k), a = s.spawn(s0, new Vector3(), 0); for (let f = 0; f < 50; f++) s.tick(); if (r) { const t = a.rag.p[part]!.clone().add(new Vector3(0, up, 0)), o = t.clone().add(new Vector3(0, 0.1, d)); s.fire(o, t.sub(o).normalize(), ROUNDS[r], r === 'shot' ? 1 : 0); } else (a.cond.awake = 0), (a.cond.gone = true); const row: string[] = []; let on = -1;
    for (let f = 0; f < 150; f++) { s.tick(); s.drain(); const u = new Vector3(0, 1, 0).applyQuaternion(a.rag.q[2]!), hip = a.rag.p[0]!.y, foot = Math.max(a.rag.p[P.footL]!.y, a.rag.p[P.footR]!.y); high = Math.max(high, foot - hip); spin = Math.max(spin, a.rag.w[0]!.length()); if (on < 0 && a.rag.com.y < 0.35) on = f / 60; if (f === 90) (fwd += u.z / 4), (span += a.rag.p[3]!.distanceTo(a.rag.p[P.footL]!.clone().add(a.rag.p[P.footR]!).multiplyScalar(0.5)) / a.body.height / 4); if (f % 6 === 0 && f < 100) row.push(`${(Math.atan2(u.z, u.y) * 57).toFixed(0)}/${(hip * 100).toFixed(0)}/${(foot * 100).toFixed(0)}`); }
    down += on / 4; if (full && k < 2) console.log('   ', IDS[k], row.join(' ')); s.dispose(); }
  console.log(`${name.padEnd(18)} foot above hips by at most ${(high * 100).toFixed(0).padStart(3)} cm, on the floor after ${down.toFixed(2)} s, lies ${fwd > 0 ? 'forward' : 'back'} (${fwd.toFixed(1)}), head to feet ${(span * 100).toFixed(0)}%, fastest spin ${spin.toFixed(0)} rad/s`); }
