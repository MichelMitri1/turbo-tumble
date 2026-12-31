"""Small surface-modelling kit for the Crumple Zone cars (pure numpy, no bpy).

A `Surf` is a welded polygon mesh with smooth reference normals. Panels are made by trimming one
smooth surface with signed-distance fields, so neighbouring panels share exactly the same curvature
and normals: reflections run cleanly across the gaps.
Coordinates are the game's: x right, y up, -z forward, metres.
"""
import numpy as np


def curve(pts):
    """Smooth monotone-limited Hermite curve through sorted (t, v) points (same as sim/shape.ts)."""
    t = np.array([p[0] for p in pts], float)
    v = np.array([p[1] for p in pts], float)
    n = len(t)
    d = np.diff(v) / np.diff(t)
    m = np.zeros(n)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        m[i] = 0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])

    def f(q):
        q = np.asarray(q, float)
        i = np.clip(np.searchsorted(t, q, side='right') - 1, 0, n - 2)
        h = t[i + 1] - t[i]
        s = np.clip((q - t[i]) / h, 0, 1)
        s2, s3 = s * s, s * s * s
        return (2 * s3 - 3 * s2 + 1) * v[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * v[i + 1] + (s3 - s2) * h * m[i + 1]

    return f


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def gauss(x, w):
    return np.exp(-(np.asarray(x, float) / w) ** 2)


# ---------------------------------------------------------------- signed distance fields (2-D)
def sd_poly(px, py, pts, r=0.0):
    """Signed distance to a polygon (negative inside); corners rounded by r."""
    P = np.array(pts, float)
    if r > 0:
        P = inset(P, r)
    d = np.full(px.shape, 1e18)
    s = np.ones(px.shape)
    n = len(P)
    j = n - 1
    for i in range(n):
        ex, ey = P[j] - P[i]
        wx, wy = px - P[i][0], py - P[i][1]
        k = np.clip((wx * ex + wy * ey) / max(1e-12, ex * ex + ey * ey), 0, 1)
        bx, by = wx - ex * k, wy - ey * k
        d = np.minimum(d, bx * bx + by * by)
        c1, c2, c3 = py >= P[i][1], py < P[j][1], ex * wy > ey * wx
        flip = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
        s = np.where(flip, -s, s)
        j = i
    return s * np.sqrt(d) - r


def inset(P, r):
    """Move every polygon edge inwards by r."""
    n = len(P)
    area = 0.5 * sum(P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1] for i in range(n))
    sg = 1 if area > 0 else -1
    out = []
    for i in range(n):
        a, b, c = P[i - 1], P[i], P[(i + 1) % n]
        e1, e2 = (b - a) / (np.linalg.norm(b - a) or 1), (c - b) / (np.linalg.norm(c - b) or 1)
        n1, n2 = np.array([-e1[1], e1[0]]) * sg, np.array([-e2[1], e2[0]]) * sg
        m = n1 + n2
        k = max(0.35, 1 + float(n1 @ n2))
        out.append(b + m * r / k)
    return np.array(out)


def sd_circle(px, py, cx, cy, r):
    return np.hypot(px - cx, py - cy) - r


# ---------------------------------------------------------------- surfaces
class Surf:
    def __init__(self, P, polys, N=None, uv=None):
        self.P = np.asarray(P, float).reshape(-1, 3)
        self.polys = polys
        self.N = np.asarray(N, float) if N is not None else vertex_normals(self.P, polys)
        self.uv = uv

    def __len__(self):
        return len(self.polys)

    @property
    def x(self): return self.P[:, 0]
    @property
    def y(self): return self.P[:, 1]
    @property
    def z(self): return self.P[:, 2]

    def copy(self):
        return Surf(self.P.copy(), [tuple(p) for p in self.polys], self.N.copy(), None if self.uv is None else self.uv.copy())

    def flipped(self):
        return Surf(self.P.copy(), [tuple(reversed(p)) for p in self.polys], -self.N, self.uv)

    def moved(self, d):
        """Offset along the normals (negative = inwards)."""
        s = self.copy()
        s.P = s.P + s.N * d
        return s

    def translate(self, x=0, y=0, z=0):
        s = self.copy()
        s.P = s.P + np.array([x, y, z], float)
        return s

    def mirror(self):
        s = self.copy()
        s.P[:, 0] *= -1
        s.N[:, 0] *= -1
        s.polys = [tuple(reversed(p)) for p in s.polys]
        return s

    def rot(self, axis, ang, about=(0, 0, 0)):
        c, sn = np.cos(ang), np.sin(ang)
        i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axis]
        s = self.copy()
        o = np.array(about, float)
        for A, off in ((s.P, o), (s.N, np.zeros(3))):
            u, v = A[:, i] - off[i], A[:, j] - off[j]
            A[:, i], A[:, j] = u * c - v * sn + off[i], u * sn + v * c + off[j]
        return s


