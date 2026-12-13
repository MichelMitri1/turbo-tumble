import './racket.css';
import { RkNet, errText } from './net';
import { RkMsg, RK_MAX_BOTS, RK_MAX_PLAYERS, SYNC_BPM, SYNC_BEATS, COUNT_IN, type RkState, type RkPlayer, type RkPick } from './protocol';
import { SONGS, PARTS, INSTRUMENTS, LANE_NAMES, JUDGE_WORDS, WINDOWS, HEALTH_MAX, songById, chartFor, judgeOffset, Perf, type ChartNote, type Judge, type Lanes, type PartId, type Song } from './music';
import { INK, logoHtml, critterSvg, esc, pips, mmss, laneColors } from './art';
import { drawHighway, fitCanvas } from './highway';
import type { Voice } from './synth';
import { Scheduler, audio, backingTracks, playbackTracks, playbackStart, ctxTimeOf } from './band';

/**
 * The phone: your instrument. Join, pick a part, tap along to sync, then play the notes as they
 * fall. Your own part sounds from your phone the moment you hit it.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('rk:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new RkNet();
let name = localStorage.getItem('rk:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('rk:avatar') ?? Math.floor(Math.random() * 8));
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
/** Tap timing correction (ms): how late this player taps vs. the true beat. */
let calib = Number(localStorage.getItem('rk:calib') ?? 'NaN');
let viewKey = '';
let error = '';
let leaving = false;
let reconnecting = 0;
let sched: Scheduler | null = null;
let raf = 0;
let timers: number[] = [];

