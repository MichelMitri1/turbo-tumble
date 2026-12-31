"""Windfall's trees, bushes and rocks. Blender -b --factory-startup -P tools/blender/wf/nature.py -- <texDir> <outDir>
Every tree stands 1 unit tall (the game scales it). Leaf cards take their normals from the crown, so it shades as one soft mass.
Vertex colour: R shade inside the crown, G how far wind moves it, B a random value per card."""
import bpy, sys, os, math, numpy as np
from mathutils import Vector, noise
tex, out = sys.argv[sys.argv.index('--') + 1:][:2]; os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
TILE = {'broad': (0, 0), 'spruce': (.5, 0), 'birch': (0, .5), 'grass': (.5, .5)}       # lower-left corner in Blender UVs
class Build:
    def __init__(s): s.v, s.n, s.c, s.uv, s.f, s.m = [], [], [], [], [], []
    def quad(s, p, n, c, uv, m):
        i = len(s.v); s.v += p; s.n += n; s.c += c; s.uv += uv; s.f.append((i, i + 1, i + 2, i + 3)); s.m.append(m)
    def tube(s, pts, rad, k, wind=0.0):
        base = len(s.v); run = 0
        for i, (p, r) in enumerate(zip(pts, rad)):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized(); a = d.orthogonal().normalized(); b = d.cross(a); run += (p - pts[i - 1]).length if i else 0
            for j in range(k + 1):
                t = 2 * math.pi * j / k; o = a * math.cos(t) + b * math.sin(t); s.v.append(p + o * r); s.n.append(o); s.c.append((.55 + .45 * min(1, i / 2), wind * i / len(pts), .5, 1)); s.uv.append((j / k * 2, run * 6))
        for i in range(len(pts) - 1):
            for j in range(k): q = base + i * (k + 1) + j; s.f.append((q, q + 1, q + k + 2, q + k + 1)); s.m.append(0)
    def card(s, at, out_, up, size, tile, crown, g, shade, wind):
        x = up.cross(out_).normalized() * size; y = out_.cross(x).normalized() * size; u, v = TILE[tile]; e = .004; b = g.random()
        ps = [at - x - y, at + x - y, at + x + y, at - x + y]; ns = [((p - crown).normalized() * .8 + out_ * .35).normalized() for p in ps]
        s.quad(ps, ns, [(shade, wind, b, 1)] * 4, [(u + e, v + e), (u + .5 - e, v + e), (u + .5 - e, v + .5 - e), (u + e, v + .5 - e)], 1)
    def make(s, name):
        me = bpy.data.meshes.new(name); me.from_pydata(s.v, [], s.f); me.materials.append(M['bark']); me.materials.append(M['leaf']); me.polygons.foreach_set('material_index', s.m); me.polygons.foreach_set('use_smooth', [True] * len(s.f))
        uv = me.uv_layers.new(name='UVMap'); col = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        for l in me.loops: uv.data[l.index].uv = s.uv[l.vertex_index]
        for i, c in enumerate(s.c): col.data[i].color = c
        me.normals_split_custom_set_from_vertices([tuple(n) for n in s.n]); me.update(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o
def material(name, img, alpha=False, tint=(1, 1, 1)):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(tex, img)); mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1
    nt.links.new(t.outputs[0], mul.inputs[6]); mul.inputs[7].default_value = (*tint, 1); nt.links.new(mul.outputs[2], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .85
    if alpha: th = nt.nodes.new('ShaderNodeMath'); th.operation = 'GREATER_THAN'; th.inputs[1].default_value = .4; nt.links.new(t.outputs[1], th.inputs[0]); nt.links.new(th.outputs[0], b.inputs['Alpha'])
    return m
M = {'bark': material('bark', 'bark-c.png', tint=(.8, .7, .6)), 'leaf': material('leaf', 'leaves-c.png', True, (1.5, .85, .28)), 'rock': material('rock', 'rock-c.png')}
UP = Vector((0, 0, 1))
def fib(n, g):
    for i in range(n): z = 1 - 2 * (i + .5) / n; a = i * 2.39996 + g.random() * .5; r = math.sqrt(1 - z * z); yield Vector((math.cos(a) * r, math.sin(a) * r, z))
def broad(name, seed, lod, trunk=.034, fork=.34, lobes=13, wide=.29, tall=.25, top=.70, tile='broad', card=.100, per=20, sides=9):
    g = np.random.default_rng(seed); b = Build(); lean = Vector((.05 + g.random() * .05, (g.random() - .5) * .06, 0)); q = (1, .36, .0)[lod]
    pts = [Vector((0, 0, -.05)), Vector((0, 0, 0)), lean * .2 + UP * fork * .35, lean * .6 + UP * fork * .75, lean + UP * fork]; k = (sides, 5)[lod]; b.tube(pts, [trunk * 2.1, trunk * 1.5, trunk * 1.05, trunk * .92, trunk * .85], k); base = pts[-1]; crown = lean * 1.6 + UP * (top - .06); L = []
    for i in range(lobes):
        a = i * 2.39996 + g.random() * .6; h = (i + .5) / lobes; r = wide * math.sin(math.acos(max(-1, min(1, 1 - 2 * (h * .80 + .06))))) * (.72 + g.random() * .35); c = lean * 1.6 + Vector((math.cos(a) * r, math.sin(a) * r, top + tall * (h * 2 - 1) * .82)); L.append((c, .100 + g.random() * .075 - .02 * h))
    for c, r in L:
        if lod == 0 or c.z < top: mid = base.lerp(c, .5) + Vector((g.random() - .5, g.random() - .5, .4)) * .05; b.tube([base - UP * .03, mid, c], [trunk * .62, trunk * .36, trunk * .10], (6, 3)[lod], .5)
        for d in fib(max(5, int(per * q)), g):
            d = (d + Vector((0, 0, .16))).normalized(); at = c + Vector((d.x * r * (.95 + g.random() * .4), d.y * r * (.95 + g.random() * .4), d.z * r * (.68 + g.random() * .3))); o = (d + Vector(g.normal(size=3)) * .33).normalized(); inside = min(1, (at - crown).length / (wide * .95)); sh = (.34 + .66 * inside ** 1.3) * (.66 + .34 * min(1, max(0, (at.z - top + tall) / (2 * tall))))
            b.card(at, o, (UP + Vector(g.normal(size=3)) * .5).normalized(), card * (1, 1.62)[lod] * (.8 + g.random() * .45), tile, crown, g, sh, .35 + .65 * inside)
    return b.make(name)
def spruce(name, seed, lod):
    g = np.random.default_rng(seed); b = Build(); b.tube([UP * z for z in (-.05, 0, .3, .65, .97)], [.034, .027, .021, .011, .002], (8, 4)[lod]); tiers = (21, 11)[lod]
    for i in range(tiers):
        h = i / (tiers - 1); z = .13 + .80 * h ** .92; R = (.255 * (1 - h) ** .80 + .034) * (.88 + g.random() * .24); n = (max(5, int(9 - 3 * h)), max(4, int(6 - 2 * h)))[lod]
        for j in range(n):
            a = (j + g.random() * .5 + i * .37) / n * 2 * math.pi; d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0)); w = R * (.74, .98)[lod]; drop = .30 + .16 * g.random() + .1 * (1 - h); u, v = TILE['spruce']; e = .004; bb = g.random(); c = UP * (z + .015)
            rows = [(c, .25, 1), (c + d * R * .55 - UP * R * drop * .35, 1, .5), (c + d * R * 1.04 - UP * R * drop * 1.35, .85, 0)]
            for (p0, w0, t0), (p1, w1, t1) in zip(rows, rows[1:]):
                nn = (UP * .75 + d * .65).normalized(); ps = [p0 - s * w * w0, p0 + s * w * w0, p1 + s * w * w1, p1 - s * w * w1]; f = lambda t: v + e + (.5 - 2 * e) * (1 - t); sh = [(.38 + .62 * (1 - t)) * (.72 + .28 * h) for t in (t0, t0, t1, t1)]
                b.quad(ps, [(nn - s * .35).normalized(), (nn + s * .35).normalized(), (nn + s * .35).normalized(), (nn - s * .35).normalized()], [(x, .3 + .5 * (1 - t), bb, 1) for x, t in zip(sh, (t0, t0, t1, t1))], [(u + .25 - .246 * w0, f(t0)), (u + .25 + .246 * w0, f(t0)), (u + .25 + .246 * w1, f(t1)), (u + .25 - .246 * w1, f(t1))], 1)
    return b.make(name)
