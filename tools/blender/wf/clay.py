"""Sculpting with distance fields: shapes are functions, blended like clay, then meshed as quads through OpenVDB. Metres, front is -y, up is +z."""
import numpy as np, bpy
try: import openvdb as vdb
except ImportError: import pyopenvdb as vdb

ZONES = ['skin', 'hair', 'main', 'second', 'leather', 'boot', 'metal', 'fleece', 'white', 'iris', 'dark', 'glass', 'web', 'lip']
SHOW = {'skin': (.62, .36, .24), 'hair': (.10, .05, .03), 'main': (.50, .20, .07), 'second': (.07, .15, .16), 'leather': (.22, .10, .045), 'boot': (.09, .05, .03), 'metal': (.72, .40, .20), 'fleece': (.78, .68, .50),
        'white': (.85, .83, .78), 'iris': (.10, .28, .26), 'dark': (.012, .010, .010), 'glass': (.04, .20, .22), 'web': (.30, .24, .14), 'lip': (.50, .22, .17)}
V = lambda *a: np.array(a, np.float32)

def smin(a, b, k):
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def cut(a, b, k=.004): return smax(a, -b, k)
def cone(p, a, b, ra, rb):
    a, b = V(*a), V(*b); ab = b - a; t = np.clip(((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / float(ab @ ab), 0, 1)
    return np.sqrt((p[0] - a[0] - ab[0] * t) ** 2 + (p[1] - a[1] - ab[1] * t) ** 2 + (p[2] - a[2] - ab[2] * t) ** 2) - (ra + (rb - ra) * t)
def chain(p, pts, k=.02):
    d = None
    for (a, ra), (b, rb) in zip(pts, pts[1:]):
        q = cone(p, a, b, ra, rb); d = q if d is None else smin(d, q, k)
    return d
def ball(p, c, r): return np.sqrt((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2) - r
def ell(p, c, r, rot=None):
    q = local(p, c, rot); a = np.sqrt(sum((q[i] / r[i]) ** 2 for i in range(3))); b = np.sqrt(sum((q[i] / r[i] ** 2) ** 2 for i in range(3))); return a * (a - 1) / np.maximum(b, 1e-6)
def turn(ax, a):
    c, s = np.cos(a), np.sin(a); return {'x': np.array([[1, 0, 0], [0, c, -s], [0, s, c]]), 'y': np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]), 'z': np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[ax].astype(np.float32)
def local(p, c, rot=None):
    q = [p[i] - c[i] for i in range(3)]
    return q if rot is None else [rot[0, i] * q[0] + rot[1, i] * q[1] + rot[2, i] * q[2] for i in range(3)]
def box(p, c, s, r=.006, rot=None):
    q = local(p, c, rot); d = [np.abs(q[i]) - s[i] / 2 + r for i in range(3)]
    return np.sqrt(sum(np.maximum(e, 0) ** 2 for e in d)) + np.minimum(np.maximum(np.maximum(d[0], d[1]), d[2]), 0) - r
def torus(p, c, R, r, rot=None):
    q = local(p, c, rot); return np.sqrt((np.sqrt(q[0] ** 2 + q[1] ** 2) - R) ** 2 + q[2] ** 2) - r
def curve(xs, ys, x):
    """Smooth monotone interpolation through a few hand-set values."""
    xs, ys = np.array(xs, float), np.array(ys, float); h = np.diff(xs); m = np.diff(ys) / h; d = np.zeros_like(ys); d[0], d[-1] = m[0], m[-1]
    for i in range(1, len(xs) - 1): d[i] = 0 if m[i - 1] * m[i] <= 0 else 2 / (1 / m[i - 1] + 1 / m[i])
    t = np.linspace(xs[0], xs[-1], 200); k = np.clip(np.searchsorted(xs, t) - 1, 0, len(h) - 1); u = (t - xs[k]) / h[k]
    y = (2 * u ** 3 - 3 * u ** 2 + 1) * ys[k] + (u ** 3 - 2 * u ** 2 + u) * h[k] * d[k] + (-2 * u ** 3 + 3 * u ** 2) * ys[k + 1] + (u ** 3 - u ** 2) * h[k] * d[k + 1]
    return np.interp(x, t, y).astype(np.float32)
def loft(p, z, rx, ry, cy, sq=2.0):
    """A body of stacked rounded sections: half width, half depth and centre given at a few heights."""
    a, b, c = curve(z, rx, p[2]), curve(z, ry, p[2]), curve(z, cy, p[2]); n = (np.abs(p[0] / a) ** sq + np.abs((p[1] - c) / b) ** sq) ** (1 / sq)
    return np.maximum((n - 1) * np.minimum(a, b), np.maximum(z[0] - p[2], p[2] - z[-1]))
def wob(p, f, seed, n=5):
    g = np.random.default_rng(seed); o = 0
    for _ in range(n):
        d = g.normal(size=3); d /= np.linalg.norm(d); e = g.normal(size=3); e /= np.linalg.norm(e)
        o = o + np.sin((d[0] * p[0] + d[1] * p[1] + d[2] * p[2]) * f + g.random() * 6.28 + 1.6 * np.sin((e[0] * p[0] + e[1] * p[1] + e[2] * p[2]) * f * .6 + g.random() * 6.28))
    return (o / n).astype(np.float32)
def creases(p, axis, at, spread, f, amp, seed):
    """Cloth bunching round a joint: rings that wander and fade away from it."""
    t = p[axis] - at; s = np.sin(t * f + 5.5 * wob(p, 15, seed) + 1.5 * wob(p, 34, seed + 50)); return amp * np.exp(-(t / spread) ** 2) * (np.abs(s) ** .7 * np.sign(s))

def mesh(name, fn, lo, hi, zone, h=.004, mirror=False, smooth=0):
    lo, hi = V(*lo), V(*hi); n = np.ceil((hi - lo) / h).astype(int) + 1
    ax = [lo[i] + np.arange(n[i], dtype=np.float32) * h for i in range(3)]; p = np.meshgrid(*ax, indexing='ij'); d = np.clip(fn(p), -4 * h, 4 * h).astype(np.float32)
    for i in range(3): s = [slice(None)] * 3; s[i] = 0; d[tuple(s)] = 4 * h; s[i] = -1; d[tuple(s)] = 4 * h
    g = vdb.FloatGrid(4 * h); g.copyFromArray(d); pts, quads = g.convertToQuads(0.0); pts = pts * h + lo
    if not len(quads): print('EMPTY', name); return []
    out = []
    for s in ((1, -1) if mirror else (1,)):
        me = bpy.data.meshes.new(name); q = pts * V(s, 1, 1); f = quads if s < 0 else quads[:, ::-1]; me.from_pydata(q.tolist(), [], f.tolist()); me.materials.append(paint(zone)); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.update()
        o = bpy.data.objects.new(name + ('' if not mirror else '.L' if s > 0 else '.R'), me); bpy.context.collection.objects.link(o); o['part'] = name; o['side'] = s
        if sum(f_.normal.dot(f_.center - __import__('mathutils').Vector((q.min(0) + q.max(0)) / 2)) for f_ in list(me.polygons)[::max(1, len(me.polygons) // 400)]) < 0: me.flip_normals()
        out.append(o)
    return out
def paint(zone):
    m = bpy.data.materials.get(zone)
    if not m:
        m = bpy.data.materials.new(zone); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*SHOW[zone], 1); m.diffuse_color = (*SHOW[zone], 1)
        b.inputs['Roughness'].default_value = {'metal': .35, 'glass': .08, 'white': .2, 'iris': .15, 'dark': .2, 'skin': .5, 'lip': .4, 'hair': .5, 'boot': .55, 'leather': .55}.get(zone, .85); b.inputs['Metallic'].default_value = {'metal': 1}.get(zone, 0)
    return m
