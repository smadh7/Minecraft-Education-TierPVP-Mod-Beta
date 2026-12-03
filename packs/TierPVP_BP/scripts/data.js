// =============================================================================
//  Persistent player profiles (world dynamic properties) + scoreboards.
//  Every player's profile is stored under its own key so the leaderboard can
//  include offline players and nothing hits the 32 KB per-property limit.
// =============================================================================
import { world, system, DisplaySlotId, ObjectiveSortOrder } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { KITS } from "./kits.js";
import { tierOf, tierBadge } from "./tiers.js";
import { clutchDefaults } from "./clutchlogic.js";
import { migrateProfile, applyV22Defaults, applyV24Defaults, applyV25Defaults, applyV26Defaults, applyV27Defaults, needsV24, needsV25, needsV26, needsV27, isPreV24, v24Defaults, chunkJson, PROFILE_SCHEMA, DATA_VERSION, hasProgress, mergeRecovered, missingFields } from "./migrate.js";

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
 * @property {{hints:boolean, animal?:string, hud?:boolean, questHud?:boolean, watchFlashes?:boolean, flashFx?:string, flashSkip?:boolean, vowAsk?:Record<string,boolean>}} settings  hud: stats HUD shown (V2.2, default on); questHud: V2.4 quest tracker (default on); flashFx: V2.10 flash screen effects "full"|"soft"|"off" (absent = full); flashSkip: V2.11 ALLOW SKIPPING VICTORY FLASHES (absent = on); vowAsk: V2.12 {kitId:false} = skip the kit-pick vow step (absent = ask)
 * @property {number} [combatLogs]
 * @property {number[]} [clTimes]   recent combat-log timestamps (ms)
 * @property {[string, number][]} [rk]  V2.11 recent FFA kills [victimId, ms] (per-pair 60 s repeat window; pruned on every kill)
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
 * @property {Record<string, Record<string, number>>} [layouts]  V2.4 kit layouts (default slot -> chosen slot; V2.8: slot 36 = offhand)
 * @property {{buttons:string[], eggs?:string[]}} [secret]  V2.4 secret quest progress (V2.5: + annex secrets `eggs`)
 * @property {number} [dataVersion]  additive data version (V2.4 = 24, V2.4.1 = 25, V2.5 = 26, V2.6 = 27, V2.7 = 28)
 * @property {import("./clutchlogic.js").ClutchStats} [clutch]  V2.5 Water Clutch (separate rating; written on first use)
 * @property {{e?:number, m?:number, h?:number}} [pk]  V2.5 best parkour times per route (ticks; written on first finish)
 * @property {boolean} [seenV25]    saw the V2.5 welcome note
 * @property {boolean} [seenV27]    saw the V2.7 welcome note
 * @property {boolean} [seenV28]    saw the V2.8 welcome note (tier ladder relabel)
 * @property {boolean} [seenV291]   saw the V2.9.1 welcome note
 * @property {Record<string, any>} [feats] V2.7 killstreak / feat records (streaklogic.js)
 * @property {{active:string, prog:number, kept:string[], cd:number, pact?:string, legacy_pact?:any}} [vows] V2.8 Binding Vows (vowlogic.js); V2.11 pact slot
 * @property {Record<string, any>} [fx]    V2.7 trails + celebrations (cosmetics.js)
 * @property {number} [resetAt]   V2.7.1: time of the last admin reset (backup recovery never undoes it)
 * @property {{from:string, at:number}} [recovered] V2.7.1: restored from this backup (profile was empty)
 * @property {string[]} [prevIds]  V2.7.1: earlier player ids (profile moved after an id change)
 * @property {{x:string,t:string,created?:boolean,link?:boolean}} [imp]  V2.3: written by /import (x = export id; link = waiting to be linked to the player by name)
 */

/** @type {Map<string, Profile>} */
const cache = new Map();

