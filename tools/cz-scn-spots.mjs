// Look at places on the maps: SPOTS='[["proving",x,z,yaw,camYaw,pitch,dist,"name"],…]' node tools/cz-shots.mjs "x=1" cz-scn-spots.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  let at = '';
  for (const [map, x, z, yaw, cy, cp, cd, name] of JSON.parse(process.env.SPOTS)) {
    if (map !== at) {
      await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=${map}&car=${process.env.CAR ?? 'aurelia'}&traffic=0${process.env.Q ? `&${process.env.Q}` : ''}`, { waitUntil: 'domcontentloaded' });
      const t0 = Date.now();
      if (!(await waitFor(() => window.__cz?.playing || window.__cz?.screens.open === 'error', 90000))) { console.log(map, 'did not start'); continue; }
      console.log(map, 'loaded in', ((Date.now() - t0) / 1000).toFixed(1), 's');
      at = map;
    }
    await ev((x, z, yaw, cy, cp, cd) => { const g = window.__cz, v = g.player.v; v.repair(); v.place(x, g.map.hf.height(x, z) + 0.1, z, yaw); const c = g.seats[0].cam; c.mode = 0; c.cut(yaw); if (cy !== null) c.hold(cy, cp, cd); }, x, z, yaw, cy, cp, cd);
    await sleep(1600);
    await shot(name);
    console.log(name, JSON.stringify(await ev(() => { const g = window.__cz, i = g.renderer.info; return { ms: +g.frameMs.toFixed(1), calls: i.render.calls, tris: +(i.render.triangles / 1e6).toFixed(2), tex: i.memory.textures, geos: i.memory.geometries }; })));
  }
};
