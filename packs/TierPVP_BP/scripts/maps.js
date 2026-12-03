// =============================================================================
//  Map designs. Each map can be built at any centre and radius, so the same
//  design is used for the big shared FFA arena and the smaller private duel
//  copies. Layouts are deterministic (seeded) so spawn points can be
//  recomputed after a reload without rebuilding.
//
//    1. Colosseum      — sandstone arena, pillars, central dais
//    2. Forest Ruins   — rolling grass hills, trees, crumbling walls, tower
//    3. Nether Citadel — blackstone courtyard, nether-brick keep, obsidian
//    4. Copper Dimension — V2.8 (was "The Sift"): three stacked copper sieve floors
//    5. Ocean Island   — V2.8, V2.9.1 archipelago: islands, cliffs, lighthouse, bridges
//    6. The End        — V2.8: floating end island over the void, End fog
//    7. The Sift       — V2.9.1: Dungeons II Sift-inspired soul realm (look only)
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
 * @property {boolean} [sea]        V2.8: map water at/below the floor level belongs to the map (never swept)
 * @property {string[]} [noEvents]  V2.8: FFA events never run on this map
 * @property {string} [fog]         V2.8: fog players inside the arena see (RP fogs/)
 * @property {number} [rev]         V2.9.1: design revision - a built arena of an older revision is rebuilt
 * @property {number} [seaDepth]    V2.9.1: water layers of a sea map (floor level included; default 4)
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
    // V2.12: a little mountain in the +x/+z corner with the aura-farming
    // Piccolo statue on top (cape.js PICCOLO = dx 8, dz 8, summit y+3).
    // Built last, so it covers any flower / the corner lantern under it.
    piccoloMountain(p, c.x, y, c.z);
  },
};


// =============================================================================
//  V2.8  4. COPPER DIMENSION (V2.8 - V2.9.0 name: "The Sift"; id stays "sift")
//  V2.9.1: renamed - "The Sift" is now the new soul-realm map below (id
//  "thesift"). The map, its id, arenas, duel row and every saved reference
//  are unchanged; only the shown name / description changed.
//  Three stacked sieve floors: a solid deepslate ground floor and two grated
//  copper decks above it with a seeded pattern of 3x3 drop holes. Fight on a
//  deck, drop through a hole onto your enemy, climb back up the scaffolding
//  towers. (Interpretation of "THE SIFT": a vertical map that sifts players
//  down through its floors.)
// =============================================================================
/** Deck heights above the floor. */
export const SIFT_DECKS = [6, 12];
/** Is (x,z) a drop hole on deck `d`? Seeded 4x4-cell sieve, never at the centre or the spawns. */
export function siftHole(x, z, c, R, d) {
  const dx = x - c.x;
  const dz = z - c.z;
  if (Math.max(Math.abs(dx), Math.abs(dz)) > R - 4) return false; // solid rim
  if (dx * dx + dz * dz <= 9) return false; // solid centre
  const cx = Math.floor((dx + 64) / 4);
  const cz = Math.floor((dz + 64) / 4);
  if ((dx + 64) % 4 === 3 || (dz + 64) % 4 === 3) return false; // 1-wide grate between holes
  return (cx * 7 + cz * 11 + d * 5) % 4 === 0;
}
/** @type {MapDef} */
const sift = {
  id: "sift",
  name: "Copper Dimension",
  icon: "textures/blocks/copper_grate",
  desc: "Three stacked copper sieve floors. Drop through the holes, climb the scaffolding.",
  pad: 2,
  height: 34,
  layout(c, R) {
    const y = c.y + 1;
    return { ffa: ringSpawns(c, Math.floor(R * 0.78), 8, y), duel: duelPair(c, Math.floor(R * 0.7), y), floorY: c.y };
  },
  build(p, c, R, variant) {
    shell(p, c, R, this.pad, this.height);
    const y = c.y;
    const H = R + this.pad;
    // Ground floor (solid to the barrier, no void).
    p.box(c.x - H, y - 3, c.z - H, c.x + H, y - 1, c.z + H, "minecraft:deepslate_tiles");
    p.box(c.x - H, y, c.z - H, c.x + H, y, c.z + H, "minecraft:polished_deepslate");
    p.grid(c.x - R, c.z - R, c.x + R, c.z + R, y, y, (x, z) => ((x + z) % 9 === 0 && (x - z) % 9 === 0 ? "minecraft:sea_lantern" : undefined));
    // Outer wall up to the top deck.
    p.walls(c.x - R, y + 1, c.z - R, c.x + R, y + SIFT_DECKS[1] + 2, c.z + R, "minecraft:tuff_bricks");
    // Decks with drop holes (merged row runs).
    SIFT_DECKS.forEach((h, d) => {
      p.grid(c.x - R + 1, c.z - R + 1, c.x + R - 1, c.z + R - 1, y + h, y + h, (x, z) => {
        if (siftHole(x, z, c, R, d)) return undefined;
        const edge = Math.max(Math.abs(x - c.x), Math.abs(z - c.z));
        return edge > R - 4 ? "minecraft:waxed_cut_copper" : (x + z + d) % 2 === 0 ? "minecraft:waxed_copper_grate" : "minecraft:waxed_oxidized_cut_copper";
      });
      // Light under every deck so the ground floor is never dark.
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) p.set(c.x + sx * Math.floor(R / 2), y + h, c.z + sz * Math.floor(R / 2), "minecraft:sea_lantern");
    });
    // Scaffolding towers (climbable) at the corners and mid-sides, ground floor to the top deck.
    const towers = variant === "ffa" ? 8 : 4;
    const tr = R - 2;
    const spots = [[1, 1], [-1, -1], [1, -1], [-1, 1], [1, 0], [-1, 0], [0, 1], [0, -1]].slice(0, towers);
    for (const [sx, sz] of spots) {
      const x = c.x + sx * tr;
      const z = c.z + sz * tr;
      p.box(x, y + 1, z, x, y + SIFT_DECKS[1], z, "minecraft:scaffolding");
    }
    // Central pillar with a crown on the top deck.
    p.box(c.x - 1, y + 1, c.z - 1, c.x + 1, y + SIFT_DECKS[1] - 1, c.z + 1, "minecraft:polished_tuff");
    p.set(c.x, y + SIFT_DECKS[1] + 1, c.z, "minecraft:sea_lantern");
  },
};

