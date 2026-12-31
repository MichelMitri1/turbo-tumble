"""Windfall: things to drive and contraptions to set down. Run inside kit.py. x is the rider's left, front is -y. Pure white takes the copy's paint."""
WHITE, OAK, BRASS, TAR, HIDE, SLATE_ = 0xffffff, 0x9a7146, 0xd9a441, 0x2b2726, 0x8a4a34, 0x59666b
def pw(v, k): return math.copysign(abs(v) ** k, v)
def shell(secs, col, layer='copper', up=False, k=.55, th=.03, n=13, stripe=None):
    """A bent-metal skin through cross-sections (y, half width, low z, high z): an open tub, or with `up` a bonnet."""
    sheet([[(w * pw(math.sin(a), k), y, (z0 + (z1 - z0) * pw(math.cos(a), k)) if up else (z1 - (z1 - z0) * pw(math.cos(a), k))) for a in [-math.pi / 2 + math.pi * i / (n - 1) for i in range(n)]] for y, w, z0, z1 in secs], col, layer, th, stripe)
def rim(secs, r, col, layer='copper'): [tube([(s * w, y, z1) for y, w, z0, z1 in secs], r, col, layer, 6) for s in (-1, 1)]
def guard(x, w, y, z, r, a0, a1, col, tail=0, layer='copper'):
    rows = []
    for i in range(10): a = a0 + (a1 - a0) * i / 9; k = max(0, i - 6) / 3 * tail; rows.append([(x + u * w, y + (r + k * .4) * math.sin(a) + k * .16, z + (r - .035 * abs(u) ** 2) * math.cos(a)) for u in (-1, -.6, 0, .6, 1)])
    sheet(rows, col, layer, .02)
def lamp(x, y, z, r=.15): lathe([(0, .16), (r * .55, .13), (r, .02), (r * 1.06, 0), (r * .92, -.01)], BRASS, 'copper', 14, T(x, y, z, math.pi / 2)); lathe([(0, -.03), (r * .6, -.02), (r * .92, 0)], 0xffe2ae, 'glow', 14, T(x, y, z, math.pi / 2))
def cushion(x, y, z, w, d, col=HIDE, back=.42, tilt=-.16): box(x, y, z, w, d, .14, col, 'plaster', b=.05); [box(x - w / 2 + w * (i + .5) / 4, y + d / 2 + .04 - tilt * .16, z + .06 + back / 2, w / 4 - .008, .11, back, col, 'plaster', b=.04, rx=tilt) for i in range(4)]
def disc(r, w, spokes, rimc, hub, tyre=TAR, wire=False):
    q = T(0, 0, 0, 0, math.pi / 2); t = r * (.20 if not wire else .15)
    lathe([(r - t, -w * .8), (r - t * .35, -w), (r - .01, -w * .72), (r, -w * .25), (r, w * .25), (r - .01, w * .72), (r - t * .35, w), (r - t, w * .8), (r - t, -w * .8)], tyre, 'plaster', 24, q); lathe([(r - t - .045, -w * .7), (r - t + .01, -w * .75), (r - t + .01, w * .75), (r - t - .045, w * .7), (r - t - .045, -w * .7)], rimc, 'copper', 24, q)
    if wire: [tube([(s * w * .8, 0, 0), (s * w * .2, (r - t - .02) * math.cos(a), (r - t - .02) * math.sin(a))], .006, BRASS, n=3) for s in (-1, 1) for a in [(i + (.5 if s > 0 else 0)) * math.pi / 8 for i in range(16)]]
    else: [put(T(0, 0, 0, a), lambda: box(0, 0, (r - t) / 2 + .03, w * .75, r * .13, r - t - .06, rimc, 'planks', b=.012, taper=.8)) for a in [i * 2 * math.pi / spokes for i in range(spokes)]]
    lathe([(0, -w * 1.5), (r * .13, -w * 1.45), (r * .24, -w * .9), (r * .24, w * .9), (r * .13, w * 1.45), (0, w * 1.5)], hub, 'copper', 12, q)
