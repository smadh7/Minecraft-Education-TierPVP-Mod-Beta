// =============================================================================
//  V2.5 LOBBY ANNEX ("Water Clutch Park") - pure Plan DSL + shared geometry,
//  unit tested in Node. Built as its OWN unit south of the spawn lobby
//  (nothing of the existing lobby is cleared for it); two new gates in the
//  lobby's south wall (lobby revision 4) lead into it.
//
//        lobby south wall (z 46)  -- gate W (x -20) ----- gate E (x +20) --
//   z51 ┌──────────────────────────────────────────────────────────────────┐
//       │ COSMETIC     │  HALL OF FAME (Water Clutch / Records / Parkour)  │ PARKOUR
//       │ SHOWCASE     │  stands  +  SKY DECK above (lift / parkour)       │ easy  medium
//       │ (titles,     │                                                    │ start start
//       │  companion,  │  ┌─ Tower A ─┐   NPC + live board   ┌─ Tower B ─┐│   │     │
//       │  flashes)    │  │ 4 lanes   │                      │ 4 lanes   ││  hard ends on
//       │ TRAINING     │  └───────────┘                      └───────────┘│  the Sky Deck
//       │ TOWER (4)    │                                                    │   ▲
//       │ vault garden │           south garden                            │ hard start
//   z111└──────────────────────────────────────────────────────────────────┘
//
//  All coordinates below are relative to the lobby centre (CONFIG.world.lobby);
//  `dy` / `y` are relative to the lobby floor (lobby.y). Plain vanilla blocks
//  only. Interactive parts (NPCs, holograms, the showcase companion) are
//  entities spawned by lobby.js / annex.js at the positions exported here.
// =============================================================================
import { Plan } from "./builder.js";
import { rng } from "./util.js";

const AIR = "minecraft:air";
const BARRIER = "minecraft:barrier";
const persistent = (id) => ({ id, states: { persistent_bit: true } });

/** Outer walls of the annex (inclusive). */
export const ANNEX_BOX = { x1: -46, x2: 46, z1: 51, z2: 111 };
/** Barrier walls go up to this dy; tower roofs are lower. */
export const ANNEX_TOP = 54;
/** Highest drop the towers support (start platform dy = height). */
export const MAX_DROP = 40;
/** Tower roof dy (start platform + room for the player + roof). */
export const TOWER_ROOF = MAX_DROP + 5;

/** The two gates (corridors through the lobby's south wall), x ranges. */
export const ANNEX_GATES = [
  { id: "W", x1: -22, x2: -18 },
  { id: "E", x1: 18, x2: 22 },
];
/** Corridor z range (inside the lobby's clear zone) and the door row. */
export const CORRIDOR = { z1: 46, z2: 50, doorZ: 50, dy1: 1, dy2: 4 };

/** Region the annex build loads / clears (relative). */
export function annexBounds(c) {
  return { min: { x: c.x + ANNEX_BOX.x1 - 4, y: c.y - 8, z: c.z + ANNEX_BOX.z1 }, max: { x: c.x + ANNEX_BOX.x2 + 4, y: c.y + ANNEX_TOP + 2, z: c.z + ANNEX_BOX.z2 + 4 } };
}

// -----------------------------------------------------------------------------
//  Water Clutch towers
// -----------------------------------------------------------------------------
/**
 * A tower is a 13x13 glass shaft split into 4 sealed 5x5 lanes (2x2).
 * cx / cz = the middle wall lines. kind "match" = competitive, "train" = training.
 * @typedef {{id:string, cx:number, cz:number, kind:"match"|"train", pad:string, accent:string, name:string}} TowerDef
 */
/** @type {TowerDef[]} */
export const WC_TOWERS = [
  { id: "A", cx: -11, cz: 82, kind: "match", pad: "minecraft:light_blue_concrete", accent: "minecraft:prismarine_bricks", name: "Tower A" },
  { id: "B", cx: 11, cz: 82, kind: "match", pad: "minecraft:light_blue_concrete", accent: "minecraft:prismarine_bricks", name: "Tower B" },
];
/** @type {TowerDef} */
export const TRAIN_TOWER = { id: "T", cx: -35, cz: 82, kind: "train", pad: "minecraft:lime_concrete", accent: "minecraft:moss_block", name: "Training Tower" };
export const ALL_TOWERS = [...WC_TOWERS, TRAIN_TOWER];

/**
 * @typedef {object} Lane
 * @property {string} tower
 * @property {number} lane       0..3
 * @property {string} id         e.g. "A1"
 * @property {{x:number,z:number}} min  interior (inclusive, relative)
 * @property {{x:number,z:number}} max
 * @property {number} mx   middle block x of the lane (relative)
 * @property {number} mz   middle block z
 */
/** The 4 lanes of a tower: 0 = NW, 1 = NE, 2 = SW, 3 = SE. @returns {Lane[]} */
export function towerLanes(t) {
  const out = [];
  let i = 0;
  for (const zs of [-1, 1]) {
    for (const xs of [-1, 1]) {
      const x1 = xs < 0 ? t.cx - 5 : t.cx + 1;
      const z1 = zs < 0 ? t.cz - 5 : t.cz + 1;
      out.push({ tower: t.id, lane: i, id: `${t.id}${i + 1}`, min: { x: x1, z: z1 }, max: { x: x1 + 4, z: z1 + 4 }, mx: x1 + 2, mz: z1 + 2 });
      i++;
    }
  }
  return out;
}

