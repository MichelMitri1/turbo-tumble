// Does traffic get along on the public roads? Six cars on each map for half a minute, with nobody in the way.
// MAPS=portcalder,skarvik node tools/cz-shots.mjs "x=1" cz-scn-traffic.mjs
export default async ({ page, shot, ev, waitFor, sleep }) => {
  for (const map of (process.env.MAPS ?? 'proving,pinecrest,redmesa,portcalder,costabrisa,skarvik').split(',')) {
    await page.goto(`http://localhost:5199/crumple-zone/?autostart=1&map=${map}&car=aurelia&traffic=6`, { waitUntil: 'domcontentloaded' });
    if (!(await waitFor(() => window.__cz?.playing, 45000))) { console.log('FAIL', map, 'did not start'); continue; }
    await sleep(3000);
    const look = () => ev(() => window.__cz.traffic.map((t) => ({ id: t.car?.id ?? t.id ?? '', kmh: Math.round(Math.hypot(t.v.vel[0], t.v.vel[2]) * 3.6), kJ: Math.round(t.v.damage / 1000), wrecked: !!t.ai?.wrecked, x: Math.round(t.v.frame.ox), z: Math.round(t.v.frame.oz) })));
    const path = [], seen = [];
    for (let k = 0; k < 9; k++) {
      const c = await look();
      c.forEach((q, i) => { seen[i] ??= []; if (seen[i].length) path[i] = (path[i] ?? 0) + Math.hypot(q.x - seen[i].at(-1).x, q.z - seen[i].at(-1).z); seen[i].push(q); });
      await sleep(3000);
    }
    const end = seen.map((l) => l.at(-1));
    const hurt = end.filter((q) => q.kJ > 5 || q.wrecked).length;
    console.log(`${hurt ? 'LOOK' : 'ok  '} ${map}: ${end.map((q, i) => `${Math.round(path[i] ?? 0)} m ${q.kmh} km/h${q.kJ > 5 ? ` ${q.kJ} kJ at ${q.x} ${q.z}` : ''}`).join(', ')}`);
  }
};
