// V2.8 P0-4: softlock audit - one reproducible test per stuck state, the
// owned input-lock registry (root cause of the frozen-input softlocks) and
// the watchdog / admin recovery against a SIMULATED engine (real add-on
// modules, fake players). Not an in-game test: see docs/CHANGELOG.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player, GameMode, InputPermissionCategory } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
const loops = [];
system.runInterval = (f, n) => (loops.push({ f, n }), loops.length);
system.runTimeout = () => 0;
system.run = () => 0;
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, getBlock: () => undefined, playSound() {} });

const L = await import("../packs/TierPVP_BP/scripts/softlocklogic.js");
const IL = await import("../packs/TierPVP_BP/scripts/inputlock.js");
const SL = await import("../packs/TierPVP_BP/scripts/softlock.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { FFA_ARENAS } = await import("../packs/TierPVP_BP/scripts/arenas.js");
const duels = await import("../packs/TierPVP_BP/scripts/duels.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const MOVE = InputPermissionCategory.Movement;
const JUMP = InputPermissionCategory.Jump;
const LOG = "tpvp:softlog";
const REC = "tpvp:ilock";

function fakePlayer(id, mode = "lobby") {
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id,
    name: id,
    isValid: true,
    location: { x: 0, y: 70, z: 0 },
    gm: GameMode.Adventure,
    perms: {},
    sets: [],
    cameraClears: 0,
    msgs: [],
    tags: new Set(),
    getComponent: () => undefined,
    hasTag(t) {
      return this.tags.has(t);
    },
    getGameMode() {
      return this.gm;
    },
    setGameMode(m) {
      this.gm = m;
    },
    inputPermissions: {
      setPermissionCategory: (c, on) => {
        p.perms[c] = on;
        p.sets.push([c, on]);
      },
      isPermissionCategoryEnabled: (c) => p.perms[c] !== false,
    },
    camera: { clear: () => p.cameraClears++, fade() {}, setCamera() {} },
    sendMessage(t) {
      this.msgs.push(String(typeof t === "string" ? t : JSON.stringify(t)));
    },
    onScreenDisplay: { setActionBar() {}, setTitle() {}, updateSubtitle() {} },
    getEffects: () => [],
    removeEffect() {},
    addEffect() {},
    extinguishFire() {},
    runCommand: () => ({ successCount: 1 }),
    teleport(loc) {
      this.location = { ...loc };
    },
    setSpawnPoint() {},
    getRotation: () => ({ x: 0, y: 0 }),
    getViewDirection: () => ({ x: 0, y: 0, z: 1 }),
    nameTag: id,
  });
  session(p).mode = mode;
  return p;
}
function setTick(t) {
  system.currentTick = t;
}
function fresh() {
  IL._resetInputLocksForTest();
  store.set(REC, "[]"); // not a first V2.8 boot
  store.delete(LOG);
}
/** Give these players real progress first (a recovery must never change it). */
function withProgress(...ps) {
  for (const p of ps) {
    const pr = data.profileOf(p);
    pr.elo = 1234;
    pr.kills = 7;
    pr.wins = 3;
    data.save(pr);
  }
}
const profileKeys = () => [...store.entries()].filter(([k]) => k !== LOG && k !== REC).map(([k, v]) => `${k}=${v}`).sort();
const logCodes = () => SL.recoveryLog().map((e) => e.c);

