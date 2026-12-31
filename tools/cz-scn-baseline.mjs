// Baseline tour: menu, each map, crash, cameras. node tools/cz-shots.mjs "x=1" cz-scn-baseline.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  await sleep(2500);
  await shot('menu');
  for (const [map, car, traffic] of [['proving', 'aurelia', 0], ['pinecrest', 'meridian', 6], ['redmesa', 'ridgeback', 2]]) {
    await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=${map}&car=${car}&traffic=${traffic}`, { waitUntil: 'domcontentloaded' });
    await waitFor(() => window.__cz?.playing, 90000);
    await sleep(3500);
    await shot(`${map}-${car}`);
    const r = await ev(async () => {
      const g = window.__cz; const o = [];
      for (let i = 0; i < 120; i++) { await new Promise((r) => requestAnimationFrame(r)); o.push(g.physics.stepMs); }
      const t0 = performance.now(); for (let i = 0; i < 60; i++) await new Promise((r) => requestAnimationFrame(r));
      return { frameMs: ((performance.now() - t0) / 60).toFixed(2), physMs: (o.reduce((a, b) => a + b, 0) / o.length).toFixed(2), calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, heapMB: Math.round(performance.memory.usedJSHeapSize / 1e6), kmhNoThrottle: (g.player.v.fwdSpeed * 3.6).toFixed(1), px: g.renderer.getPixelRatio() };
    });
    console.log(map, JSON.stringify(r));
    await ev(() => { window.__cz.camMode = 3; });
    await sleep(700);
    await shot(`${map}-${car}-driver`);
  }
};
