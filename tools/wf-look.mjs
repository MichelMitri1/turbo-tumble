/**
 * Windfall: photographs buildings and rooms. `node tools/wf-look.mjs <outDir> <spot>...` (runs side by side)
 *   out:plan[:n[:turn]]   the n-th building of that plan from outside, `turn` quarter turns round from its front corner
 *   in:plan[:n[:room]]    one of its lit rooms, from a corner
 *   tp:plan[:n[:room]]    the same room as a player sees it, over the shoulder
 * With WF_PERF=1 it times each spot instead, at 1080p with the frame cap off (run that alone).
 *   at:name:x,z,yaw,pitch[,height above ground[,fov]]
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const [out, ...spots] = process.argv.slice(2), url = process.env.WF_URL ?? 'http://localhost:5198';
mkdirSync(out, { recursive: true });
const perf = !!process.env.WF_PERF;
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, protocolTimeout: 30000, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--window-size=1920,1080', ...(perf ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])], defaultViewport: perf ? { width: 1920, height: 1080 } : { width: 1280, height: 720 } });
const errors = [], limit = setTimeout(() => { console.log('TIMED OUT', errors.slice(0, 4)); void b.close().finally(() => process.exit(1)); }, 55000);
const p = await b.newPage();
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => (m.type() === 'error' || /shader|THREE/i.test(m.text())) && errors.push(m.text().slice(0, 1500)));
try {
  await p.goto(`${url}/windfall/?solo=1077`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__wf?.match || /Could not/.test(document.querySelector('.wf-load')?.textContent ?? ''), { timeout: 26000 });
  await p.addStyleTag({ content: '.wf-hud, .wf-hud * { visibility: hidden !important }' });
  for (const s of spots) {
    const info = await p.evaluate((s) => {
      const m = window.__wf.match, w = m.session.game.world, isl = w.island, q = m.me, [k, plan, ...a] = s.split(':');
      const stand = (x, z, y) => Object.assign(q, { mode: 'ground', x, z, y, vx: 0, vy: 0, vz: 0, hp: 100 });
      for (const o of m.session.game.players) if (o !== q) o.mode = 'out';
      if (k === 'at') { const [x, z, yaw, pitch, up = 1.7, fov = 74] = a[0].split(',').map(Number), y = w.support(x, z, 400); stand(x + Math.sin(yaw) * 4, z + Math.cos(yaw) * 4, w.support(x + Math.sin(yaw) * 4, z + Math.cos(yaw) * 4, 400)); m.pose = [x, y + up, z, yaw, pitch, fov]; return [x, y, z]; }
      const hs = isl.homes.filter((h) => h.plan === plan); if (!hs.length) return null;
      const h = hs[Number(a[0] ?? 0) % hs.length];
      if (k === 'out') {
        const face = [Math.PI, 0, -Math.PI / 2, Math.PI / 2][h.door] + 0.62 + (Number(a[1] ?? 0) * Math.PI) / 2, r = Math.hypot(h.w, h.d) * 0.5 + 9 + (h.style === 'city' ? 7 : 0), up = 4.2;
        const x = h.x + Math.sin(face) * r, z = h.z + Math.cos(face) * r, y = Math.max(w.support(x, z, h.base + 3), h.base) + up;
        stand(x + Math.sin(face) * 5, z + Math.cos(face) * 5, w.support(x + Math.sin(face) * 5, z + Math.cos(face) * 5, 400)); m.pose = [x, y, z, face, -0.02, 74]; return [h.x, h.z, h.style, hs.length];
      }
      const ls = isl.lamps.filter((l) => Math.abs(l.x - h.x) < h.w / 2 && Math.abs(l.z - h.z) < h.d / 2), l = ls[Number(a[1] ?? 0) % ls.length]; if (!l) return 'no lamps';
      if (k === 'tp') { m.pose = null; const w0 = isl.homes.length; void w0; let at = null; for (let i = 0; i < 80 && !at; i++) { const a = i * 2.4, r = Math.sqrt(i / 80) * Math.min(l.x1 - l.x0, l.z1 - l.z0) * 0.5, x = l.x + Math.cos(a) * r, z = l.z + Math.sin(a) * r, y = w.support(x, z, l.y0 + 0.2); if (Math.abs(y - l.y0) < 0.3 && !w.blocker(x, z, y)) at = [x, z, y]; } if (!at) return 'no room to stand'; stand(...at); q.items = [{ k: 'gun', id: 'drover', g: 2, mag: 30 }, null, null, null, null]; m.input.slot = 1; m.input.pitch = -0.1; let far = -1; for (let a = 0; a < 6.28; a += 0.4) { const t = w.ray(at[0], at[2] + 1.5, at[1], -Math.sin(a), 0, -Math.cos(a), 30, false).t; if (t > far && t < 12) { far = t; m.input.yaw = a; } } return [h.x, h.z, h.style, hs.length, 'rooms', ls.length]; }
      let best = null; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const x = i ? l.x1 - 0.55 : l.x0 + 0.55, z = j ? l.z1 - 0.55 : l.z0 + 0.55, y = l.y0 + 1.75, dx = (l.x0 + l.x1) / 2 - x, dz = (l.z0 + l.z1) / 2 - z, d = Math.hypot(dx, dz) || 1, t = w.ray(x, y, z, dx / d, 0, dz / d, 30, false).t; if (!best || t > best[0]) best = [t, x, y, z, Math.atan2(-dx, -dz)]; }
      stand(h.x, h.z, w.support(h.x, h.z, 400)); m.pose = [best[1], best[2], best[3], best[4], -0.2, 88]; return [h.x, h.z, h.style, hs.length, 'rooms', ls.length];
    }, s);
    await new Promise((r) => setTimeout(r, 900));
    if (perf) { console.log(s, JSON.stringify(await p.evaluate(() => new Promise((r) => { let n = 0, cpu = 0, gpu = 0; const t0 = performance.now(), i = window.__wf.post.stats, m = window.__wf.match, v = m.view, go = v.update, dr = v.render, gl = window.__wf.renderer.getContext(), px = new Uint8Array(4); window.__wf.post.scale = 1; window.__wf.post.hold = 1e9; v.update = (...a) => { const t = performance.now(); go.apply(v, a); cpu += performance.now() - t; }; v.render = (...a) => { const t = performance.now(); dr.apply(v, a); cpu += performance.now() - t; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gpu += performance.now() - t; };
      const f = () => { if (++n < 90) requestAnimationFrame(f); else { delete v.update; delete v.render; r({ wholeMs: +((performance.now() - t0) / n).toFixed(1), cpuMs: +(cpu / n).toFixed(1), withGpuMs: +(gpu / n).toFixed(1), calls: i.calls, tris: +(i.tris / 1e6).toFixed(2), scale: i.scale }); } }; requestAnimationFrame(f); })))); continue; }
    const name = s.split(':').slice(s.startsWith('at') ? 1 : 0, s.startsWith('at') ? 2 : 4).join('-');
    await p.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 86 });
    if (process.env.WF_SAY || !info || typeof info === 'string') console.log(s, JSON.stringify(info));
  }
} catch (e) { console.log('failed', e.message); }
if (errors.length) console.log('errors', errors.length, errors.slice(0, 3).join('\n'));
clearTimeout(limit);
setTimeout(() => { b.process()?.kill('SIGKILL'); process.exit(0); }, 2000);
await b.close(); process.exit(0);
