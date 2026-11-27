// =============================================================================
//  Arena registry: 3 shared FFA arenas + private duel copies of every map
//  (+ sumo platforms) + private practice pits. Tracks which copies are built,
//  busy or dirty and rebuilds them after every use so each fight starts fresh.
// =============================================================================
import { world } from "@minecraft/server";
import { CONFIG } from "./config.js";
import { MAPS, MAP_IDS, SUMO_MAP, PRACTICE_MAP, AFK_MAP, SHELL_DEPTH, buildLobby, lobbyBounds } from "./maps.js";
import { Plan, queueBuild } from "./builder.js";
import { lobbyPatchV3Plan } from "./lobbymap.js";

const W = CONFIG.world;
const STATE_KEY = `${CONFIG.ns}:arenas`;
const SUMO_R = 7;

/**
 * @typedef {import("./maps.js").Spawn} Spawn
 * @typedef {object} Arena
 * @property {string} id
 * @property {"ffa"|"duel"|"practice"|"afk"} kind
 * @property {string} mapId
 * @property {string} name
 * @property {{x:number,y:number,z:number}} center
 * @property {number} radius
 * @property {number} pad     sealed barrier box: inner half-size = radius + pad
 * @property {number} height  ceiling height above the floor
 * @property {Spawn[]} ffaSpawns
 * @property {[Spawn,Spawn]} duelSpawns
 * @property {number} floorY
 * @property {boolean} ready
 * @property {boolean} busy
 * @property {boolean} building
 */

/** @type {Arena[]} */
export const FFA_ARENAS = [];
/** @type {Arena[]} */
export const DUEL_ARENAS = [];
/** @type {Arena[]} */
export const PRACTICE_ARENAS = [];

function makeArena(id, kind, map, center, radius) {
  const layout = map.layout(center, radius, kind);
  return {
    id,
    kind,
    mapId: map.id,
    name: map.name,
    center,
    radius,
    pad: map.pad,
    height: map.height ?? 34,
    ffaSpawns: layout.ffa,
    duelSpawns: layout.duel,
    floorY: layout.floorY,
    ready: false,
    busy: false,
    building: false,
  };
}

for (const id of MAP_IDS) {
  const o = W.ffaOrigins[id];
  FFA_ARENAS.push(makeArena(`ffa_${id}`, "ffa", MAPS[id], { x: o.x, y: W.ffaY, z: o.z }, W.ffaRadius));
}
MAP_IDS.forEach((id, i) => {
  for (let s = 0; s < CONFIG.duels.slotsPerMap; s++) {
    const c = { x: W.duelBaseX + s * W.duelSpacing, y: W.duelY, z: i * W.duelSpacing };
    DUEL_ARENAS.push(makeArena(`duel_${id}_${s}`, "duel", MAPS[id], c, W.duelRadius));
  }
});
for (let s = 0; s < CONFIG.duels.sumoSlots; s++) {
  const c = { x: W.duelBaseX + s * W.sumoSpacing, y: W.duelY, z: W.sumoZ };
  DUEL_ARENAS.push(makeArena(`duel_sumo_${s}`, "duel", SUMO_MAP, c, SUMO_R));
}

for (let s = 0; s < W.practiceSlots; s++) {
  const c = { x: W.practiceBaseX + s * W.practiceSpacing, y: W.practiceY, z: W.practiceZ };
  PRACTICE_ARENAS.push(makeArena(`practice_${s}`, "practice", PRACTICE_MAP, c, W.practiceRadius));
}

export const ALL_ARENAS = [...FFA_ARENAS, ...DUEL_ARENAS, ...PRACTICE_ARENAS];

/** The AFK garden (not a combat arena: protected like the lobby). */
export const AFK_ARENA = makeArena("afk", "afk", AFK_MAP, { ...W.afk }, W.afkRadius);

export function arenaById(id) {
  return ALL_ARENAS.find((a) => a.id === id);
}

export function ffaArena(mapId) {
  return FFA_ARENAS.find((a) => a.mapId === mapId);
}

// ---------------------------------------------------------------------------
//  Persistence of "is it built?"
// ---------------------------------------------------------------------------
function loadState() {
  try {
    const raw = world.getDynamicProperty(STATE_KEY);
    if (typeof raw !== "string") return { v: 0, lv: 0, av: 0, ready: {}, lobby: false };
    return JSON.parse(raw);
  } catch {
    return { v: 0, lv: 0, av: 0, ready: {}, lobby: false };
  }
}