/** Where a player stands before the drop: lane middle, `height` above the pad top. */
export function laneStart(lane, height) {
  return { x: lane.mx + 0.5, y: height + 1, z: lane.mz + 0.5 };
}
/** A point to face at the start: straight down at the pad (slightly north so the yaw is defined). */
export function laneLook(lane) {
  return { x: lane.mx + 0.5, y: 0, z: lane.mz + 0.2 };
}

// -----------------------------------------------------------------------------
//  Lifts, eggs, spots
// -----------------------------------------------------------------------------
/**
 * Lift pads (lodestone): stand on one for a moment to be moved to `to`.
 * `pad` = the lodestone block (relative, dy = its block y).
 */
export const ANNEX_LIFTS = [
  { id: "deckUp", pad: { x: -18, dy: 0, z: 62 }, to: { x: -12.5, y: 17, z: 62.5 }, look: { x: -12.5, y: 17, z: 80 }, label: "§b§lSKY DECK §r§7lift" },
  { id: "deckDown", pad: { x: -14, dy: 16, z: 62 }, to: { x: -19.5, y: 1, z: 64.5 }, look: { x: -19.5, y: 1, z: 80 }, label: "§7Lift down" },
  { id: "vaultOut", pad: { x: -38, dy: -5, z: 104 }, to: { x: -42.5, y: 1, z: 96.5 }, look: { x: 0, y: 1, z: 96.5 }, label: "" },
];

/** Secret spots (box of feet cells, relative; dy range of the feet). */
export const ANNEX_EGGS = [
  { id: "vault", name: "The Vault", x1: -43, x2: -37, z1: 99, z2: 105, dy1: -4, dy2: -2 },
  { id: "nest", name: "Crow's Nest", x1: 23, x2: 24, z1: 52, z2: 53, dy1: 20, dy2: 22 },
  { id: "library", name: "Hidden Library", x1: -45, x2: -45, z1: 58, z2: 59, dy1: 1, dy2: 3 },
];

/** Spots for teleports (relative; y = feet). */
export const ANNEX_SPOTS = {
  arrive: { x: 0.5, y: 1, z: 57.5, look: { x: 0.5, y: 1, z: 80 } },
  stands: { x: 0.5, y: 5, z: 62.5, look: { x: 0.5, y: 8, z: 82 } },
  deck: { x: 0.5, y: 17, z: 65.5, look: { x: 0.5, y: 20, z: 82 } },
  wcReturn: { x: 0.5, y: 1, z: 73.5, look: { x: 0.5, y: 1, z: 60 } },
  trainReturn: { x: -35.5, y: 1, z: 73.5, look: { x: -35.5, y: 1, z: 60 } },
  parkour: { x: 32.5, y: 1, z: 57.5, look: { x: 32.5, y: 1, z: 80 } },
  showcase: { x: -34.5, y: 1, z: 57.5, look: { x: -34.5, y: 1, z: 66 } },
};

/** Spectator stands (the rows players can stand / sit on), relative. */
export const STANDS = { x1: -15, x2: 15, z1: 62, z2: 71 };
/** Sky Deck floor (dy 16) incl. its rail ring. */
export const DECK = { x1: -16, x2: 16, z1: 57, z2: 67, dy: 16 };

// -----------------------------------------------------------------------------
//  Parkour (3 routes). Steps are platforms: (x, dy, z) = min corner, w = size.
// -----------------------------------------------------------------------------
/**
 * @typedef {{x:number, dy:number, z:number, w?:number}} Step
 * @typedef {object} Route
 * @property {string} id      e | m | h
 * @property {string} name
 * @property {string} color   chat colour
 * @property {string} block
 * @property {{x1:number,x2:number,z1:number,z2:number}} start  floor cells (dy 0)
 * @property {Step[]} steps
 * @property {{x1:number,x2:number,z1:number,z2:number,dy:number}} finish
 * @property {number} every   a checkpoint every N steps
 * @property {{flat:number, rise:number}} limits  max centre distance of a jump (tests)
 */
