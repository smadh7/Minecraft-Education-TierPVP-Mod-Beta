// V2.8 kits: Main Kits / Extra Kits menu and the CART PVP kit (contents,
// blast credit, cart cleanup). Real ui.js / blastcredit.js / cartpvp.js
// against a SIMULATED engine. Whether TNT minecarts are reported as the
// damaging entity, and how carts behave on rails, are in-game checks.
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
world.sendMessage = () => {};
system.runInterval = () => 0;
system.runTimeout = () => 0;
let players = [];
world.getAllPlayers = () => players;
let ents = [];
world.getDimension = () => ({ getEntities: (q) => ents.filter((e) => !q?.type || e.typeId === q.type), spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, playSound() {} });

const K = await import("../packs/TierPVP_BP/scripts/kits.js");
const UI = await import("../packs/TierPVP_BP/scripts/ui.js");
const B = await import("../packs/TierPVP_BP/scripts/blastcredit.js");
const CP = await import("../packs/TierPVP_BP/scripts/cartpvp.js");
const A = await import("../packs/TierPVP_BP/scripts/arenas.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");

function fakePlayer(name) {
  const p = Object.create(Player.prototype);
  Object.assign(p, { id: `id-${name}`, name, nameTag: name, isValid: true, location: { x: 0, y: 151, z: 11 }, getComponent: () => undefined, sendMessage() {}, playSound() {} });
  return p;
}

test("kit menu groups: MAIN = the 8 MCTiers gamemodes, EXTRA = everything else; ids unchanged", () => {
  const main = K.ALL_KITS.filter((k) => K.kitGroup(k) === "main").map((k) => k.id);
  assert.deepEqual(main, ["sword", "axe", "uhc", "pot", "nethop", "smp", "crystal", "mace"]);
  const extra = K.ALL_KITS.filter((k) => K.kitGroup(k) === "extra").map((k) => k.id);
  assert.equal(main.length + extra.length, K.ALL_KITS.length);
  for (const id of ["cart", "trapper", "animal", "assassin", "nodebuff", "sumo"]) assert.ok(extra.includes(id), id);
  assert.ok(!K.KIT_IDS.includes(K.OG_NETHERITE_KIT_ID), "event loan kit still unlisted");
  assert.deepEqual(K.V28_KIT_IDS, ["cart"]);
});

test("kit picker: group choice first, Back returns to it, then the kit; one-group lists skip the step", async () => {
  const p = fakePlayer("Picker");
  players = [p];
  globalThis.__forms = [];
  // Extra Kits -> Back -> Main Kits -> Sword (index 0)
  const extraN = K.ALL_KITS.filter((k) => K.kitGroup(k) === "extra" && K.kitPage(k) === "normal").length + 2; // + Animal + Trapper pages
  globalThis.__formAnswers = [1, extraN, 0, 0];
  const id = await UI.pickKit(p, "test", K.ALL_KITS);
  assert.equal(id, "sword");
  const f = globalThis.__forms;
  assert.match(f[0].buttons[0], /Main Kits/);
  assert.match(f[0].buttons[1], /Extra Kits/);
  assert.ok(f[1].buttons.some((b) => /Cart PvP §2NEW/.test(b)), "Cart PvP listed in Extra, marked NEW");
  assert.match(f[1].buttons.at(-1), /Back/);
  assert.ok(f[2].buttons.every((b) => !/Cart PvP/.test(b)), "Main Kits has only the tier gamemodes");
  // a list with only main kits: straight to the kits
  globalThis.__forms = [];
  globalThis.__formAnswers = [1];
  assert.equal(await UI.pickKit(p, "test", K.KITS.filter((k) => k.category === "tier")), "axe");
  assert.equal(globalThis.__forms.length, 1);
  assert.ok(!/Back/.test(globalThis.__forms[0].buttons.at(-1)));
  // V2.8 kits show their detail page (how to cart) before being picked
  const cartIdx = K.ALL_KITS.filter((k) => K.kitGroup(k) === "extra" && K.kitPage(k) === "normal").findIndex((k) => k.id === "cart");
  globalThis.__forms = [];
  globalThis.__formAnswers = [1, cartIdx, 0];
  assert.equal(await UI.pickKit(p, "test", K.ALL_KITS), "cart");
  assert.match(globalThis.__forms[2]._body, /How to cart/);
  globalThis.__formAnswers = [];
});

