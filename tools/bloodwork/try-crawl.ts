/** People who have lost the use of a leg: what they do next, how far they get, and a film of it. try-crawl.ts <out dir> [case…]
 *  Cases: foot shin thigh both shot2 arm supine zshin zboth hop zhop. LV=flat|slope|wall|props, WHO=m08, SEED=3, SECS=24, LOG=1 */
import { Vector3 } from 'three';
import { Film, init, KINDS, LEVELS, shape } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { N, P, PARTS } from '../../client/src/bloodwork/sim/body';
const lib = await init(), E = process.env, out = process.argv[2] ?? '', lv = E.LV ?? 'flat', secs = Number(E.SECS ?? 24);
const who = (E.WHO ?? 'm08').split(','), seeds = (E.SEED ?? '3').split(',').map(Number);
const OFF: Record<string, number[]> = { foot: [P.footL], shin: [P.shinL], thigh: [P.shinR], both: [P.shinL, P.shinR], arm: [P.shinL], supine: [P.footR], zshin: [P.shinR], zboth: [P.shinL, P.shinR], hop: [P.footL], zhop: [P.shinR], hopR: [P.footR] };
for (const c of process.argv.slice(3).length ? process.argv.slice(3) : ['foot', 'shin', 'both', 'shot2', 'arm', 'zshin', 'zboth', 'hop']) for (const id of who) for (const seed of seeds) {
  const s = new Sim(LEVELS[lv]!, KINDS, lib, seed), a = s.spawn(shape(id), new Vector3(0, lv === 'slope' ? s.level.ground(0, 4, 0, 9) ?? 0 : 0, 0), seed), film = new Film(LEVELS[lv]!, a.body), T = new Vector3(0, 1.6, 3); s.threat = T;
  if (c[0] === 'z') (a.infected = true), (a.rush = 0.5), T.set(6, 1.6, 0);
  for (let f = 0; f < 60; f++) s.tick();
  const cut = (i: number): void => s.sever(a, i, a.body.origin[i]!.clone().addScaledVector(a.body.dir[i]!, a.body.len[i]! * (PARTS[i]!.id.startsWith('foot') ? 0 : 0.35)), a.rag.p[i]!.clone(), new Vector3(0.2, 0, -1).normalize(), 0.6, false);
  for (const i of OFF[c] ?? []) cut(i);
  if (c === 'shot2') (a.cond.leg[0] = 0.1), (a.cond.leg[1] = 0.2), (a.cond.pain = 0.7), a.alarm(1, (s as unknown as { senses(x: unknown): never }).senses(a));
  if (c === 'arm') a.cond.arm[0] = 0.1;
  if (c.includes('hop')) a.cond.hops = true; else a.cond.hops = false;
  if (c === 'supine') a.rag.bodies.forEach((b) => b.applyImpulse({ x: 0, y: 0, z: -b.mass() * 2.4 }, true));
  let first = -1, up = -1, out0 = -1, far = 0, crawlT = 0, hopT = 0, hopD = 0, g = 0, spin = 0, slip = 0, slipN = 0, shake = 0, falls = a.falls; const p = a.rag.com.clone(), hand = [new Vector3(), new Vector3()], turns: string[] = []; let was = '';
  for (let f = 0; f < 60 * secs; f++) {
    s.tick(); s.drain(); const now = a.crawl.on ? 'crawl' : a.phase; if (now !== was) turns.push(`${(f / 60).toFixed(1)}:${now}${now === 'falling' ? ` (${a.why}, st ${a.cond.stamina.toFixed(2)})` : ''}`), (was = now);
    const d = Math.hypot(a.rag.com.x - p.x, a.rag.com.z - p.z); p.copy(a.rag.com);
    if (a.crawl.on) { if (first < 0) first = f / 60; crawlT += 1 / 60; far += d; for (let i = 0; i < N; i++) if (a.rag.piece[i] === 0) spin = Math.max(spin, a.rag.w[i]!.length()); shake += a.rag.w[P.head]!.length() / 60;
      for (const k of [0, 1] as const) { const h = a.rag.p[k ? P.handR : P.handL]!, G = (a.crawl as unknown as { hands: { down: boolean }[] }).hands[k]!; if (G.down && a.rag.touching[k ? P.handR : P.handL]) { slip += Math.hypot(h.x - hand[k]!.x, h.z - hand[k]!.z); slipN += 1 / 60; } hand[k]!.copy(h); } }
    if (a.phase === 'up' && f > 30) { if (up < 0) up = f / 60; hopT += 1 / 60; hopD += d; }
    for (let i = 1; i < N; i++) if (!a.rag.cut[i]) g = Math.max(g, a.rag.toWorld(PARTS[i]!.parent, a.body.offset[i]!, new Vector3()).distanceTo(a.rag.p[i]!));
    if (out0 < 0 && a.cond.awake < 0.3) out0 = f / 60; if (f % Number(E.EVERY ?? 30) === 0) film.shoot(a.rag);
    if (E.RISE && (a.phase === 'rising' || (a.phase === 'up' && a.t < 0.5)) && f % 6 === 0) { const g = a.rag.p[a.cond.lostLeg[0] ? P.footR : P.footL]!, c = a.rag.com, w = a.pose.p[a.cond.lostLeg[0] ? P.footR : P.footL]!; console.log((f / 60).toFixed(1), a.phase, 'com-foot', (c.x - g.x).toFixed(2), (c.z - g.z).toFixed(2), 'v', a.rag.comV.x.toFixed(2), a.rag.comV.y.toFixed(2), a.rag.comV.z.toFixed(2), 'hip', a.rag.p[0]!.y.toFixed(2), a.pose.p[0]!.y.toFixed(2), 'hip off', (a.pose.p[0]!.x - a.rag.p[0]!.x).toFixed(2), (a.pose.p[0]!.z - a.rag.p[0]!.z).toFixed(2), 'foot off', (w.x - g.x).toFixed(2), (w.y - g.y).toFixed(2), (w.z - g.z).toFixed(2), 'reach', a.rag.reach.toFixed(2), 'down', a.rag.down.map(Number).join(''), 'lean', (a as unknown as { leanX: number }).leanX.toFixed(2), (a as unknown as { leanZ: number }).leanZ.toFixed(2), a.why); }
    if (E.LOG && f % 30 === 0) console.log((f / 60).toFixed(1), now, 'v', a.speed.toFixed(2), 'far', far.toFixed(2), 'yaw', a.crawl.yaw.toFixed(2), 'prone', a.crawl.prone, 'stuck', a.crawl.stuck.toFixed(1), 'as', a.rag.assist.toFixed(2), 'st', a.cond.stamina.toFixed(2), 'aw', a.cond.awake.toFixed(2), 'arm', a.cond.arm.map((x) => x.toFixed(1)).join(), 'com', a.rag.com.y.toFixed(2), 'poly', a.rag.poly.length, 'over', a.rag.over.toFixed(2), a.why);
  }
  console.log(`${c.padEnd(7)}${id} s${seed}  crawls from ${first.toFixed(1)} s, ${crawlT.toFixed(0)} s, ${far.toFixed(1)} m (${(far / (crawlT + 0.01)).toFixed(2)} m/s)  on one leg ${hopT.toFixed(0)} s, ${hopD.toFixed(1)} m, falls ${a.falls - falls}  out ${out0.toFixed(0)}  gap ${(g * 100).toFixed(1)} cm  spin ${spin.toFixed(0)}  head ${(shake / (crawlT + 0.01)).toFixed(1)} rad/s  hand slip ${((slip / (slipN + 0.01)) * 100).toFixed(0)} cm/s  | ${turns.join(' ')}`);
  if (out) film.save(`${out}/${c}-${id}-${seed}.json`); s.dispose();
}
