/** Night shift, stepped: the player turns to whoever is nearest and shoots from wave time 6 s on. */
export default async ({ shot, ev, waitFor }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000); await ev(async () => { const b = window.__bw; await b.start(); b.manual = true; b.select(4); });
  const run = (sec, fire) => ev(async (sec, fire) => { const b = window.__bw, s = b.session; for (let i = 0; i < sec * 10; i++) { const p = s.player, near = s.sim.people.filter((a) => a.infected && a.cond.awake > .2).sort((x, y) => x.rag.p[0].distanceTo(p.pos) - y.rag.p[0].distanceTo(p.pos))[0]; let on = false; if (near) { const q = near.rag.p[2], e = p.eye, d = q.distanceTo(e); p.yaw = Math.atan2(e.x - q.x, e.z - q.z); p.pitch = Math.atan2(q.y - e.y, Math.hypot(e.x - q.x, e.z - q.z)); on = fire && d < 9; } b.hold = on && i % 3 === 0; b.advance(.1); await new Promise((r) => setTimeout(r)); if (b.mags[4] === 0) b.press('KeyR'); } b.hold = false; }, sec, fire);
  for (let t = 0; t < 9; t++) { await run(6, t > 0); await shot(`t${t}`); }
  console.log(JSON.stringify(await ev(() => { const s = window.__bw.session; return { wave: s.wave, hp: s.player.hp, over: s.over, stopped: s.stopped, people: s.sim.people.map((a) => [a.phase, a.mood, +a.speed.toFixed(1), +a.rag.p[0].distanceTo(s.player.pos).toFixed(1)]), sim: +window.__bw.stats.sim.toFixed(2) }; })));
};
