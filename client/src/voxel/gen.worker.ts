/** Terrain generation off the main thread. Stateless: (seed, cx, cz) → chunk arrays. */
import { type Dim, Generator } from './gen';

let gen: Generator | null = null;
self.onmessage = (e: MessageEvent<{ seed: number; dim: Dim; version: number; epoch: number; cx: number; cz: number }>): void => {
  const { seed, dim, version, epoch, cx, cz } = e.data;
  if (!gen || gen.seed !== seed || gen.dim !== dim || gen.version !== version) gen = new Generator(seed, dim, version);
  const d = gen.generate(cx, cz);
  (self as unknown as Worker).postMessage({ seed, epoch, cx, cz, ...d }, [d.blocks.buffer, d.biome.buffer, d.tint.buffer]);
};
