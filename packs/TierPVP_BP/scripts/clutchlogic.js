// =============================================================================
//  V2.5 WATER CLUTCH - pure game logic (no @minecraft imports: unit tested in
//  Node). The runtime (clutch.js) feeds it what the engine reports and does
//  what it says; every rule that decides a result or a rating lives here.
//
//  Rules:
//   * Rated matches: success = +successDelta, fail = -failDelta (floor 0).
//     A separate rating (profile.clutch), never mixed with kit / overall Elo.
//   * A result is decided ONCE per player per match (first verdict wins) and
//     a match pays out ONCE (match.rewarded) - no duplicate rewards.
//   * Placing water is not a success: the player must be down at the pad,
//     in water, and take no fall damage for confirmTicks.
//   * Cancelled matches pay nothing. Leaving before the release is never
//     rated; leaving after it counts as a fail (anti-dodge, configurable).
//   * Training (profile.clutch.train) never touches the rating.
// =============================================================================

/** @typedef {{a:number, s:number, best:number}} ClutchTrain  attempts, successes, highest successful height */
/**
 * @typedef {object} ClutchStats
 * @property {number} rating
 * @property {number} peak
 * @property {number} wins      successful rated landings
 * @property {number} losses    failed rated landings
 * @property {number} streak    current success streak
 * @property {number} bestStreak
 * @property {ClutchTrain} train  training tower record (never rated)
 */

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0 && v <= 10_000_000;
const isRating = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100000;

/** Fresh Water Clutch stats (new object every call). */
export function clutchDefaults(cfg) {
  return { rating: cfg.startRating, peak: cfg.startRating, wins: 0, losses: 0, streak: 0, bestStreak: 0, train: { a: 0, s: 0, best: 0 } };
}

/**
 * profile.clutch, created / repaired on demand. Valid values are never
 * changed; a field with a damaged type gets its default.
 * @returns {ClutchStats}
 */
export function clutchOf(p, cfg) {
  if (!isObj(p.clutch)) p.clutch = clutchDefaults(cfg);
  const c = p.clutch;
  if (!isRating(c.rating)) c.rating = cfg.startRating;
  if (!isRating(c.peak)) c.peak = c.rating;
  for (const k of ["wins", "losses", "streak", "bestStreak"]) if (!isCount(c[k])) c[k] = 0;
  if (!isObj(c.train)) c.train = { a: 0, s: 0, best: 0 };
  for (const k of ["a", "s", "best"]) if (!isCount(c.train[k])) c.train[k] = 0;
  return c;
}

export const attemptsOf = (c) => (c ? (c.wins ?? 0) + (c.losses ?? 0) : 0);

/** Success rate in % (0 when nothing was played). */
export function successRate(c) {
  const n = attemptsOf(c);
  return n ? Math.round(((c.wins ?? 0) / n) * 100) : 0;
}

/**
 * Apply ONE rated result to a player's stats (mutates). Training never calls this.
 * @param {ClutchStats} c
 * @param {"success"|"fail"} outcome
 * @returns {{before:number, after:number, delta:number}}
 */
export function applyClutchResult(c, outcome, cfg) {
  const before = c.rating;
  if (outcome === "success") {
    c.rating = before + cfg.successDelta;
    c.wins += 1;
    c.streak += 1;
    c.bestStreak = Math.max(c.bestStreak, c.streak);
    c.peak = Math.max(c.peak, c.rating);
  } else {
    c.rating = Math.max(cfg.floor, before - cfg.failDelta);
    c.losses += 1;
    c.streak = 0;
  }
  return { before, after: c.rating, delta: c.rating - before };
}

/**
 * Training record (never rated).
 * @param {ClutchStats} c
 * @param {boolean} ok
 * @param {number} height
 */
export function applyTrainResult(c, ok, height) {
  c.train.a += 1;
  if (ok) {
    c.train.s += 1;
    c.train.best = Math.max(c.train.best, height);
  }
  return c.train;
}

// -----------------------------------------------------------------------------
//  Queue / matchmaking
// -----------------------------------------------------------------------------
/**
 * Should a match start now, and with whom? Queue entries are oldest first.
 * Starts at once with maxPlayers; with at least minPlayers it waits
 * fillWaitSeconds (from the oldest entry) for more, then starts.
 * @param {{id:string, since:number}[]} queue
 * @param {number} tick
 * @param {number} freeTowers
 * @returns {string[]|undefined} player ids for the new match
 */
