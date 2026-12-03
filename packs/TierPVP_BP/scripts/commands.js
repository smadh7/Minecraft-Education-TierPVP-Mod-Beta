// =============================================================================
//  Custom slash commands (stable CustomCommandRegistry).
//  Registered as tpvp:<name>; Minecraft also registers the short alias, so
//  players can simply type /duel, /accept, /ffa, /spawn ...
//  Command callbacks run in read-only mode, so all work is deferred with
//  system.run().
// =============================================================================
import { world, system, Player, CommandPermissionLevel, CustomCommandParamType, CustomCommandStatus } from "@minecraft/server";
import { KIT_IDS, FFA_KITS, getKit } from "./kits.js";
import { MAP_IDS } from "./maps.js";
import { session } from "./state.js";
import { msg, isAdmin, sound } from "./util.js";
import { sendToLobby, toggleHud } from "./lobby.js";
import { joinFfa, isTagged } from "./ffa.js";
import { sendRequest, acceptRequest, denyRequest, joinQueue, leaveQueue, forfeit } from "./duels.js";
import { duelMenu, ffaMenu, challengeMenu, showProfileOf, profileMenu, tierLadderForm, pickKit, practiceMenu } from "./ui.js";
import { leavePractice } from "./practice.js";
import { leaveClutch, leaveClutchQueue, clutchMenu, trainMenu, startTraining, joinClutchQueue, isClutchQueued } from "./clutch.js";
import { parkourMenu, quitParkour, parkourTimesText } from "./annex.js";
import { toggleAfk, leaveAfk } from "./afk.js";
import { tsaPanel, mayTsa } from "./tsa.js";
import { adminPanel, canAdmin, pickProfile, confirmEloEdit, confirmReset, eventsMenu } from "./admin.js";
import { playtimeSeconds, playtimeOfName } from "./playtime.js";
import { fmtDurationLong } from "./format.js";
import { profileBadge } from "./titles.js";
import { profileOf, save, topByElo, topByKit } from "./data.js";
import { tierOf, kitTierOf, tierBadge } from "./tiers.js";
import { setupWorld } from "./setup.js";
import { updateNameTag, requestLeaderboardRefresh } from "./lobby.js";
import { exportMenu, importMenu } from "./transferui.js";
import { QUEST_IDS, questById } from "./questlogic.js";
import { startQuestFor, cancelQuestFor, progressText, questListText } from "./quests.js";
import { questMenu, layoutsMenu, toggleQuestHud } from "./v24ui.js";
import { finishInventoryEdit } from "./layout.js";
import { dataCheck } from "./datadiag.js";
import { softlockMenu, playerRecoveryMenu, fullRecover } from "./softlock.js";
import { recoverPlayer } from "./recovery.js";
import { inCutscene } from "./rankfx.js";
import { pendingDeath } from "./deathtrack.js";
import { buildPanel, exitBuild } from "./roles.js";
import { devCommand } from "./devpanel.js";
import { modPanel } from "./modpanel.js";
import { openKitLab } from "./customkits.js";
import { skipFlash } from "./flash.js";
import { skipAllowed } from "./flashfx.js";
import { leaveIceBoat, iceBoatMenu } from "./iceboat.js";
import { effectCommand } from "./effectcmd.js";

const OK = { status: CustomCommandStatus.Success };
const CHAT_COOLDOWN_TICKS = 20;