// ---- pure rules ----------------------------------------------------------------
test("diagnose: every stuck state has a code; live freezes and healthy players are clean", () => {
  const base = { now: 1000, mode: "lobby", admin: false, gameMode: "adventure", movementOn: true, jumpOn: true, holds: [], lockedByUs: false };
  assert.deepEqual(L.diagnose(base), [], "healthy");
  const codes = (o) => L.diagnose({ ...base, ...o }).map((i) => i.code);
  assert.deepEqual(codes({ movementOn: false, holds: [{ owner: "duel", until: 1100 }], lockedByUs: true }), [], "inside a live countdown = intentionally frozen");
  assert.deepEqual(codes({ movementOn: false, holds: [{ owner: "duel", until: 900 }], lockedByUs: true }), ["HOLD_EXPIRED"]);
  assert.deepEqual(codes({ movementOn: false, lockedByUs: true }), ["ORPHAN_LOCK"]);
  assert.deepEqual(codes({ jumpOn: false }), ["ORPHAN_LOCK"], "Jump alone is only ever ours (Water Clutch)");
  assert.deepEqual(codes({ movementOn: false }), ["EXTERNAL_LOCK"], "a teacher's freeze");
  assert.deepEqual(codes({ inCutscene: true }), ["CUTSCENE_STUCK"]);
  assert.deepEqual(codes({ mode: "duel", gameMode: "survival" }), ["MODE_DUEL"]);
  assert.deepEqual(codes({ mode: "practice", gameMode: "survival" }), ["MODE_PRACTICE"]);
  assert.deepEqual(codes({ mode: "clutch", gameMode: "survival" }), ["MODE_CLUTCH"]);
  assert.deepEqual(codes({ mode: "ffa", gameMode: "survival" }), ["MODE_FFA"]);
  assert.deepEqual(codes({ mode: "ffa", ffaArenaOk: true, gameMode: "adventure" }), ["GAMEMODE_COMBAT"]);
  assert.deepEqual(codes({ mode: "ffa", ffaArenaOk: true, gameMode: "adventure", admin: true }), [], "build-mode admins choose their own game mode");
  assert.deepEqual(codes({ gameMode: "spectator" }), ["SPECTATOR"]);
  assert.deepEqual(codes({ protectedUntil: 1000 + 20 * 31 }), ["PROTECTION_STUCK"]);
  assert.deepEqual(codes({ protectedUntil: 1100 }), [], "a normal 5 s protection");
  assert.deepEqual(codes({ resistanceAmp: 255 }), ["RESISTANCE_LEFTOVER"], "Sumo immunity carried out of a duel");
  assert.deepEqual(codes({ resistanceAmp: 255, mode: "duel", duelLive: true, gameMode: "survival" }), [], "inside a Sumo duel");
  assert.deepEqual(codes({ resistanceAmp: 1 }), [], "Cosmic / Paladin-level Resistance is normal");
  assert.deepEqual(codes({ flashUntil: 900, inFlash: false }), ["FLASH_FLAG_STUCK"]);
  assert.deepEqual(codes({ flashUntil: 990, inFlash: false }), [], "inside the flash end grace");
  assert.deepEqual(codes({ mode: "ffa", ffaArenaOk: true, gameMode: "survival", layoutEdit: true }), ["LAYOUT_OUTSIDE_LOBBY"]);
  for (const c of ["EXTERNAL_LOCK", "SPECTATOR"]) assert.equal(L.ISSUES[c].fix, "admin", `${c} is never repaired automatically`);
});

test("grace: a state must persist before the watchdog acts; a flicker restarts the clock", () => {
  const seen = {};
  const iss = [{ code: "MODE_DUEL", grace: 60, fix: "auto" }];
  assert.deepEqual(L.dueIssues(seen, iss, 100), []);
  assert.deepEqual(L.dueIssues(seen, iss, 159), []);
  assert.deepEqual(L.dueIssues(seen, [], 160), [], "gone for a check");
  assert.deepEqual(L.dueIssues(seen, iss, 161), [], "seen again: clock restarted");
  assert.deepEqual(L.dueIssues(seen, iss, 221), ["MODE_DUEL"]);
  assert.deepEqual(L.dueIssues({}, [{ code: "SPECTATOR", grace: 0, fix: "admin" }], 5), [], "admin-only issues are never due");
  const log = L.pushLog(Array.from({ length: 45 }, (_, i) => ({ i })), { i: 99 }, 40);
  assert.equal(log.length, 40);
  assert.equal(log.at(-1).i, 99);
});

