import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';
import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { initPhysics } from '../../shared/src/physics/PhysicsWorld';
import { DEFAULT_SERVER_PORT, PROTOCOL_VERSION, ROOM_NAME } from '../../shared/src/net/Protocol';
import { RaceRoom } from './rooms/RaceRoom';
import { CrownfallRoom } from './rooms/CrownfallRoom';
import { KittensRoom } from './rooms/KittensRoom';
import { RocketRoom } from './rooms/RocketRoom';
import { LastCardRoom } from './rooms/LastCardRoom';
import { FourHundredRoom } from './rooms/FourHundredRoom';
import { PoolRoom } from './rooms/PoolRoom';
import { FpsRoom } from './rooms/FpsRoom';
import { JackarooRoom } from './rooms/JackarooRoom';
import { FootballRoom } from './rooms/FootballRoom';
import { PadelRoom } from './rooms/PadelRoom';
import { PadelRemoteRoom } from './rooms/PadelRemoteRoom';
import { DartsRoom } from './rooms/DartsRoom';
import { StickyRoom } from './rooms/StickyRoom';
import { StarfallRoom } from './rooms/StarfallRoom';
import { VeloraRoom } from './rooms/VeloraRoom';
import { BlockhollowRoom } from './rooms/BlockhollowRoom';
import { PressRoom } from './rooms/PressRoom';
import { OocRoom } from './rooms/OocRoom';
import { RoundaboutRoom } from './rooms/RoundaboutRoom';
import { RacketRoom } from './rooms/RacketRoom';
import { DeadRoom } from './rooms/DeadRoom';
import { CrowdRoom } from './rooms/CrowdRoom';
import { BakedRoom } from './rooms/BakedRoom';
import { MotionRoom } from './rooms/MotionRoom';
import { SpinRoom } from './rooms/SpinRoom';
import { BarRoom } from './rooms/BarRoom';
import { LiveFireRoom } from './rooms/LiveFireRoom';
import { SlingRoom } from './rooms/SlingRoom';
import { CrumpleRoom } from './rooms/CrumpleRoom';
import { WindfallRoom } from './rooms/WindfallRoom';
import { WF_ROOM } from '../../client/src/windfall/net/protocol';
import { CRUMPLE_ROOM } from '../../client/src/crumple/net/protocol';
import { realmsHttp } from './blockhollow/realms';
import { aiHttp } from './blockhollow/ai';
import { BH_ROOM } from '../../client/src/voxel/net/protocol';
import { KK_ROOM } from '../../client/src/kittens/net/protocol';
import { CF_ROOM } from '../../client/src/arena/net/protocol';
import { RB_ROOM } from '../../client/src/rocket/net/protocol';
import { LC_ROOM } from '../../client/src/lastcard/net/protocol';
import { FH_ROOM } from '../../client/src/arba3meyeh/net/protocol';
import { PL_ROOM } from '../../client/src/pool/net/protocol';
import { FP_ROOM, FP_ZM_ROOM } from '../../client/src/fps/net/protocol';
import { JK_ROOM } from '../../client/src/jackaroo/net/protocol';
import { FB_ROOM } from '../../client/src/football/net/protocol';
import { PD_ROOM } from '../../client/src/padel/net/protocol';
import { PR_ROOM } from '../../client/src/padel/remote/protocol';
import { DT_ROOM } from '../../client/src/darts/net/protocol';
import { SJ_ROOM } from '../../client/src/sticky/net/protocol';
import { SF_ROOM } from '../../client/src/starfall/net/protocol';
import { VL_ROOM } from '../../client/src/velora/net/protocol';
import { PP_ROOM } from '../../client/src/press/protocol';
import { OC_ROOM } from '../../client/src/ooc/protocol';
import { RB_ROOM as ROUNDABOUT_ROOM } from '../../client/src/roundabout/protocol';
import { RK_ROOM } from '../../client/src/racket/protocol';
import { DW_ROOM } from '../../client/src/dead/protocol';
import { TC_ROOM } from '../../client/src/crowd/protocol';
import { HB_ROOM } from '../../client/src/baked/protocol';
import { MS_ROOM } from '../../client/src/motion/protocol';
import { SP_ROOM } from '../../client/src/spin/protocol';
import { BF_ROOM } from '../../client/src/bars/protocol';
import { LF_ROOM } from '../../client/src/live/protocol';
import { SG_ROOM } from '../../client/src/sling/protocol';
import { LAN_MODE, lanAddresses } from './lan';

/**
 * Turbo Tumble game server: Colyseus rooms over WebSockets. If the client has
 * been built (`npm run build`), the same port also serves the game itself, so a
 * single process is all a deployment needs.
 *
 *   PORT=2567 npm run server
 */
const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
const dist = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../client/dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

type Next = () => void;
interface ExpressLike {
  get(path: string, handler: (req: IncomingMessage, res: ServerResponse) => void): void;
  use(handler: (req: IncomingMessage, res: ServerResponse, next: Next) => void): void;
}

const ISOLATED_PAGES = /^\/(punchline-press|out-of-context|roundabout|dead-wrong|tough-crowd|half-baked|motion-sickness|slingularity|spinnacle|bar-fight)\/?(index\.html)?$/;

