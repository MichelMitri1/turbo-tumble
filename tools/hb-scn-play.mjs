// Hillbreaker smoke test: start, look around, smash for a rock, grab it, throw it at the village,
// grab a villager, squeeze. node tools/hb-shots.mjs x hb-scn-play.mjs
export default async ({ page, shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__hb, 30000);
  await ev(async () => { const h = window.__hb; h.settings.villagers = Number(new URLSearchParams(location.search).get('n') ?? 8); await h.startGame(); h.showMenu(false); });
  await sleep(2500);
  await shot('01-start');
  const st = () => ev(() => { const g = window.__hb.G; return { t: g.time.toFixed(1), subs: g.subjects.length, alive: g.subjects.filter((s) => s.alive).length, things: g.things.filter((t) => t.kind !== 'tree').length, crushed: g.crushed, held: g.hands.map((h) => h.held?.kind ?? '-').join('/'), hand: g.hands[1].root.position.toArray().map((v) => v.toFixed(1)).join(','), fps: window.__fps }; });
  console.log('state', JSON.stringify(await st()));
  // Look down at the ridge on the right and smash it.
  await ev(() => window.__hb.setAim(-1.2, -0.75));
  await sleep(1200);
  await shot('02-aim-ridge');
  await ev(() => window.__hb.input.slam());
  await sleep(500);
  await shot('03-smash');
  await sleep(800);
  console.log('after smash', JSON.stringify(await st()));
  // Aim at the newest rock and grab it.
  await ev(() => {
    const h = window.__hb, g = h.G;
    const t = g.things.filter((x) => x.kind !== 'tree').sort((a, b) => b.born - a.born)[0];
    const p = t.body.translation();
    const cam = h.camera.getWorldPosition(new h.THREE.Vector3());
    const d = new h.THREE.Vector3(p.x, p.y, p.z).sub(cam);
    h.setAim(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
  });
  await sleep(600);
  console.log('rock', JSON.stringify(await ev(() => { const h = window.__hb, g = h.G; const t = g.things.filter((x) => x.kind !== 'tree').sort((a, b) => b.born - a.born)[0]; const p = t.body.translation(); return { p: [p.x, p.y, p.z].map((v) => v.toFixed(1)), r: t.r.toFixed(2), hand: g.hands[1].root.position.toArray().map((v) => v.toFixed(1)), rig: h.rig.position.toArray().map((v) => v.toFixed(1)), cam: h.camera.getWorldPosition(new h.THREE.Vector3()).toArray().map((v) => v.toFixed(1)) }; })));
  await ev(() => (window.__hb.input.lmb = true));
  await sleep(500);
  console.log('grab', JSON.stringify(await st()));
  await ev(() => window.__hb.setAim(0, -0.25));
  await sleep(900);
  await shot('04-holding');
  await ev(() => (window.__hb.input.rmb = true));
  await sleep(300);
  await shot('05-thrown');
  await ev(() => (window.__hb.input.lmb = false));
  await sleep(2500);
  await shot('06-landed');
  console.log('after throw', JSON.stringify(await st()));
  // Walk up to the nearest villager, keeping them in the crosshair.
  const aimNearest = () => ev(() => {
    const h = window.__hb, g = h.G; const r = h.rig.position;
    let best = null, bd = 1e9;
    for (const s of g.subjects) { if (!s.alive) continue; const p = s.rag.pos(2); const d = Math.hypot(p.x - r.x, p.z - r.z); if (d < bd) { bd = d; best = s; } }
    if (!best) return null;
    const cam = h.camera.getWorldPosition(new h.THREE.Vector3());
    const d = best.rag.pos(2).clone().sub(cam);
    h.setAim(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
    return { name: best.name, dist: bd };
  });
  for (let k = 0; k < 40; k++) {
    const t = await aimNearest();
    if (!t || t.dist < 6) { await ev(() => window.__hb.input.keys.delete('KeyW')); if (t) console.log('target', t.name, t.dist.toFixed(1)); break; }
    await ev(() => window.__hb.input.keys.add('KeyW'));
    await sleep(150);
  }
  for (let k = 0; k < 6; k++) { await aimNearest(); await sleep(150); }
  await shot('07-reach-person');
  await ev(() => (window.__hb.input.lmb = true));
  await sleep(300);
  console.log('grabbed person?', JSON.stringify(await st()));
  const deaths = () => ev(() => window.__hb.G.subjects.filter((s) => !s.alive).map((s) => `${s.name}: ${s.phys.causeOfDeath} | ${(s.phys.log ?? s.phys.notes ?? []).slice(-6).map((n) => n.text ?? n).join('; ')}`));
  console.log('deaths', JSON.stringify(await deaths()));
  await ev(() => window.__hb.setAim(window.__hb.rig.rotation.y, -0.3));
  await sleep(1200);
  await shot('08-holding-person');
  console.log('person', JSON.stringify(await st()));
  await ev(() => window.__hb.input.keys.add('KeyE'));
  await sleep(1400);
  await ev(() => window.__hb.input.keys.delete('KeyE'));
  await shot('09-squeezed');
  console.log('squeezed', JSON.stringify(await st()));
  console.log('deaths', JSON.stringify(await deaths()));
  await ev(() => (window.__hb.input.lmb = false));
  await sleep(2000);
  await shot('10-dropped');
  // fps over 3 s
  const fps = await ev(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(n / 3); }; requestAnimationFrame(f); }));
  console.log('fps', fps.toFixed(1), JSON.stringify(await st()));
};
