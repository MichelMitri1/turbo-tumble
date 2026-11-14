// PORT=5173 SCRIPT=bh-scn-water.mjs node tools/bh-shots.mjs 'r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('water-regression', 'creative'));
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  const checks = await page.evaluate(async () => {
    const h = window.__bh, p = h.player, w = h.world;
    h.menus.hide(); h.ents.clear(); h.setTime(6000);
    const x = Math.floor(p.body.x), z = Math.floor(p.body.z), y = Math.ceil(p.body.y);
    for (let dx = -6; dx <= 6; dx++) for (let dz = -12; dz <= 6; dz++) {
      w.set(x + dx, y - 1, z + dz, h.mk(h.B.stone));
      for (let dy = 0; dy < 5; dy++) w.set(x + dx, y + dy, z + dz, dy === 0 ? h.mk(h.B.water) : 0);
    }
    const { meshChunk } = await import('/src/voxel/mesher.ts');
    const chunk = w.chunk(x >> 4, z >> 4);
    const before = meshChunk(w, chunk).trans;
    w.set(x, y, z, h.mk(h.B.kelp));
    const after = meshChunk(w, chunk).trans;
    const seamless = JSON.stringify(Array.from(before.pos)) === JSON.stringify(Array.from(after.pos)) && before.idx.length === after.idx.length;
    p.body.set(x + .5, y, z + .5); p.body.vx = p.body.vy = p.body.vz = 0;
    p.flying = false; p.pitch = 0; p.yaw = 0; p.hunger = 20;
    const input = { keys: new Set(), left: false, right: false, leftHit: false, rightHit: false };
    p.tick(input, true);
    const kelpWater = p.body.inWater;
    input.keys.add('KeyW'); input.keys.add('ControlLeft');
    for (let i = 0; i < 12; i++) p.tick(input, true);
    const swimming = p.swimming && p.body.h === .6 && p.eye < .5 && Math.hypot(p.body.vx, p.body.vz) > .2;
    p.pitch = -.6;
    p.body.set(x + .5, y + 1, z + .5);
    for (let dx = -4; dx <= 4; dx++) for (let dz = -10; dz <= 4; dz++) for (let dy = 1; dy < 3; dy++) w.set(x + dx, y + dy, z + dz, h.mk(h.B.water));
    p.body.inWater = true;
    for (let i = 0; i < 5; i++) p.tick(input, true);
    const diving = p.body.vy < -.02;
    input.keys.clear(); p.tick(input, true);
    const exitPose = !p.swimming && p.body.h === 1.8;
    // Leave the camera under the surface, looking up through kelp and water.
    p.body.set(x + .5, y + .1, z + .5); p.eye = p.pEye = .4; p.pitch = .65;
    return { seamless, kelpWater, swimming, diving, exitPose };
  });
  console.log('Water checks:', checks);
  for (const [name, ok] of Object.entries(checks)) if (!ok) throw new Error(`Water regression: ${name}`);
  await sleep(800); await shot('water-under-surface');
};
