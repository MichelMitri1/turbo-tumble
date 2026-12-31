"""Real cars: a body lofted through measured feature lines, plus the parts that make each one itself.

Tables live in tools/blender/real/*.py. Metres, game axes: x right, y up, -z forward,
z = 0 in the middle of the wheelbase, ground at y = 0. Every feature line is [(z, y, half width), ...].

  T      centre line seen from the side: hood, windshield, roof, rear glass, deck  [(z, y), ...]
  belt   hood edge / base of the side glass / deck edge
  crest  top of the fenders and shoulders, the outer edge of what you see from above
  wide   the widest line along the flank
  low    where the flank turns under
  bottom underside [(z, y), ...]
"""
import math
import numpy as np
from meshkit import *  # noqa: F401,F403
from crumple_cars import Car, bump, orient


def circ(x, y, r, n=22, sx=1.0):
    return [(x + r * sx * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def path_dist(px, py, pts):
    """Distance to an open polyline, and on which side of it (+ = left of its direction)."""
    best = np.full(px.shape, 1e9)
    side = np.ones(px.shape)
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        ex, ey = bx - ax, by - ay
        k = np.clip(((px - ax) * ex + (py - ay) * ey) / max(1e-12, ex * ex + ey * ey), 0, 1)
        dx, dy = px - ax - ex * k, py - ay - ey * k
        d = np.hypot(dx, dy)
        near = d < best
        best = np.where(near, d, best)
        side = np.where(near, np.sign(ex * dy - ey * dx), side)
    return best, side


class RealCar(Car):
    def __init__(self, cid, spec, lod, D):
        self.id, self.spec, self.lod, self.D = cid, spec, lod, D
        self.res = {0: 0.037, 1: 0.08, 2: 0.17}[lod]
        self.zF, self.zR = D['T'][0][0], D['T'][-1][0]
        self.L = self.zR - self.zF
        self.R = spec['wheelR']
        self.axles = [spec['frontAxle'], spec['rearAxle']]
        g = D.get('archGap', 0.045)
        self.archRs = [self.R + v for v in (g if isinstance(g, tuple) else (g, g))]
        self.archR = max(self.archRs)
        self.T = curve(D['T'])
        self.lineF = {}
        for k in ('belt', 'crest', 'wide', 'low'):
            t = D[k]
            self.lineF[k] = (curve([(p[0], p[1]) for p in t]), curve([(p[0], p[2]) for p in t]))
        self.yb = curve(D['bottom'])
        self.W = max(p[2] for p in D['wide'])
        self.plan = lambda z: self.lineF['wide'][1](z) / self.W
        self.nose, self.tail = curve(D['nose']), curve(D['tail'])
        self.sweeps = [curve(D['sweepF']), curve(D['sweepR'])]
        self.cab = D['cab']
        self.parts = []
        self.defaults()

    def defaults(self):
        """Cabin furniture from the glasshouse, unless the table says otherwise."""
        D = self.D
        c0, c1, c2, c3 = self.cab
        beltY, beltX = self.lineF['belt']
        roof = float(self.T((c1 + c2) / 2))
        floor = float(self.yb(c1)) + 0.07
        I = dict(D.get('inside', {}))
        I.setdefault('floor', floor)
        I.setdefault('hip', max(floor + 0.1, roof - 0.95))
        sz = I.get('sz', c1 + 0.24)
        I.setdefault('seat', (I.get('sx', float(beltX(sz)) * 0.46), sz))
        I.setdefault('dash', (c0 + 0.42, float(beltY(c0 + 0.12)) - 0.05))
        I.setdefault('eye', (min(roof - 0.13, I['hip'] + 0.72), I['seat'][1] - 0.06))
        I.setdefault('back', I['seat'][1] + 0.5 if not I.get('rows') else c3 - 0.1)
        D['inside'] = I
        D['cabW'] = (float(beltX(c0 + 0.45)) * 0.97, 0.6)
        D['handles'] = D.get('handles', [])

    # ------------------------------------------------------------ the loft
    def controls(self, z, z0):
        """Section control points K0..K8 at stations z (z0 = station on the centre line)."""
        D = self.D
        (by, bx), (cy, cx), (wy, wx), (ly, lx) = (self.lineF[k] for k in ('belt', 'crest', 'wide', 'low'))
        yb, xb = by(z), bx(z)
        c0, c1, c2, c3 = self.cab
        bf, br = D.get('bow', (0.2, 0.15))
        f = 1 - smooth(c1, c1 + 0.35, z)
        r = smooth(c2 - 0.35, c2, z)
        t0 = self.T(z0)
        t1 = self.T(z0 - bf * 0.3 * f + br * 0.3 * r)
        t2 = self.T(z0 - bf * f + br * r)
        crown = D.get('crown', 0.04)
        h = np.maximum(0, t2 - yb)
        k = smooth(0.02, 0.16, h)
        tum = curve(D['tumble'])(z) if isinstance(D['tumble'], list) else D['tumble']
        xr = xb - k * tum * np.maximum(0, h - crown) - (1 - k) * xb * 0.3
        yr = yb + k * np.maximum(0, h - crown) + (1 - k) * h * 0.55
        y1 = yr + (t1 - yr) * 0.82
        x1 = xr * 0.58
        xc, yc = cx(z), cy(z)
        xw, yw = wx(z), wy(z)
        xl, yl = lx(z), ly(z)
        fl = self.yb(z)
        if D.get('waist'):
            y5, x5 = (g(z) for g in (curve([(p[0], p[1]) for p in D['waist']]), curve([(p[0], p[2]) for p in D['waist']])))
        else:
            y5, x5 = yc + (yw - yc) * 0.45, xc + (xw - xc) * 0.72
        k0 = (t0 - 0.25 * y1) / 0.75
        X = [np.zeros_like(z), x1, xr, xb, xc, x5, xw, xl, xl - D.get('under', 0.05)]
        Y = [k0, y1, yr, yb, yc, y5, yw, yl, fl]
        return np.stack(X), np.stack(Y)

    RHO = (0, 1.0, 0.7, 0.35, 0.75, 1.0, 1.0, 0.7, 0)

    def section(self, s, z, z0):
        """Point (x, y) on the half section at parameter s in 0..8 (per vertex)."""
        X, Y = self.controls(z, z0)
        rho = self.D.get('rho', self.RHO)
        i = np.clip(np.floor(s + 0.5).astype(int), 0, 8)
        n = np.arange(len(s))
        out = []
        for K, mirror in ((X, True), (Y, False)):
            c = K[i, n]
            a = K[np.maximum(i - 1, 0), n]
            b = K[np.minimum(i + 1, 8), n]
            r = np.array(rho)[i]
            t = s - (i - 0.5)
            m0, m2 = (a + c) / 2, (c + b) / 2
            p0, p2 = c - r / 2 * (c - a), c + r / 2 * (b - c)
            lo, hi = (1 - r) / 2, (1 + r) / 2
            q = np.clip((t - lo) / np.maximum(r, 1e-6), 0, 1)
            mid = (1 - q) ** 2 * p0 + 2 * q * (1 - q) * c + q * q * p2
            v = np.where(t < lo, m0 + (p0 - m0) * t / np.maximum(lo, 1e-6), np.where(t > hi, p2 + (m2 - p2) * (t - hi) / np.maximum(1 - hi, 1e-6), mid))
            # Centre line: smooth across x = 0. Floor edge: straight.
            s0 = s
            if mirror:
                v = np.where(i == 0, K[1] * s0, v)
            else:
                v = np.where(i == 0, K[0] * (0.75 - s0 ** 2) + K[1] * (0.25 + s0 ** 2), v)
            v = np.where(i == 8, K[7] + (K[8] - K[7]) * np.clip(s - 7, 0, 1), v)
            out.append(v)
        return out

    def s_lines(self):
        """Parameter lines: dense in the rounded corners, evenly spaced between."""
        zc = np.array([(self.cab[1] + self.cab[2]) / 2, self.axles[0], self.axles[1]])
        X, Y = self.controls(zc, zc)
        rho = self.D.get('rho', self.RHO)
        out = [0.0]
        for i in range(8):
            d = float(np.hypot(X[i + 1] - X[i], Y[i + 1] - Y[i]).max())
            r0, r1 = rho[i] / 2, 1 - rho[i + 1] / 2  # straight part of segment i → i+1
            q = {0: 1, 1: 1.2, 2: 2}[self.lod]
            for a, b, bent in ((0, r0, True), (r0, r1, False), (r1, 1, True)):
                if b - a < 1e-3:
                    continue
                n = max(2 if bent and self.lod < 2 else 1, int(round((b - a) * d / self.res * (1.15 if bent else 0.85) / q ** 0.3)))
                out += [i + a + (b - a) * k / n for k in range(1, n + 1)]
        return np.unique(np.round(out, 5))

    def shell(self):
        D = self.D
        s = self.s_lines()
        top, sd = s[s <= 4.0001], s[s >= 3.9999]
        A = np.unique(np.concatenate([-top / 4, top / 4]))
        B = np.unique(1 - (sd - 4) / 2)
        # Stations: closer together at both ends, at the glass and where the T line is steep.
        t = [0.0]
        z = self.zF
        steep = lambda q: abs(float(self.T(q + 0.02) - self.T(q - 0.02))) / 0.04
        while z < self.zR - 1e-6:
            e = min(z - self.zF, self.zR - z)
            step = self.res * 1.45 * (0.55 + 0.45 * min(1, e / 0.3)) / math.hypot(1, min(3, steep(z + 0.01)) * 0.7)
            z = min(self.zR, z + step)
            t.append((z - self.zF) / self.L)
        if len(t) > 2 and (t[-1] - t[-2]) * self.L < self.res * 0.3:
            t.pop(-2)
        C = np.array(t) * 2 - 1
        P, polys = grid_box(A, B, C)
        a, b, c = P.T
        t = (c + 1) / 2
        z0 = self.zF + t * self.L
        z = z0.copy()
        st, ss = np.abs(a) * 4, 4 + (1 - b) * 2
        n = len(z)
        ff, fr = smooth(0.3, 0, t), smooth(0.7, 1, t)
        for _ in range(3):
            xt, yt = self.section(st, z, z0)
            xs, ys = self.section(ss, z, z0)
            xc, yc = self.section(np.full(n, 4.0), z, z0)
            y0 = self.yb(z)
            x = xt / xc * xs
            y = y0 + (ys - y0) / np.maximum(yc - y0, 1e-6) * (yt - y0)
            u = np.clip(np.abs(x) / self.W, 0, 1.02)
            z = z0 + (self.nose(y) + self.sweeps[0](u)) * ff - (self.tail(y) + self.sweeps[1](u)) * fr
        x = np.sign(a) * x
        Q = np.stack([x, y, z], 1)
        # Round the edges of the nose and tail caps.
        for end, key, std in ((-1, 'softF', 0.11), (1, 'softR', 0.07)):
            rad = D.get(key, std)
            its = int(round((rad / self.res) ** 2 * 1.6))
            if its < 1:
                continue
            e = np.where((np.abs(c - end) < 1e-9) & ((np.abs(np.abs(a) - 1) < 1e-9) | (np.abs(b - 1) < 1e-9)))[0]
            zone = np.where(np.abs(Q[:, 2] - (self.zF if end < 0 else self.zR)) < 1.0)[0]
            d = np.full(n, 9.0)
            for k in range(0, len(zone), 2000):
                q = zone[k:k + 2000]
                d[q] = np.sqrt(((Q[q][:, None] - Q[e][None]) ** 2).sum(2)).min(1)
            w = np.clip(1.5 - d / (rad * 1.6), 0, 1)[:, None] * 0.6
            E = np.array([(p[i], p[(i + 1) % len(p)]) for p in polys for i in range(len(p))])
            E = E[(w[E[:, 0], 0] > 0) | (w[E[:, 1], 0] > 0)]
            # Each inner edge is listed twice, once per direction: together they count both ways.
            deg = np.bincount(E[:, 0], minlength=n)[:, None]
            for _ in range(its):
                acc = np.zeros_like(Q)
                for ax in range(3):
                    acc[:, ax] = np.bincount(E[:, 0], Q[E[:, 1], ax], minlength=n)
                Q = Q + np.where(deg > 0, acc / np.maximum(deg, 1) - Q, 0) * w
        sh = orient(Surf(Q, polys))
        return self.shape_features(sh)

    def coords(self, s, view):
        return {'side': (s.z, s.y), 'front': (np.abs(s.x), s.y), 'rear': (np.abs(s.x), s.y), 'top': (np.abs(s.x), s.z)}[view]

    def facing(self, s, view):
        return {'side': np.abs(s.N[:, 0]), 'front': -s.N[:, 2], 'rear': s.N[:, 2], 'top': s.N[:, 1]}[view]

    def shape_features(self, s):
        """Creases, dents, scoops and bulges pushed into the smooth body: ('line', view, path, width, height[, sharp side width]) or ('area', view, polygon, edge, height)."""
        push = np.zeros(len(s.P))
        for (k, view, pts, w, h, *more) in self.D.get('form', []):
            u, v = self.coords(s, view)
            m = smooth(0.1, 0.45, self.facing(s, view))
            if k == 'line':
                d, sd = path_dist(u, v, pts)
                ww = np.where(sd > 0, w, more[0] if more else w)
                push += h * np.exp(-(d / ww) ** 2) * m
            else:
                push += h * smooth(0, -w, sd_poly(u, v, pts, min(w, 0.05))) * m
        # Wheel-arch lips.
        fl = self.D.get('flare', (0.012, 0.014))
        fw = self.D.get('flareW', 0.12)
        for k, za in enumerate(self.axles):
            d = self.arch_sd(s, k)
            push += fl[k] * bump(np.maximum(d, 0), 0.0, fw) * smooth(0.2, 0.6, np.abs(s.N[:, 0]))
        P = s.P + s.N * push[:, None]
        return Surf(P, s.polys)

    # ------------------------------------------------------------ fields
    def arch_sd(self, s, k):
        z, y = s.z - self.axles[k], s.y - self.R - 0.005
        A = self.D.get('archPoly')
        if A:
            pts = A[k] if isinstance(A, tuple) else A
            return sd_poly(z, s.y, pts, 0.03) if pts else np.hypot(z, y) - self.archRs[k]
        return np.hypot(z, y) - self.archRs[k]

    def arch(self, s, grow=0.0):
        f = 1e9
        for k in range(2):
            f = np.minimum(f, self.arch_sd(s, k) - grow)
        f = np.maximum(np.maximum(f, self.W * 0.5 - np.abs(s.x)), np.minimum((s.N[:, 1] - 0.84) * 0.4, 0.05))
        cover = self.D.get('spats')
        if cover:  # closed upper part of the rear arch
            f = np.maximum(f, s.y - cover)
        return f

    def view(self, view, pts, r=0.02, lim=None):
        one = view.endswith('1')  # one side of the car only (not mirrored)
        v0 = view.rstrip('1')

        def f(s):
            u, v = self.coords(s, v0)
            if one and v0 != 'side':
                u = s.x
            d = sd_poly(u, v, pts, r)
            if v0 == 'side':
                d = np.maximum(d, (lim if lim is not None else 0.3) - np.abs(s.x))
                d = np.maximum(d, (0.12 - np.abs(s.N[:, 0])) * 0.3)
                if one:
                    d = np.maximum(d, -s.x)
            elif v0 == 'front':
                d = np.maximum(d, s.z - (self.zF + (lim if lim is not None else 0.9)))
            elif v0 == 'rear':
                d = np.maximum(d, (self.zR - (lim if lim is not None else 0.8)) - s.z)
            else:
                d = np.maximum(d, (0.12 - s.N[:, 1]) * 0.4)
                if lim is not None:
                    d = np.maximum(d, lim - s.y)
            return d
        return f

    def sharp(self, s, f, pts=None, thin=0.0):
        """Finer mesh along an outline: the smaller the shape, the finer."""
        if self.lod == 2:
            return s
        if pts is not None:
            P = np.array(pts)
            P[:, 0] = np.maximum(P[:, 0], 0) if P[:, 0].min() == -1 else P[:, 0]
            thin = float(np.min(P.max(0) - P.min(0)))
        if self.lod == 1:
            return refine(s, f, 0.03, 1, 0.1) if thin < 0.12 else s
        size = min(0.02, max(0.007, thin / 6))
        return refine(s, f, size, 1 if size > 0.015 else 2, 0.25 if thin > 0.05 else 0.7)

    # ------------------------------------------------------------ assembly
    def skin(self, name, mat, s):
        """A painted panel, with any stripes cut into it."""
        if not len(s):
            return
        s = flange(s, 0.014) if self.lod == 0 else s
        for (view, pts, slot) in self.D.get('stripes', []):
            if mat != 'paint':
                break
            q, s = split(s, self.view(view, pts, 0.0))
            self.add(name, slot, q)
        self.add(name, mat, s)

    def line_field(self, view, pts, w):
        def f(s):
            u, v = self.coords(s, view)
            return np.maximum(path_dist(u, v, pts)[0] - w, (0.2 - self.facing(s, view)) * 0.2)
        return f

    def build(self):
        D, lod = self.D, self.lod
        gap = {0: 0.0055, 1: 0.0, 2: 0.0}[lod]
        shell = self.shell()
        low = lambda s: np.maximum(s.y - self.yb(s.z) - 0.012, s.N[:, 1] + 0.35)
        under, body = split(shell, low)
        body = clip(body, lambda s: -self.arch(s))
        under = clip(under, lambda s: -self.arch(s))
        full = body
        if lod == 0:
            res, self.res = self.res, 0.08
            rough = self.shell()
            self.res = res
            rough = clip(rough, lambda s: -self.arch(s))
            under = clip(rough, low)
        else:
            rough = full
        rough = clip(rough, lambda s: -low(s))
        if 'bed' in D:
            z0, z1, bw = D['bed']
            body = clip(body, lambda s: -np.maximum(sd_poly(np.abs(s.x), s.z, [(-1, z0), (bw, z0), (bw, z1), (-1, z1)]), (0.4 - s.N[:, 1]) * 0.4))
        holes, panes = [], []
        for L in D.get('lamps', []):
            f = self.view(L['view'], L['pts'], L.get('r', 0.02), L.get('lim'))
            body = self.sharp(body, f, L['pts'])
            band = L.get('ring')
            if band and lod < 2:
                p, body = split(body, lambda s, f=f, w=band[1]: f(s) - w, 0)
                p, ring = split(p, f, 0)
                self.add(L['name'] + '_ring', band[0], flange(ring, 0.012).moved(0.002) if lod == 0 else ring)
            else:
                p, body = split(body, f, gap * 0.7)
            holes.append(f)
            self.lamp2(L, p)
        for G in D.get('grilles', []):
            f = self.view(G['view'], G['pts'], G.get('r', 0.02), G.get('lim'))
            body = self.sharp(body, f, G['pts'])
            band = G.get('ring')
            if band and lod < 2:
                p, body = split(body, lambda s, f=f, w=band[1]: f(s) - w, 0)
                p, ring = split(p, f, 0)
                self.add(G['name'] + '_ring', band[0], flange(ring, 0.012).moved(0.003) if lod == 0 else ring)
            else:
                p, body = split(body, f, 0)
            holes.append(f)
            self.grille2(G, p)
        self.glassS = {}
        for W in D['glass']:
            for sd, tag in (((-1, 'L'), (1, 'R')) if W['view'] == 'side' else ((0, ''),)):
                flat = self.view(W['view'], W['pts'], W.get('r', 0.025), W.get('lim'))
                base = (lambda s, flat=flat, v=W['view'], n=W.get('face', 0.22): np.maximum(flat(s), (n - self.facing(s, v)) * 0.25)) if W['view'] in ('front', 'rear') else flat
                f = (lambda s, base=base, sd=sd: np.maximum(base(s), 0.1 - s.x * sd)) if sd else base
                edge = W.get('frame', 0.014)
                body = self.sharp(body, f, W['pts'])
                band, body = split(body, lambda s, f=f: f(s) - edge, 0)
                g, frame = split(band, f, 0)
                panes.append(f)
                nm = 'Glass_' + W['name'] + tag
                self.add(nm + '_frame', W.get('frameMat', 'trim'), frame)
                self.add(nm, W.get('mat', 'glass'), g)
                self.glassS[W['name'] + tag] = g
                if lod == 0:
                    self.add(nm + '_edge', 'trim', self.rim(g, 0.012))
        # Coloured fields that are not separate panels: black pillars, sills, roofs, bumpers.
        for (name, slot, view, pts, *r) in D.get('fields', []):
            p, body = split(body, self.view(view, pts, r[0] if r else 0.0, r[1] if len(r) > 1 else None), gap * 0.5)
            self.add(name, slot, flange(p, 0.012) if lod == 0 and len(p) else p)
        for (name, slot, view, pts, w) in D.get('lines', []) if lod < 2 else []:
            f = self.line_field(view, pts, w)
            body = refine(body, f, 0.012 if lod == 0 else 0.03, 2, 0.6)
            p, body = split(body, f, 0)
            self.add(name, slot, p)
        cl = D.get('cladding', 0.0)
        if cl or D.get('archClad'):
            f = lambda s: np.minimum(s.y - (self.yb(s.z) + cl), self.arch(s, D.get('archClad', 0.0)) if D.get('archClad') else 1e9)
            p, body = split(body, f, gap * 0.6)
            self.panel('Panel_Cladding', D.get('cladMat', 'trim'), p)
        for (name, view, pts, *o) in D['panels']:
            opt = o[0] if o else {}
            if view in ('nose', 'tail'):
                g = curve([(p[1], p[0]) for p in pts])
                f = (lambda s, g=g: s.z - g(s.y)) if view == 'nose' else (lambda s, g=g: g(s.y) - s.z)
            else:
                f = self.view(view, pts, opt.get('r', 0.04), opt.get('lim'))
                if view == 'side' and opt.get('clear', True):
                    c = D.get('doorArch', 0.05)
                    f = lambda s, g=f: np.maximum(g(s), -self.arch(s, c))
            p, body = split(body, f, gap)
            self.skin(name, opt.get('mat', 'paint'), p)
        if lod == 0:
            for (view, pts) in D.get('seams', []):
                f = self.line_field(view, pts, 0.0028)
                _, body = split(refine(body, f, 0.012, 2, 0.6), f, 0)
        self.skin('Panel_Body', 'paint', body)
        self.add('Under', 'under', under)
        c0, c1, c2, c3 = self.cab
        if lod < 2:
            back = rough
            if 'bed' in D:
                back = clip(back, lambda s: s.z - D['bed'][0])
            for f in holes + panes:
                back = clip(back, lambda s, f=f: -(f(s) - 0.004))
            self.add('Backing', 'under', back.moved(-0.018))
            by = self.lineF['belt'][0]
            lining = clip(rough, lambda s: np.maximum(by(s.z) - 0.02 - s.y, np.maximum(c0 - 0.05 - s.z, s.z - c3 - 0.1)))
            for f in panes:
                lining = clip(lining, lambda s, f=f: -f(s))
            self.add('Lining', 'liner', lining.moved(-0.035).flipped())
            I = D['inside']
            tub = clip(rough, lambda s: np.maximum(np.maximum(c0 - 0.1 - s.z, s.z - min(c3, I['back'] + 0.25)), s.y - by(s.z)))
            self.add('Tub', 'interior', tub.moved(-0.06).flipped())
        self.wells2()
        if lod == 0:
            self.archlips(full)
        self.details2(full)
        if lod < 2:
            n0 = len(self.parts)
            self.interior()
            # Low cars have low seats: squeeze the standard one under the roof.
            I = D['inside']
            z = I['seat'][1] + 0.4
            top = float(self.T(z)) - 0.09
            k = min(1.0, (top - I['floor']) / (I['hip'] + 0.86 - I['floor']))
            for name, mat, q, bind in self.parts[n0:]:
                if name == 'Seat' and k < 1:
                    q.P[:, 1] = I['floor'] + (q.P[:, 1] - I['floor']) * k
            self.cabin_extras()
        if D.get('rearW'):
            pass
        return self

    # ------------------------------------------------------------ lamps
    def lamp2(self, L, p):
        """opts: mat (lens), depth, el = [('ball'|'ring'|'disc', x, y, r[, slot]) | ('line', path, r[, slot]) | ('fill', slot)], bowl slot."""
        if not len(p):
            return
        name, mat, depth, view = L['name'], L.get('mat', 'headlens'), L.get('depth', 0.06), L['view'].rstrip('1')
        lit = 'headlight' if mat == 'headlens' else 'taillight'
        if self.lod == 2:
            return self.add(name, L.get('far', lit if mat in ('headlens', 'taillens') else mat), p)
        self.add(name + '_lens', mat, p)
        if depth <= 0:
            return
        d = self.into(view, depth)
        off = lambda s: s.P + (d if view != 'side' else np.stack([-np.sign(s.x) * depth, 0 * s.x, 0 * s.x], 1))
        back = p.copy(); back.P = off(p)
        fill = next((e for e in L.get('el', []) if e[0] == 'fill'), None)
        self.add(name + '_bowl', fill[1] if fill else L.get('bowl', 'lampbowl'), back)
        w = self.sweep_edge(p, d) if view != 'side' else None
        if w is not None:
            self.add(name + '_wall', L.get('wall', 'lampbowl'), w)
        u, v = self.coords(p, view)
        dn = d / (np.linalg.norm(d) or 1)
        sides = (-1, 1) if not L['view'].endswith('1') else (0,)

        def at(x, y, sd, deep):
            uu = np.where(True, u, u)
            m = (p.x * sd >= -0.02) if sd else np.ones(len(p.P), bool)
            idx = np.where(m)[0]
            i = idx[np.argmin((uu[idx] - x) ** 2 + (v[idx] - y) ** 2)]
            q = p.P[i].copy()
            if view == 'side':
                return np.array([q[0] - np.sign(q[0]) * deep, y, x])
            X = sd * x if sd else x
            return np.array([X, y, q[2]]) + dn * deep if view != 'top' else np.array([X, q[1], y]) + dn * deep
        ax = 'z' if view in ('front', 'rear') else 'y'
        s1 = 1 if view == 'front' else -1
        for e in L.get('el', []):
            for sd in sides:
                if e[0] == 'line':
                    _, path, r, *m = e
                    pts = []
                    for (x0, y0), (x1, y1) in zip(path[:-1], path[1:]):
                        n = max(2, int(math.hypot(x1 - x0, y1 - y0) / 0.035))
                        pts += [at(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, sd, depth * 0.35) for k in range(n)]
                    pts.append(at(*path[-1], sd, depth * 0.35))
                    self.add(name + '_strip', m[0] if m else ('drl' if lit == 'headlight' else 'taillight'), tube([tuple(q) for q in pts], r, 8 if self.lod == 0 else 4))
                elif e[0] in ('ball', 'ring', 'disc'):
                    _, x, y, r, *m = e
                    c = at(x, y, sd, depth * 0.6)
                    slot = m[0] if m else lit
                    seg = 22 if self.lod == 0 else 10
                    if ax != 'z':
                        prof = [(-0.012, 0.0001), (-0.008, r * 0.5), (0.0, r * 0.86), (0.012, r)]
                        self.add(name + '_bulb', slot, orient(lathe(prof, seg, 'y')).translate(*c))
                        continue
                    if e[0] == 'ball':
                        cup = lathe([(-0.02 * s1, r * 1.18), (0.0, r * 1.2), (0.03 * s1, r * 0.95), (0.05 * s1, r * 0.5)], seg, 'z').translate(*c)
                        self.add(name + '_reflector', 'chrome', cup)
                        self.add(name + '_bulb', slot, orient(lathe([(-0.012 * s1, 0.0001), (-0.01 * s1, r * 0.5), (0.0, r * 0.86), (0.012 * s1, r * 0.95)], seg, 'z').translate(*c)))
                    elif e[0] == 'disc':
                        self.add(name + '_bulb', slot, orient(lathe([(-0.006 * s1, 0.0001), (-0.004 * s1, r * 0.8), (0.004 * s1, r), (0.02 * s1, r)], seg, 'z').translate(*c)))
                    else:
                        t = [(c[0] + r * math.cos(q), c[1] + r * math.sin(q), c[2]) for q in np.linspace(0, 2 * math.pi, 25 if self.lod == 0 else 11)]
                        self.add(name + '_strip', m[0] if m else ('drl' if lit == 'headlight' else 'taillight'), tube(t, r * (m[1] if len(m) > 1 else 0.13), 6, False))

    @staticmethod
    def into(view, depth):
        return np.array({'front': (0, 0, depth), 'rear': (0, 0, -depth), 'top': (0, -depth, 0), 'side': (0, 0, 0)}[view], float)

    # ------------------------------------------------------------ grilles and vents
    def grille2(self, G, p):
        """opts: depth, kind ('solid' | 'bars' | 'slats' | 'mesh' | 'open'), bar = (spacing, radius, slot, share of depth), back slot."""
        if not len(p):
            return
        name, view, depth = G['name'], G['view'].rstrip('1'), G.get('depth', 0.05)
        kind = G.get('kind', 'solid')
        backM = G.get('back', 'grille')
        if self.lod == 2:
            return self.add(name, G.get('far', backM), p)
        if view == 'side':
            parts = [(clip(p, lambda s, q=q: -s.x * q), np.array([-q * depth, 0, 0.0])) for q in (-1, 1)]
        else:
            parts = [(p, self.into(view, depth))]
        for q, d in parts:
            if not len(q):
                continue
            b = q.copy(); b.P = b.P + d
            self.add(name, backM, b)
            w = self.sweep_edge(q, d)
            if w is not None:
                self.add(name + '_wall', G.get('wall', 'trim'), w)
            if self.lod or kind in ('solid', 'open'):
                continue
            sp, rad, slot, deep = G.get('bar', (0.034, 0.0055, 'gloss', 0.4))
            u, v = (q.z, q.y) if view == 'side' else (q.x, q.z) if view == 'top' else (q.x, q.y)
            u0, u1, v0, v1 = u.min(), u.max(), v.min(), v.max()

            def lay(line):
                run = []
                runs = [run]
                for (a, c) in line:
                    k = np.argmin((u - a) ** 2 + (v - c) ** 2)
                    if (u[k] - a) ** 2 + (v[k] - c) ** 2 < 0.02 ** 2:
                        x = q.P[k] + d * deep
                        run.append((x[0], c, a) if view == 'side' else (a, x[1], c) if view == 'top' else (a, c, x[2]))
                    elif run:
                        run = []; runs.append(run)
                for r in runs:
                    if len(r) > 2:
                        self.add(name + '_bars', slot, tube(r, rad, 6))
            n = lambda l: max(4, int(l / 0.04))
            if kind == 'bars':
                for c in np.arange(v0 + sp * 0.6, v1 - rad, sp):
                    lay([(a, c) for a in np.linspace(u0, u1, n(u1 - u0))])
            elif kind == 'slats':
                for a in np.arange((u0 + u1) / 2 - math.floor((u1 - u0) / 2 / sp) * sp, u1, sp):
                    lay([(a, c) for c in np.linspace(v0, v1, n(v1 - v0) + 2)])
            elif kind == 'mesh':
                h = v1 - v0
                for sg in (-1, 1):
                    for a in np.arange(u0 - h, u1 + h, sp):
                        lay([(a + sg * (c - v0), c) for c in np.linspace(v0, v1, n(h) + 3)])

    def wells2(self):
        n = {0: 22, 1: 12, 2: 8}[self.lod]
        for za, r in zip(self.axles, self.archRs):
            r = r - 0.004 if not self.D.get('archPoly') else r + 0.04
            y0 = float(self.yb(za))
            a0 = math.asin(max(-0.95, min(0.95, (y0 - self.R) / r)))
            for sd in (-1, 1):
                xo = sd * (float(self.lineF['wide'][1](za)) - 0.03)
                xi = sd * (self.spec['track'] / 2 - self.spec['wheelW'] / 2 - 0.09)
                P, polys = [], []
                for k in range(n + 1):
                    t = a0 + (math.pi - 2 * a0) * k / n
                    zz, yy = za + r * math.cos(t), self.R + 0.005 + r * math.sin(t)
                    P += [(xo, yy, zz), (xi, yy, zz)]
                    if k:
                        i = 2 * k
                        polys.append((i - 2, i, i + 1, i - 1))
                s = Surf(np.array(P), polys)
                want = np.stack([np.zeros(len(P)), self.R - s.y, za - s.z], 1)
                if (s.N * want).sum() < 0:
                    s = s.flipped()
                w = Surf(np.array([(xi, self.R, za)] + [P[2 * k + 1] for k in range(n + 1)]), [(0, k, k + 1) for k in range(1, n + 1)])
                if (w.N[:, 0] * sd).sum() < 0:
                    w = w.flipped()
                self.add('Well', 'under', join(s, w))

    # ------------------------------------------------------------ bolt-on parts
    def on(self, shell, view, u, v, sd=1):
        """Point of the body at view coordinates."""
        P, N = shell.P, shell.N
        if view == 'side':
            m = (P[:, 0] * sd > 0.2) & (np.abs(N[:, 0]) > 0.3)
            d = (P[:, 2] - u) ** 2 + (P[:, 1] - v) ** 2
        elif view == 'top':
            m = N[:, 1] > 0.2
            d = (P[:, 0] - u * sd) ** 2 + (P[:, 2] - v) ** 2
        else:
            m = (N[:, 2] < -0.12) if view == 'front' else (N[:, 2] > 0.12)
            m = m & ((P[:, 2] < self.zF + 1.0) if view == 'front' else (P[:, 2] > self.zR - 1.0))
            d = (P[:, 0] - u * sd) ** 2 + (P[:, 1] - v) ** 2
        i = np.where(m)[0]
        return P[i[np.argmin(d[i])]]

    def details2(self, sb):
        D, lod = self.D, self.lod
        self.mirrors(sb)
        if lod == 2:
            self.big_parts(sb)
            return
        for h in D['handles']:
            z, y, *o = h
            slot = D.get('handleMat', 'paint')
            for sd in (-1, 1):
                x = abs(self.on(sb, 'side', z, y, sd)[0])
                l = o[0] if o else 0.15
                self.add('Handle', slot, orient(rbox(0.02, 0.022, l, 0.009, 2)).translate(sd * (x + 0.012), y, z))
                if lod == 0:
                    self.add('Handle', 'under', orient(rbox(0.006, 0.04, l * 0.6, 0.003, 1)).translate(sd * (x + 0.001), y, z))
        pl = D.get('plate', (None, None))
        for rear in (False, True):
            y = pl[1 if rear else 0]
            if y is None:
                continue
            z = self.on(sb, 'rear' if rear else 'front', 0.0, y)[2] + (pl[2] if len(pl) > 2 and rear else 0)
            s = 1 if rear else -1
            P = np.array([(-0.26, y - 0.057, z + s * 0.014), (0.26, y - 0.057, z + s * 0.014), (0.26, y + 0.057, z + s * 0.014), (-0.26, y + 0.057, z + s * 0.014)])
            q = Surf(P, [(0, 1, 2, 3)] if rear else [(3, 2, 1, 0)])
            q.uv = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], float) if rear else np.array([(1, 0), (0, 0), (0, 1), (1, 1)], float)
            self.add('Plate_' + ('R' if rear else 'F'), 'plate', q)
            self.add('Plate_' + ('R' if rear else 'F'), 'trim', orient(rbox(0.54, 0.13, 0.016, 0.005, 1)).translate(0, y, z + s * 0.004))
        for ex in D.get('exhaust', []):
            x, y, r, *o = ex
            slot = o[0] if o else 'chrome'
            for sd in ((-1, 1) if x > 0.001 else (1,)):
                z = o[1] if len(o) > 1 else self.on(sb, 'rear', x, max(y, float(self.yb(self.zR - 0.1)) + 0.04), sd)[2]
                t = lathe([(-0.16, r * 0.8), (0.03, r * 0.82), (0.036, r * 0.9), (0.03, r), (-0.16, r)], 20 if lod == 0 else 10, 'z').translate(sd * x, y, z - 0.015)
                self.add('Exhaust', slot, t, 'rigid')
                self.add('Exhaust', 'under', orient(lathe([(-0.12, r * 0.8), (-0.12, 0.0001)], 14, 'z')).translate(sd * x, y, z - 0.015), 'rigid')
        if lod == 0:
            self.wipers2()
            self.underbody()
        self.big_parts(sb)

    def mirrors(self, sb):
        D, lod = self.D, self.lod
        m = D.get('mirror')
        if not m:
            return
        z, y, sz, style = (*m, 'pod')[:4]
        slot = D.get('mirrorMat', 'paint')
        for sd, tag in ((-1, 'L'), (1, 'R')):
            foot = self.on(sb, 'side', z, y - 0.04, sd)
            xd = abs(foot[0])
            n = 4 if lod == 0 else 1
            if style == 'round':
                hx, hy = xd + 0.09, y + 0.07 * sz
                cup = orient(lathe([(0.03, 0.055 * sz), (0.0, 0.056 * sz), (-0.03, 0.045 * sz), (-0.05, 0.02 * sz), (-0.054, 0.0001)], 20 if lod == 0 else 8, 'z')).translate(sd * hx, hy, z)
                self.add(f'Mirror_{tag}', slot, cup, 'rigid')
                self.add(f'Mirror_{tag}', slot, tube([(sd * (xd - 0.01), y - 0.02, z), (sd * (xd + 0.05), y + 0.01, z), (sd * hx, hy - 0.045 * sz, z)], 0.007, 6), 'rigid')
                self.add(f'Mirror_{tag}', 'mirror', orient(lathe([(0.031, 0.0001), (0.031, 0.05 * sz)], 18 if lod == 0 else 8, 'z')).translate(sd * hx, hy, z), 'rigid')
                continue
            far = {'pod': 0.06, 'stalk': 0.13, 'flag': 0.05, 'box': 0.05}[style]
            wide, tall, deep = {'pod': (0.19, 0.125, 0.11), 'stalk': (0.2, 0.105, 0.12), 'flag': (0.17, 0.11, 0.09), 'box': (0.17, 0.2, 0.08)}[style]
            wide, tall = wide * sz, tall * sz
            hx = xd + far + wide / 2

            def warp(Q, sd=sd):
                Q = Q.copy()
                k = np.clip(-Q[:, 2] / (deep * 0.6), 0, 1)
                Q[:, 1] *= 1 - 0.3 * k
                Q[:, 0] *= 1 - 0.2 * k
                Q[:, 2] += 0.035 * (Q[:, 0] * sd / 0.12)
                return Q
            hy = y + (0.035 if style != 'stalk' else 0.05)
            self.add(f'Mirror_{tag}', slot, orient(rbox(wide, tall, deep, 0.04 if style != 'box' else 0.02, n, warp)).translate(sd * hx, hy, z), 'rigid')
            if lod == 0:
                g = orient(rbox(wide * 0.84, tall * 0.78, 0.012, 0.025, 3)).translate(sd * hx, hy, z + deep * 0.5 + 0.004)
                g.P[:, 2] += 0.035 * ((g.P[:, 0] * sd - hx) / 0.12)
                self.add(f'Mirror_{tag}', 'mirror', g, 'rigid')
            arm = D.get('mirrorArm', 'trim')
            self.add(f'Mirror_{tag}', arm, tube([(sd * (xd - 0.03), y - 0.03, z + 0.01), (sd * (xd + far * 0.6), y - 0.012, z + 0.005), (sd * (hx - wide * 0.2), hy - tall * 0.3, z)], [0.018, 0.012, 0.014], 8 if lod == 0 else 5), 'rigid')

    def wipers2(self):
        g = self.glassS.get('Windshield')
        if g is None or not len(g) or self.D.get('wipers') == 0:
            return
        lo = lambda x: g.y[np.abs(g.x - x) < 0.05].min() if (np.abs(g.x - x) < 0.05).any() else g.y.min()
        at = lambda x, y: g.P[np.argmin((g.x - x) ** 2 + (g.y - y) ** 2)]
        w = np.abs(g.x).max()
        for x0, x1 in (((-0.72, -0.02), (0.0, 0.66)) if self.D.get('wipers', 2) == 2 else ((-0.55, 0.35),)):
            path = []
            for t in np.linspace(0, 1, 8):
                x = (x0 + (x1 - x0) * t) * w
                q = at(x, lo(x) + 0.03 + 0.035 * t)
                path.append((q[0], q[1] + 0.006, q[2] - 0.012))
            self.add('Wiper', 'trim', tube(path, 0.0055, 6))
            self.add('Wiper', 'trim', tube([path[3], (path[1][0], path[1][1] - 0.045, path[1][2] - 0.03)], 0.006, 6))

    def big_parts(self, sb):
        D = self.D
        for (kind, *o) in D.get('parts', []):
            getattr(self, 'p_' + kind)(sb, *o)

    def both(self, name, mat, s, bind='skin', mirror=True):
        self.add(name, mat, s, bind)
        if mirror:
            self.add(name, mat, s.mirror(), bind)

    def p_box(self, sb, name, mat, size, pos, r=0.01, rot=None, mirror=True, bind='skin', near=0):
        """A rounded box; `near`: 0 always, 1 not on the far model."""
        if near and self.lod == 2:
            return
        s = orient(rbox(*size, r, {0: 3, 1: 1, 2: 1}[self.lod]))
        for ax, a in (rot or {}).items():
            s = s.rot(ax, a)
        self.both(name, mat, s.translate(*pos), bind, mirror)

    def p_tube(self, sb, name, mat, path, r, mirror=True, bind='skin'):
        if self.lod == 2 and (r if not isinstance(r, list) else max(r)) < 0.02:
            return
        self.both(name, mat, tube(path, r, {0: 10, 1: 6, 2: 4}[self.lod]), bind, mirror)

    def p_plate(self, sb, name, mat, pts, thick, axis='x', at=0.0, mirror=True, bind='skin'):
        """A flat sheet: outline in (z, y) for axis x, (x, z) for axis y, (x, y) for axis z."""
        P = np.array(pts, float)
        n = len(P)
        area = sum(P[i - 1][0] * P[i][1] - P[i][0] * P[i - 1][1] for i in range(n))
        if area < 0:
            P = P[::-1]
        def lift(q, h):
            return {'x': (h, q[1], q[0]), 'y': (q[0], h, q[1]), 'z': (q[0], q[1], h)}[axis]
        V, F = [], []
        for h, rev in ((at - thick / 2, True), (at + thick / 2, False)):
            o = len(V); V += [lift(q, h) for q in P]; F.append(tuple(range(o, o + n))[::-1 if rev else 1])
        for i in range(n):
            j = (i + 1) % n
            o = len(V); V += [lift(P[i], at - thick / 2), lift(P[j], at - thick / 2), lift(P[j], at + thick / 2), lift(P[i], at + thick / 2)]; F.append((o, o + 1, o + 2, o + 3))
        self.both(name, mat, orient(Surf(np.array(V), F)), bind, mirror)

    def p_wing(self, sb, mat, z, y, half, chord, o=None):
        """Rear wing. o: thick, tilt, bow (centre higher), sweep (tips back), posts [(x, z foot, y foot)], ends (height, drop, chord, slot), postMat, loop (blend into the body)."""
        o = o or {}
        th = o.get('thick', 0.028)
        def warp(Q):
            Q = Q.copy()
            k = np.abs(Q[:, 0]) / half
            u = Q[:, 2] / chord
            Q[:, 1] = Q[:, 1] * (1 - 0.55 * np.clip(u + 0.2, 0, 1)) + 0.10 * chord * (u + 0.5) ** 2 + u * chord * math.tan(o.get('tilt', 0.12))
            Q[:, 1] -= o.get('bow', 0.0) * k ** 2
            Q[:, 2] += o.get('sweep', 0.0) * k ** 2
            return Q
        self.add('Wing', mat, orient(rbox(half * 2, th, chord, th * 0.48, {0: 3, 1: 1, 2: 1}[self.lod], warp)).translate(0, y, z), 'rigid')
        for (x, zf, yf) in o.get('posts', []):
            a, b = np.array([x, yf - 0.03, zf]), np.array([o.get('postTop', x), y - th * 0.3, z + o.get('postZ', 0.0)])
            w = o.get('postW', 0.13)
            V, F = [], []
            for k in range(5):
                q = a + (b - a) * k / 4
                c = w * (1.25 - 0.35 * k / 4)
                for dx, dz in ((-0.009, -c / 2), (0.009, -c / 2), (0.009, c / 2), (-0.009, c / 2)):
                    V.append((q[0] + dx, q[1], q[2] + dz))
                if k:
                    i = 4 * k
                    for j in range(4):
                        F.append((i - 4 + j, i - 4 + (j + 1) % 4, i + (j + 1) % 4, i + j))
            self.both('Wing', o.get('postMat', mat), orient(Surf(np.array(V), F)), 'rigid')
        if o.get('ends'):
            up, down, ch, slot = o['ends']
            s = orient(rbox(0.014, up + down, ch, 0.006, 2 if self.lod == 0 else 1)).translate(half, y + (up - down) / 2 - o.get('bow', 0), z + o.get('sweep', 0))
            self.both('Wing', slot, s, 'rigid')

    def p_lip(self, sb, mat, half, h, back, lift, z=None, curveIn=0.1):
        """Spoiler along the edge of the deck (ducktail)."""
        z = (self.zR if z is None else z)
        xs = np.linspace(-half, half, {0: 27, 1: 13, 2: 5}[self.lod])
        V, F = [], []
        for x in xs:
            u = abs(x) / half
            zz = z - curveIn * u ** 2.4
            q = self.on(sb, 'top', abs(x), zz - 0.12, 1 if x >= 0 else -1)
            e = h * (1 - 0.35 * u ** 4)
            y0 = q[1]
            V += [(x, y0 - 0.004, zz - 0.13), (x, y0 + lift * 0.35, zz - 0.05), (x, y0 + e, zz + back), (x, y0 + e - 0.018, zz + back + 0.004), (x, y0 - 0.02, zz - 0.02)]
        for i in range(len(xs) - 1):
            for k in range(4):
                a = i * 5 + k
                F.append((a, a + 5, a + 6, a + 1))
        s = Surf(np.array(V), F)
        s = s if s.N[:, 1].sum() > 0 else s.flipped()
        self.add('Spoiler', mat, s)

    def p_bumper(self, sb, end, y, half, hh, out, mat='chrome', wrap=0.25, thick=0.05, name='Bumper'):
        """A separate blade across the nose or tail that wraps around the corners."""
        s = 1 if end == 'rear' else -1
        pts = []
        n = {0: 18, 1: 9, 2: 4}[self.lod]
        for x in np.linspace(0, half, n):
            q = self.on(sb, end, x, y)
            pts.append((x, y, q[2] + s * out))
        zc = pts[-1][2]
        for k in range(1, {0: 6, 1: 3, 2: 2}[self.lod] + 1):
            t = k / {0: 6, 1: 3, 2: 2}[self.lod]
            pts.append((half + out * 0.9 * math.sin(t * math.pi / 2), y, zc - s * (wrap * t)))
        path = [(-x, a, b) for x, a, b in reversed(pts[1:])] + pts
        prof = [(math.cos(a) * thick / 2, math.sin(a) * hh / 2) for a in np.linspace(0, 2 * math.pi, {0: 12, 1: 8, 2: 5}[self.lod], endpoint=False)]
        prof = [(np.sign(c) * abs(c) ** 0.7 * (thick / 2) ** 0.3, np.sign(d) * abs(d) ** 0.7 * (hh / 2) ** 0.3) for c, d in prof]
        V, F = [], []
        P = np.array(path)
        m = len(prof)
        for i, q in enumerate(P):
            t = P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]
            t = t / np.linalg.norm(t)
            nrm = np.array([t[2], 0, -t[0]])
            V += [q + nrm * c + np.array([0, d, 0]) for c, d in prof]
            if i:
                a = i * m
                F += [(a - m + k, a - m + (k + 1) % m, a + (k + 1) % m, a + k) for k in range(m)]
        F.append(tuple(range(m))); F.append(tuple(range(len(V) - m, len(V)))[::-1])
        self.add(name, mat, orient(Surf(np.array(V), F)))

    def p_strip(self, sb, name, mat, view, path, r, lift=0.002, mirror=True):
        """A bright strip or rub rail that lies on the body."""
        if self.lod == 2:
            return
        for sd in ((-1, 1) if mirror else (1,)):
            pts = []
            for (u0, v0), (u1, v1) in zip(path[:-1], path[1:]):
                n = max(2, int(math.hypot(u1 - u0, v1 - v0) / 0.05))
                pts += [self.on(sb, view, u0 + (u1 - u0) * k / n, v0 + (v1 - v0) * k / n, sd) for k in range(n)]
            pts.append(self.on(sb, view, *path[-1], sd))
            # The nearest vertices wander: smooth them.
            P = np.array(pts)
            for _ in range(3):
                P[1:-1] = (P[:-2] + 2 * P[1:-1] + P[2:]) / 4
            if view == 'side':
                P[:, 0] += sd * lift
            elif view == 'top':
                P[:, 1] += lift
            else:
                P[:, 2] += lift * (1 if view == 'rear' else -1)
            self.add(name, mat, tube([tuple(q) for q in P], r, 8 if self.lod == 0 else 4))

    def p_spare(self, sb, z, y, x=0.0, cover=None):
        """Spare wheel on the tailgate."""
        for name, mat, s in self.wheel():
            if name in ('Disc', 'Caliper'):
                continue
            self.add('Spare', mat, s.rot('y', -math.pi / 2).translate(x, y, z), 'skin')

    def p_engine(self, sb, z, y, mat='accent', kind='v8', w=0.5, l=0.5):
        """Something to see through the engine cover."""
        if self.lod:
            return
        self.add('Engine', 'under', orient(rbox(1.1, 0.02, l + 0.5, 0.005, 1)).translate(0, y - 0.22, z))
        self.add('Engine', 'metal', orient(rbox(w * 0.9, 0.2, l, 0.03, 2)).translate(0, y - 0.12, z))
        for sd in (-1, 1):
            self.add('Engine', mat, orient(rbox(w * 0.32, 0.09, l * 0.92, 0.03, 3)).rot('z', -sd * 0.35).translate(sd * w * 0.36, y - 0.02, z))
            for k in range(4):
                zz = z + (k - 1.5) * l * 0.22
                self.add('Engine', 'metal', tube([(sd * 0.05, y + 0.05, zz), (sd * w * 0.2, y + 0.06, zz), (sd * w * 0.3, y - 0.02, zz)], 0.022, 8))
        self.add('Engine', 'gloss', orient(rbox(0.16, 0.08, l * 0.9, 0.03, 3)).translate(0, y + 0.04, z))

    def cabin_extras(self):
        """Bulkhead behind two-seaters, so nobody looks into an empty tail."""
        I = self.D['inside']
        if I.get('rows') or self.D.get('noBulkhead'):
            return
        z = I['back'] + 0.12
        w = float(self.lineF['belt'][1](z)) - 0.07
        y0, y1 = I['floor'], float(self.lineF['belt'][0](z)) + 0.0
        self.add('Int_Bulkhead', 'interior', orient(rbox(w * 2, y1 - y0, 0.04, 0.01, 1)).translate(0, (y0 + y1) / 2, z))

    # ------------------------------------------------------------ rims
    def rim_windows(self, s, rr):
        D = self.D['rim']
        kind = D['kind']
        if kind not in ('mesh', 'wire', 'solid', 'star'):
            return super().rim_windows(s, rr)
        y, z = s.P[:, 1] / rr, s.P[:, 2] / rr
        r, a = np.hypot(y, z), np.arctan2(z, y)
        if kind == 'solid':
            return np.full(len(r), 1.0)
        if kind == 'wire':
            return np.maximum(D.get('in', 0.2) - r, r - D.get('out', 0.92)) * rr
        r0, r1 = D.get('in', 0.3), D.get('out', 0.88)
        n = D['n']
        per = 2 * math.pi / n
        if kind == 'mesh':
            f = np.full(len(r), -1e9)
            w = D.get('w', 0.032)
            for sg in (-1, 1):
                q = (a + sg * D.get('twist', 1.1) * (r - r0) + per / 2) % per - per / 2
                f = np.maximum(f, w - np.abs(r * np.sin(q)))
            return np.maximum(np.maximum(f, r0 - r), r - r1) * rr
        # star: tapering spokes with rounded windows
        w0, w1 = D['spoke']
        q = (a + per / 2) % per - per / 2
        half = w0 + (w1 - w0) * np.clip((r - r0) / (r1 - r0), 0, 1) ** D.get('pow', 1.0)
        win = np.maximum(np.maximum(half - np.abs(r * np.sin(q)), r0 - r), r - r1)
        return win * rr

    def wheel(self):
        out = super().wheel()
        D = self.D['rim']
        slot = D.get('mat', 'rim')
        out = [(n, slot if m == 'rim' and not (D.get('lip') and s.P[:, 0].max() > 0 and i == 1 + (1 if self.lod == 0 and D.get('lugs') else 0)) else (D.get('lip') if m == 'rim' else m), s) for i, (n, m, s) in enumerate(out)]
        if D.get('capMat'):
            out = [(n, D['capMat'] if m == 'gloss' else m, s) for n, m, s in out]
        if D.get('caliper'):
            out = [(n, D['caliper'] if n == 'Caliper' else m, s) for n, m, s in out]
        if D.get('caliper') is None and 'caliper' in D:
            out = [t for t in out if t[0] != 'Caliper']
        rr, h = self.R * D['size'], self.spec['wheelW'] / 2
        if D['kind'] == 'wire' and self.lod < 2:
            n = {0: 24, 1: 12}[self.lod]
            for k in range(n):
                for sg, xh in ((1, 0.55), (-1, 0.1)):
                    a = 2 * math.pi * (k + (0.5 if sg < 0 else 0)) / n
                    b = a + sg * 0.42
                    p0 = (h * xh, rr * 0.17 * math.cos(a), rr * 0.17 * math.sin(a))
                    p1 = (h * 0.42, rr * 0.9 * math.cos(b), rr * 0.9 * math.sin(b))
                    out.append(('Rim', 'chrome', tube([p0, p1], 0.0035, 4, False)))
            out.append(('Rim', 'chrome', orient(lathe([(h * 0.1, rr * 0.18), (h * 0.62, rr * 0.17), (h * 0.8, rr * 0.13), (h * 0.95, rr * 0.05), (h * 0.95, 0.0001)], 20))))
            for q in (0, 1):  # knock-off spinner
                out.append(('Rim', 'chrome', orient(rbox(0.02, rr * 0.5, 0.03, 0.008, 1)).rot('x', q * math.pi).translate(h * 0.88, 0, 0)))
        if D.get('dome') and self.lod < 2:  # hub cap
            r, x, m = D['dome']
            out.append(('Rim', m, orient(lathe([(h * D.get('offset', .6) - 0.01, rr * r), (h * D.get('offset', .6) + x * 0.6, rr * r * 0.86), (h * D.get('offset', .6) + x, rr * r * 0.45), (h * D.get('offset', .6) + x * 1.05, 0.0001)], 26))))
        return out
