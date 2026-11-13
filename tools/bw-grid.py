# Contact sheet: python3 tools/bw-grid.py <dir> [cols] [crop x0,y0,x1,y1] → <dir>/grid.png
import sys, glob, os
from PIL import Image, ImageDraw
d = sys.argv[1]
cols = int(sys.argv[2]) if len(sys.argv) > 2 else 6
crop = tuple(int(x) for x in sys.argv[3].split(',')) if len(sys.argv) > 3 else (240, 60, 1040, 660)
files = sorted(f for f in glob.glob(os.path.join(d, 'f*.png')))
tw = 300
ims = []
for f in files:
    im = Image.open(f).crop(crop)
    im = im.resize((tw, int(tw * im.height / im.width)))
    ImageDraw.Draw(im).text((4, 4), os.path.basename(f)[1:3], fill=(255, 0, 0))
    ims.append(im)
if ims:
    th = ims[0].height
    rows = (len(ims) + cols - 1) // cols
    W = Image.new('RGB', (tw * cols, th * rows))
    for i, im in enumerate(ims):
        W.paste(im, ((i % cols) * tw, (i // cols) * th))
    W.save(os.path.join(d, 'grid.png'))
