// PORT=5200 SCRIPT=bh-scn-fishing.mjs node tools/bh-shots.mjs 'r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('fishing-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const checks = await page.evaluate(async () => {
    const h = window.__bh, p = h.player, w = h.world; h.menus.hide(); h.ents.clear(); h.setTime(6000); h.setRain(false);
    const { Hand } = await import('/src/voxel/render/hand.ts');
    const { items } = await import('/src/voxel/items.ts');
    const testHand = new Hand(h.r); testHand.tick('diamond_sword', false);
    const pose = (acting, id = 'diamond_sword') => {
      testHand.update(h.r.camera, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, acting, id);
      testHand.equipment('shield', false, false, 1, 0);
    };
    pose(false);
    const hiddenSwimming = !testHand.item.visible && !testHand.offItem.visible && testHand.swimArms.every(a => a.visible);
    pose(true);
    const instantAttack = testHand.item.visible && testHand.offItem.visible && testHand.swimArms.every(a => !a.visible) && testHand.equip === 1;
    pose(true, 'iron_sword');
    const instantSwap = testHand.shownId === 'iron_sword' && testHand.item.visible;
    pose(false, 'iron_sword'); const rehide = !testHand.item.visible;
    testHand.root.removeFromParent(); testHand.armMat.dispose(); testHand.itemMat.dispose(); testHand.offMat.dispose();
    const x = Math.floor(p.body.x), z = Math.floor(p.body.z), y = Math.max(70, Math.ceil(p.body.y) + 4);
    for (let dx = -8; dx <= 8; dx++) for (let dz = -15; dz <= 7; dz++) {
      w.set(x + dx, y - 1, z + dz, h.mk(h.B.stone));
      for (let dy = 0; dy < 6; dy++) w.set(x + dx, y + dy, z + dz, dz <= 0 && dy < 3 ? h.mk(h.B.water) : 0);
      if (dz > 0) for (let dy = 0; dy < 3; dy++) w.set(x + dx, y + dy, z + dz, h.mk(h.B.stone));
    }
    const shore = () => { p.body.set(x + .5, y + 3, z + 3.5); p.body.vx = p.body.vy = p.body.vz = 0; p.body.inWater = false; p.flying = false; p.yaw = 0; p.pitch = -.3; p.hunger = p.health = 20; };
    shore(); p.inv[0] = { id: 'fishing_rod', n: 1 }; p.inv[40] = null; p.selected = 0;
    const input = { keys: new Set(), left: false, right: false, leftHit: false, rightHit: false };
    const click = () => { input.right = input.rightHit = true; p.tick(input, true); input.right = false; };
    click(); const hook = p.fishing;
    const cast = hook && h.ents.list.includes(hook) && hook.state === 'flying' && !p.inv[0].d;
    // Holding use must never automatically reel or recast.
    input.right = true; for (let i = 0; i < 10; i++) { p.tick(input, true); h.ents.tick(); } input.right = false;
    const heldUse = p.fishing === hook && !hook.dead;
    for (let i = 0; i < 80 && hook.state === 'flying'; i++) h.ents.tick();
    const float = hook.state === 'bobbing' && Number.isFinite(hook.body.y);
    // Keep a cast afloat through an entire natural wait, approach and bite cycle.
    let naturalBite = false;
    for (let i = 0; i < 900; i++) { h.ents.tick(); if (hook.clock.bite > 0) { naturalBite = true; break; } }
    const openWater = hook.clock.openWater;
    const oldXp = p.xpTotal; click();
    const drops = h.ents.list.filter(e => e.constructor.name === 'ItemEntity');
    const catchLoot = drops.length === 1 && !!items[drops[0].stack.id] && drops[0].stack.n >= 1;
    const catchDamage = p.inv[0]?.d === 1 && hook.dead && p.fishing === null;
    const xp = h.ents.list.filter(e => e.constructor.name === 'XpOrb').reduce((sum, e) => sum + e.value, 0);
    const experience = xp >= 1 && xp <= 6 && p.xpTotal === oldXp;
    // Empty reeling costs nothing; a ground snag costs two.
    shore(); click(); const empty = p.fishing; click(); const emptyReel = empty.dead && p.inv[0].d === 1;
    click(); p.fishing.body.onGround = true; click(); const groundReel = p.inv[0].d === 3;
    // Swapping away with neither hand holding a rod cancels the entity.
    click(); const cancel = p.fishing; p.inv[1] = { id: 'stick', n: 1 }; p.selected = 1; cancel.tick(h.ents.h);
    const cancelSwap = cancel.dead;
    // Offhand casting works and uses that rod's durability on retrieval.
    p.tick(input, true); p.selected = 2; p.inv[2] = null; p.inv[40] = { id: 'fishing_rod', n: 1 };
    click(); const off = p.fishing; off.body.onGround = true; click();
    const offhand = off.dead && p.inv[40].d === 2;
    // Hook a dropped item and a living mob; reeling applies pull and the proper costs.
    p.inv[40] = null; p.selected = 0; shore(); click();
    const item = h.ents.drop({ id: 'stick', n: 1 }, p.body.x, p.body.y, p.body.z - 4);
    p.fishing.hooked = item; p.fishing.tick(h.ents.h); const before = item.body.vz; click();
    const pullItem = p.inv[0].d === 6 && item.body.vz > before;
    h.spawnMob('pig', p.body.x, p.body.y, p.body.z - 4); const pig = h.ents.mobs.find(m => m.kind === 'pig');
    click(); p.fishing.hooked = pig; p.fishing.tick(h.ents.h); click(); const pullMob = p.inv[0].d === 11 && pig.body.vz > 0;
    // Survival breaks a rod exactly on the 64th damage point.
    p.inv[0] = { id: 'fishing_rod', n: 1, d: 63 }; click(); p.fishing.clock.bite = 20; click(); const breakRod = p.inv[0] === null;
    // A cast cannot persist after death or after leaving the 32-block tether range.
    p.inv[0] = { id: 'fishing_rod', n: 1 }; click(); const rangeHook = p.fishing; rangeHook.body.x += 40; rangeHook.tick(h.ents.h); const range = rangeHook.dead;
    p.tick(input, true); click(); const deathHook = p.fishing; p.alive = false; deathHook.tick(h.ents.h); const death = deathHook.dead; p.alive = true;
    // Leave a clean live cast for the visual check.
    h.ents.clear(); p.fishing = null; shore(); p.inv[0] = { id: 'fishing_rod', n: 1, e: { lure: 3, luck_of_the_sea: 3 } }; click();
    for (let i = 0; i < 80 && p.fishing.state === 'flying'; i++) h.ents.tick();
    p.pitch = -.22; p.swinging = false; p.swing = p.pSwing = 0; h.hud.actionbar('', 0);
    h.hud.hotbar(p.inv, p.selected);
    return { hiddenSwimming, instantAttack, instantSwap, rehide, cast, heldUse, float, naturalBite, openWater, catchLoot, catchDamage, experience, emptyReel, groundReel, cancelSwap, offhand, pullItem, pullMob, breakRod, range, death };
  });
  console.log('Fishing browser checks:', checks);
  for (const [name, ok] of Object.entries(checks)) if (!ok) throw new Error(`Fishing regression: ${name}`);
  await page.evaluate(() => window.__bh.unpause());
  await sleep(800); await shot('fishing-cast');
};
