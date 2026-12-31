"""What hangs on a building: windows, doors, framing, roof trim and signs. Run by kit.py. Everything sits on a 2 m bay, centred on the wall line.
A wall is .25 thick, so outside starts at y = -.125. Heads of openings are all at 2.4. White parts take the colour of each copy."""
WHITE, BRASS, PALE, SLATE, OAK, TAR, LEAD, MOSS = 0xffffff, 0xd8a24c, 0xe4d8c0, 0x6d7a80, 0x8f6840, 0x3b332c, 0x59646a, 0x6f8a4a
import random
def put(m, fn, *a, **k):
    n = len(CUR); fn(*a, **k)
    for o in CUR[n:]:
        o.data.transform(m)
        if m.determinant() < 0: o.data.flip_normals()
def B(x, y, z, sx, sy, sz, col, layer='planks', **k): k.setdefault('b', 0); box(x, y, z, sx, sy, sz, col, layer, **k)
def light(w, h, nx, nz, col=PALE, bar=.028, fr=.055, d=.05, glass='glass', gc=0x86a8b4):
    """A glazed leaf standing on the origin, hinged on its left edge."""
    B(w / 2, 0, h / 2, w - fr, .012, h - fr, gc, glass)
    for x in (fr / 2, w - fr / 2): B(x, 0, h / 2, fr, d, h, col)
    for z in (fr / 2, h - fr / 2): B(w / 2, 0, z, w - 2 * fr, d, fr, col)
    for i in range(1, nx): B(fr + (w - 2 * fr) * i / nx, 0, h / 2, bar, d * .7, h - 2 * fr, col)
    for j in range(1, nz): B(w / 2, 0, fr + (h - 2 * fr) * j / nz, w - 2 * fr, d * .7, bar, col)
def lining(w, z0, z1, col, layer='planks', t=.07, d=.33, y=0, sill=True):
    for s in (-1, 1): B(s * (w / 2 + t / 2 - .015), y, (z0 + z1) / 2, t, d, z1 - z0, col, layer)
    B(0, y, z1 + t / 2 - .015, w + 2 * t, d, t, col, layer)
    if sill and z0 > 0: B(0, y, z0 - t / 2 + .015, w + 2 * t, d, t, col, layer)
def curtains(w, z0, z1, y=.20):
    tube([(-w / 2 - .22, y, z1 + .12), (w / 2 + .22, y, z1 + .12)], .014, BRASS, n=5)
    for s in (-1, 1):
        rows = [[(s * (w / 2 + .20 - i * .055 * (1 - .45 * math.sin(math.pi * min(1, k * 1.25)))), y + .022 * (-1) ** i, z1 + .11 - k * (z1 - z0 + .34)) for i in range(8)] for k in (0, .35, .7, .8, 1)]; sheet(rows if s > 0 else [r[::-1] for r in rows], WHITE, 'weave', .012)
def low2(name, fn): fn(); low(name)
# ---- windows
def win_cot():
    lining(1.1, 1.1, 2.4, PALE); box(0, -.13, 2.52, 1.62, .22, .20, DARK, 'planks', b=.02); box(0, -.20, 1.03, 1.42, .24, .11, STONE, 'stone', b=.02)
    for s in (-1, 1): put(T(s * .54, -.16, 1.12, 0, 0, 0) @ Matrix.Rotation(-s * 1.95 if s < 0 else math.pi + 1.95, 4, 'Z'), light, .52, 1.26, 2, 3)
    curtains(1.1, 1.1, 2.4)
win_cot(); done('win_cot'); low2('win_cot', lambda: (lining(1.1, 1.1, 2.4, PALE), B(0, -.13, 2.52, 1.62, .22, .20, DARK), B(0, -.20, 1.03, 1.42, .24, .11, STONE, 'stone')))
def win_frame():
    lining(1.1, 1.1, 2.4, CREAM); box(0, -.19, 1.03, 1.44, .26, .09, CREAM, b=.012); box(0, -.17, 2.50, 1.44, .18, .10, CREAM, b=.012)
    for s in (-1, 1):
        for x in (.62, 1.0): B(s * x, -.165, 1.76, .06, .045, 1.32, WHITE)
        for z in (1.13, 1.76, 2.39): B(s * .81, -.165, z, .38, .045, .07, WHITE)
        for i in range(12): B(s * .81, -.165, 1.20 + i * .10 + (.06 if i > 5 else 0) - .02, .34, .016, .085, WHITE, rx=.55)
        B(s * .60, -.19, 1.4, .10, .02, .03, IRON, 'copper')
    put(T(-.55, .03, 1.76), light, 1.1, .64, 3, 2); curtains(1.1, 1.1, 2.4)
    B(0, -.30, .99, 1.2, .20, .17, OAK); rnd = random.Random(8)
    for i in range(15):
        x = -.54 + i * .077; h = .10 + rnd.random() * .12; lathe([(0, 0), (.07, .05), (.05, h), (0, h + .03)], (0x5f8a3e, 0x4f7a38, 0x76964a)[i % 3], 'grass', 5, T(x, -.30 + rnd.uniform(-.05, .05), 1.06))
        if i % 2: lathe([(0, 0), (.045, .02), (.03, .05), (0, .055)], (0xe2603f, 0xf0c04a, 0xe88aa8)[i % 3], 'plaster', 5, T(x, -.33 + rnd.uniform(-.05, .05), 1.09 + h))
win_frame(); done('win_frame'); low2('win_frame', lambda: (lining(1.1, 1.1, 2.4, CREAM), [B(s * .81, -.165, 1.76, .44, .05, 1.32, WHITE) for s in (-1, 1)], B(0, -.30, 1.02, 1.2, .20, .24, MOSS, 'grass')))
def win_lap():
    lining(1.1, .75, 2.4, 0xf4efe4, d=.31)
    for s in (-1, 1): B(s * .66, -.15, 1.60, .16, .07, 1.86, 0xf4efe4, 'boards')
    box(0, -.17, .69, 1.62, .16, .09, 0xf4efe4, b=.01); B(0, -.15, 2.55, 1.48, .07, .20, 0xf4efe4); box(0, -.19, 2.68, 1.70, .18, .06, 0xf4efe4, b=.01); sheet([[(-.88, -.12, 2.80), (.88, -.12, 2.80)], [(-.92, -.36, 2.70), (.92, -.36, 2.70)]], SLATE, 'slate', .03)
    put(T(-.55, -.03, 1.58), light, 1.1, .83, 2, 2, 0xf4efe4); put(T(-.55, .03, 1.38), light, 1.1, .83, 2, 2, 0xf4efe4); curtains(1.1, .75, 2.4)
win_lap(); done('win_lap'); low2('win_lap', lambda: (lining(1.1, .75, 2.4, 0xf4efe4), B(0, -.16, 2.6, 1.7, .16, .24, 0xf4efe4), B(0, -.17, .69, 1.62, .16, .09, 0xf4efe4), B(0, 0, 1.98, 1.1, .03, .84, 0x86a8b4, 'glass')))
def win_sash():
    lining(1.1, .75, 2.4, 0xefe8da, d=.22, y=.04); box(0, -.19, .68, 1.52, .26, .13, STONE, 'stone', b=.015)
    for s in (-1, 1): B(s * .60, -.15, .57, .13, .16, .13, STONE, 'stone', taper=1.4)
    for i in range(-2, 3): box(i * .30, -.15, 2.55, .27, .10 + (.05 if i == 0 else 0), .30 + (.08 if i == 0 else 0), STONE, 'stone', b=.012, ry=i * .10)
    put(T(-.55, -.02, 1.58), light, 1.1, .83, 3, 2, 0xefe8da); put(T(-.55, .04, 1.22), light, 1.1, .83, 3, 2, 0xefe8da); curtains(1.1, .75, 2.4)
