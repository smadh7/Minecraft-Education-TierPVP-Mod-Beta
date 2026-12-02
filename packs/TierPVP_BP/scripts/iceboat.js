// =============================================================================
//  2.9 Ice Boat Racing - runtime.
//
//  An isolated attraction: session mode "boat". Nothing here touches Elo,
//  kills, deaths, tiers, kits, layouts, quests or any other profile data;
//  personal bests live in their own world property (tpvp:iceboatpb).
//
//  Entry: the ICE BOAT RACING racer next to the lobby spawn (or /iceboat).
//  Isolation:
//    * only from the lobby (the same rule as every other game mode), and
//      every other mode refuses to start while in "boat" (FFA, duels,
//      practice, Water Clutch, AFK, events are FFA-arena only),
//    * nobody in "boat" mode can hurt or be hurt (combat.js),
//    * the inventory is cleared on entry (lobby items only before - they are
//      handed back by sendToLobby on the way out) and holds only the three
//      race items; anything else is removed,
//    * the boat is a plain vanilla boat entity owned by the racer (tagged);
//      nobody can board somebody else's boat; a broken / lost boat is
//      replaced at the last checkpoint; stray boats are swept.
//  Exits: the red dye, the menu, /spawn, an admin, a disconnect, a death -
//  every path ends with the boat removed and the player in the lobby (the
//  1 s loop self-heals both directions: a racer record without the mode and
//  the mode without a racer record).
//  No new loop runs while nobody races (the per-2-tick loop returns at once).
//
//  V2.9.1 difficulties: EASY / MEDIUM / HARD are three separate routes on
//  three islands (iceboatlogic.js TRACKS). MEDIUM is the original V2.9.0
//  route with the original world properties (tpvp:iceboat, tpvp:iceboatpb),
//  so every existing record stays on the route it was driven on. EASY and
//  HARD have their own build state and board (tpvp:iceboat_easy /
//  tpvp:iceboatpb_easy, ..._hard). A racer is bound to one track for the
//  whole session (rec.track): gates, laps, timing and records only ever use
//  that track - a time can never be submitted to another difficulty.
// =============================================================================
import { world, system, GameMode, ItemStack, ItemLockMode } from "@minecraft/server";
import { ActionFormData, MessageFormData } from "@minecraft/server-ui";
import { CONFIG } from "./config.js";
import { session } from "./state.js";
import { dim, msg, title, actionbar, sound, teleport, isValid, playerById, showForm, now, cmd } from "./util.js";
import { resetPlayer } from "./kitapply.js";
import { sendToLobby, addHoloText, requestLeaderboardRefresh } from "./lobby.js";
import { leaveQueue } from "./duels.js";
import { leaveClutchQueue } from "./clutch.js";
import { queueBuild, buildsPending } from "./builder.js";
import { isLobbyBuilt } from "./arenas.js";
import { setupRunning } from "./setup.js";
import * as L from "./iceboatlogic.js";
import { readJsonProp, keepDamaged } from "./safestore.js";
import { onProfileLinked } from "./data.js";
import { buildIceTrack, iceTrackSections, standsSpot, inIceArea } from "./iceboatmap.js";

const IB = () => CONFIG.iceboat;
/** Centre of a track's island (MEDIUM = CONFIG.iceboat.center). */
const C = (id = L.ORIGINAL_TRACK) => L.trackCenter(id, IB().center);
const stateKey = (id) => `${CONFIG.ns}:${L.trackDef(id).stateKey}`;
const boardKey = (id) => `${CONFIG.ns}:${L.trackDef(id).boardKey}`;
const lapsOf = (id) => L.lapsOf(id, IB().laps);
// V2.11: one width per gate (a gate always spans the widened road at its middle).
const gateHalfCache = new Map();
const gateHalf = (id) => {
  let g = gateHalfCache.get(id);
  if (!g) {
    const tk = L.trackDef(id);
    g = L.gateHalves(L.segments(tk.points), tk.gateHalf, tk.roadHalf, L.trackPlan(id));
    gateHalfCache.set(id, g);
  }
  return g;
};
const trackLabel = (id) => `${L.trackDef(id).color}§l${L.trackDef(id).name}§r`;
export const BOAT_TAG = "tpvp_iceboat";
const BOAT_TYPE = "minecraft:boat";

export const RACE_ITEMS = {
  menu: { slot: 3, id: "minecraft:compass", name: "§b§lIce Boat menu §r§7(use)" },
  checkpoint: { slot: 4, id: "minecraft:feather", name: "§e§lBack to checkpoint §r§7(use)" },
  leave: { slot: 5, id: "minecraft:red_dye", name: "§c§lLeave Ice Boat §r§7(use)" },
};

/** @type {Map<string, import("./iceboatlogic.js").Segment[]>} */
const segCache = new Map();
/** Segments of a track (computed once). */
function segsOf(id) {
  let s = segCache.get(id);
  if (!s) segCache.set(id, (s = L.segments(L.trackDef(id).points)));
  return s;
}

