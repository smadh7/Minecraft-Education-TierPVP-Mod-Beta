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
import { buildIceTrack, iceTrackSections, standsSpot, inIceArea } from "./iceboatmap.js";

const IB = () => CONFIG.iceboat;
const C = () => IB().center;
const STATE_KEY = `${CONFIG.ns}:iceboat`;
const BOARD_KEY = `${CONFIG.ns}:iceboatpb`;
export const BOAT_TAG = "tpvp_iceboat";
const BOAT_TYPE = "minecraft:boat";

export const RACE_ITEMS = {
  menu: { slot: 3, id: "minecraft:compass", name: "§b§lIce Boat menu §r§7(use)" },
  checkpoint: { slot: 4, id: "minecraft:feather", name: "§e§lBack to checkpoint §r§7(use)" },
  leave: { slot: 5, id: "minecraft:red_dye", name: "§c§lLeave Ice Boat §r§7(use)" },
};

const SEGS = L.segments();

// -----------------------------------------------------------------------------
//  Persistent state: track built? (+ the personal-best board)
// -----------------------------------------------------------------------------
let st = { v: 0, built: false };
let stLoaded = false;
function state() {
  if (!stLoaded) {
    stLoaded = true;
    try {
      const raw = world.getDynamicProperty(STATE_KEY);
      if (typeof raw === "string") {
        const o = JSON.parse(raw);
        if (o && typeof o === "object") st = { v: Number(o.v) || 0, built: !!o.built };
      }
    } catch {}
  }
  return st;
}
function saveState() {
  try {
    world.setDynamicProperty(STATE_KEY, JSON.stringify(st));
  } catch {}
}

let board;
function boardOf() {
  if (!board) {
    try {
      board = L.parseBoard(world.getDynamicProperty(BOARD_KEY));
    } catch {
      board = {};
    }
  }
  return board;
}
function saveBoard() {
  try {
    world.setDynamicProperty(BOARD_KEY, JSON.stringify(boardOf()));
  } catch (e) {
    console.warn(`[TierPvP] ice boat: could not save the best times: ${e}`);
  }
}

let building = false;
export function iceTrackReady() {
  return !!IB()?.enabled && !building && state().built && state().v === IB().trackVersion;
}
export function iceTrackBuilding() {
  return building;
}

