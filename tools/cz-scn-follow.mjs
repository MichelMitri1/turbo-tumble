export default async ({ ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__cz?.playing, 120000);
  await sleep(1500);
  // Put the player 25 m behind the fastest highway traffic car, matching its speed, autopilot off.
  await ev(() => {
    const g = window.__cz;
    const t = g.traffic.filter((c) => c.ai.lane.road === 0).sort((a, b) => b.v.fwdSpeed - a.v.fwdSpeed)[0] ?? g.traffic[0];
    const f = t.v.frame; const yaw = Math.atan2(-f.fx, -f.fz);
    g.player.v.place(f.ox - f.fx * 25, f.oy + 0.3, f.oz - f.fz * 25, yaw); g.player.v.launch(t.v.fwdSpeed);
    window.__follow = t;
  });
  // Drive the player with a copy of the AI controls of an AIDriver on the same lane.
  await ev(() => {
    const g = window.__cz, t = window.__follow;
    const AI = t.ai.constructor; window.__pai = new AI(g.player.v, t.ai.lane, t.ai.idx, g.map.lanes);
    const orig = g.tick.bind(g);
    // Player input gets overwritten every tick; patch input reading instead.
    const inp = g.input; const r0 = inp.read.bind(inp);
    inp.read = (dt) => { const d = r0(dt); window.__pai.update(dt, g.physics.vehicles); const c = g.player.v.ctl; d.throttle = c.throttle; d.brake = c.brake; d.steer = c.steer; d.handbrake = 0; return d; };
  });
  await sleep(5000);
  await shot('follow-chase');
  await ev(() => { window.__cz.camMode = 3; });
  await sleep(2500);
  await shot('follow-driver');
  await ev(() => { window.__cz.camMode = 2; });
  await sleep(1500);
  await shot('follow-hood');
};
