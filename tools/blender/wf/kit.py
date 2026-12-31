"""Windfall's building kit, props, ferry and tools. Blender -b --factory-startup -P tools/blender/wf/kit.py -- <outDir>
No textures of its own: vertex colour RGB is a tint, alpha picks the painted surface (layer / 32); pure white takes the colour of the copy, and the game projects it. Front is -y, z is up."""
import bpy, sys, os, math, bmesh
from mathutils import Vector, Matrix
out = sys.argv[sys.argv.index('--') + 1]; os.makedirs(out, exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True)
L = dict(planks=0, brick=1, copper=2, plaster=3, tiles=4, stone=5, setts=6, grass=7, straw=8, dirt=9, rock=10, sand=11, snow=12, bark=13, rubble=14, slate=15, boards=16, paper=17, panel=18, parquet=19, checker=20, thatch=21, plate=22, weave=23, joinery=24, limewash=25, pressed=26, stripe=27, flags=28, steel=29, glass=30, glow=31)
def lin(h): return [((c / 255) / 12.92 if c / 255 <= .04045 else ((c / 255 + .055) / 1.055) ** 2.4) for c in ((h >> 16) & 255, (h >> 8) & 255, h & 255)]
CUR = []
def add(bm, col, layer, m=None, bevel=0.0, smooth=False):
    if bevel: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > .6], offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    if m is not None: bm.transform(m)
    if m is not None and m.determinant() < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    me = bpy.data.meshes.new('p'); bm.to_mesh(me); bm.free(); c = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); v = (*lin(col), (L[layer] + .5) / 32)
    for d in c.data: d.color = v
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=1.05 if smooth else .62); o = bpy.data.objects.new('p', me); bpy.context.collection.objects.link(o); CUR.append(o)
def T(x=0, y=0, z=0, rx=0, ry=0, rz=0): return Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
def box(x, y, z, sx, sy, sz, col, layer='planks', b=.012, rx=0, ry=0, rz=0, taper=1.0):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: k = taper if v.co.z > 0 else 1; v.co = Vector((v.co.x * sx * k, v.co.y * sy * k, v.co.z * sz))
    add(bm, col, layer, T(x, y, z, rx, ry, rz), min(b, sx * .3, sy * .3, sz * .3))
def lathe(prof, col, layer='copper', n=14, m=None, arc=2 * math.pi, smooth=True):
    bm = bmesh.new(); full = abs(arc - 2 * math.pi) < 1e-4; k = n if full else n + 1
    rings = [[bm.verts.new((r * math.cos(arc * i / n), r * math.sin(arc * i / n), z)) for i in range(k)] if r > 1e-5 else [bm.verts.new((0, 0, z))] for r, z in prof]
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % k
            if len(a) > 1 and len(b) > 1: bm.faces.new((a[i], a[j], b[j], b[i]))
            elif len(a) > 1: bm.faces.new((a[i], a[j], b[0]))
            elif len(b) > 1: bm.faces.new((a[0], b[j], b[i]))
    add(bm, col, layer, m, 0, smooth)
def tube(pts, r, col, layer='copper', n=7):
    bm = bmesh.new(); pts = [Vector(p) for p in pts]; prev = None
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized(); a = d.cross(Vector((.31, .87, .39))).normalized(); b = d.cross(a); rr = r[i] if isinstance(r, (list, tuple)) else r; ring = [bm.verts.new(p + (a * math.cos(2 * math.pi * k / n) + b * math.sin(2 * math.pi * k / n)) * rr) for k in range(n)]
        if prev: [bm.faces.new((prev[k], prev[(k + 1) % n], ring[(k + 1) % n], ring[k])) for k in range(n)]
        else: bm.faces.new(ring[::-1])
        prev = ring
    bm.faces.new(prev); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); add(bm, col, layer, None, 0, True)
def sheet(rows, col, layer='plaster', th=.02, stripe=None):
    """Cloth or hull: a grid of points given thickness; `stripe` alternates a second colour by column."""
    n = len(rows[0])
    for want, c in ((0, col), (1, stripe)) if stripe is not None else ((None, col),):
        bm = bmesh.new(); vs = [[bm.verts.new(p) for p in r] for r in rows]
        for a, b in zip(vs, vs[1:]):
            for i in range(n - 1):
                if want is None or i % 2 == want: bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=th); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); add(bm, c, layer, None, 0, True)
ALL = {}
def done(name, far=0):
    global CUR
    bpy.ops.object.select_all(action='DESELECT')
    for o in CUR: o.select_set(True)
    bpy.context.view_layer.objects.active = CUR[0]
    if len(CUR) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name + '-0'; bpy.ops.object.transform_apply(); ALL[name] = [o]; CUR = []
    if far:
        c = o.copy(); c.data = o.data.copy(); c.name = c.data.name = name + '-1'; bpy.context.collection.objects.link(c); m = c.modifiers.new('d', 'DECIMATE'); m.ratio = far; bpy.context.view_layer.objects.active = c; c.select_set(True); bpy.ops.object.modifier_apply(modifier='d'); c.data.validate(); ALL[name].append(c)
def low(name):
    """A hand-made simple version for far away."""
    global CUR
    bpy.ops.object.select_all(action='DESELECT')
    for o in CUR: o.select_set(True)
    bpy.context.view_layer.objects.active = CUR[0]
    if len(CUR) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = o.data.name = name + '-1'; bpy.ops.object.transform_apply(); ALL[name].append(o); CUR = []
WOOD, DARK, CREAM, TEAL, RED, IRON, COP, STONE, GOLD = 0xb98a5a, 0x5d4230, 0xf0e2c2, 0x2f7f86, 0xc4513a, 0x3a3634, 0xc9824e, 0xc9bda6, 0xe8a53a
S = 3.2
# ---- openings. A window hole is 2.2 x 1.4 from z 1.0; a door hole 1.8 x 2.4 from the floor.
def casing(w, z0, z1, col, layer='planks', b=.012):
    for s in (-1, 1): box(s * (w / 2 + .05), 0, (z0 + z1) / 2, .16, .36, z1 - z0 + .06, col, layer, b=b)
    box(0, 0, z1 + .09, w + .42, .42, .18, col, layer, b=b); box(0, 0, z1 + .21, w + .54, .50, .07, col, layer, b=b)
def window():
    casing(2.2, 1.0, 2.4, CREAM); box(0, -.04, .95, 2.56, .50, .10, CREAM)
    for s in (-1, 1):
        box(s * .85, -.16, .83, .10, .14, .16, CREAM)
        a = s * .42; m = 1.12
        for k in (-1, 1): box(s * (1.18 + .50 * math.cos(a)) + k * .46 * math.cos(a), -.20 - .50 * abs(math.sin(a)) + k * s * .46 * -math.sin(a), 1.70, .08, .05, 1.38, TEAL, rz=-a)
        for i in range(7): box(s * (1.18 + .50 * math.cos(a)), -.20 - .50 * abs(math.sin(a)), 1.10 + i * .20, .90, .035, .15, TEAL, rx=.35, rz=-a, b=.006)
window(); done('window'); casing(2.2, 1.0, 2.4, CREAM, b=0); box(0, -.04, .95, 2.56, .50, .10, CREAM, b=0); [box(s * 1.62, -.30, 1.70, .92, .07, 1.38, TEAL, b=0) for s in (-1, 1)]; low('window')
def townwindow():
    casing(2.2, 1.0, 2.4, STONE, 'stone'); box(0, -.10, .94, 2.70, .62, .13, STONE, 'stone'); box(0, -.10, 2.56, .30, .34, .40, STONE, 'stone', taper=1.25)
    for s in (-1, 1): box(s * 1.0, -.16, .80, .16, .30, .20, STONE, 'stone')
    for i in range(9): tube([(-1.1 + i * .275, -.36, 1.0), (-1.1 + i * .275, -.36, 1.30)], .012, IRON, n=4)
    box(0, -.36, 1.31, 2.3, .04, .03, IRON, 'copper', b=.005)
townwindow(); done('townwindow'); casing(2.2, 1.0, 2.4, STONE, 'stone', b=0); box(0, -.10, .94, 2.70, .62, .13, STONE, 'stone', b=0); box(0, -.36, 1.16, 2.3, .03, .26, IRON, 'copper', b=0); low('townwindow')
def door():
    casing(1.8, 0, 2.4, CREAM); box(0, -.45, .04, 2.3, .80, .16, STONE, 'stone'); box(0, -.95, -.04, 2.7, .50, .16, STONE, 'stone')
    a = 1.75; x, y = -.84 + .43 * math.cos(a), .16 + .43 * math.sin(a); box(x, y, 1.19, .86, .06, 2.34, RED, rz=a)
    for z in (.62, 1.72): box(x + .04 * math.sin(a), y - .04 * math.cos(a), z, .60, .03, .80, 0xd9694c, rz=a)
door(); done('door'); casing(1.8, 0, 2.4, CREAM, b=0); low('door')
def towndoor():
    for s in (-1, 1): box(s * 1.06, -.06, 1.2, .32, .46, 2.4, STONE, 'stone'); box(s * 1.06, -.08, .16, .40, .56, .32, STONE, 'stone')
    box(0, -.06, 2.52, 2.56, .50, .26, STONE, 'stone'); box(0, -.12, 2.70, 2.76, .66, .12, STONE, 'stone'); box(0, -.40, .03, 2.8, .8, .14, STONE, 'stone')
towndoor(); done('towndoor'); [box(s * 1.06, -.06, 1.2, .32, .46, 2.4, STONE, 'stone', b=0) for s in (-1, 1)]; box(0, -.10, 2.6, 2.7, .6, .34, STONE, 'stone', b=0); low('towndoor')
box(0, 0, S / 2, .52, .52, S + .02, STONE, 'stone', b=.03); [box(0, 0, .30 + i * .64, .60, .60, .34, STONE, 'stone', b=.03) for i in range(5)]; done('quoin', .5)
box(0, 0, S / 2, .26, .26, S, DARK, b=.02); done('post')
for (y, z, d, h) in ((-.05, .06, .30, .12), (-.12, .19, .46, .14), (-.20, .32, .62, .12)): box(0, y, z, 1.0, d, h, CREAM, 'stone', b=.0)
for i in range(2): box(-.25 + i * .5, -.10, .12, .16, .34, .22, CREAM, 'stone', b=.015)
done('cornice', 0)
def awning():
    rows = []
    for j in range(5): t = j / 4; rows.append([(-1.9 + i * .3167, -1.45 * t, .78 - .62 * t - .10 * math.sin(math.pi * t)) for i in range(13)])
    rows.append([(-1.9 + i * .3167, -1.46, .16 - (.26 if i % 2 else .14)) for i in range(13)]); sheet(rows, RED, 'plaster', .03, CREAM)
    for s in (-1, 1): tube([(s * 1.84, 0, .10), (s * 1.84, -1.42, .14)], .022, IRON); tube([(s * 1.84, -.02, .74), (s * 1.84, -1.40, .16)], .018, IRON)
awning(); done('awning', .5)
def lantern(m):
    lathe([(0, .30), (.05, .28), (.055, .24), (.15, .17), (.155, .15), (.11, .14)], IRON, n=8, m=m); lathe([(.10, .14), (.115, .0), (.075, -.14), (0, -.15)], 0xffd9a0, 'glow', n=8, m=m); lathe([(.08, -.13), (.09, -.16), (.03, -.20), (0, -.22)], IRON, n=8, m=m)
tube([(0, 0, .25), (0, -.18, .46), (0, -.36, .44), (0, -.42, .33)], .020, IRON); box(0, -.02, .20, .14, .05, .34, IRON, 'copper'); lantern(T(0, -.42, .02)); done('walllamp', .5)
lathe([(.20, 0), (.20, .10), (.12, .22), (.085, .50), (.065, .60), (.055, 3.0), (.10, 3.06), (.05, 3.14), (.05, 3.5)], 0x2d5055, n=10); [tube([(0, 0, 3.1), (s * .24, 0, 3.42), (s * .50, 0, 3.44), (s * .55, 0, 3.32)], .028, 0x2d5055) for s in (-1, 1)]; [lantern(T(s * .55, 0, 3.02)) for s in (-1, 1)]; done('streetlamp', .5)
def barrel(x=0, y=0, z=0, m=None):
    M_ = (m or Matrix()) @ T(x, y, z); lathe([(0, .05), (.27, .05), (.28, 0), (.34, .24), (.36, .46), (.34, .68), (.28, .92), (.26, .88), (0, .88)], WOOD, 'planks', 14, M_)
    for z_, r in ((.10, .315), (.30, .356), (.62, .356), (.82, .315)): lathe([(r - .01, z_ - .035), (r + .012, z_ - .03), (r + .012, z_ + .03), (r - .01, z_ + .035)], IRON, n=14, m=M_)
barrel(-.34, .1); barrel(.36, .16); barrel(0, -.40, .37, T(0, 0, 0, 0, 0, .3) @ T(0, -.34, 0, math.pi / 2)); done('barrels', .4)
def crate(col):
    box(0, 0, .60, 1.10, 1.10, 1.10, col)
    for x in (-1, 1):
        for y in (-1, 1): box(x * .54, y * .54, .60, .14, .14, 1.20, DARK, b=.016)
    for z in (.07, 1.13):
        for s in (-1, 1): box(0, s * .55, z, .96, .10, .14, DARK); box(s * .55, 0, z, .10, .96, .14, DARK)
    for s in (-1, 1): box(0, s * .555, .60, 1.28, .06, .13, DARK, ry=.72 * s); box(s * .555, 0, .60, .06, 1.28, .13, DARK, rx=.72 * s)
