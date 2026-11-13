export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__cz?.playing, 120000);
  const [x, y, z, tx, tz] = (process.env.CAM ?? '0,200,0,0,0').split(',').map(Number);
  await ev((x, y, z, tx, tz) => { const g = window.__cz; g.updateCamera = () => {}; g.camera.position.set(x, y, z); g.camera.lookAt(tx, 30, tz); g.worldView.update(g.camera.position, true); }, x, y, z, tx, tz);
  await sleep(+(process.env.WAIT ?? 6000));
  await shot(process.env.NAME ?? 'top');
};
