export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); window.__bw.settings.map = 'impact'; await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(1200);
  const st = () => ev(() => { const s = window.__bw.G.subjects[0]; const p = s.phys, r = s.rag.pos(0); return `${s.state} y=${r.y.toFixed(2)} z=${r.z.toFixed(2)} alive=${p.alive} C=${p.consciousness.toFixed(2)} ${p.causeOfDeath} | ${p.log.slice(0, 10).map((l) => l.text).join(' | ')}`; });
  console.log('before', await st());
  await ev(() => { const s = window.__bw.G.subjects[0]; const T = window.__bw.THREE; s.rag.applyImpulse(2, new T.Vector3(0, 60, 420), s.rag.pos(2)); });
  for (let k = 0; k < 6; k++) { await sleep(500); console.log(await st()); }
  await ev(() => { const B = window.__bw, G = B.G; const s = G.subjects[0].rag.pos(0); G.player.noclip = true; G.player.teleport(s.clone().add(new B.THREE.Vector3(1.6, 0.4, 1.6))); const d = s.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.asin(d.y); B.selectTool(0); });
  await sleep(500);
  await shot('drop');
};
