// Generates the V2.8 pet + billboard models, textures and animations.
// ALL ART IS ORIGINAL pixel art made here from simple shapes (no copied
// assets, no copied character designs):
//   - pet_cleaver   a blunt, cloth-wrapped office cleaver (Nanami-themed reward)
//   - pet_sahur     a little wooden log critter with a drum club (brainrot-themed)
//   - pet_leader_a  a chibi suited figure, gold hair + red tie   (Trump corner)
//   - pet_leader_b  a chibi suited figure, grey hair + blue tie  (Netanyahu corner)
//   - pet_orb       a cosmic shard with a ring (Cosmic Garou reward)
//   - pet_spirit    a small ghost bound by a golden vow chain (King of Vows reward)
//   - billboard_0..4  the five rotating "brainrot" corner images (original creatures)
//   node tools/gen-pets.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve, join } from "node:path";
import { encodePng } from "./gen-lowfire.mjs";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const RP = join(root, "packs", "TierPVP_RP");
const hex = (h, a = 255) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), a];
const CLEAR = [0, 0, 0, 0];

function canvas(w, h) {
  const data = Buffer.alloc(w * h * 4);
  const c = {
    w,
    h,
    data,
    set(x, y, col) {
      x = Math.round(x);
      y = Math.round(y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      data.set(col, (y * w + x) * 4);
    },
    rect(x, y, rw, rh, col) {
      for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) c.set(x + i, y + j, col);
    },
    ellipse(cx, cy, rx, ry, col) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) c.set(x, y, col);
    },
    line(x0, y0, x1, y1, col) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let i = 0; i <= n; i++) c.set(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, col);
    },
  };
  return c;
}
/** Box-UV faces of a cube (u,v,w,h,d) -> [x,y,w,h]. */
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
const paintAll = (c, f, col) => Object.values(f).forEach((r) => c.rect(...r, col));
const sides = (f) => [f.east, f.north, f.west, f.south];

const geos = [];
function geo(id, tw, th, bones, vis = [2, 2.5]) {
  geos.push({
    description: { identifier: `geometry.tpvp.${id}`, texture_width: tw, texture_height: th, visible_bounds_width: vis[0], visible_bounds_height: vis[1], visible_bounds_offset: [0, vis[1] / 2, 0] },
    bones: [{ name: "root", pivot: [0, 0, 0] }, ...bones.map((b) => ({ parent: "root", ...b }))],
  });
}
const textures = {};
const tex = (name, c) => (textures[name] = c);

// ---- cleaver -------------------------------------------------------------------
{
  const c = canvas(64, 32);
  geo("pet_cleaver", 64, 32, [
    { name: "blade", pivot: [0, 10, 0], cubes: [{ origin: [-1, 6, -4], size: [2, 12, 8], uv: [0, 0] }, { origin: [-1.5, 8, -4.5], size: [3, 3, 9], uv: [40, 0] }] },
    { name: "grip", pivot: [0, 6, 0], cubes: [{ origin: [-1.5, 1, -1.5], size: [3, 5, 3], uv: [24, 0] }] },
  ]);
  const blade = faces(0, 0, 2, 12, 8);
  paintAll(c, blade, hex("#9aa3ad"));
  for (const f of [blade.east, blade.west]) {
    c.rect(f[0], f[1], f[2], 1, hex("#e3e8ee")); // bright cutting edge on top
    c.rect(f[0], f[1] + f[3] - 2, f[2], 2, hex("#6d7580"));
    c.set(f[0] + 5, f[1] + 3, hex("#c5ccd4"));
  }
  const cloth = faces(40, 0, 3, 3, 9);
  paintAll(c, cloth, hex("#efe3c2"));
  for (const r of Object.values(cloth)) for (let i = 0; i < r[2] + r[3]; i += 3) c.line(r[0] + i, r[1], r[0] + i - r[3], r[1] + r[3] - 1, hex("#b9a77a")); // original diagonal weave
  const grip = faces(24, 0, 3, 5, 3);
  paintAll(c, grip, hex("#2b2420"));
  for (const r of sides(grip)) c.rect(r[0], r[1] + 2, r[2], 1, hex("#5a4b40"));
  tex("pet_cleaver", c);
}

