import './ooc.css';
import { OocNet, errText } from './net';
import { avatarHtml, critter, hueOf, shrinkPhoto } from './avatar';
import { templateById } from './content';
import { esc, photoUrl, renderPost, renderViral } from './posts';
import { logoHtml, miniLogo } from './chrome';
import { mountBackdrop } from './lowpoly';
import { FINAL_ROUND, LIKES_EACH, OC_MAX_ANSWER, OC_MAX_BOTS, OC_MAX_SLOT, OC_MIN_PLAYERS, OcMsg, ROUND_NAMES, handle, type OcPlayer, type OcState } from './protocol';

/**
 * The phone: join (name, critter or selfie), answer your question, twist someone else's answer with
 * a live preview of the post, vote, hand out likes. It also shows each post and reveal, so a group
 * without a big screen can play on phones alone. A phone that sleeps or reloads rejoins by name.
 */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const buzz = (ms: number | number[]) => navigator.vibrate?.(ms);

interface Saved { code: string; name: string; avatar: number }
const saved = (): Saved | null => {
  try { return JSON.parse(sessionStorage.getItem('oc:seat') ?? 'null') as Saved | null; } catch { return null; }
};

let net = new OocNet();
let name = localStorage.getItem('oc:name') ?? localStorage.getItem('party:name') ?? '';
let avatar = Number(localStorage.getItem('oc:avatar') ?? Math.floor(Math.random() * 8));
let face = localStorage.getItem('oc:face') ?? '';
let code = (params.get('code') ?? saved()?.code ?? '').toUpperCase().slice(0, 4);
let viewKey = '';
let lastStage = '';
let error = '';
let leaving = false;
let reconnecting = 0;
let myVote = '';
let myLikes: string[] = [];
let pickedPhoto = '';

mountBackdrop(document.querySelector<HTMLElement>('.backdrop')!, 3);
app.innerHTML = `<div class="ph"><div class="ph-win"><div class="ph-top titlebar" id="top"></div><div class="ph-main" id="view"></div></div></div>`;
const top = document.getElementById('top')!;
const view = document.getElementById('view')!;

const me = (s: OcState): OcPlayer | undefined => s.players.find((p) => !p.bot && p.name.toLowerCase() === name.toLowerCase());
const pfp = (s: OcState, id: string | undefined, cls = '') => avatarHtml(s.players.find((p) => p.id === id), net.faces, cls);

