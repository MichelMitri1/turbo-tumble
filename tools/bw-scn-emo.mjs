// Feelings: SCN = leg | hand | fight | despair | grenade | knife | face | crowd.
// Prints each subject's mood (fear/anger/distress/shock), mode, gait, what they said, and photographs faces.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const scn = process.env.SCN ?? 'leg';
  const crowd = Number(process.env.CROWD ?? (scn === 'crowd' || scn === 'grenade' || scn === 'idle' ? 6 : 1));
  await ev(async (n) => { const B = window.__bw; B.settings.crowd = n; B.settings.outfit = 'casual'; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0);
    window.__said = []; for (const s of B.G.subjects) { const v = s.events.vocal, pl = s.events.plead, at = s.events.attack, pn = s.events.pain; s.events.vocal = (x, k, l) => { window.__said.push(`${x.name}:${k}`); v?.(x, k, l); }; s.events.plead = (x) => { window.__said.push(`${x.name}:plead`); pl?.(x); }; s.events.attack = (x) => { window.__said.push(`${x.name}:PUNCH`); at?.(x); }; s.events.pain = (x, l) => { window.__said.push(`${x.name}:pain`); pn?.(x, l); }; } }, crowd);
  await sleep(1500);
  const hitPart = (part, ammo, dir, tt, idx = 0, dist = 2.5, n = 1) => ev(({ part, ammo, dir, tt, idx, dist, n }) => { const B = window.__bw; const T = B.THREE; const s = B.G.subjects[idx]; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
    const loc = f.axis.clone().multiplyScalar(f.t0 + (f.t1 - f.t0) * tt).addScaledVector(f.ax, f.cx).addScaledVector(f.az, f.cz);
    const tgt = s.rag.toWorld(i, loc); const fw = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const lf = new T.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
    const d = { f: fw, b: fw.clone().negate(), l: lf, r: lf.clone().negate() }[dir]; const from = tgt.clone().addScaledVector(d, dist);
    let r = ''; const ctx = B.shotCtx(); for (let k = 0; k < n; k++) { const dd = tgt.clone().sub(from).normalize(); dd.x += (Math.random() - 0.5) * 0.02 * (n > 1 ? 1 : 0); dd.y += (Math.random() - 0.5) * 0.02 * (n > 1 ? 1 : 0); r += B.fire(ctx, from, dd.normalize(), B.AMMO[ammo]).map((h) => B.PARTS[h.part].id).join(',') + ' '; }
    B.alarm(from, 1, { o: from, d: tgt.clone().sub(from).normalize() }, [s]); return r; }, { part, ammo, dir, tt, idx, dist, n });
  const status = () => ev(() => { const B = window.__bw; const G = B.G; const pp = G.player.pos; const said = window.__said.splice(0); return G.subjects.map((s) => { const e = s.emo; const p = s.rag.pos(0); return `${s.name.padEnd(7)} ${s.state.padEnd(5)} ${s.mode.padEnd(9)} ${String(s.feeling).padEnd(8)} F${e.fear.toFixed(2)} A${e.anger.toFixed(2)} D${e.distress.toFixed(2)} S${e.shock.toFixed(2)} R${e.relief.toFixed(1)} pain=${s.phys.pain.toFixed(2)} hr=${Math.round(s.phys.hr)} gait=${s.gait.padEnd(5)} d=${Math.hypot(p.x - pp.x, p.z - pp.z).toFixed(1)} fell=${s.fallReason || '-'} face=${s.body.expression ? [...s.body.expression.toArray()].map((x) => x.toFixed(2)).join('/') : '-'}`; }).join('\n') + (said.length ? `\n   said: ${said.join(' ')}` : ''); });
  // Camera on someone's face (k-th subject), from the front at `d` metres.
  const face = async (name, idx = 0, d = 0.9, side = 0) => { await ev(({ idx, d, side }) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[idx]; const h = s.headPos(); const q = s.rag.rot(3); const fw = new T.Vector3(0, 0, 1).applyQuaternion(q); fw.y = 0; fw.normalize(); fw.applyAxisAngle(new T.Vector3(0, 1, 0), side); G.player.noclip = true; G.player.teleport(new T.Vector3(h.x + fw.x * d, h.y - 1.55, h.z + fw.z * d)); const v = h.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); }, { idx, d, side }); await sleep(80); await shot(name); };
  const view = async (name, idx = 0, d = 3.2, a = 0.6) => { await ev(({ idx, d, a }) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[idx]; const p = s.rag.pos(0); const y = s.yaw + a; G.player.noclip = true; G.player.teleport(new T.Vector3(p.x + Math.sin(y) * d, 0, p.z + Math.cos(y) * d)); const v = p.clone().setY(p.y + 0.2).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); }, { idx, d, a }); await sleep(80); await shot(name); };
  const run = async (n, every = 500, shots = {}) => { for (let k = 0; k < n; k++) { await sleep(every); console.log(`t+${((k + 1) * every / 1000).toFixed(1)}s\n${await status()}`); if (shots[k]) await shots[k](); } };
  // Player 4 m in front, gun out.
  const stand = (d = 4, idx = 0, tool = 1) => ev(({ d, idx, tool }) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[idx]; const p = s.rag.pos(0); G.player.noclip = true; G.player.teleport(new T.Vector3(p.x + Math.sin(s.yaw) * d, 0, p.z + Math.cos(s.yaw) * d)); const v = p.clone().setY(p.y + 0.3).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-v.x, -v.z); G.player.pitch = Math.asin(v.y); B.selectTool(tool); }, { d, idx, tool });
  console.log('scenario', scn);
  if (scn === 'face') {
    // Each expression on its own (set the feelings directly, freeze the rest).
    await stand(4, 0, 0);
    for (const [nm, set] of [['neutral', {}], ['fear', { fear: 1 }], ['anger', { anger: 1 }], ['despair', { distress: 1 }], ['shock', { shock: 0.9 }], ['pain', { pain: 1 }]]) {
      await ev((set) => { const s = window.__bw.G.subjects[0]; s.emo.reset(); s.phys.painTarget = set.pain ? 3 : 0; s.phys.pain = set.pain ?? 0; Object.assign(s.emo, set); s.__lock = set; if (!s.__orig) { s.__orig = s.emo.step.bind(s.emo); s.emo.step = (dt, b) => { s.__orig(dt, b); Object.assign(s.emo, s.__lock); }; } }, set);
      await sleep(900);
      console.log(nm, await status());
      await face(`face-${nm}`, 0, 0.75);
    }
    return;
  }
  if (scn === 'leg') {
    await stand(5);
    console.log(await hitPart('thighL', 'p9', 'f', 0.5));
    await run(16, 500, { 3: () => view('emo-leg-1'), 9: () => face('emo-leg-face') });
  } else if (scn === 'hand') {
    await stand(4);
    console.log(await hitPart('farmR', 'buck', 'f', Number(process.env.TT ?? 0.93), 0, 1.0, 9));
    console.log(await ev(() => { const s = window.__bw.G.subjects[0]; return 'log: ' + s.phys.log.map((l) => l.text).join(' | ') + ' handLoss=' + [...s.phys.handLoss].join(','); }));
    await run(14, 500, { 2: () => view('emo-hand-1', 0, 2.6, 0.4), 6: () => face('emo-hand-face') });
  } else if (scn === 'fight') {
    await ev(() => { const s = window.__bw.G.subjects[0]; Object.assign(s.emo.pers, { temper: 1, bravery: 0.95, resilience: 0.9 }); });
    await stand(6);
    console.log(await hitPart('uarmL', 'p9', 'f', 0.5));
    await run(16, 500, { 3: () => face('emo-fight-face', 0, 1.0), 8: () => view('emo-fight-1', 0, 2.5, 1.3) });
    console.log('player hurtT seen:', await ev(() => window.__bw.G.player.hurtT));
  } else if (scn === 'despair') {
    await ev(() => { const s = window.__bw.G.subjects[0]; Object.assign(s.emo.pers, { resilience: 0.1, bravery: 0.2 }); });
    await stand(6, 0, 0);
    console.log(await hitPart('thighL', 'p9', 'f', 0.4), await hitPart('shinR', 'p9', 'f', 0.4), await hitPart('abdomen', 'p9', 'f', 0.5));
    await run(30, 600, { 18: () => view('emo-despair-1', 0, 2.2, 0.8), 22: () => face('emo-despair-face', 0, 0.7) });
  } else if (scn === 'grenade') {
    await stand(7, 0, 8);
    await ev(() => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); const q = p.clone().setY(0.4).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y) + 0.12; B.throwGrenade(); });
    await run(12, 300, { 4: () => view('emo-grenade-1', 0, 5, 1.0) });
  } else if (scn === 'knife') {
    await ev(() => { const s = window.__bw.G.subjects[0]; Object.assign(s.emo.pers, { bravery: 0.95, temper: 0.1 }); });
    await stand(1.6, 0, 6);
    await run(3, 400, { 1: () => shot('emo-knife-1') });
    await ev(() => window.__bw.useKnife(false));
    await run(4, 300, { 0: () => shot('emo-knife-2') });
  } else if (scn === 'idle') {
    await stand(7, 0, 0);
    await run(10, 500);
  } else if (scn === 'crowd') {
    await stand(6, 0, 1);
    console.log(await hitPart('chest', 'r762', 'f', 0.5, 0));
    await run(12, 500, { 3: () => view('emo-crowd-1', 1, 6, 0.3) });
  }
};
