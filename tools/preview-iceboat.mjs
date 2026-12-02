// V2.11: top-down previews of the three Ice Boat tracks -> docs/maps/iceboat-<id>.png
// light blue = road, grey = wall, ORANGE = road added by the V2.11 wider turns,
// red ticks = checkpoint gates (gate 0 / start-finish in white). 2 px per block.
// Run: node --import ./tests/register.mjs tools/preview-iceboat.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import * as L from "../packs/TierPVP_BP/scripts/iceboatlogic.js";
import * as M from "../packs/TierPVP_BP/scripts/iceboatmap.js";

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (b) => {
  let c = -1;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const A = M.ICE_AREA;
const S = 2;
mkdirSync("docs/maps", { recursive: true });
for (const id of L.TRACK_IDS) {
  const tk = L.trackDef(id);
  const segs = L.segments(tk.points);
  const gh = L.gateHalves(segs, tk.gateHalf, tk.roadHalf, L.trackPlan(id));
  const W = (A.x2 - A.x1 + 1) * S;
  const H = (A.z2 - A.z1 + 1) * S;
  const rgb = Buffer.alloc(W * H * 3);
  const put = (x, z, c) => {
    for (let dy = 0; dy < S; dy++)
      for (let dx = 0; dx < S; dx++) {
        const px = (x - A.x1) * S + dx;
        const py = (z - A.z1) * S + dy;
        if (px < 0 || py < 0 || px >= W || py >= H) continue;
        rgb.set(c, (py * W + px) * 3);
      }
  };
  let added = 0;
  for (let z = A.z1; z <= A.z2; z++)
    for (let x = A.x1; x <= A.x2; x++) {
      const k = M.trackCell(x, z, id);
      const old = L.cellKind(x, z, segs, tk.roadHalf, tk.wallHalf);
      if (k === "road" && old !== "road") added++;
      put(x, z, k === "road" ? (old === "road" ? [150, 205, 240] : [255, 150, 40]) : k === "wall" ? [95, 95, 105] : [232, 240, 246]);
    }
  for (const s of segs) {
    const perp = { x: -s.d.z, z: s.d.x };
    for (let t = -gh[s.i]; t <= gh[s.i]; t += 0.5) put(Math.floor(s.mid.x + perp.x * t), Math.floor(s.mid.z + perp.z * t), s.i === 0 ? [255, 255, 255] : [200, 30, 40]);
  }
  writeFileSync(`docs/maps/iceboat-${id}.png`, png(W, H, rgb));
  console.log(`docs/maps/iceboat-${id}.png  +${added} road cells from wider turns`);
}
