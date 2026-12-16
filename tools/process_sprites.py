#!/usr/bin/env python3
"""Turn the Figma-AI art (white background) into game assets.

  python3 tools/process_sprites.py <figma_dir>

<figma_dir> holds:
  sheet_body.png  - explorer sheet, 2 rows x 8 figures (top: back view, bottom: front view)
  tiger_gate.png  - carved tiger-head gateway, mouth open to the ground

Writes:
  assets/images/sprites/explorer.webp   packed frames, feet on a common baseline
  assets/images/obstacles/tiger.webp    keyed relief (RGBA)
  assets/images/obstacles/tiger_n.jpg   normal map from the relief
  js/content/sprites.js                 frame table + tiger silhouette polygon (normalised)
"""
import json, os, sys
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def key_white(img, hard=226, spread=34):
    """Flood-fill the white background from the borders (stops at the outlines), then soften the edge."""
    a = np.asarray(img.convert('RGB')).astype(np.int16)
    H, W, _ = a.shape
    mn, mx = a.min(2), a.max(2)
    whiteish = (mn >= hard) & ((mx - mn) <= spread)
    bg = np.zeros((H, W), bool)
    q = deque()
    for x in range(W):
        for y in (0, H - 1):
            if whiteish[y, x] and not bg[y, x]: bg[y, x] = True; q.append((y, x))
    for y in range(H):
        for x in (0, W - 1):
            if whiteish[y, x] and not bg[y, x]: bg[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < H and 0 <= nx < W and not bg[ny, nx] and whiteish[ny, nx]:
                bg[ny, nx] = True; q.append((ny, nx))
    # enclosed pockets of pure white (between legs, inside raised arms): background too. Cream cloth is darker.
    strict = (mn >= 244) & ((mx - mn) <= 12) & ~bg
    seen = np.zeros((H, W), bool)
    for sy, sx in zip(*np.where(strict)):
        if seen[sy, sx]: continue
        comp, q2 = [], deque([(sy, sx)]); seen[sy, sx] = True
        while q2:
            y, x = q2.popleft(); comp.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < H and 0 <= nx < W and not seen[ny, nx] and strict[ny, nx]:
                    seen[ny, nx] = True; q2.append((ny, nx))
        if len(comp) >= 25:
            for y, x in comp: bg[y, x] = True
    alpha = np.where(bg, 0, 255).astype(np.float32)
    # anti-aliased rim: pixels next to the background fade by their whiteness, colour un-mixed from white
    m = Image.fromarray(bg.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(3))
    ring = (np.asarray(m) > 0) & ~bg
    wv = np.clip((mn.astype(np.float32) - 150) / (255 - 150), 0, 1)
    alpha[ring] = 255 * (1 - wv[ring] * 0.85)
    af = alpha / 255.0
    rgb = a.astype(np.float32)
    safe = np.maximum(af, 0.05)[..., None]
    rgb = np.clip((rgb - (1 - af[..., None]) * 255) / safe, 0, 255)
    rgb[bg] = 0
    out = np.dstack([rgb, alpha]).astype(np.uint8)
    return Image.fromarray(out)


def runs(mask1d, min_gap):
    """[start, end) runs of True, merging gaps shorter than min_gap"""
    out, s = [], None
    for i, v in enumerate(mask1d):
        if v and s is None: s = i
        if not v and s is not None: out.append([s, i]); s = None
    if s is not None: out.append([s, len(mask1d)])
    merged = []
    for r in out:
        if merged and r[0] - merged[-1][1] < min_gap: merged[-1][1] = r[1]
        else: merged.append(r)
    return merged


def explorer(src, dst_img):
    rgba = key_white(Image.open(src))
    A = np.asarray(rgba)[..., 3] > 40
    rows = [r for r in runs(A.any(1), 12) if r[1] - r[0] > 60]
    assert len(rows) == 2, f'expected 2 rows of figures, got {len(rows)}'
    frames = []
    for (y0, y1) in rows:
        band = A[y0:y1]
        cols = [c for c in runs(band.any(0), 10) if c[1] - c[0] > 20]
        # figures that touch (a boomerang tip over a neighbour): split wide clusters at their thinnest column
        med = float(np.median([c[1] - c[0] for c in cols]))
        split = []
        for c in cols:
            w = c[1] - c[0]
            if w > 1.6 * med:
                colsum = band[:, c[0]:c[1]].sum(0)
                lo, hi = int(w * 0.3), int(w * 0.7)
                k = c[0] + lo + int(np.argmin(colsum[lo:hi]))
                split += [[c[0], k], [k, c[1]]]
            else: split.append(c)
        cols = split
        assert len(cols) == 8, f'expected 8 figures in a row, got {len(cols)}'
        for (x0, x1) in cols:
            sub = A[y0:y1, x0:x1]
            ys = np.where(sub.any(1))[0]; fy0, fy1 = y0 + ys[0], y0 + ys[-1] + 1
            fig = A[fy0:fy1, x0:x1]
            h = fy1 - fy0
            torso = fig[int(h * 0.25):int(h * 0.6)]
            xs = np.where(torso)[1]
            cx = x0 + (xs.mean() if len(xs) else (x1 - x0) / 2)
            frames.append({'box': [x0, fy0, x1, fy1], 'cx': float(cx)})
    # common cell: widest half-extent around the body centre, tallest figure
    half = max(max(f['cx'] - f['box'][0], f['box'][2] - f['cx']) for f in frames)
    cw = int(np.ceil(half * 2)) + 8
    ch = max(f['box'][3] - f['box'][1] for f in frames) + 8
    cols_n, rows_n = 8, 2
    atlas = Image.new('RGBA', (cw * cols_n, ch * rows_n), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        x0, y0, x1, y1 = f['box']
        crop = rgba.crop((x0, y0, x1, y1))
        cx_local = f['cx'] - x0
        px = (i % cols_n) * cw + int(round(cw / 2 - cx_local))
        py = (i // cols_n) * ch + (ch - 4 - (y1 - y0))   # feet on the cell baseline
        atlas.alpha_composite(crop, (px, py))
    os.makedirs(os.path.dirname(dst_img), exist_ok=True)
    atlas.save(dst_img, 'WEBP', quality=90, method=6)
    names = {
        'backWalk': [0, 1, 2, 3, 4], 'backMap': [5], 'backHands': [6], 'backReach': [7],
        'frontIdle': [8], 'frontWonder': [9], 'frontRaise': [10], 'frontCheer': [11], 'frontWalk': [12, 13, 14, 15],
    }
    # figure height in cell pixels (for scale): median of figures
    fh = int(np.median([f['box'][3] - f['box'][1] for f in frames]))
    return {'w': int(atlas.width), 'h': int(atlas.height), 'cellW': int(cw), 'cellH': int(ch), 'cols': cols_n, 'rows': rows_n, 'baseline': 4, 'figureH': int(fh), 'clips': names}


def contour(mask):
    """outer boundary of the shape as a polygon (Moore-neighbour tracing, clockwise in image space), simplified"""
    H, W = mask.shape
    ys, xs = np.where(mask)
    i = np.lexsort((xs, ys))[0]
    start = (int(ys[i]), int(xs[i]))          # top-most, then left-most pixel
    D = [(0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1)]   # W, NW, N, NE, E, SE, S, SW
    IDX = {d: k for k, d in enumerate(D)}
    inside = lambda y, x: 0 <= y < H and 0 <= x < W and mask[y, x]
    p, bdir, pts = start, 0, [start]
    for _ in range(4 * (W + H) * 50):
        for k in range(8):
            d = (bdir + k) % 8
            q = (p[0] + D[d][0], p[1] + D[d][1])
            if inside(*q):
                back = (p[0] + D[(d - 1) % 8][0], p[1] + D[(d - 1) % 8][1])
                bdir = IDX[(back[0] - q[0], back[1] - q[1])]
                p = q; break
        else:
            break
        if p == start: break
        pts.append(p)
    pts = [(x, y) for (y, x) in pts]
    far = int(np.argmax([(x - pts[0][0]) ** 2 + (y - pts[0][1]) ** 2 for (x, y) in pts]))
    return rdp(pts[:far + 1], 2.0)[:-1] + rdp(pts[far:] + [pts[0]], 2.0)[:-1]


def rdp(pts, eps):
    if len(pts) < 3: return pts
    a, b = np.array(pts[0], float), np.array(pts[-1], float)
    ab = b - a; L = np.hypot(*ab) or 1.0
    d = [abs(ab[0] * (p[1] - a[1]) - ab[1] * (p[0] - a[0])) / L for p in pts[1:-1]]
    i = int(np.argmax(d)) + 1 if d else 0
    if d and d[i - 1] > eps:
        return rdp(pts[:i + 1], eps)[:-1] + rdp(pts[i:], eps)
    return [pts[0], pts[-1]]


def tiger(src, dst_img, dst_n):
    rgba = key_white(Image.open(src))
    arr = np.asarray(rgba)
    A = arr[..., 3] > 128
    ys, xs = np.where(A)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    crop = rgba.crop((x0, y0, x1, y1))
    crop.save(dst_img, 'WEBP', quality=88, method=6)
    # normal map from luminance (relief), masked
    g = np.asarray(crop.convert('L').filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255
    gx = np.zeros_like(g); gy = np.zeros_like(g)
    gx[:, 1:-1] = g[:, 2:] - g[:, :-2]; gy[1:-1, :] = g[2:, :] - g[:-2, :]
    s = 3.2
    n = np.dstack([-gx * s, gy * s, np.ones_like(g)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8), 'RGB').save(dst_n, 'JPEG', quality=86)
    # silhouette polygon (normalised 0..1, y up) for the extruded stone body
    m = A[y0:y1, x0:x1]
    m = np.asarray(Image.fromarray(m.astype(np.uint8) * 255).filter(ImageFilter.MedianFilter(5))) > 128
    poly = contour(m)
    w, h = x1 - x0, y1 - y0
    norm = [[round(float(px) / w, 4), round(1 - float(py) / h, 4)] for (px, py) in poly]
    return {'w': int(w), 'h': int(h), 'aspect': round(w / h, 4), 'outline': norm}


def main():
    src = sys.argv[1]
    data = {
        'explorer': explorer(os.path.join(src, 'sheet_body.png'), os.path.join(ROOT, 'assets/images/sprites/explorer.webp')),
        'tiger': tiger(os.path.join(src, 'tiger_gate.png'), os.path.join(ROOT, 'assets/images/obstacles/tiger.webp'), os.path.join(ROOT, 'assets/images/obstacles/tiger_n.jpg')) if os.path.exists(os.path.join(src, 'tiger_gate.png')) else None,
    }
    os.makedirs(os.path.join(ROOT, 'assets/images/obstacles'), exist_ok=True)
    js = ('// Generated by tools/process_sprites.py from the Figma-AI art. Do not edit by hand.\n'
          'export const SPRITES = ' + json.dumps(data['explorer']) + ';\n'
          'export const TIGER = ' + json.dumps(data['tiger']) + ';\n')
    with open(os.path.join(ROOT, 'js/content/sprites.js'), 'w') as f: f.write(js)
    print('explorer', {k: v for k, v in data['explorer'].items() if k != 'clips'})
    if data['tiger']: print('tiger', data['tiger']['w'], data['tiger']['h'], 'outline points', len(data['tiger']['outline']))


if __name__ == '__main__':
    main()
