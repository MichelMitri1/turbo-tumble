"""Zero Hour's soldier and first-person arms, from the CC0 MakeHuman body.
  Blender -b --factory-startup -P tools/blender/zh/soldier.py -- [--shot]
The body is re-posed onto the rest pose of the animation rig (assets-src/zero-hour/src/swat.glb), keeping its own
arm and spine lengths, then dressed: fatigues, plate carrier, pouches, helmet, boots, gloves.
Writes raw/{soldier-op,arms}.glb + wear maps, and blend/*.blend."""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..')); OUT = os.path.join(ROOT, 'assets-src', 'zero-hour')
RAW, BL, SH = (os.path.join(OUT, d) for d in ('raw', 'blend', 'shots'))
SHOT = '--shot' in sys.argv
SCALE = 1.034
MAT = {  # name: colour (linear), rough, metal
    'uniform': ((0.16, 0.15, 0.115), 0.92, 0), 'gear': ((0.055, 0.052, 0.042), 0.9, 0), 'webbing': ((0.035, 0.034, 0.03), 0.95, 0), 'boot': ((0.045, 0.036, 0.027), 0.75, 0),
    'glove': ((0.030, 0.030, 0.029), 0.82, 0), 'guard': ((0.018, 0.018, 0.019), 0.5, 0), 'helmet': ((0.07, 0.068, 0.055), 0.7, 0), 'mask': ((0.022, 0.023, 0.025), 0.95, 0),
    'skinface': ((0.42, 0.24, 0.17), 0.6, 0), 'lens': ((0.012, 0.014, 0.018), 0.08, 0.2), 'hard': ((0.02, 0.02, 0.021), 0.45, 0.1), 'patch': ((0.2, 0.2, 0.2), 0.9, 0),
}


def mat(n):
    m = bpy.data.materials.get(n)
    if not m:
        m = bpy.data.materials.new(n); m.use_nodes = True; c, r, k = MAT[n]; b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = k; m.diffuse_color = (*[min(1, v * 2.2) ** 0.65 for v in c], 1); m.roughness = r
    return m


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, 'src', 'human.glb')); ha = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); hm = next(o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.vertices) > 5000)
for o in list(bpy.data.objects):
    if o.name.startswith('Icosphere'): bpy.data.objects.remove(o)
ha.name = 'H'
bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, 'src', 'swat.glb')); sa = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and o.name != 'H')
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not hm: bpy.data.objects.remove(o)
bpy.context.view_layer.update()


def rest(a):
    out = {}
    for b in a.data.bones:
        m = a.matrix_world @ b.matrix_local; out[b.name] = (m.to_quaternion().to_matrix(), m.translation.copy(), b.parent.name if b.parent else None)
    return out


H, S = rest(ha), rest(sa)
# ---- new joint positions: legs and hips from the animation rig, everything above from the body
P = {}
LEG = ('UpperLeg', 'LowerLeg', 'Foot', 'PT', 'Root', 'Body', 'Hips')
FINGER = ('Index', 'Middle', 'Ring', 'Pinky', 'Thumb')
def hand_map(s):
    """One rotation for a whole hand, so it keeps its natural shape: fingers in line with the forearm, palm down.
    (Taking each finger bone's angle from the old rig bent the fingers sideways, differently left and right.)"""
    if s in HM: return HM[s]
    def basis(f, n):
        f = f.normalized(); n = (n - f * n.dot(f)).normalized(); return Matrix((f, n, f.cross(n))).transposed()
    w = H['Wrist' + s][1]; f = H['Middle1' + s][1] - w; n = f.cross(H['Index1' + s][1] - H['Pinky1' + s][1])
    if n.dot(H['Thumb3' + s][1] - H['Index1' + s][1]) < 0: n = -n                      # the thumb rests on the palm's side
    HM[s] = basis(place('Wrist' + s) - place('LowerArm' + s), Vector((0, 0, -1))) @ basis(f, n).transposed()
    return HM[s]
HM = {}
def place(n):
    if n in P: return P[n]
    if n.startswith(FINGER): s = n[-2:]; P[n] = place('Wrist' + s) + hand_map(s) @ (H[n][1] - H['Wrist' + s][1]) * SCALE; return P[n]
    if n.startswith(LEG): P[n] = S[n][1].copy(); return P[n]
    par = S[n][2]; loc = H[par][0].transposed() @ (H[n][1] - H[par][1])      # the joint in its parent's frame
    P[n] = place(par) + S[par][0] @ loc * SCALE
    return P[n]
for n in S:
    if n in H: place(n)
for n in ('Index4', 'Middle4', 'Ring4', 'Pinky4'):
    for s in '.L', '.R': P[n + s] = place(n + s) if n + s in H else P[n[:-1] + '3' + s]
# ---- re-pose the mesh (scale along the way; legs stretch a touch to the rig's joints)
M = {}
for n in H:
    if n not in S: continue
    k = SCALE
    r = hand_map(n[-2:]) if n.startswith(FINGER + ('Wrist',)) else S[n][0] @ H[n][0].transposed()
    M[n] = Matrix.Translation(P[n]) @ r.to_4x4() @ Matrix.Scale(k, 4) @ Matrix.Translation(-H[n][1])
