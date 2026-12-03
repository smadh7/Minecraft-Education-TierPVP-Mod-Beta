// =============================================================================
//  V2.4 cosmetics catalogue: titles + Victory Flashes (pure, unit tested).
//  V2.7: + trails and celebrations (profile.fx), 17 new titles.
//  Unlocks live in profile.cos = {title, flash, titles[], flashes[]}.
//  All names / effects are ORIGINAL; the questline themes are inspired by
//  popular anime archetypes but use no copyrighted scenes, dialogue, models
//  or likenesses.
// =============================================================================
import { CONFIG } from "./config.js";
import { TIERS, tierForElo, isPlaced } from "./tiers.js";
import { tsaTitleHeld } from "./tsalogic.js";
import { isAdminName } from "./titles.js";
import { holdsRole, liveRoles } from "./roleslogic.js";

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
 * @property {"admin"|"dev"|"tsa"} [role]  only players with that role can use it
 * @property {boolean} [earned] V2.7: never copied from an import - only earned in
 *   this world (quests / achievements re-derive it from validated data)
 */
/** @type {Record<string, TitleDef>} */
export const TITLES = {
  admin: { id: "admin", name: "ADMIN", color: "§c§l", how: "Server administrators only", cat: "role", role: "admin" },
  // V2.8: exclusive DEV title - only while the player has the DEV role.
  dev: { id: "dev", name: "DEV", color: "§b§l", how: "Developers only (given by an admin)", cat: "role", role: "dev" },
  // V2.9.1: the developer role's exclusive title (same DEV role - existing developers keep everything).
  // V2.13: TEMP SUBSTITUTE ADMIN (limited recovery role; only the bound player id).
  tsa: { id: "tsa", name: "TEMP SUBSTITUTE ADMIN", color: "§6§l", how: "Only the TEMP SUBSTITUTE ADMIN (set by the ADMIN)", cat: "role", role: "tsa" },
  creative_mind: { id: "creative_mind", name: "CREATIVE MIND", color: "§d§l", how: "Developers only (DEV role, given by an admin)", cat: "role", role: "dev" },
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
  // ---- V2.7 (all "earned": never copied from an import) ----
  hot_streak: { id: "hot_streak", name: "Hot Streak", color: "§6", how: "Quest: Streak Starter", cat: "quest", earned: true },
  versatile: { id: "versatile", name: "Versatile", color: "§a", how: "Quest: Kit Explorer", cat: "quest", earned: true },
  pioneer: { id: "pioneer", name: "Pioneer", color: "§b", how: "Quest: New Blood", cat: "quest", earned: true },
  sharpshooter: { id: "sharpshooter", name: "Sharpshooter", color: "§e", how: "Quest: Sharpshooter", cat: "quest", earned: true },
  flawless: { id: "flawless", name: "Flawless", color: "§f§l", how: "Quest: Flawless Victory", cat: "quest", earned: true },
  rampage: { id: "rampage", name: "Rampage", color: "§c", how: "Quest: Rampage", cat: "quest", earned: true },
  comeback: { id: "comeback", name: "Comeback Kid", color: "§d", how: "Quest: Comeback", cat: "quest", earned: true },
  free_runner: { id: "free_runner", name: "Free Runner", color: "§a", how: "Quest: Free Runner", cat: "quest", earned: true },
  sky_walker: { id: "sky_walker", name: "Sky Walker", color: "§b§l", how: "Quest: Sky Walker", cat: "quest", earned: true },
  boss_hunter: { id: "boss_hunter", name: "Boss Hunter", color: "§4", how: "Quest: Boss Hunter", cat: "quest", earned: true },
  arena_legend: { id: "arena_legend", name: "Legend of the Arena", color: "§6§l", how: "Legendary quest: Legend of the Arena", cat: "quest", earned: true },
  warlord: { id: "warlord", name: "Warlord", color: "§4§l", how: "Achievement: a 20 killstreak (legit FFA kills)", cat: "achievement", earned: true },
  godlike: { id: "godlike", name: "Godlike", color: "§e§l", how: "Achievement: a 30 killstreak (legit FFA kills)", cat: "achievement", earned: true },
  kit_master: { id: "kit_master", name: "Kit Master", color: "§3", how: `Achievement: ${CONFIG.v27.titles.kitMasterGames}+ rated games in ${CONFIG.v27.titles.kitMasterKits} different kits`, cat: "achievement", earned: true },
  streak_hunter: { id: "streak_hunter", name: "Streak Hunter", color: "§6", how: `Achievement: ${CONFIG.v27.titles.streakHunterMilestones} killstreak milestones`, cat: "achievement", earned: true },
  giant_slayer: { id: "giant_slayer", name: "Giant Slayer", color: "§2§l", how: "REDACTED", cat: "secret", earned: true },
  arsenal: { id: "arsenal", name: "Full Arsenal", color: "§9", how: "REDACTED", cat: "secret", earned: true },
  // ---- V2.8 (earned in this world only) ----
  brainrot: { id: "brainrot", name: "BRAINROT", color: "§d§l", how: "Watch every picture at the Brainrot corner of the lobby", cat: "achievement", earned: true },
  vow_keeper: { id: "vow_keeper", name: "Vow Keeper", color: "§6", how: "Keep one Binding Vow of the KING OF VOWS", cat: "quest", earned: true },
  bound_by_vows: { id: "bound_by_vows", name: "BOUND BY VOWS", color: "§6§l", how: "Keep all three Binding Vows of the KING OF VOWS", cat: "quest", earned: true },
  raining_elo: { id: "raining_elo", name: "RAINING ELO", color: "§a§l", how: "Catch the most Elo drops in an ELO RAIN event", cat: "achievement", earned: true },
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
  // V2.7: from profile.feats (validated legit FFA killstreaks) and per-kit games.
  { title: "warlord", test: (p) => featNum(p, "best") >= 20 },
  { title: "godlike", test: (p) => featNum(p, "best") >= 30 },
  { title: "streak_hunter", test: (p) => milestoneTotal(p) >= CONFIG.v27.titles.streakHunterMilestones },
  { title: "kit_master", test: (p) => kitsPlayed(p, CONFIG.v27.titles.kitMasterGames) >= CONFIG.v27.titles.kitMasterKits },
  // secret
  { title: "giant_slayer", test: (p) => featNum(p, "slain") >= 1 },
  { title: "arsenal", test: (p) => Array.isArray(p?.feats?.kits) && V27_KITS.every((k) => p.feats.kits.includes(k)) },
];

