import { Vector3 } from 'three';
import { init, KINDS, LEVELS, person, skinData } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { HitSkin } from '../../client/src/bloodwork/sim/rig';
import { PARTS } from '../../client/src/bloodwork/sim/body';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
const lib = await init(), b = person('m08'), skin = new HitSkin(skinData('m08', b));
const s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn({ body: b, skin }, new Vector3(0, 0, 0), 0);
if (process.argv[2] === 'free') a.rag.touches = () => false;
s.threat = new Vector3(0.6, 1.65, 2.6);
for (let i = 0; i < 40; i++) s.tick();
const c = a.rag.p[2]!, d = new Vector3().subVectors(c.clone().setY(c.y + 0.05), s.threat).normalize();
s.fire(s.threat, d, ROUNDS.pistol, 0);
const ang = (q: { q: readonly import('three').Quaternion[] }, i: number, par: number): string => { const B = b, rel = q.q[par]!.clone().invert().multiply(q.q[i]!); if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w); const h = B.hinge[i], bone = B.dir[i]!, dir = bone.clone().applyQuaternion(rel), tw = 2 * Math.atan2(rel.x * bone.x + rel.y * bone.y + rel.z * bone.z, rel.w) * 57.3; return h ? `flex ${(Math.atan2(new Vector3().crossVectors(bone, dir).dot(h), bone.dot(dir)) * 57.3).toFixed(0)} side ${(dir.dot(h) - bone.dot(h)).toFixed(2)} tw ${tw.toFixed(0)}` : `cone ${(Math.acos(dir.dot(B.cone[i]!)) * 57.3).toFixed(0)} tw ${tw.toFixed(0)}`; };
console.log('flex0', b.flex0[5]! * 57.3, 'range', PARTS[4]!.range, PARTS[5]!.range);
for (let i = 1; i <= 60 * 8; i++) {
  s.tick();
  if (i % 30 === 0) { const x = a as unknown as Record<string, number>; if (i % 60 === 0) console.log((i / 60).toFixed(1), a.phase, a.mood, 'ward', x.ward!.toFixed(2), 'guard', x.guardW!.toFixed(2), 'arm', x.guardArm, 'delay', x.guardDelay!.toFixed(1), 'hands', [6, 9].map((h) => (a.rag.p[h]!.y - a.rag.p[2]!.y).toFixed(2)).join('/'), '\n  farm is', ang(a.rag, 5, 4), '| want', ang(a.pose, 5, 4), '\n  uarm is', ang(a.rag, 4, 2), '| want', ang(a.pose, 4, 2), 'str', a.rag.strength[4]!.toFixed(2), a.rag.strength[5]!.toFixed(2), 'shock', a.rag.shock[5]!.toFixed(2), 'eff', a.rag.effort[5]!.toFixed(2), 'angle err', [4, 5, 6].map((k) => { const par = k === 4 ? 2 : k - 1, R = a.rag.q[par]!.clone().invert().multiply(a.rag.q[k]!), T = a.pose.q[par]!.clone().invert().multiply(a.pose.q[k]!); return (R.angleTo(T) * 57.3).toFixed(0); }).join('/'), 'want', [6, 9].map((h) => (a.pose.p[h]!.y - a.pose.p[2]!.y).toFixed(2)).join('/')); }
}
