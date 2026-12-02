// =============================================================================
//  Elo math (pure — unit tested in Node).
// =============================================================================
import { CONFIG } from "./config.js";

/** Classic Elo expected score of A vs B. */
export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

/** K-factor for a player with `games` rated fights played. */
export function kFactor(games, cfg = CONFIG.elo) {
  return games < cfg.provisionalGames ? cfg.provisionalK : cfg.k;
}

/**
 * Diminishing returns for farming the same opponent.
 * @param {number} priorCount how many times this pair already happened in the window
 * @param {number[]} factors
 */
export function farmFactor(priorCount, factors) {
  if (priorCount < 0) priorCount = 0;
  return factors[Math.min(priorCount, factors.length - 1)];
}

/**
 * Elo change for one kill / duel win.
 * @param {object} p
 * @param {number} p.winnerElo
 * @param {number} p.loserElo
 * @param {number} [p.winnerGames]
 * @param {number} [p.loserGames]
 * @param {"ffa"|"duel"} p.mode
 * @param {number} [p.farm] anti-farm factor 0..1
 * @param {number} [p.winnerScale] extra multiplier on the gain (combat log: 0.3-0.6)
 * @param {number} [p.loserScale] extra multiplier on the loss (combat log: >= 1)
 * @param {number} [p.loserFarm] anti-farm factor for the loss (defaults to farm;
 *   combat logs pass 1 so repeat-logging against the same player never gets cheaper)
 * @returns {{gain:number, loss:number, newWinner:number, newLoser:number}}
 */
export function computeElo({ winnerElo, loserElo, winnerGames = 99, loserGames = 99, mode, farm = 1, winnerScale = 1, loserScale = 1, loserFarm = farm }, cfg = CONFIG.elo) {
  const mult = cfg.multipliers[mode] ?? 1;
  // Probability the loser "should" have lost; upsets are worth more.
  const surprise = 1 - expectedScore(winnerElo, loserElo);

  let gain = kFactor(winnerGames, cfg) * surprise * mult * farm * winnerScale;
  let loss = kFactor(loserGames, cfg) * surprise * mult * cfg.lossFactor * loserFarm * loserScale;

  gain = Math.round(gain);
  loss = Math.round(loss);
  if (farm > 0) gain = Math.max(cfg.minChange, gain);
  if (loserFarm > 0) loss = Math.max(cfg.minChange, loss);
  gain = Math.min(cfg.maxChange, gain);
  loss = Math.min(cfg.maxChange, loss);

  const newLoser = Math.max(cfg.floor, loserElo - loss);
  loss = loserElo - newLoser; // respect the floor
  return { gain, loss, newWinner: winnerElo + gain, newLoser };
}

// -----------------------------------------------------------------------------
//  V2.11 repeat kills (FFA): per killer-victim pair, rolling 60 s window
// -----------------------------------------------------------------------------
/**
 * The killer's recent FFA kills `[[victimId, ms], ...]` (stored in the
 * killer's profile, so a reconnect / dimension change / restart can't reset
 * it). Kills 1-2 of the same victim inside the window are rated in full, the
 * 3rd and later give 0. Other victims are never affected, there is no global
 * cap and nothing depends on Elo or on how many players are online.
 * @param {unknown} list stored list (anything damaged is ignored)
 * @param {string} victimId
 * @param {number} nowMs wall clock (Date.now())
 * @param {{pairWindowMs:number, pairFullKills:number}} cfg
 * @returns {{farm:number, prior:number, list:[string, number][]}} list = pruned + this kill
 */
export function pairRepeat(list, victimId, nowMs, cfg = CONFIG.antiFarm) {
  const win = cfg.pairWindowMs;
  const keep = (Array.isArray(list) ? list : []).filter(
    (e) => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "number" && Number.isFinite(e[1]) && nowMs - e[1] < win && e[1] - nowMs < win, // (a clock that jumped back never blocks for long)
  );
  const prior = keep.filter((e) => e[0] === victimId).length;
  const out = /** @type {[string, number][]} */ ([...keep, [victimId, nowMs]]).slice(-24);
  return { farm: prior < cfg.pairFullKills ? 1 : 0, prior, list: out };
}

// -----------------------------------------------------------------------------
//  V2.11 Flash Elo: an eligible kill without a watched Victory Flash
// -----------------------------------------------------------------------------
/** 1 or 2, a genuine 50/50 (decided once per kill, then fixed). */
export function pickFlashDeduction(rand = Math.random) {
  return rand() < 0.5 ? 1 : 2;
}

/**
 * What is taken back when a kill's flash was not watched: `d` (1|2) from the
 * killer's gain of THAT kill - never more than the gain (so it is never an
 * extra loss) and never anything from the victim.
 * @param {{d:number, g:number, kg:number}} due
 */
export function flashDeduction(due) {
  const d = due.d === 2 ? 2 : 1;
  const g = Math.max(0, Math.floor(Number(due.g) || 0));
  const kg = Math.max(0, Math.floor(Number(due.kg) || 0));
  return { elo: Math.min(d, g), kit: Math.min(d, kg) };
}
