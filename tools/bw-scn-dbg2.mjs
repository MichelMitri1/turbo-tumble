export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  for (const id of ['casual', 'hoodie', 'worker', 'woman', 'punk']) {
    await ev(async (id) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = id; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); }, id); await sleep(300);
    console.log(id.padEnd(8), await ev(() => { const B = window.__bw; const s = B.G.subjects[0]; const f = s.rag.plan.fits; const tp = s.rag.targetP; const P = B.PARTS; const ix = (id) => P.findIndex((p) => p.id === id);
      const pr = (a, b) => `${a}-${b} anim=${tp[ix(a)].distanceTo(tp[ix(b)]).toFixed(3)} bind=${f[ix(a)].origin.distanceTo(f[ix(b)].origin).toFixed(3)}`;
      return [pr('pelvis', 'thighL'), pr('thighL', 'shinL'), pr('shinL', 'footL'), pr('chest', 'uarmL'), pr('uarmL', 'farmL'), `scale=${s.rag.plan.template.scale.toFixed(4)}`].join(' | '); }));
  }
  console.log(JSON.stringify(await ev(() => window.__legK), null, 1));
};
