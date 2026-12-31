/** Close-ups of joints in the real page: node tools/bloodwork/joints.mjs <out.png> <person,…> <case…>   (BASE, SEED, W=360)
 *  One row per person and case, seen from four sides. Cases set a pose directly on the body, or let something happen first. */
import puppeteer from 'puppeteer-core';
const [out, who, ...names] = process.argv.slice(2), E = process.env, BASE = E.BASE ?? 'http://localhost:5199', W = Number(E.W ?? 360), sharp = (await import('sharp')).default;
/** [part, axis x y z, degrees] turns applied to the standing pose (parent first), and what to look at: part, height offset, distance. */
const POSES = {
  bow: { turn: [[1, 1, 0, 0, 30], [2, 1, 0, 0, 24]], at: [1, 0.05, 1.5] }, arch: { turn: [[1, 1, 0, 0, -22], [2, 1, 0, 0, -15]], at: [1, 0.05, 1.5] }, lean: { turn: [[1, 0, 0, 1, 22], [2, 0, 0, 1, 15]], at: [1, 0.05, 1.5] }, twist: { turn: [[1, 0, 1, 0, 22], [2, 0, 1, 0, 22]], at: [1, 0.05, 1.5] },
  elbow: { turn: [[4, 1, 0, 0, -40], [5, 1, 0, 0, -115], [7, 1, 0, 0, -20], [8, 1, 0, 0, -80]], at: [5, 0, 1.3] }, arms: { turn: [[4, 0, 0, 1, 80], [7, 0, 0, 1, -140]], at: [2, 0.2, 1.6] },
  knee: { turn: [[10, 1, 0, 0, -85], [11, 1, 0, 0, 120], [13, 1, 0, 0, -30], [14, 1, 0, 0, 60]], at: [11, 0, 1.5] }, nod: { turn: [[3, 1, 0, 0, 38]], at: [3, 0.05, 0.9] }, wrist: { turn: [[4, 0, 0, 1, 60], [6, 1, 0, 0, 55], [9, 1, 0, 0, -55], [5, 0, 1, 0, 60]], at: [6, 0, 0.8] },
  dead: { play: 'dead', t: 4, at: [1, 0, 1.6] }, shot: { play: 'shot', t: 5, at: [1, 0, 1.6] }, shotKnee: { play: 'shot', t: 5, at: [11, 0, 0.9] }, shotElbow: { play: 'shot', t: 5, at: [5, 0, 0.8] }, deadKnee: { play: 'dead', t: 4, at: [14, 0, 0.9] }, crouch: { play: 'cower', t: 3, at: [0, 0.1, 2] }, hurt: { play: 'chest', t: 3, at: [1, 0.1, 1.7] }, sit: { play: 'shove', t: 3.5, at: [0, 0.1, 2] },
};
const one = async (id, name) => {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--mute-audio'], defaultViewport: { width: W, height: W } }), page = await b.newPage(), err = []; page.on('pageerror', (e) => err.push(e.message));
  await page.goto(`${BASE}/bloodwork/?place=yard&seed=${E.SEED ?? 5}&people=0&quality=high`, { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__bw?.phase === 'menu', { timeout: 40000 });
  await page.evaluate(async (c, who) => {
    const B = window.__bw, R = (await import('/src/bloodwork/sim/ballistics.ts')).ROUNDS; await B.start(); const S = B.session; for (const a of [...S.sim.people]) S.remove(a); B.manual = true; B.ui.hidden = true; B.ui.playing(true); B.select(0);
    S.player.teleport(new B.Vector3(...S.place.data.marks.start[0])); const at = new B.Vector3(...S.place.data.marks.first[0]), a = await S.spawn({ who, at, yaw: 0.6 }); a.setMood('calm'); a.wanderT = 99; B.advance(0.6); window.A = a;
    if (c.turn) { S.sim.tick = () => {}; S.sim.update = () => { a.rig.update(a.pose, a.face); }; const Q = a.pose.q[0].constructor, base = a.pose.q[0].clone(); for (const [i, x, y, z, d] of c.turn) a.pose.turn(i, new Q().setFromAxisAngle(new B.Vector3(x, y, z).applyQuaternion(base).normalize(), (d * Math.PI) / 180)); B.advance(1 / 60); }
    else { const f = new B.Vector3(Math.sin(0.7), 0, Math.cos(0.7)), hit = (p, up, d, r) => { const t = a.rag.p[p].clone(); t.y += up; const o = t.clone().addScaledVector(f, d); S.sim.fire(o, t.sub(o).normalize(), r, 0); }; if (c.play === 'dead') hit(3, 0.13, 3, R.heavy); if (c.play === 'shot') hit(2, 0.05, 1.5, R.shot); if (c.play === 'chest') hit(2, 0.1, 3, R.pistol); if (c.play === 'shove') S.sim.shove(a.rag.p[2].clone().addScaledVector(f, 0.8), f.clone().negate(), 90, 1.7); if (c.play === 'cower') { const k = () => { a.mood = 'cower'; a.moodT = 0.5; }; for (let i = 0; i < c.t * 60; i++) (k(), B.advance(1 / 60)); } else B.advance(c.t); }
    window.V = (k) => { const p = (c.turn ? a.pose : a.rag).p[c.at[0]], y = k * Math.PI / 2 + 0.95, low = c.play && p.y < 0.6 + a.rag.ground; B.view = (cam) => { cam.position.set(p.x + Math.sin(y) * c.at[2] * 0.95, p.y + c.at[1] + (low ? 0.9 : 0.25) * c.at[2], p.z + Math.cos(y) * c.at[2] * 0.95); cam.lookAt(p.x, p.y + c.at[1], p.z); cam.fov = 42; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); }; B.advance(1 / 60); };
  }, POSES[name], id);
  const shots = []; for (let k = 0; k < 4; k++) { await page.evaluate((k) => window.V(k), k); shots.push(await page.screenshot({ type: 'png' })); }
  if (err.length) console.log(id, name, 'ERR', err[0]); await Promise.race([b.close(), new Promise((r) => setTimeout(r, 1500))]); return shots;
};
setTimeout(() => (console.log('TIMEOUT'), process.exit(2)), 110000);
const jobs = who.split(',').flatMap((w) => names.map((n) => [w, n])), rows = []; for (let i = 0; i < jobs.length; i += 6) rows.push(...await Promise.all(jobs.slice(i, i + 6).map((j) => one(...j))));
const cols = Number(E.COLS ?? 2), per = 4 * W; await sharp({ create: { width: per * cols, height: W * Math.ceil(rows.length / cols), channels: 3, background: '#000' } }).composite(rows.flatMap((r, y) => r.map((s, x) => ({ input: s, left: (y % cols) * per + x * W, top: Math.floor(y / cols) * W })))).png().toFile(out);
console.log(jobs.map((j) => j.join(' ')).join(' | ')); process.exit(0);