// ---------------------------------------------------------------------------
//  V2.7.1 save-data safety. The data-loss path found in V2.7.0 (it exists
//  unchanged since V2.1; see docs/MIGRATION.md "V2.7.1"): loadAll() marked
//  the data as loaded BEFORE reading it, and getProfile() saved a brand-new
//  blank profile for any id that was not in the cache, without checking
//  storage first. So one failed or empty read left the cache empty for the
//  whole session, and the next profile lookup wrote 750-Elo blanks OVER
//  the real profiles (reproduced in tests/persistence.test.mjs). Unreadable
//  or non-object values were replaced the same way, and a player whose id
//  changed got a new blank while their real profile sat unused.
//  Now:
//   * the data counts as loaded only after it was read successfully; until
//     then players get a temporary stand-in that is NEVER written, the read
//     is retried and admins are told;
//   * getProfile() checks storage before creating anything, recovers a
//     profile whose player id changed (unique name) and only creates a new
//     profile when nothing is stored for that player;
//   * save() refuses stand-ins, outdated copies and an empty profile over a
//     stored one with progress; failed saves are retried;
//   * unreadable values are copied to a backup before anything replaces them;
//   * "pre_v2_7_1" backs up every profile + playtime before V2.7.1 writes.
// ---------------------------------------------------------------------------
const D = () => /** @type {any} */ (CONFIG.data ?? {});
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const nowTick = () => {
  try {
    return system.currentTick;
  } catch {
    return 0;
  }
};

/** Diagnostics state (no personal data beyond player names). */
const health = {
  loaded: false,
  attempts: 0,
  lastAttemptTick: -1e9,
  lastError: "",
  stored: 0,
  migrated: 0,
  /** id -> what happened to it this session */
  migratedIds: new Set(),
  createdIds: new Set(),
  /** {name, why, kept} */
  unreadable: [],
  /** ids whose stored value cannot be read: never written this session */
  blocked: new Set(),
  /** ids whose unreadable value was copied to a backup (may be replaced) */
  replaceable: new Set(),
  recoveredByName: [],
  recoveredFromBackup: [],
  saves: 0,
  failedSaves: 0,
  refused: 0,
  lastSaveError: "",
  /** ids with a save that failed and is waiting for a retry */
  pending: new Set(),
  /** id -> true = last save ok, false = failed */
  lastSave: new Map(),
  backupsWritten: [],
};
/** Profiles handed out while the data could not be read (never saved). */
const standIns = new WeakSet();
const tmp = new Map();
/** V2.9.2: ids blocked only because their key could not be READ (tick of the failure) -> read again later. */
const readBlockedAt = new Map();
/** Objects that may replace a stored profile with progress (admin reset / restore / import). */
const allowEmpty = new WeakSet();

const alertListeners = [];
const alerts = [];
/** Called with a text whenever something about the save data needs an admin. */
export function onDataAlert(fn) {
  alertListeners.push(fn);
}
function alertAdmin(text) {
  console.warn(`[TierPvP] DATA: ${text}`);
  alerts.push({ t: Date.now(), text });
  if (alerts.length > 30) alerts.shift();
  for (const fn of alertListeners) {
    try {
      fn(text);
    } catch {}
  }
}
/** Recent data warnings (diagnostics). */
export function dataAlerts() {
  return alerts.map((a) => a.text);
}

