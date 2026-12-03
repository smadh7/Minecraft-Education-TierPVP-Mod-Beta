// =============================================================================
//  V2.4 quests (pure logic, unit tested in Node - no @minecraft imports).
//  profile.quests = {active, prog:{questId:{objKey:n}}, done:[], claimed:[], started:{}}
//   * one active quest at a time (secret quests track themselves),
//   * progress is stored per quest and kept when a quest is cancelled,
//   * rewards are granted exactly once (`claimed`), even if a quest's
//     objectives are reached again / the code runs twice.
//  Quest themes are original; names only hint at archetypes.
// =============================================================================
import { grantUnlocks } from "./cosmetics.js";

/**
 * @typedef {object} Objective
 * @property {string} key
 * @property {"kill"|"duelWin"|"practiceWin"|"lifeKills"|"chain"|"buttons"|"streak"|"kitVariety"|"flawlessWin"|"clutch"|"parkour"|"piccolo"} type
 * @property {number} n
 * @property {string} desc
 * @property {string} [mode]          kill: only in this mode ("ffa" | "duel")
 * @property {number} [minHealth]     kill: killer health fraction at least this (0..1)
 * @property {RegExp} [weapon]        kill: held item must match
 * @property {number} [within]        kill: only kills within this many ticks of the previous kill in the same life
 * @property {number} [window]        chain: max ticks between kills of the chain
 * @property {number} [maxHealth]     V2.7 kill: killer health fraction at most this (0..1)
 * @property {string[]} [kits]        V2.7 kill: only with one of these kits
 * @property {boolean} [boss]         V2.7 practiceWin: only the Netherite Boss
 * @property {string} [route]         V2.7 parkour: only this route id ("e" | "m" | "h")
 *
 * @typedef {object} QuestDef
 * @property {string} id
 * @property {string} name
 * @property {string} [line]      questline id
 * @property {string} desc
 * @property {boolean} [secret]   hidden ("REDACTED") until completed; tracks itself
 * @property {boolean} [auto]     V2.12: visible, but tracks itself (no need to start it)
 * @property {string[]} [requires]
 * @property {"easy"|"medium"|"hard"|"legendary"} [diff] V2.7 difficulty
 * @property {Objective[]} objectives
 * @property {number} [elo] V2.13: Elo reward override (default: QUEST_ELO)
 * @property {"daily"|"weekly"} [repeat] V2.13: repeatable (Elo once per cycle; no quest uses it yet)
 * @property {{titles?:string[], flashes?:string[], companions?:string[], trails?:string[], celebrations?:string[], capes?:string[]}} rewards
 */

/** V2.7 difficulty labels (menus / tracker). */
export const DIFFICULTY = {
  easy: { id: "easy", name: "Easy", color: "§a" },
  medium: { id: "medium", name: "Medium", color: "§e" },
  hard: { id: "hard", name: "Hard", color: "§c" },
  legendary: { id: "legendary", name: "Legendary", color: "§6§l" },
};

export const LINES = {
  starter: { id: "starter", name: "First Steps", color: "§a" },
  toji: { id: "toji", name: "THE ONE WHO LEFT IT ALL BEHIND", color: "§4", blurb: "Speed and precision. No wasted motion." },
  nanami: { id: "nanami", name: "CLOCKED OUT", color: "§e", blurb: "Do the job right, on time, then go home." },
  secret: { id: "secret", name: "REDACTED", color: "§8" },
  // V2.7
  warpath: { id: "warpath", name: "WARPATH", color: "§c", blurb: "Combat: streaks, comebacks and clean kills." },
  mastery: { id: "mastery", name: "MASTERY", color: "§b", blurb: "Skill: every kit, every range, no damage taken." },
  wanderer: { id: "wanderer", name: "WANDERER", color: "§2", blurb: "Exploration: the annex, the towers and the routes." },
  legends: { id: "legends", name: "LEGENDS", color: "§6", blurb: "Special: new kits, the boss and the hardest feat of all." },
};

/** V2.7: the kits added in V2.7 (kills with them count for New Blood). */
const V27_KITS = ["assassin", "paladin", "berserker", "tidecaller", "ranger"];

const S = 20; // ticks per second

