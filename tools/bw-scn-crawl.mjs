// Legless crawl: OUTFIT=zombie-male (crawls at you) or casual (drags himself away). Breaks both femurs.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(500);
  await ev(async (outfit) => { const B = window.__bw; const G = B.G; for (const s of G.subjects.slice()) { s.dispose(G.scene); } G.subjects.length = 0; G.byHandle.clear();
    const sp = G.world.subjectSpawn.clone(); await B.spawnSubject(outfit, sp, Math.atan2(G.world.spawn.x - sp.x, G.world.spawn.z - sp.z)); }, process.env.OUTFIT ?? 'zombie-male');
  await sleep(1200);
  console.log(await ev(() => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const ctx = B.shotCtx(); const out = [];
    for (const id of ['thighL', 'thighR']) { const i = B.PARTS.findIndex((p) => p.id === id); const f = s.rag.plan.fits[i]; const tgt = s.rag.toWorld(i, f.capsule.a.clone().lerp(f.capsule.b, 0.5)); const eye = G.player.eye; out.push(B.fire(ctx, eye, tgt.sub(eye).normalize(), B.AMMO.r308).map((h) => B.PARTS[h.part].id).join(',')); }
    return out.join(' | '); }));
  for (let k = 0; k < 24; k++) {
    await sleep(500);
    const line = await ev(() => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const p = s.phys; const r = s.rag.pos(0); const e = G.player.pos;
      return `${s.state.padEnd(5)} gait=${s.gait.padEnd(6)} dist=${Math.hypot(r.x - e.x, r.z - e.z).toFixed(2)} C=${p.consciousness.toFixed(2)} alive=${p.alive} hp=${G.player.hp.toFixed(0)}`; });
    console.log(line);
    if (k === 12) await shot('crawl');
  }
};
