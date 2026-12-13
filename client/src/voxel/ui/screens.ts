/**
 * Container screens: survival inventory (2×2 crafting), crafting table (3×3), furnace, chest,
 * enchanting table, anvil, grindstone and the creative palette. Click rules follow the classics:
 * left = all, right = half / one, shift = quick-move, 1-9 = swap with hotbar, click outside = drop.
 */
import type { Stack } from '../blocks';
import { items, maxStack, itemName, SMELT, durabilityOf } from '../items';
import { type Slot, same, insert, craftResult, consumeGrid, clone, type Furnace, type Chest } from '../inventory';
import { EQUIP } from '../equipment';
import { iconUrl } from '../render/atlas';
import { LEVEL_NAMES, LEVEL_XP, type Offer } from '../animals';
import { RecipeBook, countItems, maxTimes, plan, type Entry } from './recipe-book';
import { ENCHANTS, ENCHANT_IDS, enchantLabel, enchantability, tableOffers, applyOffer, anvil, grind, rarity, levelOf, seeded, type TableOffer } from '../enchant';

type Kind = 'inv' | 'craft' | 'result' | 'input' | 'fuel' | 'output' | 'chest' | 'palette' | 'trash' | 'armor' | 'offhand' | 'ench_item' | 'lapis' | 'anvil_in' | 'anvil_out' | 'grind_in' | 'grind_out' | 'trade_in' | 'trade_out';
type Ref = { arr: Slot[]; i: number; kind: Kind; x: number; y: number; el?: HTMLElement };
export interface ScreenHost {
  inv: Slot[];
  creative: boolean;
  drop(stack: Stack): void;
  sound(name: string): void;
  onOpen(): void;
  onClose(): void;
  changed(): void;
  /** Experience level and the player's current enchanting seed. */
  xp?(): { level: number; seed: number };
  /** Spend levels (enchanting: reseeds offers) — `table` marks an enchanting-table purchase. */
  spendLevels?(n: number, table: boolean): void;
  awardXp?(points: number): void;
  /** The anvil took a hit (may chip or break it). */
  anvilUsed?(): void;
}

/** What the merchant screen needs from a villager or wandering trader. */
export interface Merchant {
  title: string; villager: boolean; level(): number; xp(): number; offers(): Offer[];
  price(o: Offer): number; covers(s: Stack | null | undefined, id: string, n: number): boolean; done(o: Offer): void;
}
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export function slotHtml(s: Slot): string {
  if (!s) return '';
  const dur = durabilityOf(s.id) && s.d ? 1 - s.d / durabilityOf(s.id) : -1, url = iconUrl(s.id === 'crossbow' && s.ch ? 'crossbow_arrow' : s.id);
  // Enchanted items shimmer; the glint is masked by the icon so only its pixels shine.
  const glint = s.e && Object.keys(s.e).length ? `<i class="glint" style="--m:url(${url})"></i>` : '';
  return `<img src="${url}" alt="" draggable="false">${glint}${s.n > 1 ? `<b>${s.n}</b>` : ''}${dur >= 0 ? `<i class="dur"><u style="width:${((Math.round(dur * 13) / 13) * 100).toFixed(1)}%;background:hsl(${Math.round(dur * 120)} 100% 45%)"></u></i>` : ''}`;
}
/** Display name honoring anvil renames. */
export const stackName = (s: Stack): string => s.name ?? itemName(s.id);

/** Enchanting-table glyphs: random words written in a runic alphabet, stable per seed. */
const RUNES: Record<string, string> = { a: 'ᔑ', b: 'ʖ', c: 'ᓵ', d: '↸', e: 'ᒷ', f: '⎓', g: '⊣', h: '⍑', i: '╎', j: '⋮', k: 'ꖌ', l: 'ꖎ', m: 'ᒲ', n: 'リ', o: 'ᓍ', p: '¡', q: 'ᑑ', r: '∷', s: 'ᓭ', t: 'ℸ', u: '⚍', v: '⍊', w: '∴', x: '⨯', y: '‖', z: '⨅' };
const WORDS = ['arcane', 'ember', 'sigil', 'rune', 'veil', 'astral', 'quell', 'thorn', 'gleam', 'ward', 'lumen', 'drift', 'hollow', 'spire', 'aether', 'onyx', 'bloom', 'frost', 'cinder', 'tide', 'echo', 'shard', 'wisp', 'vale', 'crown', 'ashen', 'umbra', 'zephyr', 'grove', 'myth', 'oath', 'lore', 'sable', 'ivory', 'marrow', 'quill', 'vesper', 'glyph', 'flux', 'kindle', 'bind', 'loom', 'whisper', 'deep', 'still', 'storm'];
function glyphs(seed: number): string {
  const r = seeded(seed), n = 3 + Math.floor(r() * 3), out: string[] = [];
  for (let i = 0; i < n; i++) out.push(WORDS[Math.floor(r() * WORDS.length)]);
  return [...out.join(' ')].map((c) => RUNES[c] ?? c).join('');
}

export class Screens {
  open: '' | 'inventory' | 'crafting' | 'furnace' | 'chest' | 'creative' | 'enchanting' | 'anvil' | 'grindstone' | 'trade' = '';
  private merchant: Merchant | null = null; private pay: Slot[] = [null, null]; private tradeOut: Slot[] = [null]; private sel = -1; private tradeScroll = 0; private hoverTrade = -1;
  cursor: Slot = null;
  private root: HTMLElement; private panel!: HTMLElement; private cursorEl: HTMLElement; private tip: HTMLElement;
  private refs: Ref[] = []; private grid: Slot[] = []; private gridSize = 2; private result: Slot[] = [null]; private trash: Slot[] = [null];
  private furnace: Furnace | null = null; private palette: Slot[] = []; private scroll = 0;
  private hover: Ref | null = null; private mx = 0; private my = 0;
  // Transient workstation slots (returned to the player on close, like the crafting grid).
  private ench: Slot[] = [null, null]; private shelves = 0; private offers: TableOffer[] = []; private hoverOffer = -1;
  private anv: Slot[] = [null, null]; private anvOut: Slot[] = [null]; private anvName = ''; private anvKey = ''; private anvCost = 0; private anvTooExpensive = false;
  private grindIn: Slot[] = [null, null]; private grindOut: Slot[] = [null];
  private chest: Slot[] | null = null;
  /** The recipe book beside the inventory and crafting table. */
  readonly book = new RecipeBook({
    size: () => this.gridSize, have: () => countItems(this.host.inv.slice(0, 36), this.grid),
    fill: (e, max) => this.fillRecipe(e, max), hover: () => this.place(), slotHtml,
  });
  private get bookable(): boolean { return this.open === 'inventory' || this.open === 'crafting'; }

