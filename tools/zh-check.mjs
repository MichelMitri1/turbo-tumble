/**
 * Zero Hour in a real browser: fixed-viewpoint screenshots, gun poses, frame times and leak checks.
 *
 *   node tools/zh-check.mjs <what> <outDir>      what = maps | guns | perf | split | zombies | leak | audio | all
 *
 * Env: ZH_URL (default http://localhost:5199), ZH_MAPS / ZH_GUNS (comma lists), ZH_HEAD=1 shows the window.
 * Needs a dev client (`npx vite --port 5199` in client/). Same viewpoints every run, so two output
 * directories can be compared side by side.
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const what = process.argv[2] ?? 'all';
const out = process.argv[3] ?? 'smoke-out/zh/out';
const url = process.env.ZH_URL ?? 'http://localhost:5199';
mkdirSync(out, { recursive: true });
const MAPS = (process.env.ZH_MAPS ?? 'barrio,frostbite,culdesac,atomic,outpost,refinery,killhouse,crossroads,freight,farmstead,downtown,wreckage,manor,terminal').split(',');
const GUNS = (process.env.ZH_GUNS ?? 'm13,kr47,grau,raptor,viper,striker,fennec,carbine,holger,r725,origin,hdr,kar,ebr,x9,deagle,magnum,sawed').split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: !process.env.ZH_HEAD,
  protocolTimeout: 180000,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--mute-audio'],
  defaultViewport: { width: 1920, height: 1080 },
});
const errors = [];
async function page(profile, query = 'play') {
  const p = await browser.newPage();
  p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
  p.on('requestfailed', (r) => errors.push(`requestfailed ${r.url()} ${r.failure()?.errorText}`));
  await p.evaluateOnNewDocument((pr) => localStorage.setItem('zh:profile', JSON.stringify(pr)), profile);
  const t0 = Date.now();
  await p.goto(`${url}/zero-hour/?${query}`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__zh?.match?.views?.[0]?.input.enabled, { timeout: 120000 });
  p.loadMs = Date.now() - t0;
  return p;
}
const shot = (p, name) => p.screenshot({ path: join(out, `${name}.jpg`), type: 'jpeg', quality: 86 });
const NONE = { optic: 'iron', muzzle: 'none', under: 'none', ammo: 'standard' };
const cls = (primary, att = NONE, secondary = 'x9') => ({ name: 'T', primary, primaryAtt: att, secondary, perks: ['lightweight', 'hardline', 'quickfix'], lethal: 'frag', tactical: 'flash', streaks: ['uav', 'airstrike', 'heli'] });
const base = { name: 'Tester', cls: 0, classes: [cls('m13')], bots: 5, skill: 'regular', mode: 'tdm', split: 1 };
/** Freeze the sim (the renderer keeps running on demand) and hide the HUD. */
const freeze = (p, hud = false) =>
  p.evaluate((hud) => {
    const m = window.__zh.match;
    m.__frame ??= m.frame.bind(m);
    m.frame = () => {};
    m.views[0].box.style.visibility = hud ? '' : 'hidden';
  }, hud);
const unfreeze = (p) => p.evaluate(() => { const m = window.__zh.match; if (m.__frame) m.frame = m.__frame; });
/** Put the local player at a spot and draw one frame. */
const look = (p, x, y, z, yaw, pitch) =>
  p.evaluate(([x, y, z, yaw, pitch]) => {
    const m = window.__zh.match;
    const v = m.views[0];
    const me = m.me;
    Object.assign(me.m, { x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch, onGround: true });
    me.alive = true; me.hp = 100;
    m.session.prev?.set(me.id, [x, y, z]);
    v.yaw = yaw; v.pitch = pitch; v.recoilP = v.recoilY = 0; v.shake = 0; v.flinch = 0; v.eyeY = 1.62;
    m.render(0.016);
  }, [x, y, z, yaw, pitch]);

