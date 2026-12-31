"""Bloodwork's sound set: python3 tools/bloodwork/build-sound.py [--check]
Cuts, filters and levels CC0 recordings that are already in this repository, and synthesises prop impacts, scuffs, drips
and the two ambiences from scratch (modal synthesis and shaped noise; original to this project).
Writes client/public/assets/bloodwork/sound/<bank>.m4a and bank.json {bank: [[start, length], …]}."""
import json, os, subprocess, sys, tempfile, wave
from concurrent.futures import ThreadPoolExecutor
import numpy as np
A = 'client/public/assets/'; OUT = A + 'bloodwork/sound/'; SR = 44100; os.makedirs(OUT, exist_ok=True); T = tempfile.mkdtemp(); rs = np.random.RandomState(11)

def decode(f):
    w = f'{T}/{abs(hash(f))}.wav'; subprocess.run(['afconvert', '-f', 'WAVE', '-d', f'LEI16@{SR}', '-c', '1', f, w], check=True); b = open(w, 'rb').read(); i = b.index(b'data'); n = int.from_bytes(b[i+4:i+8], 'little'); return np.frombuffer(b[i+8:i+8+n//2*2], '<i2').astype(float)/32768
def band(x, lo=0, hi=1e9, o=2):
    """Smooth band-pass in the frequency domain."""
    n = len(x); X = np.fft.rfft(x, n*2); f = np.fft.rfftfreq(n*2, 1/SR)+1e-9; H = 1/np.sqrt(1+(lo/f)**(2*o))/np.sqrt(1+(f/hi)**(2*o)); return np.fft.irfft(X*H, n*2)[:n]
def fade(x, a=.002, r=.03): n = len(x); e = np.ones(n); i = int(a*SR); j = int(min(r, n/SR*.5)*SR); e[:i] = np.linspace(0, 1, i); e[n-j:] *= np.linspace(1, 0, j)**2; return x*e
def level(x, db, how='peak'):
    """Level by short-term loudness (30 ms windows, A-ish weighting) with a peak ceiling, so takes sit evenly."""
    y = band(x, 180, 7000, 1); k = int(.03*SR); p = np.sqrt(np.convolve(y*y, np.ones(k)/k, 'same').max()+1e-12); g = 10**(db/20)/p; return x*min(g, .84/(np.abs(x).max()+1e-9))
def rate(x, r): n = int(len(x)/r); return np.interp(np.arange(n)*r, np.arange(len(x)), x)
def takes(src, name, lim=(0, 9), pick=None):
    b, t = src; d = t[name]; return [b[name][int(s*SR):int((s+l)*SR)] for i, (s, l, *_) in enumerate(d) if lim[0] <= l <= lim[1] and (pick is None or i in pick)]
def bank(dir, man, names): t = json.load(open(A+dir+man)); b = dict(zip(names, ex.map(lambda n: decode(f'{A}{dir}{n}.m4a'), names))); return b, t
def noise(d): return rs.randn(int(d*SR))
def modal(freqs, dec, amp, d, hit=.0012, nz=.25, lo=80, hi=9000):
    """A struck thing: decaying partials excited by a short contact plus the contact's own noise."""
    t = np.arange(int(d*SR))/SR; x = sum(a*np.exp(-t/k)*np.sin(2*np.pi*f*t+rs.rand()*6.28) for f, k, a in zip(freqs, dec, amp)); n = band(noise(d), lo, hi)*np.exp(-t/.006); x = x/np.abs(x).max()+nz*n/np.abs(n).max(); return fade(x*np.minimum(1, t/hit), .0005, .08)
def wood(base, d=.32, k=1): r = np.array([1, 1.62, 2.41, 3.3, 4.2, 5.6])*rs.uniform(.96, 1.04, 6); return modal(base*r, np.array([.045, .035, .026, .018, .012, .008])*k, [1, .8, .55, .4, .25, .2], d, nz=.5, hi=5000)
def steel(base, d=1.0, k=1, n=14): r = np.sort(rs.uniform(1, 9, n)); r[0] = 1; return modal(base*r, k*(.42/np.sqrt(r)), 1/r**.55, d, nz=.3)

ex = ThreadPoolExecutor(8)
FN = ['stepHard', 'stepWood', 'stepMetal', 'stepGravel', 'cloth', 'fall', 'hitFlesh', 'hitDirt', 'ricochet', 'glass']; F = bank('fps/foley/', 'foley.json', FN)
WN = ['metal', 'stone', 'creak', 'ping', 'chop', 'birds']; W = bank('windfall/sfx/', 'foley.json', WN)
BN = ['m_grunt', 'm_groan', 'm_gasp', 'm_breath', 'f_grunt', 'f_groan', 'f_gasp', 'f_breath', 'fall', 'hit']; B = bank('bloodwork/sfx/', 'sfx.json', BN)
O = {}; add = lambda n, l, db, lo=0, hi=1e9: O.__setitem__(n, [level(fade(band(x, lo, hi)), db) for x in l])
# Feet
add('step_tile', takes(F, 'stepHard'), -24, 70, 9000); add('step_concrete', takes(F, 'stepHard'), -25, 60, 5200); add('step_wood', takes(F, 'stepWood'), -23, 50, 6000); add('step_metal', takes(F, 'stepMetal'), -23, 90, 8000)
def scuff(): d = rs.uniform(.16, .34); t = np.linspace(0, 1, int(d*SR)); return band(noise(d), 500, 4200)*np.sin(np.pi*t)**1.4*(.7+.3*np.sin(t*d*2*np.pi*rs.uniform(28, 55)))
add('scuff', [scuff() for _ in range(6)], -31); add('cloth', takes(F, 'cloth', (0, .6)), -31, 200, 7000)
# Bodies: weight without a drum hit; soft for the trunk and hips, short and dry for knees, hands and elbows.
add('body', takes(B, 'fall', (.3, 1.1))+takes(F, 'fall', (.3, .9)), -19, 35, 2600); add('limb', [rate(x, 1.35)[:int(.22*SR)] for x in takes(B, 'fall', (.3, .7))]+[x[:int(.2*SR)] for x in takes(F, 'stepWood')[:4]], -25, 60, 3200)
add('shot_person', [x[:int(.24*SR)]*.6+np.pad(c, (0, max(0, int(.24*SR)-len(c))))[:int(.24*SR)][:len(x[:int(.24*SR)])]*.5 for x, c in zip(takes(F, 'hitFlesh'), takes(F, 'cloth'))]+[x[:int(.22*SR)] for x in takes(B, 'hit')[:4]], -23, 70, 2800)
# Things
add('prop_wood', [wood(b) for b in (148, 171, 196, 214, 133, 184)], -21); add('prop_pallet', [wood(b, .3, .8)+np.pad(wood(b*1.7, .22, .7), (int(.03*SR), int(.05*SR)+3))[:int(.3*SR)]*.6 for b in (120, 142, 166, 131)], -21)
add('prop_drum', [steel(b, 1.1, .9)*.7+modal([b*.62, b*1.1], [.2, .14], [1, .5], 1.1)*.8 for b in (118, 131, 126, 143, 111)], -20, 60, 6000); add('prop_metal', [steel(b, .6, .55) for b in (410, 520, 465, 610)]+takes(W, 'metal', (0, .9))[:3], -23, 200, 8000); add('prop_bottle', [steel(b, 1.4, 1.5, 9) for b in (690, 742, 655)], -22, 200)
add('prop_sack', [band(noise(.3), 60, 1100)*np.exp(-np.linspace(0, 1, int(.3*SR))*7) for _ in range(4)], -23)
# Bullets into surfaces
chip = lambda lo, hi, k: band(noise(.22), lo, hi)*np.exp(-np.arange(int(.22*SR))/SR/k); add('hit_stone', [chip(900, 7000, .012)+.5*chip(200, 1500, .03) for _ in range(4)]+[x[:int(.3*SR)] for x in takes(W, 'stone', (0, .9))[:4]], -20); add('hit_wood', [wood(b, .22, .6)+.7*chip(500, 5000, .01)[:int(.22*SR)] for b in (260, 310, 350, 290)], -20); add('hit_metal', takes(W, 'ping')[:4]+[steel(b, .7, .6) for b in (900, 1240, 1050)], -21); add('ricochet', takes(F, 'ricochet'), -28); add('hit_soft', takes(F, 'hitDirt'), -22, 60, 4000)
# Voices: short and low in the mix. Nothing longer than a second and a quarter, no screams.
for s in 'mf': add(f'{s}_hit', takes(B, f'{s}_grunt', (.18, .75)), -24, 90, 6500); add(f'{s}_gasp', takes(B, f'{s}_gasp', (.2, .8)), -29, 150, 7000); add(f'{s}_breath', takes(B, f'{s}_breath', (.2, 1.3)), -34, 150, 6500); add(f'{s}_winded', [x[:int(1.1*SR)] for x in takes(B, f'{s}_groan', (.6, 1.4))], -28, 90, 3800)
add('growl', [rate(x, .72)*(.75+.25*np.sin(np.arange(len(rate(x, .72)))/SR*2*np.pi*rs.uniform(24, 34))) for x in takes(B, 'm_groan', (.6, 1.4))[:6]], -25, 60, 3000)
def drip(): f = rs.uniform(700, 1500); t = np.arange(int(.22*SR))/SR; return np.sin(2*np.pi*(f*t+f*.9*t*t*3))*np.exp(-t/.022)+.25*band(noise(.22), 1500, 7000)*np.exp(-t/.004)
add('drip', [drip() for _ in range(6)], -32)
# Ambience: seamless loops (built in the frequency domain, so the ends meet).
def loop(d, shape):
    n = int(d*SR); f = np.fft.rfftfreq(n, 1/SR); X = shape(f)*np.exp(2j*np.pi*rs.rand(len(f))); X[0] = 0; return np.fft.irfft(X, n)
D = 14; t = np.arange(int(D*SR))/SR; lfo = lambda k, p: .5+.5*np.sin(2*np.pi*(round(k*D)/D)*t+p)
air = loop(D, lambda f: 1/(1+(f/170)**1.5)*(f > 25)); hall = air/np.std(air)*(.75+.25*lfo(.14, 0)); hum = sum(a*np.sin(2*np.pi*round(h*D)/D*t+p) for h, a, p in ((50, 1, 0), (100, .8, 1), (150, .25, 2), (200, .3, 3), (300, .12, 1))); hall += hum*.5*(.8+.2*lfo(.21, 2)); hiss = loop(D, lambda f: np.exp(-((np.log(f+1)-np.log(2600))/.5)**2)); hall += hiss/np.std(hiss)*.05
wind = loop(D, lambda f: 1/(1+(f/300)**1.25)*(f > 40)); gust = loop(D, lambda f: np.exp(-((np.log(f+1)-np.log(620))/.42)**2)); yard = wind/np.std(wind)*(.65+.35*lfo(.14, 1))+gust/np.std(gust)*.32*lfo(.07, 0)*lfo(.21, 2); city = loop(D, lambda f: np.exp(-((np.log(f+1)-np.log(95))/.35)**2)); yard += city/np.std(city)*.6
O['amb_hall'] = [hall/np.abs(hall).max()*.5]; O['amb_yard'] = [yard/np.abs(yard).max()*.5]
man = {}
def write(kv):
    n, l = kv; gap = np.zeros(int(.05*SR)); at = 0; m = []; buf = []
    for x in l: m.append([round(at/SR, 4), round(len(x)/SR, 4)]); buf += [x, gap]; at += len(x)+len(gap)
    y = np.concatenate(buf) if not n.startswith('amb') else l[0]; w = f'{T}/{n}.out.wav'; h = wave.open(w, 'w'); h.setparams((1, 2, SR, 0, 'NONE', '')); h.writeframes((np.clip(y, -1, 1)*32767).astype('<i2').tobytes()); h.close(); subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '64000' if not n.startswith('amb') else '56000', w, f'{OUT}{n}.m4a'], check=True); return n, m
for n, m in ex.map(write, O.items()): man[n] = m
json.dump(man, open(OUT+'bank.json', 'w'), separators=(',', ':')); print(len(man), 'banks', sum(len(m) for m in man.values()), 'takes', sum(os.path.getsize(OUT+f) for f in os.listdir(OUT))//1000, 'kB')
if '--check' in sys.argv:
    for n, l in O.items():
        pk = max(np.abs(x).max() for x in l); c = [np.sum(np.abs(np.fft.rfft(x))*np.fft.rfftfreq(len(x), 1/SR))/np.sum(np.abs(np.fft.rfft(x))) for x in l]; print(f'{n:14s} takes {len(l):2d} peak {20*np.log10(pk):6.1f} dB  length {min(len(x) for x in l)/SR:.2f}-{max(len(x) for x in l)/SR:.2f} s  centre {np.mean(c):5.0f} Hz')