def vertex_normals(P, polys):
    N = np.zeros_like(P)
    by = {}
    for p in polys:
        by.setdefault(len(p), []).append(p)
    for k, lst in by.items():
        A = np.array(lst)
        for t in range(1, k - 1):
            a, b, c = P[A[:, 0]], P[A[:, t]], P[A[:, t + 1]]
            n = np.cross(b - a, c - a)
            for q in (A[:, 0], A[:, t], A[:, t + 1]):
                np.add.at(N, q, n)
    l = np.linalg.norm(N, axis=1, keepdims=True)
    return N / np.where(l < 1e-12, 1, l)


def compact(s):
    used = sorted({i for p in s.polys for i in p})
    m = {v: k for k, v in enumerate(used)}
    return Surf(s.P[used].reshape(-1, 3), [tuple(m[i] for i in p) for p in s.polys], s.N[used].reshape(-1, 3), None if s.uv is None else s.uv[used])


def clip(s, f):
    """Keep the part of the surface where the field f < 0; f is an array or a function of the Surf."""
    if not len(s):
        return s
    v = np.array(f(s) if callable(f) else f, float)
    v = np.where(np.abs(v) < 1e-4, 0.0, v)
    ins = v <= 0
    P, N = [s.P], [s.N]
    U = [s.uv] if s.uv is not None else None
    extra = {}
    nP, nN, nU = [], [], []
    base = len(s.P)
    out = []
    il = ins.tolist()
    vl = v.tolist()

    def cut(i, j):
        k = (i, j) if i < j else (j, i)
        q = extra.get(k)
        if q is None:
            t = vl[k[0]] / (vl[k[0]] - vl[k[1]])
            nP.append(s.P[k[0]] * (1 - t) + s.P[k[1]] * t)
            n = s.N[k[0]] * (1 - t) + s.N[k[1]] * t
            nN.append(n / (np.linalg.norm(n) or 1))
            if U is not None:
                nU.append(s.uv[k[0]] * (1 - t) + s.uv[k[1]] * t)
            q = extra[k] = base + len(nP) - 1
        return q

    for p in s.polys:
        c = 0
        for i in p:
            c += il[i]
        if c == len(p):
            out.append(p)
        elif c:
            r = []
            for a in range(len(p)):
                i, j = p[a], p[(a + 1) % len(p)]
                if il[i]:
                    r.append(i)
                if il[i] != il[j] and vl[i] != 0 and vl[j] != 0:
                    r.append(cut(i, j))
            if len(r) >= 3 and any(vl[i] < 0 for i in p):
                out.append(tuple(r))
    if nP:
        P.append(np.array(nP)); N.append(np.array(nN))
        if U is not None:
            U.append(np.array(nU))
    return compact(Surf(np.concatenate(P), out, np.concatenate(N), np.concatenate(U) if U is not None else None))


def refine(s, f, size, levels=2, near=0.25):
    """Quarter the quads that the line f = 0 runs through until they are about `size` wide, so small shapes cut cleanly."""
    for _ in range(levels):
        if not len(s):
            return s
        v = np.array(f(s), float)
        P, N = s.P, s.N
        cut = []
        vl = v.tolist()
        hit = False
        for p in s.polys:
            ok = False
            q = [vl[i] for i in p]
            m = min(map(abs, q))
            if m < 0.07:
                R = P[list(p)]
                l = (R.max(0) - R.min(0)).max()
                ok = l > size * 1.5 and (min(q) < 0 < max(q) or m < l * near)
            cut.append(ok)
            hit = hit or ok
        if not hit:
            return s
        mid, nP, nN = {}, [], []
        base = len(P)

        def half(i, j):
            k = (i, j) if i < j else (j, i)
            q = mid.get(k)
            if q is None:
                nP.append((P[i] + P[j]) / 2)
                n = N[i] + N[j]
                nN.append(n / (np.linalg.norm(n) or 1))
                q = mid[k] = base + len(nP) - 1
            return q
        out, rest = [], []
        for p, ok in zip(s.polys, cut):
            if not ok:
                rest.append(p)
                continue
            m = len(p)
            h = [half(p[i], p[(i + 1) % m]) for i in range(m)]
            nP.append(P[list(p)].mean(0))
            n = N[list(p)].sum(0)
            nN.append(n / (np.linalg.norm(n) or 1))
            o = base + len(nP) - 1
            out += [(p[i], h[i], o, h[i - 1]) for i in range(m)]
        # Neighbours take the new points into their outline, so no edge is left open.
        for p in rest:
            r = []
            for i in range(len(p)):
                r.append(p[i])
                q = mid.get((min(p[i], p[(i + 1) % len(p)]), max(p[i], p[(i + 1) % len(p)])))
                if q is not None:
                    r.append(q)
            out.append(tuple(r))
        s = Surf(np.concatenate([P, np.array(nP)]), out, np.concatenate([N, np.array(nN)]))
    return s


