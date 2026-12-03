// =============================================================================
//  V2.8 roles: BUILD + DEV (pure rules, unit tested in Node; no @minecraft
//  imports). roles.js does the world work (storage, build mode, menus).
//
//  Three roles, never mixed up:
//   * ADMIN  - CONFIG.admin.names only. There is NO code path that adds an
//              admin at runtime: nobody (DEV, BUILD, an admin) can grant it
//              in game. Changing it needs an edit of config.js.
//   * DEV    - the developer role (V2.9.1): the exclusive titles DEV and
//              CREATIVE MIND, the DEV panel (diagnostics, dev utilities that
//              only touch the developer themself) and the approved build tools
//              (build mode inside construction zones, like BUILD). Managed by
//              admins with /dev add|remove|list or Admin Panel > Roles.
//              Stored by name in one world property; a profile is never
//              written, so removing DEV can't touch anybody's progress.
//   * BUILD  - may build / break inside designated construction zones (in
//              Creative, set by the script) and use the limited Build Panel.
//              CONFIG.roles.build names (JIA_E) always have it; admins can
//              add / remove extra builders. No Elo editing, no player-data
//              management, no admin management, no destructive commands.
// =============================================================================

export const ROLES_KEY = "tpvp:roles";
export const ZONES_KEY = "tpvp:buildzones";
/** Roles that can be granted in game. "admin" is deliberately NOT here. */
export const GRANTABLE = Object.freeze(["dev", "build", "mod"]);
/** V2.12: the two STAFF roles (one at a time per player). BUILD is separate and can be combined. */
export const STAFF_ROLES = Object.freeze(["dev", "mod"]);
export const ROLE_LABEL = Object.freeze({ dev: "DEV", mod: "MODERATOR", build: "BUILD", admin: "ADMIN" });
export const MAX_ROLE_ENTRIES = 50;
export const MAX_ZONES = 8;

/**
 * V2.9.1: what a DEV (developer, title CREATIVE MIND) may do. Every
 * admin-only capability is false; tests check the runtime matches.
 */
export const DEV_PERMS = Object.freeze({
  devPanel: true,
  diagnostics: true,
  selfUtilities: true,
  buildInZones: true,
  buildPanel: true,
  exclusiveTitles: true,
  proposeCustomKits: true, // V2.12
  approveCustomKits: false,
  publishCustomKits: false,
  deathNote: false,
  adminPanel: false,
  editElo: false,
  managePlayerData: false,
  bans: false,
  backups: false,
  manageRoles: false,
  addAdmins: false,
  selfPromote: false,
  manageZones: false,
  setupRebuild: false,
  resetStats: false,
  events: false,
  softlockTools: false,
});

/**
 * V2.12: what a MODERATOR may do - player management (recover stuck players,
 * send to the lobby without Elo change), build tools, propose Custom Kits.
 * Fewer development tools than DEV (no diagnostics / entity census) and,
 * like DEV, nothing that belongs to the ADMIN.
 */
export const MOD_PERMS = Object.freeze({
  modPanel: true,
  recoverPlayers: true,
  sendToLobby: true,
  staffList: true,
  buildInZones: true,
  buildPanel: true,
  proposeCustomKits: true,
  devPanel: false,
  diagnostics: false,
  adminPanel: false,
  editElo: false,
  managePlayerData: false,
  bans: false,
  backups: false,
  manageRoles: false,
  addAdmins: false,
  selfPromote: false,
  manageZones: false,
  setupRebuild: false,
  resetStats: false,
  events: false,
  approveCustomKits: false,
  publishCustomKits: false,
  deathNote: false,
});

/**
 * What a BUILD player may do (documentation + tests: every admin-only
 * capability is listed as false).
 */
