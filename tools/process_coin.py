#!/usr/bin/env python3
"""Turn the Figma AI blank gold coin into the symbol-coin asset (build-time only; the output is committed).

  python3 tools/process_coin.py <figma_dir>

<figma_dir> holds coin.png: one blank gold coin seen face-on (milled rim, bevel, plain face), exported by Figma
with its own transparency. Writes:
  assets/images/ui/coin.webp   the blank coin (alpha). The HUD coin tally, the coin award and the finale row;
                               each gate's god symbol is embossed over the plain face in SVG (js/ui/coin.js).

The edge gets a clean analytic alpha: the coin's outline is fitted as an ellipse (axis-aligned least squares
on the 50% alpha crossing), squeezed to a true circle and re-masked with an anti-aliased disc, so there is no
halo or fringe from the generator's soft background.
"""
import os, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIZE = 512          # output side (px): crisp in the ~230 px award pop at 2x DPR
INSET = 1.25        # source px trimmed off the generator's own edge
QUALITY = 88


def edge_points(alpha, cx, cy, r0, n=720):
    """the 50% alpha crossing along n rays from (cx, cy), searched in [0.8, 1.15] x r0"""
    pts = []
    for t in np.linspace(0, 2 * np.pi, n, endpoint=False):
        c, s = np.cos(t), np.sin(t)
        ds = np.arange(r0 * 0.8, r0 * 1.15, 0.25)
        xs, ys = cx + ds * c, cy + ds * s
        ok = (xs >= 0) & (xs < alpha.shape[1] - 1) & (ys >= 0) & (ys < alpha.shape[0] - 1)
        ds, xs, ys = ds[ok], xs[ok], ys[ok]
        v = alpha[ys.round().astype(int), xs.round().astype(int)]
        out = np.nonzero(v < 128)[0]
        if len(out) == 0 or out[0] == 0: continue
        i = out[0]; d0, d1, v0, v1 = ds[i - 1], ds[i], float(v[i - 1]), float(v[i])
        d = d0 + (v0 - 128) / max(v0 - v1, 1e-3) * (d1 - d0)
        pts.append((cx + d * c, cy + d * s))
    return np.array(pts)


def fit_ellipse(p):
    """axis-aligned ellipse A x^2 + B y^2 + C x + D y = 1 -> centre and radii"""
    x, y = p[:, 0], p[:, 1]
    M = np.stack([x * x, y * y, x, y], 1)
    A, B, C, D = np.linalg.lstsq(M, np.ones(len(x)), rcond=None)[0]
    cx, cy = -C / (2 * A), -D / (2 * B)
    k = 1 + C * C / (4 * A) + D * D / (4 * B)
    return cx, cy, np.sqrt(k / A), np.sqrt(k / B)


def main():
    src = os.path.join(sys.argv[1], 'coin.png')
    dst = os.path.join(ROOT, 'assets', 'images', 'ui', 'coin.webp')
    im = Image.open(src).convert('RGBA')
    a = np.asarray(im).astype(np.float32)
    alpha = a[..., 3]
    m = alpha > 127
    ys, xs = np.nonzero(m)
    cx0, cy0, r0 = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2, (xs.max() - xs.min()) / 2
    cx, cy, rx, ry = fit_ellipse(edge_points(alpha, cx0, cy0, r0))
    rx, ry = rx - INSET, ry - INSET
    print('coin ellipse: centre (%.1f, %.1f) radii %.1f x %.1f' % (cx, cy, rx, ry))

    # premultiplied colour, so the soft background never bleeds into the rim when resampled
    pm = np.dstack([a[..., :3] * (alpha[..., None] / 255), alpha])
    box = (cx - rx, cy - ry, cx + rx, cy + ry)
    d = SIZE - 2   # the disc's diameter in the output (1 px of anti-aliasing room on each side)
    chans = [Image.fromarray(pm[..., i]).resize((d, d), Image.LANCZOS, box=box) for i in range(4)]
    rgb_pm = np.dstack([np.asarray(c, np.float32) for c in chans[:3]])
    a_src = np.clip(np.asarray(chans[3], np.float32), 0, 255)
    rgb = np.clip(rgb_pm / np.maximum(a_src[..., None], 1) * 255, 0, 255)

    # analytic anti-aliased disc
    yy, xx = np.mgrid[0:d, 0:d] + 0.5
    dist = np.hypot(xx - d / 2, yy - d / 2)
    disc = np.clip(d / 2 - dist + 0.5, 0, 1)
    # the rim colour carried out under the edge (only matters to resamplers that ignore alpha)
    edge = (disc > 0) & (a_src < 200)
    if edge.any():
        ring = (dist > d / 2 - 6) & (dist < d / 2 - 2) & (a_src > 240)
        rgb[edge] = rgb[ring].mean(axis=0)

    out = np.zeros((SIZE, SIZE, 4), np.uint8)
    out[1:1 + d, 1:1 + d, :3] = rgb.round().astype(np.uint8)
    out[1:1 + d, 1:1 + d, 3] = (disc * 255).round().astype(np.uint8)
    Image.fromarray(out).save(dst, 'WEBP', quality=QUALITY, alpha_quality=100, method=6)
    print('ui/coin.webp', os.path.getsize(dst), 'bytes', Image.open(dst).size)


if __name__ == '__main__':
    main()
