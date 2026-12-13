import './dead.css';
import QRCode from 'qrcode';
import { DwNet, errText } from './net';
import { music, onTalking, prepareLines, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { LINE, answerLine, floorLine, nameLines, qLine } from './voice-lines';
import { BULB_COLORS, avatarHtml, bulbs, cardHtml, cupSvg, esc, hostSvg, logoHtml, money, wheelSvg } from './art';
import { DW_MAX_BOTS, DW_MAX_PLAYERS, DwMsg, FLOOR_INFO, TRACK, sliceAt, wheelAngle, type DwPlayer, type DwState, type Floor } from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: hosts the room and runs the show. Mister Stitches sits in the corner (or takes
 * centre stage for announcements) and talks through the narrator; the questions, the Back Room
 * games and the final race down the hallway are all drawn here. Everyone plays on their phones.
 */
const app = document.getElementById('app')!;
const net = new DwNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let joinUrl = '';
let qr = '';
let qrCode = '';
let qrPending = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;
let clockTotal = 20000;

document.querySelector('.backdrop')!.innerHTML = `<div class="tent"></div><div class="vignette"></div><div class="grain"></div><div class="scan"></div>`;

app.innerHTML = `<div class="dw-screen"><div class="stage" id="stage">
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
  <div class="hostbox" id="hostbox">${hostSvg()}<div class="bubble" id="bubble"></div></div>
  <div class="tray" id="tray"></div>
</div></div>
<div class="corner">
  <button id="b-mute" title="Sound">🔊</button>
  <button id="b-voice" title="Host voice">🗣️</button>
  <button id="b-skip" title="Skip ahead (host)">⏭</button>
  <button id="b-fs" title="Full screen"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
</div>`;
const stage = document.getElementById('stage')!;
const top = document.getElementById('top')!;
const scene = document.getElementById('scene')!;
const tray = document.getElementById('tray')!;
const hostbox = document.getElementById('hostbox')!;
const bubble = document.getElementById('bubble')!;

function fit(): void {
  const s = Math.min(innerWidth / 1600, innerHeight / 900);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
addEventListener('resize', fit);
fit();

const bMute = document.getElementById('b-mute')!;
const bVoice = document.getElementById('b-voice')!;
const corner = () => {
  bMute.classList.toggle('off', isMuted());
  bMute.textContent = isMuted() ? '🔇' : '🔊';
  bVoice.classList.toggle('off', !narratorOn());
};
bMute.onclick = () => { unlockAudio(); setMuted(!isMuted()); corner(); };
bVoice.onclick = () => { setNarrator(!narratorOn()); corner(); };
document.getElementById('b-skip')!.onclick = () => net.send(DwMsg.Skip);
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());
corner();

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

onTalking((on) => hostbox.classList.toggle('talk', on));
// His eyes wander.
setInterval(() => {
  const p = hostbox.querySelector<SVGGElement>('.pupil');
  if (p) p.style.transform = `translate(${(Math.random() * 8 - 4).toFixed(1)}px, ${(Math.random() * 4 - 2).toFixed(1)}px)`;
}, 1700);

/** Mister Stitches says something: caption in his bubble, voice through the narrator. */
async function speak(text: string, g = gen): Promise<void> {
  if (g !== gen) return;
  bubble.textContent = text;
  bubble.classList.add('on');
  await say(text);
  if (g === gen) await wait(narratorOn() && !isMuted() ? 250 : Math.min(4000, 900 + text.length * 35));
}
function quiet(): void {
  bubble.classList.remove('on');
}

// ------------------------------------------------------------------ landing / connect

function landing(err = ''): void {
  sceneKey = '';
  gen++;
  music(null);
  top.innerHTML = '';
  tray.innerHTML = '';
  stage.dataset.phase = 'landing';
  quiet();
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="center landing"><div>
    ${logoHtml('big')}
    <p>A trivia show in a shut-down carnival. Answer wrong and it’s off to the Back Room. The dead keep playing… and in the race for the exit, they can steal your body. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn red" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a game on this screen</button>
      <a class="btn ghost" href="/dead-wrong/play/">Just play on this device</a>
    </div>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
  </div></div>`;
  document.getElementById('go-host')!.onclick = () => start(() => net.create({ role: 'screen' }));
  const w = document.getElementById('go-watch');
  if (w) w.onclick = () => start(() => net.join(watch, { role: 'screen' }));
}

async function start(connect: () => Promise<void>): Promise<void> {
  unlockAudio();
  startVoice();
  scene.innerHTML = `<div class="center">${logoHtml('big flicker')}</div>`;
  try {
    [joinUrl] = await Promise.all([resolveJoinUrl(), connect()]);
    if (net.state) render(net.state, null, true);
    sfx.sting();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');

async function resolveJoinUrl(): Promise<string> {
  const path = '/dead-wrong/play/';
  const pub = await publicJoinBase();
  if (pub) return pub + path;
  if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return location.origin + path;
  if (import.meta.env.DEV) {
    try {
      const r = (await (await fetch('/__lan')).json()) as { ips?: string[] };
      if (r.ips?.[0]) return `http://${r.ips[0]}:${location.port}${path}`;
    } catch { /* not the dev server */ }
  }
  const h = await net.health();
  if (h?.lan?.[0]) return `http://${h.lan[0]}:${h.port ?? location.port}${path}`;
  return location.origin + path;
}