/** @returns {{ok:boolean, raw?:any, error?:string}} */
function readKey(k) {
  try {
    return { ok: true, raw: world.getDynamicProperty(k) };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

/** Write + read back. @returns {boolean} */
function writeVerified(k, value) {
  try {
    world.setDynamicProperty(k, value);
    return world.getDynamicProperty(k) === value;
  } catch {
    return false;
  }
}

/**
 * Keep a copy of a stored value that cannot be used as a profile, BEFORE
 * anything may replace it. @returns {boolean} copy exists (verified)
 */
function keepUnreadable(id, raw, why) {
  const text = typeof raw === "string" ? raw : (() => {
    try {
      return JSON.stringify(raw) ?? String(raw);
    } catch {
      return String(raw);
    }
  })();
  const base = `${BAK}unreadable:${id}`;
  let kept = false;
  const existing = readKey(base);
  if (existing.ok && existing.raw === text) kept = true;
  else if (existing.ok && existing.raw === undefined) kept = writeVerified(base, text);
  else kept = writeVerified(`${base}:${Date.now()}`, text); // an older, different copy is never overwritten
  health.unreadable.push({ id, why, kept });
  if (kept) health.replaceable.add(id);
  else health.blocked.add(id);
  alertAdmin(`a saved profile could not be read (${why})${kept ? ` - its raw value is kept as backup "unreadable:${id}"` : " and could not be backed up, so it is left untouched"}.`);
  return kept;
}

/** Turn a parsed stored profile into a current one (all migrations; never drops a field). */
function prepare(id, r) {
  const res = migrateProfile(r, CONFIG.elo);
  const base = blank(id, "?");
  // V2.4 fields come from applyV24Defaults (so damaged ones are kept as legacy_*), not from blank().
  for (const f of ["cos", "quests", "layouts", "secret", "dataVersion"]) delete base[f];
  // (V2.5 fields come from applyV25Defaults the same way.)
  const p = Object.assign(base, res.profile);
  let fixedId = false;
  // V2.7.1: the storage key decides who this profile belongs to (a damaged
  // `id` field used to make later saves go to another key = a duplicate).
  if (p.id !== id) {
    if (p.legacy_id === undefined && p.id !== undefined) p.legacy_id = p.id;
    p.id = id;
    fixedId = true;
  }
  if (typeof p.name !== "string") {
    if (p.name !== undefined && p.legacy_name === undefined) p.legacy_name = p.name;
    p.name = "?";
    fixedId = true;
  }
  // V2.7.1: core fields with a damaged type (they crashed every menu that
  // read them) are kept under legacy_<name> and get their default.
  const fresh = blank(id, p.name);
  for (const k of ["kits", "settings"]) {
    if (!isObj(p[k])) {
      if (p[`legacy_${k}`] === undefined) p[`legacy_${k}`] = p[k] ?? null;
      p[k] = fresh[k];
      fixedId = true;
    }
  }
  for (const k of ["elo", "peak", "kills", "deaths", "wins", "losses", "games", "streak", "bestStreak"]) {
    if (typeof p[k] !== "number" || !Number.isFinite(p[k])) {
      if (p[`legacy_${k}`] === undefined) p[`legacy_${k}`] = p[k] ?? null;
      p[k] = fresh[k];
      fixedId = true;
    }
  }
  const a22 = applyV22Defaults(p);
  const a24 = applyV24Defaults(p);
  const a25 = applyV25Defaults(p);
  const a26 = applyV26Defaults(p);
  const a27 = applyV27Defaults(p);
  return { p, changed: res.changed || a22 || a24 || a25 || a26 || a27 || fixedId };
}

/** Parse a stored value. @returns {{ok:boolean, obj?:any, why?:string}} */
function parseStored(raw) {
  if (typeof raw !== "string") return { ok: false, why: `stored as ${raw === null ? "null" : typeof raw}, not text` };
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    return { ok: false, why: `damaged JSON: ${String(e).slice(0, 60)}` };
  }
  if (!isObj(obj)) return { ok: false, why: `not a profile (${Array.isArray(obj) ? "list" : obj === null ? "null" : typeof obj})` };
  return { ok: true, obj };
}

/**
 * Read every stored profile once. Returns false (and changes NOTHING) when
 * the data cannot be read; it is retried later.
 */
function loadAll() {
  if (health.loaded) return true;
  const t = nowTick();
  if (health.attempts > 0 && t >= health.lastAttemptTick && t - health.lastAttemptTick < (D().retryTicks ?? 40)) return false;
  health.lastAttemptTick = t;
  health.attempts++;
  let ids;
  try {
    ids = world.getDynamicPropertyIds();
    if (!Array.isArray(ids)) throw new Error("no list of saved properties");
  } catch (e) {
    health.lastError = String(e);
    if (health.attempts === 1 || health.attempts % 15 === 0)
      alertAdmin(`the saved player data could not be read yet (${health.lastError}). Nothing is overwritten: until it can be read, progress is NOT saved. Retrying.`);
    return false;
  }
  /** @type {[string, any, string][]} key, parsed, raw text */
  const raws = [];
  for (const k of ids) {
    if (typeof k !== "string" || !k.startsWith(KEY_PREFIX)) continue;
    const id = k.slice(KEY_PREFIX.length);
    const r = readKey(k);
    if (!r.ok) {
      health.blocked.add(id);
      readBlockedAt.set(id, t);
      health.unreadable.push({ id, why: r.error, kept: false });
      alertAdmin(`the saved profile ${id} could not be read (${r.error}); it is left untouched.`);
      continue;
    }
    if (r.raw === undefined) continue;
    const parsed = parseStored(r.raw);
    if (!parsed.ok) {
      keepUnreadable(id, r.raw, parsed.why);
      continue;
    }
    raws.push([k, parsed.obj, /** @type {string} */ (r.raw)]);
  }
  health.loaded = true;
  health.stored = raws.length;
  tmp.clear();
  // V2.7.1 safety copy: every profile EXACTLY as stored (raw text) + every
  // playtime value, before V2.7.1 changes anything. Written once per world.
  let backupOk = true;
  if (!backupExists("pre_v2_7_1")) {
    const n = writeBackup("pre_v2_7_1", raws.map(([, , raw]) => raw));
    backupOk = backupExists("pre_v2_7_1") && n === raws.length;
    const times = [];
    for (const k of ids) {
      if (typeof k !== "string" || !k.startsWith(PLAYTIME_PREFIX)) continue;
      const r = readKey(k);
      if (r.ok && r.raw !== undefined) times.push(JSON.stringify({ pid: k.slice(PLAYTIME_PREFIX.length), s: r.raw }));
    }
    if (times.length) writeBackup("pre_v2_7_1_playtime", times);
    if (backupOk) {
      health.backupsWritten.push("pre_v2_7_1");
      if (n) console.log(`[TierPvP] backed up ${n} player profiles (+${times.length} playtimes) before the V2.7.1 update`);
    } else alertAdmin(`the "pre_v2_7_1" backup could not be written (tried again next start). Profiles are loaded; the bulk migration is skipped and a profile is only written when it changes in play (the stored fields are always kept).`);
  }
  // V2.8 safety copy, same method as V2.7.1 (raw text + playtimes), once per
  // world, before V2.8 writes anything (tier notice, vows, pets, swap Elo).
  if (!backupExists("pre_v2_8")) {
    const n = writeBackup("pre_v2_8", raws.map(([, , raw]) => raw));
    const ok8 = backupExists("pre_v2_8") && n === raws.length;
    const times = [];
    for (const k of ids) {
      if (typeof k !== "string" || !k.startsWith(PLAYTIME_PREFIX)) continue;
      const r = readKey(k);
      if (r.ok && r.raw !== undefined) times.push(JSON.stringify({ pid: k.slice(PLAYTIME_PREFIX.length), s: r.raw }));
    }
    if (times.length) writeBackup("pre_v2_8_playtime", times);
    if (ok8) {
      health.backupsWritten.push("pre_v2_8");
      if (n) console.log(`[TierPvP] backed up ${n} player profiles (+${times.length} playtimes) before the V2.8 update`);
    } else {
      backupOk = false;
      alertAdmin(`the "pre_v2_8" backup could not be written (tried again next start). Profiles are loaded; the bulk migration is skipped and a profile is only written when it changes in play (the stored fields are always kept).`);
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
    const id = k.slice(KEY_PREFIX.length);
    const { p, changed } = prepare(id, r);
    cache.set(p.id, p);
    if (changed) {
      migrated++;
      health.migratedIds.add(p.id);
      if (backupOk) save(p);
    }
  }
  health.migrated = migrated;
  if (migrated) console.log(`[TierPVP] updated ${migrated} profile(s) to schema ${PROFILE_SCHEMA} + V2.2 defaults (all stats kept)`);
  if (backupOk && D().recoverFromBackups !== false) recoverEmptyFromBackups();
  return true;
}

/** Ids an admin reset / set on purpose (admin log), so a backup never undoes it. */
function adminTouchedIds() {
  const out = new Set();
  const r = readKey(`${CONFIG.ns}:adminlog`);
  if (!r.ok) return undefined; // V2.9.2: unknown -> no backup recovery this time (tried again at the next start)
  if (typeof r.raw !== "string") return out;
  try {
    for (const e of JSON.parse(r.raw)) if (e && typeof e.id === "string" && (e.op === "reset" || e.op === "set" || e.op === "sub")) out.add(e.id);
  } catch {}
  return out;
}

/**
 * V2.7.1: an EMPTY saved profile (no stats, no unlocks) whose player still
 * has progress in one of the automatic backups gets that progress back
 * (newest backup first). This repairs worlds where the old code already
 * wrote blanks over real profiles. Never runs for admin resets.
 */
function recoverEmptyFromBackups() {
  const start = CONFIG.elo.start;
  const empty = [...cache.values()].filter((p) => !hasProgress(p, start) && !p.resetAt && !p.recovered);
  if (!empty.length) return;
  const skip = adminTouchedIds();
  if (!skip) return;
  const todo = new Map(empty.filter((p) => !skip.has(p.id)).map((p) => [p.id, p]));
  if (!todo.size) return;
  /** @type {{label:string, time:number}[]} */
  const labels = [];
  for (const k of world.getDynamicPropertyIds()) {
    const m = typeof k === "string" ? k.match(/^[^:]+:bak:(.+):meta$/) : null;
    if (!m || m[1].endsWith("_playtime")) continue;
    const info = backupInfo(m[1]);
    if (info) labels.push({ label: m[1], time: Number(info.time) || 0 });
  }
  labels.sort((a, b) => b.time - a.time);
  for (const { label } of labels) {
    if (!todo.size) break;
    for (const r of readBackup(label)) {
      if (!isObj(r) || typeof r.id !== "string" || !todo.has(r.id) || !hasProgress(r, start)) continue;
      const cur = todo.get(r.id);
      const { p: found } = prepare(r.id, JSON.parse(JSON.stringify(r)));
      const merged = /** @type {Profile} */ (mergeRecovered(found, cur));
      merged.id = cur.id;
      if (cur.name && cur.name !== "?") merged.name = cur.name;
      merged.recovered = { from: label, at: Date.now() };
      cache.set(merged.id, merged);
      allowEmpty.add(merged);
      if (save(merged)) {
        todo.delete(r.id);
        health.recoveredFromBackup.push({ name: merged.name, from: label });
        alertAdmin(`${merged.name}'s saved profile was empty, but backup "${label}" still had their progress (Elo ${merged.elo}, ${merged.kills} kills): restored.`);
      } else {
        cache.set(cur.id, cur);
      }
    }
  }
}

/** A temporary profile while the data cannot be read: shown, never saved. */
function standIn(id, name) {
  let p = tmp.get(id);
  if (!p) {
    p = blank(id, name ?? "?");
    standIns.add(p);
    tmp.set(id, p);
  }
  return p;
}

/** Is this profile a temporary stand-in (data not readable)? */
export function isStandIn(p) {
  return standIns.has(p);
}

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

// ---------------------------------------------------------------------------
//  Backups (world dynamic properties, chunked). Profiles are copied as-is.
// ---------------------------------------------------------------------------
const BAK = `${CONFIG.ns}:bak:`;
const PLAYTIME_PREFIX = `${CONFIG.ns}:t:`;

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
  if (!loadAll()) return 0;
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
    allowEmpty.add(p);
    save(p);
  }
  return list.length;
}

