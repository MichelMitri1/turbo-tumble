import { AMMO, CURES, GADGET, GADGETS, GRADES, GUNS, KIT_CAP, MATS, PIECE_COST, type AmmoKind, type GadgetId, type MatId } from './sim/config';
import type { Item, Loot, Order, Player } from './sim/game';

/** The pack, laid out: what you carry, your building stores and your rounds. Drag to rearrange, drag off the edge to drop. */
const AMMOS = Object.keys(AMMO) as AmmoKind[];
const DAB: Record<AmmoKind, string> = { light: 'Light rounds', heavy: 'Heavy rounds', shell: 'Shells', long: 'Long rounds', bomb: 'Kettle charges' };
/** Rounds, drawn as the maker's stamp on the tin: a side view of each kind. */
const STAMP: Record<AmmoKind, string> = {
  light: '<path d="M9 27V15q0-6 3-8 3 2 3 8v12zM18 27V15q0-6 3-8 3 2 3 8v12z"/><path d="M8 27h8v2H8zM17 27h8v2h-8z"/>',
  heavy: '<path d="M7 27V14l1.500-3q.5-6 2-8 1.500 2 2 8l1.500 3v13zM18 27V14l1.500-3q.5-6 2-8 1.500 2 2 8l1.500 3v13z"/><path d="M6 27h9v2H6zM17 27h9v2h-9z"/>',
  shell: '<path d="M6 7h8v14H6zM18 7h8v14h-8z"/><path d="M5 22h10v7H5zM17 22h10v7H17z"/>',
  long: '<path d="M12 27V13l2-4q.5-6 2-8 1.500 2 2 8l2 4v14z"/><path d="M11 28h10v2H11z"/>',
  bomb: '<path d="M16 3q7 4 7 11 0 5-3 8h-8q-3-3-3-8 0-7 7-11z"/><path d="M12 23h8l3 7H9z"/>',
};
type Cell = `item${number}` | `mat${number}` | `kit${number}` | `ammo-${AmmoKind}`;
const parse = (c: Cell): { k: 'item'; i: number } | { k: 'mat'; i: number } | { k: 'kit'; i: GadgetId } | { k: 'ammo'; id: AmmoKind } => (c.startsWith('kit') ? { k: 'kit', i: Number(c.slice(-1)) as GadgetId } : c.startsWith('ammo-') ? { k: 'ammo', id: c.slice(5) as AmmoKind } : c.startsWith('item') ? { k: 'item', i: Number(c.slice(-1)) } : { k: 'mat', i: Number(c.slice(-1)) });
const row = (k: string, v: string) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;

export class PackScreen {
  private root = document.createElement('div');
  private pick: Cell | null = null;
  private amount = 0;
  private me: Player | null = null;
  private last = '';
  /** The press began on the backdrop, so letting go there closes the pack. */
  private outside = false;
  private drag: { from: Cell; x: number; y: number; ghost: HTMLElement | null } | null = null;

