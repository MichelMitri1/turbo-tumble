/** People left to themselves, fleeing and wandering: how often do they fall for no reason? npx tsx try-roam.ts [seconds] [seeds] */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
const lib0 = await init(); for (const c of lib0.meta.clips) if ((process.env.DROP ?? '').split(',').includes(c.name)) (c as { set: string }).set = 'none';
const lib = lib0, who = shape(process.env.WHO ?? 'm08'), secs = Number(process.argv[2] ?? 30), n = Number(process.argv[3] ?? 4);
const only = process.argv.slice(4), base = Number(process.env.SEED ?? 0), log = !!process.env.LOG;
for (const mood of ['calm', 'flee', 'back', 'cower', 'hunt', 'rush', 'limp', 'hop'] as const) {
  if (only.length && !only.includes(mood)) continue;
  const why: Record<string, number> = {}; let falls = 0, dist = 0, vm = 0, err = 0, k = 0, stuck = 0;
  for (let seed = 1 + base; seed <= n + base; seed++) {
    const s = new Sim(LEVELS.flat!, KINDS, lib, seed), a = s.spawn(who, new Vector3(0, 0, 0), seed), T = new Vector3(3, 1.6, 0);
    s.threat = T; if (mood === 'hunt' || mood === 'rush') a.infected = true, a.rush = mood === 'rush' ? 0.9 : 0;
    if (mood === 'limp') a.cond.leg[0] = 0.5; if (mood === 'hop') a.cond.leg[1] = 0.1;
    let last = a.falls, p = a.rag.com.clone(); const tail: string[] = [];
    for (let f = 0; f < 60 * secs; f++) {
      if (f % 240 === 0) T.set(Math.sin(f + seed) * 6, 1.6, Math.cos(f * 1.7 + seed) * 6);
      if (mood === 'flee' || mood === 'back' || mood === 'cower') { a.mood = mood; a.moodT = 0.5; } else if (mood === 'limp' || mood === 'hop') { a.mood = 'flee'; a.moodT = 0.5; if (mood === 'hop') a.cond.leg[1] = 0.1; else a.cond.leg[0] = 0.5; a.cond.pain = 0.3; }
      s.tick(); s.drain();
      if (log) { const g = a.goal, x = a as unknown as { swing: unknown; pin: number; streak: number }; if (f % 4 === 0) tail.push(`v${a.speed.toFixed(1)} g${Math.hypot(g.vx, g.vz).toFixed(1)} plan${Math.hypot(a.mp.vel.x, a.mp.vel.z).toFixed(1)} dir${Math.round((Math.atan2(a.mp.vel.x, a.mp.vel.z) - Math.atan2(a.rag.comV.x, a.rag.comV.z)) * 57.3)} yawErr${Math.round((g.yaw - a.mp.yaw) * 57.3)} over${a.rag.over.toFixed(2)} feet${a.rag.down.map(Number).join('')} pin${x.pin.toFixed(1)} sw${x.swing ? 1 : 0} err${(a.rag.p[0]!.distanceTo(a.pose.p[0]!) * 100).toFixed(0)}`); if (tail.length > 9) tail.shift(); }
      if (a.falls > last) { if (log) console.log(`-- seed ${seed} t ${(f / 60).toFixed(1)} ${a.why}\n   ` + tail.join('\n   ')); falls++; last = a.falls; const w = `${a.why} v${a.speed.toFixed(0)}`; why[w] = (why[w] ?? 0) + 1; }
      dist += a.rag.com.distanceTo(p); p.copy(a.rag.com); vm = Math.max(vm, a.speed); if (a.phase === 'up') { err += a.rag.p[0]!.distanceTo(a.pose.p[0]!); k++; if (a.speed < 0.05) stuck++; }
    }
    s.dispose();
  }
  console.log(mood.padEnd(6), 'falls', falls, 'per min', (falls / (secs * n / 60)).toFixed(1), 'avg speed', (dist / secs / n).toFixed(2), 'max', vm.toFixed(1), 'hip err', (err / k * 100).toFixed(1) + 'cm', 'still', (stuck / k * 100).toFixed(0) + '%', JSON.stringify(why));
}
