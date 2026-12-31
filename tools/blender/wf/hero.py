"""Windfall's cast, sculpted from scratch.  Blender -b --factory-startup -P tools/blender/wf/hero.py -- <look> <outDir> [--draft]"""
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
from clay import *
look, out = sys.argv[sys.argv.index('--') + 1:][:2]; DRAFT = '--draft' in sys.argv; H = 1.6 if DRAFT else 1.0; os.makedirs(out, exist_ok=True); T0 = time.time()
# Joints, matching the animated skeleton (arms lengthened to human proportions).
J = dict(sh=(.152, .004, 1.432), el=(.430, .010, 1.432), wr=(.672, -.004, 1.432), hip=(.112, .0, .955), kn=(.120, -.026, .533), an=(.122, .012, .10))
O = V(0, -.014, 1.738)
FEM, WARDEN = look == 'marigold', look == 'squallwarden'
parts = []
def add(*a, **k): k['h'] = k.get('h', .004) * H; parts.extend(mesh(*a, **k))
# The head is sculpted at life size, then set 13% larger and lower on the neck: a heroic, readable silhouette.
HS, O1 = 1.13, V(0, -.020, 1.694)
def hadd(name, fn, lo, hi, zone, h=.004):
    add(name, lambda p: fn([(p[i] - O1[i]) / HS + O[i] for i in range(3)]) * HS, [(lo[i] - O[i]) * HS + O1[i] for i in range(3)], [(hi[i] - O[i]) * HS + O1[i] for i in range(3)], zone, h=h)
HP = lambda p: [np.abs(p[0]), p[1] - O[1], p[2] - O[2]]

# ---------------------------------------------------------------- head: planes of the face, one half mirrored
C = (.0320, -.0705, .0055)
def mouth(q):
    x = q[0] / .0205; up = -.0572 + .0052 * np.maximum(0, 1 - x * x) ** .8 - .0013 * np.exp(-(q[0] / .0040) ** 2); lo = -.0572 - .0070 * np.maximum(0, 1 - (q[0] / .0170) ** 2); return np.maximum(np.maximum(q[2] - up, lo - q[2]), q[0] - .0200)
def skull(p):
    q = HP(p); d = ell(q, (0, .014, .032), (.077, .096, .096)); d = smin(d, ell(q, (0, -.030, -.026), (.060, .062, .084)), .035)
    d = smin(d, cone(q, (.047 if FEM else .051, .004, -.050), (.013, -.068, -.088), .021, .017 if FEM else .020), .028); d = smin(d, ell(q, (0, -.076, -.091), (.017 if FEM else .022, .016, .014)), .018)
    d = smin(d, ball(q, (.042, -.062, -.020), .0235), .030); d = smin(d, cone(q, (.010, -.092, .030), (.054, -.066, .031), .010, .008), .016)
    d = smin(d, cone(q, (0, -.090, .026), (0, -.112, -.022), .0068, .0100), .011); d = smin(d, ell(q, (.0105, -.100, -.0275), (.0080, .0095, .0066)), .009)
    d = smin(d, ell(q, (0, -.078, -.056), (.029, .016, .022)), .018); d = smin(d, ell(q, (0, -.0865, -.0530), (.0165, .0080, .0044)), .007); d = smin(d, ell(q, (0, -.0852, -.0625), (.0140, .0088, .0050)), .007)
    d = smax(d, -ell(q, (.032, -.107, .006), (.021, .022, .0130)), .012)
    lid = smax(ball(q, C, .0212), -ell(q, (.0326, -.0950, .0028), (.0182, .0230, .0084), turn('y', -.12)), .0022); d = smin(d, lid, .0045)
    d = smin(d, cone(q, (.0150, -.0900, .0165), (.0445, -.0790, .0150), .0022, .0018), .005)
    d = smax(d, -cone(q, (0, -.0960, -.0576), (.0215, -.0850, -.0562), .0015, .0010), .003); d = smax(d, -ell(q, (.0062, -.107, -.0330), (.0034, .006, .0026)), .003)
    ear = smin(ell(q, (.0800, .010, -.002), (.0085, .019, .031), turn('x', -.18)), ell(q, (.076, .004, -.026), (.007, .010, .011)), .008); ear = smax(ear, -ell(q, (.0885, .006, .003), (.0062, .011, .020), turn('x', -.18)), .005); d = smin(d, ear, .006)
    neck = smin(cone(q, (0, .018, -.060), (0, .030, -.260), .051, .064), cone(q, (.036, .024, -.050), (.012, -.030, -.215), .014, .012), .018); return smin(d, neck, .022)
hadd('head', skull, (-.10, -.15, 1.49), (.10, .12, 1.88), 'skin', h=.0022)
def lips(p):
    q = HP(p); m = mouth(q); return smax(smax(skull(p) - .0004 - .0007 * np.clip(-m / .003, 0, 1), m, .0012), q[1] + .070, .001)
hadd('lips', lips, (-.03, -.13, 1.66), (.03, -.08, 1.70), 'lip', h=.0011)
eye = lambda p: ball(HP(p), C, .0196)
hadd('eye', eye, (-.055, -.115, 1.72), (.055, -.06, 1.768), 'white', h=.0016)
def disc(r, lift):
    a = V(-.02, -1, -.02); a /= np.linalg.norm(a)
    def fn(p):
        q = HP(p); w = [q[i] - C[i] for i in range(3)]; along = w[0] * a[0] + w[1] * a[1] + w[2] * a[2]; side = np.sqrt(np.maximum(0, w[0] ** 2 + w[1] ** 2 + w[2] ** 2 - along ** 2)); return np.maximum(np.maximum(ball(q, C, .0196 + lift), side - r), -along)
    return fn
hadd('iris', disc(.0112, .0006), (-.055, -.115, 1.72), (.055, -.06, 1.768), 'iris', h=.0010)
hadd('pupil', disc(.0056, .0010), (-.055, -.115, 1.72), (.055, -.06, 1.768), 'dark', h=.0008)
def lash(p):
    q = HP(p); s = np.abs(ball(q, C, .0220)) - .0012; e = ell(q, (.0326, -.0950, .0032), (.0202, .0250, .0106), turn('y', -.12)); i = ell(q, (.0326, -.0950, .0021), (.0182, .0250, .0082), turn('y', -.12)); return np.maximum(np.maximum(np.maximum(s, e), -i), O[2] + .0042 - p[2])
