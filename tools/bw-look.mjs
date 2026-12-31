/** Looks round a location: walls in every direction, a person near and far. */
export default async ({ page, shot, ev, waitFor, sleep }) => {
  if (!(await waitFor(() => window.__bw?.phase === 'menu' || window.__bw?.phase === 'play', 60000))) { await shot('stuck'); return; }
  await sleep(800); await shot('menu');
  await ev(() => window.__bw.start()); await sleep(1500);
  await ev(() => { window.__bw.frozen = true; });
  const go = async (n, x, y, z, yaw, pitch = 0) => { await ev((x, y, z, a, p) => { const b = window.__bw, s = b.session; s.player.teleport(new b.Vector3(x, y, z)); s.player.yaw = a; s.player.pitch = p; }, x, y, z, yaw, pitch); await sleep(350); await shot(n); };
  const m = await ev(() => { const d = window.__bw.session.place.data.marks, a = window.__bw.session.sim.people[0], p = a.rag.p[0]; return { ...d, probes: 0, p: [p.x, p.y, p.z], yaw: Math.atan2(...(() => { const f = new window.__bw.Vector3(0, 0, 1).applyQuaternion(a.rag.q[0]); return [f.x, f.z]; })()) }; });
  const [sx, sy, sz] = m.start[0]; await go('w', sx, sy, sz, Math.PI / 2); await go('n', sx, sy, sz, 0, 0.05); await go('e', sx - 3, sy, sz, -Math.PI / 2, 0.05); await go('s', sx - 4, sy, sz - 2, Math.PI, 0.05);
  const [bx, , bz] = m.bounds[0]; await go('corner', bx + 2.2, 0, bz + 2.2, Math.PI * 1.25);
  const [px, py, pz] = m.p, f = (d, a, h = 0, pit = -0.04) => [px + Math.sin(a) * d, py - 0.93 + h, pz + Math.cos(a) * d, a, pit];
  await go('face', ...f(0.75, m.yaw + 0.3, 0, -0.02)); await go('body', ...f(2.2, m.yaw + 0.5, -0.1, -0.2)); await go('back', ...f(1.6, m.yaw + 2.8, 0, -0.2));
  console.log(JSON.stringify(await ev(() => { const b = window.__bw, r = b.gfx.renderer.info; return { calls: r.render.calls, tris: r.render.triangles, gpu: +b.gfx.gpuMs.toFixed(2), cpu: +b.stats.cpu.toFixed(2), tex: r.memory.textures, geo: r.memory.geometries }; })));
};
