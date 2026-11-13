// Arm steadiness: how much the arms jitter (frame-to-frame change of their angular velocity relative to the chest)
// and swing in each situation — idle (not aimed at), hands up (aimed at), clutching a chest wound, fleeing.
// SHOTS=1 also photographs each phase.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await ev((d) => { if (d) for (const k of d.split(',')) { const [a, v] = k.split('='); window.__bw.DEBUG[a] = v === undefined ? true : Number(v); } }, process.env.DBG ?? '');
  await sleep(900);
  const measure = (ms) => ev((ms) => new Promise((res) => { const B = window.__bw; const s = B.G.subjects[0]; const P = B.PARTS; const ids = ['uarmL', 'farmL', 'uarmR', 'farmR'].map((id) => P.findIndex((p) => p.id === id)); const ch = P.findIndex((p) => p.id === 'chest');
    const prev = ids.map(() => null); const jit = ids.map(() => 0), swing = ids.map(() => 0), err = ids.map(() => 0); let n = 0; const t0 = performance.now();
    const f = () => { const wc = s.rag.bodies[ch].angvel(); ids.forEach((i, k) => { const w = s.rag.bodies[i].angvel(); const r = [w.x - wc.x, w.y - wc.y, w.z - wc.z]; swing[k] += Math.hypot(...r); const T = B.THREE; const q = s.rag.bodies[i].rotation(); const ax = s.rag.plan.fits[i].axis; const a1 = ax.clone().applyQuaternion(new T.Quaternion(q.x, q.y, q.z, q.w)); const a2 = ax.clone().applyQuaternion(s.rag.eff[i]); err[k] += a1.angleTo(a2) * 57.3;
        if (prev[k]) jit[k] += Math.hypot(r[0] - prev[k][0], r[1] - prev[k][1], r[2] - prev[k][2]); prev[k] = r; }); n++;
      if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(`jitter ${jit.map((j) => (j / n).toFixed(2)).join(' ')} | swing ${swing.map((j) => (j / n).toFixed(2)).join(' ')} | err° ${err.map((j) => (j / n).toFixed(0)).join(' ')} | state=${s.state} gait=${s.gait} aimed=${s.aimedAt.toFixed(2)}`); };
    requestAnimationFrame(f); }), ms);
  const face = (toward) => ev((toward) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); G.player.noclip = true;
    G.player.teleport(new B.THREE.Vector3(p.x + Math.sin(s.yaw) * 3, 0, p.z + Math.cos(s.yaw) * 3)); const q = p.clone().sub(G.player.eye).normalize();
    G.player.yaw = Math.atan2(-q.x, -q.z) + (toward ? 0 : Math.PI); G.player.pitch = toward ? Math.asin(q.y) : 0; B.selectTool(toward ? 1 : 0); }, toward);
  const snap = async (n) => { if (process.env.SHOTS) { await face(true); await ev(() => window.__bw.selectTool(0)); await sleep(60); await shot(n); } };
  await face(false); await sleep(800);
  console.log('idle     ', await measure(2500)); await snap('arms-idle');
  await face(true); await sleep(1200);
  console.log('hands up ', await measure(2500)); await snap('arms-up');
  await ev(() => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === 'abdomen'); const f = s.rag.plan.fits[i]; const t = s.rag.toWorld(i, f.box.center.clone().addScaledVector(f.ax, 0.05));
    const eye = G.player.eye; B.fire(B.shotCtx(), eye, t.sub(eye).normalize(), B.AMMO.p9); });
  await sleep(300);
  console.log('clutch   ', await measure(3000)); await snap('arms-clutch');
  await sleep(1500);
  console.log('later    ', await measure(3000)); await snap('arms-later');
};