// ------------------------------------------------------------------ render

const pl = (s: DwState, id: string | undefined): DwPlayer | undefined => s.players.find((p) => p.id === id);
const nm = (s: DwState, id: string | undefined) => esc(pl(s, id)?.name ?? '?');
const av = (s: DwState, id: string | undefined, cls = '') => avatarHtml(pl(s, id), cls);

async function generateQr(code: string): Promise<void> {
  qrPending = code;
  try {
    const qrSvg = await QRCode.toString(`${joinUrl}?code=${encodeURIComponent(code)}`, {
      type: 'svg', margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' },
    });
    if (net.state?.code !== code) return;
    qr = `data:image/svg+xml,${encodeURIComponent(qrSvg)}`;
    qrCode = code;
    render(net.state, null, true);
  } catch (e) {
    toast(errText(e));
  } finally {
    if (qrPending === code) qrPending = '';
  }
}

function render(s: DwState, prev: DwState | null, force = false): void {
  if (!joinUrl) return;
  if (qrCode !== s.code) {
    if (s.code && qrPending !== s.code) void generateQr(s.code);
    return;
  }
  const key = `${s.phase}|${s.qNum}|${s.final?.round ?? ''}`;
  stage.dataset.phase = s.phase;
  if (key !== sceneKey || force) {
    sceneKey = key;
    gen++;
    quiet();
    clockTotal = Math.max(1000, net.remaining());
    lastTick = -1;
    build(s, prev);
  } else update(s, prev);
  renderTop(s);
  renderTray(s);
  const mood: Mood | null = s.phase === 'lobby' || s.phase === 'intro' || s.phase === 'podium' ? 'waltz'
    : s.phase === 'question' || s.phase === 'reveal' ? 'tense'
    : s.phase.startsWith('floor') ? 'back' : 'chase';
  music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  prepareNames(s);
}

const voicedNames = new Set<string>();
function prepareNames(s: DwState): void {
  for (const p of s.players) if (!voicedNames.has(p.name)) { voicedNames.add(p.name); prepareLines(nameLines(p.name)); }
}

function renderTop(s: DwState): void {
  if (s.phase === 'lobby') return void (top.innerHTML = '');
  const where = s.phase === 'podium' ? 'The end'
    : s.phase.startsWith('final') ? `The Escape${s.final ? ` · Round ${s.final.round}` : ''}`
    : s.phase.startsWith('floor') ? 'The Back Room'
    : s.qNum ? `Question ${s.qNum} of ${s.qTotal}` : 'Welcome';
  const k = `${where}|${s.code}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml('small')}<span class="where">${esc(where)}</span><span class="spacer"></span><span class="code">Join <b>${esc(s.code)}</b></span>`;
}

