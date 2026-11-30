// =============================================================================
//  V2.7.1 save-data diagnostics: tells admins about data problems (chat) and
//  answers /datacheck [player]. Read-only: nothing in here changes data.
// =============================================================================
import { world, system } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { dataHealth, dataAlerts, onDataAlert, findProfileByName, backupInfo } from "./data.js";
import { playtimeReadable } from "./playtime.js";
import { isAdminName } from "./titles.js";
import { msg } from "./util.js";

/** Admins for data messages: the admin names (and operators if allowed). */
function isDataAdmin(player) {
  try {
    if (isAdminName(player.name)) return true;
    return !!CONFIG.admin.allowOperators && player.playerPermissionLevel >= 2;
  } catch {
    return false;
  }
}

export const BACKUP_LABELS = ["pre_v2_8", "pre_v2_7_1", "pre_v2_7", "pre_v2_6", "pre_v2_5", "pre_v2_4_1", "pre_v2_4", "pre_v2_2", "pre_v2_1", "manual", "before_restore", "before_import"];

const yes = (b) => (b ? "§ayes" : "§cno");

/**
 * The /datacheck text (pure apart from reading the diagnostics).
 * @param {ReturnType<typeof dataHealth>} h
 * @param {{name?:string, playtimeOk?:boolean}} [who]
 * @param {(label:string)=>any} [info]
 */
export function dataCheckText(h, who = {}, info = backupInfo) {
  const L = [];
  L.push("§6§lTierPvP save data");
  L.push(`§7Storage readable: ${yes(h.loaded)}${h.loaded ? "" : ` §7(${h.attempts} tries; ${h.lastError || "?"})`}`);
  L.push(`§7Profiles on disk: §f${h.stored} §8| §7loaded: §f${h.cached} §8| §7updated this start: §f${h.migrated} §8| §7new players: §f${h.created}`);
  const bak = BACKUP_LABELS.map((l) => [l, info(l)]).filter(([, i]) => i);
  L.push(`§7Backups: ${bak.length ? bak.map(([l, i]) => `§f${l}§7 (${i.count})`).join(", ") : "§cnone"}`);
  if (!bak.some(([l]) => l === "pre_v2_7_1")) L.push("§cThe pre_v2_7_1 backup is missing!");
  L.push(`§7Saves: §a${h.saves} ok §8| §7failed: ${h.failedSaves ? `§c${h.failedSaves}` : "§f0"} §8| §7waiting to retry: ${h.pending ? `§c${h.pending}` : "§f0"} §8| §7blocked (stale / empty over data): §f${h.refused}`);
  if (h.lastSaveError) L.push(`§7Last save error: §c${h.lastSaveError}`);
  if (h.unreadable.length) L.push(`§cUnreadable profiles: ${h.unreadable.length} §7(${h.unreadable.filter((u) => u.kept).length} raw copies kept as backup "unreadable:...")`);
  if (h.recoveredByName.length) L.push(`§eMoved to a new player id: §f${h.recoveredByName.join(", ")}`);
  if (h.recoveredFromBackup.length) L.push(`§eRestored from a backup: §f${h.recoveredFromBackup.join(", ")}`);
  const p = h.player;
  if (p) {
    L.push(`§6${who.name ?? "Player"}:`);
    L.push(`§7 profile found: ${yes(p.found)}${p.standIn ? " §c(temporary - storage not readable, NOT saved)" : ""} §8| §7on disk: ${p.onDisk === "unreadable" ? "§cunreadable" : yes(p.onDisk)} §8| §7data version: §f${p.dataVersion ?? "?"}`);
    L.push(`§7 updated this start: ${yes(p.migratedThisStart)} §8| §7new this start: ${yes(p.createdThisStart)} §8| §7last save: §f${p.lastSave}${who.playtimeOk === false ? " §8| §cplaytime unreadable" : ""}`);
    L.push(`§7 missing fields: ${p.missing.length ? `§c${p.missing.join(", ")}` : "§anone"}${p.recovered ? ` §8| §erestored from ${p.recovered}` : ""}`);
  }
  return L.join("\n");
}

/** /datacheck [name] */
export function dataCheck(player, name = undefined) {
  if (!isDataAdmin(player)) return msg(player, "§cOnly the admin can check the save data.");
  let id = player.id;
  let shown = player.name;
  if (typeof name === "string" && name.trim()) {
    const online = world.getAllPlayers().find((pl) => pl.name.toLowerCase() === name.trim().toLowerCase());
    const prof = online ? undefined : findProfileByName(name.trim());
    if (!online && !prof) return msg(player, `§cNo saved profile named '${name}'.`);
    id = online ? online.id : prof.id;
    shown = online ? online.name : prof.name;
  }
  msg(player, dataCheckText(dataHealth(id), { name: shown, playtimeOk: playtimeReadable(id) }));
  const recent = dataAlerts().slice(-5);
  if (recent.length) msg(player, `§7Recent data notes:\n§8- §7${recent.join("\n§8- §7")}`);
}

// Live alerts to online admins (and a summary when an admin joins).
onDataAlert((text) => {
  system.run(() => {
    for (const pl of world.getAllPlayers()) if (isDataAdmin(pl)) msg(pl, `§c[TierPvP data] §f${text}`);
  });
});
world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const player = ev.player;
  system.runTimeout(() => {
    try {
      if (!isDataAdmin(player)) return;
      const n = dataAlerts().length;
      if (n) msg(player, `§c[TierPvP data] §f${n} note(s) about the save data this session. §7/datacheck for details.`);
    } catch {}
  }, 60);
});
