// Generates the "Lowfire" textures for the resource pack (run once; the
// output PNGs are committed, the build does not need this script).
//
//   node tools/gen-lowfire.mjs <dir with vanilla fire PNGs> [shiftPx=7]
//
// Input: vanilla fire_0.png, fire_1.png, soul_fire_0.png, soul_fire_1.png
// (textures/blocks) and flame_atlas.png (textures) from Mojang/bedrock-samples
// v1.26.30.5. Each is a 16x512 RGBA flip-book (32 frames of 16x16). Every
// frame is moved down by `shiftPx` pixels and the rows above it become fully
// transparent, so the flames only cover the bottom part of the screen when
// you are burning. Same size, same frame count, same animation: only the
// picture changes. No PBR / texture_set files are added.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { inflateSync, deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

// ---- minimal PNG (8-bit RGBA, non-interlaced) --------------------------------
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

export function decodePng(buf) {
  let off = 8;
  let w = 0;
  let h = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      if (data[8] !== 8 || data[9] !== 6 || data[12] !== 0) throw new Error("only 8-bit RGBA non-interlaced PNGs are supported");
    } else if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = w * bpp;
  const out = Buffer.alloc(w * h * bpp);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = v & 0xff;
    }
  }
  return { w, h, data: out };
}

export function encodePng({ w, h, data }) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const chunk = (type, body) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, "ascii"), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(tb));
    return Buffer.concat([len, tb, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Move every square frame of a vertical flip-book down by `shift` pixels. */
export function lowerFrames(img, shift) {
  const { w, h, data } = img;
  const frame = w;
  const out = Buffer.alloc(data.length); // transparent
  for (let f = 0; f < h / frame; f++) {
    for (let y = 0; y < frame - shift; y++) {
      const src = (f * frame + y) * w * 4;
      const dst = (f * frame + y + shift) * w * 4;
      data.copy(out, dst, src, src + w * 4);
    }
  }
  return { w, h, data: out };
}

export const FILES = [
  ["fire_0.png", "textures/blocks/fire_0.png"],
  ["fire_1.png", "textures/blocks/fire_1.png"],
  ["soul_fire_0.png", "textures/blocks/soul_fire_0.png"],
  ["soul_fire_1.png", "textures/blocks/soul_fire_1.png"],
  ["flame_atlas.png", "textures/flame_atlas.png"],
];
function main() {
  const [, , srcDir, shiftArg] = process.argv;
  if (!srcDir) {
    console.error("usage: node tools/gen-lowfire.mjs <vanilla-fire-dir> [shiftPx]");
    process.exit(1);
  }
  const SHIFT = Number(shiftArg ?? 7);
  for (const [src, dst] of FILES) {
    const img = decodePng(readFileSync(join(srcDir, src)));
    if (img.h % img.w !== 0) throw new Error(`${src}: not a square-frame flip-book`);
    const outPath = join(root, "packs", "TierPVP_RP", dst);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, encodePng(lowerFrames(img, SHIFT)));
    console.log(`${dst}: ${img.w}x${img.h}, ${img.h / img.w} frames lowered by ${SHIFT}px`);
  }
}
if (isMain) main();
