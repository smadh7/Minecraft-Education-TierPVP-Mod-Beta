// =============================================================================
//  Giving kits and lobby items.
// =============================================================================
import { pactKitItems, pactKitArmor } from "./vowlogic.js";
import { system, ItemStack, EquipmentSlot, EnchantmentTypes, ItemLockMode, GameMode } from "@minecraft/server";
import { cmd } from "./util.js";
import { session } from "./state.js";
import { getKit, fightKit, spawnEggOf, animalById, DEFAULT_ANIMAL } from "./kits.js";
import { CONFIG } from "./config.js";
import { profileOf } from "./data.js";
import { variantItems, variantOf, layoutKey, resolveSlots, effectsToKeep, layoutSlotsFor, OFFHAND_SLOT } from "./loadout.js";
import { eventOwnsEffect } from "./eventhooks.js";
import { applyCape, isCapeItem } from "./cape.js";

/**
 * V2.6 (bug 10): how many Animal eggs a (re)fill gives. kitrules.js registers
 * the real budget (cap minus pets alive and hatching); without it, the full
 * CONFIG.kits.animalEggs. A hook, because kitrules.js already imports this file.
 * @type {((player: import("@minecraft/server").Player) => number) | undefined}
 */
let eggBudget;
/** @param {(player: import("@minecraft/server").Player) => number} fn */
export function setEggBudget(fn) {
  eggBudget = fn;
}
/** @internal tests only. */
export function _eggsFor(player) {
  return eggsFor(player);
}
function eggsFor(player) {
  if (!eggBudget) return CONFIG.kits.animalEggs;
  try {
    return eggBudget(player);
  } catch {
    return CONFIG.kits.animalEggs;
  }
}

/** V2.4: called with the player right before their inventory is wiped (the layout editor saves first). */
const beforeResetFns = [];
export function onBeforeInventoryReset(fn) {
  beforeResetFns.push(fn);
}
function runBeforeReset(player) {
  for (const fn of beforeResetFns) {
    try {
      fn(player);
    } catch (e) {
      console.warn(`[TierPvP] before-reset hook: ${e}`);
    }
  }
}

/**
 * Game mode a player gets. V2.4 bucket fix: before, EVERY player with the
 * admin build-mode tag kept their current mode, so an admin who came from
 * the lobby (Adventure) fought in Adventure mode - where Bedrock rejects
 * every block and bucket placement server-side (the liquid shows for one
 * tick, then vanishes and the bucket comes back). Now only an admin who is
 * actually in Creative (building) is left alone.
 */
export function shouldSetGameMode(current, wanted, isAdminTagged) {
  if (current === wanted) return false;
  if (isAdminTagged && current === GameMode.Creative) return false;
  return true;
}

/** Durability left on a freshly handed-out elytra: N seconds of gliding (+1, it stops at 1). */
export function elytraDurabilityLeft() {
  return CONFIG.kits.elytraSeconds + 1;
}

/** Build an ItemStack with optional enchantments / custom name. */
export function makeItem(id, count = 1, ench = undefined, name = undefined, extra = undefined) {
  const stack = new ItemStack(id, count);
  if (name) stack.nameTag = name;
  if (extra?.lore) {
    try {
      stack.setLore(extra.lore);
    } catch {}
  }
  if (extra?.durabilityLeft !== undefined) {
    try {
      const dur = stack.getComponent("minecraft:durability");
      if (dur) {
        const left = extra.durabilityLeft < 0 ? elytraDurabilityLeft() : extra.durabilityLeft;
        dur.damage = Math.max(0, dur.maxDurability - left);
      }
    } catch {}
  }
  if (ench) {
    const comp = stack.getComponent("minecraft:enchantable");
    if (comp) {
      for (const [eid, lvl] of Object.entries(ench)) {
        try {
          const type = EnchantmentTypes.get(eid);
          if (!type) continue;
          comp.addEnchantment({ type, level: Math.min(lvl, type.maxLevel) });
        } catch {
          // Incompatible enchant for this item — skip silently.
        }
      }
    }
  }
  return stack;
}

