// =============================================================================
//  Combat-log math (pure — unit tested in Node).
//
//  Winner reward: a combat log is not a real kill, so the opponent only gets
//  a fraction of a normal win, scaled by how close the logger was to dying:
//    logger at <= 25% HP  -> 0.6x  (they were about to lose)
//    logger at >= 90% HP  -> 0.3x  (fight was still open)
//    in between           -> linear
//
//  Logger penalty: logging must never be cheaper than dying, otherwise
//  players would disconnect to "save" Elo. The logger therefore always loses
//  at least a full normal death (1.0x), and repeat loggers lose more
//  (+25% per extra log inside one hour, capped at 2.0x).
// =============================================================================
import { CONFIG } from "./config.js";

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * Winner's reward multiplier from the logger's remaining health.
 * @param {number} hpFraction current / max health of the logger, 0..1
 */
export function combatLogRewardMultiplier(hpFraction, cfg = CONFIG.combatLog) {
  if (!Number.isFinite(hpFraction)) hpFraction = 1;
  const t = clamp01((hpFraction - cfg.lowHealth) / Math.max(1e-9, cfg.highHealth - cfg.lowHealth));
  const m = cfg.lowMult + (cfg.highMult - cfg.lowMult) * t;
  return Math.round(m * 1000) / 1000;
}

/**
 * Logger's penalty multiplier (applied to a normal death's Elo loss).
 * @param {number} priorLogs combat logs by this player inside the repeat window
 */
export function combatLogPenaltyMultiplier(priorLogs, cfg = CONFIG.combatLog) {
  const n = Math.max(0, Math.floor(priorLogs || 0));
  return Math.min(cfg.repeatPenaltyMax, cfg.loserMinMult + cfg.repeatPenaltyStep * n);
}

/**
 * Keep only log timestamps inside the window (ms since epoch).
 * @param {number[]} times
 * @param {number} nowMs
 */
export function recentLogs(times, nowMs, cfg = CONFIG.combatLog) {
  const windowMs = (cfg.repeatWindowTicks / 20) * 1000;
  return (times ?? []).filter((t) => typeof t === "number" && nowMs - t >= 0 && nowMs - t < windowMs);
}
