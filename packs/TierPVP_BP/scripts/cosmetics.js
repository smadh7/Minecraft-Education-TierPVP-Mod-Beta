// =============================================================================
//  V2.4 cosmetics catalogue: titles + Victory Flashes (pure, unit tested).
//  Unlocks live in profile.cos = {title, flash, titles[], flashes[]}.
//  All names / effects are ORIGINAL; the questline themes are inspired by
//  popular anime archetypes but use no copyrighted scenes, dialogue, models
//  or likenesses.
// =============================================================================
import { CONFIG } from "./config.js";
import { isAdminName } from "./titles.js";

/**
 * V2.4.1: three separate things, never mixed up:
 *   - ROLE titles (ADMIN): only for real admins (CONFIG.admin.names). Equipping
 *     or unequipping it never changes permissions - those come from the name
 *     check in admin.js / commands.js, not from this title.
 *   - LIVE titles (#1/#2/#3): held only while you hold that Elo spot.
 *   - PERMANENT titles (quests, achievements, FORMER GOD): unlocked once,
 *     kept forever.
 * One title is equipped at a time (cos.title).
 * @typedef {object} TitleDef
 * @property {string} id
 * @property {string} name     plain text
 * @property {string} color    § colour code
 * @property {string} how      how to get it (shown when locked)
 * @property {"role"|"live"|"achievement"|"quest"|"secret"} cat
 * @property {"elo1"|"elo2"|"elo3"} [dynamic]  held only while the player holds that position
 * @property {"admin"} [role]  only players with that role can use it
 */
/** @type {Record<string, TitleDef>} */
export const TITLES = {
  admin: { id: "admin", name: "ADMIN", color: "§c§l", how: "Server administrators only", cat: "role", role: "admin" },
  rookie: { id: "rookie", name: "Rookie", color: "§a", how: "Quest: First Blood", cat: "quest" },
  duelist: { id: "duelist", name: "Duelist", color: "§b", how: "Quest: Duelist", cat: "quest" },
  sparring: { id: "sparring", name: "Sparring Partner", color: "§d", how: "Quest: Sparring Partner", cat: "quest" },
  hired_killer: { id: "hired_killer", name: "Hired Killer", color: "§4", how: "Questline: THE ONE WHO LEFT IT ALL BEHIND", cat: "quest" },
  overtime: { id: "overtime", name: "Overtime", color: "§e", how: "Questline: CLOCKED OUT", cat: "quest" },
  button_man: { id: "button_man", name: "BUTTON MAN", color: "§c", how: "REDACTED", cat: "secret" },
  centurion: { id: "centurion", name: "Centurion", color: "§6", how: "Achievement: 100 kills", cat: "achievement" },
  gladiator: { id: "gladiator", name: "Gladiator", color: "§6", how: "Achievement: 25 duel wins", cat: "achievement" },
  unstoppable: { id: "unstoppable", name: "Unstoppable", color: "§5", how: "Achievement: a 10 kill streak", cat: "achievement" },
  veteran: { id: "veteran", name: "Veteran", color: "§b", how: `Achievement: ${CONFIG.v241.titles.veteranHours} hours of total playtime`, cat: "achievement" },
  clutch_master: { id: "clutch_master", name: "Clutch Master", color: "§3", how: `Achievement: ${CONFIG.clutch.titleSuccesses} rated Water Clutch landings`, cat: "achievement" },
  explorer: { id: "explorer", name: "Explorer", color: "§2", how: "REDACTED", cat: "secret" },
  former_god: { id: "former_god", name: "FORMER GOD", color: "§5§l", how: "Reach the Top 3 of the Elo leaderboard once - kept forever", cat: "achievement" },
  // Live titles: nobody keeps them after losing the position.
  champion: { id: "champion", name: "#1 Champion", color: "§6§l", how: "Be #1 on the Elo leaderboard (live)", cat: "live", dynamic: "elo1" },
  contender: { id: "contender", name: "#2 Contender", color: "§f§l", how: "Be #2 on the Elo leaderboard (live)", cat: "live", dynamic: "elo2" },
  challenger: { id: "challenger", name: "#3 Challenger", color: "§c§l", how: "Be #3 on the Elo leaderboard (live)", cat: "live", dynamic: "elo3" },
};
export const TITLE_IDS = Object.keys(TITLES);
/** Titles that can be stored as unlocked (not live, not role titles). */
export const UNLOCKABLE_TITLE_IDS = TITLE_IDS.filter((id) => !TITLES[id].dynamic && !TITLES[id].role);

/** Titles earned from stats (granted once, kept forever). ctx.playtime = seconds. */
export const ACHIEVEMENTS = [
  { title: "centurion", test: (p) => (p?.kills ?? 0) >= 100 },
  { title: "gladiator", test: (p) => (p?.wins ?? 0) >= 25 },
  { title: "unstoppable", test: (p) => (p?.bestStreak ?? 0) >= 10 },
  { title: "veteran", test: (_p, ctx = {}) => (ctx.playtime ?? 0) >= CONFIG.v241.titles.veteranHours * 3600 },
  // V2.5: rated Water Clutch landings (training never counts) / all annex secrets found.
  { title: "clutch_master", test: (p) => (p?.clutch?.wins ?? 0) >= CONFIG.clutch.titleSuccesses },
  { title: "explorer", test: (p) => Array.isArray(p?.secret?.eggs) && SECRET_EGG_IDS.every((e) => p.secret.eggs.includes(e)) },
];

