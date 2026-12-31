/**
 * Zero Hour first-person / third-person bench: renders weapons in chosen poses into one contact sheet.
 *   node tools/zh-vm.mjs out.jpg "m13:hip,m13:ads,m13:r0.3,kr47:side" [cols] [cellW]
 * States: hip ads sprint r<0..1> (reload) e<0..1> (reload from empty) f<s> (seconds after a shot) knife<0..1> nade
 *         side / left / top (outside views of the hip pose), tp / tpads / tprun / tpback / tpcrouch (third person).
 * Close-ups of the hands: +o<azimuth>_<elevation> orbits the grip (+fore: the fore-end), +zoom crops the first-person view.
 * Optional suffixes: +reddot +holo +acog +sup +grip +laser +camo:<id>.  Needs the Vite dev server (ZH_URL).
 */
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
const [out, spec, cols = '4', cell = '480'] = process.argv.slice(2);
const URL_ = process.env.ZH_URL ?? 'http://localhost:5199';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('console', (m) => !/debug/.test(m.type()) && console.log('[page]', m.text().slice(0, 400)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${URL_}/assets/fps/manifest.json`);
const data = await page.evaluate(async (spec, cols, cell) => {
  document.body.innerHTML = '';
  const { THREE, ViewModel, assets: A, WEAPON, SoldierView, RoomEnvironment } = await import('/src/fps/render/bench.ts');
  // By weapon id, zombies id without zm_, or model name.
  const byName = (g) => WEAPON[g] ?? WEAPON['zm_' + g] ?? Object.values(WEAPON).find((w) => w.model === g);
  const items = spec.split(',').map((s) => s.trim()).filter(Boolean);
  const guns = [...new Set(items.map((s) => s.split(':')[0]))].map(byName);
  await Promise.all([...A.KIT, ...guns.flatMap((g) => [g.model, g.model + '-lod'])].map((n) => A.load(n)));
  const W = cell, H = Math.round((cell * 9) / 16);
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
  const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  const sheet = document.createElement('canvas'); const rows = Math.ceil(items.length / cols); sheet.width = W * cols; sheet.height = H * rows; const ctx = sheet.getContext('2d');
  items.forEach((it, i) => {
    const [gun, rest] = it.split(/:(.*)/s); const [state, ...mods] = rest.split('+'); const def = byName(gun);
    const att = { optic: mods.find((m) => ['reddot', 'holo', 'acog'].includes(m)) ?? 'iron', muzzle: mods.includes('sup') ? 'suppressor' : 'none', under: mods.includes('grip') ? 'grip' : mods.includes('laser') ? 'laser' : 'none', ammo: 'standard' };
    const camo = mods.find((m) => m.startsWith('camo:'))?.slice(5) ?? 'none';
    let scene, cam, vmRef = null;
    if (state.startsWith('tp')) {
      scene = new THREE.Scene(); scene.background = new THREE.Color('#7d8690'); scene.environment = env; scene.environmentIntensity = 0.5; const sun = new THREE.DirectionalLight('#fff', 2.2); sun.position.set(2, 3, 2); scene.add(sun);
      const team = mods.includes('red') ? 1 : 0; const s = new SoldierView(team); scene.add(s.root); const run = state.includes('run'), back = state.includes('back');
      const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: mods.includes('up') ? 0.5 : mods.includes('down') ? -0.5 : 0, vx: 0, vz: run ? -6 : back ? 3 : 0, crouch: state.includes('crouch'), sprint: run, slide: false, ads: state.includes('ads'), alive: true, weapon: def.id, camo, reloading: false };
      for (let k = 0; k < 40; k++) s.update(pose, 1 / 60);
      if (state.includes('dead')) { pose.alive = false; for (let k = 0; k < 90; k++) s.update(pose, 1 / 60); }
      cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 50); const d = mods.includes('far') ? 9 : 4.2; const an = mods.includes('l') ? -0.9 : mods.includes('b') ? 2.6 : 0.7; cam.position.set(Math.sin(an) * d, 1.5, -Math.cos(an) * d); cam.lookAt(0, 0.95, 0);
      scene.add(new THREE.Mesh(new THREE.CircleGeometry(3, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#66655f' })));
    } else {
      const vm = new ViewModel(mods.includes('red') ? 1 : 0); vmRef = vm; vm.resize(W / H); vm.scene.environment = env; vm.scene.environmentIntensity = 0.45; vm.scene.background = new THREE.Color('#8d9499'); vm.setWeapon(def, att, camo);
      const s = { adsT: 0, speed: 0, sprint: false, grounded: true, crouch: false, slide: false, reload: -1, swap: 0, melee: -1, cooking: false, lookDX: 0, lookDY: 0 };
      if (state === 'ads') s.adsT = 0.84; if (state === 'adsf') s.adsT = 0.84; if (state === 'sprint') { s.sprint = true; s.speed = 6; }
      if (/^[re][\d.]+$/.test(state)) { s.reload = +state.slice(1); s.empty = state[0] === 'e'; } if (state.startsWith('knife')) s.melee = +state.slice(5); if (state === 'nade') s.cooking = true;
      if (s.adsT) s.adsT = 0.845;
      for (let k = 0; k < 60; k++) vm.update(1 / 60, s);
      if (s.adsT) { vm.update(1e-5, { ...s, adsT: 1 }); vm.holder.visible = vm.arms.visible = true; }
      if (/^(adsf|f)/.test(state)) { vm.fire(); const t = +(state.replace(/^\D+/, '') || 0.02); for (let k = 0; k < Math.round(t / 0.005); k++) vm.update(0.005, s.adsT ? { ...s, adsT: 1 } : s); }
      scene = vm.scene; cam = vm.camera;
      if (['side', 'left', 'top'].includes(state) || mods.includes('side') || mods.includes('left') || mods.includes('top')) { const v = ['side', 'left', 'top'].find((x) => state === x || mods.includes(x)); cam = new THREE.PerspectiveCamera(34, W / H, 0.01, 10); const c = new THREE.Vector3(0, -0.12, -0.3); cam.position.copy(c).add(v === 'side' ? new THREE.Vector3(1.1, 0.12, 0.1) : v === 'left' ? new THREE.Vector3(-1.1, 0.1, 0) : new THREE.Vector3(0, 1.2, 0.05)); cam.lookAt(c); }
    }
    const orb = mods.find((m) => /^o-?\d/.test(m));
    if (orb && vmRef) {
      // Orbit the grip (or the fore-end with +fore): o<azimuth>_<elevation>; 0 = from behind, 90 = from the right.
      const [az, el] = orb.slice(1).split('_').map((v) => (+v * Math.PI) / 180);
      const c = vmRef.kick.localToWorld(mods.includes('fore') ? vmRef.build.sock.fore.clone() : new THREE.Vector3(0, -0.03, 0));
      cam = new THREE.PerspectiveCamera(26, W / H, 0.01, 10); const d = mods.includes('wide') ? 1.1 : 0.62;
      cam.position.set(c.x + Math.sin(az) * Math.cos(el) * d, c.y + Math.sin(el) * d, c.z + Math.cos(az) * Math.cos(el) * d); cam.lookAt(c);
      const k = new THREE.DirectionalLight('#fff', 1.6); k.position.copy(cam.position); k.target.position.copy(c); scene.add(k, k.target);
    }
    if (mods.includes('zoom')) { cam = cam.clone(); cam.setViewOffset(W, H, W * 0.28, H * 0.5, W * 0.5, H * 0.5); }
    r.render(scene, cam);
    ctx.drawImage(r.domElement, (i % cols) * W, Math.floor(i / cols) * H, W, H); ctx.font = '14px monospace'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeText(it, (i % cols) * W + 6, Math.floor(i / cols) * H + 16); ctx.fillText(it, (i % cols) * W + 6, Math.floor(i / cols) * H + 16);
  });
  return sheet.toDataURL('image/jpeg', 0.88);
}, spec, +cols, +cell).catch((e) => (console.log('FAILED', e.message), null));
if (data) writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
await browser.close();
