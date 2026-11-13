// Photograph a standing subject: full body front / side / back, face, hand. LOOK=outfit, FREEZE=1 stops time.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const looks = (process.env.LOOK ?? 'casual').split(',');
  for (const look of looks) {
    await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); document.querySelector('.bw-hud')?.style && 0; }, look);
    await sleep(2200);
    await ev(() => { for (const el of document.querySelectorAll('.bw-mon, .bw-help, .bw-bar, .bw-status, .bw-tool, .bw-ammo, .bw-cross')) el.style.visibility = 'hidden'; });
    const cam = (a, d, h, aimH) => ev(({ a, d, h, aimH }) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; s.frozen = true; const p = s.rag.pos(0); const y = s.yaw + a; G.player.noclip = true; G.player.teleport(new T.Vector3(p.x + Math.sin(y) * d, h - 1.62, p.z + Math.cos(y) * d)); const t = new T.Vector3(p.x, aimH, p.z); const v = t.sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); }, { a, d, h, aimH });
    await ev(() => { window.__bw.setPaused(true); });
    await cam(0, 2.6, 1.0, 0.95); await sleep(150); await shot(`look-${look}-front`);
    await cam(Math.PI / 2, 2.6, 1.0, 0.95); await sleep(150); await shot(`look-${look}-side`);
    await cam(Math.PI, 2.6, 1.0, 0.95); await sleep(150); await shot(`look-${look}-back`);
    await ev(() => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const h = s.headPos(); const q = s.rag.rot(3); const fw = new T.Vector3(0, 0, 1).applyQuaternion(q); fw.y = 0; fw.normalize().applyAxisAngle(new T.Vector3(0, 1, 0), 0.35); G.player.teleport(new T.Vector3(h.x + fw.x * 0.55, h.y - 1.6, h.z + fw.z * 0.55)); const v = h.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); });
    await sleep(150); await shot(`look-${look}-face`);
    await ev(() => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const f = s.rag.plan.fits[7]; const h = s.rag.toWorld(7, f.axis.clone().multiplyScalar(f.t1 * 0.85)); const a = s.yaw - 1.2; G.player.teleport(new T.Vector3(h.x + Math.sin(a) * 0.45, h.y - 1.6, h.z + Math.cos(a) * 0.45)); const v = h.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); });
    await sleep(150); await shot(`look-${look}-hand`);
    await ev(() => window.__bw.setPaused(false));
  }
};
