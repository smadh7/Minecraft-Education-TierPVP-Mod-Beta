// =============================================================================
//  V2.8 softlock watchdog, recovery and admin diagnostics.
//
//  Every second each online player is checked against softlocklogic.js. A
//  state that stays wrong for its grace period is repaired - per player, only
//  the broken part, and logged with the reason:
//    * input: expired holds are released (+ camera released if the owner had
//      the camera), an orphan freeze of ours is lifted,
//    * session: duel / practice / Water Clutch / FFA mode without the thing
//      behind it -> back to the lobby the normal way (lobby items, Adventure),
//    * game mode: Adventure in a fight -> Survival,
//    * timers / flags: stuck spawn protection, Victory Flash flag, rank-up
//      cutscene flag, layout editor outside the lobby.
//  It NEVER: changes Elo / stats / quests / cosmetics, touches a player inside
//  a live countdown / cutscene / flash, releases a freeze it didn't set
//  (teacher), changes Spectator players, or moves more than the one broken
//  player (no mass teleport to spawn).
//
//  Admins: Admin Panel > "Softlock check" (and /tpvp:unstuck <player>) shows
//  every online player's state + detected issues and offers "fix detected
//  issues", "force release input / camera" and "send to lobby (no Elo change)".
// =============================================================================
import { world, system, GameMode, InputPermissionCategory } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { msg, now, showForm, playerById, isValid } from "./util.js";
import { holdsOf, releaseAllInput, dropHold, lockedByUs, isExternalLock, OWNERS } from "./inputlock.js";
import { diagnose, dueIssues, logEntry, pushLog, ISSUES } from "./softlocklogic.js";
import { inCutscene, cancelCutscene } from "./rankfx.js";
import { inFlash } from "./flash.js";
import { duelOf, endDuel } from "./duels.js";
import { practiceLive, leavePractice } from "./practice.js";
import { clutchLive, leaveClutch } from "./clutch.js";
import { leaveIceBoat } from "./iceboat.js";
import { arenaById } from "./arenas.js";
import { sendToLobby } from "./lobby.js";
import { recoverPlayer, forceRespawn, allInputCategories } from "./recovery.js";
import { pendingDeath, respawnOverdue } from "./deathtrack.js";
import { flashRecover, flashStateStuck } from "./flash.js";

const LOG_KEY = `${CONFIG.ns}:softlog`;
const LOG_MAX = 40;
/** @type {Map<string, Record<string, number>>} player id -> issue code -> first tick seen */
const seen = new Map();
/** V2.12: last automatic forced respawn per player (tick). */
const autoKicks = new Map();