/** Called as (oldId, newId) when an imported profile is linked to a joining player. */
const linkListeners = [];
export function onProfileLinked(fn) {
  linkListeners.push(fn);
}

/** Move a cached profile to a new player id (copy written + verified before the old key goes). */
function moveProfile(p, newId, name, why) {
  const oldId = p.id;
  if (!writeVerified(`${BAK}idchange:${oldId}`, JSON.stringify(p))) {
    alertAdmin(`could not back up ${p.name}'s profile before moving it to their new player id; nothing was moved.`);
    return false;
  }
  cache.delete(oldId);
  p.id = newId;
  p.name = name;
  cache.set(newId, p);
  if (!save(p)) {
    // Undo: the profile stays where it was.
    cache.delete(newId);
    p.id = oldId;
    cache.set(oldId, p);
    return false;
  }
  try {
    world.setDynamicProperty(KEY_PREFIX + oldId, undefined);
  } catch {}
  for (const fn of linkListeners) {
    try {
      fn(oldId, newId);
    } catch (e) {
      console.warn(`[TierPvP] link listener: ${e}`);
    }
  }
  console.log(`[TierPvP] ${why} ${name} (${oldId} -> ${newId})`);
  return true;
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
    const before = p.imp;
    p.imp = { ...p.imp, link: false };
    if (moveProfile(p, id, name, "linked imported profile of")) return p;
    p.imp = before;
    return undefined;
  }
  return undefined;
}

