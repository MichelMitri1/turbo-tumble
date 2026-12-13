/**
 * Out of Context — the fake internet. Every twisted post renders as a card from a made-up app
 * (Starly reviews, Clipzy videos, The Daily Scroll …). Shared by the big screen and the phones, so a
 * twister sees a live preview of exactly what the room will see.
 */
import { avatarHtml } from './avatar';
import { templateById, type AppId, type Template } from './content';
import { handle, type OcPlayer } from './protocol';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface PostView {
  tpl: string;
  slot: string;
  answer: string;
  author: string;
  photo?: string;
  autoAnswer?: boolean;
}

/** Deterministic little numbers (likes, views, times) so a post looks the same everywhere. */
function seeded(s: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : String(n));
const clock = (r: () => number) => `${1 + Math.floor(r() * 11)}:${String(Math.floor(r() * 60)).padStart(2, '0')} ${r() < 0.5 ? 'AM' : 'PM'}`;

export const photoUrl = (id: string) => `/ooc/photos/${id}.webp`;

/** App chrome: icon, name, colours. All invented. */
const APPS: Record<AppId, { name: string; sub?: string; icon: string; cls: string; nav: string[] }> = {
  review: { name: 'Starly', sub: 'reviews', icon: '★', cls: 'a-review', nav: ['Deals', 'Home', 'Garden', 'Toys'] },
  video: { name: 'Clipzy', icon: '▶', cls: 'a-video', nav: ['Trending', 'Music', 'Gaming'] },
  news: { name: 'Daily', sub: 'Scroll', icon: 'DS', cls: 'a-news', nav: ['World', 'Money', 'Food', 'Weird'] },
  chat: { name: 'Chatterbox', icon: '●●', cls: 'a-chat', nav: ['Groups', 'Friends'] },
  sms: { name: 'Messages', icon: '✉', cls: 'a-sms', nav: ['Inbox', 'Sent'] },
  dating: { name: 'Meet Cute', icon: '♥', cls: 'a-dating', nav: ['Matches', 'Likes'] },
  interview: { name: 'HireWire', sub: 'jobs', icon: '◆', cls: 'a-interview', nav: ['Jobs', 'Profile', 'Salary'] },
  forum: { name: 'AskAround', icon: '?', cls: 'a-forum', nav: ['Hot', 'New', 'Top'] },
  board: { name: 'Notice Board', icon: '📌', cls: 'a-board', nav: [] },
  notify: { name: 'Lock Screen', icon: '◐', cls: 'a-notify', nav: [] },
  speech: { name: 'Livecast', icon: '◉', cls: 'a-speech', nav: ['Live', 'Clips'] },
  photo: { name: 'Snapshare', icon: '◎', cls: 'a-photo', nav: ['Explore', 'Friends', 'Groups'] },
};
const appbar = (a: { name: string; sub?: string; icon: string; nav: string[] }) =>
  `<div class="appbar"><span class="appicon">${a.icon}</span><b>${a.name}${a.sub ? ` <i>${a.sub}</i>` : ''}</b><span class="nav">${a.nav.map((n) => `<span>${n}</span>`).join('')}</span></div>`;

const blank = (slot: string, hint: string) => (slot ? `<span class="slot">${esc(slot)}</span>` : `<span class="slot empty">${esc(hint)}</span>`);

/**
 * A post as HTML. `players` supplies the author's name / picture; `faces` their selfie.
 * `live` marks the twister's editable blank (phone preview).
 */