function renderTray(s: DwState): void {
  if (s.phase === 'lobby' || s.phase === 'podium') return void (tray.innerHTML = '');
  const victims = s.phase.startsWith('floor') ? s.floor?.victims ?? [] : [];
  const k = JSON.stringify([s.players.map((p) => [p.id, p.cash, p.done, p.connected, p.alive, p.hauntedBy.length, p.pos]), victims, s.phase]);
  if (tray.dataset.k === k) return;
  tray.dataset.k = k;
  const showDone = s.phase === 'question' || s.phase === 'finalQ' || s.phase === 'floor';
  tray.innerHTML = s.players.map((p) => `<div class="chip ${victims.includes(p.id) ? 'victim' : ''} ${showDone && p.done ? 'done' : ''} ${!p.connected && !p.bot ? 'away' : ''} ${p.alive ? '' : 'dead'}" data-id="${p.id}">
    ${avatarHtml(p)}<div><b>${esc(p.name)}</b><small>${money(p.cash)}</small></div>${p.hauntedBy.length && s.phase === 'question' ? `<span class="haunt" title="Haunted">👻</span>` : ''}</div>`).join('');
}

function clockHtml(): string {
  return `<div class="clock"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="#140b10" stroke="#e2b341" stroke-width="4"/>
    <circle id="arc" cx="50" cy="50" r="36" fill="none" stroke="#a81c2c" stroke-width="10" stroke-dasharray="226.2" stroke-dashoffset="0" transform="rotate(-90 50 50)"/>
    ${Array.from({ length: 12 }, (_, i) => `<path d="M50 9v6" stroke="#efe2c8" stroke-width="2.5" transform="rotate(${i * 30} 50 50)"/>`).join('')}</svg><b id="tleft"></b></div>`;
}

function frame(): void {
  requestAnimationFrame(frame);
  const s = net.state;
  if (!s) return;
  const left = net.remaining();
  const arc = document.getElementById('arc');
  if (arc) arc.setAttribute('stroke-dashoffset', String(226.2 * (1 - Math.min(1, left / clockTotal))));
  const t = document.getElementById('tleft');
  const sec = Math.ceil(left / 1000);
  if (t) t.textContent = s.deadline ? String(sec) : '';
  if ((s.phase === 'question' || s.phase === 'finalQ' || s.phase === 'floor') && sec !== lastTick && sec <= 5 && sec > 0) { lastTick = sec; sfx.tick(sec <= 3); }
  const f = s.floor;
  if (!f || s.phase !== 'floor') return;
  const now = net.serverNow();
  if (f.k === 'wheel') {
    const sp = scene.querySelector<SVGGElement>('.spinner');
    const a = wheelAngle(f.t0, f.speed, now);
    if (sp) sp.style.transform = `rotate(${a * 360}deg)`;
    const sl = sliceAt(a, f.slices.length);
    if (sl !== wheelSlice) { wheelSlice = sl; sfx.click(); }
  }
  if (f.k === 'lights') {
    const k = Math.floor((now - f.showAt) / f.step);
    const on = k >= 0 && k < f.seq.length && (now - f.showAt) % f.step < f.step * 0.7 ? f.seq[k]! : -1;
    const id = on >= 0 ? `${k}` : '';
    if (id !== litKey) {
      litKey = id;
      scene.querySelectorAll<HTMLElement>('.bigbulb').forEach((b, i) => b.classList.toggle('lit', i === on));
      if (on >= 0) sfx.bulb(on);
    }
    const msg = document.getElementById('lights-msg');
    const txt = now < f.showAt ? 'Watch closely…' : k < f.seq.length ? `Flash ${Math.min(k + 1, f.seq.length)} of ${f.seq.length}` : 'Now tap them back on your phones!';
    if (msg && msg.textContent !== txt) msg.textContent = txt;
  }
  if (f.k === 'cards') {
    const r = Math.max(0, Math.min(2, Math.floor((now - f.roundAt) / f.roundMs)));
    scene.querySelectorAll<HTMLElement>('.cardrow .card').forEach((c, i) => c.classList.toggle('cur', i === r));
  }
  if (f.k === 'cups') {
    const msg = document.getElementById('cups-msg');
    const txt = now < f.switchAt ? (f.poisoners.length ? 'The survivors are slipping poison into the cups…' : 'Mister Stitches is mixing a little something…') : 'Drink up! Pick a cup on your phone.';
    if (msg && msg.textContent !== txt) msg.textContent = txt;
    if (now >= f.switchAt && !cupsSwitched) { cupsSwitched = true; sfx.sting(); }
  }
}
let wheelSlice = -1;
let litKey = '';
let cupsSwitched = false;
requestAnimationFrame(frame);