win_sash(); done('win_sash'); low2('win_sash', lambda: (lining(1.1, .75, 2.4, 0xefe8da, d=.22, y=.04), B(0, -.19, .68, 1.52, .26, .13, STONE, 'stone'), B(0, -.15, 2.56, 1.46, .12, .30, STONE, 'stone'), B(0, 0, 1.98, 1.1, .03, .84, 0x86a8b4, 'glass')))
def win_grand():
    lining(1.1, .75, 2.4, 0xefe8da, d=.22, y=.04); box(0, -.21, .67, 1.70, .30, .13, STONE, 'stone', b=.015)
    for s in (-1, 1): box(s * .70, -.15, 1.55, .20, .12, 1.72, STONE, 'stone', b=.012); box(s * .70, -.20, 2.50, .22, .20, .22, STONE, 'stone', b=.015); B(s * .62, -.17, .53, .16, .20, .16, STONE, 'stone', taper=1.4)
    box(0, -.17, 2.52, 1.24, .14, .20, STONE, 'stone', b=.01); box(0, -.24, 2.67, 1.86, .34, .08, STONE, 'stone', b=.012)
    for s in (-1, 1): sheet([[(s * .96, -.42, 2.70), (0, -.42, 3.02)], [(s * .96, -.12, 2.70), (0, -.12, 3.02)]], STONE, 'stone', .07)
    sheet([[(-.86, -.20, 2.71), (0, -.20, 2.71), (.86, -.20, 2.71)], [(-.02, -.20, 2.98), (0, -.20, 2.98), (.02, -.20, 2.98)]], 0xb9ab93, 'stone', .05)
    put(T(-.55, -.02, 1.58), light, 1.1, .83, 3, 2, 0xefe8da); put(T(-.55, .04, 1.30), light, 1.1, .83, 3, 2, 0xefe8da); curtains(1.1, .75, 2.4)
    tube([(-.74, -.36, .74), (-.74, -.36, 1.06), (.74, -.36, 1.06), (.74, -.36, .74)], .016, IRON, n=4); [tube([(x, -.36, .73), (x + .03, -.40, .9), (x, -.36, 1.05)], .010, IRON, n=3) for x in [-.62 + i * .155 for i in range(9)]]
win_grand(); done('win_grand'); low2('win_grand', lambda: (lining(1.1, .75, 2.4, 0xefe8da, d=.22, y=.04), B(0, -.21, .67, 1.70, .30, .13, STONE, 'stone'), [B(s * .70, -.15, 1.6, .20, .12, 1.9, STONE, 'stone') for s in (-1, 1)], B(0, -.22, 2.66, 1.86, .30, .30, STONE, 'stone'), B(0, 0, 1.98, 1.1, .03, .84, 0x86a8b4, 'glass')))
def win_mill():
    lining(1.6, .95, 2.4, 0x394a4c, 'plaster', t=.05, d=.14, y=-.02); box(0, -.17, .89, 1.84, .22, .11, STONE, 'stone', b=.015); box(0, -.14, 2.53, 1.96, .10, .26, 0x9a5a44, 'brick', b=.01)
    for i in range(1, 5): B(-.8 + i * .32, 0, 1.675, .025, .04, 1.45, 0x394a4c, 'plaster')
    for j in range(1, 4): B(0, 0, .95 + j * .3625, 1.6, .04, .025, 0x394a4c, 'plaster')
    for i in range(5):
        for j in range(4):
            if (i, j) in ((1, 1), (2, 1), (3, 1), (1, 2), (2, 2), (3, 2)): continue
            if (i * 7 + j * 3) % 11 == 4: continue
            B(-.64 + i * .32, 0, 1.131 + j * .3625, .30, .01, .34, (0x86a8b4, 0x9ab4b0, 0x7d9aa8)[(i + j) % 3], 'glass')
    put(T(-.48, -.02, 1.675, -.62) @ T(0, 0, -.3625), light, .96, .725, 3, 2, 0x394a4c)
win_mill(); done('win_mill'); low2('win_mill', lambda: (lining(1.6, .95, 2.4, 0x394a4c, 'plaster', t=.05, d=.14), [B(-.8 + i * .32, 0, 1.675, .03, .04, 1.45, 0x394a4c, 'plaster') for i in (1, 2, 3, 4)], B(0, 0, 2.2, 1.6, .02, .36, 0x86a8b4, 'glass'), B(0, 0, 1.13, 1.6, .02, .36, 0x86a8b4, 'glass')))
def win_slot():
    for z, k in ((1.28, 1), (1.62, 0), (1.96, 1), (2.28, 0)):
        for s in (-1, 1): box(s * (.36 + .04 * k), -.13, z, .24 + .08 * k, .12, .31, STONE, 'stone', b=.018)
    box(0, -.14, 2.52, .98, .16, .22, STONE, 'stone', b=.02); box(0, -.17, 1.12, .92, .20, .13, STONE, 'stone', b=.02); lining(.5, 1.2, 2.4, STONE, 'stone', t=.05, d=.28)
    for x in (-.09, .09): tube([(x, -.02, 1.2), (x, -.02, 2.4)], .012, IRON, n=4)
    B(0, -.02, 1.8, .5, .02, .024, IRON, 'copper')
win_slot(); done('win_slot', .5)
def win_lancet():
    """A tall church light: from 1.0 on one floor to 5.3 on the next."""
    def arch(w, y, d, z1, t, col, lay, n=7):
        pts = [(w / 2, 1.0), (w / 2, z1)] + [(w / 2 - w * (1 - math.cos(a)), z1 + w * math.sin(a)) for a in [math.pi / 3 * k / n for k in range(1, n + 1)]]
        for s in (-1, 1):
            for (xa, za), (xb, zb) in zip(pts, pts[1:]): l = math.hypot(xb - xa, zb - za); B(s * (xa + xb) / 2, y, (za + zb) / 2, t, d, l + t * .35, col, lay, ry=s * math.atan2(xb - xa, zb - za))
    arch(1.16, -.13, .16, 4.42, .20, STONE, 'stone'); arch(.92, -.02, .22, 4.42, .07, 0x8c8272, 'stone'); box(0, -.19, .93, 1.6, .28, .15, STONE, 'stone', b=.02); B(0, -.02, 2.75, .05, .08, 3.5, 0x8c8272, 'stone')
    cs = (0x4a7f9a, 0xc0703a, 0x5f8f6a, 0xb8923a, 0x7a4a72, 0x9ab4b8)
    for i in range(2):
        for j in range(9):
            if j in (1, 2): continue
            B(-.225 + i * .45, 0, 1.2 + j * .4, .40, .012, .375, cs[(i * 2 + j * 5) % 6], 'glass')
    B(0, 0, 4.85, .46, .012, .36, 0xb8923a, 'glass'); [B(0, 0, 1.0 + j * .4, .92, .03, .024, LEAD, 'copper') for j in range(1, 10)]
win_lancet(); done('win_lancet', .45)
def win_adobe():
    B(0, -.10, 2.50, 1.7, .22, .20, DARK, 'bark'); lining(1.1, 1.1, 2.4, OAK, t=.06, d=.20, y=.05); box(0, -.12, 1.05, 1.4, .22, .10, 0xc88a5a, 'plaster', b=.03)
    for i in range(5): tube([(-.44 + i * .22, .02, 1.1), (-.44 + i * .22, .02, 1.42)], .018, IRON, n=5)
    for s in (-1, 1): put(T(s * .56, -.12, 1.12, 0, 0, 0) @ Matrix.Rotation(-s * 1.9 if s < 0 else math.pi + 1.9, 4, 'Z'), lambda: ([B(.045 + i * .115, 0, .63, .108, .035, 1.24, WHITE) for i in range(5)], [B(.28, .03, z, .52, .03, .09, WHITE) for z in (.2, 1.06)]))
    [lathe([(0, 0), (.09, .0), (.12, .12), (.08, .2), (.09, .22)], 0xb4614a, 'plaster', 8, T(x, -.17, 1.10)) for x in (-.36, .38)]; [lathe([(0, .16), (.10, .24), (.07, .40), (0, .46)], c, 'grass', 6, T(x, -.17, 1.10)) for x, c in ((-.36, 0x76964a), (.38, 0x5f8a3e))]
