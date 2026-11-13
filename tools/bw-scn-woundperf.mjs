// Frame rate with a crowd full of holes: 8 people, three loads of buckshot each (≈ 50 skin wounds per body).
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { const B = window.__bw; B.settings.crowd = 8; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); });
  await sleep(1000);
  const fps = (ms) => ev((ms) => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < ms) requestAnimationFrame(f); else res((n * 1000 / (performance.now() - t0)).toFixed(0)); }; requestAnimationFrame(f); }), ms);
  console.log('fps before:', await fps(2500));
  console.log(await ev(() => { const B = window.__bw; const T = B.THREE; const G = B.G; let n = 0;
    for (const s of G.subjects) { const ctx = B.shotCtx(); ctx.dump = new Map(); for (const part of ['chest', 'abdomen', 'thighL']) { const i = B.PARTS.findIndex((p) => p.id === part); const tgt = s.rag.pos(i).clone().add(new T.Vector3(0, part === 'thighL' ? -0.15 : 0.1, 0)); const fw = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const from = tgt.clone().addScaledVector(fw, 2);
      for (let k = 0; k < 9; k++) { const d = tgt.clone().sub(from).normalize().add(new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.05)).normalize(); B.fire(ctx, from, d, B.AMMO.buck); } } n += s.phys.wounds.length; }
    return `wounds total ${n}`; }));
  await ev(() => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); G.player.noclip = true; G.player.teleport(new B.THREE.Vector3(p.x, 0.2, p.z + 1.4)); G.player.yaw = 0; G.player.pitch = -0.2; });
  await sleep(1500);
  console.log('fps after (close to one):', await fps(2500));
  await shot('woundperf');
};
