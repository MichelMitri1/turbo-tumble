// Corners with real key presses: node tools/cz-shots.mjs "autostart=1&map=proving&car=meridian&traffic=0" cz-scn-corner.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  await waitFor(() => window.__cz?.playing, 90000);
  await sleep(800);
  for (const kmh of [50, 90]) {
    await ev((kmh) => { const g = window.__cz, v = g.player.v, y = Math.atan2(-v.frame.fx, -v.frame.fz); v.repair(); v.place(v.frame.ox, v.frame.oy + 0.05, v.frame.oz, 0); v.launch(kmh / 3.6); window.__h = Math.atan2(v.frame.fx, -v.frame.fz); window.__y = y; }, kmh);
    await page.keyboard.down('KeyW');
    await sleep(250);
    await page.keyboard.down('KeyD');
    const t0 = Date.now();
    let turned = 0, half = false;
    while (Date.now() - t0 < 6000 && turned < 90) {
      turned = await ev(() => { const f = window.__cz.player.v.frame, h = Math.atan2(f.fx, -f.fz) - window.__h; return (Math.atan2(Math.sin(h), Math.cos(h)) * 180) / Math.PI; });
      if (turned > 40 && !half) { half = true; await shot(`corner-${kmh}`); }
      await sleep(15);
    }
    console.log(`${kmh} km/h: turned ${turned.toFixed(0)} degrees in ${((Date.now() - t0) / 1000).toFixed(2)} s (screenshot included), now ${await ev(() => (window.__cz.player.v.speed * 3.6).toFixed(0))} km/h`);
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    await sleep(700);
  }
};
