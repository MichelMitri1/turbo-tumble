/**
 * Punchline Press bots: when the server has ANTHROPIC_API_KEY, a round's bot answers are written by
 * Claude in one request (a few seconds); otherwise (or if that fails / is slow) they come from the
 * bots' notebook of stock lines.
 */
import Anthropic from '@anthropic-ai/sdk';
import { STOCK_LINES } from '../../../client/src/press/prompts';
import { PP_MAX_ANSWER } from '../../../client/src/press/protocol';
import { shuffle } from '../../../client/src/press/rules';

try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.PP_AI_MODEL ?? 'claude-haiku-5-5';
/** Process-wide cap so a busy server can't run up a bill: requests per hour. */
const PER_HOUR = Number(process.env.PP_AI_PER_HOUR ?? 300);
const recent: number[] = [];

let client: Anthropic | null = null;
export const smartAvailable = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const api = () => (smartAvailable() ? (client ??= new Anthropic({ timeout: 25_000, maxRetries: 0 })) : null);

const SYSTEM = `You are the writers' room for bots in Punchline Press, a party game like a comedy quiz: players get a prompt and write the funniest short answer, then the room votes on the best one.

For each prompt you are given, write ONE answer as a quick-witted comedian would: short (2–9 words, never over ${PP_MAX_ANSWER} characters), specific, surprising, punchy. No setup, no quotation marks, no emoji, no explanations. Vary the style across answers (absurd, deadpan, oddly specific, wordplay). Keep it party-friendly: cheeky is fine, but nothing hateful, sexual or cruel about real people.

Return the answers in the same order as the prompts.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answers'],
  properties: { answers: { type: 'array', items: { type: 'string' } } },
} as const;

/** Stock answers, none repeated within one call. */
export function stockAnswers(n: number, avoid: Set<string>): string[] {
  const pool = shuffle(STOCK_LINES.filter((s) => !avoid.has(s)));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = pool[i % Math.max(1, pool.length)] ?? STOCK_LINES[i % STOCK_LINES.length]!;
    avoid.add(s);
    out.push(s);
  }
  return out;
}

/** One answer per prompt from Claude, or null (no key, rate-capped, error, refusal). */
export async function smartAnswers(prompts: string[]): Promise<string[] | null> {
  const c = api();
  if (!c || prompts.length === 0) return null;
  const now = Date.now();
  while (recent.length && now - recent[0]! > 3600_000) recent.shift();
  if (recent.length >= PER_HOUR) return null;
  recent.push(now);
  try {
    const msg = await c.beta.messages.stream({
      model: MODEL,
      max_tokens: 2000,
      output_config: { format: { type: 'json_schema', schema: SCHEMA } },
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: prompts.map((p, i) => `${i + 1}. ${p}`).join('\n') }],
    }).finalMessage();
    if (msg.stop_reason === 'refusal') return null;
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const out = JSON.parse(text) as { answers?: unknown[] };
    if (!Array.isArray(out.answers)) return null;
    return prompts.map((_, i) => String(out.answers![i] ?? "").replace(/^["“]|["”]$/g, "").trim().slice(0, PP_MAX_ANSWER));
  } catch (e) {
    console.warn('[press] smart bots unavailable:', (e as Error).message);
    return null;
  }
}
