// =============================================================================
//  V2.8 attribute-swap Elo (pure, unit tested). 0.5 Elo per VALID swap:
//  a bonus-earning swap-hit (positive damage delta, not slot spam) that
//  landed on a real player in a rated mode. Elo is stored as a whole number,
//  so halves are banked and +1 is credited every second valid swap.
//  Anti-farm: a minimum gap between rewarded swaps, a per-victim cap per
//  minute and per hour, and an hourly cap per attacker.
// =============================================================================

const MIN = 60 * 20;
const HOUR = 60 * MIN;

/**
 * @typedef {{bank:number, hits:{t:number, v:string}[]}} SwapEloState
 * @typedef {{perSwap:number, minGapTicks:number, maxPerVictimPerMinute:number, maxPerVictimPerHour:number, maxPerHour:number}} SwapEloCfg
 */

export function newSwapState() {
  return { bank: 0, hits: [] };
}

/**
 * Should a swap-hit earn Elo? (pure: no state change)
 * @param {{delta:number, spam?:boolean, victimIsPlayer:boolean, victimId?:string, attackerId:string, mode:string, unratedArena:boolean, noDamageKit?:boolean}} hit
 * @returns {string} "" = valid, otherwise the reason it is not
 */
export function swapInvalidReason(hit) {
  if (!(hit.delta > 0) || hit.spam) return "no bonus";
  if (!hit.victimIsPlayer || !hit.victimId) return "not a player";
  if (hit.victimId === hit.attackerId) return "self";
  if (hit.mode !== "ffa" && hit.mode !== "duel") return "unrated mode";
  if (hit.unratedArena) return "unrated event";
  if (hit.noDamageKit) return "no-damage kit"; // Sumo / Boxing: a swap changes nothing there
  return "";
}

/**
 * Bank one valid swap (respecting the caps).
 * @param {SwapEloState} st @param {string} victimId @param {number} tick @param {SwapEloCfg} cfg
 * @returns {{credit:number, capped:string}} credit = whole Elo to add now
 */
export function bankSwap(st, victimId, tick, cfg) {
  st.hits = st.hits.filter((h) => tick - h.t < HOUR);
  const last = st.hits[st.hits.length - 1];
  if (last && tick - last.t < cfg.minGapTicks) return { credit: 0, capped: "too fast" };
  if (st.hits.length >= cfg.maxPerHour) return { credit: 0, capped: "hourly cap" };
  const onVictim = st.hits.filter((h) => h.v === victimId);
  if (onVictim.length >= cfg.maxPerVictimPerHour) return { credit: 0, capped: "same opponent (hour)" };
  if (onVictim.filter((h) => tick - h.t < MIN).length >= cfg.maxPerVictimPerMinute) return { credit: 0, capped: "same opponent (minute)" };
  st.hits.push({ t: tick, v: victimId });
  // integer maths on halves (0.5 steps) so floating point never drifts
  const units = Math.round(cfg.perSwap * 2);
  st.bank += units;
  const credit = Math.floor(st.bank / 2);
  st.bank -= credit * 2;
  return { credit, capped: "" };
}
