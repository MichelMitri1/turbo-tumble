export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__fz);
  const mode = process.env.MODE ?? '3d', demo = process.env.DEMO ?? 'volcano';
  await ev((m) => window.__fz.setMode(m), mode);
  await ev((d) => window.__fz.loadDemo(d), demo);
  const census = () => ev(async () => {
    const { NAME } = await import('/src/fizz/elements.ts');
    const s = window.__fz.sim, c = {};
    for (let i = 0; i < s.type.length; i++) if (s.type[i]) { const n = NAME[s.type[i]]; c[n] = (c[n] ?? 0) + 1; }
    let mx = 0; for (let i = 0; i < s.type.length; i++) if (s.type[i] === 68 || s.type[i]) mx = Math.max(mx, s.temp[i]); c.maxT = Math.round(mx); return c;
  });
  for (const t of (process.env.TS ?? "0,1,3,6").split(",").map(Number)) { if (t) await sleep((t - (globalThis.__pt ?? 0)) * 1000); globalThis.__pt = t; console.log(`t=${t}s`, JSON.stringify(await census())); }
};
