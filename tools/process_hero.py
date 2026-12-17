#!/usr/bin/env python3
"""Turn the Figma AI hero strips into the explorer sprite atlas (build-time only; outputs are committed).

  python3 tools/process_hero.py <figma_dir>

<figma_dir> holds two strips on a white background, 6 full-body figures each, the same hero:
  back.png   seen from behind: idle, walk (left contact, left passing, right contact, right passing), reach up
  front.png  seen from the front: idle, walk (right contact, left passing, left contact, right passing), cheer

Writes assets/images/sprites/explorer.webp (6 x 2 cells: row 0 back, row 1 front) and the SPRITES table in
js/content/sprites.js (the TIGER table there is kept). Every frame is centred on the torso (not on its bounding
box, which swings with the arms and legs) and stands on one baseline, so the walk never wobbles or tilts.
"""
import json, os, re, sys
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HEIGHT_M = 1.78          # the hero's height in metres (head top); the eye sits near route.EYE
PAD = 6                  # transparent margin around each cell's figure
# strip order -> what each figure is (see the docstring); the walk cycles list atlas cells in playback order
BACK_WALK = [1, 4, 3, 2]   # left contact -> right passing -> right contact -> left passing
FRONT_WALK = [1, 2, 3, 4]  # right contact -> left passing -> left contact -> right passing


def flood(mask, seeds):
    out = np.zeros_like(mask)
    q = deque()
    for y, x in seeds:
        if mask[y, x] and not out[y, x]: out[y, x] = True; q.append((y, x))
    H, W = mask.shape
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not out[ny, nx]:
                out[ny, nx] = True; q.append((ny, nx))
    return out


def key_white(img):
    """white background -> alpha. Flood from the border through near-white; enclosed white pockets (between an arm
    and the body) are background too, but not eye whites or teeth (small, or in the head). Soft anti-aliased rim with
    the white un-mixed from the edge colour, so no light fringe shows on dark walls."""
    a = np.asarray(img.convert('RGB')).astype(np.float32)
    H, W, _ = a.shape
    mn, mx = a.min(2), a.max(2)
    whiteish = (mn >= 228) & ((mx - mn) <= 30)
    seeds = [(0, x) for x in range(W)] + [(H - 1, x) for x in range(W)] + [(y, 0) for y in range(H)] + [(y, W - 1) for y in range(H)]
    bg = flood(whiteish, seeds)
    fg_rows = np.where((~bg).any(1))[0]
    strict = (mn >= 226) & ((mx - mn) <= 18) & ~bg
    seen = np.zeros_like(strict)
    for sy, sx in zip(*np.where(strict)):
        if seen[sy, sx]: continue
        comp = flood(strict & ~seen, [(sy, sx)]); seen |= comp
        ys, xs = np.where(comp)
        if len(ys) < 8: continue
        # the head: the top ~20% of the figure this pocket belongs to (column band) keeps its whites
        col = (~bg)[:, max(0, xs.min() - 40):xs.max() + 40]
        rows = np.where(col.any(1))[0]
        top, bot = (rows.min(), rows.max()) if len(rows) else (0, H)
        if ys.mean() < top + (bot - top) * 0.2: continue
        bg |= comp
    # stray specks: any blob of the foreground far smaller than a figure is background
    fg = ~bg; seen2 = np.zeros_like(fg)
    for sy, sx in zip(*np.where(fg)):
        if seen2[sy, sx]: continue
        comp = flood(fg & ~seen2, [(sy, sx)]); seen2 |= comp
        if comp.sum() < 400: bg |= comp
    alpha = np.where(bg, 0.0, 255.0)
    # the rim: every figure is drawn with a bold dark outline, so a pixel near the background is that outline
    # blended with white. Its coverage is how dark it is (not a guess from its whiteness), which leaves no light
    # line around the silhouette; the band is 3 px wide, the whole anti-aliased step of the art
    ring = (np.asarray(Image.fromarray(bg.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(7))) > 0) & ~bg
    INK = 34.0                                   # the outline's darkest channel
    cov = np.clip((255 - mn) / (255 - INK), 0, 1)
    alpha[ring] = 255 * cov[ring]
    # pure-white specks right at the edge (art noise) go too
    alpha[(alpha < 20)] = 0
    af = alpha / 255.0
    rgb = np.clip((a - (1 - af[..., None]) * 255) / np.maximum(af, 0.05)[..., None], 0, 255)
    rgb[bg] = 0
    return Image.fromarray(np.dstack([rgb, alpha]).astype(np.uint8))


def runs(v, min_gap):
    out, s = [], None
    for i, b in enumerate(v):
        if b and s is None: s = i
        if not b and s is not None: out.append([s, i]); s = None
    if s is not None: out.append([s, len(v)])
    merged = []
    for r in out:
        if merged and r[0] - merged[-1][1] < min_gap: merged[-1][1] = r[1]
        else: merged.append(r)
    return [r for r in merged if r[1] - r[0] > 30]