/** V2.5 lobby annex secrets (see annexmap.js ANNEX_EGGS). */
export const SECRET_EGG_IDS = ["vault", "nest", "library"];

/**
 * V2.4.1 cosmetic companions (shown in the lobby / AFK garden only).
 * @typedef {{id:string, name:string, desc:string, how:string}} CompanionDef
 */
/** @type {Record<string, CompanionDef>} */
export const COMPANIONS = {
  toji_worm: { id: "toji_worm", name: "TOJI WORM", desc: "A loyal little cave worm that follows you around the lobby.", how: "Finish the questline THE ONE WHO LEFT IT ALL BEHIND" },
};
export const COMPANION_IDS = Object.keys(COMPANIONS);

/**
 * @typedef {object} FlashDef
 * @property {string} id
 * @property {string} name
 * @property {string} desc
 * @property {number} ticks   cinematic length (the killer is protected this long)
 * @property {boolean} [free] unlocked for everybody
 * @property {string} how
 */
/** @type {Record<string, FlashDef>} */
export const FLASHES = {
  spark: { id: "spark", name: "Final Spark", desc: "A crackling ring and a sky-high spark.", ticks: 54, free: true, how: "Free for everyone" },
  blitz: { id: "blitz", name: "Afterimage Blitz", desc: "Six afterimages strike from every side in a blink.", ticks: 70, how: "THE ONE WHO LEFT IT ALL BEHIND - quest 1" },
  clash: { id: "clash", name: "Severing Clash", desc: "A lone blade meets a towering aura - and cuts through it.", ticks: 72, how: "THE ONE WHO LEFT IT ALL BEHIND - quest 2" },
  domain: { id: "domain", name: "Domain Breaker", desc: "A dark dome closes in... and shatters from the inside.", ticks: 80, how: "THE ONE WHO LEFT IT ALL BEHIND - quest 3" },
  ratio: { id: "ratio", name: "RATIO TECHNIQUE", desc: "The target flees, the pursuit is instant, a 7:3 mark - critical.", ticks: 72, how: "CLOCKED OUT - quest 1" },
  collapse: { id: "collapse", name: "COLLAPSE", desc: "One heavy blow and the ground itself gives way.", ticks: 68, how: "CLOCKED OUT - quest 2" },
  four_black: { id: "four_black", name: "FOUR BLACK FLASHES", desc: "Four perfectly timed impacts, each one darker.", ticks: 88, how: "CLOCKED OUT - quest 3 (hardest)" },
  button: { id: "button", name: "OOH A BUTTON", desc: "A red button appears. It must be pressed. Confetti.", ticks: 84, how: "REDACTED" },
};
export const FLASH_IDS = Object.keys(FLASHES);

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** profile.cos, created / repaired on demand. */
export function cosOf(p) {
  if (!isObj(p.cos)) p.cos = { title: "", flash: "", titles: [], flashes: [], companion: "", companions: [] };
  const c = p.cos;
  if (!Array.isArray(c.titles)) c.titles = [];
  if (!Array.isArray(c.flashes)) c.flashes = [];
  if (!Array.isArray(c.companions)) c.companions = [];
  if (typeof c.companion !== "string") c.companion = "";
  if (typeof c.title !== "string") c.title = "";
  if (typeof c.flash !== "string") c.flash = "";
  return c;
}

/**
 * Live title holders, e.g. {elo1: "id", elo2: "id", elo3: "id"}.
 * @typedef {Partial<Record<"elo1"|"elo2"|"elo3", string>>} DynHolders
 */

/** Does the player hold this title right now? */
export function hasTitle(p, id, dyn = {}) {
  const t = TITLES[id];
  if (!t) return false;
  if (t.role === "admin") return isAdminName(p?.name);
  if (t.dynamic) return dyn[t.dynamic] === p.id;
  return cosOf(p).titles.includes(id);
}

/** Is the ADMIN role title equipped (and the player really an admin)? */
export function adminTitleShown(p) {
  return !!p && cosOf(p).title === "admin" && isAdminName(p.name);
}

/** The equipped COSMETIC title (never ADMIN; undefined = none / not held). */
export function cosmeticTitle(p, dyn = {}) {
  const t = shownTitle(p, dyn);
  return t && !t.role ? t : undefined;
}

export function hasCompanion(p, id) {
  return !!COMPANIONS[id] && cosOf(p).companions.includes(id);
}

/** The equipped companion (undefined = none). */
export function equippedCompanion(p) {
  const id = cosOf(p).companion;
  return id && hasCompanion(p, id) ? COMPANIONS[id] : undefined;
}

/** Equip a companion ("" = none). @returns {boolean} */
export function equipCompanion(p, id) {
  if (id && !hasCompanion(p, id)) return false;
  cosOf(p).companion = id || "";
  return true;
}

