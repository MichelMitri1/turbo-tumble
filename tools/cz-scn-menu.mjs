// The menu: free drive and race cards, at a laptop's and a phone's width.
export default async ({ page, ev, shot, waitFor, sleep }) => {
  await page.goto('http://localhost:5199/crumple-zone/', { waitUntil: 'domcontentloaded' });
  await waitFor(() => window.__cz?.screens.open === 'menu', 40000);
  await sleep(1500);
  const press = (t) => ev((t) => { const b = [...document.querySelectorAll('button')].find((q) => q.textContent.trim().startsWith(t)); b?.click(); return !!b; }, t);
  await shot('menu-free');
  console.log(await press('Circuit race'), await ev(() => [...document.querySelectorAll('.modes button')].map((b) => b.textContent).join('|')));
  await sleep(500);
  await shot('menu-race');
  console.log(JSON.stringify(await ev(() => [...document.images].filter((i) => i.complete && !i.naturalWidth).map((i) => i.src))));
  await page.setViewport({ width: 420, height: 860 });
  await sleep(700);
  await shot('menu-phone');
};
