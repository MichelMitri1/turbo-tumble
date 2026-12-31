// A hard offset hit in the real game: which wheels come off, and does the car sit down on that corner?
// CARS=aurelia KMH=130 node tools/cz-shots.mjs "x=1" cz-scn-wheel.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  for (const car of (process.env.CARS ?? 'aurelia').split(',')) {
    await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=proving&car=${car}&traffic=0`, { waitUntil: 'domcontentloaded' });
    await waitFor(() => window.__cz?.playing, 60000);
    await sleep(800);
    const r = await ev(async (kmh) => {
      const g = window.__cz, v = g.player.v, f = v.frame, S = g.map.statics;
      S.addBox(f.ox + f.fx * 16 - f.rx * 0.95, f.oy + 0.6, f.oz + f.fz * 16 - f.rz * 0.95, 1.1, 2.4, 1.2, Math.atan2(-f.fx, -f.fz));
      S.finalize();
      v.launch(kmh / 3.6);
      await new Promise((r) => setTimeout(r, 5000));
      const { ox, oy, oz } = v.frame;
      return { kJ: Math.round(v.damage / 1000), off: v.wheels.map((w) => +w.detached).join(''), at: v.wheels.map((w) => w.detached ? Math.hypot(w.ax - ox, w.az - oz).toFixed(1) : '-').join(' '), high: v.wheels.map((w) => w.detached ? (w.ay - oy).toFixed(2) : '-').join(' '), tilt: +(Math.acos(Math.min(1, v.frame.uy)) * 57.3).toFixed(1), speed: +v.speed.toFixed(1) };
    }, Number(process.env.KMH ?? 130));
    console.log(car, JSON.stringify(r));
    for (const [n, y, p, d] of [['a', -2.5, 0.25, 6.5], ['b', 2.6, 0.3, 8]]) {
      await ev((y, p, d) => { const c = window.__cz.seats[0].cam; c.mode = 0; c.hold(y, p, d); }, y, p, d);
      await sleep(400); await shot(`off-${car}-${n}`);
    }
    await ev(() => window.__cz.resetPlayer(false)); await sleep(900);
    console.log(car, 'repaired', JSON.stringify(await ev(() => ({ off: window.__cz.player.v.wheels.map((w) => +w.detached).join(''), kJ: window.__cz.player.v.damage }))));
    await shot(`off-${car}-fixed`);
  }
};
