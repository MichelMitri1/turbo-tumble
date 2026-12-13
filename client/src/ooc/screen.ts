import './ooc.css';
import QRCode from 'qrcode';
import { OocNet, errText } from './net';
import { avatarHtml, hueOf } from './avatar';
import { music, onTalking, prepareLines, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { esc, renderPost, renderViral, spokenPost } from './posts';
import { LINE, nameLines } from './voice-lines';
import { SITES, globeIcon, logoHtml, miniLogo, navIcons, patternUrl, type Site } from './chrome';
import { mountBackdrop } from './lowpoly';
import { FINAL_ROUND, OC_MAX_BOTS, OC_MAX_PLAYERS, OC_MIN_PLAYERS, OcMsg, ROUND_NAMES, handle, type OcPlayer, type OcPost, type OcState } from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen (TV / laptop): hosts the room, shows the join code + QR, and runs the show — the
 * host (Moddy) introduces each round, posts get cropped in one by one, the whole feed goes up for the
 * vote, then each post's real context is revealed. Nobody plays here; everyone plays on their phone.
 */
const app = document.getElementById('app')!;
const net = new OocNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Wait for the narrator to finish a line, but at least `ms` (so it still paces with the voice off). */
const line = (text: string, ms: number, cut = false) => Promise.all([say(text, cut), wait(ms)]);

let joinUrl = '';
let qr = '';
let sceneKey = '';
/** Bumps on every scene change so a running sequence knows to stop. */
let gen = 0;
let lastTick = -1;

// ------------------------------------------------------------------ shell

mountBackdrop(document.querySelector<HTMLElement>('.backdrop')!);
app.innerHTML = `<div class="oc-screen"><div class="stage" id="stage">
  <div class="win">
    <div class="titlebar"><span class="ticon">${miniLogo()}</span><span class="ttl" id="wtitle">Out of Context</span><span class="spacer"></span><span class="wbtn">_</span><span class="wbtn">□</span><span class="wbtn">✕</span></div>
    <div class="toolbar"><div class="navbtns">${navIcons()}</div><div class="addr">${globeIcon()}<span id="url"></span><span class="dd">▾</span></div><div class="tright" id="top"></div></div>
    <div class="page" id="page"><div class="scene" id="scene"></div></div>
    <div class="capbar" id="cap"></div>
  </div>
  <div class="taskbar">
    <div class="startbtn">${miniLogo()}ooc</div>
    <div class="tray" id="tray"></div>
    <div class="systray">
      <button id="b-mute" title="Sound">🔊</button>
      <button id="b-voice" title="Host voice">🗣️</button>
      <button id="b-skip" title="Skip ahead (host)">⏭</button>
      <button id="b-fs" title="Full screen">⛶</button>
      <span class="clock" id="clock"></span>
    </div>
  </div>
</div></div>`;
const stage = document.getElementById('stage')!;
const top = document.getElementById('top')!;
const scene = document.getElementById('scene')!;
const tray = document.getElementById('tray')!;
const page = document.getElementById('page')!;
const capEl = document.getElementById('cap')!;
const DOMAIN = 'www.outofcontext.web';

/** Which "site" the browser is on: address bar, page colour, tiled icons. */
function site(k: keyof typeof SITES): void {
  const st: Site = SITES[k]!;
  document.getElementById('url')!.textContent = `${DOMAIN}${st.path}`;
  page.style.setProperty('--page', st.bg);
  page.style.setProperty('--pat', patternUrl(st.pat));
}
/** The black caption strip under the page. */
function caption(text: string): void {
  if (capEl.dataset.t === text) return;
  capEl.dataset.t = text;
  capEl.innerHTML = text ? `<span>${esc(text)}</span>` : '';
}
const clockEl = document.getElementById('clock')!;
const tickClock = () => (clockEl.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
tickClock();
setInterval(tickClock, 10_000);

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
document.getElementById('b-skip')!.onclick = () => net.send(OcMsg.Skip);
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());
corner();

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<div class="titlebar"><span class="ttl">Error</span><span class="spacer"></span><span class="wbtn">✕</span></div><p><span style="font-size:28px">⚠️</span>${esc(msg)}</p>`;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

// ---- Moddy, the host: a little speech-bubble moderator. Its mouth moves while the narrator talks.

let talking = false;
onTalking((on) => {
  talking = on;
  document.querySelectorAll('.moddy').forEach((m) => m.classList.toggle('talk', on));
});
const moddy = () => `<div class="moddy ${talking ? 'talk' : ''}"><svg viewBox="0 0 150 150">
  <defs><linearGradient id="mg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff2e88"/><stop offset="1" stop-color="#9b6bff"/></linearGradient></defs>
  <path d="M20 30 Q20 12 38 12 L112 12 Q130 12 130 30 L130 96 Q130 114 112 114 L66 114 L38 138 L44 114 L38 114 Q20 114 20 96 Z" fill="url(#mg)" stroke="#0c0a1f" stroke-width="5" stroke-linejoin="round"/>
  <rect x="58" y="2" width="34" height="14" rx="7" fill="#c8ff2e" stroke="#0c0a1f" stroke-width="4"/>
  <ellipse cx="55" cy="58" rx="15" ry="18" fill="#fff"/><ellipse cx="95" cy="58" rx="15" ry="18" fill="#fff"/>
  <circle class="pupil" cx="58" cy="61" r="7" fill="#0c0a1f"/><circle class="pupil" cx="98" cy="61" r="7" fill="#0c0a1f"/>
  <rect x="44" y="34" width="22" height="5" rx="2.5" fill="#0c0a1f" transform="rotate(-8 55 36)"/><rect x="84" y="34" width="22" height="5" rx="2.5" fill="#0c0a1f" transform="rotate(8 95 36)"/>
  <ellipse class="mouth-open" cx="75" cy="92" rx="16" ry="10" fill="#0c0a1f"/>
  <path d="M58 90 Q75 100 92 90" stroke="#0c0a1f" stroke-width="5" fill="none" stroke-linecap="round"/>
</svg></div>`;

/** Moddy pops up in a little dialog window. */
const dialog = (text: string, title = 'Moddy says') => `<div class="dialog"><div class="titlebar"><span class="ticon">${miniLogo()}</span><span class="ttl">${esc(title)}</span><span class="spacer"></span><span class="wbtn">✕</span></div>
  <div class="dbody">${moddy()}<div class="dtext">${esc(text)}</div></div><div class="dbtns"><span class="ok">OK</span></div></div>`;

// Moddy's eyes wander.
setInterval(() => {
  const x = Math.random() * 8 - 4, y = Math.random() * 6 - 3;
  document.querySelectorAll<SVGElement>('.moddy .pupil').forEach((p) => (p.style.transform = `translate(${x}px, ${y}px)`));
}, 1800);

// ------------------------------------------------------------------ landing / connect

function landing(err = ''): void {
  sceneKey = '';
  gen++;
  music(null);
  top.innerHTML = '';
  tray.innerHTML = '';
  site('home');
  caption('Play on your phones · 3 to 8 players');
  document.getElementById('wtitle')!.textContent = 'Out of Context';
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="center landing"><div>
    ${logoHtml('pop')}
    <p class="onpage">Answer a harmless question about yourself. Then watch your friends put your words somewhere they really don’t belong. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn pink" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a game on this screen</button>
      <a class="btn ghost" href="/out-of-context/play/">Just play on this device</a>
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
  scene.innerHTML = `<div class="center"><h2 class="onpage" style="font:800 64px var(--display)">Connecting…</h2></div>`;
  caption('Dialing up…');
  try {
    [joinUrl] = await Promise.all([resolveJoinUrl(), connect()]);
    qr = await QRCode.toDataURL(`${joinUrl}?code=${net.state?.code ?? net.room?.roomId ?? ''}`, { margin: 1, width: 340, color: { dark: '#15122b', light: '#ffffff' } });
    if (net.state) render(net.state, null, true);
    sfx.glitch();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onFaces = () => { if (net.state) { renderTray(net.state); if (net.state.phase === 'lobby') lobbySeats(net.state); } };
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');

async function resolveJoinUrl(): Promise<string> {
  const path = '/out-of-context/play/';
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

const pl = (s: OcState, id: string | undefined): OcPlayer | undefined => s.players.find((p) => p.id === id);
const pfp = (s: OcState, id: string | undefined, cls = '') => avatarHtml(pl(s, id), net.faces, cls);
const postOf = (s: OcState, key: string | undefined): OcPost | undefined => s.posts?.find((p) => p.key === key);

function render(s: OcState, prev: OcState | null, force = false): void {
  if (!joinUrl) return; // still connecting
  const key = `${s.phase}|${s.round}|${s.idx}`;
  if (key !== sceneKey || force) {
    sceneKey = key;
    gen++;
    build(s);
  } else if (s.phase === 'lobby') lobbySeats(s);
  renderTop(s);
  renderTray(s);
  const mood: Mood | null = s.phase === 'lobby' ? 'lobby' : s.phase === 'answer' || s.phase === 'twist' || s.phase === 'final-write' ? 'write' : s.phase === 'vote' || s.phase === 'final-vote' ? 'tense' : null;
  music(mood);
  if (prev && s.players.length > prev.players.length) sfx.join();
  if (prev) for (const p of s.players) if (p.done && !prev.players.find((q) => q.id === p.id)?.done) sfx.pop(1 + Math.random() * 0.3);
  prepareNames(s);
}

const voicedNames = new Set<string>();
function prepareNames(s: OcState): void {
  for (const p of s.players) if (!voicedNames.has(p.name)) { voicedNames.add(p.name); prepareLines(nameLines(p.name)); }
}

function renderTop(s: OcState): void {
  const online = s.players.filter((p) => !p.bot && p.connected).length;
  const round = s.phase === 'lobby' ? 'Lobby' : ROUND_NAMES[s.round] ?? '';
  document.getElementById('wtitle')!.innerHTML = `Out of Context <small>(${online} online · ${esc(round)})</small>`;
  const timed = ['answer', 'twist', 'vote', 'final-write', 'final-vote'].includes(s.phase);
  if (!top.firstChild || top.dataset.k !== `${s.code}|${timed}`) {
    top.dataset.k = `${s.code}|${timed}`;
    top.innerHTML = `${timed ? `<div class="timer" id="timer"><span id="tleft"></span><i id="tbar"></i></div>` : ''}
      <div class="joinbox"><small>${esc(joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</small><b>${esc(s.code)}</b></div>`;
  }
}

function renderTray(s: OcState): void {
  if (s.phase === 'lobby' || s.phase === 'podium' || s.phase === 'intro') return void (tray.innerHTML = '');
  const task = ['answer', 'twist', 'vote', 'final-write', 'final-vote'].includes(s.phase);
  tray.innerHTML = s.players.map((p) => `<div class="chip ${task && p.done ? 'done' : ''} ${!p.connected ? 'away' : ''}">${pfp(s, p.id)}<div><b>${esc(p.name)}</b><small>${task && !p.done ? `typing<span class="typing"><i></i><i></i><i></i></span>` : `${p.score.toLocaleString()} pts`}</small></div></div>`).join('');
}

/** Timer ring + ticks. */
function frame(): void {
  requestAnimationFrame(frame);
  const s = net.state;
  const bar = document.getElementById('tbar');
  if (!s || !bar) return;
  const left = net.remaining();
  const total = s.phase === 'answer' ? s.config.writeTime * 1000 : s.phase === 'twist' ? s.config.writeTime * 1000 + 15000 : s.phase === 'vote' ? 35000 : s.phase === 'final-write' ? 60000 : 40000;
  bar.style.width = `${100 * Math.min(1, left / total)}%`;
  const sec = Math.ceil(left / 1000);
  document.getElementById('tleft')!.textContent = String(sec);
  const urgent = sec <= 10 && sec > 0;
  document.getElementById('timer')!.classList.toggle('urgent', urgent);
  if (urgent && sec !== lastTick) { lastTick = sec; sfx.tick(sec <= 5); }
}
requestAnimationFrame(frame);

function build(s: OcState): void {
  scene.innerHTML = '';
  if (s.phase !== 'lobby') sfx.glitch(0.18);
  const photo = s.round === 3;
  const k: keyof typeof SITES = s.phase === 'lobby' ? 'lobby' : s.phase === 'intro' ? 'intro' : s.phase === 'answer' ? 'answer'
    : s.phase === 'twist' ? (photo ? 'twistPhoto' : 'twist') : s.phase === 'show' ? (photo ? 'showPhoto' : 'show')
    : s.phase === 'vote' ? 'vote' : s.phase === 'results' ? 'results' : s.phase === 'scores' ? 'scores' : s.phase === 'podium' ? 'podium' : 'final';
  site(k);
  caption(CAPTIONS[s.phase] ?? '');
  switch (s.phase) {
    case 'lobby': return buildLobby(s);
    case 'intro': return buildIntro(s);
    case 'answer': return buildWaiting(s, 'Check your phones', 'Answer the question about yourself. Be honest… for now.', LINE.answer);
    case 'twist': return buildWaiting(s, s.round === 3 ? 'Picture this' : 'Twist it', 'Somebody else’s words just landed on your phone. Put them somewhere awful.', s.round === 3 ? LINE.twistPhoto : LINE.twist);
    case 'show': return s.idx < 0 ? buildLead(LINE.show, s) : buildShow(s);
    case 'vote': return buildVote(s);
    case 'results': return s.idx < 0 ? buildLead(LINE.results, s, true) : void buildResult(s, gen);
    case 'scores': return buildScores(s);
    case 'final-write': return buildFinalWrite(s);
    case 'final-vote': return buildFinalVote(s);
    case 'final-results': return void buildFinalResults(s, gen);
    case 'podium': return buildPodium(s);
  }
}

const CAPTIONS: Partial<Record<OcState['phase'], string>> = {
  lobby: 'Grab your phone and sign up',
  answer: 'Answer the question on your phone',
  twist: 'Twist someone else’s answer into a post',
  show: 'Today’s posts',
  vote: 'Vote for the post that does the most damage',
  results: 'The context',
  scores: 'Leaderboard',
  'final-write': 'Write the top comment on your phone',
  'final-vote': 'Like your three favourite comments',
  'final-results': 'Top comments',
  podium: 'Thanks for surfing!',
};

// ---- lobby

function buildLobby(s: OcState): void {
  scene.innerHTML = `<div class="lobby">
    <div class="left">
      ${logoHtml('pop')}
      <div class="tag onpage">Answer harmless questions. Get your words twisted into one-star reviews, texts to Mom and job interviews.</div>
      <div class="joincard panel"><div class="titlebar"><span class="ticon">${miniLogo()}</span><span class="ttl">How to join</span><span class="spacer"></span><span class="wbtn">✕</span></div>
        <div class="pbox"><div style="flex:1"><div class="url">On your phone, go to<b>${esc(joinUrl.replace(/^https?:\/\//, ''))}</b></div><div class="codebig">${esc(s.code)}</div></div><img src="${qr}" alt="QR code"/></div></div>
    </div>
    <div class="right"><div class="seats" id="seats"></div><div id="hostbar"></div></div>
  </div>`;
  lobbySeats(s);
}

function lobbySeats(s: OcState): void {
  const seats = document.getElementById('seats');
  if (!seats) return;
  const cells: string[] = [];
  for (let i = 0; i < OC_MAX_PLAYERS; i++) {
    const p = s.players[i];
    cells.push(p
      ? `<div class="seat on" style="--hue:${hueOf(p.avatar)}">${pfp(s, p.id)}<div><b>${esc(p.name)}</b><small>${p.bot ? 'bot' : handle(p.name)}</small></div>${p.vip ? '<span class="crown">VIP</span>' : ''}</div>`
      : `<div class="seat">${i < OC_MIN_PLAYERS ? 'Waiting for a player…' : 'Open seat'}</div>`);
  }
  seats.innerHTML = cells.join('');
  const humans = s.players.filter((p) => !p.bot).length;
  const bar = document.getElementById('hostbar')!;
  const k = JSON.stringify([s.config, s.players.length, humans, s.smartAvailable]);
  if (bar.dataset.k === k) return;
  bar.dataset.k = k;
  bar.innerHTML = `<div class="hostbar panel"><div class="titlebar"><span class="ttl">Game settings</span><span class="spacer"></span><span class="wbtn">_</span></div><div class="pbox">
    <span>Bots</span><span class="stepper"><button id="bot-">−</button><b>${s.config.bots}</b><button id="bot+">+</button></span>
    ${s.smartAvailable ? `<label><input type="checkbox" id="smart" ${s.config.smartBots ? 'checked' : ''}/> Bots write with Claude</label>` : ''}
    <label>Time <select id="wt">${[45, 60, 75, 90, 120].map((t) => `<option ${t === s.config.writeTime ? 'selected' : ''} value="${t}">${t}s</option>`).join('')}</select></label>
    <span class="grow"></span>
    ${s.players.length >= OC_MIN_PLAYERS ? `<button class="btn" id="start">Everybody’s in</button>` : `<span class="note">Needs ${OC_MIN_PLAYERS} players (add bots).</span>`}
  </div></div>`;
  const cfg = (c: object) => net.send(OcMsg.Config, c);
  document.getElementById('bot-')!.onclick = () => cfg({ bots: Math.max(0, s.config.bots - 1) });
  document.getElementById('bot+')!.onclick = () => cfg({ bots: Math.min(OC_MAX_BOTS, s.config.bots + 1) });
  const sm = document.getElementById('smart') as HTMLInputElement | null;
  if (sm) sm.onchange = () => cfg({ smartBots: sm.checked });
  const wt = document.getElementById('wt') as HTMLSelectElement;
  wt.onchange = () => cfg({ writeTime: Number(wt.value) });
  const st = document.getElementById('start');
  if (st) st.onclick = () => { unlockAudio(); net.send(OcMsg.Start); };
}

// ---- intro + waiting

function buildIntro(s: OcState): void {
  const final = s.round === FINAL_ROUND;
  scene.innerHTML = `<div class="intro"><div><div class="rn onpage zoomin"><small>${final ? 'Final round' : `Round ${s.round} of 3`}</small>${esc(ROUND_NAMES[s.round] ?? '')}</div>
    ${dialog(LINE.intro[s.round] ?? '')}</div></div>`;
  caption(final ? 'Final round' : `Round ${s.round} of 3: ${ROUND_NAMES[s.round] ?? ''}`);
  sfx.notif();
  void say(LINE.intro[s.round] ?? '', true);
}

function buildWaiting(s: OcState, title: string, sub: string, voice: string): void {
  scene.innerHTML = `<div class="waiting"><div><div class="phoneicon"><i></i><i></i><i></i></div><h2 class="onpage zoomin">${esc(title)}</h2><p class="onpage">${esc(sub)}</p></div><div class="floaters" id="floaters"></div></div>`;
  void say(voice, true);
  void floaters(s, gen);
}

/** Fake notifications drifting up the background while people write. */
const FLOATS = ['is typing…', 'deleted a message', 'is thinking very hard', 'just laughed out loud', 'changed their answer', 'left you on read', 'is googling something', 'liked your post'];
async function floaters(s: OcState, g: number): Promise<void> {
  while (g === gen) {
    const host = document.getElementById('floaters');
    const p = s.players[Math.floor(Math.random() * s.players.length)];
    if (host && p) {
      const f = document.createElement('div');
      f.className = 'floater';
      f.style.left = `${Math.random() < 0.5 ? 4 + Math.random() * 14 : 66 + Math.random() * 12}%`;
      f.style.top = '82%';
      f.style.setProperty('--r', `${(Math.random() * 8 - 4).toFixed(1)}deg`);
      f.innerHTML = `<div class="ft"></div><div class="fb">${pfp(s, p.id)}<span><b>${esc(p.name)}</b> ${FLOATS[Math.floor(Math.random() * FLOATS.length)]}</span></div>`;
      host.appendChild(f);
      setTimeout(() => f.remove(), 9200);
    }
    await wait(1600 + Math.random() * 1400);
  }
}

/** A step's lead-in: Moddy says something. */
function buildLead(text: string, s: OcState, results = false): void {
  scene.innerHTML = `<div class="intro"><div>${dialog(text)}</div></div>`;
  if (results) sfx.reveal();
  else sfx.notif();
  void say(text, true);
  // Voice the posts / answers now so each one plays the moment it appears.
  if (!results) prepareLines((s.posts ?? []).map((p) => spokenPost(p, s.players)), 1);
}

// ---- show: posts one at a time

function buildShow(s: OcState): void {
  const p = s.posts![s.idx];
  if (!p) return;
  scene.innerHTML = `<div class="showcase"><div class="counter onpage">Post ${s.idx + 1} of ${s.posts!.length}</div>
    <div class="crop"><i class="c3"></i><i class="c4"></i>${renderPost(p, s.players, net.faces)}</div>
    <div class="side-moddy">${moddy()}</div></div>`;
  fitBox(scene.querySelector<HTMLElement>('.showcase .crop'), scene.clientHeight - 50);
  sfx.shutter();
  void say(spokenPost(p, s.players), true);
  if (p.autoAnswer) void say(LINE.noAnswer);
}

// ---- vote: the whole feed

function buildVote(s: OcState): void {
  const posts = s.posts ?? [];
  const n = posts.length;
  const cols = n <= 3 ? n : n === 4 ? 4 : Math.ceil(n / 2);
  const w = cols <= 3 ? 420 : cols === 4 ? 340 : 280;
  scene.innerHTML = `<div class="feed" id="feed" style="grid-template-columns:repeat(${cols}, ${w}px);--w:${w}px;--fs:${(w / 24).toFixed(1)}px">
    ${posts.map((p, i) => `<div class="cell" style="animation-delay:${i * 0.07}s"><span class="badge">${String.fromCharCode(65 + i)}</span>${renderPost(p, s.players, net.faces)}</div>`).join('')}</div>`;
  fitFeed();
  void say(LINE.vote, true);
  // Answers get read in the results: voice them while people vote.
  prepareLines(posts.map((p) => p.answer), 1);
}

/** Scale a card down (around its centre) until it fits in `maxH` × `maxW` pixels of the stage. */
function fitBox(el: HTMLElement | null, maxH: number, maxW = 1500): void {
  if (!el) return;
  const apply = () => {
    el.style.transform = '';
    const k = Math.min(1, maxH / el.offsetHeight, maxW / el.offsetWidth);
    el.style.transform = k < 1 ? `scale(${k})` : '';
  };
  requestAnimationFrame(apply);
  // Photos change the height once they load.
  el.querySelectorAll('img').forEach((img) => img.addEventListener('load', apply, { once: true }));
}

/** Shrink the feed until it fits the scene. */
function fitFeed(): void {
  const feed = document.getElementById('feed');
  if (!feed) return;
  requestAnimationFrame(() => {
    // Measure the grid with nothing centred (overflow at the top isn't counted otherwise).
    feed.style.transform = '';
    feed.style.alignContent = feed.style.justifyContent = 'start';
    // (Layout offsets, not scroll size: the cards are mid pop-in animation, scaled down.)
    const cells = [...feed.children] as HTMLElement[];
    const h = Math.max(...cells.map((c) => c.offsetTop + c.offsetHeight)) + 20;
    const w = Math.max(...cells.map((c) => c.offsetLeft + c.offsetWidth)) + 30;
    feed.style.alignContent = feed.style.justifyContent = '';
    const avail = scene.clientHeight - 30;
    const wAvail = scene.clientWidth - 40;
    const k = Math.min(1, avail / h, wAvail / w);
    feed.style.transform = `scale(${k})`;
    feed.style.transformOrigin = 'center center';
  });
}

// ---- results: what they actually said

async function buildResult(s: OcState, g: number): Promise<void> {
  const p = postOf(s, s.order?.[s.idx]);
  if (!p) return;
  const author = pl(s, p.author);
  const twister = pl(s, p.twister);
  const votes = p.votes ?? [];
  scene.innerHTML = `<div class="results">
    <div class="postside"><div class="crop" style="position:relative"><i class="c3"></i><i class="c4"></i>${renderPost(p, s.players, net.faces)}
      <div class="voters" id="voters"></div><div id="stamp"></div></div></div>
    <div class="context panel"><div class="titlebar"><span class="ttl">The context</span><span class="spacer"></span><span class="wbtn">✕</span></div><div class="pbox">
      <div class="lbl">What they were actually asked</div>
      <div class="q hidden-until" id="r-q">${esc(p.question ?? '')}</div>
      <div class="a hidden-until" id="r-a">${pfp(s, p.author)}<div><small>${esc(author?.name ?? '')} answered</small><div class="bubble">${esc(p.answer)}</div></div></div>
      <div class="by hidden-until" id="r-by">${pfp(s, p.twister)}<span>Twisted by <b>${esc(twister?.name ?? '?')}</b></span><span class="pts" id="r-pts">+0</span></div>
    </div></div></div>`;
  const show = (id: string) => document.getElementById(id)?.classList.add('show');
  fitBox(scene.querySelector<HTMLElement>('.postside .crop'), scene.clientHeight - 30, 700);
  sfx.shutter();
  await line(LINE.question, 900, true);
  if (g !== gen) return;
  show('r-q');
  await line(p.question ?? '', 1400);
  if (g !== gen) return;
  show('r-a');
  sfx.pop();
  await line(p.answer, 1400);
  if (g !== gen) return;
  // Votes drop onto the post.
  const vt = document.getElementById('voters')!;
  for (const id of votes) {
    vt.insertAdjacentHTML('beforeend', pfp(s, id));
    sfx.pop(1 + vt.children.length * 0.08);
    await wait(260);
    if (g !== gen) return;
  }
  show('r-by');
  countUp(document.getElementById('r-pts')!, p.points ?? 0);
  if (p.points) sfx.points();
  void say(`${twister?.name ?? 'Someone'} twisted that one.`);
  await wait(900);
  if (g !== gen) return;
  const st = document.getElementById('stamp')!;
  if (p.trending) {
    st.innerHTML = `<div class="stamp hot">🔥 TRENDING</div>`;
    sfx.trending();
    void say(LINE.trending);
  } else if (!votes.length) {
    st.innerHTML = `<div class="stamp zero">0 votes</div>`;
    sfx.sad();
    void say(LINE.noVotes);
  }
}

function countUp(el: HTMLElement, to: number): void {
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 900);
    el.textContent = `+${Math.round(to * (1 - Math.pow(1 - k, 3))).toLocaleString()}`;
    if (k < 1) requestAnimationFrame(step);
  };
  step();
}

// ---- scores

function buildScores(s: OcState): void {
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const max = Math.max(1, ...rows.map((p) => p.score));
  scene.innerHTML = `<div class="scores"><div class="board panel"><div class="titlebar"><span class="ticon">${miniLogo()}</span><span class="ttl">Leaderboard: the damage so far</span><span class="spacer"></span><span class="wbtn">_</span><span class="wbtn">✕</span></div><div class="pbox">${rows.map((p, i) => `
    <div class="brow" style="animation-delay:${i * 0.08}s"><span class="rank">${i + 1}</span>${pfp(s, p.id)}<b>${esc(p.name)}</b>
      <div class="bar"><i data-w="${(p.score / max) * 100}" style="--c:${hueOf(p.avatar)}"></i></div>
      <span class="num">${p.score.toLocaleString()}${s.gains?.[p.id] ? `<span class="gain">+${s.gains[p.id]!.toLocaleString()}</span>` : ''}</span></div>`).join('')}</div></div></div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll<HTMLElement>('.bar i').forEach((b) => (b.style.width = `${b.dataset.w}%`))));
  sfx.points();
  void say(LINE.scores, true);
  if (rows[0]?.score) void say(`${rows[0].name} is in the lead.`);
}

// ---- final: Trending

function buildFinalWrite(s: OcState): void {
  const f = s.final!;
  scene.innerHTML = `<div class="final solo"><div class="crop"><i class="c3"></i><i class="c4"></i>${renderViral(f)}</div></div>`;
  fitBox(scene.querySelector<HTMLElement>('.final .crop'), scene.clientHeight - 20);
  sfx.notif();
  void say(LINE.finalPost, true);
  void say(f.caption);
}

function buildFinalVote(s: OcState): void {
  const f = s.final!;
  scene.innerHTML = `<div class="final"><div>${renderViral(f)}</div><div class="comments panel"><div class="titlebar"><span class="ttl">Comments (${f.comments.length})</span><span class="spacer"></span><span class="wbtn">✕</span></div><div class="pbox">${f.comments.map((c, i) => `
    <div class="cmt" style="animation-delay:${i * 0.08}s"><span class="anon">?</span><div><span class="who">Anonymous</span>${esc(c.text)}</div></div>`).join('')}</div></div></div>`;
  fitBox(scene.querySelector<HTMLElement>('.final > div:first-child'), scene.clientHeight - 20, 560);
  void say(LINE.likes, true);
}

async function buildFinalResults(s: OcState, g: number): Promise<void> {
  const f = s.final!;
  const sorted = [...f.comments].sort((a, b) => (a.likes?.length ?? 0) - (b.likes?.length ?? 0));
  scene.innerHTML = `<div class="final"><div>${renderViral(f)}</div><div class="comments panel"><div class="titlebar"><span class="ttl">Top comments</span><span class="spacer"></span><span class="wbtn">✕</span></div><div class="pbox" id="cmts"><span id="cmt-anchor"></span></div></div></div>`;
  fitBox(scene.querySelector<HTMLElement>('.final > div:first-child'), scene.clientHeight - 20, 560);
  const list = document.getElementById('cmts')!;
  void say(LINE.finalResults, true);
  sfx.riser(1);
  await wait(1600);
  // Fill bottom-up: the top comment ends up first.
  for (const c of sorted) {
    if (g !== gen) return;
    const who = pl(s, c.id);
    list.querySelector('#cmt-anchor')!.insertAdjacentHTML('afterend', `<div class="cmt ${c.top ? 'top' : ''}">${pfp(s, c.id)}<div><span class="who">${esc(who?.name ?? '')} · ${handle(who?.name ?? '')}</span>${esc(c.text)}</div><span class="hearts">♥ ${c.likes?.length ?? 0}</span></div>`);
    if (c.top) { sfx.trending(); void say(`Top comment goes to ${who?.name ?? 'them'}!`); }
    else sfx.pop();
    await wait(c.top ? 2200 : 1500);
  }
}

// ---- podium

function buildPodium(s: OcState): void {
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const place = [rows[1], rows[0], rows[2]];
  const heights = [190, 250, 140];
  const colors = ['#8b9bb4', '#f2b705', '#c8743a'];
  const nums = [2, 1, 3];
  scene.innerHTML = `<div class="podium"><div><h2 class="onpage zoomin" style="text-align:center">${esc(rows[0]?.name ?? '')} broke the internet</h2>
    <div class="steps">${place.map((p, i) => p ? `<div class="step">${pfp(s, p.id)}<b>${esc(p.name)}</b><span class="pts">${p.score.toLocaleString()} pts</span>
      <div class="block" style="height:${heights[i]}px;background:${colors[i]};animation-delay:${0.2 + i * 0.15}s">${nums[i]}</div></div>` : '<div class="step"></div>').join('')}</div>
    <div class="row" style="margin-top:26px"><button class="btn" id="again">Play again</button><button class="btn ghost" id="newroom">New room</button></div></div>
    <div class="confetti" id="confetti"></div></div>`;
  const cf = document.getElementById('confetti')!;
  for (let i = 0; i < 120; i++) {
    const c = document.createElement('i');
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = ['#e4246f', '#1b98cf', '#3eae25', '#f2a100', '#6b3fd4', '#fff'][i % 6]!;
    c.style.animationDuration = `${3 + Math.random() * 4}s`;
    c.style.animationDelay = `${Math.random() * 2}s`;
    cf.appendChild(c);
  }
  sfx.fanfare();
  if (rows[0]) void say(`And the winner is ${rows[0].name}!`, true);
  document.getElementById('again')!.onclick = () => net.send(OcMsg.Again);
  document.getElementById('newroom')!.onclick = () => { net.leave(); location.reload(); };
}

landing();
