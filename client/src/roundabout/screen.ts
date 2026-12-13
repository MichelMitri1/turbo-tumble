import './roundabout.css';
import QRCode from 'qrcode';
import { RbNet, errText } from './net';
import { avatarHtml, hueOf } from '../ooc/avatar';
import { music, onTalking, prepareLines, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { CATS } from './content';
import { CAT_LINE, LINE, itWas, nameLines } from './voice-lines';
import { FINAL_ROUND, RB_MAX_BOTS, RB_MAX_PLAYERS, RB_MIN_PLAYERS, RbMsg, type RbPlayer, type RbState } from './protocol';
import { catBadge, esc, logoHtml, pips, sentenceHtml, signSvg } from './ui';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: hosts the room and runs the show. During a turn it's the board — the presenter's
 * sentences stack up as paper strips with word tiles flipping in, guesses stream down the side, and
 * the roundabout sign doubles as the clock. Everyone plays on their phones.
 */
const app = document.getElementById('app')!;
const net = new RbNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let joinUrl = '';
let qr = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;

function mountBackdrop(): void {
  const rings = (n: number, w: number) => `<svg viewBox="0 0 200 200">${Array.from({ length: n }, (_, i) => {
    const r = 20 + i * (78 / n);
    const dash = i % 2 ? `stroke-dasharray="${(r * 0.35).toFixed(1)} ${(r * 0.18).toFixed(1)}"` : '';
    return `<circle cx="100" cy="100" r="${r.toFixed(1)}" fill="none" stroke="${i % 3 === 0 ? '#f4b43a' : '#5cc7a8'}" stroke-opacity="${(0.1 + (i % 3) * 0.05).toFixed(2)}" stroke-width="${w}" ${dash}/>`;
  }).join('')}${Array.from({ length: 12 }, (_, i) => `<polygon transform="rotate(${i * 30} 100 100)" points="100,3 106,9 100,15" fill="#f4b43a" fill-opacity=".18"/>`).join('')}</svg>`;
  document.querySelector('.backdrop')!.innerHTML = `<div class="rings">${rings(9, 0.8)}</div><div class="rings2">${rings(6, 1.2)}</div><div class="grain"></div>`;
}
mountBackdrop();

app.innerHTML = `<div class="rb-screen"><div class="stage" id="stage">
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
  <div class="tray" id="tray"></div>
</div></div>
<div class="corner">
  <button id="b-mute" title="Sound">🔊</button>
  <button id="b-voice" title="Host voice">🗣️</button>
  <button id="b-skip" title="Skip ahead (host)">⏭</button>
  <button id="b-fs" title="Full screen">⛶</button>
</div>`;
const stage = document.getElementById('stage')!;
const top = document.getElementById('top')!;
const scene = document.getElementById('scene')!;
const tray = document.getElementById('tray')!;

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
document.getElementById('b-skip')!.onclick = () => net.send(RbMsg.Skip);
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());
corner();

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

// The sign spins faster while the host is talking.
onTalking((on) => document.querySelectorAll<SVGGElement>('.big-sign .spin').forEach((g) => (g.style.animationDuration = on ? '1.4s' : '')));

// ------------------------------------------------------------------ landing / connect

