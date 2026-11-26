// Renders top-down previews of every map into docs/maps/*.png (tiny PNG encoder, no deps).
// Run: node --import ./tests/register.mjs tools/preview-maps.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { Plan } from "../packs/TierPVP_BP/scripts/builder.js";
import { MAPS, SUMO_MAP, buildLobby, LOBBY_R } from "../packs/TierPVP_BP/scripts/maps.js";
import { FFA_ARENAS, DUEL_ARENAS } from "../packs/TierPVP_BP/scripts/arenas.js";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";

// ---- minimal PNG writer ----
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const COLORS = {
  sandstone: [216, 203, 155], smooth_sandstone: [223, 214, 170], cut_sandstone: [200, 185, 130], chiseled_stone_bricks: [120, 120, 120],
  stone_bricks: [125, 125, 125], mossy_stone_bricks: [105, 125, 95], cracked_stone_bricks: [110, 110, 110], gold_block: [250, 210, 60],
  quartz_block: [236, 230, 222], sea_lantern: [170, 220, 210], grass_block: [95, 160, 60], coarse_dirt: [120, 85, 60], dirt: [134, 96, 67],
  oak_leaves: [60, 120, 40], spruce_leaves: [45, 85, 50], oak_log: [100, 80, 50], spruce_log: [60, 45, 30], cobblestone: [120, 120, 120],
  mossy_cobblestone: [95, 115, 90], blackstone: [42, 36, 41], polished_blackstone_bricks: [55, 48, 56], crimson_nylium: [140, 25, 25],
  soul_soil: [75, 57, 46], netherrack: [110, 50, 50], nether_brick: [60, 30, 35], red_nether_brick: [100, 20, 25], shroomlight: [240, 150, 70],
  glowstone: [250, 220, 130], gilded_blackstone: [80, 60, 30], polished_basalt: [90, 90, 95], obsidian: [20, 15, 35], crying_obsidian: [60, 20, 110],
  white_concrete: [230, 235, 235], red_concrete: [150, 35, 35], light_gray_concrete: [160, 160, 155], polished_deepslate: [70, 70, 75],
  deepslate_bricks: [80, 80, 85], black_concrete: [10, 10, 15], diamond_block: [100, 220, 220], emerald_block: [40, 200, 90], yellow_concrete: [240, 175, 21], lime_concrete: [94, 168, 24], light_blue_concrete: [36, 137, 199], cyan_concrete: [21, 119, 136], magenta_concrete: [169, 48, 159], orange_concrete: [224, 97, 1], purple_concrete: [100, 32, 156], green_concrete: [73, 91, 36], stone: [125, 125, 125],
};

function topdown(plan, cx, cz, r, file, scale = 6) {
  const top = new Map();
  for (const op of plan.ops) {
    const id = (typeof op.block === "string" ? op.block : op.block.id).replace("minecraft:", "");
    for (let x = op.a.x; x <= op.b.x; x++) for (let z = op.a.z; z <= op.b.z; z++) {
      const k = `${x},${z}`;
      const cur = top.get(k);
      if (id === "air") { if (cur && cur.y >= op.a.y && cur.y <= op.b.y) top.delete(k); continue; }
      if (id === "barrier") continue;
      if (!cur || op.b.y >= cur.y) top.set(k, { y: op.b.y, id });
    }
  }
  const size = (2 * r + 1) * scale;
  const buf = Buffer.alloc(size * size * 3);
  for (let px = 0; px < size; px++) for (let pz = 0; pz < size; pz++) {
    const x = cx - r + Math.floor(px / scale), z = cz - r + Math.floor(pz / scale);
    const t = top.get(`${x},${z}`);
    let c = [24, 26, 38];
    if (t) {
      c = COLORS[t.id] ?? [255, 0, 255];
      const shade = Math.max(0.75, Math.min(1.25, 1 + (t.y - 140) * 0.035));
      c = c.map((v) => Math.min(255, Math.round(v * shade)));
    }
    const i = (pz * size + px) * 3;
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
  }
  writeFileSync(file, png(size, size, buf));
}

mkdirSync("docs/maps", { recursive: true });
for (const map of Object.values(MAPS)) {
  const a = FFA_ARENAS.find((x) => x.mapId === map.id);
  const p = new Plan(); map.build(p, a.center, a.radius, "ffa");
  topdown(p, a.center.x, a.center.z, a.radius + 6, `docs/maps/${map.id}.png`);
}
const s = DUEL_ARENAS.find((x) => x.mapId === "sumo");
const sp = new Plan(); SUMO_MAP.build(sp, s.center, s.radius, "duel");
topdown(sp, s.center.x, s.center.z, s.radius + 3, "docs/maps/sumo.png", 12);
const L = CONFIG.world.lobby;
topdown(buildLobby(L), L.x, L.z, LOBBY_R + 1, "docs/maps/lobby.png", 7);
console.log("previews written");
