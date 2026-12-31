// A crash frame by frame, from the side: CARS=aurelia KMH=70 node tools/cz-shots.mjs "x=1" cz-scn-frames.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  const kmh = Number(process.env.KMH ?? 70);
  for (const car of (process.env.CARS ?? 'aurelia').split(',')) {
    await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=proving&car=${car}&traffic=0`, { waitUntil: 'domcontentloaded' });
    if (!(await waitFor(() => window.__cz?.playing, 60000))) { console.log(car, 'did not start'); continue; }
    await sleep(800);
    await ev((kmh) => {
      const g = window.__cz, v = g.player.v, f = v.frame, S = g.map.statics;
      S.addBox(f.ox + f.fx * 9 + f.rx * 0.5, f.oy + 0.6, f.oz + f.fz * 9 + f.rz * 0.5, 2.4, 2.6, 1.2, Math.atan2(-f.fx, -f.fz));
      S.finalize();
      const w = g.physics, h = Math.atan2(-f.fx, -f.fz);
      const c = g.seats[0].cam; c.mode = 0; c.hold(h + 2.1, 0.12, 4.4);
      v.launch(kmh / 3.6);
      // Step by hand from here on: the pictures are exact moments, however long a screenshot takes.
      while (v.damage < 500) w.step(1 / 240);
      window.__step = (ms) => { w.paused = false; for (let t = 0; t < ms; t += 1000 / 240) w.step(1 / 240); w.paused = true; };
      w.paused = true;
    }, kmh);
    const log = [];
    for (const [k, ms] of [30, 50, 80, 140, 300, 700].entries()) {
      log.push(await ev((ms) => { window.__step(ms); const v = window.__cz.player.v; return v.wheels.slice(0, 2).map((q) => (q.steer * 57.3).toFixed(0)).join('/'); }, ms));
      await sleep(220);
      await shot(`frames-${car}-${k}`);
    }
    console.log(car, 'front wheel angles (deg):', log.join('  '));
  }
};
