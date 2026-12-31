// A rollover picture by picture: CARS=meridian KMH=75 node tools/cz-shots.mjs "x=1" cz-scn-roll.mjs
// The car slides sideways into a curb. Every 0.2 s of its tumble is one picture.
export default async ({ page, ev, shot, waitFor, sleep }) => {
  const kmh = Number(process.env.KMH ?? 75);
  for (const car of (process.env.CARS ?? 'meridian').split(',')) {
    await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=proving&car=${car}&traffic=0`, { waitUntil: 'domcontentloaded' });
    if (!(await waitFor(() => window.__cz?.playing, 60000))) { console.log(car, 'did not start'); continue; }
    await sleep(800);
    await ev((kmh) => {
      const g = window.__cz, v = g.player.v, f = v.frame, S = g.map.statics, w = g.physics;
      const h = Math.atan2(-f.fx, -f.fz);
      S.addBox(f.ox + f.rx * 4, f.oy + 0.1, f.oz + f.rz * 4, 0.8, 0.2, 30, h);
      S.finalize();
      const c = g.seats[0].cam; c.mode = 0; c.hold(h + 0.5, 0.22, 7);
      for (let i = 0; i < v.n; i++) { v.vel[i * 3] = (f.rx * kmh) / 3.6; v.vel[i * 3 + 2] = (f.rz * kmh) / 3.6; }
      window.__step = (ms) => { w.paused = false; for (let t = 0; t < ms; t += 1000 / 240) w.step(1 / 240); w.paused = true; };
      w.paused = true;
    }, kmh);
    for (let k = 0; k < 12; k++) {
      await ev((ms) => window.__step(ms), k ? 200 : 60);
      await sleep(180);
      await shot(`roll-${car}-${k}`);
    }
    await ev(() => window.__step(4000));
    await sleep(400);
    await shot(`roll-${car}-end`);
    console.log(car, await ev(() => { const v = window.__cz.player.v; return `up ${v.frame.uy.toFixed(2)} damage ${(v.damage / 1000).toFixed(0)} kJ wheels ${v.wheels.filter((q) => !q.detached).length}`; }));
  }
};
