// =============================================================================
//  Free For All: 3 shared maps, pick any FFA kit, kills are rated at 0.7x.
// =============================================================================
import { world } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session, fightKitId } from "./state.js";
import { getKit } from "./kits.js";
import { ffaArena, buildArena } from "./arenas.js";
import { MAPS } from "./maps.js";
import { applyKit, heal } from "./kitapply.js";
import { msg, now, teleport, actionbar, sound, fmtDelta, dist2, isValid, healthFraction, heldItemId } from "./util.js";
import { emitV24 } from "./v24hooks.js";
import { recordResult, recordUnratedDeath, adjustElo } from "./ranking.js";
import { leaveQueue } from "./duels.js";
import { profileOf } from "./data.js";
import { tierOf } from "./tiers.js";
import { profileBadge } from "./titles.js";
import { settings } from "./settings.js";
import { fireArenaExit } from "./hooks.js";
import { eventKillRule, eventNoStats } from "./eventhooks.js";
import { isCustomKitId } from "./customkitlogic.js";
import { customKitPlayable } from "./customkits.js";
import { protectSession, protectionTicks } from "./spawnprot.js";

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
  if (!settings().ffaEnabled) return msg(player, "§cFree For All is currently disabled by an admin.");
  if (s.mode === "duel") return msg(player, "§cYou are in a duel.");
  if (s.mode === "practice") return msg(player, "§cLeave practice first (§e/spawn§c).");
  if (s.mode === "afk") return msg(player, "§cLeave the AFK garden first (§e/afk§c).");
  if (s.mode === "clutch") return msg(player, "§cFinish your Water Clutch drop first (§e/spawn§c).");
  if (s.mode === "build") return msg(player, "§cLeave build mode first (§e/spawn§c).");
  if (s.mode === "boat") return msg(player, "§cLeave Ice Boat Racing first (§e/spawn§c).");
  if (s.mode === "ffa" && isTagged(player)) return msg(player, "§cYou can't switch while in combat!");
  const kit = getKit(kitId);
  if (!kit) return msg(player, `§cUnknown kit '${kitId}'.`);
  // V2.12: a custom kit can only be JOINED while published (a disabled one still refills players already using it).
  if (kit.custom && !customKitPlayable(kit.id)) return msg(player, `§c${kit.name} is not available right now.`);
  if (kit.rules.ffa === false) return msg(player, `§c${kit.name} is a duels-only kit.`);
  if (!MAPS[mapId]) return msg(player, `§cUnknown map '${mapId}'.`);
  const arena = ffaArena(mapId);
  if (!arena.ready) {
    msg(player, "§eThat FFA map is still being built, please wait a moment...");
    if (!arena.building) buildArena(arena);
    return;
  }
  if (s.queueKit) leaveQueue(player, true);
  // Switching map/kit inside FFA ends the previous arena life (pets, traps).
  if (s.mode === "ffa" && s.arenaId) fireArenaExit({ playerId: player.id, playerName: player.name, arenaId: s.arenaId, kitId: s.kitId, reason: "switch" });

  s.mode = "ffa";
  s.arenaId = arena.id;
  s.kitId = kit.id;
  s.eventKitId = undefined;
  s.lastFfa = { mapId, kitId: kit.id };
  s.lastAttacker = undefined;
  protectSession(s, now()); // V2.8: >= 5 s, no damage either way

  applyKit(player, kit.id, { mode: "ffa" });
  const sp = pickSpawn(arena, player);
  teleport(player, sp.pos, sp.look);
  msg(player, `§aJoined §f${arena.name} FFA §awith the §f${kit.name} §akit. §7(${protectionTicks() / 20}s spawn protection)`);
  sound(player, "mob.endermen.portal");
}

export function isTagged(player) {
  const s = session(player);
  return !!s.lastAttacker && now() - s.lastAttacker.tick < CONFIG.combat.tagTicks;
}

/** FFA death handler. */
/**
 * @param {{killerDown?:boolean, killerArenaId?:string}} [opts] V2.12: the killer
 *   died too (same-tick mutual kill / trade): the kill counts (each death once,
 *   so a trade is symmetric), but a dead killer is never healed, refilled,
 *   teleported or given a Victory Flash. killerArenaId = where they died.
 */
