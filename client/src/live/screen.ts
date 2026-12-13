import QRCode from 'qrcode';
import './live.css';
import { publicJoinBase } from '../net/serverUrl';
import { WEAPON } from '../fps/sim/weapons';
import { LfNet, errText } from './net';
import { GUN_LADDER, LfMsg, MODES, RESPAWN_TIMES, TEAMS, TIME_LIMITS, type LfMode, type LfPlayer, type LfState } from './protocol';

/**
 * The big screen: hosts the match, shows the QR code (an https address: phones only open their
 * camera on secure pages), then the scoreboard, the kill feed and every killcam photo as it lands.
 */
const net = new LfNet();
const app = document.getElementById('app')!;
document.body.classList.add('screen');
let joinUrl = '';
let qr = '';
let why = '';
const cams: Array<{ victim: string; killer: string; jpg: string; t: number }> = [];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pl = (s: LfState, id?: string) => s.players.find((p) => p.id === id);

function landing(err = ''): void {
  app.innerHTML = `<div class="scr landing">
    <div class="logo huge">LIVE<b>FIRE</b></div>
    <p class="tag">An AR shooter for a real room. Phones are the guns: aim the camera, pull the trigger.</p>
    <button class="btn big" id="go-host">Host a match on this screen</button>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
    <ul class="how wide">
      <li>Everyone scans the QR code, allows the camera, then scans their own shirt so phones can tell players apart.</li>
      <li>Wear different colours. Play somewhere with room to move and nothing to trip over.</li>
      <li>Grenades land at real distances: when one lands on you, your phone tells you to <b>run</b>.</li>
    </ul>
  </div>`;
  document.getElementById('go-host')!.onclick = () => void start();
}

async function start(): Promise<void> {
  app.innerHTML = `<div class="scr center"><div class="logo huge">LIVE<b>FIRE</b></div></div>`;
  try {
    await net.create({ role: 'screen' });
    const code = net.state?.code ?? net.room?.roomId ?? '';
    joinUrl = await resolveJoinUrl(code);
    qr = joinUrl ? await QRCode.toDataURL(joinUrl, { margin: 1, width: 320, color: { dark: '#0b0d10', light: '#ffffff' } }) : '';
    if (net.state) render(net.state);
  } catch (e) {
    landing(errText(e));
  }
}

/** Phones need https for the camera: this site if it is https, else the public tunnel, else the dev server's https door. */
async function resolveJoinUrl(code: string): Promise<string> {
  const path = `/live-fire/play/?code=${code}`;
  if (location.protocol === 'https:') return `${location.origin}${path}`;
  const pub = await publicJoinBase();
  if (pub) return `${pub}${path}`;
  try {
    const r = (await (await fetch('/__lan')).json()) as { ips: string[]; httpsPort: number };
    const ip = r.ips[0];
    if (ip && r.httpsPort) return `https://${ip}:${r.httpsPort}${path}&server=${encodeURIComponent(`wss://${ip}:${r.httpsPort}`)}`;
    why = 'The https address for phones isn’t running (it needs openssl on this computer).';
  } catch {
    why = 'Phones need an https address: open this page from your Render site, or run `npm run dev` on this computer.';
  }
  return `${location.origin}${path}`;
}

net.onState = (s) => render(s);
net.onEv = (e) => {
  if (e.k === 'cam') {
    cams.unshift({ victim: e.victim, killer: e.killer, jpg: e.jpg, t: Date.now() });
    if (cams.length > 24) cams.pop();
    if (net.state) render(net.state);
  }
};
net.onClosed = () => landing('Lost the connection to the game server.');

let clockTimer = 0;
function render(s: LfState): void {
  if (!joinUrl) return;
  clearInterval(clockTimer);
  if (s.phase !== 'live' && s.phase !== 'countdown') lastLive = '';
  if (s.phase === 'lobby') return lobby(s);
  if (s.phase === 'end') return end(s);
  live(s);
  clockTimer = window.setInterval(() => {
    const el = document.getElementById('clock');
    if (el) el.textContent = clock();
  }, 500);
}

const clock = () => {
  const left = Math.ceil(net.remaining() / 1000);
  return net.state?.phase === 'countdown' ? String(left) : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
};

const swatch = (p: LfPlayer) => `<span class="sws">${(p.swatch ?? []).map((c) => `<i style="background:${c}"></i>`).join('') || (p.bot ? '<i class="botsw">🤖</i>' : '<i class="none">?</i>')}</span>`;

