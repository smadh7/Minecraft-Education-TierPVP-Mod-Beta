// =============================================================================
//  Display titles: tier badges + the special rainbow ADMIN title.
//  Pure module (no @minecraft imports) so it can be unit tested in Node.
// =============================================================================
import { CONFIG } from "./config.js";
import { tierBadge, nameTagFor } from "./tiers.js";

/** Colour cycle used for the animated ADMIN title. */
export const RAINBOW = ["§c", "§6", "§e", "§a", "§b", "§9", "§d"];

/** Is this username a recognised admin (case-insensitive)? */
export function isAdminName(name, cfg = CONFIG.admin) {
  if (typeof name !== "string") return false;
  const n = name.trim().toLowerCase();
  return cfg.names.some((a) => a.toLowerCase() === n);
}

/**
 * Colour every letter differently. `phase` shifts the colours so repeated
 * calls (every few ticks) make the text shimmer.
 */
export function rainbow(text, phase = 0, bold = true) {
  let out = "";
  let i = 0;
  for (const ch of text) {
    if (ch === " ") {
      out += " ";
      continue;
    }
    out += RAINBOW[(((i + phase) % RAINBOW.length) + RAINBOW.length) % RAINBOW.length] + (bold ? "§l" : "") + ch;
    i++;
  }
  return out + "§r";
}

/** "[ADMIN]" in rainbow letters. */
export function adminBadge(phase = 0) {
  return `§8[${rainbow("ADMIN", phase)}§8]§r`;
}

/** Badge shown in chat / kill feed: admins get ADMIN in front of their tier. */
export function displayBadge(name, tier, phase = 0) {
  return isAdminName(name) ? `${adminBadge(phase)} ${tierBadge(tier)}` : tierBadge(tier);
}

/** Overhead name tag. Admins get an extra animated ADMIN line on top. */
export function overheadTag(name, tier, phase = 0) {
  const base = nameTagFor(name, tier);
  if (!isAdminName(name)) return base;
  const tierLine = base.split("\n")[0];
  return `${rainbow("ADMIN", phase)}\n${tierLine}\n${rainbow(name, phase + 3)}`;
}
