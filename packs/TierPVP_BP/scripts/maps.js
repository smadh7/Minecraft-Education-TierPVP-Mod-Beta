// =============================================================================
//  Map designs. Each map can be built at any centre and radius, so the same
//  design is used for the big shared FFA arena and the smaller private duel
//  copies. Layouts are deterministic (seeded) so spawn points can be
//  recomputed after a reload without rebuilding.
//
//    1. Colosseum      — sandstone arena, pillars, central dais
//    2. Forest Ruins   — rolling grass hills, trees, crumbling walls, tower
//    3. Nether Citadel — blackstone courtyard, nether-brick keep, obsidian
//    +  Sumo Platform  — tiny ring floating in the void (Sumo kit only)
//    +  Training Pit   — private practice ring
//    +  AFK Garden     — small protected island for /afk (V2.1)
//  Every arena sits in a sealed, 2-thick barrier box (V2.1, see shell()).
//    +  Spawn Lobby    — leaderboards, tier ladder, info boards
// =============================================================================
import { Plan } from "./builder.js";
import { rng } from "./util.js";
import { CONFIG } from "./config.js";
import { buildLobbyV2, lobbyBoundsV2, LOBBY2_HOLOS } from "./lobbymap.js";
import { ANNEX_HOLOS } from "./annexmap.js";

const AIR = "minecraft:air";
const BARRIER = "minecraft:barrier";
const leaves = (type) => ({ id: `minecraft:${type}_leaves`, states: { persistent_bit: true } });

/**
 * @typedef {{x:number,y:number,z:number}} V3
 * @typedef {{pos:V3, look:V3}} Spawn
 * @typedef {object} MapDef
 * @property {string} id
 * @property {string} name
 * @property {string} icon
 * @property {string} desc
 * @property {number} pad   sealed box half-size = R + pad
 * @property {number} [height] ceiling height above the floor
 * @property {(c:V3, R:number, variant:"ffa"|"duel") => {ffa:Spawn[], duel:[Spawn,Spawn], floorY:number}} layout
 * @property {(p:Plan, c:V3, R:number, variant:"ffa"|"duel") => void} build
 */

/** Depth of the sealed basin below the floor surface (kill plane sits above it). */
export const SHELL_DEPTH = 12;

/**
 * Clear the footprint and enclose the whole arena in a SEALED barrier box
 * (V2.1). Inner air volume: |dx|,|dz| <= R+pad, from floor-12 up to
 * floor+height. The shell is 2 blocks thick on all six sides (floor basin,
 * ceiling, walls, every edge and corner) and is placed after all decoration
 * and verified after the build (builder.js verifySeals).
 * Anything that falls off the playable floor lands in the basin, below the
 * kill plane (CONFIG.combat.voidDepth), so it is a normal void death — there
 * is no way out of the box, not even with pearls or wind charges.
 */
function shell(p, c, R, pad, height = 34) {
  const r = R + pad;
  p.box(c.x - r - 2, c.y - SHELL_DEPTH - 2, c.z - r - 2, c.x + r + 2, c.y + height + 2, c.z + r + 2, AIR);
  p.seal(c.x - r, c.y - SHELL_DEPTH, c.z - r, c.x + r, c.y + height, c.z + r, 2);
}

/** Inner half-size of a map's sealed box. */
export function shellHalf(map, R) {
  return R + map.pad;
}

function ringSpawns(c, radius, count, y) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    out.push({
      pos: { x: Math.round(c.x + Math.cos(a) * radius) + 0.5, y, z: Math.round(c.z + Math.sin(a) * radius) + 0.5 },
      look: { x: c.x + 0.5, y, z: c.z + 0.5 },
    });
  }
  return out;
}

function duelPair(c, dist, yA, yB = yA) {
  return /** @type {[Spawn,Spawn]} */ ([
    { pos: { x: c.x + 0.5, y: yA, z: c.z - dist + 0.5 }, look: { x: c.x + 0.5, y: yA, z: c.z + 0.5 } },
    { pos: { x: c.x + 0.5, y: yB, z: c.z + dist + 0.5 }, look: { x: c.x + 0.5, y: yB, z: c.z + 0.5 } },
  ]);
}