hadd('lash', lash, (-.06, -.12, 1.735), (.06, -.06, 1.765), 'dark', h=.0009)
def brow(p):
    q = HP(p); t = np.clip((q[0] - .014) / .042, 0, 1); z = .0268 + .0105 * np.sin(t * 2.05) - .0060 * t; w = (.0030 if FEM else .0040) * (1 - .72 * t ** 1.6) * np.clip((q[0] - .0125) / .004, 0, 1)
    return smax(smax(skull(p) - .0021 - .0004 * np.sin(q[0] * 1500 + q[2] * 900), np.abs(q[2] - z) - w, .0012), np.maximum(.0135 - q[0], q[0] - .056), .001)
if not WARDEN: hadd('brow', brow, (-.07, -.125, 1.752), (.07, -.05, 1.79), 'hair', h=.0010)
hadd('mouthline', lambda p: (lambda q: np.maximum(cone(q, (0, -.0950, -.0576), (.0200, -.0845, -.0563), .0021, .0014), np.maximum(np.abs(q[2] + .0576 - q[0] * .06) - .00055, skull(p) - .0010)))(HP(p)), (-.03, -.125, 1.670), (.03, -.08, 1.692), 'dark', h=.0007) if not WARDEN else None
# Hair: thick locks combed back from the brow, shorter at the sides.
def hair(p):
    q = [p[0], p[1] - O[1], p[2] - O[2]]; cap = smax(ell(q, (0, .018, .034), (.0835, .1010, .0985)), .004 + np.maximum(0, -q[1] - .006) * .92 - np.maximum(0, q[1]) * .72 - q[2], .010); d = cap; g = np.random.default_rng(7)
    for i in range(46):
        a = (i % 23) / 22 * 2 - 1; row = i // 23; x0 = a * (.064 - .012 * row); y0 = -.074 + .034 * row + .030 * a * a; z0 = .078 + .016 * row - .034 * a * a; j = g.random(4) - .5
        d = smin(d, chain(q, [((x0, y0, z0), .0075), ((x0 * 1.12 + j[0] * .014, y0 + .046, z0 + .016 - .010 * a * a + j[1] * .006), .0135), ((x0 * 1.10 + j[2] * .020, y0 + .112, z0 + .004 + j[3] * .010), .0120), ((x0 * .95 + j[0] * .02, y0 + .160, z0 - .040 + j[1] * .02), .0030)], .010), .0055)
    for i in range(22):
        t = 1.22 + (i % 11) / 10 * 1.85; m = 1 if i < 11 else -1; j = g.random(3) - .5; sx_, cy_ = np.sin(t) * m, -np.cos(t)
        d = smin(d, chain(q, [((sx_ * .080, cy_ * .094 + .018, .062), .0120), ((sx_ * .0865, cy_ * .101 + .020, .016 + j[0] * .008), .0125), ((sx_ * .080 + j[1] * .006, cy_ * .098 + .022, -.018 - .030 * (t > 1.7) + j[2] * .010), .0040)], .010), .006)
    if not FEM: d = smax(d, -np.maximum(-ell(q, (0, .018, .040), (.0905, .1110, .106)), np.abs(q[2] - .070 + q[1] * .16) - .0135), .005)
    return d + .0010 * np.sin(q[0] * 620 + 3 * wob(p, 40, 5)) * (q[1] > -.09)
if not WARDEN and not FEM: hadd('hair', hair, (-.115, -.13, 1.70), (.115, .15, 1.90), 'hair', h=.0021)

# ---------------------------------------------------------------- clothes
def arms(p, k=0.0):
    k = k - .006 if FEM else k + .003 if WARDEN else k; q = [np.abs(p[0]), p[1], p[2]]; return smin(smin(cone(q, (.158, .004, 1.424), J['el'], .073 + k, .054 + k), cone(q, (.040, .014, 1.500), (.160, .004, 1.446), .040 + k, .054 + k), .03), cone(q, J['el'], (.655, -.002, 1.432), .054 + k, .046 + k), .02)
TW = np.array([1.04, .96, .88, .90, .90, .92, .96, 1.0]) if FEM else np.array([1.02, 1.03, 1.05, 1.03, 1.02, 1, 1, 1]) if WARDEN else np.ones(8)
def trunk(p, k=0.0):
    return loft(p, [.955, 1.02, 1.12, 1.26, 1.37, 1.445, 1.500, 1.53], list(np.array([.160, .150, .143, .174, .200, .172, .098, .072]) * TW + k), [.118 + k, .111 + k, .107 + k, .130 + k, .134 + k, .110 + k, .080 + k, .066 + k], [.004, .003, .0, -.004, .002, .008, .012, .014], 2.35)
def jacket0(p): return smin(trunk(p), arms(p), .045)
def jacket(p):
    q = [np.abs(p[0]), p[1], p[2]]; d = jacket0(p) - .004 * wob(p, 13, 3); arm = np.clip((q[0] - .19) / .05, 0, 1)
    d -= arm * (creases(q, 0, .425, .070, 150, .0046, 11) + creases(q, 0, .600, .045, 190, .0036, 12) + creases(q, 0, .245, .045, 120, .0040, 13)) + (1 - arm) * creases(p, 2, 1.055, .052, 135, .0040, 14)
    d = smin(d, smax(jacket0(p) - .010, np.abs(p[2] - .985) - .026, .006), .006) + (np.abs(p[2] - .985) < .024) * .0011 * np.sin(p[0] * 700) * (np.abs(p[1]) < .2)
    d = smin(d, smax(arms(p) - .008, np.abs(q[0] - .640) - .020, .005), .005)
    d = smax(d, -smax(np.abs(p[0]) - .0016, np.maximum(p[1] + .03, .0 * p[1]) + 0 * p[2], .001), .003)
    for z, w in ((1.300, .088), (1.095, .100)): s = smax(smax(trunk(p) - .0085, np.abs(q[0] - .088) - w / 2, .006), smax(np.abs(p[2] - z) - .040, p[1] + .03, .006), .006); d = smin(d, s, .003); d = smin(d, smax(smax(trunk(p) - .0125, np.abs(q[0] - .088) - w / 2 - .003, .005), smax(np.abs(p[2] - z - .030) - .014, p[1] + .03, .004), .004), .002)
    yoke = np.abs(p[2] - (1.395 - .10 * q[0])) - .0012; d = smax(d, -np.maximum(yoke, q[0] - .20) - .0004, .002) if False else d
    return smax(d, p[2] - 1.505, .01)
