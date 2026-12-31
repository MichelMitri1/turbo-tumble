/** The longest frame after everything a player can do for the first time in a session. */
export default async ({ ev, waitFor, sleep }) => {
  const t0 = Date.now(); await waitFor(() => window.__bw?.phase === 'menu', 60000); console.log('menu ready after', ((Date.now() - t0 + 2500) / 1000).toFixed(1), 's (first 2.5 s are a fixed wait)');
  const watch = (name, fn, ms = 700) => ev((name, src, ms) => new Promise((done) => { const dt = []; let last = performance.now(), t0 = last, k = 0, long = []; const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration)))); try { po.observe({ entryTypes: ['longtask'] }); } catch {}
    const f = (now) => { dt.push(now - last); last = now; if (++k === 3) (0, eval)(`(${src})()`); if (now - t0 < ms) requestAnimationFrame(f); else { po.disconnect(); done(`${name.padEnd(26)} worst ${Math.max(...dt.slice(1)).toFixed(0)} ms, over 25 ms: ${dt.slice(1).filter((x) => x > 25).length}${long.length ? '  long tasks ' + long.join(',') : ''}`); } }; requestAnimationFrame(f); }), name, fn.toString(), ms).then((r) => console.log(r));
  await watch('start', () => { window.__bw.start(); }, 1500);
  await watch('walk', () => { window.__bw.session.player.keys.add('KeyW'); }); await ev(() => window.__bw.session.player.keys.clear());
  await watch('take pistol', () => window.__bw.select(1)); await watch('shot at a wall', () => { const b = window.__bw; b.session.player.yaw += 1.6; b.hold = true; }); await ev(() => { window.__bw.hold = false; });
  await watch('take rifle', () => window.__bw.select(4)); await watch('aim', () => { window.__bw.aim = true; }); await ev(() => { window.__bw.aim = false; });
  await watch('shot at a person', () => { const b = window.__bw, p = b.session.player, q = b.session.sim.people[0].rag.p[2], e = p.eye; p.yaw = Math.atan2(e.x - q.x, e.z - q.z); p.pitch = Math.atan2(q.y - e.y, Math.hypot(e.x - q.x, e.z - q.z)); b.hold = true; }); await ev(() => { window.__bw.hold = false; });
  await watch('blood reaches the floor', () => {}, 4000); await watch('second person', () => { window.__bw.session.spawn({ who: 'f14' }); }, 1500); await watch('third person', () => { window.__bw.session.spawn({ who: 'm14' }); }, 1500);
  await watch('grenade', () => { const b = window.__bw; b.session.throwGrenade(b.session.player.eye.clone(), new b.Vector3(-.7, .1, -.7)); }, 3200); await watch('knife', () => { window.__bw.select(6); }); await watch('hands', () => { window.__bw.select(0); }); await watch('reset', () => { window.__bw.session.reset(2); }, 1200);
};