// =============================================================================
//  1. COLOSSEUM
// =============================================================================
/** @type {MapDef} */
const colosseum = {
  id: "colosseum",
  name: "Colosseum",
  icon: "textures/blocks/sandstone_carved",
  desc: "Open sandstone arena with pillars for cover. Great for sword & pot.",
  pad: 6,
  layout(c, R) {
    const y = c.y + 1;
    return { ffa: ringSpawns(c, Math.floor(R * 0.78), 8, y), duel: duelPair(c, Math.floor(R * 0.7), y), floorY: c.y };
  },
  build(p, c, R, variant) {
    const r = rng(1337 + R);
    shell(p, c, R, this.pad);
    const y = c.y;
    const H = R + this.pad;
    // Solid ground under the whole sealed box: no void anywhere in the
    // colosseum, the stands and corner gardens are all walkable.
    p.box(c.x - H, y - 3, c.z - H, c.x + H, y - 1, c.z + H, "minecraft:sandstone");
    p.box(c.x - H, y, c.z - H, c.x + H, y, c.z + H, "minecraft:smooth_sandstone");
    // Corner gardens (outside the stands): grass, flowers, palm-like trees.
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const gx = c.x + sx * (H - 2);
      const gz = c.z + sz * (H - 2);
      p.box(gx - 1, y, gz - 1, gx + 1, y, gz + 1, "minecraft:grass_block");
      p.set(gx, y + 1, gz, "minecraft:jungle_log");
      p.set(gx, y + 2, gz, "minecraft:jungle_log");
      p.set(gx, y + 3, gz, "minecraft:jungle_log");
      p.box(gx - 1, y + 4, gz - 1, gx + 1, y + 4, gz + 1, leaves("jungle"));
      p.set(gx + sx * -1, y + 1, gz, "minecraft:poppy");
      p.set(gx, y + 1, gz + sz * -1, "minecraft:dandelion");
    }
    // Floor: 3 thick, concentric decorative rings on top.
    p.disc(c.x, c.z, y - 2, y - 1, R, "minecraft:sandstone");
    p.disc(c.x, c.z, y, y, R, "minecraft:smooth_sandstone");
    for (let rr = R - 4; rr > 5; rr -= 6) {
      p.ring(c.x, c.z, y, y, rr - 1, rr, "minecraft:cut_sandstone");
    }
    p.disc(c.x, c.z, y, y, 4, "minecraft:chiseled_stone_bricks");
    // Central dais.
    p.disc(c.x, c.z, y + 1, y + 1, 3, "minecraft:stone_bricks");
    p.set(c.x, y + 1, c.z, "minecraft:gold_block");

    // Outer wall (mixed stone bricks) + accent top.
    const brick = () => {
      const v = r();
      return v < 0.55 ? "minecraft:stone_bricks" : v < 0.8 ? "minecraft:mossy_stone_bricks" : "minecraft:cracked_stone_bricks";
    };
    p.ring(c.x, c.z, y - 2, y + 6, R + 1, R + 2, () => brick());
    p.ring(c.x, c.z, y + 7, y + 7, R + 1, R + 2, "minecraft:chiseled_stone_bricks");
    // Decorative seating tiers behind the wall.
    p.ring(c.x, c.z, y + 7, y + 8, R + 3, R + 4, "minecraft:smooth_sandstone");
    p.ring(c.x, c.z, y + 9, y + 10, R + 5, R + 5, "minecraft:cut_sandstone");
    // Stands are solid down to the ground (no hollow pockets under them).
    p.ring(c.x, c.z, y + 1, y + 6, R + 3, R + 5, "minecraft:sandstone");
    p.ring(c.x, c.z, y + 7, y + 8, R + 5, R + 5, "minecraft:sandstone");
    // Red sandstone accent band + lanterns on the arena wall.
    p.ring(c.x, c.z, y + 3, y + 3, R + 1, R + 1, "minecraft:cut_red_sandstone");
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const lx = Math.round(c.x + Math.cos(a) * (R + 3));
      const lz = Math.round(c.z + Math.sin(a) * (R + 3));
      p.set(lx, y + 9, lz, { id: "minecraft:lantern", states: { hanging: false } });
    }

    // Pillars.
    const pillars = variant === "ffa" ? 8 : 6;
    const pr = Math.floor(R * 0.55);
    for (let i = 0; i < pillars; i++) {
      const a = (i / pillars) * Math.PI * 2 + Math.PI / pillars;
      const px = Math.round(c.x + Math.cos(a) * pr);
      const pz = Math.round(c.z + Math.sin(a) * pr);
      p.box(px, y + 1, pz, px + 1, y + 5, pz + 1, "minecraft:quartz_block");
      p.box(px, y + 6, pz, px + 1, y + 6, pz + 1, "minecraft:chiseled_stone_bricks");
      p.box(px, y + 1, pz, px + 1, y + 1, pz + 1, "minecraft:stone_bricks");
      p.set(px, y + 7, pz, { id: "minecraft:lantern", states: { hanging: false } });
    }
    // Low cover walls on the diagonals.
    const cr = Math.floor(R * 0.32);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const bx = c.x + sx * cr;
      const bz = c.z + sz * cr;
      p.box(bx - 1, y + 1, bz, bx + 1, y + 2, bz, "minecraft:cut_sandstone");
    }
    // Sea lanterns embedded in the floor.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      p.set(Math.round(c.x + Math.cos(a) * (R - 2)), y, Math.round(c.z + Math.sin(a) * (R - 2)), "minecraft:sea_lantern");
    }
  },
};