add('jacket', jacket, (-.72, -.18, .945), (.72, .18, 1.54), 'main', h=.0040)
add('undershirt', lambda p: np.maximum(trunk(p, -.010), np.maximum(1.42 - p[2], -(p[1] + .0) - .2)), (-.13, -.12, 1.40), (.13, .12, 1.535), 'second', h=.005)
def collar(p):
    q = [np.abs(p[0]), p[1], p[2]]; t = np.clip(p[2] - 1.350, 0, .16)
    lapel = smax(smax(np.abs(jacket0(p) - .012) - .0165, np.maximum(q[0] - (.052 + .24 * t), (.012 + .20 * t) - q[0]), .012), np.maximum(np.maximum(1.350 - p[2], p[2] - 1.500), p[1] - .0), .012)
    roll = chain(q, [((0, .094, 1.530), .027), ((.064, .068, 1.528), .027), ((.090, .006, 1.506), .027), ((.078, -.070, 1.468), .025)], .02); return smin(lapel, roll, .024) - .0026 * wob(p, 170, 31, 6) - .0014 * wob(p, 340, 32, 5)
if not WARDEN: add('collar', collar, (-.17, -.19, 1.32), (.17, .15, 1.59), 'fleece', h=.0030)
def scarf(p):
    q = [np.abs(p[0]), p[1], p[2]]; d = chain(q, [((0, .072, 1.548), .017), ((.052, .044, 1.545), .018), ((.066, -.012, 1.527), .019), ((.042, -.078, 1.505), .022), ((0, -.102, 1.490), .024)], .016); d = smin(d, chain(p, [((.004, -.112, 1.488), .019), ((.012, -.146, 1.440), .018), ((.018, -.156, 1.365), .021)], .012), .010); return d - .0034 * np.sin((p[2] * 1.0 + p[1] * .35) * 260 + 3 * wob(p, 22, 41))
if not WARDEN: add('scarf', scarf, (-.11, -.20, 1.32), (.11, .12, 1.58), 'second', h=.0030)
# Webbing lies on the jacket because it is cut out of the jacket's own surface, lifted a few millimetres.
def strap(band, off=.0105, th=.0022): return lambda p: smax(np.abs(jacket0(p) - off) - th, band(p), .0015)
sx = lambda p: np.abs(np.abs(p[0]) - (.105 - .10 * np.clip(1.40 - p[2], 0, .3))) - .0150
add('harness', strap(lambda p: np.maximum(np.maximum(sx(p), np.abs(p[0]) - .16), 1.02 - p[2])), (-.18, -.17, 1.0), (.18, .18, 1.53), 'web', h=.0030)
add('chestband', strap(lambda p: np.maximum(np.abs(p[2] - 1.205) - .0140, np.abs(p[0]) - .200), .0135), (-.22, -.18, 1.18), (.22, .18, 1.23), 'web', h=.0028)
def belt0(p): return loft(p, [.90, .955, 1.02], [.166, .164, .158], [.126, .123, .118], [.004, .004, .003], 2.35)
add('belt', lambda p: smax(np.abs(belt0(p) - .003) - .0034, np.abs(p[2] - .948) - .0200, .002), (-.19, -.15, .92), (.19, .15, .975), 'leather', h=.0030)
def buckles(p):
    y = -.1385; d = smax(box(p, (0, -.1345, .948), (.056, .010, .046), .004), -box(p, (0, -.1345, .948), (.036, .03, .026), .003), .001); d = np.minimum(d, box(p, (.006, -.1385, .948), (.030, .005, .005), .002)); q = [np.abs(p[0]), p[1], p[2]]
    d = np.minimum(d, box(p, (0, -.1430, 1.205), (.040, .012, .036), .005)); d = np.minimum(d, smax(torus(q, (.0865, -.1410, 1.205), .0150, .0030, turn('x', np.pi / 2)), -(p[1] + .3), .001))
    return np.minimum(d, box(p, (0, -.1190, 1.300), (.007, .010, .014), .002))
add('buckles', buckles, (-.12, -.165, .91), (.12, -.10, 1.32), 'metal', h=.0022)
def legs0(p, k=0.0):
    q = [np.abs(p[0]), p[1], p[2]]; a = cone(q, (.088, .006, .885), (.117, -.018, .545), .101 + k, .073 + k); a = smin(a, cone(q, (.117, -.018, .545), (.122, .018, .27), .073 + k, .066 + k), .03); return smin(a, loft(p, [.84, .90, .965], [.158 + k, .168 + k, .163 + k], [.118 + k, .126 + k, .122 + k], [.006, .005, .004], 2.4), .03)
def trousers(p):
    q = [np.abs(p[0]), p[1], p[2]]; d = legs0(p) - .0045 * wob(p, 12, 51) - creases(q, 2, .52, .070, 80, .0055, 52) - creases(q, 2, .315, .045, 105, .0085, 53) - creases(q, 2, .84, .055, 70, .0050, 54)
    d = smin(d, smax(smax(legs0(p) - .014, np.abs(p[2] - .70) - .075, .010), smax(.150 - q[0], np.abs(p[1] + .0) - .058, .010), .008), .004); d = smin(d, smax(smax(legs0(p) - .0195, np.abs(p[2] - .764) - .018, .005), smax(.150 - q[0], np.abs(p[1]) - .061, .005), .005), .002)
    d = smin(d, smax(smax(legs0(p) - .0068, np.abs(p[2] - .535) - .072, .008), smax(np.abs(q[0] - .119) - .048, p[1] + .030, .008), .008), .0025); return smax(d, p[2] - .955, .006)
add('trousers', trousers, (-.25, -.18, .20), (.25, .17, .97), 'second', h=.0040)
def shaft(p, k=0.0): q = [np.abs(p[0]), p[1], p[2]]; return cone(q, (.122, .018, .300), (.122, .020, .085), .079 + k, .057 + k)
def foot(p, k=0.0):
    q = [np.abs(p[0]) - .122, p[1], p[2]]; a = chain(q, [((0, .050, .060), .050 + k), ((.001, -.030, .072), .054 + k), ((.005, -.110, .056), .052 + k), ((.006, -.168, .050), .045 + k)], .03); return smax(a, .018 - p[2], .008)
def boots(p):
    q = [np.abs(p[0]), p[1], p[2]]; d = smin(shaft(p), foot(p), .03) - creases(q, 2, .150, .035, 150, .0040, 61); d = smax(d, p[2] - .315, .006); d = smin(d, smax(np.abs(shaft(p, .004)) - .006, np.abs(p[2] - .305) - .014, .005), .004)
    return smin(d, smax(foot(p, .0050), p[1] + .128, .004), .003)
