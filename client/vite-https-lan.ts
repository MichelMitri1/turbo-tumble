import type { Plugin } from 'vite';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

/**
 * Dev only: an https door to the dev servers on the home network (https://<LAN IP>:5443), because
 * phones only give web pages their motion sensors over https — Padel's phone-as-racket controller.
 *
 * Plain http and WebSockets are passed through: the game server's routes (/matchmake, /health and
 * its room sockets) to :2567, everything else (pages, modules, Vite's hot-reload socket) to Vite.
 * The certificate is self-signed (made once with openssl, kept in client/.cert/): the phone warns
 * once — "Show Details → visit this website" — and then it's a secure page.
 */
export const LAN_HTTPS_PORT = 5443;
/** Plain-http door on this computer only, for `npm run share`'s public tunnel to point at. */
export const TUNNEL_PORT = 5480;
const GAME_PORT = 2567;

/** The public tunnel address `npm run share` writes while it runs (client/.cert/public-url). */
function publicUrl(certDir: string): string | null {
  try {
    const u = readFileSync(join(certDir, 'public-url'), 'utf8').trim();
    return /^https:\/\//.test(u) ? u : null;
  } catch {
    return null;
  }
}

export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (/^(utun|vboxnet|vmnet|docker|br-|veth)/.test(name)) continue;
      out.push(a.address);
    }
  }
  const rank = (ip: string) => (/^(192\.168|10\.)/.test(ip) ? 0 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

function certificate(dir: string): { key: Buffer; cert: Buffer } | null {
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  if (!existsSync(key) || !existsSync(cert)) {
    try {
      mkdirSync(dir, { recursive: true });
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '825', '-subj', '/CN=Arcade LAN'], { stdio: 'ignore' });
    } catch {
      return null;
    }
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

export function httpsLan(certDir: string): Plugin {
  let started = false;
  return {
    name: 'https-lan',
    apply: 'serve',
    configureServer(server) {
      // Where the phone should go (for the QR code on the game page).
      server.middlewares.use('/__lan', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ips: lanAddresses(), httpsPort: started ? LAN_HTTPS_PORT : 0, public: publicUrl(certDir) }));
      });
      // Padel's phone racket: a phone's raw sensor capture, kept for looking at (client/.cert/padel-diag.json).
      server.middlewares.use('/__padel-diag', (req, res) => {
        const parts: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => (size += c.length) < 8e6 && parts.push(c));
        req.on('end', () => {
          try {
            mkdirSync(certDir, { recursive: true });
            writeFileSync(join(certDir, 'padel-diag.json'), Buffer.concat(parts));
            res.end('ok');
          } catch {
            res.statusCode = 500;
            res.end('failed');
          }
        });
      });
      const vitePort = () => server.config.server.port ?? 5173;
      const portFor = (url: string, hmr: boolean) => (hmr ? vitePort() : /^\/(matchmake|health|bh)\b/.test(url) ? GAME_PORT : vitePort());
      const onRequest = (req: http.IncomingMessage, res: http.ServerResponse) => {
        const url = req.url ?? '/';
        const up = http.request({ host: '127.0.0.1', port: portFor(url, false), path: url, method: req.method, headers: req.headers }, (r) => {
          res.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(res);
        });
        up.on('error', () => {
          res.statusCode = 502;
          res.end('dev server not reachable');
        });
        req.pipe(up);
      };
      const onUpgrade = (req: http.IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => {
        const hmr = String(req.headers['sec-websocket-protocol'] ?? '').includes('vite');
        // Room sockets are /<processId>/<roomId>: anything that isn't Vite's goes to the game server.
        const up = net.connect(hmr ? vitePort() : GAME_PORT, '127.0.0.1', () => {
          const lines = [`${req.method} ${req.url} HTTP/1.1`];
          for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
          up.write(lines.join('\r\n') + '\r\n\r\n');
          if (head.length) up.write(head);
          socket.pipe(up).pipe(socket);
        });
        const close = () => {
          socket.destroy();
          up.destroy();
        };
        up.on('error', close);
        socket.on('error', close);
      };
      // The tunnel door: the same split as below, plain http, reachable from this computer only.
      const door = http.createServer(onRequest);
      door.on('upgrade', onUpgrade);
      door.on('error', (e) => server.config.logger.warn(`[tunnel-door] ${(e as Error).message}`));
      door.listen(TUNNEL_PORT, '127.0.0.1');
      server.httpServer?.on('close', () => door.close());

      const tls = certificate(certDir);
      if (!tls) {
        server.config.logger.warn('[https-lan] no openssl: phone controllers need the https site (Render).');
        return;
      }
      const proxy = https.createServer(tls, onRequest);
      proxy.on('upgrade', onUpgrade);
      proxy.on('error', (e) => server.config.logger.warn(`[https-lan] ${(e as Error).message}`));
      proxy.listen(LAN_HTTPS_PORT, '0.0.0.0', () => {
        started = true;
        const ip = lanAddresses()[0];
        if (ip) server.config.logger.info(`  ➜  Phones (https): https://${ip}:${LAN_HTTPS_PORT}/`);
      });
      server.httpServer?.on('close', () => proxy.close());
    },
  };
}