// -----------------------------------------------------------------------------
//  Persistent state per track: built? (+ the personal-best boards)
// -----------------------------------------------------------------------------
/** @type {Record<string, {v:number, built:boolean}>} */
const st = {};
function state(id = L.ORIGINAL_TRACK) {
  if (!st[id]) {
    st[id] = { v: 0, built: false };
    try {
      const raw = world.getDynamicProperty(stateKey(id));
      if (typeof raw === "string") {
        const o = JSON.parse(raw);
        if (o && typeof o === "object") st[id] = { v: Number(o.v) || 0, built: !!o.built };
      }
    } catch {}
  }
  return st[id];
}
function saveState(id) {
  try {
    world.setDynamicProperty(stateKey(id), JSON.stringify(state(id)));
  } catch {}
}

/** @type {Record<string, import("./iceboatlogic.js").Board>} */
const boards = {};
const boardWarned = new Set();
/**
 * The best times of a track. V2.9.2 save safety: a board that cannot be read
 * right now (or is damaged and could not be backed up) is handed out as a
 * scratch copy that is NEVER cached or saved - before, a failed read became
 * an empty board and the next finished run wrote it over every record.
 */
function boardOf(id = L.ORIGINAL_TRACK) {
  if (boards[id]) return boards[id];
  const key = boardKey(id);
  const r = readJsonProp(key);
  if (!r.ok) {
    if (!boardWarned.has(id)) console.warn(`[TierPvP] DATA: the Ice Boat best times (${id}) could not be read; they are left untouched and retried.`);
    boardWarned.add(id);
    return {};
  }
  const b = L.parseBoard(r.obj ? r.raw : undefined);
  // Entries the parser had to drop: keep the original text first.
  if (r.obj && Object.keys(b).length !== Object.keys(r.obj).length && !keepDamaged(key, r.raw)) return b;
  boards[id] = b;
  return b;
}
function saveBoard(id) {
  const b = boards[id];
  if (!b) return; // never read successfully: never written
  try {
    world.setDynamicProperty(boardKey(id), JSON.stringify(b));
  } catch (e) {
    console.warn(`[TierPvP] ice boat: could not save the best times (${id}): ${e}`);
  }
}

// V2.9.2: a profile moved to a new player id (world copied / re-hosted,
// data.js recoverByName / an import link): the Ice Boat times follow it.
onProfileLinked((oldId, newId) => {
  for (const t of L.TRACK_IDS) if (L.moveBoardEntry(boardOf(t), oldId, newId)) saveBoard(t);
});

/** Test hook: forget the cached boards (simulates a restart). */
export function _reloadBoardsForTest() {
  for (const k of Object.keys(boards)) delete boards[k];
  boardWarned.clear();
}

/** Track being built right now (one at a time), or undefined. */
let building;
export function iceTrackReady(id = L.ORIGINAL_TRACK) {
  return !!IB()?.enabled && building !== id && state(id).built && state(id).v === IB().trackVersion;
}
/** Any track (or the given one) being built? */
export function iceTrackBuilding(id = undefined) {
  return id ? building === id : building !== undefined;
}

/**
 * Build (or rebuild) tracks one after the other, section by section, through
 * the shared build queue. `ids` = which ones (default: every track that is
 * not ready - MEDIUM first, it holds the existing records). Only the racers
 * of the track being rebuilt are sent back.
 */
export async function buildIceTrackArea(by = undefined, ids = undefined) {
  if (building !== undefined || !IB()?.enabled) return false;
  const list = ids ?? [L.ORIGINAL_TRACK, ...L.TRACK_IDS.filter((t) => t !== L.ORIGINAL_TRACK)].filter((t) => !iceTrackReady(t));
  let all = true;
  for (const id of list) {
    building = id;
    st[id] = { v: IB().trackVersion, built: false };
    saveState(id);
    for (const pid of [...racers.keys()]) {
      if (racers.get(pid)?.track !== id) continue;
      const p = playerById(pid);
      if (p) leaveIceBoat(p, `§eThe ${trackLabel(id)} §eIce Boat track is being rebuilt.`);
      else dropRacer(pid);
    }
    const c = C(id);
    const parts = iceTrackSections(c);
    let ok = true;
    console.log(`[TierPvP] ice boat: building the ${id} track (${parts.length} sections)${by ? ` - started by ${by}` : ""}`);
    for (let i = 0; i < parts.length; i++) {
      const box = parts[i];
      const done = await queueBuild({ label: `ice boat ${id} ${i + 1}/${parts.length}`, min: box.min, max: box.max, area: "tpvp_iceboat", plan: () => buildIceTrack(c, box, id) });
      if (!done) ok = false;
    }
    st[id] = { v: IB().trackVersion, built: ok };
    saveState(id);
    building = undefined;
    if (!ok) all = false;
    console.log(`[TierPvP] ice boat: ${id} track ${ok ? "ready" : "NOT complete (a section did not load) - retry from the admin panel"}`);
    for (const p of world.getAllPlayers()) if (p.hasTag("tpvp_admin") || isAdminP(p)) msg(p, ok ? `§b[Ice Boat] §aThe ${trackLabel(id)} §atrack is ready.` : `§b[Ice Boat] §cThe ${trackLabel(id)} §ctrack could not be finished (a section did not load). Admin panel -> Ice Boat Racing -> Rebuild.`);
  }
  requestLeaderboardRefresh();
  return all;
}
function isAdminP(p) {
  try {
    return CONFIG.admin.names.some((n) => n.toLowerCase() === p.name.toLowerCase());
  } catch {
    return false;
  }
}