add('boots', boots, (-.23, -.24, .012), (.23, .13, .335), 'boot', h=.0036)
add('soles', lambda p: smax(smax(foot(p, .0085), np.abs(p[2] - .016) - .0160, .003), -(np.maximum(np.abs((p[1] % .030) - .015) - .0045, p[2] - .008)), .002), (-.23, -.25, -.004), (.23, .13, .042), 'dark', h=.0032)
bs = lambda p: smin(shaft(p), foot(p), .03)
add('bootstraps', lambda p: smax(np.abs(bs(p) - .0055) - .0026, np.minimum(np.abs(p[2] - .245) - .0115, np.minimum(np.abs(p[2] - .185) - .0115, np.abs(p[2] - .098 - (p[1] + .03) * .55) - .0120)), .0015), (-.23, -.16, .04), (.23, .13, .27), 'leather', h=.0030)
def bootclips(p):
    q = [np.abs(p[0]), p[1], p[2]]; d = 9
    for z, r in ((.245, .0755), (.185, .0700)): d = np.minimum(d, box(q, (.122 + r + .003, .019, z), (.011, .030, .027), .003))
    return d
add('bootclips', bootclips, (-.23, -.01, .16), (.23, .05, .27), 'metal', h=.0026)

# ---------------------------------------------------------------- hands: palm down, thumb forward
FING = {'Index': (-.0265, .072, .0092), 'Middle': (-.0085, .080, .0095), 'Ring': (.0095, .074, .0090), 'Pinky': (.0265, .058, .0080)}
K = {}
for n, (y, L, r) in FING.items():
    a = np.array([.762 - abs(y + .005) * .35, y - .004, 1.434]); d = np.array([1, y * 1.1, -.05]); d /= np.linalg.norm(d); K[n] = [a, a + d * L * .46, a + d * L * .76, a + d * L] + [r]
K['Thumb'] = [np.array(a) for a in ((.700, -.034, 1.424), (.731, -.062, 1.414), (.757, -.079, 1.410), (.779, -.090, 1.408))] + [.0112]
def finger(p, n, k=0.0):
    a, b, c, e, r = K[n]; return chain(p, [(a, r * 1.12 + k), (b, r + k), (c, r * .92 + k), (e, r * .78 + k)], .004)
def palm(p, k=0.0):
    d = box(p, (.722, -.004, 1.4335), (.086 + 2 * k, .078 + 2 * k, .030 + 2 * k), .0145); d = smin(d, cone(p, (.668, -.004, 1.432), (.700, -.004, 1.433), .030 + k, .030 + k), .018)
    d = smin(d, cone(p, (.694, -.024, 1.424), K['Thumb'][1], .0185 + k, .0130 + k), .014)
    for n in FING: d = smin(d, ball(p, K[n][0], K[n][4] * 1.22 + k), .010)
    return d
def hand(p): 
    f = np.minimum.reduce([finger(p, n) for n in K]); return smin(palm(p), f, .0045)
W0, HK = V(.660, -.004, 1.432), 1.16
big = lambda fn: (lambda p: fn([(p[i] - W0[i]) / HK + W0[i] for i in range(3)]) * HK)
bb = lambda c: [(c[i] - W0[i]) * HK + W0[i] for i in range(3)]
add('hand', big(hand), bb((.67, -.11, 1.385)), bb((.86, .05, 1.465)), 'skin', h=.0022, mirror=True)
def glove(p):
    d = smin(palm(p, .0028), np.minimum.reduce([np.maximum(finger(p, n, .0026), (p[0] - (K[n][1][0] - .004)) if n != 'Thumb' else ((p[0] - .742) * .6 - (p[1] + .07) * .8)) for n in K]), .004); d = smin(d, smax(cone(p, (.640, -.004, 1.432), (.690, -.004, 1.433), .0420, .0345), .640 - p[0], .004), .005)
    return smin(d, box(p, (.745, -.004, 1.452), (.030, .064, .008), .0035), .004)
add('glove', big(glove), bb((.625, -.10, 1.375)), bb((.80, .05, 1.485)), 'leather', h=.0024, mirror=True)

# ---------------------------------------------------------------- goggles and kite pack
GP, GX = ((.0335, -.1010, .0050), -.02) if WARDEN else ((.0345, -.0985, .0830), -.34); BZ = -.066 if WARDEN else 0
def band(p): q = [p[0], p[1] - O[1], p[2] - O[2]]; return smax(np.abs(ell(q, (0, .018, .040), (.0925, .1130, .108)) - .0010) - .0024, np.abs(q[2] - .070 - BZ + q[1] * .16) - .0115, .001)
if not FEM: hadd('strap', band, (-.115, -.13, 1.70 if WARDEN else 1.76), (.115, .16, 1.86), 'leather', h=.0026)
G = lambda p: [np.abs(p[0]), p[1] - O[1], p[2] - O[2]]; gr = turn('z', .34) @ turn('x', GX)
def lens(p, R, a, b): q = local(G(p), GP, gr); s = np.sqrt(q[0] ** 2 + q[2] ** 2); return smax(s - R, np.abs(q[1] - (a + b) / 2) - (b - a) / 2, .002)
if not FEM: hadd('rims', lambda p: np.minimum(smax(lens(p, .0305, -.013, .012), -lens(p, .0225, -.03, -.004), .0015), cone(G(p), (0, GP[1] - .0135, GP[2] + .004), (.012, GP[1] - .0115, GP[2] + .003), .0045, .0045)), (-.08, -.15, 1.70 if WARDEN else 1.77), (.08, -.06, 1.79 if WARDEN else 1.87), 'metal', h=.0020)
if not FEM: hadd('lenses', lambda p: lens(p, .0230, -.0075, .002), (-.08, -.15, 1.70 if WARDEN else 1.77), (.08, -.06, 1.79 if WARDEN else 1.87), 'glass', h=.0020)
def pack(p):
    d = box(p, (0, .198, 1.235), (.235 - 0, .115, .330), .036); d = smin(d, box(p, (0, .252, 1.165), (.170, .050, .150), .020), .006); d = smin(d, box(p, (0, .200, 1.385), (.250, .135, .050), .020), .005); q = [np.abs(p[0]), p[1], p[2]]; d = smin(d, box(q, (.128, .195, 1.160), (.050, .085, .140), .020), .006)
    return d - .0030 * wob(p, 26, 71) - creases(p, 2, 1.34, .03, 160, .0022, 72)
