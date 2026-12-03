#!/usr/bin/env python3
"""V2.11 Victory Flash screen-effect frames + particle textures (resource pack).

Every Victory Flash has its OWN art set: palette, background, silhouette
actions that follow that flash's real choreography (flashscript.js), impact
frames in its own style and its own finish. Minecraft cannot run HTML/CSS,
so the look is pre-rendered here into flat PNGs that the resource-pack HUD
shows (packs/TierPVP_RP/ui/hud_screen.json, "tpvp_flash_fx"); the script
switches frames through the title channel (flashfx.js). Several frames are
TRANSPARENT overlays (speed lines, cracks, vignettes) so the real in-game
scene - camera, animations, particles, the real train - stays visible.

    pip install pillow
    python3 tools/gen-flash-fx.py            # textures + tests/fixtures/flash-fx-stats.json
    python3 tools/gen-flash-fx.py --preview  # + docs/flash-fx-preview.png (contact sheet)

Deterministic (fixed seeds): re-running gives identical files.
Silhouettes are generic blocky figures: scripts cannot read a player's skin.

Photosensitivity data: for every texture the stats file stores its alpha
cover, alpha-weighted luminance, the fraction of near-white pixels and of
saturated-red pixels. tests/v211-flash.test.mjs uses them to check every
storyboard (no more than 3 flashes per second, no full-white frames, red
frames counted as flashes).
"""
import json
import math
import os
import random
import sys

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "packs", "TierPVP_RP", "textures", "tpvp_fx")
POUT = os.path.join(ROOT, "packs", "TierPVP_RP", "textures", "tpvp_particles")
STATS = os.path.join(ROOT, "tests", "fixtures", "flash-fx-stats.json")
W, H = 512, 288
CX, CY = W // 2, H // 2
WHITE = (255, 255, 255)
BLACK = (0, 0, 0)


# -----------------------------------------------------------------------------
#  Basic drawing helpers
# -----------------------------------------------------------------------------
def canvas(color=None, alpha=0):
    return Image.new("RGBA", (W, H), (color or BLACK) + (alpha,))


def rgba(c, a=255):
    return tuple(c[:3]) + (a,)


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def vgrad(top, bottom, alpha=255):
    img = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        d.line([(0, y), (W, y)], fill=rgba(mix(top, bottom, y / (H - 1)), alpha))
    return img


def rgrad(center, inner, outer, radius, alpha_in=255, alpha_out=255):
    """Radial gradient (inner colour at the centre)."""
    img = Image.new("RGBA", (W, H))
    px = img.load()
    cx, cy = center
    for y in range(H):
        for x in range(W):
            t = min(1.0, math.hypot(x - cx, y - cy) / radius)
            c = mix(inner, outer, t)
            px[x, y] = c + (int(alpha_in + (alpha_out - alpha_in) * t),)
    return img


def over(base, layer):
    base.alpha_composite(layer)
    return base


def glow(img, center, r, color, strength=200, blur=None):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(layer).ellipse([center[0] - r, center[1] - r, center[0] + r, center[1] + r], fill=rgba(color, strength))
    layer = layer.filter(ImageFilter.GaussianBlur(blur or r * 0.6))
    img.alpha_composite(layer)


def speed_lines(img, center, color, n=60, inner=70, outer=700, w=(2, 9), alpha=255, seed=1, gap=0.0):
    """Radial manga speed lines (thin wedges) around a clear centre."""
    r = random.Random(seed)
    d = ImageDraw.Draw(img)
    for i in range(n):
        a = (i / n) * math.tau + r.uniform(-0.04, 0.04)
        if gap and abs(math.sin(a)) < gap:
            continue
        ri = inner + r.uniform(0, inner * 0.8)
        wd = math.radians(r.uniform(*w) / 6)
        p0 = (center[0] + math.cos(a) * ri, center[1] + math.sin(a) * ri)
        p1 = (center[0] + math.cos(a - wd) * outer, center[1] + math.sin(a - wd) * outer)
        p2 = (center[0] + math.cos(a + wd) * outer, center[1] + math.sin(a + wd) * outer)
        d.polygon([p0, p1, p2], fill=rgba(color, alpha))


def par_lines(img, angle_deg, color, n=40, w=(1, 4), alpha=200, seed=2, edges_only=False):
    """Parallel speed lines across the frame (motion direction)."""
    r = random.Random(seed)
    d = ImageDraw.Draw(img)
    a = math.radians(angle_deg)
    dx, dy = math.cos(a), math.sin(a)
    nx, ny = -dy, dx
    for _ in range(n):
        off = r.uniform(-W, W)
        if edges_only and abs(off) < W * 0.28:
            continue
        L = r.uniform(120, 420)
        s = r.uniform(-W, W)
        cx0, cy0 = CX + nx * off + dx * s, CY + ny * off + dy * s
        wd = r.uniform(*w)
        p = [(cx0 - dx * L / 2 + nx * wd, cy0 - dy * L / 2 + ny * wd), (cx0 + dx * L / 2, cy0 + dy * L / 2), (cx0 - dx * L / 2 - nx * wd, cy0 - dy * L / 2 - ny * wd)]
        d.polygon(p, fill=rgba(color, alpha))


def band(img, x0, width, slant, color, alpha=255):
    ImageDraw.Draw(img).polygon([(x0, 0), (x0 + width, 0), (x0 + width - slant, H), (x0 - slant, H)], fill=rgba(color, alpha))


def wipe(c1, c2, c3):
    """Diagonal transition-in panel in the flash's own colours."""
    img = canvas()
    band(img, -40, 300, 150, c1)
    band(img, 230, 30, 150, c2)
    band(img, 270, 330, 150, c3)
    band(img, 255, 8, 150, WHITE, 200)
    return img


def halftone(img, color, step=10, rmax=4, origin=(0, 0), fade=420, alpha=200):
    d = ImageDraw.Draw(img)
    for y in range(0, H + step, step):
        for x in range(0, W + step, step):
            t = max(0.0, 1 - math.hypot(x - origin[0], y - origin[1]) / fade)
            r = rmax * t
            if r > 0.6:
                d.ellipse([x - r, y - r, x + r, y + r], fill=rgba(color, alpha))


def cracks(img, start, color, n=7, length=260, seed=3, width=4, jag=0.5):
    r = random.Random(seed)
    d = ImageDraw.Draw(img)
    for i in range(n):
        a = (i / n) * math.tau + r.uniform(-0.3, 0.3)
        x, y = start
        wd = width
        steps = int(length / 18)
        for _ in range(steps):
            a += r.uniform(-jag, jag)
            nx_, ny_ = x + math.cos(a) * 18, y + math.sin(a) * 18
            d.line([(x, y), (nx_, ny_)], fill=rgba(color), width=max(1, int(wd)))
            if r.random() < 0.18:
                b = a + r.choice([-1, 1]) * r.uniform(0.6, 1.1)
                d.line([(nx_, ny_), (nx_ + math.cos(b) * 30, ny_ + math.sin(b) * 30)], fill=rgba(color), width=max(1, int(wd * 0.6)))
            x, y = nx_, ny_
            wd *= 0.9


def shards(img, colors, n=26, seed=4, center=(CX, CY), spread=1.0, size=(14, 46), alpha=255, hole=0):
    r = random.Random(seed)
    d = ImageDraw.Draw(img)
    for _ in range(n):
        a = r.uniform(0, math.tau)
        dist = hole + r.uniform(0, 300) * spread
        x, y = center[0] + math.cos(a) * dist, center[1] + math.sin(a) * dist * 0.62
        s = r.uniform(*size)
        rot = r.uniform(0, math.tau)
        pts = [(x + math.cos(rot + k * 2.1 + r.uniform(-0.3, 0.3)) * s, y + math.sin(rot + k * 2.1 + r.uniform(-0.3, 0.3)) * s * 0.7) for k in range(3)]
        d.polygon(pts, fill=rgba(r.choice(colors), alpha))


def blocks(img, colors, n=22, seed=5, area=(0, 0, W, H), size=(10, 26), alpha=255):
    """Block-like debris: shaded squares (top lighter, side darker)."""
    r = random.Random(seed)
    d = ImageDraw.Draw(img)
    for _ in range(n):
        s = r.uniform(*size)
        x = r.uniform(area[0], area[2])
        y = r.uniform(area[1], area[3])
        c = r.choice(colors)
        d.polygon([(x, y), (x + s, y), (x + s, y + s), (x, y + s)], fill=rgba(c, alpha))
        d.polygon([(x, y), (x + s, y), (x + s * 0.8, y + s * 0.25), (x + s * 0.2, y + s * 0.25)], fill=rgba(mix(c, WHITE, 0.3), alpha))
        d.polygon([(x + s, y), (x + s, y + s), (x + s * 0.8, y + s * 0.8), (x + s * 0.8, y + s * 0.25)], fill=rgba(mix(c, BLACK, 0.35), alpha))


def vignette(color, inner=0.55, strength=230):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    px = img.load()
    for y in range(H):
        for x in range(W):
            t = math.hypot((x - CX) / (W / 2), (y - CY) / (H / 2))
            a = 0 if t < inner else min(1.0, (t - inner) / (1.25 - inner))
            px[x, y] = rgba(color, int(strength * a * a))
    return img


def corners(img, color, size=70, thick=12):
    d = ImageDraw.Draw(img)
    for sx, sy in [(0, 0), (W, 0), (0, H), (W, H)]:
        fx = 1 if sx == 0 else -1
        fy = 1 if sy == 0 else -1
        y0 = sy + fy * 26  # below / above the letterbox bar
        d.polygon([(sx, y0), (sx + fx * size, y0), (sx + fx * (size - thick), y0 + fy * thick), (sx, y0 + fy * thick)], fill=rgba(color))
        d.polygon([(sx, y0), (sx + fx * thick, y0), (sx + fx * thick, y0 + fy * size * 0.7), (sx, y0 + fy * (size * 0.7 + thick))], fill=rgba(color))