/** @type {QuestDef[]} */
export const QUESTS = [
  // ---- starters ----
  { id: "first_blood", name: "First Blood", line: "starter", desc: "Land your first legit kill.", objectives: [{ key: "k", type: "kill", n: 1, desc: "Legit kills" }], rewards: { titles: ["rookie"] } },
  { id: "duelist", name: "Duelist", line: "starter", desc: "Win ranked or challenge duels by finishing the fight.", objectives: [{ key: "w", type: "duelWin", n: 3, desc: "Duels won by kill" }], rewards: { titles: ["duelist"] } },
  { id: "sparring", name: "Sparring Partner", line: "starter", desc: "Beat the practice AI.", objectives: [{ key: "w", type: "practiceWin", n: 5, desc: "Practice rounds won" }], rewards: { titles: ["sparring"] } },
  // ---- THE ONE WHO LEFT IT ALL BEHIND (speed + precision) ----
  {
    id: "toji_1",
    name: "Shed the Weight",
    line: "toji",
    desc: "Strike twice before they can react: a kill within 8 seconds of your previous kill (same life).",
    objectives: [{ key: "q", type: "kill", n: 3, within: 8 * S, desc: "Kills within 8s of the last" }],
    rewards: { flashes: ["blitz"] },
  },
  {
    id: "toji_2",
    name: "No Wasted Motion",
    line: "toji",
    requires: ["toji_1"],
    desc: "Precision over brawling: win FFA fights while keeping more than half your health.",
    objectives: [{ key: "c", type: "kill", n: 8, mode: "ffa", minHealth: 0.5, desc: "FFA kills above 50% health" }],
    rewards: { flashes: ["clash"] },
  },
  {
    id: "toji_3",
    name: "The Contract",
    line: "toji",
    requires: ["toji_2"],
    desc: "Finish the job: a 5-kill life in FFA and 3 duels won by kill.",
    objectives: [
      { key: "l", type: "lifeKills", n: 5, mode: "ffa", desc: "Kills in one FFA life" },
      { key: "d", type: "duelWin", n: 3, desc: "Duels won by kill" },
    ],
    rewards: { titles: ["hired_killer"], flashes: ["domain"], companions: ["toji_worm"] },
  },
  // ---- CLOCKED OUT (methodical, then overtime) ----
  { id: "nanami_1", name: "Clock In", line: "nanami", desc: "A steady day's work: legit kills in any mode.", objectives: [{ key: "k", type: "kill", n: 15, desc: "Legit kills" }], rewards: { flashes: ["ratio"] } },
  {
    id: "nanami_2",
    name: "Structural Weak Point",
    line: "nanami",
    requires: ["nanami_1"],
    desc: "Find the weak point: kills while holding an axe or a mace.",
    objectives: [{ key: "w", type: "kill", n: 6, weapon: /_axe$|:mace$/, desc: "Axe / mace kills" }],
    rewards: { flashes: ["collapse"] },
  },
  {
    id: "nanami_3",
    name: "Overtime",
    line: "nanami",
    requires: ["nanami_2"],
    desc: "The hardest shift: four kills in one life, each within 15 seconds of the last, and a 7-kill FFA life.",
    objectives: [
      { key: "c", type: "chain", n: 4, window: 15 * S, desc: "Kill chain (15s between kills)" },
      { key: "l", type: "lifeKills", n: 7, mode: "ffa", desc: "Kills in one FFA life" },
    ],
    rewards: { titles: ["overtime"], flashes: ["four_black"], companions: ["cleaver"] }, // V2.8: + the cleaver (given to everyone who already finished it on their next join)
  },
  // ---- V2.7: WARPATH (combat) ----
  // V2.8: unlocks the TRAIN CHOKE Victory Flash.
  {
    id: "express_line",
    name: "Express Line",
    line: "warpath",
    diff: "hard",
    desc: "Unstoppable: 10 duels won by finishing the fight, and a kill using either the Mace kit or the Axe kit.",
    // V2.11: the 8-killstreak objective was replaced by one legit (rated,
    // non-farmed) kill with the Mace OR Axe kit, FFA or Duels. New key "x" so
    // old streak progress can never count as it; completions are kept.
    objectives: [
      { key: "d", type: "duelWin", n: 10, desc: "Duels won" },
      { key: "x", type: "kill", n: 1, kits: ["mace", "axe"], desc: "Get a kill using either the Mace kit or Axe kit" },
    ],
    rewards: { flashes: ["train_choke"] },
  },
  { id: "warm_up", name: "Warm Up", line: "warpath", diff: "easy", desc: "Three legit kills in Free For All.", objectives: [{ key: "k", type: "kill", n: 3, mode: "ffa", desc: "Legit FFA kills" }], rewards: { celebrations: ["confetti"] } },
  { id: "streak_starter", name: "Streak Starter", line: "warpath", diff: "easy", desc: "Reach a 3 killstreak: three legit FFA kills without dying.", objectives: [{ key: "s", type: "streak", n: 3, desc: "Best killstreak" }], rewards: { titles: ["hot_streak"] } },
  {
    id: "comeback",
    name: "Comeback",
    line: "warpath",
    diff: "hard",
    requires: ["streak_starter"],
    desc: "Win when it looks lost: legit kills while you are at a quarter of your health or less.",
    objectives: [{ key: "k", type: "kill", n: 3, maxHealth: 0.25, desc: "Kills at 25% health or less" }],
    rewards: { titles: ["comeback"], celebrations: ["thunder"] },
  },
  {
    id: "rampage",
    name: "Rampage",
    line: "warpath",
    diff: "hard",
    requires: ["streak_starter"],
    desc: "Reach a 10 killstreak in Free For All.",
    objectives: [{ key: "s", type: "streak", n: 10, desc: "Best killstreak" }],
    rewards: { titles: ["rampage"], trails: ["ember"], celebrations: ["firestorm"] },
  },
  // ---- V2.7: MASTERY (skill) ----
  { id: "kit_explorer", name: "Kit Explorer", line: "mastery", diff: "medium", desc: "Legit kills with five different kits.", objectives: [{ key: "v", type: "kitVariety", n: 5, desc: "Kits with a legit kill" }], rewards: { titles: ["versatile"] } },
  {
    id: "sharpshooter",
    name: "Sharpshooter",
    line: "mastery",
    diff: "medium",
    desc: "Legit kills while holding a bow, crossbow or trident.",
    objectives: [{ key: "r", type: "kill", n: 5, weapon: /:(bow|crossbow|trident)$/, desc: "Ranged-weapon kills" }],
    rewards: { titles: ["sharpshooter"], trails: ["spark"] },
  },
  {
    id: "flawless",
    name: "Flawless Victory",
    line: "mastery",
    diff: "hard",
    requires: ["kit_explorer"],
    desc: "Win duels by finishing the fight (kill, knock-off or boxing hits) without taking a single point of damage.",
    objectives: [{ key: "f", type: "flawlessWin", n: 2, desc: "Flawless duel wins" }],
    rewards: { titles: ["flawless"], celebrations: ["tidal"] },
  },
  // ---- V2.7: WANDERER (exploration) ----
  // V2.12: tracks itself - just climb the little mountain in the AFK garden.
  { id: "caped_aura", name: "CAPED AURA", line: "wanderer", diff: "easy", auto: true, desc: "Go AFK (/afk), climb the little mountain and stand next to the aura-farming Piccolo statue.", objectives: [{ key: "p", type: "piccolo", n: 1, desc: "Stood next to Piccolo" }], rewards: { capes: ["piccolo"], flashes: ["cape_aura"] } },
  { id: "free_runner", name: "Free Runner", line: "wanderer", diff: "easy", desc: "Finish any parkour route in the lobby annex (every jump, no shortcuts).", objectives: [{ key: "p", type: "parkour", n: 1, desc: "Parkour routes finished" }], rewards: { titles: ["free_runner"], trails: ["melody"] } },
  { id: "splashdown", name: "Splashdown", line: "wanderer", diff: "medium", desc: "Land rated Water Clutch drops (training never counts).", objectives: [{ key: "c", type: "clutch", n: 3, desc: "Rated clutch landings" }], rewards: { trails: ["splash"] } },
  {
    id: "sky_walker",
    name: "Sky Walker",
    line: "wanderer",
    diff: "hard",
    requires: ["free_runner"],
    desc: "Finish the Hard parkour route.",
    objectives: [{ key: "h", type: "parkour", n: 1, route: "h", desc: "Hard route finished" }],
    rewards: { titles: ["sky_walker"] },
  },
  // ---- V2.7: LEGENDS (special) ----
  { id: "new_blood", name: "New Blood", line: "legends", diff: "easy", desc: "Legit kills with the V2.7 kits: Assassin, Paladin, Berserker, Tidecaller or Ranger.", objectives: [{ key: "k", type: "kill", n: 3, kits: V27_KITS, desc: "Kills with a V2.7 kit" }], rewards: { titles: ["pioneer"] } },
  { id: "boss_hunter", name: "Boss Hunter", line: "legends", diff: "medium", desc: "Defeat the Netherite Boss in Practice (any difficulty).", objectives: [{ key: "b", type: "practiceWin", n: 3, boss: true, desc: "Netherite Boss defeated" }], rewards: { titles: ["boss_hunter"] } },
  {
    id: "arena_legend",
    name: "Legend of the Arena",
    line: "legends",
    diff: "legendary",
    requires: ["rampage", "flawless"],
    desc: "The hardest feat: a 15 killstreak, 10 duels won by kill and legit kills with 8 different kits.",
    objectives: [
      { key: "s", type: "streak", n: 15, desc: "Best killstreak" },
      { key: "d", type: "duelWin", n: 10, desc: "Duels won by kill" },
      { key: "v", type: "kitVariety", n: 8, desc: "Kits with a legit kill" },
    ],
    rewards: { titles: ["arena_legend"], trails: ["soul"], celebrations: ["starfall"] },
  },
  // ---- secret ----
  { id: "button_lover", name: "BUTTON LOVER", line: "secret", secret: true, desc: "Find and press the red, green and blue buttons hidden around the lobby.", objectives: [{ key: "b", type: "buttons", n: 3, desc: "Buttons pressed" }], rewards: { titles: ["button_man"], flashes: ["button"] } },
];

