// =============================================================================
//  /admin panel (server-ui forms).
//
//  Permission is checked SERVER-SIDE on every action (not just when the menu
//  opens): the player's name must be in CONFIG.admin.names (default MADHUP),
//  or — only if CONFIG.admin.allowOperators — be a world operator. Clients
//  cannot fake a form response for a form they were never sent, and every
//  handler re-checks anyway.
// =============================================================================
import { recoverPlayer } from "./recovery.js";
import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { showForm, msg, sound, kd, playerById, teleport } from "./util.js";
import { allProfiles, profileOf, save, resetProfile, topByElo, topByKills, backupInfo, writeBackup, restoreBackup, kitStats } from "./data.js";
import { matchProfiles, parseAmount, computeElo, applyElo, describeEdit, OP_LABEL, ELO_MAX } from "./eloedit.js";
import { ALL_KITS, getKit } from "./kits.js";
import { TIERS, tierOf, kitTierOf, tierBadge, tierLabel } from "./tiers.js";
import { isAdminName, profileBadge, adminBadge } from "./titles.js";
import { settings, updateSettings } from "./settings.js";
import { playtimeSeconds, setPlaytime, topByPlaytime, flushAll } from "./playtime.js";
import { fmtDuration } from "./format.js";
import { BOT_TYPES, BOT_TYPE_IDS, DIFFICULTIES, DIFFICULTY_IDS, GEAR_PRESETS } from "./practicedefs.js";
import { spawnFreeBot, clearFreeBots, freeBotCount, practiceSummary, activePracticeCount, practiceSlotsFree, leavePractice } from "./practice.js";
import { leaveClutch, cancelAllClutch } from "./clutch.js";
import { activeDuelCount, totalQueued, forfeit } from "./duels.js";
import { ffaCount } from "./ffa.js";
import { MAP_IDS } from "./maps.js";
import { setupWorld, setupRunning } from "./setup.js";
import { anyBuilding, ALL_ARENAS, AFK_ARENA, verifyArena } from "./arenas.js";
import { sendToLobby, updateNameTag, requestLeaderboardRefresh, refreshLeaderboardsNow } from "./lobby.js";
import { exportMenu, importMenu } from "./transferui.js";
import { eventStatus, forceEvent, stopEvent, setEventsEnabled } from "./events.js";
import { EVENT_KINDS, EVENT_NAMES, ADMIN_ONLY_EVENTS, clampPool } from "./eventlogic.js";
import { tsaAdminMenu } from "./tsa.js";
import { softlockMenu, issuesOf } from "./softlock.js";
import { adminKitInbox, pendingCount } from "./customkits.js";
import { deathNoteAdminMenu } from "./deathnote.js";
import { rolesMenu } from "./roles.js";
import { iceBoatAdminMenu, iceRacerCount, iceTrackReady, leaveIceBoat } from "./iceboat.js";
import { readJsonProp } from "./safestore.js";

const startedMs = Date.now();

/** May this player use the admin panel? (server-side check) */
export function canAdmin(player) {
  try {
    if (isAdminName(player.name)) return true;
    return CONFIG.admin.allowOperators && player.playerPermissionLevel >= 2;
  } catch {
    return false;
  }
}

function guard(player) {
  if (canAdmin(player)) return true;
  msg(player, "§cYou do not have permission to use the admin panel.");
  console.warn(`[TierPvP] ${player.name} tried to use the admin panel without permission`);
  return false;
}

const onOff = (b) => (b ? "§2ON" : "§4OFF");

