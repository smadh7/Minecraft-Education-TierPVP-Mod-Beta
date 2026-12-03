// =============================================================================
//  V2.12 death bookkeeping (no imports but the server clock: safe for every
//  module - combat, ffa, duels, flash, main, softlock - without import cycles).
//
//  Why it exists (the V2.11 "stuck after a mutual kill" softlock):
//  in a same-tick double kill (crystal PvP) both players are at 0 HP and both
//  entityDie events are queued for the end of the tick. V2.11 handled the
//  first death as a normal kill, so the OTHER dead player was treated as a
//  living winner: full heal (health reset on a player at 0 HP), kit refill,
//  game-mode change, Victory Flash pending / victim hold. A player healed in
//  the middle of their own death is left half dead / half alive: the client
//  shows the respawn in the lobby but the server never finishes the respawn
//  (no playerSpawn event), so none of the respawn cleanup ran and teleports /
//  camera resets could not help.
//
//  Rules (pure helpers below are unit-tested):
//    * a death is processed once per life: a second entityDie for the same
//      player before they respawned (within DUP_TICKS) is a duplicate,
//    * a killer who is dead themselves (0 HP, invalid, or a noted death not
//      yet followed by a respawn) is "down": never healed, refilled, teleported
//      or given a Victory Flash,
//    * a death that is not followed by a respawn within RESPAWN_LIMIT_TICKS is
//      reported to the softlock watchdog (softlock.js) which recovers it.
// =============================================================================

import { system } from "@minecraft/server";

/** Two entityDie events for one player inside this window without a respawn in between = duplicate. */
export const DUP_TICKS = 100;
/** A death with no playerSpawn after this long (doImmediateRespawn is on) = stuck respawn. */
export const RESPAWN_LIMIT_TICKS = 200;

/**
 * @typedef {object} DeathRec
 * @property {number} tick
 * @property {string} mode     session mode when they died
 * @property {string|undefined} arenaId
 * @property {boolean} spawned  a playerSpawn followed
 * @property {number} kicks     recovery respawns tried for this death
 */

/** @type {Map<string, DeathRec>} */
const deaths = new Map();

function clock() {
  try {
    return system.currentTick;
  } catch {
    return 0;
  }
}

/** Pure: is a new death of this player a duplicate of the recorded one? */
export function isDuplicateDeath(rec, t, dupTicks = DUP_TICKS) {
  return !!rec && !rec.spawned && t >= rec.tick && t - rec.tick <= dupTicks;
}

/** Pure: has this death waited too long for its respawn? */
export function respawnOverdue(rec, t, limit = RESPAWN_LIMIT_TICKS) {
  return !!rec && !rec.spawned && t - rec.tick > limit;
}

/**
 * Record a death. @returns {boolean} true = first time (process it), false = duplicate (ignore).
 * @param {string} id
 * @param {{mode?:string, arenaId?:string}} info
 */
export function noteDeath(id, info = {}, t = clock()) {
  const rec = deaths.get(id);
  if (isDuplicateDeath(rec, t)) return false;
  deaths.set(id, { tick: t, mode: info.mode ?? "lobby", arenaId: info.arenaId, spawned: false, kicks: 0 });
  return true;
}

/** The player respawned (or joined): their death is complete. */
export function noteSpawn(id) {
  deaths.delete(id);
}

/** Forget a player (left the game; also before a recovery respawn). */
export function forgetDeath(id) {
  deaths.delete(id);
}

/** @returns {DeathRec|undefined} the death still waiting for its respawn */
export function pendingDeath(id) {
  const rec = deaths.get(id);
  return rec && !rec.spawned ? rec : undefined;
}

/** Recorded deaths still waiting for a respawn: [id, rec][] (watchdog). */
export function pendingDeaths() {
  return [...deaths.entries()].filter(([, r]) => !r.spawned);
}

/** Pure core of isDown(): health (undefined = unknown), validity and the death record. */
export function downState(valid, health, rec, t, dupTicks = DUP_TICKS) {
  if (!valid) return true;
  if (typeof health === "number" && health <= 0) return true;
  return isDuplicateDeath(rec, t, dupTicks);
}

/**
 * Is this player dead / dying right now (never treat them as a living winner)?
 * @param {any} player
 */
export function isDown(player, t = clock()) {
  if (!player) return true;
  let valid = false;
  let health;
  try {
    valid = player.isValid !== false; // (stable API: a boolean property)
  } catch {
    valid = false;
  }
  if (valid) {
    try {
      health = player.getComponent("minecraft:health")?.currentValue;
    } catch {}
  }
  return downState(valid, health, deaths.get(player.id), t);
}

// -----------------------------------------------------------------------------
//  Recovery generation: every recovery (recovery.js) bumps the player's
//  generation. Delayed work that could freeze / hold / teleport a player
//  (Victory Flash victim holds, the flash window) remembers the generation it
//  was created in and does nothing once it changed - a stale timer can never
//  re-apply a freeze after a recovery.
// -----------------------------------------------------------------------------
/** @type {Map<string, number>} */
const gens = new Map();
export function genOf(id) {
  return gens.get(id) ?? 0;
}
export function bumpGen(id) {
  const n = genOf(id) + 1;
  gens.set(id, n);
  return n;
}

/** Tests only. */
export function _resetDeathsForTest() {
  deaths.clear();
  gens.clear();
}