export const QUEST_IDS = QUESTS.map((q) => q.id);

// -----------------------------------------------------------------------------
//  V2.13 quest Elo rewards.
//  Sized against real PvP: an even FFA kill is worth about 11 Elo (K 32 x 0.7),
//  an even duel win about 19. A quest never pays more than about half of the
//  Elo that the PvP it requires already gives, and every reward is ONE-TIME
//  (all current quests are one-time quests). All 25 quests together: 286 Elo.
//  Comeback (3 kills) and Flawless (2 duel wins) are hard but short: 15, not 20.
//  Non-combat quests (practice, parkour, AFK, buttons, Water Clutch) pay the
//  least, because they need no rated play.
// -----------------------------------------------------------------------------
export const QUEST_ELO = Object.freeze({
  first_blood: 5, duelist: 5, sparring: 3,
  toji_1: 10, toji_2: 15, toji_3: 25,
  nanami_1: 10, nanami_2: 15, nanami_3: 25,
  express_line: 20, warm_up: 5, streak_starter: 5, comeback: 15, rampage: 20,
  kit_explorer: 10, sharpshooter: 10, flawless: 15,
  caped_aura: 2, free_runner: 3, splashdown: 5, sky_walker: 10,
  new_blood: 5, boss_hunter: 5, arena_legend: 40,
  button_lover: 3,
});
/** Hard cap for one quest's reward (an even FFA kill is ~11; arena_legend = 40). */
export const QUEST_ELO_MAX = 40;
/** Rating ceiling (same as eloedit.ELO_MAX). */
const ELO_CEIL = 5000;

