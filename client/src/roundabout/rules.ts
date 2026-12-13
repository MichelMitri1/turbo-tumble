import { CLUE_SLOTS, DECOYS, DECOY_ADJ, PROMPTS, TEMPLATES, fillTemplate, slotsOf, type Prompt, type Slot } from './content';

export function shuffle<T>(a: readonly T[], r: () => number = Math.random): T[] {
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [o[i], o[j]] = [o[j]!, o[i]!];
  }
  return o;
}

export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export const cleanText = (raw: unknown, max: number) => String(raw ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

// ------------------------------------------------------------------ guess matching

const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'my', 'it', 'is', 'its']);
export function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9 ]+/g, ' ')
    .split(' ').filter(Boolean).join(' ').replace(/^(the|a|an) /, '').trim();
}
const squash = (s: string) => norm(s).replace(/ /g, '');

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n]!;
}

const names = (p: Prompt) => [p.answer, ...p.aliases];

/** 'right' (typos forgiven), 'close' (shares a key word / nearly there) or 'wrong'. */
export function judge(guess: string, p: Prompt): 'right' | 'close' | 'wrong' {
  const g = squash(guess);
  if (!g) return 'wrong';
  for (const n of names(p)) {
    const a = squash(n);
    if (g === a) return 'right';
    if (a.length >= 5 && lev(g, a) <= Math.floor(a.length / 6)) return 'right';
  }
  const gw = norm(guess).split(' ').filter((w) => w.length >= 4 && !STOP.has(w));
  for (const n of names(p)) {
    const a = squash(n);
    const aw = norm(n).split(' ').filter((w) => w.length >= 4 && !STOP.has(w));
    if (gw.some((w) => aw.some((x) => x === w || (x.length >= 5 && lev(w, x) <= 1)))) return 'close';
    if (a.length >= 5 && lev(g, a) <= Math.ceil(a.length / 3)) return 'close';
    if (g.length >= 5 && a.includes(g)) return 'close';
  }
  return 'wrong';
}

// ------------------------------------------------------------------ word lists

/** The presenter's word choices for each blank: their clue words with decoys mixed in. */
export function wordLists(p: Prompt, seed: string): Record<Exclude<Slot, 'guess'>, string[]> {
  const r = seeded(seed);
  const out = {} as Record<Exclude<Slot, 'guess'>, string[]>;
  for (const slot of CLUE_SLOTS) {
    const own = p.words[slot];
    const want = slot === 'adj' ? 12 : 8;
    const pool = (slot === 'adj' ? DECOY_ADJ : DECOYS[p.cat][slot]).filter((w) => !own.some((o) => o.toLowerCase() === w.toLowerCase()));
    out[slot] = shuffle([...own, ...shuffle(pool, r).slice(0, Math.max(0, want - own.length))], r);
  }
  return out;
}

// ------------------------------------------------------------------ scoring

/** Points for a solve with `frac` of the time left, in round `mult`. */
export function solvePoints(frac: number, mult: number): { guesser: number; presenter: number } {
  const f = Math.max(0, Math.min(1, frac));
  const r10 = (n: number) => Math.round(n / 10) * 10;
  return { guesser: mult * r10(300 + 700 * f), presenter: mult * r10(200 + 500 * f) };
}
export const HELPER_POINTS = 150;

// ------------------------------------------------------------------ automatic describing (bots + the final round)

export interface PlannedSentence { tpl: string; words: string[] }

/** A sequence of sentences that goes from vague to specific, using the prompt's clue words in order. */
export function planSentences(p: Prompt, r: () => number = Math.random): PlannedSentence[] {
  const t = TEMPLATES[p.cat];
  const w = p.words;
  const at = (list: string[], i: number) => list[Math.min(i, list.length - 1)]!;
  const [tKind, tTwo, tHas, tWhere, tVerb] = t;
  const steps: PlannedSentence[] = [
    { tpl: tKind!.id, words: [at(w.adj, 0), at(w.kind, 0)] },
    ...shuffle([
      { tpl: tWhere!.id, words: [at(w.where, 0)] },
      { tpl: tVerb!.id, words: [at(w.verb, 0)] },
      { tpl: tHas!.id, words: [at(w.has, 0)] },
    ], r),
    { tpl: tTwo!.id, words: [at(w.adj, 1), at(w.adj, 2)] },
    { tpl: tKind!.id, words: [at(w.adj, 3), at(w.kind, 1)] },
    ...shuffle([
      { tpl: tHas!.id, words: [at(w.has, 1)] },
      { tpl: tWhere!.id, words: [at(w.where, 1)] },
      { tpl: tVerb!.id, words: [at(w.verb, 1)] },
    ], r),
    { tpl: tHas!.id, words: [at(w.has, 2)] },
    { tpl: tWhere!.id, words: [at(w.where, 2)] },
    { tpl: tVerb!.id, words: [at(w.verb, 2)] },
    { tpl: tKind!.id, words: [at(w.adj, 0), at(w.kind, 2)] },
  ];
  // Drop repeats (short word lists).
  const seen = new Set<string>();
  return steps.filter((s) => {
    const k = `${s.tpl}|${s.words.join('|')}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function templateOf(p: Prompt, id: string) {
  return TEMPLATES[p.cat].find((t) => t.id === id);
}

export function sentenceText(p: Prompt, tplId: string, words: string[]): string {
  const t = templateOf(p, tplId);
  return t ? fillTemplate(t, words) : '';
}

export { slotsOf };

/** Wrong answers a bot might plausibly blurt: same-category prompts sharing the most words seen so far. */
export function plausibleWrong(p: Prompt, seenWords: string[], exclude: Set<string>, r: () => number = Math.random): string | null {
  const seen = new Set(seenWords.map((w) => w.toLowerCase()));
  const scored = PROMPTS.filter((q) => q.cat === p.cat && q.id !== p.id && !exclude.has(norm(q.answer))).map((q) => {
    const all = Object.values(q.words).flat().map((w) => w.toLowerCase());
    return { q, s: all.filter((w) => seen.has(w)).length + r() * 1.5 };
  }).sort((a, b) => b.s - a.s);
  return scored[0]?.q.answer ?? null;
}
