// Joint / leg injuries and how he moves afterwards. HIT="part:ammo:dir:t" (default left knee, 9 mm from the front).
// Prints the injury log, then 0.5 s samples: state, gait, leg states, how high each foot is, distance moved,
// and the forearm hang (angle of each forearm from straight down) — then photographs him (AIM=1 points the gun at him).
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, process.env.LOOK ?? 'casual');
  await sleep(1200);
  console.log(await ev((hit) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const out = [];
    for (const l of hit.split(';')) { const [part, ammo, dir, tt] = l.split(':'); const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
      const loc = f.axis.clone().multiplyScalar(f.t0 + (f.t1 - f.t0) * Number(tt)).addScaledVector(f.ax, f.cx).addScaledVector(f.az, f.cz);
      const tgt = s.rag.toWorld(i, loc); const fw = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const lf = new T.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
      const d = { f: fw, b: fw.clone().negate(), l: lf, r: lf.clone().negate() }[dir]; const from = tgt.clone().addScaledVector(d, 2.5);
      const h = B.fire(B.shotCtx(), from, tgt.clone().sub(from).normalize(), B.AMMO[ammo]); out.push(`${l} → ${h.map((x) => B.PARTS[x.part].id).join(',') || 'MISS'}`); }
    out.push('log: ' + s.phys.log.map((x) => x.text).join(' | '));
    out.push('joints: ' + B.PARTS.map((p, i) => s.phys.joint[i] > 0 ? `${p.id}=${s.phys.joint[i].toFixed(2)}` : '').filter(Boolean).join(' '));
    return out.join('\n'); }, process.env.HIT ?? 'shinL:p9:f:0.02'));
  const aim = !!process.env.AIM;
  const sample = () => ev((aim) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const P = (id) => B.PARTS.findIndex((p) => p.id === id);
    if (aim) { const p = s.rag.pos(0); G.player.noclip = true; G.player.teleport(new T.Vector3(p.x + Math.sin(s.yaw) * 3, 0, p.z + Math.cos(s.yaw) * 3)); const q = p.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(1); }
    const g = s.rag.ground; const fy = (id) => (s.rag.pos(P(id)).y - g).toFixed(2);
    const hang = (id) => { const i = P(id); const a = s.rag.plan.fits[i].axis.clone().applyQuaternion(s.rag.rot(i)); return Math.round(Math.acos(Math.max(-1, Math.min(1, -a.y))) * 57.3); };
    const pv = s.rag.pos(0); s.__p0 ??= pv.clone(); const ti = P('thighL'), si2 = P('shinL'); const ax = (i, q) => { const a = s.rag.plan.fits[i].axis.clone().applyQuaternion(q); return `${a.x.toFixed(2)},${a.y.toFixed(2)},${a.z.toFixed(2)}`; };
    
    return `pain=${s.phys.pain.toFixed(2)} C=${s.phys.consciousness.toFixed(2)} bl=${s.phys.blood.toFixed(2)} ${s.state.padEnd(5)} gait=${s.gait.padEnd(6)} legs L${s.phys.legState(1)} R${s.phys.legState(-1)} footY L${fy('footL')} R${fy('footR')} moved=${pv.distanceTo(s.__p0).toFixed(2)} farm∠ L${hang('farmL')} R${hang('farmR')} str farmR=${s.rag.strength[P('farmR')].toFixed(2)} shinL=${s.rag.strength[P('shinL')].toFixed(2)} fall=${s.fallReason}`; }, aim);
  const side = async (name) => { await ev(() => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); const a = s.yaw + 1.3; G.player.noclip = true; G.player.teleport(new T.Vector3(p.x + Math.sin(a) * 2.4, 0, p.z + Math.cos(a) * 2.4)); const q = p.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); }); await sleep(60); await shot(name); };
  const at = (process.env.SHOTAT ?? '').split(',').filter(Boolean).map(Number);
  for (let k = 0; k < Number(process.env.N ?? 14); k++) { await sleep(500); console.log(await sample()); if (at.includes(k)) await side(`joint-${k}`); }
  await ev(() => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); const a = s.yaw + 1.2; G.player.noclip = true; G.player.teleport(new T.Vector3(p.x + Math.sin(a) * 2.6, 0, p.z + Math.cos(a) * 2.6)); const q = p.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); });
  await sleep(100); await shot('joint0');
};
