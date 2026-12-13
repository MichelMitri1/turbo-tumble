// Pressure plates in the real game: SCRIPT=bh-scn-plates.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('plates-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const S = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, w = h.world; h.unpause(); h.ents.clear(); h.setTime(6000); h.setRain(false); h.setThunder(false);
    h.settings && Object.keys(h.settings).filter((k) => k.startsWith('wx')).forEach((k) => { h.settings[k] = false; });
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y) + 3;
    for (let dx = -16; dx <= 16; dx++) for (let dz = -16; dz <= 16; dz++) { for (let dy = -4; dy < 0; dy++) w.set(x + dx, y + dy, z + dz, h.mk(dy === -1 ? h.B.stone : h.B.dirt)); for (let dy = 0; dy < 20; dy++) w.set(x + dx, y + dy, z + dz, 0); }
    pl.body.set(x + 0.5, y, z + 6.5); pl.health = 20; pl.inv.fill(null);
    // A row of doorways along x, each with a plate in front (+z side): oak door, iron door, iron trapdoor in the floor, gate.
    const put = (k, dx, dy, dz, m = 0) => w.set(x + dx, y + dy, z + dz, h.mk(h.B[k], m));
    put('oak_door', -6, 0, 0, 0); put('oak_door', -6, 1, 0, 8); put('stone_pressure_plate', -6, 0, 1);
    put('iron_door', -2, 0, 0, 0); put('iron_door', -2, 1, 0, 8); put('stone_pressure_plate', -2, 0, 1);
    put('oak_fence_gate', 2, 0, 0, 0); put('oak_pressure_plate', 2, 0, 1);
    put('iron_trapdoor', 6, -1, 0, 0); put('heavy_weighted_pressure_plate', 6, 0, 1);
    put('light_weighted_pressure_plate', 10, 0, 1); put('stone_pressure_plate', 12, 0, 1);
    // TNT under the block a plate sits on.
    put('tnt', 0, -2, -8); put('stone_pressure_plate', 0, 0, -8);
    return { x, y, z };
  });
  const T = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__bh.tick(); }, n);
  const state = () => page.evaluate(({ x, y, z }) => {
    const w = window.__bh.world, m = (dx, dy, dz) => w.get(x + dx, y + dy, z + dz) & 15;
    return { oakPlate: m(-6, 0, 1), oakDoor: !!(m(-6, 0, 0) & 4), oakTop: !!(m(-6, 1, 0) & 4), ironPlate: m(-2, 0, 1), ironDoor: !!(m(-2, 0, 0) & 4), ironTop: !!(m(-2, 1, 0) & 4), gatePlate: m(2, 0, 1), gate: !!(m(2, 0, 0) & 4), heavy: m(6, 0, 1), trapdoor: !!(m(6, -1, 0) & 4), light: m(10, 0, 1), stoneItems: m(12, 0, 1) };
  }, S);
  const stand = (dx, dz) => page.evaluate(({ x, y, z, dx, dz }) => { const b = window.__bh.player.body; b.set(x + dx + 0.5, y, z + dz + 0.5); b.vx = b.vy = b.vz = 0; }, { ...S, dx, dz });
  const r = {};
  r.idle = await state();
  await stand(-6, 1); await T(2); r.onOak = await state();
  await stand(-6, 4); await T(2); r.justLeft = await state(); await T(25); r.leftOak = await state();
  await stand(-2, 1); await T(2); r.onIron = await state(); await stand(-2, 4); await T(25); r.leftIron = await state();
  // Iron doors ignore hands; oak ones don't.
  r.handIron = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player, i = h.input, click = () => { i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false; h.tick(); };
    pl.body.set(x - 2 + 0.5, y, z + 2.5); pl.yaw = 0; pl.pitch = -Math.atan2(1.62 - 0.5, 2); click();
    const iron = !!(h.world.get(x - 2, y, z) & 4);
    pl.body.set(x - 6 + 0.5, y, z + 2.5); click();
    const oak = !!(h.world.get(x - 6, y, z) & 4); click();
    return { ironOpenedByHand: iron, oakOpenedByHand: oak };
  }, S);
  await stand(0, 10);
  // Items: a wooden plate (gate) takes them, a stone plate doesn't; weighted plates count entities.
  r.items = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, drop = (dx, k) => h.ents.drop({ id: k, n: 1 }, x + dx + 0.5, y + 0.3, z + 1.5, 0, 0, 0, 10);
    drop(2, 'stick');
    for (const k of ['dirt', 'stick', 'cobblestone', 'sand']) drop(10, k);
    for (const k of ['dirt', 'stick', 'cobblestone']) drop(6, k);
    drop(12, 'stick');
    for (let i = 0; i < 40; i++) h.tick();
    return { items: h.ents.list.filter((e) => e.constructor.name === 'ItemEntity').length };
  }, S);
  r.withItems = await state();
  await sleep(300); await page.evaluate(({ x, y, z }) => { const pl = window.__bh.player; pl.body.set(x + 2.5, y + 4, z + 9.5); pl.yaw = 0; pl.pitch = -0.45; pl.flying = true; }, S); await T(3); await sleep(500); await shot('plates-row');
  // TNT: stepping on the plate above lights it.
  await stand(0, -8); await T(2);
  r.tnt = await page.evaluate(({ x, y, z }) => ({ tntBlock: window.__bh.world.id(x, y - 2, z - 8) === window.__bh.B.tnt, primed: window.__bh.ents.list.some((e) => e.constructor.name === 'Tnt') }), S);
  // A plate pops off when the block under it goes.
  r.pop = await page.evaluate(({ x, y, z }) => { const h = window.__bh; h.player.body.set(x + 0.5, y, z + 12.5); h.ents.clear(); h.world.set(x + 12, y - 1, z + 1, 0); for (let i = 0; i < 4; i++) h.tick(); return { plate: h.defs[h.world.id(x + 12, y, z + 1)].key, dropped: h.ents.list.some((e) => e.stack?.id === 'stone_pressure_plate') }; }, S);
  console.log(JSON.stringify(r, null, 1));
};
