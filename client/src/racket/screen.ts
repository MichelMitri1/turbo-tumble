import QRCode from 'qrcode';
import './racket.css';
import { RkNet, errText } from './net';
import { RkMsg, RK_MAX_BOTS, RK_MAX_PLAYERS, SYNC_BPM, COUNT_IN, type RkState, type RkPlayer, type RkLive } from './protocol';
import { SONGS, PARTS, INSTRUMENTS, LANE_NAMES, songById, chartFor, botPlay, HEALTH_MAX, type ChartNote, type Judge } from './music';
import { INK, logoHtml, critterSvg, hookSvg, esc, pips, mmss } from './art';
import { drawHighway, fitCanvas } from './highway';
import { Scheduler, audio, backingTracks, playbackTracks, playbackStart, ctxTimeOf, PLAYBACK_LEAD } from './band';
import { publicJoinBase } from '../net/serverUrl';

/**
 * The big screen: the venue. Hosts the room, shows the join code, the setlist, and the band on
 * stage with a little note highway under each member. It plays the parts nobody picked, the
 * bots, the tap-along click, and the full playback after each song.
 */
const app = document.getElementById('app')!;
const net = new RkNet();
const params = new URLSearchParams(location.search);

let joinUrl = '';
let qr = '';
let sceneKey = '';
let muted = false;
let sched: Scheduler | null = null;
let raf = 0;
let clickTimer = 0;

app.innerHTML = `<div class="rk-screen"><div class="stage" id="stage">
  <div class="venue"><i class="spot s1"></i><i class="spot s2"></i><i class="spot s3"></i><div class="dots"></div></div>
  <div class="topbar" id="top"></div>
  <div class="scene" id="scene"></div>
</div></div>
<div class="corner"><button id="b-mute" title="Sound">🔊</button><button id="b-fs" title="Full screen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button></div>`;
const stage = document.getElementById('stage')!;
const top = document.getElementById('top')!;
const scene = document.getElementById('scene')!;

function fit(): void {
  const s = Math.min(innerWidth / 1600, innerHeight / 900);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
addEventListener('resize', fit);
fit();

const bMute = document.getElementById('b-mute')!;
bMute.onclick = () => {
  muted = !muted;
  bMute.textContent = muted ? '🔇' : '🔊';
  audio().master.gain.value = muted ? 0 : 1;
};
document.getElementById('b-fs')!.onclick = () => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen?.());