/** @type {Route[]} */
export const PARKOUR_ROUTES = [
  {
    id: "e",
    name: "Easy",
    color: "§a",
    block: "minecraft:lime_concrete",
    start: { x1: 41, x2: 43, z1: 55, z2: 57 },
    steps: [
      [41, 1, 59], [41, 1, 62], [43, 2, 64], [43, 2, 67], [41, 3, 69], [41, 3, 72], [43, 4, 74], [43, 4, 77], [41, 5, 79], [41, 5, 82], [43, 6, 84],
    ].map(([x, dy, z]) => ({ x, dy, z, w: 2 })),
    finish: { x1: 41, x2: 43, z1: 87, z2: 89, dy: 6 },
    every: 3,
    limits: { flat: 3.2, rise: 2.4 },
  },
  {
    id: "m",
    name: "Medium",
    color: "§e",
    block: "minecraft:yellow_concrete",
    start: { x1: 34, x2: 36, z1: 55, z2: 57 },
    steps: [
      [35, 1, 59], [35, 1, 62], [37, 2, 64], [37, 2, 67], [35, 3, 69], [35, 3, 72], [35, 4, 74], [37, 4, 76], [37, 5, 78], [35, 5, 80], [35, 6, 82], [35, 6, 85], [37, 7, 87], [37, 7, 90], [35, 8, 92], [35, 8, 95],
    ].map(([x, dy, z]) => ({ x, dy, z, w: 1 })),
    finish: { x1: 34, x2: 36, z1: 97, z2: 99, dy: 9 },
    every: 4,
    limits: { flat: 3.2, rise: 2.9 },
  },
  {
    id: "h",
    name: "Hard",
    color: "§c",
    block: "minecraft:red_concrete",
    start: { x1: 26, x2: 28, z1: 105, z2: 107 },
    steps: [
      [27, 1, 103], [27, 2, 100], [29, 2, 97], [29, 3, 94], [27, 4, 92], [27, 4, 88], [29, 5, 86], [29, 6, 83], [27, 6, 80], [27, 7, 77], [25, 8, 75], [25, 8, 71], [27, 9, 69], [27, 10, 66], [25, 11, 64], [28, 12, 63], [28, 13, 60], [25, 14, 59], [25, 15, 62],
    ].map(([x, dy, z]) => ({ x, dy, z, w: 1 })),
    finish: { x1: 22, x2: 24, z1: 61, z2: 63, dy: 16 },
    every: 4,
    limits: { flat: 4.0, rise: 3.2 },
  },
];
/** Extra (secret) hops from the Hard finish up to the Crow's Nest. */
export const NEST_STEPS = [
  { x: 24, dy: 17, z: 58, w: 1 },
  { x: 24, dy: 18, z: 55, w: 1 },
];
export const NEST = { x1: 23, x2: 24, z1: 52, z2: 53, dy: 19 };

/** Checkpoint step indexes of a route (the last step is always one). */
export function routeCheckpoints(r) {
  const out = [];
  for (let i = r.every - 1; i < r.steps.length; i += r.every) out.push(i);
  if (out[out.length - 1] !== r.steps.length - 1) out.push(r.steps.length - 1);
  return out;
}

/** Does the step (platform) contain this relative cell? */
export function stepHas(step, x, z) {
  const w = step.w ?? 1;
  return x >= step.x && x < step.x + w && z >= step.z && z < step.z + w;
}

// -----------------------------------------------------------------------------
//  Holograms + NPCs of the annex (merged into the lobby's lists by maps.js /
//  lobby.js). `base` = dy of the surface people stand on under the board.
// -----------------------------------------------------------------------------
export const ANNEX_HOLOS = {
  // Lobby side of the two new gates.
  annexGateW: { x: -19.5, y: 5.6, z: 45.0, lines: 2, base: 0 },
  annexGateE: { x: 20.5, y: 5.6, z: 45.0, lines: 2, base: 0 },
  // Hall of Fame (north wall, facing south).
  hofRecords: { x: -10.5, y: 2.6, z: 53.5, lines: 13, base: 0 },
  wcTop: { x: 0.5, y: 2.5, z: 53.5, lines: 14, base: 0 },
  pkTop: { x: 11.5, y: 2.6, z: 53.5, lines: 13, base: 0 },
  // Arena (between the towers): rules low, live board above.
  wcInfo: { x: 0.5, y: 2.3, z: 76.5, lines: 6, base: 0 },
  wcLive: { x: 0.5, y: 4.4, z: 76.5, lines: 10, base: 0 },
  deckSign: { x: 0.5, y: 19.6, z: 58.5, lines: 2, base: 16 },
  // Training
  trainInfo: { x: -35.5, y: 2.6, z: 75.3, lines: 7, base: 0 },
  // Showcase
  showcaseHead: { x: -34.5, y: 4.6, z: 58.6, lines: 2, base: 0 },
  showcaseTitles: { x: -42.3, y: 2.4, z: 64.5, lines: 16, base: 0 },
  showcaseCompanion: { x: -36.5, y: 4.4, z: 64.5, lines: 3, base: 0 },
  showcaseFlashes: { x: -28.5, y: 3.4, z: 58.6, lines: 11, base: 0 },
  // Parkour
  pkInfo: { x: 32.5, y: 2.6, z: 53.5, lines: 8, base: 0 },
  pkStart_e: { x: 42.5, y: 3.0, z: 56.5, lines: 2, base: 0 },
  pkStart_m: { x: 35.5, y: 3.0, z: 56.5, lines: 2, base: 0 },
  pkStart_h: { x: 27.5, y: 3.0, z: 106.5, lines: 2, base: 0 },
  pkEnd_e: { x: 42.5, y: 9.4, z: 88.5, lines: 2, base: 6 },
  pkEnd_m: { x: 35.5, y: 12.4, z: 98.5, lines: 2, base: 9 },
  pkEnd_h: { x: 23.5, y: 19.4, z: 62.5, lines: 2, base: 16 },
  // Lifts
  liftUp: { x: -17.5, y: 2.8, z: 62.5, lines: 1, base: 0 },
};