add('pack', pack, (-.18, .11, 1.05), (.18, .30, 1.43), 'leather', h=.0040)
def kite(p): t = p[0] * .06; r = np.sqrt((p[1] - .205) ** 2 + (p[2] - 1.445 - t) ** 2); a = np.arctan2(p[2] - 1.445 - t, p[1] - .205); return smax(r - .046 - .0035 * np.sin(a * 2 + r * 420) - .002 * wob(p, 30, 81), np.abs(p[0]) - .245, .010)
add('kite', kite, (-.27, .14, 1.37), (.27, .27, 1.52), 'main', h=.0036)
add('spars', lambda p: np.minimum(cone(p, (-.300, .205, 1.427), (.300, .205, 1.463), .0075, .0075), cone(p, (-.285, .222, 1.440), (.310, .190, 1.452), .0060, .0060)), (-.33, .17, 1.40), (.33, .24, 1.49), 'metal', h=.0030)
def ties(p):
    r = np.sqrt((p[1] - .205) ** 2 + (p[2] - 1.445 - p[0] * .06) ** 2); d = np.maximum(np.abs(r - .0520) - .0028, np.abs(np.abs(p[0]) - .110) - .0125); s = np.maximum(np.abs(box(p, (0, .205, 1.250), (.262, .162, .420), .040)) - .0024, np.abs(np.abs(p[0]) - .062) - .0110); return np.minimum(d, np.maximum(s, np.maximum(.15 - p[1], p[2] - 1.42)))
add('ties', ties, (-.15, .13, 1.03), (.15, .30, 1.51), 'web', h=.0030)
HL = lambda p: [p[0], p[1] - O[1], p[2] - O[2]]
if FEM:
    # Marigold: a knotted headscarf, a swept fringe, a braid over one shoulder and a quilted skirt-coat.
    kerch = lambda q: .012 + np.maximum(0, -q[1] - .020) * .92 - np.maximum(0, q[1]) * .55
    def hairf(p):
        q = HL(p); d = smax(ell(q, (0, .018, .034), (.0830, .1005, .0985)), -.012 + np.maximum(0, -q[1] - .004) * .95 - np.maximum(0, q[1]) * .60 - q[2], .010); g = np.random.default_rng(9)
        for i in range(9):
            t = i / 8; j = g.random(3) - .5; x = .050 - .105 * t; d = smin(d, chain(q, [((.046, -.060, .084), .0080), ((x * .9 + .012, -.083 + .018 * abs(t - .35), .070 - .020 * t), .0105), ((x - .010, -.078 + .046 * t * t, .046 - .038 * t + j[0] * .006), .0085), ((x - .016, -.066 + .066 * t * t, .030 - .062 * t), .0025)], .010), .006)
        for m in (1, -1):
            for i in range(5): j = g.random(2) - .5; d = smin(d, chain(q, [((.076 * m, -.030 + i * .020, .048), .0100), ((.0835 * m, -.026 + i * .024, .004), .0110), ((.074 * m, .004 + i * .024, -.036 + j[0] * .01), .0050)], .01), .006)
        return d + .0008 * np.sin(q[0] * 640 + 3 * wob(p, 40, 5))
    hadd('hair', hairf, (-.11, -.13, 1.66), (.11, .14, 1.86), 'hair', h=.0020)
    def scarfhead(p): q = HL(p); return smax(np.abs(ell(q, (0, .020, .036), (.0905, .1085, .1060)) + .0015 * np.sin(q[1] * 190 + q[0] * 60 + 2 * wob(p, 25, 91))) - .0026, kerch(q) + .012 - q[2], .003)
    hadd('kerchief', scarfhead, (-.115, -.13, 1.70), (.115, .16, 1.90), 'main', h=.0024)
    def knot(p):
        q = HL(p); d = ell(q, (0, .134, -.006), (.022, .017, .017)); d = smin(d, chain(q, [((.010, .138, -.012), .011), ((.030, .158, -.050), .017), ((.038, .164, -.098), .006)], .01), .006); return smin(d, chain(q, [((-.010, .138, -.012), .011), ((-.026, .152, -.056), .016), ((-.044, .158, -.088), .006)], .01), .006) - .0012 * np.sin(q[2] * 300)
    hadd('knot', knot, (-.075, .10, 1.61), (.075, .20, 1.76), 'main', h=.0026)
    def braid(p):
        d = None
        for i in range(25):
            t = i / 24; c = np.array([curve([0, .35, .7, 1], [-.052, -.096, -.118, -.112], t), curve([0, .35, .7, 1], [.088, .018, -.108, -.160], t), curve([0, .35, .7, 1], [1.650, 1.548, 1.470, 1.300], t)], float).ravel(); s_ = 1 if i % 2 else -1; q = ell(p, (c[0] + s_ * .0070, c[1], c[2]), (.0180 - .006 * t, .0160 - .004 * t, .0215), turn('y', s_ * .55)); d = q if d is None else smin(d, q, .0035)
        return d + .0007 * np.sin(p[0] * 900 + p[2] * 500)
    add('braid', braid, (-.16, -.20, 1.26), (-.01, .12, 1.69), 'hair', h=.0024)
    hadd('earring', lambda p: torus(HP(p), (.0830, .004, -.044), .0085, .0018, turn('y', 1.4)), (-.10, -.04, 1.67), (.10, .02, 1.71), 'metal', h=.0010)
if FEM or WARDEN:
    lenz = .60 if WARDEN else .74; zz = [lenz - .02, .80, .97]
    def coat(p):
        d = np.abs(loft(p, zz, [.246 if WARDEN else .236, .212, .167], [.196 if WARDEN else .180, .160, .128], [.012, .008, .004], 2.3) - .006 - .0060 * np.sin(np.arctan2(p[0], -p[1]) * 9 + 1.2 * wob(p, 8, 95)) * np.clip((.95 - p[2]) / .3, 0, 1)) - .0042
        slit = np.where(p[1] < 0, np.abs(p[0]) - .012 - .30 * np.maximum(0, .94 - p[2]), np.where(p[2] > .79, 9, np.abs(p[0]) - .002 - .16 * np.maximum(0, .80 - p[2]))); return smax(smax(d, -slit, .006), np.maximum(lenz - p[2], p[2] - .962), .004)
    add('coat', coat, (-.27, -.24, lenz - .03), (.27, .24, .98), 'main' if WARDEN else 'fleece', h=.0040)
