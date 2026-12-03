// =============================================================================
//  V2.12 central player recovery.
//
//  ONE function puts a player back into a playable state, whatever left them
//  stuck. Every recovery path uses it: the respawn after a death (main.js),
//  the Victory Flash "send home" (flash.js), the softlock watchdog and every
//  admin recovery button / command (softlock.js, admin.js, /tpvp:recover).
//
//  V2.11 had several partial recoveries that each fixed one layer: "force
//  release" gave back Movement / Jump and cleared the camera, "send home"
//  teleported - but none of them cleared the Victory Flash state (window,
//  victim hold, busy flag = unhittable), the hidden HUD / overlay title, the
//  other input categories or the leftover freeze effects, and the respawn
//  path released nothing at all. A player could be teleported to the lobby
//  and still be frozen, and a delayed flash timer could freeze them again.
//
//  recoverPlayer(player, opts) does, in this order (idempotent, each step
//  guarded - one failing API call never stops the rest):
//    1. bumps the player's recovery generation: delayed holds / teleports
//       created before (Victory Flash victim hold, its window) do nothing,
//    2. optionally ends the activity WITHOUT Elo (duel = draw, practice,
//       Water Clutch, Ice Boat) - admin "send home" / full recovery,
//    3. Victory Flash: window, victim hold, scene, busy flag, overlay, HUD,
//    4. rank-up / event cutscene flag (kept only for a live exclusive scene
//       when opts.keepCutscene - those are never cut short),
//    5. input: every owned freeze released; admin recovery also forces ALL
//       input categories back on (camera, movement, jump, sneak, mount...),
//    6. camera released, title / action bar overlay cleared,
//    7. Spectator -> the right game mode (admin only), freeze effects removed,
//       dismounted (admin only),
//    8. stale session state: duel id, flash flag, spawn protection, last
//       attacker, title / HUD pauses, a death that never got its respawn,
//    9. optionally the lobby (sendToLobby: spawn point, lobby items).
//  Never touches Elo, stats, quests, cosmetics, vows or any saved profile.
// =============================================================================

import { GameMode, InputPermissionCategory } from "@minecraft/server";
import { session } from "./state.js";
import { now, isValid, msg } from "./util.js";
import { holdsOf, releaseInput, releaseAllInput, OWNERS } from "./inputlock.js";
import { inCutscene, cancelCutscene } from "./rankfx.js";
import { flashRecover } from "./flash.js";
import { duelOf, endDuel } from "./duels.js";
import { practiceLive, leavePractice } from "./practice.js";
import { clutchLive, leaveClutch } from "./clutch.js";
import { leaveIceBoat } from "./iceboat.js";
import { sendToLobby } from "./lobby.js";
import { bumpGen, forgetDeath, pendingDeath } from "./deathtrack.js";
import { logRecovery } from "./softlock.js";

/** Effects that freeze / blind / hide a player. A recovery removes them (kits re-add their own). */
export const FREEZE_EFFECTS = Object.freeze(["slowness", "levitation", "blindness", "darkness", "invisibility", "nausea", "mining_fatigue", "weakness"]);

/** Every input category the stable API knows (admin recovery switches all of them on). */
export function allInputCategories() {
  const C = InputPermissionCategory ?? {};
  return ["Camera", "Movement", "LateralMovement", "Sneak", "Jump", "Mount", "Dismount", "MoveForward", "MoveBackward", "MoveLeft", "MoveRight"].map((k) => C[k]).filter((v) => v !== undefined);
}

/** Pure: which steps a recovery runs for these options (tests + the admin report). */
export function recoveryPlan(opts = {}, state = {}) {
  const keepScene = !!opts.keepCutscene && !!state.inCutscene;
  return {
    endActivity: !!opts.endActivity,
    flash: true,
    cutscene: !keepScene,
    input: keepScene ? "all but the cutscene" : "all",
    forceCategories: !!opts.admin && !keepScene,
    camera: !keepScene && !opts.keepCamera,
    gameMode: !!opts.admin,
    effects: true,
    dismount: !!opts.admin,
    session: true,
    home: opts.home !== false,
  };
}

function step(done, label, fn) {
  try {
    const r = fn();
    if (r) done.push(typeof r === "string" ? r : label);
  } catch (e) {
    console.warn(`[TierPvP] recovery step '${label}' failed: ${e}`);
  }
}

/**
 * Make a player playable again.
 * @param {import("@minecraft/server").Player} player
 * @param {{by?:string, reason?:string, home?:boolean, admin?:boolean, endActivity?:boolean, keepCutscene?:boolean, keepCamera?:boolean, quiet?:boolean, log?:boolean}} [opts]
 *   by: who asked ("auto", "respawn", an admin name); admin: forced (all input
 *   categories, game mode, dismount); endActivity: leave the duel / practice /
 *   clutch / boat without Elo; keepCutscene: a live rank-up / event scene keeps
 *   playing (exclusive cutscenes are never cut short by an automatic path).
 * @returns {string[]} what was repaired
 */
