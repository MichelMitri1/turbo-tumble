"""Bloodwork locations: Harrow Street Waterworks, built from kit.py.

  Blender -b --factory-startup -P tools/bloodwork/build-level.py -- <texture dir> <hall|yard|props> [--draft] [--shot out_prefix] [--samples n]

Writes client/public/assets/bloodwork/level/<id>.glb (two UV sets), <id>-light.webp and
<id>-night.webp (baked bounce + sky + lamp light, evening and after dark; the sun and the overhead key are left out because the game adds them live, with moving shadows), <id>.json (collision solids,
named places, light rig) and assets-src/bloodwork/<id>.blend. --draft skips the bake; --shot renders previews.
Bake one location at a time: two bakes sharing the graphics card can end without a word.
"""
import bpy, sys, os, json, math, time
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import importlib, kit; importlib.reload(kit)
from kit import *

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..')); OUT = os.path.join(ROOT, 'client/public/assets/bloodwork/level'); SRC = os.path.join(ROOT, 'assets-src/bloodwork')
A = sys.argv[sys.argv.index('--')+1:]; TEX, WHICH = A[0], A[1]; DRAFT = '--draft' in A; SHOT = A[A.index('--shot')+1] if '--shot' in A else None; SAMPLES = int(A[A.index('--samples')+1]) if '--samples' in A else 384
SIGN = json.load(open(os.path.join(SRC, 'signs.json'))); os.makedirs(OUT, exist_ok=True)
sun_dir = lambda az, el: [round(x, 4) for x in (math.sin(az)*math.cos(el), math.sin(el), math.cos(az)*math.cos(el))]


