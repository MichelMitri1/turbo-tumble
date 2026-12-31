"""Painted sign atlas for the locations: python3 tools/bloodwork/build-signs.py <font dir>  (Cabin Condensed, OFL)."""
import json, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W = 1024; F = sys.argv[1]; bold = lambda s: ImageFont.truetype(F + '/CabinCondensed-Bold.ttf', s); semi = lambda s: ImageFont.truetype(F + '/CabinCondensed-SemiBold.ttf', s)
OX, CR, GR, OC, BK = (92, 22, 20), (232, 220, 190), (24, 52, 42), (196, 118, 28), (28, 28, 28)
im = Image.new('RGB', (W, W), BK); d = ImageDraw.Draw(im); uv = {}; y = 0
def board(name, x, y, w, h, bg, fg, lines, edge=6):
    d.rectangle([x, y, x+w-1, y+h-1], fill=bg); d.rectangle([x+edge, y+edge, x+w-1-edge, y+h-1-edge], outline=fg, width=max(2, edge//2)); H = sum(s for _, s in lines)*1.12; cy = y+(h-H)/2
    for t, s in lines:
        f = bold(s)
        while d.textlength(t, font=f) > w-edge*5 and s > 8: s -= 2; f = bold(s)
        d.text((x+w/2, cy+s*.56), t, font=f, fill=fg, anchor='mm'); cy += s*1.12
    uv[name] = [round(x/W, 4), round(y/W, 4), round((x+w)/W, 4), round((y+h)/W, 4)]
board('works', 0, 0, 1024, 190, OX, CR, [('HARROW STREET WATERWORKS', 92), ('PUMP HALL No. 2   ·   1911', 46)], 10)
board('yard', 0, 196, 1024, 130, GR, CR, [('GOODS YARD', 84)], 8)
board('danger', 0, 332, 330, 220, CR, OX, [('DANGER', 84), ('MOVING PLANT', 44)])
board('stairs', 336, 332, 330, 220, GR, CR, [('KEEP TO', 48), ('THE LEFT', 60), ('ON STAIRS', 40)])
board('load', 672, 332, 352, 220, OC, BK, [('SAFE LOAD', 58), ('250 KG', 84)])
board('office', 0, 558, 330, 110, CR, BK, [('VALVE OFFICE', 58)], 5)
board('noentry', 336, 558, 330, 110, OX, CR, [('NO ADMITTANCE', 54)], 5)
board('dock', 672, 558, 352, 110, BK, CR, [('LOADING BAY 3', 58)], 5)
for i, t in enumerate(['1', '2', '3', 'IN', 'OUT', 'A', 'B', 'C']): board('n'+t, i*128, 674, 122, 122, CR if i % 2 else GR, BK if i % 2 else CR, [(t, 84)], 6)
# A pressure gauge and a duty board.
def gauge(name, x, y, r, top, unit, a):
    d.rectangle([x, y, x+2*r-1, y+2*r-1], fill=BK); d.ellipse([x+4, y+4, x+2*r-5, y+2*r-5], fill=(226, 222, 208), outline=(120, 92, 40), width=9); c = np.array([x+r, y+r])
    for i in range(31):
        t = np.radians(225-270*i/30); v = np.array([np.cos(t), -np.sin(t)]); L = .2 if i % 5 == 0 else .11; d.line([tuple(c+v*r*.84), tuple(c+v*r*(.84-L))], fill=BK, width=4 if i % 5 == 0 else 2)
        if i % 5 == 0: d.text(tuple(c+v*r*.5), str(top*i//30), font=semi(22), fill=BK, anchor='mm')
    t = np.radians(225-270*a); v = np.array([np.cos(t), -np.sin(t)]); d.line([tuple(c-v*r*.15), tuple(c+v*r*.7)], fill=OX, width=6); d.ellipse([c[0]-9, c[1]-9, c[0]+9, c[1]+9], fill=BK); d.text((c[0], c[1]+r*.62), unit, font=semi(18), fill=BK, anchor='mm')
    uv[name] = [x/W, y/W, (x+2*r)/W, (y+2*r)/W]
gauge('gauge1', 0, 802, 111, 12, 'bar', .55); gauge('gauge2', 228, 802, 111, 60, 'ft head', .3)
x, y0 = 456, 802; d.rectangle([x, y0, 1023, 1023], fill=(58, 44, 32)); rng = random.Random(4)
for i, t in enumerate(['PUMP LOG', 'No. 1   IDLE', 'No. 2   ON TEST', 'VALVE 7 — SHUT', 'SEE FOREMAN']): px, py = x+20+(i % 3)*182, y0+16+(i//3)*104; d.rectangle([px, py, px+164, py+90], fill=(222+rng.randint(-14, 8), 214, 192)); d.text((px+82, py+26), t, font=semi(22), fill=(40, 40, 48), anchor='mm'); [d.line([px+14, py+46+k*11, px+rng.randint(90, 150), py+46+k*11], fill=(96, 96, 110), width=2) for k in range(3)]
uv['board'] = [x/W, y0/W, 1, 1]
# Age: rubbed edges, faint streaks. Broad and soft, so lettering stays readable.
a = np.asarray(im, float)/255; rs = np.random.RandomState(2); n = np.asarray(Image.fromarray((rs.rand(64, 64)*255).astype('uint8')).resize((W, W), Image.BICUBIC), float)/255; st = np.asarray(Image.fromarray((rs.rand(8, 256)*255).astype('uint8')).resize((W, W), Image.BICUBIC), float)/255
a *= (.82+.2*n+.1*(st-.5))[..., None]; Image.fromarray((np.clip(a, 0, 1)*255).astype('uint8')).save('client/public/assets/bloodwork/level/signs.webp', quality=88)
json.dump(uv, open('assets-src/bloodwork/signs.json', 'w'), indent=1); print(len(uv), 'signs')
