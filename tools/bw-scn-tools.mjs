export default async ({ page, ev, waitFor, sleep, shot }) => {
  await waitFor(() => window.__bw?.DEBUG, 60000);
  await waitFor(() => document.querySelector('.bw-loading')?.style.display === 'none', 60000);
  await ev(async () => { document.querySelector('.bw-menu').classList.add('hidden'); await window.__bw.startGame(); window.__bw.setPaused(false); });
  await sleep(800);
  const aim = (part) => ev((part) => { const B = window.__bw, G = B.G, s = G.subjects[0]; const i = B.PARTS.findIndex((p) => p.id === part); const t = s.rag.pos(i); const f = s.rag.plan.fits[i]; const c = s.rag.toWorld(i, f.box ? f.box.center : f.capsule.a.clone().add(f.capsule.b).multiplyScalar(0.5)); const d = c.clone().sub(G.player.eye).normalize(); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.asin(d.y); void t; }, part);
  const st = () => ev(() => { const s = window.__bw.G.subjects[0]; const p = s.rag.pos(3); return `${s.state} head=(${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}) wounds=${s.phys.wounds.length} ext=${(s.phys.extRate * 1000).toFixed(0)} | ${s.phys.log.slice(0, 4).map((l) => l.text).join('|')}`; });
  // Walk up close.
  await ev(() => { const B = window.__bw; B.G.player.teleport(new B.THREE.Vector3(0, 0, 1.2)); });
  await sleep(300);
  // Grabber: grab the head, lift and swing.
  await ev(() => window.__bw.selectTool(0)); await sleep(300);
  await aim('head');
  const cx = 640, cy = 360;
  await page.mouse.move(cx, cy); await page.mouse.down({ button: 'left' });
  for (let k = 0; k < 10; k++) { await ev(() => { window.__bw.G.player.pitch += 0.05; }); await sleep(80); }
  console.log('grab lifted', await st());
  await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' }); await page.mouse.up({ button: 'left' });
  await sleep(1500);
  console.log('after launch', await st());
  // Knife: walk to him and stab the chest.
  await ev(() => { const B = window.__bw, G = B.G; const p = G.subjects[0].rag.pos(2); G.player.teleport(new B.THREE.Vector3(p.x + 0.9, 0, p.z + 0.4)); B.selectTool(6); });
  await sleep(500); await aim('chest');
  await page.mouse.down({ button: 'left' }); await sleep(50); await page.mouse.up({ button: 'left' });
  await sleep(600); await aim('thighL');
  await page.mouse.down({ button: 'right' }); await sleep(50); await page.mouse.up({ button: 'right' });
  await sleep(500);
  console.log('after knife', await st());
  await shot('tools-knife');
  // Med kit: stop bleeding.
  await ev(() => window.__bw.selectTool(8)); await sleep(400); await aim('chest');
  await page.mouse.down({ button: 'left' }); await sleep(50); await page.mouse.up({ button: 'left' });
  await sleep(400);
  console.log('after med', await st());
};
