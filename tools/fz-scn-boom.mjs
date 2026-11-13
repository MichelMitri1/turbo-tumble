export default async ({ ev, shot, sleep }) => {
  await ev(async () => {
    const { E } = await import('/src/fizz/elements.ts');
    const a = window.__fz, s = a.sim; s.clear();
    for (let x = 0; x < s.nx; x++) for (let y = s.ny - 6; y < s.ny; y++) s.create(s.at(x, y, 0), E.STONE);
    for (let x = 120; x <= 280; x++) for (let y = 130; y < s.ny - 6; y++) if (x === 120 || x === 280 || y === 130) s.create(s.at(x, y, 0), E.GLASS);
    s.paint(200, 226, 0, 9, true, E.C4);
    s.paint(320, 200, 0, 12, true, E.WATER);
    for (let x = 200; x < 340; x++) s.create(s.at(x, 235, 0), E.WIRE);
    s.paint(339, 235, 0, 0, true, 246); // spark tool
  });
  const c4 = () => ev(async () => { const { E } = await import('/src/fizz/elements.ts'); const s = window.__fz.sim; let n = 0; for (let i = 0; i < s.type.length; i++) if (s.type[i] === E.C4) n++; return n; });
  const t0 = Date.now(); while ((await c4()) > 200 && Date.now() - t0 < 8000) await sleep(30);
  console.log('detonated after', Date.now() - t0, 'ms');
  await sleep(80); await shot('boom-normal');
  await ev(() => { window.__fz.view = 2; }); await sleep(60); await shot('boom-pressure');
  await ev(() => { window.__fz.view = 1; }); await sleep(300); await shot('boom-heat');
  await ev(() => { window.__fz.view = 0; }); await sleep(2000); await shot('boom-after');
};
