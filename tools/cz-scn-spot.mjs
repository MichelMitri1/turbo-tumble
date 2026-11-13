export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__cz?.playing, 120000);
  const [x, z, yaw] = (process.env.SPOT ?? '0,0,0').split(',').map(Number);
  await ev((x, z, yaw) => { const g = window.__cz; const y = Math.max(g.map.hf.height(x, z), g.map.statics.topAt(x, z)); g.player.v.place(x, y + 0.3, z, yaw); g.player.v.launch(0); }, x, z, yaw);
  await sleep(+(process.env.WAIT ?? 3000));
  await shot('spot');
  console.log(JSON.stringify(await ev(() => { const v = window.__cz.player.v; return [v.frame.ox, v.frame.oy, v.frame.oz, v.frame.uy].map((a) => +a.toFixed(2)); })));
};
