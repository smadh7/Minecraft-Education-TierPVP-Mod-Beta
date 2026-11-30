// V2.8 P1: Netherite rebalance + OG NETHERITE event. The NethOP kit is nerfed;
// the original V2.7.1 loadout survives only as the event-only loan kit
// "nethop_og" (never listed, rated, edited or stored). The event runs through
// the REAL events.js / ffa.js / kitapply.js against a SIMULATED engine (fake
// players, a Map as world storage) - not an in-game test.
import { test } from "node:test";
import assert from "node:assert/strict";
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
system.runInterval = (f, n) => (loops.push({ f, n }), loops.length);
system.runTimeout = () => 0;
system.run = (f) => (f(), 0);
let tick = 1000;
Object.defineProperty(system, "currentTick", { get: () => tick, configurable: true });
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, getBlock: () => undefined, playSound() {} });
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined;
/** @type {any} */ (ItemStack.prototype).clone = function () {
  return Object.assign(Object.create(ItemStack.prototype), this);
};

const K = await import("../packs/TierPVP_BP/scripts/kits.js");
const L = await import("../packs/TierPVP_BP/scripts/eventlogic.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const { session, fightKitId } = await import("../packs/TierPVP_BP/scripts/state.js");
const { FFA_ARENAS } = await import("../packs/TierPVP_BP/scripts/arenas.js");
const KA = await import("../packs/TierPVP_BP/scripts/kitapply.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const EV = await import("../packs/TierPVP_BP/scripts/events.js");
const { onFfaDeath } = await import("../packs/TierPVP_BP/scripts/ffa.js");
const loop = loops.find((l) => String(l.f).includes("maxEventSeconds"))?.f;
assert.ok(loop, "found the event loop");

/** NethOP exactly as shipped in V2.1 - V2.7.1 (the OG NETHERITE reference). */
const V271_NETHOP = {
  sword: { sharpness: 5, fire_aspect: 2, unbreaking: 3 },
  pearls: 16,
  gapples: 32,
  xp: 32,
  totems: 4, // 3 in the inventory + the offhand
  strength: { id: 33, n: 2 }, // Strength II splash x2
  healing: 23,
  armor: "netherite",
};
const POT = (k) => (k.items ?? []).filter((i) => i.data !== undefined);
const count = (k, id) => k.items.filter((i) => i.id === `minecraft:${id}`).reduce((n, i) => n + i.count, 0);
function summary(k) {
  return {
    sword: k.items.find((i) => i.id === "minecraft:netherite_sword")?.ench,
    pearls: count(k, "ender_pearl"),
    gapples: count(k, "golden_apple"),
    xp: count(k, "experience_bottle"),
    totems: count(k, "totem_of_undying") + (k.offhand?.id === "minecraft:totem_of_undying" ? 1 : 0),
    strength: { id: POT(k).find((i) => i.data === 33 || i.data === 32)?.data, n: POT(k).filter((i) => i.data === 33 || i.data === 32).length },
    healing: POT(k).filter((i) => i.data === K.POTION.HEALING_II).length,
    armor: k.armor.chest.id.split(":")[1].split("_")[0],
  };
}

test("OG NETHERITE kit = NethOP exactly as in V2.7.1; event-only (not listed / rated / validated as a normal kit)", () => {
  assert.deepEqual(summary(K.NETHOP_OG), V271_NETHOP);
  assert.equal(K.NETHOP_OG.id, "nethop_og");
  assert.equal(K.NETHOP_OG.name, "OG NETHERITE");
  for (const a of Object.values(K.NETHOP_OG.armor)) assert.equal(a.ench, undefined, "plain netherite (V2.1 rule)");
  assert.ok(!K.KIT_IDS.includes("nethop_og"), "not in the kit menus / ratings / leaderboards");
  assert.equal(K.KIT_IDS.length, 28, "26 normal kits (V2.8 adds Cart PvP) + Trapper + Animal");
  assert.equal(K.getKit("nethop_og"), undefined, "admin set-Elo, imports and duel queues reject the id");
  assert.equal(K.fightKit("nethop_og"), K.NETHOP_OG, "only kit application resolves it");
  assert.equal(K.fightKit("nethop"), K.getKit("nethop"));
});

test("NethOP is nerfed: weaker sword, Strength I, fewer totems / gapples / healing / pearls; still plain netherite", () => {
  const n = summary(K.getKit("nethop"));
  assert.deepEqual(n.sword, { sharpness: 4, fire_aspect: 1, unbreaking: 3 });
  assert.equal(n.strength.id, K.POTION.STRENGTH_LONG, "Strength I instead of Strength II");
  assert.equal(n.totems, 2);
  assert.equal(n.gapples, 12);
  assert.equal(n.healing, 14);
  assert.equal(n.pearls, 8);
  assert.equal(n.armor, "netherite");
  for (const a of Object.values(K.getKit("nethop").armor)) assert.equal(a.ench, undefined);
  for (const key of ["totems", "gapples", "healing", "pearls"]) assert.ok(n[key] < V271_NETHOP[key], key);
  assert.ok(n.sword.sharpness < V271_NETHOP.sword.sharpness && n.sword.fire_aspect < V271_NETHOP.sword.fire_aspect);
  // Kit id unchanged: stored NethOP ratings / layouts keep working.
  assert.ok(K.KIT_IDS.includes("nethop"));
  // Half the inventory still filled with items the kit uses (V2.1 rule).
  assert.ok(new Set(K.getKit("nethop").items.map((i) => i.slot)).size >= 18);
});

test("event registry: OG NETHERITE is a normal scheduled event, 60 s, every kill unrated", () => {
  assert.ok(L.EVENT_KINDS.includes("og_netherite"));
  assert.equal(L.EVENT_NAMES.og_netherite, "OG NETHERITE");
  assert.ok(CONFIG.events.weights.og_netherite > 0);
  assert.equal(CONFIG.events.og_netherite.seconds, 60);
  const r = L.resolveKill({ kind: "og_netherite", deathFlags: {} }, "v", "k", CONFIG.events);
  assert.equal(r.unrated, true);
  assert.equal(L.resolveKill({ kind: "og_netherite", deathFlags: {} }, "v", undefined, CONFIG.events).unrated, true);
});

// ---- simulated run -------------------------------------------------------------
function fakePlayer(id, arenaId, kitId) {
  const items = new Array(36).fill(undefined);
  const equip = {};
  const container = { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), clearAll: () => items.fill(undefined), addItem: (it) => (items[items.indexOf(undefined)] = it) };
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id,
    name: id,
    nameTag: id,
    isValid: true,
    location: { x: 0, y: 70, z: 0 },
    selectedSlotIndex: 0,
    items,
    equip,
    cmds: [],
    msgs: [],
    getComponent: (c) =>
      c === "minecraft:inventory" ? { container } : c === "minecraft:equippable" ? { setEquipment: (s, it) => (equip[s] = it), getEquipment: (s) => equip[s] } : c === "minecraft:health" ? { resetToMaxValue() {}, setCurrentValue() {}, currentValue: 20, effectiveMax: 20 } : undefined,
    getEffects: () => [],
    removeEffect() {},
    addEffect() {},
    extinguishFire() {},
    getGameMode: () => "Survival",
    setGameMode() {},
    hasTag: () => false,
    addTag() {},
    removeTag() {},
    runCommand: (c) => (p.cmds.push(c), { successCount: 1 }),
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    playSound() {},
    camera: { fade() {}, clear() {} },
    onScreenDisplay: { setActionBar() {}, setTitle() {}, updateSubtitle() {} },
    teleport() {},
    getDynamicProperty: () => undefined,
    setDynamicProperty() {},
  });
  const s = session(p);
  s.mode = "ffa";
  s.arenaId = arenaId;
  s.kitId = kitId;
  KA.applyKit(p, kitId, { mode: "ffa" });
  p.cmds.length = 0;
  return p;
}
const inv = (p) => p.items.map((it) => (it ? `${it.typeId}x${it.amount}` : "")).join(",") + `|off=${p.equip.Offhand?.typeId}|chest=${p.equip.Chest?.typeId}`;
const healingGiven = (p) => p.cmds.filter((c) => c.startsWith("replaceitem") && c.endsWith(` ${K.POTION.HEALING_II}`)).length;
function run(ticks) {
  for (let i = 0; i < ticks; i += 2) {
    tick += 2;
    loop();
  }
}
function profile(p, elo) {
  const pr = data.profileOf(p);
  pr.elo = elo;
  pr.peak = elo;
  pr.placed = true;
  pr.kills = 20;
  data.save(pr);
  return pr;
}

