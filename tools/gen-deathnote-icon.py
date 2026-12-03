#!/usr/bin/env python3
"""V2.12: 16x16 icon for the ADMIN Death Note item (tierpvp:deathnote).
A plain black notebook: dark cover, light page edge, a thin red ribbon and a
grey title box (no text, nothing graphic). Pure stdlib (zlib) PNG writer."""
import struct, zlib, os

K = (18, 18, 22, 255)     # cover
E = (40, 40, 48, 255)     # cover edge / spine
P = (226, 222, 210, 255)  # pages
R = (176, 28, 36, 255)    # ribbon
G = (120, 120, 128, 255)  # title box
T = (0, 0, 0, 0)

rows = [
    "................",
    "..EEEEEEEEEEEE..",
    "..EKKKKKKKKKKKP.",
    "..EKKKKKKKKKKKP.",
    "..EKKGGGGGGKKKP.",
    "..EKKGKKKKGKKKP.",
    "..EKKGGGGGGKKKP.",
    "..EKKKKKKKKKKKP.",
    "..EKKKKKKKKKKKP.",
    "..EKKKKKKKKKKKP.",
    "..EKKKKKKKKKKKP.",
    "..EKKKKKKKKKRKP.",
    "..EKKKKKKKKKRKP.",
    "..EEEEEEEEEEREE.",
    "............R...",
    "................",
]
pal = {".": T, "K": K, "E": E, "P": P, "R": R, "G": G}

def png(path):
    raw = b"".join(b"\x00" + b"".join(bytes(pal[c]) for c in row) for row in rows)
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16, 16, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
png(os.path.join(root, "packs", "TierPVP_RP", "textures", "tpvp_items", "deathnote_icon.png"))
print("wrote deathnote_icon.png")
