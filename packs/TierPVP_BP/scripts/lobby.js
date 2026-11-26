// =============================================================================
//  Spawn lobby: teleporting players home, name tags (tier titles above heads)
//  and the floating leaderboards that live in spawn.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { dim, teleport, isValid } from "./util.js";
import { session } from "./state.js";
import { giveLobbyItems } from "./kitapply.js";
import { profileOf, topByElo, topByKills, syncScores, refreshSidebar, OBJ } from "./data.js";
import { TIERS, tierForElo, nameTagFor, tierBadge } from "./tiers.js";
import { LOBBY_HOLOS } from "./maps.js";
import { KITS } from "./kits.js";

const W = CONFIG.world;
const HOLO_TYPE = "tpvp:hologram";
const HOLO_TAG = "tpvp_holo";

export function lobbySpawn() {
  return W.lobbySpawn;
}

/** Send a player to spawn with the lobby hotbar. */
export function sendToLobby(player, silent = false) {
  if (!isValid(player)) return;
  const s = session(player);
  s.mode = "lobby";
  s.arenaId = undefined;
  s.kitId = undefined;
  s.duelId = undefined;
  s.lastAttacker = undefined;
  try {
    player.setSpawnPoint({ dimension: dim(), x: Math.floor(W.lobbySpawn.x), y: Math.floor(W.lobbySpawn.y), z: Math.floor(W.lobbySpawn.z) });
  } catch {}
  teleport(player, W.lobbySpawn, { x: W.lobby.x + 0.5, y: W.lobbySpawn.y, z: W.lobby.z - 20 });
  giveLobbyItems(player);
  updateNameTag(player);
  if (!silent) player.onScreenDisplay.setActionBar("§7Welcome back to spawn");
}

/** Two-line tier tag above the head, refreshed whenever Elo changes. */
export function updateNameTag(player) {
  if (!isValid(player)) return;
  const p = profileOf(player);
  try {
    player.nameTag = nameTagFor(player.name, tierForElo(p.elo));
  } catch {}
  syncScores(player);
}

export function updateAllNameTags() {
  for (const p of world.getAllPlayers()) updateNameTag(p);
}

/** Show health under names (scoreboard BelowName slot). */
export function updateHealthScores() {
  if (!CONFIG.healthBelowName) return;
  const obj = world.scoreboard.getObjective(OBJ.hp);
  if (!obj) return;
  for (const p of world.getAllPlayers()) {
    try {
      const hp = p.getComponent("minecraft:health");
      if (hp) obj.setScore(p, Math.ceil(hp.currentValue));
    } catch {}
  }
}

// ---------------------------------------------------------------------------
//  Holograms
// ---------------------------------------------------------------------------
function holoText(id) {
  switch (id) {
    case "welcome":
      return ["§6§lTIER §e§lPVP", "§7Java-style ranked PvP", "§fUse your hotbar or §e/duel §f/ §e/ffa"].join("\n");
    case "topElo": {
      const lines = ["§6§lTOP ELO §r§7(Overall)", "§8--------------------"];
      const top = topByElo();
      if (top.length === 0) lines.push("§7No ranked fights yet!");
      top.forEach((p, i) => {
        const t = tierForElo(p.elo);
        const pos = i === 0 ? "§6#1" : i === 1 ? "§f#2" : i === 2 ? "§c#3" : `§7#${i + 1}`;
        lines.push(`${pos} ${tierBadge(t)} §f${p.name} §7- §e${p.elo}`);
      });
      lines.push("§8--------------------", "§7Updates every kill");
      return lines.join("\n");
    }
    case "topKills": {
      const lines = ["§b§lTOP KILLS", "§8--------------------"];
      const top = topByKills();
      if (top.length === 0) lines.push("§7No kills yet!");
      top.forEach((p, i) => lines.push(`§7#${i + 1} ${tierBadge(tierForElo(p.elo))} §f${p.name} §7- §b${p.kills} §7(${p.bestStreak} streak)`));
      return lines.join("\n");
    }
    case "tiers": {
      const lines = ["§a§lTIER LADDER", "§8--------------------"];
      for (const t of TIERS) lines.push(`${t.color}§l${t.id}§r ${t.color}${t.title} §7- ${t.min}+`);
      lines.push(`§7Unranked §8- below ${TIERS[TIERS.length - 1].min}`, "§8--------------------", "§7FFA kill §a0.7x §7| Duel win §a1.2x");
      return lines.join("\n");
    }
    case "howto":
      return [
        "§e§lHOW TO PLAY",
        "§fSword item §7- Duels (ranked queue / challenge)",
        "§fAxe item §7- Free For All (3 maps)",
        "§fStar §7- Profile & leaderboards",
        `§7${KITS.length} kits | /duel <name> | /accept | /spawn`,
      ].join("\n");
  }
  return "";
}

function holoLoc(id) {
  const o = LOBBY_HOLOS[id];
  return { x: W.lobby.x + o.x, y: W.lobby.y + o.y, z: W.lobby.z + o.z };
}

/** Find or spawn each hologram, keep exactly one per id. */
export function refreshHolograms() {
  const d = dim();
  const center = { x: W.lobby.x, y: W.lobby.y, z: W.lobby.z };
  try {
    if (!d.isChunkLoaded(center)) return;
  } catch {
    return;
  }
  let existing = [];
  try {
    existing = d.getEntities({ type: HOLO_TYPE, location: center, maxDistance: 60 });
  } catch {
    return;
  }
  for (const id of Object.keys(LOBBY_HOLOS)) {
    const tag = `${HOLO_TAG}_${id}`;
    const mine = existing.filter((e) => e.hasTag(tag));
    let ent = mine[0];
    for (const extra of mine.slice(1)) {
      try {
        extra.remove();
      } catch {}
    }
    const loc = holoLoc(id);
    if (!ent) {
      try {
        ent = d.spawnEntity(HOLO_TYPE, loc);
        ent.addTag(HOLO_TAG);
        ent.addTag(tag);
      } catch {
        continue;
      }
    }
    try {
      ent.teleport(loc);
      const text = holoText(id);
      if (ent.nameTag !== text) ent.nameTag = text;
    } catch {}
  }
}

let refreshQueued = false;
/** Throttled refresh (called on every kill). */
export function requestLeaderboardRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  system.runTimeout(() => {
    refreshQueued = false;
    refreshHolograms();
    refreshSidebar();
  }, 10);
}
