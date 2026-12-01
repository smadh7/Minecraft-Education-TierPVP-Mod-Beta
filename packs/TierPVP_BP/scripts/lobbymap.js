// =============================================================================
//  Spawn lobby V2 — "network hub" layout (pure Plan DSL, unit tested in Node).
//
//            N  Leaderboard Hall (Top Elo / Kills / Playtime + podium)
//        ┌──────────────────────────────┐
//   Rules│ NW               │        NE │Rank info (tier ladder pillars)
//        │      gate                    │
//  DUELS │W  gate ─  PLAZA  ─ gate     E│ FREE FOR ALL
//        │      (beacon + fountain)     │
//        │ SW garden   gate   SE garden │
//        └──────────────────────────────┘
//            S  Practice (boss statue, AI opponents)
//
//  Everything is plain vanilla blocks placed with fillBlocks (no structures,
//  no custom blocks). Interactive parts (NPCs, holograms) are entities whose
//  positions are exported below and spawned by lobby.js.
// =============================================================================
import { Plan } from "./builder.js";
import { blueprintRegion } from "./blueprint.js";
import { rng } from "./util.js";
import { lobbyGates, LOBBY_V4_PATCH_BOXES } from "./annexmap.js";

const AIR = "minecraft:air";
const BARRIER = "minecraft:barrier";
const persistent = (id) => ({ id, states: { persistent_bit: true } });

export const LOBBY2_R = 46;

/**
 * Hologram anchors (relative to the lobby centre; y relative to the floor).
 *
 * A hologram's text grows UPWARDS from its anchor (each line ~0.28 blocks),
 * and name-tag text can't be made bigger by any stable API, so readability
 * comes from placement: V2.2 (lobby revision 3) puts every board's first
 * (lowest) line just above head height (~2.4-3 blocks) and in front of its
 * backdrop, so it can be read standing on the floor from a few blocks away
 * instead of craning up at 9-14 blocks. `lines` = max lines (tests check
 * that no board's top edge ends higher than ~7.5 blocks).
 * Podium names (#1-#3) are the podium mannequins' own name tags (below).
 */
export const LOBBY2_HOLOS = {
  welcome: { x: 0.5, y: 2.8, z: 7.5, lines: 4 },
  // Leaderboard hall (north): boards on the back wall, text 1.5 in front.
  topElo: { x: 0.5, y: 2.4, z: -40.5, lines: 14 },
  topKills: { x: -14.5, y: 2.6, z: -40.5, lines: 12 },
  topPlaytime: { x: 15.5, y: 2.6, z: -40.5, lines: 12 },
  // Gates: hang under the arch lintel instead of on top of the arch.
  gateN: { x: 0.5, y: 6.1, z: -19.5, lines: 2 },
  gateE: { x: 20.5, y: 6.1, z: 0.5, lines: 2 },
  gateW: { x: -19.5, y: 6.1, z: 0.5, lines: 2 },
  gateS: { x: 0.5, y: 6.1, z: 20.5, lines: 2 },
  // FFA wing (east)
  ffaInfo: { x: 42.0, y: 3.6, z: 0.5, lines: 9 },
  ffaMap_colosseum: { x: 38.5, y: 3.6, z: -8.5, lines: 2 },
  ffaMap_forest: { x: 38.5, y: 3.6, z: 0.5, lines: 2 },
  ffaMap_citadel: { x: 38.5, y: 3.6, z: 9.5, lines: 2 },
  // V2.8 maps: a second row of counters above the first (holograms only, no blocks change)
  ffaMap_sift: { x: 38.5, y: 4.9, z: -8.5, lines: 2 },
  ffaMap_ocean: { x: 38.5, y: 4.9, z: 0.5, lines: 2 },
  ffaMap_end: { x: 38.5, y: 4.9, z: 9.5, lines: 2 },
  // V2.9.1: the new THE SIFT gets a third row, centred above the others
  ffaMap_thesift: { x: 38.5, y: 6.2, z: 0.5, lines: 2 },
  // Duels wing (west)
  duelInfo: { x: -38.5, y: 3.8, z: 0.5, lines: 4 },
  kitsA: { x: -41.5, y: 2.6, z: -8.5, lines: 13 },
  kitsB: { x: -41.5, y: 2.6, z: 9.5, lines: 13 },
  // Practice wing (south)
  practiceInfo: { x: 0.5, y: 3.4, z: 36.5, lines: 7 },
  practiceTop: { x: -12.5, y: 2.4, z: 35.0, lines: 10 },
  practiceDiff: { x: 13.5, y: 2.4, z: 35.0, lines: 7 },
  // Corners
  tiers: { x: 35.5, y: 2.4, z: -31.5, lines: 14 },
  rules: { x: -31.5, y: 2.6, z: -41.5, lines: 10 },
  // V2.8 corners (entities + holograms only - the built lobby is not touched)
  brainrot: { x: -36.5, y: 4.2, z: 30.5, lines: 4 },
  duo: { x: 38.0, y: 4.4, z: 30.5, lines: 4 },
  vows: { x: -31.5, y: 3.9, z: -35.5, lines: 2 },
  // 2.9 Ice Boat Racing (an entity + hologram next to the spawn, no rebuild)
  iceboat: { x: -4.5, y: 4.3, z: 11.5, lines: 4 }, // V2.9.1: one record line per difficulty
};

