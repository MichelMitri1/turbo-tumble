/**
 * Windfall in a real browser. Parts are independent, so run them side by side; run `perf` alone.
 *   node tools/wf-check.mjs <menu|air|town|tour|build|recut|door|bots|pack|full|salvage|chest|fight|squad|winded|yard|levels|cursor|card|aim|sights|gear|drive|glide|moves|settings|ramps|perf> <outDir>     WF_URL (default http://localhost:5198)
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const part = process.argv[2] ?? 'menu', out = process.argv[3] ?? 'smoke-out/wf', url = process.env.WF_URL ?? 'http://localhost:5198';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, protocolTimeout: 30000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'], defaultViewport: { width: 1600, height: 900 } });
const limit = setTimeout(() => { console.log(part, 'TIMED OUT', errors); void b.close().finally(() => process.exit(1)); }, 50000);
const p = await b.newPage(), errors = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 900)));
p.on('framenavigated', (f) => f === p.mainFrame() && errors.push(`navigated ${f.url()}`));
const shot = (n) => p.screenshot({ path: join(out, `${n}.jpg`), type: 'jpeg', quality: 84 });
const me = (fn, arg) => p.evaluate(`(${fn})(window.__wf.match, window.__wf.match.me, ${JSON.stringify(arg ?? null)})`);
const put = (a) => me((m, q, a) => {
  const y = m.session.game.world.support(a.x, a.z, a.y ?? 60);
  Object.assign(q, { mode: 'ground', x: a.x, z: a.z, y, vx: 0, vy: 0, vz: 0, hp: 100, shield: 75, mats: [200, 200, 200], ammo: { light: 90, heavy: 120, shell: 20, long: 10, bomb: 2 } });
  q.items = [{ k: 'gun', id: 'drover', g: 2, mag: 30 }, { k: 'gun', id: 'gatepost', g: 3, mag: 5 }, { k: 'gun', id: 'heron', g: 4, mag: 1 }, { k: 'cure', id: 'flask', n: 2 }, null];
  m.input.yaw = a.yaw; m.input.pitch = a.pitch ?? -0.05; m.input.slot = a.slot; m.input.piece = 0;
}, a);
const hold = (k, on = true) => p.evaluate(([k, on]) => { const s = window.__wf.match.keys; if (on) s.add(k); else s.delete(k); }, [k, on]);
try {
  await p.goto(`${url}/windfall/${part === 'menu' ? '' : `?${part === 'yard' ? 'yard' : 'solo=1077'}${['squad', 'winded'].includes(part) ? '&squads' : ''}`}`, { waitUntil: 'domcontentloaded' });
  if (part === 'menu') { await p.waitForSelector('.wf-menu', { timeout: 30000 }); await sleep(900); await shot('menu'); }
  else { await p.waitForFunction(() => window.__wf?.match || /Could not/.test(document.querySelector('.wf-load')?.textContent ?? ''), { timeout: 24000 }); const bad = await p.evaluate(() => document.querySelector('.wf-load')?.textContent ?? ''); if (bad) throw new Error(bad); await sleep(1500); }
  if (part === 'air') {
    await me((m) => { m.session.game.time = 13; m.input.yaw = m.session.game.players[0].yaw; m.input.pitch = -0.55; }); await sleep(900); await shot('air-ferry');
    await p.evaluate(() => { const m = window.__wf.match; m.keys.add('Space'); setTimeout(() => m.keys.delete('Space'), 90); }); await sleep(1700); await shot('air-jump');
    await p.evaluate(() => { const m = window.__wf.match; m.keys.add('Space'); setTimeout(() => m.keys.delete('Space'), 90); }); await sleep(1300); await shot('air-high-kite');
    await me((m, q) => { Object.assign(q, { mode: 'dive', x: 60, y: 230, z: 130, vy: -20 }); m.input.yaw = 0; m.input.pitch = -0.5; });
    await sleep(800); await shot('air-dive');
    await me((m, q) => Object.assign(q, { mode: 'kite', y: 90, z: 60 }) && 0);
    await sleep(900); await shot('air-kite');
  }
  if (part === 'town') {
    await put({ x: 60, z: 22, yaw: 0, slot: 1 }); await sleep(1100); await shot('town-street');
    await me((m) => m.chartRoom(true)); await sleep(500); await shot('town-map');
  }
  if (part === 'tour') {
    // WF_SPOTS="name:x,z,yaw,pitch[,height[,clock]];..." flies the camera to each spot in turn; "name:@sheep" goes to a flock.
    for (const one of (process.env.WF_SPOTS ?? 'highrow:60,150,0,-0.1').split(';')) {
      const [n, v0] = one.split(':'), v = v0.startsWith('@') ? await me((m, q, k) => { const l = m.session.game.world.island.life.filter((o) => o.k === k), b = l[Math.floor(l.length * 0.7)]; return `${b.x},${b.z + 11},0,-0.12`; }, v0.slice(1)) : v0, [x, z, yaw, pitch = -0.06, up = 0, clock = 0] = v.split(',').map(Number);
      if (clock) await me((m, q, t) => { m.session.game.time = t; }, clock);
      await put({ x, z, yaw, pitch, slot: 1, y: 400 });
      if (up) await me((m, q, up) => { q.mode = 'kite'; q.y += up; q.vy = 0; }, up);
      await sleep(1000); await shot(`tour-${n}`);
    }
  }
  if (part === 'build') {
    await put({ x: -20, z: 90, yaw: 0.8, slot: 0, y: 90 }); await sleep(500);
    await hold('Mouse0'); await sleep(420); await shot('build-hook'); await hold('Mouse0', false);
    for (const n of [1, 3, 2]) { await me((m, q, n) => { m.input.piece = n; }, n); await hold('Mouse0'); await sleep(260); await hold('Mouse0', false); await sleep(90); }
    await me((m) => { m.input.yaw += 0.7; m.input.piece = 1; }); await sleep(500); await shot('build-pieces');
  }
  const ok = (name, yes, info = '') => { console.log(`${yes ? 'ok  ' : 'FAIL'} ${name}${info === '' ? '' : `  ${JSON.stringify(info)}`}`); if (!yes) process.exitCode = 1; };
  const tap = (k) => me((m, q, k) => { m.key(k); m.keys.delete(k); }, k);
  // Open, level ground, with the player two metres and a bit from the line a wall ahead would stand on.
  const meadow = () => me((m) => {
    const w = m.session.game.world, all = [...w.solids.values()];
    for (let i = 0; i < 4000; i++) {
      const x = Math.floor(((i * 0.7548776) % 1) * 300 - 150) * 4 + 2, z = Math.floor(((i * 0.5698402) % 1) * 300 - 150) * 4 + 3, y = w.support(x, z, 90);
      if (y < 3 || [[6, 0], [-6, 0], [0, 6], [0, -8], [6, -8], [-6, -8], [14, 0]].some(([a, b]) => Math.abs(w.support(x + a, z + b, 90) - y) > 0.3)) continue;
      if (!all.some((s) => s.x1 > x - 9 && s.x0 < x + 18 && s.z1 > z - 11 && s.z0 < z + 9)) return { x, z };
    }
    return null;
  });
  if (part === 'recut') {
    const lea = await meadow();
    // Put up a wall, saw a doorway by hand, walk through it, then try the ready-made cuts and a ramp.
    await put({ ...lea, yaw: 0, slot: 0, pitch: -0.05, y: 90 }); await sleep(600);
    const mine = () => me((m) => [...m.session.game.world.pieces.values()].filter((p) => p.owner === m.session.me).map((p) => ({ id: p.id, piece: p.piece, cut: p.cut, rise: p.rise, hp: Math.round(p.hp) })));
    await me((m) => { m.input.piece = 1; }); await sleep(120); await hold('Mouse0'); await sleep(150); await hold('Mouse0', false); await sleep(300);
    const w = (await mine())[0]; ok('a wall to work on', w?.piece === 'wall', w);
    const blocked = await me((m, q) => { const p = [...m.session.game.world.pieces.values()].find((p) => p.owner === 0), c = m.session.game.world; return { solid: !!c.blocker(p.x0 + 1.5, (p.z0 + p.z1) / 2, p.y0), view: c.ray(p.x0 + 1.5, p.y0 + 1, p.z1 + 1, 0, 0, -1, 3, false).t }; });
    ok('whole, it stops people and shots', blocked.solid && blocked.view < 1.2, blocked);
    await tap('KeyT'); await sleep(250);
    const lookAt = (u, v) => me((m, q, [u, v]) => { const p = m.session.game.world.solids.get(m.fit.id), x = p.x0 + u + 0.5, y = p.y0 + (v + 0.5) * (p.y1 - p.y0) / 3, z = (p.z0 + p.z1) / 2; for (let k = 0; k < 8; k++) { const c = Math.cos(m.input.yaw), s = Math.sin(m.input.yaw), ex = q.x + c * 0.55, ez = q.z - s * 0.55; m.input.yaw = Math.atan2(-(x - ex), -(z - ez)); m.input.pitch = Math.atan2(y - q.y - 1.75, Math.hypot(x - ex, z - ez)); } }, [u, v]);
    await lookAt(1, 1); await sleep(120); await hold('Mouse0'); await sleep(90); await shot('recut-1'); await lookAt(1, 0); await sleep(120); await hold('Mouse0', false); await sleep(60);
    ok('two panels marked in one stroke', (await me((m) => m.fit.cut)) === 34, await me((m) => m.fit.cut)); await shot('recut-2');
    await tap('KeyT'); await sleep(350); await shot('recut-3');
    ok('the doorway is sawn out', (await mine())[0].cut === 34, await mine());
    const probe = () => me((m) => { const p = [...m.session.game.world.pieces.values()].find((p) => p.owner === 0), c = m.session.game.world, z = (p.z0 + p.z1) / 2; return { door: !!c.blocker(p.x0 + 1.5, z, p.y0), beside: !!c.blocker(p.x0 + 3, z, p.y0), through: c.ray(p.x0 + 1.5, p.y0 + 1, p.z1 + 1, 0, 0, -1, 3, false).t, lintel: c.ray(p.x0 + 1.5, p.y0 + 2.7, p.z1 + 1, 0, 0, -1, 3, false).t }; });
    const shut = await probe(); ok('its door is shut and stops people and shots', shut.door && shut.beside && shut.through < 1.2 && shut.lintel < 1.2, shut);
    const z0 = await me((m, q) => { const p = [...m.session.game.world.pieces.values()].find((p) => p.owner === 0); q.x = p.x0 + 1.5; q.z = p.z1 + 1; m.input.yaw = 0; m.input.pitch = 0; return q.z; }); await sleep(150); await tap('KeyE'); await sleep(400);
    const open = await probe(); ok('once open, people and shots pass the doorway only', !open.door && open.beside && open.through === 3 && open.lintel < 1.2, open);
    await hold('KeyW'); await sleep(1200); await hold('KeyW', false); const z1 = await me((m, q) => q.z);
    ok('walked through', z0 - z1 > 3.5, [z0, z1]);
    await me((m) => { m.input.yaw = Math.PI; }); await sleep(300); await shot('recut-4');
    for (const [n, k] of [['window', 2], ['gateway', 4], ['breastwork', 5], ['stepped', 7]]) { await me((m, q, k) => { const p = [...m.session.game.world.pieces.values()].find((p) => p.owner === 0); m.session.order({ o: 'cut', id: p.id, cut: 0, rise: 0 }); q.z = p.z0 - 3; q.x = p.x0 + 2; m.input.yaw = Math.PI; m.input.pitch = -0.02; }, k); await sleep(90); await tap('KeyT'); await me((m, q, k) => { for (let i = 0; i < k; i++) m.ready(1); }, k); await sleep(120); if (k === 5) await shot('recut-ready'); await tap('KeyT'); await sleep(260); await me((m) => { m.input.yaw = Math.PI + 0.32; }); await sleep(160); await shot(`recut-${n}`); }
    await put({ x: lea.x + 12, z: lea.z, yaw: 0, slot: 0, pitch: -0.1, y: 90 }); await me((m) => { m.input.piece = 3; }); await sleep(250); await hold('Mouse0'); await sleep(130); await hold('Mouse0', false); await sleep(200);
    await tap('KeyT'); await sleep(80); await me((m) => m.ready(1)); await sleep(120); await shot('recut-ramp-0'); await tap('KeyR'); await sleep(150); await shot('recut-ramp-1');
    ok('chalk is drawn on the ramp', await me((m) => m.view.chalk.group.visible && m.view.chalk.flats.filter((q) => q.visible).length === 4), await me((m) => ({ fit: m.fit, at: m.view.chalk.flats[0].position.toArray(), scale: m.view.chalk.flats[0].scale.toArray(), state: m.view.chalk.flats.slice(0, 4).map((q) => q.material.uniforms.state.value) }))); await tap('KeyT'); await sleep(300); await shot('recut-ramp-2');
    const r = (await mine()).find((p) => p.piece === 'ramp'); ok('the ramp is cut and turned', r?.cut > 0 && r.rise === 1, r);
    ok('nobody else can recut it', !(await me((m) => { const g = m.session.game, p = [...g.world.pieces.values()][0], o = g.players[5], was = { ...o }; Object.assign(o, { mode: 'ground', x: p.x0, y: p.y0, z: p.z0 }); const y = g.order(o, { o: 'cut', id: p.id, cut: 1, rise: 0 }); Object.assign(o, was); return y; })));
    await me((m) => { const p = [...m.session.game.world.pieces.values()].find((q) => q.piece === 'ramp'); m.session.order({ o: 'cut', id: p.id, cut: 15, rise: 0 }); }); await sleep(200); ok('sawing all of it takes it down', !(await mine()).some((p) => p.piece === 'ramp'));
  }
  if (part === 'door') {
    // Doorways get doors: shut, they stop people and shots; E swings them away from you; opponents cannot use them.
    const lea = await meadow(); await put({ ...lea, yaw: 0, slot: 0, pitch: -0.05, y: 90 }); await sleep(500);
    for (const [k, mat] of [[1, 0], [4, 1], [1, 2]]) {
      const x = lea.x + mat * 8; await put({ x, z: lea.z, yaw: 0, slot: 0, pitch: -0.05, y: 90 }); await me((m, q, mat) => { m.input.piece = 1; m.input.mat = mat; }, mat); await sleep(150); await hold('Mouse0'); await sleep(120); await hold('Mouse0', false); await sleep(200);
      const id = await me((m) => [...m.session.game.world.pieces.values()].at(-1).id);
      await me((m, q, [id, k]) => { m.input.piece = 0; m.session.order({ o: 'cut', id, cut: [0, 34, 0, 0, 102][k], rise: 0 }); }, [id, k]); await sleep(500);
      const state = () => me((m, q, id) => { const w = m.session.game.world, p = w.solids.get(id), x = p.x0 + (p.cut === 34 ? 1.5 : 2), z = (p.z0 + p.z1) / 2; return { doors: p.doors, blocked: !!w.blocker(x, z, p.y0), shot: +w.ray(x, p.y0 + 1, z + 1, 0, 0, -1, 3, false).t.toFixed(2) }; }, id);
      await me((m, q, id) => { const p = m.session.game.world.solids.get(id); q.x = p.x0 + (p.cut === 34 ? 1.5 : 2); q.z = p.z1 + 1.5; m.input.yaw = 0; }, id); await sleep(250); await shot(`door-${mat}-shut`);
      const a = await state(); ok(`a door hangs shut (${['timber', 'brick', 'copper'][mat]})`, a.doors[0] === 0 && a.blocked && a.shot < 1.2, a);
      ok('and says so', /Open the door/.test(await p.$eval('.wf-prompt', (e) => e.textContent)));
      if (!mat) ok('an opponent cannot open it', await me((m, q, id) => { const g = m.session.game, p = g.world.solids.get(id), o = g.players[7], was = { ...o }; Object.assign(o, { mode: 'ground', x: q.x, y: q.y, z: p.z0 - 1 }); const r = g.reach(o); Object.assign(o, was); return !r || !('door' in r); }, id));
      await tap('KeyE'); await sleep(120); await shot(`door-${mat}-mid`); await sleep(600); await shot(`door-${mat}-open`); const b = await state(); ok('E opens it, away from you', b.doors[0] === -1 && !b.blocked && b.shot === 3, b);
      await me((m, q, id) => { q.z = m.session.game.world.solids.get(id).z0 + 0.1; }, id); await sleep(120); await tap('KeyE'); await sleep(200); ok('it will not shut on you', (await state()).doors[0] === -1);
      await hold('KeyW'); await sleep(420); await hold('KeyW', false); await sleep(120); await tap('KeyE'); await sleep(500); const c = await state(); ok('shut again from the far side', c.doors[0] === 0 && c.blocked, c);
    }
    await me((m, q) => { q.x -= 6; q.z += 9; m.input.yaw = -0.2; }); await sleep(400); await shot('door-row');
  }
  if (part === 'bots') {
    // A capable bot under fire: it throws up a wall, saws a slit in the line to you, and later saws its way out.
    const lea = await meadow();
    const seen = await me((m, q, lea) => {
      const g = m.session.game, b = g.players[9], y = g.world.support(lea.x, lea.z, 90), log = [];
      for (const o of g.players) if (o !== q && o !== b) o.mode = 'out';
      Object.assign(q, { mode: 'ground', x: lea.x, z: lea.z + 7, y, hp: 100, shield: 100, vx: 0, vz: 0 });
      Object.assign(b, { mode: 'ground', x: lea.x + 0.7, z: lea.z - 9, y, hp: 100, shield: 100, vx: 0, vz: 0, mats: [200, 0, 0], ammo: { ...b.ammo, heavy: 200 } }); b.items[0] = { k: 'gun', id: 'drover', g: 1, mag: 30 }; b.bot.skill = 0.9; b.yaw = b.input.yaw = Math.PI; b.bot.kind = 'none';
      window.__log = log; const h = m.handle.bind(m); m.handle = (e) => { if ((e.e === 'build' && e.piece.owner === 9) || (e.e === 'cut' && e.p === 9) || (e.e === 'door' && e.p === 9)) log.push([e.e, +g.time.toFixed(2), e.cut ?? 0]); if (e.e === 'hit' && e.by === 9 && e.p === q.idx && log.some((l) => l[0] === 'cut')) window.__back = (window.__back ?? 0) + 1; h(e); };
      window.__sting = setInterval(() => { q.hp = q.shield = 100; b.hp = 100; b.shield = 100; if (!log.length) { b.hurtAt = g.time; b.hurtBy = 0; } q.x = lea.x; q.z = lea.z + 7; m.input.yaw = 0; m.input.pitch = -0.02; }, 30);
      return b.name;
    }, lea);
    for (let i = 0; i < 60 && !(await p.evaluate(() => window.__log.some((l) => l[0] === 'cut'))); i++) await sleep(150);
    await sleep(500); await shot('bots-slit');
    const log = await p.evaluate(() => window.__log), first = log.find((l) => l[0] === 'cut'), wall = log.find((l) => l[0] === 'build');
    ok('it built a wall, then sawed a slit in it', !!wall && !!first && first[1] - wall[1] < 1.6, log);
    // It sidesteps behind the slit, so give it a moment: what counts is that its shots reach you.
    for (let i = 0; i < 16 && !(await p.evaluate(() => window.__back)); i++) await sleep(150);
    ok('and shoots back through it', await p.evaluate(() => window.__back > 0), await p.evaluate(() => window.__back ?? 0));
    // Now nobody to fight and somewhere to be, straight through its own wall.
    await me((m, q) => { clearInterval(window.__sting); const g = m.session.game, b = g.players[9], w = [...g.world.pieces.values()].find((p) => p.owner === 9); q.x += 200; g.world.recut(w.id, 0, 0); m.view.recut(w, false); window.__log.length = 0; Object.assign(b, { x: (w.x0 + w.x1) / 2, z: w.z0 - 0.9, y: w.y0, vx: 0, vz: 0, hurtAt: -99 }); Object.assign(b.bot, { foe: -1, raised: 0, hold: 0, kind: 'zone', stuck: 0, smash: 0 }); g.squall.tx = w.x0 + 2; g.squall.tz = w.z1 + 60; g.squall.tr = 5; g.squall.closing = true; b.bot.gx = w.x0 + 2; b.bot.gz = w.z1 + 60; window.__w = w; });
    let through = false; for (let i = 0; i < 50 && !through; i++) { await sleep(150); through = await me((m) => m.session.game.players[9].z > window.__w.z1 + 0.6); }
    ok('shut in by its own wall, it saws a way out and walks through', through && (await p.evaluate(() => window.__log.some((l) => l[0] === 'cut') && window.__log.some((l) => l[0] === 'door'))), await p.evaluate(() => window.__log));
  }
  if (part === 'pack') {
    await put({ ...(await meadow()), yaw: 0.3, slot: 1, pitch: -0.12, y: 90 }); await sleep(500); await tap('Tab'); await sleep(350); await shot('pack-1');
    const mid = (c) => p.evaluate((c) => { const r = document.querySelector(`[data-cell="${c}"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, c), items = () => me((m, q) => q.items.map((i) => i && (i.k === 'cure' ? `${i.id}x${i.n}` : i.id))), near = () => me((m, q) => [...m.session.game.drops.values()].filter((d) => Math.hypot(d.x - q.x, d.z - q.z) < 2.5).map((d) => `${d.loot.id}${d.loot.n ? `x${d.loot.n}` : ''}`));
    const pull = async (c, to, snap) => { const [x, y] = await mid(c); await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 12, y + 8); await p.mouse.move(...to, { steps: 4 }); if (snap) await shot(snap); await p.mouse.up(); await sleep(160); };
    ok('starts as given', (await items()).join() === 'drover,gatepost,heron,flaskx2,', await items());
    await pull('item0', await mid('item2'), 'pack-2'); ok('dragging swaps two places', (await items()).join() === 'heron,gatepost,drover,flaskx2,', await items());
    await pull('item1', await mid('item4')); ok('and moves to an empty one', (await items()).join() === 'heron,,drover,flaskx2,gatepost', await items());
    const was = await near(); await pull('item2', [60, 450], 'pack-3'); ok('dragging off the edge drops a gun', (await items()).join() === 'heron,,,flaskx2,gatepost' && (await near()).includes('drover'), { was, now: await near() });
    await p.click('[data-cell=mat1]'); await sleep(60); await p.evaluate(() => { const r = document.querySelector('.wf-amount input'); r.value = 120; r.dispatchEvent(new Event('input', { bubbles: true })); }); await shot('pack-4'); await p.click('[data-a=drop]'); await sleep(700);
    ok('120 brick dropped, and not picked straight up', (await me((m, q) => q.mats[1])) === 80 && (await near()).includes('1x120'), [await me((m, q) => q.mats), await near()]);
    await p.click('[data-cell=ammo-heavy]'); await sleep(60); await p.click('[data-a=half]'); await p.click('[data-a=drop]'); await sleep(200); ok('half the heavy rounds dropped', (await me((m, q) => q.ammo.heavy)) === 60, await near());
    await p.click('[data-cell=item3]'); await sleep(60); await p.evaluate(() => { const r = document.querySelector('.wf-amount input'); r.value = 1; r.dispatchEvent(new Event('input', { bubbles: true })); }); await p.click('[data-a=drop]'); await sleep(200); ok('a stack can be split', (await items())[3] === 'flaskx1' && (await near()).includes('flaskx1'), await near());
    await me((m, q) => { q.kit = [3, 1, 0, 0]; }); await sleep(120); await p.click('[data-cell=kit0]'); await sleep(80); await shot('pack-kit'); await p.click('[data-a=drop]'); await sleep(200); ok('a contraption can be handed over', (await me((m, q) => q.kit.join())) === '2,1,0,0' && (await near()).includes('0x1'), [await me((m, q) => q.kit), await near()]);
    await tap('Tab'); await sleep(900); await shot('pack-5');
    await me((m, q) => { q.z += 6; }); await sleep(700); await me((m, q) => { const d = [...m.session.game.drops.values()].find((d) => d.loot.k === 'mat' && d.loot.n === 120); q.x = d.x; q.z = d.z; }); await sleep(300); ok('come back and it is yours again', (await me((m, q) => q.mats[1])) === 200, await me((m, q) => q.mats));
  }
  if (part === 'full') {
    await p.evaluate(() => document.body.addEventListener('keydown', () => 0)); await p.keyboard.press('F11'); await sleep(700);
    ok('F11 fills the screen', await p.evaluate(() => !!document.fullscreenElement), await p.evaluate(() => [innerWidth, innerHeight, document.querySelector('canvas').clientWidth])); await shot('full-1');
    await p.keyboard.press('F11'); await sleep(500); ok('and again leaves it', await p.evaluate(() => !document.fullscreenElement));
    await p.mouse.click(700, 500); await sleep(400); const had = await p.evaluate(() => !!document.pointerLockElement); await p.evaluate(() => document.exitPointerLock()); await sleep(400); await shot('full-2');
    ok('letting go of the mouse offers the way out', had && !!(await p.$('.wf-pause')), had);
    if (await p.$('.wf-pause')) { await p.evaluate(() => [...document.querySelectorAll('.wf-pause button')].find((q) => /fullscreen/i.test(q.textContent)).click()); await sleep(500); ok('the pause panel has fullscreen too', (await p.$$eval('.wf-pause button', (l) => l.map((q) => q.textContent))).some((t) => /fullscreen/i.test(t)), await p.$$eval('.wf-pause button', (l) => l.map((q) => q.textContent))); await p.click('.wf-pause [data-a=on]'); await sleep(300); ok('keep playing closes it', !(await p.$('.wf-pause'))); }
  }
  if (part === 'salvage') {
    // Strike a tree, then a house wall: the first hit is plain, the next ones follow the seam. Then a wall of our own.
    const aimSeam = () => me((m, q) => { const s = q.seam; if (!s) return false; for (let k = 0; k < 12; k++) { const yaw = m.input.yaw, x = q.x + Math.cos(yaw) * 0.55, z = q.z - Math.sin(yaw) * 0.55; m.input.yaw = Math.atan2(-(s.x - x), -(s.z - z)); m.input.pitch = Math.atan2(s.y - q.y - 1.75, Math.hypot(s.x - x, s.z - z)); } return true; });
    const face = (kind) => me((m, q, kind) => {
      const w = m.session.game.world, all = [...w.solids.values()];
      const s = kind === 'tree' ? all.find((o) => o.kind === 'tree' && Math.hypot(o.x0 + 150, o.z0 - 300) < 90 && Math.abs(w.support(o.x0, o.z0 + 2, 60) - o.y0 - 0.5) < 0.4) : all.find((o) => { if (o.kind !== 'wall' || o.ax !== 3 || !o.fb || o.fa || o.x1 - o.x0 < 2.5 || o.y1 - o.y0 < 2.5 || Math.hypot(o.x0 + 235, o.z0 - 265) > 75) return false; const x = (o.x0 + o.x1) / 2 - 0.45, z = o.z1 + 1.35, y = w.support(x, z, o.y0 + 0.6); return Math.abs(y - o.y0) < 0.8 && !w.blocker(x, z, y) && w.ray(x, y + 1.6, z, 0, 0, 1, 4, true).t > 3.9; });
      const x = (s.x0 + s.x1) / 2 - 0.45, z = s.z1 + 1.35;
      Object.assign(q, { mode: 'ground', x, z, y: w.support(x, z, 60), vx: 0, vy: 0, vz: 0, hp: 100, shield: 75, mats: [40, 40, 40], slot: 0, seam: null, streak: 0 });
      m.input.slot = 0; m.input.piece = 0; m.input.yaw = 0; m.input.pitch = -0.12; return { id: s.id, kind: s.kind, hp: s.hp, mat: s.mat };
    }, kind);
    for (const kind of ['tree', 'wall']) {
      console.log(kind, JSON.stringify(await face(kind))); await sleep(900);
      await hold('Mouse0'); await sleep(130); await hold('Mouse0', false); await sleep(330); await shot(`salvage-${kind}-1`);
      for (let k = 2; k < 5; k++) { await aimSeam(); await sleep(260); await aimSeam(); await hold('Mouse0'); await sleep(110); await hold('Mouse0', false); await sleep(150); await shot(`salvage-${kind}-${k}`); await sleep(180); console.log(' strike', k, await me((m, q) => ({ mats: q.mats, streak: q.streak, plate: document.querySelector('.wf-solid').hidden ? 'hidden' : document.querySelector('.wf-solid').innerText.replace(/\n/g, ' ') }))); }
    }
  }
  if (part === 'chest') {
    await me((m, q) => {
      const g = m.session.game, w = g.world, i = g.chests.findIndex((c) => !c.open && Math.abs(w.support(c.x, c.z + 1.5, c.y + 0.4) - c.y) < 0.3 && !w.blocker(c.x, c.z + 1.4, c.y) && w.ray(c.x + 0.4, c.y + 1.6, c.z + 1.5, 0, 0, 1, 5, true).t >= 4.5), c = g.chests[i];
      Object.assign(q, { mode: 'ground', x: c.x - 0.2, y: c.y, z: c.z + 1.45, vx: 0, vy: 0, vz: 0, hp: 100 }); m.input.slot = 0; m.input.yaw = 0; m.input.pitch = -0.30; window.__chest = i;
    });
    await sleep(1200); await shot('chest-0');
    await me((m) => { m.taps |= window.__wf.BIT.use; });
    for (const [n, t] of [[1, 210], [2, 170], [3, 90], [4, 110], [5, 260], [6, 900]]) { await sleep(t); await shot(`chest-${n}`); }
    console.log('chest', await me((m) => ({ open: m.session.game.chests[window.__chest].open, flights: m.view.flights.size })));
  }
  if (part === 'fight') {
    const field = await meadow(); await put({ x: field.x, z: field.z, yaw: 0.8, slot: 1, y: 90 });
    // Hold the crosshair on the target from the camera's own line (beside the head), with the target standing still.
    await me((m, q) => {
      const e = m.session.game.players[5];
      e.bot = null; e.input.bits = 0; e.input.mx = e.input.mz = 0;
      Object.assign(e, { mode: 'ground', x: q.x - Math.sin(0.8) * 8, z: q.z - Math.cos(0.8) * 8, vx: 0, vy: 0, vz: 0, hp: 100, shield: 100 });
      e.y = m.session.game.world.support(e.x, e.z, 60);
      window.__aim = setInterval(() => { for (let k = 0; k < 4; k++) { const yaw = m.input.yaw, x = q.x + Math.cos(yaw) * 0.55, z = q.z - Math.sin(yaw) * 0.55; m.input.yaw = Math.atan2(-(e.x - x), -(e.z - z)); m.input.pitch = Math.atan2(e.y + 1.1 - q.y - 1.75, Math.hypot(e.x - x, e.z - z)); } }, 8);
    });
    await sleep(500); await hold('Mouse2'); await sleep(300); await shot('fight-aim'); await hold('Mouse0'); await sleep(420); await shot('fight');
    const foe = await me((m) => { const e = m.session.game.players[5]; return { hp: e.hp, shield: e.shield, mode: e.mode }; });
    ok('aimed shots land on the target', foe.shield < 100 || foe.mode !== 'ground', foe);
  }
  if (part === 'squad') {
    // Three mates beside us, a marker ahead; then we are knocked out and the camera must move to a mate.
    await put({ x: 60, z: 40, yaw: 0, slot: 1 });
    await me((m, q) => { for (let i = 1; i < 4; i++) { const e = m.session.game.players[i]; e.bot = null; e.input.bits = 0; e.input.mx = e.input.mz = 0; Object.assign(e, { mode: 'ground', x: q.x - 5 + i * 2.6, z: q.z - 7 - i * 2, vx: 0, vy: 0, vz: 0, hp: 100 - i * 22, shield: i * 25 }); e.y = m.session.game.world.support(e.x, e.z, 60); } m.hud.onMark({ x: 60, z: -120 }); });
    await sleep(900); await shot('squad');
    await me((m, q) => m.session.game.damage(q, 500, 20, 'drover', [q.x, q.y, q.z]));
    await sleep(700); await shot('squad-watching');
    console.log('squad', await me((m, q) => ({ mode: q.mode, watch: m.watch, ended: !!m.ended })));
    await me((m) => { for (let i = 1; i < 4; i++) { const e = m.session.game.players[i]; m.session.game.damage(e, 500, 20, 'drover', [e.x, e.y, e.z]); } });
    await sleep(500); await shot('squad-end');
    console.log('end', await p.evaluate(() => document.querySelector('.wf-end')?.textContent));
  }
  if (part === 'yard') {
    await sleep(700); await shot('yard'); ok('the yard opens with targets ahead', await me((m) => m.session.game.alive === 10 && !!m.session.yard));
    await p.mouse.click(700, 450); await sleep(400);
    // Someone whose speed is half as high again as suits them: every quick turn swings past, then is put right.
    const tally = await p.evaluate(`(async () => { const m = window.__wf.match, g = m.session.game, cam = window.__wf.camera, V = cam.position.constructor, v = new V(), frame = () => new Promise((r) => requestAnimationFrame(r));
      const need = (i, k = 1.15) => { const q = m.crowd.actors.get(i); if (q) { q.bones.Head.getWorldPosition(v); v.y -= 0.28; } else { const t = g.players[i]; v.set(t.x, t.y + k, t.z); } const d = v.sub(cam.position); return [Math.atan2(-d.x, -d.z) - m.eye.side - m.input.yaw, Math.atan2(d.y, Math.hypot(d.x, d.z)) - m.eye.up - m.input.pitch].map((a) => Math.atan2(Math.sin(a), Math.cos(a))); };
      const turn = async (i, part, secs) => { const [y, p] = need(i), y0 = m.input.yaw, p0 = m.input.pitch, t0 = performance.now(); for (;;) { const k = Math.min(1, (performance.now() - t0) / 1000 / secs), e = 10 * k ** 3 - 15 * k ** 4 + 6 * k ** 5; m.input.yaw = y0 + y * part * e; m.input.pitch = p0 + p * e; await frame(); if (k >= 1) return; } };
      const still = [0, 0]; for (const i of [4, 1, 5, 2, 4, 1, 5, 2, 4, 1, 5, 2, 4, 1, 5, 2, 4]) { if (g.players[i].down) continue; await turn(i, 1.4, 0.2); for (let k = 0; k < 4; k++) await frame(); await turn(i, 0.95, 0.14); await frame(); await turn(i, 1, 0.09); await frame(); const n0 = m.session.yard.tally.on; m.keys.add('Mouse0'); await new Promise((r) => setTimeout(r, 70)); m.keys.delete('Mouse0'); for (let k = 0; k < 14; k++) await frame(); if (i === 1 || i === 4) { still[0]++; if (m.session.yard.tally.on > n0) still[1]++; } }
      return { still, ...m.session.yard.tally, advice: m.session.yard.hand.advice('look'), found: m.session.yard.hand.found.look.map((x) => +x.toFixed(2)) }; })()`);
    ok('shots are counted and land', tally.shots >= 10 && tally.still[0] > 4 && tally.still[1] >= tally.still[0] - 1, tally); await shot('yard-advice');
    const text = await p.$eval('.wf-yard', (e) => e.textContent), was = await p.evaluate(() => JSON.parse(localStorage.getItem('wf:set') ?? '{}').look ?? 1); ok('it notices the swing past', /swing past/.test(text), text);
    await tap('KeyU'); await sleep(250); const now = await p.evaluate(() => JSON.parse(localStorage.getItem('wf:set') ?? '{}').look); ok('U sets the speed it suggests', now < was * 0.85 && now > was * 0.6, [was, now]);
    await sleep(500); await shot('yard-set');
  }
  if (part === 'winded') {
    const lea = await meadow(), g = (f, a) => me(f, a);
    await g((m) => { for (const o of m.session.game.players) if (o.idx > 3) { o.bot = null; if (o.idx < 96) o.mode = 'out'; else { Object.assign(o, { mode: 'ground', x: -700 + o.idx, z: 300, vx: 0, vy: 0, vz: 0 }); o.y = m.session.game.world.support(o.x, o.z, 200); o.input = { ...o.input, bits: 0, mx: 0, mz: 0 }; } } });
    await put({ x: lea.x, z: lea.z, yaw: 0, slot: 1, y: 90 });
    await g((m, q) => { [[-0.8, -1.5], [30, -34], [-3.4, -5]].forEach(([dx, dz], i) => { const e = m.session.game.players[i + 1]; e.bot = null; e.input = { ...e.input, bits: 0, mx: 0, mz: 0, yaw: 2.4 }; Object.assign(e, { mode: 'ground', x: q.x + dx, z: q.z + dz, vx: 0, vy: 0, vz: 0, yaw: 2.4, hp: 100, shield: 40 }); e.y = m.session.game.world.support(e.x, e.z, 90); }); });
    await sleep(700);
    await g((m) => { const G = m.session.game, e = G.players[1], f = G.players[2]; G.damage(e, 500, 97, 'drover', [e.x, e.y + 1, e.z]); G.damage(f, 500, 97, 'drover', [f.x, f.y + 1, f.z]); });
    await sleep(1300); await shot('winded-mate');
    ok('a mate goes down, not out', await g((m) => m.session.game.players[1].down && m.session.game.players[1].mode === 'ground'));
    ok('E offers to help them', /Help .* up/.test(await p.$eval('.wf-prompt', (e) => e.textContent)), await p.$eval('.wf-prompt', (e) => e.textContent));
    ok('their row and tags say so', await p.evaluate(() => document.querySelectorAll('.wf-mates .down').length === 2 && document.querySelectorAll('.wf-tags .down').length === 2));
    await tap('KeyE'); await sleep(2600); await shot('winded-helping');
    ok('we kneel by them, with the bar running', await g((m, q) => q.helps === 1 && q.crouch), await p.$eval('.wf-prompt', (e) => e.textContent));
    await sleep(1700); await shot('winded-rising'); await sleep(1100); await shot('winded-up');
    ok('and they are back up', await g((m, q) => !m.session.game.players[1].down && q.helps < 0), await g((m) => m.session.game.players[1].hp));
    await g((m) => { m.input.yaw = Math.PI; }); await sleep(500); await shot('winded-behind');
    ok('one behind you is pinned to the edge', await p.evaluate(() => [...document.querySelectorAll('.wf-tags .down')].some((e) => !e.hidden && e.getBoundingClientRect().width > 0)));
    // Now ourselves, with a mate coming over.
    await g((m, q) => { m.input.yaw = 0.5; m.input.pitch = -0.1; m.session.game.damage(q, 500, 97, 'drover', [q.x, q.y + 1, q.z]); });
    await sleep(900); await shot('winded-me'); ok('we are winded', await g((m, q) => q.down) && await p.$eval('.wf-low', (e) => !e.hidden), await p.$eval('.wf-low', (e) => `${e.dataset.left} ${e.textContent}`));
    const from = await g((m, q) => [q.x, q.z]); await hold('KeyW'); await sleep(1200); await shot('winded-crawl'); await hold('KeyW', false);
    const to = await g((m, q) => [q.x, q.z]), went = Math.hypot(to[0] - from[0], to[1] - from[1]); ok('we can crawl, slowly', went > 1 && went < 2.4, went);
    await tap('KeyG'); await tap('Tab'); await sleep(200); ok('no building and no pack from down here', await g((m, q) => !m.bag.open && !q.piece));
    await g((m, q) => { const e = m.session.game.players[1]; Object.assign(e, { x: q.x + 1, z: q.z - 0.4, vx: 0, vz: 0 }); e.y = q.y; e.input = { ...e.input, bits: 64 }; });
    await sleep(2200); await shot('winded-helped'); ok('the panel names who is helping', /getting you up/.test(await p.$eval('.wf-low', (e) => e.textContent)), await p.$eval('.wf-low p', (e) => e.textContent));
    await sleep(3400); await shot('winded-me-up'); ok('we are up again, and can shoot', await g((m, q) => !q.down && q.hp > 20) && await p.$eval('.wf-low', (e) => e.hidden));
    await g((m, q) => { m.session.game.damage(q, 500, 97, 'drover', [q.x, q.y + 1, q.z]); }); await sleep(500); await tap('KeyX'); await sleep(700);
    ok('X lets go, and we watch a mate', await g((m, q) => q.mode === 'out' && !m.ended && m.watch >= 0), await g((m) => m.watch)); await shot('winded-gone');
  }
  // Clear the field of everyone but us and whoever is named, so nothing interferes.
  const alone = (...keep) => me((m, q, keep) => { for (const o of m.session.game.players) if (o !== q && !keep.includes(o.idx)) { o.bot = null; if (o.idx === 99) { const w = m.session.game.world; Object.assign(o, { mode: 'ground', x: -700, z: 300, vx: 0, vy: 0, vz: 0 }); o.y = w.support(o.x, o.z, 200); o.input = { ...o.input, bits: 0, mx: 0, mz: 0 }; } else o.mode = 'out'; } }, keep);
  const lock = async () => { await p.mouse.click(700, 450); for (let i = 0; i < 20 && !(await p.evaluate(() => !!document.pointerLockElement)); i++) await sleep(60); await sleep(120); return p.evaluate(() => !!document.pointerLockElement); };
  if (part === 'aim') {
    // Real mouse events against someone running across, while we strafe: whoever is in the crosshair as the button goes down is hit.
    const lea = await meadow(); await alone(5); await put({ ...lea, yaw: 0, slot: 1, pitch: 0, y: 90 }); ok('the mouse is caught', await lock());
    const turn = await me((m) => { const y = m.input.yaw, at = m.input.pitch; dispatchEvent(new MouseEvent('mousemove', { movementX: 40, movementY: 0 })); const a = m.input.yaw - y; dispatchEvent(new MouseEvent('mousemove', { movementX: 5000, movementY: 0 })); const b = m.input.yaw - y - a; dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: 30 })); return { a, wild: b, down: m.input.pitch - at, fov: m.eye.fov }; });
    ok('the mouse turns you, and one wild report does not', turn.a < -0.04 && turn.a > -0.1 && Math.abs(turn.wild) < 1e-9 && turn.down < 0, turn);
    const res = await p.evaluate(() => new Promise((done) => {
      const m = window.__wf.match, q = m.me, g = m.session.game, e = g.players[5], cam = window.__wf.camera, home = { x: q.x, z: q.z }, tally = { shots: 0, heads: 0, bodies: 0, off: 0 };
      e.bot = null; Object.assign(e, { mode: 'ground', x: q.x - 5, z: q.z - 16, vx: 0, vy: 0, vz: 0, hp: 100, shield: 100 }); e.y = g.world.support(e.x, e.z, 90);
      q.items[0] = { k: 'gun', id: 'latch', g: 2, mag: 14 }; m.input.slot = 1;
      const h = m.handle.bind(m); m.handle = (v) => { if (v.e === 'hit' && v.p === 5) { if (v.head) tally.heads++; else tally.bodies++; } h(v); };
      const t0 = performance.now(), V = cam.position.constructor, mark = new V();
      let next = 900, pick = 0;
      const frame = m.frame.bind(m);
      m.frame = (dt) => {
        const t = performance.now() - t0, way = Math.sin(t / 620) > 0 ? 1 : -1;
        e.hp = e.shield = 100; q.hp = 100; q.items[0].mag = 14; q.bloom = 0; q.reload = 0;
        e.input = { ...e.input, seq: e.input.seq + 1, mx: 0, mz: 1, bits: 2, yaw: way > 0 ? -Math.PI / 2 : Math.PI / 2, pitch: 0, piece: 0, slot: 0 };
        m.keys.delete('KeyA'); m.keys.delete('KeyD'); m.keys.add(Math.sin(t / 470) > 0 ? 'KeyA' : 'KeyD'); m.keys.add('Mouse2');
        // Put the crosshair on the head as drawn, the way a perfect hand would; then look at the picture before pressing.
        const a = m.crowd.actors.get(5), bone = a && a.bones.Head;
        if (bone && t > 500) {
          bone.getWorldPosition(mark); mark.y += 0.09; const d = mark.clone().sub(cam.position), yaw = Math.atan2(-d.x, -d.z), pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
          m.input.yaw = yaw - m.eye.side; m.input.pitch = pitch - m.eye.up;
        }
        frame(dt);
        if (t > next) {
          next = t + 330 + (pick++ * 0.618 % 1) * 40;
          bone.getWorldPosition(mark); mark.y += 0.09; const s = mark.project(cam), px = Math.hypot(s.x * innerWidth / 2, s.y * innerHeight / 2);
          // Only judge clicks made with the crosshair on the head itself.
          const size = 0.105 / (Math.tan(cam.fov * Math.PI / 360) * 16) * innerHeight / 2;
          if (px < size * 0.6) { tally.shots++; dispatchEvent(new MouseEvent('mousedown', { button: 0 })); dispatchEvent(new MouseEvent('mouseup', { button: 0 })); } else tally.off++;
        }
        if (t > 9500) { m.frame = frame; done(tally); }
      };
    }));
    ok('running heads, clicked while strafing, are head hits', res.shots >= 12 && res.heads / res.shots >= 0.95, res);
    await shot('aim-strafe');
  }
  if (part === 'sights') {
    const lea = await meadow(); await alone(5); await put({ ...lea, yaw: 0, slot: 1, pitch: -0.02, y: 90 }); await lock();
    await me((m, q) => { const g = m.session.game, e = g.players[5]; e.bot = null; e.input = { ...e.input, bits: 0, mx: 0, mz: 0, yaw: Math.PI }; Object.assign(e, { mode: 'ground', x: q.x + 0.55, z: q.z - 14, vx: 0, vy: 0, vz: 0, hp: 100, shield: 100 }); e.y = g.world.support(e.x, e.z, 90); });
    const guns = ['drover', 'magpie', 'gatepost', 'latch', 'heron', 'kettle'];
    for (const n of guns) {
      await me((m, q, n) => { q.items[0] = { k: 'gun', id: n, g: 3, mag: 30 }; m.input.slot = 1; q.reload = 0; q.cool = 0; q.bloom = 0; }, n); await sleep(520); await shot(`sights-${n}-hip`);
      await hold('Mouse2'); await sleep(420); await shot(`sights-${n}-aim`);
      if (n === 'drover') {
        ok('the crosshair warms over an enemy', await p.evaluate(() => document.querySelector('.wf-cross').classList.contains('warm')));
        const at = await me((m) => ({ up: m.eye.up, pitch: m.input.pitch, yaw: m.input.yaw })); await hold('Mouse0'); let top = 0; for (let i = 0; i < 9; i++) { await sleep(80); top = Math.max(top, await me((m) => m.eye.up)); if (i === 3) await shot('sights-burst'); } await hold('Mouse0', false); await sleep(900);
        const end = await me((m) => ({ up: m.eye.up, side: m.eye.side, pitch: m.input.pitch, yaw: m.input.yaw })); ok('recoil lifts the aim, then settles back where it was', top > 0.008 && top < 0.08 && Math.abs(end.up) < 0.001 && end.pitch === at.pitch && end.yaw === at.yaw, { top, end });
        const pull = await me((m) => { m.eye.kick({ kick: [0.03, 0] }, false); const was = m.input.pitch; dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: 6 })); return m.input.pitch - was; }); ok('pulling down takes the kick back first', Math.abs(pull) < 1e-9, pull); await sleep(300);
      }
      if (n === 'heron') ok('the long rifle has its scope, and your head is out of the way', await me((m) => !document.querySelector('.wf-scope').hidden && !m.crowd.actors.get(0).rig.visible));
      await hold('Mouse2', false); await sleep(120);
    }
    await me((m, q) => { q.items[0] = { k: 'gun', id: 'drover', g: 3, mag: 3 }; q.ammo.heavy = 90; }); await sleep(400); await tap('KeyR');
    for (const t of [1, 2, 3, 4]) { await sleep(380); await shot(`sights-reload-${t}`); }
  }
  if (part === 'gear') {
    const lea = await meadow(); await alone(5); await put({ ...lea, yaw: 0, slot: 0, pitch: -0.35, y: 90 }); await sleep(300);
    await me((m, q) => { q.kit = [2, 1, 1, 1]; }); await tap('KeyH'); await sleep(350); await shot('gear-hold');
    ok('H brings out a contraption and shows where it goes', await me((m) => m.input.piece === 5 && m.gearAt === 0 && m.view.gearGhost.group.visible), await me((m) => [m.input.piece, m.gearAt]));
    const lay = async (dx) => { await hold('Mouse0'); await sleep(130); await hold('Mouse0', false); await sleep(120); await me((m, q, dx) => { q.x += dx; }, dx); await sleep(230); };
    await lay(3.2); ok('a plate is set down', (await me((m) => [...m.session.game.world.gadgets.values()].filter((g) => g.owner === 0).length)) === 1); await tap('KeyG'); await lay(3.2); await tap('KeyG'); await lay(3.2); await tap('KeyG'); await lay(0);
    const all = await me((m) => [...m.session.game.world.gadgets.values()].filter((g) => g.owner === 0).map((g) => ({ kind: g.kind, x: g.x, z: g.z, y: g.y }))); ok('all four kinds set down', new Set(all.map((g) => g.kind)).size === 4, all.map((g) => g.kind));
    await me((m, q, x) => { m.input.piece = 0; q.x = x; q.z += 3.5; m.input.pitch = -0.22; }, lea.x + 5); await sleep(500); await shot('gear-row');
    // Someone walks onto the plate.
    const plate = all.find((g) => g.kind === 0);
    await me((m, q, g) => { const e = m.session.game.players[5]; Object.assign(e, { mode: 'ground', x: g.x, z: g.z, y: g.y, vx: 0, vy: 0, vz: 0, hp: 100, shield: 100 }); e.input = { ...e.input, bits: 0, mx: 0, mz: 0 }; e.bot = null; }, plate); await sleep(330); await shot('gear-thorns'); await sleep(250);
    ok('the thorns bite an enemy', await me((m) => { const e = m.session.game.players[5]; return e.hp + e.shield < 200; }), await me((m) => m.session.game.players[5].hp));
    await me((m, q) => { m.session.game.players[5].mode = 'out'; });
    const step = (k) => me((m, q, g) => { Object.assign(q, { x: g.x, z: g.z, y: g.y + 0.3, vx: 0, vz: 0, vy: -1, mode: 'ground' }); }, all.find((g) => g.kind === k));
    await step(3); await me((m, q) => { q.hp = 40; q.shield = 0; }); await sleep(1300); ok('the brazier warms you', (await me((m, q) => q.hp)) > 42, await me((m, q) => q.hp)); await shot('gear-brazier');
    await step(2); await sleep(420); await shot('gear-spring'); ok('the springboard throws you', (await me((m, q) => q.vy)) > 2 || (await me((m, q) => q.y)) > plate.y + 2);
    await sleep(1500); await step(1); await sleep(650); await shot('gear-gust'); const up = await me((m, q) => q.y); await sleep(1700); await shot('gear-kite'); ok('the gust pad sends you up with a kite', up > plate.y + 10 && (await me((m, q) => q.mode)) === 'kite', [up - plate.y, await me((m, q) => q.mode)]);
    const vent = await me((m) => { const g = [...m.session.game.world.gadgets.values()].find((g) => g.id >= 900000); return { x: g.x, z: g.z }; }); await put({ x: vent.x + 2.2, z: vent.z + 7, yaw: 0.25, pitch: -0.05, slot: 0, y: 200 }); await sleep(900); await shot('gear-vent'); console.log('vent', JSON.stringify(await me((m, q) => ({ me: [q.x, q.y, q.z], near: [...m.session.game.world.gadgets.values()].filter((g) => g.id >= 900000).map((g) => [g.x.toFixed(1), g.y.toFixed(1), g.z.toFixed(1)]).slice(0, 4), drawn: m.view.movers && [...m.view.movers.kinds?.entries?.() ?? []].filter(([k]) => k === 'blowhole').map(([k, v]) => Object.keys(v)) }))));
  }
  if (part === 'drive') {
    await alone(); await lock();
    for (const kind of [0, 1, 2]) {
      const at = await me((m, q, kind) => { const w = m.session.game.world, r = w.rides.find((r) => r.kind === kind && r.hp > 0); Object.assign(q, { mode: 'ground', ride: -1, x: r.x + Math.cos(r.yaw) * 1.9, z: r.z - Math.sin(r.yaw) * 1.9, vx: 0, vy: 0, vz: 0, hp: 100 }); q.y = w.support(q.x, q.z, r.y + 1); m.input.yaw = r.yaw + 0.9; m.input.pitch = -0.15; m.input.slot = 0; return { id: r.id, x: r.x, z: r.z }; }, kind);
      await sleep(700); await shot(`drive-${kind}-parked`); if (!kind) ok('it says you can drive it', /Drive the Rattler/.test(await p.$eval('.wf-prompt', (e) => e.textContent)), await p.$eval('.wf-prompt', (e) => e.textContent));
      await tap('KeyE'); await sleep(450); ok(`in at the wheel of ${kind}`, await me((m, q, id) => q.mode === 'ride' && q.ride === id && q.seat === 0, at.id));
      await hold('KeyW'); await hold('ShiftLeft'); await sleep(1500); await shot(`drive-${kind}-fast`); const v = await me((m, q) => { const r = m.session.game.world.rides[q.ride]; return Math.hypot(r.vx, r.vz); }); ok('it goes', v > 9, v);
      await hold('KeyD'); await sleep(520); await shot(`drive-${kind}-turn`); await hold('KeyD', false); await hold('ShiftLeft', false); await hold('KeyW', false); await hold('Space'); await sleep(900); await hold('Space', false);
      const s = await me((m, q) => { const c = window.__wf.camera, r = m.view.fleet.posed[q.ride]; return { away: Math.hypot(c.position.x - r.x, c.position.z - r.z), panel: !document.querySelector('.wf-car').hidden }; }); ok('the camera stays with it, with its dials', s.away > 1.5 && s.away < 13 && s.panel, s);
      if (!kind) {
        await p.mouse.down(); await p.mouse.up(); await sleep(200); await tap('KeyC'); await sleep(300); ok('C changes seats', (await me((m, q) => q.seat)) === 1);
        await me((m, q) => { q.items[0] = { k: 'gun', id: 'drover', g: 2, mag: 30 }; m.input.slot = 1; }); await sleep(500); await hold('Mouse0'); await sleep(260); await shot('drive-gunner'); await hold('Mouse0', false); ok('a passenger can shoot', (await me((m, q) => q.items[0].mag)) < 30);
      }
      await tap('KeyE'); await sleep(400); ok('and out again', (await me((m, q) => q.mode)) === 'ground');
    }
  }
  if (part === 'glide') {
    await alone(); await lock();
    await me((m, q) => { Object.assign(q, { mode: 'dive', x: 60, y: 260, z: 190, vx: 0, vz: -10, vy: -24 }); m.input.yaw = 0; m.input.pitch = -0.35; }); await sleep(700); await shot('glide-dive');
    const bank = {}; for (const [k, n] of [['KeyA', 'dive-left'], ['KeyD', 'dive-right']]) { await hold(k); await hold('KeyW'); await sleep(650); await shot(`glide-${n}`); await hold(k, false); }
    await me((m, q) => { q.y = 170; m.keys.clear(); }); await tap('Space'); await me((m) => { m.taps |= 1; }); await sleep(260); await shot('glide-opening'); await sleep(700);
    for (const k of ['KeyA', 'KeyD', 'KeyA']) { await hold(k); await hold('KeyW'); await sleep(750); bank[k] = await me((m) => ({ bank: m.crowd.actors.get(0).bank, roll: window.__wf.camera.rotation.z })); await shot(`glide-${k}`); await hold(k, false); }
    ok('the kite and the view lean into each turn', bank.KeyA.bank < -0.2 && bank.KeyD.bank > 0.2 && bank.KeyA.roll > 0.05 && bank.KeyD.roll < -0.05, bank);
    { const f = await meadow(); await me((m, q, f) => { q.x = f.x; q.z = f.z + 12; q.y = m.session.game.world.support(q.x, q.z, 90) + 15; }, f); } await sleep(300); await shot('glide-low'); for (let i = 0; i < 30 && (await me((m, q) => q.mode)) !== 'ground'; i++) await sleep(100); await shot('glide-land'); ok('down on the ground', (await me((m, q) => q.mode)) === 'ground');
  }
  if (part === 'moves') {
    const lea = await meadow(); await alone(5); await put({ x: lea.x, z: lea.z + 4, yaw: 0, slot: 0, pitch: -0.1, y: 90 }); await lock(); await sleep(300);
    await hold('KeyW'); await hold('ShiftLeft'); await sleep(700); await shot('moves-run'); await hold('ControlLeft'); await sleep(260); await shot('moves-slide'); ok('crouch at a run slides', (await me((m, q) => q.slide)) > 0); await sleep(700); await me((m) => m.keys.clear());
    await put({ x: lea.x, z: lea.z + 2, yaw: 0, slot: 0, pitch: -0.1, y: 90 }); await tap('Space'); await me((m) => { m.taps |= 1; }); await sleep(230); await shot('moves-jump'); await sleep(900);
    await p.keyboard.press('KeyY'); await sleep(150); await shot('moves-panel'); ok('Y offers the turns', await p.evaluate(() => !document.querySelector('.wf-turns').hidden)); await p.keyboard.press('Digit2'); await sleep(700); await shot('moves-jig'); ok('and 2 is a jig', (await me((m, q) => q.emote)) === 2);
    for (const n of [1, 3, 4]) { await me((m, q, n) => m.session.order({ o: 'emote', n }), n); await sleep(750); await shot(`moves-turn-${n}`); }
    await me((m, q) => { const e = m.session.game.players[5]; e.bot = null; Object.assign(e, { mode: 'ground', x: q.x + 0.6, z: q.z - 5, vx: 0, vy: 0, vz: 0, hp: 20, shield: 0 }); e.y = m.session.game.world.support(e.x, e.z, 90); }); await sleep(500);
    await me((m, q) => { const e = m.session.game.players[5]; m.session.game.damage(e, 50, 0, 'drover', [e.x, e.y + 1.4, e.z]); }); await sleep(260); await shot('moves-out-1'); ok('the glass says who you put out', await p.evaluate(() => Number(getComputedStyle(document.querySelector('.wf-kill')).opacity) > 0.5)); await sleep(700); await shot('moves-out-2'); await sleep(2700); await shot('moves-out-3');
  }
  if (part === 'cursor') {
    // What the browser would draw under the pointer, all over the page, and whether the mouse is ours.
    const state = () => p.evaluate(() => { const c = new Set(); for (const x of [0.05, 0.3, 0.5, 0.7, 0.95]) for (const y of [0.05, 0.3, 0.5, 0.7, 0.95]) { const e = document.elementFromPoint(innerWidth * x, innerHeight * y); c.add(e ? getComputedStyle(e).cursor.slice(0, 4) : 'none'); } return { shows: [...c].filter((k) => k !== 'none').length > 0, locked: !!document.pointerLockElement, pause: !!document.querySelector('.wf-pause') }; });
    const until = async (f, ms = 2600) => { const t = Date.now(); let s; while (!f((s = await state())) && Date.now() - t < ms) await sleep(40); return { ...s, after: Date.now() - t }; };
    await me((m, q) => { q.y = m.session.game.world.support(q.x, q.z, 90); }); ok('nothing shows from the first moment, even before a click', !(await state()).shows, await state());
    const lea = await meadow(); await alone(); await put({ ...lea, yaw: 0, slot: 1, y: 90 }); ok('a click takes the mouse', await lock());
    const press = (k) => p.keyboard.press(k);
    for (const [name, k] of [['pack', 'Tab'], ['map', 'KeyM']]) {
      await press(k); await sleep(300); let s = await state(); ok(`${name}: hidden until the mouse moves`, !s.shows && !s.locked, s);
      await p.mouse.move(600, 420); await p.mouse.move(640, 430); await sleep(80); s = await state(); ok(`${name}: then the game's own pointer`, s.shows, s); await shot(`cursor-${name}`);
      await press(k); s = await state(); ok(`${name}: gone the moment it closes`, !s.shows, s); s = await until((q) => q.locked); ok(`${name}: and the mouse is ours again`, s.locked && !s.pause, s);
      // Opened and shut faster than the browser can keep up with.
      for (let i = 0; i < 4; i++) { await me((m, q, k) => { m.key(k); m.key(k); }, k); await sleep(30); s = await state(); if (s.shows || s.pause) break; }
      ok(`${name}: twice in one go never shows it or pauses`, !s.shows && !s.pause, s); s = await until((q) => q.locked); ok(`${name}: and still ours`, s.locked && !s.pause, s);
    }
    await p.evaluate(() => document.exitPointerLock()); let s = await until((q) => q.pause); ok('the browser taking the mouse away pauses', s.pause && !s.shows, s);
    await p.mouse.move(500, 300); await p.mouse.move(520, 320); await p.evaluate(() => document.querySelector('.wf-pause [data-a=on]').click()); s = await state(); ok('Keep playing: gone at once', !s.shows && !s.pause, s);
    // The browser refuses for a while, as it does after Esc: still nothing to see, and looking about still works.
    await p.evaluate(() => { const c = document.querySelector('#game canvas'), was = c.requestPointerLock.bind(c); window.__asks = 0; document.exitPointerLock(); c.requestPointerLock = () => { window.__asks++; return Promise.reject(new DOMException('no', 'SecurityError')); }; setTimeout(() => { c.requestPointerLock = was; }, 1300); });
    s = await until((q) => q.pause, 800); if (s.pause) await p.evaluate(() => document.querySelector('.wf-pause [data-a=on]').click());
    const y0 = await me((m) => m.input.yaw); await p.mouse.move(700, 400); await p.mouse.move(820, 400, { steps: 4 }); await sleep(120); s = await state(); const y1 = await me((m) => m.input.yaw);
    ok('refused: nothing shows, and you can still look around', !s.shows && !s.pause && !s.locked && Math.abs(y1 - y0) > 0.05, { ...s, turned: y1 - y0 });
    s = await until((q) => q.locked); ok('and it is taken back without a click', s.locked, { ...s, asks: await p.evaluate(() => window.__asks) });
    await me((m, q) => m.session.game.damage(q, 900, 99, 'drover', [q.x, q.y, q.z])); await sleep(900); await p.mouse.move(600, 420); await p.mouse.move(640, 430); await sleep(80); ok('the end screen has its pointer', (await state()).shows); await sleep(2700); ok('which goes when it lies still', !(await state()).shows);
  }
  if (part === 'levels') {
    // Each volume governs its own kind of sound, and nothing else: listen at every group's own output.
    await lock();
    const heard = await p.evaluate(async () => {
      const { Sound } = await import('/src/windfall/audio.ts'), s = new Sound(), wait = (t) => new Promise((r) => setTimeout(r, t));
      s.unlock(); for (let i = 0; i < 60 && s.ready.length < 24; i++) await wait(100); await wait(500); for (const c0 = s.ctx.currentTime; s.ctx.currentTime < c0 + 0.5;) await wait(50);
      const ears = Object.entries(s.groups).map(([k, g]) => { const a = s.ctx.createAnalyser(); a.fftSize = 2048; g.connect(a); return [k, a, new Float32Array(2048)]; });
      const listen = async (f, ms = 480) => { const top = Object.fromEntries(ears.map(([k]) => [k, 0])); f(); await wait(60); const t0 = performance.now(); while (performance.now() - t0 < ms) { for (const [k, a, d] of ears) { a.getFloatTimeDomainData(d); for (const x of d) top[k] = Math.max(top[k], Math.abs(x)); } await wait(18); } return Object.fromEntries(Object.entries(top).map(([k, v]) => [k, +v.toFixed(3)])); };
      const hush = async () => { await wait(300); while (s.voices > 0) await wait(50); await wait(150); };
      const out = {}; for (const k of ['guns', 'steps', 'motors', 'nature', 'cues']) { out[k] = await listen(() => s.sample(k), k === 'steps' ? 800 : 480); await hush(); s.setLevel(k, 0); await wait(400); out[k].off = (await listen(() => s.sample(k)))[k]; out[k].gain = +s.groups[k].gain.value.toFixed(3); await hush(); s.setLevel(k, 1); await wait(300); }
      return { state: s.ctx.state, ...out };
    });
    for (const k of ['guns', 'steps', 'motors', 'nature', 'cues']) { const { off, gain, ...h } = heard[k]; ok(`${k}: heard on its own level only, and silent at nothing`, h[k] > 0.02 && Object.entries(h).every(([q, v]) => q === k || v < 0.004) && off < 0.004, heard[k]); }
  }
  if (part === 'settings') {
    await sleep(400); ok('mouse caught', await lock()); await p.evaluate(() => document.exitPointerLock()); await sleep(400); await shot('settings-pause');
    const set = (n, v) => p.evaluate(([n, v]) => { const i = document.querySelector(`.wf-pause [name=${n}]`); if (i.type === 'checkbox') i.checked = v; else i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, [n, v]);
    await set('look', 2); await set('fov', 110); await set('hold', false); await sleep(400); const st = await p.evaluate(() => JSON.parse(localStorage.getItem('wf:set'))); ok('settings are kept', st.look === 2 && st.fov === 110 && st.hold === false, st);
    ok('the view widens at once', (await p.evaluate(() => window.__wf.camera.fov)) > 74, await p.evaluate(() => window.__wf.camera.fov));
    const lea = await meadow(); await alone(); await put({ ...lea, yaw: 0, slot: 1, y: 90 }); await p.evaluate(() => document.querySelector('.wf-pause [data-a=on]').click()); await sleep(500); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); await sleep(400); ok('one press keeps the sights up', await me((m) => m.eye.dist < 1.6), await me((m) => m.eye.dist)); await p.mouse.down({ button: 'right' }); await p.mouse.up({ button: 'right' }); await sleep(400); ok('another lets them down', await me((m) => m.eye.dist > 2.5));
    await p.keyboard.press('BracketRight'); ok('] quickens the look', (await p.evaluate(() => JSON.parse(localStorage.getItem('wf:set')).look)) === 2.05); await p.evaluate(() => localStorage.removeItem('wf:set'));
  }
  if (part === 'ramps') {
    // Run up while building: every ramp must come out in front, joined to the last, with nobody falling off.
    const lea = await meadow(); await alone();
    for (const [n, pitch, turn] of [['ahead', 0.1, 0], ['down', -0.3, 0], ['aslant', 0.2, 0.35]]) {
      await put({ x: lea.x, z: lea.z + 6, yaw: turn, slot: 0, pitch, y: 90 }); const y0 = await me((m, q) => q.y); await me((m, q) => { q.mats = [500, 0, 0]; m.input.piece = 3; }); await hold('Mouse0'); await sleep(200); await hold('KeyW'); await hold('ShiftLeft'); await sleep(1500); await shot(`ramps-${n}`); await sleep(500); await me((m) => m.keys.clear()); const y1 = await me((m, q) => q.y);
      ok(`running up ramps, looking ${n}`, y1 - y0 > 6, y1 - y0); await me((m, q) => { m.input.piece = 0; for (const s of [...m.session.game.world.pieces.values()]) m.session.game.world.remove(s.id); q.x += 40; });
    }
  }
  if (part === 'card') {
    // The picture for the game list: under the kite over Highrow, without the on-screen display.
    await p.setViewport({ width: 1920, height: 1080 });
    await me((m, q) => { Object.assign(q, { mode: 'kite', x: 50, y: 92, z: 110, vy: -3 }); m.input.yaw = -0.12; m.input.pitch = -0.30; document.querySelector('.wf-hud').style.visibility = 'hidden'; });
    await sleep(1100); await p.screenshot({ path: join(out, 'card.png') });
  }
  if (part === 'perf') {
    await put({ x: 60, z: 22, yaw: 0, slot: 1 }); await sleep(3000);
    console.log('perf', await p.evaluate(() => new Promise((r) => { let n = 0, worst = 0; const t0 = performance.now(); let last = t0; const i = window.__wf.post.stats; const f = (t) => { worst = Math.max(worst, t - last); last = t; if (++n < 240) requestAnimationFrame(f); else r({ fps: Math.round((n * 1000) / (performance.now() - t0)), worstMs: Math.round(worst), calls: i.calls, tris: i.tris, scale: i.scale }); }; requestAnimationFrame(f); })));
  }
} catch (e) { errors.push(`FAILED ${e.message}`); await shot(`${part}-failed`).catch(() => {}); }
clearTimeout(limit);
setTimeout(() => { b.process()?.kill('SIGKILL'); process.exit(0); }, 3000);
console.log(part, JSON.stringify([...new Set(errors)].slice(0, 10)));
await b.close();
