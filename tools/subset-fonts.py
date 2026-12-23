"""Make the site's fonts, all served from this site (no Google at run time).

    python tools/subset-fonts.py <folder with the full fonts>

The full fonts (SIL Open Font License, from github.com/google/fonts):
  CactusClassicalSerif-Regular.ttf   ofl/cactusclassicalserif
  NotoSerifTC[wght].ttf              ofl/notoseriftc
Needs fonttools and brotli.

- Cactus Classical Serif sets only the site's own titles: it is cut down to the characters the site
  prints. Run again after the site's wording changes.
- Noto Serif TC sets everything else, player names included: the whole font, weights 500 and 700,
  cut into the slices listed in tools/noto-serif-tc-ranges.txt. app/assets/css/fonts.css gives each
  slice its unicode-range, so a browser downloads only the slices a page uses.
"""
import pathlib
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = pathlib.Path(sys.argv[1])
OUT = ROOT / 'app' / 'assets' / 'fonts'
CSS = ROOT / 'app' / 'assets' / 'css' / 'fonts.css'


def site_text():
    chars = {chr(c) for c in range(0x20, 0x7F)}
    for path in sorted((ROOT / 'app').rglob('*')):
        if path.suffix in {'.vue', '.js'} and path.is_file():
            chars.update(ch for ch in path.read_text(encoding='utf-8') if ord(ch) > 0x7E)
    chars.update('０１２３４５６７８９，。、：；！？「」『』（）《》—…·／＊★✓×↗→⟳')
    return ''.join(sorted(c for c in chars if c.isprintable()))


def ranges():
    lines = (ROOT / 'tools' / 'noto-serif-tc-ranges.txt').read_text(encoding='utf-8').splitlines()
    return [line.strip() for line in lines if line.strip() and not line.startswith('#')]


def codepoints(spec):
    points = set()
    for part in spec.split(','):
        part = part.strip().upper().removeprefix('U+')
        if '-' in part:
            a, b = part.split('-')
            points.update(range(int(a, 16), int(b, 16) + 1))
        else:
            points.add(int(part, 16))
    return points


def cut(font, out, text=None, unicodes=None):
    options = subset.Options()
    options.flavor = 'woff2'
    options.layout_features = ['*']
    options.name_IDs = ['*']
    options.notdef_outline = True
    sub = subset.Subsetter(options)
    sub.populate(text=text or '', unicodes=unicodes or [])
    sub.subset(font)
    font.flavor = 'woff2'
    font.save(out)
    return out.stat().st_size


for old in OUT.glob('noto-serif-tc-*.woff2'):
    old.unlink()
size = cut(TTFont(SRC / 'CactusClassicalSerif-Regular.ttf'), OUT / 'cactus-classical-serif.woff2', text=site_text())
print('cactus-classical-serif.woff2', size)

faces = ["/* Made by tools/subset-fonts.py: Noto Serif TC in slices, each downloaded only when a page uses it. */"]
total = 0
for weight, span in ((500, '400 600'), (700, '700 900')):
    full = instancer.instantiateVariableFont(TTFont(SRC / 'NotoSerifTC[wght].ttf'), {'wght': weight}, updateFontNames=True)
    have = set(full.getBestCmap())
    full_path = OUT / f'_noto-{weight}.ttf'
    full.save(full_path)
    for index, spec in enumerate(ranges()):
        points = sorted(codepoints(spec) & have)
        if not points:
            continue
        name = f'noto-serif-tc-{weight}-{index:03d}.woff2'
        total += cut(TTFont(full_path), OUT / name, unicodes=points)
        faces.append(f"@font-face {{ font-family: 'Noto Serif TC'; src: url('../fonts/{name}') format('woff2'); font-weight: {span}; font-display: swap; unicode-range: {spec}; }}")
    full_path.unlink()
CSS.write_text('\n'.join(faces) + '\n', encoding='utf-8')
print('noto slices', len(faces) - 1, 'bytes', total)
