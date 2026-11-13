"""Non-destructive Blender refinement of the shipped MakeHuman rigs.

Blender --background --factory-startup --python tools/human/refine-bodies.py
Writes *-detailed.glb beside the originals. UVs, weights, scalp/toe attributes and
game metadata survive the pass; the originals remain the reproducible source.
"""
import bpy
import bmesh
import json
import math
import os
import struct
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'client/public/assets/bloodwork')


def read_glb(path):
    raw = open(path, 'rb').read()
    size = struct.unpack_from('<I', raw, 12)[0]
    return json.loads(raw[20:20 + size]), raw[20 + size:]


def restore_metadata(path, original):
    doc, tail = read_glb(path)
    extras = next(m['extras'] for m in original['meshes'] if 'landmarks' in m.get('extras', {}))
    for mesh in doc['meshes']:
        if any(doc['materials'][p['material']]['name'] == 'skin' for p in mesh['primitives']):
            mesh.setdefault('extras', {}).update(extras)
            mesh['extras']['landmarkSpace'] = 'template'
        else:
            # Only the skin owns these landmarks. Blender copies mesh extras when splitting.
            mesh.pop('extras', None)
    data = json.dumps(doc, separators=(',', ':')).encode()
    data += b' ' * ((-len(data)) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 20 + len(data) + len(tail)))
        f.write(struct.pack('<II', len(data), 0x4E4F534A))
        f.write(data)
        f.write(tail)


for sex in ['male', 'female']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    source = os.path.join(OUT, f'human-{sex}.glb')
    original, _ = read_glb(source)
    bpy.ops.import_scene.gltf(filepath=source, merge_vertices=True)
    body = next(o for o in bpy.data.objects if o.type == 'MESH' and any(m.name == 'skin' for m in o.data.materials))
    # Split the material islands so subdivision never rounds hair cards or eyelashes.
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.separate(type='MATERIAL')
    bpy.ops.object.mode_set(mode='OBJECT')
    body = next(o for o in bpy.data.objects if o.type == 'MESH' and o.data.materials and o.data.materials[0].name == 'skin')
    bpy.ops.object.select_all(action='DESELECT')
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    before = len(body.data.vertices)
    # Reconstruct quad flow from the source's triangulated quad mesh, then weld UV seam
    # duplicates in topology (UVs remain per corner). This avoids subdividing separate strips.
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.000001)
    bmesh.ops.join_triangles(bm, faces=list(bm.faces), angle_face_threshold=math.radians(45),
                             angle_shape_threshold=math.radians(60), cmp_uvs=True, cmp_materials=True)
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    # Sculpt a fuller adult bust into the existing connected torso, with a wide smooth
    # falloff at the chest wall and inframammary fold, rather than adding separate spheres.
    if sex == 'female':
        bpy.context.view_layer.update()
        evaluated = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
        world = [evaluated.matrix_world @ v.co for v in evaluated.data.vertices]
        arm = next(m.object for m in body.modifiers if m.type == 'ARMATURE')
        A = arm.matrix_world
        bone_matrices = {g.index: A @ arm.pose.bones[g.name].matrix @ arm.data.bones[g.name].matrix_local.inverted()
                         @ A.inverted() @ body.matrix_world for g in body.vertex_groups if g.name in arm.pose.bones}
        height = max(v.z for v in world) - min(v.z for v in world)
        bottom = min(v.z for v in world)
        # Blender is Z-up; imported glTF's forward is -Y.
        # Locate each breast apex on the actual model rather than hard-coding mesh units.
        centers = []
        for side in [-1, 1]:
            candidates = [p for p in world if .63 < (p.z - bottom) / height < .82
                          and .025 < side * p.x / height < .09]
            centers.append(min(candidates, key=lambda p: p.y).copy())
        inv = body.matrix_world.inverted()
        for v, p in zip(body.data.vertices, world):
            delta = Vector((0, 0, 0))
            for c in centers:
                dx = (p.x - c.x) / (height * .052)
                dz = (p.z - c.z) / (height * .052)
                front = max(0.0, min(1.0, (c.y + height * .055 - p.y) / (height * .045)))
                fall = math.exp(-1.4 * (dx * dx + dz * dz)) * front
                delta.y -= height * .024 * fall
                delta.x += (p.x - c.x) * .16 * fall
                delta.z += (p.z - c.z) * .12 * fall - height * .002 * fall
            if delta.length < 1e-9:
                continue
            # Sculpt in the visible rest pose, then invert the vertex's actual bind deformation.
            # The imported MakeHuman mesh and the animation skeleton have different bind frames.
            skin = Matrix(((0, 0, 0, 0),) * 4)
            total = 0
            for g in v.groups:
                if g.group in bone_matrices:
                    skin += bone_matrices[g.group] * g.weight
                    total += g.weight
            if total > 0:
                skin *= 1 / total
                assert ((skin @ v.co) - p).length < .001, 'Unexpected bind-space transform'
                v.co = skin.inverted() @ (p + delta)
            else:
                v.co = inv @ (p + delta)
    # One Catmull-Clark pass adds actual silhouette detail to ears, nose, fingers and
    # curved body contours while preserving skin weights and custom point attributes.
    sub = body.modifiers.new('Continuous surface refinement', 'SUBSURF')
    sub.subdivision_type = 'CATMULL_CLARK'
    sub.levels = 1
    sub.render_levels = 1
    sub.uv_smooth = 'PRESERVE_BOUNDARIES'
    # Apply before the armature so the rest mesh and weights remain intact.
    bpy.ops.object.modifier_move_up(modifier=sub.name)
    bpy.ops.object.modifier_apply(modifier=sub.name)
    for polygon in body.data.polygons:
        polygon.use_smooth = True
    # Clear imported split normals; Blender must recompute them on the refined surface.
    if body.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new()
    bm.from_mesh(body.data)
    components = 0
    seen = set()
    for vert in bm.verts:
        if vert in seen:
            continue
        components += 1
        stack = [vert]
        while stack:
            here = stack.pop()
            if here in seen:
                continue
            seen.add(here)
            stack.extend(e.other_vert(here) for e in here.link_edges)
    bm.free()
    print(f'REFINED {sex}: {before} -> {len(body.data.vertices)} skin vertices; {components} connected surface islands')
    dest = os.path.join(OUT, f'human-{sex}-detailed.glb')
    bpy.ops.export_scene.gltf(filepath=dest, export_format='GLB', export_extras=True,
                              export_attributes=True, export_animations=False,
                              export_skins=True, export_all_influences=False,
                              export_yup=True, export_materials='EXPORT',
                              export_rest_position_armature=False)
    restore_metadata(dest, original)
    print('WROTE', dest, os.path.getsize(dest))
