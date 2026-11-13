# Blender pass for Bloodwork's MakeHuman bodies (run by tools/human/make-human.mjs):
#
#   Blender -b --factory-startup -P tools/human/blender-finish.py -- <work>/<sex>/job.json
#
# Takes the fitted body / eyes / hair / brows / lashes (OBJ, metres, Y up) and:
#   1. bakes ambient occlusion over the body's UVs in Cycles (creases, armpits, eye sockets, under the
#      hair and the jaw) and multiplies it into each skin albedo, so the skin has real depth;
#   2. thins the strand-geometry brows and lashes (decimate) to a game-friendly count;
#   3. writes the game textures (albedo per tone, normal maps, hair with alpha) as WebP and a
#      result.json the GLB builder embeds (file names + average skin colour per tone);
#   4. renders a studio preview (front + three-quarter) to <work>/preview-*.png.
import bpy, sys, os, json
import numpy as np

job = json.load(open(sys.argv[sys.argv.index('--') + 1]))
W, OUT, SEX = job['work'], job['out'], job['sex']
os.makedirs(OUT, exist_ok=True)
R = int(os.environ.get('BW_TEX', '2048'))
AO_R = int(os.environ.get('BW_AO', '1024'))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
vl = bpy.context.view_layer


def imp(name):
    f = os.path.join(W, name + '.obj')
    if not os.path.exists(f):
        return None
    bpy.ops.wm.obj_import(filepath=f)
    o = bpy.context.selected_objects[0]
    o.name = name
    o.data.shade_smooth()
    return o


body, eyes = imp('body'), imp('eyes')
cards = {k: imp(k) for k in job.get('proxies', ['hair', 'brows', 'lashes'])}
cards = {k: o for k, o in cards.items() if o}
hairs = [o for k, o in cards.items() if k.startswith('hair')]
hair, brows, lashes = cards.get('hair'), cards.get('brows'), cards.get('lashes')


def activate(o):
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    vl.objects.active = o


# ───────── 2. thin the brows and lashes ─────────
for o, ratio in ((brows, float(os.environ.get('BW_BROW_DEC', '1'))), (lashes, float(os.environ.get('BW_LASH_DEC', '1')))):
    if not o or ratio >= 1:
        continue
    n0 = len(o.data.vertices)
    m = o.modifiers.new('dec', 'DECIMATE')
    m.ratio = ratio
    activate(o)
    bpy.ops.object.modifier_apply(modifier=m.name)
    print(f'{o.name}: {n0} -> {len(o.data.vertices)} verts')

for o in cards.values():
    activate(o)
    bpy.ops.wm.obj_export(filepath=os.path.join(W, o.name + '.final.obj'), export_selected_objects=True, export_uv=True,
                          export_normals=False, export_materials=False, export_triangulated_mesh=True)

# ───────── 1. AO bake ─────────
scene.render.engine = 'CYCLES'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = 'GPU'
except Exception as e:  # CPU is fine, just slower
    print('cycles gpu:', e)
scene.cycles.samples = int(os.environ.get('BW_AO_SAMPLES', '96'))
scene.world = bpy.data.worlds.new('w')
scene.world.light_settings.distance = 0.22

ao_img = bpy.data.images.new('ao', AO_R, AO_R, alpha=True)
ao_img.generated_color = (0, 0, 0, 0)
bake = bpy.data.materials.new('bake')
bake.use_nodes = True
tn = bake.node_tree.nodes.new('ShaderNodeTexImage')
tn.image = ao_img
bake.node_tree.nodes.active = tn
body.data.materials.clear()
body.data.materials.append(bake)
# (No cards in the bake: the haircuts differ, and the scalp under them is painted in game.)
for o in cards.values():
    o.hide_render = True
activate(body)
bpy.ops.object.bake(type='AO', margin=8, use_clear=True)
for o in cards.values():
    o.hide_render = False