export function hasFlash(p, id) {
  const f = FLASHES[id];
  if (!f) return false;
  return !!f.free || cosOf(p).flashes.includes(id);
}

/** The title to show for a player (undefined = none / no longer held). */
export function shownTitle(p, dyn = {}) {
  const id = cosOf(p).title;
  return id && hasTitle(p, id, dyn) ? TITLES[id] : undefined;
}

/** "§4Hired Killer" or "" (cosmetic titles only - ADMIN is shown as a badge). */
export function titleTag(p, dyn = {}) {
  const t = cosmeticTitle(p, dyn);
  return t ? `${t.color}${t.name}§r` : "";
}

/** The equipped Victory Flash (undefined = none). */
export function equippedFlash(p) {
  const id = cosOf(p).flash;
  return id && hasFlash(p, id) ? FLASHES[id] : undefined;
}

/** Equip a title ("" = none). Only titles the player holds. @returns {boolean} */
export function equipTitle(p, id, dyn = {}) {
  if (id && !hasTitle(p, id, dyn)) return false;
  cosOf(p).title = id || "";
  return true;
}

/** Equip a flash ("" = none). @returns {boolean} */
export function equipFlash(p, id) {
  if (id && !hasFlash(p, id)) return false;
  cosOf(p).flash = id || "";
  return true;
}

/**
 * Add unlocks (idempotent: something already unlocked is never added twice).
 * Live and role titles can never be granted.
 * @param {{titles?:string[], flashes?:string[], companions?:string[]}} reward
 * @returns {{titles:string[], flashes:string[], companions:string[]}} what was NEW
 */
export function grantUnlocks(p, reward) {
  const c = cosOf(p);
  const out = { titles: [], flashes: [], companions: [] };
  for (const id of reward.companions ?? []) {
    if (!COMPANIONS[id] || c.companions.includes(id)) continue;
    c.companions.push(id);
    out.companions.push(id);
  }
  for (const t of reward.titles ?? []) {
    if (!TITLES[t] || TITLES[t].dynamic || TITLES[t].role || c.titles.includes(t)) continue;
    c.titles.push(t);
    out.titles.push(t);
  }
  for (const f of reward.flashes ?? []) {
    if (!FLASHES[f] || FLASHES[f].free || c.flashes.includes(f)) continue;
    c.flashes.push(f);
    out.flashes.push(f);
  }
  return out;
}

/** Achievement titles the player qualifies for and doesn't have yet (granted). */
export function grantAchievements(p, ctx = {}) {
  const want = ACHIEVEMENTS.filter((a) => a.test(p, ctx)).map((a) => a.title);
  return grantUnlocks(p, { titles: want }).titles;
}

// -----------------------------------------------------------------------------
//  Dynamic titles
// -----------------------------------------------------------------------------
/**
 * The Elo order used by the leaderboard (data.js topByElo) with a final,
 * deterministic tie-break so equal players always get the same order:
 * Elo, then kills, then the player id. Only players who played.
 */
export function eloOrder(profiles) {
  return profiles.filter((p) => p && (p.games > 0 || p.kills > 0)).sort((a, b) => b.elo - a.elo || b.kills - a.kills || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Who holds each live title right now (#1/#2/#3, leaderboard order).
 * V2.4.1: the old "Veteran = most playtime" live title is gone (it read like
 * a podium title); Veteran is now a permanent playtime achievement.
 * @param {any[]} profiles
 * @returns {DynHolders}
 */
export function computeDynamic(profiles, _playtime = {}) {
  /** @type {DynHolders} */
  const out = {};
  const order = eloOrder(profiles);
  if (order[0]) out.elo1 = order[0].id;
  if (order[1]) out.elo2 = order[1].id;
  if (order[2]) out.elo3 = order[2].id;
  return out;
}

/**
 * FORMER GOD rule: a current Top 3 holder earns it (kept forever) only when
 * the board is big enough and they finished placement + played enough.
 * @param {any} p
 * @param {number} boardSize players on the Elo leaderboard
 */
export function formerGodQualifies(p, boardSize, cfg = CONFIG.v241.titles.formerGod) {
  return !!p && p.placed !== false && (p.games ?? 0) >= cfg.minGames && boardSize >= cfg.minBoard;
}

/** Grant FORMER GOD to the current #1-#3 who qualify. @returns {string[]} ids granted now */
export function grantFormerGod(profiles, dyn) {
  const board = eloOrder(profiles).length;
  const out = [];
  for (const k of /** @type {const} */ (["elo1", "elo2", "elo3"])) {
    const p = profiles.find((x) => x && x.id === dyn[k]);
    if (!p || !formerGodQualifies(p, board)) continue;
    if (grantUnlocks(p, { titles: ["former_god"] }).titles.length) out.push(p.id);
  }
  return out;
}

/** Ids of the dynamic titles a player holds. */
export function dynamicTitlesOf(id, dyn = {}) {
  return TITLE_IDS.filter((t) => TITLES[t].dynamic && dyn[TITLES[t].dynamic] === id);
}