function wire(n: OocNet): void {
  n.onState = () => draw();
  n.onYou = () => draw();
  n.onFaces = () => { viewKey = ''; draw(); };
  n.onError = (m) => { error = m; viewKey = ''; draw(); };
  n.onClosed = (c, reason) => {
    if (leaving) return;
    if (c >= 4000 && c <= 4003) { error = reason ?? 'Disconnected.'; sessionStorage.removeItem('oc:seat'); viewKey = ''; return draw(); }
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
      net = new OocNet();
      wire(net);
      await net.join(s.code, { role: 'player', name: s.name, avatar: s.avatar });
      if (face) net.send(OcMsg.Face, { data: face });
      break;
    } catch (e) {
      const m = errText(e);
      if (/No game with that code|already started|full/.test(m)) { error = m; sessionStorage.removeItem('oc:seat'); break; }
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
  error = '';
  name = name.trim().slice(0, 14);
  if (!name) { error = 'Type your name first.'; viewKey = ''; return draw(); }
  if (!create && code.length !== 4) { error = 'The room code has 4 letters — it’s on the big screen.'; viewKey = ''; return draw(); }
  localStorage.setItem('oc:name', name);
  localStorage.setItem('party:name', name);
  localStorage.setItem('oc:avatar', String(avatar));
  view.innerHTML = `<h2 style="margin-top:40px">Joining…</h2>`;
  try {
    if (create) await net.create({ role: 'player', name, avatar });
    else await net.join(code, { role: 'player', name, avatar });
    code = net.state?.code ?? code;
    sessionStorage.setItem('oc:seat', JSON.stringify({ code: net.room!.roomId, name, avatar }));
    if (face) net.send(OcMsg.Face, { data: face });
  } catch (e) {
    error = errText(e);
  }
  viewKey = '';
  draw();
}

// ------------------------------------------------------------------ draw

function draw(): void {
  const s = net.state;
  drawTop(s);
  if (!net.room || !s) {
    const key = `join|${reconnecting}|${error}|${face.length}|${avatar}`;
    if (key === viewKey) return;
    viewKey = key;
    return reconnecting ? void (view.innerHTML = `<h2 style="margin-top:40px">Reconnecting…</h2><p class="lead">Hang on, finding your seat.</p>`) : joinView();
  }
  const you = net.you;
  const stage = `${s.phase}|${s.round}|${s.idx}`;
  if (stage !== lastStage) {
    if (lastStage) buzz(25);
    if (s.phase !== lastStage.split('|')[0]) { myVote = ''; myLikes = []; pickedPhoto = ''; }
    lastStage = stage;
  }
  const key = [stage, you.question?.done, you.twist?.done, you.voted, you.done, you.ownKey, error,
    s.phase === 'lobby' ? JSON.stringify([s.players, s.config, s.hasScreen]) : '',
    s.phase === 'scores' || s.phase === 'podium' ? s.players.map((p) => p.score).join() : ''].join('|');
  if (key === viewKey) return;
  viewKey = key;
  switch (s.phase) {
    case 'lobby': return lobbyView(s);
    case 'intro': return msgView('📢', ROUND_NAMES[s.round] ?? '', s.round === FINAL_ROUND ? 'Everyone replies to the same post. Funniest comment wins.' : s.round === 3 ? 'This round, you’ll pick a photo too. Triple points.' : 'Look at the big screen.');
    case 'answer': return you.question && !you.question.done ? answerView(you.question.text) : msgView('🔒', 'Answer locked in', 'Your words are safe… for now.');
    case 'twist': return you.twist && !you.twist.done ? twistView(s) : msgView('😈', 'Twisted', 'Now wait for everyone else to finish ruining someone.');
    case 'show': return s.idx < 0 ? msgView('👀', 'Look up!', 'Posts incoming.') : postView(s, s.posts![s.idx]!.key);
    case 'vote': return you.voted ? msgView('🗳️', 'Vote counted', 'Waiting for everyone else.') : voteView(s);
    case 'results': return s.idx < 0 ? msgView('🔎', 'The reveal', 'What did they actually say?') : resultView(s);
    case 'scores':
    case 'podium': return scoresView(s);
    case 'final-write': return you.done ? msgView('💬', 'Comment posted', 'Waiting for the rest of the comments section.') : finalWriteView(s);
    case 'final-vote': return you.voted ? msgView('♥', 'Likes sent', 'Waiting for everyone else.') : likesView(s);
    case 'final-results': return msgView('🏆', 'The comments section', 'Look at the big screen.');
  }
}

function drawTop(s: OcState | null): void {
  const m = s ? me(s) : undefined;
  const timed = s && ['answer', 'twist', 'vote', 'final-write', 'final-vote'].includes(s.phase);
  top.innerHTML = `<span class="ticon">${miniLogo()}</span><span class="ttl">Out of Context</span>
    ${m ? `<span class="me">${timed ? `<span class="tmr" id="tmr"></span>` : ''}${pfp(s!, m.id)}<span class="pts">${m.score.toLocaleString()}</span></span>` : ''}`;
}

setInterval(() => {
  const t = document.getElementById('tmr');
  if (!t) return;
  const sec = Math.ceil(net.remaining() / 1000);
  t.textContent = `${sec}s`;
  t.classList.toggle('urgent', sec <= 10);
}, 250);

function msgView(icon: string, title: string, sub: string): void {
  view.innerHTML = `<div class="done-msg"><div class="big">${icon}</div><h2>${esc(title)}</h2><p class="lead">${esc(sub)}</p></div>`;
}

// ---- join

function joinView(): void {
  const meP = { id: 'me', avatar };
  view.innerHTML = `${logoHtml()}
    <h2>Join a game</h2>
    ${error ? `<div class="err" style="font-size:16px">${esc(error)}</div>` : ''}
    <label class="field">Room code<input type="text" id="code" maxlength="4" autocomplete="off" autocapitalize="characters" value="${esc(code)}" placeholder="ABCD"/></label>
    <label class="field">Your name<input type="text" id="name" maxlength="14" autocomplete="nickname" value="${esc(name)}" placeholder="Name"/></label>
    <div class="field">Profile picture
      <div class="selfie">${avatarHtml(meP, face ? { me: face } : {})}<label>Take a selfie<small>Your face goes on your posts. Optional.</small></label>
        <button class="sbtn" id="snap">${face ? 'Retake' : '📷 Camera'}</button>${face ? `<button class="sbtn" id="noface">✕</button>` : ''}
        <input type="file" id="file" accept="image/*" capture="user" hidden/></div>
      ${face ? '' : `<div class="picker">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<button data-a="${i}" class="${i === avatar ? 'on' : ''}"><span class="pfp" style="--hue:${hueOf(i)}">${critter(i)}</span></button>`).join('')}</div>`}
    </div>
    <button class="btn" id="join">Join</button>
    <button class="btn ghost" id="create" style="font-size:17px;padding:13px">Start a new game from this phone</button>
    <p class="lead" style="text-align:center;font-size:14px">Got a TV or laptop? Open <b>${esc(location.host)}/out-of-context</b> on it to show the game big.</p>`;
  const codeEl = document.getElementById('code') as HTMLInputElement;
  const nameEl = document.getElementById('name') as HTMLInputElement;
  codeEl.oninput = () => (code = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4));
  nameEl.oninput = () => (name = nameEl.value);
  view.querySelectorAll<HTMLButtonElement>('.picker button').forEach((b) => (b.onclick = () => { avatar = Number(b.dataset.a); viewKey = ''; draw(); }));
  const file = document.getElementById('file') as HTMLInputElement;
  document.getElementById('snap')!.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    try {
      face = await shrinkPhoto(f);
      localStorage.setItem('oc:face', face);
    } catch { error = 'Couldn’t read that photo.'; }
    viewKey = '';
    draw();
  };
  const nf = document.getElementById('noface');
  if (nf) nf.onclick = () => { face = ''; localStorage.removeItem('oc:face'); viewKey = ''; draw(); };
  document.getElementById('join')!.onclick = () => void connect(false);
  document.getElementById('create')!.onclick = () => void connect(true);
  if (!code) codeEl.focus();
  else if (!name) nameEl.focus();
}

// ---- lobby

function lobbyView(s: OcState): void {
  const m = me(s);
  const vip = m?.vip;
  view.innerHTML = `<div class="big-pfp">${pfp(s, m?.id)}</div>
    <h2 style="text-align:center">You’re in, ${esc(m?.name ?? name)}</h2>
    <p class="lead" style="text-align:center">${handle(m?.name ?? name)} · ${s.players.length} player${s.players.length === 1 ? '' : 's'}${s.hasScreen ? '' : ' · no big screen (that’s fine)'}</p>
    ${vip ? `<div class="card" style="display:flex;flex-direction:column;gap:12px">
      <div class="stepper-row">Bots <span class="st"><button id="b-">−</button><b>${s.config.bots}</b><button id="b+">+</button></span></div>
      ${s.smartAvailable ? `<label class="stepper-row">Bots write with Claude <input type="checkbox" id="smart" ${s.config.smartBots ? 'checked' : ''}/></label>` : ''}
      <label class="stepper-row">Writing time <select id="wt">${[45, 60, 75, 90, 120].map((t) => `<option ${t === s.config.writeTime ? 'selected' : ''} value="${t}">${t}s</option>`).join('')}</select></label>
    </div>
    <button class="btn" id="start" ${s.players.length < OC_MIN_PLAYERS ? 'disabled' : ''}>${s.players.length < OC_MIN_PLAYERS ? `Need ${OC_MIN_PLAYERS} players` : 'Everybody’s in — start!'}</button>`
    : `<p class="lead" style="text-align:center">Waiting for the VIP (${esc(s.players.find((p) => p.vip)?.name ?? '…')}) to start.</p>`}
    <div class="ranklist">${s.players.map((p) => `<div class="r ${p.id === m?.id ? 'me' : ''}">${pfp(s, p.id)}${esc(p.name)}${p.bot ? ' <small style="color:var(--mute)">bot</small>' : ''}${p.vip ? ' <small style="color:var(--amber)">VIP</small>' : ''}</div>`).join('')}</div>
    <button class="btn ghost" id="leave" style="font-size:16px;padding:12px">Leave</button>`;
  if (vip) {
    const cfg = (c: object) => net.send(OcMsg.Config, c);
    document.getElementById('b-')!.onclick = () => cfg({ bots: Math.max(0, s.config.bots - 1) });
    document.getElementById('b+')!.onclick = () => cfg({ bots: Math.min(OC_MAX_BOTS, s.config.bots + 1) });
    const sm = document.getElementById('smart') as HTMLInputElement | null;
    if (sm) sm.onchange = () => cfg({ smartBots: sm.checked });
    const wt = document.getElementById('wt') as HTMLSelectElement;
    wt.onchange = () => cfg({ writeTime: Number(wt.value) });
    document.getElementById('start')!.onclick = () => net.send(OcMsg.Start);
  }
  document.getElementById('leave')!.onclick = () => { leaving = true; net.leave(); sessionStorage.removeItem('oc:seat'); location.reload(); };
}

// ---- answer

function writeBox(id: string, max: number, placeholder: string, value = ''): string {
  return `<textarea id="${id}" maxlength="${max}" placeholder="${esc(placeholder)}" enterkeyhint="send">${esc(value)}</textarea><div class="count" id="${id}-n">${value.length}/${max}</div>`;
}
function hookBox(id: string, max: number, onInput?: (v: string) => void, onSend?: () => void): HTMLTextAreaElement {
  const t = document.getElementById(id) as HTMLTextAreaElement;
  const n = document.getElementById(`${id}-n`)!;
  t.oninput = () => { n.textContent = `${t.value.length}/${max}`; onInput?.(t.value); };
  t.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onSend?.(); } };
  return t;
}

function answerView(q: string): void {
  view.innerHTML = `<div class="qcard"><small>About you</small>${esc(q)}</div>
    <p class="lead">Answer honestly. Short is good. Someone else will see this…</p>
    ${writeBox('ans', OC_MAX_ANSWER, 'Your answer')}
    <button class="btn" id="send">Send</button>`;
  const send = () => {
    const v = t.value.trim();
    if (!v) return;
    net.send(OcMsg.Answer, { text: v });
    buzz(30);
  };
  const t = hookBox('ans', OC_MAX_ANSWER, undefined, send);
  document.getElementById('send')!.onclick = send;
  t.focus();
}

// ---- twist: someone else's answer, a context, a live preview

function twistView(s: OcState): void {
  const tw = net.you.twist!;
  const tpl = templateById(tw.tpl)!;
  const author = s.players.find((p) => p.id === tw.author);
  if (tw.photos && !tw.photos.includes(pickedPhoto)) pickedPhoto = '';
  view.innerHTML = `<div class="said">${pfp(s, tw.author)}<div><small>${esc(author?.name ?? 'Someone')} said:</small><div class="bubble">${esc(tw.answer)}</div></div></div>
    <div class="ask">${esc(tpl.ask)}</div>
    ${tw.photos ? `<div class="photos">${tw.photos.map((p) => `<button data-p="${p}" class="${p === pickedPhoto ? 'on' : ''}"><img src="${photoUrl(p)}" alt=""/></button>`).join('')}</div>` : ''}
    <input type="text" id="slot" maxlength="${OC_MAX_SLOT}" placeholder="${esc(tpl.hint)}" autocomplete="off" enterkeyhint="send"/>
    <div class="preview-l">Preview</div><div class="preview" id="pv"></div>
    <button class="btn pink" id="send">Post it</button>`;
  const inp = document.getElementById('slot') as HTMLInputElement;
  const pv = document.getElementById('pv')!;
  const paint = () => { pv.innerHTML = renderPost({ tpl: tw.tpl, slot: inp.value.trim(), answer: tw.answer, author: tw.author, photo: pickedPhoto || tw.photos?.[0] }, s.players, net.faces, { live: true }); };
  inp.oninput = paint;
  view.querySelectorAll<HTMLButtonElement>('.photos button').forEach((b) => (b.onclick = () => {
    pickedPhoto = b.dataset.p!;
    view.querySelectorAll('.photos button').forEach((x) => x.classList.toggle('on', x === b));
    paint();
  }));
  const send = () => {
    const v = inp.value.trim();
    if (!v) return void inp.focus();
    if (tw.photos && !pickedPhoto) return void (pv.insertAdjacentHTML('afterbegin', '<div class="err" style="font-size:15px;margin:0 0 8px">Pick a photo first.</div>'));
    net.send(OcMsg.Twist, { slot: v, ...(tw.photos ? { photo: pickedPhoto } : {}) });
    buzz([20, 40, 20]);
  };
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } };
  document.getElementById('send')!.onclick = send;
  paint();
}

// ---- show / vote / results

function postView(s: OcState, key: string): void {
  const p = s.posts?.find((x) => x.key === key);
  if (!p) return;
  view.innerHTML = `<p class="lead">Post ${s.idx + 1} of ${s.posts!.length}</p><div class="mini">${renderPost(p, s.players, net.faces)}</div>`;
}

function voteView(s: OcState): void {
  const own = net.you.ownKey;
  view.innerHTML = `<h2>Which post does the most damage?</h2><p class="lead">Tap to vote. You can’t vote for your own twist.</p>
    <div class="vlist">${(s.posts ?? []).map((p, i) => `<button class="vote-item ${p.key === myVote ? 'picked' : ''}" data-k="${p.key}" ${p.key === own ? 'disabled' : ''}>
      ${p.key === own ? '<span class="own">Your twist</span>' : ''}<span class="badge" style="position:absolute;left:-4px;top:-6px;z-index:3;background:#ffe14a;color:#16103a;border:2px solid #16103a;width:30px;height:30px;display:grid;place-items:center;font:800 18px var(--display)">${String.fromCharCode(65 + i)}</span>${renderPost(p, s.players, net.faces)}</button>`).join('')}</div>`;
  view.querySelectorAll<HTMLButtonElement>('.vote-item').forEach((b) => (b.onclick = () => {
    myVote = b.dataset.k!;
    net.send(OcMsg.Vote, { key: myVote });
    buzz(30);
  }));
}

function resultView(s: OcState): void {
  const p = s.posts?.find((x) => x.key === s.order?.[s.idx]);
  if (!p) return;
  const m = me(s);
  const author = s.players.find((x) => x.id === p.author);
  const twister = s.players.find((x) => x.id === p.twister);
  const mine = p.twister === m?.id;
  view.innerHTML = `<div class="mini">${renderPost(p, s.players, net.faces)}</div>
    <div class="card"><div class="preview-l" style="margin:0 0 6px">What ${esc(author?.name ?? '')} was asked</div>
      <div style="font-weight:800;font-size:19px;margin-bottom:8px">${esc(p.question ?? '')}</div>
      <div class="said">${pfp(s, p.author)}<div class="bubble">${esc(p.answer)}</div></div>
      <p class="lead" style="margin-top:12px">Twisted by <b style="color:var(--ink)">${esc(twister?.name ?? '?')}</b> · ${p.votes?.length ?? 0} vote${p.votes?.length === 1 ? '' : 's'}${p.trending ? ' · 🔥 trending' : ''}</p>
      ${mine ? `<h2 style="color:var(--lime)">+${(p.points ?? 0).toLocaleString()} for you</h2>` : ''}</div>`;
  if (mine && p.points) buzz([30, 60, 30]);
}

function scoresView(s: OcState): void {
  const m = me(s);
  const rows = [...s.players].sort((a, b) => b.score - a.score);
  const rank = rows.findIndex((p) => p.id === m?.id) + 1;
  view.innerHTML = `<h2>${s.phase === 'podium' ? (rank === 1 ? 'You broke the internet 🏆' : `You finished #${rank}`) : `You’re #${rank}`}</h2>
    <div class="ranklist">${rows.map((p, i) => `<div class="r ${p.id === m?.id ? 'me' : ''}"><b style="width:22px">${i + 1}</b>${pfp(s, p.id)}${esc(p.name)}<span class="n">${p.score.toLocaleString()}${s.gains?.[p.id] ? ` <small style="color:var(--mute)">+${s.gains[p.id]!.toLocaleString()}</small>` : ''}</span></div>`).join('')}</div>
    ${s.phase === 'podium' && m?.vip ? `<button class="btn" id="again">Play again</button>` : ''}`;
  const a = document.getElementById('again');
  if (a) a.onclick = () => net.send(OcMsg.Again);
}

// ---- final

function finalWriteView(s: OcState): void {
  view.innerHTML = `<div class="mini">${renderViral(s.final!)}</div>
    <div class="ask">Write the top comment.</div>
    ${writeBox('cmt', OC_MAX_ANSWER, 'Your comment')}
    <button class="btn pink" id="send">Comment</button>`;
  const send = () => {
    const v = t.value.trim();
    if (!v) return;
    net.send(OcMsg.Answer, { text: v });
    buzz(30);
  };
  const t = hookBox('cmt', OC_MAX_ANSWER, undefined, send);
  document.getElementById('send')!.onclick = send;
}

function likesView(s: OcState): void {
  const own = net.you.ownKey;
  const others = s.final!.comments.filter((c) => c.key !== own).length;
  const need = Math.min(LIKES_EACH, others);
  view.innerHTML = `<h2>Hand out ${need} like${need === 1 ? '' : 's'}</h2><p class="lead">Tap the comments you love. Not your own.</p>
    <div class="likes-list">${s.final!.comments.map((c) => `<button class="like ${myLikes.includes(c.key) ? 'on' : ''}" data-k="${c.key}" ${c.key === own ? 'disabled' : ''}>${esc(c.text)}${c.key === own ? ' <small>(yours)</small>' : ''}<span class="h">♥</span></button>`).join('')}</div>
    <button class="btn pink" id="send" ${myLikes.length === need ? '' : 'disabled'}>Send likes (${myLikes.length}/${need})</button>`;
  view.querySelectorAll<HTMLButtonElement>('.like').forEach((b) => (b.onclick = () => {
    const k = b.dataset.k!;
    if (myLikes.includes(k)) myLikes = myLikes.filter((x) => x !== k);
    else if (myLikes.length < need) myLikes.push(k);
    buzz(15);
    viewKey = '';
    likesView(s);
  }));
  document.getElementById('send')!.onclick = () => { if (myLikes.length === need) net.send(OcMsg.Likes, { keys: myLikes }); };
}

draw();
if (saved() && !params.get('code')) void reconnect();
else if (saved() && saved()!.code === code) void reconnect();
