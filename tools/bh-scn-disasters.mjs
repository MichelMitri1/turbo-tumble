// Natural disasters in the real game: SCRIPT=bh-scn-disasters.mjs TIMEOUT=600000 node tools/bh-shots.mjs 'auto=1&r=4'
// Forces each one in turn, ticks through it, photographs it, and counts what it did to the world.
const ONLY = process.env.ONLY?.split(',');
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => window.__bh.start('disasters-regression', 'survival'));
  await page.waitForFunction(() => window.__bh.state === 'playing', { timeout: 60000 });
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const h = window.__bh; h.unpause(); h.setRain(false); h.setThunder(false);
    window.__edits = new Map();
    h.world.onEdit = (x, y, z, v) => { const k = h.B && v >> 4; window.__edits.set(k, (window.__edits.get(k) ?? 0) + 1); };
  });
  let worst = 0;
  let maxLift = 0;
  const T = (n) => page.evaluate((n) => { const h = window.__bh; let worst = 0, lift = 0; for (let i = 0; i < n; i++) { h.player.health = 20; h.player.hunger = 20; const t = performance.now(); h.tick(); worst = Math.max(worst, performance.now() - t); const b = h.player.body, g = h.world.gen.column(Math.floor(b.x), Math.floor(b.z)).h; lift = Math.max(lift, b.y - g); } return [worst, lift]; }, n).then(([w, l]) => { worst = Math.max(worst, w); maxLift = Math.max(maxLift, l); });
  /** Point the camera at a spot. */
  const look = (x, y, z) => page.evaluate(({ x, y, z }) => { const p = window.__bh.player, b = p.body; p.yaw = Math.atan2(-(x - b.x), -(z - b.z)); p.pitch = Math.atan2(y - (b.y + 1.6), Math.hypot(x - b.x, z - b.z)); }, { x, y, z });
  const target = (kind) => page.evaluate((kind) => {
    const d = window.__bh.disasters, s = d.sites.get('me'), b = window.__bh.player.body; if (!s) return null;
    if (kind === 'tornado') { const [x, z] = d.funnel(s, d.age); return [x, b.y + 12, z]; }
    if (kind === 'volcano') { const v = d.vent(s); return [v.cx, v.top - 4, v.cz]; }
    if (kind === 'sinkhole') { const [x, z] = d.hole(s); return [x, b.y - 6, z]; }
    if (kind === 'avalanche' || kind === 'landslide') { const p = d.path(s), f = p.len * Math.min(1, d.age / (d.dur * 0.75)); return [p.px + p.dx * f, b.y, p.pz + p.dz * f]; }
    if (kind === 'wildfire') { const a = d.R(s, 1) * Math.PI * 2, r = 14 + d.R(s, 2) * 14; return [s.x + Math.cos(a) * r, b.y + 6, s.z + Math.sin(a) * r]; }
    if (kind === 'locusts') { const [x, z] = d.swarm(s, d.age); return [x, b.y + 3, z]; }
    if (kind === 'tsunami' && d.flood(s).wave) { const f = d.flood(s), u = -(s.st.front ?? 0), wx = s.x + f.wave[0] * u, wz = s.z + f.wave[1] * u, cx = wx + f.wave[0] * 45 + f.wave[1] * 20, cz = wz + f.wave[1] * 45 - f.wave[0] * 20, w = window.__bh.world; let cy = 120; while (cy > 2 && w.get(Math.floor(cx), cy - 1, Math.floor(cz)) === 0) cy--; return [wx, 78, wz, cx, cy + 2, cz]; }
    if (kind === 'flood' || kind === 'tsunami') { const f = d.flood(s); return f.wave ? [s.x - f.wave[0] * (s.st.front ?? 0), 74, s.z - f.wave[1] * (s.st.front ?? 0)] : [s.x, b.y - 2, s.z + 10]; }
    return null;
  }, kind);
  const edits = () => page.evaluate(() => { const o = Object.fromEntries([...window.__edits].map(([k, n]) => [window.__bh.defs?.[k]?.key ?? k, n])); window.__edits.clear(); return o; });
  const cases = [
    ['tornado', 6000, [200, 120]], ['hurricane', 6000, [200]], ['quake', 6000, [200]], ['meteors', 18000, [300]], ['volcano', 6000, [180, 150]], ['tsunami', 6000, [110, 70, 80]], ['flood', 6000, [90, 200]], ['sinkhole', 6000, [200, 120]],
    ['landslide', 6000, [150, 120]], ['avalanche', 6000, [150, 120]], ['wildfire', 6000, [200, 150]], ['heatwave', 6000, [250]],
    ['acid', 6000, [250]], ['locusts', 6000, [250]], ['lightning', 6000, [300]], ['bloodmoon', 18000, [400]], ['eclipse', 6000, [150]], ['aurora', 18000, [150]],
  ].filter(([k]) => !ONLY || ONLY.includes(k));
  const out = {};
  for (const [kind, time, steps] of cases) {
    // A fresh spot each time, far from the last one.
    await page.evaluate(({ kind, time }) => {
      const h = window.__bh, p = h.player, b = p.body; h.setWeather(null); h.tick(); h.ents.clear(); h.setTime(time); h.setRain(false);
      let x = Math.floor(b.x + 300), z = Math.floor(b.z);
      // A tsunami needs a coast: low land with the open sea close by.
      if (kind === 'tsunami') { const g = h.world.gen; search: for (let r = 0; r < 3000; r += 16) for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, cx = Math.round(x + Math.cos(a) * r), cz = Math.round(z + Math.sin(a) * r), hh = g.column(cx, cz).h; if (hh < 63 || hh > 67) continue; for (let j = 0; j < 8; j++) { const ox = cx + Math.round(Math.cos(j * 0.785) * 40), oz = cz + Math.round(Math.sin(j * 0.785) * 40); if (g.column(ox, oz).h < 56) { x = cx; z = cz; break search; } } } }
      b.set(x + 0.5, 120, z + 0.5); window.__dest = [x, z];
    }, { kind, time });
    // Let the new area load, then stand on the ground.
    for (let i = 0; i < 40; i++) { await sleep(250); const ok = await page.evaluate(() => { const h = window.__bh, [x, z] = window.__dest; return h.world.ready(x, z) && h.world.ready(x + 40, z + 40) && h.world.ready(x - 40, z - 40); }); if (ok) break; }
    await page.evaluate(() => { const h = window.__bh, [x, z] = window.__dest, w = h.world; let y = 126; while (y > 1 && (w.get(x, y - 1, z) === 0 || h.defs[w.id(x, y - 1, z)]?.shape === 'cross')) y--; h.player.body.set(x + 0.5, y, z + 0.5); h.player.body.vx = h.player.body.vy = h.player.body.vz = 0; });
    await edits();
    await page.evaluate((kind) => window.__bh.setWeather(kind === 'tsunami' ? 'flood' : kind), kind);
    worst = 0; maxLift = 0;
    const res = { mobs0: await page.evaluate(() => window.__bh.ents.mobs.length) };
    let i = 0;
    for (const n of steps) {
      await T(n);
      const t = await target(kind);
      if (t) await look(...t); else await page.evaluate((kind) => { const p = window.__bh.player; p.pitch = kind === 'hurricane' ? 0.75 : kind === 'aurora' || kind === 'eclipse' || kind === 'bloodmoon' ? 0.55 : 0.05; if (kind === 'eclipse') { const d = window.__bh.r?.camera; void d; } }, kind);
      if (kind === 'eclipse') await page.evaluate(() => { const p = window.__bh.player; p.yaw = Math.PI / 2; p.pitch = 1.35; });
      if (kind === 'aurora') await page.evaluate(() => { const p = window.__bh.player; p.yaw = 0; p.pitch = 0.35; });
      const savedH = kind === 'hurricane' ? await page.evaluate(() => { const p = window.__bh.player, b = p.body, s = [b.x, b.y, b.z, p.creative, p.flying]; p.creative = p.flying = true; b.set(b.x, 105, b.z); b.vx = b.vy = b.vz = 0; p.pitch = 0.55; return s; }) : null;
      // Photograph from a raised spot 30 blocks back (flying, so it doesn't touch the player's state).
      const saved = await page.evaluate((t) => {
        const p = window.__bh.player, b = p.body, s = { x: b.x, y: b.y, z: b.z, yaw: p.yaw, pitch: p.pitch, c: p.creative, f: p.flying };
        if (t && t.length > 3) { b.set(t[3], t[4], t[5]); p.creative = true; p.flying = true; b.vx = b.vy = b.vz = 0; }
        else if (t) { const dx = b.x - t[0], dz = b.z - t[2], d = Math.hypot(dx, dz) || 1, back = Math.min(34, d); b.set(t[0] + dx / d * back, Math.max(b.y, t[1]) + 14, t[2] + dz / d * back); p.creative = true; p.flying = true; b.vx = b.vy = b.vz = 0; }
        return s;
      }, t);
      if (t) await look(...t);
      await sleep(500); await shot(`disaster-${kind}-${i++}`);
      await page.evaluate((s) => { const p = window.__bh.player; p.body.set(s.x, s.y, s.z); p.creative = s.c; p.flying = s.f; p.body.vx = p.body.vy = p.body.vz = 0; }, saved);
      if (savedH) await page.evaluate((s) => { const p = window.__bh.player; p.body.set(s[0], s[1], s[2]); p.creative = s[3]; p.flying = s[4]; }, savedH);
    }
    Object.assign(res, await page.evaluate(() => { const h = window.__bh, p = h.player; return { hp: +p.health.toFixed(1), y: +p.body.y.toFixed(1), mobs: h.ents.mobs.length, blood: h.ents.mobs.filter((m) => m.blood).length, charged: h.ents.mobs.filter((m) => m.charged).length, near: +h.disasters.near.toFixed(2), sites: h.disasters.sites.size, fires: [...h.disasters.sites.values()].reduce((n, s) => n + (s.st.fires?.size ?? 0), 0) }; }));
    if (kind === 'tsunami') res.stray = await page.evaluate(() => { const h = window.__bh, d = h.disasters, s = d.sites.get('me'), f = d.flood(s), u = -s.st.front, w = h.world; let held = 0, real = 0, ex = null; for (let dz = -50; dz <= 50; dz++) for (let dx = -50; dx <= 50; dx++) { const x = s.x + dx, z = s.z + dz, al = dx * f.wave[0] + dz * f.wave[1]; if (al > u - 6) continue; for (let y = 71; y < 95; y++) if (w.id(x, y, z) === h.B.water) { if (d.fixed(x, y, z)) held++; else { real++; ex ??= [x, y, z, w.get(x, y, z) & 15]; } } } return { held, real, ex, u }; });
    res.edits = await edits(); res.worstTickMs = +worst.toFixed(1); res.maxLift = +maxLift.toFixed(1);
    // Run to the end: lava hardens, water drains, fires go out.
    await T(540 - steps.reduce((a, b) => a + b, 0));
    res.endEdits = await edits();
    if (kind === 'volcano') res.lavaLeft = await page.evaluate(() => { const d = window.__bh.disasters, s = d.sites.get('me'), v = d.vent(s), w = window.__bh.world; let n = 0; for (let dz = -26; dz <= 26; dz++) for (let dx = -26; dx <= 26; dx++) for (let y = v.y0 - 6; y <= v.top + 2; y++) if (w.id(v.cx + dx, y, v.cz + dz) === window.__bh.B.lava) n++; return n; });
    if (kind === 'wildfire') res.firesLeft = await page.evaluate(() => [...window.__bh.disasters.sites.values()].reduce((n, s) => n + (s.st.fires?.size ?? 0), 0));
    if (kind === 'flood' || kind === 'tsunami') res.dbg = await page.evaluate(() => { const d = window.__bh.disasters, s = d.sites.get('me'); if (!s) return 'no site'; const f = d.flood(s), g = window.__bh.world.gen; return { wave: f.wave, from: f.from, base: f.base, front: s.st.front, i: s.st.i, ed: d.editor(s), owner: s.owner, me: window.__bh.mp?.sid, lows: f.cols.filter(([x, z]) => d.ground(x, z) < f.base + 4).length, g0: g.column(s.x, s.z).h, gr: d.ground(s.x, s.z) }; });
    if (kind === 'flood' || kind === 'tsunami') res.waterLeft = await page.evaluate(() => [...window.__bh.disasters.sites.values()].reduce((n, s) => n + (s.st.placed?.length ?? 0) / 3, 0) + window.__bh.disasters.held.size);
    out[kind] = res; console.log(kind, JSON.stringify(res));
  }
  await page.evaluate(() => window.__bh.setWeather(null));
};
