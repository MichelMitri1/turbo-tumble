// Party-game narrator: pre-record a game's fixed lines and prompts with the Kokoro neural voice
// (Apache-2.0, runs locally) so the big screen plays them instantly. Lines with player names and
// answers are voiced live in the browser by client/src/voice/voice-worker.ts with the same voice.
//   node tools/voice-render.mjs press|ooc|roundabout|dead|crowd|baked|motion|sling|spin|bars   (only renders lines that are missing)
// Each game's client/src/<dir>/voice-lines.ts exports VOICE, ALL_LINES and speakable().
// Output: client/public/<dir>/vo/<hash>.m4a + index.json { text: file }. Needs macOS afconvert.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = new URL('..', import.meta.url).pathname;
const require = createRequire(path.join(ROOT, 'client/package.json'));
const { KokoroTTS } = require('kokoro-js');
const { tsImport } = require('tsx/esm/api');

const GAMES = { press: 'press', ooc: 'ooc', roundabout: 'roundabout', dead: 'dead', crowd: 'crowd', baked: 'baked', motion: 'motion', sling: 'sling', spin: 'spin', bars: 'bars' };
const dir = GAMES[process.argv[2]];
if (!dir) { console.log('usage: node tools/voice-render.mjs press|ooc|roundabout|dead|crowd|baked|motion|sling|spin|bars'); process.exit(1); }
const { ALL_LINES, VOICE, voiceKey, speakable } = await tsImport(path.join(ROOT, `client/src/${dir}/voice-lines.ts`), import.meta.url);

const OUT = path.join(ROOT, `client/public/${dir}/vo`);
fs.mkdirSync(OUT, { recursive: true });
const indexFile = path.join(OUT, 'index.json');
const index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : {};

const lines = [...new Set(ALL_LINES.map(voiceKey))];
const todo = lines.filter((l) => !index[l] || !fs.existsSync(path.join(OUT, index[l])));
console.log(`${lines.length} lines, ${todo.length} to render with ${VOICE}`);

// KOKORO_DIR: a folder holding onnx-community/Kokoro-82M-v1.0-ONNX (else it downloads from Hugging Face).
if (process.env.KOKORO_DIR) {
  const { env } = require('@huggingface/transformers');
  env.localModelPath = process.env.KOKORO_DIR;
  env.allowRemoteModels = false;
}
// q8, the same model the browser uses for live lines, so both sound identical.
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ppvo-'));
let n = 0;
for (const line of todo) {
  const audio = await tts.generate(speakable(line), { voice: VOICE });
  const file = createHash('sha1').update(`${VOICE}|${line}`).digest('hex').slice(0, 12) + '.m4a';
  const wav = path.join(tmp, 'x.wav');
  await audio.save(wav);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '48000', wav, path.join(OUT, file)]);
  index[line] = file;
  if (++n % 20 === 0) { console.log(n, '/', todo.length); fs.writeFileSync(indexFile, JSON.stringify(index)); }
}
// Drop clips for lines that no longer exist.
const keep = new Set(lines);
for (const k of Object.keys(index)) if (!keep.has(k)) { fs.rmSync(path.join(OUT, index[k]), { force: true }); delete index[k]; }
fs.writeFileSync(indexFile, JSON.stringify(index));
fs.rmSync(tmp, { recursive: true, force: true });
console.log('done:', Object.keys(index).length, 'clips');