/**
 * Top-3 podium mannequins (V2.2). Decorative lobby NPC entities (the same
 * stable custom entity as the menu NPCs) standing on the podium blocks.
 * Name, skin (Steve / Alex, picked from the player's name so it stays the
 * same for that player) and position follow the live Top Elo leaderboard.
 * Each place wears its own armour so they are easy to tell apart.
 */
export const LOBBY2_PODIUMS = [
  { rank: 1, x: 0.5, y: 4, z: -30.5, head: "§6§l#1", particle: "totem_particle", gear: { "slot.weapon.mainhand": "netherite_sword", "slot.armor.head": "golden_helmet", "slot.armor.chest": "golden_chestplate", "slot.armor.legs": "golden_leggings", "slot.armor.feet": "golden_boots" } },
  { rank: 2, x: -4.5, y: 3, z: -30.5, head: "§f§l#2", particle: "endrod", gear: { "slot.weapon.mainhand": "diamond_sword", "slot.armor.head": "iron_helmet", "slot.armor.chest": "iron_chestplate", "slot.armor.legs": "iron_leggings", "slot.armor.feet": "iron_boots" } },
  { rank: 3, x: 5.5, y: 2, z: -30.5, head: "§c§l#3", particle: "basic_flame_particle", gear: { "slot.weapon.mainhand": "iron_sword", "slot.armor.head": "copper_helmet", "slot.armor.chest": "copper_chestplate", "slot.armor.legs": "copper_leggings", "slot.armor.feet": "copper_boots" } },
];