// =============================================================================
//  V2.8  5. OCEAN ISLAND  (V2.9.1: the ARCHIPELAGO - rev 2)
//  A palm island in a lagoon, ringed by sand islets (the spawns), with a
//  sunken shipwreck - now in a much bigger sea: a main island with beaches
//  and a northern cliff, a lighthouse isle, a fishing-hut isle with a pier,
//  a ruined-watchtower isle (all three joined to the main island by plank
//  bridges), a sandbar fighting ring, a sea-stack arch and scattered rocks.
//  The sea is real water, 6 deep: swim, clutch, fight in it. Its water is
//  part of the map (protection.js never sweeps water at/below the floor
//  level on this map; water a player places above it still decays). FLOOR
//  IS LAVA is not run here (lava + sea water would turn into stone).
// =============================================================================
/** Water layers of the V2.9.1 ocean: floor level and the 5 below it. */
export const OCEAN_DEPTH = 6;
/** Pure: the archipelago's fixed features for an arena of radius R (also used by the tests). */
export function oceanFeatures(c, R) {
  const at = (deg, d) => ({ x: Math.round(c.x + Math.cos((deg * Math.PI) / 180) * d), z: Math.round(c.z + Math.sin((deg * Math.PI) / 180) * d) });
  const ri = Math.floor(R * 0.34);
  const isle = Math.max(3, Math.floor(R * 0.13));
  const d = Math.floor(R * 0.58);
  return {
    ri,
    rr: Math.floor(R * 0.78),
    isle,
    // islands sit between the spawn islets (spawns are at multiples of 45 degrees)
    lighthouse: { ...at(22.5, d), deg: 22.5 },
    hut: { ...at(157.5, d), deg: 157.5 },
    tower: { ...at(247.5, d), deg: 247.5 },
    sandbar: at(202.5, Math.floor(R * 0.56)),
    arch: at(112.5, Math.floor(R * 0.55)),
    wreck: at(-22.5, Math.floor(R * 0.6)),
  };
}
/** @type {MapDef & {sea:boolean, noEvents:string[], rev:number, seaDepth:number}} */
const ocean = {
  id: "ocean",
  name: "Ocean Island",
  icon: "textures/blocks/sand",
  desc: "A wide archipelago: palm island, cliffs, lighthouse, bridges and open sea.",
  pad: 2,
  height: 34,
  sea: true,
  noEvents: ["lava"],
  rev: 2,
  seaDepth: OCEAN_DEPTH,
  layout(c, R) {
    const y = c.y + 2;
    const rr = Math.floor(R * 0.78);
    return { ffa: ringSpawns(c, rr, 8, y), duel: duelPair(c, rr, y), floorY: c.y };
  },
  build(p, c, R, variant) {
    const r = rng(9090 + R);
    shell(p, c, R, this.pad, this.height);
    const y = c.y;
    const H = R + this.pad;
    const F = oceanFeatures(c, R);
    const big = variant === "ffa";
    const bed = y - OCEAN_DEPTH;
    // Sea bed + a 6-deep sea up to the floor level.
    p.box(c.x - H, bed - 2, c.z - H, c.x + H, bed - 1, c.z + H, "minecraft:sandstone");
    p.box(c.x - H, bed, c.z - H, c.x + H, bed, c.z + H, "minecraft:sand");
    p.box(c.x - H, bed + 1, c.z - H, c.x + H, y, c.z + H, "minecraft:water");
    // Coral, rock and seagrass on the sea bed.
    const corals = ["minecraft:tube_coral_block", "minecraft:brain_coral_block", "minecraft:fire_coral_block", "minecraft:horn_coral_block", "minecraft:bubble_coral_block"];
    for (let i = 0; i < Math.round((H * H) / 40); i++) {
      const x = Math.round(c.x + (r() * 2 - 1) * (H - 1));
      const z = Math.round(c.z + (r() * 2 - 1) * (H - 1));
      const v = r();
      p.set(x, bed + 1, z, v < 0.7 ? corals[Math.floor(r() * corals.length)] : v < 0.85 ? "minecraft:mossy_cobblestone" : "minecraft:seagrass");
    }
    // --- Main island: an underwater shelf, a beach ring, grass and a hill ---
    const ri = F.ri;
    p.disc(c.x, c.z, bed + 1, y - 3, ri + 5, "minecraft:sand");
    p.disc(c.x, c.z, y - 2, y, ri + 3, "minecraft:sand");
    p.disc(c.x, c.z, y + 1, y + 1, ri + 1, "minecraft:sand");
    p.disc(c.x, c.z, y + 1, y + 1, ri - 1, "minecraft:grass_block");
    p.disc(c.x, c.z, y + 2, y + 2, Math.max(2, ri - 4), "minecraft:grass_block");
    if (ri >= 12) p.disc(c.x, c.z, y + 3, y + 3, ri - 9, "minecraft:grass_block");
    // Northern cliff: the ground climbs towards the north edge and drops into the sea.
    for (let dz = -ri; dz <= -Math.ceil(ri * 0.35); dz++)
      for (let dx = -ri; dx <= ri; dx++) {
        const dd = Math.sqrt(dx * dx + dz * dz);
        if (dd > ri - 0.5) continue;
        const h = Math.min(big ? 7 : 4, Math.round(((-dz - ri * 0.35) / (ri * 0.65)) * (big ? 7 : 4)) + 1);
        if (h < 2) continue;
        const v = (dx * 7 + dz * 3) & 3;
        p.box(c.x + dx, y + 1, c.z + dz, c.x + dx, y + h - 1, c.z + dz, v === 0 ? "minecraft:andesite" : "minecraft:stone");
        p.set(c.x + dx, y + h, c.z + dz, dd > ri - 2 ? "minecraft:stone" : "minecraft:grass_block");
      }
    // Palms (the island's signature).
    const palm = (px, pz, base, h) => {
      p.box(px, base, pz, px, base + h, pz, "minecraft:jungle_log");
      const lv = leaves("jungle");
      p.box(px - 2, base + h + 1, pz, px + 2, base + h + 1, pz, lv);
      p.box(px, base + h + 1, pz - 2, px, base + h + 1, pz + 2, lv);
      p.set(px, base + h + 2, pz, lv);
    };
    const palms = big ? 7 : 3;
    for (let i = 0; i < palms; i++) {
      const a = (i / palms) * Math.PI * 2 + 0.4;
      if (Math.sin(a) < -0.45) continue; // not on the cliff
      palm(Math.round(c.x + Math.cos(a) * (ri - 3)), Math.round(c.z + Math.sin(a) * (ri - 3)), y + 2, 4 + (i % 2));
    }
    // Lookout hut in the middle (cover).
    p.box(c.x - 1, y + 3, c.z - 1, c.x + 1, y + 3, c.z + 1, "minecraft:oak_planks");
    p.box(c.x - 1, y + 3, c.z, c.x + 1, y + 4, c.z, AIR);
    p.box(c.x, y + 3, c.z - 1, c.x, y + 4, c.z + 1, AIR);
    p.set(c.x, y + 2, c.z, "minecraft:sea_lantern");
    // --- Islands between the spawn islets ---
    const island = (o, rad) => {
      p.disc(o.x, o.z, bed + 1, y - 2, rad + 2, "minecraft:sand");
      p.disc(o.x, o.z, y - 1, y + 1, rad, "minecraft:sand");
      if (rad > 3) p.disc(o.x, o.z, y + 1, y + 1, rad - 2, "minecraft:grass_block");
    };
    const isle = F.isle;
    for (const o of [F.lighthouse, F.hut, F.tower]) island(o, isle);
    // Plank bridges from the main island to every island (posts down to the sea bed, rope rails).
    for (const o of [F.lighthouse, F.hut, F.tower]) {
      const ang = (o.deg * Math.PI) / 180;
      const ux = Math.cos(ang);
      const uz = Math.sin(ang);
      const dist = Math.hypot(o.x - c.x, o.z - c.z);
      const w = big ? 1 : 0; // half-width: 3 wide in FFA, 1 wide in duels
      for (let d = ri; d <= dist - isle + 1; d += 0.5) {
        for (let s = -w; s <= w; s++) {
          const bx = Math.round(c.x + ux * d - uz * s);
          const bz = Math.round(c.z + uz * d + ux * s);
          p.set(bx, y + 1, bz, "minecraft:spruce_planks");
        }
        const di = Math.round(d * 2);
        if (di % 8 === 0) {
          for (const s of [-w - 1, w + 1]) {
            const bx = Math.round(c.x + ux * d - uz * s);
            const bz = Math.round(c.z + uz * d + ux * s);
            p.box(bx, bed + 1, bz, bx, y + 2, bz, "minecraft:stripped_spruce_log");
            if (di % 16 === 0) p.set(bx, y + 3, bz, { id: "minecraft:lantern", states: { hanging: false } });
          }
        }
      }
    }
    // Lighthouse: red and white bands, glass lamp room, sea lantern beacon.
    {
      const o = F.lighthouse;
      const top = y + (big ? 15 : 9);
      for (let yy = y + 2; yy <= top; yy++) p.box(o.x - 1, yy, o.z - 1, o.x + 1, yy, o.z + 1, Math.floor((yy - y) / 3) % 2 === 0 ? "minecraft:white_concrete" : "minecraft:red_concrete");
      p.box(o.x - 2, top + 1, o.z - 2, o.x + 2, top + 1, o.z + 2, "minecraft:dark_oak_planks");
      p.walls(o.x - 1, top + 2, o.z - 1, o.x + 1, top + 3, o.z + 1, "minecraft:glass");
      p.box(o.x, top + 2, o.z, o.x, top + 3, o.z, "minecraft:sea_lantern");
      p.box(o.x - 1, top + 4, o.z - 1, o.x + 1, top + 4, o.z + 1, "minecraft:red_concrete");
    }
    // Fishing hut + a pier out over the sea.
    {
      const o = F.hut;
      const s = big ? 2 : 1;
      p.box(o.x - s, y + 2, o.z - s, o.x + s, y + 2, o.z + s, "minecraft:spruce_planks");
      p.walls(o.x - s, y + 3, o.z - s, o.x + s, y + 4, o.z + s, "minecraft:spruce_planks");
      p.box(o.x - s - 1, y + 5, o.z - s - 1, o.x + s + 1, y + 5, o.z + s + 1, "minecraft:dark_oak_planks");
      p.box(o.x - s, y + 3, o.z, o.x + s, y + 4, o.z, AIR); // doorways on two sides
      p.set(o.x, y + 4, o.z, { id: "minecraft:lantern", states: { hanging: false } });
      const len = big ? 8 : 4;
      for (let k = isle - 1; k <= isle + len; k++) {
        p.box(o.x - 1, y + 1, o.z - k, o.x, y + 1, o.z - k, "minecraft:oak_planks");
        if (k % 3 === 0) p.box(o.x + 1, bed + 1, o.z - k, o.x + 1, y + 1, o.z - k, "minecraft:oak_log");
      }
    }
    // Ruined watchtower: broken stone-brick walls (cover), open top.
    {
      const o = F.tower;
      const s = big ? 2 : 1;
      const tr = rng(4242 + R);
      for (let dx = -s; dx <= s; dx++)
        for (let dz = -s; dz <= s; dz++) {
          if (Math.abs(dx) !== s && Math.abs(dz) !== s) continue;
          if ((dx === 0 && dz === s) || (dx === 0 && dz === -s)) continue; // two gaps to walk through
          const h = (big ? 5 : 3) - Math.floor(tr() * 3);
          const v = tr();
          p.box(o.x + dx, y + 2, o.z + dz, o.x + dx, y + 1 + Math.max(1, h), o.z + dz, v < 0.4 ? "minecraft:mossy_stone_bricks" : v < 0.7 ? "minecraft:cracked_stone_bricks" : "minecraft:stone_bricks");
        }
    }
    // Sandbar fighting ring: a flat bar with four low sandstone walls for cover.
    {
      const o = F.sandbar;
      const rad = big ? 6 : 3;
      p.disc(o.x, o.z, bed + 1, y, rad + 1, "minecraft:sand");
      p.disc(o.x, o.z, y + 1, y + 1, rad, "minecraft:smooth_sandstone");
      if (big)
        for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const wx = o.x + sx * 3;
          const wz = o.z + sz * 3;
          p.box(wx - Math.abs(sz), y + 2, wz - Math.abs(sx), wx + Math.abs(sz), y + 3, wz + Math.abs(sx), "minecraft:cut_sandstone");
        }
    }
    // Sea-stack arch (landmark).
    {
      const o = F.arch;
      const half = big ? 3 : 2;
      const top = y + (big ? 7 : 5);
      for (const s of [-half, half]) p.box(o.x + s, bed + 1, o.z - 1, o.x + s + (s > 0 ? 1 : -1), top, o.z + 1, "minecraft:stone");
      p.box(o.x - half - 1, top, o.z - 1, o.x + half + 1, top + 1, o.z + 1, "minecraft:stone");
      p.box(o.x - half, top + 2, o.z, o.x + half, top + 2, o.z, "minecraft:grass_block");
    }
    // Spawn islets (one per spawn point).
    const rr = F.rr;
    const spawns = ringSpawns(c, rr, 8, y + 2);
    for (const s of spawns) {
      const x = Math.floor(s.pos.x);
      const z = Math.floor(s.pos.z);
      p.disc(x, z, bed + 1, y - 1, 3, "minecraft:sand");
      p.disc(x, z, y, y + 1, 2, "minecraft:sand");
      p.set(x, y + 1, z, "minecraft:sandstone");
    }
    // Scattered rocks / tiny islets (never near a spawn, an island or a bridge line).
    const keepOut = [F.lighthouse, F.hut, F.tower, F.sandbar, F.arch, F.wreck];
    const rocks = big ? 22 : 6;
    for (let i = 0, tries = 0; i < rocks && tries < 200; tries++) {
      const a = r() * Math.PI * 2;
      const d = ri + 8 + r() * (H - ri - 12);
      const x = Math.round(c.x + Math.cos(a) * d);
      const z = Math.round(c.z + Math.sin(a) * d);
      if (spawns.some((s) => Math.hypot(s.pos.x - x, s.pos.z - z) < 7)) continue;
      if (keepOut.some((o) => Math.hypot(o.x - x, o.z - z) < isle + 6)) continue;
      const deg = ((Math.atan2(z - c.z, x - c.x) * 180) / Math.PI + 360) % 360;
      if ([22.5, 157.5, 247.5].some((b) => Math.abs(((deg - b + 540) % 360) - 180) < 12)) continue;
      const h = 1 + Math.floor(r() * 3);
      p.box(x, bed + 1, z, x + 1, y - 1 + h, z + 1, r() < 0.5 ? "minecraft:stone" : "minecraft:andesite");
      p.set(x, y + h, z, r() < 0.5 ? "minecraft:mossy_cobblestone" : "minecraft:sand");
      i++;
    }
    // Sunken shipwreck between two islets (spruce hull, partly under water).
    {
      const { x: wx, z: wz } = F.wreck;
      p.box(wx - 4, y - 3, wz - 1, wx + 4, y - 3, wz + 1, "minecraft:spruce_planks");
      p.box(wx - 4, bed + 1, wz, wx + 4, y - 4, wz, "minecraft:sand");
      p.walls(wx - 4, y - 2, wz - 1, wx + 4, y, wz + 1, "minecraft:spruce_planks");
      p.box(wx - 3, y - 2, wz, wx + 3, y, wz, "minecraft:water");
      p.box(wx, y - 2, wz, wx, y + 4, wz, "minecraft:stripped_spruce_log");
    }
    // Sea lanterns on the sea bed for light.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
      const rad = R * (i % 2 ? 0.45 : 0.9);
      p.set(Math.round(c.x + Math.cos(a) * rad), bed, Math.round(c.z + Math.sin(a) * rad), "minecraft:sea_lantern");
    }
  },
};

