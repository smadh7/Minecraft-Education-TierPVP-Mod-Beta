// =============================================================================
//  V2.8 input locks: ONE owner-based registry for every "frozen" state.
//
//  Root cause of the V2.7.1 frozen-input softlocks: five systems (duel
//  countdown, Water Clutch countdown, Victory Flash, rank-up cutscene, Cosmic
//  cutscene) each toggled the SAME engine flag (Movement input) with their own
//  freeze(on/off) helper. Nothing knew who froze a player or for how long:
//    * one system's "unfreeze" released another system's freeze (a Victory
//      Flash ending during a duel countdown let the player walk off the spawn;
//      a rank-up scene ending re-enabled input mid Water Clutch countdown),
//    * a release that never ran (an exception between freeze and unfreeze, a
//      missed exit path) left the player frozen until they re-logged, and
//    * the join cleanup released EVERY lock, including a teacher's own
//      /inputpermission freeze.
//
//  Now every freeze is a HOLD with an owner, a reason and a hard expiry:
//    * Movement is off while the player has any hold (Jump: any hold with
//      jump:true); releasing one owner never releases another,
//    * a hold that outlives its expiry is released by the watchdog
//      (softlock.js) and logged - nobody stays frozen because a release was
//      missed,
//    * players we froze are recorded in a world property, so after a restart /
//      reconnect we release exactly OUR locks and never a lock somebody else
//      (a teacher, another add-on) set on purpose.
// =============================================================================
import { world, system, InputPermissionCategory } from "@minecraft/server";
import { CONFIG } from "./config.js";

/** Owner ids (one per system). */
export const OWNERS = Object.freeze({
  duel: "duel",
  clutch: "clutch",
  flash: "flash",
  rankfx: "rankfx",
  cosmic: "cosmic",
  admin: "admin",
  deathnote: "deathnote", // V2.12 ADMIN Death Note victim scene
});

/** Default hard expiry when a caller gives none (60 s). */
export const DEFAULT_HOLD_TICKS = 20 * 60;

const RECORD_KEY = `${CONFIG.ns}:ilock`;

/**
 * @typedef {object} Hold
 * @property {string} owner
 * @property {number} since   tick
 * @property {number} until   tick (hard expiry)
 * @property {boolean} jump   Jump input off too
 * @property {boolean} camera the owner also overrides the camera
 * @property {string} reason
 */

/** @type {Map<string, Map<string, Hold>>} player id -> owner -> hold */
const holds = new Map();
/** Players whose Movement was ALREADY off (not by us) when we first froze them. */
const external = new Set();
/** Players whose Jump input we switched off. */
const jumpOff = new Set();
/** Players we currently keep frozen (mirrored to RECORD_KEY for restarts). */
let record = /** @type {Set<string>} */ (new Set());
/** No record existed when this script started = first V2.8 boot (legacy join cleanup once). */
let legacyBoot = false;
let loaded = false;

function clock() {
  try {
    return system.currentTick;
  } catch {
    return 0;
  }
}

function loadRecord() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = world.getDynamicProperty(RECORD_KEY);
    if (raw === undefined) legacyBoot = true;
    else if (typeof raw === "string") record = new Set(JSON.parse(raw).filter((x) => typeof x === "string"));
  } catch {
    // unreadable: keep an empty record (we then never release unknown locks)
  }
}

function saveRecord() {
  try {
    world.setDynamicProperty(RECORD_KEY, JSON.stringify([...record]));
  } catch {}
}

function enabled(player, cat) {
  try {
    return player.inputPermissions.isPermissionCategoryEnabled(cat);
  } catch {
    return true;
  }
}

function setCat(player, cat, on) {
  try {
    player.inputPermissions.setPermissionCategory(cat, on);
  } catch {}
}

/** Push the combined state of a player's holds to the engine. */
function apply(player) {
  const hs = holds.get(player.id);
  const any = !!hs && hs.size > 0;
  const jump = any && [...hs.values()].some((h) => h.jump);
  loadRecord();
  if (any) {
    setCat(player, InputPermissionCategory.Movement, false);
    if (jump) {
      setCat(player, InputPermissionCategory.Jump, false);
      jumpOff.add(player.id);
    } else if (jumpOff.delete(player.id)) setCat(player, InputPermissionCategory.Jump, true);
    if (!record.has(player.id)) {
      record.add(player.id);
      saveRecord();
    }
    return;
  }
  // Last hold gone: give input back - unless it was off before we came.
  if (!external.has(player.id)) setCat(player, InputPermissionCategory.Movement, true);
  if (jumpOff.delete(player.id) || !enabled(player, InputPermissionCategory.Jump)) setCat(player, InputPermissionCategory.Jump, true);
  external.delete(player.id);
  if (record.delete(player.id)) saveRecord();
}

