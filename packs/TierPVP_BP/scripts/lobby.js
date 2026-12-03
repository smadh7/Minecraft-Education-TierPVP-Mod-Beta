// =============================================================================
//  Spawn lobby: teleporting players home, name tags (tier titles above heads,
//  rainbow ADMIN tag), floating leaderboards / info boards, clickable NPCs,
//  light ambient particles, and the personal stats line in the action bar.
// =============================================================================
import { world, system } from "@minecraft/server";
import { tagLineOf } from "./eventhooks.js";
import { CONFIG } from "./config.js";
import { dim, teleport, isValid, actionbar, kd } from "./util.js";
import { session } from "./state.js";
import { giveLobbyItems, purgeFightItems, atZeroHealth } from "./kitapply.js";
import { profileOf, save, topByElo, topByKills, syncScores, refreshSidebar, allProfiles, OBJ, setScoreCached } from "./data.js";
import { TIERS, tierOf, tierBadge } from "./tiers.js";
import { LOBBY_HOLOS, MAPS, MAP_IDS } from "./maps.js";
import { LOBBY2_NPCS, LOBBY2_PODIUMS, podiumSkin } from "./lobbymap.js";
import { ANNEX_NPCS, ANNEX_HOLOS } from "./annexmap.js";
import { isAnnexBuilt } from "./arenas.js";
import { KITS } from "./kits.js";
import { overheadTag, isAdminName, profileBadge } from "./titles.js";
import { titleTag, adminTitleShown } from "./cosmetics.js";
import { dynHolders, onDynamicChange } from "./titlefx.js";
import { playtimeSeconds, topByPlaytime } from "./playtime.js";
import { fmtDuration } from "./format.js";
import { DIFFICULTIES, DIFFICULTY_IDS } from "./practicedefs.js";
import { playPendingUnlock, inCutscene } from "./rankfx.js";
import { fireArenaExit } from "./hooks.js";
import { nearPiccolo, piccoloAura, applyCape } from "./cape.js";
import { feedPiccolo } from "./quests.js";
import { isDone } from "./questlogic.js";

/** V2.12 CAPED AURA: standing next to the Piccolo statue (checked once a second for AFK players). */
function piccoloCheck(pl, s) {
  let p;
  try {
    p = profileOf(pl);
    if (isDone(p, "caped_aura")) {
      s.piccoloDone = true; // never checked again this session
      return;
    }
    if (!nearPiccolo(pl.location)) return;
  } catch {
    return;
  }
  feedPiccolo(pl); // completes the quest, grants CAPE + CAPE AURA and saves at once
  if (isDone(p, "caped_aura")) {
    s.piccoloDone = true;
    applyCapeSoon(pl);
  }
}

function applyCapeSoon(pl) {
  system.runTimeout(() => {
    if (isValid(pl)) applyCape(pl, profileOf(pl));
  }, 2);
}

const W = CONFIG.world;
const HOLO_TYPE = "tpvp:hologram";
const HOLO_TAG = "tpvp_holo";
const NPC_TYPE = "tpvp:lobby_npc";
const NPC_TAG = "tpvp_npc";
const PODIUM_TAG = "tpvp_podium";
const V2 = W.lobbyVersion >= 2;
/** V2.5 (lobby revision 4): the annex south of spawn is part of the lobby. */
const V4 = W.lobbyVersion >= 4;
/** Every clickable lobby NPC (spawn lobby + annex). */
export const ALL_LOBBY_NPCS = V4 ? [...LOBBY2_NPCS, ...ANNEX_NPCS] : LOBBY2_NPCS;
/** NPCs to keep right now: the annex ones only once the annex is built (never floating over nothing). */
function npcList() {
  return V4 && isAnnexBuilt() ? ALL_LOBBY_NPCS : LOBBY2_NPCS;
}
/** Hologram ids to keep right now (annex boards only once the annex is built; its gate signs always). */
function holoIds() {
  const annex = V4 && isAnnexBuilt();
  return Object.keys(LOBBY_HOLOS).filter((id) => annex || !ANNEX_HOLOS[id] || id.startsWith("annexGate"));
}
/** Entity search radius around the lobby centre (covers the annex too). */
const SEARCH_R = V4 ? 140 : 100;

