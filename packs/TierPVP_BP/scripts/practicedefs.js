// =============================================================================
//  Practice opponents: types and difficulties (pure — unit tested in Node, and
//  read by tools/gen-entities.mjs to generate the entity JSON files).
//
//  What is (and is not) possible on Minecraft Education 26.32 with stable APIs:
//    * There is no "fake player" API (SimulatedPlayer lives in the
//      @minecraft/server-gametest module, which is not available to
//      Education worlds). Real autonomous player bots are NOT possible.
//    * What IS possible: custom data-driven mobs (stable, no experiments)
//      that look like players / zombies, wear real enchanted armour, use the
//      vanilla melee / ranged AI, plus a script "brain" layered on top that
//      adds PvP behaviour: strafing, jump-crits, W-tap spacing, healing with
//      pots / gapples, ender-pearl style gap closing, totem pops and a boss
//      ground-slam. That is what these definitions describe.
// =============================================================================

/**
 * @typedef {object} Difficulty
 * @property {string} id
 * @property {string} name
 * @property {string} color
 * @property {number} damage       melee damage per hit before the player's armour (half-hearts)
 * @property {number} arrowDamage  arrow damage before armour
 * @property {number} attackInterval seconds between melee swings (vanilla AI cooldown)
 * @property {number} speed        movement speed (player walk ~0.1 base, sprint-ish 0.13+ for mobs ~0.3)
 * @property {number} strafe       chance per AI step to start strafing when close (0..1)
 * @property {number} crit         chance per AI step to jump for a critical hit (0..1)
 * @property {number} wtap         chance to back off after landing a hit (spacing / W-tap)
 * @property {number} heals        self-heals (pots / gapples) per life
 * @property {number} totems       totems of undying (boss only)
 * @property {boolean} pearl       may "pearl" to a player who runs away
 * @property {boolean} slam        boss ground slam ability
 * @property {number} kbResist     knockback resistance 0..1
 */

/** @type {Record<string, Difficulty>} */
export const DIFFICULTIES = {
  easy: { id: "easy", name: "Easy", color: "§a", damage: 3, arrowDamage: 3, attackInterval: 1.1, speed: 0.27, strafe: 0, crit: 0.05, wtap: 0, heals: 0, totems: 0, pearl: false, slam: false, kbResist: 0 },
  normal: { id: "normal", name: "Normal", color: "§e", damage: 5, arrowDamage: 4, attackInterval: 0.85, speed: 0.3, strafe: 0.25, crit: 0.15, wtap: 0.1, heals: 1, totems: 1, pearl: false, slam: false, kbResist: 0.1 },
  hard: { id: "hard", name: "Hard", color: "§6", damage: 7, arrowDamage: 6, attackInterval: 0.7, speed: 0.32, strafe: 0.45, crit: 0.3, wtap: 0.3, heals: 2, totems: 2, pearl: true, slam: true, kbResist: 0.25 },
  nightmare: { id: "nightmare", name: "Nightmare", color: "§c", damage: 9, arrowDamage: 7, attackInterval: 0.6, speed: 0.34, strafe: 0.6, crit: 0.45, wtap: 0.45, heals: 3, totems: 3, pearl: true, slam: true, kbResist: 0.4 },
};
export const DIFFICULTY_IDS = Object.keys(DIFFICULTIES);

/**
 * @typedef {object} BotType
 * @property {string} id
 * @property {string} entity        entity identifier
 * @property {string} name
 * @property {string} icon          menu icon (vanilla texture path)
 * @property {string} desc
 * @property {"boss"|"strafe"|"brute"|"archer"|"healer"} style
 * @property {number} skin          index into the client render controller skin array
 * @property {Record<string, number>} health  max health per difficulty
 * @property {number} damageMult    multiplier on the difficulty's damage
 * @property {number} armorFactor   conservative fraction of raw damage that gets through its armour (totem check)
 * @property {string} kit           recommended player kit
 * @property {"melee"|"ranged"} attack
 * @property {{slot:string, item:string, ench?:Record<string,number>}[]} gear  equipment (loot table)
 * @property {string} [offhand]     offhand item given by script
 * @property {number} [scale]       model scale
 */

