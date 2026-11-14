// PORT=5200 SCRIPT=bh-scn-teleport.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('teleport-menu', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const first = await page.evaluate(() => {
    const h = window.__bh, p = h.player, w = h.world, b = p.body;
    h.menus.pause();
    const noDeath = h.menus.el.querySelector('#last-death').disabled;
    const [wx, wz] = w.gen.findSpawn();
    h.menus.el.querySelector('#spawn-point').click();
    const worldSpawn = Math.abs(b.x - wx - .5) < .001 && Math.abs(b.z - wz - .5) < .001;
    const x = Math.floor(b.x), z = Math.floor(b.z), y = 96;
    for (let dx = -2; dx <= 16; dx++) for (let dz = -2; dz <= 4; dz++) {
      w.set(x + dx, y - 1, z + dz, h.mk(h.B.stone));
      for (let dy = 0; dy < 5; dy++) w.set(x + dx, y + dy, z + dz, 0);
    }
    b.set(x + .5, y, z + .5); p.invuln = 0; p.hurt(100);
    const deathRecorded = !p.alive && p.lastDeath?.dim === 'overworld' && p.lastDeath.pos.join() === [x + .5, y, z + .5].join();
    p.respawn(x + 5.5, y, z + .5);
    p.health = 13; p.hunger = 11; p.inv[0] = { id: 'diamond', n: 3 }; p.xpTotal = 17; p.xpLevel = 2;
    b.vx = 3; b.vy = -2; b.vz = 1; b.fallDist = 20; b.h = .6; p.swimming = true;
    h.menus.pause(); const enabled = !h.menus.el.querySelector('#last-death').disabled;
    h.menus.el.querySelector('#last-death').click();
    const returnDeath = b.x === x + .5 && b.y === y && b.z === z + .5;
    const resetMotion = b.vx === 0 && b.vy === 0 && b.vz === 0 && b.fallDist === 0 && b.h === 1.8 && !p.swimming;
    const keepStats = p.health === 13 && p.hunger === 11 && p.xpTotal === 17 && p.inv[0]?.id === 'diamond' && p.inv[0].n === 3;
    const resumed = h.menus.current === '' && !h.paused;
    w.set(x + 12, y, z, h.mk(h.B.bed)); h.setTime(6000);
    p.operate({ x: x + 12, y, z, v: h.mk(h.B.bed) });
    const bedSet = p.spawn?.[0] === x + 12.5 && p.lastSpawn?.[0] === x + 12.5;
    h.menus.pause(); h.menus.el.querySelector('#spawn-point').click();
    const returnSpawn = b.x === x + 12.5 && b.y === y + 1 && b.z === z + .5;
    w.set(x + 12, y, z, 0); p.spawn = null; b.set(x + .5, y, z + .5);
    h.menus.pause(); h.menus.el.querySelector('#spawn-point').click();
    const rememberedSpawn = b.x === x + 12.5 && b.y === y + 1;
    // Real dimension travel, real death, then return using the new menu action.
    h.travel('nether'); const n = [b.x, b.y, b.z]; p.invuln = 0; p.health = 20; p.hurt(100);
    const netherDeath = p.lastDeath.dim === 'nether' && p.lastDeath.pos.join() === n.join();
    p.respawn(...n); h.travel('overworld');
    h.menus.pause(); h.menus.el.querySelector('#last-death').click();
    const crossDimension = h.world.dim === 'nether' && Math.hypot(b.x - n[0], b.y - n[1], b.z - n[2]) < .001;
    h.menus.pause(); h.menus.el.querySelector('#spawn-point').click();
    const crossDimensionSpawn = h.world.dim === 'overworld' && b.x === x + 12.5 && b.z === z + .5;
    const save = h.captureSave(); window.__teleportSave = save;
    const saved = save.player.lastDeath?.dim === 'nether' && save.player.lastSpawn?.[0] === x + 12.5;
    return { noDeath, worldSpawn, deathRecorded, enabled, returnDeath, resetMotion, keepStats, resumed, bedSet, returnSpawn, rememberedSpawn, netherDeath, crossDimension, crossDimensionSpawn, saved };
  });
  for (const [name, ok] of Object.entries(first)) if (!ok) throw new Error(`Teleport: ${name}`);
  await page.evaluate(() => window.__bh.restore(window.__teleportSave));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  const restored = await page.evaluate(() => {
    const h = window.__bh, s = window.__teleportSave.player;
    return JSON.stringify(h.player.lastDeath) === JSON.stringify(s.lastDeath) && JSON.stringify(h.player.lastSpawn) === JSON.stringify(s.lastSpawn);
  });
  if (!restored) throw new Error('Teleport locations lost after save/reload');
  await page.evaluate(() => {
    const save = window.__bh.captureSave(); delete save.player.lastDeath; delete save.player.lastSpawn;
    save.player.spawn = [save.player.pos[0], save.player.pos[1] - .4, save.player.pos[2]];
    window.__oldTeleportSave = save; window.__bh.restore(save);
  });
  await page.waitForFunction(() => window.__bh.state === 'playing');
  const oldSave = await page.evaluate(() => {
    const h = window.__bh; h.menus.pause();
    return h.player.lastDeath === null && JSON.stringify(h.player.lastSpawn) === JSON.stringify(window.__oldTeleportSave.player.spawn) && h.menus.el.querySelector('#last-death').disabled;
  });
  if (!oldSave) throw new Error('Old save compatibility failed');
  console.log('Teleport menu passed:', { ...first, restored, oldSave });
  await sleep(200); await shot('teleport-pause-menu');
};
