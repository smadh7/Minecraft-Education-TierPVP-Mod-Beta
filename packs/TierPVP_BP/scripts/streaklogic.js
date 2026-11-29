// =============================================================================
//  V2.7 killstreaks + feats (pure logic, unit tested in Node - no
//  @minecraft imports).
//
//  A KILLSTREAK is the number of LEGIT kills in one FFA life:
//    * only rated FFA kills (ffa.js reports them; unrated event kills never
//      arrive), never practice bots, never duels (one kill = match over);
//    * a farmed kill (anti-farm factor 0) never counts;
//    * the same victim counts at most once per `sameVictimSeconds`;
//    * self kills / kills without a killer never arrive or are refused;
//    * the same kill reported twice in one tick counts once.
//  It ends on death, leaving the arena (lobby, map switch, AFK), disconnect
//  and server restart (the live counter is session memory only).
//  The Elo maths (ranking.js / elo.js) is NOT touched by any of this.
//
//  profile.feats (created on first use, absent = never played):
//    best      best legit killstreak
//    ms        {"3": n, "5": n, ...} milestones reached ("30" also counts 35, 40, ...)
//    recent    last ended streaks >= recordFrom: [{n, kit, at}] newest first
//    kits      kit ids the player has a legit kill with (Kit Explorer quest, ARSENAL)
//    flawless  duels won without taking any damage
//    slain     streaks of 10+ that this player ended (GIANT SLAYER)
// =============================================================================
import { CONFIG } from "./config.js";

const C = () => CONFIG.v27.streaks;
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const KIT_ID_RE = /^[a-z0-9_]{1,32}$/;

/** Fresh feats block (new object every call). */
export function featsDefaults() {
  return { best: 0, ms: {}, recent: [], kits: [], flawless: 0, slain: 0 };
}

/** profile.feats, created / repaired on demand (damaged parts are reset, never guessed). */
export function featsOf(p) {
  if (!isObj(p.feats)) p.feats = featsDefaults();
  const f = p.feats;
  if (!isCount(f.best)) f.best = 0;
  if (!isObj(f.ms)) f.ms = {};
  for (const [k, v] of Object.entries(f.ms)) if (!/^\d{1,4}$/.test(k) || !isCount(v)) delete f.ms[k];
  if (!Array.isArray(f.recent)) f.recent = [];
  if (!Array.isArray(f.kits)) f.kits = [];
  if (!isCount(f.flawless)) f.flawless = 0;
  if (!isCount(f.slain)) f.slain = 0;
  return f;
}

/**
 * Is a streak of `n` a milestone? Returns the milestone KEY (the bucket it
 * is counted under) or undefined. 3, 5, 10, ... 30; then 35, 40, ... count
 * under the last milestone ("30+").
 */
export function milestoneKey(n, cfg = C()) {
  const ms = cfg.milestones;
  if (!Number.isInteger(n) || n <= 0 || !ms.length) return undefined;
  if (ms.includes(n)) return n;
  const last = ms[ms.length - 1];
  if (n > last && cfg.repeatEvery > 0 && (n - last) % cfg.repeatEvery === 0) return last;
  return undefined;
}

/** Display label of a milestone key ("30+" for the last one). */
export function milestoneLabel(key, cfg = C()) {
  const last = cfg.milestones[cfg.milestones.length - 1];
  return key === last ? `${key}+` : String(key);
}

/** Total milestones a profile reached. */
export function totalMilestones(p) {
  const f = isObj(p?.feats) ? p.feats : undefined;
  if (!f || !isObj(f.ms)) return 0;
  return Object.values(f.ms).reduce((a, v) => a + (isCount(v) ? v : 0), 0);
}

/**
 * Live (session-only) streak state.
 * @typedef {{n:number, victims:Record<string, number>, lastKill?:{victim:string, tick:number}, kit?:string}} StreakState
 */
export function newStreak() {
  return { n: 0, victims: {} };
}

/**
 * Register one kill against a live streak. Pure: mutates only `st`.
 * @param {StreakState} st
 * @param {{killerId:string, victimId:string, tick:number, farm:number, mode:string, kitId?:string}} k
 * @returns {{counted:boolean, why?:string, n:number, milestone?:number}}
 */
export function registerKill(st, k, cfg = C()) {
  if (!k || !k.killerId || !k.victimId) return { counted: false, why: "no killer", n: st.n };
  if (k.killerId === k.victimId) return { counted: false, why: "self", n: st.n };
  if (k.mode !== "ffa") return { counted: false, why: "mode", n: st.n };
  if (!(typeof k.farm === "number" && k.farm > 0)) return { counted: false, why: "farmed", n: st.n };
  if (st.lastKill && st.lastKill.victim === k.victimId && st.lastKill.tick === k.tick) return { counted: false, why: "duplicate", n: st.n };
  st.lastKill = { victim: k.victimId, tick: k.tick };
  const last = st.victims[k.victimId];
  if (last !== undefined && k.tick - last < cfg.sameVictimSeconds * 20) return { counted: false, why: "same victim", n: st.n };
  st.victims[k.victimId] = k.tick;
  // Keep the victim memory small (only entries still inside the window matter).
  const keys = Object.keys(st.victims);
  if (keys.length > 64) for (const v of keys) if (k.tick - st.victims[v] >= cfg.sameVictimSeconds * 20) delete st.victims[v];
  st.n++;
  if (k.kitId) st.kit = k.kitId;
  return { counted: true, n: st.n, milestone: milestoneKey(st.n, cfg) };
}

