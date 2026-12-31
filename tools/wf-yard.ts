/**
 * The practice yard: targets move, fall and get up, and the advice on mouse speed is right for hands of every kind.
 *   npx tsx tools/wf-yard.ts
 */
import { BIT, Game, idle } from '../client/src/windfall/sim/game';
import { Hand, Yard } from '../client/src/windfall/sim/yard';
let bad = 0;
const ok = (name: string, yes: boolean, info: unknown = '') => { if (!yes) bad++; console.log(`${yes ? 'ok  ' : 'FAIL'} ${name}${info === '' ? '' : `  ${JSON.stringify(info)}`}`); };
let r0 = 7; const rnd = () => ((r0 = (r0 * 16807) % 2147483647) / 2147483647), gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.2832 * rnd());
/** A hand used to `ideal`, playing at `speed`: one quick turn that lands 95% of the way if the speed suits it, then small corrections, then the shot. */
function play(h: Hand, ideal: number, speed: number, turns: number, hz: number, t0 = 0): number {
  let t = t0, yaw = 0.4;
  const go = (by: number, secs: number) => { const n = Math.round(secs * hz), a = yaw; for (let i = 1; i <= n; i++) { const k = i / n; yaw = a + by * (10 * k ** 3 - 15 * k ** 4 + 6 * k ** 5); t += 1 / hz; h.move(t, yaw); } }, wait = (s: number) => { for (let i = 0; i < s * hz; i++) { t += 1 / hz; h.move(t, yaw + gauss() * 0.0004); } };
  for (let i = 0; i < turns; i++) {
    wait(0.3);
    const need = (rnd() < 0.5 ? -1 : 1) * (0.2 + rnd() * 0.8), end = yaw + need;
    go(need * 0.95 * (speed / ideal) * (1 + gauss() * 0.06), 0.16 + Math.abs(need) * 0.12); wait(0.09);
    for (let c = 0; c < 3 && Math.abs(end - yaw) > 0.01; c++) { go((end - yaw) * (0.95 + gauss() * 0.05), 0.13); wait(0.06); }
    h.landed(t, 'look');
  }
  return t;
}
for (const hz of [60, 144]) for (const start of [0.5, 0.75, 1, 1.4, 2]) {
  let speed = start, t = 0, steps = 0;
  const h = new Hand();
  for (; steps < 9; steps++) { t = play(h, 1, speed, 12, hz, t); const a = h.advice('look'); if (!a || a.by === 1) break; speed *= a.by; h.found.look.length = 0; }
  ok(`${hz} Hz, starting at ${start}× what suits them, ends close to it`, speed > 0.86 && speed < 1.14, { speed: +speed.toFixed(2), steps });
}
const g = new Game(1077, [{ name: 'You', skin: 0, bot: false }], 1), y = new Yard(g), me = g.players[0]!, went = g.players.map((p) => ({ lo: p.z, hi: p.z, x: p.x }));
const tick = (o: Partial<typeof me.input> = {}) => { y.before(); me.input = { ...idle(), yaw: Math.PI / 2, slot: 1, ...o }; const n = g.events.length; g.step(); y.after(n, 'look'); };
for (let i = 0; i < 900; i++) { tick(); g.events = []; for (let k = 1; k < 10; k++) { const w = went[k]!; w.lo = Math.min(w.lo, g.players[k]!.z); w.hi = Math.max(w.hi, g.players[k]!.z); } }
const span = went.slice(1, 10).map((w) => +(w.hi - w.lo).toFixed(1));
ok('some stand still, the rest go to and fro near their spot', [0, 3, 8].every((i) => span[i]! < 0.3) && [1, 2, 4, 5, 6, 7].every((i) => span[i]! > 1.5 && span[i]! < 24), span);
ok('nobody shoots, nothing closes in, and we are unhurt', me.hp === 100 && g.squall.stage === 0 && !g.over && me.mode === 'ground', { t: Math.round(g.time), alive: g.alive });
// Shoot the nearest one down.
const q = g.players[1]!; let down = 0, up = 0;
for (let i = 0; i < 240; i++) {
  const dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz);
  tick(q.down || down ? {} : { yaw: Math.atan2(-dx, -dz) + 0.55 / d, pitch: Math.atan2(q.y + 1.15 - (me.y + 1.75), d), bits: i % 7 === 0 ? BIT.fire | BIT.aim : BIT.aim }); g.events = [];
  if (q.down && !down) down = i; if (down && !q.down && !up) up = i;
}
ok('a target goes down, and is back up a moment later', down > 0 && up > down && up - down < 70, { down, up });
ok('shots and hits are counted', y.tally.shots > 2 && y.tally.on > 2 && y.tally.downed === 1 && y.tally.far > 7 && y.tally.far < 11, y.tally);
ok('ammunition never runs out', me.ammo.heavy === 300);
console.log(bad ? `${bad} FAILED` : 'all good'); process.exit(bad ? 1 : 0);
