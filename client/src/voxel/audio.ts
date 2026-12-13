/**
 * All sound is synthesised (noise bursts + a few oscillators), positioned relative to the
 * listener, with per-material dig/step voices and a sparse generative piano for ambience.
 */
type Env = { ctx: AudioContext; out: AudioNode; t: number; pitch: number };
type Voice = (e: Env) => void;

let noiseBuf: AudioBuffer | null = null;
function noise(e: Env, type: BiquadFilterType, freq: number, q: number, dur: number, gain: number, delay = 0, attack = 0.004, sweep = 0): void {
  const { ctx } = e, t = e.t + delay;
  if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true; src.loopStart = Math.random() * 0.5;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq * e.pitch, t); f.Q.value = q;
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, sweep * e.pitch), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(e.out); src.start(t, Math.random()); src.stop(t + dur + 0.02);
}
function tone(e: Env, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0, attack = 0.004): void {
  const { ctx } = e, t = e.t + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0 * e.pitch, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * e.pitch), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(e.out); o.start(t); o.stop(t + dur + 0.02);
}
/** Oscillator through a band-pass "mouth" for animal voices. */
function voice(e: Env, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, formant: number, delay = 0, trem = 0): void {
  const { ctx } = e, t = e.t + delay, o = ctx.createOscillator(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0 * e.pitch, t); o.frequency.linearRampToValueAtTime(f1 * e.pitch, t + dur);
  bp.type = 'bandpass'; bp.frequency.value = formant * e.pitch; bp.Q.value = 2.2;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + Math.min(0.05, dur * 0.3)); g.gain.setValueAtTime(gain, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (trem) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = trem; lg.gain.value = gain * 0.6; l.connect(lg).connect(g.gain); l.start(t); l.stop(t + dur); }
  o.connect(bp).connect(g).connect(e.out); o.start(t); o.stop(t + dur + 0.02);
}

