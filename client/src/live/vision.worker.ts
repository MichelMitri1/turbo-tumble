import { Vision } from './vision';

/**
 * The person detector, off the main thread: both models together cost tens of milliseconds a frame
 * on a phone, which on the page would stall rendering and the trigger. The page posts the camera
 * frame (already centre-cropped for ADS) as an ImageBitmap; we answer with the people in it.
 *
 * MediaPipe loads its WebAssembly glue with importScripts, which module workers don't have: it then
 * falls back to `self.import(url)`, which we provide (as Padel's pose worker does).
 */
export interface WirePerson {
  track: number;
  box: { x: number; y: number; w: number; h: number };
  score: number;
  lm: Float32Array | null;
  dist: number;
  who?: string;
  whoScore: number;
}
type In =
  | { k: 'init' }
  | { k: 'frame'; bmp: ImageBitmap; crop: number; width: number; vfov: number; aspect: number; cands: Array<{ id: string; sig: number[] }> };
export type VisionOut = { k: 'ready' } | { k: 'error'; msg: string } | { k: 'people'; people: WirePerson[]; ms: number } | { k: 'idle' };

interface WorkerScope {
  import?: (url: string) => Promise<void>;
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<In>) => void) | null;
}
const scope = self as unknown as WorkerScope;
scope.import = async (url: string) => {
  const code = await (await fetch(url)).text();
  (0, eval)(code);
};

const vision = new Vision();
const post = (m: VisionOut, tr: Transferable[] = []) => scope.postMessage(m, tr);

scope.onmessage = async (e: MessageEvent<In>) => {
  const m = e.data;
  if (m.k === 'init') {
    await vision.init();
    post(vision.error ? { k: 'error', msg: vision.error } : { k: 'ready' });
    return;
  }
  try {
    if (!vision.ready || !vision.grab(m.bmp, m.crop, m.width, true)) { post({ k: 'idle' }); return; }
    vision.detect(m.vfov, m.aspect);
    const now = performance.now();
    for (const p of vision.people) vision.identify(p, m.cands, now);
    const tr: Transferable[] = [];
    const people = vision.people.map((p): WirePerson => {
      const lm = p.lm ? p.lm.slice() : null;
      if (lm) tr.push(lm.buffer);
      return { track: p.track, box: p.box, score: p.score, lm, dist: p.dist, who: p.who, whoScore: p.whoScore };
    });
    post({ k: 'people', people, ms: vision.ms }, tr);
  } catch (err) {
    post({ k: 'error', msg: (err as Error).message });
    post({ k: 'idle' });
  } finally {
    m.bmp.close();
  }
};