// =============================================================================
//  2. FOREST RUINS
// =============================================================================
function forestHeight(x, z, c, R) {
  const dx = x - c.x;
  const dz = z - c.z;
  const edge = Math.max(Math.abs(dx), Math.abs(dz));
  if (edge > R - 3) return 0;
  const h = 1.1 + 1.2 * Math.sin(dx / 6.5) * Math.cos(dz / 7.5) + 0.7 * Math.sin((dx + dz) / 10.0);
  const fade = Math.min(1, (R - 3 - edge) / 5);
  return Math.max(0, Math.min(3, Math.round(h * fade)));
}

/** @type {MapDef} */
const forest = {
  id: "forest",
  name: "Forest Ruins",
  icon: "textures/blocks/sapling_oak",
  desc: "Hills, trees and crumbling ruins. Perfect for UHC, bows and rods.",
  pad: 2,
  layout(c, R) {
    const at = (x, z) => c.y + forestHeight(x, z, c, R) + 1;
    const ffa = ringSpawns(c, Math.floor(R * 0.72), 8, 0).map((s) => {
      const y = at(Math.floor(s.pos.x), Math.floor(s.pos.z));
      return { pos: { ...s.pos, y }, look: { ...s.look, y } };
    });
    const d = Math.floor(R * 0.7);
    return { ffa, duel: duelPair(c, d, at(c.x, c.z - d), at(c.x, c.z + d)), floorY: c.y };
  },
  build(p, c, R, variant) {
    const r = rng(4242 + R);
    shell(p, c, R, this.pad);
    const y = c.y;
    const H = R + this.pad;
    // Terrain base + hills (merged row runs by height). The ground reaches
    // the barrier on every side: no gap at the edge to fall through.
    p.box(c.x - H, y - 3, c.z - H, c.x + H, y - 1, c.z + H, "minecraft:dirt");
    p.box(c.x - H, y - 4, c.z - H, c.x + H, y - 4, c.z + H, "minecraft:stone");
    p.box(c.x - H, y, c.z - H, c.x + H, y, c.z + H, "minecraft:podzol");
    for (let h = 0; h <= 3; h++) {
      p.grid(c.x - R, c.z - R, c.x + R, c.z + R, y + h, y + h, (x, z) => {
        const th = forestHeight(x, z, c, R);
        if (th === h) return (x * 7 + z * 13) % 23 === 0 ? "minecraft:coarse_dirt" : "minecraft:grass_block";
        if (th > h) return "minecraft:dirt";
        return undefined;
      });
    }
    // Hedge border.
    p.walls(c.x - R, y + 1, c.z - R, c.x + R, y + 3, c.z + R, leaves("oak"));

    const spawns = this.layout(c, R, variant);
    const avoid = [...spawns.ffa, ...spawns.duel].map((s) => s.pos);
    const clear = (x, z, d) => avoid.every((s) => (s.x - x) ** 2 + (s.z - z) ** 2 > d * d);
    // Wildflowers and grass tufts (deterministic, never on spawns).
    for (let i = 0; i < (variant === "ffa" ? 70 : 30); i++) {
      const x = Math.round(c.x + (r() * 2 - 1) * (R - 3));
      const z = Math.round(c.z + (r() * 2 - 1) * (R - 3));
      if (!clear(x, z, 2) || (x * 7 + z * 13) % 23 === 0) continue;
      const fy = y + forestHeight(x, z, c, R) + 1;
      const v = r();
      p.set(x, fy, z, v < 0.5 ? "minecraft:short_grass" : v < 0.65 ? "minecraft:poppy" : v < 0.8 ? "minecraft:dandelion" : v < 0.9 ? "minecraft:cornflower" : "minecraft:fern");
    }

    // Ruined walls.
    const walls = variant === "ffa" ? 5 : 3;
    for (let i = 0; i < walls; i++) {
      const wx = Math.round(c.x + (r() * 2 - 1) * (R - 8));
      const wz = Math.round(c.z + (r() * 2 - 1) * (R - 8));
      if (!clear(wx, wz, 5)) continue;
      const len = 5 + Math.floor(r() * 5);
      const alongX = r() < 0.5;
      for (let j = 0; j < len; j++) {
        const x = alongX ? wx + j : wx;
        const z = alongX ? wz : wz + j;
        const base = y + forestHeight(x, z, c, R) + 1;
        const hgt = Math.floor(r() * 4);
        if (hgt === 0) continue;
        const mat = r() < 0.5 ? "minecraft:mossy_cobblestone" : r() < 0.5 ? "minecraft:cobblestone" : "minecraft:mossy_stone_bricks";
        p.box(x, base, z, x, base + hgt - 1, z, mat);
      }
    }
    // Ruined watch tower near the centre.
    const tx = c.x + Math.floor(R * 0.15);
    const tz = c.z - Math.floor(R * 0.1);
    const tb = y + forestHeight(tx, tz, c, R) + 1;
    p.box(tx - 2, tb - 1, tz - 2, tx + 2, tb - 1, tz + 2, "minecraft:stone_bricks");
    for (let dx = -2; dx <= 2; dx++)
      for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) !== 2 && Math.abs(dz) !== 2) continue;
        if ((dx === 0 && dz === 2) || (dx === 0 && dz === -2)) continue; // doorways
        const hgt = 3 + Math.floor(r() * 4);
        p.box(tx + dx, tb, tz + dz, tx + dx, tb + hgt, tz + dz, r() < 0.4 ? "minecraft:mossy_stone_bricks" : "minecraft:stone_bricks");
      }

    // Trees.
    const trees = variant === "ffa" ? 14 : 7;
    let placed = 0;
    for (let tries = 0; tries < 80 && placed < trees; tries++) {
      const x = Math.round(c.x + (r() * 2 - 1) * (R - 5));
      const z = Math.round(c.z + (r() * 2 - 1) * (R - 5));
      if (!clear(x, z, 4)) continue;
      if (Math.abs(x - tx) < 5 && Math.abs(z - tz) < 5) continue;
      const kind = r() < 0.6 ? "oak" : "spruce";
      const b = y + forestHeight(x, z, c, R) + 1;
      const h = 4 + Math.floor(r() * 2);
      const lv = leaves(kind);
      p.box(x - 2, b + h - 2, z - 2, x + 2, b + h - 1, z + 2, lv);
      p.box(x - 1, b + h, z - 1, x + 1, b + h, z + 1, lv);
      p.box(x, b + h + 1, z - 1, x, b + h + 1, z + 1, lv);
      p.box(x - 1, b + h + 1, z, x + 1, b + h + 1, z, lv);
      p.box(x, b, z, x, b + h, z, `minecraft:${kind}_log`);
      placed++;
    }
  },
};

