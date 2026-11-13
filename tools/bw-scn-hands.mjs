// Hands / feet close-ups with forced finger poses. POSES=relaxed,fist,open,flat,limp LOOK=casual
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const look = process.env.LOOK ?? 'casual';
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, look);
  await sleep(2200);
  await ev(() => { for (const el of document.querySelectorAll('.bw-mon, .bw-help, .bw-bar, .bw-status, .bw-tool, .bw-ammo, .bw-cross')) el.style.visibility = 'hidden'; });
  const P = { relaxed: null, fist: { curl: 1, thumb: 0.9, spread: 0, flex: 0.05, dev: 0, limp: 0, tremor: 0 }, open: { curl: 0.02, thumb: 0.05, spread: 0.9, flex: -0.2, dev: 0, limp: 0, tremor: 0 }, flat: { curl: 0.05, thumb: 0.1, spread: 0.5, flex: -1.0, dev: 0, limp: 0, tremor: 0 }, limp: { curl: 0.4, thumb: 0.3, spread: 0.1, flex: 0, dev: 0, limp: 1, tremor: 0 } };
  for (const name of (process.env.POSES ?? 'relaxed,fist,open,flat,limp').split(',')) {
    await ev((pz) => { const s = window.__bw.G.subjects[0]; s.__handOverride = pz; s.aimedAt = 0; }, P[name]);
    await sleep(900);
    await ev(() => window.__bw.setPaused(true));
    for (const [tag, part, a, d] of [['hand', 7, -1.3, 0.38], ['palm', 7, 0.2, 0.38], ['foot', 13, -0.6, 0.6]]) {
      if (tag === 'foot' && name !== 'relaxed') continue;
      await ev(({ part, a, d }) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const f = s.rag.plan.fits[part]; const h = part === 13 ? s.rag.pos(13).clone() : s.rag.toWorld(part, f.axis.clone().multiplyScalar(f.t1 * 0.92)); const y = s.yaw + a; G.player.noclip = true; G.player.teleport(new T.Vector3(h.x + Math.sin(y) * d, h.y - 1.6 + (part === 13 ? 0.3 : 0.06), h.z + Math.cos(y) * d)); const v = h.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); }, { part, a, d });
      await sleep(150);
      await shot(`${name}-${tag}`);
    }
    await ev(() => window.__bw.setPaused(false));
  }
};