function saveState() {
  const ready = {};
  for (const a of ALL_ARENAS) if (a.ready) ready[a.id] = true;
  world.setDynamicProperty(STATE_KEY, JSON.stringify({ v: W.buildVersion, lv: W.lobbyVersion, av: AFK_ARENA.ready ? W.afkVersion : 0, ready, lobby: lobbyBuilt }));
}

let lobbyBuilt = false;
/** Built lobby revision that can be patched in place to the current one (V2.2: 2 -> 3). */
let lobbyPatchFrom = 0;

export function initArenaState() {
  const st = loadState();
  // The lobby is independent of the arena build version (V2.1 rebuilds the
  // arenas with sealed barrier boxes, the lobby stays as it is).
  lobbyBuilt = !!st.lobby && (st.lv ?? 1) === W.lobbyVersion;
  lobbyPatchFrom = !lobbyBuilt && !!st.lobby && st.lv === 2 && W.lobbyVersion === 3 ? 2 : 0;
  AFK_ARENA.ready = (st.av ?? 0) === W.afkVersion;
  if (st.v !== W.buildVersion) return;
  for (const a of ALL_ARENAS) a.ready = !!st.ready[a.id];
}

export function isLobbyBuilt() {
  return lobbyBuilt;
}

// ---------------------------------------------------------------------------
//  Geometry helpers
// ---------------------------------------------------------------------------
export function arenaBounds(a) {
  const r = a.radius + a.pad + 2;
  return {
    min: { x: a.center.x - r, y: a.center.y - SHELL_DEPTH - 2, z: a.center.z - r },
    max: { x: a.center.x + r, y: a.center.y + (a.height ?? 34) + 2, z: a.center.z + r },
  };
}

/** Air volume inside the sealed barrier box (where players may legally be). */
export function innerBounds(a) {
  const r = a.radius + a.pad;
  return {
    min: { x: a.center.x - r, y: a.center.y - SHELL_DEPTH, z: a.center.z - r },
    max: { x: a.center.x + r, y: a.center.y + (a.height ?? 34), z: a.center.z + r },
  };
}

/** Is a location strictly inside the arena's sealed box? (block coordinates) */
export function insideShell(a, loc) {
  const b = innerBounds(a);
  const x = Math.floor(loc.x);
  const y = Math.floor(loc.y);
  const z = Math.floor(loc.z);
  return x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && y >= b.min.y && y <= b.max.y + 1;
}

export function inBounds(loc, b) {
  return loc.x >= b.min.x && loc.x <= b.max.x + 1 && loc.z >= b.min.z && loc.z <= b.max.z + 1 && loc.y >= b.min.y - 40 && loc.y <= b.max.y + 40;
}

/** Which arena (if any) contains this location. */
export function arenaAt(loc) {
  for (const a of ALL_ARENAS) if (inBounds(loc, arenaBounds(a))) return a;
  return undefined;
}

export function inLobby(loc) {
  return inBounds(loc, lobbyBounds(W.lobby));
}

export function inAfk(loc) {
  return inBounds(loc, arenaBounds(AFK_ARENA));
}

// ---------------------------------------------------------------------------
//  Building
// ---------------------------------------------------------------------------
function mapOf(a) {
  return a.mapId === "sumo" ? SUMO_MAP : a.mapId === "practice" ? PRACTICE_MAP : a.mapId === "afk" ? AFK_MAP : MAPS[a.mapId];
}

/**
 * The arena's build plan (deterministic: the same blocks every time). Used
 * to build it, and by the Trapper repair to know the original blocks.
 */
export function arenaPlan(a) {
  const p = new Plan();
  mapOf(a).build(p, a.center, a.radius, a.kind);
  return p;
}

/** Build (or rebuild) one arena. */
export function buildArena(a) {
  if (a.building) return Promise.resolve(false);
  a.building = true;
  a.ready = false;
  const b = arenaBounds(a);
  return queueBuild({
    label: a.id,
    min: b.min,
    max: b.max,
    plan: () => arenaPlan(a),
  }).then((ok) => {
    a.building = false;
    a.ready = ok;
    saveState();
    return ok;
  });
}

/**
 * Re-check (and patch) an arena's barrier shell without rebuilding it.
 * Used by the admin panel; every normal (re)build verifies automatically.
 */
