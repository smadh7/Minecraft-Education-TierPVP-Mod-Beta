// =============================================================================
//  Arena-exit hooks (no imports, so any module can use it without cycles).
//  Fired whenever a player stops being in an arena life: death, back to the
//  lobby, kit switch in FFA, disconnect / combat log. Listeners must be
//  idempotent (the same exit can be reported twice, e.g. death + respawn).
// =============================================================================

/** @typedef {{playerId:string, playerName?:string, arenaId:string, kitId?:string, reason:"death"|"lobby"|"leave"|"switch"|"afk"}} ArenaExit */

/** @type {((e: ArenaExit) => void)[]} */
const listeners = [];

/** @param {(e: ArenaExit) => void} fn */
export function onArenaExit(fn) {
  listeners.push(fn);
}

/** @param {ArenaExit} e */
export function fireArenaExit(e) {
  if (!e.arenaId) return;
  for (const fn of listeners) {
    try {
      fn(e);
    } catch (err) {
      console.warn(`[TierPvP] arena-exit hook failed: ${err}`);
    }
  }
}
