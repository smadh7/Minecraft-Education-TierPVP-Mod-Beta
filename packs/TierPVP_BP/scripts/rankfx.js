// =============================================================================
//  Rank presentation: Elo change toast, rank-up announcement, and the
//  "title unlocked" mini cutscene.
//
//  * Elo toast        — every rated result: ±amount, old -> new, sound.
//  * Rank-up          — tier went up: title card, particle ring, fireworks.
//  * Title unlocked   — FIRST time a player ever reaches a tier (tracked by
//    profile.bestRank, so it never repeats, not on rejoin, not after
//    dropping and climbing back). Played as a short camera shot, but only
//    once the player is back in the lobby — never mid-fight.
// =============================================================================
import { system, EasingType } from "@minecraft/server";
import { pushSky, popSky } from "./skyframe.js";
import { frameShot } from "./flashscript.js";
import { holdInput, releaseInput, OWNERS } from "./inputlock.js";
import { CONFIG } from "./config.js";
import { TIERS, tierForElo, isRanked } from "./tiers.js";
import { actionbar, dim, isValid, sound, title, playerById, broadcast } from "./util.js";
import { session } from "./state.js";
import { profileOf, save } from "./data.js";

/** Player ids with an unlock waiting for the next lobby visit (memory only). */
const pending = new Map();
/** Players currently in a cutscene. */
const inScene = new Set();

/** Highest tier rank this profile has ever reached (migrates old profiles silently). */
export function ensureBestRank(profile) {
  if (typeof profile.bestRank !== "number") {
    profile.bestRank = Math.max(tierForElo(profile.peak ?? profile.elo).rank, tierForElo(profile.elo).rank);
    save(profile);
  }
  return profile.bestRank;
}

function ring(loc, id, n = 16, radius = 1.2, dy = 0.2) {
  const d = dim();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    try {
      d.spawnParticle(id, { x: loc.x + Math.cos(a) * radius, y: loc.y + dy, z: loc.z + Math.sin(a) * radius });
    } catch {}
  }
}

/** Small action-bar toast after every rated result. */
export function eloToast(player, oldElo, newElo, note = "") {
  if (!CONFIG.effects.eloToast || !isValid(player)) return;
  const d = newElo - oldElo;
  const head = d > 0 ? `§a§l▲ +${d} Elo` : d < 0 ? `§c§l▼ ${d} Elo` : "§7§l= 0 Elo";
  actionbar(player, `${head}§r §7(${oldElo} §8→ §f${newElo}§7)${note ? ` §8| ${note}` : ""}`);
  if (d > 0) {
    sound(player, "random.orb", 1.5);
    try {
      dim().spawnParticle("minecraft:villager_happy", { x: player.location.x, y: player.location.y + 2.1, z: player.location.z });
    } catch {}
  } else if (d < 0) sound(player, "note.bass", 0.7, 0.7);
}

/**
 * Tier changed after a result.
 * @param {import("@minecraft/server").Player|undefined} player (undefined if offline)
 */
export function onTierChange(player, name, before, after) {
  if (before.rank === after.rank) return;
  if (after.rank < before.rank) {
    if (player) {
      actionbar(player, `§cDropped to ${after.color}${after.id}§c. Win some fights to climb back!`);
      sound(player, "note.bass", 0.6);
    }
    return;
  }
  if (!isRanked(after)) return;
  broadcast(`§f${name} §aranked up to ${after.color}[${after.id}] ${after.title}§a!`);
  if (!player || !isValid(player)) return;
  const prof = profileOf(player);
  const best = ensureBestRank(prof);
  const unlocked = after.rank > best;
  if (unlocked) {
    prof.bestRank = after.rank;
    save(prof);
  }
  title(player, `${after.color}§l${after.id}`, unlocked ? `§6§lRANK UP! §r§7New title unlocked` : `§a§lRANK UP! §r${after.color}${after.title}`, 4, 46, 12);
  sound(player, "random.levelup", 1);
  system.runTimeout(() => isValid(player) && sound(player, "firework.launch", 1), 6);
  system.runTimeout(() => isValid(player) && sound(player, "firework.twinkle", 1.1), 22);
  ring(player.location, "minecraft:totem_particle", 20, 1.1, 1);
  if (unlocked) {
    pending.set(player.id, after.rank);
    if (session(player).mode === "lobby") system.runTimeout(() => playPendingUnlock(player), 60);
    else player.sendMessage(`§6✦ §fTitle unlocked: ${after.color}${after.title}§f. §7Your celebration plays when you're back at spawn.`);
  }
}

