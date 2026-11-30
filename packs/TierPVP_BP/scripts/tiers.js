// =============================================================================
//  Tier ladder (V2.8 order, lowest -> highest):
//    LT5 < LT4 < LT3 < LT2 < LT1 < HT5 < HT4 < HT3 < HT2 < HT1 < GT2 < GT1
//  Anything below LT5 is "Unranked".
//  Pure module — no @minecraft imports.
// =============================================================================
import { CONFIG } from "./config.js";

/**
 * Elo thresholds (V2.1: LT5 starts at 900).
 * `rank` 12 = best (GT1), 1 = LT5, 0 = Unranked. Every comparison in the
 * add-on (promotion / demotion, cutscenes, bestRank, the `tpvp_tier`
 * scoreboard, admin tools, kit tiers) uses `rank` or Elo - never the label.
 *
 * V2.8 reorder (no reset): up to V2.7.1 the labels alternated per level
 * (LT5 < HT5 < LT4 < HT4 < ... < LT1 < HT1). V2.8 puts every Low tier below
 * every High tier and adds two Grand tiers on top. The 10 existing rungs keep
 * their Elo threshold, rank number, colour, title and points - only the label
 * of each rung changes - so NOBODY moves up or down and no Elo is touched:
 *
 *   rank  Elo    up to V2.7.1   V2.8
 *     1    900   LT5            LT5
 *     2    975   HT5            LT4
 *     3   1050   LT4            LT3
 *     4   1150   HT4            LT2
 *     5   1250   LT3            LT1
 *     6   1375   HT3            HT5
 *     7   1500   LT2            HT4
 *     8   1650   HT2            HT3
 *     9   1800   LT1            HT2
 *    10   2000   HT1            HT1
 *    11   2250   -              GT2  (new)
 *    12   2500   -              GT1  (new)
 *
 *   V2 -> V2.1:  every V2 threshold moved down by exactly 200 Elo.
 */
export const TIERS = [
  { id: "GT1", rank: 12, min: 2500, color: "§g", title: "Combat Immortal", points: 100 },
  { id: "GT2", rank: 11, min: 2250, color: "§4", title: "Combat Legend", points: 80 },
  { id: "HT1", rank: 10, min: 2000, color: "§c", title: "Combat Grandmaster", points: 60 },
  { id: "HT2", rank: 9, min: 1800, color: "§6", title: "Combat Master", points: 45 },
  { id: "HT3", rank: 8, min: 1650, color: "§d", title: "Combat Ace", points: 30 },
  { id: "HT4", rank: 7, min: 1500, color: "§5", title: "Combat Elite", points: 20 },
  { id: "HT5", rank: 6, min: 1375, color: "§b", title: "Combat Specialist", points: 10 },
  { id: "LT1", rank: 5, min: 1250, color: "§3", title: "Combat Veteran", points: 6 },
  { id: "LT2", rank: 4, min: 1150, color: "§a", title: "Combat Cadet", points: 4 },
  { id: "LT3", rank: 3, min: 1050, color: "§2", title: "Combat Fighter", points: 3 },
  { id: "LT4", rank: 2, min: 975, color: "§e", title: "Combat Novice", points: 2 },
  { id: "LT5", rank: 1, min: 900, color: "§f", title: "Combat Rookie", points: 1 },
];

/** The official order, lowest first (tests + docs). */
export const TIER_ORDER = ["LT5", "LT4", "LT3", "LT2", "LT1", "HT5", "HT4", "HT3", "HT2", "HT1", "GT2", "GT1"];

/** Label each rank had up to V2.7.1 (rank -> label): notices, docs, migration tests. */
export const LEGACY_LABEL_BY_RANK = { 1: "LT5", 2: "HT5", 3: "LT4", 4: "HT4", 5: "LT3", 6: "HT3", 7: "LT2", 8: "HT2", 9: "LT1", 10: "HT1" };
/** Old label -> rank (V2 / V2.1-V2.7.1 labels). */
export const LEGACY_RANK_BY_LABEL = Object.fromEntries(Object.entries(LEGACY_LABEL_BY_RANK).map(([r, id]) => [id, Number(r)]));

/** V2 thresholds by the OLD labels, kept only for migration checks / tests (never used for display). */
export const TIERS_V2_MIN = { HT1: 2200, LT1: 2000, HT2: 1850, LT2: 1700, HT3: 1575, LT3: 1450, HT4: 1350, LT4: 1250, HT5: 1175, LT5: 1100 };

/** Compare two tiers by position (negative = a is lower). Labels are never compared as text. */
export function compareTiers(a, b) {
  return (a?.rank ?? 0) - (b?.rank ?? 0);
}

/** Tier by label (V2.8 labels), Unranked when unknown. */
export function tierById(id) {
  return TIERS.find((t) => t.id === id) ?? UNRANKED;
}

export const UNRANKED = { id: "Unranked", rank: 0, min: -Infinity, color: "§7", title: "Unranked", points: 0 };

/** @param {number} elo */
export function tierForElo(elo) {
  for (const t of TIERS) if (elo >= t.min) return t;
  return UNRANKED;
}

/**
 * Has this profile finished placement? Profiles from V1/V2 carry no
 * `placed` field and are treated as placed (data.js also migrates them).
 * @param {{placed?:boolean, kills?:number}} p
 * @param {number} [placementKills]
 */
export function isPlaced(p, placementKills = CONFIG.elo.placementKills) {
  if (p.placed === false) return (p.kills ?? 0) >= placementKills;
  return true;
}

/**
 * The tier a profile displays: Unranked during placement, otherwise by Elo.
 * Use this (not tierForElo(p.elo)) everywhere a player's tier is shown.
 * @param {{elo:number, placed?:boolean, kills?:number}} p
 */
export function tierOf(p, placementKills = CONFIG.elo.placementKills) {
  return isPlaced(p, placementKills) ? tierForElo(p.elo) : UNRANKED;
}

/** Tier for one kit rating of a profile (Unranked while the player is in placement). */
export function kitTierOf(p, kitElo, placementKills = CONFIG.elo.placementKills) {
  return isPlaced(p, placementKills) ? tierForElo(kitElo) : UNRANKED;
}

/** @param {number} rank 0..12 */
export function tierForRank(rank) {
  return TIERS.find((t) => t.rank === rank) ?? UNRANKED;
}

/** True for LT5 and above ("good tiers" that earn a title). */
export function isRanked(tier) {
  return tier.rank >= 1;
}

/** Short coloured badge, e.g. "§b[HT3]" or "§7[Unranked]". */
export function tierBadge(tier) {
  return `${tier.color}[${tier.id}]§r`;
}

/** Badge + title for chat / profile, e.g. "§b[HT3] Combat Specialist". */
export function tierLabel(tier) {
  if (!isRanked(tier)) return `${tier.color}Unranked§r`;
  return `${tier.color}[${tier.id}] ${tier.title}§r`;
}

/** Ranks shown in bold (HT2 and above). */
export const BOLD_RANK = 9;

/** Two-line name tag shown above the player's head. */
export function nameTagFor(name, tier) {
  if (!isRanked(tier)) return `§7Unranked\n§f${name}`;
  const bold = tier.rank >= BOLD_RANK ? "§l" : "";
  return `${tier.color}${bold}${tier.id}§r §7| ${tier.color}${tier.title}\n§f${name}`;
}

/** Progress to next tier for profile screens. */
export function nextTier(elo) {
  const current = tierForElo(elo);
  const better = [...TIERS].reverse().find((t) => t.rank > current.rank);
  if (!better) return undefined;
  return { tier: better, needed: Math.max(0, better.min - elo) };
}