/** Wipe inventory, armor, effects, fire; full health & food. */
export function resetPlayer(player, gameMode = GameMode.Survival) {
  if (atZeroHealth(player)) return; // V2.12: never on a dying player
  runBeforeReset(player);
  // V2.13 elytra fix: any wipe cancels an elytra hand-out still waiting for its tick.
  try {
    const s = session(player);
    s.kitGive = (s.kitGive ?? 0) + 1;
  } catch {}
  try {
    player.getComponent("minecraft:inventory")?.container?.clearAll();
    const eq = player.getComponent("minecraft:equippable");
    if (eq) for (const slot of [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand]) eq.setEquipment(slot, undefined);
  } catch {}
  try {
    for (const e of player.getEffects()) player.removeEffect(e.typeId);
  } catch {}
  try {
    player.extinguishFire(false);
  } catch {}
  heal(player);
  try {
    if (shouldSetGameMode(player.getGameMode(), gameMode, player.hasTag("tpvp_admin"))) player.setGameMode(gameMode);
  } catch {}
  cmd("clear @s", player); // also clears the cursor slot
}

/** Effects to carry over a kill refill (see loadout.js effectsToKeep). */
function snapshotEffects(player, kit) {
  let list = [];
  try {
    list = player.getEffects().map((e) => ({ id: e.typeId, duration: e.duration, amplifier: e.amplifier }));
  } catch {}
  return effectsToKeep(list, { kitEffects: (kit.effects ?? []).map((e) => e.id), eventOwned: (id) => eventOwnsEffect(player, id) });
}

/** V2.12: at 0 HP = dying (the death event is queued). Never heal / refill / re-gamemode such a player. */
export function atZeroHealth(player) {
  try {
    const v = player.getComponent("minecraft:health")?.currentValue;
    return typeof v === "number" && v <= 0;
  } catch {
    return false;
  }
}

export function heal(player) {
  // V2.12: healing a player in the middle of their own death left them stuck
  // (respawn never completed) - the mutual-kill softlock.
  if (atZeroHealth(player)) return;
  try {
    player.getComponent("minecraft:health")?.resetToMaxValue();
  } catch {}
  cmd("effect @s saturation 1 255 true", player);
}

/**
 * Give a kit. Returns false if the kit doesn't exist.
 * @param {object} [opts]
 * @param {"ffa"|"duel"|"practice"} [opts.mode] items limited to other modes are skipped
 * @param {boolean} [opts.keepGlide] keep the elytra flight already used (farmed kill)
 * @param {string} [opts.animal] Animal kit: which mob's spawn eggs (defaults to the player's saved choice)
 * @param {boolean} [opts.keepEffects] V2.4 kill refill: potion effects keep their exact remaining time
 */
