// =============================================================================
//  Player-data migration (pure module, unit tested in Node).
//
//  Rules (V2.1 "playtest overhaul"):
//   * NOTHING is ever deleted or lowered. Every field a V1/V2 profile has is
//     kept exactly as it was (Elo, peak, per-kit ratings, K/D, W/L, streaks,
//     practice record, combat-log history, settings, celebrated titles...).
//     Playtime lives in separate storage and is not touched at all.
//   * New fields are only ADDED: `schema`, `placed`, `migratedFrom`.
//   * Idempotent: a profile that already has `schema >= PROFILE_SCHEMA` is
//     returned unchanged, so running the migration twice (or on every
//     server start) is harmless.
//   * One special case: a V2 profile that was created by simply joining the
//     server and has never played a single rated fight still holds the V2
//     default of exactly 1000 Elo. Those players are moved to the V2.1 start
//     (750) and into placement like any brand-new player — there is no
//     progress to lose. The old value is kept in `legacyStartElo`.
// =============================================================================

/** Current profile schema. V1/V2 profiles have no `schema` field (= 1). */
export const PROFILE_SCHEMA = 2;
/** The V1/V2 starting Elo (used to recognise untouched default profiles). */
export const V2_START_ELO = 1000;

/** True if the profile never took part in anything rated. */
export function isUntouchedV2Default(p) {
  const zero = (v) => !v;
  const kitsPlayed = Object.values(p.kits ?? {}).some((k) => k && (k.g > 0 || k.k > 0 || k.d > 0 || k.w > 0 || k.l > 0));
  return (
    zero(p.games) &&
    zero(p.kills) &&
    zero(p.deaths) &&
    zero(p.wins) &&
    zero(p.losses) &&
    zero(p.combatLogs) &&
    !kitsPlayed &&
    p.elo === V2_START_ELO &&
    (p.peak === undefined || p.peak === V2_START_ELO)
  );
}

/**
 * Migrate one stored profile object.
 * @param {Record<string, any>} raw parsed JSON from storage
 * @param {{start:number}} eloCfg CONFIG.elo
 * @returns {{profile: Record<string, any>, changed: boolean, reason: string}}
 */
export function migrateProfile(raw, eloCfg) {
  if (!raw || typeof raw !== "object") return { profile: raw, changed: false, reason: "invalid" };
  if (typeof raw.schema === "number" && raw.schema >= PROFILE_SCHEMA) return { profile: raw, changed: false, reason: "current" };
  // Shallow copy: every existing field is carried over untouched.
  const p = { ...raw };
  let reason = "placed";
  if (typeof p.placed !== "boolean") {
    if (isUntouchedV2Default(p)) {
      p.legacyStartElo = p.elo;
      p.elo = eloCfg.start;
      p.peak = eloCfg.start;
      p.placed = false;
      reason = "untouched-default";
    } else {
      // Anyone who already played keeps everything and counts as placed.
      p.placed = true;
    }
  }
  p.migratedFrom = p.migratedFrom ?? "v2";
  p.schema = PROFILE_SCHEMA;
  return { profile: p, changed: true, reason };
}

/**
 * V2.2 additive defaults (no schema bump, nothing is ever removed or
 * changed): adds `settings.hud` (stats HUD on) where it is missing.
 * Idempotent: a second run changes nothing.
 * @returns {boolean} whether anything was added
 */
export function applyV22Defaults(p) {
  if (!p || typeof p !== "object") return false;
  let changed = false;
  if (!p.settings || typeof p.settings !== "object") {
    p.settings = { hints: true };
    changed = true;
  }
  if (typeof p.settings.hud !== "boolean") {
    p.settings.hud = true;
    changed = true;
  }
  return changed;
}

/**
 * Data version (additive fields; PROFILE_SCHEMA itself is unchanged).
 * 24 = V2.4.0 (cosmetics, quests, layouts, secret buttons, Mace variant)
 * 25 = V2.4.1 (+ companions in `cos`, Spear variant `spear`, Spear layouts
 *      "spear:<variant>" in `layouts`; Veteran became a permanent title,
 *      FORMER GOD and ADMIN were added - no stored data needed for those).
 * 26 = V2.5 (+ `secret.eggs` annex secrets; `clutch` Water Clutch stats and
 *      `pk` parkour times are written on first use - absent = never played).
 * 27 = V2.6 (no new profile fields: the version stamp marks profiles that a
 *      "before V2.6" backup was taken for. Every V2.5 field is kept as is.)
 * 28 = V2.7 (+ `feats` killstreak / feat records and `fx` trails +
 *      celebrations - both written on first use, absent = nothing yet; the
 *      stamp marks profiles that a "before V2.7" backup was taken for).
 */
