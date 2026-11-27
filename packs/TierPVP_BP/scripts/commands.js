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
import { msg, isAdmin, playerByName, sound } from "./util.js";
import { sendToLobby } from "./lobby.js";
import { joinFfa, isTagged } from "./ffa.js";
import { sendRequest, acceptRequest, denyRequest, joinQueue, leaveQueue, forfeit } from "./duels.js";
import { duelMenu, ffaMenu, challengeMenu, showProfileOf, profileMenu, tierLadderForm, pickKit, practiceMenu } from "./ui.js";
import { leavePractice } from "./practice.js";
import { toggleAfk, leaveAfk } from "./afk.js";
import { adminPanel, canAdmin } from "./admin.js";
import { playtimeSeconds, playtimeOfName } from "./playtime.js";
import { fmtDurationLong } from "./format.js";
import { displayBadge } from "./titles.js";
import { profileOf, save, resetProfile, topByElo, topByKit } from "./data.js";
import { tierOf, kitTierOf, tierBadge } from "./tiers.js";
import { setupWorld } from "./setup.js";
import { updateNameTag, requestLeaderboardRefresh } from "./lobby.js";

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
        fn(src, ...args);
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
    leaveQueue(player, true);
    sendToLobby(player);
  });
  reg.registerCommand(def("spawn", "Return to spawn (forfeits an active duel)."), toSpawn);
  reg.registerCommand(def("hub", "Return to spawn (forfeits an active duel)."), toSpawn);
  reg.registerCommand(
    def("afk", "Go to (or leave) the protected AFK garden. Not usable in combat."),
    playerCmd((player) => toggleAfk(player))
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

  reg.registerCommand(def("practice", "Practice against AI opponents (never changes Elo)."), playerCmd((player) => practiceMenu(player)));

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
      world.sendMessage(`${displayBadge(player.name, tierOf(profileOf(player)))} §f${player.name}§7: §f${text}`);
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

  reg.registerCommand(
    def("setelo", "[Admin] Set a player's overall Elo.", { perm: admin, req: [P("player", CustomCommandParamType.String, false), P("elo", CustomCommandParamType.Integer, false)] }),
    playerCmd((player, name, elo) => {
      if (!isAdmin(player)) return msg(player, "§cAdmins only.");
      const target = playerByName(name);
      if (!target) return msg(player, `§c${name} is not online.`);
      const p = profileOf(target);
      p.elo = Math.max(0, elo);
      p.peak = Math.max(p.peak, p.elo);
      p.placed = true;
      save(p);
      updateNameTag(target);
      requestLeaderboardRefresh();
      msg(player, `§aSet ${target.name}'s Elo to ${p.elo}.`);
    })
  );

  reg.registerCommand(
    def("resetstats", "[Admin] Reset a player's stats.", { perm: admin, req: [P("player", CustomCommandParamType.String, false)] }),
    playerCmd((player, name) => {
      if (!isAdmin(player)) return msg(player, "§cAdmins only.");
      const target = playerByName(name);
      if (!target) return msg(player, `§c${name} is not online.`);
      resetProfile(profileOf(target));
      updateNameTag(target);
      requestLeaderboardRefresh();
      msg(player, `§aReset ${target.name}'s stats.`);
    })
  );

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