/** Clickable NPCs of the annex (same entity + rules as LOBBY2_NPCS). */
export const ANNEX_NPCS = [
  { id: "wc", name: "§b§lWATER CLUTCH\n§r§7Click to queue", action: "wc", x: 0.5, y: 1, z: 72.5, variant: 0, gear: { "slot.weapon.mainhand": "water_bucket", "slot.armor.chest": "diamond_chestplate" } },
  { id: "wctrain", name: "§a§lWC TRAINING\n§r§7Pick a height", action: "wctrain", x: -35.5, y: 1, z: 71.5, variant: 1, gear: { "slot.weapon.mainhand": "water_bucket" } },
  { id: "cosmetics", name: "§d§lCOSMETICS\n§r§7Showcase & equip", action: "cosmetics", x: -34.5, y: 1, z: 61.5, variant: 1, gear: { "slot.weapon.mainhand": "amethyst_shard" } },
  { id: "parkour", name: "§e§lPARKOUR\n§r§7Routes & records", action: "parkour", x: 30.5, y: 1, z: 57.5, variant: 0, gear: { "slot.weapon.mainhand": "feather" } },
];

/** Companion showcase (a static copy of the companion on a pedestal). */
export const SHOWCASE_COMPANION = { x: -36.5, y: 3.4, z: 64.5 };
/** Flash pedestals (particle demo spots, top of the pedestal). */
export const FLASH_PEDESTALS = [
  { x: -30, z: 61 },
  { x: -30, z: 64 },
  { x: -30, z: 67 },
  { x: -30, z: 70 },
  { x: -27, z: 61 },
  { x: -27, z: 64 },
  { x: -27, z: 67 },
  { x: -27, z: 70 },
];

// -----------------------------------------------------------------------------
//  Build plan
// -----------------------------------------------------------------------------
/**
 * Water Clutch lane blocks that the runtime resets after every drop: the
 * interior is air, competitive lanes get their glass start platform back.
 * Shared with clutch.js so the build and the reset place the same thing.
 */
export const PLATFORM_BLOCK = "minecraft:light_blue_stained_glass";

/**
 * @param {{x:number,y:number,z:number}} c lobby centre (floor = c.y)
 * @returns {Plan}
 */