// ---- sahur (log critter) --------------------------------------------------------
{
  const c = canvas(64, 64);
  geo("pet_sahur", 64, 64, [
    { name: "body", pivot: [0, 5, 0], cubes: [{ origin: [-3, 5, -3], size: [6, 12, 6], uv: [0, 0] }] },
    { name: "rightArm", pivot: [4, 14, 0], cubes: [{ origin: [3, 9, -1], size: [2, 6, 2], uv: [24, 0] }] },
    { name: "leftArm", pivot: [-4, 14, 0], cubes: [{ origin: [-5, 9, -1], size: [2, 6, 2], uv: [32, 0] }] },
    { name: "club", parent: "rightArm", pivot: [4, 9, 0], rotation: [-35, 0, 0], cubes: [{ origin: [3, 9, -1], size: [2, 10, 2], uv: [40, 0] }] },
    { name: "rightLeg", pivot: [1, 5, 0], cubes: [{ origin: [0, 0, -1], size: [2, 5, 2], uv: [24, 8] }] },
    { name: "leftLeg", pivot: [-1, 5, 0], cubes: [{ origin: [-2, 0, -1], size: [2, 5, 2], uv: [32, 8] }] },
  ]);
  const body = faces(0, 0, 6, 12, 6);
  paintAll(c, body, hex("#8a5a2b"));
  for (const r of sides(body)) for (let x = 0; x < r[2]; x += 2) c.rect(r[0] + x, r[1], 1, r[3], hex("#6e4520")); // bark grooves
  for (const r of [body.top, body.bottom]) {
    c.rect(...r, hex("#d9b27a"));
    c.rect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2, hex("#b98a50"));
    c.rect(r[0] + 2, r[1] + 2, r[2] - 4, r[3] - 4, hex("#d9b27a"));
  }
  const n = body.north; // face
  c.rect(n[0] + 1, n[1] + 2, 1, 2, hex("#ffffff"));
  c.rect(n[0] + 4, n[1] + 2, 1, 2, hex("#ffffff"));
  c.set(n[0] + 1, n[1] + 3, hex("#111111"));
  c.set(n[0] + 4, n[1] + 3, hex("#111111"));
  c.rect(n[0] + 1, n[1] + 6, 4, 1, hex("#3a1d0a"));
  c.set(n[0] + 2, n[1] + 7, hex("#3a1d0a"));
  c.set(n[0] + 3, n[1] + 7, hex("#3a1d0a"));
  for (const u of [24, 32]) paintAll(c, faces(u, 0, 2, 6, 2), hex("#7a4d24"));
  for (const u of [24, 32]) paintAll(c, faces(u, 8, 2, 5, 2), hex("#6e4520"));
  const club = faces(40, 0, 2, 10, 2);
  paintAll(c, club, hex("#c99a5b"));
  for (const r of sides(club)) c.rect(r[0], r[1] + r[3] - 3, r[2], 3, hex("#5a3518"));
  tex("pet_sahur", c);
}

