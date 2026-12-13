// Boats in the real game: SCRIPT=bh-scn-boats.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('boats-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const setup = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, w = h.world; h.unpause(); h.ents.clear(); h.setTime(6000); h.setRain(false); h.setThunder(false);
    h.settings && Object.keys(h.settings).filter((k) => k.startsWith('wx')).forEach((k) => { h.settings[k] = false; });
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y) + 3;
    // A 40×60 lake 3 deep south of a grass shore, and a strip of ice beside it.
    for (let dx = -24; dx <= 24; dx++) for (let dz = -64; dz <= 6; dz++) {
      const lake = dz < -2 && dz > -62 && dx > -18 && dx < 14, ice = dx >= 16 && dz < -2;
      for (let dy = -5; dy < 0; dy++) w.set(x + dx, y + dy, z + dz, h.mk(lake && dy >= -3 ? h.B.water : h.B.dirt));
      if (ice) w.set(x + dx, y - 1, z + dz, h.mk(h.B.packed_ice));
      else if (!lake) w.set(x + dx, y - 1, z + dz, h.mk(h.B.grass));
      for (let dy = 0; dy < 30; dy++) w.set(x + dx, y + dy, z + dz, 0);
    }
    pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = 0; pl.pitch = 0; pl.health = 20; pl.inv.fill(null); pl.selected = 0;
    return { x, y, z };
  });
  const T = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__bh.tick(); }, n);
  const right = () => page.evaluate(() => { const i = window.__bh.input; i.right = i.rightHit = true; window.__bh.tick(); i.right = i.rightHit = false; });

  // ── Place on the water, facing where we look.
  const placed = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; pl.body.set(x + 0.5, y, z - 1.5); pl.yaw = 0; pl.pitch = -0.5; pl.inv[0] = { id: 'oak_boat', n: 1 }; pl.selected = 0;
    const i = h.input; i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false;
    const b = h.ents.mobs.find((m) => m.kind === 'boat');
    return b ? { variant: b.variant, y: +b.body.y.toFixed(2), left: pl.inv[0]?.n ?? 0 } : null;
  }, setup);
  await T(40);
  const floating = await page.evaluate(({ y }) => { const b = window.__bh.ents.mobs.find((m) => m.kind === 'boat'); return { y: +b.body.y.toFixed(2), surface: y - 0.1, vy: +b.body.vy.toFixed(3) }; }, setup);
  // ── Get in and paddle.
  const ride = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, b = h.ents.mobs.find((m) => m.kind === 'boat'); pl.inv[0] = null; pl.pitch = -0.6;
    const i = h.input; i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false;
    const riding = pl.vehicle === b, z0 = b.body.z; i.keys.add('KeyW'); let top = 0;
    for (let k = 0; k < 80; k++) { h.tick(); top = Math.max(top, Math.hypot(b.body.vx, b.body.vz)); } i.keys.delete('KeyW');
    const yaw0 = b.yaw; i.keys.add('KeyA'); for (let k = 0; k < 20; k++) h.tick(); i.keys.delete('KeyA');
    return { riding, moved: +(b.body.z - z0).toFixed(1), topSpeed: +(top * 20).toFixed(1), turnedDeg: Math.round((b.yaw - yaw0) * 180 / Math.PI), seated: +(pl.body.y - b.body.y).toFixed(2) };
  });
  await sleep(300); await shot('boats-riding');
  // ── Ice: way faster.
  const ice = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player, b = h.ents.mobs.find((m) => m.kind === 'boat');
    b.body.set(x + 20.5, y, z - 2.5); b.body.vx = b.body.vy = b.body.vz = 0; b.yaw = Math.PI; b.spin = 0; h.tick();
    const i = h.input; i.keys.add('KeyW'); let top = 0; for (let k = 0; k < 40; k++) { h.tick(); top = Math.max(top, Math.hypot(b.body.vx, b.body.vz)); } i.keys.delete('KeyW');
    return { topSpeed: +(top * 20).toFixed(1) };
  }, setup);
  // ── Out, then punch it to pieces: the boat drops itself.
  const broke = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player, b = h.ents.mobs.find((m) => m.kind === 'boat'), i = h.input;
    i.keys.add('ShiftLeft'); h.tick(); i.keys.delete('ShiftLeft'); h.tick();
    const out = !pl.vehicle;
    b.body.set(x + 0.5, y - 0.2, z - 4); b.body.vx = b.body.vz = 0; b.yaw = 0; b.spin = 0; for (let k = 0; k < 30; k++) h.tick();
    pl.body.set(x + 0.5, y, z - 1.5); pl.body.vx = pl.body.vy = pl.body.vz = 0; pl.yaw = 0; pl.pitch = -Math.atan2(1.62 - (b.body.y + 0.3 - y), 2.5); let hits = 0;
    for (; hits < 20 && !b.dead; hits++) { i.left = i.leftHit = true; h.tick(); i.left = i.leftHit = false; for (let k = 0; k < 5; k++) h.tick(); }
    const drop = h.ents.list.find((e) => e.constructor.name === 'ItemEntity' && e.stack.id === 'oak_boat');
    return { out, broken: b.dead, hits, dropped: !!drop, ray: !!h.ents.rayMob(pl.body.x, pl.body.y + 1.62, pl.body.z, 0, 0, -1, 4) };
  }, setup);
  // ── A row of boats in every wood for the photo.
  await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear();
    ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak'].forEach((w, k) => {
      pl.body.set(x - 8.5 + k * 2, y, z - 1.5); pl.yaw = 0; pl.pitch = -0.7; pl.inv[0] = { id: `${w}_boat`, n: 1 };
      const i = h.input; i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false;
    });
    pl.body.set(x - 0.5, y + 4, z + 4); pl.yaw = 0; pl.pitch = -0.5; for (let k = 0; k < 30; k++) h.tick();
  }, setup);
  await sleep(500); await shot('boats-woods');
  const woods = await page.evaluate(() => window.__bh.ents.mobs.filter((m) => m.kind === 'boat').map((m) => m.variant));
  console.log(JSON.stringify({ placed, floating, ride, ice, broke, woods }, null, 1));
};
