/** Frame times of the previous version (served separately): node tools/bw-perf-old.mjs [url] */
import puppeteer from 'puppeteer-core';
setTimeout(() => (console.log('TIMEOUT'), process.exit(2)), 75000);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1920, height: 1080 } });
const p = await b.newPage(); await p.goto(`${process.argv[2] ?? 'http://127.0.0.1:5299'}/bloodwork/`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => window.__bw?.DEBUG && document.querySelector('.bw-loading')?.style.display === 'none', { timeout: 20000 });
const rows = [];
for (const n of [1, 4, 8, 12]) rows.push(await p.evaluate(async (n) => { const B = window.__bw; document.querySelector('.bw-menu').classList.add('hidden'); B.settings.crowd = n; await B.startGame(); B.setPaused(false); while (B.G.subjects.length < n) await B.spawnSubject(B.G.subjects[0].outfit ?? 'casual', new B.THREE.Vector3((B.G.subjects.length % 4) * 1.4 - 2, 0, -2 - Math.floor(B.G.subjects.length / 4) * 1.4), 0); await new Promise((r) => setTimeout(r, 1500));
  // The same thing asked of the new version: a rifle firing at people for a little over two seconds.
  const fire = setInterval(() => { const s = B.G.subjects[Math.floor(Math.random() * n)], t = s.rag.pos(2).clone(), e = t.clone().add(new B.THREE.Vector3(Math.sin(s.yaw) * 3, 0.3, Math.cos(s.yaw) * 3)); B.fire(B.shotCtx(), e, t.sub(e).normalize(), Object.values(B.AMMO)[3]); }, 110);
  const dt = await new Promise((done) => { const l = []; let last = 0, t0 = 0; const f = (now) => { if (last) l.push(now - last); else t0 = now; last = now; now - t0 < 2200 ? requestAnimationFrame(f) : done(l); }; requestAnimationFrame(f); }); clearInterval(fire); const q = (x) => +[...dt].sort((a, b) => a - b)[Math.min(dt.length - 1, Math.floor(dt.length * x))].toFixed(1);
  return { people: B.G.subjects.length, frames: dt.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), worst: q(1), over20: dt.filter((x) => x > 20).length, calls: B.renderer.info.render.calls, tris: B.renderer.info.render.triangles }; }, n));
console.table(rows); process.exit(0);
