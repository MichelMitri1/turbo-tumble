import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { httpsLan } from './vite-https-lan';

/**
 * MediaPipe's WebAssembly runtime (Padel's camera swings) is ~13 MB a file, so it isn't committed:
 * it's served from node_modules at /mediapipe/ in dev and copied into the build.
 */
function mediapipeWasm(): Plugin {
  const dirs = ['../node_modules/@mediapipe/tasks-vision/wasm', './node_modules/@mediapipe/tasks-vision/wasm'].map((d) => fileURLToPath(new URL(d, import.meta.url)));
  const dir = () => dirs.find((d) => existsSync(d)) ?? dirs[0]!;
  const FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'vision_wasm_nosimd_internal.js', 'vision_wasm_nosimd_internal.wasm'];
  return {
    name: 'mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use('/mediapipe/', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '');
        if (!FILES.includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(join(dir(), name)));
      });
    },
    generateBundle() {
      for (const f of FILES) this.emitFile({ type: 'asset', fileName: `mediapipe/${f}`, source: readFileSync(join(dir(), f)) });
    },
  };
}

/** Punchline Press's big screen: cross-origin isolation so its neural narrator can use threads (same headers as the server). */
function isolatedPages(): Plugin {
  return {
    name: 'isolated-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (/^\/(punchline-press|out-of-context|roundabout|dead-wrong|tough-crowd|half-baked|motion-sickness|slingularity|spinnacle|bar-fight)\/?(index\.html)?(\?|$)/.test(req.url ?? '')) res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        // Workers started from an isolated page must carry COEP too (harmless everywhere else).
        if (res.hasHeader('Cross-Origin-Opener-Policy') || /worker/.test(String(req.headers['sec-fetch-dest'] ?? ''))) res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [mediapipeWasm(), isolatedPages(), httpsLan(fileURLToPath(new URL('./.cert', import.meta.url)))],
  // Workers as ES modules in the build too (as in dev): Padel's pose worker.
  worker: { format: 'es' },
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('../shared/src', import.meta.url)) },
  },
  // allowedHosts: `npm run share`'s public tunnel (https://<random>.trycloudflare.com).
  server: { port: 5173, host: true, allowedHosts: ['.trycloudflare.com'], fs: { allow: ['..'] } },
  // The main chunk is ~5 MB, mostly Rapier's inlined WebAssembly (revisit in Phase 8).
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    // One page per game, plus the arcade hub at /. New games add their page here.
    rollupOptions: {
      input: {
        hub: fileURLToPath(new URL('./index.html', import.meta.url)),
        'turbo-tumble': fileURLToPath(new URL('./turbo-tumble/index.html', import.meta.url)),
        'arena-crown': fileURLToPath(new URL('./arena-crown/index.html', import.meta.url)),
        'kitten-kaboom': fileURLToPath(new URL('./kitten-kaboom/index.html', import.meta.url)),
        boostball: fileURLToPath(new URL('./boostball/index.html', import.meta.url)),
        'last-card': fileURLToPath(new URL('./last-card/index.html', import.meta.url)),
        arba3meyeh: fileURLToPath(new URL('./arba3meyeh/index.html', import.meta.url)),
        'corner-pocket': fileURLToPath(new URL('./corner-pocket/index.html', import.meta.url)),
        windfall: fileURLToPath(new URL('./windfall/index.html', import.meta.url)),
        'zero-hour': fileURLToPath(new URL('./zero-hour/index.html', import.meta.url)),
        jackaroo: fileURLToPath(new URL('./jackaroo/index.html', import.meta.url)),
        matchday: fileURLToPath(new URL('./matchday/index.html', import.meta.url)),
        starfall: fileURLToPath(new URL('./starfall/index.html', import.meta.url)),
        'starfall-3d': fileURLToPath(new URL('./starfall-3d/index.html', import.meta.url)),
        velora: fileURLToPath(new URL('./velora/index.html', import.meta.url)),
        padel: fileURLToPath(new URL('./padel/index.html', import.meta.url)),
        'padel-remote': fileURLToPath(new URL('./padel/remote/index.html', import.meta.url)),
        darts: fileURLToPath(new URL('./darts/index.html', import.meta.url)),
        'sticky-jack': fileURLToPath(new URL('./sticky-jack/index.html', import.meta.url)),
        'crumple-zone': fileURLToPath(new URL('./crumple-zone/index.html', import.meta.url)),
        fizzbox: fileURLToPath(new URL('./fizzbox/index.html', import.meta.url)),
        bloodwork: fileURLToPath(new URL('./bloodwork/index.html', import.meta.url)),
        hillbreaker: fileURLToPath(new URL('./hillbreaker/index.html', import.meta.url)),
        blockhollow: fileURLToPath(new URL('./blockhollow/index.html', import.meta.url)),
        'punchline-press': fileURLToPath(new URL('./punchline-press/index.html', import.meta.url)),
        'punchline-press-play': fileURLToPath(new URL('./punchline-press/play/index.html', import.meta.url)),
        'out-of-context': fileURLToPath(new URL('./out-of-context/index.html', import.meta.url)),
        'out-of-context-play': fileURLToPath(new URL('./out-of-context/play/index.html', import.meta.url)),
        roundabout: fileURLToPath(new URL('./roundabout/index.html', import.meta.url)),
        'roundabout-play': fileURLToPath(new URL('./roundabout/play/index.html', import.meta.url)),
        racket: fileURLToPath(new URL('./racket/index.html', import.meta.url)),
        'racket-play': fileURLToPath(new URL('./racket/play/index.html', import.meta.url)),
        'dead-wrong': fileURLToPath(new URL('./dead-wrong/index.html', import.meta.url)),
        'dead-wrong-play': fileURLToPath(new URL('./dead-wrong/play/index.html', import.meta.url)),
        'tough-crowd': fileURLToPath(new URL('./tough-crowd/index.html', import.meta.url)),
        'tough-crowd-play': fileURLToPath(new URL('./tough-crowd/play/index.html', import.meta.url)),
        'half-baked': fileURLToPath(new URL('./half-baked/index.html', import.meta.url)),
        'half-baked-play': fileURLToPath(new URL('./half-baked/play/index.html', import.meta.url)),
        'motion-sickness': fileURLToPath(new URL('./motion-sickness/index.html', import.meta.url)),
        'motion-sickness-play': fileURLToPath(new URL('./motion-sickness/play/index.html', import.meta.url)),
        spinnacle: fileURLToPath(new URL('./spinnacle/index.html', import.meta.url)),
        'spinnacle-play': fileURLToPath(new URL('./spinnacle/play/index.html', import.meta.url)),
        'bar-fight': fileURLToPath(new URL('./bar-fight/index.html', import.meta.url)),
        'bar-fight-play': fileURLToPath(new URL('./bar-fight/play/index.html', import.meta.url)),
        'live-fire': fileURLToPath(new URL('./live-fire/index.html', import.meta.url)),
        'live-fire-play': fileURLToPath(new URL('./live-fire/play/index.html', import.meta.url)),
        slingularity: fileURLToPath(new URL('./slingularity/index.html', import.meta.url)),
        'slingularity-play': fileURLToPath(new URL('./slingularity/play/index.html', import.meta.url)),
      },
    },
  },
});
