// =============================================================================
//  Kits (V2.1 redesign).
//
//  NORMAL KITS (20): the 8 official MCTiers tier-test gamemodes (Sword, Axe,
//  UHC, Pot, NethOP, SMP, Crystal, Mace) + 12 classic Java practice kits
//  (NoDebuff, Debuff, BuildUHC, Gapple, Combo, Sumo, Boxing, Archer, Soup,
//  Diamond SMP, Spear, Classic). Kit ids never change (per-kit ratings are
//  stored under them).
//  SPECIAL KITS: Trapper (own page) and Animal kits (own page, one rating).
//  V2.7 KITS (5, appended after the 20 so no stored id / index moves):
//  Assassin, Paladin, Berserker, Tidecaller, Ranger - each with its own
//  archetype, loadout and one small passive perk (kitperks.js), rated per
//  kit like every other kit. See docs/KITS_V2.7.md.
//
//  V2.1 design rules (enforced by tests/kits.test.mjs + tools/validate.mjs):
//   * every kit has a clear archetype and its own loadout (no two alike);
//   * netherite armour is NEVER enchanted, diamond armour is ALWAYS enchanted
//     (Animal kits: plain diamond on purpose, as specified);
//   * every kit carries wind charges (3 stacks where they define the kit:
//     Mace, Spear, SMP, Diamond SMP);
//   * every normal kit fills at least half of the 36 inventory slots with
//     items it actually uses — except Sumo and Boxing, whose rules forbid
//     weapons/healing (they get only knockback utility);
//   * V2.4: the Mace kit wears enchanted DIAMOND armour (better Wind Burst
//     launches) and has 3 variants chosen per player (loadout.js):
//     PERMA ELY, FIREWORKS (64 rockets, elytra wears out after ~25 s of
//     flight) and NO ELY.
//  Inspiration: Ash Blast's Bedrock PvP maps (one-click kits, Elytra Mace,
//  Spear, NethPot loadouts) and Java practice networks — adapted, not copied.
//
//  Pure data module (no @minecraft imports) so it can be validated in Node.
//  Slots: 0-8 = hotbar, 9-35 = main inventory.
// =============================================================================

// ---- tiny DSL ---------------------------------------------------------------
const P = (lvl) => ({ protection: lvl, unbreaking: 3 });
/** Netherite armour: never enchanted (V2.1 rule). */
const netherite = () => armor("netherite", undefined);
/** Spare enchanted diamond armour pieces in 4 consecutive slots. */
const spareDiamond = (from, ench) => ["helmet", "chestplate", "leggings", "boots"].map((p, i) => it(from + i, `diamond_${p}`, 1, ench));
/** Item that is only given in some modes (e.g. pistons only in duels, where the arena is rebuilt). */
const only = (modes, item) => ({ ...item, modes });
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
  LEAPING: 9,
  FIRE_RES_LONG: 13,
  SPEED_LONG: 15,
  SPEED_II: 16,
  SLOWNESS: 17,
  HEALING_II: 22,
  HARMING: 23,
  POISON: 25,
  REGEN: 28,
  REGEN_II: 30,
  STRENGTH_LONG: 32,
  STRENGTH_II: 33,
  WEAKNESS: 34,
  SLOW_FALLING: 40,
  // V2.7
  INVISIBILITY: 7,
  HEALING: 21,
};

/**
 * V2.7 tipped arrows (Bedrock arrow aux = potion aux + 1). Given through
 * /replaceitem like potions; `name` is only used by the kit menus.
 */
const tipped = (slot, potionData, count, name) => ({ slot, id: "minecraft:arrow", count, data: potionData + 1, name });

const INF = 20000000; // ticks — "infinite" effect
const SAT = { id: "saturation", amp: 0, dur: INF };

/**
 * @typedef {{slot:number,id:string,count:number,ench?:Record<string,number>,name?:string,data?:number,modes?:string[],durabilityLeft?:number,lore?:string[]}} KitItem
 * @typedef {object} Kit
 * @property {string} id
 * @property {string} name
 * @property {string} icon     texture path for menus
 * @property {"tier"|"practice"|"special"|"event"|"custom"} category  V2.8: "event" = event-only loan kit (OG NETHERITE), never listed or rated
 * @property {"normal"|"trapper"|"animal"} [page]  which kit-menu page lists it
 * @property {string} [role]   archetype label shown in menus
 * @property {string} desc
 * @property {Record<string,{id:string,ench?:Record<string,number>}>} [armor]
 * @property {{id:string,count?:number,ench?:Record<string,number>}} [offhand]
 * @property {KitItem[]} items
 * @property {{id:string,amp:number,dur:number}[]} [effects]
 * @property {string} [perk]   V2.7: passive perk id (kitperks.js)
 * @property {string} [since]  V2.7: version the kit was added in (menus show NEW)
 * @property {boolean} [custom] V2.12: an ADMIN-approved Custom Kit (customkits.js; FFA only, unrated)
 * @property {{ffa?:boolean, build?:boolean, sumo?:boolean, boxing?:boolean, soup?:boolean, noDamage?:boolean, preferMap?:string, water?:boolean, trapper?:boolean, animal?:boolean, elytra?:boolean, maceVariants?:boolean, spearVariants?:boolean, event?:boolean, cart?:boolean, custom?:boolean}} rules
 */

/** Elytra handed out by the Mace kit (V2.4: full durability; the variant decides how it wears - see loadout.js / kitrules.js). */
const ELYTRA = { slot: 4, id: "minecraft:elytra", count: 1, name: "§bWinged Elytra §7(permanent)", lore: ["§7Permanent flight.", "§7Never runs out."] };

