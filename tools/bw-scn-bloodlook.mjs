// Blood look: pours pools / spatter / smears straight into the gore system next to the subject mark and
// photographs them from several distances (no waiting for a bleed). W/H for resolution.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { const B = window.__bw; B.settings.crowd = 0; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); });
  await sleep(800);
  await ev(() => { for (const el of document.querySelectorAll('.bw-mon, .bw-help, .bw-bar, .bw-status, .bw-tool, .bw-ammo, .bw-cross, .bw-hud')) el.style.visibility = 'hidden'; for (const s of window.__bw.G.subjects) s.rag.bodies.forEach((b) => b.setTranslation({ x: 50, y: -20, z: 50 }, true)); });
  // Pour: a big pool fed in steps, a drip trail, a few spatter crowns, a smear.
  await ev(() => {
    const B = window.__bw; const T = B.THREE; const g = B.G.gore; const up = new T.Vector3(0, 1, 0);
    window.__pourT = (k) => {
      for (let i = 0; i < 40; i++) g.pour(new T.Vector3(3 + (Math.random() - 0.5) * 0.08, 0, 2 + (Math.random() - 0.5) * 0.08), up, 3);
      for (let i = 0; i < 6; i++) g.pour(new T.Vector3(3.5 + k * 0.05 + Math.random() * 0.03, 0, 2.3 + i * 0.05), up, 4);
    };
    for (let i = 0; i < 25; i++) g.pour(new T.Vector3(2.2 + i * 0.07 + Math.random() * 0.02, 0, 1.4 + Math.sin(i * 0.5) * 0.05), up, 0.8 + Math.random());
    for (let i = 0; i < 30; i++) g.splat(new T.Vector3(2.5 + Math.random() * 1.2, 0, 2.6 + Math.random() * 0.6), up, 0.03 + Math.random() * 0.03, new T.Vector3(1, 0, 0.3).normalize(), 1 + Math.random());
    for (let i = 0; i < 12; i++) g.smear(new T.Vector3(2.0 + i * 0.06, 0, 2.6), up, new T.Vector3(1, 0, 0), 0.12, 0.15, 0.8);
  });
  for (let k = 0; k < 8; k++) { await ev((k) => window.__pourT(k), k); await sleep(250); }
  await sleep(1500);
  const C = [3.1, 0, 2.2];
  for (const [tag, d, h, a] of [['close', 0.6, 0.45, 0.4], ['mid', 1.6, 1.0, 0.8], ['stand', 3, 1.65, -0.5], ['far', 9, 1.65, 1.0], ['low', 1.2, 0.18, 2.4]]) {
    await ev(({ C, d, h, a }) => { const B = window.__bw; const T = B.THREE; const G = B.G; G.player.noclip = true; G.player.teleport(new T.Vector3(C[0] + Math.sin(a) * d, h - 1.62, C[2] + Math.cos(a) * d)); const v = new T.Vector3(C[0], 0, C[2]).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); }, { C, d, h, a });
    await sleep(400);
    await shot(tag);
  }
};
