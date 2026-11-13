// 2D + 3D smoke test: demos, painting, fps.
export default async ({ page, shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__fz);
  const stats = async (label) => console.log(label, await ev(() => { const a = window.__fz; return { fps: Math.round(a.fps), simMs: +a.simMs.toFixed(2), n: a.sim.count, dims: [a.sim.nx, a.sim.ny, a.sim.nz] }; }));
  for (const d of ['volcano', 'lab', 'reactor', 'storm']) {
    await ev((d) => window.__fz.loadDemo(d), d);
    await sleep(d === 'storm' ? 3000 : 6000);
    await stats(`2d ${d}`);
    await shot(`2d-${d}`);
  }
  // Paint with the mouse.
  await ev(() => window.__fz.sim.clear());
  await page.mouse.move(500, 300); await page.mouse.down();
  for (let k = 0; k < 20; k++) { await page.mouse.move(500 + k * 15, 300); await sleep(30); }
  await page.mouse.up();
  await sleep(1500);
  await stats('2d paint');
  await shot('2d-paint');
  await ev(() => window.__fz.setMode('3d'));
  for (const d of ['volcano', 'lab', 'reactor', 'storm']) {
    await ev((d) => window.__fz.loadDemo(d), d);
    await sleep(6000);
    await stats(`3d ${d}`);
    await shot(`3d-${d}`);
  }
  await ev(() => window.__fz.sim.clear());
  await page.mouse.move(640, 400); await page.mouse.down(); await sleep(1500); await page.mouse.up();
  await sleep(1500);
  await stats('3d paint');
  await shot('3d-paint');
};