# ───────────────────────── Pump Hall ─────────────────────────
def hall():
    k = Kit(3); X, Z, E, G = 11, 7.5, 6.3, 2.1          # half length, half width, eaves, gable rise
    dado = [(1.5, 'tile_red'), (1.65, 'tile_black'), (4.35, 'tile_cream'), (4.5, 'tile_black'), (9.9, 'brick')]
    # Floor: stone tiles, a worn cement margin where the plant stood, a drain channel with an iron grate.
    def floor(x0, x1, z0, z1, m): k.box((x1-x0, .4, z1-z0), ((x0+x1)/2, -.2, (z0+z1)/2), m, ch=0, skip='-y+x-x+z-z', world=True)
    floor(-X, -7.9, -Z, Z, 'cement'); floor(-7.9, X, -Z, 3.02, 'floor'); floor(-7.9, X, 3.28, Z, 'floor'); floor(-7.9, X, 3.02, 3.28, 'black')
    for i in range(94): k.box((.03, .02, .25), (-7.8+i*.2, .004, 3.15), 'steel', hit=False, ch=0)
    # South wall: five tall windows. Walls are described with the room on the left of a→b.
    wins = [dict(u=2.4+i*4.3, w=1.9, y=1.9, h=2.9, arch=1, shut=1, reveal='tile_cream', sill='tile_black', deep=.34) for i in range(5)]
    at = k.wall((-X, Z), (X, Z), E, dado, holes=wins)
    for w in wins: k.window(at, w)
    k.wall((X, -Z), (-X, -Z), E, dado)
    west = [dict(u=7.5, w=2.6, y=5.0, h=.9, arch=1, shut=1, reveal='brick', deep=.34)]
    a2 = k.wall((-X, -Z), (-X, Z), E, dado, holes=west, gable=G); k.window(a2, west[0], bars=(4, 2))
    door = [dict(u=3.5, w=3.4, y=.9, h=3.1, shut=1, reveal='green', deep=.3)]
    a3 = k.wall((X, Z), (X, -Z), E, dado, holes=door, gable=G)
    # Roller shutter.
    for i in range(20): k.box((.05, .16, 3.4), (X+.24, .98+i*.158, 4.0), 'corrugated', hit=False, ch=.012)
    k.box((.32, .42, 3.7), (X-.14, 4.2, 4.0), 'green', hit=False, ch=.02)
    # Roof: boards on both slopes with a glazed lantern along the ridge; riveted trusses.
    sl = math.atan2(G, Z); sk = 1.15
    for s in (1, -1):
        y = lambda z: E+G*(1-abs(z)/Z); p = [(-X, y(Z), s*Z), (X, y(Z), s*Z), (X, y(sk), s*sk), (-X, y(sk), s*sk)]; k.poly(p[::-1] if s > 0 else p, 'boards', [(q[0]/2.2, math.hypot(q[2], q[1])/2.2) for q in (p[::-1] if s > 0 else p)])
        for i in range(13): x = -X+i*22/12; k.pipe([(x, y(sk)+.03, s*sk), (x, E+G+.05, 0)], .022, 'green', 5)
        for z in (Z-.6, 5.2, 3.4, 1.7): k.box((2*X, .16, .09), (0, y(z)-.1, s*z), 'planks', hit=False)
        k.box((2*X, .2, .12), (0, y(sk)-.04, s*sk), 'green', hit=False)
    g = [(-X, E+G+.02-G*sk/Z, sk), (X, E+G+.02-G*sk/Z, sk), (X, E+G+.02, 0), (-X, E+G+.02, 0)]; k.poly(g, 'glass', [(q[0]*.5, q[2]) for q in g]); g2 = [(q[0], q[1], -q[2]) for q in g][::-1]; k.poly(g2, 'glass', [(q[0]*.5, q[2]) for q in g2])
    for x in (-8.25, -4.6, -.95, 2.7, 6.35):
        for s in (1, -1):
            k.box((.09, .16, math.hypot(Z, G)), (x, E+G/2-.2, s*Z/2), 'green', T(x, E+G/2-.2, s*Z/2) @ RX(s*sl) @ T(-x, -(E+G/2-.2), -s*Z/2), hit=False)
            for z0, y0, z1, y1 in ((0, E-.12, 2.2, E+G*(1-2.2/Z)-.2), (3.6, E-.12, 2.2, E+G*(1-2.2/Z)-.2), (3.6, E-.12, 4.9, E+G*(1-4.9/Z)-.2)): k.pipe([(x, y0, s*z0), (x, y1, s*z1)], .032, 'green', 6)
            k.box((.3, .5, .3), (x, E-.35, s*(Z-.15)), 'cement', hit=False, ch=.02)
            for j in range(9): k.cyl(.016, .12, (x, E-.12, s*(.8*j)), 'steel', T(x, E-.12, s*.8*j) @ RZ(math.pi/2) @ T(-x, -E+.12, -s*.8*j), 6, ch=.002)
        k.box((.11, .15, 2*Z), (x, E-.12, 0), 'green', hit=False); k.pipe([(x, E-.12, 0), (x, E+G-.15, 0)], .028, 'green', 6)
    # Gallery along the north wall: planks on iron, columns below, stairs at the east end.
    gy, gz, gx = 3.1, -4.3, 5.2
    n = 16
    for i in range(n): d = (Z+gz)/n; k.box((gx+X, .05, d-.008), ((gx-X)/2, gy-.025, -Z+d*(i+.5)), 'planks', hit=False, ch=.004)
    k.solid(T((gx-X)/2, gy-.1, (gz-Z)/2), 'wood', box=(gx+X, .2, Z+gz))
    for z in (gz-.06, -6.0, -Z+.1): k.box((gx+X, .22, .1), ((gx-X)/2, gy-.17, z), 'green', hit=False)
    for x in np.linspace(-X+.1, gx-.06, 8): k.box((.08, .16, Z+gz), (x, gy-.13, (gz-Z)/2), 'green', hit=False)
    for x in (-5.4, -.2, 5.0):
        prof = [(.0, 0), (.2, 0), (.2, .05), (.15, .1), (.15, .3), (.165, .33), (.11, .4), (.095, 2.4), (.115, 2.46), (.1, 2.5), (.17, 2.68), (.2, 2.7), (.2, 2.76), (0, 2.76)]; k.turn(prof, (x, .02, gz-.1), 'green', seg=20); k.box((.44, .03, .44), (x, .012, gz-.1), 'cement', hit=False); k.solid(T(x, 1.4, gz-.1), 'metal', cyl=(2.76, .13))
    k.rail([(gx, gy, -6.05), (gx, gy, gz-.05), (-X+.05, gy, gz-.05)])
    k.stairs((gx+17*.28, 0, -6.78), (-1, 0), 18, gy/18, .28, 1.3, 'steel')
    foot = gx+17*.28; k.rail([(foot, .17, -6.08), (gx+.1, gy, -6.08)], post=1.25)
    k.pipe([(foot, 1.1, -7.42), (gx, gy+.95, -7.42)], .024, 'green', 8)
    # Valve office under the gallery: brick piers, a doorway and an observation window.
    k.wall((-5.65, -4.42), (-X, -4.42), gy-.3, [(1.1, 'tile_red'), (gy, 'plaster')], th=.16, holes=[dict(u=1.0, w=1.05, y=0, h=2.12, reveal='green'), dict(u=3.4, w=2.0, y=1.05, h=1.1, reveal='green')])
    # …seen from inside and out; the same openings from the other side.
    k.wall((-X, -4.26-.32), (-5.65, -4.26-.32), gy-.3, [(1.1, 'green'), (gy, 'plaster')], th=.02, hit=False, holes=[dict(u=4.35, w=1.05, y=0, h=2.12, reveal='green', deep=0), dict(u=1.95, w=2.0, y=1.05, h=1.1, reveal='green', deep=0)])
    k.wall((-5.65, -Z), (-5.65, -4.42), gy-.3, [(1.1, 'tile_red'), (gy, 'plaster')], th=.16); k.wall((-5.81, -4.42), (-5.81, -Z), gy-.3, [(1.1, 'green'), (gy, 'plaster')], th=.02, hit=False)
    for u in (-.99, 0, .99): k.pipe([(-9.05+u, 1.05, -4.5), (-9.05+u, 2.15, -4.5)], .022, 'green', 6)
    k.box((2.1, .05, .3), (-9.05, 1.04, -4.5), 'planks', hit=False)
    k.box((1.7, .05, .7), (-9.6, .78, -7.08), 'planks'); [k.box((.06, .76, .06), (-9.6+a, .38, -7.08+b), 'planks', hit=False) for a in (-.78, .78) for b in (-.28, .28)]
    k.box((.46, 1.9, .5), (-6.15, .95, -7.2), 'green', ch=.012); k.box((.46, 1.9, .5), (-6.63, .95, -7.2), 'green', ch=.012); [k.box((.02, .1, .02), (x, 1.05, -6.94), 'steel', hit=False, ch=.003) for x in (-6.0, -6.48)]
    # Platform by the shutter: steps up its west side, a ramp down to the floor on the north.
    px, ph = 7.2, .9
    k.box((X-px, ph, Z-1.0), ((X+px)/2, ph/2, (Z+1.0)/2), 'concrete', ch=.015, skip='-y', world=True); k.box((.09, .1, Z-1.0), (px-.0, ph-.045, (Z+1)/2), 'ochre', hit=False)
    k.stairs((px-5*.3, 0, 5.6), (1, 0), 5, ph/5, .3, 1.8, 'concrete', solid_under=True)
    rl = 4.4; M = T(9.9, 0, 1.0) @ RY(math.pi/2); k.slab([(0, 0), (rl, 0), (0, ph)], -1.05, 1.05, 'concrete', M, hit=True, top='rubber'); 
    for s in (-1, 1): k.box((math.hypot(rl, ph), .16, .07), (0, 0, 0), 'ochre', M @ T(rl/2, ph/2-.02, s*1.08) @ RZ(-math.atan2(ph, rl)), hit=False)
    k.rail([(px+.12, ph, 4.6), (px+.12, ph, 1.12), (8.75, ph, 1.12)])
    # Pump sets on plinths: motor, coupling guard, volute, suction and delivery mains.
    def pump(cx, cz):
        k.box((3.9, .34, 1.7), (cx, .17, cz), 'cement', ch=.03, skip='-y'); k.box((3.3, .1, .95), (cx, .39, cz), 'green')
        Mx = T(cx, 1.02, cz) @ RZ(math.pi/2); k.turn([(0, -.62), (.3, -.62), (.43, -.55), (.47, -.45), (.47, .42), (.43, .55), (.2, .6), (0, .6)], (0, 1.0, 0), 'green', Mx, 28, hit='metal')
        for i in range(24): a = math.tau*i/24; k.box((.035, .78, .012), (.485, 1.0, 0), 'green', Mx @ RY(a), hit=False, ch=.002)
        k.box((.34, .26, .2), (cx-1.0, 1.62, cz), 'green', hit=False); k.box((1.5, .22, .7), (cx-1.0, .53, cz), 'green', hit=False)
        k.cyl(.055, 1.0, (0, .1, 0), 'steel', Mx, 14); k.turn([(.17, -.24), (.2, -.2), (.2, .2), (.17, .24)], (0, .12, 0), 'ochre', Mx, 20)
        k.turn([(0, -.27), (.3, -.27), (.42, -.2), (.62, -.17), (.68, -.09), (.68, .09), (.62, .17), (.42, .2), (.3, .27), (0, .27)], (0, -.95, 0), 'green', Mx, 32, hit='metal'); k.box((.36, .5, .7), (cx+.95, .6, cz), 'green', hit=False)
        for i in range(14): a = math.tau*i/14; k.cyl(.02, .42, (.65, -.95, 0), 'steel', Mx @ RY(a), 6, ch=.003)
        k.pipe([(cx+1.2, 1.02, cz), (cx+1.85, 1.02, cz), (cx+1.85, -.05, cz)], .2, 'green', 18, bend=.36, hit=True); k.flange((cx+1.32, 1.02, cz), .29, 'x'); k.flange((cx+1.85, .1, cz), .31, 'y')
        k.pipe([(cx+.95, 1.5, cz-.42), (cx+.95, 4.85, cz-.42), (-X+.42, 4.85, cz-.42)], .165, 'green', 18, bend=.4); k.solid(T(cx+.95, 2.9, cz-.42), 'metal', cyl=(3.0, .17))
        for y in (1.75, 2.9, 4.2): k.flange((cx+.95, y, cz-.42), .25, 'y')
        # Gate valve with a hand wheel.
        k.turn([(0, -.26), (.2, -.26), (.24, -.12), (.24, .12), (.2, .26), (0, .26)], (cx+.95, 2.3, cz-.42), 'green', seg=20); k.pipe([(cx+.95, 2.3, cz-.42), (cx+.95, 2.3, cz+.22)], .035, 'steel', 8)
        k.pipe([(cx+.95+.24*math.cos(t), 2.3+.24*math.sin(t), cz+.2) for t in np.linspace(0, math.tau, 25)], .017, 'ochre', 8); [k.pipe([(cx+.95, 2.3, cz+.2), (cx+.95+.24*math.cos(t), 2.3+.24*math.sin(t), cz+.2)], .012, 'ochre', 6) for t in (0, 1.257, 2.513, 3.77, 5.027)]
        k.cyl(.105, .06, (0, 0, 0), 'black', T(cx+.55, 1.72, cz+.1) @ RX(math.pi/2), 24); k.sign((cx+.55, 1.72, cz+.128), .19, SIGN['gauge1' if cz > 0 else 'gauge2']); k.pipe([(cx+.55, 1.62, cz+.1), (cx+.55, 1.3, cz), (cx+.75, 1.2, cz)], .011, 'steel', 6)
    pump(-7.4, 1.15); pump(-7.4, 5.25)
    k.pipe([(-X+.42, 4.85, -7.2), (-X+.42, 4.85, 7.3)], .22, 'green', 20); [k.flange((-X+.42, 4.85, z), .32, 'z') for z in (-4, -1, 2, 5.6)]; [k.pipe([(-X+.02, 4.35, z), (-X+.42, 4.6, z)], .03, 'black', 6) for z in (-3, 0, 3, 6)]
    k.rail([(-9.6, 0, 3.2), (-5.0, 0, 3.2)], post=1.5)
    # Bench, tool board, notices, conduit, lamps.
    k.box((2.6, .07, .75), (2.3, .9, 7.05), 'planks'); k.box((2.4, .1, .6), (2.3, .3, 7.05), 'planks'); [k.box((.09, .87, .09), (2.3+a, .435, 7.05+b), 'planks', ch=.01) for a in (-1.2, 1.2) for b in (-.3, .3)]
    k.box((.22, .16, .3), (3.2, 1.01, 6.98), 'steel', hit=False, ch=.02); k.box((.1, .2, .12), (3.2, 1.12, 6.8), 'steel', hit=False, ch=.01)
    k.sign((-1.6, 2.35, -Z+.03), 1.5, SIGN['board']); k.sign((0, 5.38, -Z+.05), 4.4, SIGN['works']); k.sign((9.3, 2.1, -Z+.03), .75, SIGN['stairs']); k.sign((-6.65, 2.45, -4.32), .74, SIGN['office'])
    east = lambda z, y: T(X-.03, y, z) @ RY(-math.pi/2); k.sign((0, 0, 0), 1.3, SIGN['dock'], east(4.0, 4.72)); k.sign((0, 0, 0), .7, SIGN['danger'], east(-1.6, 2.2)); k.sign((0, 0, 0), .62, SIGN['load'], east(-.6, 2.2))
    for i, z in ((0, 1.15), (1, 5.25)): k.sign((0, 0, 0), .42, SIGN[f'n{i+1}'], T(-X+.03, 3.0, z) @ RY(math.pi/2))
    k.pipe([(X-.05, 3.4, -5.9), (X-.05, 3.4, 1.6), (X-.05, 1.6, 1.6)], .016, 'black', 6, bend=.08); k.box((.12, .34, .24), (X-.07, 1.5, 1.6), 'green', hit=False); k.box((.14, .8, .55), (X-.08, 1.75, -3.0), 'green'); k.box((.04, .1, .04), (X-.17, 1.75, -2.85), 'ochre', hit=False)
    lamps = [(x, 4.55, 0.4) for x in (-4.6, 2.7, 8.4)]
    for l in lamps: k.lamp(l, E-.2-l[1])
    small = [(-8.3, 2.32, -5.9), (-2.8, 2.38, -5.9), (2.4, 2.38, -5.9)]
    for l in small: k.lamp(l, 2.9-l[1], .16)
    # Ceiling and outer world for collision.
    k.solid(T(0, E+G+.6, 0), 'wood', box=(2*X, .4, 2*Z))
    props = [('crate', 1.6, .0, -1.2, .2), ('crate', 2.36, .0, -1.35, .05), ('crate', 1.95, .62, -1.25, .5), ('box', 3.2, 0, -1.0, .8), ('drum', 5.2, 0, 1.4, 0), ('drum', 5.85, 0, 1.75, .8), ('drum', -1.9, 0, 6.6, 1), ('pallet', -1.2, 0, 1.6, .25), ('sack', -1.35, .145, 1.5, .3), ('sack', -.95, .145, 1.75, 1.7), ('sack', -1.15, .32, 1.6, 1.0), ('chair', -8.9, 0, -6.3, 2.6), ('bucket', -3.9, 0, 2.6, 0), ('bottle', -4.55, 0, -.75, 0), ('bottle', -4.2, 0, -.6, 0), ('stool', 1.1, 0, 6.2, 0), ('drum', 8.0, .9, 6.7, .3), ('crate', 9.9, .9, 6.6, .1), ('chair', -3.6, gy, -6.6, .6), ('box', 1.2, gy, -6.9, .2), ('bucket', 6.0, 0, -3.4, 0), ('plank', 4.0, .02, 5.6, .3)]
    marks = dict(bounds=[[-X, -.5, -Z], [X, 5.6, Z]], start=[[6.4, 0, .2]], look=[[-3, 1.2, -1]], first=[[.6, 0, .5]], spawn=[[-2.5, 0, -2.6], [3.6, 0, 3.6], [-.8, 0, 4.6], [9.6, 0, -4.6], [-3.4, 0, -6], [-9, 0, -5.6], [2.6, gy, -5.6], [-6, gy, -5.6], [9.2, .9, 3.0]], drop=[[4.2, gy, -4.9]], probes=[[-9, 1.4, -5.8], [-9.6, 1.4, -1.6], [-9.6, 1.4, 6.6], [-4.4, 1.3, -1.6], [-4, 1.3, 2.2], [-4, 1.3, 6.4], [0, 1.3, -6], [0, 1.3, -1.6], [0, 1.3, 2.4], [0, 1.3, 6.2], [4.6, 1.3, -6], [4.6, 1.3, -1.6], [4.6, 1.3, 2.4], [4.6, 1.3, 6.2], [9, 1.3, -4.8], [9.2, 2.1, 3.0], [-9, gy+1.2, -5.8], [-3, gy+1.2, -5.8], [3, gy+1.2, -5.8]], lamps=lamps, beams=[[-X+w['u'], w['y'], Z] for w in wins])
    rig = dict(sun=dict(dir=sun_dir(math.radians(24), math.radians(33)), color=[1, .72, .46], power=5.2), key=dict(at=[0, 7.6, 0], color=[.80, .88, 1], power=130), glass=[1.0, .86, .68], glassPower=5.5, exposure=1.35, indoor=True, fog=[.42, .36, .30, .006], lamp=62)
    return k, props, marks, rig, dict(lamps=lamps, small=small, sky=.9)