for o in hairs[1:]:
    o.hide_render = True  # the preview shows the first haircut

ao = np.empty(AO_R * AO_R * 4, np.float32)
ao_img.pixels.foreach_get(ao)
ao = ao.reshape(AO_R, AO_R, 4)
cover = ao[:, :, 3] > 0.5
aov = ao[:, :, 0]
if AO_R != R:  # nearest-up is fine for a soft term; smooth it a little after
    f = R // AO_R
    aov = np.repeat(np.repeat(aov, f, 0), f, 1)
    cover = np.repeat(np.repeat(cover, f, 0), f, 1)
    k = np.ones(f * 2 + 1) / (f * 2 + 1)
    aov = np.apply_along_axis(lambda r: np.convolve(r, k, 'same'), 1, aov)
    aov = np.apply_along_axis(lambda c: np.convolve(c, k, 'same'), 0, aov)
# Soften: full AO is too dark for skin (light scatters into creases). Unbaked texels stay neutral.
aok = np.where(cover, 1 - 0.7 * (1 - np.clip(aov, 0, 1)) ** 1.15, 1.0)


def srgb2lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def load_px(path, size=R):
    im = bpy.data.images.load(path)
    if im.size[0] != size:
        im.scale(size, size)
    px = np.empty(size * size * 4, np.float32)
    im.pixels.foreach_get(px)
    return px.reshape(size, size, 4)


