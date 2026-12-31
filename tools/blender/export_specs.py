"""Real cars → physics: python3 tools/blender/export_specs.py → client/src/crumple/sim/realcars.ts

The tables in tools/blender/real hold each car's published figures and measured outline. This turns
them into the specs the simulation drives, so a car's model and its physics always agree. Mass,
power, torque, gears, drive, size and top speed are the real ones; springs, dampers, brakes and
crumple strength follow from the mass and the kind of car, on the pattern of the original seven.
"""
import math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np  # noqa: E402
from meshkit import curve, smooth  # noqa: E402
from real import REAL, load  # noqa: E402

# id: (maker, menu group, handling kind, engine sound, one line for the menu). In menu order.
CARS = {
  'sf90': ('Ferrari', 'super', 'super', 'v8flat', 'A twin-turbo V8 and three electric motors. All four wheels pull it out of corners.'),
  '296': ('Ferrari', 'super', 'super', 'v6turbo', 'A 120-degree hybrid V6 behind the seats. Short, light on its feet and very fast.'),
  '458': ('Ferrari', 'super', 'super', 'v8flat', 'The last naturally aspirated mid-engined V8 from Maranello. Revs to 9,000.'),
  'revuelto': ('Lamborghini', 'super', 'super', 'v12', 'A V12 with three electric motors. Over a thousand horsepower and four driven wheels.'),
  'aventador': ('Lamborghini', 'super', 'super', 'v12', 'Wide, low and loud: a 6.5-litre V12 with four-wheel drive.'),
  'huracan': ('Lamborghini', 'super', 'super', 'v10', 'The screaming V10 one. Four-wheel drive keeps it friendlier than it sounds.'),
  '720s': ('McLaren', 'super', 'super', 'v8flat', 'Light carbon tub, twin-turbo V8, rear-wheel drive. Quicker than it looks.'),
  'mc20': ('Maserati', 'super', 'super', 'v6turbo', 'A clean-lined carbon supercar with a twin-turbo V6 in the middle.'),
  'r8': ('Audi', 'super', 'super', 'v10', 'A V10 and quattro. The easy supercar, until it lets go.'),
  'fordgt': ('Ford', 'super', 'super', 'v6turbo', 'A racing car with number plates. Twin-turbo V6 under flying buttresses.'),
  'c8': ('Chevrolet', 'super', 'super', 'v8gt', 'The first mid-engined Corvette, with an old-school V8 behind you.'),
  'lfa': ('Lexus', 'super', 'super', 'v10', 'A front-mid V10 that revs to 9,000 faster than a needle can follow.'),
  'chiron': ('Bugatti', 'hyper', 'hyper', 'w16', 'Sixteen cylinders, four turbos, 1,500 hp. Heavy, and it does not care.'),
  'veyron': ('Bugatti', 'hyper', 'hyper', 'w16', 'The car that made a thousand horsepower normal.'),
  'jesko': ('Koenigsegg', 'hyper', 'hyper', 'v8flat', '1,600 hp through the rear wheels only. Be gentle.'),
  'huayra': ('Pagani', 'hyper', 'hyper', 'v12', 'A twin-turbo V12 in hand-laid carbon. Huge torque, little weight.'),
  'valkyrie': ('Aston Martin', 'hyper', 'track', 'v12', 'A V12 that revs past 11,000, in something close to a Le Mans car.'),
  'amgone': ('Mercedes-AMG', 'hyper', 'track', 'v6turbo', 'A Formula 1 hybrid V6 made road legal. It revs to 11,000.'),
  'nevera': ('Rimac', 'hyper', 'hyper', 'electric', 'One motor per wheel and 1,914 hp. Silent, instant and slightly absurd.'),
  '918': ('Porsche', 'hyper', 'hyper', 'v8flat', 'A racing V8 with electric help on both axles. Grips like glue.'),
  'p1': ('McLaren', 'hyper', 'hyper', 'v8flat', 'Hybrid V8, 916 hp, rear-wheel drive. The most serious of its generation.'),
  'laferrari': ('Ferrari', 'hyper', 'hyper', 'v12', 'A 9,250 rpm V12 with an electric shove. Respect the throttle.'),
  'senna': ('McLaren', 'hyper', 'track', 'v8flat', 'Built around lap times: 1,375 kg, 800 hp and a wing like a table.'),
  'gt3rs': ('Porsche', 'sport', 'track', 'flat6', 'A flat-six that revs to 9,000, hung out behind the rear wheels.'),
  'amggt': ('Mercedes-AMG', 'sport', 'track', 'v8flat', 'The Black Series: long bonnet, flat-plane V8, two-storey wing.'),
  '812': ('Ferrari', 'sport', 'super', 'v12', 'A front-mounted V12 with 800 hp and the tail wide open to suggestion.'),
  'vantage': ('Aston Martin', 'sport', 'sport', 'v8bi', 'Short, muscular and tail-happy, with a twin-turbo V8.'),
  'm4': ('BMW', 'sport', 'sport', 'i6turbo', 'Twin-turbo straight six, rear-wheel drive and those nostrils.'),
  'i8': ('BMW', 'sport', 'sport', 'i6turbo', 'A plug-in hybrid with a carbon shell and butterfly doors.'),
  'r35': ('Nissan', 'sport', 'sport', 'v6turbo', 'Heavy, clever and brutally quick off the line.'),
  'supra90': ('Toyota', 'sport', 'sport', 'i6turbo', 'Short wheelbase, straight six, rear-wheel drive. Eager to turn.'),
  'gt500': ('Ford', 'sport', 'sport', 'v8super', 'A supercharged V8 with 760 hp in a Mustang. Loud everywhere.'),
  'challenger': ('Dodge', 'sport', 'muscle', 'v8super', 'Two tonnes of supercharged muscle. Goes straight best.'),
  'taycan': ('Porsche', 'roomy', 'saloon', 'electric', 'Four doors, two motors and a very low centre of gravity.'),
  'models': ('Tesla', 'roomy', 'saloon', 'electric', 'The Plaid: three motors, 1,020 hp, and room for the family.'),
  'rs6': ('Audi', 'roomy', 'saloon', 'v8bi', 'An estate car with 600 hp and quattro. Fits a dog.'),
  'urus': ('Lamborghini', 'roomy', 'suv', 'v8bi', 'A super SUV: tall, heavy and far quicker than it should be.'),
  'g63': ('Mercedes-AMG', 'roomy', 'box', 'v8bi', 'A brick with 585 hp. Corners like one too.'),
  'raptor': ('Ford', 'roomy', 'truck', 'v6turbo', 'A desert-racing pickup with long-travel springs. Aim it at the dunes.'),
  'cybertruck': ('Tesla', 'roomy', 'truck', 'electric', 'Three tonnes of folded steel with sports-car acceleration.'),
  'f40': ('Ferrari', 'icon', 'icon', 'v8flat', 'No assists, big turbos, 1,370 kg. The poster car of 1987.'),
  'enzo': ('Ferrari', 'icon', 'super', 'v12', 'Formula 1 nose, 6-litre V12, and nowhere to put a bag.'),
  'countach': ('Lamborghini', 'icon', 'icon', 'v12', 'The wedge that defined the word supercar. V12, 1985.'),
  'mclarenf1': ('McLaren', 'icon', 'icon', 'v12', 'Three seats, a 6.1-litre V12 and 1,138 kg. The driver sits in the middle.'),
  'r34': ('Nissan', 'icon', 'sport', 'i6turbo', 'The Skyline. Twin-turbo straight six and four-wheel drive.'),
  'supra': ('Toyota', 'icon', 'sport', 'i6turbo', 'The 2JZ and the big hoop wing. Endlessly tunable, already quick.'),
}

