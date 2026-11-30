// =============================================================================
//  V2.8 bow damage x2.5. Bedrock has no stable way to change an arrow's base
//  damage, so arrows are marked when they spawn (the shooter is still holding
//  the bow that tick) and the hit is scaled in combat.js's beforeEvents
//  entityHurt (CONFIG.combat.bowDamageMult). Crossbow bolts are left alone.
// =============================================================================
import { world, Player, EquipmentSlot } from "@minecraft/server";
import { CONFIG } from "./config.js";

export const BOW_PROP = "tpvp:bow";

/** Pure: the scaled damage of a bow arrow hit. */
export function bowDamage(base, mult = CONFIG.combat.bowDamageMult) {
  if (!(typeof base === "number") || !Number.isFinite(base) || base <= 0) return base;
  const m = typeof mult === "number" && Number.isFinite(mult) && mult > 0 ? mult : 1;
  return base * m;
}

/** Was this projectile shot from a bow by a player? */
export function isBowArrow(projectile) {
  try {
    return !!projectile && projectile.typeId === "minecraft:arrow" && projectile.getDynamicProperty(BOW_PROP) === true;
  } catch {
    return false;
  }
}

/** Scale a beforeEvents.entityHurt event when the hit came from a bow arrow. */
export function applyBowDamage(ev) {
  if (!isBowArrow(ev.damageSource?.damagingProjectile)) return false;
  ev.damage = bowDamage(ev.damage);
  return true;
}

world.afterEvents.entitySpawn.subscribe((ev) => {
  const e = ev.entity;
  try {
    if (e.typeId !== "minecraft:arrow") return;
    const owner = e.getComponent("minecraft:projectile")?.owner;
    if (!(owner instanceof Player)) return;
    const held = owner.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Mainhand)?.typeId;
    if (held === "minecraft:bow") e.setDynamicProperty(BOW_PROP, true);
  } catch {}
});
