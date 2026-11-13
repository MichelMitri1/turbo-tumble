/**
 * Sticky Jack balance check: stick rates by arc, bot groupings, how classic / target / tic-tac
 * games play out between bot levels.  Run: npx tsx tools/sticky-sim.ts
 */
import { SURFACES, SURFACE_BY_ID, type SurfaceId } from '../client/src/sticky/sim/world';
import { releasePoint, throwAt } from '../client/src/sticky/sim/flight';
import { resolveThrow } from '../client/src/sticky/sim/physics';
import { Match, type Mode } from '../client/src/sticky/sim/rules';
import { BOT_LEVELS, botAim, botThrow, type BotLevel } from '../client/src/sticky/sim/bot';

let seed = 7;
const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

console.log('— stick rate by arc (clean throws at the middle, no extra tilt)');
for (const s of SURFACES) {
  const row: string[] = [];
  for (const loft of [-5, 10, 25, 35, 45, 55, 65]) {
    let ok = 0;
    let tilt = 0;
    let sp = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const o = resolveThrow([], s, throwAt(releasePoint(), [s.home[0], s.home[1], s.z], loft, 1, 0), [0, 0], rand);
      if (o.stuck && !o.peel) ok++;
      tilt += o.tilt;
      sp += o.speed;
    }
    row.push(`${String(loft).padStart(3)}°: ${Math.round((ok / N) * 100)}% (${(tilt / N).toFixed(0)}°, ${(sp / N).toFixed(1)} m/s)`);
  }
  console.log(s.id.padEnd(8), row.join('  '));
}

console.log('\n— bot grouping on the kitchen floor (aim at 2.7 m)');
for (const lvl of Object.keys(BOT_LEVELS) as BotLevel[]) {
  const s = SURFACE_BY_ID.kitchen;
  const m = new Match({ mode: 'target', goal: 21, darts: 3 }, ['a'], s);
  let ok = 0;
  let d = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const t = botThrow(m, { x: 0, y: 2.7, loft: BOT_LEVELS[lvl].loft, intent: 'ring' }, lvl, rand);
    const o = resolveThrow([], s, t.launch, t.wobble, rand);
    if (o.stuck && !o.peel) {
      ok++;
      d += Math.hypot(o.x, o.y - 2.7);
    }
  }
  console.log(`${BOT_LEVELS[lvl].name.padEnd(9)} sticks ${Math.round((ok / N) * 100)}%  mean miss ${((d / ok) * 100).toFixed(1)} cm`);
}

function play(mode: Mode, surface: SurfaceId, a: BotLevel, b: BotLevel, goal: number): { winner: number; rounds: number; bonuses: Record<string, number>; throws: number } {
  const m = new Match({ mode, goal, darts: 3 }, [a, b], SURFACE_BY_ID[surface]);
  const lv = [a, b];
  const bonuses: Record<string, number> = {};
  let throws = 0;
  for (let k = 0; k < 3000 && m.winner < 0; k++) {
    const lvl = lv[m.current]!;
    const aim = botAim(m, lvl, rand);
    const t = botThrow(m, aim, lvl, rand);
    const o = resolveThrow(m.pieces, m.surface, t.launch, t.wobble, rand);
    throws++;
    for (const e of m.apply(o)) if (e.k === 'bonus') bonuses[e.bonus] = (bonuses[e.bonus] ?? 0) + 1;
  }
  return { winner: m.winner, rounds: m.round, bonuses, throws };
}

for (const [mode, goal] of [['classic', 13], ['target', 21], ['tictac', 1]] as const) {
  console.log(`\n— ${mode}`);
  for (const surf of ['kitchen', 'patio'] as SurfaceId[])
    for (const [a, b] of [['champ', 'regular'], ['sharp', 'sharp'], ['regular', 'rookie'], ['champ', 'champ']] as Array<[BotLevel, BotLevel]>) {
      let wa = 0;
      let rounds = 0;
      let throws = 0;
      const bon: Record<string, number> = {};
      const G = 150;
      for (let g = 0; g < G; g++) {
        const r = play(mode, surf, a, b, goal);
        if (r.winner === 0) wa++;
        rounds += r.rounds;
        throws += r.throws;
        for (const [k, v] of Object.entries(r.bonuses)) bon[k] = (bon[k] ?? 0) + v;
      }
      console.log(`${surf.padEnd(8)} ${a} v ${b}: ${Math.round((wa / G) * 100)}% · ${(rounds / G).toFixed(1)} rounds · ${(throws / G).toFixed(0)} throws · bonuses/game ${Object.entries(bon).map(([k, v]) => `${k} ${(v / G).toFixed(2)}`).join(', ')}`);
    }
}
