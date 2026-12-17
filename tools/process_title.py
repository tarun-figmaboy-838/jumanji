#!/usr/bin/env python3
"""Turn the Figma AI title logo and Play button into game images (build-time only; outputs are committed).

  python3 tools/process_title.py <figma_dir>

<figma_dir> holds logo.png (the "Prism Break / The Eight Chambers" lockup, 1536 x 1024) and play.png (the round
gold-and-sapphire Play medallion, icon only, 1024 x 1024). Figma AI exports both with a transparent background.
Writes assets/images/ui/title-logo.webp and assets/images/ui/play.webp, both seated on gate 1's door by
js/ui/title.js. Clean alpha: faint specks and tiny islands are dropped, every edge pixel takes the colour of the
nearest solid pixel (the dark outline), so no light halo or fringe shows at any scale, and the resize is done
premultiplied.
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'images', 'ui')
LOGO_W, PLAY_W = 1200, 512

# the generator left a small gold accent over the I of PRISM and the E of BREAK (they read as "PRÌSM BRÉAK"):
# (x0, x1, y at x0, y at x1) in logo.png's pixels. The outline bump that holds each one is cut back to the
# letter's own outline top (measured beside the bump and carried across it along the title's arch), and any gold
# left below that line takes the outline's brown.
SLIVERS = [(448, 500, 351, 347), (1035, 1087, 347, 351)]
LUMA = np.array([0.299, 0.587, 0.114])


def remove_slivers(px):
    a = px[..., 3].astype(np.float64)
    for x0, x1, ya, yb in SLIVERS:
        side = x0 - 2 if ya > yb else x1 + 2                              # the outer side: the letter's own edge
        brown = px[max(ya, yb) + 4, side, :3].astype(np.float64)          # the outline, just inside its edge
        for x in range(x0, x1 + 1):
            yl = ya + (yb - ya) * (x - x0) / max(1, x1 - x0)
            ys = np.arange(px.shape[0])
            keep = np.clip(ys - yl + 0.5, 0, 1)                          # soft 1 px edge along the new top
            a[:, x] *= keep
            col = px[:, x, :3].astype(np.float64)
            low = (ys >= yl - 1) & (ys < yl + 7)                         # the outline band only (the letter's gold starts lower)
            lit = low & ((col * LUMA).sum(1) > (brown * LUMA).sum() + 18)                  # the accent's gold and its orange shading
            px[lit, x, :3] = brown.round().astype(np.uint8)
    px[..., 3] = a.round().astype(np.uint8)


def clean_alpha(px, speck=10, island=60):
    a = px[..., 3]
    a[a < speck] = 0
    lab, n = ndi.label(a > 0)
    if n > 1:
        sizes = ndi.sum(np.ones_like(a), lab, range(1, n + 1))
        for i, s in enumerate(sizes):
            if s < island: a[lab == i + 1] = 0
    # colour bleed: every not-quite-solid pixel takes the colour of the nearest solid one
    solid = a >= 250
    _, (iy, ix) = ndi.distance_transform_edt(~solid, return_indices=True)
    soft = ~solid
    px[soft, :3] = px[iy[soft], ix[soft], :3]
    px[a == 0, :3] = 0


def crop(im, pad, square=False):
    a = np.asarray(im)[..., 3]
    ys, xs = np.nonzero(a > 8)
    x0, x1, y0, y1 = xs.min() - pad, xs.max() + 1 + pad, ys.min() - pad, ys.max() + 1 + pad
    if square:
        cx, cy, side = (x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, y1 - y0)
        x0, x1, y0, y1 = round(cx - side / 2), round(cx + side / 2), round(cy - side / 2), round(cy + side / 2)
    out = Image.new('RGBA', (x1 - x0, y1 - y0), (0, 0, 0, 0))
    out.paste(im.crop((max(0, x0), max(0, y0), min(im.width, x1), min(im.height, y1))), (max(0, -x0), max(0, -y0)))
    return out


def resize(im, width):
    h = round(im.height * width / im.width)
    return im.convert('RGBa').resize((width, h), Image.LANCZOS).convert('RGBA')


def save(im, name, q):
    dst = os.path.join(OUT, name)
    im.save(dst, 'WEBP', quality=q, method=6, alpha_quality=90)
    print(dst, im.size, os.path.getsize(dst) // 1024, 'KB')


def main(src):
    os.makedirs(OUT, exist_ok=True)
    logo = Image.open(os.path.join(src, 'logo.png')).convert('RGBA')
    assert logo.size == (1536, 1024), 'the sliver fix is placed for the 1536 x 1024 generation'
    px = np.array(logo)
    remove_slivers(px)
    clean_alpha(px)
    save(resize(crop(Image.fromarray(px), 6), LOGO_W), 'title-logo.webp', 86)

    play = Image.open(os.path.join(src, 'play.png')).convert('RGBA')
    px = np.array(play)
    clean_alpha(px)
    save(resize(crop(Image.fromarray(px), 4, square=True), PLAY_W), 'play.webp', 88)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
