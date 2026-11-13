// Scripted survival session: mine, pick up, place, mobs, night, rain, underwater.
export default async ({ page, shot, sleep }) => {
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  const log = (k, v) => console.log(k, JSON.stringify(v));
  await sleep(3000);
  await ev(() => window.__bh.start('shots', 'survival'));
  for (let i = 0; i < 80; i++) { if (await ev(() => window.__bh.state === 'playing')) break; await sleep(500); }
  await sleep(2500);
  // Find flat-ish grass nearby and stand there.
  await ev(() => { const b = window.__bh, p = b.player; b.setTime(3000); p.inv[0] = { id: 'iron_shovel', n: 1 }; p.inv[1] = { id: 'torch', n: 16 }; p.inv[2] = { id: 'cobblestone', n: 20 }; p.inv[3] = { id: 'iron_sword', n: 1 }; b.hud.hotbar(p.inv, 0); p.pitch = -1.45; p.yaw = 0.3; });
  await sleep(600);
  const before = await ev(() => { const b = window.__bh, t = b.player.target; return t ? { v: t.v >> 4, x: t.x, y: t.y, z: t.z } : null; });
  log('target', before);
  await ev(() => { const i = window.__bh.input; i.left = true; i.leftHit = true; });
  await sleep(350); await shot('mining');
  await sleep(1500);
  await ev(() => { window.__bh.input.left = false; });
  await sleep(1200);
  log('after-mine', await ev((t) => { const b = window.__bh; return { block: b.world.id(t.x, t.y, t.z), inv: b.player.inv.filter(Boolean).map((s) => `${s.id}x${s.n}${s.d ? ' d' + s.d : ''}`) }; }, before));
  // Place cobblestone into the hole, then a torch on top.
  await ev(() => { const b = window.__bh; b.player.selected = 2; b.input.right = true; b.input.rightHit = true; });
  await sleep(200); await ev(() => { window.__bh.input.right = false; });
  await sleep(300);
  log('after-place', await ev((t) => { const b = window.__bh; return { block: b.world.id(t.x, t.y, t.z), cobble: b.player.inv[2]?.n }; }, before));
  await ev(() => { const b = window.__bh; b.player.selected = 1; b.input.right = true; b.input.rightHit = true; });
  await sleep(200); await ev(() => { window.__bh.input.right = false; });
  // Mobs
  await ev(() => { const b = window.__bh, p = b.player.body; p.x; b.player.pitch = -0.25; const f = (d, s) => [p.x - Math.sin(b.player.yaw) * d + Math.cos(b.player.yaw) * s, p.z - Math.cos(b.player.yaw) * d - Math.sin(b.player.yaw) * s];
    const top = (x, z) => { for (let y = 120; y > 0; y--) if (b.world.id(Math.floor(x), y, Math.floor(z)) && b.world.id(Math.floor(x), y, Math.floor(z)) < 57 && ![37,38,39,40].includes(b.world.id(Math.floor(x), y, Math.floor(z)))) return y + 1; return 70; };
    ['pig', 'cow', 'sheep', 'chicken', 'zombie', 'creeper'].forEach((k, i) => { const [x, z] = f(5 + (i % 2) * 2, (i - 2.5) * 1.6); b.spawnMob(k, x, top(x, z), z); }); b.player.creative = true; });
  await sleep(1200); await shot('mobs');
  await ev(() => { const b = window.__bh; b.setTime(18000); b.player.pitch = -0.5; });
  await sleep(2500); await shot('night-torch');
  await ev(() => { const b = window.__bh; b.setTime(5000); b.setRain(true); b.player.pitch = 0.05; });
  await sleep(4000); await shot('rain');
  await ev(() => { const b = window.__bh; b.setRain(false); b.setTime(11800); b.player.pitch = 0.08; b.player.yaw = 1.57; b.player.flying = true; b.player.body.y += 14; });
  await sleep(2500); await shot('dusk');
  log('final', await ev(() => { const b = window.__bh; return { health: b.player.health, ents: b.ents.list.length, mobs: b.ents.mobs.map((m) => m.kind + ':' + m.hp) }; }));
};