/** Elo reward of a quest (0 = none). */
export function questElo(def) {
  const v = !def ? undefined : typeof def.elo === "number" ? def.elo : QUEST_ELO[def.id];
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? Math.min(v, QUEST_ELO_MAX) : 0;
}

/**
 * Ledger key of one reward: the quest id for one-time quests; a repeatable
 * quest (def.repeat, none exist yet) pays once per cycle: "id@cycle".
 */
export function rewardKey(def, cycle = "") {
  return def.repeat && cycle ? `${def.id}@${cycle}` : def.id;
}

/** quests.elo = paid {key: amount}; quests.eloDue = earned, waiting for placement {key: amount}. Only created when used. */
function ledgers(q) {
  if (!isObj(q.elo)) q.elo = {};
  if (!isObj(q.eloDue)) q.eloDue = {};
  return q;
}

/**
 * Record a quest's Elo reward as EARNED (idempotent per ledger key). It is
 * paid by settleQuestElo - in the same profile write, so the reward and its
 * record can never be saved apart.
 * @returns {number} amount newly earned (0 = none / already recorded)
 */
export function creditQuestElo(p, def, cycle = "") {
  const e = questElo(def);
  if (!e) return 0;
  const q = ledgers(questsOf(p));
  const k = rewardKey(def, cycle);
  if (q.elo[k] !== undefined || q.eloDue[k] !== undefined) return 0;
  q.eloDue[k] = e;
  return e;
}

