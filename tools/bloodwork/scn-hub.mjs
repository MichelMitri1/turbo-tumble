/** The hub card's picture: OUT=… W=1920 H=1080 node tools/bw-shots.mjs "seed=5&place=hall&quality=high" ./bloodwork/scn-hub.mjs */
export default async ({ shot, ev, waitFor }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000);
  await ev(async () => {
    const b = window.__bw; await b.start(); b.manual = true; b.select(0); b.ui.hidden = true; b.ui.playing(true); const s = b.session, V = b.Vector3;
    for (const a of [...s.sim.people]) s.remove(a);
    window.A = await s.spawn({ who: 'm08', at: new V(1.2, 0, 1.0), yaw: 1.2 }); window.B = await s.spawn({ who: 'f08', at: new V(-0.9, 0, -0.9), yaw: 0.9 }); window.C = await s.spawn({ who: 'm12', at: new V(3.0, 0, -1.6), yaw: 0.4 });
    b.view = (c) => { c.position.set(4.0, 1.25, 4.2); c.lookAt(0.9, 1.0, -0.6); c.fov = 42; c.updateProjectionMatrix(); c.updateMatrixWorld(); };
    for (let i = 0; i < 70; i++) b.step(1 / 60); const c = A.rag.p[2].clone(); c.y += 0.18; const d = new V(-1, 0, -0.35).normalize(); s.sim.shove(c.addScaledVector(d, -0.9), d, 95);
  });
  for (let i = 0; i < 8; i++) { await ev(() => { for (let k = 0; k < 7; k++) window.__bw.step(1 / 60); }); await shot(`h${i}`); }
};
