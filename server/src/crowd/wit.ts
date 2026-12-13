/**
 * Tough Crowd bots: when the server has ANTHROPIC_API_KEY, the bots' punchlines (and toppers) are
 * written by Claude in one request per round; otherwise they come from the house stock.
 */
import Anthropic from '@anthropic-ai/sdk';
import { STOCK_PUNCH, shuffled } from '../../../client/src/crowd/content';
import { TC_MAX_PUNCH } from '../../../client/src/crowd/protocol';

try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.TC_AI_MODEL ?? process.env.PP_AI_MODEL ?? 'claude-haiku-5-5';
const PER_HOUR = Number(process.env.TC_AI_PER_HOUR ?? 200);
const recent: number[] = [];
let client: Anthropic | null = null;
const available = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const api = () => (available() ? (client ??= new Anthropic({ timeout: 25_000, maxRetries: 0 })) : null);

const SYSTEM = `You write punchlines for the bot comedians in Tough Crowd, a stand-up comedy party game. Each joke has a setup that a player chose; you write the punchline that completes it, as a sharp club comedian would.

Rules: one punchline per setup, a single sentence or two short ones, at most ${TC_MAX_PUNCH - 20} characters (hard limit). Surprising, specific, punchy; misdirection and oddly specific details work well. Do not repeat the setup. No quotation marks around the line, no emoji, no explanations. Keep it party-friendly: cheeky is fine, but nothing hateful, sexual or cruel about real people.

When a setup comes with an existing punchline marked "to top", write a DIFFERENT punchline that is funnier than it.

Return the punchlines in the same order as the setups.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['punchlines'],
  properties: { punchlines: { type: 'array', items: { type: 'string' } } },
} as const;

/** House punchlines, none repeated within one call. */
export function stockPunch(n: number, avoid: Set<string>): string[] {
  const pool = shuffled(STOCK_PUNCH.filter((s) => !avoid.has(s)));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = pool[i % Math.max(1, pool.length)] ?? STOCK_PUNCH[i % STOCK_PUNCH.length]!;
    avoid.add(s);
    out.push(s);
  }
  return out;
}

/** Cut an over-long line at a word boundary. */
const clip = (t: string): string => {
  if (t.length <= TC_MAX_PUNCH) return t;
  const cut = t.slice(0, TC_MAX_PUNCH - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).replace(/[\s,;:.-]+$/, '')}…`;
};

/** One punchline per setup from Claude, or null (no key, rate cap, error, refusal). */
export async function smartPunch(items: Array<{ setup: string; toTop?: string }>): Promise<string[] | null> {
  const c = api();
  if (!c || !items.length) return null;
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
      messages: [{ role: 'user', content: items.map((it, i) => `${i + 1}. Setup: ${it.setup}${it.toTop ? `\n   To top: ${it.toTop}` : ''}`).join('\n') }],
    }).finalMessage();
    if (msg.stop_reason === 'refusal') return null;
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const out = JSON.parse(text) as { punchlines?: unknown[] };
    if (!Array.isArray(out.punchlines)) return null;
    return items.map((_, i) => String(out.punchlines![i] ?? '').replace(/^["“]|["”]$/g, '').trim()).map(clip);
  } catch (e) {
    console.warn('[crowd] smart bots unavailable:', (e as Error).message);
    return null;
  }
}
