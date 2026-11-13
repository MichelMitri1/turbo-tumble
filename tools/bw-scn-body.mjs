// The procedural body, photographed: CAMS="angle,dist,height;..." (relative to his facing). FREEZE=1 stops time first.
// Optional SHOTS="ammo:part:x,y,z(local)[:range]" fired from `range` metres along the local point's normal (default 3 m).
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { document.querySelector('.bw-menu').classList.add('hidden'); window.__bw.settings.outfit = look; await window.__bw.startGame(); window.__bw.setPaused(false); }, process.env.LOOK ?? 'casual');
  await sleep(Number(process.env.SETTLE ?? 900));
  if (process.env.SHOTS)
    console.log(await ev((shots) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const out = [];
      G.player.noclip = true;
      for (const l of shots.split(';')) { const [ammo, part, loc, rng] = l.split(':'); const i = B.PARTS.findIndex((p) => p.id === part);
        let lp, n;
        const st = s.rag.plan.structures[i].find((x) => x.id === loc);
        if (['nose', 'mouth', 'earL', 'earR', 'eyeL', 'eyeR'].includes(loc) && part === 'head') { const lm = s.body.shape.landmark(loc); lp = lm.local; n = lm.local.clone().setY(0).normalize(); }
        else if (st) { const m = st.a.clone().lerp(st.b, 0.5); const q = s.body.shape.param(i, m); lp = s.body.shape.surf(i, q.phi, q.v); n = s.body.shape.normal(i, q.phi, q.v); }
        else { const [x, y, z] = loc.split(',').map(Number); lp = new T.Vector3(x, y, z); const q = s.body.shape.param(i, lp); lp = s.body.shape.surf(i, q.phi, q.v); n = s.body.shape.normal(i, q.phi, q.v); }
        const tgt = s.rag.toWorld(i, lp); const nW = n.clone().applyQuaternion(s.rag.rot(i)); const from = tgt.clone().addScaledVector(nW, Number(rng ?? 3));
        G.player.teleport(from.clone().setY(from.y - 1.62));
        const hits = B.fire(B.shotCtx(), from, tgt.clone().sub(from).normalize(), B.AMMO[ammo]);
        out.push(`${ammo}@${part}: ${hits.map((h) => B.PARTS[h.part].id).join(',')}`); }
      return out.join(' | ') + '\n' + s.phys.wounds.map((w) => `${w.kind}${w.hole ? '/' + w.hole : ''} ${B.PARTS[w.part].id} bleed=${w.bleed.toFixed(2)} art=${w.arterial}`).join('\n'); }, process.env.SHOTS));
  await sleep(Number(process.env.WAIT ?? 200));
  if (process.env.FREEZE) await ev(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })));
  const cams = (process.env.CAMS ?? '0,2.2,1.2;2.4,2.2,1.2;0,0.7,1.6').split(';');
  let k = 0;
  for (const c of cams) {
    if (c.startsWith('@')) {
      // @part,lx,ly,lz,dist,v: look at a part from a direction in its own frame (v = height along the part 0..1).
      await ev((c) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const cs = c.slice(1).split(','); const i = B.PARTS.findIndex((p) => p.id === cs[0]);
        const [lx, ly, lz, dist, v] = cs.slice(1).map(Number); const tgt = s.rag.toWorld(i, s.body.shape.surf(i, 0, v ?? 0.5).multiplyScalar(0.3));
        const d = new T.Vector3(lx, ly, lz).normalize().applyQuaternion(s.rag.rot(i)); const eye = tgt.clone().addScaledVector(d, dist);
        G.player.noclip = true; G.player.teleport(eye.clone().setY(eye.y - 1.62)); const q = tgt.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); }, c);
      await sleep(Number(process.env.GAP ?? 120));
      await shot(`body${k++}`);
      continue;
    }
    await ev((c) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const cs = c.split(','); const [a, dist, h] = cs.map(Number); const tp = cs[3] === undefined ? 0 : isNaN(Number(cs[3])) ? B.PARTS.findIndex((p) => p.id === cs[3]) : Number(cs[3]);
      const pv = tp ? s.rag.toWorld(tp, s.body.shape.surf(tp, 0, 0.6)) : s.rag.pos(0); const ang = s.yaw + a; G.player.noclip = true; G.player.teleport(new T.Vector3(pv.x + Math.sin(ang) * dist, h - 1.62, pv.z + Math.cos(ang) * dist));
      G.player.teleport(new T.Vector3(pv.x + Math.sin(ang) * dist, (tp ? pv.y + h : h) - 1.62, pv.z + Math.cos(ang) * dist)); const q = (tp ? pv.clone() : pv.clone().setY(h < 0.6 ? pv.y : pv.y + (h > 1.5 ? 0.25 : 0.1))).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); B.selectTool(0); }, c);
    await sleep(Number(process.env.GAP ?? 120));
    await shot(`body${k++}`);
  }
  console.log(await ev(() => { const s = window.__bw.G.subjects[0]; return `state=${s.state} alive=${s.alive} blood=${s.phys.blood.toFixed(2)}`; }));
};