/** World load: build the track once the normal setup is idle (never during another build). */
let autoTries = 0;
function autoBuildCheck() {
  if (!IB()?.enabled || !IB().autoBuild || L.TRACK_IDS.every((id) => iceTrackReady(id)) || building !== undefined) return;
  if (++autoTries > 40) return;
  if (setupRunning() || buildsPending() > 0 || !isLobbyBuilt()) {
    system.runTimeout(autoBuildCheck, 300);
    return;
  }
  buildIceTrackArea();
}

// -----------------------------------------------------------------------------
//  Racers
// -----------------------------------------------------------------------------
/**
 * @typedef {object} RacerRec
 * @property {"race"|"spectate"} kind
 * @property {"easy"|"medium"|"hard"} track  V2.9.1: the ONE track of this session
 * @property {import("./iceboatlogic.js").Racer} r
 * @property {string} [boatId]
 * @property {import("@minecraft/server").Entity} [boat]
 * @property {number} slot
 * @property {number} [offSince]   tick the racer was first seen out of their boat
 * @property {number} [mountUntil] mounting in progress until this tick
 * @property {number} since
 * @property {number} [hudAt]      next action-bar update
 * @property {number} [fails]      boats in a row the player could not be seated in
 */
/** @type {Map<string, RacerRec>} */
const racers = new Map();

export function iceRacerCount() {
  return [...racers.values()].filter((r) => r.kind === "race").length;
}
export function inIceBoat(id) {
  return racers.has(id);
}

function raceItem(def) {
  const it = new ItemStack(def.id, 1);
  it.nameTag = def.name;
  it.lockMode = ItemLockMode.slot;
  return it;
}
export function raceItemOf(item) {
  if (!item) return undefined;
  for (const [k, def] of Object.entries(RACE_ITEMS)) if (item.typeId === def.id && item.nameTag === def.name) return k;
  return undefined;
}

function equip(player) {
  resetPlayer(player, GameMode.Adventure);
  try {
    if (player.getGameMode() !== GameMode.Adventure && !player.hasTag("tpvp_admin")) player.setGameMode(GameMode.Adventure);
  } catch {}
  const inv = player.getComponent("minecraft:inventory")?.container;
  if (!inv) return;
  for (const def of Object.values(RACE_ITEMS)) inv.setItem(def.slot, raceItem(def));
  try {
    player.selectedSlotIndex = RACE_ITEMS.menu.slot;
  } catch {}
}

function freeSlot(track = L.ORIGINAL_TRACK) {
  const used = new Set([...racers.values()].filter((r) => r.kind === "race" && r.track === track && r.r.state === "grid").map((r) => r.slot));
  for (let i = 0; i < IB().gridSlots; i++) if (!used.has(i)) return i;
  return Math.floor(Math.random() * IB().gridSlots);
}

const abs = (track, rel, dy = 0) => {
  const c = C(track);
  return { x: c.x + rel.x, y: c.y + dy, z: c.z + rel.z };
};

/** Why this player can't start Ice Boat on `track` now (undefined = ok). */
function blockReason(player, track = L.ORIGINAL_TRACK) {
  if (!IB()?.enabled) return "§cIce Boat Racing is turned off.";
  if (building === track) return `§eThe ${trackLabel(track)} §etrack is being built. Try again in a minute.`;
  if (!iceTrackReady(track)) return `§eThe ${trackLabel(track)} §eIce Boat track isn't built yet - ${building !== undefined ? "it is queued (another track is building)" : "it starts building now (about a minute)"}.`;
  const s = session(player);
  if (s.mode !== "lobby" || s.duelId !== undefined) return "§cLeave your current game first (/spawn).";
  if (s.layoutEdit) return "§cFinish the kit layout editor first.";
  return undefined;
}

/**
 * Start racing (time trial on `track`) or spectating from that track's grandstand.
 * @param {"easy"|"medium"|"hard"} [track]
 */