// =============================================================================
//  3. NETHER CITADEL
// =============================================================================
/** @type {MapDef} */
const citadel = {
  id: "citadel",
  name: "Nether Citadel",
  icon: "textures/blocks/nether_brick",
  desc: "Blackstone courtyard around a nether-brick keep. Obsidian for crystals.",
  pad: 2,
  layout(c, R) {
    const y = c.y + 1;
    return { ffa: ringSpawns(c, Math.floor(R * 0.8), 8, y), duel: duelPair(c, Math.floor(R * 0.75), y), floorY: c.y };
  },
  build(p, c, R, variant) {
    const r = rng(666 + R);
    shell(p, c, R, this.pad);
    const y = c.y;
    const H = R + this.pad;
    p.box(c.x - H, y - 3, c.z - H, c.x + H, y - 1, c.z + H, "minecraft:blackstone");
    p.box(c.x - H, y, c.z - H, c.x + H, y, c.z + H, "minecraft:polished_blackstone");
    // Patterned courtyard floor.
    p.grid(c.x - R, c.z - R, c.x + R, c.z + R, y, y, (x, z) => {
      const n = Math.sin(x * 0.31) + Math.cos(z * 0.27) + Math.sin((x + z) * 0.13);
      if (n > 1.6) return "minecraft:crimson_nylium";
      if (n < -1.9) return "minecraft:soul_soil";
      if (n < -1.5) return "minecraft:netherrack";
      return (Math.floor(x / 3) + Math.floor(z / 3)) % 2 === 0 ? "minecraft:polished_blackstone_bricks" : "minecraft:blackstone";
    });
    // Outer battlements.
    p.walls(c.x - R, y + 1, c.z - R, c.x + R, y + 4, c.z + R, "minecraft:nether_brick");
    for (let i = -R; i <= R; i += 2) {
      p.set(c.x + i, y + 5, c.z - R, "minecraft:red_nether_brick");
      p.set(c.x + i, y + 5, c.z + R, "minecraft:red_nether_brick");
      p.set(c.x - R, y + 5, c.z + i, "minecraft:red_nether_brick");
      p.set(c.x + R, y + 5, c.z + i, "minecraft:red_nether_brick");
    }
    // Corner towers.
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = c.x + sx * (R - 1);
      const z = c.z + sz * (R - 1);
      p.box(x - 1, y + 1, z - 1, x + 1, y + 7, z + 1, "minecraft:nether_brick");
      p.set(x, y + 8, z, "minecraft:shroomlight");
    }
    // Central keep with 4 doorways.
    const k = variant === "ffa" ? 5 : 3;
    p.walls(c.x - k, y + 1, c.z - k, c.x + k, y + 5, c.z + k, "minecraft:nether_brick");
    p.box(c.x - k, y + 6, c.z - k, c.x + k, y + 6, c.z + k, "minecraft:red_nether_brick");
    p.box(c.x - 1, y + 1, c.z - k, c.x + 1, y + 3, c.z + k, AIR);
    p.box(c.x - k, y + 1, c.z - 1, c.x + k, y + 3, c.z + 1, AIR);
    p.box(c.x - k + 1, y, c.z - k + 1, c.x + k - 1, y, c.z + k - 1, "minecraft:polished_blackstone_bricks");
    p.set(c.x, y, c.z, "minecraft:gilded_blackstone");
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) p.set(c.x + sx * (k - 1), y + 5, c.z + sz * (k - 1), "minecraft:glowstone");
    // Soul lanterns along the battlements.
    for (let i = -R + 4; i <= R - 4; i += 6) {
      p.set(c.x + i, y + 5, c.z - R + 1, { id: "minecraft:soul_lantern", states: { hanging: false } });
      p.set(c.x + i, y + 5, c.z + R - 1, { id: "minecraft:soul_lantern", states: { hanging: false } });
    }

    // Basalt pillars + obsidian pads (crystal friendly).
    const spawns = this.layout(c, R, variant);
    const avoid = [...spawns.ffa, ...spawns.duel].map((s) => s.pos);
    const clear = (x, z) => avoid.every((s) => (s.x - x) ** 2 + (s.z - z) ** 2 > 16) && (Math.abs(x - c.x) > k + 2 || Math.abs(z - c.z) > k + 2);
    const pillars = variant === "ffa" ? 12 : 6;
    let placed = 0;
    for (let tries = 0; tries < 80 && placed < pillars; tries++) {
      const x = Math.round(c.x + (r() * 2 - 1) * (R - 4));
      const z = Math.round(c.z + (r() * 2 - 1) * (R - 4));
      if (!clear(x, z)) continue;
      const h = 3 + Math.floor(r() * 4);
      p.box(x, y + 1, z, x, y + h, z, r() < 0.3 ? "minecraft:obsidian" : "minecraft:polished_basalt");
      placed++;
    }
    for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c.x + sx * Math.floor(R * 0.5);
      const z = c.z + sz * Math.floor(R * 0.5);
      p.box(x - 1, y, z - 1, x + 1, y, z + 1, "minecraft:obsidian");
      p.set(x, y, z, "minecraft:crying_obsidian");
    }
  },
};

