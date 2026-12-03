// =============================================================================
//  V2.13 TEMP SUBSTITUTE ADMIN (pure logic - no @minecraft imports, unit tested).
//
//  A LIMITED recovery role, NOT an admin. The holder may only:
//    * "recover" - diagnose + recover stuck / frozen / softlocked players
//                  (the central recovery: input, camera, HUD, broken match
//                  state; never Elo, stats or progress),
//    * "lobby"   - send a player safely back to the lobby (no Elo change),
//    * "rebuild" - the existing safe world reset (rebuild lobby + arenas;
//                  player data is never touched by a rebuild).
//  Everything else (Elo, roles, kits, Custom Kit approval, the Death Note,
//  server settings, events, data import / export / restore, ...) stays with
//  the ADMIN: the admin checks (admin.canAdmin, roles.isAdminPlayer) never
//  include this role.
//
//  Identity: the role is tied to the player's world id, not only the name.
//  The stored record is {v, name, id?, on, by, at}. While no id is bound the
//  first player who joins with the configured name (or the existing profile
//  with that name) is bound; afterwards ONLY that player id holds the role,
//  even if someone else uses the same name. The ADMIN can revoke, re-enable,
//  re-bind or move the role to another name.
// =============================================================================

export const TSA_KEY = "tpvp:tsa";
export const TSA_TITLE = "TEMP SUBSTITUTE ADMIN";
/** The only actions this role may perform. */
export const TSA_ACTIONS = Object.freeze(["recover", "lobby", "rebuild"]);

/**
 * @typedef {{v:number, name:string, id?:string, on:boolean, by?:string, at?:number, extra?:Record<string, any>}} TsaRecord
 */

const norm = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");
const validName = (s) => typeof s === "string" && /^[A-Za-z0-9_ .-]{1,32}$/.test(s.trim());

/** Default record from config (no id bound yet). */
export function defaultTsa(cfg) {
  const name = cfg?.tempAdmin?.name;
  return { v: 1, name: validName(name) ? name.trim() : "", on: !!cfg?.tempAdmin?.enabled && validName(name) };
}

/**
 * Parse the stored value. undefined/"" = never stored (use the default).
 * @returns {{ok:boolean, rec?:TsaRecord}} ok=false = damaged (caller must not overwrite)
 */
export function parseTsa(raw, cfg) {
  if (raw === undefined || raw === "") return { ok: true, rec: defaultTsa(cfg) };
  let o;
  try {
    o = typeof raw === "string" ? JSON.parse(raw) : undefined;
  } catch {
    return { ok: false };
  }
  if (!o || typeof o !== "object" || Array.isArray(o) || typeof o.name !== "string") return { ok: false };
  /** @type {TsaRecord} */
  const rec = { v: 1, name: o.name, on: o.on !== false };
  if (typeof o.id === "string" && o.id) rec.id = o.id;
  if (typeof o.by === "string") rec.by = o.by;
  if (typeof o.at === "number") rec.at = o.at;
  const extra = {};
  for (const k of Object.keys(o)) if (!["v", "name", "id", "on", "by", "at"].includes(k)) extra[k] = o[k];
  if (Object.keys(extra).length) rec.extra = extra; // unknown fields are kept and written back
  return { ok: true, rec };
}

export function serializeTsa(rec) {
  const o = { ...(rec.extra ?? {}), v: 1, name: rec.name, on: !!rec.on };
  if (rec.id) o.id = rec.id;
  if (rec.by) o.by = rec.by;
  if (typeof rec.at === "number") o.at = rec.at;
  return JSON.stringify(o);
}

/**
 * Does this player (name + world id) hold the role?
 * A bound record needs BOTH the id and the name; an unbound one never grants
 * anything by itself (binding happens explicitly through `bindTsa`).
 */
export function holdsTsa(rec, who) {
  if (!rec || !rec.on || !rec.name || !rec.id || !who) return false;
  return typeof who.id === "string" && who.id === rec.id && norm(who.name) === norm(rec.name);
}

/**
 * First sight of the configured player: bind the record to their id.
 * @returns {TsaRecord|undefined} the new record to store (undefined = nothing to do)
 */
export function bindTsa(rec, who, at = 0) {
  if (!rec || !rec.on || rec.id || !rec.name || !who || typeof who.id !== "string" || !who.id) return undefined;
  if (norm(who.name) !== norm(rec.name)) return undefined;
  return { ...rec, id: who.id, by: rec.by ?? "auto-bind", at };
}

/** May `who` perform `action` as TEMP SUBSTITUTE ADMIN? */
export function tsaMay(rec, who, action) {
  return TSA_ACTIONS.includes(action) && holdsTsa(rec, who);
}

/**
 * ADMIN management. ops: "revoke" | "enable" | "rebind" (clear the bound id -
 * the next join with the name binds) | "assign" (another name; unbound).
 * @returns {{ok:boolean, rec?:TsaRecord, why?:string}}
 */
export function manageTsa(rec, op, actorIsOwner, actorName, at = 0, name = "") {
  if (!actorIsOwner) return { ok: false, why: "Only the ADMIN can change the TEMP SUBSTITUTE ADMIN role." };
  const base = { ...rec, by: actorName, at };
  if (op === "revoke") return rec.on ? { ok: true, rec: { ...base, on: false } } : { ok: false, why: "The role is already revoked." };
  if (op === "enable") return !rec.on ? (rec.name ? { ok: true, rec: { ...base, on: true } } : { ok: false, why: "Assign a player first." }) : { ok: false, why: "The role is already active." };
  if (op === "rebind") {
    const r = { ...base };
    delete r.id;
    return { ok: true, rec: r };
  }
  if (op === "assign") {
    if (!validName(name)) return { ok: false, why: "That is not a valid player name." };
    const r = { ...base, name: name.trim(), on: true };
    delete r.id;
    return { ok: true, rec: r };
  }
  return { ok: false, why: `Unknown action '${op}'.` };
}

// ---- live record (shared with cosmetics.js titles, no import cycle) --------
/** @type {TsaRecord|undefined} */
let live;
export function setLiveTsa(rec) {
  live = rec;
}
export function liveTsa() {
  return live;
}
/** One line for role lists (`rec` = the stored record; undefined = not loaded yet). */
export function tsaListLine(rec) {
  if (!rec || !rec.name) return `§6${TSA_TITLE}: §7none`;
  return `§6${TSA_TITLE}: §f${rec.name} ${rec.on ? (rec.id ? "§2(active)" : "§e(binds on first join)") : "§4(revoked)"}`;
}
/** Title / list display: does this profile (name + id) hold the role right now? */
export function tsaTitleHeld(name, id) {
  return holdsTsa(live, { name, id });
}
