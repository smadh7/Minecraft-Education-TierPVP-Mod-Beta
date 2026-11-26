// =============================================================================
//  The 20 kits.
//  First 8 = the official MCTiers tier-test gamemodes (Vanilla/Crystal, UHC,
//  Pot, NethOP, SMP, Sword, Axe, Mace). The other 12 are the classic kits found
//  on Java practice networks (NoDebuff, Debuff, BuildUHC, Gapple, Combo, Sumo,
//  Boxing, Archer, Soup, Diamond SMP, Spear, Classic).
//
//  Pure data module (no @minecraft imports) so it can be validated in Node.
//  Slots: 0-8 = hotbar, 9-35 = main inventory.
// =============================================================================

// ---- tiny DSL ---------------------------------------------------------------
const P = (lvl) => ({ protection: lvl, unbreaking: 3 });
const it = (slot, id, count = 1, ench = undefined, name = undefined) => ({ slot, id: `minecraft:${id}`, count, ench, name });
const armor = (mat, ench, legsEnch = ench) => ({
  head: { id: `minecraft:${mat}_helmet`, ench },
  chest: { id: `minecraft:${mat}_chestplate`, ench },
  legs: { id: `minecraft:${mat}_leggings`, ench: legsEnch },
  feet: { id: `minecraft:${mat}_boots`, ench },
});
/** Potion via aux data value (stable API has no potion constructor). */
const pot = (slot, data, splash = true, count = 1) => ({ slot, id: splash ? "minecraft:splash_potion" : "minecraft:potion", data, count });
/** Fill a slot range with the same potion. */
const potRange = (from, to, data, splash = true) => {
  const out = [];
  for (let s = from; s <= to; s++) out.push(pot(s, data, splash));
  return out;
};
const itemRange = (from, to, id, count = 1) => {
  const out = [];
  for (let s = from; s <= to; s++) out.push(it(s, id, count));
  return out;
};

/** Bedrock potion aux values. */
export const POTION = {
  FIRE_RES_LONG: 13,
  SPEED_LONG: 15,
  SPEED_II: 16,
  SLOWNESS: 17,
  HEALING_II: 22,
  POISON: 25,
  REGEN_II: 30,
  STRENGTH_LONG: 32,
  STRENGTH_II: 33,
};

const INF = 20000000; // ticks — "infinite" effect
const SAT = { id: "saturation", amp: 0, dur: INF };

/**
 * @typedef {{slot:number,id:string,count:number,ench?:Record<string,number>,name?:string,data?:number}} KitItem
 * @typedef {object} Kit
 * @property {string} id
 * @property {string} name
 * @property {string} icon     texture path for menus
 * @property {"tier"|"practice"} category
 * @property {string} desc
 * @property {Record<string,{id:string,ench?:Record<string,number>}>} [armor]
 * @property {{id:string,count?:number,ench?:Record<string,number>}} [offhand]
 * @property {KitItem[]} items
 * @property {{id:string,amp:number,dur:number}[]} [effects]
 * @property {{ffa?:boolean, build?:boolean, sumo?:boolean, boxing?:boolean, soup?:boolean, noDamage?:boolean, preferMap?:string}} rules
 */

