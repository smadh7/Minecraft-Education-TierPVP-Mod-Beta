// =============================================================================
//  V2.8 map fog. A map may name a fog (MapDef.fog, RP fogs/): every player
//  standing inside one of that map's arenas sees it (The End Dimension: a dark
//  violet End haze). Per-player /fog stack, own layer id, so it never clashes
//  with the cutscene backdrop (skyframe.js). Removed as soon as the player is
//  anywhere else, and re-sent after a respawn / rejoin.
// =============================================================================
import { world, system } from "@minecraft/server";
import { arenaAt, mapOfArena } from "./arenas.js";

export const MAP_FOG_LAYER = "tpvp_map";
/** player id -> fog id currently pushed ("" = none) */
const current = new Map();

/** Pure: the fog a location should show. */
export function fogAt(loc) {
  return mapOfArena(arenaAt(loc))?.fog ?? "";
}

function apply(p, want) {
  try {
    p.runCommand(`fog @s remove ${MAP_FOG_LAYER}`);
  } catch {}
  if (want) {
    try {
      p.runCommand(`fog @s push ${want} ${MAP_FOG_LAYER}`);
    } catch {}
  }
  current.set(p.id, want);
}

/** One pass over every player (also used by tests). */
export function tickMapFog() {
  for (const p of world.getAllPlayers()) {
    let want = "";
    try {
      want = fogAt(p.location);
    } catch {
      continue;
    }
    if ((current.get(p.id) ?? "") !== want) apply(p, want);
  }
}

system.runInterval(tickMapFog, 20);
world.afterEvents.playerSpawn.subscribe((ev) => {
  current.delete(ev.player.id); // fog stacks do not survive a rejoin: send again
  try {
    ev.player.runCommand(`fog @s remove ${MAP_FOG_LAYER}`);
  } catch {}
});
world.afterEvents.playerLeave.subscribe((ev) => current.delete(ev.playerId));

/** Test hook. */
export function _mapFogState() {
  return current;
}
