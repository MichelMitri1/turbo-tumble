"""Windfall's surfaces, painted from scratch: every one tiles, and has albedo, normal and a packed AO/roughness/height map.
   python textures.py <outDir> <name> [name…]      (numpy only; Blender's own python works)"""
import sys, os, zlib, struct
import numpy as np
N = 1024
f = np.fft.fftfreq(N) * N
FX, FY = np.meshgrid(f, f)
Y, X = np.mgrid[0:N, 0:N].astype(np.float32)

def norm(a, lo=0.5, hi=99.5):
    p, q = np.percentile(a, [lo, hi]); return np.clip((a - p) / (q - p + 1e-9), 0, 1).astype(np.float32)
def noise(seed, lo=1, hi=512, beta=1.6, ax=1.0, ay=1.0):
    """Fractal noise made in frequency space, so it wraps. ax/ay stretch it."""
    r = np.hypot(FX * ax, FY * ay); r[0, 0] = 1
    F = np.fft.fft2(np.random.default_rng(seed).normal(size=(N, N))) * r ** -beta * ((r >= lo) & (r <= hi))
    F[0, 0] = 0
    return norm(np.fft.ifft2(F).real)
def blur(a, s):
    return np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * (np.pi * s / N) ** 2 * (FX ** 2 + FY ** 2))).real.astype(np.float32)
def warp(a, dx, dy):
    x, y = (X + dx) % N, (Y + dy) % N
    i, j = np.floor(x).astype(int), np.floor(y).astype(int); u, v = x - i, y - j
    i %= N; j %= N; i1, j1 = (i + 1) % N, (j + 1) % N
    return (a[j, i] * (1 - u) * (1 - v) + a[j, i1] * u * (1 - v) + a[j1, i] * (1 - u) * v + a[j1, i1] * u * v).astype(np.float32)
def cells(seed, nx, ny=None, jit=0.9, dx=0, dy=0):
    """Worley cells: nearest distance, gap to the second nearest, and a random value per cell."""
    ny = ny or nx; g = np.random.default_rng(seed)
    px, py, pv = 0.5 + (g.random((ny, nx)) - 0.5) * jit, 0.5 + (g.random((ny, nx)) - 0.5) * jit, g.random((ny, nx))
    x, y = ((X + dx) % N) * nx / N, ((Y + dy) % N) * ny / N; ci, cj = np.floor(x).astype(int), np.floor(y).astype(int)
    d1 = np.full((N, N), 9.0, np.float32); d2 = d1.copy(); v = np.zeros((N, N), np.float32)
    for oj in (-1, 0, 1):
        for oi in (-1, 0, 1):
            i, j = ci + oi, cj + oj; a, b = i % nx, j % ny
            d = np.hypot(i + px[b, a] - x, j + py[b, a] - y); near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d)); v = np.where(near, pv[b, a], v); d1 = np.where(near, d, d1)
    return d1, d2 - d1, v.astype(np.float32)
def step(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1); return (t * t * (3 - 2 * t)).astype(np.float32)
def ramp(v, *stops):
    ps = [s[0] for s in stops]; cs = np.array([[int(s[1][k:k + 2], 16) / 255 for k in (0, 2, 4)] for s in stops])
    return np.stack([np.interp(v, ps, cs[:, k]) for k in range(3)], -1).astype(np.float32)
def mix(a, b, m):
    return a + (b - a) * (m[..., None] if m.ndim == 2 and a.ndim == 3 else m)
def png(path, a):
    a = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8); h, w = a.shape[:2]; c = a.shape[2]
    raw = np.concatenate([np.zeros((h, 1), np.uint8), a.reshape(h, -1)], 1).tobytes()
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, {3: 2, 4: 6}[c], 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 1)) + ch(b'IEND', b''))
def save(out, name, col, h, rough, relief, ao=1.0):
    """relief: height range in texels."""
    z = h * relief
    dx, dy = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) / 2, (np.roll(z, -1, 0) - np.roll(z, 1, 0)) / 2
    l = np.sqrt(dx * dx + dy * dy + 1)
    occ = np.clip(1 - ao * (np.maximum(0, blur(h, 5) - h) * 1.7 + np.maximum(0, blur(h, 22) - h) * 1.2), 0.12, 1)
    png(f'{out}/{name}-c.png', col * (0.62 + 0.38 * occ)[..., None])
    png(f'{out}/{name}-n.png', np.stack([-dx / l, dy / l, 1 / l], -1) * 0.5 + 0.5)
    png(f'{out}/{name}-m.png', np.stack([occ, np.broadcast_to(rough, h.shape), h], -1))

