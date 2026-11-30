// =============================================================================
//  Display titles: tier badges + the special rainbow ADMIN title.
//  Pure module (no @minecraft imports) so it can be unit tested in Node.
// =============================================================================
import { CONFIG } from "./config.js";
import { tierBadge, nameTagFor, BOLD_RANK } from "./tiers.js";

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

/**
 * Badge shown in chat / kill feed / boards. `adminShown` = the player has the
 * ADMIN title EQUIPPED (V2.4.1: admins can take it off; permissions are not
 * affected). Default (old callers): every admin name shows it.
 */
export function displayBadge(name, tier, phase = 0, adminShown = isAdminName(name)) {
  return adminShown && isAdminName(name) ? `${adminBadge(phase)} ${tierBadge(tier)}` : tierBadge(tier);
}

/**
 * Same, from a profile: ADMIN only if equipped (cos.title === "admin") by a
 * real admin. Never adds a cosmetic title - names stay short.
 * @param {{name:string, cos?:{title?:string}}} p
 */
export function profileBadge(p, tier, phase = 0) {
  return displayBadge(p?.name, tier, phase, p?.cos?.title === "admin");
}

/**
 * Overhead name tag (V2.4.1). Roles, tiers and cosmetic titles are separate
 * and never repeated:
 *   ADMIN equipped:   "[ADMIN] [LT4] MADHUP"          (animated rainbow)
 *   cosmetic title:   "[LT4] Steve" + "\n" + "Sparring Partner"
 *   nothing:          "[LT4] Steve"
 *   unranked:         "Unranked Steve"
 * @param {string} name
 * @param {{id:string, color:string, rank:number}} tier
 * @param {number} [phase]
 * @param {{admin?:boolean, title?:string}} [opts] admin = ADMIN equipped; title = coloured cosmetic title text
 */
export function overheadTag(name, tier, phase = 0, opts = {}) {
  const admin = !!opts.admin && isAdminName(name);
  const ranked = !!tier && tier.rank >= 1;
  const tierPart = ranked ? `${tier.color}${tier.rank >= BOLD_RANK ? "§l" : ""}[${tier.id}]§r` : "§7Unranked§r";
  const head = admin ? `§8[${rainbow("ADMIN", phase)}§8]§r ${tierPart} ${rainbow(name, phase + 3)}` : `${tierPart} §f${name}`;
  return opts.title && !admin ? `${head}\n${opts.title}` : head;
}
