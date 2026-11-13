// Flesh craters from real shots, photographed from the front right after.
// LOADS="ae50:chest:0.06,slug:abdomen:-0.03,r308sp:thighL:0" (ammo:part:lateral offset)  CAM="angle,dist,height"
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(800);
  await ev((loads) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const P = B.PARTS; const ix = (id) => P.findIndex((p) => p.id === id);
    const pv = s.rag.pos(0); const fw = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    G.player.noclip = true; G.player.teleport(pv.clone().addScaledVector(fw, 2.5).setY(-0.4));
    const ctx = B.shotCtx();
    for (const l of loads.split(',')) { const [ammo, part, off] = l.split(':'); const i = ix(part); const f = s.rag.plan.fits[i];
      const c = (f.box ? f.box.center.clone() : f.capsule.a.clone().lerp(f.capsule.b, 0.5)).addScaledVector(f.ax, Number(off));
      const tgt = s.rag.toWorld(i, c); const eye = G.player.eye; B.fire(ctx, eye, tgt.sub(eye).normalize(), B.AMMO[ammo]); } }, process.env.LOADS ?? 'ae50:chest:0.07,slug:abdomen:-0.04,r308sp:thighL:0,p9:chest:-0.08');
  const cam = async () => ev((c) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const [a, dist, h] = c.split(',').map(Number);
    const pv = s.rag.pos(0); const ang = s.yaw + a; G.player.teleport(new T.Vector3(pv.x + Math.sin(ang) * dist, h - 1.62, pv.z + Math.cos(ang) * dist));
    const q = pv.clone().setY(pv.y + 0.1).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); }, process.env.CAM ?? '0,1.3,1.2');
  await cam();
  if (process.env.XRAY) await ev(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ' })));
  await sleep(Number(process.env.WAIT ?? 150));
  await shot('flesh');
  if (process.env.CAM2) { process.env.CAM = process.env.CAM2; await cam(); await sleep(60); await shot('flesh2'); }
};
