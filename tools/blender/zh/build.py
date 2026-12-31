"""Build weapons: Blender -b -P tools/blender/zh/build.py -- <id,id|all> [--shot]
Writes assets-src/zero-hour/raw/<id>.glb (+ -lod.glb, .png bake, .json sockets) and blend/<id>.blend."""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector
import kit, guns

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
OUT = os.path.join(ROOT, 'assets-src', 'zero-hour'); RAW, BL, SH = (os.path.join(OUT, d) for d in ('raw', 'blend', 'shots'))
for d in (RAW, BL, SH): os.makedirs(d, exist_ok=True)
args = sys.argv[sys.argv.index('--') + 1:]
ALL = {**guns.GUNS, **guns.ACC}
ids = list(ALL) if args[0] == 'all' else args[0].split(',')
shot = '--shot' in args; bake = '--nobake' not in args
SIZE = 1024


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kit.bpy = bpy


def build(name, lod):
    g = kit.Gun(name, lod)
    ALL[name](g)
    ox, oz = g.info.get('grip', (0, 0))
    for o in g.objs: o.data.transform(Matrix.Translation((-ox, 0, -oz)))
    # join per part
    parts = {}
    for o in g.objs: parts.setdefault(o['part'], []).append(o)
    out = []
    for p, l in parts.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in l: o.select_set(True)
        bpy.context.view_layer.objects.active = l[0]
        if len(l) > 1: bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active; o.name = p; o.data.name = p
        out.append(o)
    fix = lambda v: [v[0] - ox, 0, v[1] - oz]
    i = g.info; info = {k: i[k] for k in ('hold', 'foreR', 'stroke', 'pump', 'clip', 'revolver', 'hinge', 'eye', 'glass', 'front', 'square', 'length') if k in i}
    if 'grip' in i:
        info.update(muzzle=[i['muzzle'] - ox, 0, -oz], eject=fix(i['eject']), fore=fix(i['fore']), sight=fix(i['sight']), rail=fix(i['rail']), bolt=[i['bolt'][0] - ox, i.get('boltSide', 0), i['bolt'][1] - oz])
        m = i.get('magAt'); info['mag'] = [m[0] - ox, m[1], m[2] - oz] if m else None; info['magDir'] = i.get('magDir')
        if 'hinge' in i: info['hinge'] = i['hinge'] - ox
    # Blender (x, y, z) → glTF (x, z, −y)
    for k, v in info.items():
        if isinstance(v, list): info[k] = [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]
    return out, info


def unwrap(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        if not o.data.uv_layers: o.data.uv_layers.new(name='UVMap')
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0015, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def do_bake(objs, path, small=False):
    """R = ambient occlusion, G = exposed edge wear, B = tight cavities (grime)."""
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 12; sc.cycles.use_denoising = False
    n = SIZE // 2 if small else SIZE; img = bpy.data.images.new('bake', n, n, alpha=False, float_buffer=False); img.colorspace_settings.name = 'Non-Color'
    m = bpy.data.materials.new('bake'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); N, L = nt.nodes.new, nt.links.new
    def val(node, sock): L(node.outputs[0] if isinstance(sock, int) else node.outputs[sock], None)
    ao = N('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 0.09; ao.samples = 8
    cav = N('ShaderNodeAmbientOcclusion'); cav.inputs['Distance'].default_value = 0.006; cav.samples = 8
    bev = N('ShaderNodeBevel'); bev.inputs['Radius'].default_value = 0.0022; bev.samples = 6
    geo = N('ShaderNodeNewGeometry'); dot = N('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; L(bev.outputs[0], dot.inputs[0]); L(geo.outputs['Normal'], dot.inputs[1])
    edge = N('ShaderNodeMapRange'); L(dot.outputs['Value'], edge.inputs[0]); edge.inputs[1].default_value = 0.995; edge.inputs[2].default_value = 0.86; edge.inputs[3].default_value = 0; edge.inputs[4].default_value = 1
    conv = N('ShaderNodeMath'); conv.operation = 'MULTIPLY'; sharp = N('ShaderNodeMapRange'); L(cav.outputs['AO'], sharp.inputs[0]); sharp.inputs[1].default_value = 0.72; sharp.inputs[2].default_value = 0.95; L(edge.outputs[0], conv.inputs[0]); L(sharp.outputs[0], conv.inputs[1])
    comb = N('ShaderNodeCombineColor'); L(ao.outputs['AO'], comb.inputs[0]); L(conv.outputs[0], comb.inputs[1]); inv = N('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1; L(cav.outputs['AO'], inv.inputs[1]); L(inv.outputs[0], comb.inputs[2])
    em = N('ShaderNodeEmission'); L(comb.outputs[0], em.inputs[0]); o = N('ShaderNodeOutputMaterial'); L(em.outputs[0], o.inputs[0]); t = N('ShaderNodeTexImage'); t.image = img; nt.nodes.active = t; t.select = True
    keep = []
    for ob in objs:
        keep.append(list(ob.data.materials))
        for k in range(len(ob.data.materials)): ob.data.materials[k] = m
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs: ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type='EMIT', margin=4, use_clear=True)
    for ob, l in zip(objs, keep):
        for k, mm in enumerate(l): ob.data.materials[k] = mm
    img.filepath_raw = path; img.file_format = 'PNG'; img.save(); bpy.data.images.remove(img)


def export(path):
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True, export_texcoords=True, export_normals=True, export_materials='EXPORT', export_animations=False, export_extras=False)


for name in ids:
    fresh()
    objs, info = build(name, 0); tris = sum(len(p.vertices) - 2 for o in objs for p in o.data.polygons)
    unwrap(objs)
    if bake: do_bake(objs, os.path.join(RAW, f'{name}.png'), name in guns.ACC)
    json.dump(info, open(os.path.join(RAW, f'{name}.json'), 'w'))
    export(os.path.join(RAW, f'{name}.glb')); bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BL, f'{name}.blend'), compress=True)
    if shot:
        sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'; sc.display.shading.show_cavity = True; sc.display.shading.cavity_type = 'BOTH'; sc.display.render_aa = '8'
        w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.35, 0.36, 0.38)
        lo = Vector((min(v.co.x for o in objs for v in o.data.vertices), 0, min(v.co.z for o in objs for v in o.data.vertices))); hi = Vector((max(v.co.x for o in objs for v in o.data.vertices), 0, max(v.co.z for o in objs for v in o.data.vertices)))
        c = (lo + hi) / 2; cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); bpy.context.collection.objects.link(cam); cd.type = 'ORTHO'; cd.ortho_scale = max(hi.x - lo.x, (hi.z - lo.z) * 2.2) * 1.08; sc.camera = cam; sc.render.resolution_x = 960; sc.render.resolution_y = 440
        d = Vector((-0.38, -1, 0.42)).normalized(); cam.location = c + d * 2; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(SH, f'{name}.png'); bpy.ops.render.render(write_still=True)
    fresh(); lo_objs, _ = build(name, 1); lt = sum(len(p.vertices) - 2 for o in lo_objs for p in o.data.polygons)
    export(os.path.join(RAW, f'{name}-lod.glb'))
    print(f'[zh] {name}: {tris} tris, lod {lt}')
