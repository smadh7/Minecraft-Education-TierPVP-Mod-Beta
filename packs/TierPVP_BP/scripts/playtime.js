// =============================================================================
//  Playtime tracker. Stored separately from the Elo profile (own dynamic
//  property per player: "tpvp:t:<id>" = seconds), so resetting Elo / tiers /
//  stats can never wipe it. Counted with real time (Date.now), capped per
//  step so a paused or frozen world does not inflate anybody's total.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { allProfiles, findProfileByName } from "./data.js";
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