export function verifyArena(a) {
  const b = arenaBounds(a);
  return queueBuild({
    label: `verify ${a.id}`,
    min: b.min,
    max: b.max,
    verifyOnly: true,
    plan: () => {
      const p = new Plan();
      mapOf(a).build(p, a.center, a.radius, a.kind === "afk" ? "duel" : a.kind);
      return p;
    },
  });
}

export function buildAfkArea() {
  const a = AFK_ARENA;
  if (a.building) return Promise.resolve(false);
  a.building = true;
  const b = arenaBounds(a);
  return queueBuild({
    label: "afk",
    min: b.min,
    max: b.max,
    plan: () => {
      const p = new Plan();
      AFK_MAP.build(p, a.center, a.radius, "duel");
      return p;
    },
  }).then((ok) => {
    a.building = false;
    a.ready = ok;
    saveState();
    return ok;
  });
}

/** Can the built lobby be updated in place instead of a full rebuild? */
export function lobbyPatchable() {
  return lobbyPatchFrom === 2 && W.lobbyVersion === 3;
}

/**
 * V2.2: update a revision-2 lobby to revision 3 in place (only the boards
 * and the podium stage are re-placed; nobody standing in the lobby falls).
 */
export function patchLobbyArea() {
  const b = lobbyBounds(W.lobby);
  return queueBuild({
    label: "lobby update",
    min: b.min,
    max: b.max,
    area: "tpvp_lobby",
    keepLoaded: true,
    plan: () => lobbyPatchV3Plan(W.lobby),
  }).then((ok) => {
    if (ok) {
      lobbyBuilt = true;
      lobbyPatchFrom = 0;
      saveState();
    }
    return ok;
  });
}

export function buildLobbyArea() {
  const b = lobbyBounds(W.lobby);
  return queueBuild({
    label: "lobby",
    min: b.min,
    max: b.max,
    area: "tpvp_lobby",
    keepLoaded: true,
    plan: () => buildLobby(W.lobby),
  }).then((ok) => {
    lobbyBuilt = ok;
    saveState();
    return ok;
  });
}

/**
 * Reserve a duel arena for the given map (or "random"). Builds it first if
 * needed. Resolves with the arena or undefined when all copies are busy.
 * @param {string} mapId "random" | map id | "sumo"
 * @returns {Promise<Arena|undefined>}
 */
export async function reserveDuelArena(mapId) {
  const ids = mapId === "sumo" ? ["sumo"] : mapId === "random" || !MAPS[mapId] ? MAP_IDS : [mapId];
  const free = DUEL_ARENAS.filter((a) => ids.includes(a.mapId) && !a.busy && !a.building);
  if (free.length === 0) return undefined;
  const ready = free.filter((a) => a.ready);
  const pool = ready.length > 0 ? ready : free;
  const a = pool[Math.floor(Math.random() * pool.length)];
  a.busy = true;
  if (!a.ready) {
    const ok = await buildArena(a);
    if (!ok) {
      a.busy = false;
      return undefined;
    }
  }
  return a;
}

/** Release after a duel and schedule a rebuild so the next fight is fresh. */
/** @type {((arenaId: string) => void)[]} */
const rebuildHooks = [];
/** Register a callback that runs whenever an arena is reset (e.g. forget player-placed blocks). */
export function onArenaRebuild(fn) {
  rebuildHooks.push(fn);
}

export function releaseDuelArena(a) {
  a.ready = false;
  for (const fn of rebuildHooks) {
    try {
      fn(a.id);
    } catch {}
  }
  buildArena(a).then(() => {
    a.busy = false;
  });
}

/** Reserve a free practice pit (built first if needed). */
export async function reservePracticeArena() {
  const free = PRACTICE_ARENAS.filter((a) => !a.busy && !a.building);
  if (free.length === 0) return undefined;
  const a = free.find((x) => x.ready) ?? free[0];
  a.busy = true;
  if (!a.ready) {
    const ok = await buildArena(a);
    if (!ok) {
      a.busy = false;
      return undefined;
    }
  }
  return a;
}

/** Free a practice pit. Only rebuilt when players changed blocks in it. */
export function releasePracticeArena(a, dirty = false) {
  if (!dirty) {
    a.busy = false;
    return;
  }
  releaseDuelArena(a);
}

export function anyBuilding() {
  return ALL_ARENAS.some((a) => a.building);
}
