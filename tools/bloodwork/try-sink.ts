/** What happens in the half second before a runner goes down. try-sink.ts <who> <seeds> */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
const lib = await init(), who = shape(process.argv[2] ?? 'f05'); let shown = 0;
for (let seed = 1; seed <= Number(process.argv[3] ?? 4) && shown < 3; seed++) {
  const s = new Sim(LEVELS.flat!, KINDS, lib, seed), a = s.spawn(who, new Vector3(), seed), T = new Vector3(3, 1.6, 0), tail: string[] = []; s.threat = T; let last = 0;
  for (let f = 0; f < 1800; f++) {
    if (f % 240 === 0) T.set(Math.sin(f + seed) * 6, 1.6, Math.cos(f * 1.7 + seed) * 6);
    a.mood = 'flee'; a.moodT = .5; s.tick(); s.drain(); const md = a.mood;
    const R = a.rag, W = a.pose, g = R.ground, kn = (p: { q: readonly import('three').Quaternion[] }, t: number, c: number): number => Math.round(p.q[t]!.angleTo(p.q[c]!) * 57.3);
    const x = a as unknown as { cond: { stamina: number; wind: number }; mp: { frame: number; rate: number; transitions: number; contact: number } };
    const low = [12, 15].map((i, k) => { const pts = who.body.sole[k as 0 | 1].map((c) => c.clone().applyQuaternion(R.q[i]!).add(R.p[i]!).y - g), t = who.body.sole[k as 0 | 1].map((c) => c.clone().applyQuaternion(W.q[i]!).add(W.p[i]!).y - g), n = new Vector3(0, 1, 0).applyQuaternion(R.q[i]!); return `${Math.min(...pts).toFixed(3)}<${Math.min(...t).toFixed(3)} up${n.y.toFixed(1)} f${R.footGround[k as 0 | 1].toFixed(2)}`; }).join(' ');
    if (f % 3 === 0) tail.push(`${md} ${a.goal.sets.join('+')} ${lib.meta.clips[lib.clipOf[Math.floor(a.mp.frame)]!]!.name}@${Math.floor(a.mp.frame - lib.meta.clips[lib.clipOf[Math.floor(a.mp.frame)]!]!.start)} mpHip${a.mp.hip.y.toFixed(2)} sink${(a.reflex as unknown as { sink: number }).sink.toFixed(2)} st${(a as unknown as { startle: number }).startle.toFixed(2)} ` +`v${a.speed.toFixed(1)} plan${Math.hypot(a.mp.vel.x, a.mp.vel.z).toFixed(1)} hipY ${(R.p[0]!.y - g).toFixed(2)}/${(W.p[0]!.y - g).toFixed(2)} vy${R.v[0]!.y.toFixed(1)} footL ${(R.p[12]!.y - g).toFixed(2)}/${(W.p[12]!.y - g).toFixed(2)} footR ${(R.p[15]!.y - g).toFixed(2)}/${(W.p[15]!.y - g).toFixed(2)} kneeL ${kn(R, 10, 11)}/${kn(W, 10, 11)} kneeR ${kn(R, 13, 14)}/${kn(W, 13, 14)} down${R.down.map(Number).join('')} want${x.mp.contact} over${R.over.toFixed(2)} slack${R.slack.toFixed(2)} tr${x.mp.transitions} rate${x.mp.rate.toFixed(2)} legs${R.legs.map((l) => l.toFixed(1)).join('/')} st${x.cond.stamina.toFixed(1)} g${g.toFixed(2)}`);
    if (tail.length > 12) tail.shift();
    if (a.falls > last) { last = a.falls; if (a.why === 'sunk' && shown < 3) { shown++; console.log(`-- seed ${seed} t ${(f / 60).toFixed(1)} ${a.why}\n` + tail.join('\n')); } }
  } s.dispose();
}
