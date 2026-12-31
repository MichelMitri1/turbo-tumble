"""Builds the Crumple Zone cars in Blender: one editable .blend and one raw .glb per car.

  Blender -b -P tools/blender/crumple_cars.py -- <car id> [--render]

Dimensions come from assets-src/crumple/specs.json (exported from sim/specs.ts), so the panels sit
on the same curves as the physics lattice. See docs/crumple-zone/ASSETS.md for names, axes, slots.
"""
import json, math, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from meshkit import *  # noqa: E402,F403
from designs import DESIGNS  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'assets-src', 'crumple')


def orient(s):
    c = s.P.mean(0)
    return s.flipped() if (s.N * (s.P - c)).sum() < 0 else s


def grid_lug(x, y, z):
    P, q = grid_box([-1, 1], [-1, 1], [-1, 1], 'aABcC')
    # Own vertices per face keep the block edges crisp.
    Q, polys = [], []
    for f in q:
        o = len(Q)
        Q += [P[i] * (x / 2, y / 2, z / 2) for i in f]
        polys.append((o, o + 1, o + 2, o + 3))
    return Surf(np.array(Q), polys)


def bump(d, r0, w):
    """1 inside r0 falling smoothly to 0 at r0 + w."""
    k = np.clip(1 - (d - r0) / w, 0, 1)
    return k * k * (3 - 2 * k)


