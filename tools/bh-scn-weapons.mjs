// Crossbow / trident / mace in the real game: SCRIPT=bh-scn-weapons.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('weapons-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const setup = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, w = h.world; h.unpause(); h.ents.clear(); h.setTime(6000); h.setRain(false); h.setThunder(false);
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y) + 3;
    for (let dx = -14; dx <= 14; dx++) for (let dz = -24; dz <= 10; dz++) { w.set(x + dx, y - 1, z + dz, h.mk(h.B.stone)); for (let dy = 0; dy < 30; dy++) w.set(x + dx, y + dy, z + dz, 0); }
    // A pool for Riptide, east of the arena.
    for (let dx = 6; dx <= 12; dx++) for (let dz = -3; dz <= 3; dz++) for (let dy = -3; dy <= -1; dy++) w.set(x + dx, y + dy, z + dz, h.mk(h.B.water));
    pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = 0; pl.pitch = 0; pl.health = 20;
    pl.inv.fill(null);
    pl.inv[0] = { id: 'crossbow', n: 1, e: { multishot: 1, quick_charge: 3 } }; pl.inv[1] = { id: 'arrow', n: 16 };
    pl.inv[2] = { id: 'trident', n: 1, e: { loyalty: 3, impaling: 5, channeling: 1 } }; pl.inv[3] = { id: 'mace', n: 1, e: { density: 5, wind_burst: 1 } };
    pl.inv[4] = { id: 'trident', n: 1, e: { riptide: 3 } }; pl.inv[5] = { id: 'crossbow', n: 1, e: { piercing: 4 } };
    pl.selected = 0; h.hud.hotbar(pl.inv, 0);
    return { x, y, z };
  });
  const T = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__bh.tick(); }, n);
  const press = () => page.evaluate(() => { const i = window.__bh.input; i.right = i.rightHit = true; });
  const release = () => page.evaluate(() => { const i = window.__bh.input; i.right = false; i.rightHit = false; });

  // ── Crossbow: Quick Charge III draws in 10 ticks, Multishot loads three, one click fires a fan of three.
  await press(); await T(5);
  await sleep(150); await shot('weapons-crossbow-draw');
  await T(6); await release(); await T(2);
  const loaded = await page.evaluate(() => { const pl = window.__bh.player; return { ch: pl.inv[0].ch, arrows: pl.inv[1]?.n, shown: pl.heldShown() }; });
  await sleep(150); await shot('weapons-crossbow-loaded');
  await press(); await T(1); await release();
  const fired = await page.evaluate(() => { const h = window.__bh; return { arrows: h.ents.list.filter((e) => e.constructor.name === 'Arrow').length, ch: h.player.inv[0].ch ?? 0, d: h.player.inv[0].d }; });
  await T(3); await sleep(100); await shot('weapons-multishot');
  await T(40);

  // ── Piercing IV: one arrow through a line of five zombies (hits the first five).
  const pierce = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear(); pl.selected = 5; pl.inv[1] = { id: 'arrow', n: 8 }; pl.yaw = 0; pl.pitch = 0;
    pl.body.set(x + 0.5, y, z + 0.5);
    const ms = []; for (let i = 0; i < 6; i++) { const m = h.spawnMob('zombie', x + 0.5, y, z - 4 - i * 1.6); m.hp = 100; ms.push(m); }
    const i = h.input; i.right = i.rightHit = true; for (let k = 0; k < 26; k++) { h.tick(); i.rightHit = false; } i.right = false; h.tick();
    // Line them up again right before the shot (they walk toward the player while it draws).
    ms.forEach((m, k) => { m.body.set(x + 0.5, y, z - 4 - k * 1.6); m.body.vx = m.body.vz = 0; m.hp = 100; m.hurtTime = 0; });
    const loadedP = pl.inv[5].ch;
    i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false;
    for (let k = 0; k < 4; k++) h.tick();
    return { loaded: loadedP, damage: ms.map((m) => +(100 - m.hp).toFixed(1)) };
  }, setup);

  // ── Trident: throw (Impaling V vs a guardian), Loyalty brings it back to the same slot.
  const trident = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear(); pl.selected = 2; pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = 0; pl.pitch = 0;
    const g = h.spawnMob('guardian', x + 0.5, y, z - 4); g.hp = 100; pl.pitch = -0.2;
    const i = h.input; i.right = i.rightHit = true; for (let k = 0; k < 12; k++) { h.tick(); i.rightHit = false; } i.right = false; h.tick();
    const gone = pl.inv[2] === null, thrown = h.ents.list.some((e) => e.constructor.name === 'ThrownTrident');
    let back = -1; for (let k = 0; k < 160; k++) { h.tick(); if (back < 0 && pl.inv[2]?.id === 'trident') back = k; }
    return { gone, thrown, guardianDamage: 100 - g.hp, back, slot: pl.inv[2]?.id, worn: pl.inv[2]?.d };
  }, setup);

  // ── Channeling in a thunderstorm: lightning on the target, which then burns.
  const storm = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear(); h.setRain(true); h.setThunder(true); pl.selected = 2; pl.yaw = 0; pl.pitch = 0;
    const m = h.spawnMob('cow', x + 0.5, y, z - 6); m.hp = 100; pl.body.set(x + 0.5, y, z + 0.5);
    const i = h.input; i.right = i.rightHit = true; for (let k = 0; k < 12; k++) { h.tick(); i.rightHit = false; m.body.set(x + 0.5, y, z - 6); } i.right = false;
    let bolt = false; for (let k = 0; k < 14; k++) { h.tick(); bolt ||= h.ents.list.some((e) => e.constructor.name === 'Lightning'); }
    return { thundering: h.thundering, bolt, fire: m.fire, damage: 100 - m.hp, fireBlocks: (() => { let n = 0; for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = -1; dy <= 1; dy++) if (h.world.id(x + dx, y + dy, z - 7 + dz) === h.B.fire) n++; return n; })() };
  }, setup);
  await T(1); await sleep(80); await shot('weapons-lightning');
  await page.evaluate(() => { const h = window.__bh; h.setRain(false); h.setThunder(false); for (const e of h.ents.list) if (e.constructor.name === 'Mob') e.dead = true; });
  await T(30);

  // Lightning converts a pig into a zombified piglin.
  const convert = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh; h.ents.clear(); for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) if (h.world.id(x + dx, y, z - 10 + dz) === h.B.fire) h.world.set(x + dx, y, z - 10 + dz, 0);
    h.spawnMob('pig', x + 0.5, y, z - 10); h.strike(x + 0.5, y, z - 10); for (let k = 0; k < 4; k++) h.tick();
    return h.ents.mobs.map((m) => m.kind);
  }, setup);

  // ── Riptide III: in water the throw launches the player instead.
  const rip = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear(); pl.selected = 4; pl.body.set(x + 9.5, y - 2.5, z + 0.5); pl.yaw = 0; pl.pitch = 1.45; for (let k = 0; k < 3; k++) h.tick();
    const y0 = pl.body.y, i = h.input; i.right = i.rightHit = true; for (let k = 0; k < 12; k++) { h.tick(); i.rightHit = false; } i.right = false; h.tick();
    let top = pl.body.y; const spin = pl.spin; for (let k = 0; k < 20; k++) { h.tick(); top = Math.max(top, pl.body.y); }
    // Dry land and no rain: nothing happens.
    pl.body.set(x + 0.5, y, z + 0.5); for (let k = 0; k < 40; k++) h.tick(); const dry0 = pl.body.y;
    i.right = i.rightHit = true; for (let k = 0; k < 12; k++) { h.tick(); i.rightHit = false; } i.right = false; h.tick(); h.tick();
    return { spin, rise: +(top - y0).toFixed(2), dryRise: +(pl.body.y - dry0).toFixed(2), kept: pl.inv[4]?.id };
  }, setup);

  // ── Mace: fall 10 blocks onto a zombie: smash damage, no fall damage, Wind Burst throws the player back up.
  const mace = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear(); pl.selected = 3; pl.health = 20; pl.inv[3].d = 0;
    const m = h.spawnMob('zombie', x + 0.5, y, z - 1.2); m.hp = 200; const by = h.spawnMob('zombie', x + 2.5, y, z - 1.2); by.hp = 200;
    pl.body.set(x + 0.5, y + 10, z + 0.5); pl.body.vy = 0; pl.yaw = 0; pl.pitch = -1.2; pl.sinceAttack = 100;
    let fall = 0; for (let k = 0; k < 40 && pl.body.y > y + 1.85; k++) { h.tick(); fall = pl.body.fallDist; }
    const i = h.input; i.left = i.leftHit = true; h.tick(); i.left = i.leftHit = false;
    const vy = pl.body.vy, hp = pl.health; for (let k = 0; k < 60; k++) h.tick();
    return { fall: +fall.toFixed(2), damage: 200 - m.hp, bystanderPushed: Math.hypot(by.body.vx, by.body.vz) > 0 || Math.abs(by.body.x - (x + 2.5)) > 0.3, launchVy: +vy.toFixed(2), healthAfterHit: hp, healthLater: pl.health };
  }, setup);

  // ── Drowned with a trident, in the pool.
  const drowned = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear(); h.setRain(false); pl.selected = 3; pl.body.set(x + 3.5, y, z + 3.5); pl.yaw = Math.atan2(-6, 3); pl.pitch = -0.55;
    for (let dx = 6; dx <= 12; dx++) for (let dz = -3; dz <= 3; dz++) h.world.set(x + dx, y - 1, z + dz, 0);
    const d = h.spawnMob('drowned', x + 9.5, y - 3, z + 0.5); d.hold(h.ents.h, 'trident'); d.rangedAim = 0;
    // And one up close on land, facing the camera.
    const near = h.spawnMob('drowned', x + 0.5, y, z - 2.5); near.hold(h.ents.h, 'trident'); near.yaw = near.pYaw = Math.PI; near.attackCd = 1e9;
    pl.body.set(x + 0.5, y, z + 1.5); pl.yaw = 0; pl.pitch = -0.1; h.setTime(14000); h.particles.clear();
    for (let dx = -6; dx <= 6; dx++) for (let dz = -14; dz <= 2; dz++) for (let dy = -1; dy <= 1; dy++) if (h.world.id(x + dx, y + dy, z + dz) === h.B.fire) h.world.set(x + dx, y + dy, z + dz, 0);
    h.tick();
    return { held: d.held, near: near.held };
  }, setup);
  await sleep(200); await shot('weapons-drowned');
  // Trident wind-up pose, a held lightning bolt, and the new item icons enlarged.
  await page.evaluate(() => { const h = window.__bh, pl = h.player; h.ents.clear(); pl.inv[2] = { id: 'trident', n: 1, e: { loyalty: 3 } }; pl.selected = 2; pl.pitch = 0; h.input.right = true; h.input.rightHit = true; });
  await T(12); await sleep(200); await shot('weapons-trident-charge');
  await page.evaluate(() => { const h = window.__bh; h.input.right = false; h.input.rightHit = false; h.player.bowCharge = 0; h.player.inv[0] = { id: 'crossbow', n: 1 }; h.player.selected = 0; });
  await T(4); await sleep(200); await shot('weapons-crossbow-idle');
  await page.evaluate(({ x, y, z }) => { const h = window.__bh, pl = h.player; pl.yaw = 0; pl.pitch = 0.15; pl.body.set(x + 0.5, y, z + 6.5); const bolt = h.strike(x + 2.5, y, z - 10); bolt.life = 100000; bolt.flashes = 0; bolt.visualOnly = true; }, setup);
  await sleep(250); await shot('weapons-bolt');
  await page.evaluate(() => {
    const ids = ['crossbow', 'crossbow_pulling_0', 'crossbow_pulling_1', 'crossbow_pulling_2', 'crossbow_arrow', 'trident', 'mace', 'heavy_core', 'breeze_rod'];
    const h = window.__bh; ids.forEach((id, i) => { h.player.inv[i] = { id, n: 1 }; }); h.hud.hotbar(h.player.inv, 0);
    const box = document.createElement('div'); box.id = 'icons'; box.style.cssText = 'position:fixed;left:20px;top:20px;display:flex;gap:10px;background:#8b8b8b;padding:10px;z-index:99999';
    for (const img of document.querySelectorAll('.bh-hud .hotbar img, .bh-hud .slot img')) { const c = img.cloneNode(); c.style.cssText = 'width:96px;height:96px;image-rendering:pixelated'; box.append(c); }
    document.body.append(box);
  });
  await sleep(200); await shot('weapons-icons');
  console.log(JSON.stringify({ loaded, fired, pierce, trident, storm, convert, rip, mace, drowned }, null, 1));
};