// ---- leaders (chibi suited figures, original) -----------------------------------
function leader(name, o) {
  const c = canvas(64, 64);
  const head = faces(0, 0, 8, 8, 8);
  paintAll(c, head, hex(o.skin));
  const fn = head.north;
  c.rect(fn[0] + 2, fn[1] + 3, 1, 1, hex("#1b1b1b"));
  c.rect(fn[0] + 5, fn[1] + 3, 1, 1, hex("#1b1b1b"));
  c.rect(fn[0] + 2, fn[1] + 2, 2, 1, hex(o.brow));
  c.rect(fn[0] + 4, fn[1] + 2, 2, 1, hex(o.brow));
  c.rect(fn[0] + 3, fn[1] + 6, 2, 1, hex("#8a3b3b"));
  c.rect(...head.top, hex(o.hair));
  for (const r of [head.east, head.west, head.south]) c.rect(r[0], r[1], r[2], o.hairDrop, hex(o.hair));
  c.rect(fn[0], fn[1], fn[2], 1, hex(o.hair));
  const hair = faces(0, 32, 9, 3, 9);
  paintAll(c, hair, hex(o.hair));
  c.rect(...hair.bottom, CLEAR);
  c.rect(hair.north[0], hair.north[1] + 1, hair.north[2], 2, CLEAR); // open front so the face shows
  for (const r of sides(hair)) for (let x = 0; x < r[2]; x += 3) c.set(r[0] + x, r[1] + 2, hex(o.hairShade));
  const body = faces(0, 16, 6, 6, 4);
  paintAll(c, body, hex(o.suit));
  const bn = body.north;
  c.rect(bn[0] + 2, bn[1], 2, 6, hex("#f4f4f4"));
  c.rect(bn[0] + 2, bn[1] + 1, 2, o.tieLen, hex(o.tie));
  for (const u of [24, 32]) {
    const a = faces(u, 16, 2, 6, 2);
    paintAll(c, a, hex(o.suit));
    for (const r of sides(a)) c.rect(r[0], r[1] + r[3] - 1, r[2], 1, hex(o.skin));
  }
  for (const u of [40, 48]) paintAll(c, faces(u, 16, 2, 4, 2), hex(o.trousers));
  tex(name, c);
}
const leaderBones = [
  { name: "head", pivot: [0, 10, 0], cubes: [{ origin: [-4, 10, -4], size: [8, 8, 8], uv: [0, 0] }, { origin: [-4.5, 16, -4.5], size: [9, 3, 9], uv: [0, 32] }] },
  { name: "body", pivot: [0, 4, 0], cubes: [{ origin: [-3, 4, -2], size: [6, 6, 4], uv: [0, 16] }] },
  { name: "rightArm", pivot: [4, 10, 0], cubes: [{ origin: [3, 4, -1], size: [2, 6, 2], uv: [24, 16] }] },
  { name: "leftArm", pivot: [-4, 10, 0], cubes: [{ origin: [-5, 4, -1], size: [2, 6, 2], uv: [32, 16] }] },
  { name: "rightLeg", pivot: [1, 4, 0], cubes: [{ origin: [0, 0, -1], size: [2, 4, 2], uv: [40, 16] }] },
  { name: "leftLeg", pivot: [-1, 4, 0], cubes: [{ origin: [-2, 0, -1], size: [2, 4, 2], uv: [48, 16] }] },
];
geo("pet_leader", 64, 64, leaderBones);
leader("pet_leader_a", { skin: "#f2b48a", hair: "#f3c94a", hairShade: "#d9a92c", brow: "#e0b54a", hairDrop: 2, suit: "#1f2a4d", trousers: "#1a2240", tie: "#c8202a", tieLen: 5 });
leader("pet_leader_b", { skin: "#e9b896", hair: "#c9c9c9", hairShade: "#9d9d9d", brow: "#8f8f8f", hairDrop: 1, suit: "#2e3136", trousers: "#26292d", tie: "#2f5fb8", tieLen: 4 });

// ---- cosmic orb -------------------------------------------------------------------
{
  const c = canvas(64, 32);
  geo("pet_orb", 64, 32, [
    { name: "core", pivot: [0, 10, 0], cubes: [{ origin: [-2, 8, -2], size: [4, 4, 4], uv: [0, 0] }, { origin: [-3, 7, -3], size: [6, 6, 6], uv: [0, 8] }] },
    { name: "ring", pivot: [0, 10, 0], rotation: [20, 0, 15], cubes: [{ origin: [-5, 9.5, -5], size: [10, 1, 10], uv: [24, 0] }] },
  ]);
  paintAll(c, faces(0, 0, 4, 4, 4), hex("#5ff2f2"));
  const shell = faces(0, 8, 6, 6, 6);
  paintAll(c, shell, hex("#3b1466"));
  for (const r of Object.values(shell))
    for (let y = 0; y < r[3]; y++)
      for (let x = 0; x < r[2]; x++) {
        if ((x + y) % 3 === 0) c.set(r[0] + x, r[1] + y, CLEAR);
        else if ((x * 7 + y * 3) % 11 === 0) c.set(r[0] + x, r[1] + y, hex("#d58bff"));
      }
  const ring = faces(24, 0, 10, 1, 10);
  paintAll(c, ring, hex("#a35cff"));
  for (const r of [ring.top, ring.bottom]) c.rect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2, CLEAR);
  tex("pet_orb", c);
}

