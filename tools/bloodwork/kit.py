"""Modelling kit for the Bloodwork locations. Everything is authored in game coordinates (metres, x right,
y up, z towards the viewer) and written to Blender's z-up space at the end. Each piece can add its own
collision solid, so what you see and what you bump into come from the same numbers."""
import math, random
import numpy as np

# name: (Poly Haven texture or None, tint, metres per repeat, roughness factor, metalness, surface for physics)
MATERIALS = {
    'tile_red':   ('long_white_tiles', (.30, .045, .038), 1.5, .62, 0, 'tile'),
    'tile_cream': ('long_white_tiles', (.90, .83, .68), 1.5, .75, 0, 'tile'),
    'tile_black': ('long_white_tiles', (.045, .042, .045), 1.5, .6, 0, 'tile'),
    'brick':      ('factory_brick', (.86, .72, .66), 1.9, 1, 0, 'brick'),
    'brick_out':  ('factory_brick', (.80, .60, .52), 1.9, 1, 0, 'brick'),
    'floor':      ('floor_tiles_06', (.80, .72, .66), 2.4, .9, 0, 'tile'),
    'concrete':   ('concrete_pavement_02', (.78, .76, .74), 2.6, 1, 0, 'concrete'),
    'cement':     ('painted_plaster_wall', (.42, .40, .38), 3.0, 1, 0, 'concrete'),
    'plaster':    ('painted_plaster_wall', (.80, .74, .62), 3.2, 1, 0, 'concrete'),
    'green':      ('painted_plaster_wall', (.050, .115, .085), 2.2, .55, 0, 'metal'),
    'black':      ('painted_plaster_wall', (.045, .047, .05), 2.2, .6, 0, 'metal'),
    'ochre':      ('painted_plaster_wall', (.62, .33, .055), 2.2, .6, 0, 'metal'),
    'white':      ('painted_plaster_wall', (.95, .92, .84), 2.2, .5, 0, 'metal'),
    'steel':      ('metal_plate_02', (1.5, 1.55, 1.6), 2.0, .8, .7, 'metal'),
    'rust':       ('rusty_painted_metal', (.85, .72, .68), 2.4, 1, 0, 'metal'),
    'corrugated': ('corrugated_iron_02', (1.25, 1.25, 1.2), 2.2, 1, .3, 'metal'),
    'planks':     ('brown_planks_03', (.95, .82, .68), 2.0, 1, 0, 'wood'),
    'boards':     ('wood_planks_grey', (1.6, 1.35, 1.1), 2.2, 1, 0, 'wood'),
    'pine':       ('raw_plank_wall', (.62, .50, .38), 1.7, 1, 0, 'wood'),
    'asphalt':    ('asphalt_02', (.75, .75, .77), 3.0, 1, 0, 'concrete'),
    'setts':      ('brick_pavement_02', (1.25, 1.15, 1.08), 2.4, 1, 0, 'concrete'),
    'rubber':     ('rubber_tiles', (1.2, 1.2, 1.2), 2.0, 1, 0, 'mat'),
    'signs':      (None, (1, 1, 1), 1, .6, 0, 'metal'),
    'glass':      (None, (1, 1, 1), 1, .3, 0, 'glass'),
    'lamp':       (None, (1, .82, .55), 1, .5, 0, 'glass'),
}


def T(x=0, y=0, z=0): m = np.eye(4); m[:3, 3] = (x, y, z); return m
def RX(a): m = np.eye(4); c, s = math.cos(a), math.sin(a); m[1:3, 1:3] = [[c, -s], [s, c]]; return m
def RY(a): m = np.eye(4); c, s = math.cos(a), math.sin(a); m[0, 0] = c; m[0, 2] = s; m[2, 0] = -s; m[2, 2] = c; return m
def RZ(a): m = np.eye(4); c, s = math.cos(a), math.sin(a); m[:2, :2] = [[c, -s], [s, c]]; return m
def quat(m):
    r = m[:3, :3]; t = np.trace(r)
    if t > 0: s = math.sqrt(t+1)*2; q = [(r[2, 1]-r[1, 2])/s, (r[0, 2]-r[2, 0])/s, (r[1, 0]-r[0, 1])/s, s/4]
    else:
        i = int(np.argmax(np.diag(r))); j, k = (i+1) % 3, (i+2) % 3; s = math.sqrt(max(1e-9, 1+r[i, i]-r[j, j]-r[k, k]))*2; q = [0]*4
        q[i] = s/4; q[j] = (r[j, i]+r[i, j])/s; q[k] = (r[k, i]+r[i, k])/s; q[3] = (r[k, j]-r[j, k])/s
    return [round(float(x), 6) for x in q]


