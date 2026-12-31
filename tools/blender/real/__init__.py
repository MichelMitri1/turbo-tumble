"""Real cars, one table each. REAL[id] = (figures, shape). See realcar.py for what the lines mean."""
import importlib, os

C = -1.0  # centre-line outlines start left of the middle so they run through it
REAL = {}


def car(cid, figures, **shape):
    REAL[cid] = (figures, shape)


def like(cid, **new):
    """Another car's table with some lines replaced; a value of None drops the entry."""
    from copy import deepcopy
    d = deepcopy(REAL[cid][1])
    d.update(new)
    return {k: v for k, v in d.items() if v is not None}


def bf(za, y, zt=-9.0):
    """Front bumper seam: up behind the bumper at za, then forward along height y."""
    return ('Panel_BumperF', 'nose', [(za, .0), (za, y - .06), (za - .05, y), (zt, y + .01), (zt - .1, 2.5)])


def br(za, y, zt=9.0):
    return ('Panel_BumperR', 'tail', [(za, .0), (za, y - .06), (za + .05, y), (zt, y + .01), (zt + .1, 2.5)])


def hood(z0, z1, w0, w1, name='Panel_Hood'):
    return (name, 'top', [(C, z0), (w0, z0 + .02 * (1 if z1 > z0 else -1)), (w1, (z0 * .7 + z1 * .3)), (w1, z1 + .02), (C, z1)])


def door(pts, name='Panel_Door', r=.04):
    return (name, 'side', pts, dict(r=r))


def head(pts, view='front', depth=.06, **k):
    return {'name': 'Head', 'view': view, 'pts': pts, 'depth': depth, **k}


def tail_(pts, view='rear', depth=.03, **k):
    return dict(name=k.pop('name', 'Tail'), view=view, pts=pts, mat=k.pop('mat', 'taillens'), depth=depth, **k)


def hole(name, view, pts, depth=.06, **k):
    return dict(name=name, view=view, pts=pts, depth=depth, **k)


def mesh(name, view, pts, depth=.05, sp=.034, **k):
    return dict(name=name, view=view, pts=pts, depth=depth, kind='mesh', bar=(sp, .0028, 'trim', .7), **k)


def pane(name, view, pts, **k):
    return dict(name=name, view=view, pts=pts, **k)


def bars(name, view, pts, depth=.05, sp=.05, slot='gloss', rad=.007, kind='bars', **k):
    """A grille with horizontal bars; kind='slats' for vertical ones."""
    return dict(name=name, view=view, pts=pts, depth=depth, kind=kind, bar=(sp, rad, slot, .25), **k)


def load():
    for f in sorted(os.listdir(os.path.dirname(__file__))):
        if f.endswith('.py') and f != '__init__.py':
            importlib.import_module('real.' + f[:-3])
    return REAL