disc(.44, .085, 10, CREAM, BRASS); done('wheelr', .4); disc(.52, .12, 8, 0xb5452f, BRASS); done('wheeld', .4); disc(.36, .055, 0, BRASS, BRASS, wire=True); done('wheelm', .4)
lathe([(.175, -.012), (.190, -.016), (.203, 0), (.190, .016), (.175, .012), (.175, -.012)], DARK, 'planks', 20); [tube([(0, 0, -.03), (.18 * math.cos(a), .18 * math.sin(a), 0)], .010, BRASS, n=4) for a in (.5, 2.64, 4.71)]; lathe([(0, .012), (.03, .008), (.035, -.03), (0, -.035)], BRASS, 'copper', 10); done('steerwheel')
def rattler():
    """An open steam tourer with a boat tail."""
    tub = [(-.74, .60, .50, .98), (-.55, .74, .44, 1.02), (0, .80, .42, .98), (.55, .80, .42, .98), (1.1, .80, .42, 1.04), (1.55, .72, .46, 1.06), (1.85, .50, .54, 1.02), (2.03, .16, .68, .94)]
    shell(tub, WHITE, k=.42); rim(tub, .030, OAK, 'planks'); box(0, .35, .44, 1.42, 2.1, .05, OAK)
    hood = [(-.70, .62, .50, 1.08), (-1.1, .50, .50, 1.05), (-1.5, .42, .50, 1.00), (-1.80, .40, .50, .98)]; shell(hood, WHITE, up=True, k=.5); [tube([(s * .47, -1.0 - i * .11, .66), (s * .455, -1.0 - i * .11, .88)], .014, TAR, n=4) for i in range(6) for s in (-1, 1)]; tube([(0, -.72, 1.09), (0, -1.80, .995)], .016, BRASS, n=5)
    # Brass radiator, lamps and bumper.
    box(0, -1.84, .76, .84, .10, .56, BRASS, 'copper', b=.05); box(0, -1.895, .75, .68, .03, .42, TAR, 'copper', b=.01); [box(-.28 + i * .08, -1.915, .75, .012, .02, .42, BRASS, 'copper', b=0) for i in range(8)]; lathe([(.045, 0), (.05, .03), (.02, .06), (.035, .10), (0, .13)], BRASS, 'copper', 8, T(0, -1.84, 1.03)); [lamp(s * .55, -1.80, .90) for s in (-1, 1)]; [tube([(s * .55, -1.72, .78), (s * .40, -1.66, .62)], .018, IRON, n=5) for s in (-1, 1)]
    tube([(-.80, -1.94, .46), (-.4, -2.02, .46), (.4, -2.02, .46), (.80, -1.94, .46)], .035, BRASS); [tube([(s * .34, -2.0, .46), (s * .34, -1.5, .46)], .028, IRON, n=5) for s in (-1, 1)]
    # Underneath: frame, axles, springs.
    [box(s * .36, 0, .40, .08, 3.6, .12, IRON, 'copper', b=.02) for s in (-1, 1)]; [tube([(-.80, y, .44), (.80, y, .44)], .035, IRON) for y in (-1.42, 1.32)]; [[box(s * .56, y, .50 - i * .028, .06, .86 - i * .16, .022, IRON, 'copper', b=0) for i in range(4)] for s in (-1, 1) for y in (-1.42, 1.32)]
    [guard(s * .86, .15, -1.42, .44, .55, -1.35, 1.45, WHITE, 1.0) for s in (-1, 1)]; [guard(s * .86, .15, 1.32, .44, .56, -1.5, 1.7, WHITE, .3) for s in (-1, 1)]; [box(s * .86, -.10, .36, .26, 1.75, .045, OAK, b=.01) for s in (-1, 1)]; [box(s * .86, -.10, .385, .20, 1.6, .02, TAR, 'copper', b=0) for s in (-1, 1)]
    cushion(-.38, .18, .72, .62, .52); cushion(.38, .18, .72, .62, .52); cushion(0, 1.12, .78, 1.30, .54, back=.40)
    # Dash, screen, lever, funnel, spare.
    box(0, -.62, .94, 1.34, .06, .24, OAK, b=.02); [lathe([(0, .02), (.045, .02), (.055, 0)], BRASS, 'copper', 10, T(x, -.58, .96, -math.pi / 2)) for x in (-.14, 0, .14)]; tube([(.42, -.60, .90), (.42, -.28, 1.05)], .016, IRON, n=5)
    tube([(-.66, -.62, 1.0), (-.64, -.56, 1.38), (.64, -.56, 1.38), (.66, -.62, 1.0)], .020, BRASS, n=5); box(0, -.585, 1.20, 1.24, .012, .33, 0x27313a, 'glass', b=0, rx=-.16); tube([(-.06, -.25, .46), (-.06, -.16, .86)], .014, IRON, n=4); lathe([(0, .03), (.03, 0), (0, -.03)], BRASS, 'copper', 8, T(-.06, -.16, .88))
    tube([(-.46, -.95, .70), (-.66, -.80, .74), (-.86, -.4, .50), (-.88, .9, .42), (-.84, 1.95, .44)], .045, COP); lathe([(.045, 0), (.06, .02), (.06, .22), (.08, .24), (.05, .24)], COP, 'copper', 10, T(.30, -.92, 1.03))
    put(T(0, 1.98, .92, -.25), lambda: (lathe([(.20, -.07), (.33, -.08), (.36, 0), (.33, .08), (.20, .07)], TAR, 'plaster', 20, T(0, .10, 0, math.pi / 2)), lathe([(0, -.09), (.08, -.08), (.20, -.03)], BRASS, 'copper', 12, T(0, .10, 0, math.pi / 2)))); [box(s * .62, 1.94, .62, .10, .04, .10, 0xd2452f, 'glow', b=.02) for s in (-1, 1)]
