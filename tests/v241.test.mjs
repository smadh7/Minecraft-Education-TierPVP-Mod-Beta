// V2.4.1: titles (ADMIN / FORMER GOD / live titles), kit editor, per-variant
// layouts, Spear variants, companion, Victory Flash movement / reactions /
// confetti / bottom prompt, Cosmic stages, Black hole visual, migration 24 -> 25.
// All of this is Node-side SIMULATION (pure logic + stubbed Minecraft APIs with
// a fake tick queue); none of it replaces an in-game / multiplayer playtest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { world, system } from "@minecraft/server";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { getKit } from "../packs/TierPVP_BP/scripts/kits.js";
import { TITLES, FLASHES, FLASH_IDS, hasTitle, equipTitle, cosOf, computeDynamic, grantFormerGod, grantAchievements, shownTitle, cosmeticTitle, equipCompanion, equipFlash, grantUnlocks } from "../packs/TierPVP_BP/scripts/cosmetics.js";
import { overheadTag, profileBadge, isAdminName } from "../packs/TierPVP_BP/scripts/titles.js";
import { titleOrder } from "../packs/TierPVP_BP/scripts/v24ui.js";
import { variantItems, layoutKey, variantOf, spearVariantOf, maceVariantOf, variantsFor, SPEAR_VARIANT_IDS, MACE_VARIANT_IDS, resolveSlots } from "../packs/TierPVP_BP/scripts/loadout.js";
import { identifyStacks, moveItem, storeLayout, layoutOf, defaultSlotsOf, editorItems } from "../packs/TierPVP_BP/scripts/layout.js";
import { companionAllowed, followStep } from "../packs/TierPVP_BP/scripts/companion.js";
import { applyV24Defaults, needsV24, isPreV24, DATA_VERSION, DATA_VERSION_V240, v24Defaults } from "../packs/TierPVP_BP/scripts/migrate.js";
import { cleanV24Fields, mergeV24 } from "../packs/TierPVP_BP/scripts/transfer.js";
import { flashTimeline, flashFrame, killerPath, actorPath, burstPoints, particleBudget, FLASH_PARTICLES, FLASH_SOUNDS, KILLER_RANGE, ACTOR_RANGE, COLOR_PARTICLES } from "../packs/TierPVP_BP/scripts/flashscript.js";
import { tryStart, flashState, flashAbortFor, promptText } from "../packs/TierPVP_BP/scripts/flash.js";
import { emitV24, victimHeld } from "../packs/TierPVP_BP/scripts/v24hooks.js";
import { session } from "../packs/TierPVP_BP/scripts/state.js";
import { profileOf } from "../packs/TierPVP_BP/scripts/data.js";
import * as L from "../packs/TierPVP_BP/scripts/eventlogic.js";
import { repairRewards } from "../packs/TierPVP_BP/scripts/questlogic.js";

const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const ADMIN = CONFIG.admin.names[0];
const prof = (id, name, extra = {}) => ({ id, name, elo: 1000, kills: 0, games: 0, wins: 0, bestStreak: 0, placed: true, ...v24Defaults(), ...extra });

// =============================================================================
//  1. Titles
// =============================================================================
test("ADMIN title: an authorised admin can equip, switch and unequip it", () => {
  const a = prof("a1", ADMIN, { cos: { title: "", flash: "", titles: ["rookie"], flashes: [], companion: "", companions: [] } });
  assert.equal(isAdminName(ADMIN.toLowerCase()), true, "case-insensitive");
  assert.equal(hasTitle(a, "admin"), true);
  assert.equal(equipTitle(a, "admin"), true);
  assert.equal(shownTitle(a).id, "admin");
  assert.equal(cosmeticTitle(a), undefined, "a role is not shown as a cosmetic second line");
  assert.equal(equipTitle(a, "rookie"), true, "switch to a cosmetic title");
  assert.equal(cosOf(a).title, "rookie");
  assert.equal(equipTitle(a, "admin"), true, "and back");
  assert.equal(equipTitle(a, ""), true, "unequip");
  assert.equal(cosOf(a).title, "");
  assert.deepEqual(cosOf(a).titles, ["rookie"], "ADMIN is never stored as an unlock");
});

test("ADMIN title: non-admins can never equip, list or show it", () => {
  const b = prof("b1", "Bob");
  assert.equal(hasTitle(b, "admin"), false);
  assert.equal(equipTitle(b, "admin"), false);
  assert.equal(cosOf(b).title, "");
  assert.ok(!titleOrder(b).includes("admin"), "not even listed as locked");
  assert.ok(titleOrder(prof("a2", ADMIN)).includes("admin"));
  // Even a forged profile with "admin" stored shows nothing.
  const forged = prof("b2", "Mallory", { cos: { title: "admin", flash: "", titles: ["admin"], flashes: [], companion: "", companions: [] } });
  assert.equal(shownTitle(forged), undefined);
  assert.ok(!/ADMIN/.test(profileBadge(forged, { id: "LT4", rank: 4, color: "§a" })), "no ADMIN badge");
  assert.ok(!/ADMIN/.test(overheadTag("Mallory", { id: "LT4", rank: 4, color: "§a" }, 0, { admin: true })), "nametag can't be forged");
  const c = cleanV24Fields({ cos: { title: "admin", flash: "", titles: ["admin", "rookie"], flashes: [] } }, "Mallory", []);
  assert.deepEqual(c.cos.titles, ["rookie"], "an import never carries the role");
  assert.equal(c.cos.title, "", "and can't equip it for a non-admin");
});

