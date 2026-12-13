// Blockhollow realms: two browsers (separate profiles) in one realm.
// Needs the dev client on :5199 and the game server on :2567.  node tools/bh-mp-test.mjs
import puppeteer from 'puppeteer-core';
const OUT = process.env.OUT ?? `${(await import('node:os')).tmpdir()}/bh-shots/`;
(await import('node:fs')).mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 180000);
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  defaultViewport: { width: 960, height: 540 },
});
const errors = [], out = {};
async function open(name) {
  const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`); if (process.env.LOG) console.log(`  [${name}]`, m.text()); });
  await page.goto('http://localhost:5199/blockhollow/?auto=1&r=3', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__bh);
  await page.evaluate((n) => localStorage.setItem('blockhollow-profile', JSON.stringify({ pid: `test${n.toLowerCase()}${Math.random().toString(36).slice(2, 10)}`, name: n, joined: [] })), name);
  return page;
}
const until = (page, fn, arg, ms = 20000) => page.waitForFunction(fn, { timeout: ms, polling: 100 }, arg);
const ev = (page, fn, arg) => page.evaluate(fn, arg);
try {
  const A = await open('Alice'), B = await open('Bob');
  const realm = await ev(A, async () => { const p = JSON.parse(localStorage.getItem('blockhollow-profile')); const r = await fetch('http://localhost:2567/bh/realms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: p.pid, ownerName: p.name, name: 'Test Realm', seed: 'mp-test', mode: 'survival' }) }); return r.json(); });
  out.realm = realm.id;
  await ev(A, (c) => window.__bh.joinRealm(c), realm.id);
  await until(A, () => window.__bh.state === 'playing');
  await until(A, () => window.__bh.mp?.authority === true);
  await ev(B, (c) => window.__bh.joinRealm(c), realm.id);
  await until(B, () => window.__bh.state === 'playing');
  await sleep(800);
  out.roles = { a: await ev(A, () => window.__bh.mp.authority), b: await ev(B, () => window.__bh.mp.authority), aPeers: await ev(A, () => window.__bh.mp.peers.size), bPeers: await ev(B, () => window.__bh.mp.peers.size) };

  // Flat arena around Alice; Bob stands 3 blocks east facing her.
  const at = await ev(A, () => {
    const h = window.__bh, pl = h.player, w = h.world; h.unpause(); h.setTime(6000);
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y) + 2;
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) { w.set(x + dx, y - 1, z + dz, h.mk(h.B.grass)); for (let dy = 0; dy < 6; dy++) w.set(x + dx, y + dy, z + dz, 0); }
    pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = -Math.PI / 2; pl.pitch = 0; for (const e of h.ents.mobs) e.dead = true;
    return { x, y, z };
  });
  await sleep(1500);
  await ev(B, (s) => { const h = window.__bh, pl = h.player; h.unpause(); pl.body.set(s.x + 3.5, s.y, s.z + 0.5); pl.yaw = Math.PI / 2; pl.pitch = -0.1; }, at);
  await sleep(1200);
  out.blocks = await ev(B, (s) => { const w = window.__bh.world; return { floor: w.get(s.x, s.y - 1, s.z) >> 4 === window.__bh.B.grass, air: w.get(s.x + 2, s.y + 2, s.z) === 0 }; }, at);
  out.avatar = { aSeesBob: await ev(A, () => [...window.__bh.mp.peers.values()].map((p) => !!p.avatar?.pose && Math.round(p.avatar.x))) };

  // Alice places a pillar; Bob sees it.
  await ev(A, (s) => { const h = window.__bh; for (let dy = 0; dy < 3; dy++) h.world.set(s.x - 2, s.y + dy, s.z + 2, h.mk(h.B.oak_planks)); }, at);
  await sleep(700);
  out.pillar = await ev(B, (s) => { const h = window.__bh; return [0, 1, 2].map((dy) => h.world.get(s.x - 2, s.y + dy, s.z + 2) >> 4 === h.B.oak_planks); }, at);
  // Bob breaks one block; Alice sees air.
  await ev(B, (s) => window.__bh.world.set(s.x - 2, s.y + 2, s.z + 2, 0), at);
  await sleep(700);
  out.bobBreak = await ev(A, (s) => window.__bh.world.get(s.x - 2, s.y + 2, s.z + 2) === 0, at);

  // Alice's pig shows up for Bob as a puppet with the same network id.
  const pig = await ev(A, (s) => { const h = window.__bh, m = h.spawnMob('pig', s.x + 1.5, s.y, s.z + 0.5); m.frozen = true; m.customName = 'Wilbur'; return { nid: m.nid, hp: m.hp }; }, at);
  await until(B, (nid) => window.__bh.ents.mobs.some((m) => m.nid === nid && m.puppet), pig.nid);
  out.puppet = await ev(B, (nid) => { const m = window.__bh.ents.mobs.find((q) => q.nid === nid); return { kind: m.kind, name: m.customName, puppet: m.puppet, x: m.body.x.toFixed(1) }; }, pig.nid);
  // Bob hits it: Alice's pig loses health.
  await ev(B, (nid) => { const h = window.__bh, m = h.ents.mobs.find((q) => q.nid === nid); m.hurt(h.ents.h, 3, h.player.body.x, h.player.body.z, 0.4); m.lastPlayerHit = m.age; }, pig.nid);
  await sleep(600);
  out.hit = await ev(A, (p) => { const m = window.__bh.ents.mobs.find((q) => q.nid === p.nid); return { before: p.hp, after: m?.hp }; }, pig);
  // Bob right-clicks the pig with a lead: the host leashes it, Bob's lead is used up.
  await ev(B, (nid) => { const h = window.__bh, pl = h.player; pl.inv[0] = { id: 'lead', n: 2 }; pl.selected = 0; const m = h.ents.mobs.find((q) => q.nid === nid); h.mp.netUse(m, 0); }, pig.nid);
  await sleep(700);
  out.use = { bobLeads: await ev(B, () => window.__bh.player.inv[0]?.n), leashed: await ev(A, (nid) => window.__bh.ents.mobs.find((q) => q.nid === nid)?.leash, pig.nid) };

  // Alice drops diamonds on Bob's feet: only Bob gets them.
  await ev(A, (s) => { const h = window.__bh; h.ents.drop({ id: 'diamond', n: 5 }, s.x + 3.5, s.y + 0.5, s.z + 0.5, 0, 0, 0, 0); }, at);
  await sleep(1500);
  out.pickup = { bob: await ev(B, () => window.__bh.player.inv.filter((s) => s?.id === 'diamond').reduce((a, s) => a + s.n, 0)), alice: await ev(A, () => window.__bh.player.inv.filter((s) => s?.id === 'diamond').reduce((a, s) => a + s.n, 0)) };
  // Bob drops a stick: it lands in Alice's world (she runs items).
  await ev(B, (s) => { const h = window.__bh; h.ents.drop({ id: 'stick', n: 1 }, s.x - 4.5, s.y + 0.5, s.z - 4.5, 0, 0, 0, 40); }, at);
  await sleep(700);
  out.bobDrop = { onAlice: await ev(A, () => window.__bh.ents.list.filter((e) => e.stack?.id === 'stick' && !e.puppet).length), puppetOnBob: await ev(B, () => window.__bh.ents.list.filter((e) => e.stack?.id === 'stick' && e.puppet).length) };

  // Chest contents sync.
  await ev(A, (s) => { const h = window.__bh; h.world.set(s.x - 3, s.y, s.z - 2, h.mk(h.B.chest)); }, at);
  await sleep(300);
  await ev(A, (s) => { const h = window.__bh, key = `${s.x - 3},${s.y},${s.z - 2}`; const be = { type: 'chest', slots: Array(27).fill(null) }; be.slots[4] = { id: 'apple', n: 7 }; window.__bhBE = be; }, at);
  await ev(A, (s) => { const h = window.__bh, key = `${s.x - 3},${s.y},${s.z - 2}`; h.blockEntities.set(key, window.__bhBE); }, at);
  await sleep(800);
  out.chest = await ev(B, (s) => window.__bh.blockEntities.get(`${s.x - 3},${s.y},${s.z - 2}`)?.slots?.[4] ?? null, at);

  // Chat.
  await ev(B, () => { const h = window.__bh; h.mp.openChat(); const i = document.querySelector('.bh-chat input'); i.value = 'hello from bob'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  await sleep(500);
  out.chat = await ev(A, () => [...document.querySelectorAll('.bh-chat .log > div')].map((d) => d.textContent).slice(-3));

  // ── PvP: Bob punches Alice, then shoots her (his arrow shows up in her world as a ghost).
  await ev(A, (s) => { const h = window.__bh, pl = h.player; pl.body.set(s.x - 4.5, s.y, s.z - 3.5); pl.health = 20; pl.yaw = -Math.PI / 2; }, at);
  await ev(B, (s) => { const h = window.__bh, pl = h.player; pl.body.set(s.x - 2.5, s.y, s.z - 3.5); pl.yaw = Math.PI / 2; pl.pitch = -0.25; pl.inv[0] = { id: 'iron_sword', n: 1 }; pl.selected = 0; }, at);
  await sleep(600);
  await ev(B, () => { const h = window.__bh; for (let i = 0; i < 20; i++) h.tick(); h.input.left = h.input.leftHit = true; h.tick(); h.input.left = h.input.leftHit = false; });
  await sleep(500);
  const afterPunch = await ev(A, () => window.__bh.player.health);
  await sleep(700);
  let sawArrow = false;
  await ev(B, (s) => { const h = window.__bh, pl = h.player, [ex, ey, ez] = pl.eyePos(); h.ents.shoot(ex - 0.3, ey - 0.2, ez, -0.9, 0.05, 0, 4, true); }, at);
  for (let i = 0; i < 6 && !sawArrow; i++) { await sleep(60); sawArrow = await ev(A, () => window.__bh.ents.list.some((e) => e.constructor.name === 'Ghost' && e.kind === 'arrow')); }
  await sleep(600);
  out.pvp = { afterPunch, afterArrow: await ev(A, () => window.__bh.player.health), sawArrow };
  // ── Falling sand and lit TNT Bob causes show up for Alice while they fall / fizz.
  await ev(A, (s) => { const pl = window.__bh.player; pl.health = 20; pl.body.set(s.x - 6.5, s.y, s.z + 5.5); }, at);
  await ev(B, (s) => { const h = window.__bh; h.world.set(s.x + 5, s.y + 5, s.z + 5, h.mk(h.B.sand)); h.tick(); }, at);
  let sawSand = false; for (let i = 0; i < 8 && !sawSand; i++) { await sleep(50); sawSand = await ev(A, () => window.__bh.ents.list.some((e) => e.constructor.name === 'Ghost' && e.kind === 'falling')); }
  await sleep(1200);
  const landed = await ev(A, (s) => window.__bh.world.get(s.x + 5, s.y, s.z + 5) >> 4 === window.__bh.B.sand, at);
  await ev(B, (s) => { const h = window.__bh; h.sim.hooks.primeTnt(s.x + 6, s.y, s.z - 6, 30); }, at);
  let sawTnt = false; for (let i = 0; i < 8 && !sawTnt; i++) { await sleep(60); sawTnt = await ev(A, () => window.__bh.ents.list.some((e) => e.constructor.name === 'Ghost' && e.kind === 'tnt')); }
  await sleep(2500);
  out.ghosts = { sawSand, landed, sawTnt, crater: await ev(A, (s) => window.__bh.world.get(s.x + 6, s.y - 1, s.z - 6) === 0, at), ghostsLeft: await ev(A, () => window.__bh.ents.list.filter((e) => e.constructor.name === 'Ghost').length) };
  // ── Chests: one person at a time.
  const ck = await ev(A, (s) => `${s.x - 3},${s.y},${s.z - 2}`, at);
  await ev(A, (k) => { const h = window.__bh; h.mp.netOpen([k], () => h.screens.show('chest', h.blockEntities.get(k))); }, ck);
  await sleep(500);
  const aliceOpen = await ev(A, () => !!window.__bh.screens.open);
  await ev(B, (k) => { const h = window.__bh; h.mp.netOpen([k], () => h.screens.show('chest', h.blockEntities.get(k))); }, ck);
  await sleep(500);
  const bobBlocked = await ev(B, () => !window.__bh.screens.open && document.querySelector('.action')?.textContent);
  await ev(A, (k) => { const h = window.__bh; h.blockEntities.get(k).slots[5] = { id: 'gold_ingot', n: 3 }; h.screens.close(); }, ck);
  await sleep(500);
  await ev(B, (k) => { const h = window.__bh; h.mp.netOpen([k], () => h.screens.show('chest', h.blockEntities.get(k))); }, ck);
  await sleep(500);
  out.lock = { aliceOpen, bobBlocked, bobOpensAfter: await ev(B, () => !!window.__bh.screens.open), bobSeesGold: await ev(B, (k) => window.__bh.blockEntities.get(k)?.slots[5]?.n, ck) };
  await ev(B, () => window.__bh.screens.close());
  await ev(A, () => window.__bh.unpause()); await ev(B, () => window.__bh.unpause());
  // ── Riding: Bob mounts Alice's saddled horse, rides it east, gets off; Alice gets it back where he left it.
  const horse = await ev(A, (s) => { const h = window.__bh, m = h.spawnMob('horse', s.x + 4.5, s.y, s.z + 3.5); m.tamed = true; m.saddled = true; m.customName = 'Comet'; m.rebuild(h.ents.h); return m.nid; }, at);
  await until(B, (nid) => window.__bh.ents.mobs.some((m) => m.nid === nid && m.puppet), horse);
  await ev(B, (p) => { const h = window.__bh, pl = h.player; pl.inv[0] = null; pl.body.set(p.s.x + 2.5, p.s.y, p.s.z + 3.5); const m = h.ents.mobs.find((q) => q.nid === p.horse); h.mp.netUse(m, 0); }, { s: at, horse });
  await until(B, () => !!window.__bh.player.vehicle, null, 5000);
  const startX = await ev(B, () => window.__bh.player.vehicle.body.x);
  await ev(B, () => { const h = window.__bh; h.player.yaw = -Math.PI / 2; h.input.keys.add('KeyW'); });
  await sleep(1500);
  await ev(B, () => window.__bh.input.keys.delete('KeyW'));
  await sleep(400);
  const rode = await ev(B, () => { const v = window.__bh.player.vehicle; return { x: v.body.x, puppet: v.puppet }; });
  const aliceView = await ev(A, (nid) => { const m = window.__bh.ents.mobs.find((q) => q.nid === nid); return { x: m.body.x, puppet: m.puppet }; }, horse);
  await ev(A, (nid) => { const h = window.__bh, m = h.ents.mobs.find((q) => q.nid === nid), pl = h.player; pl.body.set(m.body.x + 2.5, m.body.y, m.body.z + 4.5); const dx = m.body.x - pl.body.x, dz = m.body.z - pl.body.z; pl.yaw = Math.atan2(-dx, -dz); pl.pitch = -0.1; }, horse);
  await sleep(700);
  await A.screenshot({ path: `${OUT}mp-ride-alice.png` });
  await ev(B, () => window.__bh.player.dismount());
  await sleep(800);
  out.ride = { startX: +startX.toFixed(1), riderX: +rode.x.toFixed(1), riderPuppet: rode.puppet, aliceX: +aliceView.x.toFixed(1), alicePuppetWhileRidden: aliceView.puppet,
    after: await ev(A, (nid) => { const m = window.__bh.ents.mobs.find((q) => q.nid === nid); return { x: +m.body.x.toFixed(1), puppet: m.puppet, name: m.customName, tamed: m.tamed }; }, horse), bobPuppetAfter: await ev(B, (nid) => window.__bh.ents.mobs.find((q) => q.nid === nid)?.puppet, horse) };
  await sleep(400);
  // ── Teleport to player: Bob walks far off; Alice picks him from Esc → Teleport to Player.
  await ev(B, (s) => { const pl = window.__bh.player; pl.creative = true; pl.flying = true; pl.body.set(s.x + 60.5, s.y + 30, s.z + 40.5); pl.body.vy = 0; }, at);
  await sleep(800);
  await ev(A, () => { const h = window.__bh; h.menus.pause(); document.getElementById('to-player').click(); });
  await sleep(200);
  const tpMenu = await ev(A, () => [...document.querySelectorAll('[id^=tp-]')].map((b) => b.textContent));
  await A.screenshot({ path: `${OUT}mp-teleport-menu.png` });
  await ev(A, () => document.getElementById('tp-0').click());
  await sleep(800);
  out.teleport = { bobAlive: await ev(B, () => window.__bh.player.alive), menu: tpMenu, alice: await ev(A, () => { const b = window.__bh.player.body; return [+b.x.toFixed(1), +b.y.toFixed(1), +b.z.toFixed(1)]; }), bob: await ev(B, () => { const b = window.__bh.player.body; return [+b.x.toFixed(1), +b.y.toFixed(1), +b.z.toFixed(1)]; }), bobChat: await ev(B, () => [...document.querySelectorAll('.bh-chat .log > *')].map((d) => d.textContent).filter((t) => t.includes('teleported')).slice(-1)[0] ?? null) };
  await ev(A, () => window.__bh.unpause());
  // Both back home, on the ground.
  await ev(A, (s) => { const pl = window.__bh.player; pl.body.set(s.x + 0.5, s.y, s.z + 0.5); pl.body.vy = 0; }, at);
  await ev(B, (s) => { const pl = window.__bh.player; pl.body.set(s.x + 1.5, s.y, s.z + 0.5); pl.body.vy = 0; pl.flying = false; pl.creative = false; pl.body.fallDist = 0; }, at);
  await sleep(600);
  // ── Disasters: both get the same tornado; each hears the other's site, and only one of them edits blocks.
  await ev(A, (s) => { const pl = window.__bh.player; pl.body.set(s.x + 0.5, s.y, s.z + 0.5); }, at);
  await ev(B, (s) => { const pl = window.__bh.player; pl.body.set(s.x + 1.5, s.y, s.z + 0.5); }, at);
  await ev(A, () => window.__bh.setWeather('tornado')); await ev(B, () => window.__bh.setWeather('tornado'));
  await sleep(3500);
  const dis = async (P) => ev(P, () => { const h = window.__bh, d = h.disasters; return { me: h.mp.sid, sites: [...d.sites.values()].map((s) => ({ owner: s.owner, x: s.x, z: s.z, kind: s.kind, editor: d.editor(s), funnel: !!s.mesh?.visible })) }; });
  const da = await dis(A), db = await dis(B);
  out.disasters = { sites: [da.sites.length, db.sites.length], editors: [...da.sites, ...db.sites].filter((s) => s.editor).length, funnels: [da.sites.filter((s) => s.funnel).length, db.sites.filter((s) => s.funnel).length], sameSpot: da.sites.every((s) => s.x === db.sites[0].x && s.z === db.sites[0].z) };
  await ev(A, () => window.__bh.setWeather(null)); await ev(B, () => window.__bh.setWeather(null));
  await sleep(400);
  await ev(A, (s) => { const pl = window.__bh.player; pl.body.set(s.x - 1.5, s.y, s.z + 0.5); pl.yaw = -Math.PI / 2; pl.pitch = -0.05; }, at);
  await sleep(800);
  await A.screenshot({ path: `${OUT}mp-alice.png` });
  await B.screenshot({ path: `${OUT}mp-bob.png` });

  // Alice leaves: Bob takes over the Overworld and the pig becomes his (same id, still named).
  await ev(A, async () => { await window.__bh.mp.leave(); });
  await until(B, () => window.__bh.mp.authority === true, null, 10000);
  await sleep(500);
  out.handover = await ev(B, (nid) => { const m = window.__bh.ents.mobs.find((q) => q.nid === nid); return m ? { puppet: m.puppet, name: m.customName, leash: m.leash } : null; }, pig.nid);
  // Bob leaves and rejoins: his diamonds are still in his inventory.
  await ev(B, () => { window.__bh.mp.savePlayer(); });
  await sleep(300);
  await ev(B, async () => { await window.__bh.mp.leave(); });
  await sleep(500);
  await ev(B, (c) => window.__bh.joinRealm(c), realm.id);
  await until(B, () => window.__bh.state === 'playing' && window.__bh.mp?.authority === true);
  out.rejoin = { diamonds: await ev(B, () => window.__bh.player.inv.filter((s) => s?.id === 'diamond').reduce((a, s) => a + s.n, 0)), pillar: await ev(B, (s) => window.__bh.world.get(s.x - 2, s.y + 1, s.z + 2) >> 4 === window.__bh.B.oak_planks, at) };
  await sleep(1500);
  out.persistedPig = await ev(B, (nid) => window.__bh.ents.mobs.some((m) => m.nid === nid), pig.nid);
  // Alice comes back while Bob is in the Nether: each runs their own dimension.
  await ev(B, () => window.__bh.travel('nether'));
  await until(B, () => window.__bh.world.dim === 'nether' && window.__bh.mp.authority === true, null, 15000);
  await ev(A, (c) => window.__bh.joinRealm(c), realm.id);
  await until(A, () => window.__bh.state === 'playing' && window.__bh.mp?.authority === true, null, 20000);
  await sleep(1000);
  out.dims = { alice: await ev(A, () => [window.__bh.world.dim, window.__bh.mp.authority]), bob: await ev(B, () => [window.__bh.world.dim, window.__bh.mp.authority]), aliceHasPig: await ev(A, (nid) => window.__bh.ents.mobs.some((m) => m.nid === nid && !m.puppet), pig.nid), bobSeesAlice: await ev(B, () => [...window.__bh.mp.peers.values()].some((p) => p.avatar)) };
} catch (e) { errors.push(`script: ${e.stack}`); }
console.log(JSON.stringify(out, null, 1));
console.log(errors.length ? `ERRORS (${errors.length}):\n${[...new Set(errors)].slice(0, 20).join('\n')}` : 'no page errors');
await Promise.race([browser.close(), sleep(3000)]);
process.exit(0);
