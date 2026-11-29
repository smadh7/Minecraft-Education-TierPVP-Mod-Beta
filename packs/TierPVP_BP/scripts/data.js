// =============================================================================
//  Persistent player profiles (world dynamic properties) + scoreboards.
//  Every player's profile is stored under its own key so the leaderboard can
//  include offline players and nothing hits the 32 KB per-property limit.
// =============================================================================
import { world, DisplaySlotId, ObjectiveSortOrder } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { KITS } from "./kits.js";
import { tierOf, tierBadge } from "./tiers.js";
import { clutchDefaults } from "./clutchlogic.js";
import { migrateProfile, applyV22Defaults, applyV24Defaults, applyV25Defaults, applyV26Defaults, applyV27Defaults, needsV24, needsV25, needsV26, needsV27, isPreV24, v24Defaults, chunkJson, PROFILE_SCHEMA, DATA_VERSION } from "./migrate.js";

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
 * @property {{hints:boolean, animal?:string, hud?:boolean, questHud?:boolean, watchFlashes?:boolean}} settings  hud: stats HUD shown (V2.2, default on); questHud: V2.4 quest tracker (default on)
 * @property {number} [combatLogs]
 * @property {number[]} [clTimes]   recent combat-log timestamps (ms)
 * @property {{w:number,l:number,boss:number,best:Record<string,number>}} [practice]
 * @property {number} [bestRank]    highest tier index already celebrated
 * @property {number} [schema]      storage schema (V2.1 = 2; V1/V2 had none)
 * @property {boolean} [placed]     finished placement (V2.1)
 * @property {boolean} [seenV21]    saw the V2.1 welcome note
 * @property {boolean} [seenV22]    saw the V2.2 welcome note
 * @property {boolean} [seenV23]    saw the V2.3 welcome note
 * @property {boolean} [seenV24]    saw the V2.4 welcome note
 * @property {string} [mace]        V2.4: Mace variant (perma | fireworks | noely), written when picked
 * @property {{title:string, flash:string, titles:string[], flashes:string[]}} [cos]  V2.4 cosmetics (equipped + unlocked)
 * @property {{active:string, prog:Record<string, Record<string, number>>, done:string[], claimed:string[], started:Record<string, number>}} [quests]  V2.4 quests
 * @property {Record<string, Record<string, number>>} [layouts]  V2.4 kit layouts (default slot -> chosen slot)
 * @property {{buttons:string[], eggs?:string[]}} [secret]  V2.4 secret quest progress (V2.5: + annex secrets `eggs`)
 * @property {number} [dataVersion]  additive data version (V2.4 = 24, V2.4.1 = 25, V2.5 = 26, V2.6 = 27, V2.7 = 28)
 * @property {import("./clutchlogic.js").ClutchStats} [clutch]  V2.5 Water Clutch (separate rating; written on first use)
 * @property {{e?:number, m?:number, h?:number}} [pk]  V2.5 best parkour times per route (ticks; written on first finish)
 * @property {boolean} [seenV25]    saw the V2.5 welcome note
 * @property {boolean} [seenV27]    saw the V2.7 welcome note
 * @property {Record<string, any>} [feats] V2.7 killstreak / feat records (streaklogic.js)
 * @property {Record<string, any>} [fx]    V2.7 trails + celebrations (cosmetics.js)
 * @property {{x:string,t:string,created?:boolean,link?:boolean}} [imp]  V2.3: written by /import (x = export id; link = waiting to be linked to the player by name)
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
    settings: { hints: CONFIG.attributeSwap.defaultHints, hud: true },
    placed: false,
    schema: PROFILE_SCHEMA,
    ...v24Defaults(),
    secret: { buttons: [], eggs: [] }, // V2.5: + annex secrets
    dataVersion: DATA_VERSION,
  };
}