/** Entry point for /admin. */
export async function adminPanel(player) {
  if (!guard(player)) return;
  const st = settings();
  const online = world.getAllPlayers().length;
  const stuck = stuckCount();
  const ckPending = pendingCount(); // V2.12 Custom Kits inbox
  const form = new ActionFormData()
    .title(`§l${adminBadge(0)} §r§lPanel`)
    .body(`§7Welcome, ${profileBadge(profileOf(player), tierOf(profileOf(player)))} §f${player.name}§7.\n§7Online: §f${online} §8| §7Duels: §f${activeDuelCount()} §8| §7Practice: §f${activePracticeCount()}`)
    .button(`§0Players §8(${online} online)\n§8Elo, tier, playtime, actions`, "textures/items/name_tag")
    .button("§0Leaderboards\n§8Elo, kills, playtime", "textures/items/nether_star")
    .button(`§0Game modes\n§8FFA ${onOff(st.ffaEnabled)} §8Duels ${onOff(st.duelsEnabled)} §8Practice ${onOff(st.practiceEnabled)} §8WC ${onOff(st.clutchEnabled)}`, "textures/items/comparator")
    .button(`§0Practice AI\n§8Difficulty, spawn / clear opponents`, "textures/items/netherite_sword")
    .button("§0Teleport\n§8Lobby / to a player", "textures/items/ender_pearl")
    .button("§0Rebuild arenas\n§8Lobby, FFA, duel and practice maps", "textures/items/iron_pickaxe")
    .button("§0Server stats", "textures/items/clock_item")
    .button(`§0Build mode: ${player.hasTag("tpvp_admin") ? "§2ON" : "§4OFF"}\n§8Bypass spawn protection`, "textures/items/brick")
    .button("§0Data & barriers\n§8Backups, restore, verify arena walls", "textures/items/book_writable")
    .button("§0Edit Elo\n§8Any player, online or offline", "textures/items/emerald")
    .button(`§0Events ${onOff(st.eventsEnabled)}\n§8FFA minigame events: start / stop`, "textures/items/fireworks")
    .button(`§0Softlock check ${stuck ? `§4(${stuck})` : "§2(ok)"}\n§8Stuck players: diagnose + recover`, "textures/items/compass_item")
    .button("§0Roles & construction\n§8DEV, BUILD, construction zones", "textures/items/diamond")
    .button(`§0Ice Boat Racing ${iceTrackReady() ? "§2(ready)" : "§4(not built)"}\n§8${iceRacerCount()} racing · rebuild track, send racers home`, "textures/items/boat_oak")
    .button(`§0Custom Kits ${ckPending ? `§c(${ckPending} NEW)` : "§8(inbox)"}\n§8Approve / edit / deny proposals, codes`, "textures/items/book_enchanted")
    .button("§0Death Note §8(ADMIN item)\n§8Get the note · action log", "textures/items/book_written")
    .button("§0TEMP SUBSTITUTE ADMIN\n§8Recovery-only helper: revoke / re-bind / reassign", "textures/items/totem");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  switch (res.selection) {
    case 0:
      return playersMenu(player);
    case 1:
      return leaderboardsMenu(player);
    case 2:
      return modesMenu(player);
    case 3:
      return practiceAdminMenu(player);
    case 4:
      return teleportMenu(player);
    case 5:
      return rebuildMenu(player);
    case 6:
      return statsMenu(player);
    case 7:
      return toggleBuildMode(player);
    case 8:
      return dataMenu(player);
    case 9:
      return eloSearch(player);
    case 10:
      return eventsMenu(player);
    case 11: {
      // V2.8: per-player diagnostics + recovery (never touches Elo / progress).
      const r = await softlockMenu(player, () => guard(player));
      if (r === "back") return adminPanel(player);
      return;
    }
    case 12: {
      // V2.8: DEV / BUILD roles + construction zones (ADMIN stays config-only).
      const r = await rolesMenu(player, () => guard(player));
      if (r === "back") return adminPanel(player);
      return;
    }
    case 13: {
      // 2.9 Ice Boat Racing (isolated attraction)
      const r = await iceBoatAdminMenu(player, () => guard(player));
      if (r === "back") return adminPanel(player);
      return;
    }
    case 14: {
      // V2.12 Custom Kits: the ADMIN approval inbox
      const r = await adminKitInbox(player, () => guard(player));
      if (r === "back") return adminPanel(player);
      return;
    }
    case 15: {
      // V2.12 ADMIN Death Note: hand the item to the admin / show the log
      const r = await deathNoteAdminMenu(player, () => guard(player));
      if (r === "back") return adminPanel(player);
      return;
    }
    case 16: {
      // V2.13 TEMP SUBSTITUTE ADMIN (owner only; the role itself has no admin panel access)
      const r = await tsaAdminMenu(player, () => guard(player));
      if (r === "back") return adminPanel(player);
      return;
    }
  }
}

/** V2.8: online players with a detected softlock problem. */
function stuckCount() {
  let n = 0;
  for (const p of world.getAllPlayers()) {
    try {
      if (issuesOf(p).length) n++;
    } catch {}
  }
  return n;
}

function back(player) {
  system.run(() => adminPanel(player));
}

// ---------------------------------------------------------------------------
//  Players
// ---------------------------------------------------------------------------
async function playersMenu(player) {
  const onlineIds = new Set(world.getAllPlayers().map((p) => p.id));
  const list = allProfiles().sort((a, b) => Number(onlineIds.has(b.id)) - Number(onlineIds.has(a.id)) || b.elo - a.elo);
  const form = new ActionFormData().title("§lPlayers").body(`§7${onlineIds.size} online, ${list.length} known. §aGreen§7 = online.`);
  form.button("§0Search by name...", "textures/items/spyglass");
  const shown = list.slice(0, 60);
  for (const p of shown) {
    const t = tierOf(p);
    form.button(`${onlineIds.has(p.id) ? "§2●" : "§8○"} ${profileBadge(p, t)} §0${p.name}\n§8${p.elo} Elo | ${fmtDuration(playtimeSeconds(p.id))} played`);
  }
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return back(player);
  if (res.selection === 0) {
    const id = await searchPlayer(player);
    if (id) return playerActions(player, id);
    return;
  }
  const p = shown[res.selection - 1];
  if (p) return playerActions(player, p.id);
}

function profileSummary(p) {
  const t = tierOf(p);
  const online = playerById(p.id);
  const s = online ? session(online) : undefined;
  return [
    `${profileBadge(p, t)} §f§l${p.name}§r ${online ? `§2online §8(${s?.mode})` : "§8offline"}`,
    `§fTier ${tierLabel(t)}`,
    `§fElo §e${p.elo} §7(peak ${p.peak}) §8| §fGames §e${p.games}`,
    `§fKills §a${p.kills} §8| §fDeaths §c${p.deaths} §8| §fK/D §e${kd(p.kills, p.deaths)}`,
    `§fDuels §a${p.wins}W §c${p.losses}L §8| §fBest streak §e${p.bestStreak}`,
    `§fPlaytime §b${fmtDuration(playtimeSeconds(p.id))}`,
    `§fCombat logs §c${p.combatLogs ?? 0}`,
    `§fPractice §a${p.practice?.w ?? 0}W §c${p.practice?.l ?? 0}L §8| §4Boss ${p.practice?.boss ?? 0}`,
  ].join("\n");
}

function freshProfile(id) {
  return allProfiles().find((p) => p.id === id);
}