function landing(err = ''): void {
  sceneKey = '';
  gen++;
  music(null);
  top.innerHTML = '';
  tray.innerHTML = '';
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="center landing"><div>
    ${logoHtml('stack')}
    <p>One of you gets a secret. Describe it using only the words you’re given, while everyone else races to guess. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn red" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a game on this screen</button>
      <a class="btn ghost" href="/roundabout/play/">Just play on this device</a>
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
  scene.innerHTML = `<div class="center"><div class="rb-logo stack" style="font-size:60px"><span class="sign">${signSvg()}</span></div></div>`;
  try {
    [joinUrl] = await Promise.all([resolveJoinUrl(), connect()]);
    qr = await QRCode.toDataURL(`${joinUrl}?code=${net.state?.code ?? net.room?.roomId ?? ''}`, { margin: 1, width: 340, color: { dark: '#10262b', light: '#fff3dc' } });
    if (net.state) render(net.state, null, true);
    sfx.whirl();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onFaces = () => { if (net.state) { renderTray(net.state); if (net.state.phase === 'lobby') lobbySeats(net.state); } };
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');

async function resolveJoinUrl(): Promise<string> {
  const path = '/roundabout/play/';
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

const pl = (s: RbState, id: string | undefined): RbPlayer | undefined => s.players.find((p) => p.id === id);
const pfp = (s: RbState, id: string | undefined) => avatarHtml(pl(s, id), net.faces);
const ROUND_NAME = (s: RbState) => (s.round === FINAL_ROUND ? 'Rush Hour' : s.round === 2 ? 'Round Two' : 'Round One');

function render(s: RbState, prev: RbState | null, force = false): void {
  if (!joinUrl) return;
  const key = `${s.phase}|${s.round}|${s.turnNo}|${s.rapid?.idx ?? ''}`;
  if (key !== sceneKey || force) {
    sceneKey = key;
    gen++;
    build(s);
  } else update(s, prev);
  renderTop(s);
  renderTray(s);
  const mood: Mood | null = s.phase === 'lobby' || s.phase === 'scores' ? 'lobby' : s.phase === 'describe' || s.phase === 'pick' ? 'think' : s.phase === 'rapid' ? 'rapid' : null;
  music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  prepareNames(s);
}

const voicedNames = new Set<string>();
function prepareNames(s: RbState): void {
  for (const p of s.players) if (!voicedNames.has(p.name)) { voicedNames.add(p.name); prepareLines(nameLines(p.name)); }
}

function renderTop(s: RbState): void {
  if (s.phase === 'lobby') return void (top.innerHTML = '');
  const where = s.phase === 'podium' ? 'Final scores'
    : s.round === FINAL_ROUND ? `Rush Hour${s.rapid ? ` · ${s.rapid.idx + 1} of ${s.rapid.total}` : ''}`
    : `${ROUND_NAME(s)}${['pick', 'describe', 'reveal'].includes(s.phase) ? ` · Turn ${s.turnNo + 1} of ${s.turns}` : ''}`;
  const k = `${where}|${s.code}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml()}<span class="where">${esc(where)}</span><span class="spacer"></span><span class="code">Join <b>${esc(s.code)}</b></span>`;
}

function renderTray(s: RbState): void {
  if (s.phase === 'lobby' || s.phase === 'podium' || s.phase === 'intro') return void (tray.innerHTML = '');
  const presenter = s.phase === 'pick' || s.phase === 'describe' ? s.turn?.presenter : undefined;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.score, p.done, p.connected]), presenter, Object.keys(net.faces).length]);
  if (tray.dataset.k === k) return;
  tray.dataset.k = k;
  tray.innerHTML = s.players.map((p) => `<div class="chip ${p.id === presenter ? 'hot' : ''} ${s.phase === 'rapid' && p.done ? 'done' : ''} ${!p.connected ? 'away' : ''}" data-id="${p.id}">${pfp(s, p.id)}<div><b>${esc(p.name)}</b><small>${p.score.toLocaleString()} pts</small></div></div>`).join('');
}

/** Timer: the roundabout sign's ring empties. */
function frame(): void {
  requestAnimationFrame(frame);
  const s = net.state;
  const arc = document.getElementById('arc');
  if (!s || !arc) return;
  const left = net.remaining();
  const total = s.phase === 'describe' ? s.config.turnTime * 1000 : Number(arc.dataset.total) || 60000;
  arc.setAttribute('stroke-dashoffset', String(289 * (1 - Math.min(1, left / total))));
  const sec = Math.ceil(left / 1000);
  const t = document.getElementById('tleft');
  if (t) t.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const urgent = sec <= 10 && sec > 0;
  document.getElementById('timer')?.classList.toggle('urgent', urgent);
  if (urgent && sec !== lastTick) { lastTick = sec; sfx.tick(sec <= 5); }
}
requestAnimationFrame(frame);

const timerHtml = (total = 0) => `<div class="sign-timer" id="timer"><svg viewBox="0 0 100 100" style="overflow:visible">
  <circle class="ring" cx="50" cy="50" r="46"/><circle class="arc" id="arc" data-total="${total}" cx="50" cy="50" r="46" stroke-dasharray="289"/>
  <g transform="translate(14 14) scale(.72)">${signSvg().replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g></svg><b id="tleft"></b></div>`;