def strokes(seed, count, length, width, lean=0.0, curl=0.5):
    """Blades laid over one another, highest on top. Returns height, a value per blade, and the position along it."""
    g = np.random.default_rng(seed); K, S = count, 26
    x0, y0, a = g.random(K) * N, g.random(K) * N, g.random(K) * 6.283 * (1 - lean) + lean * 1.2
    L, z0, val, c = length * (0.55 + g.random(K) * 0.8), g.random(K), g.random(K), (g.random(K) - 0.5) * curl * 2
    P, H, V, T = [], [], [], []
    for s in range(S):
        t = s / (S - 1); ang = a + c * t
        cx, cy = x0 + np.cos(ang) * L * t, y0 + np.sin(ang) * L * t; w = width * (1 - t ** 2.2)
        for o in np.linspace(-1, 1, 2 * int(np.ceil(width)) + 1):
            if abs(o) * width > w + 0.35: continue
            qx, qy = cx - np.sin(ang) * o * width, cy + np.cos(ang) * o * width
            P.append((np.round(qy).astype(int) % N) * N + np.round(qx).astype(int) % N)
            H.append(z0 * 0.6 + 0.4 * np.sin(t * 2.4) - abs(o) * 0.05); V.append(val); T.append(np.full(K, t))
    P, H, V, T = map(np.concatenate, (P, H, V, T)); o = np.argsort(H, kind='stable')
    h, v, t = np.zeros(N * N, np.float32), np.zeros(N * N, np.float32), np.zeros(N * N, np.float32)
    h[P[o]], v[P[o]], t[P[o]] = H[o], V[o], T[o]
    return norm(h.reshape(N, N), 0, 100), v.reshape(N, N), t.reshape(N, N)

def grass(o, name='grass', cols=(('26301a', '49592a', '7d8a3e', 'a9a85a')), seed=1, count=30000):
    h, v, t = strokes(seed, count, 62, 2.4); big = noise(seed + 1, 1, 14, 1.2)
    c = ramp(np.clip(v * 0.5 + t * 0.35 + big * 0.35 - 0.08, 0, 1), (0, cols[0]), (0.35, cols[1]), (0.72, cols[2]), (1, cols[3]))
    save(o, name, c * (0.6 + 0.5 * h)[..., None], h, 0.82 + 0.1 * v, 7)
def straw(o): grass(o, 'straw', ('4a3a1c', '8a6c30', 'c39c4c', 'e2c57c'), 11, 26000)
def dirt(o):
    b = noise(21, 1, 400, 1.35); d, e, v = cells(22, 26); peb = step(0.42, 0.2, d) * (v > 0.55); d2, _, v2 = cells(23, 70); g2 = step(0.45, 0.2, d2) * (v2 > 0.5)
    h = norm(b * 0.55 + peb * np.sqrt(np.clip(1 - (d / 0.45) ** 2, 0, 1)) * 0.5 + g2 * 0.14)
    c = ramp(norm(noise(24, 1, 200, 1.2) * 0.7 + b * 0.5), (0, '3d2c1f'), (0.45, '6b4f37'), (0.8, '8d6e4e'), (1, 'a88a66'))
    c = mix(c, ramp(v, (0, '6f665b'), (1, 'a59a88')), peb * 0.8); c = mix(c, ramp(v2, (0, '7a6a56'), (1, 'b3a48c')), g2 * 0.5)
    save(o, 'dirt', c, h, 0.93 - 0.12 * peb, 9)
def rock(o):
    w1, w2 = noise(31, 1, 30, 1.7) * 150, noise(32, 1, 30, 1.7) * 150
    d, e, v = cells(33, 5, 9, 1, w1, w2 * 0.5); d2, e2, v2 = cells(34, 13, 21, 1, w1 * 0.7, w2 * 0.4)
    strata = np.sin((Y + w2 * 0.45) / N * 2 * np.pi * 9 + noise(35, 1, 60) * 4) * 0.5 + 0.5
    h = norm(v * 0.55 + v2 * 0.25 + strata * 0.22 + noise(36, 2, 512, 1.25) * 0.5 - step(0.09, 0.0, e) * 0.5 - step(0.07, 0, e2) * 0.22)
    c = ramp(norm(v * 0.35 + strata * 0.35 + noise(37, 1, 300, 1.2) * 0.7), (0, '4b4640'), (0.4, '756c60'), (0.75, '9d9180'), (1, 'c2b59d'))
    c = mix(c, ramp(noise(38), (0, '5d6138'), (1, '8b8a52')), step(0.68, 0.9, noise(39, 1, 40, 1.4)) * 0.55)
    save(o, 'rock', c, h, 0.86, 26, 1.2)
def sand(o):
    w = noise(41, 1, 9, 1.6) * 130 + noise(42, 6, 60, 1.6) * 12
    r = (np.sin((Y + w) / N * 2 * np.pi * 20) * 0.5 + 0.5) ** 1.4
    h = norm(r * 0.7 * (0.4 + noise(43, 1, 8)) + noise(44, 30, 512, 0.5) * 0.18)
    save(o, 'sand', ramp(norm(noise(45, 1, 90, 1.2) * 0.6 + r * 0.4 + noise(46, 100, 512, 0.2) * 0.35), (0, 'b0905f'), (0.5, 'd3b684'), (1, 'ecd8ae')), h, 0.9, 7)
def snow(o):
    h = norm(noise(51, 1, 40, 1.9) + noise(52, 60, 512, 0.5) * 0.12)
    save(o, 'snow', ramp(norm(h + noise(53, 1, 300, 1) * 0.3), (0, 'b9cad8'), (0.5, 'dfe7ec'), (1, 'f8f8f4')), h, 0.62 + 0.2 * noise(54, 100, 512, 0.3), 14, 0.6)