# ───────────────────────── Goods Yard ─────────────────────────
def yard():
    k = Kit(8); X, Z = 16, 12
    k.box((2*X, .4, 7.0), (0, -.2, .3), 'asphalt', ch=0, skip='-y+x-x+z-z', world=True); k.box((2*X, .4, 8.8), (0, -.2, -7.6), 'setts', ch=0, skip='-y+x-x+z-z', world=True); k.box((2*X, .4, 8.2), (0, -.2, 7.9), 'setts', ch=0, skip='-y+x-x+z-z', world=True)
    for z in (-3.2, 3.8): k.box((2*X, .03, .16), (0, .006, z), 'concrete', hit=False, ch=.004)
    # The hall's outside wall, a plinth course, piers, a cornice.
    bands = [(1.0, 'cement'), (7.6, 'brick_out'), (7.9, 'cement')]; wins = [dict(u=16+x, w=1.9, y=2.9, h=2.4, arch=1, shut=1, deep=.22, sill='cement') for x in (-13.2, -9.8, 7.0, 10.4, 13.8)]; bays = [dict(u=16+x, w=3.0, y=1.1, h=2.7, shut=1, reveal='green', deep=.25) for x in (-4.2, 1.4)]; dr = [dict(u=16+4.7, w=1.1, y=1.1, h=2.15, shut=1, reveal='green', deep=.2)]
    at = k.wall((X, -Z), (-X, -Z), 7.9, bands, holes=[dict(o, u=32-o['u']) for o in wins+bays+dr])
    for o in wins: k.window(at, dict(o, u=32-o['u']))
    for x in (-4.2, 1.4):
        for i in range(17): k.box((3.0, .155, .05), (x, 1.18+i*.158, -Z-.2), 'corrugated', hit=False, ch=.012)
        k.sign((x, 4.25, -Z+.03), 1.3, SIGN['dock' if x < 0 else 'noentry'])
    k.box((1.06, 2.1, .06), (4.7, 2.16, -Z-.14), 'green', hit=False); k.box((.05, .16, .05), (5.05, 2.15, -Z-.09), 'ochre', hit=False)
    for x in (-15.6, -11.5, -8.0, 5.7, 8.7, 12.1, 15.6): k.box((.55, 7.7, .28), (x, 3.85, -Z+.12), 'brick_out', ch=.015, world=True)
    k.box((2*X, .3, .5), (0, 7.75, -Z+.14), 'cement', hit=False, ch=.03); k.box((2*X, .5, .3), (0, 8.1, -Z), 'brick_out', hit=False); k.sign((9.0, 6.45, -Z+.05), 5.4, SIGN['works']); k.pipe([(-8.0, .1, -Z+.4), (-8.0, 7.6, -Z+.4)], .06, 'black', 10)
    # Loading dock with canopy, steps and a ramp.
    dx0, dx1, dh, dz = -7.2, 6.2, 1.1, -8.4
    k.box((dx1-dx0, dh, Z+dz), ((dx0+dx1)/2, dh/2, (dz-Z)/2), 'concrete', ch=.015, skip='-y', world=True); k.box((dx1-dx0, .16, .1), ((dx0+dx1)/2, dh-.1, dz+.01), 'ochre', hit=False); [k.box((.4, .5, .12), (x, dh-.32, dz+.08), 'rubber', hit=False, ch=.02) for x in (-5.4, -3, .2, 2.6)]
    k.stairs((dx1+6*.3, 0, -10.6), (-1, 0), 6, dh/6, .3, 1.8, 'concrete', solid_under=True); k.rail([(dx1+1.8, .18, -9.65), (dx1+.05, dh+.02, -9.65)], post=1.2); k.rail([(dx1-.08, dh, -9.6), (dx1-.08, dh, dz-.1), (3.4, dh, dz-.1)])
    M = T(dx0, 0, -10.2) @ RY(math.pi); k.slab([(0, 0), (5.6, 0), (0, dh)], -1.6, 1.6, 'concrete', M, hit=True)
    k.box((dx1-dx0+.6, .1, 3.3), ((dx0+dx1)/2, 4.75, -10.3), 'corrugated', T(0, 4.75, -10.3) @ RX(.09) @ T(0, -4.75, 10.3), hit=False); k.solid(T((dx0+dx1)/2, 4.75, -10.3) @ RX(.09), 'metal', box=(dx1-dx0+.6, .1, 3.3)); k.box((dx1-dx0+.6, .3, .1), ((dx0+dx1)/2, 4.6, -8.68), 'green', hit=False)
    for x in (dx0+.4, -.6, dx1-.4): k.cyl(.075, 4.6-dh, (x, (4.6+dh)/2, -8.72), 'green', seg=14, hit=True); k.box((.3, .02, .3), (x, dh+.01, -8.72), 'green', hit=False)
    # Boundary walls with coping; gates on the east side.
    bb = [(.5, 'cement'), (3.2, 'brick_out')]
    def cope(x0, z0, x1, z1): k.box((abs(x1-x0)+.5, .12, abs(z1-z0)+.5), ((x0+x1)/2, 3.26, (z0+z1)/2), 'cement', ch=.02, hit=False)
    k.wall((-X, Z), (X, Z), 3.2, bb); cope(-X, Z+.19, X, Z+.19); k.wall((-X, -Z), (-X, Z), 3.2, bb); cope(-X-.19, -Z, -X-.19, Z); k.wall((X, Z), (X, 5.0), 3.2, bb); k.wall((X, 0), (X, -Z), 3.2, bb); cope(X+.19, 5.0, X+.19, Z); cope(X+.19, -Z, X+.19, 0)
    for z in (0, 5): k.box((.7, 3.7, .7), (X+.15, 1.85, z), 'brick_out', world=True, ch=.02); k.box((.86, .16, .86), (X+.15, 3.78, z), 'cement', hit=False, ch=.03)
    for s in (0, 1):
        z0 = .4+s*2.12; k.pipe([(X+.1, .15, z0), (X+.1, 2.9, z0), (X+.1, 2.9, z0+2.0), (X+.1, .15, z0+2.0), (X+.1, .15, z0)], .035, 'green', 8); [k.box((.02, 2.7, .1), (X+.1, 1.52, z0+.1+i*.2), 'green', hit=False, ch=.003) for i in range(10)]; k.pipe([(X+.07, .2, z0+(2 if s else 0)), (X+.07, 2.85, z0+(0 if s else 2))], .022, 'green', 6)
    k.solid(T(X+.12, 1.8, 2.5), 'metal', box=(.12, 3.6, 5)); k.sign((0, 0, 0), 2.4, SIGN['yard'], T(X+.02, 2.5, 7.6) @ RY(-math.pi/2)); [k.sign((0, 0, 0), .5, SIGN[n], T(X-.22, 2.3, z) @ RY(-math.pi/2)) for n, z in (('nIN', 5.0), ('nOUT', 0))]
    # Inspection tower: a flight of steel stairs up to an open platform (one side unguarded).
    tx, tz, th = -12.0, 3.6, 3.6
    k.box((2.8, .06, 3.2), (tx, th-.03, tz), 'steel', hit=False, ch=.004); k.solid(T(tx, th-.1, tz), 'metal', box=(2.8, .2, 3.2)); [k.box((.12, .2, 3.2), (tx+a, th-.16, tz), 'green', hit=False) for a in (-1.34, 0, 1.34)]
    for a in (-1.3, 1.3):
        for b in (-1.5, 1.5): k.box((.14, th-.1, .14), (tx+a, (th-.1)/2, tz+b), 'green'); k.box((.32, .02, .32), (tx+a, .012, tz+b), 'steel', hit=False)
        k.pipe([(tx+a, .2, tz-1.5), (tx+a, th-.3, tz+1.5)], .022, 'green', 6); k.pipe([(tx+a, .2, tz+1.5), (tx+a, th-.3, tz-1.5)], .022, 'green', 6)
    k.stairs((tx, 0, tz-1.6-20*.26), (0, 1), 20, th/20, .26, 1.15, 'steel'); [k.rail([(tx+s*.6, .18, tz-1.6-20*.26), (tx+s*.6, th, tz-1.6)], post=1.4) for s in (-1, 1)]
    k.rail([(tx-.62, th, tz-1.56), (tx-1.34, th, tz-1.56), (tx-1.34, th, tz+1.56), (tx+1.34, th, tz+1.56)]); k.rail([(tx+.62, th, tz-1.56), (tx+1.34, th, tz-1.56)]); k.sign((tx, 2.6, tz+1.62), .7, SIGN['load'])
    # Coal bank: a retained slope.
    k.slab([(0, 0), (6.4, 0), (6.4, 1.9), (5.2, 1.9)], -2.6, 2.6, 'setts', T(8.2, 0, 9.2), hit=True, top='cement'); k.wall((14.6, 11.8), (14.6, 6.6), 1.9, [(1.9, 'cement')], hit=False)
    k.box((.3, 2.1, 5.4), (14.75, 1.05, 9.2), 'cement', ch=.02)
    # Container, pipe stack, bollards, lamp posts.
    cx, cz = -4.6, 8.8; k.box((6.0, 2.5, 2.44), (cx, 1.33, cz), 'rust', ch=.02); [k.box((.08, 2.5, .05), (cx-2.9+i*.2, 1.33, cz-1.23), 'rust', hit=False, ch=.015) for i in range(30)]; [k.box((.05, 2.5, .08), (cx+3.01, 1.33, cz-1.1+i*.2), 'rust', hit=False, ch=.012) for i in range(12)]; k.box((6.1, .1, 2.5), (cx, .06, cz), 'black', hit=False); [k.pipe([(cx+3.07, .25, cz+a), (cx+3.07, 2.45, cz+a)], .02, 'steel', 6) for a in (-.6, -.2, .2, .6)]
    for r, c in ((0, 4), (1, 3), (2, 2)):
        for i in range(c): k.turn([(.24, -1.9), (.28, -1.9), (.28, 1.9), (.24, 1.9), (.24, -1.9)], (0, 0, 0), 'cement', T(4.2+i*.6+r*.3, .3+r*.51, 9.6) @ RX(math.pi/2), 20, hit='concrete')
    for x in (-8.2, 7.2): k.turn([(0, 0), (.13, 0), (.13, .7), (.1, .86), (0, .9)], (x, 0, -7.6), 'ochre', seg=16, hit=True)
    lamps = []
    for x, z in ((-7.6, 3.9), (8.8, 3.9)): k.turn([(.11, 0), (.11, .3), (.06, .4), (.045, 4.6), (0, 4.62)], (x, 0, z), 'green', seg=14); k.solid(T(x, 2.3, z), 'metal', cyl=(4.6, .07)); k.pipe([(x, 4.5, z), (x, 4.85, z-.3), (x, 4.85, z-.9)], .025, 'green', 8, bend=.15); k.lamp((x, 4.5, z-.9), .35, .2); lamps.append((x, 4.5, z-.9))
    k.lamp((-1.4, 3.9, -10.0), .75); k.lamp((3.6, 3.9, -10.0), .75); lamps += [(-1.4, 3.9, -10.0), (3.6, 3.9, -10.0)]
    # Skyline beyond the wall: chimney, sheds, a gasholder.
    k.turn([(1.7, 0), (1.15, 24), (1.4, 24.4), (1.4, 25.2), (1.1, 25.4)], (24, 0, 30), 'brick_out', seg=24)
    for x, w, h, z in ((-22, 16, 9, 26), (-4, 20, 7, 30), (38, 14, 11, 20), (40, 12, 8, -8), (-36, 14, 10, 4)):
        k.box((w, h, 12), (x, h/2, z), 'brick_out', hit=False, ch=0, world=True); [k.slab([(-w/8, 0), (w/8, 0), (-w/8, 2.2)], -6, 6, 'black', T(x-w/2+w/8+i*w/4, h, z)) for i in range(4)]
        # Rows of tall sheds' windows with stone sills, and a string course, on every side that can be seen.
        for q, along, off in ((0, w, 6), (1, 12, w/2)):
            n = max(2, int(along/2.7))
            for sg in (-1, 1):
                put = lambda size, u, y, d, m: k.box(size if not q else (size[2], size[1], size[0]), ((x+u, y, z+sg*(off+d)) if not q else (x+sg*(off+d), y, z+u)), m, hit=False, ch=0)
                put((along+.1, .28, .16), 0, h-.75, .05, 'cement')
                for i in range(n):
                    u = -along/2+along*(i+.5)/n
                    for y in ((h*.32, h*.68) if h > 8 else (h*.55,)): put((1.25, 1.9, .06), u, y, .01, 'glass'); put((1.5, .16, .22), u, y-1.02, .06, 'cement'); put((.07, 1.9, .05), u, y, .05, 'black'); [put((1.25, .06, .05), u, y+e, .05, 'black') for e in (-.35, .35)]
    k.cyl(8, 9, (-26, 4.5, -10), 'cement', seg=36); [k.pipe([(-26+8.4*math.sin(a), 0, -10+8.4*math.cos(a)), (-26+8.4*math.sin(a), 15, -10+8.4*math.cos(a))], .16, 'black', 6) for a in np.linspace(0, math.tau, 17)[:-1]]; [k.pipe([(-26+8.4*math.sin(a), y, -10+8.4*math.cos(a)) for a in np.linspace(0, math.tau, 33)], .1, 'black', 5) for y in (7.5, 15)]
    for sx in (-1, 1): k.solid(T(sx*(X+.4), 4, 0), 'brick', box=(.5, 10, 2*Z))
    k.solid(T(0, 4, Z+.45), 'brick', box=(2*X, 10, .5))
    props = [('crate', -2.0, dh, -9.4, .2), ('crate', -2.7, dh, -9.3, .1), ('crate', -2.35, dh+.62, -9.35, .4), ('drum', .4, dh, -11.2, 0), ('drum', 1.0, dh, -11.4, 0), ('pallet', 2.2, 0, -5.6, .3), ('sack', 2.1, .145, -5.7, .4), ('sack', 2.45, .145, -5.4, 1.8), ('sack', 2.2, .32, -5.55, 1.1), ('pallet', 8.6, 0, -5.0, .1), ('pallet', 8.65, .145, -5.05, .2), ('drum', -9.2, 0, 7.6, 0), ('drum', -9.8, 0, 8.2, 0), ('drum', -9.1, 0, 8.4, 0), ('crate', 7.0, 0, 6.2, .5), ('box', 7.6, 0, 5.6, 1.1), ('bucket', -6.4, 0, 5.2, 0), ('bottle', 6.7, 0, -11.2, 0), ('plank', 0.6, .02, 6.4, 1.2), ('plank', .9, .06, 6.5, .9), ('crate', 1.8, 0, 2.2, .7), ('drum', 12.6, 0, -6.4, 0), ('drum', 13.2, 0, -6.0, 0)]
    marks = dict(bounds=[[-X, -.5, -Z], [X, 5.2, Z]], start=[[10.5, 0, 1.2]], look=[[-6, 1.2, -2]], first=[[2.4, 0, -1.4]], spawn=[[-3, 0, -5], [5.4, 0, 3], [-8.6, 0, .4], [12, 0, -8.6], [-1, dh, -9.8], [3, dh, -9.6], [-13.5, 0, -8], [-1, 0, 4], [13.8, 1.95, 8.6], [-12, th, 3.4]], drop=[[-11.0, th, 3.6]], probes=[[x, 1.3, z] for x in (-13, -7, 0, 7, 13) for z in (-5.5, .5, 6.2)]+[[-3, dh+1.2, -10], [3, dh+1.2, -10], [-12, th+1.2, 3.6], [-12, 1.2, 3.6]], lamps=lamps, beams=[])
    rig = dict(sun=dict(dir=sun_dir(math.radians(38), math.radians(24)), color=[1, .70, .44], power=6.2), key=None, glass=[.42, .50, .62], glassPower=.35, exposure=1.2, indoor=False, fog=[.62, .56, .54, .014], lamp=85)
    return k, props, marks, rig, dict(lamps=lamps, small=[], sky=1)


