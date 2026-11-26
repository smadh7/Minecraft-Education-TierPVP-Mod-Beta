// Packages the add-on for Minecraft Education / Bedrock:
//   dist/TierPVP.mcaddon         <- double-click to import both packs
//   dist/TierPVP_BP.mcpack, dist/TierPVP_RP.mcpack
// Dependency-free: contains a tiny ZIP (deflate) writer.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";
import { deflateRawSync } from "node:zlib";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const out = join(root, "dist");
mkdirSync(out, { recursive: true });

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

/** @param {{name: string, data: Buffer}[]} entries */
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  // Fixed DOS timestamp (2026-01-01 00:00) => reproducible builds.
  const time = 0, date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name.replace(/\\/g, "/"), "utf8");
    const comp = deflateRawSync(data, { level: 9 });
    const useDeflate = comp.length < data.length;
    const body = useDeflate ? comp : data;
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // utf-8 names
    lh.writeUInt16LE(useDeflate ? 8 : 0, 8);
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(useDeflate ? 8 : 0, 10);
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

function walk(dir) {
  const res = [];
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) res.push(...walk(p));
    else if (!f.startsWith(".")) res.push(p);
  }
  return res;
}

const packsDir = join(root, "packs");
// Only the main BP + RP go into the default bundle. The optional ChatRanks
// pack needs Beta APIs, so it is packaged separately (if present).
const main = ["TierPVP_BP", "TierPVP_RP"];
const all = readdirSync(packsDir).filter((d) => existsSync(join(packsDir, d, "manifest.json")));
const addon = [];
for (const pack of all) {
  const files = walk(join(packsDir, pack));
  const entries = files.map((f) => ({ name: relative(join(packsDir, pack), f), data: readFileSync(f) }));
  writeFileSync(join(out, `${pack}.mcpack`), zip(entries));
  if (main.includes(pack)) for (const e of entries) addon.push({ name: `${pack}/${e.name}`, data: e.data });
  console.log(`  ${pack}.mcpack  (${entries.length} files)`);
}
writeFileSync(join(out, "TierPVP.mcaddon"), zip(addon));
console.log(`  TierPVP.mcaddon (${addon.length} files)\nBuild complete -> dist/`);

// `node tools/build.mjs --release` also writes versioned, ready-to-download
// copies to releases/v<version>/ (committed to Git so people without Node can
// grab them straight from GitHub).
if (process.argv.includes("--release")) {
  const ver = JSON.parse(readFileSync(join(packsDir, "TierPVP_BP", "manifest.json"), "utf8")).header.version.join(".");
  const relDir = join(root, "releases", `v${ver}`);
  mkdirSync(relDir, { recursive: true });
  const copies = [
    ["TierPVP.mcaddon", `TierPVP-v${ver}.mcaddon`],
    ["TierPVP_BP.mcpack", `TierPVP_BP-v${ver}.mcpack`],
    ["TierPVP_RP.mcpack", `TierPVP_RP-v${ver}.mcpack`],
  ];
  for (const [from, to] of copies) writeFileSync(join(relDir, to), readFileSync(join(out, from)));
  console.log(`Release files -> releases/v${ver}/ (${copies.map((c) => c[1]).join(", ")})`);
}
