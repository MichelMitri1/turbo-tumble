/**
 * Windfall's movement as strips of poses, to judge by eye. Needs the dev page running.
 *   node tools/wf-motion.mjs out.jpg walk,jog,sprint [skin,skin…]      WF_URL (default http://localhost:5198)
 */
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import { resolve } from 'node:path';
const [out, names, skins = '3'] = process.argv.slice(2), url = process.env.WF_URL ?? 'http://localhost:5198';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'], defaultViewport: { width: 900, height: 600 } });
const p = await b.newPage(); p.on('pageerror', (e) => console.log('page error', e.message)); p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 600)));
await p.goto(`${url}/windfall/`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.wf-menu', { timeout: 40000 });
const list = names.split(','), rows = await p.evaluate(async (path, n, s) => (await import(/* @vite-ignore */ path)).sheet(n, s), `/@fs${resolve('tools/wf-motion-page.ts')}`, list, skins.split(',').map(Number));
const H = 330;
await sharp({ create: { width: 1900, height: H * rows.length, channels: 3, background: '#333' } }).composite([...rows.map((u, i) => ({ input: Buffer.from(u.split(',')[1], 'base64'), top: i * H, left: 0 })), { input: Buffer.from(`<svg width="1900" height="${H * rows.length}">${list.map((n, i) => `<text x="8" y="${i * H + 22}" font-family="Helvetica" font-size="18" fill="#fff">${n}</text>`).join('')}</svg>`), top: 0, left: 0 }]).jpeg({ quality: 88 }).toFile(out);
await b.close();