export function buildAnnex(c) {
  const p = new Plan();
  const y = c.y;
  const r = rng(2025);
  const B = (x1, dy1, z1, x2, dy2, z2, block) => p.box(c.x + x1, y + dy1, c.z + z1, c.x + x2, y + dy2, c.z + z2, block);
  const S = (x, dy, z, block) => p.set(c.x + x, y + dy, c.z + z, block);
  const W = (x1, dy1, z1, x2, dy2, z2, block) => p.walls(c.x + x1, y + dy1, c.z + z1, c.x + x2, y + dy2, c.z + z2, block);
  const { x1: AX1, x2: AX2, z1: AZ1, z2: AZ2 } = ANNEX_BOX;
  const lampPost = (x, z, top = "minecraft:lantern") => {
    B(x, 1, z, x, 2, z, "minecraft:polished_blackstone_wall");
    S(x, 3, z, top);
  };

  // ---------------------------------------------------------------------------
  //  Clear + foundation + floors
  // ---------------------------------------------------------------------------
  B(AX1 - 4, -8, AZ1, AX2 + 4, ANNEX_TOP + 2, AZ2 + 4, AIR);
  B(AX1, -3, AZ1, AX2, -1, AZ2, "minecraft:deepslate_bricks");
  p.grid(c.x + AX1, c.z + AZ1, c.x + AX2, c.z + AZ2, y, y, (x, z) => ((Math.floor((x - c.x) / 4) + Math.floor((z - c.z) / 4)) & 1 ? "minecraft:deepslate_tiles" : "minecraft:polished_deepslate"));
  // Concourse (entry walkway, full width) with quartz trim.
  B(AX1 + 1, 0, 52, AX2 - 1, 0, 58, "minecraft:smooth_quartz");
  B(AX1 + 1, 0, 58, AX2 - 1, 0, 58, "minecraft:polished_blackstone_bricks");
  for (const g of ANNEX_GATES) B(g.x1, 0, 52, g.x2, 0, 58, "minecraft:quartz_bricks");
  // Centre: arena floor.
  B(-22, 0, 59, 22, 0, 89, "minecraft:polished_blackstone_bricks");
  B(-3, 0, 59, 3, 0, 75, "minecraft:smooth_quartz");
  // Glowing guide lines from both gates to the arena.
  for (let z = 60; z <= 74; z += 3) {
    S(-20, 0, z, "minecraft:sea_lantern");
    S(20, 0, z, "minecraft:sea_lantern");
  }
  // West wing (showcase + training), east wing (parkour garden), south garden.
  p.grid(c.x - 45, c.z + 59, c.x - 24, c.z + 72, y, y, (x, z) => ((x + z) & 1 ? "minecraft:quartz_bricks" : "minecraft:smooth_quartz"));
  p.grid(c.x - 45, c.z + 73, c.x - 24, c.z + 89, y, y, (x, z) => ((x + z) & 1 ? "minecraft:prismarine_bricks" : "minecraft:dark_prismarine"));
  B(24, 0, 59, 45, 0, 110, "minecraft:grass_block");
  B(31, 0, 59, 33, 0, 110, "minecraft:stone_bricks"); // walkway between the routes
  B(-45, 0, 90, 23, 0, 110, "minecraft:grass_block");
  B(-1, 0, 89, 1, 0, 108, "minecraft:stone_bricks");
  B(-24, 0, 98, 23, 0, 100, "minecraft:stone_bricks");

  // ---------------------------------------------------------------------------
  //  Perimeter: wall, cap, invisible barrier above (no way out, no way up)
  // ---------------------------------------------------------------------------
  W(AX1, 1, AZ1, AX2, 6, AZ2, "minecraft:polished_blackstone_bricks");
  W(AX1, 7, AZ1, AX2, 7, AZ2, "minecraft:chiseled_quartz_block");
  for (let i = AX1; i <= AX2; i += 6) {
    S(i, 4, AZ2, "minecraft:sea_lantern");
    S(i, 4, AZ1, "minecraft:sea_lantern");
  }
  for (let i = AZ1 + 3; i <= AZ2; i += 6) {
    S(AX1, 4, i, "minecraft:sea_lantern");
    S(AX2, 4, i, "minecraft:sea_lantern");
  }
  W(AX1, 8, AZ1, AX2, ANNEX_TOP, AZ2, BARRIER);
  // Gates from the lobby corridors (the corridor itself is part of the lobby).
  for (const g of ANNEX_GATES) {
    B(g.x1, 1, AZ1, g.x2, 4, AZ1, AIR);
    for (const x of [g.x1 - 1, g.x2 + 1]) {
      B(x, 1, AZ1 + 1, x, 4, AZ1 + 1, "minecraft:quartz_pillar");
      S(x, 5, AZ1 + 1, "minecraft:sea_lantern");
    }
  }

  // ---------------------------------------------------------------------------
  //  HALL OF FAME (north wall, three boards facing south)
  // ---------------------------------------------------------------------------
  const board = (x1, x2, top, frame) => {
    B(x1 - 1, 1, 52, x2 + 1, top + 1, 52, frame);
    B(x1, 2, 52, x2, top, 52, "minecraft:black_concrete");
  };
  board(-15, -7, 7, "minecraft:emerald_block"); // records
  board(-4, 4, 7, "minecraft:diamond_block"); // Water Clutch top 10
  board(7, 15, 7, "minecraft:gold_block"); // parkour records
  B(-16, 9, 52, 16, 9, 52, "minecraft:chiseled_quartz_block");
  board(28, 37, 6, "minecraft:yellow_concrete"); // parkour info
  for (const x of [-5, 6]) S(x, 0, 54, "minecraft:sea_lantern");

  // ---------------------------------------------------------------------------
  //  SPECTATOR STANDS (rows rise to the north, slab steps = no jumping)
  // ---------------------------------------------------------------------------
  const { x1: SX1, x2: SX2 } = STANDS;
  const tiers = [
    { slab: 69, full: 68, dy: 1 },
    { slab: 67, full: 66, dy: 2 },
    { slab: 65, full: 64, dy: 3 },
    { slab: 63, full: 62, dy: 4 },
  ];
  for (const t of tiers) {
    B(SX1, 1, t.full, SX2, t.dy, t.full, "minecraft:polished_blackstone_bricks");
    if (t.dy > 1) B(SX1, 1, t.slab, SX2, t.dy - 1, t.slab, "minecraft:polished_blackstone_bricks");
    B(SX1, t.dy, t.slab, SX2, t.dy, t.slab, "minecraft:polished_blackstone_brick_slab");
  }
  // Fill below the higher rows, aisle lights, side walls.
  B(SX1, 1, 59, SX2, 3, 61, "minecraft:polished_blackstone_bricks");
  B(SX1, 4, 59, SX2, 4, 61, "minecraft:polished_blackstone_bricks");
  B(SX1, 5, 59, SX2, 5, 59, "minecraft:polished_blackstone_wall");
  for (const x of [-8, 0, 8]) for (const t of tiers) S(x, t.dy, t.full, "minecraft:sea_lantern");
  for (const x of [SX1 - 1, SX2 + 1]) {
    B(x, 1, 59, x, 5, 61, "minecraft:quartz_bricks");
    B(x, 1, 62, x, 1, 71, "minecraft:polished_blackstone_wall");
  }
  // Front row edge (lit) - the arena floor is in front of it.
  B(SX1, 0, 70, SX2, 0, 71, "minecraft:smooth_quartz");
  for (let x = SX1; x <= SX2; x += 5) S(x, 0, 71, "minecraft:sea_lantern");

  // ---------------------------------------------------------------------------
  //  SKY DECK (elevated viewing platform above the stands)
  // ---------------------------------------------------------------------------
  const D = DECK;
  for (const x of [D.x1, D.x2]) for (const z of [D.z1, D.z2]) B(x, 1, z, x, D.dy - 1, z, "minecraft:quartz_pillar");
  for (const x of [-6, 6]) B(x, 6, D.z1, x, D.dy - 1, D.z1, "minecraft:quartz_pillar");
  B(D.x1, D.dy, D.z1, D.x2, D.dy, D.z2, "minecraft:smooth_quartz");
  B(D.x1 + 1, D.dy, D.z1 + 1, D.x2 - 1, D.dy, D.z2 - 1, "minecraft:polished_deepslate");
  for (let x = D.x1 + 3; x <= D.x2 - 3; x += 4) S(x, D.dy, D.z2 - 1, "minecraft:sea_lantern");
  // Rail: 1 glass + barrier above (can't be jumped).
  W(D.x1, D.dy + 1, D.z1, D.x2, D.dy + 1, D.z2, "minecraft:glass");
  W(D.x1, D.dy + 2, D.z1, D.x2, D.dy + 3, D.z2, BARRIER);
  // Opening to the parkour bridge (east) and the lift pad (west).
  B(D.x2, D.dy + 1, 61, D.x2, D.dy + 3, 63, AIR);
  // Bridge to the Hard parkour finish.
  B(D.x2 + 1, D.dy, 61, 21, D.dy, 63, "minecraft:smooth_quartz");
  for (const z of [60, 64]) {
    B(D.x2 + 1, D.dy, z, 21, D.dy, z, "minecraft:smooth_quartz");
    B(D.x2 + 1, D.dy + 1, z, 21, D.dy + 1, z, "minecraft:glass");
    B(D.x2 + 1, D.dy + 2, z, 21, D.dy + 3, z, BARRIER);
  }
  // Lanterns on the deck corners.
  for (const x of [D.x1 + 1, D.x2 - 1]) for (const z of [D.z1 + 1, D.z2 - 1]) S(x, D.dy + 1, z, "minecraft:lantern");

  // ---------------------------------------------------------------------------
  //  WATER CLUTCH TOWERS (+ the training tower)
  // ---------------------------------------------------------------------------
  const tower = (t) => {
    const { cx, cz } = t;
    // Plinth ring + pads.
    B(cx - 7, 0, cz - 7, cx + 7, 0, cz + 7, "minecraft:polished_blackstone");
    B(cx - 6, 0, cz - 6, cx + 6, 0, cz + 6, t.accent);
    // Glass shell + inner walls, quartz frame on every wall line.
    W(cx - 6, 1, cz - 6, cx + 6, TOWER_ROOF - 1, cz + 6, "minecraft:glass");
    B(cx, 1, cz - 6, cx, TOWER_ROOF - 1, cz + 6, "minecraft:glass");
    B(cx - 6, 1, cz, cx + 6, TOWER_ROOF - 1, cz, "minecraft:glass");
    for (const fx of [cx - 6, cx, cx + 6]) for (const fz of [cz - 6, cz, cz + 6]) B(fx, 1, fz, fx, TOWER_ROOF - 1, fz, "minecraft:quartz_pillar");
    // Height rings every 8 blocks (a visual scale for spectators and trainees).
    for (let h = 8; h <= MAX_DROP; h += 8) {
      for (const fz of [cz - 6, cz + 6]) B(cx - 6, h, fz, cx + 6, h, fz, "minecraft:light_blue_stained_glass");
      for (const fx of [cx - 6, cx + 6]) B(fx, h, cz - 6, fx, h, cz + 6, "minecraft:light_blue_stained_glass");
      for (const fx of [cx - 6, cx, cx + 6]) for (const fz of [cz - 6, cz, cz + 6]) S(fx, h, fz, "minecraft:sea_lantern");
    }
    // Roof (solid, with a light ring).
    B(cx - 6, TOWER_ROOF, cz - 6, cx + 6, TOWER_ROOF, cz + 6, "minecraft:smooth_quartz");
    for (const fx of [cx - 6, cx, cx + 6]) for (const fz of [cz - 6, cz, cz + 6]) S(fx, TOWER_ROOF + 1, fz, "minecraft:end_rod");
    // Lanes: pad + empty shaft (+ competitive start platform).
    for (const l of towerLanes(t)) {
      B(l.min.x, 0, l.min.z, l.max.x, 0, l.max.z, t.pad);
      S(l.mx, 0, l.mz, "minecraft:sea_lantern");
      B(l.min.x, 1, l.min.z, l.max.x, TOWER_ROOF - 1, l.max.z, AIR);
      if (t.kind === "match") B(l.min.x, MAX_DROP, l.min.z, l.max.x, MAX_DROP, l.max.z, PLATFORM_BLOCK);
    }
  };
  for (const t of ALL_TOWERS) tower(t);
  // Booth between the competitive towers (rules + live board backdrop).
  B(-3, 1, 77, 3, 11, 77, "minecraft:prismarine_bricks");
  B(-2, 2, 77, 2, 10, 77, "minecraft:black_concrete");
  B(-3, 12, 77, 3, 12, 77, "minecraft:sea_lantern");
  B(-4, 0, 72, 4, 0, 76, "minecraft:smooth_quartz");
  p.ring(c.x, c.z + 72, y, y, 2, 2, "minecraft:light_blue_concrete");
  for (const x of [-20, -2, 2, 20]) lampPost(x, 75, "minecraft:sea_lantern");

  // ---------------------------------------------------------------------------
  //  WEST: COSMETIC SHOWCASE pavilion (+ the hidden library behind it)
  // ---------------------------------------------------------------------------
  // Back wall (bookshelves) at x -44; a 1-wide secret passage between it and
  // the annex wall (x -45), roofed, entered from the training-area side.
  B(-44, 1, 58, -44, 5, 73, "minecraft:bookshelf");
  B(-44, 6, 58, -44, 6, 73, "minecraft:dark_oak_planks");
  B(-45, 1, 58, -45, 3, 73, AIR);
  B(-45, 4, 58, -45, 6, 73, "minecraft:dark_oak_planks");
  B(-45, 0, 58, -45, 0, 73, "minecraft:spruce_planks");
  S(-46, 2, 58, "minecraft:sea_lantern"); // the nook's light (in the outer wall)
  S(-46, 2, 66, "minecraft:soul_lantern");
  B(-45, 1, 57, -44, 6, 57, "minecraft:bookshelf"); // the passage is a dead end at the north
  // Pavilion pillars + pergola roof.
  for (const x of [-43, -26]) for (const z of [59, 72]) B(x, 1, z, x, 6, z, "minecraft:quartz_pillar");
  for (let x = -43; x <= -26; x++) if ((x & 1) === 0) B(x, 7, 59, x, 7, 72, "minecraft:dark_oak_planks");
  B(-43, 7, 59, -26, 7, 59, "minecraft:dark_oak_planks");
  B(-43, 7, 72, -26, 7, 72, "minecraft:dark_oak_planks");
  // Companion pedestal (the showcase companion floats above it).
  B(-38, 1, 63, -36, 1, 65, "minecraft:polished_blackstone_bricks");
  S(-37, 2, 64, "minecraft:gold_block");
  p.ring(c.x - 37, c.z + 64, y, y, 3, 3, "minecraft:amethyst_block");
  // Flash pedestals.
  const pedColors = ["light_blue", "red", "purple", "black", "white", "orange", "magenta", "lime"];
  FLASH_PEDESTALS.forEach((f, i) => {
    S(f.x, 1, f.z, "minecraft:polished_blackstone_bricks");
    S(f.x, 2, f.z, `minecraft:${pedColors[i]}_concrete`);
  });
  for (const z of [62, 69]) lampPost(-33, z, "minecraft:soul_lantern");

  // ---------------------------------------------------------------------------
  //  TRAINING area details
  // ---------------------------------------------------------------------------
  p.ring(c.x - 35, c.z + 71, y, y, 2, 2, "minecraft:lime_concrete");
  for (const x of [-43, -27]) lampPost(x, 74, "minecraft:sea_lantern");

  // ---------------------------------------------------------------------------
  //  EAST: PARKOUR garden (3 routes)
  // ---------------------------------------------------------------------------
  for (const route of PARKOUR_ROUTES) {
    const s = route.start;
    B(s.x1, 0, s.z1, s.x2, 0, s.z2, route.block);
    for (const st of route.steps) {
      const w = st.w ?? 1;
      B(st.x, st.dy, st.z, st.x + w - 1, st.dy, st.z + w - 1, route.block);
    }
    const f = route.finish;
    B(f.x1, f.dy, f.z1, f.x2, f.dy, f.z2, "minecraft:gold_block");
    S(Math.floor((f.x1 + f.x2) / 2), f.dy, Math.floor((f.z1 + f.z2) / 2), "minecraft:sea_lantern");
    // Supports under the finish (columns at the corners).
    for (const fx of [f.x1, f.x2]) for (const fz of [f.z1, f.z2]) if (f.dy > 1) B(fx, 1, fz, fx, f.dy - 1, fz, "minecraft:quartz_pillar");
  }
  // Checkpoint markers: a light under each checkpoint platform.
  for (const route of PARKOUR_ROUTES) {
    for (const i of routeCheckpoints(route)) {
      const st = route.steps[i];
      if (st.dy > 1) S(st.x, st.dy - 1, st.z, "minecraft:sea_lantern");
    }
  }
  // Secret hops to the Crow's Nest (dark blocks that look like decoration).
  for (const st of NEST_STEPS) S(st.x, st.dy, st.z, "minecraft:polished_blackstone");
  B(NEST.x1, NEST.dy, NEST.z1, NEST.x2, NEST.dy, NEST.z2, "minecraft:spruce_planks");
  S(NEST.x1, NEST.dy + 1, NEST.z1, "minecraft:flower_pot");
  // A few trees + lamps along the walkway (kept clear of every route).
  const pkTree = (x, z) => {
    B(x - 1, 4, z - 1, x + 1, 5, z + 1, persistent("minecraft:azalea_leaves_flowered"));
    S(x, 6, z, persistent("minecraft:azalea_leaves"));
    B(x, 1, z, x, 4, z, "minecraft:oak_log");
  };
  pkTree(44, 100);
  pkTree(44, 107);
  pkTree(38, 106);
  for (const z of [62, 74, 86, 98, 108]) lampPost(32, z, "minecraft:lantern");

  // ---------------------------------------------------------------------------
  //  SOUTH garden + SW vault garden (+ the secret vault below it)
  // ---------------------------------------------------------------------------
  const tree = (x, z) => {
    B(x - 2, 5, z - 2, x + 2, 6, z + 2, persistent("minecraft:cherry_leaves"));
    B(x - 1, 7, z - 1, x + 1, 7, z + 1, persistent("minecraft:cherry_leaves"));
    B(x, 1, z, x, 6, z, "minecraft:cherry_log");
  };
  const trunks = [
    [-15, 94],
    [15, 94],
    [-12, 106],
    [12, 106],
    [-30, 106],
    [6, 103],
  ];
  for (const [x, z] of trunks) tree(x, z);
  for (let i = 0; i < 40; i++) {
    const x = -44 + Math.floor(r() * 66);
    const z = 91 + Math.floor(r() * 19);
    if (trunks.some(([tx, tz]) => Math.abs(tx - x) <= 1 && Math.abs(tz - z) <= 1)) continue;
    if (Math.abs(x) <= 1 || (z >= 98 && z <= 100)) continue; // paths
    if (x >= -43 && x <= -37 && z >= 96 && z <= 106) continue; // vault garden boardwalk
    const v = r();
    S(x, 1, z, v < 0.35 ? "minecraft:poppy" : v < 0.7 ? "minecraft:cornflower" : v < 0.9 ? "minecraft:dandelion" : persistent("minecraft:azalea_leaves_flowered"));
  }
  for (const x of [-20, -8, 8, 20]) lampPost(x, 97);
  for (const x of [-8, 8]) lampPost(x, 109);
  // Benches (slabs) facing the towers.
  for (const x of [-6, 6]) B(x - 1, 1, 92, x + 1, 1, 92, "minecraft:spruce_slab");
  // Vault garden: a spruce boardwalk with an (upside-down) trapdoor in it.
  B(-43, 0, 96, -37, 0, 98, "minecraft:spruce_planks");
  B(-41, 0, 99, -39, 0, 101, "minecraft:spruce_planks");
  // Foundation under the vault goes deeper; then the room is carved out.
  B(-44, -6, 98, -36, -1, 106, "minecraft:deepslate_bricks");
  B(-43, -4, 99, -37, -1, 105, AIR);
  B(-43, -5, 99, -37, -5, 105, "minecraft:polished_blackstone_bricks");
  S(-40, 0, 100, { id: "minecraft:spruce_trapdoor", states: { upside_down_bit: true, open_bit: false, direction: 0 } });
  // Vault treasures (plain blocks; nothing to take).
  B(-43, -4, 105, -37, -2, 105, "minecraft:bookshelf");
  S(-40, -4, 105, "minecraft:gold_block");
  S(-40, -3, 105, "minecraft:sea_lantern");
  S(-43, -4, 99, "minecraft:diamond_block");
  S(-37, -4, 99, "minecraft:emerald_block");
  S(-43, -3, 99, "minecraft:soul_lantern");
  S(-37, -3, 99, "minecraft:soul_lantern");
  S(-38, -5, 104, "minecraft:lodestone"); // lift back up (ANNEX_LIFTS.vaultOut)

  // ---------------------------------------------------------------------------
  //  Lift pads (lodestone + a ring of light)
  // ---------------------------------------------------------------------------
  for (const l of ANNEX_LIFTS) {
    if (l.id === "vaultOut") continue;
    S(l.pad.x, l.pad.dy, l.pad.z, "minecraft:lodestone");
  }
  for (const [x, z] of [[-19, 61], [-19, 63], [-17, 61], [-17, 63]]) S(x, 0, z, "minecraft:sea_lantern");
  return p;
}

