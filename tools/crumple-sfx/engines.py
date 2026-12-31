"""Engine sounds for Crumple Zone, simulated offline.

  python3 tools/crumple-sfx/engines.py <work dir> [engine...]

Each engine is worked out from its layout: every cylinder's exhaust event is placed on the crank by
firing order, given a blowdown burst and a pushed-out remainder with cycle-to-cycle variation, and
sent through its own header pipe, its bank's collector, a silencer and a tail pipe. Pipes are solved
in the frequency domain with their reflections, so a V8 with two uneven banks burbles because the
physics does, not because of an effect. Intake roar, valve gear, turbo and the open air follow.

The output per engine is one sheet of seamless loops (a whole number of engine cycles each), on and
off the throttle at steps of 13 % in revs, plus pops for a lifted throttle. Loops start at the same
crank angle, so the game can keep neighbours in step while it blends them. Positions are in samples.
Only numpy is needed; afconvert packs the sheets to AAC.
"""
import json, os, subprocess, sys, wave
import numpy as np

SR = 32000
C0 = 480.0  # speed of sound in hot exhaust gas, m/s
CA = 343.0

# firing: crank angle (deg, of 720) of each cylinder's exhaust event, and its exhaust bank.
ENG = {
  # Cross-plane V8, twin sport exhaust with a crossover: uneven pulses in each bank.
  'v8gt':   dict(cyl=[(0,0),(90,1),(180,0),(270,0),(360,1),(450,0),(540,1),(630,1)], idle=850, red=7200, header=(.62,.10), sec=1.7, tail=.75, muffle=2600, silence=.42, cross=.35, intake=.55, intakeF=(120,410), mech=.16, rough=.055, bright=1.0, low=1.15),
  # The same layout, long restrictive truck pipes.
  'v8truck':dict(cyl=[(0,0),(90,1),(180,0),(270,0),(360,1),(450,0),(540,1),(630,1)], idle=650, red=6000, header=(.42,.18), sec=2.9, tail=1.1, muffle=1250, silence=.62, cross=.5, intake=.5, intakeF=(85,300), mech=.22, rough=.07, bright=.6, low=1.5),
  # 72-degree V10, equal-length headers, near-open exhaust.
  'v10':    dict(cyl=[(72*k, k%2) for k in range(10)], idle=950, red=8500, header=(.55,.03), sec=1.0, tail=.45, muffle=5200, silence=.22, cross=.25, intake=.8, intakeF=(210,640), mech=.14, rough=.035, bright=1.5, low=.8),
  # Flat-plane V8: a pulse from each side in turn, so both pipes sing like a pair of fours.
  'v8flat': dict(cyl=[(90*k, k%2) for k in range(8)], idle=900, red=9000, header=(.5,.03), sec=1.05, tail=.45, muffle=4600, silence=.26, cross=.12, intake=.65, intakeF=(190,600), mech=.15, rough=.04, bright=1.4, low=.95, turbo=.5),
  # 60-degree V12: twelve small, perfectly even pulses. Smooth low down, a howl on top.
  'v12':    dict(cyl=[(60*k, k%2) for k in range(12)], idle=900, red=9400, header=(.6,.02), sec=.95, tail=.4, muffle=5600, silence=.2, cross=.3, intake=.85, intakeF=(230,700), mech=.13, rough=.03, bright=1.55, low=.85),
  # W16 with four turbos: a dense, deep roar with the top taken off by the turbines.
  'w16':    dict(cyl=[(45*k, k%2) for k in range(16)], idle=750, red=6800, header=(.4,.12), sec=1.9, tail=.9, muffle=2100, silence=.45, cross=.4, intake=.6, intakeF=(110,340), mech=.18, rough=.05, bright=.95, low=1.45, turbo=1),
  # Twin-turbo V6 sports car: even fire, three to a side, short pipes.
  'v6turbo':dict(cyl=[(120*k, k%2) for k in range(6)], idle=800, red=8000, header=(.38,.08), sec=1.35, tail=.5, muffle=3300, silence=.34, cross=.2, intake=.5, intakeF=(150,500), mech=.17, rough=.045, bright=1.2, low=1.1, turbo=1),
  # Flat six, free-breathing: intake howl over a hard-edged exhaust.
  'flat6':  dict(cyl=[(120*k, k%2) for k in range(6)], idle=900, red=9000, header=(.58,.03), sec=.9, tail=.4, muffle=5000, silence=.24, cross=.45, intake=.95, intakeF=(200,560), mech=.24, rough=.04, bright=1.5, low=.95),
  # Turbo straight six: all six into one pipe.
  'i6turbo':dict(cyl=[(120*k, 0) for k in range(6)], idle=800, red=7600, header=(.42,.10), sec=2.0, tail=.6, muffle=2900, silence=.38, cross=0, intake=.55, intakeF=(140,480), mech=.17, rough=.04, bright=1.1, low=1.15, turbo=1),
  # Electric motor and reduction gear: no pulses at all, see render_electric().
  'electric': dict(cyl=[(0,0)], idle=500, red=18000, header=(.3,0), sec=1, tail=.4, muffle=3000, silence=.5, cross=0, intake=0, intakeF=(100,300), mech=0, rough=0, bright=1, low=1, step=1.2),
  # Turbo four with a sport exhaust.
  'i4turbo':dict(cyl=[(0,0),(180,0),(360,0),(540,0)], idle=800, red=6800, header=(.32,.14), sec=2.2, tail=.6, muffle=2300, silence=.45, cross=0, intake=.45, intakeF=(150,520), mech=.2, rough=.05, bright=.95, low=1.1, turbo=1),
  # Family four, quiet.
  'i4':     dict(cyl=[(0,0),(180,0),(360,0),(540,0)], idle=750, red=6500, header=(.36,.12), sec=2.7, tail=.5, muffle=1300, silence=.6, cross=0, intake=.7, intakeF=(115,380), mech=.3, rough=.05, bright=.6, low=1.0),
  # V6 turbo SUV: even fire, each bank of three into its own pipe.
  'v6':     dict(cyl=[(0,0),(120,1),(240,0),(360,1),(480,0),(600,1)], idle=700, red=6400, header=(.4,.12), sec=2.5, tail=.6, muffle=1700, silence=.52, cross=.45, intake=.55, intakeF=(110,360), mech=.2, rough=.05, bright=.75, low=1.2, turbo=.6),
  # Direct-injection diesel van: clatter from the combustion itself.
  'diesel': dict(cyl=[(0,0),(180,0),(360,0),(540,0)], idle=700, red=4800, header=(.35,.15), sec=3.2, tail=.9, muffle=900, silence=.66, cross=0, intake=.4, intakeF=(90,260), mech=.34, rough=.06, bright=.5, low=1.25, turbo=.8, knock=1.0),
}