win_adobe(); done('win_adobe', .45)
def win_shack():
    lining(1.1, 1.1, 2.4, OAK, d=.30); put(T(0, -.16, 2.42, -.95), lambda: ([B(-.46 + i * .185, 0, -.62, .175, .03, 1.26, WHITE) for i in range(6)], [B(0, .03, z, 1.08, .03, .09, DARK) for z in (-.2, -1.02)]))
    [tube([(s * .5, -.14, 1.16), (s * .5, -1.02, 1.78)], .018, OAK, 'planks', 4) for s in (-1, 1)]; box(0, -.24, 1.04, 1.5, .34, .06, OAK, b=.01); B(0, .05, 1.76, .03, .03, 1.3, OAK); lathe([(.07, 0), (.08, .16), (.05, .2), (.03, .26)], 0x6f9a8a, 'glass', 8, T(.4, -.26, 1.07)); B(0, .16, 2.3, 1.3, .02, .5, WHITE, 'weave')
win_shack(); done('win_shack', .45)
def win_loft():
    """Closed, for a gable: hangs on a solid wall."""
    box(0, -.15, .55, .98, .08, 1.10, WHITE, b=.01); B(0, -.175, .55, .78, .06, .90, 0x4a6672, 'glass'); [B(0, -.20, z, .78, .04, .04, PALE) for z in (.40, .70)]; B(0, -.20, .55, .04, .04, .9, PALE); box(0, -.19, -.03, 1.10, .18, .08, PALE, b=.01); sheet([[(-.62, -.13, 1.26), (0, -.13, 1.44), (.62, -.13, 1.26)], [(-.62, -.36, 1.16), (0, -.36, 1.34), (.62, -.36, 1.16)]], DARK, 'planks', .04)
win_loft(); done('win_loft', .5)
def rose():
    lathe([(1.02, .0), (1.24, .0), (1.24, .16), (1.14, .22), (1.02, .16)], STONE, 'stone', 24, T(0, -.12, 0, math.pi / 2)); cs = (0x4a7f9a, 0xc0703a, 0xb8923a, 0x7a4a72)
    for k in range(12): a = k * math.pi / 6; put(T(0, -.16, 0, 0, a), lambda: (B(0, 0, .66, .05, .07, .74, STONE, 'stone'), lathe([(0, 0), (.19, .01), (0, .02)], cs[k % 4], 'glass', 10, T(.21, .02, .78, math.pi / 2)))) 
    lathe([(0, .0), (.30, .0), (.30, .05), (0, .05)], 0xb8923a, 'glass', 12, T(0, -.12, 0, math.pi / 2)); lathe([(.28, 0), (.36, 0), (.36, .1), (.28, .1)], STONE, 'stone', 16, T(0, -.12, 0, math.pi / 2)); lathe([(0, 0), (1.04, 0), (1.04, .02), (0, .02)], 0x33505c, 'glass', 20, T(0, -.11, 0, math.pi / 2))
rose(); done('rose', .4)
def port():
    lathe([(.26, 0), (.36, 0), (.36, .05), (.30, .09), (.26, .05)], BRASS, 'copper', 18, T(0, -.12, 0, math.pi / 2)); lathe([(0, .0), (.27, .0), (0, .04)], 0x5f8a96, 'glass', 16, T(0, -.12, 0, math.pi / 2)); [bolt(.31 * math.cos(k * math.pi / 4), -.20, .31 * math.sin(k * math.pi / 4), .024) for k in range(8)]
port(); done('port', .5)
def shopfront():
    B(0, -.14, .22, 1.98, .10, .44, WHITE); [box(x, -.20, .22, .72, .03, .26, WHITE, b=.01) for x in (-.46, .46)]; box(0, -.18, .47, 2.0, .20, .07, WHITE, b=.01)
    for s in (-1, 1): box(s * .93, -.17, 1.43, .13, .15, 1.92, WHITE, b=.012); B(s * .93, -.20, .60, .17, .17, .20, WHITE)
    B(0, -.17, 2.36, 2.0, .16, .09, WHITE); box(0, -.19, 2.66, 2.0, .12, .46, WHITE, b=.01); B(0, -.26, 2.66, 1.7, .02, .05, GOLD, 'plaster'); [B(0, -.26, z, 1.86, .02, .025, GOLD, 'plaster') for z in (2.49, 2.83)]; box(0, -.27, 2.95, 2.04, .32, .10, WHITE, b=.012)
    for i in range(1, 4): B(-.86 + i * .43, -.13, 2.08, .03, .05, .56, WHITE)
    B(0, -.13, 1.82, 1.74, .06, .04, WHITE); B(0, -.12, 2.09, 1.72, .012, .50, 0x9ab4b0, 'glass'); B(0, .28, .52, 1.74, .60, .04, OAK); rnd = random.Random(5)
    for i in range(6): x = -.7 + i * .28; h = .14 + rnd.random() * .26; lathe([(0, 0), (.10, 0), (.12, h * .6), (.06, h), (0, h)], (0xc9694a, 0xe8c25a, 0x5f8f8a, 0xf0e2c2, 0x8a5a6b)[i % 5], 'plaster', 9, T(x, .24 + rnd.uniform(-.12, .12), .54))
shopfront(); done('shopfront'); low2('shopfront', lambda: (B(0, -.14, .24, 1.98, .12, .48, WHITE), [B(s * .93, -.17, 1.43, .13, .15, 1.92, WHITE) for s in (-1, 1)], B(0, -.19, 2.68, 2.0, .16, .56, WHITE), B(0, -.12, 2.09, 1.72, .02, .50, 0x9ab4b0, 'glass')))
def oriel():
    """A bay standing out over the street on brackets."""
    P = [(-1.0, -.12), (-.72, -.72), (.72, -.72), (1.0, -.12)]
    def skirt(z0, z1, col, lay, g=0): sheet([[(x * (1 + g * k), y - g * k * .5, z0 + (z1 - z0) * k) for x, y in P] for k in (0, 1)], col, lay, .06)
    skirt(.0, .75, WHITE, 'panel'); skirt(2.45, 2.85, WHITE, 'planks'); skirt(-.45, .02, STONE, 'stone', .0); sheet([[(x * .55, y * .35 - .08, -.95) for x, y in P], [(x, y, -.42) for x, y in P]], STONE, 'stone', .06)
    sheet([[(x * 1.10, y - .08, 2.86) for x, y in P], [(x * .7, -.12, 3.30) for x, y in P]], COP, 'copper', .05)
    for x, y in P[1:3]: box(x, y, 1.6, .11, .11, 1.8, WHITE, b=.01)
    put(T(-.68, -.72, .78), light, .68, 1.66, 2, 4); put(T(0, -.72, .78), light, .68, 1.66, 2, 4)
    for s in (-1, 1): a = math.atan2(.60, .28); put(T(s * 1.0, -.14, .78) @ Matrix.Rotation(-(math.pi - a) if s > 0 else -a, 4, 'Z'), light, .62, 1.66, 2, 4)
    box(0, -.45, .76, 1.7, .62, .06, WHITE, b=.01)
oriel(); done('oriel', .4)
# ---- doors: a hole 1.4 wide and 2.4 high
def plankdoor(w=1.3, h=2.3, col=WHITE, braces=True):
    n = 6
    for i in range(n): B(w / n * (i + .5), 0, h / 2, w / n - .012, .045, h, col)
    for z in (.32, 1.18, 2.02):
        if braces: B(w / 2, .035, z, w - .08, .03, .13, col)
        B(w * .36, -.03, z, w * .66, .012, .05, IRON, 'copper')
    lathe([(.05, 0), (.055, .02), (.02, .05), (.045, .07), (0, .10)], IRON, 'copper', 8, T(w - .12, -.02, 1.08, math.pi / 2))
def paneldoor(w=1.3, h=2.3, col=WHITE):
    B(w / 2, 0, h / 2, w, .045, h, col)
    for x in (.33, .97):
        for z, k in ((.50, .62), (1.40, .86), (2.04, .24)):
            for y in (-1, 1): box(x / 1.3 * w, y * .028, z, .44, .02, k, col, 'planks', b=.014)
    for y in (-1, 1): lathe([(.05, 0), (.02, .015), (.02, .05), (.045, .07), (.03, .10), (0, .105)], BRASS, 'copper', 9, T(w - .11, y * .022, 1.06, math.pi / 2 * -y))
