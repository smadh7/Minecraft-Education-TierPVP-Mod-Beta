// =============================================================================
//  V2.12 CAPE cosmetic + the Piccolo statue (CAPED AURA quest) in the AFK garden.
//
//  The cape is a resource-pack ATTACHABLE (packs/TierPVP_RP/attachables/
//  tpvp_cape.json) on a custom wearable item `tpvp:cape` that sits in the
//  CHEST slot - in the lobby and the AFK garden only. That is the stable way
//  to draw something on every player model in Bedrock / Education 26.32:
//  scripts can't touch the vanilla (skin) cape, and a custom player
//  geometry would replace every skin. The swish is pure client animation
//  (animation controller: moving -> 2 s rest -> gentle swish loop), so it
//  costs the server nothing. Fights always start with resetPlayer(), which
//  clears the chest slot: the cape never reaches a fight and gives no armour.
//
//  The statue: blocks only (maps.js afkGarden), a couple of particles while
//  someone is in the garden (piggy-backs on the existing 1 s lobby loop - no
//  new tick loop), proximity = standing on the summit within 3 blocks.
// =============================================================================

import { ItemStack, ItemLockMode, EquipmentSlot } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { isValid, dim } from "./util.js";
import { CAPES, hasCape } from "./cosmetics.js";

export { CAPES, hasCape };
export const CAPE_ITEM = "tpvp:cape";

/** Statue position relative to the AFK garden centre (maps.js builds it there). */
export const PICCOLO = Object.freeze({ dx: 8, dz: 8, top: 3, near: 3 });

/** Is the cape switched on? Default ON once owned (p.cos.cape = "" turns it off). */
export function capeOn(p) {
  if (!hasCape(p)) return false;
  return p.cos.cape !== "";
}

/** Toggle (only for owners). @returns {boolean} the new state */
export function setCapeOn(p, on) {
  if (!hasCape(p)) return false;
  p.cos.cape = on ? "piccolo" : "";
  return on;
}

export function isCapeItem(item) {
  return item?.typeId === CAPE_ITEM;
}

/**
 * Put the cape on / take it off to match the profile and where the player is.
 * Lobby + AFK only; never touches any other chest item.
 */
export function applyCape(player, profile) {
  if (!isValid(player)) return;
  const mode = session(player).mode;
  const want = (mode === "lobby" || mode === "afk") && capeOn(profile);
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return;
    const cur = eq.getEquipment(EquipmentSlot.Chest);
    if (want && !cur) {
      const st = new ItemStack(CAPE_ITEM, 1);
      st.lockMode = ItemLockMode.slot;
      st.keepOnDeath = true; // V2.12: a lobby / AFK death (void, /kill) never drops it for someone else to pick up; fights clear the chest slot anyway
      eq.setEquipment(EquipmentSlot.Chest, st);
    } else if (!want && isCapeItem(cur)) eq.setEquipment(EquipmentSlot.Chest, undefined);
  } catch {}
}

/** Statue anchor (block centre of the statue column, summit level). */
export function piccoloSpot(center = CONFIG.world.afk) {
  return { x: center.x + PICCOLO.dx + 0.5, y: center.y + PICCOLO.top + 1, z: center.z + PICCOLO.dz + 0.5 };
}

/** Pure: is a player at `loc` standing next to Piccolo (on the summit, within `near` blocks)? */
export function nearPiccolo(loc, center = CONFIG.world.afk) {
  if (!loc || !Number.isFinite(loc.x) || !Number.isFinite(loc.y) || !Number.isFinite(loc.z)) return false;
  const s = piccoloSpot(center);
  const dy = loc.y - s.y;
  if (dy < -1.6 || dy > 3) return false;
  return (loc.x - s.x) ** 2 + (loc.z - s.z) ** 2 <= PICCOLO.near ** 2;
}

/** A soft aura round the statue (2 particles; called once a second while someone is AFK). */
export function piccoloAura(tick) {
  const s = piccoloSpot();
  const a = (tick / 20) * 1.3;
  try {
    dim().spawnParticle("minecraft:endrod", { x: s.x + Math.cos(a) * 1.1, y: s.y + 1 + (tick % 40) / 40, z: s.z + Math.sin(a) * 1.1 });
    dim().spawnParticle("minecraft:endrod", { x: s.x - Math.cos(a) * 1.1, y: s.y + 2 - (tick % 40) / 40, z: s.z - Math.sin(a) * 1.1 });
  } catch {}
}
