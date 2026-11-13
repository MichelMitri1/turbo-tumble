// Log a subject's state over time. LOOK, T (s), ACT (js run on the subject at 1 s)
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, process.env.LOOK ?? 'casual');
  const T = Number(process.env.T ?? 6);
  for (let k = 0; k < T * 4; k++) {
    if (k === 4 && process.env.ACT) await ev((a) => { const s = window.__bw.G.subjects[0]; new Function('s', 'B', a)(s, window.__bw); }, process.env.ACT);
    console.log((k / 4).toFixed(2), await ev(() => { const s = window.__bw.G.subjects[0]; const r = s.rag; const p = r.pos(0); const S = s.seq; return `${s.state.padEnd(5)} ${(s.fallReason || '').padEnd(18)} C ${s.phys.consciousness.toFixed(2)} shock ${s.phys.shock.toFixed(2)} bal ${r.balance.toFixed(2)} pel ${p.y.toFixed(2)} tgt ${r.targetP[0].y.toFixed(2)} seq ${S ? S.kind + ':' + S.stages[S.k].to + '@' + S.t.toFixed(1) : '-'} dz ${s.dizzy.toFixed(2)} gait ${s.gait} mv ${s.moveV.toFixed(2)} mode ${s.mode}`; }));
    await sleep(250);
  }
};