function build(s: RbState): void {
  scene.innerHTML = '';
  switch (s.phase) {
    case 'lobby': return buildLobby(s);
    case 'intro': return buildIntro(s);
    case 'pick': return buildPick(s);
    case 'describe': return buildBoard(s);
    case 'reveal': return buildReveal(s);
    case 'scores': return buildScores(s);
    case 'rapid': return buildBoard(s);
    case 'rapid-reveal': return buildRapidReveal(s);
    case 'podium': return buildPodium(s);
  }
}

/** Incremental updates within a scene (new sentences, guesses). */
function update(s: RbState, prev: RbState | null): void {
  if (s.phase === 'lobby') return lobbySeats(s);
  if (s.phase === 'describe' || s.phase === 'rapid') updateBoard(s, prev);
}

// ---- lobby

function buildLobby(s: RbState): void {
  scene.innerHTML = `<div class="lobby">
    <div class="left">
      ${logoHtml()}
      <div class="how">
        <div><b>1</b><span>One player gets a secret person, place, thing or story.</span></div>
        <div><b>2</b><span>They describe it using only sentences like “It’s a <span class="tile">huge</span> <span class="tile">tower</span>.”</span></div>
        <div><b>3</b><span>Everyone else guesses. Fast guesses score big — for both of you.</span></div>
      </div>
      <div class="joincard"><div style="flex:1"><div class="url">On your phone, go to<b>${esc(joinUrl.replace(/^https?:\/\//, ''))}</b></div><div class="codebig">${esc(s.code)}</div></div><img src="${qr}" alt="QR code"/></div>
    </div>
    <div class="right"><div class="seats" id="seats"></div><div id="hostbar"></div></div>
  </div>`;
  lobbySeats(s);
}

function lobbySeats(s: RbState): void {
  const seats = document.getElementById('seats');
  if (!seats) return;
  const cells: string[] = [];
  for (let i = 0; i < RB_MAX_PLAYERS; i++) {
    const p = s.players[i];
    cells.push(p
      ? `<div class="seat on">${pfp(s, p.id)}<div><b>${esc(p.name)}</b><small>${p.bot ? 'bot' : 'ready'}</small></div>${p.vip ? '<span class="vip">VIP</span>' : ''}</div>`
      : `<div class="seat">${i < RB_MIN_PLAYERS ? 'Waiting for a player…' : 'Open seat'}</div>`);
  }
  seats.innerHTML = cells.join('');
  const humans = s.players.filter((p) => !p.bot).length;
  const bar = document.getElementById('hostbar')!;
  const k = JSON.stringify([s.config, s.players.length, humans, s.smartAvailable]);
  if (bar.dataset.k === k) return;
  bar.dataset.k = k;
  bar.innerHTML = `<div class="hostbar">
    <span>Bots</span><span class="stepper"><button id="bot-">−</button><b>${s.config.bots}</b><button id="bot+">+</button></span>
    ${s.smartAvailable ? `<label><input type="checkbox" id="smart" ${s.config.smartBots ? 'checked' : ''}/> Smart bots</label>` : ''}
    <label>Turn <select id="tt">${[60, 90, 120, 150].map((t) => `<option ${t === s.config.turnTime ? 'selected' : ''} value="${t}">${t}s</option>`).join('')}</select></label>
    <label>Rounds <select id="rr">${[1, 2].map((t) => `<option ${t === s.config.rounds ? 'selected' : ''} value="${t}">${t}</option>`).join('')}</select></label>
    <span class="grow"></span>
    ${s.players.length >= RB_MIN_PLAYERS ? `<button class="btn" id="start">Everybody’s in</button>` : `<span class="note">Needs ${RB_MIN_PLAYERS} players (add a bot).</span>`}
  </div>`;
  const cfg = (c: object) => net.send(RbMsg.Config, c);
  document.getElementById('bot-')!.onclick = () => cfg({ bots: Math.max(0, s.config.bots - 1) });
  document.getElementById('bot+')!.onclick = () => cfg({ bots: Math.min(RB_MAX_BOTS, s.config.bots + 1) });
  const sm = document.getElementById('smart') as HTMLInputElement | null;
  if (sm) sm.onchange = () => cfg({ smartBots: sm.checked });
  const tt = document.getElementById('tt') as HTMLSelectElement;
  tt.onchange = () => cfg({ turnTime: Number(tt.value) });
  const rr = document.getElementById('rr') as HTMLSelectElement;
  rr.onchange = () => cfg({ rounds: Number(rr.value) });
  const st = document.getElementById('start');
  if (st) st.onclick = () => { unlockAudio(); net.send(RbMsg.Start); };
}

