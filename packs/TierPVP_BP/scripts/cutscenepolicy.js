// =============================================================================
//  V2.10 cutscene skip policy (pure, unit tested).
//
//  Only the Victory Flash can be skipped - and only for the player who presses
//  SKIP (their own viewing). Every other cinematic is NOT skippable:
//    * the rank-up title scene (rankfx.js), the Cosmic event scene (events.js),
//    * and EXCLUSIVE CUTSCENES (planned, not implemented): they must NEVER be
//      skippable. A future cutscene system must not reuse the flash SKIP: it
//      has no skip input of its own, and isSkippable() is an allow-list with a
//      single hard-coded entry, so a new kind is non-skippable by default.
// =============================================================================

/** The only skippable cinematic kind. */
export const VICTORY_FLASH = "victory_flash";

/** Kinds that must never be skippable (documentation + tests; the allow-list below is what enforces it). */
export const NEVER_SKIPPABLE = Object.freeze(["exclusive", "rankup", "cosmic"]);

/** @param {unknown} kind */
export function isSkippable(kind) {
  return kind === VICTORY_FLASH;
}
