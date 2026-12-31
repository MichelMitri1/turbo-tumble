/**
 * Zero Hour foley: cuts CC0 Freesound recordings into one AAC sprite per sound bank.
 *
 *   node tools/zh-sfx.mjs fetch <work dir>   # download the previews listed below (polite, one at a time)
 *   node tools/zh-sfx.mjs build <work dir>   # → client/public/assets/fps/foley/{*.m4a, foley.json, CREDITS.md}
 *   … <work dir> tools/wf-sfx.mjs               # another game's list: exports BANKS, OUT and TITLE
 *
 * `<work dir>/db.json` (id → {title, user, mp3}) comes from tools/bw-sfx/search.py, which only returns
 * results Freesound lists under Creative Commons 0. A cut is [id, from, to] in seconds; a bare id is split
 * into takes at the silences.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SR = 44100;
/** bank → { cuts, lo/hi = take length, max = takes kept, gap = silence that ends a take, kbps } */
let BANKS = {
  // Weapon handling. The order inside each source (out → in → charge) follows its own title.
  magout: { cuts: [[674742, 0.18, 0.4], [256912, 0.54, 0.64], [815879, 0.02, 0.18], [725397, 0.35, 0.62]] },
  magin: { cuts: [[674742, 0.84, 1.22], [725397, 2.15, 2.7], [815879, 0.59, 0.88], [256912, 1.36, 1.56]] },
  charge: { cuts: [[674748, 4.9, 5.42], [815879, 1.36, 1.8], [263513, 3.46, 3.84], [725397, 4.12, 4.66]] },
  chargebig: { cuts: [[855599, 0.03, 0.74], [171631, 0.03, 0.3]] },
  pmagout: { cuts: [[854460, 3.51, 3.7], [854460, 6.71, 6.87]] },
  pmagin: { cuts: [[854460, 1.74, 2.08], [854460, 4.81, 4.96], [854460, 8.05, 8.24]] },
  slide: { cuts: [[674744, 0.11, 0.49], [674744, 1.87, 2.27], [674744, 3.9, 4.32], [442560, 0.93, 1.44]] },
  boltopen: { cuts: [[620928, 0.14, 0.52], [706404, 0.05, 0.32]] },
  boltclose: { cuts: [[620928, 1.0, 1.42], [706404, 0.64, 0.88]] },
  pump: { cuts: [[387190, 0.14, 0.55], [387190, 1.54, 1.87], [387190, 2.95, 3.42], [673320, 2.97, 3.42]] },
  shell: { cuts: [[500293, 0.02, 0.26], [882671, 0.06, 0.22], [882671, 0.78, 1.05], [882671, 1.55, 1.84]] },
  dry: { cuts: [725402, 674568], lo: 0.03, hi: 0.5, max: 3 },
  pin: { cuts: [[259553, 0.15, 0.24], [259553, 0.41, 0.63]] },
  casing: { cuts: [620929, 777923, 778028, 347604], lo: 0.05, hi: 1.2, max: 6 },
  cloth: { cuts: [494797, 658410, 850704], lo: 0.12, hi: 0.8, max: 8 },
  whoosh: { cuts: [389690, 471097, 475136], lo: 0.08, hi: 0.8, max: 5 },
  // Movement.
  stepHard: { cuts: [459964, 521590], lo: 0.05, hi: 0.5, max: 12 },
  stepSoft: { cuts: [353799, 389454, 813621, 352870], lo: 0.06, hi: 0.5, max: 12 },
  stepGravel: { cuts: [521588, 505831], lo: 0.06, hi: 0.55, max: 10 },
  stepMetal: { cuts: [698697, 463811, 834029], lo: 0.06, hi: 0.6, max: 10 },
  stepWood: { cuts: [543685, 426620], lo: 0.05, hi: 0.5, max: 12 },
  stepSnow: { cuts: [613849, 384423], lo: 0.08, hi: 0.7, max: 10 },
  fall: { cuts: [417994, 504626, 447922], lo: 0.15, hi: 1.6, max: 4 },
  // Bullets and blasts.
  whizz: { cuts: [[886465, 0.05, 0.4], [886465, 1.18, 1.6], [886465, 2.05, 2.56], [886465, 2.65, 3.14]] },
  ricochet: { cuts: [30932, 394187, 148827], lo: 0.15, hi: 2, max: 6 },
  hitDirt: { cuts: [789388, 319229, 319222], lo: 0.05, hi: 0.8, max: 6 },
  hitFlesh: { cuts: [423301], lo: 0.08, hi: 0.5, max: 7 },
  glass: { cuts: [861043, 560768, 778608], lo: 0.2, hi: 2, max: 3 },
  blast: { cuts: [516914, 165910, 500795, 563010], lo: 0.6, hi: 4.2, max: 4, gap: 0.9, kbps: 96 },
  blastFar: { cuts: [324277, 372086, 879283, 476225], lo: 0.8, hi: 5.5, max: 4, gap: 1.2 },
  jet: { cuts: [189446], lo: 2, hi: 9, max: 1, gap: 2 },
  heli: { cuts: [[148916, 2, 9]], loop: 0.6 },
};
const [cmd, work, list] = process.argv.slice(2);
let OUT = 'client/public/assets/fps/foley', TITLE = 'Zero Hour';
if (list) ({ BANKS, OUT, TITLE } = await import(pathToFileURL(resolve(list)).href));
if (!work || !['fetch', 'build'].includes(cmd)) throw new Error('usage: node tools/zh-sfx.mjs fetch|build <work dir>');
const db = JSON.parse(readFileSync(join(work, 'db.json'), 'utf8'));
const ids = [...new Set(Object.values(BANKS).flatMap((b) => b.cuts.map((c) => (Array.isArray(c) ? c[0] : c))))];
for (const d of ['dl', 'wav']) mkdirSync(join(work, d), { recursive: true });

