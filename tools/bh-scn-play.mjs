// Title → creative world → a few staged shots.
export default async ({ page, shot, sleep }) => {
  await sleep(6000); await shot('title');
  await page.evaluate(() => window.__bh.start('shots', 'survival'));
  for (let i = 0; i < 60; i++) { if (await page.evaluate(() => window.__bh.state === 'playing')) break; await sleep(500); }
  await sleep(4000);
  await page.evaluate(() => { const b = window.__bh; b.setTime(2500); b.player.pitch = -0.2; b.player.yaw = 0.7; });
  await sleep(1500); await shot('play');
  await page.evaluate(() => { const b = window.__bh, p = b.player; p.inv[0] = { id: 'diamond_pickaxe', n: 1 }; p.inv[1] = { id: 'torch', n: 64 }; p.inv[2] = { id: 'oak_planks', n: 37 }; p.inv[3] = { id: 'apple', n: 5 }; p.inv[4] = { id: 'grass', n: 12 }; p.inv[5] = { id: 'iron_sword', n: 1, d: 100 }; p.inv[6] = { id: 'water_bucket', n: 1 }; p.inv[7] = { id: 'oak_stairs', n: 8 }; p.inv[8] = { id: 'chest', n: 2 }; p.health = 13; p.hunger = 15; b.hud.hotbar(p.inv, 0); p.pitch = -0.9; });
  await page.keyboard.press('F3');
  await sleep(800); await shot('hud');
  await page.keyboard.press('F3');
  await page.keyboard.press('KeyE'); await sleep(500); await page.mouse.move(700, 440); await sleep(300); await shot('inventory');
  await page.keyboard.press('Escape'); await sleep(300);
  await page.evaluate(() => { window.__bh.player.selected = 4; }); await sleep(600); await shot('held-block');
  console.log(JSON.stringify(await page.evaluate(() => { const b = window.__bh; return { state: b.state, pos: [b.player.body.x, b.player.body.y, b.player.body.z], ents: b.ents.list.length, paused: b.paused }; })));
};