// ---- the root cause: one shared flag, many owners --------------------------------
test("root cause: a Victory Flash ending no longer unfreezes a player inside a duel countdown", () => {
  fresh();
  setTick(100);
  const a = fakePlayer("ovA");
  IL.holdInput(a, IL.OWNERS.duel, { ticks: 300 });
  IL.holdInput(a, IL.OWNERS.flash, { ticks: 300 });
  assert.equal(a.perms[MOVE], false);
  IL.releaseInput(a, IL.OWNERS.flash); // the flash ends
  assert.equal(a.perms[MOVE], false, "still frozen: the duel countdown owns a hold");
  IL.releaseInput(a, IL.OWNERS.duel); // FIGHT!
  assert.equal(a.perms[MOVE], true);
  assert.equal(a.perms[JUMP] ?? true, true);
});

test("Water Clutch freezes Jump too; other owners never touch Jump", () => {
  fresh();
  const p = fakePlayer("jmp");
  IL.holdInput(p, IL.OWNERS.rankfx);
  assert.equal(p.sets.filter(([c]) => c === JUMP).length, 0, "no Jump writes for a Movement-only hold");
  IL.holdInput(p, IL.OWNERS.clutch, { jump: true });
  assert.equal(p.perms[JUMP], false);
  IL.releaseInput(p, IL.OWNERS.clutch);
  assert.equal(p.perms[JUMP], true, "Jump back when the clutch hold ends");
  assert.equal(p.perms[MOVE], false, "the cutscene still holds Movement");
  IL.releaseInput(p, IL.OWNERS.rankfx);
  assert.equal(p.perms[MOVE], true);
});

test("a teacher's freeze is never undone: not by our holds ending, not on rejoin, not by the watchdog", () => {
  fresh();
  setTick(1000);
  const t = fakePlayer("teach");
  t.perms[MOVE] = false; // /inputpermission set by a teacher
  IL.holdInput(t, IL.OWNERS.duel, { ticks: 100 });
  IL.releaseInput(t, IL.OWNERS.duel);
  assert.equal(t.perms[MOVE], false, "our release leaves their freeze");
  assert.equal(IL.joinInputCleanup(t), "external");
  assert.equal(t.perms[MOVE], false);
  players = [t];
  for (let k = 0; k < 10; k++) SL.checkPlayer(t, 1000 + k * 20);
  assert.equal(t.perms[MOVE], false, "watchdog: admin-only");
  assert.deepEqual(logCodes(), []);
  // An admin can still release it, and that is logged with their name.
  assert.ok(SL.fixAllIssues(t, "MADHUP").includes("EXTERNAL_LOCK"));
  assert.equal(t.perms[MOVE], true);
  assert.equal(SL.recoveryLog().at(-1).by, "MADHUP");
  players = [];
});

test("disconnect / restart while frozen: the rejoin frees exactly the players we froze", () => {
  fresh();
  const a = fakePlayer("dcA");
  IL.holdInput(a, IL.OWNERS.clutch, { jump: true });
  assert.deepEqual(JSON.parse(store.get(REC)), ["dcA"], "recorded in the world (survives a restart)");
  IL.forgetInput("dcA"); // left mid-countdown
  IL._resetInputLocksForTest({}); // + script restart (memory gone, world record kept)
  store.set(REC, JSON.stringify(["dcA"]));
  assert.equal(a.perms[MOVE], false, "the engine flag survived");
  assert.equal(IL.joinInputCleanup(a), "released");
  assert.equal(a.perms[MOVE], true);
  assert.equal(a.perms[JUMP], true);
  assert.deepEqual(JSON.parse(store.get(REC)), []);
  // First V2.8 boot (no record yet): the V2.7.1 join cleanup, once per join.
  IL._resetInputLocksForTest();
  store.delete(REC);
  const b = fakePlayer("legacy");
  b.perms[MOVE] = false;
  assert.equal(IL.joinInputCleanup(b), "released");
  assert.equal(b.perms[MOVE], true);
});