function loadAll() {
  if (loaded) return;
  loaded = true;
  /** @type {[string, any][]} */
  const raws = [];
  for (const k of world.getDynamicPropertyIds()) {
    if (!k.startsWith(KEY_PREFIX)) continue;
    try {
      const raw = world.getDynamicProperty(k);
      if (typeof raw !== "string") continue;
      raws.push([k, JSON.parse(raw)]);
    } catch (e) {
      // Never drop a profile we cannot parse: keep a copy of the raw string
      // (a later save for this player would otherwise overwrite it).
      console.warn(`[TierPVP] could not read ${k}: ${e}`);
      try {
        const copyKey = `${BAK}unreadable:${k.slice(KEY_PREFIX.length)}`;
        if (world.getDynamicProperty(copyKey) === undefined) world.setDynamicProperty(copyKey, String(world.getDynamicProperty(k)));
      } catch {}
    }
  }
  // V2.2 safety copy: the profiles exactly as stored by the previous version
  // (written once per world, before V2.2 changes anything). V2.2 itself
  // only ever adds fields; see docs/MIGRATION.md.
  if (!backupExists("pre_v2_2")) {
    const n = writeBackup("pre_v2_2", raws.map(([, r]) => JSON.stringify(r)));
    if (n) console.log(`[TierPvP] backed up ${n} player profiles before the V2.2 update`);
  }
  // Pre-migration safety copy (written once, before anything is changed).
  const needsMigration = raws.some(([, r]) => !(typeof r?.schema === "number" && r.schema >= PROFILE_SCHEMA));
  if (needsMigration && !backupExists("pre_v2_1")) {
    const n = writeBackup("pre_v2_1", raws.map(([, r]) => JSON.stringify(r)));
    console.log(`[TierPvP] backed up ${n} player profiles before the V2.1 migration`);
  }
  // V2.4 safety copy (written once per world, before V2.4 adds its fields).
  if (raws.some(([, r]) => isPreV24(r)) && !backupExists("pre_v2_4")) {
    const n = writeBackup("pre_v2_4", raws.map(([, r]) => JSON.stringify(r)));
    if (n) console.log(`[TierPvP] backed up ${n} player profiles before the V2.4 update`);
  } else if (raws.some(([, r]) => needsV24(r)) && !backupExists("pre_v2_4_1")) {
    // V2.4.1 safety copy (V2.4.0 worlds; a world coming straight from V2.3
    // already got the identical pre_v2_4 copy above).
    const n = writeBackup("pre_v2_4_1", raws.map(([, r]) => JSON.stringify(r)));
    if (n) console.log(`[TierPvP] backed up ${n} player profiles before the V2.4.1 update`);
  } else if (raws.some(([, r]) => needsV25(r)) && !backupExists("pre_v2_5")) {
    // V2.5 safety copy (V2.4.1 worlds; older worlds got an identical copy above).
    const n = writeBackup("pre_v2_5", raws.map(([, r]) => JSON.stringify(r)));
    if (n) console.log(`[TierPvP] backed up ${n} player profiles before the V2.5 update`);
  } else if (raws.some(([, r]) => needsV26(r)) && !backupExists("pre_v2_6")) {
    // V2.6 safety copy (V2.5 worlds; older worlds got an identical copy above).
    const n = writeBackup("pre_v2_6", raws.map(([, r]) => JSON.stringify(r)));
    if (n) console.log(`[TierPvP] backed up ${n} player profiles before the V2.6 update`);
  } else if (raws.some(([, r]) => needsV27(r)) && !backupExists("pre_v2_7")) {
    // V2.7 safety copy (V2.6 worlds; older worlds got an identical copy above).
    const n = writeBackup("pre_v2_7", raws.map(([, r]) => JSON.stringify(r)));
    if (n) console.log(`[TierPvP] backed up ${n} player profiles before the V2.7 update`);
  }
  let migrated = 0;
  for (const [k, r] of raws) {
    const res = migrateProfile(r, CONFIG.elo);
    const base = blank(k.slice(KEY_PREFIX.length), "?");
    // V2.4 fields come from applyV24Defaults (so damaged ones are kept as legacy_*), not from blank().
    for (const f of ["cos", "quests", "layouts", "secret", "dataVersion"]) delete base[f];
    // (V2.5 fields come from applyV25Defaults the same way.)
    const p = Object.assign(base, res.profile);
    const a22 = applyV22Defaults(p);
    const a24 = applyV24Defaults(p);
    const a25 = applyV25Defaults(p);
    const a26 = applyV26Defaults(p);
    const a27 = applyV27Defaults(p);
    const added = a22 || a24 || a25 || a26 || a27;
    cache.set(p.id, p);
    if (res.changed || added) {
      migrated++;
      save(p);
    }
  }
  if (migrated) console.log(`[TierPVP] updated ${migrated} profile(s) to schema ${PROFILE_SCHEMA} + V2.2 defaults (all stats kept)`);
}

