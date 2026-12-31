/**
 * Contact sheets from the real page, time stepped exactly: node tools/bloodwork/look.mjs <out.png> <case> [case…]
 * One row per case, one picture per moment. Cases: see CASES. (BASE=http://localhost:5199, WHO=m08, SEED=5, Q=high, DIST=2.9, AZ=turn the camera, T=0.1,1,4 moments, ZOOM=part+1, TOP=3.2 from above)
 */
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const [out, ...names] = process.argv.slice(2), BASE = process.env.BASE ?? 'http://localhost:5199', E = process.env;
/** what, where, from how far, side (rad), moments */
const CASES = {
  idle: { do: 'none', t: [0.5, 1, 1.5, 2, 3, 4] }, walk: { do: 'walk', t: [0.6, 0.9, 1.2, 1.5, 1.8, 2.1] }, run: { do: 'run', t: [1, 1.15, 1.3, 1.45, 1.6, 1.75] },
  push: { do: 'push', j: 90, t: [0.1, 0.3, 0.6, 1, 1.6, 2.4] },
  pistolChest: { gun: 'pistol', part: 2, up: 0.1 }, pistolHead: { gun: 'pistol', part: 3, up: 0.13 }, pistolLeg: { gun: 'pistol', part: 10, up: -0.2 }, pistolNeck: { gun: 'pistol', part: 3, up: 0.03, x: 0.02 },
  heavyChest: { gun: 'heavy', part: 2, up: 0.1 }, heavyHead: { gun: 'heavy', part: 3, up: 0.13 }, rifleChest: { gun: 'rifle', part: 2, up: 0.1, n: 3 }, longHead: { gun: 'long', part: 3, up: 0.13 }, longArm: { gun: 'long', part: 5, up: 0 },
  shotHead: { gun: 'shot', part: 3, up: 0.12, d: 1.3 }, shotHeadFar: { gun: 'shot', part: 3, up: 0.12, d: 7 }, shotChest: { gun: 'shot', part: 2, up: 0.08, d: 1.4 }, shotBelly: { gun: 'shot', part: 1, up: 0.05, d: 1.4 }, shotLeg: { gun: 'shot', part: 11, up: 0, d: 1.2 }, shotArm: { gun: 'shot', part: 5, up: 0, d: 1.1 },
  haul: { do: 'haul', gun: 'shot', part: 2, up: 0.08, d: 1.4, kill: true, t: [3, 4, 5, 6.5, 8, 10] }, haulBelly: { do: 'haul', gun: 'heavy', part: 1, up: 0.02, d: 1.4, kill: true, t: [3, 4, 5, 6.5, 8, 10] },
  shotSide: { gun: 'shot', part: 2, up: 0.08, d: 1.4, a: 1.4 }, blast: { do: 'blast', d: 1.0 }, blastFar: { do: 'blast', d: 3 }, knife: { do: 'knife' }, crawl: { do: 'lose', part: 11, t: [3, 5, 6, 7, 8, 10] }, crawlFoot: { do: 'lose', part: 15, t: [3, 5, 6, 7, 8, 10] }, crawlBoth: { do: 'lose', part: 11, also: 14, t: [3, 5, 6, 7, 8, 9] }, hop: { do: 'lose', part: 15, hops: true, t: [6.8, 8.5, 10.5, 12.5, 14.5, 16.5] }, zcrawl: { do: 'lose', part: 14, z: true, t: [2, 3, 4, 5, 6, 8] }, dead: { gun: 'heavy', part: 3, up: 0.13, t: [0.2, 0.4, 0.6, 0.8, 1.2, 2] },
};
setTimeout(() => (console.log('TIMEOUT'), process.exit(2)), 100000);
const run = async (name) => {
  const c = { t: [0.05, 0.15, 0.35, 0.8, 1.6, 4], d: 3, a: 0.1, n: 1, ...CASES[name] }; if (E.T) c.t = E.T.split(',').map(Number);
  const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--mute-audio'], defaultViewport: { width: 480, height: 600, deviceScaleFactor: 1 } });
  const page = await browser.newPage(), err = []; page.on('pageerror', (e) => err.push(e.message)); page.on('console', (m) => m.type() === 'error' && err.push(m.text()));
  await page.goto(`${BASE}/bloodwork/?place=${E.PLACE ?? 'hall'}&seed=${E.SEED ?? 5}&people=0&quality=${E.Q ?? 'high'}`, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__bw?.phase === 'menu', { timeout: 40000 });
  const shots = [], info = []; await page.evaluate((t) => (window.TOP = t), Number(E.TOP ?? 0));
  await page.evaluate(async (c, who, dist, zoom, az) => {
    const B = window.__bw, m = await import('/src/bloodwork/sim/ballistics.ts'); await B.start(); const S = B.session; for (const a of [...S.sim.people]) S.remove(a); B.manual = true; B.ui.hidden = true; B.ui.playing(true); B.select(0);
    S.player.teleport(new B.Vector3(...S.place.data.marks.start[0])); const at = new B.Vector3(...S.place.data.marks.first[0]); const a = await S.spawn({ who, at, yaw: 0.6 }); a.setMood('calm'); a.wanderT = 99; window.A = a; let g = 0.6; const c0 = a.rag.p[1].clone();
    if (window.TOP) B.view = (cam) => { const p = a.rag.p[1]; cam.up.set(0, 0, -1); cam.position.set(p.x + 0.001, at.y + window.TOP, p.z + window.TOP * 0.25); cam.lookAt(p.x, at.y, p.z); cam.updateMatrixWorld(); };
    else B.view = (cam) => { const p = zoom ? a.rag.p[zoom - 1] : a.rag.p[1]; c0.lerp(p, zoom ? 1 : 0.35); cam.position.set(c0.x + Math.sin(g - 0.85 + az) * dist, zoom ? p.y + 0.35 : 1.55 + S.place.data.marks.first[0][1], c0.z + Math.cos(g - 0.85 + az) * dist); cam.lookAt(c0.x, zoom ? p.y + 0.1 : S.place.data.marks.first[0][1] + 0.85, c0.z); cam.fov = 50; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
    B.advance(0.8); const f = new B.Vector3(Math.sin(g + (c.a ?? 0)), 0, Math.cos(g + (c.a ?? 0))), from = (t) => t.clone().addScaledVector(f, c.d).add(new B.Vector3(0, 0.12, 0));
    window.K = { t: 0 };
    if (c.do === 'walk' || c.do === 'run') { window.K.tick = () => { a.mood = c.do === 'run' ? 'flee' : 'calm'; a.moodT = 0.5; if (!a.path.length) a.wanderT = -1; }; if (c.do === 'run') S.sim.threat = S.player.eye; }
    else if (c.do === 'push') S.sim.shove(a.rag.p[2].clone().addScaledVector(f, 0.8), f.clone().negate(), c.j, 1.7);
    else if (c.do === 'blast') S.sim.blast(a.rag.p[0].clone().addScaledVector(f, c.d).setY(at.y + 0.15), 1);
    else if (c.do === 'lose') { S.quiet = 1e6; if (c.z) (a.infected = true, a.rush = 0.6); for (const i of [c.part, c.also ?? -1]) if (i > 0) S.sim.sever(a, i, a.body.origin[i].clone().addScaledVector(a.body.dir[i], a.body.len[i] * (i === 12 || i === 15 ? 0.02 : 0.4)), a.rag.p[i].clone(), f.clone().negate(), 0.8, false); a.cond.hops = !!c.hops; }
    else if (c.do === 'haul') { const t = a.rag.p[c.part].clone(); t.y += c.up; S.sim.fire(from(t), f.clone().negate(), m.ROUNDS[c.gun], c.gun === 'shot' ? 1 : 0); if (c.kill) { const h = a.rag.p[3].clone(); h.y += 0.12; S.sim.fire(from(h), f.clone().negate(), m.ROUNDS.pistol, 0); } const o = new B.Vector3(); window.K.tick = () => { const t = window.K.t - 3; if (t < 0) return; if (!S.sim.grab) (S.sim.grab = { who: a, part: 9, prop: null, local: new B.Vector3(), to: Object.assign(a.rag.p[9].clone(), { copy: () => new B.Vector3() }) }, o.copy(a.rag.p[9])); S.player.teleport(new B.Vector3(a.rag.p[9].x + 2, at.y, a.rag.p[9].z + 2)); const u = t * 0.55; S.sim.grab.to.set(o.x + Math.sin(u * 0.9) * 1.5, at.y + 0.55, o.z + u * 0.8); }; }
    else if (c.do === 'knife') { const t = a.rag.p[3].clone(); t.y += 0.03; const o = from(t).lerp(t, 0.6); S.sim.shove(o, t.clone().sub(o).normalize(), 9, 1.75, 'blade'); }
    else if (c.gun) { window.K.fire = c.n; window.K.shoot = () => { const t = a.rag.p[c.part].clone(); t.y += c.up; t.x += c.x ?? 0; const o = from(t); S.sim.fire(o, t.sub(o).normalize(), m.ROUNDS[c.gun], c.gun === 'shot' ? 1 : 0); }; window.K.shoot(); }
  }, c, E.WHO ?? 'm08', Number(E.DIST ?? 2.9), Number(E.ZOOM ?? 0), Number(E.AZ ?? 0));
  for (const t of c.t) { info.push(await page.evaluate((t) => { const K = window.K, B = window.__bw; while (K.t < t - 1e-6) { K.tick?.(); if (K.fire > 1 && K.t > 0 && Math.round(K.t * 60) % 6 === 0) (K.fire--, K.shoot()); B.advance(1 / 60); K.t += 1 / 60; } return `${window.A.phase}/${window.A.cond.status}`; }, t)); shots.push(await page.screenshot({ type: 'png' })); }
  const st = await page.evaluate(() => { const a = window.A; return { why: a.why, drain: +a.cond.drain.toFixed(3), stamina: +a.cond.stamina.toFixed(2), marks: window.__bw.session.marks.count }; });
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 1500))]); console.log(name.padEnd(12), info.join('  '), JSON.stringify(st), err.length ? 'ERR ' + err.slice(0, 2).join(' | ') : ''); return shots;
};
const rows = await Promise.all(names.map(run)), { default: sharp } = await import('sharp').catch(() => ({ default: null }));
if (sharp) { const w = 480, h = 600, comp = rows.flatMap((r, y) => r.map((s, x) => ({ input: s, left: x * w, top: y * h }))); await sharp({ create: { width: w * Math.max(...rows.map((r) => r.length)), height: h * rows.length, channels: 3, background: '#000' } }).composite(comp).png().toFile(out); }
else rows.forEach((r, y) => r.forEach((s, x) => writeFileSync(`${out.replace(/\.png$/, '')}-${y}-${x}.png`, s)));
process.exit(0);
