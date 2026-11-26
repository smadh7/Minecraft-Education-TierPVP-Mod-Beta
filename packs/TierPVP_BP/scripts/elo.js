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
 * @returns {{gain:number, loss:number, newWinner:number, newLoser:number}}
 */
export function computeElo({ winnerElo, loserElo, winnerGames = 99, loserGames = 99, mode, farm = 1 }, cfg = CONFIG.elo) {
  const mult = cfg.multipliers[mode] ?? 1;
  // Probability the loser "should" have lost; upsets are worth more.
  const surprise = 1 - expectedScore(winnerElo, loserElo);

  let gain = kFactor(winnerGames, cfg) * surprise * mult * farm;
  let loss = kFactor(loserGames, cfg) * surprise * mult * cfg.lossFactor * farm;

  gain = Math.round(gain);
  loss = Math.round(loss);
  if (farm > 0) {
    gain = Math.max(cfg.minChange, gain);
    loss = Math.max(cfg.minChange, loss);
  }
  gain = Math.min(cfg.maxChange, gain);
  loss = Math.min(cfg.maxChange, loss);

  const newLoser = Math.max(cfg.floor, loserElo - loss);
  loss = loserElo - newLoser; // respect the floor
  return { gain, loss, newWinner: winnerElo + gain, newLoser };
}
