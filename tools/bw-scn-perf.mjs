// Frame rate with a badly bleeding subject (many streams on the skin, jets, drops): N shots of AMMO, then fps over 4 s.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(900);
  const fps = () => ev(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 4000) requestAnimationFrame(f); else res((n * 1000) / (performance.now() - t0)); }; requestAnimationFrame(f); }));
  console.log('fps before', (await fps()).toFixed(1));
  await ev((ammo) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; G.player.noclip = true;
    for (const id of ['thighL', 'farmL', 'farmR', 'uarmL', 'shinR', 'abdomen']) { const i = B.PARTS.findIndex((p) => p.id === id); const f = s.rag.plan.fits[i];
      const c = f.box ? f.box.center.clone() : f.capsule.a.clone().lerp(f.capsule.b, 0.5); const t = s.rag.toWorld(i, c); const from = t.clone().add(new B.THREE.Vector3(Math.sin(s.yaw) * 2, 0.3, Math.cos(s.yaw) * 2));
      B.fire(B.shotCtx(), from, t.clone().sub(from).normalize(), B.AMMO[ammo]); } }, process.env.AMMO ?? 'p9');
  await sleep(2500);
  console.log('fps bleeding', (await fps()).toFixed(1));
  console.log(await ev(() => { const s = window.__bw.G.subjects[0]; return `rivulets=${s.skin.rivs.length} wounds=${s.phys.wounds.length} alive=${s.alive}`; }));
};