/** @type {Kit[]} */
export const KITS = [
  // =========================== MCTiers gamemodes ============================
  {
    id: "sword",
    name: "Sword",
    icon: "textures/items/diamond_sword",
    category: "tier",
    role: "Duelist",
    desc: "Pure sword fundamentals: spacing, w-taps and crits. Light utility only.",
    armor: armor("diamond", P(2)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 2, unbreaking: 3 }),
      it(1, "wind_charge", 8),
      it(2, "ender_pearl", 4),
      it(3, "golden_apple", 4),
      pot(4, POTION.SPEED_LONG, false),
      pot(5, POTION.REGEN, false),
      it(6, "snowball", 16),
      it(7, "cooked_beef", 32),
      it(8, "golden_carrot", 32),
      ...spareDiamond(9, P(2)),
      it(13, "wind_charge", 8),
      it(14, "ender_pearl", 4),
      it(15, "golden_apple", 4),
      pot(16, POTION.SPEED_LONG, false),
      pot(17, POTION.REGEN, false),
      it(18, "snowball", 16),
    ],
    effects: [SAT],
    rules: { ffa: true },
  },
  {
    id: "axe",
    name: "Axe",
    icon: "textures/items/diamond_axe",
    category: "tier",
    role: "Shield Breaker",
    desc: "Shields up! Disable with the axe, punish with sword and crossbow.",
    armor: armor("diamond", P(2)),
    offhand: { id: "minecraft:shield", ench: { unbreaking: 3 } },
    items: [
      it(0, "diamond_axe", 1, { sharpness: 1, unbreaking: 3 }),
      it(1, "diamond_sword", 1, { sharpness: 1, unbreaking: 3 }),
      it(2, "crossbow", 1, { piercing: 1, quick_charge: 1 }),
      it(3, "bow", 1, { power: 1 }),
      it(4, "wind_charge", 12),
      it(5, "golden_apple", 4),
      it(6, "ender_pearl", 4),
      it(7, "cooked_beef", 32),
      it(8, "arrow", 32),
      ...spareDiamond(9, P(2)),
      it(13, "shield", 1, { unbreaking: 3 }),
      it(14, "arrow", 32),
      it(15, "wind_charge", 12),
      it(16, "golden_apple", 4),
      pot(17, POTION.SPEED_LONG, false),
      pot(18, POTION.REGEN, false),
    ],
    effects: [SAT],
    rules: { ffa: true },
  },
  {
    id: "uhc",
    name: "UHC",
    icon: "textures/items/apple_golden",
    category: "tier",
    role: "Survivalist",
    desc: "No natural regen tricks: gapples, heads, lava, water, rods and cobwebs.",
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
      it(3, "fishing_rod"),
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
      it(16, "wind_charge", 6),
      it(17, "crossbow", 1, { piercing: 1 }),
      it(18, "cobblestone", 64),
    ],
    rules: { ffa: true, build: true, water: true, preferMap: "forest" },
  },
  {
    id: "pot",
    name: "Pot",
    icon: "textures/items/potion_bottle_splash_heal",
    category: "tier",
    role: "Potion Master",
    desc: "Modern pot PvP: splash Healing II, Strength and Speed. Pearls to reset.",
    armor: armor("diamond", P(4)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "ender_pearl", 16),
      pot(2, POTION.STRENGTH_II, false),
      pot(3, POTION.SPEED_II, false),
      pot(4, POTION.FIRE_RES_LONG, false),
      ...potRange(5, 7, POTION.HEALING_II),
      it(8, "golden_carrot", 64),
      it(9, "wind_charge", 8),
      pot(10, POTION.SPEED_II, false),
      pot(11, POTION.STRENGTH_II, false),
      ...potRange(12, 35, POTION.HEALING_II),
    ],
    rules: { ffa: true },
  },
  {
    id: "nethop",
    name: "NethOP",
    icon: "textures/items/netherite_sword",
    category: "tier",
    role: "Netherite Brawler",
    desc: "Netherite pot PvP (plain netherite armour), 2 totems, gapples, healing splashes. V2.8: rebalanced - the original lives on as the OG NETHERITE event.",
    armor: netherite(),
    offhand: { id: "minecraft:totem_of_undying" },
    // V2.8 nerf (docs/CHANGELOG.md "Netherite rebalance"): armour stays plain
    // netherite (V2.1 rule); damage, burn, healing and totems are cut.
    //   Sharpness V -> IV, Fire Aspect II -> I, Strength II -> Strength I,
    //   4 totems -> 2, 32 gapples -> 12, 23 Healing II -> 14, 16 pearls -> 8.
    items: [
      it(0, "netherite_sword", 1, { sharpness: 4, fire_aspect: 1, unbreaking: 3 }),
      it(1, "ender_pearl", 8),
      it(2, "golden_apple", 12),
      it(3, "experience_bottle", 32),
      pot(4, POTION.STRENGTH_LONG),
      pot(5, POTION.SPEED_II),
      pot(6, POTION.FIRE_RES_LONG),
      ...potRange(7, 8, POTION.HEALING_II),
      it(9, "wind_charge", 16),
      it(10, "totem_of_undying"),
      pot(13, POTION.STRENGTH_LONG),
      pot(14, POTION.SPEED_II),
      ...potRange(15, 26, POTION.HEALING_II),
    ],
    effects: [SAT],
    rules: { ffa: true, preferMap: "citadel" },
  },
  {
    id: "smp",
    name: "SMP",
    icon: "textures/items/totem",
    category: "tier",
    role: "SMP Veteran",
    desc: "Survival-style netherite fight: shield, axe, totems, webs, wind charges.",
    armor: netherite(),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "netherite_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "netherite_axe", 1, { sharpness: 5, unbreaking: 3 }),
      it(2, "shield", 1, { unbreaking: 3 }),
      it(3, "ender_pearl", 16),
      it(4, "golden_apple", 32),
      it(5, "web", 16),
      it(6, "wind_charge", 16),
      pot(7, POTION.STRENGTH_II),
      it(8, "totem_of_undying"),
      pot(9, POTION.SPEED_II),
      pot(10, POTION.FIRE_RES_LONG),
      ...itemRange(11, 13, "totem_of_undying"),
      pot(14, POTION.STRENGTH_II),
      pot(15, POTION.SPEED_II),
      it(16, "cobblestone", 64),
      it(17, "experience_bottle", 32),
      it(18, "wind_charge", 16),
      it(19, "wind_charge", 16),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, water: true, preferMap: "citadel" },
  },
  {
    id: "crystal",
    name: "Crystal",
    icon: "textures/items/end_crystal",
    category: "tier",
    role: "Crystal Demolitionist",
    desc: "Vanilla/Crystal PvP: crystals, anchors, obsidian, totems. Plain netherite.",
    armor: netherite(),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "netherite_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "end_crystal", 64),
      it(2, "obsidian", 64),
      it(3, "respawn_anchor", 32),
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
      ...itemRange(15, 24, "totem_of_undying"),
      it(25, "wind_charge", 16),
      it(26, "web", 8),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, water: true, preferMap: "citadel" },
  },
  {
    id: "mace",
    name: "Mace",
    icon: "textures/items/mace",
    category: "tier",
    role: "Sky Striker",
    desc: "Elytra Mace: Density/Breach maces, 3 stacks of wind charges, diamond armour. Pick PERMA ELY, FIREWORKS or NO ELY.",
    armor: armor("diamond", P(4)),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "netherite_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "mace", 1, { density: 5, wind_burst: 1, unbreaking: 3 }, "§bDensity Mace"),
      it(2, "mace", 1, { breach: 4, unbreaking: 3 }, "§dBreach Mace"),
      it(3, "wind_charge", 64),
      ELYTRA,
      it(5, "golden_apple", 32),
      it(6, "ender_pearl", 8),
      it(7, "shield", 1, { unbreaking: 3 }),
      it(8, "totem_of_undying"),
      it(9, "wind_charge", 64),
      it(10, "wind_charge", 64),
      ...itemRange(11, 13, "totem_of_undying"),
      pot(14, POTION.SPEED_II),
      pot(15, POTION.SLOW_FALLING, false),
      it(16, "netherite_axe", 1, { sharpness: 5, unbreaking: 3 }),
      it(17, "web", 8),
      pot(18, POTION.SLOW_FALLING, false),
    ],
    effects: [SAT],
    rules: { ffa: true, elytra: true, maceVariants: true, preferMap: "colosseum" },
  },

  // ============================ Practice kits ================================
  {
    id: "nodebuff",
    name: "NoDebuff",
    icon: "textures/items/potion_bottle_splash_heal",
    category: "practice",
    role: "Pot Classic",
    desc: "The classic: Prot II diamond, insta-heal II pots, pearls, Fire Aspect.",
    armor: armor("diamond", P(2)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 3, fire_aspect: 2, unbreaking: 3 }),
      it(1, "ender_pearl", 16),
      pot(2, POTION.SPEED_II, false),
      pot(3, POTION.FIRE_RES_LONG, false),
      ...potRange(4, 7, POTION.HEALING_II),
      it(8, "cooked_beef", 64),
      it(9, "wind_charge", 6),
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
    role: "Debuffer",
    desc: "NoDebuff plus poison, slowness and weakness splashes.",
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
      pot(13, POTION.WEAKNESS),
      it(14, "wind_charge", 6),
      ...potRange(15, 35, POTION.HEALING_II),
    ],
    rules: { ffa: true, preferMap: "colosseum" },
  },
  {
    id: "builduhc",
    name: "BuildUHC",
    icon: "textures/items/bucket_lava",
    category: "practice",
    role: "Builder",
    desc: "Bridge, block, lava and rod your way to victory.",
    armor: armor("diamond", { protection: 2, unbreaking: 1 }),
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
      it(16, "wind_charge", 6),
      it(17, "oak_planks", 64),
      it(18, "golden_carrot", 32),
    ],
    rules: { ffa: true, build: true, water: true, preferMap: "forest" },
  },
  {
    id: "gapple",
    name: "Gapple",
    icon: "textures/items/apple_golden",
    category: "practice",
    role: "Tank",
    desc: "Prot IV diamond, golden apples and two spare armour sets.",
    armor: armor("diamond", P(4)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "golden_apple", 64),
      pot(2, POTION.STRENGTH_LONG, false),
      pot(3, POTION.SPEED_LONG, false),
      it(4, "wind_charge", 8),
      pot(5, POTION.REGEN, false),
      pot(6, POTION.STRENGTH_LONG, false),
      pot(7, POTION.SPEED_LONG, false),
      it(8, "ender_pearl", 2),
      ...spareDiamond(9, P(4)),
      ...spareDiamond(13, P(4)),
      it(17, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(18, "wind_charge", 8),
    ],
    effects: [SAT],
    rules: { ffa: true },
  },
  {
    id: "combo",
    name: "Combo",
    icon: "textures/items/apple_golden",
    category: "practice",
    role: "Combo Artist",
    desc: "God apples, low hurt time and long combos.",
    // V2.12 balance: Protection IV helmet / boots, III chest / legs (EPF 16 -> 14:
    // 64% -> 56% enchant reduction, about 1.22x damage taken) and 4 god apples (was 16).
    armor: { ...armor("diamond", P(4), P(3)), chest: { id: "minecraft:diamond_chestplate", ench: P(3) } },
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "enchanted_golden_apple", 4),
      pot(2, POTION.SPEED_II, false),
      it(3, "wind_charge", 8),
      it(4, "ender_pearl", 2),
      pot(5, POTION.SPEED_II, false),
      it(6, "golden_apple", 16),
      it(7, "snowball", 16),
      it(8, "golden_carrot", 32),
      ...spareDiamond(9, P(4)).map((x) => (/chestplate|leggings/.test(x.id) ? { ...x, ench: P(3) } : x)),
      ...spareDiamond(13, P(4)).map((x) => (/chestplate|leggings/.test(x.id) ? { ...x, ench: P(3) } : x)),
      it(17, "wind_charge", 8),
      it(18, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
    ],
    effects: [SAT, { id: "speed", amp: 0, dur: INF }],
    rules: { ffa: true },
  },
  {
    id: "sumo",
    name: "Sumo",
    icon: "textures/items/slimeball",
    category: "practice",
    role: "Pusher",
    desc: "No weapons. Knock your opponent off the platform. Best of 3. (Duels only)",
    items: [it(0, "wind_charge", 3), it(1, "snowball", 16), it(2, "egg", 16)],
    effects: [SAT, { id: "resistance", amp: 255, dur: INF }],
    rules: { ffa: false, sumo: true, noDamage: true },
  },
  {
    id: "boxing",
    name: "Boxing",
    icon: "textures/items/diamond_sword",
    category: "practice",
    role: "Boxer",
    desc: "Punch mode: first to 50 hits wins (admins: 30 or 50). No damage. (Duels only)",
    items: [it(0, "diamond_sword", 1, { sharpness: 1, unbreaking: 3 }), it(1, "wind_charge", 2)],
    effects: [SAT, { id: "speed", amp: 1, dur: INF }],
    rules: { ffa: false, boxing: true, noDamage: true, preferMap: "colosseum" },
  },
  {
    id: "archer",
    name: "Archer",
    icon: "textures/items/bow_standby",
    category: "practice",
    role: "Marksman",
    desc: "Leather armour, Infinity bow, quick-charge crossbow. Aim matters.",
    armor: armor("leather", { protection: 2, unbreaking: 3 }),
    items: [
      it(0, "bow", 1, { power: 3, infinity: 1, punch: 1, unbreaking: 3 }),
      it(1, "stone_sword", 1, { unbreaking: 3 }),
      it(2, "crossbow", 1, { quick_charge: 2 }),
      it(3, "wind_charge", 6),
      it(4, "golden_apple", 4),
      it(5, "ender_pearl", 2),
      pot(6, POTION.SPEED_LONG, false),
      pot(7, POTION.REGEN, false),
      it(8, "cooked_beef", 64),
      it(9, "arrow", 64),
      it(10, "snowball", 16),
      pot(11, POTION.LEAPING, false),
      it(12, "wind_charge", 6),
      it(13, "golden_apple", 4),
      pot(14, POTION.SPEED_LONG, false),
      pot(15, POTION.REGEN, false),
      it(16, "ender_pearl", 2),
      it(17, "fishing_rod"),
    ],
    effects: [SAT, { id: "speed", amp: 0, dur: INF }],
    rules: { ffa: true, preferMap: "forest" },
  },
  {
    id: "soup",
    name: "Soup",
    icon: "textures/items/mushroom_stew",
    category: "practice",
    role: "Soup Refiller",
    desc: "Right-click stews to instantly heal 3.5 hearts.",
    armor: armor("iron", { protection: 1, unbreaking: 3 }),
    items: [it(0, "diamond_sword", 1, { sharpness: 1, unbreaking: 3 }), it(1, "wind_charge", 4), ...itemRange(2, 35, "mushroom_stew")],
    effects: [SAT, { id: "speed", amp: 0, dur: INF }],
    rules: { ffa: true, soup: true, preferMap: "colosseum" },
  },
  {
    id: "diasmp",
    name: "Diamond SMP",
    icon: "textures/items/diamond_chestplate",
    category: "practice",
    role: "Diamond Survivor",
    desc: "SMP fight without netherite: enchanted diamond, totems, webs, wind.",
    armor: armor("diamond", P(4)),
    offhand: { id: "minecraft:totem_of_undying" },
    items: [
      it(0, "diamond_sword", 1, { sharpness: 5, unbreaking: 3 }),
      it(1, "diamond_axe", 1, { sharpness: 5, unbreaking: 3 }),
      it(2, "shield", 1, { unbreaking: 3 }),
      it(3, "ender_pearl", 16),
      it(4, "golden_apple", 32),
      it(5, "web", 16),
      it(6, "wind_charge", 16),
      pot(7, POTION.STRENGTH_II),
      it(8, "totem_of_undying"),
      pot(9, POTION.SPEED_II),
      pot(10, POTION.FIRE_RES_LONG),
      ...itemRange(11, 12, "totem_of_undying"),
      it(13, "wind_charge", 16),
      it(14, "wind_charge", 16),
      it(15, "experience_bottle", 32),
      it(16, "cobblestone", 64),
      pot(17, POTION.STRENGTH_II),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, water: true, preferMap: "citadel" },
  },
  {
    id: "spear",
    name: "Spear",
    icon: "textures/items/spear/diamond_spear",
    category: "practice",
    role: "Lancer",
    desc: "Lunge in with the spear, ride wind charges, finish with the sword.",
    // V2.12 buff (see docs/CHANGELOG.md "Spear kit"): EPF 12 -> 14 (helmet + chest
    // Protection IV, legs + boots III) and Feather Falling IV for the wind-charge
    // play; spear + sword Sharpness III -> IV. Still below the Sharpness V /
    // EPF 16 kits (Mace, Diamond SMP, Gapple) - the reach + lunge is its edge.
    armor: { ...armor("diamond", P(4), P(3)), feet: { id: "minecraft:diamond_boots", ench: { protection: 3, feather_falling: 4, unbreaking: 3 } } },
    offhand: { id: "minecraft:shield", ench: { unbreaking: 3 } },
    items: [
      it(0, "netherite_spear", 1, { lunge: 3, sharpness: 4, unbreaking: 3 }), // V2.11: Netherite (HEAVY SACRIFICE: Diamond, Sharpness -1)
      it(1, "diamond_sword", 1, { sharpness: 4, unbreaking: 3 }),
      it(2, "golden_apple", 16),
      it(3, "ender_pearl", 8),
      it(4, "wind_charge", 32),
      pot(5, POTION.SPEED_LONG, false),
      pot(6, POTION.REGEN, false),
      it(7, "web", 4),
      it(8, "cooked_beef", 64),
      it(9, "wind_charge", 32),
      it(10, "wind_charge", 32),
      ...spareDiamond(11, P(3)),
      it(15, "diamond_spear", 1, { lunge: 2, unbreaking: 3 }),
      it(16, "golden_apple", 8),
      it(17, "ender_pearl", 4),
      pot(18, POTION.SPEED_LONG, false),
    ],
    effects: [SAT],
    // V2.4.1: PERMA ELY / FIREWORKS / NO ELY like the Mace (loadout.js adds
    // the elytra / rockets; NO ELY = this exact kit).
    rules: { ffa: true, elytra: true, spearVariants: true, preferMap: "colosseum" },
  },
  {
    id: "classic",
    name: "Classic",
    icon: "textures/items/iron_sword",
    category: "practice",
    role: "Old-School",
    desc: "Iron gear, rod, bow and flint & steel - survival-games style.",
    armor: armor("iron", { protection: 1 }),
    items: [
      it(0, "iron_sword", 1, { sharpness: 1 }),
      it(1, "fishing_rod"),
      it(2, "bow"),
      it(3, "golden_apple", 4),
      it(4, "wind_charge", 4),
      it(5, "flint_and_steel"),
      it(6, "web", 2),
      it(7, "oak_planks", 16),
      it(8, "cooked_beef", 64),
      it(9, "arrow", 16),
      it(10, "iron_axe"),
      it(11, "arrow", 16),
      it(12, "snowball", 16),
      it(13, "iron_helmet"),
      it(14, "iron_chestplate"),
      it(15, "iron_leggings"),
      it(16, "iron_boots"),
      it(17, "bread", 16),
      it(18, "wind_charge", 4),
    ],
    rules: { ffa: true, preferMap: "forest" },
  },
  // ============================ V2.7 kits ===================================
  // Appended after the 20 V2 kits (ids and order of those never change).
  // Balance rule: every V2.7 kit trades something real for its perk - none
  // gets enchanted netherite, Strength potions or more than diamond P2.
  {
    id: "assassin",
    name: "Assassin",
    icon: "textures/items/potion_bottle_splash_invisibility",
    category: "practice",
    role: "Shadow Striker",
    perk: "backstab",
    since: "2.7.0",
    desc: "Light chainmail, a keen iron blade and invisibility. Hits from behind deal extra damage.",
    armor: armor("chainmail", { protection: 2, unbreaking: 3 }),
    items: [
      it(0, "iron_sword", 1, { sharpness: 4, unbreaking: 3 }),
      it(1, "ender_pearl", 8),
      it(2, "wind_charge", 8),
      pot(3, POTION.INVISIBILITY, false),
      it(4, "golden_apple", 6),
      pot(5, POTION.SPEED_II),
      it(6, "snowball", 16),
      it(7, "cooked_beef", 32),
      it(8, "golden_carrot", 32),
      pot(9, POTION.INVISIBILITY, false),
      pot(10, POTION.SPEED_II),
      it(11, "ender_pearl", 4),
      it(12, "wind_charge", 8),
      it(13, "golden_apple", 4),
      pot(14, POTION.REGEN, false),
      it(15, "web", 2),
      it(16, "chainmail_chestplate", 1, { protection: 2, unbreaking: 3 }),
      it(17, "chainmail_leggings", 1, { protection: 2, unbreaking: 3 }),
      it(18, "snowball", 16),
    ],
    effects: [SAT, { id: "speed", amp: 0, dur: INF }],
    rules: { ffa: true, preferMap: "forest" },
  },
  {
    id: "paladin",
    name: "Paladin",
    icon: "textures/items/totem",
    category: "practice",
    role: "Holy Guardian",
    perk: "valor",
    since: "2.7.0",
    desc: "Slow but sturdy: Resistance I, Slowness I, shield and healing splashes. Kills grant a short Absorption shield.",
    armor: armor("diamond", P(2)),
    offhand: { id: "minecraft:shield", ench: { unbreaking: 3 } },
    items: [
      it(0, "iron_sword", 1, { sharpness: 2, unbreaking: 3 }),
      it(1, "iron_axe", 1, { sharpness: 1, unbreaking: 3 }),
      it(2, "golden_apple", 6),
      pot(3, POTION.HEALING),
      pot(4, POTION.HEALING),
      it(5, "wind_charge", 6),
      it(6, "ender_pearl", 2),
      it(7, "cooked_beef", 32),
      pot(8, POTION.REGEN, false),
      pot(9, POTION.HEALING),
      pot(10, POTION.HEALING),
      pot(11, POTION.HEALING),
      pot(12, POTION.HEALING),
      it(13, "golden_apple", 4),
      it(14, "shield", 1, { unbreaking: 3 }),
      it(15, "wind_charge", 6),
      it(16, "bread", 16),
      pot(17, POTION.FIRE_RES_LONG, false),
    ],
    effects: [SAT, { id: "resistance", amp: 0, dur: INF }, { id: "slowness", amp: 0, dur: INF }],
    rules: { ffa: true, preferMap: "citadel" },
  },
  {
    id: "berserker",
    name: "Berserker",
    icon: "textures/items/diamond_axe",
    category: "practice",
    role: "Bloodrager",
    perk: "bloodlust",
    since: "2.7.0",
    desc: "No shield, light iron armour and a brutal axe. Below 40% health you fly into a rage (Strength I).",
    armor: armor("iron", { protection: 1, unbreaking: 3 }),
    items: [
      it(0, "diamond_axe", 1, { sharpness: 3, unbreaking: 3 }),
      it(1, "iron_sword", 1, { sharpness: 1, unbreaking: 3 }),
      it(2, "golden_apple", 8),
      it(3, "wind_charge", 8),
      it(4, "ender_pearl", 4),
      pot(5, POTION.SPEED_LONG, false),
      it(6, "cooked_porkchop", 32),
      pot(7, POTION.REGEN, false),
      it(8, "golden_carrot", 32),
      it(9, "iron_helmet", 1, { protection: 1, unbreaking: 3 }),
      it(10, "iron_chestplate", 1, { protection: 1, unbreaking: 3 }),
      it(11, "iron_leggings", 1, { protection: 1, unbreaking: 3 }),
      it(12, "iron_boots", 1, { protection: 1, unbreaking: 3 }),
      it(13, "golden_apple", 4),
      it(14, "wind_charge", 8),
      pot(15, POTION.SPEED_LONG, false),
      pot(16, POTION.REGEN, false),
      it(17, "ender_pearl", 4),
      it(18, "web", 2),
    ],
    effects: [SAT],
    rules: { ffa: true, preferMap: "colosseum" },
  },
  {
    id: "tidecaller",
    name: "Tidecaller",
    icon: "textures/items/trident",
    category: "practice",
    role: "Storm Thrower",
    perk: "undertow",
    since: "2.7.0",
    desc: "Loyalty tridents that fly back, Depth Strider boots and water to fight in. Trident hits briefly slow.",
    armor: {
      head: { id: "minecraft:diamond_helmet", ench: { protection: 2, respiration: 2, unbreaking: 3 } },
      chest: { id: "minecraft:diamond_chestplate", ench: { protection: 2, unbreaking: 3 } },
      legs: { id: "minecraft:diamond_leggings", ench: { protection: 2, unbreaking: 3 } },
      feet: { id: "minecraft:diamond_boots", ench: { protection: 2, depth_strider: 3, unbreaking: 3 } },
    },
    items: [
      it(0, "trident", 1, { loyalty: 3, impaling: 2, unbreaking: 3 }),
      it(1, "trident", 1, { loyalty: 2, unbreaking: 3 }),
      it(2, "iron_sword", 1, { sharpness: 2, unbreaking: 3 }),
      it(3, "water_bucket"),
      it(4, "golden_apple", 6),
      it(5, "wind_charge", 8),
      it(6, "ender_pearl", 4),
      it(7, "cooked_salmon", 32),
      it(8, "water_bucket"),
      pot(9, POTION.SPEED_LONG, false),
      pot(10, POTION.REGEN, false),
      it(11, "golden_apple", 4),
      it(12, "wind_charge", 8),
      it(13, "ender_pearl", 2),
      it(14, "turtle_helmet"),
      it(15, "dried_kelp", 32),
      pot(16, POTION.SPEED_LONG, false),
      pot(17, POTION.REGEN, false),
      it(18, "snowball", 16),
    ],
    effects: [SAT],
    rules: { ffa: true, water: true, preferMap: "colosseum" },
  },
  {
    id: "ranger",
    name: "Ranger",
    icon: "textures/items/crossbow_standby",
    category: "practice",
    role: "Crossbow Skirmisher",
    perk: "fleetfoot",
    since: "2.7.0",
    desc: "Piercing + multishot crossbows, tipped arrows (Slowness, Weakness), iron armour. Ranged hits give a burst of Speed.",
    armor: armor("iron", { projectile_protection: 2, unbreaking: 3 }),
    items: [
      it(0, "crossbow", 1, { quick_charge: 3, piercing: 3, unbreaking: 3 }),
      it(1, "crossbow", 1, { multishot: 1, quick_charge: 1, unbreaking: 3 }),
      it(2, "iron_axe", 1, { unbreaking: 3 }),
      it(3, "wind_charge", 8),
      it(4, "golden_apple", 5),
      it(5, "ender_pearl", 3),
      it(6, "spyglass"),
      it(7, "cooked_chicken", 32),
      it(8, "arrow", 64),
      it(9, "arrow", 64),
      tipped(10, POTION.SLOWNESS, 16, "Arrow of Slowness"),
      tipped(11, POTION.WEAKNESS, 16, "Arrow of Weakness"),
      pot(12, POTION.SPEED_LONG, false),
      pot(13, POTION.REGEN, false),
      it(14, "golden_apple", 3),
      it(15, "wind_charge", 8),
      it(16, "ender_pearl", 2),
      it(17, "web", 2),
      it(18, "snowball", 16),
    ],
    effects: [SAT],
    rules: { ffa: true, preferMap: "forest" },
  },
  // ============================== V2.8 kits ================================
  {
    // V2.8 CART PVP (community "cart PvP"): lay a rail, drop a TNT minecart on
    // it and set it off - a Flame arrow, an activator rail + redstone torch,
    // or just ram it. Kill credit goes to whoever lit / placed the cart
    // (blastcredit.js); leftover carts are swept (cartpvp.js). FFA blasts only
    // break player-placed blocks; duel arenas are rebuilt after every match.
    id: "cart",
    name: "Cart PvP",
    icon: "textures/items/minecart_tnt",
    category: "practice",
    role: "Rail Demolitionist",
    since: "2.8.0",
    desc: "TNT minecarts, rails and a Flame bow. Lay track, drop a cart and light it under your enemy. Blast Protection keeps you in the fight.",
    armor: { ...armor("diamond", { blast_protection: 3, unbreaking: 3 }), legs: { id: "minecraft:diamond_leggings", ench: { protection: 2, unbreaking: 3 } } },
    items: [
      it(0, "diamond_sword", 1, { sharpness: 1, unbreaking: 3 }),
      it(1, "bow", 1, { flame: 1, unbreaking: 3 }),
      it(2, "tnt_minecart", 8),
      it(3, "rail", 64),
      it(4, "activator_rail", 16),
      it(5, "redstone_torch", 16),
      it(6, "golden_apple", 6),
      it(7, "cobblestone", 64),
      it(8, "wind_charge", 8),
      it(9, "arrow", 64),
      it(10, "tnt_minecart", 8),
      it(11, "golden_rail", 16),
      it(12, "ender_pearl", 4),
      it(13, "water_bucket"),
      it(14, "diamond_pickaxe", 1, { efficiency: 3, unbreaking: 3 }),
      it(15, "cooked_beef", 32),
      pot(16, POTION.FIRE_RES_LONG, false),
      pot(17, POTION.REGEN, false),
      it(18, "cobblestone", 64),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, water: true, cart: true, preferMap: "citadel" },
  },
];

