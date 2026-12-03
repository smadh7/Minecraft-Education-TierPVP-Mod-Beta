// =============================================================================
//  V2.9.1 DEV panel - the developer role (DEV, exclusive title CREATIVE MIND).
//
//  What a developer gets (roleslogic.js DEV_PERMS, unit tested):
//   * Diagnostics      - read-only server / system status on demand (no loop);
//   * Dev utilities    - only ever touch the developer themself (where am I,
//                        night vision while building, entity census near me);
//   * Build tools      - the approved Build Panel (build mode inside
//                        construction zones only, same fence as BUILD);
//   * Roles & status   - the V2.8 read-only status page.
//  What a developer NEVER gets: the Admin Panel, Elo / player-data editing,
//  bans, backups, role management (incl. adding admins / self-promotion),
//  zones, setup, events, softlock tools. Every action re-checks the role
//  server-side after each form.
//  This module is a leaf (only commands.js imports it) so the imports below
//  can't create a load-order cycle.
// =============================================================================
import { world, system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { ADDON_VERSION } from "./config.js";
import { session } from "./state.js";
import { msg, showForm, dim, isValid, now } from "./util.js";
import { isDev, isAdminPlayer, devPanel, devCommand as roleCommand, buildPanel, canBuild } from "./roles.js";
import { arenaAt, inLobby } from "./arenas.js";
import { activeDuelCount } from "./duels.js";
import { activeClutchMatches } from "./clutch.js";
import { iceRacerCount } from "./iceboat.js";
import { eventStatus } from "./events.js";
import { EVENT_NAMES } from "./eventlogic.js";
import { openKitLab } from "./customkits.js";

/** May open the DEV panel: developers and admins. */
export function canDev(player) {
  return isDev(player) || isAdminPlayer(player);
}

/** /dev [add|remove|list] [player]: no action = the DEV panel; the rest = admins only (roles.js). */
export function devCommand(player, action, name, role = undefined) {
  if (!action) return devHub(player);
  return roleCommand(player, action, name, role);
}

/** The panel. Admins can open it too (to see what developers see). */
export async function devHub(player) {
  if (!canDev(player)) return msg(player, "§cDEV only. §7Developers are added by an admin (/dev add <player>).");
  const form = new ActionFormData()
    .title("§d§lCREATIVE MIND §r§8- DEV panel")
    .body("§7Developer tools. §8No admin rights: Elo, player data, bans, backups and roles stay with the admins.")
    .button("§0Diagnostics\n§8Server + systems status (read-only)", "textures/items/compass_item")
    .button("§0Dev utilities\n§8Position, census, night vision", "textures/items/spyglass")
    .button("§0Build tools\n§8Build mode in construction zones", "textures/items/brick")
    .button("§0Roles & status\n§8Who is DEV / BUILD", "textures/items/name_tag")
    .button("§0Custom Kit Lab\n§8Propose kits (the ADMIN approves)", "textures/items/book_enchanted")
    .button("§0Close");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !canDev(player)) return;
  if (res.selection === 0) return diagnostics(player);
  if (res.selection === 1) return utilities(player);
  if (res.selection === 2) return canBuild(player) ? buildPanel(player) : msg(player, "§cBuild tools need the DEV or BUILD role.");
  if (res.selection === 3) return devPanel(player);
  if (res.selection === 4) return openKitLab(player); // V2.12
}

/**
 * Read-only status. The tick rate is measured over 20 ticks ON DEMAND (one
 * runTimeout, no loop); everything else is a single read.
 */
export function diagnostics(player) {
  const t0 = Date.now();
  const k0 = system.currentTick;
  system.runTimeout(() => {
    if (!isValid(player) || !canDev(player)) return;
    const ms = Math.max(1, Date.now() - t0);
    const tps = Math.min(20, ((system.currentTick - k0) * 1000) / ms);
    showForm(player, new ActionFormData().title("§d§lDiagnostics").body(diagnosticsText(tps)).button("§0Back")).then((r) => {
      if (r && !r.canceled && canDev(player)) devHub(player);
    });
  }, 20);
  msg(player, "§7Measuring for 1 second...");
}

