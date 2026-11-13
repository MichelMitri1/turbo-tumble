// Catch steps: shove a standing subject (impulse on the chest + pelvis) and watch whether they step and
// stay up or go down. PUSHES="dir:Ns,..." (dir f/b/l/r relative to him). SHOT=k photographs push k mid-stagger.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const pushes = (process.env.PUSHES ?? 'l:20,l:35,f:35,b:30,r:50,f:70,l:110').split(',');
  const shotAt = (process.env.SHOT ?? '').split(',').filter(Boolean).map(Number);
  for (let k = 0; k < pushes.length; k++) {
    const [dir, ns] = pushes[k].split(':');
    await ev(async () => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = 'casual'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); const G = B.G; G.player.noclip = true; const s = G.subjects[0]; const p = s.rag.pos(0); const a = s.yaw + 0.5; G.player.teleport(new B.THREE.Vector3(p.x + Math.sin(a) * 3.6, 0, p.z + Math.cos(a) * 3.6)); const q = p.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y); });
    await sleep(2500);
    await ev(({ dir, ns }) => { const B = window.__bw; const T = B.THREE; const s = B.G.subjects[0]; s.aimedAt = 0;
      const fw = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const lf = new T.Vector3(Math.cos(s.yaw), 0, -Math.sin(s.yaw));
      const d = { f: fw, b: fw.clone().negate(), l: lf, r: lf.clone().negate() }[dir];
      // Most of it at the chest, some at the hips (a two-handed shove).
      for (const [i, k] of [[2, 0.65], [0, 0.35]]) { const J = d.clone().multiplyScalar(Number(ns) * k); s.rag.bodies[i].applyImpulse({ x: J.x, y: J.y, z: J.z }, true); }
      s.__t0 = s.stepper.total; s.__p0 = s.rag.pos(0).clone(); }, { dir, ns });
    const log = [];
    for (let t = 0; t < 14; t++) {
      await sleep(200);
      if (shotAt.includes(k) && t === Number(process.env.SHOTT ?? 2)) await shot(`push-${k}`);
      log.push(await ev(() => { const s = window.__bw.G.subjects[0]; return `${s.state[0]}${s.stepper.active ? '*' : ''}${s.stepper.total - s.__t0}`; }));
    }
    console.log(`${dir}:${ns.padStart(3)} N·s →`, log.join(' '), '|', await ev(() => { const s = window.__bw.G.subjects[0]; return `steps=${s.stepper.total - s.__t0} moved=${s.rag.pos(0).distanceTo(s.__p0).toFixed(2)} state=${s.state} fell=${s.fallReason || '-'} log=${s.phys.log.map((l) => l.text).join('; ') || '-'}`; }));
  }
};
