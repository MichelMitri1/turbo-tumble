// E2E: several people + the smarter AI. Spawns a crowd, checks they spread out and mill about, then a
// gunshot: they run for cover out of sight (zig-zag while aimed at), witness a killing, surrender at
// gunpoint up close, run from a distant gun; zombies spread out and close in; N / Shift+N; fps.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const N = Number(process.env.CROWD ?? 5);
  await ev(async (n) => { const B = window.__bw; B.settings.crowd = n; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, N);
  const st = () => ev(() => { const B = window.__bw; const G = B.G; const e = G.player.eye;
    return G.subjects.map((s) => { const p = s.rag.pos(0); return `${s.name.padEnd(6)} ${s.state.padEnd(5)} ${s.mode.padEnd(9)} gait=${s.gait.padEnd(6)} fear=${s.fear.toFixed(0).padStart(2)} seen=${s.exposed ? 'Y' : 'n'} d=${Math.hypot(p.x - G.player.pos.x, p.z - G.player.pos.z).toFixed(1).padStart(4)} at (${p.x.toFixed(1)},${p.z.toFixed(1)}) ${s.fallReason ? "fell:" + s.fallReason : ""}`; }).join('\n'); });
  const cam = (x, z, tx, tz, pitch = -0.15) => ev(([x, z, tx, tz, pitch]) => { const B = window.__bw; const G = B.G; G.player.noclip = true; G.player.teleport(new B.THREE.Vector3(x, 0, z)); G.player.yaw = Math.atan2(-(tx - x), -(tz - z)); G.player.pitch = pitch; }, [x, z, tx, tz, pitch]);
  await sleep(1500);
  console.log('── spawned', await ev(() => window.__bw.G.subjects.length));
  console.log(await ev(() => { const S = window.__bw.G.subjects; let m = 99; for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) m = Math.min(m, S[i].rag.pos(0).distanceTo(S[j].rag.pos(0))); return `closest pair ${m.toFixed(2)} m`; }));
  const p0 = await ev(() => window.__bw.G.subjects.map((s) => s.rag.pos(0).toArray()));
  await cam(0, 9, 0, 0, -0.12); await sleep(9000);
  console.log('── calm 9 s (wandering?)\n' + await st());
  console.log(await ev((p0) => window.__bw.G.subjects.map((s, i) => s.rag.pos(0).distanceTo(new window.__bw.THREE.Vector3(...p0[i])).toFixed(2)).join(' ') + ' m moved', p0));
  await shot('crowd-calm');
  // Gunshot into the ceiling.
  await ev(() => { const B = window.__bw; B.G.player.pitch = 0.9; B.selectTool(1); });
  await sleep(400);
  await ev(() => window.__bw.shoot(1));
  await sleep(300);
  await ev(() => { const B = window.__bw; B.G.player.pitch = -0.1; });
  console.log('── 0.3 s after a gunshot\n' + await st());
  await sleep(2500);
  console.log('── 2.8 s after\n' + await st());
  await shot('crowd-flee');
  await sleep(4000);
  console.log('── 6.8 s after\n' + await st());
  console.log(await ev(() => { const S = window.__bw.G.subjects; return `hidden ${S.filter((s) => !s.exposed).length}/${S.length}, modes ${S.map((s) => s.mode).join(',')}`; }));
  await shot('crowd-hide');
  // Witnessing: reset, all calm, then kill one in front of the others.
  await ev(async () => { const B = window.__bw; for (const s of B.G.subjects) { s.fear = 0; s.mode = 'calm'; } });
  await ev(async (n) => { const B = window.__bw; await B.startGame(); B.setPaused(false); B.selectTool(0); }, N);
  await cam(0, 9, 0, 0, -0.12); await sleep(2500);
  const victim = await ev(() => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === 'head'); const t = s.rag.toWorld(i, s.rag.plan.fits[i].capsule.a);
    const from = t.clone().add(new B.THREE.Vector3(0, 0.3, 0.6)); B.fire(B.shotCtx(), from, t.clone().sub(from).normalize(), B.AMMO.r308); return s.name; });
  await sleep(1200);
  console.log(`── 1.2 s after ${victim} is shot in the head (silently)\n` + await st());
  // Surrender: one person, gun pointed at 3 m.
  await ev(async () => { const B = window.__bw; B.settings.crowd = 1; await B.startGame(); B.setPaused(false); });
  await sleep(1200);
  const face = (d) => ev((d) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(2); const fw = new B.THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    G.player.noclip = true; G.player.teleport(new B.THREE.Vector3(p.x + fw.x * d, 0, p.z + fw.z * d)); const q = p.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(1); }, d);
  await face(3); await sleep(1500);
  console.log('── gun at 3 m\n' + await st());
  await ev(() => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === 'shinL'); const f = s.rag.plan.fits[i]; const t = s.rag.toWorld(i, f.capsule.a.clone().lerp(f.capsule.b, 0.5)); const eye = G.player.eye; B.fire(B.shotCtx(), eye, t.sub(eye).normalize(), B.AMMO.p9); });
  await sleep(4000); await face(3); await sleep(1500);
  console.log('── shot in the shin, gun still on him at 3 m\n' + await st());
  await shot('crowd-surrender');
  await ev(async () => { const B = window.__bw; await B.startGame(); B.setPaused(false); });
  await sleep(1200);
  await face(13); await sleep(3500);
  console.log('── gun on him from 13 m for 3.5 s\n' + await st());
  // Zombies.
  await ev(async () => { const B = window.__bw; B.settings.mode = 'survival'; await B.startGame(); B.setPaused(false); B.G.player.hp = 1e9; B.G.player.noclip = true; B.G.player.teleport(new B.THREE.Vector3(0, 0, 0)); });
  await sleep(9000);
  const zs = () => ev(() => { const G = window.__bw.G; const pp = G.player.pos; const Z = G.subjects.filter((s) => s.alive);
    const bear = Z.map((s) => { const p = s.rag.pos(0); return [Math.hypot(p.x - pp.x, p.z - pp.z), Math.atan2(p.x - pp.x, p.z - pp.z) * 57.3]; });
    return `${Z.length} zombies: ${bear.map(([d, a]) => `${d.toFixed(1)}m@${a.toFixed(0)}°`).join(' ')}`; });
  console.log('── zombies t=9 s', await zs());
  await sleep(6000);
  console.log('── zombies t=15 s', await zs());
  await ev(() => { const B = window.__bw; B.G.player.teleport(new B.THREE.Vector3(0, 0, 6)); B.G.player.yaw = 0; B.G.player.pitch = -0.2; });
  await shot('crowd-zombies');
  // Back to sandbox: N adds, Shift+N resets; fps with 8.
  await ev(async () => { const B = window.__bw; B.settings.mode = 'sandbox'; B.settings.crowd = 8; await B.startGame(); B.setPaused(false); });
  await sleep(1500);
  const press = (shift) => ev((shift) => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', shiftKey: shift })), shift);
  await press(false); await sleep(800); await press(false); await sleep(800);
  console.log('── after 2× N:', await ev(() => window.__bw.G.subjects.length));
  await press(true); await sleep(1500);
  console.log('── after Shift+N:', await ev(() => window.__bw.G.subjects.length));
  await cam(0, 9, 0, 0, -0.12);
  const fps = () => ev(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res((n / 3).toFixed(0)); }; requestAnimationFrame(f); }));
  console.log('── fps with 8 calm:', await fps());
  await ev(() => { const B = window.__bw; B.G.player.pitch = 0.9; B.selectTool(1); }); await sleep(300); await ev(() => window.__bw.shoot(1)); await ev(() => { window.__bw.G.player.pitch = -0.12; });
  console.log('── fps with 8 fleeing:', await fps());
  await shot('crowd-8');
};