rattler(); done('rattler', .22)
def dray():
    """A steam lorry: upright boiler in front, a bench, and a staked bed behind."""
    [box(s * .48, 0, .60, .12, 5.4, .16, IRON, 'copper', b=.02) for s in (-1, 1)]; [tube([(-.92, y, .52), (.92, y, .52)], .05, IRON) for y in (-1.85, 1.6)]; [[box(s * .66, y, .60 - i * .034, .08, 1.1 - i * .2, .028, IRON, 'copper', b=0) for i in range(4)] for s in (-1, 1) for y in (-1.85, 1.6)]
    nose = [(-1.42, .78, .66, 1.52), (-1.9, .74, .66, 1.50), (-2.4, .68, .66, 1.44), (-2.62, .60, .70, 1.34)]; shell(nose, WHITE, up=True, k=.4, th=.04); box(0, -2.63, 1.0, 1.18, .08, .62, WHITE, 'copper', b=.03); [box(0, -2.69, .78 + i * .09, .92, .05, .045, BRASS, 'copper', b=.01) for i in range(6)]
    [tube([(-.75 + .02, y, .72), (-.73, y, 1.18), (-.55, y, 1.47), (0, y, 1.52), (.55, y, 1.47), (.73, y, 1.18), (.73, y, .72)], .022, BRASS, n=5) for y in (-1.60, -2.05)]; lathe([(.12, 0), (.11, .1), (.10, .85), (.16, .92), (.17, 1.02), (.12, 1.02)], IRON, 'copper', 14, T(-.42, -2.0, 1.42)); lathe([(.09, 0), (.10, .05), (.05, .10), (.06, .16), (0, .20)], BRASS, 'copper', 10, T(.30, -2.1, 1.48)); [lamp(s * .72, -2.66, 1.28, .17) for s in (-1, 1)]
    box(0, -2.80, .62, 2.0, .10, .20, 0xb5452f, 'planks', b=.02); [box(s * .55, -2.74, .62, .14, .16, .24, IRON, 'copper', b=.02) for s in (-1, 1)]
    # Cab: a bench between two curved cheeks, brass rail, bulkhead.
    cab = [(-1.42, .86, .78, 1.34), (-1.0, .96, .76, 1.22), (-.5, .98, .76, 1.30), (-.28, .98, .76, 1.62)]; shell(cab, WHITE, k=.32, th=.04); rim(cab, .028, BRASS); box(0, -.24, 1.36, 1.96, .07, 1.06, WHITE, 'boards', b=.02); box(0, -.24, 1.92, 2.02, .10, .08, OAK); box(0, -.85, .80, 1.84, 1.2, .06, OAK); cushion(-.46, -.62, 1.14, .82, .50, 0x6d5136); cushion(.46, -.62, 1.14, .82, .50, 0x6d5136); box(0, -.62, .96, 1.8, .52, .28, DARK, b=.02)
    tube([(-.84, -1.42, 1.34), (-.82, -1.36, 1.86), (.82, -1.36, 1.86), (.84, -1.42, 1.34)], .022, BRASS, n=5); box(0, -1.39, 1.62, 1.6, .012, .44, 0x27313a, 'glass', b=0, rx=-.08); box(0, -1.36, 1.38, 1.62, .08, .22, OAK, b=.02); tube([(.46, -1.36, 1.2), (.46, -1.06, 1.46)], .02, IRON, n=5)
    # Bed: planks, stakes and rails, two crates for seats, a rolled tarpaulin.
    [box(-.82 + i * .205, 1.28, .84, .19, 3.0, .06, (OAK, WOOD)[i % 2], b=.006) for i in range(9)]; [box(s * 1.0, -.10 + i * .69, 1.10, .06, .09, .56, DARK, b=.01) for s in (-1, 1) for i in range(5)]; [box(s * 1.03, 1.28, z, .035, 3.0, .15, WHITE, 'planks', b=.01) for s in (-1, 1) for z in (.99, 1.22)]; [box(0, 2.78, z, 1.98, .035, .15, WHITE, 'planks', b=.01) for z in (.99, 1.22)]
    [(box(x, y + .22, 1.05, .56, .50, .34, WOOD, b=.02), box(x, y + .22, 1.24, .50, .44, .07, HIDE, 'plaster', b=.03)) for x, y in ((.5, .95), (-.5, 1.75))]; lathe([(0, -.8), (.12, -.78), (.13, 0), (.12, .78), (0, .8)], 0xb7a27a, 'plaster', 10, T(.55, 2.55, 1.0, 0, math.pi / 2) @ T(0, 0, .0)); lathe([(.20, 0), (.24, .2), (.24, .4), (.20, .58), (0, .58)], OAK, 'planks', 12, T(.66, .20, .87)); [box(s * .84, 2.80, .72, .12, .05, .12, 0xd2452f, 'glow', b=.02) for s in (-1, 1)]
    [guard(s * .98, .16, -1.85, .52, .64, -1.3, 1.2, WHITE, .8) for s in (-1, 1)]; [box(s * .98, -.95, .50, .30, .60, .05, OAK, b=.01) for s in (-1, 1)]; [box(s * .74, .35, .52, .34, .7, .36, IRON, 'copper', b=.04) for s in (-1, 1)]