/** Minimal static file handler for client/dist: one page per game, plus the hub at /. */
function serveClient(req: IncomingMessage, res: ServerResponse, next: Next): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.startsWith('/matchmake')) return next();
  let file = normalize(join(dist, decodeURIComponent(url.pathname)));
  if (!file.startsWith(dist)) return next();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) {
    // Unknown path: fall back to its game's page (first path segment), else the hub.
    const game = join(dist, url.pathname.split('/')[1] ?? '', 'index.html');
    file = game.startsWith(dist) && existsSync(game) ? game : join(dist, 'index.html');
  }
  if (!existsSync(file)) return next();
  res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
  // Punchline Press's big screen runs its neural narrator multi-threaded, which needs cross-origin isolation.
  // Workers it starts must carry COEP too; scripts always do, since the browser may reuse a cached
  // script response to start a worker. (COEP on a non-page response changes nothing else.)
  if (ISOLATED_PAGES.test(url.pathname)) res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (ISOLATED_PAGES.test(url.pathname) || extname(file) !== '.html') res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  if (file.includes(`${join('dist', 'assets')}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  let body: Buffer = readFileSync(file);
  if (COMPRESSIBLE.has(extname(file)) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    let gz = gzipCache.get(file);
    if (!gz) gzipCache.set(file, (gz = gzipSync(body, { level: 6 })));
    body = gz;
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
  }
  res.end(req.method === 'HEAD' ? undefined : body);
}

/** Text, JS, wasm and glTF compress 2–10×; images are already compressed. */
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.wasm', '.glb', '.svg', '.md']);
const gzipCache = new Map<string, Buffer>();

await initPhysics();

const server = new Server({
  transport: new WebSocketTransport({ pingInterval: 3000, pingMaxRetries: 3, maxPayload: 8 * 1024 * 1024 }),
  greet: false,
  express: (app: ExpressLike) => {
    app.get('/health', (_req, res) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, game: 'turbo-tumble', protocol: PROTOCOL_VERSION, ...(LAN_MODE ? { lan: lanAddresses(), port } : {}) }));
    });
    // Blockhollow realms: list / create / delete.
    // Blockhollow /ai: build plans from Claude (needs ANTHROPIC_API_KEY). Before realms, which 404s other /bh/ paths.
    app.use(aiHttp);
    app.use(realmsHttp);
    if (existsSync(join(dist, 'index.html'))) app.use(serveClient);
  },
});
server.define(ROOM_NAME, RaceRoom);
server.define(CF_ROOM, CrownfallRoom);
server.define(KK_ROOM, KittensRoom);
server.define(RB_ROOM, RocketRoom);
server.define(LC_ROOM, LastCardRoom);
server.define(FH_ROOM, FourHundredRoom);
server.define(PL_ROOM, PoolRoom);
server.define(FP_ROOM, FpsRoom);
// Zombies lobbies: their own room name, so Quick Match only pairs zombies players together.
server.define(FP_ZM_ROOM, FpsRoom, { kind: 'zombies' });
server.define(JK_ROOM, JackarooRoom);
server.define(FB_ROOM, FootballRoom);
server.define(PD_ROOM, PadelRoom);
server.define(PR_ROOM, PadelRemoteRoom);
server.define(DT_ROOM, DartsRoom);
server.define(SJ_ROOM, StickyRoom);
server.define(SF_ROOM, StarfallRoom);
server.define(VL_ROOM, VeloraRoom);
server.define(PP_ROOM, PressRoom);
server.define(OC_ROOM, OocRoom);
server.define(ROUNDABOUT_ROOM, RoundaboutRoom);
server.define(RK_ROOM, RacketRoom);
server.define(DW_ROOM, DeadRoom);
server.define(TC_ROOM, CrowdRoom);
server.define(HB_ROOM, BakedRoom);
server.define(MS_ROOM, MotionRoom);
server.define(SP_ROOM, SpinRoom);
server.define(BF_ROOM, BarRoom);
server.define(LF_ROOM, LiveFireRoom);
server.define(SG_ROOM, SlingRoom);
server.define(CRUMPLE_ROOM, CrumpleRoom);
server.define(WF_ROOM, WindfallRoom).filterBy(['squads']);
// One room per live realm: everyone joining realm ABC123 lands in the same room.
server.define(BH_ROOM, BlockhollowRoom).filterBy(['realm']);

const latency = Number(process.env.LATENCY ?? 0);
if (latency > 0) {
  server.simulateLatency(latency);
  console.log(`Simulating ${latency} ms latency`);
}

await server.listen(port, '0.0.0.0');
console.log(`Turbo Tumble server listening on :${port}${existsSync(join(dist, 'index.html')) ? ' (also serving client/dist)' : ''}`);
if (LAN_MODE) {
  const ips = lanAddresses();
  console.log('\n  LAN mode — snapshots every tick.');
  console.log(`  This laptop:   http://localhost:${port}/`);
  for (const ip of ips) console.log(`  Other laptops: http://${ip}:${port}/   (e.g. /boostball/, /turbo-tumble/)`);
  if (!ips.length) console.log('  (No local network address found — is Wi-Fi connected?)');
  console.log('  Same Wi-Fi only. If macOS asks, allow "node" to accept incoming connections.\n');
}
