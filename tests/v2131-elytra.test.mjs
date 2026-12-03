// V2.13.1 ELYTRA FIX: the kit elytra is handed out one tick after the kit
// (deliverKitElytra), as its own inventory change, never duplicated, never
// over another item. SIMULATED engine (fake players, a Map as world storage):
// this proves the server-side logic only. It cannot show what the real
// Minecraft client displays - that needs a test in Minecraft Education.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system, ItemStack } from "@minecraft/server";

const store = new Map();
world.getDynamicPropertyIds = () => [...store.keys()];
world.getDynamicProperty = (k) => store.get(k);
world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
system.runTimeout = () => 0;
system.runInterval = () => 0;
/** next-tick queue: system.run callbacks wait for tick() */
let queue = [];
system.run = (f) => (queue.push(f), queue.length);
const tick = () => {
  const q = queue;
  queue = [];
  for (const f of q) f();
  return q.length;
};
/** @type {any} */ (ItemStack.prototype).getComponent = () => undefined; // durability / enchantable: not simulated

const KA = await import("../packs/TierPVP_BP/scripts/kitapply.js");
const LY = await import("../packs/TierPVP_BP/scripts/layout.js");
const data = await import("../packs/TierPVP_BP/scripts/data.js");
const { session } = await import("../packs/TierPVP_BP/scripts/state.js");
const { ALL_KITS, getKit } = await import("../packs/TierPVP_BP/scripts/kits.js");
const { variantItems } = await import("../packs/TierPVP_BP/scripts/loadout.js");
const { CONFIG } = await import("../packs/TierPVP_BP/scripts/config.js");
const ELY = "minecraft:elytra";

function fakePlayer(id) {
  const items = new Array(36).fill(undefined);
  const equip = {};
  const writes = { chest: 0 };
  const container = { size: 36, getItem: (i) => items[i], setItem: (i, it) => (items[i] = it), clearAll: () => items.fill(undefined), addItem: (it) => (items[items.indexOf(undefined)] = it) };
  const health = { resetToMaxValue() {}, currentValue: 20, effectiveMax: 20 };
  const p = {
    id,
    name: id,
    isValid: true,
    location: { x: 0, y: 0, z: 0 },
    selectedSlotIndex: 0,
    items,
    equip,
    writes,
    health,
    getComponent: (c) =>
      c === "minecraft:inventory"
        ? { container }
        : c === "minecraft:equippable"
          ? { setEquipment: (s, it) => (s === "Chest" && writes.chest++, (equip[s] = it)), getEquipment: (s) => equip[s] }
          : c === "minecraft:health"
            ? health
            : undefined,
    getEffects: () => [],
    removeEffect() {},
    addEffect() {},
    extinguishFire() {},
    getGameMode: () => "Survival",
    setGameMode() {},
    hasTag: () => false,
    runCommand: () => ({ successCount: 1 }),
    sendMessage() {},
    playSound() {},
    onScreenDisplay: { setActionBar() {} },
  };
  return p;
}
const elytraSlots = (p) => p.items.map((it, i) => (it?.typeId === ELY ? i : -1)).filter((i) => i >= 0);
const countAll = (p) => p.items.filter(Boolean).length;
function setup(id, family, variant, mode = "ffa", kitId = family) {
  const p = fakePlayer(id);
  const prof = data.getProfile(p.id, p.name);
  if (family) prof[family] = variant;
  data.save(prof);
  const s = session(p);
  s.mode = mode;
  s.kitId = kitId;
  return p;
}
// Kit slots the elytra belongs in by default (Mace: kit slot 4, Spear: CONFIG elytraSlot).
const HOME = { mace: 4, spear: CONFIG.v241.spear.elytraSlot };