# Spring rate and damping per kg on the wheel, travel, roll bars per kg, brakes per kg, steering lock,
# grip, turn-in bite, drag area, yaw inertia, poise, first-gear speed (km/h).
KIND = {
  'track':  dict(k=(225, 215), d=(1.0, .98), travel=.085, arb=(20, 11.5), brake=2.2, lock=31, grip=1.22, bite=2.62, cdA=.74, yaw=.92, poise=1.15, v1=88),
  'hyper':  dict(k=(200, 195), d=(.97, .97), travel=.09, arb=(18.5, 10.5), brake=2.1, lock=31, grip=1.18, bite=2.6, cdA=.7, yaw=.93, poise=1.15, v1=92),
  'super':  dict(k=(200, 195), d=(.97, .97), travel=.095, arb=(18.5, 10.5), brake=2.05, lock=31, grip=1.16, bite=2.6, cdA=.67, yaw=.93, poise=1.15, v1=82),
  'icon':   dict(k=(185, 185), d=(.92, .92), travel=.1, arb=(17, 10), brake=1.9, lock=31, grip=1.1, bite=2.55, cdA=.66, yaw=.94, poise=1.15, v1=88),
  'sport':  dict(k=(160, 190), d=(.87, .92), travel=.11, arb=(16.2, 9), brake=1.85, lock=33, grip=1.11, bite=2.58, cdA=.68, yaw=.96, poise=1.2, v1=72),
  'muscle': dict(k=(140, 165), d=(.84, .88), travel=.12, arb=(14.5, 7.5), brake=1.65, lock=33, grip=1.05, bite=2.5, cdA=.78, yaw=.99, poise=1.15, v1=72),
  'saloon': dict(k=(140, 160), d=(.86, .9), travel=.115, arb=(14.5, 8), brake=1.75, lock=34, grip=1.09, bite=2.52, cdA=.68, yaw=.99, poise=1.15, v1=68),
  'suv':    dict(k=(125, 145), d=(.86, .9), travel=.14, arb=(15, 8.5), brake=1.65, lock=34, grip=1.07, bite=2.45, cdA=.95, yaw=1.02, poise=1.1, v1=64),
  'box':    dict(k=(140, 165), d=(.9, .94), travel=.14, arb=(17, 9.5), brake=1.45, lock=34, grip=.92, bite=2.35, cdA=1.3, yaw=1.04, poise=1.05, v1=60),
  'truck':  dict(k=(118, 138), d=(.84, .88), travel=.18, arb=(13.5, 6.5), brake=1.45, lock=34, grip=1.01, bite=2.36, cdA=1.15, yaw=1.05, poise=1.0, v1=60),
}
IDLE = {'v12': 900, 'w16': 750, 'v8flat': 900, 'v8gt': 800, 'v8bi': 750, 'v8super': 750, 'v10': 950, 'v6turbo': 800, 'flat6': 900, 'i6turbo': 800, 'electric': 500}
HP = 745.7
DRIVELINE = .96
RAIL = .13  # rise of the crash rails from the suspension mounts to the bumper
FLOOR = .118  # the lattice floor stays this far off the road, or squat and bumps drag it


