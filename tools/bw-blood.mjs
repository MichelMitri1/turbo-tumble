/** Blood close up and over time: a wound on cloth, the floor beneath someone lying still, a wall behind, a reset. */
export default async ({ shot, ev, waitFor }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000); await ev(() => window.__bw.start());
  await ev(() => { const b = window.__bw, s = b.session; b.manual = true; b.ui.hidden = true; b.ui.playing(true); b.select(2); b.advance(0.6); const a = s.sim.people[0]; window.a = a; window.V = b.Vector3;
    window.fire = (part, dx, dy, ang, tool) => { const g = new V(0, 0, 1).applyQuaternion(a.rag.q[0]), y = Math.atan2(g.x, g.z) + ang, q = a.rag.p[part].clone(); q.y += dy; q.x += dx; const e = new V(q.x + Math.sin(y) * 2, q.y + 0.2, q.z + Math.cos(y) * 2); s.sim.fire(e, q.sub(e).normalize(), tool ?? { mass: .0194, v: 450, drag: .0024, pellets: 1, spread: 0, through: .5 }, 0); };
    window.cam = (part, ang, d, h, fov = 40) => { const g = new V(0, 0, 1).applyQuaternion(a.rag.q[0]), y = window.yaw ?? (window.yaw = Math.atan2(g.x, g.z)); b.view = (c) => { const p = a.rag.p[part]; c.position.set(p.x + Math.sin(y + ang) * d, p.y + h, p.z + Math.cos(y + ang) * d); c.lookAt(p.x, p.y + 0.1, p.z); c.fov = fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); }; }; });
  await ev(() => { fire(1, 0.03, 0.12, 0.1); __bw.advance(0.4); cam(2, 0.35, 1.1, 0.05); __bw.advance(0.05); }); await shot('wound-0.4');
  await ev(() => __bw.advance(4)); await shot('wound-4');
  await ev(() => { cam(2, 3.3, 1.2, 0.05); __bw.advance(0.05); }); await shot('wound-back');
  await ev(() => { fire(2, 0.02, 0.12, 0, undefined); __bw.advance(8); cam(2, 0.9, 2.2, 1.3, 50); __bw.advance(0.05); }); await shot('floor-8');
  await ev(() => __bw.advance(20)); await shot('floor-28');
  console.log(JSON.stringify(await ev(() => ({ phase: a.phase, status: a.cond.status, drain: a.cond.drain, marks: __bw.session.marks.count, wounds: a.wounds.length }))));
};
