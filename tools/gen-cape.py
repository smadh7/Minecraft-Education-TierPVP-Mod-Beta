#!/usr/bin/env python3
"""V2.12 CAPE cosmetic textures (deterministic): the worn cape (64x32, box UV of
geometry.tpvp_cape) and the 16x16 item icon.

    pip install pillow
    python3 tools/gen-cape.py
"""
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "packs", "TierPVP_RP", "textures", "tpvp_items")
CLOTH, SHADE, TRIM = (238, 236, 228), (206, 202, 192), (96, 60, 140)


def main():
    os.makedirs(OUT, exist_ok=True)
    tex = Image.new("RGBA", (64, 32), (0, 0, 0, 0))
    d = ImageDraw.Draw(tex)
    # cape cube (10x16x1 at uv 0,0): every face cloth, folds as darker columns, purple hem
    d.rectangle([0, 0, 21, 16], fill=CLOTH)
    for x in (3, 7, 14, 18):
        d.line([(x, 1), (x, 16)], fill=SHADE)
    d.line([(0, 16), (21, 16)], fill=TRIM)
    # shoulder pads (3x2.5x5 at uv 22,0)
    d.rectangle([22, 0, 37, 7], fill=CLOTH)
    d.line([(22, 7), (37, 7)], fill=SHADE)
    tex.save(os.path.join(OUT, "cape.png"), optimize=True)
    icon = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(icon)
    d.polygon([(4, 2), (11, 2), (14, 14), (1, 14)], fill=CLOTH, outline=SHADE)
    d.rectangle([3, 1, 12, 3], fill=CLOTH, outline=SHADE)
    d.line([(1, 14), (14, 14)], fill=TRIM)
    icon.save(os.path.join(OUT, "cape_icon.png"), optimize=True)
    print("cape textures ->", os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