/** @type {Kit[]} */
export const KITS = [
  // =========================== MCTiers gamemodes ============================
  {
    id: "sword",
    name: "Sword",
    icon: "textures/items/diamond_sword",
    category: "tier",
    desc: "Pure sword fundamentals: spacing, w-tapping and crits.",
    armor: armor("diamond", P(2)),
    items: [it(0, "diamond_sword", 1, { sharpness: 2, unbreaking: 3 }), it(8, "cooked_beef", 64)],
    effects: [SAT],
    rules: { ffa: true },
  },
  {
    id: "axe",
    name: "Axe",
    icon: "textures/items/diamond_axe",
    category: "tier",
    desc: "Shields up! Disable with the axe, punish with the sword.",
    armor: armor("diamond", P(2)),
    offhand: { id: "minecraft:shield", ench: { unbreaking: 3 } },
    items: [
      it(0, "diamond_axe", 1, { sharpness: 1, unbreaking: 3 }),
      it(1, "diamond_sword", 1, { sharpness: 1, unbreaking: 3 }),
      it(2, "crossbow", 1, { piercing: 1 }),
      it(3, "bow", 1, { power: 1 }),
      it(8, "cooked_beef", 64),
      it(9, "arrow", 16),
    ],
    effects: [SAT],
    rules: { ffa: true },
  },
  {
    id: "uhc",
    name: "UHC",
    icon: "textures/items/apple_golden",
    category: "tier",
    desc: "No natural healing tricks: gapples, lava, water and cobwebs.",
    armor: {
      head: { id: "minecraft:diamond_helmet", ench: { protection: 3, unbreaking: 3 } },
      chest: { id: "minecraft:diamond_chestplate", ench: { protection: 2, unbreaking: 3 } },
      legs: { id: "minecraft:diamond_leggings", ench: { protection: 3, unbreaking: 3 } },
      feet: { id: "minecraft:diamond_boots", ench: { protection: 3, unbreaking: 3 } },
    },
    offhand: { id: "minecraft:shield", ench: { unbreaking: 3 } },
    items: [
      it(0, "diamond_sword", 1, { sharpness: 4, unbreaking: 3 }),
      it(1, "diamond_axe", 1, { sharpness: 1, efficiency: 3 }),
      it(2, "bow", 1, { power: 1 }),
      it(3, "crossbow", 1, { piercing: 1 }),
      it(4, "golden_apple", 6),
      it(5, "golden_apple", 3, undefined, "§6Golden Head"),
      it(6, "lava_bucket"),
      it(7, "water_bucket"),
      it(8, "cobblestone", 64),
      it(9, "arrow", 16),
      it(10, "web", 8),
      it(11, "oak_planks", 64),
      it(12, "diamond_pickaxe", 1, { efficiency: 3 }),
      it(13, "lava_bucket"),
      it(14, "water_bucket"),
      it(15, "cooked_beef", 32),
    ],
    rules: { ffa: true, build: true, preferMap: "forest" },
  },
  {
    id: "pot",
    name: "Pot",
    icon: "textures/items/potion_bottle_splash_heal",
    category: "tier",
    desc: "Modern pot PvP: splash healing, strength and speed.",
    armor: armor("diamond", P(4)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "ender_pearl", 16),
      pot(2, POTION.STRENGTH_II, false),
      pot(3, POTION.SPEED_II, false),
      pot(4, POTION.FIRE_RES_LONG, false),
      ...potRange(5, 7, POTION.HEALING_II),
      it(8, "golden_carrot", 64),
      pot(9, POTION.STRENGTH_II, false),
      pot(10, POTION.SPEED_II, false),
      ...potRange(11, 35, POTION.HEALING_II),
    ],
    rules: { ffa: true },
  },
  {
    id: "nethop",
    name: "NethOP",
    icon: "textures/items/netherite_sword",
    category: "tier",
    desc: "Netherite pot PvP with totems and XP bottles.",
    armor: armor("netherite", P(4)),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "netherite_sword", 1, { sharpness: 5, fire_aspect: 2, unbreaking: 3 }),
      it(1, "ender_pearl", 16),
      it(2, "golden_apple", 64),
      it(3, "experience_bottle", 64),
      pot(4, POTION.STRENGTH_II),
      pot(5, POTION.SPEED_II),
      pot(6, POTION.FIRE_RES_LONG),
      ...potRange(7, 8, POTION.HEALING_II),
      ...itemRange(9, 12, "totem_of_undying"),
      pot(13, POTION.STRENGTH_II),
      pot(14, POTION.SPEED_II),
      ...potRange(15, 35, POTION.HEALING_II),
    ],
    effects: [SAT],
    rules: { ffa: true, preferMap: "citadel" },
  },
  {
    id: "smp",
    name: "SMP",
    icon: "textures/items/totem",
    category: "tier",
    desc: "Survival-style netherite fight: shield, axe, totems, webs.",
    armor: armor("netherite", P(4)),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "netherite_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "netherite_axe", 1, { sharpness: 5, unbreaking: 3 }),
      it(2, "shield", 1, { unbreaking: 3 }),
      it(3, "ender_pearl", 16),
      it(4, "golden_apple", 64),
      it(5, "web", 32),
      it(6, "experience_bottle", 64),
      pot(7, POTION.STRENGTH_II),
      it(8, "totem_of_undying"),
      pot(9, POTION.SPEED_II),
      pot(10, POTION.FIRE_RES_LONG),
      ...itemRange(11, 14, "totem_of_undying"),
      pot(15, POTION.STRENGTH_II),
      pot(16, POTION.SPEED_II),
      it(17, "cobblestone", 64),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, preferMap: "citadel" },
  },
  {
    id: "crystal",
    name: "Crystal",
    icon: "textures/items/end_crystal",
    category: "tier",
    desc: "Vanilla / Crystal PvP: crystals, anchors, obsidian, totems.",
    armor: armor("netherite", P(4), { blast_protection: 4, unbreaking: 3 }),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "netherite_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "end_crystal", 64),
      it(2, "obsidian", 64),
      it(3, "respawn_anchor", 64),
      it(4, "glowstone", 64),
      it(5, "golden_apple", 64),
      it(6, "ender_pearl", 16),
      it(7, "experience_bottle", 64),
      it(8, "totem_of_undying"),
      it(9, "netherite_pickaxe", 1, { efficiency: 5, unbreaking: 3 }),
      it(10, "end_crystal", 64),
      it(11, "obsidian", 64),
      pot(12, POTION.STRENGTH_II),
      pot(13, POTION.SPEED_II),
      pot(14, POTION.FIRE_RES_LONG),
      ...itemRange(15, 26, "totem_of_undying"),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, preferMap: "citadel" },
  },
  {
    id: "mace",
    name: "Mace",
    icon: "textures/items/mace",
    category: "tier",
    desc: "Wind charges + Density/Breach maces. Master the swap!",
    armor: armor("netherite", P(4)),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "netherite_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "mace", 1, { density: 5, wind_burst: 1, unbreaking: 3 }, "§bDensity Mace"),
      it(2, "mace", 1, { breach: 4, unbreaking: 3 }, "§dBreach Mace"),
      it(3, "wind_charge", 64),
      it(4, "netherite_axe", 1, { sharpness: 5, unbreaking: 3 }),
      it(5, "golden_apple", 64),
      it(6, "ender_pearl", 16),
      it(7, "shield", 1, { unbreaking: 3 }),
      it(8, "totem_of_undying"),
      it(9, "wind_charge", 64),
      ...itemRange(10, 13, "totem_of_undying"),
      pot(14, POTION.STRENGTH_II),
      pot(15, POTION.SPEED_II),
    ],
    effects: [SAT],
    rules: { ffa: true, preferMap: "colosseum" },
  },

  // ============================ Practice kits ================================
  {
    id: "nodebuff",
    name: "NoDebuff",
    icon: "textures/items/potion_bottle_splash_heal",
    category: "practice",
    desc: "The classic: Prot II diamond, insta-heal II pots and pearls.",
    armor: armor("diamond", P(2)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 3, fire_aspect: 2, unbreaking: 3 }),
      it(1, "ender_pearl", 16),
      pot(2, POTION.SPEED_II, false),
      pot(3, POTION.FIRE_RES_LONG, false),
      ...potRange(4, 7, POTION.HEALING_II),
      it(8, "cooked_beef", 64),
      pot(9, POTION.SPEED_II, false),
      pot(10, POTION.SPEED_II, false),
      ...potRange(11, 35, POTION.HEALING_II),
    ],
    rules: { ffa: true, preferMap: "colosseum" },
  },
  {
    id: "debuff",
    name: "Debuff",
    icon: "textures/items/potion_bottle_splash_poison",
    category: "practice",
    desc: "NoDebuff plus poison and slowness splashes.",
    armor: armor("diamond", P(2)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 3, fire_aspect: 2, unbreaking: 3 }),
      it(1, "ender_pearl", 16),
      pot(2, POTION.SPEED_II, false),
      pot(3, POTION.POISON),
      pot(4, POTION.SLOWNESS),
      ...potRange(5, 7, POTION.HEALING_II),
      it(8, "cooked_beef", 64),
      pot(9, POTION.SPEED_II, false),
      pot(10, POTION.POISON),
      pot(11, POTION.SLOWNESS),
      pot(12, POTION.FIRE_RES_LONG, false),
      ...potRange(13, 35, POTION.HEALING_II),
    ],
    rules: { ffa: true, preferMap: "colosseum" },
  },
  {
    id: "builduhc",
    name: "BuildUHC",
    icon: "textures/items/bucket_lava",
    category: "practice",
    desc: "Build, bridge, lava and rod your way to victory.",
    armor: armor("diamond", { protection: 2 }),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 3 }),
      it(1, "fishing_rod"),
      it(2, "bow", 1, { power: 2 }),
      it(3, "lava_bucket"),
      it(4, "water_bucket"),
      it(5, "golden_apple", 6),
      it(6, "golden_apple", 3, undefined, "§6Golden Head"),
      it(7, "cobblestone", 64),
      it(8, "oak_planks", 64),
      it(9, "arrow", 64),
      it(10, "diamond_axe", 1, { efficiency: 2 }),
      it(11, "diamond_pickaxe", 1, { efficiency: 2 }),
      it(12, "lava_bucket"),
      it(13, "water_bucket"),
      it(14, "cooked_beef", 64),
      it(15, "cobblestone", 64),
    ],
    rules: { ffa: true, build: true, preferMap: "forest" },
  },
  {
    id: "gapple",
    name: "Gapple",
    icon: "textures/items/apple_golden",
    category: "practice",
    desc: "Prot IV diamond and a stack of golden apples.",
    armor: armor("diamond", P(4)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "golden_apple", 64),
      pot(2, POTION.STRENGTH_LONG, false),
      pot(3, POTION.SPEED_LONG, false),
      it(9, "diamond_helmet", 1, P(4)),
      it(10, "diamond_chestplate", 1, P(4)),
      it(11, "diamond_leggings", 1, P(4)),
      it(12, "diamond_boots", 1, P(4)),
    ],
    effects: [SAT],
    rules: { ffa: true },
  },
  {
    id: "combo",
    name: "Combo",
    icon: "textures/items/apple_golden",
    category: "practice",
    desc: "God apples and long combos.",
    armor: armor("diamond", P(4)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "enchanted_golden_apple", 32),
      pot(2, POTION.SPEED_II, false),
      it(9, "diamond_helmet", 1, P(4)),
      it(10, "diamond_chestplate", 1, P(4)),
      it(11, "diamond_leggings", 1, P(4)),
      it(12, "diamond_boots", 1, P(4)),
    ],
    effects: [SAT, { id: "speed", amp: 0, dur: INF }],
    rules: { ffa: true },
  },
  {
    id: "sumo",
    name: "Sumo",
    icon: "textures/items/slimeball",
    category: "practice",
    desc: "No weapons. Knock your opponent off the platform. (Duels only)",
    items: [],
    effects: [SAT, { id: "resistance", amp: 255, dur: INF }],
    rules: { ffa: false, sumo: true, noDamage: true },
  },
  {
    id: "boxing",
    name: "Boxing",
    icon: "textures/items/diamond_sword",
    category: "practice",
    desc: "First to 100 hits wins. Nobody takes damage. (Duels only)",
    items: [it(0, "diamond_sword", 1, { sharpness: 1, unbreaking: 3 })],
    effects: [SAT, { id: "speed", amp: 1, dur: INF }],
    rules: { ffa: false, boxing: true, noDamage: true, preferMap: "colosseum" },
  },
  {
    id: "archer",
    name: "Archer",
    icon: "textures/items/bow_standby",
    category: "practice",
    desc: "Leather armor, infinity bow. Aim matters.",
    armor: armor("leather", { protection: 2, unbreaking: 3 }),
    items: [
      it(0, "bow", 1, { power: 3, infinity: 1, punch: 1, unbreaking: 3 }),
      it(1, "stone_sword", 1, { unbreaking: 3 }),
      it(2, "golden_apple", 4),
      it(8, "cooked_beef", 64),
      it(9, "arrow", 1),
    ],
    effects: [SAT, { id: "speed", amp: 0, dur: INF }],
    rules: { ffa: true, preferMap: "forest" },
  },
  {
    id: "soup",
    name: "Soup",
    icon: "textures/items/mushroom_stew",
    category: "practice",
    desc: "Right-click stews to instantly heal 3.5 hearts.",
    armor: armor("iron", { protection: 1, unbreaking: 3 }),
    items: [it(0, "diamond_sword", 1, { sharpness: 1, unbreaking: 3 }), ...itemRange(1, 35, "mushroom_stew")],
    effects: [SAT, { id: "speed", amp: 0, dur: INF }],
    rules: { ffa: true, soup: true, preferMap: "colosseum" },
  },
  {
    id: "diasmp",
    name: "Diamond SMP",
    icon: "textures/items/diamond_chestplate",
    category: "practice",
    desc: "SMP fight without netherite.",
    armor: armor("diamond", P(4)),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "diamond_axe", 1, { sharpness: 5, unbreaking: 3 }),
      it(2, "shield", 1, { unbreaking: 3 }),
      it(3, "ender_pearl", 16),
      it(4, "golden_apple", 32),
      it(5, "web", 16),
      it(6, "experience_bottle", 32),
      pot(7, POTION.STRENGTH_II),
      it(8, "totem_of_undying"),
      pot(9, POTION.SPEED_II),
      pot(10, POTION.FIRE_RES_LONG),
      ...itemRange(11, 12, "totem_of_undying"),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, preferMap: "citadel" },
  },
  {
    id: "spear",
    name: "Spear",
    icon: "textures/items/spear/diamond_spear",
    category: "practice",
    desc: "Lunge in with the spear, finish with the sword.",
    armor: armor("diamond", P(3)),
    offhand: { id: "minecraft:shield", ench: { unbreaking: 3 } },
    items: [
      it(0, "diamond_spear", 1, { lunge: 3, sharpness: 3, unbreaking: 3 }),
      it(1, "diamond_sword", 1, { sharpness: 3, unbreaking: 3 }),
      it(2, "golden_apple", 16),
      it(3, "ender_pearl", 8),
      it(8, "cooked_beef", 64),
    ],
    effects: [SAT],
    rules: { ffa: true, preferMap: "colosseum" },
  },
  {
    id: "classic",
    name: "Classic",
    icon: "textures/items/iron_sword",
    category: "practice",
    desc: "Iron gear, bow and rod — old-school survival games.",
    armor: armor("iron", { protection: 1 }),
    items: [
      it(0, "iron_sword", 1, { sharpness: 1 }),
      it(1, "fishing_rod"),
      it(2, "bow"),
      it(3, "golden_apple", 4),
      it(8, "cooked_beef", 64),
      it(9, "arrow", 16),
    ],
    rules: { ffa: true, preferMap: "forest" },
  },
];

/** @param {string} id */
export function getKit(id) {
  return KITS.find((k) => k.id === id);
}

export const KIT_IDS = KITS.map((k) => k.id);
export const FFA_KITS = KITS.filter((k) => k.rules.ffa !== false);
