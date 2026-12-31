// Garage pictures, taken with the game's own renderer on a clear background:
//   node tools/crumple-thumbs.mjs [car…]      (needs the dev server; PORT=5199)
//   → client/public/assets/crumple/thumbs/<car>.webp, 480×270
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const out = 'client/public/assets/crumple/thumbs';
mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal'] });
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 170000);
const p = await b.newPage();
let failed = false;
p.on('pageerror', (e) => { failed = true; console.log('pageerror', e.message); });
await p.goto(`http://localhost:${process.env.PORT ?? 5199}/crumple-zone/`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__cz?.screens.open === 'menu', { timeout: 60000 });
const all = await p.evaluate(async () => {
  const g = window.__cz, [{ Showroom }, { CARS }] = await Promise.all(['ui/showroom', 'sim/specs'].map((q) => import(`/src/crumple/${q}.ts`)));
  // A second renderer, because the game's own has no transparent background.
  const r = new g.renderer.constructor({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  for (const k of ['toneMapping', 'toneMappingExposure', 'outputColorSpace']) r[k] = g.renderer[k];
  r.shadowMap.enabled = true;
  r.shadowMap.type = g.renderer.shadowMap.type;
  r.setSize(1440, 810, false);
  r.setClearColor(0, 0);
  const room = new Showroom(r), s = room.scene;
  s.background = s.fog = null;
  s.environmentIntensity = 1.15;
  const keep = new Set([room.turn]);
  for (const o of s.children) if (!o.isLight && !keep.has(o)) o.visible = false;
  window.__shoot = async (id) => {
    const spec = CARS.find((c) => c.id === id);
    await room.show(id, spec.paints[0]);
    if (room.error) throw new Error(room.error);
    room.yaw = 0.62;
    room.spin = 0;
    room.update(1e-4, 1440, 810);
    // Fit the picture to the outline of the car.
    const c = room.cam, w = 1440, h = 810;
    c.clearViewOffset();
    c.fov = 24;
    c.updateProjectionMatrix();
    r.render(s, c);
    const cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true });
    const box = () => {
      cv.width = w; cv.height = h;
      x.clearRect(0, 0, w, h);
      x.drawImage(r.domElement, 0, 0);
      const d = x.getImageData(0, 0, w, h).data;
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      for (let j = 0; j < h; j += 2) for (let i = 0; i < w; i += 2) if (d[(j * w + i) * 4 + 3] > 40) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
      return [x0, x1, y0, y1];
    };
    const [x0, x1, y0, y1] = box();
    const k = Math.max((x1 - x0) / (w * 0.95), (y1 - y0) / (h * 0.92)), W = w * k, H = h * k;
    c.setViewOffset(w, h, (x0 + x1) / 2 - W / 2, (y0 + y1) / 2 - H / 2, W, H);
    c.updateProjectionMatrix();
    r.render(s, c);
    const [a0, a1, b0, b1] = box();
    cv.width = 480; cv.height = 270;
    x.imageSmoothingQuality = 'high';
    x.drawImage(r.domElement, 0, 0, 480, 270);
    return { url: cv.toDataURL('image/webp', 0.86), fill: [a0 / w, a1 / w, b0 / h, b1 / h].map((q) => +q.toFixed(2)) };
  };
  return CARS.map((c) => c.id);
});
for (const id of process.argv.length > 2 ? process.argv.slice(2) : all) {
  try {
    const { url, fill } = await p.evaluate((q) => window.__shoot(q), id);
    const buf = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(`${out}/${id}.webp`, buf);
    if (fill[0] < 0.005 || fill[1] > 0.995 || fill[2] < 0.005 || fill[3] > 0.995) console.log(id, 'touches the edge', fill);
  } catch (e) {
    failed = true;
    console.log(id, e.message.split('\n')[0]);
  }
}
await b.close();
process.exit(failed ? 1 : 0);