async function playerActions(player, id) {
  let p = freshProfile(id);
  if (!p) return;
  const online = playerById(id);
  const form = new ActionFormData()
    .title(`§l${p.name}`)
    .body(profileSummary(p))
    .button("§0Edit Elo\n§8Set exact, add or subtract (overall or a kit)", "textures/items/emerald")
    .button("§0Set tier\n§8Sets Elo to the tier's minimum", "textures/items/diamond")
    .button("§0Set playtime", "textures/items/clock_item")
    .button("§cReset stats\n§8Elo, tiers, kills (not playtime)", "textures/items/dye_powder_red");
  const actions = ["elo", "tier", "playtime", "reset"];
  if (online) {
    form.button("§0Send to lobby", "textures/items/bed_red").button("§0Teleport to them", "textures/items/ender_pearl");
    actions.push("lobby", "tpto");
  }
  form.button("§0Back");
  actions.push("back");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  const action = actions[res.selection];
  p = freshProfile(id);
  if (!p) return;

  if (action === "elo") {
    return editEloForm(player, id);
  } else if (action === "tier") {
    const options = ["Unranked", ...[...TIERS].reverse().map((t) => `${t.id} - ${t.title} (${t.min})`)];
    const f = new ModalFormData().title(`§lTier: ${p.name}`).dropdown(`Current: ${tierOf(p).id}`, options, { defaultValueIndex: tierOf(p).rank });
    const r = await showForm(player, f);
    if (!r || r.canceled || !guard(player)) return;
    const idx = Number(r.formValues?.[0] ?? 0);
    const elo = idx === 0 ? Math.min(p.elo, TIERS[TIERS.length - 1].min - 1, CONFIG.elo.start) : [...TIERS].reverse()[idx - 1].min;
    return confirmEloEdit(player, id, "set", Math.max(0, elo), undefined);
  } else if (action === "playtime") {
    const cur = playtimeSeconds(id);
    const f = new ModalFormData()
      .title(`§lPlaytime: ${p.name}`)
      .textField(`Current: ${fmtDuration(cur)}. Hours:`, "0", { defaultValue: String(Math.floor(cur / 3600)) })
      .textField("Minutes:", "0", { defaultValue: String(Math.floor((cur % 3600) / 60)) });
    const r = await showForm(player, f);
    if (!r || r.canceled || !guard(player)) return;
    const h = Number(r.formValues?.[0]);
    const m = Number(r.formValues?.[1]);
    if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || m < 0 || h > 100000) return msg(player, "§cInvalid time.");
    setPlaytime(id, Math.round(h * 3600 + m * 60));
    msg(player, `§aSet ${p.name}'s playtime to ${fmtDuration(playtimeSeconds(id))}.`);
    requestLeaderboardRefresh();
  } else if (action === "reset") {
    return confirmReset(player, id);
  } else if (action === "lobby") {
    const t = playerById(id);
    if (t) sendPlayerHome(t);
    msg(player, `§aSent ${p.name} to the lobby.`);
  } else if (action === "tpto") {
    const t = playerById(id);
    if (!t) return;
    if (!player.hasTag("tpvp_admin")) toggleBuildMode(player, true);
    teleport(player, t.location);
  } else if (action === "back") return playersMenu(player);
}

// ---------------------------------------------------------------------------
//  Elo editing (V2.2): works on saved profiles, so offline players too.
//  Flow: search -> choose rating + set/add/subtract + amount -> confirm.
//  Permission is re-checked after every form, and the change is computed
//  again from the profile's CURRENT value at confirm time.
// ---------------------------------------------------------------------------
const EDIT_LOG_KEY = `${CONFIG.ns}:adminlog`;
const EDIT_LOG_MAX = 50;