// ---- intro

function buildIntro(s: RbState): void {
  const final = s.round === FINAL_ROUND;
  const text = final ? LINE.final : LINE.intro[s.round] ?? '';
  scene.innerHTML = `<div class="intro"><div>
    <div class="big-sign">${signSvg()}</div>
    <h1>${esc(ROUND_NAME(s))}</h1>
    <div class="sub">${final ? 'I describe. You all guess.' : s.round === 2 ? 'Double points' : `Everybody describes ${s.config.rounds === 1 ? 'once' : 'once a round'}`}</div>
    <div class="say">${esc(text)}</div></div></div>`;
  sfx.whirl();
  void say(text, true);
}

// ---- pick

function buildPick(s: RbState): void {
  const p = pl(s, s.turn?.presenter);
  scene.innerHTML = `<div class="pick"><div class="who">${pfp(s, p?.id)}
    <h2>${esc(p?.name ?? '')} is up</h2><p>Choosing something to describe…</p>
    <div class="cards">${(['thing', 'person', 'place'] as const).map((c) => `<div class="fcard" style="--c:${CATS[c].color}"><div><i>?</i><span>secret</span></div></div>`).join('')}</div></div></div>`;
  sfx.whirl();
  if (p) void say(`${p.name} ${LINE.pick}`, true);
}

// ---- the board: describe + rapid

let shownSentences = 0;
let shownGuesses = 0;
let saidClose = false;

function boardData(s: RbState) {
  if (s.phase === 'rapid') return { sentences: s.rapid!.sentences, guesses: s.rapid!.guesses, cat: s.rapid!.cat, diff: 0 };
  return { sentences: s.turn!.sentences, guesses: s.turn!.guesses, cat: s.turn!.cat, diff: s.turn!.diff };
}

function buildBoard(s: RbState): void {
  const rapid = s.phase === 'rapid';
  const d = boardData(s);
  const p = pl(s, s.turn?.presenter);
  scene.innerHTML = `<div class="board">
    <div class="main">
      <div class="bhead">${rapid ? `<div class="pfp" style="--hue:#ef5a3c">${signSvg()}</div>` : pfp(s, p?.id)}
        <h2><small>${rapid ? `Rush Hour · ${s.rapid!.idx + 1} of ${s.rapid!.total}` : 'Now describing'}</small>${rapid ? 'Everybody guess!' : esc(p?.name ?? '')}</h2>
        ${catBadge(d.cat)}${d.diff ? pips(d.diff) : ''}</div>
      <div class="sentences" id="sents"></div>
    </div>
    <div class="side">
      <div class="timerwrap">${timerHtml(rapid ? s.deadline - s.now : 0)}<div class="meta"><span class="lbl">${rapid ? 'Solved' : 'Guesses'}</span>${rapid ? `<div class="solvedlist" id="solved"></div>` : `<span style="font:italic 700 22px var(--serif);color:var(--mute)">Type yours on your phone</span>`}</div></div>
      <div class="guesses" id="guesses"></div>
    </div></div>`;
  shownSentences = 0;
  shownGuesses = 0;
  saidClose = false;
  if (rapid) {
    if (s.rapid!.idx > 0) void say(LINE.rapidNext, true);
    void say(CAT_LINE[d.cat], s.rapid!.idx === 0);
  } else {
    sfx.flip();
    void say(CAT_LINE[d.cat], true);
  }
  updateBoard(s, null);
}