export function applyKit(player, kitId, opts = {}) {
  const kit = fightKit(kitId);
  if (!kit) return false;
  if (atZeroHealth(player)) return false; // V2.12: dying player - the respawn gives the kit / lobby items
  // V2.4: snapshot effects BEFORE the reset wipes them (kill refills only).
  const keep = opts.keepEffects ? snapshotEffects(player, kit) : [];
  resetPlayer(player, GameMode.Survival);
  const s = session(player);
  if (!opts.keepGlide) s.glideTicks = 0; // fresh elytra budget for this life / after a legit kill
  // V2.4: Mace variant (V2.4.1: + Spear variant) + the player's own layout
  // for this kit / variant.
  let profile;
  try {
    profile = profileOf(player);
  } catch {}
  const variant = variantOf(profile, kit);
  s.maceVariant = variant;
  // V2.11 HEAVY SACRIFICE (Spear kit only): Netherite Spear -> Diamond Spear, Sharpness -1.
  const items = pactKitItems(variantItems(kit, variant), profile, kit.id);
  const eggSlot = 1;
  // V2.8: the offhand is a layout slot (36): the kit's offhand item may have
  // been moved into the inventory, an offhand-capable item into the offhand.
  const { defaults: defaultSlots, offhandOk } = layoutSlotsFor(kit, items);
  const slotOf = resolveSlots(defaultSlots, profile?.layouts?.[layoutKey(kit.id, variant)], offhandOk);
  const to = (slot) => slotOf.get(slot) ?? slot;
  const inv = player.getComponent("minecraft:inventory")?.container;
  const eq = player.getComponent("minecraft:equippable");
  /** @type {{slot:number, stack:any}[]} V2.13: elytras are handed out one tick later (deliverKitElytra) */
  const elytras = [];

  if (kit.armor && eq) {
    const map = { head: EquipmentSlot.Head, chest: EquipmentSlot.Chest, legs: EquipmentSlot.Legs, feet: EquipmentSlot.Feet };
    const kitArmor = pactKitArmor(kit.armor, profile, kit.id); // V2.12 HEAVY SACRIFICE: legs + boots Protection IV
    for (const [k, slot] of Object.entries(map)) {
      const a = kitArmor[k];
      if (a) eq.setEquipment(slot, makeItem(a.id, 1, a.ench));
    }
  }
  if (kit.offhand) {
    const off = to(OFFHAND_SLOT);
    try {
      const stack = makeItem(kit.offhand.id, kit.offhand.count ?? 1, kit.offhand.ench);
      if (off === OFFHAND_SLOT) eq?.setEquipment(EquipmentSlot.Offhand, stack);
      else inv?.setItem(off, stack);
    } catch (e) {
      console.warn(`[TierPvP] kit ${kit.id}: cannot create the offhand item: ${e}`);
    }
  }

  for (const item of items) {
    if (item.modes && opts.mode && !item.modes.includes(opts.mode)) continue;
    const slot = to(item.slot);
    if (item.data !== undefined) {
      // Potions: aux data value via /replaceitem (stable API has no potion constructor).
      const slotArg = slot === OFFHAND_SLOT ? "slot.weapon.offhand 0" : slot < 9 ? `slot.hotbar ${slot}` : `slot.inventory ${slot - 9}`;
      cmd(`replaceitem entity @s ${slotArg} ${item.id} ${item.count} ${item.data}`, player);
      continue;
    }
    try {
      if (slot === OFFHAND_SLOT) {
        eq?.setEquipment(EquipmentSlot.Offhand, makeItem(item.id, item.count, item.ench, item.name, item));
        continue;
      }
      if (item.id === ELYTRA_ID) {
        // V2.13: built now (same name / lore / durability), written next tick - see deliverKitElytra.
        elytras.push({ slot, stack: makeItem(item.id, item.count, item.ench, item.name, item) });
        continue;
      }
      inv?.setItem(slot, makeItem(item.id, item.count, item.ench, item.name, item));
    } catch (e) {
      console.warn(`[TierPvP] kit ${kit.id}: cannot create ${item.id}: ${e}`);
    }
  }
  if (kit.rules.animal) {
    const animal = animalById(opts.animal ?? s.animal ?? DEFAULT_ANIMAL) ?? animalById(DEFAULT_ANIMAL);
    s.animal = animal.id;
    const eggs = eggsFor(player);
    try {
      if (eggs > 0) inv?.setItem(to(eggSlot), makeItem(spawnEggOf(animal.id), eggs, undefined, `§a${animal.name} Egg`, { lore: [`§7${animal.desc}`, "§7Your own mobs never hurt you."] }));
      else inv?.setItem(to(eggSlot), undefined);
    } catch (e) {
      console.warn(`[TierPvP] animal kit: cannot create ${animal.id} egg: ${e}`);
    }
  }
  for (const e of kit.effects ?? []) {
    try {
      player.addEffect(e.id, e.dur, { amplifier: e.amp, showParticles: false });
    } catch {}
  }
  // V2.4: potion effects from before the refill, exact remaining time + level.
  for (const e of keep) {
    try {
      player.addEffect(e.id, e.duration, { amplifier: e.amplifier, showParticles: true });
    } catch {}
  }
  try {
    player.selectedSlotIndex = 0;
  } catch {}
  if (elytras.length) {
    const job = { token: s.kitGive ?? 0, mode: s.mode, kitId: kit.id, chestId: kit.armor?.chest?.id, elytras };
    system.run(() => deliverKitElytra(player, job));
  }
  return true;
}

const ELYTRA_ID = "minecraft:elytra";