def spectrum_noise(n, rng):
    return rng.standard_normal(n)

def shape(x, H):
    return np.fft.irfft(np.fft.rfft(x) * H, len(x))

def band(f, lo, hi, order=2):
    """Gentle band-pass magnitude."""
    a = (f / lo) ** order / np.sqrt(1 + (f / lo) ** (2 * order)) if lo else 1.0
    b = 1 / np.sqrt(1 + (f / hi) ** (2 * order)) if hi else 1.0
    return a * b

def peak(f, f0, q, gain):
    """Resonance with its phase."""
    s = 1j * f / f0
    return 1 + gain * (s / q) / (1 + s / q + s * s)

def exhaust_path(f, L1, e, spread):
    """From one exhaust valve to the air behind the car."""
    w = 2 * np.pi * f
    # Wall and gas losses grow with frequency.
    loss = lambda L: np.exp(-L * (0.035 + 0.0021 * np.sqrt(np.maximum(f, 1))))
    d1 = np.exp(-1j * w * L1 / C0) * loss(L1)
    r_valve, r_coll = 0.72, -0.46
    H = d1 / (1 - r_valve * r_coll * d1 * d1)
    L2 = e['sec']
    d2 = np.exp(-1j * w * L2 / C0) * loss(L2)
    H = H * d2 / (1 - 0.38 * 0.45 * d2 * d2)
    # Silencer: an expansion chamber's comb plus packing that eats the top.
    lc = 0.42
    k = w * lc / C0
    m = 1 + 7 * e['silence']
    chamber = 1 / (np.cos(k) + 0.5j * (m + 1 / m) * np.sin(k))
    pack = 1 / (1 + (f / e['muffle']) ** 2) ** (0.35 + 0.55 * e['silence'])
    H = H * (chamber * e['silence'] + (1 - e['silence'])) * pack
    # Tail pipe with an open end: reflects lows, lets highs out.
    L3 = e['tail'] * spread
    d3 = np.exp(-1j * w * (L3 + 0.02) / C0) * loss(L3)
    ka = w * 0.035 / CA
    r_open = -np.exp(-0.5 * np.minimum(ka, 6) ** 2) * 0.92
    H = H * (1 + r_open) * d3 / (1 - r_open * 0.35 * d3 * d3)
    return H

