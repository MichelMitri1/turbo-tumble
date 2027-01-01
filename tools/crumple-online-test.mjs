// Real browsers against a real server: node tools/crumple-online-test.mjs race|lobby|drop
//   needs the page (PORT=5199) and a game server (SERVER=localhost:2599).
// race:  two separate Chromes, room code, ready, a whole race, same results, rematch. CIRCUIT=harbour picks the track.
// lobby: wrong code, full room, late joiner, host leaves, no server.
// drop:  a player's connection dies in the race and comes back; the host leaves for good.
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const what = process.argv[2] ?? 'race';
const REPAIRS = process.env.REPAIRS === '1'; // the host's rule in `drop`
const PORT = process.env.PORT ?? 5199, SERVER = process.env.SERVER ?? 'localhost:2599';
const OUT = process.env.OUT ?? `${(await import('node:os')).tmpdir()}/cz-online/`;
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bad = [], browsers = [];
const ok = (c, name, more = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${more ? `  ${more}` : ''}`); if (!c) bad.push(name); };
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, Number(process.env.TIMEOUT ?? 170000));
const W = Number(process.env.W ?? 1280), H = Number(process.env.H ?? 720);
async function open(name, query = '') {
  const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], defaultViewport: { width: W, height: H } });
  browsers.push(b);
  const page = await b.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  if (process.env.LOG) page.on('console', (m) => m.type() === 'log' && / km\/h /.test(m.text()) && console.log(`     ${m.text()}`));
  await page.goto(`http://localhost:${PORT}/crumple-zone/?server=${SERVER}&${query}`, { waitUntil: 'domcontentloaded' });
  const p = {
    name, page, errors, browser: b,
    ev: (f, ...a) => page.evaluate(f, ...a),
    wait: async (f, ms, ...a) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.evaluate(f, ...a).catch(() => false)) return true; await sleep(100); } return false; },
    click: async (sel) => { const r = await page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.disabled) return false; e.click(); return true; }, sel); if (!r) console.log(`     ${name}: cannot press ${sel}`); await sleep(120); return r; },
    shot: (n) => page.screenshot({ path: `${OUT}${n}.png` }),
  };
  await p.wait(() => window.__cz?.screens.open === 'menu', 30000);
  await p.ev((n) => { window.__cz.settings.name = n; }, name);
  return p;
}
const online = async (p) => { await p.click('[data-act="mode"][data-arg="online"]'); await sleep(200); };
const create = async (p, circuit = process.env.CIRCUIT ?? 'handling', laps = 1) => {
  await online(p);
  await p.ev((c, l) => { window.__cz.settings.circuit = c; window.__cz.settings.laps = l; window.__cz.createRoom(); }, circuit, laps);
  await p.wait(() => window.__cz.screens.open === 'lobby', 15000);
  return p.ev(() => window.__cz.online?.lobby.code ?? null);
};
const join = async (p, code) => {
  await online(p);
  await p.page.type('input[data-in="code"]', code);
  await p.click('[data-k^="join"]');
};
const lobby = (p) => p.ev(() => window.__cz.online?.lobby);
const T = {
  async race() {
    const [a, b] = await Promise.all([open('Ada', 'autodrive=0.97'), open('Ben', 'autodrive=0.94')]);
    const code = await create(a);
    ok(/^[A-Z0-9]{4}$/.test(code ?? ''), 'room created', code);
    await join(b, code);
    ok(await b.wait(() => window.__cz.screens.open === 'lobby', 10000), 'joined by code');
    await b.ev(() => window.__cz.lobbySet({ car: 'vantor' }));
    await a.ev(() => window.__cz.lobbySet({ car: 'aurelia' }));
    await sleep(300);
    let l = await lobby(a);
    ok(l.players.length === 2 && l.players[1].car === 'vantor', 'car choice reaches the other player');
    await a.click('[data-act="lstart"]');
    await sleep(300);
    ok((await lobby(a)).phase === 'lobby', 'no start before everyone is ready');
    await b.click('[data-act="ready"]');
    await sleep(300);
    await a.shot('lobby');
    await a.ev(() => window.__cz.lobbySettings({ ai: 2 }));
    await sleep(200);
    await a.click('[data-act="lstart"]');
    const both = async (f, ms) => (await Promise.all([a.wait(f, ms), b.wait(f, ms)])).every(Boolean);
    ok(await both(() => window.__cz.online?.race && window.__cz.playing, 60000), 'both loaded the race');
    ok(await both(() => window.__cz.race?.phase === 'green', 60000), 'green light for both');
    const sample = () => Promise.all([a, b].map((p) => p.ev(() => { const g = window.__cz, r = g.race; const f = (v) => [v.frame.ox, v.frame.oz, v.fwdSpeed]; return { t: r.time, wall: Date.now(), id: r.myId, me: f(r.me), them: Object.fromEntries([...r.puppets].map(([k, q]) => [k, f(q.v)])), stats: r.stats, ms: g.frameMs, phys: g.physics.stepMs, calls: g.renderer.info.render.calls, line: g.online.debugLine() }; })));
    const apart = [];
    let mid = null;
    for (let i = 0; i < 40; i++) {
      await sleep(1000);
      const [x, y] = await sample().catch(() => []);
      if (!x) break;
      // The same car seen by its driver and by the other one, brought to the same moment of the race.
      for (const [p, q] of [[x, y], [y, x]]) { const s = q.them[p.id]; if (s) apart.push(Math.abs(Math.hypot(s[0] - p.me[0], s[1] - p.me[1]) - Math.abs((q.t - p.t) * p.me[2]))); }
      if (i === 12) { mid = [x, y]; await Promise.all([a.shot('race-a'), b.shot('race-b')]); }
      if ((await lobby(a))?.phase === 'results') break;
    }
    apart.sort((p, q) => p - q);
    ok(apart[apart.length >> 1] < 1, 'both see the cars in the same places', `median ${apart[apart.length >> 1].toFixed(2)} m, 90 % ${apart[Math.floor(apart.length * 0.9)].toFixed(2)} m`);
    if (mid) for (const m of mid) console.log(`     player ${m.id}: ${m.ms.toFixed(1)} ms a frame, physics ${m.phys.toFixed(1)} ms, ${m.calls} calls; ${m.line}`);
    ok(await both(() => window.__cz.screens.open === 'results', 100000), 'results on both screens');
    const [ra, rb] = await Promise.all([a, b].map((p) => p.ev(() => JSON.stringify(window.__cz.online.lobby.results))));
    ok(ra === rb && ra !== 'null', 'the same results', JSON.parse(ra).map((r) => `${r.place}. ${r.name} ${r.finish?.toFixed(2) ?? 'DNF'}`).join(', '));
    ok(JSON.parse(ra).filter((r) => !r.ai).every((r) => r.finish), 'both players finished');
    await Promise.all([a.shot('results-a'), b.shot('results-b')]);
    ok(!(await b.ev(() => !!document.querySelector('[data-act="lstart"]'))), 'only the host can start again');
    await a.click('[data-act="lstart"]');
    ok(await both(() => window.__cz.race && window.__cz.race.phase === 'green' && window.__cz.race.time < 30 && window.__cz.screens.open === 'none', 60000), 'rematch running');
    await a.click('body');
    await b.ev(() => window.__cz.leaveRoom());
    ok(await b.wait(() => window.__cz.screens.open === 'menu' && !window.__cz.online, 5000), 'left to the menu');
    ok(await a.wait(() => window.__cz.others.length === 2, 5000), "the leaver's car is gone");
    for (const p of [a, b]) ok(!p.errors.length, `${p.name}: no page errors`, p.errors.slice(0, 3).join(' | '));
  },
  async lobby() {
    const { Client } = createRequire(new URL('../client/package.json', import.meta.url))('@colyseus/sdk');
    const [a, b] = await Promise.all([open('Ada'), open('Ben')]);
    await join(b, 'QQQQ');
    ok(await b.wait(() => /no room with that code/i.test(window.__cz.screens.netNote), 10000), 'wrong code is explained', await b.ev(() => window.__cz.screens.netNote));
    const code = await create(a);
    const sdk = new Client(`ws://${SERVER}`);
    const V = await a.ev(async () => (await import('/src/crumple/net/protocol.ts')).CZ_PROTOCOL);
    const fill = await Promise.all(Array.from({ length: 7 }, (_, i) => sdk.joinById(code, { version: V, name: `Bot<b>${i}`, car: 'kestrel', paint: '#nope' })));
    fill.forEach((r) => { r.onMessage('*', () => undefined); r.onMessage('cz:lobby', () => undefined); });
    await sleep(400);
    const l = await lobby(a);
    ok(l.players.length === 8 && !l.players.some((p) => /[<>]/.test(p.name) || p.paint === '#nope'), 'eight in the room, names and paint checked');
    await a.shot('full-lobby');
    await b.ev((c) => { window.__cz.screens.netNote = ''; window.__cz.joinRoom(c); }, code);
    ok(await b.wait(() => /full/i.test(window.__cz.screens.netNote), 10000), 'full room is explained', await b.ev(() => window.__cz.screens.netNote));
    let old = '';
    await sdk.joinById(code, { version: 0, name: 'x' }).catch((e) => (old = e.message));
    ok(/out of date/i.test(old), 'an old version is turned away', old);
    // Not the host: must not change anything.
    fill[0].send('cz:race', { laps: 9 });
    fill[0].send('cz:start');
    fill[1].send('cz:set', { car: 'tank', name: 'x'.repeat(99) });
    fill[2].send('cz:in', { t: 1e99, a: 'x', c: ['a'] });
    await sleep(400);
    const l2 = await lobby(a);
    ok(l2.settings.laps === 1 && l2.phase === 'lobby' && l2.players.every((p) => p.name.length <= 16), 'others cannot change or start the race');
    await fill.pop().leave(true);
    fill.slice(1).forEach((r) => r.send('cz:set', { ready: true }));
    await b.ev((c) => window.__cz.joinRoom(c), code);
    ok(await b.wait(() => window.__cz.screens.open === 'lobby', 10000), 'a freed seat can be taken');
    await a.ev(() => window.__cz.leaveRoom());
    await sleep(600);
    const l3 = await lobby(b);
    ok(l3.players.filter((p) => p.host).length === 1 && l3.players.length === 7, 'the host left: another is host', l3.players.find((p) => p.host)?.name);
    await Promise.all(fill.map((r) => r.leave(true).catch(() => 0)));
    await sleep(400);
    ok((await lobby(b)).players[0].host, 'host rights end up with the last one in');
    await b.click('[data-act="lstart"]');
    ok(await b.wait(() => window.__cz.race?.phase === 'green', 60000), 'a race for one starts');
    await a.ev((c) => window.__cz.joinRoom(c), code);
    ok(await a.wait(() => /already started/i.test(window.__cz.screens.netNote), 10000), 'too late to join is explained', await a.ev(() => window.__cz.screens.netNote));
    const c = await open('Cy', 'x=1');
    await c.page.goto(`http://localhost:${PORT}/crumple-zone/?server=localhost:59999`, { waitUntil: 'domcontentloaded' });
    await c.wait(() => window.__cz?.screens.open === 'menu', 30000);
    await online(c);
    await c.ev(() => window.__cz.createRoom());
    ok(await c.wait(() => /could not be reached/i.test(window.__cz.screens.netNote), 15000), 'no server is explained', await c.ev(() => window.__cz.screens.netNote));
    await c.shot('no-server');
    for (const p of [a, b]) ok(!p.errors.filter((e) => !/Failed to load resource/.test(e)).length, `${p.name}: no page errors`, p.errors.slice(0, 3).join(' | '));
  },
  async drop() {
    const [a, b] = await Promise.all([open('Ada', 'autodrive=0.97'), open('Ben', 'autodrive=0.94')]);
    const code = await create(a, 'speedbowl', 1); // walls on both sides: a crash is certain
    if (REPAIRS) await a.ev(() => window.__cz.lobbySettings({ repairs: true }));
    await join(b, code);
    await b.wait(() => window.__cz.screens.open === 'lobby', 10000);
    await b.click('[data-act="ready"]');
    await sleep(300);
    await a.click('[data-act="lstart"]');
    ok((await Promise.all([a, b].map((p) => p.wait(() => window.__cz.race?.phase === 'green', 60000)))).every(Boolean), 'race running');
    await sleep(9000);
    const before = await b.ev(() => window.__cz.race.state(window.__cz.race.myId).progress);
    // The line goes dead without a goodbye.
    await b.ev(() => window.__cz.online.room.connection.close(4010, 'test'));
    ok(await a.wait(() => window.__cz.online.lobby.players.some((p) => !p.connected), 5000), 'others see that the player is away');
    ok(await b.wait(() => !!document.querySelector('.cz-notice'), 3000), 'the player is told');
    ok(await b.wait(() => !document.querySelector('.cz-notice') && window.__cz.playing, 15000), 'back in the race');
    await sleep(6000);
    const after = await b.ev(() => ({ p: window.__cz.race.state(window.__cz.race.myId).progress, err: window.__cz.race.stats.err, open: window.__cz.screens.open }));
    ok(after.p > before + 100, 'and racing on', `${before.toFixed(0)} m → ${after.p.toFixed(0)} m, own car off by ${(after.err * 100).toFixed(0)} cm`);
    const heard = await a.ev(() => { const p = [...window.__cz.race.puppets.values()][0]; return p.v.fwdSpeed * 3.6; });
    ok(heard > 80, "the server follows the player's inputs again", `${heard.toFixed(0)} km/h as the other player sees it`);
    // The other sees the dent of a repair and a crash: drive Ben into the scenery.
    const hit = await b.ev(async () => { const g = window.__cz, r = g.race, d = r.driver; r.driver = (c) => Object.assign(c, { throttle: 1, brake: 0, steer: 0.35 }); for (let i = 0; i < 14; i++) { await new Promise((z) => setTimeout(z, 500)); console.log(`${i / 2} s: ${(r.me.fwdSpeed * 3.6).toFixed(0)} km/h ${(r.me.damage / 1000).toFixed(0)} kJ y ${r.me.frame.oy.toFixed(1)} reruns ${r.stats.reruns} ${r.stats.rerunMs.toFixed(0)} ms`); } r.driver = (c) => Object.assign(c, { throttle: 0, brake: 0.3, steer: 0 }); window.__drive = () => (r.driver = d); return { kJ: r.me.damage / 1000, id: r.myId }; });
    await sleep(2500);
    hit.kJ = await b.ev(() => window.__cz.race.me.damage / 1000);
    const seen = await a.ev((id) => { const p = window.__cz.race.puppets.get(id); let w = 0; const f = p.v.frame; for (let i = 0; i < p.v.n; i++) { if (p.v.hubFlag[i]) continue; const x = p.v.pos[i * 3] - f.ox, y = p.v.pos[i * 3 + 1] - f.oy, z = p.v.pos[i * 3 + 2] - f.oz; w = Math.max(w, Math.hypot(x * f.rx + y * f.ry + z * f.rz - p.v.rest[i * 3], x * f.ux + y * f.uy + z * f.uz - p.v.rest[i * 3 + 1], -(x * f.fx + y * f.fy + z * f.fz) - p.v.rest[i * 3 + 2])); } return { kJ: p.v.damage / 1000, dent: w }; }, hit.id);
    ok(hit.kJ > 5 && Math.abs(seen.kJ - hit.kJ) < 60 && seen.dent > 0.04, 'a crash shows on the other screen', `${hit.kJ.toFixed(0)} kJ here, ${seen.kJ.toFixed(0)} kJ and a ${(seen.dent * 100).toFixed(0)} cm dent there`);
    await a.shot('crashed-other');
    await b.shot('crashed-own');
    await b.ev(() => window.__cz.online.recover());
    if (REPAIRS) ok((await a.wait((id) => window.__cz.race.puppets.get(id).v.damage < 100, 5000, hit.id)) && (await b.wait(() => window.__cz.race.me.damage < 1500, 2000)), 'the repair shows on both');
    else {
      await sleep(3000);
      const put = await Promise.all([b, a].map((p) => p.ev((id) => { const g = window.__cz, r = g.race, v = id === r.myId ? r.me : r.puppets.get(id).v, s = r.state(id); let far = 0; const n = v.n; for (let i = 0; i < n; i++) if (!v.hubFlag[i] && !v.scrap(i)) far = Math.max(far, Math.hypot(v.pos[i * 3] - v.frame.ox, v.pos[i * 3 + 1] - v.frame.oy, v.pos[i * 3 + 2] - v.frame.oz)); return { kJ: v.damage / 1000, up: v.frame.uy, far, x: v.frame.ox, z: v.frame.oz, back: s.recoveries }; }, hit.id)));
      ok(put.every((q) => q.kJ > hit.kJ - 60 && q.up > 0.9 && q.far < 4 && q.back > 0) && Math.hypot(put[0].x - put[1].x, put[0].z - put[1].z) < 3, 'put back on the road, still wrecked, on both screens', put.map((q) => `${q.kJ.toFixed(0)} kJ, furthest part ${q.far.toFixed(1)} m, upright ${q.up.toFixed(2)}, at ${q.x.toFixed(1)} ${q.z.toFixed(1)}, put back ${q.back}×`).join(' / '));
      await a.shot('putback-other');
      await b.shot('putback-own');
    }
    await b.ev(() => window.__drive());
    // The host closes the window for good.
    await a.browser.close();
    ok(await b.wait(() => window.__cz.online.lobby.players.find((p) => p.key === window.__cz.online.key)?.host, 30000), 'the host left in the race: the other is host');
    ok(await b.wait(() => window.__cz.others.length === 0, 30000), "and the host's car is taken off the track");
    if (!REPAIRS) {
      // A wreck may take minutes to get round: give up.
      await b.ev(() => window.__cz.online.giveUp());
      ok(await b.wait(() => window.__cz.race?.state(window.__cz.race.myId)?.dnf || window.__cz.screens.open === 'results', 5000), 'giving up counts');
    }
    let last = '';
    const t0 = Date.now();
    while (Date.now() - t0 < 100000 && (await b.ev(() => window.__cz.screens.open)) !== 'results') {
      last = await b.ev(() => { const r = window.__cz.race, s = r.state(r.myId); return `phase ${r.phase} t ${r.time.toFixed(0)} progress ${s.progress.toFixed(0)}/${r.circuit.length.toFixed(0)} v ${(r.me.fwdSpeed * 3.6).toFixed(0)} km/h gear ${r.me.gear} damage ${(r.me.damage / 1000).toFixed(0)} kJ engine ${r.me.engineHealth.toFixed(2)} recoveries ${s.recoveries} finish ${s.finish} dnf ${s.dnf} lobby ${window.__cz.online.lobby.phase}`; }).catch((e) => e.message);
      if (process.env.LOG) console.log(`     ${last}`);
      await sleep(3000);
    }
    ok((await b.ev(() => window.__cz.screens.open)) === 'results', 'the race still ends with results', last);
    ok(!b.errors.filter((e) => !/WebSocket|Failed to load/.test(e)).length, 'no page errors', b.errors.slice(0, 3).join(' | '));
  },
};
try { await T[what](); } catch (e) { bad.push(e.message); console.log(e.stack); }
console.log(bad.length ? `FAILED: ${bad.join('; ')}` : `PASS (${what})`);
await Promise.race([Promise.all(browsers.map((b) => b.close().catch(() => 0))), sleep(3000)]);
process.exit(bad.length ? 1 : 0);