/**
 * V2.13 ELYTRA FIX. Before, the kit elytra was written in the same tick as the
 * whole kit hand-out: the script wipe (clearAll + every armour slot), the
 * `/clear @s` command, the Adventure -> Survival switch when coming from the
 * lobby, ~20 slot writes mixed with `/replaceitem` potion commands, a new
 * chestplate, and (joining FFA / a duel) a long teleport right after.
 * The server held the right items at once (every simulated test showed the
 * elytra in its slot). Players reported the elytra missing or not equipping
 * until they ate, changed slot or moved an item, which are the actions that
 * make the client resync its inventory. That points to the client not
 * receiving / applying that slot in the hand-out tick. The elytra is the one
 * kit item that is useless until the client agrees on TWO slots: it is
 * equipped by using it from the hotbar, which swaps it with the chestplate.
 * (This is the most likely cause from the code; it can't be confirmed without
 * the real client.)
 * Fix: the elytra is written ONE tick later, as its own change, after the
 * wipe, the game-mode switch and the teleport. The chestplate is written once
 * more in the same tick (the identical stack), so both slots of the swap
 * reach the client together. One call per hand-out: no loop, no polling.
 * Safe:
 *  - cancelled if anything wiped / re-gave the inventory in between (token),
 *    the player left / is dying, or the mode / kit changed;
 *  - never a duplicate: skipped when an elytra is already carried or worn;
 *  - never overwrites an item: the kit slot only when empty, otherwise the
 *    first free slot; a full inventory gets nothing (logged);
 *  - nothing else is touched (layouts, armour, inventory saving, Elo).
 * @param {any} player
 * @param {{token:number, mode?:string, kitId:string, chestId?:string, elytras:{slot:number, stack:any}[]}} job
 * @returns {number} elytras written
 */
export function deliverKitElytra(player, job) {
  try {
    if (!player?.isValid || atZeroHealth(player)) return 0;
    const s = session(player);
    if ((s.kitGive ?? 0) !== job.token || s.mode !== job.mode || (s.kitId !== undefined && job.mode !== "practice" && s.kitId !== job.kitId && s.eventKitId !== job.kitId)) return 0;
    const inv = player.getComponent("minecraft:inventory")?.container;
    const eq = player.getComponent("minecraft:equippable");
    if (!inv) return 0;
    let have = 0;
    for (let i = 0; i < inv.size; i++) if (inv.getItem(i)?.typeId === ELYTRA_ID) have++;
    try {
      if (eq?.getEquipment(EquipmentSlot.Chest)?.typeId === ELYTRA_ID) have++;
      if (eq?.getEquipment(EquipmentSlot.Offhand)?.typeId === ELYTRA_ID) have++;
    } catch {}
    let wrote = 0;
    for (const e of job.elytras.slice(have)) {
      let slot = e.slot >= 0 && e.slot < inv.size && !inv.getItem(e.slot) ? e.slot : -1;
      if (slot < 0) for (let i = 0; i < inv.size && slot < 0; i++) if (!inv.getItem(i)) slot = i;
      if (slot < 0) {
        console.warn(`[TierPvP] kit ${job.kitId}: inventory full, elytra not given to ${player.name}`);
        continue;
      }
      inv.setItem(slot, e.stack);
      wrote++;
    }
    // The other half of the swap: the chestplate the kit just put on, re-sent unchanged.
    try {
      const chest = eq?.getEquipment(EquipmentSlot.Chest);
      if (wrote && chest && job.chestId && chest.typeId === job.chestId) eq.setEquipment(EquipmentSlot.Chest, chest);
    } catch {}
    return wrote;
  } catch (e) {
    console.warn(`[TierPvP] elytra hand-out failed: ${e}`);
    return 0;
  }
}

// ---------------------------------------------------------------------------
//  Lobby hotbar
// ---------------------------------------------------------------------------
export const LOBBY_ITEMS = {
  duels: { slot: 0, id: "minecraft:diamond_sword", name: "§b§lDuels §r§7(use)" },
  ffa: { slot: 1, id: "minecraft:iron_axe", name: "§a§lFree For All §r§7(use)" },
  rejoin: { slot: 2, id: "minecraft:compass", name: "§e§lRejoin FFA §r§7(use)" },
  practice: { slot: 3, id: "minecraft:netherite_sword", name: "§d§lPractice vs AI §r§7(use)" },
  profile: { slot: 4, id: "minecraft:nether_star", name: "§6§lProfile & Leaderboards §r§7(use)" },
  afk: { slot: 5, id: "minecraft:cherry_sapling", name: "§d§lAFK Garden §r§7(use)" },
  hud: { slot: 6, id: "minecraft:spyglass", name: "§b§lStats HUD on/off §r§7(use)" },
  leave: { slot: 7, id: "minecraft:red_dye", name: "§c§lLeave Queue §r§7(use)" },
  help: { slot: 8, id: "minecraft:book", name: "§6§lQuests & Cosmetics §r§7/ §fHelp §r§7(use)" },
};