def door_cot():
    lining(1.4, 0, 2.4, DARK, t=.10, d=.34); put(T(-.68, .14, .02, 0, 0, 1.85), plankdoor); box(0, -.42, .02, 1.9, .60, .14, STONE, 'rubble', b=.03); B(0, -.15, 2.53, 2.0, .18, .16, DARK)
    for s in (-1, 1): tube([(s * .92, -.13, 2.05), (s * .92, -.45, 2.30), (s * .92, -.86, 2.52)], .045, DARK, 'planks', 5); B(s * .92, -.50, 2.56, .09, .84, .09, DARK)
    [sheet([[(0, y, 3.06), (s * 1.12, y, 2.58)] for y in (-1.02, -.10)], WHITE, 'thatch', .09) for s in (-1, 1)]; sheet([[(-.95, -.92, 2.60), (0, -.92, 2.60), (.95, -.92, 2.60)], [(-.02, -.92, 2.98), (0, -.92, 2.98), (.02, -.92, 2.98)]], 0xd9c39a, 'planks', .04)
door_cot(); done('door_cot'); low2('door_cot', lambda: (lining(1.4, 0, 2.4, DARK, t=.10, d=.34), [sheet([[(0, y, 3.06), (s * 1.12, y, 2.58)] for y in (-1.02, -.10)], WHITE, 'thatch', .09) for s in (-1, 1)], B(0, -.42, .02, 1.9, .60, .14, STONE, 'stone')))
def door_lap():
    lining(1.4, 0, 2.4, 0xf4efe4, t=.09, d=.32); put(T(-.68, .14, .02, 0, 0, 1.8), paneldoor); box(0, -.40, .02, 2.0, .56, .13, OAK, b=.012)
    for s in (-1, 1): B(s * .86, -.16, 1.28, .20, .08, 2.56, 0xf4efe4, 'boards'); box(s * .86, -.17, .14, .26, .12, .28, 0xf4efe4, b=.012); put(T(s * .86, -.18, 2.42), lambda: tube([(0, 0, -.32), (0, -.12, -.16), (0, -.42, .02), (0, -.50, .14)], .045, 0xf4efe4, 'planks', 6))
    box(0, -.36, 2.66, 2.3, .66, .10, 0xf4efe4, b=.012); sheet([[(-1.2, -.76, 2.72), (1.2, -.76, 2.72)], [(-1.1, -.12, 3.02), (1.1, -.12, 3.02)]], SLATE, 'slate', .05); B(0, -.10, 2.24, 1.4, .02, .26, 0x9ab4b0, 'glass')
door_lap(); done('door_lap'); low2('door_lap', lambda: (lining(1.4, 0, 2.4, 0xf4efe4, t=.09, d=.32), [B(s * .86, -.16, 1.28, .20, .08, 2.56, 0xf4efe4) for s in (-1, 1)], B(0, -.40, 2.76, 2.3, .70, .24, 0xf4efe4)))
def door_town():
    lining(1.4, 0, 2.4, WHITE, t=.06, d=.20, y=.05); put(T(-.68, .12, .02, 0, 0, 1.9), paneldoor, 1.3, 2.0); B(0, .05, 2.06, 1.4, .10, .08, WHITE); B(0, .05, 2.25, 1.36, .012, .30, 0x9ab4b0, 'glass')
    for k in range(5): a = math.pi * (k + .5) / 5; tube([(0, .03, 2.10), (.62 * math.cos(a), .03, 2.10 + .30 * math.sin(a))], .010, WHITE, 'planks', 3)
    for s in (-1, 1): box(s * .84, -.15, 1.28, .24, .16, 2.40, STONE, 'stone', b=.015); box(s * .84, -.17, .14, .32, .22, .30, STONE, 'stone', b=.02); box(s * .84, -.18, 2.52, .30, .22, .16, STONE, 'stone', b=.015)
    box(0, -.16, 2.72, 2.1, .20, .24, STONE, 'stone', b=.012); box(0, -.24, 2.89, 2.4, .40, .10, STONE, 'stone', b=.015); box(0, -.48, .02, 2.1, .72, .15, STONE, 'stone', b=.02)
door_town(); done('door_town'); low2('door_town', lambda: ([B(s * .84, -.15, 1.28, .24, .16, 2.56, STONE, 'stone') for s in (-1, 1)], B(0, -.20, 2.76, 2.3, .32, .32, STONE, 'stone'), B(0, .05, 2.24, 1.36, .04, .30, 0x9ab4b0, 'glass'), B(0, -.48, .02, 2.1, .72, .15, STONE, 'stone')))
def column(x, y, h, r=.17, col=STONE, fl=True):
    box(x, y, .09, r * 2.9, r * 2.9, .18, col, 'stone', b=.015); lathe([(r * 1.35, .18), (r * 1.4, .24), (r * 1.12, .30), (r * 1.0, .36), (r * 1.02, h * .4), (r * .84, h - .34), (r * .95, h - .30), (r * .84, h - .26), (r * 1.25, h - .16), (r * 1.3, h - .12)], col, 'stone', 14, T(x, y)); box(x, y, h - .06, r * 2.8, r * 2.8, .13, col, 'stone', b=.012)
def door_grand():
    lining(1.4, 0, 2.4, WHITE, t=.06, d=.20, y=.05); put(T(-.69, .12, .02, 0, 0, 1.9), paneldoor, .68, 2.3); put(T(.69, .12, .02, 0, 0, math.pi - 1.9), paneldoor, .68, 2.3)
    for s in (-1, 1): column(s * 1.06, -.62, 2.72); box(s * 1.06, -.16, 1.36, .30, .12, 2.72, STONE, 'stone', b=.012)
    box(0, -.42, 2.86, 2.66, .92, .28, STONE, 'stone', b=.015); box(0, -.45, 3.04, 2.90, 1.06, .09, STONE, 'stone', b=.015); [sheet([[(s * 1.5, y, 3.08), (0, y, 3.62)] for y in (-1.0, -.10)], STONE, 'stone', .09) for s in (-1, 1)]; sheet([[(-1.36, -.80, 3.08), (0, -.80, 3.08), (1.36, -.80, 3.08)], [(-.02, -.80, 3.56), (0, -.80, 3.56), (.02, -.80, 3.56)]], 0xb9ab93, 'stone', .06)
    lathe([(0, 0), (.16, .01), (.13, .04), (0, .05)], GOLD, 'plaster', 14, T(0, -.84, 3.26, math.pi / 2)); [box(0, -.62 - k * .26, .02 - k * .13, 2.9 + k * .3, .98, .15, STONE, 'stone', b=.015) for k in range(2)]
door_grand(); done('door_grand', .4)
def door_barn():
    """Fills two bays: a hole 3.4 wide."""
    for s in (-1, 1): B(s * 1.77, -.03, 1.2, .16, .36, 2.4, DARK); put(T(s * 1.80, -.17, .03) @ Matrix.Rotation(0 if s > 0 else math.pi, 4, 'Z'), lambda: ([B(.86 - .69 + i * .275, 0, 1.18, .262, .04, 2.34, WHITE) for i in range(6)], [B(.86, (-.035 if s > 0 else .035), z, 1.62, .03, .15, PALE) for z in (.10, 1.18, 2.26)], [B(.86, (-.04 if s > 0 else .04), z, 1.86, .028, .13, PALE, ry=q) for z, q in ((.64, .60), (1.72, -.60))]))
    B(0, -.03, 2.50, 3.7, .40, .20, DARK); tube([(-3.5, -.24, 2.50), (3.5, -.24, 2.50)], .03, IRON, n=6); [B(x, -.22, 2.42, .08, .05, .24, IRON, 'copper') for x in (-3.2, -2.1, 2.1, 3.2)]; B(0, -.6, .0, 3.5, 1.1, .10, 0x9a8a70, 'setts')
