/** Windfall's squad rules without a browser: winded, helped up, fading, wiped out, and odd seats in a lobby. Usage: tsx tools/wf-squad.ts */
import { BIT, Game, hull, pivot, readOrder, type Input, type Player } from '../client/src/windfall/sim/game';
import { WIND } from '../client/src/windfall/sim/config';
import { ground } from '../client/src/windfall/sim/island';
let bad = 0;
const ok = (name: string, pass: boolean, note: unknown = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, typeof note === 'string' ? note : JSON.stringify(note)); };
const field = (() => { const g = new Game(5, []); for (let r = 40; r < 1000; r += 11) for (let k = 0; k < 24; k++) { const x = Math.cos(k * 0.262) * r, z = Math.sin(k * 0.262) * r, y = ground(x, z); let good = y > 3; for (let i = -4; i <= 4 && good; i++) for (let j = -4; j <= 4 && good; j++) { const h = ground(x + i * 4, z + j * 4); if (Math.abs(h - y) > 1.2 || Math.abs(g.world.support(x + i * 4, z + j * 4, y + 30) - h) > 0.1) good = false; } if (good) return [x, z] as const; } throw new Error('no field'); })();
const [X, Z] = field;
/** Two squads of four on a field: ours 0–3, theirs 4–7; only those asked for are there. */
function meet(here: number[], seed = 5): { g: Game; p: Player[] } {
  const g = new Game(seed, Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, skin: i, bot: false })), 4);
  g.squall.left = 1e6;
  for (const q of g.players) { q.bot = null; q.mode = 'out'; q.hp = 0; }
  here.forEach((i, k) => { const q = g.players[i]!; Object.assign(q, { mode: 'ground', hp: 100, shield: 0, onFloor: true, x: X + (i < 4 ? k * 1.2 : 0), z: Z + (i < 4 ? 0 : -14), vx: 0, vy: 0, vz: 0 }); q.y = ground(q.x, q.z); });
  return { g, p: g.players };
}
const go = (g: Game, secs: number, keys: Record<number, Partial<Input>> = {}, seen: string[] = []) => { for (let t = 0; t < secs * 30; t++) { for (const q of g.players) if (!q.bot) q.input = { ...q.input, seq: q.input.seq + 1, mx: 0, mz: 0, bits: 0, piece: 0, ...keys[q.idx] }; g.step(); for (const e of g.events) if (['down', 'help', 'up', 'out', 'win', 'mark'].includes(e.e)) seen.push(`${e.e}${'p' in e ? e.p : ''}${e.e === 'help' ? `>${e.who}` : e.e === 'out' ? `:${e.how}/${e.by}/${e.place}` : ''}`); g.events = []; } return seen; };
const floor = (g: Game, i: number, by = 4) => g.damage(g.players[i]!, 200, by, 'drover', [0, 0, 0]);