test("titles are cosmetic only: admin permissions do not depend on the equipped title", () => {
  const a = prof("a3", ADMIN);
  equipTitle(a, "");
  assert.equal(isAdminName(a.name), true, "still an admin with no title equipped");
  // The admin command gate never looks at cos.title.
  assert.ok(!/cos\.title/.test(src("admin.js").split("\n").filter((l) => /isAdmin|canAdmin/.test(l)).join("\n")));
});

test("nametag: one tier tag, at most one title, no automatic suffixes", () => {
  const tier = { id: "LT4", rank: 4, color: "§a" };
  const adminTag = overheadTag(ADMIN, tier, 0, { admin: true });
  assert.equal((adminTag.match(/\[LT4\]/g) ?? []).length, 1);
  const bare = adminTag.replace(/§./g, "");
  assert.equal((bare.match(/ADMIN/g) ?? []).length, 1, "ADMIN once (rainbow letters are coloured individually)");
  assert.equal(bare, `[ADMIN] [LT4] ${ADMIN}`, "short readable overhead");
  assert.ok(!adminTag.includes("\n"), "single line when ADMIN is equipped");
  const plain = overheadTag("Ann", tier, 0, {});
  assert.equal(plain, "§a[LT4]§r §fAnn", "no title -> nothing appended");
  const withTitle = overheadTag("Ann", tier, 0, { title: "§aRookie" });
  assert.deepEqual(withTitle.split("\n"), ["§a[LT4]§r §fAnn", "§aRookie"], "title on its own second line");
  assert.equal(overheadTag(ADMIN, tier, 0, { admin: false }).includes("ADMIN"), false, "admin without the title equipped looks like everyone else");
});

test("FORMER GOD: permanent unlock on a legit Top 3; live titles follow the position", () => {
  const ps = ["g1", "g2", "g3", "g4", "g5", "g6"].map((id, i) => prof(id, id.toUpperCase(), { elo: 1600 - i * 50, games: 20, kills: 5 }));
  const dyn = computeDynamic(ps);
  assert.deepEqual([dyn.elo1, dyn.elo2, dyn.elo3], ["g1", "g2", "g3"]);
  assert.deepEqual(grantFormerGod(ps, dyn).sort(), ["g1", "g2", "g3"]);
  assert.deepEqual(grantFormerGod(ps, dyn), [], "granted once");
  const g3 = ps[2];
  assert.equal(equipTitle(g3, "challenger", dyn), true, "live title while #3");
  assert.equal(equipTitle(g3, "former_god", dyn), true);
  equipTitle(g3, "challenger", dyn);
  // g3 drops to #6.
  g3.elo = 900;
  const dyn2 = computeDynamic(ps);
  assert.notEqual(dyn2.elo3, "g3");
  assert.equal(hasTitle(g3, "challenger", dyn2), false, "live title lost with the position");
  assert.equal(shownTitle(g3, dyn2), undefined, "an equipped live title stops showing");
  assert.equal(hasTitle(g3, "former_god", dyn2), true, "FORMER GOD is kept forever");
  assert.equal(equipTitle(g3, "former_god", dyn2), true);
});

test("FORMER GOD needs a real leaderboard and placement games", () => {
  const small = ["s1", "s2", "s3"].map((id, i) => prof(id, id, { elo: 1500 - i, games: 30, kills: 1 }));
  assert.deepEqual(grantFormerGod(small, computeDynamic(small)), [], "3 players are not 3 gods");
  const fresh = ["f1", "f2", "f3", "f4", "f5"].map((id, i) => prof(id, id, { elo: 1500 - i, games: i === 0 ? 2 : 20, kills: 1 }));
  assert.ok(!grantFormerGod(fresh, computeDynamic(fresh)).includes("f1"), "too few games");
});

test("Veteran is a separate playtime achievement (10 h), not a leaderboard title", () => {
  const p = prof("v1", "Vee");
  assert.deepEqual(grantAchievements(p, { playtime: 9.9 * 3600 }), []);
  assert.deepEqual(grantAchievements(p, { playtime: CONFIG.v241.titles.veteranHours * 3600 }), ["veteran"]);
  assert.equal(TITLES.veteran.dynamic, undefined);
  assert.match(TITLES.veteran.how, /hours of total playtime/);
});

test("Titles menu order: role, live, unlocked permanent, locked", () => {
  const p = prof("o1", "Olly", { cos: { title: "", flash: "", titles: ["gladiator"], flashes: [], companion: "", companions: [] } });
  const dyn = { elo1: "o1" };
  const order = titleOrder(p, dyn);
  assert.equal(order[0], "champion");
  assert.ok(order.indexOf("gladiator") < order.indexOf("rookie"), "unlocked before locked");
});

// =============================================================================
//  2-4. Kit editor, per-variant layouts, Spear variants
// =============================================================================
const mace = getKit("mace");
const spear = getKit("spear");