export function lobbySpawn() {
  return W.lobbySpawn;
}

/**
 * Send a player to spawn with the lobby hotbar.
 * @param {{pos:{x:number,y:number,z:number}, look?:{x:number,y:number,z:number}}} [at] V2.5: arrive here instead of the spawn point (still the lobby: e.g. next to the Water Clutch towers)
 */
export function sendToLobby(player, silent = false, at = undefined) {
  if (!isValid(player)) return;
  const s = session(player);
  if (s.arenaId) fireArenaExit({ playerId: player.id, playerName: player.name, arenaId: s.arenaId, kitId: s.kitId, reason: "lobby" });
  s.mode = "lobby";
  s.arenaId = undefined;
  s.kitId = undefined;
  s.eventKitId = undefined;
  s.duelId = undefined;
  s.lastAttacker = undefined;
  // V2.12: a player at 0 HP is mid-death: never teleport / re-kit them (their
  // respawn - main.js - brings them here clean). Session state is reset above.
  if (atZeroHealth(player)) return;
  try {
    player.setSpawnPoint({ dimension: dim(), x: Math.floor(W.lobbySpawn.x), y: Math.floor(W.lobbySpawn.y), z: Math.floor(W.lobbySpawn.z) });
  } catch {}
  if (at) teleport(player, at.pos, at.look);
  else teleport(player, W.lobbySpawn, { x: W.lobby.x + 0.5, y: W.lobbySpawn.y, z: W.lobby.z - 20 });
  giveLobbyItems(player);
  // V2.2: re-check a few ticks later (items can come back after a respawn).
  for (const t of [3, 20, 60]) system.runTimeout(() => isValid(player) && purgeFightItems(player, true), t);
  updateNameTag(player);
  if (!silent) hudNotice(player, "§7Welcome back to spawn");
  // A title unlocked mid-fight is celebrated now, in safety.
  system.runTimeout(() => playPendingUnlock(player), 30);
}

let rainbowPhase = 0;
// V2.4: a dynamic title (#1-#3 Elo, Veteran) changed hands.
onDynamicChange(() => {
  updateAllNameTags();
  requestLeaderboardRefresh();
});

/** Tier tag above the head (admins: animated rainbow ADMIN line on top). */
export function updateNameTag(player) {
  if (!isValid(player)) return;
  const p = profileOf(player);
  try {
    // V2.4.1: "[ADMIN] [LT4] Name" when ADMIN is equipped, otherwise
    // "[LT4] Name" with the equipped cosmetic title on ONE line below.
    // Never both, never a title glued to the end of the name.
    const base = overheadTag(player.name, tierOf(p), rainbowPhase, { admin: adminTitleShown(p), title: titleTag(p, dynHolders()) });
    // V2.3: minigame events add a line above the name (bounty, cosmic...).
    const extra = tagLineOf(player.id);
    const tag = [extra, base].filter(Boolean).join("\n");
    if (player.nameTag !== tag) player.nameTag = tag;
  } catch {}
  syncScores(player);
}

export function updateAllNameTags() {
  for (const p of world.getAllPlayers()) updateNameTag(p);
}

/** Show health under names (scoreboard BelowName slot). */
export function updateHealthScores() {
  if (!CONFIG.healthBelowName) return;
  if (!world.scoreboard.getObjective(OBJ.hp)) return;
  for (const p of world.getAllPlayers()) {
    try {
      const hp = p.getComponent("minecraft:health");
      if (hp) setScoreCached(OBJ.hp, p, Math.ceil(hp.currentValue)); // V2.8.1: only changed values are sent
    } catch {}
  }
}

// ---------------------------------------------------------------------------
//  Live counters (lazy imports avoided: these are set by main.js)
// ---------------------------------------------------------------------------
/** @type {{ffaCount:(id:string)=>number, activeDuels:()=>number, queued:()=>number, practicing:()=>number}} */
const live = { ffaCount: () => 0, activeDuels: () => 0, queued: () => 0, practicing: () => 0 };
/** Wire live counters from modules that import lobby.js (avoids import cycles at load). */
export function setLobbyCounters(c) {
  Object.assign(live, c);
}

