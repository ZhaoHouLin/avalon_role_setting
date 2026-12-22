"""Cut the two typefaces down to the characters the site prints.

    python tools/subset-fonts.py <folder with the full fonts>

The full fonts (SIL Open Font License, from github.com/google/fonts):
  CactusClassicalSerif-Regular.ttf   ofl/cactusclassicalserif
  NotoSerifTC[wght].ttf              ofl/notoseriftc
Needs fonttools and brotli. Run again after the site's wording changes; a character that is not
in the cut font falls back to the phone's own serif (player names often do).
"""
import pathlib
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = pathlib.Path(sys.argv[1])
OUT = ROOT / 'app' / 'assets' / 'fonts'


def site_text():
    chars = {chr(c) for c in range(0x20, 0x7F)}
    for path in sorted((ROOT / 'app').rglob('*')):
        if path.suffix in {'.vue', '.js'} and path.is_file():
            chars.update(ch for ch in path.read_text(encoding='utf-8') if ord(ch) > 0x7E)
    chars.update('０１２３４５６７８９，。、：；！？「」『』（）《》—…·／＊★✓×↗→⟳')
    return ''.join(sorted(c for c in chars if c.isprintable()))


def cut(font, text, out):
    options = subset.Options()
    options.flavor = 'woff2'
    options.layout_features = ['*']
    options.name_IDs = ['*']
    options.notdef_outline = True
    sub = subset.Subsetter(options)
    sub.populate(text=text)
    sub.subset(font)
    font.flavor = 'woff2'
    font.save(out)
    print(out.name, out.stat().st_size)


text = site_text()
print('characters', len(text))
cut(TTFont(SRC / 'CactusClassicalSerif-Regular.ttf'), text, OUT / 'cactus-classical-serif.woff2')
for weight in (500, 700):
    cut(instancer.instantiateVariableFont(TTFont(SRC / 'NotoSerifTC[wght].ttf'), {'wght': weight}), text, OUT / f'noto-serif-tc-{weight}.woff2')