// =============================================================================
//  SUMO PLATFORM
// =============================================================================
/** @type {MapDef} */
const sumo = {
  id: "sumo",
  name: "Sumo Platform",
  icon: "textures/items/slimeball",
  desc: "Knock them off!",
  pad: 6,
  height: 20,
  layout(c) {
    const y = c.y + 1;
    return { ffa: [], duel: duelPair(c, 3, y), floorY: c.y };
  },
  build(p, c, R) {
    shell(p, c, R, this.pad, this.height);
    // Glowing underside so the edge is easy to read from the platform.
    p.disc(c.x, c.z, c.y - 2, c.y - 2, R - 1, "minecraft:pearlescent_froglight");
    p.disc(c.x, c.z, c.y - 1, c.y - 1, R, "minecraft:white_concrete");
    p.disc(c.x, c.z, c.y, c.y, R, "minecraft:white_concrete");
    p.ring(c.x, c.z, c.y, c.y, R, R, "minecraft:red_concrete");
    p.box(c.x - 2, c.y, c.z, c.x + 2, c.y, c.z, "minecraft:light_gray_concrete");
  },
};

// =============================================================================
//  PRACTICE PIT — private training ring (one player vs one AI opponent)
// =============================================================================
/** @type {MapDef} */
const practice = {
  id: "practice",
  name: "Training Pit",
  icon: "textures/items/netherite_sword",
  desc: "Private ring for fighting AI opponents.",
  pad: 3,
  height: 24,
  layout(c, R) {
    const y = c.y + 1;
    const d = Math.floor(R * 0.55);
    return { ffa: [], duel: duelPair(c, d, y), floorY: c.y };
  },
  build(p, c, R) {
    shell(p, c, R, this.pad, this.height);
    const y = c.y;
    const H = R + this.pad;
    // Solid ground to the barrier on every side (no void in practice pits).
    p.box(c.x - H, y - 3, c.z - H, c.x + H, y - 1, c.z + H, "minecraft:blackstone");
    p.box(c.x - H, y, c.z - H, c.x + H, y, c.z + H, "minecraft:polished_blackstone");
    p.disc(c.x, c.z, y - 2, y - 1, R + 1, "minecraft:blackstone");
    p.disc(c.x, c.z, y, y, R, "minecraft:polished_blackstone_bricks");
    for (let rr = 4; rr < R - 1; rr += 4) p.ring(c.x, c.z, y, y, rr, rr, "minecraft:polished_blackstone");
    p.disc(c.x, c.z, y, y, 2, "minecraft:purpur_block");
    p.set(c.x, y, c.z, "minecraft:crying_obsidian");
    // Low rim + glowing posts so the edge is obvious; barrier keeps everyone in.
    p.ring(c.x, c.z, y + 1, y + 1, R + 1, R + 1, "minecraft:polished_blackstone_bricks");
    p.ring(c.x, c.z, y - 2, y + 1, R + 2, R + 2, "minecraft:purpur_block");
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x = Math.round(c.x + Math.cos(a) * (R + 1));
      const z = Math.round(c.z + Math.sin(a) * (R + 1));
      p.box(x, y + 1, z, x, y + 3, z, "minecraft:polished_blackstone_bricks");
      p.set(x, y + 4, z, "minecraft:sea_lantern");
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.3;
      p.set(Math.round(c.x + Math.cos(a) * (R - 3)), y, Math.round(c.z + Math.sin(a) * (R - 3)), "minecraft:shroomlight");
    }
  },
};

