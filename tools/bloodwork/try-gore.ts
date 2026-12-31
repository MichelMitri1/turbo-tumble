/** What each weapon does to each place at each distance: biggest hole, spurting, limbs off, blood lost, how long they last. */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
import { P, PARTS } from '../../client/src/bloodwork/sim/body';
const lib = await init(), IDS = ['m08', 'f08', 'm12', 'f05'], sh = IDS.map(shape);
const AT: Record<string, [number, number]> = { head: [P.head, 0.14], neck: [P.head, 0.03], chest: [P.chest, 0.08], belly: [P.abdomen, 0.05], arm: [P.uarmL, -0.13], forearm: [P.farmL, -0.02], thigh: [P.thighL, -0.2], shin: [P.shinL, -0.15] };
const rows: [keyof typeof ROUNDS, string, number, number][] = [];
for (const g of ['pistol', 'heavy', 'rifle', 'long'] as const) for (const p of ['head', 'neck', 'chest', 'forearm', 'thigh']) rows.push([g, p, 3, 1]);
for (const d of [1.2, 3, 7, 14]) for (const p of ['head', 'neck', 'chest', 'belly', 'arm', 'thigh', 'shin']) rows.push(['shot', p, d, 1]);
if (process.argv[2]) rows.splice(0, rows.length, ...rows.filter((r) => r[0] === process.argv[2]));
for (const [g, p, d] of rows) {
  let r = 0, art = 0, off = '', down = 0, v = 0, blood = 0, holes = 0, fold = 0; const out: string[] = [];
  for (const [k, s0] of sh.entries()) { const s = new Sim(LEVELS.flat!, KINDS, lib, 4 + k), a = s.spawn(s0, new Vector3(), 0); for (let f = 0; f < 50; f++) s.tick(); const [i, up] = AT[p]!, t = a.rag.p[i]!.clone(); t.y += up; if (p === 'neck') t.x += 0.025; const o = t.clone().add(new Vector3(0, 0.05, d)); s.fire(o, t.sub(o).normalize(), ROUNDS[g], g === 'shot' ? 0.6 : 0); let last = -1, first = -1;
    for (let f = 0; f < 900; f++) { s.tick(); s.drain(); if (f < 40) v = Math.max(v, Math.hypot(a.rag.comV.x, a.rag.comV.z)); if (f === 12) (r = Math.max(r, ...a.trauma.holes.map((h) => (h.kind === 'stump' ? 0 : h.r)), 0), (holes += a.trauma.holes.length / 4)); if (first < 0 && a.phase !== 'up') first = f / 60; if (last < 0 && a.cond.awake < 0.25) last = f / 60; if (f < 60) fold = Math.max(fold, new Vector3(0, 1, 0).applyQuaternion(a.rag.q[0]!).angleTo(new Vector3(0, 1, 0).applyQuaternion(a.rag.q[2]!)) * 57); if (a.rag.p.some((q) => !Number.isFinite(q.x) || Math.abs(q.x) + Math.abs(q.z) > 25)) { console.log('BROKEN', g, p, d, f); break; } }
    art = Math.max(art, ...a.trauma.holes.map((h) => h.art), 0); off += a.trauma.cuts.map((c) => (c.falls < 0 ? 'BURST' : PARTS[c.falls]!.id)).join('+') || '-'; off += ' '; if (first >= 0) down++; blood += (1 - a.trauma.blood) / 4; out.push(last < 0 ? 'awake' : last.toFixed(0)); s.dispose(); }
  console.log(`${g.padEnd(7)}${p.padEnd(8)}${String(d).padStart(4)} m  hole ${(r * 100).toFixed(1)} cm ×${holes.toFixed(0).padStart(2)}  spurt ${art.toFixed(1)}  off: ${off.padEnd(26)} down ${down}/4  speed ${v.toFixed(1)}  fold ${fold.toFixed(0).padStart(2)}°  blood lost in 15 s ${(blood * 100).toFixed(0).padStart(3)}%  out after ${out.join(' ')} s`);
}
