/**
 * Two real browsers against tools/wf-server.ts: aim over the wire, vehicles, contraptions and turns.
 *   node tools/wf-online-things.mjs <aim|drive|gear|squad|queue> [outDir]      squad and queue want WF_WAIT=12 on the server
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const part = process.argv[2] ?? 'aim', out = process.argv[3] ?? 'smoke-out/wf-things', url = 'http://localhost:5198';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), errors = [], browsers = [];
let bad = 0, room;
const ok = (name, yes, info = '') => { if (!yes) bad++; console.log(`${yes ? 'ok  ' : 'FAIL'} ${name}${info === '' ? '' : `  ${JSON.stringify(info)}`}`); };
const stop = (code) => { for (const b of browsers) b.process()?.kill('SIGKILL'); process.exit(code); };
setTimeout(() => { console.log('TIMED OUT', errors); stop(1); }, 75000);
const door = async (o) => (await fetch(`http://127.0.0.1:${process.env.DOOR ?? 2592}`, { method: 'POST', body: JSON.stringify({ room, ...o }) })).json();
async function open(name) {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, protocolTimeout: 30000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], defaultViewport: { width: 1000, height: 620 } });
  browsers.push(b); const p = await b.newPage(); p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await p.goto(`${url}/windfall/?server=localhost:${process.env.PORT ?? 2590}`, { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.wf-menu', { timeout: 40000 }); await p.evaluate((n) => { document.querySelector('#wf-name').value = n; }, name);
  return { p, shot: (n) => p.screenshot({ path: join(out, `${part}-${n}.jpg`), type: 'jpeg', quality: 84 }), me: (fn, arg) => p.evaluate(`(${fn})(window.__wf.match, window.__wf.match.me, ${JSON.stringify(arg ?? null)})`),
    hold: (k, on = true) => p.evaluate(([k, on]) => { const s = window.__wf.match.keys; if (on) s.add(k); else s.delete(k); }, [k, on]), tap: (k) => p.evaluate((k) => { window.__wf.match.key(k); window.__wf.match.keys.delete(k); }, k) };
}
const people = (q) => q.p.evaluate(() => [...document.querySelectorAll('.wf-who section, .wf-who > ul')].map((s) => [...s.querySelectorAll('li:not(.bot)')].map((e) => e.textContent)).filter((l) => l.length));
const press = (q, s) => q.p.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden || e.offsetParent === null) throw new Error(`cannot press ${s}`); e.click(); }, s);
const seen = async (q, want, ms = 6000) => { const t = Date.now(); let l; while (JSON.stringify(l = await people(q)) !== JSON.stringify(want) && Date.now() - t < ms) await sleep(100); return [JSON.stringify(l) === JSON.stringify(want), l]; };
const field = (q) => q.me((m) => { const w = m.session.game.world, all = [...w.solids.values()]; for (let i = 0; i < 4000; i++) { const x = Math.floor(((i * 0.7548776) % 1) * 300 - 150) * 4 + 2, z = Math.floor(((i * 0.5698402) % 1) * 300 - 150) * 4 + 3, y = w.support(x, z, 90); if (y < 3 || [[6, 0], [-6, 0], [0, 6], [0, -8]].some(([a, b]) => Math.abs(w.support(x + a, z + b, 90) - y) > 0.3) || all.some((s) => s.x1 > x - 9 && s.x0 < x + 9 && s.z1 > z - 11 && s.z0 < z + 9)) continue; return { x, y, z }; } return null; });
async function squads() {
  const [a, b, c] = await Promise.all([open('Ada'), open('Bo'), open('Cy')]), all = part === 'queue';
  await press(a, '.wf-sides [data-side="1"]'); await press(b, '.wf-sides [data-side="1"]'); await press(c, '.wf-sides [data-side="0"]');
  ok('the button says what you will get', (await a.p.$eval('[data-go=quick]', (e) => e.textContent)) === 'Find an online squad' && (await c.p.$eval('[data-go=quick]', (e) => e.textContent)) === 'Find an online lobby');
  if (all) { await press(a, '[data-go=quick]'); await a.p.waitForSelector('.wf-who li'); }
  else {
    await press(a, '[data-go=host]'); await a.p.waitForSelector('.wf-code b'); room = await a.p.$eval('.wf-code b', (e) => e.textContent); await a.shot('alone');
    await press(a, '[data-w=doors]'); await a.p.waitForFunction(() => /ferry leaves/.test(document.querySelector('.wf-wait h2').textContent), { timeout: 5000 }); ok('the host lets others in, and the count starts', true);
  }
  await Promise.all([press(b, '[data-go=quick]'), press(c, '[data-go=quick]')]);
  ok('two who asked for squads share one', ...(await seen(a, [['Ada', 'Bo']]))); ok('someone on their own is put elsewhere', ...(await seen(c, [['Cy']])));
  await b.p.waitForSelector('[data-squad]'); await a.shot('together'); await b.shot('lobby');
  await press(b, '[data-squad]'); ok('Bo starts another squad', ...(await seen(a, [['Ada'], ['Bo']]))); await sleep(200); await a.shot('apart');
  await press(b, '.wf-who h3 [data-squad]'); ok('and comes back', ...(await seen(b, [['Ada', 'Bo']])));
  if (!all) { ok('only the host can leave early', await b.p.$eval('[data-w=go]', (e) => e.hidden) && !(await a.p.$eval('[data-w=go]', (e) => e.hidden))); await press(a, '[data-w=go]'); }
  await Promise.all([a, b].map((q) => q.p.waitForFunction(() => window.__wf?.match, { timeout: 24000 }))); await sleep(1500);
  const who = await Promise.all([a, b].map((q) => q.me((m, p) => ({ me: p.idx, team: p.team, size: m.session.game.size, alive: m.session.game.alive, rows: [...document.querySelectorAll('.wf-mates b')].map((e) => e.textContent) }))));
  const bare = await Promise.all([a, b].map((q) => q.p.evaluate(() => [0.1, 0.5, 0.9].every((x) => getComputedStyle(document.elementFromPoint(innerWidth * x, innerHeight * 0.5)).cursor === 'none')))); ok('no cursor for either from the start', bare.every(Boolean), bare);
  ok('one squad of four in a match of a hundred', who[0].team === who[1].team && who[0].size === 4 && who[0].alive === 100 && who.every((w) => w.rows.length === 4 && w.rows.includes('Ada') && w.rows.includes('Bo')), who);
  if (all) { await c.p.waitForFunction(() => window.__wf?.match, { timeout: 24000 }); ok('the other is in a match on their own', (await c.me((m) => m.session.game.size)) === 1); return; }
  const [A, B] = who.map((w) => w.me), base = { mode: 'ground', hp: 100, shield: 0, onFloor: true, crouch: false, items: [{ k: 'gun', id: 'latch', g: 2, mag: 14 }, null, null, null, null] }, lea = await field(a);
  await door({ quiet: [A, B] }); await door({ idx: A, set: { ...base, ...lea } }); await door({ idx: B, set: { ...base, x: lea.x - 0.9, y: lea.y, z: lea.z - 1.5 } }); await sleep(900);
  await a.me((m) => { m.input.yaw = 0; m.input.pitch = -0.15; m.hud.onMark({ x: 60, z: -120 }); }); await b.me((m) => { m.input.yaw = 2.6; });
  await door({ hurt: [B, 500, 99] }); await sleep(1000);
  const see = (i) => `(m) => { const p = m.session.game.players[${i}]; return { down: p.down, aid: +p.aid.toFixed(2), helps: p.helps, mode: p.mode, hp: Math.round(p.hp), crouch: p.crouch }; }`;
  ok('Bo goes down on both screens', (await a.me(see(B))).down && (await b.me(see(B))).down, [await a.me(see(B)), await b.me(see(B))]);
  ok("Ada's marker shows for Bo", (await b.me(`(m) => m.flags.has(${A})`)) && !(await a.me((m) => m.flags.size)), await b.me((m) => [...m.flags]));
  await a.shot('down-seen'); await b.shot('down'); await a.tap('KeyE'); await sleep(2500);
  const h = await Promise.all([a.me(see(A)), b.me(see(A)), a.me(see(B)), b.me(see(B))]); ok('Ada kneels to help, and both see how far along it is', h[0].helps === B && h[1].helps === B && h[2].aid > 1.6 && h[3].aid > 1.6 && Math.abs(h[2].aid - h[3].aid) < 0.5, h);
  await a.shot('helping'); await b.shot('helped'); await sleep(3300);
  const u = await Promise.all([a.me(see(B)), b.me(see(B)), a.me(see(A)), door({ idx: B, tell: true })]); ok('Bo is up for everybody', !u[0].down && !u[1].down && !u[3].down && u[2].helps < 0 && u[1].hp > 20, u);
  await door({ hurt: [B, 500, 99] }); await sleep(800); const f = await b.me((m, p) => [p.x, p.z]); await b.hold('KeyW'); await sleep(1300); await b.hold('KeyW', false); await sleep(400);
  const [t, s] = [await b.me((m, p) => [p.x, p.z]), await door({ idx: B, tell: true })]; ok('Bo crawls, and the server agrees where', Math.hypot(t[0] - f[0], t[1] - f[1]) > 1 && Math.hypot(t[0] - s.x, t[1] - s.z) < 0.15, [Math.hypot(t[0] - f[0], t[1] - f[1]), Math.hypot(t[0] - s.x, t[1] - s.z)]);
  await b.tap('KeyX'); await sleep(900); ok('Bo stops holding on, and watches Ada', (await b.me((m, p) => p.mode)) === 'out' && (await b.me((m) => m.watch)) === A && (await a.me(see(B))).mode === 'out' && !(await b.me((m) => !!m.ended)), await b.me((m, p) => [p.mode, m.watch])); await b.shot('watching');
}
try {
  if (part === 'squad' || part === 'queue') { await squads(); throw null; }
  const [a, b] = await Promise.all([open('Ada'), open('Bo')]);
  await a.p.click('[data-go=host]'); await a.p.waitForSelector('.wf-code b', { timeout: 8000 }); const code = await a.p.$eval('.wf-code b', (e) => e.textContent);
  await b.p.evaluate((c) => { document.querySelector('#wf-code').value = c; }, code); await b.p.click('[data-go=join]'); await a.p.waitForFunction(() => document.querySelectorAll('.wf-wait li:not(.bot)').length === 2, { timeout: 8000 }); await a.p.click('[data-w=go]');
  await Promise.all([a, b].map((q) => q.p.waitForFunction(() => window.__wf?.match, { timeout: 15000 }))); await sleep(1500);
  const [A, B] = await Promise.all([a, b].map((q) => q.me((m) => m.session.me))); await door({ quiet: [A, B] });
  const lea = await a.me((m) => { const w = m.session.game.world, all = [...w.solids.values()]; for (let i = 0; i < 4000; i++) { const x = Math.floor(((i * 0.7548776) % 1) * 300 - 150) * 4 + 2, z = Math.floor(((i * 0.5698402) % 1) * 300 - 150) * 4 + 3, y = w.support(x, z, 90); if (y < 3 || [[6, 0], [-6, 0], [0, 6], [0, -8], [6, -8], [-6, -8], [14, 0]].some(([a, b]) => Math.abs(w.support(x + a, z + b, 90) - y) > 0.3)) continue; if (!all.some((s) => s.x1 > x - 9 && s.x0 < x + 18 && s.z1 > z - 14 && s.z0 < z + 9)) return { x, y, z }; } return null; });
  const base = { mode: 'ground', hp: 100, shield: 100, onFloor: true, crouch: false };
  // How far our own prediction was put right by the server, tick by tick.
  const watch = (q) => q.me((m, p) => { window.__tug = []; const s = m.session, t = s.tick.bind(s); s.tick = (i) => { const w = { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz }; t(i); window.__tug.push(Math.hypot(p.x - w.x - (p.vx + w.vx) / 60, p.z - w.z - (p.vz + w.vz) / 60)); }; });
  const tug = async (q) => q.me(() => { const l = window.__tug.splice(0).sort((x, y) => x - y); return { of: l.length, mid: +l[l.length >> 1].toFixed(3), p95: +l[Math.floor(l.length * 0.95)].toFixed(3), worst: +l.at(-1).toFixed(3) }; });
  if (part === 'aim') {
    await door({ idx: A, set: { ...base, x: lea.x, y: lea.y, z: lea.z + 2, ammo: { light: 200, heavy: 200, shell: 20, long: 9, bomb: 2 }, items: [{ k: 'gun', id: 'latch', g: 2, mag: 14 }, null, null, null, null] } }); await door({ idx: B, set: { ...base, x: lea.x - 2, y: lea.y, z: lea.z - 13, hp: 1e6 } }); await sleep(900);
    await a.me((m) => { m.input.yaw = 0; m.input.pitch = 0; m.input.slot = 1; }); await b.me((m) => { m.input.yaw = 0; m.input.pitch = 0; }); await a.p.mouse.click(500, 300); await sleep(500);
    await b.me((m) => { const t0 = performance.now(); window.__run = setInterval(() => { const w = Math.sin((performance.now() - t0) / 520) > 0; m.keys.delete('KeyA'); m.keys.delete('KeyD'); m.keys.add(w ? 'KeyD' : 'KeyA'); m.keys.add('ShiftLeft'); }, 30); });
    const res = await a.me(`(m, q) => new Promise((done) => {
      const e = m.session.game.players[${B}], cam = window.__wf.camera, tally = { shots: 0, heads: 0, bodies: 0, delay: [] }, V = cam.position.constructor, mark = new V(), h = m.handle.bind(m); let sent = 0;
      m.handle = (v) => { if (v.e === 'hit' && v.p === ${B}) { if (v.head) tally.heads++; else tally.bodies++; tally.delay.push(Math.round(performance.now() - sent)); } h(v); };
      const t0 = performance.now(), frame = m.frame.bind(m); let next = 700, n = 0;
      m.frame = (dt) => {
        const t = performance.now() - t0; m.keys.delete('KeyA'); m.keys.delete('KeyD'); m.keys.add(Math.sin(t / 410) > 0 ? 'KeyA' : 'KeyD'); m.keys.add('Mouse2');
        const c = m.crowd.actors.get(${B}), bone = c && c.bones.Head;
        if (bone) { bone.getWorldPosition(mark); mark.y += 0.09; const d = mark.clone().sub(cam.position); m.input.yaw = Math.atan2(-d.x, -d.z) - m.eye.side; m.input.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)) - m.eye.up; }
        frame(dt);
        if (t > next && bone && n < 13) { bone.getWorldPosition(mark); mark.y += 0.09; const s = mark.project(cam), px = Math.hypot(s.x * innerWidth / 2, s.y * innerHeight / 2), size = 0.105 / (Math.tan(cam.fov * Math.PI / 360) * 15) * innerHeight / 2;
          if (px < size * 0.6) { next = t + 640; n++; tally.shots++; sent = performance.now(); dispatchEvent(new MouseEvent('mousedown', { button: 0 })); dispatchEvent(new MouseEvent('mouseup', { button: 0 })); } }
        if (t > 11000 || (n >= 13 && t > next + 400)) { m.frame = frame; done(tally); }
        if (${B} >= 0 && e.mode === 'out') { m.frame = frame; done({ ...tally, out: true }); }
      };
    })`); ok('running heads clicked while strafing are head hits on the server too', res.shots >= 9 && res.heads / res.shots >= 0.9, res); await a.shot('done');
  }
  if (part === 'drive') {
    const r = await a.me((m) => { const r = m.session.game.world.rides.find((r) => r.kind === 0); return { id: r.id, x: r.x + Math.cos(r.yaw) * 1.9, y: r.y + 0.3, z: r.z - Math.sin(r.yaw) * 1.9, bx: r.x - Math.cos(r.yaw) * 1.9, bz: r.z + Math.sin(r.yaw) * 1.9 }; });
    await door({ idx: A, set: { ...base, x: r.x, y: r.y, z: r.z } }); await door({ idx: B, set: { ...base, x: r.bx, y: r.y, z: r.bz, ammo: { light: 200, heavy: 200, shell: 20, long: 9, bomb: 2 }, items: [{ k: 'gun', id: 'drover', g: 2, mag: 30 }, null, null, null, null] } }); await sleep(900); await watch(a); await watch(b);
    await a.tap('KeyE'); await sleep(500); ok('A is at the wheel, and B sees it', (await a.me((m, p) => p.mode === 'ride' && p.seat === 0)) && (await b.me(`(m) => m.session.game.players[${A}].mode === 'ride'`)));
    await b.tap('KeyE'); await sleep(500); ok('someone from another side is not let in', (await b.me((m, p) => p.mode)) === 'ground', await b.me((m, p) => p.mode));
    const both = async () => { const f = `(m) => { const r = m.view.fleet.posed[${r.id}]; return [r.x, r.y, r.z, Math.hypot(r.vx, r.vz)]; }`; const [x, y] = await Promise.all([a.me(f), b.me(f)]); return { gap: +Math.hypot(x[0] - y[0], x[2] - y[2]).toFixed(2), v: +x[3].toFixed(1), seen: +y[3].toFixed(1) }; };
    // Looked at several times along the way: it may well hit something, and the other player sees that a moment later.
    const seen = []; await a.me(() => { window.__tug.length = 0; }); await a.hold('KeyW'); await sleep(700); for (let i = 0; i < 4; i++) { await sleep(130); seen.push(await both()); } await a.hold('KeyD'); await sleep(500); await a.hold('KeyD', false); await a.shot('driving'); await b.shot('watching');
    seen.push(await both()); ok('B sees it roll, a moment behind', seen.some((g) => g.v > 5 && g.seen > 3) && seen.every((g) => g.gap < Math.max(g.v, g.seen) * 0.45 + 0.5), seen); const t = await tug(a); ok('driving is smooth: the server agrees with the page', t.p95 < 0.06 && t.worst < 0.5, t);
    await a.me((m) => m.session.order({ o: 'honk' })); await a.hold('KeyW', false); await a.hold('Space'); await sleep(1500); await a.hold('Space', false); const h = await both(); ok('at rest it is in the same place for both', h.gap < 0.1, h);
    await a.tap('KeyC'); await sleep(400); ok('A slides over a seat', (await a.me((m, p) => p.seat)) === 1); await a.tap('KeyE'); await sleep(400); ok('and gets out', (await a.me((m, p) => p.mode)) === 'ground' && (await b.me(`(m) => m.session.game.players[${A}].mode`)) === 'ground');
    // Now as a passenger: put B at the wheel, A on the other side of it as one of theirs.
    await door({ idx: A, set: { team: 7 } }); await door({ idx: B, set: { team: 7 } }); const c = await door({ idx: A, tell: true }); const where = await a.me(`(m) => { const r = m.session.game.world.rides[${r.id}]; return { x: r.x, y: r.y, z: r.z, yaw: r.yaw }; }`);
    for (const [who, s] of [[B, 1], [A, -1]]) await door({ idx: who, set: { ...base, x: where.x + s * Math.cos(where.yaw) * 1.8, y: where.y + 0.3, z: where.z - s * Math.sin(where.yaw) * 1.8 } }); await sleep(500); await b.tap('KeyE'); await sleep(400); await a.tap('KeyE'); await sleep(500);
    ok('two on one side ride together', (await a.me((m, p) => [p.mode, p.seat])).join() === 'ride,1' && (await b.me((m, p) => [p.mode, p.seat])).join() === 'ride,0', [await a.me((m, p) => [p.mode, p.seat]), await b.me((m, p) => [p.mode, p.seat]), c.mode]);
    await a.me((m) => { window.__off = []; const f = m.frame.bind(m); m.frame = (dt) => { f(dt); const act = m.crowd.actors.get(m.session.me), r = m.view.fleet.posed[m.me.ride]; if (act && r) { const s = Math.sin(r.yaw), c = Math.cos(r.yaw), x = act.root.position.x - r.x, z = act.root.position.z - r.z; window.__off.push([c * x - s * z, s * x + c * z]); } }; });
    await b.hold('KeyW'); await sleep(1500); await a.shot('passenger'); await b.hold('KeyW', false); const off = await a.me(() => { const l = window.__off, x = l.map((q) => q[0]), z = l.map((q) => q[1]); return { frames: l.length, dx: Math.max(...x) - Math.min(...x), dz: Math.max(...z) - Math.min(...z) }; }); ok('a passenger sits still in the seat', off.frames > 40 && off.dx < 0.15 && off.dz < 0.15, off);
  }
  if (part === 'gear') {
    await door({ idx: A, set: { ...base, x: lea.x, y: lea.y, z: lea.z, kit: [1, 1, 1, 1] } }); await door({ idx: B, set: { ...base, x: lea.x + 3, y: lea.y, z: lea.z + 4 } }); await sleep(900); await watch(b);
    ok('the server says what is in the kit', (await a.me((m, p) => p.kit)).join() === '1,1,1,1'); await a.me((m) => { m.input.yaw = 0; m.input.pitch = -0.4; }); await a.tap('KeyH'); await sleep(200);
    for (let k = 0; k < 4; k++) { await a.hold('Mouse0'); await sleep(120); await a.hold('Mouse0', false); await sleep(260); await a.hold('KeyD'); await sleep(620); await a.hold('KeyD', false); await sleep(200); }
    const set = `(m) => [...m.session.game.world.gadgets.values()].filter((g) => g.owner === ${A}).map((g) => ({ k: g.kind, x: g.x, y: g.y, z: g.z })).sort((p, q) => p.k - q.k)`, [ga, gb] = await Promise.all([a.me(set), b.me(set)]);
    ok('all four are set down, the same for both', ga.length === 4 && JSON.stringify(ga) === JSON.stringify(gb), [ga.map((g) => g.k), gb.map((g) => g.k)]); await b.shot('row');
    const step = async (k) => { const g = gb.find((q) => q.k === k); await door({ idx: B, set: { ...base, x: g.x, y: g.y + 0.6, z: g.z, vy: -1, onFloor: false } }); };
    if (gb.length === 4) {
      await step(0); await sleep(900); const s = await door({ idx: B, tell: true }); ok('the plate bites the other player', s.hp + s.shield < 200, s.hp + s.shield);
      await b.me(() => { window.__tug.length = 0; }); await step(2); await sleep(700); ok('the springboard throws them', (await b.me((m, p) => p.y)) > lea.y + 1.5 || (await b.me((m, p) => p.vy)) !== 0, await b.me((m, p) => [p.y - 0, p.vy])); await sleep(1300);
      await step(1); await sleep(1100); await a.shot('gust'); const up = await b.me((m, p) => p.y); ok('the gust pad sends them up', up > lea.y + 12, up - lea.y); await sleep(1200); await b.shot('kite'); ok('kite open, on both screens', (await b.me((m, p) => p.mode)) === 'kite' && (await a.me(`(m) => m.session.game.players[${B}].mode`)) === 'kite', await a.me(`(m) => m.session.game.players[${B}].mode`));
    }
    await door({ idx: A, set: { kit: [2, 0, 0, 0] } }); await sleep(400); await a.me((m) => { m.input.piece = 0; m.session.order({ o: 'give', id: 0, n: 1 }); }); await sleep(700);
    const lying = `(m) => [...m.session.game.drops.values()].filter((d) => d.loot.k === 'kit' && d.by === ${A}).length`, saw = [await a.me(lying), await b.me(lying), await a.me((m, p) => p.kit[0])]; ok('one handed over, seen lying there by both', saw.join() === '1,1,1', saw);
    await a.me((m) => { m.input.piece = 0; }); await a.p.keyboard.press('KeyY'); await sleep(80); await a.p.keyboard.press('Digit2'); await sleep(500); ok('a jig is seen by the other', (await b.me(`(m) => m.session.game.players[${A}].emote`)) === 2, await b.me(`(m) => m.session.game.players[${A}].emote`));
  }
} catch (e) { if (e) { bad++; console.log('FAILED', e.message); } }
console.log(part, 'page errors', JSON.stringify([...new Set(errors)].slice(0, 6)), bad ? `${bad} FAILED` : 'ALL OK');
stop(bad ? 1 : 0);
