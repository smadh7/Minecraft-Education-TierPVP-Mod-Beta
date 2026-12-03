// V2.12 P1: the "stuck after death" softlock (mutual kills in crystal PvP).
// Real add-on modules (main.js and everything it loads) against a SIMULATED
// engine: fake players, a fake tick clock, events fired by hand. These tests
// prove the script logic (who is healed, frozen, held, recovered, rated); they
// can NOT prove how the real Bedrock / Education client renders a respawn -
// see docs/CHANGELOG.md for the in-game multiplayer checklist.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player, GameMode, InputPermissionCategory } from "@minecraft/server";

// ---- simulated engine ------------------------------------------------------------
const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
system.beforeEvents = capture("sbefore");
system.afterEvents = capture("safter");
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
world.gameRules = { doImmediateRespawn: true };
let timers = [];
let timerId = 0;
system.currentTick = 1000;
system.runTimeout = (f, n = 1) => (timers.push({ id: ++timerId, at: system.currentTick + Math.max(1, n), f }), timerId);
system.run = (f) => (timers.push({ id: ++timerId, at: system.currentTick, f }), timerId);
system.clearRun = (id) => (timers = timers.filter((t) => t.id !== id));
system.runInterval = () => ++timerId;
system.runJob = () => ++timerId;
let players = [];
world.getAllPlayers = () => players;
world.getPlayers = () => players;
world.sendMessage = () => {};
const dimension = { id: "minecraft:overworld", getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, getBlock: () => undefined, playSound() {}, spawnEntity: () => ({ addTag() {}, teleport() {}, remove() {}, isValid: true, triggerEvent() {} }) };
world.getDimension = () => dimension;

/** Run every timer due up to now (+ timers they schedule for the same tick). */
function flush() {
  for (let guard = 0; guard < 10000; guard++) {
    const due = timers.filter((t) => t.at <= system.currentTick).sort((a, b) => a.at - b.at || a.id - b.id);
    if (!due.length) return;
    const t = due[0];
    timers = timers.filter((x) => x !== t);
    try {
      t.f();
    } catch (e) {
      throw new Error(`timer failed: ${e?.stack ?? e}`);
    }
  }
}
function advance(ticks) {
  for (let i = 0; i < ticks; i++) {
    system.currentTick++;
    flush();
  }
}