function lobby(s: LfState): void {
  const cfg = s.config, teams = MODES[cfg.mode].teams;
  const chip = (p: LfPlayer) => `<div class="pchip big ${p.bot ? 'bot' : ''}" style="--tc:${teams ? TEAMS[p.team].color : '#e8e8e8'}">${swatch(p)}${esc(p.name)}${p.ready || p.bot ? '' : ' <small>scanning…</small>'}</div>`;
  const opt = (k: string, key: string, vals: Array<string | number>, cur: string | number, label: (v: string | number) => string) =>
    `<div class="opt"><span>${k}</span>${vals.map((v) => `<button class="seg ${v === cur ? 'on' : ''}" data-k="${key}" data-v="${v}">${label(v)}</button>`).join('')}</div>`;
  app.innerHTML = `<div class="scr lobby">
    <div class="join">
      <div class="logo">LIVE<b>FIRE</b></div>
      <img class="qr" src="${qr}" alt="QR code to join"/>
      <div class="url">${esc(joinUrl.replace(/^https?:\/\//, '').replace(/\?.*$/, ''))}</div>
      <div class="bigcode">${esc(s.code)}</div>
      ${why ? `<div class="err small">${esc(why)}</div>` : ''}
      ${/^https:\/\/\d/.test(joinUrl) ? '<p class="hint">Phones on this Wi-Fi: Safari warns about the certificate once — tap Show Details → visit this website.</p>' : ''}
    </div>
    <div class="side">
      <h2>${MODES[cfg.mode].name}</h2><p class="desc">${MODES[cfg.mode].desc}</p>
      <div class="roster">${teams
        ? [0, 1].map((t) => `<div class="tcol" style="--tc:${TEAMS[t]!.color}"><h3>${TEAMS[t]!.name}</h3>${s.players.filter((p) => p.team === t).map(chip).join('') || '<p class="empty">—</p>'}</div>`).join('')
        : `<div class="tcol wide">${s.players.map(chip).join('') || '<p class="empty">Scan the code to join</p>'}</div>`}</div>
      <div class="settings open">
        ${opt('Mode', 'mode', Object.keys(MODES), cfg.mode, (v) => MODES[v as LfMode].name)}
        ${cfg.mode !== 'gun' ? opt('Kill limit', 'limit', MODES[cfg.mode].limits, cfg.limit, String) : ''}
        ${opt('Minutes', 'minutes', TIME_LIMITS, cfg.minutes, String)}
        ${opt('Respawn', 'respawn', RESPAWN_TIMES, cfg.respawn, (v) => `${v}s`)}
        ${opt('AR bots', 'bots', [0, 1, 2, 3, 4, 6, 8], cfg.bots, String)}
      </div>
      <button class="btn big" id="start" ${s.players.some((p) => !p.bot) ? '' : 'disabled'}>Start match</button>
    </div>
  </div>`;
  app.querySelectorAll<HTMLElement>('[data-k]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.k!;
    net.send(LfMsg.Config, { [k]: k === 'mode' ? b.dataset.v : Number(b.dataset.v) });
  }));
  document.getElementById('start')!.onclick = () => net.send(LfMsg.Start);
}

function board(s: LfState, list: LfPlayer[]): string {
  const teams = MODES[s.config.mode].teams;
  return `<table class="board big"><tr><th></th><th>K</th><th>D</th><th>${s.config.mode === 'gun' ? 'Gun' : 'Streak'}</th><th>Score</th></tr>
    ${list.map((p) => `<tr class="${p.alive ? '' : 'gone'}"><td>${swatch(p)}<b style="color:${teams ? TEAMS[p.team].color : '#fff'}">${esc(p.name)}</b>${p.alive ? '' : ' ☠'}</td><td>${p.kills}</td><td>${p.deaths}</td>
      <td>${s.config.mode === 'gun' ? `${p.level + 1}/${GUN_LADDER.length}` : p.streak}</td><td>${p.score}</td></tr>`).join('')}</table>`;
}

function feedHtml(s: LfState): string {
  const teams = MODES[s.config.mode].teams;
  return s.feed.map((f) => {
    const k = pl(s, f.killer), v = pl(s, f.victim);
    const col = (p?: LfPlayer) => (teams && p ? TEAMS[p.team].color : '#fff');
    const how = f.how === 'frag' ? '💥 Frag' : f.how === 'strike' ? '✈ Strike' : f.how === 'nuke' ? '☢ Zero Hour' : `${WEAPON[f.weapon]?.name ?? f.weapon}${f.head ? ' ⌖' : ''}`;
    return `<div class="fl"><b style="color:${col(k)}">${esc(k?.name ?? '?')}</b><i>${esc(how)}</i><b style="color:${col(v)}">${esc(v?.name ?? '?')}</b></div>`;
  }).join('');
}

