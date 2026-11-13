import { aimPoint, scoreAt, type Hit, type Target } from './board';
import { suggest } from './checkout';
import { CRICKET, type Match } from './rules';

/**
 * Darts bots. Each level is a grouping (how far darts scatter around the aim, mm — the pros' T20
 * percentage falls out of it) and a little drift; they play proper checkouts (routes, set-up shots)
 * and Cricket tactics (close the big numbers, score where the opponent is open, never chase points
 * they can't keep).
 */
export type BotLevel = 'novice' | 'pub' | 'league' | 'county' | 'pro' | 'world';

export const BOT_LEVELS: Record<BotLevel, { name: string; sigma: number; avg: string }> = {
  novice: { name: 'Novice', sigma: 0.034, avg: '~30' },
  pub: { name: 'Pub', sigma: 0.0195, avg: '~45' },
  league: { name: 'League', sigma: 0.0137, avg: '~60' },
  county: { name: 'County', sigma: 0.0105, avg: '~75' },
  pro: { name: 'Tour Pro', sigma: 0.0069, avg: '~95' },
  world: { name: 'World Class', sigma: 0.0058, avg: '~105' },
};

/** Gaussian (Box–Muller) from a uniform source. */
function gauss(rand: () => number): number {
  const u = Math.max(1e-9, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** What the bot throws at now. */
export function botTarget(m: Match): Target {
  const p = m.me;
  const left = 3 - m.visit.length;
  if (m.cfg.mode === 'x01') return suggest(p.score, left, m.cfg.doubleIn, p.inPlay);
  if (m.cfg.mode === 'clock') {
    const n = p.next <= 20 ? p.next : 25;
    return n === 25 ? { num: 25, mult: 1 } : { num: n, mult: 1 };
  }
  // Cricket: the highest number I haven't closed — unless I'm behind on points and have a number open
  // that they haven't closed (score there), or they've closed it already (no point closing it late).
  const opp = m.players.filter((_, i) => i !== m.current);
  const mine = (n: number) => p.marks[n] ?? 0;
  const theirsClosed = (n: number) => opp.every((q) => (q.marks[n] ?? 0) >= 3);
  const behind = opp.some((q) => q.points > p.points);
  if (behind) {
    for (const n of CRICKET) if (mine(n) >= 3 && !theirsClosed(n)) return { num: n, mult: n === 25 ? 2 : 3 };
  }
  for (const n of CRICKET) if (mine(n) < 3) return { num: n, mult: n === 25 ? 2 : 3 };
  return { num: 20, mult: 3 };
}

/** Where a bot's dart lands, aiming at `t` with this level's grouping. */
export function botThrow(t: Target, level: BotLevel, rand: () => number): { x: number; y: number; hit: Hit; bounced: boolean } {
  const [ax, ay] = aimPoint(t);
  const s = BOT_LEVELS[level].sigma;
  // Doubles are aimed at with a touch more care; the bull is a long way from a thrower's natural line.
  const k = t.mult === 2 && t.num !== 25 ? 0.92 : 1;
  const x = ax + gauss(rand) * s * k;
  const y = ay + gauss(rand) * s * k * 1.15; // darts scatter a bit more up and down (release timing)
  const hit = scoreAt(x, y);
  return { x, y, hit, bounced: bounceOut(hit, rand) };
}

/** A dart right on a wire can bounce out (about 1 in 100 throws on a regulation board). */
export function bounceOut(hit: Hit, rand: () => number): boolean {
  return hit.score > 0 && hit.wireDist < 0.00035 && rand() < 0.28;
}
