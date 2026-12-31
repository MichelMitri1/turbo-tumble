"""Tires, road, wind, metal, glass and gears for Crumple Zone, simulated offline.

  python3 tools/crumple-sfx/foley.py <work dir>

Loops are periodic by construction (built in the frequency domain or wrapped), so they have no seam.
Impacts are modal: a bent panel is a few hundred damped plate modes struck by the burst of small
fractures that crumpling really is. Only numpy is needed.
"""
import json, os, subprocess, sys, wave
import numpy as np
from engines import MARK, head

SR = 32000

def freqs(n): return np.fft.rfftfreq(n, 1 / SR)
def shape(x, H): return np.fft.irfft(np.fft.rfft(x) * H, len(x))
def rms(x): return np.sqrt((x ** 2).mean()) + 1e-12
def bp(f, f0, q): return 1 / np.sqrt(1 + (q * (f / f0 - f0 / np.maximum(f, 1e-3))) ** 2)
def lp(f, f0, o=2): return 1 / np.sqrt(1 + (f / f0) ** (2 * o))
def hp(f, f0, o=2): return (f / f0) ** o / np.sqrt(1 + (f / f0) ** (2 * o))
def loud(x):
    """Loudness by ear (A-weighting, softened)."""
    f = freqs(len(x))
    a = (12194 ** 2 * f ** 4) / ((f ** 2 + 20.6 ** 2) * np.sqrt((f ** 2 + 107.7 ** 2) * (f ** 2 + 737.9 ** 2)) * (f ** 2 + 12194 ** 2)) * 1.2589
    return rms(shape(x, 0.25 + 0.75 * a))
def slow(n, rate, rng):
    """Periodic wander of unit size that changes about `rate` times a second."""
    f = freqs(n)
    x = shape(rng.standard_normal(n), np.exp(-(f / rate) ** 2))
    return x / rms(x)

# ---------------------------------------------------------------- tires

def squeal(n, rng, voices, noise, rough):
    """Tread blocks sticking and slipping. Each tire sings its own wandering note; the harder it
    slides the more the notes break up into a howl."""
    f = freqs(n)
    t = np.arange(n) / SR
    out = np.zeros(n)
    T = n / SR
    for f0, a in voices:
        dev = f0 * (0.012 * slow(n, 3, rng) + 0.010 * slow(n, 14, rng) + rough * 0.03 * slow(n, 70, rng))
        ph = 2 * np.pi * np.cumsum(dev) / SR
        ph -= np.linspace(0, 1, n) * (ph[-1] - round(ph[-1] / (2 * np.pi)) * 2 * np.pi)
        base = 2 * np.pi * round(f0 * T) / T * t + ph
        # Stick-slip is a sawtooth-like wave: slow drag, quick release.
        w = sum(np.sin(k * base + 0.6 * k) * g for k, g in ((1, 1), (2, 0.55), (3, 0.36), (4, 0.2), (5, 0.12), (6, 0.07)))
        am = np.clip(1 + 0.45 * slow(n, 6, rng) + (0.25 + 0.5 * rough) * slow(n, 38, rng), 0.05, 3)
        out += a * w * am
    out /= rms(out)
    nz = rng.standard_normal(n) * np.clip(1 + 0.4 * slow(n, 25, rng), 0.1, 3)
    m = np.mean([v[0] for v in voices])
    nz = shape(nz, bp(f, m * 1.05, 1.6) + 0.5 * bp(f, m * 2.3, 1.2) + 0.22 * lp(f, 500, 1))
    y = out + nz / rms(nz) * noise
    # The tire's own body and the air around it.
    return shape(y, hp(f, 260) * lp(f, 5200, 1) * (1 + 0.8 * bp(f, 1150, 2)))

def stones(n, rng, per_s, lo, hi, size, tail):
    """Loose ground: thousands of little knocks, each a tiny resonance."""
    out = np.zeros(n + 4096)
    for _ in range(int(per_s * n / SR)):
        i = rng.integers(0, n)
        fr = np.exp(rng.uniform(np.log(lo), np.log(hi)))
        a = rng.pareto(size) * 0.5
        L = int(min(4000, SR * tail * (2500 / fr) ** 0.5 * 6))
        m = np.arange(L) / SR
        out[i : i + L] += min(a, 4) * np.exp(-m / (tail * (2500 / fr) ** 0.5)) * np.sin(2 * np.pi * fr * m + rng.uniform(0, 6))
    out[:4096] += out[n : n + 4096]
    return out[:n]

def road(n, rng):
    """Tread on asphalt: a broad hump near 800 Hz, the ring of air inside the tire near 220 Hz."""
    f = freqs(n)
    x = rng.standard_normal(n) * np.clip(1 + 0.10 * slow(n, 9, rng), 0, 3)
    H = 0.9 * lp(f, 130, 1) + 0.45 * bp(f, 218, 5) + 0.42 * bp(f, 820, 1.2) + 0.10 * lp(f, 3500, 1)
    return shape(x, H * hp(f, 38) * lp(f, 5200, 1))

