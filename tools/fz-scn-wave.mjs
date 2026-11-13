export default async ({ ev }) => {
  console.log(await ev(async () => {
    const { E } = await import('/src/fizz/elements.ts');
    const a = window.__fz; a.paused = true; const s = a.sim; s.clear();
    for (let x = 0; x < s.nx; x++) for (let y = s.ny - 6; y < s.ny; y++) s.create(s.at(x, y, 0), E.STONE);
    s.paint(200, 226, 0, 9, true, E.C4);
    for (let i = 0; i < s.type.length; i++) if (s.type[i] === E.C4) s.temp[i] = 2000;
    const probes = [10, 20, 40, 60, 80, 120].map((d) => [d, s.air.cell(200 - d, 220, 0)]);
    const mx = probes.map(() => 0);
    for (let f = 0; f < 300; f++) { s.step(); probes.forEach(([, c], k) => (mx[k] = Math.max(mx[k], s.air.p[c]))); }
    return probes.map(([d], k) => `d=${d}: ${mx[k].toFixed(1)}`).join('  ');
  }));
};