  constructor(parent: HTMLElement, private host: ScreenHost) {
    this.root = document.createElement('div'); this.root.className = 'bh-screen'; this.root.hidden = true;
    this.cursorEl = document.createElement('div'); this.cursorEl.className = 'bh-cursor slot-item';
    this.tip = document.createElement('div'); this.tip.className = 'bh-tip'; this.tip.hidden = true;
    parent.append(this.root);
    this.root.addEventListener('mousemove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.place(); });
    this.root.addEventListener('mousedown', (e) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT') return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (this.bookable && target.closest('.book-btn')) { this.book.toggle(); this.host.sound('click'); this.build(); return; }
      if (this.book.click(target, e.shiftKey)) { this.refresh(); return; }
      const row = target.closest<HTMLElement>('.offer');
      if (row) { this.pickOffer(Number(row.dataset.t)); this.refresh(); return; }
      const opt = target.closest<HTMLElement>('.ench-opt');
      if (opt) { this.enchant(Number(opt.dataset.o)); this.refresh(); return; }
      const el = target.closest<HTMLElement>('.slot');
      const ref = el ? this.refs[Number(el.dataset.i)] : null;
      const smelted = this.furnace?.slots[2]?.n ?? 0;
      if (ref) this.click(ref, e.button, e.shiftKey);
      else if (!target.closest('.panel') && this.cursor) {
        if (e.button === 2) { this.host.drop({ ...this.cursor, n: 1 }); if (--this.cursor.n <= 0) this.cursor = null; } else { this.host.drop(this.cursor); this.cursor = null; }
      }
      this.furnaceXp(smelted);
      this.refresh();
    });
    this.root.addEventListener('wheel', (e) => { if (this.book.wheel(e.target as HTMLElement, e.deltaY)) return; if (this.open === 'trade' && this.merchant) { this.tradeScroll = Math.max(0, Math.min(Math.max(0, this.merchant.offers().length - 7), this.tradeScroll + Math.sign(e.deltaY))); this.build(); return; } if (this.open === 'creative') { this.scroll = Math.max(0, Math.min(Math.ceil(this.palette.length / 9) - 5, this.scroll + Math.sign(e.deltaY))); this.build(); } }, { passive: true });
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ── Opening ────────────────────────────────────────────────────────────────────────────────────
  show(kind: Screens['open'], be?: Furnace | Chest, extra?: { shelves?: number }): void {
    this.open = kind; this.furnace = be?.type === 'furnace' ? be : null; this.scroll = 0;
    this.gridSize = kind === 'crafting' ? 3 : 2; this.grid = Array<Slot>(this.gridSize * this.gridSize).fill(null); this.result = [null];
    if (kind === 'creative' && !this.palette.length) {
      this.palette = Object.keys(items).filter((id) => !items[id].hidden).map((id) => ({ id, n: 1 }));
      // Every enchantment at every level, as in the creative "Ingredients" tab.
      for (const id of ENCHANT_IDS) for (let l = 1; l <= ENCHANTS[id].max; l++) this.palette.push({ id: 'enchanted_book', n: 1, e: { [id]: l } });
    }
    this.chest = be?.type === 'chest' ? be.slots : null;
    this.shelves = extra?.shelves ?? 0; this.ench = [null, null]; this.anv = [null, null]; this.anvOut = [null]; this.anvName = ''; this.anvKey = ''; this.grindIn = [null, null]; this.grindOut = [null];
    this.pay = [null, null]; this.tradeOut = [null]; this.sel = -1; this.tradeScroll = 0;
    this.root.hidden = false;
    this.build();
    this.host.onOpen();
  }
  /** Open the merchant screen. */
  trade(m: Merchant): void { this.merchant = m; this.show('trade'); }
  close(): void {
    if (!this.open) return;
    const back = (s: Slot): void => { if (!s) return; const left = insert(this.host.inv, s, 0, 36); if (left) this.host.drop({ ...s, n: left }); };
    back(this.cursor); this.cursor = null;
    this.grid.forEach(back); this.grid = [];
    this.ench.forEach(back); this.anv.forEach(back); this.grindIn.forEach(back); this.pay.forEach(back); this.pay = [null, null]; this.tradeOut = [null]; this.merchant = null;
    this.ench = [null, null]; this.anv = [null, null]; this.grindIn = [null, null]; this.anvOut = [null]; this.grindOut = [null];
    this.open = ''; this.root.hidden = true; this.root.innerHTML = ''; this.hover = null; this.hoverOffer = -1; this.book.close();
    this.host.changed(); this.host.onClose();
  }

  private build(): void {
    const refs: Ref[] = (this.refs = []), inv = this.host.inv;
    const add = (arr: Slot[], i: number, kind: Kind, x: number, y: number): void => { refs.push({ arr, i, kind, x, y }); };
    let title = '', extra = '', h = 166;
    const playerRows = (y: number): void => {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) add(inv, 9 + r * 9 + c, 'inv', 8 + c * 18, y + r * 18);
      for (let c = 0; c < 9; c++) add(inv, c, 'inv', 8 + c * 18, y + 58);
    };
    const invLabel = '<span class="lbl" style="--x:8;--y:73">Inventory</span>';
    if (this.open === 'inventory') {
      title = '<span class="lbl" style="--x:97;--y:8">Crafting</span>';
      extra = '<div class="doll" style="--x:26;--y:8"><canvas width="16" height="32"></canvas></div><div class="arrow" style="--x:134;--y:28"></div>';
      for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) add(this.grid, r * 2 + c, 'craft', 98 + c * 18, 18 + r * 18);
      add(this.result, 0, 'result', 154, 28); playerRows(84);
      extra += `<div class="book-btn${this.book.open ? ' on' : ''}" style="--x:104;--y:61"></div>`;
      [39, 38, 37, 36].forEach((i, row) => add(inv, i, 'armor', 8, 8 + row * 18)); add(inv, EQUIP.offhand, 'offhand', 77, 62);
    } else if (this.open === 'crafting') {
      title = `<span class="lbl" style="--x:29;--y:6">Crafting</span>${invLabel}`;
      extra = `<div class="arrow" style="--x:90;--y:35"></div><div class="book-btn${this.book.open ? ' on' : ''}" style="--x:5;--y:34"></div>`;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) add(this.grid, r * 3 + c, 'craft', 30 + c * 18, 17 + r * 18);
      add(this.result, 0, 'result', 124, 35); playerRows(84);
    } else if (this.open === 'furnace' && this.furnace) {
      title = `<span class="lbl" style="--x:68;--y:6">Furnace</span>${invLabel}`;
      extra = '<div class="flame" style="--x:57;--y:37"><i></i></div><div class="arrow" style="--x:79;--y:35"><i></i></div>';
      add(this.furnace.slots, 0, 'input', 56, 17); add(this.furnace.slots, 1, 'fuel', 56, 53); add(this.furnace.slots, 2, 'output', 116, 35); playerRows(84);
    } else if (this.open === 'chest' && this.chest) {
      const rows = this.chest.length / 9, offset = (rows - 3) * 18;
      h = 166 + offset;
      title = `<span class="lbl" style="--x:8;--y:6">${rows === 6 ? 'Large Chest' : 'Chest'}</span><span class="lbl" style="--x:8;--y:${73 + offset}">Inventory</span>`;
      for (let r = 0; r < rows; r++) for (let c = 0; c < 9; c++) add(this.chest, r * 9 + c, 'chest', 8 + c * 18, 18 + r * 18);
      playerRows(84 + offset);
    } else if (this.open === 'enchanting') {
      title = `<span class="lbl" style="--x:12;--y:5">Enchant</span>${invLabel}`;
      extra = `<div class="ench-book" style="--x:14;--y:16"><i></i><i></i><i></i></div>${[0, 1, 2].map((o) => `<div class="ench-opt" data-o="${o}" style="--x:60;--y:${14 + o * 19}"><span class="glyphs"></span><b class="cost"></b><i class="lapis-n"></i></div>`).join('')}`;
      add(this.ench, 0, 'ench_item', 15, 47); add(this.ench, 1, 'lapis', 35, 47); playerRows(84);
    } else if (this.open === 'anvil') {
      title = `<span class="lbl" style="--x:60;--y:6">Repair &amp; Name</span>${invLabel}`;
      extra = '<div class="anvil-hammer" style="--x:16;--y:9"></div><input class="anv-name" style="--x:59;--y:20" maxlength="50" spellcheck="false" disabled><span class="anv-plus" style="--x:56;--y:47">+</span><div class="arrow anv-arrow" style="--x:99;--y:45"></div><span class="anv-cost" style="--x:8;--y:69"></span>';
      add(this.anv, 0, 'anvil_in', 27, 47); add(this.anv, 1, 'anvil_in', 76, 47); add(this.anvOut, 0, 'anvil_out', 134, 47); playerRows(84);
    } else if (this.open === 'grindstone') {
      title = `<span class="lbl" style="--x:8;--y:6">Repair &amp; Disenchant</span>${invLabel}`;
      extra = '<div class="grind-wheel" style="--x:24;--y:23"></div><div class="arrow grind-arrow" style="--x:92;--y:31"></div>';
      add(this.grindIn, 0, 'grind_in', 49, 19); add(this.grindIn, 1, 'grind_in', 49, 40); add(this.grindOut, 0, 'grind_out', 129, 34); playerRows(84);
    } else if (this.open === 'trade' && this.merchant) {
      const m = this.merchant, offers = m.offers(), lvl = m.level();
      title = `<span class="lbl" style="--x:${m.villager ? 107 : 140};--y:6">${esc(m.villager ? `${m.title} - ${LEVEL_NAMES[lvl - 1]}` : m.title)}</span><span class="lbl" style="--x:5;--y:6">Trades</span><span class="lbl" style="--x:108;--y:73">Inventory</span>`;
      const xp = m.xp(), lo = LEVEL_XP[lvl - 1] ?? 0, hi = LEVEL_XP[lvl] ?? lo, frac = lvl >= 5 ? 1 : Math.max(0, Math.min(1, (xp - lo) / Math.max(1, hi - lo)));
      extra = `${m.villager ? `<div class="vbar" style="--x:136;--y:16"><i style="width:${(frac * 100).toFixed(1)}%"></i></div>` : ''}<div class="arrow trade-arrow" style="--x:186;--y:36"></div>`;
      extra += offers.slice(this.tradeScroll, this.tradeScroll + 7).map((o, k) => {
        const i = this.tradeScroll + k, out = o.uses >= o.max, p = m.price(o), base = o.buy.n;
        return `<div class="offer${i === this.sel ? ' sel' : ''}${out ? ' out' : ''}" data-t="${i}" style="--x:5;--y:${18 + k * 20}"><span class="oi">${slotHtml({ ...o.buy, n: p })}</span>${p !== base ? `<s class="was">${base}</s>` : ''}<span class="oi o2">${o.buy2 ? slotHtml(o.buy2) : ''}</span><i class="to${out ? ' x' : ''}"></i><span class="oi o3">${slotHtml(o.sell)}</span></div>`;
      }).join('');
      if (offers.length > 7) extra += `<div class="scroll trade-scroll" style="--x:94;--y:18"><i style="top:calc(${(this.tradeScroll / Math.max(1, offers.length - 7)) * 113} * var(--u))"></i></div>`;
      add(this.pay, 0, 'trade_in', 136, 37); add(this.pay, 1, 'trade_in', 162, 37); add(this.tradeOut, 0, 'trade_out', 220, 37);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) add(inv, 9 + r * 9 + c, 'inv', 108 + c * 18, 84 + r * 18);
      for (let c = 0; c < 9; c++) add(inv, c, 'inv', 108 + c * 18, 142);
    } else if (this.open === 'creative') {
      title = '<span class="lbl" style="--x:8;--y:6">Creative Inventory</span>'; h = 136;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 9; c++) { const i = (this.scroll + r) * 9 + c; if (i < this.palette.length) add(this.palette, i, 'palette', 8 + c * 18, 18 + r * 18); }
      for (let c = 0; c < 9; c++) add(inv, c, 'inv', 8 + c * 18, 112);
      add(this.trash, 0, 'trash', 173, 112);
      [39, 38, 37, 36].forEach((i, row) => add(inv, i, 'armor', 196, 18 + row * 18)); add(inv, EQUIP.offhand, 'offhand', 196, 112);
      const rows = Math.max(1, Math.ceil(this.palette.length / 9) - 5);
      extra = `<div class="scroll" style="--x:174;--y:18"><i style="top:calc(${(this.scroll / rows) * 73} * var(--u))"></i></div>`;
    }
    const w = this.open === 'creative' ? 218 : this.open === 'trade' ? 276 : 176;
    const ghost = (r: Ref): string => r.kind === 'armor' || r.kind === 'offhand' ? `<img class="slot-ghost" alt="" src="${iconUrl(r.kind === 'offhand' ? 'shield' : `iron_${['boots', 'leggings', 'chestplate', 'helmet'][r.i - 36]}`)}">` : r.kind === 'lapis' ? `<img class="slot-ghost" alt="" src="${iconUrl('lapis')}">` : '';
    this.root.innerHTML = `${this.bookable ? this.book.html() : ''}<div class="panel ${this.open}" style="--w:${w};--h:${h}">${title}${extra}${refs.map((r, i) => `<div class="slot ${r.kind}" data-i="${i}" style="--x:${r.x - 1};--y:${r.y - 1}"><div class="slot-item"></div>${ghost(r)}</div>`).join('')}</div>`;
    this.root.append(this.cursorEl, this.tip);
    this.panel = this.root.querySelector<HTMLElement>(`.panel.${this.open}`)!;
    if (this.bookable) this.book.mount(this.root); else this.book.close();
    this.panel.querySelectorAll<HTMLElement>('.slot').forEach((el, i) => {
      refs[i].el = el.firstElementChild as HTMLElement;
      el.addEventListener('mouseenter', () => { this.hover = refs[i]; this.place(); });
      el.addEventListener('mouseleave', () => { if (this.hover === refs[i]) this.hover = null; this.place(); });
    });
    this.panel.querySelectorAll<HTMLElement>('.offer').forEach((el) => {
      el.addEventListener('mouseenter', () => { this.hoverTrade = Number(el.dataset.t); this.place(); });
      el.addEventListener('mouseleave', () => { this.hoverTrade = -1; this.place(); });
    });
    this.panel.querySelectorAll<HTMLElement>('.ench-opt').forEach((el) => {
      el.addEventListener('mouseenter', () => { this.hoverOffer = Number(el.dataset.o); this.place(); });
      el.addEventListener('mouseleave', () => { this.hoverOffer = -1; this.place(); });
    });
    const name = this.panel.querySelector<HTMLInputElement>('.anv-name');
    if (name) {
      name.addEventListener('input', () => { this.anvName = name.value; this.refresh(); });
      name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.code === 'Escape') { name.blur(); this.close(); } });
    }
    const doll = this.panel.querySelector<HTMLCanvasElement>('.doll canvas');
    if (doll) drawDoll(doll);
    this.refresh();
  }

  // ── Interaction ────────────────────────────────────────────────────────────────────────────────
  private accepts(ref: Ref, s: Stack): boolean {
    if (ref.kind === 'result' || ref.kind === 'output' || ref.kind === 'palette' || ref.kind === 'anvil_out' || ref.kind === 'grind_out' || ref.kind === 'trade_out') return false;
    if (ref.kind === 'armor') return items[s.id]?.armor?.slot === ref.i;
    if (ref.kind === 'fuel') return !!items[s.id]?.fuel;
    if (ref.kind === 'lapis') return s.id === 'lapis';
    if (ref.kind === 'grind_in') return !!durabilityOf(s.id) || !!s.e || s.id === 'enchanted_book';
    return true;
  }
  /** Curse of Binding keeps worn armor in place outside Creative. */
  private bound(ref: Ref): boolean { return ref.kind === 'armor' && !this.host.creative && !!levelOf(ref.arr[ref.i], 'binding_curse'); }
  /** Slots that hold a single item regardless of stack size. */
  private single(ref: Ref): boolean { return ref.kind === 'ench_item'; }
  private click(ref: Ref, button: number, shift: boolean): void {
    const cur = ref.arr[ref.i];
    if (this.bound(ref)) { this.host.sound('click'); return; }
    if (ref.kind === 'palette') {
      if (button === 1) return;
      if (shift && cur) { insert(this.host.inv, { ...clone(cur)!, n: maxStack(cur.id) }, 0, 9); }
      else if (this.cursor) { if (cur && same(this.cursor, cur) && this.cursor.n < maxStack(cur.id)) this.cursor.n++; else this.cursor = null; }
      else if (cur) this.cursor = { ...clone(cur)!, n: button === 2 ? 1 : maxStack(cur.id) };
      this.host.sound('click'); return;
    }
    if (ref.kind === 'trash') { if (shift) { for (let i = 0; i < 36; i++) this.host.inv[i] = null; } this.cursor = null; return; }
    if (ref.kind === 'anvil_out' || ref.kind === 'grind_out') { this.takeWorkstation(ref, shift); return; }
    if (ref.kind === 'trade_out') { this.takeTrade(shift); return; }
    if (ref.kind === 'result') {
      if (!cur) return;
      if (shift) {
        for (let guard = 0; guard < 64; guard++) {
          const out = craftResult(this.grid, this.gridSize);
          if (!out || out.id !== cur.id) break;
          const probe = this.host.inv.map((s) => (s ? { ...s } : null));
          if (insert(probe, out, 0, 36, true) > 0) break;
          insert(this.host.inv, out, 0, 36, true); consumeGrid(this.grid);
        }
      } else if (!this.cursor) { this.cursor = { ...cur }; consumeGrid(this.grid); }
      else if (same(this.cursor, cur) && this.cursor.n + cur.n <= maxStack(cur.id)) { this.cursor.n += cur.n; consumeGrid(this.grid); }
      this.host.sound('click');
      return;
    }
    if (shift) { this.quickMove(ref); return; }
    const c = this.cursor;
    if (this.single(ref)) {
      if (c && !cur) { ref.arr[ref.i] = { ...clone(c)!, n: 1 }; if (--c.n <= 0) this.cursor = null; }
      else if (!c && cur) { this.cursor = cur; ref.arr[ref.i] = null; }
      else if (c && cur && c.n === 1) { ref.arr[ref.i] = c; this.cursor = cur; }
      return;
    }
    if (button === 0) {
      if (c && cur && same(c, cur) && this.accepts(ref, c)) { const add = Math.min(c.n, maxStack(c.id) - cur.n); cur.n += add; c.n -= add; if (!c.n) this.cursor = null; }
      else if (c && !this.accepts(ref, c)) { if (!cur) return; if (same(c, cur) && c.n + cur.n <= maxStack(c.id)) { c.n += cur.n; ref.arr[ref.i] = null; } }
      else { ref.arr[ref.i] = c; this.cursor = cur; }
    } else if (button === 2) {
      if (c && this.accepts(ref, c) && (!cur || (same(c, cur) && cur.n < maxStack(c.id)))) { if (cur) cur.n++; else ref.arr[ref.i] = { ...clone(c)!, n: 1 }; if (--c.n <= 0) this.cursor = null; }
      else if (!c && cur) { const half = Math.ceil(cur.n / 2); this.cursor = { ...clone(cur)!, n: half }; cur.n -= half; if (!cur.n) ref.arr[ref.i] = null; }
      else if (c && cur && this.accepts(ref, c)) { ref.arr[ref.i] = c; this.cursor = cur; }
    }
  }
  private quickMove(ref: Ref): void {
    const s = ref.arr[ref.i];
    if (!s) return;
    const inv = this.host.inv, put = (arr: Slot[], from: number, to: number, reverse = false): void => { const left = insert(arr, s, from, to, reverse); if (left) s.n = left; else ref.arr[ref.i] = null; };
    if (ref.arr !== inv) { put(inv, 0, 36, true); return; }
    if (ref.i >= 36) { put(inv, 0, 36); return; }
    const equip = items[s.id]?.armor?.slot ?? (s.id === 'shield' ? EQUIP.offhand : -1);
    if (equip >= 36 && !inv[equip] && (this.open === 'inventory' || this.open === 'creative')) { put(inv, equip, equip + 1); return; }
    if (this.open === 'chest' && this.chest) put(this.chest, 0, this.chest.length);
    else if (this.open === 'furnace' && this.furnace) {
      if (SMELT[s.id]) put(this.furnace.slots, 0, 1); else if (items[s.id]?.fuel) put(this.furnace.slots, 1, 2); else if (ref.i < 9) put(inv, 9, 36); else put(inv, 0, 9);
    } else if (this.open === 'enchanting') {
      if (s.id === 'lapis') put(this.ench, 1, 2);
      else if (!this.ench[0]) { this.ench[0] = { ...clone(s)!, n: 1 }; if (--s.n <= 0) ref.arr[ref.i] = null; }
    } else if (this.open === 'anvil') {
      const slot = !this.anv[0] ? 0 : !this.anv[1] ? 1 : -1;
      if (slot >= 0) { this.anv[slot] = s; ref.arr[ref.i] = null; } else if (ref.i < 9) put(inv, 9, 36); else put(inv, 0, 9);
    } else if (this.open === 'trade') {
      const slot = this.pay[0] && same(this.pay[0], s) ? 0 : this.pay[1] && same(this.pay[1], s) ? 1 : !this.pay[0] ? 0 : !this.pay[1] ? 1 : -1;
      if (slot >= 0) put(this.pay, slot, slot + 1); else if (ref.i < 9) put(inv, 9, 36); else put(inv, 0, 9);
    } else if (this.open === 'grindstone' && (durabilityOf(s.id) || s.e || s.id === 'enchanted_book')) {
      const slot = !this.grindIn[0] ? 0 : !this.grindIn[1] ? 1 : -1;
      if (slot >= 0) { this.grindIn[slot] = { ...clone(s)!, n: 1 }; if (--s.n <= 0) ref.arr[ref.i] = null; }
    } else if (ref.i < 9) put(inv, 9, 36); else put(inv, 0, 9);
  }
  key(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    if (e.code === 'Escape' || e.code === 'KeyE') { this.close(); return true; }
    const h = this.hover, smelted = this.furnace?.slots[2]?.n ?? 0;
    const locked = (r: Ref): boolean => r.kind === 'result' || r.kind === 'output' || r.kind === 'palette' || r.kind === 'trash' || r.kind === 'anvil_out' || r.kind === 'grind_out' || r.kind === 'trade_out' || this.bound(r);
    if (e.code === 'KeyF' && h && !locked(h)) { const inv = this.host.inv, off = inv[EQUIP.offhand]; if (!off || this.accepts(h, off)) { inv[EQUIP.offhand] = h.arr[h.i]; h.arr[h.i] = off; this.refresh(); } return true; }
    if (h && /^Digit[1-9]$/.test(e.code) && h.kind !== 'palette' && h.kind !== 'trash' && !this.bound(h)) {
      const hb = Number(e.code.slice(5)) - 1, inv = this.host.inv, a = h.arr[h.i], b = inv[hb];
      if (!this.accepts(h, b ?? { id: '', n: 0 }) && b) return true;
      if (h.kind === 'result') { if (a && !b) { inv[hb] = { ...a }; consumeGrid(this.grid); } }
      else if (h.kind === 'anvil_out' || h.kind === 'grind_out') { if (a && !b) this.takeWorkstation(h, false, hb); }
      else if (this.single(h) && b && b.n > 1) return true;
      else if (!(b && !this.accepts(h, b))) { h.arr[h.i] = b; inv[hb] = a; }
      this.furnaceXp(smelted); this.refresh();
    } else if (h && e.code === 'KeyQ' && !locked(h)) {
      const s = h.arr[h.i];
      if (s) { const n = e.ctrlKey ? s.n : 1; this.host.drop({ ...s, n }); s.n -= n; if (s.n <= 0) h.arr[h.i] = null; this.refresh(); }
    }
    return true;
  }

  // ── Workstations ───────────────────────────────────────────────────────────────────────────────
  private level(): number { return this.host.xp?.().level ?? 0; }
  private enchant(o: number): void {
    const offer = this.offers[o], item = this.ench[0], lapis = this.ench[1], creative = this.host.creative;
    if (!offer || !offer.cost || !item) return;
    if (!creative && (this.level() < offer.cost || (lapis?.n ?? 0) < o + 1)) return;
    this.ench[0] = applyOffer(item, offer);
    if (!creative && lapis) { lapis.n -= o + 1; if (lapis.n <= 0) this.ench[1] = null; }
    this.host.spendLevels?.(o + 1, true);
  }
  /** Take the anvil or grindstone result: pays its price and consumes the inputs. */
  private takeWorkstation(ref: Ref, shift: boolean, hotbar = -1): void {
    const out = ref.arr[ref.i];
    if (!out) return;
    if (this.cursor && !(hotbar >= 0)) return;
    let paid: Stack;
    if (ref.kind === 'anvil_out') {
      if (this.anvTooExpensive || (!this.host.creative && this.level() < this.anvCost)) return;
      const res = anvil(this.anv[0], this.anv[1], this.nameArg(), this.host.creative, durabilityOf);
      if (!res.out) return;
      paid = res.out;
      this.anv[0] = null;
      const right = this.anv[1];
      if (right && res.used) { right.n -= res.used; if (right.n <= 0) this.anv[1] = null; }
      this.host.spendLevels?.(res.cost, false); this.host.anvilUsed?.();
      this.anvName = ''; this.anvKey = '';
    } else {
      const res = grind(this.grindIn[0], this.grindIn[1], durabilityOf);
      if (!res.out) return;
      paid = res.out;
      for (let i = 0; i < 2; i++) { const s = this.grindIn[i]; if (s) { s.n--; if (s.n <= 0) this.grindIn[i] = null; } }
      if (res.xp) this.host.awardXp?.(res.xp);
      this.host.sound('grindstone');
    }
    ref.arr[ref.i] = null;
    if (hotbar >= 0) this.host.inv[hotbar] = paid;
    else if (shift) { const left = insert(this.host.inv, paid, 0, 36, true); if (left) this.host.drop({ ...paid, n: left }); }
    else this.cursor = paid;
  }
  // ── Trading ────────────────────────────────────────────────────────────────────────────────────
  /** Clicking an offer: return what's in the payment slots, then fill them from the inventory (as Java does). */
  private pickOffer(i: number): void {
    const m = this.merchant, o = m?.offers()[i]; if (!m || !o) return;
    this.sel = i; const inv = this.host.inv;
    for (let k = 0; k < 2; k++) { const s = this.pay[k]; if (s) { const left = insert(inv, s, 0, 36); this.pay[k] = left ? { ...s, n: left } : null; } }
    const need: [Stack, number][] = [[{ ...o.buy, n: m.price(o) }, 0], ...(o.buy2 ? [[o.buy2, 1] as [Stack, number]] : [])];
    for (const [want, slot] of need) {
      if (this.pay[slot]) continue;
      let got = 0;
      for (let k = 0; k < 36 && got < maxStack(want.id); k++) { const s = inv[k]; if (!s || s.id !== want.id || s.e || s.name) continue; const take = Math.min(s.n, maxStack(want.id) - got); s.n -= take; got += take; if (!s.n) inv[k] = null; }
      if (got) this.pay[slot] = { id: want.id, n: got };
    }
    this.host.sound('click');
  }
  /** Which offer the payment slots currently satisfy (the selected one first). */
  private tradeReady(): Offer | null {
    const m = this.merchant; if (!m) return null;
    const ok = (o: Offer): boolean => o.uses < o.max && m.covers(this.pay[0], o.buy.id, m.price(o)) && (!o.buy2 || m.covers(this.pay[1], o.buy2.id, o.buy2.n));
    const list = m.offers(), sel = list[this.sel];
    if (sel && ok(sel)) return sel;
    return this.sel < 0 ? list.find(ok) ?? null : null;
  }
  private takeTrade(shift: boolean): void {
    const m = this.merchant; if (!m) return;
    for (let guard = 0; guard < 64; guard++) {
      const o = this.tradeReady(); if (!o) break;
      const out = clone(o.sell)!;
      if (shift) { const probe = this.host.inv.map((x) => (x ? { ...x } : null)); if (insert(probe, out, 0, 36, true) > 0) break; insert(this.host.inv, out, 0, 36, true); }
      else if (!this.cursor) this.cursor = out;
      else if (same(this.cursor, out) && this.cursor.n + out.n <= maxStack(out.id)) this.cursor.n += out.n;
      else break;
      this.pay[0]!.n -= m.price(o); if (this.pay[0]!.n <= 0) this.pay[0] = null;
      if (o.buy2) { this.pay[1]!.n -= o.buy2.n; if (this.pay[1]!.n <= 0) this.pay[1] = null; }
      m.done(o); this.host.sound('click');
      if (!shift) break;
    }
    this.build();
  }
  /** The anvil text box shows the item's name; leaving it unchanged means "no rename". */
  private nameArg(): string | undefined {
    const left = this.anv[0]; if (!left) return undefined;
    const v = this.anvName.trim();
    if (!v || v === itemName(left.id)) return left.name ? '' : undefined;
    return v;
  }
  /** Smelting XP is paid out when anything is taken from the furnace output. */
  private furnaceXp(before: number): void {
    const f = this.furnace; if (!f || (f.slots[2]?.n ?? 0) >= before || !f.xp) return;
    const whole = Math.floor(f.xp), frac = f.xp - whole, pts = whole + (Math.random() < frac ? 1 : 0);
    f.xp = 0; if (pts) this.host.awardXp?.(pts);
  }

  // ── Rendering ──────────────────────────────────────────────────────────────────────────────────
  refresh(): void {
    if (!this.open) return;
    if (this.open === 'inventory' || this.open === 'crafting') this.result[0] = craftResult(this.grid, this.gridSize);
    if (this.open === 'enchanting') this.refreshTable();
    if (this.open === 'anvil') this.refreshAnvil();
    if (this.open === 'trade') { const o = this.tradeReady(); this.tradeOut[0] = o ? clone(o.sell) : null; }
    if (this.open === 'grindstone') { const g = grind(this.grindIn[0], this.grindIn[1], durabilityOf, () => 0); this.grindOut[0] = g.out; this.panel.querySelector('.grind-arrow')?.classList.toggle('bad', !g.out && !!(this.grindIn[0] || this.grindIn[1])); }
    for (const r of this.refs) { const html = slotHtml(r.arr[r.i]); if (r.el && r.el.dataset.h !== html) { r.el.innerHTML = html; r.el.dataset.h = html; } }
    const doll = this.panel.querySelector<HTMLCanvasElement>('.doll canvas'); if (doll) drawDoll(doll, this.host.inv);
    this.cursorEl.innerHTML = slotHtml(this.cursor);
    if (this.bookable) this.book.render();
    this.place();
    this.host.changed();
  }
  /** The recipe book asked for a recipe: put the grid back, then lay out its ingredients (`max`: a full stack's worth). */
  private fillRecipe(e: Entry, max: boolean): void {
    if (e.kind !== 'craft') return;
    const inv = this.host.inv;
    this.grid.forEach((s, i) => { if (!s) return; this.grid[i] = null; const left = insert(inv, s, 0, 36); if (left) this.host.drop({ ...s, n: left }); });
    const have = countItems(inv.slice(0, 36)), times = max ? maxTimes(e.wants, have) : 1;
    const { picks, missing } = plan(e.wants, have, times);
    if (!times || missing.size) return;
    const size = this.gridSize, cells: number[] = [];
    if (e.r.rows) e.r.rows.forEach((row, y) => row.forEach((w, x) => { if (w) cells.push(y * size + x); }));
    else e.r.any!.forEach((_, i) => cells.push(i));
    picks.forEach((id, k) => {
      // Take from the main inventory before the hotbar.
      let need = times;
      for (let i = 35; i >= 0 && need > 0; i--) { const s = inv[i]; if (!s || s.id !== id || s.e || s.d || s.name) continue; const t = Math.min(need, s.n); s.n -= t; need -= t; if (!s.n) inv[i] = null; }
      this.grid[cells[k]] = { id, n: times };
    });
  }
  private refreshTable(): void {
    const item = this.ench[0], xp = this.host.xp?.() ?? { level: 0, seed: 0 }, creative = this.host.creative, lapis = this.ench[1]?.n ?? 0;
    const ok = !!item && !item.e && item.n === 1 && enchantability(item.id) > 0;
    this.offers = ok ? tableOffers(xp.seed, this.shelves, item!.id) : [];
    this.panel.querySelector('.ench-book')?.classList.toggle('open', !!item);
    this.panel.querySelectorAll<HTMLElement>('.ench-opt').forEach((el, o) => {
      const offer = this.offers[o], has = !!offer?.cost, afford = has && (creative || (xp.level >= offer.cost && lapis >= o + 1));
      el.className = `ench-opt${has ? '' : ' empty'}${has && !afford ? ' locked' : ''}`;
      el.querySelector('.glyphs')!.textContent = has ? glyphs(xp.seed + o * 31 + item!.id.length) : '';
      el.querySelector('.cost')!.textContent = has ? String(offer.cost) : '';
      const n = el.querySelector<HTMLElement>('.lapis-n')!; n.textContent = has ? String(o + 1) : ''; n.classList.toggle('dim', has && !afford);
    });
  }
  private refreshAnvil(): void {
    const left = this.anv[0], field = this.panel.querySelector<HTMLInputElement>('.anv-name');
    const key = left ? `${left.id}|${left.name ?? ''}` : '';
    if (field) {
      if (key !== this.anvKey) { this.anvKey = key; this.anvName = left ? (left.name ?? itemName(left.id)) : ''; field.value = this.anvName; }
      field.disabled = !left;
    }
    const res = anvil(left, this.anv[1], this.nameArg(), this.host.creative, durabilityOf);
    this.anvOut[0] = res.out; this.anvCost = res.cost; this.anvTooExpensive = res.tooExpensive;
    const label = this.panel.querySelector<HTMLElement>('.anv-cost')!, afford = this.host.creative || this.level() >= res.cost;
    label.textContent = res.tooExpensive ? 'Too Expensive!' : res.out && res.cost ? `Enchantment Cost: ${res.cost}` : '';
    label.className = `anv-cost${res.tooExpensive || !afford ? ' bad' : ''}`;
    label.hidden = !label.textContent;
    this.panel.querySelector('.anv-arrow')?.classList.toggle('bad', !!left && !!this.anv[1] && !res.out);
  }
  /** Called every tick while open (furnace progress). */
  tick(): void {
    if (this.open !== 'furnace' || !this.furnace) return;
    const f = this.furnace, flame = this.panel.querySelector<HTMLElement>('.flame i'), arrow = this.panel.querySelector<HTMLElement>('.arrow i');
    if (flame) flame.style.height = `${f.burnMax ? Math.ceil((f.burn / f.burnMax) * 13) * 100 / 13 : 0}%`;
    if (arrow) arrow.style.width = `${Math.floor((f.cook / 200) * 22) * 100 / 22}%`;
    for (const r of this.refs) if (r.arr === f.slots) { const html = slotHtml(r.arr[r.i]); if (r.el && r.el.dataset.h !== html) { r.el.innerHTML = html; r.el.dataset.h = html; } }
  }
  private place(): void {
    this.cursorEl.style.transform = `translate(${this.mx}px, ${this.my}px)`;
    this.cursorEl.style.display = this.cursor ? '' : 'none';
    const s = this.hover ? this.hover.arr[this.hover.i] : null;
    let html = '';
    const bookTip = this.cursor ? '' : this.book.tip(esc);
    if (s && !this.cursor) html = tooltipHtml(s);
    else if (bookTip) html = bookTip;
    else if (this.hoverTrade >= 0 && !this.cursor && this.merchant) { const o = this.merchant.offers()[this.hoverTrade]; if (o) html = tooltipHtml(o.sell) + (o.uses >= o.max ? '<small class="bad">Out of stock — the villager restocks at work</small>' : ''); }
    else if (this.hoverOffer >= 0 && !this.cursor) {
      const offer = this.offers[this.hoverOffer], o = this.hoverOffer;
      if (offer?.cost && offer.clue) {
        const lvl = this.level(), creative = this.host.creative, lapis = this.ench[1]?.n ?? 0;
        html = `<span class="clue">${esc(enchantLabel(offer.clue, offer.clueLevel))} . . . ?</span>`;
        if (!creative && lvl < offer.cost) html += `<small class="bad">Level Requirement: ${offer.cost}</small>`;
        else if (!creative) html += `<small class="${lapis < o + 1 ? 'bad' : ''}">${o + 1} Lapis Lazuli</small><small>${o + 1} Enchantment Level${o ? 's' : ''}</small>`;
      }
    }
    if (html) {
      this.tip.innerHTML = html; this.tip.hidden = false;
      this.tip.style.transform = `translate(${Math.min(innerWidth - this.tip.offsetWidth - 8, this.mx + 14)}px, ${Math.max(4, this.my - 30)}px)`;
    } else this.tip.hidden = true;
  }
}

