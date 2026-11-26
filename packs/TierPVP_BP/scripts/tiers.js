// =============================================================================
//  Tier ladder (MCTiers style): HT1 > LT1 > HT2 > LT2 > ... > HT5 > LT5
//  Anything below LT5 is "Unranked".
//  Pure module — no @minecraft imports.
// =============================================================================

/**
 * Elo thresholds. Gaps widen toward the top, the same way MCTiers point
 * values grow faster near Tier 1 (LT5 = 1 pt ... HT1 = 60 pts).
 * `rank` 10 = best (HT1), 1 = LT5, 0 = Unranked. Stored in the shared
 * `tpvp_tier` scoreboard so the optional chat add-on can read it.
 */
export const TIERS = [
  { id: "HT1", rank: 10, min: 2200, color: "§c", title: "Combat Grandmaster", points: 60 },
  { id: "LT1", rank: 9, min: 2000, color: "§6", title: "Combat Master", points: 45 },
  { id: "HT2", rank: 8, min: 1850, color: "§d", title: "Combat Ace", points: 30 },
  { id: "LT2", rank: 7, min: 1700, color: "§5", title: "Combat Elite", points: 20 },
  { id: "HT3", rank: 6, min: 1575, color: "§b", title: "Combat Specialist", points: 10 },
  { id: "LT3", rank: 5, min: 1450, color: "§3", title: "Combat Veteran", points: 6 },
  { id: "HT4", rank: 4, min: 1350, color: "§a", title: "Combat Cadet", points: 4 },
  { id: "LT4", rank: 3, min: 1250, color: "§2", title: "Combat Fighter", points: 3 },
  { id: "HT5", rank: 2, min: 1175, color: "§e", title: "Combat Novice", points: 2 },
  { id: "LT5", rank: 1, min: 1100, color: "§f", title: "Combat Rookie", points: 1 },
];

export const UNRANKED = { id: "Unranked", rank: 0, min: -Infinity, color: "§7", title: "Unranked", points: 0 };

/** @param {number} elo */
export function tierForElo(elo) {
  for (const t of TIERS) if (elo >= t.min) return t;
  return UNRANKED;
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
