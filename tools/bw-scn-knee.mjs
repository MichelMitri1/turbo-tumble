// Stance check: knee bend of the animated target pose and of the actual body while idling. LOOK=outfits.
export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  for (const look of (process.env.LOOK ?? 'casual,woman').split(',')) {
    await ev(async (look) => { const B = window.__bw; B.settings.crowd = 1; B.settings.outfit = look; B.settings.mode = 'sandbox'; document.querySelector('.bw-menu').classList.add('hidden'); await B.startGame(); B.setPaused(false); }, look);
    await sleep(2500);
    console.log(look, await ev(() => {
      const B = window.__bw; const s = B.G.subjects[0]; const r = s.rag; const A = s.anim;
      const ang = (a, b, c) => { const u = a.clone().sub(b).normalize(), v = c.clone().sub(b).normalize(); return (180 - Math.acos(Math.max(-1, Math.min(1, u.dot(v)))) * 180 / Math.PI).toFixed(1); };
      const J = (i) => A.jointPos(i, new B.THREE.Vector3());
      const P = (i) => r.pos(i).clone();
      const body = A.bones.get('Body'); const hips = A.bones.get('Hips');
      const hy = new B.THREE.Vector3().setFromMatrixPosition(hips.matrixWorld).y;
      const f = r.plan.fits;
      return `animKnee L ${ang(J(8), J(9), J(10))} R ${ang(J(11), J(12), J(13))} | hipY anim ${hy.toFixed(3)} rest ${f[0].origin.y.toFixed(3)} thigh ${f[9].origin.distanceTo(f[8].origin).toFixed(3)} shin ${f[10].origin.distanceTo(f[9].origin).toFixed(3)} | footY ${J(10).y.toFixed(3)} kneeY ${J(9).y.toFixed(3)} | bodyPos ${body.position.toArray().map(x=>x.toFixed(5))} clip ${A.clip} | real pelvisY ${P(0).y.toFixed(3)}`;
    }));
  }
};
