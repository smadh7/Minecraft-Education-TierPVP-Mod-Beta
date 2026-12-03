// =============================================================================
//  Tier PvP — entry point
//  Java-style PvP tier server for Minecraft Education 26.32 (Bedrock engine
//  1.26.3x) using ONLY stable Script API modules:
//    @minecraft/server 2.6.0, @minecraft/server-ui 2.0.0
//  No Beta APIs / experiments, no graphics.pbr.
// =============================================================================
import { noteSpawn, forgetDeath } from "./deathtrack.js";
import { recoverPlayer } from "./recovery.js";
import "./antisustain.js"; // V2.12 Combo kit anti-sustain
import { world, system } from "@minecraft/server";
import { giveLobbyItems, purgeFightItems } from "./kitapply.js";
import { registerCommands } from "./commands.js";
import { initArenaState, isLobbyBuilt, inLobby } from "./arenas.js";
import { session, dropSession } from "./state.js";
import { profileOf, ensureObjectives, refreshSidebar, save } from "./data.js";
import { CONFIG } from "./config.js";
import { sendToLobby, updateNameTag, updateAllNameTags, updateHealthScores, refreshHolograms } from "./lobby.js";
import { setupWorld, applyGameRules, setupRunning } from "./setup.js";
import { forfeit, matchmakingTick, duelTick, activeDuelCount, totalQueued } from "./duels.js";
import { onFfaQuit, ffaCount } from "./ffa.js";
import { setLobbyCounters, refreshNpcs, refreshLiveHolograms } from "./lobby.js";
import { leavePractice, activePracticeCount, respawnInPractice } from "./practice.js";
import { handleLogout } from "./logout.js";
import { cancelCutscene } from "./rankfx.js";
import { joinInputCleanup, forgetInput } from "./inputlock.js";
import { logRecovery } from "./softlock.js";
import "./playtime.js";
import { fireArenaExit } from "./hooks.js";
import { restoreSavedJournal } from "./kitrules.js";
import { tierOf, tierLabel, LEGACY_LABEL_BY_RANK } from "./tiers.js";
import { msg, isValid } from "./util.js";
// Side-effect modules (event subscriptions):
import "./combat.js";
import "./protection.js";
import "./events.js";
// V2.4: quests, Victory Flashes, secret buttons, lobby menus.
import { questJoinCheck } from "./quests.js";
import { flashJoinCleanup, flashStartupSweep, setFlashSendHome } from "./flash.js";
import { victimHeld } from "./v24hooks.js";
import { refreshSecretButtons } from "./buttons.js";
import { refreshDynamicTitles } from "./titlefx.js";
import "./companion.js";
import "./corners.js"; // V2.8 lobby corners
import "./vows.js"; // V2.8 Binding Vows
import { clutchPlayerGone } from "./clutch.js";
import "./annex.js";
// V2.7: killstreaks, kit perks, trails + celebrations.
import "./streaks.js";
import "./perks.js";
import "./fx.js";
// V2.8: BUILD / DEV roles (build mode loop).
import "./roles.js";
import "./cartpvp.js"; // V2.8 Cart PvP cart cleanup
import "./mapfog.js"; // V2.8 map fog (The End Dimension)
import "./iceboat.js"; // 2.9 Ice Boat Racing (isolated attraction)
import "./deathnote.js"; // V2.12 ADMIN Death Note item
import { tsaOnJoin } from "./tsa.js"; // V2.13 TEMP SUBSTITUTE ADMIN

