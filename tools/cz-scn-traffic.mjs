export default async ({ page, shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__cz?.playing, 120000);
  await sleep(2000);
  await shot('traffic-start');
  const log = async (tag) => console.log(tag, JSON.stringify(await ev(() => {
    const g = window.__cz;
    return { fps: Math.round(g.fps), stepMs: +g.ph?.stepMs?.toFixed?.(2) || g.physics?.stepMs,
      ai: g.traffic.map((t) => [Math.round(Math.hypot(t.v.vel[0], t.v.vel[2]) * 3.6), t.ai?.wrecked ? 'W' : '', Math.round(t.v.frame.ox), Math.round(t.v.frame.oz)].join(':')) };
  })));
  for (let k = 0; k < 10; k++) { await sleep(4000); await log('t' + (k + 1) * 4); }
  // Chase the nearest traffic car with the orbit view for a shot
  await ev(() => { const g = window.__cz; const t = g.traffic[0]; if (t) { g.player.v.place(t.v.frame.ox + 8, t.v.frame.oy + 3, t.v.frame.oz + 8, 0); } });
  await sleep(2500);
  await shot('traffic-near');
};