/**
 * Pay earned rewards into the overall Elo. During placement (Elo frozen)
 * they wait and are paid once the player is placed. A key that was already
 * paid is dropped, never paid twice.
 * @returns {{total:number, before:number, after:number, keys:string[]}}
 */
export function settleQuestElo(p, placed) {
  const before = typeof p.elo === "number" && Number.isFinite(p.elo) ? p.elo : 0;
  const out = { total: 0, before, after: before, keys: [] };
  const q = questsOf(p);
  if (!isObj(q.eloDue) || !Object.keys(q.eloDue).length) return out;
  ledgers(q);
  for (const [k, v] of Object.entries(q.eloDue)) {
    if (q.elo[k] !== undefined || !(typeof v === "number" && Number.isInteger(v) && v > 0 && v <= QUEST_ELO_MAX)) {
      delete q.eloDue[k]; // already paid / damaged: never paid (again)
      continue;
    }
    if (!placed) continue;
    q.elo[k] = v;
    delete q.eloDue[k];
    out.total += v;
    out.keys.push(k);
  }
  if (out.total) {
    p.elo = Math.min(ELO_CEIL, Math.max(0, Math.round(before + out.total)));
    if (typeof p.peak !== "number" || p.peak < p.elo) p.peak = p.elo;
    out.after = p.elo;
  }
  return out;
}

/** Elo state of one quest for menus: "paid" | "due" (waiting for placement) | "none" (done before V2.13 / no reward) | "open". */
export function questEloState(p, def) {
  const q = questsOf(p);
  if (!questElo(def)) return "none";
  if (isObj(q.elo) && q.elo[def.id] !== undefined) return "paid";
  if (isObj(q.eloDue) && q.eloDue[def.id] !== undefined) return "due";
  return q.done.includes(def.id) ? "none" : "open";
}

/** "+10 Elo" label for menus ("" = no Elo reward). */
export function questEloLabel(def) {
  const e = questElo(def);
  return e ? `+${e} Elo` : "";
}
export const questById = (id) => QUESTS.find((q) => q.id === id);

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** profile.quests, created / repaired on demand. */
export function questsOf(p) {
  if (!isObj(p.quests)) p.quests = { active: "", prog: {}, done: [], claimed: [], started: {} };
  const q = p.quests;
  if (typeof q.active !== "string") q.active = "";
  if (!isObj(q.prog)) q.prog = {};
  if (!Array.isArray(q.done)) q.done = [];
  if (!Array.isArray(q.claimed)) q.claimed = [];
  if (!isObj(q.started)) q.started = {};
  return q;
}

export function isDone(p, id) {
  return questsOf(p).done.includes(id);
}

/** "done" | "active" | "available" | "locked" | "hidden" | "auto" (V2.12: tracks itself, never started) */
export function questStatus(p, def) {
  const q = questsOf(p);
  if (q.done.includes(def.id)) return "done";
  if (def.secret) return "hidden";
  if (def.auto) return "auto";
  if (q.active === def.id) return "active";
  if ((def.requires ?? []).every((r) => q.done.includes(r))) return "available";
  return "locked";
}

