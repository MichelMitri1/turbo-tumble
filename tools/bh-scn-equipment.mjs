// Existing browser harness: SCRIPT=bh-scn-equipment.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('equipment-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const checks = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, w = h.world; h.menus.hide(); h.ents.clear();
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y);
    for (let dx = -6; dx <= 6; dx++) for (let dz = -12; dz <= 8; dz++) {
      w.set(x + dx, y - 1, z + dz, h.mk(h.B.stone));
      for (let dy = 0; dy < 6; dy++) w.set(x + dx, y + dy, z + dz, 0);
    }
    pl.body.set(x + .5, y, z + .5); pl.health = 20; pl.invuln = 0; pl.hurt(10);
    const unarmored = pl.health === 10;
    ['boots', 'leggings', 'chestplate', 'helmet'].forEach((part, i) => pl.inv[36 + i] = { id: `iron_${part}`, n: 1 });
    pl.health = 20; pl.invuln = 0; pl.hurt(10);
    const armor = pl.health === 14 && pl.inv.slice(36, 40).every(s => s.d === 2);
    for (let i = 36; i < 40; i++) pl.inv[i] = null;
    pl.inv[0] = { id: 'iron_sword', n: 1 }; pl.inv[40] = { id: 'shield', n: 1 }; pl.selected = 0;
    pl.health = 20; pl.invuln = 0; pl.yaw = 0; h.input.right = true;
    for (let i = 0; i < 6; i++) pl.tick(h.input, true);
    const raising = pl.blocking && pl.blockTicks === 6;
    h.ents.shoot(x + .5, y + 1, z - 6, 0, 0, 1.6, 4, false);
    for (let i = 0; i < 8; i++) h.ents.tick();
    const shield = pl.health === 20 && pl.inv[40].d === 5;
    pl.blocking = false; pl.blockTicks = 0; pl.invuln = 0;
    h.ents.shoot(x + .5, y + 1, z - 6, 0, 0, 1.6, 4, false);
    for (let i = 0; i < 8; i++) h.ents.tick();
    const arrow = pl.health === 16;
    pl.health = 20; pl.invuln = 0;
    for (let yy = y; yy < y + 3; yy++) w.set(x, yy, z - 3, h.mk(h.B.stone));
    h.ents.shoot(x + .5, y + 1, z - 6, 0, 0, 1.6, 4, false);
    for (let i = 0; i < 8; i++) h.ents.tick();
    const walls = pl.health === 20;
    h.ents.clear();
    for (let yy = y; yy < y + 3; yy++) w.set(x, yy, z - 3, 0);
    h.setTime(18000); h.spawnMob('skeleton', x + .5, y, z - 9);
    const skeleton = h.ents.list[0]; for (let i = 0; i < 22; i++) skeleton.tick(h.ents.h);
    const ranged = h.ents.list.some(e => e.constructor.name === 'Arrow'); h.ents.clear();
    for (let dx = 2; dx <= 5; dx++) for (let dz = 2; dz <= 5; dz++) for (let yy = y; yy < y + 3; yy++) w.set(x + dx, yy, z + dz, h.mk(h.B.water));
    h.spawnMob('cod', x + 3.5, y + 1, z + 3.5);
    const fish = h.ents.list[0]; for (let i = 0; i < 100; i++) fish.tick(h.ents.h);
    h.input.right=false;h.input.keys.add('ShiftLeft');pl.blocking=false;pl.blockTicks=0;pl.inv[40]={id:'shield',n:1};pl.health=20;pl.invuln=0;
    for(let i=0;i<5;i++)pl.tick(h.input,true);
    pl.hurt(4,pl.body.x,pl.body.z-5,'skeleton');
    const crouch=pl.sneaking&&pl.blocking&&pl.blockTicks===5&&pl.health===20&&pl.inv[40].d===5;
    h.input.keys.delete('ShiftLeft');pl.tick(h.input,true);
    const standReleases=!pl.blocking&&pl.blockTicks===0;
    return { unarmored, armor, raising, shield, arrow, walls, ranged, fish: fish.hp === 3 && fish.body.inWater,crouch,standReleases };
  });
  for (const [name, ok] of Object.entries(checks)) if (!ok) throw new Error(`Equipment regression: ${name}`);
  console.log('Equipment browser checks passed:', checks);
};
