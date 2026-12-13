/**
 * POST /bh/ai — Blockhollow's `/ai` chat command. The client sends the request, the block names it can
 * place and a sketch of the terrain; Claude answers with a build plan (JSON, schema below) that the
 * client turns into blocks. Needs ANTHROPIC_API_KEY on the server; without it the endpoint says so.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import Anthropic from '@anthropic-ai/sdk';

// Local dev keeps the key in server/.env (git-ignored); Render sets it in its Environment tab.
try { process.loadEnvFile(new URL('../../.env', import.meta.url)); } catch { /* no .env file */ }

const MODEL = process.env.BH_AI_MODEL ?? 'claude-haiku-5-5';
/** Haiku has no server-side refusal fallback (sending one is a 400). */
const FALLBACK = !MODEL.startsWith('claude-haiku');
/** Per address: one request at a time and at most this many an hour. */
const PER_HOUR = Number(process.env.BH_AI_PER_HOUR ?? 30);

let client: Anthropic | null = null;
const api = (): Anthropic | null => {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return null;
  return (client ??= new Anthropic({ timeout: 280_000, maxRetries: 1 }));
};

const SYSTEM = `You are the builder in Blockhollow, a blocky voxel sandbox game where 1 block = 1 metre. A player typed /ai followed by a request. You design what they ask for and answer with a build plan.

Coordinates are relative to the player and in blocks:
- x is to the player's right (negative = left), y is up, z is forward (away from the player).
- (0, 0, 0) is the air block just above the ground, 3 blocks in front of the player. y = -1 is the ground layer itself.
- The player stands at about (0, 0, -3). Keep builds in front of them (z >= 0) so they don't build on top of the player, unless asked.

Operations (later ones overwrite earlier ones; "from" and "to" are [x, y, z] and inclusive):
- fill: a solid box of the block.
- hollow: a box shell of the block with the inside cleared to air (walls, floor and roof in one go).
- set: one block at "from" ("to" is ignored; repeat "from").
- line: a straight or diagonal line of blocks from "from" to "to".
Use the block "air" to carve out doorways, windows and rooms.

"facing" is front, back, left, right or none (relative to the player as above):
- stairs: the direction you walk UP them. Roofs are rows of stairs facing the ridge from each side.
- doors, beds, furnaces, chests, pumpkins: the way they face (a bed's head points this way and it takes 2 blocks). A door also takes 2 blocks (place the bottom one).
- logs: front/back lie along z, left/right lie along x, none stands upright.
- iron_door and iron_trapdoor only open from a pressure plate beside them (put a *_pressure_plate on the floor on both sides); players can't open them by hand.
Everything else ignores facing; use none.

Building well:
- Real proportions: walls 4–5 blocks tall for a house, doors 2 tall, windows of glass or glass_pane, a floor, a roof that overhangs by 1, a light source (torch, lantern, glowstone) inside, and some furniture or decoration when it fits.
- Use the terrain sketch: put a foundation from the lowest ground up to y = -1 under the footprint if the ground dips, and clear the air above the footprint if it rises.
- Use materials that suit the request and contrast nicely (e.g. log corners and planks walls, cobblestone base, stairs roof).
- Size it to the request. A small house is about 7x7 to 11x11; a castle can be 40x40. Stay within x and z of -60..60 and y of -10..90, and under about 60 000 blocks.
- Use only block names from the list you are given, spelled exactly.

"say" is a short, friendly chat reply (one or two sentences) about what you built. If the request isn't something to build, answer it in "say" and return no ops. If it is unclear, build your best guess rather than asking.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['say', 'ops'],
  properties: {
    say: { type: 'string' },
    ops: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op', 'block', 'from', 'to', 'facing'],
        properties: {
          op: { type: 'string', enum: ['fill', 'hollow', 'set', 'line'] },
          block: { type: 'string' },
          from: { type: 'array', items: { type: 'integer' } },
          to: { type: 'array', items: { type: 'integer' } },
          facing: { type: 'string', enum: ['none', 'front', 'back', 'left', 'right'] },
        },
      },
    },
  },
} as const;

const busy = new Set<string>(), recent = new Map<string, number[]>();
function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((res) => {
    let s = ''; req.on('data', (d) => { s += d; if (s.length > 2e5) req.destroy(); });
    req.on('end', () => { try { res(JSON.parse(s || '{}')); } catch { res({}); } });
  });
}
function json(res: ServerResponse, code: number, data: unknown): void {
  res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data));
}

async function plan(prompt: string, blocks: string[], context: string): Promise<{ say: string; ops: unknown[] }> {
  const c = api()!;
  const stream = c.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    ...(FALLBACK ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    // The rules and the block list are the same for every request, so they are cached.
    system: [{ type: 'text', text: SYSTEM }, { type: 'text', text: `Block names you can use:\n${blocks.join(' ')}`, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: `${context}\n\nRequest: ${prompt}` }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') return { say: "I can't help build that one.", ops: [] };
  if (msg.stop_reason === 'max_tokens') throw new Error('That build was too big to plan in one go. Try something smaller.');
  const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  const out = JSON.parse(text) as { say?: unknown; ops?: unknown };
  return { say: typeof out.say === 'string' ? out.say : '', ops: Array.isArray(out.ops) ? out.ops : [] };
}

export function aiHttp(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname !== '/bh/ai') return next();
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
  if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
  if (!api()) return json(res, 503, { error: 'AI building isn\'t set up on this server (it needs ANTHROPIC_API_KEY).' });
  const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '?').split(',')[0].trim();
  const now = Date.now(), times = (recent.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (busy.has(ip)) return json(res, 429, { error: 'Still working on your last build.' });
  if (times.length >= PER_HOUR) return json(res, 429, { error: `That's ${PER_HOUR} AI builds this hour. Try again later.` });
  void body(req).then(async (b) => {
    const prompt = typeof b.prompt === 'string' ? b.prompt.trim().slice(0, 600) : '';
    const blocks = Array.isArray(b.blocks) ? b.blocks.filter((k): k is string => typeof k === 'string' && /^[a-z0-9_]{1,48}$/.test(k)).slice(0, 1500) : [];
    const context = typeof b.context === 'string' ? b.context.slice(0, 4000) : '';
    if (!prompt) return json(res, 400, { error: 'Tell me what to build: /ai build a small oak house' });
    if (!blocks.length) return json(res, 400, { error: 'No block list' });
    busy.add(ip); times.push(now); recent.set(ip, times);
    try { json(res, 200, await plan(prompt, blocks, context)); }
    catch (e) {
      console.error('[bh-ai]', e);
      const msg = e instanceof Anthropic.RateLimitError ? 'The AI is busy right now. Try again in a minute.'
        : e instanceof Anthropic.AuthenticationError ? 'The server\'s AI key was rejected.'
        : e instanceof Anthropic.APIError ? `AI error ${e.status ?? ''}`.trim()
        : e instanceof SyntaxError ? 'The AI sent back a plan I could not read. Try again.'
        : e instanceof Error ? e.message : 'AI request failed';
      json(res, 502, { error: msg });
    } finally { busy.delete(ip); }
  });
}