async function maps() {
  for (const map of MAPS) {
    const p = await page({ ...base, map, bots: 3 });
    await sleep(500);
    await freeze(p);
    const spots = await p.evaluate(() => {
      const g = window.__zh.match.session.game;
      const c = [g.map.spawns?.[0]?.[0], g.flags?.[1] ?? g.map.flags?.[1], g.map.spawns?.[1]?.[0]];
      return { half: g.map.half, spawns: JSON.parse(JSON.stringify(g.map.spawns ?? null)), flags: g.map.flags.map((f) => [f.x, f.y, f.z]) };
    });
    // Eye level at each flag, looking to the centre / next flag.
    const f = spots.flags;
    for (let i = 0; i < f.length; i++) {
      const [x, y, z] = f[i];
      const [tx, , tz] = f[(i + 1) % f.length];
      await look(p, x, y, z, Math.atan2(-(tx - x), -(tz - z)), 0.02);
      await shot(p, `map-${map}-${i}`);
    }
    // Overview from a corner.
    await p.evaluate(([hx, hz]) => {
      const m = window.__zh.match, c = m.views[0].camera;
      const r = m.renderer;
      c.position.set(hx * 1.05, Math.max(hx, hz) * 0.85, hz * 1.05); c.lookAt(0, 0, 0); c.fov = 55; c.updateProjectionMatrix();
      r.clear(); r.render(m.scene, c);
    }, spots.half);
    await shot(p, `map-${map}-top`);
    await p.close();
    console.log('map', map, p.loadMs, 'ms load');
  }
}

async function guns() {
  const p = await page({ ...base, map: process.env.ZH_MAP ?? 'outpost', bots: 1 });
  await sleep(500);
  await freeze(p);
  const [x, y, z, yaw] = await p.evaluate(() => { const f = window.__zh.match.session.game.map.flags; return [f[1].x + 3, f[1].y, f[1].z, Math.atan2(-(f[2].x - f[1].x - 3), -(f[2].z - f[1].z))]; });
  await look(p, x, y, z, yaw, 0.02);
  for (const id of GUNS) {
    await p.evaluate(async (id) => {
      const m = window.__zh.match;
      const W = (await import('/src/fps/sim/weapons.ts')).WEAPON[id];
      const me = m.me;
      const w = me.weapons[me.cur];
      w.def = W; w.att = { optic: 'iron', muzzle: 'none', under: 'none', ammo: 'standard' }; w.ammo = W.mag;
      m.__pose = (o) => {
        const v = m.views[0];
        m.renderView(v, 0.016);
        for (let i = 0; i < 40; i++) v.vm.update(0.03, { adsT: 0, speed: 0, sprint: false, grounded: true, crouch: false, slide: false, reload: -1, swap: 0, melee: -1, cooking: false, lookDX: 0, lookDY: 0, ...o });
        const own = m.bodies.get(v.id); if (own) own.root.visible = false;
        const r = m.renderer; r.clear(); r.render(m.scene, v.camera); r.clearDepth(); r.render(v.vm.scene, v.vm.camera);
      };
    }, id);
    const poses = { hip: {}, ads: { adsT: 1 }, reload: { reload: 0.4 } };
    if (process.env.ZH_SPRINT) poses.sprint = { sprint: true, speed: 6 };
    for (const [n, o] of Object.entries(poses)) {
      await p.evaluate((o) => window.__zh.match.__pose(o), o);
      await shot(p, `gun-${id}-${n}`);
    }
  }
  await p.close();
}

