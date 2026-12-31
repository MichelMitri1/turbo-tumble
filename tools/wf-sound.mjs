/**
 * Measures Windfall's sounds, since a test cannot listen: plays every cue into a buffer in a real browser and reports loudness as the
 * ear weighs it (K-weighted, loudest 200 ms), peak, length and brightness, then draws them so odd ones stand out.
 *   node tools/wf-sound.mjs <outDir> [cue cue …]      WF_URL (default http://localhost:5198)
 */
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const out = process.argv[2] ?? 'smoke-out/wf-sound', only = process.argv.slice(3), url = process.env.WF_URL ?? 'http://localhost:5198';
mkdirSync(out, { recursive: true });
const CUES = ['swing', 'chop', 'brick', 'metal', 'build', 'break', 'hit', 'head', 'ward', 'hurt', 'pick', 'latch', 'rattle', 'lid', 'land', 'fell', 'drink', 'boom', 'horn', 'win', 'lose', 'reload', 'reloaded', 'plan', 'chalk', 'saw', 'toss', 'open', 'shut', 'whistle', 'puff', 'gull', 'sheep', 'hen', 'thud', 'jump', 'leaves', 'BUSY'];
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--mute-audio'] });
setTimeout(() => { console.log('TIMED OUT'); process.exit(1); }, 60000).unref();
const p = await b.newPage();
await p.goto(`${url}/windfall/`, { waitUntil: 'networkidle2' });
const rows = await p.evaluate(async (cues) => {
  const { Sound } = await import('/src/windfall/audio.ts'), Real = window.AudioContext, SR = 48000, rows = [], hush = new Map(), get = window.fetch;
  window.fetch = (u) => { if (!hush.has(u)) hush.set(u, get(u).then((r) => r.arrayBuffer())); return hush.get(u).then((a) => new Response(a.slice(0))); };
  const weigh = async (buf) => {
    const c = new OfflineAudioContext(1, buf.length, SR), s = c.createBufferSource(), hi = c.createBiquadFilter(), hp = c.createBiquadFilter();
    s.buffer = buf; hi.type = 'highshelf'; hi.frequency.value = 1500; hi.gain.value = 4; hp.type = 'highpass'; hp.frequency.value = 60; hp.Q.value = 0.5;
    s.connect(hi).connect(hp).connect(c.destination); s.start(); return (await c.startRendering()).getChannelData(0);
  };
  for (const cue of cues) {
    const runs = [];
    for (let k = 0; k < 6; k++) {
      let c; window.AudioContext = function () { return (c = new OfflineAudioContext(2, SR * 2.8, SR)); };
      const s = new Sound(); s.unlock(); window.AudioContext = Real;
      for (let i = 0; i < 200 && s.ready.length < 41; i++) await new Promise((r) => setTimeout(r, 10));
      // Play into a context that is already running, as the game does: at its very first instant the start of a sound is lost.
      void c.suspend(0.2).then(() => { if (cue === 'BUSY') for (const q of ['boom', 'fell', 'break', 'hurt', 'metal', 'build', 'head', 'lid']) s.play(q, 2, 0); else s.play(cue, 2, 0); void c.resume(); });
      const all0 = await c.startRendering(), from = Math.floor(SR * 0.2), buf = new AudioBuffer({ length: all0.length - from, numberOfChannels: 1, sampleRate: SR }); buf.copyToChannel(all0.getChannelData(0).subarray(from), 0);
      const x = await weigh(buf), n = SR * 0.01, e = [];
      let peak = 0; for (const v of buf.getChannelData(0)) peak = Math.max(peak, Math.abs(v));
      for (let i = 0; i + n <= x.length; i += n) { let q = 0; for (let j = 0; j < n; j++) q += x[i + j] ** 2; e.push(q / n); }
      let loud = 0; for (let i = 0; i + 20 <= e.length; i++) { let q = 0; for (let j = 0; j < 20; j++) q += e[i + j]; loud = Math.max(loud, q / 20); }
      const top = Math.max(...e), last = e.findLastIndex((v) => v > top * 0.002);
      let up = 0, all = 0; for (let i = 1; i < x.length; i++) { up += (x[i] - x[i - 1]) ** 2; all += x[i] ** 2; }
      runs.push({ db: 10 * Math.log10(loud + 1e-9), peak, len: last * 0.01, hz: (SR / (2 * Math.PI)) * Math.sqrt(up / (all + 1e-12)), wave: k ? null : Array.from({ length: 1300 }, (_, i) => { let m = 0; for (let j = 0; j < 96; j++) m = Math.max(m, Math.abs(buf.getChannelData(0)[i * 96 + j] ?? 0)); return m; }), n: s.ready.length });
    }
    const mid = (f) => runs.map(f).sort((a, b) => a - b)[2];
    rows.push({ cue, db: mid((r) => r.db), spread: Math.max(...runs.map((r) => r.db)) - Math.min(...runs.map((r) => r.db)), peak: Math.max(...runs.map((r) => r.peak)), len: mid((r) => r.len), hz: mid((r) => r.hz), wave: runs[0].wave, banks: runs[0].n });
  }
  return rows;
}, only.length ? only : CUES);
await b.close();
console.log('cue        loud dB  varies  peak  length  brightness');
for (const r of rows) console.log(`${r.cue.padEnd(10)} ${r.db.toFixed(1).padStart(6)}  ${r.spread.toFixed(1).padStart(5)}  ${r.peak.toFixed(2)}  ${r.len.toFixed(2)} s  ${Math.round(r.hz)} Hz${r.peak > 0.98 ? '  CLIPS' : ''}`);
console.log('banks loaded', rows[0].banks);
const odd = rows.filter((r) => r.db < -42 || r.db > (r.cue === 'BUSY' ? -6 : -14) || r.spread > 8 || r.peak > 0.98);
console.log(odd.length ? `FAIL out of line: ${odd.map((r) => r.cue).join(', ')}` : 'ok   every cue is loud enough, none clips, takes are even');
const H = 46, W = 1500, svg = rows.map((r, i) => `<text x="8" y="${i * H + 28}" font-size="17" fill="#f3e3bf">${r.cue} ${r.db.toFixed(0)}</text><path d="${r.wave.map((v, k) => `M${150 + k} ${i * H + 23 - Math.max(0.5, v * 21)}V${i * H + 23 + Math.max(0.5, v * 21)}`).join('')}" stroke="${['saw', 'open', 'shut', 'toss', 'chalk'].includes(r.cue) ? '#e8a53a' : '#3fa7a3'}"/>`).join('');
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${rows.length * H}"><rect width="100%" height="100%" fill="#12282c"/>${svg}</svg>`)).jpeg({ quality: 88 }).toFile(join(out, 'sounds.jpg'));
