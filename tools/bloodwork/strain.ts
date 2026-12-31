/** How far joints go past the end of their range, and how deep parts that are not neighbours press into each other.
 *  strain.ts <person,…> [case…]   (MIN=12 degrees that count as out of range, SEED=3) */
import { Vector3 } from 'three';
import { init, KINDS, LEVELS, shape } from './bench';
import { ROUNDS } from '../../client/src/bloodwork/sim/ballistics';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { ARMS, N, PARTS, P } from '../../client/src/bloodwork/sim/body';
import type { Actor } from '../../client/src/bloodwork/sim/actor';

type Case = { secs: number; from?: number; go?: (s: Sim, a: Actor) => void; tick?: (s: Sim, a: Actor, f: number) => void };
const at = (a: Actor, part: number, up: number, from: [number, number, number], s: Sim, r: (typeof ROUNDS)[keyof typeof ROUNDS]): void => { const t = a.rag.p[part]!.clone(); t.y += up; const o = t.clone().add(new Vector3(...from)); s.fire(o, t.sub(o).normalize(), r, 0); };
const off = (s: Sim, a: Actor, i: number, u: number): void => s.sever(a, i, a.body.origin[i]!.clone().addScaledVector(a.body.dir[i]!, a.body.len[i]! * u), a.rag.p[i]!.clone(), new Vector3(0.2, 0, -1).normalize(), 0.6, false);
export const CASES: Record<string, Case> = {
  stand: { secs: 6, tick: (_, a) => { a.setMood('calm'); (a as unknown as { wanderT: number }).wanderT = 9; } },
  walk: { secs: 10, tick: (_, a) => { a.mood = 'calm'; a.moodT = 0.5; if (!(a as unknown as { path: unknown[] }).path.length) (a as unknown as { wanderT: number }).wanderT = -1; } },
  flee: { secs: 8, tick: (s, a, f) => { if (f % 200 === 0) s.threat = new Vector3(Math.sin(f) * 6, 1.6, Math.cos(f * 1.7) * 6); a.mood = 'flee'; a.moodT = 0.5; } },
  rush: { secs: 8, go: (s, a) => { a.infected = true; a.rush = 0.8; s.threat = new Vector3(5, 1.6, 0); }, tick: (s, _, f) => { if (f % 160 === 0) s.threat = new Vector3(Math.sin(f) * 5, 1.6, Math.cos(f) * 5); } },
  afraid: { secs: 8, go: (s) => { s.threat = new Vector3(0, 1.6, 1.4); }, tick: (_, a) => { a.setMood('scared' as never); } },
  chest: { secs: 8, go: (s, a) => at(a, P.chest, 0.1, [0.4, 0, 3], s, ROUNDS.pistol) },
  leg: { secs: 8, go: (s, a) => at(a, P.thighL, -0.2, [0, 0, 3], s, ROUNDS.pistol) },
  shove: { secs: 8, go: (s, a) => s.shove(a.rag.p[P.chest]!.clone().add(new Vector3(0, 0.1, 0.8)), new Vector3(0, 0, -1), 90, 1.7) },
  side: { secs: 8, go: (s, a) => s.shove(a.rag.p[P.chest]!.clone().add(new Vector3(0.8, 0.1, 0)), new Vector3(-1, 0, 0), 90, 1.7) },
  dead: { secs: 5, go: (s, a) => at(a, P.head, 0.13, [0.5, 0.2, 3], s, ROUNDS.heavy) },
  blast: { secs: 6, go: (s, a) => s.blast(a.rag.p[0]!.clone().add(new Vector3(0.6, -0.7, 0.8))) },
  shotgun: { secs: 6, go: (s, a) => at(a, P.chest, 0.05, [0.2, 0.1, 1.6], s, ROUNDS.shot) },
  crawl: { secs: 14, go: (s, a) => { off(s, a, P.shinL, 0.35); a.cond.hops = false; } },
  haul: { secs: 10, go: (s, a) => at(a, P.head, 0.13, [0.5, 0.2, 3], s, ROUNDS.heavy), tick: (s, a, f) => { if (f < 150) return; if (f === 150) s.grab = { who: a, part: P.shinR, prop: null, local: new Vector3(), to: a.rag.p[P.shinR]!.clone() }; const t = (f - 150) / 60, g = s.grab; if (g) g.to.set(Math.sin(t * 1.3) * 1.6, 0.7 + 0.3 * Math.sin(t * 2.1), 1.2 - t * 0.7); } },
  hop: { secs: 20, go: (s, a) => { off(s, a, P.footR, 0); a.cond.hops = true; } },
};
const MIN = Number(process.env.MIN ?? 12), D = 180 / Math.PI, HOP = PARTS.map((_, a) => PARTS.map((_, b) => { const up = (i: number): number[] => (i < 0 ? [] : [i, ...up(PARTS[i]!.parent)]), A = up(a), B = up(b), m = A.find((x) => B.includes(x))!; return A.indexOf(m) + B.indexOf(m); }));
export interface Strain { twist: number; side: number; bend: number; deep: number; what: { twist: string; side: string; bend: string; deep: string } }
const g = { twist: 0, swing: 0, side: 0 }, t = { twist: 0, swing: 0, side: 0 };
/** Degrees past the end (what the captured motion itself asks for is not past it), and depth in cm. */
export function strain(a: Actor, o: Strain): void {
  const r = a.rag, B = a.body, gauge = (r as unknown as { gauge(i: number, q: unknown, o: object): void }).gauge.bind(r); r.read();
  const more = (k: 'twist' | 'side' | 'bend' | 'deep', v: number, name: string): void => { if (v > o[k]) (o[k] = v), (o.what[k] = name); };
  for (let i = 1; i < N; i++) {
    if (r.cut[i]) continue; const d = PARTS[i]!, live = r.piece[i] === 0 && r.strength[i]! > 0.2; gauge(i, r.q[d.parent]!.clone().invert().multiply(r.q[i]!), g); if (live) gauge(i, a.pose.q[d.parent]!.clone().invert().multiply(a.pose.q[i]!), t);
    more('twist', (Math.abs(g.twist) - Math.max(d.range.twist, live ? Math.abs(t.twist) : 0)) * D, d.id);
    if (d.range.hinge) { more('side', (Math.abs(g.side) - Math.max(0.03, live ? Math.abs(t.side) : 0)) * D, d.id); more('bend', Math.max(Math.min(-B.flex0[i]! - 0.05, live ? t.swing : 9) - g.swing, g.swing - Math.max(d.range.hinge - B.flex0[i]!, live ? t.swing : -9)) * D, d.id); }
    else more('bend', (g.swing - Math.max(d.range.cone, live ? t.swing : 0)) * D, d.id);
  }
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
    if (HOP[i]![j]! < 2 || r.piece[i] !== r.piece[j] || (r.upright && [ARMS[0][0], ARMS[1][0]].includes(j as never) && i === P.abdomen)) continue;
    const c = r.colliders[i]!.contactCollider(r.colliders[j]!, 0); if (c) more('deep', -c.distance * 100, `${PARTS[i]!.id}–${PARTS[j]!.id}`);
  }
}
export const fresh = (): Strain => ({ twist: 0, side: 0, bend: 0, deep: 0, what: { twist: '', side: '', bend: '', deep: '' } });
/** One person through one case: the worst of each, and the share of the time anything is clearly wrong (%). */
export function through(lib: Awaited<ReturnType<typeof init>>, id: string, name: string, seed: number): { bad: number; worst: Strain; stuck: [string, number][] } {
  const c = CASES[name]!, s = new Sim(LEVELS.flat!, KINDS, lib, seed), a = s.spawn(shape(id), new Vector3(), 0.4), o = fresh(), stuck = new Map<string, number>(); let bad = 0; const count = (k: string): void => void stuck.set(k, (stuck.get(k) ?? 0) + 1);
  s.threat = new Vector3(0, 1.6, 3); for (let f = 0; f < 60; f++) s.tick(); c.go?.(s, a);
  for (let f = 1; f <= c.secs * 60; f++) {
    c.tick?.(s, a, f); s.tick(); s.drain(); if (Number.isNaN(a.rag.com.x) || a.pose.q.some((q) => Number.isNaN(q.x))) { s.dispose(); return { bad: 100, worst: o, stuck: [['broken numbers', f]] }; }
    const m = fresh(); strain(a, m); if (m.twist > MIN || m.side > MIN || m.bend > MIN || m.deep > 1.5) bad++; for (const k of ['twist', 'side', 'bend'] as const) if (m[k] > MIN) count(`${m.what[k]}.${k}`); if (m.deep > 1.5) count(m.what.deep);
    for (const k of ['twist', 'side', 'bend', 'deep'] as const) if (m[k] > o[k]) (o[k] = m[k]), (o.what[k] = `${m.what[k]}@${(f / 60).toFixed(1)}`);
  }
  s.dispose(); return { bad: (100 * bad) / (c.secs * 60), worst: o, stuck: [...stuck].sort((x, y) => y[1] - x[1]) };
}
if (/strain[^/]*\.mjs$/.test(process.argv[1] ?? '')) {
  const lib = await init(), who = (process.argv[2] ?? 'm08').split(','), cases = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(CASES);
  for (const id of who) for (const name of cases) { const r = through(lib, id, name, Number(process.env.SEED ?? 3)); console.log(id, name.padEnd(8), (['twist', 'side', 'bend', 'deep'] as const).map((k) => `${k} ${r.worst[k].toFixed(1).padStart(5)} ${r.worst.what[k].padEnd(18)}`).join(' '), `bad ${r.bad.toFixed(0)}%`, r.stuck.slice(0, 2).map(([k, n]) => `${k} ${n}`).join(' ')); }
}