def grid(nx, ny, gap, bond=0.5, seed=0, wob=0.0):
    """Courses of blocks: distance to the joint in texels, a value per block."""
    g = np.random.default_rng(seed); wx, wy = (noise(seed + 900, 2, 40, 1.5) - 0.5) * wob, (noise(seed + 901, 2, 40, 1.5) - 0.5) * wob
    y = ((Y + wy) % N) * ny / N; row = np.floor(y).astype(int) % ny
    x = ((X + wx + row * bond * N / nx) % N) * nx / N; col = np.floor(x).astype(int) % nx
    u, w = x - np.floor(x), y - np.floor(y)
    return np.minimum(np.minimum(u, 1 - u) * N / nx, np.minimum(w, 1 - w) * N / ny) - gap, g.random((ny, nx))[row, col].astype(np.float32), u, w
def brick(o):
    e, v, _, _ = grid(8, 24, 3.2, 0.5, 61, 5); chip = noise(62, 8, 200, 1.1); m = step(-0.5, 3.2, e - step(0.62, 0.95, chip) * 5)
    h = norm(m * (0.75 + v * 0.18) + noise(63, 6, 512, 0.9) * 0.22 * m + noise(64, 20, 512, 0.6) * 0.14)
    c = ramp(np.clip(v * 0.75 + noise(65, 2, 200, 1.1) * 0.3, 0, 1), (0, '8f8378'), (0.4, 'b7aaa0'), (0.8, 'd2c8bd'), (1, 'e6ded4'))
    c = mix(ramp(noise(66, 4, 512, 0.7), (0, '8c857b'), (1, 'b9b2a5')), c, m)
    save(o, 'brick', c * (0.82 + 0.18 * noise(67, 1, 6, 1.4))[..., None], h, 0.9 - 0.08 * m, 9, 1.1)
def setts(o):
    e, v, u, w = grid(9, 12, 4.5, 0.5, 71, 14); dome = np.clip(e / 30, 0, 1) ** 0.5
    h = norm(dome * (0.8 + v * 0.3) + noise(72, 8, 512, 1) * 0.16)
    c = ramp(np.clip(v * 0.7 + noise(73, 2, 300, 1.1) * 0.35, 0, 1), (0, '625c55'), (0.5, '8a8278'), (1, 'b2a898'))
    save(o, 'setts', mix(ramp(noise(74, 8, 512, 0.7), (0, '4b4035'), (1, '7a6b54')), c, step(0.02, 0.3, dome)), h, 0.86 - 0.2 * dome, 15, 1.2)
def planks(o):
    """Sawn boards, the grain running their length, with a few knots the grain flows round."""
    e, v, u, w = grid(2, 12, 1.5, 0.37, 81, 0); off = (v * 977) % N; k, _, kv = cells(84, 4, 24, 0.8, off, 0); has = kv > 0.86
    bend = step(0.75, 0.0, k) * has; g = warp(noise(82, 3, 512, 1.1, 1.0, 0.05), off, off * 0.6 + bend * 9 + (noise(83, 1, 10, 1.5) - 0.5) * 22)
    ring = np.sin(g * 30) * 0.5 + 0.5; knot = step(0.22, 0.06, k) * has
    h = norm(step(-0.4, 2.8, e) * (0.8 + v * 0.1) + ring * 0.03 + g * 0.08 - knot * 0.04)
    c = ramp(np.clip(g * 0.42 + ring * 0.08 + v * 0.46, 0, 1), (0, '745236'), (0.4, '98714b'), (0.75, 'b68d61'), (1, 'cda97c'))
    save(o, 'planks', mix(c, np.zeros_like(c) + [0.30, 0.19, 0.11], knot * 0.6) * (0.42 + 0.58 * step(-1, 2, e))[..., None], h, 0.70 + 0.14 * g, 7)
def joinery(o):
    """Planed and painted timber for doors, frames and furniture: an even upright grain, brush marks, a little rubbing."""
    g = warp(noise(251, 4, 512, 1.0, 0.045, 1.0), (noise(252, 1, 8, 1.6) - .5) * 40, X * 0); f_ = noise(253, 40, 512, .5, .10, 1.0); rub = step(.74, .95, noise(254, 2, 220, 1.2, .5, 1.0))
    save(o, 'joinery', ramp(np.clip(g * .62 + f_ * .22 + noise(255, 1, 6, 1.4) * .16, 0, 1), (0, 'c9c1b5'), (.5, 'd8d1c6'), (1, 'e6e0d5')) * (1 - rub * .06)[..., None], norm(g * .7 + f_ * .3 - rub * .2), .48 + .14 * g + .12 * rub, .9, .12)
def limewash(o):
    """Clean indoor plaster: soft trowel sweeps under a coat of paint."""
    t = warp(noise(261, 2, 60, 1.7, .7, 1.0), (noise(262, 1, 6, 1.6) - .5) * 90, (noise(263, 1, 6, 1.6) - .5) * 90); f_ = noise(264, 30, 512, .6)
    save(o, 'limewash', ramp(np.clip(t * .8 + f_ * .2, 0, 1), (0, 'e0d9cd'), (1, 'ece7dc')), norm(t * .8 + f_ * .2), .84 - .08 * t, 1.5, .15)
