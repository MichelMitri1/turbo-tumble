import type { Target } from './board';

/**
 * Checkout routes (X01, double out): for what's left and the darts in hand, the route a pro would take
 * — fewest darts, finishing on the favourite doubles (D20, D16, D8 …, the bull only when it must),
 * set-up darts at the big trebles or big singles — and, when it can't be finished this visit, the best
 * set-up shot (leave a favourite double).
 */
const DBL_PREF = [20, 16, 8, 10, 18, 12, 4, 6, 2, 14, 9, 5, 15, 17, 7, 3, 13, 11, 19, 1];
const TRE_PREF = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10];

interface Opt {
  t: Target;
  score: number;
  cost: number;
}

const OPTS: Opt[] = (() => {
  const o: Opt[] = [];
  for (let n = 1; n <= 20; n++) {
    const tp = TRE_PREF.indexOf(n);
    o.push({ t: { num: n, mult: 3 }, score: n * 3, cost: tp >= 0 ? 0.2 + tp * 0.12 : 2 });
    o.push({ t: { num: n, mult: 1 }, score: n, cost: 0.6 + (20 - n) * 0.02 });
    o.push({ t: { num: n, mult: 2 }, score: n * 2, cost: 1.4 + DBL_PREF.indexOf(n) * 0.05 });
  }
  o.push({ t: { num: 25, mult: 1 }, score: 25, cost: 1.3 });
  o.push({ t: { num: 25, mult: 2 }, score: 50, cost: 1.6 });
  return o;
})();
const FINISH: Opt[] = OPTS.filter((o) => o.t.mult === 2).map((o) => ({ ...o, cost: o.t.num === 25 ? 1.2 : DBL_PREF.indexOf(o.t.num) * 0.08 }));

const memo = new Map<string, { route: Target[]; cost: number } | null>();

/** The best finishing route for `left` with `darts` darts (null: can't be done). */
export function route(left: number, darts: number): Target[] | null {
  return best(left, darts)?.route ?? null;
}

function best(left: number, darts: number): { route: Target[]; cost: number } | null {
  if (left < 2 || darts <= 0) return null;
  const key = `${left}/${darts}`;
  if (memo.has(key)) return memo.get(key)!;
  let out: { route: Target[]; cost: number } | null = null;
  // One dart: a double.
  for (const f of FINISH) if (f.score === left && (!out || f.cost < out.cost)) out = { route: [f.t], cost: f.cost };
  // More: a set-up dart, then the rest (each extra dart costs, so shorter routes win).
  if (darts > 1)
    for (const o of OPTS) {
      const rest = best(left - o.score, darts - 1);
      if (!rest) continue;
      const c = o.cost + rest.cost + 3;
      if (!out || c < out.cost) out = { route: [o.t, ...rest.route], cost: c };
    }
  memo.set(key, out);
  return out;
}

/** What to throw at now: the checkout route's next dart, or the best set-up. */
export function suggest(left: number, darts: number, doubleIn = false, inPlay = true): Target {
  if (!inPlay && doubleIn) return { num: 20, mult: 2 };
  const r = route(left, darts);
  if (r) return r[0]!;
  // Can't finish this visit: score, but leave a finish (and never a bogey number or a bust).
  if (left > 170 + 60) return { num: 20, mult: 3 };
  let bestT: Target = { num: 20, mult: 3 };
  let bestC = Infinity;
  for (const o of OPTS) {
    const after = left - o.score;
    if (after < 2) continue;
    // What's left: a one-dart double is lovely, a two-dart finish fine; the more it scores the better.
    const one = route(after, 1) ? 0 : 2;
    const two = route(after, 2) ? 0 : 2;
    const three = route(after, 3) ? 0 : 6;
    const c = o.cost + (darts > 1 ? 0 : one * 0.6 + two * 0.5) + three + after * 0.012;
    if (c < bestC) {
      bestC = c;
      bestT = o.t;
    }
  }
  return bestT;
}

/** "T20 T20 BULL" — the full route for the HUD (null if no finish with these darts). */
export function routeLabel(left: number, darts: number): string | null {
  const r = route(left, darts);
  if (!r) return null;
  return r.map((t) => (t.num === 25 ? (t.mult === 2 ? 'BULL' : '25') : `${t.mult === 3 ? 'T' : t.mult === 2 ? 'D' : ''}${t.num}`)).join(' ');
}
