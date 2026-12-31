/**
 * Off the ferry, and reloading: how far you can get from every part of the crossing, folding the kite, what the network can carry, and guns that fill themselves.
 *   npx tsx tools/wf-ferry.ts      WF_HIGH=300 to compare with another height
 */
import { AMMO, FERRY, GUNS, KITE_FOLD, SQUALL } from '../client/src/windfall/sim/config';
import { BIT, Game, idle, type Input, type Player } from '../client/src/windfall/sim/game';
import { DISTRICTS, ground } from '../client/src/windfall/sim/island';
import { packSnap, unpackSnap } from '../client/src/windfall/net/protocol';
if (process.env.WF_HIGH) (FERRY as { height: number }).height = Number(process.env.WF_HIGH); // to compare with another height
let bad = 0;
const ok = (name: string, yes: boolean, info: unknown = '') => { if (!yes) bad++; console.log(`${yes ? 'ok  ' : 'FAIL'} ${name}${info === '' ? '' : `  ${JSON.stringify(info)}`}`); };
const fresh = (seed: number) => { const g = new Game(seed, [{ name: 'A', skin: 0, bot: false }], 1); for (const p of g.players) if (p.idx) { p.bot = null; if (p.idx < 99) p.mode = 'out'; } return g; };
const step = (g: Game, p: Player, i: Partial<Input>) => { p.input = { ...idle(), ...i }; g.step(); g.events = []; };
/** Jump `k` of the way across and make for a place: the kite out straight away, or only at the end. */
function trip(seed: number, k: number, to: { x: number; z: number }, early: boolean): { short: number; secs: number; at: number } {
  const g = fresh(seed), p = g.players[0]!;
  while (g.ferryAt().k < k) step(g, p, {});
  const t0 = g.time; let best = 1e9, n = 0;
  while ((p.mode as string) !== 'ground' && n++ < 30 * 170) {
    const d = Math.hypot(to.x - p.x, to.z - p.z); best = Math.min(best, d);
    step(g, p, { yaw: Math.atan2(-(to.x - p.x), -(to.z - p.z)), pitch: 0, mz: d > 5 ? 1 : 0, bits: n === 1 || (early && n === 5) ? BIT.jump : 0 });
  }
  return { short: best, secs: g.time - t0, at: g.time };
}
// ---- every town, from the best moment of several crossings, by falling first and by kite all the way
for (const [how, early] of [['falling, kite at the end', false], ['kite all the way', true]] as const) {
  let got = 0, all = 0, late = 0, slow = 0; const missed: string[] = [];
  for (const seed of [3, 11, 29]) for (const d of DISTRICTS) {
    const f = fresh(seed).ferry, along = Math.max(0.07, Math.min(0.93, ((d.x - f.x) * f.dx + (d.z - f.z) * f.dz) / f.len));
    const r = trip(seed, along, d, early); all++; if (r.short < 12) got++; else missed.push(`${d.id} by ${Math.round(r.short)}`);
    late = Math.max(late, r.at); slow = Math.max(slow, r.secs);
  }
  ok(`${how}: towns reached`, got / all > (early ? 0.99 : 0.85), { got, of: all, slowest: Math.round(slow), missed: missed.slice(0, 6) });
  if (!early) ok('everyone who falls first is down before the Squall moves', late < SQUALL[0].wait, Math.round(late));
}
// ---- folding the kite
{
  const g = fresh(5), p = g.players[0]!; while (g.ferryAt().k < 0.5) step(g, p, {});
  step(g, p, { bits: BIT.jump }); step(g, p, {}); step(g, p, { bits: BIT.jump }); const open = p.mode; for (let i = 0; i < 20; i++) step(g, p, {});
  step(g, p, { bits: BIT.jump }); const shut = p.mode, y = p.y; for (let i = 0; i < 90; i++) step(g, p, { pitch: -1.2 });
  ok('Space opens it, and folds it again up high', open === 'kite' && shut === 'dive' && y - p.y > 70, { open, shut, fell: Math.round(y - p.y) });
  while ((p.mode as string) === 'dive') step(g, p, { pitch: -1.2 }); const h = p.y - ground(p.x, p.z); step(g, p, {}); step(g, p, { bits: BIT.jump });
  ok('near the ground it opens by itself and stays open', p.mode === 'kite' && h < KITE_FOLD, Math.round(h));
  while ((p.mode as string) === 'kite') step(g, p, {}); ok('and lands unhurt', p.mode === 'ground' && p.hp === 100, p.hp);
}
// ---- the network carries that height
{
  const g = fresh(5), q = g.players[1]!; Object.assign(q, { mode: 'dive', x: 12.3, y: FERRY.height + 8, z: -45.6 });
  const b = packSnap(g, g.players[0]!, 0, [q], []) as unknown as Uint8Array, s = unpackSnap(b) as unknown as { others: Array<{ idx: number; y: number }> }, o = s.others.find((k) => k.idx === 1)!;
  ok('others are seen at their true height', Math.abs(o.y - q.y) < 0.03, o.y);
}
// ---- an empty gun fills itself, at once, with nobody touching R
for (const [id, d] of Object.entries(GUNS)) {
  const g = fresh(5), p = g.players[0]!; Object.assign(p, { mode: 'ground', x: 0, z: 40, y: g.world.support(0, 40, 200), onFloor: true });
  p.items[0] = { k: 'gun', id, g: 1, mag: 1 }; p.ammo[d.ammo] = AMMO[d.ammo].cap; const it = p.items[0] as { mag: number };
  for (let i = 0; i < 15; i++) step(g, p, { slot: 1, pitch: 0.6 });
  step(g, p, { slot: 1, pitch: 0.6, bits: BIT.fire }); let n = 0; while (it.mag > 0 && n++ < 9) step(g, p, { slot: 1, pitch: 0.6, bits: BIT.fire });
  let began = 0, done = 0; for (let i = 1; i < 260 && !done; i++) { step(g, p, { slot: 1, pitch: 0.6 }); if (!began && p.reload > 0) began = i; if (it.mag === d.mag) done = i; }
  ok(`${d.name}: starts at once and fills up`, began > 0 && began / 30 <= 0.27 && done > 0, { starts: +(began / 30).toFixed(2), full: +(done / 30).toFixed(2) });
}
console.log(bad ? `${bad} FAILED` : 'all good'); process.exit(bad ? 1 : 0);
