// A hard hit from the side of the camera: CARS=aurelia,porter KMH=110 node tools/cz-shots.mjs "x=1" cz-scn-smash.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  const kmh = Number(process.env.KMH ?? 110);
  for (const car of (process.env.CARS ?? 'aurelia').split(',')) {
    await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=proving&car=${car}&traffic=0`, { waitUntil: 'domcontentloaded' });
    if (!(await waitFor(() => window.__cz?.playing, 60000))) { console.log(car, 'did not start'); continue; }
    await sleep(1000);
    const r = await ev(async (kmh) => {
      const g = window.__cz, v = g.player.v, f = v.frame, S = g.map.statics;
      S.addBox(f.ox + f.fx * 13 + f.rx * 0.6, f.oy + 0.6, f.oz + f.fz * 13 + f.rz * 0.6, 2.2, 2.6, 1.2, Math.atan2(-f.fx, -f.fz));
      S.finalize();
      v.launch(kmh / 3.6);
      await new Promise((z) => setTimeout(z, 2500));
      return { kJ: +(v.damage / 1000).toFixed(0), wheels: v.wheels.filter((w) => !w.detached).length };
    }, kmh);
    for (const [n, y, p, d] of [['a', 2.5, 0.18, 4.6], ['b', -2.3, 0.3, 4.6]]) {
      await ev((y, p, d) => { const g = window.__cz, c = g.seats[0].cam, f = g.player.v.frame; c.mode = 0; c.hold(y + Math.atan2(-f.fx, -f.fz), p, d); }, y, p, d);
      await sleep(300);
      await shot(`smash-${car}-${n}`);
    }
    console.log(car, JSON.stringify(r));
  }
};
