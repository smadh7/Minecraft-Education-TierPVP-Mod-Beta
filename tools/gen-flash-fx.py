#!/usr/bin/env python3
"""V2.10 Victory Flash screen-effect frames (resource pack textures).

Pre-renders the "anime edit" look (neon strips, impact frame, silhouette,
geometric shards, finish frame) into flat PNG frames that the resource pack
HUD shows full-screen (packs/TierPVP_RP/ui/hud_screen.json, "tpvp_flash_fx").
Minecraft cannot run HTML/CSS, so the look is baked here once.

    pip install pillow
    python3 tools/gen-flash-fx.py            # writes packs/TierPVP_RP/textures/tpvp_fx/*.png
    python3 tools/gen-flash-fx.py --preview  # + docs/flash-fx-preview.png (contact sheet)

Deterministic (fixed random seed), so re-running gives identical files.
The silhouettes are a generic blocky player shape: scripts cannot read a
player's skin, so the real defeated player can't be drawn into a texture.
"""
import math
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "packs", "TierPVP_RP", "textures", "tpvp_fx")
W, H = 512, 288

YELLOW = (255, 226, 0)
PINK = (255, 46, 164)
PURPLE = (150, 66, 255)
CYAN = (0, 226, 255)
RED = (255, 44, 58)
WHITE = (255, 255, 255)
BLACK = (0, 0, 0)
NEON = [YELLOW, PINK, PURPLE, CYAN, RED, WHITE]


def canvas():
    return Image.new("RGBA", (W, H), (0, 0, 0, 0))


def band(d, x0, width, slant, color, alpha=255):
    """A diagonal band across the whole height: bottom edge shifted by `slant`."""
    d.polygon([(x0, 0), (x0 + width, 0), (x0 + width - slant, H), (x0 - slant, H)], fill=color + (alpha,))


def rot_rect(cx, cy, w, h, ang, pivot=(0.5, 0.0)):
    """Rectangle w x h rotated by ang (deg) around a pivot given in its own units (0..1)."""
    px, py = pivot[0] * w, pivot[1] * h
    pts = [(-px, -py), (w - px, -py), (w - px, h - py), (-px, h - py)]
    a = math.radians(ang)
    ca, sa = math.cos(a), math.sin(a)
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]


POSES = {
    # limb angles in degrees from "hanging straight down", positive = swung outwards; tilt rotates the whole body around the hips
    "fall": {"tilt": -55, "head": 22, "arm_r": 150, "arm_l": 105, "leg_r": 30, "leg_l": 12},
    "win": {"tilt": 0, "head": -6, "arm_r": 165, "arm_l": 28, "leg_r": 12, "leg_l": 12},
}


def humanoid(pose, cx, cy, u):
    """Blocky player silhouette polygons (head 8, body 8x12, limbs 4x12 units), built on a skeleton."""
    P = POSES[pose]
    ta = math.radians(P["tilt"])
    ct, st = math.cos(ta), math.sin(ta)

    def world(x, y):  # figure space (hip = 0,0, y down) -> image
        return (cx + (x * ct - y * st) * u, cy + (x * st + y * ct) * u)

    def part(px, py, w, h, ang, up=False):
        """Rectangle hanging from pivot (px,py) (or standing on it when up=True), rotated by ang."""
        a = math.radians(ang)
        ca, sa = math.cos(a), math.sin(a)
        y0, y1 = (-h, 0) if up else (0, h)
        pts = [(-w / 2, y0), (w / 2, y0), (w / 2, y1), (-w / 2, y1)]
        return [world(px + x * ca - y * sa, py + x * sa + y * ca) for x, y in pts]

    return [
        part(0, 0, 8, 12, 0, up=True),  # body: hips -> neck
        part(0, -12.5, 9, 9, P["head"], up=True),  # head on the neck
        part(6, -12, 4, 12, -P["arm_r"]),  # arms hang from the shoulders
        part(-6, -12, 4, 12, P["arm_l"]),
        part(2, 0, 4, 12, -P["leg_r"]),
        part(-2, 0, 4, 12, P["leg_l"]),
    ]


def silhouette(img, pose, cx, cy, u, rim=3):
    """Black silhouette with a white rim light (drawn on a mask, then outlined)."""
    mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(mask)
    for p in humanoid(pose, cx, cy, u):
        md.polygon(p, fill=255)
    outline = mask.filter(ImageFilter.MaxFilter(rim * 2 + 1))
    img.paste(Image.new("RGBA", img.size, WHITE + (255,)), (0, 0), outline)
    img.paste(Image.new("RGBA", img.size, BLACK + (255,)), (0, 0), mask)


FONT = {
    "V": ["10001", "10001", "10001", "10001", "01010", "01010", "00100"],
    "I": ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    "C": ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
}


