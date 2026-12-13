import { MATCH_POINTS, SHUTOUT_BONUS, STAMP_POINTS, WIN_BONUS, type PpMatchup } from './protocol';

/** Answers are compared without case, spaces or punctuation ("A Goose!" = "a goose"). */
export const sameAnswer = (a: string, b: string) => {
  const k = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return k(a) !== '' && k(a) === k(b);
};

export const cleanAnswer = (raw: unknown, max: number) =>
  String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Score one head-to-head. A round's matchups are worth MATCH_POINTS × round, split by vote share;
 * the winner gets a bonus, and taking every vote (2+ voters) is a SHUTOUT. Blank answers forfeit,
 * identical answers are COPYCATS and score nothing.
 */
export function scoreMatchup(m: Pick<PpMatchup, 'a' | 'b'>, votesA: string[], votesB: string[], round: number): NonNullable<PpMatchup['result']> {
  const mult = Math.max(1, round);
  const blankA = !m.a.text, blankB = !m.b.text;
  if (blankA && blankB) return { votesA: [], votesB: [], pointsA: 0, pointsB: 0, outcome: 'tie', special: 'blank' };
  if (blankA || blankB) {
    const pts = (MATCH_POINTS / 2) * mult;
    return { votesA: [], votesB: [], pointsA: blankA ? 0 : pts, pointsB: blankB ? 0 : pts, outcome: blankA ? 'b' : 'a', special: 'forfeit' };
  }
  if (sameAnswer(m.a.text, m.b.text)) return { votesA: [], votesB: [], pointsA: 0, pointsB: 0, outcome: 'tie', special: 'copycats' };
  const total = votesA.length + votesB.length;
  if (total === 0) return { votesA, votesB, pointsA: 0, pointsB: 0, outcome: 'tie' };
  const round10 = (n: number) => Math.round(n / 10) * 10;
  let pointsA = round10((MATCH_POINTS * mult * votesA.length) / total);
  let pointsB = round10((MATCH_POINTS * mult * votesB.length) / total);
  const outcome = votesA.length > votesB.length ? 'a' : votesB.length > votesA.length ? 'b' : 'tie';
  const shutout = total >= 2 && (votesA.length === 0 || votesB.length === 0);
  if (outcome === 'a') pointsA += WIN_BONUS * mult + (shutout ? SHUTOUT_BONUS * mult : 0);
  if (outcome === 'b') pointsB += WIN_BONUS * mult + (shutout ? SHUTOUT_BONUS * mult : 0);
  return { votesA, votesB, pointsA, pointsB, outcome, ...(shutout ? { special: 'shutout' as const } : {}) };
}

/** Final round: each voter's picks are [gold, silver, bronze] answer keys. */
export function scoreFinal(keys: Map<string, string>, picks: Map<string, string[]>): Array<{ id: string; gold: number; silver: number; bronze: number; points: number }> {
  const out = new Map<string, { id: string; gold: number; silver: number; bronze: number; points: number }>();
  for (const id of keys.values()) out.set(id, { id, gold: 0, silver: 0, bronze: 0, points: 0 });
  for (const list of picks.values()) {
    list.slice(0, 3).forEach((key, i) => {
      const r = out.get(keys.get(key) ?? '');
      if (!r) return;
      if (i === 0) r.gold++; else if (i === 1) r.silver++; else r.bronze++;
      r.points += STAMP_POINTS[i]!;
    });
  }
  return [...out.values()].sort((x, y) => y.points - x.points);
}

/** Round 1–2 pairings: player i and i+1 (in a shuffled ring) share prompt i, so everyone answers two. */
export function pairRing<T>(ids: T[]): Array<[T, T]> {
  if (ids.length < 2) return [];
  if (ids.length === 2) return [[ids[0]!, ids[1]!], [ids[1]!, ids[0]!]];
  return ids.map((id, i) => [id, ids[(i + 1) % ids.length]!]);
}

export function shuffle<T>(a: T[], rnd = Math.random): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [r[i], r[j]] = [r[j]!, r[i]!];
  }
  return r;
}