/** Join chat words, strip formatting codes players could abuse, cap length. */
export function formatChat(parts) {
  return parts
    .filter((w) => typeof w === "string" && w.length > 0)
    .join(" ")
    .replace(/§./g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}
const fail = (message) => ({ status: CustomCommandStatus.Failure, message });

/** Wrap a handler: resolve the calling player, defer to a writable tick. */
function playerCmd(fn) {
  return (origin, ...args) => {
    const src = origin.initiator ?? origin.sourceEntity;
    if (!(src instanceof Player)) return fail("Only players can use this command.");
    system.run(() => {
      try {
        const r = fn(src, ...args);
        if (r && typeof r.catch === "function") r.catch((e) => console.warn(`[TierPvP] command error: ${e}`));
      } catch (e) {
        console.warn(`[TierPvP] command error: ${e}`);
      }
    });
    return OK;
  };
}

/** @param {import("@minecraft/server").CustomCommandRegistry} reg */
export function registerCommands(reg) {
  reg.registerEnum("tpvp:kit", KIT_IDS);
  reg.registerEnum("tpvp:map", ["random", ...MAP_IDS]);
  reg.registerEnum("tpvp:ffamap", MAP_IDS);

  const any = CommandPermissionLevel.Any;
  const admin = CommandPermissionLevel.GameDirectors;
  const P = (name, type, _optional = true) => ({ name, type });
  const def = (name, description, opts = {}) => ({ name: `tpvp:${name}`, description, permissionLevel: opts.perm ?? any, cheatsRequired: false, mandatoryParameters: opts.req ?? [], optionalParameters: opts.opt ?? [] });

  // ---- player commands -----------------------------------------------------
  reg.registerCommand(
    def("duel", "Challenge a player to a duel (or open the duel menu).", {
      opt: [P("player", CustomCommandParamType.PlayerSelector), P("tpvp:kit", CustomCommandParamType.Enum), P("tpvp:map", CustomCommandParamType.Enum)],
    }),
    playerCmd(async (player, targets, kit, map) => {
      const target = Array.isArray(targets) ? targets.find((t) => t.id !== player.id) : undefined;
      if (!target) return duelMenu(player);
      if (!kit) return challengeMenu(player, target);
      sendRequest(player, target, kit, map ?? "random");
    })
  );

  reg.registerCommand(
    def("accept", "Accept a duel request.", { opt: [P("player", CustomCommandParamType.String)] }),
    playerCmd((player, from) => acceptRequest(player, from))
  );
  reg.registerCommand(
    def("deny", "Deny a duel request.", { opt: [P("player", CustomCommandParamType.String)] }),
    playerCmd((player, from) => denyRequest(player, from))
  );

  reg.registerCommand(
    def("queue", "Join the ranked duel queue for a kit.", { opt: [P("tpvp:kit", CustomCommandParamType.Enum)] }),
    playerCmd(async (player, kit) => {
      if (!kit) kit = await pickKit(player, "§lRanked Queue");
      if (kit) joinQueue(player, kit);
    })
  );
  reg.registerCommand(def("leave", "Leave the duel queue."), playerCmd((player) => leaveQueue(player)));

  reg.registerCommand(
    def("ffa", "Join Free For All.", { opt: [P("tpvp:ffamap", CustomCommandParamType.Enum), P("tpvp:kit", CustomCommandParamType.Enum)] }),
    playerCmd(async (player, map, kit) => {
      if (!map) return ffaMenu(player);
      if (!kit) kit = await pickKit(player, "§lFFA Kit", FFA_KITS);
      if (kit) joinFfa(player, map, kit);
    })
  );

  const toSpawn = playerCmd((player) => {
    const s = session(player);
    if (s.mode === "afk") return leaveAfk(player);
    if (s.mode === "ffa" && isTagged(player)) return msg(player, "§cYou can't leave while in combat!");
    if (s.mode === "duel" || s.duelId !== undefined) {
      forfeit(player.id, "forfeit");
      return;
    }
    if (s.mode === "practice") {
      leavePractice(player.id, true);
      return;
    }
    if (s.mode === "clutch") {
      leaveClutch(player, "spawn");
      return;
    }
    if (s.mode === "build") {
      exitBuild(player);
      return;
    }
    if (s.mode === "boat") {
      leaveIceBoat(player, "§7Left Ice Boat Racing.");
      return;
    }
    leaveQueue(player, true);
    leaveClutchQueue(player, true);
    sendToLobby(player);
  });
  reg.registerCommand(def("spawn", "Return to spawn (forfeits an active duel)."), toSpawn);
  reg.registerCommand(def("hub", "Return to spawn (forfeits an active duel)."), toSpawn);
  // V2.10: skip YOUR view of the Victory Flash that is playing (fallback for the JUMP / SNEAK skip).
  reg.registerCommand(
    def("skip", "Skip your view of the Victory Flash playing right now (only yours; never a cutscene)."),
    playerCmd((player) => {
      if (skipFlash(player)) return;
      // V2.11: say why when the player turned skipping off themselves.
      if (!skipAllowed(profileOf(player))) msg(player, "§7Skipping is OFF in your settings (§fALLOW SKIPPING VICTORY FLASHES§7) - Victory Flashes play to the end.");
      else msg(player, "§7Nothing to skip right now.");
    })
  );
  reg.registerCommand(
    def("afk", "Go to (or leave) the protected AFK garden. Not usable in combat."),
    playerCmd((player) => toggleAfk(player))
  );
  reg.registerCommand(
    def("hud", "Show or hide your stats bar (rank, Elo, K/D) at the top of the screen. Saved for you."),
    playerCmd((player) => {
      const on = toggleHud(player);
      msg(player, `§7Stats HUD ${on ? "§aon" : "§coff"}§7.`);
    })
  );

  reg.registerCommand(
    def("stats", "Show your (or another player's) profile.", { opt: [P("player", CustomCommandParamType.String)] }),
    playerCmd((player, name) => (name ? showProfileOf(player, name) : profileMenu(player)))
  );

  reg.registerCommand(
    def("leaderboard", "Show the top players (overall or per kit).", { opt: [P("tpvp:kit", CustomCommandParamType.Enum)] }),
    playerCmd((player, kit) => {
      const list = kit ? topByKit(kit) : topByElo();
      player.sendMessage(`§6§l${kit ? getKit(kit).name : "Overall"} Leaderboard`);
      if (list.length === 0) player.sendMessage("§7Nobody yet!");
      list.forEach((p, i) => {
        const elo = kit ? p.kits[kit].e : p.elo;
        player.sendMessage(`§7#${i + 1} ${tierBadge(kit ? kitTierOf(p, elo) : tierOf(p))} §f${p.name} §7- §e${elo}`);
      });
    })
  );

  reg.registerCommand(def("tiers", "Show the tier ladder."), playerCmd((player) => tierLadderForm(player)));

  // ---- V2.4: quests + kit layouts ---------------------------------------------
  reg.registerEnum("tpvp:questaction", ["start", "progress", "cancel", "list", "hud"]);
  reg.registerEnum("tpvp:questid", QUEST_IDS.filter((id) => !questById(id)?.secret));
  reg.registerCommand(
    def("quest", "Quests: /quest (book), /quest start <id>, /quest progress, /quest cancel, /quest list, /quest hud.", {
      opt: [P("tpvp:questaction", CustomCommandParamType.Enum), P("tpvp:questid", CustomCommandParamType.Enum)],
    }),
    playerCmd((player, action, id) => {
      const p = profileOf(player);
      if (!action) return session(player).mode === "lobby" ? questMenu(player) : msg(player, progressText(p));
      if (action === "start") {
        if (!id) return msg(player, `§7Quests:\n${questListText(p)}\n§7Use §e/quest start <id>§7.`);
        return startQuestFor(player, id);
      }
      if (action === "cancel") return cancelQuestFor(player);
      if (action === "list") return player.sendMessage(`§6§lQuests\n${questListText(p)}`);
      if (action === "hud") {
        const on = toggleQuestHud(player);
        return msg(player, `§7Quest tracker ${on ? "§aon" : "§coff"}§7.`);
      }
      return player.sendMessage(progressText(p));
    })
  );
  reg.registerEnum("tpvp:layoutaction", ["edit", "done"]);
  reg.registerCommand(
    def("layout", "Kit layout editor: /layout (menu), /layout done (save + finish the drag & drop editor).", { opt: [P("tpvp:layoutaction", CustomCommandParamType.Enum)] }),
    playerCmd((player, action) => (action === "done" ? finishInventoryEdit(player) : layoutsMenu(player)))
  );

  reg.registerCommand(def("practice", "Practice against AI opponents (never changes Elo)."), playerCmd((player) => practiceMenu(player)));
  reg.registerCommand(def("iceboat", "Ice Boat Racing: race the frozen track (never changes Elo)."), playerCmd((player) => iceBoatMenu(player)));

  // ---- V2.5: Water Clutch + lobby parkour ------------------------------------
  reg.registerEnum("tpvp:wcaction", ["join", "leave", "train"]);
  reg.registerCommand(
    def("wc", "Water Clutch (separate rating): /wc (menu), /wc join, /wc leave, /wc train. /spawn leaves a drop.", { opt: [P("tpvp:wcaction", CustomCommandParamType.Enum)] }),
    playerCmd((player, action) => {
      if (action === "join") return joinClutchQueue(player);
      if (action === "leave") return leaveClutchQueue(player) || msg(player, "§7You are not in the Water Clutch queue.");
      if (action === "train") return trainMenu(player);
      if (session(player).mode === "lobby" && isClutchQueued(player.id)) return leaveClutchQueue(player);
      return clutchMenu(player);
    })
  );
  reg.registerCommand(
    def("wctrain", "Water Clutch training tower (never rated): /wctrain [height].", { opt: [P("height", CustomCommandParamType.Integer)] }),
    playerCmd((player, height) => (typeof height === "number" ? startTraining(player, height) : trainMenu(player)))
  );
  reg.registerEnum("tpvp:pkaction", ["quit", "times"]);
  reg.registerCommand(
    def("parkour", "Lobby parkour (3 routes): /parkour (menu), /parkour quit, /parkour times.", { opt: [P("tpvp:pkaction", CustomCommandParamType.Enum)] }),
    playerCmd((player, action) => (action === "quit" ? quitParkour(player, true) : action === "times" ? msg(player, parkourTimesText(profileOf(player))) : parkourMenu(player)))
  );

  reg.registerCommand(
    def("playtime", "Show your (or another player's) total playtime.", { opt: [P("player", CustomCommandParamType.String)] }),
    playerCmd((player, name) => {
      if (!name) return msg(player, `§fYour playtime: §b${fmtDurationLong(playtimeSeconds(player.id))}`);
      const r = playtimeOfName(name);
      if (!r) return msg(player, `§cNo player found named '${name}'.`);
      msg(player, `§f${r.name}§7's playtime: §b${fmtDurationLong(r.seconds)}`);
    })
  );

  // Tiered chat. Stable Script API cannot rewrite normal chat (that needs the
  // Beta-only chatSend event), so /c broadcasts "[HT3] Name: message".
  // Each word is a String parameter (8 max); quoted text also works.
  const words = ["message", "w2", "w3", "w4", "w5", "w6", "w7", "w8"].map((n) => P(n, CustomCommandParamType.String));
  reg.registerCommand(
    def("c", "Chat with your tier shown, e.g. /c gg well played", { req: words.slice(0, 1), opt: words.slice(1) }),
    playerCmd((player, ...parts) => {
      const text = formatChat(parts);
      if (!text) return;
      const s = session(player);
      const t = system.currentTick;
      if (t - (s.lastChatTick ?? -100) < CHAT_COOLDOWN_TICKS) return msg(player, "§cSlow down a little!");
      s.lastChatTick = t;
      world.sendMessage(`${profileBadge(profileOf(player), tierOf(profileOf(player)))} §f${player.name}§7: §f${text}`);
    })
  );

  // ---- admin commands ------------------------------------------------------
  reg.registerCommand(
    def("setup", "[Admin] Build / rebuild the lobby and all arenas.", { perm: admin, opt: [P("force", CustomCommandParamType.Boolean)] }),
    playerCmd((player, force) => {
      if (!isAdmin(player)) return msg(player, "§cAdmins only.");
      msg(player, `§eStarting setup${force ? " (full rebuild)" : ""}...`);
      setupWorld(!!force);
    })
  );

  // Admin Elo commands (V2.2): MADHUP only (checked server-side), work on
  // saved profiles so the player may be offline, always confirm first.
  // Names with spaces need quotes: /setelo "Some Name" 1200
  reg.registerCommand(
    def("setelo", "[Admin] Set a player's overall Elo (online or offline). Asks for confirmation.", { req: [P("player", CustomCommandParamType.String, false), P("elo", CustomCommandParamType.Integer, false)] }),
    playerCmd(async (player, name, elo) => {
      if (!canAdmin(player)) return msg(player, "§cOnly the admin (MADHUP) can change Elo.");
      const id = await pickProfile(player, name);
      if (id) await confirmEloEdit(player, id, "set", elo, undefined);
    })
  );

  reg.registerCommand(
    def("addelo", "[Admin] Add to (or, with a negative number, subtract from) a player's overall Elo. Asks for confirmation.", { req: [P("player", CustomCommandParamType.String, false), P("amount", CustomCommandParamType.Integer, false)] }),
    playerCmd(async (player, name, amount) => {
      if (!canAdmin(player)) return msg(player, "§cOnly the admin (MADHUP) can change Elo.");
      if (!amount) return msg(player, "§cThe amount must not be 0. Use a negative number to subtract, e.g. /addelo Steve -50");
      const id = await pickProfile(player, name);
      if (id) await confirmEloEdit(player, id, amount < 0 ? "sub" : "add", Math.abs(amount), undefined);
    })
  );

  reg.registerCommand(
    def("resetstats", "[Admin] Reset a player's stats (online or offline; playtime is kept). Asks for confirmation.", { req: [P("player", CustomCommandParamType.String, false)] }),
    playerCmd(async (player, name) => {
      if (!canAdmin(player)) return msg(player, "§cOnly the admin (MADHUP) can reset stats.");
      const id = await pickProfile(player, name);
      if (id) await confirmReset(player, id);
    })
  );

  reg.registerCommand(
    def("event", "[Admin] Minigame events: switch on/off, start or stop one."),
    playerCmd(async (player) => {
      if (!canAdmin(player)) return msg(player, "§cOnly the admin (MADHUP) can control events.");
      await eventsMenu(player);
    })
  );

  // V2.3 portable save transfer (MADHUP only, checked server-side).
  reg.registerCommand(
    def("export", "[Admin] Export all TierPvP player data as a portable code (books / copy boxes). Changes nothing.", { opt: [P("label", CustomCommandParamType.String)] }),
    playerCmd(async (player, label) => {
      if (!canAdmin(player)) return msg(player, "§cOnly the admin (MADHUP) can export TierPvP data.");
      await exportMenu(player, typeof label === "string" ? label : "");
    })
  );
  reg.registerCommand(
    def("import", "[Admin] Import TierPvP player data exported from another world (preview + confirmation, backup first)."),
    playerCmd(async (player) => {
      if (!canAdmin(player)) return msg(player, "§cOnly the admin (MADHUP) can import TierPvP data.");
      await importMenu(player);
    })
  );

  // V2.7.1: save-data diagnostics (admin only, read-only).
  reg.registerCommand(
    def("datacheck", "[Admin] Check the TierPvP save data: storage, backups, saves, a player's profile. Changes nothing.", { opt: [P("player", CustomCommandParamType.String)] }),
    playerCmd((player, name) => dataCheck(player, name))
  );

  // V2.8: softlock diagnostics + per-player recovery (admin only; never changes Elo / progress).
  reg.registerCommand(
    def("unstuck", "[Admin] Softlock check: diagnose and recover a stuck player (input, camera, game mode, session). Never changes Elo.", { opt: [P("player", CustomCommandParamType.String)] }),
    playerCmd(async (player, name) => {
      if (!canAdmin(player) && !mayTsa(player, "recover")) return msg(player, "§cOnly the admin (or the TEMP SUBSTITUTE ADMIN) can use the softlock recovery.");
      const ok = () => canAdmin(player) || mayTsa(player, "recover");
      const q = typeof name === "string" ? name.trim().toLowerCase() : "";
      const t = q ? world.getAllPlayers().find((p) => p.name.toLowerCase() === q) ?? world.getAllPlayers().find((p) => p.name.toLowerCase().startsWith(q)) : undefined;
      if (q && !t) return msg(player, `§cNo online player matches '${name}'.`);
      if (t) await playerRecoveryMenu(player, t.id, ok);
      else await softlockMenu(player, ok);
    })
  );

  // V2.12: one-step recovery. Admin: /tpvp:recover <player> = FULL RECOVERY
  // (same as the Softlock check button). Anyone: /tpvp:recover on themselves
  // when stuck outside a fight (never inside a duel / FFA life, never during
  // an exclusive cutscene, at most every 10 s). Never changes Elo or stats.
  reg.registerCommand(
    def("recover", "Stuck? Puts you back to normal (movement, camera, screen) and sends you to spawn. Admins: /recover <player>. Never changes Elo.", { opt: [P("player", CustomCommandParamType.String)] }),
    playerCmd((player, name) => {
      const q = typeof name === "string" ? name.trim().toLowerCase() : "";
      if (q) {
        if (!canAdmin(player) && !mayTsa(player, "recover")) return msg(player, "§cOnly the admin (or the TEMP SUBSTITUTE ADMIN) can recover another player. Use §f/tpvp:recover§c on yourself.");
        const t = world.getAllPlayers().find((p) => p.name.toLowerCase() === q) ?? world.getAllPlayers().find((p) => p.name.toLowerCase().startsWith(q));
        if (!t) return msg(player, `§cNo online player matches '${name}'.`);
        const done = fullRecover(t, player.name);
        return msg(player, `§aRecovered ${t.name}${done.length ? `: §f${done.join("; ")}` : ""}`);
      }
      const s = session(player);
      const fighting = (s.mode === "duel" || s.mode === "ffa" || s.mode === "practice" || s.mode === "clutch") && !pendingDeath(player.id);
      if (fighting) return msg(player, "§cYou are in a game - use §f/spawn§c to leave it.");
      if (inCutscene(player)) return msg(player, "§7A cutscene is playing - it ends by itself.");
      const t = system.currentTick;
      if (s.selfRecoverTick !== undefined && t - s.selfRecoverTick < 200) return msg(player, "§7Wait a few seconds before using /recover again.");
      s.selfRecoverTick = t;
      if (pendingDeath(player.id)) return fullRecover(player, `${player.name} (self)`);
      recoverPlayer(player, { by: `${player.name} (self)`, reason: "self recover", endActivity: true, home: true });
    })
  );

  // ---- V2.8 roles ----------------------------------------------------------
  reg.registerCommand(
    def("build", "BUILD role: open the Build Panel (build mode, construction zones)."),
    playerCmd((player) => buildPanel(player))
  );
  reg.registerEnum("tpvp:devaction", ["add", "remove", "list", "role"]);
  reg.registerEnum("tpvp:staffrole", ["dev", "mod"]);
  reg.registerCommand(
    def("dev", "DEV panel. Admins: /dev add <player> [dev|mod], /dev role <player> <dev|mod>, /dev remove <player>, /dev list.", { opt: [P("tpvp:devaction", CustomCommandParamType.Enum), P("player", CustomCommandParamType.String), P("tpvp:staffrole", CustomCommandParamType.Enum)] }),
    playerCmd((player, action, name, role) => devCommand(player, action, name, role))
  );
  // ---- V2.12 staff ---------------------------------------------------------
  reg.registerCommand(
    def("mod", "MODERATOR panel: recover stuck players, staff list, build tools, Custom Kit Lab."),
    playerCmd((player) => modPanel(player))
  );
  // V2.13: TEMP SUBSTITUTE ADMIN panel (recovery / lobby / world rebuild only; checked in every handler).
  reg.registerCommand(
    def("tsa", "TEMP SUBSTITUTE ADMIN panel: recover stuck players, send players to the lobby, rebuild the world."),
    playerCmd((player) => tsaPanel(player))
  );
  reg.registerCommand(
    def("kitlab", "Custom Kit Lab (DEV / MODERATOR / ADMIN): propose kits - only the ADMIN approves."),
    playerCmd((player) => openKitLab(player))
  );

  // ---- V2.9.1: admin effect command that finds players by their real name --
  // (vanilla /effect can't: it matches the TierPvP tier name tag). The short
  // name /effect stays vanilla, so this one is /tpvp:effect or /eff.
  const effectDef = (name) =>
    def(name, "[Admin] Give an effect: /eff <player|@a|@p|@r|@s> <effect|clear> [seconds] [amplifier] [hideParticles]. Names with spaces in quotes.", {
      req: [P("target", CustomCommandParamType.String, false), P("effect", CustomCommandParamType.String, false)],
      opt: [P("seconds", CustomCommandParamType.Integer), P("amplifier", CustomCommandParamType.Integer), P("hideParticles", CustomCommandParamType.Boolean)],
    });
  const effectCb = playerCmd((player, target, effect, seconds, amplifier, hide) => effectCommand(player, target, effect, seconds, amplifier, hide));
  reg.registerCommand(effectDef("effect"), effectCb);
  reg.registerCommand(effectDef("eff"), effectCb);

  reg.registerCommand(
    def("admin", "Open the admin panel (admins only; checked server-side).", {}),
    playerCmd((player) => {
      if (canAdmin(player)) return adminPanel(player);
      // V1 behaviour for world operators: toggle build mode.
      if (!isAdmin(player)) return msg(player, "§cYou do not have permission to use /admin.");
      if (player.hasTag("tpvp_admin")) {
        player.removeTag("tpvp_admin");
        msg(player, "§7Admin build mode §cOFF§7.");
        sendToLobby(player);
      } else {
        player.addTag("tpvp_admin");
        msg(player, "§7Admin build mode §aON§7 (switch to creative to edit).");
      }
      sound(player, "random.click");
    })
  );
}
