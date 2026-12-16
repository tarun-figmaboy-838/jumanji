#!/usr/bin/env python3
"""Turn the Figma AI gate panels into game textures (build-time only; outputs are committed).

  python3 tools/process_panels.py <figma_dir>

<figma_dir> holds banner.png (the jade question plaque with a gold rim and gem end caps) and board.png (the
gold diagram frame with gem corners and a hollow, transparent centre). Both are drawn 9-slice in the game
(js/world/gate.js nineSlice), so their caps and corners never stretch. Writes assets/images/ui/panel_banner.webp
and panel_board.webp, cropped to the art; prints each one's slice insets as fractions of its size.
"""
import os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# name: output width. The slice insets (as fractions of the cropped art) live with nineSlice's callers in
# js/world/gate.js: banner caps 0.172 of the width (0.85 of the height); board corners 0.113 u x 0.175 v.
PANELS = {'banner': 1280, 'board': 1024}


def main(src):
    out = os.path.join(ROOT, 'assets', 'images', 'ui')
    for name, width in PANELS.items():
        im = Image.open(os.path.join(src, name + '.png')).convert('RGBA')
        im = im.crop(im.split()[3].point(lambda v: 255 if v > 8 else 0).getbbox())
        h = round(im.height * width / im.width)
        im = im.convert('RGBa').resize((width, h), Image.LANCZOS).convert('RGBA')
        im.putalpha(im.split()[3].point(lambda v: 0 if v < 24 else v))  # no faint specks left in the hollow
        dst = os.path.join(out, 'panel_%s.webp' % name)
        im.save(dst, 'WEBP', quality=90, method=6, alpha_quality=90)
        print(dst, im.size, os.path.getsize(dst) // 1024, 'KB')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