// ------------------------------------------------------------------ scenes

function build(s: DwState, prev: DwState | null): void {
  const g = gen;
  switch (s.phase) {
    case 'lobby': return lobby(s);
    case 'intro': {
      scene.innerHTML = `<div class="announce"><div class="marquee">${bulbs(30)}${logoHtml('big')}
        <ul class="rules"><li><b>Right answer</b> +${money(1000)}</li><li><b>Wrong answer</b> a trip to the Back Room</li><li><b>Dead?</b> Keep playing as a ghost. Haunt the living. Steal a body in the final escape.</li></ul></div></div>`;
      void speak(LINE.intro, g);
      return;
    }
    case 'question':
    case 'reveal': return question(s, g);
    case 'floorIntro': {
      const f = s.floor!;
      const info = FLOOR_INFO[f.k];
      scene.innerHTML = `<div class="announce backroom"><div class="curtain l"></div><div class="curtain r"></div><div class="marquee">${bulbs(30)}
        <div class="kicker">Welcome to the Back Room</div><div class="gamename"><span>${info.icon}</span>${esc(info.name)}</div><p class="grules">${esc(info.rules)}</p>
        <div class="visitors">${f.victims.map((id) => `<div class="vis">${av(s, id)}<b>${nm(s, id)}</b></div>`).join('')}</div></div></div>`;
      sfx.sting();
      void (async () => {
        await wait(600);
        await speak(floorLine(f.k), g);
      })();
      return;
    }
    case 'floor': {
      wheelSlice = -1;
      litKey = '';
      cupsSwitched = false;
      scene.innerHTML = `<div class="floor fl-${s.floor!.k}"><div class="flhead"><span>${FLOOR_INFO[s.floor!.k].icon}</span>${esc(FLOOR_INFO[s.floor!.k].name)}${clockHtml()}</div><div class="flbody" id="flbody">${floorBody(s, s.floor!, false)}</div></div>`;
      return;
    }
    case 'floorResult': {
      const f = s.floor!;
      scene.innerHTML = `<div class="floor result fl-${f.k}"><div class="flhead"><span>${FLOOR_INFO[f.k].icon}</span>${esc(FLOOR_INFO[f.k].name)}</div><div class="flbody">${floorBody(s, f, true)}</div>
        <div class="fates">${f.victims.map((id, i) => `<div class="fate ${f.dead?.includes(id) ? 'died' : 'lived'}" style="--d:${i * 0.9 + 1.2}s">${av(s, id)}<b>${nm(s, id)}</b><em>${f.dead?.includes(id) ? 'DEAD' : 'SURVIVED'}</em></div>`).join('')}</div></div>`;
      void (async () => {
        for (let i = 0; i < f.victims.length; i++) {
          await wait(i === 0 ? 1200 : 300);
          if (g !== gen) return;
          const id = f.victims[i]!;
          const dead = f.dead?.includes(id);
          dead ? sfx.death() : sfx.survive();
          if (dead) setTimeout(() => g === gen && sfx.ghost(), 700);
          await speak(dead ? `${pl(s, id)?.name ?? ''}, you’re dead.` : `${pl(s, id)?.name ?? ''} survived.`, g);
        }
        if (f.dead?.length && s.players.filter((p) => !p.alive).length === f.dead.length && s.qNum < s.qTotal) await speak(LINE.ghosts, g);
      })();
      return;
    }
    case 'finalIntro': {
      scene.innerHTML = `<div class="final intro"><div class="ftitle">${bulbs(26)}<span>THE ESCAPE</span></div>${hallHtml(s, null)}<p class="frules">Pick every item that fits the category. Right picks move you forward, wrong picks cancel them out, and a perfect answer earns a bonus step. Only the living can walk out the door.</p></div>`;
      const allDead = prev && prev.players.every((p) => !p.alive);
      void (async () => {
        if (allDead) await speak(LINE.allDead, g);
        await speak(LINE.finalIntro, g);
      })();
      return;
    }
    case 'finalQ':
    case 'finalReveal': return finalScene(s, g);
    case 'podium': return podium(s, g);
  }
}

