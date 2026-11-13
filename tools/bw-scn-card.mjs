// Hub card art: a wounded test subject in the lab, blood on the floor and wall, no UI.
export default async ({ page, ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); window.__bw.settings.gore = 2; await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(800);
  const shootAt = (part, ammo, from) => ev((part, ammo, from) => { const B = window.__bw, G = B.G, s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i]; const c = s.rag.toWorld(i, f.box ? f.box.center : f.capsule.a.clone().lerp(f.capsule.b, 0.6)); const o = new B.THREE.Vector3(...from); B.fire(B.shotCtx(), o, c.clone().sub(o).normalize(), B.AMMO[ammo]); }, part, ammo, from);
  await shootAt('uarmL', 'p9', [-0.4, 1.5, 4]);
  await sleep(300);
  await shootAt('farmR', 'p9', [0.3, 1.4, 4]);
  await sleep(300);
  await shootAt('uarmR', 'ae50', [0.6, 1.5, 4]);
  await sleep(1800);
  await ev(() => { document.querySelectorAll('.bw-hud,.bw-back').forEach((e) => (e.style.display = 'none')); const B = window.__bw, G = B.G; B.selectTool(0); G.player.noclip = true; G.player.teleport(new B.THREE.Vector3(1.25, -0.3, 1.9)); const s = G.subjects[0].rag.pos(2); const d = s.clone().add(new B.THREE.Vector3(-0.35, -0.2, 0)).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.asin(d.y); });
  await sleep(700);
  await page.screenshot({ path: process.env.CARD ?? 'client/public/assets/hub/bloodwork.webp', type: 'webp', quality: 82 });
  console.log('card saved');
};
