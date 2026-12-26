/**
 * Motion Sickness bots: with ANTHROPIC_API_KEY on the server, Claude writes the bots' motions, their
 * debate speeches, the bot crowd's heckles and an amendment, and then their rebuttals to the amended
 * motion. Without it the house content stands in.
 */
import Anthropic from '@anthropic-ai/sdk';
import { MS_MAX_COMMENT, MS_MAX_MOTION, MS_MAX_SPEECH, MS_MAX_WORD, words } from '../../../client/src/motion/protocol';

try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.MS_AI_MODEL ?? process.env.PP_AI_MODEL ?? 'claude-haiku-5-5';
const PER_HOUR = Number(process.env.MS_AI_PER_HOUR ?? 300);
const recent: number[] = [];
let client: Anthropic | null = null;
const available = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
const api = () => (available() ? (client ??= new Anthropic({ timeout: 25_000, maxRetries: 0 })) : null);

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
      // Haiku thinks by default; these are quick party lines, so skip it (allowed at effort high or below).
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
    }).finalMessage();
    if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') return null;
    return JSON.parse(msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')) as T;
  } catch (e) {
    console.warn('[motion] smart bots unavailable:', (e as Error).message);
    return null;
  }
}

const clean = (t: unknown, max: number) => String(t ?? '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
/** A speech, cut at a sentence end if it runs long. */
function speech(t: unknown): string {
  const s = clean(t, 2000);
  if (s.length <= MS_MAX_SPEECH) return s;
  const cut = s.slice(0, MS_MAX_SPEECH);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}
const SAFE = 'Party-friendly: cheeky and absurd is fine; nothing hateful, sexual, political-partisan or cruel about real people or groups.';

const MOTION_SYSTEM = `You write motions for bot players in Motion Sickness, a party game set at a small-town hall meeting where players debate goofy opinions. A motion is a short, silly, debatable opinion stated as fact, like "All menus need photos of the food on them" or "The high school mascot should be really, really scary". Each one: 4–10 words, at most ${MS_MAX_MOTION - 10} characters, no ending punctuation, easy to argue both for and against, with concrete nouns that are fun to swap. All different from each other and from those two examples. ${SAFE}`;

export async function smartMotions(n: number, avoid: string[]): Promise<string[] | null> {
  if (n <= 0) return [];
  const out = await ask<{ motions?: unknown[] }>(MOTION_SYSTEM, {
    type: 'object', additionalProperties: false, required: ['motions'],
    properties: { motions: { type: 'array', items: { type: 'string' } } },
  }, `Write ${n} motions.${avoid.length ? ` Not these, already used: ${avoid.slice(-30).join(' | ')}` : ''}`, 1500);
  if (!Array.isArray(out?.motions)) return null;
  const got = out!.motions!.map((m) => clean(m, MS_MAX_MOTION).replace(/[.!]+$/, '')).filter((m) => words(m).length >= 3);
  return got.length >= n ? got.slice(0, n) : null;
}

const DEBATE_SYSTEM = `You play bots in Motion Sickness, a town-hall debate party game. Two debaters argue a goofy motion, one FOR and one AGAINST, while the crowd runs to the side they back and shouts heckles. Speeches are read aloud by a text-to-speech voice, so write them to be spoken: 25–40 words (at most ${MS_MAX_SPEECH - 20} characters), one punchy over-the-top argument with a funny made-up fact, small-town flavour, a confident closer. No stage directions, no emoji. Heckles are 1–6 word crowd shouts (at most ${MS_MAX_COMMENT - 6} characters) about this motion. ${SAFE}`;

export interface DebateBrain { pro?: string; con?: string; heckles: string[]; amend?: { i: number; w: string } }

export async function smartDebate(motion: string, need: { pro: boolean; con: boolean }, heckles: number): Promise<DebateBrain | null> {
  const ws = words(motion);
  const out = await ask<{ pro?: unknown; con?: unknown; heckles?: unknown[]; amendWord?: unknown; amendIndex?: unknown }>(DEBATE_SYSTEM, {
    type: 'object', additionalProperties: false, required: ['pro', 'con', 'heckles', 'amendIndex', 'amendWord'],
    properties: { pro: { type: 'string' }, con: { type: 'string' }, heckles: { type: 'array', items: { type: 'string' } }, amendIndex: { type: 'integer' }, amendWord: { type: 'string' } },
  }, `Motion: "${motion}"
Words, numbered from 0: ${ws.map((w, i) => `${i}:${w}`).join(' ')}
${need.pro ? 'pro: the opening speech FOR the motion.' : 'pro: "" (a human argues it).'}
${need.con ? 'con: the opening speech AGAINST the motion.' : 'con: "" (a human argues it).'}
heckles: ${Math.max(1, heckles)} different crowd heckles.
amendIndex + amendWord: the funniest single-word swap for the mid-debate amendment: replace word amendIndex with amendWord (one word, at most ${MS_MAX_WORD} characters) so the motion becomes absurd in a new direction but still debatable, e.g. "We need more spiders" → "We need hotter spiders".`, 2000);
  if (!out) return null;
  const i = Number(out.amendIndex);
  const w = clean(out.amendWord, MS_MAX_WORD).split(/\s+/)[0] ?? '';
  return {
    ...(need.pro && out.pro ? { pro: speech(out.pro) } : {}),
    ...(need.con && out.con ? { con: speech(out.con) } : {}),
    heckles: Array.isArray(out.heckles) ? out.heckles.map((h) => clean(h, MS_MAX_COMMENT)).filter(Boolean) : [],
    ...(Number.isInteger(i) && i >= 0 && i < ws.length && w ? { amend: { i, w } } : {}),
  };
}

export async function smartRebuttals(motion: string, original: string, need: { pro: boolean; con: boolean }, said: { pro?: string; con?: string }): Promise<{ pro?: string; con?: string } | null> {
  if (!need.pro && !need.con) return {};
  const out = await ask<{ pro?: unknown; con?: unknown }>(DEBATE_SYSTEM, {
    type: 'object', additionalProperties: false, required: ['pro', 'con'],
    properties: { pro: { type: 'string' }, con: { type: 'string' } },
  }, `The motion was "${original}". The crowd just amended it to: "${motion}".
${said.pro ? `FOR opened with: "${said.pro}"\n` : ''}${said.con ? `AGAINST opened with: "${said.con}"\n` : ''}Write the rebuttals, reacting to the amendment (the sides stay the same: FOR still argues for the new motion).
${need.pro ? 'pro: the rebuttal FOR the amended motion.' : 'pro: ""'}
${need.con ? 'con: the rebuttal AGAINST the amended motion.' : 'con: ""'}`, 1500);
  if (!out) return null;
  return {
    ...(need.pro && out.pro ? { pro: speech(out.pro) } : {}),
    ...(need.con && out.con ? { con: speech(out.con) } : {}),
  };
}