def thorn(name, seed, lod):
    g = np.random.default_rng(seed); b = Build(); tips = []
    def grow(p, d, l, r, n):
        q = p + d * l * .5 + Vector(g.normal(size=3)) * l * .10; e = q + (d + Vector(g.normal(size=3)) * .22 + Vector((.12, 0, .05))).normalized() * l * .5; b.tube([p, q, e], [r, r * .82, r * .62], (7, 4)[lod] if n > 1 else 3, .2)
        if n <= (0, 1)[lod]: tips.append(e); return
        for i in range(3 if n > 1 else 2): grow(e, (d * .75 + Vector(g.normal(size=3)) * .62 + UP * .12).normalized(), l * .68, r * .58, n - 1)
    grow(Vector((0, 0, -.04)), Vector((.12, .03, 1)).normalized(), .40, .045, 3); c = Vector((.08, 0, .7))
    for t in tips[::(1, 2)[lod]]: b.card(t, (t - c).normalized(), UP, .062 * (1, 1.5)[lod], 'birch', c, g, .9, .6)
    return b.make(name)
def rock(name, seed, lod, squash=.8, cuts=16):
    import bmesh
    g = np.random.default_rng(seed); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=5, radius=1)
    pl = [(Vector(g.normal(size=3)).normalized(), .62 + g.random() * .26) for _ in range(cuts)]
    for v in bm.verts:
        d = v.co.normalized(); r = 1.0
        for n, h in pl:
            k = d.dot(n)
            if k > 1e-3: r = min(r, h / k)
        ledge = .035 * math.sin(d.z * 17 + 3 * noise.noise(d * 1.8)); r *= 1 + .10 * noise.fractal(d * 1.6 + Vector((seed, 0, 0)), 1, 2, 4) + ledge; v.co = d * r; v.co.z *= squash
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(M['rock'])
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = (420, 90)[lod] / len(me.polygons); bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d'); lo = min(v.co.z for v in o.data.vertices); hi = max(v.co.z for v in o.data.vertices); w = max(max(abs(v.co.x), abs(v.co.y)) for v in o.data.vertices)
    for v in o.data.vertices: v.co = Vector((v.co.x / w, v.co.y / w, (v.co.z - lo) / (hi - lo)))
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=.62); return o
S = {}
for lod in (0, 1):
    for i in range(2): S[f'oak{i}-{lod}'] = broad(f'oak{i}-{lod}', 11 + i, lod); S[f'birch{i}-{lod}'] = broad(f'birch{i}-{lod}', 31 + i, lod, .017, .42, 8, .17, .30, .66, 'birch', .082, 22, 7); S[f'spruce{i}-{lod}'] = spruce(f'spruce{i}-{lod}', 21 + i, lod)
    S[f'thorn0-{lod}'] = thorn(f'thorn0-{lod}', 43, lod); S[f'bush0-{lod}'] = broad(f'bush0-{lod}', 51, lod, .02, .12, 6, .42, .30, .46, 'broad', .20, 15, 4)
    for i in range(4): S[f'rock{i}-{lod}'] = rock(f'rock{i}-{lod}', 61 + i, lod, (.8, .62, 1.05, .7)[i])
