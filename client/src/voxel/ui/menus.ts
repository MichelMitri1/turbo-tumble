/** Title screen, world list, create-world, pause, options, death and loading screens. */
import type { Settings } from '../render/renderer';
import type { WorldMeta } from '../storage';
import { iconUrl } from '../render/atlas';
import { profile, saveProfile, remember, listRealms, createRealm, deleteRealm, probe } from '../net/realms-api';
import { REALM_CODE, type RealmInfo } from '../net/protocol';

export interface MenuHost {
  settings: Settings;
  applySettings(): void;
  worlds(): Promise<WorldMeta[]>;
  play(meta: WorldMeta): void;
  create(name: string, seed: string, mode: 'survival' | 'creative'): void;
  remove(id: string): Promise<void>;
  resume(): void;
  quit(): void;
  /** Respawn; `atDeath`: straight back to where you died. */
  respawn(atDeath?: boolean): void;
  readonly hasLastDeath: boolean;
  teleportToLastDeath(): void;
  teleportToSpawn(): void;
  click(): void;
  /** Realms: join one by its code. */
  joinRealm(code: string): Promise<void>;
  /** While in a realm: its code (shown in the pause menu). */
  readonly online: { code: string; lan: boolean } | null;
  /** Realms: the other players, and going to one of them. */
  players?(): { sid: string; name: string; dim: string; known: boolean }[];
  teleportToPlayer?(sid: string): void;
}
const SPLASHES = ['One more block!', 'Now with shadows!', 'Punch a tree!', 'Hand-painted pixels!', 'Mind the creepers!', 'Sunsets included!', '100% procedural!', 'Dig straight down?', 'Sheep go baa!', 'Torches flicker!', 'Sleep tight!', 'Sand falls!'];
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Menus {
  el: HTMLElement; current = '';
  constructor(parent: HTMLElement, private host: MenuHost) {
    this.el = document.createElement('div'); parent.append(this.el);
    this.el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.btn:not(.slider)')) host.click(); });
  }
  private set(name: string, cls: string, html: string): void { this.current = name; this.el.className = cls; this.el.hidden = false; this.el.innerHTML = html; }
  private on(id: string, fn: () => void): void { const b = this.el.querySelector<HTMLElement>(`#${id}`); if (b) b.onclick = fn; }
  hide(): void { this.current = ''; this.el.hidden = true; this.el.innerHTML = ''; }

  title(): void {
    this.set('title', 'bh-title', `<div class="logo">BLOCKHOLLOW<span class="splash">${SPLASHES[Math.floor(Math.random() * SPLASHES.length)]}</span></div>
      <div class="buttons"><button class="btn" id="single">Singleplayer</button><button class="btn" id="realms">Realms (Multiplayer)</button><button class="btn" id="opts">Options...</button><button class="btn" id="arcade">Quit to Arcade</button></div>
      <div class="foot"><span>Blockhollow 1.0</span><span>Original textures, shaders &amp; sounds</span></div>`);
    this.on('single', () => void this.worlds()); this.on('realms', () => void this.realms()); this.on('opts', () => this.options('title')); this.on('arcade', () => { location.href = '/'; });
  }
  async worlds(): Promise<void> {
    const list = await this.host.worlds();
    let sel = list[0]?.id ?? '';
    const draw = (): void => {
      this.set('worlds', 'bh-menu dirt', `<h2>Select World</h2><div class="worlds">${list.map((w) => `<div class="world ${w.id === sel ? 'on' : ''}" data-id="${w.id}"><img src="${iconUrl(w.mode === 'creative' ? 'bricks' : 'grass')}" alt=""><div>${esc(w.name)}<small>${esc(w.seed)} · ${w.mode === 'creative' ? 'Creative' : 'Survival'} Mode · ${new Date(w.played).toLocaleDateString()}</small></div></div>`).join('') || '<p style="margin:auto">No worlds yet. Create one!</p>'}</div>
        <div class="row"><button class="btn wide" id="play" ${sel ? '' : 'disabled'}>Play Selected World</button><button class="btn wide" id="new">Create New World</button></div>
        <div class="row"><button class="btn wide" id="del" ${sel ? '' : 'disabled'}>Delete</button><button class="btn wide" id="back">Cancel</button></div>`);
      this.el.querySelectorAll<HTMLElement>('.world').forEach((el) => { el.onclick = (): void => { sel = el.dataset.id!; draw(); }; el.ondblclick = (): void => { const w = list.find((m) => m.id === sel); if (w) this.host.play(w); }; });
      this.on('play', () => { const w = list.find((m) => m.id === sel); if (w) this.host.play(w); });
      this.on('new', () => this.create(list.length));
      this.on('del', () => { const w = list.find((m) => m.id === sel); if (w && confirm(`Delete "${w.name}"? It will be lost forever (a long time!)`)) void this.host.remove(w.id).then(() => this.worlds()); });
      this.on('back', () => this.title());
    };
    draw();
  }
  create(count: number): void {
    let mode: 'survival' | 'creative' = 'survival';
    this.set('create', 'bh-menu dirt', `<h2>Create New World</h2>
      <label class="field">World Name<input id="name" maxlength="32" value="New World${count ? ` ${count + 1}` : ''}" autocomplete="off" spellcheck="false"></label>
      <label class="field">Seed for the world generator<input id="seed" maxlength="32" placeholder="Leave blank for a random seed" autocomplete="off" spellcheck="false"></label>
      <button class="btn" id="mode">Game Mode: Survival</button>
      <p id="blurb">Search for resources, craft, gain levels, health and hunger</p>
      <div class="row"><button class="btn wide" id="go">Create New World</button><button class="btn wide" id="back">Cancel</button></div>`);
    this.on('mode', () => { mode = mode === 'survival' ? 'creative' : 'survival'; this.el.querySelector('#mode')!.textContent = `Game Mode: ${mode === 'survival' ? 'Survival' : 'Creative'}`; this.el.querySelector('#blurb')!.textContent = mode === 'survival' ? 'Search for resources, craft, gain levels, health and hunger' : 'Unlimited resources, free flying and destroy blocks instantly'; });
    this.on('go', () => { const v = (id: string): string => this.el.querySelector<HTMLInputElement>(`#${id}`)!.value.trim(); this.host.create(v('name') || 'New World', v('seed') || String(Math.floor(Math.random() * 2 ** 31)), mode); });
    this.on('back', () => void this.worlds());
    this.el.querySelector<HTMLInputElement>('#name')?.select();
  }
  /** Realms tab: worlds kept on the game server, shared with friends by a 6-letter code. */
  async realms(error = ''): Promise<void> {
    const me = profile();
    let tab: 'mine' | 'joined' = 'mine', list: RealmInfo[] = [], sel = '', status = 'Connecting to the server…', lan: string[] | null = null, err = error, loaded = false;
    const draw = (): void => {
      const shown = list.filter((r) => (tab === 'mine' ? r.mine : !r.mine)), cur = list.find((r) => r.id === sel);
      this.set('realms', 'bh-menu dirt realms', `<h2>Realms</h2>
        <div class="tabs"><button class="btn tab ${tab === 'mine' ? 'on' : ''}" id="t-mine">My Realms</button><button class="btn tab ${tab === 'joined' ? 'on' : ''}" id="t-joined">Joined Realms</button></div>
        <div class="worlds">${shown.map((r) => `<div class="world ${r.id === sel ? 'on' : ''}" data-id="${r.id}"><img src="${iconUrl(r.mode === 'creative' ? 'bricks' : 'grass')}" alt=""><div>${esc(r.name)}<small>${r.mine ? 'Your realm' : `${esc(r.ownerName)}'s realm`} · code ${r.id} · ${r.mode === 'creative' ? 'Creative' : 'Survival'}${r.pvp ? '' : ' · no PvP'}${r.online ? ` · <b class="on">${r.online} online</b>` : ''}</small></div></div>`).join('') || `<p style="margin:auto;text-align:center">${!loaded ? '' : tab === 'mine' ? 'No realms yet. Create one and share its code with friends!' : 'Realms you join with a code show up here.'}</p>`}</div>
        <p class="realm-status">${err ? `<span class="err">${esc(err)}</span><br>` : ''}${esc(status)}${lan ? `<br>Friends on your Wi-Fi open: ${lan.map((u) => `<b>${esc(u)}</b>`).join(' or ')}` : ''}</p>
        <div class="row"><button class="btn wide" id="play" ${cur ? '' : 'disabled'}>Play Selected Realm</button><button class="btn wide" id="new">Create Realm</button></div>
        <div class="row"><button class="btn wide" id="code">Join with Code</button><button class="btn wide" id="name">Name: ${esc(me.name)}</button></div>
        <div class="row"><button class="btn wide" id="del" ${cur ? '' : 'disabled'}>${cur && !cur.mine ? 'Remove from List' : 'Delete Realm'}</button><button class="btn wide" id="back">Back</button></div>`);
      this.on('t-mine', () => { tab = 'mine'; sel = ''; draw(); }); this.on('t-joined', () => { tab = 'joined'; sel = ''; draw(); });
      this.el.querySelectorAll<HTMLElement>('.world').forEach((el) => { el.onclick = (): void => { sel = el.dataset.id!; draw(); }; el.ondblclick = (): void => void this.host.joinRealm(el.dataset.id!); });
      this.on('play', () => { if (sel) void this.host.joinRealm(sel); });
      this.on('new', () => this.createRealm());
      this.on('code', () => this.joinCode());
      this.on('name', () => { const n = prompt('Your name (shown above your head and in chat):', me.name)?.trim(); if (n) { me.name = n.replace(/[^\p{L}\p{N} _.\-!?']/gu, '').slice(0, 16) || me.name; saveProfile({ ...profile(), name: me.name }); draw(); } });
      this.on('del', () => {
        if (!cur) return;
        if (!cur.mine) { remember(cur.id, false); list = list.filter((r) => r.id !== cur.id); sel = ''; draw(); return; }
        if (!confirm(`Delete the realm "${cur.name}" for everyone? It cannot be undone.`)) return;
        void deleteRealm(cur.id).then(() => { list = list.filter((r) => r.id !== cur.id); sel = ''; err = ''; draw(); }, (e: Error) => { err = e.message; draw(); });
      });
      this.on('back', () => this.title());
    };
    draw();
    const [info, got] = await Promise.all([probe(), listRealms().catch((e: Error) => e)]);
    if (this.current !== 'realms') return;
    loaded = true; lan = info.lan;
    if (got instanceof Error) { status = info.ok ? got.message : `Can't reach the game server (${info.url}). Realms need the server running.`; }
    else { list = got; status = info.lan ? 'LAN server — friends on the same network can join.' : 'Online — friends join with your realm code from anywhere.'; if (tab === 'mine' && !list.some((r) => r.mine) && list.length) tab = 'joined'; }
    draw();
  }
  private createRealm(): void {
    let mode: 'survival' | 'creative' = 'survival', pvp = true;
    this.set('create', 'bh-menu dirt', `<h2>Create Realm</h2>
      <label class="field">Realm Name<input id="name" maxlength="32" value="${esc(profile().name)}'s Realm" autocomplete="off" spellcheck="false"></label>
      <label class="field">Seed for the world generator<input id="seed" maxlength="32" placeholder="Leave blank for a random seed" autocomplete="off" spellcheck="false"></label>
      <div class="row"><button class="btn wide" id="mode">Game Mode: Survival</button><button class="btn wide" id="pvp">PvP: ON</button></div>
      <p id="blurb">A world kept on the server. Share its code and friends can join any time you're online.</p>
      <div class="row"><button class="btn wide" id="go">Create Realm</button><button class="btn wide" id="back">Cancel</button></div>`);
    this.on('mode', () => { mode = mode === 'survival' ? 'creative' : 'survival'; this.el.querySelector('#mode')!.textContent = `Game Mode: ${mode === 'survival' ? 'Survival' : 'Creative'}`; });
    this.on('pvp', () => { pvp = !pvp; this.el.querySelector('#pvp')!.textContent = `PvP: ${pvp ? 'ON' : 'OFF'}`; });
    this.on('go', () => {
      const v = (id: string): string => this.el.querySelector<HTMLInputElement>(`#${id}`)!.value.trim();
      void createRealm(v('name') || 'New Realm', v('seed') || String(Math.floor(Math.random() * 2 ** 31)), mode, pvp).then((r) => this.host.joinRealm(r.id), (e: Error) => void this.realms(e.message));
    });
    this.on('back', () => void this.realms());
    this.el.querySelector<HTMLInputElement>('#name')?.select();
  }
  private joinCode(): void {
    this.set('code', 'bh-menu dirt', `<h2>Join with Code</h2>
      <label class="field">Realm code (6 letters, from the realm's pause menu)<input id="code" maxlength="6" autocomplete="off" spellcheck="false" style="text-transform:uppercase"></label>
      <p id="blurb"></p>
      <div class="row"><button class="btn wide" id="go">Join Realm</button><button class="btn wide" id="back">Cancel</button></div>`);
    const input = this.el.querySelector<HTMLInputElement>('#code')!;
    const go = (): void => { const c = input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!REALM_CODE.test(c)) { this.el.querySelector('#blurb')!.textContent = 'Codes are 6 letters/numbers, like K7QMZP.'; return; } void this.host.joinRealm(c); };
    input.onkeydown = (e): void => { if (e.key === 'Enter') go(); };
    this.on('go', go); this.on('back', () => void this.realms());
    input.focus();
  }
  loading(text: string, p: number): void {
    if (this.current !== 'loading') this.set('loading', 'bh-menu dirt', '<h2 id="lt"></h2><div class="progress"><i></i></div>');
    this.el.querySelector('#lt')!.textContent = text; this.el.querySelector<HTMLElement>('.progress i')!.style.width = `${Math.round(p * 100)}%`;
  }
  pause(): void {
    const on = this.host.online;
    this.set('pause', 'bh-menu dim', `<h2>Game Menu</h2>${on ? `<p class="realm-code">Realm code <b>${on.code}</b> — friends join from Realms → Join with Code${on.lan ? ' (LAN server)' : ''}</p>` : ''}<button class="btn" id="resume">Back to Game</button><button class="btn" id="last-death" ${this.host.hasLastDeath ? '' : 'disabled title="No death recorded yet"'}>Return to Last Death</button><button class="btn" id="spawn-point">Teleport to Spawn Point</button>${on ? `<button class="btn" id="to-player" ${this.host.players?.().length ? '' : 'disabled title="Nobody else is here yet"'}>Teleport to Player...</button>` : ''}<button class="btn" id="opts">Options...</button><button class="btn" id="quit">${on ? 'Disconnect' : 'Save and Quit to Title'}</button>`);
    this.on('last-death', () => this.host.teleportToLastDeath()); this.on('spawn-point', () => this.host.teleportToSpawn());
    this.on('resume', () => this.host.resume()); this.on('opts', () => this.options('pause')); this.on('quit', () => this.host.quit());
    this.on('to-player', () => this.toPlayer());
  }
  /** Realms: pick someone to teleport to. */
  toPlayer(): void {
    const DIM: Record<string, string> = { overworld: 'Overworld', nether: 'Nether', end: 'The End' }, list = this.host.players?.() ?? [];
    this.set('to-player', 'bh-menu dim', `<h2>Teleport to Player</h2>${list.length ? list.map((p, i) => `<button class="btn" id="tp-${i}" ${p.known ? '' : 'disabled title="Not in the world right now"'}>${esc(p.name)} <span style="opacity:.6">— ${DIM[p.dim] ?? p.dim}</span></button>`).join('') : '<p style="color:#fff">Nobody else is here yet.</p>'}<button class="btn" id="tp-back">Back</button>`);
    list.forEach((p, i) => this.on(`tp-${i}`, () => this.host.teleportToPlayer?.(p.sid)));
    this.on('tp-back', () => this.pause());
  }
  death(message: string): void {
    this.set('death', 'bh-menu dead', `<h1 class="dead">You Died!</h1><p style="color:#fff">${esc(message)}</p><button class="btn" id="respawn">Respawn</button><button class="btn" id="back-death">Return to Death Point</button><button class="btn" id="quit">${this.host.online ? 'Disconnect' : 'Save and Quit to Title'}</button>`);
    this.on('respawn', () => this.host.respawn()); this.on('back-death', () => this.host.respawn(true)); this.on('quit', () => this.host.quit());
  }
  options(from: 'title' | 'pause', page: 'video' | 'game' = 'video'): void {
    const s = this.host.settings;
    const onOff = (name: string) => (v: number | boolean): string => `${name}: ${v ? 'ON' : 'OFF'}`, sw = [true, false];
    type Opt = { key: keyof Settings; label: (v: number | boolean) => string; min?: number; max?: number; step?: number; cycle?: (number | boolean)[] };
    const opts: Opt[] = page === 'game' ? [
      { key: 'wheel', label: onOff('Scroll Wheel Picks Item'), cycle: sw },
      { key: 'keepInventory', label: onOff('Keep Inventory on Death'), cycle: sw },
      { key: 'wxRain', label: onOff('Rain & Snow'), cycle: sw },
      { key: 'wxThunder', label: onOff('Thunderstorms'), cycle: sw },
      { key: 'wxSandstorm', label: onOff('Sandstorms'), cycle: sw },
      { key: 'wxHurricane', label: onOff('Hurricanes'), cycle: sw },
      { key: 'wxHail', label: onOff('Hailstorms'), cycle: sw },
      { key: 'wxBlizzard', label: onOff('Blizzards'), cycle: sw },
      { key: 'wxFog', label: onOff('Fog Banks'), cycle: sw },
      { key: 'wxQuake', label: onOff('Earthquakes'), cycle: sw },
      { key: 'wxMeteors', label: onOff('Meteor Showers'), cycle: sw },
      { key: 'wxTornado', label: onOff('Tornadoes'), cycle: sw },
      { key: 'wxVolcano', label: onOff('Volcanoes'), cycle: sw },
      { key: 'wxFlood', label: onOff('Floods & Tsunamis'), cycle: sw },
      { key: 'wxSinkhole', label: onOff('Sinkholes'), cycle: sw },
      { key: 'wxAvalanche', label: onOff('Avalanches & Landslides'), cycle: sw },
      { key: 'wxWildfire', label: onOff('Wildfires'), cycle: sw },
      { key: 'wxHeatwave', label: onOff('Heatwaves'), cycle: sw },
      { key: 'wxAcid', label: onOff('Acid Rain'), cycle: sw },
      { key: 'wxLocusts', label: onOff('Locust Swarms'), cycle: sw },
      { key: 'wxLightning', label: onOff('Lightning Storms'), cycle: sw },
      { key: 'wxBloodMoon', label: onOff('Blood Moons'), cycle: sw },
      { key: 'wxEclipse', label: onOff('Solar Eclipses'), cycle: sw },
      { key: 'wxAurora', label: onOff('Auroras'), cycle: sw },
    ] : [
      { key: 'fov', label: (v) => `FOV: ${v === 70 ? 'Normal' : v === 110 ? 'Quake Pro' : v}`, min: 30, max: 110, step: 1 },
      { key: 'radius', label: (v) => `Render Distance: ${v} chunks`, min: 2, max: 16, step: 1 },
      { key: 'shaders', label: (v) => `Shaders: ${v ? 'ON' : 'OFF'}`, cycle: [true, false] },
      { key: 'shadows', label: (v) => `Shadows: ${v === 0 ? 'OFF' : v === 1024 ? 'Low' : v === 2048 ? 'High' : 'Ultra'}`, cycle: [2048, 4096, 0, 1024] },
      { key: 'clouds', label: (v) => `Clouds: ${v ? 'Fancy' : 'OFF'}`, cycle: [true, false] },
      { key: 'bobbing', label: (v) => `View Bobbing: ${v ? 'ON' : 'OFF'}`, cycle: [true, false] },
      { key: 'gamma', label: (v) => `Brightness: ${v === 1 ? 'Moody' : (v as number) >= 1.5 ? 'Bright' : `+${Math.round(((v as number) - 1) * 200)}%`}`, min: 1, max: 1.5, step: 0.05 },
      { key: 'sensitivity', label: (v) => `Sensitivity: ${Math.round((v as number) * 100)}%`, min: 0.2, max: 2, step: 0.05 },
      { key: 'volume', label: (v) => `Sound: ${v === 0 ? 'OFF' : `${Math.round((v as number) * 100)}%`}`, min: 0, max: 1, step: 0.05 },
      { key: 'music', label: (v) => `Music: ${v === 0 ? 'OFF' : `${Math.round((v as number) * 100)}%`}`, min: 0, max: 1, step: 0.05 },
    ];
    this.set('options', from === 'title' ? 'bh-menu dirt' : 'bh-menu dim', `<h2>${page === 'game' ? 'Weather & Gameplay' : 'Options'}</h2><div class="grid2">${opts.map((o, i) => (o.cycle ? `<button class="btn wide" data-o="${i}"></button>` : `<div class="btn wide slider" data-o="${i}"><i></i><span></span></div>`)).join('')}</div><span></span>${page === 'video' ? '<button class="btn" id="more">Weather & Gameplay...</button>' : ''}<button class="btn" id="done">Done</button>`);
    this.el.querySelectorAll<HTMLElement>('[data-o]').forEach((el) => {
      const o = opts[Number(el.dataset.o)], rec = s as unknown as Record<string, number | boolean>;
      const draw = (): void => { const v = rec[o.key]; if (o.cycle) el.textContent = o.label(v); else { el.querySelector('span')!.textContent = o.label(v); el.style.setProperty('--p', String(((v as number) - o.min!) / (o.max! - o.min!))); } };
      draw();
      if (o.cycle) el.onclick = (): void => { rec[o.key] = o.cycle![(o.cycle!.indexOf(rec[o.key]) + 1) % o.cycle!.length]; draw(); this.host.applySettings(); };
      else {
        const drag = (e: MouseEvent): void => { const r = el.getBoundingClientRect(), p = Math.max(0, Math.min(1, (e.clientX - r.left - 8) / (r.width - 16))); rec[o.key] = Math.round((o.min! + p * (o.max! - o.min!)) / o.step!) * o.step!; rec[o.key] = Math.round((rec[o.key] as number) * 100) / 100; draw(); this.host.applySettings(); };
        el.onmousedown = (e): void => { drag(e); const up = (): void => { removeEventListener('mousemove', drag); removeEventListener('mouseup', up); this.host.click(); }; addEventListener('mousemove', drag); addEventListener('mouseup', up); };
      }
    });
    if (page === 'video') this.on('more', () => this.options(from, 'game'));
    this.on('done', () => (page === 'game' ? this.options(from) : from === 'title' ? this.title() : this.pause()));
  }
}
