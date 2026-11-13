export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__cz?.playing, 120000);
  for (const m of [3, 2]) { await ev((m) => { window.__cz.camMode = m; }, m); await sleep(1500); await shot(`cam-${process.env.TAG}-${m}`); }
};
