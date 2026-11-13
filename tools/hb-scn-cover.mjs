// Hub card: holding a boulder over the village. node tools/hb-shots.mjs n=10 hb-scn-cover.mjs
export default async ({ page, shot, ev, waitFor, sleep }) => {
  await waitFor(() => window.__hb, 30000);
  await ev(async () => { const h = window.__hb; h.settings.villagers = 12; await h.startGame(); h.showMenu(false); document.querySelector('.hb-hud').style.display = 'none'; });
  await sleep(1500);
  await ev(() => window.__hb.setAim(-1.1, -0.8));
  await sleep(1000);
  await ev(() => window.__hb.input.slam());
  await sleep(1100);
  await ev(() => { const h = window.__hb, g = h.G; const t = g.things.filter((x) => x.kind !== 'tree').sort((a, b) => b.born - a.born)[0]; const p = t.body.translation(); const cam = h.camera.getWorldPosition(new h.THREE.Vector3()); const d = new h.THREE.Vector3(p.x, p.y, p.z).sub(cam); h.setAim(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z))); });
  await sleep(500);
  await ev(() => (window.__hb.input.lmb = true));
  await sleep(400);
  await ev(() => window.__hb.input.keys.add('KeyW'));
  await ev(() => window.__hb.setAim(0.15, -0.42));
  await sleep(1300);
  await ev(() => window.__hb.input.keys.delete('KeyW'));
  await sleep(1500);
  await ev(() => document.querySelector('.hb-hud').style.display = 'none');
  await shot('cover');
};
