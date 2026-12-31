/** Hillbreaker still starts and runs after its body modules were split from Bloodwork. */
export default async ({ page, sleep, shot, ev }) => {
  await page.goto('http://localhost:5199/hillbreaker/', { waitUntil: 'domcontentloaded' }); await sleep(6000); await shot('giant-menu');
  const b = await ev(() => [...document.querySelectorAll('button')].map((x) => x.textContent.trim()).slice(0, 12)); console.log('buttons', JSON.stringify(b));
  await ev(() => { const x = [...document.querySelectorAll('button')].find((q) => /play|start|begin|mouse|screen|enter/i.test(q.textContent)); x?.click(); }); await sleep(7000); await shot('giant-play');
};