def pressed(o):
    """Pressed ceiling: square coffers, a bead round each and a leafy boss in the middle."""
    x, y = (X * 2 / N) % 1 - .5, (Y * 2 / N) % 1 - .5; e = .5 - np.maximum(np.abs(x), np.abs(y)); r, t = np.hypot(x, y), np.arctan2(y, x)
    rib = step(.045, .030, e); cove = step(.045, .115, e) * step(.150, .125, e); bead = step(.012, .008, np.abs(e - .165)) * (.6 + .4 * np.sin((np.where(np.abs(x) > np.abs(y), y, x)) * 150))
    leaf = step(.02, .0, r - .185 * (.60 + .40 * np.abs(np.cos(t * 4)))) * (1 - r * 2.6); boss = step(.055, .035, r); corner = step(.02, 0, np.hypot(np.abs(x) - .285, np.abs(y) - .285) - .040)
    h = norm(rib * .8 + cove * .35 + bead * .35 + leaf * .55 + boss * .35 + corner * .35)
    save(o, 'pressed', ramp(np.clip(.55 + h * .3 + noise(271, 2, 200, 1.2) * .16, 0, 1), (0, 'bdb4a4'), (1, 'f3eee3')), h, .52, 11, 1.2)
def stripe(o):
    """Regency stripe: broad bands with pinstripes, and a sprig up the pale ones."""
    a = (X / N * 4) % 1; band = step(.0, .012, a) * step(.50, .488, a); pin = sum(step(.008, .004, np.abs(a - q)) for q in (.55, .95, .06, .44)); fib = noise(281, 60, 512, .3)
    x, y = a - .75, ((Y / N * 4 + np.floor(X / N * 4) * .5) % 1) - .5; stem = step(.010, .004, np.abs(x - .03 * np.sin(y * 14))) * step(.30, .28, np.abs(y)); dots = np.zeros_like(X)
    for i, q in enumerate((-.22, -.10, .02, .14)): s_ = 1 if i % 2 else -1; dots = np.maximum(dots, step(.034, .024, np.hypot((x - s_ * .055) * 1.0, (y - q - (x * s_) * .8) * 2.0)))
    dots = np.maximum(dots, step(.050, .040, np.hypot(x, y - .30))); p = np.clip(band * .55 + pin * .8 + np.maximum(stem, dots) * .85, 0, 1)
    save(o, 'stripe', ramp(np.clip(.74 - p * .36 + fib * .05 + noise(282, 1, 5, 1.4) * .12, 0, 1), (0, '938e86'), (1, 'f0ece2')), norm(p * .5 + fib * .16), .84 - .2 * p, 1.6, .4)
def copper(o):
    e, v, u, w = grid(3, 3, 2, 0, 91, 0); seam = step(-1, 5, e); lip = step(14, 8, e) * seam
    n = N / 3; rx, ry = np.abs((X % (n / 6)) - n / 12), np.minimum(Y % n, n - Y % n); rivet = step(6.5, 3.5, np.hypot(rx, ry - 19)) 
    dent = noise(92, 1, 14, 1.6); h = norm(seam * 0.6 + lip * 0.1 + rivet * 0.3 + dent * 0.25)
    pat = step(0.5, 0.78, noise(93, 1, 90, 1.25) * 0.75 + (1 - seam) * 0.3 + noise(94, 1, 512, 1, 1, 0.12) * 0.25)
    c = ramp(norm(noise(95, 2, 300, 1) * 0.6 + v * 0.5), (0, '7d4427'), (0.5, 'b0683c'), (1, 'd6935c'))
    save(o, 'copper', mix(c, ramp(noise(96, 4, 300, 1), (0, '3f7a70'), (1, '86b9a5')), pat * 0.85) * (0.45 + 0.55 * seam)[..., None], h, 0.38 + 0.42 * pat, 8)
def plaster(o):
    t = noise(101, 3, 300, 1.35); d, e, v = cells(102, 4, 4, 1, noise(103, 1, 40) * 160, noise(104, 1, 40) * 160); crack = step(0.022, 0.0, e) * step(0.62, 0.85, noise(105, 1, 6))
    stain = noise(106, 1, 200, 1.2, 1.0, 0.14)
    h = norm(t * 0.7 + noise(107, 40, 512, 0.5) * 0.2 - crack * 0.6)
    c = ramp(norm(t * 0.4 + stain * 0.7), (0, 'b3aa9c'), (0.35, 'd3cbbd'), (1, 'ece6da'))
    save(o, 'plaster', c * (1 - crack * 0.35)[..., None], h, 0.9, 5)
def tiles(o):
    e, v, u, w = grid(10, 10, 0, 0.5, 111, 0); curve = np.sqrt(np.clip(1 - ((u - 0.5) * 2) ** 2, 0, 1)); tail = step(0.0, 0.1, w)
    h = norm((curve * 0.55 + (1 - w) * 0.0 + w * 0.42) * (0.92 + v * 0.12) * (0.3 + 0.7 * tail) + noise(112, 8, 512, 1) * 0.07)
    c = ramp(np.clip(v * 0.75 + noise(113, 2, 300, 1.1) * 0.35, 0, 1), (0, '9a8a80'), (0.5, 'c8b8aa'), (1, 'efe3d6'))
    c = mix(c, ramp(noise(114), (0, '676b45'), (1, '93925f')), step(0.7, 0.92, noise(115, 2, 80, 1.3)) * 0.5)
    save(o, 'tiles', c * (0.45 + 0.55 * tail * (0.5 + 0.5 * curve))[..., None], h, 0.8, 22, 1.1)
