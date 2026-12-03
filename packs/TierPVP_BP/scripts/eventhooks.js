// =============================================================================
//  Event hooks (V2.3). No imports, so ffa.js / lobby.js / kitrules.js can ask
//  the minigame events for their rules without import cycles. events.js
//  registers the real implementations at load.
// =============================================================================

/**
 * @typedef {object} KillRule  how an FFA death during an event is rated
 * @property {boolean} [unrated]     no Elo for anybody (a death is still counted)
 * @property {number}  [winnerScale] multiplier on the killer's gain
 * @property {number}  [loserScale]  multiplier on the victim's loss
 * @property {number}  [loserFixed]  V2.12 DEATH NOTE: the victim loses exactly this (rated kills)
 * @property {number}  [flatLoss]    V2.12 DEATH NOTE: flat Elo loss for an unrated (killer-less) death
 * @property {string}  [note]        shown in the Elo toast / kill message
 * @property {boolean} [noRefill]    killer does not get the kit refill
 * @property {boolean} [noStats]     V2.8: not even the death is counted in the normal / per-kit stats (event-only tally)
 * @property {(r?: {gain:number, loss:number}) => void} [after] runs after the result was stored
 */

/** @type {((victim:any, killer:any) => KillRule|undefined) | undefined} */
let killRuleFn;
/** @type {Map<string, string>} player id -> extra name tag line */
const tagLines = new Map();
/** @type {((loc:{x:number,y:number,z:number}, arenaId:string) => boolean) | undefined} */
let protectFn;

export function setKillRule(fn) {
  killRuleFn = fn;
}

/** V2.8: arenas whose deaths / combat logs must not touch normal stats or Elo (OG NETHERITE). */
let noStatsFn;
export function setNoStatsArena(fn) {
  noStatsFn = fn;
}
export function eventNoStats(arenaId) {
  try {
    return !!arenaId && !!noStatsFn?.(arenaId);
  } catch {
    return false;
  }
}

/** @returns {KillRule|undefined} */
export function eventKillRule(victim, killer) {
  try {
    return killRuleFn?.(victim, killer);
  } catch (e) {
    console.warn(`[TierPvP] event kill rule failed: ${e}`);
    return undefined;
  }
}

/** Extra line shown above a player's name (bounty, cosmic...). */
export function setTagLine(playerId, line) {
  if (line) tagLines.set(playerId, line);
  else tagLines.delete(playerId);
}

export function tagLineOf(playerId) {
  return tagLines.get(playerId);
}

/** Event structures (the NUKE bunker) that Trappers may not edit. */
export function setEventProtection(fn) {
  protectFn = fn;
}

export function eventProtects(loc, arenaId) {
  try {
    return !!protectFn?.(loc, arenaId);
  } catch {
    return false;
  }
}

/** @type {((arenaId:string) => boolean) | undefined} */
let liquidHoldFn;

/** FLOOR IS LAVA: the FFA liquid sweeper leaves that arena alone meanwhile. */
export function setLiquidHold(fn) {
  liquidHoldFn = fn;
}

export function eventHoldsLiquids(arenaId) {
  try {
    return !!liquidHoldFn?.(arenaId);
  } catch {
    return false;
  }
}

/** @type {((player:any, effectId:string) => boolean) | undefined} */
let effectOwnerFn;
/** V2.4: events that (re-)grant their own effects (Murderer, Sniper, Cosmic). */
export function setEffectOwner(fn) {
  effectOwnerFn = fn;
}
/** Does a running event manage this effect for this player? (kill refills leave it to the event) */
export function eventOwnsEffect(player, effectId) {
  try {
    return !!effectOwnerFn?.(player, effectId);
  } catch {
    return false;
  }
}