await import("../packs/TierPVP_BP/scripts/main.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const IL = await import("../packs/TierPVP_BP/scripts/inputlock.js");
const DT = await import("../packs/TierPVP_BP/scripts/deathtrack.js");
const R = await import("../packs/TierPVP_BP/scripts/recovery.js");
const SL = await import("../packs/TierPVP_BP/scripts/softlock.js");
const FL = await import("../packs/TierPVP_BP/scripts/flash.js");
const { flashBusy } = await import("../packs/TierPVP_BP/scripts/v24hooks.js");
const { FFA_ARENAS } = await import("../packs/TierPVP_BP/scripts/arenas.js");
const duels = await import("../packs/TierPVP_BP/scripts/duels.js");
const { sendToLobby } = await import("../packs/TierPVP_BP/scripts/lobby.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const MOVE = InputPermissionCategory.Movement;
const ARENA = FFA_ARENAS[0].id;
const fire = (name, ev) => {
  for (const f of handlers[`after.${name}`] ?? []) f(ev);
};

function fakePlayer(id, mode = "ffa") {
  const p = Object.create(Player.prototype);
  const hp = { currentValue: 20, effectiveMax: 20, defaultValue: 20 };
  hp.resetToMaxValue = () => {
    p.heals++;
    hp.currentValue = 20;
  };
  hp.setCurrentValue = (v) => ((hp.currentValue = v), true);
  const container = { size: 36, emptySlotsCount: 36, clearAll() {}, setItem() {}, getItem() {}, addItem() {}, getSlot: () => ({ hasItem: () => false, getItem() {}, setItem() {} }) };
  Object.assign(p, {
    id,
    name: id,
    typeId: "minecraft:player",
    isValid: true,
    dimension,
    location: { x: 0, y: 70, z: 0 },
    gm: GameMode.Survival,
    perms: {},
    cameraClears: 0,
    hudResets: 0,
    heals: 0,
    kills: 0,
    teleports: 0,
    effects: new Map(),
    msgs: [],
    tags: new Set(),
    hp,
    getComponent(n) {
      if (n === "minecraft:health" || n === "health") return hp;
      if (n === "minecraft:inventory" || n === "inventory") return { container };
      if (n === "minecraft:equippable" || n === "equippable") return { setEquipment() {}, getEquipment() {} };
      return undefined;
    },
    hasTag(t) {
      return this.tags.has(t);
    },
    addTag(t) {
      this.tags.add(t);
    },
    removeTag(t) {
      this.tags.delete(t);
    },
    getTags() {
      return [...this.tags];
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
      },
      isPermissionCategoryEnabled: (c) => p.perms[c] !== false,
    },
    camera: { clear: () => p.cameraClears++, fade() {}, setCamera() {} },
    sendMessage(t) {
      this.msgs.push(String(typeof t === "string" ? t : JSON.stringify(t)));
    },
    onScreenDisplay: {
      setActionBar() {},
      setTitle() {},
      updateSubtitle() {},
      clearTitle() {},
      setHudVisibility: (v) => {
        if (v === 1) p.hudResets++;
      },
    },
    getEffects() {
      return [...this.effects.entries()].map(([typeId, e]) => ({ typeId, ...e }));
    },
    getEffect(id) {
      const e = this.effects.get(String(id).replace("minecraft:", ""));
      return e ? { typeId: id, ...e } : undefined;
    },
    removeEffect(id) {
      return this.effects.delete(String(id).replace("minecraft:", ""));
    },
    addEffect(id, duration, o = {}) {
      this.effects.set(String(id).replace("minecraft:", ""), { duration, amplifier: o.amplifier ?? 0 });
    },
    extinguishFire() {},
    runCommand: () => ({ successCount: 1 }),
    teleport(loc) {
      this.teleports++;
      this.location = { ...loc };
    },
    tryTeleport(loc) {
      this.location = { ...loc };
      return true;
    },
    setSpawnPoint() {},
    getRotation: () => ({ x: 0, y: 0 }),
    getViewDirection: () => ({ x: 0, y: 0, z: 1 }),
    getVelocity: () => ({ x: 0, y: 0, z: 0 }),
    playSound() {},
    kill() {
      p.kills++;
      hp.currentValue = 0;
      return true;
    },
    nameTag: id,
  });
  const s = session(p);
  s.mode = mode;
  if (mode === "ffa") {
    s.arenaId = ARENA;
    s.kitId = "crystal";
  }
  return p;
}
const prof = (p) => data.profileOf(p);
function withFlash(p, flash = "spark") {
  const pr = prof(p);
  pr.cos = { title: "", flash, titles: [], flashes: [flash], companion: "", companions: [] };
  data.save(pr);
}
/** Damage the player to 0 HP (the engine does this before entityDie). */
const zero = (p) => (p.hp.currentValue = 0);
const die = (victim, killer) => fire("entityDie", { deadEntity: victim, damageSource: { cause: killer ? "entityExplosion" : "fall", damagingEntity: killer } });
/** The engine's respawn: full health, a playerSpawn event. */
function respawn(p) {
  p.hp.currentValue = 20;
  p.effects.clear();
  fire("playerSpawn", { player: p, initialSpawn: false });
  flush();
}
function setup(...ids) {
  timers = [];
  IL._resetInputLocksForTest({ keepLoaded: true });
  DT._resetDeathsForTest();
  players = ids.map((id) => fakePlayer(id));
  for (const p of players) {
    const pr = prof(p);
    pr.elo = 1000;
    pr.kills = 0;
    pr.deaths = 0;
    pr.rk = [];
    data.save(pr);
  }
  return players;
}
/** Playable = nothing of ours holds them, movement on, no flash state, not busy. */
function assertPlayable(p, why = "") {
  assert.deepEqual(IL.holdsOf(p.id), [], `${p.id} still frozen ${why}`);
  assert.notEqual(p.perms[MOVE], false, `${p.id} movement off ${why}`);
  assert.equal(flashBusy(p.id), false, `${p.id} still flash-busy (unhittable) ${why}`);
  assert.equal(FL.flashStateStuck(p.id), false, `${p.id} flash state stuck ${why}`);
  assert.equal(session(p).flashUntil, undefined, `${p.id} flash flag ${why}`);
}

// ---- pure rules ------------------------------------------------------------------
test("deathtrack: duplicate deaths, down state and overdue respawns (pure)", () => {
  assert.equal(DT.isDuplicateDeath(undefined, 10), false);
  assert.equal(DT.isDuplicateDeath({ tick: 10, spawned: false }, 10), true, "same tick, no respawn = duplicate");
  assert.equal(DT.isDuplicateDeath({ tick: 10, spawned: false }, 10 + DT.DUP_TICKS + 1), false, "long after = a new death");
  assert.equal(DT.isDuplicateDeath({ tick: 10, spawned: true }, 11), false, "respawned in between = a new death");
  assert.equal(DT.downState(true, 0, undefined, 5), true, "0 HP = down");
  assert.equal(DT.downState(false, 20, undefined, 5), true, "invalid = down");
  assert.equal(DT.downState(true, 20, undefined, 5), false);
  assert.equal(DT.downState(true, 20, { tick: 5, spawned: false }, 5), true, "noted death, no respawn = down");
  assert.equal(DT.respawnOverdue({ tick: 0, spawned: false }, DT.RESPAWN_LIMIT_TICKS + 1), true);
  assert.equal(DT.respawnOverdue({ tick: 0, spawned: false }, DT.RESPAWN_LIMIT_TICKS), false);
  const plan = R.recoveryPlan({ admin: true, endActivity: true }, { inCutscene: false });
  assert.equal(plan.forceCategories && plan.flash && plan.camera && plan.home && plan.endActivity, true);
  const keep = R.recoveryPlan({ keepCutscene: true }, { inCutscene: true });
  assert.equal(keep.cutscene, false, "a live exclusive cutscene is never cut by an automatic recovery");
  assert.equal(keep.camera, false);
});

// ---- deaths ------------------------------------------------------------------------
test("ordinary FFA kill: one Elo change, killer refilled, victim respawns playable in the lobby", () => {
  const [a, b] = setup("A1", "B1");
  zero(b);
  die(b, a);
  assert.equal(prof(a).kills, 1);
  assert.equal(prof(b).deaths, 1);
  assert.ok(prof(a).elo >= 1000 && prof(b).elo <= 1000);
  assert.ok(a.heals >= 1, "the living killer is healed (kit refill)");
  respawn(b);
  assert.equal(session(b).mode, "lobby");
  assertPlayable(b);
  assertPlayable(a);
});

test("ROOT CAUSE: same-tick mutual kill - neither dead player is healed / refilled / held, both deaths count once", () => {
  const [a, b] = setup("A2", "B2");
  withFlash(a);
  withFlash(b);
  zero(a);
  zero(b); // one crystal: both at 0 HP, both entityDie queued for this tick
  die(a, b);
  die(b, a);
  assert.equal(a.heals, 0, "A healed at 0 HP (V2.11: the half-dead softlock)");
  assert.equal(b.heals, 0, "B healed at 0 HP (V2.11: the half-dead softlock)");
  assert.equal(a.hp.currentValue, 0);
  assert.equal(b.hp.currentValue, 0);
  assert.equal(FL.flashState().pending, 0, "no Victory Flash window for a dead killer");
  assert.equal(FL.flashState().holds, 0, "nobody held for a dead killer's flash");
  assert.equal(FL.flashDueOf(a.id).length + FL.flashDueOf(b.id).length, 0, "no Flash Elo deduction for a trade");
  // consistent outcome: a trade - each killed the other once
  assert.equal(prof(a).kills, 1);
  assert.equal(prof(b).kills, 1);
  assert.equal(prof(a).deaths, 1);
  assert.equal(prof(b).deaths, 1);
  respawn(a);
  respawn(b);
  for (const p of [a, b]) {
    assert.equal(session(p).mode, "lobby");
    assertPlayable(p, "after a mutual kill");
  }
});

test("mutual kill, the other death order and a 1-tick gap: still no heal of a dead player, no hold", () => {
  const [a, b] = setup("A3", "B3");
  withFlash(a);
  withFlash(b);
  zero(a);
  zero(b);
  die(b, a);
  advance(1); // B's entityDie a tick later (A is noted dead, not respawned)
  die(a, b);
  assert.equal(a.heals + b.heals, 0);
  assert.equal(FL.flashState().holds, 0);
  respawn(b);
  respawn(a);
  assertPlayable(a);
  assertPlayable(b);
  advance(400);
  assertPlayable(a, "after every flash timer ran out");
  assertPlayable(b, "after every flash timer ran out");
});

test("duel double KO: a draw - no Elo for anyone, nobody frozen, no winner flash", () => {
  const [a, b] = setup("A4", "B4");
  withFlash(a);
  const duel = { id: 9901, ids: [a.id, b.id], names: [a.name, b.name], kitId: "crystal", state: "fighting", startTick: system.currentTick, rounds: {}, arena: undefined };
  duels.duels.set(duel.id, duel);
  for (const p of [a, b]) Object.assign(session(p), { mode: "duel", duelId: duel.id, arenaId: undefined });
  zero(a);
  zero(b);
  die(a, b);
  die(b, a);
  assert.equal(duel.state, "ended");
  assert.equal(prof(a).elo, 1000, "no Elo on a double KO");
  assert.equal(prof(b).elo, 1000, "no Elo on a double KO");
  assert.equal(a.heals + b.heals, 0);
  assert.equal(FL.flashState().pending, 0);
  respawn(a);
  respawn(b);
  advance(100);
  assertPlayable(a);
  assertPlayable(b);
  assert.equal(session(a).mode, "lobby");
});

test("self-elimination: no kill for yourself; the last attacker in the combat tag gets it", () => {
  const [a, b] = setup("A5", "B5");
  zero(a);
  fire("entityDie", { deadEntity: a, damageSource: { cause: "entityExplosion", damagingEntity: a } });
  assert.equal(prof(a).kills, 0, "never a kill of yourself");
  assert.equal(prof(a).deaths, 1, "an untagged self-death is an unrated death (V2.x behaviour)");
  const eloAfter = prof(a).elo;
  respawn(a);
  // tagged by B, then blows themselves up
  session(a).mode = "ffa";
  session(a).arenaId = ARENA;
  session(a).lastAttacker = { id: b.id, name: b.name, tick: system.currentTick };
  zero(a);
  fire("entityDie", { deadEntity: a, damageSource: { cause: "entityExplosion", damagingEntity: a } });
  assert.equal(prof(b).kills, 1);
  assert.equal(prof(a).deaths, 2);
  assert.ok(prof(a).elo <= eloAfter);
  respawn(a);
  assertPlayable(a);
});

test("duplicate / repeated entityDie: one death per life; a real later death counts again", () => {
  const [a, b] = setup("A6", "B6");
  zero(b);
  die(b, a);
  const elo1 = prof(b).elo;
  die(b, a); // duplicate callback, same tick
  advance(3);
  die(b, a); // out of order, before the respawn
  assert.equal(prof(b).deaths, 1);
  assert.equal(prof(a).kills, 1);
  assert.equal(prof(b).elo, elo1, "no second Elo loss");
  respawn(b);
  session(b).mode = "ffa";
  session(b).arenaId = ARENA;
  advance(20 * 61); // past the 60 s repeat-kill window
  zero(b);
  die(b, a);
  assert.equal(prof(b).deaths, 2, "a new life, a new death");
  respawn(b);
  assertPlayable(b);
});

test("death during a Victory Flash window: the held victim is released when the killer dies", () => {
  const [a, b, c] = setup("A7", "B7", "C7");
  withFlash(a);
  zero(b);
  die(b, a); // A gets a flash window, B (watches flashes) waits for it
  assert.equal(FL.flashState().pending, 1);
  respawn(b); // B is placed at the scene, frozen
  assert.ok(IL.holdsOf(b.id).some((h) => h.owner === "flash"), "B waits frozen for A's flash");
  zero(a);
  die(a, c); // A dies inside the window
  assertPlayable(b, "after the killer died");
  assert.equal(session(b).mode, "lobby");
  respawn(a);
  assertPlayable(a);
});

test("stale timers: a recovery blocks a victim hold created before it", () => {
  const [a, b] = setup("A8", "B8");
  withFlash(a);
  zero(b);
  die(b, a);
  R.recoverPlayer(b, { by: "test", home: false, quiet: true }); // e.g. an admin, while B is still dead
  respawn(b);
  assertPlayable(b, "the old hold must not freeze them again");
  advance(400);
  assertPlayable(b);
});

test("death during a teleport / lobby send: a player at 0 HP is never teleported or re-kitted", () => {
  const [a] = setup("A9");
  zero(a);
  const before = a.teleports;
  sendToLobby(a, true);
  assert.equal(a.teleports, before, "no teleport of a dying player");
  assert.equal(session(a).mode, "lobby", "session state still reset");
  assert.equal(a.heals, 0);
});

test("disconnect during death / respawn: nothing stale is left; the rejoin is clean", () => {
  const [a, b] = setup("A10", "B10");
  withFlash(a);
  zero(b);
  die(b, a);
  players = [a];
  fire("playerLeave", { playerId: b.id, playerName: b.name });
  flush();
  assert.equal(DT.pendingDeath(b.id), undefined, "the unfinished death ends with the session");
  assert.equal(flashBusy(b.id), false);
  const b2 = fakePlayer("B10", "lobby");
  players = [a, b2];
  fire("playerSpawn", { player: b2, initialSpawn: true });
  advance(10);
  assertPlayable(b2, "after rejoining");
});

test("admin FULL RECOVERY makes a frozen player playable: every layer, progress untouched", () => {
  const [a, b] = setup("A11", "B11");
  withFlash(a);
  zero(b);
  die(b, a);
  respawn(b); // held for A's flash
  IL.holdInput(b, IL.OWNERS.duel, { ticks: 9999 }); // + a stale duel freeze
  b.perms[InputPermissionCategory.Camera ?? 1] = false; // + another category off
  b.addEffect("slowness", 9999, { amplifier: 5 });
  session(b).duelId = 4242; // + a stale duel reference
  const progress = JSON.stringify({ elo: prof(b).elo, kills: prof(b).kills, deaths: prof(b).deaths, cos: prof(b).cos });
  const done = SL.fullRecover(b, "Admin");
  assert.ok(done.length > 0);
  assertPlayable(b, "after FULL RECOVERY");
  for (const c of R.allInputCategories()) assert.notEqual(b.perms[c], false, `input category ${c} still off`);
  assert.equal(b.effects.has("slowness"), false);
  assert.equal(session(b).duelId, undefined);
  assert.equal(session(b).mode, "lobby");
  assert.ok(b.cameraClears > 0 && b.hudResets > 0, "camera and HUD reset");
  assert.equal(JSON.stringify({ elo: prof(b).elo, kills: prof(b).kills, deaths: prof(b).deaths, cos: prof(b).cos }), progress, "recovery never changes progress");
  assert.ok(SL.recoveryLog().some((e) => e.c === "RECOVER" && e.by === "Admin"), "logged");
});

test("admin force release / send home use the same recovery (flash state + HUD too, not just input)", () => {
  const [a, b] = setup("A12", "B12");
  withFlash(a);
  zero(b);
  die(b, a);
  respawn(b);
  assert.equal(flashBusy(b.id), true, "held victim is flash-busy");
  SL.forceRelease(b, "Admin");
  assertPlayable(b, "after force release");
  const [c, d] = setup("C12", "D12");
  withFlash(c);
  zero(d);
  die(d, c);
  respawn(d);
  SL.sendHomeNoElo(d, "Admin");
  assertPlayable(d, "after send home");
  assert.equal(session(d).mode, "lobby");
});

test("died but never respawned (half dead): the watchdog forces ONE clean respawn - never counted", () => {
  const [a, b] = setup("A13", "B13");
  zero(b);
  die(b, a);
  const deaths = prof(b).deaths;
  b.hp.currentValue = 20; // V2.11 symptom: healed mid-death, no playerSpawn ever came
  advance(DT.RESPAWN_LIMIT_TICKS + 5);
  SL.softlockTick();
  assert.equal(b.kills, 1, "a clean respawn was forced");
  // the forced death itself
  zero(b);
  die(b, undefined);
  assert.equal(prof(b).deaths, deaths, "the recovery death is not counted");
  respawn(b);
  assertPlayable(b);
  SL.softlockTick();
  assert.equal(b.kills, 1, "only once");
});

test("restart mid-hold: the frozen-input record is released on the next join", () => {
  const [a] = setup("A14");
  IL.holdInput(a, IL.OWNERS.flash, { ticks: 999 });
  assert.equal(a.perms[MOVE], false);
  IL._resetInputLocksForTest({ keepLoaded: false }); // script restart: memory gone, the world record stays
  const res = IL.joinInputCleanup(a);
  assert.equal(res, "released");
  assert.equal(a.perms[MOVE], true);
});

test("multiplayer: 12 players, ordinary kills + 3 same-tick trades + duplicates -> everyone playable, totals consistent", () => {
  const ps = setup(...Array.from({ length: 12 }, (_, i) => `M${i}`));
  for (const p of ps) withFlash(p);
  const pairs = [
    [0, 1, true],
    [2, 3, false],
    [4, 5, true],
    [6, 7, false],
    [8, 9, true],
    [10, 11, false],
  ];
  for (const [i, j, mutual] of pairs) {
    const x = ps[i];
    const y = ps[j];
    zero(y);
    if (mutual) zero(x);
    die(y, x);
    die(y, x); // duplicate
    if (mutual) die(x, y);
  }
  for (const [i, j, mutual] of pairs) if (mutual) assert.equal(ps[i].heals + ps[j].heals, 0, "a dead trade partner is never healed");
  advance(2);
  for (const p of ps) if (p.hp.currentValue === 0) respawn(p);
  advance(500);
  let kills = 0;
  let deaths = 0;
  for (const p of ps) {
    assertPlayable(p, "multiplayer soak");
    kills += prof(p).kills;
    deaths += prof(p).deaths;
  }
  assert.equal(deaths, 9, "6 victims + 3 trade partners, each once");
  assert.equal(kills, deaths, "every rated death is exactly one kill");
});

test("wiring: every recovery path goes through recoverPlayer; respawn runs it; heals are guarded", () => {
  assert.match(src("main.js"), /recoverPlayer\(player, \{ by: "respawn"/);
  assert.match(src("main.js"), /setFlashSendHome\(\(p\) => recoverPlayer\(/);
  assert.match(src("softlock.js"), /export function forceRelease[\s\S]{0,200}recoverPlayer\(/);
  assert.match(src("softlock.js"), /export function sendHomeNoElo[\s\S]{0,200}recoverPlayer\(/);
  assert.match(src("softlock.js"), /FULL RECOVERY/);
  assert.match(src("admin.js"), /recoverPlayer\(t,/);
  assert.match(src("commands.js"), /def\("recover"/);
  assert.match(src("commands.js"), /def\("unstuck"/, "the V2.8 admin command stays");
  assert.match(src("kitapply.js"), /export function heal[\s\S]{0,300}atZeroHealth\(player\)\) return/);
  assert.match(src("combat.js"), /noteDeath\(victim\.id/);
});

test("perf: the 1 s watchdog skips the admin-only all-category input scan", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/softlock.js", import.meta.url), "utf8");
  assert.match(src, /issues = diagnose\(snapshotOf\(player, t, false\)\)/, "checkPlayer (auto) passes full = false");
  assert.match(src, /otherInputOff: full \?/, "the scan only runs for admin views");
  assert.match(src, /export function issuesOf\(player\) \{\s*return diagnose\(snapshotOf\(player\)\);/, "admin views keep the full scan");
});