def stone(o):
    t = noise(121, 2, 512, 1.1); pits = step(0.72, 0.9, noise(122, 30, 300, 0.6)); stain = noise(123, 1, 60, 1.4)
    save(o, 'stone', ramp(norm(t * 0.5 + stain * 0.6), (0, '7f786d'), (0.5, 'a69e90'), (1, 'c9c0af')) * (1 - pits * 0.25)[..., None], norm(t * 0.6 - pits * 0.35), 0.88, 5)
def bark(o):
    w = noise(131, 1, 30, 1.6) * 90; d, e, v = cells(132, 14, 4, 1, w, noise(133, 1, 20) * 60)
    h = norm(step(0, 0.34, e) * 0.7 + v * 0.15 + noise(134, 4, 512, 1.1, 1, 0.25) * 0.35)
    save(o, 'bark', ramp(norm(h * 0.7 + noise(135, 2, 300) * 0.4), (0, '2f231b'), (0.45, '5d4736'), (1, '9a8068')), h, 0.94, 22, 1.2)
def leaves(o):
    """Foliage atlas with alpha, four 512 px tiles: broad leaves, spruce bough, birch leaves, grass tuft. Kept near neutral so each species can be tinted."""
    A = np.zeros((N, N, 4), np.float32); Hh = np.zeros((N, N), np.float32); g = np.random.default_rng(141); M = 512
    def leaf(tx, ty, cx, cy, ang, L, W, shade, lobes, z):
        r = int(L + 4); x0, x1, y0, y1 = max(2, int(cx) - r), min(M - 2, int(cx) + r), max(2, int(cy) - r), min(M - 2, int(cy) + r)
        if x1 <= x0 or y1 <= y0: return
        yy, xx = np.mgrid[y0:y1, x0:x1]; u = ((xx - cx) * np.cos(ang) + (yy - cy) * np.sin(ang)) / L; v = (-(xx - cx) * np.sin(ang) + (yy - cy) * np.cos(ang)) / W
        w = np.sin(np.pi * np.clip(u, 0, 1) ** .75) ** .8 * (1 + lobes * np.abs(np.sin(u * np.pi * 4.5)) - lobes * .5); ins = (u > 0) & (u < 1) & (np.abs(v) < w)
        vein = np.exp(-(v / .07) ** 2) * .35 + .16 * (np.abs(np.sin((u - np.abs(v) * .35) * 26)) < .22); c = (shade * (.72 + .30 * u + .18 * np.abs(v)) + vein * .22)
        col = np.stack([c * .98, c, c * .70, np.ones_like(c)], -1); sl = (slice(ty + y0, ty + y1), slice(tx + x0, tx + x1)); A[sl] = np.where(ins[..., None], col, A[sl]); Hh[sl] = np.where(ins, z + .2 * (1 - np.abs(v)), Hh[sl])
    # Leaves sit alternately along forking twigs and overlap in no order; pointing them all outward makes a flower.
    for tx, ty, twigs, step_, L, W, lob in ((0, 0, 11, 25, 74, 23, .5), (0, 512, 15, 17, 43, 17, .0)):
        spots = []
        for k in range(twigs):
            a = (k + g.random() * .8) / twigs * 6.283; x, y = 256 + (g.random() - .5) * 120, 256 + (g.random() - .5) * 120; bend = (g.random() - .5) * .011; n = int((95 + g.random() * 90) / step_)
            for q in range(n):
                a += bend * step_; x += np.cos(a) * step_; y += np.sin(a) * step_
                if np.hypot(x - 256, y - 256) > 196: break
                spots.append((x, y, a + (1 if q % 2 else -1) * (.55 + g.random() * .85)))
        for _ in range(twigs * 5):
            r, q = np.sqrt(g.random()) * 165, g.random() * 6.283; spots.append((256 + np.cos(q) * r, 256 + np.sin(q) * r, g.random() * 6.283))
        for i in g.permutation(len(spots)):
            x, y, a = spots[i]; z = g.random(); leaf(tx, ty, x, y, a, L * (.65 + g.random() * .5), W * (.75 + g.random() * .4), .36 + .42 * z + g.random() * .10, lob, z)
    def needle(tx, ty, x, y, a, L, s, w=1.5):
        for k in np.linspace(0, 1, int(L * 1.6)):
            px, py = x + np.cos(a) * L * k, y + np.sin(a) * L * k; rr = w * (1 - k * .7)
            for ox in range(-2, 3):
                for oy in range(-2, 3):
                    i, j = int(px) + ox, int(py) + oy
                    if ox * ox + oy * oy <= rr * rr + .3 and 1 < i < M - 1 and 1 < j < M - 1: c = s * (.75 + .4 * k); A[ty + j, tx + i] = (c * .9, c, c * .78, 1); Hh[ty + j, tx + i] = s
    for b in range(17):
        for sd in (-1, 1):
            y = 30 + b * 26; span = 225 * (1 - (b / 17) ** 1.5) + 16; a = np.pi / 2 - sd * 1.02
            for k in np.linspace(0, 1, int(span / 5.5)):
                bx, by = 256 + np.cos(a) * span * k, y + np.sin(a) * span * k
                for q in (-1, 1): needle(512, 0, bx, by, a + q * (.62 + g.random() * .25), 25 * (1 - k * .45), .34 + .3 * k + g.random() * .2)
    for k in range(9, 505, 2): needle(512, 0, 256, k, np.pi / 2, 5, .30, 2.4)
    for i in range(46):
        x, a = 256 + (g.random() - .5) * 230, np.pi / 2 + (g.random() - .5) * .75; L = 250 + g.random() * 235; bend = (g.random() - .5) * .9; s = .36 + g.random() * .45
        for k in np.linspace(0, 1, 420):
            an = a + bend * k * k; px, py = x + np.cos(an) * L * k, 4 + np.sin(an) * L * k; w = 5.2 * (1 - k ** 1.6)
            i0, i1, j = int(px - w), int(px + w) + 1, int(py)
            if 0 <= j < M and i0 > 1 and i1 < M - 1: c = s * (.45 + .65 * k); A[512 + j, 512 + i0:512 + i1] = (c * .98, c, c * .62, 1); Hh[512 + j, 512 + i0:512 + i1] = s
    rgb, al = A[..., :3].copy(), A[..., 3].copy(); m = al.copy()
    for _ in range(12):                                     # bleed colour outwards so mipmaps have no dark fringe
        w = sum(np.roll(m, (dy, dx), (0, 1)) for dy in (-2, 0, 2) for dx in (-2, 0, 2)); c = sum(np.roll(rgb * m[..., None], (dy, dx), (0, 1)) for dy in (-2, 0, 2) for dx in (-2, 0, 2)); rgb = np.where(m[..., None] > 0, rgb, c / np.maximum(w, 1e-6)[..., None]); m = np.maximum(m, (w > 0).astype(np.float32))
    png(f'{o}/leaves-c.png', np.concatenate([rgb[::-1], al[::-1][..., None]], -1))
    z = Hh[::-1] * 5; dx, dy = (np.roll(z, -1, 1) - np.roll(z, 1, 1)) / 2, (np.roll(z, -1, 0) - np.roll(z, 1, 0)) / 2; l = np.sqrt(dx * dx + dy * dy + 1); png(f'{o}/leaves-n.png', np.stack([-dx / l, dy / l, 1 / l], -1) * .5 + .5)
