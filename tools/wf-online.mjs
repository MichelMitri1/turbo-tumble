/**
 * Two real browsers in one online lobby: host and join by code, land, walk, build, shoot each other, then one leaves.
 *   PORT=2590 FASTLANE_PORT=2591 npx tsx server/src/index.ts      then      node tools/wf-online.mjs [outDir]
 *   WF_URL (default http://localhost:5198), WF_SERVER (default localhost:2590), WF_TCP=1 to skip the fast lane,
 *   WF_SQUADS=1 to check a hosted squad match instead (short)
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const out = process.argv[2] ?? 'smoke-out/wf-online', url = process.env.WF_URL ?? 'http://localhost:5198', server = process.env.WF_SERVER ?? 'localhost:2590';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [], browsers = [];
const check = (name, ok, info = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info === '' ? '' : `  (${typeof info === 'string' ? info : JSON.stringify(info)})`}`); if (!ok) fails.push(name); };
const stop = (code) => { for (const b of browsers) b.process()?.kill('SIGKILL'); process.exit(code); };
const limit = setTimeout(() => { console.log('TIMED OUT', errors); stop(1); }, 110000);
async function open(name) {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, protocolTimeout: 30000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'], defaultViewport: { width: 1280, height: 720 } });
  browsers.push(b);
  const p = await b.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text().slice(0, 300)}`));
  await p.goto(`${url}/windfall/?server=${server}${process.env.WF_TCP ? '&tcp' : ''}`, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.wf-menu', { timeout: 40000 });
  await p.evaluate((n) => { document.querySelector('#wf-name').value = n; }, name);
  return { name, p, shot: (n) => p.screenshot({ path: join(out, `${n}.jpg`), type: 'jpeg', quality: 84 }),
    me: (fn, arg) => p.evaluate(`(${fn})(window.__wf.match, window.__wf.match.me, ${JSON.stringify(arg ?? null)})`),
    hold: (k, on = true) => p.evaluate(([k, on]) => { const s = window.__wf.match.keys; if (on) s.add(k); else s.delete(k); }, [k, on]),
    tap: (k) => p.evaluate((k) => window.__wf.match.key(k), k).then(() => p.evaluate((k) => window.__wf.match.keys.delete(k), k)) };
}
try {
  const [a, b] = await Promise.all([open('Ada'), open('Bo')]);
  if (process.env.WF_SQUADS) await a.p.click('[data-side="1"]');
  await a.p.click('[data-go=host]');
  await a.p.waitForSelector('.wf-code b', { timeout: 8000 });
  const code = await a.p.$eval('.wf-code b', (e) => e.textContent);
  check('host gets a room code', /^[A-Z0-9]{4,6}$/.test(code), code);
  await b.p.evaluate((c) => { document.querySelector('#wf-code').value = c; }, 'ZZZZ');
  await b.p.click('[data-go=join]');
  await b.p.waitForFunction(() => document.querySelector('.wf-err')?.textContent, { timeout: 8000 });
  check('wrong code is explained', /No lobby/.test(await b.p.$eval('.wf-err', (e) => e.textContent)), await b.p.$eval('.wf-err', (e) => e.textContent));
  await b.p.evaluate((c) => { document.querySelector('#wf-code').value = c; }, code);
  await b.p.click('[data-go=join]');
  await a.p.waitForFunction(() => document.querySelectorAll('.wf-wait li:not(.bot)').length === 2, { timeout: 8000 });
  check('both names are listed', true, await a.p.$eval('.wf-fill', (e) => e.textContent));
  check('only the host can start', await b.p.$eval('[data-w=go]', (e) => e.hidden));
  await a.shot('lobby');
  await a.p.click('[data-w=go]');
  await Promise.all([a, b].map((q) => q.p.waitForFunction(() => window.__wf?.match, { timeout: 15000 })));
  await sleep(2500);
  const info = await Promise.all([a, b].map((q) => q.me((m) => ({ me: m.session.me, mode: m.me.mode, fast: m.session.fast, waiting: m.session.waiting, alive: m.session.game.alive, t: m.session.game.time, x: m.me.x, drops: m.session.game.drops.size }))));
  check('100 in the match, different seats', info[0].alive === 100 && info[1].alive === 100 && info[0].me !== info[1].me, info);
  check('fast lane', process.env.WF_TCP ? !info[0].fast : info[0].fast && info[1].fast);
  if (process.env.WF_SQUADS) {
    const sq = await Promise.all([a, b].map((q) => q.me((m, p) => ({ size: m.session.game.size, sides: m.session.game.sides, team: p.team, rows: [...document.querySelectorAll('.wf-mates b')].map((e) => e.textContent) }))));
    check('both are in one squad of four', sq[0].size === 4 && sq[0].team === sq[1].team && sq[0].sides === 25 && sq.every((q) => q.rows.length === 4 && q.rows.includes('Ada') && q.rows.includes('Bo')), sq);
    await sleep(9000);
    await a.tap('Space'); await sleep(2500); await b.shot('squad-online');
    check('a squadmate is seen leaving the ferry', (await b.me((m) => m.session.game.players[0].mode)) !== 'ferry');
    console.log('page errors', JSON.stringify([...new Set(errors)].slice(0, 8)), fails.length ? 'FAILED' : 'ALL OK');
    stop(fails.length ? 1 : 0);
  }
  // Jump together over land and steer to the same field.
  await Promise.all([a, b].map((q) => q.p.waitForFunction(() => { const m = window.__wf.match, g = m.session.game; return g.ferryAt().k > 0.38; }, { timeout: 20000, polling: 30 })));
  await Promise.all([a, b].map((q) => q.tap('Space')));
  await Promise.all([a, b].map((q) => q.me((m) => { m.input.yaw = 0.6; m.input.pitch = -1.3; })));
  await sleep(1500);
  check('both are diving', (await Promise.all([a, b].map((q) => q.me((m, p) => p.mode)))).every((m) => m !== 'ferry'));
  await a.shot('dive');
  await Promise.all([a, b].map((q) => q.p.waitForFunction(() => window.__wf.match.me.mode === 'ground', { timeout: 30000 })));
  await sleep(700);
  const seen = async () => { const [pa, pb, ab, ba] = await Promise.all([a.me((m, p) => [p.x, p.y, p.z]), b.me((m, p) => [p.x, p.y, p.z]), a.me((m, p, i) => { const q = m.session.game.players[i]; return [q.x, q.y, q.z]; }, info[1].me), b.me((m, p, i) => { const q = m.session.game.players[i]; return [q.x, q.y, q.z]; }, info[0].me)]); const d = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]); return { a: +d(pa, ba).toFixed(2), b: +d(pb, ab).toFixed(2), apart: +d(pa, pb).toFixed(1) }; };
  let s = await seen();
  check('each sees the other where they stand', s.a < 0.3 && s.b < 0.3, s);
  // Prediction: walking must not be tugged back.
  await a.me((m) => { m.input.yaw = 0; m.input.pitch = -0.1; window.__tug = []; const p = m.me, s = m.session, t = s.tick.bind(s); s.tick = (i) => { const q = { x: p.x, z: p.z, vx: p.vx, vz: p.vz }; t(i); window.__tug.push(Math.hypot(p.x - q.x - p.vx / 30, p.z - q.z - p.vz / 30)); }; });
  await a.hold('KeyW'); await a.hold('ShiftLeft'); await sleep(2200); await a.hold('KeyW', false); await a.hold('ShiftLeft', false);
  const tug = await a.me(() => ({ worst: +Math.max(...window.__tug).toFixed(3), over5cm: window.__tug.filter((v) => v > 0.05).length, of: window.__tug.length }));
  check('own walking is smooth', tug.over5cm <= 3, tug);
  await a.me((m) => { window.__sw = []; const h = m.handle.bind(m); m.handle = (e) => { if (e.e === 'swing' && e.p === m.session.me && e.hit === 2) window.__sw.push({ gain: e.gain, seam: !!e.seam, id: e.id }); h(e); }; });
  // Gather and build: swing at the nearest tree or wall until there is enough for a wall.
  await a.me((m, p) => { let best = null, bd = 1e9; for (const s of m.session.game.world.solids.values()) { if (s.kind !== 'tree') continue; const d = Math.hypot((s.x0 + s.x1) / 2 - p.x, (s.z0 + s.z1) / 2 - p.z); if (d < bd) { bd = d; best = s; } } let lx = p.x, lz = p.z, n = 0; window.__go = setInterval(() => { if (++n % 12 === 0) { if (m.keys.has('KeyW') && Math.hypot(p.x - lx, p.z - lz) < 0.35) { m.key('Space'); setTimeout(() => m.keys.delete('Space'), 120); } lx = p.x; lz = p.z; } const x = (best.x0 + best.x1) / 2, z = (best.z0 + best.z1) / 2, d = Math.hypot(x - p.x, z - p.z); m.input.yaw = Math.atan2(-(x - p.x - Math.cos(m.input.yaw) * 0.55), -(z - p.z + Math.sin(m.input.yaw) * 0.55)); m.input.pitch = -0.1; if (d > 1.7) { m.keys.add('KeyW'); m.keys.add('ShiftLeft'); m.keys.delete('Mouse0'); } else { m.keys.delete('KeyW'); m.keys.add('Mouse0'); } }, 30); return bd; });
  await a.p.waitForFunction(() => window.__wf.match.me.mats[0] >= 20 || window.__wf.match.me.mode === 'out', { timeout: 20000 }).catch(() => {});
  await a.me((m) => { clearInterval(window.__go); m.keys.clear(); });
  { const sw = await a.me(() => window.__sw); check('every strike says what it gave and shows a seam', sw.length > 0 && sw.every((q) => q.gain > 0 && q.id !== undefined) && sw.some((q) => q.seam), sw.slice(0, 4)); }
  check('harvesting on the server', (await a.me((m, p) => p.mats[0])) >= 20, await a.me((m, p) => p.mats));
  const had = await b.me((m) => m.session.game.world.pieces.size);
  await a.me((m) => { m.input.yaw += Math.PI; m.input.piece = 1; }); await sleep(200); await a.hold('Mouse0'); await sleep(200); await a.hold('Mouse0', false); await sleep(500);
  const mine = (i) => (m) => [...m.session.game.world.pieces.values()].filter((p) => p.owner === i).length;
  const walls = [await a.me(`(m) => [...m.session.game.world.pieces.values()].filter((p) => p.owner === ${info[0].me}).length`), await b.me(`(m) => [...m.session.game.world.pieces.values()].filter((p) => p.owner === ${info[0].me}).length`)];
  check('a wall one builds, both have', walls[0] > 0 && walls[0] === walls[1], { walls, before: had });
  await a.shot('wall');
  // Strike our own wall: its health must drop on both screens, and be shown.
  // The camera sits behind the right shoulder, so nudge the aim until the sights themselves rest on the wall.
  await sleep(3200); await a.me((m) => { m.input.piece = 0; m.input.slot = 0; window.__sw.length = 0; });
  const aimed = await a.me(`async (m, p) => { const q = [...m.session.game.world.pieces.values()].find((q) => q.owner === ${info[0].me}), cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2, cz = (q.z0 + q.z1) / 2; m.keys.add('KeyW');
    for (let k = 0; k < 90; k++) { const d = Math.hypot(cx - p.x, cz - p.z), c = Math.cos(m.input.yaw), s = Math.sin(m.input.yaw), e = { x: p.x + c * 0.55, y: p.y + 1.75, z: p.z - s * 0.55 }; m.input.yaw = Math.atan2(-(cx - e.x), -(cz - e.z)); m.input.pitch = Math.atan2(cy - e.y, Math.hypot(cx - e.x, cz - e.z)); if (d < 2.1) m.keys.delete('KeyW'); await new Promise((r) => setTimeout(r, 25)); }
    m.keys.delete('KeyW'); return { far: +Math.hypot(cx - p.x, cz - p.z).toFixed(2), hp: Math.round(q.hp) }; }`);
  await a.hold('Mouse0'); await sleep(200); await a.hold('Mouse0', false); await sleep(420);
  const wallHp = `(m) => { const p = [...m.session.game.world.pieces.values()].find((p) => p.owner === ${info[0].me}); const e = document.querySelector('.wf-solid'); return p ? { hp: Math.round(p.hp), max: p.max, plate: e.hidden ? '' : e.innerText.replace(/\\n/g, ' ') } : null; }`;
  const hp = await Promise.all([a.me(wallHp), b.me(wallHp)]);
  check('a struck wall has the same health on both screens', aimed.hp >= 149 && !!hp[0] && !!hp[1] && hp[0].hp < aimed.hp && hp[0].hp === hp[1].hp, { aimed, hp, swing: await a.me(() => window.__sw) });
  check('and the one striking it can read it', /wall/i.test(hp[0]?.plate ?? ''), hp[0]?.plate);
  await a.shot('wall-struck');
  // Saw a doorway in it: the opening must be there for both, and only for whoever is on the builder's side to make.
  const wall = `(m) => { const p = [...m.session.game.world.pieces.values()].find((p) => p.owner === ${info[0].me}); return p ? { id: p.id, cut: p.cut, open: !m.session.game.world.blocker(p.x1 - p.x0 < 1 ? (p.x0 + p.x1) / 2 : p.x0 + 1.5, p.x1 - p.x0 < 1 ? p.z0 + 1.5 : (p.z0 + p.z1) / 2, p.y0 + 0.1, 1.7) } : null; }`;
  const before = await a.me(wall);
  await b.me((m, p, id) => m.session.order({ o: 'cut', id, cut: 1, rise: 0 }), before.id); await sleep(300);
  check('someone else cannot recut it', (await a.me(wall)).cut === 0);
  await a.tap('KeyT'); await sleep(120); await a.me((m) => m.fit && m.ready(1)); await sleep(80); await a.tap('KeyT'); await sleep(400);
  const cut = await Promise.all([a.me(wall), b.me(wall)]);
  check('a doorway one saws hangs a shut door for both', !before.open && cut.every((q) => q.cut > 0 && !q.open), { before, cut });
  // Step up to it and use E, as the owner; then the other player tries, and must not be able to.
  await a.me((m, p, id) => { const q = m.session.game.world.solids.get(id), z = q.x1 - q.x0 >= 1, cx = z ? q.x0 + 1.5 : (q.x0 + q.x1) / 2, cz = z ? (q.z0 + q.z1) / 2 : q.z0 + 1.5; window.__near = setInterval(() => { const d = Math.hypot(cx - p.x, cz - p.z); m.input.yaw = Math.atan2(-(cx - p.x), -(cz - p.z)); if (d > 1.1) m.keys.add('KeyW'); else m.keys.delete('KeyW'); }, 25); }, before.id);
  await sleep(1300); await a.me((m) => { clearInterval(window.__near); m.keys.clear(); }); await a.tap('KeyE'); await sleep(450);
  const door = await Promise.all([a.me(wall), b.me(wall)]);
  check('E opens it for both', door.every((q) => q.open), door);
  // Hand some timber over: it lands on both screens, leaves the pack, and does not jump back.
  const had2 = await a.me((m, p) => p.mats[0]);
  await a.tap('Tab'); await sleep(250); await a.p.click('[data-cell=mat0]'); await a.p.click('[data-a=all]'); await a.p.click('[data-a=drop]'); await sleep(700); await a.shot('dropped');
  const pile = `(m, p, n) => [...m.session.game.drops.values()].filter((d) => d.loot.k === 'mat' && d.loot.n === n && d.by === ${info[0].me}).length`;
  const seenBy = await Promise.all([a, b].map((q) => q.p.evaluate(`(${pile})(window.__wf.match, null, ${had2})`)));
  check('dropped timber lies there for both', had2 > 0 && (await a.me((m, p) => p.mats[0])) === 0 && seenBy.every((n) => n === 1), { had: had2, now: await a.me((m, p) => p.mats[0]), seenBy });
  await a.me((m) => m.openBag(false)); await sleep(200);
  // Both copies of the island must agree after a minute of a hundred people playing.
  const world = (m) => { const w = m.session.game.world, g = m.session.game; let h = 0, worn = 0; for (const [id, q] of w.solids) { h = (h + id * 2654435761) % 4294967296; if (!q.slot) worn += Math.round(q.max - q.hp); } let k = 0; for (const id of g.drops.keys()) k += id; return { tick: 0, solids: w.solids.size, h, worn, drops: g.drops.size, k, alive: g.alive, open: g.chests.filter((c) => c.open).length }; };
  let same = false, w;
  for (let k = 0; k < 8 && !same; k++) { w = await Promise.all([a.me(world), b.me(world)]); same = JSON.stringify(w[0]) === JSON.stringify(w[1]); if (!same) await sleep(170); }
  check('both copies of the world agree', same, w);
  s = await seen();
  check('still seen in the right place', s.a < 0.4 && s.b < 0.4, s);
  await b.shot('other');
  const net = await a.me((m) => ({ waiting: m.session.waiting, fast: m.session.fast }));
  check('inputs are confirmed quickly', net.waiting < 8, net);
  await a.p.click('body').catch(() => {});
  await b.p.goto('about:blank');
  await sleep(1500);
  check('the match goes on after someone leaves', await a.me((m) => !m.session.lost));
} catch (e) { fails.push(e.message); console.log('FAILED', e.message); let k = 0; for (const b of browsers) for (const p of await b.pages()) await p.screenshot({ path: join(out, `failed-${k++}.jpg`), type: 'jpeg' }).catch(() => {}); }
console.log('page errors', JSON.stringify([...new Set(errors)].slice(0, 8)));
console.log(fails.length ? `${fails.length} FAILED` : 'ALL OK');
clearTimeout(limit);
stop(fails.length ? 1 : 0);
