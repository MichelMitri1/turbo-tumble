/** Missed-collision test: every ray that meets the drawn skin must be registered by a flown projectile, and no other. */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, person, skinData } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { HitSkin } from '../../client/src/bloodwork/sim/rig';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
import { Rng } from '../../client/src/bloodwork/sim/math';
const lib = await init(), ids = ['m08', 'f05', 'm12', 'f14'], r = new Rng(9);
let deep = 0, should = 0, missed = 0, ghost = 0, ms = 0, n = 0;
for (const id of ids) {
  const b = person(id), skin = new HitSkin(skinData(id, b)), s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn({ body: b, skin }, new Vector3(), r.next() * 6);
  s.mild = a.trauma.mild = true; // (Nothing comes off: the drawn shape stays the one that is asked.)
  a.hit = () => undefined; // (The body stays unharmed, so every shot meets a normal one.)
  for (let k = 0; k < 400; k++) {
    if (k === 200) a.fall(0.5, null);
    if (k % 10 === 0) for (let i = 0; i < 6; i++) s.tick();
    const y = r.next() * 6.283, dist = 1 + r.next() * 14, p = a.rag.p[Math.floor(r.next() * 16)]!, e = new Vector3(p.x + Math.sin(y) * dist, 0.3 + r.next() * 1.8, p.z + Math.cos(y) * dist);
    const d = new Vector3(p.x + (r.next() - 0.5) * 0.3, p.y + (r.next() - 0.5) * 0.3, p.z + (r.next() - 0.5) * 0.3).sub(e).normalize();
    a.refreshRig();
    const want = skin.cast(a.rig, e, d, 30), floor = s.level.ray(e, d, 30), real = !!want && want.t < (floor?.t ?? 99) - 0.01;
    s.drain();
    const t0 = performance.now();
    s.guns.fire(e, d, { ...ROUNDS.rifle, drag: 0, v: 5000 }, () => 0, 0);
    s.guns.step(1 / 120);
    ms += performance.now() - t0;
    s.guns.shots.length = 0;
    const got = s.drain().some((x) => x.t === 'person');
    if (real) { should++; if (!got) { missed++; const side = new Vector3(-d.z, 0, d.x).normalize(), up = new Vector3().crossVectors(side, d); let edge = 9; for (const u of [side, side.clone().negate(), up, up.clone().negate()]) for (const q of [0.002, 0.005, 0.01, 0.02, 0.04]) if (!skin.cast(a.rig, e.clone().addScaledVector(u, q), d, 30)) { edge = Math.min(edge, q); break; } console.log(`missed: ${id} #${k}, ${(edge * 1000).toFixed(0)} mm inside the outline`); if (edge > 0.005) deep++; } }
    else if (got && !want) ghost++;
    n++;
  }
}
console.log(`shots ${n}, on the body ${should}, missed ${missed}, hits without contact ${ghost}, ${(ms / n).toFixed(2)} ms per shot`);
// (A shot that only just grazes the outline can fall either way.)
if (deep || missed > n * 0.002 || ghost > n * 0.002) process.exit(1);
