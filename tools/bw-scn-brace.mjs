// Fall bracing: shove (DIR f/b) hard and photograph from the side at several moments; prints hand vs head height.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  for (const dir of (process.env.DIRS ?? 'f,b').split(',')) {
    await ev(async () => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = 'casual'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0); const G = B.G; G.player.noclip = true; const s = G.subjects[0]; const p = s.rag.pos(0); const a = s.yaw + 0.4; G.player.teleport(new B.THREE.Vector3(p.x + Math.sin(a) * 4, 0, p.z + Math.cos(a) * 4)); });
    await sleep(2500);
    // Camera to the side for the fall.
    await ev((dir) => { const B = window.__bw; const T = B.THREE; const G = B.G; const s = G.subjects[0]; const p = s.rag.pos(0); const a = s.yaw + Math.PI / 2; const fw = new T.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const c = p.clone().addScaledVector(fw, dir === 'f' ? 0.6 : -0.6); G.player.teleport(new T.Vector3(c.x + Math.sin(a) * 3.2, -0.5, c.z + Math.cos(a) * 3.2)); const q = c.clone().setY(0.5).sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-q.x, -q.z); G.player.pitch = Math.asin(q.y);
      const d = dir === 'f' ? fw : fw.clone().negate(); for (const [i, k] of [[2, 0.75], [0, 0.25]]) { const J = d.clone().multiplyScalar(Number(dir === "f" ? 320 : 170) * k); s.rag.bodies[i].applyImpulse({ x: J.x, y: J.y, z: J.z }, true); } }, dir);
    for (const ms of [120, 150, 150, 200, 400]) {
      await sleep(ms);
      await shot(`brace-${dir}-${ms}`);
      console.log(dir, await ev(() => { const s = window.__bw.G.subjects[0]; const r = s.rag; const g = r.ground; const h = (i) => { const f = r.plan.fits[i]; return (r.toWorld(i, f.axis.clone().multiplyScalar(f.t1 * 0.95)).y - g).toFixed(2); }; return `${s.state} handY L${h(5)} R${h(7)} headY=${(s.headPos().y - g).toFixed(2)} chestY=${(r.pos(2).y - g).toFixed(2)} str uarmL=${r.strength[4].toFixed(2)} fell=${s.fallReason} log=${s.phys.log.map((l) => l.text).join('; ')}`; }));
    }
  }
};
