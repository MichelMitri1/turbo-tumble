"""Bloodwork people: Microsoft Rocketbox avatars (MIT) -> refined, game-ready characters.

  Blender -b --factory-startup -P tools/bloodwork/build-people.py -- <rocketbox dir> <id> [<id> ...]

Per person: welds and re-quads the mesh, one smoothing subdivision (eyes and lips keep their original
shape), four clean weights per vertex, three LODs, material maps (skin / cloth / leather separated from the
source colour + specular maps), then exports
  client/public/assets/bloodwork/people/<id>.glb    three LODs x three materials, skinned to 81 joints
  client/public/assets/bloodwork/people/<id>.json   joints, collision hulls, proportions (used by the simulation)
  client/public/assets/bloodwork/people/<id>-*.webp textures
  assets-src/bloodwork/people/<id>.blend            the editable source
"""
import bpy, bmesh, sys, os, json, math
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = os.path.join(ROOT, 'client/public/assets/bloodwork/people'); SRC = os.path.join(ROOT, 'assets-src/bloodwork/people')
PEOPLE = dict(m08='Male_Adult_08', m12='Male_Adult_12', m05='Male_Adult_05', m06='Male_Adult_06', m14='Male_Adult_14', f08='Female_Adult_08', f14='Female_Adult_14', f05='Female_Adult_05')

# Physics part -> (joint bone it hangs from, bones whose skin it carries).
S = lambda b: [b.replace('#', s) for s in 'LR']
PARTS = [('pelvis', 'Pelvis', ['Pelvis']), ('abdomen', 'Spine', ['Spine']), ('chest', 'Spine1', ['Spine1', 'Spine2', 'L Clavicle', 'R Clavicle']), ('head', 'Neck', ['Neck', 'Head', '*face'])]
for s in 'LR': PARTS += [(f'uarm{s}', f'{s} UpperArm', [f'{s} UpperArm']), (f'farm{s}', f'{s} Forearm', [f'{s} Forearm']), (f'hand{s}', f'{s} Hand', [f'{s} Hand', f'*{s} Finger'])]
for s in 'LR': PARTS += [(f'thigh{s}', f'{s} Thigh', [f'{s} Thigh']), (f'shin{s}', f'{s} Calf', [f'{s} Calf']), (f'foot{s}', f'{s} Foot', [f'{s} Foot', f'{s} Toe0'])]


def gl(v): return [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]  # Blender (z up, -y forward) -> game (y up, +z forward)


def load_img(path, size):
    im = bpy.data.images.load(path); im.colorspace_settings.name = 'Non-Color'
    if im.size[0] != size: im.scale(size, size)
    a = np.empty(size*size*4, np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im); return a.reshape(size, size, 4)


def save_img(name, a, q=88):
    h, w = a.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); f = os.path.join(OUT, name + '.webp')
    im.filepath_raw = f; im.file_format = 'WEBP'; im.save(filepath=f, quality=q); bpy.data.images.remove(im); return f


def blur(a, r):
    for ax in (0, 1):
        k = np.ones(2*r+1)/(2*r+1); a = np.apply_along_axis(lambda x: np.convolve(np.pad(x, r, mode='edge'), k, 'valid'), ax, a)
    return a


def fill_uv(me, polys, size):
    """Mask of the texture area covered by some polygons."""
    m = np.zeros((size, size), bool); uv = me.uv_layers[0].data
    for p in polys:
        t = np.array([uv[i].uv[:] for i in p.loop_indices])*size; lo = np.floor(t.min(0)).astype(int); hi = np.ceil(t.max(0)).astype(int)
        lo = np.clip(lo, 0, size-1); hi = np.clip(hi, 0, size-1); X, Y = np.meshgrid(np.arange(lo[0], hi[0]+1)+.5, np.arange(lo[1], hi[1]+1)+.5)
        for k in range(1, len(t)-1):
            a, b, c = t[0], t[k], t[k+1]; e = lambda p, q: (q[0]-p[0])*(Y-p[1])-(q[1]-p[1])*(X-p[0]); s = np.sign((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])) or 1
            m[lo[1]:hi[1]+1, lo[0]:hi[0]+1] |= (e(a, b)*s >= -1.2) & (e(b, c)*s >= -1.2) & (e(c, a)*s >= -1.2)
    return m


