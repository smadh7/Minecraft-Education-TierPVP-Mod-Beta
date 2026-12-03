// =============================================================================
//  V2.8 softlock rules (pure: no Minecraft API, unit-tested).
//
//  diagnose() looks at ONE player's snapshot and lists every state that can
//  leave them stuck. Each issue says whether the watchdog may repair it on its
//  own ("auto") or only an admin may ("admin"), and after how many ticks of
//  the state persisting ("grace": transitions such as a duel being set up are
//  never mistaken for a softlock).
//
//  Never repaired automatically:
//    * a freeze somebody else set (teacher /inputpermission, another add-on),
//    * a live hold of one of our systems (countdown, cutscene, Victory Flash)
//      before its hard expiry - intentionally frozen players stay frozen,
//    * Spectator mode (a teacher may use it on purpose),
//    * anything about progress (Elo, stats, quests, cosmetics): recovery only
//      restores input, camera, game mode, timers and the session state.
// =============================================================================

/** Codes + how they are handled. */
export const ISSUES = Object.freeze({
  HOLD_EXPIRED: { fix: "auto", grace: 0, text: "an input freeze outlived its hard expiry" },
  ORPHAN_LOCK: { fix: "auto", grace: 40, text: "movement / jump input off with no owner" },
  EXTERNAL_LOCK: { fix: "admin", grace: 0, text: "movement input off - not set by TierPvP (teacher / another add-on?)" },
  CUTSCENE_STUCK: { fix: "auto", grace: 40, text: "rank-up cutscene flag without a running scene" },
  MODE_DUEL: { fix: "auto", grace: 60, text: "in duel mode without a live duel" },
  MODE_PRACTICE: { fix: "auto", grace: 60, text: "in practice mode without a practice run" },
  MODE_CLUTCH: { fix: "auto", grace: 60, text: "in Water Clutch mode without a drop" },
  MODE_FFA: { fix: "auto", grace: 60, text: "in FFA mode without a valid arena" },
  GAMEMODE_COMBAT: { fix: "auto", grace: 60, text: "in a fight but stuck in Adventure (can't use blocks / buckets)" },
  SPECTATOR: { fix: "admin", grace: 0, text: "in Spectator mode" },
  RESISTANCE_LEFTOVER: { fix: "auto", grace: 40, text: "Sumo-strength Resistance (immune to damage) outside a duel" },
  PROTECTION_STUCK: { fix: "auto", grace: 0, text: "spawn protection timer far in the future (invulnerable)" },
  FLASH_FLAG_STUCK: { fix: "auto", grace: 40, text: "Victory Flash flag left behind (unhittable)" },
  LAYOUT_OUTSIDE_LOBBY: { fix: "auto", grace: 40, text: "layout editor open outside the lobby" },
  // V2.12
  RESPAWN_STUCK: { fix: "auto", grace: 0, text: "died but never respawned (half dead: can't move or interact)" },
  INPUT_OTHER_OFF: { fix: "admin", grace: 0, text: "camera / sneak / mount or another input category is off" },
  FLASH_STATE_STUCK: { fix: "auto", grace: 60, text: "Victory Flash hold / busy state with no flash that can still run" },
});

/** Hard limits used by the checks. */
export const LIMITS = Object.freeze({
  /** Spawn protection longer than this is never legitimate (longest = 5 s countdown). */
  maxProtectionTicks: 20 * 30,
  /** A Victory Flash flag this long past its end with no running flash = stuck. */
  flashGraceTicks: 60,
});

const COMBAT = new Set(["ffa", "duel", "practice", "clutch"]);

/**
 * @typedef {object} LockSnapshot
 * @property {number} now
 * @property {string} mode
 * @property {boolean} admin            tpvp_admin tag (build mode) - game mode is theirs
 * @property {string} [gameMode]        "survival" | "adventure" | "creative" | "spectator"
 * @property {boolean} movementOn
 * @property {boolean} jumpOn
 * @property {{owner:string, until:number, camera?:boolean}[]} holds
 * @property {boolean} lockedByUs       our record says we froze them
 * @property {boolean} [externalLock]   their Movement was already off when we first froze them
 * @property {boolean} [inCutscene]
 * @property {boolean} [duelLive]       their session's duel exists
 * @property {boolean} [practiceLive]
 * @property {boolean} [clutchLive]
 * @property {boolean} [ffaArenaOk]
 * @property {number} [protectedUntil]
 * @property {number} [flashUntil]
 * @property {boolean} [inFlash]
 * @property {boolean} [layoutEdit]
 * @property {boolean} [respawnStuck]   V2.12: died, no respawn long after
 * @property {number} [otherInputOff]   V2.12: input categories off besides Movement / Jump
 * @property {boolean} [flashStateStuck] V2.12: Victory Flash state with nothing that can end it
 * @property {number} [resistanceAmp]  amplifier of an active Resistance effect
 */