test("simulated: everyone gets the OG kit, kills give no Elo, late joiners too, own kits come back after 60 s", () => {
  const arena = FFA_ARENAS[0];
  arena.ready = true;
  const a = fakePlayer("Ava", arena.id, "nethop");
  const b = fakePlayer("Ben", arena.id, "sword");
  const elsewhere = fakePlayer("Cy", FFA_ARENAS[1].id, "nethop");
  players = [a, b, elsewhere];
  profile(a, 1500);
  profile(b, 1300);
  // Ava already threw 5 of her 8 pearls and ate 10 gapples: she must get THAT back, not a fresh kit.
  a.items[1].amount = 3;
  a.items[2].amount = 2;
  const before = { a: inv(a), b: inv(b), c: inv(elsewhere) };
  assert.match(before.a, /ender_pearlx3,minecraft:golden_applex2/);
  assert.equal(EV.forceEvent("og_netherite", arena.id), undefined);
  run(CONFIG.events.warningSeconds * 20 + 4);
  assert.equal(EV.eventStatus().state, "running");
  assert.equal(EV.eventStatus().kind, "og_netherite");
  for (const p of [a, b]) {
    assert.equal(session(p).eventKitId, "nethop_og", `${p.name} has the loan kit`);
    assert.equal(fightKitId(session(p)), "nethop_og");
    assert.equal(healingGiven(p), 23, `${p.name}: the original 23 Healing II`);
    assert.equal(p.items.filter((it) => it?.typeId === "minecraft:totem_of_undying").length, 3);
    assert.equal(p.equip.Offhand?.typeId, "minecraft:totem_of_undying");
    p.cmds.length = 0;
  }
  assert.equal(session(a).kitId, "nethop", "the rated kit id is untouched");
  assert.equal(session(b).kitId, "sword");
  assert.equal(session(elsewhere).eventKitId, undefined, "other arenas are not part of the event");
  assert.equal(inv(elsewhere), before.c);

  // A kill: unrated for both, the killer is refilled with the OG kit.
  const eloA = data.profileOf(a).elo;
  const eloB = data.profileOf(b).elo;
  const statsB = JSON.stringify({ d: data.profileOf(b).deaths, k: data.profileOf(b).kits, s: data.profileOf(b).streak });
  const killsA = data.profileOf(a).kills;
  onFfaDeath(b, a);
  assert.equal(JSON.stringify({ d: data.profileOf(b).deaths, k: data.profileOf(b).kits, s: data.profileOf(b).streak }), statsB, "V2.8: victim's deaths / per-kit stats untouched");
  assert.equal(data.profileOf(a).kills, killsA, "killer's kills untouched");
  assert.equal(data.profileOf(a).elo, eloA, "killer: no Elo");
  assert.equal(data.profileOf(b).elo, eloB, "victim: no Elo");
  assert.equal(healingGiven(a), 23, "kill refill = OG kit");
  assert.equal(data.profileOf(a).kits?.nethop_og, undefined, "no per-kit rating for the loan kit");
  assert.equal(data.profileOf(b).kits?.nethop_og, undefined);

  // A late joiner gets the OG kit within a second.
  const d = fakePlayer("Dee", arena.id, "axe");
  const beforeD = inv(d);
  players.push(d);
  run(22);
  assert.equal(session(d).eventKitId, "nethop_og", "late joiner equipped");

  // b leaves the arena mid-event (death -> lobby): nothing is handed back later.
  session(b).mode = "lobby";
  session(b).arenaId = undefined;
  session(b).eventKitId = undefined;
  const bLobby = inv(b);

  run(CONFIG.events.og_netherite.seconds * 20 + 10);
  assert.notEqual(EV.eventStatus().state, "running", "ended after 60 s");
  assert.equal(session(a).eventKitId, undefined);
  assert.equal(session(d).eventKitId, undefined);
  assert.equal(inv(a), before.a, "Ava: her own (nerfed) NethOP inventory is back exactly");
  assert.equal(inv(d), beforeD, "Dee: own Axe kit back");
  assert.equal(inv(b), bLobby, "Ben (left): untouched");
  assert.ok(![...store.keys()].some((k) => String(store.get(k)).includes("nethop_og")), "the loan kit id is never stored");
  // V2.8: the event's own tally is stored (separately from profiles) and shown at the end.
  const og = EV.readEventStats().og_netherite;
  assert.equal(og.Ava.k, 1);
  assert.equal(og.Ben.d, 1);
  assert.match(EV.ogStatsLine("Ava"), /OG NETHERITE §f1 §7kills/);
  assert.ok(a.msgs.some((m) => /OG NETHERITE results/.test(m) && /event only/.test(m)));
});

