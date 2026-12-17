"""Dialogue-box portraits (js/ui/narrator.js): small square face crops, 144 px (shown at 72 px, 2x for sharp screens).
   hero: the explorer's front frame (assets/images/sprites/explorer.webp, frame 6), head and shoulders.
   god1..god8: each god's bust (assets/images/gods/godN.webp), the face and crown.
   Local build tool only (Pillow); the outputs in assets/images/ui/portraits/ are committed.
   Run: python3 tools/process_portraits.py"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets/images/ui/portraits')
SIZE = 144

def save(im, name):
    im = im.resize((SIZE, SIZE), Image.LANCZOS)
    path = os.path.join(OUT, name + '.webp')
    im.save(path, 'WEBP', quality=88, method=6)
    print(name, os.path.getsize(path), 'bytes')

os.makedirs(OUT, exist_ok=True)
sheet = Image.open(os.path.join(ROOT, 'assets/images/sprites/explorer.webp')).convert('RGBA')
cw, ch = 267, 669                       # js/content/sprites.js cellW / cellH; frame 6 = column 0, row 1
front = sheet.crop((0, ch, cw, 2 * ch))
save(front.crop((62, 78, 206, 222)), 'hero')
for n in range(1, 9):
    bust = Image.open(os.path.join(ROOT, 'assets/images/gods/god%d.webp' % n)).convert('RGBA')
    w, h = bust.size
    s = int(w * 0.74)                   # the face and crown: the top-centre of the bust
    x0 = (w - s) // 2
    save(bust.crop((x0, int(h * 0.04), x0 + s, int(h * 0.04) + s)), 'god%d' % n)
