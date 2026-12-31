#!/usr/bin/env python3
"""Bloodwork motion database: BVH motion capture -> client/public/assets/bloodwork/motion.{bin,json}

  python3 tools/bloodwork/build-motion.py <100STYLE bvh dir> <CMU bvh dir> [--check out.png]

Sources: 100STYLE (Ian Mason et al., CC BY 4.0, zenodo.org/records/8127870) and the CMU Graphics Lab
Motion Capture Database (mocap.cs.cmu.edu, free to use, BVH conversion by B. Hahne).

Every frame (30 fps) stores, relative to a ground root (smoothed hip position on the floor + heading):
the hip offset and 21 joint rotations, each measured from a shared T-pose (+X left, +Y up, +Z forward),
so any body can be driven by  part rotation = R(joint) * align(part).  Root motion is stored in metres
for a 0.87 m leg and scaled to each body at run time. Quantised to int16.
"""
import sys, os, json, struct
import numpy as np

JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR',
          'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR']
S100 = dict(hips='Hips', spine='Chest2', chest='Chest4', neck='Neck', head='Head', clavL='LeftCollar', armL='LeftShoulder', foreL='LeftElbow', handL='LeftWrist',
            clavR='RightCollar', armR='RightShoulder', foreR='RightElbow', handR='RightWrist', thighL='LeftHip', shinL='LeftKnee', footL='LeftAnkle', toeL='LeftToe',
            thighR='RightHip', shinR='RightKnee', footR='RightAnkle', toeR='RightToe')
CMU = dict(hips='Hips', spine='Spine', chest='Spine1', neck='Neck1', head='Head', clavL='LeftShoulder', armL='LeftArm', foreL='LeftForeArm', handL='LeftHand',
           clavR='RightShoulder', armR='RightArm', foreR='RightForeArm', handR='RightHand', thighL='LeftUpLeg', shinL='LeftLeg', footL='LeftFoot', toeL='LeftToeBase',
           thighR='RightUpLeg', shinR='RightLeg', footR='RightFoot', toeR='RightToeBase')
# Bones whose rest direction must line up with the shared T-pose (bone -> child, canonical direction).
AIM = dict(armL=('foreL', (1, 0, 0)), foreL=('handL', (1, 0, 0)), armR=('foreR', (-1, 0, 0)), foreR=('handR', (-1, 0, 0)),
           thighL=('shinL', (0, -1, 0)), shinL=('footL', (0, -1, 0)), thighR=('shinR', (0, -1, 0)), shinR=('footR', (0, -1, 0)))

# (file, set, start s, end s or None, flags). Sets are searched separately by the matcher.
CLIPS = [
    ('Neutral_ID', 'idle', 2, 34), ('Neutral_FW', 'move', 2, 74), ('StartStop_FW', 'move', 2, 56), ('Neutral_TR1', 'move', 2, 70), ('Neutral_BW', 'move', 2, 52), ('Neutral_SW', 'move', 2, 52),
    ('Neutral_FR', 'move', 2, 52), ('StartStop_FR', 'move', 2, 42), ('Neutral_SR', 'move', 2, 30), ('Neutral_BR', 'move', 2, 30),
    ('LimpLeft_ID', 'limpL', 2, 12), ('LimpLeft_FW', 'limpL', 2, 46), ('LimpRight_ID', 'limpR', 2, 12), ('LimpRight_FW', 'limpR', 2, 46),
    ('LeftHop_FW', 'hopL', 2, 24), ('RightHop_FW', 'hopR', 2, 24),
    ('Crouched_ID', 'crouch', 2, 16), ('Crouched_FW', 'crouch', 2, 46), ('Crouched_BW', 'crouch', 2, 24), ('Crouched_SW', 'crouch', 2, 24),
    ('Drunk_ID', 'daze', 2, 20), ('Drunk_FW', 'daze', 2, 46),
    ('Zombie_ID', 'dread', 2, 14), ('Zombie_FW', 'dread', 2, 46),
]
# Faster running than a capture stage's jog: short straight and turning runs, starts and stops.
RUNS = [f'16_{i}' for i in (35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57)] + [f'35_{i}' for i in range(17, 27)] + ['104_08', '104_10', '104_48', '77_12', '77_13']
GETUPS = [('140_01', 'upFront'), ('140_02', 'upFront'), ('140_03', 'upSide'), ('140_04', 'upSide'), ('140_08', 'upBack'), ('140_09', 'upBack'), ('139_18', 'upBack')]
FPS = 30