door_barn(); done('door_barn', .5)
def door_mill():
    lining(1.4, 0, 2.4, 0x394a4c, 'plaster', t=.08, d=.30); put(T(-.70, -.02, .02, 0, 0, -1.9), lambda: (B(.34, 0, 1.17, .68, .05, 2.32, WHITE, 'plate'), [B(.34, -.03, z, .66, .02, .08, IRON, 'copper') for z in (.2, 1.15, 2.1)])); put(T(.70, -.02, .02) @ Matrix.Rotation(math.pi + 1.9, 4, 'Z'), lambda: (B(.34, 0, 1.17, .68, .05, 2.32, WHITE, 'plate'), [B(.34, .03, z, .66, .02, .08, IRON, 'copper') for z in (.2, 1.15, 2.1)]))
    box(0, -.14, 2.58, 2.1, .14, .30, STONE, 'stone', b=.02); tube([(0, -.12, 2.86), (0, -.40, 2.98), (0, -.52, 2.86)], .022, IRON, n=5); lathe([(.04, .12), (.20, 0), (.19, -.01), (.05, .06)], 0x2f5a50, 'copper', 12, T(0, -.52, 2.74)); lathe([(0, .02), (.06, .0), (.05, -.08), (0, -.10)], 0xffd9a0, 'glow', 8, T(0, -.52, 2.76)); B(0, -.4, .0, 1.8, .6, .10, IRON, 'plate')
door_mill(); done('door_mill', .45)
def door_adobe():
    B(0, -.10, 2.52, 2.1, .30, .22, DARK, 'bark'); lining(1.4, 0, 2.4, OAK, t=.08, d=.24, y=.03); put(T(-.68, .12, .02, 0, 0, 1.9), plankdoor); box(0, -.40, .02, 1.8, .60, .12, 0xc88a5a, 'stone', b=.03); [lathe([(0, 0), (.16, 0), (.22, .18), (.24, .34), (.15, .52), (.17, .58), (.13, .58), (0, .5)], c, 'plaster', 12, T(x, -.42, 0)) for x, c in ((-1.12, 0xb4614a), (1.10, 0xc98a52))]; lathe([(0, .5), (.24, .62), (.30, .86), (.12, 1.06), (0, 1.1)], 0x76964a, 'grass', 8, T(-1.12, -.42, 0)); [tube([(-.8 + i * .16, -.27, 2.42), (-.8 + i * .16, -.27, 2.10 - (.06 if i % 2 else 0))], .028, (0xb8402a, 0xd8823a)[i % 2], 'plaster', 5) for i in range(4)]
door_adobe(); done('door_adobe', .45)
def door_shack():
    lining(1.4, 0, 2.4, OAK, t=.09, d=.30); put(T(-.68, .14, .02, 0, 0, 1.7), plankdoor, 1.3, 2.2); box(0, -.36, .0, 1.7, .5, .10, OAK, b=.01); lathe([(.20, -.045), (.29, -.03), (.29, .03), (.20, .045), (.20, -.045)], 0xe8e0d0, 'plaster', 16, T(.98, -.17, 1.75, math.pi / 2)); [put(T(.98, -.17, 1.75, math.pi / 2), lambda: B(.245 * math.cos(a), .245 * math.sin(a), 0, .11, .12, .10, RED, 'plaster', rz=a)) for a in (0, math.pi / 2, math.pi, -math.pi / 2)]; sheet([[(-1.05, -.13, 2.86), (1.05, -.13, 2.80)], [(-1.1, -.85, 2.58), (1.08, -.82, 2.55)]], WHITE, 'plate', .03); [tube([(s * .95, -.13, 2.2), (s * .95, -.76, 2.56)], .03, OAK, 'planks', 4) for s in (-1, 1)]
door_shack(); done('door_shack', .45)
def arch_stone():
    """An open arcade bay: the pier halves belong to it."""
    for s in (-1, 1): box(s * .92, 0, .22, .30, .60, .44, STONE, 'stone', b=.02); B(s * .93, 0, 1.0, .20, .46, 1.3, STONE, 'stone'); box(s * .90, 0, 1.70, .30, .56, .13, STONE, 'stone', b=.015)
    for k in range(9): a = math.pi * (k + .5) / 9; box(.88 * math.cos(a), 0, 1.76 + .72 * math.sin(a), .34, .50 + (.10 if k == 4 else 0), .17, STONE, 'stone', b=.014, ry=-a)
    for s in (-1, 1): B(s * .82, 0, 2.42, .36, .30, .50, STONE, 'stone')
    B(0, 0, 2.66, 2.0, .30, .20, STONE, 'stone')
arch_stone(); done('arch_stone', .5)
def door_in():
    """Between rooms: a hole 1.2 by 2.4 through a wall .18 thick."""
    for y in (-1, 1): [box(s * .66, y * .105, 1.2, .14, .04, 2.40, WHITE, b=.008) for s in (-1, 1)]; box(0, y * .105, 2.47, 1.52, .045, .15, WHITE, b=.008); box(0, y * .115, 2.56, 1.62, .07, .04, WHITE, b=.006)
    lining(1.2, 0, 2.4, WHITE, t=.05, d=.20); put(T(-.59, .10, .01, 0, 0, 1.72), paneldoor, 1.14, 2.36)
door_in(); done('door_in', .4)
def arch_in():
    for y in (-1, 1): [box(s * .92, y * .105, 1.2, .16, .05, 2.40, WHITE, b=.008) for s in (-1, 1)]; box(0, y * .105, 2.50, 2.0, .05, .20, WHITE, b=.008); box(0, y * .12, 2.62, 2.0, .09, .05, WHITE, b=.006)
    lining(1.7, 0, 2.4, WHITE, t=.05, d=.20); [put(T(s * .85, 0, 2.4), lambda: B(-s * .10, 0, -.10, .22, .16, .04, WHITE, ry=s * .78)) for s in (-1, 1)]
arch_in(); done('arch_in', .5)
# ---- framing and stonework on a 2 m bay
def studs(kind):
    y = -.145; D = DARK; [B(0, y, z, 2.0, .07, .17, D) for z in (.10, 3.10)]; B(-1.0, y, 1.6, .15, .075, 3.2, D)
    if kind == 'x': [B(0, y, 1.6, .13, .06, 3.2, D, ry=q) for q in (.54, -.54)]
    if kind == 'v': [B(x, y, 1.6, .12, .06, 3.0, D) for x in (-.34, .34)]; B(0, y, 1.6, 2.0, .06, .12, D)
    if kind == 'k': tube([(-.94, y, .2), (-.50, y, .75), (-.10, y, 1.6), (0, y, 3.0)], .075, D, 'planks', 4); tube([(.94, y, .2), (.50, y, .75), (.10, y, 1.6), (0, y, 3.0)], .075, D, 'planks', 4); B(0, y, 1.6, 2.0, .06, .12, D)
    if kind == 'w': [B(s * .74, y, 1.6, .11, .06, 3.0, D) for s in (-1, 1)]; B(0, y, .98, 1.5, .06, .12, D); B(0, y, 2.52, 1.5, .06, .12, D); [B(q * .36, y, .54, .10, .055, .98, D, ry=q * .75) for q in (-1, 1)]
for k in 'xvkw': studs(k); done('beams_' + k, .7)
def logs(part):
    rnd = random.Random(3)
    for i in range(8):
        z = .20 + i * .40
        if (part == 'win' and .95 < z < 2.45) or (part == 'door' and z < 2.45): 
            for s in (-1, 1): w = .44 if part == 'win' else .29; tube([(s * 1.0, -.10, z), (s * (1.0 - w), -.10, z)], .205, (0x9c7448, 0x8c6840, 0xa87e50)[i % 3], 'bark', 8)
        else: tube([(-1.0, -.10, z), (1.0, -.10, z)], .205, (0x9c7448, 0x8c6840, 0xa87e50)[(i + rnd.randrange(3)) % 3], 'planks', 8)
        if not (part != 'full' and z < 2.45): B(0, -.13, z + .20, 2.0, .16, .05, 0xc9bda6, 'plaster')