dray(); done('dray', .22)
def midge():
    """A cyclecar for two, one behind the other."""
    tub = [(-1.40, .10, .52, .66), (-1.15, .27, .42, .76), (-.75, .36, .36, .80), (-.35, .41, .33, .80), (.15, .42, .32, .78), (.70, .41, .34, .80), (1.10, .34, .40, .82), (1.36, .20, .50, .80), (1.48, .03, .60, .72)]
    shell(tub[2:], WHITE, k=.5); rim(tub[3:], .026, OAK, 'planks'); shell([(y, w, z0 + .0, z1 + .10 * (1 if y > -1.2 else .5)) for y, w, z0, z1 in tub[:4]], WHITE, up=True, k=.62); shell(tub[:3], WHITE, k=.62)
    [sheet([[(x + u * .025, y, z1 + (.10 if y > -1.2 else .05) - abs(x) * .10 + .016) for u in (-1, 1)] for y, w, z0, z1 in tub[:4]], CREAM, 'plaster', .012) for x in (-.055, .055)]; lamp(0, -1.40, .70, .13); tube([(-.40, -1.30, .52), (0, -1.46, .50), (.40, -1.30, .52)], .022, BRASS)
    [tube([(-.60, y, .36), (.60, y, .36)], .026, IRON) for y in (-1.02, .98)]; [tube([(s * .30, y + .24, .46), (s * .54, y, .37), (s * .30, y - .24, .46)], .018, IRON, n=5) for s in (-1, 1) for y in (-1.02, .98)]; [guard(s * .62, .085, y, .36, .44, -1.0, 1.35, WHITE, .5) for s in (-1, 1) for y in (-1.02, .98)]; [tube([(s * .36, y, .60), (s * .62, y, .80)], .012, IRON, n=4) for s in (-1, 1) for y in (-1.02, .98)]
    cushion(0, .22, .56, .60, .42, back=.36); cushion(0, .98, .62, .50, .34, back=.30); tube([(-.30, -.36, .84), (-.22, -.32, 1.06), (.22, -.32, 1.06), (.30, -.36, .84)], .014, BRASS, n=5); box(0, -.335, .96, .46, .008, .18, 0x27313a, 'glass', b=0, rx=-.12); tube([(0, -.42, .74), (0, -.20, .88)], .014, IRON, n=5)
    # Two copper cylinders out in the breeze, pipes sweeping back.
    for s in (-1, 1): put(T(s * .40, -.62, .60, 0, s * 1.1), lambda: (lathe([(.07, 0), (.07, .22), (.05, .26), (0, .27)], COP, 'copper', 10), [lathe([(.07, .04 + i * .035), (.10, .045 + i * .035), (.07, .055 + i * .035)], COP, 'copper', 10) for i in range(5)])); tube([(s * .56, -.60, .66), (s * .58, -.30, .46), (s * .50, .5, .36), (s * .48, 1.5, .44)], .030, COP)
    box(0, 1.36, .60, .20, .05, .08, 0xd2452f, 'glow', b=.02); tube([(.22, 1.05, .8), (.23, 1.10, 1.5)], .008, IRON, n=3); sheet([[(.23, 1.10 + .30 * i / 4, 1.5 - .16 * j + .02 * math.sin(i * 1.7) - .02 * i) for i in range(5)] for j in (0, 1)], RED, 'plaster', .008)
