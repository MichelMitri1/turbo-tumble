// Each element alone: a blob on a stone floor, 240 frames, report what it became.
export default async ({ ev, waitFor, sleep }) => {
  await sleep(2500); await waitFor(() => window.__fz);
  if (process.env.MODE === '3d') await ev(() => window.__fz.setMode('3d'));
  const out = await ev(async (frames) => {
    const { NAME, COUNT, FLAGS, F, E } = await import('/src/fizz/elements.ts');
    const app = window.__fz; app.paused = true;
    const s = app.sim, res = [];
    for (let el = 1; el < COUNT; el++) {
      if (FLAGS[el] & F.HIDDEN) continue;
      s.clear();
      const cx = s.nx >> 1, cz = s.nz >> 1;
      for (let z = 0; z < s.nz; z++) for (let x = 0; x < s.nx; x++) for (let y = s.ny - 4; y < s.ny; y++) { const i = s.at(x, y, z); s.create(i, E.STONE); }
      s.paint(cx, s.ny - 14, cz, 5, true, el);
      const n0 = s.count;
      for (let f = 0; f < frames; f++) s.step();
      const c = {};
      for (let i = 0; i < s.type.length; i++) if (s.type[i] && s.type[i] !== E.STONE) c[NAME[s.type[i]]] = (c[NAME[s.type[i]]] ?? 0) + 1;
      res.push(`${NAME[el].padEnd(11)} → ${Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`).join(', ') || '(nothing)'}`);
    }
    return res.join('\n');
  }, Number(process.env.FRAMES ?? 240));
  console.log(out);
};