/** Item tooltip: rarity-coloured name (italic if renamed), enchantments (curses in red), stats. */
export function tooltipHtml(s: Stack): string {
  const def = items[s.id];
  let html = `<span class="r-${rarity(s)}${s.name ? ' named' : ''}">${esc(stackName(s))}</span>`;
  for (const [id, l] of Object.entries(s.e ?? {})) html += `<small class="${ENCHANTS[id]?.curse ? 'curse' : ''}">${esc(enchantLabel(id, l))}</small>`;
  if (s.ch) for (let i = 0; i < s.ch; i++) html += `<small>Projectile: [Arrow]</small>`;
  // Mob buckets name what's inside (tropical fish pattern, axolotl colour, a baby).
  if (s.mob?.variant && (s.id === 'tropical_fish_bucket' || s.id === 'axolotl_bucket')) html += `<small class="dim">${esc(s.mob.variant.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' '))}</small>`;
  if (s.mob?.grow && s.mob.grow < 0 && s.id === 'axolotl_bucket') html += `<small class="dim">Baby</small>`;
  if (def?.tool && def.tool.damage > 1) html += `<small>${def.tool.damage} Attack Damage</small>`;
  if (durabilityOf(s.id)) html += `<small>Durability: ${durabilityOf(s.id) - (s.d ?? 0)} / ${durabilityOf(s.id)}</small>`;
  if (def?.armor) html += `<small>+${def.armor.points} Armor${def.armor.toughness ? ` · +${def.armor.toughness} Toughness` : ''}</small>`;
  if (def?.food) html += `<small>Restores ${def.food.hunger / 2} hunger</small>`;
  return html;
}