function live(s: LfState): void {
  const teams = MODES[s.config.mode].teams;
  const ranked = [...s.players].sort((a, b) => b.score - a.score || b.kills - a.kills);
  const top = cams[0];
  const head = teams
    ? `<div class="tscore" style="--tc:${TEAMS[0].color}">${TEAMS[0].name}<b>${s.scores[0]}</b></div><div class="clockbox"><b id="clock">${clock()}</b><small>${s.config.limit} to win</small></div><div class="tscore r" style="--tc:${TEAMS[1].color}"><b>${s.scores[1]}</b>${TEAMS[1].name}</div>`
    : `<div class="tscore">${MODES[s.config.mode].name}</div><div class="clockbox"><b id="clock">${clock()}</b><small>${s.config.mode === 'gun' ? `${GUN_LADDER.length} guns` : `${s.config.limit} kills`}</small></div><div class="tscore r">Room ${esc(s.code)}</div>`;
  const alerts = [
    ...Object.entries(s.uav).filter(([, u]) => u > net.serverNow()).map(([k]) => `UAV · ${k.startsWith('t') ? TEAMS[Number(k[1])]!.name : esc(pl(s, k)?.name ?? '')}`),
    ...Object.entries(s.emp).filter(([, u]) => u > net.serverNow()).map(([k]) => `EMP · ${k.startsWith('t') ? TEAMS[Number(k[1])]!.name : esc(pl(s, k)?.name ?? '')}`),
  ];
  const html = `<div class="scr live">
    <div class="shead">${head}</div>
    ${s.phase === 'countdown' ? `<div class="countdown">GET READY</div>` : ''}
    <div class="sgrid">
      <div class="col">${board(s, ranked)}</div>
      <div class="col mid">
        ${top ? `<div class="kcbig"><img src="${top.jpg}" alt="killcam"/><div class="kcl"><b>${esc(pl(s, top.killer)?.name ?? '?')}</b> got <b>${esc(pl(s, top.victim)?.name ?? '?')}</b></div><span class="tagk">KILLCAM</span></div>` : '<div class="kcbig empty">Killcams land here: the shooter’s camera at the moment of the kill.</div>'}
        <div class="kcstrip">${cams.slice(1, 7).map((c) => `<img src="${c.jpg}" alt=""/>`).join('')}</div>
      </div>
      <div class="col"><h3>Kill feed</h3><div class="sfeed">${feedHtml(s)}</div>${alerts.map((a) => `<div class="alert">${a}</div>`).join('')}</div>
    </div>
    <div class="joinmini"><img src="${qr}" alt=""/><span>Join: <b>${esc(s.code)}</b></span></div>
  </div>`.replace(/<b id="clock">[^<]*<\/b>/, '<b id="clock"></b>');
  // Only rebuild when something changed (the killcam images would flicker on every health tick).
  if (html !== lastLive) { lastLive = html; app.innerHTML = html; }
  const el = document.getElementById('clock');
  if (el) el.textContent = clock();
}
let lastLive = '';

function end(s: LfState): void {
  const teams = MODES[s.config.mode].teams;
  const ranked = [...s.players].sort((a, b) => b.score - a.score || b.kills - a.kills);
  const head = teams ? (s.winTeam === undefined ? 'DRAW' : `${TEAMS[s.winTeam]!.name.toUpperCase()} WIN`) : `${esc(pl(s, s.winner)?.name ?? '?')} WINS`;
  const mvp = pl(s, s.mvp);
  app.innerHTML = `<div class="scr endscr">
    <div class="res win">${head}</div>
    ${teams ? `<div class="fs big"><b style="color:${TEAMS[0].color}">${s.scores[0]}</b> – <b style="color:${TEAMS[1].color}">${s.scores[1]}</b></div>` : ''}
    ${mvp ? `<div class="mvpbox">MVP <b>${esc(mvp.name)}</b> · ${mvp.kills} kills · ${mvp.score} pts</div>` : ''}
    <div class="sgrid two"><div class="col">${board(s, ranked)}</div>
      <div class="col"><h3>Best killcams</h3><div class="kcgrid">${cams.slice(0, 6).map((c) => `<figure><img src="${c.jpg}" alt=""/><figcaption>${esc(pl(s, c.killer)?.name ?? '?')} → ${esc(pl(s, c.victim)?.name ?? '?')}</figcaption></figure>`).join('') || '<p class="empty">No killcams this time.</p>'}</div></div></div>
    <button class="btn big" id="again">Back to lobby</button>
  </div>`;
  document.getElementById('again')!.onclick = () => { cams.length = 0; net.send(LfMsg.Again); };
}

landing();