/**
 * Freeze (or keep frozen) a player for one owner. Calling it again for the
 * same owner refreshes the hold.
 * @param {import("@minecraft/server").Player} player
 * @param {string} owner
 * @param {{ticks?:number, jump?:boolean, camera?:boolean, reason?:string}} [opts]
 */
export function holdInput(player, owner, opts = {}) {
  if (!player) return;
  loadRecord();
  let hs = holds.get(player.id);
  if (!hs) {
    hs = new Map();
    holds.set(player.id, hs);
    // Movement already off and not ours = somebody froze them on purpose.
    if (!record.has(player.id) && !enabled(player, InputPermissionCategory.Movement)) external.add(player.id);
  }
  const t = clock();
  const prev = hs.get(owner);
  hs.set(owner, {
    owner,
    since: prev?.since ?? t,
    until: t + Math.max(1, opts.ticks ?? DEFAULT_HOLD_TICKS),
    jump: !!opts.jump,
    camera: !!opts.camera,
    reason: opts.reason ?? owner,
  });
  apply(player);
}

/**
 * Release one owner's hold (other owners keep theirs). Safe to call when the
 * owner holds nothing: then nothing changes.
 * @returns {boolean} the owner had a hold
 */
export function releaseInput(player, owner) {
  if (!player) return false;
  const hs = holds.get(player.id);
  const had = !!hs?.delete(owner);
  if (hs && hs.size === 0) holds.delete(player.id);
  if (had) apply(player); // nothing of ours: never touch the engine flag (a teacher's freeze stays)
  return had;
}

/** Release every hold of a player (recovery). @returns {Hold[]} what was released */
export function releaseAllInput(player) {
  const hs = holds.get(player.id);
  const list = hs ? [...hs.values()] : [];
  holds.delete(player.id);
  apply(player);
  return list;
}

/** Forget a player who left (their engine flags are fixed on the next join). */
export function forgetInput(playerId) {
  holds.delete(playerId);
  external.delete(playerId);
  jumpOff.delete(playerId);
}

/** @returns {Hold[]} */
export function holdsOf(playerId) {
  const hs = holds.get(playerId);
  return hs ? [...hs.values()] : [];
}

export function hasHold(playerId, owner = undefined) {
  const hs = holds.get(playerId);
  if (!hs) return false;
  return owner === undefined ? hs.size > 0 : hs.has(owner);
}

/** Holds past their hard expiry: [{playerId, hold}] (the watchdog releases them). */
export function expiredHolds(t = clock()) {
  const out = [];
  for (const [id, hs] of holds) for (const h of hs.values()) if (t > h.until) out.push({ playerId: id, hold: h });
  return out;
}

/** Drop one expired hold and re-apply. */
export function dropHold(player, owner) {
  return releaseInput(player, owner);
}

/** Did WE freeze this player (now or before a restart / disconnect)? */
export function lockedByUs(playerId) {
  loadRecord();
  return record.has(playerId) || holds.has(playerId);
}

export function isExternalLock(playerId) {
  return external.has(playerId);
}

/**
 * Join / reload cleanup. Releases a freeze WE left behind (restart or
 * disconnect mid-countdown / cutscene); a freeze somebody else set is left
 * alone. First V2.8 boot (no record yet): the V2.7.1 behaviour once.
 * @returns {"released"|"external"|"none"}
 */
export function joinInputCleanup(player) {
  loadRecord();
  if (holds.has(player.id)) return "none"; // a live hold (script kept running): leave it
  const movementOff = !enabled(player, InputPermissionCategory.Movement);
  const jumpOff = !enabled(player, InputPermissionCategory.Jump);
  if (record.has(player.id) || legacyBoot) {
    const had = record.delete(player.id);
    if (had) saveRecord();
    setCat(player, InputPermissionCategory.Movement, true);
    setCat(player, InputPermissionCategory.Jump, true);
    return movementOff || jumpOff || had ? "released" : "none";
  }
  return movementOff ? "external" : "none";
}

/** Test hook: wipe all in-memory state (never touches the world record). */
export function _resetInputLocksForTest(opts = {}) {
  holds.clear();
  external.clear();
  jumpOff.clear();
  record = new Set();
  loaded = !!opts.keepLoaded;
  legacyBoot = false;
}