def split(s, f, gap=0.0):
    """(inside, outside) of the field with `gap` metres removed along the line."""
    v = np.array(f(s) if callable(f) else f, float)
    return clip(s, v + gap / 2), clip(s, -v + gap / 2)


def join(*ss):
    ss = [s for s in ss if s is not None and len(s)]
    if not ss:
        return Surf(np.zeros((0, 3)), [], np.zeros((0, 3)))
    P, N, polys, o = [], [], [], 0
    uv = [] if all(s.uv is not None for s in ss) else None
    for s in ss:
        P.append(s.P); N.append(s.N)
        if uv is not None:
            uv.append(s.uv)
        polys += [tuple(i + o for i in p) for p in s.polys]
        o += len(s.P)
    return Surf(np.concatenate(P), polys, np.concatenate(N), np.concatenate(uv) if uv is not None else None)


def flange(s, depth):
    """Fold every open edge inwards by `depth`: gives panels thickness and dark, deep gaps."""
    cnt = {}
    for p in s.polys:
        for a in range(len(p)):
            e = (p[a], p[(a + 1) % len(p)])
            k = (min(e), max(e))
            cnt.setdefault(k, []).append(e)
    P, N, polys = [], [], []
    for es in cnt.values():
        if len(es) != 1:
            continue
        i, j = es[0]
        a, b = s.P[i], s.P[j]
        t = b - a
        l = np.linalg.norm(t)
        if l < 1e-5:
            continue
        na = np.cross(t / l, (s.N[i] + s.N[j]) / 2)
        o = len(P)
        P += [b, a, a - s.N[i] * depth, b - s.N[j] * depth]
        N += [na] * 4
        polys.append((o, o + 1, o + 2, o + 3))
    if not P:
        return s
    f = Surf(np.array(P), polys, np.array(N))
    if s.uv is not None:
        f.uv = np.zeros((len(P), 2))
    return join(s, f)


def grid_box(As, Bs, Cs, faces='abAB c C'.replace(' ', '')):
    """Unit cube surface as quads. Faces: A/a = +x/-x, B/b = top/bottom, C/c = rear/front."""
    idx, P, polys = {}, [], []

    def v(a, b, c):
        k = (round(a, 6), round(b, 6), round(c, 6))
        i = idx.get(k)
        if i is None:
            i = idx[k] = len(P)
            P.append((a, b, c))
        return i

    def sheet(U, V, f, flip):
        for i in range(len(U) - 1):
            for j in range(len(V) - 1):
                q = (f(U[i], V[j]), f(U[i + 1], V[j]), f(U[i + 1], V[j + 1]), f(U[i], V[j + 1]))
                polys.append(tuple(reversed(q)) if flip else q)

    if 'A' in faces: sheet(Bs, Cs, lambda b, c: v(1, b, c), False)
    if 'a' in faces: sheet(Bs, Cs, lambda b, c: v(-1, b, c), True)
    if 'B' in faces: sheet(As, Cs, lambda a, c: v(a, 1, c), True)
    if 'b' in faces: sheet(As, Cs, lambda a, c: v(a, -1, c), False)
    if 'C' in faces: sheet(As, Bs, lambda a, b: v(a, b, 1), False)
    if 'c' in faces: sheet(As, Bs, lambda a, b: v(a, b, -1), True)
    return np.array(P, float), polys


def fillet(u, v, ru, rv, p=2.0):
    """Round the edge where |u| and |v| both reach 1 with radii ru, rv (normalised units)."""
    au, av = np.abs(u), np.abs(v)
    s, t = (au - (1 - ru)) / ru, (av - (1 - rv)) / rv
    k = (s > 0) & (t > 0)
    m = np.maximum(s, t)
    l = (np.maximum(s, 1e-9) ** p + np.maximum(t, 1e-9) ** p) ** (1 / p)
    q = np.where(k, m / np.maximum(l, 1e-9), 1.0)
    nu = np.where(k, 1 - ru + ru * s * q, au)
    nv = np.where(k, 1 - rv + rv * t * q, av)
    return np.sign(u) * nu, np.sign(v) * nv


