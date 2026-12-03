// =============================================================================
//  V2.8 cutscene sky framing. Bedrock / Education has no per-player skybox
//  API, but it does have per-player FOG stacks (/fog push / remove, since
//  1.16). The resource pack ships three cutscene fog definitions
//  (packs/TierPVP_RP/fogs): a coloured fixed-distance fog that turns the
//  horizon + far terrain into a clean, uniform backdrop while a Victory
//  Flash / rank-up / Cosmic cutscene plays - arena walls, the void and
//  distant builds fade out, the subjects stay sharp (fog starts at 14+).
//  Only the VIEWERS of the scene (killer + victim / the ranked player) get
//  it; it is removed on every ending path (restore, abort, join cleanup).
// =============================================================================

/** Fog layer id used for every cutscene push (removed by id). */
export const SKY_LAYER = "tpvp_cutscene";
/** Fog definitions shipped in the RP (tests check the files exist). */
export const SKY_FOGS = { dusk: "tpvp:cutscene_dusk", night: "tpvp:cutscene_night", gold: "tpvp:cutscene_gold" };
/** Which sky each Victory Flash uses. */
export const FLASH_SKY = {
  spark: "gold",
  blitz: "night",
  clash: "night",
  domain: "night",
  ratio: "dusk",
  collapse: "dusk",
  four_black: "night",
  button: "gold",
  train_choke: "dusk",
  jesus: "gold", // V2.12
  cape_aura: "dusk", // V2.12
};

/** Push the cutscene backdrop for one player (never throws). */
export function pushSky(player, kind) {
  const id = SKY_FOGS[kind];
  if (!id || !player) return false;
  try {
    player.runCommand(`fog @s remove ${SKY_LAYER}`);
  } catch {}
  try {
    player.runCommand(`fog @s push ${id} ${SKY_LAYER}`);
    return true;
  } catch {
    return false;
  }
}

/** Remove the cutscene backdrop (idempotent, never throws). */
export function popSky(player) {
  if (!player) return;
  try {
    player.runCommand(`fog @s remove ${SKY_LAYER}`);
  } catch {}
}