export const BUILD_PERMS = Object.freeze({
  buildInZones: true,
  breakInZones: true,
  buildPanel: true,
  creativeInZones: true,
  buildOutsideZones: false,
  editElo: false,
  managePlayerData: false,
  manageRoles: false,
  manageZones: false,
  adminPanel: false,
  setupRebuild: false,
  resetStats: false,
  events: false,
  softlockTools: false,
});

/** Normalised (case-insensitive) username, or "" when not a usable name. */
export function normName(name) {
  if (typeof name !== "string") return "";
  const n = name.replace(/§./g, "").trim();
  if (n.length < 1 || n.length > 32 || /["\\\n\r\t]/.test(n)) return "";
  return n.toLowerCase();
}

/**
 * @typedef {{n:string, by:string, at:number}} RoleEntry  n = display name as typed / seen
 * @typedef {{v:number, dev:RoleEntry[], build:RoleEntry[], mod:RoleEntry[], extra?:Record<string, any>}} RoleState
 *   extra = unknown top-level fields of the stored value (V2.12: kept and written back, never dropped)
 */

/** @returns {RoleState} */
export function emptyRoles() {
  return { v: 1, dev: [], build: [], mod: [] };
}

/** A copy that can be changed (the old state stays untouched). */
function cloneRoles(st) {
  /** @type {RoleState} */
  const next = { v: 1, dev: [...(st.dev ?? [])], build: [...(st.build ?? [])], mod: [...(st.mod ?? [])] };
  if (st.extra && Object.keys(st.extra).length) next.extra = { ...st.extra };
  return next;
}

/** Parse the stored JSON; anything damaged is dropped, never guessed. */
export function parseRoles(raw) {
  const out = emptyRoles();
  if (typeof raw !== "string" || !raw) return out;
  let o;
  try {
    o = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!o || typeof o !== "object") return out;
  // V2.12: fields this version does not know are kept (written back as they were).
  for (const [k, val] of Object.entries(o)) if (k !== "v" && !GRANTABLE.includes(k)) (out.extra ??= {})[k] = val;
  for (const role of GRANTABLE) {
    const seen = new Set();
    for (const e of Array.isArray(o[role]) ? o[role] : []) {
      const k = normName(e?.n);
      if (!k || seen.has(k) || seen.size >= MAX_ROLE_ENTRIES) continue;
      seen.add(k);
      out[role].push({ n: String(e.n).replace(/§./g, "").trim(), by: typeof e.by === "string" ? e.by.slice(0, 32) : "?", at: Number.isFinite(e.at) ? e.at : 0 });
    }
  }
  return out;
}

export function serializeRoles(st) {
  return JSON.stringify({ ...(st.extra ?? {}), v: 1, dev: st.dev ?? [], build: st.build ?? [], mod: st.mod ?? [] });
}

/** V2.12: the staff role of `name` ("dev" | "mod" | ""), config or stored. DEV wins if both were ever set. */
export function staffRoleOf(st, cfg, name) {
  if (holdsRole(st, cfg, "dev", name)) return "dev";
  if (holdsRole(st, cfg, "mod", name)) return "mod";
  return "";
}

/** V2.12: everyone with a staff role, with the role. */
export function staffList(st, cfg) {
  return [...roleList(st, cfg, "dev").map((e) => ({ ...e, role: "dev" })), ...roleList(st, cfg, "mod").map((e) => ({ ...e, role: "mod" }))];
}

/**
 * V2.12: give / change the STAFF role (DEV <-> MODERATOR). One staff role per
 * player: changing removes the other one in the same step. Admins only.
 * @returns {{ok:boolean, state?:RoleState, msg?:string, why?:string}}
 */
export function setStaffRole(st, cfg, name, role, actorName, actorIsAdmin, at = 0) {
  if (!actorIsAdmin) return { ok: false, why: "Only admins can manage staff." };
  if (!STAFF_ROLES.includes(role)) return { ok: false, why: `Unknown staff role '${role}' (dev or mod).` };
  const k = normName(name);
  if (!k) return { ok: false, why: "That is not a valid player name." };
  const other = role === "dev" ? "mod" : "dev";
  if (holdsRole(st, cfg, role, name)) return { ok: false, why: `${String(name).trim()} is already ${ROLE_LABEL[role]}.` };
  if (isFixed(cfg, other, name)) return { ok: false, why: `${String(name).trim()} is ${ROLE_LABEL[other]} in config.js - change it there.` };
  let cur = st;
  let changed = false;
  if (listed(cur, other, name)) {
    const r = revokeRole(cur, cfg, other, name, true);
    if (!r.ok || !r.state) return { ok: false, why: r.why };
    cur = r.state;
    changed = true;
  }
  const g = grantRole(cur, cfg, role, name, actorName, true, at);
  if (!g.ok) return g;
  return { ok: true, state: g.state, msg: changed ? `${String(name).trim()} is now ${ROLE_LABEL[role]} (was ${ROLE_LABEL[other]}).` : `${String(name).trim()} is now ${ROLE_LABEL[role]}.` };
}

/** Is `name` in the stored list of `role`? */
export function listed(st, role, name) {
  const k = normName(name);
  return !!k && (st?.[role] ?? []).some((e) => normName(e.n) === k);
}

/** Config names (fixed, can't be removed in game). */
export function fixedNames(cfg, role) {
  return (cfg?.roles?.[role] ?? []).filter((n) => !!normName(n));
}

export function isFixed(cfg, role, name) {
  const k = normName(name);
  return !!k && fixedNames(cfg, role).some((n) => normName(n) === k);
}

/** Does `name` hold `role` (config OR stored)? Admin is config-only. */
export function holdsRole(st, cfg, role, name) {
  const k = normName(name);
  if (!k) return false;
  if (role === "admin") return (cfg?.admin?.names ?? []).some((n) => normName(n) === k);
  if (!GRANTABLE.includes(role)) return false;
  return isFixed(cfg, role, name) || listed(st, role, name);
}

/**
 * Grant a role. Only admins may (`actorIsAdmin`); "admin" can never be
 * granted. Returns a NEW state (the old one is untouched).
 * @returns {{ok:boolean, state?:RoleState, msg?:string, why?:string}}
 */
export function grantRole(st, cfg, role, name, actorName, actorIsAdmin, at = 0) {
  if (!actorIsAdmin) return { ok: false, why: "Only admins can manage roles." };
  if (role === "admin") return { ok: false, why: "ADMIN can't be granted in game (config.js only)." };
  if (!GRANTABLE.includes(role)) return { ok: false, why: `Unknown role '${role}'.` };
  const k = normName(name);
  if (!k) return { ok: false, why: "That is not a valid player name." };
  if (holdsRole(st, cfg, role, name)) return { ok: false, why: `${name} already has ${ROLE_LABEL[role] ?? role.toUpperCase()}.` };
  // V2.12: one staff role at a time (DEV or MODERATOR) - changing goes through setStaffRole.
  if (STAFF_ROLES.includes(role)) {
    const other = role === "dev" ? "mod" : "dev";
    if (holdsRole(st, cfg, other, name)) return { ok: false, why: `${String(name).trim()} is ${ROLE_LABEL[other]} - change the role instead (/dev role ${String(name).trim()} ${role}).` };
  }
  if ((st[role] ?? []).length >= MAX_ROLE_ENTRIES) return { ok: false, why: `Too many ${role.toUpperCase()} entries (max ${MAX_ROLE_ENTRIES}).` };
  const next = cloneRoles(st);
  next[role] = [...next[role], { n: String(name).replace(/§./g, "").trim(), by: String(actorName ?? "?").slice(0, 32), at }];
  return { ok: true, state: next, msg: `${String(name).trim()} is now ${ROLE_LABEL[role] ?? role.toUpperCase()}.` };
}

/**
 * Remove a role (admins only; config names can't be removed in game).
 * @returns {{ok:boolean, state?:RoleState, msg?:string, why?:string}}
 */
export function revokeRole(st, cfg, role, name, actorIsAdmin) {
  if (!actorIsAdmin) return { ok: false, why: "Only admins can manage roles." };
  if (role === "admin") return { ok: false, why: "ADMIN can't be changed in game (config.js only)." };
  if (!GRANTABLE.includes(role)) return { ok: false, why: `Unknown role '${role}'.` };
  if (isFixed(cfg, role, name)) return { ok: false, why: `${name} has ${role.toUpperCase()} from config.js - it can't be removed in game.` };
  if (!listed(st, role, name)) return { ok: false, why: `${name} does not have ${role.toUpperCase()}.` };
  const k = normName(name);
  const next = cloneRoles(st);
  next[role] = next[role].filter((e) => normName(e.n) !== k);
  return { ok: true, state: next, msg: `${String(name).trim()} is no longer ${role.toUpperCase()}.` };
}

// The live role state (roles.js loads it from the world and updates it on
// every change; pure modules such as cosmetics.js read it from here).
let live = emptyRoles();
export function setLiveRoles(st) {
  live = st ?? emptyRoles();
}
export function liveRoles() {
  return live;
}

/** Everyone with the role: config names first (fixed), then stored. */
export function roleList(st, cfg, role) {
  const out = fixedNames(cfg, role).map((n) => ({ n, fixed: true, by: "config.js", at: 0 }));
  for (const e of st?.[role] ?? []) if (!out.some((o) => normName(o.n) === normName(e.n))) out.push({ ...e, fixed: false });
  return out;
}

// -----------------------------------------------------------------------------
//  Construction zones
// -----------------------------------------------------------------------------
/**
 * @typedef {{x:number,y:number,z:number}} V3
 * @typedef {{id:string, name:string, min:V3, max:V3, spawn:V3, fixed?:boolean}} Zone
 */

/** Inclusive block box test. */
export function inBox(loc, b) {
  return loc.x >= b.min.x && loc.x < b.max.x + 1 && loc.y >= b.min.y && loc.y < b.max.y + 1 && loc.z >= b.min.z && loc.z < b.max.z + 1;
}

export function boxesOverlap(a, b, gap = 0) {
  return a.min.x - gap <= b.max.x && a.max.x + gap >= b.min.x && a.min.y - gap <= b.max.y && a.max.y + gap >= b.min.y && a.min.z - gap <= b.max.z && a.max.z + gap >= b.min.z;
}

export function zoneAt(zones, loc) {
  return zones.find((z) => inBox(loc, z));
}

/** Blocks between `loc` and the nearest side wall of the zone (x / z). */
export function edgeDistance(z, loc) {
  return Math.min(loc.x - z.min.x, z.max.x - loc.x, loc.z - z.min.z, z.max.z - loc.z);
}

/** Nearest point inside the zone (a builder who flew out is put back there). */
export function clampInto(z, loc, pad = 1) {
  const c = (v, lo, hi) => Math.min(Math.max(v, lo + pad), hi + 1 - pad);
  return { x: c(loc.x, z.min.x, z.max.x), y: c(loc.y, z.min.y, z.max.y), z: c(loc.z, z.min.z, z.max.z) };
}

/**
 * Is this a legal construction zone? It must be a sane size and must never
 * touch the lobby, the annex, the AFK garden or any arena (`reserved` boxes,
 * with a gap) so builders can never edit the game areas.
 * @returns {string|undefined} why not
 */
export function zoneProblem(z, reserved, gap = 16) {
  if (!z || !z.min || !z.max) return "no bounds";
  for (const a of ["x", "y", "z"]) {
    if (![z.min[a], z.max[a]].every(Number.isFinite)) return "bounds are not numbers";
    if (z.max[a] < z.min[a]) return "min > max";
  }
  const size = { x: z.max.x - z.min.x + 1, y: z.max.y - z.min.y + 1, z: z.max.z - z.min.z + 1 };
  if (size.x < 8 || size.z < 8 || size.y < 8) return "smaller than 8 blocks";
  if (size.x > 400 || size.z > 400) return "wider than 400 blocks";
  if (z.min.y < -64 || z.max.y > 319) return "outside the build height";
  if (!z.spawn || !inBox(z.spawn, z)) return "spawn point outside the zone";
  for (const r of reserved) if (boxesOverlap(z, r.box, gap)) return `too close to ${r.name}`;
  return undefined;
}

/** Zone list: config zones (fixed) + admin-added ones (stored JSON, validated). */
export function parseZones(raw, cfgZones, reserved) {
  const out = [];
  for (const z of cfgZones ?? []) if (!zoneProblem(z, reserved)) out.push({ ...z, fixed: true });
  let list = [];
  try {
    list = typeof raw === "string" && raw ? JSON.parse(raw) : [];
  } catch {
    list = [];
  }
  for (const z of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_ZONES) break;
    if (!z || typeof z.id !== "string" || out.some((o) => o.id === z.id)) continue;
    if (zoneProblem(z, reserved)) continue;
    if (out.some((o) => boxesOverlap(o, z))) continue;
    out.push({ id: z.id.slice(0, 24), name: String(z.name ?? z.id).replace(/§./g, "").slice(0, 32), min: z.min, max: z.max, spawn: z.spawn, fixed: false });
  }
  return out;
}

export function serializeZones(zones) {
  return JSON.stringify(zones.filter((z) => !z.fixed).map(({ id, name, min, max, spawn }) => ({ id, name, min, max, spawn })));
}

/** A square zone centred on `at` (admin "add zone here"). */
export function zoneAround(id, name, at, half, height = 64) {
  const c = { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) };
  return { id, name, min: { x: c.x - half, y: Math.max(-64, c.y - 16), z: c.z - half }, max: { x: c.x + half - 1, y: Math.min(319, c.y + height - 17), z: c.z + half - 1 }, spawn: { x: c.x + 0.5, y: c.y, z: c.z + 0.5 } };
}