// ---------------------------------------------------------------------------
//  Hologram texts
// ---------------------------------------------------------------------------
const SEP = "§8------------------------";
const medal = (i) => (i === 0 ? "§6#1" : i === 1 ? "§f#2" : i === 2 ? "§c#3" : `§7#${i + 1}`);


function eloLines() {
  const lines = ["§6§lTOP ELO §r§7(Overall)", SEP];
  const top = topByElo();
  if (top.length === 0) lines.push("§7No ranked fights yet!");
  top.forEach((p, i) => lines.push(`${medal(i)} ${profileBadge(p, tierOf(p))} §f${p.name} §7- §e${p.elo}`));
  lines.push(SEP, "§7Updates live");
  return lines.join("\n");
}

function holoText(id) {
  if (id.startsWith("ffaMap_")) {
    const mapId = id.slice(7);
    const n = live.ffaCount(mapId);
    return `§f§l${MAPS[mapId]?.name ?? mapId}\n${n > 0 ? `§a${n} playing` : "§7empty - be the first!"}`;
  }
  if (id.startsWith("podium")) {
    const i = Number(id.slice(6)) - 1;
    const p = topByElo(3)[i];
    const head = ["§6§l#1", "§f§l#2", "§c§l#3"][i];
    if (!p) return `${head}\n§7???`;
    return `${head}\n${profileBadge(p, tierOf(p))} §f§l${p.name}\n§e${p.elo} Elo`;
  }
  switch (id) {
    case "welcome":
      return V2
        ? ["§6§lTIER §e§lPVP §r§8| §7Network Hub", "§cFFA §7east  §bDuels §7west  §dPractice §7south", V4 ? "§6Leaderboards §7north  §bWater Clutch §7south gates" : "§6Leaderboards §7north", "§fClick the NPCs or use your hotbar!"].join("\n")
        : ["§6§lTIER §e§lPVP", "§7Java-style ranked PvP", "§fUse your hotbar or §e/duel §f/ §e/ffa"].join("\n");
    case "topElo":
      return eloLines();
    case "topKills": {
      const lines = ["§b§lTOP KILLS", SEP];
      const top = topByKills();
      if (top.length === 0) lines.push("§7No kills yet!");
      top.forEach((p, i) => lines.push(`${medal(i)} ${tierBadge(tierOf(p))} §f${p.name} §7- §b${p.kills} §8(${p.bestStreak} streak)`));
      return lines.join("\n");
    }
    case "topPlaytime": {
      const lines = ["§a§lMOST PLAYTIME", SEP];
      const top = topByPlaytime();
      if (top.length === 0) lines.push("§7Nobody yet!");
      top.forEach((e, i) => {
        const prof = allProfiles().find((q) => q.id === e.id);
        lines.push(`${medal(i)} §f${e.name} §7- §a${fmtDuration(e.seconds)}`);
      });
      return lines.join("\n");
    }
    case "tiers": {
      const lines = ["§a§lTIER LADDER", SEP];
      for (const t of TIERS) lines.push(`${t.color}§l${t.id}§r ${t.color}${t.title} §7- ${t.min}+`);
      lines.push(`§7Unranked §8- below ${TIERS[TIERS.length - 1].min}`, SEP, "§7FFA kill §a0.7x §7| Duel win §a1.2x");
      return lines.join("\n");
    }
    case "howto":
      return [
        "§e§lHOW TO PLAY",
        "§fSword item §7- Duels (ranked queue / challenge)",
        `§fAxe item §7- Free For All (${MAP_IDS.length} maps)`,
        "§fStar §7- Profile & leaderboards",
        `§7${KITS.length} kits | /duel <name> | /accept | /spawn`,
      ].join("\n");
    case "gateN":
      return "§6§lLEADERBOARDS";
    case "gateE":
      return `§c§lFREE FOR ALL\n§7${MAP_IDS.reduce((n, id) => n + live.ffaCount(id), 0)} playing`;
    case "gateW":
      return `§b§lDUELS\n§7${live.activeDuels()} active §8· §7${live.queued()} queued`;
    case "gateS":
      return `§d§lPRACTICE §r§7vs AI\n§7${live.practicing()} training`;
    case "ffaInfo":
      return ["§c§lFREE FOR ALL", SEP, "§7Kill = §a0.7x §7Elo", "§7Kit refill + heal on every kill", "§75s spawn protection (no hits either way)", "§7Blocks you place vanish after 20s", "§cCombat logging = defeat + loot drop", SEP, "§8Click the NPC or use the axe item"].join("\n");
    case "duelInfo":
      return [`§b§lRANKED DUELS`, "§7Win = §a1.2x §7Elo", `§f${live.activeDuels()} §7active §8· §f${live.queued()} §7in queue`, "§8/duel <player> · /queue <kit>"].join("\n");
    case "kitsA":
    case "kitsB": {
      const half = Math.ceil(KITS.length / 2);
      const list = id === "kitsA" ? KITS.slice(0, half) : KITS.slice(half);
      const lines = [`§e§lKITS §r§7(${id === "kitsA" ? 1 : 2}/2)`, SEP];
      for (const k of list) lines.push(`${k.category === "tier" ? "§6" : "§f"}${k.name} §8- §7${k.desc.length > 30 ? k.desc.slice(0, 29) + "…" : k.desc}`);
      lines.push(SEP, "§6Gold §7= MCTiers gamemode");
      return lines.join("\n");
    }
    case "practiceInfo":
      return ["§d§lPRACTICE vs AI", SEP, "§4Netherite Boss §7· §fSword §7· §fAxe §7· §fArcher §7· §fPot", "§7Totems, gapples, pearls, ground slam", "§aNever changes your Elo", SEP, "§8Click the NPC or type /practice"].join("\n");
    case "practiceTop": {
      const lines = ["§4§lBOSS SLAYERS", SEP];
      const top = allProfiles()
        .filter((p) => p.practice?.boss > 0)
        .sort((a, b) => b.practice.boss - a.practice.boss)
        .slice(0, 8);
      if (top.length === 0) lines.push("§7Nobody has beaten the boss yet!");
      top.forEach((p, i) => lines.push(`${medal(i)} §f${p.name} §7- §c${p.practice.boss} §7kills`));
      return lines.join("\n");
    }
    case "practiceDiff": {
      const lines = ["§5§lDIFFICULTIES", SEP];
      for (const id of DIFFICULTY_IDS) {
        const d = DIFFICULTIES[id];
        const extras = [d.heals ? `${d.heals} heals` : "", d.pearl ? "pearls" : "", d.slam ? "slam" : ""].filter(Boolean).join(", ");
        lines.push(`${d.color}§l${d.name}§r §7${d.damage} dmg${extras ? `, ${extras}` : ""}`);
      }
      return lines.join("\n");
    }
    case "rules":
      return [
        "§e§lRULES & HOW TO PLAY",
        SEP,
        "§f/duel <player> §7- challenge §8| §f/queue §7- ranked",
        "§f/ffa §7- free for all §8| §f/practice §7- vs AI",
        "§f/stats §7- profile §8| §f/playtime §7- time played",
        "§f/spawn §7- back here §8| §f/c <msg> §7- tier chat",
        SEP,
        "§cNo combat logging §7(counts as a defeat)",
        "§7Attribute swapping works like Java 1.21",
      ].join("\n");
  }
  for (const fn of holoTextFns) {
    const t = fn(id);
    if (typeof t === "string") return t;
  }
  return "";
}