midge(); done('midge', .25)
# ---- contraptions
def frame(col, r=.84, h=.07): box(0, 0, h / 2, r * 2, r * 2, h, col, 'copper', b=.03); [box(s * (r - .07), 0, h + .015, .14, r * 2, .04, OAK, b=.01) for s in (-1, 1)]; [box(0, s * (r - .07), h + .015, r * 2 - .28, .14, .04, OAK, b=.01) for s in (-1, 1)]; [lathe([(.05, 0), (.045, .025), (0, .035)], BRASS, 'copper', 8, T(x * (r - .07), y * (r - .07), h + .035)) for x in (-1, 1) for y in (-1, 1)]
def thorn(x, y, h, lean, a, r=.045): tube([(x, y, 0), (x + math.cos(a) * lean * .3, y + math.sin(a) * lean * .3, h * .45), (x + math.cos(a) * lean, y + math.sin(a) * lean, h)], [r, r * .7, .003], 0x54663a, 'copper', 6)
frame(IRON); [lathe([(.075, .072), (.10, .078), (.10, .086), (.075, .088)], BRASS, 'copper', 10, T(-.48 + i * .32, -.48 + j * .32)) for i in range(4) for j in range(4)]; lathe([(.66, .070), (.69, .085), (.66, .092), (.63, .085), (.66, .070)], RED, 'plaster', 28); done('bramble', .4)
g = __import__('random').Random(6); [thorn(-.48 + i * .32, -.48 + j * .32, .86 + g.random() * .34, .10 + g.random() * .12, g.random() * 6.28) for i in range(4) for j in range(4)]; [tube([(-.48 + i * .32, -.48 + j * .32, .3 + .1 * k), (-.48 + i * .32 + .09 * math.cos(k * 2.3 + i), -.48 + j * .32 + .09 * math.sin(k * 2.3 + i), .36 + .1 * k)], [.018, .002], 0x6d7f49, 'copper', 4) for i in range(4) for j in range(4) for k in range(4)]; done('thorns', .4)
frame(COP); lathe([(.70, .07), (.74, .10), (.70, .14), (.62, .14), (.60, .06)], BRASS, 'copper', 28); lathe([(0, .076), (.62, .076)], 0x1d2a2c, 'plaster', 24); [tube([(-math.sqrt(.36 - y * y), y, .135), (math.sqrt(.36 - y * y), y, .135)], .014, IRON, n=4) for y in (-.42, -.21, 0, .21, .42)]; [box(.0 + .77 * math.cos(a), .77 * math.sin(a), .125, .10, .10, .03, TEAL, 'plaster', b=.01, rz=a) for a in [i * math.pi / 2 + math.pi / 4 for i in range(4)]]; done('gust', .5)
rotor(.56, .20, 6, TEAL) if False else [put(T(0, 0, .10, 0, 0, a) @ T(.30, 0, 0, .5), lambda: box(0, 0, 0, .50, .22, .015, TEAL, 'copper', b=.005, taper=1)) for a in [i * math.pi / 3 for i in range(6)]]; lathe([(.09, .06), (.09, .14), (0, .16)], BRASS, 'copper', 10); done('gustfan', .6)
frame(0x7a4a32, .82); lathe([(.30, .07), (.34, .09), (.30, .11)], BRASS, 'copper', 18); done('spring', .5)
tube([(.24 * math.cos(i * .55), .24 * math.sin(i * .55), .02 + i * .0128) for i in range(70)], .022, 0x9aa2a4, 'copper', 5); done('coil', .5)
[box(-.64 + i * .32, 0, .0, .30, 1.42, .055, (RED, CREAM)[i % 2], b=.012) for i in range(5)]; [box(0, s * .52, -.045, 1.5, .10, .05, OAK) for s in (-1, 1)]; lathe([(0, .036), (.20, .036), (.24, .03)], BRASS, 'copper', 18); done('springtop', .5)
[tube([(.34 * math.cos(a), .34 * math.sin(a), 0), (.20 * math.cos(a), .20 * math.sin(a), .30), (.30 * math.cos(a), .30 * math.sin(a), .55)], .028, IRON, n=6) for a in [i * 2.094 + .5 for i in range(3)]]; lathe([(0, .34), (.20, .36), (.34, .48), (.39, .62), (.42, .63), (.38, .64), (.30, .54)], IRON, 'copper', 16); lathe([(.36, .54), (.40, .56), (.37, .58)], BRASS, 'copper', 16)
g = __import__('random').Random(3); [box(.24 * math.cos(i * 2.4) * (i / 14) ** .5, .24 * math.sin(i * 2.4) * (i / 14) ** .5, .55 + g.random() * .05, .10, .10, .09, (0xff8a3a, 0xffb45a, 0x4a2a20)[i % 3], ('glow', 'glow', 'rock')[i % 3], b=.02, rx=g.random(), rz=g.random() * 3) for i in range(15)]; [tube([(-.16, y, .56), (.18, -y, .70)], .035, 0x6b4a30, 'bark', 6) for y in (-.12, .14)]; done('brazier', .5)
# ---- the island's own vents
def blowhole():
    g = __import__('random').Random(12)
    for i in range(14): a = i * 2 * math.pi / 14; box(1.02 * math.cos(a), 1.02 * math.sin(a), .10, .30, .44, .34 + g.random() * .06, (STONE, 0xb8ab93, 0xa79a84)[i % 3], 'stone', b=.045, rz=a + g.random() * .06)
    lathe([(0, .02), (.88, .03)], 0x14191a, 'plaster', 24); [tube([(-math.sqrt(.76 - y * y), y, .16), (math.sqrt(.76 - y * y), y, .16)], .022, 0x5f7a70, 'copper', 5) for y in (-.6, -.3, 0, .3, .6)]; [tube([(x, -math.sqrt(.76 - x * x), .15), (x, math.sqrt(.76 - x * x), .15)], .016, 0x5f7a70, 'copper', 5) for x in (-.45, 0, .45)]
    for i in range(4): a = i * math.pi / 2 + .4; box(1.55 * math.cos(a), 1.55 * math.sin(a), .34, .20, .20, .9, 0xa79a84, 'stone', b=.04, taper=.7); tube([(1.55 * math.cos(a), 1.55 * math.sin(a), .75), (1.55 * math.cos(a), 1.55 * math.sin(a), 1.9)], .02, OAK, 'planks', 5)
