// Wound close-ups. Time is frozen, then SHOTS="part:ammo:dir:t[:n][:range]" are fired at a part (dir f/b/l/r from his
// point of view, t = 0..1 along the part, n pellets for the shotgun), then every wound (or WOUNDS=k,k,..) is
// photographed from DIST m along its normal. UNFREEZE=ms lets physics run first (he falls / turns) and
// then photographs the wounds where the skin has taken them.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, process.env.LOOK ?? 'casual');
  await sleep(1200);
  await ev(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })));
  console.log(await ev((shots) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const out = [];
    for (const l of shots.split(';')) { const [part, ammo, dir, tt, nn, rng] = l.split(':'); const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
      const loc = f.axis.clone().multiplyScalar(f.t0 + (f.t1 - f.t0) * Number(tt)).addScaledVector(f.ax, f.cx).addScaledVector(f.az, f.cz);
      const tgt = s.rag.toWorld(i, loc); const fw = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const lf = new T.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
      const d = { f: fw, b: fw.clone().negate(), l: lf, r: lf.clone().negate() }[dir]; const R = Number(rng ?? 2);
      const n = Number(nn ?? 1); const ctx = B.shotCtx(); ctx.dump = new Map(); let hits = [];
      for (let k = 0; k < n; k++) { const from = tgt.clone().addScaledVector(d, R); const dd = tgt.clone().sub(from).normalize(); if (n > 1) dd.add(new T.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(0.035)).normalize();
        hits = hits.concat(B.fire(ctx, from, dd, B.AMMO[ammo]).map((h) => B.PARTS[h.part].id)); }
      out.push(`${l} → ${hits.join(',') || 'MISS'}`); }
    out.push(s.phys.wounds.map((w, k) => `#${k} ${w.kind} ${B.PARTS[w.part].id} size=${w.size.toFixed(3)} crater=${(w.crater ?? 0).toFixed(3)} onSkin=${!!w.onSkin}`).join('\n'));
    out.push(`decals in gore: ${G.gore.group.children.filter((c) => c.userData.wound).length}`);
    return out.join('\n'); }, process.env.SHOTS ?? 'abdomen:p9:f:0.5'));
  if (process.env.UNFREEZE) { await ev(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }))); await sleep(Number(process.env.UNFREEZE)); await ev(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }))); }
  const n = await ev(() => window.__bw.G.subjects[0].phys.wounds.length);
  const pick = process.env.WOUNDS ? process.env.WOUNDS.split(',').map(Number) : [...Array(n).keys()];
  for (const k of pick) {
    await ev(([k, dist]) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const w = s.phys.wounds[k]; if (!w) return;
      const p = s.rag.toWorld(w.part, w.local); const nW = w.normal.clone().applyQuaternion(s.rag.rot(w.part)).normalize(); const eye = p.clone().addScaledVector(nW, dist).add(new T.Vector3(0, 0.02, 0));
      G.player.noclip = true; G.player.teleport(eye.clone().setY(eye.y - 1.62)); const q = p.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(Math.max(-1, Math.min(1, q.y))); B.selectTool(0); }, [k, Number(process.env.DIST ?? 0.3)]);
    await sleep(150);
    await shot(`wound${k}`);
  }
};
