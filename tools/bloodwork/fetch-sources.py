#!/usr/bin/env python3
"""Fetch every outside source the Bloodwork build scripts use, and check each against sources.json (SHA-256).

  python3 tools/bloodwork/fetch-sources.py <folder> [rb cmu style tex sky font]      (about 0.75 GB for everything)
  python3 tools/bloodwork/fetch-sources.py <folder> --record                         write sources.json from the folder

Then, with D=<folder>:
  tools/bloodwork/build-people.sh $D/rb
  python3 tools/bloodwork/build-motion.py $D/style $D/cmu
  python3 tools/bloodwork/build-signs.py $D/font
  Blender -b --factory-startup -P tools/bloodwork/build-level.py -- $D/tex <props|hall|yard> --samples 768     (one at a time)
  python3 tools/bloodwork/build-textures.py $D/tex $D/sky/sunset.jpg
  python3 tools/bloodwork/build-sound.py
Nothing fetched is ever run; it is read as mesh, motion, image and font data only.
"""
import gzip, hashlib, json, os, re, struct, sys, threading, time, urllib.error, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); LIST = os.path.join(HERE, 'sources.json')
RB = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/Assets/Avatars/Adults/'
CMU = 'https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/'
STYLE = 'https://zenodo.org/api/records/8127870/files/100STYLE.zip/content'
FONT = 'https://raw.githubusercontent.com/google/fonts/main/ofl/'
FONTS = {'Cabin.ttf': 'cabin/Cabin%5Bwdth,wght%5D.ttf', 'CabinCondensed-Bold.ttf': 'cabincondensed/CabinCondensed-Bold.ttf', 'CabinCondensed-SemiBold.ttf': 'cabincondensed/CabinCondensed-SemiBold.ttf', 'OFL.txt': 'cabin/OFL.txt'}
SKY = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/industrial_sunset_02_puresky.jpg'


def get(url, headers=None, size=False):
    """The bytes at an address (or, with `size`, the length of the whole file). Waits when the server asks for it."""
    for k in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'curl/8', 'Accept-Encoding': 'gzip', **(headers or {})}), timeout=150) as r:
                if size: return int(r.headers['Content-Range'].split('/')[1])
                b = r.read(); return gzip.decompress(b) if r.headers.get('Content-Encoding') == 'gzip' else b
        except urllib.error.HTTPError as e:
            err = e
            if e.code == 429: time.sleep(min(90, int(e.headers.get('Retry-After') or 60)))
        except Exception as e: err = e; time.sleep(2)
    raise err


def polyhaven(name, kind):
    f = json.loads(get('https://api.polyhaven.com/files/' + name)); return get({'hdr': lambda: f['hdri']['1k']['hdr'], 'diff': lambda: f['Diffuse']['1k']['jpg'], 'nor': lambda: f['nor_gl']['1k']['jpg'], 'arm': lambda: f['arm']['1k']['jpg']}[kind]()['url'])


INDEX = {}; ONE = threading.Lock()   # Zenodo allows about one request a second.
def style(name):
    """One file out of the 100STYLE archive, by range requests: the whole archive is several gigabytes."""
    def part(a, b):
        with ONE: time.sleep(1.1); return get(STYLE, {'Range': f'bytes={a}-{b}', 'Accept-Encoding': 'identity'})
    if not INDEX:
        size = get(STYLE, {'Range': 'bytes=0-0', 'Accept-Encoding': 'identity'}, size=True)
        t = part(size-70000, size-1); i = t.rfind(b'PK\x05\x06'); _, cs, co = struct.unpack('<HII', t[i+10:i+20]); cd = part(co, co+cs-1); p = 0
        while cd[p:p+4] == b'PK\x01\x02':
            m, _, c, _, nl, el, cl = struct.unpack('<H4xIIIHHH', cd[p+10:p+34]); n = cd[p+46:p+46+nl].decode()
            if not n.startswith('__'): INDEX[os.path.basename(n)] = (m, c, struct.unpack('<I', cd[p+42:p+46])[0])
            p += 46+nl+el+cl
    m, c, off = INDEX[name]; b = part(off, off+c+600); nl, el = struct.unpack('<HH', b[26:30]); d = b[30+nl+el:30+nl+el+c]; return zlib.decompress(d, -15) if m == 8 else d


def fetch(path):
    kind, name = path.split('/', 1)
    if kind == 'rb': a, f = name.split('/'); return get(f'{RB}{a}/{"Export" if f.endswith(".fbx") else "Textures"}/{f}')
    if kind == 'cmu': return get(f'{CMU}{int(name.split("_")[0]):03d}/{name}')
    if kind == 'style': return style(name)
    if kind == 'font': return get(FONT + FONTS[name])
    if kind == 'sky': return get(SKY)
    if name.endswith('.hdr'): return polyhaven(name[:-4], 'hdr')
    return polyhaven(*re.match(r'(.+)_(diff|nor|arm)\.jpg', name).groups())


if __name__ == '__main__':
    D = sys.argv[1]; opt = sys.argv[2:]; sha = lambda b: hashlib.sha256(b).hexdigest()
    if '--record' in opt:
        out = {}
        for kind, ok in (('rb', r'.+/.+(?<!_facial)\.(fbx|tga)$'), ('cmu', r'.+\.bvh$'), ('style', r'.+\.bvh$'), ('tex', r'.+\.(jpg|hdr)$'), ('sky', r'sunset\.jpg$'), ('font', r'.+\.(ttf|txt)$')):
            for d, _, fs in os.walk(os.path.join(D, kind)):
                for f in fs:
                    p = os.path.relpath(os.path.join(d, f), D)
                    if re.match(ok, p.split('/', 1)[1]) and 'Male_Adult_01/' not in p: out[p] = sha(open(os.path.join(D, p), 'rb').read())
        json.dump(dict(sorted(out.items())), open(LIST, 'w'), indent=0); print(len(out), 'files recorded'); sys.exit()
    want = {p: h for p, h in json.load(open(LIST)).items() if not opt or p.split('/')[0] in opt}; bad = []
    def one(p):
        f = os.path.join(D, p); os.makedirs(os.path.dirname(f), exist_ok=True)
        if os.path.exists(f) and sha(open(f, 'rb').read()) == want[p]: return
        try: b = fetch(p)
        except Exception as e: bad.append(f'{p}: {e}'); return
        if sha(b) != want[p]: bad.append(f'{p}: changed at the source, not saved'); return
        open(f, 'wb').write(b); print('fetched', p, len(b)//1000, 'kB', flush=True)
    if any(p.startswith('style/') for p in want): style('Neutral_ID.bvh')
    with ThreadPoolExecutor(6) as ex: list(ex.map(one, want))
    print(f'{len(want)-len(bad)} of {len(want)} files present and unchanged'); [print('PROBLEM', b) for b in bad]; sys.exit(1 if bad else 0)