function update(s: DwState, prev: DwState | null): void {
  if (s.phase === 'lobby') return lobby(s);
  if (s.phase === 'floor' && s.floor) {
    const b = document.getElementById('flbody');
    const k = s.floor.k;
    // The wheel and bulbs animate themselves; everything else re-renders its status.
    if (b && k !== 'wheel' && k !== 'lights') b.innerHTML = floorBody(s, s.floor, false);
    else if (b) { const st = document.getElementById('fl-status'); if (st) st.innerHTML = statusList(s, s.floor); }
    if (prev?.floor && JSON.stringify(prev.floor) !== JSON.stringify(s.floor)) sfx.lock();
  }
  if ((s.phase === 'question' || s.phase === 'finalQ') && prev && s.players.filter((p) => p.done).length > prev.players.filter((p) => p.done).length) sfx.lock();
}

function lobby(s: DwState): void {
  const seats = Array.from({ length: DW_MAX_PLAYERS }, (_, i) => s.players[i]);
  const humans = s.players.filter((p) => !p.bot).length;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.name, p.avatar, p.vip, p.connected]), s.config]);
  if (scene.dataset.k === k && scene.querySelector('.lobby')) return;
  scene.dataset.k = k;
  scene.innerHTML = `<div class="lobby">
    <div class="joinbox marquee">${bulbs(28)}
      <div class="jl">Join on your phone at</div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="jrow"><img class="qr" src="${qr}" alt="Scan to join room ${esc(s.code)}"/><div><div class="jl">Room code</div><div class="bigcode">${esc(s.code)}</div></div></div>
    </div>
    <div class="seats">${seats.map((p, i) => p ? `<div class="seat in" style="--i:${i}">${avatarHtml(p)}<b>${esc(p.name)}</b>${p.vip ? '<span class="crown">👑</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</div>` : `<div class="seat empty"><span>?</span></div>`).join('')}</div>
    <div class="ctl">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Show</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short · 8</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long · 12</button></div>
      <button class="btn red" id="b-start" ${s.players.length ? '' : 'disabled'}>${s.players.length ? 'Start the show' : 'Waiting for players…'}</button>
    </div>
  </div>`;
  const cfg = (c: Partial<DwState['config']>) => net.send(DwMsg.Config, c);
  document.getElementById('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  document.getElementById('b-more')!.onclick = () => cfg({ bots: Math.min(DW_MAX_BOTS, DW_MAX_PLAYERS - humans, s.config.bots + 1) });
  document.getElementById('b-short')!.onclick = () => cfg({ length: 'short' });
  document.getElementById('b-long')!.onclick = () => cfg({ length: 'long' });
  document.getElementById('b-start')!.onclick = () => { unlockAudio(); net.send(DwMsg.Start); };
  if (!lobbyGreeted) { lobbyGreeted = true; void speak(LINE.lobby); }
}
let lobbyGreeted = false;

function question(s: DwState, g: number): void {
  const q = s.q!;
  const rev = s.phase === 'reveal';
  scene.innerHTML = `<div class="qwrap ${rev ? 'rev' : ''}">
    <div class="qhead"><span class="cat">${esc(q.cat)}</span>${rev ? '' : clockHtml()}</div>
    <div class="qcard marquee">${bulbs(26)}<p>${esc(q.text)}</p></div>
    <div class="opts">${q.opts.map((o, i) => {
      const who = rev ? s.players.filter((p) => q.picks?.[p.id] === i) : [];
      return `<div class="opt ${rev ? (i === q.correct ? 'right' : 'wrong') : ''}" style="--i:${i}"><b>${'ABCD'[i]}</b><span>${esc(o)}</span>${rev ? `<div class="who">${who.map((p) => avatarHtml(p, 'mini')).join('')}</div>` : ''}</div>`;
    }).join('')}</div>
    ${rev ? `<div class="silent">${s.players.filter((p) => q.picks?.[p.id] === undefined).map((p) => `<span>${avatarHtml(p, 'mini')} ${esc(p.name)} didn’t answer</span>`).join('')}</div>` : ''}
  </div>`;
  if (!rev) {
    sfx.flip();
    void (async () => {
      await speak(qLine(s.qNum, s.qTotal), g);
      await speak(q.text, g);
    })();
  } else {
    const losers = s.players.filter((p) => p.alive && q.picks?.[p.id] !== q.correct);
    void (async () => {
      await wait(700);
      if (g !== gen) return;
      losers.length ? sfx.wrong() : sfx.right();
      await speak(answerLine(q.opts[q.correct!]!), g);
      if (s.players.some((p) => q.picks?.[p.id] === q.correct)) sfx.cash();
      await speak(losers.length ? LINE.toBack : LINE.allRight, g);
    })();
  }
}

function statusList(s: DwState, f: Floor): string {
  return f.victims.map((id) => {
    const p = pl(s, id);
    let tag = '';
    if (f.k === 'wheel') {
      const sl = f.stops[id] !== undefined ? f.slices[sliceAt(f.stops[id]!, f.slices.length)] : undefined;
      tag = !sl ? 'spinning…' : sl === 'dead' ? '☠ SKULL' : sl === 'cash' ? '$ +$500' : 'SAFE';
      if (sl === 'dead') return `<div class="st bad">${avatarHtml(p)}<b>${esc(p?.name ?? '?')}</b><em>${tag}</em></div>`;
    }
    if (f.k === 'lights') tag = f.failed.includes(id) ? 'SLIPPED' : (f.inputs[id]?.length ?? 0) >= f.seq.length ? 'DONE' : `${f.inputs[id]?.length ?? 0} / ${f.seq.length}`;
    return `<div class="st ${f.k === 'lights' && f.failed.includes(id) ? 'bad' : ''}">${avatarHtml(p)}<b>${esc(p?.name ?? '?')}</b><em>${tag}</em></div>`;
  }).join('');
}

function floorBody(s: DwState, f: Floor, done: boolean): string {
  switch (f.k) {
    case 'wheel': {
      const res = done ? `<div class="stlist">${f.victims.map((id) => {
        const sl = f.slices[sliceAt(f.stops[id] ?? 0, f.slices.length)];
        return `<div class="st ${sl === 'dead' ? 'bad' : ''}">${av(s, id)}<b>${nm(s, id)}</b><em>${sl === 'dead' ? '☠ SKULL' : sl === 'cash' ? '$ +$500' : 'SAFE'}</em></div>`;
      }).join('')}</div>` : `<div class="stlist" id="fl-status">${statusList(s, f)}</div>`;
      const last = done ? Math.max(...f.victims.map((id) => f.stops[id] ?? 0)) : 0;
      return `<div class="wheelwrap" ${done ? `style="--a:${last * 360}deg"` : ''}>${wheelSvg(f.slices)}</div>${res}`;
    }
    case 'maths':
      return `<div class="bars">${f.victims.map((id) => {
        const n = f.scores[id] ?? 0;
        return `<div class="bar ${done && n < f.need ? 'bad' : ''}">${av(s, id)}<b>${nm(s, id)}</b><div class="track"><i style="width:${Math.min(100, (n / f.need) * 100)}%"></i><span class="need" style="left:100%"></span></div><em>${n} / ${f.need}</em></div>`;
      }).join('')}</div><p class="hint">Get ${f.need} sums right before time runs out.</p>`;
    case 'lights':
      return `<div class="bulbrow">${BULB_COLORS.map((c) => `<div class="bigbulb" style="--c:${c}"></div>`).join('')}</div>
        ${done ? `<p class="hint">The order was ${f.seq.map((c) => `<i class="dot" style="background:${BULB_COLORS[c]}"></i>`).join('')}</p>` : `<p class="hint" id="lights-msg">Watch closely…</p>`}
        <div class="stlist" id="fl-status">${statusList(s, f)}</div>`;
    case 'jury': {
      const votes = (id: string) => Object.values(f.votes).filter((v) => v === id).length;
      const cast = Object.keys(f.votes).length;
      return `<div class="dock">${f.victims.map((id) => `<div class="defendant ${done && f.dead?.includes(id) ? 'bad' : ''}">${av(s, id)}<b>${nm(s, id)}</b>${done ? `<em>${votes(id)} vote${votes(id) === 1 ? '' : 's'}</em>` : '<em>on trial</em>'}</div>`).join('')}</div>
        <p class="hint">${done ? (f.victims.filter((id) => votes(id) === Math.max(...f.victims.map(votes))).length > 1 ? 'A tie! Mister Stitches flipped a coin.' : 'The jury has spoken.') : `${cast} of ${f.voters.length} votes in. Jury: vote on your phones. Defendants: plead your case out loud!`}</p>`;
    }
    case 'cups': {
      const pois = f.poisoned ?? [];
      return `<div class="cuprow">${Array.from({ length: f.cups }, (_, i) => `<div class="cupcell">${cupSvg(i, done && pois.includes(i))}<div class="drinkers">${f.victims.filter((id) => f.picks[id] === i).map((id) => av(s, id, 'mini')).join('')}</div></div>`).join('')}</div>
        <p class="hint" id="cups-msg">${done ? `Poisoned: cup ${pois.map((c) => c + 1).join(' and ')}` : ''}</p>`;
    }
    case 'cards': {
      const shown = done ? 4 : f.shown;
      return `<div class="cardrow">${f.cards.map((v, i) => cardHtml(i < shown ? v : null, i, i < shown ? 'up' : '')).join('')}</div>
        <div class="stlist">${f.victims.map((id) => {
          const gs = f.guesses[id] ?? [];
          const marks = gs.map((g, r) => (done || r + 1 < shown) && g ? ((g === 'hi') === (f.cards[r + 1]! > f.cards[r]!) ? '✓' : '✗') : g ? '•' : '·').join(' ');
          return `<div class="st">${av(s, id)}<b>${nm(s, id)}</b><em>${marks}</em></div>`;
        }).join('')}</div><p class="hint">Higher or lower? Two right out of three to live.</p>`;
    }
  }
}

function hallHtml(s: DwState, moves: Record<string, number> | null): string {
  const cells = Array.from({ length: TRACK }, (_, i) => `<div class="cell" style="--x:${i}"><span>${i}</span></div>`).join('');
  const byPos = new Map<number, number>();
  const tokens = s.players.map((p) => {
    const from = moves ? Math.max(0, p.pos - (moves[p.id] ?? 0)) : p.pos;
    const slot = Math.min(TRACK, from);
    const n = byPos.get(slot) ?? 0;
    byPos.set(slot, n + 1);
    return `<div class="token ${p.alive ? '' : 'ghost'}" data-id="${p.id}" style="--x:${Math.min(TRACK, from)};--y:${n}">${avatarHtml(p)}<b>${esc(p.name)}</b></div>`;
  }).join('');
  return `<div class="hall"><div class="floorboards">${cells}<div class="door" style="--x:${TRACK}"><span>EXIT</span></div></div>${tokens}</div>`;
}

/** Slide tokens to their real positions (stacking players who share a space). */
function settleTokens(s: DwState): void {
  const byPos = new Map<number, number>();
  for (const p of [...s.players].sort((a, b) => Number(b.alive) - Number(a.alive))) {
    const el = scene.querySelector<HTMLElement>(`.token[data-id="${p.id}"]`);
    if (!el) continue;
    const x = Math.min(TRACK, p.pos);
    const n = byPos.get(x) ?? 0;
    byPos.set(x, n + 1);
    el.style.setProperty('--x', String(x));
    el.style.setProperty('--y', String(n));
    el.classList.toggle('ghost', !p.alive);
    el.innerHTML = `${avatarHtml(p)}<b>${esc(p.name)}</b>`;
  }
}

function finalScene(s: DwState, g: number): void {
  const f = s.final!;
  const rev = s.phase === 'finalReveal';
  scene.innerHTML = `<div class="final">
    <div class="fq">${rev ? '' : clockHtml()}<div class="prompt">${esc(f.prompt)}</div>
      <div class="fopts">${f.opts.map((o, i) => `<div class="fopt ${rev ? (f.truth?.[i] ? 'yes' : 'no') : ''}" style="--i:${i}"><span>${esc(o)}</span>${rev ? `<div class="who">${s.players.filter((p) => f.picks?.[p.id]?.includes(i)).map((p) => avatarHtml(p, 'mini')).join('')}</div>` : ''}</div>`).join('')}</div>
    </div>
    ${hallHtml(s, rev ? f.moves ?? {} : null)}
    <div class="swaps" id="swaps"></div>
  </div>`;
  if (!rev) {
    if (s.players.length) requestAnimationFrame(() => settleTokens(s));
    void speak(f.prompt, g);
    return;
  }
  void (async () => {
    await speak(LINE.moved, g);
    if (g !== gen) return;
    settleTokens(s);
    if (Object.values(f.moves ?? {}).some((n) => n > 0)) sfx.step();
    await wait(1300);
    if (g !== gen || !f.swaps?.length) return;
    const box = document.getElementById('swaps')!;
    box.innerHTML = f.swaps.map(([gh, liv]) => `<div class="swap">👻 <b>${nm(s, gh)}</b> stole <b>${nm(s, liv)}</b>’s body!</div>`).join('');
    sfx.swap();
    await speak(LINE.swap, g);
  })();
}

function podium(s: DwState, g: number): void {
  const w = pl(s, s.winner);
  const escaped = !!w && w.alive && w.pos >= TRACK;
  const rest = [...s.players].filter((p) => p.id !== s.winner).sort((a, b) => b.pos - a.pos || b.cash - a.cash);
  scene.innerHTML = `<div class="podium">
    <div class="winner">${bulbs(30)}<div class="doorway"></div>${w ? avatarHtml(w, 'huge') : ''}<div class="wname">${esc(w?.name ?? 'Nobody')}</div><div class="wsub">${escaped ? 'ESCAPED THE FUNHOUSE' : 'got the furthest…'}</div><div class="wcash">${money(w?.cash ?? 0)}</div></div>
    <div class="left">${rest.map((p, i) => `<div class="row" style="--i:${i}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><em>${p.alive ? 'stuck inside' : 'haunts the halls'}</em><span>${money(p.cash)}</span></div>`).join('')}
      <div class="again"><button class="btn red" id="b-again">Play again</button></div></div>
  </div>`;
  document.getElementById('b-again')!.onclick = () => net.send(DwMsg.Again);
  sfx.escape();
  void (async () => {
    await wait(800);
    await speak(!w ? LINE.noWinner : escaped ? `${w.name} escaped! ${w.name} wins!` : `Nobody made it out. ${w.name} got the furthest.`, g);
  })();
}

landing();