blowhole(); done('blowhole', .4)
sheet([[(0, .55 * i / 7, .11 - .22 * j) for i in range(8)] for j in (0, .5, 1)], WHITE, 'plaster', .006); done('ribbon')
# ---- in the hand
sheet([[(-.19 + .38 * i / 8, -.13 + .26 * j, .012 * math.sin(i * 1.1) + .05 * (abs(i - 4) / 4) ** 3) for i in range(9)] for j in (0, .5, 1)], 0x2c5f86, 'paper', .004); [tube([(s * .19, -.14, .045), (s * .19, .14, .045)], .016, 0xe9e2cf, 'plaster', 8) for s in (-1, 1)]; [box(x, y, .016, w, d, .003, 0xe9f2f4, 'plaster', b=0) for x, y, w, d in ((0, .06, .22, .006), (0, -.06, .22, .006), (-.11, 0, .006, .12), (.11, 0, .006, .12), (0, 0, .006, .12))]; done('blueprint')
tube([(0, 0, -.14), (0, 0, .24)], [.015, .013], OAK, 'planks', 8); box(0, 0, .26, .065, .15, .075, 0x9aa2a4, 'copper', b=.012); [lathe([(.040, 0), (.044, .012), (.040, .024)], BRASS, 'copper', 10, T(0, s * .075, .26, -s * math.pi / 2)) for s in (-1, 1)]; done('mallet')
box(0, 0, 0, .030, .060, .150, 0x3a3f42, 'copper', b=.008); box(0, .0, .078, .024, .046, .012, BRASS, 'copper', b=.003); done('magazine')
lathe([(0, 0), (.011, 0), (.012, .004), (.010, .008), (.010, .036), (0, .036)], 0xe0a94e, 'steel', 7); done('casing'); lathe([(0, 0), (.014, 0), (.014, .012), (0, .012)], 0xe0a94e, 'steel', 8); lathe([(.0125, .012), (.0125, .055), (0, .056)], RED, 'plaster', 8); done('shell')
