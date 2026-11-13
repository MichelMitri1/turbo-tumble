// Dump the fitted body plan (part frames, extents, colliders) for the procedural body.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(500);
  console.log(await ev(() => { const B = window.__bw; const s = B.G.subjects[0]; const r = (v) => v ? `(${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)})` : '-';
    return s.rag.plan.fits.map((f, i) => `${B.PARTS[i].id.padEnd(8)} o=${r(f.origin)} ax=${r(f.axis)} X=${r(f.ax)} Z=${r(f.az)} t=${f.t0.toFixed(3)}..${f.t1.toFixed(3)} c=${f.cx.toFixed(3)},${f.cz.toFixed(3)} h=${f.hx.toFixed(3)},${f.hz.toFixed(3)} ${f.box ? `box c=${r(f.box.center)} h=${r(f.box.half)}` : `cap a=${r(f.capsule.a)} b=${r(f.capsule.b)} r=${f.capsule.r.toFixed(3)}`}`).join('\n'); }));
};
