export default async ({ ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(600);
  console.log(await ev(async (part) => {
    const B = window.__bw, G = B.G, s = G.subjects[0], T = B.THREE;
    const { segSegDist } = await import('/src/bloodwork/anatomy.ts');
    const i = B.PARTS.findIndex((p) => p.id === part); const f = s.rag.plan.fits[i];
    const c = f.box ? f.box.center.clone() : f.capsule.a.clone().add(f.capsule.b).multiplyScalar(0.5);
    const tgt = s.rag.toWorld(i, c); const eye = G.player.eye; const d = tgt.clone().sub(eye).normalize();
    const R = (await import('/node_modules/.vite/deps/@dimforge_rapier3d-compat.js')).default;
    const hit = G.world.world.castRayAndGetNormal(new R.Ray(eye, d), 50, true, undefined, (0xffff << 16) | 0xfffb);
    const col = hit.collider; const hp = eye.clone().addScaledVector(d, hit.timeOfImpact);
    const back = col.castRay(new R.Ray(hp.clone().addScaledVector(d, 1.2), d.clone().negate()), 1.2, true);
    const exitP = hp.clone().addScaledVector(d, 1.2 - back);
    const a = s.rag.toLocal(i, hp), b = s.rag.toLocal(i, exitP);
    const out = [`hitPart=${B.PARTS[s.rag.partOfCollider(col.handle)]?.id} L=${(1.2 - back).toFixed(3)} aLocal=(${a.x.toFixed(3)},${a.y.toFixed(3)},${a.z.toFixed(3)}) bLocal=(${b.x.toFixed(3)},${b.y.toFixed(3)},${b.z.toFixed(3)}) box c=${JSON.stringify(f.box?.center)} half=${JSON.stringify(f.box?.half)}`];
    for (const st of s.rag.plan.structures[i]) { const r = segSegDist(a, b, st.a, st.b); out.push(`  ${st.id} at (${st.a.x.toFixed(3)},${st.a.y.toFixed(3)},${st.a.z.toFixed(3)}) r=${st.r.toFixed(3)} d=${r.d.toFixed(3)} s=${r.s.toFixed(2)}`); }
    return out.join('\n');
  }, process.env.PART ?? 'chest'));
};