app.innerHTML = `<div class="rk-phone"><div class="ph-top" id="top"></div><div class="ph-main" id="view"></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;

const me = (s: RkState): RkPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());

function wire(n: RkNet): void {
  n.onState = () => draw();
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4003) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('rk:seat'); viewKey = ''; return draw(); }
    void reconnect();
  };
}
wire(net);

async function reconnect(): Promise<void> {
  const s = saved();
  if (!s || reconnecting) return;
  reconnecting = 1;
  viewKey = '';
  draw();
  for (let i = 0; i < 25 && !net.room; i++) {
    try {
      net = new RkNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|full/.test(m)) { error = m; sessionStorage.removeItem('rk:seat'); break; }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  reconnecting = 0;
  viewKey = '';
  draw();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !net.room && saved()) void reconnect();
});

async function connect(create: boolean): Promise<void> {
  audio(0.95);
  error = '';
  name = name.trim().slice(0, 14);
  if (!name) { error = 'Type your name first.'; viewKey = ''; return draw(); }
  if (!create && code.length !== 4) { error = 'The room code has 4 letters — it’s on the big screen.'; viewKey = ''; return draw(); }
  localStorage.setItem('rk:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('rk:avatar', String(avatar));
  view.innerHTML = `<h2 class="shout sm" style="margin-top:40px">Joining…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar });
    else await net.join(code, { role: 'player', name, avatar });
    sessionStorage.setItem('rk:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

function clearTimers(): void {
  sched?.stop();
  sched = null;
  cancelAnimationFrame(raf);
  timers.forEach((t) => clearInterval(t));
  timers = [];
}

// ------------------------------------------------------------------ draw

function draw(): void {
  const s = net.state;
  const m = s ? me(s) : undefined;
  top.innerHTML = s && net.room ? `${logoHtml('tiny')}<span class="who">${m ? `${critterSvg(m.avatar)}<b>${esc(m.name)}</b>` : ''}</span><span class="pts">${m ? m.score.toLocaleString() : ''}</span>` : '';
  if (!net.room || !s) {
    const key = `join|${reconnecting}|${error}`;
    if (key === viewKey) return;
    viewKey = key;
    clearTimers();
    return joinView();
  }
  if (!m) return;
  if (m.sitting && s.phase !== 'lobby' && s.phase !== 'setlist' && s.phase !== 'podium') {
    const key = `sit|${s.phase}`;
    if (key === viewKey) return;
    viewKey = key;
    clearTimers();
    view.innerHTML = `<div class="center">${critterSvg(m.avatar, 'bigc bob')}<h2 class="shout sm">In the wings</h2><p>This song’s already going. You’re in for the next one!</p></div>`;
    return;
  }
  switch (s.phase) {
    case 'lobby': return lobby(s, m);
    case 'setlist': return setlist(s, m);
    case 'parts': return partsView(s, m);
    case 'tune': return tuneView(s, m);
    case 'play': return playView(s, m);
    case 'playback': return playbackView(s, m);
    case 'podium': return podiumView(s, m);
  }
}

function joinView(): void {
  if (reconnecting) {
    view.innerHTML = `<div class="center"><h2 class="shout sm">Reconnecting…</h2></div>`;
    return;
  }
  view.innerHTML = `<div class="join">
    ${logoHtml('mid')}
    <label>ROOM CODE<input id="j-code" maxlength="4" autocapitalize="characters" autocomplete="off" placeholder="ABCD" value="${esc(code)}" /></label>
    <label>NAME<input id="j-name" maxlength="14" autocomplete="nickname" placeholder="Your stage name" value="${esc(name)}" /></label>
    <div class="avs">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<button class="av ${i === avatar ? 'on' : ''}" data-i="${i}">${critterSvg(i)}</button>`).join('')}</div>
    ${error ? `<div class="err">${esc(error)}</div>` : ''}
    <button class="btn pink big" id="j-go">Join the band</button>
    <button class="btn ghost" id="j-new">Start a show (no TV)</button>
    <p class="foot">Got a TV or laptop? Open <b>${esc(location.host)}/racket</b> on it to be the stage.</p>
  </div>`;
  const ci = document.getElementById('j-code') as HTMLInputElement;
  const ni = document.getElementById('j-name') as HTMLInputElement;
  ci.oninput = () => (code = ci.value.toUpperCase().replace(/[^A-Z]/g, ''));
  ni.oninput = () => (name = ni.value);
  if (code.length === 4 && !name) ni.focus();
  view.querySelectorAll<HTMLButtonElement>('.av').forEach((b) => (b.onclick = () => {
    avatar = Number(b.dataset.i);
    view.querySelectorAll('.av').forEach((x) => x.classList.toggle('on', x === b));
  }));
  document.getElementById('j-go')!.onclick = () => void connect(false);
  document.getElementById('j-new')!.onclick = () => void connect(true);
}

// ------------------------------------------------------------------ lobby / setlist

function lobby(s: RkState, m: RkPlayer): void {
  const key = `lobby|${m.vip}|${s.players.length}|${s.config.bots}|${s.config.unlockAll}|${s.hasScreen}`;
  if (key === viewKey) return;
  viewKey = key;
  clearTimers();
  view.innerHTML = `<div class="center">
    ${critterSvg(m.avatar, 'bigc bob')}
    <h2 class="shout sm">You’re in the band!</h2>
    <p>${s.players.length} on stage${s.config.bots ? ` (${s.config.bots} bot${s.config.bots > 1 ? 's' : ''})` : ''}.</p>
    ${!s.hasScreen ? `<p class="codebig">Room <b>${esc(s.code)}</b></p>` : ''}
    ${m.vip ? `<div class="vipbox">
      <div class="botrow"><span>Bots</span><button class="btn sm" id="b-less">−</button><b>${s.config.bots}</b><button class="btn sm" id="b-more" ${s.config.bots >= Math.min(RK_MAX_BOTS, RK_MAX_PLAYERS - s.players.filter((p) => !p.bot).length) ? 'disabled' : ''}>+</button></div>
      <label class="tog"><input type="checkbox" id="b-unlock" ${s.config.unlockAll ? 'checked' : ''}/> Unlock every song</label>
      <button class="btn pink big" id="b-start">Start the show</button></div>` : '<p class="dim">Waiting for the VIP to start the show…</p>'}
    ${!s.hasScreen ? `<p class="foot">No big screen? You can play just on phones. To use a TV or laptop as the stage, open <b>${esc(location.host)}/racket/?code=${esc(s.code)}</b></p>` : ''}
  </div>`;
  if (m.vip) {
    document.getElementById('b-less')!.onclick = () => net.send(RkMsg.Config, { bots: s.config.bots - 1 });
    document.getElementById('b-more')!.onclick = () => net.send(RkMsg.Config, { bots: s.config.bots + 1 });
    (document.getElementById('b-unlock') as HTMLInputElement).onchange = (e) => net.send(RkMsg.Config, { unlockAll: (e.target as HTMLInputElement).checked });
    document.getElementById('b-start')!.onclick = () => { audio(); net.send(RkMsg.Start); };
  }
}

function setlist(s: RkState, m: RkPlayer): void {
  const key = `setlist|${m.vip}|${s.songsPlayed}|${s.config.unlockAll}`;
  if (key === viewKey) return;
  viewKey = key;
  clearTimers();
  if (!m.vip) {
    const vip = s.players.find((p) => p.vip);
    view.innerHTML = `<div class="center">${critterSvg(m.avatar, 'bigc bob')}<h2 class="shout sm">Next up…</h2><p>${vip ? `<b>${esc(vip.name)}</b> is picking a song.` : 'Picking a song.'}</p></div>`;
    return;
  }
  view.innerHTML = `<div class="list"><h2 class="shout sm">Pick a song</h2>${SONGS.map((d) => {
    const locked = (d.unlockAfter ?? 0) > s.songsPlayed && !s.config.unlockAll;
    const song = songById(d.id)!;
    return `<button class="songrow ${locked ? 'locked' : ''}" data-id="${d.id}" style="--a:${d.colors[0]};--b:${d.colors[1]}" ${locked ? 'disabled' : ''}>
      <b>${esc(d.title)}</b><span>${esc(d.by)}</span><em>${locked ? `🔒 play ${d.unlockAfter! - s.songsPlayed} more` : `${mmss(song.length)} · ${pips(d.diff)}`}</em></button>`;
  }).join('')}${s.songsPlayed ? '<button class="btn ghost" id="b-end">End the show</button>' : ''}</div>`;
  view.querySelectorAll<HTMLButtonElement>('.songrow').forEach((b) => (b.onclick = () => { audio(); net.send(RkMsg.Song, { id: b.dataset.id }); }));
  document.getElementById('b-end')?.addEventListener('click', () => net.send(RkMsg.End));
}

// ------------------------------------------------------------------ parts

let myPick: RkPick | null = null;

function preview(inst: string, part: PartId): void {
  const { synth, ctx } = audio();
  const at = ctx.currentTime + 0.02;
  if (part === 'beat') ['kick', 'hat', 'snare', 'hat'].forEach((k, i) => synth.play(inst, { p: [], k: [k as 'kick'], l: i % 3 }, at + i * 0.15, 0.1));
  else if (part === 'bits') [0, 1, 2].forEach((l) => synth.play(inst, { p: [], k: [(['clap', 'bell', 'honk'] as const)[l]!], l }, at + l * 0.18, 0.1));
  else {
    const base = part === 'bass' ? 40 : part === 'chords' ? 60 : 67;
    const notes = part === 'chords' ? [[60, 64, 67]] : [[base], [base + 4], [base + 7]];
    notes.forEach((p, i) => synth.play(inst, { p, l: i }, at + i * 0.17, part === 'chords' ? 0.5 : 0.16, 0.8));
  }
}

function partsView(s: RkState, m: RkPlayer): void {
  if (m.pick && !myPick) myPick = { ...m.pick };
  const others = s.players.filter((p) => p.id !== m.id && !p.sitting && p.pick);
  const key = `parts|${s.song}|${m.ready}|${JSON.stringify(myPick)}|${others.map((p) => p.id + p.pick!.part).join()}`;
  if (key === viewKey) return;
  viewKey = key;
  clearTimers();
  const song = songById(s.song!)!;
  if (m.ready) {
    const inst = INSTRUMENTS[m.pick!.inst]!;
    view.innerHTML = `<div class="center">${critterSvg(m.avatar, 'bigc bob')}<h2 class="shout sm">Ready!</h2><p>${inst.icon} ${esc(inst.name)} on <b>${esc(PARTS.find((p) => p.id === m.pick!.part)!.name)}</b> (${LANE_NAMES[m.pick!.lanes]})</p><p class="dim">Waiting for the rest of the band…</p></div>`;
    return;
  }
  const pk = myPick;
  view.innerHTML = `<div class="partsv">
    <div class="songtag" style="--a:${song.colors[0]};--b:${song.colors[1]}"><b>${esc(song.title)}</b><span>${song.bpm} BPM · ${pips(song.diff)}</span></div>
    <h3>1 · Pick a part</h3>
    <div class="partgrid">${PARTS.map((p) => {
      const who = others.filter((o) => o.pick!.part === p.id);
      return `<button class="part ${pk?.part === p.id ? 'on' : ''}" data-p="${p.id}"><b>${esc(p.name)}</b><span>${esc(p.blurb)}</span>${who.length ? `<em>${who.map((o) => esc(o.name)).join(', ')}</em>` : ''}</button>`;
    }).join('')}</div>
    ${pk ? `<h3>2 · Pick an instrument</h3>
    <div class="insts">${PARTS.find((p) => p.id === pk.part)!.insts.map((i) => `<button class="inst ${pk.inst === i ? 'on' : ''}" data-i="${i}"><span>${INSTRUMENTS[i]!.icon}</span>${esc(INSTRUMENTS[i]!.name)}</button>`).join('')}</div>
    <h3>3 · How hard?</h3>
    <div class="diffs">${([3, 4, 5] as Lanes[]).map((l) => `<button class="diff l${l} ${pk.lanes === l ? 'on' : ''}" data-l="${l}"><b>${LANE_NAMES[l]}</b><span>${l} buttons</span></button>`).join('')}</div>
    <button class="btn pink big" id="b-ready">I’m ready</button>` : ''}
  </div>`;
  const send = () => net.send(RkMsg.Pick, myPick);
  view.querySelectorAll<HTMLButtonElement>('.part').forEach((b) => (b.onclick = () => {
    const part = PARTS.find((p) => p.id === b.dataset.p)!;
    myPick = { part: part.id, inst: part.insts[0]!, lanes: (myPick?.lanes ?? (Number(localStorage.getItem('rk:lanes')) || 3)) as Lanes };
    preview(myPick.inst, part.id);
    send();
    draw();
  }));
  view.querySelectorAll<HTMLButtonElement>('.inst').forEach((b) => (b.onclick = () => {
    myPick = { ...myPick!, inst: b.dataset.i! };
    preview(myPick.inst, myPick.part);
    send();
    draw();
  }));
  view.querySelectorAll<HTMLButtonElement>('.diff').forEach((b) => (b.onclick = () => {
    myPick = { ...myPick!, lanes: Number(b.dataset.l) as Lanes };
    localStorage.setItem('rk:lanes', String(myPick.lanes));
    send();
    draw();
  }));
  document.getElementById('b-ready')?.addEventListener('click', () => { send(); net.send(RkMsg.Ready); buzz(30); });
}

// ------------------------------------------------------------------ tune (tap-along)

function tuneView(s: RkState, m: RkPlayer): void {
  myPick = null;
  const key = `tune|${m.synced}`;
  if (key === viewKey) return;
  viewKey = key;
  clearTimers();
  if (m.synced) {
    view.innerHTML = `<div class="center">${critterSvg(m.avatar, 'bigc bob')}<h2 class="shout sm">In time!</h2><p class="dim">Get ready… the song starts in a moment.</p></div>`;
    return;
  }
  const beat = 60000 / SYNC_BPM;
  const offs: number[] = [];
  const has = Number.isFinite(calib);
  view.innerHTML = `<div class="tunev">
    <h2 class="shout sm">Tap along!</h2>
    <p>${s.hasScreen ? 'Listen to the clicks from the big screen' : 'Listen to the clicks'} and tap the drum on every one.</p>
    <button class="tapdrum" id="tap"><span>TAP</span></button>
    <div class="taps" id="taps">${Array.from({ length: SYNC_BEATS }, () => '<i></i>').join('')}</div>
    <p class="dim" id="tres">${has ? `Your saved timing: ${calib >= 0 ? '+' : ''}${Math.round(calib)} ms` : ''}</p>
    ${has ? '<button class="btn ghost" id="b-keep">Keep my saved timing</button>' : ''}
  </div>`;
  const drum = document.getElementById('tap')!;
  // Without a big screen, the phone clicks for itself.
  if (!s.hasScreen) {
    const { ctx, synth } = audio();
    let next = Math.ceil((net.serverNow() + 200) / beat);
    timers.push(window.setInterval(() => {
      const now = net.serverNow();
      while (next * beat < now + 300) { synth.click(ctxTimeOf(ctx, now, next * beat), next % 4 === 0); next++; }
    }, 50));
  }
  timers.push(window.setInterval(() => {
    const ph = (net.serverNow() % beat) / beat;
    drum.style.setProperty('--p', String(ph < 0.15 ? 1 - ph / 0.15 : 0));
  }, 30));
  const finish = (v: number) => {
    calib = v;
    localStorage.setItem('rk:calib', String(Math.round(v)));
    net.send(RkMsg.Synced);
    buzz([20, 40, 20]);
  };
  drum.onpointerdown = (e) => {
    e.preventDefault();
    const t = net.serverNow();
    let off = t - Math.round(t / beat) * beat;
    if (off < -beat * 0.35) off += beat;
    offs.push(off);
    buzz(12);
    drum.classList.remove('hit'); void drum.offsetWidth; drum.classList.add('hit');
    const dots = document.querySelectorAll('#taps i');
    dots[Math.min(dots.length - 1, offs.length - 1)]?.classList.add('on');
    if (offs.length >= SYNC_BEATS) {
      const use = offs.slice(2).sort((a, b) => a - b);
      const med = use[Math.floor(use.length / 2)]!;
      document.getElementById('tres')!.textContent = `Your timing: ${med >= 0 ? '+' : ''}${Math.round(med)} ms`;
      finish(med);
    }
  };
  document.getElementById('b-keep')?.addEventListener('click', () => finish(calib));
}

// ------------------------------------------------------------------ play

interface Hold { n: ChartNote; voice: Voice; j: Judge; o: number }
interface Game {
  key: string;
  song: Song;
  chart: ChartNote[];
  lanes: Lanes;
  inst: string;
  perf: Perf;
  judged: Array<Judge | undefined>;
  cursor: number;
  holds: Map<number, Hold>;
  holding: Set<number>;
  pointers: Map<number, number>;
  pressed: boolean[];
  flash: number[];
  pending: number[][];
  hooked: boolean;
}
let game: Game | null = null;
const AUTO = params.get('autoplay') === '1';
const AUTO_MISS = Number(params.get('miss') ?? '0.04');
const autoDone = new Set<number>();
const KEYS: Record<Lanes, string[]> = { 3: ['f', 'j', 'k'], 4: ['d', 'f', 'j', 'k'], 5: ['d', 'f', 'j', 'k', 'l'] };

function songT(s: RkState): number {
  return (net.serverNow() - s.startAt!) / 1000 - (Number.isFinite(calib) ? calib : 0) / 1000;
}

function playView(s: RkState, m: RkPlayer): void {
  const key = `play|${s.startAt}`;
  if (key === viewKey) return;
  viewKey = key;
  clearTimers();
  const song = songById(s.song!)!;
  const pick = m.pick!;
  const chart = chartFor(song.id, pick.part, pick.lanes);
  const g: Game = game = {
    key, song, chart, lanes: pick.lanes, inst: pick.inst, perf: new Perf(pick.lanes, chart.length), judged: new Array(chart.length), cursor: 0,
    holds: new Map(), holding: new Set(), pointers: new Map(), pressed: [false, false, false, false, false], flash: [-9, -9, -9, -9, -9], pending: [], hooked: false,
  };
  autoDone.clear();
  const inst = INSTRUMENTS[pick.inst]!;
  view.innerHTML = `<div class="playv">
    <div class="hud"><div class="hl"><b id="g-score">0</b><span id="g-combo"></span></div><div class="hr"><span>${inst.icon} ${esc(inst.name)}</span><div class="hp"><i id="g-hp"></i></div></div></div>
    <div class="prog"><i id="g-prog"></i></div>
    <div class="hwy"><canvas id="g-cv"></canvas><div class="judge" id="g-j"></div><div class="countin" id="g-ci"></div>
      <div class="keys">${laneColors(pick.lanes).map((c, l) => `<i style="--c:${c}">${KEYS[pick.lanes][l]!.toUpperCase()}</i>`).join('')}</div></div>
    <div class="hookover" id="g-hook"><div class="hookcard"><span class="hk">🪝</span><h2 class="shout sm">You got the hook!</h2><p>The band plays on without you. Next song, you’re back.</p></div></div>
  </div>`;
  const cv = document.getElementById('g-cv') as HTMLCanvasElement;
  const jEl = document.getElementById('g-j')!;
  const ci = document.getElementById('g-ci')!;
  const { ctx, synth } = audio(0.95);
  // No big screen: the VIP's phone plays the rest of the band.
  if (!s.hasScreen && m.vip) sched = new Scheduler(synth, backingTracks(s), () => ctxTimeOf(ctx, net.serverNow(), s.startAt!), song.spb, COUNT_IN);

  const say = (j: Judge) => {
    jEl.className = `judge j${j}`;
    jEl.textContent = JUDGE_WORDS[j];
    void jEl.offsetWidth;
    jEl.classList.add('pop');
  };
  const commit = (n: ChartNote, j: Judge, o: number, kept: number) => {
    g.judged[n.i] = j;
    g.perf.apply(j, kept, n.h ? n.d : 0);
    g.pending.push([n.i, j, Math.round(o), Math.round(kept * 100)]);
  };
  const hit = (lane: number) => {
    if (g.hooked) return;
    const t = songT(s);
    g.pressed[lane] = true;
    let best: ChartNote | null = null;
    for (let i = g.cursor; i < g.chart.length; i++) {
      const n = g.chart[i]!;
      if (n.t > t + WINDOWS[2]) break;
      if (n.l !== lane || g.judged[n.i] !== undefined || g.holding.has(n.i)) continue;
      if (Math.abs(n.t - t) <= WINDOWS[2] && (!best || Math.abs(n.t - t) < Math.abs(best.t - t))) best = n;
    }
    if (!best) return;
    const off = t - best.t;
    const j = judgeOffset(off) || 1;
    g.flash[lane] = t;
    say(j as Judge);
    const voice = synth.play(g.inst, best, ctx.currentTime, best.h ? best.h + 0.2 : Math.max(0.12, best.d * song.spb * 0.92), 0.95);
    if (best.h) {
      g.holds.set(lane, { n: best, voice, j: j as Judge, o: off * 1000 });
      g.holding.add(best.i);
    } else commit(best, j as Judge, off * 1000, 0);
  };
  const release = (lane: number) => {
    g.pressed[lane] = false;
    const h = g.holds.get(lane);
    if (!h) return;
    const t = songT(s);
    const kept = Math.max(0, Math.min(1, (t - h.n.t) / h.n.h));
    h.voice.stop(ctx.currentTime + 0.03);
    g.holds.delete(lane);
    g.holding.delete(h.n.i);
    commit(h.n, h.j, h.o, kept > 0.9 ? 1 : kept);
  };
  const laneAt = (x: number) => {
    const r = cv.getBoundingClientRect();
    return Math.max(0, Math.min(g.lanes - 1, Math.floor(((x - r.left) / r.width) * g.lanes)));
  };
  const hw = cv.parentElement!;
  hw.onpointerdown = (e) => {
    e.preventDefault();
    const l = laneAt(e.clientX);
    g.pointers.set(e.pointerId, l);
    hw.setPointerCapture?.(e.pointerId);
    hit(l);
  };
  const up = (e: PointerEvent) => {
    const l = g.pointers.get(e.pointerId);
    if (l === undefined) return;
    g.pointers.delete(e.pointerId);
    if (![...g.pointers.values()].includes(l)) release(l);
  };
  hw.onpointerup = up;
  hw.onpointercancel = up;
  const keys = KEYS[g.lanes];
  const kd = (e: KeyboardEvent) => {
    const l = keys.indexOf(e.key.toLowerCase());
    if (l < 0 || e.repeat) return;
    hit(l);
  };
  const ku = (e: KeyboardEvent) => {
    const l = keys.indexOf(e.key.toLowerCase());
    if (l >= 0) release(l);
  };
  addEventListener('keydown', kd);
  addEventListener('keyup', ku);
  timers.push(window.setInterval(() => {
    if (g.pending.length) { net.send(RkMsg.Hits, { k: g.pending }); g.pending = []; }
  }, 120));
  let lastCount = 99;
  const scoreEl = document.getElementById('g-score')!;
  const comboEl = document.getElementById('g-combo')!;
  const hpEl = document.getElementById('g-hp')!;
  const progEl = document.getElementById('g-prog')!;
  const frame = () => {
    if (game !== g || net.state?.phase !== 'play') { removeEventListener('keydown', kd); removeEventListener('keyup', ku); return; }
    raf = requestAnimationFrame(frame);
    const t = songT(s);
    // Count-in.
    const left = Math.ceil(-t / song.spb);
    if (t < 0 && left <= COUNT_IN && left !== lastCount) { lastCount = left; ci.innerHTML = `<b>${left}</b>`; }
    else if (t >= 0 && lastCount !== 0) { lastCount = 0; ci.innerHTML = '<b class="go">GO!</b>'; setTimeout(() => (ci.innerHTML = ''), 600); }
    // Dev/test: ?autoplay=1 plays itself (a little early or late, sometimes not at all).
    if (AUTO) for (let i = g.cursor; i < g.chart.length; i++) {
      const n = g.chart[i]!;
      if (n.t > t + 0.02) break;
      if (g.judged[n.i] !== undefined || g.holding.has(n.i) || autoDone.has(n.i)) continue;
      autoDone.add(n.i);
      if (Math.random() < AUTO_MISS) continue;
      hit(n.l);
      const l = n.l;
      setTimeout(() => release(l), n.h ? n.h * 1000 : 60);
    }
    // Holds that ran their full length.
    for (const [lane, h] of g.holds) if (t >= h.n.t + h.n.h) { const p = g.pressed[lane]; release(lane); g.pressed[lane] = p; }
    // Notes that went by.
    for (let i = g.cursor; i < g.chart.length; i++) {
      const n = g.chart[i]!;
      if (n.t >= t - WINDOWS[2]) break;
      if (g.judged[n.i] !== undefined || g.holding.has(n.i)) continue;
      if (!g.hooked) { commit(n, 0, 0, 0); say(0); } else g.judged[n.i] = 0;
    }
    while (g.cursor < g.chart.length && g.judged[g.cursor] !== undefined) g.cursor++;
    if (g.perf.out && !g.hooked) {
      g.hooked = true;
      for (const h of g.holds.values()) h.voice.stop();
      g.holds.clear();
      g.holding.clear();
      document.getElementById('g-hook')!.classList.add('on');
      buzz([80, 60, 160]);
    }
    scoreEl.textContent = g.perf.score.toLocaleString();
    comboEl.textContent = g.perf.combo >= 5 ? `${g.perf.combo} combo ×${g.perf.mult}` : '';
    hpEl.style.width = `${(g.perf.health / HEALTH_MAX) * 100}%`;
    hpEl.classList.toggle('low', g.perf.health < 30);
    progEl.style.width = `${Math.max(0, Math.min(1, t / song.length)) * 100}%`;
    const { w, h, ctx: c } = fitCanvas(cv);
    drawHighway(c, w, h, { chart: g.chart, lanes: g.lanes, t, look: g.lanes === 5 ? 1.25 : g.lanes === 4 ? 1.45 : 1.65, spb: song.spb, judged: g.judged, holding: g.holding, pressed: g.pressed, flash: g.flash, dead: g.hooked });
  };
  frame();
}

// ------------------------------------------------------------------ playback / podium

function playbackView(s: RkState, m: RkPlayer): void {
  const key = `playback|${s.songsPlayed}|${m.vip}`;
  if (key === viewKey) return;
  viewKey = key;
  clearTimers();
  game = null;
  const r = s.results?.find((x) => x.id === m.id);
  const ranked = [...(s.results ?? [])].sort((a, b) => b.score - a.score);
  const place = r ? ranked.indexOf(r) + 1 : 0;
  const song = songById(s.song!)!;
  const counts = r ? [0, 1, 2, 3].map((k) => [...r.j].filter((c) => c === String(k)).length) : [0, 0, 0, 0];
  view.innerHTML = `<div class="center resv">
    ${critterSvg(m.avatar, 'bigc bob')}
    ${r ? `<div class="place">#${place}<small> of ${ranked.length}</small></div>
    <div class="bigscore">${r.score.toLocaleString()}</div>
    <div class="awards">${r.awards.map((a) => `<i class="aw">${esc(a)}</i>`).join('')}</div>
    <div class="stats"><span>${Math.round(r.accuracy * 100)}%<small>accuracy</small></span><span>${r.best}<small>best combo</small></span></div>
    <div class="jcounts">${[3, 2, 1, 0].map((k) => `<span class="j${k}">${JUDGE_WORDS[k]}<b>${counts[k]}</b></span>`).join('')}</div>` : '<p>You sat this one out.</p>'}
    <p class="dim">${s.hasScreen ? 'Listen to the playback on the big screen!' : 'Here’s the playback…'}</p>
    ${m.vip ? `<div class="row"><button class="btn lime" id="b-next">Next song</button><button class="btn ghost" id="b-end">End the show</button></div>` : ''}
  </div>`;
  document.getElementById('b-next')?.addEventListener('click', () => net.send(RkMsg.Skip));
  document.getElementById('b-end')?.addEventListener('click', () => net.send(RkMsg.End));
  if (!s.hasScreen && m.vip) {
    const { ctx, synth } = audio();
    const at = playbackStart(s, song);
    sched = new Scheduler(synth, playbackTracks(s), () => ctxTimeOf(ctx, net.serverNow(), at), song.spb, 0);
  }
}

function podiumView(s: RkState, m: RkPlayer): void {
  const key = `podium|${m.vip}`;
  if (key === viewKey) return;
  viewKey = key;
  clearTimers();
  const ranked = [...s.players].sort((a, b) => b.score - a.score);
  const place = ranked.findIndex((p) => p.id === m.id) + 1;
  view.innerHTML = `<div class="center">
    ${critterSvg(m.avatar, 'bigc bob')}
    <h2 class="shout sm">${place === 1 ? 'Headliner!' : 'That’s the show!'}</h2>
    <div class="place">#${place}<small> of ${ranked.length}</small></div>
    <div class="bigscore">${m.score.toLocaleString()}</div>
    <div class="mini-board">${ranked.map((p, k) => `<div class="${p.id === m.id ? 'me' : ''}"><span>#${k + 1}</span>${critterSvg(p.avatar)}<b>${esc(p.name)}</b><em>${p.score.toLocaleString()}</em></div>`).join('')}</div>
    ${m.vip ? '<button class="btn lime big" id="b-again">Play again</button>' : ''}
  </div>`;
  document.getElementById('b-again')?.addEventListener('click', () => net.send(RkMsg.Again));
}

addEventListener('pagehide', () => { leaving = true; });
draw();
void INK;