/** V2.7 kits (kits.js V27_KIT_IDS; listed here so this file stays import-light). */
export const V27_KITS = ["assassin", "paladin", "berserker", "tidecaller", "ranger"];
const featNum = (p, k) => (Number.isInteger(p?.feats?.[k]) && p.feats[k] > 0 ? p.feats[k] : 0);
function milestoneTotal(p) {
  const ms = p?.feats?.ms;
  if (!ms || typeof ms !== "object") return 0;
  return Object.values(ms).reduce((a, v) => a + (Number.isInteger(v) && v > 0 ? v : 0), 0);
}
/** Kits with at least `games` rated games. */
function kitsPlayed(p, games) {
  const kits = p?.kits;
  if (!kits || typeof kits !== "object") return 0;
  return Object.values(kits).filter((k) => Number.isInteger(k?.g) && k.g >= games).length;
}

/** V2.5 lobby annex secrets (see annexmap.js ANNEX_EGGS). */
export const SECRET_EGG_IDS = ["vault", "nest", "library"];

/**
 * V2.4.1 cosmetic companions (shown in the lobby / AFK garden only).
 * @typedef {{id:string, name:string, desc:string, how:string}} CompanionDef
 */
/** V2.8: + entity / variant (tpvp:pet variants, see tools/gen-pets.mjs - all original art). */
/** @type {Record<string, CompanionDef & {entity?:string, variant?:number}>} */
export const COMPANIONS = {
  toji_worm: { id: "toji_worm", name: "TOJI WORM", desc: "A loyal little cave worm that follows you around the lobby.", how: "Finish the questline THE ONE WHO LEFT IT ALL BEHIND" },
  cleaver: { id: "cleaver", name: "NANAMI'S CLEAVER", desc: "A blunt, cloth-wrapped cleaver floating at your side. Overtime is not an option.", how: "Finish the questline CLOCKED OUT", entity: "tpvp:pet", variant: 0 },
  sahur: { id: "sahur", name: "TUNG TUNG TUNG SAHUR", desc: "A little wooden log critter that drums along wherever you go.", how: "Brainrot corner: earn the BRAINROT title, then knock on the log statue three times", entity: "tpvp:pet", variant: 1 },
  cosmic_orb: { id: "cosmic_orb", name: "COSMIC SHARD", desc: "A splinter of a collapsed star, still orbiting.", how: "Complete a Cosmic Transformation (survive the full 20 s)", entity: "tpvp:pet", variant: 4 },
  vow_spirit: { id: "vow_spirit", name: "VOW SPIRIT", desc: "A small spirit bound to you by a golden vow chain.", how: "Keep all three Binding Vows of the KING OF VOWS", entity: "tpvp:pet", variant: 5 },
};
/**
 * V2.8 TEMPORARY companions (never stored, never unlocked): the paired duo of
 * the Trump vs Netanyahu lobby corner. Given for a few minutes, lobby only.
 */
