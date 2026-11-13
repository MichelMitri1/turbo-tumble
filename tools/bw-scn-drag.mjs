// Drag smears: shoot (AMMO at PART, default .50 AE to the chest), let him bleed into a pool, then drag him by
// the chest (like the grabber does) across the floor and photograph the trail and his back.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(900);
  console.log(await ev(([ammo, part, N]) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
    const c = f.box ? f.box.center.clone() : f.capsule.a.clone().lerp(f.capsule.b, 0.5); const tgt = s.rag.toWorld(i, c);
    G.player.noclip = true; const from = tgt.clone().add(new B.THREE.Vector3(Math.sin(s.yaw) * 2.5, 0, Math.cos(s.yaw) * 2.5));
    const out = []; for (let k = 0; k < N; k++) out.push(B.fire(B.shotCtx(), from, tgt.clone().sub(from).normalize(), B.AMMO[ammo]).map((h) => B.PARTS[h.part].id).join(','));
    return out.join(' | '); }, [process.env.AMMO ?? 'ae50', process.env.PART ?? 'chest', Number(process.env.N ?? 1)]));
  await sleep(Number(process.env.BLEED ?? 8000));
  const status = () => ev(() => { const s = window.__bw.G.subjects[0]; return `state=${s.state} alive=${s.alive} lost=${((5 - s.phys.blood) * 1000).toFixed(0)}ml wet=${[...s.skin.wet].map((w) => w.toFixed(1)).join(' ')}`; });
  console.log(await status());
  // Drag: pull the chest along +x (in his frame: towards his head-side direction doesn't matter) for DRAG seconds.
  const dur = Number(process.env.DRAG ?? 3);
  const t0 = Date.now();
  while (Date.now() - t0 < dur * 1000) {
    await ev(() => { const B = window.__bw; const s = B.G.subjects[0]; const ci = B.PARTS.findIndex((p) => p.id === 'chest'); const b = s.rag.bodies[ci]; const v = b.linvel();
      b.setLinvel({ x: v.x + (1.1 - v.x) * 0.5, y: Math.max(v.y, 0.25), z: v.z * 0.5 }, true); });
    await sleep(30);
  }
  await sleep(600);
  console.log(await status());
  await ev(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })));
  // Above the trail, then a low view of his back and the floor behind him.
  const cam = (o) => ev((o) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); G.player.noclip = true;
    const eye = new T.Vector3(p.x + o[0], o[1], p.z + o[2]); G.player.teleport(eye.clone().setY(eye.y - 1.62));
    const q = new T.Vector3(p.x + o[3], 0.05, p.z).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); }, o);
  await cam([-1.0, 2.4, 0.4, -1.0]);
  await sleep(150);
  await shot('drag0');
  await cam([0.9, 0.9, 0.9, -0.4]);
  await sleep(150);
  await shot('drag1');
};
