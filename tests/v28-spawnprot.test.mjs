// V2.8 P0-3: spawn protection >= 5 s, no damage either way, no attacking while
// protected, ends by itself - FFA, duels (+ Sumo rounds), practice, events.
// Pure rules + the real combat.js hurt handler against a simulated engine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player } from "@minecraft/server";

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
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players });

const SP = await import("../packs/TierPVP_BP/scripts/spawnprot.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
await import("../packs/TierPVP_BP/scripts/combat.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const hurt = handlers["before.entityHurt"]?.find((f) => String(f).includes("beforeHurt"));
assert.ok(hurt, "found the combat hurt handler");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");

function fakePlayer(id, mode = "ffa", arenaId = "ffa_test") {
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id,
    name: id,
    isValid: true,
    location: { x: 0, y: 70, z: 0 },
    msgs: [],
    bars: [],
    getComponent: () => undefined,
    hasTag: () => false,
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    onScreenDisplay: { setActionBar: (t) => p.bars.push(String(t)) },
    getEffects: () => [],
  });
  const s = session(p);
  s.mode = mode;
  s.arenaId = arenaId;
  s.kitId = "sword";
  return p;
}
function hit(victim, attacker, cause = "entityAttack") {
  const ev = { hurtEntity: victim, damageSource: { cause, damagingEntity: attacker }, damage: 6, cancel: false };
  hurt(ev);
  return ev;
}

test("pure verdict: victim protected / attacker protected / void always goes through", () => {
  assert.equal(SP.protectionVerdict({ victimUntil: 200, now: 100 }), "victim");
  assert.equal(SP.protectionVerdict({ attackerUntil: 200, hasAttacker: true, now: 100 }), "attacker");
  assert.equal(SP.protectionVerdict({ attackerUntil: 200, hasAttacker: false, now: 100 }), "ok", "environment vs unprotected victim");
  assert.equal(SP.protectionVerdict({ victimUntil: 100, now: 100 }), "ok", "ends exactly on time");
  assert.equal(SP.protectionVerdict({ victimUntil: 999, now: 100, cause: "selfDestruct" }), "ok", "our void kill");
  assert.equal(SP.protectionVerdict({ victimUntil: 999, now: 100, cause: "void" }), "ok");
});

test(">= 5 s everywhere: config, FFA join, duel countdown, Sumo pause, practice countdown", () => {
  assert.ok(SP.protectionTicks() >= 100);
  assert.ok(CONFIG.duels.countdownSeconds >= 5, "duel countdown (frozen + protected)");
  assert.ok(CONFIG.duels.sumoRoundDelayTicks >= 100, "Sumo pause between rounds");
  assert.ok(CONFIG.practice.respawnSeconds >= 5, "practice countdown");
  const s = { protectedUntil: 0 };
  SP.protectSession(s, 1000, 20);
  assert.equal(s.protectedUntil, 1100, "never below 5 s even if asked for less");
  SP.protectSession(s, 1000, 300);
  assert.equal(s.protectedUntil, 1300);
  SP.protectSession(s, 1000, 100);
  assert.equal(s.protectedUntil, 1300, "never shortens a running protection");
  assert.match(src("ffa.js"), /protectSession\(s, now\(\)\)/);
  assert.match(src("duels.js"), /protectSession\(s, now\(\), D\.countdownSeconds \* 20\)/);
  assert.match(src("duels.js"), /protectSession\(session\(p\), now\(\), D\.sumoRoundDelayTicks\)/);
  assert.match(src("practice.js"), /protectSession\(session\(pp\), now\(\), seconds \* 20\)/);
  assert.doesNotMatch(src("combat.js"), /as\.protectedUntil = 0/, "attacking no longer removes your own protection");
});

test("FFA: protected victim takes no damage; protected attacker can't hit; both end by themselves", () => {
  const a = fakePlayer("A");
  const b = fakePlayer("B");
  players = [a, b];
  system.currentTick = 1000;
  SP.protectSession(session(a), system.currentTick);
  assert.equal(hit(a, b).cancel, true, "B can't hurt protected A");
  assert.equal(hit(b, a).cancel, true, "protected A can't hurt B");
  assert.ok(a.bars.some((t) => /can't attack yet/.test(t)), "A is told why");
  assert.equal(session(a).protectedUntil > system.currentTick, true, "attacking did NOT remove A's protection");
  assert.equal(hit(a, undefined, "fall").cancel, true, "environment damage blocked too");
  assert.equal(hit(a, undefined, "selfDestruct").cancel, false, "the add-on's void kill still works");
  system.currentTick += 99;
  assert.equal(hit(b, a).cancel, true, "still protected at 4.95 s");
  system.currentTick += 1;
  assert.equal(hit(b, a).cancel, false, "ends automatically at 5 s");
  assert.equal(hit(a, b).cancel, false);
});

test("duel / practice / event spawns use the same rule (any combat mode)", () => {
  for (const mode of ["duel", "practice", "ffa"]) {
    const a = fakePlayer(`${mode}A`, mode, `${mode}_x`);
    const b = fakePlayer(`${mode}B`, mode, `${mode}_x`);
    players = [a, b];
    SP.protectSession(session(b), system.currentTick);
    assert.equal(hit(b, a).cancel, true, `${mode}: protected victim`);
    assert.equal(hit(a, b).cancel, true, `${mode}: protected attacker`);
  }
});

test("the action-bar countdown says when protection is over (once)", () => {
  const a = fakePlayer("C");
  players = [a];
  SP.protectSession(session(a), system.currentTick);
  const loop = loops.find((l) => l.n === 20 && String(l.f).includes("Spawn protection over"));
  assert.ok(loop);
  loop.f();
  assert.match(a.bars.at(-1), /Spawn protection §f5s/);
  system.currentTick += 100;
  loop.f();
  loop.f();
  assert.equal(a.bars.filter((t) => /over/.test(t)).length, 1, "told once");
});