/** @type {Record<string, BotType>} */
export const BOT_TYPES = {
  boss: {
    id: "boss",
    entity: "tpvp:netherite_boss",
    name: "Netherite Boss",
    icon: "textures/items/netherite_chestplate",
    desc: "Full netherite, totems, gapples, ground slam.",
    style: "boss",
    skin: 0,
    health: { easy: 40, normal: 60, hard: 80, nightmare: 100 },
    damageMult: 1.25,
    armorFactor: 0.3,
    kit: "nethop",
    attack: "melee",
    gear: [
      { slot: "head", item: "minecraft:netherite_helmet", ench: { protection: 2 } },
      { slot: "chest", item: "minecraft:netherite_chestplate", ench: { protection: 2 } },
      { slot: "legs", item: "minecraft:netherite_leggings", ench: { protection: 2 } },
      { slot: "feet", item: "minecraft:netherite_boots", ench: { protection: 2 } },
      { slot: "mainhand", item: "minecraft:netherite_sword", ench: { sharpness: 3 } },
    ],
    offhand: "minecraft:totem_of_undying",
    scale: 1.1,
  },
  sword: {
    id: "sword",
    entity: "tpvp:bot_sword",
    name: "Sword Duelist",
    icon: "textures/items/diamond_sword",
    desc: "Strafes, crits and W-taps like a sword main.",
    style: "strafe",
    skin: 1,
    health: { easy: 20, normal: 24, hard: 30, nightmare: 40 },
    damageMult: 1,
    armorFactor: 0.32,
    kit: "sword",
    attack: "melee",
    gear: [
      { slot: "head", item: "minecraft:diamond_helmet" },
      { slot: "chest", item: "minecraft:diamond_chestplate" },
      { slot: "legs", item: "minecraft:diamond_leggings" },
      { slot: "feet", item: "minecraft:diamond_boots" },
      { slot: "mainhand", item: "minecraft:diamond_sword", ench: { sharpness: 1 } },
    ],
  },
  axe: {
    id: "axe",
    entity: "tpvp:bot_axe",
    name: "Axe Brute",
    icon: "textures/items/diamond_axe",
    desc: "Slow, tanky, hits hard. Don't trade hits.",
    style: "brute",
    skin: 2,
    health: { easy: 26, normal: 32, hard: 40, nightmare: 50 },
    damageMult: 1.35,
    armorFactor: 0.32,
    kit: "axe",
    attack: "melee",
    gear: [
      { slot: "head", item: "minecraft:iron_helmet" },
      { slot: "chest", item: "minecraft:diamond_chestplate" },
      { slot: "legs", item: "minecraft:diamond_leggings" },
      { slot: "feet", item: "minecraft:iron_boots" },
      { slot: "mainhand", item: "minecraft:diamond_axe" },
    ],
  },
  archer: {
    id: "archer",
    entity: "tpvp:bot_archer",
    name: "Archer",
    icon: "textures/items/bow_standby",
    desc: "Keeps distance and shoots. Close the gap!",
    style: "archer",
    skin: 3,
    health: { easy: 16, normal: 20, hard: 24, nightmare: 30 },
    damageMult: 1,
    armorFactor: 0.6,
    kit: "archer",
    attack: "ranged",
    gear: [
      { slot: "head", item: "minecraft:chainmail_helmet" },
      { slot: "chest", item: "minecraft:chainmail_chestplate" },
      { slot: "legs", item: "minecraft:chainmail_leggings" },
      { slot: "feet", item: "minecraft:chainmail_boots" },
      { slot: "mainhand", item: "minecraft:bow" },
    ],
  },
  pot: {
    id: "pot",
    entity: "tpvp:bot_pot",
    name: "Pot Healer",
    icon: "textures/items/potion_bottle_splash_heal",
    desc: "Heals with splash pots when low. Combo it fast.",
    style: "healer",
    skin: 4,
    health: { easy: 20, normal: 24, hard: 28, nightmare: 34 },
    damageMult: 1,
    armorFactor: 0.32,
    kit: "nodebuff",
    attack: "melee",
    gear: [
      { slot: "head", item: "minecraft:diamond_helmet" },
      { slot: "chest", item: "minecraft:diamond_chestplate" },
      { slot: "legs", item: "minecraft:diamond_leggings" },
      { slot: "feet", item: "minecraft:diamond_boots" },
      { slot: "mainhand", item: "minecraft:diamond_sword" },
    ],
  },
};
export const BOT_TYPE_IDS = Object.keys(BOT_TYPES);
export const BOT_ENTITY_IDS = BOT_TYPE_IDS.map((id) => BOT_TYPES[id].entity);

