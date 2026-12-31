// A car behind a tree must stay visible: node tools/cz-shots.mjs "autostart=1&map=proving&car=aurelia&traffic=0" cz-scn-tree.mjs
export default async ({ ev, shot, waitFor, sleep }) => {
  await waitFor(() => window.__cz?.playing, 90000);
  for (const kind of [0, 1]) {
    const at = await ev((kind) => {
      const g = window.__cz, v = g.player.v;
      const far = (t) => Math.min(...g.map.trees.filter((q) => q !== t).map((q) => Math.hypot(q.x - t.x, q.z - t.z)));
      const t = g.map.trees.filter((q) => q.kind === kind).slice(0, 400).find((q) => far(q) > 9);
      const x = t.x, z = t.z - 3.4;
      v.repair(); v.place(x, g.map.hf.height(x, z) + 0.1, z, 0);
      const c = g.seats[0].cam; c.mode = 0; c.cut(0);
      return [x, z];
    }, kind);
    await sleep(1800);
    await shot(`tree-${kind}`);
    console.log(at.map((q) => q.toFixed(0)).join(', '), JSON.stringify(await ev(() => +window.__cz.frameMs.toFixed(1))), 'ms a frame');
  }
};
