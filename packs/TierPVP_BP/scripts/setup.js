// =============================================================================
//  One-time world setup: game rules, spawn, building lobby + arenas.
//  Runs automatically the first time the pack loads in a world, or on demand
//  with /tpvp:setup.
// =============================================================================
import { world, system, WeatherType } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { dim, broadcast, isAdmin } from "./util.js";
import { ensureObjectives } from "./data.js";
import { FFA_ARENAS, DUEL_ARENAS, AFK_ARENA, buildArena, buildLobbyArea, buildAfkArea, isLobbyBuilt, lobbyPatchable, patchLobbyArea, isAnnexBuilt, buildAnnexArea, syncAnnexDoors } from "./arenas.js";
import { annexBounds } from "./annexmap.js";
import { loadRegion } from "./builder.js";
import { lobbyBounds } from "./maps.js";
import { refreshHolograms, sendToLobby } from "./lobby.js";
import { session } from "./state.js";

let running = false;

export function applyGameRules() {
  const g = world.gameRules;
  const set = (k, v) => {
    try {
      if (g[k] !== v) g[k] = v;
    } catch {}
  };
  set("keepInventory", true); // kits are re-given; no loot piñatas
  set("doImmediateRespawn", true); // no death screen, straight back to spawn
  set("showDeathMessages", false); // we print our own kill feed
  set("doDayLightCycle", false);
  set("doWeatherCycle", false);
  set("doMobSpawning", false);
  set("mobGriefing", false);
  set("doFireTick", false);
  set("doTileDrops", false);
  set("pvp", true);
  set("naturalRegeneration", true);
  set("respawnBlocksExplode", true);
  set("commandBlockOutput", false);
  try {
    world.setTimeOfDay(6000);
    dim().setWeather(WeatherType.Clear);
  } catch {}
  try {
    const s = CONFIG.world.lobbySpawn;
    world.setDefaultSpawnLocation({ x: Math.floor(s.x), y: Math.floor(s.y), z: Math.floor(s.z) });
  } catch {}
}

function notifyAdmins(text) {
  for (const p of world.getAllPlayers()) if (isAdmin(p)) p.sendMessage(`§8[§6TierPvP Setup§8] §7${text}`);
  console.log(`[TierPvP] ${text}`);
}

/** Keep spawn loaded so the leaderboards stay alive. */
export async function keepLobbyLoaded() {
  const b = lobbyBounds(CONFIG.world.lobby);
  await loadRegion("tpvp_lobby", b.min, b.max);
}

/** V2.5: keep the lobby annex loaded too (Water Clutch towers + its boards). */
export async function keepAnnexLoaded() {
  const b = annexBounds(CONFIG.world.lobby);
  await loadRegion("tpvp_annex", b.min, b.max);
}

/** Hooks run when the annex finished building (Water Clutch resets its lanes, NPCs respawn). */
const annexReadyFns = [];
export function onAnnexReady(fn) {
  annexReadyFns.push(fn);
}
function fireAnnexReady() {
  for (const fn of annexReadyFns) {
    try {
      fn();
    } catch (e) {
      console.warn(`[TierPvP] annex-ready hook: ${e}`);
    }
  }
}

/**
 * @param {boolean} force rebuild everything even if already built
 */
export async function setupWorld(force = false) {
  if (running) return notifyAdmins("Setup is already running.");
  running = true;
  try {
    applyGameRules();
    ensureObjectives();
    if (!force && !isLobbyBuilt() && lobbyPatchable()) {
      // V2.2: boards + podium only, in place (no full clear, nobody falls).
      notifyAdmins("Updating the spawn lobby in place (only the changed parts)...");
      const ok = await patchLobbyArea();
      if (!ok) {
        notifyAdmins("Lobby update could not run, rebuilding the lobby instead...");
        await buildLobbyArea();
        for (const p of world.getAllPlayers()) if (session(p).mode === "lobby") sendToLobby(p, true);
      }
    } else if (force || !isLobbyBuilt()) {
      notifyAdmins("Building spawn lobby...");
      await buildLobbyArea();
      for (const p of world.getAllPlayers()) if (session(p).mode === "lobby") sendToLobby(p, true);
    } else {
      await keepLobbyLoaded();
    }
    refreshHolograms();

    const ffa = FFA_ARENAS.filter((a) => force || !a.ready);
    for (const [i, a] of ffa.entries()) {
      notifyAdmins(`Building FFA map ${i + 1}/${ffa.length}: ${a.name}...`);
      await buildArena(a);
    }
    if (ffa.length) broadcast("§aFree For All maps are ready! Use the axe in your hotbar.");

    // V2.5: the lobby annex (Water Clutch park), its own build unit.
    if (CONFIG.world.lobbyVersion >= 4) {
      if (force || !isAnnexBuilt()) {
        notifyAdmins("Building the lobby annex (Water Clutch, Sky Deck, parkour, showcase)...");
        const ok = await buildAnnexArea();
        if (ok) broadcast("§bThe §lWater Clutch park §r§bis open! Walk through the new gates in the south wall of spawn.");
        else notifyAdmins("The lobby annex could not be built (region did not load). It will be retried.");
      } else {
        await keepAnnexLoaded();
        syncAnnexDoors();
      }
      fireAnnexReady();
      refreshHolograms();
    }

    if (force || !AFK_ARENA.ready) {
      notifyAdmins("Building the AFK garden...");
      await buildAfkArea();
    }

    const duels = DUEL_ARENAS.filter((a) => (force || !a.ready) && !a.busy);
    if (duels.length) notifyAdmins(`Pre-building ${duels.length} private duel arenas in the background...`);
    for (const a of duels) {
      if (a.busy) continue;
      await buildArena(a);
      await system.waitTicks(10);
    }
    if (duels.length) notifyAdmins("All duel arenas are ready. Setup complete!");
    refreshHolograms();
  } finally {
    running = false;
  }
}

export function setupRunning() {
  return running;
}
