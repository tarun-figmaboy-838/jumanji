#!/usr/bin/env python3
"""Turn the Figma AI gatekeeper god images into game sprites (build-time only; outputs are committed).

  python3 tools/process_gods.py <figma_dir>

<figma_dir> holds god1.png .. god8.png (one original temple guardian god per gate; Figma AI exports them
with a transparent background). Writes assets/images/gods/god1.webp .. god8.webp: cropped to a square
around the figure and sized to 512 px (resampled premultiplied, so no colour fringe).
"""
import os, sys
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from process_gemstones import crop_alpha  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIZE = 512


def main(src):
    out = os.path.join(ROOT, 'assets', 'images', 'gods')
    os.makedirs(out, exist_ok=True)
    for i in range(1, 9):
        im = Image.open(os.path.join(src, 'god%d.png' % i)).convert('RGBA')  # Figma's own transparency
        im = crop_alpha(im, pad=6).convert('RGBa').resize((SIZE, SIZE), Image.LANCZOS).convert('RGBA')
        dst = os.path.join(out, 'god%d.webp' % i)
        im.save(dst, 'WEBP', quality=88, method=6, alpha_quality=90)
        print(dst, os.path.getsize(dst) // 1024, 'KB')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