names = {g.index: g.name for g in hm.vertex_groups}
co = []; W = []
for v in hm.data.vertices:
    p = hm.matrix_world @ v.co; q = Vector(); t = 0; w = {}
    for g in v.groups:
        n = names[g.group]
        if n in M and g.weight > 0.004: q += (M[n] @ p) * g.weight; t += g.weight; w[n] = g.weight
    co.append(q / t if t else p); W.append({n: x / t for n, x in w.items()} if t else {'Hips': 1})
polys = [tuple(p.vertices) for p in hm.data.polygons]
pm = [hm.data.materials[p.material_index].name for p in hm.data.polygons]
bpy.data.objects.remove(hm); bpy.data.objects.remove(ha)
keep = [i for i, m in enumerate(pm) if m.startswith('skin')]
polys = [polys[i] for i in keep]
# weld the UV seams
key = {}; remap = {}
nco, nW = [], []
for i, p in enumerate(co):
    k = tuple(round(c, 5) for c in p)
    if k not in key: key[k] = len(nco); nco.append(p); nW.append(W[i])
    remap[i] = key[k]
polys = [t for t in (tuple(remap[i] for i in p) for p in polys) if len(set(t)) == len(t)]
co, W = nco, nW
dom = [max(w, key=w.get) for w in W]
used = sorted({i for p in polys for i in p}); print('[op] body', len(used), 'verts, height', round(max(co[i].z for i in used), 3), 'feet', round(min(co[i].z for i in used), 3))

# ---------------------------------------------------------------- armature with the new joints
bpy.context.view_layer.objects.active = sa; sa.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
inv = sa.matrix_world.inverted()
for eb in sa.data.edit_bones:
    if eb.name in P:
        l = max(0.02, eb.length); m = S[eb.name][0].to_4x4(); m.translation = P[eb.name]; eb.use_connect = False
for eb in sa.data.edit_bones: eb.use_connect = False
for eb in sa.data.edit_bones:
    if eb.name in P:
        l = eb.length; m = S[eb.name][0].to_4x4(); m.translation = P[eb.name]; eb.matrix = inv @ m; eb.length = l
bpy.ops.object.mode_set(mode='OBJECT')
if sa.animation_data: sa.animation_data_clear()
for a in list(bpy.data.actions): bpy.data.actions.remove(a)


# ---------------------------------------------------------------- mesh helpers
def make(name, verts, faces, weights, material, smooth=True):
    ids = sorted({i for f in faces for i in f}); m = {i: k for k, i in enumerate(ids)}
    me = bpy.data.meshes.new(name); me.from_pydata([verts[i] for i in ids], [], [[m[i] for i in f] for f in faces]); me.materials.append(mat(material))
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    for p in me.polygons: p.use_smooth = smooth
    g = {}
    for i in ids:
        for n, w in weights[i].items():
            if n not in g: g[n] = o.vertex_groups.new(name=n)
            g[n].add([m[i]], w, 'REPLACE')
    return o


def apply(o):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); o.modifiers.clear(); o.data = me; return o


def subdiv(o, n=1):
    m = o.modifiers.new('s', 'SUBSURF'); m.levels = m.render_levels = n; m.boundary_smooth = 'PRESERVE_CORNERS'; return apply(o)


def push(o, f):
    """Move every vertex along its normal by f(position, normal, bone)."""
    vg = {g.index: g.name for g in o.vertex_groups}; me = o.data; ns = [v.normal.copy() for v in me.vertices]
    for v, n in zip(me.vertices, ns):
        b = max(v.groups, key=lambda g: g.weight, default=None); d = f(v.co, n, vg[b.group] if b else '')
        v.co += d if isinstance(d, Vector) else n * d
    me.update(); return o


def faces_where(f): return [p for p in polys if f(sum((co[i] for i in p), Vector()) / len(p), [dom[i] for i in p])]


def fbm(p, f, o=3): return noise.fractal(p * f, 0.9, 2.1, o)


def rigid(o, bone):
    o.vertex_groups.clear(); g = o.vertex_groups.new(name=bone); g.add(range(len(o.data.vertices)), 1, 'REPLACE'); return o