for k in ('full', 'win', 'door'): logs(k); done('logs_' + k, .5)
[tube([((-.42 if i % 2 else 0), (0 if i % 2 else .42), .20 + i * .40), ((.42 if i % 2 else 0), (0 if i % 2 else -.42), .20 + i * .40)], .20, 0xa87e50, 'planks', 8) for i in range(8)]; done('corner_log', .5)
for s in (-1, 1): pass
B(0, 0, 1.6, .38, .38, 3.2, 0xf4efe4, 'boards'); box(0, 0, 3.08, .46, .46, .14, 0xf4efe4, b=.01); done('corner_lap')
[box((.03 if i % 2 else -.03), (-.03 if i % 2 else .03), .20 + i * .40, .56 + (.10 if i % 2 else 0), .56 + (0 if i % 2 else .10), .385, (0xc9bda6, 0xb8ab93, 0xd6cab2)[i % 3], 'rubble', b=.05) for i in range(8)]; done('corner_rubble', .5)
[box(0, -.14, z, 2.0, d, h, STONE, 'stone', b=.0) for z, d, h in ((.0, .14, .12), (.09, .20, .07))]; done('string')
def dentil():
    for (y, z, d, h) in ((-.17, -.42, .12, .16), (-.22, -.20, .22, .10), (-.32, -.06, .44, .12), (-.36, .03, .54, .07)): B(0, y, z, 2.0, d, h, STONE, 'stone')
    for i in range(8): B(-.875 + i * .25, -.22, -.30, .13, .18, .11, STONE, 'stone')
    for x in (-.5, .5): box(x, -.28, -.34, .18, .34, .34, STONE, 'stone', b=.03)
dentil(); done('dentil'); low2('dentil', lambda: (B(0, -.22, -.28, 2.0, .22, .36, STONE, 'stone'), B(0, -.34, -.02, 2.0, .50, .16, STONE, 'stone')))
def corbel():
    for k in range(3): B(0, -.13 - k * .045, -.40 + k * .12, 2.0, .10 + k * .05, .11, 0xffffff, 'brick')
    for i in range(5): box(-.8 + i * .4, -.16, -.62, .16, .14, .34, 0xffffff, 'brick', b=.01, taper=1.3)
    box(0, -.20, .02, 2.0, .36, .12, STONE, 'stone', b=.01)
corbel(); done('corbel', .6)
box(0, 0, 1.6, .62, .62, 3.2, 0xffffff, 'brick', b=.02); box(0, 0, .16, .74, .74, .34, STONE, 'stone', b=.03); box(0, 0, 3.12, .72, .72, .14, STONE, 'stone', b=.02); done('pier', .6)
[tube([(x, .25, 0), (x, -.52, 0)], [.11, .10], OAK, 'bark', 7) for x in (-.66, 0, .66)]; done('viga', .6)
def balus():
    box(0, 0, .06, 2.0, .28, .12, STONE, 'stone', b=.01); box(0, 0, .92, 2.0, .30, .12, STONE, 'stone', b=.015); [lathe([(.075, .12), (.075, .18), (.045, .22), (.095, .40), (.09, .48), (.045, .70), (.045, .76), (.075, .80), (.075, .86)], STONE, 'stone', 8, T(-.8 + i * .32, 0)) for i in range(6)]; box(-1.0, 0, .50, .30, .34, 1.0, STONE, 'stone', b=.02); lathe([(.06, 1.0), (.14, 1.08), (.16, 1.18), (.08, 1.30), (0, 1.34)], STONE, 'stone', 10, T(-1.0, 0))
balus(); done('balus', .4)
def rail_iron(): tube([(-1, 0, .92), (1, 0, .92)], .028, IRON, n=5); tube([(-1, 0, .10), (1, 0, .10)], .018, IRON, n=4); [tube([(-1 + i * .1667, 0, 0), (-1 + i * .1667, 0, .92)], .011 if i % 6 else .024, IRON, n=4) for i in range(12)]; [lathe([(.055, -.008), (.07, 0), (.055, .008), (.055, -.008)], BRASS, 'copper', 10, T(x, 0, .52, math.pi / 2)) for x in (-.5, .5)]
rail_iron(); done('rail_iron', .5)
def rail_wood(): box(0, 0, .92, 2.0, .10, .08, OAK, b=.015); B(0, 0, .14, 2.0, .06, .07, OAK); box(-1.0, 0, .50, .12, .12, 1.0, OAK, b=.015); [lathe([(.032, .16), (.045, .30), (.022, .40), (.045, .62), (.03, .88)], OAK, 'planks', 6, T(-.82 + i * .1833, 0)) for i in range(10)]
rail_wood(); done('rail_wood', .4)
def fret(): B(0, 0, 3.06, 2.0, .10, .14, WHITE); B(0, 0, 2.72, 2.0, .05, .05, WHITE); [B(-.9 + i * .2, 0, 2.86, .03, .03, .26, WHITE) for i in range(10)]; [tube([(s * 1.0, 0, 2.20), (s * .80, 0, 2.56), (s * .48, 0, 2.74)], .03, WHITE, 'planks', 4) for s in (-1, 1)]; [lathe([(.05, -.01), (.09, 0), (.05, .01), (.05, -.01)], WHITE, 'planks', 9, T(s * .84, 0, 2.60, math.pi / 2)) for s in (-1, 1)]
fret(); done('fret', .5)
lathe([(.10, 0), (.10, .10), (.075, .16), (.075, .9), (.10, .98), (.065, 1.08), (.06, 2.3), (.095, 2.4), (.06, 2.5), (.10, 2.72), (.10, 3.2)], WHITE, 'planks', 10); done('post_v', .5)
column(0, 0, 3.2, .21); done('col', .5)
def bigcol(): box(0, 0, .22, 1.0, 1.0, .44, STONE, 'stone', b=.03); lathe([(.48, .44), (.50, .54), (.40, .64), (.37, .72), (.37, 2.6), (.31, 5.7), (.36, 5.76), (.31, 5.82), (.46, 6.1), (.47, 6.16)], STONE, 'stone', 18); box(0, 0, 6.28, 1.02, 1.02, .24, STONE, 'stone', b=.02)
bigcol(); done('bigcol', .4)
# ---- on the roof
def ridge(col, lay): [lathe([(.15, -.26), (.165, -.22), (.15, .25), (.15, .26)], col, lay, 8, T(x, 0, -.06, 0, math.pi / 2) @ Matrix.Rotation(math.pi / 2, 4, 'Z')) for x in (-.25, .25)]
ridge(WHITE, 'plaster'); done('ridge', .5)
def ridge_t(): sheet([[(-.5 + i * .125, y, .10 - abs(y) * .95 - (.07 if (i % 2 and abs(y) > .3) else 0)) for i in range(9)] for y in (-.42, 0, .42)], 0xc9a86a, 'thatch', .07); [tube([(-.5, y, .16 - abs(y)), (.5, y, .16 - abs(y))], .018, 0x7a5a38, 'planks', 4) for y in (-.24, .24)]; [tube([(-.5 + i * .25, -.24, -.08), (-.25 + i * .25, .0, .16), (-.5 + i * .25, .24, -.08)], .014, 0x7a5a38, 'planks', 4) for i in range(4)]
ridge_t(); done('ridge_t', .5)
def eave(): [B(x, -.10, -.08, .09, .72, .13, WHITE, rx=.0) for x in (-.25, .25)]; B(0, -.46, -.05, 1.0, .035, .17, WHITE); tube([(-.5, -.54, .02), (.5, -.54, .02)], .062, IRON, 'copper', 7); B(0, -.52, -.03, .03, .10, .10, IRON, 'copper')
eave(); done('eave', .5)
def eave_t(): [B(x, -.10, -.10, .08, .66, .12, DARK) for x in (-.3, .3)]; sheet([[(-.5 + i * .125, y, z - (.02 if i % 2 else 0)) for i in range(9)] for y, z in ((-.38, .26), (-.62, .06), (-.60, -.08), (-.40, -.10))], 0xbfa066, 'thatch', .05)
eave_t(); done('eave_t', .5)
def barge(): B(.5, 0, -.10, 1.0, .06, .26, WHITE); B(.5, -.02, .05, 1.0, .12, .05, WHITE); [lathe([(0, 0), (.085, .005), (.085, .045), (0, .05)], WHITE, 'planks', 9, T(.125 + i * .25, .03, -.23, math.pi / 2)) for i in range(4)]
barge(); done('barge', .5)
def finial(): lathe([(.09, -.30), (.09, 0), (.13, .04), (.05, .10), (.04, .30), (.11, .42), (.12, .50), (.05, .60), (.02, .95), (0, 1.0)], WHITE, 'copper', 10)
finial(); done('finial', .5)
def vane(): tube([(0, 0, 0), (0, 0, 1.7)], .025, IRON, n=5); [tube([(x, y, 1.05), (-x, -y, 1.05)], .014, IRON, n=4) for x, y in ((.36, 0), (0, .36))]; lathe([(0, .7), (.09, .8), (0, .9)], BRASS, 'copper', 10); put(T(0, 0, 1.55, 0, 0, .7), lambda: (tube([(-.5, 0, 0), (.55, 0, 0)], .018, BRASS, n=4), sheet([[(-.5, 0, -.02), (-.74, 0, -.02)], [(-.42, 0, .20), (-.72, 0, .26)]], BRASS, 'copper', .015), sheet([[(.5, 0, .09), (.72, 0, .0)], [(.5, 0, -.09), (.72, 0, .0)]], BRASS, 'copper', .015), sheet([[(-.12, 0, .02), (.24, 0, .02)], [(-.20, 0, .20), (.10, 0, .26)], [(-.05, 0, .34), (.02, 0, .38)]], BRASS, 'copper', .015)))
vane(); done('vane', .5)
def chim_tall():
    box(0, 0, .6, .95, .62, 2.4, WHITE, 'brick', b=.02); [box(0, 0, z, 1.05 + k, .72 + k, .10, WHITE, 'brick', b=.01) for z, k in ((1.62, 0), (1.74, .08))]; box(0, 0, 1.86, 1.2, .86, .10, STONE, 'stone', b=.02)
    for x in (-.28, .28): lathe([(.15, 1.9), (.17, 1.96), (.12, 2.02), (.125, 2.5), (.17, 2.56), (.17, 2.62), (.10, 2.62), (.10, 2.2)], 0xb8674c, 'plaster', 10, T(x, 0))
