import { Vision, type Person } from './vision';
import type { VisionOut, WirePerson } from './vision.worker';

/**
 * The page's side of the person detector. Detection runs in a worker (vision.worker.ts) so the
 * render loop and the trigger never wait on it; one frame is in flight at a time and the newest
 * answer wins. If the worker can't start (an old browser), it falls back to running here.
 */
export class VisionHost {
  people: Person[] = [];
  /** When the latest answer arrived (performance.now). */
  at = 0;
  ms = 0;
  ready = false;
  error = '';
  inWorker = false;
  private worker: Worker | null = null;
  private local: Vision | null = null;
  private busy = false;
  private sentAt = 0;
  private initP: Promise<void> | null = null;

  init(): Promise<void> {
    return (this.initP ??= this.start());
  }

  private async start(): Promise<void> {
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined') {
      try {
        const w = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' });
        const ok = await new Promise<string | null>((res) => {
          const to = setTimeout(() => res('timed out'), 45000);
          w.onmessage = (e: MessageEvent<VisionOut>) => {
            if (e.data.k === 'ready') { clearTimeout(to); res(null); }
            else if (e.data.k === 'error') { clearTimeout(to); res(e.data.msg); }
          };
          w.onerror = (e) => { clearTimeout(to); res(e.message || 'worker failed'); };
          w.postMessage({ k: 'init' });
        });
        if (ok === null) {
          w.onmessage = (e: MessageEvent<VisionOut>) => this.from(e.data);
          w.onerror = () => { this.busy = false; };
          this.worker = w;
          this.inWorker = true;
          this.ready = true;
          return;
        }
        w.terminate();
        console.warn('Live Fire: detector worker failed, running on the page:', ok);
      } catch (e) {
        console.warn('Live Fire: no detector worker:', e);
      }
    }
    this.local = new Vision();
    await this.local.init();
    this.ready = this.local.ready;
    this.error = this.local.error;
  }

  private from(m: VisionOut): void {
    if (m.k === 'people') {
      this.busy = false;
      this.ms = m.ms;
      this.at = performance.now();
      this.people = m.people.map(toPerson);
    } else if (m.k === 'idle') this.busy = false;
    else if (m.k === 'error') console.warn('Live Fire detector:', m.msg);
  }

  /**
   * Hand over the current camera frame (`crop` = the ADS zoom: we analyse what's on screen).
   * Returns false when the previous frame is still being worked on.
   */
  frame(video: HTMLVideoElement, crop: number, vfov: number, aspect: number, cands: Array<{ id: string; sig: number[] }>): boolean {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!this.ready || !vw || !vh || video.readyState < 2) return false;
    // A lost answer (a worker hiccup) mustn't stop detection for good.
    if (this.busy && performance.now() - this.sentAt < 1500) return false;
    // ~640 px on the long side whatever way up the phone is.
    const width = vw >= vh ? 640 : 384;
    if (this.local) {
      if (this.local.grab(video, crop, width)) {
        this.local.detect(vfov, aspect);
        const now = performance.now();
        for (const p of this.local.people) this.local.identify(p, cands, now);
        this.people = this.local.people;
        this.ms = this.local.ms;
        this.at = now;
      }
      return true;
    }
    const c = Math.max(1, crop);
    const sw = Math.round(vw / c), sh = Math.round(vh / c);
    this.busy = true;
    this.sentAt = performance.now();
    createImageBitmap(video, Math.round((vw - sw) / 2), Math.round((vh - sh) / 2), sw, sh)
      .then((bmp) => this.worker!.postMessage({ k: 'frame', bmp, crop: c, width, vfov, aspect, cands }, [bmp]))
      .catch(() => { this.busy = false; });
    return true;
  }
}

function toPerson(w: WirePerson): Person {
  return { ...w, seenAt: performance.now(), votes: new Map(), sampledAt: 0 };
}
