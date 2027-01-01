// What stands on the maps: npx tsx tools/crumple-places-test.ts [map]
// Every prop has a model, nothing solid stands on a road, buildings do not run into each other,
// levelled plots are level, and the same map comes out twice.
import { MAPS } from '../client/src/crumple/world/maps';
import { buildMap, near } from '../client/src/crumple/world/mapgen';
import { LOOSE, SOLID } from '../client/src/crumple/world/kit';
import { MODELS } from '../client/src/crumple/render/models';

for (const def of MAPS.filter((m) => !process.argv[2] || m.id === process.argv[2])) {
  const bad: string[] = [];
  const m = buildMap(def),
    again = buildMap(def);
  const kinds = new Map<string, number>();
  for (const t of [...m.things, ...m.knocks]) kinds.set(t.kind, (kinds.get(t.kind) ?? 0) + 1);
  for (const k of kinds.keys()) if (!MODELS[k]) bad.push(`no model for "${k}"`);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(m.things, again.things) || !same(m.houses, again.houses) || !same(m.knocks, again.knocks) || !same(m.trees.slice(0, 5000), again.trees.slice(0, 5000)) || m.statics.boxes.length !== again.statics.boxes.length) bad.push('two builds differ');
  // Solid boxes low enough to hit, standing on a carriageway.
  const seen = new Map<string, string[]>();
  for (const b of m.statics.boxes) {
    if (['deck', 'rail', 'barrier', 'bump', 'ramp', 'tires', 'plastic'].includes(b.kind)) continue;
    for (let ri = 0; ri < m.roads.length; ri++) {
      const r = m.roads[ri]!;
      if (r.def.kind === 'rail' && ['loco', 'boxcar', 'hopper', 'tankcar', 'flatcar', 'portal'].includes(b.kind)) continue;
      if (!near(r, b.cx, b.cz, r.halfW + Math.max(b.hx, b.hz))) continue;
      for (let i = 0; i < r.n; i++) {
        const low = b.cy - b.hy,
          high = b.cy + b.hy;
        if (high < r.y[i]! + 0.2 || low > r.y[i]! + 4) continue;
        const dx = b.cx - r.x[i]!,
          dz = b.cz - r.z[i]!;
        if (dx * dx + dz * dz > (r.halfW + 40) ** 2) continue;
        // Any point across this slice of the road inside the box?
        let hit = false;
        for (let lat = -r.halfW + 0.45; lat <= r.halfW - 0.45; lat += 0.8) {
          const px = r.x[i]! - r.tz[i]! * lat - b.cx,
            pz = r.z[i]! + r.tx[i]! * lat - b.cz;
          // Thin things (poles) must not slip between the points looked at.
          if (Math.abs(px * b.ax[0] + pz * b.ax[2]) < Math.max(b.hx, 0.45) && Math.abs(px * b.az[0] + pz * b.az[2]) < Math.max(b.hz, 1.05)) hit = true;
        }
        // Cars at the kerb of a street are meant to be there.
        if (!hit || (b.kind === 'car' && Math.abs(-dx * r.tz[i]! + dz * r.tx[i]!) > r.halfW - 1.6)) continue;
        const k = `${b.kind} on road ${ri}`;
        seen.set(k, [...(seen.get(k) ?? []), `(${b.cx.toFixed(0)},${b.cz.toFixed(0)})`]);
        break;
      }
    }
  }
  for (const [k, l] of seen) bad.push(`${l.length} × ${k}: ${l.slice(0, 12).join(' ')}`);
  // Buildings into each other (floor plans, shrunk a little).
  const H = m.houses.filter((h) => h.style !== 'canopy');
  const pts = (h: (typeof H)[number]) => [-0.5, 0, 0.5].flatMap((a) => [-0.5, 0, 0.5].map((b) => [h.x + a * (h.w - 1.2) * Math.cos(h.yaw) + b * (h.d - 1.2) * Math.sin(h.yaw), h.z - a * (h.w - 1.2) * Math.sin(h.yaw) + b * (h.d - 1.2) * Math.cos(h.yaw)]));
  let clash = 0;
  for (let i = 0; i < H.length; i++)
    for (let j = 0; j < H.length; j++) {
      const a = H[i]!,
        b = H[j]!;
      if (i === j || Math.hypot(a.x - b.x, a.z - b.z) > (a.w + a.d + b.w + b.d) / 2) continue;
      if (pts(a).some(([x, z]) => Math.abs((x! - b.x) * Math.cos(b.yaw) - (z! - b.z) * Math.sin(b.yaw)) < b.w / 2 && Math.abs((x! - b.x) * Math.sin(b.yaw) + (z! - b.z) * Math.cos(b.yaw)) < b.d / 2) && clash++ < 8) bad.push(`${a.style} (${a.x.toFixed(0)},${a.z.toFixed(0)}) in ${b.style} (${b.x.toFixed(0)},${b.z.toFixed(0)})`);
    }
  // Roads that stop just short of another one, or meet it at another height.
  m.roads.forEach((r, ri) => {
    if (r.closed) return;
    for (const e of [0, r.n - 1]) {
      let d = 1e9,
        dy = 0,
        to = -1;
      m.roads.forEach((o, oi) => {
        if (oi === ri || (o.def.kind === 'rail') !== (r.def.kind === 'rail')) return;
        for (let j = 0; j < o.n; j++) {
          const q = Math.hypot(o.x[j]! - r.x[e]!, o.z[j]! - r.z[e]!) - o.halfW;
          if (q < d && Math.abs(o.y[j]! - r.y[e]!) < 9) {
            d = q;
            dy = o.y[j]! - r.y[e]!;
            to = oi;
          }
        }
      });
      // Meeting it somewhere else is as good.
      const met = to >= 0 && m.roads[to]!.x.some((x, j) => near(r, x, m.roads[to]!.z[j]!, 5));
      if (d > r.halfW + 0.3 && d < 32 && !met) bad.push(`road ${ri} (${r.def.kind}) stops ${d.toFixed(1)} m short of road ${to} at ${r.x[e]!.toFixed(0)},${r.z[e]!.toFixed(0)}, ${dy.toFixed(1)} m apart in height`);
      else if (d <= r.halfW + 0.3 && Math.abs(dy) > 0.9) bad.push(`road ${ri} (${r.def.kind}) meets road ${to} ${dy.toFixed(1)} m too low or high at ${r.x[e]!.toFixed(0)},${r.z[e]!.toFixed(0)}`);
    }
  });
  // Buildings that hang over a slope.
  for (const h of H) {
    let hi = -1e9;
    for (const [x, z] of pts(h)) hi = Math.max(hi, m.hf.height(x!, z!));
    if (hi - h.y > 5.5) bad.push(`${h.style} (${h.x.toFixed(0)},${h.z.toFixed(0)}) buried ${(hi - h.y).toFixed(1)} m on its uphill side`);
  }
  const under = m.things.filter((t) => t.y < m.hf.water - 3 && !['yacht', 'boat', 'trawler'].includes(t.kind));
  if (under.length) bad.push(`${under.length} things under water: ${[...new Set(under.map((t) => t.kind))].join(' ')}`);
  const plain = [...kinds.keys()].filter((k) => !SOLID[k] && !LOOSE[k]);
  console.log(`${bad.length ? 'BAD ' : 'ok  '} ${def.id}: ${m.houses.length} buildings, ${m.things.length} props + ${m.knocks.length} loose of ${kinds.size} kinds, ${m.yards.length} yards, ${m.parked.length} parked cars, ${m.trees.length} trees, ${m.statics.boxes.length} colliders, ${(m.roads.reduce((s, r) => s + r.s[r.n - 1]!, 0) / 1000).toFixed(1)} km of road; for show only: ${plain.join(' ') || 'none'}`);
  for (const b of bad) console.log('     ', b);
  if (bad.length) process.exitCode = 1;
}