/** V2.5: extra hologram texts (annex boards) provided by other modules: (id) => text | undefined. */
const holoTextFns = [];
export function addHoloText(fn) {
  holoTextFns.push(fn);
}
/** V2.5: extra ids refreshed with the cheap live counters. */
const liveExtra = [];
export function addLiveHolos(ids) {
  liveExtra.push(...ids);
}

function holoLoc(id) {
  const o = LOBBY_HOLOS[id];
  return { x: W.lobby.x + o.x, y: W.lobby.y + o.y, z: W.lobby.z + o.z };
}

function lobbyLoaded() {
  try {
    return dim().isChunkLoaded({ x: W.lobby.x, y: W.lobby.y, z: W.lobby.z });
  } catch {
    return false;
  }
}

/**
 * Find or spawn each hologram, keep exactly one per id, remove old ones.
 * @param {string[]} [only] refresh only these ids (fast path for live counters)
 */
export function refreshHolograms(only = undefined) {
  if (!lobbyLoaded()) return;
  const d = dim();
  const center = { x: W.lobby.x, y: W.lobby.y, z: W.lobby.z };
  let existing = [];
  try {
    existing = d.getEntities({ type: HOLO_TYPE, location: center, maxDistance: SEARCH_R });
  } catch {
    return;
  }
  const ids = holoIds();
  if (!only) {
    // Remove holograms of ids that no longer exist (e.g. after the V1 -> V2 lobby).
    for (const e of existing) {
      try {
        if (!ids.some((id) => e.hasTag(`${HOLO_TAG}_${id}`))) e.remove();
      } catch {}
    }
  }
  for (const id of only ?? ids) {
    if (!LOBBY_HOLOS[id] || !ids.includes(id)) continue;
    const tag = `${HOLO_TAG}_${id}`;
    const mine = existing.filter((e) => {
      try {
        return e.isValid && e.hasTag(tag);
      } catch {
        return false;
      }
    });
    let ent = mine[0];
    for (const extra of mine.slice(1)) {
      try {
        extra.remove();
      } catch {}
    }
    const loc = holoLoc(id);
    if (!ent) {
      try {
        ent = d.spawnEntity(HOLO_TYPE, loc);
        ent.addTag(HOLO_TAG);
        ent.addTag(tag);
      } catch {
        continue;
      }
    }
    try {
      if (!only) ent.teleport(loc);
      const text = holoText(id);
      if (ent.nameTag !== text) ent.nameTag = text;
    } catch {}
  }
}

