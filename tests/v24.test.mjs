// V2.4: Mace variants, layouts, effects, bucket fix, quests, Victory Flashes,
// titles, secret buttons, migration + export/import of the new data.
// All of this is Node-side SIMULATION (pure logic + stubbed Minecraft APIs);
// nothing here replaces an in-game / multiplayer playtest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameMode } from "@minecraft/server";
import { CONFIG } from "../packs/TierPVP_BP/scripts/config.js";
import { getKit, KITS } from "../packs/TierPVP_BP/scripts/kits.js";
import { shouldSetGameMode } from "../packs/TierPVP_BP/scripts/kitapply.js";
import { bucketCandidates, fireworkAllowedLeft, GRAVITY_BLOCKS } from "../packs/TierPVP_BP/scripts/kitrules.js";
import { variantItems, resolveSlots, layoutFromEntries, effectsToKeep, cleanLayout, MACE_VARIANT_IDS, maceVariantOf, layoutKey } from "../packs/TierPVP_BP/scripts/loadout.js";
import { moveItem, storeLayout, layoutOf, defaultSlotsOf, editorItems } from "../packs/TierPVP_BP/scripts/layout.js";
import * as QL from "../packs/TierPVP_BP/scripts/questlogic.js";
import { victimCooldownOk, trackerText } from "../packs/TierPVP_BP/scripts/quests.js";
import { TITLES, FLASHES, FLASH_IDS, grantAchievements, grantUnlocks, equipTitle, equipFlash, computeDynamic, hasTitle, titleTag, cosOf } from "../packs/TierPVP_BP/scripts/cosmetics.js";
import { flashTimeline, flashFrame, flashBlockReason, FLASH_PARTICLES, FLASH_SOUNDS, particlePoints, linePoints, cameraShot, point } from "../packs/TierPVP_BP/scripts/flashscript.js";
import { pickButtonCells, SECRET_BUTTONS, BUTTON_AREAS } from "../packs/TierPVP_BP/scripts/buttons.js";
import { changedKeys } from "../packs/TierPVP_BP/scripts/titlefx.js";
import { applyV24Defaults, needsV24, v24Defaults } from "../packs/TierPVP_BP/scripts/migrate.js";
import { validateProfile, cleanV24Fields, mergeV24, v24Additions, planImport, profileToWrite } from "../packs/TierPVP_BP/scripts/transfer.js";
import { emitV24 } from "../packs/TierPVP_BP/scripts/v24hooks.js";
import { tryStart, flashState, flashAbortFor, previewFlash } from "../packs/TierPVP_BP/scripts/flash.js";
import { session } from "../packs/TierPVP_BP/scripts/state.js";
import { profileOf } from "../packs/TierPVP_BP/scripts/data.js";

const src = (f) => readFileSync(new URL(`../packs/TierPVP_BP/scripts/${f}`, import.meta.url), "utf8");
const blank = () => ({ id: "1", name: "A", elo: 1000, kills: 0, wins: 0, bestStreak: 0, ...v24Defaults() });

// ---------------------------------------------------------------- 1. bucket bug root cause
test("bucket fix: admins coming from the lobby (Adventure) get Survival in fights", () => {
  assert.equal(shouldSetGameMode(GameMode.Adventure, GameMode.Survival, true), true, "the old code skipped this -> liquids vanished");
  assert.equal(shouldSetGameMode(GameMode.Creative, GameMode.Survival, true), false, "an admin building in Creative is left alone");
  assert.equal(shouldSetGameMode(GameMode.Adventure, GameMode.Survival, false), true);
  assert.equal(shouldSetGameMode(GameMode.Survival, GameMode.Survival, false), false);
  assert.match(src("kitapply.js"), /shouldSetGameMode\(player\.getGameMode\(\), gameMode, player\.hasTag\("tpvp_admin"\)\)/);
});

const blk = (typeId, x = 5, y = 141, z = 7) => ({ typeId, x, y, z, location: { x, y, z } });
test("bucket fix: every cell Bedrock may fill is judged (replaceable / waterloggable / face)", () => {
  assert.deepEqual(bucketCandidates(blk("minecraft:short_grass"), "Up"), [{ x: 5, y: 141, z: 7 }], "plants are replaced in place");
  assert.deepEqual(bucketCandidates(blk("minecraft:stone"), "Up"), [{ x: 5, y: 142, z: 7 }]);
  assert.deepEqual(bucketCandidates(blk("minecraft:stone"), "North"), [{ x: 5, y: 141, z: 6 }]);
  assert.deepEqual(bucketCandidates(blk("minecraft:oak_stairs"), "East", "minecraft:water_bucket"), [{ x: 5, y: 141, z: 7 }, { x: 6, y: 141, z: 7 }], "water may waterlog the stairs");
  assert.deepEqual(bucketCandidates(blk("minecraft:oak_stairs"), "East", "minecraft:lava_bucket"), [{ x: 6, y: 141, z: 7 }], "lava never waterlogs");
  assert.deepEqual(bucketCandidates(undefined, "Up"), []);
});

