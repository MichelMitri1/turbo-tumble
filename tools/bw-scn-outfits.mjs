// Does every outfit stand on its own? One at a time on the subject mark, 4 s each.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const ids = ['casual', 'hoodie', 'business', 'worker', 'farmer', 'punk', 'woman'];
  for (const id of ids) {
    await ev(async (id) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = id; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, id);
    await sleep(4000);
    console.log(id.padEnd(9), await ev(() => { const s = window.__bw.G.subjects[0]; const p = s.rag.pos(0); return `${s.name} ${s.state} ${s.mode} fell=${s.fallReason} pelvisY=${p.y.toFixed(2)} log=${s.phys.log.map((l) => l.text).join('; ')}`; }));
  }
};