/**
 * V2.7.1: a player joins with a NEW player id (world copied / re-hosted /
 * account re-linked) but their profile is stored under the old one. Exactly
 * one saved profile with the same name whose owner is not online = theirs.
 * @returns {Profile|undefined}
 */
function recoverByName(id, name) {
  if (D().recoverByName === false || !name || name === "?") return undefined;
  const n = name.toLowerCase();
  let online = new Set();
  try {
    online = new Set(world.getAllPlayers().map((pl) => pl.id));
  } catch {}
  const matches = [...cache.values()].filter((p) => p.id !== id && String(p.name).toLowerCase() === n && !online.has(p.id));
  if (matches.length > 1) {
    alertAdmin(`${name} joined with a new player id and ${matches.length} saved profiles have that name, so none was moved automatically (no guessing). /datacheck ${name}`);
    return undefined;
  }
  const p = matches[0];
  if (!p) return undefined;
  const oldId = p.id;
  if (!moveProfile(p, id, name, "recovered the profile (player id changed) of")) return undefined;
  p.prevIds = [...(Array.isArray(p.prevIds) ? p.prevIds : []), oldId].slice(-5);
  save(p);
  health.recoveredByName.push({ name, oldId });
  alertAdmin(`${name} joined with a new player id; their saved profile (Elo ${p.elo}, ${p.kills} kills) was moved to it instead of starting over (copy kept as backup "idchange:${oldId}").`);
  return p;
}