/** Steve (0) or Alex (1) for a leaderboard name: "random" but stable per player. */
export function podiumSkin(name) {
  let h = 0;
  for (const ch of String(name ?? "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 2;
}

/**
 * Interactive NPCs. `action` is what clicking them opens (see ui.js).
 * `variant`: 0 Steve, 1 Alex, 2 Zombie, 3 Husk. `gear` is put on via /replaceitem.
 */
export const LOBBY2_NPCS = [
  { id: "ffa", name: "§c§lFREE FOR ALL\n§r§7Click to play", action: "ffa", x: 31.5, y: 1, z: 0.5, variant: 0, gear: { "slot.weapon.mainhand": "diamond_axe", "slot.armor.chest": "diamond_chestplate" } },
  { id: "duels", name: "§b§lDUELS\n§r§7Click to play", action: "duels", x: -30.5, y: 1, z: 0.5, variant: 1, gear: { "slot.weapon.mainhand": "diamond_sword", "slot.armor.chest": "iron_chestplate" } },
  {
    id: "practice",
    name: "§d§lPRACTICE §r§7vs AI\n§7Click to train",
    action: "practice",
    x: 0.5,
    y: 1,
    z: 30.5,
    variant: 2,
    gear: { "slot.weapon.mainhand": "netherite_sword", "slot.armor.head": "netherite_helmet", "slot.armor.chest": "netherite_chestplate", "slot.armor.legs": "netherite_leggings", "slot.armor.feet": "netherite_boots" },
  },
  { id: "stats", name: "§6§lSTATS\n§r§7Your profile", action: "profile", x: -9.5, y: 1, z: -30.5, variant: 1, gear: { "slot.weapon.mainhand": "nether_star" } },
  { id: "guide", name: "§e§lGUIDE\n§r§7Help & settings", action: "help", x: 5.5, y: 1, z: 11.5, variant: 0, gear: { "slot.weapon.mainhand": "book" } },
  // V2.8: an entity only (no lobby rebuild) in the NW corner; V2.9.1: it stands inside the KING OF VOWS shrine (same spot).
  { id: "vows", name: "§6§lKING OF VOWS\n§r§7Binding Vows", action: "vows", x: -31.5, y: 1, z: -35.5, variant: 3, gear: { "slot.armor.head": "golden_helmet", "slot.weapon.mainhand": "golden_sword", "slot.armor.chest": "golden_chestplate" } },
  // 2.9: Ice Boat Racing - an entity only (no lobby rebuild), mirrors the GUIDE across the spawn.
  { id: "iceboat", name: "§b§lICE BOAT RACING\n§r§7Click to race", action: "iceboat", x: -4.5, y: 1, z: 11.5, variant: 1, gear: { "slot.armor.head": "leather_helmet", "slot.weapon.mainhand": "oak_boat", "slot.armor.chest": "leather_chestplate" } },
];

/**
 * V2.9.1: the KING OF VOWS area (relative box, y relative to the floor):
 * the lobby revision 4 -> 5 patch re-places exactly this box, nothing else.
 */
export const SHRINE_BOX = { a: [-39, 0, -41], b: [-24, 14, -24] };
/** The NPC's cell (feet) - kept clear, the NPC itself is unchanged. */
export const SHRINE_NPC_CELL = { x: -32, y: 1, z: -36 };

/**
 * V2.9.1 KING OF VOWS shrine. A dark, blood-red shrine in the look of a
 * "malevolent shrine" (dark timber hall on a mound of bones, tiered black
 * roof with up-turned eaves and bone horns, a fanged "mouth" entrance, a red
 * gate and a Binding Vows circle in front). Original vanilla-block build: no
 * copyrighted assets. Built around the existing NPC spot (-31.5, 1, -35.5),
 * which stays open; the rules board behind keeps a 2-wide walkway in front.
 * @param {(x1:number,y1:number,z1:number,x2:number,y2:number,z2:number,b:any)=>void} B
 * @param {(x:number,y:number,z:number,b:any)=>void} S
 */
function kingOfVowsShrine(B, S) {
  const RED = "minecraft:red_nether_brick";
  const DARK = "minecraft:dark_oak_planks";
  const BONE = "minecraft:bone_block";
  // Court: black stone with a red border; a red path from the gate to the mouth.
  B(-39, 0, -40, -24, 0, -24, "minecraft:polished_blackstone");
  B(-39, 0, -40, -24, 0, -40, RED);
  B(-39, 0, -40, -39, 0, -24, RED);
  B(-33, 0, -32, -31, 0, -24, RED);
  // The big platform under the hall (dark timber, black trim).
  B(-37, 0, -40, -27, 0, -32, "minecraft:polished_blackstone_bricks");
  B(-36, 0, -39, -28, 0, -33, DARK);
  // Bone mounds on both flanks (the shrine sits on bones).
  for (let z = -39; z <= -30; z++) {
    const h = 1 + ((z * 7) & 1);
    B(-38, 1, z, -38, h, z, z % 3 === 0 ? "minecraft:calcite" : BONE);
    if (z <= -34) B(-26, 1, z, -26, 1 + ((z * 5) & 1), z, z % 3 === 0 ? "minecraft:calcite" : BONE);
  }
  B(-39, 1, -39, -39, 1, -31, BONE);
  // Hall: red pillars, dark walls behind, low side walls (the NPC stays visible).
  for (const x of [-36, -32, -28])
    for (const z of [-39, -33]) if (!(x === -32 && z === -33)) B(x, 1, z, x, 5, z, "minecraft:crimson_hyphae");
  for (const x of [-36, -28]) B(x, 1, -36, x, 5, -36, "minecraft:crimson_hyphae");
  B(-35, 1, -39, -29, 5, -39, DARK);
  B(-34, 2, -39, -30, 4, -39, "minecraft:red_stained_glass");
  for (const x of [-36, -28]) {
    B(x, 1, -38, x, 2, -37, DARK);
    B(x, 1, -35, x, 2, -34, DARK);
  }
  // Fanged mouth: upper teeth hang from the front beam, two lower fangs at the sides.
  for (const x of [-35, -33, -31, -29]) S(x, 5, -33, BONE);
  S(-35, 1, -33, BONE);
  S(-29, 1, -33, BONE);
  // Beams + tiered black roof with up-turned red eaves and bone horns.
  B(-37, 6, -40, -27, 6, -32, RED);
  B(-36, 6, -39, -28, 6, -33, DARK);
  for (const [x, z] of [[-35, -38], [-29, -38], [-35, -34], [-29, -34]]) S(x, 6, z, "minecraft:shroomlight");
  B(-38, 7, -41, -26, 7, -31, "minecraft:blackstone");
  for (const [x, z] of [[-38, -41], [-26, -41], [-38, -31], [-26, -31]]) S(x, 8, z, RED);
  B(-37, 8, -40, -27, 8, -32, "minecraft:polished_blackstone_bricks");
  B(-35, 9, -38, -29, 9, -34, "minecraft:blackstone");
  for (const [x, z] of [[-35, -38], [-29, -38], [-35, -34], [-29, -34]]) S(x, 10, z, RED);
  B(-34, 10, -36, -30, 10, -36, RED);
  S(-32, 11, -36, "minecraft:chiseled_polished_blackstone");
  for (const sx of [-1, 1]) {
    S(-32 + sx * 3, 11, -36, BONE);
    S(-32 + sx * 4, 12, -36, BONE);
    S(-32 + sx * 4, 13, -36, BONE);
  }
  // The red gate at the court entrance (pillars, black top beam, red tie beam).
  for (const x of [-35, -29]) B(x, 1, -26, x, 6, -26, "minecraft:red_concrete");
  B(-37, 7, -26, -27, 7, -26, "minecraft:blackstone");
  S(-37, 8, -26, RED);
  S(-27, 8, -26, RED);
  B(-34, 5, -26, -30, 5, -26, RED);
  // Binding Vows circle in front of the shrine: a red ring, a black seal and four vow stones.
  B(-35, 0, -31, -29, 0, -28, "minecraft:red_concrete");
  B(-34, 0, -30, -30, 0, -29, "minecraft:black_concrete");
  S(-32, 0, -30, "minecraft:crying_obsidian");
  S(-32, 0, -29, "minecraft:crying_obsidian");
  for (const [x, z] of [[-37, -31], [-27, -31], [-37, -28], [-27, -28]]) {
    B(x, 1, z, x, 1, z, "minecraft:crying_obsidian");
    S(x, 2, z, "minecraft:shroomlight");
  }
  // Dark lamp posts with a red glow.
  for (const [x, z] of [[-38, -25], [-25, -25], [-25, -39]]) {
    B(x, 1, z, x, 2, z, "minecraft:polished_blackstone_wall");
    S(x, 3, z, "minecraft:shroomlight");
    S(x, 4, z, "minecraft:red_stained_glass");
  }
}

/** Where players appear (relative). Also used by tests. */
export const LOBBY2_SPAWN = { x: 0.5, y: 1, z: 11.5 };

/** Tier ladder pillar colours, rank 1 (LT5) -> rank 10 (HT1). Decorative only: V2.8 left the
 *  built lobby unchanged (no rebuild), so GT2 / GT1 are on the hologram, not as pillars. */
const LADDER = ["white", "yellow", "green", "lime", "cyan", "light_blue", "purple", "magenta", "orange", "red"];

/**
 * @param {{x:number,y:number,z:number}} c lobby centre (floor level = c.y)
 * @returns {Plan}
 */
export function buildLobbyV2(c) {
  const p = new Plan();
  const R = LOBBY2_R;
  const y = c.y;
  const r = rng(2026);
  // Relative helpers (dy is relative to the floor).
  const B = (x1, dy1, z1, x2, dy2, z2, block) => p.box(c.x + x1, y + dy1, c.z + z1, c.x + x2, y + dy2, c.z + z2, block);
  const S = (x, dy, z, block) => p.set(c.x + x, y + dy, c.z + z, block);
  const W = (x1, dy1, z1, x2, dy2, z2, block) => p.walls(c.x + x1, y + dy1, c.z + z1, c.x + x2, y + dy2, c.z + z2, block);
  const disc = (dy1, dy2, rad, block, ox = 0, oz = 0) => p.disc(c.x + ox, c.z + oz, y + dy1, y + dy2, rad, block);
  const ring = (dy1, dy2, rIn, rOut, block) => p.ring(c.x, c.z, y + dy1, y + dy2, rIn, rOut, block);
  const lampPost = (x, z, top = "minecraft:lantern") => {
    B(x, 1, z, x, 2, z, "minecraft:polished_blackstone_wall");
    S(x, 3, z, top);
  };

  // ---------------------------------------------------------------------------
  //  Clear + foundation
  // ---------------------------------------------------------------------------
  B(-R - 4, -6, -R - 4, R + 4, 30, R + 4, AIR);
  B(-R, -3, -R, R, -1, R, "minecraft:deepslate_bricks");
  p.grid(c.x - R, c.z - R, c.x + R, c.z + R, y, y, (x, z) => ((Math.floor((x - c.x) / 4) + Math.floor((z - c.z) / 4)) & 1 ? "minecraft:deepslate_tiles" : "minecraft:polished_deepslate"));

  // Avenues (7 wide) with dark trim, N/S and E/W.
  B(-4, 0, -R, 4, 0, R, "minecraft:polished_blackstone");
  B(-R, 0, -4, R, 0, 4, "minecraft:polished_blackstone");
  B(-3, 0, -R, 3, 0, R, "minecraft:smooth_quartz");
  B(-R, 0, -3, R, 0, 3, "minecraft:smooth_quartz");
  // Glowing inlays along the avenues.
  for (let d = 16; d <= R - 4; d += 6) {
    for (const [x, z] of [[0, d], [0, -d], [d, 0], [-d, 0]]) S(x, 0, z, "minecraft:sea_lantern");
  }

  // ---------------------------------------------------------------------------
  //  Central plaza: beacon monument + fountain ring
  // ---------------------------------------------------------------------------
  disc(0, 0, 14, "minecraft:polished_blackstone_bricks");
  ring(0, 0, 13, 14, "minecraft:chiseled_quartz_block");
  ring(0, 0, 9, 9, "minecraft:quartz_bricks");
  disc(0, 0, 5, "minecraft:quartz_bricks");
  // Fountain: flush water channel lit from below.
  ring(-1, -1, 6, 7, "minecraft:sea_lantern");
  ring(0, 0, 6, 7, "minecraft:water");
  // Monument base + beacon (needs a 3x3 iron base and open sky above).
  B(-2, 1, -2, 2, 1, 2, "minecraft:polished_blackstone_bricks");
  B(-1, 1, -1, 1, 1, 1, "minecraft:iron_block");
  S(0, 2, 0, "minecraft:beacon");
  S(0, 3, 0, "minecraft:light_blue_stained_glass");
  for (const [sx, sz] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
    B(sx, 2, sz, sx, 5, sz, "minecraft:quartz_pillar");
    S(sx, 6, sz, "minecraft:sea_lantern");
    S(sx, 7, sz, "minecraft:end_rod");
  }
  // Ring of lamp posts around the plaza.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    lampPost(Math.round(Math.cos(a) * 11.5), Math.round(Math.sin(a) * 11.5));
  }

  // ---------------------------------------------------------------------------
  //  Gates (arches) on each avenue at distance 20
  // ---------------------------------------------------------------------------
  const gate = (axis, sign, main, accent) => {
    // axis "z": avenue runs N/S, arch spans x. axis "x": spans z.
    const d = 20 * sign;
    const at = (u, dy, v, block) => (axis === "z" ? S(u, dy, d + v, block) : S(d + v, dy, u, block));
    const box = (u1, dy1, u2, dy2, block) => (axis === "z" ? B(u1, dy1, d, u2, dy2, d, block) : B(d, dy1, u1, d, dy2, u2, block));
    box(-6, 1, -5, 8, main);
    box(5, 1, 6, 8, main);
    box(-6, 8, 6, 9, main);
    box(-4, 9, 4, 9, accent);
    at(-5, 9, 0, "minecraft:sea_lantern");
    at(5, 9, 0, "minecraft:sea_lantern");
    at(0, 10, 0, accent);
    at(-6, 1, 0, accent);
    at(6, 1, 0, accent);
    for (const u of [-5, 5]) at(u, 7, 0, "minecraft:glowstone");
  };
  gate("z", -1, "minecraft:polished_blackstone_bricks", "minecraft:gold_block"); // N leaderboards
  gate("x", 1, "minecraft:red_nether_brick", "minecraft:crimson_planks"); // E FFA
  gate("x", -1, "minecraft:dark_prismarine", "minecraft:prismarine_bricks"); // W Duels
  gate("z", 1, "minecraft:purpur_block", "minecraft:amethyst_block"); // S Practice

  // ---------------------------------------------------------------------------
  //  NORTH: Leaderboard Hall
  // ---------------------------------------------------------------------------
  B(-22, 0, -44, 22, 0, -24, "minecraft:polished_blackstone_bricks");
  B(-3, 0, -44, 3, 0, -24, "minecraft:smooth_quartz");
  // Back wall with three boards.
  B(-23, 1, -43, 23, 14, -43, "minecraft:polished_blackstone_bricks");
  B(-23, 14, -43, 23, 14, -43, "minecraft:gold_block");
  for (let x = -23; x <= 23; x += 2) S(x, 15, -43, "minecraft:polished_blackstone_bricks");
  const board = (x1, x2, top, frame) => {
    B(x1 - 1, 2, -42, x2 + 1, top + 1, -42, frame);
    B(x1, 3, -42, x2, top, -42, "minecraft:black_concrete");
  };
  // V2.2: backdrops end at ~8 so the text (2.4-6.5) sits in their middle.
  board(-6, 6, 8, "minecraft:gold_block"); // Top Elo
  board(-20, -9, 8, "minecraft:diamond_block"); // Top Kills
  board(10, 21, 8, "minecraft:emerald_block"); // Most Playtime
  // Podium #2 #1 #3 (mannequins stand on top, see LOBBY2_PODIUMS).
  B(-1, 1, -32, 1, 3, -30, "minecraft:gold_block");
  B(-6, 1, -32, -4, 2, -30, "minecraft:iron_block");
  B(4, 1, -32, 6, 1, -30, "minecraft:waxed_copper");
  S(0, 1, -29, "minecraft:polished_blackstone_bricks");
  // Trim + light so the podium reads as a stage, not three blocks.
  B(-7, 0, -33, 7, 0, -29, "minecraft:polished_blackstone_bricks");
  B(-7, 0, -29, 7, 0, -29, "minecraft:chiseled_quartz_block");
  for (const x of [-7, 7]) {
    B(x, 1, -33, x, 2, -33, "minecraft:polished_blackstone_wall");
    S(x, 3, -33, "minecraft:lantern");
  }
  S(0, 0, -34, "minecraft:sea_lantern");
  S(-5, 0, -34, "minecraft:sea_lantern");
  S(5, 0, -34, "minecraft:sea_lantern");
  // Hall pillars with lights.
  for (const x of [-22, -12, 12, 22]) {
    B(x, 1, -40, x, 9, -40, "minecraft:quartz_pillar");
    S(x, 10, -40, "minecraft:sea_lantern");
    S(x, 11, -40, "minecraft:end_rod");
  }
  for (const x of [-16, -8, 8, 16]) lampPost(x, -26);

  // ---------------------------------------------------------------------------
  //  EAST: Free For All wing (crimson)
  // ---------------------------------------------------------------------------
  p.grid(c.x + 24, c.z - 14, c.x + 44, c.z + 14, y, y, (x, z) => ((x + z) & 1 ? "minecraft:red_nether_brick" : "minecraft:crimson_planks"));
  B(24, 0, -3, 44, 0, 3, "minecraft:polished_blackstone_bricks");
  B(44, 1, -12, 44, 12, 12, "minecraft:red_nether_brick");
  B(43, 2, -9, 43, 8, 9, "minecraft:polished_blackstone_bricks");
  B(43, 3, -8, 43, 7, 8, "minecraft:black_concrete");
  // Map pedestals (one per FFA map).
  const pedestal = (x, z, base, top) => {
    B(x - 1, 1, z - 1, x + 1, 1, z + 1, base);
    S(x, 2, z, top);
  };
  pedestal(38, -9, "minecraft:smooth_sandstone", "minecraft:gold_block");
  pedestal(38, 0, "minecraft:moss_block", persistent("minecraft:azalea_leaves_flowered"));
  pedestal(38, 9, "minecraft:nether_brick", "minecraft:crying_obsidian");
  // NPC ring + lights.
  p.ring(c.x + 31, c.z, y, y, 2, 2, "minecraft:red_concrete");
  for (const z of [-12, 12]) for (const x of [27, 35, 41]) lampPost(x, z, "minecraft:shroomlight");

  // ---------------------------------------------------------------------------
  //  WEST: Duels wing (prismarine)
  // ---------------------------------------------------------------------------
  p.grid(c.x - 44, c.z - 14, c.x - 24, c.z + 14, y, y, (x, z) => ((x + z) & 1 ? "minecraft:prismarine_bricks" : "minecraft:warped_planks"));
  B(-44, 0, -3, -24, 0, 3, "minecraft:polished_blackstone_bricks");
  B(-44, 1, -16, -44, 12, 16, "minecraft:dark_prismarine");
  for (const [z1, z2] of [[-15, -2], [2, 15]]) {
    B(-43, 2, z1, -43, 8, z2, "minecraft:prismarine_bricks");
    B(-43, 3, z1 + 1, -43, 7, z2 - 1, "minecraft:black_concrete");
  }
  pedestal(-38, 0, "minecraft:dark_prismarine", "minecraft:sea_lantern");
  p.ring(c.x - 30, c.z, y, y, 2, 2, "minecraft:light_blue_concrete");
  for (const z of [-12, 12]) for (const x of [-27, -35, -41]) lampPost(x, z, "minecraft:sea_lantern");

  // ---------------------------------------------------------------------------
  //  SOUTH: Practice wing (purpur / netherite) with a giant boss statue
  // ---------------------------------------------------------------------------
  p.grid(c.x - 16, c.z + 24, c.x + 16, c.z + 44, y, y, (x, z) => ((x + z) & 1 ? "minecraft:purpur_block" : "minecraft:polished_blackstone_bricks"));
  B(-3, 0, 24, 3, 0, 44, "minecraft:smooth_quartz");
  p.ring(c.x, c.z + 30, y, y, 2, 2, "minecraft:purple_concrete");
  // Statue (3x scale humanoid, faces north towards the plaza).
  const SZ = 41;
  B(-3, 1, SZ - 1, -1, 6, SZ + 1, "minecraft:netherite_block"); // legs
  B(1, 1, SZ - 1, 3, 6, SZ + 1, "minecraft:netherite_block");
  B(-3, 7, SZ - 1, 3, 13, SZ + 1, "minecraft:netherite_block"); // body
  B(-3, 10, SZ - 2, 3, 10, SZ - 2, "minecraft:gold_block"); // belt / chest plate trim
  B(-6, 7, SZ - 1, -4, 13, SZ + 1, "minecraft:netherite_block"); // arms
  B(4, 7, SZ - 1, 6, 13, SZ + 1, "minecraft:netherite_block");
  B(-3, 14, SZ - 1, 3, 18, SZ + 2, "minecraft:blackstone"); // head
  B(-2, 16, SZ - 2, -1, 16, SZ - 2, "minecraft:crying_obsidian"); // eyes
  B(1, 16, SZ - 2, 2, 16, SZ - 2, "minecraft:crying_obsidian");
  B(5, 3, SZ - 3, 5, 6, SZ - 3, "minecraft:polished_blackstone_wall"); // sword grip
  B(5, 1, SZ - 3, 5, 2, SZ - 3, "minecraft:polished_blackstone_bricks");
  B(4, 7, SZ - 3, 6, 7, SZ - 3, "minecraft:gold_block"); // guard
  B(5, 8, SZ - 3, 5, 15, SZ - 3, "minecraft:diamond_block"); // blade
  for (const x of [-12, 12]) {
    B(x - 1, 1, 37, x + 1, 1, 39, "minecraft:polished_blackstone_bricks");
    B(x, 2, 38, x, 3, 38, "minecraft:crying_obsidian");
    S(x, 4, 38, "minecraft:soul_lantern");
  }
  for (const x of [-15, -8, 8, 15]) lampPost(x, 26, "minecraft:soul_lantern");

  // ---------------------------------------------------------------------------
  //  NE: rank info (tier ladder pillars)
  // ---------------------------------------------------------------------------
  B(24, 0, -44, 44, 0, -24, "minecraft:polished_tuff");
  LADDER.forEach((col, i) => {
    const x = 26 + i * 2;
    B(x, 1, -35, x + 1, 1 + i, -34, `minecraft:${col}_concrete`);
    B(x, 2 + i, -35, x + 1, 2 + i, -34, "minecraft:sea_lantern");
  });

  // ---------------------------------------------------------------------------
  //  NW: rules board + (V2.9.1, lobby revision 5) the KING OF VOWS shrine
  //  (replaces the reading-garden bookshelves; the rules board is unchanged)
  // ---------------------------------------------------------------------------
  B(-44, 0, -44, -24, 0, -24, "minecraft:polished_tuff");
  B(-38, 1, -44, -25, 8, -44, "minecraft:tuff_bricks");
  B(-37, 2, -43, -26, 7, -43, "minecraft:black_concrete");
  kingOfVowsShrine(B, S);

  // ---------------------------------------------------------------------------
  //  SE / SW gardens with cherry trees
  // ---------------------------------------------------------------------------
  /** @type {[number, number][]} */
  const trunks = [];
  const tree = (x, z) => {
    trunks.push([x, z]);
    B(x - 2, 5, z - 2, x + 2, 6, z + 2, persistent("minecraft:cherry_leaves"));
    B(x - 1, 7, z - 1, x + 1, 7, z + 1, persistent("minecraft:cherry_leaves"));
    B(x, 1, z, x, 6, z, "minecraft:cherry_log"); // trunk last, so it cuts through the leaves
  };
  for (const sx of [-1, 1]) {
    B(sx * 24, 0, 24, sx * 44, 0, 44, "minecraft:grass_block");
    B(sx * 26, 0, 26, sx * 42, 0, 26, "minecraft:moss_block");
    tree(sx * 30, 30);
    tree(sx * 39, 37);
    tree(sx * 33, 41);
    for (let i = 0; i < 18; i++) {
      const x = sx * (25 + Math.floor(r() * 18));
      const z = 25 + Math.floor(r() * 18);
      const v = r();
      if (trunks.some(([tx, tz]) => Math.abs(tx - x) <= 1 && Math.abs(tz - z) <= 1)) continue;
      S(x, 1, z, v < 0.4 ? "minecraft:poppy" : v < 0.8 ? "minecraft:dandelion" : persistent("minecraft:azalea_leaves_flowered"));
    }
    for (const z of [28, 36]) lampPost(sx * 25, z);
  }

  // ---------------------------------------------------------------------------
  //  Perimeter: battlement wall, corner towers, invisible barrier above
  // ---------------------------------------------------------------------------
  W(-R, 1, -R, R, 4, R, "minecraft:polished_blackstone_bricks");
  W(-R, 5, -R, R, 5, R, "minecraft:chiseled_quartz_block");
  for (let i = -R; i <= R; i += 2) {
    for (const [x, z] of [[i, -R], [i, R], [-R, i], [R, i]]) S(x, 6, z, "minecraft:polished_blackstone_bricks");
  }
  for (let i = -R + 3; i <= R - 3; i += 6) {
    for (const [x, z] of [[i, -R], [i, R], [-R, i], [R, i]]) S(x, 3, z, "minecraft:sea_lantern");
  }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const x = sx * (R - 3);
    const z = sz * (R - 3);
    B(x - 3, 1, z - 3, x + 3, 12, z + 3, "minecraft:polished_blackstone_bricks");
    B(x - 3, 13, z - 3, x + 3, 13, z + 3, "minecraft:chiseled_quartz_block");
    for (const [cx, cz] of [[-3, -3], [-3, 3], [3, -3], [3, 3], [0, -3], [0, 3], [-3, 0], [3, 0]]) S(x + cx, 14, z + cz, "minecraft:polished_blackstone_bricks");
    S(x, 14, z, "minecraft:sea_lantern");
    S(x, 15, z, "minecraft:end_rod");
    for (const dy of [4, 8]) {
      S(x - sx * 3, dy, z, "minecraft:glowstone");
      S(x, dy, z - sz * 3, "minecraft:glowstone");
    }
  }
  W(-R, 7, -R, R, 22, R, BARRIER);
  // V2.5 (lobby revision 4): gates + corridors to the annex in the south wall.
  lobbyGates(B);
  return p;
}