export const DATA_VERSION = 28;
/** The V2.6 data version (for the "before V2.7" backup). */
export const DATA_VERSION_V26 = 27;
/** The V2.5 data version (for the "before V2.6" backup). */
export const DATA_VERSION_V25 = 26;
/** The V2.4.0 data version (for the "before V2.4.1" backup). */
export const DATA_VERSION_V240 = 24;
/** The V2.4.1 data version (for the "before V2.5" backup). */
export const DATA_VERSION_V241 = 25;

/** Fresh V2.4 / V2.4.1 sub-objects (new copies every call). */
export function v24Defaults() {
  return {
    cos: { title: "", flash: "", titles: [], flashes: [], companion: "", companions: [] },
    quests: { active: "", prog: {}, done: [], claimed: [], started: {} },
    layouts: {},
    secret: { buttons: [] },
  };
}

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * V2.4 additive migration: adds cosmetics (titles / Victory Flashes),
 * quest progress, kit layouts and secret-quest progress where missing.
 * V2.4.1 (data version 25) adds the companion fields to `cos` the same way;
 * existing unlocks, equipped choices, Mace variant and layouts are kept as
 * they are (an equipped title that is not held any more simply shows
 * nothing - the choice itself is never rewritten).
 * Never removes or changes stats. A field with a damaged type is kept
 * under `legacy_<name>` and replaced by its default. The Mace variant
 * (`mace`) is only written once the player picks one.
 * Idempotent: a second run changes nothing.
 * @returns {boolean} whether anything was added / repaired
 */
export function applyV24Defaults(p) {
  if (!isObj(p)) return false;
  let changed = false;
  const d = v24Defaults();
  for (const k of /** @type {const} */ (["cos", "quests", "layouts", "secret"])) {
    if (p[k] === undefined) {
      p[k] = d[k];
      changed = true;
    } else if (!isObj(p[k])) {
      if (p[`legacy_${k}`] === undefined) p[`legacy_${k}`] = p[k];
      p[k] = d[k];
      changed = true;
    }
  }
  // V2.7.1: a damaged sub-field is kept under legacy_<field>_<key> before it
  // is replaced (it used to be dropped), so nothing stored is ever lost.
  const fill = (obj, defs, field) => {
    for (const [k, v] of Object.entries(defs)) {
      const want = Array.isArray(v) ? "array" : typeof v === "object" ? "object" : typeof v;
      const have = Array.isArray(obj[k]) ? "array" : obj[k] === null ? "null" : typeof obj[k];
      if (have !== want) {
        if (obj[k] !== undefined && p[`legacy_${field}_${k}`] === undefined) p[`legacy_${field}_${k}`] = obj[k];
        obj[k] = v;
        changed = true;
      }
    }
  };
  fill(p.cos, d.cos, "cos");
  fill(p.quests, d.quests, "quests");
  fill(p.secret, d.secret, "secret");
  if (p.mace !== undefined && typeof p.mace !== "string") {
    if (p.legacy_mace === undefined) p.legacy_mace = p.mace;
    delete p.mace;
    changed = true;
  }
  // V2.4.1: the Spear variant is only written once the player picks one.
  if (p.spear !== undefined && typeof p.spear !== "string") {
    if (p.legacy_spear === undefined) p.legacy_spear = p.spear;
    delete p.spear;
    changed = true;
  }
  if (p.dataVersion !== DATA_VERSION && !(typeof p.dataVersion === "number" && p.dataVersion > DATA_VERSION)) {
    p.dataVersion = DATA_VERSION;
    changed = true;
  }
  return changed;
}

/** Was this stored profile written before V2.4.0 (no V2.4 fields yet)? */
export function isPreV24(p) {
  return isObj(p) && !(typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION_V240 && isObj(p.cos) && isObj(p.quests) && isObj(p.layouts) && isObj(p.secret));
}

/** Does this stored profile still need the V2.4 / V2.4.1 migration? */
export function needsV24(p) {
  return isObj(p) && !(typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION_V241 && isObj(p.cos) && isObj(p.quests) && isObj(p.layouts) && isObj(p.secret));
}