# ───────────────────────── movable props ─────────────────────────
def props():
    out = {}
    def crate(w, h, d, mass, m='pine'):
        k = Kit(int(w*100)); t = .02; k.box((w-.04, h-.04, d-.04), (0, 0, 0), m, hit=False, ch=.003)
        for s in (-1, 1):
            for a, b in ((-1, -1), (1, -1), (-1, 1), (1, 1)): k.box((.08, .08 if False else h, t), (a*(w/2-.04), 0, s*(d/2-t/2)), m, hit=False, ch=.003) if b > 0 else k.box((w-.16, .08, t), (0, a*(h/2-.04), s*(d/2-t/2)), m, hit=False, ch=.003); k.box((t, .08, d-.05), (s*(w/2-t/2), a*(h/2-.04), 0), m, hit=False, ch=.003); k.box((w, t, .08), (0, s*(h/2-t/2), a*(d/2-.04)), m, hit=False, ch=.003)
            a = math.atan2(h-.16, w-.16); k.box((math.hypot(w-.16, h-.16)-.05, .07, t*.8), (0, 0, 0), m, T(0, 0, s*(d/2-t*.45)) @ RZ(a*s), hit=False, ch=.003)
        k.solids = []; k.solid(np.eye(4), 'wood', box=(w, h, d)); return k, mass, 'wood', h/2
    out['crate'] = crate(.62, .62, .62, 17); out['box'] = crate(.46, .36, .36, 8)
    k = Kit(4); k.turn([(0, -.44), (.272, -.44), (.29, -.445), (.292, -.42), (.285, -.405), (.285, -.15), (.297, -.135), (.285, -.12), (.285, .12), (.297, .135), (.285, .15), (.285, .405), (.292, .42), (.29, .445), (.272, .43), (0, .43)], (0, 0, 0), 'rust', seg=28); k.cyl(.035, .03, (.17, .44, 0), 'steel', seg=10); k.solid(np.eye(4), 'metal', cyl=(.89, .29)); out['drum'] = (k, 19, 'metal', .445)
    k = Kit(5); [k.box((1.2, .022, .1), (0, .061, z), 'boards', hit=False, ch=.003) for z in np.linspace(-.45, .45, 7)]; [k.box((.1, .078, 1.0), (x, .011, 0), 'boards', hit=False, ch=.004) for x in (-.55, 0, .55)]; [k.box((1.2, .022, .1), (0, -.039, z), 'boards', hit=False, ch=.003) for z in (-.45, 0, .45)]; k.solid(np.eye(4), 'wood', box=(1.2, .144, 1.0)); out['pallet'] = (k, 20, 'wood', .072)
    k = Kit(6); pr = [(0, -.085), (.12, -.08), (.2, -.04), (.215, 0), (.2, .045), (.12, .082), (0, .088)]; n0 = len(k.v); k.turn(pr, (0, 0, 0), 'cement', seg=18); k.v = [(x*1.45+.012*math.sin(z*30), y*(1+.12*math.sin(x*17)), z*.95+.01*math.sin(x*23)) for x, y, z in k.v]; k.solid(np.eye(4), 'mat', box=(.54, .15, .34)); k.f = [(f, 'plaster', u, s) for f, _, u, s in k.f]; out['sack'] = (k, 24, 'mat', .085)
    k = Kit(7); [k.pipe([(x, -.42, z), (x, .42 if z < 0 else .02, z)], .013, 'black', 8) for x in (-.18, .18) for z in (-.17, .17)]; k.box((.42, .025, .4), (0, .02, 0), 'planks', hit=False, ch=.006); [k.box((.4, .09, .018), (0, y, -.175), 'planks', hit=False, ch=.005) for y in (.24, .37)]; [k.pipe([(-.18, -.2, z), (.18, -.2, z)], .009, 'black', 6) for z in (-.17, .17)]
    k.solid(T(0, -.2, 0), 'wood', box=(.4, .44, .38)); k.solid(T(0, .22, -.175), 'wood', box=(.4, .4, .03)); out['chair'] = (k, 5, 'wood', .42)
    k = Kit(9); k.cyl(.17, .035, (0, .28, 0), 'planks', seg=20); [k.pipe([(.1*math.cos(a), .27, .1*math.sin(a)), (.19*math.cos(a), -.3, .19*math.sin(a))], .013, 'black', 7) for a in (.8, 2.37, 3.94, 5.5)]; k.pipe([(.155*math.cos(a), -.1, .155*math.sin(a)) for a in np.linspace(0, math.tau, 17)], .008, 'black', 6); k.solid(np.eye(4), 'wood', cyl=(.6, .17)); out['stool'] = (k, 4, 'wood', .3)
    k = Kit(10); k.turn([(0, -.14), (.105, -.14), (.145, .14), (.152, .143), (.145, .15), (.138, .14), (.1, -.13), (0, -.13)], (0, 0, 0), 'steel', seg=22); k.pipe([(.145*math.cos(t), .13+.1*math.sin(t)*.3, .145*math.sin(t)) for t in np.linspace(0, math.pi, 12)], .004, 'black', 5); k.solid(np.eye(4), 'metal', cyl=(.29, .14)); out['bucket'] = (k, 1.4, 'metal', .145)
    k = Kit(11); k.turn([(0, -.7), (.11, -.7), (.115, -.68), (.115, .5), (.09, .6), (.035, .65), (.035, .69), (0, .69)], (0, 0, 0), 'green', seg=20); k.turn([(.055, .62), (.06, .62), (.06, .76), (.055, .76)], (0, 0, 0), 'steel', seg=16); k.solid(T(0, -.04, 0), 'metal', cyl=(1.32, .115)); k.solid(T(0, .69, 0), 'metal', cyl=(.14, .06)); out['bottle'] = (k, 32, 'metal', .7)
    k = Kit(12); k.box((2.2, .036, .19), (0, 0, 0), 'planks', ch=.004); out['plank'] = (k, 7, 'wood', .02)
    k = Kit(13); k.turn([(0, -.045), (.018, -.044), (.029, -.03), (.033, -.004), (.030, .022), (.02, .036), (.011, .04), (0, .041)], (0, 0, 0), 'green', seg=18); k.cyl(.011, .022, (0, .049, 0), 'steel', seg=12, hit=False); k.box((.012, .05, .006), (.021, .036, 0), 'steel', hit=False, ch=.001)
    k.solids = []; k.solid(np.eye(4), 'metal', cyl=(.09, .032)); out['grenade'] = (k, .4, 'metal', .05)
    return out