def lines(lo, hi, step, extra=()):
    n = max(1, int(np.ceil((hi - lo) / step)))
    g = list(np.linspace(lo, hi, n + 1))
    for e in extra:
        if lo < e < hi:
            i = int(np.argmin([abs(x - e) for x in g]))
            if 0 < i < len(g) - 1:
                g[i] = e
    return sorted(g)


# ---------------------------------------------------------------- primitives
def rbox(sx, sy, sz, r=0.02, n=3, warp=None, p=2.0):
    """Rounded box centred on the origin; warp(P) may bend it afterwards."""
    def ax(h):
        k = min(0.95, r / h)
        return sorted({-1.0, 1.0, *np.linspace(-1, -1 + k, n + 1), *np.linspace(1 - k, 1, n + 1), *([0.0] if h > 0.1 else [])})
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    P, polys = grid_box(ax(hx), ax(hy), ax(hz))
    a, b, c = P.T
    a, b = fillet(a, b, min(.95, r / hx), min(.95, r / hy), p)
    a, c = fillet(a, c, min(.95, r / hx), min(.95, r / hz), p)
    b, c = fillet(b, c, min(.95, r / hy), min(.95, r / hz), p)
    Q = np.stack([a * hx, b * hy, c * hz], 1)
    if warp is not None:
        Q = warp(Q)
    return Surf(Q, polys)


def lathe(prof, seg=48, axis='x', closed=False):
    """Revolve (axial, radius) points around an axis; hard corners come from doubled points."""
    prof = np.array(prof, float)
    P, polys, uv = [], [], []
    L = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(prof, axis=0).T))])
    m = len(prof)
    for k in range(seg + 1):
        t = 2 * np.pi * k / seg
        for q in range(m):
            P.append((prof[q, 0], prof[q, 1] * np.cos(t), prof[q, 1] * np.sin(t)))
            uv.append((k / seg, L[q]))
    for k in range(seg):
        for q in range(m - 1):
            if np.allclose(prof[q], prof[q + 1]):
                continue
            i, j = k * m + q, (k + 1) * m + q
            polys.append((i, i + 1, j + 1, j))
    P = np.array(P)
    s = Surf(P, polys)
    # Weld normals across the seam.
    n0 = s.N[:m] + s.N[-m:]
    n0 /= np.maximum(1e-9, np.linalg.norm(n0, axis=1, keepdims=True))
    s.N[:m] = s.N[-m:] = n0
    s.uv = np.array(uv)
    if axis == 'z':
        s.P = s.P[:, [1, 2, 0]]; s.N = s.N[:, [1, 2, 0]]
    if axis == 'y':
        s.P = s.P[:, [2, 0, 1]]; s.N = s.N[:, [2, 0, 1]]
    return s


def tube(path, r, seg=10, caps=True):
    path = [np.array(p, float) for p in path]
    P, polys = [], []
    up = np.array([0.0, 1.0, 0.0])
    for i, p in enumerate(path):
        t = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        t /= np.linalg.norm(t) or 1
        n = np.cross(t, up)
        if np.linalg.norm(n) < 1e-3:
            n = np.cross(t, np.array([1.0, 0, 0]))
        n /= np.linalg.norm(n)
        b = np.cross(n, t)
        rr = r[i] if hasattr(r, '__len__') else r
        for k in range(seg):
            a = 2 * np.pi * k / seg
            P.append(p + (n * np.cos(a) + b * np.sin(a)) * rr)
    for i in range(len(path) - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            polys.append((a, a + seg, b + seg, b))
    s = Surf(np.array(P), polys)
    if caps:
        for end, rev in ((0, False), (len(path) - 1, True)):
            ring = [s.P[end * seg + k] for k in range(seg)]
            idx = tuple(range(seg))
            s = join(s, Surf(np.array(ring), [tuple(reversed(idx)) if rev else idx]))
    c = s.P - np.repeat([path[0]], len(s.P), 0)
    del c
    return s


def disc(r0, r1, nr, nt, h):
    """Polar grid facing +x between radii r0 and r1, with depth x = h(r)."""
    P, polys = [], []
    rs = np.linspace(r0, r1, nr + 1)
    for r in rs:
        for k in range(nt):
            a = 2 * np.pi * k / nt
            P.append((h(r), r * np.cos(a), r * np.sin(a)))
    for i in range(nr):
        for k in range(nt):
            a, b = i * nt + k, i * nt + (k + 1) % nt
            polys.append((a, a + nt, b + nt, b))
    s = Surf(np.array(P), polys)
    return s.flipped() if s.N[:, 0].mean() < 0 else s