// =============================================================================
//  AFK GARDEN — small, calm, protected island for /afk (no fighting)
// =============================================================================
/** @type {MapDef} */
const afkGarden = {
  id: "afk",
  name: "AFK Garden",
  icon: "textures/blocks/cherry_leaves",
  desc: "Relax. Nobody can hurt you here.",
  pad: 2,
  height: 16,
  layout(c) {
    const y = c.y + 1;
    return { ffa: ringSpawns(c, 2, 6, y), duel: duelPair(c, 2, y), floorY: c.y };
  },
  build(p, c, R) {
    shell(p, c, R, this.pad, this.height);
    const y = c.y;
    const H = R + this.pad;
    const r = rng(2026);
    p.box(c.x - H, y - 3, c.z - H, c.x + H, y - 3, c.z + H, "minecraft:stone");
    p.box(c.x - H, y - 2, c.z - H, c.x + H, y - 1, c.z + H, "minecraft:dirt");
    p.box(c.x - H, y, c.z - H, c.x + H, y, c.z + H, "minecraft:grass_block");
    // Low hedge around the edge (the barrier is just behind it).
    p.walls(c.x - H, y + 1, c.z - H, c.x + H, y + 1, c.z + H, leaves("azalea"));
    // Central plaza.
    p.disc(c.x, c.z, y, y, 3, "minecraft:stone_bricks");
    p.disc(c.x, c.z, y, y, 1, "minecraft:mossy_stone_bricks");
    p.set(c.x, y, c.z, "minecraft:chiseled_stone_bricks");
    // Pond (recessed, so the water never flows anywhere).
    const px = c.x + 5;
    const pz = c.z - 4;
    p.box(px - 2, y - 1, pz - 2, px + 2, y - 1, pz + 2, "minecraft:clay");
    p.box(px - 1, y, pz - 2, px + 1, y, pz + 2, "minecraft:water");
    p.box(px - 2, y, pz - 1, px + 2, y, pz + 1, "minecraft:water");
    // Cherry tree.
    const tx = c.x - 5;
    const tz = c.z + 4;
    p.box(tx - 2, y + 4, tz - 2, tx + 2, y + 5, tz + 2, leaves("cherry"));
    p.box(tx - 1, y + 6, tz - 1, tx + 1, y + 6, tz + 1, leaves("cherry"));
    p.box(tx, y + 1, tz, tx, y + 5, tz, "minecraft:cherry_log");
    // Benches facing the plaza + lantern posts.
    p.box(c.x - 1, y + 1, c.z + 5, c.x + 1, y + 1, c.z + 5, "minecraft:oak_slab");
    p.box(c.x - 1, y + 1, c.z - 6, c.x + 1, y + 1, c.z - 6, "minecraft:oak_slab");
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const lx = c.x + sx * (H - 2);
      const lz = c.z + sz * (H - 2);
      p.box(lx, y + 1, lz, lx, y + 2, lz, "minecraft:dark_oak_fence");
      p.set(lx, y + 3, lz, { id: "minecraft:lantern", states: { hanging: false } });
    }
    // Flowers (kept off the plaza and spawn ring).
    const flowers = ["minecraft:poppy", "minecraft:dandelion", "minecraft:cornflower", "minecraft:allium", "minecraft:blue_orchid", "minecraft:oxeye_daisy"];
    for (let i = 0; i < 26; i++) {
      const x = Math.round(c.x + (r() * 2 - 1) * (H - 2));
      const z = Math.round(c.z + (r() * 2 - 1) * (H - 2));
      if ((x - c.x) ** 2 + (z - c.z) ** 2 <= 16) continue;
      if (Math.abs(x - px) <= 2 && Math.abs(z - pz) <= 2) continue;
      if (Math.abs(x - tx) <= 1 && Math.abs(z - tz) <= 1) continue;
      if (Math.abs(z - (c.z + 5)) <= 0 && Math.abs(x - c.x) <= 1) continue;
      if (Math.abs(z - (c.z - 6)) <= 0 && Math.abs(x - c.x) <= 1) continue;
      p.set(x, y + 1, z, flowers[Math.floor(r() * flowers.length)]);
    }
  },
};

