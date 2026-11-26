// =============================================================================
//  Tier PvP — entry point
//  Java-style PvP tier server for Minecraft Education 26.32 (Bedrock engine
//  1.26.3x) using ONLY stable Script API modules:
//    @minecraft/server 2.6.0, @minecraft/server-ui 2.0.0
//  No Beta APIs / experiments, no graphics.pbr.
// =============================================================================
import { world, system, InputPermissionCategory } from "@minecraft/server";
import { registerCommands } from "./commands.js";
import { initArenaState, isLobbyBuilt, inLobby } from "./arenas.js";
import { session, dropSession } from "./state.js";
import { profileOf, ensureObjectives, refreshSidebar } from "./data.js";
import { sendToLobby, updateNameTag, updateAllNameTags, updateHealthScores, refreshHolograms } from "./lobby.js";
import { setupWorld, applyGameRules, setupRunning } from "./setup.js";
import { forfeit, matchmakingTick, duelTick } from "./duels.js";
import { onFfaQuit } from "./ffa.js";
import { tierForElo, tierLabel } from "./tiers.js";
import { msg } from "./util.js";
// Side-effect modules (event subscriptions):
import "./combat.js";
import "./protection.js";

// ---- commands (must be registered during startup) ---------------------------
system.beforeEvents.startup.subscribe((ev) => {
  try {
    registerCommands(ev.customCommandRegistry);
  } catch (e) {
    console.warn(`[TierPvP] command registration failed: ${e}`);
  }
});

// ---- init --------------------------------------------------------------------
let initialised = false;
function init() {
  if (initialised) return;
  initialised = true;
  initArenaState();
  ensureObjectives();
  applyGameRules();
  if (!isLobbyBuilt()) console.log("[TierPvP] First run in this world: building lobby and arenas...");
  // Builds anything missing (first run, or after a config/version change) and
  // keeps spawn loaded so the leaderboards stay alive.
  setupWorld(false);
  for (const p of world.getAllPlayers()) onJoin(p, true);
  console.log(`[TierPvP] loaded (Script API stable). ${world.getAllPlayers().length} player(s) online.`);
}
world.afterEvents.worldLoad.subscribe(() => init());
system.runTimeout(() => init(), 20);

function onJoin(player, reload = false) {
  const s = session(player);
  s.mode = "lobby";
  s.duelId = undefined;
  s.queueKit = undefined;
  const p = profileOf(player);
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, true);
  } catch {}
  if (isLobbyBuilt() || inLobby(player.location)) sendToLobby(player, true);
  updateNameTag(player);
  if (!reload) {
    const t = tierForElo(p.elo);
    msg(player, `§fWelcome, §e${player.name}§f! Your tier: ${tierLabel(t)} §7(${p.elo} Elo)`);
    msg(player, "§7Use the §bsword§7 for Duels, the §aaxe§7 for FFA, or type §e/duel <name>§7.");
    msg(player, "§7Chat with your tier shown: §e/c <message>");
    if (!isLobbyBuilt()) msg(player, "§eThe server is building its maps for the first time. This takes about a minute...");
  }
}

world.afterEvents.playerSpawn.subscribe((ev) => {
  const player = ev.player;
  if (ev.initialSpawn) {
    system.runTimeout(() => onJoin(player), 5);
  } else {
    // Respawn after a death (doImmediateRespawn) -> back to spawn, clean.
    system.run(() => sendToLobby(player, true));
  }
});

world.afterEvents.playerLeave.subscribe((ev) => {
  const s = session(ev.playerId);
  if (s.mode === "duel" || s.duelId !== undefined) forfeit(ev.playerId, "disconnect");
  else if (s.mode === "ffa") onFfaQuit(ev.playerId, ev.playerName, s);
  dropSession(ev.playerId);
});

// ---- timers ----------------------------------------------------------------
system.runInterval(() => {
  matchmakingTick();
  duelTick();
}, 20);

system.runInterval(() => updateHealthScores(), 10);

system.runInterval(() => {
  refreshHolograms();
  refreshSidebar();
}, 20 * 30);

system.runInterval(() => {
  updateAllNameTags();
  // Re-assert scoreboard objectives in case an admin removed them.
  ensureObjectives();
  // If lobby is not built yet and setup is idle (e.g. first build failed), retry.
  if (!isLobbyBuilt() && !setupRunning()) setupWorld(false);
}, 20 * 15);

