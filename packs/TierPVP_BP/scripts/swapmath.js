// =============================================================================
//  Attribute-swap math (pure — unit tested in Node).
//
//  How Java does it (1.9+ combat, still present in Java 26.x):
//    * The client sends "hotbar slot changed" and "attack" in the same tick.
//    * The server has not refreshed the attribute modifiers yet, so the hit
//      uses the ATTACK DAMAGE + ATTACK SPEED (cooldown charge) of the item you
//      were holding before the swap...
//    * ...but enchantments and item behaviour (Breach, Density, Wind Burst,
//      mace smash bonus, axe shield-disable, Fire Aspect, Knockback) are read
//      from the item actually in your hand = the item you swapped TO.
//
//  Bedrock already applies the "to" item fully (its own base damage + its
//  enchants + its behaviour). To mirror Java we correct the base damage:
//      delta = baseDamage(from) * chargeMultiplier(from) - baseDamage(to)
//  Charge works like Java's attack-strength scale: 0.2 + 0.8 * c^2, where c is
//  how long you held the "from" item relative to its Java cooldown.
// =============================================================================

/** Bedrock base attack damage per item (half-hearts). Unknown items = fist (1). */
export const BASE_DAMAGE = {
  "minecraft:wooden_sword": 5,
  "minecraft:golden_sword": 5,
  "minecraft:stone_sword": 6,
  "minecraft:copper_sword": 6,
  "minecraft:iron_sword": 7,
  "minecraft:diamond_sword": 8,
  "minecraft:netherite_sword": 9,
  "minecraft:wooden_axe": 4,
  "minecraft:golden_axe": 4,
  "minecraft:stone_axe": 5,
  "minecraft:copper_axe": 5,
  "minecraft:iron_axe": 6,
  "minecraft:diamond_axe": 7,
  "minecraft:netherite_axe": 8,
  "minecraft:wooden_pickaxe": 2,
  "minecraft:stone_pickaxe": 3,
  "minecraft:iron_pickaxe": 4,
  "minecraft:diamond_pickaxe": 5,
  "minecraft:netherite_pickaxe": 6,
  "minecraft:wooden_shovel": 2,
  "minecraft:stone_shovel": 3,
  "minecraft:iron_shovel": 4,
  "minecraft:diamond_shovel": 5,
  "minecraft:netherite_shovel": 6,
  "minecraft:trident": 9,
  "minecraft:mace": 6,
  "minecraft:wooden_spear": 2,
  "minecraft:golden_spear": 2,
  "minecraft:stone_spear": 3,
  "minecraft:copper_spear": 3,
  "minecraft:iron_spear": 4,
  "minecraft:diamond_spear": 5,
  "minecraft:netherite_spear": 6,
};

/**
 * Ticks to fully charge an attack in Java (20 / attackSpeed).
 * Used only for the "from" item: you must have held it long enough.
 */
export const CHARGE_TICKS = {
  sword: 13, // 1.6 attack speed
  axe_wood: 25, // 0.8
  axe_iron: 23, // 0.9
  axe: 20, // 1.0 (diamond / netherite / gold)
  pickaxe: 17, // 1.2
  shovel: 20, // 1.0
  trident: 19, // 1.1
  mace: 34, // 0.6
  spear: 20,
  other: 5, // fist / blocks / potions: 4.0
};

export function chargeTicksFor(typeId) {
  const id = typeId ?? "";
  if (id.endsWith("_sword")) return CHARGE_TICKS.sword;
  if (id.endsWith("_axe")) {
    if (id.includes("wooden") || id.includes("stone") || id.includes("copper")) return CHARGE_TICKS.axe_wood;
    if (id.includes("iron")) return CHARGE_TICKS.axe_iron;
    return CHARGE_TICKS.axe;
  }
  if (id.endsWith("_pickaxe")) return CHARGE_TICKS.pickaxe;
  if (id.endsWith("_shovel")) return CHARGE_TICKS.shovel;
  if (id.endsWith("_spear")) return CHARGE_TICKS.spear;
  if (id === "minecraft:trident") return CHARGE_TICKS.trident;
  if (id === "minecraft:mace") return CHARGE_TICKS.mace;
  return CHARGE_TICKS.other;
}

export function baseDamageOf(typeId) {
  return BASE_DAMAGE[typeId ?? ""] ?? 1;
}

/** Java attack-strength damage scale. */
export function chargeMultiplier(heldTicks, chargeTicks) {
  const c = Math.max(0, Math.min(1, heldTicks / Math.max(1, chargeTicks)));
  return 0.2 + 0.8 * c * c;
}

/**
 * Damage correction for a swap-hit.
 * @param {string|undefined} fromId item held before the swap
 * @param {string|undefined} toId   item in hand when the hit landed
 * @param {number} fromHeldTicks    how long `from` was held before the swap
 * @param {boolean} allowPenalty    apply negative deltas (Java-faithful)
 * @returns {number} damage to add (can be negative)
 */
export function swapDamageDelta(fromId, toId, fromHeldTicks, allowPenalty = true) {
  if (!fromId || fromId === toId) return 0;
  const fromDmg = baseDamageOf(fromId) * chargeMultiplier(fromHeldTicks, chargeTicksFor(fromId));
  const delta = fromDmg - baseDamageOf(toId);
  if (delta < 0 && !allowPenalty) return 0;
  return Math.round(delta * 100) / 100;
}

/**
 * Was the hit inside the swap window?
 * @param {number} hitTick
 * @param {number} swapTick
 * @param {number} windowTicks
 */
export function inSwapWindow(hitTick, swapTick, windowTicks) {
  const d = hitTick - swapTick;
  return d >= 0 && d <= windowTicks;
}

/**
 * Slot-spam guard (V2.1): true when the player changed hotbar slot more than
 * `maxSwitches` times within the last `windowTicks` ticks (inclusive).
 * @param {number[]} changeTicks ticks of recent slot changes
 * @param {number} tick current tick
 */
export function isSlotSpam(changeTicks, tick, windowTicks, maxSwitches) {
  let n = 0;
  for (const c of changeTicks) if (tick - c >= 0 && tick - c <= windowTicks) n++;
  return n > maxSwitches;
}

/** Keep only slot-change ticks that can still matter for the spam guard. */
export function pruneSlotChanges(changeTicks, tick, windowTicks) {
  return changeTicks.filter((c) => tick - c <= windowTicks);
}
