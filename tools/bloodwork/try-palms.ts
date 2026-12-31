import { Quaternion, Vector3 } from 'three';
import { init, KINDS, LEVELS, person, skinData } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { HitSkin } from '../../client/src/bloodwork/sim/rig';
const lib = await init();
for (const id of ['m08', 'f08', 'm12']) {
  const b = person(id), s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn({ body: b, skin: new HitSkin(skinData(id, b)) }, new Vector3(), 0), R = a.rig;
  if (id === 'm08') console.log(R.names.filter((n) => /L$|^L/.test(n)).join(' '));
  for (let i = 0; i < 90; i++) s.tick();
  a.refreshRig();
  const f = new Vector3(0, 0, 1).applyQuaternion(a.rag.q[0]!).setY(0).normalize(), l = new Vector3(f.z, 0, -f.x);
  for (const sd of ['L', 'R']) {
    const n = (k: string): number => R.names.findIndex((x) => x.startsWith(sd) && x.endsWith(k)), w = R.p[n('Hand')]!, i1 = R.p[n('Index1') >= 0 ? n('Index1') : n('Finger1')]!, p1 = R.p[n('Pinky1') >= 0 ? n('Pinky1') : n('Finger4')]!, th = R.p[n('Thumb1') >= 0 ? n('Thumb1') : n('Finger0')]!;
    const pn = i1.clone().sub(w).cross(p1.clone().sub(w)).normalize().multiplyScalar(sd === 'L' ? 1 : -1), t = th.clone().sub(w), sh = a.rag.p[sd === 'L' ? 4 : 7]!, fa = a.rag.p[sd === 'L' ? 5 : 8]!, d = fa.clone().sub(sh).normalize(), e = w.clone().sub(fa).normalize();
    console.log(id, sd, 'palm fwd', pn.dot(f).toFixed(2), 'left', pn.dot(l).toFixed(2), 'up', pn.y.toFixed(2), '| thumb fwd', t.normalize().dot(f).toFixed(2), 'left', t.dot(l).toFixed(2), '| upper arm out', (Math.asin(d.dot(l) * (sd === 'L' ? 1 : -1)) * 57.3).toFixed(0), 'fwd', (Math.asin(d.dot(f)) * 57.3).toFixed(0), '| forearm out', (Math.asin(e.dot(l) * (sd === 'L' ? 1 : -1)) * 57.3).toFixed(0), 'fwd', (Math.asin(e.dot(f)) * 57.3).toFixed(0));
  }
}
void Quaternion;