const DIG: Record<string, Voice> = {
  stone: (e) => { noise(e, 'bandpass', 950, 1.1, 0.1, 0.9); tone(e, 'sine', 210, 105, 0.05, 0.35); },
  wood: (e) => { noise(e, 'lowpass', 750, 0.7, 0.09, 0.8); tone(e, 'sine', 170, 92, 0.1, 0.5); },
  grass: (e) => { noise(e, 'bandpass', 2600, 0.6, 0.11, 0.42, 0, 0.012); noise(e, 'bandpass', 1500, 0.8, 0.09, 0.3, 0.04, 0.01); },
  gravel: (e) => { for (let i = 0; i < 4; i++) noise(e, 'bandpass', 500 + Math.random() * 1300, 1.4, 0.05, 0.55, i * 0.028); },
  sand: (e) => { noise(e, 'bandpass', 2300, 0.45, 0.16, 0.38, 0, 0.02); },
  glass: (e) => { tone(e, 'triangle', 1900, 1700, 0.05, 0.3); noise(e, 'highpass', 4200, 0.7, 0.05, 0.25); },
  cloth: (e) => { noise(e, 'lowpass', 520, 0.6, 0.11, 0.7, 0, 0.012); },
  snow: (e) => { noise(e, 'bandpass', 1250, 0.5, 0.15, 0.5, 0, 0.03); noise(e, 'bandpass', 3000, 0.9, 0.06, 0.2, 0.05); },
};
const SFX: Record<string, Voice> = {
  pop: (e) => tone(e, 'sine', 620, 1250, 0.07, 0.4),
  click: (e) => { tone(e, 'square', 1150, 900, 0.018, 0.16); noise(e, 'highpass', 2500, 0.7, 0.02, 0.2); },
  hurt: (e) => { tone(e, 'sawtooth', 300, 130, 0.2, 0.36); noise(e, 'lowpass', 600, 0.7, 0.12, 0.5); },
  fall: (e) => { noise(e, 'lowpass', 260, 0.7, 0.16, 1); tone(e, 'sine', 110, 50, 0.14, 0.6); },
  eat: (e) => { for (let i = 0; i < 2; i++) noise(e, 'bandpass', 1100 + Math.random() * 500, 1.6, 0.06, 0.5, i * 0.07); },
  burp: (e) => voice(e, 'sawtooth', 130, 62, 0.28, 0.5, 420),
  splash: (e) => { noise(e, 'bandpass', 1400, 0.6, 0.45, 0.55, 0, 0.02, 380); noise(e, 'highpass', 3500, 0.6, 0.2, 0.2, 0.03); },
  fishing_cast: (e) => { noise(e, 'highpass', 1800, .6, .13, .3); tone(e, 'triangle', 420, 210, .12, .12); },
  fishing_reel: (e) => { noise(e, 'bandpass', 1300, 1.2, .18, .3); tone(e, 'triangle', 240, 430, .12, .13); },
  fishing_bite: (e) => { noise(e, 'bandpass', 700, .8, .28, .6, 0, .01, 1700); tone(e, 'sine', 220, 80, .14, .15); },
  swim: (e) => noise(e, 'bandpass', 800, 0.7, 0.25, 0.25, 0, 0.05, 400),
  fizz: (e) => noise(e, 'highpass', 3000, 0.6, 0.5, 0.35, 0, 0.01),
  explode: (e) => { noise(e, 'lowpass', 900, 0.5, 1.4, 1.6, 0, 0.005, 50); tone(e, 'sine', 70, 28, 0.9, 1.1); noise(e, 'bandpass', 2400, 0.5, 0.25, 0.5); },
  fuse: (e) => noise(e, 'highpass', 2600, 0.8, 1.5, 0.32, 0, 0.25),
  door: (e) => { noise(e, 'lowpass', 600, 0.8, 0.07, 0.8); tone(e, 'sine', 150, 100, 0.07, 0.4); noise(e, 'lowpass', 900, 0.8, 0.05, 0.5, 0.09); },
  chest: (e) => { voice(e, 'sawtooth', 85, 150, 0.22, 0.3, 700); noise(e, 'lowpass', 500, 0.8, 0.08, 0.6, 0.18); },
  glass_break: (e) => { for (let i = 0; i < 7; i++) tone(e, 'triangle', 1800 + Math.random() * 3800, 1500 + Math.random() * 2000, 0.09 + Math.random() * 0.12, 0.2, Math.random() * 0.09); noise(e, 'highpass', 4500, 0.6, 0.2, 0.5); },
  tool_break: (e) => { noise(e, 'bandpass', 1800, 1.2, 0.12, 0.7); tone(e, 'square', 700, 220, 0.12, 0.2); },
  crit: (e) => { tone(e, 'square', 950, 1500, 0.05, 0.12); noise(e, 'highpass', 5000, 0.6, 0.08, 0.3); },
  swing: (e) => noise(e, 'bandpass', 900, 0.5, 0.14, 0.16, 0, 0.05, 2200),
  hit: (e) => { noise(e, 'lowpass', 900, 0.7, 0.09, 0.9); tone(e, 'sine', 170, 80, 0.07, 0.5); },
  ignite: (e) => { noise(e, 'bandpass', 3000, 0.9, 0.05, 0.5); noise(e, 'highpass', 2000, 0.6, 0.35, 0.25, 0.04, 0.05); },
  bucket: (e) => { noise(e, 'bandpass', 900, 0.8, 0.3, 0.5, 0, 0.03, 1600); tone(e, 'sine', 300, 520, 0.2, 0.15, 0.05); },
  pig: (e) => { voice(e, 'sawtooth', 190, 240, 0.12, 0.42, 950); voice(e, 'sawtooth', 230, 170, 0.16, 0.42, 850, 0.14); },
  cow: (e) => voice(e, 'sawtooth', 118, 96, 0.8, 0.45, 520, 0, 5),
  sheep: (e) => voice(e, 'sawtooth', 320, 290, 0.55, 0.4, 1250, 0, 24),
  chicken: (e) => { voice(e, 'square', 950, 620, 0.07, 0.22, 1900); voice(e, 'square', 880, 560, 0.09, 0.22, 1800, 0.12); },
  equip:(e)=>{noise(e,'highpass',1200,.7,.12,.25);tone(e,'triangle',350,220,.1,.12);},
  shield_block:(e)=>{noise(e,'bandpass',600,1.5,.18,.7);tone(e,'triangle',180,80,.13,.3);},
  arrow_shoot:(e)=>{noise(e,'highpass',1700,.6,.16,.4);tone(e,'sine',500,190,.08,.1);},
  arrow_hit:(e)=>{noise(e,'bandpass',1400,1.3,.08,.35);tone(e,'triangle',220,120,.06,.16);},
  skeleton:(e)=>{for(let i=0;i<3;i++)tone(e,'triangle',550-i*100,270,.05,.16,i*.065);},
  skeleton_hurt:(e)=>{noise(e,'bandpass',1700,2,.16,.5);tone(e,'triangle',650,260,.12,.2);},
  spider:(e)=>noise(e,'bandpass',2800,3,.35,.23,0,.02,1500),
  spider_hurt:(e)=>noise(e,'bandpass',3500,2,.2,.45,0,.01,1800),
  zombie: (e) => { voice(e, 'sawtooth', 74, 56, 0.9, 0.5, 420, 0, 7); noise(e, 'bandpass', 500, 2, 0.8, 0.14, 0, 0.2); },
  zombie_hurt: (e) => voice(e, 'sawtooth', 110, 70, 0.35, 0.55, 520),
  creeper_hurt: (e) => noise(e, 'bandpass', 1500, 2.5, 0.3, 0.6, 0, 0.02, 900),
  death: (e) => voice(e, 'sawtooth', 160, 60, 0.5, 0.5, 600),
  orb: (e) => { tone(e, 'sine', 1320, 1760, 0.09, 0.32); tone(e, 'sine', 2640, 3520, 0.06, 0.08, 0.01); },
  levelup: (e) => { [523, 659, 784, 1047].forEach((f, i) => { tone(e, 'triangle', f, f, 0.5 - i * 0.05, 0.22, i * 0.09, 0.01); tone(e, 'sine', f * 2, f * 2, 0.4, 0.06, i * 0.09); }); },
  enchant: (e) => { for (let i = 0; i < 9; i++) tone(e, 'sine', 900 + Math.random() * 1600, 1400 + Math.random() * 2400, 0.35 + Math.random() * 0.4, 0.07, Math.random() * 0.35, 0.03); noise(e, 'highpass', 5200, 0.6, 0.7, 0.08, 0, 0.2); },
  anvil_use: (e) => { tone(e, 'triangle', 1250, 1180, 0.45, 0.35); tone(e, 'sine', 2380, 2300, 0.35, 0.14); noise(e, 'bandpass', 2600, 2, 0.06, 0.6); },
  anvil_land: (e) => { tone(e, 'triangle', 640, 560, 0.5, 0.45); tone(e, 'sine', 1290, 1200, 0.4, 0.16); noise(e, 'lowpass', 900, 0.7, 0.1, 0.9); },
  anvil_break: (e) => { noise(e, 'bandpass', 1500, 1, 0.3, 0.9); tone(e, 'square', 420, 140, 0.25, 0.2); for (let i = 0; i < 4; i++) tone(e, 'triangle', 900 + Math.random() * 900, 300, 0.12, 0.15, 0.05 + i * 0.05); },
  grindstone: (e) => { noise(e, 'bandpass', 1900, 1.4, 0.55, 0.5, 0, 0.05, 900); tone(e, 'sawtooth', 120, 140, 0.5, 0.06); },
  sweep: (e) => noise(e, 'bandpass', 1300, 0.6, 0.22, 0.32, 0, 0.03, 3200),
  thorns: (e) => { noise(e, 'bandpass', 3200, 2, 0.08, 0.4); tone(e, 'triangle', 700, 300, 0.08, 0.15); },
  throw: (e) => noise(e, 'bandpass', 1100, 0.8, 0.18, 0.25, 0, 0.04, 2400),
  page: (e) => { noise(e, 'bandpass', 3400, 0.9, 0.12, 0.25, 0, 0.02, 1800); noise(e, 'bandpass', 2200, 0.9, 0.08, 0.2, 0.06, 0.01); },
  // Severe weather: a gust, a deep quake rumble, a hailstone on the ground.
  wind_gust: (e) => { noise(e, 'bandpass', 420, 0.5, 2.6, 0.55, 0, 0.9, 240); noise(e, 'bandpass', 900, 0.6, 1.8, 0.22, 0.3, 0.6, 600); },
  wind_howl: (e) => { noise(e, 'bandpass', 620, 3.5, 3.2, 0.5, 0, 1.1, 480); noise(e, 'lowpass', 260, 0.5, 3, 0.5, 0, 1); },
  quake: (e) => { noise(e, 'lowpass', 90, 0.5, 2.4, 1.8, 0, 0.3, 40); tone(e, 'sine', 46, 30, 2.2, 0.9); noise(e, 'bandpass', 380, 0.8, 0.5, 0.3, 0.2 + Math.random() * 0.8); },
  hail: (e) => { for (let i = 0; i < 3; i++) noise(e, 'highpass', 3200 + Math.random() * 2500, 1.2, 0.03, 0.22, i * 0.05 + Math.random() * 0.04); },
  // Disasters: a tornado's roar, a volcano's blast, a breaking wave, a locust buzz, an ominous swell, a hiss of acid.
  tornado: (e) => { noise(e, 'lowpass', 180, 0.7, 3.4, 1.3, 0, 1, 120); noise(e, 'bandpass', 700, 1.5, 3, 0.4, 0.2, 1.2, 1100); },
  eruption: (e) => { noise(e, 'lowpass', 140, 0.5, 3.6, 2, 0, 0.02, 30); tone(e, 'sine', 55, 26, 2.8, 1.1); noise(e, 'bandpass', 900, 0.5, 0.6, 0.7, 0.05); },
  lava_bomb: (e) => { noise(e, 'lowpass', 400, 0.6, 0.9, 1, 0, 0.01, 80); noise(e, 'highpass', 2600, 0.6, 0.25, 0.4); },
  wave: (e) => { noise(e, 'lowpass', 600, 0.4, 3.5, 1.4, 0, 0.6, 140); noise(e, 'highpass', 1800, 0.4, 2.4, 0.5, 0.3, 0.8); },
  buzz: (e) => { for (let i = 0; i < 4; i++) tone(e, 'sawtooth', 170 + Math.random() * 90, 160 + Math.random() * 90, 0.9, 0.035, i * 0.08, 0.2); noise(e, 'bandpass', 3000, 3, 0.9, 0.12, 0, 0.2); },
  omen: (e) => { tone(e, 'sine', 73, 69, 4, 0.5, 0, 1.2); tone(e, 'sine', 110, 104, 4, 0.25, 0.3, 1.5); tone(e, 'triangle', 146, 138, 3.5, 0.08, 0.6, 1.5); },
  shimmer: (e) => { for (let i = 0; i < 5; i++) tone(e, 'sine', 880 + i * 220 + Math.random() * 40, 900 + i * 230, 2.5, 0.03, i * 0.25, 0.8); },
  sizzle: (e) => noise(e, 'highpass', 4200, 0.8, 0.4, 0.2, 0, 0.02),
  rockslide: (e) => { noise(e, 'lowpass', 260, 0.6, 2.4, 1.5, 0, 0.1, 70); for (let i = 0; i < 6; i++) noise(e, 'bandpass', 500 + Math.random() * 900, 1.5, 0.08, 0.5, Math.random() * 2); },
  thunder: (e) => { noise(e, 'lowpass', 220, 0.5, 3.2, 1.6, 0, 0.05, 40); noise(e, 'lowpass', 700, 0.5, 0.5, 0.9, 0.02); },
  // Lightning impact: a sharp crack before the rolling thunder.
  lightning_impact: (e) => { noise(e, 'highpass', 2400, 0.5, 0.18, 1.2); noise(e, 'lowpass', 600, 0.6, 1.4, 1.1, 0.02, 0.01, 60); },
  crossbow_load_start: (e) => { noise(e, 'bandpass', 900, 1.2, 0.25, 0.3, 0, 0.05, 1600); tone(e, 'triangle', 180, 260, 0.25, 0.06); },
  crossbow_load_middle: (e) => { noise(e, 'bandpass', 1500, 1.4, 0.18, 0.3, 0, 0.03, 2400); tone(e, 'triangle', 260, 380, 0.18, 0.06); },
  crossbow_loaded: (e) => { noise(e, 'bandpass', 2600, 2, 0.06, 0.6); tone(e, 'square', 520, 300, 0.06, 0.12); noise(e, 'bandpass', 1200, 2, 0.05, 0.35, 0.05); },
  crossbow_shoot: (e) => { noise(e, 'highpass', 1500, 0.6, 0.2, 0.55); tone(e, 'triangle', 380, 120, 0.12, 0.25); noise(e, 'bandpass', 2400, 2, 0.04, 0.4); },
  trident_throw: (e) => { noise(e, 'bandpass', 900, 0.7, 0.35, 0.45, 0, 0.04, 2600); tone(e, 'sine', 300, 520, 0.2, 0.08); },
  trident_hit: (e) => { noise(e, 'bandpass', 1800, 1.5, 0.12, 0.6); tone(e, 'triangle', 1500, 1300, 0.3, 0.15); },
  trident_hit_ground: (e) => { noise(e, 'lowpass', 1200, 0.7, 0.12, 0.6); tone(e, 'triangle', 980, 900, 0.35, 0.18); tone(e, 'sine', 1960, 1900, 0.3, 0.06); },
  trident_return: (e) => { for (let i = 0; i < 3; i++) tone(e, 'sine', 700 + i * 260, 900 + i * 300, 0.4, 0.07, i * 0.08, 0.05); noise(e, 'highpass', 4000, 0.6, 0.4, 0.06, 0, 0.1); },
  trident_riptide: (e) => { noise(e, 'bandpass', 700, 0.8, 0.8, 0.7, 0, 0.03, 2600); noise(e, 'highpass', 3000, 0.6, 0.5, 0.25, 0.05); tone(e, 'sine', 160, 420, 0.5, 0.12); },
  trident_thunder: (e) => { noise(e, 'highpass', 2600, 0.5, 0.2, 1); noise(e, 'lowpass', 260, 0.5, 3, 1.5, 0.05, 0.05, 40); },
  mace_smash: (e) => { noise(e, 'lowpass', 500, 0.7, 0.35, 1.1, 0, 0.004, 90); tone(e, 'triangle', 160, 50, 0.3, 0.4); noise(e, 'bandpass', 2000, 1, 0.08, 0.5); },
  mace_smash_heavy: (e) => { noise(e, 'lowpass', 400, 0.7, 0.7, 1.4, 0, 0.004, 50); tone(e, 'triangle', 120, 35, 0.6, 0.55); noise(e, 'bandpass', 1600, 1, 0.15, 0.6); for (let i = 0; i < 4; i++) noise(e, 'bandpass', 600 + Math.random() * 900, 2, 0.08, 0.3, 0.08 + i * 0.06); },
  mace_smash_air: (e) => { noise(e, 'bandpass', 900, 0.9, 0.3, 0.7, 0, 0.01, 200); tone(e, 'triangle', 220, 90, 0.2, 0.25); },
  wind_burst: (e) => { noise(e, 'bandpass', 600, 0.6, 0.7, 0.9, 0, 0.02, 3000); noise(e, 'highpass', 2500, 0.6, 0.4, 0.3, 0.05, 0.05); },
  // Animals and villagers
  villager: (e) => { voice(e, 'sawtooth', 190, 150, 0.32, 0.4, 700, 0, 6); },
  villager_yes: (e) => { voice(e, 'sawtooth', 200, 250, 0.16, 0.4, 750); voice(e, 'sawtooth', 240, 280, 0.16, 0.4, 800, 0.16); },
  villager_no: (e) => { voice(e, 'sawtooth', 230, 160, 0.18, 0.4, 700); voice(e, 'sawtooth', 200, 130, 0.22, 0.4, 650, 0.18); },
  villager_trade: (e) => voice(e, 'sawtooth', 180, 210, 0.3, 0.4, 720, 0, 5),
  villager_work: (e) => { noise(e, 'bandpass', 1200, 1.2, 0.1, 0.4); tone(e, 'triangle', 600, 500, 0.1, 0.15, 0.05); },
  villager_hurt: (e) => voice(e, 'sawtooth', 260, 170, 0.22, 0.45, 800),
  wandering_trader: (e) => voice(e, 'sawtooth', 170, 140, 0.35, 0.4, 650, 0, 7),
  zombie_villager: (e) => { voice(e, 'sawtooth', 110, 80, 0.7, 0.45, 520, 0, 6); noise(e, 'bandpass', 600, 2, 0.5, 0.1, 0, 0.2); },
  husk: (e) => { voice(e, 'sawtooth', 62, 48, 1, 0.5, 360, 0, 6); noise(e, 'bandpass', 380, 2, 0.8, 0.18, 0, 0.2); },
  stray: (e) => { for (let i = 0; i < 4; i++) noise(e, 'bandpass', 1900 + i * 200, 4, 0.04, 0.3, i * 0.06); },
  rabbit: (e) => tone(e, 'sine', 1900, 2400, 0.05, 0.08),
  wolf: (e) => { voice(e, 'sawtooth', 420, 300, 0.12, 0.45, 900); voice(e, 'sawtooth', 400, 280, 0.12, 0.4, 900, 0.2); },
  wolf_growl: (e) => voice(e, 'sawtooth', 95, 80, 0.8, 0.45, 380, 0, 28),
  wolf_tamed: (e) => { voice(e, 'sawtooth', 600, 900, 0.18, 0.35, 1300); },
  cat: (e) => voice(e, 'sawtooth', 600, 820, 0.42, 0.35, 1500),
  ocelot: (e) => voice(e, 'sawtooth', 700, 900, 0.25, 0.25, 1600),
  fox: (e) => { voice(e, 'square', 900, 1300, 0.08, 0.2, 1700); voice(e, 'square', 1000, 1400, 0.07, 0.18, 1800, 0.12); },
  parrot: (e) => { for (let i = 0; i < 3; i++) tone(e, 'sine', 2200 + Math.random() * 1400, 1800 + Math.random() * 1400, 0.06, 0.12, i * 0.08); },
  bat: (e) => { tone(e, 'sine', 4200, 3600, 0.04, 0.08); tone(e, 'sine', 4500, 3900, 0.04, 0.07, 0.07); },
  bee: (e) => voice(e, 'sawtooth', 210, 230, 0.9, 0.18, 600, 0, 40),
  horse: (e) => { voice(e, 'sawtooth', 600, 900, 0.25, 0.4, 1200, 0, 30); voice(e, 'sawtooth', 800, 380, 0.5, 0.4, 1000, 0.25, 22); },
  horse_angry: (e) => { voice(e, 'sawtooth', 900, 1300, 0.2, 0.45, 1400, 0, 26); voice(e, 'sawtooth', 1100, 500, 0.4, 0.45, 1100, 0.2, 20); },
  horse_jump: (e) => { noise(e, 'lowpass', 500, 0.8, 0.12, 0.5); },
  donkey: (e) => { voice(e, 'sawtooth', 900, 1100, 0.3, 0.45, 1300); voice(e, 'sawtooth', 300, 260, 0.4, 0.45, 600, 0.3); voice(e, 'sawtooth', 900, 1100, 0.3, 0.45, 1300, 0.7); },
  mule: (e) => { voice(e, 'sawtooth', 700, 900, 0.3, 0.4, 1100); voice(e, 'sawtooth', 300, 240, 0.4, 0.4, 600, 0.3); },
  llama: (e) => voice(e, 'sawtooth', 500, 420, 0.4, 0.35, 900, 0, 12),
  trader_llama: (e) => voice(e, 'sawtooth', 500, 420, 0.4, 0.35, 900, 0, 12),
  llama_spit: (e) => { noise(e, 'highpass', 2500, 0.7, 0.15, 0.4); },
  polar_bear: (e) => voice(e, 'sawtooth', 120, 90, 0.6, 0.5, 450, 0, 9),
  panda: (e) => voice(e, 'sawtooth', 380, 300, 0.35, 0.35, 900, 0, 8),
  goat: (e) => voice(e, 'sawtooth', 450, 400, 0.45, 0.4, 1100, 0, 18),
  goat_ram: (e) => { noise(e, 'lowpass', 700, 0.8, 0.12, 1); tone(e, 'sine', 140, 70, 0.1, 0.6); },
  dolphin: (e) => { for (let i = 0; i < 5; i++) tone(e, 'sine', 3000 + Math.random() * 2000, 2500, 0.03, 0.08, i * 0.05); },
  axolotl: (e) => tone(e, 'sine', 1500, 1800, 0.12, 0.08),
  frog: (e) => voice(e, 'square', 160, 120, 0.15, 0.3, 500, 0, 30),
  camel: (e) => voice(e, 'sawtooth', 140, 110, 0.6, 0.45, 500, 0, 6),
  camel_dash: (e) => { noise(e, 'lowpass', 500, 0.8, 0.2, 0.6); voice(e, 'sawtooth', 160, 120, 0.3, 0.4, 500); },
  slime: (e) => { noise(e, 'lowpass', 700, 1.5, 0.14, 0.6, 0, 0.01, 260); },
  chicken_egg: (e) => { tone(e, 'sine', 300, 120, 0.08, 0.4); },
  milk: (e) => { noise(e, 'bandpass', 1300, 0.7, 0.35, 0.4, 0, 0.02, 500); },
  shear: (e) => { noise(e, 'highpass', 3800, 1.5, 0.05, 0.45); noise(e, 'highpass', 3600, 1.5, 0.05, 0.4, 0.09); },
  saddle: (e) => { noise(e, 'lowpass', 500, 0.8, 0.12, 0.6); tone(e, 'triangle', 300, 260, 0.08, 0.2); },
  lead: (e) => { noise(e, 'bandpass', 900, 1.2, 0.1, 0.4); },
  painting_place: (e) => { noise(e, 'lowpass', 700, 0.9, 0.09, 0.55); noise(e, 'bandpass', 1600, 1.5, 0.05, 0.25, 0.03); },
  painting_break: (e) => { noise(e, 'lowpass', 900, 0.8, 0.16, 0.6); noise(e, 'bandpass', 2200, 1, 0.08, 0.3, 0.02); },
  item_frame_place: (e) => { noise(e, 'bandpass', 1200, 1.4, 0.07, 0.45); },
  item_frame_add: (e) => { noise(e, 'bandpass', 1800, 2, 0.06, 0.4); tone(e, 'triangle', 520, 480, 0.05, 0.08); },
  item_frame_rotate: (e) => { noise(e, 'bandpass', 2600, 3, 0.04, 0.35); },
  item_frame_remove: (e) => { noise(e, 'bandpass', 1500, 1.6, 0.07, 0.4); tone(e, 'triangle', 440, 380, 0.05, 0.07); },
  item_frame_break: (e) => { noise(e, 'lowpass', 1100, 0.8, 0.12, 0.55); },
  campfire_crackle: (e) => { for (let i = 0; i < 3; i++) noise(e, 'highpass', 2500 + Math.random() * 2500, 0.7, 0.02, 0.25, Math.random() * 0.25); },
  drowned: (e) => { voice(e, 'sawtooth', 70, 52, 1, 0.45, 380, 0, 9); noise(e, 'bandpass', 420, 3, 0.9, 0.2, 0, 0.2, 260); },
  drowned_hurt: (e) => { voice(e, 'sawtooth', 100, 64, 0.4, 0.5, 460); noise(e, 'bandpass', 700, 2, 0.3, 0.15); },
};

