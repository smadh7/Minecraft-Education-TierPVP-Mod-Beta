// V2.12 ADMIN DEATH NOTE (tierpvp:deathnote): pure rules + the real
// deathnote.js against a SIMULATED engine (fake players, scripted forms,
// collected timeouts). Not an in-game test.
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
const intervals = [];
system.runInterval = (f, n) => (intervals.push({ f, n }), intervals.length);
let timeouts = [];
system.runTimeout = (f, n) => (timeouts.push({ f, n }), timeouts.length);
system.run = (f) => (f(), 0);
let players = [];
world.getAllPlayers = () => players;
world.getDimension = () => ({ getEntities: () => [], spawnParticle() {}, runCommand: () => ({ successCount: 1 }), getPlayers: () => players, playSound() {} });
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined;

const D = await import("../packs/TierPVP_BP/scripts/deathnotelogic.js");
const DN = await import("../packs/TierPVP_BP/scripts/deathnote.js");
const IL = await import("../packs/TierPVP_BP/scripts/inputlock.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const itemUse = handlers["after.itemUse"].find((f) => String(f).includes("DN_ITEM"));
assert.ok(itemUse, "found the Death Note itemUse handler");
const invChange = handlers["after.playerInventoryItemChange"].find((f) => String(f).includes("confiscate"));
assert.ok(invChange, "found the inventory-change guard");
assert.ok(!intervals.some((i) => String(i.f).includes("confiscate")), "no polling sweep (perf budget)");

function fakePlayer(name, mode = "ffa") {
  const items = new Array(36).fill(undefined);
  const p = Object.create(Player.prototype);
  Object.assign(p, {
    id: `id-${name}`,
    name,
    nameTag: name,
    isValid: true,
    typeId: "minecraft:player",
    location: { x: 0, y: 100, z: 0 },
    dimension: world.getDimension("overworld"),
    items,
    msgs: [],
    hits: [],
    hp: 20,
    playerPermissionLevel: 0,
    getComponent: (c) => (c === "minecraft:inventory" ? { container: { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), addItem: (it) => ((items[items.indexOf(undefined)] = it), undefined) } } : c === "minecraft:health" ? { currentValue: p.hp, effectiveMax: 20 } : c === "minecraft:equippable" ? { getEquipment: () => undefined, setEquipment() {} } : undefined),
    sendMessage(t) {
      this.msgs.push(String(t));
    },
    applyDamage(amount, opts) {
      this.hits.push({ amount, ...opts });
      return true;
    },
    applyKnockback() {},
    getViewDirection: () => ({ x: 0, y: 0, z: 1 }),
    playSound() {},
    camera: { fade() {}, clear() {} },
    onScreenDisplay: { setTitle() {}, setActionBar() {}, updateSubtitle() {} },
    inputPermissions: { setPermissionCategory() {}, isPermissionCategoryEnabled: () => true },
    hasTag: () => false,
    getDynamicProperty: () => undefined,
    setDynamicProperty() {},
  });
  session(p).mode = mode;
  return p;
}
const note = () => ({ typeId: D.DN_ITEM, amount: 1 });
const admin = fakePlayer("MADHUP", "lobby");
const dev = fakePlayer("DevDan");
const v1 = fakePlayer("Victim1");
const v2 = fakePlayer("Victim2");
const lob = fakePlayer("InLobby", "lobby");
const duel = fakePlayer("Dueller", "duel");
session(duel).duelId = 7;
players = [admin, dev, v1, v2, lob, duel];

