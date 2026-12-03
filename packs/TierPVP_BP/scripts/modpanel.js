// =============================================================================
//  V2.12 MODERATOR panel (/mod). Moderation tools only: recover a stuck player
//  (the same central recovery the admin uses - never Elo / progress), send a
//  player to the lobby without an Elo change, the staff list, build tools and
//  the Custom Kit Lab (proposals only). No ADMIN tools: no Elo / data editing,
//  no roles, no approving / publishing kits, no Death Note. Permission is
//  re-checked after every form (server-side).
// =============================================================================

import { world } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { msg, showForm } from "./util.js";
import { isMod, isAdminPlayer, roleState, buildPanel, canBuild } from "./roles.js";
import { staffList } from "./roleslogic.js";
import { softlockMenu } from "./softlock.js";
import { openKitLab } from "./customkits.js";
import { tsaListLine, liveTsa } from "./tsalogic.js";

/** MODERATOR (or the ADMIN, to see what moderators see). */
export function canModerate(player) {
  return isMod(player) || isAdminPlayer(player);
}

export async function modPanel(player) {
  if (!canModerate(player)) return msg(player, "§cMODERATOR only. §7Moderators are added by the ADMIN (/dev add <player> mod).");
  for (;;) {
    const f = new ActionFormData()
      .title("§3§lMODERATOR §r§8- panel")
      .body("§7Moderation tools. §8No ADMIN rights: Elo, player data, roles and Custom Kit approval stay with the ADMIN.")
      .button("§0Recover a player\n§8Stuck / frozen: diagnose + recover", "textures/items/compass_item")
      .button("§0Staff list\n§8DEV and MODERATOR", "textures/items/name_tag")
      .button("§0Build tools\n§8Build mode in construction zones", "textures/items/brick")
      .button("§0Custom Kit Lab\n§8Propose kits for the ADMIN", "textures/items/book_enchanted")
      .button("§0Close");
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined || !canModerate(player)) return;
    if (r.selection === 0) {
      const back = await softlockMenu(player, () => canModerate(player));
      if (back === "back") continue;
      return;
    }
    if (r.selection === 1) {
      const l = staffList(roleState(), CONFIG);
      await showForm(player, new ActionFormData().title("§lStaff").body(l.length ? l.map((e) => `${e.role === "dev" ? "§b[DEV]" : "§3[MODERATOR]"} §f${e.n}${e.fixed ? " §8(config)" : ""}`).join("\n") + `\n${tsaListLine(liveTsa())}` : `§7No staff yet.\n${tsaListLine(liveTsa())}`).button("§0Back"));
      continue;
    }
    if (r.selection === 2) return canBuild(player) ? buildPanel(player) : msg(player, "§cBuild tools need a staff or BUILD role.");
    if (r.selection === 3) return openKitLab(player);
    return;
  }
}

/** Online staff count (DEV panel / diagnostics). */
export function onlineModerators() {
  return world.getAllPlayers().filter((p) => isMod(p)).length;
}
