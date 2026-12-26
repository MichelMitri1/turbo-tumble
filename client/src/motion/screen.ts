import './motion.css';
import QRCode from 'qrcode';
import { MsNet, errText } from './net';
import { hush, music, onTalking, playSpeech, prepareLines, renderVoice, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, stopSpeech, unlockAudio, type Mood } from './audio';
import { LINE, nameLines } from './voice-lines';
import { avatarHtml, esc, hostSvg, logoHtml, runnerSvg, timerHtml } from './art';
import {
  MS_MAX_BOTS, MS_MAX_PLAYERS, MS_MIN_PLAYERS, MsMsg, PTS, REACTIONS, STEP_NAMES, TOWN_VOICES, UNDECIDED, speaker, words,
  type MsDebate, type MsPlayer, type MsState,
} from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: the town hall. The motion hangs on a placard over the floor; the two debaters stand
 * at their podiums (FOR on the left, AGAINST on the right) and everybody else's townsperson runs
 * across the floor to the side they back, heckles popping up over their heads. Mayor Honkworth chairs.
 */
const app = document.getElementById('app')!;
const net = new MsNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let joinUrl = '';
let qr = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;
let clockTotal = 20000;

document.querySelector('.backdrop')!.innerHTML = `<div class="wall"></div><div class="windows"></div><div class="bunting"></div><div class="boards"></div><div class="grain"></div>`;