test("Spear variants: PERMA / FIREWORKS / NO ELY, never a mace, NO ELY = the old kit", () => {
  assert.deepEqual(SPEAR_VARIANT_IDS.sort(), ["fireworks", "noely", "perma"]);
  assert.equal(variantsFor(spear) !== undefined, true);
  const old = spear.items.map((i) => i.id);
  const no = variantItems(spear, "noely");
  assert.deepEqual(no.map((i) => i.id), old, "NO ELY is the exact pre-V2.4.1 kit");
  const perma = variantItems(spear, "perma");
  assert.equal(perma.filter((i) => i.id === "minecraft:elytra").length, 1);
  assert.ok(!perma.some((i) => i.id === "minecraft:firework_rocket"), "PERMA: no fireworks");
  const fw = variantItems(spear, "fireworks");
  const rockets = fw.find((i) => i.id === "minecraft:firework_rocket");
  assert.equal(rockets?.count, 64);
  assert.ok(fw.some((i) => i.id === "minecraft:elytra"));
  for (const v of SPEAR_VARIANT_IDS) {
    const its = variantItems(spear, v);
    assert.ok(!its.some((i) => i.id === "minecraft:mace"), `${v}: Spear never gets the mace`);
    assert.equal(new Set(its.map((i) => i.slot)).size, its.length, `${v}: no two items share a slot`);
    for (const o of spear.items) {
      const same = its.find((i) => i.id === o.id && JSON.stringify(i.ench ?? null) === JSON.stringify(o.ench ?? null));
      assert.ok(same, `${v}: keeps ${o.id} with its enchantments`);
    }
  }
});

test("Mace kit unchanged by the Spear work (confirmed working in-game)", () => {
  assert.deepEqual(MACE_VARIANT_IDS.sort(), ["fireworks", "noely", "perma"]);
  assert.ok(variantItems(mace, "perma").some((i) => i.id === "minecraft:mace"));
  assert.ok(!variantItems(mace, "noely").some((i) => i.id === "minecraft:elytra"));
  assert.equal(variantItems(mace, "fireworks").find((i) => i.id === "minecraft:firework_rocket")?.count, 64);
});

test("variant choice: defaults (Spear NO ELY), per family, persistent in the profile", () => {
  const p = prof("sv", "Sv");
  assert.equal(spearVariantOf(p), "noely");
  assert.equal(variantOf(p, spear), "noely");
  p.spear = "fireworks";
  p.mace = "perma";
  assert.equal(variantOf(p, spear), "fireworks");
  assert.equal(variantOf(p, mace), "perma", "Mace and Spear choices are independent");
  p.spear = "junk";
  assert.equal(spearVariantOf(p), "noely", "bad data -> safe default");
  assert.equal(maceVariantOf({}), CONFIG.v24.mace.defaultVariant);
});

test("layouts: independent per kit + variant (Mace x3, Spear x3), RESTORE DEFAULTS per variant", () => {
  const p = prof("lay", "Lay");
  const keys = new Set();
  for (const kit of ["mace", "spear"]) for (const v of ["perma", "fireworks", "noely"]) keys.add(layoutKey(kit, v));
  assert.equal(keys.size, 6, "six separate layouts");
  const slots = defaultSlotsOf("spear", "fireworks");
  const moved = moveItem(slots, undefined, slots[0], 5);
  assert.equal(storeLayout(p, "spear", "fireworks", moved), true);
  assert.equal(layoutOf(p, "spear", "fireworks")[String(slots[0])], 5);
  assert.equal(layoutOf(p, "spear", "perma"), undefined, "other Spear variants untouched");
  assert.equal(layoutOf(p, "spear", "noely"), undefined);
  const ms = defaultSlotsOf("mace", "perma");
  storeLayout(p, "mace", "perma", moveItem(ms, undefined, ms[0], 6));
  assert.ok(layoutOf(p, "mace", "perma"));
  assert.equal(layoutOf(p, "mace", "noely"), undefined);
  // RESTORE DEFAULTS of Spear FIREWORKS only.
  storeLayout(p, "spear", "fireworks", undefined);
  assert.equal(layoutOf(p, "spear", "fireworks"), undefined);
  assert.ok(layoutOf(p, "mace", "perma"), "Mace PERMA layout kept");
});

test("editor (select item -> slot): moves + swaps never lose or duplicate an item", () => {
  const items = editorItems("spear", "fireworks");
  const slots = defaultSlotsOf("spear", "fireworks");
  let layout;
  const seq = [[slots[0], 3], [slots[1], 3], [slots[2], 20], [slots[0], slots[2]], [slots[1], 0]];
  for (const [from, to] of seq) {
    layout = moveItem(slots, layout, from, to);
    const res = resolveSlots(slots, layout);
    const targets = [...res.values()];
    assert.equal(res.size, items.length > 0 ? slots.length : 0, "every item still has a slot");
    assert.equal(new Set(targets).size, targets.length, "no two items in one slot (swap)");
  }
});

