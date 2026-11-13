// Why is the subject lying like that? HIT=part:ammo:tt:dir, prints log, strengths, clutch state after WAIT s.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = 'casual'; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); });
  await sleep(1500);
  const [part, ammo, tt, dir] = (process.env.HIT ?? 'abdomen:p9:0.5:f').split(':');
  await ev(({ part, ammo, tt, dir }) => { const B = window.__bw; const T = B.THREE; const s = B.G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
    const loc = f.axis.clone().multiplyScalar(f.t0 + (f.t1 - f.t0) * tt).addScaledVector(f.ax, f.cx).addScaledVector(f.az, f.cz);
    const tgt = s.rag.toWorld(i, loc); const q = s.rag.rot(0); const fw = new T.Vector3(0, 0, 1).applyQuaternion(q); const lf = new T.Vector3(1, 0, 0).applyQuaternion(q);
    const d = { f: fw, b: fw.clone().negate(), l: lf, r: lf.clone().negate() }[dir]; const from = tgt.clone().addScaledVector(d, 2.5);
    B.fire(B.shotCtx(), from, tgt.clone().sub(from).normalize(), B.AMMO[ammo]); }, { part, ammo, tt: Number(tt ?? 0.5), dir: dir ?? 'f' });
  for (let k = 0; k < Number(process.env.N ?? 3); k++) {
    await sleep(Number(process.env.WAIT ?? 4) * 1000);
    console.log(await ev(() => { const B = window.__bw; const s = B.G.subjects[0]; const p = s.phys; return JSON.stringify({ state: s.state, mode: s.mode, why: s.fallReason, log: p.log.map((l) => l.text), legs: [p.legState(1), p.legState(-1)], paral: p.paralysis ?? null, pain: +p.pain.toFixed(2), C: +p.consciousness.toFixed(2), clutchW: s.clutchW, handTag: s.handTag, strength: [...s.rag.strength].map((x) => +x.toFixed(2)), ov: s.rag.override.map((o) => +o.w.toFixed(2)), wounds: p.wounds.map((w) => `${B.PARTS[w.part].id}:${w.kind}:${(w.rate ?? 0).toFixed(1)}:${w.pressure ?? 0}`) }); }));
  }
};
