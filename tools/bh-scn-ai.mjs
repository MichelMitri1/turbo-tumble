// /ai building without the network: SCRIPT=bh-scn-ai.mjs node tools/bh-shots.mjs 'auto=1&r=4'
// Feeds a hand-written plan (the shape Claude returns) through the builder, photographs it, undoes it,
// and checks the chat command path (which reports the server's answer, e.g. a missing API key).
const HOUSE = {
  say: 'Here is a cosy oak cabin with a stone base, glass windows and a stair roof.',
  ops: [
    { op: 'fill', block: 'cobblestone', from: [-4, -1, 0], to: [4, -1, 8], facing: 'none' },
    { op: 'hollow', block: 'oak_planks', from: [-4, 0, 0], to: [4, 4, 8], facing: 'none' },
    ...[[-4, 0], [4, 0], [-4, 8], [4, 8]].map(([x, z]) => ({ op: 'fill', block: 'oak_log', from: [x, 0, z], to: [x, 4, z], facing: 'none' })),
    { op: 'set', block: 'oak_door', from: [0, 0, 0], to: [0, 0, 0], facing: 'back' },
    { op: 'fill', block: 'glass_pane', from: [-2, 2, 0], to: [-2, 3, 0], facing: 'none' },
    { op: 'fill', block: 'glass_pane', from: [2, 2, 0], to: [2, 3, 0], facing: 'none' },
    { op: 'fill', block: 'glass', from: [-4, 2, 3], to: [-4, 3, 5], facing: 'none' },
    { op: 'fill', block: 'glass', from: [4, 2, 3], to: [4, 3, 5], facing: 'none' },
    ...[0, 1, 2, 3].flatMap((k) => [
      { op: 'line', block: 'spruce_stairs', from: [-5 + k, 5 + k, -1], to: [-5 + k, 5 + k, 9], facing: 'right' },
      { op: 'line', block: 'spruce_stairs', from: [5 - k, 5 + k, -1], to: [5 - k, 5 + k, 9], facing: 'left' },
    ]),
    { op: 'line', block: 'spruce_planks', from: [0, 8, -1], to: [0, 8, 9], facing: 'none' },
    { op: 'set', block: 'lantern', from: [0, 3, 4], to: [0, 3, 4], facing: 'none' },
    { op: 'set', block: 'crafting_table', from: [-3, 0, 7], to: [-3, 0, 7], facing: 'none' },
    { op: 'set', block: 'bed', from: [3, 0, 6], to: [3, 0, 6], facing: 'front' },
    { op: 'set', block: 'not_a_block', from: [0, 0, 4], to: [0, 0, 4], facing: 'none' },
  ],
};
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('ai-build', 'creative'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const h = window.__bh; h.unpause(); h.setTime(6000); h.setRain(false); h.setThunder(false); for (const k of Object.keys(h.settings)) if (k.startsWith('wx')) h.settings[k] = false; });
  const T = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__bh.tick(); }, n);
  await T(40);
  // A flat grass clearing to build on.
  await page.evaluate(() => {
    const h = window.__bh, w = h.world, p = h.player.body, x = Math.floor(p.x), z = Math.floor(p.z), y = Math.floor(p.y);
    for (let dx = -20; dx <= 20; dx++) for (let dz = -24; dz <= 12; dz++) { for (let dy = -4; dy < 0; dy++) w.set(x + dx, y + dy, z + dz, h.mk(dy === -1 ? h.B.grass : h.B.dirt)); for (let dy = 0; dy < 30; dy++) w.set(x + dx, y + dy, z + dz, 0); }
    p.set(x + 0.5, y, z + 0.5); h.player.flying = false;
  });
  await T(20);
  const n = await page.evaluate((plan) => { const h = window.__bh; h.player.yaw = 0; h.player.pitch = -0.15; return h.aiBuild(plan); }, HOUSE);
  let ticks = 0; while (await page.evaluate(() => window.__bh.aiBuilding) && ticks < 400) { await T(5); ticks += 5; }
  const built = await page.evaluate(() => {
    const h = window.__bh, p = h.player.body, x = Math.floor(p.x), z = Math.floor(p.z);
    const at = (dx, dy, dz) => h.defs[h.world.id(x + dx, Math.floor(p.y) + dy, z + dz)]?.key;
    return { door: at(0, 0, -3), wall: at(-1, 1, -3), log: at(4, 2, -3), base: at(0, -1, -5) };
  });
  await page.evaluate(() => { const h = window.__bh; h.player.body.set(h.player.body.x + 7, h.player.body.y + 3, h.player.body.z + 4); h.player.yaw = 0.55; h.player.pitch = -0.2; h.player.flying = true; });
  await T(10); await sleep(600); await shot('ai-house');
  const chat = await page.evaluate(() => [...document.querySelectorAll('.bh-chat .log > div')].map((d) => d.textContent));
  await page.evaluate(() => window.__bh.command('/ai undo'));
  ticks = 0; while (await page.evaluate(() => window.__bh.aiBuilding) && ticks < 400) { await T(5); ticks += 5; }
  await T(5);
  const undone = await page.evaluate(() => {
    const h = window.__bh, p = h.player.body, x = Math.floor(p.x - 7), z = Math.floor(p.z - 4), y = Math.floor(p.y - 3);
    return h.defs[h.world.id(x - 1, y + 1, z - 3)]?.key;
  });
  // The real command path: the server answers (here: no API key) and the reply lands in chat.
  await page.evaluate(() => window.__bh.command('/ai build a tiny hut'));
  await sleep(1500);
  const reply = await page.evaluate(() => [...document.querySelectorAll('.bh-chat .log > div')].map((d) => d.textContent).slice(-2));
  console.log(JSON.stringify({ changed: n, built, chat, undone, reply }, null, 1));
};
