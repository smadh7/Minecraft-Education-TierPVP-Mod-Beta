// =============================================================================
//  Shared helpers.
// =============================================================================
import { world, system, Player } from "@minecraft/server";
import { FormCancelationReason } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { session } from "./state.js";

export const dim = () => world.getDimension(CONFIG.world.dimension);
export const now = () => system.currentTick;

export const PREFIX = "§8[§6Tier§ePvP§8]§r ";

/** Run a command, never throw. Returns true on success. */
export function cmd(command, source = undefined) {
  try {
    const r = (source ?? dim()).runCommand(command);
    return (r?.successCount ?? 0) > 0;
  } catch {
    return false;
  }
}

export function msg(player, text) {
  try {
    player.sendMessage(PREFIX + text);
  } catch {}
}

export function broadcast(text) {
  try {
    world.sendMessage(PREFIX + text);
  } catch {}
}

export function actionbar(player, text) {
  try {
    player.onScreenDisplay.setActionBar(text);
  } catch {}
}

export function title(player, main, sub = "", fadeIn = 0, stay = 20, fadeOut = 5) {
  try {
    player.onScreenDisplay.setTitle(main, { subtitle: sub, fadeInDuration: fadeIn, stayDuration: stay, fadeOutDuration: fadeOut });
    // V2.4: the top-right quest tracker shares the title channel - it waits
    // until this title is gone before it draws itself again.
    session(player).titleBusyUntil = system.currentTick + fadeIn + stay + fadeOut + 2;
  } catch {}
}

/** V2.4 quest tracker marker (three invisible colour codes; the RP moves such titles top-right). */
export const HUD_MARK = "§j§t§q";

/** Draw / clear the top-right quest tracker (resource pack ui/hud_screen.json). */
export function trackerTitle(player, text) {
  try {
    player.onScreenDisplay.setTitle(HUD_MARK + (text ?? ""), { fadeInDuration: 0, stayDuration: 200, fadeOutDuration: 0, subtitle: "" });
  } catch {}
}

/**
 * V2.4.1 Victory Flash prompt marker: the resource pack (ui/hud_screen.json,
 * "tpvp_flash_prompt") draws titles that carry it at the BOTTOM of the
 * screen, above the hotbar, instead of the big centre title.
 */
export const FLASH_MARK = "§j§f§p";

/** Show / refresh the bottom-screen flash prompt (short stay: it vanishes by itself if not refreshed). */
export function flashPromptTitle(player, text, stayTicks = 8) {
  try {
    player.onScreenDisplay.setTitle(FLASH_MARK + text, { fadeInDuration: 0, stayDuration: stayTicks, fadeOutDuration: 0, subtitle: "" });
    session(player).titleBusyUntil = system.currentTick + stayTicks + 1; // the quest tracker waits
  } catch {}
}

/** Hide the flash prompt now (an empty marker title is invisible) and let the quest tracker redraw. */
export function clearFlashPrompt(player) {
  try {
    player.onScreenDisplay.setTitle(FLASH_MARK, { fadeInDuration: 0, stayDuration: 1, fadeOutDuration: 0, subtitle: "" });
    const s = session(player);
    s.titleBusyUntil = 0;
    s.questHud = undefined;
  } catch {}
}

export function sound(player, id, pitch = 1, volume = 1) {
  try {
    player.playSound(id, { pitch, volume });
  } catch {}
}

/** @returns {Player|undefined} */
export function playerById(id) {
  return world.getAllPlayers().find((p) => p.id === id);
}

/** Case-insensitive lookup by name (exact match first, then prefix). */
export function playerByName(name) {
  const all = world.getAllPlayers();
  const n = name.toLowerCase().replace(/^@/, "").replace(/"/g, "");
  return all.find((p) => p.name.toLowerCase() === n) ?? all.find((p) => p.name.toLowerCase().startsWith(n));
}

export function isValid(entity) {
  try {
    return !!entity && entity.isValid;
  } catch {
    return false;
  }
}

export const center = (v) => ({ x: Math.floor(v.x) + 0.5, y: v.y, z: Math.floor(v.z) + 0.5 });
export const key = (x, y, z) => `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
export const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

export function teleport(player, loc, facing = undefined) {
  try {
    player.teleport(loc, { dimension: dim(), facingLocation: facing, keepVelocity: false });
  } catch {}
}

/** Seeded RNG (mulberry32) — map decoration is deterministic per seed. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Admins = operators or players tagged `tpvp_admin`. */
export function isAdmin(player) {
  try {
    if (player.hasTag(`${CONFIG.ns}_admin`)) return true;
    return player.playerPermissionLevel >= 2; // Operator
  } catch {
    return false;
  }
}

/**
 * Show a server-ui form, retrying while the player has chat / another screen
 * open (common when the menu is opened from a /command).
 * @template T
 * @param {Player} player
 * @param {{show:(p:Player)=>Promise<T>}} form
 * @returns {Promise<T|undefined>}
 */
export async function showForm(player, form, attempts = 40) {
  // V2.2: while a menu is open the lobby stats HUD stays quiet (no overlap).
  const s = session(player);
  s.formsOpen = (s.formsOpen ?? 0) + 1;
  try {
    for (let i = 0; i < attempts; i++) {
      if (!isValid(player)) return undefined;
      const res = /** @type {any} */ (await form.show(player));
      if (res?.canceled && res.cancelationReason === FormCancelationReason.UserBusy) {
        await system.waitTicks(5);
        continue;
      }
      return res;
    }
    return undefined;
  } finally {
    s.formsOpen = Math.max(0, (s.formsOpen ?? 1) - 1);
  }
}

export function fmtDelta(n) {
  return n >= 0 ? `§a+${n}` : `§c${n}`;
}

export function kd(k, d) {
  return d === 0 ? k.toFixed(2) : (k / d).toFixed(2);
}

/** V2.4: health as a fraction 0..1 (1 if unknown). */
export function healthFraction(player) {
  try {
    const h = player.getComponent("minecraft:health");
    return h && h.effectiveMax > 0 ? Math.max(0, Math.min(1, h.currentValue / h.effectiveMax)) : 1;
  } catch {
    return 1;
  }
}

/** V2.4: type id of the item in the player's selected hotbar slot ("" if none). */
export function heldItemId(player) {
  try {
    return player.getComponent("minecraft:inventory")?.container?.getItem(player.selectedSlotIndex)?.typeId ?? "";
  } catch {
    return "";
  }
}
