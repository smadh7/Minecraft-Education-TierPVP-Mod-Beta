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
import { equippedCompanion, COMPANIONS, TEMP_COMPANIONS } from "./cosmetics.js";
import { isValid, dim } from "./util.js";

export const WORM_TYPE = "tpvp:toji_worm";
/** V2.8: the shared pet entity (variants, tools/gen-pets.mjs). */
export const PET_TYPE = "tpvp:pet";
export const COMPANION_TAG = "tpvp_companion";
/** V2.5: the static worm on the annex showcase pedestal (annex.js owns it; never swept here). */
export const SHOWCASE_TAG = "tpvp_showcase";
const OWNER_PROP = "tpvp:cowner";

/** ownerId -> (follower key -> entity). V2.8: several followers (companion + temporary duo). */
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

/**
 * V2.8: follow spot `side` blocks to the left (-) / right (+) of the owner
 * (the paired temporary duo walks on both sides). Pure.
 */
export function sideOffsetDir(dir, side) {
  const len = Math.hypot(dir.x, dir.z) || 1;
  // right-hand perpendicular of the view direction
  return { x: (-dir.z / len) * side, z: (dir.x / len) * side };
}

/**
 * V2.8: which followers should be out for an owner right now (pure).
 * @param {string|undefined} equipped  equipped companion id
 * @param {{ids:string[], until:number}|undefined} temp  temporary duo
 * @param {number} tick
 * @returns {{key:string, id:string, temp:boolean, side:number}[]}
 */
export function wantedFollowers(equipped, temp, tick) {
  const out = [];
  if (equipped) out.push({ key: `c:${equipped}`, id: equipped, temp: false, side: 0 });
  if (temp && temp.until > tick) temp.ids.forEach((id, i) => out.push({ key: `t:${id}`, id, temp: true, side: i === 0 ? -1.4 : 1.4 }));
  return out;
}

/** ownerId -> {ids, until} (temporary companions, memory only - never stored) */
const temps = new Map();
/** Give a player temporary companions for `ticks` (lobby / AFK only). */
export function giveTempCompanions(player, ids, ticks) {
  temps.set(player.id, { ids: ids.filter((id) => TEMP_COMPANIONS[id]), until: system.currentTick + ticks });
  refreshCompanion(player);
}
export function tempCompanionsOf(playerId) {
  const t = temps.get(playerId);
  return t && t.until > system.currentTick ? t : undefined;
}

function defOf(f) {
  return f.temp ? TEMP_COMPANIONS[f.id] : COMPANIONS[f.id];
}

function removeWorm(ownerId, key = undefined) {
  const map = worms.get(ownerId);
  if (!map) return;
  for (const [k, w] of [...map]) {
    if (key && k !== key) continue;
    map.delete(k);
    try {
      if (w && isValid(w)) w.remove();
    } catch {}
  }
  if (!map.size) worms.delete(ownerId);
}

function spawnWorm(player, f) {
  const def = defOf(f);
  if (!def) return undefined;
  try {
    const l = player.location;
    const e = player.dimension.spawnEntity(def.entity ?? WORM_TYPE, { x: l.x, y: l.y, z: l.z });
    e.addTag(COMPANION_TAG);
    e.setDynamicProperty(OWNER_PROP, player.id);
    if (def.variant !== undefined) {
      try {
        e.triggerEvent(`tpvp:variant_${def.variant}`);
        if (f.temp || def.variant === 1) e.triggerEvent("tpvp:small");
      } catch {}
    }
    try {
      e.nameTag = f.temp ? def.name : "";
    } catch {}
    let map = worms.get(player.id);
    if (!map) worms.set(player.id, (map = new Map()));
    map.set(f.key, e);
    return e;
  } catch (err) {
    console.warn(`[TierPvP] companion spawn: ${err}`);
    return undefined;
  }
}

/** Spawn / remove the player's companions to match their choice + mode (menus call this). */
export function refreshCompanion(player) {
  if (!isValid(player)) return;
  let wanted = [];
  try {
    const s = session(player);
    const flashing = (s.flashUntil ?? 0) > system.currentTick;
    if (companionAllowed(s.mode, flashing)) wanted = wantedFollowers(equippedCompanion(profileOf(player))?.id, temps.get(player.id), system.currentTick);
  } catch {}
  if (temps.has(player.id) && !(temps.get(player.id).until > system.currentTick)) temps.delete(player.id);
  const have = worms.get(player.id) ?? new Map();
  for (const k of [...have.keys()]) if (!wanted.some((f) => f.key === k) || !isValid(have.get(k))) removeWorm(player.id, k);
  for (const f of wanted) if (!worms.get(player.id)?.has(f.key)) spawnWorm(player, f);
}

// Follow loop.
system.runInterval(() => {
  const online = new Set();
  for (const pl of world.getAllPlayers()) {
    online.add(pl.id);
    refreshCompanion(pl);
    const map = worms.get(pl.id);
    if (!map) continue;
    const wanted = new Map(wantedFollowers(equippedCompanion(profileOf(pl))?.id, temps.get(pl.id), system.currentTick).map((f) => [f.key, f]));
    for (const [k, w] of map) {
      if (!isValid(w)) continue;
      try {
        if (w.dimension.id !== pl.dimension.id) {
          removeWorm(pl.id, k);
          continue;
        }
        const view = pl.getViewDirection();
        const side = wanted.get(k)?.side ?? 0;
        const o = sideOffsetDir(view, side);
        const anchor = { x: pl.location.x + o.x, y: pl.location.y, z: pl.location.z + o.z };
        const step = followStep(w.location, anchor, view, side ? 0.4 : 1.3);
        if (step.moved) w.teleport(step.pos, { facingLocation: { x: pl.location.x, y: step.pos.y, z: pl.location.z } });
      } catch {}
    }
  }
  for (const id of [...worms.keys()]) if (!online.has(id)) removeWorm(id);
  for (const id of [...temps.keys()]) if (!online.has(id)) temps.delete(id);
}, CONFIG.v241.companion.followEveryTicks);

// Sweep: companions nobody owns any more (restart, crash, chunk reload).
system.runInterval(() => {
  try {
    const tracked = new Set([...worms.values()].flatMap((m) => [...m.values()]).filter((w) => isValid(w)).map((w) => w.id));
    for (const type of [WORM_TYPE, PET_TYPE])
      for (const e of dim().getEntities({ type })) if (!tracked.has(e.id) && !e.hasTag(SHOWCASE_TAG) && e.hasTag(COMPANION_TAG)) e.remove();
  } catch {}
}, 100);

world.afterEvents.playerLeave.subscribe((ev) => {
  removeWorm(ev.playerId);
  temps.delete(ev.playerId);
});