export function planMatch(queue, tick, freeTowers, cfg) {
  if (freeTowers <= 0 || queue.length < Math.max(1, cfg.minPlayers)) return undefined;
  if (queue.length >= cfg.maxPlayers) return queue.slice(0, cfg.maxPlayers).map((e) => e.id);
  if (tick - queue[0].since >= cfg.fillWaitSeconds * 20) return queue.map((e) => e.id);
  return undefined;
}

/** Seconds until planMatch would start (undefined = not enough players). */
export function secondsUntilStart(queue, tick, cfg) {
  if (queue.length < Math.max(1, cfg.minPlayers)) return undefined;
  if (queue.length >= cfg.maxPlayers) return 0;
  return Math.max(0, Math.ceil((cfg.fillWaitSeconds * 20 - (tick - queue[0].since)) / 20));
}

// -----------------------------------------------------------------------------
//  Match state machine
// -----------------------------------------------------------------------------
/**
 * @typedef {"success"|"fail"|"void"|"none"} Outcome
 *   success / fail  rated landing result
 *   void            not rated (timeout, glitch, admin / server cancel after the release)
 *   none            left before the release (not rated)
 * @typedef {object} MatchPlayer
 * @property {string} id
 * @property {string} name
 * @property {number} lane
 * @property {boolean} left
 * @property {Outcome} [outcome]
 * @property {string} [why]
 * @property {boolean} paid
 * @property {{before:number, after:number, delta:number}} [change]
 * @typedef {object} Match
 * @property {number} id
 * @property {string} towerId
 * @property {"countdown"|"falling"|"done"|"cancelled"} state
 * @property {number} startTick
 * @property {number} [releaseTick]
 * @property {Record<string, MatchPlayer>} players
 * @property {string[]} order
 * @property {boolean} rewarded
 */

/** @returns {Match} */
export function createMatch(id, towerId, players, tick) {
  /** @type {Record<string, MatchPlayer>} */
  const map = {};
  players.forEach((pl, i) => {
    map[pl.id] = { id: pl.id, name: pl.name, lane: pl.lane ?? i, left: false, outcome: undefined, paid: false };
  });
  return { id, towerId, state: "countdown", startTick: tick, releaseTick: undefined, players: map, order: players.map((p) => p.id), rewarded: false };
}

/** Everybody is released at the same tick (only from the countdown). */
export function releaseMatch(m, tick) {
  if (m.state !== "countdown") return false;
  m.state = "falling";
  m.releaseTick = tick;
  return true;
}

/**
 * Decide one player's result. The FIRST verdict is final: any later one
 * (fall damage reported after the water landing, a duplicate event, a
 * leave after the result) is ignored. Rated verdicts only after the release.
 * @param {Match} m
 * @param {string} id
 * @param {Outcome} outcome
 * @returns {boolean} newly decided
 */
export function setOutcome(m, id, outcome, why = "") {
  const pl = m.players[id];
  if (!pl || pl.outcome !== undefined) return false;
  if (m.state === "done" || m.state === "cancelled") return false;
  if ((outcome === "success" || outcome === "fail") && m.state !== "falling") return false;
  pl.outcome = outcome;
  pl.why = why;
  return true;
}

/**
 * A player stopped being part of the match.
 * @param {Match} m
 * @param {string} id
 * @param {"disconnect"|"spawn"|"death"|"admin"|"external"} reason
 * @returns {Outcome|undefined} the outcome this caused (undefined = already decided)
 */
export function playerLeft(m, id, reason, cfg) {
  const pl = m.players[id];
  if (!pl) return undefined;
  pl.left = true;
  if (pl.outcome !== undefined) return undefined;
  /** @type {Outcome} */
  let out;
  if (m.state === "countdown") out = "none";
  else if (reason === "admin" || reason === "external") out = "void";
  else out = cfg.leaveAfterReleaseIsFail ? "fail" : "void";
  return setOutcome(m, id, out, reason) ? out : undefined;
}

/** Players still in it (not left, no result yet). */
export function pendingPlayers(m) {
  return m.order.map((id) => m.players[id]).filter((p) => p.outcome === undefined);
}