def air(f, rng, n):
    """Ground bounce and a short outdoor tail, so it sounds recorded and not computed."""
    w = 2 * np.pi * f
    H = 1 + 0.42 * np.exp(-1j * w * 0.0031) / (1 + (f / 5000) ** 2) + 0.2 * np.exp(-1j * w * 0.0117) / (1 + (f / 2600) ** 2)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t / 0.045) * (t < 0.4)
    ir[: int(0.006 * SR)] = 0
    R = np.fft.rfft(ir) / np.sqrt((ir ** 2).sum())
    return H + 0.26 * R / (1 + (f / 2400) ** 2)

def seconds(rpm):
    """Slow loops run longer, or the ear starts to recognise the idle."""
    return 3.2 if rpm < 1100 else 2.4 if rpm < 1900 else 1.7

def render(e, rpm, load, seed):
    """One loop. Returns samples whose length is a whole number of engine cycles."""
    rng = np.random.default_rng(seed)
    cyc = 120.0 / rpm                      # seconds per 720 degrees
    cycles = max(6, int(round(seconds(rpm) / cyc)))
    n = int(round(cycles * cyc * SR))
    f = np.fft.rfftfreq(n, 1 / SR)
    per = n / cycles                       # samples per cycle (the tiny rounding is a pitch error under 0.01 %)
    t = np.arange(n)
    N = len(e['cyl'])
    revs = rpm / e['red']
    out = np.zeros(n)
    flowmix = np.zeros(n)
    banks = [np.zeros(n), np.zeros(n)]
    lift = 1 - load
    # Cylinders are never identical: fixed trim per cylinder, plus luck every cycle.
    trim = 1 + 0.07 * rng.standard_normal(N)
    L1 = e['header'][0] * (1 + e['header'][1] * rng.uniform(-1, 1, N))
    vary = e['rough'] * (1 + 1.6 * lift + 1.8 * max(0, 0.25 - revs) * 4 * lift)
    travel = np.exp(2j * np.pi * f * (e['header'][0] + e['sec'] + e['tail']) / C0)
    for c, (deg, bank) in enumerate(e['cyl']):
        # Exhaust event against crank angle: blowdown as the valve cracks open, then the piston's push.
        pos = (t / per * 720.0 - deg) % 720.0
        k = np.floor((t / per * 720.0 - deg) / 720.0).astype(int) % cycles
        amp = np.maximum(0.05, trim[c] * (1 + vary * rng.standard_normal(cycles)))
        jit = rng.standard_normal(cycles) * (0.8 + 2.2 * lift)   # degrees of late / early burning
        pos = (pos - jit[k]) % 720.0
        blow_deg = 0.0016 * rpm * 6 * (0.7 + 0.5 * revs) + 9     # blowdown lasts a fixed time, so more degrees at speed
        rise = 1 - np.exp(-pos / (3.0 + 4.5 * revs))
        blow = rise * np.exp(-pos / blow_deg)
        push = np.where(pos < 215, np.sin(np.pi * np.clip(pos / 215, 0, 1)) ** 2, 0)
        p = (0.10 + 0.95 * load) * blow + (0.10 + 0.16 * load) * push
        # On the overrun the cylinder is under vacuum: gas rushes back in first.
        p = p - lift * 0.16 * np.exp(-pos / (blow_deg * 0.6)) * rise
        p = p * amp[k]
        H = exhaust_path(f, L1[c], e, 1.0 + 0.09 * bank) * travel
        q = shape(p - p.mean(), H)
        banks[bank] += q
        flowmix += np.abs(p) ** 1.4
        if e.get('knock'):
            # Diesel: the charge lights all at once and rings the block.
            kp = (pos - 545) % 720.0       # near top dead centre, before this cylinder's exhaust event
            ring = np.exp(-kp / (rpm * 6 * 0.0009)) * (rng.uniform(0.6, 1.3, cycles)[k])
            burst = ring * rng.standard_normal(n)
            out += 0.030 * e['knock'] * (0.55 + 0.6 * load) * shape(burst, band(f, 900, 3600) * np.abs(peak(f, 1750, 5, 1.4) * peak(f, 2900, 7, 1.0)))
    x = e['cross']
    a, b = banks[0] + x * banks[1], banks[1] + x * banks[0]
    pipe = a + 0.86 * b if N > 4 else banks[0] + banks[1]
    # Strong waves steepen on the way down the pipe: the crests travel faster than the troughs and
    # catch up, which is where an engine's rasp under load comes from.
    s = np.sqrt((pipe ** 2).mean()) + 1e-9
    y = pipe / s
    soft = shape(y, 1 / (1 + (f / 1500) ** 4))
    steep = (0.42 + 0.63 * load) * e['bright'] * (0.35 + 0.75 * revs) * 0.00019 * SR
    y = np.interp(t + steep * np.clip(soft, -2.5, 3.5), np.arange(-64, n + 64), np.concatenate([y[-64:], y, y[:64]]))
    y = np.where(y > 0, y * 1.12, y * 0.9)
    y -= y.mean()
    # Air, bodywork and microphone take the deepest and the very highest parts.
    y = shape(y, band(f, 74, None) * (1 + (f / 420) ** 1.0) / (1 + (f / 900) ** 1.0) / (1 + (f / (2600 + 4200 * e['bright'] * (0.35 + 0.65 * revs))) ** 2) ** 0.75)
    # Turbulence: hiss that breathes with the pulses.
    env = flowmix / (flowmix.mean() + 1e-9)
    hiss = shape(rng.standard_normal(n) * env ** 1.2, band(f, 700, 2400 + 1800 * revs, 1) / (1 + (f / 6500) ** 2))
    hiss /= np.sqrt((hiss ** 2).mean()) + 1e-9
    y = y / (np.sqrt((y ** 2).mean()) + 1e-9)
    y = y + hiss * (0.05 + 0.13 * load * (0.4 + revs)) * (0.6 + 0.5 * e['bright'])
    # Intake: the opposite stroke, through the runner and the airbox.
    ip = np.zeros(n)
    for c, (deg, bank) in enumerate(e['cyl']):
        pos = (t / per * 720.0 - deg - 230) % 720.0
        ip -= trim[c] * np.where(pos < 225, np.sin(np.pi * np.clip(pos / 225, 0, 1)) ** 1.4, 0)
    f1, f2 = e['intakeF']
    ih = peak(f, f1 * (0.8 + 0.4 * revs), 2.2, 1.6) * peak(f, f2, 2.6, 2.2) * band(f, 60, 1500)
    nz = rng.standard_normal(n) * (np.abs(ip) / (np.abs(ip).mean() + 1e-9))
    iy = shape(ip - ip.mean(), ih)
    iy /= np.sqrt((iy ** 2).mean()) + 1e-9
    inz = shape(nz, band(f, 250, 2200, 1))
    inz /= np.sqrt((inz ** 2).mean()) + 1e-9
    y = y + e['intake'] * (0.10 + 0.62 * load) * (0.35 + 0.65 * revs) * (iy + 0.22 * inz)
    # Valve gear: two light taps per cylinder and cycle, and the chain's whine.
    taps = np.zeros(n)
    for c, (deg, bank) in enumerate(e['cyl']):
        for off in (20, 385):
            pos = (t / per * 720.0 - deg - off - 3 * trim[c]) % 720.0
            taps += trim[c] * np.exp(-pos / (rpm * 6 * 0.00045))
    tp = shape(rng.standard_normal(n) * taps, band(f, 1600, 6500) * np.abs(peak(f, 3300, 6, 1.2)))
    tp /= np.sqrt((tp ** 2).mean()) + 1e-9
    whine = np.sin(2 * np.pi * (cycles * 23) * t / n + 0.5 * np.sin(2 * np.pi * cycles * t / n)) + 0.5 * np.sin(2 * np.pi * (cycles * 37) * t / n)
    y = y + e['mech'] * (0.30 - 0.12 * load) * (0.7 + 0.5 * revs) * (tp + 0.12 * whine * revs)
    # The road, the wall opposite, the microphone.
    y = shape(y, air(f, np.random.default_rng(5), n) * (1 + (e['low'] - 1) / (1 + (f / 170) ** 2)))
    y /= np.sqrt((y ** 2).mean()) + 1e-9
    y = np.tanh(y * 0.2) / 0.2
    y = shape(y, band(f, 52, None))
    # Level by ear, not by meter: A-weighting, so a deep idle is as present as a howling redline.
    aw = (12194 ** 2 * f ** 4) / ((f ** 2 + 20.6 ** 2) * np.sqrt((f ** 2 + 107.7 ** 2) * (f ** 2 + 737.9 ** 2)) * (f ** 2 + 12194 ** 2)) * 1.2589
    loud = shape(y, 0.35 + 0.65 * aw)
    return y / (np.sqrt((loud ** 2).mean()) + 1e-9)