def build(raw, pid):
    d = os.path.join(raw, PEOPLE[pid]); bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=os.path.join(d, PEOPLE[pid] + '.fbx'))
    ob = [o for o in bpy.data.objects if o.type == 'MESH'][0]; arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    jo = {b.name.replace('Bip01 ', ''): arm.matrix_world @ b.head_local for b in arm.data.bones}; par = {b.name.replace('Bip01 ', ''): b.parent.name.replace('Bip01 ', '') if b.parent else None for b in arm.data.bones}
    pre = ob.data.materials[0].name.split('_')[0]
    me = ob.data; me.transform(ob.matrix_world); ob.parent = None; ob.matrix_world = Matrix(); ob.modifiers.clear()
    for v in ob.vertex_groups: v.name = v.name.replace('Bip01 ', '')
    for o in list(bpy.data.objects):
        if o is not ob: bpy.data.objects.remove(o)
    zmin = min(v.co.z for v in me.vertices); me.transform(Matrix.Translation((0, 0, -zmin)))
    for k in jo: jo[k] = jo[k] - Vector((0, 0, zmin))
    mi = {m.name.split('_', 1)[1]: i for i, m in enumerate(me.materials)}; kinds = [m.name.split('_', 1)[1] for m in me.materials]
    # Weights: at most four, normalised. Toe tips etc. keep their own bone.
    act = lambda o: (bpy.ops.object.select_all(action='DESELECT'), o.select_set(True), setattr(bpy.context.view_layer.objects, 'active', o))
    act(ob); bpy.ops.object.vertex_group_limit_total(limit=4); bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    names = [g.name for g in ob.vertex_groups]
    if me.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
    for p in me.polygons: p.use_smooth = True
    low = ob.copy(); low.data = me.copy(); bpy.context.collection.objects.link(low); low.name = f'{pid}_lod1'
    # LOD 0: quads, one Catmull-Clark level; eyes / lips / hair cards subdivided without smoothing so lids and lips still meet.
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.tris_convert_to_quads(face_threshold=.9, shape_threshold=.9); bpy.ops.object.mode_set(mode='OBJECT')
    ang = {}
    bm = bmesh.new(); bm.from_mesh(me); cr = bm.edges.layers.float.get('crease_edge') or bm.edges.layers.float.new('crease_edge')
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1.05: e[cr] = .45
    bm.to_mesh(me); bm.free()
    flat = ob.copy(); flat.data = me.copy(); bpy.context.collection.objects.link(flat)
    for o, t in ((ob, 'CATMULL_CLARK'), (flat, 'SIMPLE')):
        act(o); m = o.modifiers.new('sub', 'SUBSURF'); m.subdivision_type = t; m.levels = 1; m.uv_smooth = 'PRESERVE_BOUNDARIES'; m.use_limit_surface = False; bpy.ops.object.modifier_apply(modifier='sub')
    me = ob.data; fv = flat.data.vertices; ey = [jo['LEye'], jo['REye']]; lips = (jo['LMouthCorner'] + jo['RMouthCorner'])/2 + Vector((0, -.012, .004)); hair = set()
    for p in me.polygons:
        if p.material_index == mi.get('opacity', -1): hair.update(p.vertices)
    for v in me.vertices:
        q = fv[v.index].co; k = 1 if v.index in hair else max([0] + [1-min(1, max(0, ((q-e).length-.018)/.012)) for e in ey] + [1-min(1, max(0, ((q-lips).length-.026)/.014))])
        if k > 0: v.co = v.co.lerp(q, k)
    bpy.data.objects.remove(flat); ob.name = f'{pid}_lod0'
    act(ob); bpy.ops.object.vertex_group_limit_total(limit=4); bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    lo2 = low.copy(); lo2.data = low.data.copy(); bpy.context.collection.objects.link(lo2); lo2.name = f'{pid}_lod2'; act(lo2); m = lo2.modifiers.new('d', 'DECIMATE'); m.ratio = .36; bpy.ops.object.modifier_apply(modifier='d')
    act(lo2); bpy.ops.object.vertex_group_limit_total(limit=4); bpy.ops.object.vertex_group_normalize_all(lock_active=False)

    # ── who owns each vertex (for hulls and material classes)
    dom = [max(((g.weight, names[g.group]) for g in v.groups), default=(0, 'Pelvis'))[1] for v in low.data.vertices]
    face = {n for n in par if n and _under(n, 'Head', par)}
    def owns(bones, n):
        return any(n == b or (b == '*face' and n in face) or (b[0] == '*' and b != '*face' and n.startswith(b[1:])) for b in bones)
    parts = []; co = np.array([v.co[:] for v in low.data.vertices]); body_v = {i for p in low.data.polygons if p.material_index != mi.get('opacity', -1) for i in p.vertices}
    dirs = [Vector((math.cos(a*2.399963)*math.sqrt(1-z*z), math.sin(a*2.399963)*math.sqrt(1-z*z), z)) for a, z in ((i, 1-2*(i+.5)/54) for i in range(54))]
    for name, j, bones in PARTS:
        ids = [i for i in body_v if owns(bones, dom[i])]; o = np.array(jo[j][:]); P = co[ids]-o
        # Hands lie open: the hull of a half-closed hand is what meets the floor, so pull the finger tips in.
        c = P.mean(0); P = c + (P-c)*(.965 if not name.startswith('foot') else 1)
        pts = {int(np.argmax(P @ np.array(q[:]))) for q in dirs}; parts.append(dict(id=name, origin=gl(jo[j]), hull=[gl(P[i]) for i in sorted(pts)]))

    # ── textures
    tg = lambda k, t: os.path.join(d, f'{pre}_{k}_{t}.tga')
    bc = load_img(tg('body', 'color'), 2048); hc = load_img(tg('head', 'color'), 1024); bs = load_img(tg('body', 'specular'), 512)[..., :3].mean(-1)
    hand = [p for p in low.data.polygons if p.material_index == mi['body'] and any('Hand' in dom[i] or 'Finger' in dom[i] for i in p.vertices)]
    limb = [p for p in low.data.polygons if p.material_index == mi['body'] and any(k in dom[i] for i in p.vertices for k in ('Hand', 'Finger', 'Forearm', 'UpperArm', 'Neck', 'Clavicle', 'Head'))]
    sz = 512; small = bc[2::4, 2::4, :3]; hm = fill_uv(low.data, hand, sz); lm = fill_uv(low.data, limb, sz)
    ref = np.median(small[hm], 0); chroma = lambda a: a/(a.sum(-1, keepdims=True)+1e-3); dist = np.abs(chroma(small)-chroma(ref)).sum(-1) + .25*np.abs(small.sum(-1)-ref.sum())
    skin = np.where(hm, 1., np.where(lm, np.clip((.16-dist)/.06, 0, 1), 0)); skin = blur(skin, 2)
    foot = fill_uv(low.data, [p for p in low.data.polygons if p.material_index == mi['body'] and all(('Foot' in dom[i] or 'Toe' in dom[i]) for i in p.vertices)], sz); shoe = blur(foot.astype(float), 1)
    sp = (bs-np.percentile(bs, 5))/(np.percentile(bs, 97)-np.percentile(bs, 5)+1e-3)
    rough = np.clip(.88 - .16*np.clip(sp, 0, 1), .3, 1); rough = rough*(1-skin)+(.56-.1*np.clip(sp, 0, 1))*skin; rough = rough*(1-shoe)+(.62-.24*np.clip(sp, 0, 1))*shoe
    orm = np.ones((sz, sz, 4), np.float32); orm[..., 0] = shoe; orm[..., 1] = rough; orm[..., 2] = skin
    save_img(f'{pid}-body', bc, 86); save_img(f'{pid}-body-n', load_img(tg('body', 'normal'), 1024), 90); save_img(f'{pid}-body-m', orm, 90)
    save_img(f'{pid}-head', hc, 88); save_img(f'{pid}-head-n', load_img(tg('head', 'normal'), 1024), 90)
    if 'opacity' in mi: save_img(f'{pid}-hair', load_img(tg('opacity', 'color'), 512), 90)

    # ── materials in the .blend point at the shipped textures, so the source file opens looking like the game
    for i, k in enumerate(kinds):
        mt = bpy.data.materials.new(k); mt.use_nodes = True; nt = mt.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .7 if k == 'body' else .5
        def tx(suf, cs):
            f = os.path.join(OUT, f'{pid}-{suf}.webp'); n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(f, check_existing=True); n.image.colorspace_settings.name = cs; return n
        c = tx({'body': 'body', 'head': 'head'}.get(k, 'hair'), 'sRGB'); nt.links.new(c.outputs[0], b.inputs['Base Color'])
        if k == 'opacity': nt.links.new(c.outputs[1], b.inputs['Alpha'])
        else: t = tx(k + '-n', 'Non-Color'); q = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs[0], q.inputs[1]); nt.links.new(q.outputs[0], b.inputs['Normal'])
        for o in (ob, low, lo2): o.data.materials[i] = mt

    # ── rig: same joints, plain axis-aligned bones (the game places every joint itself)
    ad = bpy.data.armatures.new('rig'); rig = bpy.data.objects.new(f'{pid}_rig', ad); bpy.context.collection.objects.link(rig); act(rig); bpy.ops.object.mode_set(mode='EDIT')
    used = [n for n in par if n in names]
    for n in used: b = ad.edit_bones.new(n); b.head = jo[n]; b.tail = jo[n] + Vector((0, .02, 0))
    for n in used:
        if par[n] in used: ad.edit_bones[n].parent = ad.edit_bones[par[n]]
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in (ob, low, lo2): o.parent = rig; m = o.modifiers.new('rig', 'ARMATURE'); m.object = rig
    zs = [v.co.z for v in ob.data.vertices]
    json.dump(dict(id=pid, female=pid[0] == 'f', height=round(max(zs), 4), parts=parts, joints={n: gl(jo[n]) for n in used}, parent={n: par[n] for n in used},
                   lods=[len(o.data.loop_triangles) if o.data.calc_loop_triangles() is None else 0 for o in (ob, low, lo2)]), open(os.path.join(OUT, f'{pid}.json'), 'w'), separators=(',', ':'))
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'{pid}.glb'), export_format='GLB', use_selection=True, export_image_format='NONE', export_materials='EXPORT', export_animations=False, export_skins=True, export_yup=True, export_normals=True, export_tangents=False, export_apply=False)
    for im in bpy.data.images:
        if im.filepath: im.filepath = bpy.path.relpath(im.filepath, start=SRC)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(SRC, f'{pid}.blend'), compress=True)
    print('BUILT', pid, 'verts', [len(o.data.vertices) for o in (ob, low, lo2)], 'height', round(max(zs), 3), 'glb', os.path.getsize(os.path.join(OUT, f'{pid}.glb'))//1000, 'kB', 'skin', round(float(skin.mean()), 3))


def _under(n, top, par):
    while n:
        if n == top: return True
        n = par.get(n)
    return False


a = sys.argv[sys.argv.index('--')+1:]
for p in a[1:]: build(a[0], p)