  constructor(parent: HTMLElement, private pic: (l: Loot | null) => string, private act: (o: Order) => void, private shut: () => void, private plans: readonly string[]) {
    const cell = (c: Cell, key = '', stamp = '') => `<button class="wf-cell" data-cell="${c}">${key ? `<kbd>${key}</kbd>` : ''}${stamp ? `<svg viewBox="0 0 32 32" aria-hidden="true">${stamp}</svg>` : '<img alt="" draggable="false">'}<em></em><span></span></button>`;
    this.root.className = 'wf-bag';
    this.root.hidden = true;
    this.root.innerHTML = `<div class="wf-bag-panel" role="dialog" aria-label="Your pack"><section class="wf-bag-card"></section><section class="wf-bag-shelves">
<h2>Your pack</h2><div class="wf-shelf items">${[0, 1, 2, 3, 4].map((i) => cell(`item${i}`, String(i + 2))).join('')}</div>
<h3>Building stores</h3><div class="wf-shelf mats">${[0, 1, 2].map((i) => cell(`mat${i}`)).join('')}</div>
<h3>Contraptions</h3><div class="wf-shelf kit">${GADGETS.map((_, i) => cell(`kit${i}`, '', `<path d="${plans[i]}"/>`)).join('')}</div>
<h3>Rounds</h3><div class="wf-shelf ammo">${AMMOS.map((a) => cell(`ammo-${a}`, '', STAMP[a])).join('')}</div>
<p class="wf-bag-help">Drag to rearrange. Drag off the edge or right click to drop. <kbd>Tab</kbd> closes.</p></section></div><p class="wf-bag-out">Let go to drop it</p>`;
    this.root.addEventListener('pointerdown', (e) => this.down(e));
    this.root.addEventListener('pointermove', (e) => this.move(e));
    this.root.addEventListener('pointerup', (e) => this.up(e));
    this.root.addEventListener('pointercancel', () => this.let());
    this.root.addEventListener('contextmenu', (e) => { e.preventDefault(); const c = this.at(e.target); if (c && this.count(c)) { this.choose(c); this.drop(); } });
    this.root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement, a = t.closest<HTMLElement>('[data-a]')?.dataset.a;
      if (a === 'half') this.set(Math.max(1, Math.round(this.count(this.pick) / 2)));
      if (a === 'all') this.set(this.count(this.pick));
      if (a === 'drop') this.drop();
      // From the keyboard, a click arrives without a pointer.
      const c = this.at(t);
      if (c) this.choose(c);
      if (t === this.root && this.outside) this.shut();
    });
    this.root.addEventListener('input', (e) => this.set(Number((e.target as HTMLInputElement).value)));
    parent.append(this.root);
  }
  get open(): boolean { return !this.root.hidden; }
  toggle(on: boolean, slot = 0): void {
    this.root.hidden = !on;
    this.let();
    if (!on) return;
    this.last = '';
    this.pick = slot ? `item${slot - 1}` : null;
    if (this.me) { this.amount = this.usual(this.pick); this.update(this.me); }
  }
  private at(t: EventTarget | null): Cell | null { return ((t as HTMLElement | null)?.closest?.<HTMLElement>('[data-cell]')?.dataset.cell as Cell | undefined) ?? null; }
  private item(c: Cell | null): Item | null { const p = c && parse(c); return p && p.k === 'item' ? this.me?.items[p.i] ?? null : null; }
  private count(c: Cell | null): number {
    if (!c || !this.me) return 0;
    const p = parse(c), it = this.item(c);
    return p.k === 'ammo' ? this.me.ammo[p.id] : p.k === 'kit' ? this.me.kit[p.i] : p.k === 'mat' ? this.me.mats[p.i as MatId] : it ? (it.k === 'cure' ? it.n : 1) : 0;
  }
  /** What you most likely mean to hand over: a whole item, or a useful share of a big store. */
  private usual(c: Cell | null): number { const n = this.count(c), p = c && parse(c); return !p || p.k === 'item' ? n : Math.min(n, p.k === 'mat' ? 50 : p.k === 'kit' ? 1 : AMMO[p.id].pickup); }
  private choose(c: Cell): void { if (c !== this.pick) { this.pick = c; this.amount = this.usual(c); } this.last = ''; if (this.me) this.update(this.me); }
  private set(n: number): void {
    this.amount = Math.max(1, Math.min(this.count(this.pick), n));
    const r = this.root.querySelector<HTMLInputElement>('.wf-amount input'), o = this.root.querySelector('.wf-amount output'), b = this.root.querySelector('[data-a=drop]');
    if (r) r.value = String(this.amount);
    if (o) o.textContent = String(this.amount);
    if (b) b.textContent = `Drop ${this.amount}`;
  }
  private drop(): void {
    const p = this.pick && parse(this.pick), n = Math.min(this.amount, this.count(this.pick));
    if (!p || !n) return;
    this.act(p.k === 'item' ? { o: 'drop', slot: p.i, n } : p.k === 'kit' ? { o: 'give', id: p.i, n } : { o: 'spill', what: p.k === 'mat' ? (p.i as MatId) : p.id, n });
  }
  private swap(from: Cell, to: Cell): void {
    const a = parse(from), b = parse(to);
    if (a.k !== 'item' || b.k !== 'item' || a.i === b.i || !this.item(from)) return;
    this.act({ o: 'move', from: a.i, to: b.i });
    this.pick = to;
    this.amount = this.usual(to);
    this.last = '';
  }
  /** Keys while the pack is open: a number sends the chosen thing to that place, X drops it. */
  key(code: string): boolean {
    const n = /^Digit([2-6])$/.exec(code);
    if (n) { if (this.pick) this.swap(this.pick, `item${Number(n[1]) - 2}`); return true; }
    if (code === 'KeyX') { this.drop(); return true; }
    return code === 'Digit1';
  }

  private down(e: PointerEvent): void {
    this.outside = e.target === this.root;
    const c = this.at(e.target);
    if (!c || e.button !== 0) return;
    this.choose(c);
    if (!this.count(c)) return;
    this.drag = { from: c, x: e.clientX, y: e.clientY, ghost: null };
  }
  private move(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    if (!d.ghost) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      const src = this.root.querySelector<HTMLElement>(`[data-cell="${d.from}"]`)!, g = (d.ghost = document.createElement('div')), n = this.amount;
      g.className = 'wf-drag';
      g.append(src.querySelector('img, svg')!.cloneNode(true));
      if (this.count(d.from) > 1) g.append(Object.assign(document.createElement('b'), { textContent: String(n) }));
      this.root.append(g);
      this.root.classList.add('moving');
      // Only now: holding the pointer from the start would send plain clicks to the backdrop.
      this.root.setPointerCapture(e.pointerId);
      src.classList.add('lifted');
    }
    d.ghost.style.transform = `translate(${e.clientX}px,${e.clientY}px) translate(-50%,-50%)`;
    const over = this.under(e), to = over.cell;
    this.root.classList.toggle('out', over.out);
    this.root.querySelectorAll('.over').forEach((q) => q.classList.remove('over'));
    if (to && to !== d.from && parse(to).k === 'item' && parse(d.from).k === 'item') this.root.querySelector(`[data-cell="${to}"]`)!.classList.add('over');
  }
  private under(e: PointerEvent): { cell: Cell | null; out: boolean } { const t = document.elementFromPoint(e.clientX, e.clientY); return { cell: this.at(t), out: !t?.closest('.wf-bag-panel') }; }
  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const moved = !!d.ghost, o = this.under(e);
    this.let();
    if (!moved) return;
    if (o.out) this.drop(); else if (o.cell) this.swap(d.from, o.cell);
  }
  private let(): void {
    this.drag?.ghost?.remove();
    this.drag = null;
    this.root.classList.remove('moving', 'out');
    this.root.querySelectorAll('.over, .lifted').forEach((q) => q.classList.remove('over', 'lifted'));
  }

  update(me: Player): void {
    this.me = me;
    if (!this.open) return;
    const sig = JSON.stringify([me.items, me.mats, me.kit, me.ammo, me.slot, this.pick]);
    if (sig === this.last) return;
    this.last = sig;
    if (this.amount > this.count(this.pick) || !this.amount) this.amount = this.usual(this.pick);
    for (const e of this.root.querySelectorAll<HTMLElement>('.wf-cell')) {
      const c = e.dataset.cell as Cell, p = parse(c), it = this.item(c), n = this.count(c), img = e.querySelector('img');
      const src = p.k === 'mat' ? this.pic({ k: 'mat', id: p.i as MatId, n: 1 }) : it ? this.pic(it) : '';
      if (img && img.getAttribute('src') !== src) { if (src) img.src = src; else img.removeAttribute('src'); }
      e.classList.toggle('none', !n);
      e.classList.toggle('held', p.k === 'item' && p.i === me.slot - 1);
      e.setAttribute('aria-pressed', String(c === this.pick));
      e.style.setProperty('--g', it?.k === 'gun' ? GRADES[it.g]!.color : it ? '#5cc6dc' : p.k === 'mat' ? ['#dcb06c', '#d9775f', '#e09a5c'][p.i]! : p.k === 'kit' ? '#8fb36a' : '#f3e3bf55');
      const name = p.k === 'ammo' ? DAB[p.id] : p.k === 'mat' ? MATS[p.i]!.name : p.k === 'kit' ? GADGETS[p.i].name : it ? (it.k === 'gun' ? GUNS[it.id]!.name : CURES[it.id]!.name) : 'Empty';
      e.querySelector('em')!.textContent = it?.k === 'gun' ? String(it.mag) : n || p.k !== 'item' ? String(n) : '';
      e.querySelector('span')!.textContent = name;
      e.setAttribute('aria-label', it?.k === 'gun' || !n ? name : `${name}, ${n}`);
    }
    this.card(me);
  }
  private card(me: Player): void {
    const box = this.root.querySelector<HTMLElement>('.wf-bag-card')!, c = this.pick, p = c && parse(c), it = this.item(c), n = this.count(c);
    if (!c || !p || !n) { box.innerHTML = `<h3>${c ? 'Nothing here' : 'Choose something'}</h3><p>Pick a thing on the right to see what it does, or to drop some for a friend.</p>`; return; }
    let name = '', sub = '', stats = '', pic = '';
    if (it?.k === 'gun') {
      const g = GUNS[it.id]!, d = Math.round(g.dmg * GRADES[it.g]!.dmg * g.pellets);
      name = g.name; sub = GRADES[it.g]!.name; pic = this.pic(it);
      stats = row('Damage', String(d)) + row('To the head', `× ${g.head}`) + row('Shots a second', String(g.rate)) + row('Magazine', `${it.mag} of ${g.mag}`) + row('Reload', `${g.reload} s`) + row('Best within', `${g.near} m`) + row(DAB[g.ammo], String(me.ammo[g.ammo]));
    } else if (it?.k === 'cure') {
      const q = CURES[it.id]!;
      name = q.name; sub = q.shield ? 'Shield' : 'Healing'; pic = this.pic(it);
      stats = row(q.shield ? 'Shield' : 'Health', `+${q.hp || q.shield}`) + row('Works up to', String(q.cap)) + row('Takes', `${q.time} s`) + row('Carry up to', String(q.stack));
    } else if (p.k === 'mat') {
      const m = MATS[p.i]!;
      name = m.name; sub = 'Building store'; pic = this.pic({ k: 'mat', id: p.i as MatId, n: 1 });
      stats = row('Strength when set', String(m.hp)) + row('Strength at once', String(m.start)) + row('Enough for', `${Math.floor(n / PIECE_COST)} pieces`);
    } else if (p.k === 'kit') {
      const q = GADGETS[p.i];
      name = q.name; sub = q.note;
      stats = row('Strength', String(q.hp)) + (p.i === 0 ? row('Damage', String(GADGET.dmg)) + row('Goes off', `${GADGET.uses} times`) : p.i === 3 ? row('Heals', `${GADGET.heal} a second`) + row('Burns for', `${GADGET.burn} s`) : row('Goes off', 'as often as you like')) + row('Carry up to', String(KIT_CAP));
    } else if (p.k === 'ammo') {
      const mine = me.items.filter((q) => q?.k === 'gun' && GUNS[q.id]!.ammo === p.id).map((q) => GUNS[(q as { id: string }).id]!.name);
      name = DAB[p.id]; sub = 'Rounds';
      stats = row('Carry up to', String(AMMO[p.id].cap)) + row('Fits', mine.length ? [...new Set(mine)].join(', ') : 'Nothing you carry');
    }
    const g = it?.k === 'gun' ? GRADES[it.g]!.color : it ? '#5cc6dc' : p.k === 'kit' ? '#8fb36a' : '#e8a53a';
    box.innerHTML = `<div class="wf-bag-pic" style="--g:${g}">${pic ? `<img alt="" src="${pic}">` : p.k === 'ammo' || p.k === 'kit' ? `<svg viewBox="0 0 32 32" aria-hidden="true"${p.k === 'kit' ? ' class="plan"' : ''}>${p.k === 'kit' ? `<path d="${this.plans[p.i]}"/>` : STAMP[p.id]}</svg>` : ''}</div><h3>${name}</h3><p class="wf-bag-sub" style="--g:${g}">${sub}</p><dl>${stats}</dl>
${n > 1 ? `<label class="wf-amount">How many<input type="range" min="1" max="${n}" value="${this.amount}"><output>${this.amount}</output></label><div class="wf-row"><button class="wf-btn" data-a="half">Half</button><button class="wf-btn" data-a="all">All</button></div>` : ''}<button class="wf-btn main" data-a="drop">Drop${n > 1 ? ` ${this.amount}` : ''}</button>`;
  }
  dispose(): void { this.root.remove(); }
}
