// Generates the TOJI WORM companion texture (V2.4.1).
// Original pixel art made here from scratch (no copied assets): a small
// violet cave worm with lavender rings, a pale belly and two eyes.
//   node tools/gen-worm.mjs  ->  packs/TierPVP_RP/textures/entity/tpvp/toji_worm.png
// Box-UV layout (see packs/TierPVP_RP/models/entity/toji_worm.geo.json):
//   head 4x4x4 at uv [0,0], body 4x4x4 at uv [0,8], tail 2x2x2 at uv [16,0].
import { writeFileSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { encodePng } from "./gen-lowfire.mjs";

const W = 32, H = 16;
const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const data = Buffer.alloc(W * H * 4);
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const C = { dark: hex("#3b1a5a"), body: hex("#5b2a86"), ring: hex("#9b6fd1"), belly: hex("#d9c3f0"), eye: hex("#ffffff"), pupil: hex("#14081f"), mouth: hex("#ff6fa8") };
const set = (x, y, c) => {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  data.set(c, (y * W + x) * 4);
};
const rect = (x, y, w, h, c) => {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, c);
};
/** Box UV faces of a cube (u,v,w,h,d). */
function faces(u, v, w, h, d) {
  return {
    top: [u + d, v, w, d],
    bottom: [u + d + w, v, w, d],
    east: [u, v + d, d, h],
    north: [u + d, v + d, w, h],
    west: [u + d + w, v + d, d, h],
    south: [u + 2 * d + w, v + d, w, h],
  };
}
// Head: darker violet, belly underneath, eyes + mouth on the front (north) and back.
{
  const f = faces(0, 0, 4, 4, 4);
  for (const k of Object.keys(f)) rect(...f[k], C.dark);
  rect(...f.bottom, C.belly);
  for (const k of ["north", "south"]) {
    const [x, y] = f[k];
    set(x, y + 1, C.eye);
    set(x + 3, y + 1, C.eye);
    set(x, y + 2, C.pupil);
    set(x + 3, y + 2, C.pupil);
    set(x + 1, y + 3, C.mouth);
    set(x + 2, y + 3, C.mouth);
  }
  // little highlight on top
  set(f.top[0] + 1, f.top[1] + 1, C.ring);
}
// Body segment: violet with a lavender ring across the middle, pale belly.
{
  const f = faces(0, 8, 4, 4, 4);
  for (const k of Object.keys(f)) rect(...f[k], C.body);
  rect(...f.bottom, C.belly);
  for (const k of ["top", "east", "west"]) {
    const [x, y, w, h] = f[k];
    if (k === "top") rect(x, y + 1, w, 1, C.ring);
    else rect(x + 1, y, 1, h, C.ring);
  }
  // speckles
  set(f.top[0] + 2, f.top[1] + 3, C.dark);
  set(f.east[0] + 3, f.east[1] + 1, C.dark);
  set(f.west[0], f.west[1] + 2, C.dark);
}
// Tail tip.
{
  const f = faces(16, 0, 2, 2, 2);
  for (const k of Object.keys(f)) rect(...f[k], C.ring);
  rect(...f.bottom, C.belly);
}
const out = join(root, "packs", "TierPVP_RP", "textures", "entity", "tpvp", "toji_worm.png");
writeFileSync(out, encodePng({ w: W, h: H, data }));
console.log(`wrote ${out}`);