/** Recent admin Elo edits (newest first). */
export function recentEdits() {
  try {
    const raw = world.getDynamicProperty(EDIT_LOG_KEY);
    return typeof raw === "string" ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function logEdit(entry) {
  // V2.9.2: never replace a log that could not be read (backup recovery uses it to respect admin resets).
  const r = readJsonProp(EDIT_LOG_KEY, Array.isArray);
  if (!r.ok) return console.warn("[TierPvP] DATA: the admin edit log could not be read; this entry is not logged (the stored log is untouched).");
  try {
    const list = [entry, ...(r.obj ?? [])].slice(0, EDIT_LOG_MAX);
    world.setDynamicProperty(EDIT_LOG_KEY, JSON.stringify(list));
  } catch {}
}

/**
 * Ask for a name and resolve it to ONE profile id (a list is shown when
 * several players match). Returns undefined if cancelled / not found.
 */
async function searchPlayer(player, initial = "") {
  const f = new ModalFormData().title("§lFind player").textField("Username (full name, or the start of it). Works for offline players too.", "MADHUP", { defaultValue: initial });
  const r = await showForm(player, f);
  if (!r || r.canceled || !guard(player)) return undefined;
  return pickProfile(player, String(r.formValues?.[0] ?? ""));
}

/** Resolve a typed name to one profile id, showing a picker on ambiguity. */
export async function pickProfile(player, query) {
  const matches = matchProfiles(query, allProfiles());
  if (matches.length === 0) {
    msg(player, `§cNo saved player matches '${String(query).trim()}'. §7(Players appear here after they have joined this world once.)`);
    return undefined;
  }
  if (matches.length === 1) return matches[0].id;
  const onlineIds = new Set(world.getAllPlayers().map((p) => p.id));
  const shown = matches.slice(0, 40);
  const f = new ActionFormData().title("§lWhich player?").body(`§7${matches.length} players match '${String(query).trim()}'${matches.length > shown.length ? ` §8(first ${shown.length})` : ""}.`);
  for (const p of shown) f.button(`${onlineIds.has(p.id) ? "§2●" : "§8○"} §0${p.name}\n§8${p.elo} Elo · ${tierOf(p).id}`);
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || !guard(player)) return undefined;
  return shown[r.selection]?.id;
}

async function eloSearch(player) {
  const id = await searchPlayer(player);
  if (id) return editEloForm(player, id);
}

/** Rating choices: overall first, then every kit. */
function ratingOptions() {
  return [{ id: undefined, label: "Overall Elo" }, ...ALL_KITS.map((k) => ({ id: k.id, label: `${k.name} (kit)` }))];
}

function currentRating(p, kitId) {
  return kitId ? (p.kits?.[kitId]?.e ?? CONFIG.elo.start) : p.elo;
}

function ratingTier(p, kitId) {
  return kitId ? kitTierOf(p, currentRating(p, kitId)) : tierOf(p);
}

async function editEloForm(player, id) {
  const p = freshProfile(id);
  if (!p) return;
  const ratings = ratingOptions();
  const ops = /** @type {const} */ (["set", "add", "sub"]);
  const online = !!playerById(id);
  const f = new ModalFormData()
    .title(`§lEdit Elo: ${p.name}`)
    .dropdown(`${online ? "§2online" : "§7offline"} §r§f${p.name}§r\nOverall: §e${p.elo}§r (${tierOf(p).id})\n\nRating to change:`, ratings.map((r) => (r.id ? `${r.label}: ${currentRating(p, r.id)}` : `${r.label}: ${p.elo}`)), { defaultValueIndex: 0 })
    .dropdown("Operation:", ops.map((o) => OP_LABEL[o]), { defaultValueIndex: 0 })
    .textField(`Amount (whole number; exact Elo 0-${ELO_MAX}):`, "e.g. 1200 or 50");
  const r = await showForm(player, f);
  if (!r || r.canceled || !guard(player)) return;
  const rating = ratings[Number(r.formValues?.[0] ?? 0)] ?? ratings[0];
  const op = ops[Number(r.formValues?.[1] ?? 0)] ?? "set";
  const parsed = parseAmount(r.formValues?.[2]);
  if (!parsed.ok) {
    msg(player, `§c${parsed.error}`);
    return;
  }
  return confirmEloEdit(player, id, op, parsed.value, rating.id);
}

/**
 * Show what will change and apply it only after the admin confirms.
 * Used by the panel and by /setelo and /addelo.
 * @param {import("@minecraft/server").Player} admin
 * @param {string} id profile id
 * @param {"set"|"add"|"sub"} op
 * @param {number} amount
 * @param {string|undefined} kitId undefined = overall
 */
export async function confirmEloEdit(admin, id, op, amount, kitId) {
  if (!guard(admin)) return false;
  if (kitId && !getKit(kitId)) {
    msg(admin, `§cUnknown kit '${kitId}'.`);
    return false;
  }
  let p = freshProfile(id);
  if (!p) return false;
  const preview = computeElo(currentRating(p, kitId), op, amount);
  if (!preview.ok) {
    msg(admin, `§c${preview.error}`);
    return false;
  }
  const what = kitId ? `${getKit(kitId)?.name} kit Elo` : "overall Elo";
  const tierBefore = ratingTier(p, kitId);
  const tierAfter = kitId ? kitTierOf(p, preview.after) : tierOf({ ...p, elo: preview.after, placed: true });
  const body = [
    `§fPlayer: §e${p.name} ${playerById(id) ? "§2(online)" : "§7(offline - saved data)"}`,
    `§fRating: §b${what}`,
    `§fChange: §7${OP_LABEL[op]} §f${op === "sub" ? Math.abs(amount) : amount}`,
    "",
    `§f${preview.before} §8→ §a§l${preview.after}`,
    `§fTier: ${tierLabel(tierBefore)} §8→ ${tierLabel(tierAfter)}`,
    preview.clamped ? `§6Limited to the allowed range 0-${ELO_MAX}.` : "",
    !kitId && p.placed === false ? "§7This also ends the player's placement." : "",
  ]
    .filter((l) => l !== "")
    .join("\n");
  const c = await showForm(admin, new MessageFormData().title("§lConfirm Elo change").body(body).button1("§2Apply").button2("§0Cancel"));
  if (!c || c.canceled || c.selection !== 0) {
    msg(admin, "§7Elo change cancelled. Nothing was changed.");
    return false;
  }
  if (!guard(admin)) return false;
  // Re-read and re-compute: the rating may have changed while the form was open.
  p = freshProfile(id);
  if (!p) return false;
  const res = computeElo(currentRating(p, kitId), op, amount);
  if (!res.ok) {
    msg(admin, `§c${res.error}`);
    return false;
  }
  applyElo(p, kitId, res.after, kitStats);
  save(p);
  const entry = { t: Date.now(), admin: admin.name, target: p.name, id: p.id, kitId, op, amount, before: res.before, after: res.after };
  logEdit(entry);
  console.log(`[TierPvP] admin ${admin.name}: ${describeEdit(entry)}`);
  const t = playerById(id);
  if (t) {
    updateNameTag(t);
    msg(t, `§eAn admin changed your ${what}: §7${res.before} §8→ §f${res.after} §7(${tierLabel(ratingTier(p, kitId))}§7)`);
  }
  refreshLeaderboardsNow();
  msg(admin, `§aDone: ${p.name}'s ${what} §7${res.before} §8→ §f${res.after} §7(${tierBadge(ratingTier(p, kitId))}§7). Leaderboards updated.`);
  if (res.before !== preview.before) msg(admin, "§6Note: the rating changed while the form was open; the change was applied to the newest value.");
  return true;
}

/** Reset a profile (online or offline) after a confirmation. Playtime is kept. */
export async function confirmReset(admin, id) {
  if (!guard(admin)) return false;
  const p = freshProfile(id);
  if (!p) return false;
  const c = await showForm(admin, new MessageFormData().title("§lReset stats?").body(`§fReset §e${p.name}§f's Elo, tiers, kills, deaths and duel record?\n§7${playerById(id) ? "Online" : "Offline (saved data)"}. Playtime and practice record are kept.\n§7Tip: /admin > Data & barriers > Back up now first.`).button1("§cReset").button2("§0Cancel"));
  if (!c || c.canceled || c.selection !== 0 || !guard(admin)) return false;
  const fresh = freshProfile(id);
  if (!fresh) return false;
  const beforeElo = fresh.elo;
  resetProfile(fresh);
  const t = playerById(id);
  if (t) {
    updateNameTag(t);
    msg(t, "§eYour stats were reset by an admin.");
  }
  refreshLeaderboardsNow();
  msg(admin, `§aReset ${fresh.name}'s stats.`);
  console.log(`[TierPvP] admin ${admin.name} reset ${fresh.name}`);
  logEdit({ t: Date.now(), admin: admin.name, target: fresh.name, id, op: "reset", amount: 0, before: beforeElo, after: freshProfile(id)?.elo ?? 0 });
  return true;
}

/** Safely end whatever the player is doing and send them to spawn. */
function sendPlayerHome(t) {
  const s = session(t);
  if (s.mode === "duel" || s.duelId !== undefined) forfeit(t.id, "sent to lobby by an admin");
  else if (s.mode === "practice") leavePractice(t.id, true);
  else if (s.mode === "clutch") leaveClutch(t, "admin"); // V2.5: never rated
  else if (s.mode === "boat") leaveIceBoat(t, "§eAn admin sent you back to the lobby."); // 2.9
  // V2.12: then the central recovery + lobby - actually playable (freezes,
  // flash state, camera, HUD, stale state), not only teleported.
  recoverPlayer(t, { by: "admin: send to lobby", reason: "admin send to lobby", admin: true, home: true, quiet: true });
}

// ---------------------------------------------------------------------------
//  Leaderboards
// ---------------------------------------------------------------------------
async function leaderboardsMenu(player) {
  const elo = topByElo().map((p, i) => `§7#${i + 1} ${profileBadge(p, tierOf(p))} §f${p.name} §7- §e${p.elo}`);
  const kills = topByKills().map((p, i) => `§7#${i + 1} §f${p.name} §7- §b${p.kills}`);
  const time = topByPlaytime().map((e, i) => `§7#${i + 1} §f${e.name} §7- §a${fmtDuration(e.seconds)}`);
  const body = ["§6§lTop Elo", ...(elo.length ? elo : ["§7-"]), "", "§b§lTop Kills", ...(kills.length ? kills : ["§7-"]), "", "§a§lMost Playtime", ...(time.length ? time : ["§7-"])].join("\n");
  await showForm(player, new ActionFormData().title("§lLeaderboards").body(body).button("§0Back"));
  back(player);
}

// ---------------------------------------------------------------------------
//  Modes
// ---------------------------------------------------------------------------
async function modesMenu(player) {
  const st = settings();
  const f = new ModalFormData()
    .title("§lGame modes")
    .toggle("Free For All", { defaultValue: st.ffaEnabled })
    .toggle("Duels (queue + challenges)", { defaultValue: st.duelsEnabled })
    .toggle("Practice vs AI", { defaultValue: st.practiceEnabled })
    .dropdown(
      "Boxing (punch mode): hits to win",
      CONFIG.duels.boxingHitOptions.map((n) => `First to ${n} hits`),
      { defaultValueIndex: Math.max(0, CONFIG.duels.boxingHitOptions.indexOf(st.boxingHits ?? CONFIG.duels.boxingHitsToWin)) }
    )
    .toggle("Water Clutch (queue + training)", { defaultValue: st.clutchEnabled !== false })
    .label("§7Disabling a mode stops new joins. Players already in a game finish normally (Water Clutch: running drops are cancelled, never rated). The Boxing target applies to new duels.");
  const r = await showForm(player, f);
  if (!r || r.canceled || !guard(player)) return back(player);
  const v = r.formValues ?? [];
  const hits = CONFIG.duels.boxingHitOptions[Number(v[3] ?? -1)] ?? st.boxingHits ?? CONFIG.duels.boxingHitsToWin;
  updateSettings({ ffaEnabled: v[0] !== false, duelsEnabled: v[1] !== false, practiceEnabled: v[2] !== false, boxingHits: hits, clutchEnabled: v[4] !== false });
  const s = settings();
  if (!s.clutchEnabled) cancelAllClutch("disabled by an admin");
  msg(player, `§aModes saved: FFA ${onOff(s.ffaEnabled)}§a, Duels ${onOff(s.duelsEnabled)}§a, Practice ${onOff(s.practiceEnabled)}§a, Water Clutch ${onOff(s.clutchEnabled)}§a, Boxing first to §f${s.boxingHits}§a hits`);
  console.log(`[TierPvP] admin ${player.name} modes ffa=${s.ffaEnabled} duels=${s.duelsEnabled} practice=${s.practiceEnabled} clutch=${s.clutchEnabled}`);
  back(player);
}

// ---------------------------------------------------------------------------
//  Practice
// ---------------------------------------------------------------------------
async function practiceAdminMenu(player) {
  const st = settings();
  const runs = practiceSummary();
  const body = [
    `§fDefault difficulty: ${DIFFICULTIES[st.practiceDifficulty]?.color ?? "§f"}${DIFFICULTIES[st.practiceDifficulty]?.name ?? st.practiceDifficulty}`,
    `§fBot damage §e${st.practiceDamagePct}% §8| §fBot health §e${st.practiceHealthPct}%`,
    `§fFree bots alive: §e${freeBotCount()}/${CONFIG.practice.maxFreeBots} §8| §fFree pits §e${practiceSlotsFree()}`,
    "",
    runs.length ? "§fActive runs:" : "§7Nobody is practising.",
    ...runs.map((r) => `§7- §f${r.name} §7vs ${r.type} (${r.diff}) §a${r.w}§7/§c${r.l}`),
  ].join("\n");
  const form = new ActionFormData()
    .title("§lPractice AI")
    .body(body)
    .button("§0Difficulty & scaling", "textures/items/redstone_dust")
    .button("§0Spawn opponent here\n§8Free bot, no Elo, no respawn", "textures/items/spawn_egg")
    .button(`§cClear free bots §8(${freeBotCount()})`, "textures/items/dye_powder_red")
    .button("§0Back");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  if (res.selection === 0) {
    const f = new ModalFormData()
      .title("§lPractice settings")
      .dropdown(
        "Default difficulty (pre-selected for players)",
        DIFFICULTY_IDS.map((id) => DIFFICULTIES[id].name),
        { defaultValueIndex: Math.max(0, DIFFICULTY_IDS.indexOf(st.practiceDifficulty)) }
      )
      .slider("Bot damage %", 25, 200, { valueStep: 5, defaultValue: st.practiceDamagePct })
      .slider("Bot health %", 25, 300, { valueStep: 5, defaultValue: st.practiceHealthPct });
    const r = await showForm(player, f);
    if (!r || r.canceled || !guard(player)) return;
    const v = r.formValues ?? [];
    updateSettings({ practiceDifficulty: DIFFICULTY_IDS[Number(v[0] ?? 1)] ?? "normal", practiceDamagePct: Number(v[1] ?? 100), practiceHealthPct: Number(v[2] ?? 100) });
    msg(player, "§aPractice settings saved (applies to newly spawned opponents).");
    return practiceAdminMenu(player);
  }
  if (res.selection === 1) {
    const f = new ModalFormData()
      .title("§lSpawn opponent")
      .dropdown("Opponent", BOT_TYPE_IDS.map((id) => BOT_TYPES[id].name))
      .dropdown("Difficulty", DIFFICULTY_IDS.map((id) => DIFFICULTIES[id].name), { defaultValueIndex: Math.max(0, DIFFICULTY_IDS.indexOf(st.practiceDifficulty)) })
      .dropdown("Gear", GEAR_PRESETS);
    const r = await showForm(player, f);
    if (!r || r.canceled || !guard(player)) return;
    const v = r.formValues ?? [];
    spawnFreeBot(player, BOT_TYPE_IDS[Number(v[0] ?? 0)], DIFFICULTY_IDS[Number(v[1] ?? 1)], GEAR_PRESETS[Number(v[2] ?? 0)]);
    return;
  }
  if (res.selection === 2) {
    const n = clearFreeBots();
    msg(player, `§aRemoved ${n} free bot(s).`);
    return practiceAdminMenu(player);
  }
  back(player);
}

// ---------------------------------------------------------------------------
//  Teleport
// ---------------------------------------------------------------------------
async function teleportMenu(player) {
  const others = world.getAllPlayers().filter((p) => p.id !== player.id);
  const form = new ActionFormData().title("§lTeleport").button("§0Me -> lobby", "textures/items/bed_red").button("§cEveryone -> lobby\n§8Ends all games (duels forfeited)", "textures/items/bed_red");
  for (const o of others) form.button(`§0Me -> ${o.name}\n§8${session(o).mode}`);
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  if (res.selection === 0) return sendPlayerHome(player);
  if (res.selection === 1) {
    const c = await showForm(player, new MessageFormData().title("§lEveryone to lobby?").body("§fThis ends every FFA, duel and practice session.").button1("§cDo it").button2("§0Cancel"));
    if (!c || c.canceled || c.selection !== 0 || !guard(player)) return;
    for (const p of world.getAllPlayers()) sendPlayerHome(p);
    world.sendMessage("§eAn admin sent everyone to the lobby.");
    return;
  }
  const t = others[res.selection - 2];
  if (!t) return;
  if (session(player).mode !== "lobby") return msg(player, "§cGo to the lobby first.");
  if (!player.hasTag("tpvp_admin")) toggleBuildMode(player, true);
  teleport(player, t.location);
  msg(player, `§7Teleported to ${t.name} §8(build mode on so arena rules don't kick you back; /spawn to return)`);
}

// ---------------------------------------------------------------------------
//  Rebuild
// ---------------------------------------------------------------------------
async function rebuildMenu(player) {
  if (setupRunning() || anyBuilding()) return msg(player, "§eA build is already running. Try again when it finishes.");
  const c = await showForm(
    player,
    new MessageFormData()
      .title("§lRebuild arenas")
      .body("§fRebuild the lobby and every arena from scratch?\n§7Takes 1-2 minutes. Players in arenas are sent to the lobby first; duels end as draws/forfeits.")
      .button1("§cRebuild")
      .button2("§0Cancel")
  );
  if (!c || c.canceled || c.selection !== 0 || !guard(player)) return;
  for (const p of world.getAllPlayers()) if (session(p).mode !== "lobby") sendPlayerHome(p);
  world.sendMessage("§eRebuilding the maps. Joining games is paused for a minute...");
  console.log(`[TierPvP] admin ${player.name} started a full rebuild`);
  setupWorld(true);
}

// ---------------------------------------------------------------------------
//  Data (backups) + barrier verification
// ---------------------------------------------------------------------------
const BACKUPS = [
  { label: "pre_v2_1", name: "Before V2.1 update", auto: true },
  { label: "pre_v2_2", name: "Before V2.2 update", auto: true },
  { label: "pre_v2_4", name: "Before V2.4 update", auto: true },
  { label: "pre_v2_4_1", name: "Before V2.4.1 update", auto: true },
  { label: "pre_v2_5", name: "Before V2.5 update", auto: true },
  { label: "pre_v2_6", name: "Before V2.6 update", auto: true },
  { label: "pre_v2_7", name: "Before V2.7 update", auto: true },
  { label: "pre_v2_7_1", name: "Before V2.7.1 update", auto: true },
  { label: "pre_v2_8", name: "Before V2.8 update", auto: true },
  { label: "manual", name: "Manual backup" },
  { label: "before_restore", name: "Before last restore", auto: true },
  { label: "before_import", name: "Before last import", auto: true },
];

function backupLine(b) {
  const info = backupInfo(b.label);
  if (!info) return `§7${b.name}: §8none`;
  return `§f${b.name}: §e${info.count} §7profiles, ${new Date(info.time).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

async function dataMenu(player) {
  const body = [
    "§7Profiles are never deleted by updates or rebuilds. A full copy is saved automatically before each update (V2.1, V2.2). Playtime is stored separately and is never touched by a restore.",
    "",
    ...BACKUPS.map(backupLine),
    "",
    "§6Recent admin Elo edits",
    ...(recentEdits().length ? recentEdits().slice(0, 6).map((e) => `§7${new Date(e.t).toISOString().slice(5, 16).replace("T", " ")} §f${e.admin}§7: ${describeEdit(e)}`) : ["§8none"]),
  ].join("\n");
  const form = new ActionFormData()
    .title("§lData & barriers")
    .body(body)
    .button("§0Back up now\n§8Overwrites the manual backup", "textures/items/book_writable")
    .button("§cRestore a backup...\n§8Current data is backed up first", "textures/items/book_enchanted")
    .button("§0Verify arena barriers\n§8Finds & patches any hole, no rebuild", "textures/blocks/barrier")
    .button("§0Export to another world\n§8Same as /export, changes nothing", "textures/items/book_written")
    .button("§0Import from another world\n§8Same as /import, preview first", "textures/items/book_enchanted")
    .button("§0Back");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  if (res.selection === 0) {
    const n = writeBackup("manual");
    msg(player, n ? `§aBacked up ${n} profiles.` : "§cBackup failed (see content log).");
    return dataMenu(player);
  }
  if (res.selection === 1) {
    const avail = BACKUPS.filter((b) => backupInfo(b.label));
    if (avail.length === 0) return msg(player, "§7No backups yet.");
    const f = new ActionFormData().title("§lRestore").body("§cRestoring replaces the stored profile of every player in the backup with the backed-up version. Your current data is saved as 'Before last restore' first.");
    for (const b of avail) f.button(`§0${b.name}\n§8${backupInfo(b.label)?.count ?? 0} profiles`);
    const r = await showForm(player, f);
    if (!r || r.canceled || r.selection === undefined || !guard(player)) return;
    const b = avail[r.selection];
    const c = await showForm(player, new MessageFormData().title(`§lRestore ${b.name}?`).body(backupLine(b)).button1("§cRestore").button2("§0Cancel"));
    if (!c || c.canceled || c.selection !== 0 || !guard(player)) return;
    const n = restoreBackup(b.label);
    console.log(`[TierPvP] admin ${player.name} restored backup ${b.label} (${n} profiles)`);
    msg(player, `§aRestored ${n} profiles from '${b.name}'.`);
    for (const p of world.getAllPlayers()) updateNameTag(p);
    requestLeaderboardRefresh();
    return;
  }
  if (res.selection === 2) {
    if (setupRunning() || anyBuilding()) return msg(player, "§eA build is running; it verifies its barriers itself when it finishes.");
    const list = [...ALL_ARENAS.filter((a) => a.ready), ...(AFK_ARENA.ready ? [AFK_ARENA] : [])];
    msg(player, `§7Verifying ${list.length} arenas...`);
    let bad = 0;
    for (const a of list) {
      const ok = await verifyArena(a);
      if (!ok) bad++;
    }
    msg(player, bad ? `§c${bad} arena(s) could not be fully verified (unloaded?). Run it again or rebuild.` : `§aAll ${list.length} arena barrier boxes are sealed.`);
    return;
  }
  if (res.selection === 3) return exportMenu(player);
  if (res.selection === 4) return importMenu(player);
  back(player);
}

// ---------------------------------------------------------------------------
//  Events (V2.3)
// ---------------------------------------------------------------------------
export async function eventsMenu(player) {
  if (!guard(player)) return;
  const st = eventStatus();
  const E = CONFIG.events;
  const line =
    st.state === "running"
      ? `§aRunning: §f${EVENT_NAMES[st.kind]} §7in ${st.arenaId} (${st.left}s left)${st.chaos ? `\n§5CHAOS phase ${st.chaos.phase}/${st.chaos.phases}: §f${st.chaos.kids.map((k) => EVENT_NAMES[k.kind]).join(" + ") || "between phases"}` : ""}`
      : st.state === "warning"
        ? `§eStarting: §f${EVENT_NAMES[st.kind]} §7in ${st.arenaId} (${st.left}s)`
        : st.state === "off"
          ? "§cEvents are switched off."
          : `§7Next event in about §f${st.next ?? "?"}s §7(needs ${E.minPlayers}+ players in one FFA arena).`;
  const form = new ActionFormData()
    .title("§lEvents")
    .body(`${line}${st.pendingCleanup ? "\n§eCleaning up an interrupted event (waits until its arena is loaded)." : ""}\n\n§7Random every ${E.minGapSeconds / 60}-${E.maxGapSeconds / 60} min, FFA only, never in duels or practice.`)
    .button(settings().eventsEnabled ? "§0Switch events §4OFF" : "§0Switch events §2ON", "textures/items/redstone_dust")
    .button("§0Stop current event", "textures/blocks/barrier");
  for (const k of EVENT_KINDS) form.button(`§0Start ${EVENT_NAMES[k]}\n§8${ADMIN_ONLY_EVENTS.includes(k) ? "Admin only - choose the Elo pool" : "Busiest FFA arena, after the warning"}`);
  form.button("§0Back");
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return;
  const sel = res.selection;
  if (sel === 0) {
    setEventsEnabled(!settings().eventsEnabled);
    msg(player, `§7Events are now ${onOff(settings().eventsEnabled)}§7.`);
    return eventsMenu(player);
  }
  if (sel === 1) {
    msg(player, stopEvent() ? "§7Event stopped and cleaned up." : "§7No event is running.");
    return eventsMenu(player);
  }
  const kind = EVENT_KINDS[sel - 2];
  if (kind === "elo_rain") return eloRainMenu(player);
  if (kind) {
    const err = forceEvent(kind);
    return msg(player, err ? `§c${err}` : `§a${EVENT_NAMES[kind]} announced.`);
  }
  back(player);
}

/**
 * V2.8 ELO RAIN (admin only): choose the Elo pool, then it is announced in the
 * busiest FFA arena. The pool is split into drops and never exceeded.
 */
async function eloRainMenu(player) {
  if (!guard(player)) return;
  const c = CONFIG.events.elo_rain;
  const form = new ModalFormData().title("§a§lELO RAIN").slider(`§7Elo pool (split into up to ${c.drops} drops)`, c.minPool, c.maxPool, { valueStep: 10, defaultValue: c.pool });
  const res = await showForm(player, form);
  if (!res || res.canceled || !guard(player)) return;
  const pool = clampPool(/** @type {any} */ (res).formValues?.[0], c);
  const err = forceEvent("elo_rain", undefined, { pool });
  msg(player, err ? `§c${err}` : `§aELO RAIN announced with a pool of §f${pool} Elo§a.`);
}

// ---------------------------------------------------------------------------
//  Stats
// ---------------------------------------------------------------------------
async function statsMenu(player) {
  flushAll();
  const profiles = allProfiles();
  const ffa = MAP_IDS.map((id) => `${id} ${ffaCount(id)}`).join(", ");
  const tiers = TIERS.map((t) => `${t.color}${t.id} ${profiles.filter((p) => tierOf(p).id === t.id).length}`).join(" §8| ");
  let props = 0;
  try {
    props = world.getDynamicPropertyTotalByteCount();
  } catch {}
  const body = [
    `§fOnline: §e${world.getAllPlayers().length} §8| §fKnown players: §e${profiles.length}`,
    `§fFFA: §e${ffa}`,
    `§fDuels active: §e${activeDuelCount()} §8| §fQueued: §e${totalQueued()}`,
    `§fPractice runs: §e${activePracticeCount()} §8| §fFree bots: §e${freeBotCount()}`,
    `§fTier spread: ${tiers}`,
    `§fTotal kills: §e${profiles.reduce((n, p) => n + p.kills, 0)} §8| §fCombat logs: §c${profiles.reduce((n, p) => n + (p.combatLogs ?? 0), 0)}`,
    `§fUptime (script): §e${fmtDuration((Date.now() - startedMs) / 1000)} §8| §fTick §e${system.currentTick}`,
    `§fWorld storage used: §e${Math.round(props / 1024)} KB`,
    `§fBuild running: ${setupRunning() || anyBuilding() ? "§eyes" : "§7no"}`,
  ].join("\n");
  await showForm(player, new ActionFormData().title("§lServer stats").body(body).button("§0Back"));
  back(player);
}

// ---------------------------------------------------------------------------
//  Build mode
// ---------------------------------------------------------------------------
function toggleBuildMode(player, forceOn = false) {
  if (player.hasTag("tpvp_admin") && !forceOn) {
    player.removeTag("tpvp_admin");
    msg(player, "§7Admin build mode §cOFF§7.");
    sendToLobby(player);
  } else {
    player.addTag("tpvp_admin");
    msg(player, "§7Admin build mode §aON§7 (switch to creative to edit).");
  }
  sound(player, "random.click");
}