chim_tall(); done('chim_tall', .5)
def chim_stone(): box(0, 0, .5, 1.05, .80, 2.4, 0xb8ab93, 'rubble', b=.05, taper=.86); box(0, 0, 1.74, 1.06, .82, .14, STONE, 'stone', b=.03); [box(s * .30, 0, 1.92, .10, .5, .24, STONE, 'stone', b=.02) for s in (-1, 1)]; box(0, 0, 2.08, .84, .62, .08, SLATE, 'slate', b=.01)
chim_stone(); done('chim_stone', .5)
def stovepipe(): tube([(0, 0, -.5), (0, 0, 1.5)], .10, IRON, 'copper', 9); lathe([(.17, .05), (.12, .16), (.10, .2)], LEAD, 'copper', 10); lathe([(.02, 1.92), (.22, 1.72), (.22, 1.70), (.05, 1.78)], IRON, 'copper', 10); [tube([(.09 * math.cos(a), .09 * math.sin(a), 1.48), (.16 * math.cos(a), .16 * math.sin(a), 1.76)], .012, IRON, n=3) for a in (0, 2.1, 4.2)]
stovepipe(); done('stovepipe', .5)
def cupola():
    box(0, 0, .3, 1.7, 1.7, .9, WHITE, 'boards', b=.02); box(0, 0, .80, 1.9, 1.9, .12, WHITE, b=.02)
    for x in (-1, 1):
        for y in (-1, 1): B(x * .70, y * .70, 1.4, .16, .16, 1.1, WHITE)
    for q in range(4): put(Matrix.Rotation(q * math.pi / 2, 4, 'Z'), lambda: [B(0, -.68, .98 + i * .13, 1.24, .03, .12, WHITE, rx=.6) for i in range(8)])
    box(0, 0, 2.02, 1.9, 1.9, .14, WHITE, b=.02); lathe([(1.02, 2.08), (.98, 2.2), (.86, 2.5), (.60, 2.8), (.28, 2.98), (.10, 3.10), (.08, 3.3), (.14, 3.4), (.05, 3.55), (.02, 3.95), (0, 4.0)], 0x79a894, 'copper', 16)
cupola(); done('cupola', .45)
def vent(): lathe([(.20, -.3), (.20, .25), (.32, .34), (.36, .6), (.30, .80), (.12, .92), (0, .94)], COP, 'copper', 14); [B(.33 * math.cos(a), .33 * math.sin(a), .56, .015, .12, .42, 0xa8683a, 'copper', rz=a + .7) for a in [k * math.pi / 6 for k in range(12)]]
vent(); done('vent', .5)
def hatch(): box(0, 0, .5, 1.8, 1.8, 1.0, WHITE, 'boards', b=.02); box(0, 0, 1.04, 2.0, 2.0, .10, LEAD, 'copper', b=.01); [put(T(0, 0, 1.1), lambda: (B(s * .45, 0, .16, .04, 1.6, .9, 0x86a8b4, 'glass', ry=s * -1.05))) for s in (-1, 1)]
hatch(); done('skylight', .5)
def escape():
    """One floor of a fire escape: a landing and a flight, 4 m wide."""
    B(0, -.75, -.04, 4.0, 1.1, .05, IRON, 'plate'); [tube([(x, -1.28, 0), (x, -1.28, .95)], .02, IRON, n=4) for x in (-2, -1, 0, 1, 2)]; [tube([(-2, -1.28, z), (2, -1.28, z)], .018, IRON, n=4) for z in (.5, .95)]; [tube([(s * 2, -.2, z), (s * 2, -1.28, z)], .018, IRON, n=4) for s in (-1, 1) for z in (.5, .95)]; [tube([(x, -.13, -.75), (x, -1.2, -.06)], .025, IRON, n=4) for x in (-1.8, 0, 1.8)]
    n = 13; [B(-1.35 + 2.5 * i / n, -.98, 3.2 * (i + .5) / n, .24, .50, .03, IRON, 'plate') for i in range(n)]; [tube([(-1.5, y, 0), (1.15, y, 3.2)], .03, IRON, n=4) for y in (-.72, -1.24)]; tube([(-1.5, -1.26, .9), (1.0, -1.26, 3.95)], .018, IRON, n=4)
escape(); done('escape', .5)
# ---- signs and show
def sign(name, fn):
    tube([(0, 0, .62), (0, -1.06, .62), (0, -1.12, .70)], .026, IRON, n=5); tube([(0, 0, .12), (0, -.22, .22), (0, -.42, .46), (0, -.62, .60)], .018, IRON, n=4); lathe([(0, 0), (.05, .03), (0, .06)], IRON, 'copper', 7, T(0, -1.12, .70)); [tube([(0, y, .62), (0, y, .46)], .010, IRON, n=3) for y in (-.38, -.86)]
    for y in (0,): box(0, -.62, .12, .05, .74, .64, WHITE, b=.02); [B(0, -.62, .12 + s * .33, .07, .78, .04, GOLD, 'plaster') for s in (-1, 1)]; [B(0, -.62 + s * .38, .12, .07, .04, .66, GOLD, 'plaster') for s in (-1, 1)]
    for s in (-1, 1): put(T(s * .03, -.62, .12, 0, 0, s * math.pi / 2), fn)
    done('sign_' + name, .5)
