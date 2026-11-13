/** Title screen, world list, create-world, pause, options, death and loading screens. */
import type { Settings } from '../render/renderer';
import type { WorldMeta } from '../storage';
import { iconUrl } from '../render/atlas';

export interface MenuHost {
  settings: Settings;
  applySettings(): void;
  worlds(): Promise<WorldMeta[]>;
  play(meta: WorldMeta): void;
  create(name: string, seed: string, mode: 'survival' | 'creative'): void;
  remove(id: string): Promise<void>;
  resume(): void;
  quit(): void;
  respawn(): void;
  click(): void;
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
      <div class="buttons"><button class="btn" id="single">Singleplayer</button><button class="btn" id="opts">Options...</button><button class="btn" id="arcade">Quit to Arcade</button></div>
      <div class="foot"><span>Blockhollow 1.0</span><span>Original textures, shaders &amp; sounds</span></div>`);
    this.on('single', () => void this.worlds()); this.on('opts', () => this.options('title')); this.on('arcade', () => { location.href = '/'; });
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
  loading(text: string, p: number): void {
    if (this.current !== 'loading') this.set('loading', 'bh-menu dirt', '<h2 id="lt"></h2><div class="progress"><i></i></div>');
    this.el.querySelector('#lt')!.textContent = text; this.el.querySelector<HTMLElement>('.progress i')!.style.width = `${Math.round(p * 100)}%`;
  }
  pause(): void {
    this.set('pause', 'bh-menu dim', `<h2>Game Menu</h2><button class="btn" id="resume">Back to Game</button><button class="btn" id="opts">Options...</button><button class="btn" id="quit">Save and Quit to Title</button>`);
    this.on('resume', () => this.host.resume()); this.on('opts', () => this.options('pause')); this.on('quit', () => this.host.quit());
  }
  death(message: string): void {
    this.set('death', 'bh-menu dead', `<h1 class="dead">You Died!</h1><p style="color:#fff">${esc(message)}</p><button class="btn" id="respawn">Respawn</button><button class="btn" id="quit">Title Screen</button>`);
    this.on('respawn', () => this.host.respawn()); this.on('quit', () => this.host.quit());
  }
  options(from: 'title' | 'pause'): void {
    const s = this.host.settings;
    type Opt = { key: keyof Settings; label: (v: number | boolean) => string; min?: number; max?: number; step?: number; cycle?: (number | boolean)[] };
    const opts: Opt[] = [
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
    this.set('options', from === 'title' ? 'bh-menu dirt' : 'bh-menu dim', `<h2>Options</h2><div class="grid2">${opts.map((o, i) => (o.cycle ? `<button class="btn wide" data-o="${i}"></button>` : `<div class="btn wide slider" data-o="${i}"><i></i><span></span></div>`)).join('')}</div><span></span><button class="btn" id="done">Done</button>`);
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
    this.on('done', () => (from === 'title' ? this.title() : this.pause()));
  }
}
