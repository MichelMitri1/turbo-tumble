import './bars.css';
import QRCode from 'qrcode';
import { BfNet, errText } from './net';
import { audioCtx, ctxTimeFor, isMuted, music, narratorOn, onTalking, prepareLines, rap, renderVoice, say, setMuted, setNarrator, sfx, startVoice, unlockAudio, type Mood } from './audio';
import { LINE, nameLines, versusLine } from './voice-lines';
import { avatarHtml, botSvg, djSvg, esc, logoHtml, pts, ringHtml, skylineSvg } from './art';
import { HEADLINES, rhymes } from './content';
import {
  BF_BAR_MS, BF_BARS_PER_LINE, BF_BONUS, BF_MAX_BOTS, BF_MAX_PLAYERS, BF_MIN_PLAYERS, BF_POT, BOTS, BfMsg, HOUSE_VOICE, lineAt,
  type BfPlayer, type BfRap, type BfState,
} from './protocol';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: a rooftop at midnight. DJ Static runs the decks; two Beatbots face off on either
 * side and rap their players' lines in robot voices, on the beat, while the crowd's Fire and Boo
 * fly across the stage and phones set off effects on the skyline.
 */
const app = document.getElementById('app')!;
const net = new BfNet();
const params = new URLSearchParams(location.search);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Robots rap a little quicker than they talk. */
const RAP_SPEED = 1.12;

let joinUrl = '';
let qr = '';
let sceneKey = '';
let gen = 0;
let lastTick = -1;
let clockTotal = 20000;
let skyKey = '';

const backdrop = document.querySelector('.backdrop')!;
backdrop.innerHTML = `<div class="sky"></div><div class="moon"></div><div class="beams"><i></i><i></i></div><div class="city" id="city"></div><div class="roof"></div><div class="haze"></div>`;
const city = document.getElementById('city')!;

app.innerHTML = `<div class="bf-screen"><div class="stage" id="stage">
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
  <div class="djbox" id="djbox">${djSvg()}<div class="bubble" id="bubble"></div></div>
  <div class="tray" id="tray"></div>
  <div class="fx" id="fx"></div>
  <div class="ticker" id="ticker"><span></span></div>
</div></div>
<div class="corner">
  <button id="b-mute" title="Sound">🔊</button>
  <button id="b-voice" title="DJ voice">🗣️</button>
  <button id="b-skip" title="Skip ahead (host)">⏭</button>
  <button id="b-fs" title="Full screen"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button>
</div>`;
const stage = document.getElementById('stage')!;
const top = document.getElementById('top')!;
const scene = document.getElementById('scene')!;
const tray = document.getElementById('tray')!;
const djbox = document.getElementById('djbox')!;
const bubble = document.getElementById('bubble')!;
const fx = document.getElementById('fx')!;
const ticker = document.getElementById('ticker')!;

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
document.getElementById('b-skip')!.onclick = () => net.send(BfMsg.Skip);
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());
corner();

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

onTalking((on) => djbox.classList.toggle('talk', on));
setInterval(() => { djbox.classList.add('blink'); setTimeout(() => djbox.classList.remove('blink'), 160); }, 4100);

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
  if (!skyKey) { city.innerHTML = skylineSvg(['BAR FIGHT', 'HOTEL OKAY', 'NOODLE PALACE', 'PIGEON BANK']); skyKey = 'landing'; }
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="center landing"><div>
    ${logoHtml('big')}
    <p>A rap battle on the rooftop. Finish the line, write the rhyme, and your robot raps it over the beat in a robot voice. The crowd cheers, then votes. Play on your phones.</p>
    <div class="row">
      ${watch ? `<button class="btn hot" id="go-watch">Show game ${esc(watch)} here</button>` : ''}
      <button class="btn" id="go-host">Host a battle on this screen</button>
      <a class="btn ghost" href="/bar-fight/play/">Just play on this device</a>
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
    qr = await QRCode.toDataURL(`${joinUrl}?code=${net.state?.code ?? net.room?.roomId ?? ''}`, { margin: 1, width: 300, color: { dark: '#120a1e', light: '#fff4fb' } });
    if (net.state) render(net.state, null, true);
    sfx.scratch();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');
net.onFx = (f) => effect(f.k, f.name, f.side);

