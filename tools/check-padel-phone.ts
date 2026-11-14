import assert from 'node:assert/strict';
import { GyroAxes, mapGyro } from '../client/src/padel/remote/gyroaxes';
import { Attitude } from '../client/src/padel/remote/attitude';
import { simulate } from './padel-gyro-sim';
import { MatchSim, TICK, travelTime, type PlayerDef } from '../client/src/padel/sim/match';

type Q = [number, number, number, number];
type V = [number, number, number];
const mul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

// --- Gyro axes: a phone waggled about, its gyro reported either way round (and either sign), must be
// read correctly whatever we assumed to begin with — and the attitude it's learnt from is noisy and late.
for (const truth of [0, 1] as const)
  for (const sign of [1, -1] as const)
    for (const guess of [0, 1] as const) {
      const ax = new GyroAxes(guess, 1);
      let q: Q = [0, 0, 0, 1];
      let changedAt = -1;
      const hist: Q[] = [];
      for (let i = 0; i < 240; i++) {
        const t = i / 60;
        // Swing-like turning about changing axes (device frame, rad/s).
        const w: V = [3 * Math.sin(t * 5), 2.5 * Math.sin(t * 3.1 + 1), 2 * Math.cos(t * 4.3)];
        const a = Math.hypot(...w) / 60;
        const s = Math.sin(a / 2) / (a * 60);
        q = mul(q, [w[0] * s, w[1] * s, w[2] * s, Math.cos(a / 2)]);
        hist.push(q);
        // What the browser reports as (alpha, beta, gamma): truth 0 = (x, y, z), truth 1 = (z, x, y).
        const raw: V = truth === 0 ? [w[0] * sign, w[1] * sign, w[2] * sign] : [w[2] * sign, w[0] * sign, w[1] * sign];
        const late = hist[Math.max(0, i - 1)]!;
        const noisy = late.map((x) => x + (rnd() - 0.5) * 0.004) as Q;
        if (ax.feed(noisy, t * 1000, raw) && changedAt < 0) changedAt = t;
        if (i === 239) assert.deepEqual(mapGyro(raw, ax.map, ax.sign).map((x) => Math.round(x * 1e6)), w.map((x) => Math.round(x * 1e6)), `axes truth ${truth} sign ${sign} from guess ${guess}`);
      }
      assert(ax.sure, 'the mapping must be confirmed');
      assert(changedAt < 1.2, `a wrong guess must be corrected within about a second (took ${changedAt})`);
    }

// --- The racket's angle: a phone swung hard every two seconds, its samples late, jittery, sometimes
// bunched or lost — the estimate must stay on the truth (a degree or so), never give up on the gyro,
// and a swing must not leave the heading off afterwards.
let worstRest = 0;
for (const sd of [11, 5, 99, 3]) {
  const att = new Attitude();
  const r = simulate(att, 40, sd);
  assert(att.ok, 'the gyro must stay trusted through hard swings');
  assert(r.rms < 2 && r.restRms < 2 && r.swingRms < 3, `racket angle off by ${r.rms.toFixed(2)}° rms (rest ${r.restRms.toFixed(2)}°, swings ${r.swingRms.toFixed(2)}°) — seed ${sd}`);
  worstRest = Math.max(worstRest, r.restRms);
}
{
  const r = simulate(new Attitude(), 40, 11, { lost: 0, hitch: 0, jitter: 5 });
  assert(r.rms < 0.5 && r.max < 2.5, `with only jitter the racket must be within half a degree (${r.rms.toFixed(2)}° rms, ${r.max.toFixed(1)}° max)`);
}

// --- Movement: bots still play proper padel with the new running (a full match, sane rallies).
assert(Math.abs(travelTime(10, 5, 10) - 2.5) < 1e-9 && travelTime(0.1, 5, 10) < 0.25);
const defs: PlayerDef[] = [0, 1, 2, 3].map((i) => ({ id: `b${i}`, name: `B${i}`, team: (i % 2) as 0 | 1, slot: (i >> 1) as 0 | 1, human: false, racket: 'tempest', level: 'advanced' }));
let hits = 0, points = 0, whiffs = 0;
for (const s of [1, 2, 3]) {
  const m = new MatchSim({ players: defs, format: { games: 4, sets: 1, golden: true }, seed: s });
  for (let i = 0; i < 120 * 60 * 30 && m.phase !== 'over'; i++) {
    m.step(new Map());
    for (const e of m.events) {
      if (e.k === 'hit') hits++;
      if (e.k === 'point') points++;
      if (e.k === 'whiff') whiffs++;
    }
    m.events.length = 0;
    for (const p of m.players) assert(Number.isFinite(p.pos[0]) && Number.isFinite(p.pos[1]));
  }
  assert.equal(m.phase, 'over', 'a bot match must finish');
}
void TICK;
console.log(`Padel phone checks passed: gyro axes (8 cases), racket angle through swings (worst ${worstRest.toFixed(2)}° rms at rest), bot matches (${(hits / points).toFixed(1)} hits per point, ${whiffs} whiffs in ${points} points).`);
