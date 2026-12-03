// =============================================================================
//  Combat logging: leaving the server while in combat.
//
//  Detection: world.beforeEvents.playerLeave fires while the Player object is
//  still readable, so we snapshot health + inventory there (read-only is all
//  that is allowed in a before event). The after event then settles it:
//
//    FFA  (combat-tagged in the last 15 s) -> combat-log defeat vs. the last
//         attacker; their inventory drops where they stood, once.
//    Duel (countdown / fighting)           -> forfeit with combat-log scaling
//         (no loot: private arena, rebuilt right after).
//
//  Elo: winner gets 0.6x (logger nearly dead) .. 0.3x (logger healthy) of a
//  normal win. The logger loses >= a full death, +25% per repeat log in an
//  hour (max 2x). Normal pair anti-farm still applies to the winner, so two
//  friends cannot farm each other with logs either.
// =============================================================================
import { eventNoStats } from "./eventhooks.js";
import { isCustomKitId } from "./customkitlogic.js";
import { world, system, EquipmentSlot } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { now, dim, isValid, fmtDelta, playerById } from "./util.js";
import { combatLogRewardMultiplier, combatLogPenaltyMultiplier, recentLogs } from "./combatlog.js";
import { recordResult } from "./ranking.js";
import { getProfile, save } from "./data.js";
import { forfeit, inLiveDuel } from "./duels.js";
import { ffaPlayers } from "./ffa.js";
import { exemptDrops } from "./protection.js";

const CL = CONFIG.combatLog;
const ARMOR = [EquipmentSlot.Head, EquipmentSlot.Chest, EquipmentSlot.Legs, EquipmentSlot.Feet, EquipmentSlot.Offhand];

/**
 * @typedef {{hp:number, max:number, loc:{x:number,y:number,z:number}, items:any[], tick:number}} Snapshot
 * @type {Map<string, Snapshot>}
 */
const snapshots = new Map();
/** Leave events already settled (playerId -> tick) — guards against double handling. */
const settled = new Map();

export function isInCombat(player) {
  const s = session(player);
  if (s.mode === "duel" || s.duelId !== undefined) return inLiveDuel(player.id);
  if (s.mode !== "ffa") return false;
  return !!s.lastAttacker && now() - s.lastAttacker.tick < CONFIG.combat.tagTicks;
}

world.beforeEvents.playerLeave.subscribe((ev) => {
  const p = ev.player;
  try {
    if (!isInCombat(p)) return;
    const s = session(p);
    const h = p.getComponent("minecraft:health");
    /** @type {Snapshot} */
    const snap = { hp: h?.currentValue ?? 20, max: h?.effectiveMax ?? 20, loc: { ...p.location }, items: [], tick: now() };
    if (CL.dropLoot && s.mode === "ffa") {
      const inv = p.getComponent("minecraft:inventory")?.container;
      if (inv) {
        for (let i = 0; i < inv.size; i++) {
          const it = inv.getItem(i);
          if (it) snap.items.push(it);
        }
      }
      const eq = p.getComponent("minecraft:equippable");
      if (eq) {
        for (const slot of ARMOR) {
          const it = eq.getEquipment(slot);
          if (it) snap.items.push(it);
        }
      }
    }
    snapshots.set(p.id, snap);
  } catch (e) {
    console.warn(`[TierPvP] combat-log snapshot failed: ${e}`);
  }
});

/** Repeat logs inside the window, and record this one (stored on the profile). */
function bumpLogHistory(playerId, playerName) {
  const prof = getProfile(playerId, playerName);
  const nowMs = Date.now();
  const recent = recentLogs(prof.clTimes ?? [], nowMs);
  prof.clTimes = [...recent, nowMs].slice(-10);
  save(prof);
  return recent.length;
}

function dropLoot(snap, playerName) {
  if (!CL.dropLoot || snap.items.length === 0) return 0;
  const d = dim();
  let n = 0;
  const ids = [];
  for (const it of snap.items) {
    try {
      const e = d.spawnItem(it, { x: snap.loc.x, y: snap.loc.y + 0.5, z: snap.loc.z });
      exemptDrops.add(e.id);
      ids.push(e);
      n++;
    } catch {}
  }
  try {
    d.spawnParticle("minecraft:huge_explosion_emitter", snap.loc);
    d.playSound("random.explode", snap.loc, { volume: 0.6, pitch: 1.4 });
  } catch {}
  // Despawn whatever is left after a while (and forget the exemptions).
  system.runTimeout(() => {
    for (const e of ids) {
      exemptDrops.delete(e.id);
      try {
        if (isValid(e)) e.remove();
      } catch {}
    }
  }, CL.lootLifetimeTicks);
  console.log(`[TierPvP] ${playerName} combat-logged: dropped ${n} stacks`);
  return n;
}

/**
 * Settle a disconnect. Called from main.js (after event).
 * @returns {boolean} true if it was handled as a combat log
 */
export function handleLogout(playerId, playerName, s) {
  const snap = snapshots.get(playerId);
  snapshots.delete(playerId);
  if (!snap) return false;
  const last = settled.get(playerId);
  if (last !== undefined && now() - last < 20) return true; // duplicate event
  settled.set(playerId, now());

  const hpFrac = snap.max > 0 ? snap.hp / snap.max : 1;
  const winnerScale = combatLogRewardMultiplier(hpFrac);
  const prior = bumpLogHistory(playerId, playerName);
  const loserScale = combatLogPenaltyMultiplier(prior);
  const hearts = Math.ceil(snap.hp / 2);
  const note = `§ccombat log §7(${hearts}❤, ${winnerScale}x)`;

  if (s.mode === "duel" || s.duelId !== undefined) {
    forfeit(playerId, "combat log", { winnerScale, loserScale, combatLog: true, note });
    return true;
  }
  // V2.8: a combat log during OG NETHERITE is not rated and drops no loot
  // (the loan kit must never end up on the floor / in someone's inventory).
  if (s.mode === "ffa" && eventNoStats(s.arenaId)) return true;
  if (s.mode === "ffa" && isCustomKitId(s.kitId)) return true; // V2.12: Custom Kits are unrated (combat log included)
  if (s.mode === "ffa" && s.lastAttacker) {
    const winner = s.lastAttacker;
    const r = recordResult({
      winnerId: winner.id,
      winnerName: winner.name,
      loserId: playerId,
      loserName: playerName,
      mode: "ffa",
      kitId: s.kitId ?? "sword",
      winnerScale,
      loserScale,
      combatLog: true,
      note,
    });
    const dropped = dropLoot(snap, playerName);
    const repeat = prior > 0 ? ` §4(repeat logger x${loserScale})` : "";
    const line = `§c${playerName} §7combat-logged at §c${hearts}❤§7! §a${winner.name} ${fmtDelta(r.gain)} §8(${winnerScale}x) §8| §c${playerName} ${fmtDelta(-r.loss)}${repeat}${dropped ? " §8| §eloot dropped" : ""}`;
    for (const p of ffaPlayers(s.arenaId)) p.sendMessage(line);
    const w = playerById(winner.id);
    if (w && session(w).arenaId !== s.arenaId) w.sendMessage(line);
    return true;
  }
  return false;
}

/** Forget stale snapshots (e.g. a leave event that never arrived). */
system.runInterval(() => {
  const t = now();
  for (const [id, snap] of snapshots) if (t - snap.tick > 200) snapshots.delete(id);
  for (const [id, tick] of settled) if (t - tick > 200) settled.delete(id);
}, 200);