export function joinIceBoat(player, kind = "race", track = L.ORIGINAL_TRACK) {
  if (!L.TRACKS[track]) track = L.ORIGINAL_TRACK;
  const why = blockReason(player, track);
  if (why) {
    msg(player, why);
    if (building === undefined && !iceTrackReady(track) && IB()?.enabled) buildIceTrackArea(player.name);
    return false;
  }
  const s = session(player);
  if (s.queueKit) leaveQueue(player, true);
  leaveClutchQueue(player, true);
  s.mode = "boat";
  s.arenaId = undefined;
  equip(player);
  /** @type {RacerRec} */
  const rec = { kind: kind === "spectate" ? "spectate" : "race", track, r: L.newRacer(), slot: kind === "spectate" ? -1 : freeSlot(track), since: now() };
  racers.set(player.id, rec);
  if (kind === "spectate") {
    const sp = standsSpot(C(track), track);
    teleport(player, sp.pos, sp.look);
    title(player, "§b§lICE BOAT RACING", `${trackLabel(track)} §7spectating - §fred dye §7or §f/spawn §7to leave`, 5, 50, 10);
  } else {
    placeOnGrid(player, rec);
    title(player, `§b§lICE BOAT §r${trackLabel(track)}`, `§7${lapsOf(track)} laps - the clock starts at the line`, 5, 60, 10);
    msg(player, `§b§lICE BOAT RACING §r${trackLabel(track)} §7- ${lapsOf(track)} laps of ${Math.round(L.lapLength(L.trackDef(track).points))} blocks. The clock starts when you cross the §fstart line§7. Pass all ${segsOf(track).length} checkpoints in order (no shortcuts). §8Times count for ${L.trackDef(track).name} only.`);
    msg(player, "§7Feather: back to the last checkpoint · Compass: menu · Red dye or §f/spawn§7: back to the lobby. §8Never changes Elo, stats or kits.");
  }
  sound(player, "random.orb", 1.2);
  return true;
}

/** Fresh boat at a grid slot behind the start line (the clock stops). */
function placeOnGrid(player, rec) {
  L.resetRacer(rec.r);
  const g = L.gridSlot(rec.slot < 0 ? 0 : rec.slot, segsOf(rec.track), IB().gridSlots);
  newBoat(player, rec, g);
}

/** Fresh boat just past the last checkpoint (the clock keeps running). */
function toCheckpoint(player, rec) {
  if (rec.r.state !== "racing" || rec.r.lastGate < 0) return placeOnGrid(player, rec);
  rec.r.prev = undefined; // a teleport is not a crossing
  newBoat(player, rec, L.gateSpot(rec.r.lastGate, segsOf(rec.track)));
}

function removeBoat(rec) {
  const b = rec.boat;
  rec.boat = undefined;
  rec.boatId = undefined;
  try {
    if (isValid(b)) b.remove();
  } catch {}
}

/**
 * Teleport the player to `spot`, spawn their boat there and seat them.
 * Chunks may still be loading right after the long teleport: retried.
 */
function newBoat(player, rec, spot) {
  removeBoat(rec);
  const loc = abs(rec.track, spot, 0.2);
  const yaw = spot.yaw;
  try {
    player.teleport({ x: loc.x, y: loc.y + 0.3, z: loc.z }, { dimension: dim(), rotation: { x: 10, y: yaw }, keepVelocity: false });
  } catch {}
  rec.mountUntil = now() + 120;
  rec.offSince = undefined;
  const tryMount = (n) => {
    if (!isValid(player) || racers.get(player.id) !== rec || session(player).mode !== "boat") return;
    let boat;
    try {
      if (!dim().isChunkLoaded(loc)) throw new Error("chunk not loaded");
      boat = dim().spawnEntity(BOAT_TYPE, loc);
      boat.addTag(BOAT_TAG);
      boat.addTag(`${BOAT_TAG}_${tagId(player.id)}`);
      try {
        boat.setRotation({ x: 0, y: yaw });
      } catch {}
    } catch {
      if (n < 20) system.runTimeout(() => tryMount(n + 1), 5);
      else {
        rec.mountUntil = undefined;
        msg(player, "§cThe track area did not load. Try again in a moment.");
        leaveIceBoat(player);
      }
      return;
    }
    rec.boat = boat;
    rec.boatId = boat.id;
    system.runTimeout(() => seat(player, rec, boat, 0), 2);
  };
  system.runTimeout(() => tryMount(0), 4);
}

function seat(player, rec, boat, n) {
  if (!isValid(player) || !isValid(boat) || racers.get(player.id) !== rec || rec.boat !== boat) return;
  let ok = false;
  try {
    ok = !!boat.getComponent("minecraft:rideable")?.addRider(player);
  } catch {}
  if (!ok) ok = cmd(`ride @s start_riding @e[type=boat,tag=${BOAT_TAG}_${tagId(player.id)},c=1] teleport_rider`, player);
  if (ridingOwn(player, rec)) {
    rec.mountUntil = undefined;
    rec.fails = 0;
    return;
  }
  if (n >= 6) {
    rec.mountUntil = undefined;
    rec.fails = (rec.fails ?? 0) + 1;
    if (rec.fails >= 3) {
      msg(player, "§cCould not seat you in a boat. Back to the lobby - please try again.");
      leaveIceBoat(player);
    }
    return;
  }
  system.runTimeout(() => seat(player, rec, boat, n + 1), 5);
}