// =============================================================================
//  V2.8  6. THE END DIMENSION
//  An End-style arena: a floating end-stone island over the void, obsidian
//  spikes with end rods, purpur bridges to a ring of spawn islets and a
//  bedrock exit-portal plinth. Falling = void death. It is built in the
//  overworld like every other arena (the whole add-on runs in one dimension,
//  and stable scripts cannot keep players / arenas in the real End safely);
//  players inside get a dark-violet End fog (skyframe.js map fog).
// =============================================================================
/** @type {MapDef & {fog:string}} */
const end = {
  id: "end",
  name: "The End Dimension",
  icon: "textures/blocks/end_stone",
  desc: "Floating end island over the void: spikes, purpur bridges. Don't fall.",
  pad: 4,
  height: 34,
  fog: "tpvp:map_end",
  layout(c, R) {
    const y = c.y + 1;
    const rr = Math.floor(R * 0.78);
    return { ffa: ringSpawns(c, rr, 8, y), duel: duelPair(c, rr, y), floorY: c.y };
  },
  build(p, c, R, variant) {
    const r = rng(1010 + R);
    shell(p, c, R, this.pad, this.height);
    const y = c.y;
    // Main island (tapered underside = floating island).
    const ri = Math.floor(R * 0.5);
    p.disc(c.x, c.z, y - 1, y, ri, "minecraft:end_stone");
    p.disc(c.x, c.z, y - 2, y - 2, ri - 2, "minecraft:end_stone");
    p.disc(c.x, c.z, y - 3, y - 3, Math.max(2, ri - 4), "minecraft:end_stone");
    p.disc(c.x, c.z, y - 5, y - 4, Math.max(1, ri - 7), "minecraft:end_stone");
    p.grid(c.x - ri, c.z - ri, c.x + ri, c.z + ri, y, y, (x, z) => ((x - c.x) ** 2 + (z - c.z) ** 2 <= ri * ri && (x * 5 + z * 3) % 13 === 0 ? "minecraft:end_bricks" : undefined));
    // Exit-portal plinth.
    p.disc(c.x, c.z, y + 1, y + 1, 2, "minecraft:bedrock");
    p.box(c.x, y + 2, c.z, c.x, y + 4, c.z, "minecraft:bedrock");
    for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) p.set(c.x + sx, y + 4, c.z + sz, { id: "minecraft:end_rod", states: { facing_direction: 1 } });
    // Obsidian spikes with an end rod on top (cover).
    const spikes = variant === "ffa" ? 6 : 4;
    for (let i = 0; i < spikes; i++) {
      const a = (i / spikes) * Math.PI * 2 + Math.PI / spikes;
      const sx = Math.round(c.x + Math.cos(a) * (ri * 0.6));
      const sz = Math.round(c.z + Math.sin(a) * (ri * 0.6));
      const h = 5 + Math.floor(r() * 4);
      p.box(sx, y + 1, sz, sx + 1, y + h, sz + 1, i % 3 === 0 ? "minecraft:crying_obsidian" : "minecraft:obsidian");
      p.set(sx, y + h + 1, sz, { id: "minecraft:end_rod", states: { facing_direction: 1 } });
    }
    // Chorus on the island rim.
    for (let i = 0; i < (variant === "ffa" ? 6 : 3); i++) {
      const a = r() * Math.PI * 2;
      const x = Math.round(c.x + Math.cos(a) * (ri - 2));
      const z = Math.round(c.z + Math.sin(a) * (ri - 2));
      p.box(x, y + 1, z, x, y + 2, z, "minecraft:chorus_plant");
      p.set(x, y + 3, z, "minecraft:chorus_flower");
    }
    // Spawn islets + purpur bridges to the main island.
    const rr = Math.floor(R * 0.78);
    for (const s of ringSpawns(c, rr, 8, y + 1)) {
      const x = Math.floor(s.pos.x);
      const z = Math.floor(s.pos.z);
      p.disc(x, z, y - 1, y, 2, "minecraft:end_stone");
      p.set(x, y - 2, z, "minecraft:end_stone");
      const ang = Math.atan2(z - c.z, x - c.x);
      for (let d = ri - 1; d <= rr - 2; d++) {
        const bx = Math.round(c.x + Math.cos(ang) * d);
        const bz = Math.round(c.z + Math.sin(ang) * d);
        p.box(bx, y, bz, bx + (Math.abs(Math.sin(ang)) > 0.5 ? 1 : 0), y, bz + (Math.abs(Math.sin(ang)) > 0.5 ? 0 : 1), "minecraft:purpur_block");
      }
      p.set(x, y, z, "minecraft:purpur_pillar");
    }
  },
};