crate(WOOD); done('crate', .5)
box(0, 0, .60, 1.12, 1.12, 1.16, COP, 'copper', b=.05)
for x in (-1, 1):
    for y in (-1, 1): box(x * .53, y * .53, .60, .15, .15, 1.20, TEAL, 'plaster', b=.02)
[box(0, 0, z, 1.17, 1.17, .07, TEAL, 'plaster') for z in (.30, .90)]; done('coppercrate', .5)
lathe([(0, 2.62), (.10, 2.60), (1.06, 2.12), (1.10, 2.08), (1.0, 2.06)], COP, n=18); lathe([(0, .72), (.98, .72), (1.0, .76), (1.0, 2.08), (.98, 2.1)], WOOD, 'planks', 18); lathe([(.97, 1.98), (0, 1.98)][::-1], 0x2f5a60, 'copper', 14); [lathe([(1.0, z - .03), (1.025, z), (1.0, z + .03)], IRON, n=18) for z in (.90, 1.25, 1.60, 1.95)]
for i in range(4): a = math.pi / 4 + i * math.pi / 2; tube([(.80 * math.cos(a), .80 * math.sin(a), .74), (.94 * math.cos(a), .94 * math.sin(a), 0)], .05, IRON); b_ = a + math.pi / 2; tube([(.90 * math.cos(a), .90 * math.sin(a), .1), (.82 * math.cos(b_), .82 * math.sin(b_), .68)], .02, IRON)
done('tank', .45)
box(0, 0, .55, .62, .62, 1.7, 0xb8674c, 'brick', b=.02); box(0, 0, 1.44, .80, .80, .14, STONE, 'stone', b=.02); [lathe([(.12, 1.5), (.14, 1.52), (.11, 1.84), (.13, 1.88), (.09, 1.88), (.09, 1.52)], 0xb8674c, 'plaster', 9, T(s * .16)) for s in (-1, 1)]; done('chimney', .5)
lathe([(.92, 0), (.92, .02), (.92, 1.18), (.92, 1.2)], 0xe6c06a, 'straw', 20, T(0, 0, .92, math.pi / 2) @ T(0, 0, -.6)); [lathe([(0, z), (.90, z), (.92, z + .01)][::(1 if z else -1)], 0xd9ad55, 'straw', 20, T(0, 0, .92, math.pi / 2) @ T(0, 0, -.6)) for z in (0, 1.2)]; [lathe([(.925, z - .015), (.935, z), (.925, z + .015)], RED, 'plaster', 20, T(0, 0, .92, math.pi / 2) @ T(0, 0, -.6)) for z in (.35, .85)]; done('bale', .5)
[box(0, y, .46, 1.7, .13, .05, WOOD) for y in (-.16, 0, .16)]; [box(0, .24 + i * .035, .66 + i * .17, 1.7, .05, .13, WOOD, rx=-.2) for i in range(2)]
for s in (-1, 1): tube([(s * .72, -.22, 0), (s * .72, -.20, .43), (s * .72, .18, .43), (s * .72, .30, .92)], .025, IRON); tube([(s * .72, .22, 0), (s * .72, .18, .43)], .025, IRON)
done('bench', .5)
def stall():
    for x in (-1.2, 1.2):
        for y in (-.7, .7): box(x, y, 1.15 if y < 0 else 1.3, .10, .10, 2.3 if y < 0 else 2.6, DARK)
    box(0, -.55, .85, 2.6, .85, .07, WOOD); box(0, -.94, .50, 2.5, .05, .62, TEAL); [box(-.85 + i * .57, -.60, .98, .48, .55, .20, [WOOD, 0xd9b26a, WOOD, 0xd9b26a][i]) for i in range(4)]
    for i in range(4):
        for k in range(6): lathe([(0, -.06), (.055, -.03), (.06, .01), (.03, .05), (0, .055)], [0xd2553b, 0xe8a53a, 0x7f9a45, 0xb0493a][i], 'plaster', 6, T(-1.0 + i * .57 + (k % 3) * .14, -.72 + (k // 3) * .20, 1.11))
    sheet([[(-1.45 + i * .29, .85 - 1.95 * t, 2.62 - .42 * t - .12 * math.sin(math.pi * t)) for i in range(11)] for t in (0, .25, .5, .75, 1)] + [[(-1.45 + i * .29, -1.11, 2.18 - (.22 if i % 2 else .12)) for i in range(11)]], TEAL, 'plaster', .03, CREAM)
stall(); done('stall', .4)
def skiff():
    prof = [(-2.3, .12, .75), (-1.6, .56, .62), (-.6, .80, .54), (.6, .82, .52), (1.6, .72, .54), (2.1, .62, .58)]
    sheet([[(w * math.sin(a), y, h * (1 - math.cos(a) * 1.0) + .02 if abs(a) < 1.57 else h) for a in (-1.57, -1.15, -.75, -.35, 0, .35, .75, 1.15, 1.57)] for y, w, h in prof], TEAL, 'planks', .05); [box(0, y, .40, 1.3, .24, .05, WOOD) for y in (-.7, .5, 1.5)]; [tube([(s * .30, -1.2, .52), (s * .42, 1.6, .62)], .026, WOOD, 'planks') for s in (-1, 1)]
    for s in (-1, 1): tube([(s * w, y, h + .02) for y, w, h in prof], .035, CREAM, 'planks', 5)
skiff(); done('skiff', .5)
def tent():
    rows = [[(-1.5 + 3 * i / 8, (-1 if t < .5 else 1) * (abs(.5 - t) * 2) * 1.6, 1.9 * (1 - (abs(.5 - t) * 2) ** 1.15) - .10 * math.sin(i / 8 * math.pi)) for i in range(9)] for t in (0, .15, .3, .42, .5, .58, .7, .85, 1)]; sheet(rows, 0xd9b98a, 'plaster', .03); [tube([(x, 0, 0), (x, 0, 2.05)], .035, DARK, 'planks') for x in (-1.45, 1.45)]; tube([(-1.6, 0, 1.9), (1.6, 0, 1.9)], .03, DARK, 'planks'); box(0, .7, .12, 1.9, .7, .22, TEAL, 'plaster', b=.06); [box(s * 1.2, -1.0, .2, .5, .4, .4, WOOD) for s in (1,)]
tent(); done('tent', .5)
box(0, 0, .16, 1.3, .30, .32, 0xb8674c, 'plaster', b=.03); g = __import__('random').Random(4)
for i in range(26): x, y = -.58 + g.random() * 1.16, -.10 + g.random() * .2; h = .40 + g.random() * .22; tube([(x, y, .3), (x + g.random() * .1 - .05, y - .04, h)], .012, 0x6f8f45, 'plaster', 3); lathe([(0, -.03), (.05, 0), (0, .035)], [0xe8a53a, 0xd2553b, 0xf0e2c2][i % 3], 'plaster', 5, T(x, y - .04, h))
done('flowers', .4)
box(0, 0, .02, .08, .08, .04, IRON, 'copper'); tube([(0, 0, 0), (0, 0, 2.2), (.02, 0, 2.6)], [.03, .025, .01], IRON); [tube([(-w, 0, z), (w, 0, z)], .014, IRON, n=4) for w, z in ((.5, 1.5), (.36, 1.8), (.22, 2.1))]; lathe([(0, 2.6), (.22, 2.72), (.24, 2.80)], COP, n=10, m=T(-.3, 0, -.7, 0, -.6)); done('mast', .5)
box(0, 0, .76, 1.5, .90, .07, WOOD, b=.015); [box(x * .64, y * .36, .37, .09, .09, .74, DARK, taper=1.2) for x in (-1, 1) for y in (-1, 1)]; box(0, 0, .64, 1.3, .70, .10, DARK); lathe([(0, .80), (.08, .80), (.10, .84), (.09, .96), (.06, 1.02), (.07, 1.04)], TEAL, 'plaster', 10, T(-.35, .1)); box(.25, -.05, .83, .30, .22, .05, RED, 'plaster', rz=.3); done('table', .5)
[box(s * .62, 0, .95, .06, .40, 1.9, DARK) for s in (-1, 1)]; [box(0, 0, z, 1.22, .40, .045, WOOD) for z in (.10, .55, 1.0, 1.45, 1.88)]; g = __import__('random').Random(8)
for z in (.12, .57, 1.02, 1.47):
    x = -.52
    while x < .5: w = .05 + g.random() * .09; h = .20 + g.random() * .14; box(x + w / 2, -.02, z + h / 2 + .01, w * .9, .24, h, [RED, TEAL, GOLD, CREAM, 0x5b6b4a, 0x8a5a6b][g.randrange(6)], 'plaster', b=.006); x += w + (.0 if g.random() < .8 else .16)
done('shelf', .3)
box(0, 0, .26, 1.05, 1.95, .16, DARK, b=.02); [box(x * .48, y * .92, .28 if y < 0 else .42, .09, .09, .56 if y < 0 else .84, DARK) for x in (-1, 1) for y in (-1, 1)]; box(0, .94, .62, 1.0, .06, .36, WOOD); box(0, -.02, .42, .98, 1.84, .20, CREAM, 'plaster', b=.05); box(0, -.26, .48, 1.06, 1.36, .16, TEAL, 'plaster', b=.05); box(0, .68, .56, .66, .34, .14, CREAM, 'plaster', b=.05); done('bed', .5)
def wheel(x, y, z, r, w): lathe([(r - .07, -w), (r, -w), (r, w), (r - .07, w), (r - .07, -w)], IRON, 'plaster', 16, T(x, y, z, 0, math.pi / 2)); lathe([(0, -w * 1.5), (.06, -w * 1.4), (.06, w * 1.4), (0, w * 1.5)], COP, n=8, m=T(x, y, z, 0, math.pi / 2)); [tube([(x, y, z), (x, y + (r - .05) * math.cos(a), z + (r - .05) * math.sin(a))], .012, COP, n=3) for a in [i * math.pi / 4 for i in range(8)]]
wheel(-.58, -.55, .36, .36, .035); wheel(.58, -.55, .36, .36, .035); wheel(0, .95, .36, .36, .035); box(0, -.55, .62, .98, 1.1, .42, RED, b=.03); box(0, -.55, .84, 1.04, 1.16, .05, CREAM, b=.01); [box(-.24 + i * .48, -.6, 1.0, .40, .62, .30, [WOOD, TEAL][i], b=.02) for i in range(2)]; tube([(0, .0, .45), (0, .45, .50), (0, .95, .36)], .030, IRON); tube([(0, .45, .50), (0, .52, .86)], .024, IRON); box(0, .54, .90, .24, .30, .08, DARK, 'plaster', b=.03); tube([(-.30, .12, 1.10), (0, .06, 1.02), (.30, .12, 1.10)], .016, IRON); tube([(0, .02, .5), (0, .06, 1.02)], .024, IRON); done('trike', .45)
# ---- landmarks, one for each district's skyline
lathe([(1.5, 0), (1.5, .6), (1.32, .7), (1.05, 9), (.86, 17.2), (1.06, 17.4), (1.10, 18.0), (.92, 18.1), (.74, 17.6)], 0xb8674c, 'brick', 18); [lathe([(r - .02, z - .08), (r + .05, z - .06), (r + .05, z + .06), (r - .02, z + .08)], IRON, n=18) for z, r in ((3, 1.27), (6.5, 1.15), (10, 1.02), (13.5, .94))]; [tube([(-.18, -1.5 + z * .037, z), (.18, -1.5 + z * .037, z)], .02, IRON, n=4) for z in [i * .45 + .5 for i in range(36)]]; done('stack', .4)
lathe([(1.7, 0), (1.7, .3), (1.6, .35), (1.6, 6.6), (1.66, 6.7), (1.3, 7.5), (.4, 8.1), (.34, 8.5), (0, 8.55)], 0x9fb0ae, 'copper', 20); [lathe([(1.6, z - .06), (1.66, z), (1.6, z + .06)], TEAL, 'plaster', 20) for z in (1.4, 2.8, 4.2, 5.6)]; [tube([(math.cos(a) * 1.62, math.sin(a) * 1.62, 0), (math.cos(a) * 1.62, math.sin(a) * 1.62, 6.6)], .05, IRON, n=4) for a in [i * math.pi / 3 for i in range(6)]]; done('silo', .4)
def crane():
    for x in (-1.3, 1.3):
        for y in (-1.3, 1.3): tube([(x, y, 0), (x * .55, y * .55, 7)], .11, TEAL, 'plaster', 6)
    for z in (1.6, 3.4, 5.2):
        w = 1.3 - z * .0835
        for a, b in (((-w, -w), (w, -w)), ((w, -w), (w, w)), ((w, w), (-w, w)), ((-w, w), (-w, -w))): tube([(*a, z), (*b, z)], .05, TEAL, 'plaster', 4); k = 1.3 - (z + 1.7) * .0835; tube([(*a, z), (b[0] * k / w, b[1] * k / w, z + 1.7)], .035, TEAL, 'plaster', 4)
    box(0, .3, 7.5, 1.9, 2.4, 1.1, RED, b=.06); box(0, .3, 8.15, 2.2, 2.7, .14, IRON, 'copper'); box(0, -.96, 7.6, 1.3, .06, .6, 0xffd9a0, 'glow'); box(0, 2.1, 7.4, 1.5, 1.2, .9, IRON, 'copper')
    for x in (-.35, .35): tube([(x, -.6, 7.4), (x, -4, 10.6), (x * .3, -7.4, 13.4)], .07, TEAL, 'plaster', 5); tube([(x, .8, 8.2), (x * .3, -7.4, 13.4)], .025, IRON, n=4)
    for i in range(9): t = i / 8; tube([(-.35 * (1 - t * .7), -.6 - 6.8 * t, 7.4 + 6 * t), (.35 * (1 - t * .7), -1.1 - 6.6 * t, 7.85 + 5.7 * t)], .03, TEAL, 'plaster', 4)
    tube([(0, -7.4, 13.3), (0, -7.4, 6.2)], .03, IRON, n=4); tube([(0, -7.4, 6.2), (0, -7.2, 5.9), (0, -7.4, 5.65), (0, -7.6, 5.85)], .06, IRON, n=5); box(0, -7.4, 5.0, 1.2, 1.2, .9, WOOD)
crane(); done('crane', .4)
def mill():
    lathe([(2.5, 0), (2.5, .5), (2.35, .55), (1.55, 7.6), (1.75, 7.8), (1.75, 8.0)], CREAM, 'plaster', 16); lathe([(1.85, 8.0), (1.6, 8.9), (.8, 9.8), (0, 10.1)], RED, 'tiles', 16); box(0, -2.42, 1.15, 1.1, .2, 2.2, TEAL); [box(0, -2.35 + z * .118, z, .8, .3, .9, DARK) for z in (3.4, 5.8)]
    tube([(0, -1.3, 8.6), (0, -2.4, 8.7)], .16, DARK, 'planks')
def sails():
    for k in range(4):
        a = k * math.pi / 2 + .45; d = Vector((math.cos(a), 0, math.sin(a))); s_ = Vector((-d.z, 0, d.x)); o_ = Vector((0, 0, 0)); tube([o_, o_ + d * 5.2], .07, DARK, 'planks', 5); sheet([[o_ + d * (1.0 + 4.1 * j / 5) + s_ * (.10 + .95 * i / 3) + Vector((0, .05 * i, 0)) for i in range(4)] for j in range(6)], CREAM, 'plaster', .03); [tube([o_ + d * (1.0 + 4.1 * j / 5), o_ + d * (1.0 + 4.1 * j / 5) + s_ * 1.1 + Vector((0, .15, 0))], .025, DARK, 'planks', 4) for j in range(6)]
mill(); done('mill', .4); sails(); done('sails', .4)
def beacon():
    for i in range(7): r0, r1 = 2.6 - i * .18, 2.6 - (i + 1) * .18; lathe([(r0, i * 2), (r1, i * 2 + 2)], RED if i % 2 else CREAM, 'plaster', 18, None, 2 * math.pi)
    lathe([(1.34, 14), (2.0, 14.1), (2.0, 14.35), (1.3, 14.4)], IRON, n=18); lathe([(1.9, 15.2), (1.95, 15.25), (1.9, 15.3)], IRON, n=18); [tube([(math.cos(a) * 1.92, math.sin(a) * 1.92, 14.3), (math.cos(a) * 1.92, math.sin(a) * 1.92, 15.25)], .03, IRON, n=4) for a in [i * math.pi / 6 for i in range(12)]]
    lathe([(1.0, 14.4), (1.0, 16.2)], 0xffe0a6, 'glow', 10); [tube([(math.cos(a) * 1.05, math.sin(a) * 1.05, 14.4), (math.cos(a) * 1.05, math.sin(a) * 1.05, 16.2)], .05, IRON, n=4) for a in [i * math.pi / 5 for i in range(10)]]; lathe([(1.35, 16.2), (1.2, 16.6), (.5, 17.3), (.12, 17.5), (.10, 18.2), (0, 18.3)], COP, n=18); box(0, -2.62, 1.1, 1.1, .16, 2.1, TEAL); [box(0, -2.5 + z * .09, z, .6, .2, .8, DARK) for z in (5, 9)]
beacon(); done('beacon', .4)
# ---- the fair, the pit and the wayside
def bigwheel():
    H = 10.4
    for y in (-.75, .75):
        for s in (-1, 1): tube([(s * 4.3, y * 2.1, 0), (s * .25, y * 1.25, H)], [.20, .13], CREAM, 'planks', 6); box(s * 4.3, y * 2.1, .2, .9, .9, .4, STONE, 'stone', b=.04)
        tube([(-2.9, y * 1.8, 3.6), (2.9, y * 1.8, 3.6)], .09, CREAM, 'planks', 5)
    lathe([(.30, -1.25), (.30, 1.25)], GOLD, 'plaster', 10, T(0, 0, H, math.pi / 2))
    box(0, -3.0, .22, 5.4, 2.4, .44, WOOD, b=.03); box(2.0, -3.3, 1.35, 1.3, 1.2, 1.9, TEAL, b=.04); box(2.0, -3.3, 2.38, 1.7, 1.6, .16, RED, b=.03)
def wheelring():
    R = 8.6
    for y in (-.75, .75):
        for r, w, c in ((R, .10, RED), (R - 1.5, .06, CREAM)): tube([(math.cos(a) * r, y, math.sin(a) * r) for a in [i * math.pi / 18 for i in range(37)]], w, c, 'planks', 5)
        for i in range(12):
            a = i * math.pi / 6; tube([(0, y, 0), (math.cos(a) * R, y, math.sin(a) * R)], .045, CREAM, 'planks', 4)
            for k in (0, 1): b = a + k * math.pi / 12; lathe([(0, -.11), (.10, -.05), (.10, .05), (0, .11)], 0xffd27a, 'glow', 6, T(math.cos(b) * R, y * 1.16, math.sin(b) * R))
    lathe([(.42, -1.05), (.42, 1.05)], GOLD, 'plaster', 10, T(0, 0, 0, math.pi / 2))
    for i in range(12): a = i * math.pi / 6; tube([(math.cos(a) * R, -.8, math.sin(a) * R), (math.cos(a) * R, .8, math.sin(a) * R)], .05, IRON, n=5)
def cabin():
    lathe([(.20, -1.75), (.72, -1.55), (.80, -1.05), (.74, -1.0), (.62, -1.45)], RED, 'planks', 9); lathe([(.95, -.35), (.55, -.10), (0, .06)], CREAM, 'plaster', 9); [tube([(s * .62, 0, -1.05), (s * .62, 0, -.28)], .025, IRON, n=4) for s in (-1, 1)]
bigwheel(); done('bigwheel', .5); wheelring(); done('wheelring', .34); cabin(); done('cabin', .4)
def roundabout():
    lathe([(4.5, 0), (4.5, .34), (4.3, .40), (0, .40)], WOOD, 'planks', 20); lathe([(4.54, .10), (4.60, .12), (4.60, .28), (4.54, .30)], GOLD, 'plaster', 20); lathe([(1.05, .4), (1.05, 3.5)], CREAM, 'plaster', 12); lathe([(1.08, 1.0), (1.13, 1.05), (1.13, 2.7), (1.08, 2.75)], TEAL, 'plaster', 12)
    for k, (c, lo) in enumerate(((RED, 0), (CREAM, 1))):
        for i in range(lo, 16, 2): a0, a1 = i * math.pi / 8, (i + 1) * math.pi / 8; sheet([[(math.cos(a) * r, math.sin(a) * r, z) for a in (a0, (a0 + a1) / 2, a1)] for r, z in ((4.9, 3.5), (3.2, 4.25), (1.4, 5.1), (.12, 5.95))], c, 'plaster', .05)
    lathe([(4.95, 3.12), (5.0, 3.14), (5.0, 3.56), (4.95, 3.58)], GOLD, 'plaster', 20); lathe([(0, 5.9), (.16, 5.95), (.20, 6.2), (.05, 6.4), (.03, 7.1), (0, 7.1)], GOLD, 'plaster', 8); sheet([[(0, 0, 7.05), (0, 0, 6.7)], [(.5, .1, 7.0), (.5, .1, 6.7)], [(.95, -.05, 6.95), (.95, -.05, 6.82)]], RED, 'plaster', .02)
    for i in range(16): a = i * math.pi / 8; lathe([(0, -.10), (.09, 0), (0, .10)], 0xffd27a, 'glow', 6, T(math.cos(a) * 5.02, math.sin(a) * 5.02, 3.34))
    # The mounts are gulls, not horses.
    for i in range(8):
        a = i * math.pi / 4 + .2; r = 3.35; up = 1.35 + .28 * math.sin(i * 2.1); m = T(math.cos(a) * r, math.sin(a) * r, up, 0, 0, a); c = (CREAM, 0x9fc3c4, 0xe6b8a0, CREAM)[i % 4]; tube([(math.cos(a) * r, math.sin(a) * r, .4), (math.cos(a) * r, math.sin(a) * r, 3.6)], .035, GOLD, 'plaster', 6)
        lathe([(0, -.62), (.17, -.45), (.27, -.05), (.20, .32), (.11, .48), (0, .52)], c, 'plaster', 9, m @ T(0, 0, 0, -math.pi / 2)); lathe([(0, -.15), (.13, -.06), (.13, .06), (0, .15)], c, 'plaster', 8, m @ T(0, .52, .22)); lathe([(.05, 0), (0, .20)], GOLD, 'plaster', 5, m @ T(0, .64, .22, -math.pi / 2))
        for s in (-1, 1): sheet([[tuple(m @ Vector(p)) for p in row] for row in ([(s * .18, .18, .10), (s * .50, .10, .26), (s * .85, -.10, .20)], [(s * .18, -.20, .08), (s * .46, -.24, .22), (s * .80, -.34, .16)])], c, 'plaster', .03)
        box(0, 0, 0, .34, .34, .06, RED, 'plaster', b=.01) if False else None
roundabout(); done('roundabout', .36)
def bigtop():
    n = 16
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; am = (a0 + a1) / 2; c = 0xffffff if i % 2 else 0xf0e2c2
        sheet([[(math.cos(a) * r, math.sin(a) * r, z - (.16 if k == 1 and 0 < j < 4 else 0)) for k, a in enumerate((a0, am, a1))] for j, (r, z) in enumerate(((7.4, 3.0), (5.4, 4.0), (3.2, 5.2), (1.3, 6.6), (.10, 7.8)))], c, 'plaster', .05)
        sheet([[(math.cos(a) * 7.42, math.sin(a) * 7.42, z - (.12 if a == am and z < 2.9 else 0)) for a in (a0, am, a1)] for z in (3.02, 2.45)], c, 'plaster', .04)
        if i % 2: tube([(math.cos(a0) * 7.3, math.sin(a0) * 7.3, 0), (math.cos(a0) * 7.3, math.sin(a0) * 7.3, 3.05)], .07, DARK, 'planks', 6); tube([(math.cos(a0) * 7.3, math.sin(a0) * 7.3, 3.0), (math.cos(a0) * 9.2, math.sin(a0) * 9.2, .05)], .02, CREAM, 'planks', 4)
    tube([(0, 0, 7.6), (0, 0, 9.4)], .06, DARK, 'planks', 6); sheet([[(0, 0, 9.35), (0, 0, 8.75)], [(.7, .12, 9.3), (.7, .12, 8.8)], [(1.35, -.05, 9.2), (1.35, -.05, 9.0)]], 0xd2553b, 'plaster', .02); [box(math.cos(a) * 4.4, math.sin(a) * 4.4, .24, 1.7, .42, .10, WOOD, rz=a + math.pi / 2) for a in (.5, 1.3, 2.1, 3.6, 4.4, 5.2)]
bigtop(); done('bigtop', .45)
def headframe():
    H = 9.6
    for x in (-1, 1):
        for y in (-1, 1): tube([(x * 2.2, y * 2.2, 0), (x * 1.0, y * 1.0, H)], [.20, .15], DARK, 'planks', 6); box(x * 2.2, y * 2.2, .15, .7, .7, .3, STONE, 'stone', b=.03)
    for z in (2.4, 4.8, 7.2, H):
        w = 2.2 - 1.2 * z / H; [box(0, s * w, z, w * 2 + .3, .16, .20, DARK, b=.02) for s in (-1, 1)]; [box(s * w, 0, z, .16, w * 2 + .3, .20, DARK, b=.02) for s in (-1, 1)]
    for z0, z1 in ((0, 2.4), (2.4, 4.8), (4.8, 7.2)):
        a, b = 2.2 - 1.2 * z0 / H, 2.2 - 1.2 * z1 / H
        for s in (-1, 1): tube([(-a, s * a, z0), (b, s * b, z1)], .07, WOOD, 'planks', 4); tube([(s * a, a, z0), (s * b, -b, z1)], .07, WOOD, 'planks', 4)
    for s in (-.35, .35): lathe([(1.18, -.06), (1.32, -.10), (1.32, .10), (1.18, .06), (1.18, -.06)], IRON, 'copper', 18, T(s, 0, H + 1.35, 0, math.pi / 2)); [tube([(s, 0, H + 1.35), (s, math.cos(k * 1.047) * 1.2, H + 1.35 + math.sin(k * 1.047) * 1.2)], .04, IRON, n=4) for k in range(6)]
    tube([(-.8, 0, H + 1.35), (.8, 0, H + 1.35)], .10, COP); box(0, 0, H + .1, 2.4, 2.4, .16, WOOD, b=.02); [box(s * .8, 0, H + .75, .16, .5, 1.3, DARK, b=.02) for s in (-1, 1)]; box(0, 0, H + 3.0, 2.9, 3.0, .14, 0x8f5634, 'copper', b=.03); [tube([(x * 1.2, y * 1.2, H), (x * 1.2, y * 1.2, H + 3)], .06, DARK, 'planks', 4) for x in (-1, 1) for y in (-1, 1)]
    tube([(0, 1.3, H + 1.35), (0, 4.6, .3)], .03, IRON, n=4); tube([(0, 0, H + .1), (0, 0, 2.2)], .03, IRON, n=4); lathe([(.35, 0), (.62, .1), (.72, 1.1), (.66, 1.12), (.55, .3)], 0x8f5634, 'copper', 10, T(0, 0, 1.1))
headframe(); done('headframe', .4)
def logs():
    g = __import__('random').Random(8)
    for row, n in enumerate((4, 3, 2)):
        for i in range(n): r = .27 + g.random() * .05; y = (i - (n - 1) / 2) * .62; z = .30 + row * .52; L_ = 2.05 + g.random() * .12; lathe([(r, -L_), (r * 1.03, 0), (r * .97, L_)], 0x8a6a4c, 'bark', 10, T(0, y, z, 0, math.pi / 2)); [lathe([(0, e * L_), (r, e * L_)][::e], 0xdcb888, 'planks', 10, T(0, y, z, 0, math.pi / 2)) for e in (-1, 1)]
    [tube([(x, s * 1.12, 0), (x, s * 1.05, 1.5)], .06, DARK, 'planks', 5) for x in (-1.5, 1.5) for s in (-1, 1)]
logs(); done('logs', .5)
tube([(0, 0, -.2), (.03, 0, 1.4), (0, 0, 2.75)], [.075, .07, .055], DARK, 'planks', 7); lathe([(.09, 2.72), (0, 2.88)], TEAL, 'planks', 7)
for z, a, c in ((2.38, .25, CREAM), (2.02, 2.7, 0xe0b46a), (1.68, 1.35, CREAM)): box(math.cos(a) * .52, math.sin(a) * .52, z, 1.05, .055, .27, c, rz=a, b=.012); box(math.cos(a) * 1.05, math.sin(a) * 1.05, z, .20, .05, .20, c, rz=a, ry=.785, b=.01)
done('signpost', .5)
def cart():
    box(0, .1, .78, 1.15, 2.1, .09, WOOD); [box(s * .60, .1, 1.05, .06, 2.1, .46, 0x9a6b42, b=.01) for s in (-1, 1)]; [box(0, .1 + s * 1.04, 1.05, 1.15, .06, .46, 0x9a6b42, b=.01) for s in (-1, 1)]; [tube([(s * .34, -.9, .72), (s * .30, -2.3, .50)], .045, DARK, 'planks', 5) for s in (-1, 1)]
    for s in (-1, 1): lathe([(.48, -.045), (.57, -.05), (.57, .05), (.48, .045), (.48, -.045)], DARK, 'planks', 16, T(s * .74, .25, .57, 0, math.pi / 2)); [tube([(s * .74, .25, .57), (s * .74, .25 + math.cos(k * .785) * .5, .57 + math.sin(k * .785) * .5)], .025, WOOD, 'planks', 4) for k in range(8)]
    tube([(-.8, .25, .57), (.8, .25, .57)], .05, IRON); [lathe([(0, -.05), (.24, .02), (.27, .26), (.13, .40), (.09, .46)], 0xd9b98a, 'plaster', 9, T(x, y, .85, .1 * x)) for x, y in ((-.27, -.4), (.26, -.2), (-.2, .35), (.25, .6))]
cart(); done('cart', .45)
def stones():
    import random; g = random.Random(5); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=3, use_grid_fill=True)
    from mathutils import noise
    for v in bm.verts: k = 1 - .34 * (v.co.z + .5) ** 1.6; v.co = Vector((v.co.x * 1.35 * k, v.co.y * .92 * k, (v.co.z + .5) * 3.0 - .1)) + Vector(noise.noise_vector(v.co * 2.3)) * .16
    add(bm, 0xa9a59a, 'rock', None, 0, True)
stones(); done('stones', .4)
# a copper cap for the tallest towers: eight-sided, green with age
lathe([(.72, 0), (.74, .06), (.60, .26), (.34, .62), (.10, .92), (.05, 1.0), (.045, 1.22), (0, 1.26)], 0x6fa595, 'copper', 4, T(0, 0, 0, 0, 0, math.pi / 4), smooth=False); done('cap')
# ---- salvage trunk (chest) and its lid
box(0, 0, .30, 1.06, .62, .54, TEAL, b=.03); [box(s * .40, 0, .30, .13, .68, .58, COP, 'copper', b=.02) for s in (-1, 1)]; box(0, 0, .06, 1.12, .68, .10, DARK, b=.02); box(0, -.33, .50, .24, .06, .18, COP, 'copper'); [tube([(s * .55, -.12, .36), (s * .62, -.09, .30), (s * .62, .09, .30), (s * .55, .12, .36)], .020, IRON) for s in (-1, 1)]; [box(-.30 + .3 * k, 0, .53, .26, .44, .10, 0xffcf6a, 'glow', b=.02) for k in range(3)]; done('trunk')
lathe([(.32, -.53), (.33, -.52), (.33, .52), (.32, .53)], TEAL, 'planks', 9, T(0, 0, .57, 0, math.pi / 2) @ T(0, 0, 0, 0, 0, 0) @ Matrix.Rotation(math.pi / 2, 4, 'Z'), math.pi); [lathe([(0, z), (.33, z)][::(1 if z > 0 else -1)], TEAL, 'planks', 9, T(0, 0, .57, 0, math.pi / 2) @ Matrix.Rotation(math.pi / 2, 4, 'Z'), math.pi) for z in (-.53, .53)]; [lathe([(.33, z - .07), (.355, z - .065), (.355, z + .065), (.33, z + .07)], COP, 'copper', 9, T(0, 0, .57, 0, math.pi / 2) @ Matrix.Rotation(math.pi / 2, 4, 'Z'), math.pi) for z in (-.40, .40)]; done('trunklid')
# ---- the ferry: a paddle steamer that never came back down
def ferry():
    st = [(-13.5, .25, 2.6, 2.9), (-11.5, 1.5, 1.2, 2.7), (-8, 2.9, .2, 2.5), (-3, 3.7, 0, 2.4), (4, 3.8, 0, 2.4), (9, 3.4, .2, 2.5), (12, 2.4, .9, 2.8)]
    sheet([[(w * math.sin(a), y, k + (t - k) * (1 - math.cos(a)) if abs(a) < 1.5 else t) for a in (-1.57, -1.2, -.85, -.5, -.2, 0, .2, .5, .85, 1.2, 1.57)] for y, w, k, t in st], 0xa8432f, 'planks', .16)
    for s in (-1, 1): tube([(s * (w + .05), y, t + .06) for y, w, k, t in st], .14, CREAM, 'planks', 6); tube([(s * (w * .98), y, t + 1.0) for y, w, k, t in st[1:]], .05, COP); [tube([(s * w * .98, y, t), (s * w * .98, y, t + 1.0)], .04, COP, n=5) for y, w, k, t in [(yy, *(3.75 if -3 <= yy <= 4 else 3.2,), 0, 2.45) for yy in (-7, -5, -3, -1, 1, 3, 5, 7, 9)]]
    sheet([[(w * u, y, t - .10) for u in (-.98, -.5, 0, .5, .98)] for y, w, k, t in st], WOOD, 'planks', .1)
    box(0, 1.5, 3.7, 5.0, 11, 2.5, CREAM, b=.08); box(0, 1.5, 5.05, 6.2, 12.4, .22, TEAL, b=.06); box(0, -1.2, 6.05, 3.4, 4.0, 1.8, CREAM, b=.08); box(0, -1.2, 7.04, 4.2, 4.8, .20, RED, b=.06)
    for s in (-1, 1):
        for i in range(6): box(s * 2.52, -2.6 + i * 1.65, 3.85, .10, 1.0, 1.0, 0xffd9a0, 'glow', b=.03); box(s * 2.55, -2.6 + i * 1.65, 3.85, .08, 1.24, .10, DARK)
        for i in range(2): box(s * 1.72, -2.0 + i * 1.6, 6.15, .08, .95, .80, 0xffd9a0, 'glow', b=.03)
        lathe([(.42, 5.0), (.50, 5.05), (.42, 5.3), (.36, 8.6), (.52, 8.9), (.54, 9.4), (.40, 9.42), (.34, 8.9)], IRON, n=14, m=T(s * 1.3, 4.6)); lathe([(.375, 7.4), (.385, 7.4), (.375, 8.0), (.365, 8.0)], GOLD, 'plaster', 14, T(s * 1.3, 4.6))
        rows = [[(s * (3.6 + 13.5 * u), 1.5 + 3.4 * v - 3.0 * u + 1.3 * u * u, 3.1 + 2.6 * u - 1.2 * u * u + .45 * math.sin(math.pi * v) * (1 - u * .5)) for u in [i / 12 for i in range(13)]] for v in (-1, -.6, -.2, .2, .6, 1)]; sheet(rows, CREAM, 'plaster', .05, RED); tube([(s * (3.6 + 13.5 * u), 1.5 - 3.4 - 3.0 * u + 1.3 * u * u, 3.1 + 2.6 * u - 1.2 * u * u) for u in (0, .25, .5, .75, 1)], [.16, .14, .12, .09, .05], COP); [tube([(s * 1.6, -1.2, 7.2), (s * (3.6 + 13.5 * u), -1.0 - 1.4 * u, 3.2 + 2.6 * u - 1.2 * u * u)], .03, IRON, n=4) for u in (.45, .9)]
        lathe([(2.2, -.75), (2.35, -.75), (2.35, .75), (2.2, .75)], TEAL, 'planks', 12, T(s * 4.55, 6.4, 2.6, 0, math.pi / 2) @ Matrix.Rotation(math.pi / 2, 4, 'Z'), math.pi)
ferry(); done('ferry')
for z in (-.62, .62): lathe([(1.85, z - .05), (2.0, z - .05), (2.0, z + .05), (1.85, z + .05), (1.85, z - .05)], GOLD, 'plaster', 24, T(0, 0, 0, 0, math.pi / 2))
for i in range(12): a = i * math.pi / 6; box(0, 1.62 * math.cos(a), 1.62 * math.sin(a), 1.24, .60, .07, RED, rx=a); [tube([(z, 0, 0), (z, 1.9 * math.cos(a), 1.9 * math.sin(a))], .035, DARK, 'planks', 4) for z in (-.62, .62)]
done('paddle')
# ---- hand tools and loot; the tool's grip is the origin, head up
tube([(0, 0, -.16), (0, .004, .1), (0, -.004, .34), (0, 0, .56)], [.021, .017, .016, .020], WOOD, 'planks', 9); [lathe([(.020, z), (.0235, z + .008), (.0235, z + .05), (.020, z + .058)], 0x7a3b2a, 'plaster', 9) for z in (-.13, -.06, .01)]; lathe([(.022, .48), (.032, .49), (.032, .57), (.022, .58)], COP, n=10); tube([(0, -.02, .56), (0, -.13, .605), (0, -.215, .575), (0, -.250, .50), (0, -.235, .435), (0, -.205, .40)], [.026, .027, .025, .021, .014, .003], 0x9aa2a4, 'copper', 8)
for s in (-1, 1): tube([(0, .02, .56), (0, .085, .575 + s * .02), (0, .145, .575 + s * .052), (0, .185, .575 + s * .040)], [.024, .020, .018, .008], 0x9aa2a4, 'copper', 7)
done('hook')
lathe([(0, -.07), (.055, -.07), (.060, -.05), (.058, .05), (.030, .085), (.024, .13), (.030, .135)], 0xe8a53a, 'glow', 12); lathe([(.031, .13), (.033, .16), (0, .165)], COP, n=10); lathe([(.0610, -.035), (.0615, -.03), (.0605, .03), (.0595, .035)], CREAM, 'plaster', 12); done('tonic')
lathe([(0, -.08), (.05, -.075), (.082, -.02), (.080, .03), (.035, .085), (.028, .13)], 0x5cc6dc, 'glow', 12); lathe([(.030, .125), (.034, .17), (0, .18)], COP, n=10); [tube([(.084 * math.cos(a), .084 * math.sin(a), .0), (.04 * math.cos(a), .04 * math.sin(a), .10)], .007, COP, n=5) for a in (0, 1.571, 3.142, 4.712)]; done('flask')
lathe([(.018, -.055), (.07, -.055), (.074, -.045), (.074, .045), (.07, .055), (.018, .055), (.018, -.055)], CREAM, 'plaster', 16, T(0, 0, 0, math.pi / 2)); box(.055, 0, -.06, .09, .10, .012, CREAM, 'plaster', b=.004); done('wrap')
box(0, 0, 0, .30, .13, .20, 0xd9b98a, 'plaster', b=.035); box(0, -.035, .055, .31, .09, .11, 0xc79a5b, 'plaster', b=.03); [box(s * .08, -.075, .01, .03, .02, .16, DARK, 'plaster', b=.006) for s in (-1, 1)]; box(0, -.086, .05, .10, .012, .03, RED, 'plaster', b=.003); box(0, -.086, .05, .03, .013, .10, RED, 'plaster', b=.003); done('satchel')
box(0, 0, 0, .30, .18, .17, 0x5b6b4a, 'copper', b=.014); box(0, 0, .09, .31, .19, .03, 0x4a573c, 'copper', b=.008); tube([(-.07, 0, .10), (-.05, 0, .14), (.05, 0, .14), (.07, 0, .10)], .009, IRON, n=5); box(0, -.092, 0, .14, .008, .07, GOLD, 'plaster', b=.002); done('ammo')
[box(0, y, z, .56, .11, .05, WOOD, rz=a) for y, z, a in ((-.06, 0, .05), (.06, 0, -.04), (0, .055, .12))]; done('timber')
[box(x, y, z, .22, .11, .075, 0xb4614a, 'brick', rz=a) for x, y, z, a in ((-.12, 0, 0, .1), (.13, .01, 0, -.08), (0, 0, .078, .3))]; done('bricks')
[tube([(-.26, y, z), (.26, y + d, z)], .035, COP, n=8) for y, z, d in ((-.045, 0, .02), (.045, 0, -.01), (0, .062, .03))]; done('pipes')
def kite():
    for s in (-1, 1):
        rows = [[(s * 2.7 * u, -1.25 + 2.35 * u * (1 - v) + (.55 + 1.75 * u * .55 + .35) * v * 1.35, .30 + .26 * math.sin(math.pi * v) * (1 - .4 * u) - .30 * u * u + .06 * math.sin(u * 15.7) * v) for u in [i / 10 for i in range(11)]] for v in (0, .25, .5, .75, 1)]; sheet(rows, 0xffffff, 'plaster', .012, 0x808080)
        tube([(0, -1.25, .30), (s * 1.35, -.075, .30 + .0), (s * 2.72, 1.10, .0)], [.028, .024, .014], COP); tube([(s * .10, .12, .52), (s * 1.62, .55, .40)], .016, COP, n=5); tube([(s * .30, 0, -.72), (0, -.35, .42)], .012, IRON, n=4); tube([(s * .30, 0, -.72), (s * .9, .5, .48)], .009, IRON, n=4)
    tube([(0, -1.3, .30), (0, 0, .50), (0, 1.35, .32)], .026, COP); tube([(-.36, 0, -.72), (.36, 0, -.72)], .020, WOOD, 'planks'); [sheet([[(x + .022 * k, 1.12 + abs(x) * 0 + .16 * i, .02 - .03 * i + .04 * math.sin(i * 1.9 + x * 9)) for k in (-1, 1)] for i in range(6)], RED, 'plaster', .005) for x in (-2.66, 2.66)]
kite(); done('kite')
# ---- infrastructure: lines, rails and ropeways
GLASS = 0x9fd0cf
def pole():
    tube([(0, 0, -.6), (0, 0, 3.6), (.02, 0, 7.2)], [.17, .14, .10], 0x6b5138, 'bark', 8)
    for z, w in ((6.75, 1.9), (6.2, 1.4)):
        box(0, 0, z, w, .10, .13, DARK); [lathe([(.03, 0), (.055, .03), (.03, .07), (.06, .10), (.02, .16), (0, .17)], GLASS, 'glow' if False else 'plaster', 6, T(x * w, 0, z + .06)) for x in (-.45, .45)]
    tube([(.55, 0, 6.72), (.05, 0, 5.75)], .025, IRON, n=4); box(0, -.17, 2.2, .24, .05, .32, RED, 'plaster')
pole(); done('pole', .4)
def pylon():
    H = 16
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2; c, d = math.cos(a), math.sin(a); tube([(c * 1.9, d * 1.9, -.6), (c * .62, d * .62, H - 1.2)], [.15, .10], DARK, 'planks', 5); box(c * 1.9, d * 1.9, .1, .75, .75, .7, STONE, 'stone', b=.04)
    for k in range(6):
        z0, z1 = k * 2.45 + .3, (k + 1) * 2.45 + .3; r0, r1 = [1.9 - (1.28 * z / (H - 1.2)) for z in (z0, z1)]
        for i in range(4):
            a, b = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2; tube([(math.cos(a) * r0, math.sin(a) * r0, z0), (math.cos(b) * r1, math.sin(b) * r1, z1)], .045, WOOD, 'planks', 4); tube([(math.cos(a) * r1, math.sin(a) * r1, z1), (math.cos(b) * r1, math.sin(b) * r1, z1)], .05, WOOD, 'planks', 4)
    box(0, 0, H - 1.0, 4.6, .5, .34, DARK, b=.03); box(0, 0, H - .7, 1.5, 1.2, .16, WOOD)
    for x in (-2, 2):
        for y in (-.38, 0, .38): lathe([(.10, -.09), (.24, -.05), (.17, 0), (.24, .05), (.10, .09)], IRON, 'copper', 10, T(x, y, H - .72, 0, math.pi / 2))
    [tube([(.5, y, .4), (.36, y * .7, H - 1.2)], .03, IRON, n=4) for y in (-.18, .18)]; [box(.5 - .14 * (z / H), 0, z, .04, .34, .04, IRON, 'copper', b=0) for z in [k * .55 + .6 for k in range(25)]]
pylon(); done('pylon', .3)
def bucket():
    lathe([(.16, -.05), (.16, .05)], IRON, 'copper', 8, T(0, 0, .06, 0, math.pi / 2)); tube([(0, 0, 0), (.18, 0, -.35), (0, 0, -.9)], .045, IRON, n=5); [tube([(0, 0, -.9), (0, y, -1.35), (0, y, -1.9)], .035, IRON, n=4) for y in (-.72, .72)]
    lathe([(0, -2.95), (.55, -2.95), (.78, -2.4), (.86, -1.85), (.80, -1.85), (.70, -2.35)], 0x9a5a34, 'copper', 10); lathe([(.90, -1.93), (.92, -1.86), (.86, -1.80)], IRON, 'copper', 10); lathe([(.80, -1.98), (.35, -1.72), (0, -1.62)], 0x5d5348, 'rock', 8, smooth=False)
bucket(); done('bucket', .4)
def gondola():
    tube([(0, 0, .04), (.16, 0, -.4), (0, 0, -.95)], .05, IRON, n=5); lathe([(.16, -.05), (.16, .05)], IRON, 'copper', 8, T(0, 0, .06, 0, math.pi / 2))
    box(0, 0, -2.75, 1.5, 2.1, .14, DARK, b=.03); box(0, 0, -2.25, 1.44, 2.04, .9, TEAL, b=.06); box(0, 0, -1.78, 1.52, 2.12, .08, GOLD, 'plaster', b=.02); box(0, 0, -1.02, 1.66, 2.3, .14, RED, 'tiles', b=.05)
    [box(x, y, -1.4, .07, .07, .76, CREAM, 'planks') for x in (-.68, .68) for y in (-.98, 0, .98)]; box(0, 0, -2.2, .06 + 1.46, .5, .08, GOLD, 'plaster')
gondola(); done('gondola', .5)
def rotor(r, w, n, c=IRON):
    lathe([(r - .09, -w), (r, -w), (r, w), (r - .09, w), (r - .09, -w)], c, 'copper', 18, T(0, 0, 0, 0, math.pi / 2)); lathe([(.10, -w - .03), (.10, w + .03)], c, 'copper', 8, T(0, 0, 0, 0, math.pi / 2)); [tube([(0, 0, 0), (0, math.cos(a) * (r - .05), math.sin(a) * (r - .05))], .032, c, n=4) for a in [i * 2 * math.pi / n for i in range(n)]]
def bogie(y):
    for x in (-.74, .74):
        for dy in (-.8, .8): lathe([(.12, -.05), (.40, -.05), (.44, .05), (.40, .06), (.12, .07)], IRON, 'copper', 14, T(x, y + dy, .44, 0, math.pi / 2))
    box(0, y, .52, 1.3, 2.1, .16, 0x3a3430, 'copper'); [box(x, y, .55, .1, 2.3, .22, 0x3a3430, 'copper') for x in (-.9, .9)]
def couple(l): [(box(0, s * l, .75, 2.0, .16, .24, RED, 'planks'), [lathe([(.05, 0), (.05, .22), (.17, .23), (.17, .30), (0, .31)], IRON, 'copper', 8, T(x, s * (l + .06), .75, -s * math.pi / 2)) for x in (-.65, .65)]) for s in (-1, 1)]
def engine():
    bogie(-2.3); couple(3.9); box(0, 0, .82, 2.1, 7.7, .16, 0x3a3430, 'copper')
    for x in (-.80, .80):
        tube([(x * 1.2, -1.9, .72), (x * 1.2, 1.9, .60)], .05, 0xb8b0a0, 'copper', 5); lathe([(.24, -.45), (.24, .45)], TEAL, 'copper', 10, T(x * 1.08, -2.6, .85, math.pi / 2))
    lathe([(0, -3.55), (.70, -3.5), (.78, -3.3), (.78, 1.5), (.72, 1.6)], TEAL, 'copper', 18, T(0, 0, 1.75, math.pi / 2) @ T(0, 0, 0, 0, 0, 0) @ Matrix.Scale(-1, 4, (0, 0, 1)) @ Matrix.Scale(-1, 4, (0, 0, 1)))
    for y in (-3.0, -1.7, -.4, .9): lathe([(.80, -.05), (.82, 0), (.80, .05)], GOLD, 'copper', 18, T(0, y, 1.75, math.pi / 2))
    lathe([(.24, 2.4), (.20, 3.1), (.36, 3.45), (.38, 3.55), (.26, 3.6), (.22, 3.3)], 0x2b2624, 'copper', 14, T(0, -2.9, 0)); lathe([(.32, 2.4), (.30, 2.75), (0, 2.95)], GOLD, 'copper', 12, T(0, -1.1, 0)); lathe([(.20, 2.45), (.17, 2.8), (0, 2.95)], GOLD, 'copper', 10, T(0, .3, 0))
    lathe([(0, 0), (.20, .02), (.22, .16), (.12, .20)], 0xffe0a6, 'glow', 10, T(0, -3.62, 2.35, math.pi / 2)); lathe([(.60, 0), (.56, .06), (0, .08)], 0x2b2624, 'copper', 16, T(0, -3.52, 1.75, math.pi / 2))
    box(0, 2.6, 1.55, 2.2, 2.3, 1.3, TEAL, 'planks', b=.03); [box(x, y, 2.6, .12, .12, .9, TEAL, 'planks') for x in (-1.04, 1.04) for y in (1.5, 3.7)]; box(0, 1.5, 2.45, 2.1, .08, .7, TEAL, 'planks'); box(0, 2.6, 3.1, 2.5, 2.7, .10, 0x2b2624, 'copper', b=.04); box(0, 2.6, 3.2, 1.7, 2.5, .10, 0x2b2624, 'copper', b=.04); box(0, -3.9, .5, 1.9, .5, .3, RED, 'planks', rx=.5)
engine(); done('engine', .35)
def driver():
    for x in (-.80, .80):
        lathe([(.60, -.06), (.70, -.06), (.72, .05), (.60, .06), (.60, -.06)], RED, 'copper', 20, T(x, 0, 0, 0, math.pi / 2)); lathe([(0, -.08), (.13, -.07), (.13, .07), (0, .08)], IRON, 'copper', 8, T(x, 0, 0, 0, math.pi / 2)); [tube([(x, 0, 0), (x, math.cos(a) * .62, math.sin(a) * .62)], .035, RED, n=4) for a in [i * math.pi / 5 for i in range(10)]]
        lathe([(0, -.05), (.07, -.05), (.07, .05), (0, .05)], 0xb8b0a0, 'copper', 7, T(x * 1.12, .30, 0, 0, math.pi / 2)); box(x, -.42, 0, .09, .22, .5, IRON, 'copper')
    tube([(-.8, 0, 0), (.8, 0, 0)], .06, IRON, n=6)
driver(); done('driver', .4)
def winch():
    [box(x, 0, .5, .12, 1.2, 1.0, DARK, b=.02) for x in (-.7, .7)]; lathe([(.42, -.58), (.42, -.52), (.26, -.50), (.26, .50), (.42, .52), (.42, .58)], WOOD, 'planks', 12, T(0, 0, .8, 0, math.pi / 2)); [lathe([(.28, x), (.31, x + .04), (.28, x + .08)], 0xc9b48a, 'straw', 10, T(0, 0, .8, 0, math.pi / 2)) for x in [-.44 + i * .1 for i in range(9)]]; tube([(.78, 0, .8), (.95, 0, .8), (.95, .3, 1.15), (1.1, .3, 1.15)], .035, IRON, n=5); box(0, 0, .06, 1.7, 1.4, .12, DARK)
winch(); done('winch', .5)
def arch():
    # One bay of the aqueduct: the ring of the arch, its spandrels and a string course, 8 m by 4.2 m.
    R, n = 3.2, 14
    pts = []
    for i in range(n + 1):
        a = math.pi * i / n; c, d = math.cos(a), math.sin(a); k = min(4 / max(abs(c), 1e-6), 4.2 / max(d, 1e-6)); pts.append(((c * R, d * R), (c * (R + .45), d * (R + .45)), (c * k, d * k)))
    for i in range(n):
        for y, flip in ((-1.32, 0), (1.32, 1)):
            for q in (0, 1):
                g = [[(pts[i + e][q + w][0], y * (1.03 if q == 0 else 1), max(0, pts[i + e][q + w][1])) for e in ((0, 1) if flip else (1, 0))] for w in (0, 1)]; sheet(g, 0xb3a68e if q == 0 and i % 2 else 0xc9bda6 if q == 0 else 0xc2b8a2, 'stone', .02)
        sheet([[(pts[i + e][0][0], y, pts[i + e][0][1]) for e in (0, 1)] for y in (-1.34, 1.34)], 0xa89c86, 'stone', .02)
    box(0, 0, 4.04, 8.0, 2.95, .16, 0xb3a68e, 'stone', b=.03); box(0, 0, 3.72, 8.0, 2.62, .5, 0xc2b8a2, 'stone', b=0)
arch(); done('arch', .4)
def wagon():
    bogie(-1.9); bogie(1.9); couple(3.15); box(0, 0, .90, 2.2, 6.2, .18, DARK, b=.02)
    for x in (-1.06, 1.06):
        for k in range(3): box(x, 0, 1.15 + k * .30, .07, 6.1, .28, 0x9a5638, 'planks', b=.01)
        for y in (-2.9, -1.45, 0, 1.45, 2.9): box(x * 1.05, y, 1.40, .09, .12, .95, IRON, 'copper', b=.01)
    for y in (-3.04, 3.04): [box(0, y, 1.15 + k * .30, 2.1, .07, .28, 0x9a5638, 'planks', b=.01) for k in range(3)]
wagon(); done('wagon', .4)
def coach():
    bogie(-2.7); bogie(2.7); couple(4.15); box(0, 0, .92, 2.3, 8.2, .16, DARK, b=.02); box(0, 0, 1.45, 2.3, 8.1, .95, 0x9a3a2c, 'planks', b=.03); box(0, 0, 1.95, 2.36, 8.14, .07, GOLD, 'plaster'); box(0, 0, 2.82, 2.3, 8.1, .28, CREAM, 'planks', b=.02)
    for x in (-1.12, 1.12):
        for y in [-3.98 + i * 1.137 for i in range(8)]: box(x, y, 2.33, .08, .16, .76, CREAM, 'planks')
        box(x * .97, 0, 2.33, .03, 7.8, .70, 0x24404a, 'copper', b=0)
    [box(0, y, 2.33, 2.2, .08, .76, CREAM, 'planks') for y in (-3.98, 3.98)]; sheet([[(x, y, 2.98 + .34 * (1 - (x / 1.32) ** 2)) for x in (-1.32, -.8, 0, .8, 1.32)] for y in (-4.3, 4.3)], 0x4a4540, 'copper', .05); [box(0, y, 3.42, .4, .7, .16, 0x4a4540, 'copper') for y in (-2.4, 0, 2.4)]
coach(); done('coach', .4)
def buffers():
    [tube([(x, .9, 0), (x, 0, 1.1)], .10, DARK, 'planks', 5) for x in (-.75, .75)]; [tube([(x, 0, 0), (x, 0, 1.15)], .10, DARK, 'planks', 5) for x in (-.75, .75)]; box(0, -.08, 1.0, 2.3, .2, .34, RED, 'planks'); [lathe([(.17, 0), (.17, .08), (0, .09)], IRON, 'copper', 8, T(x, -.18, 1.0, math.pi / 2)) for x in (-.65, .65)]
buffers(); done('buffers')
def sleeper(): box(0, 0, 0, 2.3, .26, .16, 0x5a4632, 'bark', b=.02)
sleeper(); done('sleeper')
def signal():
    tube([(0, 0, 0), (0, 0, 5.4)], [.10, .07], CREAM, 'planks', 6); box(.62, -.02, 4.9, 1.25, .05, .26, RED, 'plaster', ry=-.42); box(1.0, -.03, 5.06, .14, .06, .26, CREAM, 'plaster', ry=-.42); lathe([(0, 0), (.10, .05), (.10, .22), (0, .28)], 0xffc46a, 'glow', 8, T(-.16, 0, 4.5)); box(0, 0, .3, .5, .5, .6, STONE, 'stone')
signal(); done('signal', .5)
def shelter():
    for x in (-3.2, 0, 3.2): tube([(x, .5, 0), (x, .5, 3.0)], .10, IRON, n=8); [tube([(x, .5, 2.2), (x, .5 + s * .8, 2.95)], .05, IRON, n=5) for s in (-1, 1)]
    for s in (-1, 1): sheet([[(x, .5, 3.35), (x, .5 + s * 1.9, 2.95)] for x in (-4.1, 0, 4.1)], TEAL, 'tiles', .07)
    [box(x, .5 + s * 1.9, 2.82, .30, .04, .24, CREAM if i % 2 else RED, 'plaster', b=0) for i, x in enumerate([-3.95 + k * .34 for k in range(24)]) for s in (-1, 1)]; box(-1.6, .5, .45, 1.8, .45, .08, WOOD); box(-1.6, .5, .85, 1.8, .06, .4, WOOD); [box(x, .5, .22, .08, .4, .44, IRON, 'copper') for x in (-2.3, -.9)]
    lathe([(0, -.1), (.34, -.1), (.36, 0), (.34, .1), (0, .1)], CREAM, 'plaster', 16, T(1.6, .5, 2.6, math.pi / 2)); box(1.6, .38, 2.68, .03, .02, .22, 0x241c18, 'plaster', b=0); box(1.68, .38, 2.58, .16, .02, .03, 0x241c18, 'plaster', b=0)
shelter(); done('shelter', .4)
# ---- town and country furniture
def watertower():
    for i in range(6): a = i * math.pi / 3; tube([(math.cos(a) * 1.9, math.sin(a) * 1.9, -.4), (math.cos(a) * 1.5, math.sin(a) * 1.5, 5.6)], .12, DARK, 'planks', 5); b = a + math.pi / 3; tube([(math.cos(a) * 1.85, math.sin(a) * 1.85, .6), (math.cos(b) * 1.58, math.sin(b) * 1.58, 4.6)], .04, IRON, n=4)
    lathe([(2.05, 5.5), (2.05, 5.7), (0, 5.7)][::-1], DARK, 'planks', 18); lathe([(1.85, 5.7), (1.95, 7.2), (1.85, 8.6)], WOOD, 'planks', 18); [lathe([(1.93, z), (1.99, z + .06), (1.93, z + .12)], IRON, 'copper', 18) for z in (5.95, 6.8, 7.6, 8.35)]; lathe([(2.1, 8.55), (1.1, 9.3), (0, 9.8)], COP, 'copper', 18); tube([(0, 0, 5.6), (0, 0, 0)], .09, IRON, n=6)
watertower(); done('watertower', .35)
def windpump():
    for i in range(4): a = math.pi / 4 + i * math.pi / 2; tube([(math.cos(a) * 1.3, math.sin(a) * 1.3, -.4), (math.cos(a) * .22, math.sin(a) * .22, 8.2)], .06, IRON, n=4)
    for k in range(5):
        z0, z1 = k * 1.6 + .2, (k + 1) * 1.6 + .2; r0, r1 = 1.3 - 1.08 * z0 / 8.2, 1.3 - 1.08 * z1 / 8.2
        for i in range(4): a, b = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2; tube([(math.cos(a) * r0, math.sin(a) * r0, z0), (math.cos(b) * r1, math.sin(b) * r1, z1)], .025, IRON, n=3)
    tube([(0, -.4, 8.4), (0, .5, 8.4)], .09, IRON, n=6); sheet([[(0, .4, 8.45), (0, .4, 8.35)], [(0, 1.5, 8.8), (0, 1.5, 8.0)], [(0, 2.1, 8.8), (0, 2.1, 8.0)]], RED, 'copper', .03); lathe([(1.0, 0), (1.05, .6), (.98, .6), (.95, .1)], 0x7f8a86, 'copper', 14, T(1.7, 0, 0)); lathe([(.94, .5), (0, .5)][::-1], 0x3f7f8c, 'copper', 14, T(1.7, 0, 0))
windpump(); done('windpump', .4)
def pumpfan(): [sheet([[(math.cos(a) * .35, 0, math.sin(a) * .35), (math.cos(a + .10) * .35, .06, math.sin(a + .10) * .35)], [(math.cos(a) * 1.35, 0, math.sin(a) * 1.35), (math.cos(a + .24) * 1.35, .16, math.sin(a + .24) * 1.35)]], CREAM if i % 3 else RED, 'copper', .015) for i, a in enumerate([k * math.pi / 8 for k in range(16)])]; lathe([(.12, -.08), (.12, .08)], IRON, 'copper', 8, T(0, 0, 0, math.pi / 2)); [tube([(math.cos(a) * r, .05, math.sin(a) * r) for a in [i * math.pi / 8 for i in range(17)]], .018, IRON, n=3) for r in (.6, 1.2)]
pumpfan(); done('pumpfan', .5)
def well():
    lathe([(.95, -.2), (.95, .85), (.90, .92), (.72, .92), (.70, .3), (0, .3)], STONE, 'stone', 12, smooth=False); [box(x, 0, 1.6, .12, .14, 1.6, DARK) for x in (-.82, .82)]; tube([(-.95, 0, 1.75), (1.05, 0, 1.75)], .08, WOOD, 'planks', 7); tube([(1.05, 0, 1.75), (1.05, .28, 1.75), (1.25, .28, 1.75)], .025, IRON, n=4); [sheet([[(x, 0, 2.95), (x, s * .95, 2.3)] for x in (-1.15, 1.15)], RED, 'tiles', .06) for s in (-1, 1)]; tube([(0, 0, 1.7), (0, 0, 1.2)], .015, CREAM, 'planks', 3); lathe([(.12, .95), (.16, 1.2), (.14, 1.2)], WOOD, 'planks', 8)
well(); done('well', .4)
def fountain():
    lathe([(2.7, -.2), (2.7, .55), (2.6, .65), (2.3, .65), (2.25, .25), (0, .25)], STONE, 'stone', 20, smooth=False); lathe([(2.24, .46), (0, .46)][::-1], 0x3f8f96, 'copper', 20); lathe([(.55, .2), (.40, .8), (.30, 1.6), (.42, 1.75), (1.15, 2.05), (1.2, 2.15), (1.05, 2.15), (.3, 1.95)], STONE, 'stone', 14); lathe([(1.08, 2.1), (0, 2.1)][::-1], 0x3f8f96, 'copper', 14)
    # A kite in verdigris, tugging at its string.
    tube([(0, 0, 2.0), (.10, 0, 2.8), (.35, 0, 3.5)], [.10, .06, .04], COP, 'copper', 6); sheet([[(.35, 0, 3.3), (.35, 0, 3.32)], [(-.25, -.5, 4.1), (.95, .5, 4.1)], [(.35, 0, 5.0), (.37, 0, 5.0)]], COP, 'copper', .05); [tube([(.35, 0, 3.4), (.35 - s * .4, s * .3, 3.0), (.35 - s * .2, s * .5, 2.6)], .02, COP, n=4) for s in (-1, 1)]
fountain(); done('fountain', .4)
def laundry():
    for x in (-2.4, 2.4): tube([(x, 0, -.3), (x, 0, 2.2)], .06, DARK, 'planks', 5); box(x, 0, 2.1, .06, .7, .06, DARK)
    tube([(-2.4, 0, 2.12), (0, 0, 1.98), (2.4, 0, 2.12)], .012, CREAM, 'planks', 3)
    for x, w, h, c in ((-1.8, .8, .9, CREAM), (-.9, .55, .7, RED), (-.1, .7, 1.05, 0xe5d3ad), (.8, .5, .6, TEAL), (1.6, .75, .95, CREAM)): sheet([[(x + w * (i / 4 - .5), .05 * math.sin(i * 1.7 + j), 2.02 - h * j / 3) for i in range(5)] for j in range(4)], c, 'plaster', .015)
laundry(); done('laundry', .5)
def postbox(): lathe([(.24, 0), (.24, .12), (.20, .14), (.20, 1.15), (.26, 1.18), (.24, 1.28), (.10, 1.40), (0, 1.42)], RED, 'copper', 12); box(0, -.20, 1.0, .22, .04, .05, 0x241c18, 'plaster'); box(0, -.205, .72, .2, .03, .2, CREAM, 'plaster')
postbox(); done('postbox', .5)
def clock():
    lathe([(.30, 0), (.30, .3), (.14, .42), (.09, .6), (.075, 3.0), (.13, 3.08)], 0x23424a, 'copper', 10); box(0, 0, 3.55, .78, .42, .84, 0x23424a, 'copper', b=.05); [lathe([(0, 0), (.31, 0), (.33, .03), (0, .035)], 0xffecc4, 'glow', 16, T(0, s * .215, 3.55, s * math.pi / 2 * -1)) for s in (1, -1)]; [(box(.0, s * .27, 3.65, .035, .01, .2, 0x241c18, 'plaster', b=0), box(.07, s * .27, 3.53, .15, .01, .035, 0x241c18, 'plaster', b=0)) for s in (1, -1)]; lathe([(.52, 3.97), (.18, 4.2), (.05, 4.5), (0, 4.52)], COP, 'copper', 4, T(rz=math.pi / 4), smooth=False)
clock(); done('clock', .5)
def greenhouse():
    for y in (-2.9, 2.9): [tube([(x, y, 0), (x, y, 2.0)], .05, CREAM, 'planks', 4) for x in (-1.9, -.5, .5, 1.9)]; tube([(-1.9, y, 2.0), (0, y, 3.0), (1.9, y, 2.0)], .05, CREAM, 'planks', 4)
    box(0, 0, .25, 4.0, 6.0, .5, 0xb4614a, 'brick', b=.02); [tube([(x, -2.9, z), (x, 2.9, z)], .05, CREAM, 'planks', 4) for x, z in ((-1.9, 2.0), (0, 3.0), (1.9, 2.0))]; [tube([(s * 1.9, y, .5), (s * 1.9, y, 2.0), (0, y, 3.0)], .03, CREAM, 'planks', 4) for y in (-1.93, -.96, 0, .96, 1.93) for s in (-1, 1)]
    for s in (-1, 1): box(s * 1.9, 0, 1.25, .02, 5.8, 1.45, 0x6fa9a6, 'copper', b=0); sheet([[(s * 1.9, y, 2.0), (0, y, 3.0)] for y in (-2.9, 2.9)], 0x7fb8b4, 'copper', .02)
    [box(0, y, 1.3, 3.7, .02, 1.5, 0x6fa9a6, 'copper', b=0) for y in (-2.9, 2.9)]
greenhouse(); done('greenhouse', .5)
def veg():
    box(0, 0, .06, 1.6, 4.0, .26, 0x5a4030, 'dirt', b=.05)
    for x in (-.45, .45):
        for i in range(6):
            y = -1.65 + i * .66; c = (0x6f9a4a, 0x8fae4e, 0xd2792b)[(i // 3 + (x > 0)) % 3]
            lathe([(0, 0), (.20, .05), (.25, .16), (.16, .28), (0, .30)], c, 'grass' if c != 0xd2792b else 'plaster', 7, T(x, y, .17, .1 * (i % 3), .12 * (i % 2)))
            if c != 0xd2792b: [sheet([[(x + math.cos(a) * .1, y + math.sin(a) * .1, .22), (x + math.cos(a + .5) * .1, y + math.sin(a + .5) * .1, .22)], [(x + math.cos(a) * .34, y + math.sin(a) * .34, .40), (x + math.cos(a + .6) * .32, y + math.sin(a + .6) * .32, .36)]], c, 'grass', .015) for a in [k * 1.257 for k in range(5)]]
            else: tube([(x, y, .45), (x + .05, y, .56)], .03, 0x5d7a3a, 'grass', 4)
veg(); done('veg', .4)
def scarecrow():
    tube([(0, 0, -.3), (0, 0, 2.0)], .05, DARK, 'planks', 5); tube([(-.85, 0, 1.45), (.85, 0, 1.5)], .04, DARK, 'planks', 5); lathe([(.30, .75), (.26, 1.2), (.30, 1.55), (.10, 1.62)], 0x7a4f6b, 'plaster', 9); [tube([(s * .2, 0, 1.5), (s * .78, 0, 1.44)], [.13, .11], 0x7a4f6b, 'plaster', 7) for s in (-1, 1)]; [sheet([[(s * .78, -.05, 1.5), (s * .78, .05, 1.38)], [(s * 1.0, -.09, 1.5), (s * 1.0, .09, 1.32)]], GOLD, 'straw', .04) for s in (-1, 1)]; lathe([(0, 1.62), (.17, 1.7), (.19, 1.85), (.12, 2.0), (0, 2.03)], 0xd8c08a, 'plaster', 9); lathe([(.40, 1.94), (.40, 1.97), (.19, 1.99), (.15, 2.22), (0, 2.27)], GOLD, 'straw', 10)
scarecrow(); done('scarecrow', .4)
def hive(): [box(x, 0, .18, .08, .4, .36, DARK) for x in (-.2, .2)]; [box(0, 0, .5 + k * .27, .56, .56, .25, CREAM if k % 2 else 0x9fc3c4) for k in range(3)]; box(0, 0, 1.23, .68, .68, .08, COP, 'copper'); box(0, -.29, .42, .3, .03, .04, 0x241c18, 'plaster')
hive(); done('hive', .6)
def picket():
    [box(-1 + (i + .5) * .25, 0, .52, .13, .035, 1.0 - .05 * (i % 2), CREAM, b=.01) for i in range(8)]; [box(0, .035, z, 2.02, .04, .09, CREAM) for z in (.28, .78)]; box(-1, .03, .55, .11, .11, 1.15, CREAM)
picket(); done('picket', .45)
def hedge(): box(0, 0, .55, 2.05, .75, 1.25, 0x5f7a38, 'grass', b=.16)
hedge(); done('hedge', .5)
def gate():
    [box(x, 0, .7, .16, .16, 1.5, DARK) for x in (-1.5, 1.5)]; [box(0, 0, .3 + k * .26, 2.8, .05, .10, WOOD) for k in range(4)]; tube([(-1.4, 0, .28), (1.4, 0, 1.1)], .035, WOOD, 'planks', 4)
gate(); done('gate', .6)
def pile():
    for x, y, z, r in ((-.7, 0, 0, .04), (.62, .1, 0, -.1), (-.02, .05, 1.0, .2)): box(x, y, z + .5, 1.1, 1.0, .98, WOOD, rz=r, b=.02); [box(x, y, z + q, 1.16, 1.06, .1, DARK, rz=r) for q in (.08, .92)]
    lathe([(.30, 0), (.38, .4), (.30, .85), (0, .86)], WOOD, 'planks', 10, T(1.5, -.4, 0))
pile(); done('pile', .5)
def steamshovel():
    [(box(x, 0, .45, .7, 3.6, .8, IRON, 'copper', b=.2), [lathe([(.36, -.4), (.36, .4)], 0x4a4540, 'copper', 10, T(x, y, .45, 0, math.pi / 2)) for y in (-1.3, 0, 1.3)]) for x in (-1.1, 1.1)]; box(0, .5, 1.1, 2.4, 3.2, .3, IRON, 'copper'); box(0, 1.1, 2.1, 2.3, 2.4, 1.8, RED, 'planks', b=.04); box(0, 1.1, 3.1, 2.6, 2.8, .14, 0x3a3430, 'copper', b=.03); lathe([(.22, 3.1), (.20, 4.2), (.30, 4.3)], 0x2b2624, 'copper', 10, T(.5, 1.7, 0)); box(0, -.12, 2.3, 1.2, .04, .8, 0x24404a, 'copper', b=0)
    for x in (-.35, .35): tube([(x, -.4, 1.3), (x * .6, -5.0, 5.4)], .11, IRON, n=6)
    tube([(0, -2.6, 3.9), (0, -5.4, 1.6)], .13, DARK, 'planks', 6); tube([(0, 1.0, 3.1), (0, -5.0, 5.45), (0, -5.5, 1.9)], .02, IRON, n=3); box(0, -5.7, 1.2, 1.3, 1.0, .95, IRON, 'copper', b=.08, taper=1.15); [box(x, -6.2, .72, .12, .34, .12, 0x8a8478, 'copper') for x in (-.45, -.15, .15, .45)]
steamshovel(); done('steamshovel', .35)
def piperun():
    [(box(x, 0, 1.6, .16, .16, 3.2, IRON, 'copper'), box(x, 0, 3.2, .16, 1.5, .16, IRON, 'copper')) for x in (-3, 3)]; [tube([(-3.1, y, 3.2 + r), (3.1, y, 3.2 + r)], r, c, 'copper', 9) for y, r, c in ((-.42, .26, 0xa8683e), (.12, .16, 0x7f8a86), (.5, .12, RED))]; [lathe([(.34, -.05), (.34, .05)], IRON, 'copper', 9, T(x, -.42, 3.46, 0, math.pi / 2)) for x in (-1.5, 1.5)]; lathe([(.17, -.02), (.20, 0), (.17, .02)], RED, 'copper', 10, T(.4, .12, 3.62))
piperun(); done('piperun', .4)
def balloon():
    n = 12
    prof = [(.55, 3.4), (1.7, 5.0), (3.3, 7.2), (4.2, 9.6), (4.0, 11.8), (2.7, 13.5), (1.0, 14.3), (0.02, 14.5)]
    for i in range(n): a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n; am = (a0 + a1) / 2; sheet([[(math.cos(a) * r * (1.05 if a == am else 1), math.sin(a) * r * (1.05 if a == am else 1), z) for a in (a0, am, a1)] for r, z in prof], 0xffffff if i % 2 else 0x808080, 'plaster', .03)
    box(0, 0, .55, 1.3, 1.3, 1.0, 0xb08a52, 'straw', b=.08); box(0, 0, 1.08, 1.42, 1.42, .10, DARK, b=.03); [tube([(x * .6, y * .6, 1.05), (x * .42, y * .42, 3.5)], .02, DARK, 'planks', 3) for x in (-1, 1) for y in (-1, 1)]; lathe([(.10, 2.4), (.14, 2.7), (0, 2.75)], IRON, 'copper', 8)
balloon(); done('balloon', .5)
def sailboat():
    rows = []
    for j in range(9): y = -4.2 + j * 1.05; w = 1.35 * math.sqrt(max(0, 1 - ((y + .4) / 4.7) ** 2)) + .02; k = .25 * (abs(y) / 4.2) ** 2; rows.append([(-w, y, .95 + k), (-w * .8, y, .2 + k * .5), (0, y, -.45 + k * .5), (w * .8, y, .2 + k * .5), (w, y, .95 + k)])
    sheet(rows, RED, 'planks', .08); box(0, .1, .78, 2.2, 6.6, .08, WOOD); box(0, 1.6, 1.25, 1.4, 1.9, .9, CREAM, b=.05); box(0, 1.6, 1.74, 1.6, 2.1, .08, TEAL); tube([(0, -.7, .7), (0, -.7, 9.0)], [.10, .05], DARK, 'planks', 6); tube([(0, -.7, 1.9), (.5, 3.6, 2.1)], .06, DARK, 'planks', 5); tube([(0, -4.2, 1.2), (0, -5.8, 1.7)], .06, DARK, 'planks', 5)
    sheet([[(0, -.6, 2.1 + 6.4 * j / 6), (.35 * math.sin(math.pi * j / 6 * .8 + .4), -.6 + (4.1 * (1 - j / 6.4)) * .5, 2.1 + 6.4 * j / 6), (.5 * (1 - j / 6), -.6 + 4.1 * (1 - j / 6.4), 2.12 + 6.4 * j / 6)] for j in range(7)], 0xe8d3a4, 'plaster', .03); sheet([[(0, -.75 - 4.9 * (1 - j / 5.3), 1.7 + 5.9 * j / 5), (.4 * (1 - j / 5), -.9 - 2.4 * (1 - j / 5.3), 1.8 + 5.9 * j / 5), (.2 * (1 - j / 5), -.8, 1.9 + 5.9 * j / 5)] for j in range(6)], 0xd2553b, 'plaster', .03)
sailboat(); done('sailboat', .4)
def buoy(): lathe([(0, -.5), (.6, -.4), (.75, 0), (.55, .35), (.14, .5), (.10, 1.5)], RED, 'copper', 12); lathe([(0, 1.45), (.16, 1.5), (.16, 1.75), (0, 1.85)], 0xffc46a, 'glow', 8); [tube([(math.cos(a) * .5, math.sin(a) * .5, .35), (0, 0, 1.5)], .025, IRON, n=3) for a in (0, 2.1, 4.2)]
buoy(); done('buoy', .5)
# ---- what hangs on houses
def porch():
    [box(x, -1.35, 1.2, .13, .13, 2.4, CREAM) for x in (-1.25, 1.25)]; sheet([[(x, .0, 2.95), (x, -.8, 2.72), (x, -1.65, 2.45)] for x in (-1.55, 0, 1.55)], RED, 'tiles', .07); box(0, -1.35, 2.42, 2.7, .12, .14, CREAM); [tube([(x, -1.35, 1.9), (x * .72, -1.35, 2.36)], .04, CREAM, 'planks', 4) for x in (-1.25, 1.25)]; box(0, -.75, .06, 2.7, 1.5, .14, STONE, 'stone'); box(0, -1.65, .0, 2.0, .4, .12, STONE, 'stone')
porch(); done('porch', .4)
def balcony():
    box(0, -.55, -.07, 2.7, 1.1, .14, STONE, 'stone', b=.02); [box(x, -.35, -.26, .14, .7, .26, STONE, 'stone', b=.03) for x in (-1.0, 1.0)]; [tube([(x, -1.05, 0), (x, -1.05, .92)], .02, IRON, n=4) for x in [-1.3 + i * .2 for i in range(14)]]; [tube([(s * 1.3, y, 0), (s * 1.3, y, .92)], .02, IRON, n=4) for s in (-1, 1) for y in (-.8, -.5, -.2)]; tube([(-1.3, 0, .94), (-1.3, -1.05, .94), (1.3, -1.05, .94), (1.3, 0, .94)], .035, IRON, n=5); [lathe([(.13, 0), (.17, .24), (0, .24)], 0xb4614a, 'plaster', 8, T(x, -.8, 0)) for x in (-1.0, .95)]; [lathe([(0, .2), (.26, .35), (.22, .55), (0, .66)], c, 'grass', 7, T(x, -.8, 0)) for x, c in ((-1.0, 0x6f9a4a), (.95, 0xb0603a))]
balcony(); done('balcony', .4)
def shopsign():
    tube([(0, 0, .55), (0, -1.0, .55)], .03, IRON, n=5); tube([(0, 0, .1), (0, -.55, .53)], .02, IRON, n=4); [tube([(0, y, .55), (0, y, .42)], .012, IRON, n=3) for y in (-.35, -.85)]; box(0, -.6, .1, .06, .72, .62, 0xffffff, 'planks', b=.02); [box(x, -.6, .1, .02, .5, .1, GOLD, 'plaster', b=0) for x in (-.04, .04)]; [lathe([(0, 0), (.13, .005), (0, .01)], GOLD, 'plaster', 10, T(x, -.6, .27, 0, s * math.pi / 2)) for x, s in ((.035, 1), (-.035, -1))]
shopsign(); done('shopsign', .5)
def drain(): tube([(0, -.08, 0), (0, -.08, 3.1)], .05, IRON, 'copper', 6); [box(0, -.05, z, .18, .1, .05, IRON, 'copper') for z in (.6, 2.0)]; tube([(0, -.08, .05), (0, -.28, 0)], .05, IRON, 'copper', 6); box(0, -.12, 3.1, .24, .22, .2, IRON, 'copper', b=.02, taper=1.2)
drain(); done('drain', .5)
def dormer():
    box(0, -.2, .75, 1.7, 1.9, 1.5, CREAM, 'planks', b=.02); box(0, -1.17, .85, 1.0, .06, .95, DARK); box(0, -1.2, .85, .84, .05, .8, 0x24404a, 'copper', b=0); [box(0, -1.23, .85, a, .03, b, CREAM, b=0) for a, b in ((.05, .8), (.84, .05))]; [sheet([[(0, y, 2.25), (s * 1.1, y, 1.38)] for y in (-1.45, 1.1)], RED, 'tiles', .07) for s in (-1, 1)]; sheet([[(-.85, -1.14, 1.5), (0, -1.14, 1.5), (.85, -1.14, 1.5)], [(-.02, -1.14, 2.18), (0, -1.14, 2.18), (.02, -1.14, 2.18)]], CREAM, 'planks', .05)
dormer(); done('dormer', .4)
def beams():
    # Timber framing for a 4 m bay, laid over plaster.
    [box(x, -.03, 1.6, .16, .10, 3.2, DARK) for x in (-1.92, 1.92)]; [box(0, -.03, z, 4.0, .10, .17, DARK) for z in (.1, 3.1)]; [box(s * 1.48, -.02, 2.62, .13, .08, 1.22, DARK, ry=-s * .8) for s in (-1, 1)]; [box(s * 1.48, -.02, .60, .13, .08, 1.22, DARK, ry=s * .8) for s in (-1, 1)]
beams(); done('beams', .6)
def ivy():
    import random; rnd = random.Random(4)
    for k in range(46):
        x = rnd.gauss(0, .55); z = abs(rnd.gauss(0, 1.05)); w = .20 + rnd.random() * .16
        if z > 2.9: continue
        c = (0x5f8a3e, 0x7a9a44, 0xb06a34, 0x4f7438)[rnd.randrange(4)]; sheet([[(x - w, -.05 - rnd.random() * .06, z), (x, -.16, z + w * .5), (x + w, -.05, z)], [(x - w * .6, -.10, z - w), (x, -.22, z - w * 1.5), (x + w * .6, -.10, z - w)]], c, 'grass', .012)
ivy(); done('ivy', .5)
# ---- living things; legs and wings are separate so they can move
def sheep(c=0xe9e0cc):
    lathe([(0, -.52), (.22, -.48), (.33, -.28), (.36, 0), (.34, .24), (.24, .44), (0, .50)], c, 'snow', 10, T(0, 0, .68, math.pi / 2)); lathe([(0, -.17), (.10, -.12), (.115, 0), (.08, .16), (0, .20)], 0x2f2723, 'plaster', 8, T(0, -.66, .84, math.pi / 2 + .5)); lathe([(0, -.1), (.14, 0), (0, .14)], c, 'snow', 8, T(0, -.55, 1.0)); [box(s * .15, -.58, .92, .16, .05, .06, 0x2f2723, 'plaster', ry=s * .3) for s in (-1, 1)]; lathe([(0, -.06), (.07, 0), (0, .1)], c, 'snow', 6, T(0, .52, .72))
    for x in (-.16, .16):
        for y in (-.28, .28): tube([(x, y, .5), (x, y, 0)], [.05, .035], 0x2f2723, 'plaster', 5)
sheep(); done('sheep', .4)
def hen(): lathe([(0, -.17), (.10, -.12), (.13, 0), (.09, .13), (0, .20)], 0xffffff, 'plaster', 8, T(0, 0, .24, math.pi / 2 + .15)); lathe([(.07, 0), (.045, .14), (0, .20)], 0xffffff, 'plaster', 7, T(0, -.13, .28, .25)); box(0, -.20, .45, .02, .08, .07, RED, 'plaster', b=0); lathe([(.02, 0), (0, .05)], GOLD, 'plaster', 5, T(0, -.23, .40, math.pi / 2)); sheet([[(0, .12, .28), (0, .14, .20)], [(0, .30, .44), (0, .28, .26)]], 0x5a3a2a, 'plaster', .03); [tube([(x, 0, .14), (x, -.02, 0)], .012, GOLD, 'plaster', 3) for x in (-.05, .05)]
hen(); done('hen', .5)
def gull(): lathe([(0, -.24), (.05, -.18), (.075, 0), (.05, .16), (0, .24)], 0xffffff, 'plaster', 7, T(0, 0, 0, math.pi / 2)); lathe([(.018, 0), (0, .07)], GOLD, 'plaster', 4, T(0, -.23, .01, math.pi / 2)); sheet([[(-.04, .2, .01), (.04, .2, .01)], [(-.09, .36, .01), (.09, .36, .01)]], 0xffffff, 'plaster', .01); [sheet([[(s * .03, -.10, .02), (s * .03, .10, .02)], [(s * .34, -.12, .02), (s * .34, .07, .02)], [(s * .72, -.02, .02), (s * .72, .04, .02)]], 0xb9c4c8, 'plaster', .012) for s in (-1, 1)]
gull(); done('gull')
# ---- what players build: a 4 x 3.2 wall, a 4 x 4 floor whose top is at z .18, and a ramp climbing 3.2 towards +x
SL = math.atan2(3.2, 4.0); RUN = math.hypot(3.2, 4.0)
def bolt(x, y, z, r=.035, up=False): lathe([(0, .02), (r, .012), (r, -.01), (0, -.011)], IRON, 'copper', 6, T(x, y, z, 0 if up else (math.pi / 2 if y < 0 else -math.pi / 2)), smooth=False)
def wall0():
    for s in (-1, 1): box(s * 1.89, 0, 1.6, .20, .32, 3.2, DARK, b=.02)
    for z, h in ((.10, .20), (3.11, .18)): box(0, 0, z, 3.6, .29, h, DARK, b=.018)
    for y in (-1, 1):
        box(0, y * .135, 1.6, 4.35, .09, .20, 0x7d5a3e, ry=-y * .66, b=.012)
        for x in (-1.89, 1.89):
            for z in (.12, 1.6, 3.08): bolt(x, y * .165, z)
def wall1():
    for s in (-1, 1): [box(s * 1.84, 0, .20 + i * .40, .32 if i % 2 else .42, .34, .385, STONE, 'stone', b=.02) for i in range(8)]
    box(0, 0, .13, 3.4, .32, .26, STONE, 'stone', b=.02); box(0, 0, 3.10, 4.0, .38, .16, STONE, 'stone', b=.025); box(0, 0, 1.62, 3.3, .27, .12, STONE, 'stone', b=.015)
def wall2():
    for x in (-1.92, -.64, .64, 1.92): [tube([(x, y * .11, .02), (x, y * .11, 3.18)], .055, 0x8f5634, n=6) for y in (-1, 1)]
    for z in (.08, 1.6, 3.12):
        box(0, 0, z, 4.0, .27, .13, 0xa8683e, 'copper', b=.012); [bolt(x, y * .145, z, .028) for x in (-1.5, -1.05, -.25, .25, 1.05, 1.5) for y in (-1, 1)]
def floor(mat):
    c, l = ((DARK, 'planks'), (STONE, 'stone'), (0xa8683e, 'copper'))[mat]
    for s in (-1, 1): box(s * 1.90, 0, .085, .20, 4.0, .23, c, l, b=.015); box(0, s * 1.90, .085, 3.6, .20, .23, c, l, b=.015)
    for i in range(3): box(-1 + i, 0, -.07, .15, 3.7, .16, c, l, b=.01)
    [bolt(x, y, .205, .03, True) for x in (-1.9, 0, 1.9) for y in (-1.9, 1.9)]
def ramp(mat):
    c, l = ((DARK, 'planks'), (STONE, 'stone'), (0xa8683e, 'copper'))[mat]
    for s in (-1, 1): box(0, s * 1.90, 1.55, RUN, .18, .30, c, l, ry=-SL, b=.015)
    for i in range(9): k = (i + .5) / 9; box(-2 + 4 * k, 0, 3.2 * k + .005, .11, 3.62, .05, c, l, ry=-SL, b=.008)
    box(0, 0, 1.42, .16, 3.6, .14, c, l, ry=-SL, b=.01)
def leaf(mat):
    """A door for a sawn gap: hinged at x 0, .86 wide, 2.05 high, with the ferry's round light in it. Both faces alike."""
    W, H, cx, cz = .86, 2.05, .43, 1.42
    if mat == 0:
        for i in range(4): box(.115 + i * .21, 0, H / 2, .20, .055, H, (0xb98a5a, 0xa87a4c, 0xc29566, 0xad8052)[i], b=.012)
        for z in (.26, 1.02, 1.86): box(cx, 0, z, .82, .105, .15, DARK, b=.014)
        box(.40, 0, .64, .92, .095, .11, DARK, ry=-.74, b=.012)
    elif mat == 1:
        box(cx, 0, H / 2, W, .06, H, TEAL, b=.014); box(cx, 0, .17, W, .10, .32, STONE, 'stone', b=.016)
        for z in (.40, 1.96): box(cx, 0, z, W, .095, .12, 0x24666b, b=.012)
        for x in (.06, .80): box(x, 0, 1.18, .12, .095, 1.6, 0x24666b, b=.012)
        box(cx, 0, .70, .44, .085, .36, 0x3b929a, b=.03)
    else:
        box(cx, 0, H / 2, W, .055, H, COP, 'copper', b=.012)
        for z in (.10, 1.0, 1.95): box(cx, 0, z, W, .10, .11, 0x8f5634, 'copper', b=.012)
        for x in (.05, .81): box(x, 0, H / 2, .10, .10, H, 0x8f5634, 'copper', b=.012)
        for x in (.05, .81):
            for z in (.32, .62, 1.30, 1.64): [bolt(x, y * .052, z, .024) for y in (-1, 1)]
    for y in (-1, 1):
        t = T(cx, y * .035, cz, math.pi / 2 if y < 0 else -math.pi / 2)
        lathe([(.155, -.01), (.155, .035), (.175, .055), (.215, .055), (.235, .030), (.235, -.01)], 0xd08a4e if mat < 2 else IRON, 'copper', 16, t)
        lathe([(.16, .012), (0, .018)], 0x7fb3b4, 'plaster', 16, t)
        for k in range(6): a = k * math.pi / 3 + .3; bolt(cx + .196 * math.cos(a), y * .092, cz + .196 * math.sin(a), .014)
        for z in (.36, 1.80): box(.17, y * .066, z, .34, .02, .06, IRON, 'copper', b=.006); bolt(.29, y * .078, z, .016)
        tube([(.77, y * .05, 1.10), (.77, y * .115, 1.09), (.77, y * .125, 1.0), (.77, y * .115, .91), (.77, y * .05, .90)], .016, IRON if mat != 2 else GOLD, n=6)
for q in range(3): leaf(q); done(f'leaf{q}')
for q in range(3): (wall0, wall1, wall2)[q](); done(f'wall{q}'); floor(q); done(f'floor{q}'); ramp(q); done(f'ramp{q}')
ROOM = set()
for part in ('facade', 'rooms', 'works', 'gear', 'guns'):
    before = set(ALL)
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), part + '.py')).read())
    if part == 'rooms': ROOM = set(ALL) - before
# Only things knocked together from boards show boards; doors, frames and furniture are planed and painted.
BOARDED = {'crate', 'crategroup', 'cart', 'wagon', 'wall0', 'floor0', 'ramp0', 'skiff', 'stall', 'door_barn', 'door_shack', 'beachhut', 'fishtable', 'shipframe', 'watertower', 'trough', 'horsetrough', 'steamshovel', 'roundabout'}
for n, os_ in ALL.items():
    for o in os_:
        for d in o.data.color_attributes[0].data:
            k = int(d.color[3] * 32)
            if k == 0 and n not in BOARDED: d.color = (*d.color[:3], 24.5 / 32)
            elif k == 3 and n in ROOM: d.color = (*d.color[:3], 25.5 / 32)      # china, enamel and paint indoors are clean
            elif k == 2 and n in {'vault', 'safe', 'filecab', 'panelboard'}: d.color = (*d.color[:3], 29.5 / 32)
for n, os_ in ALL.items(): print('[kit]', n, *[sum(len(p.vertices) - 2 for p in o.data.polygons) for o in os_])
bpy.ops.object.select_all(action='SELECT'); bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'kit.glb'), export_format='GLB', export_yup=True, export_texcoords=False, export_normals=True, export_materials='NONE', export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True)
