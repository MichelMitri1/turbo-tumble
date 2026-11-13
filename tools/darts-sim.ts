/**
 * Headless darts: bot levels vs real-world numbers (3-dart average, T20 %, checkout %, 180s), rules
 * sanity (every leg ends on a double, busts revert), and the flight physics.
 *   npx tsx tools/darts-sim.ts [legs=200]
 */
import { BOT_LEVELS, botTarget, botThrow, type BotLevel } from '../client/src/darts/sim/bot';
import { aimPoint, scoreAt } from '../client/src/darts/sim/board';
import { Match } from '../client/src/darts/sim/rules';
import { aimVelocity, fly, humanThrow, releasePoint, IDEAL_SPEED } from '../client/src/darts/sim/flight';

let seed = 12345;
const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const legs = Number(process.argv[2] ?? 200);

// Flight physics.
const p0 = releasePoint();
const t20 = aimPoint({ num: 20, mult: 3 });
const v = aimVelocity(p0, t20);
const l = fly(p0, v);
console.log(`flight: release ${p0.map((x) => x.toFixed(2)).join(',')} · speed ${Math.hypot(...v).toFixed(2)} m/s · flight ${(l.t * 1000).toFixed(0)} ms · lands ${(l.impact[0] * 1000).toFixed(1)},${(l.impact[1] * 1000).toFixed(1)} mm (aimed ${(t20[0] * 1000).toFixed(1)},${(t20[1] * 1000).toFixed(1)}) · launch angle ${(Math.atan2(v[1], -v[2]) * 180 / Math.PI).toFixed(1)}°`);
for (const sp of [IDEAL_SPEED - 0.5, IDEAL_SPEED + 0.5]) {
  const h = humanThrow(t20, sp, 0, 22);
  console.log(`  thrown at ${sp.toFixed(1)} m/s: lands ${((h.impact[1] - t20[1]) * 1000).toFixed(0)} mm ${h.impact[1] > t20[1] ? 'high' : 'low'}`);
}
console.log(`  1° crooked flick: ${(Math.abs(humanThrow(t20, IDEAL_SPEED, Math.PI / 180, 22).impact[0] - t20[0]) * 1000).toFixed(0)} mm sideways (22 g), ${(Math.abs(humanThrow(t20, IDEAL_SPEED, Math.PI / 180, 14).impact[0] - t20[0]) * 1000).toFixed(0)} mm (14 g)`);

console.log('\nlevel        3-dart avg   T20%   checkout%   180s/leg   darts/leg   bounce-outs');
for (const lv of Object.keys(BOT_LEVELS) as BotLevel[]) {
  let t20n = 0, t20hit = 0, bounces = 0, darts = 0, legDarts = 0, legsWon = 0, maxes = 0, badEnd = 0;
  const m = new Match({ mode: 'x01', start: 501, doubleIn: false, legs: legs, sets: 1 }, ['A', 'B']);
  let prevLegs = 0;
  while (m.winner < 0 && legsWon < legs) {
    const t = botTarget(m);
    const d = botThrow(t, lv, rand);
    darts++;
    if (t.num === 20 && t.mult === 3) { t20n++; if (d.hit.num === 20 && d.hit.mult === 3) t20hit++; }
    if (d.bounced) bounces++;
    const ev = m.dart(d.x, d.y, d.hit, d.bounced);
    for (const e of ev) if (e.k === 'leg') { legsWon++; legDarts += e.darts; const last = m.events.filter((x) => x.k === 'dart').at(-1); if (last && last.k === 'dart' && last.hit.mult !== 2) badEnd++; }
    void prevLegs;
  }
  const s = m.players.map((p) => p.stats);
  const avg = (s[0]!.points + s[1]!.points) / (s[0]!.darts + s[1]!.darts) * 3;
  const co = (s[0]!.checkouts + s[1]!.checkouts) / Math.max(1, s[0]!.checkoutTries + s[1]!.checkoutTries) * 100;
  maxes = s[0]!.max + s[1]!.max;
  console.log(`${BOT_LEVELS[lv].name.padEnd(12)} ${avg.toFixed(1).padStart(6)} (${BOT_LEVELS[lv].avg})  ${(t20hit / Math.max(1, t20n) * 100).toFixed(0).padStart(4)}   ${co.toFixed(0).padStart(6)}     ${(maxes / legsWon).toFixed(2).padStart(6)}     ${(legDarts / legsWon).toFixed(1).padStart(6)}       ${(bounces / darts * 100).toFixed(2)}%${badEnd ? `  !! ${badEnd} legs not won on a double` : ''}`);
}

// Cricket and Around the Clock: do bot matches finish, sensibly?
for (const mode of ['cricket', 'clock'] as const) {
  for (const lv of ['pub', 'pro'] as BotLevel[]) {
    const m = new Match({ mode, start: 501, doubleIn: false, legs: 20, sets: 1 }, ['A', 'B']);
    let darts = 0;
    let legs = 0;
    let legDarts = 0;
    while (m.winner < 0 && darts < 200000) {
      const t = botTarget(m);
      const d = botThrow(t, lv, rand);
      darts++;
      for (const e of m.dart(d.x, d.y, d.hit, d.bounced)) if (e.k === 'leg') { legs++; legDarts += e.darts; }
    }
    const s = m.players.map((p) => p.stats);
    const mpr = mode === 'cricket' ? ` · ${(((s[0]!.points + s[1]!.points) / (s[0]!.darts + s[1]!.darts)) * 3).toFixed(2)} marks per round` : '';
    console.log(`${mode.padEnd(8)} ${BOT_LEVELS[lv].name.padEnd(9)} ${legs} legs · ${(legDarts / Math.max(1, legs)).toFixed(1)} darts a leg${mpr}${m.winner < 0 ? ' !! never finished' : ''}`);
  }
}
