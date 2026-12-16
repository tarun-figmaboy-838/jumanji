"""Turn the Figma AI texture sheets (2 x 2 grids) into tileable game textures + normal maps.
usage: python3 tools/process_textures.py <ruins.png> <cloth.png>
writes assets/images/textures/*.jpg (run once; the output is committed, the game never needs this tool)."""
import sys, os
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'images', 'textures')
os.makedirs(OUT, exist_ok=True)

def quadrants(path, inset=14):
    im = Image.open(path).convert('RGB'); W, H = im.size
    hw, hh = W // 2, H // 2
    return [im.crop((x + inset, y + inset, x + hw - inset, y + hh - inset)) for y in (0, hh) for x in (0, hw)]

def tileable(im, size=512):
    im = im.resize((size, size), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32)
    sh = np.roll(np.roll(a, size // 2, 0), size // 2, 1)
    yy, xx = np.mgrid[0:size, 0:size] / (size - 1)
    w = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy)) * 2  # 0 at edges, 1 at centre
    w = np.clip((w - 0.08) / 0.5, 0, 1)[..., None]
    w = w * w * (3 - 2 * w)
    return Image.fromarray((a * w + sh * (1 - w)).clip(0, 255).astype(np.uint8))

def normal_map(im, strength=2.2):
    g = np.asarray(im.convert('L').filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255
    dx = (np.roll(g, -1, 1) - np.roll(g, 1, 1)) * strength
    dy = (np.roll(g, -1, 0) - np.roll(g, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(g)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))

def save(im, name, q=84):
    p = os.path.join(OUT, name); im.save(p, 'JPEG', quality=q, optimize=True, progressive=True); print(p, os.path.getsize(p))

ruins, cloth = sys.argv[1], sys.argv[2]
for im, name in zip(quadrants(ruins), ['stone', 'carve', 'paving', 'brick']):
    t = tileable(im); save(t, name + '.jpg'); save(normal_map(t), name + '_n.jpg', 80)
for im, name in zip(quadrants(cloth), ['ikat', 'linen', 'canvas', 'leather']):
    save(tileable(im, 256), name + '.jpg', 82)
