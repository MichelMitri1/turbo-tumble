// What a frame costs, at the normal 60 a second: node tools/crumple-perf-test.mjs [query name=... pairs]
// Prints script time, graphics card time (its own timer), missed frames, draw calls and memory at 1920×1080.
// (Chrome's no-frame-limit flags slow the headless page down, so they are no use here.)
import puppeteer from 'puppeteer-core';
const PORT = process.env.PORT ?? 5199, W = Number(process.env.W ?? 1920), H = Number(process.env.H ?? 1080);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCENES = {
  'race, 8 cars': (g, q) => { g.settings.quality = q; g.applySettings(); g.settings.circuit = 'handling'; g.settings.rivals = 7; g.settings.laps = 3; g.begin('race'); },
  'split, 4 cars': (g, q) => { g.settings.quality = q; g.applySettings(); g.settings.circuit = 'handling'; g.settings.rivals = 2; g.screens.seats = ['keys', 'pad0']; g.begin('split'); },
...Object.fromEntries(['proving', 'pinecrest', 'redmesa', 'portcalder', 'costabrisa', 'skarvik'].map((m) => [`${m} + 6 traffic`, `(g, q) => { g.settings.quality = q; g.applySettings(); g.settings.map = '${m}'; g.settings.traffic = 6; g.begin('free'); }`])),
};
const pick = process.argv[2] ? Object.keys(SCENES).filter((k) => k.includes(process.argv[2])) : Object.keys(SCENES);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-webgl-developer-extensions', '--enable-privileged-webgl-extension', '--enable-precise-memory-info', '--js-flags=--expose-gc'], defaultViewport: { width: W, height: H } });
setTimeout(() => process.exit(2), 170000);
for (const q of (process.env.Q ?? 'low,medium,high').split(',')) for (const name of pick) {
  const p = await b.newPage();
  await p.goto(`http://localhost:${PORT}/crumple-zone/`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__cz?.screens.open === 'menu', { timeout: 30000 });
  await p.evaluate(`(${SCENES[name]})(window.__cz, ${JSON.stringify(q)})`);
  await p.waitForFunction(() => window.__cz.playing && (!window.__cz.race || window.__cz.race.phase === 'green'), { timeout: 60000 });
  await sleep(5000);
  const r = await p.evaluate(async () => {
    const g = window.__cz, R = g.renderer, gl = R.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), t = [], ph = [], js = [], gpu = [], open = [];
    // Script time: everything the page's own frame callback does.
    const raf = window.requestAnimationFrame.bind(window);
    let q = null;
    window.requestAnimationFrame = (f) => raf((n) => {
      const a = performance.now();
      if (ext) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
      f(n);
      if (ext) { gl.endQuery(ext.TIME_ELAPSED_EXT); open.push(q); }
      js.push(performance.now() - a);
    });
    await new Promise((z) => setTimeout(z, 300));
    let last = performance.now(); js.length = 0;
    for (let i = 0; i < 420; i++) {
      await new Promise((z) => raf(z));
      const n = performance.now(); t.push(n - last); last = n; ph.push(g.physics.stepMs);
      while (open.length && gl.getQueryParameter(open[0], gl.QUERY_RESULT_AVAILABLE)) gpu.push(gl.getQueryParameter(open.shift(), gl.QUERY_RESULT) / 1e6);
    }
    window.requestAnimationFrame = raf;
    const late = t.filter((x) => x > 25).length;
    window.gc?.();
    const i = R.info, avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length), top = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length * 0.99)] ?? 0;
    return { ms: avg(t), late, n: t.length, js: avg(js), jsTop: top(js), gpu: gpu.length ? avg(gpu) : -1, gpuTop: top(gpu), ph: avg(ph), calls: i.render.calls, tris: i.render.triangles / 1e6, heap: performance.memory.usedJSHeapSize / 1e6, tex: i.memory.textures, ratio: R.getPixelRatio() };
  });
  console.log(`${q.padEnd(7)} ${name.padEnd(22)} ${(1000 / r.ms).toFixed(1)} fps, ${r.late} of ${r.n} frames late; script ${r.js.toFixed(1)} ms (99 %: ${r.jsTop.toFixed(1)}, physics ${r.ph.toFixed(1)}), graphics ${r.gpu < 0 ? 'n/a' : `${r.gpu.toFixed(1)} ms (99 %: ${r.gpuTop.toFixed(1)})`}, ${r.calls} calls, ${r.tris.toFixed(2)} M triangles, ${r.heap.toFixed(0)} MB heap, ${r.tex} textures, scale ×${r.ratio.toFixed(2)}`);
  await p.close();
}
await b.close();
process.exit(0);
