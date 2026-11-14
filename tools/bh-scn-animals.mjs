// Animals, pets, mounts and villager trading in the real game: SCRIPT=bh-scn-animals.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('animals-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const setup = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, w = h.world; h.unpause(); h.ents.clear(); h.setTime(6000); h.setRain(false); h.setThunder(false);
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y) + 3;
    for (let dx = -20; dx <= 20; dx++) for (let dz = -26; dz <= 12; dz++) { w.set(x + dx, y - 2, z + dz, h.mk(h.B.dirt)); w.set(x + dx, y - 1, z + dz, h.mk(h.B.grass)); for (let dy = 0; dy < 30; dy++) w.set(x + dx, y + dy, z + dz, 0); }
    for (let dx = 10; dx <= 18; dx++) for (let dz = -8; dz <= 0; dz++) for (let dy = -3; dy <= -1; dy++) w.set(x + dx, y + dy, z + dz, h.mk(h.B.water));
    pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = 0; pl.pitch = 0; pl.health = 20; pl.inv.fill(null); pl.selected = 0;
    return { x, y, z };
  });
  // Put a mob in front of the player and right-click it with `item` in hand.
  const click = (kind, item, opts = {}) => page.evaluate(({ x, y, z, kind, item, opts }) => {
    const h = window.__bh, pl = h.player;
    const m = opts.reuse ? h.ents.mobs.find((e) => e.kind === kind && !e.dead && (opts.idx === undefined || h.ents.mobs.filter((q) => q.kind === kind).indexOf(e) === opts.idx)) : h.spawnMob(kind, x + 0.5 + (opts.dx ?? 0), y, z - 2);
    m.body.set(x + 0.5 + (opts.dx ?? 0), y, z - 2); m.body.vx = m.body.vz = 0; m.panic = 0;
    pl.body.set(x + 0.5 + (opts.dx ?? 0), y, z + 0.5); pl.yaw = 0; pl.pitch = -(opts.pitch ?? 0.45);
    pl.inv[0] = item ? { id: item, n: opts.n ?? 16 } : null; pl.selected = 0;
    const i = h.input; i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false;
    return { love: m.love, tamed: m.tamed, sitting: m.sitting, sheared: m.sheared, held: pl.inv[0]?.id ?? null, n: pl.inv[0]?.n ?? 0, rider: m.rider, saddled: m.saddled, prof: m.prof ?? null };
  }, { ...setup, kind, item, opts });
  const T = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__bh.tick(); }, n);

  // ── Breeding: two cows fed wheat make a calf (and XP).
  const cowA = await click('cow', 'wheat', { dx: -1 });
  const cowB = await click('cow', 'wheat', { dx: 1 });
  await T(140);
  const calves = await page.evaluate(() => window.__bh.ents.mobs.filter((m) => m.kind === 'cow' && m.grow < 0).length);
  const xpOrbs = await page.evaluate(() => window.__bh.ents.list.filter((e) => e.constructor.name === 'XpOrb').length);
  // ── Shearing, dyeing, milking.
  await page.evaluate(() => window.__bh.ents.clear());
  const dyed = await click('sheep', 'blue_dye');
  const shorn = await click('sheep', 'shears', { reuse: true, n: 1 });
  const wool = await page.evaluate(() => window.__bh.ents.list.filter((e) => e.constructor.name === 'ItemEntity' && e.stack.id === 'blue_wool').reduce((s, e) => s + e.stack.n, 0));
  const milk = await click('cow', 'bucket', { n: 1 });
  // ── Taming a wolf with bones; it sits, then stands when clicked.
  await page.evaluate(() => window.__bh.ents.clear());
  let wolf = await click('wolf', 'bone', { pitch: 0.55 }); let bones = 1;
  while (!wolf.tamed && bones < 30) { wolf = await click('wolf', 'bone', { reuse: true, pitch: 0.55 }); bones++; }
  const stand = await click('wolf', null, { reuse: true, pitch: 0.55 });
  // ── Horse: mount to tame (temper), saddle, ride forward.
  await page.evaluate(() => window.__bh.ents.clear());
  const mount = await click('horse', null, { pitch: 0.2 });
  const tameHorse = await page.evaluate(() => { const h = window.__bh, m = h.ents.mobs.find((e) => e.kind === 'horse'); m.temper = 99; for (let i = 0; i < 200 && !m.tamed; i++) h.tick(); return { tamed: m.tamed, riding: !!h.player.vehicle }; });
  await page.evaluate(() => { const h = window.__bh; if (h.player.vehicle) h.player.dismount(); h.tick(); });
  const saddle = await click('horse', 'saddle', { reuse: true, pitch: 0.2, n: 1 });
  const ride = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, m = h.ents.mobs.find((e) => e.kind === 'horse'); pl.inv[0] = null;
    const i = h.input; i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false;
    const z0 = m.body.z; pl.yaw = 0; i.keys.add('KeyW'); for (let k = 0; k < 40; k++) h.tick(); i.keys.delete('KeyW');
    return { riding: pl.vehicle === m, moved: +(z0 - m.body.z).toFixed(2), seated: Math.abs(pl.body.y - m.body.y - 0.95) < 0.01, speed: +m.horse.speed.toFixed(3), jump: +m.horse.jump.toFixed(2) };
  });
  await sleep(200); await shot('animals-riding');
  await page.evaluate(() => { const h = window.__bh; h.input.keys.add('ShiftLeft'); h.tick(); h.input.keys.delete('ShiftLeft'); h.tick(); });
  const dismounted = await page.evaluate(() => !window.__bh.player.vehicle);
  // ── Bucket of cod.
  const cod = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player; h.ents.clear();
    const m = h.spawnMob('cod', x + 14.5, y, z - 1.5); m.frozen = true; pl.body.set(x + 14.5, y, z + 0.5); pl.yaw = 0; pl.pitch = -Math.atan2(1.62 - 0.15, 2); pl.inv[0] = { id: 'water_bucket', n: 1 };
    const i = h.input; i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false; return { held: pl.inv[0]?.id, gone: m.dead };
  }, setup);
  // ── Villager: takes a job at a lectern, trades through the merchant screen.
  const job = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh; h.ents.clear(); h.world.set(x + 2, y, z - 3, h.mk(h.B.lectern));
    const v = h.spawnMob('villager', x + 0.5, y, z - 2); v.prof = undefined; v.rebuild(h.ents.h);
    for (let i = 0; i < 130 && !v.prof; i++) h.tick();
    return { prof: v.prof, offers: v.offers.map((o) => `${o.buy.n} ${o.buy.id}${o.buy2 ? ` + ${o.buy2.n} ${o.buy2.id}` : ''} → ${o.sell.n} ${o.sell.id}${o.sell.e ? ` ${JSON.stringify(o.sell.e)}` : ''}`), job: v.job };
  }, setup);
  const open = await page.evaluate(({ x, y, z }) => {
    const h = window.__bh, pl = h.player, v = h.ents.mobs.find((m) => m.kind === 'villager');
    v.offers.unshift({ buy: { id: 'paper', n: 24 }, sell: { id: 'emerald', n: 1 }, uses: 0, max: 16, xp: 2, mult: 0.05, demand: 0, special: 0 });
    v.body.set(x + 0.5, y, z - 2); v.body.vx = v.body.vz = 0; v.walkJob = false;
    pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = 0; pl.pitch = -0.35; pl.inv[0] = null; pl.inv[1] = { id: 'paper', n: 64 }; pl.inv[2] = { id: 'emerald', n: 30 }; pl.inv[3] = { id: 'book', n: 3 };
    const i = h.input; i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false;
    return h.screens.open;
  }, setup);
  await sleep(250); await shot('animals-trade-screen');
  // Click the first offer (fills the payment slot), then take the result twice.
  await page.click('.offer[data-t="0"]'); await sleep(80);
  await page.click('.slot.trade_out'); await sleep(50);
  await page.mouse.click(5, 5); await sleep(50);
  await page.evaluate(() => { const el = document.querySelector('.slot.trade_out'); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.x + 5, clientY: r.y + 5, shiftKey: true })); }); await sleep(80);
  await sleep(150); await shot('animals-trade-after');
  const traded = await page.evaluate(() => { const h = window.__bh, v = h.ents.mobs.find((m) => m.kind === 'villager'), inv = h.player.inv; const n = (id) => inv.filter((s) => s?.id === id).reduce((a, s) => a + s.n, 0); return { uses: v.offers[0].uses, vxp: v.vxp, emeralds: n('emerald'), paper: n('paper'), cursor: h.screens.cursor, pay: h.screens.pay, drops: h.ents.items?.length }; });
  await page.keyboard.press('Escape');
  await T(60);
  const level = await page.evaluate(() => { const v = window.__bh.ents.mobs.find((m) => m.kind === 'villager'); return { lvl: v.vlevel, offers: v.offers.length }; });

  // ── Galleries: every new creature on the grass, then the water creatures.
  const gallery = async (name, kinds, opts = {}) => {
    await page.evaluate(({ x, y, z, kinds, opts }) => {
      const h = window.__bh, pl = h.player; h.ents.clear(); h.particles.clear();
      const cols = opts.cols ?? 6;
      kinds.forEach((k, i) => {
        const [kind, variant, extra] = Array.isArray(k) ? k : [k];
        const cx = x + 0.5 + ((i % cols) - (cols - 1) / 2) * (opts.gap ?? 3), cz = z - 6 - Math.floor(i / cols) * (opts.row ?? 3.5);
        const m = h.spawnMob(kind, cx, y, cz);
        if (variant !== undefined) { if (kind === 'villager') m.prof = variant; else m.variant = variant; m.rebuild(h.ents.h); }
        if (extra === 'baby') m.setGrow(h.ents.h, -24000); if (extra === 'saddled') { m.saddled = true; m.tamed = true; } if (extra === 'tamed') { m.tamed = true; } if (extra === 'sheared') m.sheared = true;
        m.yaw = m.pYaw = 0.6; m.frozen = true; m.hanging = false;
      });
      pl.body.set(x + 0.5, y + (opts.water ? 0 : 0), z + (opts.back ?? 2.5)); pl.yaw = 0; pl.pitch = opts.pitch ?? -0.25; pl.inv.fill(null);
      for (let i = 0; i < 2; i++) { for (const m of h.ents.mobs) { m.body.vx = m.body.vz = 0; } h.tick(); }
    }, { ...setup, kinds, opts });
    await sleep(300); await shot(name);
  };
  await gallery('animals-gallery-1', [['rabbit', 'brown'], ['rabbit', 'gold'], ['rabbit', 'black_white'], ['wolf', 'pale', 'tamed'], ['wolf', 'spotted'], ['wolf', 'black'], ['cat', 'tabby', 'tamed'], ['cat', 'calico'], ['cat', 'siamese'], 'ocelot', ['fox', 'red'], ['fox', 'snow']], { gap: 1.5, row: 2, back: -2.5, pitch: -0.3 });
  await gallery('animals-gallery-2', [['horse', 'chestnut', 'saddled'], ['horse', 'white'], 'donkey', 'mule', ['llama', 'creamy'], ['trader_llama', 'gray']], { gap: 2.6, cols: 3, row: 4, back: 0, pitch: -0.12 });
  await gallery('animals-gallery-3', ['polar_bear', ['panda', 'normal'], ['panda', 'brown'], 'goat', ['camel', undefined, 'saddled'], 'armadillo', ['sheep', 'pink', 'sheared'], ['sheep', 'light_blue'], ['cow', undefined, 'baby']], { gap: 2.8, cols: 3, row: 3.6, back: 0.5, pitch: -0.2 });
  await gallery('animals-gallery-4', [['parrot', 'red'], ['parrot', 'blue'], 'bat', 'bee', ['frog', 'temperate'], ['frog', 'cold'], ['frog', 'warm'], ['axolotl', 'lucy'], ['axolotl', 'gold'], 'turtle', 'slime', ['slime']], { gap: 1.2, row: 1.6, back: -3, pitch: -0.4 });
  await gallery('animals-gallery-5', [['villager', 'farmer'], ['villager', 'librarian'], ['villager', 'butcher'], ['villager', 'armorer'], ['villager', 'cleric'], ['villager', 'fisherman'], ['villager', 'shepherd'], ['villager', 'fletcher'], ['villager', 'nitwit'], 'wandering_trader', 'zombie_villager', 'husk', 'stray'], { gap: 1.3, cols: 7, row: 2.4, back: -0.5, pitch: 0 });
  await gallery('animals-gallery-water', ['squid', 'dolphin', ['tropical_fish', 'clownfish'], ['tropical_fish', 'blue_tang'], 'pufferfish', 'tadpole'], { gap: 1.4, cols: 3, row: 1.6, water: false, back: -3.2, pitch: -0.45 });
  const atlas = await page.evaluate(() => window.__bh.ents.mobs.length);
  console.log(JSON.stringify({ cowA, cowB, calves, xpOrbs, dyed, shorn, wool, milk, wolf, bones, stand, mount, tameHorse, saddle, ride, dismounted, cod, job, open, traded, level, atlas }, null, 1));
};