export const MAPS = { colosseum, forest, citadel };
export const AFK_MAP = afkGarden;
export const SUMO_MAP = sumo;
export const PRACTICE_MAP = practice;
export const MAP_IDS = Object.keys(MAPS);

// =============================================================================
//  SPAWN LOBBY
// =============================================================================
export const LOBBY_R = 24;

/** V1 hologram anchor positions relative to the lobby centre. */
export const LOBBY_HOLOS_V1 = {
  welcome: { x: 0.5, y: 5.2, z: 0.5 },
  topElo: { x: 0.5, y: 4.6, z: -19.5 },
  topKills: { x: -19.5, y: 4.6, z: 0.5 },
  tiers: { x: 20.5, y: 4.6, z: 0.5 },
  howto: { x: 0.5, y: 3.6, z: 18.5 },
};

/** V1 lobby (kept so lobbyVersion: 1 still works). */
export function buildLobbyV1(c) {
  const p = new Plan();
  const R = LOBBY_R;
  const y = c.y;
  p.box(c.x - R - 4, y - 4, c.z - R - 4, c.x + R + 4, y + 20, c.z + R + 4, AIR);
  p.box(c.x - R, y - 3, c.z - R, c.x + R, y - 1, c.z + R, "minecraft:deepslate_bricks");
  p.box(c.x - R, y, c.z - R, c.x + R, y, c.z + R, "minecraft:polished_deepslate");
  // Paths.
  p.box(c.x - 1, y, c.z - R, c.x + 1, y, c.z + R, "minecraft:quartz_block");
  p.box(c.x - R, y, c.z - 1, c.x + R, y, c.z + 1, "minecraft:quartz_block");
  p.walls(c.x - 10, y, c.z - 10, c.x + 10, y, c.z + 10, "minecraft:quartz_block");
  // Centre pedestal.
  p.box(c.x - 3, y + 1, c.z - 3, c.x + 3, y + 1, c.z + 3, "minecraft:quartz_block");
  p.walls(c.x - 3, y + 1, c.z - 3, c.x + 3, y + 1, c.z + 3, "minecraft:chiseled_stone_bricks");
  p.set(c.x, y + 2, c.z, "minecraft:gold_block");
  p.set(c.x, y + 3, c.z, "minecraft:sea_lantern");
  // Border wall with lights.
  p.walls(c.x - R, y + 1, c.z - R, c.x + R, y + 1, c.z + R, "minecraft:quartz_block");
  for (let i = -R; i <= R; i += 4) {
    p.set(c.x + i, y + 2, c.z - R, "minecraft:sea_lantern");
    p.set(c.x + i, y + 2, c.z + R, "minecraft:sea_lantern");
    p.set(c.x - R, y + 2, c.z + i, "minecraft:sea_lantern");
    p.set(c.x + R, y + 2, c.z + i, "minecraft:sea_lantern");
  }
  p.walls(c.x - R, y + 2, c.z - R, c.x + R, y + 12, c.z + R, BARRIER);
  // Leaderboard backdrops (north / west / east) + how-to board (south).
  const board = (x1, z1, x2, z2, frame) => {
    p.box(x1, y + 1, z1, x2, y + 9, z2, "minecraft:black_concrete");
    p.box(x1, y + 10, z1, x2, y + 10, z2, frame);
    p.box(x1, y + 1, z1, x2, y + 1, z2, frame);
  };
  board(c.x - 7, c.z - 21, c.x + 7, c.z - 21, "minecraft:gold_block");
  board(c.x - 21, c.z - 7, c.x - 21, c.z + 7, "minecraft:diamond_block");
  board(c.x + 21, c.z - 7, c.x + 21, c.z + 7, "minecraft:emerald_block");
  // Little "tier ladder" of coloured concrete under the tier board.
  const ladder = ["red", "orange", "magenta", "purple", "light_blue", "cyan", "lime", "green", "yellow", "white"];
  ladder.forEach((col, i) => p.set(c.x + 20, y + 1, c.z - 5 + i, `minecraft:${col}_concrete`));
  return p;
}

export function lobbyBoundsV1(c) {
  const r = LOBBY_R + 4;
  return { min: { x: c.x - r, y: c.y - 4, z: c.z - r }, max: { x: c.x + r, y: c.y + 20, z: c.z + r } };
}

// ---- version switch (CONFIG.world.lobbyVersion) ------------------------------
const V2 = () => CONFIG.world.lobbyVersion >= 2;
// V2.5 (lobby revision 4): the annex boards are part of the lobby's hologram set.
export const LOBBY_HOLOS = V2() ? (CONFIG.world.lobbyVersion >= 4 ? { ...LOBBY2_HOLOS, ...ANNEX_HOLOS } : LOBBY2_HOLOS) : LOBBY_HOLOS_V1;
export function buildLobby(c) {
  return V2() ? buildLobbyV2(c) : buildLobbyV1(c);
}
export function lobbyBounds(c) {
  return V2() ? lobbyBoundsV2(c) : lobbyBoundsV1(c);
}
