/** Everything that goes in the hand, in the light of the place; a thrown grenade in the air and after. */
export default async ({ shot, ev, waitFor }) => {
  await waitFor(() => window.__bw?.phase === 'menu', 60000); await ev(async () => { const b = window.__bw; await b.start(); b.manual = true; });
  for (const [i, n] of [[1, 'pistol'], [2, 'heavy'], [3, 'shotgun'], [4, 'rifle'], [5, 'long'], [6, 'knife'], [7, 'grenade'], [8, 'aid']]) { await ev((i) => { const b = window.__bw; b.select(i); b.advance(1.2); }, i); await shot(n); if (i === 4) { await ev(() => { const b = window.__bw; b.aim = true; b.advance(.6); }); await shot('aimed'); await ev(() => { const b = window.__bw; b.aim = false; b.mags[4] = 3; b.advance(.2); b.press('KeyR'); b.advance(.9); }); await shot('reload'); await ev(() => window.__bw.advance(2)); }
    if (i === 7) { await ev(() => { const b = window.__bw; b.session.player.pitch = -.2; b.session.throwGrenade(b.session.player.eye.clone().add(new b.Vector3(-.4, 0, 0)), new b.Vector3(-1, -.1, 0)); b.advance(.12); }); await shot('air'); await ev(() => window.__bw.advance(2.32)); await shot('blast'); await ev(() => window.__bw.advance(1.5)); await shot('after'); } }
  console.log(JSON.stringify(await ev(() => { const b = window.__bw; return { mags: b.mags, people: b.session.sim.people.map((a) => [a.phase, a.cond.status]) }; })));
};