def torque_at(e, rpm):
    """The same curve as torqueAt() in client/src/crumple/sim/specs.ts."""
    if e.get('power'):
        return min(e['torque'], e['power'] / max(1, rpm * math.pi / 30))
    x = rpm / e['peakRpm']
    if x < 1:
        k = .5 + .5 * math.sin(math.pi / 2 * max(0, (rpm - e['idle'] * .5) / (e['peakRpm'] - e['idle'] * .5)))
    else:
        k = 1 - .32 * ((rpm - e['peakRpm']) / (e['redline'] - e['peakRpm'])) ** 2
    return e['torque'] * max(.2, k)


def best_power(e):
    return max(torque_at(e, r) * r * math.pi / 30 for r in range(1000, int(e['redline']) + 1, 50)) / HP


def engine(g, sound):
    e = dict(torque=g['nm'], peakRpm=0, redline=g['rpm'], idle=IDLE[sound], inertia=round(.12 + g['nm'] * .00008, 3), sound=sound)
    if sound == 'electric':
        return {**e, 'peakRpm': 3000, 'inertia': .03, 'power': round(g['hp'] * HP)}
    # Real peak power with torque as near the real figure as this curve allows.
    best = None
    for q in range(38, 91):
        t = {**e, 'peakRpm': round(g['rpm'] * q / 100 / 50) * 50}
        t['torque'] = round(g['nm'] * g['hp'] / best_power(t))
        miss = abs(t['torque'] / g['nm'] - 1)
        if best is None or miss < best[0] - 1e-6:
            best = (miss, t)
    return best[1]