// =============================================================================
test("1. every elytra kit + variant: the elytra arrives in its slot one tick later, exactly once, everything else at once", () => {
  const elyKits = ALL_KITS.filter((k) => ["perma", "fireworks"].some((v) => variantItems(k, v).some((i) => i.id === ELY)) || k.items.some((i) => i.id === ELY));
  assert.deepEqual(elyKits.map((k) => k.id).sort(), ["mace", "spear"], "the only kits with an elytra (custom kits forbid it)");
  let n = 0;
  for (const kit of elyKits) {
    for (const v of ["perma", "fireworks"]) {
      for (const mode of ["ffa", "duel", "practice"]) {
        const p = setup(`e-${kit.id}-${v}-${mode}`, kit.id, v, mode);
        queue = [];
        assert.equal(KA.applyKit(p, kit.id, { mode }), true);
        const others = countAll(p);
        assert.ok(others >= 8, `${kit.id}/${v}: the rest of the kit is there at once`);
        assert.deepEqual(elytraSlots(p), [], "elytra not yet written in the hand-out tick");
        assert.equal(p.equip.Chest?.typeId, "minecraft:diamond_chestplate", "kit chestplate worn");
        const chestWrites = p.writes.chest;
        assert.equal(tick(), 1, "exactly one next-tick job per hand-out");
        assert.deepEqual(elytraSlots(p), [HOME[kit.id]], `${kit.id}/${v}/${mode}: one elytra in its kit slot`);
        assert.equal(countAll(p), others + 1, "nothing else changed");
        assert.equal(p.equip.Chest?.typeId, "minecraft:diamond_chestplate", "chestplate unchanged");
        assert.equal(p.writes.chest, chestWrites + 1, "the chestplate is re-sent once with the elytra (the other half of the swap)");
        assert.match(p.items[HOME[kit.id]].nameTag ?? "", /Winged Elytra/, "same named kit elytra");
        assert.equal(tick(), 0, "no follow-up jobs, no loop");
        n++;
      }
    }
  }
  assert.equal(n, 12);
  // NO ELY + kits without an elytra: no job at all.
  for (const [id, fam, v] of [["n-mace", "mace", "noely"], ["n-spear", "spear", "noely"], ["n-sword", "", ""]]) {
    const p = setup(id, fam, v, "ffa", fam || "sword");
    queue = [];
    KA.applyKit(p, fam || "sword", { mode: "ffa" });
    assert.equal(queue.length, 0, `${id}: no elytra job`);
    assert.deepEqual(elytraSlots(p), []);
  }
});

test("2 + 4. death / respawn: dying cancels the pending elytra, the next kit gives exactly one", () => {
  const p = setup("d-1", "mace", "perma");
  queue = [];
  KA.applyKit(p, "mace", { mode: "ffa" });
  p.health.currentValue = 0; // dies inside the tick
  tick();
  assert.deepEqual(elytraSlots(p), [], "never given to a dying player");
  // respawn -> lobby items (inventory wipe) -> back into FFA
  p.health.currentValue = 20;
  session(p).mode = "lobby";
  KA.giveLobbyItems(p);
  tick();
  assert.deepEqual(elytraSlots(p), [], "the lobby gets no elytra");
  session(p).mode = "ffa";
  KA.applyKit(p, "mace", { mode: "ffa" });
  tick();
  assert.deepEqual(elytraSlots(p), [HOME.mace], "fresh life: one elytra");
  // kill refill (FIREWORKS keeps glide on a farmed kill) with the elytra WORN: no second one
  p.equip.Chest = new ItemStack(ELY, 1);
  KA.applyKit(p, "mace", { mode: "ffa", keepGlide: true, keepEffects: true });
  assert.equal(p.equip.Chest?.typeId, "minecraft:diamond_chestplate", "refill puts the kit chestplate back (unchanged behaviour)");
  tick();
  assert.deepEqual(elytraSlots(p), [HOME.mace], "refill: exactly one elytra");
  // wiped to the lobby inside the tick (e.g. /spawn, a death that skipped the refill)
  KA.applyKit(p, "mace", { mode: "ffa" });
  session(p).mode = "lobby";
  KA.giveLobbyItems(p);
  tick();
  assert.deepEqual(elytraSlots(p), [], "a wipe in between cancels the hand-out (no elytra in the lobby)");
});

test("3. switching kits: only the kit given last delivers; switching to a kit without an elytra gives none", () => {
  const p = setup("s-1", "mace", "perma");
  data.getProfile(p.id, p.name).spear = "fireworks";
  queue = [];
  KA.applyKit(p, "mace", { mode: "ffa" });
  session(p).kitId = "spear";
  KA.applyKit(p, "spear", { mode: "ffa" });
  assert.equal(tick(), 2, "two jobs queued...");
  assert.deepEqual(elytraSlots(p), [HOME.spear], "...but only the spear's elytra arrives, once");
  assert.equal(p.items[8]?.typeId, "minecraft:firework_rocket", "spear FIREWORKS rockets intact");
  // mace -> sword inside one tick
  session(p).kitId = "mace";
  KA.applyKit(p, "mace", { mode: "ffa" });
  session(p).kitId = "sword";
  KA.applyKit(p, "sword", { mode: "ffa" });
  tick();
  assert.deepEqual(elytraSlots(p), [], "sword kit: no stray elytra");
  // kit id changed without a wipe (stale job): ignored
  session(p).kitId = "mace";
  KA.applyKit(p, "mace", { mode: "ffa" });
  session(p).kitId = "crystal";
  tick();
  assert.deepEqual(elytraSlots(p), [], "kit changed: ignored");
});