// =============================================================================
//  ANIMAL KITS — one rating ("animal"), your mob of choice.
//  Plain (unenchanted) diamond armour + diamond sword + spawn eggs of one
//  non-boss, non-overpowered mob. Verified against vanilla 1.26.32 item ids
//  (tools/validate.mjs). Your own mobs never hurt you; kills they get are
//  credited to you. Wolves are tamed to you on spawn. Hostile mobs pick the
//  closest target themselves (no stable API to aim them), but your mobs can
//  never damage you. Mobs get Fire Resistance (arenas are at permanent noon).
//  Excluded on purpose: bosses (warden, wither, ender dragon, elder guardian)
//  and mobs that are overpowered, explosive, flying, splitting or griefing in
//  small arenas (iron golem, ravager, evoker, vindicator, piglin brute,
//  creeper, ghast, happy ghast, blaze, breeze, shulker, phantom, vex, hoglin,
//  zoglin, wither skeleton, creaking, slime, magma cube) and mobs that are
//  passive or only neutral at noon (spiders, bees, polar bears, llamas...).
// =============================================================================
export const ANIMALS = [
  { id: "wolf", name: "Wolf", desc: "Tamed to you: attacks whatever you attack." },
  { id: "zombie", name: "Zombie", desc: "Slow, steady melee pressure." },
  { id: "husk", name: "Husk", desc: "Desert zombie: its hits cause Hunger." },
  { id: "drowned", name: "Drowned", desc: "Zombie that swims fast in water." },
  { id: "zombie_villager", name: "Zombie Villager", desc: "Classic zombie, a bit tougher." },
  { id: "skeleton", name: "Skeleton", desc: "Ranged arrow support." },
  { id: "stray", name: "Stray", desc: "Arrows of Slowness." },
  { id: "bogged", name: "Bogged", desc: "Poison arrows, fires slower." },
  { id: "parched", name: "Parched", desc: "Weakness arrows from the desert." },
  { id: "pillager", name: "Pillager", desc: "Crossbow sniper." },
  { id: "witch", name: "Witch", desc: "Throws Slowness, Poison and Harming." },
  { id: "silverfish", name: "Silverfish", desc: "Tiny, fast and annoying." },
  { id: "endermite", name: "Endermite", desc: "Tiny, fast biter." },
].map((a) => ({ ...a, icon: `textures/items/spawn_eggs/spawn_egg_${a.id}` }));
export const ANIMAL_IDS = ANIMALS.map((a) => a.id);
export const DEFAULT_ANIMAL = "wolf";
export const animalById = (id) => ANIMALS.find((a) => a.id === id);
export const spawnEggOf = (animalId) => `minecraft:${animalId}_spawn_egg`;