for n, o in S.items(): print('[nature]', n, sum(len(p.vertices) - 2 for p in o.data.polygons), 'tris')
bpy.ops.object.select_all(action='SELECT'); bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'nature.glb'), export_format='GLB', export_yup=True, export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='NONE', export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=True)
sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x, sc.render.resolution_y = 1800, 760; sc.view_settings.look = 'AgX - Punchy'; w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.55, .68, .80, 1); bg.inputs[1].default_value = .7
l = bpy.data.lights.new('s', 'SUN'); l.energy = 4.5; l.color = (1, .87, .7); l.angle = .02; lo = bpy.data.objects.new('s', l); lo.rotation_euler = (.75, .25, .7); sc.collection.objects.link(lo)
show = ['oak0-0', 'oak1-0', 'birch0-0', 'spruce0-0', 'spruce1-0', 'thorn0-0', 'bush0-0', 'rock0-0', 'rock2-0', 'oak0-1', 'spruce0-1']
for n, o in S.items(): o.hide_render = n not in show
for i, n in enumerate(show): S[n].location = (i * .72 - 3.6, 0, 0); S[n].scale = [.42] * 3 if n.startswith(('bush', 'rock')) else [1] * 3; S[n].scale = [v * (.6 if n.startswith('rock') else 1) for v in S[n].scale]
me = bpy.data.meshes.new('g'); me.from_pydata([(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [], [(0, 1, 2, 3)]); gr = bpy.data.objects.new('g', me); sc.collection.objects.link(gr); gm = bpy.data.materials.new('g'); gm.use_nodes = True; next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs[0].default_value = (.16, .17, .06, 1); me.materials.append(gm)
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.lens = 50; cam.location = (0, -10.6, 1.2); cam.rotation_euler = (1.50, 0, 0); sc.render.filepath = os.path.join(out, 'nature.png'); bpy.ops.render.render(write_still=True)
