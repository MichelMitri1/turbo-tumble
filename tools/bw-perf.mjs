/** Frame times in the real page: every picture setting against 1, 4, 8 and 12 people who are running, being shot at and bleeding. Run alone.
 *  W=1920 H=1080 Q=high node tools/bw-shots.mjs seed=5 bw-perf.mjs   (GORE=1: a close shotgun blast into somebody four times a second) */
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000); await ev(() => window.__bw.start()); await sleep(600);
  const rows = []; const Q = (process.env.Q ?? 'low,medium,high').split(',');
  for (const n of [1, 4, 8, 12]) {
    await ev(async (n) => { const b = window.__bw, s = b.session; while (s.sim.people.length < n) if (!(await s.spawn())) break; b.select(4); }, n); await sleep(400);
    for (const q of Q) {
      await ev((q) => { const b = window.__bw, s = b.session, m = s.place.data.marks; b.settings.quality = q; b.apply(); s.player.teleport(new b.Vector3(...m.start[0])); s.player.yaw = Math.PI / 2; s.player.pitch = -.08; }, q); await sleep(900);
      const r = await ev(async (gore) => { const R = (await import('/src/bloodwork/sim/ballistics.ts')).ROUNDS; let most = 0; return new Promise((done) => { const b = window.__bw, s = b.session, dt = [], sim = [], cpu = []; let last = 0, t0 = 0, k = 0; b.hold = !gore;
        const f = (now) => { if (!t0) t0 = now; else { dt.push(now - last); sim.push(s.sim.cost); } last = now; if (gore && k % 15 === 7) { const a = s.sim.people[(k * 7) % s.sim.people.length], t = a.rag.p[[2, 3, 11, 5, 1, 14][(k / 15 | 0) % 6]].clone(), o = t.clone(); o.x += Math.sin(k) * 1.2; o.z += Math.cos(k) * 1.2; o.y += .3; s.sim.fire(o, t.sub(o).normalize(), R.shot, 1); most = Math.max(most, s.spray.count); } if (++k % 20 === 0) for (const a of s.sim.people) if (a.cond.awake > .5) (a.mood = 'flee'), (a.moodT = .5); b.mags[4] = 30; if (now - t0 < 2200) requestAnimationFrame(f); else { b.hold = false; const p = (l, x) => +[...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * x))].toFixed(1); done({ drops: most, marks: s.marks.count, people: s.sim.people.length, frames: dt.length, p50: p(dt, .5), p95: p(dt, .95), p99: p(dt, .99), worst: p(dt, 1), over20: dt.filter((x) => x > 20).length, sim50: p(sim, .5), sim95: p(sim, .95), sim100: p(sim, 1), cpu: +b.stats.cpu.toFixed(1), gpu: +b.gfx.gpuMs.toFixed(1), calls: b.gfx.renderer.info.render.calls, tris: b.gfx.renderer.info.render.triangles, heap: Math.round(performance.memory.usedJSHeapSize / 1e6) }); } }; requestAnimationFrame(f); }); }, !!process.env.GORE);
      rows.push({ q, ...r });
    }
  }
  console.table(rows); const gl = await ev(() => { const g = window.__bw.gfx.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return [e && g.getParameter(e.UNMASKED_RENDERER_WEBGL), innerWidth, innerHeight, devicePixelRatio, window.__bw.gfx.renderer.domElement.width, window.__bw.gfx.renderer.domElement.height].join(' '); }); console.log(gl);
};