{ // Down rather than out, then helped up with one press.
  const { g, p } = meet([0, 1, 4]); p[0]!.items[0] = { k: 'gun', id: 'drover', g: 1, mag: 30 }; p[0]!.mats = [50, 0, 0];
  floor(g, 0); const seen = go(g, 1);
  ok('with a mate standing you are winded, not out', p[0]!.down && p[0]!.mode === 'ground' && seen.includes('down0') && p[4]!.kills === 0, seen);
  ok('and keep what you carry', p[0]!.items[0]?.k === 'gun' && p[0]!.mats[0] === 50);
  ok('you fade slowly', p[0]!.hp < 99 && p[0]!.hp > 97, p[0]!.hp);
  const at = p[0]!.x; go(g, 1, { 0: { yaw: -Math.PI / 2, mz: 1, bits: BIT.sprint | BIT.jump | BIT.fire, slot: 1 } });
  ok('you can crawl, but not run, jump or shoot', Math.abs(p[0]!.x - at) > 0.8 && Math.abs(p[0]!.x - at) < WIND.crawl + 0.2 && p[0]!.onFloor && (p[0]!.items[0] as { mag: number }).mag === 30, p[0]!.x - at);
  const hp = p[0]!.hp; go(g, 0.04, { 1: { bits: BIT.use, mz: 1 } }); const more = go(g, 0.3, { 1: { mz: 1 } });
  ok('one press starts it, even with a run key still held', p[1]!.helps === 0, more);
  go(g, 2); ok('no fading while somebody helps', Math.abs(p[0]!.hp - hp) < 0.2, [hp, p[0]!.hp]);
  const s = go(g, WIND.help); ok('and up you get', !p[0]!.down && p[0]!.hp === WIND.back && s.includes('up0') && p[1]!.helps === -1, s);
  floor(g, 0); go(g, 1); ok('the second time you fade faster', p[0]!.hp < 98 && p[0]!.hp > 96.5, p[0]!.hp);
}
{ // Letting go, and nobody coming.
  const { g, p } = meet([0, 1, 4]); floor(g, 0); go(g, 1); go(g, 0.04, { 1: { bits: BIT.use } }); go(g, 2); const s = go(g, 0.2, { 1: { mx: 1 } });
  ok('walking off lets go, and it starts over', p[1]!.helps === -1 && p[0]!.aid === 0 && s.includes('help1>-1'), s);
  go(g, 0.04, { 1: { bits: BIT.use } }); go(g, 1); g.damage(p[1]!, 200, 4, 'drover', [0, 0, 0]); const w = go(g, 0.1);
  ok('the last one standing goes straight out, and the rest with them', p[0]!.mode === 'out' && p[1]!.mode === 'out' && w.length === 0 ? true : p[0]!.mode === 'out' && p[1]!.mode === 'out', w);
  ok('whoever put them down is credited with both', p[4]!.kills === 2 && g.over && g.players[g.winner]!.team === 1, [p[4]!.kills, g.over]);
}
{ const { g, p } = meet([0, 1, 4]); floor(g, 0); const s = go(g, WIND.last[0] + 1); ok('nobody comes: out, by whoever put you down', p[0]!.mode === 'out' && s.some((e) => e.startsWith('out0:faded/4')) && p[4]!.kills === 1, s); }
{ const { g, p } = meet([0, 1, 4]); floor(g, 0); floor(g, 0); ok('a moment of mercy right after', p[0]!.hp === 100); go(g, 1); g.damage(p[0]!, 120, 5, 'drover', [0, 0, 0]); ok('after that you can be finished off', p[0]!.mode === 'out' && p[4]!.kills === 1 && p[5]!.kills === 0, [p[4]!.kills, p[5]!.kills]); }
{ const { g, p } = meet([0, 1, 4]); floor(g, 0); go(g, 1); g.order(p[0]!, { o: 'yield' }); ok('you may stop holding on', p[0]!.mode === 'out'); ok('and nothing else can be ordered while winded', (() => { const m = meet([0, 1, 4]); floor(m.g, 0); return !m.g.order(m.p[0]!, { o: 'spill', what: 0, n: 5 }) && !m.g.order(m.p[0]!, { o: 'emote', n: 1 }); })()); }
{ // On your own nothing has changed.
  const g = new Game(5, [], 1), q = g.players[0]!; q.mode = 'ground'; q.hp = 5; g.damage(q, 50, 1, 'drover', [0, 0, 0]); ok('alone, out is out', q.mode === 'out' && !q.down);
}
{ // In the air, in a car, in the sea.
  const { g, p } = meet([0, 1, 4]); Object.assign(p[0]!, { mode: 'kite', y: p[0]!.y + 25, onFloor: false }); floor(g, 0); go(g, 4); ok('shot under a kite you drop, winded, and live', p[0]!.down && p[0]!.onFloor && p[0]!.hp > 80, [p[0]!.mode, p[0]!.hp]);
  const r = g.world.rides[0]!; Object.assign(p[1]!, { mode: 'ride', ride: r.id, seat: 0 }); r.seats[0] = 1; Object.assign(p[2]!, { mode: 'ground', hp: 100, x: X, z: Z, y: ground(X, Z) }); floor(g, 1); ok('winded at the wheel, you fall out of the seat', p[1]!.down && r.seats[0] === -1 && p[1]!.ride === -1);
}
{ // Shots at somebody on the ground.
  const { g, p } = meet([0, 1, 4]); floor(g, 0); go(g, 1); const q = p[0]!, a = p[4]!, h = hull(q, q.y); let hits = 0;
  for (const [y, o] of [[(h.lo + h.hi) / 2, h.lean / 2], [h.head, h.out]] as const) { const tx = q.x - Math.sin(q.yaw) * o, tz = q.z - Math.cos(q.yaw) * o; let yaw = 0, pitch = 0; for (let k = 0; k < 6; k++) { const v = pivot(a, yaw), dx = tx - v[0], dz = tz - v[2]; yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(y - v[1], Math.hypot(dx, dz)); } const v = pivot(a, yaw), c = Math.cos(pitch); if (g.bodyRay(a, v, [-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c], 90)?.p === q) hits++; }
  ok('shots meet them where they are drawn', hits === 2, hits);
}
{ // Seats with gaps: two friends in one squad, one stranger in the next.
  const g = new Game(9, [{ name: 'A', skin: 1, bot: false }, { name: 'B', skin: 2, bot: false }, null, null, { name: 'C', skin: 3, bot: false }, null, null, null], 4), h = new Game(9, [{ name: 'A', skin: 1, bot: false }, { name: 'B', skin: 2, bot: false }, null, null, { name: 'C', skin: 3, bot: false }, null, null, null], 4);
  ok('empty seats go to bots, the same on both sides', g.players.length === 100 && !g.players[1]!.bot && !!g.players[2]!.bot && g.players[4]!.name === 'C' && g.players.every((q, i) => q.name === h.players[i]!.name && q.skin === h.players[i]!.skin));
}
ok('markers are checked on the way in', !!readOrder({ o: 'mark', at: [1, 2, 3] }) && !!readOrder({ o: 'mark', at: null }) && !readOrder({ o: 'mark', at: [1, 2, 1e9] }) && !readOrder({ o: 'mark', at: 'x' }) && !readOrder({ o: 'mark' }));
{ // Bots do it too: one goes down, another comes over.
  let up = 0; const N = 10, took: number[] = [];
  for (let k = 0; k < N; k++) { const g = new Game(40 + k, [], 4); g.squall.left = 1e6; for (const q of g.players) if (q.idx > 1 && q.idx !== 99) q.mode = 'out'; const [a, b] = g.players as [Player, Player]; for (const [q, d] of [[a, 0], [b, 25 + k * 2]] as const) { Object.assign(q, { mode: 'ground', hp: 100, x: X + d * 0.6, z: Z + d * 0.5, onFloor: true }); q.y = ground(q.x, q.z); } g.damage(a, 200, 99, 'drover', [0, 0, 0]); for (let t = 0; t < 40 * 30 && a.down; t++) g.step(); if (!a.down && a.mode === 'ground') { up++; took.push(Math.round(g.time)); } }
  ok('a bot helps a bot up', up >= N - 1, { up, of: N, took });
}
console.log(bad ? `${bad} FAILED` : 'all good'); process.exit(bad ? 1 : 0);
