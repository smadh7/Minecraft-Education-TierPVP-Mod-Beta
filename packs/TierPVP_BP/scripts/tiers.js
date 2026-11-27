// =============================================================================
//  Tier ladder (MCTiers style): HT1 > LT1 > HT2 > LT2 > ... > HT5 > LT5
//  Anything below LT5 is "Unranked".
//  Pure module — no @minecraft imports.
// =============================================================================
import { CONFIG } from "./config.js";

/**
 * Elo thresholds (V2.1: LT5 starts at 900).
 * The whole V2 ladder moved down by exactly 200 Elo, so the climb between
 * tiers feels the same and every threshold is LOWER than in V2: nobody can be
 * demoted by the update (existing players can only stay or move up).
 * Gaps widen toward the top, the same way MCTiers point values grow faster
 * near Tier 1 (LT5 = 1 pt ... HT1 = 60 pts).
 * `rank` 10 = best (HT1), 1 = LT5, 0 = Unranked. Stored in the shared
 * `tpvp_tier` scoreboard so the optional chat add-on can read it.
 *
 *   V2 -> V2.1:  LT5 1100->900, HT5 1175->975, LT4 1250->1050, HT4 1350->1150,
 *   LT3 1450->1250, HT3 1575->1375, LT2 1700->1500, HT2 1850->1650,
 *   LT1 2000->1800, HT1 2200->2000
 */
export const TIERS = [
  { id: "HT1", rank: 10, min: 2000, color: "§c", title: "Combat Grandmaster", points: 60 },
  { id: "LT1", rank: 9, min: 1800, color: "§6", title: "Combat Master", points: 45 },
  { id: "HT2", rank: 8, min: 1650, color: "§d", title: "Combat Ace", points: 30 },
  { id: "LT2", rank: 7, min: 1500, color: "§5", title: "Combat Elite", points: 20 },
  { id: "HT3", rank: 6, min: 1375, color: "§b", title: "Combat Specialist", points: 10 },
  { id: "LT3", rank: 5, min: 1250, color: "§3", title: "Combat Veteran", points: 6 },
  { id: "HT4", rank: 4, min: 1150, color: "§a", title: "Combat Cadet", points: 4 },
  { id: "LT4", rank: 3, min: 1050, color: "§2", title: "Combat Fighter", points: 3 },
  { id: "HT5", rank: 2, min: 975, color: "§e", title: "Combat Novice", points: 2 },
  { id: "LT5", rank: 1, min: 900, color: "§f", title: "Combat Rookie", points: 1 },
];

/** V2 thresholds, kept only for migration checks / tests (never used for display). */
export const TIERS_V2_MIN = { HT1: 2200, LT1: 2000, HT2: 1850, LT2: 1700, HT3: 1575, LT3: 1450, HT4: 1350, LT4: 1250, HT5: 1175, LT5: 1100 };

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

/** @param {number} rank 0..10 */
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

/** Two-line name tag shown above the player's head. */
export function nameTagFor(name, tier) {
  if (!isRanked(tier)) return `§7Unranked\n§f${name}`;
  const bold = tier.rank >= 9 ? "§l" : "";
  return `${tier.color}${bold}${tier.id}§r §7| ${tier.color}${tier.title}\n§f${name}`;
}

/** Progress to next tier for profile screens. */
export function nextTier(elo) {
  const current = tierForElo(elo);
  const better = [...TIERS].reverse().find((t) => t.rank > current.rank);
  if (!better) return undefined;
  return { tier: better, needed: Math.max(0, better.min - elo) };
}
