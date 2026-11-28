// =============================================================================
//  V2.4.1 cosmetic companion: TOJI WORM (reward of the questline
//  "THE ONE WHO LEFT IT ALL BEHIND"). Original model / texture made for this
//  add-on (packs/TierPVP_RP/models/entity/toji_worm.geo.json, tools/gen-worm.mjs).
//
//  How it "follows" (stable API only, no AI goals): the worm is a custom
//  entity with no gravity, no collision and no damage; this script moves it
//  a little toward a spot behind its owner every 2 ticks and turns it to face
//  them. It only exists while the owner is in the LOBBY or AFK garden - it
//  is removed the moment they join a fight, die, leave or unequip it, and a
//  sweep removes any worm left without an owner (e.g. after a restart).
//  Purely cosmetic: it can't be hit, can't hit, blocks nothing.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { profileOf } from "./data.js";
import { equippedCompanion } from "./cosmetics.js";
import { isValid, dim } from "./util.js";

export const WORM_TYPE = "tpvp:toji_worm";
export const COMPANION_TAG = "tpvp_companion";
/** V2.5: the static worm on the annex showcase pedestal (annex.js owns it; never swept here). */
export const SHOWCASE_TAG = "tpvp_showcase";
const OWNER_PROP = "tpvp:cowner";

/** ownerId -> worm entity */
const worms = new Map();

/** Should this player's companion be out right now? (pure parts unit tested) */
export function companionAllowed(mode, flashing = false) {
  return (mode === "lobby" || mode === "afk") && !flashing;
}

/**
 * Next position of a follower: a point `back` blocks behind the owner,
 * approached by `ease` of the remaining distance; jumps straight there when
 * the owner is far away (teleport / respawn).
 * @param {{x:number,y:number,z:number}} cur
 * @param {{x:number,y:number,z:number}} owner
 * @param {{x:number,z:number}} dir owner's horizontal view direction
 */
export function followStep(cur, owner, dir, back = 1.3, ease = 0.3, snap = 8) {
  const len = Math.hypot(dir.x, dir.z) || 1;
  const target = { x: owner.x - (dir.x / len) * back, y: owner.y, z: owner.z - (dir.z / len) * back };
  const dx = target.x - cur.x;
  const dy = target.y - cur.y;
  const dz = target.z - cur.z;
  const d = Math.hypot(dx, dy, dz);
  if (d > snap) return { pos: target, moved: true };
  if (d < 0.08) return { pos: cur, moved: false };
  return { pos: { x: cur.x + dx * ease, y: cur.y + dy * Math.min(1, ease * 2), z: cur.z + dz * ease }, moved: true };
}

function removeWorm(ownerId) {
  const w = worms.get(ownerId);
  worms.delete(ownerId);
  try {
    if (w && isValid(w)) w.remove();
  } catch {}
}

function spawnWorm(player) {
  try {
    const l = player.location;
    const e = player.dimension.spawnEntity(WORM_TYPE, { x: l.x, y: l.y, z: l.z });
    e.addTag(COMPANION_TAG);
    e.setDynamicProperty(OWNER_PROP, player.id);
    try {
      e.nameTag = "";
    } catch {}
    worms.set(player.id, e);
    return e;
  } catch (err) {
    console.warn(`[TierPvP] companion spawn: ${err}`);
    return undefined;
  }
}

/** Spawn / remove the player's companion to match their choice + mode (menus call this). */
export function refreshCompanion(player) {
  if (!isValid(player)) return;
  let want = false;
  try {
    const s = session(player);
    const flashing = (s.flashUntil ?? 0) > system.currentTick;
    want = !!equippedCompanion(profileOf(player)) && companionAllowed(s.mode, flashing);
  } catch {}
  const have = worms.get(player.id);
  if (!want) {
    if (have) removeWorm(player.id);
    return;
  }
  if (!have || !isValid(have)) spawnWorm(player);
}

// Follow loop.
system.runInterval(() => {
  const online = new Set();
  for (const pl of world.getAllPlayers()) {
    online.add(pl.id);
    refreshCompanion(pl);
    const w = worms.get(pl.id);
    if (!w || !isValid(w)) continue;
    try {
      if (w.dimension.id !== pl.dimension.id) {
        removeWorm(pl.id);
        continue;
      }
      const view = pl.getViewDirection();
      const step = followStep(w.location, pl.location, view);
      if (step.moved) w.teleport(step.pos, { facingLocation: { x: pl.location.x, y: step.pos.y, z: pl.location.z } });
    } catch {}
  }
  for (const id of [...worms.keys()]) if (!online.has(id)) removeWorm(id);
}, CONFIG.v241.companion.followEveryTicks);

// Sweep: worms nobody owns any more (restart, crash, chunk reload).
system.runInterval(() => {
  try {
    const tracked = new Set([...worms.values()].filter((w) => isValid(w)).map((w) => w.id));
    for (const e of dim().getEntities({ type: WORM_TYPE })) if (!tracked.has(e.id) && !e.hasTag(SHOWCASE_TAG)) e.remove();
  } catch {}
}, 100);

world.afterEvents.playerLeave.subscribe((ev) => removeWorm(ev.playerId));
