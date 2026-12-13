// Recipe book: SCRIPT=bh-scn-book.mjs node tools/bh-shots.mjs 'auto=1&r=2'
export default async ({ page, shot, sleep }) => {
  await page.waitForFunction(() => window.__bh);
  await page.evaluate(() => { try { localStorage.removeItem('blockhollow-book'); } catch { /* */ } window.__bh.start('book-regression', 'survival'); });
  await page.waitForFunction(() => window.__bh.state === 'playing');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const h = window.__bh, inv = h.player.inv; h.unpause(); inv.fill(null);
    inv[0] = { id: 'iron_pickaxe', n: 1, d: 30 }; inv[9] = { id: 'oak_log', n: 3 }; inv[10] = { id: 'birch_planks', n: 7 }; inv[11] = { id: 'cobblestone', n: 20 }; inv[12] = { id: 'iron_ingot', n: 5 };
    h.screens.show('inventory');
  });
  const book = () => page.evaluate(() => {
    const q = (s) => [...document.querySelectorAll(s)];
    return { open: !!document.querySelector('.panel.book'), ok: q('.rb.ok').length, missing: q('.rb.missing').length, table: q('.rb.table').length, pages: document.querySelector('.book-pages')?.textContent, note: document.querySelector('.book-note')?.textContent };
  });
  const r = { closed: await book() };
  await page.click('.book-btn'); await sleep(200); r.opened = await book();
  await page.click('.book-filter'); await sleep(200); r.canMake = await book();
  await shot('book-inventory');
  // Pick recipes by output through the book's own list.
  const clickRecipe = (id, shift) => page.evaluate(({ id, shift }) => {
    const s = window.__bh.screens, b = s.book, i = b.shown.findIndex((x) => x.e.out.id === id && x.s === 'ok');
    if (i < 0) return `no ${id}`;
    b.page = Math.floor(i / 28); b.render();
    const el = document.querySelector(`.rb[data-e="${i}"]`);
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, shiftKey: shift, button: 0 }));
    return s.grid.map((x) => (x ? `${x.id}×${x.n}` : '-')).join(' ') + ` | result ${s.result[0]?.id}×${s.result[0]?.n}`;
  }, { id, shift });
  r.stick = await clickRecipe('stick', false);
  r.stickMax = await clickRecipe('stick', true);
  r.table = await clickRecipe('crafting_table', false);
  r.invAfter = await page.evaluate(() => window.__bh.player.inv.slice(0, 36).filter(Boolean).map((x) => `${x.id}×${x.n}`).join(', '));
  // The crafting table: 3×3 recipes become makeable (furnace from 8 cobblestone).
  await page.evaluate(() => { const s = window.__bh.screens; s.close(); s.show('crafting'); });
  await sleep(200); r.crafting = await book();
  r.furnace = await clickRecipe('furnace', false);
  await page.click('.book-filter'); await sleep(100);
  await page.evaluate(() => { const s = window.__bh.screens.book; const i = s.shown.findIndex((x) => x.e.out.id === 'iron_door'); s.page = Math.floor(i / 28); s.render(); document.querySelector(`.rb[data-e="${i}"]`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); });
  await sleep(100); r.ironDoorNote = (await book()).note;
  // Search + smelting tab.
  await page.type('.book-search', 'plate'); await sleep(150); r.searchPlate = await book();
  await page.evaluate(() => { const i = document.querySelector('.book-search'); i.value = ''; i.dispatchEvent(new Event('input')); });
  await page.click('.book-tab[data-tab="smelt"]'); await sleep(150); r.smelt = await book();
  await page.hover('.rb'); await sleep(100); r.tip = await page.evaluate(() => document.querySelector('.bh-tip')?.textContent);
  await shot('book-crafting');
  console.log(JSON.stringify(r, null, 1));
};