const LIVE_IDS = ["gateE", "gateW", "gateS", "duelInfo", ...MAP_IDS.map((id) => `ffaMap_${id}`)];
/** Cheap refresh of the live player counters (every few seconds). */
export function refreshLiveHolograms() {
  refreshHolograms([...LIVE_IDS, ...liveExtra].filter((id) => LOBBY_HOLOS[id]));
}

let refreshQueued = false;
/** Throttled refresh (called on every kill). */
export function requestLeaderboardRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  system.runTimeout(() => {
    refreshQueued = false;
    refreshHolograms();
    refreshSidebar();
    refreshPodiums();
  }, 10);
}

/** Immediate refresh (admin Elo edits / resets: show the result right away). */
export function refreshLeaderboardsNow() {
  try {
    refreshHolograms();
    refreshSidebar();
    refreshPodiums();
  } catch (e) {
    console.warn(`[TierPvP] leaderboard refresh failed: ${e}`);
  }
}

// ---------------------------------------------------------------------------
//  NPCs (V2 lobby)
// ---------------------------------------------------------------------------
export function refreshNpcs() {
  if (!V2 || !lobbyLoaded()) return;
  const d = dim();
  const center = { x: W.lobby.x, y: W.lobby.y, z: W.lobby.z };
  let existing = [];
  try {
    existing = d.getEntities({ type: NPC_TYPE, location: center, maxDistance: SEARCH_R });
  } catch {
    return;
  }
  for (const e of existing) {
    try {
      if (e.hasTag(PODIUM_TAG)) continue; // podium mannequins: refreshPodiums()
      if (e.hasTag("tpvp_flash")) continue; // V2.4 Victory Flash preview stand-in (flash.js removes it)
      if (!npcList().some((n) => e.hasTag(`${NPC_TAG}_${n.id}`))) e.remove();
    } catch {}
  }
  for (const npc of npcList()) {
    const tag = `${NPC_TAG}_${npc.id}`;
    const mine = existing.filter((e) => {
      try {
        return e.isValid && e.hasTag(tag);
      } catch {
        return false;
      }
    });
    for (const extra of mine.slice(1)) {
      try {
        extra.remove();
      } catch {}
    }
    const loc = { x: W.lobby.x + npc.x, y: W.lobby.y + npc.y, z: W.lobby.z + npc.z };
    let ent = mine[0];
    if (!ent) {
      try {
        ent = d.spawnEntity(NPC_TYPE, loc);
        ent.addTag(NPC_TAG);
        ent.addTag(tag);
        ent.triggerEvent(`tpvp:variant_${npc.variant}`);
        const e = ent;
        system.runTimeout(() => {
          if (!isValid(e)) return;
          for (const [slot, item] of Object.entries(npc.gear)) {
            try {
              e.runCommand(`replaceitem entity @s ${slot} 0 ${item}`);
            } catch {}
          }
        }, 2);
      } catch {
        continue;
      }
    }
    try {
      if (ent.getDynamicProperty("tpvp:action") !== npc.action) ent.setDynamicProperty("tpvp:action", npc.action); // 2.8.1: write only on change
      if (ent.nameTag !== npc.name) ent.nameTag = npc.name;
      const l = ent.location;
      if ((l.x - loc.x) ** 2 + (l.y - loc.y) ** 2 + (l.z - loc.z) ** 2 > 0.5) ent.teleport(loc);
    } catch {}
  }
  refreshPodiums();
}

