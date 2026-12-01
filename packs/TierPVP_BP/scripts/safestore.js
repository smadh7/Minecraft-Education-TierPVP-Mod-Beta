// =============================================================================
//  V2.9.2 safe reads for the shared JSON world properties that hold player
//  progress OUTSIDE the profiles (Ice Boat best times, DEV / BUILD roles,
//  OG NETHERITE totals). Same rules as the profiles (data.js, V2.7.1):
//   * a value that cannot be READ right now is never written over (the old
//     code turned a failed read into an empty list and the next save wrote
//     that empty list over every stored entry);
//   * a value that is stored but DAMAGED (not JSON / not the right shape) is
//     copied to a backup ("tpvp:bak:damaged:<key>") before anything may
//     replace it; if that copy cannot be made, it is left untouched.
//  Pure apart from the two world property calls; unit tested.
// =============================================================================
import { world } from "@minecraft/server";

const BAK = "tpvp:bak:damaged:";

/**
 * @param {string} key  world property
 * @param {(o:any) => boolean} [shapeOk]  extra check of the parsed value (default: a plain object)
 * @returns {{ok:boolean, raw?:any, obj?:any, damaged?:boolean}}
 *   ok=false: unreadable right now, or damaged and the backup failed -> do NOT write this key.
 *   ok=true, obj=undefined: nothing stored (or damaged and safely backed up) -> start empty.
 */
export function readJsonProp(key, shapeOk = (o) => !!o && typeof o === "object" && !Array.isArray(o)) {
  let raw;
  try {
    raw = world.getDynamicProperty(key);
  } catch {
    return { ok: false };
  }
  if (raw === undefined || raw === "") return { ok: true, raw };
  let obj;
  let good = false;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
      good = shapeOk(obj);
    } catch {
      good = false;
    }
  }
  if (good) return { ok: true, raw, obj };
  return keepDamaged(key, raw) ? { ok: true, raw, damaged: true } : { ok: false, raw, damaged: true };
}

/** Copy a damaged stored value aside (once; an older, different copy is never overwritten). */
export function keepDamaged(key, raw) {
  const text = typeof raw === "string" ? raw : String(raw);
  const base = `${BAK}${key}`;
  try {
    const old = world.getDynamicProperty(base);
    if (old === text) return true;
    const k = old === undefined ? base : `${base}:${Date.now()}`;
    world.setDynamicProperty(k, text);
    const ok = world.getDynamicProperty(k) === text;
    if (ok) console.warn(`[TierPvP] DATA: ${key} could not be read as data - its raw value is kept as backup "${k}".`);
    return ok;
  } catch {
    return false;
  }
}
