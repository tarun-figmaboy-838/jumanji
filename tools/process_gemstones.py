#!/usr/bin/env python3
"""Turn the Figma AI gem and stone images into game assets (build-time only; outputs are committed).

  python3 tools/process_gemstones.py <figma_dir>

<figma_dir> holds crystal.png (teal crystal face), lintel.png (sandstone banner), gem.png and badge.png
(icons on white). Writes:
  assets/images/gate/crystal.webp   crystal tablet face (texture)
  assets/images/gate/lintel.webp    question banner, 3-sliced so the carved ends keep their shape
  assets/images/ui/gem.webp         collectible gem (alpha), also the HUD gem icon
  assets/images/ui/badge.webp       gold badge (alpha), HUD badge icon and the badge award medal
"""
import os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from process_sprites import key_white  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def out(*p):
    path = os.path.join(ROOT, 'assets', 'images', *p)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def crop_alpha(im, pad=8):
    a = np.array(im)[:, :, 3]
    ys, xs = np.nonzero(a > 8)
    x0, x1, y0, y1 = max(0, xs.min() - pad), min(im.width, xs.max() + pad), max(0, ys.min() - pad), min(im.height, ys.max() + pad)
    side = max(x1 - x0, y1 - y0)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.paste(im.crop((x0, y0, x1, y1)), ((side - (x1 - x0)) // 2, (side - (y1 - y0)) // 2))
    return sq


def key_edge_white(img, light=200):
    """remove only the white connected to the image border (inner sparkles stay); light glow pixels near the
    background become semi-transparent with their colour un-mixed from white"""
    from collections import deque
    a = np.asarray(img.convert('RGB')).astype(np.float32)
    mn = a.min(axis=2); H, W = mn.shape
    seen = np.zeros((H, W), bool); q = deque()
    for x in range(W):
        for y in (0, H - 1):
            if mn[y, x] > light and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    for y in range(H):
        for x in (0, W - 1):
            if mn[y, x] > light and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = y + dy, x + dx
            if 0 <= yy < H and 0 <= xx < W and not seen[yy, xx] and mn[yy, xx] > light: seen[yy, xx] = True; q.append((yy, xx))
    alpha = np.ones((H, W), np.float32)
    alpha[seen] = np.clip((255 - mn[seen]) / (255 - light), 0, 1)
    al = np.maximum(alpha, 1e-3)[..., None]
    rgb = np.clip((a - 255 * (1 - al)) / al, 0, 255)
    return Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), 'RGBA')


def icon(src, dst, size=256, edge_only=False):
    im = key_edge_white(Image.open(src)) if edge_only else key_white(Image.open(src).convert('RGB'))
    crop_alpha(im).resize((size, size), Image.LANCZOS).save(dst, 'WEBP', quality=90, method=6)


def lintel(src, dst, aspect=6.5, h=256):
    """keep both carved ends, tile the plain middle to reach the banner's aspect"""
    im = Image.open(src).convert('RGB')
    im = im.resize((int(im.width * h / im.height), h), Image.LANCZOS)
    end = int(h * 1.1)
    left, right, mid = im.crop((0, 0, end, h)), im.crop((im.width - end, 0, im.width, h)), im.crop((end, 0, im.width - end, h))
    W = int(h * aspect)
    canvas = Image.new('RGB', (W, h))
    canvas.paste(left, (0, 0)); canvas.paste(right, (W - end, 0))
    x = end
    while x < W - end:
        canvas.paste(mid.crop((0, 0, min(mid.width, W - end - x), h)), (x, 0)); x += mid.width
    canvas.save(dst, 'WEBP', quality=86, method=6)


def crystal(src, dst):
    im = Image.open(src).convert('RGB')
    im.resize((1024, int(1024 * im.height / im.width)), Image.LANCZOS).save(dst, 'WEBP', quality=86, method=6)


def main():
    d = sys.argv[1]
    crystal(os.path.join(d, 'crystal.png'), out('gate', 'crystal.webp'))
    lintel(os.path.join(d, 'lintel.png'), out('gate', 'lintel.webp'))
    icon(os.path.join(d, 'gem.png'), out('ui', 'gem.webp'), edge_only=True)
    icon(os.path.join(d, 'badge.png'), out('ui', 'badge.webp'))
    for p in ('gate/crystal.webp', 'gate/lintel.webp', 'ui/gem.webp', 'ui/badge.webp'):
        f = out(*p.split('/')); print(p, os.path.getsize(f), Image.open(f).size)


if __name__ == '__main__':
    main()