// ---------------------------------------------------------------------------
//  Podium mannequins (V2.2): decorative NPCs on the #1 / #2 / #3 podium.
//  Same stable custom entity as the menu NPCs (immune, can't move or be
//  pushed). Name tag = live Top Elo leaderboard; skin = Steve or Alex,
//  picked from the player's name (stable per player); each place has its
//  own armour (gold / iron / copper). Clicking one opens that player's
//  profile. When nobody holds a place yet the mannequin shows "???".
// ---------------------------------------------------------------------------
export function podiumName(rank, p) {
  const head = LOBBY2_PODIUMS[rank - 1]?.head ?? `§7#${rank}`;
  if (!p) return `${head}\n§7???`;
  return `${head} ${profileBadge(p, tierOf(p))}\n§f§l${p.name}\n§e${p.elo} Elo`;
}

export function refreshPodiums() {
  if (!V2 || !lobbyLoaded()) return;
  const d = dim();
  const center = { x: W.lobby.x, y: W.lobby.y, z: W.lobby.z };
  let existing = [];
  try {
    existing = d.getEntities({ type: NPC_TYPE, location: center, maxDistance: 100, tags: [PODIUM_TAG] });
  } catch {
    return;
  }
  const top = topByElo(3);
  for (const spot of LOBBY2_PODIUMS) {
    const tag = `${PODIUM_TAG}_${spot.rank}`;
    const mine = existing.filter((e) => {
      try {
        return e.isValid && e.hasTag(tag);
      } catch {
        return false;
      }
    });
    for (const extra of mine.slice(1)) {
      try {
        extra.remove();
      } catch {}
    }
    const loc = { x: W.lobby.x + spot.x, y: W.lobby.y + spot.y, z: W.lobby.z + spot.z };
    let ent = mine[0];
    if (!ent) {
      try {
        ent = d.spawnEntity(NPC_TYPE, loc);
        ent.addTag(PODIUM_TAG);
        ent.addTag(tag);
        const e = ent;
        system.runTimeout(() => {
          if (!isValid(e)) return;
          for (const [slot, item] of Object.entries(spot.gear)) {
            try {
              e.runCommand(`replaceitem entity @s ${slot} 0 ${item}`);
            } catch {}
          }
        }, 2);
      } catch {
        continue;
      }
    }
    try {
      const p = top[spot.rank - 1];
      const skin = p ? podiumSkin(p.name) : spot.rank === 2 ? 1 : 0;
      if (ent.getDynamicProperty("tpvp:skin") !== skin) {
        ent.triggerEvent(`tpvp:variant_${skin}`);
        ent.setDynamicProperty("tpvp:skin", skin);
      }
      if (ent.getDynamicProperty("tpvp:podium") !== (p?.name ?? "")) ent.setDynamicProperty("tpvp:podium", p?.name ?? ""); // V2.8.1: write only on change
      const name = podiumName(spot.rank, p);
      if (ent.nameTag !== name) ent.nameTag = name;
      const l = ent.location;
      if ((l.x - loc.x) ** 2 + (l.y - loc.y) ** 2 + (l.z - loc.z) ** 2 > 0.5) ent.teleport(loc, { rotation: { x: 0, y: 0 } }); // face south (the plaza)
    } catch {}
  }
}