def figures(rgba):
    A = np.asarray(rgba)[..., 3] > 40
    cols = runs(A.any(0), 2)
    # two figures that nearly touch (the cheer's raised arm): split the wide run at its thinnest column
    med = float(np.median([c[1] - c[0] for c in cols]))
    split = []
    for c in cols:
        w = c[1] - c[0]
        if w > 1.6 * med:
            colsum = A[:, c[0]:c[1]].sum(0)
            lo, hi = int(w * 0.3), int(w * 0.7)
            k = c[0] + lo + int(np.argmin(colsum[lo:hi]))
            split += [[c[0], k], [k, c[1]]]
        else: split.append(c)
    cols = split
    assert len(cols) == 6, f'expected 6 figures, got {len(cols)}'
    out = []
    for x0, x1 in cols:
        sub = A[:, x0:x1]
        ys = np.where(sub.any(1))[0]
        out.append({'x0': x0, 'x1': x1, 'y0': int(ys[0]), 'y1': int(ys[-1]) + 1})
    # torso centre: the band from 40% to 72% of the standing height above the feet (shoulders to belt), which
    # does not move with the legs, and is the same band for the reach and cheer poses
    stand = float(np.median([f['y1'] - f['y0'] for f in out[1:5]]))
    for f in out:
        b0, b1 = int(f['y1'] - stand * 0.72), int(f['y1'] - stand * 0.40)
        xs = np.where(A[b0:b1, f['x0']:f['x1']])[1]
        lo, hi = np.percentile(xs, 3), np.percentile(xs, 97)   # the trunk, not a swinging hand
        f['cx'] = f['x0'] + float((lo + hi) / 2)
    return out, stand, A


def main(src):
    strips = []
    for name in ('back', 'front'):
        rgba = key_white(Image.open(os.path.join(src, name + '.png')))
        figs, stand, A = figures(rgba)
        strips.append((rgba, figs, stand, A))
    stand = float(np.mean([s[2] for s in strips]))
    # one scale for both strips: standing figures the same height
    frames = []
    for rgba, figs, sh, A in strips:
        k = stand / sh
        for f in figs:
            crop = rgba.crop((f['x0'], f['y0'], f['x1'], f['y1']))
            if abs(k - 1) > 1e-3: crop = crop.convert('RGBa').resize((round(crop.width * k), round(crop.height * k)), Image.LANCZOS).convert('RGBA')
            frames.append({'img': crop, 'cx': (f['cx'] - f['x0']) * k, 'h': crop.height})
    half = max(max(f['cx'], f['img'].width - f['cx']) for f in frames)
    cw = int(np.ceil(half * 2)) + PAD * 2
    ch = max(f['h'] for f in frames) + PAD * 2
    cols_n, rows_n = 6, 2
    atlas = Image.new('RGBA', (cw * cols_n, ch * rows_n), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        px = (i % cols_n) * cw + int(round(cw / 2 - f['cx']))
        py = (i // cols_n) * ch + (ch - PAD - f['h'])          # feet on the cell baseline
        atlas.alpha_composite(f['img'], (px, py))
    dst = os.path.join(ROOT, 'assets/images/sprites/explorer.webp')
    atlas.save(dst, 'WEBP', quality=90, method=6, alpha_quality=100)
    # finale points in the back reach cell (5), in cell pixels from the top-left: where the raised hands are (the gem
    # floats between them) and where the belt is (the gem light stays on the arms and shoulders, not the trousers)
    a = np.asarray(atlas)[..., 3] > 128
    rc = a[0:ch, 5 * cw:6 * cw]
    top = int(np.where(rc.any(1))[0][0])
    hand_rows = rc[top:top + int(stand * 0.12)]
    hx = np.where(hand_rows.any(0))[0]
    hand = [round(float((hx.min() + hx.max()) / 2), 1), round(top + stand * 0.07, 1)]
    belt = round(ch - PAD - stand * 0.52, 1)
    data = {
        'w': atlas.width, 'h': atlas.height, 'cellW': cw, 'cellH': ch, 'cols': cols_n, 'rows': rows_n, 'baseline': PAD,
        'figureH': int(round(stand)), 'heightM': HEIGHT_M, 'walkPhase': 0.25,
        'clips': {'backIdle': [0], 'backWalk': BACK_WALK, 'backReach': [5], 'frontIdle': [6], 'frontWalk': [6 + i for i in FRONT_WALK], 'frontCheer': [11]},
        'reachHand': hand, 'beltY': belt,
    }
    path = os.path.join(ROOT, 'js/content/sprites.js')
    js = open(path).read()
    line = 'export const SPRITES = ' + json.dumps(data) + ';'
    js, n = re.subn(r'^export const SPRITES = .*;$', line.replace('\\', '\\\\'), js, count=1, flags=re.M)
    assert n == 1, 'SPRITES line not found in js/content/sprites.js'
    js = js.replace('// Generated by tools/process_sprites.py', '// Generated by tools/process_hero.py (SPRITES) and tools/process_sprites.py (TIGER)', 1)
    open(path, 'w').write(js)
    print(dst, atlas.size, os.path.getsize(dst) // 1024, 'KB', {k: v for k, v in data.items() if k != 'clips'})


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '.')