# ---- surfaces for whole buildings, outside and in. All near neutral: the wall or floor they go on gives the colour.
def rubble(o):
    """Fieldstone laid in rough courses with deep mortar."""
    w1, w2 = (noise(151, 2, 30, 1.5) - .5) * 46, (noise(152, 2, 30, 1.5) - .5) * 40
    d, e, v = cells(153, 6, 10, .72, w1, w2); d2, e2, v2 = cells(154, 15, 22, .9, w2, w1); small = v > .80
    gap = np.where(small, np.minimum(e, e2 * .7), e); m = step(.03, .15, gap); val = np.where(small, v2, v)
    h = norm(m * (.55 + .30 * val + .25 * step(.0, .5, gap)) + noise(155, 5, 512, 1.0) * .28 * m + noise(156, 30, 512, .5) * .10)
    c = ramp(np.clip(val * .8 + noise(157, 2, 300, 1.1) * .3, 0, 1), (0, '716a60'), (.35, '978c7c'), (.7, 'b8ab95'), (1, 'd6cab2'))
    c = mix(ramp(noise(158, 4, 512, .7), (0, '8d8474'), (1, 'bdb29d')), c, m); c = mix(c, ramp(noise(159), (0, '656b42'), (1, '92935a')), step(.70, .9, noise(160, 1, 60, 1.3)) * .4)
    save(o, 'rubble', c, h, .92, 20, 1.2)
def slate(o):
    """Split slates in ragged courses, each lying on the one below."""
    e, v, u, w = grid(9, 12, 0, .5, 161, 3); g = np.random.default_rng(162); drop = g.random((12, 9))[np.floor(((Y % N) * 12 / N)).astype(int) % 12, np.floor(X * 9 / N).astype(int) % 9] * .14
    side = step(0, .035, np.minimum(u, 1 - u)); tail = step(.02 + drop, .07 + drop, w)
    h = norm((w * .55 + v * .16) * side * (.25 + .75 * tail) + noise(163, 6, 512, 1.0) * .12)
    c = ramp(np.clip(v * .8 + noise(164, 2, 300, 1.1) * .3, 0, 1), (0, '7f858a'), (.5, 'a7adb0'), (1, 'd3d5d2')); c = mix(c, ramp(noise(165), (0, '8b8a55'), (1, 'b5a873')), step(.72, .92, noise(166, 2, 90, 1.3)) * .55)
    save(o, 'slate', c * (.42 + .58 * side * (.35 + .65 * tail))[..., None], h, .72, 15, 1.1)
def boards(o):
    """Painted lap boards: each one tucks under the board above."""
    e, v, u, w = grid(2, 9, 0, .43, 171, 0); y = 1 - w; joint = step(0, .004, np.minimum(u, 1 - u)); lip = step(.0, .05, w)
    grain = noise(172, 3, 512, 1.1, 1.0, .07); peel = step(.70, .84, noise(173, 3, 300, 1.1, 1.0, .35) * .8 + noise(174, 1, 9, 1.4) * .32)
    h = norm((w * .9 + .1) * lip * joint + grain * .07 - peel * .05)
    c = ramp(np.clip(v * .4 + grain * .4 + .2, 0, 1), (0, 'c9c4ba'), (1, 'f2eee6')); c = mix(c, ramp(grain, (0, '7d6a55'), (1, 'b09a7e')), peel * .8)
    save(o, 'boards', c * (.40 + .60 * lip * joint)[..., None], h, .66 + .2 * peel, 13, 1.1)
