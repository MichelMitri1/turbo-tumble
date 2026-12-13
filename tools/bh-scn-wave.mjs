// Close-up of the tsunami wall: SCRIPT=bh-scn-wave.mjs node tools/bh-shots.mjs 'auto=1&r=6'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('wave-closeup', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing', { timeout: 60000 });
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const h = window.__bh, b = h.player.body, g = h.world.gen; h.unpause(); h.setRain(false); h.setTime(6000);
    let x = Math.floor(b.x), z = Math.floor(b.z);
    search: for (let r = 0; r < 3000; r += 16) for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, cx = Math.round(x + Math.cos(a) * r), cz = Math.round(z + Math.sin(a) * r), hh = g.column(cx, cz).h; if (hh < 63 || hh > 67) continue; for (let j = 0; j < 8; j++) { const ox = cx + Math.round(Math.cos(j * 0.785) * 40), oz = cz + Math.round(Math.sin(j * 0.785) * 40); if (g.column(ox, oz).h < 56) { x = cx; z = cz; break search; } } }
    b.set(x + 0.5, 110, z + 0.5); window.__dest = [x, z]; });
  for (let i = 0; i < 60; i++) { await sleep(250); if (await page.evaluate(() => { const h = window.__bh, [x, z] = window.__dest; return h.world.ready(x + 60, z + 60) && h.world.ready(x - 60, z - 60); })) break; }
  await page.evaluate(() => { const h = window.__bh, [x, z] = window.__dest, p = h.player; p.creative = true; p.flying = true; h.setWeather('flood'); const r = h.r, orig = r.meshChunks.bind(r); window.__mt = []; r.meshChunks = (...a) => { const t = performance.now(), n = orig(...a); window.__mt.push(performance.now() - t); return n; }; });
  for (let n = 0; n < 4; n++) {
    await page.evaluate(() => { for (let i = 0; i < 40; i++) window.__bh.tick(); });
    const info = await page.evaluate(() => {
      const h = window.__bh, d = h.disasters, s = d.sites.get('me'); if (!s) return null; const f = d.flood(s); if (!f.wave) return { wave: null };
      const u = -(s.st.front ?? 0), wx = s.x + f.wave[0] * u, wz = s.z + f.wave[1] * u, cx = wx + f.wave[0] * 45, cz = wz + f.wave[1] * 45, w = h.world, p = h.player;
      let cy = 120; while (cy > 2 && w.get(Math.floor(cx), cy - 1, Math.floor(cz)) === 0) cy--;
      p.body.set(cx, cy + 3, cz); p.body.vx = p.body.vy = p.body.vz = 0;
      p.yaw = Math.atan2(-(wx - cx), -(wz - cz)); p.pitch = 0.12;
      let y = 110; while (y > 60 && w.id(Math.floor(wx - f.wave[0] * 2), y, Math.floor(wz - f.wave[1] * 2)) !== h.B.water) y--;
      return { u, wallBlock: w.get(Math.floor(wx - f.wave[0] * 2), y, Math.floor(wz - f.wave[1] * 2)) & 15, wallTopY: y, held: d.held.size };
    });
    const mt = await page.evaluate(() => { const m = window.__mt; window.__mt = []; m.sort((a, b) => a - b); return { frames: m.length, med: +(m[m.length >> 1] ?? 0).toFixed(1), max: +(m[m.length - 1] ?? 0).toFixed(1) }; });
    console.log('wave', JSON.stringify(info), 'mesh', JSON.stringify(mt));
    await page.evaluate(() => { const d = window.__bh.disasters; d.__t = d.tick; d.tick = () => {}; });
    await sleep(300); await shot(`wave-close-${n}`); await sleep(4000); await shot(`wave-still-${n}`);
    await page.evaluate(() => { const d = window.__bh.disasters; d.tick = d.__t; });
  }
};
