/**
 * `npm run share`: put the dev servers on a public https address, so phones on mobile data or a
 * different Wi-Fi can scan the QR codes too (the home-network address only works on the same Wi-Fi).
 *
 * Needs `npm run dev` running. It opens a free Cloudflare quick tunnel (no account) to the dev
 * servers' tunnel door (localhost:5480: pages from Vite, game traffic to :2567) and writes the
 * address to client/.cert/public-url, which the party games' QR codes pick up — reload the big
 * screen after it prints. Ctrl+C closes the tunnel and the QR codes go back to the Wi-Fi address.
 *
 * Uses `cloudflared` if it's installed (brew install cloudflared), else fetches it through npx.
 * The address is random and changes each run; anyone who has it can open your dev site while it runs.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOOR = 'http://127.0.0.1:5480';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, 'client', '.cert', 'public-url');

async function doorUp() {
  try {
    const r = await fetch(`${DOOR}/__lan`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

for (let i = 0; !(await doorUp()); i++) {
  if (i === 0) console.log('Waiting for the dev servers (npm run dev)…');
  if (i > 60) {
    console.log('The dev servers aren\'t running: start `npm run dev` first (or use `npm run dev:share`).');
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 1000));
}

const local = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' }).status === 0;
const [cmd, args] = local
  ? ['cloudflared', ['tunnel', '--no-autoupdate', '--url', DOOR]]
  : [process.platform === 'win32' ? 'npx.cmd' : 'npx', ['-y', 'cloudflared', 'tunnel', '--no-autoupdate', '--url', DOOR]];
if (!local) console.log('Fetching cloudflared through npx (installing it with `brew install cloudflared` makes this faster)…');

const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
let url = '';
const scan = (chunk) => {
  const m = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (!m || url) return;
  url = m[0];
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, url + '\n');
  console.log(`\n  Public address: ${url}/`);
  console.log('  Reload the big screen: its QR code now works from any network (mobile data too).');
  console.log('  Anyone with this address can open your dev site while this runs. Ctrl+C to close it.\n');
};
child.stdout.on('data', scan);
child.stderr.on('data', (d) => {
  scan(d);
  if (/ERR|error/i.test(String(d)) && !url) process.stderr.write(d);
});

const cleanup = () => rmSync(file, { force: true });
const stop = () => {
  cleanup();
  child.kill('SIGINT');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => {
  cleanup();
  if (!url) console.log('The tunnel didn\'t start. Check your internet connection, or install cloudflared (brew install cloudflared).');
  process.exit(code ?? 0);
});