test("editor (drag & drop): stacks are identified by tag, then by item id near their last slot", () => {
  const items = [
    { from: 0, id: "minecraft:netherite_sword" },
    { from: 1, id: "minecraft:wind_charge" },
    { from: 2, id: "minecraft:potion", data: 33 },
    { from: 3, id: "minecraft:potion", data: 33 },
  ];
  // Player dragged the sword to 5 (tag survived), the wind charges lost the tag, potions swapped.
  const stacks = [
    { slot: 5, from: 0, id: "minecraft:netherite_sword", count: 1 },
    { slot: 8, from: undefined, id: "minecraft:wind_charge", count: 16 },
    { slot: 3, from: 2, id: "minecraft:potion", count: 1 },
    { slot: 2, from: 3, id: "minecraft:potion", count: 1 },
    { slot: 30, from: undefined, id: "minecraft:dirt", count: 1 },
  ];
  const got = identifyStacks(stacks, items);
  const map = Object.fromEntries(got.map((g) => [g.from, g.slot]));
  assert.deepEqual(map, { 0: 5, 1: 8, 2: 3, 3: 2 });
  assert.equal(new Set(got.map((g) => g.slot)).size, got.length, "no duplicates");
  assert.ok(!got.some((g) => g.slot === 30), "foreign items are ignored");
  assert.match(src("layout.js"), /#layout:/, "lore tag used to follow stacks");
});

// =============================================================================
//  12. Companion
// =============================================================================
test("TOJI WORM: only in the lobby / AFK garden, follows behind, snaps after teleports", () => {
  assert.equal(companionAllowed("lobby"), true);
  assert.equal(companionAllowed("afk"), true);
  assert.equal(companionAllowed("ffa"), false);
  assert.equal(companionAllowed("duel"), false);
  assert.equal(companionAllowed("lobby", true), false, "hidden during a flash");
  const owner = { x: 10, y: 64, z: 10 };
  let cur = { x: 10, y: 64, z: 5 };
  for (let i = 0; i < 40; i++) cur = followStep(cur, owner, { x: 0, z: 1 }).pos;
  assert.ok(Math.abs(cur.z - (10 - 1.3)) < 0.1, "settles 1.3 blocks behind");
  assert.equal(followStep(cur, owner, { x: 0, z: 1 }).moved, false, "no jitter once there");
  const far = followStep({ x: 0, y: 64, z: 0 }, { x: 100, y: 64, z: 0 }, { x: 1, z: 0 });
  assert.equal(far.pos.x, 100 - 1.3, "snaps when far away");
  const p = prof("w1", "Worm");
  assert.equal(equipCompanion(p, "toji_worm"), false, "locked until the questline is done");
  grantUnlocks(p, { companions: ["toji_worm"] });
  assert.equal(equipCompanion(p, "toji_worm"), true);
  assert.equal(equipCompanion(p, ""), true, "unequip");
});

test("TOJI WORM: V2.4.0 players who already finished the questline get it on join, once", () => {
  const p = prof("w2", "Old", { quests: { active: "", prog: {}, done: ["toji_1", "toji_2", "toji_3"], claimed: ["toji_1", "toji_2", "toji_3"], started: {} } });
  p.cos.titles = ["hired_killer"];
  p.cos.flashes = ["blitz", "clash", "domain"];
  const r = repairRewards(p);
  assert.deepEqual(r.companions, ["toji_worm"]);
  assert.deepEqual(r.titles, [], "nothing granted twice");
  assert.deepEqual(repairRewards(p).companions, [], "idempotent");
  assert.equal(cosOf(p).companion, "", "unlocked, not forced on");
});

// =============================================================================
//  Migration 24 -> 25 + transfer
// =============================================================================
test("migration V2.4.0 -> V2.4.1: additive, idempotent, stats + choices kept", () => {
  const v240 = {
    id: "m1", name: "Mig", elo: 1333, kills: 70, deaths: 30, playtime: 12345, mace: "fireworks",
    layouts: { "mace:fireworks": { 0: 3 }, sword: { 1: 2 } },
    cos: { title: "rookie", flash: "ratio", titles: ["rookie"], flashes: ["ratio"] },
    quests: { active: "toji_2", prog: { toji_2: { k: 3 } }, done: ["toji_1"], claimed: ["toji_1"], started: {} },
    secret: { buttons: ["red"] }, dataVersion: DATA_VERSION_V240,
  };
  assert.equal(isPreV24(v240), false, "no pre_v2_4 backup for V2.4.0 data");
  assert.equal(needsV24(v240), true, "but it needs the V2.4.1 step (pre_v2_4_1 backup)");
  const before = JSON.parse(JSON.stringify(v240));
  assert.equal(applyV24Defaults(v240), true);
  assert.equal(v240.dataVersion, DATA_VERSION);
  assert.ok(DATA_VERSION >= 25, "V2.4.1 = 25, V2.5 = 26");
  for (const k of ["elo", "kills", "deaths", "playtime", "mace"]) assert.equal(v240[k], before[k], k);
  assert.deepEqual(v240.layouts, before.layouts);
  assert.deepEqual(v240.quests, before.quests);
  assert.equal(v240.cos.title, "rookie");
  assert.deepEqual(v240.cos.flashes, ["ratio"]);
  assert.equal(v240.cos.companion, "");
  assert.deepEqual(v240.cos.companions, []);
  assert.equal(v240.spear, undefined, "Spear variant only written once picked");
  const once = JSON.stringify(v240);
  assert.equal(applyV24Defaults(v240), false, "idempotent");
  assert.equal(JSON.stringify(v240), once);
  const bad = { id: "m2", name: "Bad", spear: 7, dataVersion: 24, cos: {}, quests: {}, layouts: {}, secret: {} };
  applyV24Defaults(bad);
  assert.equal(bad.spear, undefined);
  assert.equal(bad.legacy_spear, 7, "bad data is kept aside, never silently thrown away");
  assert.match(src("data.js"), /pre_v2_4_1/, "backup before the V2.4.1 migration");
});

test("transfer: Spear variant + companions travel; local choices win on merge", () => {
  const c = cleanV24Fields({ spear: "perma", cos: { title: "", flash: "", titles: [], flashes: [], companion: "toji_worm", companions: ["toji_worm", "nope"] } }, "X", []);
  assert.equal(c.spear, "perma");
  assert.deepEqual(c.cos.companions, ["toji_worm"]);
  assert.equal(c.cos.companion, "toji_worm");
  assert.equal(cleanV24Fields({ spear: "laser" }, "X", []).spear, undefined, "unknown variant dropped");
  const local = prof("t1", "T", { spear: "noely" });
  const merged = mergeV24({ ...prof("t1", "T"), spear: "fireworks", cos: { title: "", flash: "", titles: [], flashes: [], companion: "toji_worm", companions: ["toji_worm"] } }, local);
  assert.equal(merged.spear, "noely", "local Spear choice kept");
  assert.deepEqual(merged.cos.companions, ["toji_worm"], "unlock merged");
});

// =============================================================================
//  5-7. Victory Flash: movement, reactions, VFX, prompt
// =============================================================================
const K0 = { x: 1000.5, y: 141, z: 0.5 };
const A0 = { x: 1004, y: 141, z: 0.5 };

test("flashes: every flash moves the killer AND the victim reacts (multi-stage)", () => {
  for (const id of FLASH_IDS) {
    const tl = flashTimeline(id);
    const kSteps = tl.filter((s) => s.k === "killer");
    const moves = kSteps.filter((s) => ["dash", "glide", "hop"].includes(s.op));
    const reactions = new Set(tl.filter((s) => s.k === "actor").map((s) => s.op));
    assert.ok(kSteps.length >= 3, `${id}: >= 3 killer stages`);
    assert.ok(moves.length >= 1, `${id}: the killer actually moves`);
    assert.ok(reactions.size >= 3, `${id}: >= 3 different victim reactions (${[...reactions]})`);
    assert.ok(tl.every((s) => s.t <= FLASHES[id].ticks), `${id}: inside its length`);
    assert.ok(FLASHES[id].ticks <= CONFIG.v24.flash.maxTicks);
    for (const s of tl) {
      if (s.k === "burst") for (const pid of s.ids) assert.ok(FLASH_PARTICLES.has(pid), `${id}: burst ${pid}`);
      if (s.k === "killer" && s.trail) assert.ok(FLASH_PARTICLES.has(s.trail), `${id}: trail ${s.trail}`);
      if (s.k === "p" && COLOR_PARTICLES.has(s.id)) assert.ok(s.rgb || s.rainbow, `${id}: ${s.id} needs a colour`);
    }
  }
});

test("flashes: each of the 8 is distinct (different steps, sounds and colours)", () => {
  const sig = FLASH_IDS.map((id) => JSON.stringify(flashTimeline(id).map((s) => [s.t, s.k, s.op ?? s.id ?? ""])));
  assert.equal(new Set(sig).size, FLASH_IDS.length);
});

test("flashes: no particle spam (per-flash and per-tick budget)", () => {
  for (const id of FLASH_IDS) {
    const b = particleBudget(id);
    assert.ok(b.total <= 650, `${id}: ${b.total} particles in total`);
    assert.ok(b.peak <= 130, `${id}: ${b.peak} particles in its busiest tick`);
  }
});

test("killer moves stay in range, are staged per tick, hops land where they took off", () => {
  const fr = flashFrame(K0, A0, 0);
  const far = killerPath(fr, { op: "dash", to: "A@0,40,0" })[0].pos;
  assert.ok(Math.hypot(far.x - K0.x, far.z - K0.z) <= KILLER_RANGE.h + 1e-9, "clamped");
  const glide = killerPath(fr, { op: "glide", to: "A@0,-1.5,0", dur: 6 });
  assert.equal(glide.length, 6, "one teleport per tick");
  for (let i = 1; i < glide.length; i++) assert.ok(Math.hypot(glide[i].pos.x - glide[i - 1].pos.x, glide[i].pos.z - glide[i - 1].pos.z) < 1.5, "smooth");
  const hop = killerPath(fr, { op: "hop", h: 9, dur: 8 });
  assert.ok(Math.max(...hop.map((e) => e.pos.y)) <= K0.y + KILLER_RANGE.up + 1e-9);
  assert.equal(hop.at(-1).pos.y, K0.y);
  for (const e of [...glide, ...hop]) assert.ok([e.pos.x, e.pos.y, e.pos.z, e.face.x, e.face.y, e.face.z].every(Number.isFinite));
});

test("victim reactions: knockback goes away from the killer, launch goes up, land comes down", () => {
  const fr = flashFrame(K0, A0, 0);
  const knock = actorPath(fr, "knock");
  assert.ok(knock.at(-1).pos.x > A0.x + 1, "knocked away from the killer (+x)");
  const launch = actorPath(fr, "launch");
  assert.ok(launch.at(-1).pos.y > A0.y + 2);
  fr.a = launch.at(-1).pos;
  assert.equal(actorPath(fr, "land").at(-1).pos.y, A0.y, "back on the ground");
  fr.a = { ...A0 };
  const dodge = actorPath(fr, "dodge");
  assert.ok(Math.abs(dodge.at(-1).pos.z - A0.z) > 0.5, "sidestep");
  assert.equal(actorPath(fr, "shake").length, 4, "no-no head shake");
  assert.deepEqual(actorPath(fr, "vanish"), [], "vanish is not a movement");
  for (const op of ["face", "lookup", "back", "stepback", "dodge", "dodgeL", "knock", "launch", "lift", "land", "drop", "surprised", "stagger", "shake", "spin"]) {
    for (const e of actorPath(fr, op)) {
      assert.ok(Math.hypot(e.pos.x - A0.x, e.pos.z - A0.z) <= ACTOR_RANGE.h + 1e-9, op);
      assert.ok([e.pos.x, e.pos.y, e.pos.z].every(Number.isFinite), op);
    }
  }
});

test("OOH A BUTTON: big multi-colour confetti in every direction, comedic sounds, reaction before vanishing", () => {
  const tl = flashTimeline("button");
  const bursts = tl.filter((s) => s.k === "burst");
  assert.ok(bursts.length >= 3, "several bursts");
  const fr = flashFrame(K0, A0, 0);
  const pts = bursts.flatMap((b) => burstPoints(fr, b));
  assert.ok(pts.length >= 100, "big");
  assert.ok(new Set(pts.map((p) => p.rgb.join())).size >= 6, "many colours");
  const c = { x: pts.reduce((a, p) => a + p.dir.x, 0), y: pts.reduce((a, p) => a + p.dir.y, 0), z: pts.reduce((a, p) => a + p.dir.z, 0) };
  assert.ok(Math.hypot(c.x, c.y, c.z) / pts.length < 0.1, "spread in every direction (directions cancel out)");
  assert.ok(pts.some((p) => p.dir.y > 0.8) && pts.some((p) => p.dir.y < -0.8), "up and down too");
  const ids = new Set(tl.filter((s) => s.k === "s").map((s) => s.id));
  for (const funny of ["mob.chicken.plop", "random.toast", "mob.villager.no"]) assert.ok(ids.has(funny), funny);
  const vanishAt = tl.find((s) => s.k === "actor" && s.op === "vanish").t;
  assert.ok(tl.filter((s) => s.k === "actor" && s.t < vanishAt && s.op !== "vanish").length >= 6, "reacts before vanishing");
  assert.ok(tl.find((s) => s.k === "burst").t < vanishAt, "confetti first");
  assert.ok(tl.some((s) => s.k === "killer" && s.op === "glide") && tl.some((s) => s.k === "button" && s.op === "press"), "clear player sequence: walk to the button, press it");
});

test("prompt text: wording + countdown, Sneak only (no B-button claim)", () => {
  const t = promptText("OOH A BUTTON", 47);
  assert.match(t, /VICTORY FLASH AVAILABLE/);
  assert.match(t, /SNEAK/);
  assert.match(t, /2\.4s/);
  assert.doesNotMatch(t, /\bB\b/);
  assert.match(promptText("x", -5), /0\.0s/);
  const hud = JSON.parse(readFileSync(new URL("../packs/TierPVP_RP/ui/hud_screen.json", import.meta.url), "utf8"));
  assert.equal(hud.tpvp_flash_prompt.anchor_from, "bottom_middle", "bottom of the screen");
  assert.ok(hud.tpvp_flash_prompt.offset[1] < -40, "above the hotbar, not on it");
  assert.match(hud.hud_title_text.bindings[1].source_property_name, /§j§f§p/, "never shown as a big centre title");
  assert.ok(hud.root_panel.modifications.some((m) => JSON.stringify(m).includes("tpvp_flash_prompt")));
});

// ---- simulated runtime with a real tick queue ---------------------------------
const queue = [];
let tick = 1000;
let runSeq = 0;
system.currentTick = tick;
system.runTimeout = (f, d = 1) => {
  const id = ++runSeq;
  queue.push({ id, at: tick + Math.max(1, d | 0), f });
  return id;
};
system.clearRun = (id) => {
  const i = queue.findIndex((q) => q.id === id);
  if (i >= 0) queue.splice(i, 1);
};
function advance(n) {
  const end = tick + n;
  for (;;) {
    queue.sort((a, b) => a.at - b.at || a.id - b.id);
    const q = queue[0];
    if (!q || q.at > end) break;
    queue.shift();
    tick = q.at;
    system.currentTick = tick;
    q.f();
  }
  tick = end;
  system.currentTick = tick;
}
const particles = [];
const fakeDim = {
  spawnParticle: (id, at, vars) => particles.push({ id, at, vars }),
  spawnEntity: (_type, at) => mkEntity(`standin${++runSeq}`, at),
  getBlock: () => undefined,
  playSound: () => {},
  runCommand: () => ({ successCount: 0 }),
};
world.getDimension = () => fakeDim;
const players = [];
world.getAllPlayers = () => players;

function mkEntity(id, at) {
  const e = {
    id,
    isValid: true,
    location: { ...at },
    moves: [],
    teleport(pos, o = {}) {
      e.location = { ...pos };
      e.moves.push({ pos: { ...pos }, o, t: tick });
    },
    addTag: () => {},
    triggerEvent: () => {},
    remove: () => (e.isValid = false),
    addEffect: () => {},
    removeEffect: () => {},
  };
  return e;
}

function simPlayer(id, at, arenaId) {
  const p = mkEntity(id, at);
  Object.assign(p, {
    name: `P${id}`,
    rot: { x: 5, y: -90 },
    titles: [],
    lock: [],
    getRotation: () => ({ ...p.rot }),
    inputPermissions: { setPermissionCategory: (_c, on) => p.lock.push(on) },
    camera: { setCamera: () => {}, fade: () => {}, clear: () => {} },
    onScreenDisplay: { setActionBar: () => {}, setTitle: (t) => p.titles.push(t) },
    getComponent: () => ({ currentValue: 20, effectiveMax: 20 }),
    sendMessage: () => {},
    playSound: () => {},
  });
  const s = session(p);
  s.mode = "ffa";
  s.arenaId = arenaId;
  players.push(p);
  return p;
}

test("flash runtime (simulated ticks): bottom prompt -> SNEAK -> killer moves, victim reacts, killer put back", () => {
  const k = simPlayer("sk1", K0, "ffa_sim41");
  const v = simPlayer("sv1", A0, "ffa_sim41");
  profileOf(v).settings = { ...(profileOf(v).settings ?? {}), watchFlashes: false }; // stand-in plays the victim
  equipFlash(profileOf(k), "spark");
  // farmed kill -> no prompt, no flash
  emitV24({ type: "kill", killer: k, victim: v, mode: "ffa", farm: 0, where: A0 });
  assert.equal(k.titles.length, 0, "no prompt for a farmed kill");
  emitV24({ type: "kill", killer: k, victim: v, mode: "ffa", farm: 1, where: A0 });
  assert.ok(k.titles.at(-1).startsWith("§j§f§p"), "bottom prompt marker");
  assert.match(k.titles.at(-1), /VICTORY FLASH AVAILABLE/);
  assert.equal(tryStart(k), true);
  assert.equal(k.titles.at(-1), "§j§f§p", "prompt cleared on activation");
  assert.deepEqual(k.lock, [false], "killer frozen while it plays");
  const total = FLASHES.spark.ticks;
  advance(Math.floor(total / 2));
  assert.ok(k.moves.length >= 3, `killer moved in stages (${k.moves.length} teleports)`);
  const xs = new Set(k.moves.map((m) => m.pos.x.toFixed(2) + m.pos.z.toFixed(2)));
  assert.ok(xs.size >= 3, "to several different places");
  assert.ok(k.moves.every((m) => m.o.facingLocation), "always facing something (the victim / a pose target)");
  const colored = particles.filter((p) => p.vars?.v?.["variable.color"]);
  assert.ok(colored.length > 0, "coloured particles carry variable.color");
  advance(total);
  assert.equal(flashState().running, 0, "ended");
  assert.deepEqual(k.location, K0, "killer back on the exact spot");
  const last = k.moves.at(-1);
  assert.deepEqual(last.o.rotation, { x: 5, y: -90 }, "and rotation");
  assert.deepEqual(k.lock, [false, true], "movement given back");
  assert.equal(session(k).flashUntil, undefined);
});

test("flash runtime (simulated ticks): prompt expires by itself; a victim leaving mid-flash still puts the killer back", () => {
  const k = simPlayer("sk2", K0, "ffa_sim42");
  const v = simPlayer("sv2", A0, "ffa_sim42");
  equipFlash(profileOf(k), "blitz") || grantUnlocks(profileOf(k), { flashes: ["blitz"] });
  equipFlash(profileOf(k), "blitz");
  emitV24({ type: "kill", killer: k, victim: v, mode: "ffa", farm: 1, where: A0 });
  assert.equal(flashState().pending >= 1, true);
  advance(CONFIG.v24.flash.windowTicks + CONFIG.v241.flash.promptEveryTicks * 2);
  // (runInterval is not simulated by the stub, so expiry happens on the next SNEAK)
  assert.equal(tryStart(k), false, "too late");
  assert.equal(k.titles.at(-1), "§j§f§p", "prompt hidden after expiry");
  // New kill; the victim respawns and is held at the scene (watches flashes);
  // start; the victim disconnects mid-flash.
  emitV24({ type: "kill", killer: k, victim: v, mode: "ffa", farm: 1, where: A0 });
  // (what combat.js entityDie does to a dead player before the respawn hold - V2.6 checks it)
  Object.assign(session(v), { mode: "lobby", arenaId: undefined });
  assert.equal(victimHeld(v), true, "victim waits at the scene");
  assert.equal(tryStart(k), true);
  assert.equal(flashState().busyPlayers, 2, "the real victim plays the part");
  advance(20);
  assert.ok(k.moves.length > 0);
  flashAbortFor(v.id);
  assert.equal(flashState().running, 0);
  assert.equal(flashState().busyPlayers, 0, "the victim who left is not stuck as 'busy' (would be unhittable after rejoining)");
  assert.equal(flashState().holds, 0);
  assert.deepEqual(k.location, K0, "killer restored after an abort too");
  // Killer leaving: never teleported (they may already be in the lobby).
  emitV24({ type: "kill", killer: k, victim: v, mode: "ffa", farm: 1, where: A0 });
  assert.equal(tryStart(k), true);
  advance(20);
  const n = k.moves.length;
  const where = { ...k.location };
  flashAbortFor(k.id);
  assert.equal(k.moves.length, n, "no teleport for a killer who left / died");
  assert.deepEqual(k.location, where);
  advance(200);
  assert.equal(k.moves.length, n, "no leftover step runs after the abort");
});

test("flash runtime: the killer move uses tryTeleport with checkForBlocks when available (no walls)", () => {
  assert.match(src("flash.js"), /tryTeleport\(pos, \{ facingLocation: face, checkForBlocks: true \}\)/);
  assert.match(src("quests.js"), /titleBusyUntil/, "quest tracker waits while the prompt is up");
});

// =============================================================================
//  9-10. Cosmic transformation + Black hole visual
// =============================================================================
test("Cosmic: gather -> rise -> charge -> burst, the player visibly rises then hovers", () => {
  const total = CONFIG.events.cosmic.cutsceneTicks;
  assert.equal(L.cosmicStage(0, total), "gather");
  assert.equal(L.cosmicStage(Math.round(total * 0.5), total), "rise");
  assert.equal(L.cosmicStage(total - 2, total), "charge");
  assert.equal(L.cosmicStage(total, total), "burst");
  const hs = [];
  for (let t = 0; t < total; t += 2) hs.push(L.cosmicRiseHeight(t, total));
  assert.equal(hs[0], 0);
  assert.ok(Math.max(...hs) > 2 && Math.max(...hs) < 2.5, "about 2 blocks: below fall-damage height");
  const rise = hs.slice(Math.ceil((total * 0.3) / 2), Math.floor((total * 0.8) / 2));
  for (let i = 1; i < rise.length; i++) assert.ok(rise[i] >= rise[i - 1] - 1e-9, "monotonic rise");
  const g = L.cosmicGatherPoints({ x: 0, y: 0, z: 0 }, 0, total);
  const g2 = L.cosmicGatherPoints({ x: 0, y: 0, z: 0 }, Math.round(total * 0.28), total);
  assert.ok(Math.hypot(g2[0].x, g2[0].z) < Math.hypot(g[0].x, g[0].z), "energy flies inward");
});

test("Cosmic: control is always restored; rise uses tryTeleport (a ceiling stops it); rules untouched", () => {
  const ev = src("events.js");
  assert.match(ev, /function startCosmicPower\(ev\) \{\n  const p = cosmicPlayer\(ev\);\n  if \(!p \|\| session\(p\)\.arenaId !== ev\.arenaId\) return finish\(ev, "special-left"\);\n  unfreeze\(p\);/, "power start unfreezes first");
  assert.match(ev, /tryTeleport\(\{ x: base\.x, y: base\.y \+ h, z: base\.z \}/);
  assert.match(ev, /ev\.data\.phase !== "cutscene"\) return;/, "rise steps stop once power starts");
  assert.deepEqual(CONFIG.events.cosmic.supernova, { flightTicks: 60, holeTicks: 80, radius: 10, pull: 0.7, coreDamage: 2 }, "Blackhole balance unchanged");
});

test("Black hole visual: sphere + 2 rotating rings + inward swirl, expands and collapses, light on particles", () => {
  const c = { x: 0, y: 100, z: 0 };
  const total = CONFIG.events.cosmic.supernova.holeTicks;
  assert.equal(L.blackHoleScale(0, total), 0);
  assert.ok(L.blackHoleScale(20, total) > 0.8);
  assert.equal(L.blackHoleScale(total, total), 0);
  const f = L.blackHoleVisual(c, 20, total);
  assert.equal(f.sphere.length, 12);
  assert.equal(f.rings.length, 20);
  assert.equal(f.swirl.length, 12);
  assert.ok(f.sphere.length + f.rings.length + f.swirl.length <= 44, "budget per frame");
  const f2 = L.blackHoleVisual(c, 22, total);
  assert.notDeepEqual(f.rings[0], f2.rings[0], "rings rotate");
  assert.equal(f2.sphere.length, 0, "shell drawn every 4 ticks only");
  const r1 = Math.hypot(f.swirl[0].x, f.swirl[0].z);
  const r2 = Math.hypot(L.blackHoleVisual(c, 24, total).swirl[0].x, L.blackHoleVisual(c, 24, total).swirl[0].z);
  assert.ok(r2 < r1, "swirl moves inward");
  assert.ok(new Set(f.rings.map((p) => p.y.toFixed(2))).size > 2, "rings are tilted");
});

test("Black hole is shown on a hit AND on a miss (in the arena: real hole; outside: visual only)", () => {
  const ev = src("events.js");
  assert.match(ev, /openBlackHole\(ev, info\.owner, loc\);/, "hit (player or block) -> hole");
  assert.match(ev, /if \(info\.kind === "nova" && !ev\.data\.hole\) openBlackHole\(ev, info\.owner, info\.last\);/, "projectile gone -> hole at its last spot");
  assert.match(ev, /else if \(!ev\.data\.hole\) ghostBlackHole\(ev, info\.last\);/, "flew out of the arena -> visual collapse there, no pull");
  assert.match(ev, /drawBlackHole\(\{ x: h\.center\.x/, "real hole uses the new visual");
  const ghost = ev.slice(ev.indexOf("function ghostBlackHole"), ev.indexOf("function openBlackHole"));
  assert.doesNotMatch(ghost, /applyKnockback|applyDamage/, "the miss visual never pulls or hurts");
});

test("all flash / event particle + sound ids are in the vanilla lists (same check as validate)", () => {
  const list = (f) => new Set(readFileSync(new URL(`../tools/${f}`, import.meta.url), "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#")));
  const P = list("vanilla-particles.txt");
  const S = list("vanilla-sounds.txt");
  // V2.11: tpvp:* ids are our own resource-pack particles (checked in v211-flash.test.mjs + validate)
  for (const id of FLASH_PARTICLES) assert.ok(id.startsWith("tpvp:") || P.has(id), id);
  for (const id of FLASH_SOUNDS) assert.ok(S.has(id), id);
});