test("bucket fix: denials always tell the player why; cleanup is NOT disabled", () => {
  const p = src("protection.js");
  assert.match(p, /bucketCandidates\(ev\.block, ev\.blockFace, id\)/);
  assert.match(p, /const deny = \(why\) =>/);
  assert.match(p, /placed\.set\(key\(c\.x, c\.y, c\.z\), \{[^}]*liquid: true, owner: player\.id/);
  const k = src("kitrules.js");
  assert.match(k, /export function cleanLiquids|function cleanLiquids/, "Trapper liquid cleanup still exists");
  assert.match(k, /guarded\(/, "other players' fresh placements are protected from Trapper cleanup / repair");
});

// ---------------------------------------------------------------- 2. Mace variants
test("Mace: enchanted diamond armour + same maces in all variants; elytra per variant", () => {
  const kit = getKit("mace");
  assert.ok(kit.rules.maceVariants);
  for (const piece of ["head", "chest", "legs", "feet"]) {
    assert.match(kit.armor[piece].id, /diamond_/);
    assert.ok(Object.keys(kit.armor[piece].ench ?? {}).length > 0, `${piece} enchanted`);
  }
  const maces = (items) => items.filter((i) => i.id === "minecraft:mace").map((i) => JSON.stringify(i.ench));
  const base = maces(kit.items);
  for (const v of MACE_VARIANT_IDS) {
    const items = variantItems(kit, v);
    assert.deepEqual(maces(items), base, `${v}: maces + enchantments unchanged`);
    const slots = items.map((i) => i.slot);
    assert.equal(new Set(slots).size, slots.length, `${v}: no duplicate slots`);
    const ely = items.find((i) => i.id === "minecraft:elytra");
    const rockets = items.find((i) => i.id === "minecraft:firework_rocket");
    if (v === "perma") assert.ok(ely && !rockets && !/20s/.test(ely.name ?? ""));
    if (v === "fireworks") {
      assert.ok(ely && rockets);
      assert.equal(rockets.count, 64);
      assert.equal(ely.durabilityLeft, undefined, "full durability");
    }
    if (v === "noely") assert.ok(!ely && !rockets);
  }
  assert.equal(kit.items.filter((i) => i.id === "minecraft:mace").length >= 1, true);
  assert.equal(maceVariantOf({}), CONFIG.v24.mace.defaultVariant);
  assert.equal(maceVariantOf({ mace: "noely" }), "noely");
  assert.equal(maceVariantOf({ mace: "hack" }), CONFIG.v24.mace.defaultVariant);
});

test("Mace FIREWORKS: elytra drain is calculated (~25 s of flight), not a blind 4x", () => {
  assert.equal(fireworkAllowedLeft(0), 432);
  assert.equal(fireworkAllowedLeft(25 * 20), 1, "the whole bar is used after 25 s");
  const mid = fireworkAllowedLeft(12.5 * 20);
  assert.ok(Math.abs(mid - 216) <= 1, `half way: ${mid}`);
  const perSecond = (432 - 1) / 25;
  assert.ok(perSecond > 17 && perSecond < 17.5, "17.24 per second total (vanilla 1 + script 16.24)");
  assert.notEqual(perSecond, 4, "not 4x vanilla");
  assert.ok(fireworkAllowedLeft(100 * 20) >= 1, "never below 1");
});

// ---------------------------------------------------------------- 3. layouts
test("layouts: resolve never puts two items in one slot; moving swaps", () => {
  const defaults = [0, 1, 2, 3, 8];
  const m = resolveSlots(defaults, { 0: 8, 1: 8, 2: 99 });
  const finals = [...m.values()];
  assert.equal(new Set(finals).size, finals.length);
  assert.equal(m.get(0), 8, "first claim wins, the duplicate is dropped");
  const lay = moveItem(defaults, undefined, 0, 3);
  assert.equal(lay["0"], 3);
  assert.equal(lay["3"], 0, "whatever was in slot 3 swapped into slot 0");
  assert.equal(cleanLayout({ 0: -1, 1: 36, x: 2 }, defaults), undefined, "invalid layouts are dropped");
});

test("layouts: editor arrangement -> layout; RESTORE DEFAULTS deletes it; per Mace variant", () => {
  const defaults = [0, 1, 2];
  const { layout, missing } = layoutFromEntries([{ slot: 5, from: 0, count: 1 }, { slot: 0, from: 1, count: 1 }], defaults);
  assert.deepEqual(layout, { 0: 5, 1: 0 });
  assert.deepEqual(missing, [2]);
  const p = blank();
  assert.equal(storeLayout(p, "sword", undefined, moveItem(defaultSlotsOf("sword"), undefined, 0, 9)), true);
  assert.ok(layoutOf(p, "sword"));
  assert.equal(storeLayout(p, "sword", undefined, undefined), true);
  assert.equal(layoutOf(p, "sword"), undefined, "defaults restored");
  assert.notEqual(layoutKey("mace", "perma"), layoutKey("mace", "fireworks"));
  const it = editorItems("mace", "fireworks");
  assert.ok(it.some((i) => i.id === "minecraft:firework_rocket"));
  assert.ok(editorItems("mace", "noely").every((i) => i.id !== "minecraft:elytra"));
  assert.match(src("kitapply.js"), /resolveSlots\(defaultSlots, profile\?\.layouts\?\.\[layoutKey\(kit\.id, variant\)\](, offhandOk)?\)/, "applied on every give / refill");
  assert.match(src("layout.js"), /ItemLockMode\.inventory/, "editor items can be moved but not dropped");
});

// ---------------------------------------------------------------- 4. potion effects across refills
test("effects: exact remaining time kept, never extended / stacked; event + kit effects excluded", () => {
  const snap = [
    { id: "minecraft:speed", duration: 1234, amplifier: 1 },
    { id: "speed", duration: 9999, amplifier: 3 }, // duplicate: first one wins, no stacking
    { id: "absorption", duration: 2000, amplifier: 0 },
    { id: "instant_health", duration: 1, amplifier: 0 },
    { id: "strength", duration: 600, amplifier: 0 }, // Murderer's
    { id: "saturation", duration: 99999, amplifier: 0 },
    { id: "fire_resistance", duration: 1, amplifier: 0 },
  ];
  const keep = effectsToKeep(snap, { kitEffects: ["saturation"], eventOwned: (id) => id === "strength" });
  assert.deepEqual(keep, [{ id: "speed", duration: 1234, amplifier: 1 }]);
  assert.match(src("ffa.js"), /keepEffects: true/);
  assert.match(src("events.js"), /setEffectOwner/);
});

// ---------------------------------------------------------------- 5. Trapper sand / netherrack
test("Trapper: sand + netherrack in the kit; sand is a tracked gravity block", () => {
  const t = getKit("trapper");
  assert.ok(t.items.some((i) => i.id === "minecraft:sand"));
  assert.ok(t.items.some((i) => i.id === "minecraft:netherrack"));
  assert.ok(GRAVITY_BLOCKS.has("minecraft:sand"));
  assert.match(src("protection.js"), /trackFallingBlock\(/);
});

// ---------------------------------------------------------------- 6. quests
test("quests: only the active quest (and secret ones) progress; rewards granted exactly once", () => {
  const p = blank();
  const kill = { type: "kill", mode: "ffa", health: 1, weapon: "minecraft:diamond_sword", lifeKills: 1, killTicks: [0] };
  let r = QL.applyQuestEvent(p, kill);
  assert.equal(r.changed, false, "no active quest -> no progress");
  assert.equal(QL.startQuest(p, "first_blood", 10).ok, true);
  r = QL.applyQuestEvent(p, kill);
  assert.deepEqual(r.completed.map((d) => d.id), ["first_blood"]);
  assert.deepEqual(r.unlocked.titles, ["rookie"]);
  // exploits: completing again, restarting, repairing
  assert.deepEqual(QL.completeQuest(p, QL.questById("first_blood")), { titles: [], flashes: [], companions: [] });
  assert.equal(QL.startQuest(p, "first_blood").ok, false);
  assert.deepEqual(QL.repairRewards(p), { titles: [], flashes: [], companions: [] });
  assert.equal(cosOf(p).titles.filter((t) => t === "rookie").length, 1);
});

test("quests: chains are locked until the previous quest; progress survives cancel + kit change", () => {
  const p = blank();
  assert.equal(QL.startQuest(p, "toji_2").ok, false, "locked");
  assert.equal(QL.startQuest(p, "toji_1").ok, true);
  const k = (sinceLast, kit) => ({ type: "kill", mode: "ffa", health: 1, sinceLast, lifeKills: 2, killTicks: [0, 1], kitId: kit });
  QL.applyQuestEvent(p, k(100, "sword"));
  QL.applyQuestEvent(p, k(400, "mace")); // too slow: 8 s = 160 ticks
  assert.equal(QL.progressOf(p, "toji_1", "q"), 1);
  QL.cancelQuest(p);
  QL.applyQuestEvent(p, k(10, "axe"));
  assert.equal(QL.progressOf(p, "toji_1", "q"), 1, "nothing while cancelled");
  QL.startQuest(p, "toji_1");
  QL.applyQuestEvent(p, k(10, "axe"));
  QL.applyQuestEvent(p, k(10, "trapper"));
  assert.ok(QL.isDone(p, "toji_1"));
  assert.ok(cosOf(p).flashes.includes("blitz"));
  assert.equal(QL.startQuest(p, "toji_2").ok, true, "unlocked now");
});

test("quests: secret BUTTON LOVER counts without being active, is REDACTED until done", () => {
  const p = blank();
  const def = QL.questById("button_lover");
  assert.equal(QL.questName(p, def), "REDACTED");
  assert.equal(QL.questDesc(p, def), "REDACTED");
  assert.equal(QL.startQuest(p, "button_lover").ok, false, "can't be started by command");
  QL.applyQuestEvent(p, { type: "buttons", buttons: 2 });
  assert.equal(QL.isDone(p, "button_lover"), false);
  const r = QL.applyQuestEvent(p, { type: "buttons", buttons: 3 });
  assert.deepEqual(r.unlocked, { titles: ["button_man"], flashes: ["button"], companions: [] });
  assert.equal(QL.questName(p, def), "BUTTON LOVER");
  assert.deepEqual(QL.applyQuestEvent(p, { type: "buttons", buttons: 3 }).unlocked, { titles: [], flashes: [], companions: [] }, "no duplicate rewards");
});

test("quests: chain length + FOUR... the hardest quest needs a real chain and a 7-kill life", () => {
  assert.equal(QL.chainLength([0, 100, 200, 300], 300), 4);
  assert.equal(QL.chainLength([0, 100, 500, 600], 300), 2);
  const def = QL.questById("nanami_3");
  assert.ok(def.requires.includes("nanami_2"));
  assert.deepEqual(def.rewards.flashes, ["four_black"]);
});

test("quests: same victim counts at most once every 2 minutes (anti-farm)", () => {
  const cd = CONFIG.v24.quests.sameVictimCooldownSeconds * 20;
  assert.equal(victimCooldownOk("k1", "v1", 1000), true);
  assert.equal(victimCooldownOk("k1", "v1", 1000 + cd - 1), false);
  assert.equal(victimCooldownOk("k1", "v2", 1000 + 5), true, "a different victim counts");
  assert.equal(victimCooldownOk("k1", "v1", 1000 + cd + 1), true);
  const q = src("quests.js");
  assert.match(q, /e\.farm > 0/, "farmed / unrated kills never count");
});

test("quests: tracker text shows the active quest only", () => {
  const p = blank();
  assert.equal(trackerText(p), "");
  QL.startQuest(p, "nanami_1");
  assert.match(trackerText(p), /Clock In/);
  p.settings = { hints: true, questHud: false };
  assert.equal(trackerText(p), "", "turned off");
  const ui = JSON.parse(readFileSync(new URL("../packs/TierPVP_RP/ui/hud_screen.json", import.meta.url), "utf8"));
  assert.equal(ui.tpvp_quest_tracker.anchor_from, "top_right", "top right, away from the top-middle stats HUD");
  assert.match(ui.hud_title_text.bindings[1].source_property_name, /§j§t§q/);
});

// ---------------------------------------------------------------- 7. cosmetics / titles
test("cosmetics: unlocks are idempotent; locked items can't be equipped; dynamic titles follow the board", () => {
  const p = blank();
  assert.deepEqual(grantUnlocks(p, { titles: ["rookie", "rookie", "champion"], flashes: ["spark", "ratio"] }), { titles: ["rookie"], flashes: ["ratio"], companions: [] });
  assert.deepEqual(grantUnlocks(p, { titles: ["rookie"], flashes: ["ratio"] }), { titles: [], flashes: [], companions: [] });
  assert.equal(equipTitle(p, "hired_killer"), false);
  assert.equal(equipFlash(p, "four_black"), false);
  assert.equal(equipFlash(p, "spark"), true, "free flash");
  const a = { id: "a", elo: 1500, kills: 5, games: 3 };
  const b = { id: "b", elo: 1500, kills: 5, games: 3 };
  const c = { id: "c", elo: 1400, kills: 9, games: 3 };
  const dyn = computeDynamic([b, c, a], { a: 10, b: 50, c: 50 });
  assert.equal(dyn.elo1, "a", "tie -> id order (same as the leaderboard)");
  assert.equal(dyn.elo2, "b");
  assert.equal(dyn.elo3, "c");
  assert.equal(dyn.playtime1, undefined, "V2.4.1: no live playtime title any more (Veteran is a permanent achievement)");
  assert.equal(hasTitle(a, "champion", dyn), true);
  a.cos = { title: "champion", flash: "", titles: [], flashes: [] };
  assert.match(titleTag(a, dyn), /Champion/);
  assert.equal(titleTag(a, { elo1: "b" }), "", "lost with the position");
  assert.deepEqual(changedKeys({ elo1: "a" }, { elo1: "b" }), ["elo1"]);
});

// ---------------------------------------------------------------- 8. Victory Flash scripts
test("flashes: every flash has a timeline that fits its length and the hard cap", () => {
  for (const id of FLASH_IDS) {
    const tl = flashTimeline(id);
    assert.ok(tl && tl.length > 5, id);
    const ticks = FLASHES[id].ticks;
    assert.ok(ticks <= CONFIG.v24.flash.maxTicks, `${id} <= maxTicks`);
    assert.ok(tl.every((s) => s.t >= 0 && s.t <= ticks), `${id}: steps inside ${ticks} ticks`);
    assert.equal(tl[0].t, 0);
    assert.ok(tl.some((s) => s.k === "cam" && s.t === 0), `${id}: camera from the start`);
    for (const s of tl) {
      if (s.k === "p" || s.k === "line") assert.ok(FLASH_PARTICLES.has(s.id), `${id}: particle ${s.id}`);
      if (s.k === "s") assert.ok(FLASH_SOUNDS.has(s.id), `${id}: sound ${s.id}`);
    }
  }
  const btn = flashTimeline("button");
  assert.ok(btn.some((s) => s.k === "button" && s.op === "remove"), "the temporary button is always removed");
  assert.equal(btn.filter((s) => s.k === "actor" && s.op === "shake").length >= 3, true, "no-no gesture");
  assert.equal(flashTimeline("four_black").filter((s) => s.k === "sub" && /BLACK FLASH §f×/.test(s.text)).length, 4, "four timed impacts");
});

test("flashes: geometry is finite and sensible; far / void deaths use a spot in front", () => {
  const K = { x: 1000.5, y: 141, z: 0.5 };
  const near = flashFrame(K, { x: 1004.5, y: 141, z: 0.5 }, 0);
  assert.deepEqual(near.A, { x: 1004.5, y: 141, z: 0.5 });
  const far = flashFrame(K, { x: 1040, y: 141, z: 0 }, 0);
  assert.ok(Math.hypot(far.A.x - K.x, far.A.z - K.z) < 4, "bow kill far away -> spot in front");
  const voidDeath = flashFrame(K, { x: 1003, y: 100, z: 0 }, 90);
  assert.equal(voidDeath.A.y, K.y);
  for (const id of FLASH_IDS) {
    for (const s of flashTimeline(id)) {
      const pts = s.k === "p" ? particlePoints(near, s) : s.k === "line" ? linePoints(near, s) : s.k === "cam" ? [cameraShot(near, s).location, cameraShot(near, s).facingLocation] : [];
      for (const pt of pts) assert.ok([pt.x, pt.y, pt.z].every(Number.isFinite), `${id} ${s.k}`);
    }
  }
  assert.deepEqual(point(near, "A+up8"), { x: 1004.5, y: 149, z: 0.5 });
});

test("flashes: trigger rules - window, one per arena, no double / simultaneous starts", () => {
  const base = { pending: { until: 100, arenaId: "ffa_x", victimId: "v" }, tick: 50, busyPlayers: new Set(), busyArenas: new Map(), perArena: 1, killer: { id: "k", arenaId: "ffa_x", alive: true } };
  assert.equal(flashBlockReason(base), "");
  assert.equal(flashBlockReason({ ...base, pending: undefined }), "no recent kill");
  assert.equal(flashBlockReason({ ...base, tick: 101 }), "too late");
  assert.equal(flashBlockReason({ ...base, killer: { ...base.killer, alive: false } }), "dead");
  assert.equal(flashBlockReason({ ...base, killer: { ...base.killer, arenaId: "ffa_y" } }), "left the arena");
  assert.equal(flashBlockReason({ ...base, busyPlayers: new Set(["k"]) }), "already playing");
  assert.equal(flashBlockReason({ ...base, busyPlayers: new Set(["v"]) }), "victim busy");
  assert.equal(flashBlockReason({ ...base, busyArenas: new Map([["ffa_x", 1]]) }), "another flash is playing here");
});

// Simulated runtime: fake players against the stubbed API (no real camera).
function fakePlayer(id, arenaId) {
  const calls = { lock: [], clear: 0, cam: 0 };
  const p = {
    id,
    name: `P${id}`,
    isValid: true,
    location: { x: 1000, y: 141, z: 0 },
    getRotation: () => ({ x: 0, y: 0 }),
    inputPermissions: { setPermissionCategory: (_c, on) => calls.lock.push(on) },
    camera: { setCamera: () => calls.cam++, fade: () => {}, clear: () => calls.clear++ },
    onScreenDisplay: { setActionBar: () => {}, setTitle: () => {} },
    getComponent: () => ({ currentValue: 20, effectiveMax: 20 }),
    teleport: () => {},
    sendMessage: () => {},
    playSound: () => {},
    addEffect: () => {},
    removeEffect: () => {},
    calls,
  };
  const s = session(p);
  s.mode = "ffa";
  s.arenaId = arenaId;
  return p;
}

test("flash runtime (simulated): legit kill -> SNEAK starts it; second killer in the same arena waits; disconnect restores", () => {
  const k1 = fakePlayer("fk1", "ffa_sim");
  const v1 = fakePlayer("fv1", "ffa_sim");
  const k2 = fakePlayer("fk2", "ffa_sim");
  const v2 = fakePlayer("fv2", "ffa_sim");
  for (const k of [k1, k2]) equipFlash(profileOf(k), "spark");
  // farmed kill: no flash
  emitV24({ type: "kill", killer: k1, victim: v1, mode: "ffa", farm: 0, where: { x: 1003, y: 141, z: 0 } });
  assert.equal(tryStart(k1), false, "farmed kills never allow a flash");
  emitV24({ type: "kill", killer: k1, victim: v1, mode: "ffa", farm: 1, where: { x: 1003, y: 141, z: 0 } });
  emitV24({ type: "kill", killer: k2, victim: v2, mode: "ffa", farm: 1, where: { x: 1003, y: 141, z: 0 } });
  assert.equal(tryStart(k1), true);
  assert.equal(tryStart(k1), false, "no duplicate trigger");
  assert.equal(tryStart(k2), false, "one flash per arena at a time");
  assert.equal(flashState().running, 1);
  assert.deepEqual(k1.calls.lock, [false], "killer frozen");
  assert.ok(session(k1).flashUntil > 0);
  // killer disconnects mid-flash
  flashAbortFor(k1.id);
  assert.equal(flashState().running, 0);
  assert.equal(flashState().busyPlayers, 0);
  // the second killer's window is still open -> can play now
  assert.equal(tryStart(k2), true);
  flashAbortFor(k2.id);
  assert.equal(flashState().running, 0);
});

test("flash runtime (simulated): preview only in the lobby; death mid-flash is safe", () => {
  const p = fakePlayer("prev1", undefined);
  session(p).mode = "ffa";
  assert.equal(previewFlash(p, "spark"), false, "not mid-fight");
  session(p).mode = "lobby";
  assert.equal(previewFlash(p, "spark"), true);
  assert.equal(previewFlash(p, "spark"), false, "no simultaneous preview");
  flashAbortFor(p.id); // e.g. died / left
  assert.equal(flashState().running, 0);
  assert.match(src("main.js"), /flashJoinCleanup\(player\)/, "restart / rejoin mid-flash restores camera + movement");
  assert.match(src("main.js"), /flashStartupSweep\(\)/);
  assert.match(src("combat.js"), /flashBusy\(victim\.id\) \|\| \(attacker && flashBusy\(attacker\.id\)\)/, "no damage either way while it plays");
});

// ---------------------------------------------------------------- 9. secret buttons
test("BUTTON LOVER: three colours in three different areas, only on free cells", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cells = pickButtonCells(rnd, () => true);
  assert.deepEqual(cells.map((c) => c.color), SECRET_BUTTONS.map((b) => b.color));
  const areaOf = (c) => BUTTON_AREAS.findIndex((a) => c.x >= a.x[0] && c.x <= a.x[1] && c.z >= a.z[0] && c.z <= a.z[1]);
  assert.equal(new Set(cells.map(areaOf)).size, 3);
  assert.deepEqual(pickButtonCells(rnd, () => false), [], "never on an occupied cell");
});

// ---------------------------------------------------------------- 10. migration + transfer
test("migration V2.4: additive + idempotent, stats untouched", () => {
  const old = { id: "9", name: "Old", elo: 1234, kills: 7, deaths: 3, settings: { hints: true } };
  assert.equal(needsV24(old), true);
  const before = JSON.stringify({ elo: old.elo, kills: old.kills, deaths: old.deaths });
  assert.equal(applyV24Defaults(old), true);
  const once = JSON.stringify(old);
  applyV24Defaults(old);
  assert.equal(JSON.stringify(old), once, "idempotent");
  assert.equal(JSON.stringify({ elo: old.elo, kills: old.kills, deaths: old.deaths }), before);
  assert.deepEqual(old.cos, { title: "", flash: "", titles: [], flashes: [], companion: "", companions: [] });
});

const ELO = { floor: 0, start: 1000 };
test("transfer: V2.3 exports still validate; V2.4 fields are cleaned, dynamic titles never imported", () => {
  const v23 = { id: "5", name: "Bob", elo: 1200, kills: 3 };
  const r = validateProfile(v23, ELO);
  assert.equal(r.ok, true);
  assert.equal(r.profile.cos, undefined, "nothing invented for V2.3 data");
  const notes = [];
  const c = cleanV24Fields({ mace: "fireworks", cos: { title: "champion", flash: "zzz", titles: ["rookie", "champion", "rookie", 5], flashes: ["spark", "ratio"] }, quests: { active: "first_blood", prog: { first_blood: { k: 1, hack: 9 }, nope: { a: 1 } }, done: ["first_blood", "bogus"], claimed: ["first_blood", "sparring"] }, layouts: { sword: { 0: 5, 1: 5, 2: 99 }, "bad key!": {} }, secret: { buttons: ["red", "red", "pink"] } }, "X", notes);
  assert.equal(c.mace, "fireworks");
  assert.deepEqual(c.cos.titles, ["rookie"], "dynamic + junk dropped, no duplicates");
  assert.deepEqual(c.cos.flashes, ["ratio"], "free flashes aren't stored");
  assert.equal(c.cos.flash, "");
  assert.equal(c.quests.active, "", "a done quest can't stay active");
  assert.deepEqual(c.quests.prog, { first_blood: { k: 1 } });
  assert.deepEqual(c.quests.done, ["first_blood"]);
  assert.deepEqual(c.quests.claimed, ["first_blood"], "claimed only for done quests");
  assert.deepEqual(c.layouts, { sword: { 0: 5 } });
  assert.deepEqual(c.secret.buttons, ["red"]);
});

test("transfer: cross-world import unions unlocks, keeps local choices, repeat import adds nothing", () => {
  const here = { id: "1", name: "Ann", elo: 1300, kills: 10, deaths: 2, games: 5, wins: 3, losses: 2, streak: 0, bestStreak: 2, kits: {}, settings: { hints: true, hud: true }, ...v24Defaults() };
  here.cos.titles = ["duelist"];
  here.cos.title = "duelist";
  here.layouts = { sword: { 0: 4 } };
  const there = JSON.parse(JSON.stringify(here));
  there.cos = { title: "rookie", flash: "ratio", titles: ["rookie"], flashes: ["ratio"] };
  there.quests.done = ["first_blood", "nanami_1"];
  there.quests.claimed = ["first_blood", "nanami_1"];
  there.layouts = { sword: { 0: 7 }, axe: { 0: 2 } };
  const add = v24Additions(here, there);
  assert.ok(add, "same stats but new unlocks -> merged");
  assert.deepEqual(add.cos.titles.sort(), ["duelist", "rookie"]);
  assert.equal(add.cos.title, "duelist", "local choice kept");
  assert.deepEqual(add.layouts.sword, { 0: 4 }, "local layout wins");
  assert.deepEqual(add.layouts.axe, { 0: 2 });
  assert.equal(add.elo, 1300, "stats untouched");
  assert.equal(v24Additions(add, there), undefined, "importing again changes nothing");
  // Through the planner: identical stats -> 'same' + unlocks
  const exp = { id: "x1", profiles: [there], playtime: {}, settings: {} };
  const plan = planImport(exp, { profiles: [here], playtime: {} }, { policy: "skip", eloCfg: ELO });
  assert.equal(plan.items[0].action, "same");
  assert.equal(plan.counts.unlocks, 1);
  const w = profileToWrite(plan.items[0], "x1", "t");
  assert.ok(w && w.cos.titles.includes("rookie"));
  const plan2 = planImport(exp, { profiles: [w], playtime: {} }, { policy: "skip", eloCfg: ELO });
  assert.equal(plan2.counts.unlocks, 0, "repeat import: nothing new");
  assert.equal(profileToWrite(plan2.items[0], "x1", "t"), undefined);
  // replace keeps unions too
  const m = mergeV24(JSON.parse(JSON.stringify(there)), here);
  assert.ok(m.cos.titles.includes("duelist") && m.cos.titles.includes("rookie"));
});

test("quest reward exploit: imported 'done' without 'claimed' is rewarded once on join, never twice", () => {
  const p = blank();
  p.quests.done = ["duelist"];
  assert.deepEqual(QL.repairRewards(p), { titles: ["duelist"], flashes: [], companions: [] });
  assert.deepEqual(QL.repairRewards(p), { titles: [], flashes: [], companions: [] });
});

// ---------------------------------------------------------------- 11. wiring
test("wiring: kills / duel wins / practice wins reach quests + flashes; V2.3 events untouched", () => {
  assert.match(src("ffa.js"), /emitV24\(\{ type: "kill", killer, victim, mode: "ffa"/);
  assert.match(src("duels.js"), /emitV24\(\{ type: "duelWin"/);
  assert.match(src("duels.js"), /reason === "kill"/, "only duels finished by a kill");
  assert.match(src("practice.js"), /emitV24\(\{ type: "practiceWin"/);
  assert.match(src("main.js"), /questJoinCheck\(player\)/);
  assert.match(src("commands.js"), /def\("quest"/);
  assert.match(src("commands.js"), /"tpvp:questaction", \["start", "progress", "cancel"/);
  const ev = src("events.js");
  for (const kind of ["nuke", "murderer", "sniper", "floor", "warden", "bounty", "cosmic"]) assert.match(ev.toLowerCase(), new RegExp(kind));
  assert.ok(KITS.length > 5);
});

// ---------------------------------------------------------------- 12. restart mid-flash (simulated)
test("restart mid-flash (simulated): journalled button removed, stand-ins swept, frozen players freed", async () => {
  const { world } = await import("@minecraft/server");
  const { flashStartupSweep } = await import("../packs/TierPVP_BP/scripts/flash.js");
  const cells = new Map([["10,141,10", "minecraft:mangrove_button"], ["11,141,10", "minecraft:stone"]]);
  const removed = [];
  const standin = { id: "st1", remove: () => removed.push("st1") };
  const fakeDim = {
    getBlock: (c) => ({ typeId: cells.get(`${c.x},${c.y},${c.z}`) ?? "minecraft:air", setPermutation: () => cells.set(`${c.x},${c.y},${c.z}`, "minecraft:air") }),
    getEntities: (q) => (q?.tags?.includes("tpvp_flash") ? [standin] : []),
  };
  const store = new Map([["tpvp:flashtmp", JSON.stringify([{ x: 10, y: 141, z: 10 }, { x: 11, y: 141, z: 10 }])]]);
  const orig = { gd: world.getDimension, gp: world.getAllPlayers, get: world.getDynamicProperty, set: world.setDynamicProperty };
  const stuck = fakePlayer("stuck1", "ffa_sim");
  session(stuck).flashUntil = 999999; // left over from before the restart
  world.getDimension = () => fakeDim;
  world.getAllPlayers = () => [stuck];
  world.getDynamicProperty = (k) => store.get(k);
  world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
  try {
    flashStartupSweep();
  } finally {
    Object.assign(world, { getDimension: orig.gd, getAllPlayers: orig.gp, getDynamicProperty: orig.get, setDynamicProperty: orig.set });
  }
  assert.equal(cells.get("10,141,10"), "minecraft:air", "the temporary button is gone");
  assert.equal(cells.get("11,141,10"), "minecraft:stone", "anything else in a journalled cell is left alone");
  assert.equal(store.has("tpvp:flashtmp"), false, "journal cleared");
  assert.deepEqual(removed, ["st1"], "orphan stand-in removed");
  // V2.8: the sweep no longer flips input flags blindly (that also undid a
  // teacher's freeze); the record-based join cleanup frees the players WE
  // froze before the restart (inputlock.js).
  assert.deepEqual(stuck.calls.lock, [], "the sweep itself leaves input flags alone");
  assert.equal(stuck.calls.clear, 1, "camera reset");
  assert.equal(session(stuck).flashUntil, undefined);
  const IL = await import("../packs/TierPVP_BP/scripts/inputlock.js");
  IL._resetInputLocksForTest();
  store.set("tpvp:ilock", JSON.stringify(["stuck1"])); // frozen by the flash before the restart
  world.getDynamicProperty = (k) => store.get(k);
  world.setDynamicProperty = (k, v) => (v === undefined ? store.delete(k) : store.set(k, v));
  try {
    assert.equal(IL.joinInputCleanup(stuck), "released");
  } finally {
    Object.assign(world, { getDynamicProperty: orig.get, setDynamicProperty: orig.set });
    IL._resetInputLocksForTest();
  }
  assert.deepEqual(stuck.calls.lock, [true, true], "movement + jump given back on (re)join");
  assert.equal(JSON.parse(store.get("tpvp:ilock")).length, 0, "record cleared");
});

test("achievement titles: granted from existing stats, once", () => {
  const p = { ...blank(), kills: 150, wins: 3, bestStreak: 12 };
  assert.deepEqual(grantAchievements(p).sort(), ["centurion", "unstoppable"]);
  assert.deepEqual(grantAchievements(p), []);
  assert.ok(TITLES.gladiator && !cosOf(p).titles.includes("gladiator"));
});

test("admin: the pre_v2_4 backup is listed (restorable) like the earlier ones", () => {
  assert.match(src("admin.js"), /label: "pre_v2_4"/);
  assert.match(src("data.js"), /writeBackup\("pre_v2_4"/);
});