/** @type {Kit[]} */
export const SPECIAL_KITS = [
  {
    id: "trapper",
    name: "Trapper",
    icon: "textures/items/redstone_dust",
    category: "special",
    page: "trapper",
    role: "Trap Engineer",
    desc: "Build, dig and wire traps. Your changes last until you die, then the arena heals.",
    armor: armor("diamond", P(2)),
    items: [
      it(0, "diamond_sword", 1, { sharpness: 2, unbreaking: 3 }),
      it(1, "diamond_pickaxe", 1, { efficiency: 4, unbreaking: 3 }),
      it(2, "cobblestone", 64),
      it(3, "web", 8),
      it(4, "wind_charge", 8),
      it(5, "lava_bucket"),
      it(6, "water_bucket"),
      it(7, "golden_apple", 6),
      it(8, "oak_planks", 64),
      it(9, "sticky_piston", 4),
      it(10, "piston", 4),
      it(11, "redstone", 32),
      it(12, "redstone_torch", 8),
      it(13, "lever", 4),
      it(14, "stone_pressure_plate", 6),
      it(15, "tripwire_hook", 4),
      it(16, "string", 16),
      it(17, "dispenser", 2),
      it(18, "arrow", 32),
      it(19, "trapdoor", 6),
      it(20, "ladder", 16),
      it(21, "scaffolding", 16),
      it(22, "powder_snow_bucket"),
      it(23, "diamond_axe", 1, { efficiency: 3, unbreaking: 3 }),
      it(24, "shield", 1, { unbreaking: 3 }),
      it(25, "ender_pearl", 2),
      it(26, "cooked_beef", 32),
      it(27, "observer", 4),
      it(28, "repeater", 4),
      // V2.2: more redstone (all vanilla, no experiments).
      it(29, "comparator", 2),
      it(30, "stone_button", 4),
      it(31, "target", 2),
      it(32, "redstone_block", 2),
      // V2.4: sand (falls - its landing cell is journaled too) and netherrack.
      it(33, "sand", 64),
      it(34, "netherrack", 64),
    ],
    effects: [SAT],
    rules: { ffa: true, build: true, water: true, trapper: true, preferMap: "forest" },
  },
  {
    id: "animal",
    name: "Animal Kit",
    icon: "textures/items/spawn_eggs/spawn_egg_wolf",
    category: "special",
    page: "animal",
    role: "Beast Tamer",
    desc: "Plain diamond armour, diamond sword and spawn eggs of the mob you pick.",
    armor: armor("diamond", undefined),
    items: [
      it(0, "diamond_sword"),
      // slot 1: spawn eggs of the chosen mob (added by kitapply.js)
      it(2, "wind_charge", 4),
      it(8, "cooked_beef", 16),
    ],
    effects: [SAT],
    rules: { ffa: true, animal: true, preferMap: "colosseum" },
  },
];

