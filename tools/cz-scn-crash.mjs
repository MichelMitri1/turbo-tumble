export default async ({ ev, shot, waitFor, sleep }) => {
  await waitFor(() => window.__cz?.playing, 90000);
  if (process.env.HIDEHUD) await ev(() => { const st = document.createElement('style'); st.textContent = '.cz-hud, .cz-info, .cz-hint, .cz-toast, .cz-gauge, .cz-help, .cz-back { visibility: hidden !important }'; document.head.appendChild(st); });
  await sleep(1000);
  const car = process.env.CAR ?? 'aurelia';
  const kmh = Number(process.env.KMH ?? 60);
  await ev(async (a) => {
    const g = window.__cz;
    if (g.player.spec.id !== a[0]) await g.swapPlayerCar(a[0]);
    const v = g.player.v;
    v.repair();
    v.place(0, 20.1, -70, 0);
    g.camYaw = 0;
  }, [car]);
  await sleep(1500);
  await ev((a) => { const g = window.__cz; g.player.v.launch(a / 3.6); g.orbitYaw = 1.2; g.camPitch = 0.25; g.orbitTimer = 99; }, kmh);
  await sleep(2600);
  await shot(`crash-${car}-side`);
  await ev(() => { const g = window.__cz; g.orbitYaw = 2.6; g.camPitch = 0.3; g.camDist = 6; });
  await sleep(600);
  await shot(`crash-${car}-front`);
  await ev(() => { const g = window.__cz; for (const c of [g.player]) c.view.setDebug(true); g.orbitYaw = 1.9; });
  await sleep(500);
  await shot(`crash-${car}-beams`);
  console.log(await ev(() => { const v = window.__cz.player.v; return `dmg ${(v.damage/1000).toFixed(1)} kJ broken ${v.brokenBeams} detached ${v.wheels.filter(w=>w.detached).length}`; }));
};
