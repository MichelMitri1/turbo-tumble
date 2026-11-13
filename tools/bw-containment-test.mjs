// BW_URL=http://127.0.0.1:5200 node tools/bw-containment-test.mjs
import puppeteer from 'puppeteer-core';
import checkContainment from './bw-containment-browser.mjs';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'],
});
try {
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(120000);
  await page.goto(`${process.env.BW_URL ?? 'http://127.0.0.1:5199'}/bloodwork/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__bw && document.querySelector('.bw-loading')?.style.display === 'none');
  console.log(JSON.stringify(await page.evaluate(checkContainment), null, 2));
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Bloodwork interior containment E2E passed.');
} finally {
  await browser.close();
}