// ---- watchdog against the real modules ----------------------------------------------
test("watchdog: a freeze past its hard expiry is released (+camera), logged; a live one is left alone", () => {
  fresh();
  setTick(2000);
  const live = fakePlayer("live");
  const dead = fakePlayer("dead");
  players = [live, dead];
  IL.holdInput(live, IL.OWNERS.rankfx, { ticks: 400, camera: true, reason: "title cutscene" });
  IL.holdInput(dead, IL.OWNERS.cosmic, { ticks: 40, camera: true, reason: "Cosmic cutscene" });
  setTick(2100);
  SL.checkPlayer(live, 2100);
  SL.checkPlayer(dead, 2100);
  assert.equal(live.perms[MOVE], false, "intentionally frozen (live cutscene) stays frozen");
  assert.equal(live.cameraClears, 0);
  assert.equal(dead.perms[MOVE], true, "expired hold released");
  assert.equal(dead.cameraClears, 1, "its camera override released");
  assert.deepEqual(logCodes(), ["HOLD_EXPIRED"]);
  assert.match(SL.recoveryLog()[0].d, /Cosmic cutscene/);
  players = [];
});

test("watchdog: session modes with nothing behind them go back to the lobby after the grace, progress untouched", () => {
  fresh();
  const p = fakePlayer("orph", "duel");
  const others = ["practice", "clutch", "ffa"].map((m) => fakePlayer(`orph_${m}`, m));
  withProgress(p, ...others);
  const before = profileKeys();
  p.gm = GameMode.Survival;
  session(p).duelId = 4242; // the duel is gone (script error mid-transition)
  players = [p];
  SL.checkPlayer(p, 5000);
  assert.equal(session(p).mode, "duel", "not on the first sighting (transitions are not softlocks)");
  SL.checkPlayer(p, 5040);
  assert.equal(session(p).mode, "duel");
  SL.checkPlayer(p, 5060);
  assert.equal(session(p).mode, "lobby", "recovered");
  assert.equal(session(p).duelId, undefined);
  assert.ok(p.msgs.some((m) => /Nothing about your stats changed/.test(m)));
  for (const q of others) {
    const mode = session(q).mode;
    q.gm = GameMode.Survival;
    session(q).arenaId = "nope";
    SL.checkPlayer(q, 6000);
    SL.checkPlayer(q, 6060);
    assert.equal(session(q).mode, "lobby", `${mode} without a run / drop / arena`);
  }
  assert.deepEqual(logCodes(), ["MODE_DUEL", "MODE_PRACTICE", "MODE_CLUTCH", "MODE_FFA"]);
  assert.deepEqual(profileKeys(), before, "no profile / stats key was written");
  players = [];
});

test("watchdog: Adventure in a fight -> Survival; Spectator is reported, never changed automatically", () => {
  fresh();
  const f = fakePlayer("advf", "ffa");
  session(f).arenaId = FFA_ARENAS[0].id;
  f.gm = GameMode.Adventure;
  SL.checkPlayer(f, 7000);
  SL.checkPlayer(f, 7060);
  assert.equal(f.gm, GameMode.Survival);
  const s = fakePlayer("spec");
  s.gm = GameMode.Spectator;
  for (let k = 0; k < 5; k++) SL.checkPlayer(s, 7000 + k * 40);
  assert.equal(s.gm, GameMode.Spectator, "a teacher may use Spectator on purpose");
  assert.deepEqual(SL.issuesOf(s).map((i) => i.code), ["SPECTATOR"]);
  SL.fixAllIssues(s, "MADHUP");
  assert.equal(s.gm, GameMode.Adventure, "admin fix: lobby game mode");
});

