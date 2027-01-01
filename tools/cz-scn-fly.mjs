// Free-camera pictures of the maps. Heights are metres above the ground at that point.
// CAMS='[["pinecrest",x,h,z,tx,th,tz,"name",fov?],…]' OUT=folder/ node tools/cz-shots.mjs "x=1" cz-scn-fly.mjs
// Several maps run side by side when started as separate commands. Q adds URL parameters, HUD=1 keeps the HUD.
export default async ({ page, ev, shot, waitFor, sleep }) => {
  let at = '';
  for (const [map, x, h, z, tx, th, tz, name, fov] of JSON.parse(process.env.CAMS)) {
    if (map !== at) {
      await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=${map}&car=${process.env.CAR ?? 'aurelia'}&traffic=${process.env.TRAFFIC ?? 0}${process.env.Q ? `&${process.env.Q}` : ''}`, { waitUntil: 'domcontentloaded' });
      const t0 = Date.now();
      if (!(await waitFor(() => window.__cz?.playing || window.__cz?.screens.open === "error", 45000))) { console.log(map, 'did not start'); continue; }
      console.log(map, 'loaded in', ((Date.now() - t0) / 1000).toFixed(1), 's');
      await ev(() => {
        const g = window.__cz, c = g.seats[0].cam;
        c.update = () => {
          const k = window.__fly, cam = c.cam;
          if (!k) return;
          cam.position.set(k[0], k[1], k[2]);
          cam.up.set(0, 1, 0);
          cam.lookAt(k[3], k[4], k[5]);
          cam.fov = k[6];
          cam.near = 0.2;
          cam.updateProjectionMatrix();
          cam.updateMatrixWorld();
        };
      });
      if (!process.env.HUD) await page.addStyleTag({ content: 'body > *:not(canvas), #app > *:not(canvas) { visibility: hidden !important } canvas { visibility: visible !important }' });
      if (!process.env.HUD) await ev(() => document.querySelectorAll('canvas').forEach((c) => c !== window.__cz.renderer.domElement && c.style.setProperty('display', 'none', 'important')));
      at = map;
    }
    // The car stands under the point looked at, because shadows follow it.
    await ev((x, h, z, tx, th, tz, fov) => {
      const g = window.__cz, H = (a, b) => g.map.hf.height(a, b);
      const v = g.player.v, d = Math.hypot(tx - x, tz - z) || 1, near = Math.min(1, 22 / d);
      const px = x + (tx - x) * near, pz = z + (tz - z) * near;
      if (!window.__keep) v.place(px, H(px, pz) + 0.1, pz, Math.atan2(-(tx - x), -(tz - z)));
      window.__fly = [x, H(x, z) + h, z, tx, H(tx, tz) + th, tz, fov ?? 58];
    }, x, h, z, tx, th, tz, fov);
    await sleep(Number(process.env.WAIT ?? 1500));
    await shot(name);
    console.log(name, JSON.stringify(await ev(() => { const g = window.__cz, i = g.renderer.info; return { ms: +g.frameMs.toFixed(1), calls: i.render.calls, tris: +(i.render.triangles / 1e6).toFixed(2) }; })));
  }
};