// =============================================================================
//  V2.9.1  7. THE SIFT
//  Inspired by the LOOK of the Sift dimension revealed for Minecraft Dungeons
//  II (2026): a vibrant, soul-filled realm of red and orange stone, teal-
//  tinted rock, pink meadows with white weeping trees, fluorescent plants,
//  sand-capped blue-stone walls (the Carapace), rainbow "ichor" pools and
//  sculk, under a turquoise sky. Built from vanilla blocks only - no Dungeons
//  assets, mobs, liquids or mechanics (the "ichor" is walkable stained glass
//  over froglights and does nothing). Four regions around a central rift
//  gate, joined by a cross of calcite paths and a ring road:
//     NW  Singer's Meadow-style meadow   NE  the Carapace (walls + husk ribs)
//     SW  Ichor Ponds (teal rock)        SE  Red Canyon + Echo Den (sculk cave)
//  No entities, no particles; light comes from blocks only.
// =============================================================================
/** Pure 2D hash -> [0,1) (deterministic: every copy of the map is identical). */
function hash2(x, z, s) {
  let n = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
/** Region of a relative cell: "path" | "plaza" | "rim" | "meadow" | "carapace" | "ponds" | "canyon". */
export function siftRegion(dx, dz, R) {
  const d = Math.sqrt(dx * dx + dz * dz);
  const plaza = Math.max(5, Math.floor(R * 0.16));
  if (d <= plaza) return "plaza";
  if (Math.abs(dx) > R || Math.abs(dz) > R) return "rim";
  if (Math.abs(dx) <= 1 || Math.abs(dz) <= 1) return "path";
  if (Math.abs(d - R * 0.62) <= 1.2) return "path";
  if (dz < 0) return dx < 0 ? "meadow" : "carapace";
  return dx < 0 ? "ponds" : "canyon";
}
/** @type {MapDef & {fog:string}} */
const thesift = {
  id: "thesift",
  name: "The Sift",
  icon: "textures/blocks/amethyst_block",
  desc: "A vibrant soul realm: meadow, carapace, ichor ponds, red canyon, rift gate.",
  pad: 3,
  height: 36,
  fog: "tpvp:map_sift",
  layout(c, R) {
    const y = c.y + 1;
    return { ffa: ringSpawns(c, Math.floor(R * 0.78), 8, y), duel: duelPair(c, Math.floor(R * 0.7), y), floorY: c.y };
  },
  build(p, c, R, variant) {
    shell(p, c, R, this.pad, this.height);
    const y = c.y;
    const H = R + this.pad;
    const big = variant === "ffa";
    const lay = this.layout(c, R, variant);
    const spawns = [...ringSpawns(c, Math.floor(R * 0.78), 8, y), ...lay.duel];
    /** Is (x,z) within `d` of any spawn (FFA ring or duel pair)? Decoration stays out. */
    const nearSpawn = (x, z, d) => spawns.some((s) => Math.abs(s.pos.x - 0.5 - x) <= d && Math.abs(s.pos.z - 0.5 - z) <= d);
    const lantern = { id: "minecraft:soul_lantern", states: { hanging: false } };
    // --- Ground: solid to the barrier (no void anywhere), region-coloured surface ---
    p.box(c.x - H, y - 3, c.z - H, c.x + H, y - 2, c.z + H, "minecraft:hardened_clay");
    p.box(c.x - H, y - 1, c.z - H, c.x + H, y - 1, c.z + H, "minecraft:red_terracotta");
    const surface = (x, z) => {
      const dx = x - c.x;
      const dz = z - c.z;
      const g = siftRegion(dx, dz, R);
      // low-frequency noise (4x4 blocks) so the fill runs stay long
      const n = hash2(Math.floor(dx / 4), Math.floor(dz / 4), 7);
      const f = hash2(dx, dz, 3);
      switch (g) {
        case "plaza":
          return Math.max(Math.abs(dx), Math.abs(dz)) % 3 === 0 ? "minecraft:deepslate_tiles" : "minecraft:polished_deepslate";
        case "path":
          return "minecraft:calcite";
        case "meadow":
          return n < 0.55 ? "minecraft:pink_terracotta" : n < 0.85 ? "minecraft:pink_concrete" : "minecraft:magenta_terracotta";
        case "carapace":
          return n < 0.6 ? "minecraft:smooth_sandstone" : n < 0.9 ? "minecraft:sandstone" : "minecraft:light_blue_terracotta";
        case "ponds":
          return n < 0.5 ? "minecraft:dark_prismarine" : n < 0.85 ? "minecraft:prismarine" : "minecraft:cyan_terracotta";
        case "canyon":
          return f < 0.04 ? "minecraft:sculk" : n < 0.45 ? "minecraft:red_terracotta" : n < 0.8 ? "minecraft:orange_terracotta" : "minecraft:red_sandstone";
        default:
          return "minecraft:red_terracotta";
      }
    };
    p.grid(c.x - H, c.z - H, c.x + H, c.z + H, y, y, surface);
    // --- Rim: red and orange cliffs on the outer band (look of an enclosed valley) ---
    for (let x = c.x - H; x <= c.x + H; x++)
      for (let z = c.z - H; z <= c.z + H; z++) {
        const e = Math.max(Math.abs(x - c.x), Math.abs(z - c.z));
        if (e <= R) continue;
        const h = 3 + Math.floor(hash2(Math.floor((x - c.x) / 3), Math.floor((z - c.z) / 3), 11) * (big ? 9 : 5)) + (e - R);
        const band = (yy) => ["minecraft:red_terracotta", "minecraft:orange_terracotta", "minecraft:hardened_clay", "minecraft:white_terracotta", "minecraft:red_terracotta", "minecraft:yellow_terracotta"][(yy - y) % 6];
        for (let yy = y + 1; yy <= y + h; yy += 2) p.box(x, yy, z, x, Math.min(yy + 1, y + h), z, band(yy));
      }
    // --- Paths: soul lanterns along the cross and the ring road ---
    const ringR = R * 0.62;
    for (let k = 6; k < R; k += 6)
      for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = c.x + sx * k + (sz !== 0 ? 2 : 0);
        const z = c.z + sz * k + (sx !== 0 ? 2 : 0);
        if (!nearSpawn(x, z, 1) && siftRegion(x - c.x, z - c.z, R) !== "plaza") p.set(x, y + 1, z, lantern);
      }
    for (let i = 0; i < (big ? 24 : 12); i++) {
      const a = ((i + 0.5) / (big ? 24 : 12)) * Math.PI * 2;
      const x = Math.round(c.x + Math.cos(a) * (ringR + 2));
      const z = Math.round(c.z + Math.sin(a) * (ringR + 2));
      if (!nearSpawn(x, z, 1) && siftRegion(x - c.x, z - c.z, R) !== "path") p.set(x, y + 1, z, lantern);
    }
    // --- Centre: the rift gate (crying obsidian + amethyst frame, note-block pylons) ---
    const pr = Math.max(5, Math.floor(R * 0.16));
    p.ring(c.x, c.z, y, y, pr, pr + 1, "minecraft:sculk");
    const gw = big ? 3 : 2;
    const gh = big ? 8 : 6;
    for (const s of [-gw, gw]) {
      p.box(c.x + s, y + 1, c.z, c.x + s, y + gh - 1, c.z, "minecraft:crying_obsidian");
      p.box(c.x + s, y + 1, c.z - 1, c.x + s, y + 2, c.z + 1, "minecraft:reinforced_deepslate");
    }
    p.box(c.x - gw, y + gh, c.z, c.x + gw, y + gh, c.z, "minecraft:crying_obsidian");
    p.box(c.x - gw + 1, y + gh - 1, c.z, c.x + gw - 1, y + gh - 1, c.z, "minecraft:amethyst_block");
    p.set(c.x, y + gh + 1, c.z, "minecraft:pearlescent_froglight");
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = c.x + sx * (pr - 2);
      const z = c.z + sz * (pr - 2);
      p.box(x, y + 1, z, x, y + 2, z, "minecraft:deepslate_bricks");
      p.set(x, y + 3, z, "minecraft:noteblock");
      p.set(x, y + 4, z, lantern);
    }
    // Fixed landmarks (registered first so seeded decoration keeps clear of them).
    const rib = { x: c.x + Math.round(R * 0.3), z: c.z - Math.round(R * 0.6), r: big ? 7 : 4 };
    const den = { x: c.x + Math.round(R * 0.42), z: c.z + Math.round(R * 0.22), len: big ? 6 : 3 };
    // Seeded spots inside a region (away from spawns / paths / other features).
    const taken = [
      { x: rib.x - c.x, z: rib.z - c.z, r: rib.r + 4 },
      { x: den.x - c.x, z: den.z - c.z, r: den.len + 3 },
    ];
    const spots = (region, count, clear, seed) => {
      const out = [];
      for (let t = 0; t < 400 && out.length < count; t++) {
        const dx = Math.round((hash2(t, seed, 21) * 2 - 1) * (R - clear - 1));
        const dz = Math.round((hash2(seed, t, 22) * 2 - 1) * (R - clear - 1));
        let ok = true;
        for (let i = -clear; i <= clear && ok; i += clear) for (let j = -clear; j <= clear && ok; j += clear) if (siftRegion(dx + i, dz + j, R) !== region) ok = false;
        if (!ok || nearSpawn(c.x + dx, c.z + dz, clear + 2)) continue;
        if (taken.some((q) => Math.abs(q.x - dx) <= q.r + clear + 1 && Math.abs(q.z - dz) <= q.r + clear + 1)) continue;
        taken.push({ x: dx, z: dz, r: clear });
        out.push({ x: c.x + dx, z: c.z + dz });
      }
      return out;
    };
    // --- NW: the meadow - white weeping trees, glow stalks, teal tufts ---
    for (const t of spots("meadow", big ? 7 : 3, 3, 1)) {
      const h = 5 + Math.floor(hash2(t.x, t.z, 5) * 3);
      p.box(t.x, y + 1, t.z, t.x, y + h, t.z, "minecraft:stripped_birch_log");
      p.box(t.x - 2, y + h, t.z - 2, t.x + 2, y + h, t.z + 2, leaves("cherry"));
      p.box(t.x - 1, y + h + 1, t.z - 1, t.x + 1, y + h + 1, t.z + 1, leaves("cherry"));
      p.set(t.x, y + h, t.z, "minecraft:stripped_birch_log");
      // weeping strands hanging from the canopy edge
      for (const [sx, sz] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, -2]]) {
        const len = 1 + Math.floor(hash2(t.x + sx, t.z + sz, 6) * 3);
        p.box(t.x + sx, y + h - len, t.z + sz, t.x + sx, y + h - 1, t.z + sz, leaves("cherry"));
      }
    }
    for (const t of spots("meadow", big ? 10 : 4, 1, 2)) {
      const h = 2 + Math.floor(hash2(t.x, t.z, 8) * 2);
      p.box(t.x, y + 1, t.z, t.x, y + h, t.z, "minecraft:warped_stem");
      p.set(t.x, y + h + 1, t.z, hash2(t.x, t.z, 9) < 0.5 ? "minecraft:shroomlight" : "minecraft:pearlescent_froglight");
    }
    for (const t of spots("meadow", big ? 10 : 4, 1, 3)) p.set(t.x, y + 1, t.z, hash2(t.x, t.z, 4) < 0.6 ? "minecraft:warped_wart_block" : leaves("cherry"));
    // --- NE: the Carapace - sand-capped blue-stone walls (cover) and giant husk ribs ---
    for (const t of spots("carapace", big ? 8 : 3, 4, 4)) {
      const alongX = hash2(t.x, t.z, 12) < 0.5;
      const len = big ? 4 : 3;
      const h = 2 + Math.floor(hash2(t.x, t.z, 13) * (big ? 3 : 2));
      const x2 = alongX ? t.x + len : t.x;
      const z2 = alongX ? t.z : t.z + len;
      const x1 = alongX ? t.x - len : t.x;
      const z1 = alongX ? t.z : t.z - len;
      p.box(x1, y + 1, z1, x2, y + h, z2, "minecraft:blue_terracotta");
      p.box(x1, y + 2, z1, x2, y + 2, z2, "minecraft:light_blue_terracotta");
      p.box(x1, y + h + 1, z1, x2, y + h + 1, z2, "minecraft:sandstone");
      p.box(x1, y + h + 2, z1, x2, y + h + 2, z2, "minecraft:sand");
    }
    {
      // ribcage: arches over the carapace, spanning north-south
      const cx = rib.x;
      const cz = rib.z;
      const rad = rib.r;
      if (!nearSpawn(cx, cz, rad + 1))
        for (let k = -1; k <= 1; k++) {
          const ax = cx + k * (big ? 5 : 3);
          for (let a = 0; a <= 180; a += 6) {
            const t = (a * Math.PI) / 180;
            p.set(ax, y + 1 + Math.round(Math.sin(t) * rad), cz + Math.round(Math.cos(t) * rad), "minecraft:bone_block");
          }
        }
    }
    // --- SW: Ichor Ponds - rainbow "ichor" (walkable stained glass over froglights) ---
    const ichor = ["minecraft:pink_stained_glass", "minecraft:magenta_stained_glass", "minecraft:light_blue_stained_glass", "minecraft:cyan_stained_glass", "minecraft:lime_stained_glass"];
    for (const t of spots("ponds", big ? 6 : 2, big ? 4 : 3, 5)) {
      const rad = big ? 3 + Math.floor(hash2(t.x, t.z, 14) * 2) : 2;
      p.disc(t.x, t.z, y, y, rad + 1, "minecraft:amethyst_block");
      p.disc(t.x, t.z, y - 1, y - 1, rad, "minecraft:pearlescent_froglight");
      for (let dz = -rad; dz <= rad; dz++) {
        const w = Math.floor(Math.sqrt(rad * rad - dz * dz));
        for (let dx = -w; dx <= w; dx++) p.set(t.x + dx, y, t.z + dz, ichor[(dx + dz + 2 * rad + 100) % ichor.length]);
      }
    }
    for (const t of spots("ponds", big ? 7 : 3, 1, 6)) {
      const h = 2 + Math.floor(hash2(t.x, t.z, 15) * (big ? 5 : 3));
      p.box(t.x, y + 1, t.z, t.x, y + h, t.z, "minecraft:amethyst_block");
      p.set(t.x, y + h + 1, t.z, "minecraft:crying_obsidian");
    }
    // --- SE: Red Canyon mesas (climbable steps) and the Echo Den (sculk cave arch) ---
    for (const t of spots("canyon", big ? 5 : 2, big ? 4 : 3, 7)) {
      const s = big ? 3 : 2;
      const h = (big ? 4 : 3) + Math.floor(hash2(t.x, t.z, 16) * 3);
      for (let yy = y + 1; yy <= y + h; yy++) {
        const shrink = yy - y > h - 2 ? 1 : 0;
        p.box(t.x - s + shrink, yy, t.z - s + shrink, t.x + s - shrink, yy, t.z + s - shrink, ["minecraft:red_terracotta", "minecraft:orange_terracotta", "minecraft:hardened_clay", "minecraft:white_terracotta"][(yy - y) % 4]);
      }
      // a staircase up the west face
      for (let k = 1; k <= h; k++) {
        const sx = t.x - s - 1 - (h - k);
        if (nearSpawn(sx, t.z, 2) || siftRegion(sx - c.x, t.z - c.z, R) !== "canyon") continue;
        p.box(sx, y + 1, t.z, sx, y + k, t.z, "minecraft:red_sandstone");
      }
      p.set(t.x, y + h + 1, t.z, "minecraft:ochre_froglight");
    }
    {
      // Echo Den: a deepslate arch tunnel with sculk walls, open at both ends
      const ex = den.x;
      const ez = den.z;
      const len = den.len;
      if (!nearSpawn(ex, ez, len + 2) && siftRegion(ex - c.x, ez - c.z, R) === "canyon") {
        for (const s of [-3, 3]) p.box(ex - len, y + 1, ez + s, ex + len, y + 4, ez + s, s < 0 ? "minecraft:sculk" : "minecraft:deepslate_bricks");
        p.box(ex - len, y + 5, ez - 3, ex + len, y + 5, ez + 3, "minecraft:cobbled_deepslate");
        p.box(ex - len, y + 6, ez - 2, ex + len, y + 6, ez + 2, "minecraft:sculk");
        p.box(ex - len, y, ez - 2, ex + len, y, ez + 2, "minecraft:sculk");
        for (let k = -len; k <= len; k += 3) p.set(ex + k, y + 4, ez - 2, lantern);
      }
    }
  },
};

