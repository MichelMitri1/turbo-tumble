/**
 * Live narrator voice for the party games: Kokoro-82M (Apache-2.0) running in the browser, the
 * same voice as each game's pre-recorded clips. The model (~90 MB) downloads once from Hugging Face and is cached.
 * In: { id, text, voice, prio } | { bump: id, prio } · (prio 2 = say now, 1 = soon, 0 = whenever) Out: { ready } | { id, audio, rate } | { id, error } | { failed }
 */
import { KokoroTTS } from 'kokoro-js';
import { env } from '@huggingface/transformers';
// Serve the ONNX runtime from this site (transformers.js would fetch 21 MB from a CDN each time).
import ortMjs from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs?url';
import ortWasm from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm?url';

env.backends.onnx.wasm!.wasmPaths = { mjs: new URL(ortMjs, location.href).href, wasm: new URL(ortWasm, location.href).href };
// Threads need cross-origin isolation (the screen page is served with COOP/COEP); ~3x faster.
env.backends.onnx.wasm!.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;

// Worker globals, typed by hand (the webworker lib would clash with the DOM lib project-wide).
const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(m, transfer);

type Job = { id: number; text: string; voice: string; prio: number; speed?: number };
const queue: Job[] = [];
let tts: KokoroTTS | null = null;
let busy = false;

const load = (async () => {
  try {
    // q8 on WASM: the smallest download (~90 MB, cached after the first game) and fast enough for
    // one short line at a time. (WebGPU needs the 330 MB fp32 model.)
    tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm' });
    post({ ready: true, threads: env.backends.onnx.wasm!.numThreads });
    void pump();
  } catch (e) {
    post({ failed: String(e) });
  }
})();

async function pump(): Promise<void> {
  if (busy || !tts) return;
  busy = true;
  for (;;) {
    // generate() blocks this thread, so requests pile up as unread messages: let them all land in
    // the queue before choosing, or priorities never apply.
    await new Promise((r) => setTimeout(r, 4));
    const job = queue.shift();
    if (!job) break;
    try {
      const t = performance.now();
      const out = await tts.generate(job.text, { voice: job.voice as 'af_heart', speed: job.speed ?? 1 });
      const audio = out.audio as Float32Array;
      post({ id: job.id, audio, rate: out.sampling_rate, ms: Math.round(performance.now() - t), queued: queue.length }, [audio.buffer]);
    } catch (e) {
      post({ id: job.id, error: String(e) });
    }
  }
  busy = false;
}

/** Keep the queue ordered by priority (first come first served within a level). */
function enqueue(j: Job): void {
  const i = queue.findIndex((q) => q.prio < j.prio);
  if (i < 0) queue.push(j);
  else queue.splice(i, 0, j);
}

self.onmessage = (e: MessageEvent<{ id: number; text: string; voice: string; prio?: number; bump?: number; speed?: number }>) => {
  const { id, text, voice, prio = 0, bump, speed } = e.data;
  if (bump) {
    const i = queue.findIndex((j) => j.id === bump);
    if (i >= 0 && queue[i]!.prio < prio) {
      const [j] = queue.splice(i, 1);
      enqueue({ ...j!, prio });
    }
    return;
  }
  enqueue({ id, text, voice, prio, speed });
  void load.then(pump);
};