export function renderPost(p: PostView, players: OcPlayer[], faces: Record<string, string>, opts: { live?: boolean } = {}): string {
  const t = templateById(p.tpl);
  if (!t) return '';
  const who = players.find((x) => x.id === p.author);
  const name = who?.name ?? 'Someone';
  const r = seeded(`${p.tpl}|${p.answer}|${p.author}`);
  const app = APPS[t.app];
  const pfp = avatarHtml(who, faces);
  const ans = esc(p.answer);
  const slot = blank(p.slot, t.hint);
  const photo = p.photo ? `<div class="ph-img"><img src="${photoUrl(p.photo)}" alt="" draggable="false"/></div>` : '';
  const auto = p.autoAnswer ? `<div class="autofix">✎ autocorrected</div>` : '';
  const bar = appbar(app);
  const by = `<div class="byline">${pfp}<div><b>${esc(name)}</b><small>${handle(name)} · ${Math.floor(r() * 23) + 1}h</small></div></div>`;
  let body = '';
  switch (t.app) {
    case 'review': {
      const stars = t.stars ?? 1;
      body = `${photo}<div class="r-head">${t.prefix ? `<span class="tag">${esc(t.prefix)}</span>` : ''}<div class="r-title">${slot}</div>
        ${stars ? `<div class="stars">${'★'.repeat(stars)}<i>${'★'.repeat(5 - stars)}</i></div>` : `<div class="price">$${(r() * 400 + 5).toFixed(0)} · obo</div>`}</div>
        ${by}<p class="quote">${ans}</p>${auto}
        <div class="meta">${stars ? `✔ Verified purchase · ${Math.floor(r() * 90) + 3} people found this helpful` : `📍 ${Math.floor(r() * 9) + 1} mi away · ${Math.floor(r() * 40) + 2} saved`}</div>`;
      break;
    }
    case 'video':
      body = `<div class="thumb" style="--h:${Math.floor(r() * 360)}"><span class="play">▶</span><span class="dur">${Math.floor(r() * 20) + 1}:${String(Math.floor(r() * 60)).padStart(2, '0')}</span></div>
        <div class="v-title">${t.prefix ? `${esc(t.prefix)} ` : ''}${slot}</div>
        <div class="meta">${big(Math.floor(r() * 4e6) + 900)} views · ${Math.floor(r() * 11) + 1} months ago</div>
        <div class="comments-h">Comments · ${big(Math.floor(r() * 9000) + 40)}</div>
        <div class="comment">${pfp}<div><small><b>${handle(name)}</b> · ${Math.floor(r() * 6) + 1}d</small><p>${ans}</p>${auto}<span class="likes">👍 ${big(Math.floor(r() * 4000) + 3)} · Reply</span></div></div>`;
      break;
    case 'news':
      body = `${photo}<div class="kicker">${t.prefix ? esc(t.prefix) : p.photo ? 'BREAKING' : 'LOCAL'}</div><h3 class="headline">${slot}</h3>
        <div class="meta">By Staff Writer · ${Math.floor(r() * 5) + 2} min read</div>
        <div class="comments-h">${Math.floor(r() * 900) + 30} comments</div>
        <div class="comment">${pfp}<div><small><b>${esc(name)}</b> · ${Math.floor(r() * 50) + 2} min ago</small><p>${ans}</p>${auto}<span class="likes">▲ ${Math.floor(r() * 900) + 4} ▼</span></div></div>`;
      break;
    case 'chat': {
      const members = Math.floor(r() * 30) + 4;
      body = `<div class="c-head"><span class="gicon">${t.prefix === '#' ? '#' : '👥'}</span><div><b>${t.prefix && t.prefix !== '#' ? `${esc(t.prefix)}: ` : ''}${slot}</b><small>${members} members</small></div></div>
        <div class="c-body"><div class="bubble ghost"></div><div class="bubble ghost short"></div>
        <div class="msg">${pfp}<div><small>${esc(name)}</small><div class="bubble">${ans}</div>${auto}</div></div>
        <div class="seen">Seen by ${members - 1} · ${clock(r)}</div></div>`;
      break;
    }
    case 'sms':
      body = `<div class="s-head"><span class="s-av">${esc((t.contact ?? '?').slice(0, 1))}</span><b>${esc(t.contact ?? '')}</b></div>
        <div class="s-body"><div class="when">Today ${clock(r)}</div>
        <div class="bubble them">${slot}</div>
        <div class="bubble me">${ans}</div>${auto}
        <div class="seen">Read ${clock(r)}</div></div>`;
      break;
    case 'dating':
      body = `<div class="d-photo">${p.photo ? `<img src="${photoUrl(p.photo)}" alt=""/>` : pfp}<div class="d-name"><b>${esc(name)}, ${Math.floor(r() * 30) + 21}</b><small>📍 ${Math.floor(r() * 12) + 1} miles away</small></div></div>
        <div class="d-row"><span class="tag">Looking for</span>${slot}</div>
        <div class="d-row"><span class="tag">About me</span><p class="quote">${ans}</p>${auto}</div>
        <div class="d-btns"><span>✕</span><span>♥</span></div>`;
      break;
    case 'interview':
      body = `<div class="i-head"><span class="tag">Candidate notes</span><div class="i-role">Position: ${slot}</div></div>
        ${by}<div class="i-q">Q: Tell us a bit about yourself.</div><p class="quote">“${ans}”</p>${auto}
        <div class="i-status">Status: <b>Under review</b></div>`;
      break;
    case 'forum':
      body = `<div class="f-q"><span class="f-votes">▲<b>${Math.floor(r() * 300) + 2}</b>▼</span><div><small>Posted by u/${['worried', 'help', 'throwaway', 'curious'][Math.floor(r() * 4)]}_${Math.floor(r() * 9000) + 100}</small>
        <div class="f-title">${t.prefix ? `<span class="tag">${esc(t.prefix)}</span> ` : ''}${slot}</div></div></div>
        <div class="f-ans"><span class="best">✔ Best answer</span>${by}<p class="quote">${ans}</p>${auto}<div class="meta">▲ ${Math.floor(r() * 2000) + 50} · ${Math.floor(r() * 60) + 2} replies</div></div>`;
      break;
    case 'board':
      body = `<div class="paper" style="--tilt:${(r() * 4 - 2).toFixed(1)}deg"><span class="pin"></span>
        <div class="b-head">${esc(t.prefix ?? 'NOTICE')}${t.prefix === 'LOST' ? ':' : ''}</div><div class="b-title">${slot}</div>
        <p class="b-text">${ans}</p>${auto}
        <div class="tabs">${Array.from({ length: 6 }, () => `<span>${esc(name)}</span>`).join('')}</div></div>`;
      break;
    case 'notify':
      body = `<div class="lock"><div class="l-time">${Math.floor(r() * 11) + 1}:${String(Math.floor(r() * 60)).padStart(2, '0')}</div><div class="l-date">${['Monday', 'Tuesday', 'Saturday', 'Sunday'][Math.floor(r() * 4)]}</div>
        <div class="n-card"><div class="n-top"><span class="n-icon">${esc((p.slot || '?').slice(0, 1).toUpperCase())}</span><b>${slot}</b><small>now</small></div><p>${ans}</p>${auto}</div>
        <div class="n-card dim"><div class="n-top"><span class="n-icon">✉</span><b>Messages</b><small>2m ago</small></div><p>${esc(name)}: are you awake?</p></div></div>`;
      break;
    case 'speech':
      body = `<div class="stagevid"><span class="live">● LIVE</span><span class="viewers">👁 ${big(Math.floor(r() * 20000) + 20)}</span><span class="mic">🎤</span>
        <div class="who">${pfp}</div><div class="cc">${ans}</div></div>
        <div class="s-title">${slot}</div>${auto}
        <div class="meta">${esc(name)} is live now · ${Math.floor(r() * 3000) + 40} reactions</div>`;
      break;
    case 'photo':
      body = `${by}${photo}<p class="caption"><b>${handle(name)}</b> ${ans}</p>${auto}
        <div class="p-group">${t.prefix ? `${esc(t.prefix)} ` : 'Posted in '}${slot}</div>
        <div class="meta">♥ ${big(Math.floor(r() * 30000) + 12)} · 💬 ${Math.floor(r() * 900) + 3}</div>`;
      break;
  }
  return `<article class="post ${app.cls}${opts.live ? ' live' : ''}">${t.app === 'board' || t.app === 'notify' ? '' : bar}<div class="pbody">${body}</div></article>`;
}

/** The final round's viral post. */
export function renderViral(f: { photo: string; caption: string; poster: string }): string {
  const r = seeded(f.caption);
  return `<article class="post a-photo viral">${appbar(APPS.photo)}<div class="pbody">
    <div class="byline"><span class="pfp" style="--hue:#1c7fb8"><b>${esc(f.poster.slice(0, 1))}</b></span><div><b>${esc(f.poster)} <span class="verified">✔</span></b><small>Trending #1 · ${Math.floor(r() * 50) + 2} min</small></div></div>
    <div class="ph-img"><img src="${photoUrl(f.photo)}" alt="" draggable="false"/></div>
    <p class="caption">${esc(f.caption)}</p>
    <div class="meta">♥ ${big(Math.floor(r() * 900000) + 80000)} · 💬 ${big(Math.floor(r() * 90000) + 4000)} · ↗ ${big(Math.floor(r() * 50000) + 900)}</div>
  </div></article>`;
}

/** How the host reads a post aloud. */
export function spokenPost(p: PostView, players: OcPlayer[]): string {
  const t: Template | undefined = templateById(p.tpl);
  const who = players.find((x) => x.id === p.author)?.name ?? 'Someone';
  return t ? t.say(p.slot, p.answer, who) : p.answer;
}
