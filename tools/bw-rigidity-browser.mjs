// Runs inside a real browser via page.evaluate; also used by bw-rigidity-test.mjs.
export default async function checkRigidity() {
  const B = window.__bw;
  const T = B.THREE;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const results = [];
  window.__bwRigidityResults = results;
  const start = async (outfit) => {
    B.settings.outfit = outfit;
    B.settings.crowd = 1;
    B.settings.mode = 'sandbox';
    document.querySelector('.bw-menu').classList.add('hidden');
    await B.startGame();
    B.setPaused(false);
    B.selectTool(0);
    B.G.player.noclip = true;
    B.G.player.teleport(new T.Vector3(0, 1, 8));
    await sleep(1600);
    return B.G.subjects[0];
  };
  const sample = async (s, name, ms) => {
    const r = s.rag;
    const data = { name, frames: 0, gapMM: 0, hingeOverDeg: 0, footSpin: 0, maxSpin: 0, states: [] };
    const states = new Set();
    const until = performance.now() + ms;
    await new Promise((resolve, reject) => {
      const tick = () => {
        try {
        data.frames++;
        states.add(s.state);
        for (let i = 0; i < B.PARTS.length; i++) {
          const p = B.PARTS[i], pos = r.pos(i), rot = r.rot(i), w = r.bodies[i].angvel();
          assert([...pos, rot.x, rot.y, rot.z, rot.w, w.x, w.y, w.z].every(Number.isFinite), `${name}: non-finite ${p.id}`);
          const spin = Math.hypot(w.x, w.y, w.z);
          data.maxSpin = Math.max(data.maxSpin, spin);
          if (p.id.startsWith('foot')) data.footSpin = Math.max(data.footSpin, spin);
          if (!p.parent || r.severed[i]) continue;
          const pi = B.PARTS.findIndex((x) => x.id === p.parent);
          const anchor = r.plan.fits[i].origin.clone().sub(r.plan.fits[pi].origin);
          data.gapMM = Math.max(data.gapMM, r.toWorld(pi, anchor).distanceTo(pos) * 1000);
          if (p.limit?.kind === 'hinge') {
            const rel = r.rot(pi).invert().multiply(rot);
            const axis = new T.Vector3().crossVectors(r.plan.fits[i].axis, new T.Vector3(...p.limit.flex).normalize()).normalize();
            const angle = 2 * Math.atan2(rel.x * axis.x + rel.y * axis.y + rel.z * axis.z, rel.w);
            const th = Math.atan2(Math.sin(angle), Math.cos(angle));
            const over = Math.max(0, -0.02 - 0.4 * r.loose[i] - th, th - p.limit.max);
            data.hingeOverDeg = Math.max(data.hingeOverDeg, T.MathUtils.radToDeg(over));
          }
        }
        if (performance.now() < until) requestAnimationFrame(tick);
        else resolve();
        } catch (error) { reject(error); }
      };
      tick();
    });
    data.states = [...states];
    results.push(data);
    assert(data.frames > 20, `${name}: insufficient simulation frames`);
    assert(data.gapMM < 20, `${name}: skeleton stretched ${data.gapMM.toFixed(1)} mm`);
    assert(data.hingeOverDeg < 8, `${name}: hinge exceeded stop by ${data.hingeOverDeg.toFixed(1)} degrees`);
    return data;
  };
  for (const outfit of ['casual', 'woman']) {
    let s = await start(outfit);
    const standing = await sample(s, `${outfit}: standing`, 2200);
    assert(s.state === 'stand' && s.alive && !s.phys.log.length, `${outfit}: unhealthy idle`);
    assert(standing.footSpin < 6, `${outfit}: idle ankle instability (${standing.footSpin.toFixed(1)} rad/s)`);
    // A light shove should be caught with a step, without folding the skeleton.
    s.rag.applyImpulse(2, new T.Vector3(22, 0, 0), s.rag.pos(2));
    await sample(s, `${outfit}: catch step`, 2600);
    assert(s.state === 'stand', `${outfit}: light shove caused collapse`);
    // A hard shove can floor a person; bones must stay connected through fall and recovery.
    s.rag.applyImpulse(2, new T.Vector3(140, 20, 60), s.rag.pos(2));
    await sample(s, `${outfit}: fall and recovery`, 6500);
    // Repeat with a fully limp subject. Stops must still work without any muscle strength.
    s = await start(outfit);
    s.phys.consciousness = 0;
    s.phys.concussion = 1;
    await sample(s, `${outfit}: unconscious collapse`, 3500);
    assert(s.state === 'down' || s.state === 'fall', `${outfit}: unconscious subject stayed upright`);
    for (const b of s.rag.bodies) {
      b.setLinvel({ x: 1.5, y: 4, z: 0.5 }, true);
      b.setAngvel({ x: 3, y: 1, z: -2 }, true);
    }
    await sample(s, `${outfit}: limp landing`, 3000);
    const resting = await sample(s, `${outfit}: settled`, 1500);
    assert(resting.maxSpin < 8, `${outfit}: resting body keeps thrashing`);
  }
  return results.map((r) => ({ ...r, gapMM: +r.gapMM.toFixed(2), hingeOverDeg: +r.hingeOverDeg.toFixed(2), footSpin: +r.footSpin.toFixed(2), maxSpin: +r.maxSpin.toFixed(2) }));
}
