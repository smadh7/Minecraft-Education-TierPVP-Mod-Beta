// =============================================================================
//  V2.9.1 CHAOS - pure rules (no @minecraft imports, unit tested in Node).
//
//  CHAOS is no longer "a random modifier every few seconds". It is ONE event
//  that runs EVERY other event of the registry, coordinated by a dedicated
//  orchestrator (chaos.js): the real event implementations run as CHILD
//  events in timed phases. Events that can share an arena run together in
//  the same phase; events that conflict never overlap:
//
//    - inventory owners (OG NETHERITE lends a kit, COSMIC swaps one player's
//      kit) each get a phase of their own, so two snapshots never nest;
//    - team events (RED VS BLUE, WAR) never overlap each other;
//    - one name-tag line per player: the events that put a line under the
//      name (teams, MURDERER, SNIPER, BOUNTY, HUSS, COSMIC) never share a
//      phase with each other;
//    - SNIPER and COSMIC both own projectile hits: separate phases;
//    - RED LIGHT GREEN LIGHT turns PvP off, so it runs alone;
//    - FLOOR IS LAVA never meets a NUKE bunker (lava would flood it), WARDEN
//      BOBBY or the zombie horde (the mobs would burn and die in it);
//    - NUKE and ELO NUKE build a bunker each: separate phases.
//
//  Kills: exactly one event rule rates a kill (mergeKill), so scales never
//  stack (no duplicate Elo). Rewards: every child pays its own reward once
//  (its own `rewarded` flags). ELO RAIN inside CHAOS pays 5 Elo in total.
//  FLOOR IS LAVA inside CHAOS rises to half the normal height, holds 3 s and
//  drains again (the normal event is unchanged). CHAOS never contains CHAOS.
// =============================================================================

/** Elo the ELO RAIN phase pays in total inside CHAOS (user rule: 5 Elo, not the admin pool). */
export const CHAOS_RAIN_POOL = 5;
/** Ticks between two phases (titles + a breather). */
export const CHAOS_GAP_TICKS = 60;
/** Cap for phases that keep their natural length (nukes, cosmic). */
export const CHAOS_NATURAL_CAP_SECONDS = 75;

/**
 * The phases. `seconds` 0 = the event keeps its own natural length (a nuke
 * must reach its impact, the Cosmic player their transformation), capped at
 * CHAOS_NATURAL_CAP_SECONDS. Any other value ends every child of the phase
 * at that time (with reason "time": rewards are paid as usual).
 * @type {{id:string, name:string, color:string, kinds:string[], seconds:number, line:string}[]}
 */
export const CHAOS_PHASES = [
  { id: "barrage", name: "OPENING BARRAGE", color: "§c", kinds: ["murderer", "american", "elo_rain"], seconds: 30, line: "a Murderer, Eagle Dashes and 5 Elo raining down" },
  { id: "clash", name: "TEAM CLASH", color: "§9", kinds: ["red_blue", "warden"], seconds: 35, line: "Red vs Blue - and both teams race for BOBBY" },
  { id: "manhunt", name: "MANHUNT", color: "§a", kinds: ["bounty", "zombies"], seconds: 30, line: "hold the bounty while the dead rise" },
  { id: "warzone", name: "WARZONE", color: "§4", kinds: ["war"], seconds: 45, line: "two armies, two Generals" },
  { id: "inferno", name: "INFERNO", color: "§6", kinds: ["lava", "huss"], seconds: 22, line: "the lava rises half way - and the hot potato is lit" },
  { id: "sharpshooter", name: "SHARPSHOOTER", color: "§c", kinds: ["sniper"], seconds: 30, line: "one bow, one shot" },
  { id: "fallout", name: "FALLOUT", color: "§4", kinds: ["nuke"], seconds: 0, line: "get into the bunker" },
  { id: "freeze", name: "FREEZE", color: "§a", kinds: ["rlgl"], seconds: 30, line: "red light, green light - PvP off" },
  { id: "throwback", name: "THROWBACK", color: "§5", kinds: ["og_netherite"], seconds: 30, line: "everyone gets the original NethOP kit (no Elo)" },
  { id: "ascension", name: "ASCENSION", color: "§d", kinds: ["cosmic"], seconds: 0, line: "someone ascends - survive" },
  { id: "finale", name: "FINALE", color: "§5", kinds: ["elo_nuke"], seconds: 0, line: "the ELO NUKE - bunker or lose Elo" },
];

/** Kinds that need a second player to make sense (skipped, with a message, when alone). */
export const NEEDS_TWO = ["huss", "red_blue", "war", "bounty", "murderer", "sniper", "cosmic"];

/** Every kind CHAOS runs, in order (each exactly once). */
export function chaosKinds(phases = CHAOS_PHASES) {
  return phases.flatMap((p) => p.kinds);
}

/**
 * The plan for one arena: every phase, with kinds the map opts out of
 * (MapDef.noEvents, e.g. FLOOR IS LAVA on Ocean Island) listed as skipped -
 * never silently dropped. A phase whose kinds are all skipped is skipped.
 * @param {string[]|undefined} noEvents
 */
export function chaosPlan(noEvents, phases = CHAOS_PHASES) {
  const no = new Set(noEvents ?? []);
  return phases.map((p) => ({ ...p, kinds: p.kinds.filter((k) => k !== "chaos" && !no.has(k)), skipped: p.kinds.filter((k) => no.has(k)) }));
}

