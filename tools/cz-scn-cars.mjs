// Inspect cars in the real game: CARS=meridian,atlas node tools/cz-shots.mjs "x=1" cz-scn-cars.mjs
// VIEWS=front,rear,side,close,driver,hood,crash (default all).
export default async ({ page, ev, shot, waitFor, sleep }) => {
  const views = (process.env.VIEWS ?? 'front,rear,side,close,driver,hood,crash').split(',');
  const extra = process.env.Q ? `&${process.env.Q}` : '';
  for (const car of (process.env.CARS ?? 'meridian').split(',')) {
    await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=proving&car=${car}&traffic=0${extra}`, { waitUntil: 'domcontentloaded' });
    if (!(await waitFor(() => window.__cz?.playing, 60000))) { console.log(car, 'did not start'); continue; }
    await sleep(1200);
    const cam = async (yaw, pitch, dist) => {
      await ev((y, p, d) => { const c = window.__cz.seats[0].cam; c.mode = 0; c.hold(y, p, d); }, yaw, pitch, dist);
      await sleep(250);
    };
    const set = {
      back: async () => cam(0, 0.135, 5.2),
      front: async () => cam(2.5, 0.16, 5.6), rear: async () => cam(0.6, 0.2, 5.6), side: async () => cam(1.571, 0.08, 6), close: async () => cam(2.75, 0.1, 3.6),
      driver: async () => { await ev(() => { window.__cz.seats[0].cam.mode = 3; }); await sleep(250); }, hood: async () => { await ev(() => { window.__cz.seats[0].cam.mode = 2; }); await sleep(250); },
      // Lights, paint, every camera, a lost wheel and the repair: checked by number, not by eye.
      features: async () => {
        const r = await ev(async () => {
          const g = window.__cz, p = g.player, v = p.v, nap = (ms) => new Promise((z) => setTimeout(z, ms)), out = {};
          p.view.setLights(true); await nap(200); out.lights = p.view.lightsOn; p.view.setLights(false);
          const before = p.paint, other = v.spec.paints.find((q) => q !== before);
          g.act('paint', other); out.paint = p.paint === other; g.resume();
          out.cams = [];
          for (let m = 0; m < 5; m++) { g.seats[0].cam.mode = m; await nap(350); const c = g.seats[0].cam.camera ?? g.seats[0].cam.cam; const f = v.frame; out.cams.push(c ? +Math.hypot(c.position.x - f.ox, c.position.y - f.oy, c.position.z - f.oz).toFixed(1) : null); }
          g.seats[0].cam.mode = 0;
          const w = v.wheels[0]; w.detached = true; w.ax = v.pos[w.hub * 3] ?? v.frame.ox; w.ay = v.frame.oy + 0.4; w.az = v.frame.oz; await nap(700);
          out.lost = v.wheels.filter((q) => q.detached).length; out.lean = +v.frame.uy.toFixed(3);
          return out;
        });
        await shot(`${car}-wheel-off`);
        const fixed = await ev(async () => { const g = window.__cz; g.resetPlayer(false); await new Promise((z) => setTimeout(z, 900)); const v = g.player.v; return { wheels: v.wheels.filter((q) => !q.detached).length, kJ: v.damage / 1000, up: +v.frame.uy.toFixed(3) }; });
        console.log(car, 'features', JSON.stringify({ ...r, fixed }));
      },
      crash: async () => {
        await cam(2.45, 0.22, 6);
        console.log(car, JSON.stringify(await ev(async () => {
          const g = window.__cz, v = g.player.v;
          const f = v.frame, S = g.map.statics;
          // An offset concrete block 9 m ahead of the nose.
          S.addBox(f.ox + f.fx * 11 + f.rx * 0.5, f.oy + 0.6, f.oz + f.fz * 11 + f.rz * 0.5, 2.4, 2.4, 1.2, Math.atan2(-f.fx, -f.fz));
          S.finalize();
          v.launch(60 / 3.6);
          await new Promise((r) => setTimeout(r, 2200));
          return { kJ: +(v.damage / 1000).toFixed(0), broken: v.brokenBeams, lamps: g.player.view.uniforms.uLampOk.value.toArray(), crack: g.player.view.uniforms.uCrack.value.toArray().map((n) => +n.toFixed(2)) };
        })));
      },
    };
    for (const v of views) {
      await set[v]();
      await shot(`${car}-${v}`);
      if (v !== 'crash') continue;
      for (const [n, y, p, d] of [['crash-b', 2.0, 0.5, 4.6], ['crash-c', -2.4, 0.2, 5]]) {
        await cam(y, p, d);
        await shot(`${car}-${n}`);
      }
    }
    console.log(car, JSON.stringify(await ev(() => { const g = window.__cz, i = g.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geos: i.memory.geometries, tex: i.memory.textures, programs: i.programs.length }; })));
  }
};
