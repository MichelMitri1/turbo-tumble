#!/usr/bin/env python3
"""Contact sheet of a bench recording: python3 film.py rec.json out.png [cols] [yaw deg] [zoom] [every]"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1])); out = sys.argv[2]; C = int(sys.argv[3]) if len(sys.argv) > 3 else 10
yaw = np.radians(float(sys.argv[4]) if len(sys.argv) > 4 else 35); Z = float(sys.argv[5]) if len(sys.argv) > 5 else 80; ev = int(sys.argv[6]) if len(sys.argv) > 6 else 1
F = d['frames'][::ev]; W, H = 190, 190; R = (len(F)+C-1)//C; im = Image.new('RGB', (W*C, H*R), (236, 236, 232)); dr = ImageDraw.Draw(im)
hull = [np.array(h).reshape(-1, 3) for h in d['hull']]; col = [(90, 90, 96), (104, 108, 118), (120, 126, 138), (196, 150, 120)] + [(70, 110, 170), (80, 125, 190), (196, 150, 120)] + [(190, 80, 70), (205, 95, 85), (196, 150, 120)] + [(60, 90, 140), (70, 105, 160), (40, 40, 50)] + [(150, 60, 55), (170, 75, 65), (60, 40, 40)]
def rot(q, v): u = np.array(q[:3]); t = 2*np.cross(u, v); return v+q[3]*t+np.cross(u, t)
def ch(P):
    P = sorted(map(tuple, P)); o = lambda l: [l2 for l2 in _h(l)]; a = o(P); b = o(P[::-1]); return a[:-1]+b[:-1]
def _h(l):
    r = []
    for p in l:
        while len(r) > 1 and (r[-1][0]-r[-2][0])*(p[1]-r[-2][1])-(r[-1][1]-r[-2][1])*(p[0]-r[-2][0]) <= 0: r.pop()
        r.append(p)
    return r
cy, sy = np.cos(yaw), np.sin(yaw); V = lambda p: np.stack([p[..., 0]*cy-p[..., 2]*sy, p[..., 1]+.18*(p[..., 0]*sy+p[..., 2]*cy)*-1*-.6, p[..., 0]*sy+p[..., 2]*cy], -1)
for k, fr in enumerate(F):
    ox, oy = (k % C)*W, (k//C)*H; b0 = np.array(fr[0]).reshape(16, 7); c = V(np.array([b0[0, 0], 0 if 'fix' not in d else 0, b0[0, 2]])); g = d.get('gy', 0)
    X = lambda p: [(ox+W/2+(q[0]-c[0])*Z, oy+H-16-(q[1]-c[1]-g)*Z) for q in p]; cell = Image.new('RGB', (W, H)); 
    for s in d['solids']:
        h = np.array(s['box']); pts = np.array([[i, j, l] for i in (-1, 1) for j in (-1, 1) for l in (-1, 1)])*h
        if s.get('q'): pts = rot(s['q'], pts)
        pts = np.clip(pts+np.array(s.get('at', [0, 0, 0])), [b0[0, 0]-1.15, -.05, b0[0, 2]-1.15], [b0[0, 0]+1.15, 9, b0[0, 2]+1.15]) if h[0] > 9 else pts+np.array(s.get('at', [0, 0, 0])); dr.polygon(ch(X(V(pts))), fill=(208, 206, 198), outline=(170, 168, 160))
    L = []
    for r in fr:
        b = np.array(r).reshape(16, 7)
        for i in range(16): p = V(rot(b[i, 3:], hull[i])+b[i, :3]); L.append((p[:, 2].mean(), i, p))
    for _, i, p in sorted(L, key=lambda t: t[0]): dr.polygon(ch(X(p)), fill=col[i], outline=tuple(int(x*.55) for x in col[i]))
    dr.rectangle([ox, oy, ox+W-1, oy+H-1], outline=(255, 255, 255)); dr.text((ox+4, oy+3), f'{k*ev*d.get("dt", .1):.1f}', fill=(120, 20, 20))
im.save(out)
