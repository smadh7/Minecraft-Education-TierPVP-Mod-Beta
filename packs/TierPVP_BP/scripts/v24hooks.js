// =============================================================================
//  V2.4 hooks (no imports, so ffa.js / duels.js / practice.js / lobby.js can
//  report to the quest + Victory Flash systems without import cycles).
// =============================================================================

/**
 * @typedef {object} V24Event
 * @property {"kill"|"duelWin"|"practiceWin"|"duelLoss"|"death"} type  (V2.8 duelLoss / death: killer = that player)
 * @property {any} [killer]     Player (kill / duelWin) or the player (practiceWin)
 * @property {any} [victim]     Player (kill)
 * @property {"ffa"|"duel"|"practice"} [mode]
 * @property {string} [kitId]
 * @property {number} [farm]    anti-farm factor of the rated result (0 = farmed)
 * @property {string} [eloKit]  V2.11: kit whose per-kit Elo this result changed
 * @property {number} [gain]    V2.11: killer's overall Elo gain of this kill (Flash Elo)
 * @property {number} [kitGain] V2.11: killer's per-kit Elo gain of this kill
 * @property {number} [peak]    V2.11: killer's peak Elo before this kill
 * @property {number} [health]  killer health fraction BEFORE the refill
 * @property {string} [weapon]  item the killer held
 * @property {boolean} [trade]  V2.12: the killer died in the same moment (mutual kill): no heal / refill / Victory Flash
 * @property {{x:number,y:number,z:number}} [where] victim position at death
 * @property {boolean} [flawless] V2.7 duelWin: the winner took no damage in the match
 * @property {boolean} [boss]     V2.7 practiceWin: the opponent was the Netherite Boss
 */

/** @type {((e: V24Event) => void)[]} */
const listeners = [];
export function onV24(fn) {
  listeners.push(fn);
}
/** @param {V24Event} e */
export function emitV24(e) {
  for (const fn of listeners) {
    try {
      fn(e);
    } catch (err) {
      console.warn(`[TierPvP] V2.4 hook failed: ${err}`);
    }
  }
}

/** @type {((playerId: string) => boolean) | undefined} */
let busyFn;
/** flash.js: is this player inside (or about to start) a Victory Flash? */
export function setFlashBusy(fn) {
  busyFn = fn;
}
export function flashBusy(playerId) {
  try {
    return !!busyFn?.(playerId);
  } catch {
    return false;
  }
}

/** @type {((player: any) => boolean) | undefined} */
let holdFn;
/** flash.js: hold a respawned victim at the scene (returns true when it did). */
export function setVictimHold(fn) {
  holdFn = fn;
}
export function victimHeld(player) {
  try {
    return !!holdFn?.(player);
  } catch {
    return false;
  }
}