function updateBoard(s: RbState, prev: RbState | null): void {
  const d = boardData(s);
  const box = document.getElementById('sents');
  const gbox = document.getElementById('guesses');
  if (!box || !gbox) return;
  if (d.sentences.length !== shownSentences || !box.firstChild) {
    const fresh = d.sentences.slice(shownSentences);
    shownSentences = d.sentences.length;
    if (!d.sentences.length) {
      box.innerHTML = `<div class="waitclue">${s.phase === 'rapid' ? 'Here comes the first clue' : 'Waiting for the first clue'}<div class="dots"><i></i><i></i><i></i></div></div>`;
    } else {
      const last = d.sentences.slice(-6);
      box.innerHTML = last.map((x, i) => {
        const isNew = fresh.includes(x);
        const tilt = ((x.n * 37) % 7) / 10 - 0.3;
        return `<div class="strip ${i < last.length - 1 ? 'old' : ''} ${isNew ? 'new' : ''}" style="--tilt:${tilt.toFixed(2)}deg"><span class="num">${d.sentences.indexOf(x) + 1}</span>${sentenceHtml(x, s.players, net.faces, isNew)}</div>`;
      }).join('');
      for (const x of fresh) {
        sfx.slide();
        const tiles = x.parts.filter((p) => p.w || p.g).length;
        for (let i = 0; i < tiles; i++) setTimeout(() => sfx.tile(1 + i * 0.12), 250 + i * 280);
        void say(x.text);
      }
    }
  }
  if (d.guesses.length !== shownGuesses || !gbox.firstChild) {
    const fresh = d.guesses.slice(shownGuesses);
    shownGuesses = d.guesses.length;
    gbox.innerHTML = [...d.guesses].reverse().slice(0, 14).map((g) => `<div class="gp ${g.close ? 'close' : ''}" style="${fresh.includes(g) ? '' : 'animation:none'}">${pfp(s, g.id)}<span>${esc(g.text)}</span></div>`).join('');
    if (fresh.length && prev) {
      if (fresh.some((g) => g.close)) {
        sfx.close();
        if (!saidClose) { saidClose = true; void say(LINE.close); }
      } else sfx.guess();
    }
  }
  if (s.phase === 'rapid') {
    const sol = document.getElementById('solved')!;
    const ids = s.rapid!.solved;
    if (sol.childElementCount !== ids.length) {
      const before = sol.childElementCount;
      sol.innerHTML = ids.map((id, i) => `<span class="s" style="${i < before ? 'animation:none' : ''}">${pfp(s, id)}${i + 1}. ${esc(pl(s, id)?.name ?? '')}</span>`).join('');
      if (ids.length > before) {
        sfx.correct();
        const who = pl(s, ids.at(-1));
        if (who && before === 0) void say(`${who.name} got it!`);
        tray.querySelector(`[data-id="${ids.at(-1)}"]`)?.classList.add('bump');
      }
    }
  }
}

// ---- reveal

function buildReveal(s: RbState): void {
  const t = s.turn!;
  const solver = pl(s, t.solvedBy);
  const presenter = pl(s, t.presenter);
  const rows = Object.entries(t.points ?? {}).sort((a, b) => b[1] - a[1]);
  const role = (id: string) => (id === t.solvedBy ? 'guessed it' : id === t.presenter ? 'described it' : 'helpful guess');
  scene.innerHTML = `<div class="reveal"><div>
    <div class="answer-card"><div class="inner" style="--c:${CATS[t.cat].color}"><div class="lbl">${esc(presenter?.name ?? '')} was describing</div><h1>${esc(t.answer ?? '')}</h1>
      <p>${solver ? `${esc(solver.name)} got it in ${t.secs ?? 0} seconds` : t.gaveUp ? 'They gave up' : 'Nobody got it'} · ${t.sentences.length} sentence${t.sentences.length === 1 ? '' : 's'}</p></div></div>
    ${rows.length ? `<div class="pts-rows">${rows.map(([id, n], i) => `<div class="pts-row" style="animation-delay:${0.9 + i * 0.15}s">${pfp(s, id)}<div><b>${esc(pl(s, id)?.name ?? '')}</b><small>${role(id)}</small></div><span class="n">+${n.toLocaleString()}</span></div>`).join('')}</div>`
      : `<div class="stamp">${t.gaveUp ? 'Gave up' : 'Time’s up'}</div>`}
  </div></div>`;
  sfx.flip();
  if (solver) {
    sfx.correct();
    setTimeout(() => sfx.points(), 1000);
    void say(`${solver.name} got it!`, true);
    void say(itWas(t.answer ?? ''));
  } else {
    sfx.miss();
    void say(t.gaveUp ? LINE.gaveUp : LINE.timeUp, true);
    void say(itWas(t.answer ?? ''));
  }
}