export function recoverPlayer(player, opts = {}) {
  if (!isValid(player)) return [];
  const by = opts.by ?? "auto";
  const id = player.id;
  const s = session(player);
  const plan = recoveryPlan(opts, { inCutscene: inCutscene(player) });
  const done = [];
  bumpGen(id);

  // 2. activity (never rated)
  if (plan.endActivity) {
    step(done, "duel ended (no winner)", () => {
      const duel = duelOf(player);
      if (!duel || duel.state === "ended") return false;
      endDuel(duel, undefined, "admin recovery");
      return true;
    });
    step(done, "practice left", () => (s.mode === "practice" || practiceLive(id) ? (leavePractice(id, false), true) : false));
    step(done, "Water Clutch left", () => (s.mode === "clutch" || clutchLive(id) ? (leaveClutch(player, "admin"), true) : false));
    step(done, "Ice Boat left", () => (s.mode === "boat" ? (leaveIceBoat(player), true) : false));
  }

  // 3. Victory Flash (all of it)
  step(done, "flash", () => {
    const list = flashRecover(player);
    return list.length ? list.join(", ") : false;
  });

  // 4. cutscene flag
  if (plan.cutscene) step(done, "cutscene", () => (inCutscene(player) ? (cancelCutscene(id), true) : (cancelCutscene(id), false)));

  // 5. input
  step(done, "input", () => {
    let released;
    if (plan.cutscene) released = releaseAllInput(player);
    else {
      released = [];
      for (const h of holdsOf(id)) if (h.owner !== OWNERS.rankfx && h.owner !== OWNERS.cosmic && releaseInput(player, h.owner)) released.push(h);
    }
    return released.length ? `freezes released (${released.map((h) => h.owner).join(", ")})` : false;
  });
  if (plan.forceCategories) {
    step(done, "input categories", () => {
      let n = 0;
      for (const cat of allInputCategories()) {
        try {
          if (!player.inputPermissions.isPermissionCategoryEnabled(cat)) n++;
          player.inputPermissions.setPermissionCategory(cat, true);
        } catch {}
      }
      return n ? `${n} input categor${n === 1 ? "y" : "ies"} switched back on` : false;
    });
  }

  // 6. camera + screen
  if (plan.camera) {
    step(done, "camera", () => {
      player.camera.clear();
      return false; // always done; not worth a log line on its own
    });
  }
  step(done, "screen", () => {
    try {
      player.onScreenDisplay.setActionBar("");
    } catch {}
    return false;
  });

  // 7. game mode / effects / riding
  if (plan.gameMode) {
    step(done, "game mode", () => {
      const gm = player.getGameMode();
      if (gm !== GameMode.Spectator) return false;
      const lobbyish = plan.home || s.mode === "lobby" || s.mode === "afk" || s.mode === "boat";
      player.setGameMode(lobbyish ? GameMode.Adventure : GameMode.Survival);
      return "Spectator -> playable game mode";
    });
  }
  step(done, "effects", () => {
    const removed = [];
    for (const e of FREEZE_EFFECTS) {
      try {
        if (player.getEffect(e)) {
          player.removeEffect(e);
          removed.push(e);
        }
      } catch {}
    }
    try {
      const r = player.getEffect("resistance");
      if (r && r.amplifier >= 4 && s.mode !== "duel") {
        player.removeEffect("resistance");
        removed.push("resistance");
      }
    } catch {}
    return removed.length ? `effects removed (${removed.join(", ")})` : false;
  });
  if (plan.dismount) {
    step(done, "dismount", () => {
      const ride = player.getComponent("minecraft:riding")?.entityRidingOn;
      if (!ride) return false;
      ride.getComponent("minecraft:rideable")?.ejectRider(player);
      return "dismounted";
    });
  }

  // 8. stale session state
  step(done, "session", () => {
    const t = now();
    const stale = [];
    if (s.duelId !== undefined && !duelOf(player)) {
      s.duelId = undefined;
      stale.push("duel id");
    }
    if ((s.protectedUntil ?? 0) > t + 20 * 30) {
      s.protectedUntil = 0;
      stale.push("spawn protection");
    }
    s.flashUntil = undefined;
    s.lastAttacker = undefined;
    s.titleBusyUntil = 0;
    s.hudHoldUntil = 0;
    if (opts.admin && (s.formsOpen ?? 0) > 0) {
      s.formsOpen = 0;
      stale.push("form counter");
    }
    if (pendingDeath(id)) {
      forgetDeath(id); // they are here and alive: that death is over
      stale.push("unfinished death");
    }
    return stale.length ? `stale state cleared (${stale.join(", ")})` : false;
  });

  // 9. lobby
  if (plan.home) step(done, "lobby", () => (sendToLobby(player, true), false));

  if (opts.log !== false && (done.length || by !== "respawn")) {
    try {
      logRecovery(player, "RECOVER", `${opts.reason ?? "recovery"}: ${done.join("; ") || "nothing stuck"}`.slice(0, 120), by);
    } catch {}
  }
  if (!opts.quiet) msg(player, "§eYou were recovered: input, camera, screen and game state are back to normal. §7No Elo or stats changed.");
  return done;
}

/**
 * The player died but never respawned (the server still sees them dead or
 * half dead - nothing above can fix that). Make them die cleanly once: with
 * doImmediateRespawn they respawn at once and the respawn path recovers
 * them. This death is never counted (no Elo, no stats): combat.js skips it.
 * @returns {boolean} tried
 */
export function forceRespawn(player, by = "auto") {
  if (!isValid(player)) return false;
  const s = session(player);
  forgetDeath(player.id);
  s.recoveryKill = now();
  s.mode = "lobby";
  s.arenaId = undefined;
  s.duelId = undefined;
  let ok = false;
  try {
    ok = player.kill();
  } catch {}
  logRecovery(player, "FORCE_RESPAWN", ok ? "died without respawning - clean respawn forced (not counted)" : "clean respawn could not be forced", by);
  return ok;
}