export function progressOf(p, id, key) {
  const v = questsOf(p).prog[id]?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** Fraction 0..1 of a whole quest (all objectives, capped). */
export function questFraction(p, def) {
  if (isDone(p, def.id)) return 1;
  let have = 0;
  let need = 0;
  for (const o of def.objectives) {
    need += o.n;
    have += Math.min(o.n, progressOf(p, def.id, o.key));
  }
  return need ? have / need : 0;
}

/**
 * Start a quest. @returns {{ok:boolean, error?:string}}
 */
export function startQuest(p, id, tick = 0) {
  const def = questById(id);
  if (!def || def.secret) return { ok: false, error: "Unknown quest." };
  const st = questStatus(p, def);
  if (st === "done") return { ok: false, error: "You already completed that quest." };
  if (st === "auto") return { ok: false, error: "That quest tracks itself - no need to start it." }; // V2.12: never replaces the active quest
  if (st === "locked") return { ok: false, error: `Locked: finish ${def.requires?.map((r) => questById(r)?.name ?? r).join(", ")} first.` };
  const q = questsOf(p);
  q.active = id;
  if (q.started[id] === undefined) q.started[id] = tick;
  return { ok: true };
}

/** Stop tracking the active quest (its progress is kept). */
export function cancelQuest(p) {
  const q = questsOf(p);
  const was = q.active;
  q.active = "";
  return was;
}

/** Longest run of kills (in order) where each is within `window` ticks of the previous. */
export function chainLength(killTicks, window) {
  let best = 0;
  let run = 0;
  let prev;
  for (const t of killTicks ?? []) {
    run = prev !== undefined && t - prev <= window ? run + 1 : 1;
    prev = t;
    if (run > best) best = run;
  }
  return best;
}

/**
 * @typedef {object} QuestEvent
 * @property {"kill"|"duelWin"|"practiceWin"|"buttons"|"streak"|"clutch"|"parkour"|"piccolo"} type
 * @property {string} [mode]
 * @property {number} [health]      killer health fraction 0..1
 * @property {string} [weapon]      held item type id
 * @property {number} [sinceLast]   ticks since the previous kill in this life (undefined = first)
 * @property {number} [lifeKills]   kills in this life including this one
 * @property {number[]} [killTicks] this life's kill ticks (including this one)
 * @property {number} [buttons]     distinct secret buttons pressed
 * @property {string} [kitId]       V2.7 kill: the killer's kit
 * @property {number} [n]           V2.7 streak: the live killstreak
 * @property {number} [kits]        V2.7 kill: distinct kits with a legit kill (incl. this one)
 * @property {boolean} [flawless]   V2.7 duelWin: the winner took no damage
 * @property {boolean} [boss]       V2.7 practiceWin: the opponent was the Netherite Boss
 * @property {string} [route]       V2.7 parkour: route id
 */

/** How much one event advances one objective: {add} or {max}. */
export function objectiveDelta(o, ev) {
  switch (o.type) {
    case "kill":
      if (ev.type !== "kill") return undefined;
      if (o.mode && ev.mode !== o.mode) return undefined;
      if (o.minHealth !== undefined && !((ev.health ?? 0) > o.minHealth)) return undefined;
      if (o.weapon && !o.weapon.test(ev.weapon ?? "")) return undefined;
      if (o.within !== undefined && !(ev.sinceLast !== undefined && ev.sinceLast <= o.within)) return undefined;
      if (o.maxHealth !== undefined && !(typeof ev.health === "number" && ev.health > 0 && ev.health <= o.maxHealth)) return undefined;
      if (o.kits && !o.kits.includes(ev.kitId ?? "")) return undefined;
      return { add: 1 };
    case "lifeKills":
      if (ev.type !== "kill" || (o.mode && ev.mode !== o.mode)) return undefined;
      return { max: ev.lifeKills ?? 0 };
    case "chain":
      if (ev.type !== "kill" || (o.mode && ev.mode !== o.mode)) return undefined;
      return { max: chainLength(ev.killTicks, o.window ?? 0) };
    case "duelWin":
      return ev.type === "duelWin" ? { add: 1 } : undefined;
    case "practiceWin":
      if (ev.type !== "practiceWin" || (o.boss && !ev.boss)) return undefined;
      return { add: 1 };
    // V2.7
    case "streak":
      return ev.type === "streak" && Number.isInteger(ev.n) ? { max: ev.n } : undefined;
    case "kitVariety":
      return ev.type === "kill" && Number.isInteger(ev.kits) ? { max: ev.kits } : undefined;
    case "flawlessWin":
      return ev.type === "duelWin" && ev.flawless === true ? { add: 1 } : undefined;
    case "clutch":
      return ev.type === "clutch" ? { add: 1 } : undefined;
    case "parkour":
      if (ev.type !== "parkour" || (o.route && ev.route !== o.route)) return undefined;
      return { add: 1 };
    case "buttons":
      return ev.type === "buttons" ? { max: ev.buttons ?? 0 } : undefined;
    // V2.12
    case "piccolo":
      return ev.type === "piccolo" ? { max: 1 } : undefined;
  }
  return undefined;
}

/**
 * Feed one event to a player's quests: the active quest, plus secret quests.
 * Completes quests and grants rewards (once). Pure: mutates only `p`.
 * @param {any} p profile
 * @param {QuestEvent} ev
 * @returns {{changed:boolean, completed:QuestDef[], unlocked:{titles:string[], flashes:string[], companions:string[]}, elo?:{id:string, e:number}[]}}
 */
export function applyQuestEvent(p, ev) {
  const q = questsOf(p);
  /** @type {{changed:boolean, completed:QuestDef[], unlocked:{titles:string[], flashes:string[], companions:string[]}, elo?:{id:string, e:number}[]}} */
  const res = { changed: false, completed: [], unlocked: { titles: [], flashes: [], companions: [] } };
  const targets = QUESTS.filter((d) => !q.done.includes(d.id) && (d.secret || d.auto ? true : q.active === d.id));
  for (const def of targets) {
    const prog = (q.prog[def.id] = isObj(q.prog[def.id]) ? q.prog[def.id] : {});
    for (const o of def.objectives) {
      const d = objectiveDelta(o, ev);
      if (!d) continue;
      const cur = typeof prog[o.key] === "number" ? prog[o.key] : 0;
      const next = Math.min(o.n, d.add !== undefined ? cur + d.add : Math.max(cur, d.max ?? 0));
      if (next !== cur) {
        prog[o.key] = next;
        res.changed = true;
      }
    }
    if (def.objectives.every((o) => (prog[o.key] ?? 0) >= o.n)) {
      const r = completeQuest(p, def);
      res.changed = true;
      res.completed.push(def);
      const due = questsOf(p).eloDue?.[def.id];
      if (due) (res.elo ??= []).push({ id: def.id, e: due }); // V2.13 (key only present when earned)
      res.unlocked.titles.push(...r.titles);
      res.unlocked.flashes.push(...r.flashes);
      res.unlocked.companions.push(...r.companions);
      addExtras(res.unlocked, r);
    }
  }
  return res;
}

/** Mark done + grant rewards exactly once. */
export function completeQuest(p, def) {
  const q = questsOf(p);
  if (!q.done.includes(def.id)) q.done.push(def.id);
  if (q.active === def.id) q.active = "";
  if (q.claimed.includes(def.id)) return { titles: [], flashes: [], companions: [] };
  q.claimed.push(def.id);
  // V2.13: the Elo reward is earned with the FIRST claim only (same write as
  // `claimed`). Quests completed before V2.13 are already claimed: no Elo is
  // handed out retroactively, and repairRewards never pays Elo.
  creditQuestElo(p, def);
  return grantUnlocks(p, def.rewards);
}

/**
 * Safety net (on join / after an import): a quest marked done whose
 * rewards are missing gets them; never grants twice.
 */
export function repairRewards(p) {
  const q = questsOf(p);
  const out = { titles: [], flashes: [], companions: [] };
  for (const id of q.done) {
    const def = questById(id);
    if (!def) continue;
    const r = grantUnlocks(p, def.rewards);
    out.titles.push(...r.titles);
    out.flashes.push(...r.flashes);
    out.companions.push(...r.companions);
    addExtras(out, r);
    if (!q.claimed.includes(id)) q.claimed.push(id);
  }
  return out;
}

/**
 * V2.7: copy NEW trails / celebrations into an aggregated unlock result.
 * The keys only appear when something was unlocked (older results keep
 * their exact V2.4 shape).
 */
function addExtras(out, r) {
  for (const k of ["trails", "celebrations", "capes"]) {
    if (r?.[k]?.length) (out[k] ??= []).push(...r[k]);
  }
}

/** One-line objective text, e.g. "Legit kills 3/15". */
export function objectiveLine(p, def, o) {
  return `${o.desc} ${Math.min(o.n, progressOf(p, def.id, o.key))}/${o.n}`;
}

/** Visible name / description (secret quests stay REDACTED until done). */
export function questName(p, def) {
  return def.secret && !isDone(p, def.id) ? "REDACTED" : def.name;
}
export function questDesc(p, def) {
  return def.secret && !isDone(p, def.id) ? "REDACTED" : def.desc;
}