class Car:
    def __init__(self, cid, spec, lod):
        self.id, self.spec, self.lod = cid, spec, lod
        self.D = D = DESIGNS[cid]
        self.res = {0: 0.03, 1: 0.07, 2: 0.16}[lod]
        sh = spec['shape']
        self.zF, self.zR = sh['zF'], sh['zR']
        self.L = self.zR - self.zF
        self.W = sh['halfW']
        self.R = spec['wheelR']
        self.axles = [spec['frontAxle'], spec['rearAxle']]
        self.archR = self.R + D.get('archGap', 0.05)
        self.yb = curve(D['bottom'])
        self.yt = curve(D['top'])
        self.plan = curve(D['plan'])
        self.prof = curve(D['section'])
        self.lean = [curve(D['nose']), curve(D['tail'])]
        self.cab = D['cabin']
        self.roof = curve(D['roof'])
        self.parts = []  # (name, material, Surf, bind)

    # ------------------------------------------------------------ surfaces
    def flare(self, z, y):
        f = 0
        for k, za in enumerate(self.axles):
            d = np.hypot(z - za, (y - self.R) * 0.9)
            amp = self.D['flare'][k]
            f = f + amp * bump(d, self.archR, self.D.get('flareW', 0.32))
        return f

    def half_width(self, z, b, y):
        w = self.W * self.plan(z) * self.prof(b)
        c = self.D.get('crease')
        if c:
            for at, h, wd in c:
                w = w + h * np.exp(-np.abs(b - at) / wd) * smooth(self.zF + 0.25, self.zF + 0.8, z) * smooth(self.zR - 0.1, self.zR - 0.6, z)
        s = self.D.get('scoop')
        if s:
            at, h, wd = s
            mid = smooth(self.axles[0] + 0.35, self.axles[0] + 0.9, z) * smooth(self.axles[1] - 0.3, self.axles[1] - 0.85, z)
            w = w - h * gauss(b - at, wd) * mid
        return w + self.flare(z, y)

    def top_at(self, z, a):
        y = self.yt(z) - self.D['crown'] * np.abs(a) ** 2.4
        for k, za in enumerate(self.axles):
            y = y + self.D['peak'][k] * gauss(np.abs(a) - 0.84, 0.2) * gauss(z - za, 0.55)
        for (z0, z1, w, h) in self.D.get('bulge', []):
            y = y + h * bump(np.abs(a), w * 0.6, w * 0.4) * smooth(z0, z0 + 0.35, z) * smooth(z1 + 0.1, z1 - 0.2, z)
        return y

    def body(self):
        D, r = self.D, self.res
        H = 0.6
        rp, rs, rh = D['round']  # plan corners (m along z), shoulder, hood edge
        bl = lines(-1, 1, r * 1.5 / H, [c[0] for c in D.get('crease', [])])
        P, polys = grid_box(lines(-1, 1, r * 1.35 / self.W), bl, lines(-1, 1, r * 2 / self.L))
        a, b, c = P.T
        # Plan corners; the tail may be squarer than the nose (vans).
        rx, rz = D.get('planRear', (D.get('roundX', 0.42), rp))
        a1, c1 = fillet(a, c, D.get('roundX', 0.42), rp / (self.L / 2), 2.15)
        a2, c2 = fillet(a, c, rx, rz / (self.L / 2), 2.15)
        a, c = np.where(c < 0, a1, a2), np.where(c < 0, c1, c2)
        rb = D.get('roundRear', rh)
        b1, c1 = fillet(b, c, rh[1], rh[0] / (self.L / 2), 2.1)
        b2, c2 = fillet(b, c, rb[1], rb[0] / (self.L / 2), 2.1)
        b, c = np.where(c < 0, b1, b2), np.where(c < 0, c1, c2)
        a, b = fillet(a, b, rs[0] / self.W, rs[1] / (H / 2), 2.1)
        zf = self.zF + D['sweep'][0] * np.abs(a) ** 2.3 + self.lean[0](b)
        zr = self.zR - D['sweep'][1] * np.abs(a) ** 2.3 - self.lean[1](b)
        t = (c + 1) / 2
        # Keep the fascia shape local to each end.
        z = self.zF + t * self.L + (zf - self.zF) * smooth(0.32, 0, t) + (zr - self.zR) * smooth(0.68, 1, t)
        yb, yt = self.yb(z), self.top_at(z, a)
        y = yb + (b + 1) / 2 * (yt - yb)
        x = a * self.half_width(z, b, y)
        return orient(Surf(np.stack([x, y, z], 1), polys))

    def body_top(self, z, x):
        """Height of the body's top surface at (x, z)."""
        w = self.W * self.plan(z) * self.prof(1.0)
        return self.top_at(z, np.clip(x / w, -1, 1))

    def cabin(self):
        c0, c1, c2, c3 = self.cab
        D, r = self.D, self.res
        wb, wt = D['cabW']
        rr = D['cabRound']
        H = 0.55
        P, polys = grid_box(lines(-1, 1, r * 1.35 / wt), lines(-1, 1, r * 1.5 / H), lines(-1, 1, r * 2 / (c3 - c0)), 'aABcC')
        a, b, c = P.T
        a, c = fillet(a, c, D.get('cabRoundX', 0.2), rr[0] / ((c3 - c0) / 2), 2.2)
        # Only the roof edges are rounded; the base meets the body square.
        up, foot_edge = b > 0, b < -0.999
        b1, c1_ = fillet(b, c, 0.22, rr[1] / ((c3 - c0) / 2), 2.2)
        b, c = np.where(up, b1, b), np.where(up, c1_, c)
        a1, b1 = fillet(a, b, rr[2] / wt, rr[2] * 1.1 / H * 2, 2.2)
        a, b = np.where(up, a1, a), np.where(up, b1, b)
        h = (b + 1) / 2
        t = (c + 1) / 2
        ws, rs_ = D.get('cabCurve', (0.03, 0.03))
        zf = c0 + (c1 - c0) * h - ws * np.sin(np.pi * h) + D['bow'][0] * np.abs(a) ** 2.2
        zr = c3 + (c2 - c3) * h + rs_ * np.sin(np.pi * h) - D['bow'][1] * np.abs(a) ** 2.2
        z = zf + (zr - zf) * t
        plan = 1 - D.get('cabTaper', (0.05, 0.08))[0] * smooth(c1, c0, z) - D.get('cabTaper', (0.05, 0.08))[1] * smooth(c2, c3, z)
        w = (wb + (wt - wb) * h ** D.get('tumble', 1.15)) * plan
        x = a * w
        base = self.body_top(z, x) - 0.02
        top = self.roof(z) - D.get('roofCrown', 0.03) * np.abs(a) ** 2.2
        y = base + h * (top - base)
        # Outline of the glasshouse base, pulled in a little: where the body is opened up.
        edge = np.where(foot_edge)[0]
        q = np.stack([x[edge], z[edge]], 1)
        q = q[np.argsort(np.arctan2(q[:, 1] - (c0 + c3) / 2, q[:, 0] * 2))]
        keep = [0]
        for i in range(1, len(q)):
            if np.hypot(*(q[i] - q[keep[-1]])) > 0.03:
                keep.append(i)
        self.cab_ring = inset(q[keep], 0.04)
        return orient(Surf(np.stack([x, y, z], 1), polys))

    # ------------------------------------------------------------ fields
    def arch(self, s, grow=0.0):
        """< 0 inside a wheel opening."""
        f = 1e9
        for za in self.axles:
            f = np.minimum(f, sd_circle(s.z, s.y, za, self.R + 0.005, self.archR + grow))
        # Only the flanks are opened: a low hood above the tire stays whole.
        return np.maximum(np.maximum(f, self.W * 0.5 - np.abs(s.x)), np.minimum((s.N[:, 1] - 0.84) * 0.4, 0.05))

    @staticmethod
    def side(pts, r=0.03, xmin=0.35):
        return lambda s: np.maximum(sd_poly(s.z, s.y, pts, r), xmin - np.abs(s.x))

    @staticmethod
    def front(pts, zmax, r=0.03):
        return lambda s: np.maximum(sd_poly(np.abs(s.x), s.y, pts, r), s.z - zmax)

    @staticmethod
    def rear(pts, zmin, r=0.03):
        return lambda s: np.maximum(sd_poly(np.abs(s.x), s.y, pts, r), zmin - s.z)

    @staticmethod
    def plan_(pts, r=0.04, up=0.3):
        return lambda s: np.maximum(sd_poly(np.abs(s.x), s.z, pts, r), (up - s.N[:, 1]) * 0.4)

    # ------------------------------------------------------------ assembly
    def add(self, name, mat, s, bind='skin'):
        if s is not None and len(s):
            self.parts.append((name, mat, s, bind))

    def panel(self, name, mat, s, depth=0.014):
        if len(s):
            self.add(name, mat, flange(s, depth) if self.lod == 0 else s)

    def build(self):
        D, lod = self.D, self.lod
        gap = {0: 0.0065, 1: 0.0, 2: 0.0}[lod]
        body, cab = self.body(), self.cabin()
        c0, c1, c2, c3 = self.cab
        # The body's lid under the cabin goes, so there is a real interior.
        ring = self.cab_ring
        foot = lambda s: np.maximum(sd_poly(s.x, s.z, ring), (0.5 - s.N[:, 1]) * 0.4)
        body = clip(body, lambda s: -foot(s))
        under, body = split(body, lambda s: np.maximum(s.y - self.yb(s.z) - 0.012, s.N[:, 1] + 0.35))
        body = clip(body, lambda s: -self.arch(s))
        under = clip(under, lambda s: -self.arch(s))
        shell_body, shell_cab = body, cab
        if lod == 0:
            # Hidden layers (backing, linings) don't need the panel resolution.
            res, self.res = self.res, 0.075
            rough_c = self.cabin()
            rough_b = clip(clip(self.body(), lambda s: -foot(s)), lambda s: -self.arch(s))
            under = clip(rough_b, lambda s: np.maximum(s.y - self.yb(s.z) - 0.012, s.N[:, 1] + 0.35))
            self.res = res
        else:
            rough_b, rough_c = shell_body, shell_cab
        if 'bed' in D:
            z0, z1 = D['bed']
            w = self.W * 0.785
            body = clip(body, lambda s: -np.maximum(sd_poly(np.abs(s.x), s.z, [(-1, z0), (w, z0), (w, z1), (-1, z1)]), (0.4 - s.N[:, 1]) * 0.4))
        # ---- openings: lamps, grilles, glass
        glass = {}
        holes_b, holes_c = [], []
        for name, mat, f, depth in self.lamps():
            p, body = split(body, f, gap)
            pc, cab2 = split(cab, f, gap) if D.get('lampsOnCab') else (None, cab)
            if pc is not None and len(pc) and lod < 2:
                cab = cab2
                p = join(p, pc)
            holes_b.append(f)
            self.lamp(name, mat, p, depth)
        for name, f, depth, kind in self.grilles():
            p, body = split(body, f, 0)
            holes_b.append(f)
            self.grille(name, p, depth, kind)
        for name, f in self.windows():
            band, cab = split(cab, lambda s, f=f: f(s) - 0.016, 0)
            g, frame = split(band, f, 0)
            holes_c.append(f)
            self.add(name + '_frame', 'trim', frame)
            glass[name] = g
            self.add(name, 'glass', g)
            if lod == 0:
                self.add(name + '_edge', 'trim', self.rim(g, 0.012))
        # ---- plastic cladding: sills, bumper bottoms, arch lips
        cl = D.get('cladding', 0.06)
        if cl:
            f = lambda s: np.minimum(s.y - (self.yb(s.z) + cl), self.arch(s, D.get('archClad', 0.0)) if D.get('archClad') else 1e9)
            p, body = split(body, f, gap * 0.6)
            self.panel('Panel_Cladding', 'trim', p)
        # Pillars between side windows.
        if D.get('blackPillar'):
            z0, z1, y0, y1 = D['blackPillar']
            p, cab = split(cab, self.side([(z0, y0), (z1, y0), (z1, y1), (z0, y1)], 0.0))
            self.add('Trim_Pillar', 'trim', p)
        if D.get('blackRoof'):
            z0, z1 = D['blackRoof']
            p, cab = split(cab, lambda s: np.maximum(np.maximum(z0 - s.z, s.z - z1), (0.75 - s.N[:, 1]) * 0.3), gap)
            self.panel('Panel_RoofGlass', 'gloss', p)
        # ---- body panels, cut in order
        for name, f, mat in self.panels():
            p, body = split(body, f, gap)
            q, cab = split(cab, f, gap)
            if name == 'cowl':
                self.add('Trim_Cowl', 'trim', p)
                continue
            self.panel(name, mat, join(p, q))
        self.panel('Panel_Body', 'paint', body)
        self.panel('Panel_Cabin', 'paint', cab)
        self.add('Under', 'under', under)
        # ---- backing behind the gaps, cabin lining
        if lod < 2:
            back = clip(rough_b, lambda s: -(s.y - self.yb(s.z) - 0.01))
            if 'bed' in D:
                back = clip(back, lambda s: s.z - D['bed'][0])
            for f in holes_b:
                back = clip(back, lambda s, f=f: -(f(s) - 0.004))
            self.add('Backing', 'under', back.moved(-0.016))
            lining = rough_c
            for f in holes_c:
                lining = clip(lining, lambda s, f=f: -f(s))
            self.add('Lining', 'liner', lining.moved(-0.03).flipped())
            tub = clip(rough_b, lambda s: np.maximum(c0 - 0.1 - s.z, s.z - min(c3, self.axles[1] + 0.9)))
            self.add('Tub', 'interior', tub.moved(-0.055).flipped())
        self.wells()
        if lod == 0:
            self.archlips(shell_body)
        self.details(shell_body, shell_cab)
        if lod < 2:
            self.interior()
        return self

    def rim(self, g, d):
        f = flange(g, d)
        n = len(g.polys)
        return compact(Surf(f.P, f.polys[n:], f.N, f.uv))

    def archlips(self, shell):
        ring = clip(shell, lambda s: self.arch(s, 0.022))
        if len(ring):
            m = self.D.get('archMat', 'paint')
            lip = ring.moved(0.004)
            self.add('ArchLip', m, flange(lip, 0.03))

    # ------------------------------------------------------------ parts from the design table
    def lamps(self):
        D = self.D
        zf, zr = self.zF, self.zR
        for (name, mat, pts, lim, depth) in D['lamps']:
            f = self.front(pts, zf + lim) if name.startswith('Head') or name.startswith('Fog') or name.startswith('Drl') else self.rear(pts, zr - lim)
            yield name, mat, f, depth

    def lamp(self, name, mat, p, depth):
        """Clear or red lens on the surface, a dark reflector bowl behind it and lit elements inside."""
        if not len(p):
            return
        head = mat == 'headlens'
        if self.lod == 2:
            self.add(name, 'headlight' if head else 'taillight', p)
            return
        self.add(name + '_lens', mat, p)
        if depth <= 0:
            return
        back = p.moved(0)
        dirz = 1 if head else -1
        back.P = back.P + np.array([0, 0, dirz * depth])
        self.add(name + '_bowl', 'lampbowl', back)
        wall = self.sweep_edge(p, np.array([0, 0, dirz * depth]))
        self.add(name + '_wall', 'lampbowl', wall)
        for side in (-1, 1):
            q = clip(p, lambda s: -s.x * side)
            if not len(q):
                continue
            self.elements(name, q, head, side, depth)

    def sweep_edge(self, s, d):
        cnt = {}
        for p in s.polys:
            for a in range(len(p)):
                e = (p[a], p[(a + 1) % len(p)])
                cnt.setdefault((min(e), max(e)), []).append(e)
        P, polys = [], []
        for es in cnt.values():
            if len(es) == 1:
                i, j = es[0]
                o = len(P)
                P += [s.P[i], s.P[j], s.P[j] + d, s.P[i] + d]
                polys.append((o, o + 1, o + 2, o + 3))
        return Surf(np.array(P), polys) if P else None

    def elements(self, name, q, head, side, depth):
        x0, x1 = np.abs(q.x).min(), np.abs(q.x).max()
        near = lambda x, y: q.P[np.argmin((np.abs(q.x) - x) ** 2 + (q.y - y) ** 2)]
        yspan = lambda x: (lambda m: (q.y[m].min(), q.y[m].max()) if m.any() else (q.y.min(), q.y.max()))(np.abs(np.abs(q.x) - x) < 0.03)
        if head:
            style = self.D.get('lampStyle', 'twin')
            n = {'twin': 2, 'quad': 3, 'single': 1, 'round': 1}[style]
            for k in range(n):
                x = x0 + (x1 - x0) * (0.2 + 0.52 * (k + 0.5) / n if n > 1 else 0.42)
                lo, hi = yspan(x)
                r = min(0.055 if n > 1 else 0.085, (hi - lo) * 0.36)
                if r < 0.012:
                    continue
                p = near(x, (lo + hi) / 2)
                c = (side * x, (lo + hi) / 2, p[2] + depth * 0.62)
                cup = lathe([(-0.02, r * 1.18), (0.0, r * 1.2), (0.03, r * 0.95), (0.05, r * 0.5)], 20, 'z').translate(*c)
                self.add(name + '_reflector', 'chrome', cup)
                ball = lathe([(-0.012, 0.0001), (-0.01, r * 0.5), (0.0, r * 0.86), (0.012, r * 0.95)], 20, 'z').translate(*c)
                self.add(name + '_bulb', 'headlight', orient(ball))
        # Signature strip along the lower (head) or whole (tail) edge of the unit.
        mat = 'drl' if head else 'taillight'
        rows = [0.16] if head else self.D.get('tailRows', [0.3, 0.62])
        for fr in rows:
            path = []
            for t in np.linspace(0.06, 0.94, 14):
                x = x0 + (x1 - x0) * t
                lo, hi = yspan(x)
                if hi - lo < 0.012:
                    continue
                y = lo + (hi - lo) * fr
                p = near(x, y)
                path.append((side * x, y, p[2] + (0.012 if head else -0.014)))
            if len(path) > 2:
                self.add(name + '_strip', mat, tube(path, 0.006 if head else self.D.get('tailStrip', 0.011), 8))

    def grilles(self):
        for (name, pts, lim, depth, kind) in self.D['grilles']:
            f = self.side(pts, 0.025, 0.5) if name.startswith('Side') else self.front(pts, self.zF + lim, 0.02) if not name.startswith('Rear') else self.rear(pts, self.zR - lim, 0.02)
            yield name, f, depth, kind

    def grille(self, name, p, depth, kind):
        if not len(p):
            return
        if name.startswith('Side'):
            for sd in (-1, 1):
                q = clip(p, lambda s: -s.x * sd)
                b = q.copy(); b.P = b.P - np.array([sd * depth, 0, 0])
                self.add(name, 'grille', b)
                if self.lod < 2 and len(q):
                    self.add(name + '_wall', 'trim', self.sweep_edge(q, np.array([-sd * depth, 0, 0])))
            return
        d = np.array([0, 0, -depth if name.startswith('Rear') else depth])
        back = p.copy()
        back.P = back.P + d
        if self.lod == 2:
            return self.add(name, 'grille', p)
        self.add(name, 'grille' if kind != 'solid' else 'trim', back)
        self.add(name + '_wall', 'trim', self.sweep_edge(p, d))
        if self.lod or kind == 'solid':
            return
        # Bars follow the surface just inside the opening.
        lo, hi = p.y.min(), p.y.max()
        half = np.abs(p.x).max()
        z_at = lambda x, y: p.z[np.argmin((p.x - x) ** 2 + (p.y - y) ** 2)] + d[2] * 0.45
        inside = lambda x, y: ((p.x - x) ** 2 + (p.y - y) ** 2).min() < 0.03 ** 2
        mat = 'chrome' if kind == 'chrome' else 'gloss'
        sides = [(-half, half)] if inside(0, (lo + hi) / 2) else [(-half, -np.abs(p.x).min()), (np.abs(p.x).min(), half)]
        if kind in ('bars', 'chrome'):
            for y in np.arange(lo + 0.03, hi - 0.012, 0.034 if kind == 'bars' else 0.045):
                for s0, s1 in sides:
                    path = [(x, y, z_at(x, y)) for x in np.linspace(s0, s1, 26) if inside(x, y)]
                    if len(path) > 3:
                        self.add(name + '_bars', mat, tube(path, 0.0065 if kind == 'bars' else 0.009, 6))
        elif kind == 'slats':
            for x in np.arange(-half + 0.03, half, 0.055):
                path = [(x, y, z_at(x, y)) for y in np.linspace(lo, hi, 9) if inside(x, y)]
                if len(path) > 2:
                    self.add(name + '_bars', mat, tube(path, 0.008, 6))

    def windows(self):
        c0, c1, c2, c3 = self.cab
        D = self.D
        ws = D['windshield']
        yield 'Glass_Windshield', lambda s: np.maximum(sd_poly(np.abs(s.x), s.y, ws, 0.04), (s.N[:, 2] + 0.25) * 0.35)
        if D.get('backlight'):
            yield 'Glass_Rear', lambda s: np.maximum(sd_poly(np.abs(s.x), s.y, D['backlight'], 0.05), (0.2 - s.N[:, 2]) * 0.35)
        for k, pts in enumerate(D['sideGlass']):
            for sd, tag in ((-1, 'L'), (1, 'R')):
                yield f'Glass_Side{k}{tag}', lambda s, pts=pts, sd=sd: np.maximum(np.maximum(sd_poly(s.z, s.y, pts, 0.028), 0.2 - s.x * sd), (0.42 - np.abs(s.N[:, 0])) * 0.3)

    def panels(self):
        D = self.D
        yield 'cowl', self.plan_([(-1.2, D['cowl'][0]), (D['cabW'][0] - 0.03, D['cowl'][0] + 0.05), (D['cabW'][0] - 0.03, D['cowl'][1] + 0.1), (-1.2, D['cowl'][1])], 0.0, 0.4), 'trim'
        for name, view, pts, r in D['panels']:
            if view == 'side':
                g = self.side(pts, r)
                clear = D.get('doorArch', 0.075)
                yield name, lambda s, g=g: np.maximum(g(s), -self.arch(s, clear)), 'paint'
            elif view == 'top':
                yield name, self.plan_(pts, r, 0.12), 'paint'
            elif view == 'nose':
                yield name, lambda s, pts=pts: -curve([(p[1], p[0]) for p in pts])(s.y) + s.z, 'paint'
            elif view == 'tail':
                yield name, lambda s, pts=pts: curve([(p[1], p[0]) for p in pts])(s.y) - s.z, 'paint'
            elif view == 'hatch':
                z0, pp = pts
                yield name, self.rear(pp, z0, r), 'paint'

    def wells(self):
        """Wheel-well liners: an inner drum over each wheel, open to the outside."""
        n = {0: 22, 1: 12, 2: 8}[self.lod]
        for za in self.axles:
            y0 = float(self.yb(za)) - 0.0
            r = self.archR - 0.004
            a0 = math.asin(max(-0.95, min(0.95, (y0 - self.R) / r)))
            for sd in (-1, 1):
                xo = sd * (self.W * float(self.plan(za)) * 0.985)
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
                o = len(P)
                Q = [(xi, self.R, za)] + [P[2 * k + 1] for k in range(n + 1)]
                w = Surf(np.array(Q), [(0, k, k + 1) for k in range(1, n + 1)])
                if (w.N[:, 0] * sd).sum() < 0:
                    w = w.flipped()
                del o
                self.add('Well', 'under', join(s, w))

    # ------------------------------------------------------------ details
    def surf_x(self, shell, z, y, sd):
        """Outermost |x| of the side surface near (z, y)."""
        m = (shell.x * sd > 0.3) & (np.abs(shell.N[:, 0]) > 0.45)
        i = np.where(m)[0][np.argmin((shell.z[m] - z) ** 2 + (shell.y[m] - y) ** 2)]
        return abs(shell.x[i])

    def surf_z(self, shell, x, y, rear):
        m = (shell.N[:, 2] > 0.3) if rear else (shell.N[:, 2] < -0.3)
        i = np.where(m)[0][np.argmin((shell.x[m] - x) ** 2 + (shell.y[m] - y) ** 2)]
        return shell.z[i]

    def details(self, sb, sc):
        D, lod = self.D, self.lod
        c0, c1, c2, c3 = self.cab
        # Mirrors: a shaped housing on a stalk at the front of the door glass.
        zm, ym, sz = D['mirror']
        for sd, tag in ((-1, 'L'), (1, 'R')):
            xd = self.surf_x(sb, zm, ym - 0.06, sd)
            def warp(Q, sd=sd):
                Q = Q.copy()
                k = np.clip(-Q[:, 2] / 0.07, 0, 1)
                Q[:, 1] *= 1 - 0.28 * k
                Q[:, 0] = Q[:, 0] * (1 - 0.2 * k)
                Q[:, 2] += 0.03 * (Q[:, 0] * sd / 0.12)
                return Q
            hx = xd + 0.075 + 0.1 * sz
            house = orient(rbox(0.2 * sz, 0.13 * sz, 0.12, 0.045, 4 if lod == 0 else 1, warp)).translate(sd * hx, ym + 0.035, zm)
            body, face = split(house, lambda s: 0.0 - (s.z - zm - 0.035) - 0.02, 0)
            del face
            self.add(f'Mirror_{tag}', D.get('mirrorMat', 'paint'), house, 'rigid')
            if lod == 0:
                g = orient(rbox(0.165 * sz, 0.098 * sz, 0.012, 0.03, 3)).translate(sd * hx, ym + 0.036, zm + 0.061)
                self.add(f'Mirror_{tag}', 'mirror', g, 'rigid')
                self.add(f'Mirror_{tag}', 'trim', tube([(sd * (xd - 0.03), ym - 0.035, zm + 0.01), (sd * (xd + 0.05), ym - 0.02, zm + 0.005), (sd * (hx - 0.02), ym + 0.005, zm)], [0.02, 0.016, 0.018], 8), 'rigid')
        if lod == 2:
            return
        # Door handles.
        for (z, y) in D['handles']:
            for sd in (-1, 1):
                x = self.surf_x(sb, z, y, sd)
                h = orient(rbox(0.022, 0.026, 0.17, 0.01, 2)).translate(sd * (x + 0.012), y, z)
                self.add('Handle', D.get('handleMat', 'paint'), h)
                if lod == 0:
                    self.add('Handle', 'under', orient(rbox(0.006, 0.05, 0.1, 0.003, 1)).translate(sd * (x + 0.001), y, z))
        # Plates.
        for rear in (False, True):
            y = D['plate'][1 if rear else 0]
            if y is None:
                continue
            z = self.surf_z(sb, 0, y, rear)
            s = 1 if rear else -1
            P = np.array([(-0.26, y - 0.057, z + s * 0.012), (0.26, y - 0.057, z + s * 0.012), (0.26, y + 0.057, z + s * 0.012), (-0.26, y + 0.057, z + s * 0.012)])
            q = Surf(P, [(0, 1, 2, 3)] if rear else [(3, 2, 1, 0)])
            q.uv = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], float) if rear else np.array([(1, 0), (0, 0), (0, 1), (1, 1)], float)
            self.add('Plate_' + ('R' if rear else 'F'), 'plate', q)
            self.add('Plate_' + ('R' if rear else 'F'), 'trim', orient(rbox(0.54, 0.13, 0.016, 0.005, 1)).translate(0, y, z + s * 0.002))
        # Exhausts.
        for (x, y, r, sx) in D.get('exhaust', []):
            for sd in ((-1, 1) if sx else (1,)):
                z = self.surf_z(sb, sd * x, max(y, float(self.yb(self.zR - 0.1)) + 0.05), True)
                t = lathe([(-0.16, r * 0.8), (0.03, r * 0.82), (0.036, r * 0.9), (0.03, r), (-0.16, r)], 20 if lod == 0 else 10, 'z').translate(sd * x, y, z - 0.02)
                self.add('Exhaust', 'chrome', t, 'rigid')
        if lod == 0:
            self.wipers(sc)
            self.underbody()
            for z in D.get('fuel', []):
                x = self.surf_x(sb, z, D['fuelY'], 1)
                del x
        for fn in D.get('extras', []):
            getattr(self, 'x_' + fn)(sb, sc)

    def wipers(self, sc):
        c0, c1 = self.cab[0], self.cab[1]
        m = sc.N[:, 2] < -0.2
        P = sc.P[m]
        at = lambda x, y: P[np.argmin((P[:, 0] - x) ** 2 + (P[:, 1] - y) ** 2)]
        ylo = P[:, 1].min()
        for x0, x1 in ((-0.52, 0.02), (0.02, 0.5)):
            path = []
            for t in np.linspace(0, 1, 8):
                p = at(x0 + (x1 - x0) * t, ylo + 0.075 + 0.035 * t)
                path.append((p[0], p[1] + 0.006, p[2] - 0.016))
            self.add('Wiper', 'trim', tube(path, 0.006, 6))
            self.add('Wiper', 'trim', tube([path[3], (path[0][0] + 0.05, path[0][1] - 0.07, path[0][2] - 0.03)], 0.007, 6))

    def underbody(self):
        f, r = self.axles
        y = lambda z: float(self.yb(z)) - 0.012
        pipe = [(0.12, y(f + 0.3) + 0.02, f + 0.2), (0.12, y(0) - 0.0, 0), (0.16, y(r - 0.4) + 0.01, r - 0.45), (0.3, y(r) + 0.04, r + 0.15), (0.42, y(self.zR - 0.4) + 0.05, self.zR - 0.4)]
        self.add('Under_Exhaust', 'metal', tube(pipe, 0.032, 8))
        self.add('Under_Muffler', 'metal', orient(rbox(0.56, 0.14, 0.32, 0.05, 2)).translate(0.12, y(self.zR - 0.42) + 0.06, self.zR - 0.45))
        for z in (f, r):
            self.add('Under_Subframe', 'under', orient(rbox(self.spec['track'] - 0.5, 0.09, 0.42, 0.03, 1)).translate(0, y(z) + 0.02, z))
            for sd in (-1, 1):
                self.add('Under_Arm', 'metal', tube([(sd * 0.3, self.R - 0.09, z - 0.14), (sd * (self.spec['track'] / 2 - 0.12), self.R - 0.05, z), (sd * 0.3, self.R - 0.09, z + 0.14)], 0.018, 6))
        for sd in (-1, 1):
            self.add('Under_Rail', 'under', orient(rbox(0.1, 0.05, r - f - 0.9, 0.012, 1)).translate(sd * 0.42, y((f + r) / 2) + 0.005, (f + r) / 2))

    # ---- optional extras
    def x_spoiler_roof(self, sb, sc):
        c2, c3 = self.cab[2], self.cab[3]
        w = self.D['cabW'][1] * 0.93
        y = float(self.roof(c2)) - 0.012
        def warp(Q):
            Q = Q.copy()
            Q[:, 1] -= 0.05 * (np.abs(Q[:, 0]) / w) ** 2.5 + (Q[:, 2] + 0.12) * 0.12
            Q[:, 1] *= 1
            return Q
        self.add('Spoiler', 'paint', orient(rbox(w * 2, 0.03, 0.24, 0.013, 3, warp)).translate(0, y, c2 + 0.13))

    def x_wing(self, sb, sc):
        z = self.zR - 0.2
        y = float(self.top_at(np.array([z]), np.array([0.0]))[0])
        w = self.W * 0.84
        def warp(Q):
            Q = Q.copy()
            Q[:, 1] += 0.35 * np.clip(Q[:, 2], -1, 1) ** 2 + Q[:, 2] * 0.16
            Q[:, 1] -= 0.03 * (np.abs(Q[:, 0]) / w) ** 4
            return Q
        self.add('Wing', 'gloss', orient(rbox(w * 2, 0.024, 0.23, 0.011, 3, warp)).translate(0, y + 0.17, z), 'rigid')
        for sd in (-1, 1):
            self.add('Wing', 'gloss', orient(rbox(0.018, 0.19, 0.12, 0.008, 2)).translate(sd * 0.48, y + 0.08, z), 'rigid')
            self.add('Wing', 'gloss', orient(rbox(0.012, 0.11, 0.25, 0.005, 2)).translate(sd * w, y + 0.15, z), 'rigid')

    def x_ducktail(self, sb, sc):
        z = self.zR - 0.13
        w = self.W * self.D.get('spoilerW', 0.74)
        y = float(self.top_at(np.array([z]), np.array([0.0]))[0])
        def warp(Q):
            Q = Q.copy()
            k = np.abs(Q[:, 0]) / w
            Q[:, 1] += np.clip(Q[:, 2] + 0.09, 0, 1) * 0.42 - 0.03 * k ** 2
            Q[:, 2] -= 0.12 * k ** 2.2
            return Q
        self.add('Spoiler', self.D.get('spoilerMat', 'gloss'), orient(rbox(w * 2, 0.02, 0.18, 0.009, 3, warp)).translate(0, y + 0.0, z))

    def x_diffuser(self, sb, sc):
        y = float(self.yb(self.zR - 0.2))
        for x in (-0.33, -0.11, 0.11, 0.33):
            self.add('Diffuser', 'trim', orient(rbox(0.014, 0.09, 0.34, 0.005, 1)).rot('x', 0.18).translate(x, y + 0.045, self.zR - 0.2))

    def x_splitter(self, sb, sc):
        z = self.zF
        y = float(self.yb(z + 0.2))
        w = self.W * 0.84
        def warp(Q):
            Q = Q.copy()
            Q[:, 2] += self.D['sweep'][0] * (np.abs(Q[:, 0]) / w) ** 2.3 + 0.12 * (np.abs(Q[:, 0]) / w) ** 6
            return Q
        self.add('Splitter', 'gloss', orient(rbox(w * 2, 0.022, 0.3, 0.009, 3, warp)).translate(0, y + 0.015, z + 0.23))

    def x_skirts(self, sb, sc):
        f, r = self.axles
        a, b = f + self.archR + 0.05, r - self.archR - 0.05
        for sd in (-1, 1):
            x = self.surf_x(sb, (a + b) / 2, float(self.yb(0)) + 0.1, sd)
            self.add('Skirt', 'gloss', orient(rbox(0.09, 0.025, b - a, 0.01, 2)).translate(sd * (x - 0.01), float(self.yb(0)) + 0.015, (a + b) / 2))

    def x_rails(self, sb, sc):
        c1, c2 = self.cab[1], self.cab[2]
        for sd in (-1, 1):
            x = sd * self.D['cabW'][1] * 0.86
            zs = np.linspace(c1 + 0.12, c2 - 0.05, 10)
            path = [(x, float(self.roof(z)) + (0.03 if 0 < i < 9 else -0.012), z) for i, z in enumerate(zs)]
            self.add('RoofRail', 'metal', tube(path, 0.014, 8))

    def x_fin(self, sb, sc):
        z = self.cab[2] - 0.06
        def warp(Q):
            Q = Q.copy()
            k = np.clip((Q[:, 1] + 0.03) / 0.06, 0, 1)
            Q[:, 0] *= 1 - 0.75 * k
            Q[:, 2] = Q[:, 2] * (1 - 0.6 * k) + 0.05 * k
            return Q
        self.add('Fin', 'paint', orient(rbox(0.05, 0.06, 0.17, 0.02, 3, warp)).translate(0, float(self.roof(z)) + 0.022, z))

    def x_bed(self, sb, sc):
        """Pickup: hollow load bed, bulkhead, tailgate top, tow hooks and side steps."""
        z0, z1 = self.D['bed']
        w = self.W * 0.785
        yf = self.D['bedFloor']
        yt = float(self.yt((z0 + z1) / 2))
        P = np.array([(-w, yt, z0), (w, yt, z0), (w, yt, z1), (-w, yt, z1), (-w, yf, z0), (w, yf, z0), (w, yf, z1), (-w, yf, z1)])
        q = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        for f in q:
            n = 10 if f == q[0] else 2
            a, b, c, d = (P[i] for i in f)
            Q, polys = [], []
            for i in range(n + 1):
                for j in range(n + 1):
                    u, v = i / n, j / n
                    Q.append((a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v)
            for i in range(n):
                for j in range(n):
                    k = i * (n + 1) + j
                    polys.append((k, k + n + 1, k + n + 2, k + 1))
            s = Surf(np.array(Q), polys)
            ctr = np.array([0, yt, (z0 + z1) / 2])
            if (s.N * (ctr - s.P)).sum() < 0:
                s = s.flipped()
            self.add('Bed', 'liner2', s)
        if self.lod == 0:
            for x in np.arange(-w + 0.1, w - 0.05, 0.16):
                self.add('Bed', 'liner2', orient(rbox(0.07, 0.016, z1 - z0 - 0.06, 0.005, 1)).translate(x, yf + 0.008, (z0 + z1) / 2))
            for sd in (-1, 1):
                a, b = self.axles[0] + self.archR + 0.12, self.axles[0] + self.archR + 1.75
                self.add('Step', 'trim', orient(rbox(0.16, 0.05, b - a, 0.02, 2)).translate(sd * (self.W - 0.02), 0.37, (a + b) / 2))

    def x_slide(self, sb, sc):
        """Van: sliding-door rail and rub strips."""
        z0, z1, y = self.D['slide']
        for sd in (-1, 1):
            path = [(sd * (self.surf_x(sb, z, y, sd) + 0.002), y, z) for z in np.linspace(z0, z1, 12)]
            self.add('Rail', 'trim', tube(path, 0.013, 6))

    # ------------------------------------------------------------ interior
    def interior(self):
        D, lod = self.D, self.lod
        c0, c1, c2, c3 = self.cab
        n = 3 if lod == 0 else 1
        I = D['inside']
        yf = I['floor']
        sx, sz = I['seat']
        hip = I['hip']
        w = D['cabW'][0]
        self.head = [-sx, I['eye'][0], I['eye'][1]]
        # Floor and tunnel.
        fl = orient(rbox(w * 1.92, 0.03, (I['back'] - c0) + 0.45, 0.01, 1)).translate(0, yf, (I['back'] + c0) / 2 - 0.2)
        self.add('Int_Floor', 'interior', fl)

        def seat(x, z, h, wide=0.5, low=0.0):
            def back(Q):
                Q = Q.copy()
                u, v = Q[:, 0] / (wide / 2), Q[:, 1] / 0.3
                Q[:, 2] -= 0.045 * np.abs(u) ** 3 * (1 - 0.5 * np.clip(v, 0, 1)) - 0.012 * np.cos(v * 9) * (np.abs(u) < 0.6)
                Q[:, 0] *= 1 - 0.22 * np.clip(v, 0, 1) ** 2
                return Q
            def base(Q):
                Q = Q.copy()
                u = Q[:, 0] / (wide / 2)
                Q[:, 1] += 0.035 * np.abs(u) ** 3 - Q[:, 2] * 0.1 - 0.008 * np.cos(Q[:, 2] * 22) * (np.abs(u) < 0.6)
                return Q
            b = orient(rbox(wide, 0.15, 0.5, 0.05, n, base)).translate(x, h, z)
            k = orient(rbox(wide * 0.96, 0.62 - low, 0.13, 0.055, n, back)).rot('x', 0.26).translate(x, h + 0.36 - low / 2, z + 0.31)
            r = orient(rbox(0.25, 0.18, 0.09, 0.04, n)).rot('x', 0.16).translate(x, h + 0.76 - low, z + 0.4 - low * 0.2)
            for s in (b, k, r):
                self.add('Seat', 'seat', s, 'rigid')
            if lod == 0:
                self.add('Seat', 'interior', orient(rbox(wide * 0.8, 0.12, 0.42, 0.02, 1)).translate(x, h - 0.12, z), 'rigid')
        for x in (-sx, sx):
            seat(x, sz, hip)
        for z in I.get('rows', []):
            for x in ((-sx, sx) if lod == 0 else (0,)):
                seat(x, z, hip + 0.0, 0.56 if lod == 0 else 1.2, I.get('low', 0.16))
        # Dashboard: a swept section that follows the windshield base.
        zd, yd = I['dash']
        prof = [(-0.34, 0.0), (-0.1, 0.035), (0.05, 0.03), (0.12, 0.0), (0.135, -0.05), (0.1, -0.12), (0.12, -0.2), (0.06, -0.34), (-0.05, -0.42)]
        xs = np.linspace(-w * 0.94, w * 0.94, 25 if lod == 0 else 5)
        P, polys = [], []
        for x in xs:
            binn = 0.045 * float(gauss(x + sx, 0.19)) * 1.0
            cut = 0.05 * float(gauss(x, 0.16))
            bow = 0.1 * (abs(x) / w) ** 2
            for (dz, dy) in prof:
                k = binn if -0.12 < dz < 0.13 and dy > -0.02 else 0
                P.append((x, yd + dy + k, zd + dz + bow * (dz < 0) - (cut if dy < -0.1 else 0)))
        m = len(prof)
        for i in range(len(xs) - 1):
            for q in range(m - 1):
                polys.append((i * m + q, i * m + q + 1, (i + 1) * m + q + 1, (i + 1) * m + q))
        s = Surf(np.array(P), polys)
        if s.N[:, 1].sum() < 0:
            s = s.flipped()
        self.add('Dash', 'interior', s)
        if lod:
            return
        # Instruments, centre screen, vents, console, wheel, pedals, door cards.
        def quad(name, mat, x, y, z, hw, hh, tilt):
            P = np.array([(-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0)], float)
            q = Surf(P, [(0, 1, 2, 3)])
            q.uv = np.array([(0, 0), (1, 0), (1, 1), (0, 1)], float)
            self.add(name, mat, q.rot('x', tilt).translate(x, y, z), 'rigid')
        quad('Gauges', 'gauges', -sx, yd + 0.002, zd + 0.128, 0.15, 0.052, -0.2)
        self.add('Gauges', 'gloss', orient(rbox(0.34, 0.13, 0.03, 0.02, 3)).rot('x', -0.2).translate(-sx, yd, zd + 0.105), 'rigid')
        quad('Screen', 'screen', 0, yd - 0.03, zd + 0.158, 0.125, 0.062, -0.12)
        self.add('Screen', 'gloss', orient(rbox(0.27, 0.145, 0.018, 0.01, 2)).rot('x', -0.12).translate(0, yd - 0.03, zd + 0.146), 'rigid')
        for x in (-w * 0.86, -0.19, 0.19, w * 0.86):
            self.add('Vent', 'trim', orient(rbox(0.1, 0.05, 0.03, 0.012, 2)).translate(x, yd - 0.05, zd + 0.13), 'rigid')
        self.add('Console', 'interior', orient(rbox(0.22, 0.3, sz - zd + 0.2, 0.05, 3)).translate(0, yf + 0.17, (sz + zd) / 2 + 0.1), 'rigid')
        self.add('Console', 'gloss', orient(rbox(0.15, 0.012, 0.3, 0.005, 1)).translate(0, yf + 0.322, (sz + zd) / 2 + 0.05), 'rigid')
        self.add('Console', 'seat', orient(rbox(0.2, 0.07, 0.3, 0.03, 3)).translate(0, yf + 0.37, sz + 0.1), 'rigid')
        self.add('Shifter', 'metal', tube([(0, yf + 0.31, (sz + zd) / 2 + 0.02), (0, yf + 0.4, (sz + zd) / 2 + 0.04)], 0.009, 8), 'rigid')
        self.add('Shifter', 'trim', orient(rbox(0.05, 0.065, 0.06, 0.022, 3)).translate(0, yf + 0.43, (sz + zd) / 2 + 0.045), 'rigid')
        # Steering wheel, modelled flat at the origin; `SteeringWheel` carries its own pivot.
        R = 0.182
        ring = [(R * math.cos(t), R * math.sin(t), 0) for t in np.linspace(0, 2 * math.pi, 41)]
        rim = tube(ring, 0.0155, 10, False)
        hub = orient(rbox(0.13, 0.1, 0.05, 0.03, 3)).translate(0, -0.008, -0.012)
        sp = [tube([(0.04 * c, 0.04 * s_, -0.012), (R * c, R * s_, 0)], [0.02, 0.013], 8) for c, s_ in ((1, 0.0), (-1, 0.0), (0, -1))]
        wx, wy, wz = -sx, yd + I.get('wheelY', -0.03), zd + 0.29
        self.wheel_pivot = (wx, wy, wz, -0.42)
        self.add('SteeringWheel', 'seat', rim, 'steer')
        self.add('SteeringWheel', 'interior', hub, 'steer')
        for k in sp:
            self.add('SteeringWheel', 'metal', k, 'steer')
        self.add('Column', 'trim', tube([(wx, wy - 0.02, wz - 0.03), (wx, wy - 0.09, zd + 0.02)], 0.03, 10), 'rigid')
        for x in (-0.06, 0.05):
            self.add('Pedal', 'metal', orient(rbox(0.05, 0.09, 0.012, 0.004, 1)).rot('x', -0.5).translate(-sx + x, yf + 0.13, zd - 0.08), 'rigid')

    # ------------------------------------------------------------ wheels
    def wheel(self):
        """Wheel template at the origin, axle +x, outer face +x. Returns [(name, material, Surf)]."""
        R, W = self.R, self.spec['wheelW']
        lod = self.lod
        D = self.D['rim']
        seg = {0: 60, 1: 28, 2: 14}[lod]
        rr = R * D['size']
        h = W / 2
        out = []
        sh = R * 0.045
        # Tire: bead, bulging sidewall, square shoulder, four grooves.
        side = [(h * 0.8, rr * 0.985), (h * 0.93, rr * 1.02), (h * 1.03, rr + (R - rr) * 0.42), (h * 1.0, rr + (R - rr) * 0.72), (h * 0.95, R - sh), (h * 0.9, R - sh * 0.35), (h * 0.82, R - 0.002)]
        g = []
        if lod == 0:
            for c in (0.52, 0.18):
                g += [(h * (c + 0.065), R), (h * (c + 0.055), R - 0.008), (h * (c - 0.055), R - 0.008), (h * (c - 0.065), R)]
        prof = side + g + [(-a, r) for a, r in reversed(g)] + [(-a, r) for a, r in reversed(side)]
        t = lathe(prof, seg)
        t = t if (t.N[:, 1:] * t.P[:, 1:]).sum() > 0 else t.flipped()
        out.append(('Tire', 'tire', t))
        if lod == 0 and D.get('lugs'):
            # Tread blocks: shoulder lugs give the edge a real silhouette.
            lug = []
            n = D['lugs']
            hh = D.get('lugH', 0.004)
            for k in range(n):
                a = 2 * math.pi * k / n
                for sd in (-1, 1):
                    b = orient(grid_lug(h * 0.24, hh * 2, 2 * math.pi * R / n * 0.62)).translate(sd * h * 0.82, R, 0).rot('x', a + (0.5 * 2 * math.pi / n if sd > 0 else 0))
                    lug.append(b)
            out.append(('Tire', 'tire', join(*[Surf(b.P, b.polys, b.N) for b in lug])))
        # Rim: barrel, lip and a face trimmed from a dished disc.
        lip = [(h * 0.82, rr * 0.985), (h * 0.86, rr * 1.0), (h * 0.84, rr * 0.955), (h * 0.7, rr * 0.93), (h * 0.35, rr * 0.88), (-h * 0.75, rr * 0.9), (-h * 0.82, rr * 0.985)]
        b = lathe(lip, seg)
        b = b if (b.N[:, 1:] * b.P[:, 1:]).sum() < 0 else b.flipped()
        out.append(('Rim', 'rim', b))
        off, dish = D.get('offset', 0.62), D.get('dish', 0.25)
        prf = lambda r: h * (off + dish * (r / rr) ** 2 - dish * 0.55)
        f = disc(rr * 0.13, rr * 0.945, {0: 13, 1: 7, 2: 3}[lod], {0: 120, 1: 56, 2: 20}[lod], prf)
        if lod < 2:
            f = clip(f, lambda s: -self.rim_windows(s, rr))
            f = flange(f, 0.035 if lod == 0 else 0.02)
        out.append(('Rim', 'rim', f))
        if lod == 2:
            return out
        cap = lathe([(prf(0) - 0.01, rr * 0.16), (prf(0) + 0.012, rr * 0.145), (prf(0) + 0.016, rr * 0.1), (prf(0) + 0.018, 0.0001)], 24)
        out.append(('Rim', 'gloss', cap if cap.N[:, 0].sum() > 0 else cap.flipped()))
        if lod == 0:
            for k in range(5):
                a = 2 * math.pi * (k + 0.5) / 5
                nut = lathe([(0, 0.011), (0.014, 0.0105), (0.016, 0.0001)], 6).translate(prf(rr * 0.24) - 0.002, rr * 0.24 * math.cos(a), rr * 0.24 * math.sin(a))
                out.append(('Rim', 'chrome', nut if nut.N[:, 0].sum() > 0 else nut.flipped()))
        dr = rr * 0.84
        dd = lathe([(-0.03, rr * 0.3), (-0.03, dr), (-0.004, dr), (-0.004, rr * 0.42), (0.03, rr * 0.4), (0.034, rr * 0.2)], 40 if lod == 0 else 20)
        out.append(('Disc', 'disc', orient(dd)))
        # Caliper stays with the hub carrier (does not spin).
        P, polys = grid_box(np.linspace(-1, 1, 3), np.linspace(-1, 1, 5), np.linspace(-1, 1, 9))
        a, b, c = P.T
        a, b = fillet(a, b, 0.4, 0.3); b, c = fillet(b, c, 0.3, 0.2)
        ang = c * 0.52
        rad = dr * (0.86 + 0.17 * b)
        s = orient(Surf(np.stack([-0.018 + a * 0.05, rad * np.cos(ang), rad * np.sin(ang)], 1), polys)).rot('x', math.pi / 2)
        out.append(('Caliper', 'caliper', s))
        return out

    def rim_windows(self, s, rr):
        D = self.D['rim']
        y, z = s.P[:, 1] / rr, s.P[:, 2] / rr
        r, a = np.hypot(y, z), np.arctan2(z, y)
        n, kind = D['n'], D['kind']
        f = np.full(len(r), 1e9)
        r0, r1 = D.get('in', 0.34), D.get('out', 0.86)
        if kind == 'holes':
            for k in range(n):
                t = 2 * math.pi * k / n
                rc = (r0 + r1) / 2
                q = a - t
                u = r * np.sin(q)
                v = r * np.cos(q) - rc
                f = np.minimum(f, np.where(np.cos(q) > 0, np.hypot(u * D.get('narrow', 1.0), v) - D['hole'], 1e9))
            return f * rr
        # Windows between spokes; spoke half-width w0 (hub) → w1 (rim); `twin` splits each spoke.
        w0, w1 = D['spoke']
        per = 2 * math.pi / n
        q = (a + per / 2 + D.get('twist', 0) * (r - 0.3)) % per - per / 2
        lat = np.abs(r * np.sin(q))
        half = w0 + (w1 - w0) * np.clip((r - r0) / (r1 - r0), 0, 1)
        spoke = half - lat
        if kind == 'twin':
            sl = D.get('slot', 0.022) * np.clip((r - r0 * 1.15) / (r1 - r0), 0, 1) ** 0.6 - lat
            inner = np.maximum(np.maximum(-sl, r0 * 1.2 - r), r - r1)
            f = np.minimum(f, inner)
        if kind == 'wye':
            # Spokes fork towards the rim.
            fork = D['fork'] * np.clip((r - D['at']) / (r1 - D['at']), 0, 1)
            c = np.abs(lat - fork)
            spoke = half * 0.62 - np.where(r > D['at'], c, lat)
        win = np.maximum(np.maximum(spoke, r0 - r), r - r1)
        return np.minimum(f, win) * rr


# ================================================================ Blender side
MATS = {
    # slot: (base colour, metallic, roughness, extra)
    'paint': ('#8e0f1c', 0.35, 0.28, {'coat': 1}), 'trim': ('#121315', 0.0, 0.62, {}), 'gloss': ('#08090a', 0.0, 0.16, {'coat': 1}),
    'glass': ('#0c1114', 0.0, 0.03, {'alpha': 0.42}), 'headlens': ('#eef4f8', 0.0, 0.02, {'alpha': 0.16}), 'taillens': ('#5e0508', 0.0, 0.08, {'alpha': 0.72}),
    'lampbowl': ('#1c1e21', 0.7, 0.3, {}), 'headlight': ('#f4f7fa', 0.0, 0.1, {'emit': '#fff4dc'}), 'taillight': ('#a00a0c', 0.0, 0.2, {'emit': '#ff1408'}), 'drl': ('#ffffff', 0.0, 0.2, {'emit': '#eaf4ff'}),
    'grille': ('#0a0b0c', 0.3, 0.55, {}), 'under': ('#0b0b0c', 0.0, 0.95, {}), 'chrome': ('#d6dade', 1.0, 0.09, {}), 'mirror': ('#c9d3da', 1.0, 0.02, {}),
    'plate': ('#e9e9e2', 0.0, 0.5, {}), 'interior': ('#26272a', 0.0, 0.82, {}), 'seat': ('#2c2724', 0.0, 0.6, {}), 'liner': ('#4a4845', 0.0, 0.95, {}), 'liner2': ('#1a1b1c', 0.0, 0.8, {}),
    'tire': ('#101010', 0.0, 0.9, {}), 'rim': ('#a9adb3', 0.95, 0.27, {}), 'disc': ('#77736f', 0.95, 0.38, {}), 'caliper': ('#a81418', 0.2, 0.4, {}),
    'amber': ('#d9760a', 0.0, 0.25, {'emit': '#ff7a08'}), 'amberlens': ('#c46a08', 0.0, 0.06, {'alpha': 0.6}), 'white': ('#e8e8e2', 0.0, 0.25, {}), 'silver': ('#b9bdc2', 0.75, 0.3, {}), 'gold': ('#a8803a', 0.9, 0.3, {}),
    'satin': ('#1b1d20', 0.1, 0.42, {}), 'blue': ('#123c86', 0.0, 0.25, {}), 'yellow': ('#e0b012', 0.0, 0.3, {}), 'orange': ('#d9560d', 0.0, 0.3, {}), 'gunmetal': ('#3b3e43', 0.8, 0.35, {}), 'tan': ('#8a5a34', 0.0, 0.6, {}), 'carbon': ('#17191b', 0.2, 0.3, {}),
    'metal': ('#6f7276', 0.9, 0.42, {}), 'gauges': ('#050607', 0.0, 0.3, {}), 'screen': ('#050607', 0.0, 0.2, {}), 'accent': ('#c4161c', 0.0, 0.45, {}),
}


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


def material(name, paint):
    import bpy
    m = bpy.data.materials.get(name)
    if m:
        return m
    col, metal, rough, ex = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    c = srgb(paint if name == 'paint' else col)
    b.inputs['Base Color'].default_value = (*c, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if ex.get('coat'):
        b.inputs['Coat Weight'].default_value = 1
        b.inputs['Coat Roughness'].default_value = 0.03
    if 'alpha' in ex:
        b.inputs['Alpha'].default_value = ex['alpha']
    if 'emit' in ex:
        b.inputs['Emission Color'].default_value = (*srgb(ex['emit']), 1)
        b.inputs['Emission Strength'].default_value = 1.0
    m.diffuse_color = (*c, ex.get('alpha', 1))
    return m


def box_uv(s):
    """1 UV unit = 1 m on every panel, projected along the dominant axis."""
    a = np.abs(s.N)
    k = a.argmax(1)
    u = np.where(k == 0, s.P[:, 2], s.P[:, 0])
    v = np.where(k == 1, s.P[:, 2], s.P[:, 1])
    return np.stack([u, v], 1)


def to_object(name, items, coll, paint, pivot=None):
    """items = [(material, Surf)] → one Blender object with a slot per material."""
    import bpy
    P, N, U, faces, mi, mats, o = [], [], [], [], [], [], 0
    for mat, s in items:
        if mat not in mats:
            mats.append(mat)
        k = mats.index(mat)
        P.append(s.P); N.append(s.N); U.append(s.uv if s.uv is not None else box_uv(s))
        faces += [tuple(i + o for i in p) for p in s.polys]
        mi += [k] * len(s.polys)
        o += len(s.P)
    P, N, U = np.concatenate(P), np.concatenate(N), np.concatenate(U)
    # game (x, y up, -z fwd) → Blender (x, -z, y)
    B = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)
    NB = np.stack([N[:, 0], -N[:, 2], N[:, 1]], 1)
    me = bpy.data.meshes.new(name)
    me.from_pydata(B.tolist(), [], faces)
    for m in mats:
        me.materials.append(material(m, paint))
    me.polygons.foreach_set('material_index', mi)
    me.polygons.foreach_set('use_smooth', [True] * len(faces))
    uv = me.uv_layers.new(name='UVMap')
    li = np.empty(len(me.loops), int)
    me.loops.foreach_get('vertex_index', li)
    uv.data.foreach_set('uv', U[li].ravel())
    me.update()
    l = np.linalg.norm(NB, axis=1, keepdims=True)
    me.normals_split_custom_set_from_vertices((NB / np.where(l < 1e-9, 1, l)).tolist())
    ob = bpy.data.objects.new(name, me)
    if pivot:
        ob.location = pivot
    coll.objects.link(ob)
    return ob


def gpu(sc):
    import bpy
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        pr.compute_device_type = 'METAL'
        pr.get_devices()
        for d in pr.devices:
            d.use = d.type != 'CPU'
        sc.cycles.device = 'GPU'
    except Exception as e:
        print('rendering on CPU', e)


def bake_ao(objs, dist=0.6):
    """Ambient occlusion → vertex colour `AO` (the game darkens only ambient light with it)."""
    import bpy
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = False
    gpu(sc)
    if sc.world is None:
        sc.world = bpy.data.worlds.new('World')
    sc.world.light_settings.distance = dist
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        a = o.data.color_attributes.new('AO', 'BYTE_COLOR', 'POINT')
        o.data.color_attributes.active_color = a
        o.data.color_attributes.render_color_index = 0
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')


def real_spec(cid):
    """Real cars bring their own figures (tools/blender/real); None for the original seven."""
    from real import load
    if cid not in load():
        return None, None
    from copy import deepcopy
    from real import REAL
    g, shape = deepcopy(REAL[cid])
    wb = g['wb'] / 1000
    spec = {'name': g['name'], 'frontAxle': -wb / 2, 'rearAxle': wb / 2, 'track': g['track'] / 1000, 'wheelR': g['R'], 'wheelW': g['wF'], 'paint': g['paints'][0],
            'shape': {'zF': shape['T'][0][0], 'zR': shape['T'][-1][0], 'halfW': g['W'] / 2000}, 'rearW': g.get('wR', g['wF']) / g['wF']}
    return spec, shape


def main(cid, render, draft=False):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    spec, shape = real_spec(cid)
    if spec is None:
        spec = json.load(open(os.path.join(SRC, 'specs.json')))[cid]
    meta = {}
    alls = []
    for lod in ((0,) if draft else (0, 1, 2)):
        if shape:
            from copy import deepcopy
            from realcar import RealCar
            car = RealCar(cid, spec, lod, deepcopy(shape)).build()
        else:
            car = Car(cid, spec, lod).build()
        coll = bpy.data.collections.new(f'LOD{lod}')
        bpy.context.scene.collection.children.link(coll)
        root = bpy.data.objects.new(f'LOD{lod}', None)
        coll.objects.link(root)
        groups = {}
        for name, mat, s, bind in car.parts:
            groups.setdefault((name, bind), []).append((mat, s))
        objs = []
        for (name, bind), items in groups.items():
            pv = None
            if bind == 'steer':
                x, y, z, tilt = car.wheel_pivot
                pv = (x, -z, y)
            o = to_object(f'{name}_L{lod}', items, coll, spec['paint'], pv)
            o['bind'] = bind
            if bind == 'steer':
                o.rotation_euler = (tilt * -1 - 0.0, 0, 0)
            o.parent = root
            objs.append(o)
        wg = {}
        for name, mat, s in car.wheel():
            wg.setdefault('Caliper' if name == 'Caliper' else 'Disc' if name == 'Disc' else 'Wheel', []).append((mat, s))
        wobjs = []
        for name, items in wg.items():
            # Parked beside the car in the .blend; the exporter zeroes it.
            o = to_object(f'{name}_L{lod}', items, coll, spec['paint'])
            o['bind'] = 'wheel'
            o.parent = root
            wobjs.append(o)
        tri = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
        wt = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in wobjs)
        print(f'[{cid}] LOD{lod}: {tri} tris body, {wt} tris per wheel, {len(objs)} objects')
        meta[f'lod{lod}'] = {'body': tri, 'wheel': wt}
        alls.append((objs, wobjs))
        if lod == 0:
            meta['head'] = [float(v) for v in car.head]
            meta['steer'] = [float(v) for v in car.wheel_pivot]
    if draft and shape:
        cost = {}
        for name, mat, s, bind in car.parts:
            cost[name] = cost.get(name, 0) + sum(len(p) - 2 for p in s.polys)
        print('COST', cid, sorted(cost.items(), key=lambda k: -k[1])[:22])
        return review(cid, spec, alls, render)
    if draft:
        cost = {}
        for name, mat, s, bind in car.parts:
            cost[name] = cost.get(name, 0) + sum(len(p) - 2 for p in s.polys)
        print('COST', cid, sorted(cost.items(), key=lambda k: -k[1])[:14])
        bpy.context.scene['meta'] = json.dumps(meta)
        bpy.context.scene.render.engine = 'CYCLES'
        return preview(cid, spec, alls, render, 14)
    # AO: each LOD alone (the others hidden), wheels away from the body.
    for k, (objs, wobjs) in enumerate(alls):
        for j, (a, b) in enumerate(alls):
            for o in a + b:
                o.hide_render = j != k
                o.hide_set(j != k)
        for o in wobjs:
            o.location = (4, 0, 1)
        bpy.context.view_layer.update()
        bake_ao(objs)
        bake_ao(wobjs, 0.3)
        for o in wobjs:
            o.location = (0, 0, 0)
    for a, b in alls:
        for o in a + b:
            o.hide_render = False
            o.hide_set(False)
    sc = bpy.context.scene
    sc['car'] = cid
    sc['meta'] = json.dumps(meta)
    if render:
        preview(cid, spec, alls, render)
    for k in (1, 2):
        bpy.data.collections[f'LOD{k}'].hide_render = True
        bpy.context.view_layer.layer_collection.children[f'LOD{k}'].hide_viewport = False
    os.makedirs(os.path.join(SRC, 'blend'), exist_ok=True)
    os.makedirs(os.path.join(SRC, 'raw'), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(SRC, 'blend', f'{cid}.blend'), compress=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(SRC, 'raw', f'{cid}.glb'), export_format='GLB', export_yup=True, export_apply=False,
                              export_extras=True, export_normals=True, export_texcoords=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_animations=False, export_skins=False, export_morph=False, use_visible=False, use_renderable=False)
    json.dump(meta, open(os.path.join(SRC, 'raw', f'{cid}.json'), 'w'), indent=1)