/** @returns {Profile} */
export function getProfile(id, name = undefined) {
  if (!loadAll()) return standIn(id, name);
  let p = cache.get(id);
  if (!p) {
    if (health.blocked.has(id)) {
      // V2.9.2: a profile that only failed to READ is read again after the
      // retry delay (before, it stayed a never-saved stand-in for the whole
      // session, so a short storage hiccup cost that player a session of
      // progress). A damaged value that could not be backed up stays blocked.
      const at = readBlockedAt.get(id);
      if (at === undefined || Math.abs(nowTick() - at) < (D().retryTicks ?? 40)) return standIn(id, name);
      health.blocked.delete(id);
      readBlockedAt.delete(id);
    }
    // V2.7.1: look at storage before creating anything (a profile written
    // after the load, or one the cache missed, is adopted - never replaced).
    const r = readKey(KEY_PREFIX + id);
    if (!r.ok) {
      const again = readBlockedAt.has(id) || health.unreadable.some((u) => u.id === id && !u.kept);
      health.blocked.add(id);
      readBlockedAt.set(id, nowTick());
      if (!again) {
        health.unreadable.push({ id, why: r.error, kept: false });
        alertAdmin(`${name ?? id}'s saved profile could not be read (${r.error}); it is left untouched and their progress is not saved until it can be read (retried).`);
      }
      return standIn(id, name);
    }
    if (r.raw !== undefined && !health.replaceable.has(id)) {
      const parsed = parseStored(r.raw);
      if (parsed.ok) {
        const prep = prepare(id, parsed.obj);
        p = prep.p;
        cache.set(id, p);
        if (prep.changed) save(p);
      } else if (!keepUnreadable(id, r.raw, parsed.why)) return standIn(id, name);
    }
  }
  if (!p) p = linkImported(id, name) ?? recoverByName(id, name);
  if (!p) {
    p = blank(id, name ?? "?");
    cache.set(id, p);
    health.createdIds.add(id);
    save(p);
  } else if (name && p.name !== name) {
    p.name = name;
    save(p);
  }
  return p;
}

/** V2.9.2: ids of players seen online this session (written once more when the world closes). */
const sessionIds = new Set();
export function profileOf(player) {
  sessionIds.add(player.id);
  return getProfile(player.id, player.name);
}

export function findProfileByName(name) {
  loadAll();
  const n = String(name).toLowerCase();
  for (const p of cache.values()) if (String(p.name).toLowerCase() === n) return p;
  for (const p of cache.values()) if (String(p.name).toLowerCase().startsWith(n)) return p;
  return undefined;
}

/**
 * Write a profile. Refuses (returns false) for a temporary stand-in, an
 * outdated copy (another object is the live profile for that id) and an
 * empty profile over a stored one that has progress. A failed write is
 * remembered and retried.
 * @param {Profile} p
 * @returns {boolean}
 */