export const ALL_KITS = [...KITS, ...SPECIAL_KITS];

/**
 * V2.8 OG NETHERITE: the NethOP kit EXACTLY as it was up to V2.7.1, kept for
 * the 60 s OG NETHERITE event (everyone in the arena gets it, unrated). Its id
 * stays identifiable and it is NOT in ALL_KITS: no menu, no rating, no layout
 * editor, no kit stats. getKit() does NOT know it (it validates ids for
 * menus, admin tools and imports); fightKit() resolves it for kit application.
 */
export const OG_NETHERITE_KIT_ID = "nethop_og";
/** @type {Kit} */
export const NETHOP_OG = {
  id: OG_NETHERITE_KIT_ID,
  name: "OG NETHERITE",
  icon: "textures/items/netherite_sword",
  category: "event",
  role: "Netherite Brawler (original)",
  desc: "The original NethOP loadout (up to V2.7.1). Event only, never rated.",
  armor: netherite(),
  offhand: { id: "minecraft:totem_of_undying" },
  items: [
    it(0, "netherite_sword", 1, { sharpness: 5, fire_aspect: 2, unbreaking: 3 }),
    it(1, "ender_pearl", 16),
    it(2, "golden_apple", 32),
    it(3, "experience_bottle", 32),
    pot(4, POTION.STRENGTH_II),
    pot(5, POTION.SPEED_II),
    pot(6, POTION.FIRE_RES_LONG),
    ...potRange(7, 8, POTION.HEALING_II),
    it(9, "wind_charge", 16),
    ...itemRange(10, 12, "totem_of_undying"),
    pot(13, POTION.STRENGTH_II),
    pot(14, POTION.SPEED_II),
    ...potRange(15, 35, POTION.HEALING_II),
  ],
  effects: [SAT],
  rules: { ffa: true, event: true },
};