// ---- pure ---------------------------------------------------------------------------
test("causes: every native cause is a real stable-API EntityDamageCause; styled causes are documented approximations", () => {
  const dts = read("node_modules/@minecraft/server/index.d.ts");
  const enumBody = /export enum EntityDamageCause \{([\s\S]*?)\n\}/.exec(dts)?.[1] ?? "";
  const natives = new Set([...enumBody.matchAll(/(\w+) = '(\w+)'/g)].map((m) => m[2]));
  assert.ok(natives.size >= 30, "parsed the enum");
  const ids = new Set();
  for (const c of D.CAUSES) {
    assert.ok(!ids.has(c.id), `unique ${c.id}`);
    ids.add(c.id);
    assert.ok(natives.has(c.native), `${c.id}: ${c.native} is a real damage cause`);
    assert.ok(!D.NOT_OFFERED.includes(c.native), `${c.id}: never ${c.native}`);
    if (c.styled) assert.match(c.desc, /\(|No /, `${c.id}: says what it really is`);
    assert.doesNotMatch(`${c.label} ${c.desc}`, /heart attack|cardiac|stroke|seizure|blood|gore/i, "fictional, non-graphic, no medical emergencies");
  }
  // every offered native cause is listed, except the deliberately excluded ones
  for (const n of natives) if (!D.NOT_OFFERED.includes(n)) assert.ok(D.CAUSES.some((c) => c.native === n), `native ${n} offered`);
  const sounds = new Set(read("tools/vanilla-sounds.txt").split(/\r?\n/));
  const parts = new Set(read("tools/vanilla-particles.txt").split(/\r?\n/));
  for (const c of D.CAUSES) {
    if (c.sound) assert.ok(sounds.has(c.sound), c.sound);
    if (c.particle) assert.ok(parts.has(c.particle), c.particle);
    if (c.scene) assert.ok(D.SCENES[c.scene] && D.sceneTicks(c.scene) > 0 && D.sceneTicks(c.scene) <= 80, `${c.scene}: short`);
  }
  for (const steps of Object.values(D.SCENES)) for (const s of steps) if (s[3]) assert.ok(sounds.has(s[3]), s[3]);
});

test("rules: only the ADMIN; target must be online, alive, hurtable, not in a duel / flash / cutscene / another entry; amounts clamped", () => {
  const base = { id: "t", name: "T", valid: true, mode: "ffa", alive: true, inDuel: false, inFlash: false, inScene: false, pending: false };
  assert.equal(D.targetProblem(base, "a"), "");
  assert.match(D.targetProblem({ ...base, id: "a" }, "a"), /you/);
  assert.match(D.targetProblem({ ...base, valid: false }, "a"), /online/);
  assert.match(D.targetProblem({ ...base, alive: false }, "a"), /dead/);
  assert.match(D.targetProblem({ ...base, inDuel: true }, "a"), /duel/);
  assert.match(D.targetProblem({ ...base, mode: "lobby" }, "a"), /lobby/);
  assert.match(D.targetProblem({ ...base, mode: "boat" }, "a"), /boat/);
  assert.match(D.targetProblem({ ...base, inFlash: true }, "a"), /Flash/);
  assert.match(D.targetProblem({ ...base, inScene: true }, "a"), /cutscene/);
  assert.match(D.targetProblem({ ...base, pending: true }, "a"), /in progress/);
  assert.equal(D.targetProblem({ ...base, mode: "practice" }, "a"), "");
  const req = { isAdmin: true, adminId: "a", target: base, causeId: "magic", amount: 999, lethal: false };
  assert.equal(D.checkRequest({ ...req, isAdmin: false }, CONFIG.deathNote).ok, false);
  assert.equal(D.checkRequest({ ...req, causeId: "selfDestruct" }, CONFIG.deathNote).ok, false, "not offered = refused");
  assert.equal(D.checkRequest(req, CONFIG.deathNote).amount, CONFIG.deathNote.maxDamage, "clamped");
  assert.equal(D.checkRequest({ ...req, amount: -5 }, CONFIG.deathNote).amount, CONFIG.deathNote.minDamage);
  assert.equal(D.checkRequest({ ...req, lethal: true }, CONFIG.deathNote).amount, D.LETHAL_DAMAGE);
  assert.equal(D.checkRequest(req, { ...CONFIG.deathNote, enabled: false }).ok, false);
  let log = [];
  for (let i = 0; i < 70; i++) log = D.appendLog(log, D.logEntry(i, "A", "B", "magic", 2, "ok"));
  assert.equal(log.length, D.DN_LOG_MAX);
  assert.equal(log.at(-1).t, 69, "newest kept");
  assert.notEqual(D.DN_LOG_KEY, "tpvp:adminlog", "never the Elo edit log");
});

test("security: DEV / MOD / players can't use or keep it (confiscated + logged); kits, codes and commands can't grant it", async () => {
  dev.items[3] = note();
  itemUse({ itemStack: note(), source: dev });
  assert.equal(dev.items[3], undefined, "removed on use");
  assert.match(dev.msgs.at(-1), /ADMIN-only/);
  v2.items[8] = note();
  invChange({ player: v2, itemStack: note(), slot: 8 });
  assert.equal(v2.items[8], undefined, "picked up / given -> removed at once");
  admin.items[0] = note();
  invChange({ player: admin, itemStack: note(), slot: 0 });
  assert.equal(admin.items[0]?.typeId, D.DN_ITEM, "the ADMIN keeps it");
  assert.match(read("packs/TierPVP_BP/scripts/deathnote.js"), /\{ includeItems: \[D\.DN_ITEM\] \}/);
  admin.items[0] = undefined;
  const log = JSON.parse(store.get(D.DN_LOG_KEY));
  assert.ok(log.some((e) => e.a === "DevDan" && e.c === "confiscated"));
  // no other path hands it out
  const scripts = ["commands.js", "customkitlogic.js", "kits.js", "kitapply.js", "events.js", "admin.js"].map((f) => read(`packs/TierPVP_BP/scripts/${f}`)).join("\n");
  assert.doesNotMatch(scripts.replace(/"tierpvp:deathnote",\n/, ""), /new ItemStack\(["']tierpvp:deathnote/);
  const C = await import("../packs/TierPVP_BP/scripts/customkitlogic.js");
  assert.equal(C.validateConfig({ name: "Sneaky", items: [{ id: "tierpvp:deathnote", count: 1 }] }).ok, false);
  assert.match(read("packs/TierPVP_BP/scripts/deathnote.js"), /if \(!isAdminPlayer\(player\)\) \{\s*confiscate/);
  assert.match(read("packs/TierPVP_BP/items/tierpvp_deathnote.json"), /"identifier": "tierpvp:deathnote"/);
});

test("flow: pick -> damage -> cause -> review; Cancel = nothing; Confirm = damage once, no attacker, unrated, logged; ineligible targets not listed", async () => {
  const magic = D.CAUSES.findIndex((c) => c.id === "magic");
  // cancel at the review page
  globalThis.__forms = [];
  globalThis.__formAnswers = [0, [10, false], magic, 1];
  await DN.openDeathNote(admin);
  await settle();
  const first = globalThis.__forms[0];
  assert.ok(!first.buttons.some((b) => /InLobby|Dueller|MADHUP/.test(b)), "lobby / duel players and the admin are not offered");
  assert.ok(first.buttons.some((b) => /DevDan|Victim1/.test(b)));
  assert.equal(v1.hits.length + dev.hits.length, 0, "cancel = nothing happened");
  // confirm
  const order = first.buttons;
  const idx = order.findIndex((b) => b.includes("Victim1"));
  globalThis.__formAnswers = [idx, [10, false], magic, 0];
  await DN.openDeathNote(admin);
  await settle();
  assert.equal(v1.hits.length, 1, "applied exactly once");
  assert.equal(v1.hits[0].amount, 10);
  assert.equal(v1.hits[0].cause, "magic");
  assert.equal(v1.hits[0].damagingEntity, undefined, "no attacker: nobody is credited with a kill");
  assert.ok(typeof session(v1).dnUntil === "number", "flagged: the death is unrated");
  assert.ok(JSON.parse(store.get(D.DN_LOG_KEY)).some((e) => e.a === "MADHUP" && e.v === "Victim1" && e.c === "magic"));
  // a non-admin can't open the book at all
  await DN.openDeathNote(dev);
  assert.match(dev.msgs.at(-1), /Only the ADMIN/);
  // admin rights lost while the forms are open -> stops at the next step
  globalThis.__formAnswers = [idx, [10, false], magic, 0];
  const real = CONFIG.admin.names;
  const p = DN.openDeathNote(admin);
  CONFIG.admin.names = [];
  await p;
  await settle();
  CONFIG.admin.names = real;
  assert.equal(v1.hits.length, 1, "re-checked after every form");
  globalThis.__formAnswers = [];
  assert.match(read("packs/TierPVP_BP/scripts/ffa.js"), /vs\.dnUntil === "number" && now\(\) <= vs\.dnUntil\) rule = \{ \.\.\.rule, unrated: true, noStats: true/);
});

test("scene causes: victim-only, input held with an expiry and always released before the damage; one entry per target; busy target = nothing applied", async () => {
  const heart = D.CAUSES.findIndex((c) => c.id === "heartbreak");
  const order = () => globalThis.__forms[0].buttons;
  globalThis.__forms = [];
  globalThis.__formAnswers = [99];
  await DN.openDeathNote(admin);
  const idx = order().findIndex((b) => b.includes("Victim2"));
  timeouts = [];
  globalThis.__formAnswers = [idx, [12, false], heart, 0];
  await DN.openDeathNote(admin);
  await settle();
  assert.equal(v2.hits.length, 0, "the scene plays first");
  assert.equal(IL.hasHold(v2.id, IL.OWNERS.deathnote), true, "movement held during the scene");
  assert.ok(DN._deathNotePendingForTest().has(v2.id));
  // a second entry on the same target while the scene runs is refused
  globalThis.__forms = [];
  globalThis.__formAnswers = [99];
  await DN.openDeathNote(admin);
  assert.ok(!globalThis.__forms[0].buttons.some((b) => b.includes("Victim2")), "not offered while in progress");
  globalThis.__formAnswers = [];
  for (const t of timeouts.sort((x, y) => x.n - y.n)) t.f();
  assert.equal(IL.hasHold(v2.id, IL.OWNERS.deathnote), false, "released");
  assert.equal(v2.hits.length, 1, "then the damage, once");
  assert.equal(v2.hits[0].cause, "magic");
  assert.equal(DN._deathNotePendingForTest().has(v2.id), false);
  // the target becomes busy (dies / another cutscene) -> scene stops, nothing applied, lock released
  timeouts = [];
  globalThis.__forms = [];
  globalThis.__formAnswers = [99];
  await DN.openDeathNote(admin);
  const idx2 = order().findIndex((b) => b.includes("Victim2"));
  globalThis.__formAnswers = [idx2, [12, false], heart, 0];
  await DN.openDeathNote(admin);
  await settle();
  v2.isValid = false; // left mid-scene
  for (const t of timeouts.sort((x, y) => x.n - y.n)) t.f();
  v2.isValid = true;
  assert.equal(v2.hits.length, 1, "nothing applied to a player who left");
  assert.equal(IL.hasHold(v2.id, IL.OWNERS.deathnote), false);
  assert.equal(DN._deathNotePendingForTest().has(v2.id), false);
});