def save(px, name, rgba=False, quality=88, colorspace='sRGB'):
    # Raw save (Image.save): no view transform — save_render would bake the scene's AgX look in.
    h, w = px.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=rgba)
    im.colorspace_settings.name = colorspace
    if not rgba:
        px = px.copy()
        px[:, :, 3] = 1
    im.pixels.foreach_set(px.astype(np.float32).ravel())
    path = os.path.join(OUT, name)
    im.filepath_raw = path
    im.file_format = 'WEBP'
    im.save(quality=quality)
    print('wrote', path, os.path.getsize(path) // 1024, 'KB')
    return name


def blur(a, r):
    k = np.ones(2 * r + 1) / (2 * r + 1)
    a = np.apply_along_axis(lambda x: np.convolve(np.pad(x, r, mode='wrap'), k, 'valid'), 1, a)
    return np.apply_along_axis(lambda x: np.convolve(np.pad(x, r, mode='wrap'), k, 'valid'), 0, a)


def micro_normal(size):
    # Skin micro-relief for a skin without its own normal map — a small tile repeated over the UVs:
    # fine pores and a faint fine grain (no large bumps: the body's form is in the mesh).
    rng = np.random.default_rng(7)
    h = blur(rng.random((size, size)), 1) * 0.7 + blur(rng.random((size, size)), 2) * 0.5
    pores = (rng.random((size, size)) > 0.97).astype(np.float32)
    h -= blur(pores, 1) * 1.6
    h = (h - h.mean()) / (h.std() + 1e-6)
    dx = np.roll(h, -1, 1) - np.roll(h, 1, 1)
    dy = np.roll(h, -1, 0) - np.roll(h, 1, 0)
    nz = np.ones_like(h) * 7.0
    l = np.sqrt(dx * dx + dy * dy + nz * nz)
    out = np.stack([-dx / l * 0.5 + 0.5, -dy / l * 0.5 + 0.5, nz / l * 0.5 + 0.5, np.ones_like(h)], 2)
    return out.astype(np.float32)


result = {'albedo': {}, 'normal': {}, 'normalRepeat': {}, 'avg': {}}
body_tex = {}
for tone, f in job['skins'].items():
    if not os.path.exists(f['albedo']):
        print('missing skin', f['albedo'])
        continue
    px = load_px(f['albedo'])
    lin = srgb2lin(px[:, :, :3])
    # Even out the large-scale tone (these textures often have a paler face than body, or a darker
    # back): divide by a wide blur taken only inside the UV islands, towards the body average. Detail
    # smaller than the blur (lips, nipples, pores, nail beds) stays.
    m0 = (cover & (px[:, :, 3] > 0.5)).astype(np.float32)
    avg0 = (lin * m0[:, :, None]).sum((0, 1)) / max(1.0, m0.sum())
    r = R // 40
    den = blur(blur(m0, r), r) + 1e-4
    low = np.stack([blur(blur(lin[:, :, c] * m0, r), r) / den for c in range(3)], 2)
    k = float(os.environ.get('BW_EVEN', '0.75'))
    lin = lin * ((avg0[None, None, :] / np.maximum(low, 1e-3)) ** k)
    lin = lin * aok[:, :, None]
    # Average skin colour (linear) over the body — the game tints it to each subject's tone.
    m = cover & (px[:, :, 3] > 0.5)
    lum = lin.mean(2)
    sel = m & (lum > np.percentile(lum[m], 20)) & (lum < np.percentile(lum[m], 90))
    result['avg'][tone] = [float(x) for x in lin[sel].mean(0)]
    out = np.concatenate([lin2srgb(lin), np.ones((R, R, 1), np.float32)], 2)
    result['albedo'][tone] = save(out, f'{SEX}-{tone}.webp')
    body_tex[tone] = out
    if os.path.exists(f['normal']):
        n = load_px(f['normal'])
        n[:, :, 3] = 1
        result['normal'][tone] = save(n, f'{SEX}-{tone}-n.webp', quality=90, colorspace='Non-Color')
        result['normalRepeat'][tone] = 1
    else:
        result['normal'][tone] = save(micro_normal(512), f'{SEX}-micro-n.webp', quality=92, colorspace='Non-Color')
        result['normalRepeat'][tone] = R // 512
for k in cards:
    size = 1024 if k.startswith('hair') else 512
    if job['tex'].get(k):
        px = load_px(job['tex'][k], size)
        result[k] = save(px, f'{SEX}-{k}.webp', rgba=True, quality=90)
        # Average strand brightness (linear, where opaque): the game normalises by it to colour the hair.
        a = px[:, :, 3] > 0.5
        result[k + 'Lum'] = float((srgb2lin(px[:, :, :3])[a] @ np.array([0.3, 0.59, 0.11])).mean()) if a.any() else 0.2
json.dump(result, open(os.path.join(W, 'result.json'), 'w'), indent=1)

# ───────── 4. preview render ─────────
if os.environ.get('BW_PREVIEW', '1') == '1':
    def img_node(nt, name, path, non_color=False):
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = bpy.data.images.load(path)
        if non_color:
            n.image.colorspace_settings.name = 'Non-Color'
        return n

    tone = next(iter(result['albedo']))
    skin = bpy.data.materials.new('skin')
    skin.use_nodes = True
    nt = skin.node_tree
    bsdf = nt.nodes['Principled BSDF']
    a = img_node(nt, 'a', os.path.join(OUT, result['albedo'][tone]))
    nt.links.new(a.outputs['Color'], bsdf.inputs['Base Color'])
    if tone in result['normal']:
        nn = img_node(nt, 'n', os.path.join(OUT, result['normal'][tone]), True)
        rep = result['normalRepeat'][tone]
        if rep != 1:
            tc = nt.nodes.new('ShaderNodeTexCoord')
            mp = nt.nodes.new('ShaderNodeMapping')
            mp.inputs['Scale'].default_value = (rep, rep, 1)
            nt.links.new(tc.outputs['UV'], mp.inputs['Vector'])
            nt.links.new(mp.outputs['Vector'], nn.inputs['Vector'])
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.inputs['Strength'].default_value = 0.6
        nt.links.new(nn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Roughness'].default_value = 0.5
    bsdf.inputs['Subsurface Weight'].default_value = 0.15
    bsdf.inputs['Subsurface Radius'].default_value = (0.012, 0.004, 0.002)
    body.data.materials.clear()
    body.data.materials.append(skin)

    def flat(name, rgb, rough=0.6):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*rgb, 1)
        b.inputs['Roughness'].default_value = rough
        return m

    if eyes:
        eyes.data.materials.append(flat('eyes', (0.8, 0.78, 0.75), 0.1))
    def card_mat(o, key, tint, rough):
        hm = bpy.data.materials.new(key)
        hm.use_nodes = True
        hn = hm.node_tree
        hb = hn.nodes['Principled BSDF']
        ht = img_node(hn, 'h', os.path.join(OUT, result[key])) if key in result else None
        if ht:
            mix = hn.nodes.new('ShaderNodeMix')
            mix.data_type = 'RGBA'
            mix.blend_type = 'MULTIPLY'
            mix.inputs['Factor'].default_value = 1
            mix.inputs[7].default_value = tint
            hn.links.new(ht.outputs['Color'], mix.inputs[6])
            hn.links.new(mix.outputs[2], hb.inputs['Base Color'])
            hn.links.new(ht.outputs['Alpha'], hb.inputs['Alpha'])
        hb.inputs['Roughness'].default_value = rough
        o.data.materials.append(hm)

    for o, key, tint, rough in ((hair, 'hair', (0.25, 0.16, 0.1, 1), 0.45), (brows, 'brows', (0.4, 0.3, 0.22, 1), 0.7), (lashes, 'lashes', (0.3, 0.25, 0.2, 1), 0.7)):
        if o:
            card_mat(o, key, tint, rough)

    scene.render.engine = 'CYCLES'
    scene.cycles.samples = int(os.environ.get('BW_PREVIEW_SAMPLES', '64'))
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 900, 1200
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.view_transform = 'AgX'
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.32, 0.33, 0.35, 1)
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6

    def light(name, kind, loc, rot, energy, size=1.0, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if kind == 'AREA':
            ld.size = size
        o = bpy.data.objects.new(name, ld)
        o.location = loc
        o.rotation_euler = rot
        scene.collection.objects.link(o)

    import math
    # Key (front-left, warm), fill (right, cool), rim (behind).
    light('key', 'AREA', (-1.6, -2.2, 2.3), (math.radians(55), 0, math.radians(-35)), 520, 1.6, (1, 0.95, 0.9))
    light('fill', 'AREA', (2.2, -1.8, 1.4), (math.radians(70), 0, math.radians(50)), 180, 2.0, (0.9, 0.95, 1))
    light('rim', 'AREA', (0.6, 2.4, 2.2), (math.radians(-55), 0, math.radians(165)), 380, 1.2)
    cam_d = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam
    # Blender is Z up here (OBJ Y up → Z up); the body faces -Y.
    zs = [(body.matrix_world @ v.co).z for v in body.data.vertices]
    top = max(zs)

    def shoot(tag, ang, dist, h, aim_h, lens):
        cam_d.lens = lens
        cam.location = (math.sin(ang) * dist, -math.cos(ang) * dist, h)
        d = (0 - cam.location.x, 0 - cam.location.y, aim_h - cam.location.z)
        # A camera at (90°, 0, 0) looks along +Y; pitch tilts it, Z turns it.
        pitch = math.atan2(d[2], math.hypot(d[0], d[1]))
        cam.rotation_euler = (math.pi / 2 + pitch, 0, math.atan2(d[1], d[0]) - math.pi / 2)
        scene.render.filepath = os.path.join(W, f'preview-{tag}.png')
        bpy.ops.render.render(write_still=True)
        print('rendered', scene.render.filepath)

    shoot('body', 0.35, 4.2, top * 0.55, top * 0.52, 50)
    shoot('face', 0.45, 0.75, top - 0.11, top - 0.11, 70)
    shoot('side', 1.5, 0.8, top - 0.12, top - 0.12, 60)
    shoot('back', 2.7, 0.9, top - 0.15, top - 0.15, 55)
