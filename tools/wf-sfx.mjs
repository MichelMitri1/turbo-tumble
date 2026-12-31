/**
 * Windfall's own recordings, on top of the hammering and footsteps it shares with Zero Hour (all CC0, freesound.org).
 *
 *   python3 tools/bw-sfx/search.py "axe chop wood@12" …            # in <work dir>: fills db.json
 *   node tools/zh-sfx.mjs fetch|build <work dir> tools/wf-sfx.mjs
 */
export const OUT = 'client/public/assets/windfall/sfx';
export const TITLE = 'Windfall';
export const BANKS = {
  chop: { cuts: [536736, 712103, 421929, 421928, 593859, 386224], lo: 0.06, hi: 0.9, max: 6 },
  stone: { cuts: [431019, 389692], lo: 0.05, hi: 0.6, max: 5 },
  metal: { cuts: [337875, 842171, 371353], lo: 0.08, hi: 1.1, max: 5 },
  smash: { cuts: [562189, 536777], lo: 0.2, hi: 1.4, max: 3 },
  rubble: { cuts: [105287], lo: 0.3, hi: 1.6, max: 1 },
  creak: { cuts: [377552, 647646, 647648], lo: 0.3, hi: 1.6, max: 3 },
  latch: { cuts: [481789, 853482], lo: 0.05, hi: 0.7, max: 3 },
  chime: { cuts: [880771, 878614], lo: 0.6, hi: 2.6, max: 2, gap: 0.5 },
  ping: { cuts: [[452379, 0, 1.2], [349503, 0, 1.4]] },
  leaves: { cuts: [106130, 538152, 729440], lo: 0.2, hi: 1.4, max: 4 },
  gull: { cuts: [166707, 263786, 637813], lo: 0.2, hi: 2.4, max: 5, gap: 0.3 },
  sheep: { cuts: [171149, 171151, 171152, 677221], lo: 0.3, hi: 1.6, max: 4 },
  hen: { cuts: [456803], lo: 0.1, hi: 2, max: 5, gap: 0.3 },
  saw: { cuts: [[566037, 3.87, 4.19], [566037, 5.89, 6.19], [566037, 8.51, 8.79], [566038, 5.87, 6.15], [566038, 7.27, 7.59], [566038, 9.33, 9.61]] },
  open: { cuts: [[702171, 0.28, 1.4], [367052, 0.2, 1.4], [244425, 0.58, 1.08]] },
  shut: { cuts: [[702169, 0.38, 0.8], [397917, 0.33, 0.95], [397918, 0.56, 1.1], [873140, 0.42, 0.8]] },
  flag: { cuts: [[221090, 1, 9]], loop: 0.8, kbps: 56 },
  birds: { cuts: [[464764, 0.3, 17]], loop: 1.5, kbps: 64 },
  boughs: { cuts: [[544853, 1, 17]], loop: 1.5, kbps: 64 },
  surf: { cuts: [[575894, 2, 22]], loop: 2.5, kbps: 64 },
  steam: { cuts: [[487748, 0.2, 8.2]], loop: 0.6, kbps: 64 },
};