def paper(o):
    """Wallpaper: a damask of leafy palmettes, half-dropped, in a fine curling lattice."""
    p = np.zeros((N, N), np.float32); nx, ny = 3, 2; W_, H_ = N / nx, N / ny
    leaves_ = [(90, .30, .055), (58, .27, .046), (122, .27, .046), (28, .24, .040), (152, .24, .040), (-4, .17, .032), (184, .17, .032), (-90, .20, .030), (-55, .15, .026), (235, .15, .026)]
    for sx, sy in ((0, 0), (.5, .5)):
        x, y = ((X / W_ + sx) % 1 - .5) * W_ / H_, -(((Y / H_ + sy) % 1) - .5)
        for ang, ln, wd in leaves_:
            t = np.radians(ang); al, ac = x * np.cos(t) + (y + .04) * np.sin(t), -x * np.sin(t) + (y + .04) * np.cos(t); ac = ac - np.sign(np.cos(t)) * al * al * .55 * (abs(np.cos(t)) > .1); q = np.clip(al / ln, 0, 1)
            wide = wd * np.sin(np.pi * q ** .75) ** .8; inside = step(.004, -.002, np.abs(ac) - wide) * (al > 0) * (al < ln); p = np.maximum(p, inside * (.78 + .22 * step(.0, .007, np.abs(ac))))
        p = np.maximum(p, step(.030, .024, np.hypot(x, y + .04))); p = np.maximum(p, step(.014, .009, np.hypot(x, y - .36))) 
        for k in (-1, 1): edge = np.abs(x - k * (.170 + .155 * np.cos(y * 2 * np.pi))); p = np.maximum(p, step(.0085, .0045, edge) * .8); p = np.maximum(p, step(.016, .011, np.hypot(x - k * (.170 + .155 * np.cos(y * 2 * np.pi)), ((y * 16) % 1 - .5) / 16)) * .75)
    fib = noise(181, 60, 512, .3)
    save(o, 'paper', ramp(np.clip(.70 - p * .34 + fib * .06 + noise(182, 1, 5, 1.4) * .10, 0, 1), (0, '8d8a84'), (1, 'f0ece2')), norm(p * .7 + fib * .16), .82 - .26 * p, 2, .5)
def panel(o):
    """Raised and fielded panelling, two panels to a metre, with a rail top and bottom."""
    u, y = (X * 2 / N) % 1, Y / N; ex, ey = np.minimum(u, 1 - u) * .5, np.minimum(y - .10, .90 - y); e = np.minimum(ex - .055, ey)
    bev = step(.0, .012, e) * (1 - step(.012, .030, e)); field = step(.030, .085, e); st = step(0, .004, np.minimum(u, 1 - u) * .5)
    g = noise(191, 3, 512, 1.15, .08, 1.0); h = norm(.75 - bev * .5 - step(0, .012, e) * .22 + field * .24 + g * .04 - (1 - st) * .25)
    save(o, 'panel', ramp(np.clip(g * .7 + .2, 0, 1), (0, 'a5998a'), (1, 'e2d8ca')) * (.55 + .45 * h)[..., None], h, .46 + .12 * g, 12, 1.2)
def parquet(o):
    """Oak herringbone, four to one."""
    U_, V_ = X * 16 / N, Y * 16 / N; i, j = np.floor(U_), np.floor(V_); k = (i - j) % 8; hor = k < 4; fu, fv = U_ - i, V_ - j
    al, ac = np.where(hor, (k + fu) / 4, ((7 - k) + fv) / 4), np.where(hor, fv, fu); pi, pj = np.where(hor, i - k, i), np.where(hor, j, j - (7 - k)); g = np.random.default_rng(201).random((16, 16)); v = np.where(hor, g[pj.astype(int) % 16, pi.astype(int) % 16], g.T[pj.astype(int) % 16, (pi.astype(int) + 5) % 16])
    e = np.minimum(np.minimum(al, 1 - al) * 4, np.minimum(ac, 1 - ac)); m = step(.0, .05, e); gr = np.where(hor, noise(202, 3, 512, 1.1, .1, 1.0), noise(203, 3, 512, 1.1, 1.0, .1))
    c = ramp(np.clip(v * .65 + gr * .4, 0, 1), (0, '7e5c3c'), (.5, 'a9804f'), (1, 'd0a873'))
    save(o, 'parquet', c * (.45 + .55 * m)[..., None], norm(m * (.8 + v * .1) + gr * .06), .42 + .16 * gr, 4)
def checker(o):
    """Glazed tiles, light and dark, with worn edges."""
    e, v, u, w = grid(4, 4, 2.6, 0, 211, 0); m = step(-.5, 2.5, e); alt = ((np.floor(X * 4 / N) + np.floor(Y * 4 / N)) % 2).astype(np.float32); wear = noise(212, 2, 300, 1.2)
    c = mix(ramp(np.clip(v * .4 + wear * .5, 0, 1), (0, '57534e'), (1, '7d7871')), ramp(np.clip(v * .4 + wear * .5, 0, 1), (0, 'cfc6b6'), (1, 'f3ecdf')), alt)
    save(o, 'checker', mix(np.zeros_like(c) + [.42, .39, .35], c, m), norm(m * (.8 + v * .08) + wear * .06), np.clip(.24 + .34 * wear + (1 - m) * .5, 0, 1), 5)
