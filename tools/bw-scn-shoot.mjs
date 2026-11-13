// SHOTS="tool:part,tool:part" e.g. "1:thighL,5:chest"
export default async ({ shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (map) => { document.querySelector('.bw-menu').classList.add('hidden'); window.__bw.settings.map = map; await window.__bw.startGame(); window.__bw.setPaused(false); }, process.env.MAP ?? 'lab');
  await sleep(800);
  const status = () => ev(() => { const s = window.__bw.G.subjects[0]; const p = s.phys; const r = s.rag.pos(0);
    return `${s.state} alive=${p.alive} C=${p.consciousness.toFixed(2)} blood=${p.blood.toFixed(2)} ext=${(p.extRate*1000).toFixed(0)} int=${(p.intRate*1000).toFixed(0)} map=${p.map.toFixed(0)} hr=${p.hr.toFixed(0)} pain=${p.pain.toFixed(2)} pelvis=(${r.x.toFixed(2)},${r.y.toFixed(2)},${r.z.toFixed(2)}) wounds=${p.wounds.length} cause=${p.causeOfDeath}\n   log: ${p.log.slice(0, 8).map((l) => l.text).join(' | ')}`; });
  for (const sh of (process.env.SHOTS ?? '1:thighL').split(',')) {
    const [tool, part] = sh.split(':');
    const r = await ev((tool, part) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i]; const c = f.box ? f.box.center.clone() : f.capsule.a.clone().add(f.capsule.b).multiplyScalar(0.5); const tgt = s.rag.toWorld(i, c);
      const eye = G.player.eye; const d = tgt.clone().sub(eye).normalize(); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.asin(d.y);
      if (tool === 'knife') { B.selectTool(6); } else if (tool === 'nade') { const ctx = B.shotCtx(); B.explode(ctx, tgt.clone().setY(0.1).add(new B.THREE.Vector3(0.6, 0, 0.3)), G.subjects.slice()); return 'boom'; } else { B.selectTool(Number(tool)); }
      const hits = B.fire(B.shotCtx(), eye, d, Object.values(B.AMMO)[[0, 0, 0, 1, 2, 3, 4][Number(tool)] ?? 0]); return `${tool}->${part}: hits ${hits.map((h) => B.PARTS[h.part].id).join(',')}`; }, tool, part);
    console.log(r);
    await sleep(Number(process.env.GAP ?? 400));
  }
  if (process.env.CAM) await ev((c) => { const B = window.__bw; const G = B.G; const [x, y, z] = c.split(',').map(Number); G.player.noclip = true; G.player.teleport(new B.THREE.Vector3(x, y, z)); const s = G.subjects[0].rag.pos(0); const d = s.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.asin(d.y); B.selectTool(0); }, process.env.CAM);
  console.log(await ev(() => { const s = window.__bw.G.subjects[0]; const out = []; s.phys.plan.structures.forEach((l, pi) => l.forEach((st, k) => { const ss = s.phys.st[pi][k]; if (ss.dmg > 0.01 || ss.broken) out.push(`${st.id}:${ss.dmg.toFixed(2)}${ss.broken ? 'B' : ''}`); })); return 'damaged: ' + out.join(' ') + '\n wounds: ' + s.phys.wounds.map((w) => `${w.kind}@${window.__bw.PARTS[w.part].id} size=${w.size.toFixed(3)} bleed=${w.bleed.toFixed(2)}`).join('; '); }));
  for (const t of (process.env.TIMES ?? '1,4').split(',').map(Number)) { await sleep(t * 1000); console.log(`+${t}s`, await status()); await shot(`shoot-${t}`); }
};