test("simulated V2.8: a death + return during the event still gets the ORIGINAL inventory back; combat logs are unrated", async () => {
  const { handleLogout } = await import("../packs/TierPVP_BP/scripts/logout.js");
  const arena = FFA_ARENAS[0];
  const a = fakePlayer("Gus", arena.id, "nethop");
  const b = fakePlayer("Hal", arena.id, "nethop");
  players = [a, b];
  profile(a, 1450);
  profile(b, 1450);
  a.items[1].amount = 2; // consumed some pearls before the event
  const before = inv(a);
  EV.forceEvent("og_netherite", arena.id);
  run(CONFIG.events.warningSeconds * 20 + 4);
  assert.equal(session(a).eventKitId, "nethop_og");
  // Gus dies (lobby), then rejoins the same arena with the same kit: a FRESH kit first...
  onFfaDeath(a, b);
  session(a).mode = "lobby";
  session(a).arenaId = undefined;
  session(a).eventKitId = undefined;
  a.items.fill(undefined);
  session(a).mode = "ffa";
  session(a).arenaId = arena.id;
  KA.applyKit(a, "nethop", { mode: "ffa" });
  run(22);
  assert.equal(session(a).eventKitId, "nethop_og", "back in: OG kit again");
  // ...a combat log in the event arena: no Elo, no stats, no loot.
  const eloB = data.profileOf(b).elo;
  const deathsB = data.profileOf(b).deaths;
  session(b).lastAttacker = { id: a.id, name: a.name, tick };
  assert.equal(EV.eventStatus().kind, "og_netherite");
  const sB = { ...session(b) };
  for (const f of handlers["before.playerLeave"] ?? []) f({ player: b });
  assert.equal(handleLogout(b.id, b.name, sB), true, "handled (as an unrated event leave)");
  assert.equal(data.profileOf(b).elo, eloB);
  assert.equal(data.profileOf(b).deaths, deathsB);
  assert.equal(data.profileOf(a).elo, 1450, "no combat-log Elo for Gus either");
  run(CONFIG.events.og_netherite.seconds * 20 + 10);
  assert.equal(inv(a), before, "the inventory from BEFORE the event (2 pearls), not the fresh one");
});

test("simulated: an admin stop restores kits too; a kill refill after the event uses the player's own kit", () => {
  const arena = FFA_ARENAS[0];
  const a = fakePlayer("Eve", arena.id, "nethop");
  const b = fakePlayer("Fin", arena.id, "nethop");
  players = [a, b];
  profile(a, 1400);
  profile(b, 1400);
  a.items[1].amount = 1;
  const before = inv(a);
  EV.forceEvent("og_netherite", arena.id);
  run(CONFIG.events.warningSeconds * 20 + 4);
  assert.equal(session(a).eventKitId, "nethop_og");
  assert.equal(EV.stopEvent(), true);
  assert.equal(session(a).eventKitId, undefined);
  assert.equal(inv(a), before);
  a.cmds.length = 0;
  const elo = data.profileOf(a).elo;
  onFfaDeath(b, a);
  assert.ok(data.profileOf(a).elo > elo, "rated again once the event is over");
  assert.equal(healingGiven(a), 14, "refill = the nerfed NethOP");
});
