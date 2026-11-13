// Hub card art: 3D volcano erupting, no UI.
export default async ({ page, ev, sleep }) => {
  await ev(() => { document.querySelector('.fz').style.gridTemplateRows = '1fr'; document.querySelector('.fz-top').style.display = 'none'; document.querySelector('.fz-bar').style.display = 'none'; document.querySelectorAll('.fz-hud,.fz-hint').forEach((e) => (e.style.display = 'none')); });
  await ev(() => window.__fz.setMode('3d'));
  await sleep(300);
  await ev(() => { const a = window.__fz; a.loadDemo('volcano'); a.r3.camera.position.set(62, 30, 70); a.r3.controls.target.set(4, -8, 0); });
  await sleep(4500);
  await page.screenshot({ path: 'client/public/assets/hub/fizzbox.webp', type: 'webp', quality: 82 });
  console.log('card saved');
};