setLobbyCounters({ ffaCount, activeDuels: activeDuelCount, queued: totalQueued, practicing: activePracticeCount });
// V2.12: a held / watching victim goes home through the central recovery
// (every freeze + stale state cleared); the camera is left to the flash's own
// end fade (it releases it under the black screen).
setFlashSendHome((p) => recoverPlayer(p, { by: "flash", reason: "flash over", home: true, keepCutscene: true, keepCamera: true, quiet: true, log: false }));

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
  restoreSavedJournal(); // Trapper changes left over from a crash / restart
  ensureObjectives();
  applyGameRules();
  if (!isLobbyBuilt()) console.log("[TierPvP] First run in this world: building lobby and arenas...");
  // Builds anything missing (first run, or after a config/version change) and
  // keeps spawn loaded so the leaderboards stay alive.
  setupWorld(false);
  flashStartupSweep(); // V2.4: a restart in the middle of a Victory Flash
  for (const p of world.getAllPlayers()) onJoin(p, true);
  system.runTimeout(() => refreshNpcs(), 100);
  system.runTimeout(() => refreshSecretButtons(), 140);
  system.runTimeout(() => refreshDynamicTitles(), 60);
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
  if (p.settings?.animal) s.animal = p.settings.animal;
  // V2.8: releases a freeze WE left behind (restart / disconnect mid-countdown
  // or cutscene) - never a freeze a teacher / another add-on set on purpose.
  const lock = joinInputCleanup(player);
  if (lock === "released") logRecovery(player, "join-input", "input given back after a restart / disconnect while frozen");
  flashJoinCleanup(player); // V2.4: camera / movement after a disconnect or restart mid-flash
  if (isLobbyBuilt() || inLobby(player.location)) sendToLobby(player, true);
  else {
    // V2.2: the lobby is still (re)building (first run / lobby update): they
    // are moved to spawn when it is done, but their inventory is cleaned
    // NOW, so nothing from a fight before the restart (a Trapper's lava
    // bucket...) survives a disconnect / restart.
    giveLobbyItems(player);
    system.runTimeout(() => purgeFightItems(player, true), 20);
  }
  questJoinCheck(player); // V2.4: rewards of completed quests are granted (exactly once)
  updateNameTag(player);
  if (!reload) {
    const t = tierOf(p);
    msg(player, `§fWelcome, §e${player.name}§f! Your tier: ${tierLabel(t)} §7(${p.elo} Elo)`);
    if (p.placed === false) msg(player, `§7Placement: §f${p.kills}§7/${CONFIG.elo.placementKills} kills. Your tier appears after placement.`);
    if (!p.seenV21) {
      p.seenV21 = true;
      save(p);
      msg(player, "§6TierPvP V2.1: §7the tier ladder moved down (LT5 now starts at §f900§7). All your stats were kept - nobody lost a tier.");
    }
    if (!p.seenV22) {
      p.seenV22 = true;
      save(p);
      msg(player, "§6TierPvP V2.2: §7your stats bar is now at the §ftop§7 of the screen. Hide/show it with the §bspyglass§7, §e/hud§7 or Help & Settings.");
    }
    if (!p.seenV24) {
      p.seenV24 = true;
      save(p);
      msg(player, "§6TierPvP V2.4: §7Mace variants, a kit §flayout editor§7, §equests§7, titles and §dVictory Flashes§7 (SNEAK right after a kill). Open the §6Quests & Cosmetics§7 book in your hotbar or type §e/quest§7.");
    }
    if (!p.seenV23) {
      p.seenV23 = true;
      save(p);
      msg(player, "§6TierPvP V2.3: §7random §eFFA events§7 every 5-10 minutes - NUKE, Murderer, Sniper, Floor is Lava, Warden Bobby, Bounty and the §dCosmic Transformation§7. Never in duels.");
    }
    if (!p.seenV25) {
      p.seenV25 = true;
      save(p);
      msg(player, "§6TierPvP V2.5: §7the §bAnnex§7 is open - walk through the two §bnew gates§7 in the south wall. §bWATER CLUTCH§7 (one bucket, one drop, own rating: §a+5§7 / §c-20§7), a never-rated training tower, 3 parkour routes, the Sky Deck, a cosmetic showcase and a few secrets. §e/wc§7, §e/wctrain§7, §e/parkour");
    }
    if (!p.seenV27) {
      p.seenV27 = true;
      save(p);
      msg(player, "§6TierPvP V2.7: §75 new kits with §2passive perks§7 (Assassin, Paladin, Berserker, Tidecaller, Ranger), §6killstreaks§7 with milestones, 13 new §equests§7, new titles, lobby §btrails§7 and win §ecelebrations§7 (book > Cosmetics).");
    }
    if (!p.seenV28) {
      p.seenV28 = true;
      save(p);
      // V2.8: the ladder was relabelled (positions, Elo, titles unchanged).
      const t28 = tierOf(p);
      const old = LEGACY_LABEL_BY_RANK[t28.rank];
      const yours = old && old !== t28.id ? ` §7Yours: §f${old} §7-> ${tierLabel(t28)}§7 (same Elo, same position).` : "";
      msg(player, `§6TierPvP V2.8: §7the tier ladder is now §fLT5 < LT4 < LT3 < LT2 < LT1 < HT5 < ... < HT1 < GT2 < GT1§7 (two new Grand tiers on top). Nobody moved up or down.${yours}`);
      msg(player, "§6TierPvP V2.8: §7new maps §fThe Sift§7, §fOcean Island§7, §fThe End§7; the §cCART PVP§7 kit (§fExtra Kits§7); 8 new FFA events; §6KING OF VOWS§7 and two new lobby corners; new pets and the §fTRAIN CHOKE§7 flash. Spawn protection is now §f5s§7 everywhere.");
    }
    if (!p.seenV291) {
      p.seenV291 = true;
      save(p);
      msg(player, "§6TierPvP V2.9.1: §7the new §bTHE SIFT§7 map (the copper map is now §6COPPER DIMENSION§7), a much bigger §3Ocean Island§7, §5CHAOS§7 now runs §fevery event§7 in phases, the §4KING OF VOWS§7 shrine, Ice Boat §aEASY§7 / §eMEDIUM§7 / §cHARD§7, and Water Clutch water no longer vanishes.");
    }
    msg(player, "§7Use the §bsword§7 for Duels, the §aaxe§7 for FFA, the §dnetherite sword§7 for Practice, or click an NPC.");
    msg(player, "§7Chat with your tier shown: §e/c <message>");
    if (!isLobbyBuilt()) msg(player, "§eThe server is building its maps for the first time. This takes about a minute...");
  }
}

