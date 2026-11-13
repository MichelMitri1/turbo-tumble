export default async ({ shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  const flags = JSON.parse(process.env.FLAGS ?? '{}');
  await ev(async (flags) => { Object.assign(window.__bw.DEBUG, flags); document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); window.__bwLog = []; const s = window.__bw.G.subjects[0]; const r = s.rag; const T = window.__bw.THREE;
    const iv = setInterval(() => { const p = r.pos(0); const up = new T.Vector3(0, 1, 0).applyQuaternion(r.rot(0)); const cu = new T.Vector3(0, 1, 0).applyQuaternion(r.rot(2)); const fl = r.pos(window.__bw.PARTS.findIndex(x=>x.id==='footL')), fr = r.pos(window.__bw.PARTS.findIndex(x=>x.id==='footR')); const v = r.bodies[0].linvel();
      window.__bwLog.push(`${s.state.padEnd(5)} p=(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}) v=(${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}) tiltP=${(Math.acos(Math.min(1,up.y))*57).toFixed(0)} tiltC=${(Math.acos(Math.min(1,cu.y))*57).toFixed(0)} sup=${r.supported?1:0} step=${r.step?r.step.foot:'-'} fL=(${fl.x.toFixed(2)},${fl.y.toFixed(2)},${fl.z.toFixed(2)}) fR=(${fr.x.toFixed(2)},${fr.y.toFixed(2)},${fr.z.toFixed(2)}) g=${r.ground.toFixed(2)} sh=${r.standHeight.toFixed(2)} bal=${r.balance.toFixed(2)}`); if (window.__bwLog.length > 40) clearInterval(iv); }, 60); }, flags);
  await sleep(Number(process.env.T ?? 2600));
  console.log((await ev(() => window.__bwLog)).join('\n'));
  await shot(process.env.NAME ?? 'bal');
};
