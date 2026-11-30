// V2.8 Cosmic Garou rework: 30 hearts, netherite gear instead of dyed
// leather, every ability audited (cooldowns, dodgeable Orbital Sword, spawn
// protection respected, God Counter cooldown after the window) and a clean
// reset on death / kit switch / the end. The event runs through the REAL
// events.js / kitapply.js against a SIMULATED engine (fake players, a Map as
// world storage, a tick scheduler) - this is NOT an in-game test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, Player, ItemStack } from "@minecraft/server";

const handlers = {};
const capture = (scope) => new Proxy({}, { get: (_t, name) => ({ subscribe: (f) => ((handlers[`${scope}.${String(name)}`] ??= []).push(f), f), unsubscribe: () => {} }) });
world.beforeEvents = capture("before");
world.afterEvents = capture("after");
const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
world.sendMessage = () => {};
const loops = [];
let queue = [];
let tick = 5000;
system.runInterval = (f, n) => (loops.push({ f, n }), loops.length);
system.runTimeout = (f, d = 1) => (queue.push({ at: tick + Math.max(1, d), f }), queue.length);
system.run = (f) => (f(), 0);
Object.defineProperty(system, "currentTick", { get: () => tick, configurable: true });
let players = [];
world.getAllPlayers = () => players;
const entities = new Map();
let eid = 0;
world.getEntity = (id) => entities.get(id);
world.getDimension = () => ({
  getEntities: () => [],
  spawnParticle() {},
  runCommand: () => ({ successCount: 1 }),
  getPlayers: () => players,
  getBlock: () => undefined,
  playSound() {},
  spawnEntity(typeId, loc) {
    const e = { id: `e${++eid}`, typeId, location: loc, isValid: true, addTag() {}, remove: () => entities.delete(e.id), getComponent: (c) => (c === "minecraft:projectile" ? { shoot() {} } : undefined) };
    entities.set(e.id, e);
    return e;
  },
});
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined;
/** @type {any} */ (ItemStack.prototype).clone = function () {
  return Object.assign(Object.create(ItemStack.prototype), this);
};
Math.random = () => 0; // the first arena player becomes the Cosmic player

const L = await import("../packs/TierPVP_BP/scripts/eventlogic.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { FFA_ARENAS } = await import("../packs/TierPVP_BP/scripts/arenas.js");
const KA = await import("../packs/TierPVP_BP/scripts/kitapply.js");
const { fireArenaExit } = await import("../packs/TierPVP_BP/scripts/hooks.js");
const EV = await import("../packs/TierPVP_BP/scripts/events.js");
const loop = loops.find((l) => String(l.f).includes("maxEventSeconds"))?.f;
assert.ok(loop, "found the event loop");
const C = CONFIG.events.cosmic;
const FROZEN = `${CONFIG.ns}:event:frozen`;

// ---- pure rules ------------------------------------------------------------------
test("30 hearts: Health Boost X; leaving keeps the same fraction of the bar (never a free full heal)", () => {
  assert.equal(C.hearts, 30);
  const amp = L.cosmicHealthBoostAmp(30);
  assert.equal(20 + 4 * (amp + 1), 60, "Health Boost level amp+1 adds 4 HP per level -> 60 HP = 30 hearts");
  assert.equal(L.cosmicHealthBoostAmp(10), -1, "10 hearts: no effect needed");
  assert.equal(L.cosmicHealthAfter(60, 60), 20);
  assert.equal(L.cosmicHealthAfter(30, 60), 10);
  assert.equal(L.cosmicHealthAfter(15, 60), 5);
  assert.equal(L.cosmicHealthAfter(0.3, 60), 1, "never 0 (that would kill)");
  assert.equal(L.cosmicHealthAfter(80, 60), 20, "never above max");
});

test("ability rules: counter cooldown after the window, protected players untouchable, dodgeable Orbital blade", () => {
  assert.deepEqual(L.counterTimes(100, C.counter), { until: 100 + C.counter.windowTicks, ready: 100 + C.counter.windowTicks + C.counter.cooldownTicks });
  assert.equal(L.cosmicTargetable({ mode: "ffa", arenaId: "a" }, "a", 10), true);
  assert.equal(L.cosmicTargetable({ mode: "ffa", arenaId: "a", protectedUntil: 11 }, "a", 10), false, "spawn protection holds against event abilities");
  assert.equal(L.cosmicTargetable({ mode: "ffa", arenaId: "b" }, "a", 10), false, "other arena");
  assert.equal(L.cosmicTargetable({ mode: "build", arenaId: "a" }, "a", 10), false, "build mode / lobby never");
  assert.equal(L.cosmicTargetable(undefined, "a", 10), false);
  assert.equal(L.orbitalHits({ x: 0, z: 0 }, { x: 1.5, z: 1.5 }, 2.5), true);
  assert.equal(L.orbitalHits({ x: 0, z: 0 }, { x: 3, z: 0 }, 2.5), false, "moved away in time = dodged");
  const ys = [0, 2, 4, 6, 8].map((t) => L.orbitalBladeY(t, 8));
  assert.equal(ys[0], 18);
  assert.equal(ys.at(-1), 0);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] < ys[i - 1], "the blade keeps falling");
  assert.ok(C.orbital.fallTicks >= 6, "a visible telegraph before the hit");
  assert.equal(C.resistanceAmp, -1, "the old Resistance II is gone (30 hearts instead)");
  // unchanged balance the older tests pin
  assert.equal(C.orbital.damage, 12);
  assert.equal(C.counter.windowTicks, 60);
});

