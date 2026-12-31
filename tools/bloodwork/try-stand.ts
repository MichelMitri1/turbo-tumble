import { init, person, LEVELS, KINDS, Film } from './bench';
import { Level, H } from '../../client/src/bloodwork/sim/level';
import { Ragdoll, HOOKS } from '../../client/src/bloodwork/sim/ragdoll';
import { MotionPlayer } from '../../client/src/bloodwork/sim/motion';
import { Pose } from '../../client/src/bloodwork/sim/pose';
const lib = await init(); const body = person('m08');
if (0) console.log('mass', body.mass.toFixed(1), 'flex0', body.flex0.map((x) => x.toFixed(2)).join(' '), 'elbow axis', body.hinge[5]!.toArray().map((x) => x.toFixed(2)), 'align·Y', body.align[5]!.clone().invert(), 'sole', body.sole[0].map((s) => s.toArray().map((x) => x.toFixed(2)).join()));
const out = process.argv[2]!;
for (const [name, v] of [['stand', [0, 0, 0]], ['walk', [0, 1.2, 0]], ['run', [0, 3.4, 0]], ['turn', [1, 0, 1.57]], ['back', [0, -0.8, 0]], ['side', [0.8, 0, 0]]] as const) {
  const lvl = new Level(LEVELS.flat!, KINDS); const mp = new MotionPlayer(lib, body.legLen / 0.87, 1); const pose = new Pose(body);
  mp.update(0, { vx: 0, vz: 0, yaw: 0, sets: ['idle'] }); mp.apply(pose, body);
  const rag = new Ragdoll(lvl, body, pose); const film = new Film(LEVELS.flat!, body);
  const pit = [0, 0, 0]; let vm = 0; let err = 0, n = 0, over = -9, slip = 0, sp = 0; const t0 = performance.now(); const F = 6;
  for (let f = 0; f < 60 * F; f++) {
    const go = f > 60; const goal = go ? { vx: v[0], vz: v[1], yaw: v[2], sets: ['idle', 'move'] as const } : { vx: 0, vz: 0, yaw: 0, sets: ['idle', 'move'] as const };
    mp.update(1 / 60, goal); mp.follow(rag.p[0]!, 1 / 60); mp.apply(pose, body); rag.slack = 0.05 + 0.09 * mp.vel.length();
    for (let s = 0; s < 2; s++) { rag.step(pose); lvl.world.step(lvl.events, HOOKS); }
    rag.read(); for (let i = 0; i < 16; i++) err += rag.p[i]!.distanceTo(pose.p[i]!); n += 16; over = Math.max(over, rag.over); sp = Math.hypot(rag.comV.x, rag.comV.z);
    if (f % 6 === 0) film.shoot(rag); { const pt = (q: {x:number;y:number;z:number;w:number}) => Math.asin(2*(q.y*q.z+q.w*q.x)) ; if (f > 120) { pit[0] += pt(rag.q[2]!); pit[1] += pt(pose.q[2]!); pit[2]++; vm = Math.max(vm, Math.hypot(rag.comV.x, rag.comV.z)); } }
  }
  console.log(name.padEnd(6), 'track err', (err / n * 100).toFixed(1), 'cm  over max', over.toFixed(3), 'speed', sp.toFixed(2), 'root', mp.pos.toArray().map((x) => x.toFixed(1)).join(), 'com', rag.com.toArray().map((x) => x.toFixed(2)).join(), 'vmax', vm.toFixed(1), 'chest pitch', (pit[0]!/pit[2]!).toFixed(2), 'want', (pit[1]!/pit[2]!).toFixed(2), 'cuts', mp.transitions, 'ms/simsec', ((performance.now() - t0) / F).toFixed(0));
  film.save(`${out}/${name}.json`); lvl.dispose(); void H; void slip;
}