/** Does this stored profile still need the V2.5 step (written before V2.5)? */
export function needsV25(p) {
  return isObj(p) && !(typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION_V25 && isObj(p.secret) && Array.isArray(p.secret.eggs));
}

/** Was this stored profile written before V2.6? */
export function needsV26(p) {
  return isObj(p) && !(typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION_V26);
}

/** Was this stored profile written before V2.7? */
export function needsV27(p) {
  return isObj(p) && !(typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION);
}

/**
 * V2.7 step (run after applyV26Defaults). `feats` (killstreaks) and `fx`
 * (trails + celebrations) are NOT created here - they appear on first use -
 * but a value with a damaged type is kept under `legacy_<name>` and removed,
 * so nothing reads garbage. Stats, kit Elo, Water Clutch Elo, quests,
 * titles, cosmetics, layouts and variants are untouched. Idempotent; never
 * lowers a newer stamp. (applyV24Defaults stamps the current version on
 * very old profiles, so the repair runs regardless of the stamp.)
 * @returns {boolean} whether anything changed
 */
export function applyV27Defaults(p) {
  if (!isObj(p)) return false;
  let changed = false;
  for (const k of ["feats", "fx"]) {
    if (p[k] !== undefined && !isObj(p[k])) {
      if (p[`legacy_${k}`] === undefined) p[`legacy_${k}`] = p[k];
      delete p[k];
      changed = true;
    }
  }
  if (!(typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION)) {
    p.dataVersion = DATA_VERSION;
    changed = true;
  }
  return changed;
}

/**
 * V2.6 step (run after applyV25Defaults): only the version stamp. Adds and
 * removes nothing else - stats, kit Elo, Water Clutch Elo, quests, titles,
 * cosmetics, layouts and Mace / Spear variants are untouched. Idempotent;
 * never lowers a newer stamp.
 * @returns {boolean} whether the stamp changed
 */
export function applyV26Defaults(p) {
  if (!isObj(p)) return false;
  if (typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION_V26) return false;
  p.dataVersion = DATA_VERSION_V26;
  return true;
}

/**
 * V2.5 additive migration (run after applyV24Defaults): `secret.eggs` is
 * added where missing. `clutch` (Water Clutch) and `pk` (parkour) are NOT
 * created here - they appear on first use - but a value with a damaged type
 * is kept under `legacy_<name>` and removed, so nothing reads garbage.
 * Never touches any other stat. Idempotent.
 * @returns {boolean} whether anything was added / repaired
 */
export function applyV25Defaults(p) {
  if (!isObj(p)) return false;
  let changed = false;
  if (!isObj(p.secret)) {
    if (p.secret !== undefined && p.legacy_secret === undefined) p.legacy_secret = p.secret;
    p.secret = { buttons: [] };
    changed = true;
  }
  if (!Array.isArray(p.secret.eggs)) {
    p.secret.eggs = [];
    changed = true;
  }
  for (const k of ["clutch", "pk"]) {
    if (p[k] !== undefined && !isObj(p[k])) {
      if (p[`legacy_${k}`] === undefined) p[`legacy_${k}`] = p[k];
      delete p[k];
      changed = true;
    }
  }
  if (!(typeof p.dataVersion === "number" && p.dataVersion >= DATA_VERSION_V25)) {
    p.dataVersion = DATA_VERSION_V25;
    changed = true;
  }
  return changed;
}

/**
 * Split a list of JSON strings into chunks that each fit in one dynamic
 * property (limit 32 767 chars; we stay well under it).
 * @param {string[]} items
 * @param {number} [maxLen]
 * @returns {string[]} JSON arrays
 */
export function chunkJson(items, maxLen = 30000) {
  const out = [];
  let cur = [];
  let len = 2;
  for (const it of items) {
    if (it.length + 3 > maxLen) {
      // A single profile bigger than a chunk (practically impossible): store alone.
      if (cur.length) out.push(`[${cur.join(",")}]`);
      out.push(`[${it}]`);
      cur = [];
      len = 2;
      continue;
    }
    if (len + it.length + 1 > maxLen && cur.length) {
      out.push(`[${cur.join(",")}]`);
      cur = [];
      len = 2;
    }
    cur.push(it);
    len += it.length + 1;
  }
  if (cur.length) out.push(`[${cur.join(",")}]`);
  return out;
}