if (cmd === 'fetch') {
  for (const id of ids) {
    const mp3 = join(work, 'dl', `${id}.mp3`);
    const wav = join(work, 'wav', `${id}.wav`);
    if (!existsSync(mp3)) {
      const r = await fetch(db[id].mp3, { headers: { 'User-Agent': 'curl/8' } });
      if (!r.ok) throw new Error(`${id}: HTTP ${r.status}`);
      writeFileSync(mp3, Buffer.from(await r.arrayBuffer()));
      await new Promise((s) => setTimeout(s, 400));
    }
    if (!existsSync(wav)) execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEI16@${SR}`, '-c', '1', mp3, wav]);
  }
  console.log(`${ids.length} recordings ready`);
  process.exit(0);
}

const cache = new Map();
function load(id) {
  if (cache.has(id)) return cache.get(id);
  const b = readFileSync(join(work, 'wav', `${id}.wav`));
  let p = 12;
  let data = null;
  while (p + 8 <= b.length) {
    const len = b.readUInt32LE(p + 4);
    if (b.toString('latin1', p, p + 4) === 'data') { data = b.subarray(p + 8, p + 8 + len); break; }
    p += 8 + len + (len & 1);
  }
  const x = new Float32Array(data.length >> 1);
  for (let i = 0; i < x.length; i++) x[i] = data.readInt16LE(i * 2) / 32768;
  cache.set(id, x);
  return x;
}
/** One take: trimmed, rumble-filtered, faded and peak-levelled. */
function take(x, s0, s1) {
  const y = x.slice(Math.max(0, Math.round(s0)), Math.min(x.length, Math.round(s1)));
  // 45 Hz high-pass: handling rumble and DC only.
  const a = Math.exp((-2 * Math.PI * 45) / SR);
  let px = 0, py = 0;
  for (let i = 0; i < y.length; i++) { const v = y[i]; py = a * (py + v - px); px = v; y[i] = py; }
  let pk = 0;
  for (const v of y) pk = Math.max(pk, Math.abs(v));
  if (pk < 0.004) return null;
  const fi = Math.round(SR * 0.003);
  const fo = Math.min(Math.round(SR * 0.05), y.length >> 1);
  for (let i = 0; i < y.length; i++) y[i] *= (0.89 / pk) * Math.min(1, i / fi) * Math.min(1, (y.length - 1 - i) / fo);
  let e = 0;
  for (const v of y) e += v * v;
  return { y, rms: Math.sqrt(e / y.length) };
}
function split(x, lo, hi, gap) {
  const n = Math.round(SR * 0.01);
  const m = Math.floor(x.length / n);
  const e = new Float32Array(m);
  for (let k = 0; k < m; k++) { let s = 0; for (let j = 0; j < n; j++) s += x[k * n + j] ** 2; e[k] = Math.sqrt(s / n); }
  const sorted = [...e].sort((a, b) => a - b);
  const th = Math.max(sorted[Math.floor(m * 0.99)] * 0.08, sorted[Math.floor(m * 0.1)] * 2.5, 0.002);
  const out = [];
  for (let i = 0; i < m; ) {
    if (e[i] < th) { i++; continue; }
    let j = i, last = i;
    while (j < m && j - last <= gap * 100) { if (e[j] >= th) last = j; j++; }
    const d = Math.min((last + 1 - i) * 0.01, hi >= 2 ? hi : Infinity);
    if (d >= lo && d <= hi) { const t = take(x, i * n - SR * 0.008, (i + d * 100) * n + SR * 0.05); if (t) out.push(t); }
    i = j;
  }
  return out;
}

const out = resolve(OUT);
mkdirSync(out, { recursive: true });
const index = {};
const credits = [];
let total = 0;
for (const [bank, def] of Object.entries(BANKS)) {
  const { cuts, lo = 0.03, hi = 1, max = 99, gap = 0.12, kbps = 72, loop = 0 } = def;
  const per = new Map();
  for (const c of cuts) {
    const id = Array.isArray(c) ? c[0] : c;
    let got = Array.isArray(c) ? [take(load(id), c[1] * SR, c[2] * SR)].filter(Boolean) : split(load(id), lo, hi, gap).sort((a, b) => b.rms - a.rms);
    if (loop && got[0]) {
      // Seamless loop: fold the tail over the head with an equal-power crossfade.
      const x = load(id).slice(Math.round(c[1] * SR), Math.round(c[2] * SR));
      const k = Math.round(loop * SR);
      const y = x.slice(0, x.length - k);
      for (let i = 0; i < k; i++) { const u = i / k; y[i] = x[i] * Math.sqrt(u) + x[x.length - k + i] * Math.sqrt(1 - u); }
      let pk = 0;
      for (const v of y) pk = Math.max(pk, Math.abs(v));
      for (let i = 0; i < y.length; i++) y[i] *= 0.8 / pk;
      got = [{ y, rms: 0.2 }];
    }
    if (!got.length) { console.log('  no takes', bank, id); continue; }
    per.set(id, [...(per.get(id) ?? []), ...got]);
  }
  // Round-robin so one long recording can't fill the bank.
  const pick = [];
  while (pick.length < max && [...per.values()].some((l) => l.length)) for (const l of per.values()) if (l.length && pick.length < max) pick.push(l.shift());
  for (const id of per.keys()) credits.push([bank, id]);
  const mid = pick.map((t) => t.rms).sort((a, b) => a - b)[pick.length >> 1];
  const pad = Math.round(SR * 0.06);
  const len = loop ? pick[0].y.length : pick.reduce((s, t) => s + t.y.length + pad, pad);
  const pcm = Buffer.alloc(44 + len * 2);
  pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + len * 2, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22);
  pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(len * 2, 40);
  let at = loop ? 0 : pad;
  index[bank] = pick.map((t) => {
    const g = loop ? 1 : Math.min(1.1, Math.max(0.45, mid / t.rms));
    for (let i = 0; i < t.y.length; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, t.y[i] * g)) * 32767), 44 + (at + i) * 2);
    const ent = [Number((at / SR).toFixed(4)), Number((t.y.length / SR).toFixed(4))];
    at += t.y.length + pad;
    return ent;
  });
  const wav = join(work, `_${bank}.wav`);
  const m4a = join(out, `${bank}.m4a`);
  writeFileSync(wav, pcm);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(kbps * 1000), wav, m4a]);
  total += statSync(m4a).size;
  console.log(bank.padEnd(11), String(pick.length).padStart(2), 'takes', (len / SR).toFixed(1) + 's', Math.round(statSync(m4a).size / 1024) + ' kB');
}
writeFileSync(join(out, 'foley.json'), JSON.stringify(index));
writeFileSync(join(out, 'CREDITS.md'), `# ${TITLE} foley sources\n\nEvery recording is Creative Commons 0 (public domain) on freesound.org, cut and levelled by \`tools/zh-sfx.mjs\`.\n\n${credits.map(([b, i]) => `- ${b}: “${db[i].title}” by ${db[i].user} — https://freesound.org/s/${i}/`).join('\n')}\n`);
console.log('total', Math.round(total / 1024), 'kB');
