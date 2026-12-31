/** How firmly a body holds itself: how far the real parts lag behind the pose the muscles ask for, how much a hit folds it, and how it lies when dead. */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
import { N, P, PARTS } from '../../client/src/bloodwork/sim/body';
import type { Actor } from '../../client/src/bloodwork/sim/actor';
const lib = await init(), IDS = ['m08', 'f08', 'm12', 'f05'], sh = IDS.map(shape), cm = (x: number): string => (x * 100).toFixed(1).padStart(5);
const bend = (a: Actor): number => { const u = (i: number): Vector3 => new Vector3(0, 1, 0).applyQuaternion(a.rag.q[i]!); return (u(0).angleTo(u(P.chest)) * 57.3); };
const lag = (a: Actor): { pos: number; low: number; ang: number; hand: number } => { let p = 0, g = 0; for (let i = 0; i < 4; i++) p += a.rag.p[i]!.distanceTo(a.pose.p[i]!) / 4; for (let i = 1; i < N; i++) { const pa = PARTS[i]!.parent, w = a.pose.q[pa]!.clone().invert().multiply(a.pose.q[i]!), r = a.rag.q[pa]!.clone().invert().multiply(a.rag.q[i]!); g += (w.angleTo(r) * 57.3) / (N - 1); } return { pos: p, low: a.pose.p[0]!.y - a.rag.p[0]!.y, ang: g, hand: (a.rag.p[6]!.distanceTo(a.pose.p[6]!) + a.rag.p[9]!.distanceTo(a.pose.p[9]!)) / 2 }; };
for (const mood of ['stand', 'calm', 'flee'] as const) {
  const m = { pos: 0, low: 0, ang: 0, hand: 0 }; let n = 0, falls = 0, hip = 0;
  for (const [k, s0] of sh.entries()) { const s = new Sim(LEVELS.flat!, KINDS, lib, 11 + k), a = s.spawn(s0, new Vector3(), k), T = new Vector3(3, 1.6, 0); s.threat = mood === 'flee' ? T : null;
    for (let f = 0; f < 720; f++) { if (f % 240 === 0) T.set(Math.sin(f + k) * 6, 1.6, Math.cos(f * 1.7 + k) * 6); a.mood = mood === 'flee' ? 'flee' : 'calm'; a.moodT = 0.5; if (mood === 'stand') (a as unknown as { wanderT: number }).wanderT = 9; s.tick(); s.drain(); if (f > 60 && a.phase === 'up') { const l = lag(a); for (const q of ['pos', 'low', 'ang', 'hand'] as const) m[q] += l[q]; hip += (a.rag.p[0]!.y / a.body.origin[0]!.y); n++; } } falls += a.falls; s.dispose(); }
  console.log(`${mood.padEnd(6)} trunk off by ${cm(m.pos / n)} cm, hips low by ${cm(m.low / n)} cm, joints off ${(m.ang / n).toFixed(1)}°, hands off ${cm(m.hand / n)} cm, hip height ${(100 * hip / n).toFixed(0)}% of standing, falls ${falls}`);
}
type C = [string, (s: Sim, a: Actor) => void];
const shot = (r: keyof typeof ROUNDS, part: number, up: number, d = 3): ((s: Sim, a: Actor) => void) => (s, a) => { const t = a.rag.p[part]!.clone().add(new Vector3(0, up, 0)), o = t.clone().add(new Vector3(0, 0.1, d)); s.fire(o, t.sub(o).normalize(), ROUNDS[r], r === 'shot' ? 1 : 0); };
const cases: C[] = [['push 45', (s, a) => void s.shove(a.rag.p[2]!.clone().add(new Vector3(0, 0, 0.8)), new Vector3(0, 0, -1), 45, 1.7)], ['push 90', (s, a) => void s.shove(a.rag.p[2]!.clone().add(new Vector3(0, 0, 0.8)), new Vector3(0, 0, -1), 90, 1.7)], ['pistol belly', shot('pistol', 1, 0.05)], ['pistol chest', shot('pistol', 2, 0.02)], ['pistol arm', shot('pistol', 5, 0)], ['rifle chest', shot('rifle', 2, 0.02)], ['shotgun chest 6 m', shot('shot', 2, 0.05, 6)], ['shotgun chest 1.4 m', shot('shot', 2, 0.05, 1.4)], ['heavy head', shot('heavy', 3, 0.13)]];
for (const [name, go] of cases) { const row = { bend: 0, v: 0, falls: 0, span: 0, rise: 0, throwV: 0 }; const seq: string[] = [];
  for (const [k, s0] of sh.entries()) { const s = new Sim(LEVELS.flat!, KINDS, lib, 4 + k), a = s.spawn(s0, new Vector3(), 0); for (let f = 0; f < 50; f++) s.tick(); go(s, a); let b = 0, v = 0, first = -1;
    for (let f = 0; f < 300; f++) { s.tick(); s.drain(); if (f < 60) b = Math.max(b, bend(a)); v = Math.max(v, Math.hypot(a.rag.comV.x, a.rag.comV.z)); if (first < 0 && a.phase !== 'up') first = f / 60; }
    row.bend += b / 4; row.throwV += v / 4; row.falls += first >= 0 ? 1 : 0; seq.push(first < 0 ? '-' : first.toFixed(1)); const H = a.rag.p[P.head]!, F = a.rag.p[P.footL]!.clone().add(a.rag.p[P.footR]!).multiplyScalar(0.5); row.span += H.distanceTo(F) / a.body.height / 4; s.dispose(); }
  console.log(`${name.padEnd(20)} trunk folds ${row.bend.toFixed(0).padStart(3)}°, body speed ${row.throwV.toFixed(2)} m/s, went down ${row.falls}/4 after ${seq.join(' ')} s, head-to-feet after 5 s ${(row.span * 100).toFixed(0)}% of height`); }
