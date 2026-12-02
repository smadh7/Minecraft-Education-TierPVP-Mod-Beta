// =============================================================================
//  Runtime server settings changed from the admin panel (persisted in a world
//  dynamic property, so they survive restarts). Defaults come from config.js.
// =============================================================================
import { readJsonProp } from "./safestore.js";
import { world } from "@minecraft/server";
import { CONFIG } from "./config.js";

const KEY = `${CONFIG.ns}:settings`;

/**
 * @typedef {object} ServerSettings
 * @property {boolean} ffaEnabled
 * @property {boolean} duelsEnabled
 * @property {boolean} practiceEnabled
 * @property {string}  practiceDifficulty  default difficulty id
 * @property {number}  practiceDamagePct   bot damage scale (100 = normal)
 * @property {number}  practiceHealthPct   bot effective health scale (100 = normal)
 * @property {number}  boxingHits          Boxing / punch mode target (30 or 50)
 * @property {boolean} eventsEnabled       V2.3 timed minigame events
 * @property {boolean} clutchEnabled       V2.5 Water Clutch (queue + training)
 */

/** @returns {ServerSettings} */
function defaults() {
  return {
    ffaEnabled: true,
    duelsEnabled: true,
    practiceEnabled: true,
    practiceDifficulty: CONFIG.practice.defaultDifficulty,
    practiceDamagePct: 100,
    practiceHealthPct: 100,
    boxingHits: CONFIG.duels.boxingHitsToWin,
    eventsEnabled: CONFIG.events.enabled,
    clutchEnabled: CONFIG.clutch.enabled,
  };
}

/** @type {ServerSettings|undefined} */
let cache;

/** @returns {ServerSettings} */
export function settings() {
  if (cache) return cache;
  const c = defaults();
  // V2.9.2: unreadable right now -> defaults for this call only (not cached, read again, never saved over).
  // V2.11: a DAMAGED stored value is first
  // copied to tpvp:bak:damaged:<key>; if that copy fails it is never cached,
  // so no admin change can write the defaults over it.
  const r = readJsonProp(KEY);
  if (!r.ok) return c;
  if (r.obj) Object.assign(c, r.obj);
  cache = c;
  return cache;
}

/** @param {Partial<ServerSettings>} patch */
export function updateSettings(patch) {
  const s = settings();
  if (s !== cache) {
    console.warn("[TierPvP] the saved server settings could not be read; the change was not saved (the stored settings are untouched).");
    return;
  }
  Object.assign(s, patch);
  try {
    world.setDynamicProperty(KEY, JSON.stringify(cache));
  } catch (e) {
    console.warn(`[TierPvP] failed to save settings: ${e}`);
  }
}