const tagId = (id) => String(id).replace(/[^A-Za-z0-9]/g, (ch) => (ch === "-" ? "m" : "x"));

function ridingOwn(player, rec) {
  try {
    const on = player.getComponent("minecraft:riding")?.entityRidingOn;
    return !!on && !!rec.boatId && on.id === rec.boatId;
  } catch {
    return false;
  }
}

function dropRacer(id) {
  const rec = racers.get(id);
  if (!rec) return;
  racers.delete(id);
  removeBoat(rec);
}

/** Leave Ice Boat: boat removed, back to the lobby (lobby items come back with it). */
export function leaveIceBoat(player, why = "") {
  const rec = racers.get(player.id);
  if (rec) dropRacer(player.id);
  if (session(player).mode === "boat") {
    try {
      player.getComponent("minecraft:riding")?.entityRidingOn?.getComponent("minecraft:rideable")?.ejectRider(player);
    } catch {}
    sendToLobby(player, true);
  }
  if (why) msg(player, why);
  return !!rec;
}

// -----------------------------------------------------------------------------
//  Race loop (every 2 ticks while somebody races; a no-op otherwise)
// -----------------------------------------------------------------------------
function onRaceEvents(player, rec, evs) {
  const tr = rec.track;
  const laps = lapsOf(tr);
  for (const e of evs) {
    if (e.type === "start") {
      title(player, "§a§lGO!", `§7lap 1/${laps}`, 0, 20, 5);
      sound(player, "note.pling", 1.6);
    } else if (e.type === "gate") {
      sound(player, "note.hat", 1.4, 0.6);
    } else if (e.type === "lap") {
      const best = L.recordLap(boardOf(tr), player.id, player.name, e.lapTicks, Date.now());
      if (best) saveBoard(tr);
      if (e.lap < laps) {
        title(player, `§fLap ${e.lap + 1}/${laps}`, `§7last lap §e${L.fmtTicks(e.lapTicks)}${best ? " §6- best lap!" : ""}`, 0, 30, 5);
        sound(player, "random.orb", 1.4);
      }
    } else if (e.type === "finish") {
      const r = L.recordRun(boardOf(tr), player.id, player.name, e.runTicks, e.lapTicks, Date.now());
      saveBoard(tr);
      const pos = L.runPosition(boardOf(tr), player.id);
      title(player, "§b§lFINISH!", `§e${L.fmtTicks(e.runTicks)}${r.run ? " §6- personal best!" : ""}`, 0, 50, 10);
      msg(player, `§b[Ice Boat] ${trackLabel(tr)} §fFinished in §e${L.fmtTicks(e.runTicks)}§f${r.run ? " §6(new personal best!)" : ` §7(best §f${L.fmtTicks(r.entry.run)}§7)`} §8| §7rank §f#${pos} §8| §7best lap §f${L.fmtTicks(r.entry.lap)}`);
      msg(player, "§7The next run has already started - keep going, or use the red dye to leave.");
      sound(player, "random.levelup", 1.2);
      if (r.run && pos > 0 && pos <= 3) {
        for (const p of world.getAllPlayers()) if (p.id !== player.id) msg(p, `§b[Ice Boat] ${trackLabel(tr)} §f${player.name} §7set the §f#${pos} §7time: §e${L.fmtTicks(e.runTicks)}`);
        requestLeaderboardRefresh();
      }
    }
  }
}

function hud(player, rec, t) {
  const r = rec.r;
  const pb = boardOf(rec.track)[player.id]?.run;
  const SEGS = segsOf(rec.track);
  if (r.state === "grid") {
    actionbar(player, `§bDrive forward §7- the clock starts at the §fstart line§7${pb ? ` §8| §7PB §f${L.fmtTicks(pb)}` : ""}`);
    return;
  }
  const run = t - (r.runStart ?? t);
  actionbar(player, `${trackLabel(rec.track)} §fLap ${r.lap}/${lapsOf(rec.track)} §8| §e${L.fmtTicks(run)} §8| §7CP §f${r.next === 0 ? SEGS.length : r.next}/${SEGS.length}${pb ? ` §8| §7PB §f${L.fmtTicks(pb)}` : ""}`);
}