/** The little paper-doll in the inventory: front view of the player skin. */
function drawDoll(c: HTMLCanvasElement, inv: Slot[] = []): void {
  const g = c.getContext('2d')!, px = (x: number, y: number, w: number, h: number, col: string): void => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  px(4, 0, 8, 8, '#c68e6f'); px(4, 0, 8, 3, '#4a3020'); px(4, 3, 1, 2, '#4a3020'); px(11, 3, 1, 2, '#4a3020');
  px(5, 4, 2, 1, '#ffffff'); px(9, 4, 2, 1, '#ffffff'); px(6, 4, 1, 1, '#3a5fc8'); px(9, 4, 1, 1, '#3a5fc8'); px(7, 5, 2, 1, '#a8705a'); px(6, 6, 4, 1, '#7a4a3a');
  px(4, 8, 8, 12, '#3f9a8f'); px(4, 8, 8, 1, '#56b5a9'); px(7, 8, 2, 2, '#c68e6f');
  px(0, 8, 4, 12, '#c68e6f'); px(12, 8, 4, 12, '#c68e6f'); px(0, 8, 4, 4, '#3f9a8f'); px(12, 8, 4, 4, '#3f9a8f');
  px(4, 20, 8, 12, '#3d4aa8'); px(8, 20, 1, 12, '#33408f'); px(4, 30, 8, 2, '#5a5a5a');
  for (let i = 36; i < 40; i++) {
    const a = inv[i] && items[inv[i]!.id]?.armor; if (!a) continue; const color = `#${a.color.toString(16).padStart(6, '0')}`;
    if (i === 39) { px(4, 0, 8, 3, color); px(4, 3, 1, 4, color); px(11, 3, 1, 4, color); }
    if (i === 38) { px(4, 8, 8, 11, color); px(0, 8, 4, 5, color); px(12, 8, 4, 5, color); px(7, 8, 2, 2, '#495659'); }
    if (i === 37) { px(4, 20, 8, 3, color); px(4, 23, 4, 5, color); px(8, 23, 4, 5, color); }
    if (i === 36) { px(4, 27, 4, 5, color); px(8, 27, 4, 5, color); }
    if (inv[i]?.e) { const [x, y, w, h] = ({ 39: [4, 0, 8, 8], 38: [0, 8, 16, 12], 37: [4, 20, 8, 8], 36: [4, 27, 8, 5] } as Record<number, number[]>)[i]; g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(160,90,255,0.3)'; g.fillRect(x, y, w, h); g.globalCompositeOperation = 'source-over'; }
  }
}
