"""
Packs the Blender renders into web assets (run with a Python that has Pillow):

    python3 blender/pack.py <render-dir>

<render-dir> holds stadium_full.png and frames/ (from stadium.py and athletes.py).
Writes public/arena/stadium.webp, public/arena/<team>-<pose>.webp and
src/components/arena-meta.json.
"""

import json, os, sys
from PIL import Image, ImageChops, ImageFilter

SRC = sys.argv[1]
APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(APP, "public", "arena")
os.makedirs(OUT, exist_ok=True)
DURATIONS = {"pull": 0.75, "idle": 2.4, "cheer": 0.7, "slump": 2.8}

# ---- stadium: blur the stands (fake depth of field), bloom, vignette
img = Image.open(os.path.join(SRC, "stadium_full.png")).convert("RGB")
W, H = img.size
board = int(H * 288 / 440)  # LED board top edge; everything above is stands
blurred = img.filter(ImageFilter.GaussianBlur(H * 0.0045))
mask = Image.new("L", (W, H), 0)
fade = int(H * 0.05)
for y in range(H):
    v = 255 if y < board - fade else max(0, int(255 * (board - y) / fade))
    mask.paste(v, (0, y, W, y + 1))
img = Image.composite(blurred, img, mask)

lum = img.convert("L").point(lambda v: 255 if v > 200 else int(v * v / 200 / 1.2) if v > 120 else 0)
bright = Image.composite(img, Image.new("RGB", img.size), lum)
bloom = bright.filter(ImageFilter.GaussianBlur(H * 0.02))
bloom2 = bright.filter(ImageFilter.GaussianBlur(H * 0.006))
# ImageChops.add divides by `scale`; weight the glow layers first instead
img = ImageChops.add(img, bloom.point(lambda v: int(v * 0.55)))
img = ImageChops.add(img, bloom2.point(lambda v: int(v * 0.4)))
# darken the floor toward the bottom edge so the players read against it
floor = Image.new("L", (W, H), 255)
top = int(H * 345 / 440)
for y in range(top, H):
    floor.paste(int(255 - 110 * (y - top) / (H - top)), (0, y, W, y + 1))
img = Image.composite(img, Image.new("RGB", img.size), floor)

vig = Image.radial_gradient("L").resize((W, H)).point(lambda v: int(255 - v * 0.4))
img = Image.composite(img, Image.new("RGB", img.size), vig)
img.save(os.path.join(OUT, "stadium.webp"), quality=86, method=6)

# ---- athletes: one horizontal strip per team and pose
meta = json.load(open(os.path.join(SRC, "frames", "meta.json")))
for team in ("a", "b"):
    for pose, pm in meta["poses"].items():
        n = pm["frames"]
        frames = [Image.open(os.path.join(SRC, "frames", f"{team}_{pose}_{i:02d}.png")) for i in range(n)]
        fw, fh = frames[0].size
        sheet = Image.new("RGBA", (fw * n, fh))
        for i, f in enumerate(frames):
            sheet.paste(f, (i * fw, 0))
        sheet.save(os.path.join(OUT, f"{team}-{pose}.webp"), quality=84, method=6, alpha_quality=90)
for pose in meta["poses"]:
    meta["poses"][pose]["dur"] = DURATIONS[pose]
with open(os.path.join(APP, "src", "components", "arena-meta.json"), "w") as fh:
    json.dump(meta, fh, indent=1)
print("packed into", OUT)
