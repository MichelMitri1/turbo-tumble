// Debug: penetration of each part into the floor right at spawn, per outfit.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  for (const id of ['casual', 'worker', 'woman']) {
    await ev(async (id) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = id; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); }, id);
    console.log(id, await ev(() => { const B = window.__bw; const G = B.G; const w = G.world.world; const s = G.subjects[0]; w.step(); const out = [];
      s.rag.colliders.forEach((c, i) => { let m = 0; w.contactPairsWith(c, (o) => { if (o.parent() && s.rag.bodies.includes(o.parent())) return; w.contactPair(c, o, (man) => { for (let k = 0; k < man.numContacts(); k++) m = Math.min(m, man.contactDist(k)); }); }); if (m < -0.001) { let who = ''; w.contactPairsWith(c, (o) => { if (!(o.parent() && s.rag.bodies.includes(o.parent()))) { const t = o.translation(); who += ` other=${o.parent()?.isFixed() ? 'fixed' : 'dyn'}@(${t.x.toFixed(2)},${t.y.toFixed(2)},${t.z.toFixed(2)}) shape=${o.shape.type}`; } }); out.push(`${B.PARTS[i].id}:${(m * 1000).toFixed(0)}mm${who}`); } });
      const tp = s.rag.targetP; return `ground pen: ${out.join(' ') || 'none'} | footL y=${s.rag.pos(10).y.toFixed(3)} footR y=${s.rag.pos(13).y.toFixed(3)} shinL y=${s.rag.pos(9).y.toFixed(3)}`; }));
  }
};