export const TEMP_COMPANIONS = {
  leader_a: { id: "leader_a", name: "§6TRUMP", entity: "tpvp:pet", variant: 2 },
  leader_b: { id: "leader_b", name: "§9NETANYAHU", entity: "tpvp:pet", variant: 3 },
};
export const COMPANION_IDS = Object.keys(COMPANIONS);

/**
 * @typedef {object} FlashDef
 * @property {string} id
 * @property {string} name
 * @property {string} desc
 * @property {number} ticks   cinematic length (the killer is protected this long)
 * @property {boolean} [free] unlocked for everybody
 * @property {string} [tier]  V2.12: unlocked by reaching this tier (grantTierFlashes)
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
  train_choke: { id: "train_choke", name: "TRAIN CHOKE", desc: "Grabbed by the throat, held against a passing express - then thrown.", ticks: 112, how: "Quest EXPRESS LINE (Warpath, hard)" },
  // V2.12: an original parody of the "I send you to Jesus" slipper meme (no
  // copyrighted footage, audio or likeness; generic robed figure, 2D art).
  jesus: { id: "jesus", name: "JESUS", desc: "Impact, impact... the SLIPPER. You wake up to a flying robed figure. Fade to black.", ticks: 100, tier: "LT2", how: "Reach tier LT2 (or higher)" },
  // V2.12 (quest CAPED AURA): the winner lands on their head, cape swishing, pure aura.
  cape_aura: { id: "cape_aura", name: "CAPE AURA", desc: "You land on their head. The cape swishes. Arms crossed. Pure aura.", ticks: 90, how: "Quest CAPED AURA (Wanderer)" },
  button: { id: "button", name: "OOH A BUTTON", desc: "A red button appears. It must be pressed. Confetti.", ticks: 84, how: "REDACTED" },
};
export const FLASH_IDS = Object.keys(FLASHES);

/** V2.12 capes (worn in the lobby / AFK garden only; cape.js). */
export const CAPES = Object.freeze({ piccolo: { id: "piccolo", name: "CAPE", how: "Quest CAPED AURA (stand next to Piccolo in the AFK garden)" } });

/** Does the profile own a cape? (profile.cos.capes is only created when one is granted.) */
export function hasCape(p, id = "piccolo") {
  return Array.isArray(p?.cos?.capes) && p.cos.capes.includes(id);
}

/**
 * V2.7 trails: one small particle behind a moving player, LOBBY + AFK garden
 * only (never in a fight: no visual noise, no tracking advantage).
 * @typedef {{id:string, name:string, desc:string, particle:string, how:string, free?:boolean}} TrailDef
 */
