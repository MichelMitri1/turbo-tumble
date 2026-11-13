/** Worker pool feeding generated chunks to whichever world is current. */
import type { ChunkData } from './gen';
import type { World } from './world';

export class ChunkLoader {
  private workers: Worker[] = [];
  private rr = 0; private epoch = 0;
  world: World | null = null;
  constructor(n = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2))) {
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./gen.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<ChunkData & { seed: number; epoch: number; cx: number; cz: number }>): void => {
        const d = e.data;
        if (this.world && d.seed === this.world.seed && d.epoch === this.epoch) this.world.provide(d.cx, d.cz, d);
      };
      this.workers.push(w);
    }
  }
  attach(world: World): void {
    this.world = world; const epoch = ++this.epoch;
    world.request = (cx, cz): void => this.workers[this.rr++ % this.workers.length].postMessage({ seed: world.seed, dim: world.dim, version: world.generation, epoch, cx, cz });
  }
}