def wind(n, rng):
    f = freqs(n)
    g = np.clip(1 + 0.22 * slow(n, 1.4, rng) + 0.12 * slow(n, 7, rng), 0.2, 2)
    low = shape(rng.standard_normal(n), lp(f, 260, 1) * hp(f, 45)) * g
    mid = shape(rng.standard_normal(n), bp(f, 1300, 0.8) * lp(f, 4500, 1)) * g ** 2
    return low / rms(low) + 0.42 * mid / rms(mid)

# ---------------------------------------------------------------- impacts

def panel(rng, count, lo, hi, damp):
    """Modes of a creased sheet: evenly dense in frequency, highs dying first."""
    fr = np.sort(rng.uniform(np.sqrt(lo), np.sqrt(hi), count) ** 2)
    d = damp / (1 + (fr / 900) ** 0.9) * rng.uniform(0.5, 1.6, count)
    return fr, d, rng.standard_normal(count) / (fr / 300) ** 0.35

def ring(force, modes, n):
    """Strike a set of modes with a force signal, by convolution."""
    fr, d, a = modes
    t = np.arange(n) / SR
    ir = np.zeros(n)
    for k in range(len(fr)):
        ir += a[k] * np.exp(-t / d[k]) * np.sin(2 * np.pi * fr[k] * t)
    N = 2 * n
    return np.fft.irfft(np.fft.rfft(force, N) * np.fft.rfft(ir, N), N)[:n]

def crackle(n, rng, start, length, count, decay, width=0.00035):
    """Crumpling: a burst of fractures, few large and many small."""
    x = np.zeros(n)
    for _ in range(count):
        u = rng.exponential(decay)
        if u > length: continue
        i = int((start + u) * SR)
        w = max(2, int(rng.uniform(0.4, 2.2) * width * SR))
        if i + w >= n: continue
        x[i : i + w] += min(6, rng.pareto(1.5)) * np.hanning(w + 2)[1:-1] * rng.choice([-1, 1]) * np.exp(-u / decay * 0.6)
    return x

def crash(rng, size):
    """size 0 (parking knock) to 1 (wreck)."""
    n = int(SR * (0.55 + 1.5 * size))
    f = freqs(n)
    t = np.arange(n) / SR
    # The hit itself: two tonnes stopping, felt more than heard.
    f0 = 118 - 52 * size
    dur = 0.05 + 0.11 * size
    glide = 2 * np.pi * np.cumsum(f0 * (1 + 0.9 * np.exp(-t / 0.018))) / SR
    thud = np.sin(glide) * np.exp(-t / dur) * (1 - np.exp(-t / 0.0015))
    body = shape(rng.standard_normal(n) * np.exp(-t / (0.035 + 0.05 * size)), bp(f, 240 - 90 * size, 0.9) + 0.4 * bp(f, 620, 1))
    # Structure folding: deep box sections, then sheet metal, then trim.
    crush = 0.03 + 0.20 * size
    box = ring(crackle(n, rng, 0, crush * 3, int(40 + 260 * size), crush, 0.0011), panel(rng, 60, 85, 900, 0.075), n)
    sheet = ring(crackle(n, rng, 0.002, crush * 4, int(70 + 620 * size), crush * 1.15, 0.00032), panel(rng, 170, 240, 5200, 0.085 + 0.05 * size), n)
    plastic = ring(crackle(n, rng, 0.001, 0.25, int(14 + 60 * size), 0.03 + 0.06 * size, 0.0005), panel(rng, 40, 420, 2600, 0.012), n)
    y = 1.0 * thud / rms(thud) * (0.5 + 0.45 * size) + 0.55 * body / rms(body) + (0.35 + 0.35 * size) * box / rms(box) + (0.42 + 0.3 * size) * sheet / rms(sheet) + (0.55 - 0.2 * size) * plastic / rms(plastic)
    if size > 0.3:
        # Glass, then the bits landing.
        g = glass(rng, n, 0.02, 40 + int(160 * size))
        y += 0.28 * size * g / rms(g)
        late = ring(crackle(n, rng, 0.35, 1.2 * size, int(26 * size), 0.38, 0.0004), panel(rng, 60, 500, 5000, 0.03), n)
        y += 0.13 * size * late / rms(late)
    y = shape(y, hp(f, 34) * lp(f, 9000, 1))
    y = np.tanh(y / np.abs(y).max() * (2.4 + 1.6 * size))          # the microphone gives up a little too
    return y * np.minimum(1, (n - np.arange(n)) / (0.12 * SR))

