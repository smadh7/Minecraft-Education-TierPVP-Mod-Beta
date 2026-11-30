// V2.8 P0-2: the offhand in kit layouts (simulated engine; storage is a Map).
// Before V2.8 the offhand was never part of a layout: the drag & drop editor
// did not read it (a change there was silently lost) and applyKit always
// forced the kit's own offhand item back. These tests cover the pure layout
// rules, the editor, applyKit (give / refill / respawn use the same call),
// Mace vs Spear variant independence, export / import and storage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, system, ItemStack } from "@minecraft/server";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
system.runTimeout = () => 0;
system.runInterval = () => 0;
system.run = (f) => f();
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined; // durability / enchantable: not simulated

const L = await import("../packs/TierPVP_BP/scripts/loadout.js");
const LY = await import("../packs/TierPVP_BP/scripts/layout.js");
const KA = await import("../packs/TierPVP_BP/scripts/kitapply.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const TR = await import("../packs/TierPVP_BP/scripts/transfer.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { getKit } = await import("../packs/TierPVP_BP/scripts/kits.js");
const OFF = L.OFFHAND_SLOT;

function fakePlayer(id) {
  const items = new Array(36).fill(undefined);
  const equip = {};
  const container = { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), clearAll: () => items.fill(undefined), addItem: (it) => (items[items.indexOf(undefined)] = it) };
  const p = {
    id,
    name: id,
    isValid: true,
    location: { x: 0, y: 0, z: 0 },
    selectedSlotIndex: 0,
    items,
    equip,
    cmds: [],
    getComponent: (c) =>
      c === "minecraft:inventory" ? { container } : c === "minecraft:equippable" ? { setEquipment: (s, it) => (equip[s] = it), getEquipment: (s) => equip[s] } : c === "minecraft:health" ? { resetToMaxValue() {}, currentValue: 20, effectiveMax: 20 } : undefined,
    getEffects: () => [],
    removeEffect() {},
    addEffect() {},
    extinguishFire() {},
    getGameMode: () => "Survival",
    setGameMode() {},
    hasTag: () => false,
    runCommand: (c) => (p.cmds.push(c), { successCount: 1 }),
    sendMessage() {},
    playSound() {},
    onScreenDisplay: { setActionBar() {} },
  };
  return p;
}
const offhandOf = (p) => p.equip.Offhand?.typeId;
const slotOfId = (p, id) => p.items.findIndex((it) => it?.typeId === id);

// =============================================================================
test("pure rules: old layouts unchanged; 36 only for offhand-capable items; never a fallback slot", () => {
  const defaults = [0, 1, 8, OFF];
  const ok = [8, OFF]; // 8 = rockets, 36 = the kit's totem
  assert.deepEqual(L.cleanLayout({ 0: 1, 1: 0 }, defaults, ok), { 0: 1, 1: 0 }, "a V2.4-V2.7 layout is kept as it is");
  assert.deepEqual(L.cleanLayout({ 0: OFF }, defaults, ok), undefined, "a sword can't go to the offhand");
  assert.deepEqual(L.cleanLayout({ 8: OFF, [OFF]: 8 }, defaults, ok), { 8: OFF, [OFF]: 8 });
  assert.deepEqual(L.cleanLayout({ 8: 37 }, defaults, ok), undefined, "nothing above 36");
  // Old callers (no offhandOk): 36 is never accepted except as the kit offhand's own key.
  assert.deepEqual(L.cleanLayout({ 8: OFF }, defaults), undefined);
  const r = L.resolveSlots(defaults, { [OFF]: 5 }, ok);
  assert.equal(r.get(OFF), 5, "totem moved into the inventory");
  assert.ok(![...r.values()].includes(OFF), "the offhand stays empty (never used as a fallback)");
  const r2 = L.resolveSlots(defaults, { 8: OFF }, ok);
  assert.equal(r2.get(8), OFF);
  assert.ok(r2.get(OFF) >= 0 && r2.get(OFF) <= L.MAX_SLOT, "the displaced kit offhand item goes to a free inventory slot");
  assert.equal(new Set(r2.values()).size, r2.size, "never two items in one slot");
  // Editor arrangement with the offhand.
  const { layout } = L.layoutFromEntries([{ slot: OFF, from: 8, count: 64 }, { slot: 8, from: OFF, count: 1 }, { slot: OFF, from: 0, count: 1 }], defaults, ok);
  assert.deepEqual(layout, { 8: OFF, [OFF]: 8 }, "only offhand-capable items are read from the offhand");
});