export function allDecided(m) {
  return m.order.every((id) => m.players[id].outcome !== undefined);
}

/** Nobody left who could still play (everyone left before the release). */
export function nobodyLeft(m) {
  return m.order.every((id) => m.players[id].left);
}

/**
 * Cancel: nothing is paid for this match, ever (even results already decided).
 * Unresolved players get "void" (or "none" before the release).
 */
export function cancelMatch(m, why = "cancelled") {
  if (m.state === "done" || m.state === "cancelled") return false;
  for (const id of m.order) {
    const pl = m.players[id];
    if (pl.outcome === undefined) {
      pl.outcome = m.state === "countdown" ? "none" : "void";
      pl.why = why;
    }
  }
  m.state = "cancelled";
  return true;
}

/**
 * Pay out a finished match exactly once. `statsOf(id)` returns the player's
 * ClutchStats (or undefined if the profile is gone). Only success / fail are
 * rated. Returns the rated changes (empty on a second call or a cancel).
 * @param {Match} m
 * @param {(id:string) => ClutchStats|undefined} statsOf
 * @returns {MatchPlayer[]}
 */
export function settleMatch(m, statsOf, cfg) {
  if (m.rewarded || m.state === "cancelled" || !allDecided(m)) return [];
  m.rewarded = true;
  m.state = "done";
  const out = [];
  for (const id of m.order) {
    const pl = m.players[id];
    if (pl.paid || (pl.outcome !== "success" && pl.outcome !== "fail")) continue;
    const c = statsOf(id);
    if (!c) continue;
    pl.change = applyClutchResult(c, pl.outcome, cfg);
    pl.paid = true;
    out.push(pl);
  }
  return out;
}

// -----------------------------------------------------------------------------
//  Landing judge (one sample per tick, per falling player)
// -----------------------------------------------------------------------------
/**
 * @typedef {object} Sample
 * @property {number} feetY       player.location.y
 * @property {number} padTop      y of the landing pad's top surface
 * @property {boolean} inWater    player.isInWater
 * @property {boolean} onGround   player.isOnGround
 * @property {boolean} fallHurt   fall damage was reported (and cancelled) since the release
 * @property {boolean} outOfLane  outside their lane (glitch / teleport)
 * @property {number} sinceRelease ticks since the release
 * @property {number} [waterSince] tick count (sinceRelease) when the water landing was first seen
 * @returns {{verdict: "success"|"fail"|"void"|"wait", waterSince?: number, why?: string}}
 */
export function judgeLanding(s, cfg) {
  if (s.fallHurt) return { verdict: "fail", why: "hit the ground" };
  if (s.outOfLane) return { verdict: "void", why: "left the lane" };
  const down = s.feetY < s.padTop + 1.2;
  if (down && s.inWater) {
    const since = s.waterSince ?? s.sinceRelease;
    if (s.sinceRelease - since >= cfg.confirmTicks) return { verdict: "success", why: "landed in water" };
    return { verdict: "wait", waterSince: since };
  }
  // V2.9.1: the landing already happened IN water (down at the pad, in water,
  // no fall damage). Up to V2.9.0 a single dry tick before the confirm window
  // ended was a FAIL ("left the water") - so a water landing whose water was
  // scooped back up (the empty bucket was never guarded) or that the player
  // stepped out of was punished. The confirm window only exists so a late
  // fall-damage report can still turn it into a fail (checked first, above).
  if (s.waterSince !== undefined) {
    if (s.sinceRelease - s.waterSince >= cfg.confirmTicks) return { verdict: "success", why: "landed in water" };
    return { verdict: "wait", waterSince: s.waterSince };
  }
  // Down on the pad, dry, never in water: a landing without water (backup
  // for a missing fall-damage report).
  if (s.onGround && s.feetY < s.padTop + 0.2) return { verdict: "fail", why: "no water" };
  if (s.sinceRelease >= cfg.timeoutTicks) return { verdict: "void", why: "no landing (timeout)" };
  return { verdict: "wait", waterSince: undefined };
}