export class Sound {
  ctx: AudioContext | null = null;
  private sfx: GainNode | null = null; private music: GainNode | null = null; private rainGain: GainNode | null = null;
  private lx = 0; private ly = 0; private lz = 0; private yaw = 0;
  private musicTimer = 12 + Math.random() * 20; volume = 0.8; musicVolume = 0.5;

  /** Must be called from a user gesture at least once. */
  unlock(): void {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; }
      const comp = this.ctx.createDynamicsCompressor(); comp.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain(); this.sfx.connect(comp);
      this.music = this.ctx.createGain(); this.music.connect(comp);
      // A feedback delay gives the piano some room.
      const d = this.ctx.createDelay(1), fb = this.ctx.createGain(), lp = this.ctx.createBiquadFilter();
      d.delayTime.value = 0.37; fb.gain.value = 0.42; lp.type = 'lowpass'; lp.frequency.value = 1800;
      this.music.connect(d); d.connect(lp).connect(fb).connect(d); fb.connect(comp);
      this.setVolumes(this.volume, this.musicVolume);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setVolumes(v: number, m: number): void { this.volume = v; this.musicVolume = m; if (this.sfx) this.sfx.gain.value = v * 0.55; if (this.music) this.music.gain.value = m * 0.22; }
  listener(x: number, y: number, z: number, yaw: number): void { this.lx = x; this.ly = y; this.lz = z; this.yaw = yaw; }