export function save(p) {
  if (!p || typeof p.id !== "string") return false;
  if (standIns.has(p)) {
    health.refused++;
    return false;
  }
  if (cache.get(p.id) !== p) {
    health.refused++;
    console.warn(`[TierPvP] ignored a save of an outdated copy of ${p.name}'s profile (the newer one is kept)`);
    return false;
  }
  if (!allowEmpty.has(p) && !hasProgress(p, CONFIG.elo.start)) {
    const r = readKey(KEY_PREFIX + p.id);
    if (!r.ok) {
      health.refused++;
      health.pending.add(p.id);
      return false;
    }
    const stored = parseStored(r.raw);
    if (r.raw !== undefined && !stored.ok && !health.replaceable.has(p.id) && !keepUnreadable(p.id, r.raw, stored.why)) {
      health.refused++;
      return false;
    }
    if (stored.ok && hasProgress(stored.obj, CONFIG.elo.start)) {
      health.refused++;
      alertAdmin(`blocked an empty profile from replacing ${p.name}'s saved progress (Elo ${stored.obj.elo}, ${stored.obj.kills} kills); the saved data is kept.`);
      const prep = prepare(p.id, stored.obj);
      cache.set(p.id, prep.p);
      return false;
    }
  }
  let json;
  try {
    json = JSON.stringify(p);
  } catch (e) {
    health.failedSaves++;
    health.lastSaveError = String(e);
    return false;
  }
  try {
    world.setDynamicProperty(KEY_PREFIX + p.id, json);
    health.saves++;
    health.pending.delete(p.id);
    health.lastSave.set(p.id, true);
    return true;
  } catch (e) {
    health.failedSaves++;
    health.lastSaveError = String(e);
    if (!health.pending.has(p.id)) alertAdmin(`saving ${p.name}'s profile failed (${e}); it is kept in memory and retried.`);
    health.pending.add(p.id);
    health.lastSave.set(p.id, false);
    return false;
  }
}

/** Retry failed saves; save online players' live profiles (autosave). */
export function flushProfiles(ids = undefined) {
  if (!health.loaded) return 0;
  let n = 0;
  const list = ids ?? [...health.pending];
  for (const id of list) {
    const p = cache.get(id);
    if (p && save(p)) n++;
  }
  return n;
}

function onlineIds() {
  try {
    return world.getAllPlayers().map((pl) => pl.id);
  } catch {
    return [];
  }
}

try {
  system.runInterval(() => {
    if (!health.loaded) loadAll();
    else if (health.pending.size) flushProfiles();
  }, D().pendingRetryTicks ?? 100);
  system.runInterval(() => flushProfiles(onlineIds()), 20 * (D().autosaveSeconds ?? 60));
  // Disconnect: write the leaving player's live profile once more.
  world.afterEvents.playerLeave.subscribe((ev) => {
    forgetScores(ev.playerId);
    try {
      flushProfiles([ev.playerId]);
    } catch {}
  });
} catch {}
// V2.9.2: the world is closing (e.g. the host quits) -> write the live profile
// of everyone seen this session + every failed save once more. Before, up to
// the last 60 s autosave of progress could be lost if no leave event ran.
// (Stable API since 1.x; world.setDynamicProperty is allowed in this event.)
try {
  system.beforeEvents.shutdown.subscribe(() => {
    try {
      flushProfiles([...new Set([...sessionIds, ...health.pending, ...onlineIds()])]);
    } catch {}
  });
} catch {}

/**
 * Diagnostics for /datacheck (admin). No personal data beyond names.
 * @param {string} [id] a player to look at
 */