/**
 * Write a counted kill into the profile: best streak and milestone counts.
 * @returns {{newBest:boolean}}
 */
export function recordStreakKill(p, n, milestone) {
  const f = featsOf(p);
  let newBest = false;
  if (n > f.best) {
    f.best = n;
    newBest = true;
  }
  if (milestone !== undefined) {
    const k = String(milestone);
    f.ms[k] = (f.ms[k] ?? 0) + 1;
  }
  return { newBest };
}

/**
 * A streak ended: keep it in `recent` when it was big enough.
 * @param {any} p profile (may be undefined: offline / unknown -> nothing stored)
 * @param {StreakState} st
 * @param {number} at  wall clock (ms) for the record
 * @returns {number} the streak that ended
 */
export function endStreak(p, st, at = 0, cfg = C()) {
  const n = st?.n ?? 0;
  if (p && n >= cfg.recordFrom) {
    const f = featsOf(p);
    f.recent.unshift({ n, kit: typeof st.kit === "string" ? st.kit : "", at: Number.isFinite(at) ? at : 0 });
    if (f.recent.length > cfg.recentMax) f.recent.length = cfg.recentMax;
  }
  if (st) {
    st.n = 0;
    st.victims = {};
    st.lastKill = undefined;
  }
  return n;
}

/** Remember a kit the player got a legit kill with. @returns {number} distinct kits now */
export function noteKitKill(p, kitId) {
  const f = featsOf(p);
  if (typeof kitId === "string" && KIT_ID_RE.test(kitId) && !f.kits.includes(kitId)) f.kits.push(kitId);
  return f.kits.length;
}

/** "7, 5, 3" - the recent streaks for menus. */
export function recentText(p, max = 5) {
  const f = isObj(p?.feats) ? p.feats : undefined;
  if (!f || !Array.isArray(f.recent) || !f.recent.length) return "";
  return f.recent
    .slice(0, max)
    .map((r) => r?.n)
    .filter(isCount)
    .join(", ");
}

/**
 * Clean an imported feats block (transfer.js). Only well-formed values
 * survive; `kits` keeps known kit ids; `best` can never exceed the
 * player's total kills (a hand-edited export can't invent a 50 streak with
 * 3 kills). Returns undefined when nothing usable is left.
 * @param {any} raw
 * @param {{kills?:number, wins?:number, knownKit?:(id:string)=>boolean}} ctx
 */
export function cleanFeats(raw, ctx = {}, cfg = C()) {
  if (!isObj(raw)) return undefined;
  const kills = isCount(ctx.kills) ? ctx.kills : 0;
  const out = featsDefaults();
  if (isCount(raw.best)) out.best = Math.min(raw.best, kills);
  if (isObj(raw.ms)) {
    const allowed = new Set(cfg.milestones.map(String));
    for (const [k, v] of Object.entries(raw.ms)) {
      if (!allowed.has(k) || !isCount(v)) continue;
      // A milestone of size k needs at least k kills each time.
      const cap = Math.floor(kills / Math.max(1, Number(k)));
      if (Number(k) > out.best) continue;
      out.ms[k] = Math.min(v, cap);
    }
  }
  if (Array.isArray(raw.recent)) {
    for (const r of raw.recent) {
      if (!isObj(r) || !isCount(r.n) || r.n < cfg.recordFrom || r.n > out.best) continue;
      out.recent.push({ n: r.n, kit: typeof r.kit === "string" && KIT_ID_RE.test(r.kit) ? r.kit : "", at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : 0 });
      if (out.recent.length >= cfg.recentMax) break;
    }
  }
  if (Array.isArray(raw.kits)) out.kits = [...new Set(raw.kits.filter((k) => typeof k === "string" && KIT_ID_RE.test(k) && (!ctx.knownKit || ctx.knownKit(k))))];
  if (isCount(raw.flawless)) out.flawless = Math.min(raw.flawless, isCount(ctx.wins) ? ctx.wins : raw.flawless);
  if (isCount(raw.slain)) out.slain = Math.min(raw.slain, kills);
  return out;
}

/** Merge two feats blocks (import into an existing player): best of both, union of kits. */
export function mergeFeats(a, b, cfg = C()) {
  if (!isObj(a) && !isObj(b)) return undefined;
  const x = isObj(a) ? a : featsDefaults();
  const y = isObj(b) ? b : featsDefaults();
  const out = featsDefaults();
  out.best = Math.max(x.best ?? 0, y.best ?? 0);
  for (const k of new Set([...Object.keys(x.ms ?? {}), ...Object.keys(y.ms ?? {})])) out.ms[k] = Math.max(x.ms?.[k] ?? 0, y.ms?.[k] ?? 0);
  const seen = new Set();
  for (const r of [...(x.recent ?? []), ...(y.recent ?? [])].sort((m, n) => (n.at ?? 0) - (m.at ?? 0))) {
    const key = `${r.n}|${r.kit}|${r.at}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.recent.push(r);
    if (out.recent.length >= cfg.recentMax) break;
  }
  out.kits = [...new Set([...(x.kits ?? []), ...(y.kits ?? [])])];
  out.flawless = Math.max(x.flawless ?? 0, y.flawless ?? 0);
  out.slain = Math.max(x.slain ?? 0, y.slain ?? 0);
  return out;
}