test("no dyed leather any more: netherite gear; kill refill only blocked WHILE transformed", () => {
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/events.js", import.meta.url), "utf8");
  const block = src.slice(src.indexOf("//  H. COSMIC TRANSFORMATION"), src.indexOf("//  Registry + admin API"));
  assert.doesNotMatch(block, /leather_/);
  assert.doesNotMatch(block, /dyeable/);
  for (const piece of ["helmet", "chestplate", "leggings", "boots"]) assert.match(block, new RegExp(`minecraft:netherite_${piece}`));
  const st = { kind: "cosmic", special: "c", deathFlags: {}, damage: {}, rewarded: {} };
  assert.equal(L.resolveKill({ ...st, cosmicPowered: true }, "v", "c", CONFIG.events).noRefill, true);
  assert.equal(L.resolveKill({ ...st, cosmicPowered: false }, "v", "c", CONFIG.events).noRefill, false, "after the transformation their own kit refills");
});

// ---- simulated engine ------------------------------------------------------------
function fakePlayer(id, arenaId, kitId) {
  const items = new Array(36).fill(undefined);
  const equip = {};
  const effects = new Map();
  const container = { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), clearAll: () => items.fill(undefined), addItem: (it) => (items[items.indexOf(undefined)] = it) };
  const perms = new Map();
  const p = Object.create(Player.prototype);
  const maxHp = () => 20 + (effects.has("health_boost") ? 4 * (effects.get("health_boost").amplifier + 1) : 0);
  const health = {
    hp: 20,
    get currentValue() {
      return this.hp;
    },
    get effectiveMax() {
      return maxHp();
    },
    resetToMaxValue() {
      this.hp = maxHp();
    },
    setCurrentValue(v) {
      this.hp = Math.min(v, maxHp());
      return true;
    },
  };
  Object.assign(p, {
    id,
    name: id,
    nameTag: id,
    isValid: true,
    location: { x: 0, y: 70, z: 0 },
    selectedSlotIndex: 0,
    items,
    equip,
    effects,
    health,
    hurt: [],
    msgs: [],
    getComponent: (c) => (c === "minecraft:inventory" ? { container } : c === "minecraft:equippable" ? { setEquipment: (s, it) => (equip[s] = it), getEquipment: (s) => equip[s] } : c === "minecraft:health" ? health : undefined),
    getEffects: () => [...effects].map(([typeId, e]) => ({ typeId, ...e })),
    getEffect: (k) => (effects.has(k) ? { typeId: k, ...effects.get(k) } : undefined),
    removeEffect(k) {
      effects.delete(k.replace("minecraft:", ""));
      if (health.hp > maxHp()) health.hp = maxHp();
    },
    addEffect(k, duration, o = {}) {
      effects.set(k, { duration, amplifier: o.amplifier ?? 0 });
    },
    extinguishFire() {},
    getGameMode: () => "Survival",
    setGameMode() {},
    hasTag: () => false,
    addTag() {},
    removeTag() {},
    runCommand: () => ({ successCount: 1 }),
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    playSound() {},
    camera: { fade() {}, clear() {}, setCamera() {} },
    onScreenDisplay: { setActionBar() {}, setTitle() {}, updateSubtitle() {} },
    inputPermissions: { isPermissionCategoryEnabled: (c) => perms.get(c) ?? true, setPermissionCategory: (c, on) => perms.set(c, on) },
    teleport() {},
    tryTeleport: () => true,
    getRotation: () => ({ x: 0, y: 0 }),
    getViewDirection: () => ({ x: 1, y: 0, z: 0 }),
    getHeadLocation: () => ({ x: p.location.x, y: p.location.y + 1.6, z: p.location.z }),
    getEntitiesFromViewDirection: () => players.filter((q) => q !== p).map((entity) => ({ entity })),
    applyDamage(n) {
      p.hurt.push(n);
      health.hp -= n;
      return true;
    },
    applyKnockback() {},
    getDynamicProperty: () => undefined,
    setDynamicProperty() {},
  });
  const s = session(p);
  s.mode = "ffa";
  s.arenaId = arenaId;
  s.kitId = kitId;
  s.protectedUntil = 0;
  KA.applyKit(p, kitId, { mode: "ffa" });
  return p;
}
function run(ticks) {
  for (let i = 0; i < ticks; i++) {
    tick++;
    const due = queue.filter((q) => q.at <= tick);
    queue = queue.filter((q) => q.at > tick);
    for (const q of due) q.f();
    if (tick % 2 === 0) loop();
  }
}
const inv = (p) => p.items.map((it) => (it ? `${it.typeId}x${it.amount}:${it.nameTag ?? ""}` : "")).join(",") + `|${["Head", "Chest", "Legs", "Feet", "Offhand"].map((s) => p.equip[s]?.typeId).join(",")}`;
const use = (p, label) => {
  const item = p.items.find((it) => it?.nameTag === label);
  assert.ok(item, `has ${label}`);
  const ev = { itemStack: item, source: p, cancel: false };
  for (const h of handlers["before.itemUse"] ?? []) h(ev);
  return ev;
};
const hit = (victim, attacker) => {
  const ev = { hurtEntity: victim, damageSource: { cause: "entityAttack", damagingEntity: attacker }, damage: 4, cancel: false };
  for (const h of handlers["before.entityHurt"] ?? []) h(ev);
  return ev.cancel;
};
const label = (part) => (it) => it?.nameTag?.includes(part);
/** Start a Cosmic event and run it to the power phase. */
function transform(arena) {
  if (EV.eventStatus().state === "running") EV.stopEvent(); // a failed test never cascades
  assert.equal(EV.forceEvent("cosmic", arena.id), undefined);
  run(CONFIG.events.warningSeconds * 20 + 4);
  assert.equal(EV.eventStatus().kind, "cosmic");
  run(C.cutsceneTicks + 4);
}

