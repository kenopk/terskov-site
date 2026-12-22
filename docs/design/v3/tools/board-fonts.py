"""TTF только для рисования досок Pillow (в сайт и в репозиторий не идут).
Берёт НЕИЗМЕНЁННЫЕ woff2 из assets/fonts/ (те же файлы, что получит сайт), снимает
сжатие woff2, у IBM Plex Sans VF фиксирует оси wdth 75 (= Condensed) и нужный вес,
склеивает латиницу и кириллицу в один файл.

    python3 -I docs/design/v3/tools/board-fonts.py /tmp/v3-board-fonts
"""
import pathlib
import sys

from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parents[4]
FONTS = ROOT / 'assets' / 'fonts'
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/v3-board-fonts')
out.mkdir(parents=True, exist_ok=True)

plex = FONTS / 'ibm-plex-sans-condensed'
jobs = {
    'PlexCond-Regular': ('normal', 400),
    'PlexCond-SemiBold': ('normal', 600),
    'PlexCond-Italic': ('italic', 400),
    'PlexCond-SemiBoldItalic': ('italic', 600),
}
for name, (style, wght) in jobs.items():
    parts = []
    for sub in ('latin', 'cyrillic'):
        f = TTFont(plex / f'ibm-plex-sans-{sub}-wdth-{style}.woff2')
        f.flavor = None
        inst = instancer.instantiateVariableFont(f, {'wght': wght, 'wdth': 75})
        p = out / f'_{name}-{sub}.ttf'
        inst.save(p)
        parts.append(str(p))
    Merger().merge(parts).save(out / f'{name}.ttf')
    for p in parts:
        pathlib.Path(p).unlink()

parts = []
for sub in ('latin', 'cyrillic'):
    f = TTFont(FONTS / 'jura' / f'jura-{sub}-400-normal.woff2')
    f.flavor = None
    p = out / f'_jura-{sub}.ttf'
    f.save(p)
    parts.append(str(p))
Merger().merge(parts).save(out / 'Jura-Regular.ttf')
for p in parts:
    pathlib.Path(p).unlink()
print(sorted(x.name for x in out.iterdir()))
