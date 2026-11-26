// =============================================================================
//  Persistent player profiles (world dynamic properties) + scoreboards.
//  Every player's profile is stored under its own key so the leaderboard can
//  include offline players and nothing hits the 32 KB per-property limit.
// =============================================================================
import { world, DisplaySlotId, ObjectiveSortOrder } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { KITS } from "./kits.js";
import { tierForElo, tierBadge } from "./tiers.js";

const KEY_PREFIX = `${CONFIG.ns}:p:`;

/**
 * @typedef {{e:number,k:number,d:number,w:number,l:number,g:number}} KitStats
 * @typedef {object} Profile
 * @property {string} id
 * @property {string} name
 * @property {number} elo
 * @property {number} peak
 * @property {number} kills
 * @property {number} deaths
 * @property {number} wins
 * @property {number} losses
 * @property {number} games    rated fights (for provisional K)
 * @property {number} streak
 * @property {number} bestStreak
 * @property {Record<string, KitStats>} kits
 * @property {{hints:boolean}} settings
 * @property {number} [combatLogs]
 * @property {number[]} [clTimes]   recent combat-log timestamps (ms)
 * @property {{w:number,l:number,boss:number,best:Record<string,number>}} [practice]
 * @property {number} [bestRank]    highest tier index already celebrated
 */

/** @type {Map<string, Profile>} */
const cache = new Map();
let loaded = false;

function blank(id, name) {
  return {
    id,
    name,
    elo: CONFIG.elo.start,
    peak: CONFIG.elo.start,
    kills: 0,
    deaths: 0,
    wins: 0,
    losses: 0,
    games: 0,
    streak: 0,
    bestStreak: 0,
    kits: {},
    settings: { hints: CONFIG.attributeSwap.defaultHints },
  };
}

function loadAll() {
  if (loaded) return;
  loaded = true;
  for (const k of world.getDynamicPropertyIds()) {
    if (!k.startsWith(KEY_PREFIX)) continue;
    try {
      const raw = world.getDynamicProperty(k);
      if (typeof raw !== "string") continue;
      const p = Object.assign(blank(k.slice(KEY_PREFIX.length), "?"), JSON.parse(raw));
      cache.set(p.id, p);
    } catch {}
  }
}

/** @returns {Profile} */
export function getProfile(id, name = undefined) {
  loadAll();
  let p = cache.get(id);
  if (!p) {
    p = blank(id, name ?? "?");
    cache.set(id, p);
    save(p);
  } else if (name && p.name !== name) {
    p.name = name;
    save(p);
  }
  return p;
}

export function profileOf(player) {
  return getProfile(player.id, player.name);
}

export function findProfileByName(name) {
  loadAll();
  const n = name.toLowerCase();
  for (const p of cache.values()) if (p.name.toLowerCase() === n) return p;
  for (const p of cache.values()) if (p.name.toLowerCase().startsWith(n)) return p;
  return undefined;
}

/** @param {Profile} p */
export function save(p) {
  try {
    world.setDynamicProperty(KEY_PREFIX + p.id, JSON.stringify(p));
  } catch (e) {
    console.warn(`[TierPvP] failed to save ${p.name}: ${e}`);
  }
}

/** @returns {KitStats} */
export function kitStats(p, kitId) {
  if (!p.kits[kitId]) p.kits[kitId] = { e: CONFIG.elo.start, k: 0, d: 0, w: 0, l: 0, g: 0 };
  return p.kits[kitId];
}

export function allProfiles() {
  loadAll();
  return [...cache.values()];
}

/** Top N by overall Elo (ties: more kills first). */
export function topByElo(n = CONFIG.leaderboardSize) {
  return allProfiles()
    .filter((p) => p.games > 0 || p.kills > 0)
    .sort((a, b) => b.elo - a.elo || b.kills - a.kills)
    .slice(0, n);
}

export function topByKills(n = CONFIG.leaderboardSize) {
  return allProfiles()
    .filter((p) => p.kills > 0)
    .sort((a, b) => b.kills - a.kills || b.elo - a.elo)
    .slice(0, n);
}

export function topByKit(kitId, n = CONFIG.leaderboardSize) {
  return allProfiles()
    .filter((p) => p.kits[kitId] && p.kits[kitId].g > 0)
    .sort((a, b) => b.kits[kitId].e - a.kits[kitId].e)
    .slice(0, n);
}

export function rankPosition(p) {
  const sorted = allProfiles().sort((a, b) => b.elo - a.elo || b.kills - a.kills);
  return sorted.findIndex((x) => x.id === p.id) + 1;
}

export function resetProfile(p) {
  const fresh = blank(p.id, p.name);
  // Kept across resets: preferences, practice record (never part of Elo),
  // combat-log history (anti-abuse) and already-celebrated titles.
  // Playtime lives in its own storage and is never touched here.
  fresh.settings = p.settings;
  for (const k of ["practice", "clTimes", "bestRank"]) if (p[k] !== undefined) fresh[k] = p[k];
  cache.set(p.id, fresh);
  save(fresh);
  return fresh;
}

export function knownKitIds() {
  return KITS.map((k) => k.id);
}

// ---------------------------------------------------------------------------
//  Scoreboards (shared with the optional chat add-on — scoreboards, unlike
//  dynamic properties, are visible to every pack)
// ---------------------------------------------------------------------------
export const OBJ = {
  tier: `${CONFIG.ns}_tier`,
  elo: `${CONFIG.ns}_elo`,
  hp: `${CONFIG.ns}_hp`,
  top: `${CONFIG.ns}_top`,
};

export function ensureObjectives() {
  const sb = world.scoreboard;
  const get = (id, display) => sb.getObjective(id) ?? sb.addObjective(id, display);
  get(OBJ.tier, "Tier");
  get(OBJ.elo, "Elo");
  const hp = get(OBJ.hp, "§cHP");
  if (CONFIG.healthBelowName) {
    try {
      sb.setObjectiveAtDisplaySlot(DisplaySlotId.BelowName, { objective: hp });
    } catch {}
  }
  if (CONFIG.sidebarLeaderboard) {
    const top = get(OBJ.top, "§6§lTOP ELO");
    try {
      sb.setObjectiveAtDisplaySlot(DisplaySlotId.Sidebar, { objective: top, sortOrder: ObjectiveSortOrder.Descending });
    } catch {}
  }
}

/** Mirror a player's tier/elo into scoreboards. */
export function syncScores(player) {
  try {
    const p = profileOf(player);
    world.scoreboard.getObjective(OBJ.tier)?.setScore(player, tierForElo(p.elo).rank);
    world.scoreboard.getObjective(OBJ.elo)?.setScore(player, p.elo);
  } catch {}
}

export function refreshSidebar() {
  if (!CONFIG.sidebarLeaderboard) return;
  const obj = world.scoreboard.getObjective(OBJ.top);
  if (!obj) return;
  try {
    for (const part of obj.getParticipants()) obj.removeParticipant(part);
    topByElo(10).forEach((p, i) => obj.setScore(`§e${i + 1}. ${tierBadge(tierForElo(p.elo))} §f${p.name}`, p.elo));
  } catch {}
}