// -----------------------------------------------------------------------------
//  Leaderboard / presentation
// -----------------------------------------------------------------------------
/** Players who played rated Water Clutch, best first (deterministic ties). */
export function clutchOrder(profiles) {
  return profiles
    .filter((p) => p && isObj(p.clutch) && attemptsOf(p.clutch) > 0)
    .sort((a, b) => b.clutch.rating - a.clutch.rating || successRate(b.clutch) - successRate(a.clutch) || b.clutch.wins - a.clutch.wins || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export const fmtDelta = (n) => (n > 0 ? `+${n}` : `${n}`);

/** One line per player for the result summary (chat + spectator board). */
export function resultLine(pl) {
  if (pl.outcome === "success") return `§a§lCLUTCH §r§f${pl.name} §a${fmtDelta(pl.change?.delta ?? 0)}${pl.change ? ` §8(${pl.change.after})` : ""}`;
  if (pl.outcome === "fail") return `§c§lFAIL §r§f${pl.name} §c${fmtDelta(pl.change?.delta ?? 0)}${pl.change ? ` §8(${pl.change.after})` : ""}${pl.why && pl.why !== "hit the ground" ? ` §7- ${pl.why}` : ""}`;
  if (pl.outcome === "void") return `§7VOID §f${pl.name} §8(not rated: ${pl.why || "cancelled"})`;
  return `§8LEFT §7${pl.name} §8(before the drop, not rated)`;
}

// -----------------------------------------------------------------------------
//  Export / import (transfer.js)
// -----------------------------------------------------------------------------
/** Validated copy of an imported clutch block (undefined = drop it). */
export function cleanClutch(raw, cfg) {
  if (!isObj(raw)) return undefined;
  if (!isRating(raw.rating) || !["wins", "losses", "streak", "bestStreak"].every((k) => raw[k] === undefined || isCount(raw[k]))) return undefined;
  const c = {
    rating: Math.round(Math.max(cfg.floor, raw.rating)),
    peak: 0,
    wins: raw.wins ?? 0,
    losses: raw.losses ?? 0,
    streak: raw.streak ?? 0,
    bestStreak: raw.bestStreak ?? 0,
    train: { a: 0, s: 0, best: 0 },
  };
  c.peak = isRating(raw.peak) ? Math.round(Math.max(raw.peak, c.rating)) : c.rating;
  c.bestStreak = Math.max(c.bestStreak, c.streak);
  if (isObj(raw.train)) for (const k of ["a", "s", "best"]) if (isCount(raw.train[k])) c.train[k] = raw.train[k];
  c.train.s = Math.min(c.train.s, c.train.a);
  return c;
}

/**
 * Which side's RATED Water Clutch stats an import keeps for a player who
 * exists in both worlds. Whoever never played loses nothing; when both
 * played, the import policy decides (skip = keep, replace = incoming,
 * higher = the higher rating).
 * @returns {"keep"|"incoming"}
 */
export function clutchChoice(existing, incoming, policy) {
  const e = isObj(existing) ? attemptsOf(existing) : 0;
  const i = isObj(incoming) ? attemptsOf(incoming) : 0;
  if (i === 0) return "keep";
  if (e === 0) return "incoming";
  if (policy === "replace") return "incoming";
  if (policy === "higher") return incoming.rating > existing.rating ? "incoming" : "keep";
  return "keep";
}

/**
 * Merge for a matched player: rated stats from the chosen side, the
 * training record is the best of both (never lowered, repeat-safe).
 */
export function mergeClutch(existing, incoming, choice, cfg) {
  const e = isObj(existing) ? existing : undefined;
  const i = isObj(incoming) ? incoming : undefined;
  if (!e && !i) return undefined;
  const base = JSON.parse(JSON.stringify((choice === "incoming" ? i : e) ?? i ?? e));
  const c = clutchOf({ clutch: base }, cfg);
  const te = e?.train ?? {};
  const ti = i?.train ?? {};
  c.train = { a: Math.max(te.a ?? 0, ti.a ?? 0), s: Math.max(te.s ?? 0, ti.s ?? 0), best: Math.max(te.best ?? 0, ti.best ?? 0) };
  c.train.s = Math.min(c.train.s, c.train.a);
  return c;
}

/** Same rated Water Clutch data? (import "same" detection) */
export function sameClutch(a, b) {
  const x = isObj(a) ? a : {};
  const y = isObj(b) ? b : {};
  if (attemptsOf(x) === 0 && attemptsOf(y) === 0) return true;
  return ["rating", "wins", "losses", "streak", "bestStreak"].every((k) => (x[k] ?? 0) === (y[k] ?? 0));
}