/**
 * Lobby revision 4: the two gates in the lobby's south wall + short
 * corridors (inside the lobby's own clear zone, so a lobby rebuild keeps
 * them). The door row (z 50) is a barrier until the annex is built; the
 * runtime opens it (arenas.js syncAnnexDoors).
 * @param {(x1:number,dy1:number,z1:number,x2:number,dy2:number,z2:number,block:any)=>void} B relative box helper of the lobby plan
 */
export function lobbyGates(B) {
  for (const g of ANNEX_GATES) {
    // Opening in the wall (dy 1..4; the quartz lintel at dy 5 stays).
    B(g.x1, 1, CORRIDOR.z1, g.x2, 4, CORRIDOR.z1, AIR);
    // Corridor: floor, side walls, roof.
    B(g.x1 - 1, -3, CORRIDOR.z1 + 1, g.x2 + 1, -1, CORRIDOR.z2, "minecraft:deepslate_bricks");
    B(g.x1, 0, CORRIDOR.z1, g.x2, 0, CORRIDOR.z2, "minecraft:quartz_bricks");
    B(g.x1 + 2, 0, CORRIDOR.z1, g.x1 + 2, 0, CORRIDOR.z2, "minecraft:sea_lantern");
    for (const x of [g.x1 - 1, g.x2 + 1]) B(x, 0, CORRIDOR.z1 + 1, x, 5, CORRIDOR.z2, "minecraft:polished_blackstone_bricks");
    B(g.x1 - 1, 5, CORRIDOR.z1 + 1, g.x2 + 1, 5, CORRIDOR.z2, "minecraft:chiseled_quartz_block");
    B(g.x1, 1, CORRIDOR.z1 + 1, g.x2, 4, CORRIDOR.z2, AIR);
    // Door row: closed until the annex exists.
    B(g.x1, CORRIDOR.dy1, CORRIDOR.doorZ, g.x2, CORRIDOR.dy2, CORRIDOR.doorZ, BARRIER);
    // Light-blue accents on the lobby side.
    for (const x of [g.x1 - 1, g.x2 + 1]) B(x, 1, CORRIDOR.z1 - 1, x, 4, CORRIDOR.z1 - 1, "minecraft:prismarine_bricks");
  }
}

/** Lobby rev 3 -> 4 in-place patch boxes (relative): exactly the gate / corridor areas. */
export const LOBBY_V4_PATCH_BOXES = ANNEX_GATES.map((g) => ({ a: [g.x1 - 1, -3, CORRIDOR.z1 - 1], b: [g.x2 + 1, 5, CORRIDOR.z2] }));