/** Build (or rebuild) the track, section by section, through the shared build queue. */
export async function buildIceTrackArea(by = undefined) {
  if (building || !IB()?.enabled) return false;
  building = true;
  state();
  st = { v: IB().trackVersion, built: false };
  saveState();
  for (const id of [...racers.keys()]) {
    const p = playerById(id);
    if (p) leaveIceBoat(p, "§eThe Ice Boat track is being rebuilt.");
    else dropRacer(id);
  }
  const c = C();
  const parts = iceTrackSections(c);
  let ok = true;
  console.log(`[TierPvP] ice boat: building the track (${parts.length} sections)${by ? ` - started by ${by}` : ""}`);
  for (let i = 0; i < parts.length; i++) {
    const box = parts[i];
    const done = await queueBuild({ label: `ice boat track ${i + 1}/${parts.length}`, min: box.min, max: box.max, area: "tpvp_iceboat", plan: () => buildIceTrack(c, box) });
    if (!done) ok = false;
  }
  st = { v: IB().trackVersion, built: ok };
  saveState();
  building = false;
  console.log(`[TierPvP] ice boat: track ${ok ? "ready" : "NOT complete (a section did not load) - retry from the admin panel"}`);
  for (const p of world.getAllPlayers()) if (p.hasTag("tpvp_admin") || isAdminP(p)) msg(p, ok ? "§b[Ice Boat] §aThe track is ready." : "§b[Ice Boat] §cThe track could not be finished (a section did not load). Admin panel -> Ice Boat Racing -> Rebuild.");
  requestLeaderboardRefresh();
  return ok;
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
  if (!IB()?.enabled || !IB().autoBuild || iceTrackReady() || building) return;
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

function freeSlot() {
  const used = new Set([...racers.values()].filter((r) => r.kind === "race" && r.r.state === "grid").map((r) => r.slot));
  for (let i = 0; i < IB().gridSlots; i++) if (!used.has(i)) return i;
  return Math.floor(Math.random() * IB().gridSlots);
}

const abs = (rel, dy = 0) => ({ x: C().x + rel.x, y: C().y + dy, z: C().z + rel.z });

/** Why this player can't start Ice Boat now (undefined = ok). */
function blockReason(player) {
  if (!IB()?.enabled) return "§cIce Boat Racing is turned off.";
  if (building) return "§eThe Ice Boat track is being built. Try again in a minute.";
  if (!iceTrackReady()) return "§eThe Ice Boat track isn't built yet - it starts building now (about a minute).";
  const s = session(player);
  if (s.mode !== "lobby" || s.duelId !== undefined) return "§cLeave your current game first (/spawn).";
  if (s.layoutEdit) return "§cFinish the kit layout editor first.";
  return undefined;
}

/** Start racing (time trial on the shared track) or spectating from the grandstand. */
export function joinIceBoat(player, kind = "race") {
  const why = blockReason(player);
  if (why) {
    msg(player, why);
    if (!building && !iceTrackReady() && IB()?.enabled) buildIceTrackArea(player.name);
    return false;
  }
  const s = session(player);
  if (s.queueKit) leaveQueue(player, true);
  leaveClutchQueue(player, true);
  s.mode = "boat";
  s.arenaId = undefined;
  equip(player);
  /** @type {RacerRec} */
  const rec = { kind: kind === "spectate" ? "spectate" : "race", r: L.newRacer(), slot: kind === "spectate" ? -1 : freeSlot(), since: now() };
  racers.set(player.id, rec);
  if (kind === "spectate") {
    const sp = standsSpot(C());
    teleport(player, sp.pos, sp.look);
    title(player, "§b§lICE BOAT RACING", "§7Spectating - §fred dye §7or §f/spawn §7to leave", 5, 50, 10);
  } else {
    placeOnGrid(player, rec);
    title(player, "§b§lICE BOAT RACING", `§7${IB().laps} laps - the clock starts at the line`, 5, 60, 10);
    msg(player, `§b§lICE BOAT RACING §r§7- ${IB().laps} laps of ${Math.round(L.lapLength())} blocks. The clock starts when you cross the §fstart line§7. Pass every checkpoint in order (no shortcuts).`);
    msg(player, "§7Feather: back to the last checkpoint · Compass: menu · Red dye or §f/spawn§7: back to the lobby. §8Never changes Elo, stats or kits.");
  }
  sound(player, "random.orb", 1.2);
  return true;
}

/** Fresh boat at a grid slot behind the start line (the clock stops). */
function placeOnGrid(player, rec) {
  L.resetRacer(rec.r);
  const g = L.gridSlot(rec.slot < 0 ? 0 : rec.slot, SEGS, IB().gridSlots);
  newBoat(player, rec, g);
}

/** Fresh boat just past the last checkpoint (the clock keeps running). */
function toCheckpoint(player, rec) {
  if (rec.r.state !== "racing" || rec.r.lastGate < 0) return placeOnGrid(player, rec);
  rec.r.prev = undefined; // a teleport is not a crossing
  newBoat(player, rec, L.gateSpot(rec.r.lastGate, SEGS));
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
  const loc = abs(spot, 0.2);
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
  for (const e of evs) {
    if (e.type === "start") {
      title(player, "§a§lGO!", `§7lap 1/${IB().laps}`, 0, 20, 5);
      sound(player, "note.pling", 1.6);
    } else if (e.type === "gate") {
      sound(player, "note.hat", 1.4, 0.6);
    } else if (e.type === "lap") {
      const best = L.recordLap(boardOf(), player.id, player.name, e.lapTicks, Date.now());
      if (best) saveBoard();
      if (e.lap < IB().laps) {
        title(player, `§fLap ${e.lap + 1}/${IB().laps}`, `§7last lap §e${L.fmtTicks(e.lapTicks)}${best ? " §6- best lap!" : ""}`, 0, 30, 5);
        sound(player, "random.orb", 1.4);
      }
    } else if (e.type === "finish") {
      const r = L.recordRun(boardOf(), player.id, player.name, e.runTicks, e.lapTicks, Date.now());
      saveBoard();
      const pos = L.runPosition(boardOf(), player.id);
      title(player, "§b§lFINISH!", `§e${L.fmtTicks(e.runTicks)}${r.run ? " §6- personal best!" : ""}`, 0, 50, 10);
      msg(player, `§b[Ice Boat] §fFinished in §e${L.fmtTicks(e.runTicks)}§f${r.run ? " §6(new personal best!)" : ` §7(best §f${L.fmtTicks(r.entry.run)}§7)`} §8| §7rank §f#${pos} §8| §7best lap §f${L.fmtTicks(r.entry.lap)}`);
      msg(player, "§7The next run has already started - keep going, or use the red dye to leave.");
      sound(player, "random.levelup", 1.2);
      if (r.run && pos > 0 && pos <= 3) {
        for (const p of world.getAllPlayers()) if (p.id !== player.id) msg(p, `§b[Ice Boat] §f${player.name} §7set the §f#${pos} §7time: §e${L.fmtTicks(e.runTicks)}`);
        requestLeaderboardRefresh();
      }
    }
  }
}

function hud(player, rec, t) {
  const r = rec.r;
  const pb = boardOf()[player.id]?.run;
  if (r.state === "grid") {
    actionbar(player, `§bDrive forward §7- the clock starts at the §fstart line§7${pb ? ` §8| §7PB §f${L.fmtTicks(pb)}` : ""}`);
    return;
  }
  const run = t - (r.runStart ?? t);
  actionbar(player, `§fLap ${r.lap}/${IB().laps} §8| §e${L.fmtTicks(run)} §8| §7CP §f${r.next === 0 ? SEGS.length : r.next}/${SEGS.length}${pb ? ` §8| §7PB §f${L.fmtTicks(pb)}` : ""}`);
}

export function raceTick() {
  if (racers.size === 0) return;
  const t = now();
  const T = C().y;
  for (const [id, rec] of [...racers]) {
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
        if (loc.y < T - 8 || !inIceArea({ x: loc.x - C().x, z: loc.z - C().z }, 16)) {
          const sp = standsSpot(C());
          teleport(p, sp.pos, sp.look);
        }
        continue;
      }
      if (rec.mountUntil !== undefined && t < rec.mountUntil) continue;
      if (loc.y < T - 4 || !inIceArea({ x: loc.x - C().x, z: loc.z - C().z }, 8)) {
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
      const evs = L.advanceRacer(rec.r, { x: loc.x - C().x, z: loc.z - C().z }, t, SEGS, IB().laps);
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
//  Menus
// -----------------------------------------------------------------------------
function topText(n = 5) {
  const top = L.topRuns(boardOf(), n);
  if (!top.length) return "§7No times yet - be the first!";
  return top.map((e, i) => `§f#${i + 1} §e${L.fmtTicks(e.run)} §7${e.n}`).join("\n");
}

export async function iceBoatMenu(player) {
  const s = session(player);
  const rec = racers.get(player.id);
  const mine = boardOf()[player.id];
  const pos = L.runPosition(boardOf(), player.id);
  const status = !IB()?.enabled ? "§cturned off" : building ? "§ebeing built..." : iceTrackReady() ? `§aopen §8| §7racing now: §f${iceRacerCount()}` : "§enot built yet";
  const body = [
    "§fA frozen circuit far away from every arena: a §bblue-ice boost bridge§f, a §fmountain tunnel§f, an §3underwater glass tube§f, a hairpin, a chicane and a grandstand.",
    `§7${IB().laps} laps of ${Math.round(L.lapLength())} blocks per run. The clock starts when you cross the start line; pass every checkpoint in order.`,
    "§8Just for fun: never changes Elo, kills, tiers, kits or quests.",
    "",
    `§7Track: ${status}`,
    `§7Your best: §e${L.fmtTicks(mine?.run)}${pos ? ` §7(#${pos})` : ""} §8| §7best lap §f${L.fmtTicks(mine?.lap)}`,
    "",
    "§b§lTop times",
    topText(5),
  ].join("\n");
  const f = new ActionFormData().title("§b§lICE BOAT RACING").body(body);
  /** @type {(() => any)[]} */
  const acts = [];
  if (s.mode === "boat" && rec) {
    if (rec.kind === "race") {
      f.button("§e§lBack to checkpoint", "textures/items/feather");
      acts.push(() => toCheckpoint(player, rec));
      f.button("§fRestart on the grid\n§8the clock stops", "textures/items/boat_oak");
      acts.push(() => placeOnGrid(player, rec));
      f.button("§7Spectate from the grandstand", "textures/items/spyglass");
      acts.push(() => {
        removeBoat(rec);
        rec.kind = "spectate";
        const sp = standsSpot(C());
        teleport(player, sp.pos, sp.look);
      });
    } else {
      f.button("§b§lRace!", "textures/items/boat_oak");
      acts.push(() => {
        rec.kind = "race";
        rec.slot = freeSlot();
        placeOnGrid(player, rec);
      });
    }
    f.button("§c§lLeave Ice Boat\n§8back to the lobby", "textures/items/dye_powder_red");
    acts.push(() => leaveIceBoat(player, "§7Left Ice Boat Racing."));
  } else {
    f.button("§b§lRACE!\n§8time trial on the shared track", "textures/items/boat_oak");
    acts.push(() => joinIceBoat(player, "race"));
    f.button("§fSpectate\n§8from the grandstand", "textures/items/spyglass");
    acts.push(() => joinIceBoat(player, "spectate"));
  }
  f.button("§0Leaderboard", "textures/items/clock_item");
  acts.push(() => leaderboardMenu(player));
  f.button("§0Close");
  acts.push(() => undefined);
  const r = await showForm(player, f);
  if (!r || r.canceled || r.selection === undefined || !isValid(player)) return;
  // The world may have changed while the form was open (left, died, ...).
  if (s.mode === "boat" && (session(player).mode !== "boat" || racers.get(player.id) !== rec)) return;
  acts[r.selection]?.();
}

async function leaderboardMenu(player) {
  const top = L.topRuns(boardOf(), 10);
  const lines = top.length ? top.map((e, i) => `§f#${i + 1} §e${L.fmtTicks(e.run)} §f${e.n} §8(best lap ${L.fmtTicks(e.lap)})`) : ["§7No times yet."];
  await showForm(player, new ActionFormData().title("§b§lIce Boat - best times").body(`§7${IB().laps} laps, fastest first:\n\n${lines.join("\n")}`).button("§0Close"));
}

/** Admin panel page. Returns "back" for the caller's back button. */
export async function iceBoatAdminMenu(player, guard) {
  const status = building ? "§ebuilding..." : iceTrackReady() ? "§aready" : "§cnot built";
  const r = await showForm(
    player,
    new ActionFormData()
      .title("§lIce Boat Racing")
      .body(`§7Track: ${status} §8| §7v${state().v}/${IB().trackVersion}\n§7Racers: §f${iceRacerCount()} §8| §7spectators: §f${racers.size - iceRacerCount()}\n§7Centre: §f${C().x} ${C().y} ${C().z} §8(isolated from every arena)\n§7Best times stored: §f${Object.keys(boardOf()).length}`)
      .button("§0Rebuild the track\n§8background build, ~1 min", "textures/items/iron_pickaxe")
      .button("§0Send every racer to the lobby", "textures/items/bed_red")
      .button("§0Back")
  );
  if (!r || r.canceled || r.selection === undefined || !guard()) return;
  if (r.selection === 0) {
    const c = await showForm(player, new MessageFormData().title("§lRebuild Ice Boat track?").body("§fRacers are sent to the lobby, then the track is rebuilt in the background. Best times are kept.").button1("§cRebuild").button2("§0Cancel"));
    if (!c || c.canceled || c.selection !== 0 || !guard()) return;
    if (building) return msg(player, "§eAlready building.");
    msg(player, "§b[Ice Boat] §7Rebuilding the track in the background...");
    buildIceTrackArea(player.name);
    return;
  }
  if (r.selection === 1) {
    let n = 0;
    for (const id of [...racers.keys()]) {
      const p = playerById(id);
      if (p) leaveIceBoat(p, "§eAn admin sent you back to the lobby.");
      else dropRacer(id);
      n++;
    }
    msg(player, `§7Sent ${n} player(s) back.`);
    return;
  }
  return "back";
}

// Lobby board next to the racer NPC (registered a tick later: import cycles).
export function iceHoloText(id) {
  if (id !== "iceboat") return undefined;
  const top = L.topRuns(boardOf(), 1)[0];
  return ["§b§lICE BOAT RACING", top ? `§7Record: §e${L.fmtTicks(top.run)} §f${top.n}` : "§7Race the frozen track!"].join("\n");
}
system.run(() => addHoloText(iceHoloText));