def render_electric(e, rpm, load, seed):
    """Magnetic whine at multiples of shaft speed, two gear meshes, and a little air. Whole cycles, like the rest."""
    rng = np.random.default_rng(seed)
    cyc = 120.0 / rpm
    cycles = max(6, int(round((2.6 if rpm < 1900 else 1.7) / cyc)))
    n = int(round(cycles * cyc * SR))
    f = np.fft.rfftfreq(n, 1 / SR)
    t = np.arange(n) / n * cycles * 2      # shaft turns
    revs = rpm / e['red']
    wob = 0.10 * np.sin(np.pi * t) + 0.05 * np.sin(2 * np.pi * t * 0.5 + 1)
    y = np.zeros(n)
    # Orders of the shaft: pole passing, slots, first and second gear mesh.
    for order, level in ((4, .55), (8, .8), (12, .5), (24, .34), (48, .16), (9.5, .42), (19, .16), (3.5, .3)):
        hz = order * rpm / 60
        if hz > SR * .42:
            continue
        # The ear and the body panels favour the middle.
        g = level * (hz / 900) ** .5 / (1 + (hz / 2600) ** 1.7)
        y += g * (0.35 + 0.65 * load) * np.sin(2 * np.pi * order * t + wob * order ** .5 + order)
    # Inverter hash, stronger under load, and the rush of the reduction gear.
    hiss = shape(rng.standard_normal(n), band(f, 500, 2600 + 2500 * revs, 1))
    hiss /= np.sqrt((hiss ** 2).mean()) + 1e-9
    y = y / (np.sqrt((y ** 2).mean()) + 1e-9) + hiss * (0.10 + 0.12 * load) * (0.4 + revs)
    y = shape(y, 1 + 0.25 * (air(f, np.random.default_rng(5), n) - 1))
    y = shape(y, band(f, 60, None))
    aw = (12194 ** 2 * f ** 4) / ((f ** 2 + 20.6 ** 2) * np.sqrt((f ** 2 + 107.7 ** 2) * (f ** 2 + 737.9 ** 2)) * (f ** 2 + 12194 ** 2)) * 1.2589
    loud = shape(y, 0.35 + 0.65 * aw)
    return y / (np.sqrt((loud ** 2).mean()) + 1e-9)

