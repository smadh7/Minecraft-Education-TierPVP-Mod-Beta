// =============================================================================
//  Admin Elo editing (V2.2): pure helpers, no Minecraft imports (unit tested).
//
//  Works on SAVED profiles, so the target does not need to be online:
//  profiles live in world dynamic properties (data.js) and are all loaded
//  into memory on start. admin.js / commands.js do the permission check
//  (MADHUP only), show the confirmation and save.
// =============================================================================

export const ELO_MIN = 0;
export const ELO_MAX = 5000;

/** @typedef {"set"|"add"|"sub"} EloOp */

/**
 * Find profiles by name. Exact (case-insensitive) match wins; otherwise
 * every profile whose name starts with the query, then every profile whose
 * name contains it. Never guesses between several players: the caller
 * shows a list when more than one is returned.
 * @template {{name:string}} P
 * @param {string} query
 * @param {P[]} profiles
 * @returns {P[]}
 */
export function matchProfiles(query, profiles) {
  const q = String(query ?? "")
    .replace(/§./g, "")
    .trim()
    .toLowerCase();
  if (!q) return [];
  const named = profiles.filter((p) => typeof p?.name === "string" && p.name !== "?");
  const exact = named.filter((p) => p.name.toLowerCase() === q);
  if (exact.length) return exact;
  const starts = named.filter((p) => p.name.toLowerCase().startsWith(q));
  if (starts.length) return starts.sort((a, b) => a.name.localeCompare(b.name));
  return named.filter((p) => p.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Parse the amount typed by the admin. Whole numbers only, no exponent /
 * hex / decimals / empty input. "+50" and "-50" are accepted.
 * @returns {{ok:boolean, value?:number, error?:string}}
 */
export function parseAmount(text) {
  const t = String(text ?? "").trim();
  if (!/^[+-]?\d{1,5}$/.test(t)) return { ok: false, error: "Enter a whole number (for example 1200, or 50)." };
  return { ok: true, value: Number(t) };
}

/**
 * Work out the new rating. Never writes anything.
 * @param {number} current
 * @param {EloOp} op
 * @param {number} amount
 * @returns {{ok:boolean, before?:number, after?:number, clamped?:boolean, error?:string}}
 */
export function computeElo(current, op, amount) {
  const before = Math.round(Number(current) || 0);
  if (!Number.isInteger(amount)) return { ok: false, error: "Enter a whole number." };
  let raw;
  if (op === "set") {
    if (amount < ELO_MIN || amount > ELO_MAX) return { ok: false, error: `Exact Elo must be between ${ELO_MIN} and ${ELO_MAX}.` };
    raw = amount;
  } else if (op === "add" || op === "sub") {
    const mag = Math.abs(amount);
    if (mag === 0) return { ok: false, error: "The amount must not be 0." };
    if (mag > ELO_MAX) return { ok: false, error: `The amount can be at most ${ELO_MAX}.` };
    // "+50" in the subtract box still subtracts; a signed number in the add
    // box is taken at face value ("-50" adds -50) so nothing surprising happens.
    raw = op === "add" ? before + amount : before - mag;
  } else return { ok: false, error: "Unknown operation." };
  const after = Math.min(ELO_MAX, Math.max(ELO_MIN, raw));
  return { ok: true, before, after, clamped: after !== raw };
}

/**
 * Apply a computed change to a profile object (in memory; caller saves).
 * `kitId` undefined = overall rating. Overall edits end placement (like
 * the V2 admin "Set Elo") and raise the peak; kit edits only touch that kit.
 * @param {any} profile
 * @param {string|undefined} kitId
 * @param {number} after
 * @param {(p:any, kitId:string) => {e:number}} kitStats
 */
export function applyElo(profile, kitId, after, kitStats) {
  if (kitId) {
    kitStats(profile, kitId).e = after;
    return;
  }
  profile.elo = after;
  profile.peak = Math.max(profile.peak ?? after, after);
  profile.placed = true;
}

export const OP_LABEL = { set: "Set to", add: "Add", sub: "Subtract" };

/** One line for logs / the audit list. */
export function describeEdit(e) {
  if (e.op === "reset") return `${e.target} stats reset (Elo ${e.before} -> ${e.after})`;
  const what = e.kitId ? `${e.kitId} Elo` : "Elo";
  const how = e.op === "set" ? `set to ${e.amount}` : e.op === "add" ? `${e.amount >= 0 ? "+" : ""}${e.amount}` : `-${Math.abs(e.amount)}`;
  return `${e.target} ${what} ${how}: ${e.before} -> ${e.after}`;
}