# ───────────────────────── Blender side ─────────────────────────
_mat = {}
def material(name):
    if name in _mat: return _mat[name]
    tex, tint, sc, ro, me, _ = MATERIALS[name]; m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Metallic'].default_value = me; b.inputs['Roughness'].default_value = .8
    def img(path, cs): n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(path, check_existing=True); n.image.colorspace_settings.name = cs; u = nt.nodes.new('ShaderNodeUVMap'); u.uv_map = 'UV'; nt.links.new(u.outputs[0], n.inputs[0]); return n
    if tex or name == 'signs':
        c = img(os.path.join(TEX, tex+'_diff.jpg') if tex else os.path.join(OUT, 'signs.webp'), 'sRGB'); mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[7].default_value = (*tint, 1); mx.clamp_result = False; nt.links.new(c.outputs[0], mx.inputs[6]); nt.links.new(mx.outputs[2], b.inputs['Base Color'])
        if tex:
            r = img(os.path.join(TEX, tex+'_arm.jpg'), 'Non-Color'); sp = nt.nodes.new('ShaderNodeSeparateColor'); mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = ro; nt.links.new(r.outputs[0], sp.inputs[0]); nt.links.new(sp.outputs[1], mu.inputs[0]); nt.links.new(mu.outputs[0], b.inputs['Roughness'])
            n = img(os.path.join(TEX, tex+'_nor.jpg'), 'Non-Color'); nm = nt.nodes.new('ShaderNodeNormalMap'); nm.uv_map = 'UV'; nt.links.new(n.outputs[0], nm.inputs[1]); nt.links.new(nm.outputs[0], b.inputs['Normal'])
    elif name == 'glass':
        # Window panes: a daylight glow to the camera, nothing in the way of light.
        lp = nt.nodes.new('ShaderNodeLightPath'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); em = nt.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = (1, .86, .68, 1); em.inputs[1].default_value = 1.6; mix = nt.nodes.new('ShaderNodeMixShader'); nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], nt.nodes['Material Output'].inputs[0])
    else: b.inputs['Emission Color'].default_value = (*tint, 1); b.inputs['Emission Strength'].default_value = 6
    _mat[name] = m; return m


