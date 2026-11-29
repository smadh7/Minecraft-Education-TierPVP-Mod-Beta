// =============================================================================
//  V2.7 kit perks (pure logic, unit tested in Node - no @minecraft imports).
//  Each V2.7 kit has ONE small passive perk. Perks are deliberately modest
//  (no perk deals more than 1 extra heart, no perk lasts longer than 8 s) and
//  only work for the player wearing that kit, in a fight (FFA, duels,
//  practice). The runtime lives in perks.js; this file holds the rules.
// =============================================================================
import { CONFIG } from "./config.js";

const C = () => CONFIG.v27.perks;

/**
 * @typedef {object} PerkDef
 * @property {string} id
 * @property {string} name
 * @property {string} kit   kit id that has it
 * @property {string} desc  menu text
 */
/** @type {Record<string, PerkDef>} */
export const PERKS = {
  backstab: { id: "backstab", name: "Backstab", kit: "assassin", desc: "A melee hit from behind deals +1 heart (once every 2 s)." },
  valor: { id: "valor", name: "Valor", kit: "paladin", desc: "A legit kill grants Absorption I for 8 s." },
  bloodlust: { id: "bloodlust", name: "Bloodlust", kit: "berserker", desc: "At 40% health or less, getting hit gives Strength I for 5 s." },
  undertow: { id: "undertow", name: "Undertow", kit: "tidecaller", desc: "A trident hit slows the target (Slowness I, 1.5 s)." },
  fleetfoot: { id: "fleetfoot", name: "Fleet Foot", kit: "ranger", desc: "A ranged hit gives you Speed I for 3 s." },
};
export const PERK_IDS = Object.keys(PERKS);

/** Perk id of a kit (undefined = none). */
export function perkOfKit(kit) {
  return kit && typeof kit.perk === "string" && PERKS[kit.perk] ? kit.perk : undefined;
}

/** Modes a perk works in (never the lobby, AFK garden or Water Clutch). */
export const PERK_MODES = new Set(["ffa", "duel", "practice"]);

/**
 * Is the attacker behind the victim? Uses the victim's horizontal view
 * direction and the direction from the victim to the attacker.
 * @param {{x:number,z:number}} victimView  victim's view direction
 * @param {{x:number,z:number}} victimLoc
 * @param {{x:number,z:number}} attackerLoc
 * @param {number} [minAngle] degrees off the victim's facing (180 = straight behind)
 */
export function isBehind(victimView, victimLoc, attackerLoc, minAngle = C().backstabAngle) {
  const vx = victimView?.x ?? 0;
  const vz = victimView?.z ?? 0;
  const dx = (attackerLoc?.x ?? 0) - (victimLoc?.x ?? 0);
  const dz = (attackerLoc?.z ?? 0) - (victimLoc?.z ?? 0);
  const lv = Math.hypot(vx, vz);
  const ld = Math.hypot(dx, dz);
  if (lv < 1e-6 || ld < 1e-6) return false; // looking straight up/down, or standing inside each other
  const cos = (vx * dx + vz * dz) / (lv * ld);
  const angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  return angle >= minAngle;
}

/**
 * Backstab bonus damage for one melee hit (0 = none). Pure: the caller
 * remembers `lastTick` per attacker.
 * @param {{behind:boolean, melee:boolean, tick:number, lastTick?:number}} a
 */
export function backstabBonus({ behind, melee, tick, lastTick }, cfg = C()) {
  if (!behind || !melee) return 0;
  if (lastTick !== undefined && tick - lastTick < cfg.backstabCooldownTicks) return 0;
  return cfg.backstabBonus;
}

/**
 * Bloodlust: should a hit (that left the Berserker at `healthFraction`)
 * (re)grant Strength I now?
 * @param {{healthFraction:number, tick:number, lastTick?:number}} a
 */
export function bloodlustTriggers({ healthFraction, tick, lastTick }, cfg = C()) {
  if (!(healthFraction > 0) || healthFraction > cfg.bloodlustHealth) return false;
  return lastTick === undefined || tick - lastTick >= cfg.bloodlustRefreshTicks;
}

/** Projectile type ids that count as a "ranged hit" for Fleet Foot. */
export const RANGED_PROJECTILES = new Set(["minecraft:arrow", "minecraft:thrown_trident"]);
/** Undertow: only trident hits (thrown or melee with the trident in hand). */
export function isTridentHit(projectileTypeId, heldItemId) {
  return projectileTypeId === "minecraft:thrown_trident" || (!projectileTypeId && heldItemId === "minecraft:trident");
}