# -----------------------------------------------------------------------------
#  Silhouettes (generic blocky figures on a skeleton)
# -----------------------------------------------------------------------------
# Limb angles in degrees from "hanging straight down"; positive = swung to the
# figure's FRONT (the side it faces). tilt rotates the whole body round the hips.
POSES = {
    "stand": {"tilt": 0, "head": 0, "arm_f": 8, "arm_b": -8, "leg_f": 4, "leg_b": -4},
    "crouch": {"tilt": 28, "head": -20, "arm_f": 40, "arm_b": -50, "leg_f": 55, "leg_b": -30},
    "dash": {"tilt": 42, "head": -30, "arm_f": 70, "arm_b": -110, "leg_f": 50, "leg_b": -60},
    "slash": {"tilt": 10, "head": -5, "arm_f": 160, "arm_b": -40, "leg_f": 30, "leg_b": -25},
    "strike": {"tilt": 25, "head": -15, "arm_f": 95, "arm_b": -70, "leg_f": 45, "leg_b": -35},
    "grab": {"tilt": 8, "head": -6, "arm_f": 115, "arm_b": -30, "leg_f": 20, "leg_b": -18},
    "strain": {"tilt": -6, "head": -8, "arm_f": 145, "arm_b": -45, "leg_f": 28, "leg_b": -26},
    "lifted": {"tilt": -8, "head": 28, "arm_f": 150, "arm_b": 165, "leg_f": 14, "leg_b": -6},
    "choked": {"tilt": -14, "head": 38, "arm_f": 160, "arm_b": 140, "leg_f": 26, "leg_b": -18},
    "stagger": {"tilt": -18, "head": 25, "arm_f": 60, "arm_b": -95, "leg_f": 25, "leg_b": -20},
    "launch": {"tilt": -50, "head": 30, "arm_f": 150, "arm_b": -150, "leg_f": 35, "leg_b": -25},
    "fall": {"tilt": -95, "head": 22, "arm_f": 150, "arm_b": 105, "leg_f": 30, "leg_b": 12},
    "fist_up": {"tilt": -4, "head": -18, "arm_f": 178, "arm_b": -20, "leg_f": 6, "leg_b": -30},
    "dive": {"tilt": 160, "head": -10, "arm_f": 175, "arm_b": 150, "leg_f": 10, "leg_b": -14},
    "sink": {"tilt": -10, "head": 30, "arm_f": 170, "arm_b": 120, "leg_f": 0, "leg_b": 0},
    "kneel": {"tilt": 18, "head": 20, "arm_f": 20, "arm_b": -10, "leg_f": 90, "leg_b": -10},
    "win": {"tilt": 0, "head": -8, "arm_f": 170, "arm_b": -26, "leg_f": 14, "leg_b": -12},
    "guard": {"tilt": 6, "head": -4, "arm_f": 120, "arm_b": 100, "leg_f": 22, "leg_b": -22},
    "look_up": {"tilt": -6, "head": -35, "arm_f": 20, "arm_b": -20, "leg_f": 12, "leg_b": -12},
    "press": {"tilt": 22, "head": 10, "arm_f": 60, "arm_b": -20, "leg_f": 10, "leg_b": -10},
    "panic": {"tilt": -8, "head": 14, "arm_f": 170, "arm_b": 165, "leg_f": 22, "leg_b": -22},
    "aurafarm": {"tilt": -4, "head": -14, "arm_f": 70, "arm_b": 62, "leg_f": 10, "leg_b": -10},
    "spin": {"tilt": -30, "head": 10, "arm_f": 90, "arm_b": 90, "leg_f": 40, "leg_b": -40},
}


def humanoid(pose, cx, cy, u, face=1):
    """Polygons of a blocky player (head 9, body 8x12, limbs 4x12 units). face=1 looks right."""
    P = POSES[pose]
    ta = math.radians(P["tilt"] * face)
    ct, st = math.cos(ta), math.sin(ta)

    def world(x, y):
        x *= face
        return (cx + (x * ct - y * st) * u, cy + (x * st + y * ct) * u)

    def part(px, py, w, h, ang, up=False):
        a = math.radians(-ang)
        ca, sa = math.cos(a), math.sin(a)
        y0, y1 = (-h, 0) if up else (0, h)
        pts = [(-w / 2, y0), (w / 2, y0), (w / 2, y1), (-w / 2, y1)]
        return [world(px + x * ca - y * sa, py + x * sa + y * ca) for x, y in pts]

    return [
        part(0, 0, 8, 12, 0, up=True),
        part(0, -12.5, 9, 9, -P["head"], up=True),
        part(3, -11.5, 4, 12, P["arm_f"]),
        part(-3, -11.5, 4, 12, P["arm_b"]),
        part(1.5, 0, 4, 12, P["leg_f"]),
        part(-1.5, 0, 4, 12, P["leg_b"]),
    ]


