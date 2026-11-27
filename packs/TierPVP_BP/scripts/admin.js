// =============================================================================
//  /admin panel (server-ui forms).
//
//  Permission is checked SERVER-SIDE on every action (not just when the menu
//  opens): the player's name must be in CONFIG.admin.names (default MADHUP),
//  or — only if CONFIG.admin.allowOperators — be a world operator. Clients
//  cannot fake a form response for a form they were never sent, and every
//  handler re-checks anyway.
// =============================================================================
import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { showForm, msg, sound, kd, playerById, teleport } from "./util.js";
import { allProfiles, findProfileByName, profileOf, save, resetProfile, topByElo, topByKills, backupInfo, writeBackup, restoreBackup } from "./data.js";
import { TIERS, tierOf, tierBadge, tierLabel } from "./tiers.js";
import { isAdminName, displayBadge, adminBadge } from "./titles.js";
import { settings, updateSettings } from "./settings.js";
import { playtimeSeconds, setPlaytime, topByPlaytime, flushAll } from "./playtime.js";
import { fmtDuration } from "./format.js";
import { BOT_TYPES, BOT_TYPE_IDS, DIFFICULTIES, DIFFICULTY_IDS, GEAR_PRESETS } from "./practicedefs.js";
import { spawnFreeBot, clearFreeBots, freeBotCount, practiceSummary, activePracticeCount, practiceSlotsFree, leavePractice } from "./practice.js";
import { activeDuelCount, totalQueued, forfeit } from "./duels.js";
import { ffaCount } from "./ffa.js";
import { MAP_IDS } from "./maps.js";
import { setupWorld, setupRunning } from "./setup.js";
import { anyBuilding, ALL_ARENAS, AFK_ARENA, verifyArena } from "./arenas.js";
import { sendToLobby, updateNameTag, requestLeaderboardRefresh } from "./lobby.js";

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
  const form = new ActionFormData()
    .title(`§l${adminBadge(0)} §r§lPanel`)
    .body(`§7Welcome, ${displayBadge(player.name, tierOf(profileOf(player)))} §f${player.name}§7.\n§7Online: §f${online} §8| §7Duels: §f${activeDuelCount()} §8| §7Practice: §f${activePracticeCount()}`)
    .button(`§0Players §8(${online} online)\n§8Elo, tier, playtime, actions`, "textures/items/name_tag")
    .button("§0Leaderboards\n§8Elo, kills, playtime", "textures/items/nether_star")
    .button(`§0Game modes\n§8FFA ${onOff(st.ffaEnabled)} §8Duels ${onOff(st.duelsEnabled)} §8Practice ${onOff(st.practiceEnabled)}`, "textures/items/comparator")
    .button(`§0Practice AI\n§8Difficulty, spawn / clear opponents`, "textures/items/netherite_sword")
    .button("§0Teleport\n§8Lobby / to a player", "textures/items/ender_pearl")
    .button("§0Rebuild arenas\n§8Lobby, FFA, duel and practice maps", "textures/items/iron_pickaxe")
    .button("§0Server stats", "textures/items/clock_item")
    .button(`§0Build mode: ${player.hasTag("tpvp_admin") ? "§2ON" : "§4OFF"}\n§8Bypass spawn protection`, "textures/items/brick")
    .button("§0Data & barriers\n§8Backups, restore, verify arena walls", "textures/items/book_writable");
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
  }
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
    form.button(`${onlineIds.has(p.id) ? "§2●" : "§8○"} ${displayBadge(p.name, t)} §0${p.name}\n§8${p.elo} Elo | ${fmtDuration(playtimeSeconds(p.id))} played`);
  }
  const res = await showForm(player, form);
  if (!res || res.canceled || res.selection === undefined || !guard(player)) return back(player);
  if (res.selection === 0) {
    const f = new ModalFormData().title("§lFind player").textField("Name (or the start of it)", "MADHUP");
    const r = await showForm(player, f);
    if (!r || r.canceled || !guard(player)) return;
    const name = String(r.formValues?.[0] ?? "").trim();
    const p = name ? findProfileByName(name) : undefined;
    if (!p) return msg(player, `§cNo profile found for '${name}'.`);
    return playerActions(player, p.id);
  }
  const p = shown[res.selection - 1];
  if (p) return playerActions(player, p.id);
}