// -----------------------------------------------------------------------------
//  What a builder may use in build mode
// -----------------------------------------------------------------------------
/** Never in build mode: griefing / explosive / mob / projectile items. */
export const BUILD_DENY_ITEMS = new Set(
  [
    "lava_bucket",
    "powder_snow_bucket",
    "tnt",
    "tnt_minecart",
    "flint_and_steel",
    "fire_charge",
    "end_crystal",
    "respawn_anchor",
    "ender_pearl",
    "ender_eye",
    "wind_charge",
    "splash_potion",
    "lingering_potion",
    "snowball",
    "egg",
    "trident",
    "bow",
    "crossbow",
    "command_block",
    "chain_command_block",
    "repeating_command_block",
    "command_block_minecart",
    "structure_block",
    "jigsaw",
    "wither_skeleton_skull",
    "dragon_egg",
  ].map((s) => `minecraft:${s}`)
);

/** Liquids may spread: water only this many blocks away from a zone wall. */
export const WATER_EDGE_MARGIN = 8;

/**
 * May a builder in build mode use `itemId` on the cells `cells` (where it
 * would place / change something)?
 * @returns {string|undefined} why not (undefined = allowed)
 */
export function buildUseProblem(zones, itemId, cells) {
  if (itemId && (BUILD_DENY_ITEMS.has(itemId) || itemId.endsWith("_spawn_egg"))) return "That item is disabled in build mode.";
  for (const c of cells) {
    const z = zoneAt(zones, c);
    if (!z) return "You can only build inside a construction zone.";
    if (itemId === "minecraft:water_bucket" && edgeDistance(z, c) < WATER_EDGE_MARGIN) return `Water needs ${WATER_EDGE_MARGIN} blocks of space from the zone edge.`;
  }
  return undefined;
}
