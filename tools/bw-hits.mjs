/** Exact, stepped play in the browser: hit, push or drag someone and photograph what follows from beside them. */
const CASES = { chest: [2, 1, 0.05, 1], leg: [10, 1, -0.22, 1], arm: [4, 1, -0.1, 1], belly: [1, 2, 0, 1], shotgun: [2, 3, 0, 1], head: [3, 1, 0.12, 1], push: [2, 0, 0.1, 1], twice: [2, 1, 0, 3], back: [2, 1, 0, 1], knife: [1, 6, 0.05, 1], blast: [0, 7, 0, 1] };
const T = (process.env.T ?? '0.1,0.35,0.8,1.6,3,7').split(',').map(Number);
export default async ({ shot, ev, waitFor, errors }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000); await ev(() => window.__bw.start()); await ev(() => { window.__bw.manual = true; window.__bw.ui.hidden = true; window.__bw.ui.playing(true); });
  const K = process.env.CASE ?? 'chest', [part, tool, dy, n] = CASES[K];
  await ev((K, t) => {
    const b = window.__bw, s = b.session, a = s.sim.people[0], f = () => new b.Vector3(0, 0, 1).applyQuaternion(a.rag.q[0]);
    b.select(t); b.advance(0.6);
    window.stand = (d) => { const p = a.rag.p[0], g = f(), y = Math.atan2(g.x, g.z) + (K === 'back' ? 3 : 0.3); s.player.teleport(new b.Vector3(p.x + Math.sin(y) * d, p.y - 0.93, p.z + Math.cos(y) * d)); };
    window.look = (part, dy = 0) => { const q = a.rag.p[part], e = s.player.eye; s.player.yaw = Math.atan2(e.x - q.x, e.z - q.z); s.player.pitch = Math.atan2(q.y + dy - e.y, Math.hypot(e.x - q.x, e.z - q.z)); };
    window.stand(['push', 'knife'].includes(K) ? 1.15 : 2.6); b.advance(1 / 60);
    // Watch from the front quarter, about chest height, following slowly.
    const g = f(), yaw = Math.atan2(g.x, g.z) + 0.95, c = a.rag.p[0].clone();
    b.view = (cam) => { const p = a.rag.p[1]; c.lerp(p, 0.2); cam.position.set(c.x + Math.sin(yaw) * 2.7, a.rag.ground + 1.35, c.z + Math.cos(yaw) * 2.7); cam.lookAt(c.x, (c.y + a.rag.ground + 0.75) / 2, c.z); cam.fov = 50; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
  }, K, tool);
  for (let i = 0; i < n; i++) await ev((p, dy, K) => { const b = window.__bw, s = b.session; window.look(p, dy); if (K === 'push') { const f = s.player.forward(new b.Vector3()); s.sim.shove(s.player.eye, f, 46, 1.7); b.advance(1 / 60); } else if (K === 'blast') { const q = s.sim.people[0].rag.p[0]; s.sim.blast(new b.Vector3(q.x + 1.6, q.y - 0.7, q.z + 0.6), 1); b.advance(1 / 60); } else { b.hold = true; b.press(); b.advance(2 / 60); b.hold = false; if (K === 'twice') b.advance(0.35); } }, part, dy, K);
  let at = 0; for (const t of T) { await ev((d) => window.__bw.advance(d), t - at); at = t; await shot(`${K}-${t}`); }
  console.log(K, JSON.stringify(await ev(() => { const s = window.__bw.session, a = s.sim.people[0], v = s.views.get(a); return { phase: a.phase, mood: a.mood, steps: a.steps, falls: a.falls, status: a.cond.status, stains: v.stained, marks: s.marks.count, drain: +a.cond.drain.toFixed(4), pain: +a.cond.pain.toFixed(2), sounds: window.__bw.snd.started, y: +a.rag.p[0].y.toFixed(2) }; })));
};