/**
 * @param {string} id
 * @returns {Kit|undefined}
 */
export function getKit(id) {
  return ALL_KITS.find((k) => k.id === id) ?? (typeof id === "string" && id.startsWith("ck_") ? customResolver?.(id) : undefined);
}

/** V2.12 Custom Kits: customkits.js registers the lookup of ADMIN-approved kits (no import cycle). */
let customResolver;
export function setCustomKitResolver(fn) {
  customResolver = fn;
}

/**
 * V2.8: kit lookup for what a player is actually fighting with: every normal
 * kit plus the event-only loan kit (OG NETHERITE).
 * @param {string} id
 * @returns {Kit|undefined}
 */
export function fightKit(id) {
  return id === OG_NETHERITE_KIT_ID ? NETHOP_OG : getKit(id);
}

export const KIT_IDS = ALL_KITS.map((k) => k.id);
/** V2.7: the kits added in V2.7 (Assassin, Paladin, Berserker, Tidecaller, Ranger). */
export const V27_KIT_IDS = ALL_KITS.filter((k) => k.since === "2.7.0").map((k) => k.id);
export const FFA_KITS = ALL_KITS.filter((k) => k.rules.ffa !== false);

/**
 * V2.8 kit menu groups. MAIN KITS = the MCTiers gamemodes (the ranked tier
 * ladder); EXTRA KITS = every other kit (practice styles, V2.7 role kits,
 * V2.8 kits, Trapper, Animal). Ids, ratings and saved data are unchanged.
 * @param {Kit} k
 * @returns {"main"|"extra"|"custom"}
 */