export function lobbyBoundsV2(c) {
  const r = LOBBY2_R + 4;
  return { min: { x: c.x - r, y: c.y - 6, z: c.z - r }, max: { x: c.x + r, y: c.y + 30, z: c.z + r } };
}

/**
 * V2.2 in-place lobby update (lobby revision 2 -> 3). Instead of clearing and
 * rebuilding the whole floating lobby (players standing in it could fall),
 * only the boxes that changed are re-placed, taken block for block from the
 * full revision-3 build plan: the leaderboard / FFA / kits / rules boards
 * and the podium stage. Floors stay solid the whole time.
 * Boxes are relative to the lobby centre (y relative to the floor).
 */
export const LOBBY_V3_PATCH_BOXES = [
  { a: [-23, 1, -42], b: [23, 14, -42] }, // hall boards (lowered)
  { a: [-8, 0, -34], b: [8, 4, -29] }, // podium stage + lights
  { a: [43, 2, -10], b: [43, 12, 10] }, // FFA board
  { a: [-43, 2, -16], b: [-43, 13, 16] }, // kits boards
  { a: [-38, 1, -44], b: [-25, 12, -43] }, // rules board
];

/** Copy the given boxes (relative) of the full current lobby plan, block for block. */
function patchPlan(c, boxes) {
  const full = buildLobbyV2(c);
  const out = new Plan();
  for (const bx of boxes) {
    const min = { x: c.x + bx.a[0], y: c.y + bx.a[1], z: c.z + bx.a[2] };
    const max = { x: c.x + bx.b[0], y: c.y + bx.b[1], z: c.z + bx.b[2] };
    const bp = blueprintRegion(full, min, max);
    for (let y = min.y; y <= max.y; y++) {
      for (let z = min.z; z <= max.z; z++) {
        // Merge runs of the same block along x into one fill.
        let runStart = min.x;
        let runSpec = bp.at(min.x, y, z);
        for (let x = min.x + 1; x <= max.x + 1; x++) {
          const spec = x <= max.x ? bp.at(x, y, z) : undefined;
          if (x <= max.x && spec === runSpec) continue;
          if (runSpec !== undefined) out.box(runStart, y, z, x - 1, y, z, runSpec);
          runStart = x;
          runSpec = spec;
        }
      }
    }
  }
  return out;
}

