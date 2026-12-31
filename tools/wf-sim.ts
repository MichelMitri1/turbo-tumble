/** Windfall: plays whole 100-bot matches without a browser. Usage: tsx tools/wf-sim.ts [matches] [first seed] [people to a side] */
import { Game } from '../client/src/windfall/sim/game';
const n = Number(process.argv[2] ?? 3), first = Number(process.argv[3] ?? 1000), size = Number(process.argv[4] ?? 1);
for (let m = 0; m < n; m++) {
  const g = new Game(first + m * 77, [], size);
  const how: Record<string, number> = {};
  const curve: string[] = [];
  const far: number[] = [];
  let slits = 0, doors = 0, builds = 0, hits = 0, worst = 0, chests = 0, bad = 0;
  const also: Record<string, number> = {}, tally = (k: string) => { also[k] = (also[k] ?? 0) + 1; };
  let driven = 0, pace = 0;
  const t0 = performance.now();
  while (!g.over && g.time < 1200) {
    const a = performance.now();
    g.step();
    worst = Math.max(worst, performance.now() - a);
    for (const e of g.events) {
      if (e.e === 'out') how[e.how] = (how[e.how] ?? 0) + 1;
      if (e.e === 'build') builds++;
      if (e.e === 'cut') slits++;
      if (e.e === 'door') doors++;
      if (e.e === 'hit') hits++;
      if (e.e === 'chest') chests++;
      if (e.e === 'set') tally(`set${e.g.kind}`);
      if (e.e === 'spring') tally(`spring${e.k}`);
      if (e.e === 'ride') tally(e.seat === 0 ? 'drive' : e.seat > 0 ? 'hop' : 'off');
      if (e.e === 'wreck' || e.e === 'ram' || e.e === 'emote' || e.e === 'honk' || e.e === 'down' || e.e === 'up') tally(e.e);
      if (e.e === 'help' && e.who >= 0) tally('help');
    }
    g.events = [];
    for (const r of g.world.rides) if (r.seats[0]! >= 0) { driven++; pace += Math.hypot(r.vx, r.vz); }
    for (const p of g.players) if (!Number.isFinite(p.x + p.y + p.z) || p.y < -20) bad++;
    if (size > 1 && g.tick % 150 === 0 && g.time > 90) for (let t = 0; t < 100 / size; t++) { const s = g.players.slice(t * size, t * size + size).filter((p) => p.mode === 'ground'); if (s.length > 1) far.push(Math.hypot(s[0]!.x - s[1]!.x, s[0]!.z - s[1]!.z)); }
    if (g.tick % 1800 === 0) curve.push(`${g.time / 60}m:${g.alive}`);
  }
  const ms = performance.now() - t0;
  const top = [...g.players].sort((a, b) => b.kills - a.kills)[0]!;
  console.log(`match ${m}: over=${g.over} at ${(g.time / 60).toFixed(1)}m winner=${g.players[g.winner]?.name} (${g.players[g.winner]?.kills} kills) top=${top.kills}`);
  console.log('  also', JSON.stringify(also), `minutes driven=${(driven / 1800).toFixed(1)} mean ${(pace / Math.max(1, driven)).toFixed(1)} m/s`);
  console.log('  alive', curve.join(' '), '\n  causes', JSON.stringify(how), `hits=${hits} builds=${builds} recuts=${slits} doors=${doors} chests=${chests} bad=${bad} avgTick=${(ms / g.tick).toFixed(2)}ms worst=${worst.toFixed(1)}ms stage=${g.squall.stage}${size > 1 ? ` squad apart (median) ${far.sort((a, b) => a - b)[far.length >> 1]?.toFixed(0)} m` : ''}`);
}