test("menu move: rockets <-> offhand totem swap; a sword never swaps into the offhand", () => {
  const defaults = [0, 1, 8, OFF];
  const ok = [8, OFF];
  assert.deepEqual(LY.moveItem(defaults, undefined, 8, OFF, ok), { 0: 0, 1: 1, 8: OFF, [OFF]: 8 });
  const back = LY.moveItem(defaults, { 8: OFF, [OFF]: 8 }, 0, OFF, ok);
  assert.equal(back[0], 0, "sword -> offhand refused");
  const t = LY.moveItem(defaults, undefined, OFF, 0, ok);
  assert.equal(t[OFF], 0, "totem into hotbar 1");
  assert.equal(t[0], undefined, "the sword can't take the offhand: it is re-placed in a free slot");
  const res = L.resolveSlots(defaults, t, ok);
  assert.ok(res.get(0) !== OFF && res.get(0) !== 0);
  assert.equal(LY.slotLabel(OFF), "Offhand");
});

test("applyKit: the stored offhand choice is used on every give (FFA, duel, refill share the call)", () => {
  const pl = fakePlayer("-21");
  const prof = data.getProfile(pl.id, pl.name);
  prof.mace = "fireworks";
  assert.ok(LY.storeLayout(prof, "mace", "fireworks", LY.moveItem(LY.defaultSlotsOf("mace", "fireworks"), undefined, 8, OFF, LY.offhandSlotsOf("mace", "fireworks"))));
  data.save(prof);
  for (const opts of [{ mode: "ffa" }, { mode: "duel" }, { mode: "ffa", keepEffects: true }]) {
    KA.applyKit(pl, "mace", opts);
    assert.equal(offhandOf(pl), "minecraft:firework_rocket", `rockets in the offhand (${JSON.stringify(opts)})`);
    assert.equal(pl.items[8]?.typeId, "minecraft:totem_of_undying", "the kit totem took the rockets' slot");
    assert.equal(slotOfId(pl, "minecraft:firework_rocket"), -1, "no second rocket stack");
  }
  // No layout: exactly as before V2.8.
  const fresh = fakePlayer("-22");
  KA.applyKit(fresh, "mace", { mode: "ffa" });
  assert.equal(offhandOf(fresh), "minecraft:totem_of_undying");
  // Armour is untouched by layouts.
  assert.ok(pl.equip.Chest, "armour still given");
});

test("Mace and Spear variants keep independent offhand layouts", () => {
  const pl = fakePlayer("-23");
  const prof = data.getProfile(pl.id, pl.name);
  prof.mace = "fireworks";
  prof.spear = "fireworks";
  LY.storeLayout(prof, "mace", "fireworks", { 8: OFF, [OFF]: 8 });
  data.save(prof);
  KA.applyKit(pl, "spear", { mode: "ffa" });
  assert.equal(offhandOf(pl), "minecraft:shield", "the Spear keeps its own (default) offhand");
  LY.storeLayout(prof, "spear", "fireworks", { [OFF]: 20 });
  data.save(prof);
  KA.applyKit(pl, "spear", { mode: "ffa" });
  assert.equal(offhandOf(pl), undefined, "Spear: shield moved to the inventory, offhand empty");
  assert.equal(pl.items[20]?.typeId, "minecraft:shield");
  KA.applyKit(pl, "mace", { mode: "ffa" });
  assert.equal(offhandOf(pl), "minecraft:firework_rocket", "Mace unaffected by the Spear layout");
  prof.mace = "perma";
  KA.applyKit(pl, "mace", { mode: "ffa" });
  assert.equal(offhandOf(pl), "minecraft:totem_of_undying", "another Mace variant has its own (default) layout");
});

