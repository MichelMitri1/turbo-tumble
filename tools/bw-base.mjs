// Plays the real interface (menu clicks, keys, mouse) and photographs it. Used for the before/after record.
export default async ({ page, shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw, 60000);
  await sleep(1500);
  await shot('menu');
  const start = await page.$('#bw-start');
  if (start) await start.click();
  await waitFor(() => window.__bw.G && window.__bw.G.subjects.length > 0, 60000);
  await sleep(2500);
  await shot('start');
  await ev(() => window.__bw.setPaused(false));
  await page.mouse.click(640, 360);
  await sleep(600);
  await shot('shot1');
  await sleep(1500);
  await shot('shot2');
  await sleep(2500);
  await shot('shot3');
  console.log(await ev(() => { const B = window.__bw; const i = B.renderer.info; return JSON.stringify({ tris: i.render.triangles, calls: i.render.calls, geo: i.memory.geometries, tex: i.memory.textures }); }));
};