def mesh(name, k):
    me = bpy.data.meshes.new(name); me.from_pydata([(x, -z, y) for x, y, z in k.v], [], [f[0] for f in k.f]); mats = sorted({f[1] for f in k.f}); [me.materials.append(material(m)) for m in mats]
    me.polygons.foreach_set('material_index', [mats.index(f[1]) for f in k.f]); me.polygons.foreach_set('use_smooth', [f[3] for f in k.f]); uv = me.uv_layers.new(name='UV'); uv.data.foreach_set('uv', [c for f in k.f for t in f[2] for c in t])
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); return ob


def pick(o): bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def weld(o):
    """Join coincident corners of the smooth parts so their shading runs round; flat faces stay flat."""
    pick(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=.0004); bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))


def cycles(samples):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); [setattr(d, 'use', d.type == 'METAL') for d in p.devices]; sc.cycles.device = 'GPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 10; sc.cycles.diffuse_bounces = 8; sc.cycles.sample_clamp_indirect = 6; return sc


def light(kind, at, power, color, **kw):
    d = bpy.data.lights.new('l', kind); d.energy = power; d.color = color; o = bpy.data.objects.new(kw.pop('name', 'lamp'), d); o.location = (at[0], -at[2], at[1]); [setattr(d, a, v) for a, v in kw.items()]; bpy.context.collection.objects.link(o); return o


