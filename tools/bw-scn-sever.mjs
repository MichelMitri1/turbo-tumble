// Dismemberment + gunshots on the skinned body: sever a forearm and a shin, shoot the chest and head, photograph.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, process.env.LOOK ?? 'casual');
  await sleep(800);
  const look = (a, dist, h) => ev(([a, dist, h]) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const pv = s.rag.pos(0); const ang = s.yaw + a; G.player.noclip = true;
    G.player.teleport(new T.Vector3(pv.x + Math.sin(ang) * dist, h - 1.62, pv.z + Math.cos(ang) * dist)); const q = pv.clone().setY(Math.max(0.3, pv.y)).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); }, [a, dist, h]);
  // Shots: chest (pistol) and head (rifle), from the front.
  console.log(await ev((cut) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const out = [];
    for (const [id, ammo, dy] of [['chest', 'p9', 0.05], ['abdomen', 'p9', 0.0], ['head', 'r762', 0.14]]) { const i = B.PARTS.findIndex((p) => p.id === id); const tgt = s.rag.toWorld(i, s.rag.plan.fits[i].axis.clone().multiplyScalar(dy + (id === 'chest' ? 0.12 : 0.05)));
      const fw = new B.THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const from = tgt.clone().addScaledVector(fw, 3); const h = B.fire(B.shotCtx(), from, tgt.clone().sub(from).normalize(), B.AMMO[ammo]); out.push(`${id}:${h.map((x) => B.PARTS[x.part].id).join(',')}`); }
    for (const id of cut.split(',')) B.sever(B.shotCtx(), s, B.PARTS.findIndex((p) => p.id === id));
    return out.join(' ') + ' | wounds ' + s.phys.wounds.length; }, process.env.CUT ?? 'farmL,shinR'));
  await sleep(2500);
  await look(0, 2.0, 1.2); await shot('sever0');
  await look(1.6, 1.8, 0.9); await shot('sever1');
  console.log(await ev(() => { const s = window.__bw.G.subjects[0]; return `state=${s.state} alive=${s.phys.alive} severed=${[...s.rag.severed].join('')}`; }));
};