async function perf() {
  const rows = [];
  const cases = [
    ['culdesac 9v9', { ...base, map: 'culdesac', bots: 9, skill: 'hardened' }],
    ['outpost 9v9', { ...base, map: 'outpost', bots: 9, skill: 'hardened' }],
    ['terminal 9v9', { ...base, map: 'terminal', bots: 9, skill: 'hardened' }],
    ['downtown split4 6v6', { ...base, map: 'downtown', bots: 6, split: 4 }],
  ];
  for (const [name, prof] of cases) {
    if (process.env.ZH_CASE && !name.includes(process.env.ZH_CASE)) continue;
    const p = await page(prof);
    await sleep(3000);
    const r = await p.evaluate(async () => {
      const m = window.__zh.match;
      const me = m.me;
      const f = m.frame.bind(m);
      const cpu = [];
      const info = m.renderer.info;
      info.autoReset = false; // count every pass of the frame (shadows, view model, each split view)
      let calls = 0, tris = 0;
      const gl = m.renderer.getContext();
      const px = new Uint8Array(4);
      m.frame = (dt) => {
        me.hp = 100; m.views[0].yaw += dt * 0.6;
        const t = performance.now(); f(dt);
        const c = performance.now() - t;
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for the GPU
        cpu.push([c, performance.now() - t]);
        calls = Math.max(calls, info.render.calls); tris = Math.max(tris, info.render.triangles); info.reset();
      };
      await new Promise((r) => setTimeout(r, 12000));
      m.frame = f;
      const q = (a, k) => a[Math.min(a.length - 1, Math.floor(a.length * k))];
      const s = (i) => cpu.map((x) => x[i]).sort((a, b) => a - b);
      const c = s(0), t = s(1), i = m.renderer.info;
      return { frames: cpu.length, cpu50: q(c, 0.5), cpu99: q(c, 0.99), full50: q(t, 0.5), full95: q(t, 0.95), full99: q(t, 0.99), max: t.at(-1), calls, tris, geos: i.memory.geometries, texs: i.memory.textures, programs: i.programs.length };
    });
    rows.push({ name, loadMs: p.loadMs, ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +(+v).toFixed(2)])) });
    console.log(JSON.stringify(rows.at(-1)));
    await p.close();
  }
  writeFileSync(join(out, `perf${process.env.ZH_CASE ? `-${process.env.ZH_CASE}` : ''}.json`), JSON.stringify(rows, null, 1));
}

/** Local split screen: 2, 3 and 4 players on one page; every view has its own soldier, camera and HUD. */
async function split() {
  for (const n of [2, 3, 4]) {
    const p = await page({ ...base, map: 'crossroads', bots: 4, split: n });
    await sleep(6000);
    const r = await p.evaluate(() => { const m = window.__zh.match; return m.views.map((v) => { const s = m.session.game.soldier(v.id); return [v.id, s.team, s.alive, Math.round(v.w), Math.round(v.h), s.weapons[0].def.id]; }); });
    console.log('split', n, JSON.stringify(r));
    await shot(p, `split-${n}`);
    await p.close();
  }
}

/** Zombies: starts, rounds advance, the horde closes in. */
async function zombies() {
  const p = await page({ ...base }, 'zombies');
  await sleep(14000);
  const r = await p.evaluate(() => { const g = window.__zh.match.session.game; return { round: g.horde.round, zombies: g.horde.zombies?.length ?? g.horde.zs?.length, points: g.soldiers[0].zm?.points, weapon: g.soldiers[0].weapons[0].def.id, hp: g.soldiers[0].hp }; });
  console.log('zombies', JSON.stringify(r));
  await shot(p, 'zombies');
  await p.close();
}

/** Start and leave a match over and over: GPU objects, scene nodes and JS heap must level off. */
async function leak() {
  const p = await page({ ...base, map: 'killhouse', bots: 4 });
  const cdp = await p.createCDPSession();
  const rows = [];
  for (let i = 0; i < 6; i++) {
    await sleep(2500);
    await p.evaluate(() => document.querySelector('#p-leave').click());
    await sleep(600);
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize / 1e6;
    const mem = await p.evaluate(() => window.__zhMem);
    rows.push({ i, heapMB: +heap.toFixed(1), ...mem });
    await p.evaluate(() => { document.querySelector('#e-again').click(); });
    await p.waitForFunction(() => window.__zh.match?.views?.[0]?.input.enabled, { timeout: 60000 });
    await p.evaluate(() => { const i = window.__zh.match.renderer.info; window.__zhMem = { geos: i.memory.geometries, texs: i.memory.textures, programs: i.programs.length }; });
  }
  console.log(rows.map((r) => JSON.stringify(r)).join('\n'));
  await p.close();
}

