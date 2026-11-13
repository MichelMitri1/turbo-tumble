// Is the body solid? Prints which own-part pairs collide, then the deepest overlap between his own parts
// (from Rapier's contact manifolds) while standing, after a fatal shot (limp collapse), and after being flung.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  if (process.env.NOCLEAR) await ev(() => { window.__bw.DEBUG.noClear = true; });
  await sleep(900);
  console.log(await ev(() => { const B = window.__bw; const s = B.G.subjects[0]; const P = B.PARTS; const out = [];
    for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) if (!s.rag.selfCollides(a, b) && P[a].parent !== P[b].id && P[b].parent !== P[a].id) out.push(`${P[a].id}-${P[b].id}`);
    return `non-joint pairs NOT colliding: ${out.join(' ') || 'none'}`; }));
  // Deepest own-part penetration over a window (ms), sampled every frame.
  const pen = (ms) => ev((ms) => new Promise((res) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const w = G.world.world; let worst = 0, pair = ''; const t0 = performance.now(); const per = new Map(); let frames = 0, deepFrames = 0;
    const cols = []; w.forEachCollider((c) => { const b = c.parent(); const i = b ? s.rag.bodies.indexOf(b) : -1; if (i >= 0) cols.push([c, i]); });
    const f = () => { frames++; let fw = 0; for (let x = 0; x < cols.length; x++) for (let y = x + 1; y < cols.length; y++) { const [c1, i1] = cols[x], [c2, i2] = cols[y]; if (i1 === i2) continue;
        const P = B.PARTS; if (P[i1].parent === P[i2].id || P[i2].parent === P[i1].id) continue;
        w.contactPair(c1, c2, (m) => { for (let k = 0; k < m.numContacts(); k++) { const d = m.contactDist(k); const key = `${P[i1].id}-${P[i2].id}`; fw = Math.min(fw, d); if (d < (per.get(key) ?? 0)) per.set(key, d); if (d < worst) { worst = d; pair = key; } } }); }
      if (fw < -0.01) deepFrames++;
      if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(`deepest ${(worst * 1000).toFixed(1)} mm ${pair}; frames >10mm: ${deepFrames}/${frames}; pairs: ${[...per].sort((a, b) => a[1] - b[1]).slice(0, 4).map(([k, v]) => `${k} ${(v * 1000).toFixed(0)}`).join(', ')}`); };
    requestAnimationFrame(f); }), ms);
  const st = () => ev(() => { const s = window.__bw.G.subjects[0]; const p = s.rag.pos(0); return `state=${s.state} alive=${s.alive} pelvisY=${p.y.toFixed(2)} fall=${s.fallReason} gait=${s.gait} fear=${s.fear.toFixed(1)} pain=${s.phys.pain.toFixed(2)} log=${s.phys.log.map((l) => l.text).join("; ")}`; });
  console.log('standing:', await pen(2500), await st());
  // Fatal shot: collapses limp.
  await ev(() => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === 'head'); const t = s.rag.toWorld(i, s.rag.plan.fits[i].capsule.a);
    G.player.noclip = true; const from = t.clone().add(new B.THREE.Vector3(Math.sin(s.yaw) * 3, 0, Math.cos(s.yaw) * 3)); B.fire(B.shotCtx(), from, t.clone().sub(from).normalize(), B.AMMO.r308); });
  console.log('collapse:', await pen(3500), await st());
  const cam = async (name, a, d, h) => { await ev(([a, d, h]) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0);
      G.player.teleport(new T.Vector3(p.x + Math.sin(a) * d, h - 1.62, p.z + Math.cos(a) * d)); const q = p.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); }, [a, d, h]);
    await sleep(120); await shot(name); };
  await cam('solid0', 0.4, 1.8, 1.4);
  await cam('solid1', 2.2, 1.8, 0.9);
  // Flung: big spin + upward throw, then let it land.
  await ev(() => { const B = window.__bw; const s = B.G.subjects[0]; for (let i = 0; i < s.rag.bodies.length; i++) { const b = s.rag.bodies[i]; b.setLinvel({ x: 2, y: 6, z: 1 }, true); b.setAngvel({ x: 6, y: 3, z: -5 }, true); } });
  console.log('flung:', await pen(4000), await st());
  await cam('solid2', 1, 1.8, 1.4);
  await cam('solid3', 3.5, 1.6, 0.7);
};