test("simulated: 30 hearts + netherite while transformed; at the end the own kit is back with the same health fraction", () => {
  const arena = FFA_ARENAS[0];
  arena.ready = true;
  const g = fakePlayer("Garou", arena.id, "sword");
  const a = fakePlayer("Ava", arena.id, "axe");
  players = [g, a];
  g.items[1] = undefined; // a used-up slot: exactly THIS inventory must come back
  const before = inv(g);
  transform(arena);
  assert.equal(g.equip.Chest?.typeId, "minecraft:netherite_chestplate");
  for (const s of ["Head", "Chest", "Legs", "Feet"]) assert.match(g.equip[s]?.typeId ?? "", /^minecraft:netherite_/, `${s}: netherite`);
  assert.ok(!Object.values(g.equip).some((it) => it?.typeId?.includes("leather")), "no leather");
  assert.equal(g.health.effectiveMax, 60, "30 hearts");
  assert.equal(g.health.currentValue, 60, "filled up");
  assert.equal(g.effects.get("health_boost")?.amplifier, 9);
  assert.ok(!g.effects.has("resistance"), "no Resistance II on top any more");
  assert.ok(g.effects.has("speed"));
  for (const part of ["MASS SINK", "ORBITAL SWORD", "GOD COUNTER", "SUPERNOVA"]) assert.ok(g.items.some(label(part)), part);
  assert.equal(store.get(FROZEN), undefined, "control is back after the cutscene");

  // Not invincible: hits land outside the God Counter window.
  assert.equal(hit(g, a), false, "a normal hit is not cancelled");
  g.health.hp = 30; // took 15 hearts
  run(C.seconds * 20 + 10);
  assert.notEqual(EV.eventStatus().state, "running", "ended after the 20 s");
  assert.equal(g.health.effectiveMax, 20, "back to 10 hearts");
  assert.equal(g.health.currentValue, 10, "half the bar -> half the bar (no free full heal)");
  assert.ok(!g.effects.has("health_boost") && !g.effects.has("speed"));
  assert.equal(inv(g), before, "the exact own inventory is back");
});

