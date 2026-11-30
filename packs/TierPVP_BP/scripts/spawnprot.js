// =============================================================================
//  V2.8 spawn protection (pure rules + a tiny runtime helper).
//
//  Every spawn into a fight (FFA join, duel start, Sumo round, practice round,
//  event spawn) gives >= 5 s of protection:
//    * a protected player can't be hurt (players, bots, pets, projectiles,
//      the environment) - except our own void kill (selfDestruct / void),
//      which must always work or a player could fall forever;
//    * a protected player can't hurt anybody either (before V2.8 attacking
//      simply removed your own FFA protection, so you could hit first);
//    * it ends by itself (time based, nothing to "finish"; a stuck timer is
//      impossible because the state is a single tick number).
// =============================================================================
import { CONFIG } from "./config.js";

/** Minimum protection after a spawn into a fight (ticks). */
export const MIN_PROTECTION_TICKS = 100;

/** Configured protection, never below 5 s. */
export function protectionTicks() {
  return Math.max(MIN_PROTECTION_TICKS, Number(CONFIG.combat.spawnProtectionTicks) || 0);
}

/** Damage causes that always go through (our void kill / the void itself). */
const ALWAYS = new Set(["selfDestruct", "void"]);

/**
 * Decide one hurt. Pure (unit tested).
 * @param {{victimUntil?:number, attackerUntil?:number, now:number, cause?:string, hasAttacker?:boolean}} h
 * @returns {"ok"|"victim"|"attacker"} who's protection blocks it ("ok" = nothing)
 */
export function protectionVerdict(h) {
  if (h.cause && ALWAYS.has(h.cause)) return "ok";
  if ((h.victimUntil ?? 0) > h.now) return "victim";
  if (h.hasAttacker && (h.attackerUntil ?? 0) > h.now) return "attacker";
  return "ok";
}

/**
 * Protect a session for at least `ticks` from `now` (never shortens a
 * longer protection that is already running).
 * @param {{protectedUntil:number, protectNoted?:boolean}} s
 */
export function protectSession(s, now, ticks = protectionTicks()) {
  s.protectedUntil = Math.max(s.protectedUntil ?? 0, now + Math.max(MIN_PROTECTION_TICKS, ticks));
  s.protectNoted = false;
  return s.protectedUntil;
}

/** Whole seconds left (0 = not protected). */
export function secondsLeft(s, now) {
  const left = (s.protectedUntil ?? 0) - now;
  return left > 0 ? Math.ceil(left / 20) : 0;
}