world.afterEvents.playerSpawn.subscribe((ev) => {
  const player = ev.player;
  noteSpawn(player.id); // V2.12: the death (if any) is complete
  if (ev.initialSpawn) {
    system.runTimeout(() => onJoin(player), 5);
    system.runTimeout(() => isValid(player) && tsaOnJoin(player), 6); // V2.13
  } else {
    // Respawn after a death (doImmediateRespawn): practice -> back into the
    // pit for the next round; everything else -> back to spawn, clean.
    system.run(() => {
      if (!isValid(player)) return;
      if (session(player).mode === "practice" && respawnInPractice(player)) return;
      if (victimHeld(player)) return; // V2.4: watching the killer's Victory Flash first
      // V2.12: the full recovery, not only a teleport: every freeze, flash
      // state, camera, hidden HUD and stale match reference from the life that
      // just ended is cleared (V2.11 only teleported - the softlock). A live
      // exclusive cutscene keeps playing.
      recoverPlayer(player, { by: "respawn", reason: "respawn", home: true, keepCutscene: true, quiet: true });
    });
  }
});

world.afterEvents.playerLeave.subscribe((ev) => {
  const s = session(ev.playerId);
  forgetDeath(ev.playerId); // V2.12: a death left unfinished by a disconnect ends with the session (the rejoin is a fresh spawn)
  cancelCutscene(ev.playerId);
  forgetInput(ev.playerId); // V2.8: their holds end with them (the join cleanup fixes the engine flags)
  let logged = false;
  try {
    logged = handleLogout(ev.playerId, ev.playerName, s); // in combat -> combat-log defeat (+loot)
  } catch (e) {
    console.warn(`[TierPvP] combat-log handling failed: ${e}`);
  }
  if (!logged) {
    if (s.mode === "duel" || s.duelId !== undefined) forfeit(ev.playerId, "disconnect");
    else if (s.mode === "ffa") onFfaQuit(ev.playerId, ev.playerName, s);
  }
  if (s.mode === "practice") leavePractice(ev.playerId, false);
  // V2.5 Water Clutch: queue / match / training (a leave after the drop = a miss, before = unrated).
  clutchPlayerGone(ev.playerId);
  // Disconnect / combat log: remove their mobs and restore Trapper changes.
  if (s.arenaId) fireArenaExit({ playerId: ev.playerId, playerName: ev.playerName, arenaId: s.arenaId, kitId: s.kitId, reason: "leave" });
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
  refreshNpcs();
}, 20 * 30);

system.runInterval(() => refreshLiveHolograms(), 20 * 3);

system.runInterval(() => {
  updateAllNameTags();
  // Re-assert scoreboard objectives in case an admin removed them.
  ensureObjectives();
  // If lobby is not built yet and setup is idle (e.g. first build failed), retry.
  if (!isLobbyBuilt() && !setupRunning()) setupWorld(false);
}, 20 * 15);

