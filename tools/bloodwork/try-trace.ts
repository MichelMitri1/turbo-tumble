import { Quaternion, Vector3 } from 'three';
import { init, KINDS, LEVELS, person, skinData } from './bench';
import { Sim } from '../../client/src/bloodwork/sim/sim';
import { HitSkin } from '../../client/src/bloodwork/sim/rig';
const lib = await init(), id = 'f08', b = person(id), s = new Sim(LEVELS.flat!, KINDS, lib, 5), a = s.spawn({ body: b, skin: new HitSkin(skinData(id, b)) }, new Vector3(), 0);
const R = a.rag as unknown as { muscle: (i: number, t: unknown) => void; range: (i: number) => void; hold: (t: unknown) => void; twist: (i: number, j: Vector3) => void; q: Quaternion[]; w: Vector3[]; step: (t: unknown) => void; p: Vector3[] };
let who = ''; const sum: Record<string, Vector3> = {}; const tw = R.twist.bind(R);
R.twist = (i, j) => { if (i === 5) (sum[who] ??= new Vector3()).add(j); tw(i, j); };
for (const k of ['muscle', 'range', 'hold'] as const) { const f = (R[k] as (...x: unknown[]) => void).bind(R); (R as unknown as Record<string, unknown>)[k] = (...x: unknown[]) => { who = k + (k === 'hold' ? '' : x[0]); f(...x); }; }
let steps = 0; const st = R.step.bind(R); R.step = (t) => { steps++; st(t); };
const bone = b.dir[6]!.clone();
for (let i = 0; i < 150; i++) { s.tick(); if (i < 84) { for (const k in sum) sum[k]!.set(0, 0, 0); steps = 0; continue; }
  if (i % 3) continue; const rel = (q: Quaternion[], c: number, p: number): string => { const e = q[p]!.clone().invert().multiply(q[c]!), t = a.pose.q[p]!.clone().invert().multiply(a.pose.q[c]!); const d = t.clone().multiply(e.invert()); if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w); return [d.x, d.y, d.z].map((x) => Math.round(x * 114.6)).join(','); };
  console.log(i, 'steps', steps, 'elbow err', rel(R.q, 5, 4), 'wrist err', rel(R.q, 6, 5), 'w', R.w[5]!.toArray().map((x) => x.toFixed(1)).join(','), '|', Object.entries(sum).map(([k, v]) => k + ' ' + v.clone().divideScalar(steps / 120).toArray().map((x) => x.toFixed(2)).join(',')).join(' | ')); for (const k in sum) sum[k]!.set(0, 0, 0); steps = 0; }
void bone;