if WARDEN:
    # Squallwarden: a deep storm hood on a shoulder mantle, dust mask with two filters, goggles down.
    def hood(p):
        q = HL(p); sh = ell(q, (0, .026, .024), (.112, .138, .134)); sh = smin(sh, ell(q, (0, .100, .064), (.060, .070, .070)), .05); sh = smin(sh, cone(q, (0, .030, -.050), (0, .034, -.190), .098, .100), .05) - .0035 * np.sin(q[1] * 70 + q[2] * 40 + 2 * wob(p, 16, 96))
        d = np.abs(sh) - .0060; hole = ell(q, (0, -.150, -.006), (.080, .110, .112)); d = smin(smax(d, -hole, .006), smax(np.abs(hole) - .0085, np.abs(sh) - .0095, .006), .006); return smax(d, -.190 - q[2], .006)
    hadd('hood', hood, (-.14, -.16, 1.54), (.14, .20, 1.92), 'main', h=.0032)
    def mantle(p):
        q = [np.abs(p[0]), p[1], p[2]]; b = smin(jacket0(p) - .020, cone(p, (0, .012, 1.46), (0, .016, 1.56), .118, .104), .04); hem = 1.372 - .030 * np.cos(q[0] * 9) + .10 * np.maximum(0, q[0] - .10) + .008 * np.sin(p[0] * 60 + 3 * wob(p, 14, 97))
        return smax(np.abs(b - .003 * wob(p, 24, 98)) - .0048, np.maximum(np.maximum(hem - p[2], q[0] - .262), p[2] - 1.575), .005)
    add('mantle', mantle, (-.29, -.20, 1.30), (.29, .20, 1.60), 'second', h=.0036)
    def mask(p): q = HL(p); return smax(np.abs(skull(p) - .0060) - .0034, np.maximum(np.maximum(q[2] + .012 + 1.1 * np.maximum(0, .028 - np.abs(q[0])) * -.6, -.112 - q[2]), q[1] + .012), .004)
    hadd('mask', mask, (-.09, -.15, 1.61), (.09, .0, 1.75), 'leather', h=.0022)
    mr_ = turn('z', .62) @ turn('x', .25)
    def cans(p):
        q = local(HP(p), (.0400, -.0960, -.0640), mr_); s_ = np.sqrt(q[0] ** 2 + q[2] ** 2); d = smax(s_ - .0215, np.abs(q[1]) - .0150, .003); d = smax(d, -np.maximum(np.abs(s_ - .0120) - .0028, q[1] + .0115), .001); return np.minimum(d, smax(ball(HP(p), (0, -.112, -.058), .0135), -.3 - p[2], .002))
    hadd('cans', cans, (-.09, -.16, 1.64), (.09, -.05, 1.71), 'metal', h=.0018)
print(f'[hero] {look}: {len(parts)} parts, {sum(len(o.data.polygons) for o in parts)} quads in {time.time() - T0:.1f}s', flush=True)