// ---- vow spirit ----------------------------------------------------------------------
{
  const c = canvas(64, 32);
  geo("pet_spirit", 64, 32, [
    { name: "body", pivot: [0, 6, 0], cubes: [{ origin: [-3, 6, -3], size: [6, 7, 6], uv: [0, 0] }, { origin: [-2, 3, -2], size: [4, 3, 4], uv: [24, 0] }] },
    { name: "chain", pivot: [0, 8.5, 0], cubes: [{ origin: [-3.5, 8, -3.5], size: [7, 1, 7], uv: [0, 16] }] },
  ]);
  const b = faces(0, 0, 6, 7, 6);
  paintAll(c, b, hex("#c9f1ff", 230));
  c.rect(b.north[0] + 1, b.north[1] + 2, 1, 2, hex("#13304a"));
  c.rect(b.north[0] + 4, b.north[1] + 2, 1, 2, hex("#13304a"));
  c.rect(b.north[0] + 2, b.north[1] + 5, 2, 1, hex("#7fb4d6"));
  paintAll(c, faces(24, 0, 4, 3, 4), hex("#a8e2f7", 200));
  const ch = faces(0, 16, 7, 1, 7);
  paintAll(c, ch, hex("#e8b53a"));
  for (const r of Object.values(ch)) for (let x = 1; x < r[2]; x += 2) c.set(r[0] + x, r[1], hex("#9c7414"));
  for (const r of [ch.top, ch.bottom]) c.rect(r[0] + 1, r[1] + 1, r[2] - 2, r[3] - 2, CLEAR);
  tex("pet_spirit", c);
}