def pixel_text(d, text, x, y, px, color, skew=0.0):
    for i, ch in enumerate(text):
        g = FONT[ch]
        for r, row in enumerate(g):
            for c, bit in enumerate(row):
                if bit == "1":
                    ox = x + (i * 6 + c) * px - r * px * skew
                    oy = y + r * px
                    d.polygon([(ox, oy), (ox + px, oy), (ox + px - px * skew, oy + px), (ox - px * skew, oy + px)], fill=color + (255,))


# -----------------------------------------------------------------------------
def f_solid_black():
    return Image.new("RGBA", (8, 8), BLACK + (255,))


def f_cut(side):
    """Diagonal wipe: a black wedge with a neon edge (cut_a covers more, cut_b opens)."""
    img = canvas()
    d = ImageDraw.Draw(img)
    edge = W * (0.62 if side == "a" else 0.30)
    slant = 120
    if side == "a":
        d.polygon([(0, 0), (edge + slant / 2, 0), (edge - slant / 2, H), (0, H)], fill=BLACK + (255,))
        for i, col in enumerate([PINK, YELLOW, CYAN]):
            band(d, edge + slant / 2 + 6 + i * 14, 8, slant, col)
    else:
        d.polygon([(W, 0), (W - edge + slant / 2, 0), (W - edge - slant / 2, H), (W, H)], fill=BLACK + (255,))
        for i, col in enumerate([CYAN, PURPLE, PINK]):
            band(d, W - edge + slant / 2 - 14 - i * 14, 8, slant, col)
    return img


def f_impact():
    """Impact frame: black/white speed lines from the edges, the centre stays clear."""
    rnd = random.Random(7)
    img = canvas()
    d = ImageDraw.Draw(img)
    cx, cy = W / 2, H / 2
    n = 64
    for i in range(n):
        a0 = (i / n) * math.tau
        a1 = a0 + math.tau / n * (0.35 + rnd.random() * 0.4)
        inner = 0.42 + rnd.random() * 0.22
        col = WHITE if i % 2 == 0 else BLACK
        if i % 9 == 4:
            col = RED
        r_out = 2.0
        pts = [
            (cx + math.cos(a0) * W * r_out, cy + math.sin(a0) * H * r_out),
            (cx + math.cos(a1) * W * r_out, cy + math.sin(a1) * H * r_out),
            (cx + math.cos((a0 + a1) / 2) * W / 2 * inner, cy + math.sin((a0 + a1) / 2) * H / 2 * inner),
        ]
        d.polygon(pts, fill=col + (235,))
    # dark vignette ring under the lines
    ring = canvas()
    rd = ImageDraw.Draw(ring)
    for k in range(18):
        t = k / 17
        rd.ellipse([-W * (0.1 + t * 0.4), -H * (0.1 + t * 0.4), W * (1.1 + t * 0.4), H * (1.1 + t * 0.4)], outline=BLACK + (int(70 + t * 120),), width=14)
    return Image.alpha_composite(ring, img)


def f_neon(phase):
    """Six diagonal neon strips sweeping left -> right (phase 0, 1, 2)."""
    img = canvas()
    d = ImageDraw.Draw(img)
    base = [-10, 170, 350][phase]
    widths = [34, 16, 26, 40, 14, 8]
    x = base
    for col, wdt in zip(NEON, widths):
        band(d, x, wdt, 160, col, 235)
        x += wdt + 9
    # thin white speed streaks along the strips
    rnd = random.Random(11 + phase)
    for _ in range(14):
        y = rnd.randrange(0, H)
        x0 = base - 40 + rnd.randrange(0, 260) - y * 160 / H
        d.line([(x0, y), (x0 + 60 + rnd.randrange(0, 80), y)], fill=WHITE + (200,), width=1)
    return img


def f_silhouette():
    """The defeated player as a black silhouette on neon diagonals (short, ~0.4 s)."""
    img = canvas()
    d = ImageDraw.Draw(img)
    x = -200
    i = 0
    while x < W + 200:
        col = NEON[i % len(NEON)]
        wdt = [46, 22, 34, 52, 18, 12][i % 6]
        band(d, x, wdt, 200, col, 238)
        x += wdt
        i += 1
    # two black diagonal cut bars
    band(d, 60, 26, 200, BLACK)
    band(d, 400, 18, 200, BLACK)
    silhouette(img, "fall", W * 0.52, H * 0.62, 6.0, rim=3)
    return img