/** Every sound method through a meter: nothing silent, nothing clipping, all banks loaded. */
async function audio() {
  const p = await page({ ...base, map: 'killhouse', bots: 1 });
  await freeze(p);
  const r = await p.evaluate(async (guns) => {
    const a = window.__zh.audio;
    a.unlock();
    const c = a.ctx;
    await c.resume();
    await new Promise((r) => setTimeout(r, 1500));
    const an = c.createAnalyser();
    an.fftSize = 2048;
    a.master.connect(an);
    const buf = new Float32Array(2048);
    const spec = new Float32Array(1024);
    const measure = async (fn, ms) => {
      await new Promise((r) => setTimeout(r, 250));
      let pk = 0, e = 0, n = 0, cen = 0, w = 0;
      fn();
      const t = performance.now();
      while (performance.now() - t < ms) {
        an.getFloatTimeDomainData(buf);
        for (const v of buf) { pk = Math.max(pk, Math.abs(v)); e += v * v; n++; }
        an.getFloatFrequencyData(spec);
        for (let i = 1; i < 1024; i++) { const m = 10 ** (spec[i] / 20); if (m > 1e-4) { cen += m * i; w += m; } }
        await new Promise((r) => setTimeout(r, 12));
      }
      return [+pk.toFixed(2), +Math.sqrt(e / n).toFixed(3), Math.round(((cen / (w || 1)) * c.sampleRate) / 2048)];
    };
    const W = (await import('/src/fps/sim/weapons.ts')).WEAPON;
    const o = { banks: a.foley.size, state: c.state, rows: {} };
    for (const g of guns) o.rows[`own ${g}`] = await measure(() => a.shot(g, W[g].cls, false, 0, 0), 450);
    const D = (pan, muffle) => ({ pan, muffle });
    const T = {
      'shot 20 m clear': () => a.shot('m13', 'ar', false, 20, D(0.5, 0)), 'shot 20 m behind wall': () => a.shot('m13', 'ar', false, 20, D(0.5, 0.62)), 'own suppressed': () => a.shot('m13', 'ar', true, 0, 0),
      'step enemy 5 m': () => a.footstep(5, D(0, 0), 'hard'), 'step enemy 15 m': () => a.footstep(15, D(0, 0), 'hard'), 'step own': () => a.footstep(1.5, 0, 'hard'), 'step metal': () => a.footstep(3, 0, 'metal'), 'step wood': () => a.footstep(3, 0, 'wood'), 'step snow': () => a.footstep(3, 0, 'snow'), 'step soft': () => a.footstep(3, 0, 'soft'),
      reload: () => a.reload('ar', 1.2, {}), 'reload pump': () => a.reload('shotgun', 1.2, { kind: 'pump' }), bolt: () => a.bolt(0.75), empty: () => a.empty(), casing: () => a.casing('hard', false, 0),
      'hit metal': () => a.impact('metal', 4), 'hit dust': () => a.impact('dust', 4), 'hit wood': () => a.impact('wood', 4), 'hit flesh': () => a.impact('flesh', 4), whizz: () => a.whizz(0.5), knife: () => a.knife(true), pin: () => a.grenadePin(), fall: () => a.fall(4),
      'blast 4 m': () => a.explosion(4), 'blast 25 m': () => a.explosion(25), 'blast 60 m': () => a.explosion(60), jet: () => a.jet(20), glass: () => a.molotov(5),
    };
    for (const [k, f] of Object.entries(T)) o.rows[k] = await measure(f, 900);
    return o;
  }, GUNS);
  console.log('banks', r.banks, r.state);
  console.log('sound: peak rms centroid(Hz)');
  for (const [k, v] of Object.entries(r.rows)) console.log(k.padEnd(24), v.join('  '), v[0] === 0 ? '  <-- SILENT' : v[0] > 1.4 ? '  <-- HOT' : '');
  await p.close();
}

const run = { maps, guns, perf, split, zombies, leak, audio };
for (const k of what === 'all' ? Object.keys(run) : what.split(',')) await run[k]();
await browser.close();
console.log(errors.length ? `ERRORS (${errors.length}):\n${[...new Set(errors)].slice(0, 20).join('\n')}` : 'no console errors');
process.exit(errors.length ? 1 : 0);
