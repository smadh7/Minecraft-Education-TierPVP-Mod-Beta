// =============================================================================
//  Applying fight results to profiles: overall Elo (drives the tier title),
//  per-kit Elo (MCTiers-style per-gamemode tiers), stats, streaks, anti-farm,
//  rank-up announcements.
// =============================================================================
import { CONFIG } from "./config.js";
import { computeElo, farmFactor } from "./elo.js";
import { getProfile, kitStats, save } from "./data.js";
import { tierForElo, tierLabel, isRanked } from "./tiers.js";
import { broadcast, msg, now, playerById, sound, title } from "./util.js";
import { updateNameTag, requestLeaderboardRefresh } from "./lobby.js";

/** @type {{w:string,l:string,mode:string,tick:number}[]} */
const recent = [];

function priorPairCount(winnerId, loserId, mode) {
  const window = mode === "duel" ? CONFIG.antiFarm.duelWindowTicks : CONFIG.antiFarm.ffaWindowTicks;
  const t = now();
  while (recent.length && t - recent[0].tick > CONFIG.antiFarm.duelWindowTicks) recent.shift();
  // Duels: count the pair in both directions (anti win-trading).
  return recent.filter((r) => r.mode === mode && t - r.tick <= window && ((r.w === winnerId && r.l === loserId) || (mode === "duel" && r.w === loserId && r.l === winnerId))).length;
}

/**
 * Record a rated result (FFA kill or duel win).
 * @param {object} r
 * @param {string} r.winnerId
 * @param {string} r.winnerName
 * @param {string} r.loserId
 * @param {string} r.loserName
 * @param {"ffa"|"duel"} r.mode
 * @param {string} r.kitId
 * @returns {{gain:number, loss:number, farm:number}}
 */
export function recordResult({ winnerId, winnerName, loserId, loserName, mode, kitId }) {
  const W = getProfile(winnerId, winnerName);
  const L = getProfile(loserId, loserName);
  const factors = mode === "duel" ? CONFIG.antiFarm.duelFactors : CONFIG.antiFarm.ffaFactors;
  const farm = farmFactor(priorPairCount(winnerId, loserId, mode), factors);
  recent.push({ w: winnerId, l: loserId, mode, tick: now() });

  const oldWTier = tierForElo(W.elo);
  const oldLTier = tierForElo(L.elo);

  // Overall rating.
  const res = computeElo({ winnerElo: W.elo, loserElo: L.elo, winnerGames: W.games, loserGames: L.games, mode, farm });
  W.elo = res.newWinner;
  L.elo = res.newLoser;
  W.peak = Math.max(W.peak, W.elo);

  // Per-kit rating.
  const wk = kitStats(W, kitId);
  const lk = kitStats(L, kitId);
  const kres = computeElo({ winnerElo: wk.e, loserElo: lk.e, winnerGames: wk.g, loserGames: lk.g, mode, farm });
  wk.e = kres.newWinner;
  lk.e = kres.newLoser;

  // Stats.
  W.kills++;
  L.deaths++;
  wk.k++;
  lk.d++;
  if (mode === "duel") {
    W.wins++;
    L.losses++;
    wk.w++;
    lk.l++;
  }
  W.games++;
  L.games++;
  wk.g++;
  lk.g++;
  W.streak++;
  W.bestStreak = Math.max(W.bestStreak, W.streak);
  const endedStreak = L.streak;
  L.streak = 0;

  save(W);
  save(L);

  const wp = playerById(winnerId);
  const lp = playerById(loserId);
  if (wp) updateNameTag(wp);
  if (lp) updateNameTag(lp);
  announceTierChange(wp, W.name, oldWTier, tierForElo(W.elo));
  announceTierChange(lp, L.name, oldLTier, tierForElo(L.elo));

  // Streak call-outs, like Java FFA servers.
  if (mode === "ffa" && W.streak > 0 && W.streak % 5 === 0) broadcast(`§f${W.name} §6is on a §e${W.streak} kill streak§6!`);
  if (mode === "ffa" && endedStreak >= 5) broadcast(`§f${W.name} §7ended §f${L.name}§7's §e${endedStreak} kill streak§7!`);

  requestLeaderboardRefresh();
  return { gain: res.gain, loss: res.loss, farm };
}

/** Death with no credited killer (suicide / void without a combat tag). */
export function recordUnratedDeath(playerId, playerName, kitId) {
  const p = getProfile(playerId, playerName);
  p.deaths++;
  p.streak = 0;
  if (kitId) kitStats(p, kitId).d++;
  save(p);
  requestLeaderboardRefresh();
}

function announceTierChange(player, name, before, after) {
  if (before.rank === after.rank) return;
  if (after.rank > before.rank) {
    if (isRanked(after)) {
      broadcast(`§f${name} §aranked up to ${tierLabel(after)}§a!`);
      if (player) {
        title(player, `${after.color}§l${after.id}`, `${after.color}${after.title}`, 5, 50, 15);
        sound(player, "random.levelup");
      }
    }
  } else if (player) {
    msg(player, `§cYou dropped to ${tierLabel(after)}§c. Win some fights to climb back!`);
    sound(player, "note.bass", 0.6);
  }
}