export function dataHealth(id = undefined) {
  const out = {
    loaded: health.loaded,
    attempts: health.attempts,
    lastError: health.lastError,
    stored: health.stored,
    cached: cache.size,
    migrated: health.migrated,
    created: health.createdIds.size,
    unreadable: health.unreadable.map((u) => ({ why: u.why, kept: u.kept })),
    recoveredByName: health.recoveredByName.map((r) => r.name),
    recoveredFromBackup: health.recoveredFromBackup.map((r) => `${r.name} (${r.from})`),
    saves: health.saves,
    failedSaves: health.failedSaves,
    refused: health.refused,
    pending: health.pending.size,
    lastSaveError: health.lastSaveError,
    /** @type {any} */
    player: undefined,
  };
  if (id !== undefined) {
    const p = cache.get(id) ?? tmp.get(id);
    const r = readKey(KEY_PREFIX + id);
    out.player = {
      found: !!cache.get(id),
      standIn: !!tmp.get(id) && !cache.get(id),
      onDisk: r.ok ? r.raw !== undefined : "unreadable",
      dataVersion: p?.dataVersion,
      migratedThisStart: health.migratedIds.has(id),
      createdThisStart: health.createdIds.has(id),
      lastSave: health.lastSave.has(id) ? (health.lastSave.get(id) ? "ok" : "FAILED") : "none yet",
      missing: p ? missingFields(p) : [],
      recovered: p?.recovered?.from,
    };
  }
  return out;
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
  for (const k of ["practice", "clTimes", "bestRank", "cos", "quests", "layouts", "secret", "mace", "spear", "pk", "fx", "vows"]) if (p[k] !== undefined) fresh[k] = p[k]; // V2.8: + kept vows
  if (p.clutch?.train && typeof p.clutch.train === "object") fresh.clutch = { ...clutchDefaults(CONFIG.clutch), train: { ...p.clutch.train } };
  // V2.7.1: an admin reset is on purpose: marked, so no backup recovery undoes it.
  fresh.resetAt = Date.now();
  allowEmpty.add(fresh);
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
  if (!loadAll()) return undefined;
  const p = Object.assign(blank(data.id, data.name), data);
  applyV22Defaults(p);
  applyV24Defaults(p); // V2.3 exports carry no V2.4 fields
  applyV25Defaults(p);
  applyV26Defaults(p);
  applyV27Defaults(p);
  cache.set(p.id, p);
  allowEmpty.add(p); // admin import (a backup "before_import" is written first)
  save(p);
  return p;
}

/** V2.3 import undo: remove a profile that an import created. */
export function deleteProfile(id) {
  if (!loadAll()) return;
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

// V2.8.1 (performance): a scoreboard write is a network update to every
// client, so unchanged values are not re-sent. Every value is still
// re-asserted at least every SCORE_REFRESH ticks (and right away after an
// objective was (re)created or the player rejoined), so a reset scoreboard
// heals by itself.
const SCORE_REFRESH = 200;
const scoreCache = new Map();
/** Set a score only when it changed (or the refresh window passed). */
export function setScoreCached(objId, player, value) {
  const k = `${objId}|${player.id}`;
  const t = system.currentTick;
  const c = scoreCache.get(k);
  if (c && c.v === value && t - c.t < SCORE_REFRESH) return false;
  const obj = world.scoreboard.getObjective(objId);
  if (!obj) return false;
  obj.setScore(player, value);
  scoreCache.set(k, { v: value, t });
  return true;
}
export function forgetScores(playerId = undefined) {
  if (playerId === undefined) return scoreCache.clear();
  for (const k of [...scoreCache.keys()]) if (k.endsWith(`|${playerId}`)) scoreCache.delete(k);
}

export function ensureObjectives() {
  const sb = world.scoreboard;
  const get = (id, display) => {
    const o = sb.getObjective(id);
    if (o) return o;
    forgetScores(); // a fresh objective has no scores: re-send everything
    return sb.addObjective(id, display);
  };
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
    setScoreCached(OBJ.tier, player, tierOf(p).rank);
    setScoreCached(OBJ.elo, player, p.elo);
  } catch {}
}

let sidebarSig = "";
export function refreshSidebar() {
  if (!CONFIG.sidebarLeaderboard) return;
  const obj = world.scoreboard.getObjective(OBJ.top);
  if (!obj) return;
  try {
    /** @type {[string, number][]} */
    const rows = topByElo(10).map((p, i) => [`§e${i + 1}. ${tierBadge(tierOf(p))} §f${p.name}`, p.elo]);
    // V2.8.1 (performance): the board was wiped and rebuilt on every kill
    // (throttled to 0.5 s) - 10+ scoreboard packets to every client and a
    // visible flicker. Same rows + same participant count = nothing to send.
    const sig = JSON.stringify(rows);
    const parts = obj.getParticipants();
    if (sig === sidebarSig && parts.length === rows.length) return;
    for (const part of parts) obj.removeParticipant(part);
    rows.forEach(([line, elo]) => obj.setScore(line, elo));
    sidebarSig = sig;
  } catch {
    sidebarSig = "";
  }
}