test("CART PVP kit: TNT minecarts, rails, activator rails + torches, Flame bow; build kit; FFA-safe", () => {
  const k = K.getKit("cart");
  assert.equal(k.name, "Cart PvP");
  assert.equal(k.since, "2.8.0");
  const count = (id) => k.items.filter((i) => i.id === `minecraft:${id}`).reduce((n, i) => n + i.count, 0);
  assert.equal(count("tnt_minecart"), 16);
  assert.ok(count("rail") >= 64 && count("activator_rail") >= 8 && count("redstone_torch") >= 8);
  assert.equal(k.items.find((i) => i.id === "minecraft:bow").ench.flame, 1);
  assert.ok(!k.items.find((i) => i.id === "minecraft:bow").ench.power, "no Power: the V2.8 x2.5 bow multiplier already applies");
  assert.ok(count("wind_charge") > 0);
  assert.ok(k.rules.build && k.rules.ffa && k.rules.cart);
  assert.equal(k.armor.chest.ench.blast_protection, 3);
  assert.ok(K.FFA_KITS.includes(k));
  // practice / duels / ranked queue list it (picker lists are ALL_KITS based)
  assert.match(src("ui.js"), /pickKit\(player, "§lRanked Queue", \[\.\.\.KITS, \.\.\.SPECIAL_KITS\]/);
});

test("CART PVP blast credit: lighter (arrow shooter / hitter) beats placer; cart placement adopted", () => {
  const L = B.createLedger();
  B.notePlacement(L, "placer", { x: 10.5, y: 64.3, z: 3.5 }, 100);
  assert.equal(B.adoptCrystal(L, "cart1", { x: 10.5, y: 64.35, z: 3.5 }, 102), "placer");
  assert.equal(B.crystalCredit(L, "cart1"), "placer");
  B.noteCrystalHit(L, "cart1", "archer", 140);
  assert.equal(B.crystalCredit(L, "cart1"), "archer");
  const s = src("blastcredit.js");
  assert.match(s, /item === TNT_CART && RAILS\.has\(blockId\)/, "a cart dropped on a rail is a placement");
  assert.match(s, /BLAST_ENTITIES\.has\(typeId\) \? crystalCredit/, "blast from the cart entity is credited");
  assert.match(s, /projectile"\)\?\.owner/, "a Flame arrow credits its shooter");
  assert.match(src("combat.js"), /victim\.typeId === "minecraft:tnt_minecart"/);
});

test("CART PVP cleanup: lobby carts at once, arena carts after the TTL or when nobody is near; rebuild clears", () => {
  const o = { ttl: 1200, nearby: 24 };
  const carts = [
    { id: "lobby", loc: { x: 0, y: 0, z: 0 }, born: 0, zone: "lobby" },
    { id: "old", loc: { x: 0, y: 0, z: 0 }, born: 0, zone: "arena", arenaId: "ffa_a" },
    { id: "alone", loc: { x: 100, y: 0, z: 0 }, born: 1000, zone: "arena", arenaId: "ffa_a" },
    { id: "used", loc: { x: 5, y: 0, z: 5 }, born: 1000, zone: "arena", arenaId: "ffa_a" },
    { id: "other_arena", loc: { x: 5, y: 0, z: 5 }, born: 1000, zone: "arena", arenaId: "duel_1" },
    { id: "admin_build", loc: { x: 5, y: 0, z: 5 }, born: 0, zone: "none" },
  ];
  const gone = CP.cartsToRemove(carts, [{ loc: { x: 0, y: 0, z: 0 }, arenaId: "ffa_a" }], 1300, o);
  assert.deepEqual(gone.sort(), ["alone", "lobby", "old", "other_arena"]);
  assert.equal(CONFIG.kits.cartTtlTicks, 1200);
  // engine sweep: an FFA cart with nobody around is removed
  const arena = A.FFA_ARENAS[0];
  let removed = 0;
  ents = [{ id: "c1", typeId: "minecraft:tnt_minecart", location: { ...arena.center }, remove: () => removed++ }];
  players = [];
  assert.equal(CP.sweepCarts(), 1);
  assert.equal(removed, 1);
  ents = [];
  assert.match(src("cartpvp.js"), /onArenaRebuild\(/);
  assert.match(src("main.js"), /import "\.\/cartpvp\.js"/);
});