export function raceTick() {
  if (racers.size === 0) return;
  const t = now();
  for (const [id, rec] of [...racers]) {
    const c = C(rec.track);
    const T = c.y;
    const p = playerById(id);
    if (!p) {
      dropRacer(id);
      continue;
    }
    if (session(p).mode !== "boat") {
      dropRacer(id); // moved by something else (death, admin, recovery): just clean up
      continue;
    }
    try {
      const loc = p.location;
      if (rec.kind === "spectate") {
        if (loc.y < T - 8 || !inIceArea({ x: loc.x - c.x, z: loc.z - c.z }, 16)) {
          const sp = standsSpot(c, rec.track);
          teleport(p, sp.pos, sp.look);
        }
        continue;
      }
      if (rec.mountUntil !== undefined && t < rec.mountUntil) continue;
      if (loc.y < T - 4 || !inIceArea({ x: loc.x - c.x, z: loc.z - c.z }, 8)) {
        msg(p, "§7Off the track - back to the last checkpoint.");
        toCheckpoint(p, rec);
        continue;
      }
      if (!ridingOwn(p, rec)) {
        rec.offSince ??= t;
        if (t - rec.offSince >= 30) {
          actionbar(p, "§eBack in a boat at the last checkpoint");
          toCheckpoint(p, rec);
        }
        continue;
      }
      rec.offSince = undefined;
      const evs = L.advanceRacer(rec.r, { x: loc.x - c.x, z: loc.z - c.z }, t, segsOf(rec.track), lapsOf(rec.track), gateHalf(rec.track));
      if (evs.length) onRaceEvents(p, rec, evs);
      if (evs.length || t >= (rec.hudAt ?? 0)) {
        rec.hudAt = t + 10;
        hud(p, rec, t);
      }
    } catch (e) {
      console.warn(`[TierPvP] ice boat tick (${p.name}): ${e}`);
    }
  }
}
system.runInterval(raceTick, 2);

// Once a second: self-heal + inventory guard + stray boats.
let sweepAt = 0;
system.runInterval(() => {
  const t = now();
  for (const p of world.getAllPlayers()) {
    const s = session(p);
    if (s.mode === "boat" && !racers.has(p.id)) {
      sendToLobby(p, true); // the mode without a race behind it
      continue;
    }
    if (s.mode !== "boat") continue;
    // Only the race items: a picked-up boat / anything else goes.
    try {
      const inv = p.getComponent("minecraft:inventory")?.container;
      if (inv) for (let i = 0; i < inv.size; i++) {
        const it = inv.getItem(i);
        if (it && !raceItemOf(it)) inv.setItem(i, undefined);
      }
    } catch {}
    try {
      for (const e of dim().getEntities({ type: "minecraft:item", location: p.location, maxDistance: 10 })) {
        const id = e.getComponent("minecraft:item")?.itemStack?.typeId ?? "";
        if (id.endsWith("boat")) e.remove();
      }
    } catch {}
  }
  if (racers.size > 0 && t >= sweepAt) {
    sweepAt = t + 100;
    sweepBoats();
  }
}, 20);

/** Remove tagged boats nobody owns (restart, crash, a left player). */
export function sweepBoats() {
  const live = new Set([...racers.values()].map((r) => r.boatId).filter(Boolean));
  let n = 0;
  try {
    for (const e of dim().getEntities({ type: BOAT_TYPE, tags: [BOAT_TAG] }))
      if (!live.has(e.id)) {
        e.remove();
        n++;
      }
  } catch {}
  return n;
}

// Nobody boards somebody else's boat (or any of ours from outside the mode).
world.beforeEvents.playerInteractWithEntity.subscribe((ev) => {
  const target = ev.target;
  if (target?.typeId !== BOAT_TYPE) return;
  let ours = false;
  try {
    ours = target.hasTag(BOAT_TAG);
  } catch {}
  if (!ours) return;
  const rec = racers.get(ev.player.id);
  if (!rec || rec.boatId !== target.id) ev.cancel = true;
});

// Race items.
world.beforeEvents.itemUse.subscribe((ev) => {
  const player = ev.source;
  const s = session(player);
  if (s.mode !== "boat") return;
  ev.cancel = true;
  const which = raceItemOf(ev.itemStack);
  if (!which) return;
  if (now() - s.lastMenuTick < 10) return;
  s.lastMenuTick = now();
  system.run(() => {
    if (!isValid(player) || session(player).mode !== "boat") return;
    const rec = racers.get(player.id);
    if (which === "leave") leaveIceBoat(player, "§7Left Ice Boat Racing.");
    else if (which === "checkpoint" && rec?.kind === "race") toCheckpoint(player, rec);
    else iceBoatMenu(player);
  });
});

world.afterEvents.playerLeave.subscribe((ev) => dropRacer(ev.playerId));
world.afterEvents.worldLoad.subscribe(() => {
  system.runTimeout(() => sweepBoats(), 100);
  system.runTimeout(autoBuildCheck, 600);
});

// -----------------------------------------------------------------------------
//  Menus (V2.9.1: the difficulty menu at the entrance)
// -----------------------------------------------------------------------------
function topText(track, n = 5) {
  const top = L.topRuns(boardOf(track), n);
  if (!top.length) return "§7No times yet - be the first!";
  return top.map((e, i) => `§f#${i + 1} §e${L.fmtTicks(e.run)} §7${e.n}`).join("\n");
}