// =============================================================================
//  V2.7.1 data safety helpers (pure, unit tested).
// =============================================================================

/** Fields every loaded profile must have (diagnostics: "missing fields"). */
export const REQUIRED_FIELDS = ["id", "name", "elo", "peak", "kills", "deaths", "wins", "losses", "games", "streak", "bestStreak", "kits", "settings", "schema", "placed", "cos", "quests", "layouts", "secret", "dataVersion"];

/** Names of required fields that are absent / of the wrong kind. */
export function missingFields(p) {
  if (!isObj(p)) return [...REQUIRED_FIELDS];
  const objs = new Set(["kits", "settings", "cos", "quests", "layouts", "secret"]);
  return REQUIRED_FIELDS.filter((k) => {
    const v = p[k];
    if (v === undefined || v === null) return true;
    if (objs.has(k)) return !isObj(v);
    if (k === "id" || k === "name") return typeof v !== "string";
    if (k === "placed") return typeof v !== "boolean";
    return typeof v !== "number" || !Number.isFinite(v);
  });
}

const pos = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const len = (v) => (Array.isArray(v) ? v.length : 0);

/**
 * Does a stored profile hold any progress at all? Used so a profile with
 * progress can never be replaced by an empty one, and to find empty
 * profiles that a backup still has the progress for.
 * @param {any} p
 * @param {number} startElo CONFIG.elo.start
 */
export function hasProgress(p, startElo) {
  if (!isObj(p)) return false;
  for (const k of ["games", "kills", "deaths", "wins", "losses", "bestStreak", "combatLogs"]) if (pos(p[k])) return true;
  if (typeof p.elo === "number" && p.elo !== startElo && p.elo !== V2_START_ELO) return true;
  if (typeof p.peak === "number" && p.peak > startElo && p.peak !== V2_START_ELO) return true;
  if (isObj(p.kits) && Object.values(p.kits).some((k) => isObj(k) && (pos(k.g) || pos(k.k) || pos(k.d) || pos(k.w) || pos(k.l)))) return true;
  if (isObj(p.practice) && (pos(p.practice.w) || pos(p.practice.l) || pos(p.practice.boss))) return true;
  if (isObj(p.clutch) && (pos(p.clutch.wins) || pos(p.clutch.losses) || pos(p.clutch.games))) return true;
  if (isObj(p.cos) && (len(p.cos.titles) || len(p.cos.flashes) || len(p.cos.companions))) return true;
  if (isObj(p.quests) && (len(p.quests.done) || (isObj(p.quests.prog) && Object.keys(p.quests.prog).length))) return true;
  if (isObj(p.feats) && pos(p.feats.best)) return true;
  if (isObj(p.fx) && (len(p.fx.trails) || len(p.fx.celebrations))) return true;
  if (isObj(p.layouts) && Object.keys(p.layouts).length) return true;
  if (isObj(p.pk) && Object.keys(p.pk).length) return true;
  if (isObj(p.vows) && (len(p.vows.kept) || p.vows.active)) return true; // V2.8
  return false;
}

/**
 * Recovery merge: `found` (a copy that still has the player's progress, e.g.
 * from a backup) is the base; anything the current profile `cur` has that
 * the copy lacks is kept, and unlock lists are unioned. Nothing is lowered.
 * @returns {Record<string, any>} a new object
 */
export function mergeRecovered(found, cur) {
  const out = { ...cur, ...found };
  const union = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])];
  if (isObj(cur?.cos) && isObj(found?.cos)) {
    out.cos = { ...cur.cos, ...found.cos };
    for (const k of ["titles", "flashes", "companions"]) out.cos[k] = union(found.cos[k], cur.cos[k]);
  }
  if (isObj(cur?.fx) && isObj(found?.fx)) {
    out.fx = { ...cur.fx, ...found.fx };
    for (const k of ["trails", "celebrations"]) out.fx[k] = union(found.fx[k], cur.fx[k]);
  }
  if (isObj(cur?.quests) && isObj(found?.quests)) {
    out.quests = { ...cur.quests, ...found.quests, prog: { ...(cur.quests.prog ?? {}), ...(found.quests.prog ?? {}) } };
    for (const k of ["done", "claimed"]) out.quests[k] = union(found.quests[k], cur.quests[k]);
  }
  for (const k of Object.keys(cur ?? {})) if (/^seenV\d+$/.test(k) && cur[k] === true) out[k] = true;
  return out;
}
