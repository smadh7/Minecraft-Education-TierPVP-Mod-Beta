// =============================================================================
//  Playtime tracker. Stored separately from the Elo profile (own dynamic
//  property per player: "tpvp:t:<id>" = seconds), so resetting Elo / tiers /
//  stats can never wipe it. Counted with real time (Date.now), capped per
//  step so a paused or frozen world does not inflate anybody's total.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { allProfiles, findProfileByName, onProfileLinked } from "./data.js";
import { fmtDuration } from "./format.js";

const KEY = (id) => `${CONFIG.ns}:t:${id}`;
/** id -> seconds (float, includes unsaved time) */
const totals = new Map();
/** id -> last Date.now() we credited */
const lastSeen = new Map();
const dirty = new Set();
/**
 * V2.7.1: ids whose stored playtime could not be read. They are shown as 0
 * but NEVER written (the old code cached 0 on a failed read and the next
 * flush overwrote the real total); the read is retried.
 */
const unreadable = new Set();

function load(id) {
  if (totals.has(id)) return totals.get(id);
  let v = 0;
  let raw;
  try {
    raw = world.getDynamicProperty(KEY(id));
  } catch (e) {
    if (!unreadable.has(id)) console.warn(`[TierPvP] playtime of ${id} could not be read (${e}); it is left untouched`);
    unreadable.add(id);
    return 0;
  }
  unreadable.delete(id);
  if (typeof raw === "number" && Number.isFinite(raw)) v = raw;
  else if (typeof raw === "string" && Number.isFinite(Number(raw))) v = Number(raw);
  else if (raw !== undefined) {
    // Not a number: keep the raw value before anything replaces it.
    try {
      const copy = `${CONFIG.ns}:bak:unreadable_t:${id}`;
      if (world.getDynamicProperty(copy) === undefined) world.setDynamicProperty(copy, String(raw));
    } catch {
      unreadable.add(id);
      return 0;
    }
  }
  totals.set(id, v);
  return v;
}

function flush(id) {
  if (!dirty.has(id)) return;
  if (unreadable.has(id) || !totals.has(id)) {
    dirty.delete(id);
    return;
  }
  dirty.delete(id);
  try {
    world.setDynamicProperty(KEY(id), Math.floor(totals.get(id) ?? 0));
  } catch (e) {
    console.warn(`[TierPvP] playtime save failed: ${e}`);
  }
}

/** Credit elapsed real time to everybody online. */
function tick() {
  const t = Date.now();
  const maxStep = CONFIG.playtime.maxStepSeconds;
  for (const p of world.getAllPlayers()) {
    const prev = lastSeen.get(p.id);
    lastSeen.set(p.id, t);
    if (prev === undefined) {
      load(p.id);
      continue;
    }
    load(p.id);
    if (unreadable.has(p.id)) continue; // never count on top of an unknown total
    const step = Math.min(maxStep, Math.max(0, (t - prev) / 1000));
    totals.set(p.id, load(p.id) + step);
    dirty.add(p.id);
  }
}

/** Total seconds for a player id (including the unsaved part). */
export function playtimeSeconds(id) {
  return Math.floor(load(id));
}

export function playtimeText(id) {
  return fmtDuration(playtimeSeconds(id));
}

/** Top N by playtime (offline players included). */
export function topByPlaytime(n = CONFIG.leaderboardSize) {
  return allProfiles()
    .map((p) => ({ id: p.id, name: p.name, seconds: playtimeSeconds(p.id) }))
    .filter((e) => e.seconds >= 60)
    .sort((a, b) => b.seconds - a.seconds)
    .slice(0, n);
}

/** Look up by (partial) name -> {name, seconds} or undefined. */
export function playtimeOfName(name) {
  const p = findProfileByName(name);
  return p ? { name: p.name, seconds: playtimeSeconds(p.id) } : undefined;
}

/** Admin: set / clear (never called by stat resets). */
export function setPlaytime(id, seconds) {
  unreadable.delete(id); // an explicit admin value
  totals.set(id, Math.max(0, seconds));
  dirty.add(id);
  flush(id);
}

/** Remove a player's stored playtime (only used to undo an import that created the profile). */
export function clearPlaytime(id) {
  totals.delete(id);
  dirty.delete(id);
  try {
    world.setDynamicProperty(KEY(id), undefined);
  } catch {}
}

/** Raw stored seconds (V2.3 export/import; does not touch the live counter). */
export function storedPlaytime(id) {
  if (totals.has(id)) return Math.floor(totals.get(id) ?? 0);
  try {
    const raw = world.getDynamicProperty(KEY(id));
    return typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : 0;
  } catch {
    return 0;
  }
}

// V2.3: an imported profile was linked to the joining player's real id ->
// carry the imported playtime over (the larger value wins, never lowered).
onProfileLinked((oldId, newId) => {
  load(oldId);
  load(newId);
  // V2.7.1: never overwrite (or delete) a total we cannot read.
  if (unreadable.has(newId) || unreadable.has(oldId)) return;
  const moved = storedPlaytime(oldId);
  totals.set(newId, Math.max(load(newId), moved));
  dirty.add(newId);
  flush(newId);
  try {
    if (world.getDynamicProperty(KEY(newId)) !== Math.floor(totals.get(newId) ?? 0)) return; // keep the old entry if the new one did not stick
  } catch {
    return;
  }
  totals.delete(oldId);
  try {
    world.setDynamicProperty(KEY(oldId), undefined);
  } catch {}
});

/** Diagnostics: is this player's stored playtime readable? */
export function playtimeReadable(id) {
  load(id);
  return !unreadable.has(id);
}

export function flushAll() {
  for (const id of [...dirty]) flush(id);
}

system.runInterval(tick, 20);
system.runInterval(flushAll, 20 * CONFIG.playtime.saveEverySeconds);
// V2.9.2: write unsaved playtime when the world closes.
try {
  system.beforeEvents.shutdown.subscribe(() => {
    try {
      flushAll();
    } catch {}
  });
} catch {}

world.afterEvents.playerLeave.subscribe((ev) => {
  // Credit the last partial second and save right away.
  const prev = lastSeen.get(ev.playerId);
  if (prev !== undefined) {
    const step = Math.min(CONFIG.playtime.maxStepSeconds, Math.max(0, (Date.now() - prev) / 1000));
    const base = load(ev.playerId);
    if (!unreadable.has(ev.playerId)) {
      totals.set(ev.playerId, base + step);
      dirty.add(ev.playerId);
    }
  }
  lastSeen.delete(ev.playerId);
  flush(ev.playerId);
});