def f_shards(phase):
    """Geometric transition: black triangles with neon edges flying apart."""
    rnd = random.Random(23 + phase)
    img = canvas()
    d = ImageDraw.Draw(img)
    n = 26 if phase == 0 else 14
    for _ in range(n):
        side = rnd.random()
        if phase == 0:
            cx = rnd.random() * W
            cy = rnd.random() * H
            s = 40 + rnd.random() * 70
        else:  # pushed out to the edges, smaller
            ang = rnd.random() * math.tau
            cx = W / 2 + math.cos(ang) * W * (0.42 + rnd.random() * 0.2)
            cy = H / 2 + math.sin(ang) * H * (0.42 + rnd.random() * 0.2)
            s = 24 + rnd.random() * 40
        a = rnd.random() * math.tau
        pts = [(cx + math.cos(a + k * 2.2 + rnd.random() * 0.5) * s, cy + math.sin(a + k * 2.2 + rnd.random() * 0.5) * s) for k in range(3)]
        col = NEON[int(side * len(NEON)) % len(NEON)]
        d.polygon(pts, fill=BLACK + (245,), outline=col + (255,))
        d.line(pts + [pts[0]], fill=col + (255,), width=2)
    return img


def f_finish():
    """Finishing frame: neon corner wedges, victory pose silhouette, VICTORY."""
    img = canvas()
    d = ImageDraw.Draw(img)
    for i, col in enumerate([YELLOW, PINK, PURPLE]):
        o = 150 - i * 34
        d.polygon([(0, 0), (o + 70, 0), (0, o)], fill=col + (240,))
    for i, col in enumerate([CYAN, RED, WHITE]):
        o = 150 - i * 34
        d.polygon([(W, H), (W - o - 70, H), (W, H - o)], fill=col + (240,))
    d.polygon([(0, 0), (40, 0), (0, 40)], fill=BLACK + (255,))
    d.polygon([(W, H), (W - 40, H), (W, H - 40)], fill=BLACK + (255,))
    # thin neon frame
    for i, col in enumerate([PINK, CYAN]):
        d.rectangle([6 + i * 4, 6 + i * 4, W - 7 - i * 4, H - 7 - i * 4], outline=col + (230,), width=2)
    silhouette(img, "win", W * 0.80, H * 0.66, 4.4, rim=2)
    pixel_text(d, "VICTORY", 30 + 3, 196 + 3, 6, PINK, skew=0.35)
    pixel_text(d, "VICTORY", 30, 196, 6, WHITE, skew=0.35)
    return img


FRAMES = {
    "solid_black": f_solid_black,
    "cut_a": lambda: f_cut("a"),
    "cut_b": lambda: f_cut("b"),
    "impact": f_impact,
    "neon_a": lambda: f_neon(0),
    "neon_b": lambda: f_neon(1),
    "neon_c": lambda: f_neon(2),
    "silhouette": f_silhouette,
    "shard_a": lambda: f_shards(0),
    "shard_b": lambda: f_shards(1),
    "finish": f_finish,
}


def main():
    os.makedirs(OUT, exist_ok=True)
    made = {}
    for name, fn in FRAMES.items():
        img = fn()
        img.save(os.path.join(OUT, f"{name}.png"), optimize=True)
        made[name] = img
    print(f"wrote {len(made)} frames to {os.path.relpath(OUT, ROOT)}")
    if "--preview" in sys.argv:
        order = ["cut_a", "cut_b", "impact", "neon_a", "neon_b", "neon_c", "silhouette", "shard_a", "shard_b", "finish"]
        cols = 2
        rows = math.ceil(len(order) / cols)
        sheet = Image.new("RGBA", (W * cols + 8 * (cols + 1), H * rows + 8 * (rows + 1)), (30, 30, 30, 255))
        for i, name in enumerate(order):
            bg = Image.new("RGBA", (W, H), (0, 0, 0, 255))
            bd = ImageDraw.Draw(bg)
            for y in range(H):  # stand-in for the game view: sky + grass
                c = (110, 160, 230) if y < H * 0.6 else (90, 150, 70)
                bd.line([(0, y), (W, y)], fill=c + (255,))
            bars = Image.new("RGBA", (W, H), (0, 0, 0, 0))
            brd = ImageDraw.Draw(bars)
            brd.rectangle([0, 0, W, int(H * 0.09)], fill=BLACK + (255,))
            brd.rectangle([0, H - int(H * 0.09), W, H], fill=BLACK + (255,))
            fr = Image.alpha_composite(Image.alpha_composite(bg, made[name]), bars)
            sheet.paste(fr, (8 + (i % cols) * (W + 8), 8 + (i // cols) * (H + 8)))
        p = os.path.join(ROOT, "docs", "flash-fx-preview.png")
        sheet.convert("RGB").save(p, optimize=True)
        print(f"wrote {os.path.relpath(p, ROOT)}")


if __name__ == "__main__":
    main()