def location(wid, fn):
    t0 = time.time(); bpy.ops.wm.read_factory_settings(use_empty=True); k, pr, marks, rig, lit = fn(); ob = mesh(wid, k); weld(ob); tri = sum(len(p.vertices)-2 for p in ob.data.polygons)
    data = dict(id=wid, name={'hall': 'Pump Hall', 'yard': 'Goods Yard'}[wid], solids=k.solids, props=[dict(kind=p[0], at=[p[1], round(p[2]+PROP_H[p[0]]+.004, 4), p[3]], yaw=p[4]) for p in pr], marks=marks, rig=rig)
    # Lights: sky, sun (bounce only), lantern skylight, lamps.
    sc = cycles(SAMPLES); w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']; env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(os.path.join(TEX, 'industrial_sunset_02_puresky.hdr')); cl = nt.nodes.new('ShaderNodeMix'); cl.data_type = 'RGBA'; cl.blend_type = 'DARKEN'; cl.inputs[0].default_value = 1; cl.inputs[7].default_value = (3, 3, 3, 1); nt.links.new(env.outputs[0], cl.inputs[6]); nt.links.new(cl.outputs[2], bg.inputs[0]); bg.inputs[1].default_value = lit['sky']*(1.9 if wid == 'hall' else 1.05)
    d = np.array(rig['sun']['dir']); sun = light('SUN', (0, 9, 0), rig['sun']['power'], rig['sun']['color'], angle=.012, name='sun'); from mathutils import Vector; sun.rotation_euler = Vector((d[0], -d[2], d[1])).to_track_quat('Z', 'Y').to_euler()
    bulbs = [light('POINT', (l[0], l[1]-.07, l[2]), rig['lamp'], (1, .72, .42), shadow_soft_size=.07) for l in lit['lamps']]+[light('POINT', (l[0], l[1]-.06, l[2]), 26, (1, .72, .42), shadow_soft_size=.05) for l in lit['small']]
    key = None
    if rig['key']: key = light('AREA', (0, 8.1, 0), 260, (.80, .88, 1), shape='RECTANGLE', size=20, size_y=1.9, name='key')
    # Nothing leaks in through single-sided walls: a shell round the building that only light rays meet.
    if wid == 'hall':
        s = Kit(1); X, Z, E, G = 11, 7.5, 6.3, 2.1; o = .5
        for a, b, holes in (((-X-o, Z+.36), (X+o, Z+.36), [dict(u=o+2.4+i*4.3, w=1.9, y=1.9, h=2.9, arch=1, deep=.01) for i in range(5)]), ((X+o, -Z-.05), (-X-o, -Z-.05), [])): s.wall(a, b, E+.1, [(9, 'black')], holes=holes, hit=False)
        s.wall((-X-.36, -Z-o), (-X-.36, Z+o), E, [(12, 'black')], holes=[dict(u=8.0, w=2.6, y=5.0, h=.9, arch=1, deep=.01)], gable=G, hit=False); s.wall((X+.4, Z+o), (X+.4, -Z-o), E, [(12, 'black')], gable=G, hit=False)
        for sg in (1, -1): y = lambda z: E+G*(1-abs(z)/Z)+.04; s.poly([(-X-o, y(Z+o), sg*(Z+o)), (X+o, y(Z+o), sg*(Z+o)), (X+o, y(1.12), sg*1.12), (-X-o, y(1.12), sg*1.12)], 'black')
        s.box((40, .1, 40), (0, -.6, 0), 'black', ch=0); shell = mesh('shell', s); shell.hide_render = False; shell.visible_camera = False
    if SHOT:
        sc.render.resolution_x, sc.render.resolution_y = 1280, 720; sc.view_settings.view_transform = 'AgX'; sc.view_settings.exposure = .35 if wid == 'hall' else -.1; sc.cycles.samples = 48
        cams = {'hall': [((8.6, 2.55, 6.4), (-4, 1.0, -2.6)), ((-3.2, 1.7, 6.6), (3.6, 1.6, -6.5)), ((6.4, 1.65, .2), (-6, 1.4, 1.2))], 'yard': [((13, 1.9, 6.0), (-5, 1.4, -6)), ((-14.4, 2.2, -4.6), (6, 1.0, 5)), ((-2, 1.7, -2.5), (-12, 2.0, 4))]}[wid]
        for i, (a, b) in enumerate(cams):
            c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); c.data.lens = 21; c.location = (a[0], -a[2], a[1]); v = Vector((b[0]-a[0], -(b[2]-a[2]), b[1]-a[1])); c.rotation_euler = v.to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(c); sc.camera = c; sc.render.filepath = f'{SHOT}-{i}.png'; bpy.ops.render.render(write_still=True)
    if not DRAFT:
        pick(ob); me = ob.data; lm = me.uv_layers.new(name='LM'); me.uv_layers.active = lm; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.0016, area_weight=0, correct_aspect=True, scale_to_bounds=False); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.0016, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
        # The glow panes and lamps are not surfaces to be lit; hide them from the light rays by making them transparent (glass already is).
        S = 2048
        ims = {}
        for tag in ('direct', 'indirect'):
            im = ims[tag] = bpy.data.images.new(tag, S, S, alpha=False, float_buffer=True)
            for m in me.materials: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; n.name = tag
        def bake(out, sky):
            """sky = (brightness of the lantern as seen directly, for bounce)"""
            res = []
            for tag, im in ims.items():
                for m in me.materials: n = m.node_tree.nodes[tag]; m.node_tree.nodes.active = n; n.select = True
                sun.hide_render = tag == 'direct'
                if key: key.data.energy = sky[tag == 'indirect']
                sc.render.bake.margin = 6; sc.render.bake.use_clear = True; pick(ob); bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT' if tag == 'direct' else 'INDIRECT'}); a = np.empty(S*S*4, np.float32); im.pixels.foreach_get(a); res.append(a.reshape(S, S, 4)[..., :3])
            L = res[0]+res[1]; peak = float(np.percentile(L, 99.7)); v = np.clip(L/peak, 0, 1); v = np.where(v <= .0031308, v*12.92, 1.055*np.power(v, 1/2.4)-.055)
            im = bpy.data.images.new('lm', S, S, alpha=False); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.concatenate([v, np.ones((S, S, 1), np.float32)], -1).astype(np.float32).ravel()); f = os.path.join(OUT, f'{wid}-{out}.webp'); im.filepath_raw = f; im.file_format = 'WEBP'; im.save(filepath=f, quality=94); sun.hide_render = False
            print('BAKED', wid, out, 'peak', round(peak, 3), 'mean', round(float(L.mean()), 4), 'kB', os.path.getsize(f)//1000); return round(peak, 4)
        data['light'] = bake('light', (130, 260))
        # After dark: the same building under a moon, with its lamps doing the work.
        night = NIGHT[wid]; boost = night['lamp']/rig['lamp']; keep = (bg.inputs[1].default_value, sun.data.energy, tuple(sun.data.color), sun.rotation_euler.copy()); nt.links.remove(bg.inputs[0].links[0]); bg.inputs[0].default_value = (.20, .30, .55, 1); bg.inputs[1].default_value = night.pop('air')
        m = Vector((night['sun']['dir'][0], -night['sun']['dir'][2], night['sun']['dir'][1])); sun.data.energy, sun.data.color, sun.rotation_euler = night['sun']['power'], night['sun']['color'], m.to_track_quat('Z', 'Y').to_euler()
        for l in bulbs: l.data.energy *= boost
        data['night'] = dict(light=bake('night', (4, 6)), rig=night)
        for l in bulbs: l.data.energy /= boost
        nt.links.new(cl.outputs[2], bg.inputs[0]); bg.inputs[1].default_value, sun.data.energy, sun.data.color, sun.rotation_euler = keep; me.uv_layers.active_index = 0
    export(ob, wid); json.dump(data, open(os.path.join(OUT, f'{wid}.json'), 'w'), separators=(',', ':'))
    for im in bpy.data.images:
        if im.filepath: im.filepath = bpy.path.relpath(im.filepath, start=SRC)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(SRC, f'{wid}.blend'), compress=True); print('LEVEL', wid, 'tris', tri, 'solids', len(k.solids), 'glb kB', os.path.getsize(os.path.join(OUT, wid+'.glb'))//1000, f'{time.time()-t0:.0f}s')


def export(ob, name):
    pick(ob); keep = [m for m in ob.data.materials]
    for i, m in enumerate(keep): n = bpy.data.materials.get('x_'+m.name) or bpy.data.materials.new('x_'+m.name); ob.data.materials[i] = n
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name+'.glb'), export_format='GLB', use_selection=True, export_image_format='NONE', export_materials='EXPORT', export_animations=False, export_skins=False, export_yup=True, export_normals=True, export_tangents=False)
    for i, m in enumerate(keep): ob.data.materials[i] = m