async function resolveJoinUrl(): Promise<string> {
  const path = '/bar-fight/play/';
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

// ------------------------------------------------------------------ helpers

const pl = (s: BfState, id: string | undefined): BfPlayer | undefined => s.players.find((p) => p.id === id);
const nm = (s: BfState, id: string | undefined) => esc(pl(s, id)?.name ?? '?');
const voiceOf = (p: BfPlayer | undefined) => (p?.house ? HOUSE_VOICE : BOTS[(p?.avatar ?? 0) % 8]!.voice);
const ranked = (s: BfState) => s.players.filter((p) => !p.house).sort((a, b) => b.score - a.score);
/** What the robot says: bleeped words become "bleep". */
const speech = (t: string) => t.replace(/\b\w\*+\w*/g, 'bleep');
/** A rap's four lines, in order. */
const rapLines = (r: BfRap): Array<{ text: string; html: string; word?: string }> => r.verses.flatMap((v) => [
  { text: `${v.a} ${v.word}`, html: `${esc(v.a)} <b class="fill">${esc(v.word)}</b>`, word: v.word },
  { text: v.b, html: esc(v.b) },
]);

// ------------------------------------------------------------------ render

function render(s: BfState, prev: BfState | null, force = false): void {
  if (!joinUrl) return;
  const sk = s.signs.join('|');
  if (sk !== skyKey) { skyKey = sk; city.innerHTML = skylineSvg(s.signs); }
  const key = `${s.phase}|${s.round}|${s.show?.no ?? ''}|${s.phase === 'rap' ? s.show?.turn : ''}`;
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
  const mood: Mood | null = s.phase === 'lobby' || s.phase === 'intro' || s.phase === 'scores' || s.phase === 'podium' || s.phase === 'roundIntro' ? 'lobby'
    : s.phase === 'write' ? 'write'
    : s.phase === 'rap' ? null
    : 'idle';
  if (s.phase !== 'rap') music(mood);
  if (prev && s.players.length > prev.players.length && s.phase === 'lobby') sfx.join();
  prepareNames(s);
  if (s.raps && s.raps !== prev?.raps && (!prev?.raps || s.round !== prev.round || prev.phase === 'write')) prepareRaps(s);
}

const voiced = new Set<string>();
function prepareNames(s: BfState): void {
  for (const p of s.players) if (!voiced.has(p.name)) { voiced.add(p.name); prepareLines(nameLines(p.name)); }
}

/** Voice every rap of the round in the background (the current battle first). */
function prepareRaps(s: BfState, from = 0, prio = 0): void {
  (s.raps ?? []).slice(from).forEach((b, k) => {
    for (const r of b.raps) for (const l of rapLines(r)) void renderVoice(speech(l.text), voiceOf(pl(s, r.by)), k === 0 ? Math.max(prio, 1) : prio, RAP_SPEED);
  });
}

function renderTop(s: BfState): void {
  if (s.phase === 'lobby') return void (top.innerHTML = '');
  const where = s.phase === 'podium' ? 'Champion of the rooftop'
    : s.phase === 'intro' ? 'Welcome to the rooftop'
    : s.phase === 'scores' ? `Standings after round ${s.round}`
    : s.phase === 'write' ? `Round ${s.round} · writing`
    : s.show ? `Round ${s.round} · Battle ${s.show.no} of ${s.show.total}` : `Round ${s.round}`;
  const k = `${where}|${s.code}|${s.audience}`;
  if (top.dataset.k === k) return;
  top.dataset.k = k;
  top.innerHTML = `${logoHtml('small')}<span class="where">${esc(where)}</span><span class="spacer"></span>${s.audience ? `<span class="aud">👥 ${s.audience} in the audience</span>` : ''}<span class="code">Join <b>${esc(s.code)}</b></span>`;
}

function renderTray(s: BfState): void {
  if (['lobby', 'podium', 'scores', 'rap', 'battleIntro', 'vote', 'result'].includes(s.phase)) return void (tray.innerHTML = '');
  const k = JSON.stringify([s.players.map((p) => [p.id, p.score, p.wrote, p.connected]), s.phase]);
  if (tray.dataset.k === k) return;
  tray.dataset.k = k;
  tray.innerHTML = s.players.map((p) => {
    const sub = s.phase === 'write' ? `${'✎'.repeat(p.wrote)}${'·'.repeat(Math.max(0, 2 - p.wrote))}` : p.house ? 'house MC' : `${pts(p.score)}`;
    return `<div class="chip ${s.phase === 'write' && p.wrote >= 2 ? 'done' : ''} ${!p.connected && !p.bot ? 'away' : ''}">${avatarHtml(p)}<div><b>${esc(p.name)}</b><small>${sub}</small></div></div>`;
  }).join('');
}

function frame(): void {
  requestAnimationFrame(frame);
  const s = net.state;
  if (!s) return;
  const left = net.remaining();
  const arc = document.getElementById('arc');
  if (arc) arc.setAttribute('stroke-dashoffset', String(276.5 * (1 - Math.min(1, left / clockTotal))));
  const t = document.getElementById('tleft');
  const sec = Math.ceil(left / 1000);
  if (t) t.textContent = s.deadline ? String(sec) : '';
  if ((s.phase === 'write' || s.phase === 'vote') && sec !== lastTick && sec <= 5 && sec > 0) { lastTick = sec; sfx.tick(sec <= 3); }
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ scenes

function build(s: BfState, prev: BfState | null): void {
  const g = gen;
  switch (s.phase) {
    case 'lobby': return lobby(s);
    case 'intro': {
      scene.innerHTML = `<div class="announce"><div class="panel intro">${logoHtml('big')}
        <ol class="steps"><li><b>✍️ Write</b>Finish the line with your own words, then write a line that rhymes. Twice.</li><li><b>🎤 Battle</b>Your robot raps it over the beat. Everyone else smashes 🔥 or 👎.</li><li><b>🗳️ Vote</b>The room picks the better bars. Three rounds, bigger points each time.</li></ol></div></div>`;
      void (async () => {
        await speak(LINE.intro, g);
        if (s.players.some((p) => p.house)) await speak(LINE.house, g);
      })();
      return;
    }
    case 'roundIntro': {
      scene.innerHTML = `<div class="announce"><div class="panel roundcard"><small>${s.round === 3 ? 'Final round' : `Round ${s.round}`}</small><h1>${s.round === 3 ? 'The Main Event' : `Round ${['', 'One', 'Two'][s.round]}`}</h1>
        <p>${s.round === 3 ? 'Matchups by the standings.' : 'Random matchups.'} Battles are worth <b>${pts(BF_POT[s.round] ?? 0)}</b>, plus <b>${pts(BF_BONUS[s.round] ?? 0)}</b> for getting cheers and <b>${pts(BF_BONUS[s.round] ?? 0)}</b> for winning.</p>
        <div class="matchups">${s.pairs.map(([a, b], i) => `<div class="mu" style="--i:${i}">${avatarHtml(pl(s, a))}<b>${nm(s, a)}</b><span class="vs">VS</span><b>${nm(s, b)}</b>${avatarHtml(pl(s, b))}</div>`).join('')}</div></div></div>`;
      sfx.scratch();
      void speak([LINE.round1, LINE.round1, LINE.round2, LINE.round3][s.round] ?? '', g);
      return;
    }
    case 'write':
      scene.innerHTML = `<div class="writing"><div class="panel room"><h2>Write your bars</h2><p>On your phone: finish each first line, then write a line that rhymes with it. Two verses. Done early? Smash the reaction buttons.</p>${ringHtml()}</div>
        <div class="matchups grid" id="mu">${writeGrid(s)}</div></div>`;
      void speak(LINE.write, g);
      return;
    case 'battleIntro': {
      const [l, r] = s.show!.battle.raps;
      scene.innerHTML = `<div class="faceoff intro">
        <div class="side l">${stageBot(pl(s, l.by), false)}<div class="tag">${nm(s, l.by)}</div></div>
        <div class="vsbig">VS</div>
        <div class="side r">${stageBot(pl(s, r.by), true)}<div class="tag">${nm(s, r.by)}</div></div></div>`;
      sfx.scratch();
      setTimeout(() => g === gen && sfx.horn(), 500);
      prepareRaps(s, s.show!.no - 1, 1);
      void (async () => {
        await speak(LINE.battle, g);
        await speak(versusLine(pl(s, l.by)?.name ?? '', pl(s, r.by)?.name ?? ''), g);
      })();
      return;
    }
    case 'rap': return rapScene(s, g);
    case 'vote': {
      const sh = s.show!;
      scene.innerHTML = `<div class="votes">${sh.battle.raps.map((r, k) => `<div class="rapcard ${k ? 'r' : 'l'}"><div class="by">${avatarHtml(pl(s, r.by), 'mini')}<b>${nm(s, r.by)}</b><span class="fires">🔥 ${sh.fire[k]}  👎 ${sh.boo[k]}</span></div>${rapLines(r).map((l) => `<p>${l.html}</p>`).join('')}</div>`).join('<div class="vsmid">VS</div>')}
        <div class="votebar">${ringHtml()}<span>Vote on your phones!</span><b id="vcount"></b></div></div>`;
      updateVoteCount(s);
      void speak(LINE.vote, g);
      return;
    }
    case 'result': return result(s, g);
    case 'scores': {
      const r = ranked(s);
      const max = Math.max(1, ...r.map((p) => p.score));
      const was = prev ? new Map(prev.players.map((p) => [p.id, p.score])) : new Map();
      scene.innerHTML = `<div class="scores panel">${r.map((p, i) => `<div class="srow" style="--i:${i}"><span class="rk">${i + 1}</span>${avatarHtml(p)}<b>${esc(p.name)}</b><div class="sbar"><i style="width:${(p.score / max) * 100}%"></i></div><span>${pts(p.score)}</span></div>`).join('')}</div>`;
      void was;
      void speak(LINE.scores, g);
      return;
    }
    case 'podium': return podium(s, g);
  }
}

function update(s: BfState, prev: BfState | null): void {
  if (s.phase === 'lobby') return lobby(s);
  if (s.phase === 'write') {
    const mu = document.getElementById('mu');
    if (mu) mu.innerHTML = writeGrid(s);
    if (prev && s.players.reduce((a, p) => a + p.wrote, 0) > prev.players.reduce((a, p) => a + p.wrote, 0)) sfx.lock();
  }
  if (s.phase === 'vote') {
    updateVoteCount(s);
    if (prev && s.players.filter((p) => p.done).length > prev.players.filter((p) => p.done).length) sfx.lock();
  }
  if (s.phase === 'rap' && s.show) {
    for (const k of [0, 1]) {
      const m = document.getElementById(`m${k}`);
      if (m) m.innerHTML = meterHtml(s.show.fire[k]!, s.show.boo[k]!);
    }
  }
}

function writeGrid(s: BfState): string {
  const pip = (p: BfPlayer | undefined) => `<span class="pips">${[0, 1].map((i) => `<i class="${(p?.wrote ?? 0) > i ? 'on' : ''}"></i>`).join('')}</span>`;
  return s.pairs.map(([a, b], i) => {
    const pa = pl(s, a), pb = pl(s, b);
    return `<div class="mu ${(pa?.wrote ?? 0) >= 2 && (pb?.wrote ?? 0) >= 2 ? 'fin' : ''}" style="--i:${i}">${avatarHtml(pa)}<b>${nm(s, a)}</b>${pip(pa)}<span class="vs">VS</span>${pip(pb)}<b>${nm(s, b)}</b>${avatarHtml(pb)}</div>`;
  }).join('');
}

function stageBot(p: BfPlayer | undefined, flip: boolean, cls = ''): string {
  return `<div class="stagebot ${flip ? 'flip' : ''} ${cls}">${p ? botSvg(p.avatar, true) : ''}</div>`;
}

function lobby(s: BfState): void {
  const seats = Array.from({ length: BF_MAX_PLAYERS }, (_, i) => s.players[i]);
  const humans = s.players.filter((p) => !p.bot).length;
  const k = JSON.stringify([s.players.map((p) => [p.id, p.name, p.avatar, p.vip, p.connected]), s.config, s.audience]);
  if (scene.dataset.k === k && scene.querySelector('.lobby')) return;
  scene.dataset.k = k;
  const enough = s.players.length >= BF_MIN_PLAYERS;
  scene.innerHTML = `<div class="lobby">
    <div class="joinbox panel">
      <div class="jl">Join on your phone at</div><div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="jrow"><img class="qr" src="${qr}" alt=""/><div><div class="jl">Room code</div><div class="bigcode">${esc(s.code)}</div>${s.audience ? `<div class="jl aud">👥 ${s.audience} in the audience</div>` : ''}</div></div>
    </div>
    <div class="seats">${seats.map((p, i) => p ? `<div class="seat in" style="--i:${i}">${avatarHtml(p)}<b>${esc(p.name)}</b>${p.vip ? '<span class="crown">👑</span>' : ''}${p.bot ? '<span class="tag">bot</span>' : ''}</div>` : `<div class="seat empty"><span>${i + 1}</span></div>`).join('')}</div>
    <div class="ctl">
      <div class="grp"><span>Bots</span><button id="b-less">−</button><b>${s.config.bots}</b><button id="b-more">+</button></div>
      <div class="grp"><span>Family friendly</span><button id="b-fam" class="${s.config.family ? 'on' : ''}">${s.config.family ? 'On' : 'Off'}</button></div>
      <div class="grp"><span>Extended timers</span><button id="b-ext" class="${s.config.extended ? 'on' : ''}">${s.config.extended ? 'On' : 'Off'}</button></div>
      <button class="btn hot" id="b-start" ${enough ? '' : 'disabled'}>${enough ? 'Start the battle!' : `Need ${BF_MIN_PLAYERS}+ rappers`}</button>
    </div>
  </div>`;
  const cfg = (c: Partial<BfState['config']>) => net.send(BfMsg.Config, c);
  document.getElementById('b-less')!.onclick = () => cfg({ bots: s.config.bots - 1 });
  document.getElementById('b-more')!.onclick = () => cfg({ bots: Math.min(BF_MAX_BOTS, BF_MAX_PLAYERS - humans, s.config.bots + 1) });
  document.getElementById('b-fam')!.onclick = () => cfg({ family: !s.config.family });
  document.getElementById('b-ext')!.onclick = () => cfg({ extended: !s.config.extended });
  document.getElementById('b-start')!.onclick = () => { unlockAudio(); net.send(BfMsg.Start); };
  if (!greeted) { greeted = true; void speak(LINE.lobby); }
}
let greeted = false;

const meterHtml = (f: number, b: number) => `<span class="mf">🔥 ${f}</span><span class="mb">👎 ${b}</span>`;

// ------------------------------------------------------------------ the rap

let rapGen = 0;
function rapScene(s: BfState, g: number): void {
  const sh = s.show!;
  const [l, r] = sh.battle.raps;
  const cur = sh.battle.raps[sh.turn]!;
  const lines = rapLines(cur);
  scene.innerHTML = `<div class="faceoff rapping t${sh.turn}">
    <div class="side l ${sh.turn === 0 ? 'on' : 'off'}">${stageBot(pl(s, l.by), false)}<div class="tag">${nm(s, l.by)}</div><div class="meter" id="m0">${meterHtml(sh.fire[0], sh.boo[0])}</div></div>
    <div class="bars ${sh.turn ? 'r' : 'l'}" id="bars">${lines.map((x, i) => `<p class="ln" data-i="${i}">${x.html}${i % 2 && x.word === undefined && rhymes(lines[i - 1]!.word ?? '', x.text) ? ' <em class="rh">RHYME!</em>' : ''}</p>`).join('')}</div>
    <div class="side r ${sh.turn === 1 ? 'on' : 'off'}">${stageBot(pl(s, r.by), true)}<div class="tag">${nm(s, r.by)}</div><div class="meter" id="m1">${meterHtml(sh.fire[1], sh.boo[1])}</div></div>
  </div>`;
  const rg = ++rapGen;
  const actx = audioCtx();
  const t0 = sh.t0;
  const at0 = ctxTimeFor(t0, net.serverNow());
  music('battle', at0);
  void say(sh.turn === 0 ? LINE.drop : LINE.answer, true);
  const p = pl(s, cur.by);
  const voice = voiceOf(p);
  const bot = scene.querySelector(`.side.${sh.turn ? 'r' : 'l'} .stagebot`);
  const slot = (BF_BARS_PER_LINE * BF_BAR_MS) / 1000;
  lines.forEach((ln, i) => {
    const startMs = t0 + lineAt(i);
    setTimeout(() => {
      if (rg !== rapGen) return;
      const el = scene.querySelector(`.ln[data-i="${i}"]`);
      el?.classList.add('show');
      scene.querySelectorAll('.ln.show').forEach((x) => x.classList.toggle('now', x === el));
      if (i % 2) scene.querySelector(`.ln[data-i="${i - 1}"]`)?.classList.add('now');
      if (i === 2) scene.querySelectorAll('.ln[data-i="0"], .ln[data-i="1"]').forEach((x) => x.classList.add('past'));
    }, Math.max(0, startMs - net.serverNow()));
    void renderVoice(speech(ln.text), voice, 2, RAP_SPEED).then((buf) => {
      if (rg !== rapGen || !buf || !actx) return;
      const at = ctxTimeFor(startMs, net.serverNow());
      const late = actx.currentTime - at;
      if (late > slot * 0.45) return; // too late for this bar: the words still show
      const dur = rap(buf, at, slot * 0.94 - Math.max(0, late));
      const inMs = Math.max(0, (at - actx.currentTime) * 1000);
      setTimeout(() => rg === rapGen && bot?.classList.add('rap'), inMs);
      setTimeout(() => rg === rapGen && bot?.classList.remove('rap'), inMs + dur * 1000);
    });
  });
  void g;
}

function updateVoteCount(s: BfState): void {
  const el = document.getElementById('vcount');
  if (!el) return;
  const voters = s.players.filter((p) => p.done).length;
  el.textContent = voters ? `${voters} vote${voters === 1 ? '' : 's'} in` : '';
}

function result(s: BfState, g: number): void {
  const sh = s.show!;
  const res = sh.result!;
  const [l, r] = sh.battle.raps;
  const total = res.votes[0] + res.votes[1];
  const pct = total ? (res.votes[0] / total) * 100 : 50;
  const side = (k: 0 | 1) => {
    const rp = sh.battle.raps[k];
    const won = res.winner === k;
    const sum = res.points[k] + res.cheerBonus[k] + res.winBonus[k];
    return `<div class="side ${k ? 'r' : 'l'} ${won ? 'won' : 'lost'}">${won ? '<div class="crown">👑</div>' : ''}${stageBot(pl(s, rp.by), k === 1)}<div class="tag">${nm(s, rp.by)}</div>
      <div class="breakdown">
        <div><span>${res.votes[k]} vote${res.votes[k] === 1 ? '' : 's'}</span><b>+${pts(res.points[k])}</b></div>
        ${res.cheerBonus[k] ? `<div class="bon"><span>🔥 Cheer bonus</span><b>+${pts(res.cheerBonus[k])}</b></div>` : ''}
        ${res.winBonus[k] ? `<div class="bon"><span>👑 Winner bonus</span><b>+${pts(res.winBonus[k])}</b></div>` : ''}
        <div class="sum"><span>Total</span><b>+${pts(sum)}</b></div>
        <div class="who">${res.voters[k].map((v) => avatarHtml(pl(s, v), 'mini')).join('')}${res.audience?.side === k ? '<span class="audv">👥</span>' : ''}</div>
      </div></div>`;
  };
  scene.innerHTML = `<div class="faceoff results">${side(0)}
    <div class="mid"><div class="split"><i style="width:${pct}%"></i></div><div class="splitn"><span>${res.votes[0]}</span><span>${res.votes[1]}</span></div>
      ${res.audience ? `<p class="audline">Audience: ${res.audience.left} – ${res.audience.right}${res.audience.side >= 0 ? ' · counts as one vote' : ' · split'}</p>` : ''}
      ${res.tiebreak === 'cheers' ? '<p class="tb">Tie! Broken by the cheers.</p>' : res.tiebreak === 'coin' ? '<p class="tb">Dead tie! Coin flip.</p>' : ''}</div>
    ${side(1)}</div>`;
  void l; void r;
  void (async () => {
    await wait(400);
    if (g !== gen) return;
    sfx.crowd(total ? Math.max(res.votes[0], res.votes[1]) / Math.max(1, total) : 0.4);
    sfx.coins();
    if (res.tiebreak === 'cheers') await speak(LINE.tieCheers, g);
    if (res.tiebreak === 'coin') await speak(LINE.tieCoin, g);
    await speak(`${pl(s, sh.battle.raps[res.winner].by)?.name ?? ''} takes the battle!`, g);
  })();
}

function podium(s: BfState, g: number): void {
  const r = ranked(s);
  const w = pl(s, s.winner) ?? r[0];
  scene.innerHTML = `<div class="podium">
    <div class="winner panel"><div class="spot"></div><div class="crown">👑</div>${stageBot(w, false, 'champ')}<div class="wname">${esc(w?.name ?? '')}</div><div class="wsub">Champion of the rooftop</div><div class="wpts">${pts(w?.score ?? 0)}</div></div>
    <div class="left">${r.filter((p) => p !== w).map((p, i) => `<div class="row" style="--i:${i}"><span class="rk">${i + 2}</span>${avatarHtml(p, 'mini')}<b>${esc(p.name)}</b><span>${pts(p.score)}</span></div>`).join('')}
      <div class="again"><button class="btn hot" id="b-again">Another battle</button></div></div>
  </div>`;
  document.getElementById('b-again')!.onclick = () => net.send(BfMsg.Again);
  sfx.fanfare();
  effect('works');
  setTimeout(() => effect('works'), 700);
  void (async () => {
    await speak(LINE.podium, g);
    if (w) await speak(`${w.name} is the champion of the rooftop!`, g);
  })();
}

// ------------------------------------------------------------------ rooftop effects

let live = 0;
function spawn(cls: string, html: string, ms: number, style = ''): HTMLElement | null {
  if (live > 40) return null;
  const el = document.createElement('div');
  el.className = `p ${cls}`;
  el.innerHTML = html;
  el.setAttribute('style', style);
  fx.appendChild(el);
  live++;
  setTimeout(() => { el.remove(); live--; }, ms);
  return el;
}
const R = (a: number, b: number) => a + Math.random() * (b - a);
const tickerQ: string[] = [];
let tickerOn = false;
function runTicker(): void {
  if (tickerOn || !tickerQ.length) return;
  tickerOn = true;
  const span = ticker.querySelector('span')!;
  span.textContent = `📰 ${tickerQ.shift()!}`;
  ticker.classList.remove('go');
  void ticker.offsetWidth;
  ticker.classList.add('go');
  setTimeout(() => { tickerOn = false; ticker.classList.remove('go'); runTicker(); }, 7000);
}

function effect(k: string, name?: string, side?: number): void {
  const ph = stage.dataset.phase;
  switch (k) {
    case 'cheer':
    case 'boo': {
      // Flames or thumbs fly at the rapper.
      const x = side === 1 ? R(1080, 1380) : R(220, 520);
      spawn(k === 'cheer' ? 'rise' : 'sink', k === 'cheer' ? '🔥' : '👎', 1600, `left:${x}px;top:${R(380, 560)}px;font-size:${R(40, 70)}px`);
      if (Math.random() < 0.5) (k === 'cheer' ? sfx.cheer : sfx.boo)();
      if (name && Math.random() < 0.3) spawn('nm rise', esc(name), 1600, `left:${x}px;top:${R(560, 620)}px`);
      return;
    }
    case 'fire':
      for (let i = 0; i < 3; i++) spawn('rise', '🔥', 1800, `left:${R(100, 1500)}px;top:${R(600, 760)}px;font-size:${R(44, 80)}px`);
      sfx.cheer();
      return;
    case 'boom': {
      const blds = city.querySelectorAll<SVGGElement>('.bld');
      const b = blds[Math.floor(Math.random() * blds.length)];
      if (b && !b.classList.contains('hit')) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 6000); }
      spawn('boom', '💥', 1200, `left:${R(100, 1500)}px;top:${R(120, 380)}px`);
      stage.classList.remove('shake');
      void stage.offsetWidth;
      stage.classList.add('shake');
      sfx.boom();
      return;
    }
    case 'horn':
      spawn('horn', '📯', 1300, `left:${R(200, 1400)}px;top:${R(200, 500)}px`);
      sfx.horn();
      return;
    case 'works': {
      const x = R(150, 1450), y = R(60, 300);
      const col = ['#ff2e88', '#ffd166', '#48cae4', '#80ed99', '#c77dff'][Math.floor(R(0, 5))];
      spawn('works', Array.from({ length: 16 }, (_, i) => `<i style="--a:${i * 22.5}deg;background:${col}"></i>`).join(''), 1600, `left:${x}px;top:${y}px`);
      sfx.firework();
      return;
    }
    case 'siren':
      spawn('siren', '', 1500, '');
      sfx.siren();
      return;
    case 'birds': {
      const y = R(80, 360);
      for (let i = 0; i < 7; i++) spawn('bird', '🐦', 3200, `top:${y + R(-40, 40)}px;animation-delay:${R(0, 0.5)}s;font-size:${R(26, 40)}px`);
      sfx.birds();
      return;
    }
    case 'news': {
      if (tickerQ.length < 3) tickerQ.push(HEADLINES[Math.floor(Math.random() * HEADLINES.length)]!.replace('{n}', (name ?? 'SOMEONE').toUpperCase()));
      sfx.news();
      runTicker();
      return;
    }
  }
  void ph;
}

landing();
