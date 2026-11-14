// Enchanting in the real game: SCRIPT=bh-scn-enchant.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('enchant-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const setup = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, w = h.world; h.unpause(); h.ents.clear(); h.setTime(6000); h.setRain(false);
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y) + 2;
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) { w.set(x + dx, y - 1, z + dz, h.mk(h.B.stone)); for (let dy = 0; dy < 6; dy++) w.set(x + dx, y + dy, z + dz, 0); }
    const tx = x, tz = z - 4;
    w.set(tx, y, tz, h.mk(h.B.enchanting_table));
    // 15 shelves: the full ring on the bottom row except one gap, and a few on top.
    let placed = 0;
    for (let dy = 0; dy <= 1; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) !== 2 && Math.abs(dz) !== 2) continue; if (dz === 2 && Math.abs(dx) <= 1) continue; if (placed >= 15) continue;
      w.set(tx + dx, y + dy, tz + dz, h.mk(h.B.bookshelf)); placed++;
    }
    w.set(x + 3, y, z - 1, h.mk(h.B.anvil)); w.set(x - 3, y, z - 1, h.mk(h.B.grindstone));
    pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = 0; pl.pitch = -0.25;
    pl.addXp(1395); // exactly level 30
    pl.inv[0] = { id: 'diamond_sword', n: 1 }; pl.inv[1] = { id: 'lapis', n: 64 }; pl.inv[2] = { id: 'book', n: 5 }; pl.inv[3] = { id: 'experience_bottle', n: 16 };
    pl.selected = 0; h.hud.hotbar(pl.inv, 0);
    return { level: pl.xpLevel, shelves: pl.shelves(tx, y, tz), table: [tx, y, tz] };
  });
  for (let i = 0; i < 60; i++) await page.evaluate(() => window.__bh.tick());
  await sleep(400); await shot('enchant-world');
  // Open the table and put a sword + lapis in.
  await page.evaluate(({ table }) => {
    const h = window.__bh, pl = h.player, s = h.screens;
    s.show('enchanting', undefined, { shelves: pl.shelves(...table) });
    s.ench[0] = pl.inv[0]; pl.inv[0] = null; s.ench[1] = pl.inv[1]; pl.inv[1] = null; s.refresh();
  }, setup);
  await sleep(300);
  const opt = await page.$('.ench-opt[data-o="2"]'); const box = await opt.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await sleep(200);
  await shot('enchant-table');
  const offer = await page.evaluate(() => ({ costs: [...document.querySelectorAll('.ench-opt .cost')].map((e) => e.textContent), tip: document.querySelector('.bh-tip')?.textContent }));
  await page.mouse.down(); await page.mouse.up(); await sleep(150);
  const after = await page.evaluate(() => { const h = window.__bh, s = h.screens; return { sword: s.ench[0], lapis: s.ench[1]?.n, level: h.player.xpLevel }; });
  // Anvil: sword + a Mending book, renamed.
  await page.evaluate(() => {
    const h = window.__bh, s = h.screens, sword = s.ench[0]; s.close();
    const i = h.player.inv.findIndex((v) => v?.id === 'diamond_sword'); h.player.inv[i] = null;
    h.player.anvilAt = null; s.show('anvil'); s.anv[0] = sword; s.anv[1] = { id: 'enchanted_book', n: 1, e: { mending: 1, unbreaking: 3 } }; s.refresh();
    const field = document.querySelector('.anv-name'); field.value = 'Starfall'; field.dispatchEvent(new Event('input'));
  });
  await sleep(200);
  const outEl = await page.$('.slot.anvil_out'); const ob = await outEl.boundingBox();
  await page.mouse.move(ob.x + ob.width / 2, ob.y + ob.height / 2); await sleep(200);
  await shot('enchant-anvil');
  const anvil = await page.evaluate(() => { const s = window.__bh.screens; return { out: s.anvOut[0], cost: document.querySelector('.anv-cost')?.textContent }; });
  await page.mouse.down(); await page.mouse.up(); await sleep(100);
  const took = await page.evaluate(() => { const s = window.__bh.screens; const c = s.cursor; s.close(); return { cursor: c, level: window.__bh.player.xpLevel }; });
  // Grindstone strips the non-curse enchantments and pays XP.
  const ground = await page.evaluate(() => {
    const h = window.__bh, s = h.screens; s.show('grindstone'); s.grindIn[0] = { id: 'iron_pickaxe', n: 1, e: { efficiency: 4, vanishing_curse: 1 } }; s.refresh();
    const out = s.grindOut[0]; return { out };
  });
  await sleep(150); await shot('enchant-grindstone');
  await page.evaluate(() => window.__bh.screens.close());
  // XP orbs: a kill by the player drops orbs that fly to them.
  const xp = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, before = pl.xpTotal; const b = pl.body;
    const m = h.spawnMob('zombie', b.x + 1.5, b.y, b.z); m.lastPlayerHit = m.age; m.hurt(h.ents.h, 100, b.x, b.z, 0);
    for (let i = 0; i < 60; i++) h.tick();
    return { gained: pl.xpTotal - before, orbsLeft: h.ents.list.filter((e) => e.constructor.name === 'XpOrb').length };
  });
  // Hotbar glint + XP bar.
  await page.evaluate(() => { const h = window.__bh, pl = h.player; pl.inv[0] = { id: 'diamond_pickaxe', n: 1, e: { efficiency: 5 } }; pl.selected = 0; h.hud.hotbar(pl.inv, 0); for (let i = 0; i < 10; i++) h.tick(); });
  await sleep(400); await shot('enchant-hud');
  // Close-up: within three blocks the book turns, opens and runes stream in from the shelves.
  await page.evaluate(({ table }) => { const h = window.__bh, pl = h.player; pl.body.set(table[0] + 0.5, table[1], table[2] + 2.7); pl.yaw = 0; pl.pitch = -0.35; for (let i = 0; i < 30; i++) h.tick(); }, setup);
  for (let i = 0; i < 8; i++) { await page.evaluate(() => window.__bh.tick()); await sleep(50); }
  await shot('enchant-book');
  console.log(JSON.stringify({ setup, offer, after, anvil, took, ground, xp }, null, 1));
};