export function kitGroup(k) {
  return k.category === "tier" ? "main" : k.category === "custom" ? "custom" : "extra";
}
export const KIT_GROUPS = {
  main: { label: "§6§lMain Kits", sub: "§8MCTiers gamemodes (tier ladder)", icon: "textures/items/diamond_sword" },
  extra: { label: "§2§lExtra Kits", sub: "§8Practice, role kits, Trapper, Animal...", icon: "textures/items/blaze_rod" },
  // V2.12: ADMIN-approved custom kits (FFA, unrated)
  custom: { label: "§d§lCustom Kits", sub: "§8Approved by the ADMIN · FFA · no Elo", icon: "textures/items/book_enchanted" },
};
/** V2.8: the kits added in V2.8. */
export const V28_KIT_IDS = ALL_KITS.filter((k) => k.since === "2.8.0").map((k) => k.id);

/** Which kit-menu page a kit belongs to. */
export function kitPage(k) {
  return k.page ?? "normal";
}

/** Short equipment preview for menus, e.g. "Diamond P2 · Sword S2 · 8 Wind". */
export function kitPreview(k) {
  const parts = [];
  const chest = k.armor?.chest;
  if (chest) {
    const mat = chest.id.replace("minecraft:", "").split("_")[0];
    const prot = chest.ench?.protection;
    parts.push(`${mat[0].toUpperCase()}${mat.slice(1)}${prot ? ` P${prot}` : ""}`);
  } else parts.push("No armour");
  // V2.7: tridents / crossbows lead when they are the kit's main weapon (slot 0).
  const lead = k.items.find((i) => i.slot === 0 && /:(trident|crossbow)$/.test(i.id));
  const weapon = k.items.find((i) => i.id === "minecraft:mace") ?? k.items.find((i) => /_spear$/.test(i.id)) ?? lead ?? k.items.find((i) => /_(sword|axe)$|:bow$/.test(i.id));
  if (weapon) parts.push(weapon.id.replace("minecraft:", "").replace(/_/g, " "));
  const wind = k.items.filter((i) => i.id === "minecraft:wind_charge").reduce((n, i) => n + i.count, 0);
  if (wind) parts.push(`${wind} wind`);
  if (k.perk) parts.push("perk");
  if (k.rules.maceVariants || k.rules.spearVariants) parts.push("elytra variants");
  else if (k.rules.elytra) parts.push("elytra");
  return parts.join(" · ");
}