function profileSummary(p) {
  const t = tierOf(p);
  const online = playerById(p.id);
  const s = online ? session(online) : undefined;
  return [
    `${displayBadge(p.name, t)} §f§l${p.name}§r ${online ? `§2online §8(${s?.mode})` : "§8offline"}`,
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
    .button("§0Set Elo", "textures/items/emerald")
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
    const f = new ModalFormData().title(`§lElo: ${p.name}`).textField(`Current: ${p.elo}. New overall Elo (0-5000):`, String(p.elo), { defaultValue: String(p.elo) });
    const r = await showForm(player, f);
    if (!r || r.canceled || !guard(player)) return;
    const v = Math.round(Number(r.formValues?.[0]));
    if (!Number.isFinite(v) || v < 0 || v > 5000) return msg(player, "§cEnter a number from 0 to 5000.");
    setElo(player, id, v);
  } else if (action === "tier") {
    const options = ["Unranked", ...[...TIERS].reverse().map((t) => `${t.id} - ${t.title} (${t.min})`)];
    const f = new ModalFormData().title(`§lTier: ${p.name}`).dropdown(`Current: ${tierOf(p).id}`, options, { defaultValueIndex: tierOf(p).rank });
    const r = await showForm(player, f);
    if (!r || r.canceled || !guard(player)) return;
    const idx = Number(r.formValues?.[0] ?? 0);
    const elo = idx === 0 ? Math.min(p.elo, TIERS[TIERS.length - 1].min - 1, CONFIG.elo.start) : [...TIERS].reverse()[idx - 1].min;
    setElo(player, id, Math.max(0, elo));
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
    const c = await showForm(player, new MessageFormData().title("§lReset stats?").body(`§fReset §e${p.name}§f's Elo, tiers, kills, deaths and duel record?\n§7Playtime and practice record are kept.`).button1("§cReset").button2("§0Cancel"));
    if (!c || c.canceled || c.selection !== 0 || !guard(player)) return;
    resetProfile(p);
    const t = playerById(id);
    if (t) {
      updateNameTag(t);
      msg(t, "§eYour stats were reset by an admin.");
    }
    requestLeaderboardRefresh();
    msg(player, `§aReset ${p.name}'s stats.`);
    console.log(`[TierPvP] admin ${player.name} reset ${p.name}`);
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

function setElo(admin, id, elo) {
  const p = freshProfile(id);
  if (!p) return;
  const before = p.elo;
  p.elo = elo;
  p.peak = Math.max(p.peak, elo);
  p.placed = true; // an admin-set rating ends placement
  save(p);
  const t = playerById(id);
  if (t) {
    updateNameTag(t);
    msg(t, `§eAn admin set your Elo: §7${before} §8→ §f${elo} §7(${tierLabel(tierOf(p))}§7)`);
  }
  requestLeaderboardRefresh();
  msg(admin, `§aSet ${p.name}'s Elo to ${elo} (${tierBadge(tierOf(p))}§a).`);
  console.log(`[TierPvP] admin ${admin.name} set ${p.name} Elo ${before} -> ${elo}`);
}

/** Safely end whatever the player is doing and send them to spawn. */
function sendPlayerHome(t) {
  const s = session(t);
  if (s.mode === "duel" || s.duelId !== undefined) forfeit(t.id, "sent to lobby by an admin");
  else if (s.mode === "practice") leavePractice(t.id, true);
  else sendToLobby(t);
}

// ---------------------------------------------------------------------------
//  Leaderboards
// ---------------------------------------------------------------------------
async function leaderboardsMenu(player) {
  const elo = topByElo().map((p, i) => `§7#${i + 1} ${displayBadge(p.name, tierOf(p))} §f${p.name} §7- §e${p.elo}`);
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
    .label("§7Disabling a mode stops new joins. Players already in a game finish normally. The Boxing target applies to new duels.");
  const r = await showForm(player, f);
  if (!r || r.canceled || !guard(player)) return back(player);
  const v = r.formValues ?? [];
  const hits = CONFIG.duels.boxingHitOptions[Number(v[3] ?? -1)] ?? st.boxingHits ?? CONFIG.duels.boxingHitsToWin;
  updateSettings({ ffaEnabled: v[0] !== false, duelsEnabled: v[1] !== false, practiceEnabled: v[2] !== false, boxingHits: hits });
  const s = settings();
  msg(player, `§aModes saved: FFA ${onOff(s.ffaEnabled)}§a, Duels ${onOff(s.duelsEnabled)}§a, Practice ${onOff(s.practiceEnabled)}§a, Boxing first to §f${s.boxingHits}§a hits`);
  console.log(`[TierPvP] admin ${player.name} modes ffa=${s.ffaEnabled} duels=${s.duelsEnabled} practice=${s.practiceEnabled}`);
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
  { label: "manual", name: "Manual backup" },
  { label: "before_restore", name: "Before last restore", auto: true },
];

function backupLine(b) {
  const info = backupInfo(b.label);
  if (!info) return `§7${b.name}: §8none`;
  return `§f${b.name}: §e${info.count} §7profiles, ${new Date(info.time).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

async function dataMenu(player) {
  const body = [
    "§7Profiles are never deleted by updates or rebuilds. A full copy was saved automatically before the V2.1 migration. Playtime is stored separately and is never touched by a restore.",
    "",
    ...BACKUPS.map(backupLine),
  ].join("\n");
  const form = new ActionFormData()
    .title("§lData & barriers")
    .body(body)
    .button("§0Back up now\n§8Overwrites the manual backup", "textures/items/book_writable")
    .button("§cRestore a backup...\n§8Current data is backed up first", "textures/items/book_enchanted")
    .button("§0Verify arena barriers\n§8Finds & patches any hole, no rebuild", "textures/blocks/barrier")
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
  back(player);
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
