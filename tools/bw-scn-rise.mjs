// Knock a subject down (PX impulse on the chest; DIR=front|back|side) and film what follows from a fixed
// side camera: a frame every DT ms (N frames). ACT = js run on the subject `s` (and `B`) before the shove.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, process.env.LOOK ?? 'casual');
  await sleep(1500);
  await ev(() => { for (const el of document.querySelectorAll('.bw-mon, .bw-help, .bw-bar, .bw-status, .bw-tool, .bw-ammo, .bw-cross')) el.style.visibility = 'hidden'; });
  if (process.env.ACT) await ev((a) => { const s = window.__bw.G.subjects[0]; new Function('s', 'B', a)(s, window.__bw); }, process.env.ACT);
  const dir = process.env.DIR ?? 'back';
  if (dir !== 'none') await ev(({ dir, px }) => { const B = window.__bw; const s = B.G.subjects[0]; const T = B.THREE; const f = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const l = new T.Vector3(f.z, 0, -f.x); const d = dir === 'back' ? f.clone().negate() : dir === 'front' ? f : l; s.rag.applyImpulse(2, d.multiplyScalar(px), s.rag.pos(2)); }, { dir, px: Number(process.env.PX ?? 260) });
  const cam = () => ev((ca) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); if (!window.__camA) { window.__camA = s.yaw + Math.PI / 2 + ca; window.__camP = p.clone(); } const c = window.__camP; c.x += (p.x - c.x) * 0.5; c.z += (p.z - c.z) * 0.5; const a = window.__camA; G.player.noclip = true; G.player.teleport(new T.Vector3(c.x + Math.sin(a) * Number(window.__camD ?? 3), Number(window.__camH ?? 1.1) - 1.62, c.z + Math.cos(a) * Number(window.__camD ?? 3))); const v = new T.Vector3(c.x, Number(window.__camY ?? 0.55), c.z).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); }, Number(process.env.CAMA ?? 0.5));
  await ev((d) => { window.__camD = d[0]; window.__camH = d[1]; window.__camY = d[2]; }, [Number(process.env.CAMD ?? 3), Number(process.env.CAMH ?? 1.1), Number(process.env.CAMY ?? 0.55)]);
  const N = Number(process.env.N ?? 30);
  for (let k = 0; k < N; k++) {
    await cam();
    await sleep(Number(process.env.DT ?? 400));
    console.log(k, await ev(() => { const s = window.__bw.G.subjects[0]; const r = s.rag; const p = r.pos(0); const S = s.seq; const ph = s.phys; return `${s.state} pel ${p.y.toFixed(2)} tgt ${r.targetP[0].y.toFixed(2)} bal ${r.balance.toFixed(2)} seq ${S ? S.kind + ':' + S.stages[S.k].to + '@' + S.t.toFixed(2) : '-'} C ${ph.consciousness.toFixed(2)} shock ${ph.shock.toFixed(2)} blood ${(ph.blood / ph.bloodFull).toFixed(2)} ${s.fallReason}`; }));
    if (!process.env.NOSHOT) await shot(`f${String(k).padStart(2, '0')}`);
  }
};