def pops(e, seed):
    """Unburnt fuel lighting in the pipe when the throttle shuts: single hard pulses, singly and in runs."""
    rng = np.random.default_rng(seed)
    n = int(0.62 * SR)
    f = np.fft.rfftfreq(2 * n, 1 / SR)
    x = np.zeros(2 * n)
    at = 0.01
    for _ in range(rng.integers(1, 6)):
        i = int(at * SR)
        w = rng.uniform(0.0004, 0.0011)
        m = np.arange(int(0.012 * SR)) / SR
        x[i : i + len(m)] += rng.uniform(0.4, 1.0) * (np.exp(-m / w) - 0.55 * np.exp(-m / (w * 3.2)))
        at += rng.uniform(0.035, 0.11)
    H = exhaust_path(f, e['header'][0] * 0.5, dict(e, silence=e['silence'] * 0.5, muffle=e['muffle'] * 1.8), 1)
    y = shape(x, H * air(f, np.random.default_rng(5), 2 * n))[:n]
    y = np.tanh(y / (np.abs(y).max() + 1e-9) * 2.2)
    y *= np.minimum(1, (n - np.arange(n)) / (0.12 * SR))
    return y / np.abs(y).max()

def write_wav(path, x):
    w = wave.open(path, 'wb')
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
    w.close()

