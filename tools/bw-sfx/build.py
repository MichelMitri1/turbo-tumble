# Build Bloodwork's sample banks from CC0 Freesound recordings.
#   python3 tools/bw-sfx/build.py <work dir with wav/<id>.wav and db.json>
# Splits each recording into takes at the silences, trims, fades, levels, and packs every category into one
# AAC sprite (client/public/assets/bloodwork/sfx/<cat>.m4a) + sfx.json {cat: [[start, dur, srcId, peakHz], …]}.
import json, os, sys, subprocess, wave
import numpy as np
work = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '..', '..', 'client', 'public', 'assets', 'bloodwork', 'sfx')
os.makedirs(out, exist_ok=True)
cats = json.load(open(os.path.join(here, 'cats.json')))
db = json.load(open(os.path.join(work, 'db.json')))
SR = 44100
# per category: min dur, max dur, silence gap that splits takes, max takes per source, max takes overall
P = {
 'scream': (0.5, 3.6, 0.22, 4, 14), 'grunt': (0.12, 1.1, 0.14, 5, 18), 'groan': (0.5, 4.2, 0.28, 4, 14),
 'sob': (0.35, 3.5, 0.3, 4, 12), 'gasp': (0.15, 1.6, 0.16, 3, 10), 'breath': (0.25, 2.2, 0.12, 8, 16),
 'cough': (0.15, 2.4, 0.3, 3, 10), 'choke': (0.3, 3.5, 0.3, 3, 8), 'death': (0.5, 5.0, 0.4, 3, 10),
 'hit': (0.08, 1.2, 0.12, 5, 12), 'squish': (0.08, 1.4, 0.12, 4, 16), 'splat': (0.08, 1.2, 0.12, 4, 10),
 'bone': (0.05, 0.9, 0.1, 4, 14), 'rip': (0.2, 2.5, 0.2, 3, 8), 'stab': (0.1, 1.2, 0.15, 4, 8),
 'squirt': (0.1, 1.5, 0.15, 3, 8), 'drip': (0.03, 0.6, 0.1, 3, 10), 'pour': (2.0, 6.5, 1.0, 1, 2),
 'fall': (0.15, 1.6, 0.25, 3, 10), 'heart': (0.1, 0.9, 0.25, 2, 3), 'step': (0.05, 0.5, 0.12, 8, 14),
 'gurgle': (0.3, 3.0, 0.25, 3, 8),
}
def load(i):
    f = os.path.join(work, 'wav', f'{i}.wav')
    if not os.path.exists(f): return None
    w = wave.open(f); x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    return x
def takes(x, lo, hi, gap):
    n = int(SR * 0.01); m = len(x) // n
    if m < 3: return []
    e = np.sqrt((x[:m * n].reshape(m, n) ** 2).mean(1))
    pk = np.percentile(e, 99); floor = np.percentile(e, 10)
    th = max(pk * 0.07, floor * 2.5, 0.004)
    on = e > th; segs = []; i = 0; g = int(gap / 0.01)
    while i < m:
        if not on[i]: i += 1; continue
        j = i; last = i
        while j < m and j - last <= g:
            if on[j]: last = j
            j += 1
        segs.append((i, last + 1)); i = j
    res = []
    for a, b in segs:
        d = (b - a) * 0.01
        if d > hi and hi >= 2.0: b = a + int(hi / 0.01); d = hi   # long continuous sound: keep the head
        if d < lo or d > hi: continue
        s0 = max(0, a * n - int(SR * 0.012)); s1 = min(len(x), b * n + int(SR * 0.07))
        y = x[s0:s1].copy(); p = np.abs(y).max()
        if p < 0.02: continue
        if np.mean(np.abs(y) > 0.98 * p) > 0.02 and p > 0.97: continue   # clipped to hell
        y *= 0.89 / p
        fi = int(SR * 0.006); fo = int(SR * 0.05)
        y[:fi] *= np.linspace(0, 1, fi); y[-fo:] *= np.linspace(1, 0, fo)
        rms = float(np.sqrt((y ** 2).mean()))
        sp = np.abs(np.fft.rfft(y * np.hanning(len(y)))); fr = np.fft.rfftfreq(len(y), 1 / SR)
        cen = float((sp * fr).sum() / max(1e-9, sp.sum()))
        res.append((y, rms, cen))
    return res
man = {}; credits = []; total = 0
for cat, ids in cats.items():
    kind = cat.split('_')[-1]
    lo, hi, gap, per, cap = P[kind]
    pool = []
    for i in ids:
        x = load(i)
        if x is None: continue
        t = takes(x, lo, hi, gap)
        t.sort(key=lambda r: -r[1] * min(1.0, len(r[0]) / SR / max(lo * 2, 0.3)))
        t = t[:per]
        if t: credits.append((cat, i))
        pool += [(y, rms, cen, i) for (y, rms, cen) in t]
    # round-robin across sources so one long recording doesn't fill the bank
    by = {}
    for r in pool: by.setdefault(r[3], []).append(r)
    pick = []
    while len(pick) < cap and any(by.values()):
        for k in list(by):
            if by[k] and len(pick) < cap: pick.append(by[k].pop(0))
    if not pick: print('EMPTY', cat); continue
    # level the bank: same loudness per take (short sounds by peak, long by rms)
    tgt = np.median([r[1] for r in pick])
    gapS = np.zeros(int(SR * 0.06), dtype=np.float32); buf = [gapS]; pos = len(gapS); ent = []
    for (y, rms, cen, i) in pick:
        g = min(1.12, max(0.5, tgt / max(1e-6, rms))); y = np.clip(y * g, -1, 1)
        ent.append([round(pos / SR, 4), round(len(y) / SR, 4), int(i), int(cen)])
        buf += [y, gapS]; pos += len(y) + len(gapS)
    z = (np.concatenate(buf) * 32767).astype(np.int16)
    wv = os.path.join(work, f'_{cat}.wav'); w = wave.open(wv, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(z.tobytes()); w.close()
    m4 = os.path.join(out, f'{cat}.m4a')
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '80000', wv, m4], check=True)
    man[cat] = ent; total += os.path.getsize(m4)
    print(f'{cat:10} {len(ent):2} takes {len(z) / SR:5.1f}s {os.path.getsize(m4) // 1024:4} kB  srcs {sorted(set(e[2] for e in ent))}')
json.dump(man, open(os.path.join(out, 'sfx.json'), 'w'), separators=(',', ':'))
with open(os.path.join(out, 'CREDITS.md'), 'w') as f:
    f.write('# Bloodwork sound sources\n\nAll recordings are Creative Commons 0 (public domain) from freesound.org, cut and levelled by tools/bw-sfx/build.py.\n\n')
    for cat, i in credits:
        d = db[str(i)]; f.write(f"- {cat}: “{d['title']}” by {d['user']} — https://freesound.org/s/{i}/\n")
print('total', total // 1024, 'kB')