NIGHT = dict(
    hall=dict(air=.05, sun=dict(dir=sun_dir(math.radians(24), math.radians(38)), color=[.56, .70, 1], power=.5), key=dict(at=[0, 7.6, 0], color=[.60, .74, 1], power=4), glass=[.30, .44, .80], glassPower=.16, exposure=2.5, indoor=True, fog=[.030, .034, .045, .008], lamp=95, dark=True),
    yard=dict(air=.055, sun=dict(dir=sun_dir(math.radians(38), math.radians(41)), color=[.56, .70, 1], power=.5), key=None, glass=[1, .72, .42], glassPower=.8, exposure=2.3, indoor=False, fog=[.022, .032, .055, .016], lamp=260, dark=True))
PROP_H = dict(crate=.31, box=.18, drum=.445, pallet=.072, sack=.085, chair=.42, stool=.3, bucket=.145, bottle=.7, plank=.02, grenade=.05)
if WHICH == 'props':
    bpy.ops.wm.read_factory_settings(use_empty=True); P = props(); kinds = {}; obs = []
    for i, (n, (k, mass, surf, h)) in enumerate(P.items()): o = mesh(n, k); weld(o); obs.append(o); kinds[n] = dict(mass=mass, surface=surf, shapes=k.solids); assert abs(h-PROP_H[n]) < 1e-6
    bpy.ops.object.select_all(action='SELECT'); bpy.context.view_layer.objects.active = obs[0]
    for o in obs:
        for i, m in enumerate(list(o.data.materials)): o.data.materials[i] = bpy.data.materials.get('x_'+m.name) or bpy.data.materials.new('x_'+m.name)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'props.glb'), export_format='GLB', use_selection=True, export_image_format='NONE', export_materials='EXPORT', export_animations=False, export_yup=True, export_normals=True); json.dump(kinds, open(os.path.join(OUT, 'props.json'), 'w'), separators=(',', ':'))
    for o in obs:
        for i, m in enumerate(list(o.data.materials)): o.data.materials[i] = material(m.name[2:])
    for i, o in enumerate(obs): o.location = (i*1.5, 0, PROP_H[o.name])
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(SRC, 'props.blend'), compress=True); json.dump({n: dict(tint=m[1], scale=m[2], rough=m[3], metal=m[4], tex=m[0], surface=m[5]) for n, m in MATERIALS.items()}, open(os.path.join(OUT, 'materials.json'), 'w'), separators=(',', ':')); print('PROPS', len(obs))
else: location(WHICH, dict(hall=hall, yard=yard)[WHICH])
