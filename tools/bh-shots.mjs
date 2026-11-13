// Browser check for Blockhollow: node tools/bh-shots.mjs <query> <name> [waitMs] | or a script module as argv[4]
import puppeteer from 'puppeteer-core';
const OUT = process.env.OUT ?? `${(await import('node:os')).tmpdir()}/bh-shots/`;
(await import('node:fs')).mkdirSync(OUT, { recursive: true });
const q = process.argv[2] ?? '', name = process.argv[3] ?? 'shot', wait = Number(process.argv[4] ?? 6000);
const W = Number(process.env.W ?? 1280), H = Number(process.env.H ?? 720);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, Number(process.env.TIMEOUT ?? 120000));
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: W, height: H },
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`); if (process.env.LOG) console.log('  [page]', m.text()); });
const shot = async (n) => { await page.screenshot({ path: `${OUT}${n}.png` }); console.log('shot', `${OUT}${n}.png`); };
try {
  await page.goto(`http://localhost:${process.env.PORT ?? 5199}/blockhollow/?${q}`, { waitUntil: 'domcontentloaded' });
  if (process.env.SCRIPT) { const mod = await import(`./${process.env.SCRIPT}?${Date.now()}`); await mod.default({ page, shot, sleep, errors }); }
  else { await sleep(wait); await shot(name); console.log(JSON.stringify(await page.evaluate(() => window.__bh ?? null))); }
} catch (e) { errors.push(`script: ${e.stack}`); }
console.log(errors.length ? `ERRORS (${errors.length}):\n${[...new Set(errors)].slice(0, 20).join('\n')}` : 'no page errors');
await Promise.race([browser.close(), sleep(3000)]);
process.exit(0);