def figure(img, pose, cx, cy, u, rim=WHITE, fill=BLACK, rim_w=3, face=1, alpha=255):
    mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(mask)
    for p in humanoid(pose, cx, cy, u, face):
        md.polygon(p, fill=255)
    if rim is not None and rim_w > 0:
        outline = mask.filter(ImageFilter.MaxFilter(rim_w * 2 + 1))
        img.paste(Image.new("RGBA", img.size, rgba(rim, alpha)), (0, 0), outline)
    if alpha < 255:
        mask = mask.point(lambda v: v * alpha // 255)
    img.paste(Image.new("RGBA", img.size, rgba(fill, 255)), (0, 0), mask)


def ghost(img, pose, cx, cy, u, color, alpha=110, face=1):
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    figure(layer, pose, cx, cy, u, rim=None, fill=color, face=face)
    layer.putalpha(layer.getchannel("A").point(lambda v: v * alpha // 255))
    img.alpha_composite(layer)


def blade(img, x0, y0, x1, y1, color=WHITE, w=5):
    d = ImageDraw.Draw(img)
    ang = math.atan2(y1 - y0, x1 - x0)
    nx, ny = -math.sin(ang) * w / 2, math.cos(ang) * w / 2
    d.polygon([(x0 + nx, y0 + ny), (x1, y1), (x0 - nx, y0 - ny)], fill=rgba(color))


# -----------------------------------------------------------------------------
#  5x7 pixel font
# -----------------------------------------------------------------------------
FONT = {
    "A": "01110 10001 10001 11111 10001 10001 10001", "B": "11110 10001 10001 11110 10001 10001 11110",
    "C": "01111 10000 10000 10000 10000 10000 01111", "D": "11110 10001 10001 10001 10001 10001 11110",
    "E": "11111 10000 10000 11110 10000 10000 11111", "F": "11111 10000 10000 11110 10000 10000 10000",
    "G": "01111 10000 10000 10011 10001 10001 01111", "H": "10001 10001 10001 11111 10001 10001 10001",
    "I": "11111 00100 00100 00100 00100 00100 11111", "K": "10001 10010 10100 11000 10100 10010 10001",
    "L": "10000 10000 10000 10000 10000 10000 11111", "M": "10001 11011 10101 10101 10001 10001 10001",
    "N": "10001 11001 10101 10011 10001 10001 10001", "O": "01110 10001 10001 10001 10001 10001 01110",
    "P": "11110 10001 10001 11110 10000 10000 10000", "R": "11110 10001 10001 11110 10100 10010 10001",
    "S": "01111 10000 10000 01110 00001 00001 11110", "T": "11111 00100 00100 00100 00100 00100 00100",
    "U": "10001 10001 10001 10001 10001 10001 01110", "V": "10001 10001 10001 10001 01010 01010 00100",
    "W": "10001 10001 10001 10101 10101 11011 10001", "Y": "10001 10001 01010 00100 00100 00100 00100",
    "Z": "11111 00001 00010 00100 01000 10000 11111", "3": "11110 00001 00001 01110 00001 00001 11110",
    "4": "10010 10010 10010 11111 00010 00010 00010", "7": "11111 00001 00010 00100 01000 01000 01000",
    ":": "00000 00100 00100 00000 00100 00100 00000", "!": "00100 00100 00100 00100 00100 00000 00100",
    "?": "01110 10001 00001 00110 00100 00000 00100", " ": "00000 00000 00000 00000 00000 00000 00000",
    "x": "00000 10001 01010 00100 01010 10001 00000",
    "J": "00111 00010 00010 00010 00010 10010 01100",
}


def text(img, s, cx, y, px, color, skew=0.25, shadow=BLACK):
    d = ImageDraw.Draw(img)
    width = (len(s) * 6 - 1) * px
    x0 = cx - width / 2
    for pass_, col, off in ((0, shadow, px * 0.6), (1, color, 0)):
        if col is None:
            continue
        for i, ch in enumerate(s):
            rows = FONT[ch].split(" ")
            for r, row in enumerate(rows):
                for c, bit in enumerate(row):
                    if bit == "1":
                        ox = x0 + (i * 6 + c) * px - r * px * skew + off
                        oy = y + r * px + off
                        d.polygon([(ox, oy), (ox + px, oy), (ox + px - px * skew, oy + px), (ox - px * skew, oy + px)], fill=rgba(col))


# -----------------------------------------------------------------------------
#  Shared pieces
# -----------------------------------------------------------------------------
def finish_frame(bg_layer, accent, accent2, title, pose="win", sub=None):
    """Finish: own background (semi transparent at the edges), corners, victor, title."""
    img = canvas()
    over(img, bg_layer)
    corners(img, accent)
    figure(img, pose, CX, 150, 3.3, rim=accent2, rim_w=3)
    # V2.13: a slanted accent slash under the title (each flash's own colours)
    d = ImageDraw.Draw(img)
    d.polygon([(CX - 150, 238), (CX + 170, 230), (CX + 160, 236), (CX - 160, 244)], fill=rgba(accent, 200))
    d.polygon([(CX - 120, 246), (CX + 130, 240), (CX + 124, 243), (CX - 126, 249)], fill=rgba(accent2, 170))
    text(img, title, CX, 212, 5 if len(title) <= 10 else 4, WHITE)
    if sub:
        text(img, sub, CX, 250, 2, accent2, skew=0.2)
    return img


def impact(bg, lines, center, seed, victim_pose=None, rim=WHITE, n=70, inner=60, face=-1, u=4.4, vy=None):
    img = canvas(bg, 255)
    speed_lines(img, center, lines, n=n, inner=inner, seed=seed)
    if victim_pose:
        figure(img, victim_pose, center[0], vy or center[1] + 30, u, rim=rim, rim_w=3, face=face)
    return img


# -----------------------------------------------------------------------------
#  Per-flash art (palette, background, action, impacts, finish)
# -----------------------------------------------------------------------------
def art_spark():
    NAVY, GOLD, AMBER, CREAM = (10, 14, 40), (255, 205, 40), (255, 140, 20), (255, 245, 200)
    f = {}
    f["wipe"] = wipe(NAVY, GOLD, AMBER)
    a = vignette(GOLD, 0.55, 210)
    d = ImageDraw.Draw(a)
    r = random.Random(11)
    for i in range(18):  # crackle at the edges
        ang = i / 18 * math.tau
        x, y = CX + math.cos(ang) * 250, CY + math.sin(ang) * 150
        pts = [(x, y)]
        for _ in range(4):
            x += r.uniform(-14, 14) - math.cos(ang) * 10
            y += r.uniform(-14, 14) - math.sin(ang) * 6
            pts.append((x, y))
        d.line(pts, fill=rgba(CREAM, 230), width=2)
    f["charge"] = a
    b = vgrad(NAVY, (30, 30, 80))
    dr = ImageDraw.Draw(b)
    dr.ellipse([CX - 30, 150, CX + 160, 230], outline=rgba(GOLD), width=5)
    glow(b, (CX + 65, 190), 70, GOLD, 120)
    figure(b, "crouch", CX - 120, 205, 3.6, rim=GOLD)
    figure(b, "stand", CX + 70, 196, 3.6, rim=CREAM, face=-1)
    f["ready"] = b
    f["hit"] = impact(BLACK, GOLD, (CX + 40, CY), 12, "stagger", rim=CREAM)
    c = canvas()
    par_lines(c, -90, CREAM, n=46, alpha=170, seed=13, edges_only=True)
    f["lines"] = c
    e = vgrad((20, 20, 60), NAVY)
    de = ImageDraw.Draw(e)
    de.polygon([(CX - 16, H), (CX + 16, H), (CX + 6, 0), (CX - 6, 0)], fill=rgba(GOLD, 220))
    glow(e, (CX, 70), 60, CREAM, 160)
    figure(e, "launch", CX, 110, 3.4, rim=CREAM, face=-1)
    f["launch"] = e
    g = canvas(NAVY, 255)
    speed_lines(g, (CX, 110), GOLD, n=40, inner=20, seed=14, w=(3, 10))
    speed_lines(g, (CX, 110), CREAM, n=22, inner=40, outer=300, seed=15, w=(1, 4))
    glow(g, (CX, 110), 30, CREAM, 230)
    f["burst"] = g
    fb = vignette(NAVY, 0.4, 240)
    speed_lines(fb, (CX, 60), GOLD, n=26, inner=150, seed=16, alpha=150)
    f["fin"] = finish_frame(fb, GOLD, AMBER, "FINAL SPARK")
    return f


def art_blitz():
    CRIM, VIO, INK, PALE = (200, 20, 40), (130, 50, 210), (8, 4, 12), (240, 210, 255)
    f = {"wipe": wipe(INK, CRIM, VIO)}
    for k, n in (("after1", 2), ("after2", 4), ("after3", 6)):
        img = vgrad((40, 6, 20), INK)
        halftone(img, CRIM, step=12, rmax=3, origin=(CX, CY), fade=300, alpha=120)
        for i in range(n):
            ang = i / 6 * math.tau + 0.5
            x, y = CX + math.cos(ang) * 150, 196 + math.sin(ang) * 40
            ghost(img, "dash", x, y, 3.0, VIO, alpha=150 if i < n - 1 else 230, face=1 if math.cos(ang) < 0 else -1)
        figure(img, "stagger", CX, 200, 3.6, rim=CRIM, face=-1)
        f[k] = img
    s = canvas()
    d = ImageDraw.Draw(s)
    r = random.Random(21)
    for _ in range(7):
        x = r.choice([r.uniform(10, 150), r.uniform(360, 500)])
        y = r.uniform(40, 240)
        L = r.uniform(60, 130)
        ang = r.uniform(-0.9, -0.5)
        d.line([(x, y), (x + math.cos(ang) * L, y + math.sin(ang) * L)], fill=rgba(CRIM, 230), width=5)
        d.line([(x, y), (x + math.cos(ang) * L, y + math.sin(ang) * L)], fill=rgba(PALE, 200), width=1)
    f["slashes"] = s
    h = canvas(INK, 255)
    speed_lines(h, (CX, CY), CRIM, n=56, seed=22)
    dh = ImageDraw.Draw(h)
    dh.polygon([(0, 70), (W, 210), (W, 222), (0, 82)], fill=rgba(PALE))
    dh.polygon([(0, 220), (W, 60), (W, 70), (0, 230)], fill=rgba(CRIM))
    figure(h, "stagger", CX, 190, 4.2, rim=PALE, face=-1)
    f["hit"] = h
    l = vgrad(INK, (60, 8, 30))
    par_lines(l, -70, VIO, n=40, alpha=170, seed=23)
    figure(l, "launch", CX + 40, 120, 3.6, rim=CRIM, face=-1)
    ghost(l, "dash", CX - 80, 220, 3.4, VIO, alpha=200)
    f["launch"] = l
    fb = vignette(INK, 0.4, 240)
    halftone(fb, CRIM, step=14, rmax=3, origin=(0, H), fade=260, alpha=150)
    f["fin"] = finish_frame(fb, CRIM, VIO, "AFTERIMAGE")
    return f


def art_clash():
    TEAL, MOSS, ABYSS, ICE = (40, 220, 210), (20, 70, 50), (4, 16, 14), (210, 255, 250)
    f = {"wipe": wipe(ABYSS, TEAL, MOSS)}
    aura = vgrad(ABYSS, (6, 36, 30))
    da = ImageDraw.Draw(aura)
    for i, w in enumerate((150, 110, 74)):
        da.polygon([(CX + 70 - w, H), (CX + 70 + w, H), (CX + 70 + w * 0.5, 0), (CX + 70 - w * 0.5, 0)], fill=rgba(mix(MOSS, TEAL, i / 3), 255))
    figure(aura, "stand", CX + 70, 200, 5.0, rim=TEAL, face=-1)
    figure(aura, "guard", CX - 150, 230, 2.6, rim=ICE)
    blade(aura, CX - 140, 180, CX - 100, 120, ICE, 4)
    f["aura"] = aura
    st = vgrad((8, 30, 26), ABYSS)
    glow(st, (CX, CY), 120, TEAL, 70)
    figure(st, "slash", CX - 20, 230, 5.4, rim=TEAL)
    blade(st, CX + 10, 92, CX + 60, 10, ICE, 7)
    f["stance"] = st
    ey = canvas()
    de = ImageDraw.Draw(ey)
    de.rectangle([0, 26, W, 110], fill=rgba(ABYSS, 235))
    de.rectangle([0, 178, W, 262], fill=rgba(ABYSS, 235))
    de.line([(0, 110), (W, 110)], fill=rgba(TEAL), width=2)
    de.line([(0, 178), (W, 178)], fill=rgba(TEAL), width=2)
    f["eyes"] = ey
    sv = canvas(ABYSS, 255)
    speed_lines(sv, (CX, CY), MOSS, n=50, seed=31)
    ds = ImageDraw.Draw(sv)
    ds.polygon([(CX + 60, 0), (CX + 72, 0), (CX - 60, H), (CX - 72, H)], fill=rgba(ICE))
    figure(sv, "slash", CX - 120, 220, 3.4, rim=TEAL)
    f["sever"] = sv
    sp = canvas(ABYSS, 255)
    left = vgrad(ABYSS, (6, 36, 30))
    dl = ImageDraw.Draw(left)
    dl.polygon([(CX - 120, H), (CX - 10, H), (CX - 30, 0), (CX - 110, 0)], fill=rgba(MOSS))
    dl.polygon([(CX + 20, H), (CX + 140, H), (CX + 120, 0), (CX + 40, 0)], fill=rgba(MOSS))
    over(sp, left)
    ImageDraw.Draw(sp).line([(CX + 6, 0), (CX - 6, H)], fill=rgba(ICE), width=3)
    figure(sp, "stagger", CX + 80, 210, 3.8, rim=TEAL, face=-1)
    f["split"] = sp
    f["hit"] = impact(ABYSS, TEAL, (CX + 30, CY), 32, "fall", rim=ICE, vy=170)
    fb = vignette(ABYSS, 0.4, 240)
    f["fin"] = finish_frame(fb, TEAL, ICE, "SEVERING CLASH" if False else "SEVERED", pose="guard")
    return f


def black_hole(size=150, tilt=0.32, phase=0.0):
    """A 3D-looking black hole: tilted accretion disc (back half behind the
    shadow, front half over it), photon ring, dark core, lensing glow."""
    img = Image.new("RGBA", (size * 2, size * 2), (0, 0, 0, 0))
    c = size
    disc_back = Image.new("RGBA", img.size, (0, 0, 0, 0))
    disc_front = Image.new("RGBA", img.size, (0, 0, 0, 0))
    db, dfr = ImageDraw.Draw(disc_back), ImageDraw.Draw(disc_front)
    for i in range(46, 0, -1):
        t = i / 46
        rx, ry = size * (0.42 + 0.56 * t), size * (0.42 + 0.56 * t) * tilt
        col = mix((255, 236, 200), (120, 40, 220), t)
        a = int(235 * (1 - t) ** 0.6)
        streak = 0.5 + 0.5 * math.sin(i * 1.7 + phase * 6)
        a = int(a * (0.75 + 0.25 * streak))
        db.arc([c - rx, c - ry, c + rx, c + ry], 180, 360, fill=rgba(col, a), width=3)
        dfr.arc([c - rx, c - ry, c + rx, c + ry], 0, 180, fill=rgba(col, a), width=3)
    lens = Image.new("RGBA", img.size, (0, 0, 0, 0))
    dl = ImageDraw.Draw(lens)  # light bent over the top of the shadow
    for i in range(14):
        r = size * (0.36 + i * 0.012)
        dl.arc([c - r, c - r, c + r, c + r], 180 + 10, 360 - 10, fill=rgba(mix((255, 220, 170), (150, 70, 255), i / 14), 140 - i * 8), width=2)
    img.alpha_composite(disc_back.filter(ImageFilter.GaussianBlur(1.2)))
    img.alpha_composite(lens.filter(ImageFilter.GaussianBlur(1.5)))
    halo = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(halo).ellipse([c - size * 0.37, c - size * 0.37, c + size * 0.37, c + size * 0.37], outline=rgba((255, 230, 200), 255), width=3)
    img.alpha_composite(halo.filter(ImageFilter.GaussianBlur(1.0)))
    ImageDraw.Draw(img).ellipse([c - size * 0.34, c - size * 0.34, c + size * 0.34, c + size * 0.34], fill=(0, 0, 0, 255))
    img.alpha_composite(disc_front.filter(ImageFilter.GaussianBlur(1.0)))
    return img


def art_domain():
    VOID, MAG, VIO, STAR = (6, 2, 14), (230, 60, 200), (110, 50, 230), (235, 220, 255)
    f = {"wipe": wipe(VOID, MAG, VIO)}
    for k, sz, ph in (("dome1", 150, 0.0), ("dome2", 118, 0.33), ("dome3", 92, 0.66)):
        img = canvas()
        over(img, vignette(VOID, 0.2, 255))
        r = random.Random(41)
        d = ImageDraw.Draw(img)
        for _ in range(60):
            x, y = r.uniform(0, W), r.uniform(26, H - 26)
            d.point((x, y), fill=rgba(STAR, 200))
        bh = black_hole(sz, phase=ph)
        img.alpha_composite(bh, (CX - sz, 120 - sz))
        figure(img, "look_up", CX - 60, 236, 2.6, rim=MAG)
        figure(img, "spin" if k == "dome1" else "stand", CX + 60, 236, 2.6, rim=STAR, face=-1)
        f[k] = img
    sh = canvas(VOID, 255)
    speed_lines(sh, (CX, 120), VIO, n=40, inner=40, seed=42)
    shards(sh, [MAG, VIO, STAR], n=42, seed=43, center=(CX, 120), size=(10, 40), hole=40)
    f["shatter"] = sh
    s2 = canvas()
    shards(s2, [MAG, VIO, STAR], n=30, seed=44, center=(CX, CY), size=(8, 30), hole=170, alpha=230)
    f["shards"] = s2
    f["hit"] = impact(VOID, MAG, (CX, CY), 45, "launch", rim=STAR)
    fb = vignette(VOID, 0.35, 245)
    fb.alpha_composite(black_hole(70, phase=0.9), (CX - 70, 60 - 70 + 20))
    f["fin"] = finish_frame(fb, MAG, VIO, "DOMAIN BREAK")
    return f


def art_ratio():
    HAZ, INK, PAPER, GREY = (255, 214, 0), (10, 10, 10), (230, 228, 218), (90, 90, 90)
    f = {"wipe": wipe(INK, HAZ, GREY)}
    m = canvas()
    over(m, vignette(INK, 0.3, 200))
    d = ImageDraw.Draw(m)
    for x in range(40, W, 32):
        d.line([(x, 40), (x, H - 40)], fill=rgba(GREY, 120), width=1)
    figure(m, "stagger", CX + 40, 210, 4.4, rim=PAPER, face=-1)
    x0, x1 = CX - 20, CX + 100
    d.line([(x0, 90), (x1, 90)], fill=rgba(HAZ), width=4)
    xm = x0 + (x1 - x0) * 0.7
    d.line([(xm, 80), (xm, 100)], fill=rgba(HAZ), width=4)
    f["measure"] = m
    mk = canvas(PAPER, 255)
    halftone(mk, GREY, step=9, rmax=2.6, origin=(W, 0), fade=500, alpha=140)
    figure(mk, "stagger", CX + 30, 236, 6.0, rim=INK, face=-1)
    dm = ImageDraw.Draw(mk)
    dm.polygon([(0, 128), (W, 104), (W, 112), (0, 136)], fill=rgba(HAZ))
    text(mk, "7:3", 100, 44, 7, INK, shadow=HAZ)
    f["mark"] = mk
    cr = canvas(INK, 255)
    speed_lines(cr, (CX + 34, 120), HAZ, n=60, inner=40, seed=51)
    glow(cr, (CX + 34, 120), 16, PAPER, 220)
    f["crit"] = cr
    sp = canvas(INK, 255)
    top = canvas()
    figure(top, "stagger", CX, 220, 5.4, rim=HAZ, face=-1)
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).polygon([(0, 0), (W, 0), (W, 112), (0, 136)], fill=255)
    upper = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    upper.paste(top, (0, 0), mask)
    lower = Image.composite(Image.new("RGBA", (W, H), (0, 0, 0, 0)), top, mask)
    sp.alpha_composite(upper, (-10, -8))
    sp.alpha_composite(lower, (10, 8))
    ImageDraw.Draw(sp).polygon([(0, 128), (W, 104), (W, 108), (0, 132)], fill=rgba(HAZ))
    f["split"] = sp
    fb = vignette(INK, 0.4, 235)
    text(fb, "7:3", CX, 50, 9, HAZ)
    f["fin"] = finish_frame(fb, HAZ, PAPER, "RATIO", pose="stand", sub=None)
    return f


def art_collapse():
    DUST, ROCK, EMBER, SKY, SAND = (60, 44, 30), (110, 100, 92), (255, 120, 30), (70, 50, 40), (190, 160, 110)
    f = {"wipe": wipe((30, 20, 14), EMBER, ROCK)}
    ri = vgrad(SKY, (25, 18, 12))
    dr = ImageDraw.Draw(ri)
    dr.rectangle([0, 230, W, H], fill=rgba(DUST))
    glow(ri, (CX - 20, 80), 50, EMBER, 150)
    figure(ri, "fist_up", CX - 20, 130, 3.4, rim=EMBER)
    figure(ri, "stand", CX + 70, 228, 3.0, rim=SAND, face=-1)
    f["rise"] = ri
    dv = canvas()
    par_lines(dv, 80, SAND, n=50, alpha=190, seed=61)
    figure(dv, "dive", CX + 20, 90, 3.6, rim=EMBER)
    f["dive"] = dv
    h = canvas((14, 8, 4), 255)
    speed_lines(h, (CX, 200), EMBER, n=46, inner=30, seed=62)
    cracks(h, (CX, 200), SAND, n=9, seed=63, width=6)
    glow(h, (CX, 200), 40, EMBER, 230)
    f["hit"] = h
    ck = canvas()
    dk = ImageDraw.Draw(ck)
    dk.rectangle([0, 200, W, H], fill=rgba(DUST, 235))
    cracks(ck, (CX, 220), (20, 12, 8), n=8, seed=64, width=5, length=300)
    blocks(ck, [ROCK, DUST, SAND], n=26, seed=65, area=(CX - 220, 90, CX + 220, 210))
    figure(ck, "sink", CX + 10, 238, 3.4, rim=SAND, face=-1)
    f["crack"] = ck
    bu = canvas()
    db = ImageDraw.Draw(bu)
    db.rectangle([0, 210, W, H], fill=rgba(DUST, 245))
    figure(bu, "sink", CX + 10, 252, 3.4, rim=SAND, face=-1)
    blocks(bu, [ROCK, DUST, SAND], n=40, seed=66, area=(CX - 160, 30, CX + 160, 240), size=(14, 34))
    par_lines(bu, 90, SAND, n=20, alpha=120, seed=67, edges_only=True)
    f["bury"] = bu
    fb = vignette((20, 14, 10), 0.35, 245)
    dfb = ImageDraw.Draw(fb)
    dfb.ellipse([CX - 170, 196, CX + 170, 262], fill=rgba((30, 22, 16), 255))
    blocks(fb, [ROCK, DUST], n=14, seed=68, area=(CX - 190, 190, CX + 190, 240), size=(10, 22))
    f["fin"] = finish_frame(fb, EMBER, SAND, "COLLAPSE", pose="stand")
    return f


def art_four_black():
    RED, INK, BLOOD, PALE = (230, 20, 30), (0, 0, 0), (120, 0, 10), (255, 225, 225)

    def lightning(d, start, seed, width, color, n=3):
        r = random.Random(seed)
        for k in range(n):
            x, y = start
            a = (k / n) * math.tau + r.uniform(-0.5, 0.5)
            pts = [(x, y)]
            for _ in range(10):
                a += r.uniform(-0.8, 0.8)
                x += math.cos(a) * 26
                y += math.sin(a) * 18
                pts.append((x, y))
            d.line(pts, fill=rgba(color), width=width)

    f = {"wipe": wipe(INK, RED, BLOOD)}
    for i in range(4):
        img = canvas(INK, 255)
        d = ImageDraw.Draw(img)
        speed_lines(img, (CX, CY), (34 + i * 10, 0, 6), n=40 + i * 6, seed=70 + i)
        lightning(d, (CX, CY), 80 + i, 3 + i * 2, RED, n=2 + i)
        lightning(d, (CX, CY), 90 + i, 1, PALE, n=1 + i // 2)
        figure(img, ["stagger", "stagger", "spin", "launch"][i], CX + 30, 200 - i * 10, 3.6 + i * 0.25, rim=RED if i < 3 else PALE, face=-1)
        figure(img, "strike", CX - 90, 214, 3.4, rim=PALE)
        text(img, "x" + "1234"[i], 440, 40, 4, RED, shadow=None) if False else None
        f[f"hit{i + 1}"] = img
    sp = canvas()
    d = ImageDraw.Draw(sp)
    for k, (sx, sy) in enumerate(((20, 40), (490, 60), (40, 250), (480, 240))):
        lightning(d, (sx, sy), 100 + k, 3, INK, n=2)
        lightning(d, (sx, sy), 110 + k, 1, RED, n=1)
    f["spark"] = sp
    fb = vignette(INK, 0.35, 250)
    f["fin"] = finish_frame(fb, RED, PALE, "BLACK FLASH", pose="strike")
    return f


def rails(img, horizon, color, tie, vanish_x=CX, width=440):
    d = ImageDraw.Draw(img)
    for s in (-1, 1):
        d.line([(vanish_x, horizon), (vanish_x + s * width / 2, H)], fill=rgba(color), width=4)
    for k in range(1, 14):
        t = (k / 14) ** 1.8
        y = horizon + (H - horizon) * t
        w = width * t / 2
        d.line([(vanish_x - w, y), (vanish_x + w, y)], fill=rgba(tie), width=max(1, int(6 * t)))


def art_train():
    STEEL, SODIUM, NIGHT, BEAM, IRON = (70, 96, 130), (255, 150, 40), (6, 10, 22), (255, 244, 200), (40, 46, 58)
    f = {"wipe": wipe(NIGHT, SODIUM, STEEL)}
    g = canvas((172, 166, 154), 255)
    speed_lines(g, (CX + 50, 110), (20, 20, 24), n=70, inner=70, seed=81)
    figure(g, "grab", CX - 60, 230, 5.6, rim=None)
    figure(g, "choked", CX + 70, 196, 5.6, rim=None, face=-1)
    f["grab"] = g
    for k, glare_r, pose_k, pose_v, u in (("lift", 10, "grab", "lifted", 4.0), ("hold", 24, "strain", "choked", 4.8)):
        img = vgrad((40, 26, 30), NIGHT)
        glow(img, (CX, 120), 140, SODIUM, 60)
        rails(img, 120, IRON, (30, 30, 36))
        glow(img, (CX, 118), glare_r, BEAM, 230, blur=glare_r * 0.5)
        dx = 0 if k == "lift" else -30
        figure(img, pose_k, CX - 70 + dx, 250, u, rim=SODIUM)
        figure(img, pose_v, CX + 30 + dx + (8 if k == "hold" else 0), 196 - (6 if k == "hold" else 0), u, rim=STEEL, face=-1)
        if k == "hold":
            d = ImageDraw.Draw(img)
            for j in range(8):  # tension marks round the grip
                a = j / 8 * math.tau
                x, y = CX + 20, 120
                d.line([(x + math.cos(a) * 30, y + math.sin(a) * 30), (x + math.cos(a) * 44, y + math.sin(a) * 44)], fill=rgba(BEAM), width=3)
        f[k] = img
    gl = vgrad((50, 34, 30), NIGHT)
    rails(gl, 120, IRON, (30, 30, 36))
    glow(gl, (CX, 118), 70, BEAM, 220, blur=40)
    glow(gl, (CX, 118), 22, WHITE, 255, blur=8)
    figure(gl, "strain", CX - 120, 260, 4.6, rim=SODIUM)
    figure(gl, "choked", CX - 10, 206, 4.6, rim=BEAM, face=-1)
    f["glare"] = gl
    sl = canvas(NIGHT, 255)
    speed_lines(sl, (CX, 200), SODIUM, n=54, inner=40, seed=82)
    d = ImageDraw.Draw(sl)
    for r in (40, 80, 120):
        d.ellipse([CX - r * 2, 200 - r * 0.5, CX + r * 2, 200 + r * 0.5], outline=rgba(STEEL), width=4)
    figure(sl, "fall", CX, 190, 3.8, rim=BEAM, face=-1)
    f["slam"] = sl
    fb = vignette(NIGHT, 0.35, 245)
    rails(fb, 150, IRON, (40, 40, 48), width=520)
    f["fin"] = finish_frame(fb, SODIUM, STEEL, "TRAIN CHOKE", pose="strain")
    return f


def art_button():
    PINK, RED, CANDY, MINT, LEMON, SKY = (255, 170, 205), (220, 30, 50), (255, 90, 160), (110, 230, 190), (255, 230, 90), (120, 190, 255)
    CONF = [RED, CANDY, MINT, LEMON, SKY, (180, 120, 255)]

    def confetti(img, n, seed, alpha=255, area=(0, 26, W, H - 26)):
        r = random.Random(seed)
        d = ImageDraw.Draw(img)
        for _ in range(n):
            x, y = r.uniform(area[0], area[2]), r.uniform(area[1], area[3])
            s = r.uniform(4, 10)
            a = r.uniform(0, math.pi)
            d.polygon([(x + math.cos(a) * s, y + math.sin(a) * s), (x + math.cos(a + 1.9) * s * 0.5, y + math.sin(a + 1.9) * s * 0.5), (x - math.cos(a) * s, y - math.sin(a) * s), (x + math.cos(a - 1.2) * s * 0.5, y + math.sin(a - 1.2) * s * 0.5)], fill=rgba(r.choice(CONF), alpha))

    def big_button(img, cx, cy, s, pressed=False):
        d = ImageDraw.Draw(img)
        d.ellipse([cx - s * 1.3, cy - s * 0.2, cx + s * 1.3, cy + s * 0.55], fill=rgba((60, 60, 70)))
        top = cy - (s * 0.15 if pressed else s * 0.55)
        d.rectangle([cx - s, top + s * 0.3, cx + s, cy + s * 0.2], fill=rgba((150, 10, 30)))
        d.ellipse([cx - s, top, cx + s, top + s * 0.6], fill=rgba(RED))
        d.ellipse([cx - s * 0.55, top + s * 0.08, cx + s * 0.1, top + s * 0.25], fill=rgba((255, 140, 150)))

    f = {"wipe": wipe(PINK, LEMON, MINT)}
    rv = canvas((226, 140, 182), 255)
    halftone(rv, CANDY, step=12, rmax=4, origin=(CX, 160), fade=380, alpha=120)
    big_button(rv, CX, 190, 70)
    text(rv, "?", CX + 150, 50, 9, RED, shadow=(255, 255, 255))
    f["reveal"] = rv
    pr = canvas((214, 168, 40), 255)
    speed_lines(pr, (CX, 170), CANDY, n=34, inner=60, seed=91, w=(6, 14))
    big_button(pr, CX, 200, 60, pressed=True)
    figure(pr, "press", CX - 40, 120, 3.2, rim=WHITE)
    text(pr, "POW!" if False else "OOH!", CX, 40, 6, RED, shadow=(255, 255, 255))
    f["press"] = pr
    pa = canvas((96, 150, 205), 255)
    halftone(pa, SKY, step=12, rmax=3.5, origin=(0, 0), fade=520, alpha=140)
    figure(pa, "panic", CX + 30, 214, 4.6, rim=WHITE, face=-1)
    d = ImageDraw.Draw(pa)
    for k in range(5):  # sweat drops + shake marks
        x = CX + 30 + (k - 2) * 46
        d.ellipse([x - 5, 70 + (k % 2) * 16, x + 5, 86 + (k % 2) * 16], fill=rgba(SKY))
        d.line([(CX - 60, 90 + k * 22), (CX - 40, 96 + k * 22)], fill=rgba((40, 60, 90)), width=3)
    f["panic"] = pa
    cf = canvas((214, 120, 168), 255)
    speed_lines(cf, (CX, CY), LEMON, n=30, inner=50, seed=92, w=(8, 16))
    confetti(cf, 130, 93)
    f["confetti"] = cf
    pt = canvas()
    confetti(pt, 90, 94, alpha=235)
    f["party"] = pt
    fb = vignette((150, 70, 120), 0.45, 220)
    confetti(fb, 60, 95)
    f["fin"] = finish_frame(fb, CANDY, MINT, "OOH A BUTTON", pose="win")
    return f


def art_jesus():
    """V2.12 JESUS: the victim's own eyes (first person). Original parody art:
    a generic slipper, a generic robed figure with a halo - no likeness."""
    DUSK, GOLD, SKY, CREAM, ROSE, SOLE = (24, 14, 30), (255, 200, 80), (130, 190, 250), (255, 246, 220), (230, 110, 90), (60, 120, 220)

    def slipper(img, cx, cy, s, ang=0.0, sole=SOLE, strap=(240, 240, 250)):
        """A flip-flop seen sole-first: rounded sole + a Y strap."""
        layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        d.ellipse([cx - s * 0.55, cy - s * 1.15, cx + s * 0.55, cy + s * 0.15], fill=rgba(sole))  # toe end
        d.ellipse([cx - s * 0.45, cy - s * 0.1, cx + s * 0.45, cy + s * 1.05], fill=rgba(sole))  # heel end
        d.rectangle([cx - s * 0.47, cy - s * 0.45, cx + s * 0.47, cy + s * 0.5], fill=rgba(sole))
        d.ellipse([cx - s * 0.42, cy - s * 1.02, cx + s * 0.42, cy + s * 0.05], fill=rgba(mix(sole, WHITE, 0.18)))
        w = max(3, int(s * 0.1))
        d.line([(cx, cy - s * 0.75), (cx - s * 0.4, cy + s * 0.15)], fill=rgba(strap), width=w)
        d.line([(cx, cy - s * 0.75), (cx + s * 0.4, cy + s * 0.15)], fill=rgba(strap), width=w)
        d.ellipse([cx - w, cy - s * 0.75 - w, cx + w, cy - s * 0.75 + w], fill=rgba(strap))
        if ang:
            layer = layer.rotate(ang, center=(cx, cy), resample=Image.BICUBIC)
        img.alpha_composite(layer)

    def robed(img, cx, cy, u, glow_c=GOLD):
        """Generic robed figure flying sideways, arms spread, halo."""
        glow(img, (cx, cy), int(u * 26), glow_c, 120, blur=u * 8)
        d = ImageDraw.Draw(img)
        robe = (250, 248, 240)
        sash = (200, 60, 60)
        # robe body (horizontal: flying to the right), trailing hem on the left
        d.polygon([(cx + u * 6, cy - u * 4), (cx + u * 6, cy + u * 4), (cx - u * 14, cy + u * 7), (cx - u * 20, cy + u * 2), (cx - u * 16, cy - u * 3)], fill=rgba(robe))
        d.polygon([(cx + u * 2, cy - u * 4), (cx + u * 5, cy - u * 4), (cx - u * 8, cy + u * 6), (cx - u * 11, cy + u * 6)], fill=rgba(sash))
        # arms spread (one up, one forward)
        d.polygon([(cx + u * 3, cy - u * 3), (cx + u * 6, cy - u * 3), (cx + u * 2, cy - u * 15), (cx - u * 1, cy - u * 14)], fill=rgba(robe))
        d.polygon([(cx + u * 4, cy + u * 1), (cx + u * 4, cy + u * 4), (cx + u * 17, cy + u * 1), (cx + u * 16, cy - u * 2)], fill=rgba(robe))
        # head + hair + beard (simple shapes), halo ring
        hx, hy = cx + u * 10, cy - u * 2
        d.ellipse([hx - u * 3.4, hy - u * 3.6, hx + u * 3.4, hy + u * 3.2], fill=rgba((240, 200, 160)))
        d.pieslice([hx - u * 3.8, hy - u * 4.2, hx + u * 3.8, hy + u * 3.6], 150, 330, fill=rgba((110, 70, 40)))
        d.chord([hx - u * 2.6, hy + u * 0.4, hx + u * 2.6, hy + u * 4.2], 0, 180, fill=rgba((110, 70, 40)))
        d.ellipse([hx - u * 5.2, hy - u * 7.4, hx + u * 3.2, hy - u * 4.8], outline=rgba(GOLD), width=max(2, int(u * 0.9)))

    def clouds(img, seed, n=9, color=(255, 255, 255), alpha=220, y=(160, 250)):
        r = random.Random(seed)
        d = ImageDraw.Draw(img)
        for _ in range(n):
            x, yy, w = r.uniform(-20, W), r.uniform(*y), r.uniform(60, 130)
            for k in range(4):
                d.ellipse([x + k * w * 0.22, yy - w * 0.18 - (k % 2) * 10, x + k * w * 0.22 + w * 0.5, yy + w * 0.12], fill=rgba(color, alpha))

    f = {"wipe": wipe(DUSK, GOLD, SKY)}
    # Two impacts in first person: the killer's fist fills the view (dark frames, not bright).
    for k, (seed, cx) in (("smack1", (301, CX - 60)), ("smack2", (302, CX + 70))):
        img = canvas((26, 18, 34), 255)
        speed_lines(img, (cx, CY), (255, 190, 90), n=60, inner=50, seed=seed)
        d = ImageDraw.Draw(img)
        d.rectangle([cx - 46, CY - 40, cx + 46, CY + 48], fill=rgba((12, 10, 16)))  # the fist, front on
        d.rectangle([cx - 46, CY - 40, cx + 46, CY + 48], outline=rgba(GOLD), width=4)
        for j in range(3):
            d.line([(cx - 46 + 23 * (j + 1), CY - 40), (cx - 46 + 23 * (j + 1), CY - 10)], fill=rgba(GOLD), width=3)
        f[k] = img
    # The wind-up: the killer raises the slipper (third of the screen) - calm, readable.
    sl = vgrad((70, 50, 80), (24, 14, 30))
    halftone(sl, ROSE, step=14, rmax=3, origin=(CX, 40), fade=420, alpha=90)
    figure(sl, "slash", CX - 10, 250, 6.2, rim=GOLD, face=-1)
    slipper(sl, CX - 92, 70, 44, ang=30)
    text(sl, "!", CX + 150, 60, 8, GOLD, shadow=BLACK)
    f["slipper"] = sl
    # THE SLAP: the sole fills the view, a wide warm (not white) burst.
    sp = canvas((40, 16, 24), 255)
    speed_lines(sp, (CX, CY), ROSE, n=72, inner=40, seed=303, w=(4, 12))
    slipper(sp, CX, CY + 10, 120, ang=-12)
    text(sp, "SLAP!", CX, 30, 7, GOLD, shadow=BLACK)
    f["slap"] = sp
    # Dizzy: dark edges + orbiting stars (transparent middle: the real sky shows).
    st = vignette((10, 6, 16), 0.3, 240)
    d = ImageDraw.Draw(st)
    for j in range(6):
        a = j / 6 * math.tau
        x, y = CX + math.cos(a) * 120, 96 + math.sin(a) * 34
        pts = [(x + math.cos(a + k * math.pi / 5) * (14 if k % 2 == 0 else 6), y + math.sin(a + k * math.pi / 5) * (14 if k % 2 == 0 else 6)) for k in range(10)]
        d.polygon(pts, fill=rgba(GOLD))
    f["stars"] = st
    # Waking up: heavy eyelids, a soft gap where the real sky shows.
    wk = canvas()
    px = wk.load()
    for y in range(H):
        t = abs(y - CY) / (H / 2)
        a = 0 if t < 0.35 else min(1.0, (t - 0.35) / 0.4)
        for x in range(W):
            px[x, y] = (8, 4, 10, int(250 * a))
    f["wake"] = wk
    # The flying robed figure over warm clouds.
    jz = vgrad(SKY, (255, 214, 150))
    for j in range(14):  # soft light rays
        d = ImageDraw.Draw(jz)
        a = math.radians(-160 + j * 10)
        d.polygon([(CX + 40, 70), (CX + 40 + math.cos(a) * 600, 70 + math.sin(a) * 600 + 400), (CX + 40 + math.cos(a + 0.06) * 600, 70 + math.sin(a + 0.06) * 600 + 400)], fill=rgba(CREAM, 60))
    clouds(jz, 304)
    par_lines(jz, 0, (255, 255, 255), n=18, w=(1, 3), alpha=120, seed=305)
    robed(jz, CX + 10, 112, 5.2)
    f["jesus"] = jz
    fb = vignette((40, 24, 10), 0.45, 230)
    clouds(fb, 306, n=6, alpha=140, y=(220, 270))
    f["fin"] = finish_frame(fb, GOLD, SKY, "SENT TO JESUS", pose="win")
    return f


def art_cape_aura():
    """V2.12 CAPE AURA: the winner lands on the opponent's head, cape swishing, aura."""
    DUSK, VIOLET, MINT, CLOTH, MOSS = (20, 12, 34), (150, 90, 220), (120, 230, 170), (240, 238, 230), (40, 70, 50)

    def cape(img, x, y, u, sway=0.0, face=1, alpha=255):
        """A long cape from the shoulders (x, y), trailing behind (away from `face`), swaying."""
        d = ImageDraw.Draw(img)
        b = -face
        pts = [(x - 4 * u * face, y - u), (x + 4 * u * face, y - u), (x + b * (2 + 4 * sway) * u, y + 12 * u), (x + b * (15 + 9 * sway) * u, y + 24 * u), (x + b * (6 + 11 * sway) * u, y + 28 * u), (x + b * (-2 + 4 * sway) * u, y + 23 * u)]
        d.polygon(pts, fill=rgba(CLOTH, alpha))
        d.line([pts[3], pts[4], pts[5]], fill=rgba(VIOLET, alpha), width=max(2, int(u)))
        d.ellipse([x - 4.5 * u, y - 2 * u, x - 0.5 * u, y + 2 * u], fill=rgba(CLOTH, alpha))
        d.ellipse([x + 0.5 * u, y - 2 * u, x + 4.5 * u, y + 2 * u], fill=rgba(CLOTH, alpha))

    def perched(img, cx, ground, u, sway, rim):
        """Opponent standing (head under the winner's feet) + the winner on top."""
        figure(img, "stagger", cx, ground - 12 * u, u, rim=(90, 90, 110), face=-1)
        top = ground - 12 * u - 22 * u  # the opponent's head top = the winner's feet
        cape(img, cx, top - 23.5 * u, u, sway=sway)
        figure(img, "aurafarm", cx, top - 12 * u, u, rim=rim)

    f = {"wipe": wipe(DUSK, VIOLET, (40, 110, 80))}
    ri = vgrad((60, 40, 90), DUSK)
    speed_lines(ri, (CX + 40, 60), VIOLET, n=40, inner=80, seed=401)
    cape(ri, CX - 20, 112, 4.2, sway=0.9)
    figure(ri, "dash", CX - 20, 160, 4.2, rim=MINT)
    figure(ri, "stand", CX + 120, 250, 4.2, rim=(90, 90, 110), face=-1)
    f["rise"] = ri
    st = canvas((18, 10, 26), 255)
    speed_lines(st, (CX, 150), MINT, n=64, inner=50, seed=402)
    perched(st, CX, 300, 3.6, 0.2, WHITE)
    f["stomp"] = st
    pe = vgrad((110, 70, 150), (30, 20, 40))
    d = ImageDraw.Draw(pe)
    d.polygon([(0, H), (W * 0.2, 220), (W * 0.45, 250), (W * 0.7, 200), (W, 236), (W, H)], fill=rgba(MOSS))
    perched(pe, CX, 300, 3.6, 0.6, MINT)
    f["perch"] = pe
    sw = canvas()
    for j in range(5):  # soft white wind arcs (transparent: the real scene shows)
        d = ImageDraw.Draw(sw)
        y0 = 70 + j * 34
        d.arc([CX - 220, y0 - 30, CX + 220, y0 + 30], 200, 340, fill=rgba(CLOTH, 170), width=3)
    f["swish"] = sw
    au = vignette((60, 20, 90), 0.4, 220)
    r = random.Random(403)
    d = ImageDraw.Draw(au)
    for _ in range(26):  # rising aura flames at the edges
        x = r.choice([r.uniform(0, W * 0.22), r.uniform(W * 0.78, W)])
        y = r.uniform(120, H)
        h = r.uniform(18, 46)
        d.polygon([(x - 7, y), (x + 7, y), (x + r.uniform(-4, 4), y - h)], fill=rgba(r.choice([VIOLET, MINT, CLOTH]), 190))
    f["aura"] = au
    fb = vignette(DUSK, 0.45, 230)
    cape(fb, CX, 150 - 11.5 * 3.3, 3.3, sway=0.5)
    f["fin"] = finish_frame(fb, VIOLET, MINT, "CAPE AURA", pose="aurafarm")
    return f


def art_shared():
    f = {"solid_black": Image.new("RGBA", (16, 16), (0, 0, 0, 255))}
    # Victim only: a short, stylised dark-crimson vignette at the end (no gore).
    f["crimson"] = vignette((110, 0, 12), 0.45, 200)
    return f


# -----------------------------------------------------------------------------
#  V2.13 in-between frames ("tweens").
#  Each one sits in a short gap BETWEEN two key frames of the same flash: the
#  silhouettes start where the previous key frame left them and the pose is
#  interpolated toward the next key frame (same palette, same rim, same
#  position), with a short ghost trail for the motion. This is real
#  in-betweening of the pre-rendered frames; the 3D scene in the world is not
#  changed. Kept dim (never a photosensitivity "flash"), mostly transparent
#  overlays so the real action stays readable.
# -----------------------------------------------------------------------------
def blend_pose(a, b, t):
    key = f"{a}>{b}@{t:.2f}"
    if key not in POSES:
        PA, PB = POSES[a], POSES[b]
        POSES[key] = {k: PA[k] + (PB[k] - PA[k]) * t for k in PA}
    return key


def lerp2(p0, p1, t):
    return (p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t)


def tween(img, a, b, p0, p1, u0, u1, rim, trail, at=0.55, face=1, n=3, rim_w=3, trail_alpha=150):
    """Solid figure at `at` along p0->p1 (pose a->b), ghost trail behind it."""
    for i in range(n):
        t = at * i / n
        q = lerp2(p0, p1, t)
        ghost(img, blend_pose(a, b, t), q[0], q[1], u0 + (u1 - u0) * t, trail, alpha=int(trail_alpha * (i + 1) / (n + 1)), face=face)
    q = lerp2(p0, p1, at)
    figure(img, blend_pose(a, b, at), q[0], q[1], u0 + (u1 - u0) * at, rim=rim, rim_w=rim_w, face=face)


def dim(img, color, alpha):
    over(img, canvas(color, alpha))


def tw_spark():
    NAVY, GOLD, AMBER, CREAM = (10, 14, 40), (255, 205, 40), (255, 140, 20), (255, 245, 200)
    f = {}
    g = vgrad(NAVY, (24, 24, 66))  # charge -> ready: the fighters step into place
    ImageDraw.Draw(g).ellipse([CX - 20, 158, CX + 150, 226], outline=rgba(GOLD, 120), width=3)
    tween(g, "stand", "crouch", (CX - 170, 210), (CX - 120, 205), 3.4, 3.6, GOLD, AMBER, at=0.7)
    figure(g, "stand", CX + 70, 196, 3.6, rim=CREAM, face=-1)
    f["gather"] = g
    d = vgrad(NAVY, (30, 30, 80))  # ready -> hit: the dash itself
    par_lines(d, 0, GOLD, n=30, alpha=120, seed=21, edges_only=True)
    tween(d, "crouch", "dash", (CX - 120, 205), (CX + 20, 200), 3.6, 3.8, GOLD, AMBER, at=0.75, n=4)
    figure(d, "stagger", CX + 70, 196, 3.6, rim=CREAM, face=-1)
    f["dash"] = d
    r = vgrad((20, 20, 60), NAVY)  # launch -> burst: the target shrinks into the sky
    ImageDraw.Draw(r).polygon([(CX - 9, H), (CX + 9, H), (CX + 4, 0), (CX - 4, 0)], fill=rgba(GOLD, 170))
    glow(r, (CX, 100), 40, CREAM, 120)
    tween(r, "launch", "fall", (CX, 110), (CX, 96), 3.4, 2.4, CREAM, GOLD, at=0.8, face=-1)
    f["rise"] = r
    return f


def tw_blitz():
    CRIM, VIO, INK, PALE = (200, 20, 40), (130, 50, 210), (8, 4, 12), (240, 210, 255)
    f = {}
    b = canvas()  # after3 -> slashes: the streak of the last afterimage
    par_lines(b, -12, VIO, n=34, alpha=150, seed=31)
    par_lines(b, -12, PALE, n=10, w=(1, 2), alpha=120, seed=32)
    f["streak"] = b
    c = vgrad((30, 4, 16), INK)  # slashes -> hit: every afterimage converges on the target
    for i in range(5):
        ang = i / 5 * math.tau + 0.4
        x, y = CX + math.cos(ang) * 150, 200 + math.sin(ang) * 50
        tween(c, "dash", "strike", (x, y), (CX - 30, 200), 3.0, 3.2, VIO, VIO, at=0.6, n=2, face=1 if math.cos(ang) < 0 else -1, rim_w=2, trail_alpha=110)
    figure(c, "stagger", CX + 10, 196, 3.8, rim=CRIM, face=-1)
    f["converge"] = c
    return f


def tw_clash():
    TEAL, MOSS, ABYSS, ICE = (40, 220, 210), (20, 70, 50), (4, 16, 14), (210, 255, 250)
    f = {}
    a = vgrad(ABYSS, (6, 36, 30))  # aura -> stance: the blade comes up
    glow(a, (CX, 200), 120, MOSS, 90)
    tween(a, "stand", "slash", (CX + 70, 200), (CX - 20, 230), 5.0, 5.4, TEAL, MOSS, at=0.5, face=1)
    f["draw"] = a
    fo = canvas((4, 12, 10), 230)  # stance -> eyes: the frame narrows onto the eyes
    d = ImageDraw.Draw(fo)
    d.rectangle([0, CY - 40, W, CY + 40], fill=rgba((6, 36, 30), 255))
    d.line([(0, CY - 40), (W, CY - 40)], fill=rgba(TEAL, 200), width=2)
    d.line([(0, CY + 40), (W, CY + 40)], fill=rgba(TEAL, 200), width=2)
    f["focus"] = fo
    gl = canvas()  # eyes -> sever: the glint along the edge
    blade(gl, 40, 220, W - 40, 70, ICE, 3)
    glow(gl, (CX + 60, 120), 26, TEAL, 140)
    f["glint"] = gl
    rc = canvas()  # sever -> split: the cut line opens
    blade(rc, 0, 230, W, 50, TEAL, 6)
    par_lines(rc, -20, ICE, n=14, alpha=110, seed=41)
    f["recoil"] = rc
    tp = vgrad(ABYSS, (6, 30, 26))  # split -> hit: the target topples
    tween(tp, "stagger", "fall", (CX + 80, 210), (CX + 30, 175), 3.8, 4.2, ICE, TEAL, at=0.6, face=-1)
    f["topple"] = tp
    return f


def tw_domain():
    VOID, MAG, VIO, STAR = (6, 2, 14), (230, 60, 200), (110, 50, 230), (235, 220, 255)
    f = {}
    c = canvas()  # dome3 -> shatter: hairline cracks race over the dome
    cracks(c, (CX, 60), MAG, n=9, length=200, seed=51, width=2)
    cracks(c, (CX, 60), STAR, n=4, length=120, seed=52, width=1)
    f["crack"] = c
    dr = canvas()  # shards -> hit: the last shards drift away
    shards(dr, [VIO, MAG], n=14, seed=53, spread=1.5, size=(8, 22), alpha=150, hole=150)
    f["drift"] = dr
    return f


def tw_ratio():
    HAZ, INK, PAPER, GREY = (255, 214, 0), (10, 10, 10), (230, 228, 218), (90, 90, 90)
    f = {}
    t = canvas()  # measure -> mark: the ticks close in on the 7:3 point
    d = ImageDraw.Draw(t)
    x73 = int(W * 0.7)
    for i in range(1, 6):
        for s in (-1, 1):
            x = x73 + s * i * 26
            d.line([(x, CY - 18 + i * 2), (x, CY + 18 - i * 2)], fill=rgba(HAZ, 220 - i * 30), width=2)
    d.line([(x73, CY - 60), (x73, CY + 60)], fill=rgba(HAZ, 240), width=3)
    f["tick"] = t
    ln = canvas()  # mark -> crit: one taut line across the frame
    d = ImageDraw.Draw(ln)
    d.line([(0, CY + 30), (W, CY - 30)], fill=rgba(INK, 200), width=7)
    d.line([(0, CY + 30), (W, CY - 30)], fill=rgba(HAZ, 230), width=3)
    f["line"] = ln
    dp = canvas()  # split -> finish: the halves drift apart
    d = ImageDraw.Draw(dp)
    d.polygon([(0, 0), (W, 0), (W, CY - 60), (0, CY - 10)], fill=rgba(INK, 110))
    d.polygon([(0, CY + 24), (W, CY - 26), (W, H), (0, H)], fill=rgba(INK, 110))
    d.line([(0, CY + 7), (W, CY - 43)], fill=rgba(HAZ, 200), width=2)
    f["drop"] = dp
    return f


def tw_collapse():
    DUST, ROCK, EMBER, SKY, SAND = (60, 44, 30), (110, 100, 92), (255, 120, 30), (70, 50, 40), (190, 160, 110)
    f = {}
    p = canvas()  # dive -> hit: the plunge, closer and faster
    speed_lines(p, (CX + 10, 230), SAND, n=40, inner=110, seed=61, alpha=150)
    tween(p, "dive", "dive", (CX + 20, 90), (CX + 10, 190), 3.6, 4.2, EMBER, SAND, at=0.7)
    f["plunge"] = p
    s = canvas()  # crack -> bury: dust rises out of the crater
    blocks(s, [ROCK, DUST, SAND], n=18, seed=62, area=(CX - 160, 180, CX + 160, 262), size=(6, 16), alpha=200)
    glow(s, (CX, 250), 120, DUST, 120)
    f["settle"] = s
    du = canvas()  # bury -> finish: the dust clears
    glow(du, (CX, 260), 200, DUST, 90)
    blocks(du, [DUST, ROCK], n=8, seed=63, area=(CX - 200, 200, CX + 200, 262), size=(4, 10), alpha=140)
    f["dust"] = du
    return f


def tw_four_black():
    RED, INK, BLOOD, PALE = (230, 20, 30), (0, 0, 0), (120, 0, 10), (255, 225, 225)
    f = {}
    for k, face in (("wind", 1), ("wind2", -1)):  # the fist pulls back before the next strike
        w = vignette(INK, 0.35, 235)
        cx = CX - 90 if face == 1 else CX + 90
        tween(w, "stand", "strike", (cx - 30 * face, 214), (cx, 214), 3.2, 3.4, PALE, BLOOD, at=0.45, face=face)
        d = ImageDraw.Draw(w)
        r = random.Random(71 if face == 1 else 72)
        for _ in range(5):  # black lightning gathering on the fist
            x, y = cx + 24 * face, 172
            pts = [(x, y)]
            for _ in range(4):
                x += r.uniform(-16, 16)
                y += r.uniform(-14, 14)
                pts.append((x, y))
            d.line(pts, fill=rgba(BLOOD, 230), width=2)
        f[k] = w
    a = vignette(INK, 0.5, 200)  # last spark -> finish: embers fall
    blocks(a, [BLOOD, (60, 0, 6)], n=10, seed=73, area=(0, 30, W, H - 30), size=(3, 6), alpha=200)
    f["after"] = a
    return f


def tw_train():
    STEEL, SODIUM, NIGHT, BEAM, IRON = (70, 96, 130), (255, 150, 40), (6, 10, 22), (255, 244, 200), (40, 46, 58)
    f = {}
    s = canvas()  # slam -> finish: smoke and sodium glow settle over the real blast
    glow(s, (CX, 230), 180, IRON, 150)
    glow(s, (CX, 250), 90, SODIUM, 70)
    blocks(s, [IRON, STEEL], n=12, seed=81, area=(CX - 220, 200, CX + 220, 262), size=(5, 12), alpha=170)
    f["settle"] = s
    return f


def tw_jesus():
    DUSK, GOLD, SKY, CREAM, ROSE, SOLE = (24, 14, 30), (255, 200, 80), (130, 190, 250), (255, 246, 220), (230, 110, 90), (60, 120, 220)
    f = {}
    b = canvas()  # (victim POV) smack2 -> slipper: eyelids flutter
    d = ImageDraw.Draw(b)
    d.rectangle([0, 0, W, 70], fill=rgba(DUSK, 235))
    d.rectangle([0, H - 70, W, H], fill=rgba(DUSK, 235))
    f["glimpse"] = b
    r = vignette(DUSK, 0.45, 220)  # smack1 -> smack2: the head still reels
    par_lines(r, 8, CREAM, n=14, alpha=90, seed=91, edges_only=True)
    f["reel"] = r
    s = vgrad((60, 42, 70), DUSK)  # slipper -> slap: the swing on twos
    tween(s, "slash", "strike", (CX - 10, 250), (CX + 10, 246), 6.2, 6.4, GOLD, ROSE, at=0.6, face=-1)
    for i in range(3):
        ImageDraw.Draw(s).arc([CX - 210 + i * 14, 40 + i * 10, CX + 150 - i * 14, 300 - i * 10], 200, 300, fill=rgba(SOLE, 150 - i * 40), width=6)
    f["swing"] = s
    dw = vgrad((90, 120, 170), (60, 40, 70))  # wake -> the flying figure: first light
    glow(dw, (CX, 40), 160, GOLD, 120)
    f["dawn"] = dw
    return f


def tw_cape_aura():
    DUSK, VIOLET, MINT, CLOTH, MOSS = (20, 12, 34), (150, 90, 220), (120, 230, 170), (240, 238, 230), (40, 70, 50)
    f = {}
    lp = vgrad((50, 32, 80), DUSK)  # rise -> stomp: over the head
    tween(lp, "dash", "kneel", (CX - 20, 160), (CX + 110, 150), 4.2, 4.2, MINT, VIOLET, at=0.6)
    figure(lp, "stand", CX + 120, 250, 4.2, rim=(90, 90, 110), face=-1)
    f["leap"] = lp
    ld = vgrad((90, 60, 130), (30, 20, 40))  # stomp -> perch: settling on the head, cape flares
    figure(ld, "stagger", CX, 262, 3.4, rim=(90, 90, 110), face=-1)
    tween(ld, "kneel", "aurafarm", (CX, 150), (CX, 132), 3.4, 3.4, MINT, VIOLET, at=0.5)
    ImageDraw.Draw(ld).polygon([(CX - 6, 96), (CX - 70, 150), (CX - 40, 160), (CX - 4, 120)], fill=rgba(CLOTH, 210))
    f["land"] = ld
    fl = canvas()  # perch -> swish: the cape starts to move
    ImageDraw.Draw(fl).arc([CX - 180, 40, CX + 180, 300], 190, 250, fill=rgba(CLOTH, 170), width=8)
    f["flick"] = fl
    gw = vignette(VIOLET, 0.5, 170)  # swish -> aura: the aura gathers
    glow(gw, (CX, 150), 90, MINT, 70)
    f["glow"] = gw
    return f


def tw_button():
    PINK, RED, CANDY, MINT, LEMON, SKY = (255, 170, 205), (220, 30, 50), (255, 90, 160), (110, 230, 190), (255, 230, 90), (120, 190, 255)
    f = {}
    z = vignette((20, 8, 16), 0.3, 240)  # approach -> press: spotlight on the button
    glow(z, (CX, CY + 20), 60, LEMON, 90)
    d = ImageDraw.Draw(z)
    d.ellipse([CX - 34, CY + 4, CX + 34, CY + 36], fill=rgba(RED, 230), outline=rgba((40, 10, 16)), width=3)
    f["zoom"] = z
    o = canvas()  # press -> panic: the click ripples out
    d = ImageDraw.Draw(o)
    for i in range(4):
        rr = 40 + i * 36
        d.ellipse([CX - rr, CY + 20 - rr * 0.45, CX + rr, CY + 20 + rr * 0.45], outline=rgba(LEMON, 200 - i * 40), width=4)
    f["oops"] = o
    st = canvas()  # party -> finish: streamers drift down
    d = ImageDraw.Draw(st)
    r = random.Random(101)
    for i in range(14):
        x = r.uniform(0, W)
        c = [CANDY, MINT, LEMON, SKY][i % 4]
        d.line([(x, 26), (x + r.uniform(-30, 30), r.uniform(80, 200))], fill=rgba(c, 200), width=4)
    f["streamers"] = st
    return f


TWEENS = {
    "spark": tw_spark,
    "blitz": tw_blitz,
    "clash": tw_clash,
    "domain": tw_domain,
    "ratio": tw_ratio,
    "collapse": tw_collapse,
    "four_black": tw_four_black,
    "train_choke": tw_train,
    "button": tw_button,
    "jesus": tw_jesus,
    "cape_aura": tw_cape_aura,
}


ARTS = {
    "spark": art_spark,
    "blitz": art_blitz,
    "clash": art_clash,
    "domain": art_domain,
    "ratio": art_ratio,
    "collapse": art_collapse,
    "four_black": art_four_black,
    "train_choke": art_train,
    "button": art_button,
    "jesus": art_jesus,
    "cape_aura": art_cape_aura,
}


# -----------------------------------------------------------------------------
#  Particle textures (in-world effects)
# -----------------------------------------------------------------------------
def particle_textures():
    out = {}
    # Rubble: a 4x4 atlas of block-like debris faces (stone / dirt / gravel / deepslate).
    atlas = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    r = random.Random(7)
    bases = [(118, 118, 118), (122, 88, 58), (138, 128, 120), (70, 70, 78)]
    for i in range(16):
        base = bases[i % 4]
        x0, y0 = (i % 4) * 16, (i // 4) * 16
        d = ImageDraw.Draw(atlas)
        for y in range(16):
            for x in range(16):
                n = r.uniform(-22, 22)
                c = tuple(max(0, min(255, int(v + n))) for v in base)
                if x in (0, 15) or y in (0, 15):
                    c = tuple(int(v * 0.6) for v in c)
                d.point((x0 + x, y0 + y), fill=c + (255,))
    out["rubble"] = atlas
    # Crimson splat (flat decal, stylised): a soft dark-red blot with drops.
    sp = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(sp)
    for k in range(9):
        a = k / 9 * math.tau + r.uniform(-0.2, 0.2)
        rr = r.uniform(8, 14)
        dist = r.uniform(10, 22)
        x, y = 32 + math.cos(a) * dist, 32 + math.sin(a) * dist
        d.ellipse([x - rr / 2.5, y - rr / 2.5, x + rr / 2.5, y + rr / 2.5], fill=(110, 6, 16, 230))
    d.ellipse([16, 16, 48, 48], fill=(96, 4, 14, 240))
    out["crimson_splat"] = sp.filter(ImageFilter.GaussianBlur(0.8))
    # Black hole layers for the Cosmic event (camera-facing core + flat accretion disc).
    core = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    dc = ImageDraw.Draw(core)
    for i in range(20, 0, -1):  # lensing glow round the shadow
        rr = 44 + i * 0.9
        dc.ellipse([64 - rr, 64 - rr, 64 + rr, 64 + rr], outline=mix((255, 220, 170), (140, 60, 255), i / 20) + (int(150 * (1 - i / 20)),), width=2)
    core = core.filter(ImageFilter.GaussianBlur(1.5))
    dc = ImageDraw.Draw(core)
    dc.ellipse([64 - 46, 64 - 46, 64 + 46, 64 + 46], outline=(255, 236, 205, 255), width=3)
    dc.ellipse([64 - 43, 64 - 43, 64 + 43, 64 + 43], fill=(0, 0, 0, 255))
    out["bh_core"] = core
    disc = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    dd = ImageDraw.Draw(disc)
    for i in range(40, 0, -1):
        t = i / 40
        rr = 30 + 33 * t
        col = mix((255, 240, 210), (110, 40, 230), t)
        a = int(230 * (1 - t) ** 0.5 * (0.7 + 0.3 * math.sin(i * 1.9)))
        dd.ellipse([64 - rr, 64 - rr, 64 + rr, 64 + rr], outline=col + (a,), width=2)
    # streaks: brighter arcs so the rotation is visible
    for k in range(6):
        a0 = k * 60
        dd.arc([64 - 56, 64 - 56, 64 + 56, 64 + 56], a0, a0 + 24, fill=(255, 250, 230, 230), width=3)
    dd.ellipse([64 - 28, 64 - 28, 64 + 28, 64 + 28], fill=(0, 0, 0, 0))
    out["bh_disc"] = disc.filter(ImageFilter.GaussianBlur(0.7))
    return out


# -----------------------------------------------------------------------------
#  Stats (photosensitivity tests) + output
# -----------------------------------------------------------------------------
def srgb_lin(c):
    c = c / 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


LIN = [srgb_lin(i) for i in range(256)]


def stats_of(img):
    """cover = mean alpha; lum = mean(alpha * relative luminance); bright = share
    of the screen that is near white; red = share that is saturated red."""
    small = img.resize((128, 72), Image.BILINEAR) if img.size == (W, H) else img
    px = list(getattr(small, "get_flattened_data", small.getdata)())
    n = len(px)
    cover = lum = bright = red = 0.0
    for r_, g_, b_, a_ in px:
        a = a_ / 255
        L = 0.2126 * LIN[r_] + 0.7152 * LIN[g_] + 0.0722 * LIN[b_]
        cover += a
        lum += a * L
        if a > 0.5 and L > 0.8:
            bright += 1
        if a > 0.5 and r_ > 150 and r_ > 2.2 * g_ and r_ > 2.2 * b_:
            red += 1
    return {"cover": round(cover / n, 4), "lum": round(lum / n, 4), "bright": round(bright / n, 4), "red": round(red / n, 4)}


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(POUT, exist_ok=True)
    os.makedirs(os.path.dirname(STATS), exist_ok=True)
    keep = set()
    stats = {}
    sheet_rows = []
    for fid, fn in ARTS.items():
        frames = fn()
        frames.update(TWEENS[fid]())  # V2.13 in-betweens
        row = []
        for name, img in frames.items():
            tex = f"{fid}_{name}"
            img.save(os.path.join(OUT, f"{tex}.png"), optimize=True)
            keep.add(f"{tex}.png")
            stats[tex] = stats_of(img)
            row.append((tex, img))
        sheet_rows.append(row)
    for name, img in art_shared().items():
        img.save(os.path.join(OUT, f"{name}.png"), optimize=True)
        keep.add(f"{name}.png")
        stats[name] = stats_of(img) if img.size == (W, H) else {"cover": 1, "lum": 0, "bright": 0, "red": 0}
    for f in os.listdir(OUT):  # drop V2.10 frames that are no longer used
        if f.endswith(".png") and f not in keep:
            os.remove(os.path.join(OUT, f))
    for name, img in particle_textures().items():
        img.save(os.path.join(POUT, f"{name}.png"), optimize=True)
    with open(STATS, "w") as fh:
        json.dump(stats, fh, indent=1, sort_keys=True)
        fh.write("\n")
    print(f"{len(keep)} frames -> {os.path.relpath(OUT, ROOT)}, particles -> {os.path.relpath(POUT, ROOT)}, stats -> {os.path.relpath(STATS, ROOT)}")
    if "--preview" in sys.argv:
        tw, th, pad = 192, 108, 6
        cols = max(len(r) for r in sheet_rows)
        sheet = Image.new("RGBA", (cols * (tw + pad) + pad, len(sheet_rows) * (th + pad) + pad), (40, 40, 40, 255))
        checker = Image.new("RGBA", (tw, th), (90, 110, 90, 255))  # stands in for the game scene
        for ri, row in enumerate(sheet_rows):
            for ci, (_, img) in enumerate(row):
                cell = checker.copy()
                cell.alpha_composite(img.resize((tw, th), Image.LANCZOS))
                sheet.alpha_composite(cell, (pad + ci * (tw + pad), pad + ri * (th + pad)))
        p = os.path.join(ROOT, "docs", "flash-fx-preview.png")
        sheet.convert("RGB").save(p, optimize=True)
        print("preview ->", os.path.relpath(p, ROOT))


if __name__ == "__main__":
    main()