function trackStatus(track) {
  if (!IB()?.enabled) return "§cturned off";
  if (building === track) return "§ebeing built...";
  if (iceTrackReady(track)) return "§aopen";
  return "§enot built yet";
}

/** Entrance menu: pick a difficulty (each has its own route, timing and board). */
export async function iceBoatMenu(player) {
  const s = session(player);
  const rec = racers.get(player.id);
  if (s.mode === "boat" && rec) return raceMenu(player, rec);
  const f = new ActionFormData().title("§b§lICE BOAT RACING").body(
    [
      "§fThree frozen circuits far away from every arena. §7Pick a difficulty - each one is its own route with its own checkpoints, timing, personal bests and leaderboard.",
      "§8Just for fun: never changes Elo, kills, tiers, kits or quests.",
    ].join("\n")
  );
  for (const id of L.TRACK_IDS) {
    const tk = L.trackDef(id);
    const mine = boardOf(id)[player.id];
    f.button(`${tk.color}§l${tk.name}§r §8- ${trackStatus(id)}\n§8PB ${L.fmtTicks(mine?.run)} | ${lapsOf(id)} laps`, "textures/items/boat_oak");
  }
  f.button("§0Leaderboards\n§8all three difficulties", "textures/items/clock_item");
  f.button("§0Close");
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || !isValid(player)) return;
  if (r.selection < L.TRACK_IDS.length) return trackMenu(player, L.TRACK_IDS[r.selection]);
  if (r.selection === L.TRACK_IDS.length) return leaderboardMenu(player);
}

/** One difficulty: race / spectate / its board. */
async function trackMenu(player, track) {
  const tk = L.trackDef(track);
  const mine = boardOf(track)[player.id];
  const pos = L.runPosition(boardOf(track), player.id);
  const racing = [...racers.values()].filter((x) => x.kind === "race" && x.track === track).length;
  const body = [
    `${trackLabel(track)} §f- ${tk.blurb}.`,
    `§7${lapsOf(track)} laps of ${Math.round(L.lapLength(tk.points))} blocks, ${segsOf(track).length} checkpoints. The clock starts at the start line.`,
    "",
    `§7Track: ${trackStatus(track)} §8| §7racing now: §f${racing}`,
    `§7Your best: §e${L.fmtTicks(mine?.run)}${pos ? ` §7(#${pos})` : ""} §8| §7best lap §f${L.fmtTicks(mine?.lap)}`,
    "",
    `§b§lTop times §r${trackLabel(track)}`,
    topText(track, 5),
  ].join("\n");
  const f = new ActionFormData()
    .title(`§b§lICE BOAT §r${trackLabel(track)}`)
    .body(body)
    .button("§b§lRACE!\n§8time trial on this route", "textures/items/boat_oak")
    .button("§fSpectate\n§8from the grandstand", "textures/items/spyglass")
    .button("§0Back");
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || !isValid(player)) return;
  if (r.selection === 0) return joinIceBoat(player, "race", track);
  if (r.selection === 1) return joinIceBoat(player, "spectate", track);
  return iceBoatMenu(player);
}

/** In a race (compass): checkpoint, restart, switch difficulty, spectate, leave. */
async function raceMenu(player, rec) {
  const tr = rec.track;
  const mine = boardOf(tr)[player.id];
  const f = new ActionFormData().title(`§b§lICE BOAT §r${trackLabel(tr)}`).body(`§7Your best here: §e${L.fmtTicks(mine?.run)} §8| §7best lap §f${L.fmtTicks(mine?.lap)}\n\n§b§lTop times\n${topText(tr, 5)}`);
  /** @type {(() => any)[]} */
  const acts = [];
  if (rec.kind === "race") {
    f.button("§e§lBack to checkpoint", "textures/items/feather");
    acts.push(() => toCheckpoint(player, rec));
    f.button("§fRestart on the grid\n§8the clock stops", "textures/items/boat_oak");
    acts.push(() => placeOnGrid(player, rec));
    f.button("§7Spectate from the grandstand", "textures/items/spyglass");
    acts.push(() => {
      removeBoat(rec);
      rec.kind = "spectate";
      const sp = standsSpot(C(tr), tr);
      teleport(player, sp.pos, sp.look);
    });
  } else {
    f.button("§b§lRace!", "textures/items/boat_oak");
    acts.push(() => {
      rec.kind = "race";
      rec.slot = freeSlot(tr);
      placeOnGrid(player, rec);
    });
  }
  for (const id of L.TRACK_IDS) {
    if (id === tr) continue;
    f.button(`§0Switch to ${L.trackDef(id).color}§l${L.trackDef(id).name}§r\n§8${trackStatus(id)} - the clock stops`, "textures/items/compass_item");
    acts.push(() => switchTrack(player, rec, id));
  }
  f.button("§0Leaderboards", "textures/items/clock_item");
  acts.push(() => leaderboardMenu(player));
  f.button("§c§lLeave Ice Boat\n§8back to the lobby", "textures/items/dye_powder_red");
  acts.push(() => leaveIceBoat(player, "§7Left Ice Boat Racing."));
  f.button("§0Close");
  acts.push(() => undefined);
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || !isValid(player)) return;
  // The world may have changed while the form was open (left, died, ...).
  if (session(player).mode !== "boat" || racers.get(player.id) !== rec) return;
  acts[r.selection]?.();
}