def head():
    """Silence with one click in it: the game finds the click and so knows any delay a decoder added."""
    x = np.zeros(SR // 4)
    x[MARK - 1 : MARK + 2] = (0.4, 0.8, 0.4)
    return x

MARK = SR // 10
STEP = 1.13
PAD = int(0.11 * SR)  # wrapped margin either side of a loop: survives any encoder delay

def build(name, work):
    e = ENG[name]
    sheet, loops = [head()], []
    at = len(sheet[0])
    r = e['idle'] * 0.97
    i = 0
    while r < e['red'] * 1.07:
        for on in (1, 0):
            y = (render_electric if name == 'electric' else render)(e, r, 1.0 if on else 0.0, 1000 + i * 2 + on) * (0.17 if on else 0.13)
            y = np.concatenate([y[-PAD:], y, y[:PAD]])
            cyc = max(6, int(round(((2.6 if r < 1900 else 1.7) if name == 'electric' else seconds(r)) / (120.0 / r))))
            loops.append([on, round(cyc * 120 * SR / (len(y) - 2 * PAD), 2), at + PAD, len(y) - 2 * PAD, cyc])
            sheet.append(y); at += len(y)
        r *= e.get('step', STEP)
        i += 1
    shots = []
    for k in range(5):
        y = pops(e, 50 + k) * 0.6
        shots.append([at, len(y)])
        sheet += [y, np.zeros(SR // 50)]; at += len(y) + SR // 50
    x = np.concatenate(sheet)
    wav = os.path.join(work, f'{name}.wav')
    write_wav(wav, x)
    out = os.path.join(os.path.dirname(__file__), '..', '..', 'client', 'public', 'assets', 'crumple', 'sfx')
    os.makedirs(out, exist_ok=True)
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '72000', wav, os.path.join(out, f'{name}.m4a')], check=True)
    json.dump({'rate': SR, 'mark': MARK, 'loops': loops, 'pops': shots}, open(os.path.join(out, f'{name}.json'), 'w'), separators=(',', ':'))
    print(name, f'{len(loops)} loops, {len(x) / SR:.0f} s, {os.path.getsize(os.path.join(out, name + ".m4a")) // 1024} KB')

if __name__ == '__main__':
    work = sys.argv[1]
    os.makedirs(work, exist_ok=True)
    for name in sys.argv[2:] or ENG:
        build(name, work)
