// Blood stress: N subjects with arterial wounds for T s; logs fps, drops, decals, field kernels.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (n) => { const B = window.__bw; B.settings.crowd = n; B.settings.outfit = 'casual'; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); }, Number(process.env.NS ?? 4));
  await sleep(1500);
  await ev(() => { const B = window.__bw; const T = B.THREE; for (const s of B.G.subjects) for (const part of [8, 11, 2]) { const f = s.rag.plan.fits[part]; s.phys.addWound({ part, local: f.axis.clone().multiplyScalar(f.t1 * 0.45).add(new T.Vector3(0.02, 0, 0.07)), normal: new T.Vector3(0.2, 0, 1).normalize(), kind: 'entry', size: 0.012, bleed: 2.5, arterial: true, clot: 0, soaked: 0 }); s.phys.bloodFull = s.phys.blood = 40; } });
  const T = Number(process.env.T ?? 40);
  for (let k = 0; k < T / 4; k++) {
    const f0 = await ev(() => window.__bw.G ? performance.now() : 0);
    const fr0 = await ev(() => window.__bwFrames ?? 0);
    await sleep(4000);
    console.log(await ev(() => { const g = window.__bw.G.gore; const dec = g.splats.reduce((a, d) => a + d.mesh.count, 0); return `drops ${g.drops.length} splatDecals ${dec} field ${g.field.count} pools ${g.field.poolList.length}`; }), 'fps', await ev(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); })));
  }
};
