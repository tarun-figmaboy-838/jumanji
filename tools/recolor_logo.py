#!/usr/bin/env python3
"""Recolour the rainbow crystals of the title logo to ONE jade-aqua crystal colour (build-time only; the
output is committed, the game never needs this tool).

  python3 tools/recolor_logo.py

reads  assets/images/title-logo.webp       (the Figma AI logo, left untouched)
writes assets/images/title-logo-jade.webp  (same size and alpha; only the crystal pixels change)

The crystals are found by place, not by colour (their rainbow shares hues with the gold rims and the moss):
  * the crown cluster above the letters: every pixel above the letters' dark outline, per column
    (the outline's top found as the first run of dark pixels, cleaned of streaks and edge lines),
  * the two side crystals poking out beside the P and the K (same test, per row from each side),
  * two small bits by hand: a sliver behind the S and the crystal's foot seen in the gap between M and B.
Moss tufts lying over the letter tops are kept. The kept pixels are gradient-mapped by luminance onto a
single jade ramp, so the facets keep their light and shade and only hue + saturation change.
"""
import os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets', 'images', 'title-logo.webp')
DST = os.path.join(ROOT, 'assets', 'images', 'title-logo-jade.webp')

# luminance -> colour: deep jade (palette #0A2826) .. jade-aqua (the game's gem, #2BB3AD) .. pale aqua .. white
RAMP = [(0.00, (0x06, 0x1E, 0x1C)), (0.22, (0x0A, 0x3E, 0x3A)), (0.45, (0x16, 0x86, 0x7E)),
        (0.62, (0x2B, 0xB3, 0xAD)), (0.80, (0x84, 0xE2, 0xD6)), (0.93, (0xD6, 0xFF, 0xF6)), (1.00, (0xFF, 0xFF, 0xFF))]


def hsv(rgb):
    mx, mn = rgb.max(2), rgb.min(2)
    d = np.maximum(mx - mn, 1e-6)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    return h, s, mx


def first_run(v, run=6):
    """index of the first run of `run` True values (len(v) if none)"""
    c = 0
    for i, t in enumerate(v):
        c = c + 1 if t else 0
        if c >= run:
            return i - run + 1
    return len(v)


def clean(sig, cut=31, fill=15):
    sig = ndi.grey_opening(sig, size=cut, mode='nearest')   # cut deep narrow spikes (streaks down into a letter)
    return ndi.grey_closing(sig, size=fill, mode='nearest')  # fill shallow narrow dips (a crystal's own dark edge)


def crystal_mask(rgba):
    rgb, a = rgba[..., :3], rgba[..., 3]
    H, W = a.shape
    h, s, v = hsv(rgb)
    dark = (a > 0.5) & (v < 0.30)  # the letters' dark jade outline
    top = clean(np.array([first_run(dark[:, x]) for x in range(W)]))
    top = np.minimum(top, 218)  # no letter top lies lower than this under the crown
    left = clean(np.array([first_run(dark[y, :]) for y in range(H)]), 9, 9)
    right = W - clean(np.array([first_run(dark[y, ::-1]) for y in range(H)]), 9, 9)
    Y, X = np.mgrid[0:H, 0:W]
    crown = (X >= 390) & (X <= 1030) & (Y < top[None, :] + 3) & (Y < 360)
    side_l = (X < 90) & (Y > 290) & (Y < 450) & (X < left[:, None] + 3)
    side_r = (X > 1310) & (Y > 290) & (Y < 450) & (X >= right[:, None] - 3)
    behind_s = (X >= 455) & (X <= 516) & (Y >= 150) & (Y <= 203)
    gap_mb = (X >= 694) & (X <= 713) & (Y >= 180) & (Y <= 362) & (v >= 0.28)  # (the dark outline either side stays)
    # ...and its pale foot further down the gap, where the letters' gold and moss close in (only greys + crystal hues)
    gap_mb |= (X >= 690) & (X <= 716) & (Y > 362) & (Y <= 422) & ((s < 0.3) | (h >= 160) | (h < 25)) & (v >= 0.28)
    # crystal feet dipping into the valleys between letters: unmistakable rainbow hues (blue, violet, magenta, red)
    feet = (X >= 390) & (X <= 1030) & (Y < 250) & ((h >= 200) | (h < 25)) & (s > 0.35) & (v > 0.15)
    m = (crown | side_l | side_r | behind_s | gap_mb | feet) & (a > 0.03)
    moss = (h >= 50) & (h <= 140) & (v < 0.62) & (s > 0.3)
    moss |= (X >= 772) & (X <= 845) & (Y >= 150) & (Y <= 200) & (h >= 40) & (h <= 150) & (s > 0.25)  # the tuft on the B, highlights too
    return m & ~moss


def jade(rgb):
    lum = rgb[..., 0] * 0.2126 + rgb[..., 1] * 0.7152 + rgb[..., 2] * 0.0722
    lum = np.clip((lum - 0.08) / 0.9, 0, 1) ** 1.25  # a little more depth in the mid facets
    xs = np.array([p for p, _ in RAMP])
    out = np.stack([np.interp(lum, xs, np.array([c[k] for _, c in RAMP]) / 255.0) for k in range(3)], -1)
    return out


def main():
    src = Image.open(SRC).convert('RGBA')
    rgba = np.asarray(src).astype(np.float32) / 255
    m = crystal_mask(rgba)
    soft = ndi.gaussian_filter(m.astype(np.float32), 0.8)[..., None]  # feathered seam
    rgb = rgba[..., :3] * (1 - soft) + jade(rgba[..., :3]) * soft
    out = np.dstack([rgb, rgba[..., 3:]])
    Image.fromarray((out * 255 + 0.5).clip(0, 255).astype(np.uint8)).save(DST, 'WEBP', quality=90, method=6, alpha_quality=95)
    print(DST, os.path.getsize(DST), 'crystal px:', int(m.sum()))


if __name__ == '__main__':
    main()
