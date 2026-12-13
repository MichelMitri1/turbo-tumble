/**
 * Roundabout bot guessing. With ANTHROPIC_API_KEY on the server, each new sentence gets one Claude
 * request that returns a ranked list of guesses; each bot takes one from the list according to how
 * sharp it is. Without a key (or if it fails) bots guess from the prompt list: plausible wrong answers
 * first, the right one more and more likely as the clues pile up.
 */
import Anthropic from '@anthropic-ai/sdk';
import { CATS, type Cat } from '../../../client/src/roundabout/content';
import { RB_MAX_GUESS } from '../../../client/src/roundabout/protocol';

try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.RB_AI_MODEL ?? process.env.PP_AI_MODEL ?? 'claude-haiku-5-5';
const PER_HOUR = Number(process.env.RB_AI_PER_HOUR ?? 400);
const recent: number[] = [];
let client: Anthropic | null = null;
export const smartAvailable = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const api = () => (smartAvailable() ? (client ??= new Anthropic({ timeout: 15_000, maxRetries: 0 })) : null);

const SYSTEM = `You are guessing in Roundabout, a party game. A presenter is describing a secret ${'{'}category${'}'} using only clumsy fill-in-the-blank sentences built from a few allowed words, so read them loosely: they're hints, not precise statements. Famous people, places, things, movies, books and fairy tales are all fair game. Return your best guesses, most likely first (up to 5, each a short name or title, no explanations). Don't repeat any guess that's already been ruled out.`;

const schema = { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: { type: 'string' } } } } as const;

/** Ranked guesses for the sentences so far, or null (no key, rate-limited, error). */
export async function smartGuesses(cat: Cat, sentences: string[], ruledOut: string[]): Promise<string[] | null> {
  const c = api();
  if (!c || !sentences.length) return null;
  const now = Date.now();
  while (recent.length && now - recent[0]! > 3600_000) recent.shift();
  if (recent.length >= PER_HOUR) return null;
  recent.push(now);
  try {
    const msg = await c.beta.messages.stream({
      model: MODEL,
      max_tokens: 300,
      output_config: { format: { type: 'json_schema', schema } },
      system: [{ type: 'text', text: SYSTEM.replace('{category}', CATS[cat].they), cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `It's ${CATS[cat].they}.\nSentences so far:\n${sentences.map((s) => `- ${s}`).join('\n')}${ruledOut.length ? `\nAlready guessed wrong: ${ruledOut.join(', ')}` : ''}` }],
    }).finalMessage();
    if (msg.stop_reason === 'refusal') return null;
    const out = JSON.parse(msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) as { items?: unknown[] };
    return Array.isArray(out.items) ? out.items.map((s) => String(s ?? '').replace(/["“”]/g, '').trim().slice(0, RB_MAX_GUESS)).filter(Boolean) : null;
  } catch (e) {
    console.warn('[roundabout] smart bots unavailable:', (e as Error).message);
    return null;
  }
}
