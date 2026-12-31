/** A frightened run, seen from the side: twelve frames a tenth of a second apart, then the stop. */
export default async ({ shot, ev, waitFor }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000);
  await ev(async () => { const b = window.__bw; await b.start(); b.manual = true; b.ui.hidden = true; b.ui.playing(true); const s = b.session; for (const a of [...s.sim.people]) s.remove(a); s.player.teleport(new b.Vector3(12, 0, 0)); await s.spawn({ who: 'f08', at: new b.Vector3(4, 0, .6), yaw: -1.57 }); await s.spawn({ who: 'm05', at: new b.Vector3(3, 0, -.8), yaw: -1.57 }); b.advance(.5); for (const a of s.sim.people) a.setMood('flee');
    b.view = (c) => { const p = s.sim.people.map((a) => a.rag.p[0]), x = (p[0].x + p[1].x) / 2, z = (p[0].z + p[1].z) / 2; c.position.set(x - .6, 1.3, z + 4.4); c.lookAt(x - .1, .92, z); c.fov = 44; c.updateProjectionMatrix(); c.updateMatrixWorld(); }; b.advance(1.1); });
  for (let i = 0; i < 12; i++) { await ev((i) => { for (const a of window.__bw.session.sim.people) (a.mood = 'flee'), (a.moodT = .5); window.__bw.advance(i < 8 ? .1 : .5); }, i); await shot(`r${i}`); }
};
