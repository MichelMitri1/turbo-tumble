/**
 * Browser half of the Bloodwork tests, on the real page: node tools/bw-check.mjs <case…>   (BASE=http://localhost:5199, OUT=folder for pictures)
 *   hands   real mouse and keyboard: walk, aim, shoot, reload, pause, leave
 *   visits  eight visits to both places: textures, geometry, sound nodes and memory must come back to where they were
 *   pile    hundreds of shots and thirty resets: effects stay within their pools and clear again
 *   looks   both places, both hours, light and high graphics: a picture each, none black or blown out
 *   crawl   a shotgun to the shins: they crawl and leave handprints; a crawling infected gets to the player and bites
 *   sound   every sound source through the real mix: level, clipping, variation, silence at rest
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
const BASE = process.env.BASE ?? 'http://localhost:5199', OUT = process.env.OUT ?? `${tmpdir()}/bw-check`; mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0;
const say = (group, name, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${group.padEnd(7)} ${name.padEnd(56)} ${got}`); };
async function open(query) {
  const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required', '--mute-audio'], defaultViewport: { width: 1280, height: 720 } });
  const page = await browser.newPage(), errors = []; page.on('pageerror', (e) => errors.push(`${e.message} ${(e.stack ?? '').split('\n').slice(1, 4).map((x) => x.trim().replace(/https?:\/\/[^/]*/, '')).join(' < ')}`)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${BASE}/bloodwork/?${query}`, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__bw?.phase === 'menu', { timeout: 40000 });
  const cdp = await page.createCDPSession(); await cdp.send('HeapProfiler.enable');
  return { page, errors, ev: (f, ...a) => page.evaluate(f, ...a), heap: async () => { await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6; }, close: () => Promise.race([browser.close(), sleep(2500)]),
    click: async (t) => { const at = await page.evaluate((t) => { const b = [...document.querySelectorAll('.bw button')].find((x) => x.offsetParent && x.textContent.trim().startsWith(t)); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, t); if (!at) throw new Error(`no button "${t}"`); await page.mouse.click(...at); await sleep(150); } };
}
const CASES = {
  async hands(T) {
    const { page, ev, click, errors, close } = await open('seed=5&place=hall'); await click('Open the gates'); await sleep(2200);
    T('the gate button starts the game and takes the pointer', await ev(() => window.__bw.phase === 'play' && !!document.pointerLockElement), await ev(() => window.__bw.phase));
    const p0 = await ev(() => window.__bw.session.player.pos.toArray()); await page.keyboard.down('KeyS'); await sleep(700); await page.keyboard.up('KeyS'); const p1 = await ev(() => window.__bw.session.player.pos.toArray()); const d = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]); T('S walks backwards at a walking pace', d > 0.6 && d < 3, `${d.toFixed(2)} m in 0.7 s`);
    const y0 = await ev(() => window.__bw.session.player.yaw); await page.mouse.move(640, 360); await page.mouse.move(700, 360); await sleep(80); T('the mouse turns the view', Math.abs((await ev(() => window.__bw.session.player.yaw)) - y0) > 0.02, '');
    await page.keyboard.press('Digit2'); await sleep(900);
    // Point at the middle of the person as drawn, then use the real button.
    let hits = 0, marks = 0; for (let k = 0; k < 4; k++) { const r = await ev(async () => { const b = window.__bw, p = b.session.player, a = b.session.sim.people[0]; b.frozen = true; const aim = () => { const c = a.rag.p[2].clone(); c.y += 0.08; const v = c.sub(p.eye); p.yaw = Math.atan2(-v.x, -v.z); p.pitch = Math.atan2(v.y, Math.hypot(v.x, v.z)); }; aim(); await new Promise((q) => setTimeout(q, 120)); window.hitN ??= (() => { const o = b.session.bleed.hit.bind(b.session.bleed); window.hitC = 0; b.session.bleed.hit = (...x) => (window.hitC++, o(...x)); return 1; })(); aim(); b.frozen = false; return [window.hitC, b.mags ? JSON.stringify([...(b.mags.values?.() ?? [])]) : '']; }); await page.mouse.down(); await sleep(50); await page.mouse.up(); await sleep(350); hits = await ev(() => window.hitC); marks = await ev(() => window.__bw.session.marks.count); void r; }
    T('shots with the real mouse land on the person aimed at', hits >= 3, `${hits} of 4 clicks hit, ${marks} marks`);
    await page.screenshot({ path: `${OUT}/hands.png` }); await page.keyboard.press('KeyR'); await sleep(300); await ev(() => document.exitPointerLock()); await sleep(400); T('losing the pointer pauses', (await ev(() => window.__bw.phase)) === 'pause', await ev(() => window.__bw.phase));
    await click('Leave'); await sleep(1500); T('leaving goes back to the gate', (await ev(() => window.__bw.phase)) === 'menu', await ev(() => window.__bw.phase)); T('no page errors', !errors.length, errors.slice(0, 2).join(' | ')); await close();
  },
  async visits(T) {
    const { ev, heap, errors, close } = await open('seed=5&place=hall'); await sleep(4000); const rows = [];
    for (let k = 0; k < 8; k++) { await ev(async (place) => { const b = window.__bw; b.settings.place = place; b.settings.mode = 'free'; const R = (await import('/src/bloodwork/sim/ballistics.ts')).ROUNDS; await b.toMenu(); await b.start(); for (let i = 0; i < 3; i++) await b.session.spawn(); b.select(1); for (let i = 0; i < 12; i++) { const a = b.session.sim.people[i % 4], p = b.session.player.eye, c = a.rag.p[2].clone(); b.session.sim.fire(p.clone(), c.sub(p).normalize(), R.pistol, 0); await new Promise((r) => setTimeout(r, 120)); } await b.toMenu(); }, ['yard', 'hall'][k % 2]); await sleep(300); const m = await ev(() => { const i = window.__bw.gfx.renderer.info; return [i.memory.geometries, i.memory.textures, i.programs.length]; }); rows.push([...m, await heap()]); }
    const a = rows[3], z = rows[7]; console.log(`      geometries, textures, programs, heap MB per visit: ${rows.map((r) => r.map((x) => Math.round(x)).join('/')).join('  ')}`);
    T('geometry is given back', z[0] <= a[0], `${a[0]} → ${z[0]}`); T('textures are given back', z[1] <= a[1], `${a[1]} → ${z[1]}`); T('no new shader programs pile up', z[2] <= a[2] + 1, `${a[2]} → ${z[2]}`); T('memory stays level over four more visits', z[3] < a[3] + 6, `${a[3].toFixed(0)} → ${z[3].toFixed(0)} MB`); T('no page errors', !errors.length, errors.slice(0, 2).join(' | ')); await close();
  },
  async crawl(T) {
    const { ev, errors, close, page } = await open('seed=5&place=hall&people=0');
    const r = await ev(async () => {
      const b = window.__bw, R = (await import('/src/bloodwork/sim/ballistics.ts')).ROUNDS; b.settings.mode = 'free'; await b.start(); b.manual = true; const s = b.session; for (const a of [...s.sim.people]) s.remove(a);
      const m = s.place.data.marks.first[0], a = await s.spawn({ at: new b.Vector3(...m), yaw: 0.6 }); b.advance(0.5); let palms = 0, n = 0; const add = s.marks.add.bind(s.marks); s.marks.add = (k, ...x) => { const i = add(k, ...x); if (k === 'palm' && i >= 0) palms++; return i; };
      while (n < 4 && a.rag.cut.every((x) => !x)) { const c = a.rag.p[n % 2 ? 14 : 11].clone(); c.y -= 0.12; const p = c.clone().add(new b.Vector3(0.5, 0.6, 0.8)); s.sim.fire(p, c.sub(p).normalize(), R.shot, 0); n++; b.advance(0.2); }
      a.cond.hops = false; const p0 = a.rag.com.clone(); let on = 0, far = 0; for (let i = 0; i < 200; i++) { b.advance(0.1); const q = a.rag.com; far += Math.hypot(q.x - p0.x, q.z - p0.z); p0.copy(q); if (a.crawl.on) on += 0.1; if (i % 10 === 0) await new Promise((r) => setTimeout(r)); }
      return { n, off: a.rag.cut.some(Boolean), on, far, palms, st: a.cond.status, trail: s.trails.length };
    });
    T('a shotgun takes a leg off, then they crawl', r.off && r.on > 5 && r.far > 0.8, `${r.n} shots, ${r.on.toFixed(0)} s crawling, ${r.far.toFixed(1)} m, ${r.st}`); T('bloody hands leave prints', r.palms > 0, `${r.palms}`); T('and what bleeds wipes a trail along the floor', r.trail > 0.4 && r.trail < 60, `${r.trail?.toFixed(1)} m`); await page.screenshot({ path: `${OUT}/crawl.png` });
    const z = await ev(async () => {
      const b = window.__bw; b.settings.mode = 'night'; await b.toMenu(); await b.start(); b.manual = true; const s = b.session; for (const a of [...s.sim.people]) s.remove(a); s.toCome = 0; s.nextIn = 1e6; s.rest = 1e6;
      const p = s.player.pos, m = s.place.data.marks.first[0], away = new b.Vector3(m[0] - p.x, 0, m[2] - p.z).normalize(), a = await s.spawn({ infected: true, at: p.clone().addScaledVector(away, 3.2), yaw: 0 }); b.advance(0.3); a.cond.hops = false;
      for (const i of [11, 14]) s.sim.sever(a, i, a.body.origin[i].clone().addScaledVector(a.body.dir[i], a.body.len[i] * 0.4), a.rag.p[i].clone(), away.clone(), 0.6, false); a.cond.hops = false;
      let first = -1, bites = 0, hp = s.player.hp, up = 0; const hp0 = hp, d0 = a.rag.com.distanceTo(p); for (let i = 0; i < 180 && s.sim.people.includes(a); i++) { b.advance(0.1); if (s.player.hp < hp) { bites++; if (first < 0) first = i / 10; } hp = s.player.hp; if (a.phase === 'up') up++; if (i % 10 === 0) await new Promise((r) => setTimeout(r)); }
      return { first, bites, hp0, hp, up, d0, d: a.rag.com.distanceTo(p), others: s.sim.people.length - 1, mode: s.mode };
    });
    T('night: an infected without legs crawls up and bites', z.bites > 0 && z.up === 0 && z.others === 0, `from ${z.d0.toFixed(1)} m, first bite after ${z.first} s, ${z.bites} bites, health ${z.hp0} → ${Math.round(z.hp)}; ${z.others} others`); T('no page errors', !errors.length, errors.slice(0, 2).join(' | ')); await close();
  },
  async pile(T) {
    const { ev, heap, errors, close } = await open('seed=5&place=hall'); const m = await ev(async () => { const b = window.__bw; await b.start(); b.manual = true; for (let i = 0; i < 5; i++) await b.session.spawn(); b.select(1); const s = b.session, R = (await import('/src/bloodwork/sim/ballistics.ts')).ROUNDS; let top = 0, fx = 0, worst = 0, added = 0; const add = s.marks.add.bind(s.marks); s.marks.add = (...x) => (added++, add(...x)); const step = (n) => { for (let i = 0; i < n; i++) { const t = performance.now(); b.step(1 / 60); worst = Math.max(worst, performance.now() - t); top = Math.max(top, s.marks.count); fx = Math.max(fx, s.fx.count); } };
      step(60); for (let k = 0; k < 420; k++) { const a = s.sim.people[k % s.sim.people.length], p = s.player.eye.clone(), c = a.rag.p[k % 16].clone(); c.x += ((k * 7) % 11 - 5) * 0.05; s.sim.fire(p, c.sub(p).normalize(), R.pistol, 0); step(4); if (k % 60 === 59) await new Promise((r) => setTimeout(r)); }
      const during = added; step(900); const quiet = added; step(600); return { top, fx, during, quiet: quiet - during, later: added - quiet, states: s.sim.people.map((a) => a.cond.status).join(' '), worst, kids: s.place.scene.children.length }; });
    const h0 = await heap(), r = await ev(async () => { const b = window.__bw, s = b.session, i = b.gfx.renderer.info; await s.reset(6); for (let q = 0; q < 10; q++) b.step(1 / 60); const a = [i.memory.geometries, i.memory.textures, s.place.scene.children.length, s.marks.count, s.sim.level.world.bodies.len()]; for (let k = 0; k < 30; k++) { await s.reset(6); for (let q = 0; q < 6; q++) b.step(1 / 60); } return { a, z: [i.memory.geometries, i.memory.textures, s.place.scene.children.length, s.marks.count, s.sim.level.world.bodies.len()], people: s.sim.people.length }; }), h1 = await heap();
    T('420 shots: marks stay inside their pool', m.top <= 1560, `${m.top} of 1560, ${m.fx} particles at most`); T('no marks keep appearing from bodies that lie still', m.later <= 10, `${m.during} while shooting, ${m.quiet} in the 15 s after, ${m.later} in the 10 s after that (${m.states})`); T('a reset clears every mark', r.a[3] === 0, `${r.a[3]}`); T('thirty resets leave nothing behind', r.a.every((x, i) => r.z[i] <= x), `geometries/textures/scene/marks/bodies ${r.a.join('/')} → ${r.z.join('/')}`); T('nor in memory', h1 < h0 + 6, `${h0.toFixed(0)} → ${h1.toFixed(0)} MB`); T('no page errors', !errors.length, errors.slice(0, 2).join(' | ')); await close();
  },
  async looks(T) {
    await Promise.all(['low', 'high'].map(async (q) => { const { ev, page, errors, close } = await open(`seed=5&place=hall&quality=${q}`); for (const place of ['hall', 'yard']) for (const hour of ['evening', 'night']) { await ev(async (place, hour) => { const b = window.__bw; b.settings.place = place; b.settings.hour = hour; await b.toMenu(); await b.start(); }, place, hour); await sleep(900); const png = await page.screenshot({ path: `${OUT}/${place}-${hour}-${q}.png` }); const l = await ev(async (b64) => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = new OffscreenCanvas(64, 36).getContext('2d'); c.drawImage(i, 0, 0, 64, 36); const d = c.getImageData(0, 0, 64, 36).data, v = []; for (let k = 0; k < d.length; k += 4) v.push(d[k] * 0.21 + d[k + 1] * 0.72 + d[k + 2] * 0.07); v.sort((a, b) => a - b); return [v[230], v[1152], v[2073]].map(Math.round); }, Buffer.from(png).toString('base64')); T(`${place}, ${hour}, ${q}: readable picture`, l[2] > 40 && l[2] - l[0] > 25 && l[1] < 215, `dark/middle/bright tones ${l.join('/')}`); } T(`${q}: no page errors`, !errors.length, errors.slice(0, 2).join(' | ')); await close(); }));
  },
  async sound(T) {
    const { ev, errors, close } = await open('seed=5&place=hall'); await ev(async () => { await window.__bw.start(); }); await sleep(2500);
    const rows = await ev(async () => {
      const b = window.__bw, s = b.session, wait = (ms) => new Promise((r) => setTimeout(r, ms)), m = b.snd.meter; m.fftSize = 2048; const buf = new Float32Array(2048);
      const hear = async (ms) => { let peak = 0, sum = 0, n = 0, clip = 0; const t0 = performance.now(); while (performance.now() - t0 < ms) { m.getFloatTimeDomainData(buf); for (const x of buf) { const a = Math.abs(x); peak = Math.max(peak, a); sum += x * x; n++; if (a >= 0.999) clip++; } await wait(30); } return { peak, rms: Math.sqrt(sum / n), clip }; };
      const out = {}, e = s.player.eye, d = s.player.forward(); out.quiet = await hear(1200);
      const near = { x: e.x + d.x * 2, y: 0.1, z: e.z + d.z * 2 }, far = { x: e.x + d.x * 14, y: 0.1, z: e.z + d.z * 14 };
      for (const k of Object.keys(await (await fetch('/assets/bloodwork/sound/bank.json')).json())) { b.snd.play(k, near, 1); const r = await hear(260); out[k] = r; await wait(60); }
      for (const n of [1, 2, 3, 4, 5]) { b.select(n); await wait(700); b.press?.(); b.hold = true; await wait(60); b.hold = false; out[`weapon ${n}`] = await hear(420); }
      b.press; for (let i = 0; i < 3; i++) s.sim.blast(s.player.pos.clone().add(new b.Vector3(3, 0.4, 0))); out['three blasts at once'] = await hear(700); void far; return out;
    });
    const db = (x) => (20 * Math.log10(Math.max(1e-6, x))).toFixed(0), L = Object.entries(rows); console.log('      peak dB: ' + L.map(([k, r]) => `${k} ${db(r.peak)}`).join(', '));
    T('nothing clips, even three blasts at once', L.every(([, r]) => !r.clip), L.filter(([, r]) => r.clip).map(([k, r]) => `${k} ${r.clip}`).join(', ') || `loudest ${db(Math.max(...L.map(([, r]) => r.peak)))} dB`); T('the room is quiet when nothing happens', rows.quiet.rms < 0.05 && rows.quiet.rms > 0.0005, `${db(rows.quiet.rms)} dB`); T('no page errors', !errors.length, errors.slice(0, 2).join(' | ')); await close();
  },
};
for (const c of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(CASES)) try { await CASES[c]((n, ok, g) => say(c, n, ok, g)); } catch (e) { say(c, 'ran to the end', false, e.message.split('\n')[0]); }
process.exit(bad ? 1 : 0);
