// Split screen with made-up gamepads: who drives what. node tools/cz-shots.mjs "x=1" cz-scn-split.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  let bad = 0;
  const ok = (c, n, m = '') => { console.log(`${c ? 'ok  ' : 'FAIL'} ${n}${m ? `  ${m}` : ''}`); if (!c) bad++; };
  await page.evaluateOnNewDocument(() => {
    const pad = (index) => ({ index, id: `Test pad ${index}`, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) });
    window.__pads = [pad(0), pad(1)];
    navigator.getGamepads = () => window.__pads;
  });
  const btn = (p, b, v) => ev((i, k, x) => { const q = window.__pads[i].buttons[k]; q.value = x; q.pressed = x > 0.5; }, p, b, v);
  const axis = (p, x) => ev((i, v) => { window.__pads[i].axes[0] = v; }, p, x);
  const tap = async (p, b) => { await btn(p, b, 1); await sleep(120); await btn(p, b, 0); await sleep(120); };
  const seats = () => ev(() => window.__cz.screens.seats.join(','));
  const click = (s) => ev((q) => { const e = document.querySelector(q); if (!e || e.disabled) return false; e.click(); return true; }, s);
  const cars = () => ev(() => window.__cz.seats.map((s) => ({ d: s.device, id: s.car.id, kmh: s.car.v.fwdSpeed * 3.6, steer: s.car.v.steer, thr: s.car.v.ctl.throttle, cam: s.cam.mode, x: s.car.v.frame.ox, z: s.car.v.frame.oz })));
  const green = () => waitFor(() => window.__cz.race?.phase === 'green', 60000);
  const again = async () => { await page.goto('http://localhost:5199/crumple-zone/', { waitUntil: 'domcontentloaded' }); await waitFor(() => window.__cz?.screens.open === 'menu', 30000); await ev(() => { const s = window.__cz.settings; s.circuit = 'handling'; s.rivals = 1; s.laps = 1; }); await click('[data-act="mode"][data-arg="split"]'); await sleep(300); };

  // ---- two gamepads
  await again();
  ok(await ev(() => !document.querySelector('.bar .go') || document.querySelector('.bar .go').disabled), 'no start with empty seats');
  await tap(1, 0); ok((await seats()) === 'pad1,', 'first pad to press takes seat one', await seats());
  await tap(1, 0); ok((await seats()) === 'pad1,', 'one pad cannot hold both seats');
  await tap(0, 0); ok((await seats()) === 'pad1,pad0', 'second pad takes seat two', await seats());
  await shot('split-menu');
  await click('.bar .go');
  ok(await green(), 'two-gamepad race starts');
  await btn(1, 7, 1); await sleep(3000);
  let c = await cars();
  ok(c[0].d === 'pad1' && c[0].kmh > 30 && Math.abs(c[1].kmh) < 3, 'pad 2 drives only car one', c.map((q) => q.kmh.toFixed(0)).join(' / '));
  await page.keyboard.down('w'); await sleep(1000); c = await cars();
  ok(Math.abs(c[1].kmh) < 3, 'the keyboard drives nobody here'); await page.keyboard.up('w');
  await btn(0, 7, 1); await axis(0, -1); await sleep(1200); c = await cars();
  ok(c[1].kmh > 5 && c[1].steer < -0.1 && Math.abs(c[0].steer) < 0.05, 'each stick steers its own car', c.map((q) => q.steer.toFixed(2)).join(' / '));
  await tap(0, 8); c = await cars();
  ok(c[0].cam !== c[1].cam, 'cameras change separately', c.map((q) => q.cam).join(' / '));
  ok((await ev(() => document.querySelectorAll('.hud').length)) === 2, 'a HUD for each');
  await shot('split-pads');
  await ev(() => { window.__pads[0].connected = false; window.dispatchEvent(new Event('gamepaddisconnected')); });
  ok(await waitFor(() => window.__cz.paused, 3000), 'unplugging a pad pauses the game');
  await shot('split-unplugged');

  // ---- keyboard and gamepad
  await again();
  await ev(() => { window.__pads[0].connected = true; });
  await page.keyboard.press('Space'); await sleep(200);
  if (!(await seats()).startsWith('keys')) { await page.keyboard.press('Enter'); await sleep(200); }
  await tap(0, 0); ok((await seats()) === 'keys,pad0', 'keyboard and pad take a seat each', await seats());
  await click('.bar .go'); await green();
  await page.keyboard.down('w'); await sleep(2500); c = await cars();
  ok(c[0].d === 'keys' && c[0].kmh > 25 && Math.abs(c[1].kmh) < 3, 'keyboard drives only car one', c.map((q) => q.kmh.toFixed(0)).join(' / '));
  await btn(0, 7, 1); await sleep(2500); c = await cars();
  ok(c[1].kmh > 25, 'pad drives car two');
  const m = await ev(() => ({ ms: window.__cz.frameMs, phys: window.__cz.physics.stepMs, calls: window.__cz.renderer.info.render.calls, tris: window.__cz.renderer.info.render.triangles }));
  console.log(`     ${m.ms.toFixed(1)} ms a frame, physics ${m.phys.toFixed(1)} ms, ${m.calls} calls, ${(m.tris / 1e6).toFixed(2)} M triangles`);
  await shot('split-keys');
  console.log(bad ? `FAILED (${bad})` : 'PASS (split)');
};
