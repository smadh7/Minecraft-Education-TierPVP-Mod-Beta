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

function load(id) {
  if (totals.has(id)) return totals.get(id);
  let v = 0;
  try {
    const raw = world.getDynamicProperty(KEY(id));
    if (typeof raw === "number" && Number.isFinite(raw)) v = raw;
  } catch {}
  totals.set(id, v);
  return v;
}

function flush(id) {
  if (!dirty.has(id)) return;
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
  const moved = storedPlaytime(oldId);
  totals.set(newId, Math.max(load(newId), moved));
  dirty.add(newId);
  flush(newId);
  totals.delete(oldId);
  try {
    world.setDynamicProperty(KEY(oldId), undefined);
  } catch {}
});

export function flushAll() {
  for (const id of [...dirty]) flush(id);
}

system.runInterval(tick, 20);
system.runInterval(flushAll, 20 * CONFIG.playtime.saveEverySeconds);

world.afterEvents.playerLeave.subscribe((ev) => {
  // Credit the last partial second and save right away.
  const prev = lastSeen.get(ev.playerId);
  if (prev !== undefined) {
    const step = Math.min(CONFIG.playtime.maxStepSeconds, Math.max(0, (Date.now() - prev) / 1000));
    totals.set(ev.playerId, load(ev.playerId) + step);
    dirty.add(ev.playerId);
  }
  lastSeen.delete(ev.playerId);
  flush(ev.playerId);
});