// ---------------------------------------------------------------------------
//  Backups (world dynamic properties, chunked). Profiles are copied as-is.
// ---------------------------------------------------------------------------
const BAK = `${CONFIG.ns}:bak:`;

export function backupExists(label) {
  try {
    return typeof world.getDynamicProperty(`${BAK}${label}:meta`) === "string";
  } catch {
    return false;
  }
}

/** @returns {{label:string,count:number,chunks:number,time:number}|undefined} */
export function backupInfo(label) {
  try {
    const raw = world.getDynamicProperty(`${BAK}${label}:meta`);
    return typeof raw === "string" ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Write a backup of profile JSON strings. Returns the profile count.
 * @param {string} label
 * @param {string[]} [items] defaults to every cached profile
 */
export function writeBackup(label, items = undefined) {
  const list = items ?? [...cache.values()].map((p) => JSON.stringify(p));
  const chunks = chunkJson(list);
  const old = backupInfo(label);
  try {
    chunks.forEach((c, i) => world.setDynamicProperty(`${BAK}${label}:${i}`, c));
    for (let i = chunks.length; i < (old?.chunks ?? 0); i++) world.setDynamicProperty(`${BAK}${label}:${i}`, undefined);
    world.setDynamicProperty(`${BAK}${label}:meta`, JSON.stringify({ label, count: list.length, chunks: chunks.length, time: Date.now() }));
  } catch (e) {
    console.warn(`[TierPvP] backup ${label} failed: ${e}`);
    return 0;
  }
  return list.length;
}

/** Read a backup back as profile objects. */
export function readBackup(label) {
  const info = backupInfo(label);
  if (!info) return [];
  const out = [];
  for (let i = 0; i < info.chunks; i++) {
    try {
      const raw = world.getDynamicProperty(`${BAK}${label}:${i}`);
      if (typeof raw === "string") out.push(...JSON.parse(raw));
    } catch {}
  }
  return out;
}

/**
 * Restore every profile from a backup (admin action). The current data is
 * backed up first under "before_restore", so a restore can be undone.
 * Restored profiles go through the normal migration again.
 */
export function restoreBackup(label) {
  loadAll();
  const list = readBackup(label);
  if (list.length === 0) return 0;
  writeBackup("before_restore");
  for (const r of list) {
    if (!r || typeof r.id !== "string") continue;
    const res = migrateProfile(r, CONFIG.elo);
    const p = Object.assign(blank(r.id, r.name ?? "?"), res.profile);
    applyV22Defaults(p);
    applyV24Defaults(p); // a pre_v2_4 backup holds V2.3-shaped profiles
    applyV25Defaults(p);
    applyV26Defaults(p);
    applyV27Defaults(p);
    cache.set(p.id, p);
    save(p);
  }
  return list.length;
}

/** Called as (oldId, newId) when an imported profile is linked to a joining player. */
const linkListeners = [];
export function onProfileLinked(fn) {
  linkListeners.push(fn);
}

/**
 * V2.3: a player joins this world for the first time and a profile with the
 * same name was imported from another world (player ids differ per world):
 * move it to the real id so the player keeps their stats.
 * @returns {Profile|undefined}
 */
function linkImported(id, name) {
  if (!name) return undefined;
  const n = name.toLowerCase();
  for (const p of cache.values()) {
    if (p.id === id || p.imp?.link !== true || String(p.name).toLowerCase() !== n) continue;
    const oldId = p.id;
    try {
      world.setDynamicProperty(KEY_PREFIX + oldId, undefined);
    } catch {}
    cache.delete(oldId);
    p.id = id;
    p.name = name;
    p.imp = { ...p.imp, link: false };
    cache.set(id, p);
    save(p);
    for (const fn of linkListeners) {
      try {
        fn(oldId, id);
      } catch (e) {
        console.warn(`[TierPvP] link listener: ${e}`);
      }
    }
    console.log(`[TierPvP] linked imported profile of ${name} (${oldId} -> ${id})`);
    return p;
  }
  return undefined;
}

/** @returns {Profile} */
export function getProfile(id, name = undefined) {
  loadAll();
  let p = cache.get(id) ?? linkImported(id, name);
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
    // V2.4: final tie-break on the id, so equal players always get the same
    // order (the #1-#3 titles use exactly this order: cosmetics.js eloOrder).
    .sort((a, b) => b.elo - a.elo || b.kills - a.kills || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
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
  /** @type {Profile} */
  const fresh = blank(p.id, p.name);
  // Kept across resets: preferences, practice record (never part of Elo),
  // combat-log history (anti-abuse) and already-celebrated titles.
  // Playtime lives in its own storage and is never touched here.
  fresh.settings = p.settings;
  // V2.4: unlocked cosmetics, quest progress, layouts and the Mace variant are
  // earned / chosen by the player, not stats: also kept.
  // V2.5: parkour times and the Water Clutch TRAINING record are kept too
  // (the rated Water Clutch block is a stat and is reset with the rest).
  // V2.7: trails / celebrations (fx) are unlocks and are kept; killstreak records (feats) are stats and reset.
  for (const k of ["practice", "clTimes", "bestRank", "cos", "quests", "layouts", "secret", "mace", "spear", "pk", "fx"]) if (p[k] !== undefined) fresh[k] = p[k];
  if (p.clutch?.train && typeof p.clutch.train === "object") fresh.clutch = { ...clutchDefaults(CONFIG.clutch), train: { ...p.clutch.train } };
  cache.set(p.id, fresh);
  save(fresh);
  return fresh;
}

/**
 * V2.3 import: store a complete, already validated profile (creates or
 * replaces). Missing fields get today's defaults.
 * @param {Record<string, any>} data
 */
export function importProfile(data) {
  loadAll();
  const p = Object.assign(blank(data.id, data.name), data);
  applyV22Defaults(p);
  applyV24Defaults(p); // V2.3 exports carry no V2.4 fields
  applyV25Defaults(p);
  applyV26Defaults(p);
  applyV27Defaults(p);
  cache.set(p.id, p);
  save(p);
  return p;
}

/** V2.3 import undo: remove a profile that an import created. */
export function deleteProfile(id) {
  loadAll();
  cache.delete(id);
  try {
    world.setDynamicProperty(KEY_PREFIX + id, undefined);
  } catch {}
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
    world.scoreboard.getObjective(OBJ.tier)?.setScore(player, tierOf(p).rank);
    world.scoreboard.getObjective(OBJ.elo)?.setScore(player, p.elo);
  } catch {}
}

export function refreshSidebar() {
  if (!CONFIG.sidebarLeaderboard) return;
  const obj = world.scoreboard.getObjective(OBJ.top);
  if (!obj) return;
  try {
    for (const part of obj.getParticipants()) obj.removeParticipant(part);
    topByElo(10).forEach((p, i) => obj.setScore(`§e${i + 1}. ${tierBadge(tierOf(p))} §f${p.name}`, p.elo));
  } catch {}
}
