export default async ({ ev, waitFor }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000); await ev(() => window.__bw.start());
  console.log(JSON.stringify(await ev(() => { const b = window.__bw, s = b.session; b.manual = true; b.advance(0.6); const a = s.sim.people[0], out = [], V = b.Vector3; const g = new V(0, 0, 1).applyQuaternion(a.rag.q[0]), q = a.rag.p[2].clone(); q.y += .12; const e = q.clone().addScaledVector(g, 2); s.sim.fire(e, q.sub(e).normalize(), { mass: .0194, v: 450, drag: .0024, pellets: 1, spread: 0, through: .5 }, 0);
    for (let k = 0; k < 8; k++) { b.advance(3); const w = a.wounds.at(-1); out.push([k * 3 + 3, a.phase, +a.cond.drain.toFixed(3), a.cond.gone, +a.rag.kinetic.toFixed(2), JSON.stringify([...s.bleed.s.values()].map((x) => ({ pool: x.pool, still: +x.still.toFixed(1), vol: +x.vol.toFixed(2), pools: x.pools }))), s.marks.list.filter((m) => m && m.kind === 'pool').map((m) => [+m.sx.toFixed(2), +m.gx.toFixed(2)])]); } return out; })));
};