def spec(cid):
    g, s = REAL[cid]
    make, group, kind, sound, blurb = CARS[cid]
    K = KIND[kind]
    R, m = g['R'], g['kg']
    ax = round(g['wb'] / 2000, 3)
    e = engine(g, sound)
    # Gears: first runs out at v1, top a little past the real top speed, steps closing up on the way.
    w = e['redline'] * math.pi / 30
    n = g['gears']
    vt = g['vmax'] * (1.03 if sound == 'electric' else 1.06)
    v1 = vt if n == 1 else 150 if sound == 'electric' else K['v1']
    ratio = [w * R / (v / 3.6) for v in (v1 * (vt / v1) ** (((i / (n - 1)) if n > 1 else 0) ** .88) for i in range(n))]
    final = 3.5
    # Drag: the kind's figure, unless the real top speed proves there must be less.
    V = g['vmax'] / 3.6
    cda = min(K['cdA'], .78 * best_power(e) * HP * DRIVELINE / (.6 * V ** 3))
    front = g['front']
    load = (m * front / 2, m * (1 - front) / 2)
    k = [round(c * q, -3) for c, q in zip(K['k'], load)]
    c0, c1, c2, c3 = s['cab']
    T, belt = curve(s['T']), s['belt']
    by, bx = curve([(p[0], p[1]) for p in belt]), curve([(p[0], p[2]) for p in belt])
    zm = np.array([(c1 + c2) / 2])
    tum = s['tumble'] if not isinstance(s['tumble'], list) else float(curve(s['tumble'])(zm)[0])
    h = float(T(zm)[0] - by(zm)[0])
    roof = float(bx(zm)[0]) - tum * max(0, h - s.get('crown', .04))
    box = kind in ('box', 'truck')
    P = lambda pts: [[round(float(p[0]), 3), round(float(p[1]), 3)] for p in pts]
    shape = dict(zF=T_end(s, 0), zR=T_end(s, -1), halfW=round(g['W'] / 2000, 3), roofHalfW=round(max(.45, roof), 3), top=P(s['T']), belt=P(belt), bottom=P(under(s, -ax - .42, kind in ('box', 'truck') and sound != 'electric')),
                 cabin=[round(q, 3) for q in (c0, c1, c2, c3)], pillars=[], noseRound=.25 if box else .5, tailRound=.12 if box else .38)
    if 'bed' in s:
        shape['bed'] = s['bed'][0]
    return dict(id=cid, name=g['name'], make=make, group=group, klass=g['klass'], blurb=blurb, shape=shape, paints=g['paints'], mass=m, frontAxle=-ax, rearAxle=ax, track=g['track'] / 1000, wheelR=R, wheelW=g['wF'],
                rearW=round(g['wR'] / g['wF'], 3), spring=k, damp=[round(d * math.sqrt(a * b), -2) for d, a, b in zip(K['d'], k, load)], travel=K['travel'], arb=[round(a * m, -3) for a in K['arb']], engine=e,
                gears=[round(q / final, 3) for q in ratio], final=final, reverse=round(min(3.6, ratio[0] / final), 3), drive=g['drive'], brake=round(K['brake'] * m * R / .35, -1), brakeBias=round(.42 + .38 * front + .02, 2), steerLock=K['lock'],
                grip=K['grip'], bite=K['bite'], rearGrip=round(1.07 + (.53 - front) * .27, 3), vmax=g['vmax'], cdA=round(cda, 3), strength=round(.75 + .285 * m / 1000, 2), engineFront=.35 if front < .47 and sound != 'electric' else .55, frontShare=front,
                yawInertia=K['yaw'], poise=K['poise'], rimStyle=0)


def under(s, mount, frame):
    """The floor for the physics. Crash rails climb from the front suspension mounts to the bumper: a floor
    that ran level to the nose would ram the mounts, and the wheels with them, straight back."""
    z0 = float(s['T'][0][0])
    f = curve(s['bottom'])
    # A ladder frame, its axles and its driveline hang below the body and keep a tall car's weight low.
    low = lambda z: max(float(f(np.array([z]))[0]) - (.12 if frame else 0), FLOOR)
    belt = curve([(p[0], p[1]) for p in s['belt']])
    rail = []
    for t in (0, .5, 1):
        z = z0 + (mount - z0) * t
        rail.append((z, max(low(z), min(low(mount) + RAIL * (1 - t), float(belt(np.array([z]))[0]) - .13))))
    return rail + [(float(q[0]), low(float(q[0]))) for q in s['bottom'] if q[0] > mount + .1]


def T_end(s, i):
    return round(float(s['T'][i][0]), 3)


def ts(v):
    if isinstance(v, dict):
        return '{ ' + ', '.join(f'{k}: {ts(x)}' for k, x in v.items()) + ' }'
    if isinstance(v, (list, tuple)):
        return '[' + ', '.join(ts(x) for x in v) + ']'
    if isinstance(v, str):
        return "'" + v.replace("'", "\\'") + "'"
    if isinstance(v, float) and v == int(v):
        return str(int(v))
    return str(v)


if __name__ == '__main__':
    load()
    lost = set(REAL) ^ set(CARS)
    if lost:
        sys.exit(f'cars without a table or a description: {sorted(lost)}')
    rows = [spec(c) for c in CARS]
    out = os.path.join(HERE, '..', '..', 'client', 'src', 'crumple', 'sim', 'realcars.ts')
    with open(out, 'w') as f:
        f.write('// Written by tools/blender/export_specs.py from the tables in tools/blender/real. Change those, not this.\nimport type { CarSpec } from \'./specs\';\n\nexport const REAL_CARS: CarSpec[] = [\n')
        for r in rows:
            f.write('  ' + ts(r) + ',\n')
        f.write('];\n')
    for r in rows:
        e = r['engine']
        print(f"{r['id']:11s} {round(best_power(e)):5d} hp  {e['torque']:5d} Nm (real {REAL[r['id']][0]['nm']})  peak {e['peakRpm']}/{e['redline']}  cdA {r['cdA']}  spring {r['spring']} brake {r['brake']} bias {r['brakeBias']} rear {r['rearGrip']} S {r['strength']} roof {r['shape']['roofHalfW']} gears {r['gears']}")