/** Map an item name back to a lobby menu action. */
export function lobbyActionFor(itemStack) {
  if (!itemStack?.nameTag) return undefined;
  for (const [action, def] of Object.entries(LOBBY_ITEMS)) if (def.name === itemStack.nameTag && def.id === itemStack.typeId) return action;
  return undefined;
}

/**
 * Items that exist only during a fight. Trapper / water kits empty and refill
 * buckets, so every bucket form is listed. Used by the lobby inventory guard.
 */
export const TEMP_FIGHT_ITEMS = [
  "minecraft:lava_bucket",
  "minecraft:water_bucket",
  "minecraft:powder_snow_bucket",
  "minecraft:bucket",
  "minecraft:cobblestone",
  "minecraft:obsidian",
  "minecraft:web",
  "minecraft:sticky_piston",
  "minecraft:piston",
  "minecraft:observer",
];

/** AFK garden "leave" clock (kept in sync with afk.js AFK_LEAVE_ITEM). */
const AFK_ITEM = { id: "minecraft:clock", name: "§e§lLeave AFK §r§7(use)" };

/**
 * May this item be in the inventory of a player in `mode`? Lobby: only the
 * lobby hotbar items. AFK: only the leave clock. Anything else (a kit item
 * that survived a death / logout, e.g. the Trapper's lava bucket) is removed.
 */
export function isAllowedOutsideFight(item, mode) {
  if (!item) return true;
  if (mode === "afk") return item.typeId === AFK_ITEM.id && item.nameTag === AFK_ITEM.name;
  return lobbyActionFor(item) !== undefined;
}

/**
 * V2.2 lobby inventory guard (Trapper lava-bucket bug). Every death /
 * logout / forfeit path already resets the inventory, but Bedrock can hand
 * an item back a few ticks AFTER the respawn (keepInventory restore, a
 * bucket use still in flight, the cursor slot). So players in the lobby or
 * AFK garden are re-checked shortly after arriving and then every second, and
 * anything that isn't a lobby item is deleted. Returns how many stacks were
 * removed. Admins in Creative are left alone.
 */
export function purgeFightItems(player, deep = false) {
  let removed = 0;
  try {
    if (player.hasTag("tpvp_admin") && player.getGameMode() === GameMode.Creative) return 0;
    const mode = session(player).mode;
    if (mode !== "lobby" && mode !== "afk") return 0;
    if (session(player).layoutEdit) return 0; // V2.4: the kit layout editor's items (inventory-locked, saved on any reset)
    const inv = player.getComponent("minecraft:inventory")?.container;
    if (inv) {
      for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (it && !isAllowedOutsideFight(it, mode)) {
          inv.setItem(i, undefined);
          removed++;
        }
      }
    }
    const eq = player.getComponent("minecraft:equippable");
    if (eq) {
      for (const slot of [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand]) {
        const cur = eq.getEquipment(slot);
        if (cur && !(slot === EquipmentSlot.Chest && isCapeItem(cur))) {
          eq.setEquipment(slot, undefined);
          removed++;
        }
      }
    }
    // deep (right after arriving): also the cursor slot / anything the
    // container API can't see, cleared by id with /clear.
    if (deep) for (const id of TEMP_FIGHT_ITEMS) if (cmd(`clear @s ${id.replace("minecraft:", "")}`, player)) removed++;
  } catch {}
  return removed;
}

export function giveLobbyItems(player) {
  if (atZeroHealth(player)) return; // V2.12: dying - the respawn gives them
  resetPlayer(player, GameMode.Adventure);
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return;
  const s = session(player);
  for (const [action, def] of Object.entries(LOBBY_ITEMS)) {
    if (action === "rejoin" && !s.lastFfa) continue;
    if (action === "leave" && !s.queueKit) continue;
    const stack = new ItemStack(def.id, 1);
    stack.nameTag = def.name;
    stack.lockMode = ItemLockMode.slot;
    stack.keepOnDeath = true;
    if (action === "rejoin" && s.lastFfa) stack.setLore([`§7${s.lastFfa.kitId} @ ${s.lastFfa.mapId}`]);
    inv.setItem(def.slot, stack);
  }
  try {
    player.selectedSlotIndex = 0;
  } catch {}
  applyCape(player, profileOf(player)); // V2.12 cosmetic cape (lobby / AFK only)
}