test("simulated: God Counter = 3 s window, cooldown counted from its end; Mass Sink cooldown; spawn-protected players untouched", () => {
  const arena = FFA_ARENAS[0];
  const g = fakePlayer("Saitama", arena.id, "sword");
  const a = fakePlayer("Bo", arena.id, "axe");
  players = [g, a];
  transform(arena);
  assert.equal(use(g, "§b§lGOD COUNTER").cancel, true, "the vanilla use is cancelled");
  assert.equal(hit(g, a), true, "inside the window: attack cancelled, attacker flung");
  assert.ok(a.msgs.some((m) => m.includes("GOD COUNTER")));
  run(C.counter.windowTicks + 2);
  assert.equal(hit(g, a), false, "window closed: hits land again");
  run(C.counter.cooldownTicks - 22); // the cooldown counted from the USE would be over now
  use(g, "§b§lGOD COUNTER");
  assert.equal(hit(g, a), false, "still on cooldown (counted from the window end) - using it did nothing");
  run(22);
  use(g, "§b§lGOD COUNTER");
  assert.equal(hit(g, a), true, "ready exactly window + cooldown after the first use");

  // Mass Sink: one throw per cooldown; the blast skips a spawn-protected player.
  const thrown = entities.size;
  use(g, "§5§lMASS SINK");
  use(g, "§5§lMASS SINK");
  assert.equal(entities.size, thrown + 1, "the second use is still recharging");
  session(a).protectedUntil = tick + 100;
  a.location = { x: 2, y: 70, z: 0 };
  const orb = [...entities.values()].at(-1);
  for (const h of handlers["after.projectileHitBlock"] ?? []) h({ projectile: orb, source: g, location: { x: 2, y: 70.9, z: 0 } });
  assert.deepEqual(a.hurt, [], "spawn protection holds against the Mass Sink");
  session(a).protectedUntil = 0;
  run(C.massSink.cooldownTicks + 2);
  use(g, "§5§lMASS SINK");
  const orb2 = [...entities.values()].at(-1);
  for (const h of handlers["after.projectileHitBlock"] ?? []) h({ projectile: orb2, source: g, location: { x: 2, y: 70.9, z: 0 } });
  assert.deepEqual(a.hurt, [C.massSink.damage], "unprotected: hit once");
  EV.stopEvent();
});

test("simulated: Orbital Sword falls visibly, can be dodged, ignores protected players, stays a sword", () => {
  const arena = FFA_ARENAS[0];
  const g = fakePlayer("Blast", arena.id, "sword");
  const a = fakePlayer("Cy", arena.id, "axe");
  players = [g, a];
  transform(arena);
  session(a).protectedUntil = tick + 200;
  use(g, "§d§lORBITAL SWORD");
  assert.ok(g.items.some(label("ORBITAL SWORD")), "no valid target: not consumed");
  session(a).protectedUntil = 0;
  use(g, "§d§lORBITAL SWORD");
  assert.ok(a.msgs.some((m) => m.includes("LOOK UP")), "the target is warned");
  assert.ok(!g.items.some(label("ORBITAL SWORD")), "one strike only");
  const blade = g.items.find(label("STARFALL BLADE"));
  assert.equal(blade?.typeId, "minecraft:netherite_sword", "still has a sword to fight with");
  run(2);
  assert.deepEqual(a.hurt, [], "not instant: the blade is still falling");
  a.location = { x: 6, y: 70, z: 0 };
  run(C.orbital.fallTicks + 2);
  assert.deepEqual(a.hurt, [], "dodged by moving away");
  assert.ok(g.msgs.some((m) => m.includes("missed")));
  EV.stopEvent();

  // A fresh event: everything reset (Orbital ready again) - and a hit that is NOT dodged.
  const g2 = fakePlayer("Blast", arena.id, "sword");
  a.location = { x: 0, y: 70, z: 0 };
  players = [g2, a];
  transform(arena);
  use(g2, "§d§lORBITAL SWORD");
  run(C.orbital.fallTicks + 2);
  assert.deepEqual(a.hurt, [C.orbital.damage], "6 hearts");
  EV.stopEvent();
});