# ---------------------------------------------------------------- draft renders
def shots(cams):
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x, sc.render.resolution_y = 620, 900; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Punchy'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (.42, .46, .50, 1); bg.inputs[1].default_value = .35
    for loc, e, s, c in (((-2.2, -2.6, 3.2), 190, 1.2, (1, .88, .72)), ((2.6, -1.4, 1.8), 45, 2, (.7, .85, 1)), ((.8, 2.6, 2.6), 170, .8, (1, .9, .8))):
        l = bpy.data.lights.new('l', 'AREA'); l.energy, l.size, l.color = e, s, c; lo = bpy.data.objects.new('l', l); lo.location = loc; lo.rotation_euler = (Vector((0, 0, 1.2)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(lo)
    cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.lens = 70
    for n, d, at, dist, res in cams:
        sc.render.resolution_x, sc.render.resolution_y = res; d = Vector(d).normalized(); cam.location = Vector(at) + d * dist; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.join(out, f'{look}-{n}.png'); bpy.ops.render.render(write_still=True)
if DRAFT: shots([('front', (.35, -1, .10), (0, 0, .95), 4.6, (980, 900)), ('back', (-.45, 1, .18), (0, .05, .95), 4.6, (980, 900)), ('face', (.42, -1, .04), (0, -.03, 1.72), 1.05, (700, 900))]); print(f'[hero] rendered {time.time() - T0:.1f}s')
if DRAFT: sys.exit(0)

# ================================================================ game mesh: reduce, bind, bake, export
import bmesh, math
from mathutils import Matrix, Quaternion
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')); LEFT = [n for n in ('Shoulder', 'UpperArm', 'LowerArm', 'Wrist', 'UpperLeg', 'LowerLeg', 'Foot', 'PT')] + [f'{n}{i}' for n in K for i in (1, 2, 3, 4)]
# Triangles each part may keep. Spent where the camera looks: head, hands and silhouette.
BUD = dict(head=2300, lips=130, eye=150, iris=50, pupil=36, lash=110, brow=110, hair=1900, jacket=2500, undershirt=60, collar=620, scarf=460, harness=420, chestband=170, belt=200, buckles=260, trousers=1650, boots=1050, soles=360, bootstraps=420, bootclips=120, hand=620, glove=430, strap=200, rims=360, lenses=90, pack=620, kite=300, spars=70, ties=300, hood=1500, mask=420, coat=1100, braid=620, visor=200, mouthline=36, kerchief=760, knot=240, earring=90, mantle=800, cans=260)
ss = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(max(0.0, min(1.0, (v - a) / (b - a))))
def spine(z):
    st = [('Hips', .93), ('Abdomen', 1.04), ('Torso', 1.20), ('Chest', 1.37)]
    if z <= st[0][1]: return {'Hips': 1.0}
    for (a, za), (b, zb) in zip(st, st[1:]):
        if z < zb: t = ss(za, zb, z); return {a: 1 - t, b: t}
    return {'Chest': 1.0}
def blend(a, b, t): return {k: a.get(k, 0) * (1 - t) + b.get(k, 0) * t for k in {*a, *b}}
def bind(part, p, side):
    x, y, z = p; S_ = '.L' if x >= 0 else '.R'; ax = abs(x)
    if part in ('lips', 'eye', 'iris', 'pupil', 'lash', 'brow', 'hair', 'strap', 'rims', 'lenses', 'mask', 'visor', 'mouthline', 'kerchief', 'knot', 'earring', 'cans'): return {'Head': 1}
    if part == 'braid': return blend(blend(spine(z), {'Neck': 1}, ss(1.48, 1.55, z)), {'Head': 1}, ss(1.56, 1.63, z))
    if part in ('head', 'hood'): return blend(blend({'Chest': 1}, {'Neck': 1}, ss(1.44, 1.50, z)), {'Head': 1}, ss(1.525, 1.585, z))
    if part in ('pack', 'kite', 'spars', 'ties'): return {'Chest': 1}
    if part in ('collar', 'scarf', 'undershirt'): return blend(spine(z), {'Neck': 1}, .45 * ss(1.50, 1.57, z))
    if part in ('boots', 'soles', 'bootstraps', 'bootclips'): return blend({'Foot' + S_: 1}, {'LowerLeg' + S_: 1}, ss(.085, .185, z))
    if part in ('hand', 'glove'):
        s_ = '.L' if side > 0 else '.R'; q = np.array([(x * side - W0[0]) / HK + W0[0], (y - W0[1]) / HK + W0[1], (z - W0[2]) / HK + W0[2]]); best = None
        for n, ks in K.items():
            for i in range(3):
                a, b = ks[i], ks[i + 1]; t = float((q - a) @ (b - a) / ((b - a) @ (b - a))); d = float(np.linalg.norm(q - a - (b - a) * min(1, max(0, t))))
                if best is None or d < best[0]: best = (d, n, i, t)
        d, n, i, t = best; L = float(np.linalg.norm(K[n][i + 1] - K[n][i])); m = .0065 / L; up = f'{n}{i}{s_}' if i else 'Wrist' + s_; me, dn = f'{n}{i + 1}{s_}', f'{n}{i + 2}{s_}'
        w = blend({up: 1}, {me: 1}, ss(-m, m, t)) if t < .5 or i == 2 else blend({me: 1}, {dn: 1}, ss(1 - m, 1 + m, t))
        return blend({'LowerArm' + s_: 1}, w, ss(.645, .680, q[0]))
    legs = part in ('trousers', 'coat')
    if legs or part == 'belt':
        if part == 'belt' or z > .985: return {'Hips': 1} if z < .96 else spine(z)
        l = ss(-.035, .035, x); th = blend({'UpperLeg.R': 1}, {'UpperLeg.L': 1}, l); lo = blend({'LowerLeg.R': 1}, {'LowerLeg.L': 1}, l); return blend(blend(lo, th, ss(.475, .590, z)), {'Hips': 1}, ss(.845, .965, z))
    arm = 1.0 if ax > .235 else ss(.115, .225, ax) * ss(1.285, 1.375, z); a = blend({'Shoulder' + S_: 1}, {'UpperArm' + S_: 1}, ss(.135, .205, ax)); a = blend(a, {'LowerArm' + S_: 1}, ss(.382, .478, ax)); return blend(spine(z), blend(a, {'Wrist' + S_: 1}, .5 * ss(.66, .71, ax)), arm)
def apply(o):
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg); o.modifiers.clear(); o.data = me
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = o.data.name = name; return o
def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
low = []
for o in parts:
    c = o.copy(); c.data = o.data.copy(); bpy.context.collection.objects.link(c); m = c.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, BUD.get(o['part'], 300) / (len(o.data.polygons) * 2)); m.use_collapse_triangulate = True; apply(c); me = c.data; g = {}
    for v in me.vertices:
        for n, w in bind(o['part'], tuple(v.co), o['side']).items():
            if w > .01: g.setdefault(n, c.vertex_groups.get(n) or c.vertex_groups.new(name=n)).add([v.index], w, 'REPLACE')
    z = me.attributes.new('zone', 'INT', 'FACE'); z.data.foreach_set('value', [ZONES.index(o.data.materials[0].name)] * len(me.polygons)); f = me.attributes.new('dense', 'INT', 'FACE'); f.data.foreach_set('value', [1 if o['part'] in ('head', 'lips', 'eye', 'iris', 'pupil', 'lash', 'brow', 'mouthline') else 0] * len(me.polygons)); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); low.append(c)
low = join(low, 'lod0'); high = join(parts, 'high'); print(f'[hero] game mesh {tris(low)} tris from {len(high.data.polygons) * 2}  {time.time() - T0:.1f}s', flush=True)
bpy.ops.object.select_all(action='DESELECT'); low.select_set(True); bpy.context.view_layer.objects.active = low; low.data.uv_layers.new(name='UVMap')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=.001, area_weight=.2); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
uv = low.data.uv_layers['UVMap']; dn = low.data.attributes['dense']
for p in low.data.polygons:
    if dn.data[p.index].value:
        for l in p.loop_indices: uv.data[l].uv *= 1.7
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=.0022, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
# ---- bake
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False; sc.render.bake.use_selected_to_active = True; sc.render.bake.cage_extrusion = .006; sc.render.bake.max_ray_distance = .018; sc.render.bake.margin = 6
def cloth(m, zone):
    """Fine surface that only exists in the bake: weave, leather grain, wool, strands."""
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); co = nt.nodes.new('ShaderNodeTexCoord'); bump = nt.nodes.new('ShaderNodeBump'); out_ = None
    def tex_(kind, **kw):
        t = nt.nodes.new(kind); nt.links.new(co.outputs['Object'], t.inputs['Vector'])
        for k_, v_ in kw.items():
            if k_ in t.inputs: t.inputs[k_].default_value = v_
            else: setattr(t, k_, v_)
        return t.outputs[0]
    def plus(a, c, op='ADD'): n = nt.nodes.new('ShaderNodeMath'); n.operation = op; nt.links.new(a, n.inputs[0]); nt.links.new(c, n.inputs[1]); return n.outputs[0]
    if zone in ('main', 'second'): h, d = plus(tex_('ShaderNodeTexWave', Scale=70, bands_direction='X'), plus(tex_('ShaderNodeTexWave', Scale=70, bands_direction='Z'), tex_('ShaderNodeTexNoise', Scale=60, Detail=6))), .0007
    elif zone in ('leather', 'boot'): h, d = plus(tex_('ShaderNodeTexVoronoi', Scale=230), tex_('ShaderNodeTexNoise', Scale=45, Detail=8)), .0011
    elif zone == 'fleece': h, d = tex_('ShaderNodeTexNoise', Scale=170, Detail=4), .0050
    elif zone == 'web': h, d = tex_('ShaderNodeTexWave', Scale=95, bands_direction='DIAGONAL'), .0010
    elif zone in ('skin', 'lip'): h, d = tex_('ShaderNodeTexNoise', Scale=520, Detail=3), .00022
    elif zone == 'hair': h, d = tex_('ShaderNodeTexNoise', Scale=260, Detail=5), .0009
    else: return
    nt.links.new(h, bump.inputs['Height']); bump.inputs['Distance'].default_value = d; bump.inputs['Strength'].default_value = 1; nt.links.new(bump.outputs[0], b.inputs['Normal'])
