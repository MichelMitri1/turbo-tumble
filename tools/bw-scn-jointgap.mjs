// Joint rigidity: how far apart each joint's two sides drift (mm) while a subject is shoved, falls and lies there.
// PX = shove impulse; logs max / mean gap per joint over the run.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { const B = window.__bw; B.settings.crowd = 1; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); });
  await sleep(1200);
  await ev((px) => { const B = window.__bw; const s = B.G.subjects[0]; const T = B.THREE; window.__gap = B.PARTS.map(() => ({ max: 0, sum: 0, n: 0 }));
    const m = new T.Matrix4(), m2 = new T.Matrix4(), a = new T.Vector3(), b = new T.Vector3();
    const tick = () => { const r = s.rag; B.PARTS.forEach((p, i) => { if (!p.parent) return; const pi = B.PARTS.findIndex((q) => q.id === p.parent); s.partMatrix(i, m); s.partMatrix(pi, m2); a.set(0, 0, 0).applyMatrix4(m); b.copy(r.plan.fits[i].origin).sub(r.plan.fits[pi].origin).applyMatrix4(m2); const g = a.distanceTo(b) * 1000; const G = window.__gap[i]; G.max = Math.max(G.max, g); G.sum += g; G.n++; }); requestAnimationFrame(tick); };
    tick(); if (px) s.rag.applyImpulse(2, new T.Vector3(Math.sin(s.yaw), 0.3, Math.cos(s.yaw)).multiplyScalar(-px), s.rag.pos(2)); }, Number(process.env.PX ?? 300));
  await sleep(Number(process.env.T ?? 5000));
  console.log(await ev(() => window.__bw.PARTS.map((p, i) => i ? `${p.id} max ${window.__gap[i].max.toFixed(0)} mean ${(window.__gap[i].sum / Math.max(1, window.__gap[i].n)).toFixed(1)}` : '').filter(Boolean).join('\n')));
};