test("simulated: a kit switch mid-transformation ends it BEFORE the new kit; the old kit never overwrites the new one", () => {
  const arena = FFA_ARENAS[0];
  const g = fakePlayer("Genos", arena.id, "sword");
  const a = fakePlayer("Dee", arena.id, "axe");
  players = [g, a];
  transform(arena);
  assert.equal(g.health.effectiveMax, 60);
  KA.applyKit(g, "axe", { mode: "ffa" }); // what joinFfa / a kit switch does
  const fresh = inv(g);
  assert.notEqual(EV.eventStatus().state, "running", "the event ended (the Cosmic player is gone)");
  assert.equal(g.health.effectiveMax, 20, "no 30 hearts leaking into the new kit");
  assert.ok(!g.items.some((it) => it?.nameTag?.includes("§5") || it?.nameTag?.includes("GOD COUNTER")), "no Cosmic items");
  assert.match(fresh, /axe/);
  run(C.seconds * 20 + 20);
  assert.equal(inv(g), fresh, "the old snapshot is never restored over the new kit");
});

test("simulated: death mid-transformation and mid-cutscene: input released, hearts gone, event over; next time all abilities are fresh", () => {
  const arena = FFA_ARENAS[0];
  const g = fakePlayer("Tatsu", arena.id, "sword");
  const a = fakePlayer("Eli", arena.id, "axe");
  players = [g, a];
  // Dies during the cutscene (e.g. /kill): never stays frozen.
  EV.forceEvent("cosmic", arena.id);
  run(CONFIG.events.warningSeconds * 20 + 4);
  assert.equal(store.get(FROZEN), g.id, "frozen for the cutscene");
  fireArenaExit({ playerId: g.id, playerName: g.name, arenaId: arena.id, kitId: "sword", reason: "death" });
  assert.equal(store.get(FROZEN), undefined, "unfrozen at once");
  assert.notEqual(EV.eventStatus().state, "running");

  // Dies while transformed.
  const g2 = fakePlayer("Tatsu", arena.id, "sword");
  players = [g2, a];
  transform(arena);
  use(g2, "§5§lMASS SINK"); // cooldown running
  use(g2, "§d§lORBITAL SWORD"); // used
  run(C.orbital.fallTicks + 2);
  fireArenaExit({ playerId: g2.id, playerName: g2.name, arenaId: arena.id, kitId: "sword", reason: "death" });
  session(g2).mode = "lobby";
  session(g2).arenaId = undefined;
  assert.notEqual(EV.eventStatus().state, "running");
  assert.ok(!g2.effects.has("health_boost"), "no hearts carried into the respawn");
  assert.ok(!g2.items.some(label("§5") ), "no Cosmic items");
  // Respawned, back in the arena, transformed again: no stale cooldowns.
  const g3 = fakePlayer("Tatsu", arena.id, "sword");
  players = [g3, a];
  transform(arena);
  const before = entities.size;
  use(g3, "§5§lMASS SINK");
  assert.equal(entities.size, before + 1, "Mass Sink ready (no old cooldown)");
  assert.ok(g3.items.some(label("ORBITAL SWORD")), "Orbital Sword back");
  assert.equal(g3.health.effectiveMax, 60);
  EV.stopEvent();
  assert.equal(g3.health.effectiveMax, 20, "an admin stop resets the hearts too");
});