/** Plan that turns a revision-2 lobby into revision 3 (see LOBBY_V3_PATCH_BOXES). */
export function lobbyPatchV3Plan(c) {
  return patchPlan(c, LOBBY_V3_PATCH_BOXES);
}

/** V2.5: revision 3 -> 4 (the two annex gates + corridors only). */
export function lobbyPatchV4Plan(c) {
  return patchPlan(c, LOBBY_V4_PATCH_BOXES);
}

/**
 * In-place update from an older built lobby revision to the current one
 * (V2.5: 2 -> 4 or 3 -> 4). Undefined = not patchable (full rebuild).
 * @param {number} from built revision
 * @param {number} to   current revision
 */
export function lobbyPatchBoxes(from, to) {
  if (to === 4) {
    if (from === 3) return [...LOBBY_V4_PATCH_BOXES];
    if (from === 2) return [...LOBBY_V3_PATCH_BOXES, ...LOBBY_V4_PATCH_BOXES];
    return undefined;
  }
  if (to === 5) {
    // V2.9.1: the KING OF VOWS shrine (NW corner) only.
    if (from === 4) return [LOBBY_V5_PATCH_BOX];
    const older = lobbyPatchBoxes(from, 4);
    return older ? [...older, LOBBY_V5_PATCH_BOX] : undefined;
  }
  return undefined;
}

/** V2.9.1: revision 4 -> 5 = the shrine box. */
export const LOBBY_V5_PATCH_BOX = { a: SHRINE_BOX.a, b: SHRINE_BOX.b };

/** Plan for lobbyPatchBoxes(from, to). */
export function lobbyPatchPlan(c, from, to) {
  const boxes = lobbyPatchBoxes(from, to);
  return boxes ? patchPlan(c, boxes) : undefined;
}
