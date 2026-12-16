#!/usr/bin/env python3
"""Turn the Figma AI answer crystals into game sprites (build-time only; outputs are committed).

  python3 tools/process_crystals.py <figma_dir>

<figma_dir> holds one glowing crystal plaque per value gate (Figma AI exports them with a transparent
background): sapphire (gate 3), amber (4), indigo (5), citrine (6), aquamarine (7), amethyst (8).
No red or green crystals: those colours read as wrong / right. Writes assets/images/crystals/crystal3.webp
.. crystal8.webp, cropped to the crystal and 640 px wide (resampled premultiplied, so no colour fringe).
"""
import os, sys
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WIDTH = 640
GLOW_PAD = 72  # px of glow around the crystal (at WIDTH)
GATES = {3: 'sapphire', 4: 'amber', 5: 'indigo', 6: 'citrine', 7: 'aquamarine', 8: 'amethyst'}
# soft grey haze some exports carry around the crystal: alpha below this is dropped (then re-ramped)
HAZE = {'amethyst': 90}


def crop(im, pad=10, thr=6):
    box = im.split()[3].point(lambda v: 255 if v > thr else 0).getbbox()
    x0, y0, x1, y1 = box
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))


def main(src):
    out = os.path.join(ROOT, 'assets', 'images', 'crystals')
    os.makedirs(out, exist_ok=True)
    for gate, name in GATES.items():
        im = Image.open(os.path.join(src, name + '.png')).convert('RGBA')
        lo = HAZE.get(name, 0)
        if lo:
            r, g, b, a = im.split()
            im = Image.merge('RGBA', (r, g, b, a.point(lambda v: 0 if v <= lo else min(255, round((v - lo) * 255 / (230 - lo))))))
        im = crop(im)
        h = round(im.height * WIDTH / im.width)
        im = im.convert('RGBa').resize((WIDTH, h), Image.LANCZOS).convert('RGBA')
        dst = os.path.join(out, 'crystal%d.webp' % gate)
        im.save(dst, 'WEBP', quality=88, method=6, alpha_quality=90)
        print(dst, im.size, os.path.getsize(dst) // 1024, 'KB')
        # its glow: the crystal's silhouette, padded and blurred, white (tinted in the game); half resolution
        P = GLOW_PAD
        a = Image.new('L', (WIDTH + 2 * P, h + 2 * P), 0); a.paste(im.split()[3], (P, P))
        a = a.filter(ImageFilter.GaussianBlur(26)).point(lambda v: min(255, round(v * 1.7)))
        g = Image.merge('RGBA', (Image.new('L', a.size, 255),) * 3 + (a,)).resize((a.width // 2, a.height // 2), Image.LANCZOS)
        gd = os.path.join(out, 'crystal%d_glow.webp' % gate)
        g.save(gd, 'WEBP', quality=80, method=6, alpha_quality=80)
        print(gd, g.size, os.path.getsize(gd) // 1024, 'KB')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