def disc(x, z, r, c, d=.025, lay='plaster', n=12): lathe([(0, 0), (r, 0), (r * .92, d), (0, d)], c, lay, n, T(x, 0, z, math.pi / 2))
sign('loaf', lambda: (put(Matrix.Diagonal((1.5, 1, 1, 1)), disc, 0, 0, .15, 0xd89a4c, .05), [B(x, -.05, .02, .02, .02, .14, 0x9a6430, ry=.4) for x in (-.1, 0, .1)]))
sign('mug', lambda: (B(-.03, -.03, -.02, .22, .04, .28, GOLD), lathe([(.07, -.015), (.10, 0), (.07, .015), (.07, -.015)], GOLD, 'plaster', 12, T(.13, -.03, -.02, math.pi / 2)), [disc(x, .14, .06, 0xf6efdf, .05) for x in (-.11, -.03, .05)]))
sign('fish', lambda: (put(Matrix.Diagonal((1.7, 1, .8, 1)), disc, -.02, 0, .13, 0xa9c4c8, .05), sheet([[(.16, -.03, .0), (.30, -.03, .14)], [(.17, -.03, -.01), (.30, -.03, -.14)]], 0xa9c4c8, 'plaster', .02), disc(-.14, .03, .02, TAR, .07)))
sign('anvil', lambda: (B(0, -.03, .10, .36, .04, .09, 0xc8ccd0), B(0, -.03, 0, .13, .04, .14, 0xc8ccd0), B(0, -.03, -.11, .26, .04, .07, 0xc8ccd0)))
sign('book', lambda: ([B(s * .12, -.03, 0, .22, .03, .28, 0xf6efdf, rz=s * .12) for s in (-1, 1)], B(0, -.04, 0, .03, .04, .30, RED)))
sign('key', lambda: (lathe([(.05, -.02), (.10, 0), (.05, .02), (.05, -.02)], GOLD, 'plaster', 12, T(-.16, -.03, 0, math.pi / 2)), B(.06, -.03, 0, .32, .03, .04, GOLD), [B(x, -.03, -.05, .04, .03, .09, GOLD) for x in (.14, .20)]))
sign('boot', lambda: (B(-.05, -.03, .05, .14, .04, .30, 0x8a4a2a), B(.03, -.03, -.09, .28, .04, .10, 0x8a4a2a), B(.03, -.03, -.155, .30, .045, .03, TAR), B(-.05, -.03, .19, .17, .05, .05, GOLD)))
sign('bed', lambda: (B(0, -.03, -.04, .42, .04, .08, 0xf6efdf), B(-.20, -.03, .02, .04, .04, .24, GOLD), B(.20, -.03, -.02, .04, .04, .16, GOLD), disc(-.12, .05, .05, 0xf6efdf, .05), put(T(.14, 0, .18), lambda: disc(0, 0, .05, GOLD, .04))))
def clockface():
    lathe([(0, 0), (1.0, 0), (1.0, .03), (0, .03)], 0xf6efdf, 'plaster', 32, T(0, -.13, 0, math.pi / 2)); lathe([(.96, 0), (1.12, 0), (1.12, .12), (1.02, .16), (.96, .10)], BRASS, 'copper', 32, T(0, -.13, 0, math.pi / 2))
    for k in range(12): put(T(0, -.17, 0, 0, k * math.pi / 6), lambda: B(0, 0, .80, .07 if k % 3 == 0 else .04, .02, .20 if k % 3 == 0 else .12, TAR, 'plaster'))
    put(T(0, -.19, 0, 0, -.95), lambda: B(0, 0, .22, .08, .02, .52, TAR, 'plaster')); put(T(0, -.20, 0, 0, .9), lambda: B(0, 0, .34, .05, .02, .78, TAR, 'plaster')); disc_ = lathe([(0, 0), (.08, 0), (.05, .06), (0, .06)], BRASS, 'copper', 12, T(0, -.18, 0, math.pi / 2))
clockface(); done('clockface', .4)
def marquee():
    box(0, -1.0, 0, 6.0, 2.0, .30, 0x8a2f2a, 'plaster', b=.03); [B(0, -2.0, z, 6.1, .05, .06, GOLD, 'plaster') for z in (-.17, .17)]; [B(s * 3.03, -1.0, z, .05, 2.0, .06, GOLD, 'plaster') for s in (-1, 1) for z in (-.17, .17)]; box(0, -1.9, .62, 5.2, .22, .92, 0xf4ead2, 'plaster', b=.02); [B(0, -2.02, .62 + s * .49, 5.4, .10, .08, 0x8a2f2a, 'plaster') for s in (-1, 1)]
    rnd = random.Random(2)
    for z, n in ((.80, 13), (.46, 17)): [B(-2.2 + 4.4 * (i + .5) / n, -2.02, z, .20 if n < 15 else .13, .02, .24 if n < 15 else .17, TAR, 'plaster') for i in range(n) if rnd.random() > .14]
    [lathe([(0, 0), (.055, .03), (0, .06)], 0xffd890, 'glow', 6, T(-2.9 + i * .29, -2.04, 0, math.pi / 2)) for i in range(21)]; [lathe([(0, 0), (.055, .03), (0, .06)], 0xffd890, 'glow', 6, T(-2.7 + i * .6, -.4 - (i % 3) * .6, -.16, math.pi)) for i in range(10)]; [tube([(s * 2.6, 0, 1.9), (s * 2.6, -1.8, .2)], .025, IRON, n=4) for s in (-1, 1)]
marquee(); done('marquee', .5)
def pediment():
    """Eight metres across, for the front of something that thinks well of itself."""
    B(0, -.45, .22, 8.4, .9, .44, STONE, 'stone'); box(0, -.55, .52, 8.8, 1.2, .16, STONE, 'stone', b=.02); [B(-4.0 + i * .5, -.98, .38, .22, .16, .14, STONE, 'stone') for i in range(17)]
    [sheet([[(s * 4.5, y, .58), (0, y, 2.05)] for y in (-1.2, .05)], STONE, 'stone', .16) for s in (-1, 1)]; sheet([[(-4.0, -.80, .60), (0, -.80, .60), (4.0, -.80, .60)], [(-.02, -.80, 1.9), (0, -.80, 1.9), (.02, -.80, 1.9)]], 0xb9ab93, 'stone', .1); lathe([(0, 0), (.42, 0), (.40, .10), (.30, .14), (0, .10)], GOLD, 'plaster', 18, T(0, -.84, 1.12, math.pi / 2)); [put(T(s * .6, -.86, 1.0, 0, s * -.3), lambda: [B(s * i * .22, 0, -.05 * i, .20, .05, .10 + .03 * i, GOLD, 'plaster', ry=s * .3) for i in range(1, 7)]) for s in (-1, 1)]
pediment(); done('pediment', .5)
def flag(): lathe([(.06, 0), (.045, 4.4), (0, 4.4)], 0xe8e0d0, 'planks', 8); lathe([(0, 4.4), (.09, 4.48), (0, 4.58)], GOLD, 'plaster', 8); sheet([[(.05 + i * .2, .10 * math.sin(i * 1.1) * (i / 9), 4.3 - j * .28 - i * .012 * j) for i in range(10)] for j in range(5)], WHITE, 'weave', .012)
flag(); done('flag', .5)
def banner(): tube([(-.5, -.22, 0), (.5, -.22, 0)], .022, IRON, n=5); [tube([(s * .42, 0, 0), (s * .42, -.24, 0)], .016, IRON, n=4) for s in (-1, 1)]; sheet([[(-.42 + i * .14, -.22 - .02 * math.sin(i * 2 + j), -.02 - j * .46 - (.22 * (1 - abs(i - 3) / 3) if j == 4 else 0)) for i in range(7)] for j in range(5)], WHITE, 'weave', .012); lathe([(0, 0), (.20, 0), (.18, .02), (0, .02)], GOLD, 'plaster', 14, T(0, -.24, -.85, math.pi / 2)); [B(0, -.235, z, .72, .012, .05, GOLD, 'plaster') for z in (-.2, -1.5)]
banner(); done('banner', .5)
def trellis():
    [B(x, -.16, 1.45, .03, .03, 2.7, 0xe8e0d0) for x in (-.75, -.25, .25, .75)]; [B(0, -.18, .3 + i * .42, 1.7, .03, .03, 0xe8e0d0) for i in range(7)]; rnd = random.Random(6)
    for i in range(64):
        x, z = rnd.gauss(0, .42), rnd.random() * 2.7 + .1; r = .10 + rnd.random() * .09
        if abs(x) < .95: lathe([(0, -r * .4), (r, 0), (0, r * .5)], (0x4f7a38, 0x62903f, 0x7a9a44)[i % 3], 'grass', 5, T(x, -.24 - rnd.random() * .07, z, rnd.uniform(.5, 1.7), rnd.random()))
        if i % 3 == 0 and abs(x) < .9: lathe([(0, 0), (.055, .03), (.03, .06), (0, .05)], (0xe8607a, 0xf4d9c8, 0xf0b04a)[i % 9 // 3], 'plaster', 6, T(x, -.34, z + .05, math.pi / 2))
trellis(); done('trellis', .4)
