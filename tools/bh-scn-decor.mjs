// Paintings, item frames, banners, campfires and remembering fish buckets in the real game:
// SCRIPT=bh-scn-decor.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('decor-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const setup = await page.evaluate(() => {
    const h = window.__bh, pl = h.player, w = h.world; h.unpause(); h.ents.clear(); h.setTime(6000); h.setRain(false); h.setThunder(false);
    const x = Math.floor(pl.body.x), z = Math.floor(pl.body.z), y = Math.ceil(pl.body.y) + 3;
    for (let dx = -12; dx <= 12; dx++) for (let dz = -12; dz <= 8; dz++) { w.set(x + dx, y - 2, z + dz, h.mk(h.B.dirt)); w.set(x + dx, y - 1, z + dz, h.mk(h.B.grass)); for (let dy = 0; dy < 20; dy++) w.set(x + dx, y + dy, z + dz, 0); }
    // A stone wall 13 wide × 6 tall at z-4 (its face is the plane z-3).
    for (let dx = -6; dx <= 6; dx++) for (let dy = 0; dy < 6; dy++) w.set(x + dx, y + dy, z - 4, h.mk(h.B.stone_bricks ?? h.B.stone));
    for (let dx = 10; dx <= 12; dx++) for (let dz = -3; dz <= -1; dz++) for (let dy = -2; dy <= -1; dy++) w.set(x + dx, y + dy, z + dz, h.mk(h.B.water));
    pl.body.set(x + 0.5, y, z + 0.5); pl.yaw = 0; pl.pitch = 0; pl.health = 20; pl.inv.fill(null); pl.selected = 0;
    // Aim from the eye at a point, hold `item`, and click (right by default).
    window.__aim = (px, py, pz, tx, ty, tz, item, opts = {}) => {
      const pl = h.player;
      pl.body.set(px, py, pz); pl.body.vx = pl.body.vy = pl.body.vz = 0;
      const ex = px, ey = py + 1.62, ez = pz, dx = tx - ex, dy = ty - ey, dz = tz - ez, len = Math.hypot(dx, dy, dz);
      pl.yaw = Math.atan2(-dx, -dz); pl.pitch = Math.asin(dy / len);
      if (item !== undefined) pl.inv[0] = item ? { id: item, n: opts.n ?? 8, ...(opts.extra ?? {}) } : null; pl.selected = 0;
      const i = h.input;
      if (opts.left) { i.left = i.leftHit = true; h.tick(); i.left = i.leftHit = false; } else { i.right = i.rightHit = true; h.tick(); i.right = i.rightHit = false; }
      h.tick();
    };
    return { x, y, z };
  });
  const run = (fn, args = {}) => page.evaluate(({ fn, s, args }) => new Function('h', 's', 'a', fn)(window.__bh, s, args), { fn: `return (${fn})(h, s, a);`, s: setup, args });
  const decor = () => run(`(h) => h.ents.list.filter((e) => e.kind === 'painting' || e.kind === 'item_frame' || e.kind === 'banner').map((e) => ({ k: e.kind, x: e.x, y: e.y, z: e.z, f: e.face, m: e.motif ? e.motif.w + 'x' + e.motif.h : undefined, it: e.item?.id, r: e.rot ?? e.rot16, c: e.color }))`);

  // ── Paintings: a big empty wall gets the largest motif; a 1-wide gap gets a 1×1.
  const painting = await run(`(h, s) => { const { x, y, z } = s; window.__aim(x - 3.5, y, z - 1.5, x - 3.5, y + 2.5, z - 3, 'painting'); return { left: h.player.inv[0]?.n }; }`);
  const afterPainting = await decor();
  // ── Item frames: place, put a sword in, turn it, punch the item out, punch the frame off.
  const frame = await run(`(h, s) => {
    const { x, y, z } = s, at = [x + 3.5, y + 1.5, z - 3], from = [x + 3.5, y, z - 1.2];
    window.__aim(...from, ...at, 'item_frame');
    const f = () => h.ents.list.find((e) => e.kind === 'item_frame' && !e.dead);
    const placed = !!f();
    window.__aim(...from, ...at, 'diamond_sword', { n: 1 }); const held = f()?.item?.id, handAfter = h.player.inv[0]?.id ?? null;
    window.__aim(...from, ...at, 'stick'); window.__aim(...from, ...at, 'stick'); const rot = f()?.rot;
    window.__aim(...from, ...at, null, { left: true }); const popped = !f()?.item, drops = h.ents.list.filter((e) => e.stack?.id === 'diamond_sword').length;
    window.__aim(...from, ...at, null, { left: true }); const broken = !f(), frameDrop = h.ents.list.filter((e) => e.stack?.id === 'item_frame').length;
    return { placed, held, handAfter, rot, popped, drops, broken, frameDrop };
  }`);
  // Frames for the screenshot: an apple, a block and a turned bow.
  await run(`(h, s) => { const { x, y, z } = s;
    for (const [dx, it, turns] of [[2.5, 'apple', 0], [3.5, 'oak_planks', 0], [4.5, 'bow', 1]]) { const at = [x + dx, y + 1.5, z - 3], from = [x + dx, y, z - 1.2]; window.__aim(...from, ...at, 'item_frame'); window.__aim(...from, ...at, it, { n: 1 }); for (let i = 0; i < turns; i++) window.__aim(...from, ...at, 'stick'); }
  }`);
  // ── Banners: one on the wall, one standing on the grass.
  await run(`(h, s) => { const { x, y, z } = s; window.__aim(x + 0.5, y, z - 1.2, x + 0.5, y + 3.5, z - 3, 'red_banner'); window.__aim(x + 5.5, y, z + 0.5, x + 5.5, y, z - 1.5, 'blue_banner'); }`);
  // ── Campfire on the grass: lit, cooks beef in 30 s, shovel puts it out, flint relights.
  const campfire = await run(`(h, s) => {
    const { x, y, z } = s, w = h.world, cx = x - 1, cz = z - 1;
    window.__aim(cx + 0.5, y, z + 1, cx + 0.5, y, cz + 0.5, 'campfire');
    const v0 = w.get(cx, y, cz), lit = v0 >> 4 === h.B.campfire && !!(v0 & 4), light = w.blockLight(cx, y + 1, cz);
    window.__aim(cx + 0.5, y, z + 1, cx + 0.5, y + 0.4, cz + 0.5, 'beef', { n: 4 }); window.__aim(cx + 0.5, y, z + 1, cx + 0.5, y + 0.4, cz + 0.5, 'beef', { n: 3 });
    const food = h.ents.list.filter((e) => e.constructor.name === 'CampfireFood').length;
    return { lit, light, food, beefLeft: h.player.inv[0]?.n };
  }`);
  await sleep(100);
  // Screenshot from a step back.
  await run(`(h, s) => { const { x, y, z } = s, pl = h.player; pl.body.set(x + 0.5, y, z + 3.5); pl.yaw = 0; pl.pitch = -0.05; pl.inv.fill(null); for (let i = 0; i < 3; i++) h.tick(); }`);
  await sleep(400); await shot('decor-wall');
  await run(`(h, s) => { const { x, y, z } = s, pl = h.player; pl.body.set(x - 0.5, y, z + 1.3); pl.yaw = 0; pl.pitch = -0.75; for (let i = 0; i < 2; i++) h.tick(); }`);
  await sleep(300); await shot('decor-campfire');
  const cooked = await run(`(h, s) => {
    const { x, y, z } = s, w = h.world, cx = x - 1, cz = z - 1;
    for (let i = 0; i < 605; i++) h.tick();
    const steak = h.ents.list.filter((e) => e.stack?.id === 'steak').reduce((a, e) => a + e.stack.n, 0);
    window.__aim(cx + 0.5, y, z + 1, cx + 0.5, y + 0.4, cz + 0.5, 'iron_shovel', { n: 1 }); const out = !(w.get(cx, y, cz) & 4);
    window.__aim(cx + 0.5, y, z + 1, cx + 0.5, y + 0.4, cz + 0.5, 'flint_and_steel', { n: 1 }); const relit = !!(w.get(cx, y, cz) & 4);
    return { steak, out, relit };
  }`);
  // ── Support: break the wall under the painting's centre → it pops off and drops.
  const support = await run(`(h, s) => {
    const { x, y, z } = s, p = h.ents.list.find((e) => e.kind === 'painting' && !e.dead); if (!p) return null;
    const [cx, cy, cz] = p.cells()[0]; h.world.set(cx, cy, cz - 1, 0); h.tick();
    return { gone: p.dead, dropped: h.ents.list.filter((e) => e.stack?.id === 'painting').length };
  }`);
  // ── Save/restore keeps the decorations.
  const persisted = await run(`(h) => { const before = h.ents.list.filter((e) => e.kind).length; const data = h.captureSave(); window.__saved = data; return { before, saved: data.dimensions.overworld.decor.length }; }`);
  await page.evaluate(() => window.__bh.restore(window.__saved));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const restored = await page.evaluate(() => { const h = window.__bh; h.unpause(); return h.ents.list.filter((e) => e.kind === 'painting' || e.kind === 'item_frame' || e.kind === 'banner').map((e) => `${e.kind}${e.item ? ':' + e.item.id : ''}${e.color ? ':' + e.color : ''}`); });
  // ── Fish bucket remembers the fish.
  const bucket = await run(`(h, s) => {
    const { x, y, z } = s, pl = h.player;
    const m = h.spawnMob('tropical_fish', x + 8.5, y, z - 1.5); m.variant = 'blue_tang'; m.rebuild(h.ents.h); m.customName = 'Dory'; m.hp = 2; m.frozen = true;
    window.__aim(x + 8.5, y, z + 0.5, x + 8.5, y + 0.15, z - 1.5, 'water_bucket', { n: 1 });
    const st = pl.inv[0];
    window.__aim(x + 8.5, y, z + 0.5, x + 8.5, y - 0.02, z - 1.5);
    const fish = h.ents.mobs.filter((q) => q.kind === 'tropical_fish' && !q.dead);
    const back = fish.find((q) => q !== m);
    return { item: st?.id, mob: st?.mob, name: st?.name, released: !!back, variant: back?.variant, hp: back?.hp, customName: back?.customName };
  }`);
  console.log(JSON.stringify({ painting, afterPainting, frame, campfire, cooked, support, persisted, restored, bucket }, null, 1));
};
