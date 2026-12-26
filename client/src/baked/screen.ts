import './baked.css';
import QRCode from 'qrcode';
import { HbNet, errText } from './net';
import { music, onTalking, prepareLines, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { LINE, nameLines } from './voice-lines';
import { avatarHtml, esc, hostSvg, logoHtml, thermoHtml, timerHtml } from './art';
import { sketchSvg } from './sketch';
import { HB_MAX_BOTS, HB_MAX_PLAYERS, HB_MIN_PLAYERS, HbMsg, REACTIONS, money, type HbInvention, type HbPlayer, type HbState } from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: the Expo of Tomorrow's main stage. Mister Moolah hosts from the corner; pitches play
 * on a projector screen, slide by slide; funding fills a thermometer per invention.
 */
const app = document.getElementById('app')!;
const net = new HbNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let joinUrl = '';
let qr = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;
let clockTotal = 20000;

document.querySelector('.backdrop')!.innerHTML = `<div class="sky"></div><div class="stars"></div><div class="tower"></div><div class="floor"></div><div class="grain"></div>`;

app.innerHTML = `<div class="hb-screen"><div class="stage" id="stage">
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
  <div class="hostbox" id="hostbox">${hostSvg()}<div class="bubble" id="bubble"></div></div>
  <div class="tray" id="tray"></div>
  <div class="reacts" id="reacts"></div>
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
const reacts = document.getElementById('reacts')!;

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
document.getElementById('b-skip')!.onclick = () => net.send(HbMsg.Skip);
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
setInterval(() => { hostbox.classList.add('blink'); setTimeout(() => hostbox.classList.remove('blink'), 160); }, 3900);

async function speak(text: string, g = gen, caption = true): Promise<void> {
  if (g !== gen) return;
  if (caption) { bubble.textContent = text; bubble.classList.add('on'); }
  await say(text);
  if (g === gen) await wait(narratorOn() && !isMuted() ? 200 : Math.min(3500, 800 + text.length * 32));
}
const quiet = () => bubble.classList.remove('on');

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
    <p>An inventors’ pitch night. Write everyday problems, solve somebody else’s with a napkin sketch, then pitch it to the room while they invest. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn gold" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host an expo on this screen</button>
      <a class="btn ghost" href="/half-baked/play/">Just play on this device</a>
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
  scene.innerHTML = `<div class="center">${logoHtml('big')}</div>`;
  try {
    [joinUrl] = await Promise.all([resolveJoinUrl(), connect()]);
    qr = await QRCode.toDataURL(`${joinUrl}?code=${net.state?.code ?? net.room?.roomId ?? ''}`, { margin: 1, width: 300, color: { dark: '#173a40', light: '#fdf6e3' } });
    if (net.state) render(net.state, null, true);
    sfx.whoosh();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');
net.onArt = (id) => {
  for (const el of document.querySelectorAll<HTMLElement>(`[data-art="${id}"]`)) el.innerHTML = sketchSvg(net.art.get(id), { animate: el.dataset.anim === '1', secs: 5 });
};
net.onReact = (p, k) => {
  const s = net.state;
  if (!s || s.phase !== 'pitch') return;
  const who = pl(s, p);
  const el = document.createElement('div');
  el.className = 'react';
  el.style.left = `${10 + Math.random() * 80}%`;
  el.innerHTML = `<span class="e">${REACTIONS[k] ?? '💡'}</span>${who ? avatarHtml(who, 'mini') : ''}`;
  reacts.appendChild(el);
  sfx.pop();
  setTimeout(() => el.remove(), 2600);
};

async function resolveJoinUrl(): Promise<string> {
  const path = '/half-baked/play/';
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

const pl = (s: HbState, id: string | undefined): HbPlayer | undefined => s.players.find((p) => p.id === id);
const nm = (s: HbState, id: string | undefined) => esc(pl(s, id)?.name ?? '?');
const roundName = (s: HbState) => (s.final ? 'The Grand Finale' : `Round ${s.round}`);

function render(s: HbState, prev: HbState | null, force = false): void {
  if (!joinUrl) return;
  const key = `${s.phase}|${s.round}|${s.pitch ? `${s.pitch.idx}|${s.pitch.slide}|${s.pitch.host}` : ''}`;
  stage.dataset.phase = s.phase;
  if (key !== sceneKey || force) {
    const samePitch = !!(prev?.pitch && s.pitch && prev.pitch.inv === s.pitch.inv);
    sceneKey = key;
    gen++;
    if (!samePitch) quiet();
    clockTotal = Math.max(1000, net.remaining());
    lastTick = -1;
    build(s, prev);
  } else update(s, prev);
  renderTop(s);
  renderTray(s);
  const mood: Mood | null = ['lobby', 'intro', 'scores', 'podium', 'roundIntro', 'funding'].includes(s.phase) ? 'lounge'
    : ['problems', 'choose', 'finalPick', 'draw', 'invest'].includes(s.phase) ? 'workshop'
    : s.phase === 'pitch' ? 'keynote' : null;
  music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  prepareNames(s);
}

const voiced = new Set<string>();
function prepareNames(s: HbState): void {
  for (const p of s.players) if (!voiced.has(p.name)) { voiced.add(p.name); prepareLines(nameLines(p.name)); }
}

function renderTop(s: HbState): void {
  if (s.phase === 'lobby') return void (top.innerHTML = '');
  const where = s.phase === 'podium' ? 'Closing bell'
    : s.phase === 'intro' ? 'Welcome to the Expo'
    : s.phase === 'scores' ? 'The balance sheet'
    : s.phase === 'problems' ? `${roundName(s)} · Problems`
    : s.phase === 'choose' ? `${roundName(s)} · Pick a problem`
    : s.phase === 'finalPick' ? 'The Grand Finale · The problem'
    : s.phase === 'draw' ? `${roundName(s)} · The drawing board`
    : s.phase === 'pitch' && s.pitch ? `${roundName(s)} · Pitch ${s.pitch.idx + 1} of ${s.pitch.total}`
    : s.phase === 'invest' ? `${roundName(s)} · Investing`
    : s.phase === 'funding' ? `${roundName(s)} · Funding`
    : roundName(s);
  const k = `${where}|${s.code}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml('small')}<span class="where">${esc(where)}</span><span class="spacer"></span><span class="code">Join <b>${esc(s.code)}</b></span>`;
}

function renderTray(s: HbState): void {
  if (s.phase === 'lobby' || s.phase === 'podium' || s.phase === 'scores') return void (tray.innerHTML = '');
  const k = JSON.stringify([s.players.map((p) => [p.id, p.score, p.done, p.connected, p.wrote]), s.pitch?.presenter, s.phase]);
  if (tray.dataset.k === k) return;
  tray.dataset.k = k;
  const showDone = ['problems', 'choose', 'draw', 'invest', 'finalPick'].includes(s.phase);
  tray.innerHTML = s.players.map((p) => {
    const sub = s.phase === 'problems' ? `${'✎'.repeat(Math.min(p.wrote, s.problemsEach))}${'·'.repeat(Math.max(0, s.problemsEach - p.wrote))}` : money(p.score);
    return `<div class="chip ${s.pitch?.presenter === p.id ? 'hot' : ''} ${showDone && p.done ? 'done' : ''} ${!p.connected && !p.bot ? 'away' : ''}">${avatarHtml(p)}<div><b>${esc(p.name)}</b><small>${sub}</small></div></div>`;
  }).join('');
}

function frame(): void {
  requestAnimationFrame(frame);
  const s = net.state;
  if (!s) return;
  const left = net.remaining();
  const arc = document.getElementById('arc');
  if (arc) arc.setAttribute('stroke-dashoffset', String(188.5 * (1 - Math.min(1, left / clockTotal))));
  const t = document.getElementById('tleft');
  const sec = Math.ceil(left / 1000);
  if (t) t.textContent = s.deadline ? String(sec) : '';
  if (['problems', 'choose', 'finalPick', 'draw', 'invest'].includes(s.phase) && sec !== lastTick && sec <= 5 && sec > 0) { lastTick = sec; sfx.tick(sec <= 3); }
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ scenes

function napkin(inv: HbInvention | undefined, anim = false, cls = ''): string {
  const d = inv ? net.art.get(inv.id) : undefined;
  return `<div class="napkin ${cls}" data-art="${inv?.id ?? ''}" data-anim="${anim ? 1 : 0}">${d ? sketchSvg(d, { animate: anim, secs: 5 }) : ''}</div>`;
}

function build(s: HbState, prev: HbState | null): void {
  const g = gen;
  switch (s.phase) {
    case 'lobby': return lobby(s);
    case 'intro':
      scene.innerHTML = `<div class="announce"><div class="panel">${logoHtml('big')}
        <ol class="steps"><li><b>Problems</b> Finish sentences with everyday annoyances.</li><li><b>Invent</b> Solve somebody else’s on a napkin. Name it, sell it.</li><li><b>Pitch</b> Present it slide by slide. The room invests.</li></ol></div></div>`;
      void speak(LINE.intro, g);
      return;
    case 'roundIntro': {
      const rules = s.final
        ? `Everyone solves <b>one problem</b>, chosen by the inventor in last place. Chips are worth ${s.chips.map(money).join(' / ')}.`
        : `Write ${s.problemsEach} problems, solve one of somebody else’s, pitch it. Chips: ${s.chips.map(money).join(' / ')}. Funding goal ${money(s.goal)}.`;
      scene.innerHTML = `<div class="announce"><div class="panel roundcard"><small>${s.final ? 'Last call' : `Round ${s.round} of ${s.rounds}`}</small><h1>${s.final ? 'The Grand Finale' : s.round === 1 ? 'Opening Day' : 'Double Stakes'}</h1><p>${rules}</p>
        <div class="stakes"><div><small>Goal</small><b>${money(s.goal)}</b></div><div><small>Inventor bonus</small><b>+${money(s.bonus)}</b></div><div><small>Backers of a hit</small><b>+ their chip</b></div></div></div></div>`;
      sfx.whoosh();
      void speak(s.final ? LINE.round3 : s.round === 1 ? LINE.round1 : LINE.round2, g);
      return;
    }
    case 'problems':
      scene.innerHTML = `<div class="workshop"><div class="panel room"><h2>The Problem Box</h2><p>Finish ${s.problemsEach === 1 ? 'the sentence' : `${s.problemsEach} sentences`} on your phone with an everyday problem that needs an invention.</p>${timerHtml()}</div><div class="desks" id="desks">${desks(s)}</div></div>`;
      void speak(LINE.problems, g);
      return;
    case 'choose':
      scene.innerHTML = `<div class="workshop"><div class="panel room"><h2>Pick a problem</h2><p>Each of you got two problems from somebody else. Choose the one to solve.</p>${timerHtml()}</div><div class="desks" id="desks">${desks(s)}</div></div>`;
      void speak(LINE.choose, g);
      return;
    case 'finalPick': {
      const p = pl(s, s.picker);
      scene.innerHTML = `<div class="workshop"><div class="panel room picker">${avatarHtml(p, 'huge')}<div><h2>${esc(p?.name ?? '')} picks</h2><p>In last place, ${esc(p?.name ?? '')} chooses the one problem everybody solves in the finale.</p></div>${timerHtml()}</div></div>`;
      void (async () => { await speak(LINE.finalPick, g); if (p) await speak(`${p.name} is choosing the final problem.`, g); })();
      return;
    }
    case 'draw':
      scene.innerHTML = `<div class="workshop"><div class="panel room"><h2>The Drawing Board</h2><p>${s.final && s.finalProblem ? `Everybody solves: <b class="fp">${esc(s.finalProblem)}</b>` : 'Sketch your invention on the napkin, then name it and give it a tagline.'}</p>${timerHtml()}</div><div class="desks" id="desks">${desks(s)}</div></div>`;
      void speak(s.final ? LINE.finalDraw : LINE.draw, g);
      return;
    case 'pitch': return pitch(s, prev, g);
    case 'invest': {
      scene.innerHTML = `<div class="gallery"><div class="gtitle panel"><h2>Invest!</h2><p>Place your ${s.chips.map(money).join(', ')} chips on three different inventions. Not your own.</p>${timerHtml()}</div><div class="cards n${s.inventions.length}">${s.inventions.map((inv, i) => `<div class="icard" style="--i:${i}">${napkin(inv)}<div class="iname">${esc(inv.name ?? '')}</div><div class="iby">${avatarHtml(pl(s, inv.inventor), 'mini')}${nm(s, inv.inventor)}</div></div>`).join('')}</div></div>`;
      void speak(LINE.invest, g);
      return;
    }
    case 'funding': return funding(s, g);
    case 'scores': {
      const ranked = [...s.players].sort((a, b) => b.score - a.score);
      const max = Math.max(1, ...ranked.map((p) => p.score));
      scene.innerHTML = `<div class="scores panel">${ranked.map((p, i) => `<div class="srow" style="--i:${i}">${avatarHtml(p)}<b>${esc(p.name)}</b><div class="sbar"><i style="width:${(p.score / max) * 100}%"></i></div><span>${money(p.score)}</span></div>`).join('')}</div>`;
      void speak(LINE.scores, g);
      return;
    }
    case 'podium': return podium(s, g);
  }
}

function update(s: HbState, prev: HbState | null): void {
  if (s.phase === 'lobby') return lobby(s);
  const d = document.getElementById('desks');
  if (d) d.innerHTML = desks(s);
  if (prev && s.players.filter((p) => p.done).length > prev.players.filter((p) => p.done).length) s.phase === 'invest' ? sfx.chip() : sfx.lock();
  if (prev && s.phase === 'problems' && s.players.reduce((a, p) => a + p.wrote, 0) > prev.players.reduce((a, p) => a + p.wrote, 0)) sfx.lock();
}

function desks(s: HbState): string {
  return s.players.map((p) => {
    const need = s.phase === 'problems' ? s.problemsEach : 1;
    const got = s.phase === 'problems' ? p.wrote : p.done ? 1 : 0;
    const finished = got >= need;
    const icon = s.phase === 'draw' ? (finished ? '💡' : '✏️') : s.phase === 'choose' ? (finished ? '📌' : '🤔') : '';
    return `<div class="desk ${finished ? 'fin' : ''} ${s.phase === 'draw' && !finished ? 'busy' : ''}">${avatarHtml(p)}<b>${esc(p.name)}</b>${icon ? `<span class="ic">${icon}</span>` : `<div class="pages">${Array.from({ length: need }, (_, i) => `<i class="${i < got ? 'on' : ''}"></i>`).join('')}</div>`}</div>`;
  }).join('');
}

function lobby(s: HbState): void {
  const seats = Array.from({ length: HB_MAX_PLAYERS }, (_, i) => s.players[i]);
  const humans = s.players.filter((p) => !p.bot).length;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.name, p.avatar, p.vip, p.connected]), s.config]);
  if (scene.dataset.k === k && scene.querySelector('.lobby')) return;
  scene.dataset.k = k;
  const enough = s.players.length >= HB_MIN_PLAYERS;
  scene.innerHTML = `<div class="lobby">
    <div class="joinbox panel">
      <div class="jl">Register at</div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="jrow"><img class="qr" src="${qr}" alt=""/><div><div class="jl">Room code</div><div class="bigcode">${esc(s.code)}</div></div></div>
    </div>
    <div class="seats">${seats.map((p, i) => p ? `<div class="seat in" style="--i:${i}">${avatarHtml(p)}<b>${esc(p.name)}</b>${p.vip ? '<span class="crown">★</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</div>` : `<div class="seat empty"><span>${i + 1}</span></div>`).join('')}</div>
    <div class="ctl">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Expo</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short · 2 rounds</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long · 3 rounds</button></div>
      <div class="grp"><span>Pitches by</span><button id="b-self" class="${s.config.hostPitches ? '' : 'on'}">You, out loud</button><button id="b-host" class="${s.config.hostPitches ? 'on' : ''}">Mister Moolah</button></div>
      <button class="btn gold" id="b-start" ${enough ? '' : 'disabled'}>${enough ? 'Open the expo!' : `Need ${HB_MIN_PLAYERS}+ inventors`}</button>
    </div>
  </div>`;
  const cfg = (c: Partial<HbState['config']>) => net.send(HbMsg.Config, c);
  document.getElementById('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  document.getElementById('b-more')!.onclick = () => cfg({ bots: Math.min(HB_MAX_BOTS, HB_MAX_PLAYERS - humans, s.config.bots + 1) });
  document.getElementById('b-short')!.onclick = () => cfg({ length: 'short' });
  document.getElementById('b-long')!.onclick = () => cfg({ length: 'long' });
  document.getElementById('b-self')!.onclick = () => cfg({ hostPitches: false });
  document.getElementById('b-host')!.onclick = () => cfg({ hostPitches: true });
  document.getElementById('b-start')!.onclick = () => { unlockAudio(); net.send(HbMsg.Start); };
  if (!greeted) { greeted = true; void speak(LINE.lobby); }
}
let greeted = false;

function pitch(s: HbState, prev: HbState | null, g: number): void {
  const p = s.pitch!;
  const inv = s.inventions.find((i) => i.id === p.inv);
  const who = pl(s, p.presenter);
  const slide = p.slide === 0
    ? `<div class="slide s0"><small>The problem</small><p class="prob">“${esc(inv?.problem ?? '')}”</p><div class="by">submitted by ${avatarHtml(pl(s, inv?.problemBy), 'mini')}${nm(s, inv?.problemBy)}</div></div>`
    : p.slide === 1
      ? `<div class="slide s1"><small>The solution</small>${napkin(inv, true, 'big')}</div>`
      : `<div class="slide s2">${napkin(inv, false, 'mid')}<div class="reveal"><small>Introducing</small><h1>${esc(inv?.name ?? '')}</h1><p>${esc(inv?.tagline ?? '')}</p>${inv?.house ? '<em>finished by the house</em>' : ''}</div></div>`;
  const cue = p.host ? '🐷 Mister Moolah pitches it' : p.slide === 0 ? `🎤 ${esc(who?.name ?? '')}, read us the problem!` : p.slide === 1 ? '🎤 Walk us through it!' : '🎤 The big reveal!';
  scene.innerHTML = `<div class="pitch"><div class="podium-l">${avatarHtml(who, 'perf')}<div class="lectern"><span>${esc(who?.name ?? '')}</span></div></div>
    <div class="projector"><div class="screen-frame">${slide}<div class="dots">${[0, 1, 2].map((i) => `<i class="${i === p.slide ? 'on' : i < p.slide ? 'did' : ''}"></i>`).join('')}</div></div></div>
    <div class="cue">${cue}</div></div>`;
  sfx.clack();
  const fresh = !prev?.pitch || prev.pitch.inv !== p.inv;
  void (async () => {
    if (fresh && !p.host) await speak(`${who?.name ?? ''}, the floor is yours!`, g);
    if (g !== gen) return;
    if (!p.host) return quiet();
    if (p.slide === 0) await speak(`The problem: ${inv?.problem ?? ''}`, g);
    else if (p.slide === 1) await speak(LINE.host, g);
    else { await speak(`Introducing: ${inv?.name ?? ''}! ${inv?.tagline ?? ''}`, g); if (g === gen) sfx.applause(0.5); }
  })();
}

function funding(s: HbState, g: number): void {
  const list = s.inventions;
  scene.innerHTML = `<div class="funding"><div class="fcards n${list.length}">${list.map((inv, i) => `<div class="fcard" id="fc${i}">
      ${napkin(inv, false, 'small')}
      <div class="fname">${esc(inv.name ?? '')}</div>
      <div class="fby">${avatarHtml(pl(s, inv.inventor), 'mini')}${nm(s, inv.inventor)}</div>
      <div class="fmeter">${thermoHtml(0, false)}<div class="fnum"><b>$0</b><small>of ${money(s.goal)}</small></div></div>
      <div class="fbackers"></div><div class="stamp"></div></div>`).join('')}</div></div>`;
  void (async () => {
    await speak(LINE.funding, g);
    for (let i = 0; i < list.length; i++) {
      if (g !== gen) return;
      const inv = list[i]!;
      const el = document.getElementById(`fc${i}`);
      if (!el) return;
      el.classList.add('live');
      const f = (inv.raised ?? 0) / s.goal;
      el.querySelector('.fmeter')!.innerHTML = `${thermoHtml(f, !!inv.funded)}<div class="fnum"><b>${money(inv.raised ?? 0)}</b><small>of ${money(s.goal)}</small></div>`;
      el.querySelector('.fbackers')!.innerHTML = (inv.backers ?? []).map((b, k) => `<span class="bk" style="--k:${k}">${avatarHtml(pl(s, b.p), 'mini')}<i>${money(b.chip)}</i></span>`).join('');
      (inv.backers ?? []).forEach((_, k) => setTimeout(() => g === gen && sfx.chip(), 200 + k * 160));
      await wait(1300);
      if (g !== gen) return;
      el.classList.add(inv.funded ? 'yes' : 'no');
      el.querySelector('.stamp')!.textContent = inv.funded ? 'FUNDED!' : 'Not funded';
      if (inv.funded) { sfx.register(); sfx.applause(0.4); } else sfx.trombone();
      await wait(1100);
    }
    if (g !== gen) return;
    const hits = list.filter((x) => x.funded).length;
    await speak(hits ? `${hits} invention${hits === 1 ? '' : 's'} funded!` : LINE.noFunding, g);
  })();
}

function podium(s: HbState, g: number): void {
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const w = pl(s, s.winner) ?? ranked[0];
  const best = s.inventions[0];
  scene.innerHTML = `<div class="podium">
    <div class="winner panel"><div class="burst"></div>${w ? avatarHtml(w, 'huge') : ''}<div class="wname">${esc(w?.name ?? '')}</div><div class="wsub">Tycoon of Tomorrow</div><div class="wpts">${money(w?.score ?? 0)}</div></div>
    ${best ? `<div class="showcase">${napkin(best, true, 'mid')}<div class="sname">${esc(best.name ?? '')}</div><div class="stag">${esc(best.tagline ?? '')}</div></div>` : ''}
    <div class="left">${ranked.filter((p) => p !== w).map((p, i) => `<div class="row" style="--i:${i}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${money(p.score)}</span></div>`).join('')}
      <div class="again"><button class="btn gold" id="b-again">Another expo</button></div></div>
  </div>`;
  document.getElementById('b-again')!.onclick = () => net.send(HbMsg.Again);
  sfx.fanfare();
  void (async () => {
    await speak(LINE.podium, g);
    if (w) await speak(`${w.name} is the tycoon of tomorrow!`, g);
  })();
}

landing();