/**
 * @param {LockSnapshot} s
 * @returns {{code:string, fix:"auto"|"admin", grace:number, text:string, owner?:string}[]}
 */
export function diagnose(s) {
  const out = [];
  const add = (code, extra = {}) => out.push({ code, ...ISSUES[code], ...extra });
  const holds = s.holds ?? [];
  for (const h of holds) if (s.now > h.until) add("HOLD_EXPIRED", { owner: h.owner });
  if (holds.length === 0 && (!s.movementOn || !s.jumpOn)) {
    if (s.lockedByUs) add("ORPHAN_LOCK");
    else if (!s.movementOn) add("EXTERNAL_LOCK");
    else add("ORPHAN_LOCK"); // Jump alone is only ever switched off by Water Clutch
  }
  if (s.inCutscene && !holds.some((h) => h.owner === "rankfx")) add("CUTSCENE_STUCK");
  if (s.mode === "duel" && !s.duelLive) add("MODE_DUEL");
  if (s.mode === "practice" && !s.practiceLive) add("MODE_PRACTICE");
  if (s.mode === "clutch" && !s.clutchLive) add("MODE_CLUTCH");
  if (s.mode === "ffa" && !s.ffaArenaOk) add("MODE_FFA");
  if (!s.admin && COMBAT.has(s.mode) && s.gameMode === "adventure") add("GAMEMODE_COMBAT");
  if (!s.admin && s.gameMode === "spectator") add("SPECTATOR");
  // Resistance V+ = no damage at all; only the Sumo kit (duels) uses it.
  if ((s.resistanceAmp ?? -1) >= 4 && s.mode !== "duel") add("RESISTANCE_LEFTOVER");
  if ((s.protectedUntil ?? 0) > s.now + LIMITS.maxProtectionTicks) add("PROTECTION_STUCK");
  if (s.flashUntil !== undefined && !s.inFlash && s.now > s.flashUntil + LIMITS.flashGraceTicks) add("FLASH_FLAG_STUCK");
  if (s.layoutEdit && s.mode !== "lobby") add("LAYOUT_OUTSIDE_LOBBY");
  if (s.respawnStuck) add("RESPAWN_STUCK");
  if ((s.otherInputOff ?? 0) > 0 && holds.length === 0) add("INPUT_OTHER_OFF");
  if (s.flashStateStuck) add("FLASH_STATE_STUCK");
  return out;
}

/**
 * Grace bookkeeping: an issue is "due" once it has been seen continuously for
 * its grace ticks. `seen` maps code -> first tick seen and is updated in place
 * (codes no longer present are forgotten, so a flicker restarts the clock).
 * @param {Record<string, number>} seen
 * @param {{code:string, grace:number, fix:string}[]} issues
 * @param {number} now
 * @returns {string[]} codes the watchdog should repair now
 */
export function dueIssues(seen, issues, now) {
  const present = new Set(issues.map((i) => i.code));
  for (const k of Object.keys(seen)) if (!present.has(k)) delete seen[k];
  const due = [];
  for (const i of issues) {
    if (seen[i.code] === undefined) seen[i.code] = now;
    if (i.fix === "auto" && now - seen[i.code] >= i.grace) due.push(i.code);
  }
  return due;
}

/** Game mode a player in this session mode should have (undefined = leave it). */
export function expectedGameMode(mode) {
  if (COMBAT.has(mode)) return "survival";
  if (mode === "lobby" || mode === "afk") return "adventure";
  return undefined;
}

/** Recovery log line (kept short: the log lives in one world property). */
export function logEntry(t, name, code, detail, by = "auto") {
  return { t, n: String(name ?? "?").slice(0, 32), c: String(code).slice(0, 24), d: String(detail ?? "").slice(0, 120), by: String(by).slice(0, 32) };
}

/** Append and cap (newest last). */
export function pushLog(list, entry, max = 40) {
  const out = Array.isArray(list) ? list.slice(-(max - 1)) : [];
  out.push(entry);
  return out;
}