/** Skin textures used by the shared client render controller (index = BotType.skin). */
export const BOT_SKINS = ["textures/entity/zombie/zombie", "textures/entity/steve", "textures/entity/zombie/husk", "textures/entity/alex", "textures/entity/steve"];

export function botTypeByEntity(typeId) {
  return BOT_TYPES[BOT_TYPE_IDS.find((id) => BOT_TYPES[id].entity === typeId) ?? ""];
}

/**
 * Melee damage a bot deals per hit (before the victim's armour).
 * @param {BotType} type
 * @param {Difficulty} diff
 * @param {boolean} crit   bot was falling (jump-crit) when it hit
 * @param {number} damagePct admin setting, 100 = default
 */
export function botHitDamage(type, diff, crit = false, damagePct = 100) {
  const base = diff.damage * type.damageMult * (crit ? 1.5 : 1) * (damagePct / 100);
  return Math.max(0.5, Math.round(base * 10) / 10);
}

/**
 * Would this hit kill the bot? The before-hurt event may report damage
 * before armour, so a deliberately generous "pass-through" factor is used:
 * the totem pops on any hit that MIGHT be lethal (never too late). Damage
 * that ignores armour (potions, fire, void...) passes `bypassArmor`.
 */
export function wouldBeLethal(rawDamage, currentHealth, type, bypassArmor = false) {
  return rawDamage * (bypassArmor ? 1 : type.armorFactor) >= currentHealth;
}

/** Gear presets players can pick for their opponent ("default" = the type's own gear). */
export const GEAR_PRESETS = ["default", "iron", "diamond", "netherite"];

/**
 * Equipment commands for a gear preset (run on the bot with /replaceitem).
 * @returns {{slot:string, item:string}[]}
 */
export function gearItems(type, preset) {
  if (!GEAR_PRESETS.includes(preset) || preset === "default") return [];
  const weapon = type.attack === "ranged" ? "bow" : type.style === "brute" ? `${preset}_axe` : `${preset}_sword`;
  return [
    { slot: "slot.armor.head", item: `${preset}_helmet` },
    { slot: "slot.armor.chest", item: `${preset}_chestplate` },
    { slot: "slot.armor.legs", item: `${preset}_leggings` },
    { slot: "slot.armor.feet", item: `${preset}_boots` },
    { slot: "slot.weapon.mainhand", item: weapon },
  ];
}

/** Main-hand item a bot holds with a given preset. */
export function weaponOf(type, preset) {
  const custom = gearItems(type, preset).find((g) => g.slot === "slot.weapon.mainhand");
  if (custom) return custom.item;
  return (type.gear.find((g) => g.slot === "mainhand")?.item ?? "minecraft:air").replace("minecraft:", "");
}

/** "§6Hard" */
export function difficultyLabel(diffId) {
  const d = DIFFICULTIES[diffId] ?? DIFFICULTIES.normal;
  return `${d.color}${d.name}`;
}
