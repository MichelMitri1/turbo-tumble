/** Everyone, full length and close. */
export default async ({ shot, ev, waitFor }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000);
  await ev(async () => { const b = window.__bw; await b.start(); b.manual = true; b.ui.hidden = true; b.ui.playing(true); const s = b.session; for (const a of [...s.sim.people]) s.remove(a);
    const ids = ['m08', 'f08', 'm12', 'f14', 'm05', 'm06', 'f05', 'm14']; for (let i = 0; i < 8; i++) await s.spawn({ who: ids[i], at: new b.Vector3(-3.2 + (i % 4) * 1.15 + (i > 3 ? .5 : 0), 0, 1.2 - (i > 3 ? 1.3 : 0)), yaw: 0.2 }); s.player.teleport(new b.Vector3(8, 0, -3)); b.advance(.7);
    b.view = (c) => { c.position.set(-1.6, 1.55, 5.2); c.lookAt(-1.4, .95, .5); c.fov = 46; c.updateProjectionMatrix(); c.updateMatrixWorld(); }; b.advance(.02); }); await shot('all');
  for (let i = 0; i < 8; i++) { await ev((i) => { const b = window.__bw, a = b.session.sim.people[i]; b.view = (c) => { const h = a.rag.p[3], g = new b.Vector3(0, 0, 1).applyQuaternion(a.rag.q[2]), y = Math.atan2(g.x, g.z) + .45; c.position.set(h.x + Math.sin(y) * .85, h.y + .08, h.z + Math.cos(y) * .85); c.lookAt(h.x, h.y + .02, h.z); c.fov = 36; c.updateProjectionMatrix(); c.updateMatrixWorld(); }; b.advance(.02); }, i); await shot(`face${i}`); }
};
