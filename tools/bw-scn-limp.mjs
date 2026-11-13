// Leg / body shot behaviour: PART=thighL OFF=0.06 (lateral offset from the bone) AMMO=p9 N=24
export default async ({ shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (map) => { document.querySelector('.bw-menu').classList.add('hidden'); window.__bw.settings.map = map; await window.__bw.startGame(); window.__bw.setPaused(false); }, process.env.MAP ?? 'lab');
  await sleep(1000);
  const r = await ev((part, off, ammo, local, process_pellets, process_t, process_near) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const T = B.THREE; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
    let c = f.box ? f.box.center.clone() : f.capsule.a.clone().add(f.capsule.b).multiplyScalar(0.5);
    if (local) { const st = s.rag.plan.structures[i].find((x) => x.id === local); if (st) c = st.a.clone().add(st.b).multiplyScalar(0.5); else { const [x, y, z] = local.split(',').map(Number); c = new T.Vector3(x, y, z); } }
    if (process_t) c = f.axis.clone().multiplyScalar(f.t0 + Number(process_t) * (f.t1 - f.t0)).add(new T.Vector3(f.cx ?? 0, 0, f.cz ?? 0));
    c.addScaledVector(f.ax, off * (B.PARTS[i].side || 1));
    const tgt = s.rag.toWorld(i, c);
    if (process_near) { const pv = s.rag.pos(0); const dir = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); G.player.teleport(pv.clone().addScaledVector(dir, Number(process_near)).setY(0)); }
    const eye = G.player.eye; const d = tgt.clone().sub(eye).normalize();
    const ctx = B.shotCtx(); let hits = [];
    const pel = Number(process_pellets) || 1;
    for (let k = 0; k < pel; k++) { const dd = d.clone(); if (pel > 1) dd.add(new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.035)).normalize(); hits = hits.concat(B.fire(ctx, eye, dd, B.AMMO[ammo])); }
    const dmg = []; s.phys.plan.structures.forEach((l, pi) => l.forEach((st, k) => { const ss = s.phys.st[pi][k]; if (ss.dmg > 0.01 || ss.broken) dmg.push(`${st.id}:${ss.dmg.toFixed(2)}${ss.broken ? 'B' : ''}`); }));
    const dumps = [...ctx.dump.entries()].map(([k, v]) => `${k}=${v.toFixed(0)}`).join(' ');
    return `dump ${dumps} hits ${hits.map((h) => B.PARTS[h.part].id).join(',')} | dmg ${dmg.join(' ')} | severed ${[...s.rag.severed].map((v, k) => v ? B.PARTS[k].id : '').filter(Boolean)}`; }, process.env.PART ?? 'thighL', Number(process.env.OFF ?? 0.06), process.env.AMMO ?? 'p9', process.env.LOCAL ?? '', process.env.PELLETS ?? '1', process.env.ALONG ?? '', process.env.NEAR ?? '');
  console.log(r);
  const N = Number(process.env.N ?? 24);
  for (let k = 0; k < N; k++) {
    await sleep(500);
    console.log(await ev(() => { const s = window.__bw.G.subjects[0]; const p = s.phys; const r = s.rag.pos(0);
      return `${s.state.padEnd(5)}${s.state === "fall" ? "(" + s.fallReason + ")" : ""} gait=${s.gait.padEnd(6)} legs=${p.legState(1)}/${p.legState(-1)} pelvis=(${r.x.toFixed(2)},${r.y.toFixed(2)},${r.z.toFixed(2)}) C=${p.consciousness.toFixed(2)} pain=${p.pain.toFixed(2)} blood=${p.blood.toFixed(2)} hr=${p.hr.toFixed(0)} fear=${s.fear.toFixed(0)} alive=${p.alive}${p.alive ? '' : ' ' + p.causeOfDeath} | ${p.log.slice(0, 3).map((l) => l.text).join('|')}`; }));
    if ((process.env.SHOTS ?? '').split(',').includes(String(k))) {
      if (process.env.FOLLOW) await ev((side) => { const B = window.__bw; const G = B.G; const s = G.subjects[0]; const T = B.THREE; const pv = s.rag.pos(0); const yaw = s.yaw; const [a, dist, h] = side.split(',').map(Number);
        const ang = yaw + a; const cam = new T.Vector3(pv.x + Math.sin(ang) * dist, 0, pv.z + Math.cos(ang) * dist); G.player.noclip = true; G.player.teleport(cam.clone().setY(h - 1.62)); const d = pv.clone().setY(pv.y - 0.05).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.asin(d.y); B.selectTool(0); }, process.env.FOLLOW);
      await sleep(60);
      await shot(`limp-${k}`);
    }
  }
};
