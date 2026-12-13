import './crowd.css';
import QRCode from 'qrcode';
import { TcNet, errText } from './net';
import { music, onTalking, prepareLines, say, setMuted, isMuted, narratorOn, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { LINE, categoryLine, nameLines } from './voice-lines';
import { avatarHtml, esc, hostSvg, logoHtml, money, paddleSvg, ringHtml } from './art';
import { TC_MAX_BOTS, TC_MAX_PLAYERS, TC_MIN_PLAYERS, TcMsg, type TcEntry, type TcPlayer, type TcShow, type TcState } from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: the showboat's stage. Admiral Squawk emcees from the corner; jokes appear on
 * cards above the comic at the mic as they're performed; the crowd's votes come back as applause.
 */
const app = document.getElementById('app')!;
const net = new TcNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let joinUrl = '';
let qr = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;
let clockTotal = 20000;

document.querySelector('.backdrop')!.innerHTML = `<div class="sky"></div><div class="lights">${Array.from({ length: 26 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div><div class="river"></div><div class="paddle">${paddleSvg()}</div><div class="grain"></div>`;

app.innerHTML = `<div class="tc-screen"><div class="stage" id="stage">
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
document.getElementById('b-skip')!.onclick = () => net.send(TcMsg.Skip);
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
setInterval(() => { hostbox.classList.add('blink'); setTimeout(() => hostbox.classList.remove('blink'), 160); }, 3700);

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
    <p>Stand-up night on the river. Throw words in the pot, build jokes out of them, then tell them head-to-head while the crowd votes. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn gold" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a show on this screen</button>
      <a class="btn ghost" href="/tough-crowd/play/">Just play on this device</a>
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
    qr = await QRCode.toDataURL(`${joinUrl}?code=${net.state?.code ?? net.room?.roomId ?? ''}`, { margin: 1, width: 300, color: { dark: '#0f1c33', light: '#fbf4e4' } });
    if (net.state) render(net.state, null, true);
    sfx.horn();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');

async function resolveJoinUrl(): Promise<string> {
  const path = '/tough-crowd/play/';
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

const pl = (s: TcState, id: string | undefined): TcPlayer | undefined => s.players.find((p) => p.id === id);
const nm = (s: TcState, id: string | undefined) => esc(pl(s, id)?.name ?? '?');
const ROUND = ['', 'Round One · Showtime', 'Round Two · Top That', 'The Grand Finale'];

function render(s: TcState, prev: TcState | null, force = false): void {
  if (!joinUrl) return;
  const key = `${s.phase}|${s.round}|${s.show?.boutNo ?? ''}|${s.phase === 'act' ? s.show?.beat : ''}`;
  stage.dataset.phase = s.phase;
  if (key !== sceneKey || force) {
    const sameBout = prev?.show && s.show && prev.show.boutNo === s.show.boutNo && prev.round === s.round && prev.phase === 'act' && s.phase === 'act';
    sceneKey = key;
    gen++;
    if (!sameBout) quiet();
    clockTotal = Math.max(1000, net.remaining());
    lastTick = -1;
    build(s, prev, !!sameBout);
  } else update(s, prev);
  renderTop(s);
  renderTray(s);
  const mood: Mood | null = s.phase === 'lobby' || s.phase === 'intro' || s.phase === 'scores' || s.phase === 'podium' || s.phase === 'roundIntro' ? 'rag'
    : s.phase === 'words' || s.phase === 'write' || s.phase === 'topWrite' || s.phase === 'pick' ? 'think'
    : s.phase === 'vote' ? 'stage' : null;
  music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  if (prev && s.words.length > prev.words.length) sfx.plop();
  prepareNames(s);
}

const voiced = new Set<string>();
function prepareNames(s: TcState): void {
  for (const p of s.players) if (!voiced.has(p.name)) { voiced.add(p.name); prepareLines(nameLines(p.name)); }
}

function renderTop(s: TcState): void {
  if (s.phase === 'lobby') return void (top.innerHTML = '');
  const where = s.phase === 'podium' ? 'Curtain call'
    : s.phase === 'words' ? 'Filling the joke pot'
    : s.phase === 'write' ? 'The writers’ room'
    : s.phase === 'topWrite' ? 'Top That · writing'
    : s.phase === 'intro' ? 'Welcome aboard'
    : s.phase === 'scores' ? 'Scoreboard'
    : `${ROUND[s.round] ?? ''}${s.show && s.show.boutTotal > 1 ? ` · Bout ${s.show.boutNo} of ${s.show.boutTotal}` : ''}`;
  const k = `${where}|${s.code}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml('small')}<span class="where">${esc(where)}</span><span class="spacer"></span><span class="code">Join <b>${esc(s.code)}</b></span>`;
}

function renderTray(s: TcState): void {
  if (s.phase === 'lobby' || s.phase === 'podium' || s.phase === 'scores') return void (tray.innerHTML = '');
  const on = new Set(s.show?.entries.map((e) => e.performer) ?? []);
  const k = JSON.stringify([s.players.map((p) => [p.id, p.score, p.done, p.connected, p.wrote]), [...on], s.phase]);
  if (tray.dataset.k === k) return;
  tray.dataset.k = k;
  const showDone = ['words', 'pick', 'vote', 'topWrite'].includes(s.phase);
  tray.innerHTML = s.players.map((p) => {
    const sub = s.phase === 'write' ? `${'✎'.repeat(Math.min(p.wrote, s.jokesEach))}${'·'.repeat(Math.max(0, s.jokesEach - p.wrote))}` : `${money(p.score)} pts`;
    const done = (showDone && p.done) || (s.phase === 'write' && p.wrote >= s.jokesEach);
    return `<div class="chip ${on.has(p.id) && s.phase !== 'vote' ? 'hot' : ''} ${done ? 'done' : ''} ${!p.connected && !p.bot ? 'away' : ''}">${avatarHtml(p)}<div><b>${esc(p.name)}</b><small>${sub}</small></div></div>`;
  }).join('');
}

function frame(): void {
  requestAnimationFrame(frame);
  const s = net.state;
  if (!s) return;
  const left = net.remaining();
  const arc = document.getElementById('arc');
  if (arc) arc.setAttribute('stroke-dashoffset', String(301.6 * (1 - Math.min(1, left / clockTotal))));
  const t = document.getElementById('tleft');
  const sec = Math.ceil(left / 1000);
  if (t) t.textContent = s.deadline ? String(sec) : '';
  if (['words', 'write', 'pick', 'vote', 'topWrite'].includes(s.phase) && sec !== lastTick && sec <= 5 && sec > 0) { lastTick = sec; sfx.tick(sec <= 3); }
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ scenes

function build(s: TcState, prev: TcState | null, sameBout: boolean): void {
  const g = gen;
  switch (s.phase) {
    case 'lobby': return lobby(s);
    case 'intro':
      scene.innerHTML = `<div class="announce"><div class="plaque">${logoHtml('big')}
        <ol class="steps"><li><b>Fill the pot</b> Throw in words for a category.</li><li><b>Write</b> Pick a setup and a word, then write the punchline.</li><li><b>Perform</b> Tell your jokes head-to-head. The crowd votes.</li></ol></div></div>`;
      void speak(LINE.intro, g);
      return;
    case 'words':
      scene.innerHTML = `<div class="words"><div class="cat plaque"><small>The category is</small><h2>${esc(s.category ?? '')}</h2>${ringHtml()}</div><div class="pot" id="pot">${potHtml(s)}</div><p class="hint">Type words on your phones. Up to 5 each.</p></div>`;
      void (async () => { await speak(LINE.words, g); await speak(categoryLine(s.category ?? ''), g); })();
      return;
    case 'write':
    case 'topWrite':
      scene.innerHTML = `<div class="writers"><div class="plaque room"><h2>${s.phase === 'write' ? 'The Writers’ Room' : 'Top That!'}</h2><p>${s.phase === 'write' ? `Write ${s.jokesEach} jokes on your phone: pick a setup, pick a word from the pot, add your punchline.` : 'Each of you got somebody else’s joke. Same setup, write a better punchline.'}</p>${ringHtml()}</div>
        <div class="typewriters" id="tw">${typewriters(s)}</div>${s.phase === 'write' ? `<div class="pot faded">${potHtml(s)}</div>` : ''}</div>`;
      void speak(s.phase === 'write' ? LINE.write : LINE.topWrite, g);
      return;
    case 'roundIntro': {
      const rules = ['', 'Pick a joke and tell it out loud, head-to-head. The crowd votes for the funnier one.', 'Same setup, two punchlines: the original, and the one somebody wrote to top it.', 'Everyone’s best joke of the night. Everyone votes. Points are doubled.'][s.round]!;
      scene.innerHTML = `<div class="announce"><div class="plaque roundcard"><small>${s.round === 3 ? 'Last call' : `Round ${s.round}`}</small><h1>${['', 'Showtime', 'Top That', 'The Grand Finale'][s.round]}</h1><p>${rules}</p></div></div>`;
      sfx.horn();
      void speak([LINE.round1, LINE.round1, LINE.round2, LINE.round3][s.round] ?? '', g);
      return;
    }
    case 'pick':
      scene.innerHTML = `<div class="writers"><div class="plaque room"><h2>Choose your material</h2><p>${s.round === 3 ? 'Pick your best joke of the night.' : 'Pick the joke you’ll perform.'}</p>${ringHtml()}</div><div class="typewriters" id="tw">${typewriters(s)}</div></div>`;
      return;
    case 'act': return act(s, prev, g, sameBout);
    case 'vote': {
      const sh = s.show!;
      scene.innerHTML = `<div class="show vote">${cardsHtml(s, sh, 'vote')}<div class="votebar">${ringHtml()}<span>Vote on your phones!</span><b id="vcount"></b></div></div>`;
      updateVoteCount(s);
      void speak(LINE.vote, g);
      return;
    }
    case 'result': return result(s, g);
    case 'scores': {
      const ranked = [...s.players].sort((a, b) => b.score - a.score);
      const max = Math.max(1, ...ranked.map((p) => p.score));
      scene.innerHTML = `<div class="scores plaque">${ranked.map((p, i) => `<div class="srow" style="--i:${i}">${avatarHtml(p)}<b>${esc(p.name)}</b><div class="sbar"><i style="width:${(p.score / max) * 100}%"></i></div><span>${money(p.score)}</span></div>`).join('')}</div>`;
      void speak(LINE.scores, g);
      return;
    }
    case 'podium': return podium(s, g);
  }
}

function update(s: TcState, prev: TcState | null): void {
  if (s.phase === 'lobby') return lobby(s);
  if (s.phase === 'words') { const pot = document.getElementById('pot'); if (pot) pot.innerHTML = potHtml(s); }
  if (s.phase === 'write' || s.phase === 'topWrite' || s.phase === 'pick') { const tw = document.getElementById('tw'); if (tw) tw.innerHTML = typewriters(s); }
  if (s.phase === 'vote') updateVoteCount(s);
  if (prev && ['pick', 'vote', 'topWrite'].includes(s.phase) && s.players.filter((p) => p.done).length > prev.players.filter((p) => p.done).length) sfx.lock();
  if (prev && s.phase === 'write' && s.players.reduce((a, p) => a + p.wrote, 0) > prev.players.reduce((a, p) => a + p.wrote, 0)) sfx.lock();
}

function potHtml(s: TcState): string {
  return s.words.map((w, i) => `<span class="word" style="--r:${((i * 37) % 11) - 5}deg">${esc(w)}</span>`).join('');
}

function typewriters(s: TcState): string {
  return s.players.map((p) => {
    const need = s.phase === 'write' ? s.jokesEach : 1;
    const got = s.phase === 'write' ? p.wrote : p.done ? 1 : 0;
    return `<div class="tw ${got >= need ? 'fin' : ''}">${avatarHtml(p)}<b>${esc(p.name)}</b><div class="pages">${Array.from({ length: need }, (_, i) => `<i class="${i < got ? 'on' : ''}"></i>`).join('')}</div></div>`;
  }).join('');
}

function lobby(s: TcState): void {
  const seats = Array.from({ length: TC_MAX_PLAYERS }, (_, i) => s.players[i]);
  const humans = s.players.filter((p) => !p.bot).length;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.name, p.avatar, p.vip, p.connected]), s.config]);
  if (scene.dataset.k === k && scene.querySelector('.lobby')) return;
  scene.dataset.k = k;
  const enough = s.players.length >= TC_MIN_PLAYERS;
  scene.innerHTML = `<div class="lobby">
    <div class="joinbox plaque">
      <div class="jl">Come aboard at</div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="jrow"><img class="qr" src="${qr}" alt=""/><div><div class="jl">Room code</div><div class="bigcode">${esc(s.code)}</div></div></div>
    </div>
    <div class="seats">${seats.map((p, i) => p ? `<div class="seat in" style="--i:${i}">${avatarHtml(p)}<b>${esc(p.name)}</b>${p.vip ? '<span class="crown">⚓</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</div>` : `<div class="seat empty"><span>${i + 1}</span></div>`).join('')}</div>
    <div class="ctl">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Show</span><button id="b-short" class="${s.config.length === 'short' ? 'on' : ''}">Short</button><button id="b-long" class="${s.config.length === 'long' ? 'on' : ''}">Long</button></div>
      <div class="grp"><span>Jokes read by</span><button id="b-self" class="${s.config.hostReads ? '' : 'on'}">You, out loud</button><button id="b-host" class="${s.config.hostReads ? 'on' : ''}">The Admiral</button></div>
      <button class="btn gold" id="b-start" ${enough ? '' : 'disabled'}>${enough ? 'Cast off!' : `Need ${TC_MIN_PLAYERS}+ comics`}</button>
    </div>
  </div>`;
  const cfg = (c: Partial<TcState['config']>) => net.send(TcMsg.Config, c);
  document.getElementById('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  document.getElementById('b-more')!.onclick = () => cfg({ bots: Math.min(TC_MAX_BOTS, TC_MAX_PLAYERS - humans, s.config.bots + 1) });
  document.getElementById('b-short')!.onclick = () => cfg({ length: 'short' });
  document.getElementById('b-long')!.onclick = () => cfg({ length: 'long' });
  document.getElementById('b-self')!.onclick = () => cfg({ hostReads: false });
  document.getElementById('b-host')!.onclick = () => cfg({ hostReads: true });
  document.getElementById('b-start')!.onclick = () => { unlockAudio(); net.send(TcMsg.Start); };
  if (!greeted) { greeted = true; void speak(LINE.lobby); }
}
let greeted = false;

/** Joke cards for a bout. `mode`: live performance, voting, or results. */
function cardsHtml(s: TcState, sh: TcShow, mode: 'act' | 'vote' | 'result'): string {
  const cur = sh.beats[sh.beat];
  const L = 'ABCDEFGH';
  const card = (e: TcEntry, k: number, withSetup: boolean) => {
    const live = mode === 'act' && cur?.entry === k;
    const won = mode === 'result' && sh.winners?.includes(k);
    const lost = mode === 'result' && !won;
    const setup = withSetup ? `<p class="setup">${e.setup ? esc(e.setup) : '<span class="tbd">…</span>'}</p>` : '';
    const punch = `<p class="punch">${e.punch ? esc(e.punch) : mode === 'act' && e.setup ? '<span class="tbd">…</span>' : ''}</p>`;
    const foot = mode === 'result'
      ? `<div class="res"><span class="nv">${e.votes ?? 0} vote${e.votes === 1 ? '' : 's'}</span><span class="who">${(e.voters ?? []).map((v) => avatarHtml(pl(s, v), 'mini')).join('')}</span><span class="pts">+${money(e.points ?? 0)}</span></div>`
      : '';
    return `<div class="jcard ${live ? 'live' : ''} ${won ? 'won' : ''} ${lost ? 'lost' : ''} ${e.topper ? 'topper' : ''}" style="--i:${k}">
      <div class="by">${mode === 'vote' ? `<b class="ltr">${L[k]}</b>` : ''}${avatarHtml(pl(s, e.performer), 'mini')}<span>${nm(s, e.performer)}${e.topper ? ' · topper' : ''}${e.house ? ' · house joke' : ''}</span></div>
      ${setup}${punch}${foot}</div>`;
  };
  if (sh.shared) {
    const e0 = sh.entries[0]!;
    return `<div class="cards shared"><div class="setupcard"><p class="setup">${e0.setup ? esc(e0.setup) : '…'}</p><small>Setup by ${nm(s, e0.performer)}</small></div><div class="punches">${sh.entries.map((e, k) => card(e, k, false)).join('')}</div></div>`;
  }
  const n = sh.entries.length;
  if (mode === 'act' && n > 3) {
    const k = cur?.entry ?? 0;
    return `<div class="cards solo">${card(sh.entries[k]!, k, true)}<div class="queue">${sh.entries.map((e, i) => `<span class="${i < k ? 'did' : i === k ? 'now' : ''}">${avatarHtml(pl(s, e.performer), 'mini')}</span>`).join('')}</div></div>`;
  }
  return `<div class="cards n${n}">${sh.entries.map((e, k) => card(e, k, true)).join('')}</div>`;
}

function act(s: TcState, _prev: TcState | null, g: number, sameBout: boolean): void {
  const sh = s.show!;
  const b = sh.beats[sh.beat]!;
  const p = pl(s, b.performer);
  scene.innerHTML = `<div class="show act">${cardsHtml(s, sh, 'act')}
    <div class="mic"><div class="spot"></div>${avatarHtml(p, 'perf')}<div class="stand"></div><div class="nametag">${esc(p?.name ?? '')}</div></div>
    <div class="cue">${b.host ? '🦜 The Admiral reads it' : b.kind === 'setup' ? `🎤 ${esc(p?.name ?? '')}, tell the setup!` : '🎤 …and the punchline!'}</div></div>`;
  void (async () => {
    const firstOfEntry = b.kind === 'setup' || (sh.shared && sh.beat > 0);
    if (!sameBout && sh.beat === 0) await speak(`${p?.name ?? ''}, you’re up!`, g);
    else if (firstOfEntry && b.kind === 'punch' && sh.shared && sh.entries[1]?.performer === b.performer && !b.host) await speak(`${p?.name ?? ''}, you’re up!`, g);
    if (g !== gen) return;
    if (b.host) {
      if (b.kind === 'setup') quiet();
      await speak(b.text, g, false);
      if (b.kind === 'punch' && g === gen) { sfx.rimshot(); }
    } else if (b.kind === 'punch') {
      await wait(1100);
      if (g === gen) sfx.rimshot();
    } else quiet();
  })();
}

function updateVoteCount(s: TcState): void {
  const el = document.getElementById('vcount');
  if (!el) return;
  const voters = s.players.filter((p) => p.done).length;
  el.textContent = voters ? `${voters} vote${voters === 1 ? '' : 's'} in` : '';
}

function result(s: TcState, g: number): void {
  const sh = s.show!;
  const total = sh.entries.reduce((a, e) => a + (e.votes ?? 0), 0);
  scene.innerHTML = `<div class="show result">${cardsHtml(s, sh, 'result')}${sh.ovation ? '<div class="ovation">STANDING OVATION!</div>' : ''}</div>`;
  void (async () => {
    await wait(500);
    if (g !== gen) return;
    if (!total) { sfx.crickets(); await speak(LINE.crickets, g); return; }
    sfx.applause(sh.ovation ? 1 : 0.55);
    sfx.coins();
    const w = sh.winners ?? [];
    if (sh.ovation) await speak(LINE.ovation, g);
    if (w.length > 1) await speak(LINE.tie, g);
    else if (w.length === 1) await speak(`${pl(s, sh.entries[w[0]!]!.performer)?.name ?? ''} takes it!`, g);
  })();
}

function podium(s: TcState, g: number): void {
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const w = pl(s, s.winner) ?? ranked[0];
  scene.innerHTML = `<div class="podium">
    <div class="winner plaque"><div class="spot"></div>${w ? avatarHtml(w, 'huge') : ''}<div class="wname">${esc(w?.name ?? '')}</div><div class="wsub">Funniest comic on the river</div><div class="wpts">${money(w?.score ?? 0)} pts</div></div>
    <div class="left">${ranked.filter((p) => p !== w).map((p, i) => `<div class="row" style="--i:${i}">${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${money(p.score)}</span></div>`).join('')}
      <div class="again"><button class="btn gold" id="b-again">Another show</button></div></div>
  </div>`;
  document.getElementById('b-again')!.onclick = () => net.send(TcMsg.Again);
  sfx.fanfare();
  void (async () => {
    await speak(LINE.podium, g);
    if (w) await speak(`${w.name} is the funniest comic on the river!`, g);
  })();
}

landing();