  private env(x?: number, y?: number, z?: number, vol = 1, pitch = 1): Env | null {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || ctx.state !== 'running') return null;
    let gain = vol, pan = 0;
    if (x !== undefined && y !== undefined && z !== undefined) {
      const dx = x - this.lx, dy = y - this.ly, dz = z - this.lz, d = Math.hypot(dx, dy, dz);
      if (d > 24) return null;
      gain *= Math.max(0, 1 - d / 24) ** 1.6;
      if (d > 0.5) pan = Math.max(-1, Math.min(1, (dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / d)) * 0.8;
    }
    const g = ctx.createGain(); g.gain.value = gain;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    g.connect(p).connect(this.sfx);
    return { ctx, out: g, t: ctx.currentTime + 0.005, pitch };
  }
  play(name: string, x?: number, y?: number, z?: number, vol = 1, pitch = 1): void {
    const v = SFX[name]; if (!v) return;
    const e = this.env(x, y, z, vol, pitch * (0.94 + Math.random() * 0.12));
    if (e) v(e);
  }
  /** Material sound. `mode`: step (quiet), hit (mining tick), break / place (full). */
  block(kind: string, mode: 'step' | 'hit' | 'break' | 'place', x?: number, y?: number, z?: number): void {
    if (mode === 'break' && kind === 'glass') { this.play('glass_break', x, y, z); return; }
    const vol = mode === 'step' ? 0.22 : mode === 'hit' ? 0.3 : 1, pitch = mode === 'step' ? 1.1 : mode === 'hit' ? 0.62 : mode === 'place' ? 0.82 : 0.8;
    const e = this.env(x, y, z, vol, pitch * (0.9 + Math.random() * 0.2));
    if (!e) return;
    (DIG[kind] ?? DIG.stone)(e);
    if (mode === 'break') { e.t += 0.05; e.pitch *= 0.85; (DIG[kind] ?? DIG.stone)(e); }
  }
  rain(amount: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    if (!this.rainGain) {
      if (amount <= 0) return;
      const e: Env = { ctx, out: ctx.createGain(), t: ctx.currentTime, pitch: 1 };
      this.rainGain = e.out as GainNode; this.rainGain.gain.value = 0; this.rainGain.connect(this.sfx);
      if (!noiseBuf) noise(e, 'lowpass', 100, 1, 0.01, 0.0001);
      const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.35;
      src.connect(bp).connect(this.rainGain); src.start();
    }
    this.rainGain.gain.setTargetAtTime(amount * 0.16, ctx.currentTime, 0.5);
  }
  /** Sparse, slow pentatonic phrases in the spirit of the calm overworld music. */
  tickMusic(dt: number, night: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.music || ctx.state !== 'running' || this.musicVolume <= 0) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    const scale = night ? [0, 3, 5, 7, 10, 12, 15] : [0, 2, 4, 7, 9, 12, 14, 16], root = 48 + [0, 5, 7, 3][Math.floor(Math.random() * 4)];
    let t = ctx.currentTime + 0.2, idx = 2 + Math.floor(Math.random() * 3);
    const notes = 7 + Math.floor(Math.random() * 8);
    for (let i = 0; i < notes; i++) {
      idx = Math.max(0, Math.min(scale.length - 1, idx + Math.floor(Math.random() * 5) - 2));
      const chord = Math.random() < 0.3 ? [idx, Math.max(0, idx - 2)] : [idx];
      for (const k of chord) {
        const f = 440 * 2 ** ((root + scale[k] - 57) / 12);
        for (const [mult, type, gain] of [[1, 'triangle', 0.5], [2, 'sine', 0.16], [0.5, 'sine', 0.2]] as const) {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = type; o.frequency.value = f * mult; o.detune.value = (Math.random() - 0.5) * 8;
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
          o.connect(g).connect(this.music); o.start(t); o.stop(t + 3.5);
        }
      }
      t += [0.55, 0.8, 1.1, 1.6, 2.2][Math.floor(Math.random() * 5)];
    }
    this.musicTimer = t - ctx.currentTime + 25 + Math.random() * 70;
  }
}