for m in list(high.data.materials): cloth(m, m.name)
def bake(kind, path, size, spp):
    img = bpy.data.images.new(kind, size, size, alpha=False); img.colorspace_settings.name = 'Non-Color'; bm_ = bpy.data.materials.new('t'); bm_.use_nodes = True; t = bm_.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img; bm_.node_tree.nodes.active = t; t.select = True
    low.data.materials.clear(); low.data.materials.append(bm_); low.data.polygons.foreach_set('material_index', [0] * len(low.data.polygons)); sc.cycles.samples = spp
    bpy.ops.object.select_all(action='DESELECT'); high.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low; bpy.ops.object.bake(type=kind, use_clear=True); img.filepath_raw = path; img.file_format = 'PNG'; img.save()
bake('NORMAL', os.path.join(out, f'{look}-n.png'), 2048, 4); print(f'[hero] normals {time.time() - T0:.1f}s', flush=True)
m = bpy.data.materials.new('mask'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); ND, LK = nt.nodes.new, nt.links.new
ao = ND('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = .11; ao.samples = 6; cav = ND('ShaderNodeAmbientOcclusion'); cav.inputs['Distance'].default_value = .008; cav.samples = 6; bev = ND('ShaderNodeBevel'); bev.inputs['Radius'].default_value = .0045; bev.samples = 6; geo = ND('ShaderNodeNewGeometry'); dot = ND('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; LK(bev.outputs[0], dot.inputs[0]); LK(geo.outputs['Normal'], dot.inputs[1])
mr = ND('ShaderNodeMapRange'); LK(dot.outputs['Value'], mr.inputs[0]); mr.inputs[1].default_value, mr.inputs[2].default_value = .995, .88; mu = ND('ShaderNodeMath'); mu.operation = 'MULTIPLY'; LK(mr.outputs[0], mu.inputs[0]); LK(cav.outputs['AO'], mu.inputs[1]); cc = ND('ShaderNodeCombineColor'); LK(ao.outputs['AO'], cc.inputs[0]); LK(mu.outputs[0], cc.inputs[1]); LK(cav.outputs['AO'], cc.inputs[2]); em = ND('ShaderNodeEmission'); LK(cc.outputs[0], em.inputs[0]); ou = ND('ShaderNodeOutputMaterial'); LK(em.outputs[0], ou.inputs[0])
keep = [x for x in high.data.materials]
for i in range(len(keep)): high.data.materials[i] = m
bake('EMIT', os.path.join(out, f'{look}-m.png'), 1024, 14); print(f'[hero] masks {time.time() - T0:.1f}s', flush=True)
# ---- which material each face is, as a second UV set the shader reads
zuv = low.data.uv_layers.new(name='zone'); zn = low.data.attributes['zone']
for p in low.data.polygons:
    for l in p.loop_indices: zuv.data[l].uv = ((zn.data[p.index].value + .5) / 16, .5)
low.data.materials.clear(); low.data.materials.append(bpy.data.materials.new('hero'))
# ---- skeleton: the animated rig's joint directions, at our own proportions
before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'assets-src', 'windfall', 'src', 'rig.glb')); new = [o for o in bpy.data.objects if o not in before]; sa = next(o for o in new if o.type == 'ARMATURE'); base = Vector((.0595, -39.09, -956.052))
rest = {b.name: ((sa.matrix_world @ b.matrix_local).to_quaternion(), (sa.matrix_world @ b.matrix_local).translation - base, b.parent.name if b.parent else None) for b in sa.data.bones if not b.name.endswith('_end')}
at = {n: r_[1].copy() for n, r_ in rest.items()}; at['Head'] = Vector((0, .002, 1.572))
hw = lambda v: Vector([(v[i] - W0[i]) * HK + W0[i] for i in range(3)])
for sd, S_ in ((1, '.L'), (-1, '.R')):
    mir = lambda v: Vector((v[0] * sd, v[1], v[2])); at['UpperArm' + S_], at['LowerArm' + S_], at['Wrist' + S_] = mir(J['sh']), mir(J['el']), mir(J['wr'])
    for n, ks in K.items():
        for i in range(4):
            if f'{n}{i + 1}{S_}' in at: at[f'{n}{i + 1}{S_}'] = mir(hw(ks[i]))
ad = bpy.data.armatures.new('rig'); ar = bpy.data.objects.new('CharacterArmature', ad); bpy.context.collection.objects.link(ar); bpy.ops.object.select_all(action='DESELECT'); ar.select_set(True); bpy.context.view_layer.objects.active = ar; bpy.ops.object.mode_set(mode='EDIT')
for n, (q_, _, _) in rest.items(): e = ad.edit_bones.new(n); e.head = (0, 0, 0); e.tail = (0, .04, 0); mm = q_.to_matrix().to_4x4(); mm.translation = at[n]; e.matrix = mm
for n, (_, _, pa) in rest.items():
    if pa: ad.edit_bones[n].parent = ad.edit_bones[pa]
bpy.ops.object.mode_set(mode='OBJECT')
for o in new: bpy.data.objects.remove(o)
lods = [low]
for i, r_ in ((1, .30), (2, .085)): c = low.copy(); c.data = low.data.copy(); c.name = c.data.name = f'lod{i}'; bpy.context.collection.objects.link(c); md = c.modifiers.new('d', 'DECIMATE'); md.ratio = r_; md.use_collapse_triangulate = True; apply(c); lods.append(c)
for o in lods:
    o.parent = ar; md = o.modifiers.new('a', 'ARMATURE'); md.object = ar; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4); bpy.ops.object.vertex_group_normalize_all(group_select_mode='ALL', lock_active=False)
    for a_ in ('zone', 'dense'):
        if a_ in o.data.attributes and o.data.attributes[a_].domain == 'FACE': o.data.attributes.remove(o.data.attributes[a_])
bpy.ops.object.select_all(action='DESELECT'); ar.select_set(True)
for o in lods: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(out, f'{look}.glb'), use_selection=True, export_format='GLB', export_yup=True, export_apply=False, export_texcoords=True, export_normals=True, export_animations=False, export_skins=True, export_def_bones=False, export_materials='EXPORT', export_image_format='NONE')
print(f'[hero] {look} lods {[tris(o) for o in lods]} bones {len(rest)} in {time.time() - T0:.1f}s', flush=True)
