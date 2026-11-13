// Film a subject being hurt: HITS="frame:part:ammo:tt:dir;..." (dir f|b|l|r), a frame every DT ms (N frames),
// camera orbit CAMA/CAMD/CAMH/CAMY, LOOK outfit, ACT js at start, FACE=1 films the face instead. Then bw-grid.py.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); }, process.env.LOOK ?? 'casual');
  await sleep(1500);
  await ev(() => { for (const el of document.querySelectorAll('.bw-mon, .bw-help, .bw-bar, .bw-status, .bw-tool, .bw-ammo, .bw-cross')) el.style.visibility = 'hidden';
    window.__said = []; const s = window.__bw.G.subjects[0]; for (const k of ['vocal', 'pain', 'plead', 'died', 'thud']) { const o = s.events[k]; s.events[k] = (...a) => { window.__said.push(k + (typeof a[1] === 'string' ? ':' + a[1] : '')); o?.(...a); }; } });
  if (process.env.ACT) await ev((a) => { const s = window.__bw.G.subjects[0]; new Function('s', 'B', a)(s, window.__bw); }, process.env.ACT);
  const hits = (process.env.HITS ?? '2:chest:p9:0.5:f').split(';').filter(Boolean).map((h) => h.split(':'));
  const fire = (part, ammo, tt, dir) => ev(({ part, ammo, tt, dir }) => { const B = window.__bw; const T = B.THREE; const s = B.G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
    const loc = f.axis.clone().multiplyScalar(f.t0 + (f.t1 - f.t0) * tt).addScaledVector(f.ax, f.cx).addScaledVector(f.az, f.cz);
    const tgt = s.rag.toWorld(i, loc); const q = s.rag.rot(0); const fw = new T.Vector3(0, 0, 1).applyQuaternion(q); const lf = new T.Vector3(1, 0, 0).applyQuaternion(q);
    const d = { f: fw, b: fw.clone().negate(), l: lf, r: lf.clone().negate(), u: new T.Vector3(0, 1, 0) }[dir]; const from = tgt.clone().addScaledVector(d, 2.5);
    const r = B.fire(B.shotCtx(), from, tgt.clone().sub(from).normalize(), B.AMMO[ammo]).map((h) => B.PARTS[h.part].id).join(','); B.alarm(from, 1, { o: from, d: tgt.clone().sub(from).normalize() }, [s]); return r; }, { part, ammo, tt: Number(tt ?? 0.5), dir: dir ?? 'f' });
  const cam = () => ev(({ ca, face }) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = face ? s.headPos() : s.rag.pos(0); if (!window.__camP) { window.__camA = s.yaw + ca; window.__camP = p.clone(); } const c = window.__camP; c.lerp(p, 0.5); const a = window.__camA; G.player.noclip = true;
    const d = Number(window.__camD); const eye = face ? new T.Vector3(c.x + Math.sin(a) * d, c.y + 0.25, c.z + Math.cos(a) * d) : new T.Vector3(c.x + Math.sin(a) * d, Number(window.__camH), c.z + Math.cos(a) * d);
    G.player.teleport(new T.Vector3(eye.x, eye.y - 1.62, eye.z)); const v = (face ? c.clone() : new T.Vector3(c.x, Number(window.__camY), c.z)).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); }, { ca: Number(process.env.CAMA ?? 0.9), face: !!process.env.FACE });
  await ev((d) => { window.__camD = d[0]; window.__camH = d[1]; window.__camY = d[2]; }, [Number(process.env.CAMD ?? (process.env.FACE ? 0.8 : 3)), Number(process.env.CAMH ?? 1.3), Number(process.env.CAMY ?? 0.55)]);
  const N = Number(process.env.N ?? 30);
  for (let k = 0; k < N; k++) {
    for (const h of hits) if (Number(h[0]) === k) console.log('  HIT', h.join(':'), '→', await fire(h[1], h[2], h[3], h[4]));
    await cam();
    await sleep(Number(process.env.DT ?? 400));
    console.log(k, await ev(() => { const s = window.__bw.G.subjects[0]; const r = s.rag; const p = r.pos(0); const S = s.seq; const ph = s.phys; const said = window.__said.splice(0).join(' '); return `${s.state} ${s.mode} pel ${p.y.toFixed(2)} seq ${S ? S.kind + ':' + S.stages[S.k].to + '@' + S.t.toFixed(2) : '-'} C ${ph.consciousness.toFixed(2)} pain ${ph.pain.toFixed(2)} shock ${ph.shock.toFixed(2)} blood ${(ph.blood / ph.bloodFull).toFixed(2)} hr ${Math.round(ph.hr)} ${ph.dead ? 'DEAD ' + ph.cause : ''} ${s.fallReason} | ${said}`; }));
    if (!process.env.NOSHOT) await shot(`f${String(k).padStart(2, '0')}`);
  }
};
