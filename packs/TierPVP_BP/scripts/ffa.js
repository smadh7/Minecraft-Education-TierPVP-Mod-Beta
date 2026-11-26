// =============================================================================
//  Free For All: 3 shared maps, pick any FFA kit, kills are rated at 0.7x.
// =============================================================================
import { world } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { getKit } from "./kits.js";
import { ffaArena, buildArena } from "./arenas.js";
import { MAPS } from "./maps.js";
import { applyKit, heal } from "./kitapply.js";
import { msg, now, teleport, actionbar, sound, fmtDelta, dist2, isValid } from "./util.js";
import { recordResult, recordUnratedDeath } from "./ranking.js";
import { leaveQueue } from "./duels.js";
import { profileOf } from "./data.js";
import { tierBadge, tierForElo } from "./tiers.js";

export function ffaPlayers(arenaId) {
  return world.getAllPlayers().filter((p) => {
    const s = session(p);
    return s.mode === "ffa" && s.arenaId === arenaId;
  });
}

export function ffaCount(mapId) {
  return ffaPlayers(`ffa_${mapId}`).length;
}

/** Spawn point farthest from everyone already fighting. */
function pickSpawn(arena, exclude) {
  const others = ffaPlayers(arena.id)
    .filter((p) => p.id !== exclude.id)
    .map((p) => p.location);
  let best = arena.ffaSpawns[0];
  let bestScore = -1;
  for (const sp of arena.ffaSpawns) {
    const score = others.length === 0 ? Math.random() : Math.min(...others.map((o) => dist2(o, sp.pos)));
    if (score > bestScore) {
      bestScore = score;
      best = sp;
    }
  }
  return best;
}

export function joinFfa(player, mapId, kitId) {
  const s = session(player);
  if (s.mode === "duel") return msg(player, "§cYou are in a duel.");
  if (s.mode === "ffa" && isTagged(player)) return msg(player, "§cYou can't switch while in combat!");
  const kit = getKit(kitId);
  if (!kit) return msg(player, `§cUnknown kit '${kitId}'.`);
  if (kit.rules.ffa === false) return msg(player, `§c${kit.name} is a duels-only kit.`);
  if (!MAPS[mapId]) return msg(player, `§cUnknown map '${mapId}'.`);
  const arena = ffaArena(mapId);
  if (!arena.ready) {
    msg(player, "§eThat FFA map is still being built, please wait a moment...");
    if (!arena.building) buildArena(arena);
    return;
  }
  if (s.queueKit) leaveQueue(player, true);

  s.mode = "ffa";
  s.arenaId = arena.id;
  s.kitId = kit.id;
  s.lastFfa = { mapId, kitId: kit.id };
  s.lastAttacker = undefined;
  s.protectedUntil = now() + CONFIG.combat.spawnProtectionTicks;
  applyKit(player, kit.id);
  const sp = pickSpawn(arena, player);
  teleport(player, sp.pos, sp.look);
  msg(player, `§aJoined §f${arena.name} FFA §awith the §f${kit.name} §akit. §7(${CONFIG.combat.spawnProtectionTicks / 20}s spawn protection)`);
  sound(player, "mob.endermen.portal");
}

export function isTagged(player) {
  const s = session(player);
  return !!s.lastAttacker && now() - s.lastAttacker.tick < CONFIG.combat.tagTicks;
}

/** FFA death handler. */
export function onFfaDeath(victim, killer) {
  const vs = session(victim);
  const kitId = vs.kitId ?? "sword";
  const ks = killer ? session(killer) : undefined;
  if (killer && ks && ks.mode === "ffa" && ks.arenaId === vs.arenaId) {
    const r = recordResult({ winnerId: killer.id, winnerName: killer.name, loserId: victim.id, loserName: victim.name, mode: "ffa", kitId });
    const kt = tierBadge(tierForElo(profileOf(killer).elo));
    const vt = tierBadge(tierForElo(profileOf(victim).elo));
    const farmNote = r.farm < 1 ? " §8(repeat kill)" : "";
    for (const p of ffaPlayers(vs.arenaId)) {
      p.sendMessage(`§c${victim.name} ${vt} §7was killed by §a${killer.name} ${kt} §8[${fmtDelta(r.gain)}§8/${fmtDelta(-r.loss)}§8]${farmNote}`);
    }
    msg(victim, `§7Killed by §f${killer.name}§7. ${fmtDelta(-r.loss)} Elo`);
    // Reward: full heal + kit refill, like Java FFA servers.
    if (isValid(killer)) {
      applyKit(killer, ks.kitId ?? kitId);
      heal(killer);
      ks.lastAttacker = undefined;
      actionbar(killer, `§a+${r.gain} Elo §7| §fKit refilled`);
      sound(killer, "random.orb", 1.4);
    }
  } else {
    recordUnratedDeath(victim.id, victim.name, kitId);
    msg(victim, "§7You died. §8(no Elo change)");
  }
}

/** Player left the server while in FFA. A combat-logger loses to their last attacker. */
export function onFfaQuit(playerId, playerName, s) {
  if (!s.lastAttacker || now() - s.lastAttacker.tick >= CONFIG.combat.tagTicks) return;
  const r = recordResult({
    winnerId: s.lastAttacker.id,
    winnerName: s.lastAttacker.name,
    loserId: playerId,
    loserName: playerName,
    mode: "ffa",
    kitId: s.kitId ?? "sword",
  });
  for (const p of ffaPlayers(s.arenaId)) p.sendMessage(`§c${playerName} §7combat-logged and lost to §a${s.lastAttacker.name} §8[${fmtDelta(r.gain)}§8]`);
}
