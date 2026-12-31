/**
 * Zero Hour online, end to end, with two separate browser processes (own profile, own network conditions):
 * lobby → match → play → drop and reconnect → results → rematch → leave.
 *
 *   ZH_TIME_LIMIT=25 PORT=2601 npx tsx src/index.ts      (in server/: short matches)
 *   node tools/zh-online.mjs [outDir] [lan|dsl|bad]
 *
 * This is two clients on ONE machine with Chrome's network emulation: it exercises the netcode under delay and
 * loss, but it is not an internet test.
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? 'smoke-out/zh/online';
const kind = process.argv[3] ?? 'lan';
const NET = { lan: null, dsl: { latency: 80, packetLoss: 1 }, bad: { latency: 160, packetLoss: 5 } }[kind];
const url = process.env.ZH_URL ?? 'http://localhost:5199';
const server = process.env.ZH_SERVER ?? 'localhost:2601';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} [${kind}] ${what} ${extra}`); if (!ok) failed++; };

async function client(name, primary) {
  const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1280, height: 720 } });
  const p = await browser.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/WebSocket|ERR_INTERNET|Failed to load/.test(m.text()) && p.errors.push(m.text()));
  const none = { optic: 'iron', muzzle: 'none', under: 'none', ammo: 'standard' };
  await p.evaluateOnNewDocument((pr) => localStorage.setItem('zh:profile', JSON.stringify(pr)), { name, cls: 0, classes: [{ name: 'T', primary, primaryAtt: none, secondary: 'x9', perks: ['lightweight', 'hardline', 'quickfix'], lethal: 'frag', tactical: 'flash', streaks: ['uav', 'airstrike', 'heli'] }] });
  p.cdp = await p.createCDPSession();
  await p.cdp.send('Network.enable');
  p.net = (o) => p.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1, ...o });
  await p.goto(`${url}/zero-hour/?server=${server}`, { waitUntil: 'networkidle2' });
  if (NET) await p.net(NET);
  p.b = browser;
  return p;
}
const click = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const inMatch = (p) => p.waitForFunction(() => window.__zh.match?.session.online && window.__zh.match.session.game.phase === 'play', { timeout: 40000 });
const state = (p) => p.evaluate(() => { const s = window.__zh.match?.session; const g = s?.game; const me = g?.soldier(s.meId); return g ? { t: g.time, phase: g.phase, n: g.soldiers.length, x: me.m.x, z: me.m.z, alive: me.alive, ammo: me.weapons[0].ammo, rtt: s.net.rtt, lane: s.net.lane?.open ?? s.net.lane?.ready } : null; });

const [A, B] = await Promise.all([client('Alpha', 'm13'), client('Bravo', 'kr47')]);
try {
  const open = (p) => p.evaluate(() => { const b = [...document.querySelectorAll('#menu button, #menu a')].find((x) => /online/i.test(x.textContent)); b.click(); });
  await open(A);
  await sleep(1200);
  await click(A, '#o-create');
  await A.waitForFunction(() => /^[A-Z0-9]{4}$/.test(document.querySelector('#o-code-big').textContent) && document.querySelectorAll('.zh-lp.me').length, { timeout: 15000 });
  const code = await A.$eval('#o-code-big', (e) => e.textContent);
  await open(B);
  await sleep(1200);
  await B.evaluate((c) => { const i = document.querySelector('#o-code'); i.value = c; i.dispatchEvent(new Event('input')); document.querySelector('#o-join').click(); }, code);
  await A.waitForFunction(() => document.querySelectorAll('.zh-lp:not(.bot)').length === 2, { timeout: 15000 });
  check(true, 'lobby: both players listed', code);
  await A.evaluate(() => document.querySelector('#o-map [data-v="killhouse"]')?.click());
  await sleep(300);
  await click(A, '#o-start');
  await Promise.all([inMatch(A), inMatch(B)]);
  const [a0, b0] = await Promise.all([state(A), state(B)]);
  check(a0.n === b0.n && Math.abs(a0.t - b0.t) < 1.5, 'match: same roster and clock', `${a0.n} soldiers, clocks ${a0.t.toFixed(1)}/${b0.t.toFixed(1)}, rtt ${a0.rtt.toFixed(0)}/${b0.rtt.toFixed(0)} ms`);

  // Both run and shoot; record how much the prediction is corrected, and how smoothly the other player moves.
  const play = (p) => p.evaluate(async () => {
    const m = window.__zh.match, s = m.session, v = m.views[0], me = s.game.soldier(s.meId);
    const orig = v.input.frame?.bind(v.input);
    const jumps = [], other = [];
    let last = null, lo = null, shots0 = me.weapons[0].ammo, t = performance.now(), start = t;
    const rival = s.game.soldiers.find((x) => !x.bot && x.id !== s.meId);
    const keys = (type) => { for (const c of ['KeyW']) dispatchEvent(new KeyboardEvent(type, { code: c, key: 'w', bubbles: true })); };
    keys('keydown');
    await new Promise((done) => { const step = () => { const n = performance.now(), dt = (n - t) / 1000; t = n; v.yaw += dt * 0.7;
      if (last && me.alive) { const d = Math.hypot(me.m.x - last[0], me.m.z - last[1]); jumps.push(d / Math.max(dt, 0.004)); } last = me.alive ? [me.m.x, me.m.z] : null;
      if (lo && rival?.alive) other.push(Math.hypot(rival.m.x - lo[0], rival.m.z - lo[1])); lo = rival?.alive ? [rival.m.x, rival.m.z] : null;
      if (n - start < 8000) requestAnimationFrame(step); else done(); }; step(); });
    keys('keyup');
    const q = (a, k) => [...a].sort((x, y) => x - y)[Math.floor(a.length * k)] ?? 0;
    return { frames: jumps.length, mySpeed50: q(jumps, 0.5), mySpeed99: q(jumps, 0.99), snaps: jumps.filter((x) => x > 25).length, rivalStep99: q(other, 0.99), rivalMoved: other.reduce((x, y) => x + y, 0), rtt: s.net.rtt };
  });
  const [pa, pb] = await Promise.all([play(A), play(B)]);
  const f = (o) => Object.entries(o).map(([k, v]) => `${k} ${(+v).toFixed(2)}`).join(', ');
  check(pa.mySpeed50 > 1 && pb.mySpeed50 > 1, 'play: both players move', `\n       A ${f(pa)}\n       B ${f(pb)}`);
  check(pa.rivalMoved > 3 && pb.rivalMoved > 3, 'play: each sees the other move');
  if (NET) check(pa.rtt > NET.latency * 0.8, 'network emulation is really in effect', `rtt ${pa.rtt.toFixed(0)} ms for ${NET.latency} ms added, ${NET.packetLoss}% loss`);
  await A.screenshot({ path: join(out, `${kind}-A.jpg`), type: 'jpeg', quality: 80 });

  // Drop B's connection without saying goodbye, then let the client come back by itself.
  await B.evaluate(() => { const r = window.__zh.match.session.net.room; r.connection.transport?.ws?.close?.(4010) ?? r.connection.close(4010); });
  await sleep(300);
  const back = await B.waitForFunction(() => { const s = window.__zh.match?.session; return s?.online && s.net.room && s.net.room.connection.isOpen; }, { timeout: 15000 }).then(() => true, () => false);
  await sleep(1500);
  const b1 = await state(B);
  await sleep(1000);
  const b2 = await state(B);
  // Not just a running clock: the server must still be talking to them, and taking their inputs.
  const b3 = await B.evaluate(async () => { const s = window.__zh.match.session, me = s.game.soldier(s.meId); const at = s.lastSnapT; dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's' })); const p0 = [me.m.x, me.m.z]; await new Promise((r) => setTimeout(r, 1500)); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS', key: 's' })); return { snaps: s.lastSnapT - at, waiting: s.pending.length, moved: Math.hypot(me.m.x - p0[0], me.m.z - p0[1]) }; });
  check(back && b2 && b1 && b2.t > b1.t + 0.4, 'reconnect: dropped player is back and the match keeps running', b2 ? `clock ${b1?.t.toFixed(1)} → ${b2.t.toFixed(1)}` : 'no match');
  check(b3.snaps > 0.8 && b3.waiting < 100, 'reconnect: snapshots arrive and inputs are acknowledged', JSON.stringify(b3));

  await Promise.all([A, B].map((p) => p.waitForFunction(() => { const e = document.querySelector('#end'); return e && !e.classList.contains('hidden') && document.querySelector('#e-board').children.length; }, { timeout: 45000 })));
  const res = await Promise.all([A, B].map((p) => p.$eval('.zh-result__big', (e) => e.textContent)));
  const score = await A.evaluate(() => [...window.__zh.match.session.game.score]);
  const want = score[0] === score[1] ? 'DRAW/DRAW' : 'other';
  check(want === 'DRAW/DRAW' ? res.join('/') === want : [...res].sort().join('/') === 'DEFEAT/VICTORY', 'results agree with the score', `${score.join('–')} → ${res.join(' / ')}`);
  await A.screenshot({ path: join(out, `${kind}-end.jpg`), type: 'jpeg', quality: 80 });
  await Promise.all([click(A, '#e-again'), click(B, '#e-again')]);
  await A.waitForFunction(() => !document.querySelector('#o-start').classList.contains('hidden'), { timeout: 25000 });
  await click(A, '#o-start');
  await Promise.all([inMatch(A), inMatch(B)]);
  check(true, 'rematch: same lobby starts a second match');
  await click(B, '#p-leave');
  await sleep(1500);
  const a3 = await state(A);
  const botSeat = await A.evaluate(() => window.__zh.match.session.game.soldiers.length);
  check(a3 && a3.phase !== undefined && botSeat === a0.n, 'leave: the other player keeps playing', `${botSeat} soldiers`);
  check(await B.evaluate(() => !document.querySelector('#menu').classList.contains('hidden') || !document.querySelector('#online').classList.contains('hidden')), 'leave: back at the menu');
} catch (e) {
  check(false, 'flow stopped', e.message.split('\n')[0]);
  await Promise.all([A, B].map((p, i) => p.screenshot({ path: join(out, `${kind}-fail-${i}.jpg`), type: 'jpeg', quality: 80 }).catch(() => {})));
}
check(!A.errors.length && !B.errors.length, 'no page errors', [...new Set([...A.errors, ...B.errors])].slice(0, 5).join(' | '));
await Promise.all([A.b.close(), B.b.close()]);
process.exit(failed ? 1 : 0);
