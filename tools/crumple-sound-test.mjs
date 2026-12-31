// Records what the game would play while a real physics car is driven through a script, faster than
// real time: node tools/crumple-sound-test.mjs <out dir> [car...]      (needs the dev server; PORT=5199)
// 0-2 s idle, 2-11 full throttle, 11-13 lift, 13-15 locked brakes, 15-19 power slide, 20 s 70 km/h into a wall.
import { writeFileSync, mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const [out, ...ids] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const port = process.env.PORT ?? 5199;
const cars = ids.length ? ids : ['aurelia', 'meridian', 'kestrel', 'vantor', 'ridgeback', 'atlas', 'porter'];
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--autoplay-policy=no-user-gesture-required'] });
const killer = setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 170000);
let failed = false;
await Promise.all(cars.map(async (id) => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { failed = true; console.log(id, 'pageerror', e.message); });
  await page.goto(`http://localhost:${port}/assets/crumple/sfx/foley.json`);
  const r = await page.evaluate(async (id, inside) => {
    const I = (p) => import(`/src/crumple/${p}.ts`);
    const [{ Audio }, { Heightfield }, { Statics }, { PhysicsWorld }, { Vehicle }, { buildStructure }, { procShape }, { CARS }] = await Promise.all(['audio', 'sim/heightfield', 'sim/statics', 'sim/world', 'sim/vehicle', 'sim/structure', 'sim/shape', 'sim/specs'].map(I));
    const hf = new Heightfield(1500, 4);
    hf.surf.fill(4);
    const statics = new Statics();
    statics.addBox(300, 1.5, -40, 30, 3, 2, 0, 0, 0, 'box', 0, 6);
    statics.finalize();
    const spec = CARS.find((s) => s.id === id);
    const world = new PhysicsWorld(hf, statics);
    const v = new Vehicle(spec, buildStructure(spec, procShape(spec.shape)));
    v.place(0, 0.02, 0, 0);
    world.add(v);
    for (let i = 0; i < 60; i++) world.step(1 / 60);
    const SECS = 24, SR = 44100;
    const ctx = new OfflineAudioContext(2, SECS * SR, SR);
    const a = new Audio();
    a.start(ctx);
    a.mute(false);
    for (let i = 0; i < 400 && !a.ready(spec.engine.sound); i++) await new Promise((r) => setTimeout(r, 25));
    if (!a.ready(spec.engine.sound)) throw new Error('sounds did not load');
    const log = [];
    let crashed = false, cost = 0, frames = 0;
    const frame = (t) => {
      const c = v.ctl;
      c.throttle = c.brake = c.steer = 0;
      if (t >= 2 && t < 11) c.throttle = 1;
      if (t >= 13 && t < 15) { v.abs = false; c.brake = 1; }
      if (t >= 15 && t < 19) { v.tcs = v.esc = v.steerAssist = false; c.throttle = t < 17.5 ? 1 : 0.6; c.steer = 1; }
      if (t >= 20 && !crashed) { crashed = true; v.repair?.(); v.place(300, 0.02, -8, 0); v.launch(70 / 3.6); }
      world.step(1 / 60);
      const f = v.frame;
      const t0 = performance.now();
      a.update([{ v, x: f.ox - f.fx * 6, y: f.oy + 2, z: f.oz - f.fz * 6, rx: f.rx, rz: f.rz, inside }], [{ v, x: f.ox, y: f.oy, z: f.oz }]);
      cost += performance.now() - t0;
      frames++;
      log.push([+t.toFixed(3), Math.round(v.rpm), v.gear, +(v.speed * 3.6).toFixed(1), Math.round(v.crashEnergy), +Math.max(...v.wheels.map((w) => w.slip)).toFixed(2)]);
      v.crashEnergy = 0;
    };
    // An uneven frame rate on purpose: 60 fps with every ninth frame late.
    for (let i = 1, t = 0.02; t < SECS - 0.05; i++, t += i % 9 ? 1 / 60 : 1 / 30) {
      const at = t;
      ctx.suspend(at).then(() => { frame(at); ctx.resume(); });
    }
    const buf = await ctx.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    const pcm = new Int16Array(L.length * 2);
    let peak = 0;
    for (let i = 0; i < L.length; i++) {
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      pcm[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767;
      pcm[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
    }
    const b = new Uint8Array(pcm.buffer);
    let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return { pcm: btoa(s), log, peak, cost: cost / frames };
  }, id, !!process.env.INSIDE).catch((e) => { failed = true; console.log(id, e.message); return null; });
  if (!r) return;
  const pcm = Buffer.from(r.pcm, 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(`${out}/${id}.wav`, Buffer.concat([h, pcm]));
  writeFileSync(`${out}/${id}.json`, JSON.stringify(r.log));
  console.log(`${id}: peak ${r.peak.toFixed(2)}, ${r.cost.toFixed(3)} ms of script a frame`);
}));
clearTimeout(killer);
await browser.close();
process.exit(failed ? 1 : 0);
