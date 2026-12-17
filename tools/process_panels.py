#!/usr/bin/env python3
"""Turn the Figma AI gate panels into game textures (build-time only; outputs are committed).

  python3 tools/process_panels.py <figma_dir>

<figma_dir> holds banner.png (the jade question plaque with a gold rim and gem end caps) and board.png (the
gold diagram frame with gem corners and a hollow, transparent centre). Both are drawn 9-slice in the game
(js/world/gate.js nineSlice), so their caps and corners never stretch. Writes assets/images/ui/panel_banner.webp
and panel_board.webp, cropped to the art; prints each one's slice insets as fractions of its size.
"""
import os, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# name: output width. The slice insets (as fractions of the cropped art) live with nineSlice's callers in
# js/world/gate.js: banner caps 0.172 of the width (0.85 of the height); board corners 0.113 u x 0.175 v.
PANELS = {'banner': 1280, 'board': 1024}


# each gate's god: the banner's enamel and every gem take its colour (gold stays gold); the order of
# js/world/gate.js THEME. BODY: the deep enamel (dark enough for ivory text), GEM: the cut stones
BODY = [0x0f4f86, 0x8a430a, 0x1a3a8c, 0x86400c, 0x2c2290, 0x7a5306, 0x0c5a78, 0x4e1a86]
GEM = [0x2f9be8, 0xe9a21b, 0x336ee6, 0xde7a28, 0x4b3fd9, 0xf2b81c, 0x2bb6df, 0x9449e0]


def rgb2hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1); d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rm = m & (mx == r); gm = m & (mx == g) & ~rm; bm = m & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6; h[gm] = (b - r)[gm] / d[gm] + 2; h[bm] = (r - g)[bm] / d[bm] + 4
    return np.stack([h / 6, np.where(mx > 0, d / np.maximum(mx, 1e-6), 0), mx], -1)


def hsv2rgb(h):
    H, S, V = h[..., 0] * 6, h[..., 1], h[..., 2]
    i = np.floor(H).astype(int) % 6; f = H - np.floor(H)
    p, q, t = V * (1 - S), V * (1 - S * f), V * (1 - S * (1 - f))
    out = np.zeros(h.shape)
    for k, (R, G, B) in enumerate([(V, t, p), (q, V, p), (p, V, t), (p, q, V), (t, p, V), (V, p, q)]):
        m = i == k; out[..., 0][m] = R[m]; out[..., 1][m] = G[m]; out[..., 2][m] = B[m]
    return out


def tone(hsv, mask, target):
    """pixels in mask take the target's hue; their saturation and value keep their shading around the target's"""
    t = rgb2hsv(np.array([[[(target >> 16 & 255) / 255, (target >> 8 & 255) / 255, (target & 255) / 255]]]))[0, 0]
    if not mask.any(): return
    s0, v0 = np.median(hsv[..., 1][mask]), np.median(hsv[..., 2][mask])
    hsv[..., 0][mask] = t[0]
    hsv[..., 1][mask] = np.clip(hsv[..., 1][mask] * t[1] / max(s0, 1e-3), 0, 1)
    hsv[..., 2][mask] = np.clip(hsv[..., 2][mask] * t[2] / max(v0, 1e-3), 0, 1)


def themed(im, i):
    a = np.asarray(im).astype(np.float64) / 255
    hsv = rgb2hsv(a[..., :3]); H, S = hsv[..., 0] * 360, hsv[..., 1]
    enamel = (H > 105) & (H < 195) & (S > 0.18)          # the jade
    gems = (H >= 195) & (H < 265) & (S > 0.25)           # the sapphires
    tone(hsv, enamel, BODY[i]); tone(hsv, gems, GEM[i])
    rgb = hsv2rgb(hsv)
    return Image.fromarray(np.dstack([rgb * 255, a[..., 3:] * 255]).round().astype(np.uint8))


def main(src):
    out = os.path.join(ROOT, 'assets', 'images', 'ui')
    for name, width in PANELS.items():
        im = Image.open(os.path.join(src, name + '.png')).convert('RGBA')
        im = im.crop(im.split()[3].point(lambda v: 255 if v > 8 else 0).getbbox())
        h = round(im.height * width / im.width)
        im = im.convert('RGBa').resize((width, h), Image.LANCZOS).convert('RGBA')
        im.putalpha(im.split()[3].point(lambda v: 0 if v < 24 else v))  # no faint specks left in the hollow
        for i in range(8):
            dst = os.path.join(out, 'panel_%s_%d.webp' % (name, i + 1))
            themed(im, i).save(dst, 'WEBP', quality=88, method=6, alpha_quality=90)
            print(dst, im.size, os.path.getsize(dst) // 1024, 'KB')
        old = os.path.join(out, 'panel_%s.webp' % name)
        if os.path.exists(old): os.remove(old)


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