function buildRapidReveal(s: RbState): void {
  const r = s.rapid!;
  scene.innerHTML = `<div class="reveal"><div>
    <div class="answer-card"><div class="inner" style="--c:${CATS[r.cat].color}"><div class="lbl">Rush Hour · ${r.idx + 1} of ${r.total}</div><h1>${esc(r.answer ?? '')}</h1>
      <p>${r.solved.length ? `${r.solved.length} of ${s.players.length} got it` : 'Nobody got it'}</p></div></div>
    ${r.solved.length ? `<div class="pts-rows">${r.solved.map((id, i) => `<div class="pts-row" style="animation-delay:${0.9 + i * 0.12}s">${pfp(s, id)}<div><b>${esc(pl(s, id)?.name ?? '')}</b><small>${['1st', '2nd', '3rd'][i] ?? `${i + 1}th`}</small></div><span class="n">+${(r.points?.[id] ?? 0).toLocaleString()}</span></div>`).join('')}</div>` : `<div class="stamp">Nobody!</div>`}
  </div></div>`;
  sfx.flip();
  if (r.solved.length) sfx.points();
  else sfx.miss();
  void say(itWas(r.answer ?? ''), true);
}

// ---- scores

function buildScores(s: RbState): void {
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const max = Math.max(1, ...rows.map((p) => p.score));
  scene.innerHTML = `<div class="scores"><div class="lb"><h2>The standings</h2>${rows.map((p, i) => `
    <div class="brow" style="animation-delay:${i * 0.08}s"><span class="rank">${i + 1}</span>${pfp(s, p.id)}<b>${esc(p.name)}</b>
      <div class="bar"><i data-w="${(p.score / max) * 100}" style="--c:${hueOf(p.avatar)}"></i></div>
      <span class="num">${p.score.toLocaleString()}${s.gains?.[p.id] ? `<span class="gain">+${s.gains[p.id]!.toLocaleString()}</span>` : ''}</span></div>`).join('')}</div></div>`;
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll<HTMLElement>('.bar i').forEach((b) => (b.style.width = `${b.dataset.w}%`))));
  sfx.points();
  void say(LINE.scores, true);
  if (rows[0]?.score) void say(`${rows[0].name} is in the lead.`);
}

// ---- podium

function buildPodium(s: RbState): void {
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const place = [rows[1], rows[0], rows[2]];
  const heights = [180, 240, 130];
  const colors = ['#5cc7a8', '#f4b43a', '#ef5a3c'];
  const nums = [2, 1, 3];
  scene.innerHTML = `<div class="podium"><div><h2>${esc(rows[0]?.name ?? '')} wins!</h2>
    <div class="steps">${place.map((p, i) => p ? `<div class="step">${pfp(s, p.id)}<b>${esc(p.name)}</b><span class="pts">${p.score.toLocaleString()} pts</span>
      <div class="block" style="height:${heights[i]}px;background:${colors[i]};animation-delay:${0.2 + i * 0.15}s">${nums[i]}</div></div>` : '<div class="step"></div>').join('')}</div>
    <div class="row" style="margin-top:26px"><button class="btn" id="again">Play again</button><button class="btn ghost" id="newroom">New room</button></div></div>
    <div class="confetti" id="confetti"></div></div>`;
  const cf = document.getElementById('confetti')!;
  for (let i = 0; i < 110; i++) {
    const c = document.createElement('i');
    c.style.left = `${Math.random() * 100}%`;
    c.style.background = ['#ef5a3c', '#f4b43a', '#5cc7a8', '#8f7cf0', '#fff3dc'][i % 5]!;
    c.style.animationDuration = `${3 + Math.random() * 4}s`;
    c.style.animationDelay = `${Math.random() * 2}s`;
    cf.appendChild(c);
  }
  sfx.fanfare();
  if (rows[0]) void say(`And the winner is ${rows[0].name}!`, true);
  document.getElementById('again')!.onclick = () => net.send(RbMsg.Again);
  document.getElementById('newroom')!.onclick = () => { net.leave(); location.reload(); };
}

void wait;
landing();
