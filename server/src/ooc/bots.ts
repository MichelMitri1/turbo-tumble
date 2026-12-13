/**
 * Out of Context bots. With ANTHROPIC_API_KEY on the server, a phase's bot writing (answers, twists
 * or comments) is one Claude request; otherwise — or if that fails — they use the notebook in
 * client/src/ooc/content.ts.
 */
import Anthropic from '@anthropic-ai/sdk';
import { PHOTOS, STOCK_ANSWERS, STOCK_COMMENTS, type Template } from '../../../client/src/ooc/content';
import { OC_MAX_ANSWER, OC_MAX_SLOT } from '../../../client/src/ooc/protocol';
import { shuffle } from '../../../client/src/ooc/rules';

try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.OC_AI_MODEL ?? process.env.PP_AI_MODEL ?? 'claude-haiku-5-5';
const PER_HOUR = Number(process.env.OC_AI_PER_HOUR ?? 300);
const recent: number[] = [];
let client: Anthropic | null = null;
export const smartAvailable = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const api = () => (smartAvailable() ? (client ??= new Anthropic({ timeout: 25_000, maxRetries: 0 })) : null);

const RULES = 'Keep it party-friendly (PG-13): cheeky and dark-ish is fine, but nothing hateful, sexual, or about real people. No quotation marks, no emoji, no explanations.';

const SYSTEM = {
  answers: `You write answers for bot players in Out of Context, a party game. Each bot answers a harmless personal question about itself, like a real person would: honest, specific, casual, 3–10 words (max ${OC_MAX_ANSWER} characters). Other players will later take these answers out of context to make them sound terrible, so slightly odd, vivid details are great ("I lick the spoon first", "Grandma’s recipe, extra lard"). Don't try to be a comedian. ${RULES} Return one answer per question, in order.`,
  twists: `You write twists for bot players in Out of Context, a party game. Each item gives an innocent answer someone wrote, plus a context it will be shown in (a review, a text reply, a job interview …) with one blank to fill. Fill the blank (2–8 words, max ${OC_MAX_SLOT} characters) so the innocent answer becomes hilariously damning or awkward in that context. Be specific and surprising. If photo options are listed, also pick the photo index that makes it funniest. ${RULES} Return one result per item, in order.`,
  comments: `You write the top comment for bot players in Out of Context, a party game. Everyone replies to the same viral social-media post; the funniest reply wins likes. Write each bot a different short reply (4–14 words, max ${OC_MAX_ANSWER} characters), the way a quick-witted internet commenter would. ${RULES} Return one comment per bot, in order.`,
} as const;

const strings = { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: { type: 'string' } } } } as const;
const twistSchema = {
  type: 'object', additionalProperties: false, required: ['items'],
  properties: { items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['blank', 'photo'], properties: { blank: { type: 'string' }, photo: { type: 'integer' } } } } },
} as const;

async function ask<T>(kind: keyof typeof SYSTEM, user: string, schema: { [key: string]: unknown }): Promise<T[] | null> {
  const c = api();
  if (!c) return null;
  const now = Date.now();
  while (recent.length && now - recent[0]! > 3600_000) recent.shift();
  if (recent.length >= PER_HOUR) return null;
  recent.push(now);
  try {
    const msg = await c.beta.messages.stream({
      model: MODEL,
      max_tokens: 2500,
      output_config: { format: { type: 'json_schema', schema } },
      system: [{ type: 'text', text: SYSTEM[kind], cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
    }).finalMessage();
    if (msg.stop_reason === 'refusal') return null;
    const out = JSON.parse(msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) as { items?: T[] };
    return Array.isArray(out.items) ? out.items : null;
  } catch (e) {
    console.warn('[ooc] smart bots unavailable:', (e as Error).message);
    return null;
  }
}

const tidy = (s: unknown, max: number) => String(s ?? '').replace(/^["“']|["”']$/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

function pickStock(pool: string[], n: number): string[] {
  const s = shuffle(pool);
  return Array.from({ length: n }, (_, i) => s[i % s.length]!);
}

export async function botAnswers(questions: string[], smart: boolean): Promise<string[]> {
  const got = smart ? await ask<string>('answers', questions.map((q, i) => `${i + 1}. ${q}`).join('\n'), strings) : null;
  const stock = pickStock(STOCK_ANSWERS, questions.length);
  return questions.map((_, i) => tidy(got?.[i], OC_MAX_ANSWER) || stock[i]!);
}

export interface TwistJob { answer: string; tpl: Template; photos?: string[] }
export async function botTwists(jobs: TwistJob[], smart: boolean): Promise<Array<{ slot: string; photo?: string }>> {
  const user = jobs.map((j, i) => [
    `${i + 1}. Answer: "${j.answer}"`,
    `   Context: ${j.tpl.ask}`,
    j.photos ? `   Photo options: ${j.photos.map((p, k) => `${k}=${PHOTOS[p] ?? p}`).join(', ')}` : '   Photo options: none (use 0)',
  ].join('\n')).join('\n');
  const got = smart ? await ask<{ blank: string; photo: number }>('twists', user, twistSchema) : null;
  return jobs.map((j, i) => {
    const g = got?.[i];
    const slot = tidy(g?.blank, OC_MAX_SLOT) || pickStock(j.tpl.stock, 1)[0]!;
    const photo = j.photos ? j.photos[Math.max(0, Math.min(j.photos.length - 1, Number(g?.photo) || 0))] ?? j.photos[0] : undefined;
    return { slot, ...(photo ? { photo } : {}) };
  });
}

export async function botComments(caption: string, photo: string, n: number, smart: boolean): Promise<string[]> {
  if (!n) return [];
  const got = smart ? await ask<string>('comments', `The post shows ${PHOTOS[photo] ?? 'a photo'} with the caption: "${caption}"\nWrite ${n} different replies.`, strings) : null;
  const stock = pickStock(STOCK_COMMENTS, n);
  return Array.from({ length: n }, (_, i) => tidy(got?.[i], OC_MAX_ANSWER) || stock[i]!);
}