app.innerHTML = `<div class="ms-screen"><div class="stage" id="stage">
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
  <div class="hostbox" id="hostbox">${hostSvg()}<div class="bubble" id="bubble"></div></div>
  <div class="tray" id="tray"></div>
</div></div>
<div class="corner">
  <button id="b-mute" title="Sound">🔊</button>
  <button id="b-voice" title="Mayor's voice">🗣️</button>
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
document.getElementById('b-skip')!.onclick = () => net.send(MsMsg.Skip);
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
setInterval(() => { hostbox.classList.add('blink'); setTimeout(() => hostbox.classList.remove('blink'), 160); }, 4100);

async function speak(text: string, g = gen, caption = true): Promise<void> {
  if (g !== gen) return;
  if (caption) { bubble.textContent = text; bubble.classList.add('on'); }
  await say(text);
  if (g === gen) await wait(narratorOn() && !isMuted() ? 200 : Math.min(3500, 800 + text.length * 30));
}
const quiet = () => bubble.classList.remove('on');
function bang(times = 2): void {
  sfx.gavel(times);
  hostbox.classList.remove('bang');
  void hostbox.offsetWidth;
  hostbox.classList.add('bang');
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
    <p>The town hall meeting nobody asked for. Write a goofy opinion, argue it out loud against a neighbour while the crowd runs to the side they back, and survive the amendment that changes one word halfway through. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn gold" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn gold" id="go-host">Call a meeting on this screen</button>
      <a class="btn ghost" href="/motion-sickness/play/">Just play on this device</a>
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
    qr = await QRCode.toDataURL(`${joinUrl}?code=${net.state?.code ?? net.room?.roomId ?? ''}`, { margin: 1, width: 300, color: { dark: '#3b2a1e', light: '#fbf3e0' } });
    if (net.state) render(net.state, null, true);
    sfx.whoosh();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');
net.onLeans = () => placeRunners();
net.onLines = (lines) => { for (const l of lines) void renderVoice(l.t, voiceOf(l.who), 1); };
net.onReact = (p, k) => {
  const s = net.state;
  if (!s || s.phase !== 'debate') return;
  const at = runnerXY(p);
  const el = document.createElement('div');
  el.className = 'react';
  el.textContent = REACTIONS[k] ?? '👏';
  const floor = document.getElementById('floor');
  if (!floor) return;
  el.style.left = `${at ? at.x : 10 + Math.random() * 80}%`;
  el.style.top = `${at ? at.y - 6 : 40}%`;
  floor.appendChild(el);
  sfx.pop();
  setTimeout(() => el.remove(), 2200);
};

async function resolveJoinUrl(): Promise<string> {
  const path = '/motion-sickness/play/';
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

const pl = (s: MsState, id: string | undefined): MsPlayer | undefined => s.players.find((p) => p.id === id);
const nm = (s: MsState, id: string | undefined) => esc(pl(s, id)?.name ?? '?');
const voiceOf = (id: string | undefined) => TOWN_VOICES[(pl(net.state!, id)?.avatar ?? 0) % 8]!;
const roundName = (s: MsState) => (s.final ? (s.rounds === 3 ? 'Emergency Session' : 'Final Session') : `Round ${s.round}`);

function render(s: MsState, prev: MsState | null, force = false): void {
  if (!joinUrl) return;
  const d = s.debate;
  const key = `${s.phase}|${s.round}|${d ? `${d.idx}` : ''}`;
  stage.dataset.phase = s.phase;
  stage.dataset.step = d?.step ?? '';
  if (key !== sceneKey || force) {
    sceneKey = key;
    gen++;
    quiet();
    stopSpeech();
    clockTotal = Math.max(1000, net.remaining());
    lastTick = -1;
    build(s, prev);
  } else update(s, prev);
  renderTop(s);
  renderTray(s);
  const mood: Mood | null = ['lobby', 'intro', 'scores', 'podium', 'roundIntro'].includes(s.phase) ? 'hall' : s.phase === 'write' ? 'write' : s.phase === 'debate' ? 'debate' : null;
  music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  prepareNames(s);
}

const voiced = new Set<string>();
function prepareNames(s: MsState): void {
  for (const p of s.players) if (!voiced.has(p.name)) { voiced.add(p.name); prepareLines(nameLines(p.name)); }
}

function renderTop(s: MsState): void {
  if (s.phase === 'lobby') return void (top.innerHTML = '');
  const d = s.debate;
  const where = s.phase === 'podium' ? 'Meeting adjourned'
    : s.phase === 'intro' ? 'Call to order'
    : s.phase === 'scores' ? 'The minutes'
    : s.phase === 'write' ? `${roundName(s)} · Motions`
    : s.phase === 'debate' && d ? `${roundName(s)} · Debate ${d.idx + 1} of ${d.total} · ${STEP_NAMES[d.step]}`
    : roundName(s);
  const k = `${where}|${s.code}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml('small')}<span class="where">${esc(where)}</span><span class="spacer"></span>${s.mult > 1 && s.phase !== 'podium' ? `<span class="mult">×${s.mult} points</span>` : ''}<span class="code">Join <b>${esc(s.code)}</b></span>`;
}

function renderTray(s: MsState): void {
  if (s.phase === 'lobby' || s.phase === 'podium' || s.phase === 'scores') return void (tray.innerHTML = '');
  const d = s.debate;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.score, p.done, p.connected]), d?.pro, d?.con, d?.step, s.phase]);
  if (tray.dataset.k === k) return;
  tray.dataset.k = k;
  const showDone = s.phase === 'write' || d?.step === 'amend';
  tray.innerHTML = s.players.map((p) => {
    const role = d?.pro === p.id ? 'pro' : d?.con === p.id ? 'con' : '';
    return `<div class="chip ${role} ${showDone && p.done ? 'done' : ''} ${!p.connected && !p.bot ? 'away' : ''}">${avatarHtml(p)}<div><b>${esc(p.name)}</b><small>${role === 'pro' ? 'FOR' : role === 'con' ? 'AGAINST' : p.score.toLocaleString('en-US')}</small></div></div>`;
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
  const ticking = s.phase === 'write' || (s.phase === 'debate' && ['pro', 'con', 'proR', 'conR', 'amend', 'vote'].includes(s.debate?.step ?? ''));
  if (ticking && sec !== lastTick && sec <= 5 && sec > 0) { lastTick = sec; sfx.tick(sec <= 3); }
  if (s.phase === 'debate') extras();
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ scenes

function build(s: MsState, prev: MsState | null): void {
  const g = gen;
  switch (s.phase) {
    case 'lobby': return lobby(s);
    case 'intro':
      scene.innerHTML = `<div class="announce"><div class="panel">${logoHtml('mid')}
        <ol class="steps"><li><b>Propose</b> Write a goofy opinion for the town to debate.</li><li><b>Debate</b> Two at a time, out loud: one FOR, one AGAINST.</li><li><b>Run</b> Everyone else runs to the side they back, and heckles.</li><li><b>Switch</b> Halfway, the floor changes one word. Keep arguing!</li></ol>
        <div class="pts"><span><b>+${PTS.vote}</b> per voter on your side</span><span><b>+${PTS.win}</b> for the win</span><span><b>+${PTS.swing}</b> per voter you swing</span><span><b>+${PTS.ammo}</b> heckle used as ammo</span><span><b>+${PTS.amend}</b> amendment chosen</span></div></div></div>`;
      bang(3);
      void speak(LINE.intro, g);
      return;
    case 'roundIntro':
      scene.innerHTML = `<div class="announce"><div class="panel roundcard"><small>${s.final ? 'Last session' : `Round ${s.round} of ${s.rounds}`}</small><h1>${s.final ? roundName(s) : s.round === 1 ? 'Opening Session' : 'Second Session'}</h1><p>Everybody writes a motion, and everybody debates once.${s.mult > 1 ? ` All points <b>×${s.mult}</b>.` : ''}</p></div></div>`;
      sfx.whoosh();
      bang(1);
      void speak(s.round === 1 ? LINE.round1 : s.final ? (s.rounds === 3 ? LINE.round3 : LINE.final2) : LINE.round2, g);
      return;
    case 'write':
      scene.innerHTML = `<div class="workshop"><div class="panel room"><h2>Motions, please!</h2><p>On your phone, write a goofy opinion for the town to debate.<br><i>“All menus need photos of the food on them.”</i></p>${timerHtml()}</div><div class="desks" id="desks">${desks(s)}</div></div>`;
      void speak(LINE.write, g);
      return;
    case 'debate': return debate(s, g);
    case 'scores': {
      const ranked = [...s.players].sort((a, b) => b.score - a.score);
      const max = Math.max(1, ...ranked.map((p) => p.score));
      scene.innerHTML = `<div class="scores panel"><h2>The minutes</h2>${ranked.map((p, i) => `<div class="srow" style="--i:${i}">${avatarHtml(p)}<b>${esc(p.name)}</b><div class="sbar"><i style="width:${(p.score / max) * 100}%"></i></div><span>${p.score.toLocaleString('en-US')}</span></div>`).join('')}</div>`;
      void speak(LINE.scores, g);
      return;
    }
    case 'podium': return podium(s, g);
  }
  void prev;
}

function update(s: MsState, prev: MsState | null): void {
  if (s.phase === 'lobby') return lobby(s);
  if (s.phase === 'write') {
    const dk = document.getElementById('desks');
    if (dk) dk.innerHTML = desks(s);
    if (prev && s.players.filter((p) => p.done).length > prev.players.filter((p) => p.done).length) sfx.lock();
  }
  if (s.phase === 'debate') debateUpdate(s, prev);
}

function desks(s: MsState): string {
  return s.players.map((p) => `<div class="desk ${p.done ? 'fin' : 'busy'}">${avatarHtml(p)}<b>${esc(p.name)}</b><span class="ic">${p.done ? '📜' : '✏️'}</span></div>`).join('');
}

function lobby(s: MsState): void {
  const seats = Array.from({ length: MS_MAX_PLAYERS }, (_, i) => s.players[i]);
  const humans = s.players.filter((p) => !p.bot).length;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.name, p.avatar, p.vip, p.connected]), s.config]);
  if (scene.dataset.k === k && scene.querySelector('.lobby')) return;
  scene.dataset.k = k;
  const enough = s.players.length >= MS_MIN_PLAYERS;
  scene.innerHTML = `<div class="lobby">
    <div class="joinbox panel">
      <div class="jl">Sign in at</div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="jrow"><img class="qr" src="${qr}" alt=""/><div><div class="jl">Room code</div><div class="bigcode">${esc(s.code)}</div></div></div>
    </div>
    <div class="seats">${seats.map((p, i) => p ? `<div class="seat in" style="--i:${i}"><div class="rn">${runnerSvg(p.avatar)}</div><b>${esc(p.name)}</b>${p.vip ? '<span class="crown">★</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</div>` : `<div class="seat empty"><span>${i + 1}</span></div>`).join('')}</div>
    <div class="ctl">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Meeting</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short · 2 rounds</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long · 3 rounds</button></div>
      <button class="btn gold" id="b-start" ${enough ? '' : 'disabled'}>${enough ? 'Call to order!' : `Need ${MS_MIN_PLAYERS}+ townsfolk`}</button>
    </div>
  </div>`;
  const cfg = (c: Partial<MsState['config']>) => net.send(MsMsg.Config, c);
  document.getElementById('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  document.getElementById('b-more')!.onclick = () => cfg({ bots: Math.min(MS_MAX_BOTS, MS_MAX_PLAYERS - humans, s.config.bots + 1) });
  document.getElementById('b-short')!.onclick = () => cfg({ length: 'short' });
  document.getElementById('b-long')!.onclick = () => cfg({ length: 'long' });
  document.getElementById('b-start')!.onclick = () => { unlockAudio(); net.send(MsMsg.Start); };
  if (!greeted) { greeted = true; sfx.honk(); void speak(LINE.lobby); }
}
let greeted = false;

// ------------------------------------------------------------------ the debate

/** The placard: the motion, word by word (so the switched word can be marked). */
function motionHtml(d: MsDebate): string {
  const ws = words(d.motion);
  const old = d.amended && d.original ? words(d.original)[d.amended.i] : undefined;
  return ws.map((w, i) => (d.amended && i === d.amended.i
    ? `<span class="w sw"><s>${esc(old ?? '')}</s><em>${esc(w)}</em></span>`
    : `<span class="w">${esc(w)}</span>`)).join(' ');
}

function debate(s: MsState, g: number): void {
  const d = s.debate!;
  const pro = pl(s, d.pro), con = pl(s, d.con);
  scene.innerHTML = `<div class="hall">
    <div class="placard"><small id="pl-k">Motion ${d.idx + 1} of ${d.total}${d.by ? ` · proposed by ${nm(s, d.by)}` : ''}</small><div class="motion" id="motion">${motionHtml(d)}</div><div class="amendnote" id="amendnote"></div>${timerHtml()}</div>
    <div class="pod pro" id="pod-pro"><div class="sign">FOR</div><div class="say" id="say-pro"></div><div class="who"><div class="rn big">${runnerSvg(pro?.avatar ?? 0)}</div><div class="desk-top"><b>${esc(pro?.name ?? '')}</b></div></div><div class="cnt" id="cnt-pro">0</div></div>
    <div class="pod con" id="pod-con"><div class="sign">AGAINST</div><div class="say" id="say-con"></div><div class="who"><div class="rn big">${runnerSvg(con?.avatar ?? 0)}</div><div class="desk-top"><b>${esc(con?.name ?? '')}</b></div></div><div class="cnt" id="cnt-con">0</div></div>
    <div class="floorwrap"><div class="tug" id="tug"><i class="p"></i><i class="u"></i><i class="c"></i></div>
      <div class="floor" id="floor"><div class="mid"><span>undecided</span></div><div class="lab l">← FOR</div><div class="lab r">AGAINST →</div><div id="npcs"></div><div id="runners"></div><div id="bubbles"></div></div></div>
    <div class="verdict" id="verdict"></div>
  </div>`;
  seenComments.clear();
  for (const c of d.comments) seenComments.set(c.id, c.used ?? '');
  runnerEls.clear();
  lastLean.clear();
  npcs = [];
  buildRunners(s);
  placeRunners();
  stepEnter(s, null, g);
}

const seenComments = new Map<string, string>();
const runnerEls = new Map<string, HTMLElement>();
const lastLean = new Map<string, number>();
let npcs: Array<{ el: HTMLElement; x: number; off: number; lane: number; next: number }> = [];

function buildRunners(s: MsState): void {
  const d = s.debate!;
  const box = document.getElementById('runners');
  const nbox = document.getElementById('npcs');
  if (!box || !nbox) return;
  const crowd = s.players.filter((p) => p.id !== d.pro && p.id !== d.con);
  box.innerHTML = crowd.map((p, k) => `<div class="runner" id="rn-${p.id}" style="--lane:${k}"><div class="rn">${runnerSvg(p.avatar)}</div><b>${esc(p.name)}</b></div>`).join('');
  for (const p of crowd) runnerEls.set(p.id, document.getElementById(`rn-${p.id}`)!);
  // Townsfolk who came for the free coffee: they follow the room's mood.
  const n = 16;
  nbox.innerHTML = Array.from({ length: n }, (_, k) => `<div class="npc" style="--lane:${k % 4}"><div class="rn">${runnerSvg((k * 3 + 1) % 8)}</div></div>`).join('');
  npcs = [...nbox.querySelectorAll<HTMLElement>('.npc')].map((el, k) => ({ el, x: (Math.random() - 0.5) * 0.6, off: (Math.random() - 0.5) * 0.9, lane: k % 4, next: 0 }));
}

/** Lean −1…1 → % across the floor; each runner keeps a lane so they don't stack. */
const xPct = (x: number) => 6 + ((x + 1) / 2) * 88;
/** Feet position (% down the floor) for runner k of n: evenly spread lanes, front to back. */
function laneY(k: number, n: number): number {
  return n <= 1 ? 62 : 34 + (k / (n - 1)) * 60;
}
function runnerXY(id: string): { x: number; y: number } | null {
  const el = runnerEls.get(id);
  if (!el) return null;
  return { x: parseFloat(el.style.left) || 50, y: parseFloat(el.style.top) || 50 };
}

function placeRunners(): void {
  const s = net.state;
  const d = s?.debate;
  if (!s || !d || !runnerEls.size) return countSides();
  const ids = [...runnerEls.keys()];
  let moved = 0;
  ids.forEach((id, k) => {
    const el = runnerEls.get(id)!;
    const x = net.leans[id] ?? 0;
    const was = lastLean.get(id);
    el.style.left = `${xPct(x)}%`;
    el.style.top = `${laneY(k, ids.length)}%`;
    el.style.zIndex = String(10 + Math.round(laneY(k, ids.length)));
    el.classList.toggle('pro', x <= -UNDECIDED);
    el.classList.toggle('con', x >= UNDECIDED);
    if (was !== undefined && Math.abs(was - x) > 0.02) {
      moved++;
      el.classList.add('run');
      el.classList.toggle('flip', x < was);
      clearTimeout(Number(el.dataset.t));
      el.dataset.t = String(setTimeout(() => el.classList.remove('run'), 420));
    }
    lastLean.set(id, x);
  });
  if (moved >= 2 && Math.random() < 0.3) sfx.steps(3);
  countSides();
}

function countSides(): void {
  const s = net.state;
  const d = s?.debate;
  if (!d) return;
  let p = 0, c = 0, u = 0;
  for (const id of runnerEls.keys()) {
    const x = net.leans[id] ?? 0;
    if (x <= -UNDECIDED) p++; else if (x >= UNDECIDED) c++; else u++;
  }
  const cp = document.getElementById('cnt-pro'), cc = document.getElementById('cnt-con');
  if (cp && cp.textContent !== String(p)) { cp.textContent = String(p); cp.classList.remove('pulse'); void cp.offsetWidth; cp.classList.add('pulse'); }
  if (cc && cc.textContent !== String(c)) { cc.textContent = String(c); cc.classList.remove('pulse'); void cc.offsetWidth; cc.classList.add('pulse'); }
  const tug = document.getElementById('tug');
  const n = Math.max(1, p + c + u);
  if (tug) tug.style.cssText = `--p:${(p / n) * 100}%;--u:${(u / n) * 100}%;--c:${(c / n) * 100}%`;
}

/** NPC townsfolk drift with the room's average, each with their own stubbornness. */
function extras(): void {
  const now = performance.now();
  const ids = [...runnerEls.keys()];
  const avg = ids.length ? ids.reduce((a, id) => a + (net.leans[id] ?? 0), 0) / ids.length : 0;
  for (const n of npcs) {
    if (now < n.next) continue;
    n.next = now + 900 + Math.random() * 1400;
    const target = Math.max(-1, Math.min(1, avg * 0.9 + n.off));
    const was = n.x;
    n.x += (target - n.x) * 0.5;
    n.el.style.left = `${xPct(n.x)}%`;
    n.el.style.top = `${14 + n.lane * 9}%`;
    if (Math.abs(n.x - was) > 0.04) {
      n.el.classList.add('run');
      n.el.classList.toggle('flip', n.x < was);
      setTimeout(() => n.el.classList.remove('run'), 450);
    }
  }
}

let spokenLine = 0;
function debateUpdate(s: MsState, prev: MsState | null): void {
  const d = s.debate!;
  const pd = prev?.debate;
  if (pd && pd.step !== d.step) {
    clockTotal = Math.max(1000, net.remaining());
    lastTick = -1;
    stepEnter(s, prev, gen);
  }
  // Heckles: new ones pop over the heckler's head; used ones fly to the debater.
  for (const c of d.comments) {
    const had = seenComments.get(c.id);
    if (had === undefined) { seenComments.set(c.id, c.used ?? ''); heckle(s, c.p, c.t); }
    else if (c.used && had !== c.used) { seenComments.set(c.id, c.used); ammo(s, c.used, c.t, c.p); }
  }
  showLine(s);
  const pc = d.result;
  if (pc && !pd?.result) verdict(s, gen);
}

function heckle(s: MsState, p: string, t: string): void {
  const box = document.getElementById('bubbles');
  if (!box) return;
  const at = runnerXY(p) ?? { x: 20 + Math.random() * 60, y: 50 };
  const el = document.createElement('div');
  el.className = 'heckle';
  el.innerHTML = `${avatarHtml(pl(s, p), 'mini')}<span>${esc(t)}</span>`;
  el.style.left = `${Math.max(12, Math.min(88, at.x))}%`;
  el.style.top = `${Math.max(2, at.y - 33)}%`;
  box.appendChild(el);
  sfx.blip();
  setTimeout(() => el.classList.add('out'), 6000);
  setTimeout(() => el.remove(), 6800);
}

function ammo(s: MsState, by: string, t: string, from: string): void {
  const d = s.debate!;
  const side = d.pro === by ? 'pro' : 'con';
  const pod = document.getElementById(`pod-${side}`);
  if (!pod) return;
  const el = document.createElement('div');
  el.className = 'ammo';
  el.innerHTML = `<small>🎯 Ammo from ${nm(s, from)}</small>“${esc(t)}”`;
  pod.appendChild(el);
  sfx.zing();
  setTimeout(() => el.remove(), 5200);
}

/** A bot's speech (voiced) or a line a debater typed (voiced too, for remote games). */
function showLine(s: MsState): void {
  const d = s.debate!;
  const ln = d.line;
  for (const side of ['pro', 'con'] as const) {
    const el = document.getElementById(`say-${side}`);
    if (!el) continue;
    const mine = ln && ln.who === d[side];
    const talking = speaker(d.step) === side;
    el.classList.toggle('on', !!mine || talking);
    if (mine) { if (el.dataset.n !== String(ln.n)) { el.dataset.n = String(ln.n); el.innerHTML = `<p>${esc(ln.t)}</p>`; } }
    else if (talking) { if (el.dataset.n !== 'live') { el.dataset.n = 'live'; el.innerHTML = `<p class="live">🎤 Talking…</p>`; } }
    else el.dataset.n = '';
  }
  document.getElementById('pod-pro')?.classList.toggle('talking', speaker(d.step) === 'pro');
  document.getElementById('pod-con')?.classList.toggle('talking', speaker(d.step) === 'con');
  if (ln && ln.n !== spokenLine) {
    spokenLine = ln.n;
    const g = gen;
    const step = d.step;
    hush();
    quiet();
    const pod = document.getElementById(`pod-${d.pro === ln.who ? 'pro' : 'con'}`);
    void renderVoice(ln.t, voiceOf(ln.who), 2).then((b) => {
      if (!b || g !== gen || net.state?.debate?.step !== step || net.state.debate.line?.n !== ln.n) return;
      pod?.classList.add('voice');
      playSpeech(b, () => pod?.classList.remove('voice'));
    });
  }
}

function stepEnter(s: MsState, _prev: MsState | null, g: number): void {
  const d = s.debate!;
  const sp = speaker(d.step);
  const m = document.getElementById('motion');
  const note = document.getElementById('amendnote');
  if (d.step !== 'verdict') { const v = document.getElementById('verdict'); if (v) v.className = 'verdict'; }
  stopSpeech();
  quiet();
  showLine(s);
  const botTalks = sp ? d.line?.who === d[sp] : false;
  switch (d.step) {
    case 'matchup': {
      bang(2);
      void (async () => {
        await speak(LINE.matchup, g, false);
        await speak(d.motion, g);
        await speak(`${pl(s, d.pro)?.name ?? ''} argues for.`, g);
        await speak(`${pl(s, d.con)?.name ?? ''} argues against.`, g);
      })();
      return;
    }
    case 'pro': case 'con': case 'proR': case 'conR':
      quiet();
      if (!botTalks) {
        hush();
        void speak(d.step === 'pro' ? LINE.pro : d.step === 'con' ? LINE.con : d.step === 'proR' ? LINE.rebuttal : `${pl(s, d.con)?.name ?? ''}, your rebuttal.`, g);
      }
      return;
    case 'amend':
      if (note) note.innerHTML = `✍️ The floor is open for amendments: change one word!`;
      m?.classList.add('amending');
      hush();
      void speak(LINE.amend, g);
      return;
    case 'switch': {
      m?.classList.remove('amending');
      if (m) m.innerHTML = motionHtml(d);
      const a = d.amended;
      if (note) note.innerHTML = a ? (a.by ? `Amended by ${avatarHtml(pl(s, a.by), 'mini')} ${nm(s, a.by)}` : 'Amended by the chair') : '';
      sfx.whistle();
      sfx.murmur();
      hush();
      void (async () => { await speak(LINE.switch, g, false); await speak(d.motion, g); })();
      return;
    }
    case 'vote':
      hush();
      bubble.textContent = LINE.vote;
      bubble.classList.add('on');
      void say(LINE.vote, true);
      return;
    case 'verdict':
      if (d.result) verdict(s, g);
      return;
  }
}

function verdict(s: MsState, g: number): void {
  const d = s.debate!;
  const r = d.result;
  const el = document.getElementById('verdict');
  if (!r || !el || el.classList.contains('on')) return;
  const w = pl(s, r.winner);
  const rows = Object.entries(r.points).sort((a, b) => b[1] - a[1]).map(([id, n]) => {
    const why = id === d.pro || id === d.con
      ? [`${(id === d.pro ? r.pro : r.con)} vote${(id === d.pro ? r.pro : r.con) === 1 ? '' : 's'}`, r.swing[id] ? `swung ${r.swing[id]}` : '', r.winner === id ? 'win' : !r.winner ? 'tie' : ''].filter(Boolean).join(' · ')
      : (d.amended?.by === id ? 'amendment' : '') + (d.comments.some((c) => c.p === id && c.used) ? `${d.amended?.by === id ? ' · ' : ''}ammo` : '');
    return `<div class="vrow">${avatarHtml(pl(s, id), 'mini')}<b>${nm(s, id)}</b><small>${esc(why)}</small><span>+${n.toLocaleString('en-US')}</span></div>`;
  }).join('');
  el.innerHTML = `<div class="vcard panel"><div class="tally"><div class="t pro"><b>${r.pro}</b><small>FOR</small></div><div class="t und"><b>${r.undecided}</b><small>undecided</small></div><div class="t con"><b>${r.con}</b><small>AGAINST</small></div></div>
    <h2>${w ? `${esc(w.name)} wins!` : 'A tie!'}</h2><p class="res">${r.winner === d.pro ? 'The motion carries.' : r.winner === d.con ? 'The motion fails.' : 'The hall is split down the middle.'}</p><div class="vrows">${rows}</div></div>`;
  el.className = 'verdict on';
  bang(3);
  if (r.winner) sfx.cheer(0.8); else sfx.boo();
  void speak(w ? (r.winner === d.pro ? `The motion carries! ${w.name} wins the debate.` : `The motion fails! ${w.name} wins the debate.`) : LINE.tie, g);
}

function podium(s: MsState, g: number): void {
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const w = pl(s, s.winner) ?? ranked[0];
  scene.innerHTML = `<div class="podium">
    <div class="winner panel"><div class="sash">Mayor-elect</div><div class="rn huge">${runnerSvg(w?.avatar ?? 0)}</div><div class="wname">${esc(w?.name ?? '')}</div><div class="wpts">${(w?.score ?? 0).toLocaleString('en-US')} points</div></div>
    <div class="left">${ranked.filter((p) => p !== w).map((p, i) => `<div class="row" style="--i:${i}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${p.score.toLocaleString('en-US')}</span></div>`).join('')}
      <div class="again"><button class="btn gold" id="b-again">Another meeting</button></div></div>
  </div>`;
  document.getElementById('b-again')!.onclick = () => net.send(MsMsg.Again);
  sfx.fanfare();
  bang(3);
  void (async () => {
    await speak(LINE.podium, g);
    if (w) await speak(`${w.name} is the new mayor of the town!`, g);
    if (g === gen) sfx.honk();
  })();
}

landing();