test("drag & drop editor: the offhand is filled from the layout and READ on save (the V2.7.1 bug)", () => {
  const pl = fakePlayer("-24");
  session(pl).mode = "lobby";
  const prof = data.getProfile(pl.id, pl.name);
  prof.mace = "fireworks";
  data.save(prof);
  assert.equal(LY.startInventoryEdit(pl, "mace", "fireworks"), true);
  assert.equal(offhandOf(pl), "minecraft:totem_of_undying", "the kit's offhand item is in the offhand");
  assert.equal(pl.equip.Offhand.lockMode, "none", "offhand-capable editor items are not locked");
  const swordSlot = pl.items.findIndex((it) => it?.typeId === "minecraft:netherite_sword");
  if (swordSlot >= 0) assert.equal(pl.items[swordSlot].lockMode, "inventory", "other editor items stay inventory-locked");
  // The player swaps the rockets (slot 8) and the totem (offhand).
  const rockets = pl.items[8];
  assert.equal(rockets?.typeId, "minecraft:firework_rocket");
  pl.items[8] = pl.equip.Offhand;
  pl.equip.Offhand = rockets;
  assert.equal(LY.saveInventoryEdit(pl), true, "saved");
  const saved = data.getProfile(pl.id).layouts["mace:fireworks"];
  assert.equal(saved[8], OFF, "rockets -> offhand saved");
  assert.equal(saved[OFF], 8, "totem -> slot 9 saved");
  LY.finishInventoryEdit(pl, true);
  KA.applyKit(pl, "mace", { mode: "ffa" });
  assert.equal(offhandOf(pl), "minecraft:firework_rocket");
});

test("leave -> rejoin (profile re-read from storage): the offhand layout is still there", () => {
  const id = "-25";
  const prof = data.getProfile(id, "Rejoin");
  prof.mace = "fireworks";
  LY.storeLayout(prof, "mace", "fireworks", { 8: OFF, [OFF]: 8 });
  assert.equal(data.save(prof), true);
  data.flushProfiles([id]);
  const stored = JSON.parse(store.get(`tpvp:p:${id}`));
  assert.equal(stored.layouts["mace:fireworks"][8], OFF, "written to storage");
  assert.equal(stored.layouts["mace:fireworks"][OFF], 8);
});

test("full add-on, two game sessions: set offhand -> leave -> world closed -> reopened -> rejoin -> kept", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const dir = mkdtempSync(path.join(tmpdir(), "tpvp-off-"));
  const f = path.join(dir, "world.json");
  writeFileSync(f, "{}");
  const play = (steps) => {
    const scen = path.join(dir, `s${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(scen, JSON.stringify({ steps }));
    const r = spawnSync(process.execPath, [path.join(root, "tests/harness/session.mjs"), path.join(root, "packs/TierPVP_BP/scripts"), scen], { env: { ...process.env, TPVP_WORLD: f }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(readFileSync(f, "utf8"));
  };
  const ID = "-4294967295";
  play([{ tick: 30 }, { join: [ID, "HostStudent"] }, { tick: 60 }, { mutate: { id: ID, set: { mace: "fireworks", "layouts.mace:fireworks": { 8: OFF, [OFF]: 8 }, "layouts.spear:fireworks": { [OFF]: 20 } } } }, { tick: 20 }, { leave: ID }, { tick: 5 }]);
  const w = play([{ tick: 30 }, { worldLoad: true }, { join: [ID, "HostStudent"] }, { tick: 400 }, { leave: ID }, { tick: 5 }]);
  const p = JSON.parse(w[`tpvp:p:${ID}`]);
  assert.deepEqual(p.layouts["mace:fireworks"], { 8: OFF, [OFF]: 8 }, "Mace offhand layout kept");
  assert.deepEqual(p.layouts["spear:fireworks"], { [OFF]: 20 }, "Spear offhand layout kept (independent)");
  assert.equal(p.mace, "fireworks");
});

test("export / import: offhand layouts survive; old export layouts (0-35) import unchanged", () => {
  const notes = [];
  const out = TR.cleanV24Fields({ layouts: { "mace:fireworks": { 8: OFF, [OFF]: 8 }, sword: { 0: 4 }, bad: { 0: 99 } } }, "Ann", notes);
  assert.deepEqual(out.layouts["mace:fireworks"], { 8: OFF, [OFF]: 8 });
  assert.deepEqual(out.layouts.sword, { 0: 4 }, "V2.4-V2.7 layout");
  assert.equal(out.layouts.bad, undefined, "out of range still dropped");
});

test("kits with an offhand item expose it in the editor; kits without one don't", () => {
  assert.ok(LY.editorItems("mace", "perma").some((i) => i.from === OFF && i.id === "minecraft:totem_of_undying"));
  assert.ok(LY.editorItems("spear", "noely").some((i) => i.from === OFF && i.id === "minecraft:shield"));
  assert.ok(!LY.editorItems("sword").some((i) => i.from === OFF));
  assert.ok(getKit("sword"));
  assert.deepEqual(LY.offhandSlotsOf("sword"), []);
});
