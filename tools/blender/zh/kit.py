"""Hard-surface kit for Zero Hour's weapons (Blender 5, run headless).

Space: +x = muzzle, +z = up, -y = the gun's right side (ejection side), metres, z = 0 on the bore axis.
Everything goes into named parts: `body`, `mag`, `bolt` (whatever cycles: bolt, slide, pump) and `irons`
(iron sights, hidden when an optic is mounted). LOD 1 leaves out bevels, small details and half the segments.
"""
import bpy, bmesh, math
from mathutils import Vector

MATS = {
    # name: (linear colour, metallic, roughness)
    'steel': ((0.045, 0.047, 0.052), 0.9, 0.42),   # parkerised / blued steel
    'alu': ((0.030, 0.031, 0.034), 0.55, 0.5),     # hard-anodised aluminium
    'poly': ((0.020, 0.020, 0.021), 0.0, 0.62),    # black polymer
    'tan': ((0.235, 0.165, 0.095), 0.0, 0.62),     # FDE polymer
    'olive': ((0.060, 0.068, 0.038), 0.0, 0.62),
    'grip': ((0.016, 0.016, 0.017), 0.0, 0.85),    # stippled / rubber
    'wood': ((0.170, 0.070, 0.026), 0.0, 0.48),
    'bright': ((0.42, 0.42, 0.43), 1.0, 0.28),     # bolt faces, polished steel
    'brass': ((0.62, 0.40, 0.13), 1.0, 0.3),
    'glass': ((0.02, 0.035, 0.05), 0.0, 0.05),
    'dark': ((0.004, 0.004, 0.004), 0.0, 0.9),     # bores, vents
    'white': ((0.75, 0.75, 0.72), 0.0, 0.5),       # sight dots
    'red': ((0.6, 0.02, 0.01), 0.0, 0.5),
    'glow': ((0.05, 0.9, 0.25), 0.0, 0.4),
}


def arc(cx, cz, r, a0, a1, n=8):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def rounded(pts, r, n=3):
    """Round every corner of a polygon. `r` = radius or a list per corner."""
    out = []
    m = len(pts)
    for i, p in enumerate(pts):
        rr = r[i] if isinstance(r, (list, tuple)) else r
        a, b, c = Vector(pts[i - 1]), Vector(p), Vector(pts[(i + 1) % m])
        u, v = a - b, c - b
        k = min(rr, u.length * 0.48, v.length * 0.48)
        if k < 1e-5:
            out.append(p)
            continue
        s, e = b + u.normalized() * k, b + v.normalized() * k
        for j in range(n + 1):
            t = j / n
            q = s * (1 - t) ** 2 + b * 2 * t * (1 - t) + e * t * t
            out.append((q.x, q.y))
    return out


def strip(path, t):
    """A polyline thickened to a closed outline (trigger guards, levers)."""
    P = [Vector(p) for p in path]
    L, R = [], []
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        n = Vector((-d.y, d.x)) * t / 2
        L.append(tuple(p + n)); R.append(tuple(p - n))
    return L + R[::-1]