// ---- billboard (48x32 px picture on a 1 px panel) --------------------------------------
geo("billboard", 128, 64, [{ name: "panel", pivot: [0, 0, 0], cubes: [{ origin: [-24, 0, 0], size: [48, 32, 1], uv: [0, 0] }] }], [4, 3]);
const FONT = {
  A: ["010", "101", "111", "101", "101"], B: ["110", "101", "110", "101", "110"], C: ["011", "100", "100", "100", "011"], D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"], G: ["011", "100", "101", "101", "011"], H: ["101", "101", "111", "101", "101"], I: ["111", "010", "010", "010", "111"],
  J: ["001", "001", "001", "101", "010"], K: ["101", "110", "100", "110", "101"], L: ["100", "100", "100", "100", "111"], M: ["101", "111", "111", "101", "101"],
  N: ["110", "101", "101", "101", "101"], O: ["010", "101", "101", "101", "010"], P: ["110", "101", "110", "100", "100"], R: ["110", "101", "110", "101", "101"],
  S: ["011", "100", "010", "001", "110"], T: ["111", "010", "010", "010", "010"], U: ["101", "101", "101", "101", "111"], W: ["101", "101", "111", "111", "101"],
  Y: ["101", "101", "010", "010", "010"], " ": ["000", "000", "000", "000", "000"],
};
function text(c, x, y, s, col) {
  for (const ch of s) {
    const g = FONT[ch] ?? FONT[" "];
    g.forEach((row, j) => [...row].forEach((v, i) => v === "1" && c.set(x + i, y + j, col)));
    x += 4;
  }
}
/** Draw a picture on the front face (u=1, v=1, 48x32), mirrored onto the back. */
function board(name, bg, draw) {
  const c = canvas(128, 64);
  const f = faces(0, 0, 48, 32, 1);
  paintAll(c, f, hex("#2a2a2a"));
  const pic = canvas(48, 32);
  pic.rect(0, 0, 48, 32, hex(bg));
  draw(pic);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 48; x++) {
      const i = (y * 48 + x) * 4;
      const col = [...pic.data.subarray(i, i + 4)];
      c.set(f.north[0] + x, f.north[1] + y, col);
      c.set(f.south[0] + 47 - x, f.south[1] + y, col);
    }
  // frame
  for (const r of [f.north, f.south]) {
    c.rect(r[0], r[1], r[2], 1, hex("#ff4fd8"));
    c.rect(r[0], r[1] + r[3] - 1, r[2], 1, hex("#ff4fd8"));
    c.rect(r[0], r[1], 1, r[3], hex("#ff4fd8"));
    c.rect(r[0] + r[2] - 1, r[1], 1, r[3], hex("#ff4fd8"));
  }
  tex(name, c);
}
board("billboard_0", "#ffd36b", (p) => {
  // LOG DRUMMER: an original log critter with a club
  p.rect(18, 7, 10, 17, hex("#8a5a2b"));
  for (let x = 18; x < 28; x += 2) p.rect(x, 7, 1, 17, hex("#6e4520"));
  p.rect(18, 6, 10, 2, hex("#d9b27a"));
  p.rect(20, 11, 2, 2, hex("#ffffff"));
  p.rect(24, 11, 2, 2, hex("#ffffff"));
  p.set(21, 12, hex("#000000"));
  p.set(25, 12, hex("#000000"));
  p.rect(20, 16, 6, 1, hex("#3a1d0a"));
  p.rect(28, 13, 3, 2, hex("#7a4d24"));
  p.line(31, 14, 37, 4, hex("#c99a5b"));
  p.line(32, 14, 38, 4, hex("#c99a5b"));
  p.rect(20, 24, 2, 3, hex("#6e4520"));
  p.rect(24, 24, 2, 3, hex("#6e4520"));
  text(p, 2, 26, "TUNG TUNG", hex("#5a1a00"));
});
board("billboard_1", "#7fd7ff", (p) => {
  // SHARK IN SNEAKERS (original)
  p.ellipse(22, 14, 13, 6, hex("#6f8fa8"));
  p.ellipse(22, 16, 10, 3, hex("#e8eef3"));
  p.line(30, 9, 34, 3, hex("#6f8fa8"));
  p.line(29, 9, 33, 3, hex("#6f8fa8"));
  p.rect(8, 11, 3, 6, hex("#6f8fa8"));
  p.set(14, 12, hex("#000000"));
  for (let x = 12; x < 20; x += 2) p.set(x, 17, hex("#ffffff"));
  p.rect(16, 20, 2, 3, hex("#6f8fa8"));
  p.rect(26, 20, 2, 3, hex("#6f8fa8"));
  p.rect(14, 23, 5, 2, hex("#2f5fe0"));
  p.rect(24, 23, 5, 2, hex("#2f5fe0"));
  text(p, 2, 26, "TRALALA", hex("#0b3a5a"));
});
board("billboard_2", "#bfe3a3", (p) => {
  // CROCO JET (original)
  p.rect(8, 12, 30, 6, hex("#4f8a3a"));
  p.rect(36, 13, 8, 4, hex("#4f8a3a"));
  for (let x = 37; x < 44; x += 2) p.set(x, 17, hex("#ffffff"));
  p.set(38, 13, hex("#000000"));
  p.rect(16, 6, 8, 6, hex("#9aa3ad"));
  p.rect(16, 18, 8, 6, hex("#9aa3ad"));
  p.rect(4, 9, 5, 4, hex("#9aa3ad"));
  p.rect(2, 13, 6, 4, hex("#ff8a1c"));
  text(p, 2, 26, "BOMBARDO", hex("#1d3d12"));
});
board("billboard_3", "#ffc0e8", (p) => {
  // CUPPA BALLERINA (original)
  p.rect(17, 8, 12, 10, hex("#ffffff"));
  p.rect(18, 9, 10, 2, hex("#8a5a2b"));
  p.rect(29, 11, 3, 4, hex("#ffffff"));
  p.set(20, 13, hex("#000000"));
  p.set(25, 13, hex("#000000"));
  p.ellipse(23, 19, 9, 2, hex("#ff6fb5"));
  p.line(21, 20, 19, 25, hex("#f2c9a0"));
  p.line(25, 20, 27, 25, hex("#f2c9a0"));
  text(p, 2, 26, "CAPPUCCINA", hex("#7a1050"));
});
board("billboard_4", "#2b1b3d", (p) => {
  // BRAIN ROT title card (original)
  p.ellipse(24, 11, 10, 7, hex("#ff9ad0"));
  for (let i = 0; i < 6; i++) p.line(16 + i * 3, 6, 18 + i * 3, 16, hex("#d86aa5"));
  p.line(24, 4, 24, 18, hex("#b84d86"));
  text(p, 6, 22, "BRAIN ROT", hex("#ffe14f"));
});