/** Upper bound of the whole CHAOS run in ticks (watchdog sanity). */
export function planTicks(plan) {
  let t = 0;
  for (const p of plan) t += Math.round((p.seconds || CHAOS_NATURAL_CAP_SECONDS) * 20) + CHAOS_GAP_TICKS;
  return t + CHAOS_GAP_TICKS;
}

/** End tick for a child started at `start` in a phase (clamped phases end together). */
export function phaseEnd(start, seconds) {
  return start + Math.round((seconds || CHAOS_NATURAL_CAP_SECONDS) * 20);
}

/**
 * Exactly ONE event rule rates a kill. Eliminations by an event (its death
 * flag) come first, then the rules that take Elo out of play, then the
 * special players' scales. The other children's results are ignored -
 * scales never multiply / stack. Refill / stats switches are OR-ed (a kill
 * during OG NETHERITE never counts in normal stats, whatever else runs).
 * @param {{kind:string, r:any}[]} results  one per live child
 * @returns {{r:any, kind:string|undefined}}
 */
export function mergeKill(results) {
  const order = ["elo_nuke", "nuke", "rlgl", "huss", "og_netherite", "cosmic", "zombies", "murderer", "sniper", "american"];
  const defined = results.filter((x) => x.r);
  if (!defined.length) return { r: undefined, kind: undefined };
  const rank = (x) => {
    const i = order.indexOf(x.kind);
    return i < 0 ? 99 : i;
  };
  const primary = [...defined].sort((a, b) => rank(a) - rank(b))[0];
  const r = { ...primary.r };
  if (defined.some((x) => x.r.noStats)) r.noStats = true;
  if (defined.some((x) => x.r.noRefill)) r.noRefill = true;
  return { r, kind: primary.kind };
}

/** FLOOR IS LAVA inside CHAOS: peak = half the normal height (rounded up). */
export function chaosLavaPeak(maxLayers) {
  return Math.max(1, Math.ceil(maxLayers / 2));
}

/**
 * Lava level `elapsed` ticks after the start of the CHAOS lava: rises one
 * layer per `rise` ticks to `peak`, holds `hold` ticks (3 s), then drains
 * one layer per `fall` ticks back to 0. `done` once fully drained.
 * @param {number} elapsed
 * @param {{peak:number, rise:number, hold:number, fall:number}} c
 */
export function chaosLavaLevel(elapsed, c) {
  if (elapsed < 0) return { level: 0, done: false, phase: "wait" };
  const top = (c.peak - 1) * c.rise;
  if (elapsed < top) return { level: Math.min(c.peak, 1 + Math.floor(elapsed / c.rise)), done: false, phase: "rise" };
  if (elapsed < top + c.hold) return { level: c.peak, done: false, phase: "hold" };
  const down = Math.floor((elapsed - top - c.hold) / c.fall) + 1;
  const level = Math.max(0, c.peak - down);
  return { level, done: level === 0, phase: level === 0 ? "done" : "fall" };
}

/** Total ticks of the CHAOS lava cycle. */
export function chaosLavaTicks(c) {
  return (c.peak - 1) * c.rise + c.hold + c.peak * c.fall;
}

/** Default CHAOS lava timing (1 layer / 2 s up, 3 s hold, 1 layer / s down). */
export const CHAOS_LAVA = { rise: 40, hold: 60, fall: 20 };

/** Kinds that set a name-tag line (at most one per phase). */
export const TAG_LINE_KINDS = ["red_blue", "war", "murderer", "sniper", "bounty", "huss", "cosmic"];
/** Kinds that replace inventories with a snapshot / loan (alone in a phase). */
export const INVENTORY_KINDS = ["og_netherite", "cosmic"];
/** Pairs that must never share a phase. */
export const CONFLICTS = [
  ["lava", "nuke"],
  ["lava", "elo_nuke"],
  ["lava", "warden"],
  ["lava", "zombies"],
  ["nuke", "elo_nuke"],
  ["red_blue", "war"],
  ["sniper", "cosmic"],
  ["rlgl", "*"],
  ["og_netherite", "*"],
  ["cosmic", "*"],
];

/** Problems with a phase list (empty = valid). Used by the tests and the orchestrator self-check. */
/** V2.12: standalone events that are never a CHAOS phase (DEATH NOTE: its fixed-loss Elo rule must not merge with other rules). */
export const CHAOS_EXCLUDED = Object.freeze(["death_note"]);

export function planProblems(phases, allKinds) {
  const out = [];
  const seen = new Map();
  for (const p of phases) {
    for (const k of p.kinds) seen.set(k, (seen.get(k) ?? 0) + 1);
    if (p.kinds.filter((k) => TAG_LINE_KINDS.includes(k)).length > 1) out.push(`${p.id}: two name-tag events`);
    for (const [a, b] of CONFLICTS) {
      if (!p.kinds.includes(a)) continue;
      if (b === "*" ? p.kinds.length > 1 : p.kinds.includes(b)) out.push(`${p.id}: ${a} + ${b}`);
    }
  }
  for (const k of allKinds) {
    if (k === "chaos" || CHAOS_EXCLUDED.includes(k)) continue;
    const n = seen.get(k) ?? 0;
    if (n !== 1) out.push(`${k}: ${n}x`);
  }
  if (seen.has("chaos")) out.push("CHAOS inside CHAOS");
  return out;
}