def rbox(name, c, size, material, bone, rot=None, bev=0.008, seg=2, taper=0.0, puff=0.0):
    """A soft box (pouch, pad): size (x, y, z), rotated about its centre."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    if puff: bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=2, use_grid_fill=True)
    for v in bm.verts:
        q = v.co.copy(); s = 1 - taper * (0.5 - q.z)
        if puff: r = 1 - max(abs(q.x), abs(q.z)) * 2; v.co.y += math.copysign(puff * r, q.y) / max(size[1], 1e-3) if abs(q.y) > 0.49 else 0
        v.co = Vector((v.co.x * size[0] * s, v.co.y * size[1], v.co.z * size[2]))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(mat(material))
    m = o.modifiers.new('b', 'BEVEL'); m.width = bev; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = 0.6; apply(o)
    o.data.transform((Matrix.Translation(c) @ (rot.to_4x4() if rot else Matrix.Identity(4))))
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=0.7); return rigid(o, bone)


def surface_frame(tree, origin, direction, off=0.0):
    """Where a ray hits the clothes: position and a rotation whose -y points out of the surface, z up."""
    h, n, _, _ = tree.ray_cast(origin, direction)
    if h is None: h, n = origin + direction * 0.2, -direction
    y = -n.normalized(); z = (Vector((0, 0, 1)) - y * y.z).normalized(); x = y.cross(z)
    return h + n * off, Matrix((x, y, z)).transposed()


# ---------------------------------------------------------------- clothes
ARM = ('UpperArm', 'LowerArm'); HAND = ('Wrist', 'Index', 'Middle', 'Ring', 'Pinky', 'Thumb')
wristx = abs(P['Wrist.R'].x); elbx = abs(P['LowerArm.R'].x); knee = P['LowerLeg.L'].z; hip = P['UpperLeg.L'].z; neckz = P['Neck'].z; headz = P['Head'].z


def folds(p, n, b):
    """Cloth: a loose offset plus creases that bunch at elbows, knees, waist and boots."""
    if b.startswith(ARM):
        a = abs(p.x); near = math.exp(-((a - elbx) / 0.06) ** 2) + 0.9 * math.exp(-((a - wristx + 0.05) / 0.05) ** 2) + 0.4 * math.exp(-((a - 0.24) / 0.05) ** 2)
        r = noise.noise(Vector((p.x * 34, p.y * 9, p.z * 9))) ; loose = 0.008 + 0.006 * math.exp(-((a - elbx) / 0.1) ** 2)
        if a > wristx - 0.035: loose *= max(0.25, (wristx + 0.005 - a) / 0.04)
        return loose + r * (0.0022 + 0.006 * near) + 0.0012 * fbm(p, 40)
    if b.startswith(('UpperLeg', 'LowerLeg', 'Foot')):
        near = math.exp(-((p.z - knee) / 0.07) ** 2) + 1.2 * math.exp(-((p.z - 0.25) / 0.06) ** 2) + 0.7 * math.exp(-((p.z - hip + 0.05) / 0.06) ** 2)
        r = noise.noise(Vector((p.x * 9, p.y * 9, p.z * 30))); loose = 0.020 + 0.016 * math.exp(-((p.z - 0.27) / 0.07) ** 2) + 0.008 * math.exp(-((p.z - knee + 0.05) / 0.12) ** 2)
        if abs(p.x) < 0.03: loose *= 0.4
        return loose + r * (0.003 + 0.0085 * near) + 0.0015 * fbm(p, 35)
    r = noise.noise(Vector((p.x * 9, p.y * 9, p.z * 22))); return 0.013 + r * 0.004 + 0.002 * fbm(p, 25)


def cloth_faces(c, d):
    if any(x.startswith(HAND) for x in d) and abs(c.x) > wristx - 0.004: return False
    if any(x == 'Head' for x in d) or c.z > neckz + 0.03 and abs(c.x) < 0.14: return False
    return c.z > 0.16 or abs(c.x) > 0.3


def cut(o, point, normal):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=point, plane_no=normal, clear_outer=True); bm.to_mesh(o.data); bm.free(); o.data.update(); return o


shirt = make('fatigues', co, faces_where(cloth_faces), W, 'uniform'); g = shirt.vertex_groups.new(name='_smooth')
for v in shirt.data.vertices: g.add([v.index], max(0, min(1, (1.42 - v.co.z) / 0.1)) if abs(v.co.x) < 0.3 else 0.35, 'REPLACE')
m = shirt.modifiers.new('sm', 'SMOOTH'); m.factor = 0.5; m.iterations = 14; m.vertex_group = '_smooth'; apply(shirt); shirt.vertex_groups.remove(shirt.vertex_groups['_smooth'])
subdiv(shirt, 1); cut(shirt, Vector((0, 0, 0.205)), Vector((0, 0, -1))); push(shirt, folds)
bvh = BVHTree.FromObject(shirt, bpy.context.evaluated_depsgraph_get())
parts = [shirt]
# boots: a lofted shaft and foot on a lugged sole
def loft(name, secs, material, n=20):
    """secs: (centre, half width, half depth, x axis, y axis, squareness)"""
    bm = bmesh.new(); rows = []
    for c, rx_, ry_, ax_, ay_, sq in secs:
        r = []
        for k in range(n):
            t = 2 * math.pi * k / n; cc, si = math.cos(t), math.sin(t); r.append(bm.verts.new(Vector(c) + Vector(ax_) * (math.copysign(abs(cc) ** sq, cc) * rx_) + Vector(ay_) * (math.copysign(abs(si) ** sq, si) * ry_)))
        rows.append(r)
    for r, q in zip(rows, rows[1:]):
        for k in range(n): bm.faces.new((r[k], r[(k + 1) % n], q[(k + 1) % n], q[k]))
    bm.faces.new(rows[0][::-1]); bm.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat(material)); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=0.9); return o


X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
for s, sx in ((1, '.L'), (-1, '.R')):
    an = [co[i] for i in used if 0.10 < co[i].z < 0.13 and co[i].x * s > 0]; cx = sum(p.x for p in an) / len(an); ay = sum(p.y for p in an) / len(an); y0 = ay - 0.185
    o = loft('shaft', [((cx, ay, 0.045), 0.040, 0.050, X, Y, 1), ((cx, ay - 0.004, 0.09), 0.041, 0.056, X, Y, 1), ((cx, ay, 0.13), 0.043, 0.054, X, Y, 1), ((cx, ay + 0.002, 0.18), 0.050, 0.058, X, Y, 1), ((cx, ay + 0.002, 0.225), 0.056, 0.062, X, Y, 1), ((cx, ay + 0.002, 0.236), 0.054, 0.060, X, Y, 1)], 'boot'); rigid(o, 'Foot' + sx)
    lg = o.vertex_groups.new(name='LowerLeg' + sx); fg = o.vertex_groups['Foot' + sx]
    for v in o.data.vertices: w = max(0, min(1, (v.co.z - 0.1) / 0.09)); lg.add([v.index], w, 'REPLACE'); fg.add([v.index], 1 - w, 'REPLACE')
    parts.append(o)
    parts.append(rigid(loft('foot', [((cx, ay + 0.068, 0.052), 0.026, 0.030, X, Z, 0.8), ((cx, ay + 0.052, 0.054), 0.037, 0.038, X, Z, 0.8), ((cx, ay, 0.060), 0.040, 0.050, X, Z, 0.9), ((cx + s * 0.003, ay - 0.06, 0.056), 0.043, 0.045, X, Z, 0.9), ((cx + s * 0.007, ay - 0.115, 0.045), 0.049, 0.034, X, Z, 0.85), ((cx + s * 0.006, ay - 0.155, 0.041), 0.046, 0.030, X, Z, 0.8), ((cx + s * 0.003, ay - 0.182, 0.036), 0.032, 0.022, X, Z, 0.8)], 'boot'), 'Foot' + sx))
    pts = []
    for k in range(26):
        t = 2 * math.pi * k / 26; c, si = math.cos(t), math.sin(t); y = ay - 0.06 + 0.139 * math.copysign(abs(si) ** 0.85, si); f = max(0, min(1, (ay - 0.03 - y) / 0.08)); w = 0.041 + 0.012 * f; pts.append((cx + math.copysign(abs(c) ** 0.7, c) * w + s * 0.006 * f, y))
    bm = bmesh.new(); lo = [bm.verts.new((x, y, 0.0)) for x, y in pts]; up = [bm.verts.new((x, y, 0.027)) for x, y in pts]; bm.faces.new(lo[::-1]); bm.faces.new(up)
    for k in range(26): bm.faces.new((lo[k], lo[(k + 1) % 26], up[(k + 1) % 26], up[k]))
    me = bpy.data.meshes.new('sole'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.materials.append(mat('guard')); o = bpy.data.objects.new('sole', me); bpy.context.collection.objects.link(o); rigid(o, 'Foot' + sx); parts.append(o)
    p, r = surface_frame(bvh, Vector((s * 0.6, P['UpperLeg.L'].y, (hip + knee) / 2 - 0.02)), Vector((-s, 0, 0)), 0.006); parts.append(rbox('cargo', p, (0.13, 0.03, 0.17), 'uniform', 'UpperLeg' + sx, r, 0.01, 2, 0, 0.005)); parts.append(rbox('cargoflap', p + Vector((s * 0.006, 0, 0.068)), (0.136, 0.03, 0.045), 'uniform', 'UpperLeg' + sx, r, 0.007, 2))
    # laces and a knee pad
    for k in range(5): parts.append(rbox('lace', Vector((cx, ay - 0.095 + k * 0.012, 0.083 + k * 0.021)), (0.05, 0.007, 0.0055), 'webbing', 'Foot' + sx, Matrix.Rotation(-0.9 + k * 0.18, 3, 'X'), 0.002, 1))
    p, r = surface_frame(bvh, Vector((P['LowerLeg.L'].x * s, -0.6, knee - 0.012)), Vector((0, 1, 0)), 0.012); parts.append(rbox('kneepad', p, (0.125, 0.032, 0.155), 'guard', 'LowerLeg' + sx, r, 0.014, 3, 0.0, 0.016))
    parts.append(rbox('kneestrap', Vector((P['LowerLeg.L'].x * s, P['LowerLeg.L'].y, knee - 0.05)), (0.155, 0.16, 0.024), 'webbing', 'LowerLeg' + sx, None, 0.05, 4))
# plate carrier: the torso of the shirt lifted off the body, with a hem
lo_z, hi_z = P['Abdomen'].z + 0.05, P['UpperArm.L'].z + 0.035
def sheet(name, grid, off, thick, material, closed=False):
    """A thick cloth panel over a grid of (point, outward direction); the grid is smoothed so it lies flat like a plate."""
    R_, C_ = len(grid), len(grid[0]); g = [[q[0].copy() for q in r] for r in grid]
    for _ in range(12):
        g = [[g[i][j] if (i in (0, R_ - 1)) and not closed and j in (0, C_ - 1) else (g[max(0, i - 1)][j] + g[min(R_ - 1, i + 1)][j] + g[i][(j - 1) % C_ if closed else max(0, j - 1)] + g[i][(j + 1) % C_ if closed else min(C_ - 1, j + 1)]) / 4 for j in range(C_)] for i in range(R_)]
        for i in range(R_):
            for j in range(C_): d = grid[i][j][1]; g[i][j] = grid[i][j][0] + d * max(0, (g[i][j] - grid[i][j][0]).dot(d))
    bm = bmesh.new(); vs = [[bm.verts.new(g[i][j] + grid[i][j][1] * off) for j in range(C_)] for i in range(R_)]
    for i in range(R_ - 1):
        for j in range(C_ if closed else C_ - 1): bm.faces.new((vs[i][j], vs[i][(j + 1) % C_], vs[i + 1][(j + 1) % C_], vs[i + 1][j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat(material)); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    f0 = o.data.polygons[0]; flip = f0.normal.dot(grid[0][0][1]) < 0
    if flip: o.data.flip_normals()
    m = o.modifiers.new('so', 'SOLIDIFY'); m.thickness = thick; m.offset = 1; m = o.modifiers.new('b', 'BEVEL'); m.width = 0.006; m.segments = 2; m.limit_method = 'ANGLE'; m.angle_limit = 1.0; apply(o)
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=1.0); return o


def hit(o, d):
    h, n, _, _ = bvh.ray_cast(o, d); q = o.copy()
    while h is None and abs(q.x) > 0.02: q.x *= 0.93; h, n, _, _ = bvh.ray_cast(q, d); h = h and Vector((o.x, h.y, o.z))      # past the body's side: carry the last depth outwards
    return h or o + d * 0.45


plates = []
for d, nm in ((Vector((0, 1, 0)), 'front'), (Vector((0, -1, 0)), 'back')):
    grid = []
    for i in range(15):
        v = i / 14; z = lo_z + (hi_z - 0.045 - lo_z) * v; w = 0.142 - 0.05 * max(0, (v - 0.68) / 0.32) - 0.012 * max(0, (0.08 - v) / 0.08); grid.append([(hit(Vector((x, -0.6 * d.y, z)), d), -d) for x in [w * (2 * j / 12 - 1) for j in range(13)]])
    o = sheet(nm, grid, 0.008, 0.026, 'gear'); o.vertex_groups.clear(); a_, b_ = o.vertex_groups.new(name='Torso'), o.vertex_groups.new(name='Chest')
    for v in o.data.vertices: w = max(0, min(1, (v.co.z - P['Torso'].z) / max(0.05, P['Chest'].z - P['Torso'].z))); a_.add([v.index], 1 - w, 'REPLACE'); b_.add([v.index], w, 'REPLACE')
    plates.append(o)
grid = [[(hit(Vector((0, P['Torso'].y, z)) + dv * 0.7, -dv), dv) for dv in [Vector((math.cos(2 * math.pi * k / 40), math.sin(2 * math.pi * k / 40), 0)) for k in range(40)]] for z in [lo_z + 0.012 + 0.135 * i / 5 for i in range(6)]]
plates.append(rigid(sheet('cummerbund', grid, 0.003, 0.012, 'gear', True), 'Torso'))
for s in (-1, 1):
    pc = Vector((0, P['Chest'].y, hi_z - 0.09)); grid = []
    for i in range(17):
        a_ = math.pi * (i / 16) ; dv = Vector((0, -math.cos(a_), math.sin(a_))); grid.append([(hit(pc + Vector((s * x, 0, 0)) + dv * 0.6, -dv), dv) for x in (0.072, 0.088, 0.104, 0.12)])
    plates.append(rigid(sheet('shoulder', grid, 0.006, 0.016, 'gear'), 'Chest'))
parts += plates; dup = [p.copy() for p in plates]
for q in dup: q.data = q.data.copy(); bpy.context.collection.objects.link(q)
bpy.ops.object.select_all(action='DESELECT')
for q in dup: q.select_set(True)
bpy.context.view_layer.objects.active = dup[0]; bpy.ops.object.join(); vest = bpy.context.view_layer.objects.active
vb = BVHTree.FromObject(vest, bpy.context.evaluated_depsgraph_get()); mid = (lo_z + hi_z) / 2; bpy.data.objects.remove(vest)
front = lambda x, z, off=0.0: surface_frame(vb, Vector((x, -0.6, z)), Vector((0, 1, 0)), off)
back = lambda x, z, off=0.0: surface_frame(vb, Vector((x, 0.6, z)), Vector((0, -1, 0)), off)
for z in [lo_z + 0.03 + i * 0.03 for i in range(9)]:      # MOLLE webbing rows, front and back
    for fn in (front, back):
        for x in (-0.075, -0.025, 0.025, 0.075): p, r = fn(x, z, 0.0012); parts.append(rbox('molle', p, (0.052, 0.004, 0.017), 'webbing', 'Chest' if z > P['Chest'].z else 'Torso', r, 0.0012, 1))
for k, x in enumerate((-0.079, 0.0, 0.079)):                # three rifle magazine pouches, a mag top in each
    p, r = front(x, lo_z + 0.072, 0.02); parts.append(rbox('pouch', p, (0.072, 0.042, 0.135), 'gear', 'Torso', r, 0.009, 2, 0.03, 0.004)); parts.append(rbox('flap', p + r @ Vector((0, -0.006, 0.036)), (0.076, 0.04, 0.05), 'webbing', 'Torso', r, 0.007, 2)); parts.append(rbox('mag', p + r @ Vector((0, 0.004, 0.075)), (0.056, 0.022, 0.04), 'hard', 'Torso', r, 0.004, 1))
p, r = front(-0.05, hi_z - 0.115, 0.012); parts.append(rbox('admin', p, (0.105, 0.026, 0.075), 'gear', 'Chest', r, 0.007, 2, 0, 0.003)); p, r = front(0.055, hi_z - 0.11, 0.003); parts.append(rbox('patch', p, (0.07, 0.004, 0.042), 'patch', 'Chest', r, 0.001, 1))
p, r = front(0.105, hi_z - 0.13, 0.018); parts.append(rbox('radio', p, (0.05, 0.036, 0.125), 'hard', 'Chest', r, 0.006, 2)); parts.append(rbox('antenna', p + Vector((0.012, 0, 0.13)), (0.008, 0.008, 0.16), 'hard', 'Chest', None, 0.003, 1))
p, r = back(0, mid + 0.03, 0.038); parts.append(rbox('pack', p, (0.225, 0.08, 0.31), 'gear', 'Chest', r, 0.022, 3, 0.05, 0.014)); parts.append(rbox('packpocket', p + r @ Vector((0, -0.045, -0.055)), (0.17, 0.04, 0.14), 'gear', 'Chest', r, 0.012, 2, 0, 0.006))
for s in (-1, 1):
    parts.append(rbox('strap', p + r @ Vector((s * 0.06, -0.045, 0.05)), (0.022, 0.012, 0.2), 'webbing', 'Chest', r, 0.002, 1)); h, n, _, _ = vb.ray_cast(Vector((s * 0.6, -0.03, lo_z + 0.08)), Vector((-s, 0, 0)))
    if h: parts.append(rbox('side', h + Vector((s * 0.016, 0, 0)), (0.04, 0.12, 0.12), 'gear', 'Torso', None, 0.01, 2, 0, 0.0))
# belt, holster, dump pouch
bz = P['Hips'].z + 0.075; ring = []
for k in range(40):
    a = 2 * math.pi * k / 40; d = Vector((math.cos(a), math.sin(a), 0)); h, n, _, _ = bvh.ray_cast(Vector((0, P['Hips'].y, bz)) + d * 0.6, -d); ring.append((h or Vector((0, P['Hips'].y, bz)) + d * 0.17) + d * 0.009)
bm = bmesh.new(); L = [[bm.verts.new(q + Vector((0, 0, z)) + (q - Vector((0, P['Hips'].y, q.z))).normalized() * e) for q in ring] for z, e in ((-0.024, -0.012), (-0.024, 0), (0.024, 0), (0.024, -0.012))]
for a, b in zip(L, L[1:]):
    for k in range(40): bm.faces.new((a[k], a[(k + 1) % 40], b[(k + 1) % 40], b[k]))
me = bpy.data.meshes.new('belt'); bm.to_mesh(me); bm.free(); me.materials.append(mat('webbing')); o = bpy.data.objects.new('belt', me); bpy.context.collection.objects.link(o); parts.append(rigid(o, 'Hips'))
bel = lambda a, z=0.0, off=0.02: surface_frame(bvh, Vector((math.cos(a) * 0.6, P['Hips'].y + math.sin(a) * 0.6, bz + z)), Vector((-math.cos(a), -math.sin(a), 0)), off)
for a, sz in ((-0.55, (0.06, 0.045, 0.09)), (0.35, (0.1, 0.06, 0.13)), (1.2, (0.09, 0.05, 0.1)), (2.0, (0.09, 0.05, 0.1)), (-2.5, (0.05, 0.04, 0.085)), (-2.15, (0.05, 0.04, 0.085))): p, r = bel(a, -0.02); parts.append(rbox('beltpouch', p, sz, 'gear', 'Hips', r, 0.009, 2, 0, 0.004))
p, r = surface_frame(bvh, Vector((-0.6, P['UpperLeg.R'].y - 0.01, hip - 0.12)), Vector((1, 0, 0)), 0.02); parts.append(rbox('holster', p, (0.06, 0.042, 0.2), 'hard', 'UpperLeg.R', r, 0.009, 2, 0.1)); parts.append(rbox('holgrip', p + Vector((0, 0.03, 0.115)), (0.03, 0.045, 0.085), 'hard', 'UpperLeg.R', Matrix.Rotation(0.3, 3, 'X'), 0.007, 2)); parts.append(rbox('legstrap', Vector((P['UpperLeg.R'].x, P['UpperLeg.R'].y - 0.012, hip - 0.17)), (0.205, 0.205, 0.026), 'webbing', 'UpperLeg.R', None, 0.07, 5))
# ---- head: balaclava, eyes, helmet, goggles, headset
hv = [co[i] for i in used if dom[i] == 'Head']; top = max(p.z for p in hv); fy = min(p.y for p in hv); cy = (min(p.y for p in hv if p.z > top - 0.12) + max(p.y for p in hv)) / 2; hw = max(abs(p.x) for p in hv if p.z > top - 0.1); eye = top - 0.112
is_eye = lambda c: abs(c.z - eye) < 0.017 and c.y < cy - 0.03 and abs(c.x) < 0.062
headf = faces_where(lambda c, d: any(x in ('Head', 'Neck') for x in d) and c.z > neckz - 0.03 and c.z < top - 0.035 or (c.z > neckz + 0.0 and c.z < top - 0.035 and abs(c.x) < 0.12))
mask = make('mask', co, [f for f in headf if not is_eye(sum((co[i] for i in f), Vector()) / len(f))], W, 'mask'); m = mask.modifiers.new('d', 'DECIMATE'); m.ratio = 0.24; apply(mask); push(mask, lambda p, n, b: 0.0045 + 0.002 * noise.noise(Vector((p.x * 20, p.y * 20, p.z * 60))) * (p.z < headz + 0.03)); parts.append(mask)
face = make('face', co, [f for f in headf if abs((sum((co[i] for i in f), Vector()) / len(f)).z - eye) < 0.03 and (sum((co[i] for i in f), Vector()) / len(f)).y < cy], W, 'skinface'); m = face.modifiers.new('d', 'DECIMATE'); m.ratio = 0.2; apply(face); parts.append(face)


def shell(name, material, rx, ry, rz, c, keepf, n=(40, 22), thick=0.007):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=n[0], v_segments=n[1], radius=1)
    for v in bm.verts: v.co = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz)) + c
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keepf(f.calc_center_median())], context='FACES'); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(mat(material)); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    m = o.modifiers.new('s', 'SOLIDIFY'); m.thickness = thick; m.offset = -1; apply(o)
    for p in o.data.polygons: p.use_smooth = True
    o.data.set_sharp_from_angle(angle=0.8); return rigid(o, 'Head')


hc = Vector((0, cy + 0.004, top - 0.088)); rx, ry, rz = hw + 0.026, (max(p.y for p in hv) - min(p.y for p in hv if p.z > top - 0.1)) / 2 + 0.026, 0.118
def helm(c):
    q = c - hc; line = 0.004 + 0.02 * (q.y < -0.05) - 0.034 * max(0, min(1, (q.y - 0.02) / 0.05)); return q.z > line
parts.append(shell('helmet', 'helmet', rx, ry, rz, hc, helm)); parts.append(shell('cover', 'helmet', rx + 0.0025, ry + 0.0025, rz + 0.0025, hc, lambda c: helm(c) and (c - hc).z > 0.03 and int((math.atan2((c - hc).x, -(c - hc).y) + math.pi) / 0.785) % 2 == 0, (40, 22), 0.003))
parts.append(rbox('shroud', hc + Vector((0, -ry - 0.001, 0.05)), (0.04, 0.014, 0.045), 'hard', 'Head', Matrix.Rotation(-0.35, 3, 'X'), 0.004, 2)); parts.append(rbox('counter', hc + Vector((0, ry + 0.004, 0.018)), (0.075, 0.026, 0.05), 'gear', 'Head', Matrix.Rotation(0.2, 3, 'X'), 0.008, 2))
for s in (-1, 1):
    parts.append(rbox('rail', hc + Vector((s * (rx + 0.002), 0.005, 0.026)), (0.01, 0.105, 0.022), 'hard', 'Head', Matrix.Rotation(s * -0.12, 3, 'Y'), 0.003, 2)); parts.append(rbox('ear', hc + Vector((s * (hw + 0.019), 0.012, -0.026)), (0.034, 0.066, 0.078), 'hard', 'Head', None, 0.014, 3)); parts.append(rbox('chin', hc + Vector((s * (hw - 0.012), -0.03, -0.078)), (0.005, 0.016, 0.085), 'webbing', 'Head', Matrix.Rotation(s * 0.28, 3, 'Y') @ Matrix.Rotation(-0.5, 3, 'X'), 0.002, 1))
gl = shell('goggles', 'lens', hw + 0.014, ry + 0.012, 0.06, Vector((0, cy, eye)), lambda c: abs(c.z - eye) < 0.026 and c.y < cy - 0.045, (44, 26), 0.004); parts.append(gl)
for z in (-0.028, 0.028): parts.append(shell('frame', 'hard', hw + 0.016, ry + 0.014, 0.09, Vector((0, cy, eye)), lambda c, z=z: abs(c.z - eye - z) < 0.0065 and c.y < cy - 0.03, (44, 44), 0.008))


# ---------------------------------------------------------------- hands (shared by the soldier and the first-person arms)
def hand_axis(s):
    f = (P['Middle2' + s] - P['Wrist' + s]).normalized(); side = P['Index2' + s] - P['Pinky2' + s]; n = f.cross(side).normalized(); return f, n if n.z < 0 else -n     # palm side: down in the T-pose
def glove(levels, detail):
    fs = faces_where(lambda c, d: abs(c.x) > wristx - 0.045); g = make('gloves', co, fs, W, 'glove')
    if levels: subdiv(g, levels)
    def f(p, n, b):
        a = abs(p.x); s = '.R' if p.x < 0 else '.L'; d = 0.0016
        if a < wristx + 0.012: d += 0.0035 + 0.0012 * math.sin(a * 420)                   # cuff
        if detail:
            for j in ('2', '3'):
                for q in ('Index', 'Middle', 'Ring', 'Pinky'):
                    k = P[q + j + s]; e = math.exp(-((p - k).length / 0.0105) ** 2)
                    if n.z > 0.35: d += (0.0042 if j == '2' else 0.0016) * e            # knuckle padding
            d += 0.0005 * noise.noise(p * 260) + 0.0009 * noise.noise(Vector((p.x * 90, p.y * 40, p.z * 40)))
        return d
    push(g, f)
    if detail:                                                                          # dark hard panel over the knuckles and back of the hand
        g.data.materials.append(mat('guard'))
        for pl in g.data.polygons:
            c = pl.center; s = '.R' if c.x < 0 else '.L'; k = P['Middle2' + s]; w = P['Wrist' + s]
            if pl.normal.z > 0.45 and abs(c.x) < abs(k.x) + 0.009 and abs(c.x) > abs(k.x) - 0.017: pl.material_index = 1
    return g


hg = glove(0, False); parts.append(hg)
print('[op] joints: upper arm', round((P['LowerArm.R'] - P['UpperArm.R']).length, 3), 'forearm', round((P['Wrist.R'] - P['LowerArm.R']).length, 3), 'hand', round((P['Middle2.R'] - P['Wrist.R']).length, 3))


def finish(name, objs, decimate=None, size=1024):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    if decimate: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = decimate; apply(o)
    return o


def rig(o):
    o.parent = sa; m = o.modifiers.new('a', 'ARMATURE'); m.object = sa
    # at most 4 influences, normalised
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4); bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)


def export(path, objs):
    bpy.ops.object.select_all(action='DESELECT'); sa.select_set(True)
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format='GLB', export_yup=True, export_apply=False, export_texcoords=True, export_normals=True, export_animations=False, export_skins=True, export_def_bones=False, export_all_influences=False)


def view(name, objs, cams):
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_cavity = True; sh.cavity_type = 'BOTH'; sc.display.render_aa = '8'; w = bpy.data.worlds.get('w') or bpy.data.worlds.new('w'); sc.world = w; w.color = (0.4, 0.4, 0.42)
    for ob in bpy.data.objects: ob.hide_render = ob not in objs
    cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); bpy.context.collection.objects.link(cam); cd.type = 'ORTHO'; sc.camera = cam; sc.render.resolution_x = 700; sc.render.resolution_y = 700
    for k, (d, c, s) in enumerate(cams): d = Vector(d).normalized(); cd.ortho_scale = s; cam.location = Vector(c) + d * 4; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(SH, f'{name}{k}.png'); bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build.py')).read().split('\nfor name in ids:')[0].replace("args = sys.argv[sys.argv.index('--') + 1:]", "args = ['none']").replace('ids = list(ALL) if', 'ids = [] if True else list(ALL) if')
ns = {'__file__': os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build.py')}; exec(compile(src, 'build.py', 'exec'), ns)

# ---- first-person arms: sleeves with real folds, padded gloves
AW = [{('UpperArm' + n[-2:] if n.startswith(('Shoulder', 'Chest', 'Torso', 'Neck')) else n): w for n, w in sorted(x.items(), key=lambda q: q[1])} for x in W]       # the first-person arms have no body behind them
sl = make('sleeves', co, faces_where(lambda c, d: 0.2 < abs(c.x) < wristx + 0.03 and any(x.startswith(ARM + ('Wrist', 'Shoulder')) for x in d)), [{('UpperArm.R' if co[i].x < 0 else 'UpperArm.L') if n.startswith('UpperArm') else n: w for n, w in x.items()} for i, x in enumerate(AW)], 'uniform'); subdiv(sl, 2); cut(sl, Vector((wristx - 0.004, 0, 0)), Vector((1, 0, 0))); cut(sl, Vector((0.004 - wristx, 0, 0)), Vector((-1, 0, 0)))
def sleeve(p, n, b):
    a = abs(p.x); s = 1 if p.x > 0 else -1; near = 0.35 + math.exp(-((a - elbx) / 0.07) ** 2) + 0.9 * math.exp(-((a - wristx + 0.075) / 0.05) ** 2)
    ph = noise.noise(Vector((p.x * 7, p.y * 14, p.z * 14))) * 2.4; r = noise.noise(Vector((p.x * 46 + ph, p.y * 11, p.z * 11))); r2 = 1 - abs(noise.noise(Vector((p.x * 24 - ph, p.y * 16 + 5, p.z * 16)))) * 2
    d = 0.010 + r * 0.0045 * near + max(0, r2) ** 3 * 0.0042 * near + 0.0004 * noise.noise(p * 300)
    e = wristx - 0.006 - a
    if e < 0.036: d = 0.0098 + 0.0012 * (e > 0.004) + 0.0004 * noise.noise(p * 200)                                # buttoned cuff, clear of the glove under it
    return d
push(sl, sleeve); ag = glove(1, True)
arms = finish('Arms', [sl, ag]); print('[op] arms', len(arms.data.polygons), 'faces')
for p in arms.data.polygons: p.use_smooth = True
soldier = finish('Soldier', parts); print('[op] soldier', sum(len(p.vertices) - 2 for p in soldier.data.polygons), 'tris')
for o, nm, target in ((arms, 'arms', 34000), (soldier, 'soldier-op', 15000)):
    t = sum(len(p.vertices) - 2 for p in o.data.polygons)
    for x in bpy.data.objects: x.hide_render = x is not o
    if t > target: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = target / t; m.use_collapse_triangulate = True; apply(o)
    ns['unwrap']([o]); ns['do_bake']([o], os.path.join(RAW, f'{nm}.png'))
if SHOT:
    view('soldier-op', [soldier], [((0.5, -1, 0.15), (0, 0, 0.93), 2.0), ((-0.6, 1, 0.2), (0, 0, 0.93), 2.0), ((0.35, -1, 0.05), (0, 0, 1.55), 0.75)]); h = P['Wrist.R']; view('arms', [arms], [((0, -0.4, 1), (h.x, h.y, h.z), 0.5), ((0, -0.5, -1), (h.x, h.y, h.z), 0.5)])
low = soldier.copy(); low.data = soldier.data.copy(); low.name = 'SoldierLow'; low.data.name = 'SoldierLow'; bpy.context.collection.objects.link(low); m = low.modifiers.new('d', 'DECIMATE'); m.ratio = 0.27; m.use_collapse_triangulate = True; apply(low)
for o in (soldier, low, arms): rig(o)
print('[op] soldier', len(soldier.data.polygons), 'low', len(low.data.polygons))
export(os.path.join(RAW, 'soldier-op.glb'), [soldier, low]); export(os.path.join(RAW, 'arms.glb'), [arms]); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BL, 'operator.blend'), compress=True)