function toast(msg: string): void {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function stopSound(): void {
  sched?.stop();
  sched = null;
  clearInterval(clickTimer);
  clickTimer = 0;
}

// ------------------------------------------------------------------ landing

function landing(err = ''): void {
  sceneKey = '';
  stopSound();
  cancelAnimationFrame(raf);
  top.innerHTML = '';
  const watch = (params.get('code') ?? '').toUpperCase();
  scene.innerHTML = `<div class="landing">
    ${logoHtml('big')}
    <p class="tag">The band is <b>you</b>. Your phone is the instrument.</p>
    <div class="how">
      <div><b>1</b>Pick a song</div><div><b>2</b>Grab a part &amp; an instrument</div><div><b>3</b>Tap the notes in time</div><div><b>4</b>Hear what you sounded like</div>
    </div>
    <div class="row">
      ${watch ? `<button class="btn pink" id="go-watch">Show show ${esc(watch)} here</button>` : ''}
      <button class="btn lime" id="go-host">Host a show on this screen</button>
      <a class="btn ghost" href="/racket/play/">Just play on this device</a>
    </div>
    <div class="crew">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<div class="mem bob" style="--d:${i * 0.11}s">${critterSvg(i)}</div>`).join('')}</div>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
  </div>`;
  document.getElementById('go-host')!.onclick = () => start(() => net.create({ role: 'screen' }));
  const w = document.getElementById('go-watch');
  if (w) w.onclick = () => start(() => net.join(watch, { role: 'screen' }));
}

async function start(connect: () => Promise<void>): Promise<void> {
  audio();
  scene.innerHTML = `<div class="landing"><h2 class="shout">Tuning up…</h2></div>`;
  try {
    await connect();
  } catch (e) {
    landing(errText(e));
  }
}

net.onState = (s, prev) => render(s, prev);
net.onLive = (l) => onLive(l);
net.onError = (m) => toast(m);
net.onClosed = () => landing('Lost the connection to the game server.');

async function resolveJoinUrl(): Promise<string> {
  const path = '/racket/play/';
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

function render(s: RkState, prev: RkState | null): void {
  const key = `${s.phase}|${s.song ?? ''}|${s.startAt ?? ''}|${s.songsPlayed}`;
  const fresh = key !== sceneKey;
  if (fresh) {
    sceneKey = key;
    stopSound();
    cancelAnimationFrame(raf);
    scene.className = `scene ${s.phase}`;
  }
  drawTop(s);
  switch (s.phase) {
    case 'lobby': return lobby(s, fresh);
    case 'setlist': return setlist(s, fresh);
    case 'parts': return parts(s, fresh);
    case 'tune': return tune(s, fresh);
    case 'play': if (fresh) play(s); else updatePlayers(s); return;
    case 'playback': if (fresh) playback(s); return;
    case 'podium': if (fresh) podium(s); return;
  }
  void prev;
}

function drawTop(s: RkState): void {
  const url = joinUrl ? joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
  top.innerHTML = s.phase === 'lobby' ? '' : `${logoHtml('tiny')}<div class="code-chip"><small>${esc(url)}</small><b>${esc(s.code)}</b></div><div class="timer" id="timer"></div>`;
  tickTimer();
}

function tickTimer(): void {
  const el = document.getElementById('timer');
  const s = net.state;
  if (!el || !s) return;
  const left = net.remaining();
  el.textContent = s.deadline && s.phase !== 'play' && s.phase !== 'playback' ? String(Math.ceil(left / 1000)) : '';
  el.classList.toggle('hot', left > 0 && left < 6000);
}
setInterval(tickTimer, 250);

const crit = (p: RkPlayer, cls = '') => `<div class="mem ${cls}">${critterSvg(p.avatar)}</div>`;

// ------------------------------------------------------------------ lobby

function lobby(s: RkState, fresh: boolean): void {
  if (fresh) {
    scene.innerHTML = `<div class="lobby">
      <div class="lobby-left">
        ${logoHtml('mid')}
        <div class="joincard">
          <div class="qrbox"><img id="l-qr" alt="QR code to join" ${qr ? `src="${qr}"` : 'style="visibility:hidden"'} /></div>
          <div class="jtext"><span>Join on your phone at</span><b id="l-url">${esc((joinUrl || location.origin + '/racket/play/').replace(/^https?:\/\//, ''))}</b><span>room code</span><div class="bigcode">${esc(s.code)}</div></div>
        </div>
        <div class="hostbar">
          <span class="lbl">Bots</span><button class="btn sm" id="b-less">−</button><b id="l-bots"></b><button class="btn sm" id="b-more">+</button>
          <label class="tog"><input type="checkbox" id="b-unlock" /> Unlock every song</label>
          <button class="btn pink" id="b-start">Start the show</button>
        </div>
      </div>
      <div class="lobby-right"><h3>The band</h3><div class="seats" id="seats"></div></div>
    </div>`;
    document.getElementById('b-less')!.onclick = () => net.send(RkMsg.Config, { bots: (net.state?.config.bots ?? 0) - 1 });
    document.getElementById('b-more')!.onclick = () => net.send(RkMsg.Config, { bots: (net.state?.config.bots ?? 0) + 1 });
    (document.getElementById('b-unlock') as HTMLInputElement).onchange = (e) => net.send(RkMsg.Config, { unlockAll: (e.target as HTMLInputElement).checked });
    document.getElementById('b-start')!.onclick = () => net.send(RkMsg.Start);
    void resolveJoinUrl().then(async (u) => {
      joinUrl = u;
      qr = await QRCode.toDataURL(`${u}?code=${s.code}`, { margin: 1, width: 380, color: { dark: INK.deep, light: '#fff8ec' } });
      const img = document.getElementById('l-qr') as HTMLImageElement | null;
      if (img) { img.src = qr; img.style.visibility = 'visible'; }
      const l = document.getElementById('l-url');
      if (l) l.textContent = u.replace(/^https?:\/\//, '');
    });
  }
  document.getElementById('l-bots')!.textContent = String(s.config.bots);
  (document.getElementById('b-unlock') as HTMLInputElement).checked = s.config.unlockAll;
  (document.getElementById('b-start') as HTMLButtonElement).disabled = s.players.length < 1;
  (document.getElementById('b-more') as HTMLButtonElement).disabled = s.config.bots >= Math.min(RK_MAX_BOTS, RK_MAX_PLAYERS - s.players.filter((p) => !p.bot).length);
  const seats: string[] = [];
  for (let i = 0; i < RK_MAX_PLAYERS; i++) {
    const p = s.players[i];
    seats.push(p
      ? `<div class="seat in ${p.connected ? '' : 'away'}" style="--d:${i * 0.04}s">${crit(p, 'bob')}<b>${esc(p.name)}</b>${p.bot ? '<i class="tagb">BOT</i>' : p.vip ? '<i class="tagb vip">VIP</i>' : ''}</div>`
      : `<div class="seat empty"><div class="mem"></div><b>open mic</b></div>`);
  }
  document.getElementById('seats')!.innerHTML = seats.join('');
}

// ------------------------------------------------------------------ setlist

function setlist(s: RkState, fresh: boolean): void {
  const rows = SONGS.map((d, i) => {
    const locked = (d.unlockAfter ?? 0) > s.songsPlayed && !s.config.unlockAll;
    const song = songById(d.id)!;
    return `<button class="poster ${locked ? 'locked' : ''}" data-id="${d.id}" style="--a:${d.colors[0]};--b:${d.colors[1]};--r:${[-2, 1.5, -1, 2, -1.5, 1, -2.5, 1.2][i % 8]}deg;--d:${i * 0.05}s">
      <span class="pt">${esc(d.title)}</span>
      <span class="pb">${esc(d.by)}</span>
      <span class="pm">${d.bpm} BPM · ${mmss(song.length)}</span>
      <span class="pd">${pips(d.diff)}</span>
      ${locked ? `<span class="lock">🔒<small>Play ${d.unlockAfter! - s.songsPlayed} more</small></span>` : ''}
    </button>`;
  }).join('');
  const vip = s.players.find((p) => p.vip);
  scene.innerHTML = `<div class="setlist">
    <h2 class="shout">Tonight’s setlist</h2>
    <p class="sub">${vip ? `<b>${esc(vip.name)}</b> picks on their phone — or click one here.` : 'Click a song to play it.'} ${s.songsPlayed ? `Songs played: <b>${s.songsPlayed}</b>` : ''}</p>
    <div class="posters">${rows}</div>
    <div class="board">${scoreboard(s)}</div>
    ${s.songsPlayed ? '<button class="btn ghost endbtn" id="b-end">End the show</button>' : ''}
  </div>`;
  scene.querySelectorAll<HTMLButtonElement>('.poster').forEach((b) => (b.onclick = () => net.send(RkMsg.Song, { id: b.dataset.id })));
  document.getElementById('b-end')?.addEventListener('click', () => net.send(RkMsg.End));
  void fresh;
}

function scoreboard(s: RkState): string {
  return [...s.players].sort((a, b) => b.score - a.score).map((p) => `<div class="sb">${crit(p)}<span>${esc(p.name)}</span><b>${p.score.toLocaleString()}</b></div>`).join('');
}

// ------------------------------------------------------------------ parts

function songHeader(s: RkState): string {
  const d = songById(s.song!)!;
  return `<div class="nowposter" style="--a:${d.colors[0]};--b:${d.colors[1]}"><span class="pt">${esc(d.title)}</span><span class="pb">${esc(d.by)}</span><span class="pm">${d.bpm} BPM · ${mmss(d.length)} · ${pips(d.diff)}</span></div>`;
}

function parts(s: RkState, fresh: boolean): void {
  if (fresh) {
    scene.innerHTML = `<div class="parts">${songHeader(s)}<div><h2 class="shout">Grab a part!</h2><p class="sub">Pick a part, an instrument and how hard you want it, on your phone.</p><div class="picks" id="picks"></div>
      <button class="btn ghost" id="b-skip">Everyone’s ready — go</button></div></div>`;
    document.getElementById('b-skip')!.onclick = () => net.send(RkMsg.Skip);
  }
  document.getElementById('picks')!.innerHTML = s.players.filter((p) => !p.sitting).map((p) => {
    const part = p.pick ? PARTS.find((x) => x.id === p.pick!.part) : null;
    const inst = p.pick ? INSTRUMENTS[p.pick.inst] : null;
    return `<div class="pick ${p.ready ? 'ready' : ''}">${crit(p, p.ready ? 'bob' : '')}<b>${esc(p.name)}</b>
      <span>${part ? `${inst!.icon} ${esc(part.name)} · ${esc(inst!.name)}` : '<i>choosing…</i>'}</span>
      ${p.pick ? `<em class="lv l${p.pick.lanes}">${LANE_NAMES[p.pick.lanes]}</em>` : ''}${p.ready ? '<i class="ok">READY</i>' : ''}</div>`;
  }).join('');
}

// ------------------------------------------------------------------ tune

function tune(s: RkState, fresh: boolean): void {
  if (fresh) {
    scene.innerHTML = `<div class="tune"><h2 class="shout">Tune up</h2><p class="sub">Tap along with the clicks on your phone so we know your timing.</p>
      <div class="metro" id="metro"><i></i></div><div class="picks synced" id="synced"></div>
      <button class="btn ghost" id="b-skip">Skip — let’s play</button></div>`;
    document.getElementById('b-skip')!.onclick = () => net.send(RkMsg.Skip);
    // The click: on every server-clock beat.
    const { ctx, synth } = audio();
    const beat = 60000 / SYNC_BPM;
    let nextBeat = Math.ceil((net.serverNow() + 200) / beat);
    const metro = document.getElementById('metro')!;
    clickTimer = window.setInterval(() => {
      const now = net.serverNow();
      while (nextBeat * beat < now + 300) {
        const ms = nextBeat * beat;
        const at = ctxTimeOf(ctx, now, ms);
        if (at > ctx.currentTime) synth.click(at, nextBeat % 4 === 0);
        setTimeout(() => { metro.classList.remove('hit'); void metro.offsetWidth; metro.classList.add('hit'); }, Math.max(0, ms - now));
        nextBeat++;
      }
    }, 50);
  }
  document.getElementById('synced')!.innerHTML = s.players.filter((p) => !p.sitting).map((p) => `<div class="pick ${p.synced ? 'ready' : ''}">${crit(p)}<b>${esc(p.name)}</b>${p.synced ? '<i class="ok">IN TIME</i>' : '<span>tapping…</span>'}</div>`).join('');
}

// ------------------------------------------------------------------ play

interface Lane {
  p: RkPlayer;
  chart: ChartNote[];
  judged: Array<Judge | undefined>;
  canvas: HTMLCanvasElement;
  el: HTMLElement;
  /** Bot plan, revealed note by note at the right time. */
  plan?: Judge[];
  flash: number[];
  out: boolean;
}
let lanes: Lane[] = [];
let hype = 0.5;

function play(s: RkState): void {
  const song = songById(s.song!)!;
  const perf = s.players.filter((p) => !p.sitting && p.pick);
  scene.innerHTML = `<div class="gig">
    <div class="gig-head"><div class="np"><b>${esc(song.title)}</b><span>${esc(song.by)}</span></div><div class="prog"><i id="prog"></i></div><div class="hype"><span>CROWD</span><div class="meter"><i id="hype"></i></div></div></div>
    <div class="band n${perf.length}" id="band">${perf.map((p) => {
      const inst = INSTRUMENTS[p.pick!.inst]!;
      return `<div class="player" data-id="${p.id}">
        <div class="ph-top">${crit(p, 'bob')}<div class="hookwrap">${hookSvg()}</div></div>
        <div class="tag"><b>${esc(p.name)}</b><span>${inst.icon} ${esc(inst.name)} · ${LANE_NAMES[p.pick!.lanes]}</span></div>
        <div class="nums"><b class="sc">0</b><span class="cb"></span></div>
        <div class="hp"><i></i></div>
        <canvas class="mini"></canvas>
        <div class="jw"></div>
      </div>`;
    }).join('')}</div>
    <div class="countin" id="countin"></div>
  </div>`;
  lanes = perf.map((p) => {
    const el = scene.querySelector<HTMLElement>(`.player[data-id="${p.id}"]`)!;
    const chart = chartFor(song.id, p.pick!.part, p.pick!.lanes);
    const b = s.bots?.[p.id];
    return { p, chart, judged: new Array(chart.length), canvas: el.querySelector('canvas')!, el, plan: b ? botPlay(chart, b.skill, b.seed).j : undefined, flash: [-9, -9, -9, -9, -9], out: false };
  });
  hype = 0.5;
  const { ctx, synth } = audio();
  const t0 = () => ctxTimeOf(ctx, net.serverNow(), s.startAt!);
  sched = new Scheduler(synth, backingTracks(s, (id) => mouth(id)), t0, song.spb, COUNT_IN);
  const countin = document.getElementById('countin')!;
  let lastCount = 99;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const lat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    const t = (net.serverNow() - s.startAt!) / 1000 - lat;
    // Count-in numbers.
    const beatsLeft = Math.ceil(-t / song.spb);
    if (t < 0 && beatsLeft !== lastCount && beatsLeft <= COUNT_IN) {
      lastCount = beatsLeft;
      countin.innerHTML = `<b>${beatsLeft}</b>`;
    } else if (t >= 0 && lastCount !== 0) {
      lastCount = 0;
      countin.innerHTML = '<b class="go">PLAY!</b>';
      setTimeout(() => (countin.innerHTML = ''), 700);
    }
    document.getElementById('prog')!.style.width = `${Math.max(0, Math.min(1, t / song.length)) * 100}%`;
    stage.style.setProperty('--beat', String(1 - (((t / song.spb) % 1) + 1) % 1));
    for (const L of lanes) {
      // Bots: their judgements show up exactly on time.
      if (L.plan) for (const n of L.chart) {
        if (n.t > t) break;
        if (L.judged[n.i] === undefined) { L.judged[n.i] = L.plan[n.i]; if (L.plan[n.i]) L.flash[n.l] = t; }
      }
      const { w, h, ctx: c } = fitCanvas(L.canvas);
      drawHighway(c, w, h, { chart: L.chart, lanes: L.p.pick!.lanes, t, look: 1.5, spb: song.spb, judged: L.judged, flash: L.flash, dead: L.out, mini: true });
    }
  };
  frame();
}

function updatePlayers(s: RkState): void {
  for (const L of lanes) L.p = s.players.find((p) => p.id === L.p.id) ?? L.p;
}

function mouth(id: string): void {
  const el = scene.querySelector(`.player[data-id="${id}"] .mem`);
  if (!el) return;
  el.classList.add('sing');
  clearTimeout((el as HTMLElement & { _t?: number })._t);
  (el as HTMLElement & { _t?: number })._t = window.setTimeout(() => el.classList.remove('sing'), 140);
}

function onLive(l: RkLive): void {
  const s = net.state;
  if (!s || s.phase !== 'play') return;
  const t = (net.serverNow() - (s.startAt ?? 0)) / 1000;
  let tot = 0, n = 0;
  for (const L of lanes) {
    const v = l.p[L.p.id];
    if (!v) continue;
    const [score, combo, health, out] = v;
    tot += health; n++;
    for (const [i, j] of l.j[L.p.id] ?? []) {
      if (!L.plan) {
        L.judged[i] = j;
        if (j) { L.flash[L.chart[i]!.l] = t; mouth(L.p.id); }
      }
    }
    L.el.querySelector('.sc')!.textContent = score.toLocaleString();
    L.el.querySelector('.cb')!.textContent = combo >= 5 ? `${combo} combo` : '';
    const hp = L.el.querySelector<HTMLElement>('.hp i')!;
    hp.style.width = `${(health / HEALTH_MAX) * 100}%`;
    hp.classList.toggle('low', health < 30);
    L.el.classList.toggle('shaky', health < 30 && !out);
    if (out && !L.out) {
      L.out = true;
      L.el.classList.add('hooked');
    }
  }
  if (n) hype = hype * 0.6 + (tot / n / HEALTH_MAX) * 0.4;
  const hm = document.getElementById('hype');
  if (hm) hm.style.width = `${hype * 100}%`;
  stage.classList.toggle('roaring', hype > 0.8);
}

// ------------------------------------------------------------------ playback

function playback(s: RkState): void {
  const song = songById(s.song!)!;
  const res = [...(s.results ?? [])].sort((a, b) => b.score - a.score);
  const byId = new Map(s.players.map((p) => [p.id, p]));
  scene.innerHTML = `<div class="playback">
    <div class="pb-head"><h2 class="shout">Playback!</h2><p class="sub">Here’s how <b>${esc(song.title)}</b> actually sounded.</p><div class="prog"><i id="prog"></i></div></div>
    <div class="band n${res.length}" id="band">${res.map((r, k) => {
      const p = byId.get(r.id)!;
      const inst = INSTRUMENTS[r.pick.inst]!;
      const hits = [...r.j].filter((c) => c !== '0' && c !== '-').length;
      return `<div class="card ${r.out ? 'out' : ''}" data-id="${r.id}" style="--d:${0.3 + k * 0.15}s">
        <div class="place">#${k + 1}</div>${crit(p, 'bob')}
        <b class="nm">${esc(p.name)}</b><span class="in">${inst.icon} ${esc(inst.name)} · ${LANE_NAMES[r.pick.lanes]}</span>
        <div class="big">${r.score.toLocaleString()}</div>
        <div class="stats"><span>${Math.round(r.accuracy * 100)}%<small>accuracy</small></span><span>${r.best}<small>best combo</small></span><span>${hits}/${r.j.length}<small>notes</small></span></div>
        <div class="awards">${r.awards.map((a) => `<i class="aw">${esc(a)}</i>`).join('')}</div>
      </div>`;
    }).join('')}</div>
    <div class="row"><button class="btn lime" id="b-next">Next song</button><button class="btn ghost" id="b-end">End the show</button></div>
  </div>`;
  document.getElementById('b-next')!.onclick = () => net.send(RkMsg.Skip);
  document.getElementById('b-end')!.onclick = () => net.send(RkMsg.End);
  const { ctx, synth } = audio();
  const startMs = playbackStart(s, song);
  sched = new Scheduler(synth, playbackTracks(s, (id, _n, ok) => {
    const el = scene.querySelector(`.card[data-id="${id}"]`);
    if (!el) return;
    if (ok) mouthEl(el.querySelector('.mem'));
    else { el.classList.remove('sour'); void (el as HTMLElement).offsetWidth; el.classList.add('sour'); }
  }), () => ctxTimeOf(ctx, net.serverNow(), startMs), song.spb, 0);
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const t = (net.serverNow() - startMs) / 1000;
    const pg = document.getElementById('prog');
    if (pg) pg.style.width = `${Math.max(0, Math.min(1, t / song.length)) * 100}%`;
    stage.style.setProperty('--beat', String(1 - (((t / song.spb) % 1) + 1) % 1));
  };
  frame();
  void PLAYBACK_LEAD;
}

function mouthEl(el: Element | null): void {
  if (!el) return;
  el.classList.add('sing');
  clearTimeout((el as HTMLElement & { _t?: number })._t);
  (el as HTMLElement & { _t?: number })._t = window.setTimeout(() => el.classList.remove('sing'), 140);
}

// ------------------------------------------------------------------ podium

function podium(s: RkState): void {
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const top3 = [ranked[1], ranked[0], ranked[2]];
  scene.innerHTML = `<div class="podium">
    <div class="confetti">${Array.from({ length: 60 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(i % 12) * 0.25}s;--c:${[INK.pink, INK.lime, INK.cyan, INK.sun, INK.orange][i % 5]};--r:${(i * 53) % 360}deg"></i>`).join('')}</div>
    <h2 class="shout">That’s the show!</h2>
    <div class="steps">${top3.map((p, k) => p ? `<div class="step s${[2, 1, 3][k]}" style="--d:${[0.6, 1.2, 0.2][k]}s">${crit(p, 'bob')}<b>${esc(p.name)}</b><span>${p.score.toLocaleString()}</span><div class="block">${[2, 1, 3][k]}</div></div>` : '<div class="step empty"></div>').join('')}</div>
    <div class="rest">${ranked.slice(3).map((p, k) => `<div class="sb">#${k + 4} ${crit(p)}<span>${esc(p.name)}</span><b>${p.score.toLocaleString()}</b></div>`).join('')}</div>
    <div class="row"><button class="btn lime" id="b-again">Play again</button></div>
  </div>`;
  document.getElementById('b-again')!.onclick = () => net.send(RkMsg.Again);
  audio().synth.click(audio().ctx.currentTime + 0.05, true);
}

landing();
if (params.get('code') && params.get('auto') === '1') void start(() => net.join(params.get('code')!, { role: 'screen' }));
