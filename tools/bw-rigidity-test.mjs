// Start the client, then: BW_URL=http://127.0.0.1:5200 node tools/bw-rigidity-test.mjs
import puppeteer from 'puppeteer-core';
import checkRigidity from './bw-rigidity-browser.mjs';

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1200, height: 800 },
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(120000);
  await page.goto(`${process.env.BW_URL ?? 'http://127.0.0.1:5199'}/bloodwork/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__bw && document.querySelector('.bw-loading')?.style.display === 'none');
  console.table(await page.evaluate(checkRigidity));
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Bloodwork rigidity E2E passed.');
} finally {
  await browser.close();
}