class Kit:
    def __init__(s, seed=1): s.v, s.f, s.solids, s.rng = [], [], [], random.Random(seed); s.dyn = None

    # ── faces
    def poly(s, pts, mat, uv=None, M=None, smooth=False, off=(0, 0)):
        """One polygon; UVs by the axis it faces, in metres of the material's repeat."""
        p = np.array(pts, float); sc = MATERIALS[mat][2]
        if uv is None:
            n = np.zeros(3)
            for i in range(len(p)): n += np.cross(p[i], p[(i+1) % len(p)])
            a = int(np.argmax(np.abs(n))); ix = ((2, 1), (0, 2), (0, 1))[a]; sg = (1 if n[a] > 0 else -1)
            uv = [((q[ix[0]]*(-sg if a == 0 else 1 if a == 1 else sg)+off[0])/sc, (q[ix[1]]+off[1])/sc) for q in p]
        if M is not None: p = p @ M[:3, :3].T + M[:3, 3]
        b = len(s.v); s.v += [tuple(q) for q in p]; s.f.append((list(range(b, b+len(p))), mat, [tuple(u) for u in uv], smooth))

    def solid(s, M, surf, box=None, cyl=None, hull=None):
        d = {}
        if box: d['box'] = [round(max(.004, b/2), 4) for b in box]
        if cyl: d['cyl'] = [round(cyl[0]/2, 4), round(cyl[1], 4)]
        if hull: d['hull'] = [round(float(c), 4) for p in hull for c in (np.array(p) @ M[:3, :3].T + M[:3, 3])]
        else:
            d['at'] = [round(float(c), 4) for c in M[:3, 3]]; q = quat(M)
            if abs(q[3]) < .99999: d['q'] = q
        d['s'] = surf; s.solids.append(d)

    # ── solids of revolution, boxes, extrusions; `hit` = True adds collision
    def box(s, size, at, mat, M=None, ch=.008, hit=True, skip='', world=False, surf=None):
        """Chamfered box centred on `at`. skip: faces nobody sees, e.g. '-y'."""
        w, h, d = (x/2 for x in size); m = (M if M is not None else np.eye(4)) @ T(*at); c = min(ch, w*.4, h*.4, d*.4)
        off = (0, 0) if world else (s.rng.uniform(0, 5), s.rng.uniform(0, 5)); base = np.array(at) if world else np.zeros(3)
        inv = T(*(-base)) if world else None
        def P(pts, mt=mat): s.poly([np.array(q)+base for q in pts], mt, M=m @ inv if world else m, off=off)
        X, Y, Z = w-c, h-c, d-c
        F = {'+x': [(w, -Y, Z), (w, -Y, -Z), (w, Y, -Z), (w, Y, Z)], '-x': [(-w, -Y, -Z), (-w, -Y, Z), (-w, Y, Z), (-w, Y, -Z)], '+y': [(-X, h, Z), (X, h, Z), (X, h, -Z), (-X, h, -Z)], '-y': [(-X, -h, -Z), (X, -h, -Z), (X, -h, Z), (-X, -h, Z)], '+z': [(-X, -Y, d), (X, -Y, d), (X, Y, d), (-X, Y, d)], '-z': [(X, -Y, -d), (-X, -Y, -d), (-X, Y, -d), (X, Y, -d)]}
        for k, p in F.items():
            if k not in skip: P(p)
        if c > 1e-4:
            for sy in (1, -1):
                for sz in (1, -1): e = [(-X, sy*Y, sz*d), (X, sy*Y, sz*d), (X, sy*h, sz*Z), (-X, sy*h, sz*Z)]; P(e if sy*sz > 0 else e[::-1])
                for sx in (1, -1): e = [(sx*w, sy*Y, Z), (sx*w, sy*Y, -Z), (sx*X, sy*h, -Z), (sx*X, sy*h, Z)]; P(e if sx*sy > 0 else e[::-1])
            for sx in (1, -1):
                for sz in (1, -1): e = [(sx*w, -Y, sz*Z), (sx*w, Y, sz*Z), (sx*X, Y, sz*d), (sx*X, -Y, sz*d)]; P(e if sx*sz < 0 else e[::-1])
        if hit: s.solid(m, surf or MATERIALS[mat][5], box=size)

    def turn(s, prof, at, mat, M=None, seg=20, hit=None, smooth=True, arc=math.tau):
        """Revolve [(radius, y)…] about y."""
        m = (M if M is not None else np.eye(4)) @ T(*at); L = 0; R = max(r for r, _ in prof); sc = MATERIALS[mat][2]
        for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
            dl = math.hypot(r1-r0, y1-y0)
            for i in range(seg):
                a, b = arc*i/seg, arc*(i+1)/seg; q = lambda r, y, t: (r*math.sin(t), y, r*math.cos(t)); u = R*arc/seg/sc
                p = [q(r0, y0, a), q(r0, y0, b), q(r1, y1, b), q(r1, y1, a)]; uv = [(i*u, L/sc), ((i+1)*u, L/sc), ((i+1)*u, (L+dl)/sc), (i*u, (L+dl)/sc)]
                if r0 < 1e-6: p, uv = p[1:], uv[1:]
                elif r1 < 1e-6: p, uv = p[:3], uv[:3]
                s.poly(p, mat, uv, m, smooth)
            L += dl
        if hit: ys = [y for _, y in prof]; h = max(ys)-min(ys); s.solid(m @ T(0, (max(ys)+min(ys))/2, 0), hit if isinstance(hit, str) else MATERIALS[mat][5], cyl=(h, R))

    def cyl(s, r, h, at, mat, M=None, seg=16, hit=None, ch=.006): s.turn([(0, -h/2), (r-ch, -h/2), (r, -h/2+ch), (r, h/2-ch), (r-ch, h/2), (0, h/2)], at, mat, M, seg, hit)

    def pipe(s, pts, r, mat, seg=12, bend=0, hit=None, closed=False):
        """Round bar or pipe along a path, corners rounded to `bend`."""
        P = [np.array(p, float) for p in pts]
        if bend:
            Q = [P[0]]
            for a, b, c in zip(P, P[1:], P[2:]):
                u, v = (a-b), (c-b); u, v = u/np.linalg.norm(u), v/np.linalg.norm(v); s0, s1 = b+u*bend, b+v*bend
                Q += [(1-t)**2*s0+2*t*(1-t)*b+t*t*s1 for t in np.linspace(0, 1, 6)]
            P = Q+[P[-1]]
        t0 = P[1]-P[0]; t0 /= np.linalg.norm(t0); n = np.cross(t0, (0, 1, 0) if abs(t0[1]) < .9 else (1, 0, 0)); n /= np.linalg.norm(n); rings = []; L = 0
        for i, p in enumerate(P):
            t = (P[min(i+1, len(P)-1)]-P[max(i-1, 0)]); t /= np.linalg.norm(t); n = n-t*np.dot(n, t); n /= np.linalg.norm(n); b = np.cross(t, n)
            if i: L += np.linalg.norm(p-P[i-1])
            rings.append((L, [p+r*(math.cos(math.tau*k/seg)*n+math.sin(math.tau*k/seg)*b) for k in range(seg)]))
        sc = MATERIALS[mat][2]; u = math.tau*r/seg/sc
        for (l0, a), (l1, b) in zip(rings, rings[1:]):
            for k in range(seg): j = (k+1) % seg; s.poly([a[k], a[j], b[j], b[k]], mat, [(k*u, l0/sc), ((k+1)*u, l0/sc), ((k+1)*u, l1/sc), (k*u, l1/sc)], smooth=True)
        s.poly(rings[0][1][::-1], mat); s.poly(rings[-1][1], mat)
        if hit:
            for a, b in zip(pts, pts[1:]):
                a, b = np.array(a, float), np.array(b, float); d = b-a; l = np.linalg.norm(d); d /= l; m = np.eye(4); ax = np.cross((0, 1, 0), d); sn = np.linalg.norm(ax)
                if sn > 1e-6: ax /= sn; c = d[1]; K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]]); m[:3, :3] = np.eye(3)+sn*K+(1-c)*K@K
                m[:3, 3] = (a+b)/2; s.solid(m, MATERIALS[mat][5], cyl=(l, r))

    def slab(s, prof, z0, z1, mat, M=None, hit=None, top=None):
        """Extrude an x,y outline (counter-clockwise) along z. `hit`: convex, add as a hull."""
        n = len(prof)
        s.poly([(x, y, z1) for x, y in prof], mat, M=M); s.poly([(x, y, z0) for x, y in prof][::-1], mat, M=M)
        for i in range(n): a, b = prof[i], prof[(i+1) % n]; s.poly([(a[0], a[1], z1), (a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1)], top if top and b[0] < a[0] else mat, M=M)
        if hit: s.solid(M if M is not None else np.eye(4), MATERIALS[top or mat][5], hull=[(x, y, z) for x, y in prof for z in (z0, z1)])

    # ── architecture
    def wall(s, a, b, h, bands, th=.38, holes=(), y0=0, reveal=None, hit=True, gable=0):
        """Wall from a to b (x,z), seen from its left side (walking a→b, the room is on the left).
        bands: [(top, material)…]; holes: dict(u,w,y,h,arch) — arch adds a half round head. Only the seen side is
        modelled; collision is the full thickness behind it."""
        a, b = np.array(a, float), np.array(b, float); d = b-a; L = np.linalg.norm(d); d /= L; nx = np.array([d[1], -d[0]])
        at = lambda u, v, n=0: (a[0]+d[0]*u+nx[0]*n, v, a[1]+d[1]*u+nx[1]*n)
        # Frame: u along, v up, room side n>0. Walking a→b with the room on the left means +n points into it.
        cuts = {0, L}
        for o in holes:
            k = 14 if o.get('arch') else 1
            for i in range(k+1): cuts.add(o['u']-o['w']/2+o['w']*i/k)
        if gable: cuts.add(L/2)
        cuts = sorted(cuts); H = lambda u: h+gable*(1-abs(u-L/2)/(L/2)) if gable else h
        def head(o, u): return o['y']+o['h']+(math.sqrt(max(0, (o['w']/2)**2-(u-o['u'])**2))*o.get('rise', 1) if o.get('arch') else 0)
        for u0, u1 in zip(cuts, cuts[1:]):
            if u1-u0 < 1e-5: continue
            um = (u0+u1)/2; spans = [((y0, y0), (H(u0), H(u1)))]
            for o in holes:
                if abs(um-o['u']) < o['w']/2:
                    new = []
                    for (lo, hi) in spans: new += [(lo, (o['y'], o['y'])), ((head(o, u0), head(o, u1)), hi)]
                    spans = [q for q in new if max(q[1][0]-q[0][0], q[1][1]-q[0][1]) > 1e-4]
            for lo, hi in spans:
                prev = y0
                for top, mt in bands:
                    l0, l1, h0, h1 = max(lo[0], prev), max(lo[1], prev), min(hi[0], top), min(hi[1], top); prev = top
                    if h0 <= l0+1e-6 and h1 <= l1+1e-6: continue
                    r = ((u0, max(l0, h0)), (u1, max(l1, h1)), (u1, l1), (u0, l0))  # (wound to face the room: that is the side the light is baked for)
                    s.poly([at(*q) for q in r], mt, [(q[0]/MATERIALS[mt][2], q[1]/MATERIALS[mt][2]) for q in r])
        for o in holes:
            m = o.get('reveal') or reveal or bands[-1][1]; w0, w1 = o['u']-o['w']/2, o['u']+o['w']/2; sc = MATERIALS[m][2]; t = -o.get('deep', th)
            q = lambda p, n0=0, n1=t: None
            ring = [(w0, o['y']), (w0, head(o, w0))]+[(w0+o['w']*i/14, head(o, w0+o['w']*i/14)) for i in range(1, 14)]*bool(o.get('arch'))+[(w1, head(o, w1)), (w1, o['y'])]
            l = 0
            for (ua, va), (ub, vb) in zip(ring, ring[1:]): e = math.hypot(ub-ua, vb-va); s.poly([at(ua, va), at(ub, vb), at(ub, vb, t), at(ua, va, t)], m, [(0, l/sc), (0, (l+e)/sc), (t/sc, (l+e)/sc), (t/sc, l/sc)]); l += e
            if o['y'] > y0+.01: s.poly([at(w1, o['y']), at(w0, o['y']), at(w0, o['y'], t), at(w1, o['y'], t)], o.get('sill') or m)
        if hit:
            ang = math.atan2(-d[1], d[0]); blk = lambda u0, u1, v0, v1: (u1-u0 > .02 and v1-v0 > .02) and s.solid(T(*at((u0+u1)/2, (v0+v1)/2, -th/2)) @ RY(ang), MATERIALS[bands[0][1]][5], box=(u1-u0, v1-v0, th))
            u = 0
            for o in sorted(holes, key=lambda o: o['u']):
                w0, w1 = o['u']-o['w']/2, o['u']+o['w']/2; blk(u, w0, y0, h+gable); blk(w0, w1, y0, o['y']); blk(w0, w1, o['y']+o['h']+(o['w']/2 if o.get('arch') else 0), h+gable); u = w1
                if o.get('shut'): blk(w0, w1, o['y'], o['y']+o['h']+(o['w']/2 if o.get('arch') else 0))
            blk(u, L, y0, h+gable)
        return at

    def window(s, at, o, mat='green', glass=True, bars=(3, 5), deep=.2):
        """Cast-iron arched window in a hole of `wall`."""
        w, r = o['w'], o['w']/2; y0, y1 = o['y'], o['y']+o['h']; P = lambda u, v, n=-deep: at(o['u']+u, v, n)
        for i in range(bars[0]+1): u = -r+w*i/bars[0]; top = y1+math.sqrt(max(0, r*r-u*u)); s.pipe([P(u*.985, y0), P(u*.985, top)], .022 if 0 < i < bars[0] else .035, mat, 6)
        n = bars[1]
        for i in range(n+1): v = y0+(y1-y0)*i/n; s.pipe([P(-r, v), P(r, v)], .02 if 0 < i < n else .034, mat, 6)
        if o.get('arch'):
            for k in (1, .5): s.pipe([P(r*k*math.cos(t), y1+r*k*math.sin(t)) for t in np.linspace(0, math.pi, 15)], .03 if k == 1 else .018, mat, 6)
        if glass:
            g = P(0, 0, -deep-.02); ring = [P(-r, y0, -deep-.02), P(r, y0, -deep-.02)]+[P(r*math.cos(t), y1+(r*math.sin(t) if o.get('arch') else 0), -deep-.02) for t in np.linspace(0, math.pi, 15)]
            s.poly(ring, 'glass', [((q[0]+q[2])*.5, q[1]*.5) for q in ring])

    def stairs(s, foot, d, n, rise, going, width, mat, side='green', nose='ochre', solid_under=False, hit=True):
        """Flight from `foot` (centre of its bottom edge) climbing along unit (x,z) direction d."""
        dx, dz = d; ang = math.atan2(-dz, dx); M = T(*foot) @ RY(ang)
        for i in range(n):
            if solid_under: s.box((going, rise*(i+1), width), (going*(i+.5), rise*(i+1)/2, 0), mat, M, hit=hit, ch=.006, skip='-y')
            else:
                s.box((going+.03, .045, width), (going*(i+.5), rise*(i+1)-.0225, 0), mat, M, hit=False, ch=.004); s.box((.035, .05, width+.004), (going*i+.004, rise*(i+1)-.024, 0), nose, M, hit=False, ch=.004)
                if hit: s.solid(M @ T(going*(i+.5), rise*(i+1)-.09, 0), MATERIALS[mat][5], box=(going+.03, .18, width))
        if not solid_under:
            L = math.hypot(going*n, rise*n); a = math.atan2(rise*n, going*n)
            for sd in (-1, 1): s.box((L+.1, .26, .045), (going*n/2, rise*n/2-.06, sd*(width/2+.024)), side, M @ T(going*n/2, rise*n/2, 0) @ RZ(a) @ T(-going*n/2, -rise*n/2, 0), hit=False)
        return M

    def rail(s, pts, mat='green', h=1.05, post=1.3, hit=True):
        """Guard rail along floor points: posts, hand rail, knee rail, toe board."""
        P = [np.array(p, float) for p in pts]; up = np.array([0, h, 0])
        s.pipe([p+up for p in P], .024, mat, 8, bend=.05 if len(P) > 2 else 0); s.pipe([p+up*.52 for p in P], .017, mat, 6)
        for a, b in zip(P, P[1:]):
            l = np.linalg.norm(b-a); n = max(1, round(l/post))
            for i in range(n+1): q = a+(b-a)*i/n; s.pipe([q, q+up], .021, mat, 8); s.box((.09, .012, .09), (q[0], q[1]+.006, q[2]), mat, hit=False, ch=.002)
            if hit:
                d = b-a; yaw = math.atan2(-d[2], d[0]); pit = math.atan2(d[1], math.hypot(d[0], d[2])); s.solid(T(*((a+b)/2+up*.52)) @ RY(yaw) @ RZ(pit), 'metal', box=(l, h, .05))

    def sign(s, at, w, uv, M=None, frame='black'):
        """Painted board; uv = (x0, y0, x1, y1) in the sign atlas (y down), keeps the atlas aspect."""
        h = w*(uv[3]-uv[1])/(uv[2]-uv[0]); m = (M if M is not None else np.eye(4)) @ T(*at)
        s.box((w+.03, h+.03, .02), (0, 0, 0), frame, m, hit=False, ch=.003); q = [(-w/2, -h/2, .0115), (w/2, -h/2, .0115), (w/2, h/2, .0115), (-w/2, h/2, .0115)]
        s.poly(q, 'signs', [(uv[0], 1-uv[3]), (uv[2], 1-uv[3]), (uv[2], 1-uv[1]), (uv[0], 1-uv[1])], m)

    def flange(s, at, r, axis, mat='green', bolts=10, t=.05):
        M = {'x': RZ(math.pi/2), 'y': np.eye(4), 'z': RX(math.pi/2)}[axis]; m = T(*at) @ M
        s.cyl(r, t, (0, 0, 0), mat, m, 22)
        for i in range(bolts): a = math.tau*i/bolts; s.cyl(.014, t+.045, (math.sin(a)*(r-.035), 0, math.cos(a)*(r-.035)), 'steel', m, 6, ch=.003)

    def lamp(s, at, drop, r=.21):
        """Enamel pendant."""
        x, y, z = at; s.pipe([(x, y+drop, z), (x, y+.17, z)], .008, 'black', 5); s.turn([(.035, .2), (.045, .13), (.07, .11), (r*.82, .02), (r, -.03), (r-.006, -.032), (r*.8, .01), (.05, .09)], at, 'green', seg=22); s.turn([(0, -.035), (.035, -.02), (.045, .02), (.03, .08)], at, 'lamp', seg=12)