// ---------------------------------------------------------------------------
//  Ambient effects + personal stats (only while somebody is in the lobby)
// ---------------------------------------------------------------------------
const P = (x, y, z) => ({ x: W.lobby.x + x, y: W.lobby.y + y, z: W.lobby.z + z });
let ambientStep = 0;
function ambient() {
  const d = dim();
  ambientStep++;
  const a = ambientStep * 0.35;
  const spots = [
    ["minecraft:endrod", P(0.5 + Math.cos(a) * 2.6, 3 + (ambientStep % 10) * 0.35, 0.5 + Math.sin(a) * 2.6)],
    ["minecraft:endrod", P(0.5 - Math.cos(a) * 2.6, 3 + ((ambientStep + 5) % 10) * 0.35, 0.5 - Math.sin(a) * 2.6)],
    ...LOBBY2_PODIUMS.map((sp) => [`minecraft:${sp.particle}`, P(sp.x + (Math.random() - 0.5) * 1.2, sp.y + 2.4 + Math.random() * 0.4, sp.z + (Math.random() - 0.5) * 1.2)]),
    ["minecraft:blue_flame_particle", P(-11.5, 4.6, 38.5)],
    ["minecraft:blue_flame_particle", P(12.5, 4.6, 38.5)],
    ["minecraft:basic_flame_particle", P(31.5, 0.3 + Math.random(), 0.5 + (Math.random() - 0.5) * 3)],
    ["minecraft:villager_happy", P(-30.5 + (Math.random() - 0.5) * 3, 1.2, 0.5 + (Math.random() - 0.5) * 3)],
    ["minecraft:basic_portal_particle", P(0.5 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, 30.5 + (Math.random() - 0.5) * 3)],
  ];
  for (const [id, loc] of spots) {
    try {
      d.spawnParticle(/** @type {string} */ (id), /** @type {any} */ (loc));
    } catch {}
  }
}

function statsLine(player) {
  const p = profileOf(player);
  const t = tierOf(p);
  return `${t.color}${t.id} §8| §e${p.elo} Elo §8| §fK/D §a${kd(p.kills, p.deaths)} §8| §fW/L §a${p.wins}§7/§c${p.losses} §8| §b${fmtDuration(playtimeSeconds(player.id))}`;
}

// ---------------------------------------------------------------------------
//  Stats HUD (V2.2)
//  The lobby stats line (tier | Elo | K/D | W/L | playtime) uses the action
//  bar. The resource pack (ui/hud_screen.json) moves the action bar to the
//  TOP of the screen, away from the hotbar item name ("Duels (use)" etc.)
//  and the sword / menu UI. Extra safety (and the fallback if a client
//  ignores the UI override): the line pauses while a menu is open, for 2.5 s
//  after a hotbar slot change (that's when the item name pops up) and while
//  another notice is showing. Each player can turn it off; saved per player.
// ---------------------------------------------------------------------------
const HUD_SLOT_PAUSE = 50;
const HUD_NOTICE_PAUSE = 60;

export function hudEnabled(player) {
  return profileOf(player).settings?.hud !== false;
}

/** Turn the stats HUD on/off for a player (saved in their profile). */
export function setHud(player, on) {
  const p = profileOf(player);
  p.settings = { ...(p.settings ?? { hints: true }), hud: !!on };
  save(p);
  if (!on) clearActionbar(player);
  else session(player).hudHoldUntil = 0;
  return !!on;
}

export function toggleHud(player) {
  const on = setHud(player, !hudEnabled(player));
  actionbar(player, on ? "§aStats HUD on §7(top of the screen)" : "§7Stats HUD off §8(Help & Settings or /hud to turn it back on)");
  session(player).hudHoldUntil = system.currentTick + HUD_NOTICE_PAUSE;
  return on;
}

function clearActionbar(player) {
  actionbar(player, "§r");
}

/** Show a one-off action-bar notice without the stats line overwriting it. */
export function hudNotice(player, text) {
  actionbar(player, text);
  session(player).hudHoldUntil = system.currentTick + HUD_NOTICE_PAUSE;
}

/**
 * Decide whether the stats line may be drawn now (pure: unit tested).
 * @returns {"show"|"hide"|"clear"} clear = it was showing and must go now
 */
export function hudDecision({ enabled, mode, queued, cutscene, formsOpen, tick, holdUntil, slotChanged, shownTick }) {
  const recentlyShown = shownTick !== undefined && tick - shownTick < 70;
  if (!enabled || mode !== "lobby" || queued || cutscene) return "hide";
  if (slotChanged || (formsOpen ?? 0) > 0) return recentlyShown ? "clear" : "hide";
  if ((holdUntil ?? 0) > tick) return "hide";
  return "show";
}