/** @type {Record<string, TrailDef>} */
export const TRAILS = {
  petals: { id: "petals", name: "Petal Trail", desc: "Cherry petals drift behind you.", particle: "minecraft:cherry_leaves_particle", free: true, how: "Free for everyone" },
  melody: { id: "melody", name: "Melody Trail", desc: "Little music notes follow your steps.", particle: "minecraft:note_particle", how: "Quest: Free Runner" },
  spark: { id: "spark", name: "Spark Trail", desc: "Crackling sparks at your heels.", particle: "minecraft:electric_spark_particle", how: "Quest: Sharpshooter" },
  splash: { id: "splash", name: "Splash Trail", desc: "Raindrop splashes wherever you walk.", particle: "minecraft:rain_splash_particle", how: "Quest: Splashdown" },
  ember: { id: "ember", name: "Ember Trail", desc: "A flicker of flame behind you.", particle: "minecraft:basic_flame_particle", how: "Quest: Rampage" },
  soul: { id: "soul", name: "Soul Trail", desc: "Pale souls rise from your footsteps.", particle: "minecraft:soul_particle", how: "Legendary quest: Legend of the Arena" },
};
export const TRAIL_IDS = Object.keys(TRAILS);

/**
 * V2.7 celebrations: a short particle burst + sound around the WINNER of a
 * duel and on big killstreak milestones (10+). Capped particle count; no
 * effect on anybody else.
 * @typedef {{id:string, name:string, desc:string, particle:string, sound:string, how:string, free?:boolean}} CelebrationDef
 */
/** @type {Record<string, CelebrationDef>} */
export const CELEBRATIONS = {
  confetti: { id: "confetti", name: "Confetti", desc: "A pop of totem confetti.", particle: "minecraft:totem_particle", sound: "firework.twinkle", how: "Quest: Warm Up" },
  thunder: { id: "thunder", name: "Thunderclap", desc: "Sparks and a rumble of thunder.", particle: "minecraft:electric_spark_particle", sound: "item.trident.thunder", how: "Quest: Comeback" },
  tidal: { id: "tidal", name: "Tidal Burst", desc: "A fountain of bubbles.", particle: "minecraft:bubble_column_up_particle", sound: "random.splash", how: "Quest: Flawless Victory" },
  firestorm: { id: "firestorm", name: "Firestorm", desc: "A ring of flame flares up.", particle: "minecraft:basic_flame_particle", sound: "firework.blast", how: "Quest: Rampage" },
  starfall: { id: "starfall", name: "Starfall", desc: "Stars rain down around you.", particle: "minecraft:endrod", sound: "beacon.power", how: "Legendary quest: Legend of the Arena" },
};
export const CELEBRATION_IDS = Object.keys(CELEBRATIONS);

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * V2.7 profile.fx = {trail, trails[], celebration, celebrations[]} (created
 * on demand; absent = nothing unlocked yet). Separate from `cos` so V2.4-V2.6
 * data and exports compare unchanged.
 */
export function fxOf(p) {
  if (!isObj(p.fx)) p.fx = { trail: "", trails: [], celebration: "", celebrations: [] };
  const f = p.fx;
  if (typeof f.trail !== "string") f.trail = "";
  if (typeof f.celebration !== "string") f.celebration = "";
  if (!Array.isArray(f.trails)) f.trails = [];
  if (!Array.isArray(f.celebrations)) f.celebrations = [];
  return f;
}

export function hasTrail(p, id) {
  const t = TRAILS[id];
  return !!t && (!!t.free || (isObj(p?.fx) && Array.isArray(p.fx.trails) && p.fx.trails.includes(id)));
}
export function hasCelebration(p, id) {
  const c = CELEBRATIONS[id];
  return !!c && (!!c.free || (isObj(p?.fx) && Array.isArray(p.fx.celebrations) && p.fx.celebrations.includes(id)));
}
/** Equipped trail (undefined = none / not held). Read-only: never creates p.fx. */
export function equippedTrail(p) {
  const id = isObj(p?.fx) ? p.fx.trail : "";
  return id && hasTrail(p, id) ? TRAILS[id] : undefined;
}
export function equippedCelebration(p) {
  const id = isObj(p?.fx) ? p.fx.celebration : "";
  return id && hasCelebration(p, id) ? CELEBRATIONS[id] : undefined;
}
/** Equip a trail ("" = none). @returns {boolean} */
export function equipTrail(p, id) {
  if (id && !hasTrail(p, id)) return false;
  fxOf(p).trail = id || "";
  return true;
}
export function equipCelebration(p, id) {
  if (id && !hasCelebration(p, id)) return false;
  fxOf(p).celebration = id || "";
  return true;
}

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
  if (t.role) return roleTitleHeld(t.role, p?.name, p?.id);
  if (t.dynamic) return dyn[t.dynamic] === p.id;
  return cosOf(p).titles.includes(id);
}

