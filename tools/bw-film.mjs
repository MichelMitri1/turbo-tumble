/**
 * The same event filmed in the old game and the new one: normal speed, then again at a fifth.
 *   node tools/bw-film.mjs <old|new> <push|leg|chest|crowd> <out dir> [base url]
 * Writes <case>.webm (recorded from the game's own canvas in real time) and stills <case>-<n>.jpg at fixed moments.
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const [ver, kind, out, base = ver === 'old' ? 'http://127.0.0.1:5299' : 'http://localhost:5199'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
setTimeout(() => (console.log('TIMEOUT'), process.exit(2)), 80000);
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 960, height: 600 } });
const page = await browser.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await page.goto(`${base}/bloodwork/?place=hall&seed=5&people=1&quality=high`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(ver === 'old' ? () => window.__bw?.DEBUG && document.querySelector('.bw-loading')?.style.display === 'none' : () => window.__bw?.phase === 'menu', { timeout: 15000 });
/** One small set of verbs for both games. */
await page.evaluate(async (ver) => {
  const B = window.__bw, F = (window.film = {});
  if (ver === 'old') {
    const T = B.THREE; let k = 1;
    F.canvas = B.renderer.domElement;
    F.begin = async () => { document.querySelector('.bw-menu').classList.add('hidden'); B.settings.crowd = 1; await B.startGame(); B.setPaused(false); B.selectTool(0); B.G.player.noclip = true; if (k !== 1) k = 1; };
    F.who = () => B.G.subjects[0]; F.at = (i) => F.who().rag.pos(i); F.yaw = () => F.who().yaw; F.v = (x, y, z) => new T.Vector3(x, y, z);
    F.cam = (p, q) => { const pl = B.G.player; pl.teleport(new T.Vector3(p.x, p.y - 1.62, p.z)); const e = pl.eye, d = q.clone().sub(e).normalize(); pl.yaw = Math.atan2(-d.x, -d.z); pl.pitch = Math.asin(d.y); };
    F.push = (d, j) => { for (const [i, w] of [[2, 0.65], [0, 0.35]]) F.who().rag.bodies[i].applyImpulse({ x: d.x * j * w, y: 0, z: d.z * j * w }, true); };
    F.shoot = (from, dir) => B.fire(B.shotCtx(), from, dir, Object.values(B.AMMO)[0]);
    F.part = (n) => B.PARTS.findIndex((p) => p.id === n); F.legs = 'thighL'; F.torso = 'chest';
  } else {
    F.canvas = B.gfx.renderer.domElement;
    F.begin = async () => { await B.start(); B.ui.hidden = true; B.ui.playing(true); B.select(0); B.time = 1; };
    F.who = () => B.session.sim.people[0]; F.at = (i) => F.who().rag.p[i]; F.yaw = () => { const f = F.v(0, 0, 1).applyQuaternion(F.who().rag.q[0]); return Math.atan2(f.x, f.z); }; F.v = (x, y, z) => new B.Vector3(x, y, z);
    F.cam = (p, q) => { B.view = (c) => { c.position.copy(p); c.lookAt(q); c.fov = 60; c.updateProjectionMatrix(); c.updateMatrixWorld(); }; };
    F.push = (d, j) => F.who().rag.kick ? F.who().rag.kick(2, d, j) : B.session.sim.shove(F.at(2).clone().addScaledVector(d, -0.8), d, j, 1.7);
    F.shoot = (from, dir) => B.session.sim.fire(from, dir, { ...window.film.round }, 0);
    F.part = (n) => ({ thighL: 10, chest: 2 })[n]; F.legs = 'thighL'; F.torso = 'chest';
  }
}, ver);
if (ver === 'new') await page.evaluate(async () => { const m = await import('/src/bloodwork/sim/ballistics.ts'); window.film.round = m.ROUNDS.pistol; });
const run = (slow) => page.evaluate(async (kind, slow, ver) => {
  const F = window.film, B = window.__bw; await F.begin(); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); await wait(900);
  const g = F.yaw(), c = F.at(0).clone(); let on = true, y0 = c.y;
  const follow = () => { if (!on) return; const p = F.at(1); c.lerp(p, 0.12); const q = F.v(c.x, y0 * 0.88, c.z); F.cam(F.v(c.x + Math.sin(g - 0.8) * 2.9, y0 + 0.45, c.z + Math.cos(g - 0.8) * 2.9), q); requestAnimationFrame(follow); }; follow(); await wait(500);
  const st = F.canvas.captureStream(60), rec = new MediaRecorder(st, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 2.2e6 }), parts = []; rec.ondataavailable = (e) => parts.push(e.data); rec.start(); await wait(600);
  if (slow && ver === 'new') B.time = 0.2; else if (slow) dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't', bubbles: true }));
  const f = F.v(Math.sin(g), 0, Math.cos(g));
  if (kind === 'push') F.push(f.clone().negate(), 90);
  else { const at = F.at(F.part(kind === 'leg' ? F.legs : F.torso)).clone(); if (kind === 'leg') at.y -= 0.18; else at.y += 0.06; const from = at.clone().addScaledVector(f, 3).add(F.v(0, 0.25, 0)); F.shoot(from, at.clone().sub(from).normalize()); }
  const cap = new ImageCapture(st.getVideoTracks()[0]), stills = [], T = slow ? [] : [0.1, 0.35, 0.8, 1.6, 3, 6]; let at = 0;
  for (const t of T) { await wait((t - at) * 1000); at = t; const b = await cap.grabFrame(), k = new OffscreenCanvas(b.width, b.height); k.getContext('2d').drawImage(b, 0, 0); stills.push(await k.convertToBlob({ type: 'image/jpeg', quality: 0.85 })); }
  if (slow) await wait(8000); rec.stop(); await new Promise((r) => (rec.onstop = r)); on = false;
  const b64 = async (b) => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
  return { film: await b64(new Blob(parts)), stills: await Promise.all(stills.map(b64)) };
}, kind, slow, ver);
for (const slow of [false, true]) { const r = await run(slow); writeFileSync(`${out}/${kind}${slow ? '-slow' : ''}.webm`, Buffer.from(r.film, 'base64')); r.stills.forEach((s, i) => writeFileSync(`${out}/${kind}-${i}.jpg`, Buffer.from(s, 'base64'))); }
console.log(ver, kind, errors.length ? 'ERRORS ' + errors.join(' | ') : 'no page errors'); await Promise.race([browser.close(), sleep(2000)]); process.exit(0);