class Gun:
    def __init__(self, name, lod=0):
        self.name, self.lod = name, lod
        self.objs = []
        self.info = {'hold': 'under', 'foreR': 0.022}

    # ------------------------------------------------------------ mesh plumbing
    def _add(self, bm, mat, part, bev=0.0, cuts=(), smooth=35):
        me = bpy.data.meshes.new(mat)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new(f'{part}:{mat}', me)
        bpy.context.collection.objects.link(o)
        tmp = []
        for c in cuts:
            k = self._cutter(c); tmp.append(k)
            m = o.modifiers.new('b', 'BOOLEAN'); m.object = k; m.operation = 'DIFFERENCE'; m.solver = 'EXACT'
        if bev and not self.lod:
            m = o.modifiers.new('v', 'BEVEL'); m.width = bev; m.segments = 2; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(38); m.use_clamp_overlap = True; m.harden_normals = False
        if o.modifiers:
            dg = bpy.context.evaluated_depsgraph_get()
            new = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
            o.modifiers.clear(); o.data = new
        for k in tmp: bpy.data.objects.remove(k)
        o.data.materials.clear(); o.data.materials.append(material(mat))
        for p in o.data.polygons: p.use_smooth = True; p.material_index = 0
        o.data.set_sharp_from_angle(angle=math.radians(smooth))
        o['part'] = part
        self.objs.append(o)
        return o

    def _cutter(self, c):
        k = c[0]
        if k == 'box':
            _, x0, x1, y0, y1, z0, z1 = c; bm = self._prism([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1)
        elif k == 'slab':
            _, pts, y0, y1 = c; bm = self._prism(pts, y0, y1)
        elif k == 'cyl':  # along y
            _, x, z, r, y0, y1 = c; bm = self._prism(arc(x, z, r, 0, 360 * 19 / 20, 19), y0, y1)
        elif k == 'cylx':
            _, x0, x1, y, z, r = c; bm = self._lathe([(x0, 0), (x0, r), (x1, r), (x1, 0)], 24, y, z)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new('cut'); bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new('cut', me); bpy.context.collection.objects.link(o)
        return o

    def _prism(self, pts, y0, y1):
        bm = bmesh.new()
        a = [bm.verts.new((x, y0, z)) for x, z in pts]
        b = [bm.verts.new((x, y1, z)) for x, z in pts]
        bm.faces.new(a); bm.faces.new(b[::-1])
        for i in range(len(pts)):
            j = (i + 1) % len(pts); bm.faces.new((a[i], b[i], b[j], a[j]))
        return bm

    def _lathe(self, prof, seg, y=0, z=0):
        bm = bmesh.new(); rings = []
        for x, r in prof:
            if r < 1e-6: rings.append([bm.verts.new((x, y, z))])
            else: rings.append([bm.verts.new((x, y + r * math.cos(2 * math.pi * i / seg), z + r * math.sin(2 * math.pi * i / seg))) for i in range(seg)])
        for A, B in zip(rings, rings[1:]):
            if len(A) == 1 and len(B) == 1: continue
            for i in range(seg):
                j = (i + 1) % seg
                if len(A) == 1: bm.faces.new((A[0], B[i], B[j]))
                elif len(B) == 1: bm.faces.new((A[i], B[0], A[j]))
                else: bm.faces.new((A[i], B[i], B[j], A[j]))
        return bm

    # ------------------------------------------------------------ shapes
    def slab(self, pts, w, mat, part='body', y=0.0, bev=0.0012, cuts=(), detail=False):
        """Side profile (x, z) extruded to width w."""
        if detail and self.lod: return
        return self._add(self._prism(pts, y - w / 2, y + w / 2), mat, part, bev, cuts)

    def box(self, x0, x1, y0, y1, z0, z1, mat, part='body', bev=0.001, cuts=(), detail=False):
        if detail and self.lod: return
        return self._add(self._prism([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1), mat, part, bev, cuts)

    def lathe(self, prof, mat, part='body', y=0.0, z=0.0, seg=32, cuts=(), detail=False, bev=0.0):
        if detail and self.lod: return
        return self._add(self._lathe(prof, seg if not self.lod else max(8, seg // 3), y, z), mat, part, bev, cuts, 32)

    def tube(self, x0, x1, r, mat, part='body', y=0.0, z=0.0, bore=0.0, seg=32, ch=0.0012, cuts=(), detail=False):
        """A barrel: chamfered ends, hollow at the front when `bore`."""
        p = [(x0, 0), (x0, r - ch), (x0 + ch, r), (x1 - ch, r), (x1, r - ch)]
        p += [(x1, bore), (x1 - 0.035, bore), (x1 - 0.035, 0)] if bore else [(x1, 0)]
        return self.lathe(p, mat, part, y, z, seg, cuts, detail)

    def pin(self, x, z, r, w, mat='steel', part='body', y=0.0, detail=True):
        """A cross pin / screw head through width w (along y)."""
        if detail and self.lod: return
        return self._add(self._prism(arc(x, z, r, 0, 360 * 13 / 14, 13), y - w / 2, y + w / 2), mat, part, 0.0004)

    def loft(self, secs, mat, part='body', axis='x', n=28, cuts=(), detail=False, bev=0.0, y=0.0):
        """Superellipse sections. axis x: (x, zc, half height, half width, power); axis z: (z, xc, half length, half width, power)."""
        if detail and self.lod: return
        if self.lod: n = 10
        bm = bmesh.new(); rings = []
        for a, c, h, w, p in secs:
            ring = []
            for i in range(n):
                t = 2 * math.pi * i / n; cs, sn = math.cos(t), math.sin(t)
                u = h * math.copysign(abs(sn) ** (2 / p), sn); v = w * math.copysign(abs(cs) ** (2 / p), cs)
                ring.append(bm.verts.new((a, y + v, c + u) if axis == 'x' else (c + u, y + v, a)))
            rings.append(ring)
        for A, B in zip(rings, rings[1:]):
            for i in range(n): j = (i + 1) % n; bm.faces.new((A[i], B[i], B[j], A[j]))
        bm.faces.new(rings[0]); bm.faces.new(rings[-1][::-1])
        return self._add(bm, mat, part, bev, cuts, 40)

    def rod(self, path, r, mat, part='body', seg=10, detail=False):
        """A bent round bar through 3D points (wire stocks, bipod legs, bolt handles)."""
        if detail and self.lod: return
        cu = bpy.data.curves.new('rod', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 1 if self.lod else 3; cu.use_fill_caps = True
        s = cu.splines.new('POLY'); s.points.add(len(path) - 1)
        for p, q in zip(s.points, path): p.co = (*q, 1)
        o = bpy.data.objects.new('rod', cu); bpy.context.collection.objects.link(o)
        me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
        bm = bmesh.new(); bm.from_mesh(me)
        return self._add(bm, mat, part, 0, (), 45)

    # ------------------------------------------------------------ assemblies
    def rail(self, x0, x1, z, mat='alu', w=0.0212, part='body'):
        """MIL-STD-1913 rail: slots every 10 mm. Its top is z + 9.4 mm."""
        hw = w / 2
        sec = [(-hw * 0.72, 0), (-hw * 0.72, 0.0028), (-hw, 0.0052), (-hw, 0.0068), (-hw * 0.76, 0.0094), (hw * 0.76, 0.0094), (hw, 0.0068), (hw, 0.0052), (hw * 0.72, 0.0028), (hw * 0.72, 0)]
        self.box(x0, x1, -hw * 0.72, hw * 0.72, z - 0.001, z + (0.0055 if not self.lod else 0.009), mat, part, 0)
        if self.lod: return
        bm = bmesh.new(); n = int((x1 - x0) / 0.01); off = (x1 - x0 - n * 0.01) / 2
        for i in range(n):
            a = x0 + off + i * 0.01 + 0.0024; b = a + 0.0052
            A = [bm.verts.new((a, y, z + h)) for y, h in sec]; B = [bm.verts.new((b, y, z + h)) for y, h in sec]
            bm.faces.new(A); bm.faces.new(B[::-1])
            for k in range(len(sec)): j = (k + 1) % len(sec); bm.faces.new((A[k], B[k], B[j], A[j]))
        self._add(bm, mat, part, 0.0004)

    def magazine(self, x, top, w, d, length, curve, mat='poly', ribs=5, tilt=0.0, plate=0.006, brass=True, window=False):
        """Box magazine hanging from (x = centre, top). d = front-to-back, w = width, curve = degrees swept forward."""
        n = 14; secs = []; cx, cz = x, top; ang = math.radians(-90 + tilt); step = length / n
        F, B = [], []
        for i in range(n + 1):
            nx, nz = -math.sin(ang), math.cos(ang)
            F.append((cx + nx * d / 2, cz + nz * d / 2)); B.append((cx - nx * d / 2, cz - nz * d / 2))
            cx += math.cos(ang) * step; cz += math.sin(ang) * step; ang += math.radians(curve) / n
        self.slab(F + B[::-1], w, mat, 'mag', bev=0.0022)
        if not self.lod:
            for i in range(ribs):
                k = 4 + int(i * (n - 5) / max(1, ribs - 1)) if ribs > 1 else 8
                f, b = Vector(F[k]), Vector(B[k]); u = (Vector(F[min(n, k + 1)]) - Vector(F[max(0, k - 1)])).normalized() * 0.0016
                f2, b2 = f.lerp(b, 0.1), f.lerp(b, 0.9)
                self.slab([tuple(f2 - u), tuple(b2 - u), tuple(b2 + u), tuple(f2 + u)], w + 0.0022, mat, 'mag', bev=0.0006)
        f, b = Vector(F[-1]), Vector(B[-1]); e = (f - b).normalized() * 0.003; dn = Vector((e.y, -e.x)).normalized() * plate
        if dn.y > 0: dn = -dn
        self.slab([tuple(f + e), tuple(b - e), tuple(b - e + dn), tuple(f + e + dn)], w + 0.004, mat, 'mag', bev=0.0015)
        if brass and not self.lod:  # the top round
            self.lathe([(x - d * 0.42, 0), (x - d * 0.42, 0.0045), (x + d * 0.12, 0.0045), (x + d * 0.2, 0.0028), (x + d * 0.44, 0.0006), (x + d * 0.44, 0)], 'brass', 'mag', z=top + 0.002, seg=12)
        self.info['magAt'] = [(F[6][0] + B[6][0]) / 2, 0, (F[6][1] + B[6][1]) / 2]

    def pistol_grip(self, x, z, length=0.105, rake=24, mat='grip', w=0.0285, d=0.044, flare=1.06):
        """Ergonomic grip whose top centre is at (x, z)."""
        s = []
        t = math.tan(math.radians(rake))
        for k, (dd, ww) in enumerate([(1.12, 0.98), (1.02, 0.95), (0.94, 1.0), (0.97, 1.05), (0.93, 1.04), (0.96, 1.05), (1.0 * flare, 1.08), (0.98 * flare, 1.05)]):
            h = [0, 0.14, 0.32, 0.5, 0.66, 0.82, 0.96, 1.0][k] * length
            s.append((z - h, x - h * t, d / 2 * dd, w / 2 * ww, 2.5))
        self.loft(s[::-1], mat, axis='z', n=30)

    def trigger(self, x, z, h=0.034, guard=0.052, w=0.012, mat='steel', gmat=None):
        """Trigger blade at x and a guard loop running forward/back from it; z = underside of the frame."""
        self.slab(strip([(x, z + 0.004), (x - 0.0025, z - h * 0.35), (x - 0.0005, z - h * 0.62), (x + 0.005, z - h * 0.82)], 0.0052), 0.0075, mat, bev=0.0012)
        x0, x1, zb = x - guard * 0.5, x + guard * 0.55, z - h
        self.slab(strip([(x0 - 0.004, z + 0.003), (x0, z - h * 0.6), *arc(x0 + 0.012, zb + 0.012, 0.012, 200, 270, 4), *arc(x1 - 0.012, zb + 0.012, 0.012, 270, 345, 4), (x1 + 0.003, z + 0.003)], 0.0032), w, gmat or mat, bev=0.0008)

    def flip_rear(self, x, z, axis):
        """Rear aperture: a ghost ring on a folding leaf. z = rail top, axis = sight line height."""
        self.box(x - 0.012, x + 0.012, -0.0115, 0.0115, z - 0.002, z + 0.007, 'alu', 'irons', 0.0012)
        for s in (-1, 1): self.box(x - 0.004, x + 0.004, s * 0.0095 - 0.002, s * 0.0095 + 0.002, z + 0.004, axis - 0.003, 'alu', 'irons', 0.001)
        self.ring(x, axis, 0.0058, 0.0084, 0.0035, 'alu', 'irons')
        self.pin(x + 0.004, z + 0.004, 0.0028, 0.027, 'steel', 'irons')

    def ring(self, x, z, ri, ro, t, mat, part, y=0.0, seg=28):
        if self.lod: seg = 10
        self._add(self._lathe([(x - t / 2, ri), (x - t / 2, ro), (x + t / 2, ro), (x + t / 2, ri), (x - t / 2, ri)], seg, y, z), mat, part, 0.0005 if not self.lod else 0, (), 40)

    def flip_front(self, x, z, axis):
        """Front post between two ears."""
        self.box(x - 0.012, x + 0.012, -0.0115, 0.0115, z - 0.002, z + 0.007, 'alu', 'irons', 0.0012)
        for s in (-1, 1):
            self.slab(rounded([(x - 0.008, z + 0.004), (x + 0.006, z + 0.004), (x + 0.0035, axis + 0.006), (x - 0.0035, axis + 0.006)], 0.002), 0.0022, 'alu', 'irons', y=s * 0.0098, bev=0.0006)
        self.box(x - 0.0035, x + 0.0035, -0.0095, 0.0095, z + 0.004, axis - 0.013, 'alu', 'irons', 0.0008)
        self.lathe([(0, 0), (0, 1)], 'steel') if False else None
        self.box(x - 0.0011, x + 0.0011, -0.0011, 0.0011, axis - 0.015, axis, 'steel', 'irons', 0.0002)

    def scope(self, x, z, length=0.30, tube=0.0127, bell=0.027, eye=0.021, rail_z=None, mat='alu'):
        """A telescopic sight centred at x on axis z: eyepiece, turrets, objective bell, rings, glass."""
        a, b = x - length / 2, x + length / 2
        self.lathe([(a, eye - 0.003), (a, eye), (a + 0.045, eye), (a + 0.062, tube + 0.002), (a + 0.066, tube), (b - 0.1, tube), (b - 0.062, bell - 0.002), (b - 0.055, bell), (b, bell), (b, bell - 0.003), (b - 0.008, bell - 0.003), (b - 0.008, 0.0), ], mat, z=z, seg=40)
        self.lathe([(a, eye - 0.003), (a + 0.006, eye - 0.0035), (a + 0.006, 0)], 'glass', z=z, seg=32)
        self.lathe([(b - 0.0075, 0), (b - 0.0075, bell - 0.003)], 'glass', z=z, seg=32)
        for k in range(3): self.ring(a + 0.05 + k * 0.004, z, tube, tube + 0.0052 - k * 0.0006, 0.0025, 'grip', 'body') if not self.lod else None
        cx = x - 0.012
        self.loft([(cx - 0.019, z, tube + 0.002, tube + 0.002, 2.4), (cx - 0.014, z, tube + 0.004, tube + 0.004, 3), (cx + 0.014, z, tube + 0.004, tube + 0.004, 3), (cx + 0.019, z, tube + 0.002, tube + 0.002, 2.4)], mat)
        self.loft([(z + tube, cx, 0.0095, 0.0095, 2), (z + tube + 0.012, cx, 0.0095, 0.0095, 2), (z + tube + 0.013, cx, 0.011, 0.011, 2), (z + tube + 0.025, cx, 0.011, 0.011, 2), (z + tube + 0.026, cx, 0.0095, 0.0095, 2)], mat, axis='z')
        self._add(self._prism(arc(cx, z, 0.0105, 0, 342, 19), -tube - 0.024, -tube), mat, 'body', 0.0012)
        if rail_z is not None:
            for rx in (x - length * 0.2, x + length * 0.14):
                self.ring(rx, z, tube - 0.0002, tube + 0.0045, 0.016, 'steel', 'body')
                self.box(rx - 0.008, rx + 0.008, -0.0115, 0.0115, rail_z - 0.003, z - tube + 0.001, 'steel', bev=0.0012)
                for s in (-1, 1): self.pin(rx, z - 0.001, 0.0024, 0.004, 'steel', y=s * (tube + 0.0052))

    def bipod(self, x, z, length=0.17, folded=True):
        self.box(x - 0.014, x + 0.014, -0.016, 0.016, z - 0.016, z, 'steel', bev=0.0015)
        for s in (-1, 1):
            e = (x + length, s * 0.022, z - 0.018) if folded else (x + 0.03, s * 0.09, z - length)
            self.rod([(x, s * 0.015, z - 0.01), e], 0.0048, 'steel'); self.rod([tuple(Vector((x, s * 0.015, z - 0.01)).lerp(Vector(e), 0.55)), e], 0.0062, 'alu', detail=True)
            self.loft([(e[0], e[2], 0.0085, 0.0085, 2.2), (e[0] + 0.018, e[2], 0.0085, 0.0085, 2.2)], 'grip', y=e[1])


def material(name):
    m = bpy.data.materials.get(name)
    if not m:
        c, met, rough = MATS[name]
        m = bpy.data.materials.new(name); m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = met; b.inputs['Roughness'].default_value = rough
        m.diffuse_color = (*[min(1, v * 2.5) ** 0.6 for v in c], 1); m.metallic = met; m.roughness = rough
        m.use_backface_culling = True
    return m
