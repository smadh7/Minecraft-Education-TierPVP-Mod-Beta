// =============================================================================
//  /afk — a small, protected garden to idle in.
//   * Anyone can use it, except while in combat / a live duel / an arena life.
//   * Mode "afk": nobody can hurt or be hurt (combat.js), no blocks can be
//     changed (adventure mode + protection.js), no items except "Leave AFK".
//   * The garden is a separate sealed barrier box at CONFIG.world.afk, far
//     from every arena, so AFK players never interfere with matches.
//   * Leaving (/afk again, /spawn, or the item) always goes to the lobby.
// =============================================================================
import { ItemStack, ItemLockMode, GameMode } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { AFK_ARENA, buildAfkArea } from "./arenas.js";
import { resetPlayer } from "./kitapply.js";
import { applyCape } from "./cape.js";
import { profileOf } from "./data.js";
import { sendToLobby } from "./lobby.js";
import { leaveQueue } from "./duels.js";
import { msg, now, teleport, title, sound, isValid, dim } from "./util.js";

export const AFK_LEAVE_ITEM = { slot: 4, id: "minecraft:clock", name: "§e§lLeave AFK §r§7(use)" };

/** Why a player may not go AFK right now (undefined = allowed). */
export function afkBlockReason(player) {
  const s = session(player);
  if (s.mode === "afk") return undefined;
  if (s.mode !== "lobby") return "§cLeave your game first (/spawn), then use /afk.";
  if (s.duelId !== undefined) return "§cYou are about to start a duel.";
  if (s.lastAttacker && now() - s.lastAttacker.tick < CONFIG.combat.tagTicks) return "§cYou can't go AFK while in combat.";
  return undefined;
}

function giveAfkItems(player) {
  resetPlayer(player, GameMode.Adventure);
  try {
    const inv = player.getComponent("minecraft:inventory")?.container;
    const st = new ItemStack(AFK_LEAVE_ITEM.id, 1);
    st.nameTag = AFK_LEAVE_ITEM.name;
    st.lockMode = ItemLockMode.slot;
    st.keepOnDeath = true;
    inv?.setItem(AFK_LEAVE_ITEM.slot, st);
    player.selectedSlotIndex = AFK_LEAVE_ITEM.slot;
  } catch {}
}

export function isAfkLeaveItem(item) {
  return item?.typeId === AFK_LEAVE_ITEM.id && item?.nameTag === AFK_LEAVE_ITEM.name;
}

/** Toggle AFK: lobby -> garden, garden -> lobby. */
export function toggleAfk(player) {
  if (!isValid(player)) return;
  const s = session(player);
  if (s.mode === "afk") return leaveAfk(player);
  const why = afkBlockReason(player);
  if (why) return msg(player, why);
  if (!AFK_ARENA.ready) {
    msg(player, "§eThe AFK garden is being built, try again in a few seconds...");
    buildAfkArea();
    return;
  }
  if (s.queueKit) leaveQueue(player, true);
  s.mode = "afk";
  s.arenaId = undefined;
  s.kitId = undefined;
  s.afkSince = now();
  const sp = AFK_ARENA.ffaSpawns[Math.floor(Math.random() * AFK_ARENA.ffaSpawns.length)] ?? AFK_ARENA.ffaSpawns[0];
  giveAfkItems(player);
  applyCape(player, profileOf(player)); // V2.12
  try {
    player.setSpawnPoint({ dimension: dim(), x: Math.floor(sp.pos.x), y: Math.floor(sp.pos.y), z: Math.floor(sp.pos.z) });
  } catch {}
  teleport(player, sp.pos, sp.look);
  title(player, "§d§lAFK", "§7Relax! §e/afk §7or the clock to return", 5, 50, 10);
  sound(player, "random.orb", 0.8);
  msg(player, "§dYou are AFK. §7Nobody can hurt you here. Type §e/afk§7 again or use the clock to go back.");
}

export function leaveAfk(player) {
  const s = session(player);
  if (s.mode !== "afk") return;
  const mins = Math.round((now() - (s.afkSince ?? now())) / 1200);
  s.afkSince = undefined;
  sendToLobby(player, true);
  msg(player, `§aWelcome back!${mins > 0 ? ` §7(AFK for ${mins} min)` : ""}`);
}
