// =============================================================================
//  Applying fight results to profiles: overall Elo (drives the tier title),
//  per-kit Elo (MCTiers-style per-gamemode tiers), stats, streaks, anti-farm,
//  rank-up announcements.
// =============================================================================
import { CONFIG } from "./config.js";
import { computeElo, farmFactor, pairRepeat, flashDeduction } from "./elo.js";
import { getProfile, kitStats, save } from "./data.js";
import { tierOf, isPlaced } from "./tiers.js";
import { broadcast, now, playerById } from "./util.js";
import { updateNameTag, requestLeaderboardRefresh } from "./lobby.js";
import { eloToast, onTierChange } from "./rankfx.js";

/** @type {{w:string,l:string,mode:string,tick:number}[]} */
const recent = [];

/** Duels only since V2.11 (FFA kills use the per-pair 60 s window stored in the profile). */
function priorPairCount(winnerId, loserId, mode) {
  const window = mode === "duel" ? CONFIG.antiFarm.duelWindowTicks : CONFIG.antiFarm.ffaWindowTicks;
  const t = now();
  while (recent.length && t - recent[0].tick > CONFIG.antiFarm.duelWindowTicks) recent.shift();
  // Duels: count the pair in both directions (anti win-trading).
  return recent.filter((r) => r.mode === mode && t - r.tick <= window && ((r.w === winnerId && r.l === loserId) || (mode === "duel" && r.w === loserId && r.l === winnerId))).length;
}

