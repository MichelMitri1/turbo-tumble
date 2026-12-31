/**
 * Fit the first-person hands to every Zero Hour weapon (client/src/fps/render/graspfit.ts) → client/src/fps/render/grips.json.
 *   node tools/zh-grips.mjs [id,id…]     Run it again after changing a weapon model, a socket or the arms. Needs the Vite dev server (ZH_URL).
 */
import puppeteer from 'puppeteer-core';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const OUT = new URL('../client/src/fps/render/grips.json', import.meta.url).pathname;
if (!existsSync(OUT)) writeFileSync(OUT, '{}\n');
const only = process.argv[2]?.split(',') ?? null;
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal'] });
const page = await browser.newPage();
page.on('console', (m) => !/debug/.test(m.type()) && console.log('[page]', m.text().slice(0, 300)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${process.env.ZH_URL ?? 'http://localhost:5199'}/assets/fps/manifest.json`);
const res = await page.evaluate(async (only) => {
  const { THREE, assets: A, WEAPONS, WEAPON, assembleGun, fitGun } = await import('/src/fps/render/bench.ts');
  const list = Object.values(WEAPON).filter((w) => !only || only.includes(w.id) || only.includes(w.model));
  await Promise.all(A.KIT.map((n) => A.load(n)));
  // Some entries (heavy perks and the like) have no model of their own.
  const has = new Set();
  await Promise.all([...new Set(list.map((w) => w.model))].map((n) => A.load(n).then(() => has.add(n), () => console.log('no model:', n))));
  const out = {};
  for (const w of list.filter((x, i) => has.has(x.model) && list.findIndex((y) => y.model === x.model) === i))
    for (const under of ['none', 'grip']) {
      const b = assembleGun(w, { optic: 'iron', muzzle: 'none', under, ammo: 'standard' }, 'none');
      if (under === 'grip' && b.sock.hold !== 'vgrip') continue;
      const g = new THREE.Group(); g.add(b.gun);
      const t = performance.now();
      const key = w.model + (under === 'grip' ? '+grip' : '');
      out[key] = fitGun({ gun: b.gun, space: g, hold: b.sock.hold, fore: b.sock.fore });
      console.log(key, b.sock.hold, 'lean', out[key].lean, 'R', out[key].R.w.join(' '), '|', out[key].R.p.join(' '), '| L', out[key].L.w.join(' '), '|', out[key].L.p.join(' '), `${Math.round(performance.now() - t)} ms`);
    }
  return out;
}, only).catch((e) => (console.log('FAILED', e.stack?.slice(0, 600)), null));
if (res) {
  const all = { ...(only ? JSON.parse(readFileSync(OUT, 'utf8')) : {}), ...res };
  for (const k in all) delete all[k].lean;
  writeFileSync(OUT, '{\n' + Object.keys(all).sort().map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(all[k])}`).join(',\n') + '\n}\n');
}
await browser.close();
process.exit(res ? 0 : 1);