/** Is the ADMIN role title equipped (and the player really an admin)? */
export function adminTitleShown(p) {
  return !!p && cosOf(p).title === "admin" && isAdminName(p.name);
}

/** V2.8: may this player name use the role title `role` right now? */
export function roleTitleHeld(role, name, id = undefined) {
  if (role === "admin") return isAdminName(name);
  if (role === "tsa") return tsaTitleHeld(name, id); // V2.13: name AND the bound player id
  return holdsRole(liveRoles(), CONFIG, role, name);
}

/**
 * The equipped title shown as a TEXT title (never ADMIN, which is the rainbow
 * badge; V2.8: DEV is shown as text). undefined = none / not held.
 */
export function cosmeticTitle(p, dyn = {}) {
  const t = shownTitle(p, dyn);
  return t && t.role !== "admin" ? t : undefined;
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
 * @param {{titles?:string[], flashes?:string[], companions?:string[], trails?:string[], celebrations?:string[], capes?:string[]}} reward
 * @returns {{titles:string[], flashes:string[], companions:string[], trails?:string[], celebrations?:string[], capes?:string[]}} what was NEW
 */
export function grantUnlocks(p, reward) {
  const c = cosOf(p);
  /** @type {{titles:string[], flashes:string[], companions:string[], trails?:string[], celebrations?:string[], capes?:string[]}} */
  const out = { titles: [], flashes: [], companions: [] };
  // V2.7 trails / celebrations (profile.fx is only created when one is granted;
  // the result only carries these keys when something NEW was unlocked, so
  // every older result keeps its exact V2.4 shape).
  for (const id of reward.trails ?? []) {
    if (!TRAILS[id] || TRAILS[id].free || (isObj(p.fx) && p.fx.trails?.includes(id))) continue;
    fxOf(p).trails.push(id);
    (out.trails ??= []).push(id);
  }
  for (const id of reward.celebrations ?? []) {
    if (!CELEBRATIONS[id] || CELEBRATIONS[id].free || (isObj(p.fx) && p.fx.celebrations?.includes(id))) continue;
    fxOf(p).celebrations.push(id);
    (out.celebrations ??= []).push(id);
  }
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
  // V2.12 capes (profile.cos.capes only appears once one is granted)
  for (const id of reward.capes ?? []) {
    if (!CAPES[id] || hasCape(p, id)) continue;
    if (!Array.isArray(c.capes)) c.capes = [];
    c.capes.push(id);
    (out.capes ??= []).push(id);
  }
  return out;
}

/**
 * V2.12 tier flashes (FLASHES[id].tier): unlocked once the player is placed
 * and their best rating (current Elo or peak) reaches that tier - so players
 * already at LT2+ get JESUS retroactively on their next join / kill / the
 * minute check. Never removed again (a later Elo drop keeps it).
 * @returns {string[]} newly unlocked flash ids
 */
export function grantTierFlashes(p) {
  if (!p || !isPlaced(p)) return [];
  const best = Math.max(Number(p.elo) || 0, Number(p.peak) || 0);
  const rank = tierForElo(best).rank ?? 0;
  const want = Object.values(FLASHES).filter((f) => f.tier && rank >= (TIERS.find((t) => t.id === f.tier)?.rank ?? Infinity) && !cosOf(p).flashes.includes(f.id)).map((f) => f.id);
  return want.length ? grantUnlocks(p, { flashes: want }).flashes : [];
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
