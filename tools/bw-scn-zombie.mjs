export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (map) => { document.querySelector('.bw-menu').classList.add('hidden'); window.__bw.settings.map = map; window.__bw.settings.mode = 'survival'; await window.__bw.startGame(); window.__bw.setPaused(false); }, process.env.MAP ?? 'lab');
  const fps = () => ev(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else res(n); }; requestAnimationFrame(f); }));
  for (let k = 0; k < Number(process.env.N ?? 6); k++) {
    await sleep(1500);
    const info = await ev(() => { const G = window.__bw.G; return `wave=${G.wave} hp=${G.player.hp.toFixed(0)} kills=${G.kills} subj=${G.subjects.length} ` + G.subjects.map((s) => `${s.state}${s.alive ? '' : '✝'}@${s.rag.pos(0).distanceTo(G.player.pos).toFixed(1)}`).join(' '); });
    console.log(info, 'fps', await fps());
    if (process.env.SHOOT) await ev(() => { const B = window.__bw, G = B.G; const z = G.subjects.filter((s) => s.alive).sort((a, b) => a.rag.pos(0).distanceTo(G.player.pos) - b.rag.pos(0).distanceTo(G.player.pos))[0]; if (!z) return; const h = z.headPos(); const eye = G.player.eye; const d = h.clone().sub(eye).normalize(); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.asin(d.y); B.fire(B.shotCtx(), eye, d, B.AMMO.r762); });
  }
  await shot('zombie');
};