export function onFfaDeath(victim, killer, opts = {}) {
  const vs = session(victim);
  const kitId = vs.kitId ?? "sword";
  const ks = killer ? session(killer) : undefined;
  const down = !!opts.killerDown;
  // V2.12: a killer whose own death was handled first is already "lobby":
  // they still killed this victim in this arena.
  const killerIn = ks && (ks.mode === "ffa" ? ks.arenaId : down ? opts.killerArenaId : undefined);
  // V2.3: minigame events can scale (or cancel) the Elo of this kill.
  let rule = eventKillRule(victim, killer) ?? {};
  // V2.12: Custom Kits are unrated (new, ADMIN-balanced kits never move Elo or per-kit stats).
  if (isCustomKitId(kitId) || isCustomKitId(ks?.kitId)) rule = { ...rule, unrated: true, noStats: true, note: rule.note ?? "§dCUSTOM KIT" };
  // V2.12: an ADMIN Death Note death is never rated (no Elo / stats for anyone).
  if (typeof vs.dnUntil === "number" && now() <= vs.dnUntil) rule = { ...rule, unrated: true, noStats: true, noRefill: true, note: "§0DEATH NOTE" };
  if (killer && ks && killerIn !== undefined && killerIn === vs.arenaId && !rule.unrated) {
    const r = recordResult({ winnerId: killer.id, winnerName: killer.name, loserId: victim.id, loserName: victim.name, mode: "ffa", kitId, winnerScale: rule.winnerScale ?? 1, loserScale: rule.loserScale ?? 1, note: rule.note ?? "", loserFixed: rule.loserFixed });
    const kt = profileBadge(profileOf(killer), tierOf(profileOf(killer)));
    const vt = profileBadge(profileOf(victim), tierOf(profileOf(victim)));
    const farmNote = (r.farm < 1 ? " §8(repeat kill: 3rd on the same player within 60 s - no Elo)" : "") + (rule.note ? ` §8(${rule.note}§8)` : "");
    for (const p of ffaPlayers(vs.arenaId)) {
      p.sendMessage(`§c${victim.name} ${vt} §7was killed by §a${killer.name} ${kt} §8[${fmtDelta(r.gain)}§8/${fmtDelta(-r.loss)}§8]${farmNote}`);
    }
    msg(victim, `§7Killed by §f${killer.name}§7. ${fmtDelta(-r.loss)} Elo`);
    // V2.4: quests + Victory Flash (health / weapon measured BEFORE the refill).
    if (isValid(killer)) emitV24({ type: "kill", killer, victim, mode: "ffa", kitId: ks.kitId ?? kitId, eloKit: kitId, farm: r.farm, gain: r.gain, kitGain: r.kitGain, peak: r.peakBefore, health: down ? 0 : healthFraction(killer), weapon: heldItemId(killer), where: victim.location, trade: down || undefined });
    // Reward: full heal + kit refill, like Java FFA servers.
    // V2.12: never on a killer who is dead themselves (healing a player at 0 HP mid-death = stuck respawn).
    if (isValid(killer) && !down) {
      // A farmed kill (anti-farm factor 0) refills the kit but never the
      // Mace kit's elytra budget: only legitimate kills restore flight.
      applyKit(killer, fightKitId(ks) ?? kitId, { mode: "ffa", keepGlide: r.farm <= 0, keepEffects: true });
      heal(killer);
      ks.lastAttacker = undefined;
      // (the Elo toast from ranking.js already shows +Elo; add the refill note)
      killer.sendMessage(`§8» §fKit refilled §7(${fmtDelta(r.gain)} Elo)`);
    }
    rule.after?.(r);
  } else {
    // V2.8: OG NETHERITE deaths are event-only (its own tally in events.js).
    if (!rule.noStats) recordUnratedDeath(victim.id, victim.name, kitId);
    // V2.12 DEATH NOTE event: a death without a killer still costs the flat amount (once per death: deathtrack dedupes).
    if (rule.flatLoss > 0) adjustElo(victim.id, victim.name, -rule.flatLoss, rule.note ?? "");
    if (killer && rule.unrated && ks?.mode === "ffa" && ks.arenaId === vs.arenaId) {
      for (const p of ffaPlayers(vs.arenaId)) p.sendMessage(`§c${victim.name} §7was killed by §a${killer.name} §8(${rule.note ?? "event"}§8: no Elo)`);
      if (isValid(killer) && !rule.noRefill && !down) {
        applyKit(killer, fightKitId(ks) ?? kitId, { mode: "ffa", keepGlide: true, keepEffects: true });
        heal(killer);
      }
    }
    msg(victim, rule.unrated ? `§7You died. §8(${rule.note ?? "event"}§8: no Elo change)` : "§7You died. §8(no Elo change)");
    rule.after?.();
  }
}

/**
 * Fallback when no combat-log snapshot exists (logout.js handles the normal
 * case with health-scaled rewards + loot drop). Health unknown -> treat the
 * logger as healthy: the lowest winner reward, a normal death for the logger.
 */
export function onFfaQuit(playerId, playerName, s) {
  if (!s.lastAttacker || now() - s.lastAttacker.tick >= CONFIG.combat.tagTicks) return;
  if (eventNoStats(s.arenaId)) return; // V2.8: OG NETHERITE - no Elo, no stats
  if (isCustomKitId(s.kitId)) return; // V2.12: Custom Kits are unrated
  const r = recordResult({
    winnerId: s.lastAttacker.id,
    winnerName: s.lastAttacker.name,
    loserId: playerId,
    loserName: playerName,
    mode: "ffa",
    kitId: s.kitId ?? "sword",
    winnerScale: CONFIG.combatLog.highMult,
    combatLog: true,
    note: "§ccombat log",
  });
  for (const p of ffaPlayers(s.arenaId)) p.sendMessage(`§c${playerName} §7combat-logged and lost to §a${s.lastAttacker.name} §8[${fmtDelta(r.gain)}§8]`);
}