/**
 * Change difficulty without leaving the mode: a NEW racer state on the new
 * track (the old run is abandoned, nothing is recorded anywhere).
 */
function switchTrack(player, rec, track) {
  if (!iceTrackReady(track)) {
    msg(player, building === track ? `§eThe ${trackLabel(track)} §etrack is being built. Try again in a minute.` : `§eThe ${trackLabel(track)} §etrack isn't built yet - it starts building now.`);
    if (building === undefined && IB()?.enabled) buildIceTrackArea(player.name);
    return false;
  }
  removeBoat(rec);
  rec.track = track;
  rec.r = L.newRacer();
  rec.kind = "race";
  rec.slot = freeSlot(track);
  placeOnGrid(player, rec);
  msg(player, `§b[Ice Boat] §7Now racing ${trackLabel(track)}§7. §8Times count for ${L.trackDef(track).name} only.`);
  return true;
}

async function leaderboardMenu(player) {
  const parts = [];
  for (const id of L.TRACK_IDS) {
    const top = L.topRuns(boardOf(id), 10);
    const lines = top.length ? top.map((e, i) => `§f#${i + 1} §e${L.fmtTicks(e.run)} §f${e.n} §8(best lap ${L.fmtTicks(e.lap)})`) : ["§7No times yet."];
    parts.push(`${trackLabel(id)} §8(${lapsOf(id)} laps${id === L.ORIGINAL_TRACK ? ", the original route" : ""})\n${lines.join("\n")}`);
  }
  await showForm(player, new ActionFormData().title("§b§lIce Boat - best times").body(`§7Fastest first, per difficulty:\n\n${parts.join("\n\n")}`).button("§0Close"));
}

/** Admin panel page. Returns "back" for the caller's back button. */
export async function iceBoatAdminMenu(player, guard) {
  const lines = L.TRACK_IDS.map((id) => {
    const c = C(id);
    return `${trackLabel(id)} §7${trackStatus(id)} §8| §7v${state(id).v}/${IB().trackVersion} §8| §7${c.x} ${c.y} ${c.z} §8| §7times §f${Object.keys(boardOf(id)).length}`;
  });
  const f = new ActionFormData()
    .title("§lIce Boat Racing")
    .body(`${lines.join("\n")}\n§7Racers: §f${iceRacerCount()} §8| §7spectators: §f${racers.size - iceRacerCount()}\n§8Every island is isolated from the arenas. Best times are kept on a rebuild.`)
    .button("§0Build missing tracks\n§8background build", "textures/items/iron_pickaxe");
  for (const id of L.TRACK_IDS) f.button(`§0Rebuild ${L.trackDef(id).name}\n§8background build, ~1 min`, "textures/items/iron_pickaxe");
  f.button("§0Send every racer to the lobby", "textures/items/bed_red").button("§0Back");
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || !guard()) return;
  const n = L.TRACK_IDS.length;
  if (r.selection <= n) {
    const ids = r.selection === 0 ? undefined : [L.TRACK_IDS[r.selection - 1]];
    const what = ids ? `the ${L.trackDef(ids[0]).name} track` : "every missing track";
    const c = await showForm(player, new MessageFormData().title("§lBuild Ice Boat?").body(`§fRacers on ${what} are sent to the lobby, then it is (re)built in the background. Best times are kept.`).button1("§cBuild").button2("§0Cancel"));
    if (!c || c.canceled || c.selection !== 0 || !guard()) return;
    if (building !== undefined) return msg(player, "§eAlready building.");
    msg(player, `§b[Ice Boat] §7Building ${what} in the background...`);
    buildIceTrackArea(player.name, ids);
    return;
  }
  if (r.selection === n + 1) {
    let k = 0;
    for (const id of [...racers.keys()]) {
      const p = playerById(id);
      if (p) leaveIceBoat(p, "§eAn admin sent you back to the lobby.");
      else dropRacer(id);
      k++;
    }
    msg(player, `§7Sent ${k} player(s) back.`);
    return;
  }
  return "back";
}

// Lobby board next to the racer NPC (registered a tick later: import cycles).
export function iceHoloText(id) {
  if (id !== "iceboat") return undefined;
  const lines = ["§b§lICE BOAT RACING"];
  for (const t of L.TRACK_IDS) {
    const top = L.topRuns(boardOf(t), 1)[0];
    lines.push(`${L.trackDef(t).color}${L.trackDef(t).name} §7${top ? `§e${L.fmtTicks(top.run)} §f${top.n}` : "no record yet"}`);
  }
  return lines.join("\n");
}
system.run(() => addHoloText(iceHoloText));
