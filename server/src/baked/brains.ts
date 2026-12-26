/**
 * Half-Baked bots: when the server has ANTHROPIC_API_KEY, Claude fills the bots' problem blanks and
 * invents their gadgets (name, tagline and a napkin sketch as simple shapes) in one request each per
 * round; otherwise they use the house fills and the house doodle generator.
 */
import Anthropic from '@anthropic-ai/sdk';
import { shapesToDrawing, type Shape } from '../../../client/src/baked/content';
import { HB_MAX_FILL, HB_MAX_NAME, HB_MAX_TAG, type Drawing } from '../../../client/src/baked/protocol';

try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.HB_AI_MODEL ?? process.env.PP_AI_MODEL ?? 'claude-haiku-5-5';
const PER_HOUR = Number(process.env.HB_AI_PER_HOUR ?? 200);
const recent: number[] = [];
let client: Anthropic | null = null;
const available = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const api = () => (available() ? (client ??= new Anthropic({ timeout: 40_000, maxRetries: 0 })) : null);

function budget(): boolean {
  const now = Date.now();
  while (recent.length && now - recent[0]! > 3600_000) recent.shift();
  if (recent.length >= PER_HOUR) return false;
  recent.push(now);
  return true;
}

async function ask<T>(system: string, schema: Record<string, unknown>, user: string, maxTokens: number): Promise<T | null> {
  const c = api();
  if (!c || !budget()) return null;
  try {
    const msg = await c.beta.messages.stream({
      model: MODEL,
      max_tokens: maxTokens,
      output_config: { format: { type: 'json_schema', schema } },
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
    }).finalMessage();
    if (msg.stop_reason === 'refusal') return null;
    return JSON.parse(msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) as T;
  } catch (e) {
    console.warn('[baked] smart bots unavailable:', (e as Error).message);
    return null;
  }
}

const clean = (t: unknown, max: number) => String(t ?? '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

const FILL_SYSTEM = `You fill in the blanks for bot players in Half-Baked, a party game where players write everyday problems for each other to solve with silly inventions. Each template has one blank (___). Return only the words that go in the blank: short (2–7 words, at most ${HB_MAX_FILL - 8} characters), specific, relatable and funny, so the finished sentence is a problem someone could invent a gadget for. Party-friendly: no hateful, sexual or cruel content about real people. Same order as the templates.`;

export async function smartFills(templates: string[]): Promise<string[] | null> {
  if (!templates.length) return null;
  const out = await ask<{ fills?: unknown[] }>(FILL_SYSTEM, {
    type: 'object', additionalProperties: false, required: ['fills'],
    properties: { fills: { type: 'array', items: { type: 'string' } } },
  }, templates.map((t, i) => `${i + 1}. ${t}`).join('\n'), 1200);
  if (!Array.isArray(out?.fills)) return null;
  return templates.map((_, i) => clean(out!.fills![i], HB_MAX_FILL));
}

const INVENT_SYSTEM = `You play the bot inventors in Half-Baked, a party game: each bot gets an everyday problem and invents a ridiculous gadget that solves it, sketched on a napkin, with a product name and a tagline, pitched like a 1960s trade-fair huckster.

For each problem return:
- name: a catchy product name, at most ${HB_MAX_NAME} characters.
- tagline: a punchy slogan, at most ${HB_MAX_TAG - 10} characters.
- shapes: a simple black-ink line drawing of the gadget, like a quick napkin doodle, in a 100×100 box (x right, y down). 12–30 shapes. Each shape is { k, c, n, t }:
  - k "line" or "poly": n = [x1,y1,x2,y2,…] a polyline (closing a poly means repeating the first point).
  - k "circle": n = [cx, cy, r] or [cx, cy, rx, ry] (radii in the same 0..100 units, horizontally scaled).
  - k "rect": n = [x, y, w, h].
  - k "arrow": n = [x1, y1, x2, y2] pointing from a label to a part.
  - k "text": n = [x, y] the label's left baseline; t = a 1–3 word handwritten label (at most 20 characters). Add 2–4 labels naming the funny parts, each with an arrow.
  - c: colour index, 0 ink (most lines), 1 red, 2 blue (labels and arrows), 3 green, 4 yellow highlighter (one or two fat highlight strokes for colour).
  Keep everything inside 5..95, make the gadget big and centered, and make the drawing actually depict the idea (recognisable parts, maybe a stick-figure user). t is "" for non-text shapes.
Party-friendly: cheeky is fine, nothing hateful, sexual or cruel about real people. Same order as the problems.`;

export interface BotInvention { name: string; tagline: string; d: Drawing }

export async function smartInventions(problems: string[]): Promise<Array<BotInvention | null> | null> {
  if (!problems.length) return null;
  const shape = {
    type: 'object', additionalProperties: false, required: ['k', 'c', 'n', 't'],
    properties: { k: { type: 'string', enum: ['line', 'poly', 'circle', 'rect', 'arrow', 'text'] }, c: { type: 'integer' }, n: { type: 'array', items: { type: 'number' } }, t: { type: 'string' } },
  };
  const out = await ask<{ inventions?: Array<{ name?: unknown; tagline?: unknown; shapes?: unknown }> }>(INVENT_SYSTEM, {
    type: 'object', additionalProperties: false, required: ['inventions'],
    properties: { inventions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'tagline', 'shapes'], properties: { name: { type: 'string' }, tagline: { type: 'string' }, shapes: { type: 'array', items: shape } } } } },
  }, problems.map((p, i) => `${i + 1}. Problem: ${p}`).join('\n'), 3000 + 2200 * problems.length);
  if (!Array.isArray(out?.inventions)) return null;
  return problems.map((_, i) => {
    const x = out!.inventions![i];
    const name = clean(x?.name, HB_MAX_NAME);
    const d = Array.isArray(x?.shapes) ? shapesToDrawing(x!.shapes as Shape[]) : null;
    if (!name || !d || d.s.length < 3) return null;
    return { name, tagline: clean(x?.tagline, HB_MAX_TAG), d };
  });
}
