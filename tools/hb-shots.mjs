// Browser check for Bloodwork: node tools/fz-shots.mjs <query> <script.mjs?>
import puppeteer from 'puppeteer-core';
const OUT = process.env.OUT ?? `${(await import('node:os')).tmpdir()}/hb-shots/`;
(await import('node:fs')).mkdirSync(OUT.replace(/[^/]*$/, ''), { recursive: true });
const q = process.argv[2] ?? 'autostart=1';
const W = Number(process.env.W ?? 1280), H = Number(process.env.H ?? 720);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, Number(process.env.TIMEOUT ?? 180000));
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: W, height: H },
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`); if (process.env.LOG) console.log('  [page]', m.text()); });
const shot = async (name) => { await page.screenshot({ path: `${OUT}${name}.png` }); console.log('shot', name); };
const ev = (fn, ...a) => page.evaluate(fn, ...a);
const waitFor = async (fn, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.evaluate(fn)) return true; await sleep(200); } return false; };
try {
  await page.goto(`http://localhost:5199/hillbreaker/?${q}`, { waitUntil: 'domcontentloaded' }); await sleep(2500);
  if (process.argv[3]) {
    const mod = await import(`./${process.argv[3]}?${Date.now()}`);
    await mod.default({ page, shot, ev, waitFor, sleep, errors });
  } else {
    await waitFor(() => window.__hb, 30000);
    await sleep(3000);
    await shot('start');
  }
} catch (e) { errors.push(`script: ${e.stack}`); }
console.log(errors.length ? `ERRORS (${errors.length}):\n${[...new Set(errors)].slice(0, 25).join('\n')}` : 'no page errors');
await Promise.race([browser.close(), sleep(3000)]);
process.exit(0);