/** 2.8.1: lobby inventory guard cadence (see the 1 s loop below). */
const PURGE_FAST_TICKS = 20 * 15;
const PURGE_EVERY = 4;
let purgeRound = 0;

// Fast loop: notices hotbar changes quickly (item-name popup) and pauses the HUD.
system.runInterval(() => {
  if (!V2) return;
  const tick = system.currentTick;
  for (const pl of world.getAllPlayers()) {
    const s = session(pl);
    if (s.mode !== "lobby") continue;
    let slot;
    try {
      slot = pl.selectedSlotIndex;
    } catch {
      continue;
    }
    const changed = s.hudSlot !== undefined && s.hudSlot !== slot;
    s.hudSlot = slot;
    if (!changed) continue;
    const d = hudDecision({ enabled: hudEnabled(pl), mode: s.mode, queued: !!s.queueKit || !!s.wcQueued, cutscene: inCutscene(pl), formsOpen: s.formsOpen, tick, holdUntil: s.hudHoldUntil, slotChanged: true, shownTick: s.hudShownTick });
    s.hudHoldUntil = Math.max(s.hudHoldUntil ?? 0, tick + HUD_SLOT_PAUSE);
    if (d === "clear") {
      clearActionbar(pl);
      s.hudShownTick = undefined;
    }
  }
}, 4);

system.runInterval(() => {
  if (!V2) return;
  let anyone = false;
  const tick = system.currentTick;
  purgeRound++;
  let idx = 0;
  let afkPlayers = 0;
  for (const pl of world.getAllPlayers()) {
    const s = session(pl);
    if (s.mode === "lobby" || s.mode === "afk") {
      // 2.8.1 perf: every second for the first 15 s after arriving (when a
      // late item hand-back can happen), then every 4 s (staggered per
      // player). Saves ~3/4 of the 41 slot reads per lobby player per second.
      if (s.purgeMode !== s.mode) {
        s.purgeMode = s.mode;
        s.purgeSince = tick;
      }
      if (tick - (s.purgeSince ?? 0) < PURGE_FAST_TICKS || (purgeRound + idx) % PURGE_EVERY === 0) purgeFightItems(pl);
    } else s.purgeMode = undefined;
    idx++;
    if (s.mode === "afk") afkPlayers++;
    if (s.mode === "afk" && !s.piccoloDone) piccoloCheck(pl, s);
    if (s.mode !== "lobby") continue;
    anyone = true;
    const d = hudDecision({ enabled: hudEnabled(pl), mode: s.mode, queued: !!s.queueKit || !!s.wcQueued, cutscene: inCutscene(pl), formsOpen: s.formsOpen, tick, holdUntil: s.hudHoldUntil, slotChanged: false, shownTick: s.hudShownTick });
    if (d === "show") {
      actionbar(pl, statsLine(pl));
      s.hudShownTick = tick;
    } else if (d === "clear") {
      clearActionbar(pl);
      s.hudShownTick = undefined;
    }
  }
  if (anyone && lobbyLoaded()) ambient();
  if (afkPlayers) piccoloAura(tick); // V2.12: 2 particles / s, only while someone is in the garden
  // Admin "glow": a soft sparkle around admins in the lobby while their
  // ADMIN title is equipped (V2.4.1: part of the ADMIN look, not a permission).
  for (const pl of world.getAllPlayers()) {
    if (!isAdminName(pl.name) || session(pl).mode !== "lobby" || !adminTitleShown(profileOf(pl))) continue;
    const l = pl.location;
    try {
      dim().spawnParticle("minecraft:endrod", { x: l.x + (Math.random() - 0.5), y: l.y + 2.3, z: l.z + (Math.random() - 0.5) });
    } catch {}
  }
}, 20);

// Rainbow ADMIN tags shimmer (only touches admins that are online).
system.runInterval(() => {
  rainbowPhase = (rainbowPhase + 1) % 7;
  for (const pl of world.getAllPlayers()) if (isAdminName(pl.name)) updateNameTag(pl);
}, 6);

