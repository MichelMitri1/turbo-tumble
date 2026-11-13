// Trace a fleeing subject frame by frame and dump the lead-up to any fall.
export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const N = Number(process.env.CROWD ?? 1);
  await ev(async (n) => { const B = window.__bw; B.settings.crowd = n; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); B.selectTool(0);
    const G = B.G; G.player.noclip = true; G.player.teleport(new B.THREE.Vector3(0, 0, 9)); G.player.yaw = 0; G.player.pitch = -0.12; }, N);
  await ev(() => { const P = Object.getPrototypeOf(window.__bw.G.subjects[0]); const o = P.scare; window.__scares = []; P.scare = function (f) { window.__scares.push(`${this.name} scare(${f.toFixed(1)}) ${new Error().stack.split('\n').slice(2, 4).map((l) => l.trim().split(' ')[1]).join(' < ')}`); return o.call(this, f); };
    const oh = P.onHit; P.onHit = function (part, e) { const me = this.rag.pos(0); const near = window.__bw.G.subjects.filter((o) => o !== this).map((o) => `${o.name}:${o.rag.pos(0).distanceTo(me).toFixed(2)}`).join(' ');
      window.__scares.push(`${this.name} t=${this.time.toFixed(2)} ${this.state}/${this.mode}/${this.gait} at (${me.x.toFixed(2)},${me.y.toFixed(2)},${me.z.toFixed(2)}) near ${near} onHit(${part}, ${e.toFixed(0)}) ${new Error().stack.split('\n').slice(2, 4).map((l) => l.trim().split(' ')[1]).join(' < ')}`); return oh.apply(this, arguments); }; });
  await sleep(1000);
  if (!process.env.CALM) await ev(() => { const B = window.__bw; B.alarm(B.G.player.eye, 1.1); });
  console.log(await ev((ms) => new Promise((res) => { const B = window.__bw; const G = B.G; const S = G.subjects; const hist = S.map(() => []); const out = []; const prev = S.map((s) => s.state); const t0 = performance.now();
    const f = () => { S.forEach((s, k) => { const p = s.rag.pos(0); const tp = s.rag.targetP[0]; const v = s.rag.bodies[0].linvel();
        hist[k].push(`t=${((performance.now() - t0) / 1000).toFixed(2)} ${s.state} ${s.mode} ${s.gait} shove=${Math.hypot(p.x - tp.x, p.z - tp.z).toFixed(2)} v=${Math.hypot(v.x, v.z).toFixed(1)} yaw=${s.yaw.toFixed(2)} want=${s.fleeYaw.toFixed(2)} sup=${s.rag.supported ? 1 : 0} fear=${s.fear.toFixed(0)} log=${s.phys.log.slice(-1).map((l) => l.text)}`);
        if (prev[k] === 'stand' && s.state === 'fall') out.push(`── ${s.name} fell (${s.fallReason}):\n` + hist[k].slice(-14).join('\n'));
        prev[k] = s.state; });
      if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(window.__scares.slice(0, 12).join('\n') + '\n' + out.join('\n') || 'no falls\n' + S.map((s, k) => hist[k].at(-1)).join('\n')); };
    requestAnimationFrame(f); }), Number(process.env.MS ?? 9000)));
};
