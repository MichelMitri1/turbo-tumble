// Walks the menus as a player would: STEPS=menu,free,race,trial,split node tools/cz-shots.mjs "x=1" cz-scn-flow.mjs
export default async ({ page, ev, shot, waitFor, sleep }) => {
  const steps = (process.env.STEPS ?? 'menu,free,race').split(',');
  const click = async (sel) => { const ok = await ev((s) => { const e = document.querySelector(s); e?.click(); return !!e; }, sel); if (!ok) console.log('missing', sel); await sleep(250); };
  const key = async (k, ms = 60) => { await page.keyboard.down(k); await sleep(ms); await page.keyboard.up(k); await sleep(80); };
  const state = () => ev(() => { const g = window.__cz; const v = g.player?.v; return { open: g.screens.open, playing: g.playing, paused: g.paused, mode: g.mode, kmh: v ? +(v.speed * 3.6).toFixed(0) : null, kJ: v ? +(v.damage / 1000).toFixed(1) : null, phase: g.race?.phase, t: g.race ? +g.race.time.toFixed(1) : null, calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles, ms: +g.frameMs.toFixed(1), phys: g.physics ? +g.physics.stepMs.toFixed(2) : null }; });
  const log = async (n) => console.log(n, JSON.stringify(await state()));
  const S = {
    menu: async () => {
      await waitFor(() => window.__cz?.screens.open === 'menu' && window.__cz.showroom.ready !== false, 20000);
      await sleep(2500);
      await shot('menu-free');
      for (const m of ['race', 'trial', 'split', 'online']) { await click(`[data-act="mode"][data-arg="${m}"]`); await sleep(500); await shot(`menu-${m}`); }
      await click('[data-act="settings"]'); await shot('settings');
      await click('[data-act="done"]');
    },
    free: async () => {
      await page.goto('http://localhost:5199/crumple-zone/?autostart=1&map=meridian&car=aurelia&traffic=4', { waitUntil: 'domcontentloaded' });
      await waitFor(() => window.__cz?.playing, 60000);
      await page.keyboard.down('w'); await sleep(4000); await page.keyboard.up('w');
      await log('free'); await shot('free-drive');
      await key('F3'); await sleep(200); await shot('free-debug'); await key('F3');
      await key('b'); await sleep(200); await shot('free-beams'); await key('b');
      await key('p'); await key('l'); await key('u'); await key('BracketLeft'); await key('m'); await sleep(200); await log('keys'); await shot('free-keys');
      await key('BracketRight'); await key('m');
      await key('Escape'); await sleep(300); await log('pause'); await shot('free-pause');
      await click('[data-act="do"][data-arg="car:vantor"]'); await sleep(300); await shot('free-swapped');
      await click('[data-act="resume"]'); await sleep(500); await log('resumed'); await shot('free-vantor');
    },
    race: async () => {
      await page.goto('http://localhost:5199/crumple-zone/?autostart=1&mode=race&circuit=handling&laps=1&rivals=5&autodrive=1', { waitUntil: 'domcontentloaded' });
      await waitFor(() => window.__cz?.playing, 60000);
      await sleep(1500); await shot('race-grid'); await log('grid');
      await sleep(6000); await shot('race-start'); await log('start');
      await sleep(15000); await shot('race-mid'); await log('mid');
      await waitFor(() => window.__cz.screens.open === 'results', 90000); await sleep(600);
      await shot('race-results'); await log('results');
      await click('[data-act="restart"]'); await waitFor(() => window.__cz.playing && window.__cz.race?.phase === 'countdown', 30000); await sleep(500); await log('restarted');
      await key('Escape'); await sleep(200); await shot('race-pause');
      await click('[data-act="quit"]'); await sleep(800); await log('quit'); await shot('race-quit');
    },
    split: async () => {
      await page.goto('http://localhost:5199/crumple-zone/?mode=split', { waitUntil: 'domcontentloaded' });
      await sleep(1500);
      await ev(() => { const g = window.__cz; g.screens.seats[0] = 'keys'; g.screens.seats[1] = 'pad0'; g.settings.rivals = 2; g.start('split'); });
      await waitFor(() => window.__cz?.playing, 60000);
      await sleep(7000); await shot('split'); await log('split');
    },
    trial: async () => {
      await page.goto('http://localhost:5199/crumple-zone/?autostart=1&mode=trial&circuit=mesa&autodrive=1&car=ridgeback', { waitUntil: 'domcontentloaded' });
      await waitFor(() => window.__cz?.playing, 60000);
      await sleep(20000); await shot('trial'); await log('trial');
    },
  };
  for (const s of steps) await S[s]();
};