test("watchdog: stuck invulnerability timers and flags are cleared", () => {
  fresh();
  const p = fakePlayer("inv");
  session(p).protectedUntil = 8000 + 20 * 3600; // an hour of spawn protection
  session(p).flashUntil = 100; // a flash that ended long ago, no flash running
  let res = { amplifier: 255 }; // Sumo's Resistance carried into the lobby
  p.getEffect = (id) => (id === "resistance" ? res : undefined);
  p.removeEffect = (id) => id === "resistance" && (res = undefined);
  SL.checkPlayer(p, 8000);
  assert.equal(session(p).protectedUntil, 8000);
  SL.checkPlayer(p, 8040);
  assert.equal(session(p).flashUntil, undefined);
  assert.equal(res, undefined, "immunity removed");
  assert.deepEqual(logCodes().sort(), ["FLASH_FLAG_STUCK", "PROTECTION_STUCK", "RESISTANCE_LEFTOVER"]);
});

test("admin: send to lobby ends a duel WITHOUT a winner (no Elo for anyone); force release frees live holds", () => {
  fresh();
  const a = fakePlayer("duA", "duel");
  const b = fakePlayer("duB", "duel");
  withProgress(a, b);
  const before = profileKeys();
  players = [a, b];
  const duel = { id: 777, ids: [a.id, b.id], names: [a.name, b.name], kitId: "sword", mapId: "x", state: "countdown", startTick: 0, hits: {}, lastHitTick: {}, rounds: {}, round: 1, rewarded: false };
  duels._registerDuelForTest(duel);
  IL.holdInput(a, IL.OWNERS.duel, { ticks: 300 });
  SL.sendHomeNoElo(a, "MADHUP");
  assert.equal(duel.state, "ended");
  assert.equal(duel.rewarded, false, "nobody was rated");
  assert.ok(b.msgs.some((m) => /without a winner/.test(m)));
  assert.equal(a.perms[MOVE], true, "endDuel released the duel hold");
  assert.equal(session(a).mode, "lobby");
  assert.deepEqual(profileKeys(), before, "no profile written");
  const c = fakePlayer("frc");
  IL.holdInput(c, IL.OWNERS.cosmic, { ticks: 999, camera: true });
  SL.forceRelease(c, "MADHUP");
  assert.equal(c.perms[MOVE], true);
  assert.equal(c.cameraClears, 1);
  assert.equal(IL.hasHold("frc"), false);
  assert.ok(logCodes().includes("SEND_HOME") && logCodes().includes("FORCE_RELEASE"));
  players = [];
});

test("every freeze site goes through the owned registry; events have a hard cap; admin entry points exist", () => {
  for (const f of ["duels.js", "clutch.js", "flash.js", "rankfx.js", "events.js", "main.js"]) {
    assert.doesNotMatch(src(f), /setPermissionCategory\(/, `${f} no longer flips the engine flag itself`);
  }
  assert.match(src("duels.js"), /holdInput\(player, OWNERS\.duel/);
  assert.match(src("clutch.js"), /holdInput\(player, OWNERS\.clutch, \{ jump: true/);
  assert.match(src("flash.js"), /holdInput\(player, OWNERS\.flash/);
  assert.match(src("rankfx.js"), /holdInput\(player, OWNERS\.rankfx/);
  assert.match(src("events.js"), /holdInput\(p, OWNERS\.cosmic/);
  assert.match(src("main.js"), /joinInputCleanup\(player\)/);
  assert.match(src("events.js"), /maxEventSeconds/);
  assert.match(src("admin.js"), /softlockMenu\(player/);
  assert.match(src("commands.js"), /def\("unstuck"/);
  assert.equal(loops.some((l) => l.n === 20 && String(l.f).includes("softlockTick")) || src("softlock.js").includes("system.runInterval(softlockTick, 20)"), true, "watchdog runs every second");
});