/** The diagnostics body (exported for the tests). */
export function diagnosticsText(tps) {
  const lines = [`§dTierPvP §f${ADDON_VERSION} §8(Script API stable)`];
  if (tps !== undefined) lines.push(`§7Ticks/s: ${tps >= 18 ? "§a" : tps >= 14 ? "§e" : "§c"}${tps.toFixed(1)} §8(20 = full speed)`);
  const players = world.getAllPlayers();
  lines.push(`§7Online: §f${players.length}`);
  const modes = {};
  for (const p of players) {
    const m = session(p).mode ?? "?";
    modes[m] = (modes[m] ?? 0) + 1;
  }
  lines.push(`§7Modes: §f${Object.entries(modes).map(([m, n]) => `${m} ${n}`).join(", ") || "-"}`);
  const safe = (f, d = "?") => {
    try {
      return f();
    } catch {
      return d;
    }
  };
  lines.push(`§7Duels: §f${safe(() => activeDuelCount())} §8| §7Water Clutch matches: §f${safe(() => activeClutchMatches())} §8| §7Ice racers: §f${safe(() => iceRacerCount())}`);
  const ev = safe(() => eventStatus(), undefined);
  if (ev) lines.push(`§7Event: §f${ev.state}${ev.kind ? ` - ${EVENT_NAMES[ev.kind] ?? ev.kind}` : ""}${ev.left !== undefined ? ` §8(${ev.left}s)` : ""}`);
  lines.push(`§7World data: §f${safe(() => Math.round(world.getDynamicPropertyTotalByteCount() / 1024))} KB §8(dynamic properties)`);
  lines.push(`§7Server tick: §f${now()}`);
  return lines.join("\n");
}

async function utilities(player) {
  const s = session(player);
  const nvOk = s.mode === "build" || s.mode === "lobby";
  const form = new ActionFormData()
    .title("§d§lDev utilities")
    .body("§7These only affect you.")
    .button("§0Where am I?\n§8Coordinates, area, mode")
    .button("§0Entity census\n§8Entities within 64 blocks of you")
    .button(`§0Night vision ${nvOk ? "" : "§8(lobby / build only)"}\n§8Toggle for yourself`)
    .button("§0Back");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !canDev(player)) return;
  if (res.selection === 0) {
    const l = player.location;
    const a = arenaAt(l);
    msg(player, `§d[DEV] §f${Math.floor(l.x)} ${Math.floor(l.y)} ${Math.floor(l.z)} §7| area: §f${a ? a.id : inLobby(l) ? "lobby" : "outside"} §7| mode: §f${session(player).mode}`);
  } else if (res.selection === 1) {
    msg(player, `§d[DEV] §7Entities near you: §f${censusText(player)}`);
  } else if (res.selection === 2) {
    if (!(session(player).mode === "build" || session(player).mode === "lobby")) return msg(player, "§cOnly in the lobby or in build mode (no advantage in a fight).");
    try {
      if (player.getEffect("night_vision")) {
        player.removeEffect("night_vision");
        msg(player, "§7Night vision §cOFF§7.");
      } else {
        player.addEffect("night_vision", 20 * 60 * 10, { amplifier: 0, showParticles: false });
        msg(player, "§7Night vision §aON §8(10 min)§7.");
      }
    } catch {}
  } else return devHub(player);
}

/** "zombie 3, item 2" for entities within 64 blocks of the player (one query). */
export function censusText(player) {
  const counts = {};
  try {
    for (const e of dim().getEntities({ location: player.location, maxDistance: 64 })) {
      const id = String(e.typeId).replace(/^minecraft:/, "");
      counts[id] = (counts[id] ?? 0) + 1;
    }
  } catch {}
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return list.length ? list.map(([id, n]) => `${id} ${n}`).join(", ") : "none";
}