def glass(rng, n, start, count):
    out = np.zeros(n + 8000)
    for _ in range(count):
        i = int((start + rng.exponential(0.11) + (rng.random() < 0.3) * rng.uniform(0, 0.5)) * SR)
        if i >= n: continue
        f1 = np.exp(rng.uniform(np.log(2300), np.log(9500)))
        L = 5200
        m = np.arange(L) / SR
        a = min(5, rng.pareto(1.6)) * np.exp(-(i / SR) / 0.35)
        for r, g in ((1, 1), (1.52, 0.6), (2.31, 0.35)):
            if f1 * r < 15000: out[i : i + L] += a * g * np.exp(-m / (0.012 * (4000 / f1) * rng.uniform(0.5, 1.8))) * np.sin(2 * np.pi * f1 * r * m)
    burst = rng.standard_normal(n) * np.exp(-np.maximum(0, np.arange(n) / SR - start) / 0.02) * (np.arange(n) / SR > start)
    return out[:n] + 0.9 * shape(burst, hp(freqs(n), 2600))

def scrape(n, rng):
    """Metal dragged over asphalt: chatter through the panel it hangs from."""
    f = freqs(n)
    force = rng.standard_normal(n) * np.clip(0.5 + 0.9 * np.abs(slow(n, 45, rng)) + 0.5 * slow(n, 9, rng), 0, 4)
    x = np.zeros(n)
    k = rng.integers(0, n, 900)
    x[k] = rng.pareto(1.6, 900).clip(0, 6) * rng.choice([-1, 1], 900) * 3
    t = np.arange(n) / SR
    fr, d, a = panel(rng, 110, 380, 6500, 0.02)
    ir = sum(a[i] * np.exp(-t / d[i]) * np.sin(2 * np.pi * fr[i] * t) for i in range(len(fr)))
    y = shape(force + x, np.fft.rfft(ir))
    y /= rms(y)
    return y + 0.35 * shape(rng.standard_normal(n), bp(f, 3200, 0.7))

def cone(rng):
    """Hollow plastic."""
    n = int(0.4 * SR)
    y = ring(crackle(n, rng, 0, 0.05, 6, 0.012, 0.0016), panel(rng, 16, 170, 1500, 0.02), n)
    y2 = ring(crackle(n, rng, 0.09, 0.2, 5, 0.06, 0.0012), panel(rng, 16, 220, 1700, 0.016), n)
    return y / rms(y) + 0.4 * y2 / rms(y2)

def board(rng):
    """A plank or post."""
    n = int(0.45 * SR)
    y = ring(crackle(n, rng, 0, 0.03, 5, 0.006, 0.0010), panel(rng, 12, 210, 2100, 0.03), n)
    snap = crackle(n, rng, 0, 0.05, 40, 0.010, 0.0002)
    return y / rms(y) + 0.35 * shape(snap, hp(freqs(n), 700)) / rms(snap)