def review(cid, spec, alls, out):
    """Flat side, front and rear views at a known scale, to lay beside the reference photos."""
    import bpy
    from mathutils import Vector
    sc = bpy.context.scene
    for za in (spec['frontAxle'], spec['rearAxle']):
        for sd in (-1, 1):
            for o in alls[0][1]:
                c = o.copy(); sc.collection.objects.link(c); c.parent = None
                k = spec.get('rearW', 1) if za > 0 else 1
                c.location = (sd * (spec['track'] / 2 - spec['wheelW'] * (k - 1) / 2 * 0.4), -za, spec['wheelR'])
                c.scale = (k, 1, 1)
                c.rotation_euler = (0, 0, 0 if sd > 0 else math.pi)
    for o in alls[0][1]:
        o.hide_render = True
    sc.render.engine = 'BLENDER_EEVEE'
    w = bpy.data.worlds.new('World'); sc.world = w; w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    img = nt.nodes.new('ShaderNodeTexEnvironment')
    img.image = bpy.data.images.load(os.path.join(ROOT, 'client/public/assets/fps/sky/overcast.webp'))
    nt.links.new(img.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 1.0
    bpy.ops.mesh.primitive_plane_add(size=60)
    gm = bpy.data.materials.new('_ground'); gm.use_nodes = True
    next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (.3, .3, .3, 1)
    bpy.context.object.data.materials.append(gm)
    sun = bpy.data.objects.new('_sun', bpy.data.lights.new('_sun', 'SUN')); sun.data.energy = 3; sun.data.angle = .05
    sun.rotation_euler = (0.6, -0.5, 0.4); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('_cam', bpy.data.cameras.new('_cam')); sc.collection.objects.link(cam); sc.camera = cam
    sc.eevee.taa_render_samples = 24
    sc.view_settings.view_transform = 'AgX'
    sc.render.image_settings.file_format = 'JPEG'
    L, W = spec['shape']['zR'] - spec['shape']['zF'], spec['shape']['halfW'] * 2
    k = max(1.0, L / 4.6)
    views = {'side': ('ORTHO', (-20, 0, .62 * k), (0, 0, .62 * k), L + .3, (1500, 480)), 'front': ('ORTHO', (0, 20, .68 * k), (0, 0, .68 * k), W + .12, (745, 520)), 'rear': ('ORTHO', (0, -20, .68 * k), (0, 0, .68 * k), W + .12, (745, 520)),
             'pf': ('PERSP', (-3.4 * k, 4.6 * k, 1.35 * k), (-.05, .35, .52 * k), 40, (745, 460)), 'pr': ('PERSP', (-3.3 * k, -4.7 * k, 1.75 * k), (-.05, -.35, .52 * k), 40, (745, 460))}
    for name, (typ, loc, tgt, size, res) in views.items():
        cam.data.type = typ
        cam.location = loc
        if typ == 'ORTHO':
            cam.data.ortho_scale = size
        else:
            cam.data.lens = size
        cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.resolution_x, sc.render.resolution_y = res
        sc.render.filepath = os.path.join(out, f'{cid}-{name}.jpg')
        bpy.ops.render.render(write_still=True)


def preview(cid, spec, alls, out, samples=40):
    """Studio renders of LOD0 for reviewing shapes without starting the game."""
    import bpy
    from mathutils import Vector
    sc = bpy.context.scene
    for k, (a, b) in enumerate(alls):
        for o in a + b:
            o.hide_render = k != 0
    extra = []
    for za in (spec['frontAxle'], spec['rearAxle']):
        for sd in (-1, 1):
            for o in alls[0][1]:
                c = o.copy()
                sc.collection.objects.link(c)
                c.parent = None
                c.location = (sd * spec['track'] / 2, -za, spec['wheelR'])
                c.rotation_euler = (0, 0, 0 if sd > 0 else math.pi)
                extra.append(c)
    for o in alls[0][1]:
        o.hide_render = True
    w = sc.world or bpy.data.worlds.new('World')
    sc.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == 'BACKGROUND')
    img = nt.nodes.new('ShaderNodeTexEnvironment')
    img.image = bpy.data.images.load(os.path.join(ROOT, 'client/public/assets/fps/sky/overcast.webp'))
    nt.links.new(img.outputs[0], bg.inputs[0])
    bpy.ops.mesh.primitive_plane_add(size=60)
    pl = bpy.context.object
    gm = bpy.data.materials.new('_ground'); gm.use_nodes = True
    next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (.12, .12, .12, 1)
    pl.data.materials.append(gm)
    sun = bpy.data.objects.new('_sun', bpy.data.lights.new('_sun', 'SUN')); sun.data.energy = 2.5; sun.data.angle = .02
    sun.rotation_euler = (0.7, 0.35, 0.4); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('_cam', bpy.data.cameras.new('_cam')); sc.collection.objects.link(cam); sc.camera = cam
    sc.cycles.samples = samples
    gpu(sc)
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = (960, 540) if samples > 20 else (800, 450)
    sc.view_settings.view_transform = 'AgX'
    sc.render.image_settings.file_format = 'PNG'
    if samples < 20:
        zf, zr = spec['shape']['zF'], spec['shape']['zR']
        views = {'nose': ((1.6, -zf + 1.5, 1.9), (0.1, -zf - .7, .6), 35), 'tail': ((-1.6, -zr - 1.5, 1.9), (-.1, -zr + .8, .7), 35), 'under': ((2.5, 2.2, -1.6), (0, 0, .4), 32)}
        pl.hide_render = True
    else:
        views = {'front': ((4.6, 5.0, 1.5), (0, .3, .6), 40), 'rear': ((-4.4, -5.2, 1.9), (0, -.2, .62), 40), 'side': ((8.5, 0, 1.1), (0, 0, .7), 50), 'driver': None}
    for name, v in views.items():
        if v is None:
            x, y, z = json.loads(sc['meta'])['head']
            cam.location = (x, -z, y); tgt = Vector((x + .12, -z + 3, y - .45)); cam.data.lens = 17
        else:
            cam.location = v[0]; tgt = Vector(v[1]); cam.data.lens = v[2]
        cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(out, f'{cid}-{name}.png')
        bpy.ops.render.render(write_still=True)
    for o in extra + [pl, sun, cam]:
        bpy.data.objects.remove(o)
    w.use_nodes = False
    for a, b in alls:
        for o in a + b:
            o.hide_render = False


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:]
    out = argv[argv.index('--render') + 1] if '--render' in argv else None
    # Several ids run one after another in a single Blender (GPU kernels load once).
    for cid in argv[0].split(','):
        main(cid, out, '--draft' in argv)
