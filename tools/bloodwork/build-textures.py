"""Shrink the CC0 Poly Haven sources to what the game ships: python3 build-textures.py <texture dir> <sky.jpg>"""
import json, os, sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
Image.MAX_IMAGE_PIXELS = None; T, SKY = sys.argv[1:3]; O = 'client/public/assets/bloodwork/level/'; os.makedirs(O + 'tex', exist_ok=True)
tex = sorted({m['tex'] for m in json.load(open(O + 'materials.json')).values() if m['tex']})
def one(a): t, s, q = a; f = f'{O}tex/{t}-{s[0]}.webp'; Image.open(f'{T}/{t}_{s}.jpg').convert('RGB').save(f, quality=q, method=5); return os.path.getsize(f)
with ThreadPoolExecutor(8) as p: n = sum(p.map(one, [(t, s, q) for t in tex for s, q in (('diff', 80), ('nor', 86), ('arm', 74))]))
im = Image.open(SKY).convert('RGB').resize((4096, 2048), Image.LANCZOS).crop((0, 0, 4096, 1180)); im.save(O + 'sky.webp', quality=84, method=5); print(len(tex), 'materials', n//1000, 'kB; sky', os.path.getsize(O + 'sky.webp')//1000, 'kB')