/** Called when a player arrives in the lobby (sendToLobby). */
export function playPendingUnlock(player) {
  const rank = pending.get(player.id);
  if (rank === undefined || !isValid(player) || inScene.has(player.id)) return;
  if (session(player).mode !== "lobby") return;
  pending.delete(player.id);
  const tier = TIERS.find((t) => t.rank === rank);
  if (tier) titleCutscene(player, tier);
}

/**
 * ~5 second presentation: fade, slow camera orbit, title card, particle
 * spiral, sounds. Movement is locked only for its duration and always
 * restored (also if the camera API is unavailable).
 */
export function titleCutscene(player, tier) {
  if (!isValid(player)) return;
  const id = player.id;
  inScene.add(id);
  const total = CONFIG.effects.cutsceneTicks;
  const base = player.location;
  const head = { x: base.x, y: base.y + 1.6, z: base.z };
  const useCamera = CONFIG.effects.cutscenes;
  const restore = () => {
    inScene.delete(id);
    const p = playerById(id);
    if (!p) return;
    releaseInput(p, OWNERS.rankfx);
    popSky(p); // V2.8
    try {
      p.camera.clear();
    } catch {}
  };
  holdInput(player, OWNERS.rankfx, { camera: useCamera, ticks: total + 60, reason: "title cutscene" });
  if (useCamera) {
    try {
      player.camera.fade({ fadeColor: { red: 0, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.25, holdTime: 0.15, fadeOutTime: 0.6 } });
    } catch {}
  }
  // V2.8: framed orbit (never inside a wall) against a golden sky backdrop.
  const solid = (x, y, z) => {
    try {
      const b = dim().getBlock({ x, y, z });
      return !!b && !b.isAir && !b.isLiquid;
    } catch {
      return false;
    }
  };
  const orbit = (angle, dist, up) => frameShot({ location: { x: base.x + Math.sin(angle) * dist, y: base.y + up, z: base.z + Math.cos(angle) * dist }, facingLocation: head }, base, solid).location;
  if (useCamera) pushSky(player, "gold");
  let yaw0 = 0;
  try {
    const v = player.getViewDirection();
    yaw0 = Math.atan2(v.x, v.z);
  } catch {}
  system.runTimeout(() => {
    const p = playerById(id);
    if (!p || !useCamera) return;
    try {
      p.camera.setCamera("minecraft:free", { location: orbit(yaw0, 4.2, 1.4), facingLocation: head });
      p.camera.setCamera("minecraft:free", { location: orbit(yaw0 + Math.PI * 0.9, 3.4, 2.6), facingLocation: head, easeOptions: { easeTime: (total - 20) / 20, easeType: EasingType.InOutSine } });
    } catch {}
  }, 8);
  system.runTimeout(() => {
    const p = playerById(id);
    if (!p) return;
    title(p, `${tier.color}§l${tier.title}`, `§6§lTITLE UNLOCKED §r§7· requires ${tier.color}${tier.id} §7(${tier.min}+ Elo)`, 8, total - 30, 14);
    sound(p, "beacon.activate", 1.2);
    sound(p, "random.levelup", 0.8);
  }, 12);
  // Rising coloured spiral.
  for (let t = 14; t < total - 14; t += 2) {
    system.runTimeout(() => {
      const d = dim();
      const k = (t - 14) / (total - 28);
      for (let arm = 0; arm < 2; arm++) {
        const a = k * Math.PI * 6 + arm * Math.PI;
        const loc = { x: base.x + Math.cos(a) * 1.3, y: base.y + 0.1 + k * 2.6, z: base.z + Math.sin(a) * 1.3 };
        try {
          d.spawnParticle(arm === 0 ? "minecraft:endrod" : "minecraft:villager_happy", loc);
        } catch {}
      }
    }, t);
  }
  system.runTimeout(() => {
    const p = playerById(id);
    if (!p) return;
    ring(base, "minecraft:totem_particle", 24, 1.4, 1.2);
    sound(p, "firework.large_blast", 1);
    sound(p, "firework.twinkle", 1.2);
  }, total - 16);
  system.runTimeout(() => {
    const p = playerById(id);
    if (p && useCamera) {
      try {
        p.camera.fade({ fadeColor: { red: 0, green: 0, blue: 0 }, fadeTime: { fadeInTime: 0.2, holdTime: 0.1, fadeOutTime: 0.4 } });
      } catch {}
    }
  }, total - 4);
  system.runTimeout(restore, total + 2);
}

export function inCutscene(player) {
  return inScene.has(player.id);
}

/** Safety: never leave someone frozen (e.g. script reload mid-scene). */
export function cancelCutscene(playerId) {
  inScene.delete(playerId);
  pending.delete(playerId);
}
