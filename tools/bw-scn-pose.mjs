// Close-ups of the body in situations: idle, hands up (aimed at), holding a wound (WOUND = part:x,y,z local
// offset from the part's box centre, shot from the front), and later. HUD hidden. VIEWS="a,d,h;..." around his facing.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); }, process.env.LOOK ?? 'casual');
  await sleep(1200);
  await ev(() => { for (const el of document.querySelectorAll('.bw-mon, .bw-help, .bw-bar, .bw-status, .bw-tool, .bw-ammo, .bw-cross, .bw-hud, .bw-feed, .bw-log')) el.style.visibility = 'hidden'; });
  const views = (process.env.VIEWS ?? '0.5,1.5,1.45;1.57,1.6,1.35').split(';').map((v) => v.split(',').map(Number));
  const look = (a, d, h, tool) => ev(({ a, d, h, tool }) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(2); G.player.noclip = true;
    G.player.teleport(new B.THREE.Vector3(p.x + Math.sin(s.yaw + a) * d, h - 1.62, p.z + Math.cos(s.yaw + a) * d)); const q = p.clone().sub(G.player.eye).normalize();
    G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(tool); }, { a, d, h, tool });
  const shoot = async (tag, tool) => { let k = 0; for (const [a, d, h] of views) { await look(a, d, h, tool); await sleep(140); await shot(`${tag}-${k++}`); } };
  await ev(() => { const B = window.__bw; B.selectTool(0); B.G.player.yaw += Math.PI; }); await sleep(3000);
  await shoot('idle', 0);
  await look(0, 3, 1.6, 1); await sleep(1500);
  await shoot('up', 1);
  const [part, off] = (process.env.WOUND ?? 'abdomen:0.03,0.02,0').split(':');
  await ev(({ part, off }) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
    const o = off.split(',').map(Number); const loc = f.box.center.clone().add(new B.THREE.Vector3(...o)); const t = s.rag.toWorld(i, loc);
    const fw = new B.THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const from = t.clone().addScaledVector(fw, 2.5); B.fire(B.shotCtx(), from, t.clone().sub(from).normalize(), B.AMMO.p9); }, { part, off });
  for (const [t, tag] of [[1200, 'hold1'], [2500, 'hold2'], [4000, 'hold3']]) { await sleep(t === 1200 ? 1200 : 1300); await shoot(tag, 0); }
};
