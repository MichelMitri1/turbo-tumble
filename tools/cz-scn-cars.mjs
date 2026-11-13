// Garage line-up: every car from the side and three-quarter.
export default async ({ ev, shot, waitFor, sleep }) => {
  await waitFor(() => window.__cz?.playing, 90000);
  await sleep(1500);
  const ids = (process.env.CARS ?? 'aurelia,meridian,kestrel,vantor,ridgeback,atlas,porter').split(',');
  for (const id of ids) {
    await ev(async (id) => { const g = window.__cz; await g.swapPlayerCar(id); g.camDist = 6.5; }, id);
    await sleep(1800);
    for (const [name, yaw, pitch] of [['side', 1.45, 0.12], ['front34', 2.5, 0.18], ['rear34', -0.7, 0.25]]) {
      await ev((a) => { const g = window.__cz; g.orbitYaw = a[0]; g.camPitch = a[1]; g.orbitTimer = 99; }, [yaw, pitch]);
      await sleep(700);
      await shot(`${id}-${name}`);
    }
  }
};
