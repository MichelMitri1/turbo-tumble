import { LIKE_POINTS, OC_MAX_ANSWER, TOP_COMMENT_BONUS, TRENDING_BONUS, VOTE_POINTS, type OcComment, type OcPost } from './protocol';

export function shuffle<T>(a: T[]): T[] {
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [o[i], o[j]] = [o[j]!, o[i]!];
  }
  return o;
}

/** Trim, collapse spaces, strip control characters, cap length. */
export function cleanText(raw: unknown, max = OC_MAX_ANSWER): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * Who twists whose answer: a ring, so everyone answers once and twists exactly one other person's
 * answer (never their own). Returns twister id for each author id.
 */
export function twistRing(ids: string[]): Map<string, string> {
  const order = shuffle(ids);
  const m = new Map<string, string>();
  order.forEach((id, i) => m.set(id, order[(i + 1) % order.length]!));
  return m;
}

/** Score a round's posts in place: votes × 500 × round to the twister; the top post trends. */
export function scorePosts(posts: OcPost[], votes: Map<string, string>, round: number): void {
  for (const p of posts) {
    p.votes = [...votes].filter(([, k]) => k === p.key).map(([id]) => id);
    p.points = p.votes.length * VOTE_POINTS * round;
  }
  const best = Math.max(0, ...posts.map((p) => p.votes!.length));
  if (best > 0) for (const p of posts) if (p.votes!.length === best) { p.trending = true; p.points! += TRENDING_BONUS * round; }
}

/** Final round: 400 per like; the most-liked comment(s) get the top-comment bonus. */
export function scoreComments(comments: OcComment[], likes: Map<string, string[]>): void {
  for (const c of comments) {
    c.likes = [...likes].filter(([, ks]) => ks.includes(c.key)).map(([id]) => id);
    c.points = c.likes.length * LIKE_POINTS;
  }
  const best = Math.max(0, ...comments.map((c) => c.likes!.length));
  if (best > 0) for (const c of comments) if (c.likes!.length === best) { c.top = true; c.points! += TOP_COMMENT_BONUS; }
}