// ---- V2.8 TRAIN CHOKE: a passenger train car (original, generic) --------------
{
  // 16 px = 1 block: 2.5 wide, 3 tall, 7 long (along the track = x axis)
  const c = canvas(512, 128);
  geo(
    "train_car",
    512,
    128,
    [
      { name: "car", pivot: [0, 0, 0], cubes: [{ origin: [-56, 6, -20], size: [112, 40, 40], uv: [0, 0] }] },
      { name: "roof", pivot: [0, 46, 0], cubes: [{ origin: [-54, 46, -17], size: [108, 4, 34], uv: [0, 80] }] },
      { name: "wheels", pivot: [0, 0, 0], cubes: [{ origin: [-44, 0, -18], size: [16, 6, 36], uv: [300, 80] }, { origin: [28, 0, -18], size: [16, 6, 36], uv: [300, 80] }] },
    ],
    [8, 4],
  );
  const body = faces(0, 0, 112, 40, 40);
  paintAll(c, body, hex("#7a1414"));
  for (const r of [body.north, body.south]) {
    c.rect(r[0], r[1] + r[3] - 8, r[2], 8, hex("#2b2b2b")); // skirt
    c.rect(r[0], r[1] + 4, r[2], 2, hex("#d9b23a")); // gold stripe
    for (let x = 6; x + 12 < r[2]; x += 18) {
      c.rect(r[0] + x, r[1] + 10, 12, 12, hex("#1d2a36")); // windows
      c.rect(r[0] + x + 1, r[1] + 11, 4, 4, hex("#9fc6e6"));
    }
    c.rect(r[0] + r[2] / 2 - 5, r[1] + 9, 10, 22, hex("#4a0b0b")); // door
  }
  for (const r of [body.east, body.west]) {
    c.rect(r[0] + 6, r[1] + 6, r[2] - 12, 14, hex("#1d2a36"));
    c.rect(r[0] + r[2] / 2 - 4, r[1] + 26, 8, 6, hex("#ffe28a")); // lamp
  }
  paintAll(c, faces(0, 80, 108, 4, 34), hex("#3a3a3a"));
  paintAll(c, faces(300, 80, 16, 6, 36), hex("#151515"));
  tex("train_car", c);
}

// ---- write --------------------------------------------------------------------
mkdirSync(join(RP, "textures", "entity", "tpvp"), { recursive: true });
for (const [name, c] of Object.entries(textures)) writeFileSync(join(RP, "textures", "entity", "tpvp", `${name}.png`), encodePng({ w: c.w, h: c.h, data: c.data }));
writeFileSync(join(RP, "models", "entity", "tpvp_pets.geo.json"), JSON.stringify({ format_version: "1.12.0", "minecraft:geometry": geos }, null, 1) + "\n");
const anims = {
  format_version: "1.8.0",
  animations: {
    "animation.tpvp.pet.float": { loop: true, bones: { root: { position: [0, "math.sin(query.life_time * 120) * 0.8", 0] } } },
    "animation.tpvp.pet.spin": { loop: true, bones: { root: { rotation: [0, "query.life_time * 45", 0] } } },
    "animation.tpvp.pet.drum": { loop: true, bones: { rightArm: { rotation: ["math.abs(math.sin(query.life_time * 360)) * -60", 0, 0] }, leftArm: { rotation: ["math.abs(math.sin(query.life_time * 360 + 90)) * -40", 0, 0] } } },
    "animation.tpvp.pet.sway": { loop: true, bones: { rightArm: { rotation: ["math.sin(query.life_time * 200) * 25", 0, 0] }, leftArm: { rotation: ["math.sin(query.life_time * 200) * -25", 0, 0] }, rightLeg: { rotation: ["math.sin(query.life_time * 200) * -15", 0, 0] }, leftLeg: { rotation: ["math.sin(query.life_time * 200) * 15", 0, 0] }, head: { rotation: [0, "math.sin(query.life_time * 60) * 12", 0] } } },
  },
};
writeFileSync(join(RP, "animations", "tpvp_pets.animation.json"), JSON.stringify(anims, null, 1) + "\n");
console.log(`wrote ${Object.keys(textures).length} textures, ${geos.length} geometries`);
