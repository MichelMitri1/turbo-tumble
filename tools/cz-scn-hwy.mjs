export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__cz?.playing, 120000);
  // Watch every highway car; log first wreck with a trace of the previous seconds.
  const res = await ev(async () => {
    const g = window.__cz; const trace = new Map(); const out = [];
    for (let t = 0; t < 600 && out.length < 3; t++) {
      await new Promise((r) => setTimeout(r, 100));
      for (const c of g.traffic) {
        const f = c.v.frame; const a = c.ai;
        const tr = trace.get(c) ?? []; tr.push([Math.round(f.ox), Math.round(f.oy), Math.round(f.oz), Math.round(c.v.fwdSpeed * 3.6), +c.v.ctl.steer.toFixed(2), +f.uy.toFixed(2), a.idx, a.lane.road]); if (tr.length > 40) tr.shift(); trace.set(c, tr);
        if (a.wrecked && !c._logged) { c._logged = 1; out.push({ why: a.why, tr: tr.filter((_, i) => i % 4 === 0 || i > 34) }); }
      }
    }
    return out;
  });
  for (const r of res) console.log(r.why, JSON.stringify(r.tr));
};