def thatch(o):
    """Combed reed, laid in ragged overlapping courses."""
    st = noise(221, 4, 512, .85, .05, 1.0); st2 = noise(222, 30, 512, .4, .10, 1.0); rag = (noise(223, 5, 220, 1.0, .5, 3) - .5) * .42 + (noise(225, 1, 6, 1.5) - .5) * .5
    y = (Y / N * 5 + rag) % 1; cut = step(.0, .22, y); h = norm(y * .32 * cut + st * .5 + st2 * .35)
    c = ramp(np.clip(st * .5 + st2 * .4 + noise(224, 1, 12, 1.3) * .25 - .05, 0, 1), (0, '66533a'), (.45, '94794c'), (.8, 'bda26c'), (1, 'dfc994'))
    save(o, 'thatch', c * (.66 + .34 * cut)[..., None], h, .95, 18, 1.1)
def plate(o):
    """Corrugated sheet: overlapping lengths, nail heads, and rust running from them."""
    wv = np.sin(X / N * 2 * np.pi * 14) * .5 + .5; y = (Y / N * 2) % 1; lap = step(.0, .02, y); nail = step(5, 3, np.hypot(((X * 14 / N + .25) % 2 - 1) * N / 28, (y - .045) * N / 2))
    rust = step(.52, .80, noise(231, 1, 200, 1.25, .22, 1.0) * .8 + (1 - y) * .10 + noise(232, 1, 8) * .22); h = norm(wv * .7 * lap + y * .08 + nail * .3)
    c = mix(ramp(noise(233, 2, 300, 1), (0, 'a4a7a6'), (1, 'd6d8d3')), ramp(noise(234, 3, 400, .9), (0, '6d3e22'), (1, 'a8683a')), rust * .85)
    save(o, 'plate', c * (.5 + .5 * lap)[..., None], h, .42 + .45 * rust, 13)
def weave(o):
    """Wool carpet: a tight weave with a small repeated figure."""
    a, b = X / N * 2 * np.pi, Y / N * 2 * np.pi; t = (np.sin(a * 96) * np.sin(b * 96)) * .5 + .5; fx, fy = ((X * 4 / N) % 1) - .5, ((Y * 4 / N) % 1) - .5; q = np.abs(fx) + np.abs(fy)
    fig = step(.03, 0, np.abs(q - .42)) + step(.03, 0, np.abs(q - .30)) * .6 + step(.12, .09, q); c = ramp(np.clip(.35 + fig * .4 + t * .14 + noise(241, 1, 200, 1.1) * .16, 0, 1), (0, '6f6a66'), (.5, 'b3aca4'), (1, 'f0e6d4'))
    save(o, 'weave', c, norm(t * .5 + fig * .2 + noise(242, 40, 512, .4) * .3), .97, 4)
def flags(o):
    """Big stone flags, worn smooth, set close."""
    e, v, u, w = grid(3, 4, 2.4, 0.4, 291, 4); m = step(-.5, 4, e); wear = noise(292, 1, 90, 1.5); f_ = noise(293, 12, 512, .8)
    c = ramp(np.clip(v * .55 + wear * .3 + f_ * .15, 0, 1), (0, '8f877a'), (.5, 'a9a091'), (1, 'c4bbab'))
    save(o, 'flags', mix(np.zeros_like(c) + [.36, .32, .27], c, m), norm(m * (.8 + v * .12) + wear * .10 + f_ * .05), .72 - .16 * wear, 6)
def steel(o):
    """Riveted steel plate, painted and rubbed."""
    e, v, u, w = grid(3, 3, 2, 0, 301, 0); seam = step(-1, 4, e); lip = step(15, 9, e) * seam; n = N / 3; rx, ry = np.abs((X % (n / 6)) - n / 12), np.minimum(Y % n, n - Y % n); sx, sy = np.minimum(X % n, n - X % n), np.abs((Y % (n / 6)) - n / 12)
    rivet = np.maximum(step(6.5, 3.5, np.hypot(rx, ry - 19)), step(6.5, 3.5, np.hypot(sx - 19, sy))); rub = step(.66, .92, noise(302, 2, 260, 1.15) * .8 + lip * .14 + rivet * .2); f_ = noise(303, 1, 14, 1.6)
    c = mix(ramp(np.clip(v * .3 + f_ * .5 + .1, 0, 1), (0, '8b908f'), (1, 'b2b6b2')), ramp(noise(304, 4, 300, 1), (0, '6f6258'), (1, 'a08f7f')), rub * .55)
    save(o, 'steel', c * (.5 + .5 * seam)[..., None], norm(seam * .6 + lip * .1 + rivet * .3 + f_ * .12), .44 + .22 * rub, 7)
if __name__ == '__main__':
    out, names = sys.argv[1], sys.argv[2:]; os.makedirs(out, exist_ok=True)
    for n in names: globals()[n](out); print('made', n, flush=True)