def gear(rng):
    """Dog teeth and linkage: two clacks and the driveline taking up."""
    n = int(0.26 * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for at, a in ((0.004, 0.7), (0.052 + rng.uniform(0, 0.02), 1.0)):
        x = crackle(n, rng, at, 0.01, 6, 0.0015, 0.0006)
        z = ring(x, panel(rng, 26, 260, 3400, 0.010), n)
        y += a * z / np.abs(z).max()
    th = np.sin(2 * np.pi * 74 * t) * np.exp(-np.maximum(0, t - 0.055) / 0.035) * (t > 0.055)
    return y + 0.8 * th

def thump(rng, hard):
    """Suspension over a bump; hard is the bump stop."""
    n = int(0.42 * SR)
    t = np.arange(n) / SR
    f = freqs(n)
    y = np.sin(2 * np.pi * np.cumsum(62 + 40 * np.exp(-t / 0.02)) / SR) * np.exp(-t / 0.06) * (1 - np.exp(-t / 0.003))
    y += 0.5 * shape(rng.standard_normal(n) * np.exp(-t / 0.03), bp(f, 170, 1.2))
    if hard:
        z = ring(crackle(n, rng, 0.004, 0.03, 9, 0.006, 0.0009), panel(rng, 40, 180, 2300, 0.028), n)
        y += 0.5 * z / np.abs(z).max()
    return y

def valve(rng):
    """Turbo pressure let go when the throttle shuts, with the compressor fluttering."""
    n = int(0.62 * SR)
    t = np.arange(n) / SR
    f = freqs(n)
    fl = 1 + 0.75 * np.sin(2 * np.pi * np.cumsum(34 - 22 * t) / SR) * np.exp(-t / 0.35)
    env = (1 - np.exp(-t / 0.012)) * np.exp(-t / 0.15) * fl
    y = shape(rng.standard_normal(n) * env, bp(f, 2100, 0.9) + 0.6 * bp(f, 5200, 1.2))
    return y * np.minimum(1, (n - np.arange(n)) / (0.1 * SR))

def horn(n):
    """Two disc horns a third apart; brassy because the diaphragm hits its stop."""
    t = np.arange(n) / SR
    T = n / SR
    y = np.zeros(n)
    for f0 in (415, 520):
        fr = round(f0 * T) / T
        s = np.sin(2 * np.pi * fr * t)
        y += np.tanh(3.2 * s + 0.9) 
    f = freqs(n)
    y -= y.mean()
    return shape(y, hp(f, 300) * lp(f, 4200, 1) * (1 + 1.6 * bp(f, 2300, 2.5)))

def write_wav(path, x):
    w = wave.open(path, 'wb')
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    w.close()

PAD = int(0.11 * SR)

def main(work):
    os.makedirs(work, exist_ok=True)
    N = int(3.4 * SR)
    R = lambda k: np.random.default_rng(k)
    loops = {
        # light: one or two tires singing at the limit. hard: a full slide. lock: all four, stopped or spinning.
        'squeal1': (squeal(N, R(1), [(905, 1.0), (962, 0.5)], 0.75, 0.25), 0.16),
        'squeal2': (squeal(N, R(2), [(742, 1.0), (781, 0.8), (1010, 0.35)], 0.95, 0.7), 0.18),
        'squeal3': (squeal(N, R(3), [(588, 1.0), (655, 0.8), (823, 0.5), (505, 0.5)], 1.7, 1.3), 0.18),
        'road': (road(N, R(4)), 0.12),
        'wind': (wind(N, R(5)), 0.12),
        'gravel': (stones(N, R(6), 1500, 900, 7000, 2.1, 0.0016) + 0.45 * stones(N, R(7), 260, 120, 1100, 2.4, 0.007), 0.13),
        'dirt': (shape(stones(N, R(8), 900, 500, 3200, 2.4, 0.0016), lp(freqs(N), 2400, 1)) + 0.9 * stones(N, R(9), 260, 70, 620, 2.6, 0.012), 0.13),
        'slide': (stones(N, R(10), 4200, 1100, 9000, 2.0, 0.0012) + 0.10 * shape(R(11).standard_normal(N), bp(freqs(N), 1500, 0.5)), 0.15),
        'scrape': (scrape(N, R(12)), 0.16),
        'horn': (horn(int(1.0 * SR)), 0.16),
    }
    shots = {
        'light': [(crash(R(20 + k), 0.06 + 0.05 * k), 0.75) for k in range(4)],
        'mid': [(crash(R(30 + k), 0.38 + 0.06 * k), 0.88) for k in range(4)],
        'heavy': [(crash(R(40 + k), 0.85 + 0.05 * k), 0.96) for k in range(3)],
        'glass': [(glass(R(50 + k), int(1.0 * SR), 0.004, 150), 0.6) for k in range(3)],
        'cone': [(cone(R(60 + k)), 0.6) for k in range(3)],
        'board': [(board(R(70 + k)), 0.7) for k in range(3)],
        'gear': [(gear(R(80 + k)), 0.6) for k in range(3)],
        'thump': [(thump(R(90 + k), False), 0.7) for k in range(3)],
        'stop': [(thump(R(95 + k), True), 0.8) for k in range(2)],
        'valve': [(valve(R(100 + k)), 0.5) for k in range(2)],
    }
    parts, at = [head()], SR // 4
    man = {'rate': SR, 'mark': MARK, 'loops': {}, 'shots': {}}
    for name, (x, level) in loops.items():
        x = x / loud(x) * level
        x = np.tanh(x * 1.1) / 1.1
        man['loops'][name] = [at + PAD, len(x)]
        y = np.concatenate([x[-PAD:], x, x[:PAD]])
        parts.append(y); at += len(y)
    for name, takes in shots.items():
        man['shots'][name] = []
        for x, level in takes:
            x = x / np.abs(x).max() * level
            man['shots'][name].append([at, len(x)])
            parts += [x, np.zeros(SR // 40)]; at += len(x) + SR // 40
    x = np.concatenate(parts)
    wav = os.path.join(work, 'foley.wav')
    write_wav(wav, x)
    json.dump(man, open(os.path.join(work, 'foley.json'), 'w'))
    out = os.path.join(os.path.dirname(__file__), '..', '..', 'client', 'public', 'assets', 'crumple', 'sfx')
    os.makedirs(out, exist_ok=True)
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '80000', wav, os.path.join(out, 'foley.m4a')], check=True)
    json.dump(man, open(os.path.join(out, 'foley.json'), 'w'), separators=(',', ':'))
    print(f'foley {len(x) / SR:.0f} s, {os.path.getsize(os.path.join(out, "foley.m4a")) // 1024} KB')

if __name__ == '__main__':
    main(sys.argv[1])
