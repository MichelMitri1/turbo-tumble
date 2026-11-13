export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(800);
  await ev((px) => { const s = window.__bw.G.subjects[0]; const T = window.__bw.THREE; s.rag.applyImpulse(2, new T.Vector3(px, 0, 0), s.rag.pos(2)); }, Number(process.env.PX ?? 300));
  for (let k = 0; k < 16; k++) { await sleep(600); console.log(await ev(() => { const s = window.__bw.G.subjects[0]; const r = s.rag; const p = r.pos(0), h = s.headPos(); return `${s.state} t=${s.stateT.toFixed(1)} pelvis y=${p.y.toFixed(2)} head y=${h.y.toFixed(2)} bal=${r.balance.toFixed(2)} sup=${r.supported} pain=${s.phys.pain.toFixed(2)} C=${s.phys.consciousness.toFixed(2)} | ${s.phys.log.slice(0,3).map(l=>l.text).join('|')}`; })); if (k === 9) await shot('getup'); }
};