// -----------------------------------------------------------------------------
//  Log (one small world property, newest last; never touches profiles)
// -----------------------------------------------------------------------------
export function recoveryLog() {
  try {
    const raw = world.getDynamicProperty(LOG_KEY);
    const list = typeof raw === "string" ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Log one recovery (console + world log). */
export function logRecovery(player, code, detail, by = "auto") {
  const name = player?.name ?? String(player ?? "?");
  console.warn(`[TierPvP] softlock recovery (${by}) ${name}: ${code} - ${detail}`);
  try {
    world.setDynamicProperty(LOG_KEY, JSON.stringify(pushLog(recoveryLog(), logEntry(Date.now(), name, code, detail, by), LOG_MAX)));
  } catch {}
}

// -----------------------------------------------------------------------------
//  Snapshot + checks
// -----------------------------------------------------------------------------
function gmName(player) {
  try {
    const g = player.getGameMode();
    if (g === GameMode.Adventure) return "adventure";
    if (g === GameMode.Survival) return "survival";
    if (g === GameMode.Creative) return "creative";
    if (g === GameMode.Spectator) return "spectator";
  } catch {}
  return undefined;
}

function perm(player, cat) {
  try {
    return player.inputPermissions.isPermissionCategoryEnabled(cat);
  } catch {
    return true;
  }
}

/** @returns {import("./softlocklogic.js").LockSnapshot} */
export function snapshotOf(player, t = now(), full = true) {
  const s = session(player);
  let arenaOk = false;
  if (s.mode === "ffa") {
    const a = s.arenaId ? arenaById(s.arenaId) : undefined;
    arenaOk = !!a && a.kind === "ffa";
  }
  return {
    now: t,
    mode: s.mode,
    admin: (() => {
      try {
        return player.hasTag("tpvp_admin");
      } catch {
        return false;
      }
    })(),
    gameMode: gmName(player),
    movementOn: perm(player, InputPermissionCategory.Movement),
    jumpOn: perm(player, InputPermissionCategory.Jump),
    holds: holdsOf(player.id),
    lockedByUs: lockedByUs(player.id),
    externalLock: isExternalLock(player.id),
    inCutscene: inCutscene(player),
    duelLive: !!duelOf(player),
    practiceLive: practiceLive(player.id),
    clutchLive: clutchLive(player.id),
    ffaArenaOk: arenaOk,
    protectedUntil: s.protectedUntil,
    flashUntil: s.flashUntil,
    inFlash: inFlash(player.id),
    layoutEdit: !!s.layoutEdit,
    // V2.12
    respawnStuck: respawnIsStuck(player, t),
    // admin-only issue (never auto-repaired): the 1 s watchdog skips these
    // ~11 permission reads per player (V2.12 perf: 260 -> 40 reads / s at 20 players)
    otherInputOff: full ? allInputCategories().filter((c) => c !== InputPermissionCategory.Movement && c !== InputPermissionCategory.Jump && !perm(player, c)).length : 0,
    flashStateStuck: flashStateStuck(player.id),
    resistanceAmp: (() => {
      try {
        return player.getEffect("resistance")?.amplifier;
      } catch {
        return undefined;
      }
    })(),
  };
}

/** V2.12: a recorded death with no respawn long after (doImmediateRespawn on). */
function respawnIsStuck(player, t) {
  const rec = pendingDeath(player.id);
  if (!respawnOverdue(rec, t)) return false;
  try {
    if (world.gameRules?.doImmediateRespawn === false) return false; // a death screen is allowed to wait
  } catch {}
  return true;
}

export function issuesOf(player) {
  return diagnose(snapshotOf(player));
}

/**
 * Repair one issue. Every branch only undoes the broken state.
 * @returns {boolean} something was changed
 */
function repair(player, issue, by, t = now()) {
  const s = session(player);
  switch (issue.code) {
    case "HOLD_EXPIRED": {
      const h = holdsOf(player.id).find((x) => x.owner === issue.owner);
      dropHold(player, issue.owner);
      if (h?.camera && !holdsOf(player.id).some((x) => x.camera)) clearCamera(player);
      if (issue.owner === OWNERS.rankfx) cancelCutscene(player.id);
      logRecovery(player, issue.code, `${h?.reason ?? issue.owner} held input ${h ? Math.round((t - h.since) / 20) : "?"}s - released`, by);
      return true;
    }
    case "ORPHAN_LOCK":
      releaseAllInput(player); // Movement back (ours) + Jump back
      logRecovery(player, issue.code, "input was off with no owner - given back", by);
      return true;
    case "CUTSCENE_STUCK":
      cancelCutscene(player.id);
      clearCamera(player);
      logRecovery(player, issue.code, "rank-up cutscene flag cleared", by);
      return true;
    case "MODE_DUEL":
    case "MODE_PRACTICE":
    case "MODE_CLUTCH":
    case "MODE_FFA": {
      const was = s.mode;
      s.duelId = undefined;
      sendToLobby(player, true);
      msg(player, "§eYou were stuck in a game that no longer exists - back at spawn. §7Nothing about your stats changed.");
      logRecovery(player, issue.code, `mode '${was}' had nothing behind it - sent to the lobby`, by);
      return true;
    }
    case "GAMEMODE_COMBAT":
      try {
        player.setGameMode(GameMode.Survival);
      } catch {}
      logRecovery(player, issue.code, `Adventure while in '${s.mode}' - set to Survival`, by);
      return true;
    case "SPECTATOR":
      if (by === "auto") return false; // never automatically
      try {
        player.setGameMode(s.mode === "lobby" || s.mode === "afk" || s.mode === "boat" ? GameMode.Adventure : GameMode.Survival); // 2.9: never Survival on the ice track
      } catch {}
      logRecovery(player, issue.code, "Spectator - game mode restored", by);
      return true;
    case "EXTERNAL_LOCK":
      if (by === "auto") return false;
      forceInput(player);
      logRecovery(player, issue.code, "external input lock released by an admin", by);
      return true;
    case "RESISTANCE_LEFTOVER":
      try {
        player.removeEffect("resistance");
      } catch {}
      logRecovery(player, issue.code, `Resistance outside a duel (mode '${s.mode}') removed`, by);
      return true;
    case "PROTECTION_STUCK":
      s.protectedUntil = t;
      logRecovery(player, issue.code, "spawn protection timer reset", by);
      return true;
    case "FLASH_FLAG_STUCK":
      s.flashUntil = undefined;
      logRecovery(player, issue.code, "Victory Flash flag cleared", by);
      return true;
    case "RESPAWN_STUCK": {
      // V2.12: automatically once per death; an admin may retry.
      if (by === "auto") {
        const last = autoKicks.get(player.id);
        if (last !== undefined && t - last < 20 * 60) return false; // at most once a minute on its own
        autoKicks.set(player.id, t);
      }
      return forceRespawn(player, by);
    }
    case "INPUT_OTHER_OFF":
      if (by === "auto") return false;
      for (const c of allInputCategories()) {
        try {
          player.inputPermissions.setPermissionCategory(c, true);
        } catch {}
      }
      logRecovery(player, issue.code, "every input category switched back on", by);
      return true;
    case "FLASH_STATE_STUCK": {
      const list = flashRecover(player);
      logRecovery(player, issue.code, `cleared: ${list.join(", ") || "flags"}`, by);
      return true;
    }
    case "LAYOUT_OUTSIDE_LOBBY":
      s.layoutEdit = undefined;
      logRecovery(player, issue.code, "layout editor closed (outside the lobby)", by);
      return true;
  }
  return false;
}

function clearCamera(player) {
  try {
    player.camera.clear();
  } catch {}
}

function forceInput(player) {
  for (const cat of [InputPermissionCategory.Movement, InputPermissionCategory.Jump]) {
    try {
      player.inputPermissions.setPermissionCategory(cat, true);
    } catch {}
  }
}

/** One watchdog pass over one player. @returns {string[]} repaired codes */
export function checkPlayer(player, t = now()) {
  if (!isValid(player)) return [];
  let issues;
  try {
    issues = diagnose(snapshotOf(player, t, false)); // INPUT_OTHER_OFF is admin-only
  } catch (e) {
    console.warn(`[TierPvP] softlock check failed for ${player.name}: ${e}`);
    return [];
  }
  let rec = seen.get(player.id);
  if (!rec) seen.set(player.id, (rec = {}));
  const due = dueIssues(rec, issues, t);
  const done = [];
  for (const code of due) {
    const issue = issues.find((i) => i.code === code);
    try {
      if (issue && repair(player, issue, "auto", t)) {
        done.push(code);
        delete rec[code];
      }
    } catch (e) {
      console.warn(`[TierPvP] softlock repair ${code} failed: ${e}`);
    }
  }
  return done;
}

export function softlockTick() {
  if (CONFIG.softlock?.watchdog === false) return;
  const t = now();
  const online = new Set();
  for (const p of world.getAllPlayers()) {
    online.add(p.id);
    checkPlayer(p, t);
  }
  for (const id of seen.keys()) if (!online.has(id)) seen.delete(id);
  for (const id of autoKicks.keys()) if (!online.has(id)) autoKicks.delete(id);
}

system.runInterval(softlockTick, 20);

// -----------------------------------------------------------------------------
//  Admin recovery
// -----------------------------------------------------------------------------
/**
 * Fix every detected issue now (no grace), incl. the admin-only ones.
 * @returns {string[]} codes fixed
 */
export function fixAllIssues(target, by) {
  const done = [];
  for (const issue of diagnose(snapshotOf(target))) {
    try {
      if (repair(target, issue, by)) done.push(issue.code);
    } catch (e) {
      console.warn(`[TierPvP] softlock admin repair ${issue.code} failed: ${e}`);
    }
  }
  seen.delete(target.id);
  return done;
}

/**
 * Release every input hold (also live ones) + the camera.
 * V2.12: the central recovery without the teleport (flash state, cutscene,
 * HUD / overlay, every input category, freeze effects, stale session state).
 */
export function forceRelease(target, by) {
  const done = recoverPlayer(target, { by, reason: "force release", admin: true, home: false, quiet: true, log: false });
  logRecovery(target, "FORCE_RELEASE", `input + camera released${done.length ? ` (${done.join("; ")})` : ""}`.slice(0, 120), by);
  return done;
}

/** Leave the current activity without any Elo change, then lobby (V2.12: through the central recovery). */
export function sendHomeNoElo(target, by) {
  const was = session(target).mode;
  recoverPlayer(target, { by, reason: "send home", admin: true, endActivity: true, home: true, quiet: true, log: false });
  msg(target, "§eAn admin brought you back to spawn. §7No Elo or stats changed.");
  logRecovery(target, "SEND_HOME", `left '${was}' without Elo change`, by);
}

/**
 * V2.12 FULL RECOVERY (admin button, /tpvp:recover): makes the player
 * playable whatever the cause. A player who died and never respawned gets a
 * clean (uncounted) respawn first - nothing else can reach a half-dead
 * player; everybody else gets the complete recovery + the lobby.
 * @returns {string[]} what was done
 */
export function fullRecover(target, by) {
  if (respawnIsStuck(target, now()) || pendingDeath(target.id)) {
    if (forceRespawn(target, by)) return ["clean respawn forced (the respawn then recovers them)"];
  }
  const done = recoverPlayer(target, { by, reason: "full recovery", admin: true, endActivity: true, home: true, quiet: true });
  seen.delete(target.id);
  msg(target, "§eAn admin recovered you: movement, camera, screen and game state are back to normal. §7No Elo or stats changed.");
  return done;
}

function report(target) {
  const snap = snapshotOf(target);
  const issues = diagnose(snap);
  const holds = snap.holds.map((h) => `§f${h.owner}§7 (${Math.max(0, Math.ceil((h.until - snap.now) / 20))}s left)`).join(", ") || "§7none";
  const lines = [
    `§7Mode: §f${snap.mode} §8| §7Game mode: §f${snap.gameMode ?? "?"}${snap.admin ? " §8(build mode)" : ""}`,
    `§7Movement: ${snap.movementOn ? "§aon" : "§coff"} §8| §7Jump: ${snap.jumpOn ? "§aon" : "§coff"}`,
    `§7Freezes: ${holds}`,
    `§7Spawn protection: §f${Math.max(0, Math.ceil(((snap.protectedUntil ?? 0) - snap.now) / 20))}s §8| §7Flash: §f${snap.inFlash ? "running" : "no"} §8| §7Cutscene: §f${snap.inCutscene ? "yes" : "no"}`,
    "",
    issues.length ? "§6Detected:" : "§aNo problems detected.",
    ...issues.map((i) => `§8- §e${i.code} §7${i.text}${i.fix === "admin" ? " §8(admin only)" : ""}`),
  ];
  return { issues, text: lines.join("\n") };
}

/** Admin Panel > Softlock check. */
export async function softlockMenu(admin, guard = () => true) {
  const players = world.getAllPlayers();
  const form = new ActionFormData().title("§lSoftlock check").body("§7Online players and detected problems. Recovery only restores input, camera, game mode and session state - never Elo, stats or progress.");
  const rows = players.map((p) => ({ id: p.id, name: p.name, n: issuesOf(p).length }));
  for (const r of rows) form.button(`${r.n ? "§c" : "§2"}● §0${r.name}\n§8${r.n ? `${r.n} problem(s)` : "ok"} | ${session(r.id).mode}`);
  form.button("§0Recovery log\n§8Last automatic + admin recoveries");
  form.button("§0Back");
  const res = await showForm(admin, form);
  if (!res || res.canceled || res.selection === undefined || !guard()) return undefined;
  if (res.selection < rows.length) return playerRecoveryMenu(admin, rows[res.selection].id, guard);
  if (res.selection === rows.length) return recoveryLogMenu(admin, guard);
  return "back";
}

export async function playerRecoveryMenu(admin, id, guard = () => true) {
  const target = playerById(id);
  if (!target) return msg(admin, "§cThat player is offline.");
  const r = report(target);
  const form = new ActionFormData()
    .title(`§lSoftlock: ${target.name}`)
    .body(r.text)
    .button("§2FULL RECOVERY\n§8Make playable: everything + lobby", "textures/items/totem")
    .button("§0Fix detected problems\n§8Only what is listed above", "textures/items/emerald")
    .button("§0Force release input + camera\n§8Also ends countdown / cutscene freezes", "textures/items/feather")
    .button("§0Send to lobby (no Elo change)\n§8Duel ends without a winner", "textures/items/bed_red")
    .button("§0Back");
  const res = await showForm(admin, form);
  if (!res || res.canceled || res.selection === undefined || !guard()) return;
  const t = playerById(id);
  if (!t) return msg(admin, "§cThat player left.");
  if (res.selection === 0) {
    const done = fullRecover(t, admin.name);
    msg(admin, `§aRecovered ${t.name}${done.length ? `: §f${done.join("; ")}` : " §7(nothing was stuck; sent to the lobby)"}`);
  } else if (res.selection === 1) {
    const done = fixAllIssues(t, admin.name);
    msg(admin, done.length ? `§aFixed for ${t.name}: §f${done.join(", ")}` : `§7Nothing to fix for ${t.name}.`);
  } else if (res.selection === 2) {
    forceRelease(t, admin.name);
    msg(admin, `§aReleased ${t.name}'s input and camera.`);
  } else if (res.selection === 3) {
    sendHomeNoElo(t, admin.name);
    msg(admin, `§aSent ${t.name} to the lobby (no Elo change).`);
  } else return softlockMenu(admin, guard);
}

async function recoveryLogMenu(admin, guard) {
  const list = recoveryLog().slice().reverse();
  const body = list.length
    ? list
        .slice(0, 25)
        .map((e) => `§8${new Date(e.t).toISOString().slice(5, 16).replace("T", " ")} §f${e.n} §e${e.c} §7${e.d} §8(${e.by})`)
        .join("\n")
    : "§7No recoveries yet.";
  await showForm(admin, new ActionFormData().title("§lRecovery log").body(body).button("§0Back"));
  if (guard()) return softlockMenu(admin, guard);
}

/** Text list of known issue codes (docs / tests). */
export const ISSUE_CODES = Object.keys(ISSUES);
