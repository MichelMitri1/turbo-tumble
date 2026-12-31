import { Vector3 } from 'three';
import { init, KINDS, LEVELS, person, skinData } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { HitSkin } from '../../client/src/bloodwork/sim/rig';
import { PARTS } from '../../client/src/bloodwork/sim/body';
const lib = await init();
for (const id of ['m08', 'f08']) { const b = person(id), s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn({ body: b, skin: new HitSkin(skinData(id, b)) }, new Vector3(), 0), r = a.rag as unknown as { bodies: import('@dimforge/rapier3d-compat').RigidBody[]; centre: Vector3[]; mass: number[]; strength: number[] };
  for (let i = 0; i < 90; i++) s.tick();
  for (const i of [4, 5, 6]) { const c = r.bodies[i]!.worldCom(), t = r.bodies[i]!.translation(), w = r.centre[i]!.clone().applyQuaternion(a.rag.q[i]!).add(a.rag.p[i]!), e = [a.rag, a.pose].map((q) => { const n = q.p[i < 6 ? i + 1 : i]!.clone().sub(q.p[i]!); return n.toArray().map((x) => x.toFixed(2)).join(','); }), rot = a.rag.q[PARTS[i]!.parent]!.clone().invert().multiply(a.rag.q[i]!).angleTo(a.pose.q[PARTS[i]!.parent]!.clone().invert().multiply(a.pose.q[i]!)) * 57.3;
    console.log(id, PARTS[i]!.id, 'mass', r.mass[i]!.toFixed(2), r.bodies[i]!.mass().toFixed(2), 'com err', Math.hypot(c.x - w.x, c.y - w.y, c.z - w.z).toFixed(4), 'body-joint', new Vector3(t.x, t.y, t.z).distanceTo(a.rag.p[i]!).toFixed(4), 'bone is', e[0], 'want', e[1], 'joint angle off', rot.toFixed(0), 'strength', r.strength[i]!.toFixed(2), 'gscale', r.bodies[i]!.gravityScale()); } }