def qmul(a, b):
    w1, x1, y1, z1 = np.moveaxis(a, -1, 0); w2, x2, y2, z2 = np.moveaxis(b, -1, 0)
    return np.stack([w1*w2-x1*x2-y1*y2-z1*z2, w1*x2+x1*w2+y1*z2-z1*y2, w1*y2-x1*z2+y1*w2+z1*x2, w1*z2+x1*y2-y1*x2+z1*w2], -1)
def qinv(q): return q * np.array([1, -1, -1, -1.])
def qrot(q, v):
    u = q[..., 1:]; w = q[..., :1]; t = 2 * np.cross(u, v); return v + w * t + np.cross(u, t)
def qaxis(ax, ang):
    ax = np.asarray(ax, float); return np.concatenate([np.cos(ang/2)[..., None], np.sin(ang/2)[..., None] * ax], -1)
def qbetween(a, b):
    a = a/np.linalg.norm(a); b = b/np.linalg.norm(b); q = np.array([1 + a@b, *np.cross(a, b)]); return q/np.linalg.norm(q)
def gauss(x, sig):
    r = int(sig*3)+1; k = np.exp(-.5*(np.arange(-r, r+1)/sig)**2); k /= k.sum()
    r = min(r, len(x)-1); k = k[len(k)//2-r:len(k)//2+r+1]; k = k/k.sum(); p = np.concatenate([2*x[:1]-x[r:0:-1], x, 2*x[-1:]-x[-2:-r-2:-1]]); return np.stack([np.convolve(p[:, i], k, 'valid') for i in range(x.shape[1])], 1)


def load(path):
    L = open(path).read().split('\n'); names, par, off, chans = [], [], [], []; st = []; i = 0; end = False
    while not L[i].strip().startswith('MOTION'):
        t = L[i].split(); i += 1
        if not t: continue
        if t[0] in ('ROOT', 'JOINT'): names.append(t[1]); par.append(st[-1] if st else -1); off.append(None); chans.append([]); st.append(len(names)-1)
        elif t[0] == 'End': st.append(-9); end = True
        elif t[0] == '}': st.pop(); end = False
        elif t[0] == 'OFFSET' and not end: off[st[-1]] = [float(x) for x in t[1:4]]
        elif t[0] == 'CHANNELS': chans[st[-1]] = t[2:]
    n = int(L[i+1].split()[1]); dt = float(L[i+2].split()[2])
    D = np.array(' '.join(L[i+3:i+3+n]).split(), float).reshape(n, -1)
    return names, par, np.array(off), chans, D, dt


def solve(path, m, scale, t0, t1):
    names, par, off, chans, D, dt = load(path); step = (1/FPS)/dt
    idx = np.round(np.arange(t0/dt, min(len(D)-1, t1/dt if t1 else 1e9), step)).astype(int); D = D[idx]; n = len(D)
    off = off*scale; R = np.zeros((n, len(names), 4)); P = np.zeros((n, len(names), 3)); c = 0
    AX = dict(X=(1, 0, 0), Y=(0, 1, 0), Z=(0, 0, 1))
    for j in range(len(names)):
        q = np.tile([1., 0, 0, 0], (n, 1)); t = np.tile(off[j], (n, 1))
        for ch in chans[j]:
            if ch.endswith('position'): t[:, 'XYZ'.index(ch[0])] = D[:, c]*scale
            else: q = qmul(q, qaxis(AX[ch[0]], np.radians(D[:, c])))
            c += 1
        if par[j] < 0: R[:, j] = q; P[:, j] = t
        else: R[:, j] = qmul(R[:, par[j]], q); P[:, j] = P[:, par[j]] + qrot(R[:, par[j]], t)
    ix = {k: names.index(v) for k, v in m.items()}
    rest = np.zeros((len(names), 3))
    for j in range(len(names)): rest[j] = off[j]*(par[j] >= 0) + (rest[par[j]] if par[j] >= 0 else 0)
    leg = np.linalg.norm(rest[ix['shinL']]-rest[ix['thighL']]) + np.linalg.norm(rest[ix['footL']]-rest[ix['shinL']])
    Q = np.stack([R[:, ix[k]] for k in JOINTS], 1)
    for k, (ch, d) in AIM.items():
        # canonical pose = source rotation x (canonical bone direction -> source rest direction)
        Q[:, JOINTS.index(k)] = qmul(Q[:, JOINTS.index(k)], qbetween(np.array(d, float), rest[ix[ch]]-rest[ix[k]]))
    return Q, {k: P[:, ix[k]] for k in JOINTS}, leg


def rooted(Q, P, k, floor):
    """Ground root + heading, everything relative to it, in metres for a 0.87 m leg."""
    hips = P['hips']*k
    lat = (P['thighL']-P['thighR']) + (P['armL']-P['armR']); fwd = np.stack([-lat[:, 2], 0*lat[:, 0], lat[:, 0]], 1); fwd /= np.linalg.norm(fwd, axis=1, keepdims=True)+1e-9
    f = gauss(fwd[:, [0, 2]], 6); yaw = np.unwrap(np.arctan2(f[:, 0], f[:, 1])); root = gauss(hips[:, [0, 2]], 5)
    iy = qaxis((0, 1, 0), -yaw); Qr = qmul(iy[:, None], Q); d = hips.copy(); d[:, 0] -= root[:, 0]; d[:, 2] -= root[:, 1]; d[:, 1] -= floor*k
    return Qr, root, yaw, qrot(iy, d)


def contacts(P, k, floor):
    out = []
    for s in 'LR':
        a, t = P['foot'+s]*k, P['toe'+s]*k; v = np.linalg.norm(np.gradient(t, 1/FPS, axis=0), axis=1); va = np.linalg.norm(np.gradient(a, 1/FPS, axis=0), axis=1)
        out.append(((np.minimum(v, va) < 0.38) & (t[:, 1]-floor*k < 0.06)).astype(int))
    return out


def posture(Q, root, st):
    """Takes differ in how far the performer hunches and looks at the floor; bring each to one carriage."""
    pit = lambda j: np.degrees(np.arcsin(np.clip(2*(Q[:, j, 2]*Q[:, j, 3]+Q[:, j, 0]*Q[:, j, 1]), -1, 1))); J = JOINTS.index
    v = np.median(np.linalg.norm(np.diff(root, axis=0), axis=1))*FPS
    base = dict(crouch=26, dread=20, daze=9, limpL=9, limpR=9).get(st, 3)+3.2*v
    turn = lambda js, deg: [Q.__setitem__((slice(None), J(j)), qmul(np.tile([np.cos(np.radians(d)/2), np.sin(np.radians(d)/2), 0, 0], (len(Q), 1)), Q[:, J(j)])) for j, d in zip(js, deg)]
    e = np.median(pit(J('chest')))-base
    turn(['spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR'], [-e*.6]+[-e]*3+[-e*.5]*8)
    h = np.median(pit(J('head')))-(6 if st not in ('dread', 'daze') else 16); turn(['neck', 'head'], [-h*.5, -h]); return Q


def segments(q, st, cmu):
    """Cut the T-pose calibration moments out of a take (arms straight out to both sides) and split it there."""
    n = len(q)
    if cmu: return [(4, n)]
    l = qrot(q[:, JOINTS.index('armL')], np.array([1., 0, 0])); r = qrot(q[:, JOINTS.index('armR')], np.array([-1., 0, 0]))
    bad = (l[:, 0] > .8) & (r[:, 0] < -.8) if st == 'dread' else (l[:, 1] > -.45) & (r[:, 1] > -.45) & (l[:, 0] > .6) & (r[:, 0] < -.6)
    bad = np.convolve(bad, np.ones(45), 'same') > 0; out, s = [], None
    for i in range(n+1):
        ok = i < n and not bad[i]
        if ok and s is None: s = i
        if not ok and s is not None:
            if i-s >= 45: out.append((s, i))
            s = None
    return out


def main():
    a = [x for x in sys.argv[1:] if not x.startswith('--')]; sdir, cdir = a[0], a[1]
    here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, '../../client/public/assets/bloodwork')
    clips, rows = [], []
    for f, st, t0, t1 in [(c[0], c[1], c[2], c[3]) for c in CLIPS] + [(r, 'move', 0, None) for r in RUNS] + [(g[0], g[1], 0, None) for g in GETUPS]:
        cm = f[0].isdigit(); p = os.path.join(cdir if cm else sdir, f + '.bvh')
        if not os.path.exists(p): print('missing', p); continue
        Q, P, leg = solve(p, CMU if cm else S100, 0.056444 if cm else 0.01, t0, t1); k = 0.87/leg
        toes = np.concatenate([P['toeL'][:, 1], P['toeR'][:, 1]]); floor = np.percentile(toes, 5 if not cm else 12)
        Qr, root, yaw, hip = rooted(Q, P, k, floor); cl, cr = contacts(P, k, floor); n = len(Qr)
        if not st.startswith('up'): Qr = posture(Qr, root, st)
        q = Qr*np.sign(Qr[..., :1]+1e-12)
        for s0, s1 in segments(q, st, cm):
            clips.append(dict(name=f, set=st, start=sum(c['n'] for c in clips), n=s1-s0)); rows.append((root[s0:s1], yaw[s0:s1], hip[s0:s1], q[s0:s1], cl[s0:s1], cr[s0:s1]))
        sp = np.linalg.norm(np.gradient(root, 1/FPS, axis=0), axis=1); print(f'{f:14s} {st:8s} {n:5d} fr  leg {leg:.3f}  hip {hip[:,1].mean():.2f}  speed p50 {np.percentile(sp,50):.2f} p95 {np.percentile(sp,95):.2f}  contact {cl.mean():.2f}/{cr.mean():.2f}')
    N = sum(c['n'] for c in clips); J = len(JOINTS)
    root = np.concatenate([np.column_stack([r[0], r[1]]) for r in rows]).astype('<f4')
    hip = np.concatenate([r[2] for r in rows]); quat = np.concatenate([r[3] for r in rows])
    body = np.concatenate([np.clip(np.round(hip*8000), -32767, 32767), np.round(quat[..., 1:].reshape(N, -1)*32767)], 1).astype('<i2')
    con = np.concatenate([r[4] | (r[5] << 1) for r in rows]).astype('u1')
    with open(os.path.join(out, 'motion.bin'), 'wb') as fh: fh.write(root.tobytes()); fh.write(body.tobytes()); fh.write(con.tobytes())
    json.dump(dict(fps=FPS, frames=N, leg=0.87, joints=JOINTS, clips=clips, source='100STYLE (CC BY 4.0) + CMU Graphics Lab Motion Capture Database'), open(os.path.join(out, 'motion.json'), 'w'))
    print('frames', N, 'bytes', os.path.getsize(os.path.join(out, 'motion.bin'))//1000, 'kB')
    if '--check' in sys.argv: check(sys.argv[sys.argv.index('--check')+1], clips, root, hip, quat)


def check(png, clips, root, hip, quat):
    """Stick figures rebuilt from the stored data (not the source), to catch retargeting errors."""
    from PIL import Image, ImageDraw
    B = dict(spine=('hips', (0, .13, 0)), chest=('spine', (0, .2, 0)), neck=('chest', (0, .22, 0)), head=('neck', (0, .09, 0)), top=('head', (0, .17, 0)), armL=('chest', (.18, .16, 0)), foreL=('armL', (.29, 0, 0)), handL=('foreL', (.25, 0, 0)),
             armR=('chest', (-.18, .16, 0)), foreR=('armR', (-.29, 0, 0)), handR=('foreR', (-.25, 0, 0)), thighL=('hips', (.09, 0, 0)), shinL=('thighL', (0, -.435, 0)), footL=('shinL', (0, -.435, 0)), toeL=('footL', (0, -.07, .15)),
             thighR=('hips', (-.09, 0, 0)), shinR=('thighR', (0, -.435, 0)), footR=('shinR', (0, -.435, 0)), toeR=('footR', (0, -.07, .15)))
    W, H, C = 118, 128, 14; im = Image.new('RGB', (W*C, H*len(clips)), 'white'); d = ImageDraw.Draw(im)
    for r, c in enumerate(clips):
        for k in range(C):
            f = c['start'] + int((c['n']-1)*(k+.5)/C) if not c['set'].startswith('up') else c['start'] + int((c['n']-1)*k/(C-1)); p = {'hips': hip[f]}
            for n, (q, o) in B.items(): p[n] = p[q] + qrot(quat[f][JOINTS.index(q)], np.array(o, float))
            ca, sa = np.cos(.7), np.sin(.7); X = lambda v: (W*k+W/2+(v[0]*ca-v[2]*sa)*68, H*r+H-12-(v[1]+.12*(v[0]*sa+v[2]*ca))*68)
            for n, (q, _) in B.items(): d.line([X(p[q]), X(p[n])], fill=(200, 40, 40) if n.endswith('L') else (40, 70, 200) if n.endswith('R') else (30, 30, 30), width=3)
            d.line([(W*k+10, H*r+H-12), (W*k+W-10, H*r+H-12)], fill=(180, 180, 180))
        d.text((4, H*r+3), c['name'], fill=(0, 0, 0))
    im.save(png)


main()
