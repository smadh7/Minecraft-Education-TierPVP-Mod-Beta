// =============================================================================
//  V2.4 cosmetics catalogue: titles + Victory Flashes (pure, unit tested).
//  Unlocks live in profile.cos = {title, flash, titles[], flashes[]}.
//  All names / effects are ORIGINAL; the questline themes are inspired by
//  popular anime archetypes but use no copyrighted scenes, dialogue, models
//  or likenesses.
// =============================================================================

/**
 * @typedef {object} TitleDef
 * @property {string} id
 * @property {string} name     plain text
 * @property {string} color    § colour code
 * @property {string} how      how to get it (shown when locked)
 * @property {"elo1"|"elo2"|"elo3"|"playtime1"} [dynamic]  held only while the player holds that position
 */
/** @type {Record<string, TitleDef>} */
export const TITLES = {
  rookie: { id: "rookie", name: "Rookie", color: "§a", how: "Quest: First Blood" },
  duelist: { id: "duelist", name: "Duelist", color: "§b", how: "Quest: Duelist" },
  sparring: { id: "sparring", name: "Sparring Partner", color: "§d", how: "Quest: Sparring Partner" },
  hired_killer: { id: "hired_killer", name: "Hired Killer", color: "§4", how: "Questline: THE ONE WHO LEFT IT ALL BEHIND" },
  overtime: { id: "overtime", name: "Overtime", color: "§e", how: "Questline: CLOCKED OUT" },
  button_man: { id: "button_man", name: "BUTTON MAN", color: "§c", how: "REDACTED" },
  centurion: { id: "centurion", name: "Centurion", color: "§6", how: "Achievement: 100 kills" },
  gladiator: { id: "gladiator", name: "Gladiator", color: "§6", how: "Achievement: 25 duel wins" },
  unstoppable: { id: "unstoppable", name: "Unstoppable", color: "§5", how: "Achievement: a 10 kill streak" },
  // Dynamic titles: nobody keeps them after losing the position.
  champion: { id: "champion", name: "#1 Champion", color: "§6§l", how: "Be #1 on the Elo leaderboard", dynamic: "elo1" },
  contender: { id: "contender", name: "#2 Contender", color: "§f§l", how: "Be #2 on the Elo leaderboard", dynamic: "elo2" },
  challenger: { id: "challenger", name: "#3 Challenger", color: "§c§l", how: "Be #3 on the Elo leaderboard", dynamic: "elo3" },
  veteran: { id: "veteran", name: "Veteran", color: "§b§l", how: "Have the most playtime on the server", dynamic: "playtime1" },
};
export const TITLE_IDS = Object.keys(TITLES);

/** Titles earned from stats (granted once, kept forever). */
export const ACHIEVEMENTS = [
  { title: "centurion", test: (p) => (p?.kills ?? 0) >= 100 },
  { title: "gladiator", test: (p) => (p?.wins ?? 0) >= 25 },
  { title: "unstoppable", test: (p) => (p?.bestStreak ?? 0) >= 10 },
];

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
  spark: { id: "spark", name: "Final Spark", desc: "A crackling ring and a sky-high spark.", ticks: 50, free: true, how: "Free for everyone" },
  blitz: { id: "blitz", name: "Afterimage Blitz", desc: "Six afterimages strike from every side in a blink.", ticks: 60, how: "THE ONE WHO LEFT IT ALL BEHIND - quest 1" },
  clash: { id: "clash", name: "Severing Clash", desc: "A lone blade meets a towering aura - and cuts through it.", ticks: 64, how: "THE ONE WHO LEFT IT ALL BEHIND - quest 2" },
  domain: { id: "domain", name: "Domain Breaker", desc: "A dark dome closes in... and shatters from the inside.", ticks: 70, how: "THE ONE WHO LEFT IT ALL BEHIND - quest 3" },
  ratio: { id: "ratio", name: "RATIO TECHNIQUE", desc: "The target flees, the pursuit is instant, a 7:3 mark - critical.", ticks: 64, how: "CLOCKED OUT - quest 1" },
  collapse: { id: "collapse", name: "COLLAPSE", desc: "One heavy blow and the ground itself gives way.", ticks: 60, how: "CLOCKED OUT - quest 2" },
  four_black: { id: "four_black", name: "FOUR BLACK FLASHES", desc: "Four perfectly timed impacts, each one darker.", ticks: 80, how: "CLOCKED OUT - quest 3 (hardest)" },
  button: { id: "button", name: "OOH A BUTTON", desc: "A red button appears. It must be pressed. Confetti.", ticks: 66, how: "REDACTED" },
};
export const FLASH_IDS = Object.keys(FLASHES);

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** profile.cos, created / repaired on demand. */
export function cosOf(p) {
  if (!isObj(p.cos)) p.cos = { title: "", flash: "", titles: [], flashes: [] };
  const c = p.cos;
  if (!Array.isArray(c.titles)) c.titles = [];
  if (!Array.isArray(c.flashes)) c.flashes = [];
  if (typeof c.title !== "string") c.title = "";
  if (typeof c.flash !== "string") c.flash = "";
  return c;
}

/**
 * Dynamic title holders, e.g. {elo1: "id", playtime1: "id"}.
 * @typedef {Partial<Record<"elo1"|"elo2"|"elo3"|"playtime1", string>>} DynHolders
 */

/** Does the player hold this title right now? */
export function hasTitle(p, id, dyn = {}) {
  const t = TITLES[id];
  if (!t) return false;
  if (t.dynamic) return dyn[t.dynamic] === p.id;
  return cosOf(p).titles.includes(id);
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

/** "§4Hired Killer" or "" */
export function titleTag(p, dyn = {}) {
  const t = shownTitle(p, dyn);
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
 * @param {{titles?:string[], flashes?:string[]}} reward
 * @returns {{titles:string[], flashes:string[]}} what was NEW
 */
export function grantUnlocks(p, reward) {
  const c = cosOf(p);
  const out = { titles: [], flashes: [] };
  for (const t of reward.titles ?? []) {
    if (!TITLES[t] || TITLES[t].dynamic || c.titles.includes(t)) continue;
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
export function grantAchievements(p) {
  const want = ACHIEVEMENTS.filter((a) => a.test(p)).map((a) => a.title);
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
 * Who holds each dynamic title right now.
 * @param {any[]} profiles
 * @param {Record<string, number>} playtime id -> seconds
 * @returns {DynHolders}
 */
export function computeDynamic(profiles, playtime = {}) {
  /** @type {DynHolders} */
  const out = {};
  const order = eloOrder(profiles);
  if (order[0]) out.elo1 = order[0].id;
  if (order[1]) out.elo2 = order[1].id;
  if (order[2]) out.elo3 = order[2].id;
  const known = new Set(profiles.map((p) => p?.id));
  const pt = Object.entries(playtime)
    .filter(([id, s]) => known.has(id) && typeof s === "number" && s > 0)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (pt[0]) out.playtime1 = pt[0][0];
  return out;
}

/** Ids of the dynamic titles a player holds. */
export function dynamicTitlesOf(id, dyn = {}) {
  return TITLE_IDS.filter((t) => TITLES[t].dynamic && dyn[TITLES[t].dynamic] === id);
}