test("5. rejoin: a player who left before the tick gets nothing; the rejoin hand-out gives one", () => {
  const p = setup("r-1", "spear", "perma");
  queue = [];
  KA.applyKit(p, "spear", { mode: "ffa" });
  p.isValid = false; // left the world
  assert.doesNotThrow(() => tick());
  const back = setup("r-1", "spear", "perma"); // same id, new entity object after rejoining
  queue = [];
  KA.applyKit(back, "spear", { mode: "ffa" });
  tick();
  assert.deepEqual(elytraSlots(back), [HOME.spear]);
  assert.equal(data.getProfile("r-1", "r-1").spear, "perma", "profile / variant untouched");
});

test("6. never a duplicate, never over another item, never on a full inventory", () => {
  // something landed in the elytra's slot during the tick: it stays, the elytra goes to the first free slot
  const p = setup("x-1", "mace", "perma");
  queue = [];
  KA.applyKit(p, "mace", { mode: "ffa" });
  const block = new ItemStack("minecraft:cobblestone", 3);
  p.items[HOME.mace] = block;
  tick();
  assert.equal(p.items[HOME.mace], block, "the picked-up item is not overwritten");
  assert.equal(elytraSlots(p).length, 1, "the elytra still arrives");
  // an elytra already carried (e.g. a moved / leftover one): no second
  const q = setup("x-2", "mace", "perma");
  KA.applyKit(q, "mace", { mode: "ffa" });
  q.items[30] = new ItemStack(ELY, 1);
  tick();
  assert.deepEqual(elytraSlots(q), [30], "no duplicate");
  // full inventory: nothing replaced
  const f = setup("x-3", "mace", "perma");
  KA.applyKit(f, "mace", { mode: "ffa" });
  for (let i = 0; i < 36; i++) if (!f.items[i]) f.items[i] = new ItemStack("minecraft:dirt", 1);
  const snapshot = [...f.items];
  tick();
  assert.deepEqual(f.items, snapshot, "full inventory: nothing touched");
  // worn elytra counts too
  const w = setup("x-4", "spear", "perma");
  KA.applyKit(w, "spear", { mode: "ffa" });
  w.equip.Chest = new ItemStack(ELY, 1);
  const chestWrites = w.writes.chest;
  tick();
  assert.deepEqual(elytraSlots(w), [], "already wearing one: none added");
  assert.equal(w.equip.Chest.typeId, ELY, "a worn elytra is never replaced");
  assert.equal(w.writes.chest, chestWrites, "chest untouched when nothing was given");
});

test("7. layouts and normal inventory use: the elytra respects a moved slot; moving it afterwards works", () => {
  const p = setup("l-1", "mace", "perma");
  const prof = data.getProfile(p.id, p.name);
  assert.ok(LY.storeLayout(prof, "mace", "perma", LY.moveItem(LY.defaultSlotsOf("mace", "perma"), undefined, HOME.mace, 0)), "elytra moved to slot 0 in the layout editor");
  data.save(prof);
  queue = [];
  KA.applyKit(p, "mace", { mode: "ffa" });
  assert.equal(p.items[HOME.mace]?.typeId, "minecraft:netherite_sword", "the swapped item took the elytra's old slot");
  tick();
  assert.deepEqual(elytraSlots(p), [0], "elytra in the player's own slot");
  // a normal swap by the player
  const inv = p.getComponent("minecraft:inventory").container;
  const a = inv.getItem(0);
  const b = inv.getItem(5);
  inv.setItem(0, b);
  inv.setItem(5, a);
  assert.deepEqual(elytraSlots(p), [5]);
  assert.equal(tick(), 0, "nothing re-forces the inventory afterwards");
  assert.deepEqual(elytraSlots(p), [5], "the player's move is kept");
});

test("source: one system.run per hand-out, no interval, no extra command, wipes cancel it", () => {
  const src = readFileSync(new URL("../packs/TierPVP_BP/scripts/kitapply.js", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("export function deliverKitElytra"), src.indexOf("// ---", src.indexOf("export function deliverKitElytra")));
  assert.doesNotMatch(fn, /runInterval|runTimeout|cmd\(|runCommand/, "no loop, no command");
  assert.equal((src.match(/system\.run\(\(\) => deliverKitElytra/g) ?? []).length, 1);
  assert.match(src, /s\.kitGive = \(s\.kitGive \?\? 0\) \+ 1/, "resetPlayer bumps the hand-out token");
  assert.ok(getKit("mace").items.some((i) => i.id === ELY && i.slot === 4), "Mace kit layout unchanged (elytra slot 4)");
  assert.equal(CONFIG.v241.spear.elytraSlot, 7, "Spear elytra slot unchanged");
});