/**
 * V2.8: + The Sift (now COPPER DIMENSION), Ocean Island, The End Dimension.
 * V2.9.1: + the new THE SIFT ("thesift"). Appended: existing arena ids, duel
 * rows and saved map references ("sift" = the copper map) are unchanged.
 */
export const MAPS = { colosseum, forest, citadel, sift, ocean, end, thesift };
/**
 * V2.12 Piccolo mountain (AFK garden, +x/+z corner, outside the spawn ring):
 * three grassy terraces of 1 block (walkable in Adventure) and a block
 * statue - boots, purple gi, blue sash, green arms / head, white turban,
 * shoulder pads and a long white cape. Blocks only: no entities, no cost.
 */
export function piccoloMountain(p, cx, y, cz) {
  const X = cx + 8;
  const Z = cz + 8;
  for (const [lv, from] of [[1, 5], [2, 6], [3, 7]]) {
    p.box(cx + from, y + 1, cz + from, cx + 10, y + lv, cz + 10, "minecraft:stone");
    p.box(cx + from, y + lv, cz + from, cx + 10, y + lv, cz + 10, lv === 3 ? "minecraft:moss_block" : "minecraft:grass_block");
  }
  p.box(cx + 5, y + 1, cz + 5, cx + 5, y + 1, cz + 5, "minecraft:mossy_cobblestone");
  const b = y + 4; // statue feet
  p.set(X, b, Z, "minecraft:brown_concrete");
  p.set(X, b + 1, Z, "minecraft:purple_concrete");
  p.set(X, b + 2, Z, "minecraft:light_blue_concrete");
  p.set(X, b + 3, Z, "minecraft:purple_concrete");
  p.set(X - 1, b + 3, Z, "minecraft:lime_concrete");
  p.set(X + 1, b + 3, Z, "minecraft:lime_concrete");
  p.set(X, b + 4, Z, "minecraft:lime_concrete");
  p.set(X - 1, b + 4, Z, "minecraft:white_wool");
  p.set(X + 1, b + 4, Z, "minecraft:white_wool");
  p.set(X, b + 5, Z, "minecraft:white_concrete");
  p.set(X, b + 6, Z, "minecraft:purple_carpet");
  p.box(X - 1, b + 1, Z + 1, X + 1, b + 4, Z + 1, "minecraft:white_wool");
}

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