/** V2.12: replace a computed loss by a fixed one (never below the floor). */
function fixLoss(res, loserElo, amount) {
  const newLoser = Math.max(CONFIG.elo.floor, loserElo - Math.max(0, Math.round(amount)));
  res.loss = loserElo - newLoser;
  res.newLoser = newLoser;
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
 * @param {number} [r.winnerScale] combat log: fraction of a normal win (0.3-0.6)
 * @param {number} [r.loserScale]  combat log: penalty multiplier (>= 1)
 * @param {string} [r.note]        shown in the Elo toast
 * @param {boolean} [r.combatLog]  counts as a combat-log loss (no kill credited)
 * @param {number} [r.loserFixed]  V2.12 DEATH NOTE event: the loser loses exactly this (overall + kit), floor respected;
 *                                 a repeat kill that anti-farm zeroes stays at 0 (never a drain)
 * @returns {{gain:number, loss:number, farm:number, kitGain:number, peakBefore:number}}
 */
export function recordResult({ winnerId, winnerName, loserId, loserName, mode, kitId, winnerScale = 1, loserScale = 1, note = "", combatLog = false, loserFixed = undefined }) {
  const W = getProfile(winnerId, winnerName);
  const L = getProfile(loserId, loserName);
  let farm;
  if (mode === "ffa") {
    // V2.11: per pair, rolling 60 s, stored in the killer's profile (saved
    // below with the result - no extra write). Combat logs don't count as kills.
    const rp = pairRepeat(W.rk, loserId, Date.now());
    farm = rp.farm;
    if (!combatLog) W.rk = rp.list;
  } else {
    farm = farmFactor(priorPairCount(winnerId, loserId, mode), CONFIG.antiFarm.duelFactors);
    recent.push({ w: winnerId, l: loserId, mode, tick: now() });
  }
  const peakBefore = W.peak;

  const oldWTier = tierOf(W);
  const oldLTier = tierOf(L);

  // Placement (V2.1): a player still in placement has their Elo frozen at the
  // start value; an established opponent gets a reduced swing against them
  // (their real strength is unknown yet).
  const wPlaced = isPlaced(W);
  const lPlaced = isPlaced(L);
  const PS = CONFIG.elo.placementOpponentScale;
  const wScale = winnerScale * (lPlaced ? 1 : PS);
  const lScale = loserScale * (wPlaced ? 1 : PS);

  // Overall rating.
  const oldWElo = W.elo;
  const oldLElo = L.elo;
  const res = computeElo({ winnerElo: W.elo, loserElo: L.elo, winnerGames: W.games, loserGames: L.games, mode, farm, winnerScale: wScale, loserScale: lScale, loserFarm: combatLog ? 1 : farm });
  if (typeof loserFixed === "number") fixLoss(res, L.elo, farm > 0 ? loserFixed : 0);
  if (wPlaced) W.elo = res.newWinner;
  else res.gain = 0;
  if (lPlaced) L.elo = res.newLoser;
  else res.loss = 0;
  W.peak = Math.max(W.peak, W.elo);

  // Per-kit rating (frozen the same way during placement).
  const wk = kitStats(W, kitId);
  const lk = kitStats(L, kitId);
  const kres = computeElo({ winnerElo: wk.e, loserElo: lk.e, winnerGames: wk.g, loserGames: lk.g, mode, farm, winnerScale: wScale, loserScale: lScale, loserFarm: combatLog ? 1 : farm });
  if (typeof loserFixed === "number") fixLoss(kres, lk.e, farm > 0 ? loserFixed : 0);
  if (wPlaced) wk.e = kres.newWinner;
  else kres.gain = 0;
  if (lPlaced) lk.e = kres.newLoser;

  // Stats. A combat log is a loss + death for the logger, but no kill for the winner.
  if (combatLog) {
    L.combatLogs = (L.combatLogs ?? 0) + 1;
  } else {
    W.kills++;
    wk.k++;
  }
  L.deaths++;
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
  if (!combatLog) {
    W.streak++;
    W.bestStreak = Math.max(W.bestStreak, W.streak);
  }
  const endedStreak = L.streak;
  L.streak = 0;

  // Placement finished? (kills only count real kills, never combat logs)
  let placedNow = false;
  if (W.placed === false && W.kills >= CONFIG.elo.placementKills) {
    W.placed = true;
    placedNow = true;
  }

  save(W);
  save(L);

  const wp = playerById(winnerId);
  const lp = playerById(loserId);
  if (wp) updateNameTag(wp);
  if (lp) updateNameTag(lp);
  if (wp) eloToast(wp, oldWElo, W.elo, note);
  if (lp) eloToast(lp, oldLElo, L.elo, note);
  onTierChange(wp, W.name, oldWTier, tierOf(W));
  onTierChange(lp, L.name, oldLTier, tierOf(L));
  if (placedNow && wp) {
    wp.sendMessage(`§a§lPlacement complete! §r§7Your rating starts at §e${W.elo} Elo§7. Reach §f900§7 for §fLT5§7 and your first title.`);
  } else if (!wPlaced && wp) {
    wp.sendMessage(`§8» §7Placement: §f${W.kills}§7/${CONFIG.elo.placementKills} kills §8(Elo starts counting after placement)`);
  }

  // Streak call-outs: V2.7 moved them to streaks.js (legit FFA killstreaks:
  // farmed / combat-log / unrated kills never count there, so no more
  // call-outs for farmed streaks and no duplicate broadcasts). The stored
  // `streak` / `bestStreak` counters above are unchanged and the Elo maths
  // is untouched.
  void endedStreak;

  requestLeaderboardRefresh();
  return { gain: res.gain, loss: res.loss, farm, kitGain: kres.gain, peakBefore };
}

/**
 * V2.11 Flash Elo: take back 1 or 2 of the killer's gain for each eligible
 * kill whose Victory Flash was not watched (flash.js decides when). Never
 * touches the victim; never more than that kill's own gain.
 * @param {string} killerId
 * @param {string} killerName
 * @param {{d:number, g:number, kg:number, kit:string, pk:number}[]} dues
 * @returns {number} Elo taken back in total
 */
export function applyFlashDeduction(killerId, killerName, dues) {
  if (!dues.length) return 0;
  const W = getProfile(killerId, killerName);
  let total = 0;
  for (const due of dues) {
    const cut = flashDeduction(due);
    if (cut.elo) {
      W.elo -= cut.elo;
      total += cut.elo;
      if (typeof due.pk === "number" && W.peak > due.pk) W.peak = Math.max(due.pk, W.elo);
    }
    if (cut.kit && due.kit) kitStats(W, due.kit).e -= cut.kit;
  }
  if (!total && !dues.some((d) => flashDeduction(d).kit)) return 0;
  save(W);
  const wp = playerById(killerId);
  if (wp) {
    updateNameTag(wp);
    try {
      wp.sendMessage(`§8» §7No Victory Flash played: §c-${total} Elo §8(watch your flash for 1 s to keep the full gain)`);
    } catch {}
  }
  requestLeaderboardRefresh();
  return total;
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

/**
 * V2.3 event reward / penalty: a flat change of the overall Elo (Warden
 * kill, bounty, cosmic completion, ELO NUKE). Never below the floor. A player
 * still in placement has their Elo frozen, so nothing changes for them.
 * @returns {{applied:number, before:number, after:number, placed:boolean}}
 */
export function adjustElo(playerId, playerName, delta, note = "") {
  const P = getProfile(playerId, playerName);
  const before = P.elo;
  if (!isPlaced(P)) return { applied: 0, before, after: before, placed: false };
  const oldTier = tierOf(P);
  P.elo = Math.max(CONFIG.elo.floor, Math.round(P.elo + delta));
  P.peak = Math.max(P.peak, P.elo);
  save(P);
  const p = playerById(playerId);
  if (p) {
    updateNameTag(p);
    eloToast(p, before, P.elo, note);
  }
  onTierChange(p, P.name, oldTier, tierOf(P));
  requestLeaderboardRefresh();
  return { applied: P.elo - before, before, after: P.elo, placed: true };
}

/**
 * V2.3: share of a normal FFA kill for someone who did not land the last hit
 * (the top damage dealer on the Cosmic player). Only the gain is applied -
 * the victim's loss was already counted by the real kill - and no kill /
 * game is added to the stats.
 * @returns {number} Elo gained
 */
export function bonusWin({ winnerId, winnerName, loserId, loserName, kitId, scale, note = "" }) {
  const W = getProfile(winnerId, winnerName);
  const L = getProfile(loserId, loserName);
  if (!isPlaced(W)) return 0;
  // V2.11: the same per-pair 60 s rule as kills (an assist is not stored as a kill).
  const farm = pairRepeat(W.rk, loserId, Date.now()).farm;
  const ws = scale * (isPlaced(L) ? 1 : CONFIG.elo.placementOpponentScale);
  const oldTier = tierOf(W);
  const before = W.elo;
  const res = computeElo({ winnerElo: W.elo, loserElo: L.elo, winnerGames: W.games, loserGames: L.games, mode: "ffa", farm, winnerScale: ws, loserScale: 0 });
  W.elo = res.newWinner;
  W.peak = Math.max(W.peak, W.elo);
  if (kitId) {
    const wk = kitStats(W, kitId);
    const lk = kitStats(L, kitId);
    wk.e = computeElo({ winnerElo: wk.e, loserElo: lk.e, winnerGames: wk.g, loserGames: lk.g, mode: "ffa", farm, winnerScale: ws, loserScale: 0 }).newWinner;
  }
  save(W);
  const p = playerById(winnerId);
  if (p) {
    updateNameTag(p);
    eloToast(p, before, W.elo, note);
  }
  onTierChange(p, W.name, oldTier, tierOf(W));
  requestLeaderboardRefresh();
  return W.elo - before;
}
