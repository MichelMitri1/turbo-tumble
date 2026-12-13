/**
 * Bar Fight bots: when the server has ANTHROPIC_API_KEY, the bots' verses (the word for the blank
 * and the rhyming line) are written by Claude in one request per round; otherwise they come from the
 * rhyming vocabulary in content.ts.
 */
import Anthropic from '@anthropic-ai/sdk';
import { BF_MAX_LINE, BF_MAX_WORD } from '../../../client/src/bars/protocol';

try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.BF_AI_MODEL ?? process.env.PP_AI_MODEL ?? 'claude-haiku-5-5';
const PER_HOUR = Number(process.env.BF_AI_PER_HOUR ?? 200);
const recent: number[] = [];
let client: Anthropic | null = null;
const available = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const api = () => (available() ? (client ??= new Anthropic({ timeout: 25_000, maxRetries: 0 })) : null);

const SYSTEM = `You write verses for the robot rappers in Bar Fight, a rap-battle party game. Each verse starts with a first line that ends in a blank, plus the kind of word that goes in the blank. You fill the blank with a short word or phrase of that kind (1 to 3 words, at most ${BF_MAX_WORD} characters) and then write ONE second line (at most ${BF_MAX_LINE - 12} characters) that rhymes with the word you chose and roasts the opponent or brags.

Rules: the second line must end in a word that rhymes with the blank. Punchy, silly, specific; battle-rap swagger. No quotation marks, no emoji, no explanations. Keep it party-friendly: cheeky is fine, but nothing hateful, sexual or cruel about real people.

Return the verses in the same order as the first lines.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verses'],
  properties: { verses: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['word', 'line'], properties: { word: { type: 'string' }, line: { type: 'string' } } } } },
} as const;

/** One verse per first line from Claude, or null (no key, rate cap, error, refusal). */
export async function smartVerses(items: Array<{ a: string; kind: string }>): Promise<Array<{ word: string; b: string }> | null> {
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
      messages: [{ role: 'user', content: items.map((it, i) => `${i + 1}. ${it.a} ____ (${it.kind})`).join('\n') }],
    }).finalMessage();
    if (msg.stop_reason === 'refusal') return null;
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const out = JSON.parse(text) as { verses?: Array<{ word?: unknown; line?: unknown }> };
    if (!Array.isArray(out.verses)) return null;
    return items.map((_, i) => {
      const v = out.verses![i];
      return { word: String(v?.word ?? '').trim().slice(0, BF_MAX_WORD), b: String(v?.line ?? '').replace(/^["“]|["”]$/g, '').trim().slice(0, BF_MAX_LINE) };
    });
  } catch (e) {
    console.warn('[bars] smart bots unavailable:', (e as Error).message);
    return null;
  }
}
